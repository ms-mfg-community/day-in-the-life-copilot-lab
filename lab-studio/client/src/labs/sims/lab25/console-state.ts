import { DATASET, FEATURE, QA_KEY, type Dataset } from "./fixture.js";
import type { PresetId } from "./kql.js";
import {
  clockOf,
  countsForKey,
  dayOf,
  gateLogsFor,
  keysOf,
  revisionOf,
  verifiedProvenance,
  whenOf,
  type GateLog,
  type KeyCounts,
  type StepAttempt,
  type VerifiedRow,
} from "./provenance.js";
import {
  contribution,
  costDoubleCount,
  costPerTask,
  rejectRate,
  type Contribution,
  type CostDoubleCountRow,
  type CostPerTaskRow,
  type RejectRateRow,
  type SumMode,
} from "./queries.js";

/**
 * The console's whole state and what it shows, as pure functions: the reducer that the controls drive, the rows each preset returns
 * for that state, the evidence beside a selected key, and the sentences the polite live region speaks. The components render what
 * these return and decide nothing, so everything a learner can see changes here first, under test.
 */

export interface ConsoleState {
  readonly preset: PresetId;
  /** The preset whose rows are on screen: null until Run preset, and again when another preset is picked. */
  readonly ran: PresetId | null;
  /** Which spans the cost dashboard sums. */
  readonly sum: SumMode;
  /** The CorrelationKey highlighted in the provenance timeline. */
  readonly key: string | null;
  /** The what-if: the spans carry no span key, so their sessions are unjoined session telemetry. */
  readonly spanKeyHidden: boolean;
}

export const initialState: ConsoleState = { preset: "cost-double-count", ran: null, sum: "root", key: null, spanKeyHidden: false };

export type Action =
  | { readonly type: "preset"; readonly preset: PresetId }
  | { readonly type: "run" }
  | { readonly type: "sum"; readonly mode: SumMode }
  | { readonly type: "key"; readonly key: string }
  | { readonly type: "hide-key" };

export function reduce(state: ConsoleState, action: Action): ConsoleState {
  switch (action.type) {
    case "preset":
      return { ...state, preset: action.preset, ran: state.ran === action.preset ? state.ran : null };
    case "run":
      return { ...state, ran: state.preset };
    case "sum":
      return { ...state, sum: action.mode };
    case "key":
      return { ...state, key: state.key === action.key ? null : action.key };
    case "hide-key":
      return { ...state, spanKeyHidden: !state.spanKeyHidden };
  }
}

// ── numbers, as the learner reads them ───────────────────────────────────────

/** AIC to one decimal, as the lab's own examples give it: 113.221 is 113.2. Exact zero stays 0. */
export const formatAic = (value: number | null): string => (value === null ? "—" : value === 0 ? "0" : value.toFixed(1));
export const formatRate = (value: number | null): string => (value === null ? "—" : String(value));
export const formatOvercount = (value: number | null): string => (value === null ? "—" : `${value}×`);

// ── what each preset returns ─────────────────────────────────────────────────

export interface CostResult {
  readonly kind: "cost-double-count";
  readonly rows: readonly CostDoubleCountRow[];
  readonly contribution: Contribution;
}

export interface TimelineRecord {
  readonly row: VerifiedRow;
  /** The revision of the artifact the row's SHA names, read from the stage record that carries it. */
  readonly revision: "" | "earlier revision" | "latest revision";
}

export interface ProvenanceResult {
  readonly kind: "provenance";
  readonly feature: string;
  readonly records: readonly TimelineRecord[];
  /** The keys the timeline can highlight, in the order they first appear. They do not change when the span key is hidden. */
  readonly keys: readonly string[];
  /** How many records come before the first record of the QA key: the timeline opens on the QA story, and these wait in a drawer. */
  readonly earlier: number;
  readonly spanKeyHidden: boolean;
}

export interface RejectResult {
  readonly kind: "reject-rate";
  readonly rows: readonly RejectRateRow[];
  /** The review-qa gate, the one Casey decides, in each window. */
  readonly qa: readonly RejectRateRow[];
}

export interface PerTaskResult {
  readonly kind: "cost-per-task";
  readonly rows: readonly CostPerTaskRow[];
}

export type ConsoleResult = CostResult | ProvenanceResult | RejectResult | PerTaskResult;

