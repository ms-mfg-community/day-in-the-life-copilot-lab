// Labs 21 to 26, followed to the letter. Each test walks through the bold words of a page in the page's own order: a word is either a
// term that the page explains, or a control, which has to be there under that name. A word that the test doesn't expect, or that comes
// in another place, fails it. What the page says happened is checked beside what really happened, so a wrong conclusion fails as well.
// The simulations' own behaviour is in studio-sim-labNN.mjs, and that every step explains itself is in
// lab-studio/server/tests/track5-explains.test.ts.
// Build first: cd lab-studio && npm run build
// Run: LAB_STUDIO_QA_SCRATCH=<scratch dir> node --test --test-concurrency=1 tests/labs/studio-track5-instructions.mjs
// With STUDIO_URL set the same file runs against that studio, signed out.
import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, test } from 'node:test';
import { buildReleaseComposerCanvas } from '../../.github/extensions/enterprise-sdlc-workbench/lib/canvases/releaseComposerCanvas.mjs';
import { buildSdlcBoardCanvas } from '../../.github/extensions/enterprise-sdlc-workbench/lib/canvases/sdlcBoardCanvas.mjs';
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
const button = (where, name) => where.getByRole('button', { name, exact: true }).first();

/** The page's own bold words up to "What you just saw", in order, without what its simulations, notes and closed sections say. */
const boldWords = (page) => body(page).evaluate((element) => {
  const words = [];
  for (const child of element.children) {
    if (child.tagName === 'H2' && child.textContent.trim() === 'What you just saw') break;
    if (['P', 'OL', 'UL'].includes(child.tagName)) words.push(...[...child.querySelectorAll('strong')].map((word) => word.textContent.replace(/\s+/g, ' ').trim()));
  }
  return words;
});

/** Goes through those words one by one. Each call takes the next one, which has to be the word that the test expects there. */
async function walk(page) {
  const words = await boldWords(page);
  let at = 0;
  const next = (label) => { assert.equal(words[at], label, `bold word ${at + 1} on the page`); at += 1; };
  return {
    /** Words that the page explains. */
    terms: (...labels) => labels.forEach(next),
    /** A part of the simulation that the page points to. */
    part: async (label) => {
      next(label);
      assert.ok((await textOf(frame(page))).toLowerCase().includes(label.replace(/\.$/, '').toLowerCase()), `the simulation has a part called "${label}"`);
    },
    /** A control that the page tells the learner to use. */
    select: async (label, target = button(frame(page), label)) => { next(label); await target.click(); },
    done: () => assert.deepEqual(words.slice(at), [], 'the page names nothing else in bold'),
  };
}

/** The page itself says this, outside its simulations and closed sections. */
async function says(page, sentence) {
  const own = clean((await body(page).locator(':scope > :is(p, ol, ul)').allInnerTexts()).join(' '));
  assert.ok(own.includes(sentence), `the page says: ${sentence}`);
}

const open = async (lab, stepIdx) => {
  const page = await openStep(context, studio.base, { lab, stepIdx });
  return { page, bench: watchBench(page), on: await walk(page) };
};

test('lab21.step1.oneExtraFileFailsBothGradesAlthoughTheVerdictIsFine', async () => {
  const { page, bench, on } = await open(21, 0);
  on.terms('spec author', 'task executor', 'QA reviewer', 'plugin');

  await on.part('Load order.');
  await on.select('Matches no skill');
  assert.match(await textOf(frame(page)), /a mandatory rule kept only there is skipped/);
  await says(page, 'a rule that you keep only in the skill is now skipped');

  await on.part('QA boundary.');
  await on.select('Try Edit');
  assert.match(await textOf(frame(page)), /edit implementation\.mjs: tool unavailable/);
  await on.select('Run evidence');
  await on.select('Write verdict');
  assert.match(await textOf(frame(page)), /Boundary ✓ held Valid verdict ✓ yes/);
  await on.select('Replay the recorded evidence.log write');
  assert.match(await textOf(frame(page)), /Boundary ✕ broken by A evidence\.log Valid verdict ✕ the boundary broke, though the verdict is well formed/);
  await says(page, 'The verdict itself was fine, but it only counts if the reviewer kept to its role. So now both grades failed.');

  await on.part('Preflight.');
  await on.select('Delete the QA agent file');
  assert.match(await textOf(frame(page)), /ok=false/);
  await on.select('Restore the QA agent file');
  assert.match(await textOf(frame(page)), /ok=true/);
  assert.equal((await progress(page))['lab21/bundle'], true);
  await says(page, 'select Restore the QA agent file. That completes the step.');
  on.done();
  bench.assertNoBenchCalls();
});

