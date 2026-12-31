// Lab 25 acceptance tests: the KQL preset console (A1) and the honest label on the schematic (A2).
// Build first: cd lab-studio && npm run build
// Run: LAB_STUDIO_QA_SCRATCH=<scratch dir> node --test --test-concurrency=1 tests/labs/studio-sim-lab25.mjs
// Playwright comes from node/ or LAB_STUDIO_QA_PLAYWRIGHT_MODULE; LAB_STUDIO_QA_SCREENSHOT_DIR is where each criterion's screenshot goes.
// With STUDIO_URL set the same file runs against that studio. Every test is signed out and asserts that no request reached the
// bench. Nothing here needs the bench terminal, so nothing is skipped against a hosted studio. The numbers are cross-checked
// against the real offline CLI (labs/fixtures/lab25/lab25.mjs), which this checkout always has, whichever studio is under test.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { after, afterEach, before, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { launchBrowser, openStep, progress, shot, startStudio, watchBench } from './helpers/studio-sim.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const CLI = path.join(ROOT, 'labs/fixtures/lab25/lab25.mjs');
const STEP = 'lab25/kql';
const QA_KEY = '001-enrollment-cap/qa-review/-/3f9a2c1e';
const REWORK_KEY = '001-enrollment-cap/rework/T013/3f9a2c1e';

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
  context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
});

afterEach(async () => {
  if (context) await context.close();
});

/** What the real offline CLI prints for a query, as rows: the oracle the console is held to. */
const cli = (...args) => JSON.parse(execFileSync(process.execPath, [CLI, ...args, '--json'], { cwd: ROOT, encoding: 'utf8' }));
const oneDecimal = (value) => (value === 0 ? '0' : Number(value).toFixed(1));

const openKql = () => openStep(context, studio.base, { lab: 25, stepIdx: 1 });
const openTelemetry = () => openStep(context, studio.base, { lab: 25, stepIdx: 0 });
const frame = (page) => page.locator('.sim-frame');
const button = (page, name) => frame(page).getByRole('button', { name, exact: true });
const pressed = async (page, name) => (await button(page, name).getAttribute('aria-pressed')) === 'true';
const results = (page) => page.locator('[data-qc="results"]');

/** Pick a preset and run it, the way a learner does. */
async function run(page, preset) {
  await button(page, preset).click();
  await button(page, 'Run preset').click();
  await results(page).locator(`[data-qc-view="${preset}"]`).waitFor();
}

/** What the live region has said, once its clear-then-set gap has passed. */
const announced = async (page) => {
  await page.waitForFunction(() => (document.querySelector('.sim-frame .sim-live')?.textContent ?? '') !== '');
  return page.locator('.sim-frame .sim-live').textContent();
};

/** The text of a result grid's rows, as plain data: [[cells of row 1], [cells of row 2], ...]. */
const gridRows = (page, selector = '[data-qc="grid"]') =>
  page.locator(`${selector} tbody tr`).evaluateAll((rows) => rows.map((row) => [...row.children].map((cell) => cell.textContent.trim())));

/** The timeline rows in the page: { kind, joined, selected, key, text }, in document order, closed drawer included (textContent reads rows a closed drawer hides). */
const records = (page) =>
  page.locator('li.qc-row').evaluateAll((rows) =>
    rows.map((row) => ({
      kind: row.dataset.kind,
      joined: row.dataset.joined,
      selected: row.dataset.selected,
      key: row.dataset.key,
      text: row.textContent.replace(/\s+/g, ' ').trim(),
    })),
  );

const openEarlier = async (page) => {
  await results(page).locator('details.kit-drawer > summary').click();
};

/** Bring `locator` to the top of the manual column first, so the screenshot shows what the criterion is about: the studio scrolls inside its manual, not the page. */
const shotAt = async (page, locator, name) => {
  await locator.evaluate((element) => element.scrollIntoView({ block: 'start' }));
  return shot(page, name);
};
const shotResults = (page, name) => shotAt(page, results(page), name);

// ── A1: the KQL preset console ────────────────────────────────────────────────

test('A1.1 cost-double-count computes the 2x trap: 113.2 and 226.4 in the baseline, 139.8 and 279.7 after', async () => {
  const page = await openKql();
  const bench = watchBench(page);

  await run(page, 'cost-double-count');
  const shown = await gridRows(page);
  const real = cli('query', 'cost-double-count');

  assert.deepEqual(shown, [
    ['baseline', '113.2', '226.4', '2×'],
    ['after', '139.8', '279.7', '2×'],
  ]);
  assert.deepEqual(
    shown,
    real.map((row) => [row.Window, oneDecimal(row.RootOnlyAiu), oneDecimal(row.AllSpansAiu), `${row.Overcount}×`]),
    'the grid is the real mirror\'s rows, to one decimal',
  );
  assert.deepEqual(real.map((row) => [row.RootOnlyAiu, row.AllSpansAiu]), [[113.221, 226.442], [139.846, 279.692]], 'the fixture gives three decimals');
  assert.equal(await page.locator('.sim-frame .sim-chip').count(), 0, 'running a preset completes nothing');
  bench.assertNoBenchCalls();
  await shotResults(page, 'lab25-A1-1-cost-double-count-grid.png');
});

test('A1.1a Root only and All spans change which rows contribute, and the grid itself does not move', async () => {
  const page = await openKql();
  const bench = watchBench(page);
  await run(page, 'cost-double-count');
  const grid = await gridRows(page);
  const summed = () => page.locator('[data-qc="summed"] td').evaluateAll((cells) => cells.map((cell) => cell.innerText.replace(/\s+/g, ' ').trim()));
  const counted = () =>
    page.locator('[data-qc="breakdown"] tbody tr').evaluateAll((rows) => Object.fromEntries(rows.map((row) => [row.dataset.span, row.dataset.counted])));

  assert.equal(await pressed(page, 'Root only'), true);
  assert.deepEqual(await summed(), ['38 of 264 113.2', '30 of 200 139.8']);
  assert.deepEqual(await counted(), { invoke_agent: 'all', chat: 'none', execute_tool: 'none', permission: 'none' });
  await shotResults(page, 'lab25-A1-1a-root-only.png');

  await button(page, 'All spans').click();

  assert.equal(await pressed(page, 'All spans'), true);
  assert.equal(await pressed(page, 'Root only'), false);
  assert.deepEqual(await summed(), ['264 of 264 226.4', '200 of 200 279.7']);
  assert.deepEqual(await counted(), { invoke_agent: 'all', chat: 'all', execute_tool: 'all', permission: 'all' });
  assert.deepEqual(await gridRows(page), grid, 'the query\'s rows do not change with the switch');
  assert.match(await page.locator('[data-qc="why"]').innerText(), /Each chat row repeats AIC its root already totals: 100 rows carrying 113\.2 AIC in the baseline\. All spans counts it twice\./);
  assert.match(await announced(page), /Summing all spans: baseline 226\.4 AIC from 264 of 264 rows, after 279\.7 AIC from 200 of 200 rows\./);
  bench.assertNoBenchCalls();
  await shotResults(page, 'lab25-A1-1a-all-spans.png');

  await button(page, 'Root only').click();
  assert.deepEqual(await summed(), ['38 of 264 113.2', '30 of 200 139.8'], 'and back');
});

