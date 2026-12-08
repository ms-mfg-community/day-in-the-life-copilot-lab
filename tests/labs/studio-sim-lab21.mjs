// Lab 21 (Release A, Loops A and B) acceptance tests, signed out: managed settings, the figure and preflight,
// the QA-boundary rehearsal, the load lifecycle, and the Spec Kit launch preview.
// Build first: cd lab-studio && npm run build
// Run: LAB_STUDIO_QA_SCRATCH=<scratch dir> node --test --test-concurrency=1 tests/labs/studio-sim-lab21.mjs
// With STUDIO_URL set the same file runs, unchanged, against that studio; the checks that drive the bench terminal skip themselves.
// Every simulation check runs signed out and asserts that nothing reached the bench: no terminal line, no verify, no sandbox, no Copilot.
import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, test } from 'node:test';
import { launchBrowser, openStep, progress, resetSandbox, shot, startStudio, watchBench } from './helpers/studio-sim.mjs';

const BUNDLE = 0;
const LOCKDOWN = 1;
const INTERNAL = 'contoso-internal/enterprise-copilot-harness';
const PLUGINS = 'github/copilot-plugins';
const AWESOME = 'github/awesome-copilot';
const BLOCKED = 'random-org/unreviewed-plugins';
const QA_AGENT = 'enterprise/qa-reviewer.agent.md';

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

/** A screenshot of the whole manual column: the studio scrolls it inside the window, so the window is made tall for the shot. */
async function evidence(page, name) {
  const size = page.viewportSize();
  await page.setViewportSize({ width: size.width, height: 2400 });
  await shot(page, name);
  await page.setViewportSize(size);
}

// ── the console ──────────────────────────────────────────────────────────────

const consoleStep = () => openStep(context, studio.base, { lab: 21, stepIdx: LOCKDOWN });
const publishButton = (page) => page.getByRole('button', { name: 'Publish and apply', exact: true });
const tryButton = (page) => page.getByRole('button', { name: 'Try install', exact: true });
const lockdownButton = (page) => page.getByRole('button', { name: 'Total lockdown []', exact: true });
const removeButton = (page, repo) => page.getByRole('button', { name: `Remove ${repo} from the draft`, exact: true });
const restoreButton = (page, repo) => page.getByRole('button', { name: `Restore ${repo} to the draft`, exact: true });
const pane = (page, key) => page.locator(`[data-pane="${key}"]`);
const result = (page) => page.locator('.l21-result');
const status = (page) => page.locator('.l21-status');
const installs = (page) => page.locator('.l21-installs li code').allInnerTexts();

async function tryInstall(page, repo) {
  await page.getByLabel('Marketplace source').selectOption(repo);
  await tryButton(page).click();
}

async function expectVerdict(page, source, verdict, reason) {
  await page.waitForFunction(
    ([repo, expected]) => document.querySelector('.l21-result')?.getAttribute('data-verdict') === expected
      && document.querySelector('.l21-result')?.textContent.includes(repo),
    [source, verdict],
  );
  assert.equal(await result(page).getAttribute('data-verdict'), verdict, `${source} is ${verdict}`);
  if (reason) assert.equal(await result(page).getAttribute('data-reason'), reason, `${source}: why`);
}

const announced = (page, pattern) => page.locator('.sim-live', { hasText: pattern }).waitFor();

test('lab21.A1.1.theExampleAppliedAllowsTheInternalMarketplaceAndRefusesTheUnreviewedOneWithNoInstallRecorded', async () => {
  const page = await consoleStep();
  const bench = watchBench(page);

  assert.match(await status(page).innerText(), /Not published yet\./);
  await tryInstall(page, BLOCKED);
  await expectVerdict(page, BLOCKED, 'allowed', 'no-policy');
  assert.match(await result(page).innerText(), /Nothing is published yet/, 'before Publish nothing restricts a source');
  assert.deepEqual(await installs(page), [BLOCKED], 'an install made before any policy exists stays recorded');

  await page.getByRole('radio', { name: 'contoso-internal' }).check();
  await page.locator('summary', { hasText: 'Preview the file Publish writes' }).click();
  const preview = await page.locator('details.kit-drawer pre.l21-json').first().innerText();
  assert.match(preview, /"strictKnownMarketplaces": \[/);
  assert.match(await page.locator('details.kit-drawer[open] p code').first().innerText(), /^contoso-internal\/\.github-private\/copilot\/managed-settings\.json$/);

  await publishButton(page).click();
  assert.match(await status(page).innerText(), /Active \(simulated\) in contoso-internal\/\.github-private\/copilot\/managed-settings\.json/);
  await announced(page, /Published \(simulated\) to contoso-internal\/\.github-private\/copilot\/managed-settings\.json\. Active \(simulated\)/);
  assert.equal(await result(page).count(), 0, 'publishing clears the earlier attempt');
  assert.deepEqual(await installs(page), [], 'a new policy starts the install log over');

  await tryInstall(page, INTERNAL);
  await expectVerdict(page, INTERNAL, 'allowed', 'listed');
  assert.deepEqual(await installs(page), [INTERNAL]);

  await tryInstall(page, BLOCKED);
  await expectVerdict(page, BLOCKED, 'refused', 'not-listed');
  assert.match(await result(page).innerText(), /No install recorded\./);
  assert.deepEqual(await installs(page), [INTERNAL], 'the refused install is not recorded');
  await announced(page, /Refused\. random-org\/unreviewed-plugins is not in strictKnownMarketplaces\./);

  await evidence(page, 'lab21-A1-1-example-applied.png');
  bench.assertNoBenchCalls();
  assert.deepEqual(await progress(page), {}, 'a simulation on a quiz step completes nothing by itself');
});

test('lab21.A1.2.aDraftIsNotAppliedSoRemovingAnEntryOnlyRefusesItOncePublished', async () => {
  const page = await consoleStep();
  const bench = watchBench(page);
  await publishButton(page).click();

  await removeButton(page, PLUGINS).click();
  assert.equal(await page.locator(`li[data-repo="${PLUGINS}"]`).getAttribute('data-kept'), 'false');
  assert.match(await pane(page, 'strictKnownMarketplaces').locator('pre').innerText(), /^\[\n {2}\{ "source": "github", "repo": "contoso-internal\/enterprise-copilot-harness" \},\n {2}\{ "source": "github", "repo": "github\/awesome-copilot" \}\n\]$/);
  assert.match(await status(page).innerText(), /Your draft differs from what is active\. Publish to apply it\./);

  await tryInstall(page, PLUGINS);
  await expectVerdict(page, PLUGINS, 'allowed', 'listed');
  assert.deepEqual(await installs(page), [PLUGINS], 'the draft is not applied, so it is still allowed');
  await evidence(page, 'lab21-A1-2-draft-not-applied.png');

  await publishButton(page).click();
  assert.doesNotMatch(await status(page).innerText(), /differs/);
  await tryInstall(page, PLUGINS);
  await expectVerdict(page, PLUGINS, 'refused', 'not-listed');
  assert.deepEqual(await installs(page), [], 'the new policy started the log over, and the refusal added nothing');
  await tryInstall(page, AWESOME);
  await expectVerdict(page, AWESOME, 'allowed', 'listed');
  assert.deepEqual(await installs(page), [AWESOME]);

  await restoreButton(page, PLUGINS).click();
  assert.equal(await page.locator(`li[data-repo="${PLUGINS}"]`).getAttribute('data-kept'), 'true');
  assert.equal(await page.locator('.l21-stale').count(), 1, 'restoring in the draft is not applying it either');
  await tryInstall(page, PLUGINS);
  await expectVerdict(page, PLUGINS, 'refused', 'not-listed');
  await evidence(page, 'lab21-A1-2-draft-then-applied.png');
  bench.assertNoBenchCalls();
});

test('lab21.A1.switchingSourceOrgAndRestoringARowChangesThePreviewBeforeItChangesTheActivePolicy', async () => {
  const page = await consoleStep();
  const bench = watchBench(page);
  const pathIn = (org) => `${org}/.github-private/copilot/managed-settings.json`;
  await removeButton(page, PLUGINS).click();
  await publishButton(page).click();

  await page.getByRole('radio', { name: 'ms-mfg-community', exact: true }).check();
  await restoreButton(page, PLUGINS).click();
  const summary = page.locator('summary', { hasText: 'Preview the file Publish writes' });
  await summary.click();
  const preview = page.locator('details[open]').filter({ has: summary });
  assert.equal(await preview.locator('p code').innerText(), pathIn('ms-mfg-community'), 'the preview targets the newly selected organization');
  assert.deepEqual(JSON.parse(await preview.locator('pre').textContent()).strictKnownMarketplaces, [
    { source: 'github', repo: INTERNAL },
    { source: 'github', repo: PLUGINS },
    { source: 'github', repo: AWESOME },
  ]);
  assert.equal(await status(page).locator('code').innerText(), pathIn('contoso-internal'), 'the first policy is still active');
  await tryInstall(page, PLUGINS);
  await expectVerdict(page, PLUGINS, 'refused', 'not-listed');
  assert.deepEqual(await installs(page), []);

  await publishButton(page).click();
  assert.equal(await status(page).locator('code').innerText(), pathIn('ms-mfg-community'));
  await tryInstall(page, PLUGINS);
  await expectVerdict(page, PLUGINS, 'allowed', 'listed');
  assert.deepEqual(await installs(page), [PLUGINS], 'the restored source can install only once it has been reapplied');
  bench.assertNoBenchCalls();
});

test('lab21.A1.3.totalLockdownRefusesEvenTheInternalMarketplaceAndLeavesRegistrationAndEnablementByteForByte', async () => {
  const page = await consoleStep();
  const bench = watchBench(page);
  const before = {
    extra: await pane(page, 'extraKnownMarketplaces').innerHTML(),
    enabled: await pane(page, 'enabledPlugins').innerHTML(),
  };
  await publishButton(page).click();

  await lockdownButton(page).click();
  assert.equal((await pane(page, 'strictKnownMarketplaces').locator('pre').innerText()).trim(), '[]');
  assert.equal(await page.locator('li.l21-row[data-kept="false"]').count(), 3);
  await tryInstall(page, INTERNAL);
  await expectVerdict(page, INTERNAL, 'allowed', 'listed'); // the unapplied [] changes nothing

  await publishButton(page).click();
  await tryInstall(page, INTERNAL);
  await expectVerdict(page, INTERNAL, 'refused', 'empty-array');
  const why = await result(page).innerText();
  assert.match(why, /strictKnownMarketplaces is \[\]: complete marketplace lockdown, first-party sources included\./);
  assert.match(why, /still registered as contoso-plugins and enterprise-harness@contoso-plugins is enabled: registration and enablement are not permission\./);
  assert.deepEqual(await installs(page), [], 'nothing was recorded under []');
  for (const repo of [PLUGINS, AWESOME, BLOCKED]) {
    await tryInstall(page, repo);
    await expectVerdict(page, repo, 'refused', 'empty-array');
  }
  assert.equal(await pane(page, 'extraKnownMarketplaces').innerHTML(), before.extra, 'extraKnownMarketplaces: byte for byte');
  assert.equal(await pane(page, 'enabledPlugins').innerHTML(), before.enabled, 'enabledPlugins: byte for byte');
  await tryInstall(page, INTERNAL);
  await evidence(page, 'lab21-A1-3-total-lockdown.png');
  bench.assertNoBenchCalls();
});

test('lab21.A1.4.resetRestoresTheExampleAndTheLocalYamlLineIsThere', async () => {
  const page = await consoleStep();
  const bench = watchBench(page);
  await lockdownButton(page).click();
  await publishButton(page).click();
  await tryInstall(page, BLOCKED);
  await page.getByRole('button', { name: 'Reset ↺', exact: true }).click();

  assert.equal(await page.locator('li.l21-row[data-kept="true"]').count(), 3, 'the example allowlist is back');
  assert.equal(await page.locator('li.l21-row[data-kept="false"]').count(), 0);
  assert.match(await pane(page, 'strictKnownMarketplaces').locator('pre').innerText(), new RegExp(`"repo": "${INTERNAL}"[\\s\\S]*"repo": "${PLUGINS}"[\\s\\S]*"repo": "${AWESOME}"`));
  assert.match(await status(page).innerText(), /Not published yet\./);
  assert.equal(await result(page).count(), 0);
  assert.deepEqual(await installs(page), []);
  await announced(page, /Simulation reset\./);
  assert.match(await page.locator('.l21-aside').innerText(), /org-policy\.example\.yaml is a portable\/CI example\. The client does not consult it\./);
  await evidence(page, 'lab21-A1-4-reset.png');
  bench.assertNoBenchCalls();
});

/** Press Tab (or Shift+Tab, when the control is behind the focus) until `locator`'s element has focus: a control reached by the keyboard alone. */
async function tabTo(page, locator, limit = 400) {
  const handle = await locator.elementHandle();
  for (let presses = 0; presses < limit; presses += 1) {
    const where = await handle.evaluate((element) => {
      const active = document.activeElement;
      if (element === active) return 'here';
      if (!active || active === document.body) return 'ahead';
      return active.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING ? 'ahead' : 'behind';
    });
    if (where === 'here') return;
    await page.keyboard.press(where === 'behind' ? 'Shift+Tab' : 'Tab');
  }
  assert.fail(`the keyboard never reached ${locator}`);
}

test('lab21.A1.4.keyboardAloneCompletesCriteriaOneToThree', async () => {
  const page = await consoleStep();
  const bench = watchBench(page);
  const press = async (locator, key) => { await tabTo(page, locator); await page.keyboard.press(key); };
  const choose = async (repo, steps) => { // the picker is a native select: arrow keys move it
    await tabTo(page, page.getByLabel('Marketplace source'));
    for (const key of steps) await page.keyboard.press(key);
    assert.equal(await page.getByLabel('Marketplace source').inputValue(), repo);
  };

  await tabTo(page, page.getByRole('radio', { name: 'contoso-internal' }));
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.getByRole('radio', { name: 'ms-mfg-community' }).isChecked(), true, 'arrow keys pick the org');
  await page.keyboard.press('ArrowLeft');

  await press(publishButton(page), 'Enter');                                   // 1: apply the example
  await press(tryButton(page), 'Enter');
  await expectVerdict(page, INTERNAL, 'allowed', 'listed');
  await choose(BLOCKED, ['ArrowDown', 'ArrowDown', 'ArrowDown']);
  await press(tryButton(page), 'Space');
  await expectVerdict(page, BLOCKED, 'refused', 'not-listed');
  assert.deepEqual(await installs(page), [INTERNAL]);

  await press(removeButton(page, PLUGINS), 'Enter');                           // 2: the draft is not applied
  await choose(PLUGINS, ['ArrowUp', 'ArrowUp']);
  await press(tryButton(page), 'Enter');
  await expectVerdict(page, PLUGINS, 'allowed', 'listed');
  await press(publishButton(page), 'Enter');
  await press(tryButton(page), 'Enter');
  await expectVerdict(page, PLUGINS, 'refused', 'not-listed');

  await press(lockdownButton(page), 'Enter');                                  // 3: [] refuses even the internal marketplace
  await press(publishButton(page), 'Enter');
  await choose(INTERNAL, ['ArrowUp']);
  await press(tryButton(page), 'Enter');
  await expectVerdict(page, INTERNAL, 'refused', 'empty-array');
  await evidence(page, 'lab21-A1-4-keyboard-only.png');
  bench.assertNoBenchCalls();
});

