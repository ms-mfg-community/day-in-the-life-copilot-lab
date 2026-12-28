import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { diagramAppBrowser } from '../../../../tests/workshop/helpers/diagram-app-browser';
import { canStep, nextFocusIndex, stepSelection } from '../labs/diagram-logic';

let harness: Awaited<ReturnType<typeof diagramAppBrowser>>;
let page: any;

beforeAll(async () => { harness = await diagramAppBrowser(); }, 60_000);
afterEach(async () => { await page?.close(); });
afterAll(async () => { await harness?.close(); });

async function open(lab: 'span' | 'pipeline') {
  page = await harness.browser.newPage();
  page.setDefaultTimeout(5_000);
  page.setDefaultNavigationTimeout(20_000);
  page.on('pageerror', (error: Error) => console.error(error.message));
  await page.goto(`${harness.base}?lab=${lab}`);
  const figure = page.locator('figure.idg').first();
  await figure.waitFor({ state: 'attached' });
  // Lab 27 keeps its diagram in a closed section.
  await figure.evaluate((node: HTMLElement) => node.closest('details')?.setAttribute('open', ''));
  await figure.waitFor();
  return figure;
}

describe('diagram logic boundary guards', () => {
  it('refuses steps and focus moves outside an empty or unknown authored order', () => {
    expect([canStep([], null, 1), canStep(['only'], 'missing', 1), canStep(['only'], 'missing', -1)]).toEqual([false, false, false]);
    expect([stepSelection([], 'missing', 1), stepSelection(['only'], 'missing', -1)]).toEqual([null, 'missing']);
    expect([nextFocusIndex(1, 1, 'Home'), nextFocusIndex(0, 0, 'End')]).toEqual([null, null]);
  });
});

