// Lab 22 acceptance tests: the composition explorer (A1), the lab's animated figure (A2) and the optional bench (A3) on the first
// step, then the green-exit drill (B2), the catalog search-lose-restore-refuse simulation (B1) and the predict quiz (B3) on the second.
// Build first: cd lab-studio && npm run build
// Run: LAB_STUDIO_QA_SCRATCH=<scratch dir> node --test --test-concurrency=1 tests/labs/studio-sim-lab22.mjs
// Playwright comes from node/ or LAB_STUDIO_QA_PLAYWRIGHT_MODULE; LAB_STUDIO_QA_SCREENSHOT_DIR is where each criterion's screenshot goes.
// With STUDIO_URL set the same file runs against that studio. Every simulation test is signed out and asserts that no request
// reached the bench; the tests that drive the bench terminal skip themselves against a hosted studio.
import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, test } from 'node:test';
import { launchBrowser, openStep, progress, resetSandbox, shot, startStudio, watchBench } from './helpers/studio-sim.mjs';
import { contrastOf } from './helpers/contrast.mjs';

const STEP = 'lab22/preset';
const PLAN_FILE = '.specify/presets/contoso-sdd/templates/plan-template.md';
const PRESET_SOURCE = 'contoso-sdd v1.0.0';
const WARNING_ERROR =
  "Warning: composition error: Wrap strategy in 'contoso-sdd v1.0.0' is missing the {CORE_TEMPLATE} placeholder. The wrapper must contain {CORE_TEMPLATE} to indicate where the lower-priority content should be inserted.";
const WARNING_NO_OUTPUT = "Warning: composition cannot produce output (no base layer with 'replace' strategy)";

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

/** True, after marking the test skipped, when the studio is a hosted one: its bench terminal is never driven. */
function benchOnly(t) {
  if (!studio.hosted) return false;
  t.skip('a bench-terminal check, skipped against a hosted studio');
  return true;
}

const open = () => openStep(context, studio.base, { lab: 22, stepIdx: 0 });
const button = (page, name) => page.locator('.sim-frame').getByRole('button', { name, exact: true });
const pressed = async (page, name) => (await button(page, name).getAttribute('aria-pressed')) === 'true';

/** What the explorer shows for the template in view, as plain data: the top layer, the chain, the warnings and the preview. */
async function snapshot(page) {
  return page.locator('[data-comp="result"]').evaluate((root) => ({
    top: root.querySelector('[data-comp="top-layer"] strong')?.textContent ?? null,
    chain: [...root.querySelectorAll('[data-comp="chain"] > li')].map((li) => ({
      role: li.dataset.role,
      source: li.querySelector('strong')?.textContent,
      file: li.querySelector('code')?.textContent,
    })),
    ignored: root.querySelector('[data-comp="ignored"]')?.textContent ?? null,
    warnings: [...root.querySelectorAll('[data-comp="warnings"] li')].map((li) => li.textContent),
    previewState: root.querySelector('[data-comp="preview"]')?.dataset.state,
    order: root.querySelector('[data-comp="order"]')?.textContent ?? null,
    blocks: [...root.querySelectorAll('[data-comp="preview"] [data-block]')].map((li) => li.dataset.block),
    text: [...root.querySelectorAll('[data-comp="preview"] .comp-lines')].map((pre) => pre.textContent),
  }));
}

/** The two copies of the plan wrapper the drill shows, and whether each still carries its {CORE_TEMPLATE}. */
const files = (page) =>
  page.locator('[data-comp="drill"] [data-file]').evaluateAll((rows) => Object.fromEntries(rows.map((row) => [row.dataset.file, row.dataset.token])));

const stepState = (page) => page.locator('[data-comp="drill-steps"] li').evaluateAll((items) => items.map((li) => li.dataset.state));

/** What the live region has said, once its clear-then-set gap has passed. */
const announced = async (page) => {
  await page.waitForFunction(() => (document.querySelector('.sim-frame .sim-live')?.textContent ?? '') !== '');
  return page.locator('.sim-frame .sim-live').textContent();
};

// ── A1: the composition explorer ─────────────────────────────────────────────

test('A1.1 plan-template resolves to gate, then base, then sign-off', async () => {
  const page = await open();
  const bench = watchBench(page);

  await button(page, 'plan-template').click();
  const shown = await snapshot(page);

  assert.equal(await pressed(page, 'plan-template'), true);
  assert.equal(shown.top, PRESET_SOURCE);
  assert.deepEqual(shown.chain.map(({ role, source }) => [role, source]), [['base', 'core'], ['wrap', PRESET_SOURCE]]);
  assert.deepEqual(shown.blocks, ['gate', 'base', 'sign-off']);
  assert.equal(shown.order, 'Order: gate → base → sign-off');
  assert.deepEqual(shown.warnings, []);
  assert.equal(shown.previewState, 'composed');
  assert.match(shown.text.join('\n'), /Architecture Review Gate[\s\S]*Implementation Plan[\s\S]*Architecture Review Sign-off/);
  assert.equal(await page.getByRole('heading', { name: 'Composed preview (simulated)' }).count(), 1);
  assert.match(await page.locator('[data-comp="top-layer"]').innerText(), /^top layer from: contoso-sdd v1\.0\.0$/);
  bench.assertNoBenchCalls();
  await shot(page, 'lab22-A1-1-plan-gate-base-signoff.png');
});

test('A1.2 a plan-only project override wins without changing the spec template\'s replacement', async () => {
  const page = await open();
  const bench = watchBench(page);
  await button(page, 'spec-template').click();
  const specBefore = await snapshot(page);

  await button(page, 'plan-template').click();
  await button(page, 'Project override').click();
  const plan = await snapshot(page);
  await shot(page, 'lab22-A1-2-plan-override-wins.png');
  await button(page, 'spec-template').click();
  const specAfter = await snapshot(page);
  await button(page, 'tasks-template').click();
  const tasks = await snapshot(page);
  await button(page, 'plan-template').click();

  assert.equal(plan.top, 'project override');
  assert.deepEqual(plan.chain.map(({ role }) => role), ['replace']);
  assert.match(plan.ignored ?? '', /contoso-sdd v1\.0\.0, core/);
  assert.deepEqual(plan.warnings, []);
  assert.deepEqual(specAfter, specBefore, 'the spec template resolves exactly as it did');
  assert.equal(specAfter.top, PRESET_SOURCE);
  assert.deepEqual(specAfter.blocks, ['replacement']);
  assert.equal(tasks.top, PRESET_SOURCE, 'the tasks template is untouched too');
  assert.equal(await pressed(page, 'Project override'), true, 'the override stays on for plan-template');
  bench.assertNoBenchCalls();
  await shot(page, 'lab22-A1-2-spec-unchanged.png');
});

test('A1.3 append and prepend put the governance fragment on opposite sides of the base', async () => {
  const page = await open();
  const bench = watchBench(page);

  await button(page, 'tasks-template').click();
  const appended = await snapshot(page);
  await shot(page, 'lab22-A1-3-append.png');
  await button(page, 'Prepend').click();
  const prepended = await snapshot(page);
  await shot(page, 'lab22-A1-3-prepend.png');

  assert.deepEqual(appended.blocks, ['base', 'governance']);
  assert.deepEqual(prepended.blocks, ['governance', 'base']);
  assert.equal(appended.order, 'Order: base → governance');
  assert.equal(prepended.order, 'Order: governance → base');
  assert.deepEqual(prepended.chain.map(({ role }) => role), ['base', 'prepend']);
  assert.deepEqual(appended.chain.map(({ role }) => role), ['base', 'append']);
  assert.deepEqual([...prepended.text].sort(), [...appended.text].sort(), 'it is the same fragment, moved');
  assert.equal(await pressed(page, 'Prepend'), true);
  assert.equal(await pressed(page, 'Append'), false);
  bench.assertNoBenchCalls();
});

