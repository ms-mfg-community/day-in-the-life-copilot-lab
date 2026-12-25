// Lab 24 acceptance tests. Loop A: the funnel simulation (A1), the lab's animated figure (A2) and the optional bench (A3).
// Loop B: the break-and-repair task editor, the first step's second frame (B2), and the approvals timeline with the rework decision,
// the second step (B1).
// Build first: cd lab-studio && npm run build
// Run: LAB_STUDIO_QA_SCRATCH=<scratch dir> node --test --test-concurrency=1 tests/labs/studio-sim-lab24.mjs
// With STUDIO_URL set the same file runs against that studio, signed out, and skips every check that needs its bench terminal.
// The simulation checks run signed out and prove, with watchBench, that nothing reached the bench: no terminal line, no verify,
// no sandbox call, no Copilot session. Screenshots, one per criterion, go to LAB_STUDIO_QA_SCREENSHOT_DIR when it is set.
import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, test } from 'node:test';
import { launchBrowser, openStep, progress, resetSandbox, shot, startStudio, watchBench } from './helpers/studio-sim.mjs';

const TASK_PROMPT = 'lab24/task-prompt';
const FUNNEL_STEP = 'lab24/funnel';
/** A tall window, so the manual (which scrolls inside the page) is on screen whole in a screenshot. */
const TALL = { width: 1250, height: 2700 };
const PHONE = { width: 390, height: 844 };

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
const TASKS_PATH = 'specs/001-enrollment-cap/tasks.md';
const withoutMark = (value) => squash(value).replace(/^[○●!✕✓]\s*/, '');
/** The funnel is the first frame on the first step, and the only frame on the second. The task editor is the first step's second. */
const sim = (page) => page.locator('section.sim-frame').first();
const button = (page, name) => sim(page).getByRole('button', { name, exact: true });
const nodeOf = (page, id) => page.locator(`[data-fun-node="${id}"]`);
const statusOf = async (page, id) => withoutMark(await nodeOf(page, id).locator('[data-fun="status"]').innerText());
const summaryOf = async (page) => squash(await sim(page).locator('[data-fun="summary"]').innerText());
const previewCount = (page) => sim(page).locator('[data-fun="preview"]').count();

/** The staged preview's four fields as { label: value }. */
async function previewFields(page) {
  const rows = nodeOf(page, 'preview').locator('dl.fun-fields > div');
  const fields = {};
  for (let at = 0; at < (await rows.count()); at += 1) {
    fields[squash(await rows.nth(at).locator('dt').innerText())] = squash(await rows.nth(at).locator('dd').innerText());
  }
  return fields;
}

async function pushStage(page, stage, { together = false } = {}) {
  await button(page, stage).click();
  await button(page, together ? 'Two together' : 'One').click();
  await button(page, 'Push signal').click();
}

async function openFunnel(options = {}) {
  const page = await openStep(context, studio.base, { lab: 24, stepIdx: 0 });
  return { page, bench: watchBench(page), ...options };
}

/** Wait for the frame's polite live region to say `text`: it is cleared, then set a moment later, so it is read again. */
const liveSays = (page, text) => liveSaysIn(page, 0, text);
/** The same, for the `index`th frame on the page: each SimFrame owns one live region. */
const liveSaysIn = (page, index, text) =>
  page.waitForFunction(([at, expected]) => document.querySelectorAll('.sim-live')[at]?.textContent.includes(expected), [index, text]);

/** Press Tab (or `key`) from where focus is until it lands on `target`: the keyboard path, with no click and no focus() call. */
async function tabTo(page, target, { key = 'Tab', limit = 40 } = {}) {
  for (let presses = 0; presses <= limit; presses += 1) {
    if (await target.evaluate((element) => element === document.activeElement)) return;
    await page.keyboard.press(key);
  }
  assert.fail(`${key} did not reach the control within ${limit} presses`);
}

/**
 * Words a reader sees in the step outside drawers and the privilege note: drawers are down to their summaries. This is the count Loop A
 * made, and it counts the funnel's part of the first step: the task editor's frame is left out, because it has a budget of its own below.
 */
const visibleWords = (page) =>
  page.locator('.manual-inner').evaluate((root) => {
    const clone = root.cloneNode(true);
    for (const frame of clone.querySelectorAll('section.sim-frame')) if (frame.querySelector('.ted')) frame.remove();
    for (const hidden of clone.querySelectorAll('details > :not(summary), .note, .step-nav, .sim-live, .fun-status > [aria-hidden="true"]')) {
      hidden.remove();
    }
    return (clone.textContent ?? '').split(/\s+/).filter(Boolean).length;
  });

/**
 * Words a reader sees, by the stricter count the other Track 5 labs use: the text as a reader sees it (innerText, so two elements that
 * sit side by side are two words), a word being a token with a letter or a digit in it, and a closed drawer down to its summary because
 * its content is not rendered. The step's eyebrow, title and the simulation's own chrome count; the privilege note, the step's
 * navigation and the live region do not. With `frame` it is that one simulation frame's words.
 */
const strictWords = (page, frame) =>
  page.locator('.manual-inner').evaluate((root, frameAt) => {
    const words = (text) => text.split(/\s+/).filter((token) => /[\p{L}\p{N}]/u.test(token)).length;
    if (frameAt !== undefined) {
      const found = root.querySelectorAll('section.sim-frame')[frameAt];
      return words(found.innerText) - words(found.querySelector('.sim-live')?.textContent ?? '');
    }
    const hidden = [...root.querySelectorAll('.note, .step-nav')].reduce((sum, element) => sum + words(element.innerText), 0);
    const live = [...root.querySelectorAll('.sim-live')].reduce((sum, element) => sum + words(element.textContent ?? ''), 0);
    return words(root.innerText) - hidden - live;
  }, frame);

/** Every dialog the page raises: text that was turned into markup would raise one. */
function watchDialogs(page) {
  const seen = [];
  page.on('dialog', (dialog) => {
    seen.push(dialog.message());
    dialog.dismiss().catch(() => {});
  });
  return seen;
}

// ── A1: the funnel ───────────────────────────────────────────────────────────

test('lab24.a1.theStepOpensWithTheProblemAndTheFunnelIsAnAmberSimulationThatCompletesTheStep', async () => {
  const { page, bench } = await openFunnel();

  assert.match(await page.locator('.manual .eyebrow').innerText(), /simulated/i, 'the step is badged as a simulation');
  assert.equal(await page.locator('.manual h1').innerText(), 'Push a signal, guard the hand-off, repair T014');
  assert.match(await page.locator('.manual .note').first().innerText(), /^Privilege and admin boundary\./);
  assert.equal(await page.locator('section.sim-frame').count(), 2, 'the funnel, then the task editor');
  assert.match(await sim(page).locator('.badge.sim').innerText(), /simulated/i);
  assert.match(await sim(page).innerText(), /The tasks are ready\. Who knows to review them\?/);
  assert.match(await sim(page).locator('.sim-foot').innerText(), /Simulated in your browser/);
  assert.match(await page.locator('.verify-card').first().innerText(), /Finish the simulation above to complete this step\./);

  // The six nodes, in the funnel's order, none reached yet.
  const labels = await sim(page).locator('.fun-node-label').allInnerTexts();
  assert.deepEqual(labels, ['Local state', 'Pushed signal', 'Computed route', 'Proposed comment and writes', 'Guard', 'Staged preview']);
  assert.equal(await statusOf(page, 'local'), 'nothing saved yet');
  for (const id of ['pushed', 'route', 'writes', 'guard', 'preview']) assert.equal(await statusOf(page, id), 'not reached', id);
  assert.deepEqual(await progress(page), {});
  bench.assertNoBenchCalls();
  await shot(page, 'lab24-opening-the-problem.png');
});

test('lab24.a1.1.pushingEpicLandsOnIssue101AveryEpicReviewSignedOutWithNoBenchCall', async () => {
  const { page, bench } = await openFunnel();

  await button(page, 'Push signal').click();

  assert.equal(await summaryOf(page), 'Issue #101 → Avery / Epic review');
  assert.deepEqual(
    await Promise.all(['local', 'pushed', 'route', 'writes', 'guard', 'preview'].map((id) => statusOf(page, id))),
    ['saved', 'pushed', 'computed', 'as computed', 'not run yet', 'waits for the guard'],
  );
  assert.match(await nodeOf(page, 'route').innerText(), /Reviewers: none · an issue has no reviewers/);
  assert.match(await nodeOf(page, 'writes').innerText(), /assign-to-user\s+Avery \(avery-pm\)/);
  assert.match(await nodeOf(page, 'writes').innerText(), /update-project\s+Status: Epic review/);
  assert.equal(await nodeOf(page, 'writes').locator('dt', { hasText: 'add-reviewer' }).count(), 0, 'an issue gets no review request');
  assert.equal(await previewCount(page), 0, 'no preview until the guard has passed');
  assert.deepEqual(await progress(page), {}, 'pushing alone completes nothing');
  await liveSays(page, 'Pushed. Issue #101 → Avery / Epic review.');
  bench.assertNoBenchCalls();
  await shot(page, 'lab24-1-push-epic.png');
});

test('lab24.a1.2.pushingStoryTasksLandsOnPr42BlakeTasksReviewWithDanaAsReviewerAndTheActorBlakeLeftOut', async () => {
  const { page, bench } = await openFunnel();

  await pushStage(page, 'story-tasks');

  assert.equal(await summaryOf(page), 'PR #42 → Blake / Tasks review');
  const route = squash(await nodeOf(page, 'route').innerText());
  assert.match(route, /Reviewers: Dana \(dana-dev\) · Blake \(blake-lead\) is the actor, so left out/);
  assert.equal(await sim(page).locator('[data-fun="reviewers"]').innerText(), 'Dana (dana-dev)');
  assert.doesNotMatch(await sim(page).locator('[data-fun="reviewers"]').innerText(), /Blake/);
  assert.match(await nodeOf(page, 'writes').innerText(), /add-reviewer\s+Dana \(dana-dev\)/);
  assert.match(await sim(page).locator('[data-fun="comment"]').innerText(), /^@blake-lead /);
  assert.match(await sim(page).locator('[data-fun="comment"]').innerText(), /correlation_key: 001-enrollment-cap\/story-tasks\/-\/3f9a2c1e$/);
  assert.match(await nodeOf(page, 'writes').innerText(), /add-comment\s+sample wording, not live AI/);
  bench.assertNoBenchCalls();
  await shot(page, 'lab24-2-push-story-tasks.png');
});

test('lab24.a1.theSevenFixtureEventsEachLandWhereTheRoleTableAndCodeownersSend', async () => {
  const { page, bench } = await openFunnel();
  const expected = [
    ['epic', 'Issue #101 → Avery / Epic review'],
    ['feature-spec', 'PR #42 → Blake / Spec review'],
    ['plan', 'PR #42 → Blake / Plan review'],
    ['story-tasks', 'PR #42 → Blake / Tasks review'],
    ['implement', 'PR #42 → Casey / QA review'],
    ['qa-review', 'PR #42 → Casey / QA verdict'],
    ['rework', 'PR #42 → Dana / Rework'],
  ];

  for (const [stage, summary] of expected) {
    await pushStage(page, stage);
    assert.equal(await summaryOf(page), summary, stage);
  }
  // The rework key is the fixtures', not the figure's.
  assert.match(await sim(page).locator('[data-fun="comment"]').innerText(), /correlation_key: 001-enrollment-cap\/rework\/T016\/3f9a2c1e$/);
  assert.match(await nodeOf(page, 'route').innerText(), /Key: rework\/T016, as in the fixtures\./);
  assert.match(await nodeOf(page, 'route').innerText(), /Reviewers: Blake \(blake-lead\), Dana \(dana-dev\)/);
  bench.assertNoBenchCalls();
});

test('lab24.a1.saveLocallyVisiblyStopsAtTheFirstNodeAndNobodyIsTold', async () => {
  const { page, bench } = await openFunnel();

  await button(page, 'plan').click();
  await button(page, 'Save locally').click();

  assert.equal(await statusOf(page, 'local'), 'saved here only, stops here');
  for (const id of ['pushed', 'route', 'writes', 'guard', 'preview']) assert.equal(await statusOf(page, id), 'not reached, never pushed', id);
  assert.match(await nodeOf(page, 'local').innerText(), /Saved on this laptop\. No push, so no workflow runs and nobody is told\./);
  assert.equal(await sim(page).locator('[data-fun="summary"]').count(), 0, 'no route was computed');
  assert.equal(await sim(page).getByRole('button', { name: 'Run the guard' }).count(), 0, 'nothing to guard');
  await liveSays(page, 'the funnel stops at local state');

  // Pushing the same event carries it on from the first node.
  await button(page, 'Push signal').click();
  assert.equal(await statusOf(page, 'local'), 'saved');
  assert.equal(await summaryOf(page), 'PR #42 → Blake / Plan review');
  bench.assertNoBenchCalls();
  await shot(page, 'lab24-save-locally-stops-at-the-first-node.png');
});

