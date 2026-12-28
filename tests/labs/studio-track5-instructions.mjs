// Labs 21 to 26, followed to the letter: every control that a page names in its instructions is there under that name, and doing what
// the page says shows what "What you just saw" says it showed. The simulations' own behaviour is in studio-sim-labNN.mjs, and that
// every step explains itself is in lab-studio/server/tests/track5-explains.test.ts.
// Build first: cd lab-studio && npm run build
// Run: LAB_STUDIO_QA_SCRATCH=<scratch dir> node --test --test-concurrency=1 tests/labs/studio-track5-instructions.mjs
// With STUDIO_URL set the same file runs against that studio, signed out.
import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, test } from 'node:test';
import { launchBrowser, openStep, progress, resetSandbox, startStudio, watchBench } from './helpers/studio-sim.mjs';

let studio;
let browser;
let context;

before(async () => {
  studio = await startStudio();
  browser = await launchBrowser();
}, { timeout: 60_000 });

after(async () => {
  await browser?.close();
  await studio?.stop();
}, { timeout: 60_000 });

beforeEach(async () => {
  await resetSandbox(studio);
  context = await browser.newContext({ viewport: { width: 1440, height: 1400 } });
});

afterEach(async () => {
  await context?.close();
});

const clean = (text) => text.replace(/\s+/g, ' ').trim();
const body = (page) => page.locator('.manual-inner > h1 + div');
const frame = (page, at = 0) => body(page).locator('section.sim-frame').nth(at);
const textOf = async (locator) => clean(await locator.innerText());

/** Asserts that the page itself, outside its simulations, tells the learner to use this control. */
async function named(page, label) {
  const names = await body(page).locator(':scope > :is(p, ol, ul)').locator('strong, code').allTextContents();
  assert.ok(names.map(clean).includes(label), `the page's instructions name "${label}"`);
}

/** Does what the page says: the control has to be named on the page, and to be there under that name. */
async function follow(page, label, at = 0) {
  await named(page, label);
  await frame(page, at).getByRole('button', { name: label, exact: true }).first().click();
}

const press = (page, label, at = 0) => frame(page, at).getByRole('button', { name: label, exact: true }).first().click();

const open = async (lab, stepIdx) => {
  const page = await openStep(context, studio.base, { lab, stepIdx });
  return { page, bench: watchBench(page) };
};

test('lab21.step1.oneExtraFileFailsBothGradesAlthoughTheVerdictIsFine', async () => {
  const { page, bench } = await open(21, 0);

  await follow(page, 'Matches no skill');
  assert.match(await textOf(frame(page)), /a mandatory rule kept only there is skipped/);

  await follow(page, 'Try Edit');
  assert.match(await textOf(frame(page)), /edit implementation\.mjs: tool unavailable/);
  await follow(page, 'Run evidence');
  await follow(page, 'Write verdict');
  assert.match(await textOf(frame(page)), /Boundary ✓ held Valid verdict ✓ yes/);
  await follow(page, 'Replay the recorded evidence.log write');
  assert.match(await textOf(frame(page)), /Boundary ✕ broken by A evidence\.log Valid verdict ✕ the boundary broke, though the verdict is well formed/);

  await press(page, 'Delete the QA agent file');
  assert.match(await textOf(frame(page)), /ok=false/);
  await press(page, 'Restore the QA agent file');
  assert.match(await textOf(frame(page)), /ok=true/);
  assert.equal((await progress(page))['lab21/bundle'], true, 'restoring the file completes the step, as the page says');
  bench.assertNoBenchCalls();
});

test('lab21.step2.anEmptyListRefusesEvenTheCompanysOwnMarketplace', async () => {
  const { page, bench } = await open(21, 1);
  const source = page.getByLabel('Marketplace source', { exact: true });

  await follow(page, 'Publish and apply');
  await named(page, 'random-org/unreviewed-plugins');
  await source.selectOption('random-org/unreviewed-plugins');
  await follow(page, 'Try install');
  assert.match(await textOf(frame(page)), /Refused random-org\/unreviewed-plugins .* is not in strictKnownMarketplaces/);

  await follow(page, 'Total lockdown []');
  await press(page, 'Publish and apply');
  await named(page, 'contoso-internal/enterprise-copilot-harness');
  await source.selectOption('contoso-internal/enterprise-copilot-harness');
  await press(page, 'Try install');
  assert.match(await textOf(frame(page)), /Refused contoso-internal\/enterprise-copilot-harness .*still registered.*is enabled: registration and enablement are not permission/);

  assert.match(await textOf(frame(page).locator('[data-sim="launch-preview"]')), /--agent speckit\.<stem> --yolo/);
  await press(page, 'SPECKIT_COPILOT_ALLOW_ALL_TOOLS=0');
  assert.doesNotMatch(await textOf(frame(page).locator('[data-sim="launch-preview"] pre, [data-sim="launch-preview"] .l21-out').first()), /--yolo/, 'the button takes --yolo out of the command');
  bench.assertNoBenchCalls();
});