test('A1.3a the layer controls state the per-template rule and cue one comparison, and the extension replaces the schematic core excerpt', async () => {
  const page = await open();
  const bench = watchBench(page);
  const layers = page.getByRole('group', { name: 'Layers present for plan-template' });
  const choices = page.locator('.comp-set').filter({ has: layers });
  const preview = page.locator('[data-comp="preview"]');
  // The visible hint under the switches is the per-template rule and the one comparison; the priority tie-break lives in the
  // closed reference drawer, so a learner meets what a preset supplies before how two presets are ordered.
  const hint = choices.getByText(
    /A preset supplies defaults; each template resolves independently\. Turn Project override on for plan-template, check spec-template is unchanged, then turn it off before the drill\./,
  );
  await hint.waitFor({ state: 'visible' });
  assert.equal(await choices.getByText(/tie goes to the first id alphabetically/).count(), 0, 'the tie-break is not on the layer controls');
  const reference = await page.locator('.manual details.kit-drawer:not(.bench-drawer)').textContent();
  assert.match(reference, /Priority defaults to 10; lower numbers win, and ties break alphabetically by preset id\./, 'the tie-break is kept in the reference');
  assert.match(await preview.locator('[data-block="base"] .comp-tag').innerText(), /core · schematic$/);

  await layers.getByRole('button', { name: 'Illustrative extension', exact: true }).click();
  const withExtension = await snapshot(page);

  assert.equal(withExtension.top, PRESET_SOURCE, 'the extension does not outrank the preset wrapper');
  assert.deepEqual(withExtension.chain.map(({ role, source }) => [role, source]), [
    ['base', 'extension:example-ext v1.0.0'],
    ['wrap', PRESET_SOURCE],
  ]);
  assert.deepEqual(withExtension.blocks, ['gate', 'extension', 'sign-off']);
  assert.match(withExtension.text[1], /An extension's plan template/);
  assert.match(await preview.locator('[data-block="extension"] .comp-tag').innerText(), /extension:example-ext v1\.0\.0 · schematic$/);
  assert.equal(await preview.locator('[data-block="base"]').count(), 0, 'the core excerpt no longer contributes');
  await shot(page, 'lab22-A1-3a-schematic-extension.png');

  await button(page, 'Illustrative extension').click();
  assert.deepEqual((await snapshot(page)).blocks, ['gate', 'base', 'sign-off']);
  bench.assertNoBenchCalls();
});

test('A1.4 removing the source token alone leaves the installed result unchanged', async () => {
  const page = await open();
  const bench = watchBench(page);
  const before = await snapshot(page);
  assert.deepEqual(await files(page), { source: 'present', installed: 'present' });

  await button(page, 'Edit source wrapper').click();
  const after = await snapshot(page);

  assert.deepEqual(await files(page), { source: 'missing', installed: 'present' });
  assert.deepEqual(after, before, 'resolve reads the installed copy, which has not changed');
  assert.deepEqual(await progress(page), {}, 'a break alone completes nothing');
  assert.match(await announced(page), /Source wrapper edited: \{CORE_TEMPLATE\} removed\. The installed copy is unchanged\./);
  bench.assertNoBenchCalls();
  await shot(page, 'lab22-A1-4-source-edited-installed-unchanged.png');
});

test('A1.5 after the reinstall the chain remains, both warnings appear and the preview is empty', async () => {
  const page = await open();
  const bench = watchBench(page);
  const healthy = await snapshot(page);

  await button(page, 'Edit source wrapper').click();
  await button(page, 'Reinstall').click();
  const broken = await snapshot(page);

  assert.deepEqual(broken.chain, healthy.chain, 'the chain is built from strategies, not from the placeholder');
  assert.equal(broken.top, healthy.top);
  assert.deepEqual(broken.warnings, [WARNING_ERROR, WARNING_NO_OUTPUT]);
  assert.equal(broken.previewState, 'empty');
  assert.deepEqual(broken.blocks, []);
  assert.deepEqual(broken.text, []);
  assert.deepEqual(await files(page), { source: 'missing', installed: 'missing' });
  assert.deepEqual(await progress(page), {}, 'seeing the break is not the end of the drill');
  assert.match(await announced(page), /2 warnings, and the composed preview is empty/);
  bench.assertNoBenchCalls();
  await shot(page, 'lab22-A1-5-broken-wrap-chain-warnings-empty-preview.png');
});

test('A1.6 restore and reinstall bring the output back and complete the step with no verify call', async () => {
  const page = await open();
  const bench = watchBench(page);

  await button(page, 'Edit source wrapper').click();
  await button(page, 'Reinstall').click();
  await button(page, 'Restore source wrapper').click();
  const restoredOnly = await snapshot(page);
  assert.deepEqual(restoredOnly.warnings, [WARNING_ERROR, WARNING_NO_OUTPUT], 'restoring the source does not repair the installed copy');
  assert.deepEqual(await files(page), { source: 'present', installed: 'missing' });
  assert.deepEqual(await progress(page), {});
  await shot(page, 'lab22-A1-6-restored-not-yet-reinstalled.png');

  await button(page, 'Reinstall').click();
  const repaired = await snapshot(page);

  assert.deepEqual(repaired.blocks, ['gate', 'base', 'sign-off']);
  assert.deepEqual(repaired.warnings, []);
  assert.deepEqual(await files(page), { source: 'present', installed: 'present' });
  assert.equal((await progress(page))[STEP], true);
  assert.equal(await page.locator('.sim-frame .sim-chip').innerText(), '✓ Step complete');
  assert.match(await page.locator('.verify-card').first().innerText(), /Step complete ✓/);
  assert.deepEqual(await stepState(page), ['done', 'done', 'done', 'done']);
  assert.match(await announced(page), /Drill finished\./);
  assert.deepEqual(bench.calls.filter((call) => call.path.endsWith('/api/verify')), [], 'the step completed without a verify call');
  bench.assertNoBenchCalls();
  await shot(page, 'lab22-A1-6-repaired-step-complete.png');
});

test('A1.7 the step completes only by the whole cycle', async () => {
  const page = await open();
  const bench = watchBench(page);

  // Break and restore the source without ever reinstalling the break, then reinstall: nothing was seen broken.
  await button(page, 'Edit source wrapper').click();
  await button(page, 'Restore source wrapper').click();
  await button(page, 'Reinstall').click();
  assert.deepEqual(await progress(page), {}, 'reinstalling a healthy source finishes nothing');

  // A reinstall of a broken source, then a reinstall without restoring it, finishes nothing either.
  await button(page, 'Edit source wrapper').click();
  await button(page, 'Reinstall').click();
  await button(page, 'Reinstall').click();
  assert.deepEqual(await progress(page), {});
  assert.deepEqual(await stepState(page), ['done', 'done', 'next', 'todo']);

  await button(page, 'Restore source wrapper').click();
  await button(page, 'Reinstall').click();
  assert.equal((await progress(page))[STEP], true);
  bench.assertNoBenchCalls();
});

test('A1.8 Reset starts the explorer over and keeps the step\'s progress', async () => {
  const page = await open();
  const bench = watchBench(page);
  for (const name of ['Edit source wrapper', 'Reinstall', 'Restore source wrapper', 'Reinstall']) await button(page, name).click();
  assert.equal((await progress(page))[STEP], true);

  await page.locator('.sim-frame').getByRole('button', { name: 'Reset ↺' }).click();

  assert.deepEqual(await files(page), { source: 'present', installed: 'present' });
  assert.deepEqual(await stepState(page), ['next', 'todo', 'todo', 'todo']);
  assert.equal(await pressed(page, 'plan-template'), true);
  assert.equal((await progress(page))[STEP], true, 'Reset never removes progress');
  bench.assertNoBenchCalls();
});

test('A1.9 the controls work from the keyboard and every move is announced', async () => {
  const page = await open();
  const bench = watchBench(page);

  await button(page, 'Fixture preset').focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Project override');
  await page.keyboard.press('Enter');

  assert.equal(await pressed(page, 'Project override'), true);
  assert.equal((await snapshot(page)).top, 'project override');
  const said = await announced(page);
  assert.match(said, /Project override on for plan-template\./);
  assert.match(said, /top layer from project override/);

  await button(page, 'Edit source wrapper').focus();
  await page.keyboard.press('Space');
  assert.deepEqual(await files(page), { source: 'missing', installed: 'present' });
  assert.equal(await page.locator('.sim-frame .sim-live').getAttribute('aria-live'), 'polite');
  bench.assertNoBenchCalls();
});

test('A1.10 nothing animates, with or without a preference for reduced motion', async () => {
  for (const reducedMotion of ['no-preference', 'reduce']) {
    await context.close();
    context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion });
    const page = await open();
    const bench = watchBench(page);
    for (const name of ['tasks-template', 'Prepend', 'plan-template', 'Edit source wrapper', 'Reinstall']) await button(page, name).click();
    const running = await page.evaluate(() =>
      document.getAnimations().filter((animation) => animation.effect?.target?.closest?.('.sim-frame')).length);
    assert.equal(running, 0, `no animation runs in the explorer (${reducedMotion})`);
    bench.assertNoBenchCalls();
  }
});

test('A1.11 the explorer has no horizontal overflow at the manual column or at 390 by 844', async () => {
  const overflow = (page) =>
    page.evaluate(() => ({
      page: document.documentElement.scrollWidth - window.innerWidth,
      parts: ['.sim-frame', '.sim-frame .comp', '.sim-frame .comp-result', '.sim-frame .comp-drill']
        .filter((selector) => {
          const element = document.querySelector(selector);
          return element && element.scrollWidth > element.clientWidth + 1;
        }),
    }));
  for (const { width, height, label } of [{ width: 1240, height: 900, label: 'manual-column' }, { width: 390, height: 844, label: '390x844' }]) {
    await context.close();
    context = await browser.newContext({ viewport: { width, height } });
    const page = await open();
    const bench = watchBench(page);
    const before = await overflow(page);
    for (const name of ['Edit source wrapper', 'Reinstall']) await button(page, name).click();
    const broken = await overflow(page);
    await button(page, 'tasks-template').click();
    const tasks = await overflow(page);
    // The installed copy is still broken, so switching the preset off for plan-template brings the explanation in.
    for (const name of ['plan-template', 'Fixture preset']) await button(page, name).click();
    assert.equal(await page.locator('[data-comp="drill-hidden"]').count(), 1, 'the explanation is on screen');
    const hidden = await overflow(page);

    assert.deepEqual([before, broken, tasks, hidden].map((o) => o.parts), [[], [], [], []], `no part of the explorer overflows (${label})`);
    assert.deepEqual([before, broken, tasks, hidden].map((o) => o.page), [0, 0, 0, 0], `the page does not scroll sideways (${label})`);
    const box = await page.locator('.sim-frame').boundingBox();
    if (label === 'manual-column') assert.ok(box.width >= 440 && box.width <= 470, `the frame is about the 454 px column: ${box.width}`);
    bench.assertNoBenchCalls();
    await page.locator('[data-comp="drill-hidden"]').scrollIntoViewIfNeeded();
    await shot(page, `lab22-A1-11-no-overflow-${label}.png`);
  }
});

test('A1.12 a returning learner is not told the drill is done again, and the step stays complete', async () => {
  const page = await open();
  for (const name of ['Edit source wrapper', 'Reinstall', 'Restore source wrapper', 'Reinstall']) await button(page, name).click();
  await page.reload();
  await page.locator('.manual h1').waitFor();

  assert.equal((await progress(page))[STEP], true);
  assert.equal(await page.locator('[data-comp="drill-done"]').count(), 0, 'a fresh explorer has not repaired anything yet');
  assert.deepEqual(await stepState(page), ['next', 'todo', 'todo', 'todo']);
  assert.equal(await page.locator('.sim-frame .sim-chip').innerText(), '✓ Step complete');
});

/** The words a learner sees in the step before opening anything: no privilege note, each closed drawer reduced to its summary. */
const visibleWords = (page) =>
  page.evaluate(() => {
    const body = document.querySelector('.manual-inner > h1 + div').cloneNode(true);
    body.querySelectorAll('.note, .sim-live, dialog').forEach((node) => node.remove());
    body.querySelectorAll('details').forEach((drawer) => [...drawer.children].forEach((child) => { if (child.tagName !== 'SUMMARY') child.remove(); }));
    const cards = [...document.querySelectorAll('.manual-inner .verify-card')].map((card) => card.textContent).join(' ');
    return `${body.textContent} ${cards}`.replace(/\s+/g, ' ').trim().split(' ').length;
  });

test('A1.13 the step stays within about 250 visible words in every state of the explorer', async () => {
  const page = await open();
  const bench = watchBench(page);
  const counts = { initial: await visibleWords(page) };
  for (const [state, moves] of [
    ['broken', ['Edit source wrapper', 'Reinstall']],
    ['repaired', ['Restore source wrapper', 'Reinstall']],
    ['tasks with prepend', ['tasks-template', 'Prepend']],
    ['override', ['plan-template', 'Project override']],
    ['extension', ['Project override', 'Illustrative extension']],
    ['hidden break', ['Illustrative extension', 'Fixture preset', 'Edit source wrapper', 'Reinstall']],
    ['combined hidden break + tasks extension prepend', ['tasks-template', 'Illustrative extension', 'Prepend']],
  ]) {
    for (const move of moves) await button(page, move).click();
    counts[state] = await visibleWords(page);
  }

  assert.equal(await page.locator('[data-comp="drill-hidden"]').count(), 1, 'the last state is the one that says why nothing shows');
  for (const [state, words] of Object.entries(counts)) assert.ok(words <= 250, `${state}: ${words} visible words`);
  bench.assertNoBenchCalls();
});

