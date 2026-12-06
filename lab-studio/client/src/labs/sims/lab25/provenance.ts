import { WORKING_TREE, splitCorrelationKey, type Dataset, type SpanRow } from "./fixture.js";
import { NANO_PER_AIU, compare, isRoot, round } from "./queries.js";

/**
 * The provenance query and what the console reads off its rows. `provenance` is the union the .kql file writes: one feature's stage
 * records, the approvals of record, and the version-stamped sessions grouped by CorrelationKey. It is a union, not a four-way join,
 * and the only thing that ties a sessions row to a stage record or an approval is a CorrelationKey that all three carry. Nothing is
 * re-run. lab25-fixture-parity.test.ts runs lib/queries.mjs `provenance` and lib/report.mjs `verifiedProvenance` over the real files
 * and fails when these return different rows.
 */

export type ProvenanceKind = "stage" | "approval" | "sessions";

export interface ProvenanceRow {
  readonly Time: string;
  readonly Kind: ProvenanceKind;
  readonly CorrelationKey: string;
  readonly Detail: string;
  readonly Who: string;
  readonly Artifact: string;
  readonly ArtifactSha: string;
  readonly BundleVersion: string;
  /** False for a sessions row whose spans carry no span key: it is still there, and nothing joins it to a stage or an approval. */
  readonly Joined: boolean;
}

export interface ProvenanceOptions {
  /**
   * Whether the spans carry `contoso.correlation_key`. Turning it off is a what-if on the same sessions: they are still listed,
   * but with no key, so they are unjoined session telemetry. The stage records and approvals do not change.
   */
  readonly spanKey?: boolean;
}

function stageRows(t: Dataset, feature: string): ProvenanceRow[] {
  return t.SdlcStageEvents.filter((e) => e.Feature === feature).map((e) => ({
    Time: e.TimeGenerated,
    Kind: "stage",
    CorrelationKey: e.CorrelationKey,
    Detail: `${e.Transition} ${e.FromStage || "(start)"} -> ${e.Stage}${e.Classification ? ` [${e.Classification}]` : ""}`,
    Who: e.Actor,
    Artifact: e.Artifact,
    ArtifactSha: e.ArtifactSha,
    BundleVersion: "",
    Joined: true,
  }));
}

function approvalRows(t: Dataset, feature: string): ProvenanceRow[] {
  return t.SdlcApprovals.filter((a) => a.Feature === feature).map((a) => ({
    Time: a.TimeGenerated,
    Kind: "approval",
    CorrelationKey: a.CorrelationKey,
    Detail: `${a.Gate} ${a.Verdict} via ${a.Source}${a.EscalatedTo ? ` escalated to ${a.EscalatedTo}` : ""}`,
    Who: a.Approver,
    Artifact: "",
    ArtifactSha: a.ArtifactSha,
    BundleVersion: "",
    Joined: true,
  }));
}

/** The root sessions of the feature, one row per CorrelationKey: when the first began, how many there were and what they cost. */
function sessionRows(t: Dataset, feature: string, spanKey: boolean): ProvenanceRow[] {
  const byKey = new Map<string, SpanRow[]>();
  for (const span of t.CopilotSpans) {
    if (!isRoot(span) || splitCorrelationKey(span.CorrelationKey).Feature !== feature) continue;
    byKey.set(span.CorrelationKey, [...(byKey.get(span.CorrelationKey) ?? []), span]);
  }
  return [...byKey].map(([key, roots]): ProvenanceRow => {
    const aic = round(roots.reduce((total, root) => total + root.NanoAiu, 0) / NANO_PER_AIU);
    return {
      Time: roots.map((root) => root.TimeGenerated).sort()[0] ?? "",
      Kind: "sessions",
      CorrelationKey: spanKey ? key : "",
      Detail: `${roots.length} session(s), ${aic} AIC`,
      Who: "",
      Artifact: "",
      ArtifactSha: "",
      BundleVersion: [...new Set(roots.map((root) => root.BundleVersion))].join(","),
      Joined: spanKey,
    };
  });
}

/** `Time asc, Kind asc`, as the .kql sorts, compared by code unit so the order does not depend on the learner's locale. */
const byTimeThenKind = (a: Pick<ProvenanceRow, "Time" | "Kind">, b: Pick<ProvenanceRow, "Time" | "Kind">): number =>
  compare(a.Time, b.Time) || compare(a.Kind, b.Kind);

export function provenance(t: Dataset, feature: string, { spanKey = true }: ProvenanceOptions = {}): ProvenanceRow[] {
  return [...stageRows(t, feature), ...approvalRows(t, feature), ...sessionRows(t, feature, spanKey)].sort(byTimeThenKind);
}

export type Verification =
  | ""
  | "matches working tree"
  | "earlier revision"
  | "not in working tree"
  | "decision on a recorded stage artifact"
  | "NO matching stage artifact";

export interface VerifiedRow extends ProvenanceRow {
  readonly Verified: Verification;
}

/** Whether the artifact a stage record names still hashes to the SHA the record carries: the offline CLI checks the working tree. */
function artifactStatus(artifact: string, sha: string): Verification {
  if (!artifact || !sha) return "";
  const current = WORKING_TREE[artifact];
  if (current === undefined) return "not in working tree";
  return current === sha ? "matches working tree" : "earlier revision";
}

