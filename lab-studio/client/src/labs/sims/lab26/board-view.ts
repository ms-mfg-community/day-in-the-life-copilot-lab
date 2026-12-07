import {
  ALL_ISSUES,
  escapeReport,
  hiddenDependency,
  labelsOf,
  rowsOf,
  tallyOf,
  type BoardFixture,
  type CheckRun,
  type EscapeReport,
  type Filter,
  type LinkedPr,
  type Row,
  type Tone,
} from "./board.js";
import {
  FIXTURE_CHOICES,
  HOSTILE_ISSUE,
  boardOf,
  sameFilter,
  type BoardAction,
  type BoardState,
} from "./board-state.js";

/**
 * Everything the Lab 26 board shows, as plain data computed from its state, and everything it says aloud. The component renders
 * this and dispatches the action each choice or row carries; it decides nothing. A choice that is already pressed carries an
 * action that changes nothing, so pressing it again neither moves the board nor announces anything.
 */

/** One toggle button: a fixture, a state or a label. */
export interface Choice {
  id: string;
  text: string;
  pressed: boolean;
  action: BoardAction;
}

export interface RowView {
  number: number;
  /** The title exactly as the fixture has it: untrusted text, rendered only ever as text. */
  title: string;
  status: string;
  tone: Tone;
  inspected: boolean;
  action: BoardAction;
}

export interface InspectorView {
  number: number;
  title: EscapeReport;
  labels: readonly EscapeReport[];
  /** What the issue waits for, each with its state on the whole board (null when the board does not hold it). */
  dependsOn: readonly { number: number; state: string | null }[];
  /** Synthetic: the fixture layers these on the real issue graph. */
  synthetic: { pullRequests: readonly LinkedPr[]; checks: readonly CheckRun[] };
}

export interface TodoItem {
  text: string;
  done: boolean;
}

export interface BoardView {
  board: BoardFixture;
  mode: string;
  source: { sourceRepo: string; capturedAt: string; schemaVersion: string };
  fixtures: Choice[];
  states: Choice[];
  labels: Choice[];
  summary: string;
  rows: RowView[];
  note: string | null;
  inspector: InspectorView | null;
  todo: TodoItem[];
}

interface StateButton {
  id: string;
  text: string;
  filter: Filter;
}

const STATES: readonly StateButton[] = [
  { id: "all", text: "All", filter: ALL_ISSUES },
  { id: "open", text: "Open", filter: { kind: "state", state: "open" } },
  { id: "closed", text: "Closed", filter: { kind: "state", state: "closed" } },
];

/**
 * A state button reads as pressed only when its own filter is the one applied: that is what aria-pressed tells a screen reader.
 * "All" stands for no filter at all, so it is pressed then and never while Open, Closed or a label is on. With a label on, the
 * board hides issues and "All" is the way back, so it must not claim to be pressed and must carry the All filter, like any
 * button that is not pressed.
 */
function stateIsPressed(button: StateButton, applied: Filter): boolean {
  return sameFilter(button.filter, applied);
}

const plural = (count: number, one: string, many: string): string => (count === 1 ? one : many);
const issues = (count: number): string => `${count} ${plural(count, "issue", "issues")}`;

function filterName(filter: Filter): string {
  switch (filter.kind) {
    case "all":
      return "All";
    case "state":
      return filter.state === "open" ? "Open" : "Closed";
    case "label":
      return `Label ${filter.label}`;
  }
}

function summaryOf(board: BoardFixture, filter: Filter, shown: number): string {
  const total = board.issues.length;
  return `${filterName(filter)}: ${shown} of ${total} ${plural(total, "issue", "issues")}`;
}

/** A pressed button carries the filter already applied, so pressing it again changes nothing. */
const choice = (id: string, text: string, pressed: boolean, filter: Filter, current: Filter): Choice => ({
  id,
  text,
  pressed,
  action: { type: "filter", filter: pressed ? current : filter },
});

function choicesOf(state: BoardState, board: BoardFixture): Pick<BoardView, "fixtures" | "states" | "labels"> {
  const { filter } = state;
  const labelled = filter.kind === "label";
  return {
    fixtures: FIXTURE_CHOICES.map((entry) => ({
      id: `fixture:${entry.id}`,
      text: entry.label,
      pressed: state.fixture === entry.id,
      action: { type: "fixture", fixture: entry.id },
    })),
    // While a label is applied it is the one filter, so none of All, Open and Closed reads as pressed.
    states: STATES.map((entry) =>
      choice(`state:${entry.id}`, entry.text, stateIsPressed(entry, filter), entry.filter, filter),
    ),
    labels: [
      choice("label:*", "Any label", !labelled, ALL_ISSUES, filter),
      ...labelsOf(board).map((text) =>
        choice(`label:${text}`, text, labelled && filter.label === text, { kind: "label", label: text }, filter),
      ),
    ],
  };
}

