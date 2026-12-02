// The drawn diagrams, in a real browser, on both surfaces that show them: the Reveal.js deck (workshop/dist/index.html) and the
// Teaching SPA (workshop/spa/dist). What a reader or a presenter does to a figure, and what the figure does back:
//
//   - choosing a node (click, Enter, Space) presses it alone, says what it is in the detail panel, and lights the edges at it;
//   - the step buttons and ArrowRight / ArrowLeft walk the edges, one at a time, with the step said in the badge and the panel;
//   - an arrow key the figure has no step for is not taken: it goes on and moves the deck, so a presenter is never trapped;
//   - a figure the deck has moved on from takes no key at all, though a node of it was chosen and still holds focus: from then on
//     the arrows (and Space, in Reveal.js) move the deck, and the figure shows what it showed when it was left;
//   - Space and Enter on a figure's button press it and do NOT also move a Reveal.js deck to its next slide;
//   - a tree's folders fold and its rows can be chosen;
//   - the text of a node fits inside the node that holds it, at the size the surface draws it;
//   - the Teaching SPA never draws a flow's type smaller than a reader can read, whatever the width: the picture gives way to the
//     list of its nodes before its type gets that small;
//   - the SPA's enlarge dialog opens a second, live drawing;
//   - Lab 27's pipeline picture (docs/images/labs/vally-eval-pipeline.svg, a stand-alone SVG) has no text over another text, closer
//     than a gap to it on one line, or across the edge of the box it sits on.
//
// Run after `npm run build:slides` and `npm run spa:build` (the `test:diagrams` script builds both, then runs this):
//   node --test tests/workshop/diagrams-browser-check.mjs
// Playwright is found the way the SPA's own browser checks find it (scripts/spa/lib/playwright.mjs). Nothing here is arranged for
// the figures: it reads the built pages as a browser renders them.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { after, afterEach, before, describe, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { launchBrowser } from '../../scripts/spa/lib/playwright.mjs';

const ROOT = process.cwd();
const DECK = path.join(ROOT, 'workshop/dist/index.html');
const SPA_DIST = path.join(ROOT, 'workshop/spa/dist');
const SVG_DIR = path.join(ROOT, 'docs/images/labs');
const SPECS = JSON.parse(readFileSync(path.join(ROOT, 'workshop/spa/content/diagrams.json'), 'utf8')).diagrams;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };

let browser;
let server;
let base;
const contexts = [];