test('A1.13a the lead adds exactly its 41 words to the counted text, none of them joined to the figure caption', async () => {
  const page = await open();
  const bench = watchBench(page);

  // The same counter as A1.13, run twice: once on the step as it is, once with the lead taken out of the copy it counts.
  const { lead, added } = await page.evaluate(() => {
    const counted = (withoutLead) => {
      const body = document.querySelector('.manual-inner > h1 + div').cloneNode(true);
      if (withoutLead) body.querySelectorAll('.step-lead').forEach((node) => node.remove());
      body.querySelectorAll('.note, .sim-live, dialog').forEach((node) => node.remove());
      body.querySelectorAll('details').forEach((drawer) => [...drawer.children].forEach((child) => { if (child.tagName !== 'SUMMARY') child.remove(); }));
      const cards = [...document.querySelectorAll('.manual-inner .verify-card')].map((card) => card.textContent).join(' ');
      return `${body.textContent} ${cards}`.replace(/\s+/g, ' ').trim().split(' ').length;
    };
    return { lead: document.querySelector('.step-lead').textContent.trim().split(/\s+/).length, added: counted(false) - counted(true) };
  });

  assert.deepEqual({ lead, added }, { lead: 41, added: 41 });
  bench.assertNoBenchCalls();
});

test('A1.13b the busiest state of the explorer, a repair hidden by a layer with the tasks fragment extended and prepended, stays within 250', async () => {
  const page = await open();
  const bench = watchBench(page);

  // Show the break, hide plan-template behind a layer, repair the wrapper and reinstall: the repair is held back. Then add the
  // extension to tasks-template and prepend its fragment, which puts the most text on screen the explorer can.
  for (const move of ['Edit source wrapper', 'Reinstall', 'Fixture preset', 'Restore source wrapper', 'Reinstall', 'tasks-template', 'Illustrative extension', 'Prepend']) {
    await button(page, move).click();
  }
  const words = await visibleWords(page);

  assert.equal(await page.locator('[data-comp="drill-repair-hidden"]').count(), 1, 'the repair is the part that is held back');
  assert.ok(words <= 250, `${words} visible words`);
  bench.assertNoBenchCalls();
});

// ── A1.14 and A1.15: layers that hide the wrapper ─────────────────────────────
// Like A1.7, these are about when the drill may finish. Plan-template only reads the preset's wrapper while the fixture preset
// is one of its layers and no project override sits above it. Without that, a broken installed copy changes nothing on screen,
// and the drill must not finish on a break the learner was never shown.

const HIDING_LAYERS = [
  { control: 'Fixture preset', top: 'core', when: 'the fixture preset is switched off', slug: 'preset-off' },
  { control: 'Project override', top: 'project override', when: 'a project override is on', slug: 'override-on' },
];
const HIDDEN_BREAK =
  'Plan-template is not reading the broken wrapper. Turn Fixture preset on and Project override off.';
const HIDDEN_REPAIR =
  'Wrapper repaired, but plan-template is not reading it. Turn Fixture preset on and Project override off.';

/** The live region's text once it says something matching `pattern`: it is cleared and set again, so a move's message can land late. */
const announcedMatching = async (page, pattern) => {
  await page.waitForFunction(
    ({ source, flags }) => new RegExp(source, flags).test(document.querySelector('.sim-frame .sim-live')?.textContent ?? ''),
    { source: pattern.source, flags: pattern.flags },
  );
  return page.locator('.sim-frame .sim-live').textContent();
};

for (const { control, top, when, slug } of HIDING_LAYERS) {
  test(`A1.14 when ${when}, a broken wrapper shows nothing: the drill does not finish, and the explorer says why`, async () => {
    const page = await open();
    const bench = watchBench(page);
    await button(page, control).click();
    const before = await snapshot(page);

    for (const name of ['Edit source wrapper', 'Reinstall']) await button(page, name).click();
    const after = await snapshot(page);

    assert.equal(before.top, top);
    assert.deepEqual(await files(page), { source: 'missing', installed: 'missing' });
    assert.deepEqual(after, before, 'resolve never reads the wrapper here, so the result is exactly as it was');
    assert.deepEqual(after.warnings, []);
    assert.equal(after.previewState, 'composed');
    assert.equal(await page.locator('[data-comp="drill-hidden"] span').innerText(), HIDDEN_BREAK);
    assert.match(await announcedMatching(page, /is not reading the broken wrapper/), /Reinstalled: the installed copy now matches the source\..*Plan-template is not reading the broken wrapper\./);
    assert.deepEqual(await progress(page), {}, 'a reinstall nobody can see break finishes nothing');
    bench.assertNoBenchCalls();
    await shot(page, `lab22-A1-14-${slug}-broken-wrapper-shows-nothing.png`);

    for (const name of ['Restore source wrapper', 'Reinstall']) await button(page, name).click();

    assert.deepEqual(await files(page), { source: 'present', installed: 'present' });
    assert.deepEqual(await progress(page), {}, 'the whole cycle, with the break never shown, does not finish the step');
    assert.equal(await page.locator('.sim-frame .sim-chip').count(), 0, 'no completion chip');
    assert.equal(await page.locator('[data-comp="drill-done"]').count(), 0, 'no repaired message');
    assert.equal(await page.locator('[data-comp="drill-hidden"]').count(), 0, 'the line goes once the installed copy is good again');
    assert.deepEqual(await stepState(page), ['next', 'todo', 'todo', 'todo']);
    assert.deepEqual(bench.calls.filter((call) => call.path.endsWith('/api/verify')), []);
    bench.assertNoBenchCalls();
    await shot(page, `lab22-A1-14-${slug}-whole-cycle-does-not-finish.png`);
  });
}

for (const { control, slug } of HIDING_LAYERS) {
  test(`A1.15 a break shown by switching ${control} back counts, and repairing it then finishes the drill`, async () => {
    const page = await open();
    const bench = watchBench(page);
    await button(page, control).click();
    for (const name of ['Edit source wrapper', 'Reinstall']) await button(page, name).click();
    assert.equal(await page.locator('[data-comp="drill-hidden"]').count(), 1);

    await button(page, control).click();
    const shown = await snapshot(page);

    assert.deepEqual(shown.warnings, [WARNING_ERROR, WARNING_NO_OUTPUT]);
    assert.equal(shown.previewState, 'empty');
    assert.equal(await page.locator('[data-comp="drill-hidden"]').count(), 0, 'the line gives way to the warnings');
    assert.deepEqual(await progress(page), {}, 'seeing the break is not the end of the drill');
    await shot(page, `lab22-A1-15-${slug}-switched-back-break-shown.png`);

    for (const name of ['Restore source wrapper', 'Reinstall']) await button(page, name).click();

    assert.equal((await progress(page))[STEP], true);
    assert.equal(await page.locator('.sim-frame .sim-chip').innerText(), '✓ Step complete');
    assert.deepEqual(await stepState(page), ['done', 'done', 'done', 'done']);
    assert.deepEqual(bench.calls.filter((call) => call.path.endsWith('/api/verify')), []);
    bench.assertNoBenchCalls();
    await shot(page, `lab22-A1-15-${slug}-repaired-step-complete.png`);
  });
}

test('A1.16 removing one of two masking layers does not show the broken wrap or complete the drill', async () => {
  const page = await open();
  const bench = watchBench(page);
  for (const name of ['Fixture preset', 'Project override', 'Edit source wrapper', 'Reinstall']) {
    await button(page, name).click();
  }
  assert.equal((await snapshot(page)).top, 'project override');
  assert.deepEqual(await files(page), { source: 'missing', installed: 'missing' });

  await button(page, 'Project override').click();
  const stillMasked = await snapshot(page);

  assert.deepEqual(stillMasked.warnings, []);
  assert.deepEqual(stillMasked.blocks, ['base'], 'the fixture preset is still off, so only core contributes');
  assert.equal(await page.locator('[data-comp="drill-hidden"] span').innerText(), HIDDEN_BREAK);
  await shot(page, 'lab22-A1-16-one-layer-still-masks.png');

  await button(page, 'Restore source wrapper').click();
  await button(page, 'Reinstall').click();
  assert.deepEqual(await files(page), { source: 'present', installed: 'present' });
  assert.equal((await progress(page))[STEP], undefined, 'an installed break that never rendered cannot earn completion');
  assert.equal(await page.locator('[data-comp="drill-hidden"]').count(), 0);
  bench.assertNoBenchCalls();
});

test('A1.17 at the ~454 px column the broken drill shows an inline summary and Inspect result scrolls the warnings into view', async () => {
  await context.close();
  context = await browser.newContext({ viewport: { width: 1240, height: 680 } });
  const page = await open();
  const bench = watchBench(page);

  await page.locator('[data-comp="drill"]').scrollIntoViewIfNeeded();
  await button(page, 'Edit source wrapper').click();
  await button(page, 'Reinstall').click();

  const cue = page.locator('[data-comp="drill-broken"]');
  assert.equal(await cue.count(), 1, 'inline summary appears in the drill right below Reinstall');
  assert.match(await cue.innerText(), /Same chain\. Two warnings\. No composed output\./);
  assert.equal(
    await page.locator('[data-comp="drill-steps"] li[aria-current="step"]').innerText(),
    'Inspect the result, then restore the token',
  );
  await shot(page, 'lab22-A1-17-broken-cue-in-drill.png');

  await button(page, 'Inspect result ↑').click();
  const resultBox = await page.locator('[data-comp="result"]').boundingBox();
  assert.ok(resultBox && resultBox.y >= 0 && resultBox.y < 400, `result panel scrolled into view (y=${resultBox?.y})`);
  assert.equal(
    await page.evaluate(() => document.activeElement?.getAttribute('data-comp')),
    'result',
    'Inspect result moves focus to the result panel',
  );
  const running = await page.evaluate(() =>
    document.getAnimations().filter((animation) => animation.effect?.target?.closest?.('.sim-frame')).length);
  assert.equal(running, 0, 'Inspect result triggers no animation');
  await shot(page, 'lab22-A1-17-inspect-result-focused.png');
  bench.assertNoBenchCalls();
});

test('A1.18 when a broken wrap is masked, the checklist highlights Show the break instead of Restore the token', async () => {
  for (const { control, slug } of HIDING_LAYERS) {
    const page = await open();
    const bench = watchBench(page);
    await button(page, control).click();
    await button(page, 'Edit source wrapper').click();
    await button(page, 'Reinstall').click();

    const current = page.locator('[data-comp="drill-steps"] li[aria-current="step"]');
    assert.equal(await current.innerText(), 'Show the break on plan-template');
    assert.equal(await page.locator('[data-comp="drill-broken"]').count(), 0);
    await shot(page, `lab22-A1-18-${slug}-masked-checklist.png`);

    // Even if the learner restores the source while still masked, the checklist keeps pointing to Show the break.
    await button(page, 'Restore source wrapper').click();
    assert.equal(await current.innerText(), 'Show the break on plan-template');

    // Once the masking layer is toggled so the break appears, the inline summary shows and Reinstall becomes next.
    await button(page, control).click();
    assert.equal(await page.locator('[data-comp="drill-broken"]').count(), 1);
    assert.equal(await current.innerText(), 'Reinstall');
    bench.assertNoBenchCalls();
  }
});

