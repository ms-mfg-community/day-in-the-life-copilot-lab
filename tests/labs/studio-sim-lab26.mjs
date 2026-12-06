// Lab 26 acceptance tests, Loop A: the fixture SDLC board (A1), the lab's animated figure (A2), the optional bench (A3) and the
// completion note and quiz (A4).
// Build first: cd lab-studio && npm run build
// Run: LAB_STUDIO_QA_SCRATCH=<scratch dir> node --test --test-concurrency=1 tests/labs/studio-sim-lab26.mjs
// With STUDIO_URL set the same file runs against that studio, signed out, and skips every check that needs its bench terminal.
// The simulation checks run signed out and prove, with watchBench, that nothing reached the bench: no terminal line, no verify,
// no sandbox call, no Copilot session. Every page also fails the test on any dialog, because the hostile title of issue #999 holds
// `<img src=x onerror=alert(1)>`: if the board ever turned that text into markup, the browser would raise one.
// Screenshots, one per criterion, go to LAB_STUDIO_QA_SCREENSHOT_DIR when it is set.
import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, test } from 'node:test';
import { launchBrowser, openStep, progress, resetSandbox, shot, startStudio, watchBench } from './helpers/studio-sim.mjs';

const CANVAS = 'lab26/canvas';
/** A tall window, so the manual (which scrolls inside the page) is on screen whole in a screenshot. */
const TALL = { width: 1250, height: 2700 };
const PHONE = { width: 390, height: 844 };

const HOSTILE_TITLE = `<script>alert('xss')</script> & "quoted" <img src=x onerror=alert(1)>`;
const HOSTILE_ENCODED = '&lt;script&gt;alert(&#39;xss&#39;)&lt;/script&gt; &amp; &quot;quoted&quot; &lt;img src=x onerror=alert(1)&gt;';
const OPEN_ROWS = [49, 50, 53, 54, 59, 55];
const CLOSED_ROWS = [48, 51, 52, 66];
const ALL_ROWS = [48, 49, 50, 51, 52, 53, 54, 59, 55, 66];
/**
 * The common rule's target is about 250 visible words per step. This board is ten issues of real fixture data: their numbers, titles
 * and statuses are about 135 words before the step has said anything. So the step's own writing (`chrome`, everything but the rows)
 * is held to a budget of its own, and the whole step to one that has room for the data.
 */
const CHROME_BUDGET = 200;
const TOTAL_BUDGET = 325;
/** With an inspector open, which the learner asked for, the longest one (#55, seven dependencies) adds about 70 words. */
const INSPECTOR_TOTAL_BUDGET = 360;

let studio;
let browser;
let context;
/** What each page of the current test was shown by the browser: a dialog means the board turned text into markup. */
let dialogs;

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
  dialogs = [];
  context = await browser.newContext({ viewport: TALL });
});

afterEach(async () => {
  if (context) await context.close();
  assert.deepEqual(dialogs, [], 'no dialog may open: nothing the board shows may run');
});

/** A page that fails the test, at the end, on any dialog: the hostile title would raise one if it were ever read as markup. */
function watchDialogs(page) {
  page.on('dialog', async (dialog) => {
    dialogs.push(`${dialog.type()}: ${dialog.message()}`);
    await dialog.dismiss();
  });
}

const squash = (value) => value.replace(/\s+/g, ' ').trim();
const sim = (page) => page.locator('section.sim-frame');
const button = (page, name) => sim(page).getByRole('button', { name, exact: true });
const rowOf = (page, issue) => sim(page).locator(`[data-brd-row="${issue}"]`);
const rowNumbers = async (page) => (await sim(page).locator('[data-brd-row]').evaluateAll((rows) => rows.map((row) => Number(row.dataset.brdRow))));
const statusOf = async (page, issue) => squash(await rowOf(page, issue).locator('[data-brd="status"]').innerText());
const titleOf = async (page, issue) => rowOf(page, issue).locator('[data-brd="title"]').innerText();
const summaryOf = async (page) => squash(await sim(page).locator('[data-brd="summary"]').innerText());
const inspector = (page) => sim(page).locator('[data-brd="inspector"]');

/** The names of the pressed toggle buttons in the frame, in order. */
const pressedNames = (page) =>
  sim(page).locator('button.brd-choice[aria-pressed="true"]').evaluateAll((buttons) => buttons.map((entry) => entry.textContent.trim()));

/** Wait for the frame's polite live region to say `text`: it is cleared, then set a moment later, so it is read again. */
const liveSays = (page, text) =>
  page.waitForFunction((expected) => document.querySelector('.sim-live')?.textContent.includes(expected), text);

/** Press Tab (or `key`) from where focus is until it lands on `target`: the keyboard path, with no click and no focus() call. */
async function tabTo(page, target, { key = 'Tab', limit = 60 } = {}) {
  for (let presses = 0; presses <= limit; presses += 1) {
    if (await target.evaluate((element) => element === document.activeElement)) return;
    await page.keyboard.press(key);
  }
  assert.fail(`${key} did not reach the control within ${limit} presses`);
}

/**
 * A screenshot that is evidence, not an assertion. The first capture of a page that has only just opened sometimes fails in the
 * browser itself (Page.captureScreenshot: Unable to capture screenshot), so it gets one more try after the page has settled.
 */
async function snap(page, name) {
  try {
    return await shot(page, name);
  } catch {
    await page.waitForTimeout(600);
    return shot(page, name);
  }
}

async function openBoard(options = {}) {
  const page = await openStep(options.context ?? context, studio.base, { lab: 26, stepIdx: 0 });
  watchDialogs(page);
  return { page, bench: watchBench(page) };
}

// ── A1: the board ────────────────────────────────────────────────────────────