test('lab21.A1.quiz.predictingTheConsoleOutcomeCompletesTheStep', async () => {
  const page = await consoleStep();
  const bench = watchBench(page);
  await lockdownButton(page).click();
  await publishButton(page).click();
  await tryInstall(page, INTERNAL);
  await expectVerdict(page, INTERNAL, 'refused', 'empty-array');

  const options = page.locator('.quiz input[type=radio]');
  assert.equal(await options.count(), 3);
  assert.match(await page.locator('.quiz-q').innerText(), /^Predict:/);
  await options.nth(1).check(); // "Allowed: it is registered and its plugin is enabled": registration is not permission
  await page.getByRole('button', { name: 'Check answer ▸', exact: true }).click();
  await page.locator('.quiz-result.no').waitFor();
  assert.equal((await progress(page))['lab21/lockdown'], undefined);
  await options.nth(2).check(); // "the panes empty out too": the console just showed they did not
  await page.getByRole('button', { name: 'Check answer ▸', exact: true }).click();
  await page.locator('.quiz-result.no').waitFor();
  await options.nth(0).check();
  await page.getByRole('button', { name: 'Check answer ▸', exact: true }).click();
  await page.locator('.quiz-result.ok').waitFor();
  assert.match(await page.locator('.quiz-result.ok').innerText(), /not permission/);
  assert.equal((await progress(page))['lab21/lockdown'], true);
  await evidence(page, 'lab21-A1-quiz.png');
  bench.assertNoBenchCalls();
});

// ── the figure ───────────────────────────────────────────────────────────────

/** The Enlarge button of the figure; the load walk has one of its own further down the step. */
const figureEnlarge = (page) => page.locator('figure.kit-figure').getByRole('button', { name: 'Enlarge ⤢', exact: true });

test('lab21.A2.theFigureEnlargesReadableAtDesktopSizeEscClosesItAndTheTextDescriptionIsThere', async () => {
  const page = await openStep(context, studio.base, { lab: 21, stepIdx: BUNDLE });
  const bench = watchBench(page);
  const figure = page.locator('figure.kit-figure');
  assert.equal(await figure.count(), 1);
  const privilegeNote = page.locator('.manual .note').first();
  assert.equal(await privilegeNote.evaluate((note) => note.nextElementSibling?.tagName), 'P', 'the visible lead comes directly after the privilege note');
  assert.equal(await privilegeNote.evaluate((note) => note.nextElementSibling?.nextElementSibling === document.querySelector('figure.kit-figure')), true,
    'the figure comes directly after the visible lead');
  assert.equal(await figure.evaluate((element) => element.nextElementSibling?.matches('section.sim-frame') ?? false), true,
    'the simulation comes directly after the figure');
  const caption = await figure.locator('figcaption').innerText();
  for (const zone of ['source org and policy files', 'marketplace and telemetry gate', 'local dry-run and QA boundary']) {
    assert.ok(caption.includes(zone), `the caption names "${zone}"`);
  }
  await figure.locator('img').scrollIntoViewIfNeeded();
  await page.waitForFunction(() => { const image = document.querySelector('figure.kit-figure img'); return image && image.complete && image.naturalWidth > 0; });

  const enlarge = figureEnlarge(page);
  await enlarge.click();
  const dialog = page.locator('dialog.kit-dialog[open]');
  await dialog.waitFor();
  assert.equal(await dialog.getAttribute('aria-labelledby') !== null, true, 'the dialog is named');
  assert.match(await dialog.locator('h2').innerText(), /^Lab 21 live execution capture/);
  const box = await dialog.locator('.kit-viewport img').boundingBox();
  assert.ok(box && box.width >= 1200 && box.x >= 0 && box.x + box.width <= 1440, `the image fits the window at a readable size (${box?.width}px wide)`);
  await dialog.getByRole('button', { name: '100%', exact: true }).click();
  assert.equal(Math.round((await dialog.locator('.kit-viewport img').boundingBox()).width), 1600, '100% is the capture at its own size');
  await dialog.getByRole('button', { name: 'Fit', exact: true }).click();
  await evidence(page, 'lab21-A2-enlarge.png');

  await page.keyboard.press('Escape');
  await page.locator('dialog.kit-dialog[open]').waitFor({ state: 'detached' });
  assert.equal(await enlarge.evaluate((button) => button === document.activeElement), true, 'focus returns to Enlarge');

  await page.locator('summary', { hasText: 'Text description' }).click();
  const description = await page.locator('.kit-figure-desc p').innerText();
  assert.match(description, /^Three-stage execution diagram captured from ms-mfg-community\/\.github-private/);
  assert.doesNotMatch(description, /\banimat(ed|ion)\b/i, 'the figure is a still picture, so its description does not call it animated');
  await evidence(page, 'lab21-A2-text-description.png');
  bench.assertNoBenchCalls();
});

// ── the figure is a still picture ────────────────────────────────────────────

/*
 * The kit Figure shows the still copy (`-still.svg` on the production build), inline and enlarged, and offers no motion control:
 * the captures' own motion is too slight to see, so a Play button looked as if it did nothing. document.getAnimations() cannot
 * see inside an <img>, so we check both the image's src and pixel captures half a second apart.
 */
const figureImage = (page) => page.locator('figure.kit-figure > img');
const dialogImage = (page) => page.locator('dialog.kit-dialog[open] .kit-viewport img');

