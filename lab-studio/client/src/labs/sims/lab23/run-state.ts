import {
  QA_CRITERIA,
  QA_FILE,
  QA_ROUTING,
  qaCounts,
  qaVerdict,
  type Criterion,
  type QaCounts,
  type QaRouting,
} from "./fixture-qa.js";
import { RUN_ID, STEPS, stepAt, type Choice } from "./fixture.js";
import type { RunStatus, RunnerState, StateView } from "./runner.js";

/**
 * What the runner shows about a run, derived from its state: the virtual state.json as text, the diff of the four things the
 * lab asks the learner to watch, and the QA verdict the work outside the run changes. All pure. The state.json here is
 * abridged to the fields that matter (step_results lists the gate answers only) and is not a file in the sandbox.
 */

export interface StateObject {
  run_id: string;
  status: RunStatus;
  current_step_index: number;
  current_step_id: string;
  step_results: Record<string, { output: { choice: Choice } }>;
  error: string | null;
}

/** The object the text below prints: the gates answered so far, in workflow order, each with the choice made. */
export function stateObject(state: RunnerState): StateObject {
  const results: StateObject["step_results"] = {};
  for (const step of STEPS) {
    const choice = state.choices[step.id];
    if (choice) results[step.id] = { output: { choice } };
  }
  return {
    run_id: RUN_ID,
    status: state.status,
    current_step_index: state.index,
    current_step_id: stepAt(state.index).id,
    step_results: results,
    error: state.error,
  };
}

/** A value on one line, spaced like the lab's own examples: `{ "output": { "choice": "approve" } }`. */
function inline(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  const entries = Object.entries(value).map(([key, inner]) => `${JSON.stringify(key)}: ${inline(inner)}`);
  return entries.length === 0 ? "{}" : `{ ${entries.join(", ")} }`;
}

/** The virtual state.json, or null before the run started (the file does not exist yet). */
export function stateText(state: RunnerState): string | null {
  if (!state.started) return null;
  const written = stateObject(state);
  const results = Object.entries(written.step_results).map(
    ([id, result], i, all) => `    ${JSON.stringify(id)}: ${inline(result)}${i < all.length - 1 ? "," : ""}`,
  );
  return [
    "{",
    `  "run_id": ${JSON.stringify(written.run_id)},`,
    `  "status": ${JSON.stringify(written.status)},`,
    `  "current_step_index": ${written.current_step_index},`,
    `  "current_step_id": ${JSON.stringify(written.current_step_id)},`,
    ...(results.length === 0 ? ['  "step_results": {},'] : ['  "step_results": {', ...results, "  },"]),
    `  "error": ${JSON.stringify(written.error)}`,
    "}",
  ].join("\n");
}

export type DiffField = "status" | "current_step_id" | "current_step_index" | "choice";

export interface DiffRow {
  field: DiffField;
  before: string;
  after: string;
  changed: boolean;
}

const DIFF_FIELDS: readonly DiffField[] = ["status", "current_step_id", "current_step_index", "choice"];

function cell(view: StateView | null, field: DiffField): string {
  if (view === null) return "—";
  switch (field) {
    case "status":
      return view.status;
    case "current_step_id":
      return view.stepId;
    case "current_step_index":
      return String(view.stepIndex);
    case "choice":
      return view.choice;
  }
}

/** The four watched fields before and after one action. "—" is a state.json that did not exist yet. */
export function diffRows(before: StateView | null, after: StateView | null): DiffRow[] {
  return DIFF_FIELDS.map((field) => {
    const was = cell(before, field);
    const now = cell(after, field);
    return { field, before: was, after: now, changed: was !== now };
  });
}

export interface QaView {
  file: string;
  /** Which QA run wrote what is shown: 1 when qa-review ran, then one more for each refresh. */
  run: number;
  verdict: "approve" | "reject";
  counts: QaCounts;
  criteria: readonly Criterion[];
  /** The rework routing a reject carries; an approve has none. */
  routing: QaRouting | null;
  /** The fix is in but QA has not run since, so the file on disk still describes the old work. */
  stale: boolean;
}

export function qaView(state: RunnerState): QaView | null {
  if (state.qaShown === null) return null;
  const criteria = QA_CRITERIA[state.qaShown];
  const counts = qaCounts(criteria);
  const verdict = qaVerdict(counts);
  return {
    file: QA_FILE,
    run: state.qaRuns,
    verdict,
    counts,
    criteria,
    routing: verdict === "reject" ? QA_ROUTING : null,
    stale: state.fixApplied && state.qaShown === "before",
  };
}

/** The command step that ran most recently, whose artifact the learner is looking at; null before the first one. */
export function lastCommandId(state: RunnerState): string | null {
  for (let i = state.index - 1; i >= 0; i -= 1) {
    const step = stepAt(i);
    if (step.kind === "command") return step.id;
  }
  return null;
}