test('A1.19 Show plan layers jumps back from tasks-template to plan-template and focuses its layer switches', async () => {
  await context.close();
  context = await browser.newContext({ viewport: { width: 1240, height: 680 } });
  const page = await open();
  const bench = watchBench(page);
  for (const name of ['Project override', 'Edit source wrapper', 'Reinstall', 'tasks-template']) {
    await button(page, name).click();
  }
  await page.locator('[data-comp="drill-hidden"]').scrollIntoViewIfNeeded();
  assert.equal(await button(page, 'tasks-template').getAttribute('aria-pressed'), 'true');

  await button(page, 'Show plan layers ↑').click();

  assert.equal(await button(page, 'plan-template').getAttribute('aria-pressed'), 'true', 'selects plan-template so the switches control the plan stack');
  assert.equal(
    await page.evaluate(() => document.activeElement?.getAttribute('data-comp')),
    'layers',
    'moves focus to the plan-template layer switches',
  );
  const layersBox = await page.locator('[data-comp="layers"]').boundingBox();
  assert.ok(layersBox && layersBox.y >= 0 && layersBox.y < 400, `layer switches scrolled into view (y=${layersBox?.y})`);
  bench.assertNoBenchCalls();
  await shot(page, 'lab22-A1-19-show-plan-layers-from-tasks.png');
});

for (const { control, slug } of HIDING_LAYERS) {
  test(`A1.20 repairing while ${control} hides the plan holds completion until the repaired plan is shown`, async () => {
    const page = await open();
    const bench = watchBench(page);
    await button(page, 'Edit source wrapper').click();
    await button(page, 'Reinstall').click();
    assert.deepEqual((await snapshot(page)).warnings, [WARNING_ERROR, WARNING_NO_OUTPUT]);

    // Mask plan-template before repairing.
    await button(page, control).click();
    await button(page, 'Restore source wrapper').click();
    await button(page, 'Reinstall').click();

    assert.deepEqual(await progress(page), {}, 'step does not complete while the repaired plan is hidden');
    assert.equal(await page.locator('.sim-frame .sim-chip').count(), 0);
    assert.equal(await page.locator('[data-comp="drill-repair-hidden"] span').innerText(), HIDDEN_REPAIR);
    assert.equal(
      await page.locator('[data-comp="drill-steps"] li[aria-current="step"]').innerText(),
      'Show the repaired plan',
    );
    await shot(page, `lab22-A1-20-${slug}-repair-masked-no-complete.png`);

    // Reveal the repaired plan: now gate → base → sign-off is visible and completion is awarded.
    await button(page, 'Show plan layers ↑').click();
    await button(page, control).click();

    assert.equal((await snapshot(page)).order, 'Order: gate → base → sign-off');
    assert.equal((await progress(page))[STEP], true);
    assert.equal(await page.locator('.sim-frame .sim-chip').innerText(), '✓ Step complete');
    assert.equal(await page.locator('[data-comp="drill-repair-hidden"]').count(), 0);
    assert.deepEqual(bench.calls.filter((call) => call.path.endsWith('/api/verify')), []);
    bench.assertNoBenchCalls();
    await shot(page, `lab22-A1-20-${slug}-repair-revealed-complete.png`);
  });
}

// ── A2: the animated figure ───────────────────────────────────────────────────

test('A2.1 the figure sits after the privilege note, names its panels, and Enlarge, Esc and the text description work', async () => {
  const page = await open();
  const bench = watchBench(page);
  const figure = page.locator('figure.kit-figure');

  assert.equal(await figure.count(), 1);
  const order = await page.evaluate(() =>
    [...document.querySelector('.manual-inner > h1 + div').children].map((el) => el.className.split(' ')[0] || el.tagName.toLowerCase()));
  assert.deepEqual(order.slice(0, 4), ['note', 'step-lead', 'kit-figure', 'sim-frame']);
  const caption = await figure.locator('figcaption .kit-figure-cap').innerText();
  for (const panel of ['four-layer resolution stack', 'catalog governance', 'bundle validation']) assert.ok(caption.includes(panel), `the caption names ${panel}`);
  const image = figure.locator('img');
  await page.waitForFunction((el) => el.complete && el.naturalWidth > 0, await image.elementHandle());
  assert.equal(await image.evaluate((img) => img.naturalWidth), 1600, 'the capture loads at 1600 px');
  await shot(page, 'lab22-A2-figure-in-the-manual.png');

  const enlarge = figure.getByRole('button', { name: 'Enlarge ⤢', exact: true });
  await enlarge.click();
  const dialog = page.getByRole('dialog', { name: /Lab 22 live execution capture/ });
  await dialog.waitFor();
  assert.equal(await dialog.evaluate((element) => element.open && element.matches(':modal')), true);
  assert.equal(await dialog.locator('img').first().getAttribute('src').then((src) => src.includes('lab22-speckit-org-catalog-still')), true);
  await shot(page, 'lab22-A2-enlarged.png');
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  await page.waitForFunction(() => document.activeElement?.classList.contains('kit-enlarge'));

  const description = figure.locator('details.kit-figure-desc');
  assert.equal(await description.getAttribute('open'), null, 'the text description is closed until opened');
  await description.locator('summary').click();
  assert.match(await description.locator('p').innerText(), /Panel 1 shows the four-layer resolution stack.*Panel 2.*Panel 3/s);
  await shot(page, 'lab22-A2-text-description.png');
  bench.assertNoBenchCalls();
});

// ── A3: the optional bench ────────────────────────────────────────────────────

const benchDrawer = async (page) => {
  const drawer = page.locator('.manual details.bench-drawer');
  assert.equal(await drawer.count(), 1, 'the step holds one bench drawer');
  if ((await drawer.getAttribute('open')) === null) await drawer.locator('summary').click();
  return drawer;
};
const cmdCard = (page) => page.locator('.manual .snippet').filter({ has: page.getByRole('button', { name: 'Run it ▸', exact: true }) });
const terminal = async (page) => {
  await page.getByRole('button', { name: 'Terminal', exact: true }).click();
  await page.getByLabel('Terminal input').fill('clear');
  await page.getByLabel('Terminal input').press('Enter');
  await page.waitForFunction(() => document.querySelectorAll('.terminal .term-line, .terminal .term-cmd').length === 0);
};
const typeLine = async (page, line) => {
  const lines = await page.locator('.terminal .term-line').count();
  await page.getByLabel('Terminal input').fill(line);
  const answered = page.waitForResponse((response) => response.url().endsWith('/api/terminal'));
  await page.getByLabel('Terminal input').press('Enter');
  await answered;
  await page.waitForFunction((count) => document.querySelectorAll('.terminal .term-line').length > count, lines);
};
const terminalLines = (page) =>
  page.locator('.terminal .term-line').evaluateAll((lines) =>
    lines.map((line) => ({
      text: line.textContent.replace(/^\s*SIM(ULATED)?\s*/i, '').trim(),
      error: line.classList.contains('error'),
      badged: Boolean(line.querySelector('.sim-tag')),
    })));

test('A3.1 on the bench a broken wrapper prints the chain with the warnings, Verify fails, and inserting the card again passes', async (t) => {
  if (benchOnly(t)) return;
  const page = await open();
  const drawer = await benchDrawer(page);
  const planCard = drawer.locator('.snippet').filter({ has: page.locator('.snippet-head span', { hasText: PLAN_FILE }) });
  await drawer.locator('.snippet').filter({ has: page.locator('.snippet-head span', { hasText: '.specify/presets/contoso-sdd/preset.yml' }) })
    .getByRole('button', { name: 'Insert for me ▸', exact: true }).click();
  await planCard.getByRole('button', { name: 'Insert for me ▸', exact: true }).click();
  await planCard.getByRole('button', { name: 'Written ✓', exact: true }).waitFor();

  // The learner deletes the token from the saved wrapper, as the lab asks.
  const read = await context.request.get(`${studio.base}/api/sandbox/file`, { params: { path: PLAN_FILE } });
  assert.equal(read.status(), 200);
  const { content } = await read.json();
  assert.ok(content.includes('{CORE_TEMPLATE}'), 'the card wrote a wrapper with its token');
  const saved = await context.request.put(`${studio.base}/api/sandbox/file`, {
    headers: { Origin: studio.base },
    data: { path: PLAN_FILE, content: content.replace('{CORE_TEMPLATE}', '') },
  });
  assert.equal(saved.status(), 200);

  await terminal(page);
  await cmdCard(page).getByRole('button', { name: 'Run it ▸', exact: true }).click();
  await page.locator('.terminal .term-line', { hasText: '✓ contoso-sdd is well-formed and valid.' }).first().waitFor();
  const lines = await terminalLines(page);
  const texts = lines.map((line) => line.text);
  assert.ok(texts.includes('1. [base] core → .specify/templates/plan-template.md'), 'the chain is shown');
  assert.ok(texts.includes(`2. [wrap] ${PRESET_SOURCE} → ${PLAN_FILE}`), 'the wrap is in the chain');
  assert.ok(texts.includes(WARNING_NO_OUTPUT), 'and so is the warning that there is no output');
  assert.ok(texts.some((text) => text.startsWith("Warning: composition error: Wrap strategy in 'contoso-sdd v1.0.0'")), 'with the composition error');
  assert.equal(lines.filter((line) => line.error).length >= 2, true, 'the warnings are error-toned');
  assert.equal(lines.every((line) => line.badged), true, 'every line carries the SIM tag');
  await shot(page, 'lab22-A3-1-bench-broken-wrap-chain-and-warnings.png');

  const verify = page.locator('.verify-card').getByRole('button', { name: 'Verify ▸', exact: true });
  await verify.click();
  await page.locator('.verify-msg.fail').waitFor();
  assert.match(await page.locator('.verify-msg.fail').innerText(), /CORE_TEMPLATE/);
  await shot(page, 'lab22-A3-1-bench-verify-fails.png');

  await planCard.getByRole('button', { name: /Insert for me ▸|Written ✓/ }).click();
  await verify.click();
  await page.locator('.verify-msg.pass').waitFor();
  assert.match(await page.locator('.verify-msg.pass').innerText(), /Preset manifest and wrapped plan template verified/);
  await shot(page, 'lab22-A3-1-bench-card-again-verify-passes.png');
});