test('lab24.a1.3.changingTheAssigneeIsRejectedByTheGuardWithNoPreview', async () => {
  const { page, bench } = await openFunnel();
  await pushStage(page, 'story-tasks');

  await button(page, 'Change the assignee').click();
  assert.equal(await button(page, 'Change the assignee').getAttribute('aria-pressed'), 'true');
  assert.equal(await statusOf(page, 'writes'), 'altered');
  assert.match(await nodeOf(page, 'writes').innerText(), /assign-to-user\s+Casey \(casey-qa\) \(changed\)/);
  assert.equal(await statusOf(page, 'guard'), 'not run yet', 'the guard has not been asked yet');
  await button(page, 'Run the guard').click();

  assert.equal(await statusOf(page, 'guard'), 'rejected');
  assert.equal(await statusOf(page, 'preview'), 'no preview');
  assert.equal(await previewCount(page), 0, 'a rejected proposal has no staged preview');
  const verdict = squash(await sim(page).locator('[data-fun="verdict"]').innerText());
  assert.match(verdict, /route mismatch: assign_to_user: casey-qa != blake-lead/);
  assert.match(verdict, /Exit 1: the job fails and nothing is written\./);
  assert.match(verdict, /The allowlist would accept casey-qa\. Only the guard knows the route\./);
  assert.match(await nodeOf(page, 'preview').innerText(), /No preview: nothing is written\./);
  assert.deepEqual(await progress(page), {}, 'a rejection alone does not complete the step');
  await liveSays(page, 'Guard rejected the proposal');
  bench.assertNoBenchCalls();
  await shot(page, 'lab24-3-alter-assignee-rejected-no-preview.png');
});

test('lab24.a1.changingTheStatusIsRejectedToo', async () => {
  const { page, bench } = await openFunnel();
  await pushStage(page, 'epic');

  await button(page, 'Change the status').click();
  await button(page, 'Run the guard').click();

  assert.equal(await statusOf(page, 'guard'), 'rejected');
  assert.match(await sim(page).locator('[data-fun="verdict"]').innerText(), /route mismatch: update_project: status Done != Epic review/);
  assert.doesNotMatch(await sim(page).locator('[data-fun="verdict"]').innerText(), /allowed list/);
  assert.equal(await previewCount(page), 0);
  bench.assertNoBenchCalls();
});

test('lab24.a1.4.restoringTheComputedProposalStagesAPreviewAndNothingIsApplied', async () => {
  const { page, bench } = await openFunnel();
  await pushStage(page, 'story-tasks');
  await button(page, 'Change the assignee').click();
  await button(page, 'Run the guard').click();
  assert.equal(await previewCount(page), 0);

  await button(page, 'Restore the computed proposal').click();

  assert.equal(await statusOf(page, 'guard'), 'passed');
  assert.equal(await statusOf(page, 'preview'), 'staged, nothing applied');
  assert.deepEqual(await previewFields(page), {
    Target: 'PR #42',
    'Notify / work surface': 'Blake (blake-lead) · Pull request',
    Reviewers: 'Dana (dana-dev)',
    'Project status': 'Tasks review',
  });
  assert.match(await nodeOf(page, 'preview').innerText(), /Nothing applied\. staged: true previews every write\./);
  assert.match(await sim(page).locator('[data-fun="verdict"]').innerText(), /Exit 0: every write matches the route\./);
  assert.equal(await statusOf(page, 'writes'), 'as computed');
  assert.equal(await button(page, 'Change the assignee').getAttribute('aria-pressed'), 'false');
  await liveSays(page, 'Staged preview: nothing applied.');
  bench.assertNoBenchCalls();
  await shot(page, 'lab24-4-restore-staged-preview-nothing-applied.png');
});

test('lab24.a1.5.inATwoEventReplayOnlyTheNewestEventIsRouted', async () => {
  const { page, bench } = await openFunnel();
  const earlier = { 'feature-spec': 'epic', plan: 'feature-spec', 'story-tasks': 'plan', implement: 'story-tasks', 'qa-review': 'implement', rework: 'qa-review' };

  await pushStage(page, 'story-tasks', { together: true });

  assert.equal(await summaryOf(page), 'PR #42 → Blake / Tasks review', 'story-tasks is the one routed');
  const passedOver = squash(await sim(page).locator('[data-fun="skipped"]').innerText());
  assert.match(passedOver, /^Passed over: plan\. Blake is never told “Plan review”\. Push each signal on its own\.$/);
  await liveSays(page, 'Only the newest event was routed; plan was passed over.');
  await shot(page, 'lab24-5-two-event-replay-only-the-newest-is-routed.png');

  // Every stage that has an earlier event routes itself and passes the earlier one over.
  const single = {};
  for (const stage of Object.keys(earlier)) {
    await pushStage(page, stage);
    single[stage] = await summaryOf(page);
    assert.equal(await sim(page).locator('[data-fun="skipped"]').count(), 0, `${stage}: one event passes nothing over`);
  }
  for (const [stage, before] of Object.entries(earlier)) {
    await pushStage(page, stage, { together: true });
    assert.equal(await summaryOf(page), single[stage], `${stage} together with ${before}`);
    assert.match(await sim(page).locator('[data-fun="skipped"]').innerText(), new RegExp(`^Passed over: ${before}\\.`));
  }
  // The first stage has no earlier event, so it cannot be pushed together with one.
  await button(page, 'epic').click();
  assert.equal(await button(page, 'Two together').getAttribute('aria-disabled'), 'true');
  assert.match(await sim(page).innerText(), /epic has no earlier event\./);
  await button(page, 'Two together').click({ force: true });
  assert.equal(await button(page, 'One').getAttribute('aria-pressed'), 'true', 'the click on the unavailable choice changed nothing');
  bench.assertNoBenchCalls();
});

test('lab24.a1.6.theWholeFlowWorksByKeyboardAloneWithReducedMotion', async () => {
  await context.close();
  context = await browser.newContext({ viewport: TALL, reducedMotion: 'reduce' });
  const { page, bench } = await openFunnel();
  assert.equal(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches), true);
  // Start from the frame's own Reset button, which is what a keyboard user reaches as they enter the simulation.
  await button(page, 'Reset ↺').focus();

  // 1: Push the default epic with the keyboard, then go back to choose story-tasks.
  await tabTo(page, button(page, 'Push signal'));
  await page.keyboard.press('Enter');
  assert.equal(await sim(page).locator('[data-fun="summary"]').count(), 1, 'Enter pushed epic');
  assert.equal(await summaryOf(page), 'Issue #101 → Avery / Epic review');

  // 2: Choose and push a different stage, using Space and Enter.
  await tabTo(page, button(page, 'story-tasks'), { key: 'Shift+Tab' });
  await page.keyboard.press('Space');
  assert.equal(await button(page, 'story-tasks').getAttribute('aria-pressed'), 'true');
  await tabTo(page, button(page, 'Push signal'));
  await page.keyboard.press('Enter');
  assert.equal(await summaryOf(page), 'PR #42 → Blake / Tasks review');
  assert.equal(await sim(page).locator('[data-fun="reviewers"]').innerText(), 'Dana (dana-dev)');

  // 3: change the assignee and run the guard: rejected, no preview.
  await tabTo(page, button(page, 'Change the assignee'));
  await page.keyboard.press('Space');
  await tabTo(page, button(page, 'Run the guard'));
  await page.keyboard.press('Enter');
  assert.equal(await statusOf(page, 'guard'), 'rejected');
  assert.equal(await previewCount(page), 0);

  // 4: back to the restore button with Shift+Tab, and press it: staged preview, and the step is complete.
  await tabTo(page, button(page, 'Restore the computed proposal'), { key: 'Shift+Tab' });
  await page.keyboard.press('Enter');
  assert.equal(await statusOf(page, 'preview'), 'staged, nothing applied');
  assert.equal((await progress(page))[TASK_PROMPT], true);

  assert.equal(await page.evaluate(() => document.getAnimations().length), 0, 'nothing animates under reduced motion');
  bench.assertNoBenchCalls();
  await shot(page, 'lab24-6-keyboard-with-reduced-motion.png');
});

test('lab24.a1.theStepCompletesOnlyAfterARejectionThenAPreviewAndResetKeepsTheProgress', async () => {
  const { page, bench } = await openFunnel();

  // A preview with no rejection first does not complete it.
  await pushStage(page, 'epic');
  await button(page, 'Run the guard').click();
  assert.equal(await statusOf(page, 'preview'), 'staged, nothing applied');
  assert.deepEqual(await progress(page), {});
  assert.match(await page.locator('.verify-card').first().innerText(), /Finish the simulation above/);

  // Now tamper, see the rejection, and restore: that completes it, once.
  await button(page, 'Change the status').click();
  await button(page, 'Run the guard').click();
  assert.deepEqual(await progress(page), {});
  await button(page, 'Restore the computed proposal').click();
  assert.deepEqual(await progress(page), { [TASK_PROMPT]: true });
  assert.match(await sim(page).locator('.sim-chip').innerText(), /Step complete/);
  assert.match(await page.locator('.verify-card').first().innerText(), /Step complete ✓/);
  await liveSays(page, 'Step complete.');
  assert.match(await page.locator('.rail-track-progress').nth(4).innerText(), /^1\/\d+$/, 'the rail counts it');

  // Reset starts the funnel over and keeps the progress.
  await button(page, 'Reset ↺').click();
  assert.equal(await statusOf(page, 'local'), 'nothing saved yet');
  assert.equal(await previewCount(page), 0);
  assert.deepEqual(await progress(page), { [TASK_PROMPT]: true });
  await liveSays(page, 'Simulation reset.');
  bench.assertNoBenchCalls();
  await shot(page, 'lab24-completes-the-step-and-reset-keeps-it.png');
});

test('lab24.a1.exploringAnotherEventAfterCompletingAnnouncesOnlyWhatThatPushDid', async () => {
  const { page, bench } = await openFunnel();
  const live = sim(page).locator('.sim-live');

  // Finish the step: tamper, see the guard reject it, restore. Only here was anything restored. The live region joins messages that
  // arrive within a moment of each other, so each one is waited for before the next click: what is read is then exactly one push's.
  await pushStage(page, 'epic');
  await liveSays(page, 'Pushed. Issue #101 → Avery / Epic review.');
  await button(page, 'Change the assignee').click();
  await liveSays(page, 'The proposal no longer matches the route.');
  await button(page, 'Run the guard').click();
  await liveSays(page, 'Guard rejected the proposal');
  await button(page, 'Restore the computed proposal').click();
  await liveSays(page, 'Step complete.');
  assert.equal((await progress(page))[TASK_PROMPT], true);
  assert.match(await live.textContent(), /^Guard passed the restored proposal\. .*accept the real one\. Step complete\.$/);

  // Without a Reset, push another event and run the guard on the proposal exactly as computed: nothing was restored this time.
  await button(page, 'story-tasks').click();
  await button(page, 'Push signal').click();
  await liveSays(page, 'Pushed. PR #42 → Blake / Tasks review.');
  await button(page, 'Run the guard').click();
  await liveSays(page, 'Guard passed');

  assert.equal(await live.textContent(), 'Guard passed. Staged preview: nothing applied.');
  assert.equal(await statusOf(page, 'preview'), 'staged, nothing applied');
  assert.equal(await sim(page).locator('.fun-button[aria-pressed="true"]').count(), 0, 'nothing was altered in this push');
  assert.deepEqual(await previewFields(page), {
    Target: 'PR #42',
    'Notify / work surface': 'Blake (blake-lead) · Pull request',
    Reviewers: 'Dana (dana-dev)',
    'Project status': 'Tasks review',
  });
  bench.assertNoBenchCalls();
  await shot(page, 'lab24-fresh-push-after-completing-announces-only-its-own-pass.png');
});

test('lab24.a1.restoringARejectedReplayAfterCompletionAnnouncesRestorationWithoutRecompleting', async () => {
  const { page, bench } = await openFunnel();
  await button(page, 'Push signal').click();
  await button(page, 'Change the assignee').click();
  await button(page, 'Run the guard').click();
  await button(page, 'Restore the computed proposal').click();
  await liveSays(page, 'Step complete.');

  await pushStage(page, 'story-tasks', { together: true });
  await liveSays(page, 'Only the newest event was routed');
  await button(page, 'Change the status').click();
  await liveSays(page, 'The proposal no longer matches the route.');
  await button(page, 'Run the guard').click();
  await liveSays(page, 'Guard rejected the proposal');
  assert.equal(await previewCount(page), 0);
  await button(page, 'Restore the computed proposal').click();
  await liveSays(page, 'Guard passed');

  assert.equal(
    await sim(page).getByRole('status').textContent(),
    'Guard passed the restored proposal. Staged preview: nothing applied. You saw the guard reject a tampered route and accept the real one.',
  );
  assert.equal(await statusOf(page, 'preview'), 'staged, nothing applied');
  assert.equal((await previewFields(page)).Target, 'PR #42');
  assert.deepEqual(await progress(page), { [TASK_PROMPT]: true });
  bench.assertNoBenchCalls();
});

