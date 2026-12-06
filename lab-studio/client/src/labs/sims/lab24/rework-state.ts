import type { Classification } from "./rework-logic";

/**
 * The rework simulation's decisions, as a pure state machine: which way the learner went about the rejected T014, what they did after
 * adding T016, and, in the drawer of alternatives, which classification QA chose and which second rejections have been posted.
 * ./rework-view turns this into words and the component only draws that.
 */

/** Project T014 again, or add T016 and validate it. */
export type Choice = "none" | "again" | "new";

/** After T016: resume the gate on its own, or start QA fresh. */
export type Next = "none" | "resume" | "qa";

export interface ReworkState {
  choice: Choice;
  next: Next;
  /** The classification the alternatives show the hand-off for. It never changes what T016 shows. */
  classification: Classification;
  /** The seeded reject, posted again word for word. */
  duplicate: boolean;
  /** A reject of the reworked code: fresh QA rewrote qa-review.md, so its marker names a new blob SHA. */
  distinct: boolean;
}

export const initialRework: ReworkState = {
  choice: "none",
  next: "none",
  classification: "implementation",
  duplicate: false,
  distinct: false,
};

export type ReworkAction =
  | { type: "choose"; choice: "again" | "new" }
  | { type: "next"; next: "resume" | "qa" }
  | { type: "classify"; classification: Classification }
  | { type: "post"; kind: "duplicate" | "distinct" };

export function reworkReducer(state: ReworkState, action: ReworkAction): ReworkState {
  switch (action.type) {
    case "choose":
      return action.choice === state.choice ? state : { ...state, choice: action.choice, next: "none" };
    case "next":
      // Resume and fresh QA only exist once T016 does.
      return state.choice !== "new" || action.next === state.next ? state : { ...state, next: action.next };
    case "classify":
      return action.classification === state.classification ? state : { ...state, classification: action.classification };
    case "post":
      return { ...state, [action.kind]: !state[action.kind] };
  }
}
