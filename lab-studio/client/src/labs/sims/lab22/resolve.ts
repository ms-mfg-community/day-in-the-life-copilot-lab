import { CORE_TOKEN, type Strategy, type TemplateName } from "./fixture.js";

/**
 * Spec Kit's template composition, as `specify preset resolve` runs it (specify_cli/presets/_resolver.py and command_resolve.py
 * at the release the registry pins). Pure: layers in, a resolution out.
 *
 *  - The layers are listed highest priority first: a project override, then installed presets by priority, then installed
 *    extensions, then core. An override, an extension and core always replace; a preset says how it composes.
 *  - A top layer that replaces wins outright and every layer under it is ignored.
 *  - Otherwise the base is the nearest replace layer, scanning down from the top, and only the layers above it compose, lowest
 *    first. Prepend puts a layer's text before what is there, append after it, and wrap puts what is there where the layer's
 *    {CORE_TEMPLATE} stands. A wrap without the token makes the whole composition fail, and the command warns twice.
 */

/** What a layer contributes, and what the explorer calls each part of it. */
export interface Layer {
  /** What `top layer from:` and the chain call the layer: "project override", "contoso-sdd v1.0.0", "core". */
  readonly source: string;
  /** Where the layer's file lives in the project. */
  readonly file: string;
  readonly strategy: Strategy;
  /** The layer's text. For a wrap this is the wrapper, with its token or without it. */
  readonly text: string;
  /** Short names for the parts the layer adds: the whole of it, and for a wrap the part above and the part below the token. */
  readonly names: { readonly whole: string; readonly before?: string; readonly after?: string };
  /** The layer is not one a lab fixture ships (an override, an extension): it only shows the shape. */
  readonly illustrative: boolean;
  /** The text is a stand-in for the real file, which the explorer does not carry. */
  readonly schematic: boolean;
}

/** A run of the composed text and who put it there. */
export interface Segment {
  readonly source: string;
  readonly name: string;
  readonly text: string;
  readonly schematic: boolean;
}

export type Composition =
  | { readonly ok: true; readonly segments: readonly Segment[] }
  /** `error` is the message a wrap without its token raises. It is absent when there is no base layer at all. */
  | { readonly ok: false; readonly error?: string };

export const wrapError = (source: string): string =>
  `Wrap strategy in '${source}' is missing the ${CORE_TOKEN} placeholder. The wrapper must contain ${CORE_TOKEN} to indicate where the lower-priority content should be inserted.`;

export const COMPOSITION_ERROR = "Warning: composition error: ";
export const CANNOT_PRODUCE = "Warning: composition cannot produce output (no base layer with 'replace' strategy)";

const whole = (layer: Layer): Segment => ({
  source: layer.source,
  name: layer.names.whole,
  text: layer.text,
  schematic: layer.schematic,
});

/** A wrapper's text with the lower layer's segments where each token stood. Python's str.replace swaps every occurrence. */
function wrapAround(layer: Layer, inner: readonly Segment[]): readonly Segment[] | string {
  if (!layer.text.includes(CORE_TOKEN)) return wrapError(layer.source);
  return layer.text.split(CORE_TOKEN).flatMap((part, i): Segment[] => [
    ...(i > 0 ? inner : []),
    {
      source: layer.source,
      name: (i === 0 ? layer.names.before : layer.names.after) ?? layer.names.whole,
      text: part,
      schematic: layer.schematic,
    },
  ]);
}

/** One composing layer applied to what is already composed: the new segments, or the error that stops the composition. */
function applyLayer(layer: Layer, segments: readonly Segment[]): readonly Segment[] | string {
  switch (layer.strategy) {
    case "replace":
      return [whole(layer)];
    case "prepend":
      return [{ ...whole(layer), text: `${layer.text}\n\n` }, ...segments];
    case "append":
      return [...segments, { ...whole(layer), text: `\n\n${layer.text}` }];
    case "wrap":
      return wrapAround(layer, segments);
  }
}