test('lab21.step2.anEmptyListRefusesEvenTheCompanysOwnMarketplace', async () => {
  const { page, bench, on } = await open(21, 1);
  const source = page.getByLabel('Marketplace source', { exact: true });
  const launch = frame(page).locator('[data-sim="launch-preview"]');
  on.terms('marketplaces');

  await on.select('Publish and apply');
  on.terms('Marketplace source');
  await source.selectOption('random-org/unreviewed-plugins');
  await on.select('Try install');
  assert.match(await textOf(frame(page)), /Refused random-org\/unreviewed-plugins .* is not in strictKnownMarketplaces/);
  await says(page, "choose random-org/unreviewed-plugins, and select Try install. It's refused, because it isn't on the list.");

  await on.select('Total lockdown []');
  await button(frame(page), 'Publish and apply').click();
  await source.selectOption('contoso-internal/enterprise-copilot-harness');
  await on.select('Try install');
  assert.match(await textOf(frame(page)), /Refused contoso-internal\/enterprise-copilot-harness .*still registered.*is enabled: registration and enablement are not permission/);
  await says(page, "Choose the company's own marketplace, contoso-internal/enterprise-copilot-harness, and select Try install.");
  await says(page, "With an empty list, even the company's own marketplace was refused. It was still registered, and its plugin was still turned on");

  await on.part('Tool approval');
  assert.match(await textOf(launch), /--agent speckit\.<stem> --yolo/);
  await on.select('SPECKIT_COPILOT_ALLOW_ALL_TOOLS=0');
  assert.doesNotMatch(await textOf(launch.locator('pre, .l21-out').first()), /--yolo/);
  await says(page, 'and --yolo is gone');
  on.done();
  bench.assertNoBenchCalls();
});

test('lab22.step1.withoutThePlaceholderTheLayersLookTheSameAndThePlanIsEmpty', async () => {
  const { page, bench, on } = await open(22, 0);
  on.terms('Spec Kit', 'preset');

  await on.select('Project override');
  assert.match(await textOf(frame(page)), /top layer from: project override/);
  await on.select('spec-template');
  assert.match(await textOf(frame(page)), /top layer from: contoso-sdd v1\.0\.0/);
  await says(page, 'under spec-template, the top layer is still the preset');
  await on.select('plan-template');
  await button(frame(page), 'Project override').click();

  await on.part('Wrapper drill');
  await on.select('Edit source wrapper');
  assert.match(await textOf(frame(page)), /Order: gate → base → sign-off/);
  await says(page, 'Nothing changes yet, because the project uses its installed copy.');
  await on.select('Reinstall');
  const broken = await textOf(frame(page));
  assert.match(broken, /\[base\] core.*\[wrap\] contoso-sdd v1\.0\.0/);
  assert.match(broken, /Empty\. The wrapper has no \{CORE_TEMPLATE\}/);
  await says(page, 'the list of layers looked the same as before, but the plan was empty');
  assert.equal((broken.match(/Warning: composition/g) ?? []).length, 2);
  await says(page, 'only the two warnings tell you that');

  await on.select('Restore source wrapper');
  await on.select('Reinstall');
  assert.equal((await progress(page))['lab22/preset'], true);
  await says(page, 'Select Restore source wrapper and Reinstall. That completes the step.');
  on.done();
  bench.assertNoBenchCalls();
});

