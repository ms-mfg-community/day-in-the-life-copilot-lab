import {
  APPROVALS,
  SESSIONS,
  STAGE_EVENTS_001,
  STEP_LOG_3F9A2C1E,
  WORKING_TREE_SHAS,
  type ApprovalTuple,
  type SessionTuple,
  type StageTuple,
  type StepLogTuple,
} from "./fixture-data.js";

/**
 * The Lab 25 fixtures as the four tables the KQL reads, projected to the columns the console's presets use. The rows come from
 * fixture-data.ts, which lab25-fixture-parity.test.ts holds to the real files under labs/fixtures/lab25/data. It is data, bundled at
 * build time and never fetched, and building the tables is plain computation, so a step body that holds the console can be
 * server-rendered.
 *
 * The modules in this folder import each other with a `.js` specifier. The server's tests load them directly, and its NodeNext
 * typecheck needs the extension that the client's bundler resolves without.
 */

/** The feature the provenance preset runs for, and the Spec Kit run that took it through its stages. */
export const FEATURE = "001-enrollment-cap";
export const RUN_ID = "3f9a2c1e";
/** The key of its QA stage: the stage-level work of a feature is task "-". Two rounds of QA share this one key. */
export const QA_KEY = "001-enrollment-cap/qa-review/-/3f9a2c1e";

/** What a span's name says it is. The model or tool after `chat` and `execute_tool` is not read by any preset, so it is dropped. */
export type SpanName = "invoke_agent" | "permission" | "chat" | "execute_tool";

export interface SpanRow {
  readonly TimeGenerated: string;
  readonly SpanName: SpanName;
  /** `!isempty(ParentSpanId)`. Presets test only whether the parent is empty, so the id itself is not kept. */
  readonly HasParent: boolean;
  /** The exporter's github.copilot.nano_aiu. Summed and divided by 1e9 for AIC; never shown as it is. */
  readonly NanoAiu: number;
  readonly CorrelationKey: string;
  readonly BundleVersion: string;
}

export interface StageRow {
  readonly TimeGenerated: string;
  readonly CorrelationKey: string;
  readonly Feature: string;
  readonly Stage: string;
  readonly Task: string;
  readonly RunId: string;
  readonly FromStage: string;
  readonly Transition: string;
  readonly Actor: string;
  readonly Artifact: string;
  readonly ArtifactSha: string;
  readonly Classification: string;
}

export interface StepLogRow {
  readonly TimeGenerated: string;
  readonly RunId: string;
  readonly Event: string;
  readonly StepId: string;
  readonly StepType: string;
  readonly Status: string;
}

export interface ApprovalRow {
  readonly TimeGenerated: string;
  readonly CorrelationKey: string;
  readonly Feature: string;
  readonly Gate: string;
  readonly RunId: string;
  readonly Verdict: string;
  readonly Approver: string;
  readonly ArtifactSha: string;
  readonly Source: string;
  readonly EscalatedTo: string;
}

/** The four tables, named as lib/ingest.mjs's loadDataset names them. */
export interface Dataset {
  readonly CopilotSpans: readonly SpanRow[];
  readonly SdlcStageEvents: readonly StageRow[];
  readonly SdlcStepLog: readonly StepLogRow[];
  readonly SdlcApprovals: readonly ApprovalRow[];
}

/** `<feature>/<stage>/<task>/<run>` as its four parts; a key that is not exactly four non-empty parts has none. */
export function splitCorrelationKey(key: string): { Feature: string; Stage: string; Task: string; RunId: string } {
  const parts = key.split("/");
  const [Feature, Stage, Task, RunId] = parts;
  if (parts.length !== 4 || !Feature || !Stage || !Task || !RunId) {
    return { Feature: "", Stage: "", Task: "", RunId: "" };
  }
  return { Feature, Stage, Task, RunId };
}

/** One session's spans: its root and its `permission` span have no parent; its `chat` and `execute_tool` spans have one. */
function spansOf([key, bundle, root, permission, chats, tools]: SessionTuple): SpanRow[] {
  const span = (TimeGenerated: string, SpanName: SpanName, HasParent: boolean, NanoAiu: number): SpanRow => ({
    TimeGenerated,
    SpanName,
    HasParent,
    NanoAiu,
    CorrelationKey: key,
    BundleVersion: bundle,
  });
  return [
    span(root[0], "invoke_agent", false, root[1]),
    span(permission, "permission", false, 0),
    ...chats.map(([time, nano]) => span(time, "chat", true, nano)),
    ...tools.map((time) => span(time, "execute_tool", true, 0)),
  ];
}

function stageRow([time, key, from, transition, actor, artifact, sha, classification]: StageTuple): StageRow {
  return {
    TimeGenerated: time,
    CorrelationKey: key,
    ...splitCorrelationKey(key),
    FromStage: from,
    Transition: transition,
    Actor: actor,
    Artifact: artifact,
    ArtifactSha: sha,
    Classification: classification,
  };
}

function approvalRow([time, key, gate, verdict, approver = "", sha = "", source = "", escalatedTo = ""]: ApprovalTuple): ApprovalRow {
  const { Feature, RunId } = splitCorrelationKey(key);
  return {
    TimeGenerated: time,
    CorrelationKey: key,
    Feature,
    Gate: gate,
    RunId,
    Verdict: verdict,
    Approver: approver,
    ArtifactSha: sha,
    Source: source,
    EscalatedTo: escalatedTo,
  };
}

function stepLogRow([time, event, stepId, type, status]: StepLogTuple): StepLogRow {
  return { TimeGenerated: time, RunId: RUN_ID, Event: event, StepId: stepId, StepType: type, Status: status };
}

/** The projected fixture: 464 spans, feature 001's eleven stage events, all 44 approvals of record and run 3f9a2c1e's log. */
export const DATASET: Dataset = {
  CopilotSpans: SESSIONS.flatMap(spansOf),
  SdlcStageEvents: STAGE_EVENTS_001.map(stageRow),
  SdlcStepLog: STEP_LOG_3F9A2C1E.map(stepLogRow),
  SdlcApprovals: APPROVALS.map(approvalRow),
};

/** What each artifact of feature 001 hashes to in the fixture today, by path. */
export const WORKING_TREE: Readonly<Record<string, string>> = WORKING_TREE_SHAS;