test('A1.1b the breakdown shows chat spans carrying the same AIC as the roots: where the double count comes from', async () => {
  const page = await openKql();
  const bench = watchBench(page);
  await run(page, 'cost-double-count');

  const lines = await page.locator('[data-qc="breakdown"] tbody tr').evaluateAll((rows) =>
    rows.map((row) => [row.dataset.span, ...[...row.querySelectorAll('td')].map((cell) => cell.innerText.replace(/\s+/g, ' ').trim())]),
  );

  assert.deepEqual(lines, [
    ['invoke_agent', '38 113.2', '30 139.8'],
    ['chat', '100 113.2', '72 139.8'],
    ['execute_tool', '88 0', '68 0'],
    ['permission', '38 0', '30 0'],
  ]);
  bench.assertNoBenchCalls();
});

test('A1.2 provenance for 001-enrollment-cap shows the reject on an earlier revision, the rework/T013 stage and the later approve in time order', async () => {
  const page = await openKql();
  const bench = watchBench(page);

  await run(page, 'provenance');
  const rows = await records(page);
  const reject = rows.findIndex((row) => row.text.includes('review-qa reject via pr-review'));
  const rework = rows.findIndex((row) => row.text.includes('rework qa-review -> rework [implementation]'));
  const approve = rows.findIndex((row) => row.text.includes('review-qa approve via pr-review'));

  assert.ok(reject >= 0 && rework > reject && approve > rework, 'reject, then rework, then approve');
  assert.match(rows[reject].text, /casey-qa faaa7b7b3b recorded artifact earlier revision$/);
  assert.match(rows[rework].text, /^\d\d:\d\d stage rework\/T013 rework qa-review -> rework \[implementation\] casey-qa$/);
  assert.match(rows[approve].text, /casey-qa 56972dda5f recorded artifact latest revision$/);
  assert.equal(rows[reject].key, QA_KEY);
  assert.equal(rows[approve].key, QA_KEY);
  assert.equal(rows[rework].key, REWORK_KEY);
  bench.assertNoBenchCalls();
  await shotResults(page, 'lab25-A1-2-provenance-qa-story.png');
});

test('A1.2a the timeline is the whole union: 24 records, 17 of them in a drawer, in the order the offline CLI prints', async () => {
  const page = await openKql();
  const bench = watchBench(page);
  await run(page, 'provenance');
  const visible = await page.locator('li.qc-row:visible').count();

  await openEarlier(page);
  const rows = await records(page);
  const real = cli('provenance', '001-enrollment-cap');

  assert.equal(visible, 7, 'the timeline opens on the QA story');
  assert.equal(rows.length, 24);
  assert.equal(rows.length, real.length, 'as many records as the real union');
  assert.deepEqual(
    rows.map((row) => row.kind),
    real.map((row) => row.Kind),
    'the same kinds in the same order',
  );
  assert.deepEqual(
    rows.map((row) => row.key),
    real.map((row) => row.CorrelationKey),
    'under the same keys',
  );
  assert.equal(await page.locator('[data-qc="union-note"]').innerText(), 'The canonical query is a union grouped by CorrelationKey, not a four-way join.');
  bench.assertNoBenchCalls();
  await shotResults(page, 'lab25-A1-2a-earlier-records-open.png');
});