test('lab22.step2.aGreenExitInstalledNothingAndTheTwoRefusalsDiffer', async () => {
  const { page, bench, on } = await open(22, 1);
  const [install, catalog] = [frame(page), frame(page, 1)];

  await says(page, 'Select the three buttons in order');
  assert.equal(await install.locator('.cat-steps button').count(), 3);
  for (const each of await install.locator('.cat-steps button').all()) await each.click();
  const green = await textOf(install);
  assert.match(green, /Warning: Preset .* not found in catalog\. Skipping\..*exit 0/);
  await says(page, 'Spec Kit printed a warning, went on, and ended with exit code 0.');
  assert.match(green, /No presets installed\./);
  await says(page, "the project has none of the company's templates");
  assert.equal(await install.getByRole('group', { name: 'The correct command, not run' }).count(), 1);
  await says(page, "The third button only shows the right command; it doesn't run it.");

  on.terms('catalog');
  await on.select('Search governance', button(catalog, 'Search governance'));
  assert.match(await textOf(catalog), /community-governance/);
  await on.select('Apply org-only config', button(catalog, 'Apply org-only config'));
  await on.select('Install by ID', button(catalog, 'Install by ID'));
  assert.match(await textOf(catalog), /Preset 'community-governance' not found in catalog/);
  await says(page, 'Not found: no catalog in use lists that ID');
  await on.select('Re-declare community', button(catalog, 'Re-declare community'));
  assert.match(await textOf(catalog), /which is discovery-only \(install not allowed\)/);
  await says(page, 'The simulation tries the same install again.');
  await says(page, "Discovery-only: the catalog lists it, but doesn't let you install it.");
  on.done();
  bench.assertNoBenchCalls();
});

test('lab23.step1.theOverlayAddsFourStepsAndLeavesTheSixAlone', async () => {
  const { page, bench, on } = await open(23, 0);
  on.terms('workflow', 'gate', 'epic', 'extension', 'overlay');

  await on.select('Shorten the epic name');
  await on.select('Try specify extension add --dev');
  assert.match(await textOf(frame(page)), /must use extension namespace 'contoso-review'/);
  await says(page, "It's refused: every command has to carry the name of its extension.");
  await on.select('Restore the epic name');
  await button(frame(page), 'Try specify extension add --dev').click();
  assert.match(await textOf(frame(page)), /Base workflow: 6 steps/);
  await says(page, 'The extension alone added nothing to the workflow');

  await on.select('Add overlay');
  await on.select('Resolve');
  assert.match(await textOf(frame(page)), /Overlaid workflow: 10 steps.*10 steps, 4 from project:contoso-stages/);
  await says(page, 'Six steps became ten');
  assert.equal((await progress(page))['lab23/overlay'], true);
  await says(page, 'Select Add overlay and then Resolve. That completes the step.');
  on.done();
  bench.assertNoBenchCalls();
});

test('lab23.step2.aGoodReportDoesNotFinishTheRunAndAPersonDoes', async () => {
  const { page, bench, on } = await open(23, 1);
  const seen = () => textOf(frame(page));
  const status = async () => (await seen()).match(/status: (?:\S+ → )?(\w+) (?:UN)?CHANGED/)?.[1];
  let approved = 0;
  on.terms('pauses', 'Run next step', 'Approve');

  while (!(await seen()).includes('Gate review-qa is asking')) {
    const approve = button(frame(page), 'Approve');
    if (await approve.count()) approved += 1;
    await ((await approve.count()) ? approve : button(frame(page), 'Run next step')).click();
  }
  assert.equal(approved, 3);
  await says(page, 'select Approve at each of the first three gates. Stop at review-qa, and read the QA report.');
  assert.match(await seen(), /Verdict: reject/);

  await on.select('Reject');
  assert.equal(await status(), 'paused');
  assert.match(await seen(), /current_step_id: review-qa UNCHANGED/);
  await says(page, 'the run stayed at the same step');
  await on.select('Apply the sample fix');
  await on.select('Refresh QA');
  assert.match(await seen(), /Verdict: approve/);
  assert.equal(await status(), 'paused');
  await says(page, "A good report didn't finish the run.");
  await on.select('Resume');
  await button(frame(page), 'Approve').click();
  assert.match(await seen(), /Run completed/);

  await on.select('Try a broken overlay', frame(page).getByRole('tab', { name: 'Try a broken overlay' }));
  for (const label of ['on_reject: rework', 'Add', 'Resolve', 'Run']) await on.select(label);
  const verdicts = await Promise.all(['add', 'resolve', 'run'].map((stage) => textOf(frame(page).locator(`[data-wfr-drl="stage-${stage}"] .wfr-drl-status`))));
  assert.deepEqual(verdicts.map((text) => text.includes('refused')), [false, false, true], 'only the run refuses it, as step 1 says');
  on.done();
  bench.assertNoBenchCalls();
});