test('lab22.step1.withoutThePlaceholderTheLayersLookTheSameAndThePlanIsEmpty', async () => {
  const { page, bench } = await open(22, 0);

  await follow(page, 'Project override');
  assert.match(await textOf(frame(page)), /top layer from: project override/);
  await follow(page, 'spec-template');
  assert.match(await textOf(frame(page)), /top layer from: contoso-sdd v1\.0\.0/, 'the other template has not changed');
  await follow(page, 'plan-template');
  await press(page, 'Project override');

  await follow(page, 'Edit source wrapper');
  assert.match(await textOf(frame(page)), /Order: gate → base → sign-off/, 'nothing happens until the preset is installed again');
  await follow(page, 'Reinstall');
  const broken = await textOf(frame(page));
  assert.match(broken, /\[base\] core.*\[wrap\] contoso-sdd v1\.0\.0/, 'the list of layers looks the same');
  assert.equal((broken.match(/Warning: composition/g) ?? []).length, 2, 'two warnings');
  assert.match(broken, /Empty\. The wrapper has no \{CORE_TEMPLATE\}/);

  await follow(page, 'Restore source wrapper');
  await press(page, 'Reinstall');
  assert.equal((await progress(page))['lab22/preset'], true, 'the repair completes the step, as the page says');
  bench.assertNoBenchCalls();
});

test('lab22.step2.aGreenExitInstalledNothingAndTheTwoRefusalsDiffer', async () => {
  const { page, bench } = await open(22, 1);

  await frame(page).getByRole('button', { name: /^Run init/ }).click();
  await frame(page).getByRole('button', { name: /^Check installed presets/ }).click();
  await frame(page).getByRole('button', { name: /^Show correct archive command/ }).click();
  const green = await textOf(frame(page));
  assert.match(green, /Warning: Preset .* not found in catalog\. Skipping\..*exit 0/);
  assert.match(green, /No presets installed\./);

  await follow(page, 'Search governance', 1);
  assert.match(await textOf(frame(page, 1)), /community-governance/);
  await follow(page, 'Apply org-only config', 1);
  await follow(page, 'Install by ID', 1);
  assert.match(await textOf(frame(page, 1)), /Preset 'community-governance' not found in catalog/);
  await follow(page, 'Re-declare community', 1);
  assert.match(await textOf(frame(page, 1)), /which is discovery-only \(install not allowed\)/);
  bench.assertNoBenchCalls();
});

test('lab23.step1.theOverlayAddsFourStepsAndLeavesTheSixAlone', async () => {
  const { page, bench } = await open(23, 0);

  await follow(page, 'Shorten the epic name');
  await press(page, 'Try specify extension add --dev');
  assert.match(await textOf(frame(page)), /must use extension namespace 'contoso-review'/);
  await press(page, 'Restore the epic name');
  await press(page, 'Try specify extension add --dev');
  assert.match(await textOf(frame(page)), /Base workflow: 6 steps/, 'the extension alone adds nothing to the workflow');

  await follow(page, 'Add overlay');
  await follow(page, 'Resolve');
  assert.match(await textOf(frame(page)), /Overlaid workflow: 10 steps.*10 steps, 4 from project:contoso-stages/);
  assert.equal((await progress(page))['lab23/overlay'], true, 'Resolve completes the step, as the page says');
  bench.assertNoBenchCalls();
});

test('lab23.step2.aGoodReportDoesNotFinishTheRunAndAPersonDoes', async () => {
  const { page, bench } = await open(23, 1);
  const status = async () => (await textOf(frame(page))).match(/status: (?:\S+ → )?(\w+) (?:UN)?CHANGED/)?.[1];

  await named(page, 'Run next step');
  while (!(await textOf(frame(page))).includes('Gate review-qa is asking')) {
    const approve = frame(page).getByRole('button', { name: 'Approve', exact: true });
    await ((await approve.count()) ? approve : frame(page).getByRole('button', { name: 'Run next step', exact: true })).click();
  }
  assert.match(await textOf(frame(page)), /Verdict: reject/);

  await press(page, 'Reject');
  assert.equal(await status(), 'paused');
  assert.match(await textOf(frame(page)), /current_step_id: review-qa UNCHANGED/);
  await follow(page, 'Apply the sample fix');
  await follow(page, 'Refresh QA');
  assert.match(await textOf(frame(page)), /Verdict: approve/);
  assert.equal(await status(), 'paused', 'a good report does not finish the run');
  await follow(page, 'Resume');
  await press(page, 'Approve');
  assert.match(await textOf(frame(page)), /Run completed/);
  bench.assertNoBenchCalls();
});