/** `resolve_content`: the composed text of a stack, kept in segments so each run still says where it came from. */
export function compose(layers: readonly Layer[]): Composition {
  const top = layers[0];
  if (!top) return { ok: false };
  if (top.strategy === "replace") return { ok: true, segments: [whole(top)] };
  const baseAt = layers.findIndex((layer) => layer.strategy === "replace");
  const base = layers[baseAt];
  if (!base) return { ok: false };
  let segments: readonly Segment[] = [whole(base)];
  for (const layer of layers.slice(0, baseAt).reverse()) {
    const next = applyLayer(layer, segments);
    if (typeof next === "string") return { ok: false, error: next };
    segments = next;
  }
  return { ok: true, segments };
}

/** The composed text as one string: what Spec Kit writes out. */
export const flatten = (segments: readonly Segment[]): string => segments.map((segment) => segment.text).join("");

const RULE = /^\s*-{3,}\s*$/;

/** The lines of a segment worth showing: the blank lines and the horizontal rules between sections are left out. */
export const visibleLines = (segment: Segment): readonly string[] =>
  segment.text
    .split("\n")
    .map((line) => line.trimEnd())
    .filter((line) => line.trim() !== "" && !RULE.test(line));

export type ChainRole = "base" | "replace" | "prepend" | "append" | "wrap";

export interface ChainEntry {
  readonly position: number;
  readonly role: ChainRole;
  readonly source: string;
  readonly file: string;
  readonly illustrative: boolean;
}

export interface Resolution {
  readonly template: TemplateName;
  /** The words after `top layer from:`. */
  readonly topSource: string;
  readonly topFile: string;
  /** The contributing layers from the base up, as `Composition chain:` lists them. One layer when the top layer replaces. */
  readonly chain: readonly ChainEntry[];
  /** Layers in the stack that a replace layer above them cuts off, highest first. */
  readonly ignored: readonly Layer[];
  /** What the command warns with, in order. Empty when the composition works or nothing composes. */
  readonly warnings: readonly string[];
  /** The composed text by contributor, or null when the composition cannot produce output. */
  readonly segments: readonly Segment[] | null;
}

function chainOf(contributing: readonly Layer[], composing: boolean): readonly ChainEntry[] {
  return [...contributing].reverse().map((layer, i): ChainEntry => {
    const role: ChainRole = composing
      ? i === 0
        ? "base"
        : layer.strategy
      : layer.source === "core"
        ? "base"
        : "replace";
    return { position: i + 1, role, source: layer.source, file: layer.file, illustrative: layer.illustrative };
  });
}

const failureWarnings = (error: string | undefined): readonly string[] =>
  error === undefined ? [CANNOT_PRODUCE] : [`${COMPOSITION_ERROR}${error}`, CANNOT_PRODUCE];

/** `specify preset resolve <template>` for a stack of layers, highest priority first. */
export function resolveLayers(template: TemplateName, layers: readonly Layer[]): Resolution {
  const top = layers[0];
  if (!top) {
    return { template, topSource: "", topFile: "", chain: [], ignored: [], warnings: [], segments: null };
  }
  const composing = top.strategy !== "replace";
  // Everything from the top down to the first replace layer contributes; with none, every layer does.
  const baseAt = layers.findIndex((layer) => layer.strategy === "replace");
  const reach = baseAt >= 0 ? baseAt + 1 : layers.length;
  const result = compose(layers);
  return {
    template,
    topSource: top.source,
    topFile: top.file,
    chain: chainOf(layers.slice(0, reach), composing),
    ignored: layers.slice(reach),
    warnings: composing && !result.ok ? failureWarnings(result.error) : [],
    segments: result.ok ? result.segments : null,
  };
}

/** The names of the composed parts in order, for example "gate → base → sign-off". Empty unless two or more parts composed. */
export function orderOf(segments: readonly Segment[] | null): string {
  const shown = (segments ?? []).filter((segment) => visibleLines(segment).length > 0);
  return shown.length < 2 ? "" : shown.map((segment) => segment.name).join(" → ");
}