test('lab26.a1.theStepOpensWithAnAmberSimulationOfTheFixtureBoardAndItsProvenance', async () => {
  const { page, bench } = await openBoard();

  assert.match(await page.locator('.manual .eyebrow').innerText(), /simulated/i, 'the step is badged as a simulation');
  assert.equal(await page.locator('.manual h1').innerText(), 'Filter the board and inspect escaped text');
  assert.match(await page.locator('.manual .note').first().innerText(), /^Privilege and admin boundary\./);
  assert.equal(await sim(page).count(), 1);
  assert.match(await sim(page).locator('.badge.sim').innerText(), /simulated/i);
  assert.match(await sim(page).locator('.sim-foot').innerText(), /Simulated in your browser/);
  assert.match(await page.locator('.verify-card').first().innerText(), /Finish the simulation above to complete this step\./);

  // Simulated · Fixture, then the fixture's own provenance, then ten rows in fixture order, with nothing applied yet.
  assert.equal(squash(await sim(page).locator('[data-brd="mode"]').textContent()), 'Simulated · Fixture');
  assert.equal(await sim(page).locator('[data-brd="sourceRepo"]').innerText(), 'ms-mfg-community/day-in-the-life-copilot-lab');
  assert.equal(await sim(page).locator('[data-brd="capturedAt"]').innerText(), '2026-10-01T23:00:00Z');
  assert.equal(await sim(page).locator('[data-brd="schemaVersion"]').innerText(), 'v1');
  assert.deepEqual(await rowNumbers(page), ALL_ROWS);
  assert.equal(await summaryOf(page), 'All: 10 of 10 issues');
  assert.deepEqual(await pressedNames(page), ['EPIC-001 board', 'All', 'Any label']);
  assert.equal(await inspector(page).count(), 0, 'nothing is inspected yet');
  assert.match(await sim(page).locator('[data-brd="bundled"]').innerText(), /bundled example, not your workspace code/);
  assert.deepEqual(await progress(page), {});
  bench.assertNoBenchCalls();
  await snap(page, 'lab26-opening-the-board.png');
});

test('lab26.a1.1.openShowsSixRows_53IsReady_59IsBlockedBy53', async () => {
  const { page, bench } = await openBoard();

  await button(page, 'Open').click();

  assert.deepEqual(await rowNumbers(page), OPEN_ROWS);
  assert.equal(await summaryOf(page), 'Open: 6 of 10 issues');
  assert.equal(await statusOf(page, 53), 'ready');
  assert.equal(await statusOf(page, 59), 'blocked by 53');
  assert.equal(await rowOf(page, 53).getAttribute('data-tone'), 'ready');
  assert.equal(await rowOf(page, 59).getAttribute('data-tone'), 'blocked');
  assert.deepEqual(await pressedNames(page), ['EPIC-001 board', 'Open', 'Any label']);
  await liveSays(page, 'Open: 6 of 10 issues. 4 ready, 2 blocked.');
  bench.assertNoBenchCalls();
  await snap(page, 'lab26-1-open-six-rows.png');
});

test('lab26.a1.2.closedShowsFourRows', async () => {
  const { page, bench } = await openBoard();

  await button(page, 'Closed').click();

  assert.deepEqual(await rowNumbers(page), CLOSED_ROWS);
  assert.equal(await summaryOf(page), 'Closed: 4 of 10 issues');
  for (const issue of CLOSED_ROWS) assert.equal(await statusOf(page, issue), 'closed', `#${issue}`);
  assert.deepEqual(await pressedNames(page), ['EPIC-001 board', 'Closed', 'Any label']);
  await liveSays(page, 'Closed: 4 of 10 issues. 4 closed.');
  bench.assertNoBenchCalls();
  await snap(page, 'lab26-2-closed-four-rows.png');
});

test('lab26.a1.3.theAgenticWorkflowsLabelShowsIssue53Only_andItStaysReadyAlthoughItsDependencyIsHidden', async () => {
  const { page, bench } = await openBoard();

  await button(page, 'agentic-workflows').click();

  assert.deepEqual(await rowNumbers(page), [53]);
  assert.equal(await statusOf(page, 53), 'ready', 'readiness was computed on the whole fixture before the label hid #52');
  assert.equal(await summaryOf(page), 'Label agentic-workflows: 1 of 10 issues');
  assert.equal(
    squash(await sim(page).locator('[data-brd="hidden-dependency"]').innerText()),
    '#53 is ready because #52 is closed (hidden here, not absent) — readiness runs on all 10 issues first.',
  );
  assert.deepEqual(await pressedNames(page), ['EPIC-001 board', 'agentic-workflows'], 'the label is the one filter, so no state button reads as pressed');
  bench.assertNoBenchCalls();
  await snap(page, 'lab26-3-label-issue-53-only.png');
});

// "All" is the way back from a label, and its aria-pressed is what a screen reader says about it: while the label hides nine of the ten
// issues it must not read as pressed, and pressing it, by click or by keyboard, must show every issue again and say so.
for (const way of ['Click', 'Space', 'Enter']) {
  test(`lab26.a1.3.allUndoesTheLabelFilter_by${way}_andIsNotPressedWhileNineIssuesAreHidden`, async () => {
    const { page, bench } = await openBoard();

    await button(page, 'agentic-workflows').click();
    assert.deepEqual(await rowNumbers(page), [53]);
    for (const name of ['All', 'Open', 'Closed']) {
      assert.equal(await button(page, name).getAttribute('aria-pressed'), 'false', `${name} is not pressed while the label hides nine issues`);
    }
    assert.deepEqual(await pressedNames(page), ['EPIC-001 board', 'agentic-workflows']);
    await liveSays(page, 'Label agentic-workflows: 1 of 10 issues. 1 ready.');

    if (way === 'Click') {
      await button(page, 'All').click();
    } else {
      await button(page, 'All').focus();
      await page.keyboard.press(way);
    }

    assert.deepEqual(await rowNumbers(page), ALL_ROWS, 'All shows every issue again');
    assert.equal(await summaryOf(page), 'All: 10 of 10 issues');
    assert.deepEqual(await pressedNames(page), ['EPIC-001 board', 'All', 'Any label']);
    assert.equal(await button(page, 'All').getAttribute('aria-pressed'), 'true');
    assert.equal(await button(page, 'agentic-workflows').getAttribute('aria-pressed'), 'false');
    assert.equal(await sim(page).locator('[data-brd="hidden-dependency"]').count(), 0, 'nothing is hidden, so there is nothing to explain');
    await liveSays(page, 'All: 10 of 10 issues. 4 ready, 2 blocked, 4 closed.');
    bench.assertNoBenchCalls();
    if (way === 'Click') await snap(page, 'lab26-3-all-undoes-the-label.png');
  });
}

