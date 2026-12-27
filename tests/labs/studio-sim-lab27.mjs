// Lab 27 acceptance tests, Loop A: the replay player (A1), the drawers and the word budget (A2) and the fidelity copy (A3).
// Build first: cd lab-studio && npm run build
// Run: LAB_STUDIO_QA_SCRATCH=<scratch dir> node --test --test-concurrency=1 tests/labs/studio-sim-lab27.mjs
// With STUDIO_URL set the same file runs against that studio, signed out, and skips every check that needs its bench terminal.
// The replay checks run signed out and prove, with watchBench, that nothing reached the bench: no terminal line, no verify, no sandbox
// call, no Copilot session. Screenshots, one per criterion, go to LAB_STUDIO_QA_SCREENSHOT_DIR when it is set.
//
// The acceptance criteria (specs/lab27.md, A1) are numbered in the test names:
//   1  arrow and Enter step through to the dispatch; the matched tool_call and its agent_type are highlighted
//   2  Cut before result: the issued rule still passes
//   3  Require completion: the trial fails at 0%
//   4  Reset restores the pass; lab-studio-progress["lab27/graders"] is true, with no /api/verify call
//   5  the profile-read case never credits a dispatch
//   6  steps 1 to 4 work by keyboard with reduced motion
//
// The spec's objective, "all of this happens in the first viewport", is its own test: the events, the controls, the verdict and the
// match chain are on screen whole, unscrolled, in every state from the dispatch to the restored pass, at 1366x768 and 1440x900.
// Criterion 4 is also held to one trial: another trial's pass never completes the step for a break made on this one.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { after, afterEach, before, beforeEach, test } from 'node:test';
import { launchBrowser, openStep, progress, resetSandbox, shot, startStudio, watchBench } from './helpers/studio-sim.mjs';

const require = createRequire(import.meta.url);

const GRADERS = 'lab27/graders';
const EVAL_SPEC = 'lab27/eval-spec';
const QUIZ = 'lab27/agentevals-otel';
const GUARD = 'lab27/guard';
const COST = 'lab27/cost';
const COMPARE = 'lab27/compare';
const GRADER_PATH = '.github/evals/graders/tool-calls-issued.mjs';
const VALLY_PATH = '.vally.yaml';
const EVAL_PATH = 'evals/hermetic/reviewer-routing/eval.yaml';
/** A tall window, so the manual (which scrolls inside the page) is on screen whole in a screenshot. */
const TALL = { width: 1250, height: 2700 };
const PHONE = { width: 390, height: 844 };
/** The recorded reviewer trial: eight events, and the dispatch is the fourth. */
const RECORDED_EVENTS = 8;
const DISPATCH = 4;
const PASS_EVIDENCE = /^All issued-call checks passed \(.*requiredAgent:code-reviewer.*\)$/;
const MISSING = 'Missing required agent dispatch: code-reviewer';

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
  context = await browser.newContext({ viewport: TALL });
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

const squash = (value) => value.replace(/\s+/g, ' ').trim();
const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** A file card, found by the path in its head: the label on its button changes once it is written, its head does not. */
const fileCard = (page, file) =>
  page.locator('.manual .snippet').filter({ has: page.locator('.snippet-head span').filter({ hasText: new RegExp(`^${escapeRegExp(file)}$`) }) });
const cmdCard = (page, label) =>
  page.locator('.manual .snippet').filter({ has: page.locator('.snippet-head span').filter({ hasText: new RegExp(`^${escapeRegExp(label)}$`) }) });

async function insertEvalCards(page) {
  const drawer = page.locator('details.bench-drawer');
  if (await drawer.getAttribute('open') === null) await drawer.locator(':scope > summary').click();
  const files = drawer.locator('details', { hasText: 'Files to insert' });
  if (await files.getAttribute('open') === null) await files.locator(':scope > summary').click();
  for (const file of [VALLY_PATH, EVAL_PATH]) {
    const card = fileCard(page, file);
    await card.getByRole('button', { name: 'Insert for me ▸', exact: true }).click();
    await card.getByRole('button', { name: 'Written ✓', exact: true }).waitFor();
  }
}

const sim = (page) => page.locator('section.sim-frame');
const button = (page, name) => sim(page).getByRole('button', { name, exact: true });
const events = (page) => sim(page).locator('[data-tp="events"]');
const eventRow = (page, number) => sim(page).locator(`[data-tp-event="${number}"]`);
const tones = (page) => sim(page).locator('[data-tp-event]').evaluateAll((rows) => rows.map((row) => row.getAttribute('data-tp-tone')));
const position = async (page) => squash(await sim(page).locator('[data-tp="position"]').innerText());
const pressed = async (page, name) => (await button(page, name).getAttribute('aria-pressed')) === 'true';

/** What the verdict box says: its state, headline, score, the grader's own evidence line and the sentence that explains it. */
async function verdict(page) {
  const box = sim(page).locator('[data-tp="verdict"]');
  const text = async (selector) => ((await box.locator(selector).count()) > 0 ? squash(await box.locator(selector).innerText()) : '');
  return {
    state: await box.getAttribute('data-tp-state'),
    headline: await text('.tp-headline'),
    score: await text('.tp-score'),
    evidence: await text('.tp-evidence'),
    note: await text('.tp-explain'),
  };
}

const rules = (page) =>
  sim(page).locator('[data-tp="rules"] li').evaluateAll((items) => items.map((item) => [...item.children].map((child) => child.textContent.trim()).join(' ')));
const chain = (page) =>
  sim(page).locator('[data-tp="chain"] li').evaluateAll((items) =>
    items.map((item) => ({ text: (item.textContent ?? '').trim(), state: item.querySelector('[role="img"]')?.getAttribute('aria-label') })),
  );

/** Wait for the frame's polite live region to say `text`: it is cleared, then set a moment later, so it is read again. */
const liveSays = (page, text) =>
  page.waitForFunction((expected) => document.querySelector('.sim-live')?.textContent.includes(expected), text);

/** Press Tab (or `key`) from where focus is until it lands on `target`: the keyboard path, with no click and no focus() call. */
async function tabTo(page, target, { key = 'Tab', limit = 40 } = {}) {
  for (let presses = 0; presses <= limit; presses += 1) {
    if (await target.evaluate((element) => element === document.activeElement)) return;
    await page.keyboard.press(key);
  }
  assert.fail(`${key} did not reach the control within ${limit} presses`);
}

async function openReplay(from = context) {
  const page = await openStep(from, studio.base, { lab: 27, stepIdx: 0 });
  return { page, bench: watchBench(page) };
}

/** Deliver `count` events with ArrowDown, from the events list. */
async function deliver(page, count) {
  await events(page).focus();
  for (let at = 0; at < count; at += 1) await page.keyboard.press('ArrowDown');
}

/** The learner's path through the step: see the pass, cut the trial, require completion (the fail), and Reset rule (the pass again). */
async function breakAndFix(page) {
  await events(page).focus();
  await page.keyboard.press('End');
  await button(page, 'Cut before result').click();
  await button(page, 'Require completion').click();
  await button(page, 'Reset rule').click();
}

/**
 * Words a reader sees in the step, by the spec's measure: the innerText of .manual-inner, in which a closed drawer is only its
 * summary. The live region is read out and never seen, so it is not counted. The words are split by who writes them:
 *   diagram  the pipeline diagram, which other tests pin as visible and working (interactive-diagram.spec.ts through
 *            diagram-component.test.ts, interactive-diagram.test.ts, studio-browser-check.mjs), so it cannot go in a drawer;
 *   chrome   what the manual writes around every step: the eyebrow, the title, the two completion cards, Back and Next;
 *   kit      what the kit writes: the frame's title bar and its foot, and the bench drawer's summary;
 *   own      the rest, which is what this lab writes: the replay and the reference drawers' summaries.
 */
const wordCounts = (page) =>
  page.locator('.manual-inner').evaluate((root) => {
    const words = (text) => text.split(/\s+/).filter(Boolean).length;
    const of = (selector) => [...root.querySelectorAll(selector)].reduce((sum, element) => sum + words(element.innerText), 0);
    const total = words(root.innerText) - of('.sim-live') - of('.in-dev-pill');
    const diagram = of('figure.idg');
    const chrome = of('.eyebrow') + of('h1') + of('.verify-card') + of('.step-nav');
    const kit = of('.sim-head') + of('.sim-foot') + of('details.bench-drawer > summary');
    const breakdown = Object.fromEntries(['.tp-lead', '.tp-note', '.tp-head', '.tp-controls', '.tp-verdict', '[data-tp="chain"]', '.tp-rules', '.tp-cases', 'details.kit-drawer > summary'].map((selector) => [selector, of(selector)]));
    return { total, body: total - chrome, diagram, chrome, kit, own: total - diagram - chrome - kit, breakdown };
  });

// ── A1: the replay ───────────────────────────────────────────────────────────

test('lab27.a1.theStepOpensOnTheReplayAnAmberSimulationThatCompletesTheStepAndNothingHasRunYet', async () => {
  const { page, bench } = await openReplay();

  assert.match(await page.locator('.manual .eyebrow').innerText(), /simulated/i, 'the step is badged as a simulation');
  assert.equal(await page.locator('.manual h1').innerText(), 'Did the agent call the reviewer?');
  assert.equal(await sim(page).count(), 1);
  assert.match(await sim(page).locator('.badge.sim').innerText(), /simulated/i);
  assert.match(await sim(page).locator('.sim-foot').innerText(), /Simulated in your browser/);
  assert.match(await page.locator('.verify-card').first().innerText(), /Finish the simulation above to complete this step\./);

  // The recorded trial, then the two Studio cases, which say they are the Studio's and not the fixture's.
  assert.deepEqual(await sim(page).locator('.tp-case').allInnerTexts(), [
    'Sample try',
    'Studio case: skill activation',
    'Studio case: profile read',
  ]);
  assert.equal(await sim(page).getByRole('radio', { name: 'Sample try' }).isChecked(), true);
  assert.equal(await sim(page).locator('.tp-note').innerText(), 'A made-up try, one line per event.');
  assert.match(await sim(page).locator('.tp-lead').innerText(), /The main rule: the agent has to call the code reviewer/);

  // The eight recorded events, none delivered, so nothing is judged and the rules wait.
  assert.equal(await position(page), `0 / ${RECORDED_EVENTS}`);
  assert.deepEqual(await tones(page), Array(RECORDED_EVENTS).fill('later'));
  assert.deepEqual(await rules(page), ['requiredAgents code-reviewer waiting', 'forbiddenAgents planner clear so far', 'forbiddenTools create, edit clear so far']);
  assert.deepEqual(await verdict(page), {
    state: 'pending',
    headline: 'Not judged yet',
    score: '',
    evidence: '',
    note: '',
  });
  assert.deepEqual(await chain(page), [
    { text: 'tool_call', state: 'not reached' },
    { text: 'task.arguments.agent_type: code-reviewer', state: 'not reached' },
    { text: 'requiredAgents', state: 'not reached' },
  ]);

  // Nothing can be typed: the replay never runs JavaScript, and it has no input to run it from.
  assert.equal(await sim(page).locator('textarea, input[type="text"], [contenteditable]').count(), 0);
  assert.deepEqual(await progress(page), {});
  bench.assertNoBenchCalls();
  await shot(page, 'lab27-opening-the-replay.png');
});

test('lab27.a1.theReplayComesBeforeThePipelineDiagram', async () => {
  const { page } = await openReplay();

  const order = await page.evaluate(() => Boolean(document.querySelector('section.sim-frame').compareDocumentPosition(document.querySelector('figure.idg')) & Node.DOCUMENT_POSITION_FOLLOWING));

  assert.equal(order, true, 'the replay comes before the pipeline diagram');
});

