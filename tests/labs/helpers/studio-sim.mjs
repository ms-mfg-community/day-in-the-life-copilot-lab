// Anonymous browser helper for the Track 5 simulation acceptance tests (tests/labs/studio-sim-labNN.mjs).
//
//   import { startStudio, launchBrowser, openStep, watchBench, progress, shot } from './helpers/studio-sim.mjs';
//
//   const studio = await startStudio({ scratch });          // a built local studio, or STUDIO_URL when that is set
//   const browser = await launchBrowser();
//   const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
//   const page = await openStep(context, studio.base, { lab: 22, stepIdx: 1 });
//   const bench = watchBench(page);
//   ... drive the simulation ...
//   bench.assertNoBenchCalls();                              // it stayed in the browser
//   await shot(page, 'lab22-first-criterion.png');
//
// Everything here is signed out. A learner's place is seeded in the browser's own localStorage, nothing is ever signed
// in, and nothing is written to a studio that is not this process's own: with STUDIO_URL set, `hosted` is true, the
// sandbox is never reset, and `stop` does nothing. Skip a check that needs the bench terminal when `studio.hosted`.
//
// Local run (build first: cd lab-studio && npm run build):
//   LAB_STUDIO_QA_SCRATCH=<scratch dir> node --test --test-concurrency=1 tests/labs/studio-sim-labNN.mjs
// Hosted run: STUDIO_URL=https://... node --test tests/labs/studio-sim-labNN.mjs
// Playwright comes from node/ or LAB_STUDIO_QA_PLAYWRIGHT_MODULE. LAB_STUDIO_QA_BROWSER_CHANNEL picks chrome or msedge.
// LAB_STUDIO_QA_SCREENSHOT_DIR is where `shot` writes; without it `shot` does nothing.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const STUDIO = path.join(ROOT, 'lab-studio');
const require = createRequire(import.meta.url);
/** A cold tsx start of the studio server can take well over 30 seconds on a busy machine. */
const READY_TIMEOUT_MS = 90_000;
/** The requests that mean "this went to the bench": its terminal, its verifier, its sandbox and its Copilot session. */
const BENCH_PATH = /\/api\/(?:terminal|verify|copilot|sandbox\/)/;
/** The read-only listing the studio makes by itself as it opens, to fill its Files panel. */
const isTreeRead = (request) => request.method() === 'GET' && new URL(request.url()).pathname.endsWith('/api/sandbox/tree');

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

/** Poll `/api/health` until the studio answers, or the child exits, or the deadline passes. */
async function waitForHealth(base, server) {
  const deadline = Date.now() + READY_TIMEOUT_MS;
  while (Date.now() < deadline && server.exitCode === null) {
    try {
      const response = await fetch(`${base}/api/health`, { signal: AbortSignal.timeout(1_000) });
      if (response.ok) return true;
    } catch {
      // This is bounded startup polling, not an application failure being retried.
    }
    await delay(100);
  }
  return false;
}

/** Stop exactly this child process, by its own handle. Never a name-based kill. */
async function stopChild(server) {
  if (server.exitCode !== null || server.signalCode !== null) return;
  const exiting = once(server, 'exit');
  server.kill('SIGTERM');
  await exiting;
}

/** Keep the temp files the browser and the studio write inside the session scratch directory when there is one. */
function keepTempInScratch(scratch) {
  if (!scratch || !existsSync(scratch)) return;
  process.env.TEMP = scratch;
  process.env.TMP = scratch;
}

