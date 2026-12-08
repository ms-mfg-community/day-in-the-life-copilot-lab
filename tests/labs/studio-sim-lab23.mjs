// Lab 23 acceptance tests, Loops A and B. The browser runner (A1), the figure (A2), the declare-then-place map (B1) and the "Try a
// broken overlay" drill (B2) run signed out and must never reach the bench (`assertNoBenchCalls`). The bench-fidelity checks (A3)
// drive the real bench terminal, through the step's one bench drawer, and are skipped against a hosted studio.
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

test('a1.0.beforeTheFirstClickTheQaSlotAndTheRunPositionSayWhatThereIsToCompare', async () => {
  const { page, bench } = await openRunner();

  assert.equal(await page.locator('.wfr-qa:visible').count(), 1, 'the QA slot is on screen before the first click');
  assert.equal(
    squash(await page.locator('.wfr-qa').innerText()),
    'No QA evidence or run position recorded yet; epic is next. Compare again at review-qa.',
  );
  assert.deepEqual(await page.locator('.wfr-steps [aria-current="step"]:visible .wfr-id').allInnerTexts(), ['epic']);
  assert.match(await stepRow(page, 'epic').innerText(), /next/);
  assert.match(await page.locator('.wfr-state').innerText(), /Not created yet/);
  assert.equal(await page.locator('[data-wfr="state-json"]').count(), 0, 'no run position is recorded yet');
  assert.deepEqual(await progress(page), {});

  await click(page, 'Run next step');
  assert.equal(await page.locator('.wfr-qa').count(), 0, "the baseline gives way to the step's own artifact once the run starts");
  bench.assertNoBenchCalls();
});