test('A1.2b the CLI says the same about the revisions: the first qa-review.md SHA is an earlier revision', async () => {
  const real = cli('provenance', '001-enrollment-cap');
  const qaStages = real.filter((row) => row.Kind === 'stage' && row.Artifact.endsWith('qa-review.md'));

  assert.deepEqual(qaStages.map((row) => [row.ArtifactSha.slice(0, 10), row.Verified.replace(/ \(.*/, '')]), [
    ['faaa7b7b3b', 'earlier revision'],
    ['56972dda5f', 'matches working tree'],
  ]);
});

test('A1.2c selecting the QA key highlights its stage records, its approvals and its sessions group, and ArtifactSha tells the rounds apart', async () => {
  const page = await openKql();
  const bench = watchBench(page);
  await run(page, 'provenance');

  await button(page, QA_KEY).click();
  const rows = await records(page);
  const highlighted = rows.filter((row) => row.selected === 'true');

  assert.equal(await pressed(page, QA_KEY), true);
  assert.deepEqual(highlighted.map((row) => row.kind), ['sessions', 'stage', 'approval', 'stage', 'approval']);
  assert.ok(highlighted.every((row) => row.key === QA_KEY));
  assert.deepEqual(highlighted.filter((row) => row.kind !== 'sessions').map((row) => row.text.match(/[0-9a-f]{10}/)[0]), ['faaa7b7b3b', 'faaa7b7b3b', '56972dda5f', '56972dda5f'], 'two rounds, two SHAs');
  assert.equal(rows.filter((row) => row.text.includes('rework/T013')).every((row) => row.selected === 'false'), true, 'the rework has a key of its own');
  assert.equal(await page.locator('li.qc-row[aria-current="true"]').count(), 5, 'a screen reader is told which rows are the key\'s');
  assert.match(await page.locator('[data-qc="evidence-key"]').innerText(), new RegExp(`^Key ${QA_KEY}`));
  assert.match(await page.locator('[data-qc="evidence-revision"]').innerText(), /^faaa7b7b3b is an earlier revision: qa-review\.md changed since\.$/);
  assert.match(await announced(page), new RegExp(`Highlighting ${QA_KEY}: 2 stage records, 2 approvals, 1 sessions group\\.`));
  bench.assertNoBenchCalls();
  await shotResults(page, 'lab25-A1-2c-qa-key-highlighted.png');

  await button(page, QA_KEY).click();
  assert.equal(await page.locator('li.qc-row[data-selected="true"]').count(), 0, 'selecting it again clears the highlight');
});

test('A1.2d the run log says paused, which is logged for a reject and for a plain pause, so it proves no verdict', async () => {
  const page = await openKql();
  const bench = watchBench(page);
  await run(page, 'provenance');
  await button(page, QA_KEY).click();

  const log = await page.locator('[data-qc="evidence-log"]').innerText();

  assert.equal(log.replace(/\s+/g, ' '), 'Run log 09-02, review-qa: paused 06:27, then completed 10:48. paused is logged for a reject and a plain pause: it proves no verdict.');
  const reject = (await records(page)).find((row) => row.text.includes('review-qa reject'));
  assert.match(reject.text, /^06:27 /, 'the paused attempt ended at the minute of the reject');
  bench.assertNoBenchCalls();
});

test('A1.3 hiding the span key turns the sessions rows into unjoined session telemetry and leaves the reject and the approve', async () => {
  const page = await openKql();
  const bench = watchBench(page);
  await run(page, 'provenance');
  await button(page, QA_KEY).click();

  await button(page, 'Hide the span key').click();
  const rows = await records(page);
  const sessions = rows.filter((row) => row.kind === 'sessions');

  assert.equal(await pressed(page, 'Hide the span key'), true);
  assert.equal(sessions.length, 8);
  assert.ok(sessions.every((row) => row.joined === 'false' && row.key === '' && row.text.includes('unjoined session telemetry')));
  assert.deepEqual(rows.filter((row) => row.kind === 'approval' && row.text.includes('review-qa')).map((row) => row.text.match(/review-qa (reject|approve) via pr-review/)[0]), [
    'review-qa reject via pr-review',
    'review-qa approve via pr-review',
  ]);
  assert.deepEqual(rows.filter((row) => row.selected === 'true').map((row) => row.kind), ['stage', 'approval', 'stage', 'approval'], 'no sessions row belongs to the key now');
  assert.equal(await page.locator('[data-qc="hidden-note"]').innerText(), 'No span key: sessions join nothing.');
  assert.match(await announced(page), /Span key hidden\. 8 sessions rows read unjoined session telemetry; approvals stay\./);
  bench.assertNoBenchCalls();
  await shotResults(page, 'lab25-A1-3-span-key-hidden.png');

  await button(page, 'Hide the span key').click();
  assert.equal((await records(page)).filter((row) => row.kind === 'sessions' && row.joined === 'true').length, 8, 'restoring the key joins them again');
});

test('A1.3a rerunning after hiding the key keeps the sessions unjoined and the durable records the same', async () => {
  const page = await openKql();
  const bench = watchBench(page);
  await run(page, 'provenance');
  const joined = (await records(page)).filter((row) => row.kind !== 'sessions').map((row) => row.text);

  await button(page, 'Hide the span key').click();
  await button(page, 'Run preset').click();
  const rows = await records(page);

  assert.deepEqual(rows.filter((row) => row.kind !== 'sessions').map((row) => row.text), joined);
  assert.equal(rows.filter((row) => row.kind === 'sessions' && row.text.includes('unjoined session telemetry')).length, 8);
  bench.assertNoBenchCalls();
});

test('A1.4 reject-rate shows review-qa 5/9 (0.556) in the baseline and 1/5 (0.2) after', async () => {
  const page = await openKql();
  const bench = watchBench(page);

  await run(page, 'reject-rate');
  const qa = await page.locator('tr[data-gate="review-qa"]').evaluateAll((rows) =>
    rows.map((row) => [row.dataset.window, row.querySelector('[data-col="rejects"]').textContent, row.querySelector('[data-col="decisions"]').textContent, row.querySelector('[data-col="rate"]').textContent]),
  );
  const real = cli('query', 'reject-rate').filter((row) => row.Gate === 'review-qa');

  assert.deepEqual(qa, [['baseline', '5', '9', '0.556'], ['after', '1', '5', '0.2']]);
  assert.deepEqual(qa, real.map((row) => [row.Window, String(row.Rejects), String(row.Decisions), String(row.RejectRate)]));
  assert.equal(await page.locator('[data-qc="qa-line"]').innerText(), 'review-qa rejected 5/9 (0.556) in the baseline and 1/5 (0.2) after.');
  assert.equal(await page.locator('tr[data-gate]').count(), cli('query', 'reject-rate').length, 'every gate the real query returns');
  assert.match(await announced(page), /reject-rate ran\. review-qa rejected 5 of 9 \(0\.556\) in the baseline and 1 of 5 \(0\.2\) after\./);
  bench.assertNoBenchCalls();
  await shotResults(page, 'lab25-A1-4-reject-rate.png');
});

test('A1.4a cost-per-task runs too, and gives the real mirror\'s tasks and percentiles to one decimal', async () => {
  const page = await openKql();
  const bench = watchBench(page);

  await run(page, 'cost-per-task');
  const shown = await gridRows(page);
  const real = cli('query', 'cost-per-task');

  assert.deepEqual(shown, real.map((row) => [row.Window, String(row.Tasks), oneDecimal(row.P50Aiu), oneDecimal(row.P95Aiu), oneDecimal(row.MaxAiu)]));
  assert.deepEqual(shown, [['baseline', '16', '4.8', '8.6', '8.6'], ['after', '16', '5.9', '21.4', '21.4']]);
  bench.assertNoBenchCalls();
  await shotResults(page, 'lab25-A1-4a-cost-per-task.png');
});

test('A1.5 the console shows the canonical KQL of each preset, verbatim, in a drawer that starts closed', async () => {
  const page = await openKql();
  const bench = watchBench(page);
  const drawer = frame(page).locator('details.kit-drawer').first();
  assert.equal(await drawer.getAttribute('open'), null, 'closed at first');

  const seen = {};
  for (const id of ['cost-double-count', 'provenance', 'reject-rate', 'cost-per-task']) {
    await button(page, id).click();
    seen[id] = await page.locator('[data-qc="kql"]').evaluate((pre) => pre.textContent);
  }
  await drawer.locator('summary').click();

  assert.match(seen['cost-double-count'], /^\/\/ id: cost-double-count\n/);
  assert.match(seen['cost-double-count'], /RootOnlyAiu = sumif\(NanoAiu, SpanName == "invoke_agent" and isempty\(ParentSpanId\)\) \/ 1e9,/);
  assert.match(seen.provenance, /^\/\/ id: provenance\n[\s\S]*\| sort by Time asc, Kind asc\n$/);
  assert.match(seen['reject-rate'], /Rejects = countif\(Verdict == "reject"\)/);
  assert.match(seen['cost-per-task'], /P95Aiu = percentile\(TaskAiu, 95\)/);
  assert.equal(await drawer.getAttribute('open') !== null, true);
  assert.match(await drawer.locator('summary').innerText(), /^Canonical KQL \(cost-per-task\.kql\)$/);
  assert.match(await drawer.locator('.qc-foot').innerText(), /node labs\/fixtures\/lab25\/lab25\.mjs query cost-per-task/);
  bench.assertNoBenchCalls();
  await shotAt(page, frame(page), 'lab25-A1-5-canonical-kql.png');
});

test('A1.6 picking another preset clears the rows until it is run, and Run preset runs the one in view', async () => {
  const page = await openKql();
  const bench = watchBench(page);
  await run(page, 'cost-double-count');

  await button(page, 'reject-rate').click();

  assert.equal(await results(page).getAttribute('data-state'), 'empty');
  assert.equal(await page.locator('.qc-empty').innerText(), 'Run the preset to see its rows.');
  assert.equal(await page.locator('[data-qc-view]').count(), 0, 'no stale rows under the wrong query');
  assert.match(await announced(page), /reject-rate selected\. Results cleared\. Run preset to see its rows\./);
  await button(page, 'Run preset').click();
  assert.equal(await results(page).getAttribute('data-preset'), 'reject-rate');
  bench.assertNoBenchCalls();
});

test('A1.7 the console is operable by keyboard alone, and each result is announced', async () => {
  const page = await openKql();
  const bench = watchBench(page);

  await button(page, 'cost-double-count').focus();
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'provenance');
  await page.keyboard.press('Enter');
  assert.equal(await pressed(page, 'provenance'), true);
  assert.match(await announced(page), /provenance selected\. Run preset to see its rows\./);

  await page.keyboard.press('Tab'); // reject-rate
  await page.keyboard.press('Tab'); // cost-per-task
  await page.keyboard.press('Tab'); // the closed KQL drawer's summary
  assert.equal(await page.evaluate(() => document.activeElement?.tagName), 'SUMMARY');
  await page.keyboard.press('Tab'); // Run preset
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Run preset');
  await page.keyboard.press('Space');
  await results(page).locator('[data-qc-view="provenance"]').waitFor();
  assert.match(await announced(page), /provenance ran for 001-enrollment-cap: 24 records, 11 stage, 5 approvals, 8 sessions groups\./);

  await page.keyboard.press('Tab'); // the first key
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-pressed')), 'false');
  for (let i = 0; i < 8; i += 1) await page.keyboard.press('Tab'); // up to the 9th key, qa-review
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), QA_KEY);
  await page.keyboard.press('Enter');
  assert.equal(await pressed(page, QA_KEY), true);
  assert.equal(await page.locator('li.qc-row[data-selected="true"]').count(), 5);
  assert.equal(await page.locator('.sim-frame .sim-live').getAttribute('aria-live'), 'polite');
  await page.keyboard.press('Tab'); // rework/T013
  await page.keyboard.press('Tab'); // Hide the span key
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Hide the span key');
  await page.keyboard.press('Space');
  assert.equal(await page.locator('li.qc-row[data-joined="false"]').count(), 8);
  bench.assertNoBenchCalls();
  await shotResults(page, 'lab25-A1-7-keyboard-only.png');
});

