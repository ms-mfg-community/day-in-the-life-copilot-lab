// Drawn diagrams for what the slides carry as blocks of box-drawing text. A directory tree drawn in text becomes an explorer
// (folders fold, every row can be chosen); a flow drawn in boxes and arrows becomes a drawing with nodes that can be chosen and a
// step-through of its edges, from a description in workshop/spa/content/diagrams.json that names the segment and a phrase the
// block contains. A block nothing matches stays as it is, and the text block always stays with the drawing, as its text
// version: the drawing adds, it never takes away. Runs in a browser only: the shell's DOM doubles have no createElementNS.
//
// What is drawn, and how it behaves, is not written here: the Reveal.js deck shows the same diagrams, so the markup comes from
// diagram-kit.mjs and the behavior from diagram-runtime.mjs, and the stylesheet from diagram-kit.css (imported by styles.css).
// This file finds the blocks and puts the drawings where they were.

import specs from '../../content/diagrams.json';
import { create } from '../interactions/dom';
import { isTreeText, parseTree, renderFlow, renderTree, type FlowSpec } from './diagram-kit.mjs';
import { bindFigure } from './diagram-runtime.mjs';

const FLOWS = (specs as { diagrams: FlowSpec[] }).diagrams;

interface Drawn {
  readonly figure: HTMLElement;
  readonly dispose: () => void;
}

/** The figure a string of markup holds. The markup is the kit's own, and every value in it from a description was escaped there. */
function figureOf(doc: Document, markup: string): HTMLElement {
  const host = doc.createElement('div');
  host.innerHTML = markup;
  return host.firstElementChild as HTMLElement;
}

/** The text block joins the figure as its text version, in a disclosure. */
function addTextVersion(doc: Document, figure: HTMLElement, block: HTMLElement): void {
  figure.append(create(doc, 'details', { class: 'diagram__text' }, create(doc, 'summary', {}, 'Text version'), block));
}

function drawFlow(doc: Document, spec: FlowSpec, relayKeys: boolean): Drawn {
  const figure = figureOf(doc, renderFlow(spec, { density: 'full', caption: true }));
  return { figure, dispose: bindFigure(figure, { relayKeys }) };
}

/**
 * A second, live drawing of a flow already drawn in `figure`, for the enlarge dialog: a copy of its DOM would carry the
 * nodes and the steppers without what they do. Null when `figure` is not a flow, or where nothing can be drawn. It does not hand
 * an arrow it has no step for on to the deck: the deck behind a dialog must stay where it is.
 */
export function redraw(doc: Document, figure: HTMLElement): Drawn | null {
  if (typeof doc.createElementNS !== 'function') return null;
  const spec = FLOWS.find((candidate) => candidate.id === figure.getAttribute('data-diagram'));
  const block = figure.querySelector<HTMLElement>('details > pre');
  if (!spec || !block) return null;
  const drawn = drawFlow(doc, spec, false);
  addTextVersion(doc, drawn.figure, block.cloneNode(true) as HTMLElement);
  return drawn;
}

/** Replaces, in `root`, every text block the segment's diagrams describe, and every text-drawn tree, with its drawing. */
export function renderDiagrams(doc: Document, root: HTMLElement, segmentId: string): () => void {
  if (typeof doc.createElementNS !== 'function' || typeof root.querySelectorAll !== 'function') return () => undefined;
  const disposers: Array<() => void> = [];
  let trees = 0;
  for (const block of Array.from(root.querySelectorAll<HTMLElement>('pre'))) {
    const text = block.textContent ?? '';
    const spec = FLOWS.find((candidate) => candidate.segment === segmentId && text.includes(candidate.match));
    try {
      let drawn: Drawn | undefined;
      if (spec) drawn = drawFlow(doc, spec, true); // the deck of the page ignores keys that start inside a widget: the figure hands its spare arrows on
      else if (isTreeText(text)) {
        trees += 1;
        const figure = figureOf(doc, renderTree(parseTree(text), { idPrefix: `${segmentId}-tree-${trees}`, label: 'File tree' }));
        drawn = { figure, dispose: bindFigure(figure) };
      }
      if (drawn === undefined) continue;
      block.replaceWith(drawn.figure); // the block is now inside the figure, as its text version
      addTextVersion(doc, drawn.figure, block);
      disposers.push(drawn.dispose);
    } catch (error) {
      console.error(`diagram in ${segmentId} was not drawn`, error); // the text block stays
    }
  }
  return () => disposers.forEach((dispose) => dispose());
}
