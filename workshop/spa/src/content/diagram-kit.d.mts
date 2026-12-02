// Types for diagram-kit.mjs, which is plain JavaScript so that the Reveal.js build, running in Node with no compile step, can
// import the very module the Teaching SPA does.

export interface FlowNode {
  readonly id: string;
  readonly label: readonly string[];
  readonly col: number;
  readonly row: number;
  readonly kind?: 'box' | 'actor' | 'gate' | 'model' | 'note';
  readonly icon?: string;
  readonly detail?: string;
  readonly warn?: string;
}

export interface FlowEdge {
  readonly from: string;
  readonly to: string;
  readonly label?: string;
  readonly detail?: string;
  readonly dashed?: boolean;
}

export interface FlowBand {
  readonly label: string;
  readonly rows: readonly number[];
  readonly tone?: 'calm' | 'hot';
}

export interface FlowSpec {
  readonly id: string;
  readonly segment: string;
  readonly match: string;
  readonly title: string;
  readonly absorbs?: readonly string[];
  readonly steps?: readonly string[];
  readonly bands?: readonly FlowBand[];
  readonly nodes: readonly FlowNode[];
  readonly edges: readonly FlowEdge[];
}

export interface FlowOptions {
  /** `lean` shows a node's name and one line; `full` shows every line and the caveat. */
  readonly density?: 'lean' | 'full';
  /** Whether the title is drawn under the figure. It is the figure's accessible name either way. */
  readonly caption?: boolean;
  readonly topExtra?: number;
}

export interface TreeEntry {
  readonly name: string;
  readonly note: string;
  readonly depth: number;
  readonly children: TreeEntry[];
}

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface Rect extends Point {
  readonly w: number;
  readonly h: number;
}

export interface Curve {
  readonly p0: Point;
  readonly c0: Point;
  readonly c1: Point;
  readonly p1: Point;
}

export interface LaidOutEdge {
  readonly index: number;
  readonly from: string;
  readonly to: string;
  readonly dashed: boolean;
  readonly curve: Curve;
  readonly head: readonly Point[];
  readonly label: (Rect & { readonly lines: readonly string[]; readonly cx: number; readonly cy: number }) | null;
}

export interface LaidOutBand {
  readonly label: string;
  readonly tone: 'calm' | 'hot';
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly tagW: number;
  readonly tagX: number;
  readonly tagY: number;
}

export interface LaidOutChip extends Rect {
  readonly label: string;
  readonly index: number;
}

export interface FlowLayout {
  readonly width: number;
  readonly height: number;
  readonly rects: Readonly<Record<string, Rect>>;
  readonly edges: readonly LaidOutEdge[];
  readonly bands: readonly LaidOutBand[];
  readonly chips: readonly LaidOutChip[];
  readonly density: 'lean' | 'full';
  readonly byId: ReadonlyMap<string, FlowNode>;
}

export const GEOMETRY: Readonly<Record<string, number>>;
export const ICON_NAMES: readonly string[];

export function escapeHtml(value: unknown): string;
export function wrapText(text: string, width: number): string[];
export function nodeWords(node: FlowNode): string[];
export function nodeDetail(node: FlowNode): string;
export function edgeDetail(edge: FlowEdge, byId: ReadonlyMap<string, FlowNode>): string;
export function iconFor(node: FlowNode): string;
export function layoutFlow(spec: FlowSpec, options?: FlowOptions): FlowLayout;
export function layoutFlowFitted(spec: FlowSpec, options?: FlowOptions): FlowLayout;
export function renderFlow(spec: FlowSpec, options?: FlowOptions): string;
export function parseTree(text: string): TreeEntry[];
export function isTreeText(text: string): boolean;
export function renderTree(entries: readonly TreeEntry[], options?: { readonly idPrefix?: string; readonly label?: string }): string;