before(async () => {
  assert.ok(existsSync(DECK), 'Run npm run build:slides first');
  assert.ok(existsSync(path.join(SPA_DIST, 'index.html')), 'Run npm run spa:build first');
  browser = (await launchBrowser({ engine: process.env.SPA_QA_BROWSER_TYPE || 'chromium', channel: process.env.SPA_QA_BROWSER_CHANNEL })).browser;
  server = http.createServer((request, response) => {
    const pathname = new URL(request.url, 'http://localhost').pathname;
    const file = path.resolve(SPA_DIST, `.${pathname === '/' ? '/index.html' : pathname}`);
    if (!file.startsWith(SPA_DIST + path.sep) || !existsSync(file) || !statSync(file).isFile()) return response.writeHead(404).end();
    response.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
    response.end(readFileSync(file));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}/index.html`;
});

afterEach(async () => {
  while (contexts.length > 0) await contexts.pop().close();
});

after(async () => {
  await browser?.close();
  await new Promise((resolve) => (server ? server.close(resolve) : resolve()));
});

/** A fresh browser context, closed when the test ends. */
async function newContext(options) {
  const context = await browser.newContext(options);
  contexts.push(context);
  return context;
}

/** A key's effect is at once for a Reveal deck with its transitions off, and a beat later for the SPA's observer of screens. */
const settle = (page) => page.waitForTimeout(250);

/** What a figure shows, read off the page. */
const stateOf = (figure) =>
  figure.evaluate((root) => ({
    pressed: [...root.querySelectorAll('[data-node-id][aria-pressed="true"]')].map((node) => node.getAttribute('data-node-id')),
    lit: [...root.querySelectorAll('[data-node-id].is-lit')].map((node) => node.getAttribute('data-node-id')),
    active: [...root.querySelectorAll('.diagram__wire.is-active')].map((wire) => Number(wire.getAttribute('data-index'))),
    current: [...root.querySelectorAll('.diagram__wire.is-current')].map((wire) => Number(wire.getAttribute('data-index'))),
    badge: root.querySelector('[data-diagram-badge]')?.textContent ?? null,
    title: root.querySelector('.diagram__detail-title')?.textContent ?? '',
    body: root.querySelector('.diagram__detail-body')?.textContent ?? '',
    prevDisabled: root.querySelector('[data-diagram-prev]')?.getAttribute('aria-disabled') ?? null,
    nextDisabled: root.querySelector('[data-diagram-next]')?.getAttribute('aria-disabled') ?? null,
  }));

/** The nodes whose text runs past the box that holds it. */
const overflowing = (figure) =>
  figure.evaluate((root) =>
    [...root.querySelectorAll('.diagram__node')]
      .filter((node) => node.scrollHeight > node.clientHeight + 2 || node.scrollWidth > node.clientWidth + 2)
      .map((node) => `${node.getAttribute('data-node-id')} (${node.scrollWidth}x${node.scrollHeight} in ${node.clientWidth}x${node.clientHeight})`),
  );

const flow = (page, id) => page.locator(`figure.diagram[data-diagram-id="${id}"]`).first();

/**
 * The behavior every flow has, whatever surface shows it. `leaveRight` and `leaveLeft` press an arrow the figure has no step for.
 * `moveOn` is how a presenter takes the deck off a figure a node of which was just chosen, and `outOfSight` leaves the figure
 * holding focus where the room cannot see it, as a Tab into a slide that is not on show or a scroll of the page would.
 */
function flowBehavior(open, leaveRight, leaveLeft, moveOn, outOfSight) {
  for (const spec of SPECS) {
    describe(`flow ${spec.id}`, () => {
      test('starts as an overview: nothing pressed, no edge lit, Previous disabled and Next not', async () => {
        const { figure } = await open(spec);

        assert.deepEqual(await stateOf(figure), {
          pressed: [],
          lit: [],
          active: [],
          current: [],
          badge: 'Overview',
          title: 'Overview',
          body: 'Select a node, or step through the flow.',
          prevDisabled: 'true',
          nextDisabled: 'false',
        });
      });

      test('chooses one node alone, says what it is, lights the edges at it, and lets it go on a second choice', async () => {
        const { figure } = await open(spec);
        const node = spec.nodes[0];

        await figure.locator(`[data-node-id="${node.id}"]`).click();
        const chosen = await stateOf(figure);
        await figure.locator(`[data-node-id="${node.id}"]`).click();
        const released = await stateOf(figure);

        assert.deepEqual(chosen.pressed, [node.id]);
        assert.equal(chosen.badge, 'Inspecting');
        assert.equal(chosen.title, node.label[0]);
        assert.ok(chosen.body.length > 20, `the panel says something about ${node.id}: "${chosen.body}"`);
        const touching = spec.edges.flatMap((edge, index) => (edge.from === node.id || edge.to === node.id ? [index] : []));
        assert.deepEqual(chosen.active, touching);
        assert.deepEqual(released.pressed, []);
        assert.equal(released.badge, 'Overview');
      });

      test('presses the node a keyboard user reaches by Tab with Enter and with Space', async () => {
        const { figure, page } = await open(spec);
        const node = figure.locator(`[data-node-id="${spec.nodes[1].id}"]`);

        await node.focus();
        await page.keyboard.press('Enter');
        const byEnter = await stateOf(figure);
        await page.keyboard.press('Space');
        const byEnterThenSpace = await stateOf(figure);

        assert.deepEqual(byEnter.pressed, [spec.nodes[1].id]);
        assert.deepEqual(byEnterThenSpace.pressed, [], 'the second press lets it go');
      });

      test('steps through every edge with the buttons, one at a time, and says each step', async () => {
        const { figure } = await open(spec);
        const next = figure.locator('[data-diagram-next]');

        for (let step = 0; step < spec.edges.length; step += 1) {
          await next.click();
          const state = await stateOf(figure);
          const edge = spec.edges[step];
          assert.equal(state.badge, `Step ${step + 1} of ${spec.edges.length}`);
          assert.deepEqual(state.current, [step]);
          assert.deepEqual([...state.lit].sort(), [...new Set([edge.from, edge.to])].sort());
          assert.deepEqual(state.pressed, [], 'a step presses no node');
          assert.match(state.title, / → /);
          assert.equal(state.prevDisabled, 'false');
        }
        assert.equal((await stateOf(figure)).nextDisabled, 'true', 'past the last edge there is nothing to step to');

        await figure.locator('[data-diagram-prev]').click();
        assert.equal((await stateOf(figure)).badge, `Step ${spec.edges.length - 1} of ${spec.edges.length}`);
      });

      test('keeps focus on a step button that has just become unavailable, so a keyboard user is not dropped', async () => {
        const { figure, page } = await open(spec);
        const next = figure.locator('[data-diagram-next]');

        await next.focus();
        for (let step = 0; step < spec.edges.length + 1; step += 1) await page.keyboard.press('Enter');

        assert.equal(await page.evaluate(() => document.activeElement?.hasAttribute('data-diagram-next')), true);
        assert.equal((await stateOf(figure)).nextDisabled, 'true');
      });

      test('steps with ArrowRight and ArrowLeft while focus is in the figure, and the deck does not move', async () => {
        const { figure, page, where } = await open(spec);

        await figure.locator(`[data-node-id="${spec.nodes[0].id}"]`).focus();
        await settle(page);
        const before = await where();
        await page.keyboard.press('ArrowRight');
        await page.keyboard.press('ArrowRight');
        const two = await stateOf(figure);
        await page.keyboard.press('ArrowLeft');
        const one = await stateOf(figure);
        await settle(page);

        assert.equal(two.badge, `Step 2 of ${spec.edges.length}`);
        assert.equal(one.badge, `Step 1 of ${spec.edges.length}`);
        assert.deepEqual(await where(), before, 'two steps forward and one back left the deck where it was');
      });

      test('does not take an arrow key it has no step for: ArrowLeft at the overview and ArrowRight at the last step move the deck', async () => {
        const first = await open(spec);
        await first.figure.locator(`[data-node-id="${spec.nodes[0].id}"]`).focus();
        await settle(first.page);
        const start = await first.where();
        await leaveLeft(first.page);
        await settle(first.page);
        assert.notDeepEqual(await first.where(), start, 'ArrowLeft at the overview went on to the deck');

        const second = await open(spec);
        await second.figure.locator('[data-diagram-next]').focus();
        for (let step = 0; step < spec.edges.length; step += 1) await second.page.keyboard.press('ArrowRight');
        assert.equal((await stateOf(second.figure)).nextDisabled, 'true');
        await settle(second.page);
        const atEnd = await second.where();
        await leaveRight(second.page);
        await settle(second.page);
        assert.notDeepEqual(await second.where(), atEnd, 'ArrowRight at the last step went on to the deck');
      });

      test('is left behind when the deck moves on from it: the arrows move the deck from then on, and the figure keeps what it showed', async () => {
        const { figure, page, where } = await open(spec);
        await figure.locator(`[data-node-id="${spec.nodes[1].id}"]`).click(); // a node is chosen, so the figure holds focus
        const start = await where();

        await moveOn(page, spec);
        await settle(page);
        const next = await where();
        const kept = await stateOf(figure);
        const holding = () => figure.evaluate((root) => root.contains(document.activeElement));
        const heldAfterMoveOn = await holding();
        await leaveRight(page);
        await settle(page);
        const further = await where();
        await leaveLeft(page);
        await settle(page);
        const back = await where();
        await leaveLeft(page);
        await settle(page);

        assert.notDeepEqual(next, start, 'the presenter moved the deck on');
        assert.equal(heldAfterMoveOn, false, 'the figure let go of the keyboard when the deck moved on');
        assert.notDeepEqual(further, next, 'ArrowRight went on to the deck, though the figure still had a step to give');
        assert.deepEqual(back, next, 'ArrowLeft went back through the deck');
        assert.deepEqual(await where(), start, 'and once more, to the figure it had left');
        assert.deepEqual(await stateOf(figure), kept, 'the figure was not stepped while the room could not see it');
        assert.equal(await holding(), false, 'and it did not take the keyboard back when the deck returned to it');
      });

      test('takes no key while it is out of sight, though it holds focus: the arrows move the deck and the figure stays as it was', async () => {
        const { figure, page, where } = await open(spec);
        await figure.locator(`[data-node-id="${spec.nodes[1].id}"]`).click();
        await outOfSight(page, figure);
        await settle(page);
        const start = await where();
        const kept = await stateOf(figure);

        await leaveRight(page);
        await settle(page);
        const further = await where();
        const held = await figure.evaluate((root) => root.contains(document.activeElement));
        await leaveLeft(page);
        await settle(page);

        assert.notDeepEqual(further, start, 'ArrowRight went on to the deck');
        assert.equal(held, false, 'the figure let go of the keyboard');
        assert.deepEqual(await where(), start, 'and ArrowLeft came back');
        assert.deepEqual(await stateOf(figure), kept, 'the figure was not stepped');
      });

      test('fits the text of every node inside its node', async () => {
        const { figure } = await open(spec);

        assert.deepEqual(await overflowing(figure), []);
      });
    });
  }
}

describe('the Reveal.js deck', () => {
  /** Opens the deck on the slide that holds `spec`'s figure, with Reveal's transitions off so a key's effect is at once. */
  async function open(spec) {
    const context = await newContext({ viewport: { width: 1920, height: 1080 } });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(String(error)));
    await page.goto(pathToFileURL(DECK).href);
    await page.waitForFunction(() => window.Reveal && window.Reveal.isReady && window.Reveal.isReady());
    await page.evaluate(() => window.Reveal.configure({ transition: 'none', backgroundTransition: 'none' }));
    const index = await page.evaluate((id) => [...document.querySelectorAll('.reveal .slides > section')].findIndex((section) => section.querySelector(`figure.diagram[data-diagram-id="${id}"]`)), spec.id);
    assert.ok(index >= 0, `the deck has a slide for ${spec.id}`);
    await page.evaluate((at) => window.Reveal.slide(at, 0), index);
    await page.waitForTimeout(150);
    const where = () => page.evaluate(() => window.Reveal.getIndices().h);
    assert.equal(await where(), index);
    return { figure: flow(page, spec.id), page, where, errors };
  }

  flowBehavior(
    open,
    (page) => page.keyboard.press('ArrowRight'),
    (page) => page.keyboard.press('ArrowLeft'),
    (page) => page.keyboard.press('PageDown'), // the presenter's clicker: the deck moves on from a figure whose node was just chosen
    async (page, figure) => {
      await page.evaluate(() => window.Reveal.next());
      await figure.locator('[data-node-id]').first().focus(); // a Tab (or an assistive technology) into the slide Reveal.js has hidden
    },
  );

  test('lets go of the keyboard when the deck leaves a slide: focus is not left inside a slide that is hidden from assistive technology', async () => {
    for (const spec of SPECS) {
      const { figure, page } = await open(spec);
      await figure.locator(`[data-node-id="${spec.nodes[0].id}"]`).click();
      await page.keyboard.press('PageDown');
      await settle(page);

      const held = await page.evaluate(() => {
        const active = document.activeElement;
        return { hidden: Boolean(active && active.closest('[aria-hidden="true"]')), at: active ? `${active.tagName}.${active.className}` : 'nothing' };
      });
      assert.equal(held.hidden, false, `${spec.id}: focus stayed on ${held.at} of the slide the deck left`);
    }
  });

  test('lets go of nothing but what the slide it leaves holds: focus on an element outside the slides stays where it is when the slide changes', async () => {
    const { page } = await open(SPECS[0]);
    await page.evaluate(() => {
      document.body.insertAdjacentHTML('beforeend', '<button type="button" id="outside-the-slides">Outside the slides</button>'); // not Reveal.js's own controls: it disables those on every slide change
      document.getElementById('outside-the-slides').focus();
      window.Reveal.next();
    });
    await settle(page);

    assert.equal(await page.evaluate(() => document.activeElement?.id ?? ''), 'outside-the-slides');
  });

  test('takes no Space while its slide is not the one on show, though it holds focus: Space moves the deck and the figure is not pressed', async () => {
    for (const spec of SPECS) {
      const { figure, page, where } = await open(spec);
      await page.evaluate(() => window.Reveal.next());
      await figure.locator(`[data-node-id="${spec.nodes[0].id}"]`).focus(); // a Tab into the slide Reveal.js has hidden
      await settle(page);
      const start = await where();
      const kept = await stateOf(figure);

      await page.keyboard.press('Space');
      await settle(page);

      assert.notDeepEqual(await where(), start, `${spec.id}: Space went on to the deck`);
      assert.deepEqual(await stateOf(figure), kept, `${spec.id}: the figure was not pressed while the room could not see it`);
    }
  });

  test('lets Space move the deck after a row of the tree was chosen and the deck moved on, and the row is left as it was', async () => {
    const { page, where } = await open(SPECS[0]);
    await page.evaluate(() => window.Reveal.slide([...document.querySelectorAll('.reveal .slides > section')].findIndex((section) => section.querySelector('figure.tree')), 0));
    await page.waitForTimeout(150);
    const file = page.locator('figure.tree .tree__leaf', { hasText: 'default.json' });

    await file.click();
    await page.keyboard.press('PageDown');
    await settle(page);
    const moved = await where();
    await page.keyboard.press('Space');
    await settle(page);

    assert.notDeepEqual(await where(), moved, 'Space went on to the deck');
    assert.equal(await file.getAttribute('aria-pressed'), 'true', 'the row of the tree was not toggled while the room could not see it');
  });

  test('draws every flow and the tree, and no raw box-drawing block', async () => {
    const { page } = await open(SPECS[0]);

    assert.equal(await page.locator('figure.diagram').count(), SPECS.length);
    assert.equal(await page.locator('figure.tree').count(), 1);
    assert.equal(await page.locator('pre', { hasText: /[┌┐└┘├┤]/u }).count(), 0);
  });

  test('keeps Space on a figure from also moving the deck to its next slide', async () => {
    const { figure, page, where } = await open(SPECS[0]);
    const start = await where();

    await figure.locator(`[data-node-id="${SPECS[0].nodes[0].id}"]`).focus();
    await page.keyboard.press('Space');

    assert.equal(await where(), start);
    assert.deepEqual((await stateOf(figure)).pressed, [SPECS[0].nodes[0].id]);
  });

  test('keeps the whole figure on its slide: nothing past the right or bottom edge of the 1920x1080 stage', async () => {
    for (const spec of SPECS) {
      const { page } = await open(spec);
      const box = await page.evaluate((id) => {
        const rect = document.querySelector(`figure.diagram[data-diagram-id="${id}"]`).getBoundingClientRect();
        return { right: rect.right, bottom: rect.bottom, width: window.innerWidth, height: window.innerHeight };
      }, spec.id);

      assert.ok(box.right <= box.width && box.bottom <= box.height, `${spec.id} fits the window: ${JSON.stringify(box)}`);
    }
  });

  test('keeps the whole slide on the stage while a drawing is stepped through and each of its nodes is chosen: what the detail says never pushes the rest of the slide off the bottom', async () => {
    for (const spec of SPECS) {
      const { figure, page } = await open(spec);
      const lowest = () =>
        page.evaluate((id) => {
          const section = document.querySelector(`figure.diagram[data-diagram-id="${id}"]`).closest('section');
          const bottoms = [...section.querySelectorAll(':scope > *')].map((child) => child.getBoundingClientRect().bottom);
          return { bottom: Math.round(Math.max(...bottoms)), stage: window.innerHeight };
        }, spec.id);
      const states = [await lowest()];
      const next = figure.locator('[data-diagram-next]');

      while ((await next.getAttribute('aria-disabled')) !== 'true') {
        await next.click();
        states.push(await lowest());
      }
      for (const node of spec.nodes) {
        await figure.locator(`[data-node-id="${node.id}"]`).click();
        states.push(await lowest());
      }

      assert.ok(states.length > spec.nodes.length, `${spec.id} was stepped through`);
      for (const [index, state] of states.entries()) assert.ok(state.bottom <= state.stage, `${spec.id}, state ${index}: the slide ends at ${state.bottom}px of ${state.stage}px`);
    }
  });

  test('hides the header and the slide counter on the cover, where they would sit on the title, and shows them again on the next slide', async () => {
    const { page } = await open(SPECS[0]);
    const chrome = () =>
      page.evaluate(() => ({
        cover: document.body.classList.contains('slide-cover'),
        header: getComputedStyle(document.querySelector('.workshop-header')).display,
        counter: getComputedStyle(document.querySelector('.reveal .slide-number')).display,
      }));

    await page.evaluate(() => window.Reveal.slide(0, 0));
    await page.waitForTimeout(150);
    assert.deepEqual(await chrome(), { cover: true, header: 'none', counter: 'none' });

    await page.evaluate(() => window.Reveal.slide(1, 0));
    await page.waitForTimeout(150);
    const next = await chrome();
    assert.equal(next.cover, false);
    assert.notEqual(next.header, 'none');
    assert.notEqual(next.counter, 'none');
  });

  test('gives the speaker view the notes of a slide as separate lines of text, as the presenter reads them', async () => {
    const meta = SPECS.find((spec) => spec.id === 'm6-meta-loop');
    const { page } = await open(meta);
    const shown = await page.evaluate(() => {
      // What Reveal's speaker view does with a slide's notes: it takes the attribute's value and sets it as HTML.
      const holder = document.createElement('div');
      holder.innerHTML = window.Reveal.getSlideNotes(window.Reveal.getCurrentSlide());
      return { lines: [...holder.childNodes].filter((node) => node.nodeType === 3).map((node) => node.textContent), breaks: holder.querySelectorAll('br').length, elements: holder.children.length };
    });

    assert.ok(shown.lines.length >= 4, `the notes are at least four lines: ${JSON.stringify(shown.lines)}`);
    assert.equal(shown.lines[0], 'Three rules — break any one and the loop collapses:');
    assert.match(shown.lines[1], /^1\. The orchestrator pane is never cleared\./);
    assert.match(shown.lines[3], /^3\. Hand-off state lives on disk, not in chat\./);
    assert.equal(shown.elements, shown.breaks, 'nothing in the notes but text and line breaks');
  });

  test('folds a folder of the tree and chooses a file of it', async () => {
    const { page } = await open(SPECS[0]);
    await page.evaluate(() => window.Reveal.slide([...document.querySelectorAll('.reveal .slides > section')].findIndex((section) => section.querySelector('figure.tree')), 0));
    await page.waitForTimeout(150);
    const tree = page.locator('figure.tree').first();
    const toggle = tree.locator('.tree__toggle').first();
    const list = page.locator(`#${await toggle.getAttribute('aria-controls')}`);

    await toggle.click();
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
    assert.equal(await list.isHidden(), true);
    await toggle.click();
    assert.equal(await list.isVisible(), true);

    const file = tree.locator('.tree__leaf', { hasText: 'default.json' });
    await file.click();
    assert.equal(await file.getAttribute('aria-pressed'), 'true');
    assert.match(await tree.locator('.diagram__detail-title').textContent(), /\.github\/hooks\/default\.json/);
  });

  test('raises no script error on any of the six slides', async () => {
    for (const spec of SPECS) {
      const { errors } = await open(spec);

      assert.deepEqual(errors, [], spec.id);
    }
  });
});

