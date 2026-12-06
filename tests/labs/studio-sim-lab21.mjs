// Lab 21 (Release A, Loop A) acceptance tests, signed out: the managed-settings console and its refused install, the lab's
// figure with Enlarge, and the bundle preflight that fails and recovers.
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

test('lab21.A2.theFigureEnlargesReadableAtDesktopSizeEscClosesItAndTheTextDescriptionIsThere', async () => {
  const page = await openStep(context, studio.base, { lab: 21, stepIdx: BUNDLE });
  const bench = watchBench(page);
  const figure = page.locator('figure.kit-figure');
  assert.equal(await figure.count(), 1);
  assert.equal(await page.locator('.manual .note').first().evaluate((note) => note.nextElementSibling === document.querySelector('figure.kit-figure')), true,
    'the figure comes directly after the privilege note');
  const caption = await figure.locator('figcaption').innerText();
  for (const zone of ['source org and policy files', 'marketplace and telemetry gate', 'local dry-run and QA boundary']) {
    assert.ok(caption.includes(zone), `the caption names "${zone}"`);
  }
  await figure.locator('img').scrollIntoViewIfNeeded();
  await page.waitForFunction(() => { const image = document.querySelector('figure.kit-figure img'); return image && image.complete && image.naturalWidth > 0; });

  const enlarge = page.getByRole('button', { name: 'Enlarge ⤢', exact: true });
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
  assert.match(await page.locator('.kit-figure-desc p').innerText(), /^Animated three-stage execution diagram captured from ms-mfg-community\/\.github-private/);
  await evidence(page, 'lab21-A2-text-description.png');
  bench.assertNoBenchCalls();
});

// ── the figure's motion ──────────────────────────────────────────────────────

/*
 * The kit Figure opens on the still copy (`-still.svg` on the production build) and swaps in the animated SVG only while the
 * learner has pressed Play animation. document.getAnimations() cannot see inside an <img>, so we check both the image's src
 * and pixel captures half a second apart.
 */
const figureImage = (page) => page.locator('figure.kit-figure > img');
const playAnimation = (page) => page.getByRole('button', { name: 'Play animation', exact: true });
const pauseAnimation = (page) => page.getByRole('button', { name: 'Pause animation', exact: true });
const motionButtons = (page) => page.locator('figure.kit-figure .kit-figure-motion');
const dialogImage = (page) => page.locator('dialog.kit-dialog[open] .kit-viewport img');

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

/** Two captures half a second apart differ at least once within `tries` attempts: the picture is moving. */
async function assertMoving(page, locator, when, tries = 8) {
  for (let attempt = 0; attempt < tries; attempt += 1) {
    const [first, second] = await captures(page, locator, [500]);
    if (!first.equals(second)) return;
  }
  assert.fail(`the figure is not moving ${when}`);
}

const isStillSrc = (src) => /-still(?:-[^/.]+)?\.svg(?:$|\?)/.test(src ?? '');

test('lab21.A2.theFigureIsStillUntilPlayAnimationIsPressedAndStillAgainAfterPauseAnimation', async () => {
  const page = await openStep(context, studio.base, { lab: 21, stepIdx: BUNDLE });
  const bench = watchBench(page);
  const image = figureImage(page);
  await image.scrollIntoViewIfNeeded();
  await imageLoaded(image);

  assert.equal(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches), false, 'this check runs with the default motion setting');
  const initialSrc = await image.getAttribute('src');
  assert.equal(isStillSrc(initialSrc), true, `default image is the still copy, got ${initialSrc}`);
  await assertStill(page, image, 'with no learner action at all');
  assert.equal(await page.locator('.manual').evaluate((manual) => manual.getAnimations({ subtree: true }).length), 0, 'nothing in the manual runs an animation on its own');
  await evidence(page, 'lab21-A2-figure-still.png');

  assert.equal(await playAnimation(page).getAttribute('aria-pressed'), null, 'play/pause button carries no aria-pressed');
  await playAnimation(page).click();
  await pauseAnimation(page).waitFor();
  assert.equal(await pauseAnimation(page).getAttribute('aria-pressed'), null, 'Pause animation carries no aria-pressed');
  const playingSrc = await image.getAttribute('src');
  assert.equal(isStillSrc(playingSrc), false, `Play animation swaps to the animated SVG, got ${playingSrc}`);
  await imageLoaded(image);
  await assertMoving(page, image, 'after pressing Play animation');
  await evidence(page, 'lab21-A2-figure-animating.png');

  await pauseAnimation(page).click();
  await playAnimation(page).waitFor();
  assert.equal(isStillSrc(await image.getAttribute('src')), true, 'Pause animation swaps back to the still SVG');
  await imageLoaded(image);
  await assertStill(page, image, 'after pressing Pause animation');
  bench.assertNoBenchCalls();
});

