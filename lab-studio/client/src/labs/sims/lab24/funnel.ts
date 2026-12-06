import { STAGE_EVENTS } from "./fixture-events";
import { CODEOWNERS_TEXT, ROLES } from "./fixture-roles";
import { NO_EDITS, applyEdits, computedProposal, hasEdits, type Edits } from "./proposal";
import { check, latestEvent, route, type AgentOutput, type Route, type StageEvent } from "./route";

/**
 * The funnel simulation's decisions, as a pure state machine: which stage event the learner picked, whether they kept it on
 * their laptop or pushed it, what they changed in the agent's proposal, what the guard said, and whether they have now seen it
 * reject a tampered route and let the restored one through. The component only draws this; ./funnel-view turns it into words.
 */

export type Sent = "none" | "local" | "pushed";

/** What the guard said about the proposal as it stands. A changed proposal has not been checked yet. */
export type Verdict = "unchecked" | "rejected" | "passed";

export interface FunnelState {
  /** The stage event the learner will save or push. */
  stage: string;
  /** Whether the push also carries the event before it, so two stage events land together. */
  replay: boolean;
  sent: Sent;
  edits: Edits;
  verdict: Verdict;
  /** The guard has rejected a proposal in this push. */
  rejected: boolean;
  /** The learner has seen a rejection, then a staged preview: the step's core is done. Kept until Reset. */
  finished: boolean;
}

export type FunnelAction =
  | { type: "choose"; stage: string }
  | { type: "replay"; on: boolean }
  | { type: "save" }
  | { type: "push" }
  | { type: "alter"; field: keyof Edits }
  | { type: "guard" }
  | { type: "restore" };

/** The stages, in the order the feature went through them: one stage event each. */
export const STAGES: readonly string[] = STAGE_EVENTS.map((event) => event.stage);

export const initialFunnel: FunnelState = {
  stage: "epic",
  replay: false,
  sent: "none",
  edits: NO_EDITS,
  verdict: "unchecked",
  rejected: false,
  finished: false,
};

const indexOfStage = (stage: string): number =>
  STAGE_EVENTS.findIndex((event) => event.stage === stage);

/** The event before this stage's, if any: what a two-event push carries along with it. */
export function previousOf(stage: string): StageEvent | undefined {
  const at = indexOfStage(stage);
  return at > 0 ? STAGE_EVENTS[at - 1] : undefined;
}

/** The lines the events file holds once this stage's event is in it: every event up to and including it. */
export function eventsUpTo(stage: string): readonly StageEvent[] {
  return STAGE_EVENTS.slice(0, indexOfStage(stage) + 1);
}

/** What the push carries: the chosen event, with the one before it when the learner asked for two. */
export function pushedEvents(state: FunnelState): readonly StageEvent[] {
  const chosen = STAGE_EVENTS[indexOfStage(state.stage)];
  const before = state.replay ? previousOf(state.stage) : undefined;
  return [...(before ? [before] : []), ...(chosen ? [chosen] : [])];
}

/** The route the workflow computes once the signal is pushed: from the newest event in the file, by route.mjs. */
export function routeOf(state: FunnelState): Route | undefined {
  return state.sent === "pushed"
    ? route(latestEvent(eventsUpTo(state.stage)), ROLES, CODEOWNERS_TEXT)
    : undefined;
}

/** What the agent proposes after the learner's changes: the computed proposal, tampered where they chose to. */
export function proposalOf(state: FunnelState): AgentOutput | undefined {
  const computed = routeOf(state);
  return computed ? applyEdits(computedProposal(computed), computed, state.edits) : undefined;
}

/** What `route.mjs --check` would print for the proposal as it stands. */
export function guardErrors(state: FunnelState): string[] {
  const computed = routeOf(state);
  const proposal = proposalOf(state);
  return computed && proposal ? check(computed, proposal) : [];
}

/** A new run: nothing sent, nothing changed. The stage and what the learner already finished carry over. */
function restart(state: FunnelState, patch: Partial<FunnelState>): FunnelState {
  return {
    ...state,
    sent: "none",
    edits: NO_EDITS,
    verdict: "unchecked",
    rejected: false,
    ...patch,
  };
}

/** Run the guard on the proposal as it stands. Passing after a rejection in this push is what finishes the step. */
function guarded(state: FunnelState): FunnelState {
  const verdict: Verdict = guardErrors(state).length === 0 ? "passed" : "rejected";
  return {
    ...state,
    verdict,
    rejected: state.rejected || verdict === "rejected",
    finished: state.finished || (verdict === "passed" && state.rejected),
  };
}

/** Put the computed proposal back. A proposal the guard had rejected goes straight back through it. */
function restored(state: FunnelState): FunnelState {
  const cleared: FunnelState = { ...state, edits: NO_EDITS, verdict: "unchecked" };
  return state.verdict === "rejected" ? guarded(cleared) : cleared;
}

export function funnelReducer(state: FunnelState, action: FunnelAction): FunnelState {
  switch (action.type) {
    case "choose":
      if (action.stage === state.stage || indexOfStage(action.stage) < 0) return state;
      return restart(state, {
        stage: action.stage,
        replay: state.replay && previousOf(action.stage) !== undefined,
      });
    case "replay":
      if (action.on === state.replay) return state;
      if (action.on && previousOf(state.stage) === undefined) return state;
      return restart(state, { replay: action.on });
    case "save":
      return restart(state, { sent: "local" });
    case "push":
      return restart(state, { sent: "pushed" });
    case "alter":
      if (state.sent !== "pushed") return state;
      return {
        ...state,
        edits: { ...state.edits, [action.field]: !state.edits[action.field] },
        verdict: "unchecked",
      };
    case "guard":
      return state.sent === "pushed" ? guarded(state) : state;
    case "restore":
      return state.sent === "pushed" && hasEdits(state.edits) ? restored(state) : state;
  }
}