describe('the Teaching SPA', () => {
  const SEGMENT = Object.fromEntries(JSON.parse(readFileSync(path.join(ROOT, 'workshop/spa/content/deck.json'), 'utf8')).segments.map((segment) => [segment.id, segment]));

  /** Opens the segment of `spec` and un-hides the screen that holds its figure, as the deck would when it scrolls there. */
  async function open(spec) {
    const context = await newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(String(error)));
    await page.goto(`${base}#/${spec.segment}`);
    const selector = `#main figure.diagram[data-diagram-id="${spec.id}"]`;
    await page.waitForSelector(selector, { state: 'attached' });
    // A section the accordion keeps folded is opened the way the deck opens it when it scrolls to the screen.
    await page.evaluate((query) => document.querySelector(query)?.closest('.screen')?.querySelector(':scope > h2 > button[aria-expanded="false"]')?.click(), selector);
    await page.locator(selector).first().scrollIntoViewIfNeeded();
    const where = () => page.evaluate(() => `${window.location.hash}|${document.querySelector('#deck-position')?.textContent ?? ''}`);
    return { figure: page.locator(selector).first(), page, where, errors };
  }

  flowBehavior(
    open,
    (page) => page.keyboard.press('ArrowRight'),
    (page) => page.keyboard.press('ArrowLeft'),
    async (page, spec) => {
      // The page keys do nothing while a node holds focus (the deck leaves a widget its keys), so the presenter walks the figure to its
      // last step, and the arrow it has no step for takes the deck on to the next screen.
      for (let step = 0; step <= spec.edges.length; step += 1) await page.keyboard.press('ArrowRight');
    },
    (page) => page.evaluate(() => window.scrollTo(0, 0)), // the reader scrolls to the top of the page, and the figure, far below, still holds focus
  );

  test('draws every flow in the segment of its module, and no box-drawing block is left outside a text version', async () => {
    for (const spec of SPECS) {
      const { page } = await open(spec);
      const loose = await page.evaluate(() => [...document.querySelectorAll('#main pre')].filter((block) => /[┌┐└┘├┤]/u.test(block.textContent) && !block.closest('.diagram__text')).length);

      assert.equal(loose, 0, `${spec.id}: ${SEGMENT[spec.segment].id}`);
    }
  });

  test('keeps the text version of a drawing with it, as the text of the drawing', async () => {
    const { figure } = await open(SPECS.find((spec) => spec.id === 'm5c-synergy'));

    assert.equal(await figure.locator('details.diagram__text > pre').count(), 1);
    assert.match(await figure.locator('details.diagram__text > pre').textContent(), /userPromptSubmitted hook/);
  });

  test('draws the project profile tree, folds and chooses in it, and keeps it inside a 320px screen', async () => {
    const { page } = await open(SPECS[0]);
    const tree = page.locator('#main figure.tree').first();
    const toggle = tree.locator('.tree__toggle').first();

    await toggle.click();
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
    await tree.locator('.tree__leaf', { hasText: '.mcp.json' }).click();
    assert.match(await tree.locator('.diagram__detail-title').textContent(), /\.mcp\.json/);

    await page.setViewportSize({ width: 320, height: 700 });
    await toggle.click();
    await tree.scrollIntoViewIfNeeded();
    assert.equal(await tree.evaluate((root) => [...root.querySelectorAll('*')].filter((el) => !el.closest('.diagram__text') && el.getBoundingClientRect().right > window.innerWidth + 1).length), 0, 'no row of the tree runs past the screen');
  });

  test('turns the picture into a list of its nodes on a narrow screen, with every node still a button', async () => {
    const context = await newContext({ viewport: { width: 320, height: 700 } });
    const page = await context.newPage();
    await page.goto(`${base}#/m5c-copilot-cli-extensions`);
    await page.waitForSelector('#main figure.diagram');
    const figure = page.locator('#main figure.diagram').first();
    await figure.scrollIntoViewIfNeeded();

    assert.equal(await figure.locator('svg.diagram__svg').isVisible(), false, 'the wires are not drawn');
    assert.equal(await figure.locator('.diagram__node').count(), SPECS.find((spec) => spec.id === 'm5c-synergy').nodes.length);
    // The page's own prose has long inline code that no rule of the SPA wraps, and the text version is the author's plain block;
    // what is asserted is the drawing.
    assert.equal(await figure.evaluate((root) => [...root.querySelectorAll('*')].filter((el) => !el.closest('.diagram__text') && el.getBoundingClientRect().right > window.innerWidth + 1).length), 0, 'nothing in the figure runs past the screen at 320px');
    assert.deepEqual(await overflowing(figure), []);
  });

  // A flow's type is in drawing units, so it shrinks with the stage: a caveat that is 11.5px at the widest the page makes the figure
  // (1024px) is under 8px at 768px. The picture has to give way to the list of its nodes, at the page's own type size, before its
  // type gets too small to read, and a reader at any width of window or zoom gets one or the other.
  describe('the type of a flow, at any width', () => {
    const MIN_TYPE_PX = 10.5;
    /** From a wide window down to the width where the list is the only way to draw a flow; 10px apart, so no stretch of widths goes unseen. */
    const WIDTHS = [...Array.from({ length: 71 }, (_, step) => 1300 - step * 10), 480, 375, 320];

    /** The smallest type a figure draws as a reader sees it, and whether it is drawn as the picture or as the list. */
    const typeOf = (figure) =>
      figure.evaluate((root) => {
        const svg = root.querySelector('svg.diagram__svg');
        const picture = getComputedStyle(svg).display !== 'none';
        const scale = picture ? svg.getBoundingClientRect().width / svg.viewBox.baseVal.width : 1;
        const size = (element, factor = 1) => parseFloat(getComputedStyle(element).fontSize) * factor;
        const sizes = [
          ...[...root.querySelectorAll('.diagram__node-label, .diagram__node-sub, .diagram__node-warn')].map((element) => size(element)),
          ...(picture ? [...root.querySelectorAll('svg.diagram__svg text')].map((element) => size(element, scale)) : []),
        ];
        return { picture, smallest: Math.min(...sizes) };
      });

    for (const spec of SPECS) {
      test(`${spec.id}: every width from ${WIDTHS[0]}px to ${WIDTHS[WIDTHS.length - 1]}px draws type of at least ${MIN_TYPE_PX}px, as the picture or as the list`, async () => {
        const { figure, page } = await open(spec);
        const seen = [];
        for (const width of WIDTHS) {
          await page.setViewportSize({ width, height: 900 });
          seen.push({ width, ...(await typeOf(figure)) });
        }

        assert.deepEqual(seen.filter((row) => !(row.smallest >= MIN_TYPE_PX)).map((row) => `${row.width}px: ${row.smallest.toFixed(2)}px ${row.picture ? 'picture' : 'list'}`), []);
        assert.equal(seen.find((row) => row.width === 1280).picture, true, 'a desktop window still gets the picture');
        assert.equal(seen.find((row) => row.width === 320).picture, false, 'a 320px screen gets the list');
      });
    }
  });

  test('opens the enlarged drawing of the dialog as a second figure that responds to its steps', async () => {
    const { page } = await open(SPECS.find((spec) => spec.id === 'm5c-synergy'));
    await page.locator('#m5c-synergy-zoom-trigger').click();
    const dialog = page.locator('#m5c-synergy-zoom-dialog');

    await dialog.waitFor({ state: 'visible' });
    const copy = dialog.locator('figure.diagram').first();
    await copy.locator('[data-diagram-next]').click();

    assert.equal((await stateOf(copy)).badge, 'Step 1 of 6');
    await page.keyboard.press('Escape');
    assert.equal(await dialog.isHidden(), true);
  });

  test('steps the enlarged drawing of the dialog with the arrow keys, and the deck behind the dialog stays where it is', async () => {
    const { page, where } = await open(SPECS.find((spec) => spec.id === 'm5c-synergy'));
    await page.locator('#m5c-synergy-zoom-trigger').click();
    const dialog = page.locator('#m5c-synergy-zoom-dialog');

    await dialog.waitFor({ state: 'visible' });
    await settle(page); // the deck reads which screen it is on a beat after the page scrolled to the figure
    const start = await where();
    const copy = dialog.locator('figure.diagram').first();
    await copy.locator('[data-node-id]').first().focus();
    await page.keyboard.press('ArrowRight');
    const stepped = (await stateOf(copy)).badge;
    for (let step = 0; step < 6; step += 1) await page.keyboard.press('ArrowRight'); // to the last step, and the arrow it has no step for
    await settle(page);

    assert.equal(stepped, 'Step 1 of 6');
    assert.equal((await stateOf(copy)).badge, 'Step 6 of 6');
    assert.deepEqual(await where(), start, 'the arrow the dialog figure had no step for did not move the deck behind it');
  });

  test('raises no script error on any segment that has a drawing', async () => {
    for (const spec of SPECS) {
      const { errors } = await open(spec);

      assert.deepEqual(errors, [], spec.id);
    }
  });
});

