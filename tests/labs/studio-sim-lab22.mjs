// Lab 22 acceptance tests: the composition explorer (A1), the lab's animated figure (A2) and the optional bench (A3).
// Build first: cd lab-studio && npm run build
// Run: LAB_STUDIO_QA_SCRATCH=<scratch dir> node --test --test-concurrency=1 tests/labs/studio-sim-lab22.mjs
// Playwright comes from node/ or LAB_STUDIO_QA_PLAYWRIGHT_MODULE; LAB_STUDIO_QA_SCREENSHOT_DIR is where each criterion's screenshot goes.
// With STUDIO_URL set the same file runs against that studio. Every simulation test is signed out and asserts that no request
// reached the bench; the tests that drive the bench terminal skip themselves against a hosted studio.
import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, test } from 'node:test';
import { launchBrowser, openStep, progress, resetSandbox, shot, startStudio, watchBench } from './helpers/studio-sim.mjs';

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

test('A1.3a the layer controls explain priority and the extension replaces the schematic core excerpt', async () => {
  const page = await open();
  const bench = watchBench(page);
  const layers = page.getByRole('group', { name: 'Layers present for plan-template' });
  const choices = page.locator('.comp-set').filter({ has: layers });
  const preview = page.locator('[data-comp="preview"]');
  const priority = choices.getByText(/Preset priority defaults to 10\. A lower number wins; a tie goes to the first id alphabetically\./);
  await priority.waitFor({ state: 'visible' });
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
  ]) {
    for (const move of moves) await button(page, move).click();
    counts[state] = await visibleWords(page);
  }

  assert.equal(await page.locator('[data-comp="drill-hidden"]').count(), 1, 'the last state is the one that says why nothing shows');
  for (const [state, words] of Object.entries(counts)) assert.ok(words <= 250, `${state}: ${words} visible words`);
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
  'The installed wrapper is broken, but plan-template is not reading it. Switch Fixture preset on, and Project override off, for plan-template to see the break.';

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
    assert.equal(await page.locator('[data-comp="drill-hidden"]').innerText(), HIDDEN_BREAK);
    assert.match(await announcedMatching(page, /is not reading it/), /Reinstalled: the installed copy now matches the source\..*The installed wrapper is broken, but plan-template is not reading it\./);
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
  assert.equal(await page.locator('[data-comp="drill-hidden"]').innerText(), HIDDEN_BREAK);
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
    assert.equal(await current.innerText(), 'Show the break (Fixture preset on, Project override off)');
    assert.equal(await page.locator('[data-comp="drill-broken"]').count(), 0);
    await shot(page, `lab22-A1-18-${slug}-masked-checklist.png`);

    // Even if the learner restores the source while still masked, the checklist keeps pointing to Show the break.
    await button(page, 'Restore source wrapper').click();
    assert.equal(await current.innerText(), 'Show the break (Fixture preset on, Project override off)');

    // Once the masking layer is toggled so the break appears, the inline summary shows and Reinstall becomes next.
    await button(page, control).click();
    assert.equal(await page.locator('[data-comp="drill-broken"]').count(), 1);
    assert.equal(await current.innerText(), 'Reinstall');
    bench.assertNoBenchCalls();
  }
});

// ── A2: the animated figure ───────────────────────────────────────────────────

test('A2.1 the figure sits after the privilege note, names its panels, and Enlarge, Esc and the text description work', async () => {
  const page = await open();
  const bench = watchBench(page);
  const figure = page.locator('figure.kit-figure');

  assert.equal(await figure.count(), 1);
  const order = await page.evaluate(() =>
    [...document.querySelector('.manual-inner > h1 + div').children].map((el) => el.className.split(' ')[0] || el.tagName.toLowerCase()));
  assert.deepEqual(order.slice(0, 3), ['note', 'kit-figure', 'sim-frame']);
  const caption = await figure.locator('figcaption .kit-figure-cap').innerText();
  for (const panel of ['four-layer resolution stack', 'catalog governance', 'bundle validation']) assert.ok(caption.includes(panel), `the caption names ${panel}`);
  assert.equal(await figure.locator('img').evaluate((img) => img.complete && img.naturalWidth), 1600, 'the capture loads at 1600 px');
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