function provenanceResult(data: Dataset, spanKeyHidden: boolean): ProvenanceResult {
  const keyed = verifiedProvenance(data, FEATURE);
  const shown = spanKeyHidden ? verifiedProvenance(data, FEATURE, { spanKey: false }) : keyed;
  return {
    kind: "provenance",
    feature: FEATURE,
    records: shown.map((row) => ({ row, revision: revisionOf(shown, row) })),
    keys: keysOf(keyed),
    earlier: Math.max(0, keyed.findIndex((row) => row.CorrelationKey === QA_KEY)),
    spanKeyHidden,
  };
}

/** Run a preset over the fixture for the console's current state. Every row is computed here, from the projected tables. */
export function resultFor(preset: PresetId, state: ConsoleState, data: Dataset = DATASET): ConsoleResult {
  switch (preset) {
    case "cost-double-count":
      return { kind: preset, rows: costDoubleCount(data), contribution: contribution(data, state.sum) };
    case "provenance":
      return provenanceResult(data, state.spanKeyHidden);
    case "reject-rate": {
      const rows = rejectRate(data);
      return { kind: preset, rows, qa: rows.filter((row) => row.Gate === "review-qa") };
    }
    case "cost-per-task":
      return { kind: preset, rows: costPerTask(data) };
  }
}

// ── the evidence beside a selected key ───────────────────────────────────────

export interface Evidence {
  readonly key: string;
  readonly counts: KeyCounts;
  /** What the run log says of each gate that decided a record of the key. */
  readonly logs: readonly GateLog[];
  /** Artifacts a decision of the key was made on that have since changed: the SHA and the file it named. */
  readonly earlier: readonly { readonly sha: string; readonly file: string }[];
}

export function evidenceFor(result: ProvenanceResult, key: string, data: Dataset = DATASET): Evidence {
  const rows = result.records.map((record) => record.row);
  const own = result.records.filter((record) => record.row.CorrelationKey === key);
  const earlier = own
    .filter((record) => record.revision === "earlier revision")
    .flatMap(({ row }) => {
      const stage = rows.find((candidate) => candidate.Kind === "stage" && candidate.ArtifactSha === row.ArtifactSha);
      return stage ? [{ sha: row.ArtifactSha, file: stage.Artifact.split("/").pop() ?? stage.Artifact }] : [];
    });
  return {
    key,
    counts: countsForKey(rows, key),
    logs: gateLogsFor(data, key),
    earlier: [...new Map(earlier.map((entry) => [entry.sha, entry])).values()],
  };
}

/** A gate's attempts as the run log says them: `paused 06:27, then completed 10:48`. One on another day than the first carries its date. */
export function attemptsText(attempts: readonly StepAttempt[]): string {
  const first = attempts[0];
  return attempts
    .map((attempt) => `${attempt.Status} ${first && dayOf(attempt.Completed) !== dayOf(first.Completed) ? whenOf(attempt.Completed) : clockOf(attempt.Completed)}`)
    .join(", then ");
}

// ── the sentences under the grids, said from the rows ────────────────────────

/** Why the dashboard's total is what it is, said from the rows it summed. The numbers are the baseline window's. */
export function explainSum(summed: Contribution): string {
  const line = (name: string) => summed.Lines.find((candidate) => candidate.SpanName === name)?.ByWindow[0];
  if (summed.Mode === "all") {
    const chat = line("chat");
    return `Each chat row repeats AIC its root already totals: ${chat?.Rows ?? 0} rows carrying ${formatAic(chat?.Aic ?? null)} AIC in the baseline. All spans counts it twice.`;
  }
  return `Only invoke_agent rows with an empty ParentSpanId count. The ${line("permission")?.Rows ?? 0} baseline permission spans are parentless too, so the name is tested as well.`;
}

/** The review-qa gate's rejects out of its decisions in each window, with the rate: `5/9 (0.556)`. */
export function qaLine(result: RejectResult): string {
  const part = (row: RejectRateRow | undefined): string => (row ? `${row.Rejects}/${row.Decisions} (${formatRate(row.RejectRate)})` : "no decisions");
  const [baseline, after] = result.qa;
  return `review-qa rejected ${part(baseline)} in the baseline and ${part(after)} after.`;
}

// ── what the live region says ────────────────────────────────────────────────

const plural = (count: number, one: string, many = `${one}s`): string => `${count} ${count === 1 ? one : many}`;

