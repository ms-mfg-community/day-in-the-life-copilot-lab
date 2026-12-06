import { DRILL_EDITS, type DrillEdit, type DrillEditId } from "./fixture-drill.js";
import { FIXTURE_OVERLAY, OVERLAY_FILE_NAME, type Overlay } from "./fixture-overlay.js";
import { checkStage, type Stage, type StageResult } from "./overlay.js";

/**
 * Lab 23's "Try a broken overlay" tab as a pure state machine (spec B2). The learner changes one line of the overlay, then
 * presses Add, Resolve and Run in that order. Each stage checks only its own part (overlay.ts), so a dot in the id is caught at
 * Add, an anchor on a step the overlay inserted is caught at Resolve, and `on_reject: rework` passes both and is caught at Run.
 * Changing the edit clears every result, because each result belongs to the overlay as it was when the stage ran.
 *
 * The drill is isolated from the runner: it shares the fixture's overlay and nothing else. It never reads or writes the
 * runner's run state, and even an accepted Run starts no run. A component renders what these functions decide.
 *
 * Every transition either returns the state it was given (the action does not apply right now) or a new state: nothing here
 * mutates its input. `seq` counts the accepted actions, so a view can tell that one just happened.
 */

export const STAGES: readonly Stage[] = ["add", "resolve", "run"];

/** The command each stage stands for, as the lab types it (the overlay's path and the workflow id are left off Add and Run). */
export const STAGE_COMMANDS: Readonly<Record<Stage, string>> = {
  add: "specify workflow overlay add",
  resolve: "specify workflow resolve speckit",
  run: "specify workflow run speckit",
};

export const STAGE_LABELS: Readonly<Record<Stage, string>> = { add: "Add", resolve: "Resolve", run: "Run" };

type Results = Readonly<Record<Stage, StageResult | null>>;

export interface DrillState {
  /** The one edit applied to the overlay, or null for the fixture as the lab ships it. */
  readonly edit: DrillEditId | null;
  readonly results: Results;
  readonly seq: number;
  readonly lastAction: string;
  /** What the last action did, in words. The view announces it. */
  readonly notice: string;
}

export type DrillAction =
  | { type: "edit"; edit: DrillEditId }
  | { type: "restore" }
  | { type: "stage"; stage: Stage };

const NO_RESULTS: Results = { add: null, resolve: null, run: null };

export function initialState(): DrillState {
  return { edit: null, results: NO_RESULTS, seq: 0, lastAction: "", notice: "" };
}

// ── the overlay under test ─────────────────────────────────────────────────────

export const drillEditOf = (id: DrillEditId): DrillEdit => {
  const found = DRILL_EDITS.find((candidate) => candidate.id === id);
  if (!found) throw new RangeError(`the drill has no edit ${id}`);
  return found;
};

/** The overlay with one edit applied. The fixture itself is never changed. */
export function applyDrillEdit(overlay: Overlay, id: DrillEditId | null): Overlay {
  if (id === null) return overlay;
  const { patch } = drillEditOf(id);
  if (patch.target === "id") return { ...overlay, id: patch.value };
  const { index, operation, anchor, onReject } = patch;
  return {
    ...overlay,
    edits: overlay.edits.map((existing, at) =>
      at === index
        ? {
            ...existing,
            ...(operation === undefined ? {} : { operation }),
            ...(anchor === undefined ? {} : { anchor }),
            ...(onReject === undefined ? {} : { onReject }),
          }
        : existing,
    ),
  };
}

export const overlayOf = (state: DrillState): Overlay => applyDrillEdit(FIXTURE_OVERLAY, state.edit);

// ── what the learner can do now ────────────────────────────────────────────────

/** Add is always open; each later stage opens when the one before it passed, because it works on the overlay that stage accepted. */
export function stageEnabled(state: DrillState, stage: Stage): boolean {
  switch (stage) {
    case "add":
      return true;
    case "resolve":
      return state.results.add?.ok === true;
    case "run":
      return state.results.resolve?.ok === true;
  }
}

export interface StageStatus {
  readonly kind: "ok" | "fail" | "todo" | "waiting" | "blocked";
  /** The words for the stage's row: a verdict, or why there is none. */
  readonly text: string;
}

const BEFORE: Readonly<Record<Stage, Stage | null>> = { add: null, resolve: "add", run: "resolve" };

export function stageStatus(state: DrillState, stage: Stage): StageStatus {
  const result = state.results[stage];
  if (result !== null) return { kind: result.ok ? "ok" : "fail", text: `${result.ok ? "✓" : "✕"} ${result.headline}` };
  const before = BEFORE[stage];
  if (before === null || stageEnabled(state, stage)) return { kind: "todo", text: "not run yet" };
  const previous = state.results[before];
  return previous !== null && !previous.ok
    ? { kind: "blocked", text: `blocked: ${STAGE_LABELS[before]} refused it` }
    : { kind: "waiting", text: `waits for ${STAGE_LABELS[before]}` };
}

// ── transitions ────────────────────────────────────────────────────────────────

const CLEARED = "The stage results are cleared: run Add, Resolve and Run again.";

function commit(
  state: DrillState,
  patch: Partial<DrillState>,
  lastAction: string,
  notice: string,
): DrillState {
  return { ...state, ...patch, seq: state.seq + 1, lastAction, notice };
}

function applyEdit(state: DrillState, id: DrillEditId): DrillState {
  if (state.edit === id) return state;
  const changed = drillEditOf(id);
  return commit(
    state,
    { edit: id, results: NO_RESULTS },
    `Edit ${changed.label}`,
    `Changed line ${changed.line} of ${OVERLAY_FILE_NAME} to ${changed.after.trim().replace(/^- /, "")}. ${CLEARED}`,
  );
}

function restoreEdit(state: DrillState): DrillState {
  if (state.edit === null) return state;
  const changed = drillEditOf(state.edit);
  return commit(
    state,
    { edit: null, results: NO_RESULTS },
    "Restore the original line",
    `Restored line ${changed.line} of ${OVERLAY_FILE_NAME} to ${changed.before.trim().replace(/^- /, "")}. ${CLEARED}`,
  );
}

function pressStage(state: DrillState, stage: Stage): DrillState {
  if (!stageEnabled(state, stage)) return state;
  const result = checkStage(stage, overlayOf(state));
  const printed = result.ok ? result.output.slice(0, 1) : result.output.slice(0, 2);
  return commit(
    state,
    { results: { ...state.results, [stage]: result } },
    STAGE_LABELS[stage],
    `${STAGE_LABELS[stage]} ${result.headline}. ${printed.join(" ")}`,
  );
}

export function reduce(state: DrillState, action: DrillAction): DrillState {
  switch (action.type) {
    case "edit":
      return applyEdit(state, action.edit);
    case "restore":
      return restoreEdit(state);
    case "stage":
      return pressStage(state, action.stage);
  }
}