test('A3.2 on the bench specify bundle validate depends on its flags', async (t) => {
  if (benchOnly(t)) return;
  const page = await open();
  await terminal(page);

  await typeLine(page, 'specify bundle validate');
  const noPath = await terminalLines(page);
  assert.equal(noPath.some((line) => line.error && /No bundle\.yml found at/.test(line.text)), true, 'no --path looks in the project and errors');
  assert.equal(noPath.some((line) => line.text.includes('is well-formed and valid')), false);

  await terminal(page);
  await typeLine(page, 'specify bundle validate --path ../labs/fixtures/lab22/contoso-sdd-bundle --offline');
  const offline = await terminalLines(page);
  assert.deepEqual(
    offline.map((line) => line.text),
    [
      "! Could not verify extension 'contoso-review' offline (not bundled or installed); re-run validate online to check catalogs.",
      "! Could not verify workflow 'contoso-sdlc' offline (not bundled or installed); re-run validate online to check catalogs.",
      '✓ contoso-sdd is well-formed and valid.',
    ],
  );
  assert.equal(offline.some((line) => line.error), false, 'the notices are not error-toned');
  assert.equal(offline.every((line) => line.badged), true, 'the notices carry the SIM tag');
  await shot(page, 'lab22-A3-2-bundle-validate-offline.png');

  await terminal(page);
  await typeLine(page, 'specify bundle validate --path ../labs/fixtures/lab22/contoso-sdd-bundle');
  const online = await terminalLines(page);
  const onlineText = online.map((line) => line.text).join('\n');
  assert.match(onlineText, /Manifest is invalid:/);
  assert.match(onlineText, /Unresolved reference extension:contoso-review@1\.0\.0/);
  assert.match(onlineText, /Unresolved reference workflow:contoso-sdlc@1\.0\.0/);
  assert.doesNotMatch(onlineText, /contoso-sdd/, 'the preset resolves, so it is not named');
  assert.equal(online.every((line) => line.badged), true);
  await shot(page, 'lab22-A3-2-bundle-validate-online.png');
});

test('A3.3 the bench drawer keeps both cards and the command, and Verify is described as a two-file check', async () => {
  const page = await open();
  const bench = watchBench(page);
  const drawer = page.locator('.manual details.bench-drawer');

  assert.equal(await drawer.getAttribute('open'), null, 'the bench is closed until a learner opens it');
  await drawer.locator('summary').click();
  assert.equal(await drawer.locator('.snippet').count(), 3, 'two file cards and one command card');
  assert.equal(await drawer.getByRole('button', { name: 'Insert for me ▸', exact: true }).count(), 2);
  assert.equal(await drawer.getByRole('button', { name: 'Run it ▸', exact: true }).count(), 1);
  assert.match(await drawer.innerText(), /Verify, below the step, is a two-file check/);
  assert.match(await drawer.innerText(), /Insert the card again to restore it\./);
  assert.match(await page.locator('.verify-card').nth(1).innerText(), /Optional — check your work on the signed-in bench/);
  bench.assertNoBenchCalls();
  await shot(page, 'lab22-A3-3-bench-drawer.png');
});

// ── Loop B: the second step, lab22/catalog ────────────────────────────────────
// Everything below runs signed out and asserts that no request reached the bench and that nothing was fetched: not the sample archive,
// not a catalog. The step completes by its quiz, so neither simulation frame completes it.

const CATALOG_STEP = 'lab22/catalog';
const INIT_ROW = '$ specify init demo --integration copilot --preset https://example.com/preset.zip';
const URL_WARNING = "Warning: Preset 'https://example.com/preset.zip' not found in catalog. Skipping.";
const REFUSAL = [
  "Error: Preset 'community-governance' is from the 'community' catalog which is discovery-only (install not allowed).",
  "Add the catalog with --install-allowed or install from the preset's repository directly with --from.",
];
const NOT_FOUND = "Error: Preset 'community-governance' not found in catalog";
const NO_RESULTS = 'No presets found matching your criteria.';
const SAMPLE_NOTE = 'Illustrative sample; the real community catalog lists other IDs.';
const UNREACHABLE_NOTE = "Project file replaces built-ins (no community); contoso-approved's URL is illustrative and unreachable.";
const REVIEW_NOTE = 'Review the archive first, then --from <archive-url>.';
const ORG_YAML = [
  'catalogs:',
  '  - name: "contoso-approved"',
  '    url: "https://raw.githubusercontent.com/contoso/spec-kit-catalog/main/catalog.json"',
  '    priority: 1',
  '    install_allowed: true',
  '    …',
];
const COMMUNITY_YAML = [
  '  - name: "community"',
  '    url: "https://raw.githubusercontent.com/github/spec-kit/main/presets/catalog.community.json"',
  '    priority: 2',
  '    install_allowed: false',
  '    …',
];
const STRIP_BUILTIN = ['env:absent:unset', 'project:absent:absent', 'user:absent:absent', 'builtin:active:active'];
const STRIP_PROJECT = ['env:absent:unset', 'project:active:active', 'user:skipped:skipped', 'builtin:skipped:skipped'];

const openCatalog = () => openStep(context, studio.base, { lab: 22, stepIdx: 1 });
const greenFrame = (page) => page.locator('.sim-frame').nth(0);
const catalogFrame = (page) => page.locator('.sim-frame').nth(1);
const control = (frame, name) => frame.getByRole('button', { name, exact: true });
const stepButton = (frame, index) => frame.locator('.cat-steps li').nth(index).locator('button');

/** What a frame's live region says once it says something matching `pattern`: it is cleared and set again, so a message can land late. */
const liveOf = async (frame, pattern) => {
  await frame.locator('.sim-live').filter({ hasText: pattern }).waitFor({ state: 'attached' });
  return frame.locator('.sim-live').textContent();
};

/** Every URL the page requests from now on, so a test can show that nothing was fetched. */
const watchRequests = (page) => {
  const urls = [];
  page.on('request', (request) => urls.push(request.url()));
  return urls;
};
const strayRequests = (urls) => urls.filter((url) => /example\.com|raw\.githubusercontent\.com|contoso/.test(url));

/** The catalog simulation as plain data: the strip, the config in force, its file, the last command's output and what is installed. */
const catalogState = (page) =>
  page.locator('[data-cat="catalog"]').evaluate((root) => {
    const output = root.querySelector('[data-cat="output"]');
    const text = (nodes) => [...nodes].map((node) => node.textContent);
    return {
      strip: [...root.querySelectorAll('[data-cat="strip"] > li')].map((li) => `${li.dataset.layer}:${li.dataset.state}:${li.querySelector('.cat-tag').textContent}`),
      pressed: text(root.querySelectorAll('.cat-choice[aria-pressed="true"]')),
      source: root.querySelector('[data-cat="source"]').dataset.source,
      sourceLine: root.querySelector('[data-cat="source-line"]').textContent,
      yaml: text(root.querySelectorAll('[data-cat="yaml"] .cat-yline')),
      added: text(root.querySelectorAll('[data-cat="yaml"] .cat-yline[data-entry="community"]')),
      builtins: text(root.querySelectorAll('[data-cat="builtins"] li')),
      outcome: output.dataset.outcome,
      exit: output.dataset.exit ?? null,
      rerun: output.querySelector('[data-cat="rerun"]')?.textContent ?? null,
      rows: text(output.querySelectorAll('.cat-row')),
      hits: [...output.querySelectorAll('[data-cat="hit"]')].map((hit) => hit.dataset.id),
      chips: text(output.querySelectorAll('[data-cat="hit"] .cat-chip')),
      note: output.querySelector('[data-cat="note"]')?.textContent ?? null,
      installed: root.querySelector('[data-cat="installed"]').dataset.ids,
      installedText: root.querySelector('[data-cat="installed"]').textContent.trim(),
    };
  });

/** The green-exit drill as plain data: where it is, which steps are done, and each block of output. */
const greenState = (page) =>
  page.locator('[data-cat="green-exit"]').evaluate((root) => ({
    stage: root.dataset.stage,
    steps: [...root.querySelectorAll('[data-cat="init-steps"] > li')].map((li) => `${li.dataset.state}:${li.querySelector('button').getAttribute('aria-disabled')}`),
    current: root.querySelector('[data-cat="init-steps"] > li[aria-current="step"] button')?.textContent ?? null,
    blocks: [...root.querySelectorAll('.cat-blk')].map((block) => ({
      id: block.dataset.block,
      heading: block.querySelector('[data-cat="heading"]')?.textContent ?? null,
      rows: [...block.querySelectorAll('.cat-row')].map((row) => `${row.dataset.tone}|${row.textContent}`),
      exit: block.querySelector('[data-cat="exit"]')?.dataset.exit ?? null,
      verdict: block.querySelector('[data-cat="verdict"]')?.textContent ?? null,
    })),
  }));

/** The words a learner sees in the step before opening anything, counted the way the server-rendered test counts them: every text node is a word boundary. */
const stepWords = (page) =>
  page.evaluate(() => {
    const body = document.querySelector('.manual-inner > h1 + div').cloneNode(true);
    body.querySelectorAll('.note, .sim-live, dialog').forEach((node) => node.remove());
    body.querySelectorAll('details').forEach((drawer) => [...drawer.children].forEach((child) => { if (child.tagName !== 'SUMMARY') child.remove(); }));
    const cards = [...document.querySelectorAll('.manual-inner .verify-card')].map((card) => card.textContent).join(' ');
    const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
    const parts = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) parts.push(node.textContent);
    return `${parts.join(' ')} ${cards}`.replace(/\s+/g, ' ').trim().split(' ').length;
  });

// B2: the green exit ----------------------------------------------------------

test('B2.1 Run init is green: the warning, Project ready and exit 0, with the URL as --preset', async () => {
  const page = await openCatalog();
  const bench = watchBench(page);
  const requests = watchRequests(page);
  const frame = greenFrame(page);
  assert.deepEqual(await greenState(page), {
    stage: '0',
    steps: ['next:false', 'todo:true', 'todo:true'],
    current: 'Run init',
    blocks: [],
  });

  await control(frame, 'Run init').click();
  const state = await greenState(page);

  assert.equal(state.stage, '1');
  assert.deepEqual(state.steps, ['done:true', 'next:false', 'todo:true']);
  assert.deepEqual(state.blocks, [
    {
      id: 'init',
      heading: null,
      rows: [`cmd|${INIT_ROW}`, `warn|${URL_WARNING}`, 'dim|…', 'ok|Project ready.'],
      exit: '0',
      verdict: null,
    },
  ]);
  const exitChip = frame.getByRole('group', { name: 'Output of specify init' }).getByText('exit 0', { exact: true });
  assert.equal(await exitChip.isVisible(), true);
  const color = await exitChip.evaluate((chip) => getComputedStyle(chip).color);
  const [red, green, blue] = color.match(/\d+/g)?.map(Number) ?? [];
  assert.ok(green > red && green > blue, `the exit 0 chip should be visibly green, got ${color}`);
  assert.match(await liveOf(frame, /exited 0/), /Ran specify init with a URL as --preset\. It printed a warning, then Project ready, and exited 0\./);
  assert.deepEqual(await progress(page), {}, 'the quiz completes this step, not the drill');
  assert.deepEqual(strayRequests(requests), [], 'the sample URL is never fetched');
  bench.assertNoBenchCalls();
  await shot(page, 'lab22-B2-1-run-init-green-exit-0.png');
});