test('lab24.step1.theGuardStopsAnAllowedNameAndTheValidatorStopsThreeFaults', async () => {
  const { page, bench } = await open(24, 0);

  await follow(page, 'feature-spec');
  await follow(page, 'Save locally');
  assert.match(await textOf(frame(page)), /No push, so no workflow runs and nobody is told/);
  await follow(page, 'Push signal');
  await follow(page, 'Change the assignee');
  await follow(page, 'Run the guard');
  assert.match(await textOf(frame(page)), /The allowlist would accept casey-qa\. Only the guard knows the route\./);
  await follow(page, 'Restore the computed proposal');
  assert.equal((await progress(page))['lab24/task-prompt'], true, 'restoring the proposal completes the step, as the page says');

  const editor = frame(page, 1);
  const repair = async () => {
    await editor.getByRole('button', { name: /^Repair/ }).first().click();
    assert.match(await textOf(editor), /Registry-resolved dispatch preview\. Nothing ran\./, 'the preview is back after a repair');
  };
  await named(page, 'Repair');
  for (const file of ['src/routes/students.ts', 'src/repos/student-repo.ts', 'tests/student-repo.test.ts']) await editor.getByRole('button', { name: file, exact: true }).click();
  assert.match(await textOf(editor), /more than 3 owned files, split the task/);
  await repair();
  await named(page, 'src/entities/course.ts');
  await editor.getByRole('button', { name: 'src/entities/course.ts', exact: true }).click();
  assert.match(await textOf(editor), /src\/entities\/course\.ts is both owned and do-not-modify/);
  await repair();
  await named(page, 'tier');
  await editor.locator('input[type=text], input:not([type])').first().fill('claude-sonnet-5');
  assert.match(await textOf(editor), /tier claude-sonnet-5 is not a registry tier \(cheap, standard, premium\)/);
  await repair();
  bench.assertNoBenchCalls();
});

test('lab24.step2.twoOfSevenMarkersDoNotCountAndT014StaysAsItWas', async () => {
  const { page, bench } = await open(24, 1);

  await follow(page, "Try Dana's marker");
  assert.match(await textOf(frame(page)), /Author mismatch/);
  await follow(page, "Try Casey's APPROVED review");
  assert.match(await textOf(frame(page)), /Verdict\/state mismatch/);
  await follow(page, 'Count the complete seed');
  assert.match(await textOf(frame(page)), /Records of record: 5 · 2 invalid · approve\/reject\/escalated 4\/1\/0/);
  await follow(page, 'Project T014 again');
  assert.match(await textOf(frame(page)), /Project T014 again creates nothing\./);
  await follow(page, 'Add and validate T016');
  assert.match(await textOf(frame(page)), /T016 passes the validator: it supersedes T014\./);
  await follow(page, 'Resume only');
  assert.match(await textOf(frame(page)), /Resume only asks the gate again; does not run QA\./);
  await follow(page, 'Start fresh QA');
  assert.match(await textOf(frame(page)), /a new process, not this chat/);
  bench.assertNoBenchCalls();
});

test('lab25.step1.addingUpAllSpansDoublesTheTotal', async () => {
  const { page, bench } = await open(25, 0);
  const tree = page.locator('.manual figure.idg');

  await named(page, 'Root only');
  assert.equal(await tree.locator('.idg-total strong').innerText(), '113.2 AIC');
  await named(page, 'All spans');
  await tree.getByRole('button', { name: /All spans/ }).click();
  assert.equal(await tree.locator('.idg-total strong').innerText(), '226.4 AIC');
  await named(page, 'contoso.bundle.version');
  assert.match(await page.locator('.manual .snippet pre').first().innerText(), /"contoso\.bundle\.version"/, 'the settings below hold the entry the page names');
  bench.assertNoBenchCalls();
});

test('lab25.step2.withoutTheKeyTheSessionsLoseTheirFeatureAndTheRejectionStays', async () => {
  const { page, bench } = await open(25, 1);

  await follow(page, 'provenance');
  await follow(page, 'Run preset');
  await named(page, 'qa-review');
  await frame(page).locator('button').filter({ hasText: /^(● )?qa-review$/ }).click();
  const joined = await textOf(frame(page));
  assert.ok(joined.indexOf('review-qa reject') >= 0 && joined.indexOf('review-qa reject') < joined.indexOf('review-qa approve'), 'the rejection, and the approval that came later');
  await follow(page, 'Hide the span key');
  const hidden = await textOf(frame(page));
  assert.match(hidden, /unjoined session telemetry/);
  assert.match(hidden, /review-qa reject/);
  bench.assertNoBenchCalls();
});

test('lab26.step1.theBoardFindsReadyWorkAndShowsAScriptAsText', async () => {
  const { page, bench } = await open(26, 0);
  page.on('dialog', (dialog) => { assert.fail(`the title ran: ${dialog.message()}`); });
  const row = async (number) => textOf(frame(page).locator('[data-brd="rows"] > *').filter({ hasText: `#${number}` }).first());

  await follow(page, 'Open');
  assert.match(await row(53), /ready/);
  assert.match(await row(59), /blocked by 53/);
  assert.doesNotMatch(await textOf(frame(page).locator('[data-brd="rows"]')), /#52\b/, 'the issue that #53 depends on is not on the screen');
  await follow(page, 'Closed');
  await follow(page, 'Adversarial board');
  await frame(page).getByRole('button', { name: /^Inspect/ }).first().click();
  assert.match(await textOf(frame(page)), /&lt;script&gt;/);
  assert.equal((await progress(page))['lab26/canvas'], true, 'inspecting #999 completes the step, as the page says');
  bench.assertNoBenchCalls();
});
