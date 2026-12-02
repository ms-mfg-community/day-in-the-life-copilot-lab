import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { diagramAppBrowser } from '../../../../tests/workshop/helpers/diagram-app-browser';

// Playwright is discovered by the repository's existing launcher, rather than a new dependency.
let harness: Awaited<ReturnType<typeof diagramAppBrowser>>;
let page: any;
const ID = 'm5c-synergy';

const state = () => page.locator('#qa-root figure.diagram').evaluate((figure: HTMLElement) => ({
  pressed: [...figure.querySelectorAll('[data-node-id][aria-pressed="true"]')].map((node) => node.getAttribute('data-node-id')),
  current: [...figure.querySelectorAll('.diagram__wire.is-current')].map((wire) => Number(wire.getAttribute('data-index'))),
  active: [...figure.querySelectorAll('.diagram__wire.is-active')].map((wire) => Number(wire.getAttribute('data-index'))),
  title: figure.querySelector('.diagram__detail-title')?.textContent,
}));

beforeAll(async () => { harness = await diagramAppBrowser(); }, 60_000);
beforeEach(async () => {
  page = await harness.browser.newPage();
  page.setDefaultTimeout(5_000);
  page.setDefaultNavigationTimeout(20_000);
  page.on('pageerror', (error: Error) => console.error(error.message));
  await page.goto(harness.base);
  await page.waitForFunction(() => Boolean((window as any).qa));
  await page.evaluate((id: string) => (window as any).qa.mountShared(id), ID);
});
afterEach(async () => { await page?.close(); });
afterAll(async () => { await harness?.close(); });

