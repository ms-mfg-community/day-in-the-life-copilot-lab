import { CASEY_APPROVED_REVIEW_ID, DANA_MARKER_ID } from "./fixture-approvals";

/**
 * The approvals timeline's decisions, as a pure state machine: which of the two forged attempts the learner has tried, and whether they
 * have counted the complete seed. Trying a marker only asks the counter about that one item, so it never adds a record; counting runs the
 * whole snapshot. ./approvals-view turns this into rows and words, and the component only draws that.
 */

/** The two items the learner can try: Dana's comment, whose marker names Casey, and Casey's review whose state is APPROVED. */
export const TRIES: readonly number[] = [DANA_MARKER_ID, CASEY_APPROVED_REVIEW_ID];

export interface ApprovalsState {
  /** The attempts the learner has tried, in the order they tried them. */
  tried: readonly number[];
  /** The learner has counted the complete seed. */
  counted: boolean;
}

export const initialApprovals: ApprovalsState = { tried: [], counted: false };

export type ApprovalsAction = { type: "try"; id: number } | { type: "count" };

export function approvalsReducer(state: ApprovalsState, action: ApprovalsAction): ApprovalsState {
  switch (action.type) {
    case "try":
      if (!TRIES.includes(action.id) || state.tried.includes(action.id)) return state;
      return { ...state, tried: [...state.tried, action.id] };
    case "count":
      return state.counted ? state : { ...state, counted: true };
  }
}
