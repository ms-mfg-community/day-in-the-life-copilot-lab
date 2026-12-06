import { splitCorrelationKey, type Dataset, type SpanName, type SpanRow } from "./fixture.js";

/**
 * Lab 25's query mirrors in TypeScript: cost-double-count, reject-rate and cost-per-task, ported from labs/fixtures/lab25/lib/queries.mjs,
 * which is itself the offline mirror of the .kql files. They read the projected tables of fixture.ts and compute every row, so
 * nothing the console shows is stored as an answer. lab25-fixture-parity.test.ts runs the real lib/queries.mjs over the real files
 * and fails when these return anything different. provenance.ts holds the fourth query.
 *
 * Like the mirror, this is not a KQL engine: `percentile` is nearest-rank, where KQL's is an estimate. AIC is the exporter's
 * nano-AIU divided by 1e9, and nano-AIU never leaves this file.
 */

/** The bundle change that splits the baseline window from the after window: the lab's default --change-at. */
export const DEFAULT_CHANGE_AT = "2026-09-15T00:00:00Z";
export const NANO_PER_AIU = 1e9;

export type Window = "baseline" | "after";
export const WINDOWS: readonly Window[] = ["baseline", "after"];

export interface QueryOptions {
  readonly changeAt?: string;
}

/** A code-unit comparison, so the order never depends on the learner's locale the way `localeCompare` can. */
export const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

export function percentile(values: readonly number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)] ?? null;
}

export function round(value: number | null, dp = 3): number | null {
  return value === null ? null : Math.round(value * 10 ** dp) / 10 ** dp;
}

export const windowOf = (time: string, changeAt: string): Window =>
  Date.parse(time) < Date.parse(changeAt) ? "baseline" : "after";

/** The root session span. `permission` spans also have no parent, so the name matters too. */
export const isRoot = (span: SpanRow): boolean => span.SpanName === "invoke_agent" && !span.HasParent;

const isTaskScoped = (task: string): boolean => task !== "" && task !== "-";
const nanoOf = (spans: readonly SpanRow[]): number => spans.reduce((total, span) => total + span.NanoAiu, 0);

function groupBy<T>(rows: readonly T[], keyOf: (row: T) => string): Map<string, T[]> {
  return rows.reduce((groups, row) => {
    const key = keyOf(row);
    return groups.set(key, [...(groups.get(key) ?? []), row]);
  }, new Map<string, T[]>());
}

export interface CostDoubleCountRow {
  readonly Window: Window;
  readonly RootOnlyAiu: number | null;
  readonly AllSpansAiu: number | null;
  readonly Overcount: number | null;
}

/** The trap, made visible: root-only AIC next to the naive sum of every span. */
export function costDoubleCount(t: Dataset, { changeAt = DEFAULT_CHANGE_AT }: QueryOptions = {}): CostDoubleCountRow[] {
  return WINDOWS.map((Window) => {
    const spans = t.CopilotSpans.filter((span) => windowOf(span.TimeGenerated, changeAt) === Window);
    const rootOnly = nanoOf(spans.filter(isRoot)) / NANO_PER_AIU;
    const allSpans = nanoOf(spans) / NANO_PER_AIU;
    return {
      Window,
      RootOnlyAiu: round(rootOnly),
      AllSpansAiu: round(allSpans),
      Overcount: round(rootOnly ? allSpans / rootOnly : null, 2),
    };
  });
}

export interface CostPerTaskRow {
  readonly Window: Window;
  readonly Tasks: number;
  readonly P50Aiu: number | null;
  readonly P95Aiu: number | null;
  readonly MaxAiu: number | null;
}

/** AIC per task, summing only the root span of each session, grouped by window, feature and task. */
function taskCosts(t: Dataset, changeAt: string): { Window: Window; TaskAiu: number }[] {
  const roots = t.CopilotSpans.filter(isRoot).flatMap((span) => {
    const { Feature, Task } = splitCorrelationKey(span.CorrelationKey);
    return isTaskScoped(Task) ? [{ Feature, Task, span }] : [];
  });
  const byTask = groupBy(roots, (r) => `${windowOf(r.span.TimeGenerated, changeAt)}|${r.Feature}|${r.Task}`);
  return [...byTask].map(([key, rows]) => ({
    Window: (key.split("|")[0] ?? "baseline") as Window,
    TaskAiu: nanoOf(rows.map((r) => r.span)) / NANO_PER_AIU,
  }));
}