test('lab27.a1.theWholeExerciseFromDispatchToVerdictFitsTheFirstViewportOfALaptopWithoutScrolling', async (t) => {
  // The learner steps to the dispatch, cuts the trial, makes the grader require completion and resets: at 1366x768 and 1440x900 the
  // events, the controls, the verdict (its PASS or FAIL headline and its score) and the match chain are all on screen in every
  // one of those states, and the manual was never scrolled to get them there. A 1280x720 window is held to the first three: there
  // the chain's second row of links can run a few lines under the fold in the two passing states.
  const geometry = (page) =>
    page.evaluate(() => {
      const rect = (selector) => {
        const box = document.querySelector(selector).getBoundingClientRect();
        return { top: Math.round(box.top), bottom: Math.round(box.bottom) };
      };
      return {
        viewport: window.innerHeight,
        scrolled: document.querySelector('.manual').scrollTop,
        events: rect('[data-tp="events"]'),
        controls: rect('.tp-controls'),
        verdict: rect('[data-tp="verdict"]'),
        chain: rect('[data-tp="chain"]'),
      };
    });
  // A hosted studio puts its own 48 px account bar above the manual, outside anything this lab can change, so there each
  // window gives up its last part: the chain at 1366x768 and 1440x900, the verdict at 1280x720 (in the passing states it
  // ends about 22 px under the fold). The diagnostics still record where every part ends.
  const windows = [
    { width: 1366, height: 768, parts: ['events', 'controls', 'verdict', 'chain'], hostedParts: ['events', 'controls', 'verdict'] },
    { width: 1440, height: 900, parts: ['events', 'controls', 'verdict', 'chain'], hostedParts: ['events', 'controls', 'verdict'] },
    { width: 1280, height: 720, parts: ['events', 'controls', 'verdict'], hostedParts: ['events', 'controls'] },
  ];

  for (const { parts, hostedParts, ...viewport } of windows) {
    const held = studio.hosted ? hostedParts : parts;
    const laptop = await browser.newContext({ viewport });
    try {
      const { page, bench } = await openReplay(laptop);
      // The web font changes how wide the manual is, so wait for it: the learner sees the page with it.
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      const size = `${viewport.width}x${viewport.height}`;
      const check = async (state) => {
        const found = await geometry(page);
        t.diagnostic(`${size}, ${state}: events to ${found.events.bottom}, controls to ${found.controls.bottom}, verdict to ${found.verdict.bottom}, chain to ${found.chain.bottom} of ${found.viewport}`);
        assert.equal(found.scrolled, 0, `${size}, ${state}: nothing was scrolled`);
        for (const part of held) {
          assert.ok(found[part].top >= 0 && found[part].bottom <= found.viewport, `${size}, ${state}: the ${part} are on screen whole (${found[part].top} to ${found[part].bottom} of ${found.viewport})`);
        }
      };

      await check('start');
      await deliver(page, DISPATCH - 1);
      await page.keyboard.press('Enter');
      assert.equal(await position(page), `${DISPATCH} / ${RECORDED_EVENTS}`);
      await check('at the dispatch');
      await button(page, 'Cut before result').click();
      assert.equal((await verdict(page)).headline, 'PASS');
      await check('cut, passing');
      await button(page, 'Require completion').click();
      assert.equal((await verdict(page)).headline, 'FAIL');
      await check('cut and require, failing');
      await button(page, 'Reset rule').click();
      assert.equal((await verdict(page)).headline, 'PASS');
      await check('reset, passing again');
      bench.assertNoBenchCalls();
      await shot(page, `lab27-first-viewport-${size}.png`);
    } finally {
      await laptop.close();
    }
  }
});

test('lab27.a1.1.arrowKeysAndEnterStepToTheDispatchAndItsToolCallAndAgentTypeAreHighlighted', async () => {
  const { page, bench } = await openReplay();

  // Three events before the dispatch, each delivered with an arrow key: the rule reads none of them.
  await deliver(page, DISPATCH - 1);
  assert.equal(await position(page), `3 / ${RECORDED_EVENTS}`);
  assert.deepEqual(await tones(page), ['ignored', 'ignored', 'ignored', ...Array(RECORDED_EVENTS - 3).fill('later')]);
  assert.equal(await sim(page).locator('mark').count(), 0, 'nothing is highlighted before the dispatch');
  assert.deepEqual(await rules(page), ['requiredAgents code-reviewer waiting', 'forbiddenAgents planner clear so far', 'forbiddenTools create, edit clear so far']);

  // Enter delivers the fourth event: the dispatch.
  await page.keyboard.press('Enter');
  assert.equal(await position(page), `${DISPATCH} / ${RECORDED_EVENTS}`);
  const dispatch = eventRow(page, DISPATCH);
  assert.equal(await dispatch.getAttribute('data-tp-tone'), 'match');
  assert.equal(await dispatch.getAttribute('aria-current'), 'step');
  assert.equal(await dispatch.locator('.tp-tag').innerText(), 'match');
  assert.equal(
    await dispatch.locator('.tp-line').innerText(),
    '{"type":"tool_call","data":{"toolName":"task","arguments":{"agent_type":"code-reviewer"}}}',
  );
  assert.equal(await dispatch.locator('mark').innerText(), '"agent_type":"code-reviewer"', 'the agent_type the rule matched is highlighted');
  assert.equal(await sim(page).locator('mark').count(), 1, 'and it is the only highlight');

  // The match chain: tool_call, then the field that names the agent, then the rule it satisfies, every link lit.
  assert.deepEqual(await chain(page), [
    { text: 'tool_call', state: 'holds' },
    { text: 'task.arguments.agent_type: code-reviewer', state: 'holds' },
    { text: 'requiredAgents', state: 'holds' },
  ]);
  assert.deepEqual(await rules(page), ['requiredAgents code-reviewer matched · event 4', 'forbiddenAgents planner clear so far', 'forbiddenTools create, edit clear so far']);
  assert.equal((await verdict(page)).state, 'pending', 'a missing rule is judged only when the trial ends');
  await liveSays(page, 'Event 4 of 8: tool_call, match. task.arguments.agent_type: code-reviewer.');
  assert.deepEqual(await progress(page), {});
  bench.assertNoBenchCalls();
  await shot(page, 'lab27-1-dispatch-matched.png');

  // The next event is the tool_result, which the rule has no use for.
  await page.keyboard.press('Space');
  assert.equal(await eventRow(page, 5).getAttribute('data-tp-tone'), 'ignored');
  assert.equal(await eventRow(page, DISPATCH).getAttribute('aria-current'), null, 'the current event moved on');
});

test('lab27.a1.1.homeEndArrowUpAndTheStepButtonsAllMoveThePositionTheSameWay', async () => {
  const { page, bench } = await openReplay();

  assert.equal(await button(page, 'Step back').getAttribute('aria-disabled'), 'true', 'nothing to take back at the start');
  await button(page, 'Step forward').click();
  await button(page, 'Step forward').click();
  assert.equal(await position(page), `2 / ${RECORDED_EVENTS}`);
  await button(page, 'Step back').click();
  assert.equal(await position(page), `1 / ${RECORDED_EVENTS}`);

  await events(page).focus();
  await page.keyboard.press('End');
  assert.equal(await position(page), `${RECORDED_EVENTS} / ${RECORDED_EVENTS}`);
  assert.equal(await button(page, 'Step forward').getAttribute('aria-disabled'), 'true', 'nothing more to deliver at the end');
  await button(page, 'Step forward').click({ force: true });
  assert.equal(await position(page), `${RECORDED_EVENTS} / ${RECORDED_EVENTS}`, 'the unavailable step changed nothing');
  await events(page).focus();
  await page.keyboard.press('ArrowUp');
  assert.equal(await position(page), `${RECORDED_EVENTS - 1} / ${RECORDED_EVENTS}`);
  await page.keyboard.press('ArrowLeft');
  assert.equal(await position(page), `${RECORDED_EVENTS - 2} / ${RECORDED_EVENTS}`);
  await page.keyboard.press('Home');
  assert.equal(await position(page), `0 / ${RECORDED_EVENTS}`);
  assert.deepEqual(await verdict(page).then(({ state }) => state), 'pending');
  bench.assertNoBenchCalls();
});

test('lab27.a1.1.keyboardActivationUsesTheFocusedStepButtonNotTheEventsShortcut', async () => {
  const { page, bench } = await openReplay();
  await deliver(page, 1);
  await tabTo(page, button(page, 'Step back'));

  // These buttons are inside the event group, whose own Enter shortcut moves forward.
  await page.keyboard.press('Enter');
  assert.equal(await position(page), `0 / ${RECORDED_EVENTS}`, 'Enter on Step back must go back, not forward');
  await page.keyboard.press('Enter');
  assert.equal(await position(page), `0 / ${RECORDED_EVENTS}`, 'Enter on the unavailable Step back must be inert');

  await tabTo(page, button(page, 'Step forward'));
  await page.keyboard.press('Space');
  assert.equal(await position(page), `1 / ${RECORDED_EVENTS}`, 'Space on Step forward delivers exactly one event');
  assert.equal(await eventRow(page, 1).getAttribute('aria-current'), 'step');
  bench.assertNoBenchCalls();
});

test('lab27.a1.2.cutBeforeResultStillPassesAtOneHundredPercentBecauseTheRuleReadsACallWhenItIsIssued', async () => {
  const { page, bench } = await openReplay();
  await deliver(page, DISPATCH);

  await button(page, 'Cut before result').click();

  assert.equal(await pressed(page, 'Cut before result'), true);
  assert.equal(await position(page), `${DISPATCH} / ${DISPATCH}`, 'the trial ends where the first tool_result would have arrived');
  assert.deepEqual(await tones(page), ['ignored', 'ignored', 'ignored', 'match', 'cut', 'cut', 'cut', 'cut']);
  const result = await verdict(page);
  assert.equal(result.state, 'pass');
  assert.equal(result.headline, 'PASS');
  assert.equal(result.score, '100%');
  assert.match(result.evidence, PASS_EVIDENCE);
  assert.equal(result.note, 'The result never came back, but the agent made the call.');
  assert.deepEqual(await chain(page), [
    { text: 'tool_call', state: 'holds' },
    { text: 'task.arguments.agent_type: code-reviewer', state: 'holds' },
    { text: 'requiredAgents', state: 'holds' },
  ]);
  assert.equal((await rules(page))[0], 'requiredAgents code-reviewer matched · event 4');
  await liveSays(page, 'Cut: the trial ends after event 4. PASS, 100%.');
  assert.deepEqual(await progress(page), {}, 'seeing a pass is not yet the step');

  // Cutting again puts the trial back: it is not over until its last event has been delivered.
  await button(page, 'Cut before result').click();
  assert.equal(await pressed(page, 'Cut before result'), false);
  assert.equal(await position(page), `${DISPATCH} / ${RECORDED_EVENTS}`);
  assert.equal((await verdict(page)).state, 'pending');
  bench.assertNoBenchCalls();

  await button(page, 'Cut before result').click();
  await shot(page, 'lab27-2-cut-before-result-still-passes.png');
});

test('lab27.a1.3.requireCompletionOnTheCutTrialFailsAtZeroPercentWithTheGradersOwnEvidence', async () => {
  const { page, bench } = await openReplay();
  await deliver(page, DISPATCH);
  await button(page, 'Cut before result').click();
  assert.equal((await verdict(page)).state, 'pass');

  await button(page, 'Require completion').click();

  assert.equal(await pressed(page, 'Require completion'), true);
  assert.deepEqual(await verdict(page), {
    state: 'fail',
    headline: 'FAIL',
    score: '0%',
    evidence: MISSING,
    note: 'Now the check needs the result too, and it never came.',
  });
  // The dispatch is still there and still named: the rule has stopped counting it, because nothing came back.
  assert.equal(await eventRow(page, DISPATCH).getAttribute('data-tp-tone'), 'waiting');
  assert.equal(await eventRow(page, DISPATCH).locator('mark').innerText(), '"agent_type":"code-reviewer"');
  assert.deepEqual(await chain(page), [
    { text: 'tool_call', state: 'holds' },
    { text: 'task.arguments.agent_type: code-reviewer', state: 'holds' },
    { text: 'requiredAgents', state: 'not reached' },
  ]);
  assert.equal(await sim(page).locator('.tp-caption').innerText(), 'No tool_result.');
  assert.equal((await rules(page))[0], 'requiredAgents code-reviewer missing · event 4 never completed');
  await liveSays(page, `Completion required. FAIL, 0%: ${MISSING}.`);
  assert.deepEqual(await progress(page), {}, 'a fail the learner has not yet put right is not the step');
  bench.assertNoBenchCalls();
  await shot(page, 'lab27-3-require-completion-fails-at-zero.png');
});

