import { QA_CRITERIA, qaCounts, qaVerdict } from "./fixture-qa.js";
import { LAST_INDEX, RUN_ID, stepAt, type Choice, type StepDef } from "./fixture.js";

/**
 * Lab 23's workflow runner as a pure state machine. A run walks the ten resolved steps one command at a time, stops at each
 * of the four gates for an explicit answer, and keeps a virtual state.json. Rejecting a gate whose policy is `retry` parks
 * the run on that gate; it never rewinds and never moves on. Fixing the work and refreshing QA happen outside the run, so
 * they change the QA artifact and not the run. Resume re-asks the same gate and never answers it. The component renders
 * what these functions decide and decides nothing itself.
 *
 * Every transition either returns the state it was given (the action does not apply right now) or a new state: nothing here
 * mutates its input. `seq` counts the accepted actions, so a view can tell that one just happened.
 */

export type RunStatus = "running" | "paused" | "completed" | "failed";

/** The part of state.json the lab asks the learner to watch. */
export interface StateView {
  readonly status: RunStatus;
  readonly stepId: string;
  readonly stepIndex: number;
  /** The latest gate answer as `choice (gate)`, or "none" before any gate was answered. */
  readonly choice: string;
}

export interface Answer {
  readonly gate: string;
  readonly choice: Choice;
}

export interface RunnerState {
  /** False until the first Run next step: before that there is no run and no state.json. */
  readonly started: boolean;
  readonly status: RunStatus;
  /** `current_step_index`: the step the run stands at, counted from 0. A gate that waits is the current step. */
  readonly index: number;
  /** The latest choice recorded for each gate that was answered: what `step_results` holds. */
  readonly choices: Readonly<Record<string, Choice>>;
  readonly lastAnswer: Answer | null;
  readonly error: string | null;
  /** How many times QA has run: 1 when qa-review runs, plus once for each refresh. */
  readonly qaRuns: number;
  readonly fixApplied: boolean;
  /** Which verdict qa-review.md holds: the one QA first wrote, or the one a refresh wrote once the fix was in. */
  readonly qaShown: "before" | "after" | null;
  readonly seq: number;
  /** state.json as it stood before the last action, for the diff. Null before the run existed. */
  readonly previous: StateView | null;
  readonly lastAction: string;
  /** What the last action did, in words. The view shows it and announces it. */
  readonly notice: string;
}

export type RunnerAction =
  | { type: "next" }
  | { type: "answer"; choice: Choice }
  | { type: "resume" }
  | { type: "fix" }
  | { type: "refresh-qa" };

export type StepStatus = "done" | "next" | "asking" | "paused" | "failed" | "pending";

export function initialState(): RunnerState {
  return {
    started: false,
    status: "running",
    index: 0,
    choices: {},
    lastAnswer: null,
    error: null,
    qaRuns: 0,
    fixApplied: false,
    qaShown: null,
    seq: 0,
    previous: null,
    lastAction: "",
    notice: "",
  };
}

export const currentStep = (state: RunnerState): StepDef => stepAt(state.index);

export function viewOf(state: RunnerState): StateView | null {
  if (!state.started) return null;
  return {
    status: state.status,
    stepId: currentStep(state).id,
    stepIndex: state.index,
    choice: state.lastAnswer ? `${state.lastAnswer.choice} (${state.lastAnswer.gate})` : "none",
  };
}

// ── what the learner can do now ────────────────────────────────────────────────

/** Run next step starts the run, then runs the command the run stands at. A waiting gate is answered, not run. */
export const canNext = (state: RunnerState): boolean =>
  !state.started || (state.status === "running" && currentStep(state).kind === "command");

export const canAnswer = (state: RunnerState): boolean =>
  state.started && state.status === "running" && currentStep(state).kind === "gate";

export const canResume = (state: RunnerState): boolean => state.started && state.status === "paused";

/** The work outside the run is offered once QA has written a verdict and the run is not over. */
export const canWork = (state: RunnerState): boolean =>
  state.qaRuns > 0 && (state.status === "running" || state.status === "paused");

export function stepState(state: RunnerState, index: number): StepStatus {
  if (!state.started) return index === 0 ? "next" : "pending";
  if (state.status === "completed" || index < state.index) return "done";
  if (index > state.index) return "pending";
  if (state.status === "paused") return "paused";
  if (state.status === "failed") return "failed";
  return stepAt(index).kind === "gate" ? "asking" : "next";
}

// ── transitions ────────────────────────────────────────────────────────────────

function commit(
  state: RunnerState,
  patch: Partial<RunnerState>,
  lastAction: string,
  notice: string,
): RunnerState {
  return { ...state, ...patch, seq: state.seq + 1, previous: viewOf(state), lastAction, notice };
}