describe('the Lab 27 pipeline picture (docs/images/labs/vally-eval-pipeline.svg)', () => {
  const PICTURE = path.join(ROOT, 'docs/images/labs/vally-eval-pipeline.svg');
  /** Closer than this on one line, and two labels read as one string. */
  const MIN_GAP = 8;

  /** Every drawn text, and every box and badge it could sit on, as this browser lays them out (getBBox, in the picture's own units). */
  async function laidOut() {
    const context = await newContext({ viewport: { width: 1200, height: 800 } });
    const page = await context.newPage();
    await page.goto(pathToFileURL(PICTURE).href);
    return page.evaluate(() => {
      const svg = document.documentElement;
      const box = (element) => {
        const { x, y, width, height } = element.getBBox();
        return { x, y, w: width, h: height };
      };
      return {
        viewBox: { w: svg.viewBox.baseVal.width, h: svg.viewBox.baseVal.height },
        texts: [...svg.querySelectorAll('text')].map((text) => ({ text: text.textContent.trim(), ...box(text) })),
        shapes: [...svg.querySelectorAll('rect:not(.bg), circle')].map((shape) => ({ kind: shape.localName, cls: shape.getAttribute('class'), ...box(shape) })),
      };
    });
  }

  const inside = (a, b, slack = 0.5) => a.x >= b.x - slack && a.y >= b.y - slack && a.x + a.w <= b.x + b.w + slack && a.y + a.h <= b.y + b.h + slack;
  const overlapBy = (a, b) => ({ w: Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h: Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) });

  /** What is wrong with a picture's text: past the edge, over another text, closer than MIN_GAP on one line, or across the edge of a box. */
  function collisions({ viewBox, texts, shapes }) {
    const found = [];
    texts.forEach((a, at) => {
      if (a.x < 0 || a.y < 0 || a.x + a.w > viewBox.w || a.y + a.h > viewBox.h) found.push(`"${a.text}" runs past the edge of the picture`);
      for (const b of texts.slice(at + 1)) {
        const { w: across, h: down } = overlapBy(a, b); // across: how far they share a line; down: how far they share a column
        if (across > 0.5 && down > 0.5) found.push(`"${a.text}" is drawn over "${b.text}"`);
        else if (down > Math.min(a.h, b.h) / 2 && -across < MIN_GAP) found.push(`"${a.text}" and "${b.text}" are ${(-across).toFixed(1)}px apart on one line`);
      }
      const badge = shapes.some((shape) => shape.kind === 'circle' && inside(a, shape)); // a numeral sits in a badge that straddles its card on purpose
      if (badge) return;
      for (const shape of shapes) {
        const { w, h } = overlapBy(a, shape);
        if (w > 0.5 && h > 0.5 && !inside(a, shape) && !inside(shape, a)) found.push(`"${a.text}" runs across the edge of a ${shape.cls ?? shape.kind}`);
      }
    });
    return found;
  }

  test('finds the collisions it is looking for: two labels run together, and a label across the edge of a box', () => {
    const picture = {
      viewBox: { w: 100, h: 50 },
      texts: [
        { text: 'left', x: 10, y: 10, w: 30, h: 10 },
        { text: 'right', x: 41, y: 10, w: 30, h: 10 },
        { text: 'across', x: 60, y: 30, w: 30, h: 10 },
      ],
      shapes: [{ kind: 'rect', cls: 'chip', x: 5, y: 5, w: 70, h: 20 }, { kind: 'rect', cls: 'pill', x: 80, y: 25, w: 5, h: 20 }],
    };

    assert.deepEqual(collisions(picture), ['"left" and "right" are 1.0px apart on one line', '"across" runs across the edge of a pill']);
  });

  test('keeps every text clear of every other text, inside the picture, and off the edge of the box it sits on', async () => {
    const picture = await laidOut();

    assert.ok(picture.texts.length > 30, `the picture draws its text: ${picture.texts.length} texts`);
    assert.deepEqual(collisions(picture), []);
  });
});