test('lab26.a1.theOpenFilterAlsoHidesIssue52_andExplainsDirectlyBelowTheSummary', async () => {
  const { page, bench } = await openBoard();

  await button(page, 'Open').click();

  assert.equal(await sim(page).locator('[data-brd-row="52"]').count(), 0, '#52 is closed, so Open hides it');
  assert.match(
    await sim(page).locator('[data-brd="hidden-dependency"]').innerText(),
    /#53 is ready because #52 is closed \(hidden here, not absent\)/,
  );
  const order = await sim(page).evaluate((frame) => {
    const summary = frame.querySelector('[data-brd="summary"]');
    const note = frame.querySelector('[data-brd="hidden-dependency"]');
    const rows = frame.querySelector('[data-brd="rows"]');
    const before = (a, b) => Boolean(a && b && (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING));
    return { summaryThenNote: before(summary, note), noteThenRows: before(note, rows) };
  });
  assert.deepEqual(
    order,
    { summaryThenNote: true, noteThenRows: true },
    'the readiness explanation sits directly under the summary count, above the rows',
  );
  await button(page, 'Closed').click();
  assert.equal(await sim(page).locator('[data-brd="hidden-dependency"]').count(), 0, 'Closed hides nothing a ready row needs');
  bench.assertNoBenchCalls();
});

test('lab26.a1.4.theHostileTitleIsLiteralTextAndNothingRuns_andTheInspectorShowsTheEncodedOutput', async () => {
  // The page fails the test on any dialog (see watchDialogs): the title holds <img src=x onerror=alert(1)>. A stub that records
  // alert() calls is the second net, for a page that raised one without a dialog event reaching the test.
  await context.addInitScript(() => {
    window.__alerts = [];
    window.alert = (message) => window.__alerts.push(String(message));
  });
  const { page, bench } = await openBoard();

  await button(page, 'Adversarial board').click();
  assert.deepEqual(await rowNumbers(page), [999]);
  assert.equal(await titleOf(page, 999), HOSTILE_TITLE, 'the title displays literally');
  assert.equal(await statusOf(page, 999), 'ready');
  await button(page, 'Inspect #999').click();

  assert.equal(await inspector(page).locator('[data-brd="raw"]').innerText(), HOSTILE_TITLE);
  assert.equal(await inspector(page).locator('[data-brd="encoded"]').innerText(), HOSTILE_ENCODED);
  assert.equal(
    squash(await inspector(page).locator('[data-brd="encoded-line"]').innerText()),
    "Encoded: & → &amp; · < → &lt; · > → &gt; · \" → &quot; · ' → &#39;",
  );
  assert.equal(await inspector(page).locator('[data-brd="label"] .brd-text').first().innerText(), '<b>bold-label</b>');
  assert.equal(await inspector(page).locator('[data-brd="label"] .brd-text').nth(1).innerText(), '&lt;b&gt;bold-label&lt;/b&gt;');

  // Nothing was made from the text: no image, no script and no bold element anywhere, and the title cell holds text and nothing else.
  assert.equal(await page.locator('img[src="x"]').count(), 0, 'no img[src="x"] on the page');
  assert.equal(await sim(page).locator('img[src="x"]').count(), 0, 'no img[src="x"] inside the simulation');
  assert.equal(await sim(page).locator('script').count(), 0, 'no script element inside the simulation');
  assert.equal(await sim(page).locator('b').count(), 0, 'the hostile label is text too: no b element');
  assert.equal(await sim(page).locator('img').count(), 0);
  assert.equal(await rowOf(page, 999).locator('[data-brd="title"]').evaluate((element) => element.children.length), 0);
  assert.equal(await inspector(page).locator('[data-brd="raw"]').evaluate((element) => element.children.length), 0);

  // Give an error handler that was never meant to be there the moment it would need, then check that nothing ran.
  await page.waitForTimeout(500);
  assert.deepEqual(await page.evaluate(() => window.__alerts), [], 'alert() was never called');
  bench.assertNoBenchCalls();
  await snap(page, 'lab26-4-hostile-title-literal-and-encoded.png');
});