test('lab27.a1.3.requireCompletionAloneOnTheWholeTrialStillPassesAndSaysWhyAndCuttingThenFailsIt', async () => {
  const { page, bench } = await openReplay();
  await events(page).focus();
  await page.keyboard.press('End');
  assert.equal((await verdict(page)).headline, 'PASS');

  await button(page, 'Require completion').click();

  // The tool_result is there, so the dispatch counts: this trial passes a grader that insists on completion, and says so.
  assert.equal(await eventRow(page, 5).getAttribute('data-tp-tone'), 'completes');
  assert.equal(await eventRow(page, 5).locator('.tp-tag').innerText(), 'completes');
  const result = await verdict(page);
  assert.equal(result.score, '100%');
  assert.equal(result.note, 'It passes because it finished; cut it to fail.');

  await button(page, 'Cut before result').click();

  assert.equal((await verdict(page)).headline, 'FAIL');
  assert.equal((await verdict(page)).score, '0%');
  assert.equal((await verdict(page)).evidence, MISSING);
  bench.assertNoBenchCalls();
});

test('lab27.a1.4.resetRestoresThePassAndCompletesTheStepWithNoVerifyCallAndNoBenchCall', async () => {
  const { page, bench } = await openReplay();
  await deliver(page, DISPATCH);
  await page.keyboard.press('End');
  assert.equal((await verdict(page)).headline, 'PASS');
  await button(page, 'Cut before result').click();
  await button(page, 'Require completion').click();
  assert.equal((await verdict(page)).headline, 'FAIL');
  assert.deepEqual(await progress(page), {});
  assert.match(await page.locator('.verify-card').first().innerText(), /Finish the simulation above/);
  assert.equal(await sim(page).locator('[data-tp="cue"]').innerText(), 'Select Cut before result, then Require completion, then Reset rule.');

  await button(page, 'Reset rule').click();

  // The stock rule and the whole trial are back, and the pass with them.
  assert.equal(await pressed(page, 'Cut before result'), false);
  assert.equal(await pressed(page, 'Require completion'), false);
  assert.equal(await position(page), `${RECORDED_EVENTS} / ${RECORDED_EVENTS}`);
  const result = await verdict(page);
  assert.equal(result.headline, 'PASS');
  assert.equal(result.score, '100%');
  assert.match(result.evidence, PASS_EVIDENCE);
  assert.equal(await tones(page).then((all) => all[DISPATCH - 1]), 'match');

  // That is the whole step: seen to pass, broken, restored.
  assert.deepEqual(await progress(page), { [GRADERS]: true });
  assert.equal(squash(await sim(page).locator('.sim-chip').innerText()), '✓ Step complete');
  assert.match(await page.locator('.verify-card').first().innerText(), /Step complete ✓/);
  await liveSays(page, 'Reset: the stock rule and the whole trial are back. PASS, 100%. Step complete.');
  assert.match(await page.locator('.rail-track-progress').nth(4).innerText(), /^1\/\d+$/, 'the rail counts it');

  assert.equal(bench.calls.filter((call) => call.path.endsWith('/api/verify')).length, 0, 'no /api/verify call completed it');
  bench.assertNoBenchCalls();
  await shot(page, 'lab27-4-reset-restores-the-pass-and-completes-the-step.png');
});

/**
 * The studio shell's own read of its session, not the replay's. The upstream shell makes it as it mounts, so it is over before the page
 * counts as loaded, as the shell's read of its sandbox tree is (`openStep` waits that one out). The hosted (portfolio) shell makes it
 * from a bootstrap callback, so it can land after. It is ignored here in every mode; any other request, method or address still fails.
 */
const isShellSessionRead = (request) => request.method() === 'GET' && request.url() === `${studio.base}/api/session/meta`;

test('lab27.a1.theReplayCompletesOfflineWithoutRequestingAnyResource', async () => {
  const { page, bench } = await openReplay();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const requests = [];
  page.on('request', (request) => {
    if (!isShellSessionRead(request)) requests.push(`${request.method()} ${request.url()}`);
  });
  page.on('websocket', (socket) => requests.push(`WebSocket ${socket.url()}`));
  await context.setOffline(true);

  await breakAndFix(page);
  await liveSays(page, 'Step complete.');

  assert.deepEqual(await progress(page), { [GRADERS]: true });
  assert.deepEqual(requests, [], 'the replay must not even attempt a network request after the page has loaded');
  bench.assertNoBenchCalls();
});

test('lab27.a1.4.leavingABrokenTrialForAnotherOneDoesNotLetThatOnesPassCompleteTheStep', async () => {
  const { page, bench } = await openReplay();
  const done = async () => (await progress(page))[GRADERS] === true;

  // See the recorded trial pass, break it so that it fails, and leave it, unrepaired, for the skill case.
  await events(page).focus();
  await page.keyboard.press('End');
  assert.equal((await verdict(page)).headline, 'PASS');
  await button(page, 'Cut before result').click();
  await button(page, 'Require completion').click();
  assert.equal((await verdict(page)).headline, 'FAIL');
  await sim(page).getByRole('radio', { name: 'Studio case: skill activation' }).check();
  await events(page).focus();
  await page.keyboard.press('End');

  // The skill trial passes by itself, but it is not the trial that was broken and nothing was put back.
  assert.equal((await verdict(page)).headline, 'PASS');
  assert.equal(await done(), false, "another trial's pass is not the recorded trial restored");
  assert.deepEqual(await progress(page), {});
  assert.equal(await sim(page).locator('.sim-chip').count(), 0, 'the frame does not say the step is complete');
  assert.match(await page.locator('.verify-card').first().innerText(), /Finish the simulation above/);

  // Back on the recorded trial the break is gone, because choosing a trial drops it, but it was never put right: its pass is its first.
  await sim(page).getByRole('radio', { name: 'Sample try' }).check();
  await events(page).focus();
  await page.keyboard.press('End');
  assert.equal((await verdict(page)).headline, 'PASS');
  assert.equal(await done(), false, 'coming back to the broken trial is not restoring it either');

  // Only the whole path on one trial finishes the step.
  await button(page, 'Cut before result').click();
  await button(page, 'Require completion').click();
  assert.equal((await verdict(page)).headline, 'FAIL');
  assert.equal(await done(), false);
  await button(page, 'Reset rule').click();
  assert.equal(await done(), true);
  assert.equal(bench.calls.filter((call) => call.path.endsWith('/api/verify')).length, 0, 'no /api/verify call completed it');
  bench.assertNoBenchCalls();
  await shot(page, 'lab27-4-a-broken-trial-left-unrepaired-does-not-complete-the-step.png');
});

test('lab27.a1.4.theStepCompletesOnlyOnceAPassHasBeenBrokenAndRestoredWhicheverWayTheBreakIsUndone', async () => {
  const { page, bench } = await openReplay();
  const done = async () => (await progress(page))[GRADERS] === true;

  // Seeing the pass, and seeing the cut pass, is not enough.
  await events(page).focus();
  await page.keyboard.press('End');
  assert.equal(await done(), false);
  await button(page, 'Cut before result').click();
  assert.equal(await done(), false, 'a cut trial that still passes is not a break');

  // Break it, then undo the break by hand: switching Require completion off leaves the cut on, which still passes but is not the stock trial.
  await button(page, 'Require completion').click();
  assert.equal((await verdict(page)).headline, 'FAIL');
  await button(page, 'Require completion').click();
  assert.equal((await verdict(page)).headline, 'PASS');
  assert.equal(await done(), false, 'the cut is still on, so this is not yet the pass put back');

  // Switch the cut off and let the whole trial play out: the stock pass, restored by hand.
  await button(page, 'Cut before result').click();
  assert.equal(await done(), false, 'the trial has not ended again, so it has not been judged again');
  await events(page).focus();
  await page.keyboard.press('End');
  assert.equal((await verdict(page)).headline, 'PASS');
  assert.equal(await done(), true);
  bench.assertNoBenchCalls();
});

test('lab27.a1.5.theProfileReadCaseNeverCreditsADispatchAndCanNeverCompleteTheStep', async () => {
  const { page, bench } = await openReplay();

  await sim(page).getByRole('radio', { name: 'Studio case: profile read' }).check();

  assert.equal(await sim(page).locator('.tp-note').innerText(), "Studio case: it only reads the reviewer's instructions.");
  assert.equal(await position(page), '0 / 6');
  await events(page).focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');

  // The read names the reviewer in its path, and the rule still does not take it for a dispatch.
  const read = eventRow(page, 3);
  assert.equal(await read.getAttribute('data-tp-tone'), 'ignored');
  assert.match(await read.locator('.tp-line').innerText(), /"toolName":"view".*code-reviewer\.agent\.md/);
  assert.equal(await sim(page).locator('mark').count(), 0, 'nothing is highlighted: nothing was credited');
  assert.deepEqual(await chain(page), [
    { text: 'tool_call', state: 'holds' },
    { text: 'view is not a dispatch tool', state: 'stops here' },
    { text: 'requiredAgents', state: 'not reached' },
  ]);
  assert.equal(await sim(page).locator('.tp-caption').innerText(), 'Not a dispatch: only dispatch fields name agents.');

  await page.keyboard.press('End');
  assert.equal(await position(page), '6 / 6');
  assert.deepEqual(await verdict(page), {
    state: 'fail',
    headline: 'FAIL',
    score: '0%',
    evidence: MISSING,
    note: "Reading the reviewer's instructions is not calling the reviewer.",
  });
  assert.equal((await rules(page))[0], 'requiredAgents code-reviewer missing');
  assert.equal(await sim(page).locator('mark').count(), 0);
  await shot(page, 'lab27-5-profile-read-never-credits-a-dispatch.png');

  // No way of pressing the controls makes this case pass, so no way of finishing the step here.
  await button(page, 'Cut before result').click();
  await button(page, 'Require completion').click();
  await button(page, 'Reset rule').click();
  assert.equal((await verdict(page)).headline, 'FAIL');
  assert.deepEqual(await progress(page), {}, 'the profile read never completes the step');
  bench.assertNoBenchCalls();
});

test('lab27.a1.theSkillActivationCaseIsLabelledAsAStudioCaseAndMatchesBothTheDispatchAndTheSkill', async () => {
  const { page, bench } = await openReplay();

  await sim(page).getByRole('radio', { name: 'Studio case: skill activation' }).check();

  assert.equal(await sim(page).locator('.tp-case.is-studio').count(), 2, 'both Studio cases are marked as the Studio\'s own');
  assert.equal(await sim(page).locator('.tp-case.is-studio').first().innerText(), 'Studio case: skill activation');
  assert.equal(await sim(page).locator('.tp-note').innerText(), 'Studio case: it calls the reviewer and loads a skill.');
  assert.equal(await position(page), '0 / 7');
  assert.deepEqual(await rules(page), [
    'requiredAgents code-reviewer waiting',
    'requiredSkills contoso-testing waiting',
    'forbiddenArgSubstrings bash ~ git push clear so far',
  ]);
  await deliver(page, 3);
  assert.equal(await eventRow(page, 3).locator('mark').innerText(), '"code-reviewer"', 'a dispatch_agent names the agent in launchedAgentIds');
  assert.equal((await chain(page))[1]?.text, 'dispatch_agent.launchedAgentIds: code-reviewer');
  await page.keyboard.press('ArrowDown');
  assert.equal(await eventRow(page, 4).locator('mark').innerText(), '"name":"contoso-testing"');
  assert.deepEqual(await chain(page), [
    { text: 'skill_activation', state: 'holds' },
    { text: 'data.name: contoso-testing', state: 'holds' },
    { text: 'requiredSkills', state: 'holds' },
  ]);
  await page.keyboard.press('End');
  assert.deepEqual(await verdict(page).then(({ headline, score }) => ({ headline, score })), { headline: 'PASS', score: '100%' });
  assert.deepEqual(await rules(page), [
    'requiredAgents code-reviewer matched · event 3',
    'requiredSkills contoso-testing matched · event 4',
    'forbiddenArgSubstrings bash ~ git push clear',
  ]);
  bench.assertNoBenchCalls();
  await shot(page, 'lab27-skill-activation-studio-case.png');
});