export function costPerTask(t: Dataset, { changeAt = DEFAULT_CHANGE_AT }: QueryOptions = {}): CostPerTaskRow[] {
  const tasks = taskCosts(t, changeAt);
  return WINDOWS.map((Window) => {
    const values = tasks.filter((task) => task.Window === Window).map((task) => task.TaskAiu);
    return {
      Window,
      Tasks: values.length,
      P50Aiu: round(percentile(values, 50)),
      P95Aiu: round(percentile(values, 95)),
      MaxAiu: round(values.length ? Math.max(...values) : null),
    };
  });
}

export interface RejectRateRow {
  readonly Window: Window;
  readonly Gate: string;
  readonly Decisions: number;
  readonly Rejects: number;
  readonly RejectRate: number | null;
}

/** Reject rate per gate per window, from the approvals of record. */
export function rejectRate(t: Dataset, { changeAt = DEFAULT_CHANGE_AT }: QueryOptions = {}): RejectRateRow[] {
  const groups = groupBy(t.SdlcApprovals, (a) => `${windowOf(a.TimeGenerated, changeAt)}|${a.Gate}`);
  return [...groups]
    .map(([key, rows]) => {
      const [Window = "baseline", Gate = ""] = key.split("|");
      const Rejects = rows.filter((row) => row.Verdict === "reject").length;
      return { Window: Window as Window, Gate, Decisions: rows.length, Rejects, RejectRate: round(Rejects / rows.length) };
    })
    .sort((a, b) => WINDOWS.indexOf(a.Window) - WINDOWS.indexOf(b.Window) || compare(a.Gate, b.Gate));
}

/** Which spans a dashboard sums: only the root `invoke_agent` span of each session, or every span. */
export type SumMode = "root" | "all";

/** The span names in the order a breakdown lists them: the root, the model calls that repeat its AIC, then the two that carry none. */
export const SPAN_NAMES: readonly SpanName[] = ["invoke_agent", "chat", "execute_tool", "permission"];

export interface ContributionLine {
  readonly SpanName: SpanName;
  /** All of its rows are summed ("all"), none are ("none"), or only some are ("some"). */
  readonly Counted: "all" | "none" | "some";
  readonly ByWindow: readonly { readonly Window: Window; readonly Rows: number; readonly Aic: number | null }[];
}

export interface Contribution {
  readonly Mode: SumMode;
  readonly Lines: readonly ContributionLine[];
  /** What the dashboard reports: the rows it summed, out of all the rows in the window, and their AIC. */
  readonly Totals: readonly { readonly Window: Window; readonly Rows: number; readonly OfRows: number; readonly Aic: number | null }[];
}

const counts = (mode: SumMode, span: SpanRow): boolean => mode === "all" || isRoot(span);

function lineOf(spans: readonly SpanRow[], mode: SumMode, name: SpanName, changeAt: string): ContributionLine {
  const named = spans.filter((span) => span.SpanName === name);
  const counted = named.filter((span) => counts(mode, span));
  return {
    SpanName: name,
    Counted: counted.length === 0 ? "none" : counted.length === named.length ? "all" : "some",
    ByWindow: WINDOWS.map((Window) => {
      const inWindow = named.filter((span) => windowOf(span.TimeGenerated, changeAt) === Window);
      return { Window, Rows: inWindow.length, Aic: round(nanoOf(inWindow) / NANO_PER_AIU) };
    }),
  };
}

/**
 * Which rows contribute to the cost a dashboard reports, computed from the rows: switching the mode changes the rows that are
 * summed, and so the total, and nothing else. Root only keeps the `invoke_agent` rows with an empty parent; all spans keeps everything.
 */
export function contribution(t: Dataset, mode: SumMode, { changeAt = DEFAULT_CHANGE_AT }: QueryOptions = {}): Contribution {
  return {
    Mode: mode,
    Lines: SPAN_NAMES.map((name) => lineOf(t.CopilotSpans, mode, name, changeAt)),
    Totals: WINDOWS.map((Window) => {
      const inWindow = t.CopilotSpans.filter((span) => windowOf(span.TimeGenerated, changeAt) === Window);
      const summed = inWindow.filter((span) => counts(mode, span));
      return { Window, Rows: summed.length, OfRows: inWindow.length, Aic: round(nanoOf(summed) / NANO_PER_AIU) };
    }),
  };
}