describe('Lab Studio live diagram components', () => {
  it('updates the counted spans and cost when the sum changes without losing the inspected span', async () => {
    const figure = await open('span');
    const chat = figure.locator('[data-diagram-node="chat"]');
    await chat.click();
    expect(await figure.locator('.idg-inspector').textContent()).toContain('filtered out');

    await figure.getByRole('button', { name: /All spans/ }).click();
    expect(await figure.locator('.idg-total strong').textContent()).toBe('226.4 AIC');
    expect(await chat.getAttribute('aria-pressed')).toBe('true');
    expect(await chat.locator('.idg-tag').textContent()).toBe('counted');
    expect(await figure.locator('.idg-inspector').textContent()).not.toContain('filtered out');
    await figure.getByRole('button', { name: /Root only/ }).click();
    await figure.getByRole('button', { name: /Root only/ }).click();
    expect(await figure.locator('.idg-total strong').textContent()).toBe('113.2 AIC');
    expect(await chat.getAttribute('aria-pressed')).toBe('true');
    expect(await chat.locator('.idg-tag').textContent()).toBe('filtered out');
    expect(await figure.locator('.idg-rule').textContent()).toContain('SpanName == "invoke_agent" and isempty(ParentSpanId)');
  });

  it('selects and deselects the cost unit independently of the selected span', async () => {
    const figure = await open('span');
    const root = figure.locator('[data-diagram-node="invoke_agent"]');
    const unit = figure.locator('[data-diagram-node="github.copilot.nano_aiu"]');
    await root.click();
    await unit.click();
    expect(await root.getAttribute('aria-pressed')).toBe('false');
    expect(await unit.getAttribute('aria-pressed')).toBe('true');
    expect(await figure.locator('.idg-inspector-title').textContent()).toBe('github.copilot.nano_aiu → AIC');
    expect(await figure.locator('.idg-inspector').textContent()).toContain('113,200,000,000 nano-AIU');
    await unit.click();
    expect(await figure.locator('[data-diagram-node][aria-pressed="true"]').count()).toBe(0);
    expect(await figure.locator('.idg-inspector').textContent()).toContain('Select a span or the unit');
    expect(await figure.locator('.idg-total strong').textContent()).toBe('113.2 AIC');
  });

  it('keeps stage selection independent from cost bands and updates the actual stage forms and inspector', async () => {
    const figure = await open('pipeline');
    const executor = figure.locator('[data-diagram-node="executor"]');
    const billable = figure.locator('[data-diagram-band="billable"]');
    const free = figure.locator('[data-diagram-band="free"]');
    await billable.click();
    await executor.click();
    expect(await executor.locator('.idg-stage-tag').textContent()).toBe('copilot CLI');
    expect(await figure.locator('.idg-facts .is-selected').textContent()).toContain('Tier 2 · Billable AIC');
    await free.click();
    expect(await executor.getAttribute('aria-pressed')).toBe('true');
    expect(await executor.locator('.idg-stage-tag').textContent()).toBe('mock');
    expect(await figure.locator('.idg-stage.is-hit').evaluateAll((nodes: HTMLElement[]) => nodes.map((node) => node.dataset.diagramNode))).toEqual(['executor', 'trajectory']);
    expect(await figure.locator('[data-diagram-node="trajectory"] .idg-stage-tag').textContent()).toBe('recorded');
    expect(await billable.getAttribute('aria-pressed')).toBe('false');
    expect(await figure.locator('.idg-facts .is-selected').textContent()).toContain('Tiers 0–1 · 0 AIC');
    await executor.click();
    expect(await figure.locator('.idg-inspector-title').textContent()).toBe('0 AIC · Tiers 0–1');
    expect(await figure.locator('.idg-inspector').textContent()).toContain('vally lint checks eval.yaml statically');
    await free.click();
    expect(await figure.locator('.idg-stage.is-hit').count()).toBe(0);
    expect(await figure.locator('.idg-inspector').textContent()).toContain('Select a stage, or press Next');
  });

  it('walks the five real stages, preserves the cost band and focus, and rejects unavailable steps', async () => {
    const figure = await open('pipeline');
    const previous = figure.getByRole('button', { name: /Previous/ });
    const next = figure.getByRole('button', { name: /Next/ });
    const free = figure.locator('[data-diagram-band="free"]');
    await free.click();
    await previous.focus();
    await page.keyboard.press('Enter');
    expect(await figure.locator('[data-diagram-node][aria-pressed="true"]').count()).toBe(0);
    await next.focus();
    const ids = ['stimulus', 'executor', 'trajectory', 'graders', 'score'];
    for (const [index, id] of ids.entries()) {
      await page.keyboard.press('Enter');
      expect(await figure.locator('[data-diagram-node][aria-pressed="true"]').getAttribute('data-diagram-node')).toBe(id);
      expect(await figure.locator('.idg-badge').textContent()).toBe(`Step ${index + 1} of 5`);
    }
    await page.keyboard.press('Enter');
    expect(await next.getAttribute('aria-disabled')).toBe('true');
    expect(await next.evaluate((button: HTMLElement) => button === document.activeElement)).toBe(true);
    expect(await figure.locator('[data-diagram-node][aria-pressed="true"]').getAttribute('data-diagram-node')).toBe('score');
    expect(await free.getAttribute('aria-pressed')).toBe('true');
    for (let at = 1; at < ids.length; at += 1) await previous.click();
    await previous.focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    expect(await previous.getAttribute('aria-disabled')).toBe('true');
    expect(await figure.locator('[data-diagram-node][aria-pressed="true"]').getAttribute('data-diagram-node')).toBe('stimulus');
  });

  it('moves focus only within the active keyboard group while native Enter and Space activate buttons', async () => {
    let figure = await open('pipeline');
    const nodes = figure.locator('[data-diagram-node]');
    await nodes.first().focus();
    await page.keyboard.press('ArrowRight');
    expect(await nodes.nth(1).evaluate((node: HTMLElement) => node === document.activeElement)).toBe(true);
    expect(await figure.locator('[aria-pressed="true"]').count()).toBe(0);
    await page.keyboard.press('ArrowDown');
    expect(await nodes.nth(2).evaluate((node: HTMLElement) => node === document.activeElement)).toBe(true);
    await page.keyboard.press('End');
    await page.keyboard.press('ArrowRight');
    expect(await nodes.last().evaluate((node: HTMLElement) => node === document.activeElement)).toBe(true);
    await page.keyboard.press('Home');
    await page.keyboard.press('ArrowLeft');
    expect(await nodes.first().evaluate((node: HTMLElement) => node === document.activeElement)).toBe(true);
    expect(await nodes.first().evaluate((node: HTMLElement) => !node.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', ctrlKey: true, bubbles: true, cancelable: true })))).toBe(false);
    expect(await nodes.first().evaluate((node: HTMLElement) => node === document.activeElement)).toBe(true);
    await page.keyboard.press('Enter');
    expect(await nodes.first().getAttribute('aria-pressed')).toBe('true');
    await page.keyboard.press('Space');
    expect(await nodes.first().getAttribute('aria-pressed')).toBe('false');
    const bands = figure.locator('[data-diagram-band]');
    await bands.first().focus();
    await page.keyboard.press('ArrowDown');
    expect(await bands.first().evaluate((node: HTMLElement) => node === document.activeElement)).toBe(true);
    await page.keyboard.press('ArrowRight');
    expect(await bands.last().evaluate((node: HTMLElement) => node === document.activeElement)).toBe(true);
    expect(await figure.locator('[aria-pressed="true"]').count()).toBe(0);
    await page.keyboard.press('Space');
    expect(await bands.last().getAttribute('aria-pressed')).toBe('true');

    // The span tree is a separate caller of the same handler: End must include its unit node.
    await page.close();
    figure = await open('span');
    await figure.locator('[data-diagram-node]').first().focus();
    await page.keyboard.press('End');
    expect(await figure.locator('[data-diagram-node="github.copilot.nano_aiu"]').evaluate((node: HTMLElement) => node === document.activeElement)).toBe(true);
    await page.keyboard.press('ArrowUp');
    expect(await figure.locator('[data-diagram-node="execute_tool"]').evaluate((node: HTMLElement) => node === document.activeElement)).toBe(true);
    const rootOnly = figure.getByRole('button', { name: /Root only/ });
    await rootOnly.focus();
    await page.keyboard.press('ArrowRight');
    expect(await figure.getByRole('button', { name: /All spans/ }).evaluate((node: HTMLElement) => node === document.activeElement)).toBe(true);
    expect(await figure.locator('.idg-total strong').textContent()).toBe('113.2 AIC');
    await page.keyboard.press('Enter');
    expect(await figure.locator('.idg-total strong').textContent()).toBe('226.4 AIC');
  });
});