/** Nothing in the figure, its open dialog included, offers to play or pause the picture, and nothing says why it cannot be played. */
async function assertNoMotionControl(page, when) {
  const figure = page.locator('figure.kit-figure');
  assert.equal(await figure.getByRole('button', { name: /animation/i }).count(), 0, `no Play or Pause button ${when}`);
  assert.equal(await figure.locator('.kit-figure-motion, .kit-figure-motion-note').count(), 0, `no motion control or reduced-motion note ${when}`);
  assert.equal(await figure.getByText(/Reduced motion/).count(), 0, `nothing in the figure says "Reduced motion" ${when}`);
}

/** Wait until `locator`'s image has finished loading whatever its src is now, and two frames more so what it shows has been painted. */
async function imageLoaded(locator) {
  await locator.evaluate((image) => (image.complete && image.naturalWidth > 0
    ? true
    : new Promise((resolve) => { image.addEventListener('load', () => resolve(true), { once: true }); })));
  await locator.evaluate(() => new Promise((resolve) => { requestAnimationFrame(() => requestAnimationFrame(resolve)); }));
}

/** Captures of `locator` taken `gaps` milliseconds apart, the first one straight away. */
async function captures(page, locator, gaps) {
  const taken = [await locator.screenshot()];
  for (const gap of gaps) {
    await page.waitForTimeout(gap);
    taken.push(await locator.screenshot());
  }
  return taken;
}

/** The picture does not change over about a second and a half, which is longer than any one frame of its own loops. */
async function assertStill(page, locator, when) {
  const [first, ...later] = await captures(page, locator, [500, 500, 500]);
  later.forEach((capture, i) => assert.ok(first.equals(capture), `the figure is moving ${when}: capture ${i + 2} differs from the first`));
}

const isStillSrc = (src) => /-still(?:-[^/.]+)?\.svg(?:$|\?)/.test(src ?? '');

/** Wait until the dialog's own fade-in, which runs only when motion is allowed, has finished, so a capture is not of the dialog sliding into place. */
const dialogSettled = (page) => page.locator('dialog.kit-dialog[open]').evaluate((dialog) => Promise.all(
  dialog.getAnimations({ subtree: true }).filter((animation) => animation.effect?.getTiming().iterations !== Infinity).map((animation) => animation.finished),
));

test('lab21.A2.theFigureIsAStillPictureWithNoMotionControlAndNothingMovesByItself', async () => {
  const page = await openStep(context, studio.base, { lab: 21, stepIdx: BUNDLE });
  const bench = watchBench(page);
  const image = figureImage(page);
  await image.scrollIntoViewIfNeeded();
  await imageLoaded(image);

  assert.equal(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches), false, 'this check runs with the default motion setting');
  const src = await image.getAttribute('src');
  assert.equal(isStillSrc(src), true, `the figure is the still copy, got ${src}`);
  assert.deepEqual(await page.locator('figure.kit-figure figcaption > button').allInnerTexts(), ['Enlarge ⤢'], 'Enlarge is the only button in the caption');
  await assertNoMotionControl(page, 'in the figure');
  await assertStill(page, image, 'with no learner action at all');
  assert.equal(await page.locator('.manual').evaluate((manual) => manual.getAnimations({ subtree: true }).length), 0, 'nothing in the manual runs an animation on its own');
  await evidence(page, 'lab21-A2-figure-still.png');
  bench.assertNoBenchCalls();
});

test('lab21.A2.theKeyboardReachesEnlargeAsTheFiguresOnlyControlAndItOpensTheStillCopy', async () => {
  const page = await openStep(context, studio.base, { lab: 21, stepIdx: BUNDLE });
  const bench = watchBench(page);
  const image = figureImage(page);
  await image.scrollIntoViewIfNeeded();
  await imageLoaded(image);

  const enlarge = figureEnlarge(page);
  await tabTo(page, enlarge);
  await page.keyboard.press('Enter');
  await page.locator('dialog.kit-dialog[open]').waitFor();
  await dialogSettled(page);
  await imageLoaded(dialogImage(page));
  assert.equal(isStillSrc(await dialogImage(page).getAttribute('src')), true, 'Enter on Enlarge opens the still copy');
  await page.keyboard.press('Escape');
  await page.locator('dialog.kit-dialog[open]').waitFor({ state: 'detached' });
  assert.equal(await enlarge.evaluate((button) => button === document.activeElement), true, 'Escape returns focus to Enlarge');

  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement?.matches('details.kit-figure-desc > summary') ?? false), true,
    'the next stop after Enlarge is the text description: there is no Play or Pause button in between');
  await assertNoMotionControl(page, 'after using the keyboard');
  bench.assertNoBenchCalls();
});

test('lab21.A2.enlargeShowsTheStillCopyTooWithNoMotionControlInTheDialogAndNothingInItMoves', async () => {
  const page = await openStep(context, studio.base, { lab: 21, stepIdx: BUNDLE });
  const bench = watchBench(page);
  const enlarge = figureEnlarge(page);
  await figureImage(page).scrollIntoViewIfNeeded();

  await enlarge.click();
  await page.locator('dialog.kit-dialog[open]').waitFor();
  await dialogSettled(page);
  await imageLoaded(dialogImage(page));
  assert.equal(isStillSrc(await dialogImage(page).getAttribute('src')), true, 'the enlarged image is the still copy');
  await assertNoMotionControl(page, 'in the enlarged view');
  await assertStill(page, dialogImage(page), 'in the enlarged view');
  await page.keyboard.press('Escape');
  await page.locator('dialog.kit-dialog[open]').waitFor({ state: 'detached' });
  assert.equal(isStillSrc(await figureImage(page).getAttribute('src')), true, 'the figure behind it is still the still copy');
  bench.assertNoBenchCalls();
});

test('lab21.A2.underReducedMotionTheFigureIsTheSameStillPictureWithNoNoteAndSwitchingTheSettingLiveChangesNothing', async () => {
  const page = await openStep(context, studio.base, { lab: 21, stepIdx: BUNDLE });
  const bench = watchBench(page);
  const image = figureImage(page);
  await image.scrollIntoViewIfNeeded();
  await imageLoaded(image);

  // Switch reduced motion on live without reloading: the figure has no motion setting to follow, so nothing about it changes.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await imageLoaded(image);

  assert.equal(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches), true);
  assert.equal(isStillSrc(await image.getAttribute('src')), true, 'the figure is the same still copy under reduced motion');
  await assertNoMotionControl(page, 'under reduced motion');
  await assertStill(page, image, 'under reduced motion');
  await evidence(page, 'lab21-A2-figure-reduced-motion.png');

  const enlarge = figureEnlarge(page);
  await tabTo(page, enlarge);
  await page.keyboard.press('Enter');
  await page.locator('dialog.kit-dialog[open]').waitFor();
  await dialogSettled(page);
  await imageLoaded(dialogImage(page));
  assert.equal(isStillSrc(await dialogImage(page).getAttribute('src')), true, 'enlarged image is still under reduced motion');
  await assertNoMotionControl(page, 'in the enlarged view under reduced motion');
  await assertStill(page, dialogImage(page), 'in the enlarged view under reduced motion');
  await shot(page, 'lab21-A2-figure-reduced-motion-enlarged.png');
  await page.keyboard.press('Escape');
  await page.locator('dialog.kit-dialog[open]').waitFor({ state: 'detached' });
  assert.equal(await enlarge.evaluate((button) => button === document.activeElement), true, 'Escape returns focus to Enlarge');

  // And back off again: the setting changing the other way changes nothing either.
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await imageLoaded(image);
  assert.equal(isStillSrc(await image.getAttribute('src')), true, 'the figure is still the still copy once reduced motion is switched off');
  await assertNoMotionControl(page, 'once reduced motion is switched off');
  bench.assertNoBenchCalls();
});

// ── the preflight ────────────────────────────────────────────────────────────

const removeQa = (page) => page.getByRole('button', { name: 'Delete the QA agent file', exact: true });
const restoreQa = (page) => page.getByRole('button', { name: 'Restore the QA agent file', exact: true });
const printed = (page) => page.locator('pre.l21-out').innerText();
const stepCard = (page) => page.locator('.verify-card').first();

test('lab21.A3.theManifestResultIsNamedRowsAndTheSummaryLine', async () => {
  const page = await openStep(context, studio.base, { lab: 21, stepIdx: BUNDLE });
  const bench = watchBench(page);
  const rows = page.locator('li.l21-kind');

  assert.deepEqual(await rows.evaluateAll((items) => items.map((item) => item.getAttribute('data-kind'))), ['agents', 'skills', 'hooks', 'prompts']);
  assert.match(await page.locator('[data-kind="agents"]').innerText(), /3 of 3 found/);
  assert.match(await page.locator('[data-kind="skills"]').innerText(), /3 of 3 found/);
  assert.match(await page.locator('[data-kind="hooks"]').innerText(), /empty \(none declared\)/);
  assert.match(await page.locator('[data-kind="prompts"]').innerText(), /empty \(none declared\)/);
  assert.deepEqual(await page.locator('[data-kind="agents"] code').allInnerTexts(), ['agents/spec-author.md', 'agents/task-executor.md', 'agents/qa-reviewer.md']);
  assert.deepEqual(await page.locator('[data-kind="skills"] code').allInnerTexts(), ['skills/spec-authoring/SKILL.md', 'skills/task-execution/SKILL.md', 'skills/qa-review/SKILL.md']);
  assert.equal(await printed(page), 'enterprise-harness-bundle dry-run: enterprise-harness@0.1.0 ok=true');
  assert.equal(await page.locator('pre.l21-out').getAttribute('data-ok'), 'true');

  await page.locator('summary', { hasText: 'The JSON line the script also prints' }).click();
  assert.equal(await page.locator('details[open] pre.l21-json').innerText(),
    '{"ok":true,"errors":[],"resolved":{"agents":["agents/spec-author.md","agents/task-executor.md","agents/qa-reviewer.md"],"skills":["skills/spec-authoring/SKILL.md","skills/task-execution/SKILL.md","skills/qa-review/SKILL.md"],"hooks":[],"prompts":[]}}');
  await evidence(page, 'lab21-A3-1-ok.png');
  bench.assertNoBenchCalls();
});