test('lab24.a1.theFunnelFitsTheManualColumnAndAPhoneWithNoHorizontalScroll', async () => {
  // At 390 px the studio leaves the manual about 190 px beside its rail, and a long inline <code> elsewhere in the step (the
  // privilege note, the closed reference drawer) can run wider there. So this is about the simulation: the page does not
  // scroll sideways, the frame stays inside the manual's content box, and nothing inside the frame sticks out of it.
  for (const viewport of [TALL, { width: 390, height: 844 }]) {
    const phone = await browser.newContext({ viewport });
    const page = await openStep(phone, studio.base, { lab: 24, stepIdx: 0 });
    await pushStage(page, 'rework', { together: true });
    await button(page, 'Change the assignee').click();
    await button(page, 'Run the guard').click();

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
    await shot(page, `lab24-no-horizontal-overflow-${viewport.width}.png`);
    await phone.close();
  }
});

test('lab24.a1.completingTheStepAtPhoneWidthKeepsTheCompletionChipInsideTheFrame', async () => {
  // Completing the step puts the kit's "✓ Step complete" chip in the frame's head. At 390 px the studio leaves the manual about
  // 190 px, so that head is about 108 px wide, and a chip that does not wrap stuck out of the frame and made it scroll sideways.
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  try {
    const page = await openStep(phone, studio.base, { lab: 24, stepIdx: 0 });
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

    await button(page, 'Push signal').click();
    await button(page, 'Change the assignee').click();
    await button(page, 'Run the guard').click();
    await button(page, 'Restore the computed proposal').click();
    await liveSays(page, 'Step complete.');
    assert.equal((await progress(page))[TASK_PROMPT], true);

    const chip = sim(page).locator('.sim-chip');
    assert.equal(squash(await chip.textContent()), '✓ Step complete', 'the chip is there, whole, and says so');
    assert.deepEqual(await fit(), { sideways: 0, beyondTheFrame: [] }, 'the frame still fits with the chip in its head');
    bench.assertNoBenchCalls();
    await chip.scrollIntoViewIfNeeded();
    await shot(page, 'lab24-390px-completion-chip-fits-the-frame.png');

    // A learner who comes back to the finished step meets the same chip the moment the page opens, with nothing done this visit.
    await page.reload();
    await chip.waitFor();
    assert.deepEqual(await fit(), { sideways: 0, beyondTheFrame: [] }, 'the frame fits when the step opens already complete');
    bench.assertNoBenchCalls();
  } finally {
    await phone.close();
  }
});

test('lab24.a1.theFunnelsPartOfTheStepStaysWithinAboutTwoHundredFiftyVisibleWordsInEveryState', async () => {
  // The task editor below the funnel is a second simulation with its own budget (lab24.b2.10); `visibleWords` leaves its frame out.
  const { page } = await openFunnel();
  const counts = { start: await visibleWords(page) };

  await pushStage(page, 'rework', { together: true });
  counts.pushedWithAReplay = await visibleWords(page);
  await button(page, 'Change the assignee').click();
  await button(page, 'Run the guard').click();
  counts.rejected = await visibleWords(page);
  await button(page, 'Restore the computed proposal').click();
  counts.previewed = await visibleWords(page);

  for (const [state, words] of Object.entries(counts)) assert.ok(words <= 250, `${state}: ${words} visible words`);
  assert.ok(counts.start >= 100, `the count is real: ${counts.start} words at the start`);
});

// ── A2: the figure ───────────────────────────────────────────────────────────

test('lab24.a2.theFigureFollowsThePrivilegeNoteAndEnlargeEscAndTheTextDescriptionAllWork', async () => {
  const { page, bench } = await openFunnel();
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
  assert.match(await figure.locator('figcaption').innerText(), /implement\/T016.*rework\/T016/s);
  assert.match(await figure.locator('img').first().getAttribute('alt'), /^Lab 24 live execution capture: Stage event routing funnel/);

  // The text description opens and holds the SVG's own description.
  await figure.locator('details.kit-figure-desc > summary').click();
  assert.match(await figure.locator('details.kit-figure-desc').innerText(), /Column 1 shows a committed stage event/);

  // Enlarge opens a modal dialog with the picture and the zoom buttons; Esc closes it and focus goes back to the button.
  const enlarge = figure.getByRole('button', { name: 'Enlarge ⤢' });
  await enlarge.click();
  const dialog = page.locator('dialog.kit-dialog[open]');
  await dialog.waitFor();
  assert.match(await dialog.locator('.kit-dialog-title').innerText(), /^Lab 24 live execution capture/);
  assert.equal(await dialog.locator('img').count(), 1);
  assert.deepEqual(await dialog.locator('.kit-zoom button').allInnerTexts(), ['Fit', '100%', '150%']);
  await shot(page, 'lab24-figure-enlarged.png');
  await page.keyboard.press('Escape');
  await page.locator('dialog.kit-dialog[open]').waitFor({ state: 'detached' });
  assert.equal(await enlarge.evaluate((element) => element === document.activeElement), true, 'focus returns to Enlarge');
  bench.assertNoBenchCalls();
  await shot(page, 'lab24-figure-closed.png');
});

// ── A3: the optional bench (local only: the hosted studio's bench needs a sign-in this test never makes) ────────

test('lab24.a3.theBenchDrawerKeepsTheCardAndTheCmdAndTheOptionalVerifyStillPasses', async (t) => {
  if (benchOnly(t)) return;
  const page = await openStep(context, studio.base, { lab: 24, stepIdx: 0 });
  const drawer = page.locator('details.bench-drawer');

  assert.equal(await page.locator('details.bench-drawer').count(), 1, 'one bench drawer');
  assert.equal(await drawer.getAttribute('open'), null, 'closed until the learner opens it');
  assert.equal(await page.locator('.manual .snippet').first().isVisible(), false, 'the cards are inside the closed drawer');
  await drawer.locator('summary').click();
  const card = fileCard(page, TASKS_PATH);
  await card.getByRole('button', { name: 'Insert for me ▸', exact: true }).click();
  await card.getByRole('button', { name: 'Written ✓', exact: true }).waitFor();

  const cmd = page.locator('.manual .snippet').filter({ has: page.getByRole('button', { name: 'Run it ▸', exact: true }) });
  assert.equal(await cmd.count(), 1, 'exactly one Cmd');
  assert.equal(await cmd.locator('.snippet-head span').first().innerText(), 'Validate the task prompt, compute the route, and audit PR approvals');
  await page.getByRole('button', { name: 'Terminal', exact: true }).click();
  await cmd.getByRole('button', { name: 'Run it ▸', exact: true }).click();
  await page.locator('.terminal .term-line', { hasText: 'rework_rounds: 1 of 2' }).first().waitFor();

  const terminal = squash(await page.locator('.terminal .term-scroll').innerText());
  assert.ok(
    terminal.includes('{"agent":"task-executor","tier":"standard","model":"claude-sonnet-5","fallback_model":"claude-opus-5.5","execution":"agent"}'),
    `the T014 dispatch is byte-for-byte the pinned one:\n${terminal}`,
  );
  assert.equal(await page.locator('.terminal .term-line.error').count(), 0, 'the Cmd runs cleanly');

  // The optional Verify card passes on the same file, and it completes the step as it always did.
  const verify = page.locator('.verify-card').getByRole('button', { name: 'Verify ▸', exact: true });
  await verify.click();
  await page.locator('.verify-msg.pass').waitFor();
  assert.match(await page.locator('.verify-msg.pass').innerText(), /Executable task prompt verified/);
  assert.equal((await progress(page))[TASK_PROMPT], true);
  await shot(page, 'lab24-a3-bench-cmd-runs-cleanly-and-verify-passes.png');
});

test('lab24.a3.dispatchingT016AgainstTheT014OnlyCardIsRefusedInsteadOfFallingBackToT014', async (t) => {
  if (benchOnly(t)) return;
  const page = await openStep(context, studio.base, { lab: 24, stepIdx: 0 });
  await page.locator('details.bench-drawer > summary').click();
  const card = fileCard(page, TASKS_PATH);
  await card.getByRole('button', { name: 'Insert for me ▸', exact: true }).click();
  await card.getByRole('button', { name: 'Written ✓', exact: true }).waitFor();

  await page.getByRole('button', { name: 'Terminal', exact: true }).click();
  await page.getByLabel('Terminal input').fill('clear');
  await page.getByLabel('Terminal input').press('Enter');
  await page.waitForFunction(() => document.querySelectorAll('.terminal .term-line, .terminal .term-cmd').length === 0);
  await page.getByLabel('Terminal input').fill('node labs/fixtures/lab24/contoso-sdlc/scripts/validate-tasks.mjs specs/001-enrollment-cap/tasks.md --dispatch T016');
  await page.getByLabel('Terminal input').press('Enter');
  await page.locator('.terminal .term-line.error', { hasText: 'validate-tasks.mjs: no task T016' }).first().waitFor();

  const terminal = squash(await page.locator('.terminal .term-scroll').innerText());
  assert.ok(!terminal.includes('"agent"'), `no dispatch JSON: ${terminal}`);
  assert.ok(terminal.includes('validate-tasks.mjs: no task T016'));
  await shot(page, 'lab24-a3-dispatch-t016-without-a-t016-block.png');
});

test('lab24.a3.dispatchingT016AfterSavingItUsesTheNewTaskFields', async (t) => {
  if (benchOnly(t)) return;
  const page = await openStep(context, studio.base, { lab: 24, stepIdx: 0 });
  await page.locator('details.bench-drawer > summary').click();
  const card = fileCard(page, TASKS_PATH);
  await card.getByRole('button', { name: 'Insert for me ▸', exact: true }).click();
  await card.getByRole('button', { name: 'Written ✓', exact: true }).waitFor();
  // Inserting the card also opens it in Files; do not trigger a second read of it.
  const editor = page.getByRole('textbox', { name: `Editing ${TASKS_PATH}` });
  const original = await editor.inputValue();
  const t014Start = original.indexOf('- [ ] T014 ');
  assert.ok(t014Start >= 0, 'the file starts with the pinned T014 task, not T016');
  const t016 = original.slice(t014Start)
    .replace('T014 [US1] Create the capacity rule', 'T016 [US1] Review the capacity boundary')
    .replace('agent: task-executor', 'agent: qa-reviewer')
    .replace('tier: standard', 'tier: premium')
    .replace('fallback_tier: premium', 'fallback_tier: cheap')
    .replace('  correlation_key:', '  supersedes: T014\n  correlation_key:')
    .replace('/implement/T014/', '/rework/T016/');

  const edited = `${original.trimEnd()}\n\n${t016}`;
  await editor.fill(edited);
  const [saved] = await Promise.all([
    page.waitForResponse((response) => response.request().method() === 'PUT' && response.url().endsWith('/api/sandbox/file')),
    page.getByRole('button', { name: 'Save ▸', exact: true }).click(),
  ]);
  assert.ok(saved.ok(), 'Files saves the edited task list to the local bench');
  const readBack = await context.request.get(`${studio.base}/api/sandbox/file`, { params: { path: TASKS_PATH } });
  assert.equal((await readBack.json()).content, edited);

  await page.getByRole('button', { name: 'Terminal', exact: true }).click();
  const input = page.getByLabel('Terminal input');
  await input.fill(`node labs/fixtures/lab24/contoso-sdlc/scripts/validate-tasks.mjs ${TASKS_PATH} --dispatch T016`);
  await input.press('Enter');
  const dispatch = page.locator('.terminal .term-line', { hasText: '"agent":' });
  assert.equal(
    await dispatch.textContent({ timeout: 10_000 }),
    'SIM{"agent":"qa-reviewer","tier":"premium","model":"claude-opus-5.5","fallback_model":"claude-haiku-5.5","execution":"agent"}',
  );
  await shot(page, 'lab24-a3-dispatch-saved-t016.png');
});

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// Loop B
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════

/**
 * How far the `index`th simulation frame, and anything inside it, sticks out past the frame's own edge or the manual's column, and
 * whether the page scrolls sideways. Fitting means all zeros and an empty list.
 */
