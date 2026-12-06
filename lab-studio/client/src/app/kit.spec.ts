import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { kitAppBrowser } from '../../../../tests/labs/helpers/kit-app-browser';

// The simulation kit (src/labs/kit) in a real browser, on the page tests/labs/helpers/kit-fixtures.jsx mounts. No lab
// uses the kit yet, so this is the one place its components are driven. The logic they draw is unit-tested on the server
// (kit-*.test.ts); what only a browser can say is said here: keyboard, focus, live regions, the native dialog, motion
// and width. Registered with `npm test` by tests/kit-component.test.ts, and skipped there when no Playwright is found.

let harness: Awaited<ReturnType<typeof kitAppBrowser>>;
let page: any;
let problems: string[] = [];

beforeAll(async () => { harness = await kitAppBrowser(); }, 90_000);
afterEach(async () => {
  await page?.close();
  expect(problems, 'the page logged errors').toEqual([]);
});
afterAll(async () => { await harness?.close(); });

const DESKTOP = { width: 1440, height: 1000 };

async function open(fixture: string, viewport: { width: number; height: number } = DESKTOP) {
  problems = [];
  page = await harness.browser.newPage({ viewport });
  page.setDefaultTimeout(5_000);
  page.setDefaultNavigationTimeout(30_000);
  page.on('pageerror', (error: Error) => { problems.push(error.message); });
  page.on('console', (message: { type(): string; text(): string }) => {
    if (message.type() === 'error') problems.push(message.text());
  });
  await page.goto(`${harness.base}?fixture=${fixture}`);
  await page.locator('#qa-root > *').first().waitFor();
  return page;
}

/** One screenshot per behaviour, into the evidence folder when the run names one. */
async function shot(name: string): Promise<void> {
  const dir = process.env.LAB_STUDIO_QA_SCREENSHOT_DIR;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: join(dir, name), fullPage: true });
}

const progress = (): Promise<Record<string, boolean> | null> =>
  page.evaluate(() => JSON.parse(localStorage.getItem('lab-studio-progress') ?? 'null'));

/** What the live region says now, and every text it has had since this call, in order. */
const watchLive = (): Promise<void> => page.evaluate(() => {
  const region = document.querySelector('.sim-live') as HTMLElement;
  const seen: string[] = [];
  (window as any).__live = seen;
  new MutationObserver(() => seen.push(region.textContent ?? '')).observe(region, { childList: true, characterData: true, subtree: true });
});
const liveText = (): Promise<string> => page.locator('.sim-live').textContent();
const liveSeen = (): Promise<string[]> => page.evaluate(() => (window as any).__live);

