/**
 * The four KQL files the console runs, bundled verbatim from labs/fixtures/lab25/kql/<id>.kql, and what each one is for. They are
 * data, bundled at build time and never fetched. lab25-fixture-parity.test.ts compares every text here with its file, line endings
 * aside, so a change to a .kql file is a failing test here and not a quiet disagreement between the console and the lab.
 *
 * Nothing runs these texts: queries.ts re-implements each file in TypeScript, the way labs/fixtures/lab25/lib/queries.mjs does for
 * the offline CLI. The backticks in two of the comments are escaped only because a template literal needs it.
 */

export const PRESET_IDS = ["cost-double-count", "provenance", "reject-rate", "cost-per-task"] as const;
export type PresetId = (typeof PRESET_IDS)[number];

const COST_DOUBLE_COUNT_KQL = `// id: cost-double-count
// kind: diagnostic
// tables: CopilotSpans_CL
// columns: TimeGenerated, SpanName, ParentSpanId, NanoAiu
// mirror: lib/queries.mjs costDoubleCount
//
// The trap, made visible: root-only AIC next to the naive sum of every span.
// Overcount > 1 means a dashboard that sums all spans is overstating spend by that factor.
let changeAt = datetime(2026-09-15);
CopilotSpans_CL
| summarize
    RootOnlyAiu = sumif(NanoAiu, SpanName == "invoke_agent" and isempty(ParentSpanId)) / 1e9,
    AllSpansAiu = sum(NanoAiu) / 1e9
    by Window = iff(TimeGenerated < changeAt, "baseline", "after")
| extend Overcount = round(AllSpansAiu / RootOnlyAiu, 2)
`;

const PROVENANCE_KQL = `// id: provenance
// kind: provenance
// tables: SdlcStageEvents_CL, SdlcApprovals_CL, CopilotSpans_CL
// columns: TimeGenerated, Feature, CorrelationKey, Transition, FromStage, Stage, Classification, Actor, Artifact, ArtifactSha, Gate, Verdict, Source, EscalatedTo, Approver, SpanName, ParentSpanId, NanoAiu, BundleVersion
// mirror: lib/queries.mjs provenance
//
// One feature's history from durable records only: who advanced each stage and with which
// artifact (blob SHA), who approved or rejected it and through which channel, and what the
// version-stamped agent sessions cost. Nothing is re-run. Only as complete as the workspace
// retention; the git artifacts and approvals of record remain the system of record. Verify an
// ArtifactSha with \`git cat-file -e <sha>\` (the offline CLI does this for you).
let feature = "001-enrollment-cap";
union
    (SdlcStageEvents_CL
    | where Feature == feature
    | project Time = TimeGenerated, Kind = "stage", CorrelationKey,
        Detail = strcat(Transition, " ", iff(isempty(FromStage), "(start)", FromStage), " -> ", Stage, iff(isempty(Classification), "", strcat(" [", Classification, "]"))),
        Who = Actor, Artifact, ArtifactSha, BundleVersion = ""),
    (SdlcApprovals_CL
    | where Feature == feature
    | project Time = TimeGenerated, Kind = "approval", CorrelationKey,
        Detail = strcat(Gate, " ", Verdict, " via ", Source, iff(isempty(EscalatedTo), "", strcat(" escalated to ", EscalatedTo))),
        Who = Approver, Artifact = "", ArtifactSha, BundleVersion = ""),
    (CopilotSpans_CL
    | where Feature == feature and SpanName == "invoke_agent" and isempty(ParentSpanId)
    | summarize Time = min(TimeGenerated), Sessions = count(), Aiu = round(sum(NanoAiu) / 1e9, 3), Versions = make_set(BundleVersion) by CorrelationKey
    | project Time, Kind = "sessions", CorrelationKey, Detail = strcat(Sessions, " session(s), ", Aiu, " AIC"),
        Who = "", Artifact = "", ArtifactSha = "", BundleVersion = strcat_array(Versions, ","))
| sort by Time asc, Kind asc
`;