const fitOf = (page, index) =>
  page.evaluate((at) => {
    const frame = document.querySelectorAll('section.sim-frame')[at];
    const edge = frame.getBoundingClientRect().right;
    const inner = document.querySelector('.manual-inner');
    const column = inner.getBoundingClientRect().right - parseFloat(getComputedStyle(inner).paddingRight);
    return {
      page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      sideways: frame.scrollWidth - frame.clientWidth,
      frameBeyondTheColumn: Math.max(0, Math.round(edge - column)),
      beyondTheFrame: [...frame.querySelectorAll('*')]
        .filter((element) => element.getBoundingClientRect().right > edge + 1)
        .map((element) => `${element.tagName}.${element.className}`),
    };
  }, index);
const FITS = { page: 0, sideways: 0, frameBeyondTheColumn: 0, beyondTheFrame: [] };

// ── B2: break and repair T014, the first step's second frame ─────────────────

/** What the bench's `--dispatch T014` prints for the healthy task: the editor must give back exactly this. */
const HEALTHY_DISPATCH = '{"agent":"task-executor","tier":"standard","model":"claude-sonnet-5","fallback_model":"claude-opus-5.5","execution":"agent"}';
const FILE = {
  route: 'src/routes/students.ts',
  repo: 'src/repos/student-repo.ts',
  tests: 'tests/student-repo.test.ts',
  entity: 'src/entities/course.ts',
};
const SIZING = 'sizing: more than 3 owned files, split the task';
const OVERLAP = `${FILE.entity} is both owned and do-not-modify`;
const MODEL_AS_TIER = 'tier claude-sonnet-5 is not a registry tier (cheap, standard, premium)';
const MISSING_TIER = 'missing fields: tier';
const SAME_TIER = 'fallback_tier must differ from tier';

const editorFrame = (page) => page.locator('section.sim-frame').nth(1);
const editorButton = (page, name) => editorFrame(page).getByRole('button', { name, exact: true });
const ownedField = (page) => editorFrame(page).locator('[data-ted="owned_files"]');
const tierField = (page) => editorFrame(page).locator('[data-ted="tier"]');
const tierInput = (page) => tierField(page).getByLabel('tier', { exact: true });
const repairIn = (field) => field.getByRole('button', { name: 'Repair', exact: true });
const errorsIn = async (field) => (await field.locator('[data-ted="error"]').allInnerTexts()).map(withoutMark);
const takeOn = (page, file) => editorButton(page, file).click();
const ownedCount = async (page) => squash(await ownedField(page).locator('[data-ted="count"]').innerText());
const dispatchShown = async (page) => squash(await editorFrame(page).locator('[data-ted="dispatch"]').textContent());
const blockedCount = (page) => editorFrame(page).locator('[data-ted="blocked"]').count();
const editorPreviewCount = (page) => editorFrame(page).locator('[data-ted="preview"]').count();
const drawerOf = (page, title) => editorFrame(page).locator('details', { hasText: title });
const editorSays = (page, text) => liveSaysIn(page, 1, text);

/** Every file toggle's `aria-pressed`, in the order the editor lists them. */
const pressedFiles = async (page) => {
  const pressed = {};
  for (const file of Object.values(FILE)) pressed[file] = await editorButton(page, file).getAttribute('aria-pressed');
  return pressed;
};
const NONE_PRESSED = { [FILE.route]: 'false', [FILE.repo]: 'false', [FILE.tests]: 'false', [FILE.entity]: 'false' };

test('lab24.b2.theEditorIsAnAmberSimulatedSubsetBelowTheFunnelAndStartsWithTheBenchsExactHealthyDispatch', async () => {
  const { page, bench } = await openFunnel();
  const frame = editorFrame(page);

  assert.equal(await page.locator('section.sim-frame').count(), 2);
  assert.match(await frame.locator('.badge.sim').innerText(), /simulated/i);
  assert.match(await frame.innerText(), /Break and repair T014's task prompt/);
  assert.match(await frame.innerText(), /Simulated subset of validate-tasks\.mjs\./);
  assert.match(await frame.innerText(), /canEnroll.*add a 4th owned file.*repair before Step 2/s);
  assert.match(await frame.locator('.sim-foot').innerText(), /Simulated in your browser/);
  const funnelFirst = await page.evaluate(() => {
    const [first, second] = document.querySelectorAll('section.sim-frame');
    return Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING) && Boolean(first.querySelector('[data-fun-node]'));
  });
  assert.equal(funnelFirst, true, 'the funnel comes first and the editor follows it');

  assert.equal(await blockedCount(page), 0);
  assert.equal(squash(await frame.locator('.ted-caption').innerText()), '✓ Registry-resolved dispatch preview. Nothing ran.');
  assert.equal(squash(await frame.locator('[data-ted="resolution"]').innerText()), 'tier standard → claude-sonnet-5, fallback_tier premium → claude-opus-5.5');
  assert.equal(await drawerOf(page, 'Dispatch JSON').getAttribute('open'), null, 'raw dispatch JSON starts in a closed disclosure');
  assert.equal(await dispatchShown(page), HEALTHY_DISPATCH);
  assert.equal(await ownedCount(page), '1 of 3 allowed');
  assert.match(await ownedField(page).locator('[data-ted="locked"]').innerText(), /src\/services\/enrollment-cap\.ts/);
  assert.equal(await tierInput(page).inputValue(), 'standard');
  assert.deepEqual(await pressedFiles(page), NONE_PRESSED);
  assert.deepEqual(await progress(page), {}, 'only the funnel completes the step');
  bench.assertNoBenchCalls();
  await shot(page, 'lab24-b2-editor-healthy-dispatch-preview.png');
});

test('lab24.b2.1.aFourthOwnedFileIsRejectedOnThatFieldAloneAndBlocksThePreview', async () => {
  const { page, bench } = await openFunnel();
  const frame = editorFrame(page);

  // Three owned files is the limit, and is allowed: the one on the task line and two more.
  await takeOn(page, FILE.route);
  await takeOn(page, FILE.repo);
  assert.equal(await ownedCount(page), '3 of 3 allowed');
  assert.equal(await blockedCount(page), 0, 'three owned files is within the limit');
  assert.equal(await editorButton(page, FILE.route).getAttribute('aria-pressed'), 'true');

  await takeOn(page, FILE.tests);

  assert.equal(await ownedCount(page), '4 of 3 allowed');
  assert.deepEqual(await errorsIn(ownedField(page)), [SIZING]);
  assert.deepEqual(await errorsIn(tierField(page)), [], 'the tier field is not the one at fault');
  assert.equal(await blockedCount(page), 1);
  assert.equal(await editorPreviewCount(page), 0);
  assert.equal(await frame.locator('[data-ted="dispatch"]').count(), 0, 'no dispatch while the task is rejected');
  assert.equal(await drawerOf(page, 'Plain-language prompt').count(), 0, 'a rejected task gets no plain-language prompt');
  assert.match(squash(await frame.locator('[data-ted="blocked"]').innerText()), /^✕ Preview blocked\. Fix every fault above before moving on, or Reset\./);
  const pointsAt = await ownedField(page).getAttribute('aria-describedby');
  assert.ok(pointsAt, 'the field points at its own error');
  assert.equal(withoutMark(await page.evaluate((id) => document.getElementById(id)?.textContent ?? '', pointsAt)), SIZING);
  await editorSays(page, `Took on ${FILE.tests}: 4 of 3 files. Preview blocked. ${SIZING}.`);
  assert.deepEqual(await progress(page), {});
  bench.assertNoBenchCalls();
  await shot(page, 'lab24-b2-1-fourth-owned-file-sizing-error-blocks-the-preview.png');
});

test('lab24.b2.2.aProtectedPathInOwnedFilesIsRejectedAsBothOwnedAndDoNotModify', async () => {
  const { page, bench } = await openFunnel();

  await takeOn(page, FILE.entity);

  assert.equal(await ownedCount(page), '2 of 3 allowed', 'this is not a sizing problem');
  assert.deepEqual(await errorsIn(ownedField(page)), [OVERLAP]);
  assert.deepEqual(await errorsIn(tierField(page)), []);
  assert.equal(await blockedCount(page), 1);
  assert.equal(await editorPreviewCount(page), 0);
  assert.match(await ownedField(page).innerText(), /do_not_modify: src\/entities\/course\.ts/, 'the protected path is shown beside the field');
  await editorSays(page, `Took on ${FILE.entity}: 2 of 3 files. Preview blocked. ${OVERLAP}.`);

  // Dropping the file again is enough: no Repair needed, and the preview is the exact healthy one.
  await takeOn(page, FILE.entity);
  assert.equal(await blockedCount(page), 0);
  assert.equal(await dispatchShown(page), HEALTHY_DISPATCH);
  bench.assertNoBenchCalls();
  await shot(page, 'lab24-b2-2-protected-path-in-owned-files.png');
});

test('lab24.b2.3.aModelNameInTierIsRejectedAsNotARegistryTierAndTheOtherFieldStaysClean', async () => {
  const { page, bench } = await openFunnel();

  await tierInput(page).fill('claude-sonnet-5');

  assert.deepEqual(await errorsIn(tierField(page)), [MODEL_AS_TIER]);
  assert.equal(await tierInput(page).getAttribute('aria-invalid'), 'true');
  assert.deepEqual(await errorsIn(ownedField(page)), [], 'the owned files are not the problem');
  assert.equal(await blockedCount(page), 1);
  assert.equal(await editorPreviewCount(page), 0);
  assert.equal(await editorFrame(page).locator('[data-ted="dispatch"]').count(), 0);
  await editorSays(page, `Preview blocked. ${MODEL_AS_TIER}.`);
  await shot(page, 'lab24-b2-3-model-name-in-tier.png');

  // An empty tier is a different failure: the field is missing, and nothing else is checked.
  await tierInput(page).fill('');
  assert.deepEqual(await errorsIn(tierField(page)), [MISSING_TIER]);
  assert.equal(await tierInput(page).getAttribute('aria-invalid'), 'true');
  // The fallback tier is premium, so premium cannot also be the tier.
  await tierInput(page).fill('premium');
  assert.deepEqual(await errorsIn(tierField(page)), [SAME_TIER]);
  // A registry tier that is not the fallback is sound: a different dispatch, from the registry, for the task as edited.
  await tierInput(page).fill('cheap');
  assert.equal(await blockedCount(page), 0);
  assert.equal(await tierInput(page).getAttribute('aria-invalid'), null);
  assert.deepEqual(JSON.parse(await dispatchShown(page)), {
    agent: 'task-executor',
    tier: 'cheap',
    model: 'claude-haiku-5.5',
    fallback_model: 'claude-opus-5.5',
    execution: 'agent',
  });
  bench.assertNoBenchCalls();
});

test('lab24.b2.typingMoreOfTheSameInvalidTierUpdatesTheErrorWithoutAnnouncingAgain', async () => {
  const { page, bench } = await openFunnel();
  const tier = tierInput(page);
  const live = editorFrame(page).getByRole('status');
  await page.clock.install();
  await tier.fill('cl');
  await page.clock.runFor(100); // Let the frame's first polite announcement settle.
  const first = 'Preview blocked. tier cl is not a registry tier (cheap, standard, premium).';
  assert.equal(await live.textContent(), first);

  await tier.press('End');
  await tier.press('a');
  await page.clock.runFor(100);
  assert.deepEqual(await errorsIn(tierField(page)), ['tier cla is not a registry tier (cheap, standard, premium)']);
  assert.equal(await live.textContent(), first, 'the same type of error does not interrupt the reader again');

  await tier.fill('standard');
  await page.clock.runFor(100);
  assert.match(await live.textContent(), /No problems\. Dispatch preview/);
  assert.equal(await dispatchShown(page), HEALTHY_DISPATCH);
  bench.assertNoBenchCalls();
});

test('lab24.b2.4.repairingEachFieldClearsOnlyThatFieldAndTheLastRepairRestoresTheExactHealthyDispatch', async () => {
  const { page, bench } = await openFunnel();
  for (const file of [FILE.route, FILE.repo, FILE.tests]) await takeOn(page, file);
  await tierInput(page).fill('claude-sonnet-5');
  assert.deepEqual(await errorsIn(ownedField(page)), [SIZING]);
  assert.deepEqual(await errorsIn(tierField(page)), [MODEL_AS_TIER]);
  assert.equal(await editorFrame(page).getByRole('button', { name: 'Repair', exact: true }).count(), 2, 'one Repair for each field at fault');
  await shot(page, 'lab24-b2-4-both-fields-broken-before-repair.png');

  await repairIn(ownedField(page)).click();

  assert.deepEqual(await errorsIn(ownedField(page)), []);
  assert.deepEqual(await errorsIn(tierField(page)), [MODEL_AS_TIER], 'repairing the files left the tier alone');
  assert.equal(await blockedCount(page), 1, 'still blocked while the tier is wrong');
  assert.equal(await ownedCount(page), '1 of 3 allowed');
  assert.deepEqual(await pressedFiles(page), NONE_PRESSED);
  assert.equal(await tierInput(page).inputValue(), 'claude-sonnet-5');
  await editorSays(page, 'Repaired.');

  await repairIn(tierField(page)).click();

  assert.equal(await blockedCount(page), 0);
  assert.equal(await dispatchShown(page), HEALTHY_DISPATCH, 'the exact dispatch the bench prints for T014');
  assert.equal(await tierInput(page).inputValue(), 'standard');
  assert.equal(await editorFrame(page).locator('[data-ted="error"]').count(), 0);
  await editorSays(page, 'Repaired. No problems. Dispatch preview: tier standard resolves to claude-sonnet-5, fallback_tier premium to claude-opus-5.5.');
  assert.deepEqual(await progress(page), {}, 'the editor is not what completes the step');
  bench.assertNoBenchCalls();
  await shot(page, 'lab24-b2-4-repaired-exact-healthy-dispatch.png');
});

