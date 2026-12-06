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

/** One screenshot per behaviour, into the evidence folder when the run names one, once the dialog's short fade-in has settled. */
async function shot(name: string): Promise<void> {
  const dir = process.env.LAB_STUDIO_QA_SCREENSHOT_DIR;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  await page.waitForFunction(() => document.getAnimations().length === 0);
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

  it('has no horizontal overflow at 390x844, with the figure closed or enlarged', async () => {
    await open('figure', NARROW);
    await imageLoaded();
    expect(await overflowOf(['html', '.manual', 'figure.kit-figure'])).toEqual([]);
    await shot('Figure-closed-390x844.png');

    await parts().enlarge.click();
    await parts().dialog.waitFor();
    expect(await overflowOf(['dialog.kit-dialog'])).toEqual([]);
    expect(await dialogInsideViewport()).toBe(true);
    await shot('Figure-enlarged-390x844.png');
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
