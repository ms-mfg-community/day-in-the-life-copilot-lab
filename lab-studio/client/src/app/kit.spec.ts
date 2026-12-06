import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { kitAppBrowser } from '../../../../tests/labs/helpers/kit-app-browser';
import { TRACK5_FIGURES } from '../labs/kit/assets';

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

interface OpenOptions {
  /** Install Playwright's fake clock before the page loads, so a test decides when timers fire. */
  clock?: boolean;
  /** The reader's motion setting from the first paint. */
  reducedMotion?: 'reduce' | 'no-preference';
}

async function open(fixture: string, viewport: { width: number; height: number } = DESKTOP, options: OpenOptions = {}) {
  problems = [];
  page = await harness.browser.newPage({ viewport, ...(options.reducedMotion ? { reducedMotion: options.reducedMotion } : {}) });
  page.setDefaultTimeout(5_000);
  page.setDefaultNavigationTimeout(30_000);
  page.on('pageerror', (error: Error) => { problems.push(error.message); });
  page.on('console', (message: { type(): string; text(): string }) => {
    if (message.type() === 'error') problems.push(message.text());
  });
  if (options.clock) await page.clock.install();
  await page.goto(`${harness.base}?fixture=${fixture}`);
  await page.locator('#qa-root > *').first().waitFor();
  return page;
}

/** One screenshot per behaviour, into the evidence folder when the run names one, once the dialog's short fade-in has settled.
 *  Pass the element for a narrow viewport, where the manual scrolls inside its own column and a page shot would show a slice. */