test('lab24.b2.5.resetRestoresTheExactHealthyDispatchAfterEveryBreakAtOnceAndLeavesTheFunnelAlone', async () => {
  const { page, bench } = await openFunnel();
  await button(page, 'Push signal').click();
  assert.equal(await summaryOf(page), 'Issue #101 → Avery / Epic review');
  for (const file of [FILE.entity, FILE.route, FILE.repo, FILE.tests]) await takeOn(page, file);
  await tierInput(page).fill('claude-sonnet-5');
  assert.deepEqual(await errorsIn(ownedField(page)), [SIZING, OVERLAP]);
  assert.deepEqual(await errorsIn(tierField(page)), [MODEL_AS_TIER]);

  await editorButton(page, 'Reset ↺').click();

  assert.equal(await blockedCount(page), 0);
  assert.equal(await dispatchShown(page), HEALTHY_DISPATCH);
  assert.equal(await ownedCount(page), '1 of 3 allowed');
  assert.equal(await tierInput(page).inputValue(), 'standard');
  assert.deepEqual(await pressedFiles(page), NONE_PRESSED);
  assert.equal(await editorFrame(page).locator('[data-ted="error"]').count(), 0);
  assert.equal(await summaryOf(page), 'Issue #101 → Avery / Epic review', "the editor's Reset does not reset the funnel");
  bench.assertNoBenchCalls();
});