/** `provenance`, plus the check `lab25.mjs provenance` prints: each SHA against the working tree, each decision against the stage records. */
export function verifiedProvenance(t: Dataset, feature: string, options: ProvenanceOptions = {}): VerifiedRow[] {
  const stageShas = new Set(t.SdlcStageEvents.filter((e) => e.Feature === feature && e.ArtifactSha).map((e) => e.ArtifactSha));
  return provenance(t, feature, options).map((row) => {
    if (row.Kind === "stage") return { ...row, Verified: artifactStatus(row.Artifact, row.ArtifactSha) };
    if (row.Kind === "approval" && row.ArtifactSha) {
      return { ...row, Verified: stageShas.has(row.ArtifactSha) ? "decision on a recorded stage artifact" : "NO matching stage artifact" };
    }
    return { ...row, Verified: "" };
  });
}

/** `stage` or `stage/task`: all that tells one key from the next inside one feature's one run. */
export function shortKey(key: string): string {
  const { Stage, Task } = splitCorrelationKey(key);
  if (!Stage) return "";
  return Task === "-" ? Stage : `${Stage}/${Task}`;
}

/** `09-02 06:27`: the month, day and minute of an ISO time, read off the text, so no time zone can move it. All times are UTC. */
export const whenOf = (time: string): string => `${dayOf(time)} ${clockOf(time)}`;

/** `09-02`: the month and day of an ISO time. */
export const dayOf = (time: string): string => time.slice(5, 10);

/** `06:27`: the hour and minute of an ISO time. */
export const clockOf = (time: string): string => time.slice(11, 16);

/** Every key the rows carry, in the order each first appears. */
export function keysOf(rows: readonly ProvenanceRow[]): string[] {
  return [...new Set(rows.map((row) => row.CorrelationKey).filter((key) => key !== ""))];
}

export interface KeyCounts {
  readonly stage: number;
  readonly approval: number;
  readonly sessions: number;
}

/** How many records of each kind share the key: the ones that highlight when it is selected. */
export function countsForKey(rows: readonly ProvenanceRow[], key: string): KeyCounts {
  const own = rows.filter((row) => row.CorrelationKey === key);
  const of = (kind: ProvenanceKind): number => own.filter((row) => row.Kind === kind).length;
  return { stage: of("stage"), approval: of("approval"), sessions: of("sessions") };
}

/** What the SHA on a row says about the revision of its artifact: the stage record that carries it, checked against the working tree. */
export function revisionOf(rows: readonly VerifiedRow[], row: VerifiedRow): "" | "earlier revision" | "latest revision" {
  if (!row.ArtifactSha) return "";
  const stage = rows.find((candidate) => candidate.Kind === "stage" && candidate.ArtifactSha === row.ArtifactSha);
  if (stage?.Verified === "earlier revision") return "earlier revision";
  return stage?.Verified === "matches working tree" ? "latest revision" : "";
}

export interface StepAttempt {
  readonly RunId: string;
  readonly StepId: string;
  readonly Started: string;
  readonly Completed: string;
  readonly Status: string;
  readonly Minutes: number;
}

/**
 * Each `step_started` paired with the `step_completed` that follows it for the same run and step. A gate that is rejected, or only
 * paused, logs `step_completed status=paused` and a fresh `step_started` when the run resumes, so every attempt is its own pair.
 */
export function stepAttempts(t: Dataset): StepAttempt[] {
  const log = t.SdlcStepLog.filter((e) => e.Event === "step_started" || e.Event === "step_completed").sort(
    (a, b) => compare(a.RunId, b.RunId) || compare(a.StepId, b.StepId) || compare(a.TimeGenerated, b.TimeGenerated),
  );
  return log.flatMap((e, i) => {
    const prev = log[i - 1];
    const paired = e.Event === "step_completed" && prev?.Event === "step_started" && prev.RunId === e.RunId && prev.StepId === e.StepId;
    if (!paired || !prev) return [];
    const Minutes = (Date.parse(e.TimeGenerated) - Date.parse(prev.TimeGenerated)) / 60000;
    return [{ RunId: e.RunId, StepId: e.StepId, Started: prev.TimeGenerated, Completed: e.TimeGenerated, Status: e.Status, Minutes }];
  });
}

/** The gates that decided the records of a key, and what the run log says each of those gate steps did. */
export interface GateLog {
  readonly gate: string;
  readonly runId: string;
  readonly attempts: readonly StepAttempt[];
  /** Whether any attempt ended `paused`: the status Spec Kit logs for a reject and also for a plain pause. */
  readonly paused: boolean;
}

export function gateLogsFor(t: Dataset, key: string): GateLog[] {
  const gates = new Set(t.SdlcApprovals.filter((a) => a.CorrelationKey === key).map((a) => a.Gate));
  const attempts = stepAttempts(t);
  return [...gates].flatMap((gate) => {
    const forGate = attempts.filter((attempt) => attempt.StepId === gate);
    const [first] = forGate;
    return first ? [{ gate, runId: first.RunId, attempts: forGate, paused: forGate.some((attempt) => attempt.Status === "paused") }] : [];
  });
}