test('A1.8 every control has a focus ring a keyboard user can see', async () => {
  const page = await openKql();
  const bench = watchBench(page);
  await run(page, 'provenance');

  const rings = [];
  await button(page, 'cost-double-count').focus();
  for (let i = 0; i < 16; i += 1) {
    await page.keyboard.press('Tab');
    rings.push(await page.evaluate(() => {
      const el = document.activeElement;
      const style = el ? getComputedStyle(el) : null;
      return { tag: el?.tagName, outline: style?.outlineStyle, width: parseFloat(style?.outlineWidth ?? '0') };
    }));
  }

  const controls = rings.filter((ring) => ring.tag === 'BUTTON');
  assert.ok(controls.length >= 12);
  assert.deepEqual(controls.filter((ring) => ring.outline === 'none' || ring.width < 2), []);
  bench.assertNoBenchCalls();
});

test('A1.9 a pressed toggle is a shape as well as a colour: aria-pressed, a darker fill and a dot', async () => {
  const page = await openKql();
  const bench = watchBench(page);

  const on = button(page, 'cost-double-count');
  const off = button(page, 'provenance');
  const look = (locator) => locator.evaluate((el) => ({ pressed: el.getAttribute('aria-pressed'), background: getComputedStyle(el).backgroundColor, dot: getComputedStyle(el, '::before').content }));

  const [pressedLook, plainLook] = [await look(on), await look(off)];

  assert.equal(pressedLook.pressed, 'true');
  assert.equal(plainLook.pressed, 'false');
  assert.notEqual(pressedLook.background, plainLook.background);
  assert.match(pressedLook.dot, /●/);
  assert.ok(plainLook.dot === 'none' || plainLook.dot === 'normal');
  bench.assertNoBenchCalls();
});

