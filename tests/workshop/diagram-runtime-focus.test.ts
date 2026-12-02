import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { diagramAppBrowser } from './helpers/diagram-app-browser';

// When is a figure on show, and what does it do with a key while it is not? A presenter chooses a node, the deck moves on, and the node
// still holds focus: if the figure then went on taking ArrowLeft, ArrowRight, Space and Enter, the deck would look frozen while the
// keys stepped a figure nobody can see. Reveal.js hides every slide but the one in view with `hidden` and aria-hidden="true", and the
// Teaching SPA scrolls from screen to screen under a bar it keeps over the top of the window (its stylesheet says so in scroll-padding).
//
// The runtime (workshop/spa/src/content/diagram-runtime.mjs) is driven in a real browser, on a page of its own, by the helper the
// other diagram specs use. Where no Playwright is found, as on the CI runners, these are skipped and not failed; `npm run
// test:diagrams` runs the same behavior against the built Reveal.js deck and the built Teaching SPA.
const launcher = new URL('../../scripts/spa/lib/playwright.mjs', import.meta.url).href;
const { playwrightCandidates } = (await import(/* @vite-ignore */ launcher)) as { playwrightCandidates: () => string[] };
const browserFound = playwrightCandidates().length > 0;

const FIGURE = '#qa-root figure.diagram';
const ID = 'm5c-synergy'; // six edges

interface KeyAtDocument {
  readonly key: string;
  readonly fromDocument: boolean;
  readonly prevented: boolean;
}

let harness: Awaited<ReturnType<typeof diagramAppBrowser>>;
let page: any;

const badge = (): Promise<string> => page.locator(`${FIGURE} [data-diagram-badge]`).textContent();
const focusFirstNode = (): Promise<void> => page.locator(`${FIGURE} [data-node-id]`).first().focus();
const heldBy = (): Promise<string> => page.evaluate(() => document.activeElement?.tagName ?? 'nothing');

/** Records every keydown that reaches the document: which key, whether the figure handed it on as a key of its own, and whether it was prevented. */
const listen = (): Promise<void> =>
  page.evaluate(() => {
    const seen: unknown[] = [];
    (window as any).seen = seen;
    document.addEventListener('keydown', (event) => seen.push({ key: event.key, fromDocument: event.target === document, prevented: event.defaultPrevented }));
  });
const seen = (): Promise<KeyAtDocument[]> => page.evaluate(() => (window as any).seen);

/** Binds the figure the way the Reveal.js deck does: with no relay, because Reveal.js hears every key that reaches the document. */
const bindAsRevealDoes = (): Promise<void> =>
  page.evaluate((selector: string) => {
    const qa = (window as any).qa;
    qa.dispose();
    qa.bindFigure(document.querySelector(selector));
  }, FIGURE);

/** Puts the figure where the window shows none of it, or only a part, with focus left on the node it was on. */
const placeFigure = (css: string): Promise<void> =>
  page.evaluate(
    ([selector, style]: [string, string]) => {
      (document.querySelector(selector) as HTMLElement).style.cssText = style;
    },
    [FIGURE, css],
  );

// A figure of a known size (left alone, a fixed figure shrinks to nothing and grows to thousands of pixels high), so that where its
// edges fall in the 720px window is not left to the layout of the page.
const SIZED = 'position: fixed; left: 0; width: 900px; height: 420px; overflow: hidden;';
const ABOVE = `${SIZED} top: -4000px;`;
const BELOW = `${SIZED} top: 4000px;`;
const UNDER_THE_BAR = `${SIZED} top: -300px;`; // its bottom edge is 120px down

