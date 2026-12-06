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
    terminal.includes('{"agent":"task-executor","tier":"standard","model":"claude-sonnet-5","fallback_model":"claude-opus-5","execution":"agent"}'),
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
    'SIM{"agent":"qa-reviewer","tier":"premium","model":"claude-opus-5","fallback_model":"claude-haiku-4.5","execution":"agent"}',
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
const HEALTHY_DISPATCH = '{"agent":"task-executor","tier":"standard","model":"claude-sonnet-5","fallback_model":"claude-opus-5","execution":"agent"}';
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
const dispatchShown = (page) => editorFrame(page).locator('[data-ted="dispatch"]').innerText();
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
  assert.match(await frame.locator('.sim-foot').innerText(), /Simulated in your browser/);
  const funnelFirst = await page.evaluate(() => {
    const [first, second] = document.querySelectorAll('section.sim-frame');
    return Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING) && Boolean(first.querySelector('[data-fun-node]'));
  });
  assert.equal(funnelFirst, true, 'the funnel comes first and the editor follows it');

  assert.equal(await blockedCount(page), 0);
  assert.equal(squash(await frame.locator('.ted-caption').innerText()), '✓ Registry-resolved dispatch preview. Nothing ran.');
  assert.equal(squash(await frame.locator('[data-ted="resolution"]').innerText()), 'tier standard → claude-sonnet-5, fallback_tier premium → claude-opus-5');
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
  assert.match(squash(await frame.locator('[data-ted="blocked"]').innerText()), /^✕ Preview blocked\. The validator rejects this task, so it gets no prompt and no dispatch\./);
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
    model: 'claude-haiku-4.5',
    fallback_model: 'claude-opus-5',
    execution: 'agent',
  });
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
  await editorSays(page, 'Repaired. No problems. Dispatch preview: tier standard resolves to claude-sonnet-5, fallback_tier premium to claude-opus-5.');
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

test('lab24.b2.6.theYamlAndThePlainLanguagePromptAreClosedDrawersThatFollowTheEdits', async () => {
  const { page, bench } = await openFunnel();
  const yaml = drawerOf(page, 'Generated YAML');
  const prompt = drawerOf(page, 'Plain-language prompt');

  assert.equal(await yaml.getAttribute('open'), null, 'the YAML starts closed');
  assert.equal(await prompt.getAttribute('open'), null, 'the prompt starts closed');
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
/** What the editor frame alone may hold in any state its two fields can reach (85 at most, with two errors showing), drawers closed. */
const EDITOR_FRAME_BUDGET = 90;
/** The funnel's own states are Loop A's, and with the editor's opening frame beneath them the first step peaks here. */
const FIRST_STEP_FUNNEL_PEAK_BUDGET = 365;

test('lab24.b2.10.theFirstStepStillOpensWithinTheWordTargetAndTheEditorFrameHasABudgetOfItsOwn', async (t) => {
  const { page } = await openFunnel();
  const counts = { start: await strictWords(page), editorHealthy: await strictWords(page, 1) };

  for (const file of [FILE.route, FILE.repo, FILE.tests]) await takeOn(page, file);
  counts.editorFourthFile = await strictWords(page, 1);
  await takeOn(page, FILE.entity);
  counts.editorFourthAndProtected = await strictWords(page, 1);
  await repairIn(ownedField(page)).click();
  await tierInput(page).fill('claude-sonnet-5');
  counts.editorModelInTier = await strictWords(page, 1);
  await editorButton(page, 'Reset ↺').click();
  counts.editorHealthyAgain = await strictWords(page, 1);
  // The funnel at its fullest, with the editor at rest beneath it.
  await pushStage(page, 'rework', { together: true });
  await button(page, 'Change the assignee').click();
  await button(page, 'Run the guard').click();
  counts.funnelRejected = await strictWords(page);

  t.diagnostic(`lab24 first step, visible words by the strict count: ${JSON.stringify(counts)}`);
  assert.ok(counts.start >= 100, `the count is real: ${counts.start} words at the start`);
  assert.ok(counts.start <= WORD_TARGET, `the first step opens at ${counts.start} visible words, over about ${WORD_TARGET}`);
  for (const state of ['editorHealthy', 'editorFourthFile', 'editorFourthAndProtected', 'editorModelInTier', 'editorHealthyAgain']) {
    assert.ok(counts[state] <= EDITOR_FRAME_BUDGET, `${state}: the editor frame holds ${counts[state]} words, over ${EDITOR_FRAME_BUDGET}`);
  }
  assert.ok(counts.funnelRejected <= FIRST_STEP_FUNNEL_PEAK_BUDGET, `the first step, funnel rejected, shows ${counts.funnelRejected} words, over ${FIRST_STEP_FUNNEL_PEAK_BUDGET}`);
});