/** How many records of each kind a key highlights: `2 stage records, 2 approvals, 1 sessions group`. */
export const countsText = (counts: KeyCounts): string =>
  `${plural(counts.stage, "stage record")}, ${plural(counts.approval, "approval")}, ${plural(counts.sessions, "sessions group")}`;

function costSentence(result: CostResult): string {
  const windows = result.rows.map((row) => `${row.Window}: root only ${formatAic(row.RootOnlyAiu)} AIC, all spans ${formatAic(row.AllSpansAiu)} AIC, overcount ${formatOvercount(row.Overcount)}`);
  return `cost-double-count ran. ${windows.join(". ")}.`;
}

function provenanceSentence(result: ProvenanceResult): string {
  const kinds = result.records.map((record) => record.row.Kind);
  const count = (kind: string): number => kinds.filter((k) => k === kind).length;
  const sessions = result.spanKeyHidden
    ? `${plural(count("sessions"), "unjoined session telemetry row")}`
    : plural(count("sessions"), "sessions group");
  return `provenance ran for ${result.feature}: ${plural(kinds.length, "record")}, ${count("stage")} stage, ${plural(count("approval"), "approval")}, ${sessions}.`;
}

function rejectSentence(result: RejectResult): string {
  const [baseline, after] = result.qa;
  const part = (row: RejectRateRow | undefined): string => (row ? `${row.Rejects} of ${row.Decisions} (${formatRate(row.RejectRate)})` : "no decisions");
  return `reject-rate ran. review-qa rejected ${part(baseline)} in the baseline and ${part(after)} after.`;
}

function perTaskSentence(result: PerTaskResult): string {
  const windows = result.rows.map((row) => `${row.Window}: ${plural(row.Tasks, "task")}, p50 ${formatAic(row.P50Aiu)}, p95 ${formatAic(row.P95Aiu)} AIC`);
  return `cost-per-task ran. ${windows.join(". ")}.`;
}

/** What Run preset announces: the rows' headline numbers, so a screen-reader learner hears the result the grid shows. */
export function announceRun(result: ConsoleResult): string {
  switch (result.kind) {
    case "cost-double-count":
      return costSentence(result);
    case "provenance":
      return provenanceSentence(result);
    case "reject-rate":
      return rejectSentence(result);
    case "cost-per-task":
      return perTaskSentence(result);
  }
}

export function announceSum(contributionNow: Contribution): string {
  const mode = contributionNow.Mode === "all" ? "all spans" : "root only";
  const totals = contributionNow.Totals.map((t) => `${t.Window} ${formatAic(t.Aic)} AIC from ${t.Rows} of ${t.OfRows} rows`);
  return `Summing ${mode}: ${totals.join(", ")}.`;
}

export function announceKey(key: string | null, counts: KeyCounts | null): string {
  if (key === null || counts === null) return "Highlight cleared.";
  return `Highlighting ${key}: ${countsText(counts)}.`;
}

export function announceHide(hidden: boolean, result: ProvenanceResult): string {
  const kinds = result.records.map((record) => record.row.Kind);
  const sessions = kinds.filter((kind) => kind === "sessions").length;
  const approvals = kinds.filter((kind) => kind === "approval").length;
  return hidden
    ? `Span key hidden. ${plural(sessions, "sessions row")} now read unjoined session telemetry. The ${plural(approvals, "approval")} and the stage records stay.`
    : "Span key restored. Sessions are joined by CorrelationKey again.";
}

/** The sentence a control's change is announced with, or "" when the change is already heard (a pressed state). */
export function announcementFor(prev: ConsoleState, next: ConsoleState, action: Action, data: Dataset = DATASET): string {
  switch (action.type) {
    case "preset":
      return `${action.preset} selected. ${prev.ran !== null && next.ran === null ? "Results cleared. " : ""}Run preset to see its rows.`;
    case "run":
      return announceRun(resultFor(next.preset, next, data));
    case "sum":
      return announceSum(contribution(data, next.sum));
    case "key": {
      const result = provenanceResult(data, next.spanKeyHidden);
      return announceKey(next.key, next.key === null ? null : countsForKey(result.records.map((r) => r.row), next.key));
    }
    case "hide-key":
      return announceHide(next.spanKeyHidden, provenanceResult(data, next.spanKeyHidden));
  }
}