test('A1.10 Reset starts the console over and keeps the step\'s progress', async () => {
  const page = await openKql();
  const bench = watchBench(page);
  await run(page, 'provenance');
  await button(page, QA_KEY).click();
  await button(page, 'Hide the span key').click();
  await page.evaluate(() => localStorage.setItem('lab-studio-progress', JSON.stringify({ 'lab25/kql': true })));

  await frame(page).getByRole('button', { name: 'Reset ↺' }).click();

  assert.equal(await pressed(page, 'cost-double-count'), true);
  assert.equal(await results(page).getAttribute('data-state'), 'empty');
  assert.deepEqual(await progress(page), { 'lab25/kql': true }, 'Reset never removes progress');
  assert.match(await announced(page), /Simulation reset\./);
  await run(page, 'provenance');
  assert.equal(await page.locator('li.qc-row[data-selected="true"]').count(), 0, 'the highlight did not survive Reset');
  assert.equal(await page.locator('li.qc-row[data-joined="false"]').count(), 0, 'nor did the hidden key');
  bench.assertNoBenchCalls();
});

test('A1.11 the quiz asks what proves a QA rejection, and the step completes by the quiz alone', async () => {
  const page = await openKql();
  const bench = watchBench(page);

  const options = await page.locator('.quiz label span').allInnerTexts();
  assert.deepEqual(options, [
    'A sessions row: 2 sessions and 3.595 AIC',
    'The run log: review-qa finished with status paused',
    'An approval row: review-qa reject on a recorded SHA',
  ]);
  assert.equal(await page.locator('.quiz-q').innerText(), 'With the span key hidden, which record still proves Casey rejected QA?');
  assert.equal(await page.locator('.verify-card').count(), 0, 'a quiz step has no completion card');

  await page.locator('.quiz input[type=radio]').nth(1).check();
  await page.getByRole('button', { name: 'Check answer ▸', exact: true }).click();
  await page.locator('.quiz-result.no').waitFor();
  assert.deepEqual(await progress(page), {}, 'the paused run log does not complete the step');

  await page.locator('.quiz input[type=radio]').nth(0).check();
  await page.getByRole('button', { name: 'Check answer ▸', exact: true }).click();
  await page.locator('.quiz-result.no').waitFor();
  assert.deepEqual(await progress(page), {}, 'nor does a sessions row');

  await page.locator('.quiz input[type=radio]').nth(2).check();
  await page.getByRole('button', { name: 'Check answer ▸', exact: true }).click();
  await page.locator('.quiz-result.ok').waitFor();

  assert.equal((await progress(page))[STEP], true);
  assert.match(await page.locator('.quiz-result.ok').innerText(), /The approval of record proves it/);
  assert.equal(await page.locator('.sim-frame .sim-chip').count(), 0, 'the console completes nothing itself');
  assert.equal(bench.calls.filter((call) => call.path.endsWith('/api/verify')).length, 0, 'the step completed without a verify call');
  bench.assertNoBenchCalls();
  await shotAt(page, page.locator('.quiz'), 'lab25-A1-11-quiz-complete.png');
});

test('A1.12 nothing animates, with or without a preference for reduced motion', async () => {
  for (const reducedMotion of ['no-preference', 'reduce']) {
    await context.close();
    context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion });
    const page = await openKql();
    const bench = watchBench(page);
    await run(page, 'cost-double-count');
    await button(page, 'All spans').click();
    await run(page, 'provenance');
    await button(page, QA_KEY).click();
    await button(page, 'Hide the span key').click();
    const running = await page.evaluate(() =>
      document.getAnimations().filter((animation) => animation.effect?.target?.closest?.('.sim-frame')).length);
    assert.equal(running, 0, `no animation runs in the console (${reducedMotion})`);
    bench.assertNoBenchCalls();
  }
});

test('A1.13 the console has no horizontal overflow at the manual column or at 390 by 844', async () => {
  const overflow = (page) =>
    page.evaluate(() => ({
      page: document.documentElement.scrollWidth - window.innerWidth,
      parts: ['.sim-frame', '.sim-frame .qc', '.qc-results', '.qc-view', '.qc-timeline', '.qc-grid', '.qc-evidence', '.qc-kql']
        .filter((selector) => [...document.querySelectorAll(selector)].some((element) => element.scrollWidth > element.clientWidth + 1)),
    }));
  for (const { width, height, label } of [{ width: 1240, height: 900, label: 'manual-column' }, { width: 390, height: 844, label: '390x844' }]) {
    await context.close();
    context = await browser.newContext({ viewport: { width, height } });
    const page = await openKql();
    const bench = watchBench(page);
    const states = [];
    await frame(page).locator('details.kit-drawer > summary').first().click();
    states.push(await overflow(page));
    await run(page, 'cost-double-count');
    await button(page, 'All spans').click();
    states.push(await overflow(page));
    await run(page, 'reject-rate');
    states.push(await overflow(page));
    await run(page, 'cost-per-task');
    states.push(await overflow(page));
    const cellDisplay = await page.evaluate(() => getComputedStyle(document.querySelector('.qc-grid td')).display);
    assert.equal(cellDisplay, label === '390x844' ? 'flex' : 'table-cell', `${label}: rows stack into cards only where the column is narrow`);
    await run(page, 'provenance');
    await openEarlier(page);
    await button(page, QA_KEY).click();
    states.push(await overflow(page));
    await button(page, 'Hide the span key').click();
    states.push(await overflow(page));

    assert.deepEqual(states.map((state) => state.parts), states.map(() => []), `no part of the console overflows (${label})`);
    assert.deepEqual(states.map((state) => state.page), states.map(() => 0), `the page does not scroll sideways (${label})`);
    const box = await page.locator('.sim-frame').boundingBox();
    if (label === 'manual-column') assert.ok(box.width >= 440 && box.width <= 470, `the frame is about the 454 px column: ${box.width}`);
    bench.assertNoBenchCalls();
    await shotResults(page, `lab25-A1-13-no-overflow-${label}.png`);
  }
});

/**
 * The words a learner sees in the console and the quiz before opening anything: their innerText as they are laid out, so a closed drawer
 * counts as its summary and two blocks side by side are two words, not one. The polite live region is clipped to nothing and is
 * never seen, but it is in the text a script reads, so the count is given with it and without it, and both are held to the budget.
 */
const visibleWords = (page) =>
  page.evaluate(() => {
    const words = (text) => text.split(/\s+/).filter(Boolean).length;
    const parts = [...document.querySelectorAll('.manual-inner .sim-frame, .manual-inner .quiz')];
    const live = document.querySelector('.manual-inner .sim-live');
    const withLive = words(parts.map((part) => part.innerText).join(' '));
    return { withLive, seen: withLive - words(live?.innerText ?? '') };
  });

