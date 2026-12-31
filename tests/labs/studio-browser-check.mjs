// Production-bundle browser gate, following tests/spa/*-browser-check.mjs.
// Build first: cd lab-studio && npm run build
// Run: node --test --test-concurrency=1 tests/labs/studio-browser-check.mjs
// Required: LAB_STUDIO_QA_SCRATCH (this session's scratch directory).
// Playwright comes from the existing Node track, or LAB_STUDIO_QA_PLAYWRIGHT_MODULE.
// LAB_STUDIO_QA_BROWSER_CHANNEL can select an installed chrome/msedge browser.
// No remote GitHub operations or model requests are made by these tests. No Track 5 Cmd starts a live Copilot session (Lab 26's
// lists the workbench from the shell); a stub at the browser's network edge would answer a `copilot` line if one did, and the test
// then fails. Every other terminal line reaches the real server.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import path from 'node:path';
import { after, afterEach, before, beforeEach, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const STUDIO = path.join(ROOT, 'lab-studio');
const PATH_NUMBERS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 15, 11, 13, 14, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27];
const require = createRequire(import.meta.url);
let browser;
let server;
let serverOutput = '';
let base;
let context;
let page;
const screenshotDir = process.env.LAB_STUDIO_QA_SCREENSHOT_DIR;

async function evidence(name) {
  if (!screenshotDir) return;
  mkdirSync(screenshotDir, { recursive: true });
  await page.screenshot({ path: path.join(screenshotDir, name), fullPage: true });
}

async function availablePort() {
  const reservation = createServer();
  reservation.listen(0, '127.0.0.1');
  await once(reservation, 'listening');
  const address = reservation.address();
  assert.ok(address && typeof address !== 'string');
  const closing = once(reservation, 'close');
  reservation.close();
  await closing;
  return address.port;
}

