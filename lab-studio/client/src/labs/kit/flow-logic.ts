import type { ReactNode } from "react";
import { canStep, stepSelection, toggleSelection } from "../diagram-logic";

/**
 * What a FlowStepper decides, as pure functions: which node is selected, how Previous, Next and Play walk the authored order,
 * what the what-if toggles currently say, and what status each node shows. The component only draws it. Nothing here touches
 * React at run time, the DOM or a timer, so the manual's step bodies stay server-renderable and the server's tests call it
 * directly. The selection and walking helpers are diagram-logic's own, shared with Lab 25's and Lab 27's diagrams.
 */

// ── what a lab authors ───────────────────────────────────────────────────────

export interface FlowNode {
  id: string;
  /** The node's name, on its button. */
  label: string;
  /** A short status shown on the button, such as "eager" or "on demand". The outcome can replace it. */
  tag?: string;
  /** The inspector's heading when this node is selected. Defaults to the label. */
  title?: string;
  /** What the inspector says about the node, and what the text version lists. */
  detail: ReactNode;
}

/** A simple connector from one node to another. There is no layout engine: edges are listed under their source. */
export interface FlowEdge {
  from: string;
  to: string;
  /** What has to be true to take it, such as "approved". */
  label?: string;
}

export interface FlowChoice {
  value: string;
  label: string;
}

/** A what-if control: one labelled group of buttons, exactly one of which is pressed. */
export interface FlowToggle {
  id: string;
  /** What the learner is changing, such as "Marketplace policy". */
  label: string;
  choices: readonly FlowChoice[];
  /** The value it starts at. Defaults to the first choice. */
  initial?: string;
}

/** Colour is never the only signal: every tone is shown with its tag, and a glyph, as text. */
export type FlowTone = "allowed" | "refused" | "caution" | "info";

export interface NodeOutcome {
  tone: FlowTone;
  /** The word the node shows beside its tint: "allowed", "refused". */
  tag: string;
}

export interface FlowOutcome {
  /** The sentence the learner reads: what happens with these values. */
  text: string;
  /** What happened at each node it names. A node it does not name keeps its own tag and no tint. */
  nodes?: Readonly<Record<string, NodeOutcome>>;
}

export type FlowValues = Readonly<Record<string, string>>;

/** The caller's rule, pure: the toggles' values in, what the learner sees out. */
export type OutcomeFn = (values: FlowValues) => FlowOutcome;

// ── state ────────────────────────────────────────────────────────────────────

export interface FlowState {
  selected: string | null;
  values: FlowValues;
  playing: boolean;
  /** Last walked node inside `order`, so inspecting an off-walk branch can offer a one-click return. */
  lastWalked: string | null;
}

export type FlowAction =
  | { type: "select"; id: string; order?: readonly string[] }
  | { type: "step"; delta: 1 | -1; order: readonly string[] }
  | { type: "set"; toggle: string; value: string }
  | { type: "play"; order: readonly string[] }
  | { type: "tick"; order: readonly string[] }
  | { type: "pause" };

/** Milliseconds between steps while Play is running. Nothing plays until the learner presses it. */
export const PLAY_STEP_MS = 1600;

/** The authored order, or the nodes' own order when none is given; an id that is not a node, or repeated, is dropped. */
export function resolveOrder(
  nodes: readonly FlowNode[],
  order: readonly string[] | undefined,
): string[] {
  const known = new Set(nodes.map((node) => node.id));
  const wanted = order ?? nodes.map((node) => node.id);
  return wanted.filter((id, at) => known.has(id) && wanted.indexOf(id) === at);
}

export function initialValues(toggles: readonly FlowToggle[]): FlowValues {
  return Object.fromEntries(
    toggles.map((toggle) => [toggle.id, toggle.initial ?? toggle.choices[0]?.value ?? ""]),
  );
}

export function initialFlowState(toggles: readonly FlowToggle[]): FlowState {
  return { selected: null, values: initialValues(toggles), playing: false, lastWalked: null };
}