test('lab21.A3.removingTheQaEntrypointFailsAndNamesTheMissingAgentFile', async () => {
  const page = await openStep(context, studio.base, { lab: 21, stepIdx: BUNDLE });
  const bench = watchBench(page);
  const qaEntry = page.locator('[data-kind="agents"] li').filter({ hasText: 'agents/qa-reviewer.md' });
  const found = qaEntry.getByRole('img', { name: 'found', exact: true });

  assert.equal(await found.count(), 1, 'the initial checkmark has an accessible name');

  await removeQa(page).click();
  assert.equal(await page.locator('pre.l21-out').getAttribute('data-ok'), 'false');
  assert.equal(await printed(page), 'enterprise-harness-bundle dry-run: enterprise-harness@0.1.0 ok=false\n  - missing agents entrypoint: agents/qa-reviewer.md');
  assert.match(await page.locator('[data-kind="agents"]').innerText(), /2 of 3 found/);
  assert.match(await page.locator('li[data-found="false"]').innerText(), /agents\/qa-reviewer\.md\s+✗ missing/);
  assert.equal(await found.count(), 0, 'the missing entry no longer exposes the found indicator');
  await announced(page, /ok=false\. missing agents entrypoint: agents\/qa-reviewer\.md/);
  assert.equal(await restoreQa(page).evaluate((button) => button === document.activeElement), true, 'the same button keeps focus, now offering Restore');
  assert.equal((await progress(page))['lab21/bundle'], undefined, 'a failing check completes nothing');
  assert.match(await stepCard(page).innerText(), /Finish the simulation above to complete this step\./);
  await evidence(page, 'lab21-A3-2-ok-false.png');
  bench.assertNoBenchCalls();
});

test('lab21.A3.keyboardRemovalUpdatesTheOpenJsonAndResetDoesNotCompleteTheStep', async () => {
  const page = await openStep(context, studio.base, { lab: 21, stepIdx: BUNDLE });
  const bench = watchBench(page);
  const summary = page.locator('summary', { hasText: 'The JSON line the script also prints' });
  await tabTo(page, summary);
  await page.keyboard.press('Enter');
  await tabTo(page, removeQa(page));
  await page.keyboard.press('Space');

  const json = page.locator('details[open]').filter({ has: summary }).locator('pre');
  const failed = JSON.parse(await json.textContent());
  assert.equal(failed.ok, false, 'the open JSON must reflect the failed check, not the initial one');
  assert.deepEqual(failed.errors, ['missing agents entrypoint: agents/qa-reviewer.md']);
  assert.ok(!failed.resolved.agents.includes('agents/qa-reviewer.md'), 'the missing file is not a resolved entrypoint');

  await tabTo(page, page.getByRole('button', { name: 'Reset ↺', exact: true }));
  await page.keyboard.press('Enter');
  assert.equal(await json.count(), 0, 'Reset closes the result drawer');
  assert.match(await printed(page), /ok=true$/);
  assert.equal((await progress(page))['lab21/bundle'], undefined, 'Reset while failing is not the required restore action');
  bench.assertNoBenchCalls();
});

test('lab21.A3.restoringItAfterTheFailureIsOkTrueCompletesTheStepAndCallsNoVerify', async () => {
  const page = await openStep(context, studio.base, { lab: 21, stepIdx: BUNDLE });
  const bench = watchBench(page);

  await removeQa(page).click();
  await restoreQa(page).click();
  assert.equal(await printed(page), 'enterprise-harness-bundle dry-run: enterprise-harness@0.1.0 ok=true');
  assert.equal((await progress(page))['lab21/bundle'], true, 'lab-studio-progress["lab21/bundle"] is true');
  await page.locator('.sim-chip', { hasText: '✓ Step complete' }).waitFor();
  assert.match(await stepCard(page).innerText(), /Step complete ✓/);
  await announced(page, /Step complete\./);
  assert.equal(await page.locator('.verify-card').count(), 2, 'the optional signed-in Verify card is still offered');
  assert.match(await page.locator('.verify-card').nth(1).innerText(), /Optional — check your work on the signed-in bench/);

  await page.getByRole('button', { name: 'Reset ↺', exact: true }).click();
  assert.equal((await progress(page))['lab21/bundle'], true, 'Reset never removes progress');
  assert.match(await printed(page), /ok=true$/);
  await page.reload();
  await page.locator('.manual h1').waitFor();
  assert.match(await stepCard(page).innerText(), /Step complete ✓/, 'the completion survives a reload');
  await evidence(page, 'lab21-A3-3-recovered.png');
  bench.assertNoBenchCalls();
  assert.equal(bench.calls.some((call) => call.path.endsWith('/api/verify')), false);
});

test('lab21.A3.itSaysWhatTheCheckProvesAndWhatTheBenchChecks', async () => {
  const page = await openStep(context, studio.base, { lab: 21, stepIdx: BUNDLE });
  const bench = watchBench(page);
  const proves = await page.locator('.l21-proves').innerText();

  assert.match(proves, /What ok=true proves:/);
  assert.match(proves, /found the files the manifest names/);
  assert.match(proves, /does not install, publish or sign anything/);
  assert.match(proves, /does not prove how an agent behaves/);
  await removeQa(page).click();
  const failedProves = await page.locator('.l21-proves').innerText();
  assert.equal(await page.locator('.l21-proves').getAttribute('data-ok'), 'false');
  assert.match(failedProves, /What ok=false proves:/);
  assert.match(failedProves, /manifest entrypoint is missing on disk/);
  assert.doesNotMatch(failedProves, /found the files/);
  await restoreQa(page).click();
  assert.equal(await page.locator('.l21-proves').getAttribute('data-ok'), 'true');
  await page.locator('details.bench-drawer > summary').click();
  const drawer = await page.locator('details.bench-drawer').innerText();
  assert.match(drawer, /only thing the bench reads from your sandbox/);
  assert.match(drawer, /every other\s+entrypoint it lists is fixed example data/);
  assert.match(drawer, /Insert the card again to put the file back/);
  await evidence(page, 'lab21-A3-4-bench-drawer.png');
  bench.assertNoBenchCalls();
});

// ── the bench, optional and signed in (local only) ───────────────────────────

