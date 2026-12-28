// Lab 27 in a real browser: the real tools with a workspace, their recording without one, and the log replay in step 2.
// Build first: cd lab-studio && npm run build
// Run: LAB_STUDIO_QA_SCRATCH=<scratch dir> node --test --test-concurrency=1 tests/labs/studio-sim-lab27.mjs
// With STUDIO_URL set the same file runs against that studio, signed out, and skips every check that needs a workspace.
// A local studio always has a workspace. withoutWorkspace() takes it away, as for a visitor who isn't signed in to the hosted site.
// Screenshots go to LAB_STUDIO_QA_SCREENSHOT_DIR when it is set.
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

/** The visitor has no workspace: the studio never learns of one. */
const withoutWorkspace = (target) => target.route('**/api/session/meta', (route) => route.abort());
/** The log replay, a simulation that sits in a closed section of step 2. */
const sim = (page) => page.locator('section.sim-frame').filter({ has: page.locator('.tp') });
/** A step's recording. */
const recording = (page) => page.locator('section.sim-frame.is-recorded');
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

/** Wait for a polite live region to say `text`: it is cleared, then set a moment later, so it is read again. Without a workspace the recording has one too. */
const liveSays = (page, text) =>
  page.waitForFunction((expected) => [...document.querySelectorAll('.sim-live')].some((region) => region.textContent.includes(expected)), text);

/** Press Tab (or `key`) from where focus is until it lands on `target`: the keyboard path, with no click and no focus() call. */
async function tabTo(page, target, { key = 'Tab', limit = 40 } = {}) {
  for (let presses = 0; presses <= limit; presses += 1) {
    if (await target.evaluate((element) => element === document.activeElement)) return;
    await page.keyboard.press(key);
  }
  assert.fail(`${key} did not reach the control within ${limit} presses`);
}

async function openReplay(from = context) {
  const page = await openStep(from, studio.base, { lab: 27, stepIdx: 1 });
  await page.locator('details.kit-drawer > summary', { hasText: 'Look inside the log, and change the rule' }).click();
  return { page, bench: watchBench(page) };
}

/** The replay says that it has been played through. It is an extra, so that never completes the step. */
const played = async (page) => (await sim(page).locator('.sim-chip').count()) === 1;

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

// ── The log replay: an extra in step 2 ───────────────────────────────────────

