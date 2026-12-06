// Lab 23 acceptance tests, Loop A. The browser runner (A1) and the figure (A2) run signed out and must never reach the bench
// (`assertNoBenchCalls`). The bench-fidelity checks (A3) drive the real bench terminal and are skipped against a hosted studio.
// Build first: cd lab-studio && npm run build
// Run:  LAB_STUDIO_QA_SCRATCH=<scratch dir> node --test --test-concurrency=1 tests/labs/studio-sim-lab23.mjs
// Playwright comes from node/ or LAB_STUDIO_QA_PLAYWRIGHT_MODULE. LAB_STUDIO_QA_SCREENSHOT_DIR is where `shot` writes.
// With STUDIO_URL set the same file runs, unchanged, against that studio and skips every check that needs its bench terminal.
import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, test } from 'node:test';
import { launchBrowser, openStep, progress, resetSandbox, shot, startStudio, watchBench } from './helpers/studio-sim.mjs';

const LAB = 23;
const OVERLAY_STEP = 0;
const RUNNER_STEP = 1;
const RUN_ID = '7996baf9';
const STATE_PATH = `.specify/workflows/runs/${RUN_ID}/state.json`;
const OVERLAY_PATH = '.specify/workflows/overlays/speckit/contoso-stages.yml';
/** Epic, three gates approved, then tasks, implement and qa-review: the run stands at review-qa with its gate asking. */
const TO_REVIEW_QA = ['Run next step', 'Approve', 'Run next step', 'Approve', 'Run next step', 'Approve', 'Run next step', 'Run next step', 'Run next step'];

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

const squash = (value) => value.replace(/\s+/g, ' ').trim();
const button = (page, name) => page.getByRole('button', { name, exact: true });
const click = (page, name) => button(page, name).click();
const rawStateText = async (page) => (await page.locator('[data-wfr="state-json"]').textContent()) ?? '';
const rawStateJson = async (page) => JSON.parse(await rawStateText(page));
const openStateDrawer = async (page) => {
  const drawer = page.locator('.wfr-state details', { hasText: 'Full virtual state.json' });
  if ((await drawer.getAttribute('open')) === null) {
    await drawer.locator('summary').click();
  }
};
const stateText = async (page) => {
  await openStateDrawer(page);
  return page.locator('[data-wfr="state-json"]').innerText();
};
const stateJson = async (page) => JSON.parse(await stateText(page));
/** The diff rows as text, lower-cased: the stylesheet shows "changed" and "unchanged" in capitals, and innerText follows it. */
const diffRows = async (page) => (await page.locator('.wfr-diff li').allInnerTexts()).map((row) => squash(row).toLowerCase());
const qaText = async (page) => squash(await page.locator('.wfr-qa').innerText());
const stepRow = (page, id) =>
  page.locator('.wfr-step', { has: page.locator('code.wfr-id', { hasText: new RegExp(`^${id}$`) }) });

/** True, after marking the test skipped, when the studio is a hosted one: its bench terminal is never driven. */
function benchOnly(t) {
  if (!studio.hosted) return false;
  t.skip('a bench-terminal check, skipped against a hosted studio');
  return true;
}

/** The runner step, signed out, with a watcher on the bench: the rehearsal must never reach it. */
async function openRunner(ctx = context) {
  const page = await openStep(ctx, studio.base, { lab: LAB, stepIdx: RUNNER_STEP });
  return { page, bench: watchBench(page) };
}

async function toReviewQa(page) {
  for (const name of TO_REVIEW_QA) await click(page, name);
}

/** The whole runner on screen at once, for the evidence screenshot: the manual scrolls inside the page, so make the page tall. */
async function evidence(page, name) {
  await page.setViewportSize({ width: 1440, height: 2700 });
  await shot(page, name);
}

// ── A1: the workflow runner, signed out ──────────────────────────────────────