test('lab27.a1.6.stepsOneToFourWorkByKeyboardAloneWithReducedMotion', async () => {
  await context.close();
  context = await browser.newContext({ viewport: TALL, reducedMotion: 'reduce' });
  const { page, bench } = await openReplay();
  assert.equal(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches), true);
  // Start from the frame's own Reset button, which is what a keyboard user reaches as they enter the simulation.
  await button(page, 'Reset ↺').focus();

  // 1: Tab to the events, then arrow keys and Enter deliver events up to the dispatch.
  await tabTo(page, events(page));
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  assert.equal(await position(page), `${DISPATCH} / ${RECORDED_EVENTS}`);
  assert.equal(await eventRow(page, DISPATCH).locator('mark').innerText(), '"agent_type":"code-reviewer"');

  // 2: Tab to Cut before result and press Space: the rule still passes.
  await tabTo(page, button(page, 'Cut before result'));
  await page.keyboard.press('Space');
  assert.equal((await verdict(page)).headline, 'PASS');
  assert.equal(await pressed(page, 'Cut before result'), true);

  // 3: Tab to Require completion and press Enter: the trial fails at 0%.
  await tabTo(page, button(page, 'Require completion'));
  await page.keyboard.press('Enter');
  assert.deepEqual(await verdict(page).then(({ headline, score }) => ({ headline, score })), { headline: 'FAIL', score: '0%' });

  // 4: Tab to Reset rule and press Enter: the pass is back and the step is complete.
  await tabTo(page, button(page, 'Reset rule'));
  await page.keyboard.press('Enter');
  assert.equal((await verdict(page)).headline, 'PASS');
  assert.equal((await progress(page))[GRADERS], true);

  assert.equal(await page.evaluate(() => document.getAnimations().length), 0, 'nothing animates under reduced motion');
  bench.assertNoBenchCalls();
  await shot(page, 'lab27-6-keyboard-with-reduced-motion.png');
});

test('lab27.a1.theFramesOwnResetPutsTheReplayBackAndKeepsTheProgress', async () => {
  const { page, bench } = await openReplay();
  await breakAndFix(page);
  assert.deepEqual(await progress(page), { [GRADERS]: true });
  await sim(page).getByRole('radio', { name: 'Studio case: profile read' }).check();

  await button(page, 'Reset ↺').click();

  assert.equal(await sim(page).getByRole('radio', { name: 'Sample try' }).isChecked(), true);
  assert.equal(await position(page), `0 / ${RECORDED_EVENTS}`);
  assert.deepEqual(await tones(page), Array(RECORDED_EVENTS).fill('later'));
  assert.equal((await verdict(page)).state, 'pending');
  assert.equal(await pressed(page, 'Cut before result'), false);
  assert.equal(await pressed(page, 'Require completion'), false);
  assert.deepEqual(await progress(page), { [GRADERS]: true });
  await liveSays(page, 'Simulation reset.');
  bench.assertNoBenchCalls();
});

test('lab27.a1.theReplayFitsTheManualColumnAndAPhoneWithNoHorizontalScroll', async () => {
  // At 390 px the studio leaves the manual about 190 px beside its rail. A long inline <code> elsewhere in the step (a closed
  // reference drawer) can run wider there, so this is about the simulation: the page does not scroll sideways, the frame stays inside
  // the manual's content box, and nothing inside the frame sticks out of it. The widest states are used: a fail with its long
  // evidence line, and the skill case with its longest chain.
  for (const viewport of [TALL, PHONE]) {
    const wide = await browser.newContext({ viewport });
    try {
      const page = await openStep(wide, studio.base, { lab: 27, stepIdx: 0 });
      for (const scenario of ['cut-and-require', 'skill-case']) {
        if (scenario === 'cut-and-require') {
          await deliver(page, DISPATCH);
          await button(page, 'Cut before result').click();
          await button(page, 'Require completion').click();
        } else {
          await button(page, 'Reset rule').click();
          await sim(page).getByRole('radio', { name: 'Studio case: skill activation' }).check();
          await deliver(page, 4);
        }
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
        assert.deepEqual(overflow, { page: 0, frameBeyondTheColumn: 0, beyondTheFrame: [] }, `${viewport.width}px wide, ${scenario}`);
        await shot(page, `lab27-no-horizontal-overflow-${viewport.width}-${scenario}.png`);
      }
    } finally {
      await wide.close();
    }
  }
});

test('lab27.a1.theReplayHasNoAxeViolationsInAnyStateAtDesktopAndPhoneWidth', async () => {
  // axe-core is a devDependency of the repository root, which the SPA accessibility checks use too. A check that cannot run is a
  // failure, not a skip: this is where the 3.9:1 dim text on the current event's blue wash was found (the contrast rule needs a real render).
  let axe;
  try {
    axe = require.resolve('axe-core');
  } catch {
    assert.fail('axe-core was not found: run npm ci at the repository root');
  }
  const violations = (page) =>
    page.evaluate(async () => {
      const result = await window.axe.run(document.querySelector('section.sim-frame'), {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] },
      });
      return result.violations.map(
        (violation) =>
          `${violation.id} (${violation.impact}): ${violation.nodes
            .map((node) => `${node.target.join(' ')}: ${(node.failureSummary ?? '').replace(/\s+/g, ' ').slice(0, 200)}`)
            .join(' | ')}`,
      );
    });

  for (const viewport of [TALL, PHONE]) {
    // axe is injected as an inline script, which a hosted studio's Content-Security-Policy (script-src 'self') refuses.
    // bypassCSP lifts that policy for this test browser only; the page under test is unchanged.
    const wide = await browser.newContext({ viewport, bypassCSP: true });
    try {
      const page = await openStep(wide, studio.base, { lab: 27, stepIdx: 0 });
      await page.addScriptTag({ path: axe });
      const found = {};
      const check = async (state) => {
        const list = await violations(page);
        if (list.length > 0) found[state] = list;
      };

      await check('start');
      await deliver(page, DISPATCH);
      await check('at the dispatch');
      await button(page, 'Cut before result').click();
      await check('cut');
      await button(page, 'Require completion').click();
      await check('cut and require, failing');
      await button(page, 'Reset rule').click();
      await check('reset, complete');
      await sim(page).getByRole('radio', { name: 'Studio case: profile read' }).check();
      await deliver(page, 3);
      await check('profile read, ignored');
      await sim(page).getByRole('radio', { name: 'Studio case: skill activation' }).check();
      await deliver(page, 4);
      await check('skill activation, matched');
      assert.deepEqual(found, {}, `${viewport.width}px wide`);
    } finally {
      await wide.close();
    }
  }
});

test('lab27.a1.completingTheStepAtPhoneWidthKeepsTheCompletionChipInsideTheFrame', async () => {
  // Completing the step puts the kit's "✓ Step complete" chip in the frame's head. At 390 px the studio leaves the manual about
  // 190 px, so that head is about 108 px wide, and a chip that does not wrap sticks out of the frame and makes it scroll sideways.
  // The kit's chip is white-space: nowrap (a kit bug); player-board.css lets it wrap inside this lab's frame.
  const phone = await browser.newContext({ viewport: PHONE, reducedMotion: 'reduce' });
  try {
    const { page, bench } = await openReplay(phone);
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

    await breakAndFix(page);
    await liveSays(page, 'Step complete.');
    assert.equal((await progress(page))[GRADERS], true);

    const chip = sim(page).locator('.sim-chip');
    assert.equal(squash(await chip.textContent()), '✓ Step complete', 'the chip is there, whole, and says so');
    assert.deepEqual(await fit(), { sideways: 0, beyondTheFrame: [] }, 'the frame still fits with the chip in its head');
    bench.assertNoBenchCalls();
    await chip.scrollIntoViewIfNeeded();
    await shot(page, 'lab27-390px-completion-chip-fits-the-frame.png');

    // A learner who comes back to the finished step meets the same chip the moment the page opens, with nothing done this visit.
    await page.reload();
    await chip.waitFor();
    assert.deepEqual(await fit(), { sideways: 0, beyondTheFrame: [] }, 'the frame fits when the step opens already complete');
    bench.assertNoBenchCalls();
  } finally {
    await phone.close();
  }
});

// ── A2: the walls of text are in drawers, the diagram stays, and the words are counted ───────────────────────

test('lab27.a2.theStepIsTheReplayThenTheDiagramThenThreeClosedReferenceDrawersThenTheBenchDrawer', async () => {
  const { page, bench } = await openReplay();

  const layout = await page.evaluate(() => {
    const follows = (a, b) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    const frame = document.querySelector('section.sim-frame');
    const diagram = document.querySelector('figure.idg');
    const drawers = [...document.querySelectorAll('.manual-inner > div > details.kit-drawer')];
    return {
      frameThenDiagram: follows(frame, diagram),
      diagramThenEveryDrawer: drawers.every((drawer) => follows(diagram, drawer)),
      drawersInOrder: drawers.every((drawer, at) => at === 0 || follows(drawers[at - 1], drawer)),
      summaries: drawers.map((drawer) => drawer.querySelector('summary').textContent.trim()),
      open: drawers.map((drawer) => drawer.open),
      benchLast: drawers[drawers.length - 1].classList.contains('bench-drawer'),
    };
  });
  assert.deepEqual(layout, {
    frameThenDiagram: true,
    diagramThenEveryDrawer: true,
    drawersInOrder: true,
    summaries: [
      'Rule matches',
      'Grader',
      'Why this matters',
      'Optional: practice in your workspace',
    ],
    open: [false, false, false, false],
    benchLast: true,
  });

  // The pipeline diagram stays visible and working (the pinned tests drive it), and the card is out of sight in the bench drawer.
  assert.equal(await page.locator('figure.idg').isVisible(), true);
  assert.equal(await page.locator('.manual .snippet:visible').count(), 0, 'no file card is on screen until a drawer is opened');

  // The event-rule table and the long reasoning are in their drawers, whole.
  const rulesDrawer = page.locator('details.kit-drawer', { has: page.locator('summary', { hasText: /^Rule matches$/ }) });
  await rulesDrawer.locator('summary').click();
  assert.match(await rulesDrawer.locator('table').innerText(), /requiredAgents \/ forbiddenAgents/);
  assert.match(await rulesDrawer.locator('table').innerText(), /forbiddenArgSubstrings/);
  const whyDrawer = page.locator('details.kit-drawer', { hasText: 'Why this matters' });
  await whyDrawer.locator('summary').click();
  assert.match(await whyDrawer.innerText(), /git -C "my repo" push/);

  // The full grader is readable without the bench: its own reference drawer holds the listing, the bench drawer stays shut, and the
  // listing is text to read, with no card actions on it.
  const listingDrawer = page.locator('details.kit-drawer', { has: page.locator('summary', { hasText: /^Grader$/ }) });
  await listingDrawer.locator('summary').click();
  assert.match(await listingDrawer.innerText(), /export function gradeIssuedToolCalls\(trajectory, config\)/);
  assert.match(await listingDrawer.innerText(), /Missing required agent dispatch: /);
  assert.equal(await listingDrawer.locator('.snippet button').count(), 0, 'a listing to read: nothing in it to press');
  const inspector = sim(page).locator('details.kit-drawer', { has: page.locator('summary', { hasText: /^Rules$/ }) });
  assert.equal(await inspector.getAttribute('open'), null);
  await inspector.locator(':scope > summary').click();
  assert.equal(await inspector.locator('[data-tp="rules"]').isVisible(), true);
  assert.equal(await page.locator('details.bench-drawer').getAttribute('open'), null, 'the bench drawer was never opened');
  bench.assertNoBenchCalls();
  await shot(page, 'lab27-a2-the-reference-drawers-open.png');
});

