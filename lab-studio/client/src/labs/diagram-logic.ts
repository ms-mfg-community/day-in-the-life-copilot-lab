/**
 * The interaction logic of the lab manuals' interactive diagrams, as pure functions.
 *
 * Nothing here touches React, the DOM or an import: the components in ./interactive-diagram.tsx
 * render what these functions decide, and the server's tests call them directly. Keep it that
 * way: the manual's step bodies are server-rendered in tests, so a diagram must be able to
 * answer every question about its state without a browser.
 */

// ── selection ────────────────────────────────────────────────────────────────

/** At most one node is selected: choosing the selected node clears it, choosing another replaces it. */
export function toggleSelection<T extends string>(current: T | null, id: T): T | null {
  return current === id ? null : id;
}

/**
 * Walks `order` by one step. From nothing, Next lands on the first stage and Previous stays on
 * nothing. Both directions clamp at the ends; an id that is not in `order` is left alone.
 */
export function stepSelection(
  order: readonly string[],
  current: string | null,
  delta: 1 | -1,
): string | null {
  if (order.length === 0) return null;
  if (current === null) return delta === 1 ? (order[0] ?? null) : null;
  const at = order.indexOf(current);
  if (at === -1) return current;
  return order[Math.min(order.length - 1, Math.max(0, at + delta))] ?? current;
}

/** Whether a step in that direction would move anywhere: drives aria-disabled on Previous and Next. */
export function canStep(
  order: readonly string[],
  current: string | null,
  delta: 1 | -1,
): boolean {
  if (order.length === 0) return false;
  if (current === null) return delta === 1;
  const at = order.indexOf(current);
  if (at === -1) return false;
  return delta === 1 ? at < order.length - 1 : at > 0;
}

/** "Step 2 of 5" for a selected stage (0-based `index`), "5 steps" before the walk starts. */
export function stepBadge(index: number | null, total: number): string {
  return index === null ? `${total} steps` : `Step ${index + 1} of ${total}`;
}

// ── keyboard ─────────────────────────────────────────────────────────────────

/**
 * Where focus goes when `key` is pressed on node `current` of `count`: Left/Right (and Up/Down
 * in a vertical tree) step by one and clamp at the ends, Home and End jump to them. `null`
 * means the key is not ours, so the browser keeps it.
 */
export function nextFocusIndex(
  current: number,
  count: number,
  key: string,
  vertical = false,
): number | null {
  if (count <= 0 || current < 0 || current >= count) return null;
  const last = count - 1;
  switch (key) {
    case "Home":
      return 0;
    case "End":
      return last;
    case "ArrowRight":
      return Math.min(last, current + 1);
    case "ArrowLeft":
      return Math.max(0, current - 1);
    case "ArrowDown":
      return vertical ? Math.min(last, current + 1) : null;
    case "ArrowUp":
      return vertical ? Math.max(0, current - 1) : null;
    default:
      return null;
  }
}

// ── cost: the span tree and the 2× double count ──────────────────────────────

export type CostMode = "root" | "all";

/** 1 AIC (AI credit) = 1e9 nano-AIU, the raw unit github.copilot.nano_aiu records. */
export const NANO_PER_AIC = 1e9;

/** The filter a cost query needs: both conditions, because permission spans also have an empty ParentSpanId. */
export const ROOT_FILTER = 'SpanName == "invoke_agent" and isempty(ParentSpanId)';

export interface SpanSpec {
  /** Stable id: the node's key. */
  id: string;
  /** SpanName exactly as the exporter writes it, for example "chat claude-haiku-4.5". */
  spanName: string;
  /** ParentSpanId; "" for a root span. */
  parentSpanId: string;
  /** The raw github.copilot.nano_aiu this span carries; 0 when it carries none. */
  nanoAiu: number;
  /** A short role shown beside the name. */
  role: string;
  /** What the learner reads in the inspector. */
  summary: string;
}

/** The node that is not a span: the attribute and its unit. */
export interface UnitSpec {
  id: string;
  label: string;
  summary: string;
}

export function isRootInvokeAgent(
  span: Pick<SpanSpec, "spanName" | "parentSpanId">,
): boolean {
  return span.spanName === "invoke_agent" && span.parentSpanId === "";
}

/** How many ancestors a span has: 0 for a root, 1 for its children. A missing parent or a loop ends the walk. */
export function spanDepth(spans: readonly SpanSpec[], span: SpanSpec): number {
  const seen = new Set<string>([span.id]);
  let depth = 0;
  let current = span;
  for (;;) {
    const parent =
      current.parentSpanId === ""
        ? undefined
        : spans.find((candidate) => candidate.id === current.parentSpanId);
    if (!parent || seen.has(parent.id)) return depth;
    seen.add(parent.id);
    depth += 1;
    current = parent;
  }
}