function runNext(state: RunnerState): RunnerState {
  if (!canNext(state)) return state;
  const step = stepAt(state.index);
  const to = stepAt(state.index + 1);
  const qa: Partial<RunnerState> =
    step.id === "qa-review" ? { qaRuns: 1, qaShown: "before" } : {};
  const opening = state.started ? "" : `Started run ${RUN_ID}. `;
  const ran = `Ran ${step.id} (simulated: nothing was dispatched to an agent).`;
  const where = to.kind === "gate" ? `Stopped at gate ${to.id}.` : `Next: ${to.id}.`;
  return commit(
    state,
    { started: true, status: "running", index: state.index + 1, ...qa },
    "Run next step",
    `${opening}${ran} ${where}`,
  );
}

/** Approving moves past the gate, or completes the run at the last one. */
function approveGate(state: RunnerState, gate: string, base: Partial<RunnerState>): RunnerState {
  const label = `Approve ${gate}`;
  if (state.index === LAST_INDEX) {
    const stale =
      state.qaShown === "before"
        ? " qa-review.md still says reject: the gate records your choice and does not read the verdict."
        : "";
    return commit(state, { ...base, status: "completed" }, label, `Approved ${gate}. The run is completed.${stale}`);
  }
  return commit(
    state,
    { ...base, index: state.index + 1 },
    label,
    `Approved ${gate}: state.json records choice approve. Next: ${stepAt(state.index + 1).id}.`,
  );
}

/** Rejecting never moves the cursor: `retry` parks the run on the gate, and the default `abort` fails it there. */
function rejectGate(state: RunnerState, gate: string, onReject: string, base: Partial<RunnerState>): RunnerState {
  const label = `Reject ${gate}`;
  if (onReject === "retry") {
    return commit(
      state,
      { ...base, status: "paused" },
      label,
      `Rejected ${gate}. on_reject is retry, so the run is paused on this gate at step index ${state.index}. It did not move on and it did not go back.`,
    );
  }
  return commit(
    state,
    { ...base, status: "failed", error: `Gate ${gate} was rejected and its on_reject is ${onReject}.` },
    label,
    `Rejected ${gate}. on_reject is ${onReject}, the documented default, so the run failed here.`,
  );
}

function answerGate(state: RunnerState, choice: Choice): RunnerState {
  const step = canAnswer(state) ? currentStep(state) : null;
  if (step?.kind !== "gate") return state;
  const base: Partial<RunnerState> = {
    choices: { ...state.choices, [step.id]: choice },
    lastAnswer: { gate: step.id, choice },
  };
  return choice === "approve"
    ? approveGate(state, step.id, base)
    : rejectGate(state, step.id, step.gate.onReject, base);
}

function resumeRun(state: RunnerState): RunnerState {
  if (!canResume(state)) return state;
  const gate = currentStep(state).id;
  return commit(
    state,
    { status: "running" },
    "Resume",
    `Resumed run ${RUN_ID}. Gate ${gate} ran again and is asking you. Nothing was approved for you.`,
  );
}

function applyFix(state: RunnerState): RunnerState {
  if (!canWork(state) || state.fixApplied) return state;
  return commit(
    state,
    { fixApplied: true },
    "Apply the sample fix",
    `Applied the sample fix outside the run. state.json did not change, and qa-review.md still shows QA run ${state.qaRuns} until QA runs again.`,
  );
}

function refreshQa(state: RunnerState): RunnerState {
  if (!canWork(state)) return state;
  const shown = state.fixApplied ? "after" : "before";
  const runs = state.qaRuns + 1;
  const verdict = qaVerdict(qaCounts(QA_CRITERIA[shown]));
  const unchanged = shown === state.qaShown;
  const notice = unchanged
    ? `Refreshed QA (run ${runs}): nothing changed since the last review, so it shows the same evidence and the same verdict, ${verdict}. state.json did not change.`
    : `Refreshed QA (run ${runs}): the verdict is now ${verdict}. state.json did not change: the run is still ${state.status} at ${currentStep(state).id}, step index ${state.index}.`;
  return commit(state, { qaRuns: runs, qaShown: shown }, "Refresh QA", notice);
}

export function reduce(state: RunnerState, action: RunnerAction): RunnerState {
  switch (action.type) {
    case "next":
      return runNext(state);
    case "answer":
      return answerGate(state, action.choice);
    case "resume":
      return resumeRun(state);
    case "fix":
      return applyFix(state);
    case "refresh-qa":
      return refreshQa(state);
  }
}

/**
 * Whether keyboard focus should follow the run to its next decision after this action. Run, answer and resume change what the
 * learner must do next. The two controls for the work outside the run do not: the learner pressed one and is about to press the
 * other, so focus stays on the button they used.
 */
export function movesFocus(action: RunnerAction): boolean {
  return action.type !== "fix" && action.type !== "refresh-qa";
}