test('lab24.step1.theGuardStopsAnAllowedNameAndTheValidatorStopsThreeFaults', async () => {
  const { page, bench, on } = await open(24, 0);
  on.terms('guard');

  await on.select('feature-spec');
  await on.select('Save locally');
  assert.match(await textOf(frame(page)), /No push, so no workflow runs and nobody is told/);
  await says(page, "A file on your laptop can't tell anyone anything.");
  await on.select('Push signal');
  await on.select('Change the assignee');
  await on.select('Run the guard');
  assert.match(await textOf(frame(page)), /The allowlist would accept casey-qa\. Only the guard knows the route\./);
  await says(page, "The guard stopped a name that's on the list of allowed people.");
  await on.select('Restore the computed proposal');
  assert.equal((await progress(page))['lab24/task-prompt'], true);
  await says(page, "That completes the step, but there's one more exercise below.");

  const editor = frame(page, 1);
  const preview = /Registry-resolved dispatch preview\. Nothing ran\./;
  const repair = async () => {
    await editor.getByRole('button', { name: /^Repair/ }).first().click();
    assert.match(await textOf(editor), preview);
  };
  const model = (await textOf(editor)).match(/claude-[\w.-]+\w/)?.[0];
  on.terms('validator', 'Repair');
  for (const file of ['src/routes/students.ts', 'src/repos/student-repo.ts', 'tests/student-repo.test.ts']) await button(editor, file).click();
  assert.match(await textOf(editor), /more than 3 owned files, split the task/);
  assert.doesNotMatch(await textOf(editor), preview);
  await says(page, "Add the three files that aren't protected. With the locked one, that makes four, and three is the limit.");
  await repair();
  await button(editor, 'src/entities/course.ts').click();
  assert.match(await textOf(editor), /src\/entities\/course\.ts is both owned and do-not-modify/);
  await says(page, 'Add src/entities/course.ts, which is on the list of files not to touch.');
  await repair();
  assert.ok(model, 'the green box names a model');
  await editor.locator('input[type=text], input:not([type])').first().fill(model);
  assert.match(await textOf(editor), new RegExp(`tier ${model} is not a registry tier \\(cheap, standard, premium\\)`));
  await says(page, 'Under tier, replace standard with the name of the model in the green box.');
  await repair();
  on.done();
  bench.assertNoBenchCalls();
});

test('lab24.step2.twoOfSevenMarkersDoNotCountAndT014StaysAsItWas', async () => {
  const { page, bench, on } = await open(24, 1);
  on.terms('marker');

  await on.select("Try Dana's marker");
  assert.match(await textOf(frame(page)), /Author mismatch/);
  await on.select("Try Casey's APPROVED review");
  assert.match(await textOf(frame(page)), /Verdict\/state mismatch/);
  await on.select('Count the complete seed');
  assert.match(await textOf(frame(page)), /Records of record: 5 · 2 invalid · approve\/reject\/escalated 4\/1\/0/);
  await says(page, "Two of the seven markers didn't count. That left four approvals and one rejection.");
  await on.select('Project T014 again');
  assert.match(await textOf(frame(page)), /Project T014 again creates nothing\./);
  await says(page, 'T014 already had an issue, so projecting it again created nothing.');
  await on.select('Add and validate T016');
  assert.match(await textOf(frame(page)), /T016 passes the validator: it supersedes T014\./);
  await says(page, 'The fix is a new task, T016, which says that it replaces T014 and closes its issue.');
  await on.select('Resume only');
  assert.match(await textOf(frame(page)), /Resume only asks the gate again; does not run QA\./);
  await says(page, 'resuming only asks the gate again');
  await on.select('Start fresh QA');
  assert.match(await textOf(frame(page)), /a new process, not this chat/);
  on.done();
  bench.assertNoBenchCalls();
});