describe('SimFrame', () => {
  it('is a labelled amber section with the simulated badge, a Reset and the one-line promise', async () => {
    await open('sim');
    const frame = page.getByRole('region', { name: 'Counter fixture' });

    expect(await frame.locator('.badge.sim').textContent()).toBe('simulated');
    expect(await frame.getByRole('button', { name: 'Reset ↺', exact: true }).count()).toBe(1);
    expect(await frame.locator('.sim-foot').textContent()).toBe('Simulated in your browser — nothing is installed, sent to GitHub or saved.');
    expect(await frame.locator('.sim-intro').textContent()).toBe('Add to the count, then finish.');
    expect(await frame.locator('.sim-chip').count()).toBe(0);
    await shot('SimFrame-fresh.png');
  });

  it('complete() writes lab-studio-progress[key] = true, idempotently, with no network request', async () => {
    await open('sim');
    expect(await progress()).toBeNull();
    const requests: string[] = [];
    page.on('request', (request: { url(): string }) => { requests.push(request.url()); });
    await watchLive();

    await page.getByRole('button', { name: 'Finish twice' }).click();
    expect(await progress()).toEqual({ 'lab99/sim': true });
    await page.waitForFunction(() => document.querySelector('.sim-live')?.textContent === 'Step complete.');
    await page.getByRole('button', { name: 'Finish twice' }).click();

    expect(await progress()).toEqual({ 'lab99/sim': true });
    expect(await page.locator('.sim-chip').allTextContents()).toEqual(['✓ Step complete']);
    expect(await page.getByTestId('completed').textContent()).toBe('true');
    expect(await liveSeen(), 'four complete() calls are one completion, announced once').toEqual(['Step complete.']);
    expect(requests, 'complete() must not touch the network').toEqual([]);
    await shot('SimFrame-complete.png');
  });

  it('hands the learner the sim-done card, flipped by the same completion', async () => {
    await open('sim');
    expect(await page.getByText('Finish the simulation above to complete this step.').count()).toBe(1);

    await page.getByRole('button', { name: 'Finish twice' }).click();

    expect(await page.getByText('Finish the simulation above to complete this step.').count()).toBe(0);
    expect(await page.locator('.verify-card.pass strong').first().textContent()).toBe('Step complete ✓');
  });

  it('keeps the optional bench check reading Verify until it has passed on its own', async () => {
    await open('sim');
    await page.route('**/api/verify', (route: any) => route.fulfill({ json: { pass: true, message: 'Checked on the bench.' } }));
    const verify = page.locator('.verify-card').getByRole('button', { name: 'Verify ▸', exact: true });

    await page.getByRole('button', { name: 'Finish twice' }).click();
    expect(await verify.count(), 'the simulation completed the step, but this card has not run').toBe(1);
    expect(await page.getByText('Optional — check your work on the signed-in bench').count()).toBe(1);
    await verify.click();
    await page.locator('.verify-msg.pass').waitFor();

    expect(await page.locator('.verify-msg.pass').textContent()).toBe('Checked on the bench.');
    expect(await page.locator('.verify-card').getByRole('button', { name: 'Verify again', exact: true }).count()).toBe(1);
    expect(await progress()).toEqual({ 'lab99/sim': true });
  });

  it('Reset remounts the simulation, calls onReset, announces it, and keeps the progress', async () => {
    await open('sim');
    await page.getByRole('button', { name: 'Add one' }).click();
    await page.getByRole('button', { name: 'Add one' }).click();
    await page.getByRole('button', { name: 'Finish twice' }).click();
    expect(await page.getByTestId('count').textContent()).toBe('2');

    await page.getByRole('button', { name: 'Reset ↺', exact: true }).click();

    expect(await page.getByTestId('count').textContent()).toBe('0');
    expect(await page.getByTestId('resets').textContent()).toBe('1');
    expect(await progress()).toEqual({ 'lab99/sim': true });
    expect(await page.locator('.sim-chip').count(), 'progress, and so the chip, survive a Reset').toBe(1);
    // "Step complete." was still waiting to be read when Reset spoke, so the region reads them together.
    await page.waitForFunction(() => document.querySelector('.sim-live')?.textContent?.endsWith('Simulation reset.'));
  });

  it('can be reset from the keyboard alone', async () => {
    await open('sim');
    await page.getByRole('button', { name: 'Add one' }).click();
    await page.getByRole('button', { name: 'Reset ↺', exact: true }).focus();

    await page.keyboard.press('Enter');

    expect(await page.getByTestId('count').textContent()).toBe('0');
  });

  it('announces Simulation reset. each time Reset is pressed, the second press too', async () => {
    await open('sim');
    await watchLive();

    await page.getByRole('button', { name: 'Reset ↺', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('.sim-live')?.textContent === 'Simulation reset.');
    await page.getByRole('button', { name: 'Reset ↺', exact: true }).click();
    await page.waitForFunction(() => (window as any).__live.filter((text: string) => text === 'Simulation reset.').length === 2);

    expect(await liveSeen()).toEqual(['Simulation reset.', '', 'Simulation reset.']);
  });

  it('announces through a polite live region that is read aloud and never drawn, and re-announces a repeat', async () => {
    await open('sim');
    const live = page.locator('.sim-live');
    expect(await live.getAttribute('role')).toBe('status');
    expect(await live.getAttribute('aria-live')).toBe('polite');
    const box = await live.boundingBox();
    expect(box && box.width <= 1 && box.height <= 1, 'visually hidden').toBe(true);
    await watchLive();

    await page.getByRole('button', { name: 'Announce', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('.sim-live')?.textContent === 'Counted.');
    await page.getByRole('button', { name: 'Announce', exact: true }).click();
    await page.waitForFunction(() => (window as any).__live.filter((text: string) => text === 'Counted.').length === 2);

    expect(await liveText()).toBe('Counted.');
    // The first message found the region already empty, so only the second shows a clear in between.
    expect(await liveSeen(), 'the region is cleared between the two identical messages').toEqual(['Counted.', '', 'Counted.']);
  });

  it('announces Step complete. when the step completes', async () => {
    await open('sim');

    await page.getByRole('button', { name: 'Finish twice' }).click();
    await page.waitForFunction(() => document.querySelector('.sim-live')?.textContent === 'Step complete.');

    expect(await liveText()).toBe('Step complete.');
  });

  it('reads both messages when a simulation announces its outcome and then completes in one tick', async () => {
    await open('sim');
    await watchLive();

    await page.getByRole('button', { name: 'Announce, then finish' }).click();
    await page.waitForFunction(() => document.querySelector('.sim-live')?.textContent === 'All done. Step complete.');

    expect(await liveSeen(), 'one reading, both messages').toEqual(['All done. Step complete.']);
  });
});

describe('Drawer and BenchDrawer', () => {
  const SUMMARY = 'Optional · practice on the signed-in bench (Insert, Run it, Verify)';

  it('keeps the bench cards in a drawer that is closed by default and opens to the real FileCard and Cmd', async () => {
    await open('bench');
    const drawer = page.locator('details.bench-drawer');

    expect(await drawer.count()).toBe(1);
    expect(await drawer.getAttribute('open')).toBeNull();
    expect(await drawer.locator('summary').textContent()).toBe(SUMMARY);
    expect(await drawer.locator('.snippet').first().isVisible(), 'a closed drawer hides its cards').toBe(false);
    await shot('BenchDrawer-closed.png');

    await drawer.locator('summary').click();

    expect(await drawer.getAttribute('open')).not.toBeNull();
    expect(await drawer.locator('.snippet').count()).toBe(2);
    expect(await drawer.getByRole('button', { name: 'Insert for me ▸', exact: true }).isVisible()).toBe(true);
    expect(await drawer.getByRole('button', { name: 'Run it ▸', exact: true }).isVisible()).toBe(true);
    await shot('BenchDrawer-open.png');
  });

  it('opens and closes from the keyboard with Enter and Space, with a visible focus ring', async () => {
    await open('bench');
    const drawer = page.locator('details.bench-drawer');
    await drawer.locator('summary').focus();

    await page.keyboard.press('Enter');
    expect(await drawer.getAttribute('open')).not.toBeNull();
    await page.keyboard.press('Space');
    expect(await drawer.getAttribute('open')).toBeNull();

    await page.keyboard.press('Tab');
    await page.keyboard.press('Shift+Tab');
    const outline = await drawer.locator('summary').evaluate((summary: HTMLElement) => getComputedStyle(summary).outlineStyle);
    expect(outline, 'the focused summary draws a ring').not.toBe('none');
  });

  it('is dashed when optional and solid when a plain reference drawer, so the difference is not only colour', async () => {
    await open('bench');
    const styleOf = (selector: string): Promise<string> =>
      page.locator(selector).evaluate((element: HTMLElement) => getComputedStyle(element).borderTopStyle);

    expect(await styleOf('details.bench-drawer')).toBe('dashed');
    expect(await styleOf('details.kit-drawer:not(.bench-drawer)')).toBe('solid');
  });

  it('holds a plain Drawer closed by default too', async () => {
    await open('bench');
    const drawer = page.locator('details.kit-drawer:not(.bench-drawer)');

    expect(await drawer.getAttribute('open')).toBeNull();
    await drawer.locator('summary').click();
    expect(await drawer.locator('td').first().isVisible()).toBe(true);
  });
});