test('a1.1.atTheFirstReviewQaPromptTheGateComparesQaWithTheRunPositionBeforeAnyClickOnReject', async () => {
  const { page, bench } = await openRunner();
  await toReviewQa(page);
  const gate = squash(await page.getByRole('group', { name: 'Gate review-qa is asking' }).innerText());
  assert.match(gate, /Compare before you click: QA recommends reject; the run is at review-qa, step index 9, status running\./);
  assert.match(gate, /A report is a recommendation, not a decision: this gate never reads it\./);
  assert.match(gate, /Reject parks the gate; only an Approve after Resume closes the run\./);
  assert.match(squash(await page.locator('.wfr-work').innerText()), /then Refresh QA, the simulated rerun of qa-review\./);

  await click(page, 'Reject');
  assert.match(squash(await page.locator('.wfr-park').innerText()), /Compare: QA recommends reject; the run is at review-qa, step index 9, status paused\./);
  await click(page, 'Apply the sample fix');
  await click(page, 'Refresh QA');
  assert.match(
    squash(await page.locator('.wfr-park').innerText()),
    /Compare: QA recommends approve; the run is at review-qa, step index 9, status paused\./,
    'QA changed and the run did not',
  );
  await click(page, 'Resume');
  const again = squash(await page.getByRole('group', { name: 'Gate review-qa is asking' }).innerText());
  assert.match(again, /Compare before you click: QA recommends approve; the run is at review-qa, step index 9, status running\./);
  bench.assertNoBenchCalls();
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
    // The tab strip is one stop (the selected tab) between Reset and the runner; Tab leaves it for the runner's first control.
    await key('Tab');
    assert.deepEqual(await active(), { role: 'tab', text: 'Run the workflow', label: null });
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

    // Reject review-qa: Tab to Approve, Tab to Reject, Enter. Focus moves to Work outside the run, right beside the QA verdict.
    await key('Tab');
    await key('Tab');
    assert.equal(await focusedText(), 'Reject');
    await key('Enter');
    await announced('Rejected review-qa');
    const parked = await rawStateJson(page);
    assert.deepEqual([parked.status, parked.current_step_id, parked.current_step_index], ['paused', 'review-qa', 9]);
    const parkedText = await rawStateText(page);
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

    // Tab forward past the Sample fix diff drawer to Resume. The same gate asks again, and focus goes to it.
    await key('Tab');
    assert.equal(await focusedText(), 'Sample fix diff');
    await key('Tab');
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
  // The step reads: privilege note, visible lead, figure, simulation, closed "Why this matters" drawer, closed bench drawer.
  const order = await page.evaluate(() =>
    [...document.querySelector('.manual-inner > h1 + div').children].map((el) => {
      if (el.matches('.note')) return 'note';
      if (el.matches('figure.kit-figure')) return 'figure';
      if (el.matches('section.sim-frame')) return 'simulation';
      if (el.matches('details.bench-drawer')) return el.open ? 'bench (open)' : 'bench';
      if (el.matches('details.kit-drawer')) return `${el.querySelector('summary').textContent.trim()}${el.open ? ' (open)' : ''}`;
      return el.tagName.toLowerCase();
    }),
  );
  assert.deepEqual(order, ['note', 'p', 'figure', 'simulation', 'Why this matters', 'bench'], 'note, visible lead, figure, simulation, Why this matters, bench');
  assert.match(await page.locator('.manual .note + p').innerText(), /^What: .+ Why: /s, 'the visible lead comes straight after the privilege note');
  assert.match(await figure.locator('figcaption').innerText(), /The 10-step overlaid workflow, the gate pause in state\.json, and the reject–fix–resume loop\./);

  await figure.scrollIntoViewIfNeeded();
  const image = figure.locator('img').first();
  await page.waitForFunction((el) => el.complete && el.naturalWidth > 0, await image.elementHandle());
  assert.match((await image.getAttribute('alt')) ?? '', /Lab 23 live execution capture/);

  const enlarge = figure.getByRole('button', { name: 'Enlarge ⤢', exact: true });
  await enlarge.click();
  // The map under the figure is a plain list with no dialog of its own, so the figure's Enlarge is the only one in the step.
  const dialog = figure.locator('dialog.kit-dialog');
  assert.equal(await page.getByRole('button', { name: 'Enlarge ⤢', exact: true }).count(), 1, 'one Enlarge in the step: the figure\'s');
  await dialog.waitFor({ state: 'visible' });
  assert.equal(await dialog.evaluate((el) => el.open), true);
  assert.match(await dialog.locator('.kit-dialog-title').innerText(), /Lab 23 live execution capture/);
  await shot(page, 'lab23-a2-figure-enlarged.png');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => [...document.querySelectorAll('dialog.kit-dialog')].every((el) => !el.open));
  assert.equal(await enlarge.evaluate((el) => el === document.activeElement), true, 'focus returns to the figure\'s Enlarge button');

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

/** The step's one bench drawer is closed until the learner opens it: open it so its card and Cmd can be used, and return it. */
async function openBenchDrawer(page) {
  const drawer = page.locator('.manual details.bench-drawer');
  assert.equal(await drawer.count(), 1, 'the step holds exactly one bench drawer');
  if ((await drawer.getAttribute('open')) === null) await drawer.locator('summary').click();
  return drawer;
}

async function workspaceFile(file) {
  const response = await context.request.get(`${studio.base}/api/sandbox/file`, { params: { path: file } });
  return response;
}

test('a3.benchReplay.theCmdRunsCleanlyResumeReturnsPausedAndVerifyPassesOnTheInsertedCard', async (t) => {
  if (benchOnly(t)) return;
  const page = await openStep(context, studio.base, { lab: LAB, stepIdx: OVERLAY_STEP });
  await openBenchDrawer(page);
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
  await openBenchDrawer(page);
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
  await openBenchDrawer(page);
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

// ── B1: declare, then place — the six-to-ten map, signed out ─────────────────────────────────────────────────────────

const BASE_IDS = ['specify', 'review-spec', 'plan', 'review-plan', 'tasks', 'implement'];
const TEN_IDS = ['epic', 'review-epic', 'specify', 'review-spec', 'plan', 'review-plan', 'tasks', 'implement', 'qa-review', 'review-qa'];
const TEN_TAGS = ['overlay', 'overlay · gate', 'base', 'base · gate', 'base', 'base · gate', 'base', 'base', 'overlay', 'overlay · gate'];

/** The declare step, signed out, with a watcher on the bench: the exercise must never reach it. */
async function openDeclare(ctx = context) {
  const page = await openStep(ctx, studio.base, { lab: LAB, stepIdx: OVERLAY_STEP });
  return { page, bench: watchBench(page) };
}

const mapNodeIds = (page) => page.locator('[data-map-node]').evaluateAll((els) => els.map((el) => el.getAttribute('data-map-node')));
const mapNodeTags = async (page) => (await page.locator('[data-map-node] .wfr-map-tag').allInnerTexts()).map(squash);
const attemptText = async (page) => squash(await page.locator('[data-wfr-dcl="attempt"]').innerText());
const manifestText = async (page) => (await page.locator('[data-wfr-dcl="manifest"]').innerText()).replace(/[ \t]+$/gm, '');
const isDimmed = async (page, name) => (await button(page, name).getAttribute('aria-disabled')) === 'true';

/** Declare, then place: the extension added, the overlay added, the overlay resolved. */
async function declareAndResolve(page) {
  await click(page, 'Try specify extension add --dev');
  await click(page, 'Add overlay');
  await click(page, 'Resolve');
}

test('b1.1.theShortenedCommandNameIsRefusedAtInstallWithTheNamespaceErrorAndRestoringItShowsCommandsTwo', async () => {
  const { page, bench } = await openDeclare();
  assert.deepEqual(await mapNodeIds(page), BASE_IDS, 'the map starts as the six base steps');
  assert.equal(await isDimmed(page, 'Add overlay'), true, 'declare first: the overlay waits for the extension');
  assert.equal(await isDimmed(page, 'Resolve'), true);
  assert.equal(await isDimmed(page, 'Restore the epic name'), true, 'there is nothing to restore yet');
  assert.match(await manifestText(page), /- name: speckit\.contoso-review\.epic\n/);

  await click(page, 'Shorten the epic name');
  assert.match(await manifestText(page), /- name: speckit\.contoso\.epic {2}← edited/);
  await click(page, 'Try specify extension add --dev');
  const refused = await attemptText(page);
  assert.match(refused, /✕ Refused/);
  assert.match(refused, /\$ specify extension add --dev \/tmp\/broken-copy/);
  assert.match(refused, /Validation Error: Command 'speckit\.contoso\.epic' must use extension namespace 'contoso-review'/);
  assert.match(refused, /It fails at install, not when the YAML is parsed/);
  assert.equal(await isDimmed(page, 'Add overlay'), true, 'a refused install opens nothing');
  assert.deepEqual(await mapNodeIds(page), BASE_IDS);
  await shot(page, 'lab23-b1-1-namespace-error-at-install.png');

  await click(page, 'Restore the epic name');
  assert.match(await manifestText(page), /- name: speckit\.contoso-review\.epic\n/);
  await click(page, 'Try specify extension add --dev');
  const added = await attemptText(page);
  assert.match(added, /✓ Added/);
  assert.match(added, /\$ specify extension add --dev \.\.\/labs\/fixtures\/lab23\/contoso-review/);
  assert.match(added, /contoso-review · Commands: 2/);
  assert.equal(await isDimmed(page, 'Add overlay'), false, 'the overlay stage opens once the extension is added');
  assert.deepEqual(await progress(page), {}, 'declaring alone does not complete the step');
  bench.assertNoBenchCalls();
  await shot(page, 'lab23-b1-1-restored-commands-2.png');
});

test('b1.2.addOverlayThenResolveGrowsTheMapFromSixBaseStepsToTenInOrderAndCompletesTheStep', async () => {
  const { page, bench } = await openDeclare();
  await click(page, 'Try specify extension add --dev');
  await click(page, 'Add overlay');
  const added = squash(await page.locator('[data-wfr-dcl="add"]').innerText());
  assert.match(added, /✓ Add passed/);
  assert.match(added, /\$ specify workflow overlay add \.\.\/labs\/fixtures\/lab23\/overlays\/contoso-stages\.yml/);
  assert.match(added, /Lands at \.specify\/workflows\/overlays\/speckit\/contoso-stages\.yml: under speckit, the workflow it extends, not under its own id\./);
  assert.deepEqual(await mapNodeIds(page), BASE_IDS, 'add registers the overlay and changes no workflow: only resolve does');
  assert.equal(await isDimmed(page, 'Resolve'), false);
  assert.deepEqual(await progress(page), {});

  await click(page, 'Resolve');
  assert.match(squash(await page.locator('[data-wfr-dcl="resolve"]').innerText()), /✓ Resolve passed .*✓ Resolved speckit: 10 steps, 4 from project:contoso-stages\./);
  assert.deepEqual(await mapNodeIds(page), TEN_IDS, 'the four inserted steps appear in the resolved order');
  assert.deepEqual(await mapNodeTags(page), TEN_TAGS, 'every step is labelled base, overlay and gate in text');
  const tags = await mapNodeTags(page);
  assert.equal(tags.filter((tag) => tag.startsWith('base')).length, 6, 'six base steps');
  assert.equal(tags.filter((tag) => tag.startsWith('overlay')).length, 4, 'four overlay steps');
  assert.equal(tags.filter((tag) => tag.endsWith('gate')).length, 4, 'four gates');
  assert.match(await page.locator('[data-wfr-dcl="map"] h3').innerText(), /Overlaid workflow: 10 steps/);

  assert.deepEqual(await progress(page), { 'lab23/overlay': true }, 'reaching the resolved map completes the step, signed out');
  assert.match(await page.locator('.sim-chip').innerText(), /Step complete/);
  assert.match(await page.locator('.verify-card.pass').innerText(), /Step complete ✓/);
  assert.match(await page.locator('.verify-card:not(.pass)').innerText(), /Optional — check your work on the signed-in bench/);
  bench.assertNoBenchCalls();
  await shot(page, 'lab23-b1-2-six-base-steps-become-ten.png');
});

test('b1.2.theOverlayStageOpensInOrderAndADimmedControlDoesNothing', async () => {
  const { page, bench } = await openDeclare();
  // Playwright treats aria-disabled as not enabled, so a press on a dimmed control has to be forced, as a click that lands anyway.
  const pressAnyway = (name) => button(page, name).click({ force: true });

  await pressAnyway('Add overlay');
  await pressAnyway('Resolve');
  assert.equal(await page.locator('[data-wfr-dcl="add"], [data-wfr-dcl="resolve"]').count(), 0, 'pressing a dimmed control prints nothing');
  assert.deepEqual(await mapNodeIds(page), BASE_IDS);
  assert.match(await page.locator('section.wfr-card', { hasText: '2 · Place' }).innerText(), /Declare first: Add overlay opens once the extension is added\./);

  await click(page, 'Try specify extension add --dev');
  await pressAnyway('Resolve');
  assert.equal(await page.locator('[data-wfr-dcl="resolve"]').count(), 0, 'Resolve waits for Add');
  assert.deepEqual(await progress(page), {});
  bench.assertNoBenchCalls();
});

test('b1.3.reviewEpicCanBeSelectedByKeyboardAndSaysWhyItsAnchorIsSpecifyNotEpic', async () => {
  const { page, bench } = await openDeclare();
  await declareAndResolve(page);
  const activeNode = () => page.evaluate(() => document.activeElement?.getAttribute('data-map-node'));
  const announced = (text) => page.waitForFunction((expected) => document.querySelector('.sim-live')?.textContent.includes(expected), text);

  // From Resolve, Shift+Tab back up to the map: its steps are one stop in the Tab order, and the arrow keys move between them.
  for (let presses = 0; presses < 8 && !(await page.evaluate(() => document.activeElement?.hasAttribute('data-map-node'))); presses += 1) {
    await page.keyboard.press('Shift+Tab');
  }
  assert.equal(await activeNode(), 'epic');
  assert.equal(await page.locator('.wfr-map-detail').count(), 0, 'nothing is open until a step is chosen');
  await page.keyboard.press('ArrowDown');
  assert.equal(await activeNode(), 'review-epic');
  await page.keyboard.press('Enter');

  const node = page.locator('[data-map-node="review-epic"]');
  assert.equal(await node.getAttribute('aria-pressed'), 'true');
  assert.match(squash(await node.innerText()), /review-epic overlay · gate/);
  const detail = page.locator('.wfr-map-detail');
  assert.equal(await detail.count(), 1, 'one step is open at a time');
  const text = squash(await detail.innerText());
  assert.match(text, /Attribution: project:contoso-stages/);
  assert.match(text, /Anchor: insert_before: specify \(edit 1\)/);
  assert.match(text, /Its anchor is specify, not epic\. An anchor must name a base step, and epic is inserted by this same overlay/);
  assert.match(text, /Edit 1: anchor 'epic' does not match any base step id\./);
  assert.match(text, /id: review-epic type: gate message: "Approve the epic before any spec is written\." options: \[approve, reject\] on_reject: retry/);
  assert.equal(await detail.evaluate((el) => el.previousElementSibling?.getAttribute('data-map-node')), 'review-epic', 'the detail sits directly under its step');
  const gap = await page.evaluate(() => {
    const step = document.querySelector('[data-map-node="review-epic"]').getBoundingClientRect();
    const open = document.querySelector('.wfr-map-detail').getBoundingClientRect();
    return open.top - step.bottom;
  });
  assert.ok(gap >= 0 && gap < 24, `the detail starts right under the step (${gap}px), so choosing a step needs no scrolling to read it`);
  await announced('review-epic, overlay · gate. Attribution: project:contoso-stages. Anchor: insert_before: specify (edit 1).');
  assert.equal(await activeNode(), 'review-epic', 'focus stays on the step that was chosen');
  await shot(page, 'lab23-b1-3-review-epic-anchor-is-specify.png');

  // Another step closes the first and opens its own. A base step says it is base and has no edit or anchor of its own.
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Space');
  assert.equal(await page.locator('.wfr-map-detail').count(), 1);
  assert.equal(await node.getAttribute('aria-pressed'), 'false');
  const base = squash(await page.locator('.wfr-map-detail').innerText());
  assert.match(base, /Attribution: base/);
  assert.match(base, /Anchor: none: a step of the base workflow/);
  assert.equal(await page.locator('[data-map-node="specify"]').getAttribute('aria-pressed'), 'true');

  // Choosing the open step again closes it.
  await page.keyboard.press('Enter');
  assert.equal(await page.locator('.wfr-map-detail').count(), 0);
  await announced('Hid the detail of specify.');
  bench.assertNoBenchCalls();
});

test('b1.7.theCardsSayWhatDeclareAddAndResolveDoAndAfterResolveTheMapAsksWhyReviewEpicAnchorsOnSpecify', async () => {
  const { page, bench } = await openDeclare();
  const declare = squash(await page.locator('section.wfr-card', { hasText: '1 · Declare' }).innerText());
  const place = squash(await page.locator('section.wfr-card', { hasText: '2 · Place' }).innerText());
  assert.match(declare, /Declaring makes the two commands available\. It places nothing\./);
  assert.match(place, /Add overlay registers where the commands and their gates go\. Resolve previews the result without running anything\./);
  assert.match(squash(await page.locator('[data-wfr-dcl="map"]').innerText()), /Missing reviews: no epic gate before specify/);

  await declareAndResolve(page);
  const map = squash(await page.locator('[data-wfr-dcl="map"]').innerText());
  assert.match(map, /Now select review-epic: why does it anchor on specify and not on epic\?/);
  assert.doesNotMatch(map, /Missing reviews/);
  bench.assertNoBenchCalls();
});

test('b1.4.theBenchIsOneClosedDrawerHoldingTheCardAndTheCmdAndOpeningItCallsNothing', async () => {
  const { page, bench } = await openDeclare();
  const drawer = page.locator('.manual details.bench-drawer');
  assert.equal(await drawer.count(), 1, 'one bench drawer');
  assert.equal(await drawer.getAttribute('open'), null, 'closed by default');
  assert.equal(await drawer.locator('summary').innerText(), 'Optional · practice on the signed-in bench (Insert, Run it, Verify)');
  assert.equal(await button(page, 'Insert for me ▸').isVisible(), false, 'the card is not on screen until the drawer opens');
  assert.equal(await button(page, 'Run it ▸').isVisible(), false);

  await drawer.locator('summary').click();
  assert.equal(await button(page, 'Insert for me ▸').isVisible(), true);
  assert.equal(await button(page, 'Run it ▸').isVisible(), true);
  const text = squash(await drawer.innerText());
  assert.match(text, /Insert the card again to put the file back\./);
  assert.match(text, /This replay assumes the earlier gates were approved\./);
  assert.match(text, /the browser runner in the next step is where gates are answered/);
  assert.match(text, /Try a broken overlay tab runs the same three stages in the browser/);
  assert.equal(await overlayCard(page).count(), 1, 'the SHA-pinned overlay card is inside it');
  bench.assertNoBenchCalls();
  await shot(page, 'lab23-b1-4-bench-drawer-open.png');
});

test('b1.5.theWholeDeclareExerciseWorksByKeyboardAloneWithReducedMotionAndEveryStateIsText', async () => {
  const quiet = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
  try {
    const { page, bench } = await openDeclare(quiet);
    assert.equal(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches), true);
    const key = (name) => page.keyboard.press(name);
    const focusedText = () => page.evaluate(() => (document.activeElement?.textContent ?? '').trim().replace(/\s+/g, ' '));
    const announced = (text) => page.waitForFunction((expected) => document.querySelector('.sim-live')?.textContent.includes(expected), text);

    // Tab from the top of the page until the frame's own Reset is reached. From there on: Tab, Shift+Tab, Enter and Space only.
    for (let presses = 0; presses < 400 && !(await page.evaluate(() => document.activeElement?.classList.contains('sim-reset'))); presses += 1) {
      await key('Tab');
    }
    // The map sits first (one stop in the Tab order) so the learner sees the six base steps before declaring or placing.
    await key('Tab');
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-map-node')), 'specify');
    await key('Tab');
    assert.equal(await focusedText(), 'Shorten the epic name');
    await key('Space');
    await announced('Shortened the epic command to speckit.contoso.epic');
    assert.equal(await focusedText(), 'Shorten the epic name', 'a used control keeps focus, so the keyboard is not dropped');
    await key('Tab');
    assert.equal(await focusedText(), 'Restore the epic name');
    await key('Tab');
    assert.equal(await focusedText(), 'Try specify extension add --dev');
    await key('Enter');
    await announced("Install refused: Command 'speckit.contoso.epic' must use extension namespace 'contoso-review'");
    assert.match(await attemptText(page), /Validation Error: Command 'speckit\.contoso\.epic'/);

    await key('Shift+Tab');
    assert.equal(await focusedText(), 'Restore the epic name');
    await key('Enter');
    await announced('Restored speckit.contoso-review.epic');
    await key('Tab');
    await key('Enter');
    await announced('The extension list shows Commands: 2');
    assert.match(await attemptText(page), /contoso-review · Commands: 2/);

    await key('Tab');
    assert.equal(await focusedText(), 'Add overlay');
    await key('Enter');
    await announced('Added the overlay (simulated)');
    await key('Tab');
    assert.equal(await focusedText(), 'Resolve');
    await key('Enter');
    await announced('Step complete.');
    assert.deepEqual(await mapNodeIds(page), TEN_IDS);
    assert.deepEqual(await progress(page), { 'lab23/overlay': true });

    // Every state above is text in the page, and nothing animates under reduced motion.
    const text = (await page.locator('.sim-body').innerText()).toLowerCase();
    for (const word of ['✓ added', 'commands: 2', '✓ add passed', '✓ resolve passed', 'overlaid workflow: 10 steps', 'overlay · gate']) {
      assert.ok(text.includes(word), `the page says "${word}" in words`);
    }
    assert.equal(await page.evaluate(() => document.getAnimations().length), 0, 'nothing animates under prefers-reduced-motion');
    bench.assertNoBenchCalls();
  } finally {
    await quiet.close();
  }
});

test('b1.6.resetStartsTheExerciseOverAndKeepsTheStepsProgress', async () => {
  const { page, bench } = await openDeclare();
  await click(page, 'Shorten the epic name');
  await click(page, 'Restore the epic name');
  await declareAndResolve(page);
  assert.deepEqual(await mapNodeIds(page), TEN_IDS);
  assert.deepEqual(await progress(page), { 'lab23/overlay': true });

  await page.locator('.sim-reset').click();
  await page.waitForFunction(() => !document.querySelector('[data-wfr-dcl="attempt"], [data-wfr-dcl="add"], [data-wfr-dcl="resolve"]'));
  assert.deepEqual(await mapNodeIds(page), BASE_IDS, 'Reset puts the six base steps back');
  assert.equal(await isDimmed(page, 'Add overlay'), true);
  assert.match(await manifestText(page), /- name: speckit\.contoso-review\.epic\n/);
  assert.deepEqual(await progress(page), { 'lab23/overlay': true }, 'Reset never touches progress');
  await page.waitForFunction(() => document.querySelector('.sim-live')?.textContent.includes('Simulation reset. Step progress kept.'));
  bench.assertNoBenchCalls();
});

test('b1.qa.aRefusedForcedReinstallKeepsTheExistingResolvedWorkflow', async () => {
  const { page, bench } = await openDeclare();
  await declareAndResolve(page);
  assert.deepEqual(await mapNodeIds(page), TEN_IDS);

  // The real lab tries the broken copy after it has already installed the extension.
  await click(page, 'Shorten the epic name');
  await click(page, 'Try specify extension add --dev');
  const refused = await attemptText(page);
  assert.match(refused, /\$ specify extension add --dev \/tmp\/broken-copy --force/);
  assert.match(refused, /Validation Error: Command 'speckit\.contoso\.epic' must use extension namespace 'contoso-review'/);
  assert.deepEqual(await mapNodeIds(page), TEN_IDS, 'a refused replacement leaves the previous resolution intact');
  assert.match(await page.locator('[data-wfr-dcl="resolve"]').innerText(), /✓ Resolve passed/);
  assert.deepEqual(await progress(page), { 'lab23/overlay': true });
  bench.assertNoBenchCalls();
});

test('b1.layout.theExerciseNeverOverflowsHorizontallyAtTheManualColumnOrAt390x844', async () => {
  for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
    const narrow = await browser.newContext({ viewport });
    try {
      const { page, bench } = await openDeclare(narrow);
      const overflow = () =>
        page.evaluate(() => {
          const frame = document.querySelector('.sim-frame');
          const wide = [...document.querySelectorAll('.sim-frame, .sim-frame *')].filter(
            (el) => el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX === 'visible',
          );
          return {
            page: document.documentElement.scrollWidth - innerWidth,
            frame: frame.scrollWidth - frame.clientWidth,
            wide: wide.map((el) => `${el.tagName}.${el.className}`),
          };
        });
      assert.deepEqual(await overflow(), { page: 0, frame: 0, wide: [] }, `initial at ${viewport.width}`);
      await click(page, 'Shorten the epic name');
      await click(page, 'Try specify extension add --dev');
      assert.deepEqual(await overflow(), { page: 0, frame: 0, wide: [] }, `refused at ${viewport.width}`);
      await click(page, 'Restore the epic name');
      await declareAndResolve(page);
      await page.locator('[data-map-node="review-epic"]').click();
      assert.deepEqual(await overflow(), { page: 0, frame: 0, wide: [] }, `resolved with review-epic selected at ${viewport.width}`);
      await page.locator('.manual details.bench-drawer summary').click();
      assert.deepEqual(await overflow(), { page: 0, frame: 0, wide: [] }, `bench drawer open at ${viewport.width}`);
      bench.assertNoBenchCalls();
      if (viewport.width === 390) await shot(page, 'lab23-b1-layout-390x844.png');
    } finally {
      await narrow.close();
    }
  }
});

// ── B2: break the recipe at three stages — "Try a broken overlay", beside the runner ─────────────────────────────────

/** The runner step with the drill tab chosen, signed out, with a watcher on the bench. */
async function openDrill(ctx = context) {
  const page = await openStep(ctx, studio.base, { lab: LAB, stepIdx: RUNNER_STEP });
  const bench = watchBench(page);
  await page.getByRole('tab', { name: 'Try a broken overlay', exact: true }).click();
  await page.locator('.wfr-drl').waitFor();
  return { page, bench };
}

const stageRowText = async (page, stage) => squash(await page.locator(`[data-wfr-drl="stage-${stage}"]`).innerText());
const changedLine = async (page) => (await page.locator('[data-wfr-drl="changed-line"] pre').innerText()).replace(/\n$/, '');
const isPressed = async (page, name) => (await button(page, name).getAttribute('aria-pressed')) === 'true';

test('b2.1.tryABrokenOverlayIsATabBesideTheRunnerAndEachKeepsItsStateWhileTheOtherIsShowing', async () => {
  const page = await openStep(context, studio.base, { lab: LAB, stepIdx: RUNNER_STEP });
  const bench = watchBench(page);
  const tabs = page.getByRole('tab');
  assert.deepEqual(await tabs.allInnerTexts(), ['Run the workflow', 'Try a broken overlay']);
  assert.equal(await page.getByRole('tablist').count(), 1);
  assert.equal(await page.getByRole('tab', { name: 'Run the workflow', exact: true }).getAttribute('aria-selected'), 'true');
  assert.equal(await page.getByRole('tabpanel').count(), 1, 'only the selected panel is exposed');
  assert.equal(await button(page, 'Run next step').isVisible(), true);

  // The runner is part-way through a run when the learner switches tabs.
  await click(page, 'Run next step');
  await click(page, 'Reject');
  const parked = await rawStateText(page);
  await page.getByRole('tab', { name: 'Try a broken overlay', exact: true }).click();
  assert.equal(await page.getByRole('tab', { name: 'Try a broken overlay', exact: true }).getAttribute('aria-selected'), 'true');
  assert.equal(await page.locator('.wfr-run').isVisible(), false, 'the runner is hidden while the drill shows');
  await click(page, 'on_reject: rework');
  await click(page, 'Add');

  await page.getByRole('tab', { name: 'Run the workflow', exact: true }).click();
  assert.equal(await page.locator('.wfr-run').isVisible(), true);
  assert.equal(await rawStateText(page), parked, 'the run is exactly where it was left');
  await page.getByRole('tab', { name: 'Try a broken overlay', exact: true }).click();
  assert.equal(await isPressed(page, 'on_reject: rework'), true, 'the drill kept its edit');
  assert.match(await stageRowText(page, 'add'), /✓ passed/, 'and its result');
  bench.assertNoBenchCalls();
});

test('b2.1.theTabsMoveWithTheArrowKeysHomeAndEndAndAreOneStopInTheTabOrder', async () => {
  const page = await openStep(context, studio.base, { lab: LAB, stepIdx: RUNNER_STEP });
  const bench = watchBench(page);
  const selectedTab = () => page.evaluate(() => document.querySelector('[role="tab"][aria-selected="true"]')?.textContent);
  const focusedTab = () => page.evaluate(() => (document.activeElement?.getAttribute('role') === 'tab' ? document.activeElement.textContent : null));

  await page.getByRole('tab', { name: 'Run the workflow', exact: true }).focus();
  assert.deepEqual(await page.getByRole('tab').evaluateAll((els) => els.map((el) => el.tabIndex)), [0, -1], 'only the selected tab is a Tab stop');
  await page.keyboard.press('ArrowRight');
  assert.equal(await selectedTab(), 'Try a broken overlay');
  assert.equal(await focusedTab(), 'Try a broken overlay', 'focus follows the selection');
  assert.equal(await page.locator('.wfr-drl').isVisible(), true);
  await page.keyboard.press('ArrowRight');
  assert.equal(await selectedTab(), 'Try a broken overlay', 'the arrow keys stop at the last tab');
  await page.keyboard.press('ArrowLeft');
  assert.equal(await selectedTab(), 'Run the workflow');
  await page.keyboard.press('End');
  assert.equal(await selectedTab(), 'Try a broken overlay');
  await page.keyboard.press('Home');
  assert.equal(await selectedTab(), 'Run the workflow');
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Run next step', 'Tab leaves the strip for the panel');
  bench.assertNoBenchCalls();
});

test('b2.2.aDotInTheIdIsRefusedAtAddAndNothingAfterItCanRun', async () => {
  const { page, bench } = await openDrill();
  assert.match(await page.locator('.wfr-drl').innerText(), /No edit yet: the overlay is the fixture as the lab ships it\./);

  await click(page, 'id: contoso.stages');
  assert.equal(await isPressed(page, 'id: contoso.stages'), true);
  assert.match(squash(await page.locator('[data-wfr-drl="changed-line"]').innerText()), /contoso-stages\.yml · line 15 · the overlay's id/);
  assert.equal(await changedLine(page), '- id: contoso-stages\n+ id: contoso.stages');
  await click(page, 'Add');
  const add = await stageRowText(page, 'add');
  assert.match(add, /✕ refused/);
  assert.match(add, /Error: overlay id 'contoso\.stages' is not valid: it takes lowercase letters, digits and hyphens only\./);
  assert.match(add, /does not quote Spec Kit's message, so this wording is the rehearsal's own/);
  assert.match(await stageRowText(page, 'resolve'), /blocked: Add refused it/);
  assert.equal(await button(page, 'Resolve').getAttribute('aria-disabled'), 'true');
  assert.equal(await button(page, 'Run').getAttribute('aria-disabled'), 'true');
  bench.assertNoBenchCalls();
  await shot(page, 'lab23-b2-1-dotted-id-fails-at-add.png');
});

test('b2.3.anAnchorOnEpicOnTheSecondEditPassesAddAndFailsResolveWithTheEditOneError', async () => {
  const { page, bench } = await openDrill();

  await click(page, 'insert_after: epic');
  assert.equal(await changedLine(page), '-   - insert_before: specify\n+   - insert_after: epic');
  assert.match(squash(await page.locator('[data-wfr-drl="changed-line"]').innerText()), /line 42 · edit 1, the review-epic gate/);
  await click(page, 'Add');
  assert.match(await stageRowText(page, 'add'), /✓ passed/, 'add looks at the manifest shape, not at anchors');
  await click(page, 'Resolve');
  const resolve = await stageRowText(page, 'resolve');
  assert.match(resolve, /✕ refused/);
  assert.match(resolve, /Error: Overlay 'contoso-stages' has invalid edits: - Edit 1: anchor 'epic' does not match any base step id\./);
  assert.match(resolve, /Edit numbers count from 0: Edit 1 is the second edit\./);
  assert.match(await stageRowText(page, 'run'), /blocked: Resolve refused it/);
  assert.equal(await button(page, 'Run').getAttribute('aria-disabled'), 'true');
  bench.assertNoBenchCalls();
  await shot(page, 'lab23-b2-2-anchor-on-epic-fails-at-resolve.png');
});

test('b2.4.reworkOnReviewQaAlonePassesAddResolvesToTheSameTenNodesThenFailsRunAndWritesNoRunState', async () => {
  const { page, bench } = await openDrill();

  await click(page, 'on_reject: rework');
  assert.equal(await changedLine(page), '-       on_reject: retry\n+       on_reject: rework');
  assert.match(squash(await page.locator('[data-wfr-drl="changed-line"]').innerText()), /line 74 · edit 3, the review-qa gate/);
  await click(page, 'Add');
  assert.match(await stageRowText(page, 'add'), /✓ passed/);
  await click(page, 'Resolve');
  const resolve = await stageRowText(page, 'resolve');
  assert.match(resolve, /✓ passed/);
  assert.match(resolve, /✓ Resolved speckit: 10 steps, 4 from project:contoso-stages\./);
  assert.match(resolve, new RegExp(TEN_IDS.join(' → ')), 'the same ten nodes as the fixture, in order');
  await click(page, 'Run');
  const run = await stageRowText(page, 'run');
  assert.match(run, /✕ refused/);
  assert.match(run, /'on_reject' must be 'abort', 'skip', or 'retry' \(found 'rework'\)\./);
  assert.match(run, /No run state was written\./);
  await shot(page, 'lab23-b2-3-rework-fails-at-run.png');

  // It created no run state: the runner beside it still has no run and no state.json.
  await page.getByRole('tab', { name: 'Run the workflow', exact: true }).click();
  assert.equal(await page.locator('[data-wfr="state-json"]').count(), 0, 'no virtual run state was created');
  assert.match(await page.locator('.wfr-state').innerText(), /Not created yet/);
  assert.deepEqual(await progress(page), {});
  bench.assertNoBenchCalls();
});

test('b2.5.restoringRetryClearsTheResultsAndLetsRunBeAccepted', async () => {
  const { page, bench } = await openDrill();
  await click(page, 'on_reject: rework');
  for (const name of ['Add', 'Resolve', 'Run']) await click(page, name);
  assert.match(await stageRowText(page, 'run'), /✕ refused/);

  await click(page, 'Restore the original line');
  assert.equal(await isPressed(page, 'on_reject: rework'), false);
  assert.match(await page.locator('.wfr-drl').innerText(), /No edit yet/);
  assert.match(await stageRowText(page, 'add'), /not run yet/, 'changing the edit clears every result');
  assert.match(await stageRowText(page, 'resolve'), /waits for Add/);
  assert.match(await stageRowText(page, 'run'), /waits for Resolve/);
  assert.equal(await button(page, 'Resolve').getAttribute('aria-disabled'), 'true');

  for (const name of ['Add', 'Resolve', 'Run']) await click(page, name);
  const run = await stageRowText(page, 'run');
  assert.match(run, /✓ accepted/);
  assert.match(run, /Accepted: every gate's on_reject is abort, skip or retry\./);
  assert.match(run, /A real run would start at epic\. This drill starts none/);
  assert.equal(await page.locator('[data-wfr="state-json"]').count(), 0, 'even an accepted Run starts no run here');
  bench.assertNoBenchCalls();
  await shot(page, 'lab23-b2-4-restore-retry-run-accepted.png');
});

test('b2.6.changingTheEditClearsDownstreamResultsAndOneEditAtATimeIsApplied', async () => {
  const { page, bench } = await openDrill();
  for (const name of ['Add', 'Resolve', 'Run']) await click(page, name);
  assert.match(await stageRowText(page, 'run'), /✓ accepted/);

  await click(page, 'insert_after: epic');
  assert.match(await stageRowText(page, 'add'), /not run yet/, 'a new edit clears all three results');
  await click(page, 'Add');
  await click(page, 'Resolve');
  assert.match(await stageRowText(page, 'resolve'), /✕ refused/);

  await click(page, 'on_reject: rework');
  assert.equal(await isPressed(page, 'insert_after: epic'), false, 'one edit at a time');
  assert.equal(await isPressed(page, 'on_reject: rework'), true);
  assert.match(await stageRowText(page, 'add'), /not run yet/);
  assert.match(await stageRowText(page, 'resolve'), /waits for Add/);

  // Pressing the pressed edit again takes it back out.
  await click(page, 'on_reject: rework');
  assert.equal(await isPressed(page, 'on_reject: rework'), false);
  assert.match(await page.locator('.wfr-drl').innerText(), /No edit yet/);
  bench.assertNoBenchCalls();
});

test('b2.7.theDrillDoesNotTouchARunInProgressInTheRunner', async () => {
  const { page, bench } = await openDrill();
  await page.getByRole('tab', { name: 'Run the workflow', exact: true }).click();
  await click(page, 'Run next step');
  await click(page, 'Reject');
  const before = await rawStateText(page);
  assert.equal(JSON.parse(before).current_step_id, 'review-epic');

  await page.getByRole('tab', { name: 'Try a broken overlay', exact: true }).click();
  await click(page, 'on_reject: rework');
  for (const name of ['Add', 'Resolve', 'Run']) await click(page, name);
  await click(page, 'Restore the original line');
  for (const name of ['Add', 'Resolve', 'Run']) await click(page, name);

  await page.getByRole('tab', { name: 'Run the workflow', exact: true }).click();
  assert.equal(await rawStateText(page), before, 'state.json is byte for byte what it was');
  assert.match(await stepRow(page, 'review-epic').innerText(), /paused here/);
  assert.deepEqual(await progress(page), {}, 'the drill completes nothing: the quiz completes the step');
  bench.assertNoBenchCalls();
});

test('b2.qa.resetFromTheDrillClearsItsResultsAndTheParkedRunner', async () => {
  const { page, bench } = await openRunner();
  const runnerTab = page.getByRole('tab', { name: 'Run the workflow' });
  const drillTab = page.getByRole('tab', { name: 'Try a broken overlay' });

  await click(page, 'Run next step');
  await click(page, 'Reject');
  assert.equal((await rawStateJson(page)).status, 'paused');
  await drillTab.click();
  await click(page, 'on_reject: rework');
  for (const name of ['Add', 'Resolve', 'Run']) await click(page, name);
  assert.match(await stageRowText(page, 'run'), /✕ refused/);

  await button(page, 'Reset ↺').click();
  await button(page, 'Run next step').waitFor();
  assert.equal(await runnerTab.getAttribute('aria-selected'), 'true');
  assert.equal(await page.locator('[data-wfr="state-json"]').count(), 0);

  await drillTab.click();
  assert.equal(await isPressed(page, 'on_reject: rework'), false, 'reset removes the drill edit');
  assert.equal(await page.locator('[data-wfr-drl="changed-line"]').count(), 0);
  assert.match(await stageRowText(page, 'add'), /not run yet/);
  assert.equal(await isDimmed(page, 'Resolve'), true, 'a fresh Add is needed before resolving again');
  assert.equal(await isDimmed(page, 'Run'), true);
  bench.assertNoBenchCalls();
});

test('b2.8.theDrillWorksByKeyboardAloneWithReducedMotionAndEveryStateIsText', async () => {
  const quiet = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
  try {
    const page = await openStep(quiet, studio.base, { lab: LAB, stepIdx: RUNNER_STEP });
    const bench = watchBench(page);
    assert.equal(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches), true);
    const key = (name) => page.keyboard.press(name);
    const focusedText = () => page.evaluate(() => (document.activeElement?.textContent ?? '').trim().replace(/\s+/g, ' '));
    const announced = (text) => page.waitForFunction((expected) => document.querySelector('.sim-live')?.textContent.includes(expected), text);

    for (let presses = 0; presses < 400 && !(await page.evaluate(() => document.activeElement?.classList.contains('sim-reset'))); presses += 1) {
      await key('Tab');
    }
    await key('Tab');
    assert.equal(await focusedText(), 'Run the workflow');
    await key('ArrowRight');
    assert.equal(await focusedText(), 'Try a broken overlay');
    await key('Tab');
    assert.equal(await focusedText(), 'id: contoso.stages');
    await key('Tab');
    assert.equal(await focusedText(), 'insert_after: epic');
    await key('Tab');
    assert.equal(await focusedText(), 'on_reject: rework');
    await key('Space');
    await announced('Changed line 74 of contoso-stages.yml to on_reject: rework');
    assert.equal(await isPressed(page, 'on_reject: rework'), true);
    await key('Tab');
    assert.equal(await focusedText(), 'Restore the original line');
    await key('Tab');
    assert.equal(await focusedText(), 'Add');
    await key('Enter');
    await announced('Add passed.');
    await key('Tab');
    assert.equal(await focusedText(), 'Resolve');
    await key('Enter');
    await announced('Resolve passed.');
    await key('Tab');
    assert.equal(await focusedText(), 'Run');
    await key('Enter');
    await announced("Run refused. Error: overlay 'contoso-stages': 'on_reject' must be 'abort', 'skip', or 'retry' (found 'rework'). No run state was written.");
    assert.match(await stageRowText(page, 'run'), /✕ refused/);

    await key('Shift+Tab');
    await key('Shift+Tab');
    await key('Shift+Tab');
    assert.equal(await focusedText(), 'Restore the original line');
    await key('Enter');
    await announced('Restored line 74 of contoso-stages.yml to on_reject: retry');
    for (let i = 0; i < 3; i += 1) {
      await key('Tab');
      await key('Enter');
    }
    assert.match(await stageRowText(page, 'run'), /✓ accepted/);
    const text = (await page.locator('.wfr-drl').innerText()).toLowerCase();
    for (const word of ['✓ passed', '✓ accepted', 'no edit yet', 'specify workflow run speckit']) {
      assert.ok(text.includes(word), `the page says "${word}" in words`);
    }
    assert.equal(await page.evaluate(() => document.getAnimations().length), 0, 'nothing animates under prefers-reduced-motion');
    bench.assertNoBenchCalls();
  } finally {
    await quiet.close();
  }
});

test('b2.9.theDrillNamesReworkAsTheFirstCaseTheOthersAsFollowUpsAndSaysRunStartsNoRunner', async () => {
  const { page, bench } = await openDrill();
  const text = squash(await page.locator('.wfr-drl').innerText());
  assert.match(text, /Try on_reject: rework first: which stage refuses it\?/);
  assert.match(text, /The other two edits are follow-ups; each stops at its first refusal\./);
  assert.match(text, /Run in this tab checks the overlay's configuration and does not start the runner\./);

  // The first case shows the contrast the lead asks about: Resolve passes, Run refuses.
  await click(page, 'on_reject: rework');
  for (const name of ['Add', 'Resolve', 'Run']) await click(page, name);
  assert.match(await stageRowText(page, 'resolve'), /✓ passed/);
  assert.match(await stageRowText(page, 'run'), /✕ refused/);
  bench.assertNoBenchCalls();
});

test('b2.layout.theDrillNeverOverflowsHorizontallyAtTheManualColumnOrAt390x844', async () => {
  for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
    const narrow = await browser.newContext({ viewport });
    try {
      const { page, bench } = await openDrill(narrow);
      const overflow = () =>
        page.evaluate(() => {
          const frame = document.querySelector('.sim-frame');
          const wide = [...document.querySelectorAll('.wfr-drl, .wfr-drl *, .wfr-tabs, .wfr-tabs *')].filter(
            (el) => el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX === 'visible',
          );
          return {
            page: document.documentElement.scrollWidth - innerWidth,
            frame: frame.scrollWidth - frame.clientWidth,
            wide: wide.map((el) => `${el.tagName}.${el.className}`),
          };
        });
      assert.deepEqual(await overflow(), { page: 0, frame: 0, wide: [] }, `initial at ${viewport.width}`);
      await click(page, 'insert_after: epic');
      for (const name of ['Add', 'Resolve']) await click(page, name);
      assert.deepEqual(await overflow(), { page: 0, frame: 0, wide: [] }, `anchor edit refused at Resolve at ${viewport.width}`);
      await click(page, 'on_reject: rework');
      for (const name of ['Add', 'Resolve', 'Run']) await click(page, name);
      assert.deepEqual(await overflow(), { page: 0, frame: 0, wide: [] }, `rework refused at Run at ${viewport.width}`);
      bench.assertNoBenchCalls();
      if (viewport.width === 390) await shot(page, 'lab23-b2-layout-390x844.png');
    } finally {
      await narrow.close();
    }
  }
});