test('a1.1.approveTheFirstThreeGatesAndRejectReviewQa.parksTheRunWithTheSameRunIdStepIndexAndChoiceReject', async () => {
  const { page, bench } = await openRunner();
  assert.match(await page.locator('.wfr-run').innerText(), new RegExp(RUN_ID));
  assert.match(await page.locator('.wfr-run').innerText(), /Cap course enrollment at the course capacity/);

  // The runner stops at each of the four gates, and a gate that is asking is answered, never skipped.
  const stops = [];
  for (const name of TO_REVIEW_QA) {
    await click(page, name);
    const asking = page.getByRole('group', { name: /Gate .* is asking/ });
    if (await asking.count()) stops.push((await asking.innerText()).split('\n')[0].replace(/ is asking$/, '').replace(/^Gate /, ''));
  }
  assert.deepEqual(stops, ['review-epic', 'review-spec', 'review-plan', 'review-qa']);
  const qaTop = await page.locator('.wfr-qa').evaluate((el) => el.getBoundingClientRect().top);
  const gateTop = await page.getByRole('group', { name: 'Gate review-qa is asking' }).evaluate((el) => el.getBoundingClientRect().top);
  assert.ok(qaTop < gateTop, 'QA verdict and decisive evidence appear above the Approve / Reject decision');
  assert.equal((await stateJson(page)).status, 'running');

  await click(page, 'Reject');
  const state = await stateJson(page);
  assert.equal(state.run_id, RUN_ID);
  assert.equal(state.status, 'paused');
  assert.equal(state.current_step_index, 9);
  assert.equal(state.current_step_id, 'review-qa');
  assert.equal(state.step_results['review-qa'].output.choice, 'reject');
  assert.match(await stateText(page), /"choice": "reject"/);
  assert.deepEqual(await diffRows(page), [
    'status: running → paused changed',
    'current_step_id: review-qa unchanged',
    'current_step_index: 9 unchanged',
    'choice: approve (review-plan) → reject (review-qa) changed',
  ]);
  assert.match(await stepRow(page, 'review-qa').innerText(), /paused here/);
  assert.deepEqual(await progress(page), {}, 'the runner completes nothing by itself: the quiz completes the step');
  bench.assertNoBenchCalls();
  await evidence(page, 'lab23-a1-1-reject-review-qa-parks-the-run.png');
});

test('a1.2.applyTheSampleFixAndRefreshQa.changesTheQaArtifactAndNotTheRunPosition', async () => {
  const { page, bench } = await openRunner();
  await toReviewQa(page);
  await click(page, 'Reject');
  const qaBefore = await qaText(page);
  const stateBefore = await stateText(page);
  assert.match(qaBefore, /Verdict: reject/);
  assert.match(qaBefore, /Unmet 1/);
  assert.match(qaBefore, /Unverified 1/);

  await click(page, 'Apply the sample fix');
  assert.equal(await stateText(page), stateBefore, 'the fix is outside the run, so state.json is untouched');
  assert.match(await qaText(page), /still describes the old work/);
  assert.match(await qaText(page), /Verdict: reject/, 'the artifact does not change until QA runs again');

  await click(page, 'Refresh QA');
  const qaAfter = await qaText(page);
  assert.notEqual(qaAfter, qaBefore, 'the QA artifact changes');
  assert.match(qaAfter, /Verdict: approve/);
  assert.match(qaAfter, /QA run 2/);
  assert.equal(await stateText(page), stateBefore, 'state.json is byte for byte the same');
  const state = await stateJson(page);
  assert.equal(state.current_step_id, 'review-qa');
  assert.equal(state.current_step_index, 9);
  assert.equal(state.status, 'paused');
  assert.deepEqual(
    (await diffRows(page)).map((row) => row.endsWith(' unchanged')),
    [true, true, true, true],
    'every watched field is unchanged by the work outside the run',
  );
  assert.match(await stepRow(page, 'review-qa').innerText(), /paused here/);
  bench.assertNoBenchCalls();
  await evidence(page, 'lab23-a1-2-fix-and-refresh-qa.png');
});