describe('all thirteen stand-alone lab SVGs in Chromium', () => {
  const names = [
    'cli-env-context-diagnose.svg',
    'hooks-lifecycle-15-events.svg',
    'lab21-managed-settings-lockdown.svg',
    'lab22-speckit-org-catalog.svg',
    'lab23-sdlc-gates-rework.svg',
    'lab24-funnel-task-dispatch.svg',
    'lab26-copilot-app-canvases.svg',
    'otel-span-tree.svg',
    'three-surfaces-guide.svg',
    'vally-eval-pipeline.svg',
    'vscode-agent-debug-logs.svg',
    'vscode-chat-debug-view.svg',
    'vscode-customizations-and-hooks.svg',
  ];
  const animated = new Set(names.filter((name) => /^lab2[1-4]-|^lab26-/.test(name)));

  async function audit(name, reducedMotion) {
    const context = await newContext({ viewport: { width: 1700, height: 1100 }, reducedMotion });
    const page = await context.newPage();
    const pageErrors = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    await page.goto(pathToFileURL(path.join(SVG_DIR, name)).href);
    await page.waitForTimeout(150);

    const result = await page.evaluate(() => {
      const svg = document.documentElement;
      const view = {
        width: svg.viewBox.baseVal.width,
        height: svg.viewBox.baseVal.height,
      };
      const rootMatrix = svg.getScreenCTM();
      const toRoot = (rect) => {
        if (!rootMatrix) return { x: rect.left, y: rect.top, width: rect.width, height: rect.height };
        const inverse = rootMatrix.inverse();
        const one = new DOMPoint(rect.left, rect.top).matrixTransform(inverse);
        const two = new DOMPoint(rect.right, rect.bottom).matrixTransform(inverse);
        return {
          x: Math.min(one.x, two.x),
          y: Math.min(one.y, two.y),
          width: Math.abs(two.x - one.x),
          height: Math.abs(two.y - one.y),
        };
      };
      const boxOf = (element) => {
        const rect = element.getBoundingClientRect();
        return toRoot(rect);
      };
      const inside = (small, large, slack = 0.75) =>
        small.x >= large.x - slack &&
        small.y >= large.y - slack &&
        small.x + small.width <= large.x + large.width + slack &&
        small.y + small.height <= large.y + large.height + slack;
      const parseColor = (value) => {
        const match = /rgba?\(([^)]+)\)/.exec(value);
        if (!match) return null;
        const parts = match[1].split(/[,\s/]+/).filter(Boolean).map(Number);
        if (parts.length < 3 || parts.slice(0, 3).some(Number.isNaN)) return null;
        return { rgb: parts.slice(0, 3), alpha: parts.length > 3 ? parts[3] : 1 };
      };
      const luminance = ({ rgb }) => {
        const channels = rgb.map((value) => {
          const channel = value / 255;
          return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
      };
      const shapes = [...svg.querySelectorAll('rect, circle, ellipse, polygon')];
      const paintedShapes = shapes.map((element) => {
        const style = getComputedStyle(element);
        return {
          element,
          box: boxOf(element),
          color: parseColor(style.fill),
          opacity: Number(style.opacity),
        };
      }).filter((shape) => shape.color && shape.color.alpha > 0 && shape.opacity > 0);
      const fallback = paintedShapes.find((shape) => shape.box.x <= 0.5 && shape.box.y <= 0.5 && shape.box.width >= view.width - 1 && shape.box.height >= view.height - 1)?.color;
      const overflows = [];
      const contrast = [];
      const texts = [...svg.querySelectorAll('text')];
      const contrastNodes = [...svg.querySelectorAll('text, tspan')];

      for (const text of texts) {
        const box = boxOf(text);
        const value = (text.textContent || '').replace(/\s+/g, ' ').trim();
        const center = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
        if (!inside(box, { x: 0, y: 0, width: view.width, height: view.height })) {
          overflows.push(`${value}: outside the viewBox (${box.x.toFixed(1)},${box.y.toFixed(1)} ${box.width.toFixed(1)}x${box.height.toFixed(1)})`);
        }
        const candidates = paintedShapes.filter((shape) =>
          center.x >= shape.box.x - 0.5 &&
          center.x <= shape.box.x + shape.box.width + 0.5 &&
          center.y >= shape.box.y - 0.5 &&
          center.y <= shape.box.y + shape.box.height + 0.5 &&
          !shape.element.classList.contains('bg') &&
          !shape.element.classList.contains('lane') &&
          Boolean(text.compareDocumentPosition(shape.element) & Node.DOCUMENT_POSITION_PRECEDING),
        ).sort((a, b) => (a.box.width * a.box.height) - (b.box.width * b.box.height));
        const container = candidates[0]?.box;
        if (container && !inside(box, container)) {
          overflows.push(`${value}: outside its smallest painted container`);
        }
      }

      for (const node of contrastNodes) {
        const value = (node.textContent || '').replace(/\s+/g, ' ').trim();
        if (!value || !/[\p{L}\p{N}]/u.test(value)) continue;
        const foreground = parseColor(getComputedStyle(node).fill);
        if (!foreground) continue;
        const nodeBox = boxOf(node);
        const center = { x: nodeBox.x + nodeBox.width / 2, y: nodeBox.y + nodeBox.height / 2 };
        const candidates = paintedShapes.filter((shape) =>
          center.x >= shape.box.x - 0.5 &&
          center.x <= shape.box.x + shape.box.width + 0.5 &&
          center.y >= shape.box.y - 0.5 &&
          center.y <= shape.box.y + shape.box.height + 0.5 &&
          Boolean(node.compareDocumentPosition(shape.element) & Node.DOCUMENT_POSITION_PRECEDING),
        ).sort((a, b) => (a.box.width * a.box.height) - (b.box.width * b.box.height));
        const background = candidates[0]?.color ?? fallback;
        if (!background) continue;
        const high = Math.max(luminance(foreground), luminance(background));
        const low = Math.min(luminance(foreground), luminance(background));
        contrast.push({ value, ratio: (high + 0.05) / (low + 0.05) });
      }

      const durations = [...svg.querySelectorAll('*')].flatMap((element) => {
        const style = getComputedStyle(element);
        const animations = style.animationDuration.split(',').map(Number.parseFloat).filter((duration) => duration > 0);
        const transitions = style.transitionDuration.split(',').map(Number.parseFloat).filter((duration) => duration > 0);
        return style.animationName !== 'none' && animations.length > 0
          ? [{ element: element.getAttribute('class') || element.localName, animations, transitions }]
          : transitions.length > 0
            ? [{ element: element.getAttribute('class') || element.localName, animations: [], transitions }]
            : [];
      });
      return {
        view,
        textCount: texts.length,
        overflows,
        minContrast: contrast.reduce((minimum, item) => item.ratio < minimum.ratio ? item : minimum, { value: '', ratio: Infinity }),
        reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
        durations,
      };
    });

    return { ...result, pageErrors, page };
  }

  test('renders without text overflow, keeps text at least 4.5:1, and suppresses animation for reduced motion', async () => {
    assert.deepEqual(readdirSync(SVG_DIR).filter((name) => name.endsWith('.svg')).sort(), [...names].sort());

    const reports = [];
    const screenDir = process.env.LAB_SVG_QA_SCREENSHOT_DIR;
    if (screenDir) mkdirSync(screenDir, { recursive: true });
    for (const name of names) {
      const reduced = await audit(name, 'reduce');
      reports.push({ name, ...reduced, animated: 0 });
      assert.equal(reduced.reducedMotion, true, `${name}: the browser emulates reduced motion`);
      assert.equal(reduced.durations.length, 0, `${name}: no animation or transition survives reduced motion`);
      assert.deepEqual(reduced.pageErrors, [], `${name}: no browser error`);
      assert.ok(reduced.textCount > 10, `${name}: the browser laid out real SVG text`);
      if (animated.has(name)) {
        const normal = await audit(name, 'no-preference');
        reports.at(-1).animated = normal.durations.length;
        assert.ok(normal.durations.length > 0, `${name}: the normal picture is animated`);
        if (screenDir) {
          await normal.page.screenshot({ path: path.join(screenDir, `AC2-${name.replace(/\.svg$/, '')}.png`) });
        }
      } else if (screenDir) {
        await reduced.page.screenshot({ path: path.join(screenDir, `AC2-${name.replace(/\.svg$/, '')}.png`) });
      }
    }

    const minContrast = reports.reduce(
      (minimum, report) => report.minContrast.ratio < minimum.minContrast.ratio ? report : minimum,
      reports[0],
    );
    const failures = reports.flatMap((report) => {
      const found = [...report.overflows];
      if (report.minContrast.ratio < 4.5) found.push(`minimum contrast ${report.minContrast.ratio.toFixed(3)}:1 on "${report.minContrast.value}"`);
      return found.map((failure) => `${report.name}: ${failure}`);
    });
    const overflowCount = reports.reduce((total, report) => total + report.overflows.length, 0);
    if (screenDir) {
      const gallery = await (await newContext({ viewport: { width: 1800, height: 1200 } })).newPage();
      const cards = names.map((name) => {
        const source = readFileSync(path.join(SVG_DIR, name)).toString('base64');
        const report = reports.find((item) => item.name === name);
        return `<section><h2>${name}</h2><img alt="${name}" src="data:image/svg+xml;base64,${source}"><p>${report.textCount} text nodes · ${report.overflows.length} overflows · min ${report.minContrast.ratio.toFixed(2)}:1 · motion ${report.animated}</p></section>`;
      }).join('');
      await gallery.setContent(`<!doctype html><meta charset="utf-8"><style>
        *{box-sizing:border-box}body{margin:0;padding:32px;background:#080c12;color:#e6edf3;font:18px Segoe UI,sans-serif}
        header{display:flex;justify-content:space-between;align-items:end;margin-bottom:24px}h1{margin:0;font-size:34px}        .pass{color:#3fb950;font-weight:700}.fail{color:#f85149;font-weight:700}
        main{display:grid;grid-template-columns:repeat(3,1fr);gap:18px}section{background:#161b22;border:1px solid #30363d;border-radius:12px;overflow:hidden}
        h2{margin:0;padding:10px 12px;font-size:16px}img{display:block;width:100%;aspect-ratio:16/9;object-fit:contain;background:#0d1117}
        p{margin:0;padding:8px 12px;color:#9da7b3;font-size:14px}
      </style><header><div><h1>PR #92 · AC2 · Chromium SVG proof</h1><p>All 13 diagrams rendered in headless Chromium</p></div><div class="${failures.length ? 'fail' : 'pass'}">${failures.length ? 'FAIL' : '13/13 PASS'} · ${overflowCount} overflows · min ${minContrast.minContrast.ratio.toFixed(2)}:1 · reduced motion = 0 animations</div></header><main>${cards}</main>`);
      await gallery.screenshot({ path: path.join(screenDir, 'AC2-all-13-svgs.png'), fullPage: true });
    }
    assert.deepEqual(failures, [], `all SVGs pass; lowest contrast was ${minContrast.name} (${minContrast.minContrast.ratio.toFixed(3)}:1)`);
  });
});