test('B2.2 Check installed presets shows no preset next to the green exit', async () => {
  const page = await openCatalog();
  const bench = watchBench(page);
  const frame = greenFrame(page);
  await control(frame, 'Run init').click();

  await control(frame, 'Check installed presets').click();
  const state = await greenState(page);

  assert.equal(state.stage, '2');
  assert.deepEqual(state.steps, ['done:true', 'done:true', 'next:false']);
  assert.deepEqual(state.blocks.map((block) => block.id), ['init', 'list'], 'the green exit stays on screen beside the empty list');
  assert.equal(state.blocks[0].exit, '0');
  assert.deepEqual(state.blocks[1].rows, ['cmd|demo$ specify preset list', 'warn|No presets installed.', 'dim|…']);
  assert.equal(state.blocks[1].verdict, 'Project created; no preset installed.');
  assert.match(await liveOf(frame, /No presets installed/), /In demo, specify preset list says No presets installed\. The green exit left no preset\./);
  bench.assertNoBenchCalls();
  await shot(page, 'lab22-B2-2-check-installed-presets-none.png');
});

test('B2.3 the repair names demo as the target, uses preset add --from and not init --preset, and fetches nothing', async () => {
  const page = await openCatalog();
  const bench = watchBench(page);
  const requests = watchRequests(page);
  const frame = greenFrame(page);
  for (const name of ['Run init', 'Check installed presets']) await control(frame, name).click();

  await control(frame, 'Show correct archive command').click();
  const state = await greenState(page);

  const repair = state.blocks.find((block) => block.id === 'repair');
  assert.equal(state.stage, '3');
  assert.deepEqual(state.steps, ['done:true', 'done:true', 'done:true']);
  assert.equal(repair.heading, 'Inside demo/, after init (not run):');
  assert.deepEqual(repair.rows, [
    'cmd|$ cd demo',
    'cmd|$ specify preset add --from https://example.com/preset.zip',
    'dim|Nothing is fetched or installed.',
    'dim|init --preset never takes a URL.',
  ]);
  assert.equal(repair.exit, null, 'a command that was not run has no exit code');
  assert.deepEqual(repair.rows.filter((row) => row.startsWith('cmd|') && row.includes('--preset')), [], 'the repair is not init --preset');
  assert.deepEqual(
    state.blocks.flatMap((block) => block.rows).filter((row) => /✓|successfully|downloaded/i.test(row)),
    [],
    'nothing is claimed installed',
  );
  assert.deepEqual(state.blocks.flatMap((block) => block.rows).filter((row) => row.startsWith('ok|')), ['ok|Project ready.'], 'the one green line is init\'s');
  assert.match(await liveOf(frame, /Not run/), /run inside demo after init, is specify preset add --from the archive URL\. Not run: nothing is fetched or installed\./);
  assert.deepEqual(strayRequests(requests), [], 'the sample URL is never fetched');
  assert.deepEqual(await progress(page), {});
  bench.assertNoBenchCalls();
  await shot(page, 'lab22-B2-3-repair-demo-preset-add-from.png');
});

test('B2.4 the steps run in order: a step ahead is answered, not run, and a step already run is not run again', async () => {
  const page = await openCatalog();
  const bench = watchBench(page);
  const frame = greenFrame(page);

  await control(frame, 'Show correct archive command').click({ force: true });
  assert.match(await liveOf(frame, /first/), /Run "Run init" first\./);
  assert.equal((await greenState(page)).stage, '0', 'a step ahead changes nothing');
  await control(frame, 'Check installed presets').click({ force: true });
  assert.equal((await greenState(page)).stage, '0');
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Check installed presets', 'a step not yet reachable keeps focus, so the answer is heard');

  await control(frame, 'Run init').click();
  await stepButton(frame, 0).click({ force: true });
  assert.match(await liveOf(frame, /already ran/), /Run init already ran\./);
  assert.equal((await greenState(page)).stage, '1', 'running a step twice changes nothing');
  assert.equal(await stepButton(frame, 0).getAttribute('aria-label'), 'Run init (done)');
  bench.assertNoBenchCalls();
  await shot(page, 'lab22-B2-4-steps-run-in-order.png');
});

test('B2.5 Reset starts the drill over and the drill works from the keyboard', async () => {
  const page = await openCatalog();
  const bench = watchBench(page);
  const frame = greenFrame(page);

  await stepButton(frame, 0).focus();
  await page.keyboard.press('Enter');
  assert.equal((await greenState(page)).stage, '1');
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Check installed presets');
  await page.keyboard.press('Space');
  assert.equal((await greenState(page)).stage, '2');

  await frame.getByRole('button', { name: 'Reset ↺' }).click();

  assert.deepEqual(await greenState(page), { stage: '0', steps: ['next:false', 'todo:true', 'todo:true'], current: 'Run init', blocks: [] });
  assert.deepEqual(await progress(page), {});
  bench.assertNoBenchCalls();
});

// B1: search, lose, restore and refuse -----------------------------------------

test('B1.1 the catalog simulation starts on the built-ins, with no file, no output and contoso-sdd installed', async () => {
  const page = await openCatalog();
  const bench = watchBench(page);

  const state = await catalogState(page);

  assert.deepEqual(state.strip, STRIP_BUILTIN);
  assert.deepEqual(state.pressed, ['Use built-ins']);
  assert.equal(state.source, 'builtin');
  assert.equal(state.sourceLine, 'Using built-in default catalog stack.');
  assert.deepEqual(state.builtins, ['default (priority 1) — install allowed', 'community (priority 2) — discovery only']);
  assert.deepEqual(state.yaml, [], 'there is no file yet');
  assert.equal(state.outcome, 'idle');
  assert.deepEqual(state.rows, ['Search governance on built-ins first.']);
  assert.equal(state.installed, 'contoso-sdd v1.0.0');
  assert.equal(state.installedText, 'Separate sample project: contoso-sdd v1.0.0 already present');
  assert.doesNotMatch(state.installedText, /§22\.4/);
  assert.equal(await page.locator('[data-cat="strip"]').getAttribute('aria-labelledby').then((id) => page.locator(`[id="${id}"]`).innerText()), 'First existing wins');
  bench.assertNoBenchCalls();
  await shot(page, 'lab22-B1-1-starts-on-the-built-ins.png');
});

test('B1.1a before any command the output panel gives the first move and then the moves that put one ID under two configs', async () => {
  const page = await openCatalog();
  const bench = watchBench(page);
  const frame = catalogFrame(page);
  const plan = frame.locator('[data-cat="plan"]');

  assert.equal(
    await plan.innerText(),
    'Next, before the quiz: Apply org-only config and try Install by ID, then Re-declare community and read the rerun of that same install.',
  );
  assert.equal(await plan.evaluate((element) => element.previousElementSibling?.textContent), 'Search governance on built-ins first.', 'it follows the first move');
  for (const name of ['Apply org-only config', 'Install by ID', 'Re-declare community']) {
    assert.equal(await control(frame, name).count(), 1, `${name} is a control the simulation has`);
  }
  assert.equal(await plan.locator('xpath=ancestor::*[@data-cat="output"]').getAttribute('data-outcome'), 'idle');

  await control(frame, 'Search governance').click();
  assert.equal(await plan.count(), 0, 'it goes once a command has printed');
  await frame.getByRole('button', { name: 'Reset ↺' }).click();
  assert.equal(await plan.count(), 1, 'Reset brings it back');
  await control(frame, 'Apply org-only config').click();
  assert.equal(await plan.count(), 0, 'past the first move, the panel sends a learner back to it instead');
  bench.assertNoBenchCalls();
});

test('B1.2 searching governance on the built-ins finds the community sample, labelled illustrative', async () => {
  const page = await openCatalog();
  const bench = watchBench(page);
  const requests = watchRequests(page);
  const frame = catalogFrame(page);

  await control(frame, 'Search governance').click();
  const state = await catalogState(page);

  assert.equal(state.outcome, 'found');
  assert.equal(state.exit, '0');
  assert.deepEqual(state.hits, ['community-governance']);
  assert.deepEqual(state.chips, ['community catalog', 'discovery only']);
  assert.deepEqual(state.rows, ['$ specify preset search governance']);
  assert.equal(state.note, SAMPLE_NOTE);
  assert.match(await liveOf(frame, /found the illustrative sample/), /specify preset search governance found the illustrative sample community-governance, from the community catalog\. Exit 0\./);
  assert.deepEqual(strayRequests(requests), [], 'no catalog is fetched');
  bench.assertNoBenchCalls();
  await shot(page, 'lab22-B1-2-search-finds-the-community-sample.png');
});

test('B1.3 applying an org-only project config loses the community result: the project file replaces the built-ins', async () => {
  const page = await openCatalog();
  const bench = watchBench(page);
  const frame = catalogFrame(page);
  await control(frame, 'Search governance').click();
  assert.equal((await catalogState(page)).outcome, 'found');

  await control(frame, 'Apply org-only config').click();
  const state = await catalogState(page);

  assert.deepEqual(state.strip, STRIP_PROJECT, 'the project file is the first source that exists, so the user file and the built-ins are never read');
  assert.deepEqual(state.pressed, ['Apply org-only config']);
  assert.equal(state.source, 'project');
  assert.equal(state.sourceLine, 'Config: .specify/preset-catalogs.yml');
  assert.deepEqual(state.yaml, ORG_YAML, 'the org entry alone');
  assert.deepEqual(state.added, []);
  assert.deepEqual(state.builtins, [], 'the built-in stack is gone');
  assert.equal(state.outcome, 'none', 'the same search now finds nothing');
  assert.equal(state.rerun, 'Search rerun: the project file replaces the built-ins.');
  assert.equal(state.exit, '0');
  assert.deepEqual(state.hits, []);
  assert.deepEqual(state.rows, ['$ specify preset search governance', NO_RESULTS]);
  assert.equal(state.note, UNREACHABLE_NOTE);
  assert.match(
    await liveOf(frame, /Run again/),
    /Org-only project config applied\. The file replaces the built-ins, so community is no longer active\. Run again: specify preset search governance found no presets\. Exit 0\./,
  );
  bench.assertNoBenchCalls();
  await shot(page, 'lab22-B1-3-org-only-config-loses-the-result.png');
});