test('a1.3.resume.showsTheSameUnansweredGateAndNeverApprovesForTheLearner', async () => {
  const { page, bench } = await openRunner();
  await toReviewQa(page);
  await click(page, 'Reject');
  await click(page, 'Apply the sample fix');
  await click(page, 'Refresh QA');

  await click(page, 'Resume');
  await page.getByRole('group', { name: 'Gate review-qa is asking' }).waitFor();
  let state = await stateJson(page);
  assert.equal(state.run_id, RUN_ID);
  assert.equal(state.current_step_id, 'review-qa');
  assert.equal(state.current_step_index, 9);
  assert.notEqual(state.status, 'completed', 'resume never approves for the learner');
  assert.equal(await button(page, 'Approve').isVisible(), true);
  assert.equal(await button(page, 'Reject').isVisible(), true);
  assert.equal(await button(page, 'Resume').count(), 0, 'the gate is asking again: there is nothing to resume');
  assert.match(await stepRow(page, 'review-qa').innerText(), /asking you/);
  await evidence(page, 'lab23-a1-3-resume-asks-the-same-gate.png');

  // Rejecting again re-parks the run on the same gate.
  await click(page, 'Reject');
  state = await stateJson(page);
  assert.deepEqual([state.status, state.current_step_id, state.current_step_index], ['paused', 'review-qa', 9]);

  // Resume once more and approve: the virtual state completes.
  await click(page, 'Resume');
  await click(page, 'Approve');
  state = await stateJson(page);
  assert.deepEqual([state.status, state.current_step_id, state.current_step_index], ['completed', 'review-qa', 9]);
  assert.equal(state.step_results['review-qa'].output.choice, 'approve');
  assert.match(await page.locator('.wfr').innerText(), /Run completed/);
  assert.deepEqual(await progress(page), {}, 'finishing the run completes nothing: the quiz completes the step');
  bench.assertNoBenchCalls();
  await evidence(page, 'lab23-a1-3-completed.png');
});

test('a1.3.earlyResume.isAllowedAndShowsTheUnchangedEvidence', async () => {
  const { page, bench } = await openRunner();
  await toReviewQa(page);
  await click(page, 'Reject');
  const qaBefore = await qaText(page);

  await click(page, 'Resume');
  await page.getByRole('group', { name: 'Gate review-qa is asking' }).waitFor();

  assert.equal(await qaText(page), qaBefore, 'no fix and no refresh: the evidence is exactly what it was');
  assert.match(await qaText(page), /Verdict: reject/);
  assert.match((await stateJson(page)).status, /running/);
  bench.assertNoBenchCalls();
});

test('a1.4.resetThenRejectReviewEpic.parksTheRunAtReviewEpicAndDoesNotSkipIt', async () => {
  const { page, bench } = await openRunner();
  await toReviewQa(page);
  await click(page, 'Reject');
  await page.locator('.sim-reset').click();
  await button(page, 'Run next step').waitFor();
  assert.equal(await page.locator('[data-wfr="state-json"]').count(), 0, 'Reset takes the run, and its state.json, away');
  assert.deepEqual(await progress(page), {}, 'Reset never touches progress');

  await click(page, 'Run next step');
  await click(page, 'Reject');
  const state = await stateJson(page);
  assert.deepEqual([state.status, state.current_step_id, state.current_step_index], ['paused', 'review-epic', 1]);
  assert.match(await stepRow(page, 'review-epic').innerText(), /paused here/);
  assert.doesNotMatch(await stepRow(page, 'specify').innerText(), /done|next|asking/);
  assert.equal(await page.locator('.wfr-step', { hasText: '✓ done' }).count(), 1, 'only epic is done: nothing after the gate ran');
  assert.deepEqual(Object.keys(state.step_results), ['review-epic']);
  bench.assertNoBenchCalls();
  await evidence(page, 'lab23-a1-4-reject-review-epic.png');
});

test('a1.4.rejectingABaseGate.failsTheRunBecauseItsDefaultPolicyIsAbort', async () => {
  const { page, bench } = await openRunner();
  for (const name of ['Run next step', 'Approve', 'Run next step', 'Reject']) await click(page, name);

  const state = await stateJson(page);
  assert.deepEqual([state.status, state.current_step_id, state.current_step_index], ['failed', 'review-spec', 3]);
  assert.match(state.error, /review-spec/);
  assert.match(await page.locator('.wfr').innerText(), /Run failed at review-spec/);
  assert.equal(await page.locator('.wfr-act button').count(), 0, 'a failed run offers no control: Reset starts over');
  bench.assertNoBenchCalls();
});