test('A1.14 the console and the quiz stay within about 250 visible words in every state', async (t) => {
  const page = await openKql();
  const bench = watchBench(page);
  /**
   * Run a preset at a learner's pace: the announcer joins sentences that arrive within 60 ms of each other, which two scripted
   * clicks in a row would produce and a person never does, so the preset's own sentence is let through before Run is pressed.
   */
  const runPaced = async (preset) => {
    await button(page, preset).click();
    await page.waitForFunction((name) => (document.querySelector('.sim-frame .sim-live')?.textContent ?? '').startsWith(`${name} selected.`), preset);
    await page.waitForTimeout(120);
    await button(page, 'Run preset').click();
    await results(page).locator(`[data-qc-view="${preset}"]`).waitFor();
  };
  /** Counted once the console has finished saying what the move did, so the live region holds that sentence and not the one before it. */
  const measure = async (said) => {
    await page.waitForFunction((source) => new RegExp(source).test(document.querySelector('.sim-frame .sim-live')?.textContent ?? ''), said.source);
    return visibleWords(page);
  };
  const counts = { initial: await visibleWords(page) };

  await runPaced('cost-double-count');
  counts['cost root only'] = await measure(/^cost-double-count ran\./);
  await button(page, 'All spans').click();
  counts['cost all spans'] = await measure(/^Summing all spans/);
  await runPaced('reject-rate');
  counts['reject-rate'] = await measure(/^reject-rate ran\./);
  await runPaced('cost-per-task');
  counts['cost-per-task'] = await measure(/^cost-per-task ran\./);
  await runPaced('provenance');
  counts.provenance = await measure(/^provenance ran for /);
  await page.waitForTimeout(120);
  await button(page, QA_KEY).click();
  counts['provenance, QA key'] = await measure(/^Highlighting /);
  await page.waitForTimeout(120);
  await button(page, 'Hide the span key').click();
  counts['provenance, QA key, span key hidden'] = await measure(/^Span key hidden\./);
  await page.waitForTimeout(120);
  await button(page, QA_KEY).click();
  counts['provenance, span key hidden'] = await measure(/^Highlight cleared\./);

  t.diagnostic(`visible words by state (live region counted / not counted): ${JSON.stringify(counts)}`);
  for (const [state, words] of Object.entries(counts)) {
    assert.ok(words.seen <= 250, `${state}: ${words.seen} visible words (${words.withLive} with clipped live region)`);
  }
  await openEarlier(page);
  t.diagnostic(`with the earlier records opened, which a drawer keeps outside the budget: ${JSON.stringify(await visibleWords(page))}`);
  bench.assertNoBenchCalls();
});

test('A1.15 no raw nano-AIU is ever shown: not in a grid, a row, a sentence or an announcement', async () => {
  const page = await openKql();
  const bench = watchBench(page);
  const said = [];
  const seen = async () => {
    const text = await frame(page).evaluate((root) => {
      const clone = root.cloneNode(true);
      clone.querySelectorAll('[data-qc="kql"]').forEach((node) => node.remove());
      return clone.textContent;
    });
    return { text, said: await page.locator('.sim-frame .sim-live').textContent() };
  };
  for (const preset of ['cost-double-count', 'reject-rate', 'cost-per-task', 'provenance']) {
    await run(page, preset);
    if (preset === 'cost-double-count') await button(page, 'All spans').click();
    if (preset === 'provenance') {
      await openEarlier(page);
      await button(page, QA_KEY).click();
    }
    const { text, said: heard } = await seen();
    said.push(heard);
    assert.doesNotMatch(text, /\d{7,}|nano/i, `${preset}: no raw nano-AIU in the markup`);
    assert.doesNotMatch(heard, /\d{7,}|nano/i, `${preset}: nor in the live region`);
  }
  bench.assertNoBenchCalls();
});

test('A1.16 a returning learner finds the step complete, and the console still starts fresh', async () => {
  const page = await openKql();
  await page.evaluate(() => localStorage.setItem('lab-studio-progress', JSON.stringify({ 'lab25/kql': true })));
  await page.reload();
  await page.locator('.manual h1').waitFor();

  assert.deepEqual(await progress(page), { [STEP]: true });
  assert.equal(await results(page).getAttribute('data-state'), 'empty');
  assert.equal(await pressed(page, 'cost-double-count'), true);
  assert.equal(await page.locator('.manual h1').innerText(), 'Ask the records a question');
});

test('A1.17 all presets work offline and rerunning an unchanged result announces it again', async () => {
  const page = await openKql();
  const bench = watchBench(page);
  await context.setOffline(true);

  const live = frame(page).getByRole('status');
  await button(page, 'Run preset').click();
  await page.waitForFunction(() => document.querySelector('.sim-frame [role="status"]')?.textContent?.startsWith('cost-double-count ran.'));
  const message = await live.textContent();
  const originalRows = await gridRows(page);
  assert.equal(originalRows[0]?.[1], '113.2');

  await live.evaluate((node) => {
    const updates = [];
    const observer = new MutationObserver(() => {
      updates.push(node.textContent);
      node.dataset.qaLiveUpdates = JSON.stringify(updates);
    });
    observer.observe(node, { childList: true, characterData: true, subtree: true });
  });
  await button(page, 'Run preset').click();
  await page.waitForFunction(
    () => JSON.parse(document.querySelector('.sim-frame [role="status"]')?.dataset.qaLiveUpdates ?? '[]').length >= 2,
    undefined,
    { timeout: 5_000 },
  );
  assert.deepEqual(JSON.parse(await live.getAttribute('data-qa-live-updates')), ['', message]);
  assert.deepEqual(await gridRows(page), originalRows);

  await run(page, 'provenance');
  await button(page, QA_KEY).click();
  await button(page, 'Hide the span key').click();
  assert.equal(await results(page).locator('[data-joined="false"]:visible').count(), 2);
  for (const verdict of ['reject', 'approve']) {
    assert.ok(await results(page).getByText(`review-qa ${verdict} via pr-review`, { exact: true }).isVisible());
  }

  await run(page, 'reject-rate');
  assert.match(await results(page).getByText(/review-qa rejected/).innerText(), /5\/9 \(0\.556\).*1\/5 \(0\.2\)/);
  await run(page, 'cost-per-task');
  assert.deepEqual((await gridRows(page))[1], ['after', '16', '5.9', '21.4', '21.4']);
  assert.deepEqual(await progress(page), {});
  bench.assertNoBenchCalls();
});