test('lab25.step1.addingUpAllSpansDoublesTheTotal', async () => {
  const { page, bench, on } = await open(25, 0);
  const tree = body(page).locator('figure.idg');
  const total = async () => Number.parseFloat(await tree.locator('.idg-total strong').innerText());
  on.terms('trace', 'span', 'Root only');

  const atTheTop = await total();
  await on.select('All spans', tree.getByRole('button', { name: /All spans/ }));
  assert.equal(await total(), 2 * atTheTop);
  await says(page, 'The total doubled, although nothing more was used.');
  assert.match(await body(page).locator('.snippet pre').first().innerText(), /"contoso\.bundle\.version"/);
  await says(page, 'contoso.bundle.version puts the version of your plugin on every span.');
  on.done();
  bench.assertNoBenchCalls();
});

test('lab25.step2.withoutTheKeyTheSessionsLoseTheirFeatureAndTheRejectionStays', async () => {
  const { page, bench, on } = await open(25, 1);
  on.terms('KQL');

  await on.select('provenance');
  await on.select('Run preset');
  await on.part('Highlight a key');
  await on.select('qa-review', frame(page).locator('button').filter({ hasText: /^(● )?qa-review$/ }));
  const joined = await textOf(frame(page));
  assert.ok(joined.indexOf('review-qa reject') >= 0 && joined.indexOf('review-qa reject') < joined.indexOf('review-qa approve'));
  await says(page, 'Find the rejection, and the approval that came later.');
  await on.select('Hide the span key');
  const hidden = await textOf(frame(page));
  assert.match(hidden, /unjoined session telemetry/);
  assert.match(hidden, /review-qa reject/);
  await says(page, "Without the key, you can't tell which feature a session belongs to. The rejection is still there, because it comes from the approvals.");
  on.done();
  bench.assertNoBenchCalls();
});

test('lab26.step1.theBoardFindsReadyWorkAndShowsAScriptAsText', async () => {
  const { page, bench, on } = await open(26, 0);
  page.on('dialog', (dialog) => { assert.fail(`the title ran: ${dialog.message()}`); });
  const rows = frame(page).locator('[data-brd="rows"]');
  const row = async (number) => textOf(rows.locator(':scope > *').filter({ hasText: `#${number}` }).first());
  on.terms('canvas', 'ready');

  await on.select('Open');
  assert.match(await row(53), /ready/);
  assert.match(await row(59), /blocked by 53/);
  assert.doesNotMatch(await textOf(rows), /#52\b/);
  await says(page, "#53 was ready, although the issue that it depends on wasn't on the screen.");
  await on.select('Closed');
  assert.match(await row(52), /closed/);
  await says(page, 'Select Closed, and find #52. #53 was waiting for it.');
  await on.select('Adversarial board');
  await frame(page).getByRole('button', { name: /^Inspect/ }).first().click();
  assert.match(await textOf(frame(page)), /&lt;script&gt;/);
  await says(page, 'so < becomes &lt;.');
  assert.equal((await progress(page))['lab26/canvas'], true);
  await says(page, 'inspect #999. That completes the step.');
  on.done();
  bench.assertNoBenchCalls();
});

test('lab26.step2.whatThePageSaysAboutTheActionsIsTrueOfTheRealExtension', async () => {
  const { page, on } = await open(26, 1);
  const action = (canvas, name) => canvas.actions.find((each) => each.name === name).inputSchema;
  const dispatch = action(buildSdlcBoardCanvas({ fixturePath: '' }), 'dispatch');
  const composer = buildReleaseComposerCanvas({ repoRoot: '' });

  assert.ok('dryRun' in dispatch.properties);
  await says(page, 'At first, it only tells you what it would post. It posts when you turn this dry run off.');
  assert.ok(!('dryRun' in action(composer, 'publish').properties));
  await says(page, 'publish posts it on GitHub right away, without a dry run.');
  for (const schema of [dispatch, action(composer, 'save_draft'), action(composer, 'publish')]) assert.ok(schema.required.includes('capabilityToken'));
  await says(page, 'the extension refuses a change without it');
  on.terms('extension', 'Every open panel has a key.', 'The board shows you first.', "Saving isn't publishing.");
  on.done();
});