test('a1.5.theRunnerWorksByKeyboardAloneWithReducedMotionAndEveryStateIsReadableAsText', async () => {
  const quiet = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
  try {
    const { page, bench } = await openRunner(quiet);
    assert.equal(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches), true);
    /** Where keyboard focus is: its text, its role and, for a group, the name it takes from its heading. */
    const active = () =>
      page.evaluate(() => {
        const el = document.activeElement;
        const labelId = el?.getAttribute('aria-labelledby');
        return {
          role: el?.getAttribute('role'),
          text: (el?.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40),
          label: labelId ? document.getElementById(labelId)?.textContent.trim().replace(/\s+/g, ' ') : null,
        };
      });
    const key = (name) => page.keyboard.press(name);
    const announced = (text) =>
      page.waitForFunction((expected) => document.querySelector('.sim-live')?.textContent.includes(expected), text);
    const focusedText = async () => (await active()).text;

    // Tab from the top of the page until the frame's own Reset is reached. From there on: Tab, Shift+Tab, Enter and Space only.
    for (let presses = 0; presses < 400 && !(await page.evaluate(() => document.activeElement?.classList.contains('sim-reset'))); presses += 1) {
      await key('Tab');
    }
    await key('Tab');
    assert.equal(await focusedText(), 'Run next step');
    await key('Enter');
    await announced('Stopped at gate review-epic');
    assert.deepEqual(await active(), { role: 'group', text: (await active()).text, label: 'Gate review-epic is asking' });

    // The first three gates: Tab to Approve, Space presses it, focus lands on Run next step, Enter runs the next command.
    for (const gate of ['review-epic', 'review-spec', 'review-plan']) {
      await key('Tab');
      assert.equal(await focusedText(), 'Approve', `${gate}: Tab reaches Approve first`);
      await key('Space');
      await announced(`Approved ${gate}`);
      assert.equal(await focusedText(), 'Run next step', `${gate}: focus follows the run to its next decision`);
      await key('Enter');
    }
    await key('Enter');
    await key('Enter');
    await announced('Stopped at gate review-qa');
    assert.equal((await active()).label, 'Gate review-qa is asking');

    // Reject review-qa: Tab to Approve, Tab to Reject, Enter. Focus moves to the paused card, and Tab reaches Resume first.
    await key('Tab');
    await key('Tab');
    assert.equal(await focusedText(), 'Reject');
    await key('Enter');
    await announced('Rejected review-qa');
    const parked = await rawStateJson(page);
    assert.deepEqual([parked.status, parked.current_step_id, parked.current_step_index], ['paused', 'review-qa', 9]);
    const parkedText = await rawStateText(page);
    await key('Tab');
    assert.equal(await focusedText(), 'Resume');
    await key('Tab');
    assert.equal(await focusedText(), 'Apply the sample fix');
    await key('Enter');
    await announced('Applied the sample fix');
    assert.equal(await focusedText(), 'Apply the sample fix', 'a used one-shot control keeps focus, so the keyboard is not dropped');
    await key('Tab');
    assert.equal(await focusedText(), 'Refresh QA');
    await key('Enter');
    await announced('Refreshed QA');
    assert.match(await qaText(page), /Verdict: approve/);
    assert.equal(await rawStateText(page), parkedText, 'the work outside the run left state.json byte for byte as it was');

    // Shift+Tab back to Resume. The same gate asks again, and focus goes to it.
    await key('Shift+Tab');
    await key('Shift+Tab');
    assert.equal(await focusedText(), 'Resume');
    await key('Enter');
    await announced('Resumed run');
    assert.equal((await active()).label, 'Gate review-qa is asking');
    const resumed = await rawStateJson(page);
    assert.deepEqual([resumed.status, resumed.current_step_id, resumed.current_step_index], ['running', 'review-qa', 9]);
    await key('Tab');
    assert.equal(await focusedText(), 'Approve');
    await key('Enter');
    await announced('The run is completed');
    assert.equal((await rawStateJson(page)).status, 'completed');

    // Tab to Full virtual state.json and open it by keyboard so the full JSON is also verified as visible text.
    for (let presses = 0; presses < 20 && (await focusedText()) !== 'Full virtual state.json'; presses += 1) {
      await key('Tab');
    }
    assert.equal(await focusedText(), 'Full virtual state.json');
    await key('Enter');
    assert.equal(await page.locator('[data-wfr="state-json"]').isVisible(), true);
    assert.equal(JSON.parse(await page.locator('[data-wfr="state-json"]').innerText()).status, 'completed');

    // Every state above is text in the page, and nothing animates under reduced motion.
    const text = (await page.locator('.wfr').innerText()).toLowerCase();
    for (const word of ['completed', 'review-qa', 'unchanged', 'verdict: approve', 'run completed']) {
      assert.ok(text.includes(word), `the page says "${word}" in words`);
    }
    assert.equal(await page.evaluate(() => document.getAnimations().length), 0, 'nothing animates under prefers-reduced-motion');
    bench.assertNoBenchCalls();
    await evidence(page, 'lab23-a1-5-keyboard-reduced-motion.png');
  } finally {
    await quiet.close();
  }
});