test('lab21.A2.thePlayPauseButtonIsOperatedFromTheKeyboardAlone', async () => {
  const page = await openStep(context, studio.base, { lab: 21, stepIdx: BUNDLE });
  const bench = watchBench(page);
  const image = figureImage(page);
  await image.scrollIntoViewIfNeeded();
  await imageLoaded(image);

  await tabTo(page, playAnimation(page));
  await page.keyboard.press('Space');
  await pauseAnimation(page).waitFor();
  await imageLoaded(image);
  await assertMoving(page, image, 'after Space on Play animation');
  assert.equal(await pauseAnimation(page).evaluate((button) => button === document.activeElement), true, 'the button keeps focus');
  await page.keyboard.press('Enter');
  await playAnimation(page).waitFor();
  await imageLoaded(image);
  await assertStill(page, image, 'after Enter on Pause animation');
  bench.assertNoBenchCalls();
});

/** Wait until the dialog's own fade-in, which runs only when motion is allowed, has finished, so a capture is not of the dialog sliding into place. */
const dialogSettled = (page) => page.locator('dialog.kit-dialog[open]').evaluate((dialog) => Promise.all(
  dialog.getAnimations({ subtree: true }).filter((animation) => animation.effect?.getTiming().iterations !== Infinity).map((animation) => animation.finished),
));

test('lab21.A2.enlargeShowsWhatTheFigureShowsSoItIsStillUnlessPlayAnimationWasPressed', async () => {
  const page = await openStep(context, studio.base, { lab: 21, stepIdx: BUNDLE });
  const bench = watchBench(page);
  const enlarge = page.getByRole('button', { name: 'Enlarge ⤢', exact: true });
  await figureImage(page).scrollIntoViewIfNeeded();

  await enlarge.click();
  await page.locator('dialog.kit-dialog[open]').waitFor();
  await dialogSettled(page);
  await imageLoaded(dialogImage(page));
  assert.equal(isStillSrc(await dialogImage(page).getAttribute('src')), true, 'enlarged image starts still');
  await assertStill(page, dialogImage(page), 'in the enlarged view, which the learner opened without pressing Play');
  await page.keyboard.press('Escape');
  await page.locator('dialog.kit-dialog[open]').waitFor({ state: 'detached' });

  await playAnimation(page).click();
  await pauseAnimation(page).waitFor();
  await enlarge.click();
  await page.locator('dialog.kit-dialog[open]').waitFor();
  await dialogSettled(page);
  await imageLoaded(dialogImage(page));
  assert.equal(isStillSrc(await dialogImage(page).getAttribute('src')), false, 'enlarged image uses the animated SVG once playing');
  await assertMoving(page, dialogImage(page), 'in the enlarged view after pressing Play animation');
  await page.keyboard.press('Escape');
  bench.assertNoBenchCalls();
});