/** Where "Return to walk" lands from an off-walk branch: the last walked step, else the start of `order`. */
export function returnWalkTarget(
  order: readonly string[],
  lastWalked: string | null,
): string | undefined {
  return lastWalked !== null && order.includes(lastWalked) ? lastWalked : order[0];
}

/**
 * Select, step, flip a toggle, or run Play. Choosing a node or stepping by hand stops Play. Play from nothing, or from the
 * last node, starts at the first; from the middle it carries on. A tick advances one node and stops Play on the last.
 */
export function flowReducer(state: FlowState, action: FlowAction): FlowState {
  switch (action.type) {
    case "select": {
      const selected = toggleSelection(state.selected, action.id);
      const lastWalked =
        selected !== null && action.order?.includes(selected) ? selected : state.lastWalked;
      return { ...state, selected, playing: false, lastWalked };
    }
    case "step": {
      const selected = stepSelection(action.order, state.selected, action.delta);
      const lastWalked =
        selected !== null && action.order.includes(selected) ? selected : state.lastWalked;
      return { ...state, selected, playing: false, lastWalked };
    }
    case "set":
      return { ...state, values: { ...state.values, [action.toggle]: action.value } };
    case "play": {
      const first = action.order[0];
      if (first === undefined) return state;
      const restart = state.selected === null || !canStep(action.order, state.selected, 1);
      const selected = restart ? first : state.selected;
      const lastWalked =
        selected !== null && action.order.includes(selected) ? selected : state.lastWalked;
      return { ...state, selected, playing: true, lastWalked };
    }
    case "tick": {
      if (!state.playing) return state;
      const selected = stepSelection(action.order, state.selected, 1);
      const lastWalked =
        selected !== null && action.order.includes(selected) ? selected : state.lastWalked;
      return { ...state, selected, playing: canStep(action.order, selected, 1), lastWalked };
    }
    case "pause":
      return { ...state, playing: false };
  }
}

// ── what the nodes show ──────────────────────────────────────────────────────

export interface NodeStatus {
  tag: string;
  /** Undefined when the outcome says nothing about this node, so it is not tinted. */
  tone: FlowTone | undefined;
}

/** The status a node shows: the outcome's word and tone for it, else the node's own tag and no tint. */
export function nodeStatus(node: FlowNode, outcome: FlowOutcome | undefined): NodeStatus {
  const named = outcome?.nodes?.[node.id];
  return named ? { tag: named.tag, tone: named.tone } : { tag: node.tag ?? "", tone: undefined };
}

/** The glyph that goes with a tone, so a tint always has a shape and a word beside it. */
export const TONE_GLYPH: Readonly<Record<FlowTone, string>> = {
  allowed: "✓",
  refused: "✕",
  caution: "!",
  info: "i",
};

/** Every node, the authored order first and any node the order leaves out after it, for the text version. */
export function listedNodes(nodes: readonly FlowNode[], order: readonly string[]): FlowNode[] {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const walked = order.flatMap((id) => byId.get(id) ?? []);
  return [...walked, ...nodes.filter((node) => !order.includes(node.id))];
}

/** The outgoing edges of one node, in the order they were authored. */
export function edgesFrom(edges: readonly FlowEdge[], id: string): FlowEdge[] {
  return edges.filter((edge) => edge.from === id);
}

// ── keyboard ─────────────────────────────────────────────────────────────────

/**
 * Which node is the list's one stop in the Tab order. The arrow keys move focus inside the list, so Tab only has to get into
 * it and out again however many nodes there are: the node that last had focus, else the selected node, else the first. An id
 * that is no longer a node is passed over, so the list has a stop for as long as it has a node.
 */
export function tabStopId(
  nodes: readonly FlowNode[],
  focused: string | null,
  selected: string | null,
): string | undefined {
  const isNode = (id: string | null): id is string => id !== null && nodes.some((node) => node.id === id);
  if (isNode(focused)) return focused;
  if (isNode(selected)) return selected;
  return nodes[0]?.id;
}