test('a1.layout.theRunnerNeverOverflowsHorizontallyAtTheManualColumnOrAt390x844', async () => {
  for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
    const narrow = await browser.newContext({ viewport });
    try {
      const { page, bench } = await openRunner(narrow);
      const overflow = () =>
        page.evaluate(() => {
          const frame = document.querySelector('.sim-frame');
          const wide = [...document.querySelectorAll('.wfr, .wfr *')].filter((el) => el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX === 'visible');
          return {
            page: document.documentElement.scrollWidth - innerWidth,
            frame: frame.scrollWidth - frame.clientWidth,
            wide: wide.map((el) => `${el.tagName}.${el.className}`),
          };
        });
      assert.deepEqual(await overflow(), { page: 0, frame: 0, wide: [] }, `initial at ${viewport.width}`);
      await toReviewQa(page);
      await click(page, 'Reject');
      await click(page, 'Apply the sample fix');
      await click(page, 'Refresh QA');
      assert.deepEqual(await overflow(), { page: 0, frame: 0, wide: [] }, `parked, fixed and refreshed at ${viewport.width}`);
      bench.assertNoBenchCalls();
    } finally {
      await narrow.close();
    }
  }
});

test('a1.quiz.askingWhatStaysUnchangedOnResumeCompletesTheStepByItsQuizAfterTheRunner', async () => {
  const { page, bench } = await openRunner();
  const frameAt = await page.locator('.sim-frame').evaluate((el) => el.getBoundingClientRect().top);
  const quizAt = await page.locator('.quiz').evaluate((el) => el.getBoundingClientRect().top);
  assert.ok(quizAt > frameAt, 'the quiz comes after the runner');
  assert.match(await page.locator('.quiz .quiz-q').innerText(), /What stays unchanged\?/);

  const options = page.locator('.quiz input[type=radio]');
  assert.equal(await options.count(), 3);
  await options.nth(0).check();
  await button(page, 'Check answer ▸').click();
  await page.locator('.quiz-result.no').waitFor();
  assert.equal((await progress(page))['lab23/caveats'], undefined, 'a wrong answer completes nothing');

  await options.nth(2).check();
  await button(page, 'Check answer ▸').click();
  await page.locator('.quiz-result.ok').waitFor();
  assert.equal((await progress(page))['lab23/caveats'], true, 'the right answer completes the step');
  bench.assertNoBenchCalls();
  await shot(page, 'lab23-a1-quiz-after-the-runner.png');
});

// ── A2: the lab's animated figure, with Enlarge ──────────────────────────────

test('a2.figure.sitsAfterThePrivilegeNoteAndEnlargeEscAndTheTextDescriptionAllWork', async () => {
  const page = await openStep(context, studio.base, { lab: LAB, stepIdx: OVERLAY_STEP });
  const bench = watchBench(page);
  const figure = page.locator('figure.kit-figure');
  assert.equal(await figure.count(), 1);
  assert.match(await page.locator('.manual .note').first().innerText(), /^Privilege and admin boundary\./);
  assert.equal(await page.locator('.manual .note + figure.kit-figure').count(), 1, 'the figure comes straight after the privilege note');
  assert.match(await figure.locator('figcaption').innerText(), /The 10-step overlaid workflow, the gate pause in state\.json, and the reject–fix–resume loop\./);

  await figure.scrollIntoViewIfNeeded();
  const image = figure.locator('img').first();
  await page.waitForFunction((el) => el.complete && el.naturalWidth > 0, await image.elementHandle());
  assert.match((await image.getAttribute('alt')) ?? '', /Lab 23 live execution capture/);

  const enlarge = button(page, 'Enlarge ⤢');
  await enlarge.click();
  const dialog = page.locator('dialog.kit-dialog');
  await dialog.waitFor({ state: 'visible' });
  assert.equal(await dialog.evaluate((el) => el.open), true);
  assert.match(await dialog.locator('.kit-dialog-title').innerText(), /Lab 23 live execution capture/);
  await shot(page, 'lab23-a2-figure-enlarged.png');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('dialog.kit-dialog')?.open);
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Enlarge ⤢', 'focus returns to the Enlarge button');

  await figure.locator('details.kit-figure-desc summary').click();
  assert.match(await figure.locator('details.kit-figure-desc p').innerText(), /10-step overlaid workflow \(epic, review-epic, specify/);
  bench.assertNoBenchCalls();
  await shot(page, 'lab23-a2-figure-in-the-step.png');
});