before(async () => {
  const scratch = process.env.LAB_STUDIO_QA_SCRATCH;
  assert.ok(scratch && existsSync(scratch), 'Set LAB_STUDIO_QA_SCRATCH to the session scratch directory');
  process.env.TEMP = scratch;
  process.env.TMP = scratch;
  assert.ok(existsSync(path.join(STUDIO, 'client/dist/index.html')), 'Build Lab Studio before this check');
  const port = await availablePort();
  base = `http://127.0.0.1:${port}`;
  const loader = require.resolve('tsx', { paths: [STUDIO] });
  server = spawn(process.execPath, ['--import', pathToFileURL(loader).href, 'server/src/index.ts'], {
    cwd: STUDIO,
    env: {
      ...process.env,
      LAB_STUDIO_HOST: '127.0.0.1',
      LAB_STUDIO_MODE: 'local',
      LAB_STUDIO_PORT: String(port),
      LAB_STUDIO_SANDBOX: mkdtempSync(path.join(scratch, 'studio-browser-')),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  server.stdout.on('data', (chunk) => { serverOutput = serverOutput + String(chunk); });
  server.stderr.on('data', (chunk) => { serverOutput = serverOutput + String(chunk); });
  const deadline = Date.now() + 30_000;
  let ready = false;
  while (Date.now() < deadline && server.exitCode === null) {
    try {
      const response = await fetch(`${base}/api/health`, { signal: AbortSignal.timeout(1_000) });
      if (response.ok) { ready = true; break; }
    } catch {
      // This is bounded startup polling, not an application failure being retried.
    }
    await delay(100);
  }
  assert.ok(ready, `Lab Studio did not become ready:\n${serverOutput}`);
  const playwrightModule = process.env.LAB_STUDIO_QA_PLAYWRIGHT_MODULE ??
    require.resolve('@playwright/test', { paths: [path.join(ROOT, 'node')] });
  const imported = await import(pathToFileURL(playwrightModule).href);
  const chromium = imported.chromium ?? imported.default?.chromium;
  assert.ok(chromium, 'The selected Playwright module must export chromium');
  browser = await chromium.launch({
    headless: true,
    ...(process.env.LAB_STUDIO_QA_BROWSER_CHANNEL ? { channel: process.env.LAB_STUDIO_QA_BROWSER_CHANNEL } : {}),
  });
  console.log(`Lab Studio browser: Chromium ${browser.version()}`);
});

after(async () => {
  if (browser) await browser.close();
  if (server && server.exitCode === null) {
    const exiting = once(server, 'exit');
    server.kill('SIGTERM'); // This exact child PID only; no name-based process kill.
    await exiting;
  }
});

beforeEach(async () => {
  const reset = await fetch(`${base}/api/sandbox/reset`, {
    method: 'POST',
    headers: { Origin: base },
  });
  assert.equal(reset.status, 200);
  context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  await context.addInitScript(() => {
    if (localStorage.getItem('phase6-qa-initialized')) return;
    localStorage.setItem('phase6-qa-initialized', 'true');
    localStorage.setItem('lab-studio-location', JSON.stringify({ labIdx: 9, stepIdx: 0 }));
    localStorage.setItem('lab-studio-progress', JSON.stringify({
      'lab01/marketplace': true,
      'lab10/layer1': true,
      'lab01/map': false,
      'lab99/removed': true,
    }));
  });
  page = await context.newPage();
  await page.goto(base);
  await page.locator('.rail-track').first().waitFor();
});

afterEach(async () => {
  if (context) await context.close();
});

async function location() {
  return page.evaluate(() => JSON.parse(localStorage.getItem('lab-studio-location')));
}

async function progress() {
  return page.evaluate(() => JSON.parse(localStorage.getItem('lab-studio-progress')));
}

async function openLab(number) {
  await page.locator('.rail-lab-head').nth(PATH_NUMBERS.indexOf(number)).click();
  assert.equal((await location()).labIdx, number - 1);
}

const TRACK5_NUMBERS = [21, 22, 23, 24, 25, 26, 27];

/**
 * How many steps the rendered rail lists across these labs. The rail shows a lab's steps while that lab is
 * open, so a lab that gains a step changes this number and no test line has to be edited.
 */
async function railStepTotal(numbers) {
  let total = 0;
  for (const number of numbers) {
    await openLab(number);
    total += await page.locator('.rail-steps button').count();
  }
  return total;
}

/** The denominator of a rail "done/total" progress text. */
const progressTotal = (text) => Number(text.split('/')[1]);

async function workspaceFile(file) {
  const response = await context.request.get(`${base}/api/sandbox/file`, { params: { path: file } });
  assert.equal(response.status(), 200);
  return (await response.json()).content;
}

test('homeAndRail.browser.showFiveTracksAndPreserveExistingProgressAndNumericLocations', async () => {
  assert.deepEqual(await location(), { labIdx: 9, stepIdx: 0 });
  // Track 5's step total is read off the rendered rail, so a lab gaining a step never means editing this test.
  const track5Total = await railStepTotal(TRACK5_NUMBERS);
  await page.locator('.rail-brand').click();
  assert.equal(await page.locator('.home-hero .eyebrow').textContent(), 'Everything GitHub Copilot · 27 labs · 5 tracks');
  assert.deepEqual(await page.locator('.home-hero .track-section').evaluateAll((sections) =>
    sections.map((section) => section.getAttribute('aria-labelledby')),
  ), ['home-track1', 'home-track2', 'home-track3', 'home-track4', 'home-track5']);
  assert.deepEqual(await page.locator('.home-hero tbody td:first-child code').allTextContents(),
    PATH_NUMBERS.map((number) => String(number).padStart(2, '0')));
  const trackProgress = await page.locator('.rail-track-progress').allTextContents();
  assert.deepEqual(trackProgress, ['1/30', '1/21', '0/12', '0/11', `0/${track5Total}`]);
  // The studio total is the sum of every track's denominator in the rail; the numerator stays exact.
  const studioTotal = trackProgress.reduce((sum, text) => sum + progressTotal(text), 0);
  assert.match(await page.locator('.home-hero .step-nav').innerText(), new RegExp(`(?:^|\\s)2/${studioTotal} steps verified`));
  assert.match(await page.locator('.home-hero tbody tr').first().innerText(), /1\/4/);
  const clipping = await page.locator('.rail-track-header, .home-hero .track-head').evaluateAll((headers) =>
    headers.filter((header) => header.scrollWidth > header.clientWidth + 1).length,
  );
  assert.equal(clipping, 0, 'New track headers must not horizontally clip at the desktop viewport');
  for (const number of PATH_NUMBERS) await openLab(number);
  await openLab(1);
  assert.equal(await page.locator('.rail-steps .punch.done').count(), 1);
  assert.match(await page.locator('.rail-steps button').last().innerText(), /marketplace/i);
});

test('bench.browser.statusLampNamesTheCopilotSessionInEveryState', async () => {
  let active = false;
  let busy = false;
  await page.route('**/api/session/meta', (route) => route.fulfill({ json: {
    active, busy, sessionId: active ? 'test-session' : null, selectedAgent: null, model: null,
    agents: [], skills: [], mcpServers: [], instructions: [],
  } }));
  const lamp = page.locator('.bench .lamp');
  for (const [sessionActive, sessionBusy, label, state] of [
    [false, false, 'no Copilot session', 'off'],
    [true, false, 'Copilot idle', 'idle'],
    [true, true, 'Copilot working', 'busy'],
  ]) {
    active = sessionActive;
    busy = sessionBusy;
    await page.reload();
    await lamp.getByText(label, { exact: true }).waitFor();
    assert.equal(await lamp.getAttribute('class'), `lamp ${state}`);
    assert.equal(await page.getByRole('region', { name: 'Workspace', exact: true }).count(), 1);
  }
});

const resetEndpoint = '**/api/sandbox/reset';
const resetButton = () => page.getByRole('button', { name: 'reset workspace', exact: true });
const firstTrackProgress = () => page.locator('.rail-track-progress').first();

test('rail.browser.aSignedOutResetCanBeCancelledAndAnAcceptedRefusalClearsLocalProgress', async () => {
  // Reproduce the hosted visitor's denied API calls at the browser edge, without contacting a hosted studio.
  await page.route('**/api/session/meta', (route) => route.fulfill({ status: 401 }));
  let attempts = 0;
  await page.route(resetEndpoint, (route) => {
    attempts += 1;
    return route.fulfill({ status: 401 });
  });
  const meta = page.waitForResponse('**/api/session/meta');
  await page.reload();
  assert.equal((await meta).status(), 401);
  const before = await progress();
  assert.equal(before['lab01/marketplace'], true);
  assert.match(await firstTrackProgress().innerText(), /^1\//);
  const beforeLocation = await location();

  const dialogs = [];
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.on('dialog', (dialog) => {
    dialogs.push(dialog.type());
    return dialogs.length === 1 ? dialog.dismiss() : dialog.accept();
  });
  await resetButton().click();
  assert.deepEqual(dialogs, ['confirm']);
  assert.equal(attempts, 0, 'cancelling must not send a reset');
  assert.deepEqual(await progress(), before);

  const [denial] = await Promise.all([
    page.waitForResponse(resetEndpoint),
    page.waitForEvent('load', { timeout: 15_000 }),
    resetButton().click(),
  ]);
  assert.equal(denial.request().method(), 'POST');
  assert.equal(denial.status(), 401);
  assert.equal(attempts, 1);
  assert.equal(await progress(), null, 'progress is gone from storage after the reload');
  assert.match(await firstTrackProgress().innerText(), /^0\//);
  assert.deepEqual(await location(), beforeLocation, 'reset does not change the current step');
  assert.deepEqual(dialogs, ['confirm', 'confirm'], 'no workspace error is shown to the signed-out visitor');
  assert.deepEqual(pageErrors, []);
});

test('rail.browser.aRunningWorkspaceRefusalPreservesProgressAndFilesUntilARealRetryResetsThem', async () => {
  // Represent a running session without starting a live Copilot client. The successful retry goes to the real sandbox.
  await page.route('**/api/session/meta', (route) => route.fulfill({ json: {
    active: true, busy: false, sessionId: 'test-session', selectedAgent: null, model: null,
    agents: [], skills: [], mcpServers: [], instructions: [],
  } }));
  await page.reload();
  await page.getByText('Copilot idle', { exact: true }).waitFor();
  const before = await progress();
  assert.equal(before['lab01/marketplace'], true);
  const file = 'qa-reset-sentinel.txt';
  const written = await context.request.put(`${base}/api/sandbox/file`, {
    headers: { Origin: base }, data: { path: file, content: 'keep until a successful reset' },
  });
  assert.equal(written.status(), 200);

  let refuse = true;
  await page.route(resetEndpoint, (route) => refuse
    ? route.fulfill({ status: 500, json: { error: 'Internal Server Error' } })
    : route.continue());
  page.on('dialog', (dialog) => dialog.accept());
  const [denial, alert] = await Promise.all([
    page.waitForResponse(resetEndpoint),
    page.waitForEvent('dialog', { predicate: (dialog) => dialog.type() === 'alert', timeout: 15_000 }),
    resetButton().click(),
  ]);
  assert.equal(denial.status(), 500);
  assert.equal(alert.message(), 'The workspace could not be reset: Internal Server Error');
  assert.deepEqual(await progress(), before, 'a failed workspace reset must not erase learner progress');
  assert.match(await firstTrackProgress().innerText(), /^1\//);
  assert.equal(await workspaceFile(file), 'keep until a successful reset');

  refuse = false;
  const [success] = await Promise.all([
    page.waitForResponse(resetEndpoint),
    page.waitForEvent('load', { timeout: 15_000 }),
    resetButton().click(),
  ]);
  assert.equal(success.status(), 200);
  assert.equal(await progress(), null);
  assert.match(await firstTrackProgress().innerText(), /^0\//);
  const removed = await context.request.get(`${base}/api/sandbox/file`, { params: { path: file } });
  assert.equal(removed.status(), 404, 'the successful reset also removed the workspace edit');
});

/**
 * Clicks Reset and accepts every dialog it raises, recording them in order. `first` is what the learner met first: 'alert' when they were
 * told the reset failed, 'reload' when the page loaded again (the progress is cleared by then).
 */
async function clickResetAcceptingDialogs() {
  const dialogs = [];
  const accept = (dialog) => {
    dialogs.push({ type: dialog.type(), message: dialog.message() });
    void dialog.accept();
  };
  page.on('dialog', accept);
  try {
    const alerted = page.waitForEvent('dialog', { predicate: (dialog) => dialog.type() === 'alert', timeout: 15_000 }).then(() => 'alert');
    const reloaded = page.waitForEvent('load', { timeout: 15_000 }).then(() => 'reload');
    await resetButton().click();
    return { first: await Promise.race([alerted, reloaded]), dialogs };
  } finally {
    page.off('dialog', accept);
  }
}

test('rail.browser.aResetThatGetsNoAnswerBeforeSessionMetadataArrivesKeepsProgressAndTheWorkspaceFile', async () => {
  // The learner confirms Reset while GET /api/session/meta is still on its way, and the reset itself times out. Nothing has said the
  // workspace is absent, so the progress and the workspace file must both survive, and the learner must be told why.
  const file = 'qa-reset-before-metadata.txt';
  const written = await context.request.put(`${base}/api/sandbox/file`, {
    headers: { Origin: base }, data: { path: file, content: 'an edit only a successful reset removes' },
  });
  assert.equal(written.status(), 200);
  await page.route('**/api/session/meta', () => undefined); // held: this request is never answered
  let reachable = false;
  await page.route(resetEndpoint, (route) => reachable ? route.continue() : route.abort('timedout'));
  const metaAsked = page.waitForRequest('**/api/session/meta');
  await page.reload();
  await metaAsked;
  const before = await progress();
  assert.equal(before['lab01/marketplace'], true);
  await page.evaluate(() => { window.qaSamePage = true; });

  const [failed, reset] = await Promise.all([
    page.waitForEvent('requestfailed', (request) => request.url().endsWith('/api/sandbox/reset')),
    clickResetAcceptingDialogs(),
  ]);
  assert.equal(failed.failure()?.errorText, 'net::ERR_TIMED_OUT');
  assert.equal(reset.first, 'alert', 'the learner is told the reset failed, not sent back to a cleared studio');
  assert.deepEqual(reset.dialogs.map((dialog) => dialog.type), ['confirm', 'alert']);
  assert.match(reset.dialogs[1].message, /^The workspace could not be reset: \S/);
  assert.deepEqual(await progress(), before, 'a reset that never reached the workspace must not erase progress');
  assert.match(await firstTrackProgress().innerText(), /^1\//);
  assert.equal(await page.evaluate(() => window.qaSamePage), true, 'the page must not reload');
  assert.equal(await workspaceFile(file), 'an edit only a successful reset removes');

  reachable = true;
  const [success] = await Promise.all([
    page.waitForResponse(resetEndpoint),
    page.waitForEvent('load', { timeout: 15_000 }),
    clickResetAcceptingDialogs(),
  ]);
  assert.equal(success.status(), 200);
  assert.equal(await progress(), null);
  const removed = await context.request.get(`${base}/api/sandbox/file`, { params: { path: file } });
  assert.equal(removed.status(), 404, 'the retry reset the workspace');
});

test('rail.browser.aResetThatGetsNoAnswerIsNotARefusalEvenWhenTheStudioRefusesTheSessionMetadata', async () => {
  // Only a refusal clears the progress. A reset that never got an answer was not refused, whatever the studio says to a check made after it.
  await page.route('**/api/session/meta', (route) => route.fulfill({ status: 401 }));
  await page.route(resetEndpoint, (route) => route.abort('timedout'));
  const meta = page.waitForResponse('**/api/session/meta');
  await page.reload();
  assert.equal((await meta).status(), 401);
  const before = await progress();
  assert.equal(before['lab01/marketplace'], true);
  await page.evaluate(() => { window.qaSamePage = true; });

  const reset = await clickResetAcceptingDialogs();
  assert.equal(reset.first, 'alert', 'the learner is told the reset failed, not sent back to a cleared studio');
  assert.deepEqual(reset.dialogs.map((dialog) => dialog.type), ['confirm', 'alert']);
  assert.deepEqual(await progress(), before, 'a reset that got no answer must not erase progress');
  assert.equal(await page.evaluate(() => window.qaSamePage), true, 'the page must not reload');
});

test('rail.browser.aResetRefusedWithAServerErrorWhileSessionMetadataIsPendingKeepsProgressAndSaysWhy', async () => {
  // The metadata is still on its way and the reset is answered with a server error. Asking the studio again gets no answer either, and
  // that is no reason to clear anything: the progress stays, and the learner is told.
  await page.route('**/api/session/meta', () => undefined); // held: this request is never answered
  await page.route(resetEndpoint, (route) => route.fulfill({ status: 500, json: { error: 'Internal Server Error' } }));
  const metaAsked = page.waitForRequest('**/api/session/meta');
  await page.reload();
  await metaAsked;
  const before = await progress();
  assert.equal(before['lab01/marketplace'], true);
  await page.evaluate(() => { window.qaSamePage = true; });

  const reset = await clickResetAcceptingDialogs();
  assert.equal(reset.first, 'alert', 'the learner is told the reset failed, not sent back to a cleared studio');
  assert.deepEqual(reset.dialogs.map((dialog) => dialog.message), [
    'Reset the workspace to its starting state and clear all progress?',
    'The workspace could not be reset: Internal Server Error',
  ]);
  assert.deepEqual(await progress(), before, 'a refused reset must not erase progress');
  assert.match(await firstTrackProgress().innerText(), /^1\//);
  assert.equal(await page.evaluate(() => window.qaSamePage), true, 'the page must not reload');
});

test('rail.browser.aResetRefusedWithAServerErrorAfterSessionMetadataFailedKeepsProgressAndSaysWhy', async () => {
  // The studio answers, but a server error is not the studio saying there is no workspace: the progress stays, and the learner is told.
  const serverError = (route) => route.fulfill({ status: 500, json: { error: 'Internal Server Error' } });
  await page.route('**/api/session/meta', serverError);
  await page.route(resetEndpoint, serverError);
  const meta = page.waitForResponse('**/api/session/meta');
  await page.reload();
  assert.equal((await meta).status(), 500);
  const before = await progress();
  assert.equal(before['lab01/marketplace'], true);
  await page.evaluate(() => { window.qaSamePage = true; });

  const reset = await clickResetAcceptingDialogs();
  assert.equal(reset.first, 'alert', 'the learner is told the reset failed, not sent back to a cleared studio');
  assert.deepEqual(reset.dialogs.map((dialog) => dialog.message), [
    'Reset the workspace to its starting state and clear all progress?',
    'The workspace could not be reset: Internal Server Error',
  ]);
  assert.deepEqual(await progress(), before, 'a refused reset must not erase progress');
  assert.match(await firstTrackProgress().innerText(), /^1\//);
  assert.equal(await page.evaluate(() => window.qaSamePage), true, 'the page must not reload');
});

test('rail.browser.aResetServerErrorDuringStartupKeepsProgressWhenTheWorkspaceIsReachable', async () => {
  const file = 'qa-reset-during-startup.txt';
  const content = 'an edit in a workspace that is still reachable';
  const written = await context.request.put(`${base}/api/sandbox/file`, {
    headers: { Origin: base }, data: { path: file, content },
  });
  assert.equal(written.status(), 200);
  let resetAttempted = false;
  // The opening metadata request stalls, but a later read can reach the real workspace.
  await page.route('**/api/session/meta', (route) => resetAttempted ? route.continue() : undefined);
  await page.route(resetEndpoint, (route) => {
    resetAttempted = true;
    return route.fulfill({ status: 500, json: { error: 'Internal Server Error' } });
  });
  const metaAsked = page.waitForRequest('**/api/session/meta');
  await page.reload();
  await metaAsked;
  const before = await progress();
  assert.equal(before['lab01/marketplace'], true);

  const reset = await clickResetAcceptingDialogs();
  assert.equal(reset.first, 'alert');
  assert.match(reset.dialogs[1].message, /^The workspace could not be reset: /);
  assert.deepEqual(await progress(), before);
  assert.match(await firstTrackProgress().innerText(), /^1\//);
  assert.equal(await workspaceFile(file), content);
});

test('rail.browser.aVisitorWhoseWorkspaceIsNotStartedHasProgressClearedWithoutAnAlert', async () => {
  // The studio says outright that there is no workspace (409), as it does for a signed-in visitor who has not started one.
  const notStarted = (route) => route.fulfill({ status: 409, json: { error: 'Start your personal lab workspace first.' } });
  await page.route('**/api/session/meta', notStarted);
  await page.route(resetEndpoint, notStarted);
  const meta = page.waitForResponse('**/api/session/meta');
  await page.reload();
  assert.equal((await meta).status(), 409);
  assert.equal((await progress())['lab01/marketplace'], true);

  const reset = await clickResetAcceptingDialogs();
  assert.equal(reset.first, 'reload');
  assert.deepEqual(reset.dialogs.map((dialog) => dialog.type), ['confirm'], 'no workspace error is shown');
  assert.equal(await progress(), null);
  assert.match(await firstTrackProgress().innerText(), /^0\//);
});

test('track5Figures.browser.everyFigureLoadsItsStillCaptureAndShowsThePlainDescription', async () => {
  const figures = [
    [21, 'lab21-managed-settings-lockdown', 'Three-stage execution diagram'],
    [22, 'lab22-speckit-org-catalog', 'Three-panel diagram'],
    [23, 'lab23-sdlc-gates-rework', 'Three-zone diagram'],
    [24, 'lab24-funnel-task-dispatch', 'Three-column execution diagram'],
    [26, 'lab26-copilot-app-canvases', 'Diagram captured'],
  ];
  for (const [lab, asset, opening] of figures) {
    await openLab(lab);
    const figure = page.locator('figure.kit-figure');
    const inline = figure.locator(':scope > img');
    await inline.scrollIntoViewIfNeeded();
    await inline.evaluate((image) => image.decode());
    const src = await inline.getAttribute('src');
    assert.match(src, new RegExp(`/${asset}-still-[\\w-]+\\.svg$`), `lab ${lab}: its own still capture`);

    await figure.getByText('Text description', { exact: true }).click();
    const description = await figure.locator('details p').innerText();
    assert.ok(description.startsWith(opening), `lab ${lab}: the description starts "${opening}"`);
    assert.doesNotMatch(await figure.innerText(), /\banimat(ed|ion)\b/i);

    await figure.getByRole('button', { name: 'Enlarge ⤢', exact: true }).click();
    const dialog = figure.getByRole('dialog');
    const enlarged = dialog.locator('.kit-viewport img');
    await enlarged.evaluate((image) => image.decode());
    assert.equal(await enlarged.getAttribute('src'), src, `lab ${lab}: Enlarge loads the same file`);
    assert.equal(await enlarged.getAttribute('alt'), await inline.getAttribute('alt'));
    assert.equal(await figure.getByRole('button', { name: /\b(?:play|pause|animation|motion)\b/i }).count(), 0);
    assert.equal(await figure.getByText(/\breduced motion\b/i).count(), 0);
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
  }
});

test('manual.browser.nextAndBackFollowEveryTrackBoundaryAndTheLab01ConceptOrder', async () => {
  await openLab(1);
  const expected = [
    'The configuration ecosystem',
    'The instruction hierarchy',
    'Try it — ask the planner for a plan',
    'Discover agents from the marketplace',
  ];
  for (const [index, heading] of expected.entries()) {
    assert.equal(await page.locator('.manual h1').innerText(), heading);
    if (index < expected.length - 1) await page.locator('.step-nav .primary').click();
  }
  for (const [position, number] of PATH_NUMBERS.entries()) {
    await openLab(number);
    const lastStep = (await page.locator('.rail-steps button').count()) - 1;
    await page.locator('.rail-steps button').last().click();
    await page.locator('.step-nav .primary').click();
    if (position === PATH_NUMBERS.length - 1) {
      assert.deepEqual(await location(), { labIdx: -1, stepIdx: 0 });
      break;
    }
    assert.deepEqual(await location(), { labIdx: PATH_NUMBERS[position + 1] - 1, stepIdx: 0 });
    await page.getByRole('button', { name: '← Back', exact: true }).click();
    assert.deepEqual(await location(), { labIdx: number - 1, stepIdx: lastStep });
  }
  await openLab(1);
  await page.getByRole('button', { name: '← Back', exact: true }).click();
  assert.deepEqual(await location(), { labIdx: -1, stepIdx: 0 });
});

test('agentsMd.browser.insertVerifyAndReloadPersistTheRealOperationalContext', async () => {
  await openLab(2);
  await page.locator('.rail-steps button').filter({ hasText: 'AGENTS.md — operational notes, not an ADR' }).click();
  await page.locator('.verify-card').getByRole('button', { name: 'Verify ▸', exact: true }).click();
  await page.locator('.verify-msg.fail').waitFor();
  assert.match(await page.locator('.verify-msg.fail').innerText(), /## Operational Notes/);
  const fileCard = page.locator('.manual .snippet').filter({
    has: page.locator('.snippet-head span').filter({ hasText: /^AGENTS\.md$/ }),
  });
  await fileCard.getByRole('button', { name: 'Insert for me ▸', exact: true }).click();
  await fileCard.getByRole('button', { name: 'Written ✓', exact: true }).waitFor();
  const saved = await workspaceFile('AGENTS.md');
  assert.match(saved, /## Operational Notes/);
  assert.match(saved, /enrollmentDate/);
  assert.match(saved, /immutable copies/);
  assert.doesNotMatch(saved, /ADR-001|Architecture Decisions|## Layout/);
  await page.locator('.verify-card').getByRole('button', { name: 'Verify ▸', exact: true }).click();
  await page.locator('.verify-msg.pass').waitFor();
  assert.equal((await progress())['lab02/agents-md'], true);
  assert.equal((await progress())['lab01/marketplace'], true);
  await page.reload();
  await page.locator('.verify-card.pass').waitFor();
  assert.equal(await workspaceFile('AGENTS.md'), saved);
  assert.equal((await location()).labIdx, 1);
  assert.equal((await location()).stepIdx, 2);
  assert.equal((await progress())['lab02/agents-md'], true);
});

test('hooks.browser.deepDiveAndBothQuizzesPersistOnlyCorrectAnswersWithoutRegisteringTheExample', async () => {
  const originalHooks = await workspaceFile('.github/hooks/default.json');
  await openLab(6);
  const summary = page.locator('.manual details > summary');
  assert.match(await summary.innerText(), /all 15 hook lifecycle interrupts/i);
  const lifecycleRows = page.locator('.manual details tbody tr');
  assert.equal(await lifecycleRows.count(), 15);
  assert.equal(await page.locator('.manual details').getAttribute('open'), null);
  await summary.focus();
  await page.keyboard.press('Enter');
  assert.notEqual(await page.locator('.manual details').getAttribute('open'), null);
  await page.keyboard.press('Enter');
  assert.equal(await page.locator('.manual details').getAttribute('open'), null);
  const styles = await page.locator('.manual details table').first().evaluate((table) => getComputedStyle(table).fontSize);
  assert.equal(styles, '13px');
  for (const [title, key] of [
    ['Three hook types, any language', 'lab06/types'],
    ['Debugging & observability: see what Copilot did', 'lab06/debug'],
  ]) {
    await page.locator('.rail-steps button').filter({ hasText: title }).click();
    assert.equal(await page.locator('.quiz-result').count(), 0);
    await page.locator('.quiz input[type=radio]').nth(0).check();
    await page.getByRole('button', { name: 'Check answer ▸', exact: true }).click();
    assert.equal((await progress())[key], undefined, `${key}: a wrong answer must not complete the step`);
    await page.locator('.quiz-result.no').waitFor();
    await page.locator('.quiz input[type=radio]').nth(1).check();
    await page.getByRole('button', { name: 'Check answer ▸', exact: true }).click();
    await page.locator('.quiz-result.ok').waitFor();
    assert.equal((await progress())[key], true);
  }
  await page.reload();
  await page.locator('.rail-steps').waitFor();
  assert.equal((await progress())['lab06/types'], true);
  assert.equal((await progress())['lab06/debug'], true);
  assert.equal(await workspaceFile('.github/hooks/default.json'), originalHooks);
});

// The imported diagram components must also work in the production bundle, beside Track 5's adapted steps.
test('mergedDiagrams.browser.builtLab25And27KeepTheirCostControlsIndependentAcrossLabsAndViewports', async () => {
  const beforeProgress = await progress();
  await openLab(25);
  const span = page.locator('.manual figure.idg');
  const chat = span.locator('[data-diagram-node="chat"]');
  assert.equal(await span.locator('.idg-total strong').innerText(), '113.2 AIC');
  await chat.click();
  await span.getByRole('button', { name: /All spans/ }).click();
  assert.equal(await span.locator('.idg-total strong').innerText(), '226.4 AIC');
  assert.equal(await chat.getAttribute('aria-pressed'), 'true');
  assert.equal(await chat.locator('.idg-tag').innerText(), 'counted');
  assert.equal((await progress())['lab25/telemetry'], true, 'the span exercise completes Lab 25');
  await span.getByRole('button', { name: /Root only/ }).click();
  assert.equal(await span.locator('.idg-total strong').innerText(), '113.2 AIC');
  assert.equal(await chat.locator('.idg-tag').innerText(), 'filtered out');

  await openLab(27);
  await page.locator('.manual details > summary', { hasText: 'The five parts of an eval' }).click();
  const pipeline = page.locator('.manual figure.idg');
  const executor = pipeline.locator('[data-diagram-node="executor"]');
  const free = pipeline.locator('[data-diagram-band="free"]');
  const billable = pipeline.locator('[data-diagram-band="billable"]');
  await free.click();
  await executor.click();
  assert.equal(await executor.locator('.idg-stage-tag').innerText(), 'mock');
  await billable.click();
  assert.equal(await executor.getAttribute('aria-pressed'), 'true');
  assert.equal(await executor.locator('.idg-stage-tag').innerText(), 'copilot CLI');
  assert.equal(await free.getAttribute('aria-pressed'), 'false');
  assert.match(await pipeline.locator('.idg-facts .is-selected').innerText(), /Tier 2 · Billable AIC/i);
  await pipeline.getByRole('button', { name: /Next/ }).click();
  assert.equal(await pipeline.locator('[data-diagram-node][aria-pressed="true"]').getAttribute('data-diagram-node'), 'trajectory');
  assert.equal(await pipeline.locator('[data-diagram-node="trajectory"] .idg-stage-tag').innerText(), 'captured live');
  assert.equal(await billable.getAttribute('aria-pressed'), 'true');
  await pipeline.getByRole('button', { name: /Previous/ }).click();
  await billable.click();
  assert.equal(await executor.getAttribute('aria-pressed'), 'true');
  assert.equal(await pipeline.locator('.idg-stage.is-hit').count(), 0);

  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await pipeline.locator('[data-diagram-node]').count(), 5);
  await pipeline.getByRole('button', { name: /Next/ }).click();
  assert.equal(await pipeline.locator('[data-diagram-node][aria-pressed="true"]').getAttribute('data-diagram-node'), 'trajectory');
  assert.equal(await pipeline.locator('.idg-badge').innerText(), 'Step 3 of 5');
  await page.setViewportSize({ width: 1440, height: 1000 });
  await openLab(25);
  assert.equal(await span.locator('.idg-total strong').innerText(), '113.2 AIC',
    'returning to Lab 25 starts a fresh diagram instead of sharing Lab 27 state');
  assert.equal(await span.locator('[data-diagram-node][aria-pressed="true"]').count(), 0);
  await page.setViewportSize({ width: 390, height: 844 });
  await span.getByRole('button', { name: /All spans/ }).click();
  assert.equal(await span.locator('.idg-total strong').innerText(), '226.4 AIC');
  assert.deepEqual(await progress(), { ...beforeProgress, 'lab25/telemetry': true }, 'only the completed span exercise changes progress');
});

// Track 5 labs whose first step is interactive. Per lab: the cards Step 1 writes, the terminal
// lines its Cmd runs and what they must print, and what Verify says before and after.
// A lab's facts live only in its own entry: `stepKeys` is its full ordered step list, `bundleStepIdx`
// and `quizStepIdx` say which of those steps this test drives, and `quizCorrect` is the index of the
// right answer in the quiz. The loop body below holds no per-lab fact.
const TRACK5_LABS = [
  {
    number: 21,
    stepKeys: ['lab21/bundle', 'lab21/lockdown'],
    bundleStepIdx: 0,
    quizStepIdx: 1,
    quizCorrect: 0,
    files: ['enterprise/qa-reviewer.agent.md'],
    verifyBefore: /enterprise\/qa-reviewer\.agent\.md/,
    verifyAfter: /QA reviewer boundary verified/,
    cmdLabel: 'Run the bundle installer dry-run in the terminal',
    cmdLines: ['node enterprise-harness-bundle/scripts/install.mjs'],
    output: [
      'enterprise-harness-bundle dry-run: enterprise-harness@0.1.0 ok=true',
      '{"ok":true,"errors":[],"resolved":{"agents":["agents/spec-author.md","agents/task-executor.md","agents/qa-reviewer.md"],"skills":["skills/spec-authoring/SKILL.md","skills/task-execution/SKILL.md","skills/qa-review/SKILL.md"],"hooks":[],"prompts":[]}}',
    ],
    liveLines: [],
  },
  {
    number: 22,
    stepKeys: ['lab22/preset', 'lab22/catalog'],
    bundleStepIdx: 0,
    quizStepIdx: 1,
    quizCorrect: 0,
    files: ['.specify/presets/contoso-sdd/preset.yml', '.specify/presets/contoso-sdd/templates/plan-template.md'],
    verifyBefore: /\.specify\/presets\/contoso-sdd\/preset\.yml/,
    verifyAfter: /Preset manifest and wrapped plan template verified/,
    cmdLabel: 'Resolve the template stack and inspect catalog governance',
    cmdLines: [
      'specify preset list',
      'specify preset resolve plan-template',
      'specify preset catalog list',
      'specify bundle validate --path ../labs/fixtures/lab22/contoso-sdd-bundle --offline',
    ],
    output: [
      'Contoso SDD Standards (contoso-sdd) v1.0.0 — enabled — priority 10 (replace, wrap, append)',
      '1. [base] core → .specify/templates/plan-template.md',
      '2. [wrap] contoso-sdd v1.0.0 → .specify/presets/contoso-sdd/templates/plan-template.md',
      'contoso-approved (priority 1) — install allowed',
      'community (priority 2) — discovery only',
      '✓ contoso-sdd is well-formed and valid.',
    ],
    liveLines: [],
  },
  {
    number: 23,
    stepKeys: ['lab23/overlay', 'lab23/caveats'],
    bundleStepIdx: 0,
    quizStepIdx: 1,
    quizCorrect: 2,
    files: ['.specify/workflows/overlays/speckit/contoso-stages.yml'],
    verifyBefore: /contoso-stages\.yml/,
    verifyAfter: /Workflow overlay verified/,
    cmdLabel: 'Resolve the 10-step overlaid workflow, pause at review-qa, and resume',
    cmdLines: [
      'specify workflow resolve speckit',
      'specify workflow run speckit --input spec="Cap course enrollment at the course capacity"',
      'specify workflow status 7996baf9 --json',
      'specify workflow resume 7996baf9',
    ],
    // `resume` re-asks review-qa, and the bench has no interactive terminal, so the gate returns PAUSED and nothing is approved.
    // The last entry is the last line the Cmd prints: the test waits for it to know the card has finished.
    output: [
      'Step attribution:',
      '• epic: project:contoso-stages',
      '• qa-review: project:contoso-stages',
      '• specify: base',
      '✓ Resolved speckit: 10 steps, 4 from project:contoso-stages.',
      'Status: paused | Run ID: 7996baf9 (stopped at gate review-qa — resume with: specify workflow resume 7996baf9)',
      '"status": "paused"',
      'Gate review-qa ran again. With no interactive terminal it returned PAUSED instead of prompting.',
      'The browser runner in this lab is where a gate is answered.',
    ],
    liveLines: [],
  },
  {
    number: 24,
    stepKeys: ['lab24/task-prompt', 'lab24/funnel'],
    bundleStepIdx: 0,
    quizStepIdx: 1,
    quizCorrect: 2,
    files: ['specs/001-enrollment-cap/tasks.md'],
    verifyBefore: /specs\/001-enrollment-cap\/tasks\.md/,
    verifyAfter: /Executable task prompt verified/,
    cmdLabel: 'Validate the task prompt, compute the route, and audit PR approvals',
    cmdLines: [
      'node labs/fixtures/lab24/contoso-sdlc/scripts/validate-tasks.mjs specs/001-enrollment-cap/tasks.md --dispatch T014',
      'node labs/fixtures/lab24/scripts/route.mjs --events labs/fixtures/lab24/stage-events',
      'node labs/fixtures/lab24/scripts/approvals.mjs --count labs/fixtures/lab24/approvals/pr-comments.json',
    ],
    output: [
      '{"agent":"task-executor","tier":"standard","model":"claude-sonnet-5","fallback_model":"claude-opus-5.5","execution":"agent"}',
      '"correlation_key": "001-enrollment-cap/rework/T016/3f9a2c1e"',
      '"notify": "dana-dev"',
      '"project_status": "Rework"',
      'invalid: 2 dana-dev posted a review-qa approval naming casey-qa',
      'counts: {"approve": 4, "reject": 1, "escalated": 0}',
      'rework_rounds: 1 of 2',
    ],
    liveLines: [],
  },
  {
    number: 26,
    stepKeys: ['lab26/canvas', 'lab26/trust'],
    bundleStepIdx: 0,
    quizStepIdx: 1,
    quizCorrect: 0,
    files: ['.github/extensions/sdlc-filter/filter.mjs'],
    verifyBefore: /filter\.mjs/,
    verifyAfter: /Canvas filter and HTML escaper executed and verified/,
    cmdLabel: 'Inspect the workbench extension and canvas registration',
    // The shell prints the simulated listing itself: no `copilot` line, so no live session starts and every line is SIM-tagged.
    cmdLines: ['copilot extensions'],
    restart: false,
    output: [
      'project:enterprise-sdlc-workbench [running] — canvases: sdlc-board, code-map, release-composer',
    ],
    liveLines: [],
  },
];

const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const exactText = (value) => new RegExp(`^${escapeRegExp(value)}$`);
const squash = (value) => value.replace(/\s+/g, ' ').trim();

function fileCard(file) {
  return page.locator('.manual .snippet').filter({
    has: page.locator('.snippet-head span').filter({ hasText: exactText(file) }),
  });
}

async function answerQuiz(key, correct) {
  const wrong = correct === 0 ? 1 : 0;
  await page.locator('.quiz input[type=radio]').nth(wrong).check();
  await page.getByRole('button', { name: 'Check answer ▸', exact: true }).click();
  await page.locator('.quiz-result').waitFor();
  // A stale `quizCorrect` in a lab's entry shows up here, naming the quiz, rather than as a bare timeout.
  assert.equal(await page.locator('.quiz-result.no').count(), 1,
    `${key}: option ${wrong} was accepted as right, so quizCorrect: ${correct} in this lab's entry is stale`);
  assert.equal((await progress())[key], undefined, `${key}: a wrong answer must not complete the step`);
  await page.locator('.quiz input[type=radio]').nth(correct).check();
  await page.getByRole('button', { name: 'Check answer ▸', exact: true }).click();
  await page.locator('.quiz-result.ok').waitFor();
  assert.equal((await progress())[key], true, `${key}: the right answer completes the step`);
}

test('track5Labs21To24And26.browser.insertRunCmdVerifyAndQuizCompleteInRealBrowser', async () => {
  // A trip-wire, not a need: a `copilot` line would start a live Copilot SDK session, and no Track 5 Cmd sends one any more.
  // If one ever does, the stub answers it, records it, and the assertion below fails. Everything else goes to the real server.
  const stubbed = [];
  await page.route('**/api/terminal', async (route) => {
    const request = route.request().postDataJSON();
    if (request.mode === 'shell' && request.line.trim() === 'copilot') {
      stubbed.push(request.line);
      await route.fulfill({
        json: {
          blocks: [{ text: 'Starting GitHub Copilot session (live, via @github/copilot-sdk)…', tone: 'accent' }],
          mode: 'copilot',
        },
      });
      return;
    }
    await route.continue();
  });

  // Track 5's step total is read off the rendered rail, so a lab gaining a step never means editing this test.
  const track5Total = await railStepTotal(TRACK5_NUMBERS);

  for (const lab of TRACK5_LABS) {
    const bundleKey = lab.stepKeys[lab.bundleStepIdx];
    const quizKey = lab.stepKeys[lab.quizStepIdx];
    await openLab(lab.number);
    await page.locator('.rail-steps button').nth(lab.bundleStepIdx).click();
    assert.deepEqual(await location(), { labIdx: lab.number - 1, stepIdx: lab.bundleStepIdx });
    assert.equal(await page.locator('.rail-steps button').count(), lab.stepKeys.length,
      `Lab ${lab.number} keeps its ${lab.stepKeys.length} steps`);
    assert.equal(await page.locator('.manual .note').filter({ hasText: /^Privilege and admin boundary\./ }).isVisible(), true,
      `Lab ${lab.number}: Step 1 shows the privilege note`);

    // A step that keeps its bench cards in the optional drawer shows them only once the drawer is open.
    const drawers = page.locator('.manual details.bench-drawer');
    assert.ok(await drawers.count() <= 1, `Lab ${lab.number}: a step holds at most one bench drawer`);
    if (await drawers.count() === 1 && await drawers.first().getAttribute('open') === null) {
      await drawers.first().locator('summary').click();
    }

    // Verify fails with guidance until the cards are written.
    const verify = page.locator('.verify-card').getByRole('button', { name: 'Verify ▸', exact: true });
    await verify.click();
    await page.locator('.verify-msg.fail').waitFor();
    assert.match(await page.locator('.verify-msg.fail').innerText(), lab.verifyBefore);
    assert.equal((await progress())[bundleKey], undefined, `${bundleKey}: not verified before any card is written`);

    // Insert for me: every card writes exactly what it shows.
    for (const file of lab.files) {
      const card = fileCard(file);
      assert.equal(await card.count(), 1, `${file}: one card`);
      const shown = await card.locator('pre').innerText();
      await card.getByRole('button', { name: 'Insert for me ▸', exact: true }).click();
      await card.getByRole('button', { name: 'Written ✓', exact: true }).waitFor();
      assert.equal((await workspaceFile(file)).trimEnd(), shown.trimEnd(), `${file}: the saved file matches the card`);
    }

    // The Cmd: shown as typed, then run in the bench terminal. Clear the terminal first so this lab's
    // output is the only output on screen (earlier labs in this test already ran theirs).
    const cmd = page.locator('.manual .snippet').filter({
      has: page.getByRole('button', { name: 'Run it ▸', exact: true }),
    });
    assert.equal(await cmd.count(), 1, `Lab ${lab.number}: exactly one Cmd`);
    assert.equal(await cmd.locator('.snippet-head span').first().innerText(), lab.cmdLabel);
    // A Cmd that opens with `copilot` says it restarts a session that is already open.
    assert.equal((await cmd.locator('.snippet-head').innerText()).includes('restarts the session'), lab.restart === true);
    const shownLines = (await cmd.locator('pre').innerText()).split('\n');
    assert.deepEqual(shownLines.map((line) => line.replace(/^(\$|copilot>) /, '')), lab.cmdLines);
    await page.getByRole('button', { name: 'Terminal', exact: true }).click();
    await page.getByLabel('Terminal input').fill('clear');
    await page.getByLabel('Terminal input').press('Enter');
    await page.waitForFunction(() => document.querySelectorAll('.terminal .term-line, .terminal .term-cmd').length === 0);
    await cmd.getByRole('button', { name: 'Run it ▸', exact: true }).click();
    await page.locator('.terminal .term-line', { hasText: lab.output.at(-1) }).first().waitFor();
    assert.ok(await cmd.getByRole('button', { name: 'Run it ▸', exact: true }).isEnabled(), 'the Cmd is idle again once its lines finish');

    const typed = (await page.locator('.terminal .term-cmd').allInnerTexts()).map((line) => line.replace(/^(\$|copilot ❯)\s*/, ''));
    assert.deepEqual(typed, lab.cmdLines, `Lab ${lab.number}: the terminal ran each line, in order`);
    const terminal = squash(await page.locator('.terminal .term-scroll').innerText());
    for (const expected of lab.output) {
      assert.ok(terminal.includes(squash(expected)), `Lab ${lab.number}: terminal shows ${expected}\n${terminal}`);
    }
    assert.equal(await page.locator('.terminal .term-line.error').count(), 0, `Lab ${lab.number}: no error lines`);
    const unbadged = await page.locator('.terminal .term-line:not(:has(.sim-tag))').allInnerTexts();
    assert.deepEqual(unbadged.map(squash), lab.liveLines,
      `Lab ${lab.number}: every simulated line carries the SIM tag; only the live session lines do not`);

    // Verify now passes against the same files.
    await verify.click();
    await page.locator('.verify-msg.pass').waitFor();
    assert.match(await page.locator('.verify-msg.pass').innerText(), lab.verifyAfter);
    assert.equal((await progress())[bundleKey], true);
    await evidence(`Lab${lab.number}-studio-browser.png`);

    // Step 2: the quiz.
    await page.locator('.rail-steps button').nth(lab.quizStepIdx).click();
    assert.deepEqual(await location(), { labIdx: lab.number - 1, stepIdx: lab.quizStepIdx });
    await answerQuiz(quizKey, lab.quizCorrect);
  }

  assert.deepEqual(stubbed, [], 'no Track 5 Cmd starts a live session any more, so the stub was never used');
  const finished = await progress();
  for (const lab of TRACK5_LABS) {
    for (const key of [lab.stepKeys[lab.bundleStepIdx], lab.stepKeys[lab.quizStepIdx]]) {
      assert.equal(finished[key], true, `${key} is recorded as done`);
    }
  }
  // The Lab 23 run really parked on its gate on the server, and `resume` re-asked that gate: with no interactive terminal it
  // returned PAUSED, so the run is still paused and nothing was approved for the learner.
  assert.match(await workspaceFile('.specify/workflows/runs/7996baf9/state.json'), /"status": "paused"/);
  // Five labs each completed the two steps this test drives; Track 5's denominator is read off the rail.
  assert.equal((await page.locator('.rail-track-progress').allTextContents())[4], `10/${track5Total}`);
  // A lab's heading is done once every one of its steps is, so a lab with more steps than this test drives
  // is not counted: its other steps belong to that lab's own acceptance tests.
  const wholeLabs = TRACK5_LABS.filter((lab) => lab.stepKeys.every((key) => finished[key] === true));
  assert.equal(await page.locator('.rail-lab-head.done').count(), wholeLabs.length);
  await evidence('AC4-lab-studio-e2e.png');
});

// Lab 23's first step invites the learner to break the overlay (`on_reject: rework`). The bench's run and the step's Verify
// judge that one file with the same full check, so they must agree (resolve checks anchors only, so it passes the value),
// and inserting the card again must put the file back.
test('lab23Overlay.browser.reworkOnOneGateIsRefusedByTheBenchAndTheVerifierUntilTheCardIsInsertedAgain', async () => {
  const file = '.specify/workflows/overlays/speckit/contoso-stages.yml';
  await openLab(23);
  // The step keeps its card and Cmd in the optional bench drawer, which is closed until the learner opens it.
  const drawer = page.locator('.manual details.bench-drawer');
  if (await drawer.getAttribute('open') === null) await drawer.locator('summary').click();
  const card = fileCard(file);
  await card.getByRole('button', { name: 'Insert for me ▸', exact: true }).click();
  await card.getByRole('button', { name: 'Written ✓', exact: true }).waitFor();
  const original = await workspaceFile(file);

  // The learner changes the gate the run parks on, review-qa, which is the last one. The first gate still says retry.
  const retry = 'on_reject: retry';
  const lastGate = original.lastIndexOf(retry);
  assert.ok(lastGate > original.indexOf(retry), 'the card has two gates');
  const edited = `${original.slice(0, lastGate)}on_reject: rework${original.slice(lastGate + retry.length)}`;
  const saved = await context.request.put(`${base}/api/sandbox/file`, {
    headers: { Origin: base },
    data: { path: file, content: edited },
  });
  assert.equal(saved.status(), 200);

  // Resolve passes it (it checks anchors only, as real Spec Kit does) and prints its tick. Run refuses it and names the bad value
  // once, and no run is parked for status or resume to find: each of them reports the run as missing.
  await page.getByRole('button', { name: 'Terminal', exact: true }).click();
  const cmd = page.locator('.manual .snippet').filter({
    has: page.getByRole('button', { name: 'Run it ▸', exact: true }),
  });
  await cmd.getByRole('button', { name: 'Run it ▸', exact: true }).click();
  await page.waitForFunction(() => [...document.querySelectorAll('.terminal .term-line.error')]
    .filter((line) => line.textContent.includes("run '7996baf9' not found")).length === 2);
  assert.equal(await page.locator('.terminal .term-line', { hasText: '✓ Resolved speckit' }).count(), 1, 'resolve passes the rework value');
  assert.equal(await page.locator('.terminal .term-line.error', { hasText: "(found 'rework')" }).count(), 1, 'only run refuses it');
  assert.equal(await page.locator('.terminal .term-line', { hasText: 'Status: paused' }).count(), 0);
  const parked = await context.request.get(`${base}/api/sandbox/file`, {
    params: { path: '.specify/workflows/runs/7996baf9/state.json' },
  });
  assert.equal(parked.status(), 404, 'a refused run writes no state');

  // So the verifier refuses it too, for the same reason, and records nothing.
  const verify = page.locator('.verify-card').getByRole('button', { name: 'Verify ▸', exact: true });
  await verify.click();
  await page.locator('.verify-msg.fail').waitFor();
  assert.match(await page.locator('.verify-msg.fail').innerText(), /found 'rework'/);
  assert.equal((await progress())['lab23/overlay'], undefined, 'a refused overlay must not complete the step');

  // Insert the card again, as the step says, and the same Verify passes.
  const [rewrite] = await Promise.all([
    page.waitForResponse((response) => response.request().method() === 'PUT' && response.url().endsWith('/api/sandbox/file')),
    card.getByRole('button', { name: 'Written ✓', exact: true }).click(),
  ]);
  assert.equal(rewrite.status(), 200);
  assert.equal(await workspaceFile(file), original);
  await verify.click();
  await page.locator('.verify-msg.pass').waitFor();
  assert.match(await page.locator('.verify-msg.pass').innerText(), /Workflow overlay verified/);
  assert.equal((await progress())['lab23/overlay'], true);
});
