import { ALL_ISSUES, rowsOf, type BoardFixture, type Filter } from "./board.js";
import { ADVERSARIAL_BOARD, EPIC_001_BOARD } from "./fixture.js";

/**
 * The Lab 26 board as a state machine. The learner picks a fixture, applies one filter, and opens the escaping inspector on a row;
 * the step is complete once they have applied Open, applied Closed and opened the inspector on #999, in any order. Every decision
 * is here, in pure functions, so the component only renders and dispatches. A reducer that changes nothing returns the very state
 * it was given, which is how the component knows there is nothing to announce.
 */

export type FixtureId = "epic-001" | "adversarial";

/** The two boards the learner can load, as the buttons name them. */
export const FIXTURE_CHOICES: readonly { id: FixtureId; label: string }[] = [
  { id: "epic-001", label: "EPIC-001 board" },
  { id: "adversarial", label: "Adversarial board" },
];

const BOARDS: Record<FixtureId, BoardFixture> = {
  "epic-001": EPIC_001_BOARD,
  adversarial: ADVERSARIAL_BOARD,
};

export function boardOf(id: FixtureId): BoardFixture {
  return BOARDS[id];
}

/** The one issue of the adversarial board, whose title and label are hostile on purpose. */
export const HOSTILE_ISSUE = 999;

/** What the learner has done at least once, which stays true whatever they do next. */
export interface Seen {
  open: boolean;
  closed: boolean;
  hostile: boolean;
}

export interface BoardState {
  fixture: FixtureId;
  filter: Filter;
  /** The issue whose escaping the inspector shows: always a row the current filter shows, or null. */
  inspected: number | null;
  seen: Seen;
}

export type BoardAction =
  | { type: "fixture"; fixture: FixtureId }
  | { type: "filter"; filter: Filter }
  | { type: "inspect"; issue: number };

export const initialBoard: BoardState = {
  fixture: "epic-001",
  filter: ALL_ISSUES,
  inspected: null,
  seen: { open: false, closed: false, hostile: false },
};

export function sameFilter(a: Filter, b: Filter): boolean {
  if (a.kind === "state" && b.kind === "state") return a.state === b.state;
  if (a.kind === "label" && b.kind === "label") return a.label === b.label;
  return a.kind === b.kind;
}

const isRowOf = (state: BoardState, filter: Filter, issue: number): boolean =>
  rowsOf(boardOf(state.fixture), filter).some((row) => row.issue.number === issue);

function applyFilterTo(state: BoardState, filter: Filter): BoardState {
  if (sameFilter(state.filter, filter)) return state;
  return {
    ...state,
    filter,
    // A row the new filter hides has no inspector to show it in.
    inspected: state.inspected !== null && isRowOf(state, filter, state.inspected) ? state.inspected : null,
    seen: {
      ...state.seen,
      open: state.seen.open || (filter.kind === "state" && filter.state === "open"),
      closed: state.seen.closed || (filter.kind === "state" && filter.state === "closed"),
    },
  };
}

function inspectIssue(state: BoardState, issue: number): BoardState {
  if (!isRowOf(state, state.filter, issue)) return state;
  if (state.inspected === issue) return { ...state, inspected: null };
  return {
    ...state,
    inspected: issue,
    seen: { ...state.seen, hostile: state.seen.hostile || (state.fixture === "adversarial" && issue === HOSTILE_ISSUE) },
  };
}

export function boardReducer(state: BoardState, action: BoardAction): BoardState {
  switch (action.type) {
    case "fixture":
      // A new board starts from every issue and an empty inspector; what the learner has seen is theirs to keep.
      return action.fixture === state.fixture
        ? state
        : { ...state, fixture: action.fixture, filter: ALL_ISSUES, inspected: null };
    case "filter":
      return applyFilterTo(state, action.filter);
    case "inspect":
      return inspectIssue(state, action.issue);
  }
}

/** Open and Closed applied, and the inspector opened on #999. */
export function isComplete(state: BoardState): boolean {
  return state.seen.open && state.seen.closed && state.seen.hostile;
}