describe('shared diagram application lifecycle', () => {
  it('keeps node inspection and edge stepping mutually exclusive across repeated transitions', async () => {
    // Arrange: the real M5c description and the actual source block rendered by the SPA.
    const figure = page.locator('#qa-root figure.diagram');
    const ids = await figure.locator('[data-node-id]').evaluateAll((nodes: HTMLElement[]) => nodes.map((node) => node.dataset.nodeId));
    await figure.locator('[data-node-id]').nth(0).click();

    // Act / assert: replacing a node, stepping, then inspecting must clear the prior state.
    await figure.locator('[data-node-id]').nth(1).click();
    expect((await state()).pressed).toEqual([ids[1]]);
    await figure.locator('[data-diagram-next]').click();
    expect(await state()).toMatchObject({ pressed: [], current: [0], active: [0] });
    await figure.locator('[data-node-id]').nth(0).click();
    expect(await state()).toMatchObject({ pressed: [ids[0]], current: [] });
    await figure.locator('[data-diagram-next]').click();
    await figure.locator('[data-diagram-prev]').click();
    expect(await state()).toMatchObject({ pressed: [], current: [], active: [], title: 'Overview' });
  });

  it('disposes the SPA figure listeners so detached screens cannot keep responding', async () => {
    const figure = page.locator('#qa-root figure.diagram');
    await figure.locator('[data-diagram-next]').click();
    const before = await state();

    await page.evaluate(() => { (window as any).qa.dispose(); (window as any).qa.dispose(); });
    await figure.locator('[data-diagram-next]').click();
    expect(await state()).toEqual(before);
    await figure.locator('[data-node-id]').first().click();
    expect(await state()).toEqual(before);
    await page.keyboard.press('ArrowRight');
    expect(await state()).toEqual(before);
  });

  it('redraws an independent live dialog without relaying boundary arrows to the underlying deck', async () => {
    const original = page.locator('#qa-root figure.diagram');
    await original.locator('[data-node-id]').first().click();
    const before = await state();
    const text = await original.locator('details > pre').textContent();
    await page.evaluate(() => {
      const qa = (window as any).qa;
      const drawn = qa.redraw(document, document.querySelector('#qa-root figure.diagram'));
      if (!drawn) throw new Error('The rendered flow could not be enlarged');
      const dialog = document.createElement('dialog');
      dialog.id = 'qa-dialog';
      dialog.append(drawn.figure);
      document.body.append(dialog);
      (window as any).relayed = 0;
      document.addEventListener('keydown', (event) => {
        if (event.target === document) (window as any).relayed += 1;
      });
      dialog.showModal();
    });
    const copy = page.locator('#qa-dialog figure.diagram');
    expect(await copy.locator('[aria-pressed="true"]').count()).toBe(0);
    expect(await copy.locator('details > pre').textContent()).toBe(text);
    await copy.locator('[data-node-id]').first().focus();
    await page.keyboard.press('ArrowLeft');
    const edges = await copy.locator('.diagram__wire').count();
    for (let at = 0; at <= edges; at += 1) await page.keyboard.press('ArrowRight');

    expect(await copy.locator('.diagram__wire.is-current').getAttribute('data-index')).toBe(String(edges - 1));
    expect(await page.evaluate(() => (window as any).relayed)).toBe(0);
    expect(await state()).toEqual(before);
    expect(await page.evaluate(() => document.querySelector('#qa-root details > pre') !== document.querySelector('#qa-dialog details > pre'))).toBe(true);
  });

  it('leaves modified and already-prevented shortcuts alone but relays an unused plain boundary arrow', async () => {
    const results = await page.evaluate(() => {
      const button = document.querySelector<HTMLElement>('#qa-root [data-node-id]')!;
      const results: boolean[] = [];
      (window as any).relayed = 0;
      document.addEventListener('keydown', (event) => {
        if (event.target === document) (window as any).relayed += 1;
      });
      for (const modifier of ['altKey', 'ctrlKey', 'metaKey', 'shiftKey', 'prevented']) {
        const event = new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true, [modifier]: true });
        if (modifier === 'prevented') event.preventDefault();
        button.dispatchEvent(event);
        results.push(event.defaultPrevented);
      }
      return results;
    });
    expect(results).toEqual([false, false, false, false, true]);
    expect(await state()).toMatchObject({ pressed: [], current: [], active: [] });
    expect(await page.evaluate(() => (window as any).relayed)).toBe(0);
    await page.locator('#qa-root [data-node-id]').first().focus();
    await page.keyboard.press('ArrowLeft');
    expect(await page.evaluate(() => (window as any).relayed)).toBe(1);
  });

  it('scopes tree folders and leaf selection to their own figure and restores the deselected inspector', async () => {
    await page.evaluate(() => {
      const qa = (window as any).qa;
      qa.dispose();
      const root = document.querySelector('#qa-root')!;
      root.innerHTML = ['one', 'two'].map((id) => qa.renderTree(qa.parseTree(qa.tree), { idPrefix: id })).join('');
      root.querySelectorAll<HTMLElement>('figure.tree').forEach((figure) => qa.bindFigure(figure));
    });
    const one = page.locator('#qa-root figure.tree').nth(0);
    const two = page.locator('#qa-root figure.tree').nth(1);
    const toggle = one.locator('.tree__toggle').first();
    const controlled = await toggle.getAttribute('aria-controls');
    await toggle.click();
    expect(await page.locator(`[id="${controlled}"]`).isHidden()).toBe(true);
    expect(await two.locator('.tree__toggle').first().getAttribute('aria-expanded')).toBe('true');
    await toggle.click();
    const first = one.locator('.tree__leaf').nth(0);
    const second = one.locator('.tree__leaf').nth(1);
    await first.click();
    await second.click();
    expect(await first.getAttribute('aria-pressed')).toBe('false');
    expect(await second.getAttribute('aria-pressed')).toBe('true');
    expect(await two.locator('[aria-pressed="true"]').count()).toBe(0);
    await second.click();
    expect(await one.locator('[aria-pressed="true"]').count()).toBe(0);
    expect(await one.locator('.diagram__detail-title').textContent()).toBe('Path');
    expect(await one.locator('.diagram__detail-body').textContent()).toBe('Choose a row for its path.');
  });
});