describe.skipIf(!browserFound)(`a diagram figure that is not on show${browserFound ? '' : ' (no Playwright found: set SPA_QA_PLAYWRIGHT_MODULE)'}`, () => {
  beforeAll(async () => {
    harness = await diagramAppBrowser();
  }, 60_000);
  beforeEach(async () => {
    page = await harness.browser.newPage();
    page.setDefaultTimeout(15_000); // the whole suite runs beside this file, so a page can be slow to answer
    page.setDefaultNavigationTimeout(25_000);
    await page.goto(harness.base);
    await page.waitForFunction(() => Boolean((window as any).qa));
    await page.evaluate((id: string) => (window as any).qa.mountShared(id), ID);
  });
  afterEach(async () => {
    await page?.close();
  });
  afterAll(async () => {
    await harness?.close();
  });

  it('steps with ArrowRight while it is on show, and the deck does not hear the key', async () => {
    await focusFirstNode();
    await listen();

    await page.keyboard.press('ArrowRight');

    expect(await badge()).toBe('Step 1 of 6');
    expect(await seen()).toEqual([]);
  });

  it('takes no arrow inside an aria-hidden element, as Reveal.js hides a slide, and the arrow goes on to the deck', async () => {
    await bindAsRevealDoes();
    await page.evaluate(() => document.querySelector('#qa-root')!.setAttribute('aria-hidden', 'true'));
    await focusFirstNode();
    await listen();

    await page.keyboard.press('ArrowRight');

    expect(await badge()).toBe('Overview');
    expect(await seen()).toEqual([{ key: 'ArrowRight', fromDocument: false, prevented: false }]);
  });

  it('takes no arrow inside a hidden element that is still drawn, as Reveal.js leaves the slides near the one in view', async () => {
    await bindAsRevealDoes();
    await page.evaluate(() => {
      const slide = document.querySelector('#qa-root') as HTMLElement;
      slide.setAttribute('hidden', '');
      slide.style.setProperty('display', 'block', 'important'); // Reveal.js sets the attribute and then shows the slide anyway, so it is the attribute that must be read
    });
    const drawn = await page.evaluate((selector: string) => (document.querySelector(selector) as HTMLElement).getBoundingClientRect().height > 0, FIGURE);
    await listen();

    await page.evaluate((selector: string) => {
      const node = document.querySelector(selector) as HTMLElement;
      node.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }));
    }, `${FIGURE} [data-node-id]`);

    expect(drawn).toBe(true);
    expect(await seen()).toEqual([{ key: 'ArrowLeft', fromDocument: false, prevented: false }]);
  });

  it('does not keep Space from the deck inside an aria-hidden element, and does while it is on show', async () => {
    await bindAsRevealDoes();
    await focusFirstNode();
    await listen();
    await page.keyboard.press('Space');
    const onShow = await seen();
    await page.evaluate(() => document.querySelector('#qa-root')!.setAttribute('aria-hidden', 'true'));
    await page.keyboard.press('Space');

    expect(onShow).toEqual([]);
    expect((await seen()).map((entry) => entry.key)).toEqual([' ']);
  });

  it('takes no arrow while it is above the window, and hands it to the deck as a key of the document', async () => {
    await focusFirstNode();
    await listen();
    await placeFigure(ABOVE);

    await page.keyboard.press('ArrowRight');

    expect(await badge()).toBe('Overview');
    expect(await seen()).toEqual([{ key: 'ArrowRight', fromDocument: true, prevented: false }]);
  });

  it('takes no arrow while it is below the window', async () => {
    await focusFirstNode();
    await listen();
    await placeFigure(BELOW);

    await page.keyboard.press('ArrowLeft');

    expect(await badge()).toBe('Overview');
    expect(await seen()).toEqual([{ key: 'ArrowLeft', fromDocument: true, prevented: false }]);
  });

  it('is out of sight when only the part of it under the bar the page keeps over its top is in the window', async () => {
    await focusFirstNode();
    await listen();
    await page.evaluate(() => (document.documentElement.style.scrollPaddingTop = '200px'));
    await placeFigure(UNDER_THE_BAR);

    await page.keyboard.press('ArrowRight');

    expect(await badge()).toBe('Overview');
    expect(await seen()).toEqual([{ key: 'ArrowRight', fromDocument: true, prevented: false }]);
  });

  it('is on show when the same part of it is in the window and the page keeps no bar over its top', async () => {
    await focusFirstNode();
    await listen();
    await page.evaluate(() => (document.documentElement.style.scrollPaddingTop = '0px'));
    await placeFigure(UNDER_THE_BAR);

    await page.keyboard.press('ArrowRight');

    expect(await badge()).toBe('Step 1 of 6');
    expect(await seen()).toEqual([]);
  });

  it('lets go of the keyboard when an arrow reaches it out of sight, so that the deck has it when it comes back', async () => {
    await focusFirstNode();
    await placeFigure(ABOVE);

    await page.keyboard.press('ArrowRight');

    expect(await heldBy()).toBe('BODY');
  });

  it('lets go of the keyboard when the arrow it handed to the deck has moved the deck on', async () => {
    await focusFirstNode();
    for (let step = 0; step < 6; step += 1) await page.keyboard.press('ArrowRight'); // to the last step: none is left to give
    await page.evaluate(
      ([selector, above]: [string, string]) => {
        // The deck of the Teaching SPA moves on when it hears the arrow: it scrolls the screen the figure is on out of the window.
        document.addEventListener('keydown', (event) => {
          if (event.target === document) (document.querySelector(selector) as HTMLElement).style.cssText = above;
        });
      },
      [FIGURE, ABOVE],
    );

    await page.keyboard.press('ArrowRight');

    expect(await heldBy()).toBe('BODY');
  });

  it('keeps focus on a figure that is on show when an arrow reaches it with no step to give', async () => {
    await focusFirstNode();
    for (let step = 0; step < 6; step += 1) await page.keyboard.press('ArrowRight');

    await page.keyboard.press('ArrowRight');

    expect(await page.evaluate(() => document.activeElement?.hasAttribute('data-node-id'))).toBe(true);
  });

  it('does not keep Space from the deck inside an aria-hidden tree, and does while it is on show', async () => {
    await page.evaluate(() => {
      const qa = (window as any).qa;
      qa.dispose();
      const root = document.querySelector('#qa-root')!;
      root.innerHTML = qa.renderTree(qa.parseTree(qa.tree), { idPrefix: 'focus' });
      qa.bindFigure(root.querySelector('figure.tree'));
    });
    await listen();
    await page.locator('#qa-root .tree__leaf').first().focus();
    await page.keyboard.press('Space');
    const onShow = await seen();
    await page.evaluate(() => document.querySelector('#qa-root')!.setAttribute('aria-hidden', 'true'));
    await page.keyboard.press('Space');

    expect(onShow).toEqual([]);
    expect((await seen()).map((entry) => entry.key)).toEqual([' ']);
  });
});