test('A1.18 at 390 by 844 the stacked grids retain accessible column headers and values', async () => {
  const page = await openKql();
  const bench = watchBench(page);
  await page.setViewportSize({ width: 390, height: 844 });

  for (const [preset, name, columns, values] of [
    ['cost-double-count', 'Root-only and all-spans AIC per window', ['Window', 'Root only', 'All spans', 'Overcount'], ['113.2', '226.4', '2×']],
    ['reject-rate', 'Reject rate per gate per window', ['Window', 'Gate', 'Decisions (n)', 'Rejects', 'Rate'], ['review-epic', '4', '0', '0']],
    ['cost-per-task', 'AIC per task per window', ['Window', 'Tasks', 'p50', 'p95', 'Max'], ['16', '4.8', '8.6', '8.6']],
  ]) {
    await run(page, preset);
    const table = results(page).getByRole('table', { name, exact: true });
    assert.deepEqual(await table.getByRole('columnheader').allTextContents(), columns, preset);
    const baseline = table.getByRole('row').filter({ has: page.getByRole('rowheader', { name: 'baseline', exact: true }) }).first();
    const cells = baseline.getByRole('cell');
    assert.equal(await cells.count(), values.length, preset);
    for (const [index, value] of values.entries()) {
      assert.equal(await cells.nth(index).and(page.getByRole('cell', { name: value, exact: true })).count(), 1, `${preset}: ${columns[index + 1]}`);
    }
  }
  bench.assertNoBenchCalls();
});

test('A1.19 the reference drawer keeps its key example, its table and its guards inside the column at the manual column and at 390 by 844', async () => {
  for (const { width, height, label } of [{ width: 1240, height: 900, label: 'manual-column' }, { width: 390, height: 844, label: '390x844' }]) {
    await context.close();
    context = await browser.newContext({ viewport: { width, height } });
    const page = await openKql();
    const bench = watchBench(page);
    const reference = page.locator('details.kit-drawer', { has: page.locator(':scope > summary', { hasText: 'Reference: record sources and guards' }) });
    assert.equal(await reference.getAttribute('open'), null, `${label}: the drawer starts closed`);
    await reference.locator('summary').click();

    /** How far the manual scrolls sideways, and every element of the drawer that reaches past the drawer's own content box. */
    const fit = await reference.evaluate((drawer) => {
      const manual = document.querySelector('.manual');
      const style = getComputedStyle(drawer);
      const box = drawer.getBoundingClientRect();
      const left = box.left + parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft);
      const right = box.right - parseFloat(style.borderRightWidth) - parseFloat(style.paddingRight);
      const describe = (element) => `${element.tagName.toLowerCase()}${element.className ? `.${String(element.className).trim().split(/\s+/).join('.')}` : ''} "${element.textContent.trim().slice(0, 30)}"`;
      return {
        manual: manual.scrollWidth - manual.clientWidth,
        page: document.documentElement.scrollWidth - window.innerWidth,
        outside: [...drawer.querySelectorAll('*')]
          .filter((element) => {
            const rect = element.getBoundingClientRect();
            return rect.width > 1 && (rect.right > right + 1 || rect.left < left - 1);
          })
          .map(describe),
      };
    });
    assert.deepEqual(fit, { manual: 0, page: 0, outside: [] }, `${label}: nothing in the reference reaches past its column`);

    const table = reference.getByRole('table', { name: 'The four record sources', exact: true });
    assert.deepEqual(await table.getByRole('columnheader').allTextContents(), ['Table', 'Source', 'What it answers'], label);
    assert.deepEqual(await table.getByRole('rowheader').allTextContents(), ['CopilotSpans_CL', 'SdlcStageEvents_CL', 'SdlcStepLog_CL', 'SdlcApprovals_CL'], label);
    const stepLog = table.getByRole('row').filter({ has: page.getByRole('rowheader', { name: 'SdlcStepLog_CL', exact: true }) });
    assert.deepEqual(await stepLog.getByRole('cell').allTextContents(), ['Spec Kit log.jsonl', 'Dwell time per step attempt (p50)'], `${label}: the dwell row says p50, which is what the shipped query returns`);
    const display = await table.locator('td').first().evaluate((cell) => getComputedStyle(cell).display);
    assert.equal(display, label === '390x844' ? 'block' : 'table-cell', `${label}: the rows stack into cards only where the column is narrow`);
    for (const text of ['<feature>/<stage>/<task>/<run>', 'insufficient-sample', 'TimeGenerated', '--restamp']) {
      assert.equal(await reference.locator('code', { hasText: text }).first().isVisible(), true, `${label}: ${text} is on screen`);
    }
    bench.assertNoBenchCalls();
    // The studio scrolls inside a manual pane that is short at 390 by 844. Every measurement is taken, so a tall window lets the screenshot show the table's cards,
    // and a second one brings the guards to the top of the pane.
    if (label === '390x844') await page.setViewportSize({ width, height: 4000 });
    await shotAt(page, reference, `lab25-A1-19-reference-no-overflow-${label}.png`);
    if (label === '390x844') await shotAt(page, reference.locator('.note'), `lab25-A1-19-reference-guards-${label}.png`);
  }
});

test('A1.20 mobile reference cards show field labels without repeating them in accessible cell names', async () => {
  const page = await openKql();
  await page.setViewportSize({ width: 390, height: 844 });
  const bench = watchBench(page);
  const summary = page.getByText('Reference: record sources and guards', { exact: true });
  await summary.press('Enter');

  const table = page.getByRole('table', { name: 'The four record sources', exact: true });
  const row = table.getByRole('row').filter({ has: page.getByRole('rowheader', { name: 'CopilotSpans_CL', exact: true }) });
  const labels = await row.getByRole('cell').evaluateAll((cells) => cells.map((cell) => {
    const label = getComputedStyle(cell, '::before');
    return label.display === 'none' ? null : label.content.match(/^"([^"]+)"/)?.[1];
  }));
  assert.deepEqual(labels, ['Source', 'What it answers']);
  const values = ['Copilot OTel exporter', 'Root-only AIC per task, model usage, tool error rates'];
  for (const name of values) {
    assert.equal(await row.getByRole('cell', { name, exact: true }).count(), 1, `accessible cell name is just its value: ${name}`);
  }

  await summary.press('Enter');
  assert.equal(await table.count(), 0, 'keyboard closes the reference');
  bench.assertNoBenchCalls();
});