/** What a span adds to the sum in this mode, in nano-AIU; null when the filter leaves it out. */
export function contribution(span: SpanSpec, mode: CostMode): number | null {
  return mode === "all" || isRootInvokeAgent(span) ? span.nanoAiu : null;
}

export function sumNanoAiu(spans: readonly SpanSpec[], mode: CostMode): number {
  return spans.reduce((total, span) => total + (contribution(span, mode) ?? 0), 0);
}

/** How many times the all-spans sum overstates the true turn total (1 when there is no root cost to compare). */
export function doubleCountFactor(spans: readonly SpanSpec[]): number {
  const root = sumNanoAiu(spans, "root");
  return root === 0 ? 1 : sumNanoAiu(spans, "all") / root;
}

export function formatFactor(factor: number): string {
  return `${Number.isInteger(factor) ? factor : Number(factor.toFixed(1))}×`;
}

/** Raw nano-AIU as the AIC a reader sees: "113.2 AIC", "0 AIC", "0.05 AIC". */
export function formatAic(nanoAiu: number): string {
  return `${Number((nanoAiu / NANO_PER_AIC).toFixed(2))} AIC`;
}

export function formatNano(nanoAiu: number): string {
  return nanoAiu.toLocaleString("en-US");
}

export interface SpanTreeState {
  selected: string | null;
  mode: CostMode;
}

export type SpanTreeAction =
  | { type: "select"; id: string }
  | { type: "mode"; mode: CostMode };

export function spanTreeReducer(
  state: SpanTreeState,
  action: SpanTreeAction,
): SpanTreeState {
  switch (action.type) {
    case "select":
      return { ...state, selected: toggleSelection(state.selected, action.id) };
    case "mode":
      return { ...state, mode: action.mode };
  }
}

// ── the pipeline and its cost bands ──────────────────────────────────────────

export type BandId = "free" | "billable";

export interface StageForm {
  /** What the stage is in this band: "dry-run", "copilot CLI". */
  name: string;
  detail: string;
}

export interface PipelineStage {
  id: string;
  label: string;
  /** What the stage works with or produces, as the lab's picture labels it. */
  artifact: string;
  /** What the stage is, in one sentence. */
  summary: string;
  /** What the stage is in each band; null when it runs the same way in every tier. */
  forms: Record<BandId, StageForm | null>;
  /** Said of a stage that does not change with the tier. */
  sameInEveryTier?: string;
}

export interface PipelineBand {
  id: BandId;
  /** "0 AIC" or "Billable AIC". */
  label: string;
  /** "Tiers 0–1" or "Tier 2". */
  tiers: string;
  /** The one line on the toggle. */
  scope: string;
  /** What the inspector says when the band is chosen and no stage is. */
  detail: string;
}

export interface StageFact {
  label: string;
  value: string;
  /** True for the line that belongs to the chosen band. */
  selected?: boolean;
}

export function stageForm(stage: PipelineStage, band: BandId): StageForm | null {
  return stage.forms[band];
}

export function isTierSpecific(stage: PipelineStage): boolean {
  return stage.forms.free !== null || stage.forms.billable !== null;
}

/** The stages whose form is specific to this band; none when no band is chosen. */
export function bandHighlights(
  stages: readonly PipelineStage[],
  band: BandId | null,
): string[] {
  return band === null
    ? []
    : stages.filter((stage) => stage.forms[band] !== null).map((stage) => stage.id);
}

/** What the inspector lists for a stage: what it is, its artifact, and which tiers run it, and how. */
export function stageFacts(
  stage: PipelineStage,
  band: BandId | null,
  bands: readonly PipelineBand[],
): StageFact[] {
  const facts: StageFact[] = [
    { label: "What it is", value: stage.summary },
    { label: "Artifact", value: stage.artifact },
    { label: "Runs in", value: bands.map((b) => b.tiers).join(" and ") },
  ];
  if (!isTierSpecific(stage)) {
    facts.push({
      label: "Every tier",
      value: stage.sameInEveryTier ?? "It runs the same way in every tier.",
    });
    return facts;
  }
  for (const b of bands) {
    const form = stage.forms[b.id];
    if (form) {
      facts.push({
        label: `${b.tiers} · ${b.label}`,
        value: `${form.name}: ${form.detail}`,
        selected: b.id === band,
      });
    }
  }
  return facts;
}

export interface PipelineState {
  stage: string | null;
  band: BandId | null;
}

export type PipelineAction =
  | { type: "stage"; id: string }
  | { type: "band"; id: BandId }
  | { type: "step"; delta: 1 | -1; order: readonly string[] };

export function pipelineReducer(
  state: PipelineState,
  action: PipelineAction,
): PipelineState {
  switch (action.type) {
    case "stage":
      return { ...state, stage: toggleSelection(state.stage, action.id) };
    case "band":
      return { ...state, band: toggleSelection(state.band, action.id) };
    case "step":
      return {
        ...state,
        stage: stepSelection(action.order, state.stage, action.delta),
      };
  }
}