test('lab27.log.theReplayIsAnExtraThatSaysItIsSimulatedAndNothingHasRunYet', async () => {
  const { page, bench } = await openReplay();

  assert.equal(await page.locator('.manual h1').innerText(), 'Why this eval needs two cases');
  assert.equal(await sim(page).count(), 1);
  assert.match(await sim(page).locator('.badge.sim').innerText(), /simulated/i);
  assert.match(await sim(page).locator('.sim-foot').innerText(), /Simulated in your browser/);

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

test('lab27.log.1.arrowKeysAndEnterStepToTheDispatchAndItsToolCallAndAgentTypeAreHighlighted', async () => {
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
  await shot(page, 'lab27-log-1-dispatch-matched.png');

  // The next event is the tool_result, which the rule has no use for.
  await page.keyboard.press('Space');
  assert.equal(await eventRow(page, 5).getAttribute('data-tp-tone'), 'ignored');
  assert.equal(await eventRow(page, DISPATCH).getAttribute('aria-current'), null, 'the current event moved on');
});

test('lab27.log.1.homeEndArrowUpAndTheStepButtonsAllMoveThePositionTheSameWay', async () => {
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

test('lab27.log.1.keyboardActivationUsesTheFocusedStepButtonNotTheEventsShortcut', async () => {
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

test('lab27.log.2.cutBeforeResultStillPassesAtOneHundredPercentBecauseTheRuleReadsACallWhenItIsIssued', async () => {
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

test('lab27.log.3.requireCompletionOnTheCutTrialFailsAtZeroPercentWithTheGradersOwnEvidence', async () => {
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

test('lab27.log.3.requireCompletionAloneOnTheWholeTrialStillPassesAndSaysWhyAndCuttingThenFailsIt', async () => {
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

test('lab27.log.resetRestoresThePassAndFinishesTheReplayButNeverTheStep', async () => {
  const { page, bench } = await openReplay();
  await deliver(page, DISPATCH);
  await page.keyboard.press('End');
  assert.equal((await verdict(page)).headline, 'PASS');
  await button(page, 'Cut before result').click();
  await button(page, 'Require completion').click();
  assert.equal((await verdict(page)).headline, 'FAIL');
  assert.deepEqual(await progress(page), {});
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

  // That is the whole replay: seen to pass, broken, restored.
  assert.equal(squash(await sim(page).locator('.sim-chip').innerText()), '✓ Simulation complete');
  await liveSays(page, 'Reset: the stock rule and the whole trial are back. PASS, 100%. Simulation complete.');
  assert.deepEqual(await progress(page), {}, 'the step is completed by the real runs or their recording, not here');
  bench.assertNoBenchCalls();
  await shot(page, 'lab27-4-reset-restores-the-pass-and-completes-the-step.png');
});

/**
 * The studio shell's own read of its session, not the replay's. The upstream shell makes it as it mounts, so it is over before the page
 * counts as loaded, as the shell's read of its sandbox tree is (`openStep` waits that one out). The hosted (portfolio) shell makes it
 * from a bootstrap callback, so it can land after. It is ignored here in every mode; any other request, method or address still fails.
 */
const isShellSessionRead = (request) => request.method() === 'GET' && request.url() === `${studio.base}/api/session/meta`;

test('lab27.log.theReplayCompletesOfflineWithoutRequestingAnyResource', async () => {
  const { page, bench } = await openReplay();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const requests = [];
  page.on('request', (request) => {
    if (!isShellSessionRead(request)) requests.push(`${request.method()} ${request.url()}`);
  });
  page.on('websocket', (socket) => requests.push(`WebSocket ${socket.url()}`));
  await context.setOffline(true);

  await breakAndFix(page);
  await liveSays(page, 'Simulation complete.');

  assert.deepEqual(requests, [], 'the replay must not even attempt a network request after the page has loaded');
  bench.assertNoBenchCalls();
});

test('lab27.log.leavingABrokenTrialForAnotherOneDoesNotLetThatOnesPassFinishTheReplay', async () => {
  const { page, bench } = await openReplay();
  const done = () => played(page);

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
  bench.assertNoBenchCalls();
  await shot(page, 'lab27-4-a-broken-trial-left-unrepaired-does-not-complete-the-step.png');
});

test('lab27.log.itFinishesOnlyOnceAPassHasBeenBrokenAndRestoredWhicheverWayTheBreakIsUndone', async () => {
  const { page, bench } = await openReplay();
  const done = () => played(page);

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

test('lab27.log.theProfileReadCaseNeverCreditsADispatchAndCanNeverFinishTheReplay', async () => {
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
  assert.equal(await played(page), false, 'the profile read never finishes the replay');
  bench.assertNoBenchCalls();
});

test('lab27.log.theSkillActivationCaseIsLabelledAsAStudioCaseAndMatchesBothTheDispatchAndTheSkill', async () => {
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

test('lab27.log.6.stepsOneToFourWorkByKeyboardAloneWithReducedMotion', async () => {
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

  // 4: Tab to Reset rule and press Enter: the pass is back and the replay is complete.
  await tabTo(page, button(page, 'Reset rule'));
  await page.keyboard.press('Enter');
  assert.equal((await verdict(page)).headline, 'PASS');
  assert.equal(await played(page), true);

  assert.equal(await page.evaluate(() => document.getAnimations().length), 0, 'nothing animates under reduced motion');
  bench.assertNoBenchCalls();
  await shot(page, 'lab27-6-keyboard-with-reduced-motion.png');
});

test('lab27.log.theFramesOwnResetPutsTheReplayBack', async () => {
  const { page, bench } = await openReplay();
  await breakAndFix(page);
  await sim(page).getByRole('radio', { name: 'Studio case: profile read' }).check();

  await button(page, 'Reset ↺').click();

  assert.equal(await sim(page).getByRole('radio', { name: 'Sample try' }).isChecked(), true);
  assert.equal(await position(page), `0 / ${RECORDED_EVENTS}`);
  assert.deepEqual(await tones(page), Array(RECORDED_EVENTS).fill('later'));
  assert.equal((await verdict(page)).state, 'pending');
  assert.equal(await pressed(page, 'Cut before result'), false);
  assert.equal(await pressed(page, 'Require completion'), false);
  await liveSays(page, 'Simulation reset.');
  bench.assertNoBenchCalls();
});

test('lab27.log.theReplayFitsTheManualColumnAndAPhoneWithNoHorizontalScroll', async () => {
  // At 390 px the studio leaves the manual about 190 px beside its rail. A long inline <code> elsewhere in the step (a closed
  // reference drawer) can run wider there, so this is about the simulation: the page does not scroll sideways, the frame stays inside
  // the manual's content box, and nothing inside the frame sticks out of it. The widest states are used: a fail with its long
  // evidence line, and the skill case with its longest chain.
  for (const viewport of [TALL, PHONE]) {
    const wide = await browser.newContext({ viewport });
    try {
      const { page } = await openReplay(wide);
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
          const frame = document.querySelector('.tp').closest('section.sim-frame');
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

test('lab27.log.theReplayHasNoAxeViolationsInAnyStateAtDesktopAndPhoneWidth', async () => {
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
      const result = await window.axe.run(document.querySelector('.tp').closest('section.sim-frame'), {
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
      const { page } = await openReplay(wide);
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

test('lab27.log.finishingTheReplayAtPhoneWidthKeepsTheCompletionChipInsideTheFrame', async () => {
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
    await liveSays(page, 'Simulation complete.');

    const chip = sim(page).locator('.sim-chip');
    assert.equal(squash(await chip.textContent()), '✓ Simulation complete', 'the chip is there, whole, and says so');
    assert.deepEqual(await fit(), { sideways: 0, beyondTheFrame: [] }, 'the frame still fits with the chip in its head');
    bench.assertNoBenchCalls();
    await chip.scrollIntoViewIfNeeded();
    await shot(page, 'lab27-390px-completion-chip-fits-the-frame.png');
  } finally {
    await phone.close();
  }
});

// ── The page ─────────────────────────────────────────────────────────────────

test('lab27.a3.theStudioNamesThePackageVallyCliWhereverItNamesIt', async () => {
  for (const stepIdx of [0, 1, 5]) {
    const page = await openStep(context, studio.base, { lab: 27, stepIdx });
    // textContent, so the text of a closed drawer is read too.
    const text = await page.locator('.manual-inner').evaluate((root) => root.textContent ?? '');
    assert.equal(/@microsoft\/vally(?!-cli)/.test(text), false, `step ${stepIdx + 1} names the package without -cli`);
    if (stepIdx === 0) assert.match(text, /@microsoft\/vally-cli/);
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

// ── Files and the editor ─────────────────────────────────────────────────────

test('lab27.bench.anInsertOrASaveThatIsRefusedSaysWhyBesideTheButton', async (t) => {
  if (benchOnly(t)) return;
  const page = await openStep(context, studio.base, { lab: 27, stepIdx: 1 });
  const unhandled = [];
  page.on('pageerror', (error) => unhandled.push(error.message));
  // The hosted gateway answers like this once a workspace has ended.
  await page.route('**/api/sandbox/file*', (route) => route.request().method() === 'PUT'
    ? route.fulfill({ status: 409, json: { error: 'Start your personal lab workspace first.' } })
    : route.fallback());
  const card = fileCard(page, 'The grader: checks what the agent did');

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

test('lab27.bench.aDelayedSaveFailureDoesNotAppearForAnotherFile', async (t) => {
  if (benchOnly(t)) return;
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

test('lab27.compare.signedOutDecidesEachJobAndKeepsTheHostedBoundary', async () => {
  const page = await openStep(context, studio.base, { lab: 27, stepIdx: 4 });
  const bench = watchBench(page);
  const frame = recording(page);
  const text = () => frame.innerText();
  const left = () => frame.locator('.tp-evidence-progress').innerText();
  assert.match(await text(), /These are real results, recorded on 17 December 2026\. Nothing runs here/);
  assert.doesNotMatch(await text(), /simulated/i);
  assert.match(await text(), /Which of these jobs can the cheaper model do just as well\?/);
  assert.match(await text(), /Look up a fact\s+5\/5, 1\.19 AIC\s+5\/5, 3\.81 AIC/);
  assert.match(await text(), /Review a controller\s+5\/5, 2\.55 AIC\s+5\/5, 9\.94 AIC/);
  assert.match(await text(), /Write unit tests\s+2\/5, 6\.08 AIC\s+4\/5, 10\.95 AIC/);
  assert.match(await left(), /select Show what we would do, and open the other two tabs\. 3 left\./);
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
  if (studio.hosted) assert.equal(await page.getByText('uses credits').count(), 0, 'a hosted studio offers no paid run');
  bench.assertNoBenchCalls();
  await shot(page, 'lab27-compare-frozen.png');
});

test('lab27.compare.keyboard picks and reveal do not finish until the other tabs are visited', async () => {
  const page = await openStep(context, studio.base, { lab: 27, stepIdx: 4 });
  const bench = watchBench(page);
  const frame = recording(page);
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

/** The paid run is offered on the learner's own machine only, and in a closed section. */
async function openLivePanel(page) {
  await page.locator('details.kit-drawer > summary', { hasText: 'Extra: run the three jobs live (uses credits)' }).click();
}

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
  await openLivePanel(page);
  const confirm = page.getByRole('button', { name: 'Confirm live opt-in' });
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
    { line: 'vally eval -e evals/comparisons/t4-models/eval.yaml --runs 3 --model claude-sonnet-5', mode: 'shell' },
    { line: 'vally eval -e evals/comparisons/t4-models/eval.yaml --runs 3 --model claude-sonnet-5', mode: 'shell' },
    { line: 'vally eval -e evals/comparisons/t4-models/eval.yaml --runs 3 --model claude-sonnet-5', mode: 'shell' },
    { line: 'vally eval -e evals/comparisons/t4-models/eval.yaml --runs 3 --model claude-sonnet-5', mode: 'shell' },
    { line: 'vally eval -e evals/comparisons/t4-models/eval.yaml --runs 3 --model claude-sonnet-5', mode: 'shell', liveOptIn: approval },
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
  await openLivePanel(page);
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
  assert.deepEqual(requests, [{ line: 'vally eval -e evals/comparisons/t4-models/eval.yaml --runs 1 --model claude-haiku-5.5', mode: 'shell' }]);
});

test('lab27.compare.formatsOptionalVariantEstimatesLikeTheServer', async (t) => {
  if (benchOnly(t)) return;
  await context.route('**/api/terminal', async (route) => {
    await route.fulfill({ json: { blocks: [{ text: 'Explicit live opt-in is required' }], estimate: { stimuli: 2, runs: 3, models: 3, trials: 18, judgePasses: 0, variants: 2 }, optIn: true, exitCode: 403 } });
  });
  const page = await openStep(context, studio.base, { lab: 27, stepIdx: 4 });
  await openLivePanel(page);
  await page.getByRole('spinbutton', { name: 'Runs' }).fill('3');
  await page.getByRole('button', { name: 'Preview live cost' }).click();
  await page.getByText('2 stimuli × 3 runs × 2 variants (3 model runs) = 18 trials; judge passes: 0. Agent AIC budget: 15. Judge usage is separate.', { exact: true }).waitFor();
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
  await openLivePanel(page);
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
  assert.equal(await page.getByText('vally eval -e evals/comparisons/t4-models/eval.yaml --runs 1 --model claude-haiku-5.5', { exact: true }).count(), 1);
  assert.equal(await preview.isEnabled(), true);
  assert.equal(await confirm.isDisabled(), true);
  await page.getByRole('spinbutton', { name: 'Runs' }).fill('3');
  assert.equal(await page.getByText('Budget status: FAIL', { exact: true }).count(), 1, 'editing after completion also keeps the labelled result');
  assert.equal(await page.getByText('vally eval -e evals/comparisons/t4-models/eval.yaml --runs 1 --model claude-haiku-5.5', { exact: true }).count(), 1);
  assert.deepEqual(requests, [
    { line: 'vally eval -e evals/comparisons/t4-models/eval.yaml --runs 1 --model claude-haiku-5.5', mode: 'shell' },
    { line: 'vally eval -e evals/comparisons/t4-models/eval.yaml --runs 1 --model claude-haiku-5.5', mode: 'shell', liveOptIn: { confirmLive: true, maxAic: 15 } },
  ]);
});

test('lab27.compare.benchRegradesTheFrozenVariantAndVerifyPasses', async (t) => {
  if (benchOnly(t)) return;
  const page = await openStep(context, studio.base, { lab: 27, stepIdx: 4 });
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

// ── Without a workspace: the recording ───────────────────────────────────────

/** The right answers, step by step, and what each recording has to show at the end. */
const RECORDINGS = [
  { key: GRADERS, answers: ['It passes', 'It fails', 'It fails', 'It fails', 'It passes'], shows: [/2\/2 graders passed/, /FAILED \(threshold: 100\.0%\)/, /exit code 1$/] },
  { key: EVAL_SPEC, answers: ['It passes', 'It fails', 'It passes'], shows: [/✓ 1\/1/, /Forbidden agent dispatched: code-reviewer/, /✓ 2\/2/] },
  { key: GUARD, answers: ['It fails', 'It blocks the push', 'It passes', 'It says nothing'], shows: [/Guard not exercised/, /"permissionDecision":"deny"/, /"passed":true/] },
  { key: COST, answers: ['Within budget', 'Over budget'], shows: [/Budget status: PASS/, /Budget status: FAIL/] },
];
const terminalOf = (page) => recording(page).locator('.replay-term');
const pressIn = (page, name) => recording(page).getByRole('button', { name, exact: true }).click();

async function openRecording(stepIdx, from = context) {
  await withoutWorkspace(from);
  const page = await openStep(from, studio.base, { lab: 27, stepIdx });
  return { page, bench: watchBench(page) };
}

for (const [stepIdx, { key, answers, shows }] of RECORDINGS.entries()) {
  test(`lab27.recorded.step${stepIdx + 1}CanBeFinishedWithoutAWorkspaceAndNothingSaysSimulated`, async () => {
    const { page, bench } = await openRecording(stepIdx);
    assert.doesNotMatch(await page.locator('.manual-inner').innerText(), /simulat/i);
    assert.match(await recording(page).locator('.badge').innerText(), /recorded/i);
    assert.equal(await page.locator('.manual').getByRole('button', { name: 'Run it ▸' }).count(), 0, 'no button that would only fail');
    assert.equal(await page.getByRole('button', { name: 'Verify ▸' }).count(), 0);
    assert.match(await page.locator('.verify-card').innerText(), /Finish the exercise above to complete this step\./);

    for (const [index, answer] of answers.entries()) {
      assert.equal(await terminalOf(page).count(), 0, 'nothing is shown before the learner has answered');
      assert.equal((await progress(page))[key], undefined);
      await pressIn(page, answer);
      assert.match(await recording(page).innerText(), /Right\./);
      assert.equal(await terminalOf(page).count(), 1);
      await pressIn(page, index + 1 === answers.length ? 'Show it all ▸' : 'Next ▸');
    }

    const whole = (await terminalOf(page).innerText()).trim();
    for (const expected of shows) assert.match(whole, expected);
    assert.equal((await progress(page))[key], true);
    assert.match(await page.locator('.verify-card').innerText(), /Step complete ✓/);
    bench.assertNoBenchCalls();
    await shot(page, `lab27-recorded-step-${stepIdx + 1}.png`);
  });
}

test('lab27.recorded.aWrongAnswerSaysSoExplainsItAndGoesOn', async () => {
  const { page } = await openRecording(1);

  await pressIn(page, 'It fails');

  assert.match(await recording(page).innerText(), /Not quite\..*The bad agent passed\./s);
  await pressIn(page, 'Next ▸');
  assert.match(await recording(page).innerText(), /2 of 3[\s\S]*Now the file has both cases/);
});

test('lab27.recorded.theKeyboardAloneFinishesItAndFocusStaysInTheRecording', async () => {
  const { page } = await openRecording(1);
  await recording(page).getByRole('button', { name: 'Reset ↺' }).focus();

  for (const [index, answer] of RECORDINGS[1].answers.entries()) {
    await tabTo(page, recording(page).getByRole('button', { name: answer, exact: true }));
    await page.keyboard.press('Enter');
    const next = recording(page).getByRole('button', { name: index === 2 ? 'Show it all ▸' : 'Next ▸', exact: true });
    await tabTo(page, next, { limit: 3 });
    await page.keyboard.press('Space');
  }

  assert.equal((await progress(page))[EVAL_SPEC], true);
  assert.equal(await page.evaluate(() => document.activeElement?.classList.contains('replay')), true, 'focus is on the whole recording, not lost');
});

test('lab27.recorded.oneThatHasBeenStartedStaysWhenAWorkspaceComesUp', async (t) => {
  if (benchOnly(t)) return;
  const { page } = await openRecording(1);
  await pressIn(page, 'It passes');
  await context.unroute('**/api/session/meta');

  await page.getByLabel('Terminal input').fill('help');
  await page.getByLabel('Terminal input').press('Enter');

  const real = page.getByRole('button', { name: 'Run it yourself', exact: true });
  await real.waitFor();
  assert.equal(await real.getAttribute('aria-pressed'), 'false');
  assert.match(await recording(page).innerText(), /1 of 3/, 'the learner is where they were');
  await real.click();
  assert.equal(await recording(page).count(), 0);
  assert.equal(await page.locator('.manual').getByRole('button', { name: 'Run it ▸' }).count(), 3);
});

test('lab27.recorded.fitsTheColumnAndAPhoneWithNoAxeViolationsInAnyState', async () => {
  const axe = require.resolve('axe-core');
  for (const viewport of [TALL, PHONE]) {
    const wide = await browser.newContext({ viewport, bypassCSP: true });
    try {
      for (const [stepIdx, { answers }] of RECORDINGS.entries()) {
        const { page } = await openRecording(stepIdx, wide);
        await page.addScriptTag({ path: axe });
        const check = async (state) => {
          const found = await page.evaluate(async () => {
            const frame = document.querySelector('section.is-recorded');
            const edge = frame.getBoundingClientRect().right;
            const inside = (element) => element.closest('.replay-term') && !element.matches('.replay-term'); // that box scrolls by itself
            const result = await window.axe.run(frame, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] } });
            return {
              page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
              beyondTheFrame: [...frame.querySelectorAll('*')].filter((element) => !inside(element) && element.getBoundingClientRect().right > edge + 1).map((element) => `${element.tagName}.${element.className}`),
              violations: result.violations.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(' ')).join(' | ')}`),
            };
          });
          assert.deepEqual(found, { page: 0, beyondTheFrame: [], violations: [] }, `${viewport.width}px, step ${stepIdx + 1}, ${state}`);
        };
        await check('question');
        for (const [index, answer] of answers.entries()) {
          await pressIn(page, answer);
          if (index === 0) await check('answer');
          await pressIn(page, index + 1 === answers.length ? 'Show it all ▸' : 'Next ▸');
        }
        await check('whole recording');
        await page.close();
      }
    } finally {
      await wide.close();
    }
  }
});

// ── The whole page ───────────────────────────────────────────────────────────

test('lab27.page.hasNoAxeViolationsAndFitsItsColumnInEveryStepAndState', async () => {
  const axe = require.resolve('axe-core');
  for (const viewport of [TALL, PHONE]) {
    for (const workspace of studio.hosted ? [false] : [true, false]) {
      const wide = await browser.newContext({ viewport, bypassCSP: true });
      try {
        let verdict;
        if (!workspace) await withoutWorkspace(wide);
        await wide.route('**/api/verify*', (route) => route.fulfill({ json: verdict }));
        for (let stepIdx = 0; stepIdx < 6; stepIdx += 1) {
          const page = await openStep(wide, studio.base, { lab: 27, stepIdx });
          await page.addScriptTag({ path: axe });
          const check = async (state) => {
            const found = await page.locator('.manual').evaluate(async (manual) => {
              const result = await window.axe.run(manual, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] } });
              return {
                sideways: manual.scrollWidth - manual.clientWidth,
                violations: result.violations.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(' ')).join(' | ')}`),
              };
            });
            assert.deepEqual(found, { sideways: 0, violations: [] }, `${viewport.width}px, ${workspace ? 'a' : 'no'} workspace, step ${stepIdx + 1}, ${state}`);
          };
          await check('as it opens');
          const verify = page.locator('.verify-card').getByRole('button', { name: /^Verify/ });
          for (const [pass, state] of (await verify.count()) ? [[false, 'Verify failed'], [true, 'Verify passed'], [false, 'Verify failed after it had passed']] : []) {
            verdict = { pass, message: 'This is what Verify found, and what to do next.' };
            await verify.click();
            await page.locator(`.verify-msg.${pass ? 'pass' : 'fail'}`).waitFor();
            await check(state);
          }
          await page.locator('.manual').evaluate((manual) => { for (const section of manual.querySelectorAll('details')) section.open = true; });
          await check('every section open');
          await page.close();
        }
      } finally {
        await wide.close();
      }
    }
  }
});

// ── With a workspace: the real tools ─────────────────────────────────────────

/** Press "Run it" on a card and return what the server answered. */
async function runCard(page, label, exitCode) {
  const response = page.waitForResponse((res) => res.url().endsWith('/api/terminal') && res.request().method() === 'POST', { timeout: 240_000 });
  await cmdCard(page, label).getByRole('button', { name: 'Run it ▸', exact: true }).click();
  const result = await (await response).json();
  const text = result.blocks.map((block) => block.text).join('\n');
  assert.equal(result.exitCode, exitCode, text);
  assert.equal(result.blocks.some((block) => block.sim === true), false, 'real output is never badged SIM');
  return text;
}

async function verified(page, key, message) {
  await page.locator('.verify-card').getByRole('button', { name: 'Verify ▸', exact: true }).click();
  await page.locator('.verify-msg.pass').waitFor();
  assert.match(await page.locator('.verify-msg.pass').innerText(), message);
  assert.equal((await progress(page))[key], true);
}

test('lab27.real.step1OpensOnTheRealVallyAndOneClickGradesTheFiveAnswers', async (t) => {
  if (benchOnly(t)) return;
  const page = await openStep(context, studio.base, { lab: 27, stepIdx: 0 });
  await page.getByRole('button', { name: 'Run it yourself', exact: true }).waitFor();
  assert.doesNotMatch(await page.locator('.manual-inner').innerText(), /simulat|optional/i);

  const printed = await runCard(page, 'Check the five saved answers', 1);

  assert.deepEqual([...printed.matchAll(/\| (PASSED|FAILED)/g)].map((match) => match[1]), ['PASSED', 'FAILED', 'FAILED', 'FAILED', 'PASSED']);
  await verified(page, GRADERS, /^2 answers passed and 3 failed/);
  await shot(page, 'lab27-real-step-1.png');
});

test('lab27.real.step2CatchesTheBadAgentOnlyOnceTheFileHasBothCases', async (t) => {
  if (benchOnly(t)) return;
  const page = await openStep(context, studio.base, { lab: 27, stepIdx: 1 });
  const insert = async (label) => {
    const card = fileCard(page, label);
    await card.getByRole('button', { name: 'Insert for me ▸', exact: true }).click();
    await card.getByRole('button', { name: 'Written ✓', exact: true }).waitFor();
  };
  for (const label of ['The grader: checks what the agent did', 'The project file: tells Vally where evals are', 'The eval file, with case 1 only']) await insert(label);

  assert.match(await runCard(page, 'Run case 1', 0), /✓ 1\/1/);
  await insert('The eval file, with both cases');
  assert.match(await runCard(page, 'Run both cases', 1), /Forbidden agent dispatched: code-reviewer/);
  await insert('Both cases, and a better agent');
  assert.match(await runCard(page, 'Run both cases again', 0), /✓ 2\/2/);

  await verified(page, EVAL_SPEC, /With one case, the bad agent got through\./);
  await shot(page, 'lab27-real-step-2.png');
});

test('lab27.real.step3FindsTheProofAndThenTheGuardsGap', async (t) => {
  if (benchOnly(t)) return;
  const page = await openStep(context, studio.base, { lab: 27, stepIdx: 2 });

  assert.match(await runCard(page, 'Grade the try before the guard has run', 0), /"passed":false.*Guard not exercised/);
  assert.match(await runCard(page, 'Show the guard a push', 0), /"permissionDecision":"deny"/);
  assert.match(await runCard(page, 'Grade the same try again', 0), /"passed":true/);
  assert.equal(await runCard(page, 'Show the guard the other spelling', 0), 'exit code 0');

  await verified(page, GUARD, /The guard blocked the push/);
  await shot(page, 'lab27-real-step-3.png');
});

test('lab27.real.step4PassesOneBudgetAndFailsALowerOne', async (t) => {
  if (benchOnly(t)) return;
  const page = await openStep(context, studio.base, { lab: 27, stepIdx: 3 });

  assert.match(await runCard(page, 'A budget of 5 AIC', 0), /2\.93 AIC \| Budget status: PASS/);
  assert.match(await runCard(page, 'A budget of 2 AIC', 1), /2\.93 AIC \| Budget status: FAIL/);

  await verified(page, COST, /The run fit one budget and went over a lower one\./);
  await shot(page, 'lab27-real-step-4.png');
});

// ── How much there is to read ────────────────────────────────────────────────

test('lab27.page.everyStepExplainsItselfAndNoneIsAWallOfText', async () => {
  // In December a step had 996 words, and then, after a limit of 250, about 30 that explained anything. Both were wrong.
  for (const workspace of studio.hosted ? [false] : [true, false]) {
    const from = await browser.newContext({ viewport: TALL });
    try {
      if (!workspace) await withoutWorkspace(from);
      for (let stepIdx = 0; stepIdx < 6; stepIdx += 1) {
        const page = await openStep(from, studio.base, { lab: 27, stepIdx });
        if (workspace && stepIdx < 4) await page.getByRole('button', { name: 'Run it yourself', exact: true }).waitFor();
        const words = await page.locator('.manual-inner').evaluate((root) => {
          const count = (text) => text.split(/\s+/).filter(Boolean).length;
          const explains = [...root.querySelectorAll('p, li')].filter((element) => !element.closest('section.sim-frame, details, .snippet, .quiz, .verify-card') && !(element.matches('p') && element.closest('li')));
          return { all: count(root.innerText), explains: explains.reduce((sum, element) => sum + count(element.innerText), 0) };
        });
        assert.ok(words.explains >= 100, `step ${stepIdx + 1} explains itself in ${words.explains} words`);
        assert.ok(words.all <= 650, `step ${stepIdx + 1} shows ${words.all} words`);
        await page.close();
      }
    } finally {
      await from.close();
    }
  }
});