// ── A2: the schematic is labelled honestly ────────────────────────────────────

test('A2.1 the span tree has the shape of one turn and says that its numbers are sums over many', async () => {
  const page = await openTelemetry();
  const bench = watchBench(page);
  const before = await progress(page);

  assert.match(
    await page.evaluate(() => document.querySelector('figure.idg')?.closest('.sim-frame')?.previousElementSibling?.textContent ?? ''),
    /The tree has the shape of one turn\. Its numbers are sums over many turns, from sample data\.$/,
    'it sits right above the span tree so the learner reads it before 113.2 AIC',
  );
  assert.equal(await page.locator('.manual figure.idg .idg-total strong').innerText(), '113.2 AIC');
  assert.doesNotMatch(await page.locator('.manual-inner > h1 + div').innerText(), /226\.4 AIC/, 'the doubled total is not given away before a learner toggles it');
  assert.deepEqual(await progress(page), before);
  bench.assertNoBenchCalls();
  await shotAt(page, page.locator('.manual figure.idg'), 'lab25-A2-1-schematic-label.png');
});

test('A2.2 every part of the span tree still works: 113.2 to 226.4 and back, with the existing file card untouched', async () => {
  const page = await openTelemetry();
  const bench = watchBench(page);
  const tree = page.locator('.manual figure.idg');
  const chat = tree.locator('[data-diagram-node="chat"]');

  assert.equal(await tree.locator('.idg-total strong').innerText(), '113.2 AIC');
  await chat.click();
  assert.deepEqual(await progress(page), {}, 'selecting a span alone does not complete the step');
  await tree.getByRole('button', { name: /All spans/ }).click();
  assert.equal(await tree.locator('.idg-total strong').innerText(), '226.4 AIC');
  assert.equal(await chat.locator('.idg-tag').innerText(), 'counted');
  assert.equal((await progress(page))['lab25/telemetry'], true, 'selecting a span and switching the sum completes the step');
  await tree.getByRole('button', { name: /Root only/ }).click();
  assert.equal(await tree.locator('.idg-total strong').innerText(), '113.2 AIC');
  assert.equal(await chat.locator('.idg-tag').innerText(), 'filtered out');

  const card = page.locator('.manual .snippet').filter({ has: page.locator('.snippet-head span').filter({ hasText: /^enterprise\/managed-settings\.telemetry\.json$/ }) });
  assert.equal(await card.count(), 1, 'the managed-settings card is still in the step');
  assert.match(await card.locator('pre').innerText(), /"lockCaptureContent": true/);
  assert.equal(await page.locator('.verify-card').getByRole('button', { name: 'Verify ▸', exact: true }).count(), 1, 'the bench check is still offered');
  bench.assertNoBenchCalls();
  await shot(page, 'lab25-A2-2-span-tree-toggled.png');
});

test('A2.3 step 1 has its own span-tree exercise and step 2 keeps its console', async () => {
  const page = await openTelemetry();
  const bench = watchBench(page);

  assert.equal(await page.locator('.sim-frame').count(), 1);
  assert.equal(await page.locator('.sim-frame .sim-title').innerText(), 'Explore the span tree');
  assert.equal(await page.locator('.rail-steps button').count(), 2, 'two steps, as the spec says for Loop A');
  assert.deepEqual(await page.locator('.rail-steps button').allInnerTexts().then((texts) => texts.map((text) => text.replace(/\s+/g, ' ').trim())), [
    'See what a turn did, and what it used',
    'Ask the records a question',
  ]);
  await page.locator('.rail-steps button').nth(1).click();
  assert.equal(await page.locator('.sim-frame').count(), 1);
  assert.equal(await page.locator('.sim-frame .sim-title').innerText(), 'KQL preset console');
  bench.assertNoBenchCalls();
});

test('A2.4 the unit alone cannot complete, a span can follow the switch, and Reset keeps signed-out progress', async () => {
  const page = await openTelemetry();
  const bench = watchBench(page);
  const frame = page.locator('.manual .sim-frame');
  const tree = frame.locator('figure.idg');
  const unit = tree.locator('[data-diagram-node="github.copilot.nano_aiu"]');
  const chat = tree.locator('[data-diagram-node="chat"]');
  const all = tree.getByRole('button', { name: /All spans/ });
  const root = tree.getByRole('button', { name: /Root only/ });

  assert.deepEqual(await progress(page), {});
  assert.equal(await frame.locator('.sim-chip').count(), 0);
  assert.equal(await page.locator('.verify-card').getByText('Optional: check your work in the workspace', { exact: true }).count(), 1);
  const note = page.locator('.manual .note').filter({ hasText: 'With a workspace' });
  assert.match(await note.innerText(), /Select a span and switch the sum to complete this step without a workspace\./);
  assert.match(await note.innerText(), /With a workspace, select Insert for me and then Verify to check the settings\./);

  await root.click();
  await unit.click();
  await all.click();
  assert.deepEqual(await progress(page), {}, 'selecting the unit and switching is not selecting a span');
  assert.equal(await frame.locator('.sim-chip').count(), 0);
  await chat.click();
  assert.equal((await progress(page))['lab25/telemetry'], true, 'switching before selecting a span also completes');
  assert.equal(await frame.locator('.sim-chip').innerText(), '✓ Step complete');

  await frame.getByRole('button', { name: 'Reset ↺', exact: true }).click();
  assert.equal(await tree.locator('.idg-total strong').innerText(), '113.2 AIC');
  assert.equal(await tree.locator('[data-diagram-node][aria-pressed="true"]').count(), 0);
  assert.equal(await frame.locator('.sim-chip').innerText(), '✓ Step complete');
  assert.equal((await progress(page))['lab25/telemetry'], true, 'Reset keeps step progress');
  await page.reload();
  await frame.locator('.sim-chip').waitFor();
  assert.equal((await progress(page))['lab25/telemetry'], true, 'completion is saved in the browser');
  bench.assertNoBenchCalls();
});
