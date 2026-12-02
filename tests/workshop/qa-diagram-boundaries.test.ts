import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import Ajv2020 from 'ajv/dist/2020.js';
import descriptions from '../../workshop/spa/content/diagrams.json';
import schema from '../../workshop/spa/schema/diagrams.schema.json';
import { renderFlow, type FlowSpec } from '../../workshop/spa/src/content/diagram-kit.mjs';
import { diagramAppBrowser } from './helpers/diagram-app-browser';

// Like the sibling browser specs (app-diagram-behavior.test.ts, diagram-runtime-focus.test.ts),
// skip cleanly when no local Playwright installation is available (such as the root Linux CI job).
const launcher = new URL('../../scripts/spa/lib/playwright.mjs', import.meta.url).href;
const { playwrightCandidates } = (await import(/* @vite-ignore */ launcher)) as { playwrightCandidates: () => string[] };
const browserFound = playwrightCandidates().length > 0;

let harness: Awaited<ReturnType<typeof diagramAppBrowser>>;
let page: any;
const ROOT = '#qa-root';

describe.skipIf(!browserFound)(`diagram boundary regressions${browserFound ? '' : ' (no Playwright found: set SPA_QA_PLAYWRIGHT_MODULE)'}`, () => {
  beforeAll(async () => {
    harness = await diagramAppBrowser();
  }, 60_000);
  beforeEach(async () => {
    page = await harness.browser.newPage();
    page.setDefaultTimeout(10_000);
    await page.goto(harness.base);
    await page.waitForFunction(() => Boolean((window as any).qa));
  });
  afterEach(async () => {
    await page?.close();
  });
  afterAll(async () => {
    await harness?.close();
  });

  it('disposes tree click and keyboard listeners and permits exactly one fresh binding', async () => {
    // Arrange: the actual M1 tree, inserted through the SPA renderer rather than a DOM double.
    await page.evaluate(() => {
      const qa = (window as any).qa;
      const root = document.querySelector('#qa-root')!;
      const pre = document.createElement('pre');
      pre.textContent = qa.tree;
      root.replaceChildren(pre);
      qa.treeDispose = qa.renderDiagrams(document, root, 'module-1');
      (window as any).treeKeys = [];
      document.addEventListener('keydown', (event) => {
        (window as any).treeKeys.push(event.key);
      });
    });
    const tree = page.locator(`${ROOT} figure.tree`);
    const folder = tree.locator('.tree__toggle').first();
    await folder.click();
    await tree.locator('.tree__leaf').first().click();
    const before = await tree.innerHTML();

    // Act: cleanup may be called repeatedly when a SPA screen is removed.
    await page.evaluate(() => {
      const qa = (window as any).qa;
      qa.treeDispose();
      qa.treeDispose();
    });
    await folder.click();
    await tree.locator('.tree__leaf').first().click();
    await tree.locator('.tree__leaf').first().focus();
    await page.keyboard.press('Enter');

    // Assert the DOM is inert, and the removed key listener no longer captures activation.
    expect(await tree.innerHTML()).toBe(before);
    expect(await page.evaluate(() => (window as any).treeKeys)).toEqual(['Enter']);
    await page.evaluate(() => {
      (window as any).qa.bindFigure(document.querySelector('#qa-root figure.tree'));
    });
    await folder.click();
    expect(await folder.getAttribute('aria-expanded')).toBe('true');
    const controlled = await folder.getAttribute('aria-controls');
    expect(await page.locator(`[id="${controlled}"]`).isVisible()).toBe(true);
  });

  it('keeps a schema-valid zero-edge flow inspectable with inert steppers and relayed boundary arrows', async () => {
    // The authoring schema permits edges: []; derive the node from the real descriptions.
    const original = descriptions.diagrams[0];
    const spec = {
      ...original,
      nodes: [{ ...original.nodes[0], col: 0, row: 0 }],
      edges: [],
      bands: [],
      steps: undefined,
    } as FlowSpec;
    const validate = new Ajv2020({ strict: true }).compile(schema);
    expect(validate({ diagrams: [spec] }), JSON.stringify(validate.errors)).toBe(true);
    await page.evaluate((markup: string) => {
      const qa = (window as any).qa;
      const root = document.querySelector('#qa-root')!;
      root.innerHTML = markup;
      qa.bindFigure(root.querySelector('figure'), { relayKeys: true });
      (window as any).boundaryKeys = [];
      document.addEventListener('keydown', (event) => {
        if (event.target === document) (window as any).boundaryKeys.push(event.key);
      });
    }, renderFlow(spec));
    const figure = page.locator(`${ROOT} figure.diagram`);
    await figure.locator('[data-node-id]').click();
    const inspected = await figure.locator('[data-diagram-detail]').textContent();

    // aria-disabled does not disable native keyboard activation: the runtime must reject it.
    await figure.locator('[data-diagram-next]').press('Enter');
    await figure.locator('[data-diagram-prev]').press('Space');
    await figure.locator('[data-node-id]').focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowLeft');

    expect(await figure.locator('[data-diagram-next]').getAttribute('aria-disabled')).toBe('true');
    expect(await figure.locator('[data-diagram-prev]').getAttribute('aria-disabled')).toBe('true');
    expect(await figure.locator('[aria-pressed="true"]').count()).toBe(1);
    expect(await figure.locator('.diagram__wire.is-current').count()).toBe(0);
    expect(await figure.locator('[data-diagram-detail]').textContent()).toBe(inspected);
    expect(await page.evaluate(() => (window as any).boundaryKeys)).toEqual(['ArrowRight', 'ArrowLeft']);
  });

  it('leaves a matching phrase in another segment untouched while still drawing an independent tree', async () => {
    // Start with the actual M5c block, including its original pre/code DOM.
    const result = await page.evaluate(() => {
      const qa = (window as any).qa;
      qa.mountShared('m5c-synergy');
      const root = document.querySelector('#qa-root')!;
      const pre = root.querySelector('details > pre')!;
      const originalText = pre.textContent;
      qa.dispose();
      const ordinary = document.createElement('pre');
      ordinary.textContent = 'console.log("not a diagram")';
      const tree = document.createElement('pre');
      tree.textContent = qa.tree;
      root.replaceChildren(pre, ordinary, tree);
      const dispose = qa.renderDiagrams(document, root, 'qa-another-segment');
      const result = {
        sameBlock: root.firstElementChild === pre,
        sameText: pre.textContent === originalText,
        ordinaryUnchanged: ordinary.parentElement === root && ordinary.textContent === 'console.log("not a diagram")',
        flows: root.querySelectorAll('figure.diagram').length,
        trees: root.querySelectorAll('figure.tree').length,
        treeTextPreserved: root.querySelector('figure.tree details > pre') === tree,
      };
      dispose();
      return result;
    });

    expect(result).toEqual({
      sameBlock: true,
      sameText: true,
      ordinaryUnchanged: true,
      flows: 0,
      trees: 1,
      treeTextPreserved: true,
    });
  });
});