test('B1.3a once a project file is in force the strip says which files count, and the strip is described by that line', async () => {
  const page = await openCatalog();
  const bench = watchBench(page);
  const frame = catalogFrame(page);
  const condition = frame.locator('[data-cat="strip-condition"]');
  assert.equal(await condition.count(), 0, 'with no file there is nothing for it to qualify');

  for (const name of ['Apply org-only config', 'Re-declare community']) {
    await control(frame, name).click();
    assert.equal(await condition.innerText(), 'Only a valid, nonempty catalogs list counts.');
    assert.equal(await condition.isVisible(), true);
    assert.equal(await frame.locator('[data-cat="strip"]').getAttribute('aria-describedby'), await condition.getAttribute('id'));
    assert.equal(
      await frame.locator('[data-cat="strip"]').getAttribute('aria-labelledby').then((id) => frame.locator(`[id="${id}"]`).innerText()),
      'First existing wins',
      'the strip keeps its label',
    );
  }
  await control(frame, 'Use built-ins').click();
  assert.equal(await condition.count(), 0);
  assert.equal(await frame.locator('[data-cat="strip"]').getAttribute('aria-describedby'), null);
  bench.assertNoBenchCalls();
});

test('B1.4 re-declaring community with install_allowed false brings the result back, and the file shows what was added', async () => {
  const page = await openCatalog();
  const bench = watchBench(page);
  const frame = catalogFrame(page);
  await control(frame, 'Search governance').click();
  await control(frame, 'Apply org-only config').click();

  await control(frame, 'Re-declare community').click();
  const state = await catalogState(page);

  assert.deepEqual(state.pressed, ['Re-declare community']);
  assert.deepEqual(state.strip, STRIP_PROJECT);
  assert.deepEqual(state.yaml, [...ORG_YAML, ...COMMUNITY_YAML]);
  assert.deepEqual(state.added, COMMUNITY_YAML, 'the five community lines are the ones the learner added');
  assert.ok(state.yaml.includes('    install_allowed: false'), 'discovery only');
  assert.equal(state.outcome, 'found', 'back after re-declaration');
  assert.deepEqual(state.hits, ['community-governance']);
  assert.match(await frame.locator('.cat-yline[data-entry="community"]').first().evaluate((line) => getComputedStyle(line, '::before').content), /^"\+"/, 'a plus in the gutter marks each added line');
  assert.match(await liveOf(frame, /Community re-declared/), /Community re-declared with install_allowed false\. It is active again, discovery only\. Run again: .*found the illustrative sample/);
  bench.assertNoBenchCalls();
  await shot(page, 'lab22-B1-4-redeclared-community-is-back.png');
});

test('B1.5 Install by ID is then refused as discovery-only, and the installed presets are unchanged', async () => {
  const page = await openCatalog();
  const bench = watchBench(page);
  const requests = watchRequests(page);
  const frame = catalogFrame(page);
  for (const name of ['Search governance', 'Apply org-only config', 'Re-declare community']) await control(frame, name).click();
  const before = await catalogState(page);

  await control(frame, 'Install by ID').click();
  const state = await catalogState(page);

  assert.equal(state.outcome, 'refused');
  assert.equal(state.exit, '1');
  assert.deepEqual(state.rows, ['$ specify preset add community-governance', ...REFUSAL]);
  assert.match(state.rows[2], /--from\.$/, 'the refusal names the --from form');
  assert.deepEqual([state.installed, before.installed], ['contoso-sdd v1.0.0', 'contoso-sdd v1.0.0'], 'installed state is unchanged');
  assert.equal(state.installedText, 'Separate sample project: contoso-sdd v1.0.0 already present (unchanged)');
  assert.match(await liveOf(frame, /was refused/), /was refused: the community catalog is discovery-only\. Exit 1\. Installed presets are unchanged\./);
  assert.deepEqual(strayRequests(requests), [], 'nothing is fetched or downloaded');
  bench.assertNoBenchCalls();
  await shot(page, 'lab22-B1-5-install-by-id-refused.png');
});

test('B1.5a the refusal explains that the archive goes through review first, in the result and in what a screen reader hears', async () => {
  const page = await openCatalog();
  const bench = watchBench(page);
  const requests = watchRequests(page);
  const frame = catalogFrame(page);
  for (const name of ['Search governance', 'Apply org-only config', 'Re-declare community', 'Install by ID']) await control(frame, name).click();

  const state = await catalogState(page);
  const note = frame.locator('[data-cat="output"] [data-cat="note"]');

  assert.equal(state.outcome, 'refused');
  assert.equal(state.note, REVIEW_NOTE, 'the result says the archive goes through review before --from');
  assert.equal(await note.isVisible(), true, 'the note is drawn, not only in the markup');
  assert.equal(await note.evaluate((element) => element.previousElementSibling?.getAttribute('data-cat')), 'exit', 'it follows the exit code directly');
  assert.deepEqual(state.rows, ['$ specify preset add community-governance', ...REFUSAL], "the note is the simulation's sentence: Spec Kit's own lines are unchanged");
  assert.match(await liveOf(frame, /Review the archive first/), /Installed presets are unchanged\. Review the archive first, then use --from with its URL\./);
  assert.equal(state.installedText, 'Separate sample project: contoso-sdd v1.0.0 already present (unchanged)');
  assert.deepEqual(strayRequests(requests), [], 'no approval is requested and nothing is fetched');
  bench.assertNoBenchCalls();
  await frame.locator('[data-cat="installed"]').scrollIntoViewIfNeeded();
  await shot(page, 'lab22-B1-5a-refusal-points-to-review.png');
});

test('B1.6 under the org-only file the same install is not found, not refused: community is no longer a catalog', async () => {
  const page = await openCatalog();
  const bench = watchBench(page);
  const frame = catalogFrame(page);

  await control(frame, 'Apply org-only config').click();
  await control(frame, 'Install by ID').click();
  const notFound = await catalogState(page);
  await shot(page, 'lab22-B1-6-org-only-install-is-not-found.png');
  await control(frame, 'Re-declare community').click();
  const refused = await catalogState(page);
  await control(frame, 'Use built-ins').click();
  const builtIn = await catalogState(page);

  assert.equal(notFound.outcome, 'not-found');
  assert.equal(notFound.exit, '1');
  assert.deepEqual(notFound.rows, ['$ specify preset add community-governance', NOT_FOUND]);
  assert.equal(notFound.note, UNREACHABLE_NOTE);
  assert.equal(refused.outcome, 'refused', 'the same command, once community is declared again, is refused instead');
  assert.equal(builtIn.outcome, 'refused', 'on the built-ins community is discovery-only too');
  assert.deepEqual(builtIn.yaml, [], 'removing the file brings the built-ins back');
  assert.deepEqual([notFound.installed, refused.installed, builtIn.installed], ['contoso-sdd v1.0.0', 'contoso-sdd v1.0.0', 'contoso-sdd v1.0.0']);
  bench.assertNoBenchCalls();
});

test('B1.6a switching away from discovery-only clears the review guidance for the last install', async () => {
  const page = await openCatalog();
  const bench = watchBench(page);
  const frame = catalogFrame(page);
  await control(frame, 'Re-declare community').click();
  await control(frame, 'Install by ID').click();
  const refused = await catalogState(page);
  assert.equal(refused.note, REVIEW_NOTE);
  await liveOf(frame, /Review the archive first/);

  await control(frame, 'Apply org-only config').click();
  const notFound = await catalogState(page);

  assert.equal(notFound.outcome, 'not-found', 'the last install is evaluated against the new config');
  assert.equal(notFound.note, UNREACHABLE_NOTE, 'the old refusal guidance is replaced, not carried over');
  assert.doesNotMatch(await liveOf(frame, /not found in catalog/), /Review the archive first/);
  assert.equal(notFound.installed, refused.installed);
  bench.assertNoBenchCalls();
  await shot(page, 'lab22-B1-6a-org-only-clears-review-guidance.png');
});

test('B1.7 the config buttons are toggles and the simulation works from the keyboard', async () => {
  const page = await openCatalog();
  const bench = watchBench(page);
  const frame = catalogFrame(page);
  const focused = () => page.evaluate(() => document.activeElement?.textContent.trim());

  await control(frame, 'Use built-ins').focus();
  await page.keyboard.press('Tab');
  assert.equal(await focused(), 'Apply org-only config');
  await page.keyboard.press('Enter');
  assert.deepEqual((await catalogState(page)).pressed, ['Apply org-only config']);
  await page.keyboard.press('Tab');
  assert.equal(await focused(), 'Re-declare community');
  await page.keyboard.press('Space');
  assert.deepEqual((await catalogState(page)).pressed, ['Re-declare community']);
  await page.keyboard.press('Tab');
  assert.equal(await focused(), 'Search governance');
  await page.keyboard.press('Enter');
  assert.equal((await catalogState(page)).outcome, 'found');
  await page.keyboard.press('Tab');
  assert.equal(await focused(), 'Install by ID');
  await page.keyboard.press('Space');
  assert.equal((await catalogState(page)).outcome, 'refused');

  assert.equal(await frame.locator('.sim-live').getAttribute('aria-live'), 'polite');
  assert.equal(await frame.getByRole('group', { name: 'Project config' }).locator('[aria-pressed="true"]').count(), 1, 'exactly one config is pressed');
  assert.equal(await frame.getByRole('group', { name: 'Commands' }).locator('[aria-pressed]').count(), 0, 'the two commands are plain buttons, not toggles');
  bench.assertNoBenchCalls();
});

test('B1.8 Reset starts the catalog simulation over', async () => {
  const page = await openCatalog();
  const bench = watchBench(page);
  const frame = catalogFrame(page);
  for (const name of ['Apply org-only config', 'Re-declare community', 'Install by ID']) await control(frame, name).click();
  assert.equal((await catalogState(page)).outcome, 'refused');

  await frame.getByRole('button', { name: 'Reset ↺' }).click();
  const state = await catalogState(page);

  assert.deepEqual([state.pressed, state.outcome, state.source, state.yaml], [['Use built-ins'], 'idle', 'builtin', []]);
  assert.deepEqual(await progress(page), {});
  bench.assertNoBenchCalls();
});

// B3: the quiz -----------------------------------------------------------------