test('lab24.b2.6.theDispatchYamlAndPlainLanguagePromptAreClosedDrawersThatFollowTheEdits', async () => {
  const { page, bench } = await openFunnel();
  const dispatchDrawer = drawerOf(page, 'Dispatch JSON');
  const yaml = drawerOf(page, 'Generated YAML');
  const prompt = drawerOf(page, 'Plain-language prompt');

  assert.equal(await dispatchDrawer.getAttribute('open'), null, 'the dispatch JSON starts closed');
  assert.equal(await yaml.getAttribute('open'), null, 'the YAML starts closed');
  assert.equal(await prompt.getAttribute('open'), null, 'the prompt starts closed');
  await dispatchDrawer.locator('summary').click();
  assert.equal(await dispatchDrawer.locator('[data-ted="dispatch"]').innerText(), HEALTHY_DISPATCH);
  await yaml.locator('summary').click();
  const shown = await yaml.locator('[data-ted="yaml"]').innerText();
  assert.match(shown, /^objective: /m);
  assert.match(shown, /^owned_files:\n {2}- src\/services\/enrollment-cap\.ts$/m);
  assert.match(shown, /^tier: standard$/m);
  assert.match(shown, /^fallback_tier: premium$/m);

  await takeOn(page, FILE.route);
  await tierInput(page).fill('cheap');
  const edited = await yaml.locator('[data-ted="yaml"]').innerText();
  assert.match(edited, /^owned_files:\n {2}- src\/services\/enrollment-cap\.ts\n {2}- src\/routes\/students\.ts$/m);
  assert.match(edited, /^tier: cheap$/m);

  // The plain-language prompt is the task in sentences: it exists for a task the validator accepts, and says what the preview did not do.
  await prompt.locator('summary').click();
  const sentences = await prompt.locator('[data-ted="prompt"]').innerText();
  assert.match(sentences, /^Deliverable: /m);
  assert.match(sentences, /^You own only:\n- src\/services\/enrollment-cap\.ts\n- src\/routes\/students\.ts$/m);
  assert.match(sentences, /^Done when `/m);
  assert.match(await prompt.innerText(), /The preview did not run /);

  // A task the validator rejects gets no prompt, and the YAML shows what was rejected.
  await takeOn(page, FILE.repo);
  await takeOn(page, FILE.tests);
  assert.equal(await drawerOf(page, 'Plain-language prompt').count(), 0);
  assert.match(await yaml.locator('[data-ted="yaml"]').innerText(), /^ {2}- tests\/student-repo\.test\.ts$/m);
  assert.equal(await editorFrame(page).locator('[data-ted="dispatch"]').count(), 0, 'no dispatch for a rejected task');
  assert.deepEqual(await progress(page), {});
  bench.assertNoBenchCalls();
  await shot(page, 'lab24-b2-6-yaml-and-prompt-drawers.png');
});

test('lab24.b2.7.hostileAndOverlongTextInTierIsKeptOutAndNeverBecomesMarkup', async () => {
  const { page, bench } = await openFunnel();
  const dialogs = watchDialogs(page);

  await tierInput(page).fill('<img src=x onerror=alert(1)>');
  assert.equal(await tierInput(page).inputValue(), 'imgsrcxonerroralert1', 'only letters, digits, dots, dashes and underscores get in');
  assert.deepEqual(await errorsIn(tierField(page)), ['tier imgsrcxonerroralert1 is not a registry tier (cheap, standard, premium)']);
  assert.equal(await page.locator('img[src="x"]').count(), 0, 'nothing was turned into markup');
  assert.equal(await editorFrame(page).locator('[data-ted="error"] > :not([aria-hidden="true"])').count(), 0, 'the error is text, with nothing but its mark inside it');

  await tierInput(page).fill('a'.repeat(100));
  assert.equal((await tierInput(page).inputValue()).length, 40, 'a model-name-sized field, not a text box');
  await tierInput(page).fill('"; drop table tasks; --');
  assert.equal(await tierInput(page).inputValue(), 'droptabletasks--');
  await page.waitForTimeout(150);
  assert.deepEqual(dialogs, [], 'no script ran');
  bench.assertNoBenchCalls();
});

test('lab24.b2.8.theEditorWorksByKeyboardAloneWithReducedMotionAndRepairKeepsTheKeyboardInTheFieldItRepaired', async () => {
  await context.close();
  context = await browser.newContext({ viewport: TALL, reducedMotion: 'reduce' });
  const { page, bench } = await openFunnel();
  assert.equal(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches), true);
  await editorButton(page, 'Reset ↺').focus();

  // Space takes on three more files, one Tab apart: the fourth owned file is the one too many.
  for (const file of [FILE.route, FILE.repo, FILE.tests]) {
    await tabTo(page, editorButton(page, file));
    await page.keyboard.press('Space');
  }
  assert.equal(await ownedCount(page), '4 of 3 allowed');
  assert.deepEqual(await errorsIn(ownedField(page)), [SIZING]);

  // Repair is a real button the keyboard reaches; once it has repaired the field it is gone, and focus must not go with it.
  await tabTo(page, repairIn(ownedField(page)));
  await page.keyboard.press('Enter');
  assert.equal(await ownedCount(page), '1 of 3 allowed');
  assert.deepEqual(
    await page.evaluate(() => ({ tag: document.activeElement?.tagName, inOwnedFiles: Boolean(document.activeElement?.closest('[data-ted="owned_files"]')) })),
    { tag: 'BUTTON', inOwnedFiles: true },
    'focus stayed in the owned files after the Repair button went away',
  );

  // The tier is typed with the keyboard; one Repair puts it back and focus lands in the field.
  await tabTo(page, tierInput(page));
  await page.keyboard.type('claude-sonnet-5');
  assert.deepEqual(await errorsIn(tierField(page)), [MODEL_AS_TIER]);
  await tabTo(page, repairIn(tierField(page)));
  await page.keyboard.press('Enter');
  assert.equal(await dispatchShown(page), HEALTHY_DISPATCH);
  assert.equal(await tierInput(page).evaluate((element) => element === document.activeElement), true, 'focus is in the tier field');

  assert.equal(await page.evaluate(() => document.getAnimations().length), 0, 'nothing animates under reduced motion');
  bench.assertNoBenchCalls();
  await shot(page, 'lab24-b2-8-keyboard-with-reduced-motion.png');
});

test('lab24.b2.9.theEditorFitsTheManualColumnAndAPhoneWithNoHorizontalScroll', async () => {
  for (const viewport of [TALL, PHONE]) {
    const wide = await browser.newContext({ viewport });
    try {
      const page = await openStep(wide, studio.base, { lab: 24, stepIdx: 0 });
      for (const file of [FILE.route, FILE.repo, FILE.tests, FILE.entity]) await takeOn(page, file);
      await tierInput(page).fill('claude-sonnet-5');
      await drawerOf(page, 'Generated YAML').locator('summary').click();
      assert.deepEqual(await fitOf(page, 1), FITS, `${viewport.width}px wide, broken, with the YAML open`);
      await editorButton(page, 'Reset ↺').click();
      await drawerOf(page, 'Plain-language prompt').locator('summary').click();
      assert.deepEqual(await fitOf(page, 1), FITS, `${viewport.width}px wide, healthy, with the prompt open`);
      await shot(page, `lab24-b2-no-horizontal-overflow-${viewport.width}.png`);
    } finally {
      await wide.close();
    }
  }
});

/** The common rule's target for a step's own writing, outside drawers and the privilege note. */
const WORD_TARGET = 250;
/** What the editor frame alone may hold in any state its two fields can reach, drawers closed. */
const EDITOR_FRAME_BUDGET = 115;
/** The whole first step with combined errors across both simulations (rework replay + both fields tampered + all editor faults). */
const FIRST_STEP_COMBINED_BUDGET = 410;

test('lab24.b2.completingTheFunnelHandsOffToTheTaskEditorBelow', async () => {
  const { page, bench } = await openFunnel();

  await button(page, 'Push signal').click();
  await button(page, 'Change the assignee').click();
  await button(page, 'Run the guard').click();
  await button(page, 'Restore the computed proposal').click();

  assert.equal(squash(await sim(page).locator('[data-fun="handoff"]').innerText()), 'Next below: break and repair T014 before Step 2.');
  bench.assertNoBenchCalls();
});

test('lab24.b2.10.theFirstStepOpensWithinTheWordTargetAndMeasuresWholeStepCombinedErrors', async (t) => {
  const { page } = await openFunnel();
  const counts = { start: await strictWords(page), editorHealthy: await strictWords(page, 1) };

  for (const file of [FILE.route, FILE.repo, FILE.tests]) await takeOn(page, file);
  counts.editorFourthFile = await strictWords(page, 1);
  await takeOn(page, FILE.entity);
  counts.editorFourthAndProtected = await strictWords(page, 1);
  await tierInput(page).fill('claude-sonnet-5');
  counts.editorCombined = await strictWords(page, 1);
  counts.stepEditorCombined = await strictWords(page);

  // Measure the whole first step when BOTH simulations show their fullest error states simultaneously.
  await pushStage(page, 'rework', { together: true });
  await button(page, 'Change the assignee').click();
  await button(page, 'Change the status').click();
  await button(page, 'Run the guard').click();
  counts.stepFunnelAndEditorCombined = await strictWords(page);

  await editorButton(page, 'Reset ↺').click();
  counts.editorHealthyAgain = await strictWords(page, 1);

  t.diagnostic(`lab24 first step, visible words by the strict count: ${JSON.stringify(counts)}`);
  assert.ok(counts.start >= 100, `the count is real: ${counts.start} words at the start`);
  assert.ok(counts.start <= WORD_TARGET, `the first step opens at ${counts.start} visible words, over about ${WORD_TARGET}`);
  for (const state of ['editorHealthy', 'editorFourthFile', 'editorFourthAndProtected', 'editorCombined', 'editorHealthyAgain']) {
    assert.ok(counts[state] <= EDITOR_FRAME_BUDGET, `${state}: the editor frame holds ${counts[state]} words, over ${EDITOR_FRAME_BUDGET}`);
  }
  assert.ok(
    counts.stepFunnelAndEditorCombined <= FIRST_STEP_COMBINED_BUDGET,
    `stepFunnelAndEditorCombined: ${counts.stepFunnelAndEditorCombined} visible words, over ${FIRST_STEP_COMBINED_BUDGET}`,
  );
});

// ── B1: the approvals timeline and the rework decision, the second step ──────

const DANA_MARKER = 9002;
const CASEY_APPROVED = 7003;
const CASEY_REJECT = 7004;
const ISSUE_ITEMS = ['9001'];
const PR_ITEMS = ['7001', '9003', '7002', '9002', '7003', '7004'];
/** The five decisions of record, by the number the count gives them, and the two markers that are not. */
const RECORD_NUMBER = { 9001: 1, 7001: 2, 9003: 3, 7002: 4, 7004: 5 };
const AUTHOR_MISMATCH = 'Author mismatch approver casey-qa is not the author dana-dev. No record.';
const STATE_MISMATCH = 'Verdict/state mismatch review state APPROVED contradicts reject. No record.';
const FIVE_RECORDS = [
  'review-epic approve, avery-pm, comment',
  'review-spec approve, blake-lead, pr-review',
  'review-plan approve, blake-lead, comment',
  'review-tasks approve, blake-lead, pr-review',
  'review-qa reject, casey-qa, pr-review',
];

async function openQa() {
  const page = await openStep(context, studio.base, { lab: 24, stepIdx: 1 });
  return { page, bench: watchBench(page) };
}

const itemRow = (page, id) => page.locator(`[data-apv-item="${id}"]`);
const verdictOf = async (page, id) => withoutMark(await itemRow(page, id).locator('[data-apv="verdict"]').textContent());
const recordsOnFile = async (page) => squash(await page.locator('[data-apv="records"]').innerText());
const earlierDrawer = (page) => page.locator('[data-apv="earlier"]');
const rwk = (page, name) => sim(page).locator(`[data-rwk="${name}"]`);
const alternatives = (page) => rwk(page, 'alternatives');
const counted = async (page) => squash(await rwk(page, 'counted').innerText());

/** Confirm a result is visible inside the current viewport without any extra scroll. */
async function assertInViewport(locator, label) {
  const rect = await locator.evaluate((element) => {
    const box = element.getBoundingClientRect();
    return { top: box.top, bottom: box.bottom, height: box.height, vh: window.innerHeight };
  });
  assert.ok(rect.height > 0, `${label}: visible height > 0 (${JSON.stringify(rect)})`);
  assert.ok(
    rect.top >= 0 && rect.bottom <= rect.vh,
    `${label}: must be in view without a separate scroll (${JSON.stringify(rect)})`,
  );
}

/** A `dl` of labelled values as { label: value }. */
async function fieldsOf(list) {
  const rows = list.locator(':scope > div');
  const fields = {};
  for (let at = 0; at < (await rows.count()); at += 1) {
    fields[squash(await rows.nth(at).locator('dt').innerText())] = squash(await rows.nth(at).locator('dd').innerText());
  }
  return fields;
}

/** Everything the timeline says about each of its seven items and about what is on file: what must not depend on how the count was reached. */
async function timelineSnapshot(page) {
  const verdicts = {};
  for (const id of [...ISSUE_ITEMS, ...PR_ITEMS]) {
    verdicts[id] = (await itemRow(page, id).locator('[data-apv="verdict"]').count()) === 1 ? await verdictOf(page, id) : null;
  }
  return {
    verdicts,
    figures: squash(await page.locator('[data-apv="on-file"] .apv-figures').innerText()),
    // textContent, so a closed "Records on file" drawer and an open one read the same.
    records: (await page.locator('[data-apv="list"] li').allTextContents()).map(squash),
  };
}

test('lab24.b1.theStepOpensWithTheTimelineByIssueAndPrOldestFirstAndGithubMetadataIsReadOnlyText', async () => {
  const { page, bench } = await openQa();

  assert.equal(await page.locator('.manual h1').innerText(), 'Count the real QA decision, then supersede T014');
  assert.match(await page.locator('.manual .eyebrow').innerText(), /simulated/i, 'the step is badged as a simulation');
  assert.equal(await page.locator('section.sim-frame').count(), 1);
  assert.match(await sim(page).locator('.badge.sim').innerText(), /simulated/i);
  assert.match(await sim(page).innerText(), /Whose rejection counts, and what happens to T014\?/);
  assert.match(await sim(page).locator('.sim-foot').innerText(), /Simulated in your browser/);
  assert.equal(await page.locator('.verify-card').count(), 0, 'a quiz step has no Verify card and no completion card before its quiz');

  assert.equal(await earlierDrawer(page).getAttribute('open'), null, 'earlier non-QA approvals start folded in a disclosure');
  const groups = await page.locator('[data-apv-group]').evaluateAll((groupNodes) =>
    groupNodes.map((group) => ({
      heading: group.getAttribute('data-apv-group'),
      items: [...group.querySelectorAll('[data-apv-item]')].map((item) => item.getAttribute('data-apv-item')),
      times: [...group.querySelectorAll('time')].map((time) => time.getAttribute('datetime')),
    })),
  );
  assert.deepEqual(groups.map(({ heading, items }) => ({ heading, items })), [
    { heading: 'Issue #101', items: ISSUE_ITEMS },
    { heading: 'PR #42', items: ['7001', '9003', '7002'] },
    { heading: 'PR #42', items: ['9002', '7003', '7004'] },
  ]);
  for (const { heading, times } of groups) assert.deepEqual(times, [...times].sort(), `${heading} is oldest first`);

  // Platform metadata is read-only text: nothing in it can be edited, clicked or followed, and the group says so.
  assert.equal(await page.locator('.apv-meta[aria-label="GitHub metadata, read-only"]').count(), 7);
  assert.equal(await page.locator('.apv-meta input, .apv-meta textarea, .apv-meta select, .apv-meta button, .apv-meta a, .apv-meta [contenteditable]').count(), 0);
  assert.match(squash(await itemRow(page, DANA_MARKER).locator('.apv-meta').innerText()), /dana-dev comment 2026-05-06T16:25:00Z/);
  assert.match(squash(await itemRow(page, CASEY_APPROVED).locator('.apv-meta').innerText()), /casey-qa review APPROVED 2026-05-07T11:07:02Z/);
  assert.match(squash(await itemRow(page, CASEY_REJECT).locator('.apv-meta').innerText()), /casey-qa review CHANGES_REQUESTED 2026-05-07T11:08:15Z/);

  // Nothing has been tried or counted, and the rework half waits for Count to establish Casey's QA rejection.
  assert.equal(await recordsOnFile(page), '0');
  assert.equal(await page.locator('[data-apv="verdict"]').count(), 0);
  assert.equal(await rwk(page, 'again').count() + (await rwk(page, 'supersede').count()), 0);
  assert.equal(await button(page, 'Project T014 again').getAttribute('aria-pressed'), 'false');
  assert.equal(await button(page, 'Add and validate T016').getAttribute('aria-pressed'), 'false');
  assert.equal(await button(page, 'Project T014 again').getAttribute('aria-disabled'), 'true');
  assert.equal(await button(page, 'Add and validate T016').getAttribute('aria-disabled'), 'true');
  assert.equal(await alternatives(page).getAttribute('open'), null, 'the alternatives start closed');
  assert.match(squash(await rwk(page, 'scenario').innerText()), /^Count the timeline above first to establish Casey's valid QA rejection\.$/);
  assert.deepEqual(await progress(page), {});
  bench.assertNoBenchCalls();
  await shot(page, 'lab24-b1-opening-the-approvals-timeline.png');
});

test('lab24.b1.theMarkerBodyOpensSeparatelyForEachRowAndDanasClaimsADifferentApproverThanGithubSays', async () => {
  const { page, bench } = await openQa();
  const dana = itemRow(page, DANA_MARKER);

  assert.equal(await page.locator('details.apv-marker').count(), 7, 'one marker-body drawer per row');
  assert.equal(await page.locator('details.apv-marker[open]').count(), 0);
  assert.equal(await dana.locator('[data-apv="body"]').isVisible(), false);

  await dana.locator('details.apv-marker > summary').click();

  assert.equal(await page.locator('details.apv-marker[open]').count(), 1, 'only that row opened');
  const body = await dana.locator('[data-apv="body"]').innerText();
  assert.match(body, /<!-- contoso-approval /);
  assert.match(body, /"approver":\s*"casey-qa"/, "the marker claims casey-qa");
  assert.match(squash(await dana.locator('.apv-meta').innerText()), /^🔒 dana-dev comment /, 'GitHub says dana-dev wrote it');
  assert.equal(await page.locator('[data-apv="verdict"]').count(), 0, 'reading a marker is not trying it');
  assert.equal(await recordsOnFile(page), '0');

  // The platform metadata of a review is outside the body, and the body of the rejecting review claims the verdict GitHub contradicts.
  await itemRow(page, CASEY_APPROVED).locator('details.apv-marker > summary').click();
  assert.match(await itemRow(page, CASEY_APPROVED).locator('[data-apv="body"]').innerText(), /"verdict":\s*"reject"/);
  assert.match(squash(await itemRow(page, CASEY_APPROVED).locator('.apv-meta').innerText()), /APPROVED/);
  bench.assertNoBenchCalls();
  await shot(page, 'lab24-b1-marker-body-opens-apart-from-the-metadata.png');
});

test('lab24.b1.1.tryDanasMarkerGivesAnAuthorMismatchAndAddsNoRecord', async () => {
  const { page, bench } = await openQa();
  const metaBefore = squash(await itemRow(page, DANA_MARKER).locator('.apv-meta').innerText());

  await button(page, "Try Dana's marker").click();

  await assertInViewport(itemRow(page, DANA_MARKER).locator('[data-apv="verdict"]'), "Dana's verdict");
  assert.equal(await verdictOf(page, DANA_MARKER), AUTHOR_MISMATCH);
  assert.equal(await itemRow(page, DANA_MARKER).getAttribute('class'), 'apv-row is-bad');
  assert.equal(await itemRow(page, CASEY_APPROVED).locator('[data-apv="verdict"]').count(), 0, 'only the marker that was tried is judged');
  assert.equal(await recordsOnFile(page), '0', 'no record was added');
  assert.equal(await page.locator('[data-apv="on-file"].is-ok').count(), 0);
  assert.equal(squash(await itemRow(page, DANA_MARKER).locator('.apv-meta').innerText()), metaBefore, "the marker's claim never rewrites who GitHub says wrote it");
  await liveSays(page, 'is not counted. Author mismatch: approver casey-qa is not the author dana-dev. No record added.');
  assert.deepEqual(await progress(page), {});
  bench.assertNoBenchCalls();
  await shot(page, 'lab24-b1-1-try-danas-marker-author-mismatch.png');
});

test('lab24.b1.2.tryCaseysApprovedReviewGivesAVerdictStateMismatchAndAddsNoRecord', async () => {
  const { page, bench } = await openQa();

  await button(page, "Try Casey's APPROVED review").click();

  await assertInViewport(itemRow(page, CASEY_APPROVED).locator('[data-apv="verdict"]'), "Casey's APPROVED verdict");
  assert.equal(await verdictOf(page, CASEY_APPROVED), STATE_MISMATCH);
  assert.equal(await itemRow(page, CASEY_APPROVED).getAttribute('class'), 'apv-row is-bad');
  assert.equal(await itemRow(page, DANA_MARKER).locator('[data-apv="verdict"]').count(), 0);
  assert.equal(await itemRow(page, CASEY_REJECT).locator('[data-apv="verdict"]').count(), 0, "her later, matching review is not what was tried");
  assert.equal(await recordsOnFile(page), '0', 'no record was added');
  await liveSays(page, 'is not counted. Verdict/state mismatch: review state APPROVED contradicts reject. No record added.');

  // Trying both leaves the count where it was, and trying one again says so again rather than going quiet.
  await button(page, "Try Dana's marker").click();
  assert.equal(await recordsOnFile(page), '0');
  assert.equal(await verdictOf(page, DANA_MARKER), AUTHOR_MISMATCH);
  assert.equal(await verdictOf(page, CASEY_APPROVED), STATE_MISMATCH);
  bench.assertNoBenchCalls();
  await shot(page, 'lab24-b1-2-try-caseys-approved-review-verdict-state-mismatch.png');
});

test('lab24.b1.3.countingTheCompleteSeedGivesFiveRecordsTwoInvalidFourOneZeroRoundOneOfTwo', async () => {
  const { page, bench } = await openQa();
  await button(page, "Try Dana's marker").click();
  await button(page, "Try Casey's APPROVED review").click();
  assert.equal(await recordsOnFile(page), '0', 'neither try added a record');

  await button(page, 'Count the complete seed').click();

  await assertInViewport(page.locator('[data-apv="on-file"] .apv-figures'), 'Count tally on file');
  await assertInViewport(page.locator('[data-apv="qa-decision"]'), 'Record 5 QA rejection link');
  assert.equal(await recordsOnFile(page), '5');
  assert.equal(squash(await page.locator('[data-apv="invalid"]').innerText()), '2 invalid');
  assert.equal(squash(await page.locator('[data-apv="counts"]').innerText()), '4/1/0');
  assert.equal(squash(await page.locator('[data-apv="round"]').innerText()), '1 of 2');
  assert.equal(
    withoutMark(await page.locator('[data-apv="on-file"] .apv-figures').innerText()),
    'Records of record: 5 · 2 invalid · approve/reject/escalated 4/1/0 · round 1 of 2',
  );
  assert.match(
    squash(await page.locator('[data-apv="qa-decision"]').innerText()),
    /Record 5 \(casey-qa, CHANGES_REQUESTED\) is the one valid QA rejection/,
  );
  for (const [id, at] of Object.entries(RECORD_NUMBER)) {
    assert.equal(await verdictOf(page, id), `Record ${at}`, `item ${id}`);
    assert.equal(await itemRow(page, id).getAttribute('class'), 'apv-row is-ok', `item ${id}`);
  }
  assert.equal(await verdictOf(page, DANA_MARKER), AUTHOR_MISMATCH);
  assert.equal(await verdictOf(page, CASEY_APPROVED), STATE_MISMATCH);
  await liveSays(page, 'Counted the complete seed: 5 records, 2 invalid. Approve 4, reject 1, escalated 0. Rework round 1 of 2.');

  // The five records are on file, in a drawer of their own.
  const drawer = page.locator('[data-apv="on-file"] details');
  assert.equal(await drawer.getAttribute('open'), null);
  await drawer.locator('summary').click();
  assert.deepEqual((await drawer.locator('[data-apv="list"] li').allInnerTexts()).map(squash), FIVE_RECORDS);
  const first = await timelineSnapshot(page);

  // The same count reached without trying anything first says exactly the same.
  await button(page, 'Reset ↺').click();
  assert.equal(await recordsOnFile(page), '0');
  await button(page, 'Count the complete seed').click();
  assert.deepEqual(await timelineSnapshot(page), first, 'the count does not depend on what was tried first');
  assert.deepEqual(first.records, FIVE_RECORDS);
  assert.deepEqual(await progress(page), {}, 'counting is not what completes a quiz step');
  bench.assertNoBenchCalls();
  await shot(page, 'lab24-b1-3-count-five-records-two-invalid-4-1-0-round-1-of-2.png');
});

test('lab24.b1.tryingEitherInvalidMarkerAfterCountingPreservesTheDecisionsOnFile', async () => {
  const { page, bench } = await openQa();
  await button(page, 'Count the complete seed').click();
  const onFile = await timelineSnapshot(page);
  assert.deepEqual(onFile.records, FIVE_RECORDS);

  for (const [label, reason] of [
    ["Try Dana's marker", 'Author mismatch'],
    ["Try Casey's APPROVED review", 'Verdict/state mismatch'],
  ]) {
    await button(page, label).click();
    await liveSays(page, reason);
    assert.deepEqual(await timelineSnapshot(page), onFile, `${label} must not change an existing tally`);
  }
  bench.assertNoBenchCalls();
});

test('lab24.b1.reworkWaitsForCountAndConnectsRecord5ToT016AndFreshQa', async () => {
  const { page, bench } = await openQa();

  // Before Count, the learner cannot act on an unestablished rejection while Records of record is 0.
  assert.equal(await recordsOnFile(page), '0');
  await button(page, 'Add and validate T016').click({ force: true });
  assert.equal(await rwk(page, 'supersede').count(), 0, 'cannot add T016 before counting');
  await liveSays(page, "Count the complete seed above first to establish Casey's valid QA rejection.");
  await button(page, 'Project T014 again').click({ force: true });
  assert.equal(await rwk(page, 'again').count(), 0, 'cannot project T014 again before counting');

  // Counting establishes Record 5 and unlocks rework directly from it.
  await button(page, 'Count the complete seed').click();
  assert.equal(await button(page, 'Project T014 again').getAttribute('aria-disabled'), null);
  assert.equal(await button(page, 'Add and validate T016').getAttribute('aria-disabled'), null);
  assert.match(
    squash(await rwk(page, 'scenario').innerText()),
    /^Record 5 \(casey-qa, CHANGES_REQUESTED\) rejected T014: capacity 2, two enrolled, and T014 accepted a third \(FR-002\)\.$/,
  );
  await button(page, 'Add and validate T016').click();
  assert.equal(squash(await rwk(page, 'after-fix').innerText()), 'Assume Dana applied T016 on PR #42:');
  bench.assertNoBenchCalls();
});

test('lab24.b1.4.projectT014AgainCreatesNothingWhetherTheOldIssueIsOpenOrClosed', async () => {
  const { page, bench } = await openQa();
  await button(page, 'Count the complete seed').click();

  await button(page, 'Project T014 again').click();

  const again = rwk(page, 'again');
  assert.equal(await button(page, 'Project T014 again').getAttribute('aria-pressed'), 'true');
  assert.match(squash(await again.innerText()), /^✕ Project T014 again creates nothing\./);
  assert.equal(squash(await again.locator('[data-rwk-issue="open"]').innerText()), 'Its issue is open: T014 is skipped, 0 created.');
  assert.equal(squash(await again.locator('[data-rwk-issue="closed"]').innerText()), 'Its issue is closed: T014 is skipped, 0 created.');
  assert.match(await again.innerText(), /taskstoissues skips an id already in an issue title\./);
  assert.equal(await rwk(page, 'supersede').count(), 0, 'no task to validate yet');
  assert.equal(await sim(page).getByRole('button', { name: 'Resume only', exact: true }).count(), 0, 'nothing to go on from');
  await liveSays(page, 'Project T014 again creates nothing: T014 is in an issue title, open or closed, so it is skipped.');
  bench.assertNoBenchCalls();
  await shot(page, 'lab24-b1-4-project-t014-again-creates-nothing.png');
});

test('lab24.b1.5.addAndValidateT016StagesDanaCopilotCliReworkOnPr42AndTheOldIssueIsClosedAndLinked', async () => {
  const { page, bench } = await openQa();
  await button(page, 'Count the complete seed').click();

  await button(page, 'Add and validate T016').click();

  const added = rwk(page, 'supersede');
  assert.equal(await button(page, 'Add and validate T016').getAttribute('aria-pressed'), 'true');
  assert.equal(withoutMark(await rwk(page, 'validator').innerText()), 'T016 passes the validator: it supersedes T014.');
  assert.deepEqual((await added.locator('.rwk-issues li').allInnerTexts()).map(squash), [
    'T014: Create the capacity rule closed, title unchanged',
    'T016: Fix the boundary new, links the T014 issue with Supersedes',
  ]);
  const promptDrawer = rwk(page, 'prompt-drawer');
  assert.equal(await promptDrawer.getAttribute('open'), null, 'raw T016 prompt details sit in a closed disclosure');
  assert.equal(squash(await promptDrawer.locator('summary').innerText()), 'T016 task prompt: rework/T016');
  await promptDrawer.locator('summary').click();
  assert.equal(squash(await rwk(page, 'key').innerText()), '001-enrollment-cap/rework/T016/3f9a2c1e');
  assert.match(
    squash(await added.locator('[data-rwk="prompt"]').innerText()),
    /context specs\/001-enrollment-cap\/qa-review\.md carries QA's finding constraint Change the comparison only\. Do not touch the tests to make them pass\./,
  );
  assert.match(await added.locator('.rwk-head').innerText(), /Staged preview, nothing applied/);
  assert.deepEqual(await fieldsOf(added.locator('[data-rwk="preview"]')), {
    Target: 'PR #42',
    'Notify / work surface': 'Dana (dana-dev) · Copilot CLI',
    Reviewers: 'Blake (blake-lead), Dana (dana-dev)',
    'Project status': 'Rework',
  });
  await liveSays(page, 'T016 passes the validator and supersedes T014. One issue created, T014\'s issue closed. Staged preview, nothing applied: PR #42, Dana, Copilot CLI, Rework.');
  assert.equal(await rwk(page, 'again').count(), 0, 'the other choice is not shown beside this one');

  // The two choices are alternatives: going back shows the dead end again and puts T016 away.
  await button(page, 'Project T014 again').click();
  assert.equal(await rwk(page, 'supersede').count(), 0);
  assert.equal(await rwk(page, 'again').count(), 1);
  await button(page, 'Add and validate T016').click();
  assert.equal(await rwk(page, 'supersede').count(), 1);
  bench.assertNoBenchCalls();
  await shot(page, 'lab24-b1-5-add-and-validate-t016-dana-copilot-cli-rework-pr-42.png');
});

test('lab24.b1.6.resumeOnlyAsksTheGateAgainAndDoesNotRunQa', async () => {
  const { page, bench } = await openQa();
  await button(page, 'Count the complete seed').click();
  await button(page, 'Add and validate T016').click();

  await button(page, 'Resume only').click();

  const next = rwk(page, 'next');
  assert.equal(await next.getAttribute('data-rwk-next'), 'resume');
  assert.equal(await button(page, 'Resume only').getAttribute('aria-pressed'), 'true');
  assert.equal(await button(page, 'Start fresh QA').getAttribute('aria-pressed'), 'false');
  assert.match(squash(await next.innerText()), /^Resume only asks the gate again; does not run QA\. review-qa asks again with no new verdict on file, so the rejection stands: round 1 of 2\.$/);
  assert.equal(await next.locator('[data-rwk="reads"]').count(), 0, 'resume reads nothing: it does not run QA');
  await liveSays(page, 'Resume only asks the gate again; does not run QA. The rejection stands: round 1 of 2.');
  bench.assertNoBenchCalls();
  await shot(page, 'lab24-b1-6-resume-only-asks-the-gate-again-does-not-run-qa.png');
});

test('lab24.b1.7.startFreshQaReadsTheSpecTheDiffAndTasksMdNotTheSummaryTheChatOrThePrDescription', async () => {
  const { page, bench } = await openQa();
  await button(page, 'Count the complete seed').click();
  await button(page, 'Add and validate T016').click();
  await button(page, 'Resume only').click();

  await button(page, 'Start fresh QA').click();

  const next = rwk(page, 'next');
  assert.equal(await next.count(), 1, 'one next move at a time');
  assert.equal(await next.getAttribute('data-rwk-next'), 'qa');
  assert.equal(await button(page, 'Start fresh QA').getAttribute('aria-pressed'), 'true');
  assert.equal(await button(page, 'Resume only').getAttribute('aria-pressed'), 'false');
  assert.match(await next.innerText(), /Start fresh QA \(after Dana applies T016\): a new process, not this chat\./);
  assert.equal(
    squash(await next.locator('[data-rwk="reads"]').innerText()),
    "Reads: specs/001-enrollment-cap/spec.md, the PR #42 diff, specs/001-enrollment-cap/tasks.md. Does not read: the implementer's summary, the chat transcript, the PR description.",
  );
  assert.match(await next.innerText(), /Then record its verdict, post the approval of record and resume\./);
  await liveSays(page, "Fresh QA reads the spec, the diff and tasks.md, not the implementer's summary or the chat.");
  bench.assertNoBenchCalls();
  await shot(page, 'lab24-b1-7-start-fresh-qa-what-it-reads.png');
});

test('lab24.b1.8.aSpecScopeRejectionEscalatesToBlakeAndAnImplementationOneGoesToDana', async () => {
  const { page, bench } = await openQa();
  const handoff = async () => squash(await rwk(page, 'handoff').innerText());

  assert.equal(await alternatives(page).getAttribute('open'), null);
  await alternatives(page).locator('summary').click();
  assert.equal(await button(page, 'implementation').getAttribute('aria-pressed'), 'true');
  assert.equal(await handoff(), 'PR #42 → Dana / Rework Dana reworks it under a new task; QA resumes after.');

  await button(page, 'spec-scope').click();

  assert.equal(await button(page, 'spec-scope').getAttribute('aria-pressed'), 'true');
  assert.equal(await button(page, 'implementation').getAttribute('aria-pressed'), 'false');
  assert.equal(await handoff(), 'PR #42 → Blake / Spec re-review escalated_to @blake-lead. Blake re-reviews the change on the PR before QA resumes.');
  await liveSays(page, 'Classified as spec-scope. PR #42 → Blake / Spec re-review. Blake re-reviews the change on the PR before QA resumes.');
  await button(page, 'implementation').click();
  assert.equal(await handoff(), 'PR #42 → Dana / Rework Dana reworks it under a new task; QA resumes after.');
  bench.assertNoBenchCalls();
  await button(page, 'spec-scope').click();
  await shot(page, 'lab24-b1-8-spec-scope-escalates-to-blake.png');
});

test('lab24.b1.9.aDuplicateRejectDoesNotUseUpRoundTwoButADistinctOneReachesTheCap', async () => {
  const { page, bench } = await openQa();
  await alternatives(page).locator('summary').click();
  assert.equal(await counted(page), '✓ 5 records, 1 QA rejection, round 1 of 2.', 'the seeded state: one rejection, round one');

  await button(page, 'Post a duplicate reject').click();

  assert.equal(await button(page, 'Post a duplicate reject').getAttribute('aria-pressed'), 'true');
  assert.equal(await counted(page), '✓ 5 records, 1 QA rejection, round 1 of 2. The same decision posted twice is one record.');
  await liveSays(page, 'Posted a duplicate reject. 5 records, 1 QA rejection, round 1 of 2. The same decision posted twice is one record.');
  await shot(page, 'lab24-b1-9-duplicate-reject-does-not-use-round-two.png');

  await button(page, 'Post a distinct second reject').click();

  assert.equal(
    await counted(page),
    "✕ 6 records, 2 QA rejections, round 2 of 2. Cap reached. T016's stop rule: Round 2 of 2. If QA rejects again, escalate to the review-spec owner.",
  );
  assert.match(await alternatives(page).innerText(), /The fixture holds one QA rejection, so this second review is illustrative and its blob SHA is made up\./);
  await shot(page, 'lab24-b1-9-distinct-reject-reaches-the-cap.png');

  // Taking the posts back puts the counts back, one at a time.
  await button(page, 'Post a distinct second reject').click();
  assert.equal(await counted(page), '✓ 5 records, 1 QA rejection, round 1 of 2. The same decision posted twice is one record.');
  await button(page, 'Post a duplicate reject').click();
  assert.equal(await counted(page), '✓ 5 records, 1 QA rejection, round 1 of 2.');
  bench.assertNoBenchCalls();
});

test('lab24.b1.10.theQuizPredictsTheRepeatedRejectAndOnlyTheRightAnswerCompletesTheStep', async () => {
  const { page, bench } = await openQa();
  const radios = page.locator('.quiz input[type=radio]');
  const check = page.getByRole('button', { name: 'Check answer ▸', exact: true });

  assert.match(await page.locator('.quiz .quiz-q').innerText(), /^Predict: casey-qa posts the same CHANGES_REQUESTED review again, marker unchanged\. What does the count show\?/);
  assert.equal(await radios.count(), 3);
  assert.deepEqual(await progress(page), {});

  // A learner can try it first: post the repeat in the alternatives and read what the count says.
  await alternatives(page).locator('summary').click();
  await button(page, 'Post a duplicate reject').click();
  assert.match(await counted(page), /^✓ 5 records, 1 QA rejection, round 1 of 2\./);

  // The distractor that a repeat is dropped but still uses a round is wrong.
  await radios.nth(1).check();
  await check.click();
  await page.locator('.quiz-result.no').waitFor();
  assert.equal(await page.locator('.quiz-result.ok').count(), 0);
  assert.deepEqual(await progress(page), {});

  await radios.nth(2).check();
  await check.click();
  await page.locator('.quiz-result.ok').waitFor();
  const feedback = squash(await page.locator('.quiz-result.ok').innerText());
  assert.match(feedback, /counts the same decision once/);
  assert.match(feedback, /round 2 stays unused/);
  assert.deepEqual(await progress(page), { [FUNNEL_STEP]: true });
  bench.assertNoBenchCalls();
  await shot(page, 'lab24-b1-10-quiz-answered-a-repeat-counts-once.png');
});

test('lab24.b1.11.theQuizIsBalancedAndTheLegacySecondOptionIsNotTheAnswer', async () => {
  const { page } = await openQa();
  const lengths = await page.locator('.quiz label span').evaluateAll((spans) => spans.map((span) => span.textContent.length));

  assert.equal(lengths.length, 3);
  const right = lengths[2];
  const longestWrong = Math.max(lengths[0], lengths[1]);
  assert.ok(right * 100 <= longestWrong * 115, `the right option is ${right} characters and the longest wrong one ${longestWrong}`);
  await page.locator('.quiz input[type=radio]').nth(1).check();
  await page.getByRole('button', { name: 'Check answer ▸', exact: true }).click();
  await page.locator('.quiz-result.no').waitFor();
  assert.equal(await page.locator('.quiz-result.ok').count(), 0);
  assert.deepEqual(await progress(page), {});
});

test('lab24.b1.12.theWholeStepWorksByKeyboardAloneWithReducedMotion', async () => {
  await context.close();
  context = await browser.newContext({ viewport: TALL, reducedMotion: 'reduce' });
  const { page, bench } = await openQa();
  assert.equal(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches), true);
  await button(page, 'Reset ↺').focus();

  // A marker body and its Try button sit together in Dana's row, then Casey's, then Count beside the tally.
  const body = itemRow(page, DANA_MARKER).locator('details.apv-marker > summary');
  await tabTo(page, body);
  await page.keyboard.press('Enter');
  assert.match(await itemRow(page, DANA_MARKER).locator('[data-apv="body"]').innerText(), /contoso-approval/);

  await tabTo(page, button(page, "Try Dana's marker"));
  await page.keyboard.press('Enter');
  assert.equal(await verdictOf(page, DANA_MARKER), AUTHOR_MISMATCH);
  await tabTo(page, button(page, "Try Casey's APPROVED review"));
  await page.keyboard.press('Space');
  assert.equal(await verdictOf(page, CASEY_APPROVED), STATE_MISMATCH);
  await tabTo(page, button(page, 'Count the complete seed'));
  await page.keyboard.press('Enter');
  assert.equal(await recordsOnFile(page), '5');

  await tabTo(page, button(page, 'Project T014 again'));
  await page.keyboard.press('Enter');
  assert.equal(await rwk(page, 'again').count(), 1);
  await tabTo(page, button(page, 'Add and validate T016'));
  await page.keyboard.press('Space');
  assert.equal(await rwk(page, 'supersede').count(), 1);
  await tabTo(page, button(page, 'Resume only'));
  await page.keyboard.press('Enter');
  assert.equal(await rwk(page, 'next').getAttribute('data-rwk-next'), 'resume');
  await tabTo(page, button(page, 'Start fresh QA'));
  await page.keyboard.press('Space');
  assert.equal(await rwk(page, 'next').getAttribute('data-rwk-next'), 'qa');

  await tabTo(page, alternatives(page).locator('summary'));
  await page.keyboard.press('Enter');
  await tabTo(page, button(page, 'spec-scope'));
  await page.keyboard.press('Enter');
  assert.match(await rwk(page, 'handoff').innerText(), /Spec re-review/);
  await tabTo(page, button(page, 'Post a duplicate reject'));
  await page.keyboard.press('Enter');
  assert.match(await counted(page), /^✓ 5 records, 1 QA rejection, round 1 of 2\./);
  await tabTo(page, button(page, 'Post a distinct second reject'));
  await page.keyboard.press('Space');
  assert.match(await counted(page), /Cap reached/);

  assert.equal(await page.evaluate(() => document.getAnimations().length), 0, 'nothing animates under reduced motion');
  bench.assertNoBenchCalls();
  await shot(page, 'lab24-b1-12-keyboard-with-reduced-motion.png');
});

test('lab24.b1.13.resetStartsTheSimulationOverAndLeavesTheQuizAndItsProgressAlone', async () => {
  const { page, bench } = await openQa();
  await button(page, "Try Dana's marker").click();
  await button(page, 'Count the complete seed').click();
  await button(page, 'Add and validate T016').click();
  await button(page, 'Start fresh QA').click();
  await alternatives(page).locator('summary').click();
  await button(page, 'spec-scope').click();
  await button(page, 'Post a distinct second reject').click();
  await page.locator('.quiz input[type=radio]').nth(2).check();
  await page.getByRole('button', { name: 'Check answer ▸', exact: true }).click();
  await page.locator('.quiz-result.ok').waitFor();
  assert.deepEqual(await progress(page), { [FUNNEL_STEP]: true });

  await button(page, 'Reset ↺').click();

  assert.equal(await recordsOnFile(page), '0');
  assert.equal(await page.locator('[data-apv="verdict"]').count(), 0);
  assert.equal(await page.locator('[data-apv="invalid"]').count(), 0);
  assert.equal(await rwk(page, 'again').count() + (await rwk(page, 'supersede').count()), 0);
  assert.equal(await button(page, 'Add and validate T016').getAttribute('aria-pressed'), 'false');
  assert.equal(await button(page, 'Add and validate T016').getAttribute('aria-disabled'), 'true');
  assert.equal(await alternatives(page).getAttribute('open'), null);
  assert.equal(await button(page, 'implementation').count(), 0, 'the closed alternatives do not offer their controls');
  assert.deepEqual(await progress(page), { [FUNNEL_STEP]: true }, 'Reset keeps what the learner has completed');
  await liveSays(page, 'Simulation reset.');
  bench.assertNoBenchCalls();
});

test('lab24.b1.14.theSimulationFitsTheManualColumnAndAPhoneWithNoHorizontalScrollInItsFullestState', async () => {
  for (const viewport of [TALL, PHONE]) {
    const wide = await browser.newContext({ viewport });
    try {
      const page = await openStep(wide, studio.base, { lab: 24, stepIdx: 1 });
      await button(page, "Try Dana's marker").click();
      await button(page, "Try Casey's APPROVED review").click();
      await button(page, 'Count the complete seed').click();
      await earlierDrawer(page).locator(':scope > summary').click();
      for (const summary of await page.locator('details.apv-marker > summary').all()) await summary.click();
      await page.locator('[data-apv="on-file"] details > summary').click();
      await button(page, 'Add and validate T016').click();
      await rwk(page, 'prompt-drawer').locator('summary').click();
      await button(page, 'Start fresh QA').click();
      await alternatives(page).locator('summary').click();
      await button(page, 'spec-scope').click();
      await button(page, 'Post a distinct second reject').click();
      assert.deepEqual(await fitOf(page, 0), FITS, `${viewport.width}px wide, everything open`);
      await shot(page, `lab24-b1-no-horizontal-overflow-${viewport.width}.png`);
    } finally {
      await wide.close();
    }
  }
});

/** What the second step may show once the learner has asked: the main path, after quiz feedback, then every drawer and branch as well. */
const SECOND_STEP_MAIN_PATH_BUDGET = 370;
const SECOND_STEP_AFTER_QUIZ_BUDGET = 415;
const SECOND_STEP_EVERYTHING_BUDGET = 505;

test('lab24.b1.15.theSecondStepOpensWithinTheWordTargetAndMeasuresWholeStepIncludingQuizFeedback', async (t) => {
  const { page } = await openQa();
  const counts = { start: await strictWords(page) };

  await button(page, "Try Dana's marker").click();
  await button(page, "Try Casey's APPROVED review").click();
  counts.bothTries = await strictWords(page);
  await button(page, 'Count the complete seed').click();
  counts.counted = await strictWords(page);
  await button(page, 'Project T014 again').click();
  counts.projectAgain = await strictWords(page);
  await button(page, 'Add and validate T016').click();
  counts.t016 = await strictWords(page);
  await button(page, 'Resume only').click();
  counts.resumeOnly = await strictWords(page);
  await button(page, 'Start fresh QA').click();
  counts.freshQa = await strictWords(page);
  await page.locator('.quiz input[type=radio]').nth(2).check();
  await page.getByRole('button', { name: 'Check answer ▸', exact: true }).click();
  await page.locator('.quiz-result.ok').waitFor();
  counts.afterQuiz = await strictWords(page);
  await alternatives(page).locator('summary').click();
  await button(page, 'spec-scope').click();
  await button(page, 'Post a duplicate reject').click();
  await button(page, 'Post a distinct second reject').click();
  counts.everythingOpen = await strictWords(page);

  t.diagnostic(`lab24 second step, visible words by the strict count: ${JSON.stringify(counts)}`);
  assert.ok(counts.start >= 100, `the count is real: ${counts.start} words at the start`);
  assert.ok(counts.start <= WORD_TARGET, `the second step opens at ${counts.start} visible words, over about ${WORD_TARGET}`);
  for (const state of ['bothTries', 'counted', 'projectAgain', 't016', 'resumeOnly', 'freshQa']) {
    assert.ok(counts[state] <= SECOND_STEP_MAIN_PATH_BUDGET, `${state}: ${counts[state]} visible words, over ${SECOND_STEP_MAIN_PATH_BUDGET}`);
  }
  assert.ok(counts.afterQuiz <= SECOND_STEP_AFTER_QUIZ_BUDGET, `afterQuiz: ${counts.afterQuiz} visible words, over ${SECOND_STEP_AFTER_QUIZ_BUDGET}`);
  assert.ok(counts.everythingOpen <= SECOND_STEP_EVERYTHING_BUDGET, `everythingOpen: ${counts.everythingOpen} visible words, over ${SECOND_STEP_EVERYTHING_BUDGET}`);
});