const REJECT_RATE_KQL = `// id: reject-rate
// kind: outcome
// tables: SdlcApprovals_CL
// columns: TimeGenerated, Gate, Verdict
// mirror: lib/queries.mjs rejectRate
//
// Reject rate per gate per window, from the approvals of record (Lab 24). Telemetry cannot
// produce this: a gate decision is a human act in a PR review, comment or qa-review.md.
let changeAt = datetime(2026-09-15);
SdlcApprovals_CL
| summarize Decisions = count(), Rejects = countif(Verdict == "reject")
    by Window = iff(TimeGenerated < changeAt, "baseline", "after"), Gate
| extend RejectRate = round(todouble(Rejects) / Decisions, 3)
`;

const COST_PER_TASK_KQL = `// id: cost-per-task
// kind: cost
// tables: CopilotSpans_CL
// columns: TimeGenerated, SpanName, ParentSpanId, Feature, Task, NanoAiu
// mirror: lib/queries.mjs costPerTask
//
// AI Credits (AIC) per task, p50/p95/max per window. Sums ONLY the root \`invoke_agent\` span:
// the chat children carry the same AIC the root already totals, so summing every span double
// counts (see cost-double-count.kql). \`permission\` spans are also parentless, hence the name test.
// AIC is a usage unit, not currency. percentile() is an estimate; the offline mirror is nearest-rank.
let changeAt = datetime(2026-09-15);
CopilotSpans_CL
| where SpanName == "invoke_agent" and isempty(ParentSpanId)
| where isnotempty(Task) and Task != "-"
| summarize TaskAiu = sum(NanoAiu) / 1e9 by Window = iff(TimeGenerated < changeAt, "baseline", "after"), Feature, Task
| summarize Tasks = count(), P50Aiu = percentile(TaskAiu, 50), P95Aiu = percentile(TaskAiu, 95), MaxAiu = max(TaskAiu) by Window
`;

export interface Preset {
  readonly id: PresetId;
  /** The file in labs/fixtures/lab25/kql/. */
  readonly file: string;
  /** What the query is for, in a line, from its own header. */
  readonly blurb: string;
  /** The function in lib/queries.mjs that mirrors it, as the file's `mirror:` header names it. */
  readonly mirror: string;
  /** The offline command that prints the same rows, after `node labs/fixtures/lab25/lab25.mjs`. */
  readonly cli: string;
  readonly kql: string;
}

/** In the order the console offers them: the cost trap, then the QA rejection, then the two the next steps build on. */
export const PRESETS: readonly Preset[] = [
  {
    id: "cost-double-count",
    file: "cost-double-count.kql",
    blurb: "Root-only AIC next to the naive sum of every span.",
    mirror: "costDoubleCount",
    cli: "query cost-double-count",
    kql: COST_DOUBLE_COUNT_KQL,
  },
  {
    id: "provenance",
    file: "provenance.kql",
    blurb: "One feature's history from durable records only.",
    mirror: "provenance",
    cli: "provenance 001-enrollment-cap",
    kql: PROVENANCE_KQL,
  },
  {
    id: "reject-rate",
    file: "reject-rate.kql",
    blurb: "Reject rate per gate per window, from the approvals of record.",
    mirror: "rejectRate",
    cli: "query reject-rate",
    kql: REJECT_RATE_KQL,
  },
  {
    id: "cost-per-task",
    file: "cost-per-task.kql",
    blurb: "AIC per task: p50, p95 and max per window, root spans only.",
    mirror: "costPerTask",
    cli: "query cost-per-task",
    kql: COST_PER_TASK_KQL,
  },
];

export function presetById(id: PresetId): Preset {
  const found = PRESETS.find((preset) => preset.id === id);
  if (!found) throw new Error(`Unknown preset ${id}`);
  return found;
}