// ── A3: the bench replay, local only ─────────────────────────────────────────

/** Open the bench terminal, clear its welcome banner so only this card's output is on screen, and return the step's Cmd card. */
async function benchCmd(page) {
  await page.getByRole('button', { name: 'Terminal', exact: true }).click();
  await page.getByLabel('Terminal input').fill('clear');
  await page.getByLabel('Terminal input').press('Enter');
  await page.waitForFunction(() => document.querySelectorAll('.terminal .term-line, .terminal .term-cmd').length === 0);
  return page.locator('.manual .snippet').filter({ has: page.getByRole('button', { name: 'Run it ▸', exact: true }) });
}

const overlayCard = (page) =>
  page.locator('.manual .snippet').filter({ has: page.locator('.snippet-head span').filter({ hasText: new RegExp(`^${OVERLAY_PATH.replace(/\./g, '\\.')}$`) }) });

async function workspaceFile(file) {
  const response = await context.request.get(`${studio.base}/api/sandbox/file`, { params: { path: file } });
  return response;
}

test('a3.benchReplay.theCmdRunsCleanlyResumeReturnsPausedAndVerifyPassesOnTheInsertedCard', async (t) => {
  if (benchOnly(t)) return;
  const page = await openStep(context, studio.base, { lab: LAB, stepIdx: OVERLAY_STEP });
  const card = overlayCard(page);
  await card.getByRole('button', { name: 'Insert for me ▸', exact: true }).click();
  await card.getByRole('button', { name: 'Written ✓', exact: true }).waitFor();

  const cmd = await benchCmd(page);
  await cmd.getByRole('button', { name: 'Run it ▸', exact: true }).click();
  await page.locator('.terminal .term-line', { hasText: 'is where a gate is answered' }).first().waitFor();

  assert.equal(await page.locator('.terminal .term-line.error').count(), 0, 'the Cmd runs cleanly: no error lines');
  const terminal = squash(await page.locator('.terminal .term-scroll').innerText());
  assert.match(terminal, /✓ Resolved speckit: 10 steps, 4 from project:contoso-stages/);
  assert.match(terminal, /Status: paused \| Run ID: 7996baf9 \(stopped at gate review-qa/);
  assert.match(terminal, /Gate review-qa ran again\. With no interactive terminal it returned PAUSED instead of prompting\./);
  assert.match(terminal, /The browser runner in this lab is where a gate is answered\./);
  assert.doesNotMatch(terminal, /approved|completed|--approve|--answer|--choice/i, 'resume answers nothing and invents no flag');
  assert.equal(await page.locator('.terminal .term-line:not(:has(.sim-tag))').count(), 0, 'every line is badged simulated');

  const saved = await workspaceFile(STATE_PATH);
  assert.equal(saved.status(), 200);
  const content = (await saved.json()).content;
  assert.match(content, /"status": "paused"/);
  assert.equal(JSON.parse(content).current_step_id, 'review-qa');
  assert.doesNotMatch(content, /completed/);

  await page.locator('.verify-card').getByRole('button', { name: 'Verify ▸', exact: true }).click();
  await page.locator('.verify-msg.pass').waitFor();
  assert.match(await page.locator('.verify-msg.pass').innerText(), /Workflow overlay verified/);
  assert.equal((await progress(page))['lab23/overlay'], true);
  await shot(page, 'lab23-a3-bench-replay.png');
});

test('a3.benchRework.resolvePassesRunRefusesAndWritesNoRunState', async (t) => {
  if (benchOnly(t)) return;
  const page = await openStep(context, studio.base, { lab: LAB, stepIdx: OVERLAY_STEP });
  const card = overlayCard(page);
  await card.getByRole('button', { name: 'Insert for me ▸', exact: true }).click();
  await card.getByRole('button', { name: 'Written ✓', exact: true }).waitFor();
  const original = (await (await workspaceFile(OVERLAY_PATH)).json()).content;
  const edited = original.replace('on_reject: retry', 'on_reject: rework');
  assert.notEqual(edited, original);
  const put = await context.request.put(`${studio.base}/api/sandbox/file`, {
    headers: { Origin: studio.base },
    data: { path: OVERLAY_PATH, content: edited },
  });
  assert.equal(put.status(), 200);

  const cmd = await benchCmd(page);
  await cmd.getByRole('button', { name: 'Run it ▸', exact: true }).click();
  await page.waitForFunction(() => [...document.querySelectorAll('.terminal .term-line.error')]
    .filter((line) => line.textContent.includes("run '7996baf9' not found")).length === 2);

  const terminal = squash(await page.locator('.terminal .term-scroll').innerText());
  assert.match(terminal, /✓ Resolved speckit: 10 steps, 4 from project:contoso-stages/, 'resolve passes: it checks anchors only');
  assert.doesNotMatch(terminal, /Lab Studio checks it at both/, 'the old early-warning heads-up is gone');
  assert.equal(await page.locator('.terminal .term-line.error', { hasText: "(found 'rework')" }).count(), 1, 'only run refuses the value');
  assert.equal((await workspaceFile(STATE_PATH)).status(), 404, 'a refused run writes no state');
  await shot(page, 'lab23-a3-bench-rework-resolve-passes-run-refuses.png');
});

// The same edit with the quotes YAML allows: "rework" and rework are one value to YAML, so the bench's run and the step's Verify
// must refuse the quoted one exactly as they refuse the bare one, while resolve (anchors only) still passes it. The learner edits
// the gate the run parks on, review-qa, and the first gate still says retry, which a check that cannot read quotes never noticed.
test('a3.benchQuotedRework.resolvePassesRunAndVerifyRefuseAndNoRunStateIsWritten', async (t) => {
  if (benchOnly(t)) return;
  const page = await openStep(context, studio.base, { lab: LAB, stepIdx: OVERLAY_STEP });
  const card = overlayCard(page);
  await card.getByRole('button', { name: 'Insert for me ▸', exact: true }).click();
  await card.getByRole('button', { name: 'Written ✓', exact: true }).waitFor();
  const original = (await (await workspaceFile(OVERLAY_PATH)).json()).content;
  const retry = 'on_reject: retry';
  const lastGate = original.lastIndexOf(retry);
  assert.ok(lastGate > original.indexOf(retry), 'the card has two gates');
  const edited = `${original.slice(0, lastGate)}on_reject: "rework"${original.slice(lastGate + retry.length)}`;
  const put = await context.request.put(`${studio.base}/api/sandbox/file`, {
    headers: { Origin: studio.base },
    data: { path: OVERLAY_PATH, content: edited },
  });
  assert.equal(put.status(), 200);

  const cmd = await benchCmd(page);
  await cmd.getByRole('button', { name: 'Run it ▸', exact: true }).click();
  // All four lines are typed, then the Cmd is idle again: whatever they printed, so a refused edit and an accepted one both finish.
  await page.waitForFunction(() => document.querySelectorAll('.terminal .term-cmd').length === 4);
  await page.waitForFunction(() => {
    const runIt = [...document.querySelectorAll('.manual .snippet button')].find((b) => b.textContent.trim() === 'Run it ▸');
    return runIt !== undefined && !runIt.disabled;
  });

  const terminal = squash(await page.locator('.terminal .term-scroll').innerText());
  assert.match(terminal, /✓ Resolved speckit: 10 steps, 4 from project:contoso-stages/, 'resolve passes: it checks anchors only');
  assert.equal(await page.locator('.terminal .term-line.error', { hasText: "(found 'rework')" }).count(), 1, 'run refuses the quoted value as it refuses the bare one');
  assert.equal(await page.locator('.terminal .term-line', { hasText: 'Status: paused' }).count(), 0, 'no run is parked');
  assert.equal(await page.locator('.terminal .term-line.error', { hasText: "run '7996baf9' not found" }).count(), 2, 'status and resume find no run');
  assert.equal((await workspaceFile(STATE_PATH)).status(), 404, 'a refused run writes no state');

  await page.locator('.verify-card').getByRole('button', { name: 'Verify ▸', exact: true }).click();
  await page.locator('.verify-msg.fail').waitFor();
  assert.match(await page.locator('.verify-msg.fail').innerText(), /found 'rework'/);
  assert.equal((await progress(page))['lab23/overlay'], undefined, 'a refused overlay must not complete the step');
  await shot(page, 'lab23-a3-bench-quoted-rework-refused-by-run-and-verify.png');
});