async function spawnStudio(scratch) {
  assert.ok(scratch && existsSync(scratch), 'startStudio needs the session scratch directory: pass { scratch } or set LAB_STUDIO_QA_SCRATCH');
  assert.ok(existsSync(path.join(STUDIO, 'client/dist/index.html')), 'Build Lab Studio before this check: cd lab-studio && npm run build');
  keepTempInScratch(scratch);
  const port = await availablePort();
  const base = `http://127.0.0.1:${port}`;
  const loader = require.resolve('tsx', { paths: [STUDIO] });
  const server = spawn(process.execPath, ['--import', pathToFileURL(loader).href, 'server/src/index.ts'], {
    cwd: STUDIO,
    env: {
      ...process.env,
      LAB_STUDIO_HOST: '127.0.0.1',
      LAB_STUDIO_MODE: 'local',
      LAB_STUDIO_PORT: String(port),
      LAB_STUDIO_SANDBOX: mkdtempSync(path.join(scratch, 'studio-sim-')),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  server.stdout.on('data', (chunk) => { output = output + String(chunk); });
  server.stderr.on('data', (chunk) => { output = output + String(chunk); });
  const studio = { base, hosted: false, stop: () => stopChild(server), output: () => output };
  if (!(await waitForHealth(base, server))) {
    await studio.stop();
    assert.fail(`Lab Studio did not become ready:\n${output}`);
  }
  return studio;
}

/**
 * The studio a test drives. With `STUDIO_URL` set it is that hosted studio: `{ base, hosted: true, stop }` where `stop`
 * does nothing. Otherwise it starts the built studio as a child process and returns `{ base, hosted: false, stop }`;
 * `stop` ends that child and nothing else. `output()` is what the local server has printed, for a failure message.
 */
export async function startStudio({ scratch = process.env.LAB_STUDIO_QA_SCRATCH } = {}) {
  const hostedUrl = process.env.STUDIO_URL;
  if (hostedUrl) return { base: hostedUrl.replace(/\/+$/, ''), hosted: true, stop: async () => {}, output: () => '' };
  return spawnStudio(scratch);
}

/**
 * Put a local studio's sandbox back to its template. A hosted studio is never reset, so this does nothing for one,
 * and a test can call it unconditionally.
 */
export async function resetSandbox(studio) {
  if (studio.hosted) return;
  const response = await fetch(`${studio.base}/api/sandbox/reset`, { method: 'POST', headers: { Origin: studio.base } });
  assert.equal(response.status, 200, 'the sandbox reset must succeed');
}

/** A headless Chromium from the Node track's Playwright, or from LAB_STUDIO_QA_PLAYWRIGHT_MODULE. Close it when done. */
export async function launchBrowser() {
  keepTempInScratch(process.env.LAB_STUDIO_QA_SCRATCH);
  let playwrightModule = process.env.LAB_STUDIO_QA_PLAYWRIGHT_MODULE;
  if (!playwrightModule) {
    try {
      playwrightModule = require.resolve('@playwright/test', { paths: [path.join(ROOT, 'node')] });
    } catch {
      assert.fail('Playwright was not found: install it under node/ or set LAB_STUDIO_QA_PLAYWRIGHT_MODULE to its index.js');
    }
  }
  const imported = await import(pathToFileURL(playwrightModule).href);
  const chromium = imported.chromium ?? imported.default?.chromium;
  assert.ok(chromium, 'The selected Playwright module must export chromium');
  return chromium.launch({
    headless: true,
    ...(process.env.LAB_STUDIO_QA_BROWSER_CHANNEL ? { channel: process.env.LAB_STUDIO_QA_BROWSER_CHANNEL } : {}),
  });
}

/**
 * Resolves once the studio's own start-up read of its sandbox tree has finished, answered or failed. Start listening before
 * the page navigates, so the read cannot be missed.
 */
function startUpReadSettled(page) {
  return new Promise((resolve) => {
    const settled = (request) => {
      if (!isTreeRead(request)) return;
      page.off('requestfinished', settled);
      page.off('requestfailed', settled);
      resolve();
    };
    page.on('requestfinished', settled);
    page.on('requestfailed', settled);
  });
}

/** `promise`, or a rejection carrying `message` when it has not settled within `ms`. The timer never outlives the wait. */
async function within(promise, ms, message) {
  const timer = new AbortController();
  try {
    return await Promise.race([promise, delay(ms, undefined, { signal: timer.signal }).then(() => { throw new Error(message); })]);
  } finally {
    timer.abort();
  }
}

/**
 * A new page in `context`, already on lab number `lab` (1 to 27), step index `stepIdx` (0 is the first step).
 * The place is written to localStorage by an init script before the page loads, so the studio opens straight onto the
 * step, signed out. The seed is applied once per page: a reload keeps wherever the learner went next.
 * It returns once the step is on screen and, on a local studio, once the studio has finished reading its sandbox tree,
 * which it does once as it opens, so a `watchBench(page)` made after this sees only what the learner and the simulation do.
 * A hosted studio (STUDIO_URL) makes no such read for a signed-out visitor: its shell reads the tree only once a signed-in
 * learner's workspace is ready, so against one this returns as soon as the step is on screen.
 * `timeout` (milliseconds) is how long to wait for each: the step heading, then that read.
 */
export async function openStep(context, base, { lab, stepIdx, timeout = 15_000 }) {
  assert.ok(Number.isInteger(lab) && lab >= 1, `lab is a lab number such as 22, not ${lab}`);
  assert.ok(Number.isInteger(stepIdx) && stepIdx >= 0, `stepIdx is a zero-based step index, not ${stepIdx}`);
  const page = await context.newPage();
  const startUpRead = process.env.STUDIO_URL ? undefined : startUpReadSettled(page);
  await page.addInitScript((location) => {
    if (sessionStorage.getItem('lab-studio-sim-seeded')) return;
    sessionStorage.setItem('lab-studio-sim-seeded', '1');
    localStorage.setItem('lab-studio-location', JSON.stringify(location));
  }, { labIdx: lab - 1, stepIdx });
  await page.goto(base);
  try {
    await page.locator('.manual h1').waitFor({ timeout });
  } catch (error) {
    throw new Error(`Lab ${lab} step ${stepIdx} did not render a step heading. Is that lab and step index real? ${error.message}`);
  }
  if (startUpRead) {
    await within(startUpRead, timeout, `Lab ${lab} step ${stepIdx} rendered, but the studio did not finish reading its sandbox tree within ${timeout} ms.`);
  }
  return page;
}

function bodyOf(request) {
  try {
    return request.postDataJSON() ?? undefined;
  } catch {
    return undefined;
  }
}

/**
 * Record every request the page makes to the bench: `/api/terminal`, `/api/verify`, `/api/sandbox/` and `/api/copilot`.
 * `calls` is the live list, each `{ method, path, body, boot }`. `boot` marks the one request the studio makes by itself
 * each time it opens: the `GET /api/sandbox/tree` that fills its Files panel, the first after a new document loads in
 * the main frame. It is recorded but is not the simulation's doing; any other tree read, such as a Files panel
 * refreshed after a click, is. Attach the watcher after `openStep`, which waits out the first such read; a reload with
 * the watcher attached brings its own. `terminalLines()` is each terminal line sent, in order. `assertNoBenchCalls()`
 * fails if anything but a boot read reached the bench, which proves a simulation stayed in the browser.
 */
export function watchBench(page) {
  const calls = [];
  let opening = false;
  page.on('request', (request) => {
    const { pathname } = new URL(request.url());
    const isBench = BENCH_PATH.test(pathname);
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) opening = !isBench;
    if (!isBench) return;
    const boot = opening && !request.isNavigationRequest() && isTreeRead(request);
    if (boot) opening = false;
    calls.push({ method: request.method(), path: pathname, body: bodyOf(request), boot });
  });
  return {
    calls,
    terminalLines: () => calls.filter((call) => call.path.endsWith('/api/terminal')).map((call) => call.body?.line),
    assertNoBenchCalls() {
      const reached = calls.filter((call) => !call.boot).map((call) => `${call.method} ${call.path}`);
      assert.deepEqual(reached, [], 'the simulation must stay in the browser, but it reached the bench');
    },
  };
}

/** The studio's saved progress, `{ 'labNN/step': true }`, read from the page's localStorage. */
export async function progress(page) {
  return page.evaluate(() => JSON.parse(localStorage.getItem('lab-studio-progress') ?? '{}'));
}

/**
 * Save a screenshot of the page as `name` (a `.png` is added when missing) in LAB_STUDIO_QA_SCREENSHOT_DIR, and return
 * its path. With that variable unset it saves nothing and returns undefined. Animations are settled first.
 */
export async function shot(page, name) {
  const directory = process.env.LAB_STUDIO_QA_SCREENSHOT_DIR;
  if (!directory) return undefined;
  mkdirSync(directory, { recursive: true });
  const base = path.basename(name);
  const file = path.join(directory, base.endsWith('.png') ? base : `${base}.png`);
  await page.screenshot({ path: file, fullPage: true, animations: 'disabled' });
  return file;
}