test('lab26.a1.theInspectorOnABenignRowShowsTheSameTextUnchangedAndMarksPullRequestsAndChecksAsSynthetic', async () => {
  const { page, bench } = await openBoard();

  await button(page, 'Inspect #59').click();

  const panel = inspector(page);
  assert.equal(await panel.locator('[data-brd="raw"]').innerText(), 'Lab 26 - GitHub Copilot App canvases for applied SDLC operations (EPIC-001 U6)');
  assert.equal(await panel.locator('[data-brd="encoded"]').innerText(), await panel.locator('[data-brd="raw"]').innerText());
  assert.match(await panel.locator('[data-brd="encoded-line"]').innerText(), /^No special characters, so the output is the same text\.$/);
  assert.match(await panel.innerText(), /Synthetic details, invented for teaching/);
  assert.match(await panel.innerText(), /Linked PR #63 open: Lab 26: Copilot App canvases for SDLC operations/);
  assert.match(await panel.innerText(), /Check ci \/ packaging: pending/);
  assert.match(await panel.locator('[data-brd="depends-on"]').innerText(), /Depends on #53 \(open\)/);
  assert.equal(await button(page, 'Inspect #59').getAttribute('aria-pressed'), 'true');
  await liveSays(page, 'Inspecting #59.');

  await button(page, 'Inspect #59').click();
  assert.equal(await inspector(page).count(), 0, 'pressing it again closes the inspector');
  await liveSays(page, 'Inspector closed.');
  bench.assertNoBenchCalls();
});

test('lab26.a1.theRecentRunsAndTheFixtureNoteAreInAClosedDrawerMarkedSynthetic', async () => {
  const { page, bench } = await openBoard();
  const drawer = sim(page).locator('details.kit-drawer', { hasText: 'Fixture: epic, note, synthetic runs' });

  assert.equal(await drawer.getAttribute('open'), null, 'closed until the learner opens it');
  assert.match(await drawer.locator('summary').innerText(), /synthetic/);
  await drawer.locator('summary').click();
  assert.match(await drawer.innerText(), /Epic #47: \[Epic\] Enterprise Agentic SDLC Harness/);
  assert.match(await drawer.innerText(), /Recent workflow runs, synthetic/);
  assert.match(await drawer.innerText(), /weekly-content-audit — completed \/ success — 2026-09-28T05:00:00Z/);
  assert.match(await drawer.innerText(), /Fixture note: Issue number\/title\/state\/labels below are a real, frozen snapshot/);
  bench.assertNoBenchCalls();
});

test('lab26.a1.5.filtersAndTheInspectorWorkByKeyboardAloneWithReducedMotionAndAriaPressed', async () => {
  await context.close();
  context = await browser.newContext({ viewport: TALL, reducedMotion: 'reduce' });
  const { page, bench } = await openBoard();
  assert.equal(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches), true);
  // Start from the frame's own Reset button, which is what a keyboard user reaches as they enter the simulation.
  await button(page, 'Reset ↺').focus();

  // Every filter button is a toggle: it carries aria-pressed, and exactly one of each group is pressed.
  const groups = await sim(page).locator('[role="group"]').evaluateAll((all) =>
    all.map((group) => ({
      name: group.getAttribute('aria-labelledby') ? document.getElementById(group.getAttribute('aria-labelledby')).textContent : '',
      states: [...group.querySelectorAll('button')].map((entry) => entry.getAttribute('aria-pressed')),
    })),
  );
  assert.deepEqual(groups.map((group) => group.name), ['Fixture', 'State', 'Label']);
  for (const group of groups) {
    assert.ok(group.states.every((state) => state === 'true' || state === 'false'), `${group.name}: every button has aria-pressed`);
    assert.equal(group.states.filter((state) => state === 'true').length, 1, `${group.name}: exactly one is pressed`);
  }

  // Open, with Enter: six rows.
  await tabTo(page, button(page, 'Open'));
  await page.keyboard.press('Enter');
  assert.deepEqual(await rowNumbers(page), OPEN_ROWS);
  assert.equal(await button(page, 'Open').getAttribute('aria-pressed'), 'true');
  assert.equal(await button(page, 'All').getAttribute('aria-pressed'), 'false');

  // Closed, with Space: four rows.
  await tabTo(page, button(page, 'Closed'));
  await page.keyboard.press('Space');
  assert.deepEqual(await rowNumbers(page), CLOSED_ROWS);

  // The adversarial board, then the hostile row's inspector, with the keyboard alone: that completes the step.
  await tabTo(page, button(page, 'Adversarial board'), { key: 'Shift+Tab' });
  await page.keyboard.press('Enter');
  assert.deepEqual(await rowNumbers(page), [999]);
  await tabTo(page, button(page, 'Inspect #999'));
  await page.keyboard.press('Enter');
  assert.equal(await inspector(page).locator('[data-brd="encoded"]').innerText(), HOSTILE_ENCODED);
  assert.equal((await progress(page))[CANVAS], true, 'the keyboard alone completed the step');

  assert.equal(await page.evaluate(() => document.getAnimations().length), 0, 'nothing animates under reduced motion');
  bench.assertNoBenchCalls();
  await snap(page, 'lab26-5-keyboard-with-reduced-motion.png');
});

test('lab26.a1.5.keyboardCanReplaceAnActiveLabelAndClearItWithoutClosingAVisibleInspector', async () => {
  const { page, bench } = await openBoard();
  await button(page, 'agentic-workflows').click();
  await button(page, 'Inspect #53').click();

  // Both labels are on #53. Replacing the label must expand the board without dismissing its inspector.
  await tabTo(page, button(page, 'documentation'), { key: 'Shift+Tab' });
  await page.keyboard.press('Space');
  assert.deepEqual(await rowNumbers(page), ALL_ROWS, 'the second label replaces the first instead of leaving its subset');
  assert.deepEqual(await pressedNames(page), ['EPIC-001 board', 'documentation']);
  assert.equal(await button(page, 'Inspect #53').getAttribute('aria-pressed'), 'true');
  assert.match(await inspector(page).innerText(), /Depends on #52 \(closed\)/);
  await liveSays(page, 'Label documentation: 10 of 10 issues.');

  await tabTo(page, button(page, 'Any label'), { key: 'Shift+Tab' });
  await page.keyboard.press('Enter');
  assert.deepEqual(await pressedNames(page), ['EPIC-001 board', 'All', 'Any label']);
  assert.equal(await summaryOf(page), 'All: 10 of 10 issues');
  assert.equal(await button(page, 'Inspect #53').getAttribute('aria-pressed'), 'true');
  bench.assertNoBenchCalls();
});

test('lab26.a1.theStepCompletesOnlyAfterOpenClosedAndTheHostileRow_andResetKeepsTheProgress', async () => {
  const { page, bench } = await openBoard();
  const card = page.locator('.verify-card').first();

  await button(page, 'Open').click();
  assert.deepEqual(await progress(page), {}, 'Open alone does not complete it');
  await button(page, 'Closed').click();
  assert.deepEqual(await progress(page), {}, 'Open and Closed do not complete it');
  assert.match(await sim(page).locator('[data-brd="todo"]').innerText(), /Applied Open[\s\S]*Applied Closed[\s\S]*Adversarial: inspect #999/);
  await button(page, 'Adversarial board').click();
  assert.deepEqual(await progress(page), {}, 'loading the adversarial board does not complete it');
  assert.match(await card.innerText(), /Finish the simulation above/);

  await button(page, 'Inspect #999').click();
  assert.deepEqual(await progress(page), { [CANVAS]: true });
  assert.match(await sim(page).locator('.sim-chip').innerText(), /Step complete/);
  assert.match(await card.innerText(), /Step complete ✓/);
  assert.match(await sim(page).locator('[data-brd="todo"]').innerText(), /Applied Open[\s\S]*Applied Closed[\s\S]*Inspected #999/);
  await liveSays(page, 'Step complete.');
  assert.match(await page.locator('.rail-track-progress').nth(4).innerText(), /^1\/\d+$/, 'the rail counts it');

  // Reset starts the board over and keeps the progress.
  await button(page, 'Reset ↺').click();
  assert.deepEqual(await rowNumbers(page), ALL_ROWS);
  assert.equal(await inspector(page).count(), 0);
  assert.deepEqual(await pressedNames(page), ['EPIC-001 board', 'All', 'Any label']);
  assert.deepEqual(await progress(page), { [CANVAS]: true });
  await liveSays(page, 'Simulation reset.');
  bench.assertNoBenchCalls();
  await snap(page, 'lab26-completes-the-step-and-reset-keeps-it.png');
});

test('lab26.a1.theStepCompletesOnOpenWhenTheHostileInspectorAndClosedCameFirst', async () => {
  const { page, bench } = await openBoard();

  await button(page, 'Adversarial board').click();
  await button(page, 'Inspect #999').click();
  assert.deepEqual(await progress(page), {}, 'the inspector alone does not complete it');
  await button(page, 'Closed').click();
  assert.deepEqual(await rowNumbers(page), [], 'the adversarial issue is not closed');
  await button(page, 'EPIC-001 board').click();
  assert.deepEqual(await progress(page), {}, 'switching back does not count as applying Open');

  await button(page, 'Open').click();
  assert.deepEqual(await rowNumbers(page), OPEN_ROWS);
  assert.deepEqual(await progress(page), { [CANVAS]: true }, 'the final filter completes the step without reopening the inspector');
  await liveSays(page, 'Step complete.');
  bench.assertNoBenchCalls();
});

test('lab26.a1.theFiltersMayBeAppliedAfterSwitchingToTheAdversarialBoardAndStillCount', async () => {
  const { page, bench } = await openBoard();

  await button(page, 'Adversarial board').click();
  await button(page, 'Open').click();
  await button(page, 'Closed').click();
  assert.deepEqual(await rowNumbers(page), [], 'Closed holds no issue of the adversarial board');
  assert.equal(await summaryOf(page), 'Closed: 0 of 1 issue');
  assert.equal(squash(await sim(page).locator('[data-brd="empty"]').innerText()), 'No issue matches this filter.');
  assert.equal(await sim(page).locator('[data-brd="rows"]').count(), 0, 'an empty board shows its message and no empty list');
  await liveSays(page, 'Closed: 0 of 1 issue. No issue matches.');
  assert.deepEqual(await progress(page), {}, 'no inspector yet');
  await button(page, 'All').click();
  await button(page, 'Inspect #999').click();

  assert.deepEqual(await progress(page), { [CANVAS]: true });
  bench.assertNoBenchCalls();
});

test('lab26.a1.aFilterNeverCompletesItAndInspectingAnotherRowDoesNotCountForTheHostileOne', async () => {
  const { page, bench } = await openBoard();

  await button(page, 'Open').click();
  await button(page, 'Closed').click();
  await button(page, 'All').click();
  await button(page, 'Inspect #53').click();
  await button(page, 'Inspect #59').click();

  assert.deepEqual(await progress(page), {}, 'inspecting benign rows does not complete the step');
  assert.match(await sim(page).locator('[data-brd="todo"]').innerText(), /Adversarial: inspect #999/);
  bench.assertNoBenchCalls();
});

test('lab26.a1.theHostileLabelIsATextChoiceThatFiltersLikeAnyOtherAndRunsNothing', async () => {
  const { page, bench } = await openBoard();

  await button(page, 'Adversarial board').click();
  await button(page, '<b>bold-label</b>').click();

  assert.deepEqual(await rowNumbers(page), [999]);
  assert.equal(await summaryOf(page), 'Label <b>bold-label</b>: 1 of 1 issue', 'the label names itself as text in the summary');
  await liveSays(page, 'Label <b>bold-label</b>: 1 of 1 issue. 1 ready.');
  assert.deepEqual(await pressedNames(page), ['Adversarial board', '<b>bold-label</b>']);
  assert.equal(await sim(page).locator('b').count(), 0, 'no b element: the label is text in the chip, the summary and the inspector');
  await button(page, 'Inspect #999').click();
  assert.equal(await sim(page).locator('b').count(), 0);
  bench.assertNoBenchCalls();
  await snap(page, 'lab26-4-hostile-label-filter-is-text.png');
});

test('lab26.a1.aFilterThatHidesTheInspectedRowClosesItsInspector_andSwitchingBoardsStartsFromAll', async () => {
  const { page, bench } = await openBoard();

  await button(page, 'Inspect #53').click();
  assert.equal(await inspector(page).count(), 1);
  await button(page, 'Closed').click();
  assert.equal(await inspector(page).count(), 0, '#53 is not on the Closed board, so there is no inspector for it');
  await button(page, 'Open').click();
  assert.equal(await inspector(page).count(), 0, 'it does not come back by itself');

  await button(page, 'agentic-workflows').click();
  await button(page, 'Adversarial board').click();
  assert.deepEqual(await pressedNames(page), ['Adversarial board', 'All', 'Any label']);
  assert.deepEqual(await rowNumbers(page), [999]);
  const choices = await sim(page).locator('button.brd-choice').evaluateAll((buttons) => buttons.map((entry) => entry.textContent.trim()));
  assert.deepEqual(choices.slice(-2), ['Any label', '<b>bold-label</b>'], 'the adversarial board offers its own label, as text');
  bench.assertNoBenchCalls();
});

test('lab26.a1.theBoardFitsTheManualColumnAndAPhoneWithNoHorizontalScroll', async () => {
  // At 390 px the studio leaves the manual about 190 px beside its rail, and a long inline <code> elsewhere in the step (the
  // privilege note, the closed reference drawer) can run wider there. So this is about the simulation: the page does not
  // scroll sideways, the frame stays inside the manual's content box, and nothing inside the frame sticks out of it.
  for (const viewport of [TALL, PHONE]) {
    const phone = await browser.newContext({ viewport });
    const page = await openStep(phone, studio.base, { lab: 26, stepIdx: 0 });
    watchDialogs(page);
    await button(page, 'Open').click();
    await button(page, 'Inspect #55').click();
    await button(page, 'Adversarial board').click();
    await button(page, 'Inspect #999').click();

    const overflow = await page.evaluate(() => {
      const frame = document.querySelector('section.sim-frame');
      const edge = frame.getBoundingClientRect().right;
      const inner = document.querySelector('.manual-inner');
      const column = inner.getBoundingClientRect().right - parseFloat(getComputedStyle(inner).paddingRight);
      return {
        page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        frameBeyondTheColumn: Math.max(0, Math.round(edge - column)),
        beyondTheFrame: [...frame.querySelectorAll('*')]
          .filter((element) => element.getBoundingClientRect().right > edge + 1)
          .map((element) => `${element.tagName}.${element.className}`),
      };
    });
    assert.deepEqual(overflow, { page: 0, frameBeyondTheColumn: 0, beyondTheFrame: [] }, `${viewport.width}px wide`);
    await snap(page, `lab26-no-horizontal-overflow-${viewport.width}.png`);
    await phone.close();
  }
});

// ── A2: the figure ───────────────────────────────────────────────────────────

test('lab26.a2.theFigureFollowsThePrivilegeNoteAndEnlargeEscAndTheTextDescriptionAllWork', async () => {
  const { page, bench } = await openBoard();
  const figure = page.locator('figure.kit-figure');

  assert.equal(await figure.count(), 1);
  const order = await page.evaluate(() => {
    const note = document.querySelector('.manual .note');
    const fig = document.querySelector('figure.kit-figure');
    const frame = document.querySelector('section.sim-frame');
    const before = (a, b) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    return { noteThenFigure: before(note, fig), figureThenFrame: before(fig, frame) };
  });
  assert.deepEqual(order, { noteThenFigure: true, figureThenFrame: true });
  await figure.locator('img').first().scrollIntoViewIfNeeded();
  await page.waitForFunction(() => document.querySelector('figure.kit-figure img')?.naturalWidth > 0);
  const caption = squash(await figure.locator('figcaption').innerText());
  assert.match(caption, /display → action request → host → updated display/i);
  assert.match(caption, /capability token/);
  assert.match(caption, /boundary/);
  assert.match(await figure.locator('img').first().getAttribute('alt'), /^Lab 26 live execution capture: Copilot App canvases/);

  // The text description opens and holds the SVG's own description.
  await figure.locator('details.kit-figure-desc > summary').click();
  assert.match(await figure.locator('details.kit-figure-desc').innerText(), /per-instance window\.CAPABILITY_TOKEN required for mutating actions/);

  // Enlarge opens a modal dialog with the picture and the zoom buttons; Esc closes it and focus goes back to the button.
  const enlarge = figure.getByRole('button', { name: 'Enlarge ⤢' });
  await enlarge.click();
  const dialog = page.locator('dialog.kit-dialog[open]');
  await dialog.waitFor();
  assert.match(await dialog.locator('.kit-dialog-title').innerText(), /^Lab 26 live execution capture/);
  assert.equal(await dialog.locator('img').count(), 1);
  const zooms = await dialog.locator('.kit-zoom button').allInnerTexts();
  for (const zoom of ['Fit', '100%', '150%']) assert.ok(zooms.includes(zoom), `the dialog offers ${zoom}`);
  await snap(page, 'lab26-figure-enlarged.png');
  await page.keyboard.press('Escape');
  await page.locator('dialog.kit-dialog[open]').waitFor({ state: 'detached' });
  assert.equal(await enlarge.evaluate((element) => element === document.activeElement), true, 'focus returns to Enlarge');
  bench.assertNoBenchCalls();
  await snap(page, 'lab26-figure-closed.png');
});

test('lab26.a2.theFigureIsNotTheOnlyWayToLearnTheCaptionsPoint_theBoardBelowStillWorksWithTheFigureEnlarged', async () => {
  // Enlarge is a modal dialog; closing it must leave the board exactly as it was, and the board must stay operable afterwards.
  const { page, bench } = await openBoard();
  await button(page, 'Open').click();
  await page.locator('figure.kit-figure').getByRole('button', { name: 'Enlarge ⤢' }).click();
  await page.locator('dialog.kit-dialog[open]').waitFor();
  await page.keyboard.press('Escape');
  await page.locator('dialog.kit-dialog[open]').waitFor({ state: 'detached' });

  assert.deepEqual(await rowNumbers(page), OPEN_ROWS, 'the board is as the learner left it');
  await button(page, 'Closed').click();
  assert.deepEqual(await rowNumbers(page), CLOSED_ROWS);
  bench.assertNoBenchCalls();
});

// ── A3: the optional bench (local only: the hosted studio's bench needs a sign-in this test never makes) ────────

/** True, after marking the test skipped, when the studio is a hosted one: its bench terminal is never driven. */
function benchOnly(t) {
  if (!studio.hosted) return false;
  t.skip('a bench-terminal check, skipped against a hosted studio');
  return true;
}

const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** A file card, found by the path in its head: the label on its button changes once it is written, its head does not. */
const fileCard = (page, file) =>
  page.locator('.manual .snippet').filter({ has: page.locator('.snippet-head span').filter({ hasText: new RegExp(`^${escapeRegExp(file)}$`) }) });
const FILTER_PATH = '.github/extensions/sdlc-filter/filter.mjs';
const LISTING = 'project:enterprise-sdlc-workbench [running] — canvases: sdlc-board, code-map, release-composer';

test('lab26.a3.theBenchDrawerKeepsTheCardAndTheCmd_theCmdShowsTheSimListingAndNoCopilotStartIsRequested_andVerifyStillPasses', async (t) => {
  if (benchOnly(t)) return;
  const page = await openStep(context, studio.base, { lab: 26, stepIdx: 0 });
  watchDialogs(page);
  const bench = watchBench(page);
  const drawer = page.locator('details.bench-drawer');

  assert.equal(await drawer.count(), 1, 'one bench drawer');
  assert.equal(await drawer.getAttribute('open'), null, 'closed until the learner opens it');
  assert.equal(await page.locator('.manual .snippet').first().isVisible(), false, 'the cards are inside the closed drawer');
  await drawer.locator('summary').click();
  const card = fileCard(page, FILTER_PATH);
  await card.getByRole('button', { name: 'Insert for me ▸', exact: true }).click();
  await card.getByRole('button', { name: 'Written ✓', exact: true }).waitFor();

  // The Cmd is the one card with a Run it button: the original label, one shell line, and no restart.
  const cmd = page.locator('.manual .snippet').filter({ has: page.getByRole('button', { name: 'Run it ▸', exact: true }) });
  assert.equal(await cmd.count(), 1, 'exactly one Cmd');
  assert.equal(await cmd.locator('.snippet-head span').first().innerText(), 'Inspect the workbench extension and canvas registration');
  assert.equal((await cmd.locator('.snippet-head').innerText()).includes('restarts the session'), false, 'it no longer restarts a session');
  assert.deepEqual((await cmd.locator('pre').innerText()).split('\n'), ['$ copilot extensions']);
  await page.getByRole('button', { name: 'Terminal', exact: true }).click();
  await page.getByLabel('Terminal input').fill('clear');
  await page.getByLabel('Terminal input').press('Enter');
  await page.waitForFunction(() => document.querySelectorAll('.terminal .term-line, .terminal .term-cmd').length === 0);
  await cmd.getByRole('button', { name: 'Run it ▸', exact: true }).click();
  await page.locator('.terminal .term-line', { hasText: LISTING }).first().waitFor();

  // The simulated listing, tagged SIM like every line of it, and no Copilot session: the one line sent was `copilot extensions`.
  assert.equal(await page.locator('.terminal .term-line').count(), 1, 'the listing is the only output line');
  assert.equal(await page.locator('.terminal .term-line:not(:has(.sim-tag))').count(), 0, 'every line carries the SIM tag');
  assert.equal(await page.locator('.terminal .term-line.error').count(), 0, 'the Cmd runs cleanly');
  assert.deepEqual(bench.terminalLines(), ['copilot extensions']);
  assert.deepEqual(
    bench.calls.filter((call) => /\/api\/copilot/.test(call.path)).map((call) => call.path),
    [],
    'no live Copilot session was requested',
  );
  assert.match(await page.locator('.terminal .term-scroll').innerText(), /SIM/);

  // The optional Verify card passes on the same file, and it completes the step as it always did.
  const verify = page.locator('.verify-card').getByRole('button', { name: 'Verify ▸', exact: true });
  await verify.click();
  await page.locator('.verify-msg.pass').waitFor();
  assert.match(await page.locator('.verify-msg.pass').innerText(), /Canvas filter and HTML escaper executed and verified/);
  assert.equal((await progress(page))[CANVAS], true);
  await snap(page, 'lab26-a3-bench-cmd-lists-the-workbench-and-verify-passes.png');
});

test('lab26.a3.verifyFailsWithGuidanceUntilTheCardIsWritten_andTheBoardNeverNeededIt', async (t) => {
  if (benchOnly(t)) return;
  const page = await openStep(context, studio.base, { lab: 26, stepIdx: 0 });
  watchDialogs(page);

  await page.locator('.verify-card').getByRole('button', { name: 'Verify ▸', exact: true }).click();
  await page.locator('.verify-msg.fail').waitFor();

  assert.match(await page.locator('.verify-msg.fail').innerText(), /filter\.mjs/);
  assert.deepEqual(await progress(page), {}, 'a failed bench check completes nothing');
  assert.match(await page.locator('.verify-card').first().innerText(), /Finish the simulation above/);
});

// ── A1 again: how much a reader has to read ──────────────────────────────────

/**
 * Words a reader sees in the step outside drawers and the privilege note. A word is a token with a letter or a digit in it, so an
 * arrow or a tick mark is not one, and the text is read the way a reader sees it (innerText), so two elements that sit side by side
 * are two words. A closed drawer is down to its summary, because its content is not rendered. `rows` is the part of that which is
 * the board's own data: the issue rows, with an inspector when one is open.
 */
const visibleWords = (page) =>
  page.locator('.manual-inner').evaluate((root) => {
    const words = (text) => text.split(/\s+/).filter((token) => /[\p{L}\p{N}]/u.test(token)).length;
    const hidden = [...root.querySelectorAll('.note, .step-nav')].reduce((sum, element) => sum + words(element.innerText), 0);
    const live = [...root.querySelectorAll('.sim-live')].reduce((sum, element) => sum + words(element.textContent ?? ''), 0);
    const total = words(root.innerText) - hidden - live;
    const rows = words(root.querySelector('[data-brd="rows"]')?.innerText ?? '');
    return { total, rows, chrome: total - rows };
  });

test('lab26.a1.theStepStaysWithinTheWordBudgetAtTheStartAndWithTheInspectorOpen', async (t) => {
  const { page } = await openBoard();
  const counts = { start: await visibleWords(page) };

  await button(page, 'Open').click();
  counts.open = await visibleWords(page);
  await button(page, 'Inspect #55').click();
  counts.openWithABenignInspector = await visibleWords(page);
  await button(page, 'Adversarial board').click();
  await button(page, 'Inspect #999').click();
  counts.hostileInspector = await visibleWords(page);

  t.diagnostic(`lab26 visible words: ${JSON.stringify(counts)}`);
  assert.ok(counts.start.total >= 100, `the count is real: ${counts.start.total} words at the start`);
  // What the step itself says, with the board's rows set aside, stays lean in every state; the whole step is within the budget
  // at the start and after a filter, and with an inspector open, which the learner asked for, it has room for the inspector.
  for (const [state, { chrome }] of Object.entries(counts)) assert.ok(chrome <= CHROME_BUDGET, `${state}: ${chrome} words outside the rows, over ${CHROME_BUDGET}`);
  for (const state of ['start', 'open']) {
    assert.ok(counts[state].total <= TOTAL_BUDGET, `${state}: ${counts[state].total} visible words, over ${TOTAL_BUDGET}`);
  }
  for (const state of ['openWithABenignInspector', 'hostileInspector']) {
    assert.ok(counts[state].total <= INSPECTOR_TOTAL_BUDGET, `${state}: ${counts[state].total} visible words, over ${INSPECTOR_TOTAL_BUDGET}`);
  }
});

// ── A4: the completion note and the quiz ─────────────────────────────────────

/** The trust step's body as a reader sees it, without the step's own Back and Next buttons. */
const trustBodyText = (page) =>
  page.locator('.manual-inner').evaluate((root) => {
    const clone = root.cloneNode(true);
    for (const navigation of clone.querySelectorAll('.step-nav')) navigation.remove();
    return clone.textContent ?? '';
  });

const TRUST = 'lab26/trust';

test('lab26.a4.trustTeachesSaveVsPublishAndTheTokenBeforeTheQuiz_andStaysUnder250Words', async (t) => {
  const page = await openStep(context, studio.base, { lab: 26, stepIdx: 1 });
  watchDialogs(page);
  const bench = watchBench(page);

  const words = await visibleWords(page);
  t.diagnostic(`lab26/trust visible words: ${JSON.stringify(words)}`);
  assert.ok(words.total <= 250, `trust step opens at ${words.total} visible words, over 250`);

  const intro = squash(await page.locator('.manual-inner p').first().innerText());
  assert.match(intro, /enterprise-sdlc-workbench/);
  assert.match(intro, /per-instance capability token/);
  assert.match(intro, /reversible local draft/);
  assert.match(intro, /separate external GitHub write/);
  assert.equal(/Every canvas extension in this repository/.test(intro), false);

  const drawer = page.locator('details.kit-drawer', { hasText: 'Reference: five workbench security invariants' });
  assert.equal(await drawer.count(), 1);
  assert.equal(await drawer.getAttribute('open'), null, 'invariants drawer starts closed');
  await drawer.locator('summary').click();
  assert.match(await drawer.innerText(), /five canvas security invariants/);
  bench.assertNoBenchCalls();
});

test('lab26.a4.beforeACorrectAnswerNoCompletionTextIsVisible_afterOneTheHandOffToLab27Is', async () => {
  const page = await openStep(context, studio.base, { lab: 26, stepIdx: 1 });
  watchDialogs(page);
  const bench = watchBench(page);
  const radios = page.locator('.quiz input[type=radio]');
  const check = page.getByRole('button', { name: 'Check answer ▸', exact: true });
  const HAND_OFF = /Lab 26 [Cc]omplete|Continue to|Lab 27|Evaluating Agents/;

  // Nothing to hand on to yet: not on arrival, not after a wrong answer.
  assert.equal(HAND_OFF.test(await trustBodyText(page)), false, 'no completion text on arrival');
  assert.equal(await page.locator('.manual .note').count(), 0, 'the completion note is gone from the body');
  assert.equal(await radios.count(), 3);
  await radios.nth(1).check();
  await check.click();
  await page.locator('.quiz-result.no').waitFor();
  assert.equal(HAND_OFF.test(await trustBodyText(page)), false, 'no completion text after a wrong answer');
  assert.deepEqual(await progress(page), {});

  // The right answer is the first option, and its success feedback is where the hand-off now lives.
  await radios.nth(0).check();
  await check.click();
  await page.locator('.quiz-result.ok').waitFor();
  const feedback = squash(await page.locator('.quiz-result.ok').innerText());
  assert.match(feedback, /^✓ Right\. Separating save_draft from publish keeps local iteration safe/);
  assert.match(feedback, /Lab 26 complete! Continue to Lab 27 — Evaluating Agents, Skills, and Models with Vally and AgentEvals/);
  assert.match(feedback, /close the Track 5 \(Labs 21–27\) enterprise agentic SDLC harness/);
  assert.deepEqual(await progress(page), { [TRUST]: true });
  bench.assertNoBenchCalls();
  await snap(page, 'lab26-a4-quiz-success-carries-the-hand-off.png');
});

test('lab26.a4.theQuizIsBalanced_noOptionIsLongerThanAFifteenthMoreThanTheLongestWrongOne_andTheAnswerIsNotTheSecond', async () => {
  const page = await openStep(context, studio.base, { lab: 26, stepIdx: 1 });
  watchDialogs(page);
  const lengths = await page.locator('.quiz label span').evaluateAll((spans) => spans.map((span) => span.textContent.length));

  assert.equal(lengths.length, 3);
  const right = lengths[0];
  const longestWrong = Math.max(...lengths.slice(1));
  assert.ok(right * 100 <= longestWrong * 115, `the right option is ${right} characters and the longest wrong one ${longestWrong}`);
  // Picking the second option, as every other lab's quiz used to reward, is not right.
  await page.locator('.quiz input[type=radio]').nth(1).check();
  await page.getByRole('button', { name: 'Check answer ▸', exact: true }).click();
  await page.locator('.quiz-result.no').waitFor();
  assert.equal(await page.locator('.quiz-result.ok').count(), 0);
});

// ── A1 again: the kit's completion chip at phone width ───────────────────────

test('lab26.a1.completingTheStepAtPhoneWidthKeepsTheCompletionChipInsideTheFrame', async () => {
  // Completing the step puts the kit's "✓ Step complete" chip in the frame's head. At 390 px the studio leaves the manual about
  // 190 px, so that head is about 108 px wide, and a chip that does not wrap sticks out of the frame and makes it scroll sideways.
  const phone = await browser.newContext({ viewport: PHONE, reducedMotion: 'reduce' });
  try {
    const page = await openStep(phone, studio.base, { lab: 26, stepIdx: 0 });
    watchDialogs(page);
    const bench = watchBench(page);
    const fit = () =>
      sim(page).evaluate((frame) => {
        const edge = frame.getBoundingClientRect().right;
        return {
          sideways: frame.scrollWidth - frame.clientWidth,
          beyondTheFrame: [...frame.querySelectorAll('*')]
            .filter((element) => element.getBoundingClientRect().right > edge + 0.5)
            .map((element) => `${element.tagName}.${element.className}`),
        };
      });
    assert.deepEqual(await fit(), { sideways: 0, beyondTheFrame: [] }, 'the frame fits before the step is complete');

    await button(page, 'Open').click();
    await button(page, 'Closed').click();
    await button(page, 'Adversarial board').click();
    await button(page, 'Inspect #999').click();
    await liveSays(page, 'Step complete.');
    assert.equal((await progress(page))[CANVAS], true);

    const chip = sim(page).locator('.sim-chip');
    assert.equal(squash(await chip.textContent()), '✓ Step complete', 'the chip is there, whole, and says so');
    assert.deepEqual(await fit(), { sideways: 0, beyondTheFrame: [] }, 'the frame still fits with the chip in its head');
    bench.assertNoBenchCalls();
    await chip.scrollIntoViewIfNeeded();
    await snap(page, 'lab26-390px-completion-chip-fits-the-frame.png');

    // A learner who comes back to the finished step meets the same chip the moment the page opens, with nothing done this visit.
    await page.reload();
    await chip.waitFor();
    assert.deepEqual(await fit(), { sideways: 0, beyondTheFrame: [] }, 'the frame fits when the step opens already complete');
    bench.assertNoBenchCalls();
  } finally {
    await phone.close();
  }
});