function inspectorOf(board: BoardFixture, rows: readonly Row[], inspected: number | null): InspectorView | null {
  const row = rows.find((candidate) => candidate.issue.number === inspected);
  if (!row) return null;
  const { issue } = row;
  return {
    number: issue.number,
    title: escapeReport(issue.title ?? ""),
    labels: (issue.labels ?? []).map(escapeReport),
    dependsOn: (issue.dependsOn ?? []).map((number) => ({
      number,
      state: board.issues.find((candidate) => candidate.number === number)?.state ?? null,
    })),
    synthetic: { pullRequests: [...(issue.linkedPRs ?? [])], checks: [...(issue.checks ?? [])] },
  };
}

/** The line under an encoded text: each special character it held and the entity it became, or that there was none. */
export function encodedLine(report: EscapeReport): string {
  return report.kinds.length === 0
    ? "No special characters, so the output is the same text."
    : `Encoded: ${report.kinds.map((kind) => `${kind.char} → ${kind.entity}`).join(" · ")}`;
}

function todoOf(state: BoardState): TodoItem[] {
  const { seen } = state;
  return [
    { text: seen.open ? "Applied Open" : "Apply Open (EPIC-001)", done: seen.open },
    { text: seen.closed ? "Applied Closed" : "Apply Closed (EPIC-001)", done: seen.closed },
    {
      text: seen.hostile ? `Inspected #${HOSTILE_ISSUE}` : `Adversarial: inspect #${HOSTILE_ISSUE}`,
      done: seen.hostile,
    },
  ];
}

function noteOf(board: BoardFixture, rows: readonly Row[]): string | null {
  const hidden = hiddenDependency(board, rows);
  return hidden
    ? `#${hidden.ready} is ready because #${hidden.hidden} is closed (hidden here, not absent) — readiness runs on all ${board.issues.length} issues first.`
    : null;
}

export function viewOf(state: BoardState): BoardView {
  const board = boardOf(state.fixture);
  const rows = rowsOf(board, state.filter);
  return {
    board,
    mode: "Simulated · Fixture",
    source: { sourceRepo: board.sourceRepo, capturedAt: board.capturedAt, schemaVersion: board.schemaVersion },
    ...choicesOf(state, board),
    summary: summaryOf(board, state.filter, rows.length),
    rows: rows.map((row) => ({
      number: row.issue.number,
      title: row.issue.title ?? "",
      status: row.status,
      tone: row.tone,
      inspected: state.inspected === row.issue.number,
      action: { type: "inspect", issue: row.issue.number },
    })),
    note: noteOf(board, rows),
    inspector: inspectorOf(board, rows, state.inspected),
    todo: todoOf(state),
  };
}

/** "4 ready, 2 blocked": the kinds of row on screen, the ones that are there. */
function tallyText(rows: readonly Row[]): string {
  const tally = tallyOf(rows);
  return (["ready", "blocked", "closed"] as const)
    .filter((tone) => tally[tone] > 0)
    .map((tone) => `${tally[tone]} ${tone}`)
    .join(", ");
}

/**
 * What the polite live region says after an action that changed the state. `next` is the state the action produced, so the
 * message is about what is on screen now.
 */
export function messageOf(next: BoardState, action: BoardAction): string {
  const board = boardOf(next.fixture);
  switch (action.type) {
    case "fixture": {
      const name = FIXTURE_CHOICES.find((entry) => entry.id === action.fixture)?.label ?? action.fixture;
      return `${name} loaded: ${issues(board.issues.length)}.`;
    }
    case "filter": {
      const rows = rowsOf(board, next.filter);
      const summary = summaryOf(board, next.filter, rows.length);
      return rows.length === 0 ? `${summary}. No issue matches.` : `${summary}. ${tallyText(rows)}.`;
    }
    case "inspect":
      return next.inspected === action.issue
        ? `Inspecting #${action.issue}. Its raw title and its escaped form are shown as text.`
        : "Inspector closed.";
  }
}
