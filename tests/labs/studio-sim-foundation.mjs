// Foundation acceptance tests: the anonymous browser helper (helpers/studio-sim.mjs) and the Cmd mode guard (F7).
// The kit's components are covered in a real browser by lab-studio/client/src/app/kit.spec.ts.
// Build first: cd lab-studio && npm run build
// Run: LAB_STUDIO_QA_SCRATCH=<scratch dir> node --test --test-concurrency=1 tests/labs/studio-sim-foundation.mjs
// With STUDIO_URL set the same file runs against that studio and skips every check that needs its bench terminal.
// Two things are changed at the network edge. The `copilot` line, which would start a live Copilot SDK session (it needs a
// sign-in and talks to GitHub), is answered here. And two tests make one line fail, as a dropped connection would, and answer
// every session line themselves, so nothing they click can reach a live session. Every other line reaches the local server.
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, afterEach, before, beforeEach, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { checkStartupTree } from './helpers/studio-sim-startup-checks.mjs';
import { contrastOf } from './helpers/contrast.mjs';
import { launchBrowser, openStep, progress, resetSandbox, shot, startStudio, watchBench } from './helpers/studio-sim.mjs';

let studio;
let browser;
let context;

before(async () => {
  studio = await startStudio();
  browser = await launchBrowser();
});

after(async () => {
  if (browser) await browser.close();
  if (studio) await studio.stop();
});

beforeEach(async () => {
  await resetSandbox(studio);
  context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
});

afterEach(async () => {
  if (context) await context.close();
});

const location = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('lab-studio-location')));
const eyebrow = (page) => page.locator('.manual .eyebrow').first().innerText();

/** True, after marking the test skipped, when the studio is a hosted one: its bench terminal is never driven. */
function benchOnly(t) {
  if (!studio.hosted) return false;
  t.skip('a bench-terminal check, skipped against a hosted studio');
  return true;
}

// ── the helper ───────────────────────────────────────────────────────────────

test('openStep.landsOnTheRequestedLabAndStepSignedOutAndAReloadKeepsTheLearnersPlace', async () => {
  const page = await openStep(context, studio.base, { lab: 22, stepIdx: 0 });
  assert.match(await eyebrow(page), /Lab 22 ·/i);
  assert.match(await eyebrow(page), /step 1 \/ \d+/i);
  assert.deepEqual(await location(page), { labIdx: 21, stepIdx: 0 });
  assert.deepEqual(await progress(page), {}, 'a fresh page has no progress: nothing was signed in or seeded');

  // The learner moves on with the studio's own Next, and the seed must not pull them back when the page reloads.
  await page.locator('.step-nav button.primary').click();
  assert.match(await eyebrow(page), /step 2 \/ \d+/i);
  await page.reload();
  await page.locator('.manual h1').waitFor();
  assert.deepEqual(await location(page), { labIdx: 21, stepIdx: 1 });
  assert.match(await eyebrow(page), /step 2 \/ \d+/i);
  await shot(page, 'foundation-helper-openStep.png');
});