test('lab21.A2.underReducedMotionTheFigureStaysStillAndSwitchesLiveEvenAfterPlayAnimation', async () => {
  const page = await openStep(context, studio.base, { lab: 21, stepIdx: BUNDLE });
  const bench = watchBench(page);
  const image = figureImage(page);
  await image.scrollIntoViewIfNeeded();
  await imageLoaded(image);

  // Start playing, then switch reduced motion on live without reloading (verifies S2 fix in kit Figure).
  await playAnimation(page).click();
  await pauseAnimation(page).waitFor();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.locator('.kit-figure-motion-note').waitFor();

  assert.equal(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches), true);
  assert.equal(await motionButtons(page).count(), 0, 'no Play/Pause button is offered under reduced motion');
  assert.match(await page.locator('.kit-figure-motion-note').innerText(), /Reduced motion is on, so the figure stays still\./);
  assert.equal(isStillSrc(await image.getAttribute('src')), true, 'switching reduced motion on live swaps back to the still SVG');
  await imageLoaded(image);
  await assertStill(page, image, 'after reduced motion is turned on live');
  await evidence(page, 'lab21-A2-figure-reduced-motion.png');

  const enlarge = page.getByRole('button', { name: 'Enlarge ⤢', exact: true });
  await tabTo(page, enlarge);
  await page.keyboard.press('Enter');
  await page.locator('dialog.kit-dialog[open]').waitFor();
  await dialogSettled(page);
  await imageLoaded(dialogImage(page));
  assert.equal(isStillSrc(await dialogImage(page).getAttribute('src')), true, 'enlarged image is still under reduced motion');
  await assertStill(page, dialogImage(page), 'in the enlarged view under reduced motion');
  await shot(page, 'lab21-A2-figure-reduced-motion-enlarged.png');
  await page.keyboard.press('Escape');
  await page.locator('dialog.kit-dialog[open]').waitFor({ state: 'detached' });
  assert.equal(await enlarge.evaluate((button) => button === document.activeElement), true, 'Escape returns focus to Enlarge');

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

  await removeQa(page).click();
  assert.equal(await page.locator('pre.l21-out').getAttribute('data-ok'), 'false');
  assert.equal(await printed(page), 'enterprise-harness-bundle dry-run: enterprise-harness@0.1.0 ok=false\n  - missing agents entrypoint: agents/qa-reviewer.md');
  assert.match(await page.locator('[data-kind="agents"]').innerText(), /2 of 3 found/);
  assert.match(await page.locator('li[data-found="false"]').innerText(), /agents\/qa-reviewer\.md\s+✗ missing/);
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

// ── width, motion, words ─────────────────────────────────────────────────────

/**
 * The words on screen in a step's body, as a learner would read them: closed drawers are not rendered, so they do not count, and the
 * visually hidden live region is not on screen. The completion cards are in; the eyebrow, the title, the navigation and the privilege
 * note are out.
 */
const bodyWords = (page) => page.evaluate(() => {
  const inner = document.querySelector('.manual-inner');
  const count = (text) => text.split(/\s+/).filter(Boolean).length;
  const body = [...inner.children].filter((child) => !child.matches('.eyebrow, h1, .step-nav')).map((child) => child.innerText);
  const off = [...inner.querySelectorAll('.note, .sim-live')].reduce((words, element) => words + count(element.innerText), 0);
  return count(body.join(' ')) - off;
});

test('lab21.words.eachStepStaysWithinTheBudgetOutsideDrawersEvenInItsLongestState', async () => {
  const MAX = 250; // the spec: at most about 250 visible words per step outside drawers and the privilege note
  const page = await consoleStep();
  const initial = await bodyWords(page);
  await publishButton(page).click();
  await lockdownButton(page).click();
  await publishButton(page).click();
  await tryInstall(page, INTERNAL); // the refusal that also names the registration and enablement
  await result(page).waitFor();
  const longest = await bodyWords(page);
  await page.locator('.quiz input[type=radio]').nth(0).check();
  await page.getByRole('button', { name: 'Check answer ▸', exact: true }).click();
  await page.locator('.quiz-result.ok').waitFor();
  const answered = await bodyWords(page);
  assert.ok(initial <= MAX, `the console step opens at ${initial} visible words`);
  assert.ok(longest <= MAX, `the console step, after a refusal that names the registration, shows ${longest} visible words`);
  assert.ok(answered <= MAX, `the console step, after the [] refusal and quiz feedback, shows ${answered} visible words`);

  const bundle = await openStep(context, studio.base, { lab: 21, stepIdx: BUNDLE });
  await removeQa(bundle).click();
  const failing = await bodyWords(bundle);
  assert.ok(failing <= MAX, `the bundle step, failing, shows ${failing} visible words`);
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
      await publishButton(page).click();
      await lockdownButton(page).click();
      await publishButton(page).click();
      await tryInstall(page, INTERNAL);
      await result(page).waitFor();
      await openEveryDrawer(page);
      assert.deepEqual(await overflow(page), { sticking: [], manualScrollsSideways: false }, 'the console step, every drawer open');
      await shot(page, `lab21-width-${label}-console.png`);

      const bundle = await openStep(narrow, studio.base, { lab: 21, stepIdx: BUNDLE });
      await removeQa(bundle).click();
      await openEveryDrawer(bundle);
      assert.deepEqual(await overflow(bundle), { sticking: [], manualScrollsSideways: false }, 'the bundle step, every drawer open');
      await shot(bundle, `lab21-width-${label}-preflight.png`);
    } finally {
      await narrow.close();
    }
  });
}

test('lab21.motion.underReducedMotionNothingInEitherSimulationAnimates', async () => {
  const quiet = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
  try {
    const page = await openStep(quiet, studio.base, { lab: 21, stepIdx: LOCKDOWN });
    await publishButton(page).click();
    await tryInstall(page, BLOCKED);
    await result(page).waitFor();
    assert.equal(await page.evaluate(() => document.getAnimations().length), 0, 'the console');

    const bundle = await openStep(quiet, studio.base, { lab: 21, stepIdx: BUNDLE });
    await removeQa(bundle).click();
    await restoreQa(bundle).click();
    assert.equal(await bundle.evaluate(() => document.getAnimations().length), 0, 'the preflight');
    assert.equal(await bundle.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches), true);
  } finally {
    await quiet.close();
  }
});