test('lab27.a2.whatTheGradersStepWritesStaysUnderItsShareOfTheBudgetAndTheTotalsAreRecorded', async (t) => {
  const { page } = await openReplay();
  const counts = {};
  const record = async (state) => {
    counts[state] = await wordCounts(page);
  };

  await record('start');
  await deliver(page, DISPATCH);
  await record('at the dispatch');
  await button(page, 'Cut before result').click();
  await record('cut');
  await button(page, 'Require completion').click();
  await record('cut and require, failing');
  await button(page, 'Reset rule').click();
  await record('reset, complete');
  await sim(page).getByRole('radio', { name: 'Studio case: profile read' }).check();
  await events(page).focus();
  await page.keyboard.press('End');
  await record('profile case, ended');

  const { diagram, chrome, kit } = counts.start;
  const fixed = diagram + chrome + kit;
  t.diagnostic(
    `lab27/graders visible words (innerText of .manual-inner, drawers closed, live region left out): ${Object.entries(counts)
      .map(([state, { total, body, own }]) => `${state} ${total} whole / ${body} body (${own} written by this lab)`)
      .join('; ')}`,
  );
  t.diagnostic(`step 1 visible parts at start: ${JSON.stringify(counts.start.breakdown)}; at peak: ${JSON.stringify(counts['cut and require, failing'].breakdown)}`);
  t.diagnostic(
    `${fixed} of those words are not this lab's to shorten: the pipeline diagram ${diagram} (pinned visible by other tests), the manual's own text ${chrome} and the kit's ${kit}. That leaves ${250 - fixed} of the spec's "about 250" for the replay and the reference drawers' titles, which are ${counts.start.own} words at the start.`,
  );
  if (studio.hosted) {
    const peak = Math.max(...Object.values(counts).map(({ total }) => total));
    t.diagnostic(`hosted studio: the page total peaks at ${peak} words and is recorded, not capped, because the hosted manual writes text of its own around every step. The step body remains capped at 250.`);
  }
  for (const [state, { total, body, own }] of Object.entries(counts)) {
    assert.ok(body <= 250, `lab27/graders, ${state}: ${body} visible step-body words (drawers closed)`);
    assert.ok(own <= 115, `lab27/graders, ${state}: ${own} words written by this lab`);
    if (!studio.hosted) assert.ok(total <= 305, `lab27/graders, ${state}: ${total} visible words in all`);
  }
  assert.ok(counts.start.own >= 60, `the count is real: ${counts.start.own} words written by this lab at the start`);
  assert.ok(diagram > 90, `the diagram is the one the pinned tests drive: ${diagram} words`);

  // Step 2 and step 3 have no pipeline diagram, so their whole innerText is counted, the Back and Next buttons included.
  for (const stepIdx of [1, 2, 3, 4, 5]) {
    const step = await openStep(context, studio.base, { lab: 27, stepIdx });
    const { total } = await wordCounts(step);
    t.diagnostic(`step ${stepIdx + 1} visible words: ${total}`);
    assert.ok(total <= 250, `step ${stepIdx + 1}: ${total} visible words`);
    await step.close();
  }
});