async function shot(name: string, target?: { screenshot(options: { path: string }): Promise<unknown> }): Promise<void> {
  const dir = process.env.LAB_STUDIO_QA_SCREENSHOT_DIR;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  await page.waitForFunction(() => document.getAnimations().length === 0);
  if (target) await target.screenshot({ path: join(dir, name) });
  else await page.screenshot({ path: join(dir, name), fullPage: true });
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
    expect(await frame.locator('.sim-foot').textContent()).toBe(
      'Simulated in your browser — nothing is installed or sent to GitHub; only step progress is saved in this browser.',
    );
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
    await page.waitForFunction(() =>
      document.querySelector('.sim-live')?.textContent?.endsWith('Simulation reset. Step progress kept.'),
    );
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

  it.each([
    ['a frame that completes its step', 'sim', '✓ Step complete'],
    ['a frame with no step to complete', 'unbound', '✓ Simulation complete'],
  ])('has no horizontal overflow at 390x844 fresh or once complete, the chip wrapping inside the frame: %s', async (_name, fixture, label) => {
    await open(fixture, { width: 390, height: 844 });
    const fits = (): Promise<string[]> => overflowOf(['html', '.manual', '.sim-frame', '.sim-frame .sim-head']);
    expect(await fits(), 'a fresh frame fits').toEqual([]);

    await page.getByRole('button', { name: 'Finish twice' }).click();
    await page.locator('.sim-chip').waitFor();

    expect(await page.locator('.sim-chip').textContent(), 'wrapping loses no words').toBe(label);
    expect(await fits(), 'a completed frame fits').toEqual([]);
    const edges = await page.evaluate(() => {
      const box = (selector: string) => (document.querySelector(selector) as HTMLElement).getBoundingClientRect();
      const chip = document.querySelector('.sim-chip') as HTMLElement;
      return { chip: box('.sim-chip'), head: box('.sim-head'), clipped: chip.scrollWidth > chip.clientWidth + 1, size: getComputedStyle(chip).fontSize };
    });
    expect(edges.chip.right, 'the chip ends inside the head').toBeLessThanOrEqual(edges.head.right + 0.5);
    expect(edges.chip.left, 'and starts inside it').toBeGreaterThanOrEqual(edges.head.left - 0.5);
    expect(edges.clipped, 'it shows all of its text').toBe(false);
    expect(parseFloat(edges.size), 'at its full size, not a smaller one that happens to fit').toBeGreaterThanOrEqual(12);
    await shot(`SimFrame-complete-${fixture}-390x844.png`, page.locator('.sim-frame'));
  });

  it('keeps the completion chip on one line when the frame has room for it', async () => {
    await open('sim');
    await page.getByRole('button', { name: 'Finish twice' }).click();
    const height = await page.locator('.sim-chip').evaluate((chip: HTMLElement) => chip.getBoundingClientRect().height);

    expect(height, 'one line of 12px text with its padding, not two').toBeLessThan(34);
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

describe('Figure and its Enlarge dialog', () => {
  const FIGURE = TRACK5_FIGURES.lab21;
  const NARROW = { width: 390, height: 844 };

  /** The Enlarge button, the native dialog and the enlarged image, in one place. */
  const parts = () => ({
    enlarge: page.getByRole('button', { name: 'Enlarge ⤢', exact: true }),
    dialog: page.getByRole('dialog', { name: FIGURE.title }),
    zoom: (label: string) => page.getByRole('button', { name: label, exact: true }),
    close: page.getByRole('button', { name: 'Close', exact: true }),
  });
  const imageLoaded = (): Promise<unknown> => page.waitForFunction(() => {
    const image = document.querySelector('figure.kit-figure > img') as HTMLImageElement | null;
    return Boolean(image && image.complete && image.naturalWidth > 0);
  });
  const activeIsEnlarge = (): Promise<boolean> =>
    page.evaluate(() => (document.activeElement as HTMLElement | null)?.classList.contains('kit-enlarge') ?? false);
  /** Focus comes back in the close event, a task after the dialog hides, so wait for it rather than read it once. */
  const focusReturnsToEnlarge = (): Promise<unknown> => page.waitForFunction(() =>
    (document.activeElement as HTMLElement | null)?.classList.contains('kit-enlarge') ?? false);

  it('loads the bundled capture at its real size, fluid in the column, with the SVG title as its alt text', async () => {
    await open('figure');
    await imageLoaded();
    const image = page.locator('figure.kit-figure > img');

    expect(await image.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBe(1600);
    expect(await image.evaluate((element: HTMLImageElement) => element.naturalHeight)).toBe(920);
    expect(await image.getAttribute('alt')).toBe(FIGURE.title);
    expect(await image.getAttribute('width')).toBe('1600');
    expect(await image.getAttribute('height')).toBe('920');
    expect(await image.getAttribute('loading')).toBe('lazy');
    const sizes = await page.evaluate(() => {
      const figure = document.querySelector('figure.kit-figure') as HTMLElement;
      const rendered = (figure.querySelector(':scope > img') as HTMLElement).getBoundingClientRect().width;
      return { figure: figure.getBoundingClientRect().width, rendered };
    });
    expect(Math.abs(sizes.rendered - sizes.figure), 'the image fills the figure and no more').toBeLessThanOrEqual(2);
    expect(sizes.rendered, 'at the manual column the 1600 px capture is shrunk, which is why Enlarge exists').toBeLessThan(600);
    await shot('Figure-closed-1440x1000.png');
  });

  it('has a caption with Enlarge, and a Text description that is closed until opened', async () => {
    await open('figure');
    const figure = page.locator('figure.kit-figure');

    expect(await figure.locator('figcaption').textContent()).toContain('Three zones:');
    expect(await figure.locator('figcaption').getByRole('button', { name: 'Enlarge ⤢', exact: true }).count()).toBe(1);
    const description = figure.locator('details.kit-figure-desc');
    expect(await description.locator('summary').textContent()).toBe('Text description');
    expect(await description.getAttribute('open')).toBeNull();
    await description.locator('summary').click();
    expect(await description.locator('p').textContent()).toBe(FIGURE.description);
  });

  it('opens a native modal dialog named by the title, at Fit, with the image, zoom buttons and Close', async () => {
    await open('figure');
    await parts().enlarge.click();
    const { dialog, zoom, close } = parts();
    await dialog.waitFor();

    expect(await dialog.evaluate((element: HTMLDialogElement) => element.open && element.matches(':modal'))).toBe(true);
    expect(await dialog.getByRole('heading', { name: FIGURE.title }).count()).toBe(1);
    expect(await page.locator('.kit-dialog-body img, .kit-dialog .kit-viewport img').first().getAttribute('src')).toContain('lab21-managed-settings-lockdown');
    expect(await zoom('Fit').getAttribute('aria-pressed')).toBe('true');
    expect(await zoom('100%').getAttribute('aria-pressed')).toBe('false');
    expect(await zoom('150%').getAttribute('aria-pressed')).toBe('false');
    expect(await close.count()).toBe(1);
    await shot('Figure-enlarged-1440x1000.png');
  });

  it('closes on Esc and gives focus back to Enlarge', async () => {
    await open('figure');
    await parts().enlarge.click();
    await parts().dialog.waitFor();

    await page.keyboard.press('Escape');

    await parts().dialog.waitFor({ state: 'hidden' });
    await focusReturnsToEnlarge();
  });

  it('gives focus back to Enlarge even when it was never focused to open the dialog, as in an engine that does not focus a clicked button', async () => {
    await open('figure');
    // A script's click() opens the dialog without ever focusing the button, which is what a click does in Safari.
    await page.evaluate(() => (document.querySelector('.kit-enlarge') as HTMLElement).click());
    await parts().dialog.waitFor();
    expect(await activeIsEnlarge(), 'the opener was not focused').toBe(false);

    await page.keyboard.press('Escape');

    await parts().dialog.waitFor({ state: 'hidden' });
    await focusReturnsToEnlarge();
  });

  it('closes from its Close button, and from a click on the backdrop, each time returning focus to Enlarge', async () => {
    await open('figure');
    await parts().enlarge.click();
    await parts().close.click();
    await parts().dialog.waitFor({ state: 'hidden' });
    await focusReturnsToEnlarge();

    await parts().enlarge.click();
    await parts().dialog.waitFor();
    await page.mouse.click(4, 4);
    await parts().dialog.waitFor({ state: 'hidden' });
    await focusReturnsToEnlarge();
  });

  it('keeps Tab inside the dialog while it is open, because the page behind it is inert', async () => {
    await open('figure');
    await parts().enlarge.click();
    await parts().dialog.waitFor();

    // Past the last control the browser may hand focus to its own chrome, which reads as the body; it is never the page behind.
    const reached: string[] = [];
    for (let press = 0; press < 8; press += 1) {
      await page.keyboard.press('Tab');
      reached.push(await page.evaluate(() => {
        const active = document.activeElement as HTMLElement | null;
        if (!active || active === document.body) return 'body';
        return active.closest('dialog') ? 'dialog' : `page:${active.tagName.toLowerCase()}.${active.className}`;
      }));
    }

    expect(reached.filter((where) => where.startsWith('page:'))).toEqual([]);
    expect(reached, 'Tab does visit the dialog\'s own controls').toContain('dialog');
  });

  it('zooms to 100% and 150% inside a scrollable viewport and back to Fit, marking the pressed zoom', async () => {
    await open('figure');
    await parts().enlarge.click();
    await parts().dialog.waitFor();
    const widthOfImage = (): Promise<number> =>
      page.locator('.kit-viewport img').evaluate((image: HTMLElement) => Math.round(image.getBoundingClientRect().width));
    const overflowOfViewport = (): Promise<boolean> =>
      page.locator('.kit-viewport').evaluate((viewport: HTMLElement) => viewport.scrollWidth > viewport.clientWidth);

    const fit = await widthOfImage();
    expect(fit).toBeLessThan(1600);
    expect(await overflowOfViewport(), 'Fit shows the whole picture with nothing to scroll').toBe(false);

    await parts().zoom('100%').click();
    expect(await widthOfImage()).toBe(1600);
    expect(await overflowOfViewport()).toBe(true);
    expect(await parts().zoom('100%').getAttribute('aria-pressed')).toBe('true');
    expect(await parts().zoom('Fit').getAttribute('aria-pressed')).toBe('false');

    await parts().zoom('150%').click();
    expect(await widthOfImage()).toBe(2400);

    await parts().zoom('Fit').click();
    expect(await widthOfImage()).toBe(fit);
    expect(await parts().zoom('Fit').getAttribute('aria-pressed')).toBe('true');
  });

  it('makes the scrolling viewport reachable and scrollable from the keyboard', async () => {
    await open('figure');
    await parts().enlarge.click();
    await parts().dialog.waitFor();
    await parts().zoom('150%').click();
    const viewport = page.locator('.kit-viewport');
    const state = (): Promise<string> => viewport.evaluate((element: HTMLElement) =>
      `scrollTop=${element.scrollTop} scrollHeight=${element.scrollHeight} clientHeight=${element.clientHeight} active=${document.activeElement?.className}`);

    await viewport.focus();
    await page.keyboard.press('End');

    // Keyboard scrolling eases into place, so wait for it to start moving rather than reading the first frame.
    await page.waitForFunction(() => (document.querySelector('.kit-viewport') as HTMLElement).scrollTop > 0);
    expect(await viewport.getAttribute('role')).toBe('region');
    expect(await state()).toContain('active=kit-viewport');
  });

  it('opens again at Fit, not at the zoom it was closed at', async () => {
    await open('figure');
    await parts().enlarge.click();
    await parts().zoom('150%').click();
    await page.keyboard.press('Escape');
    await parts().dialog.waitFor({ state: 'hidden' });

    await parts().enlarge.click();
    await parts().dialog.waitFor();

    expect(await parts().zoom('Fit').getAttribute('aria-pressed')).toBe('true');
  });

  it('adds no motion of its own under prefers-reduced-motion, and does fade in when motion is allowed', async () => {
    await open('figure');
    const animationOfDialog = (): Promise<string> =>
      page.locator('dialog.kit-dialog').evaluate((dialog: HTMLElement) => getComputedStyle(dialog).animationName);

    await page.emulateMedia({ reducedMotion: 'reduce' });
    await parts().enlarge.click();
    await parts().dialog.waitFor();
    expect(await animationOfDialog()).toBe('none');
    expect(await page.evaluate(() => document.getAnimations().length), 'nothing animates in the document').toBe(0);
    await page.keyboard.press('Escape');
    await parts().dialog.waitFor({ state: 'hidden' });

    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await parts().enlarge.click();
    await parts().dialog.waitFor();
    expect(await animationOfDialog()).toBe('kit-dialog-in');
  });

  it('has no horizontal overflow at the ~454 px manual column, with the figure closed or enlarged', async () => {
    await open('figure', { width: 1250, height: 900 });
    await imageLoaded();
    const column = await page.locator('.manual-inner').evaluate((inner: HTMLElement) => Math.round(inner.getBoundingClientRect().width - 96));
    expect(column, 'this viewport gives the manual its ~454 px column').toBeGreaterThan(440);
    expect(column).toBeLessThan(470);
    expect(await overflowOf(['.manual', 'figure.kit-figure'])).toEqual([]);

    await parts().enlarge.click();
    await parts().dialog.waitFor();
    expect(await overflowOf(['.manual', 'dialog.kit-dialog'])).toEqual([]);
    expect(await dialogInsideViewport()).toBe(true);
  });

  it('has no horizontal overflow at 390x844, with the figure closed, text description open, or enlarged', async () => {
    await open('figure', NARROW);
    await imageLoaded();
    expect(await overflowOf(['html', '.manual', 'figure.kit-figure'])).toEqual([]);
    await shot('Figure-closed-390x844.png', page.locator('figure.kit-figure'));

    await page.locator('details.kit-figure-desc summary').click();
    expect(await overflowOf(['html', '.manual', 'figure.kit-figure', 'details.kit-figure-desc', 'details.kit-figure-desc p'])).toEqual([]);

    await parts().enlarge.click();
    await parts().dialog.waitFor();
    expect(await parts().dialog.locator('.kit-zoom-hint').textContent()).toBe(
      'For labels, choose 100%, then scroll the image.',
    );
    expect(await overflowOf(['dialog.kit-dialog'])).toEqual([]);
    expect(await dialogInsideViewport()).toBe(true);
    await shot('Figure-enlarged-390x844.png');
  });
});

describe('Figure: still until the learner plays it', () => {
  const FIGURE = TRACK5_FIGURES.lab21;
  const NARROW = { width: 390, height: 844 };
  const COLUMN = { width: 1250, height: 900 };
  const STILL = /lab21-managed-settings-lockdown-still\.svg$/;
  const ANIMATED = /lab21-managed-settings-lockdown\.svg$/;
  const IN_PAGE = 'figure.kit-figure > img';
  const IN_DIALOG = 'dialog.kit-dialog .kit-viewport img';
  const REDUCED_NOTE = 'Reduced motion is on, so the figure stays still.';

  const image = () => page.locator(IN_PAGE);
  const enlarged = () => page.locator(IN_DIALOG);
  const toggle = (name: 'Play animation' | 'Pause animation') => page.getByRole('button', { name, exact: true });
  const anyToggle = () => page.getByRole('button', { name: /^(Play|Pause) animation$/ });
  const note = () => page.locator('figure.kit-figure .kit-figure-motion-note');
  const enlarge = () => page.getByRole('button', { name: 'Enlarge ⤢', exact: true });
  const dialog = () => page.getByRole('dialog', { name: FIGURE.title });
  const showsSrc = async (selector: string): Promise<string> => (await page.locator(selector).first().getAttribute('src')) ?? '';

  /** Wait until the image at `selector` has loaded the file `pattern` names, so a capture is of that file and not the one before. */
  const loaded = (selector: string, pattern: RegExp): Promise<unknown> => page.waitForFunction(
    ({ selector, source }: { selector: string; source: string }) => {
      const img = document.querySelector(selector) as HTMLImageElement | null;
      return Boolean(img && img.complete && img.naturalWidth > 0 && new RegExp(source).test(img.currentSrc));
    },
    { selector, source: pattern.source },
  );

  /** Whether the figure's own pixels change by themselves: true as soon as a capture differs from the first, false after `ms`. */
  async function moves(ms: number): Promise<boolean> {
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const first: Buffer = await image().screenshot();
    for (const deadline = Date.now() + ms; Date.now() < deadline;) {
      await page.waitForTimeout(200);
      if (!first.equals(await image().screenshot())) return true;
    }
    return false;
  }

  it('opens still: the still copy is shown, no pixel moves, and the toggle offers Play animation', async () => {
    await open('figure');
    await loaded(IN_PAGE, STILL);

    expect(await showsSrc(IN_PAGE)).toMatch(STILL);
    expect(await toggle('Play animation').getAttribute('aria-pressed'), 'the label is the state, so there is no aria-pressed').toBeNull();
    expect(await anyToggle().count(), 'one toggle, not a Play and a Pause').toBe(1);
    expect(await page.locator('figure.kit-figure figcaption > button').allTextContents(), 'it sits next to Enlarge').toEqual(['Play animation', 'Enlarge ⤢']);
    expect(await note().count()).toBe(0);
    expect(await moves(1500), 'a figure nobody has played draws the same pixels, frame after frame').toBe(false);
    await shot('Figure-still-1440x1000.png');
  });

  it('Play animation shows the animated file and the button reads Pause animation; Pause animation puts the still back', async () => {
    await open('figure');
    await loaded(IN_PAGE, STILL);
    const heightOfFigure = (): Promise<number> =>
      page.locator('figure.kit-figure').evaluate((element: HTMLElement) => Math.round(element.getBoundingClientRect().height));
    const heightWhenStill = await heightOfFigure();

    await toggle('Play animation').click();
    await loaded(IN_PAGE, ANIMATED);
    expect(await showsSrc(IN_PAGE)).toMatch(ANIMATED);
    expect(await toggle('Pause animation').getAttribute('aria-pressed'), 'still no aria-pressed: the label alone says it is playing').toBeNull();
    expect(await anyToggle().count(), 'still one toggle').toBe(1);
    expect(await heightOfFigure(), 'the longer label does not re-wrap the caption and push the page down').toBe(heightWhenStill);
    expect(await moves(4000), 'the animated file really moves, so the still check above is not vacuous').toBe(true);
    await shot('Figure-playing-1440x1000.png');

    await toggle('Pause animation').click();
    await loaded(IN_PAGE, STILL);
    expect(await showsSrc(IN_PAGE)).toMatch(STILL);
    expect(await toggle('Play animation').getAttribute('aria-pressed')).toBeNull();
    expect(await moves(1500)).toBe(false);
  });

  it('Enlarge shows whichever copy is selected, so the dialog and the figure share one state', async () => {
    await open('figure');
    await loaded(IN_PAGE, STILL);

    await enlarge().click();
    await dialog().waitFor();
    expect(await showsSrc(IN_DIALOG), 'still by default').toMatch(STILL);
    await page.keyboard.press('Escape');
    await dialog().waitFor({ state: 'hidden' });

    await toggle('Play animation').click();
    await enlarge().click();
    await dialog().waitFor();
    expect(await showsSrc(IN_DIALOG), 'the animated copy once Play animation was pressed').toMatch(ANIMATED);
    await shot('Figure-enlarged-playing-1440x1000.png');
    await page.keyboard.press('Escape');
    await dialog().waitFor({ state: 'hidden' });

    await toggle('Pause animation').click();
    await enlarge().click();
    await dialog().waitFor();
    expect(await showsSrc(IN_DIALOG), 'and the still copy again once it was paused').toMatch(STILL);
  });

  it('under prefers-reduced-motion the figure is still, has no toggle, and says why', async () => {
    await open('figure', DESKTOP, { reducedMotion: 'reduce' });
    await note().waitFor();

    expect(await note().textContent()).toBe(REDUCED_NOTE);
    expect(await anyToggle().count()).toBe(0);
    expect(await showsSrc(IN_PAGE)).toMatch(STILL);
    await enlarge().click();
    await dialog().waitFor();
    expect(await showsSrc(IN_DIALOG), 'the enlarged copy is still too').toMatch(STILL);
    await shot('Figure-reduced-motion-1440x1000.png');
  });

  it('goes still at once when reduced motion is switched on while it plays, in the figure and in the open dialog, and does not restart when it is switched off', async () => {
    await open('figure', DESKTOP, { reducedMotion: 'no-preference' });
    await toggle('Play animation').click();
    await loaded(IN_PAGE, ANIMATED);
    await enlarge().click();
    await dialog().waitFor();
    await loaded(IN_DIALOG, ANIMATED);
    // "At once" means the very render that shows the note already has the still copy, in the figure and in the dialog: record
    // both the moment the note first appears, so a figure that only stills itself a moment later is caught.
    await page.evaluate(() => {
      const figure = document.querySelector('figure.kit-figure') as HTMLElement;
      new MutationObserver((_records, observer) => {
        if (!figure.querySelector('.kit-figure-motion-note')) return;
        (window as any).__whenNoteAppeared = {
          figure: figure.querySelector(':scope > img')?.getAttribute('src'),
          dialog: figure.querySelector('.kit-viewport img')?.getAttribute('src'),
        };
        observer.disconnect();
      }).observe(figure, { childList: true, subtree: true, attributes: true });
    });

    await page.emulateMedia({ reducedMotion: 'reduce' });

    await loaded(IN_DIALOG, STILL);
    const seen = await page.evaluate(() => (window as any).__whenNoteAppeared);
    expect(seen.figure, 'the figure was already still in the render that showed the note').toMatch(STILL);
    expect(seen.dialog, 'and so was the open dialog').toMatch(STILL);
    expect(await dialog().evaluate((element: HTMLDialogElement) => element.open), 'the dialog stays open').toBe(true);
    expect(await showsSrc(IN_PAGE), 'the figure behind it is still too').toMatch(STILL);
    expect(await note().textContent()).toBe(REDUCED_NOTE);
    expect(await anyToggle().count(), 'the toggle is replaced by the note').toBe(0);

    await page.keyboard.press('Escape');
    await dialog().waitFor({ state: 'hidden' });
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await toggle('Play animation').waitFor();
    expect(await toggle('Pause animation').count(), 'it reads Play animation again, not Pause').toBe(0);
    expect(await showsSrc(IN_PAGE), 'the learner has to press Play animation again: nothing restarts by itself').toMatch(STILL);
    expect(await note().count()).toBe(0);
  });

  it('plays and pauses from the keyboard with Space and Enter, keeps focus on the toggle, and shows a focus ring', async () => {
    await open('figure');
    await loaded(IN_PAGE, STILL);
    const focusIsOnToggle = (): Promise<boolean> =>
      page.evaluate(() => document.activeElement?.classList.contains('kit-figure-motion') ?? false);
    await toggle('Play animation').focus();

    await page.keyboard.press('Space');
    await loaded(IN_PAGE, ANIMATED);
    expect(await focusIsOnToggle()).toBe(true);
    await page.keyboard.press('Enter');
    await loaded(IN_PAGE, STILL);

    expect(await focusIsOnToggle()).toBe(true);
    const outline = await toggle('Play animation').evaluate((button: HTMLElement) => getComputedStyle(button).outlineStyle);
    expect(outline, 'the focused toggle draws a ring').not.toBe('none');
  });

  it('has no horizontal overflow at 390x844 with the toggle, playing or still', async () => {
    await open('figure', NARROW);
    await loaded(IN_PAGE, STILL);
    expect(await overflowOf(['html', '.manual', 'figure.kit-figure', 'figure.kit-figure figcaption'])).toEqual([]);
    await shot('Figure-still-toggle-390x844.png', page.locator('figure.kit-figure'));

    await toggle('Play animation').click();
    await loaded(IN_PAGE, ANIMATED);
    expect(await overflowOf(['html', '.manual', 'figure.kit-figure', 'figure.kit-figure figcaption'])).toEqual([]);
  });

  it.each([
    ['390x844', NARROW],
    ['the ~454 px manual column', COLUMN],
  ])('has no horizontal overflow at %s with the reduced-motion note in place of the toggle', async (_name, viewport) => {
    await open('figure', viewport, { reducedMotion: 'reduce' });
    await note().waitFor();

    expect(await overflowOf(['html', '.manual', 'figure.kit-figure', 'figure.kit-figure figcaption'])).toEqual([]);
    if (viewport === NARROW) await shot('Figure-reduced-motion-390x844.png', page.locator('figure.kit-figure'));
  });
});

describe('FlowStepper', () => {
  const TITLE = 'How one turn loads its instructions';
  const ORDER = ['start', 'match', 'dispatch', 'verdict', 'done'];

  /** The page's own stepper. Enlarge's dialog sits inside the figure's caption and holds a second copy, data-flow-view="enlarged". */
  const flowRoot = () => page.locator('figure.flow[data-flow-view="page"]');
  const flow = () => flowRoot().locator(':scope > .flow-body');
  const head = () => flowRoot().locator(':scope > .flow-head');
  const node = (id: string) => flow().locator(`[data-flow-node="${id}"]`);
  const choice = (toggle: string, value: string) => flow().locator(`[data-flow-toggle="${toggle}"][data-flow-choice="${value}"]`);
  const prev = () => flow().getByRole('button', { name: 'Prev', exact: true });
  const next = () => flow().getByRole('button', { name: 'Next', exact: true });
  const badge = (): Promise<string> => flow().locator('.flow-badge').textContent();
  const selectedIds = (): Promise<string[]> => flow().locator('[data-flow-node][aria-pressed="true"]')
    .evaluateAll((nodes: HTMLElement[]) => nodes.map((element) => element.dataset.flowNode ?? ''));
  const focusedNode = (): Promise<string | undefined> =>
    page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.flowNode);
  const isFocused = (locator: { evaluate: (fn: (element: HTMLElement) => boolean) => Promise<boolean> }): Promise<boolean> =>
    locator.evaluate((element: HTMLElement) => element === document.activeElement);
  const tags = (): Promise<Record<string, string>> => flow().locator('[data-flow-node]').evaluateAll((nodes: HTMLElement[]) =>
    Object.fromEntries(nodes.map((element) => [element.dataset.flowNode, element.querySelector('.flow-tag')?.textContent?.trim() ?? ''])));
  const tones = (): Promise<Record<string, string>> => flow().locator('[data-flow-node]').evaluateAll((nodes: HTMLElement[]) =>
    Object.fromEntries(nodes.map((element) => [element.dataset.flowNode, /tone-(\w+)/.exec(element.className)?.[1] ?? 'none'])));

  it('draws every node as a button with its status tag, the walk buttons, a text version and an inspector that asks for a pick', async () => {
    await open('flow');

    expect(await flow().locator('[data-flow-node]').evaluateAll((nodes: HTMLElement[]) => nodes.map((element) => element.dataset.flowNode))).toEqual(ORDER);
    expect(await flow().locator('[data-flow-node][aria-pressed="false"]').count()).toBe(5);
    // The toggles start at "matches the skill" and "explicit list", so the outcome already words two of the nodes.
    expect(await tags()).toEqual({ start: 'eager', match: '✓ matched', dispatch: '✓ allowed', verdict: '', done: '' });
    expect(await badge()).toBe('5 steps');
    expect(await flow().locator('.flow-inspector').textContent()).toContain('Select a step, or press Next to walk the flow.');
    expect(await flow().getByRole('button', { name: 'Play', exact: true }).count()).toBe(1);
    expect(await head().locator('.flow-title').textContent()).toBe(TITLE);
    expect(await flow().locator('.flow-edge').allTextContents()).toEqual(['↓ then Match a skill', '↓ if a skill matches, then Dispatch QA', '↓ then Write the verdict']);
    await shot('FlowStepper-fresh-1440x1000.png');
  });

  it('reads the selected node in a polite inspector, and deselects it on a second click', async () => {
    await open('flow');
    const inspector = flow().locator('.flow-inspector');
    expect(await inspector.getAttribute('role')).toBe('status');
    expect(await inspector.getAttribute('aria-live')).toBe('polite');

    await node('match').click();

    expect(await selectedIds()).toEqual(['match']);
    expect(await inspector.locator('.flow-inspector-title').textContent()).toBe('Match a skill to the prompt');
    expect(await inspector.textContent()).toContain('qa-review is revealed only when the prompt matches its description.');
    expect(await inspector.locator('.flow-status').textContent()).toBe('For current choices: ✓ matched');
    expect(await badge()).toBe('Step 2 of 5');
    expect(await node('match').getAttribute('aria-controls')).toBe(await inspector.getAttribute('id'));

    await node('match').click();
    expect(await selectedIds()).toEqual([]);
    expect(await badge()).toBe('5 steps');
  });

  it('can be walked by the keyboard alone, with Prev and Next disabled at the ends and focus kept where it was', async () => {
    await open('flow');
    expect(await prev().getAttribute('aria-disabled')).toBe('true');
    expect(await next().getAttribute('aria-disabled')).toBe('false');
    await node('start').focus();

    await page.keyboard.press('ArrowDown');
    expect(await focusedNode()).toBe('match');
    await page.keyboard.press('ArrowUp');
    expect(await focusedNode()).toBe('start');
    await page.keyboard.press('End');
    expect(await focusedNode()).toBe('done');
    await page.keyboard.press('ArrowDown');
    expect(await focusedNode(), 'the vertical group stops at its end').toBe('done');
    await page.keyboard.press('Home');
    expect(await focusedNode()).toBe('start');
    expect(await selectedIds(), 'moving focus is not choosing').toEqual([]);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Enter');
    expect(await selectedIds()).toEqual(['match']);
    await page.keyboard.press('Space');
    expect(await selectedIds()).toEqual([]);

    await next().focus();
    for (const id of ORDER) {
      await page.keyboard.press('Enter');
      expect(await selectedIds()).toEqual([id]);
    }
    expect(await next().getAttribute('aria-disabled')).toBe('true');
    await page.keyboard.press('Enter');
    expect(await selectedIds(), 'Next at the end does nothing').toEqual(['done']);
    expect(await isFocused(next()), 'and focus stays on it').toBe(true);

    await prev().focus();
    for (const id of [...ORDER].reverse().slice(1)) {
      await page.keyboard.press('Enter');
      expect(await selectedIds()).toEqual([id]);
    }
    expect(await prev().getAttribute('aria-disabled')).toBe('true');
    await page.keyboard.press('Enter');
    expect(await selectedIds()).toEqual(['start']);
    expect(await isFocused(prev())).toBe(true);
  });

  it('keeps the node list to one stop in the Tab order: arrow to a node, Tab leaves the list, Shift+Tab comes back to that node', async () => {
    await open('flow');
    await node('start').focus();
    await page.keyboard.press('ArrowDown');
    expect(await focusedNode()).toBe('match');

    await page.keyboard.press('Tab');
    expect(await focusedNode(), 'Tab does not step on to the next node').toBeUndefined();
    expect(await isFocused(prev()), 'it goes to the control after the list').toBe(true);
    await page.keyboard.press('Shift+Tab');
    expect(await focusedNode(), 'and Shift+Tab returns to the node that last had focus').toBe('match');
  });

  it('starts the node list at its first node, and at the selected node once Next has chosen one', async () => {
    await open('flow');
    const tabStops = (): Promise<string[]> => flow().locator('[data-flow-node]')
      .evaluateAll((nodes: HTMLElement[]) => nodes.filter((element) => element.tabIndex === 0).map((element) => element.dataset.flowNode ?? ''));
    expect(await tabStops()).toEqual(['start']);

    await next().focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    expect(await selectedIds()).toEqual(['match']);
    expect(await tabStops(), 'the stop follows the walk while no node has had focus').toEqual(['match']);
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Shift+Tab');
    expect(await focusedNode(), 'Shift+Tab from the walk buttons enters the list at the selected node').toBe('match');
  });

  it('feeds the toggles to the outcome: the text and the tints change, and every tint has its word', async () => {
    await open('flow');
    const outcome = flow().locator('.flow-outcome');
    expect(await outcome.getAttribute('role')).toBe('status');
    expect(await outcome.getAttribute('aria-live')).toBe('polite');
    expect(await choice('prompt', 'match').getAttribute('aria-pressed')).toBe('true');
    expect(await choice('policy', 'list').getAttribute('aria-pressed')).toBe('true');
    expect(await outcome.textContent()).toContain('qa-review loads and the QA agent runs.');
    expect(await tones()).toMatchObject({ match: 'allowed', dispatch: 'allowed', start: 'none' });

    await choice('policy', 'empty').click();

    expect(await outcome.textContent()).toContain('The marketplace is empty, so qa-review never installs.');
    expect(await choice('policy', 'empty').getAttribute('aria-pressed')).toBe('true');
    expect(await choice('policy', 'list').getAttribute('aria-pressed')).toBe('false');
    expect(await tones()).toMatchObject({ match: 'allowed', dispatch: 'refused' });
    expect(await tags()).toMatchObject({ dispatch: '✕ refused', match: '✓ matched', start: 'eager' });

    await choice('prompt', 'miss').click();

    expect(await outcome.textContent()).toContain('No skill matches, so only the eager rules apply.');
    expect(await tones()).toMatchObject({ match: 'refused', dispatch: 'caution' });
    const untagged = await flow().locator('[data-flow-node][class*="tone-"]').evaluateAll((nodes: HTMLElement[]) =>
      nodes.filter((element) => (element.querySelector('.flow-tag')?.textContent?.replace(/[✓✕!i]/g, '').trim() ?? '') === '').length);
    expect(untagged, 'a tint without a word would be colour alone').toBe(0);
    await node('dispatch').click();
    expect(await flow().locator('.flow-inspector .flow-status').textContent()).toBe('For current choices: ! skipped');
    expect(await flow().locator('.flow-inspector .flow-inspector-detail').textContent()).toContain('Normal role:');
    await shot('FlowStepper-whatif-1440x1000.png');
  });

  it('keeps the toggles reachable by arrow keys within their own group', async () => {
    await open('flow');
    await choice('prompt', 'match').focus();

    await page.keyboard.press('ArrowRight');
    expect(await isFocused(choice('prompt', 'miss'))).toBe(true);
    await page.keyboard.press('ArrowRight');
    expect(await isFocused(choice('prompt', 'miss')), 'the group stops at its end').toBe(true);
    await page.keyboard.press('Enter');
    expect(await choice('prompt', 'miss').getAttribute('aria-pressed')).toBe('true');
  });

  it('lists every node, label and detail, in the authored order in a closed text version', async () => {
    await open('flow');
    const text = flow().locator('details.flow-text');

    expect(await text.getAttribute('open')).toBeNull();
    expect(await text.locator('summary').textContent()).toBe('Text version');
    await text.locator('summary').click();
    const items = await text.locator('ol > li').allTextContents();

    expect(items).toHaveLength(5);
    expect(items[0]).toBe('Start turn — Mandatory instructions load now, before anything is matched.');
    expect(items[4]).toBe('Finish — The turn ends and the verdict file is the only change.');
  });

  it('tells the caller about each change, and not about the first render', async () => {
    await open('flow');
    expect(await page.getByTestId('change').textContent()).toBe('none');
    // onChange runs in an effect after the commit, so wait for the line to show it rather than read it once.
    const reported = (text: string): Promise<unknown> => page.waitForFunction(
      (expected: string) => document.querySelector('[data-testid="change"]')?.textContent === expected, text);

    await node('verdict').click();
    await reported('verdict | match | list');

    await choice('policy', 'empty').click();
    await reported('verdict | match | empty');
  });
});

describe('FlowStepper: Play, reduced motion and Enlarge', () => {
  const flowRoot = () => page.locator('figure.flow[data-flow-view="page"]');
  const flow = () => flowRoot().locator(':scope > .flow-body');
  const head = () => flowRoot().locator(':scope > .flow-head');
  const selectedIds = (): Promise<string[]> => flow().locator('[data-flow-node][aria-pressed="true"]')
    .evaluateAll((nodes: HTMLElement[]) => nodes.map((element) => element.dataset.flowNode ?? ''));
  const play = () => flow().getByRole('button', { name: /^(Play|Pause)$/ });

  it('never autoplays; Play steps through the order from the first node and stops itself on the last', async () => {
    await open('flow', DESKTOP, { clock: true });
    await page.clock.pauseAt(Date.now() + 60_000);

    await page.clock.runFor(30_000);
    expect(await selectedIds(), 'a long time passes and nothing moves on its own').toEqual([]);

    await play().click();
    expect(await selectedIds(), 'Play starts at the first node').toEqual(['start']);
    expect(await play().textContent()).toBe('Pause');
    for (const id of ['match', 'dispatch', 'verdict', 'done']) {
      await page.clock.runFor(1600);
      expect(await selectedIds()).toEqual([id]);
    }
    expect(await play().textContent(), 'it stops on the last node').toBe('Play');
    await page.clock.runFor(10_000);
    expect(await selectedIds()).toEqual(['done']);
  });

  it('Pause stops it where it is, and stepping by hand stops it too', async () => {
    await open('flow', DESKTOP, { clock: true });
    await page.clock.pauseAt(Date.now() + 60_000);

    await play().click();
    await page.clock.runFor(1600);
    expect(await selectedIds()).toEqual(['match']);
    await play().click();
    expect(await play().textContent()).toBe('Play');
    await page.clock.runFor(10_000);
    expect(await selectedIds(), 'paused means paused').toEqual(['match']);

    await play().click();
    expect(await selectedIds(), 'Play carries on from the middle').toEqual(['match']);
    await flow().getByRole('button', { name: 'Next', exact: true }).click();
    expect(await selectedIds()).toEqual(['dispatch']);
    expect(await play().textContent(), 'a hand step stops Play').toBe('Play');
    await page.clock.runFor(10_000);
    expect(await selectedIds()).toEqual(['dispatch']);
  });

  it('plays again from the first node after it has finished', async () => {
    await open('flow', DESKTOP, { clock: true });
    await page.clock.pauseAt(Date.now() + 60_000);
    await play().click();
    await page.clock.runFor(1600 * 4);
    expect(await selectedIds()).toEqual(['done']);

    await play().click();

    expect(await selectedIds()).toEqual(['start']);
    expect(await play().textContent()).toBe('Pause');
  });

  it('adds no motion under prefers-reduced-motion: Play still steps and nothing in the document animates', async () => {
    await open('flow', DESKTOP, { clock: true, reducedMotion: 'reduce' });
    await page.clock.pauseAt(Date.now() + 60_000);
    await flow().waitFor();
    const transition = (): Promise<string> => flow().locator('[data-flow-node]').first()
      .evaluate((element: HTMLElement) => getComputedStyle(element).transitionDuration.split(',')[0]?.trim() ?? '');
    await page.waitForFunction(() => document.querySelector('figure.flow')?.getAttribute('data-motion') === 'reduced');

    await play().click();
    for (let step = 0; step < 4; step += 1) await page.clock.runFor(1600);

    expect(await selectedIds(), 'Play still steps').toEqual(['done']);
    expect(await page.evaluate(() => document.getAnimations().length), 'and nothing animates').toBe(0);
    expect(await transition()).toBe('0s');
  });

  it('does transition colours when motion is allowed, and follows the setting if it changes while the page is open', async () => {
    await open('flow', DESKTOP, { reducedMotion: 'no-preference' });
    // The node transitions three properties at once; they share one duration.
    const transition = (): Promise<string> => flow().locator('[data-flow-node]').first()
      .evaluate((element: HTMLElement) => getComputedStyle(element).transitionDuration.split(',')[0]?.trim() ?? '');
    const motion = (): Promise<string | null> => flowRoot().getAttribute('data-motion');

    expect(await motion()).toBe('ok');
    expect(await transition()).toBe('0.12s');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.waitForFunction(() => document.querySelector('figure.flow')?.getAttribute('data-motion') === 'reduced');
    expect(await transition()).toBe('0s');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.waitForFunction(() => document.querySelector('figure.flow')?.getAttribute('data-motion') === 'ok');
  });

  it('Enlarge shows the same stepper in a dialog, sharing its state, and gives focus back', async () => {
    await open('flow');
    const enlarge = head().getByRole('button', { name: 'Enlarge ⤢', exact: true });
    const dialog = page.getByRole('dialog', { name: 'How one turn loads its instructions' });
    const inDialog = (selector: string) => dialog.locator(`figure.flow.is-enlarged ${selector}`);
    await flow().locator('[data-flow-node="match"]').click();

    await enlarge.click();
    await dialog.waitFor();

    expect(await inDialog('[data-flow-node]').count()).toBe(5);
    expect(await inDialog('[data-flow-node="match"]').getAttribute('aria-pressed'), 'the selection carries into the dialog').toBe('true');
    expect(await inDialog('.flow-badge').textContent()).toBe('Step 2 of 5');
    expect(await dialog.getByRole('button', { name: 'Enlarge ⤢', exact: true }).count(), 'no Enlarge inside Enlarge').toBe(0);
    expect(await inDialog('details.flow-text').count(), 'the text version stays on the page').toBe(0);
    await shot('FlowStepper-enlarged-1440x1000.png');

    await inDialog('[data-flow-node="verdict"]').click();
    await inDialog('[data-flow-toggle="policy"][data-flow-choice="empty"]').click();
    expect(await inDialog('.flow-inspector-title').textContent()).toBe('Write the verdict');
    expect(await inDialog('.flow-outcome').textContent()).toContain('The marketplace is empty');
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });

    expect(await selectedIds(), 'what was chosen in the dialog is what the page shows').toEqual(['verdict']);
    expect(await flow().locator('[data-flow-toggle="policy"][data-flow-choice="empty"]').getAttribute('aria-pressed')).toBe('true');
    await page.waitForFunction(() => (document.activeElement as HTMLElement | null)?.classList.contains('kit-enlarge'));
  });

  it('plays inside the dialog too, because it is the same state', async () => {
    await open('flow', DESKTOP, { clock: true });
    await page.clock.pauseAt(Date.now() + 60_000);
    await head().getByRole('button', { name: 'Enlarge ⤢', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'How one turn loads its instructions' });
    await dialog.waitFor();

    await dialog.getByRole('button', { name: 'Play', exact: true }).click();
    await page.clock.runFor(1600);

    expect(await dialog.locator('[data-flow-node][aria-pressed="true"]').getAttribute('data-flow-node')).toBe('match');
    expect(await dialog.locator('.flow-badge').textContent()).toBe('Step 2 of 5');
  });

  it('has no horizontal overflow at the ~454 px manual column, the stepper in the page or enlarged', async () => {
    await open('flow', { width: 1250, height: 900 });
    expect(await overflowOf(['.manual', 'figure.flow[data-flow-view="page"]'])).toEqual([]);

    await head().getByRole('button', { name: 'Enlarge ⤢', exact: true }).click();
    await page.getByRole('dialog').waitFor();
    expect(await overflowOf(['dialog.kit-dialog'])).toEqual([]);
    expect(await dialogInsideViewport()).toBe(true);
  });

  it('has no horizontal overflow at 390x844, the stepper in the page, text version open, or enlarged', async () => {
    await open('flow', { width: 390, height: 844 });
    await flow().locator('[data-flow-node="dispatch"]').click();
    await flow().locator('[data-flow-toggle="policy"][data-flow-choice="empty"]').click();
    expect(await overflowOf(['html', '.manual', 'figure.flow[data-flow-view="page"]'])).toEqual([]);
    await shot('FlowStepper-390x844.png', flowRoot());

    await flow().locator('details.flow-text summary').click();
    expect(await overflowOf(['html', '.manual', 'figure.flow[data-flow-view="page"]', 'details.flow-text'])).toEqual([]);

    await head().getByRole('button', { name: 'Enlarge ⤢', exact: true }).click();
    await page.getByRole('dialog').waitFor();
    expect(await overflowOf(['dialog.kit-dialog'])).toEqual([]);
    expect(await dialogInsideViewport()).toBe(true);
    await shot('FlowStepper-enlarged-390x844.png');
  });
});

/** The selectors, among those given, whose content is wider than the box that holds it. */
const overflowOf = (selectors: string[]): Promise<string[]> => page.evaluate((list: string[]) =>
  list.filter((selector) => {
    const element = document.querySelector(selector) as HTMLElement;
    return element.scrollWidth > element.clientWidth + 1;
  }), selectors);

const dialogInsideViewport = (): Promise<boolean> => page.evaluate(() => {
  const box = (document.querySelector('dialog.kit-dialog') as HTMLElement).getBoundingClientRect();
  return box.left >= 0 && box.top >= 0 && box.right <= window.innerWidth && box.bottom <= window.innerHeight;
});