test('openStep.twoPagesInOneContextEachLandOnTheirOwnStep', async () => {
  const first = await openStep(context, studio.base, { lab: 22, stepIdx: 0 });
  const second = await openStep(context, studio.base, { lab: 23, stepIdx: 1 });
  assert.match(await eyebrow(first), /Lab 22 ·[\s\S]*step 1 \//i);
  assert.match(await eyebrow(second), /Lab 23 ·[\s\S]*step 2 \//i);
  assert.deepEqual(await location(second), { labIdx: 22, stepIdx: 1 });
});

test('openStep.aStepThatDoesNotExistAndAnImpossibleArgumentBothFailWithAMessageThatSaysWhy', async () => {
  await assert.rejects(
    () => openStep(context, studio.base, { lab: 22, stepIdx: 99, timeout: 1_500 }),
    /Lab 22 step 99 did not render a step heading/,
  );
  await assert.rejects(() => openStep(context, studio.base, { lab: 0, stepIdx: 0 }), /lab is a lab number/);
  await assert.rejects(() => openStep(context, studio.base, { lab: 22, stepIdx: -1 }), /zero-based step index/);
});

test('watchBench.theStudiosOwnStartUpReadIsRecordedAsBootAndIsNotACallTheSimulationMade', async (t) => {
  if (benchOnly(t)) return;
  const page = await context.newPage();
  const bench = watchBench(page);
  const tree = page.waitForResponse((response) => response.url().endsWith('/api/sandbox/tree'));
  await page.goto(studio.base);
  await tree;
  assert.ok(bench.calls.length >= 1, 'the studio lists its sandbox tree as it opens');
  assert.ok(bench.calls.every((call) => call.boot && call.method === 'GET'), JSON.stringify(bench.calls));
  bench.assertNoBenchCalls();
});

test('watchBench.aTerminalLineIsRecordedAndAssertNoBenchCallsRefusesIt', async (t) => {
  if (benchOnly(t)) return;
  const page = await openStep(context, studio.base, { lab: 22, stepIdx: 0 });
  const bench = watchBench(page);
  bench.assertNoBenchCalls();

  await page.getByRole('button', { name: 'Terminal', exact: true }).click();
  await page.getByLabel('Terminal input').fill('help');
  const sent = page.waitForResponse((response) => response.url().endsWith('/api/terminal'));
  await page.getByLabel('Terminal input').press('Enter');
  await sent;

  assert.deepEqual(bench.terminalLines(), ['help']);
  // Answering a line makes the studio list its tree again, so the last call recorded can be that read, not the line.
  assert.deepEqual(bench.calls.findLast((call) => call.path.endsWith('/api/terminal')).body, { line: 'help', mode: 'shell' });
  assert.throws(() => bench.assertNoBenchCalls(), /reached the bench/);
});

/** Wait for the next answer to a read of the sandbox tree, so a test knows the page's own read has landed. */
const nextTreeAnswer = (page) => page.waitForResponse((response) => response.url().endsWith('/api/sandbox/tree'));
const readTreeFromThePage = (page) => page.evaluate(async () => { await fetch('/api/sandbox/tree'); });

for (const outcome of ['finished', 'failed', 'stalled']) {
  test(`openStep.startupTreeRead.${outcome}`, async (t) => {
    if (benchOnly(t)) return;
    await checkStartupTree(context, studio.base, outcome);
  });
}

test('watchBench.aLaterReadOfTheSandboxTreeIsTheSimulationsAndAssertNoBenchCallsRefusesIt', async (t) => {
  if (benchOnly(t)) return;
  const page = await openStep(context, studio.base, { lab: 22, stepIdx: 0 });
  const bench = watchBench(page);
  bench.assertNoBenchCalls();

  const answered = nextTreeAnswer(page);
  await readTreeFromThePage(page);
  await answered;

  assert.deepEqual(bench.calls.map(({ method, path, boot }) => ({ method, path, boot })), [
    { method: 'GET', path: '/api/sandbox/tree', boot: false },
  ]);
  assert.throws(() => bench.assertNoBenchCalls(), /GET \/api\/sandbox\/tree/);
});

test('watchBench.aReloadsOwnStartUpReadIsBootAndAnotherReadAfterItIsNot', async (t) => {
  if (benchOnly(t)) return;
  const page = await openStep(context, studio.base, { lab: 22, stepIdx: 0 });
  const bench = watchBench(page);

  const reopened = nextTreeAnswer(page);
  await page.reload();
  await reopened;
  assert.deepEqual(bench.calls.map((call) => call.boot), [true], 'the reloaded studio reads its tree as it opens');
  bench.assertNoBenchCalls();

  const answered = nextTreeAnswer(page);
  await readTreeFromThePage(page);
  await answered;
  assert.deepEqual(bench.calls.map((call) => call.boot), [true, false]);
  assert.throws(() => bench.assertNoBenchCalls(), /GET \/api\/sandbox\/tree/);
});

test('watchBench.directNavigationToTheSandboxTreeIsABenchCallNotBoot', async (t) => {
  if (benchOnly(t)) return;
  const page = await openStep(context, studio.base, { lab: 22, stepIdx: 0 });
  const bench = watchBench(page);

  await page.goto(new URL('/api/sandbox/tree', studio.base).href);

  assert.deepEqual(bench.calls.map(({ method, path, boot }) => ({ method, path, boot })), [
    { method: 'GET', path: '/api/sandbox/tree', boot: false },
  ]);
  assert.throws(() => bench.assertNoBenchCalls(), /GET \/api\/sandbox\/tree/);
});

test('resetSandbox.aHostedStudioIsNeverResetAndNothingIsSentToIt', async () => {
  // Nothing listens on port 1, so a request here would fail the test. A no-op resolves.
  await resetSandbox({ base: 'http://127.0.0.1:1', hosted: true });
});

test('startStudio.hostedNeedsNoLocalScratchOrServerAndOffersANoOpStop', async () => {
  const original = process.env.STUDIO_URL;
  const hostedUrl = 'http://127.0.0.1:1';
  try {
    process.env.STUDIO_URL = hostedUrl;
    const hosted = await startStudio({ scratch: null });

    assert.equal(hosted.base, hostedUrl);
    assert.equal(hosted.hosted, true);
    await hosted.stop();
    await hosted.stop();
  } finally {
    if (original === undefined) delete process.env.STUDIO_URL;
    else process.env.STUDIO_URL = original;
  }
});

test('progress.readsWhatTheStudioSavedAndIsEmptyForAFreshPage', async () => {
  const page = await openStep(context, studio.base, { lab: 21, stepIdx: 0 });
  assert.deepEqual(await progress(page), {});
  await page.evaluate(() => localStorage.setItem('lab-studio-progress', JSON.stringify({ 'lab99/x': true })));
  assert.deepEqual(await progress(page), { 'lab99/x': true });
});

test('shot.savesAPngInTheScreenshotDirectoryKeepsANameInsideItAndSavesNothingWithoutOne', async () => {
  const page = await openStep(context, studio.base, { lab: 21, stepIdx: 0 });
  const directory = mkdtempSync(path.join(os.tmpdir(), 'studio-sim-shot-'));
  const saved = process.env.LAB_STUDIO_QA_SCREENSHOT_DIR;
  try {
    process.env.LAB_STUDIO_QA_SCREENSHOT_DIR = directory;
    const file = await shot(page, 'foundation-shot');
    assert.equal(file, path.join(directory, 'foundation-shot.png'));
    assert.deepEqual([...readFileSync(file).subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 'a PNG');
    assert.equal(await shot(page, 'named.png'), path.join(directory, 'named.png'));
    assert.equal(await shot(page, '../escaped.png'), path.join(directory, 'escaped.png'), 'a name cannot leave the directory');

    delete process.env.LAB_STUDIO_QA_SCREENSHOT_DIR;
    const before = readdirSync(directory).sort();
    assert.equal(await shot(page, 'not-saved.png'), undefined);
    assert.deepEqual(readdirSync(directory).sort(), before);
  } finally {
    if (saved === undefined) delete process.env.LAB_STUDIO_QA_SCREENSHOT_DIR;
    else process.env.LAB_STUDIO_QA_SCREENSHOT_DIR = saved;
    rmSync(directory, { recursive: true, force: true });
  }
});

// ── F7: a Cmd card asks before it runs in the wrong terminal mode ────────────

/** Answer the `copilot` line at the network edge, as studio-browser-check.mjs does. Every other line goes through. */
async function stubCopilotStart(page) {
  await page.route('**/api/terminal', async (route) => {
    const request = route.request().postDataJSON();
    if (request.mode === 'shell' && request.line.trim() === 'copilot') {
      await route.fulfill({
        json: {
          blocks: [{ text: 'Starting GitHub Copilot session (live, via @github/copilot-sdk)…', tone: 'accent' }],
          mode: 'copilot',
        },
      });
      return;
    }
    await route.continue();
  });
}

/**
 * Make one terminal line fail at the network edge, as a dropped connection would, and answer every other line sent in `copilot>`
 * mode with a stub, so that a click which wrongly sent one could never reach a live session. Returns a function that undoes it.
 */
async function failLine(page, failing) {
  const handler = (route) => {
    const { line, mode } = route.request().postDataJSON();
    if (line.trim() === failing) return route.abort('failed');
    if (mode === 'copilot') return route.fulfill({ json: { blocks: [{ text: 'stub: not sent to a live session', tone: 'dim' }], mode } });
    return route.fallback();
  };
  await page.route('**/api/terminal', handler);
  return () => page.unroute('**/api/terminal', handler);
}

/** A step that keeps its bench cards in the optional drawer shows them only once the drawer is open. */
async function openBenchDrawer(page) {
  const drawer = page.locator('.manual details.bench-drawer');
  if (await drawer.count() > 0 && await drawer.first().getAttribute('open') === null) {
    await drawer.first().locator('summary').click();
  }
}

async function insertEveryCard(page) {
  const insert = page.getByRole('button', { name: 'Insert for me ▸', exact: true });
  const cards = await insert.count();
  for (let written = 0; written < cards; written += 1) {
    await insert.first().click();
    await page.getByRole('button', { name: 'Written ✓', exact: true }).nth(written).waitFor();
  }
}

const cmdCards = (page) => page.locator('.manual .snippet').filter({
  has: page.getByRole('button', { name: 'Run it ▸', exact: true }),
});

const terminalModes = (bench) =>
  bench.calls.filter((call) => call.path.endsWith('/api/terminal')).map((call) => call.body.mode);

test('cmdGuard.browser.aShellCardInsideACopilotSessionAsksFirstThenExitsTheSessionAndRunsInShellMode', async (t) => {
  if (benchOnly(t)) return;
  const page = await openStep(context, studio.base, { lab: 21, stepIdx: 0 });
  await stubCopilotStart(page);
  const bench = watchBench(page);
  await openBenchDrawer(page);
  await insertEveryCard(page);
  const card = cmdCards(page);
  assert.equal(await card.count(), 1, 'Lab 21 step 1 has exactly one Cmd');

  // Into a Copilot session, the way a learner gets there.
  await page.getByRole('button', { name: 'Terminal', exact: true }).click();
  await page.getByLabel('Terminal input').fill('copilot');
  await page.getByLabel('Terminal input').press('Enter');
  await page.locator('.term-input-row.copilot').waitFor();

  await card.getByRole('button', { name: 'Run it ▸', exact: true }).click();
  const notice = card.locator('.cmd-notice');
  await notice.waitFor();
  assert.equal(await notice.getAttribute('role'), 'status');
  assert.match(await notice.innerText(), /You're inside a Copilot session, and this card runs shell commands\./);
  await shot(page, 'F7-cmd-guard-needs-shell.png');
  await page.waitForTimeout(300); // a click that did send the line would have sent it by now
  assert.deepEqual(bench.terminalLines(), ['copilot'], 'the refused click sent nothing to the terminal');
  assert.equal(bench.terminalLines().some((line) => line.includes('node')), false, 'no node line reached the session');

  // The one button exits the session, then runs the card's own lines in the shell.
  await notice.getByRole('button', { name: 'Exit the session and run ▸', exact: true }).click();
  await page.locator('.terminal .term-line', { hasText: 'enterprise-harness-bundle dry-run:' }).first().waitFor();
  assert.deepEqual(bench.terminalLines(), ['copilot', '/exit', 'node enterprise-harness-bundle/scripts/install.mjs']);
  assert.deepEqual(terminalModes(bench), ['shell', 'copilot', 'shell']);
  assert.match(await page.locator('.terminal .term-scroll').innerText(), /dry-run: enterprise-harness@0\.1\.0 ok=true/);
  assert.equal(await page.locator('.terminal .term-line.error').count(), 0, 'the install line ran as a shell command, not as a prompt');
  assert.equal(await notice.count(), 0, 'the notice goes once the card can run');
  await shot(page, 'F7-cmd-guard-after-exit-and-run.png');
});

test('cmdGuard.browser.aSlashCardAtTheShellPromptAsksFirstThenStartsASessionAndRunsInIt', async (t) => {
  if (benchOnly(t)) return;
  const page = await openStep(context, studio.base, { lab: 1, stepIdx: 2 }); // Lab 1, "Try it": /env and /instructions
  await stubCopilotStart(page);
  const bench = watchBench(page);
  const card = page.locator('.manual .snippet').filter({
    has: page.locator('.snippet-head span', { hasText: 'inside the session you just started' }),
  });
  assert.equal(await card.count(), 1);

  await page.getByRole('button', { name: 'Terminal', exact: true }).click();
  await card.getByRole('button', { name: 'Run it ▸', exact: true }).click();
  const notice = card.locator('.cmd-notice');
  await notice.waitFor();
  assert.match(await notice.innerText(), /This card runs inside a Copilot session\./);
  await shot(page, 'F7-cmd-guard-needs-session.png');
  await page.waitForTimeout(300);
  assert.deepEqual(bench.terminalLines(), [], 'the refused click sent nothing to the terminal');

  await notice.getByRole('button', { name: 'Start a session and run ▸', exact: true }).click();
  await page.locator('.terminal .term-line', { hasText: 'Instruction sources discovered at session start:' }).first().waitFor();
  assert.deepEqual(bench.terminalLines(), ['copilot', '/env', '/instructions']);
  assert.deepEqual(terminalModes(bench), ['shell', 'copilot', 'copilot']);
  assert.equal(await notice.count(), 0, 'the notice goes once the card can run');
});

/** Lab 1 step 1: the card that lists the agents and reads one, two shell lines that a Copilot session would take for prompts. */
const lsCard = (page) => cmdCards(page).filter({ hasText: 'ls .github/agents' });

test('cmdGuard.browser.aSessionThatWillNotExitSendsNothingMoreAndTheNoticeStaysSoTheLearnerCanTryAgain', async (t) => {
  if (benchOnly(t)) return;
  const page = await openStep(context, studio.base, { lab: 1, stepIdx: 0 });
  await stubCopilotStart(page);
  const bench = watchBench(page);
  const card = lsCard(page);
  assert.equal(await card.count(), 1);
  await page.getByRole('button', { name: 'Terminal', exact: true }).click();
  await page.getByLabel('Terminal input').fill('copilot');
  await page.getByLabel('Terminal input').press('Enter');
  await page.locator('.term-input-row.copilot').waitFor();
  await card.getByRole('button', { name: 'Run it ▸', exact: true }).click();
  const notice = card.locator('.cmd-notice');
  await notice.waitFor();
  const exit = notice.getByRole('button', { name: 'Exit the session and run ▸', exact: true });

  // The connection drops as the session is asked to exit. The terminal says so, focus stays on retry, and the notice says nothing ran.
  const contrast = await exit.evaluate((button) => {
    const parse = (rgb) => rgb.match(/\d+/g).map(Number).slice(0, 3);
    const lum = ([r, g, b]) => {
      const ch = [r, g, b].map((v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
    };
    const cs = getComputedStyle(button);
    const l1 = lum(parse(cs.color));
    const l2 = lum(parse(cs.backgroundColor));
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  });
  assert.ok(contrast >= 4.5, `Cmd recovery button contrast must meet AA (>= 4.5), got ${contrast.toFixed(2)}`);

  const letExitThrough = await failLine(page, '/exit');
  await exit.focus();
  await page.keyboard.press('Enter');
  await page.locator('.terminal .term-line.error').first().waitFor();
  await page.waitForTimeout(500); // a card that carried on would have sent its two lines by now
  assert.deepEqual(bench.terminalLines(), ['copilot', '/exit'], 'only the failed /exit went out: no shell line became a prompt');
  assert.equal(await notice.count(), 1, 'the notice stays, so the learner can try again');
  assert.match(await notice.innerText(), /Could not switch modes — nothing from this card ran\./);
  assert.match(await card.locator('.cmd-live').textContent(), /Could not switch modes — nothing from this card ran\./);
  assert.equal(await exit.evaluate((el) => document.activeElement === el), true, 'keyboard focus stays on retry after failure');
  assert.equal(await page.locator('.term-input-row.copilot').count(), 1, 'the session is still open');
  assert.equal(await exit.getAttribute('aria-disabled'), null, 'and its button is ready again');
  await shot(page, 'F7-cmd-guard-exit-failed.png');

  // Once the connection is back, pressing Enter exits, runs both lines in the shell, and returns focus to the card.
  await letExitThrough();
  const read = page.waitForResponse((response) =>
    response.url().endsWith('/api/terminal') && response.request().postData()?.includes('cat .github/agents/planner.agent.md'));
  await page.keyboard.press('Enter');
  await read;
  assert.deepEqual(bench.terminalLines(), ['copilot', '/exit', '/exit', 'ls .github/agents', 'cat .github/agents/planner.agent.md']);
  assert.deepEqual(terminalModes(bench), ['shell', 'copilot', 'copilot', 'shell', 'shell']);
  assert.equal(await notice.count(), 0, 'the notice goes once the card can run');
  const runBtn = card.getByRole('button', { name: 'Run it ▸', exact: true });
  await page.waitForFunction((el) => document.activeElement === el, await runBtn.elementHandle());
  assert.match(await card.locator('.cmd-live').textContent(), /Switched mode and ran the card\./);
});

test('cmdGuard.browser.aSessionThatWillNotStartSendsNothingMoreAndTheNoticeStaysSoTheLearnerCanTryAgain', async (t) => {
  if (benchOnly(t)) return;
  const page = await openStep(context, studio.base, { lab: 1, stepIdx: 2 });
  const bench = watchBench(page);
  const card = page.locator('.manual .snippet').filter({
    has: page.locator('.snippet-head span', { hasText: 'inside the session you just started' }),
  });
  await page.getByRole('button', { name: 'Terminal', exact: true }).click();
  await card.getByRole('button', { name: 'Run it ▸', exact: true }).click();
  const notice = card.locator('.cmd-notice');
  await notice.waitFor();

  await failLine(page, 'copilot');
  await notice.getByRole('button', { name: 'Start a session and run ▸', exact: true }).click();
  await page.locator('.terminal .term-line.error').first().waitFor();
  await page.waitForTimeout(500);
  assert.deepEqual(bench.terminalLines(), ['copilot'], 'only the failed start went out: no slash line was typed into the shell');
  assert.equal(await notice.count(), 1, 'the notice stays, so the learner can try again');
});

// ── the Figure is a still picture, in the built studio ───────────────────────────────────────────────────────────────────
// kit.spec.ts drives every behaviour of Figure on the kit's own test page. This is the one check on the built studio, where
// Vite hashes the file names: the figure shows the still copy, inline and enlarged, never the animated one, and offers no motion
// control. Lab 22's first step holds a Figure. Nothing here reaches the bench, so it also runs against a hosted studio.

const STILL_COPY = /lab22-speckit-org-catalog-still-[\w-]+\.svg$/;
const ANIMATED_COPY = /lab22-speckit-org-catalog-(?!still-)[\w-]+\.svg$/;

/** Wait until the figure's image has finished loading a file whose name matches `pattern`. */
const figureShows = (page, pattern) => page.waitForFunction(({ source }) => {
  const image = document.querySelector('figure.kit-figure > img');
  return Boolean(image && image.complete && image.naturalWidth === 1600 && new RegExp(source).test(image.currentSrc));
}, { source: pattern.source });

/** Nothing in the figure, its open dialog included, offers to play or pause the picture, and nothing says why it cannot be played. */
async function assertNoMotionControl(page, when) {
  const figure = page.locator('figure.kit-figure');
  assert.equal(await figure.getByRole('button', { name: /animation/i }).count(), 0, `no Play or Pause button ${when}`);
  assert.equal(await figure.locator('.kit-figure-motion, .kit-figure-motion-note').count(), 0, `no motion control or reduced-motion note ${when}`);
  assert.equal(await figure.getByText(/Reduced motion/).count(), 0, `nothing in the figure says "Reduced motion" ${when}`);
}

test('figure.builtStudio.showsTheStillCopyInlineAndEnlargedWithNoMotionControl', async () => {
  const page = await openStep(context, studio.base, { lab: 22, stepIdx: 0 });
  const image = page.locator('figure.kit-figure > img');

  await figureShows(page, STILL_COPY);
  assert.match(await image.getAttribute('src'), STILL_COPY, 'the figure shows its still copy');
  assert.doesNotMatch(await image.getAttribute('src'), ANIMATED_COPY, 'and never the animated one');
  assert.deepEqual(await page.locator('figure.kit-figure figcaption > button').allInnerTexts(), ['Enlarge ⤢'], 'Enlarge is the only button in the caption');
  await assertNoMotionControl(page, 'in the figure');
  await shot(page, 'kit-hotfix-figure-still.png');

  await page.locator('figure.kit-figure').getByRole('button', { name: 'Enlarge ⤢', exact: true }).click();
  const enlarged = page.locator('dialog.kit-dialog[open] .kit-viewport img');
  await enlarged.waitFor();
  assert.match(await enlarged.getAttribute('src'), STILL_COPY, 'the enlarged picture is the still copy too');
  await assertNoMotionControl(page, 'in the enlarged view');
});

test('figure.builtStudio.underReducedMotionItIsTheSameStillPictureWithNoNoteAndNoToggle', async () => {
  const reduced = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
  try {
    const page = await openStep(reduced, studio.base, { lab: 22, stepIdx: 0 });

    await figureShows(page, STILL_COPY);
    assert.match(await page.locator('figure.kit-figure > img').getAttribute('src'), STILL_COPY);
    await assertNoMotionControl(page, 'under reduced motion');
    await shot(page, 'kit-hotfix-figure-reduced-motion.png');
  } finally {
    await reduced.close();
  }
});

// ── the amber "simulated" badge meets AA contrast, as rendered ───────────────────────────────────────────────────────────
// Lab 22's first step is a simulated one, so its eyebrow carries the badge on the manual's own background, and its simulation
// frame carries one on a raised card. Each is measured as the browser drew it: the computed text colour against its computed
// background, composited over every ancestor's background up to the first opaque one (the badge's own is see-through).
// The arithmetic is helpers/contrast.mjs, unit-tested in lab-studio/server/tests/kit-contrast.test.ts.

const AA_SMALL_TEXT = 4.5;

test('badgeSim.asRendered.theEyebrowBadgeAndTheSimulationFramesBadgeBothMeetAA', async () => {
  const page = await openStep(context, studio.base, { lab: 22, stepIdx: 0 });
  assert.equal(await page.locator('.manual .eyebrow .badge.sim').count(), 1, 'the eyebrow carries the simulated badge');
  assert.ok(await page.locator('.manual .sim-frame .badge.sim').count() >= 1, 'and so does the simulation frame');

  const badges = await page.locator('.badge.sim').evaluateAll((elements) => elements.map((element) => {
    const layers = [];
    for (let node = element; node; node = node.parentElement) {
      const { backgroundColor } = getComputedStyle(node);
      layers.push(backgroundColor);
      if (/^rgb\(/.test(backgroundColor)) break; // opaque: nothing behind it shows
    }
    return { where: element.parentElement.className || element.parentElement.tagName, text: element.textContent.trim(), color: getComputedStyle(element).color, layers };
  }));

  assert.ok(badges.length >= 2, `measured ${badges.length} badge(s)`);
  for (const { where, text, color, layers } of badges) {
    const ratio = contrastOf(color, layers);
    assert.ok(ratio >= AA_SMALL_TEXT, `the "${text}" badge in .${where} is ${ratio.toFixed(2)}:1 (${color} over ${layers.join(' over ')}); AA needs ${AA_SMALL_TEXT}`);
  }
  await shot(page, 'kit-hotfix-badge-sim.png');
});

// ── nothing in the manual pane makes it scroll sideways at phone width ─────────────────────────────────────────────────────
// At 390x844 the studio leaves the manual pane about 190 px beside its rail, so about 138 px for text. Three things in it could
// not shrink there and pushed the pane sideways the moment these Track 5 steps opened: a long inline <code> token in prose (an
// environment variable, a path, a span filter), the one long word in a quiz question, and the two-button sum control of the Lab 25
// span-tree diagram, which sized the whole diagram's grid. `.manual code` and `.quiz .quiz-q` now break anywhere and the sum
// control wraps. Each step is measured as the browser drew it, unscrolled and untouched, with the fonts loaded. Nothing here
// reaches the bench, so it also runs against a hosted studio.

const PHONE = { width: 390, height: 844 };
/** The pane may be a pixel past its width from rounding; any more than that is a sideways scrollbar. */
const SIDEWAYS_TOLERANCE_PX = 1;
const PHONE_STEPS_THAT_SCROLLED_SIDEWAYS = [
  { lab: 22, stepIdx: 0 },
  { lab: 24, stepIdx: 0 },
  { lab: 24, stepIdx: 1 },
  { lab: 25, stepIdx: 0 },
];

for (const { lab, stepIdx } of PHONE_STEPS_THAT_SCROLLED_SIDEWAYS) {
  test(`manualPane.at390x844.lab${lab}Step${stepIdx + 1}DoesNotScrollSideways`, async () => {
    const phone = await browser.newContext({ viewport: PHONE });
    try {
      const page = await openStep(phone, studio.base, { lab, stepIdx });
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      const pane = await page.locator('.manual').evaluate((manual) => ({
        clientWidth: manual.clientWidth,
        sideways: manual.scrollWidth - manual.clientWidth,
      }));

      assert.ok(pane.clientWidth > 0, 'the manual pane has a width, so there is something to measure');
      assert.ok(
        pane.sideways <= SIDEWAYS_TOLERANCE_PX,
        `the manual (${pane.clientWidth}px wide) scrolls sideways by ${pane.sideways}px at ${PHONE.width}x${PHONE.height}`,
      );
      await shot(page, `manual-pane-lab${lab}-step${stepIdx + 1}-${PHONE.width}x${PHONE.height}.png`);
    } finally {
      await phone.close();
    }
  });
}

// A command card's hidden status line, far down a lesson, must scroll with the lesson and not make the page itself taller.
for (const { lab, stepIdx, open } of [{ lab: 13, stepIdx: 1, open: false }, { lab: 27, stepIdx: 1, open: true }]) {
  test(`manualPane.lab${lab}Step${stepIdx + 1}${open ? 'WithItsSectionsOpen' : ''}GivesThePageNoScrollbarOfItsOwn`, async () => {
    const page = await openStep(context, studio.base, { lab, stepIdx });
    if (open) await page.locator('.manual details').evaluateAll((all) => all.forEach((d) => { d.open = true; }));
    const pane = page.locator('.manual');
    assert.ok(await pane.evaluate((el) => el.scrollHeight > el.clientHeight), 'the lesson is long enough to scroll');
    const taller = await page.evaluate(() => document.documentElement.scrollHeight - document.documentElement.clientHeight);
    assert.equal(taller, 0, `the page is ${taller}px taller than the window`);
  });
}