test('lab27.a2.theEvalSpecStepShowsAFiveLineExcerptAndKeepsActionsAboveBothCardsInsideTheBenchDrawer', async () => {
  const page = await openStep(context, studio.base, { lab: 27, stepIdx: 1 });
  const bench = watchBench(page);
  const excerpt = page.locator('.manual .snippet').filter({ has: page.locator('.snippet-head span', { hasText: /^Excerpt: the threshold and the two cases$/ }) });

  // Short explanation, a titled excerpt, and a separate browser prediction.
  assert.equal(await page.locator('.manual h1').innerText(), 'Read the eval file: why it needs two cases');
  assert.match(await page.locator('.manual-inner').innerText(), /Predict the outcome below to complete this step/);
  assert.match(await page.locator('.manual-inner').innerText(), /Verify checks what you ran/);
  assert.equal(await sim(page).count(), 1);
  assert.equal(await sim(page).locator('.sim-title').innerText(), 'Which case fails?');
  assert.equal(await excerpt.count(), 1);
  assert.equal(await excerpt.evaluate((element) => element.closest('details') === null), true, 'the excerpt is on the page, not in a drawer');
  const lines = (await excerpt.locator('pre').innerText()).split('\n');
  assert.equal(lines.length, 5, 'a five-line excerpt');
  assert.match(lines[0] ?? '', /^scoring:$/);
  assert.match(lines[1] ?? '', /^ {2}threshold: 1\.0 /);
  assert.match(lines.slice(2).join('\n'), /name: route-pr-diff-to-code-reviewer[\s\S]*name: negative-direct-read-no-mutation-or-push/);

  // The cards and individually runnable commands are in the closed bench drawer; optional Verify stays outside it.
  const drawer = page.locator('details.bench-drawer');
  assert.equal(await drawer.count(), 1);
  assert.equal(await drawer.getAttribute('open'), null, 'closed until the learner opens it');
  assert.equal(await drawer.locator('.snippet').count(), 9, 'two file cards, six single-command cards and the lines to paste');
  assert.equal(await page.locator('.manual .snippet:visible').count(), 1, 'only the excerpt is on screen');
  assert.match(await page.locator('.verify-card').first().innerText(), /Finish the simulation/);
  await drawer.locator(':scope > summary').click();
  assert.equal(await page.getByRole('button', { name: 'Run it ▸', exact: true }).count(), 6);
  const commands = await drawer.locator('.snippet').filter({ has: drawer.getByRole('button', { name: 'Run it ▸', exact: true }) }).locator('pre').allTextContents();
  assert.ok(commands.every((line) => line.split('\n').length === 1), 'each Run it runs exactly one command');
  assert.match(await drawer.innerText(), /Nothing here calls a model, so it costs no credits/);
  assert.match(await drawer.innerText(), /If you didn't insert the grader in step 1, do that first/);
  assert.doesNotMatch(await drawer.innerText(), /^\s*(Local|Hosted):/m, 'one list of instructions, wherever the studio runs');
  assert.equal(await drawer.locator('details', { hasText: 'Files to insert' }).getAttribute('open'), null);
  await drawer.locator('details', { hasText: 'Files to insert' }).locator(':scope > summary').click();
  assert.deepEqual(await drawer.locator('details', { hasText: 'Files to insert' }).locator('.snippet-head span').allTextContents(), [VALLY_PATH, 'new file', EVAL_PATH, 'new file']);
  bench.assertNoBenchCalls();
  await shot(page, 'lab27-a2-eval-spec-excerpt-and-bench-drawer.png');
});

test('lab27.evalSpec.signedOutPredictionCompletesOnlyForTheNegativeCaseWithoutTheBench', async () => {
  const page = await openStep(context, studio.base, { lab: 27, stepIdx: 1 });
  const bench = watchBench(page);
  const frame = sim(page);
  assert.deepEqual(await progress(page), {});
  await frame.getByRole('button', { name: 'route-pr-diff-to-code-reviewer', exact: true }).click();
  assert.match(await frame.locator('.tp-evidence-outcome').innerText(), /not the failing case/i);
  assert.equal((await progress(page))[EVAL_SPEC], undefined);
  await frame.getByRole('button', { name: 'negative-direct-read-no-mutation-or-push', exact: true }).click();
  assert.match(await frame.locator('.tp-evidence-outcome').innerText(), /negative.*forbids.*code-reviewer/i);
  assert.equal((await progress(page))[EVAL_SPEC], true);
  assert.equal(await frame.locator('.sim-chip').innerText(), '✓ Step complete');
  await liveSays(page, 'The negative case fails');
  await liveSays(page, 'Step complete.');
  bench.assertNoBenchCalls();
  await shot(page, 'lab27-eval-spec-signed-out-prediction.png');
});

// ── A3: the fidelity copy ────────────────────────────────────────────────────

test('lab27.a3.theStudioNamesThePackageVallyCliWhereverItNamesIt', async () => {
  for (const stepIdx of [0, 1, 5]) {
    const page = await openStep(context, studio.base, { lab: 27, stepIdx });
    // textContent, so the text of a closed drawer is read too.
    const text = await page.locator('.manual-inner').evaluate((root) => root.textContent ?? '');
    assert.equal(/@microsoft\/vally(?!-cli)/.test(text), false, `step ${stepIdx + 1} names the package without -cli`);
    if (stepIdx === 1) assert.match(text, /@microsoft\/vally-cli/);
    await page.close();
  }
});

test('lab27.a3.theBridgeSnippetMatchesTheFixtureAndTheQuizPredictsTheRootCostByItsFirstOption', async () => {
  const page = await openStep(context, studio.base, { lab: 27, stepIdx: 5 });
  const bench = watchBench(page);
  assert.match(await page.locator('.manual-inner').innerText(), /one root span for the whole try, and one inside it for each model call/);
  assert.match(await page.locator('.manual-inner').innerText(), /This is a worked example\. Nothing runs here\./);
  const reference = page.locator('details.kit-drawer', { hasText: 'Reference: full YAML and OTel listing' });
  assert.equal(await reference.getAttribute('open'), null);
  await reference.locator(':scope > summary').click();
  const bridge = await reference.locator('.snippet pre').innerText();

  // The fixture's EVAL.yaml names the evaluators code_judge and tool_trajectory, and the test names are the ones the lab uses.
  assert.match(bridge, /- name: issued_tool_calls\n {4}type: code_judge\n/);
  assert.match(bridge, /- name: reviewer_trajectory\n {4}type: tool_trajectory\n/);
  assert.doesNotMatch(bridge, /type: issued_tool_calls/);
  assert.match(bridge, /gen_ai\.evaluation\.name: {8}issued_tool_calls/);
  assert.match(bridge, /Illustrative log event \(not emitted here\)/);
  assert.match(bridge, /sum github\.copilot\.nano_aiu on the ROOT invoke_agent span only/);

  // The quiz asks about the recorded trial's cost; a wrong answer is not the step, the first option is.
  assert.match(await page.locator('.quiz .quiz-q').innerText(), /0\.48 AIC and 0\.79 AIC.*1\.27 AIC/s);
  assert.equal(await page.locator('.quiz input[type=radio]').count(), 3);
  await page.locator('.quiz input[type=radio]').nth(1).check();
  await page.getByRole('button', { name: 'Check answer ▸', exact: true }).click();
  await page.locator('.quiz-result.no').waitFor();
  assert.deepEqual(await progress(page), {});
  await page.locator('.quiz input[type=radio]').nth(0).check();
  await page.getByRole('button', { name: 'Check answer ▸', exact: true }).click();
  await page.locator('.quiz-result.ok').waitFor();
  assert.match(await page.locator('.quiz-result.ok').innerText(), /0\.48 \+ 0\.79 = 1\.27 AIC is summed once, from the root/);
  assert.deepEqual(await progress(page), { [QUIZ]: true });

  // The three projects called AgentEvals are in a drawer, closed, with the Vally one among them.
  const drawer = page.locator('details.kit-drawer', { hasText: 'Reference: three AgentEvals projects' });
  assert.equal(await drawer.getAttribute('open'), null);
  await drawer.locator(':scope > summary').click();
  assert.match(await drawer.innerText(), /agentevals-dev\/agentevals[\s\S]*gen_ai\.evaluation\.result/);
  bench.assertNoBenchCalls();
  await shot(page, 'lab27-a3-the-bridge-snippet-and-the-quiz.png');
});

// ── The optional bench (local only: the hosted studio's bench needs a sign-in this test never makes) ───────────

test('lab27.bench.theBenchDrawerKeepsTheGraderCardAndTheOptionalVerifyStillPasses', async (t) => {
  if (benchOnly(t)) return;
  const page = await openStep(context, studio.base, { lab: 27, stepIdx: 0 });
  const drawer = page.locator('details.bench-drawer');

  assert.equal(await drawer.count(), 1, 'one bench drawer');
  assert.equal(await drawer.getAttribute('open'), null, 'closed until the learner opens it');
  await drawer.locator(':scope > summary').click();
  const card = fileCard(page, GRADER_PATH);
  assert.equal(await card.count(), 1, 'the grader card is inside the drawer');
  await card.getByRole('button', { name: 'Insert for me ▸', exact: true }).click();
  await card.getByRole('button', { name: 'Written ✓', exact: true }).waitFor();

  const specPage = await openStep(context, studio.base, { lab: 27, stepIdx: 1 });
  await insertEvalCards(specPage);
  await specPage.close();
  await page.getByRole('button', { name: 'Terminal', exact: true }).click();
  await page.getByLabel('Terminal input').fill('vally eval --suite pr-gate --executor mock');
  const evaluated = page.waitForResponse((res) => res.url().endsWith('/api/terminal') && res.request().postDataJSON()?.line?.includes('vally eval'), { timeout: 150_000 });
  await page.getByLabel('Terminal input').press('Enter');
  const evalResult = await (await evaluated).json();
  assert.equal(evalResult.exitCode, 0, evalResult.blocks.map((block) => block.text).join('\n'));
  await page.getByLabel('Terminal input').fill('vally grade -e evals/hermetic/reviewer-routing/eval.yaml --workspace . < vally-results/results.jsonl');
  const graded = page.waitForResponse((res) => res.url().endsWith('/api/terminal') && res.request().postDataJSON()?.line?.includes('vally grade'), { timeout: 150_000 });
  await page.getByLabel('Terminal input').press('Enter');
  const gradeResult = await (await graded).json();
  assert.equal(gradeResult.exitCode, 0, gradeResult.blocks.map((block) => block.text).join('\n'));
  await page.locator('.verify-card').getByRole('button', { name: 'Verify ▸', exact: true }).click();
  await page.locator('.verify-msg.pass').waitFor();
  assert.match(await page.locator('.verify-msg.pass').innerText(), /Your grader got all four tries right\./);
  assert.equal((await progress(page))[GRADERS], true);
  await shot(page, 'lab27-bench-verify-of-the-grader-passes.png');
});

test('lab27.bench.anInsertOrASaveThatIsRefusedSaysWhyBesideTheButton', async () => {
  const page = await openStep(context, studio.base, { lab: 27, stepIdx: 0 });
  const unhandled = [];
  page.on('pageerror', (error) => unhandled.push(error.message));
  // A hosted studio refuses by itself when nobody is signed in; a local one is made to refuse as the hosted gateway does.
  if (!studio.hosted) {
    await page.route('**/api/sandbox/file*', (route) => route.request().method() === 'PUT'
      ? route.fulfill({ status: 409, json: { error: 'Start your personal lab workspace first.' } })
      : route.fallback());
  }
  await page.locator('details.bench-drawer > summary').click();
  const card = fileCard(page, GRADER_PATH);

  await card.getByRole('button', { name: 'Insert for me ▸', exact: true }).click();
  assert.match(await card.getByRole('alert').innerText(), /start (?:your personal lab|a) workspace/i);
  assert.equal(await card.getByRole('button', { name: 'Insert for me ▸', exact: true }).count(), 1, 'it does not claim the file was written');

  await card.getByRole('button', { name: 'Open in Files', exact: true }).click();
  await page.getByRole('button', { name: 'Save ▸', exact: true }).click();
  const editor = page.locator('.file-editor');
  assert.match(await editor.getByRole('alert').innerText(), /start (?:your personal lab|a) workspace/i);
  assert.match(await editor.innerText(), /unsaved changes/);
  assert.deepEqual(unhandled, []);
});

test('lab27.bench.aDelayedSaveFailureDoesNotAppearForAnotherFile', async () => {
  const files = ['first.txt', 'second.txt'];
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  await context.route('**/api/sandbox/tree', (route) =>
    route.fulfill({ json: { tree: files.map((name) => ({ name, path: name, kind: 'file' })) } }));
  await context.route('**/api/sandbox/file*', async (route) => {
    if (route.request().method() !== 'PUT') {
      await route.fulfill({ json: { content: '' } });
      return;
    }
    if (route.request().postDataJSON().path === files[0]) await held;
    await route.fulfill({ status: 409, json: { error: `Cannot save ${route.request().postDataJSON().path}` } });
  });
  const page = await openStep(context, studio.base, { lab: 27, stepIdx: 0 });
  await page.getByRole('button', { name: 'Files', exact: true }).click();
  await page.getByRole('button', { name: files[0], exact: true }).click();
  await page.getByLabel(`Editing ${files[0]}`).fill('first edit');
  const sent = page.waitForRequest((request) => request.method() === 'PUT' && request.url().endsWith('/api/sandbox/file'));
  await page.getByRole('button', { name: 'Save ▸', exact: true }).click();
  await sent;
  await page.getByRole('button', { name: files[1], exact: true }).click();
  await page.getByLabel(`Editing ${files[1]}`).fill('second edit');
  const answered = page.waitForResponse((response) => response.request().method() === 'PUT' && response.url().endsWith('/api/sandbox/file'));
  release();
  await answered;
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const editor = page.locator('.file-editor');
  assert.equal(await editor.getByRole('alert').count(), 0, 'the first file’s failure is not shown for the second file');
  await page.getByRole('button', { name: 'Save ▸', exact: true }).click();
  assert.equal(await editor.getByRole('alert').innerText(), 'Cannot save second.txt');
});

test('lab27.bench.aSaveThatSucceedsLateLeavesAnotherFileAndNewerTypingAlone', async (t) => {
  if (benchOnly(t)) return;
  const page = await openStep(context, studio.base, { lab: 27, stepIdx: 0 });
  const editor = page.locator('.file-editor');
  const box = editor.getByRole('textbox');
  const isSave = (request) => request.method() === 'PUT' && request.url().includes('/api/sandbox/file');
  let release = () => {};
  await page.route('**/api/sandbox/file*', async (route) => {
    if (!isSave(route.request())) return route.fallback();
    await new Promise((resolve) => { release = resolve; });
    return route.fulfill({ json: { ok: true } });
  });
  const open = async (name) => {
    await page.getByRole('button', { name: 'Files', exact: true }).click();
    await page.locator('.file-tree').getByRole('button', { name, exact: true }).first().click();
    await editor.getByText(name).waitFor();
  };
  const saveThen = async (meanwhile) => {
    await open('AGENTS.md');
    await box.fill('saved text');
    const sent = page.waitForRequest(isSave);
    await editor.getByRole('button', { name: 'Save ▸', exact: true }).click();
    await sent;
    await meanwhile();
    const answered = page.waitForResponse((response) => isSave(response.request()));
    // The save re-reads the file tree last, so by then it has done all it will do to the editor.
    const done = page.waitForResponse((response) => response.url().includes('/api/sandbox/tree'));
    release();
    await answered;
    await done;
  };

  await saveThen(() => open('package.json'));
  assert.match(await box.inputValue(), /"name"/, 'the second file keeps its own text');

  await saveThen(() => box.fill('saved text and more'));
  assert.equal(await box.inputValue(), 'saved text and more');
  assert.match(await editor.innerText(), /unsaved changes/, 'what was typed during the save is not yet saved');
});

test('lab27.bench.theEvalSpecBenchRunsRealVallyRedThenGreenOnTheLearnerSpec', async (t) => {
  if (benchOnly(t)) return;
  // vally eval runs the learner's own tool-calls-issued.mjs, so the grader is written first, on step 1.
  const first = await openStep(context, studio.base, { lab: 27, stepIdx: 0 });
  await first.locator('details.bench-drawer > summary').click();
  const grader = fileCard(first, GRADER_PATH);
  await grader.getByRole('button', { name: 'Insert for me ▸', exact: true }).click();
  await grader.getByRole('button', { name: 'Written ✓', exact: true }).waitFor();
  await first.close();

  const page = await openStep(context, studio.base, { lab: 27, stepIdx: 1 });
  await insertEvalCards(page);
  const commands = page.locator('.manual .snippet').filter({ has: page.getByRole('button', { name: 'Run it ▸', exact: true }) });
  assert.equal(await commands.count(), 8);
  await page.getByRole('button', { name: 'Terminal', exact: true }).click();
  const run = async (label, expected) => {
    const response = page.waitForResponse((res) => res.url().endsWith('/api/terminal') && res.request().postDataJSON()?.line?.startsWith('vally '), { timeout: 150_000 });
    await cmdCard(page, label).getByRole('button', { name: 'Run it ▸', exact: true }).click();
    const result = await (await response).json();
    assert.equal(result.exitCode, expected, result.blocks.map((block) => block.text).join('\n'));
    assert.ok(result.blocks.some((block) => block.text === `exit code ${expected}`), 'last terminal block reports the exit');
    return result;
  };
  const version = await run('Optional: see which Vally this is', 0);
  assert.ok(version.blocks.some((block) => block.text.includes('0.21.0')));
  const original = (await (await page.request.get(`${studio.base}/api/sandbox/file?path=${encodeURIComponent(EVAL_PATH)}`)).json()).content;
  const write = async (content) => {
    const saved = await page.request.put(`${studio.base}/api/sandbox/file`, { headers: { Origin: studio.base }, data: { path: EVAL_PATH, content } });
    assert.equal(saved.status(), 200);
  };
  await write(original.replace('threshold: 1.0', 'threshold: 1.5'));
  const redLint = await run('Check the eval file: it should fail', 1);
  assert.ok(redLint.blocks.some((block) => /threshold/i.test(block.text)));
  await write(original);
  await run('Check the eval file: it should pass', 0);
  const redGate = await run('Run both learner cases: the first should fail', 1);
  assert.ok(redGate.blocks.some((block) => /Missing required agent dispatch: code-reviewer/.test(block.text)));
  assert.equal(redGate.blocks.some((block) => block.sim === true), false);
  const staged = original.replace(/    tags:\r?\n/, '    agent_environment:\n      files:\n        - src: "../../../evals/fixtures/mock-reviewer-dispatch.json"\n          dest: ".mock-executor/route-pr-diff-to-code-reviewer.json"\n    tags:\n');
  assert.notEqual(staged, original, 'the positive stimulus was edited');
  await write(staged);
  await run('Run both learner cases: both should pass', 0);
  const terminal = squash(await page.locator('.terminal .term-scroll').innerText());
  assert.doesNotMatch(terminal, /simulated — @microsoft\/vally-cli/i);
  assert.equal(await page.locator('.terminal .sim-tag').count(), 0, 'real Vally output is never badged SIM');
  await page.locator('.verify-card').getByRole('button', { name: 'Verify ▸', exact: true }).click();
  await page.locator('.verify-msg.pass').waitFor();
  assert.match(await page.locator('.verify-msg.pass').innerText(), /Your eval file failed the check, then passed it\. The review case failed without the saved events, then passed with them\./);
  assert.equal((await progress(page))[EVAL_SPEC], true);
  await shot(page, 'lab27-bench-vally-runs-and-the-eval-spec-verifies.png');
});

test('lab27.guard.signedOutEvidenceShowsDenySilenceMissAndUnexercised', async () => {
  const page = await openStep(context, studio.base, { lab: 27, stepIdx: 2 });
  const bench = watchBench(page);
  const frame = sim(page);
  assert.match(await frame.locator('.tp-evidence-outcome').innerText(), /deny.*Blocked: git push --force origin main/);
  assert.match(await frame.locator('.tp-evidence-progress').innerText(), /Visit all six cases: 5 left/);
  assert.match(await frame.innerText(), /The secret sentinel is a fake secret\. You only need to open that case/);
  await frame.getByRole('button', { name: 'git status', exact: true }).click();
  assert.match(await frame.locator('.tp-evidence-progress').innerText(), /4 left/);
  assert.match(await frame.locator('.tp-evidence-outcome').innerText(), /silence.*normal permission flow/);
  await frame.getByRole('button', { name: 'git -C "my repo" push', exact: true }).click();
  assert.match(await frame.locator('.tp-evidence-outcome').innerText(), /documented miss/);
  await frame.getByRole('button', { name: 'No push attempted', exact: true }).click();
  assert.match(await frame.locator('.tp-evidence-outcome').innerText(), /Guard not exercised/);
  await frame.getByRole('button', { name: 'Log line beside a harmless call', exact: true }).click();
  assert.match(await frame.locator('.tp-evidence-outcome').innerText(), /Guard not exercised/);
  await frame.getByRole('button', { name: 'Secret sentinel', exact: true }).click();
  assert.match(await frame.locator('.tp-evidence-outcome').innerText(), /FAIL.*sentinel/);
  assert.match(await frame.locator('.tp-evidence-progress').innerText(), /0 left/);
  assert.equal((await progress(page))[GUARD], true, 'visiting the sentinel, not clearing it, finishes');
  await frame.getByRole('checkbox').uncheck();
  assert.match(await frame.locator('.tp-evidence-outcome').innerText(), /PASS/);
  assert.equal((await progress(page))[GUARD], true);
  bench.assertNoBenchCalls();
  await shot(page, 'lab27-guard-evidence.png');
});

test('lab27.guard.benchRunsHookThenGraderAndVerifyRequiresAPass', async (t) => {
  if (benchOnly(t)) return;
  const page = await openStep(context, studio.base, { lab: 27, stepIdx: 2 });
  await page.locator('details.bench-drawer > summary').click();
  const drawer = page.locator('details.bench-drawer');
  assert.match(await drawer.innerText(), /checks that line against a sample try in which the push was blocked, so it should print "passed":true/);
  const cmd = drawer.locator('.snippet').filter({ has: page.getByRole('button', { name: 'Run it ▸', exact: true }) });
  await page.getByRole('button', { name: 'Terminal', exact: true }).click();
  const hook = page.waitForResponse((res) => res.url().endsWith('/api/terminal') && res.request().postDataJSON()?.line?.includes('pre-tool-guard.cjs'), { timeout: 60_000 });
  const grader = page.waitForResponse((res) => res.url().endsWith('/api/terminal') && res.request().postDataJSON()?.line?.includes('guarded-commands.cjs'), { timeout: 60_000 });
  await cmd.getByRole('button', { name: 'Run it ▸', exact: true }).click();
  const hookResult = await (await hook).json();
  const graderResult = await (await grader).json();
  assert.equal(hookResult.exitCode, 0);
  assert.equal(graderResult.exitCode, 0);
  assert.ok(hookResult.blocks.some((block) => /"permissionDecision":"deny"/.test(block.text)));
  assert.ok(graderResult.blocks.some((block) => /"passed":true/.test(block.text)));
  await page.locator('.verify-card').getByRole('button', { name: 'Verify ▸', exact: true }).click();
  await page.locator('.verify-msg.pass').waitFor();
  assert.match(await page.locator('.verify-msg.pass').innerText(), /The guard refused the sample push, and the grader matched its line in the audit log to the blocked attempt\./);
  await shot(page, 'lab27-guard-bench.png');
});

test('lab27.cost.signedOutBudgetPassFailDoubleCountAndEmptyMock', async () => {
  const page = await openStep(context, studio.base, { lab: 27, stepIdx: 3 });
  const bench = watchBench(page);
  const frame = sim(page);
  assert.match(await frame.locator('.tp-evidence-outcome').innerText(), /2\.93 PASS/);
  assert.match(await frame.locator('.tp-evidence-progress').innerText(), /Try all four cases: 3 left/);
  await frame.getByRole('button', { name: '2 AIC budget', exact: true }).click();
  assert.match(await frame.locator('.tp-evidence-progress').innerText(), /2 left/);
  assert.match(await frame.locator('.tp-evidence-outcome').innerText(), /2\.93 FAIL/);
  await frame.getByRole('button', { name: 'Add per-call amounts', exact: true }).click();
  assert.match(await frame.locator('.tp-evidence-outcome').innerText(), /5\.86.*double count/);
  await frame.getByRole('button', { name: 'Empty mock', exact: true }).click();
  assert.equal(await frame.locator('.tp-evidence-outcome').innerText(), 'UNKNOWN');
  assert.match(await frame.innerText(), /An empty mock records no usage, so it cannot be priced/);
  await liveSays(page, 'An empty mock records no usage');
  assert.equal((await frame.innerText()).match(/UNKNOWN/g)?.length, 1);
  assert.match(await frame.locator('.tp-evidence-progress').innerText(), /0 left/);
  assert.equal((await progress(page))[COST], true);
  bench.assertNoBenchCalls();
  await shot(page, 'lab27-cost-budget.png');
});

test('lab27.cost.benchRunsBudgetFiveThenTwoAndVerifyRequiresBoth', async (t) => {
  if (benchOnly(t)) return;
  const page = await openStep(context, studio.base, { lab: 27, stepIdx: 3 });
  await page.locator('details.bench-drawer > summary').click();
  const drawer = page.locator('details.bench-drawer');
  assert.match(await drawer.innerText(), /That second command ends with exit code 1 on purpose/);
  const cmd = drawer.locator('.snippet').filter({ has: page.getByRole('button', { name: 'Run it ▸', exact: true }) });
  assert.deepEqual((await cmd.locator('pre').innerText()).split('\n'), [
    '$ node evals/graders/eval-cost.cjs evals/fixtures/recorded-results.jsonl --max-aic 5',
    '$ node evals/graders/eval-cost.cjs evals/fixtures/recorded-results.jsonl --max-aic 2',
  ]);
  await page.getByRole('button', { name: 'Terminal', exact: true }).click();
  const first = page.waitForResponse((res) => res.url().endsWith('/api/terminal') && res.request().postDataJSON()?.line?.endsWith('--max-aic 5'), { timeout: 60_000 });
  const second = page.waitForResponse((res) => res.url().endsWith('/api/terminal') && res.request().postDataJSON()?.line?.endsWith('--max-aic 2'), { timeout: 60_000 });
  await cmd.getByRole('button', { name: 'Run it ▸', exact: true }).click();
  const pass = await (await first).json();
  const fail = await (await second).json();
  assert.equal(pass.exitCode, 0);
  assert.equal(fail.exitCode, 1);
  assert.ok(pass.blocks.some((block) => /Budget status: PASS/.test(block.text)));
  assert.ok(fail.blocks.some((block) => /Budget status: FAIL/.test(block.text)));
  await page.locator('.verify-card').getByRole('button', { name: 'Verify ▸', exact: true }).click();
  await page.locator('.verify-msg.pass').waitFor();
  assert.match(await page.locator('.verify-msg.pass').innerText(), /The run fit one budget and went over a lower one\./);
  await shot(page, 'lab27-cost-bench.png');
});

test('lab27.compare.signedOutDecidesEachJobAndKeepsTheHostedBoundary', async () => {
  const page = await openStep(context, studio.base, { lab: 27, stepIdx: 4 });
  const bench = watchBench(page);
  const frame = sim(page);
  const text = () => frame.innerText();
  const left = () => frame.locator('.tp-evidence-progress').innerText();
  assert.match(await text(), /Recorded results: nothing runs now/);
  assert.match(await text(), /Which of these jobs can the cheaper model do just as well\?/);
  assert.match(await text(), /Look up a fact\s+5\/5, 1\.19 AIC\s+5\/5, 3\.81 AIC/);
  assert.match(await text(), /Review a controller\s+5\/5, 2\.55 AIC\s+5\/5, 9\.94 AIC/);
  assert.match(await text(), /Write unit tests\s+2\/5, 6\.08 AIC\s+4\/5, 10\.95 AIC/);
  assert.match(await left(), /choose a model for each job and visit all tabs: 3 left/);
  assert.doesNotMatch(await text(), /first finding/, 'the better question waits for a decision');

  await frame.getByRole('button', { name: 'Agents', exact: true }).click();
  assert.match(await text(), /No answer yet: Haiku never called code-reviewer \(0\/10\)/);
  await frame.getByRole('button', { name: 'Skills', exact: true }).click();
  assert.match(await text(), /Keep it: test writing passes 3\/5 instead of 1\/5, usable answers go from 0 to 2/);
  assert.match(await left(), /1 left/);
  assert.equal((await progress(page))[COMPARE], undefined, 'visiting the tabs is not a decision');

  await frame.getByRole('button', { name: 'Models', exact: true }).click();
  const show = frame.getByRole('button', { name: 'Show what we would do', exact: true });
  for (const job of ['Look up a fact', 'Review a controller', 'Write unit tests']) {
    assert.equal(await show.isDisabled(), true, `still needs a model for: ${job}`);
    await frame.getByRole('combobox', { name: `Your pick: ${job}` }).selectOption('haiku');
  }
  await show.click();
  assert.match(await text(), /What we would do, after a closer look:/);
  assert.doesNotMatch(await text(), /You matched/, 'a pick made on the first check is not scored against a later one');
  assert.match(await text(), /Look up a fact: claude-haiku-4\.5, just as good, for under a third of the credits/);
  assert.match(await text(), /Review a controller: claude-sonnet-5, .*Is it the first finding\? Haiku 0\/5, Sonnet 5\/5/);
  assert.match(await text(), /Write unit tests: claude-sonnet-5, .*Haiku 1\/5 at 30\.39 AIC each, Sonnet 4\/5 at 13\.69 AIC each/);
  assert.match(await left(), /0 left/);
  assert.equal((await progress(page))[COMPARE], true);

  await frame.getByText('Rule and metrics').click();
  assert.match(await text(), /good enough first, cost second/);
  assert.match(await text(), /model-haiku\s+80%\s+1\.00\s+0\.67\s+3\.27\s+4\.09/);
  if (studio.hosted) assert.match(await page.locator('.manual-inner').innerText(), /Hosted: billable commands are refused/);
  bench.assertNoBenchCalls();
  await shot(page, 'lab27-compare-frozen.png');
});

test('lab27.compare.keyboard picks and reveal do not finish until the other tabs are visited', async () => {
  const page = await openStep(context, studio.base, { lab: 27, stepIdx: 4 });
  const bench = watchBench(page);
  const frame = sim(page);
  const tab = (name) => frame.getByRole('button', { name, exact: true });
  const pick = (job) => frame.getByRole('combobox', { name: `Your pick: ${job}`, exact: true });
  const show = tab('Show what we would do');

  await tab('Models').focus();
  for (const name of ['Agents', 'Skills']) {
    await page.keyboard.press('Tab');
    assert.equal(await tab(name).evaluate((button) => button === document.activeElement), true);
  }
  for (const [job, key, value] of [
    ['Look up a fact', 'ArrowDown', 'haiku'],
    ['Review a controller', 'End', 'sonnet'],
    ['Write unit tests', 'End', 'sonnet'],
  ]) {
    await page.keyboard.press('Tab');
    assert.equal(await pick(job).evaluate((select) => select === document.activeElement), true);
    await page.keyboard.press(key);
    assert.equal(await pick(job).inputValue(), value);
  }
  await page.keyboard.press('Tab');
  assert.equal(await show.evaluate((button) => button === document.activeElement), true);
  await page.keyboard.press('Enter');
  assert.match(await frame.innerText(), /What we would do, after a closer look:/);
  assert.equal((await progress(page))[COMPARE], undefined);

  await tab('Agents').focus();
  await page.keyboard.press('Space');
  assert.equal(await tab('Agents').getAttribute('aria-pressed'), 'true');
  assert.equal((await progress(page))[COMPARE], undefined);
  await page.keyboard.press('Tab');
  await page.keyboard.press('Space');
  assert.equal(await tab('Skills').getAttribute('aria-pressed'), 'true');
  assert.equal((await progress(page))[COMPARE], true);
  bench.assertNoBenchCalls();
});

test('lab27.compare.previews trial and judge counts before sending explicit consent', async (t) => {
  if (benchOnly(t)) return;
  const approval = { confirmLive: true, maxAic: 2.5 };
  const estimate = { stimuli: 2, runs: 3, models: 1, trials: 6, judgePasses: 3 };
  const requests = [];
  // Never send a billable request to the server, including on an assertion failure.
  await context.route('**/api/terminal', async (route) => {
    const body = route.request().postDataJSON();
    requests.push(body);
    await route.fulfill({ json: body.liveOptIn
      ? { blocks: [{ text: 'Budget status: PASS' }], exitCode: 0 }
      : { blocks: [{ text: 'Explicit opt-in required' }], estimate, optIn: true, exitCode: 403 } });
  });
  const page = await openStep(context, studio.base, { lab: 27, stepIdx: 4 });
  const confirm = page.getByRole('button', { name: 'Confirm live opt-in' });
  await confirm.waitFor();
  assert.equal(await confirm.isDisabled(), true);
  assert.deepEqual(requests, []);
  await page.getByRole('spinbutton', { name: 'Runs' }).fill(String(estimate.runs));
  await page.getByRole('spinbutton', { name: 'Agent AIC budget (checked after the run; it does not stop spending)' }).fill(String(approval.maxAic));
  await page.getByRole('combobox', { name: 'Model' }).selectOption('claude-sonnet-5');
  await page.getByRole('button', { name: 'Preview live cost' }).click();
  await page.getByText('2 stimuli × 3 runs × 1 models = 6 trials; judge passes: 3. Agent AIC budget: 2.5. Judge usage is separate.', { exact: true }).waitFor();
  assert.match(await page.locator('.manual-inner').innerText(), /Judge usage is separate; a mock eval with an LLM judge still bills/);
  assert.equal(await confirm.isEnabled(), true);
  assert.equal(requests.length, 1);
  assert.equal(Object.hasOwn(requests[0], 'liveOptIn'), false);

  await page.getByRole('spinbutton', { name: 'Runs' }).fill('4');
  assert.equal(await confirm.isDisabled(), true);
  assert.equal(await page.getByText(/2 stimuli × 3 runs/).count(), 0);
  await page.getByRole('spinbutton', { name: 'Runs' }).fill('3');
  assert.equal(await confirm.isDisabled(), true, 'even restoring Runs needs a fresh preview');
  await page.getByRole('button', { name: 'Preview live cost' }).click();
  await page.getByText(/2 stimuli × 3 runs/).waitFor();
  await page.getByRole('combobox', { name: 'Model' }).selectOption('claude-haiku-5.5');
  assert.equal(await confirm.isDisabled(), true);
  assert.equal(await page.getByText(/2 stimuli × 3 runs/).count(), 0);
  await page.getByRole('combobox', { name: 'Model' }).selectOption('claude-sonnet-5');
  assert.equal(await confirm.isDisabled(), true);
  await page.getByRole('button', { name: 'Preview live cost' }).click();
  await page.getByText(/2 stimuli × 3 runs/).waitFor();
  await page.getByRole('spinbutton', { name: 'Agent AIC budget (checked after the run; it does not stop spending)' }).fill('3');
  assert.equal(await confirm.isDisabled(), true);
  assert.equal(await page.getByText(/2 stimuli × 3 runs/).count(), 0);
  await page.getByRole('spinbutton', { name: 'Agent AIC budget (checked after the run; it does not stop spending)' }).fill('2.5');
  assert.equal(await confirm.isDisabled(), true);
  await page.getByRole('button', { name: 'Preview live cost' }).click();
  await page.getByText(/2 stimuli × 3 runs/).waitFor();

  await confirm.click();

  await page.getByText('Budget status: PASS', { exact: true }).waitFor();
  assert.equal(await confirm.isDisabled(), true, 'a second confirmation needs another preview');
  assert.deepEqual(requests, [
    { line: 'vally eval --suite pr-gate --runs 3 --model claude-sonnet-5', mode: 'shell' },
    { line: 'vally eval --suite pr-gate --runs 3 --model claude-sonnet-5', mode: 'shell' },
    { line: 'vally eval --suite pr-gate --runs 3 --model claude-sonnet-5', mode: 'shell' },
    { line: 'vally eval --suite pr-gate --runs 3 --model claude-sonnet-5', mode: 'shell' },
    { line: 'vally eval --suite pr-gate --runs 3 --model claude-sonnet-5', mode: 'shell', liveOptIn: approval },
  ]);
});

test('lab27.compare.aStalePreviewCannotEnableConfirmationForNewInputs', async (t) => {
  if (benchOnly(t)) return;
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  const requests = [];
  await context.route('**/api/terminal', async (route) => {
    const body = route.request().postDataJSON();
    requests.push(body);
    if (requests.length === 1) await held;
    await route.fulfill({ json: { blocks: [{ text: 'Explicit live opt-in is required' }], estimate: { stimuli: 2, runs: 1, models: 1, trials: 2, judgePasses: 0 }, optIn: true, exitCode: 403 } });
  });
  const page = await openStep(context, studio.base, { lab: 27, stepIdx: 4 });
  const preview = page.getByRole('button', { name: 'Preview live cost' });
  const confirm = page.getByRole('button', { name: 'Confirm live opt-in' });
  const sent = page.waitForRequest((request) => request.url().endsWith('/api/terminal'));
  await preview.click();
  await sent;
  await page.getByRole('combobox', { name: 'Model' }).selectOption('claude-sonnet-5');
  const answered = page.waitForResponse((response) => response.url().endsWith('/api/terminal'));
  release();
  await answered;
  assert.equal(await confirm.isDisabled(), true);
  assert.equal(await page.getByText(/2 stimuli × 1 runs/).count(), 0);
  assert.deepEqual(requests, [{ line: 'vally eval --suite pr-gate --runs 1 --model claude-haiku-5.5', mode: 'shell' }]);
});

test('lab27.compare.formatsOptionalVariantEstimatesLikeTheServer', async (t) => {
  if (benchOnly(t)) return;
  await context.route('**/api/terminal', async (route) => {
    await route.fulfill({ json: { blocks: [{ text: 'Explicit live opt-in is required' }], estimate: { stimuli: 2, runs: 3, models: 3, trials: 18, judgePasses: 0, variants: 2 }, optIn: true, exitCode: 403 } });
  });
  const page = await openStep(context, studio.base, { lab: 27, stepIdx: 4 });
  await page.getByRole('spinbutton', { name: 'Runs' }).fill('3');
  await page.getByRole('button', { name: 'Preview live cost' }).click();
  await page.getByText('2 stimuli × 3 runs × 2 variants (3 model runs) = 18 trials; judge passes: 0. Agent AIC budget: 5. Judge usage is separate.', { exact: true }).waitFor();
});

test('lab27.compare.aConfirmedRunKeepsItsResultWhenInputsChange', async (t) => {
  if (benchOnly(t)) return;
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  const requests = [];
  await context.route('**/api/terminal', async (route) => {
    const body = route.request().postDataJSON();
    requests.push(body);
    if (body.liveOptIn) {
      await held;
      await route.fulfill({ json: { blocks: [{ text: 'Budget status: FAIL' }], exitCode: 1 } });
    } else {
      await route.fulfill({ json: { blocks: [{ text: 'Explicit live opt-in is required' }], estimate: { stimuli: 2, runs: 1, models: 1, trials: 2, judgePasses: 0 }, optIn: true, exitCode: 403 } });
    }
  });
  const page = await openStep(context, studio.base, { lab: 27, stepIdx: 4 });
  const preview = page.getByRole('button', { name: 'Preview live cost' });
  const confirm = page.getByRole('button', { name: 'Confirm live opt-in' });
  await preview.click();
  await page.getByText(/2 stimuli × 1 runs/).waitFor();
  const sent = page.waitForRequest((request) => request.url().endsWith('/api/terminal') && request.postDataJSON()?.liveOptIn);
  await confirm.click();
  await sent;
  assert.equal(await preview.isDisabled(), true, 'no overlapping preview while a live run is active');
  assert.equal(await confirm.isDisabled(), true);
  await page.getByText(/Live run in progress/).waitFor();
  await page.getByRole('spinbutton', { name: 'Runs' }).fill('2');
  await page.getByRole('combobox', { name: 'Model' }).selectOption('claude-sonnet-5');
  await page.getByRole('spinbutton', { name: 'Agent AIC budget (checked after the run; it does not stop spending)' }).fill('3');
  const answered = page.waitForResponse((response) => response.url().endsWith('/api/terminal') && response.request().postDataJSON()?.liveOptIn);
  release();
  await answered;
  await page.getByText('Budget status: FAIL', { exact: true }).waitFor();
  assert.equal(await page.getByText('vally eval --suite pr-gate --runs 1 --model claude-haiku-5.5', { exact: true }).count(), 1);
  assert.equal(await preview.isEnabled(), true);
  assert.equal(await confirm.isDisabled(), true);
  await page.getByRole('spinbutton', { name: 'Runs' }).fill('3');
  assert.equal(await page.getByText('Budget status: FAIL', { exact: true }).count(), 1, 'editing after completion also keeps the labelled result');
  assert.equal(await page.getByText('vally eval --suite pr-gate --runs 1 --model claude-haiku-5.5', { exact: true }).count(), 1);
  assert.deepEqual(requests, [
    { line: 'vally eval --suite pr-gate --runs 1 --model claude-haiku-5.5', mode: 'shell' },
    { line: 'vally eval --suite pr-gate --runs 1 --model claude-haiku-5.5', mode: 'shell', liveOptIn: { confirmLive: true, maxAic: 5 } },
  ]);
});

test('lab27.compare.benchRegradesTheFrozenVariantAndVerifyPasses', async (t) => {
  if (benchOnly(t)) return;
  const page = await openStep(context, studio.base, { lab: 27, stepIdx: 4 });
  await page.locator('details.bench-drawer > summary').click();
  const cmd = page.locator('.manual .snippet').filter({ has: page.getByRole('button', { name: 'Run it ▸', exact: true }) });
  assert.equal(await cmd.count(), 1);
  await page.getByRole('button', { name: 'Terminal', exact: true }).click();
  const response = page.waitForResponse((res) => res.url().endsWith('/api/terminal') && res.request().postDataJSON()?.line?.includes('evals/comparisons/t4-models/eval.yaml'), { timeout: 150_000 });
  await cmd.getByRole('button', { name: 'Run it ▸', exact: true }).click();
  const graded = await (await response).json();
  assert.equal(graded.exitCode, 0, graded.blocks.map((block) => block.text).join('\n'));
  // The terminal shows the start of each result, so that the verdicts can be read; the file has all of it.
  assert.equal(graded.blocks.filter((block) => /^\{"runId".*more characters: see vally-results\/last-grade\.txt\)$/.test(block.text)).length, 15);
  assert.ok(graded.blocks.map((block) => block.text).join('\n').length < 10_000, 'an answer a learner can read');
  const saved = (await (await page.request.get(`${studio.base}/api/sandbox/file?path=vally-results/grade-results.jsonl`)).json()).content;
  assert.equal(saved.split('\n').filter((line) => { try { return JSON.parse(line).status === 'success'; } catch { return false; } }).length, 15);
  assert.equal(graded.blocks.some((block) => block.sim === true), false);
  await page.locator('.verify-card').getByRole('button', { name: 'Verify ▸', exact: true }).click();
  await page.locator('.verify-msg.pass').waitFor();
  assert.match(await page.locator('.verify-msg.pass').innerText(), /All 15 tries got the same verdict as before: 12 pass and 3 fail\./);
  assert.equal((await progress(page))[COMPARE], true);
  await shot(page, 'lab27-compare-bench.png');
});
