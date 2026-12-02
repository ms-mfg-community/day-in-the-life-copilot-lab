// Types for diagram-runtime.mjs, which is plain JavaScript so that the Reveal.js build can write its one function into a page.

/** Gives a figure drawn by diagram-kit.mjs its behavior; returns what undoes it. `relayKeys` hands an arrow the figure has no step for to the document. */
export function bindFigure(figure: HTMLElement, options?: { readonly relayKeys?: boolean }): () => void;