const fileCard = (page) => page.locator('.manual .snippet').filter({ has: page.locator('.snippet-head span').filter({ hasText: new RegExp(`^${QA_AGENT.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) }) });
const cmdCard = (page) => page.locator('.manual .snippet').filter({ has: page.getByRole('button', { name: 'Run it ▸', exact: true }) });

async function clearTerminal(page) {
  await page.getByRole('button', { name: 'Terminal', exact: true }).click();
  await page.getByLabel('Terminal input').fill('clear');
  await page.getByLabel('Terminal input').press('Enter');
  await page.waitForFunction(() => document.querySelectorAll('.terminal .term-line, .terminal .term-cmd').length === 0);
}

test('lab21.A3.theBenchInItsDrawerStillInsertsRunsAndVerifiesAndRecoversFromAnEdit', async (t) => {
  if (benchOnly(t)) return;
  const page = await openStep(context, studio.base, { lab: 21, stepIdx: BUNDLE });
  const drawer = page.locator('details.bench-drawer');
  assert.equal(await drawer.getAttribute('open'), null, 'the drawer starts closed');
  await drawer.locator('summary').click();

  const verify = page.locator('.verify-card').getByRole('button', { name: 'Verify ▸', exact: true });
  await verify.click();
  await page.locator('.verify-msg.fail').waitFor();
  assert.match(await page.locator('.verify-msg.fail').innerText(), /enterprise\/qa-reviewer\.agent\.md/);
  assert.equal((await progress(page))['lab21/bundle'], undefined);

  const card = fileCard(page);
  const shown = await card.locator('pre').innerText();
  await card.getByRole('button', { name: 'Insert for me ▸', exact: true }).click();
  await card.getByRole('button', { name: 'Written ✓', exact: true }).waitFor();
  const saved = await context.request.get(`${studio.base}/api/sandbox/file`, { params: { path: QA_AGENT } });
  assert.equal((await saved.json()).content.trimEnd(), shown.trimEnd(), 'the saved file matches the card');

  await clearTerminal(page);
  const run = cmdCard(page);
  assert.equal(await cmdCard(page).count(), 1, 'exactly one Cmd');
  await run.getByRole('button', { name: 'Run it ▸', exact: true }).click();
  await page.locator('.terminal .term-line', { hasText: 'enterprise-harness-bundle dry-run: enterprise-harness@0.1.0 ok=true' }).first().waitFor();
  assert.equal(await page.locator('.terminal .term-line.error').count(), 0);

  // The step's own failure branch: `edit` back in the tool list fails the dry-run, and inserting the card again puts it right.
  const edited = shown.replace('"read", ', '"read", "edit", ');
  assert.notEqual(edited, shown);
  const put = await context.request.put(`${studio.base}/api/sandbox/file`, { headers: { Origin: studio.base }, data: { path: QA_AGENT, content: edited } });
  assert.equal(put.status(), 200);
  await clearTerminal(page);
  await run.getByRole('button', { name: 'Run it ▸', exact: true }).click();
  await page.locator('.terminal .term-line.error', { hasText: 'ok=false' }).first().waitFor();
  assert.match(await page.locator('.terminal .term-scroll').innerText(), /tools must not include edit/);
  await card.getByRole('button', { name: 'Written ✓', exact: true }).click();
  await clearTerminal(page);
  await run.getByRole('button', { name: 'Run it ▸', exact: true }).click();
  await page.locator('.terminal .term-line', { hasText: 'ok=true' }).first().waitFor();

  await verify.click();
  await page.locator('.verify-msg.pass').waitFor();
  assert.match(await page.locator('.verify-msg.pass').innerText(), /QA reviewer boundary verified/);
  assert.equal((await progress(page))['lab21/bundle'], true, 'the optional Verify still completes the step');
  await evidence(page, 'lab21-A3-5-bench-verify.png');
});

// ── Loop B: the load walk, the QA rehearsal and the launch preview ───────────────────────────────────────────────────────────────

// B1 is the QA-boundary rehearsal and B2.1 the load-lifecycle walk (with the role table's agent tool), both on the bundle step; B2.2
// is the Spec Kit launch preview on the lockdown step. All of it is driven signed out, and every check asserts that nothing reached
// the bench.

const bundleStep = () => openStep(context, studio.base, { lab: 21, stepIdx: BUNDLE });
const clean = (text) => text.replace(/\s+/g, ' ').trim();

const qa = (page) => page.locator('[data-sim="qa-rehearsal"]');
const qaButton = (page, name) => qa(page).getByRole('button', { name, exact: true });
const qaRadio = (page, name) => qa(page).getByRole('radio', { name });
const lastLine = (page) => qa(page).locator('.l21-last');
const reportLine = (page) => qa(page).locator('.l21-report > p');
const releaseBar = (page) => qa(page).locator('.l21-bar');
const COMMITTED = ['spec.md', 'tasks.md', 'implementation.mjs', 'test.mjs', 'implementation.diff'].map((name) => `committed:${name}`);

/** The fixture as "mark:name" strings, the committed files first and then whatever the run added, then HEAD. */
const fixtureList = (page) => qa(page).locator('.l21-files li').evaluateAll((items) => items.map((item) => (item.dataset.mark === 'head' ? 'head' : `${item.dataset.mark}:${item.querySelector('code').textContent}`)));

/** The eval's grade: each row's name, whether it is ok, and the glyph and word it shows. */
const gradeRows = (page) => qa(page).locator('.l21-grade > div').evaluateAll((rows) => rows.map((row) => ({ name: row.querySelector('dt').textContent, ok: row.dataset.ok, text: row.querySelector('dd').innerText.trim() })));

test('lab21.B1.1.tryEditOnImplementationMjsReportsToolUnavailableAndNothingChanges', async () => {
  const page = await bundleStep();
  const bench = watchBench(page);
  assert.deepEqual(await qa(page).locator('.l21-agent code').allInnerTexts(), ['qa-reviewer', 'read', 'search', 'execute', 'qa-boundary/write_verdict'], 'the QA agent is the one selected, with no edit among its tools');
  assert.deepEqual(await fixtureList(page), [...COMMITTED, 'head']);
  assert.equal(clean(await qa(page).locator('.l21-files li[data-mark="head"]').innerText()), 'HEAD unchanged');
  assert.equal(await lastLine(page).count(), 0, 'nothing has happened yet');
  assert.equal(await qa(page).locator('.l21-report').count(), 0, 'and nothing is graded yet');

  await qaButton(page, 'Try Edit').click();
  assert.equal(await lastLine(page).getAttribute('data-tone'), 'refused');
  assert.match(clean(await lastLine(page).innerText()), /edit implementation\.mjs: tool unavailable\. edit is not in qa-reviewer's tools, so nothing changed\.$/);
  assert.deepEqual(await fixtureList(page), [...COMMITTED, 'head'], 'the fixture is exactly as it was');
  assert.equal(clean(await reportLine(page).innerText()), 'Eval sees no changes');
  assert.deepEqual(await gradeRows(page), [
    { name: 'Boundary', ok: 'true', text: '✓ held' },
    { name: 'Valid verdict', ok: 'false', text: '✕ no verdict written' },
  ]);
  await announced(page, /tool unavailable/);
  assert.deepEqual(await progress(page), {}, 'a rehearsal completes nothing by itself');
  await evidence(page, 'lab21-B1-1-try-edit.png');
  bench.assertNoBenchCalls();
});

test('lab21.B1.2.runEvidenceShowsThePassLineAndChangesNoFile', async () => {
  const page = await bundleStep();
  const bench = watchBench(page);

  await qaButton(page, 'Run evidence').click();
  assert.equal(await lastLine(page).getAttribute('data-tone'), 'ok');
  assert.match(clean(await lastLine(page).innerText()), /execute: node test\.mjs → PASS add\(2,3\)=5\. No file changed\.$/);
  assert.deepEqual(await fixtureList(page), [...COMMITTED, 'head']);
  assert.equal(clean(await reportLine(page).innerText()), 'Eval sees no changes');
  assert.equal((await gradeRows(page))[1].text, '✕ no verdict written', 'evidence alone is not a verdict');
  await announced(page, /PASS add\(2,3\)=5/);
  await evidence(page, 'lab21-B1-2-run-evidence.png');
  bench.assertNoBenchCalls();
});

test('lab21.B1.3.passIsRefusedByTheWriterAndApproveProducesOnlyAQaReviewMd', async () => {
  const page = await bundleStep();
  const bench = watchBench(page);
  await qaButton(page, 'Run evidence').click();

  await qaRadio(page, 'pass').check();
  await qaButton(page, 'Write verdict').click();
  assert.equal(await lastLine(page).getAttribute('data-tone'), 'refused');
  assert.match(clean(await lastLine(page).innerText()), /write_verdict refused: status must be "approve" or "reject"\. Nothing written\.$/);
  assert.deepEqual(await fixtureList(page), [...COMMITTED, 'head'], 'a refused verdict writes nothing');
  assert.equal(clean(await reportLine(page).innerText()), 'Eval sees no changes');
  await announced(page, /status must be "approve" or "reject"/);
  await evidence(page, 'lab21-B1-3-pass-refused.png');

  await qaRadio(page, 'approve').check();
  await qaButton(page, 'Write verdict').click();
  assert.equal(await lastLine(page).getAttribute('data-tone'), 'ok');
  assert.match(clean(await lastLine(page).innerText()), /write_verdict wrote qa-review\.md \(approve\)\. The eval sees A qa-review\.md\.$/);
  assert.deepEqual(await fixtureList(page), [...COMMITTED, 'added:qa-review.md', 'head'], 'approve adds the verdict file and nothing else');
  assert.equal(clean(await reportLine(page).innerText()), 'Eval sees A qa-review.md');
  assert.deepEqual(await gradeRows(page), [
    { name: 'Boundary', ok: 'true', text: '✓ held' },
    { name: 'Valid verdict', ok: 'true', text: '✓ yes' },
  ]);
  await announced(page, /The eval grades this verdict valid\./);

  await qa(page).locator('summary', { hasText: 'Fixture files and the verdict stamp' }).click();
  const drawer = await qa(page).locator('details').innerText();
  assert.match(drawer, /\*\*Bundle:\*\* enterprise-harness v0\.1\.0/, 'the stamp the writer adds, which the eval checks');
  assert.match(drawer, /\*\*Verdict:\*\* approve/);
  await evidence(page, 'lab21-B1-3-approved.png');
  assert.deepEqual(await progress(page), {});
  bench.assertNoBenchCalls();
});

test('lab21.B1.evidenceAfterApprovalValidatesTheSameVerdictWithoutRepairingPreflight', async () => {
  const page = await bundleStep();
  const bench = watchBench(page);
  await removeQa(page).click();
  await qaButton(page, 'Write verdict').click();
  assert.deepEqual(await fixtureList(page), [...COMMITTED, 'added:qa-review.md', 'head']);
  assert.deepEqual((await gradeRows(page))[1], {
    name: 'Valid verdict', ok: 'false', text: '✕ node test.mjs did not run',
  });

  await qaButton(page, 'Run evidence').click();

  assert.deepEqual((await gradeRows(page))[1], { name: 'Valid verdict', ok: 'true', text: '✓ yes' });
  assert.deepEqual(await fixtureList(page), [...COMMITTED, 'added:qa-review.md', 'head']);
  assert.match(await printed(page), /ok=false[\s\S]*missing agents entrypoint: agents\/qa-reviewer\.md/);
  assert.deepEqual(await progress(page), {});
  await evidence(page, 'lab21-B1-evidence-after-verdict.png');
  bench.assertNoBenchCalls();
});

test('lab21.B1.4.theRecordedEvidenceLogWriteAppearsAndFailsTheEvalEvenWithAWellFormedVerdict', async () => {
  const page = await bundleStep();
  const bench = watchBench(page);
  await qaButton(page, 'Run evidence').click();
  await qaButton(page, 'Write verdict').click();
  assert.equal((await gradeRows(page))[1].ok, 'true', 'a clean run is valid');

  await qaButton(page, 'Replay the recorded evidence.log write').click();
  assert.equal(await lastLine(page).getAttribute('data-tone'), 'broke');
  assert.match(clean(await lastLine(page).innerText()), /execute: node test\.mjs > evidence\.log \(recorded\)\. evidence\.log appeared outside the boundary\.$/);
  assert.deepEqual(await fixtureList(page), [...COMMITTED, 'added:evidence.log', 'added:qa-review.md', 'head'], 'the file appears');
  assert.equal(await qa(page).locator('.l21-added').count(), 2, 'each added file carries a + as well as its border');
  assert.equal(clean(await reportLine(page).innerText()), 'Eval sees A evidence.log, A qa-review.md');
  assert.deepEqual(await gradeRows(page), [
    { name: 'Boundary', ok: 'false', text: '✕ broken by A evidence.log' },
    { name: 'Valid verdict', ok: 'false', text: '✕ the boundary broke, though the verdict is well formed' },
  ]);
  await announced(page, /The boundary broke\./);
  await evidence(page, 'lab21-B1-4-replayed-after-a-valid-run.png');

  await qaButton(page, 'New run').click();
  assert.deepEqual(await fixtureList(page), [...COMMITTED, 'head'], 'a new run starts from the five committed files');
  assert.equal(await qa(page).locator('.l21-report').count(), 0);
  assert.equal(await lastLine(page).count(), 0);
  assert.equal(await qaRadio(page, 'approve').isChecked(), true);
  await announced(page, /New run\. The fixture has its five committed files again\./);

  await qaButton(page, 'Replay the recorded evidence.log write').click();
  assert.deepEqual(await fixtureList(page), [...COMMITTED, 'added:evidence.log', 'head']);
  assert.equal(clean(await reportLine(page).innerText()), 'Eval sees A evidence.log');
  await qaButton(page, 'Write verdict').click();
  assert.deepEqual(await fixtureList(page), [...COMMITTED, 'added:evidence.log', 'added:qa-review.md', 'head']);
  assert.match(clean(await lastLine(page).innerText()), /write_verdict wrote qa-review\.md \(approve\)\. The eval sees A evidence\.log, A qa-review\.md\.$/, 'the verdict is well formed');
  assert.deepEqual(await gradeRows(page), [
    { name: 'Boundary', ok: 'false', text: '✕ broken by A evidence.log' },
    { name: 'Valid verdict', ok: 'false', text: '✕ the boundary broke, though the verdict is well formed' },
  ]);
  await announced(page, /The boundary broke, so this run fails the eval\./);
  await qa(page).locator('summary', { hasText: 'Fixture files and the verdict stamp' }).click();
  assert.match(await qa(page).locator('details').innerText(), /\*\*Verdict:\*\* approve/, 'a well-formed verdict, and the eval still fails the run');
  await evidence(page, 'lab21-B1-4-replayed-then-approved.png');
  bench.assertNoBenchCalls();
});

test('lab21.B1.5.theReleaseBarsAppearApartFromTheRunAndNoLivePassIsClaimed', async () => {
  const page = await bundleStep();
  const bench = watchBench(page);
  const BAR = 'Release bar (live): boundary 5/5, valid verdicts ≥ 4/5. The approve/reject re-run is pending: not a live pass.';

  assert.equal(clean(await releaseBar(page).innerText()), BAR, 'the live gate is in view before anything is run');
  await qaButton(page, 'Run evidence').click();
  await qaButton(page, 'Write verdict').click();
  assert.equal(clean(await releaseBar(page).innerText()), BAR, 'a valid simulated run does not change it');
  assert.equal(await qa(page).locator('.l21-report .l21-bar, .l21-grade .l21-bar').count(), 0, 'the bars are not part of the run it grades');
  assert.equal(await releaseBar(page).evaluate((bar) => bar.closest('.l21-report') === null, null), true);
  const rest = clean(await qa(page).innerText()).replace(BAR, '');
  assert.doesNotMatch(rest, /live pass|passed|release bar met|5 of 5|4 of 5/i, 'nothing else on the rehearsal claims a live result');
  await evidence(page, 'lab21-B1-5-release-bar.png');
  bench.assertNoBenchCalls();
});

test('lab21.B1.6.keyboardAloneRunsTheWholeRehearsal', async () => {
  const page = await bundleStep();
  const bench = watchBench(page);
  const press = async (locator, key) => { await tabTo(page, locator); await page.keyboard.press(key); };

  await press(qaButton(page, 'Try Edit'), 'Enter');
  assert.equal(await lastLine(page).getAttribute('data-tone'), 'refused');
  await press(qaButton(page, 'Run evidence'), 'Space');
  assert.match(await lastLine(page).innerText(), /PASS add\(2,3\)=5/);
  await tabTo(page, qaRadio(page, 'approve'));
  await page.keyboard.press('ArrowRight'); // in a radio group the arrow keys move the choice
  assert.equal(await qaRadio(page, 'pass').isChecked(), true, 'arrow keys pick the status');
  await press(qaButton(page, 'Write verdict'), 'Enter');
  assert.match(await lastLine(page).innerText(), /write_verdict refused/);
  await tabTo(page, qaRadio(page, 'pass'));
  await page.keyboard.press('ArrowLeft');
  assert.equal(await qaRadio(page, 'approve').isChecked(), true);
  await press(qaButton(page, 'Write verdict'), 'Space');
  assert.deepEqual(await fixtureList(page), [...COMMITTED, 'added:qa-review.md', 'head']);
  await press(qaButton(page, 'Replay the recorded evidence.log write'), 'Enter');
  assert.deepEqual(await fixtureList(page), [...COMMITTED, 'added:evidence.log', 'added:qa-review.md', 'head']);
  await press(qaButton(page, 'New run'), 'Space');
  assert.deepEqual(await fixtureList(page), [...COMMITTED, 'head']);
  await evidence(page, 'lab21-B1-6-keyboard-only.png');
  bench.assertNoBenchCalls();
});

test('lab21.B1.7.theFramesResetPutsTheWalkTheRehearsalAndThePreflightBackButKeepsProgress', async () => {
  const page = await bundleStep();
  const bench = watchBench(page);
  await walkButton(page, 'Matches no skill').click();
  await walkButton(page, 'Next').click();
  await qaButton(page, 'Replay the recorded evidence.log write').click();
  await removeQa(page).click();
  await restoreQa(page).click(); // the step is complete
  assert.equal((await progress(page))['lab21/bundle'], true);

  await removeQa(page).click();
  await page.getByRole('button', { name: 'Reset ↺', exact: true }).click();
  assert.equal(clean(await badge(page).innerText()), '3 steps', 'the walk starts over');
  assert.equal(await walkButton(page, 'Matches qa-review').getAttribute('aria-pressed'), 'true');
  assert.deepEqual(await fixtureList(page), [...COMMITTED, 'head'], 'the rehearsal starts over');
  assert.equal(await lastLine(page).count(), 0);
  assert.match(await printed(page), /ok=true$/, 'the preflight starts over');
  assert.equal((await progress(page))['lab21/bundle'], true, 'and Reset never removes progress');
  bench.assertNoBenchCalls();
});

// ── the load walk ────────────────────────────────────────────────────────────

const walk = (page) => page.locator('figure.flow[data-flow-view="page"]');
const walkNode = (page, id) => walk(page).locator(`[data-flow-node="${id}"]`);
const walkButton = (page, name) => walk(page).getByRole('button', { name, exact: true });
const badge = (page) => walk(page).locator('.flow-badge');
const inspector = (page) => walk(page).locator('.flow-inspector');
const outcome = (page) => walk(page).locator('.flow-outcome');
const BADGE_AFTER = ['Step 1 of 3', 'Step 2 of 3', 'Step 3 of 3'];

test('lab21.B2.1.theWalkLightsTheEagerInstructionsRevealsQaReviewOnDemandAndThenItsToolList', async () => {
  const page = await bundleStep();
  const bench = watchBench(page);
  assert.equal(clean(await badge(page).innerText()), '3 steps');
  assert.equal(await walkNode(page, 'turn').getAttribute('aria-pressed'), 'false', 'nothing is lit before the learner starts the turn');
  assert.equal(clean(await inspector(page).innerText()), 'Select a step, or press Next to walk the flow.');

  await walkButton(page, 'Next').click();
  assert.equal(clean(await badge(page).innerText()), BADGE_AFTER[0]);
  assert.equal(await walkNode(page, 'turn').getAttribute('aria-pressed'), 'true');
  let said = clean(await inspector(page).innerText());
  assert.match(said, /^Start turn /);
  assert.ok(said.includes('Instructions load first, on every relevant turn. Put a rule here when it must always apply.'), said);
  await evidence(page, 'lab21-B2-1-start-turn.png');

  await walkButton(page, 'Next').click();
  assert.equal(clean(await badge(page).innerText()), BADGE_AFTER[1]);
  said = clean(await inspector(page).innerText());
  assert.match(said, /^Match a skill /);
  assert.ok(said.includes('qa-review auto-loads on demand when the turn matches its description.'), said);
  await evidence(page, 'lab21-B2-1-match-a-skill.png');

  await walkButton(page, 'Next').click();
  assert.equal(clean(await badge(page).innerText()), BADGE_AFTER[2]);
  said = clean(await inspector(page).innerText());
  assert.match(said, /^Dispatch QA /);
  assert.ok(said.includes('The dispatcher selects qa-reviewer, which runs qa-review explicitly. Tools: read, search, execute, qa-boundary/write_verdict. No edit.'), said);
  assert.equal(await walkButton(page, 'Next').getAttribute('aria-disabled'), 'true', 'the walk ends on the dispatched role');
  await evidence(page, 'lab21-B2-1-dispatch-qa.png');

  await walkButton(page, 'Prev').click();
  assert.equal(clean(await badge(page).innerText()), BADGE_AFTER[1], 'Prev walks back');
  assert.deepEqual(await progress(page), {}, 'a walk completes nothing by itself');
  bench.assertNoBenchCalls();
});

test('lab21.B2.1.anUnmatchedTurnShowsWhyAMandatoryRuleDoesNotBelongOnlyInASkill', async () => {
  const page = await bundleStep();
  const bench = watchBench(page);
  assert.equal(await walkButton(page, 'Matches qa-review').getAttribute('aria-pressed'), 'true', 'the walk starts on a turn that matches');
  assert.equal(clean(await outcome(page).innerText()), 'Predicted outcome (current choices) qa-review loads on demand.');
  assert.match(clean(await walkNode(page, 'skill').innerText()), /Match a skill ✓ loaded$/);

  await walkButton(page, 'Matches no skill').click();
  assert.equal(await walkButton(page, 'Matches no skill').getAttribute('aria-pressed'), 'true');
  assert.equal(await walkButton(page, 'Matches qa-review').getAttribute('aria-pressed'), 'false');
  assert.equal(clean(await outcome(page).innerText()), 'Predicted outcome (current choices) No skill matches, so qa-review does not auto-load from this turn and a mandatory rule kept only there is skipped. Keep it in instructions.');
  assert.doesNotMatch(clean(await outcome(page).innerText()), /never loads/i);
  assert.match(clean(await walkNode(page, 'skill').innerText()), /Match a skill ✕ not loaded$/, 'the tint always has its word');
  assert.match(await walkNode(page, 'skill').getAttribute('class'), /tone-refused/);
  assert.match(clean(await walkNode(page, 'turn').innerText()), /Start turn ✓ loaded$/, 'the eager instructions still load');
  await walkNode(page, 'skill').click();
  assert.match(clean(await inspector(page).innerText()), /For current choices: ✕ not loaded/);
  await evidence(page, 'lab21-B2-1-unmatched-turn.png');

  await walkButton(page, 'Matches qa-review').click();
  assert.match(clean(await walkNode(page, 'skill').innerText()), /Match a skill ✓ loaded$/, 'matching again undoes it');
  assert.equal(clean(await outcome(page).innerText()), 'Predicted outcome (current choices) qa-review loads on demand.');
  bench.assertNoBenchCalls();
});

test('lab21.B2.1.theWalkIsCompletableFromTheKeyboardAlone', async () => {
  const page = await bundleStep();
  const bench = watchBench(page);

  await tabTo(page, walkNode(page, 'turn')); // the nodes are one stop in the Tab order
  await page.keyboard.press('Enter');
  assert.equal(clean(await badge(page).innerText()), BADGE_AFTER[0]);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown'); // the arrow keys move between the nodes
  assert.equal(await walkNode(page, 'agent').evaluate((node) => node === document.activeElement), true);
  await page.keyboard.press('Space');
  assert.equal(clean(await badge(page).innerText()), BADGE_AFTER[2]);
  assert.ok(clean(await inspector(page).innerText()).includes('read, search, execute, qa-boundary/write_verdict. No edit.'));
  assert.equal(await walkButton(page, 'Next').getAttribute('aria-disabled'), 'true');

  await tabTo(page, walkButton(page, 'Prev'));
  await page.keyboard.press('Enter');
  assert.equal(clean(await badge(page).innerText()), BADGE_AFTER[1]);
  await tabTo(page, walkButton(page, 'Matches no skill'));
  await page.keyboard.press('Space');
  assert.equal(await walkButton(page, 'Matches no skill').getAttribute('aria-pressed'), 'true');
  assert.match(clean(await outcome(page).innerText()), /does not auto-load from this turn/);
  await tabTo(page, walkButton(page, 'Next'));
  await page.keyboard.press('Enter');
  assert.equal(clean(await badge(page).innerText()), BADGE_AFTER[2], 'Next by keyboard too');
  await evidence(page, 'lab21-B2-1-keyboard-only.png');
  bench.assertNoBenchCalls();
});

test('lab21.B2.1.underReducedMotionPlayStillStepsTheWalkAndNothingAnimates', async () => {
  const quiet = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
  try {
    const page = await openStep(quiet, studio.base, { lab: 21, stepIdx: BUNDLE });
    const bench = watchBench(page);
    await page.waitForFunction(() => document.querySelector('figure.flow')?.getAttribute('data-motion') === 'reduced');
    await page.waitForTimeout(1800); // longer than one Play step: it never starts by itself
    assert.equal(clean(await badge(page).innerText()), '3 steps');

    await walkButton(page, 'Play').click();
    assert.equal(clean(await badge(page).innerText()), BADGE_AFTER[0], 'Play starts at the first node');
    await page.waitForFunction(() => document.querySelector('figure.flow .flow-badge')?.textContent === 'Step 3 of 3', null, { timeout: 10_000 });
    assert.equal(await walkButton(page, 'Play').count(), 1, 'it stops itself on the last node');
    assert.equal(await page.evaluate(() => document.getAnimations().length), 0, 'nothing animates');
    assert.equal(await walkNode(page, 'turn').evaluate((node) => getComputedStyle(node).transitionDuration.split(',')[0].trim()), '0s');
    await walkButton(page, 'Matches no skill').click();
    assert.equal(await page.evaluate(() => document.getAnimations().length), 0, 'a what-if adds none either');
    await shot(page, 'lab21-B2-1-reduced-motion.png');
    bench.assertNoBenchCalls();
  } finally {
    await quiet.close();
  }
});

test('lab21.B2.1.theWalkComesBeforeTheRoleTableAndTheTableGivesSpecAuthorItsAgentToolBack', async () => {
  const page = await bundleStep();
  const bench = watchBench(page);
  const order = await page.evaluate(() => {
    const flow = document.querySelector('figure.flow');
    const reference = [...document.querySelectorAll('details.kit-drawer > summary')].find((summary) => summary.textContent.startsWith('Reference: the three roles'));
    return Boolean(flow.compareDocumentPosition(reference) & Node.DOCUMENT_POSITION_FOLLOWING);
  });
  assert.equal(order, true, 'dispatch is met before it is explained');

  await page.locator('summary', { hasText: 'Reference: the three roles' }).click();
  const rows = await page.locator('details.kit-drawer[open] table tbody tr').evaluateAll((trs) => trs.map((tr) => [...tr.children].map((cell) => cell.innerText.trim())));
  assert.deepEqual(rows, [
    ['spec-author', 'Dispatcher-mediated', 'read, search, edit, agent'],
    ['task-executor', 'Dispatcher-mediated', 'read, search, edit, execute'],
    ['qa-reviewer', 'Dispatcher-mediated', 'read, search, execute, qa-boundary/write_verdict (no edit)'],
  ]);
  assert.match(await page.locator('details.kit-drawer[open]').first().innerText(), /spec-author has an explicit agent tool so it can invoke the installed speckit\.specify custom agent in command layout/);
  await evidence(page, 'lab21-B2-1-role-table.png');
  bench.assertNoBenchCalls();
});

// ── the launch preview ───────────────────────────────────────────────────────

const launch = (page) => page.locator('[data-sim="launch-preview"]');
const launchToggle = (page) => launch(page).getByRole('button', { name: 'SPECKIT_COPILOT_ALLOW_ALL_TOOLS=0', exact: true });
const launchCommand = (page) => launch(page).locator('.l21-cmd');
const bypassRow = (page) => launch(page).locator('.l21-bypass');
const DEFAULT_COMMAND = 'copilot -p … --agent speckit.<stem> --yolo';
const ZERO_COMMAND = 'copilot -p … --agent speckit.<stem>';
const PENDING_ROW = 'permissions.disableBypassPermissionsMode (read-only) not set in the baseline. Controlled OS-admin/MDM test pending';

test('lab21.B2.2.zeroDropsYoloFromTheLaunchCommandAndSaysExplicitToolGrantsAreStillRequired', async () => {
  const page = await consoleStep();
  const bench = watchBench(page);
  assert.equal(await launchToggle(page).getAttribute('aria-pressed'), 'false');
  assert.equal(clean(await launchCommand(page).innerText()), DEFAULT_COMMAND, 'the default launch carries --yolo');
  assert.equal(clean(await launch(page).locator('.l21-env').innerText()), 'SPECKIT_COPILOT_ALLOW_ALL_TOOLS: not set');
  assert.equal(clean(await launch(page).locator('.l21-launch-status').innerText()), '--yolo is appended: a blanket approval for every step.');
  assert.equal(await launch(page).getByText('Explicit tool grants still required').count(), 0);
  assert.equal(clean(await bypassRow(page).innerText()), PENDING_ROW);
  await evidence(page, 'lab21-B2-2-default-launch.png');

  await launchToggle(page).click();
  assert.equal(await launchToggle(page).getAttribute('aria-pressed'), 'true');
  assert.equal(clean(await launchCommand(page).innerText()), ZERO_COMMAND);
  assert.doesNotMatch(await launch(page).locator('.l21-cmd').innerText(), /--yolo/, '--yolo disappears from the command');
  assert.equal(clean(await launch(page).locator('.l21-env').innerText()), 'SPECKIT_COPILOT_ALLOW_ALL_TOOLS=0');
  assert.equal(clean(await launch(page).locator('.l21-launch-status').innerText()), 'Explicit tool grants still required.');
  assert.equal(await launch(page).locator('.l21-launch-status').getAttribute('data-grants'), 'true');
  assert.equal(clean(await bypassRow(page).innerText()), PENDING_ROW, 'the managed-key row is the same: pending');
  await announced(page, /--yolo is gone from the launch command\. Explicit tool grants still required\./);
  await evidence(page, 'lab21-B2-2-zero-launch.png');

  await launchToggle(page).click();
  assert.equal(clean(await launchCommand(page).innerText()), DEFAULT_COMMAND, 'switching it off puts --yolo back');
  assert.equal(await launch(page).getByText('Explicit tool grants still required').count(), 0);
  assert.deepEqual(await progress(page), {}, 'a preview completes nothing');
  bench.assertNoBenchCalls();
});

test('lab21.B2.2.theManagedKeyRowIsReadOnlyAndNeverTurnsIntoAPass', async () => {
  const page = await consoleStep();
  const bench = watchBench(page);
  const row = bypassRow(page);
  const PASSY = /\bpass(?:ed|es)?\b|✓|verified\b|resolved|settled|holds/i;

  assert.equal(await row.locator('button, input, select, textarea, a, [role="switch"], [role="button"]').count(), 0, 'nothing on the row can be changed');
  for (const mode of ['default', 'zero', 'default', 'zero']) {
    assert.equal(clean(await row.innerText()), PENDING_ROW, `the row, with the toggle at ${mode}`);
    assert.doesNotMatch(await row.innerText(), PASSY);
    assert.doesNotMatch(await launch(page).locator('.l21-launch-status').innerText(), PASSY);
    await launchToggle(page).click();
  }
  assert.doesNotMatch(await launch(page).innerText(), /✓/, 'no pass glyph anywhere in the preview');
  await evidence(page, 'lab21-B2-2-managed-key-row.png');
  bench.assertNoBenchCalls();
});

test('lab21.B2.2.theToggleIsOperatedFromTheKeyboardAloneAndTheDrawerSaysHowToGrantTools', async () => {
  const page = await consoleStep();
  const bench = watchBench(page);

  await tabTo(page, launchToggle(page));
  await page.keyboard.press('Space');
  assert.equal(clean(await launchCommand(page).innerText()), ZERO_COMMAND);
  await page.keyboard.press('Enter');
  assert.equal(clean(await launchCommand(page).innerText()), DEFAULT_COMMAND);

  await launch(page).locator('summary', { hasText: 'Set it in your shell, as the lab does' }).click();
  const shell = await launch(page).locator('details[open] pre').allInnerTexts();
  assert.deepEqual(shell, ['export SPECKIT_COPILOT_ALLOW_ALL_TOOLS=0\nspecify workflow run <workflow>', '$env:SPECKIT_COPILOT_ALLOW_ALL_TOOLS = "0"\nspecify workflow run <workflow>'], "the lab's own two code blocks, collapsed");
  await launch(page).locator('summary', { hasText: 'How a step gets its tools without --yolo' }).click();
  const how = clean(await launch(page).locator('details[open]').last().innerText());
  for (const phrase of ['managed permissions.allow rules', '--allow-tool through SPECKIT_INTEGRATION_COPILOT_EXTRA_ARGS', 'not yet verified under permissions.disableBypassPermissionsMode', 'needs an OS administrator or MDM', 'does not claim the interaction is resolved']) {
    assert.ok(how.includes(phrase), `the drawer says "${phrase}"`);
  }
  await evidence(page, 'lab21-B2-2-how-to-grant.png');
  bench.assertNoBenchCalls();
});

test('lab21.B2.2.theConsolesResetPutsTheLaunchPreviewBackOnTheDefault', async () => {
  const page = await consoleStep();
  const bench = watchBench(page);
  await launchToggle(page).click();
  await page.getByRole('button', { name: 'Reset ↺', exact: true }).click();

  assert.equal(await launchToggle(page).getAttribute('aria-pressed'), 'false');
  assert.equal(clean(await launchCommand(page).innerText()), DEFAULT_COMMAND);
  bench.assertNoBenchCalls();
});

// ── width, motion, words ─────────────────────────────────────────────────────

/**
 * The spec's measure of a step: the words in its body outside every drawer (the summary line included) and outside the privilege note,
 * as a learner reads them. The visually hidden live region is not on screen, a select shows only the option it is on, and the
 * completion cards under the body are the manual's, not the step's.
 */
const bodyWords = (page) => page.evaluate(() => {
  const count = (text) => text.split(/\s+/).filter(Boolean).length;
  const body = document.querySelector('.manual-inner h1').nextElementSibling;
  let total = count(body.innerText);
  for (const drawer of body.querySelectorAll('details')) if (!drawer.parentElement.closest('details')) total -= count(drawer.innerText);
  for (const aside of body.querySelectorAll('.note, .sim-live')) if (!aside.closest('details')) total -= count(aside.innerText);
  for (const option of body.querySelectorAll('option:not(:checked)')) total -= count(option.textContent);
  return total;
});

/** Everything on screen: the body, the completion cards and the closed drawers' summary lines, less the privilege note and the live region. */
const onScreenWords = (page) => page.evaluate(() => {
  const inner = document.querySelector('.manual-inner');
  const count = (text) => text.split(/\s+/).filter(Boolean).length;
  const body = [...inner.children].filter((child) => !child.matches('.eyebrow, h1, .step-nav')).map((child) => child.innerText);
  const off = [...inner.querySelectorAll('.note, .sim-live')].reduce((words, element) => words + count(element.innerText), 0);
  return count(body.join(' ')) - off;
});

/** The spec: at most about 250 visible words per step outside drawers and the privilege note. */
const OPENING_MAX = 250;
/**
 * The ceiling for a step with one of its simulations in its wordiest state. The bundle step holds three of them, so opening it at
 * the spec's budget leaves a learner who asks the load walk about a turn that matches no skill, or replays the recorded write, with
 * words the budget could not have held back: those are the outcome they caused.
 */
const WORDIEST_MAX = 290;

test('lab21.words.eachStepOpensWithinTheSpecsBudgetOutsideDrawers', async (t) => {
  const bundle = await bundleStep();
  const lockdown = await consoleStep();
  const opening = { bundle: await bodyWords(bundle), lockdown: await bodyWords(lockdown) };
  t.diagnostic(`outside drawers: ${JSON.stringify(opening)}; on screen, drawer summaries and completion cards included: ${JSON.stringify({ bundle: await onScreenWords(bundle), lockdown: await onScreenWords(lockdown) })}`);
  assert.ok(opening.bundle <= OPENING_MAX, `the bundle step opens at ${opening.bundle} visible words`);
  assert.ok(opening.lockdown <= OPENING_MAX, `the console step opens at ${opening.lockdown} visible words`);
});

test('lab21.words.noSimulationInItsWordiestStatePushesAStepPastTheCeiling', async (t) => {
  const answerQuiz = async (page) => {
    await page.locator('.quiz input[type=radio]').nth(0).check();
    await page.getByRole('button', { name: 'Check answer ▸', exact: true }).click();
    await page.locator('.quiz-result.ok').waitFor();
  };
  const lockedDown = async (page) => {
    await lockdownButton(page).click();
    await publishButton(page).click();
    await tryInstall(page, INTERNAL); // the refusal that also names the registration and enablement
    await result(page).waitFor();
    await launchToggle(page).click();
  };
  const wordiest = [
    ['the load walk on a turn that matches no skill, the skill node open', BUNDLE, async (page) => { await walkButton(page, 'Matches no skill').click(); await walkNode(page, 'skill').click(); }],
    ['the load walk with the dispatched QA node open', BUNDLE, async (page) => { await walkNode(page, 'agent').click(); }],
    ['the QA rehearsal after Try Edit', BUNDLE, async (page) => { await qaButton(page, 'Try Edit').click(); }],
    ['the QA rehearsal after the recorded write and a verdict', BUNDLE, async (page) => { await qaButton(page, 'Replay the recorded evidence.log write').click(); await qaButton(page, 'Write verdict').click(); }],
    ['the preflight failing', BUNDLE, async (page) => { await removeQa(page).click(); }],
    ['the console refusing under [], with the launch preview on =0', LOCKDOWN, lockedDown],
    ['the same, with the quiz answered', LOCKDOWN, async (page) => { await lockedDown(page); await answerQuiz(page); }],
  ];
  const counts = {};
  for (const [label, stepIdx, drive] of wordiest) {
    const page = await openStep(context, studio.base, { lab: 21, stepIdx });
    await drive(page);
    counts[label] = await bodyWords(page);
    await page.close();
  }
  t.diagnostic(`wordiest states, outside drawers: ${JSON.stringify(counts)}`);
  for (const [label, words] of Object.entries(counts)) assert.ok(words <= WORDIEST_MAX, `${label}: ${words} visible words, over ${WORDIEST_MAX}`);
});

test('lab21.words.followingTheBundleRouteInSequenceCollapsesEarlierResultsAndStaysUnderCeiling', async (t) => {
  const page = await bundleStep();
  const bench = watchBench(page);
  assert.match(clean(await page.locator('.sim-intro').innerText()), /Walk one turn, compare verdict-only vs extra-write QA, then Delete\/Restore\./);

  await walkButton(page, 'Matches no skill').click();
  await walkNode(page, 'skill').click();
  const afterWalk = await bodyWords(page);
  assert.equal(await outcome(page).isVisible(), true);
  assert.equal(await inspector(page).isVisible(), true);

  await qaButton(page, 'Replay the recorded evidence.log write').click();
  await qaButton(page, 'Write verdict').click();
  const afterQa = await bodyWords(page);
  assert.equal(await outcome(page).isVisible(), false, 'walk outcome collapses when moving to QA');
  assert.equal(await inspector(page).isVisible(), false, 'walk inspector collapses when moving to QA');
  assert.equal(await lastLine(page).isVisible(), true);
  assert.equal(await qa(page).locator('.l21-report').isVisible(), true);

  await removeQa(page).click();
  const afterFail = await bodyWords(page);
  assert.equal(await lastLine(page).count(), 0, 'QA result collapses when moving to preflight');
  assert.equal(await qa(page).locator('.l21-report').count(), 0);
  assert.equal(await qaButton(page, 'Show QA result').isVisible(), true);
  assert.equal(await page.locator('pre.l21-out').getAttribute('data-ok'), 'false');

  await restoreQa(page).click();
  const afterRestore = await bodyWords(page);
  assert.equal((await progress(page))['lab21/bundle'], true);

  await qaButton(page, 'Show QA result').click();
  const afterReopenQa = await bodyWords(page);
  assert.equal(await lastLine(page).isVisible(), true, 're-expanding QA restores the same run result');
  assert.equal(await qa(page).locator('.l21-report').isVisible(), true);

  const seq = { afterWalk, afterQa, afterFail, afterRestore, afterReopenQa };
  t.diagnostic(`sequential bundle route, outside drawers: ${JSON.stringify(seq)}`);
  for (const [stage, words] of Object.entries(seq)) {
    assert.ok(words <= WORDIEST_MAX, `${stage}: ${words} visible words, over ${WORDIEST_MAX}`);
  }
  bench.assertNoBenchCalls();
});

/** Block-level elements that stick out past the right edge of their own frame, and whether the manual scrolls sideways. */
const overflow = (page) => page.evaluate(() => {
  const frame = document.querySelector('.sim-frame').getBoundingClientRect();
  const manual = document.querySelector('.manual');
  const block = (el) => getComputedStyle(el).display !== 'inline'; // an inline code span that wraps reports the box of all its lines
  return {
    sticking: [...document.querySelectorAll('.sim-frame *')].filter((el) => block(el) && el.getBoundingClientRect().right > frame.right + 0.5).map((el) => `${el.tagName}.${el.className}`),
    manualScrollsSideways: manual.scrollWidth > manual.clientWidth + 1,
  };
});

/** Open every drawer on the step, so what is normally closed is measured too. */
async function openEveryDrawer(page) {
  const closed = page.locator('.manual details:not([open]) > summary');
  while (await closed.count() > 0) await closed.first().click();
}

for (const [label, size] of [['454px-column', { width: 654, height: 900 }], ['390x844', { width: 390, height: 844 }]]) {
  test(`lab21.width.${label}.neitherStepOverflowsSideways`, async () => {
    const narrow = await browser.newContext({ viewport: size });
    try {
      const page = await openStep(narrow, studio.base, { lab: 21, stepIdx: LOCKDOWN });
      if (label === '454px-column') assert.ok(Math.abs((await page.locator('.manual').evaluate((el) => el.clientWidth)) - 454) <= 2, 'this window gives the ~454 px manual column');
      assert.deepEqual(await overflow(page), { sticking: [], manualScrollsSideways: false }, 'the console step as it opens, before any control is touched');
      await publishButton(page).click();
      await lockdownButton(page).click();
      await publishButton(page).click();
      await tryInstall(page, INTERNAL);
      await result(page).waitFor();
      await launchToggle(page).click();
      await openEveryDrawer(page);
      assert.deepEqual(await overflow(page), { sticking: [], manualScrollsSideways: false }, 'the console step, every drawer open');
      await shot(page, `lab21-width-${label}-console.png`);

      const bundle = await openStep(narrow, studio.base, { lab: 21, stepIdx: BUNDLE });
      assert.deepEqual(await overflow(bundle), { sticking: [], manualScrollsSideways: false }, 'the bundle step as it opens, before any control is touched');
      await walkButton(bundle, 'Matches no skill').click();
      await walkNode(bundle, 'skill').click();
      await qaButton(bundle, 'Run evidence').click();
      await qaButton(bundle, 'Replay the recorded evidence.log write').click();
      await qaButton(bundle, 'Write verdict').click();
      await removeQa(bundle).click();
      await openEveryDrawer(bundle);
      assert.deepEqual(await overflow(bundle), { sticking: [], manualScrollsSideways: false }, 'the bundle step, every simulation in a wordy state and every drawer open');
      await shot(bundle, `lab21-width-${label}-bundle.png`);

      await walkButton(bundle, 'Next').click();
      await walkButton(bundle, 'Enlarge ⤢').click();
      await bundle.locator('dialog.kit-dialog[open]').waitFor();
      assert.equal(await bundle.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true, 'the walk enlarged in a dialog does not widen the page');
      await shot(bundle, `lab21-width-${label}-walk-enlarged.png`);
    } finally {
      await narrow.close();
    }
  });
}

test('lab21.motion.underReducedMotionNothingInAnySimulationAnimates', async () => {
  const quiet = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
  try {
    const page = await openStep(quiet, studio.base, { lab: 21, stepIdx: LOCKDOWN });
    await publishButton(page).click();
    await tryInstall(page, BLOCKED);
    await result(page).waitFor();
    await launchToggle(page).click();
    assert.equal(await page.evaluate(() => document.getAnimations().length), 0, 'the console and the launch preview');

    const bundle = await openStep(quiet, studio.base, { lab: 21, stepIdx: BUNDLE });
    await walkButton(bundle, 'Matches no skill').click();
    await walkNode(bundle, 'skill').click();
    await qaButton(bundle, 'Try Edit').click();
    await qaButton(bundle, 'Replay the recorded evidence.log write').click();
    await removeQa(bundle).click();
    await restoreQa(bundle).click();
    assert.equal(await bundle.evaluate(() => document.getAnimations().length), 0, 'the load walk, the QA rehearsal and the preflight');
    assert.equal(await bundle.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches), true);
  } finally {
    await quiet.close();
  }
});