test('B3.1 the quiz predicts what the simulation shows, and a right answer completes the step with no verify call', async () => {
  const page = await openCatalog();
  const bench = watchBench(page);
  const frame = catalogFrame(page);
  await control(frame, 'Apply org-only config').click();
  await control(frame, 'Install by ID').click();
  assert.equal((await catalogState(page)).outcome, 'not-found', 'the simulation shows the answer the quiz asks for');
  const options = await page.locator('.quiz label span').allInnerTexts();
  assert.deepEqual(options, ['Not found: community was replaced', 'Refused: community is discovery-only', 'Installed: contoso-approved allows installs']);
  assert.match(await page.locator('.quiz-q').innerText(), /^Predict: under org-only config, what does specify preset add community-governance print\?$/);

  await page.locator('.quiz input[type=radio]').nth(1).check();
  await page.getByRole('button', { name: 'Check answer ▸', exact: true }).click();
  assert.equal(await page.locator('.quiz-result.no').count(), 1);
  assert.equal((await progress(page))[CATALOG_STEP], undefined, 'a wrong answer completes nothing');
  await shot(page, 'lab22-B3-1-wrong-answer-does-not-complete.png');
  await page.locator('.quiz input[type=radio]').nth(0).check();
  await page.getByRole('button', { name: 'Check answer ▸', exact: true }).click();
  await page.locator('.quiz-result.ok').waitFor();

  assert.equal((await progress(page))[CATALOG_STEP], true);
  assert.match(await page.locator('.quiz-result.ok').innerText(), /File replaces the built-ins: community is gone, not found\./);
  assert.equal(await page.locator('.sim-frame .sim-chip').count(), 0, 'a quiz step completes by its quiz: no simulation frame carries a completion chip');
  assert.deepEqual(bench.calls.filter((call) => call.path.endsWith('/api/verify')), []);
  bench.assertNoBenchCalls();
  await shot(page, 'lab22-B3-1-right-answer-completes-the-step.png');
});

test('B3.2 neither simulation completes the step on its own', async () => {
  const page = await openCatalog();
  const bench = watchBench(page);
  for (const name of ['Run init', 'Check installed presets', 'Show correct archive command']) await control(greenFrame(page), name).click();
  for (const name of ['Search governance', 'Apply org-only config', 'Re-declare community', 'Install by ID']) await control(catalogFrame(page), name).click();

  assert.deepEqual(await progress(page), {});
  assert.equal(await page.locator('.sim-frame .sim-chip').count(), 0);
  bench.assertNoBenchCalls();
});

test('B3.3 each Reset preserves the other simulation and saved quiz progress', async () => {
  const page = await openCatalog();
  const bench = watchBench(page);
  const green = greenFrame(page);
  const catalog = catalogFrame(page);
  await page.getByRole('radio', { name: 'Not found: community was replaced', exact: true }).check();
  await page.getByRole('button', { name: 'Check answer ▸', exact: true }).click();
  assert.deepEqual(await progress(page), { [CATALOG_STEP]: true });

  await control(green, 'Run init').click();
  await control(catalog, 'Re-declare community').click();
  await control(catalog, 'Install by ID').click();
  const refused = await catalogState(page);
  assert.equal(refused.outcome, 'refused');
  await control(green, 'Reset ↺').click();

  assert.deepEqual((await greenState(page)).blocks, []);
  assert.deepEqual(await catalogState(page), refused, 'resetting init must not discard the catalog refusal');

  await control(green, 'Run init').click();
  const initialized = await greenState(page);
  assert.equal(initialized.stage, '1');
  await control(catalog, 'Reset ↺').click();

  assert.equal((await catalogState(page)).outcome, 'idle');
  assert.deepEqual(await greenState(page), initialized, 'resetting the catalog must not discard the init output');
  assert.deepEqual(await progress(page), { [CATALOG_STEP]: true }, 'only quiz progress persists');
  bench.assertNoBenchCalls();
  await shot(page, 'lab22-B3-3-isolated-resets-keep-quiz-progress.png');
});

// Whole step: budget, motion and width ---------------------------------------------

/** Drive both simulations to their busiest state and answer the quiz right, calling `measure(label)` after every move. */
async function walkTheStep(page, measure) {
  await measure('initial');
  for (const name of ['Run init', 'Check installed presets', 'Show correct archive command']) {
    await control(greenFrame(page), name).click();
    await measure(`green: ${name}`);
  }
  for (const [name, label] of [
    ['Search governance', 'builtin search'],
    ['Install by ID', 'builtin install'],
    ['Apply org-only config', 'org install'],
    ['Search governance', 'org search'],
    ['Re-declare community', 'redeclared search'],
    ['Install by ID', 'redeclared install'],
  ]) {
    await control(catalogFrame(page), name).click();
    await measure(`catalog: ${label}`);
  }
  await page.locator('.quiz input[type=radio]').nth(0).check();
  await page.getByRole('button', { name: 'Check answer ▸', exact: true }).click();
  await page.locator('.quiz-result.ok').waitFor();
  await measure('quiz answered');
}

test('B1.9 the step stays within about 250 visible words in every state of both simulations', async () => {
  const page = await openCatalog();
  const bench = watchBench(page);
  const counts = {};

  await walkTheStep(page, async (label) => { counts[label] = await stepWords(page); });

  for (const [state, words] of Object.entries(counts)) assert.ok(words <= 250, `${state}: ${words} visible words`);
  assert.ok(Math.max(...Object.values(counts)) >= 200, 'the busiest state is measured, not a near-empty one');
  bench.assertNoBenchCalls();
});

test('B1.9a the lead adds exactly its 28 words to the counted text', async () => {
  const page = await openCatalog();
  const bench = watchBench(page);

  // The same counter as B1.9, run twice: once on the step as it is, once with the lead taken out of the copy it counts.
  const { lead, added } = await page.evaluate(() => {
    const counted = (withoutLead) => {
      const body = document.querySelector('.manual-inner > h1 + div').cloneNode(true);
      if (withoutLead) body.querySelectorAll('.step-lead').forEach((node) => node.remove());
      body.querySelectorAll('.note, .sim-live, dialog').forEach((node) => node.remove());
      body.querySelectorAll('details').forEach((drawer) => [...drawer.children].forEach((child) => { if (child.tagName !== 'SUMMARY') child.remove(); }));
      const cards = [...document.querySelectorAll('.manual-inner .verify-card')].map((card) => card.textContent).join(' ');
      const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
      const parts = [];
      for (let node = walker.nextNode(); node; node = walker.nextNode()) parts.push(node.textContent);
      return `${parts.join(' ')} ${cards}`.replace(/\s+/g, ' ').trim().split(' ').length;
    };
    return { lead: document.querySelector('.step-lead').textContent.trim().split(/\s+/).length, added: counted(false) - counted(true) };
  });

  assert.deepEqual({ lead, added }, { lead: 28, added: 28 });
  bench.assertNoBenchCalls();
});

test('B1.9b the reruns with the quiz answered, the built-ins one being the busiest, stay within 250 visible words', async () => {
  const page = await openCatalog();
  const bench = watchBench(page);
  const counts = {};
  for (const name of ['Run init', 'Check installed presets', 'Show correct archive command']) await control(greenFrame(page), name).click();
  for (const name of ['Apply org-only config', 'Install by ID']) await control(catalogFrame(page), name).click();
  await page.locator('.quiz input[type=radio]').nth(0).check();
  await page.getByRole('button', { name: 'Check answer ▸', exact: true }).click();
  await page.locator('.quiz-result.ok').waitFor();

  // The same install, read again after each switch: the busiest state is the built-ins, where their listing is on screen.
  for (const [name, label] of [
    ['Re-declare community', 're-declared install rerun'],
    ['Use built-ins', 'built-ins install rerun'],
  ]) {
    await control(catalogFrame(page), name).click();
    const state = await catalogState(page);
    assert.deepEqual([state.outcome, state.rerun !== null], ['refused', true], `${label} is the install, refused, read again`);
    counts[label] = await stepWords(page);
  }

  for (const [state, words] of Object.entries(counts)) assert.ok(words <= 250, `${state}: ${words} visible words`);
  bench.assertNoBenchCalls();
});

test('B1.10 nothing animates in either simulation, with or without a preference for reduced motion', async () => {
  for (const reducedMotion of ['no-preference', 'reduce']) {
    await context.close();
    context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion });
    const page = await openCatalog();
    const bench = watchBench(page);
    let running = 0;

    await walkTheStep(page, async () => {
      running += await page.evaluate(() => document.getAnimations().filter((animation) => animation.effect?.target?.closest?.('.sim-frame')).length);
    });

    assert.equal(running, 0, `no animation runs in the simulations (${reducedMotion})`);
    bench.assertNoBenchCalls();
  }
});

test('B1.11 neither simulation scrolls sideways at the manual column or at 390 by 844, in any state', async () => {
  const overflow = (page) =>
    page.evaluate(() => ({
      page: document.documentElement.scrollWidth - window.innerWidth,
      parts: ['.sim-frame', '.sim-frame .cat', '.cat-strip', '.cat-yaml', '.cat-out', '.cat-blk', '.cat-steps']
        .flatMap((selector) => [...document.querySelectorAll(selector)].map((element) => ({ selector, over: element.scrollWidth - element.clientWidth })))
        .filter(({ over }) => over > 1),
    }));
  for (const { width, height, label } of [{ width: 1240, height: 900, label: 'manual-column' }, { width: 390, height: 844, label: '390x844' }]) {
    await context.close();
    context = await browser.newContext({ viewport: { width, height } });
    const page = await openCatalog();
    const bench = watchBench(page);
    const seen = [];

    await walkTheStep(page, async (state) => { seen.push({ state, ...(await overflow(page)) }); });

    assert.deepEqual(seen.filter((entry) => entry.page !== 0 || entry.parts.length > 0), [], `nothing overflows (${label})`);
    if (label === 'manual-column') {
      const box = await catalogFrame(page).boundingBox();
      assert.ok(box.width >= 440 && box.width <= 470, `the frame is about the 454 px column: ${box.width}`);
    }
    bench.assertNoBenchCalls();
    await catalogFrame(page).scrollIntoViewIfNeeded();
    await shot(page, `lab22-B1-11-no-overflow-${label}.png`);
  }
});

test('B1.12 every line of text in both simulations meets AA contrast as drawn, in the busiest state', async () => {
  const page = await openCatalog();
  const bench = watchBench(page);
  await walkTheStep(page, async () => undefined);

  // The computed text colour of every element that holds text of its own, against its background composited over each ancestor's up to the first opaque one.
  const samples = await page.locator('.sim-frame .cat').evaluateAll((roots) =>
    roots.flatMap((root) =>
      [...root.querySelectorAll('*')]
        .filter((element) => [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent.trim() !== ''))
        .map((element) => {
          const layers = [];
          for (let node = element; node; node = node.parentElement) {
            const { backgroundColor } = getComputedStyle(node);
            layers.push(backgroundColor);
            if (/^rgb\(/.test(backgroundColor)) break;
          }
          return { text: element.textContent.trim().slice(0, 40), color: getComputedStyle(element).color, layers };
        }),
    ),
  );

  assert.ok(samples.length >= 40, `measured ${samples.length} pieces of text`);
  const failing = samples
    .map((sample) => ({ ...sample, ratio: contrastOf(sample.color, sample.layers) }))
    .filter(({ ratio }) => ratio < 4.5)
    .map(({ text, ratio, color }) => `"${text}" is ${ratio.toFixed(2)}:1 (${color})`);
  assert.deepEqual(failing, [], 'AA needs 4.5:1 for this text');
  bench.assertNoBenchCalls();
  await shot(page, 'lab22-B1-12-contrast-busiest-state.png');
});
