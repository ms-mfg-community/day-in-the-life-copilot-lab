/**
 * The Lab 26 board's decisions, as pure functions the component only renders.
 *
 * Three of them are the real workbench's own helpers, ported to the browser one for one: computeReadiness and filterByLabel from
 * .github/extensions/enterprise-sdlc-workbench/lib/board.mjs, and escapeHtml from lib/render.mjs. They are the bundled example the
 * lab teaches from, not code in the learner's workspace (that is filter.mjs, the bench's card). The rest are the small helpers the
 * simulation adds around them: filterByState is the lab's own exercise, and the others turn a board and a filter into rows.
 * lab26-fixture-parity.test.ts holds every one of them to the real files, so this port cannot drift quietly.
 *
 * Nothing here touches the window, the document or the network, so a step body that holds the board can be server-rendered.
 */

export interface LinkedPr {
  number: number;
  state: string;
  title: string;
}

export interface CheckRun {
  name: string;
  conclusion: string;
}

export interface BoardIssue {
  number: number;
  title?: string;
  state: string;
  labels?: readonly string[];
  dependsOn?: readonly number[];
  /** Synthetic: the fixture layers these on the real issue graph for teaching. */
  linkedPRs?: readonly LinkedPr[];
  /** Synthetic, like linkedPRs. */
  checks?: readonly CheckRun[];
}

export interface BoardEpic {
  number: number;
  title: string;
  state: string;
  labels: readonly string[];
  url: string;
}

export interface WorkflowRun {
  workflow: string;
  status: string;
  conclusion: string;
  createdAt: string;
}

/** A frozen board: what epic-001-board.json and adversarial-board.json both are. */
export interface BoardFixture {
  schemaVersion: string;
  sourceRepo: string;
  capturedAt: string;
  note: string;
  epic?: BoardEpic;
  issues: readonly BoardIssue[];
  /** Synthetic. */
  recentRuns?: readonly WorkflowRun[];
}

export interface Readiness {
  number: number;
  ready: boolean;
  blockedBy: readonly number[];
}

/** What computeReadiness reads: a board's issues, each with a number, a state and what it depends on. */
export interface ReadinessInput {
  issues?: readonly Pick<BoardIssue, "number" | "state" | "dependsOn">[];
}

/** The five characters render.mjs's escapeHtml encodes, in the order it applies them. */
export const ESCAPES: readonly { char: string; entity: string }[] = [
  { char: "&", entity: "&amp;" },
  { char: "<", entity: "&lt;" },
  { char: ">", entity: "&gt;" },
  { char: '"', entity: "&quot;" },
  { char: "'", entity: "&#39;" },
];

/** lib/render.mjs escapeHtml. Every piece of untrusted display text passes through it before it reaches the canvas's HTML. */
export function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * lib/board.mjs computeReadiness. An issue is ready when it is open and every issue it depends on is closed; a dependency the
 * board does not hold blocks, because "not on the board" is not "closed". It reads the whole board, which is why the simulation
 * calls it before any filter.
 */
export function computeReadiness(board: ReadinessInput): Readiness[] {
  const issues = board.issues ?? [];
  const byNumber = new Map(issues.map((issue) => [issue.number, issue]));
  return issues.map((issue) => {
    const blockers = (issue.dependsOn ?? []).filter((dependency) => {
      const found = byNumber.get(dependency);
      return !found || found.state !== "closed";
    });
    return {
      number: issue.number,
      ready: issue.state === "open" && blockers.length === 0,
      blockedBy: blockers,
    };
  });
}

/** lib/board.mjs filterByLabel: the issues carrying `label`, compared without regard to case. No label means no filter. */
export function filterByLabel(
  board: { issues?: readonly BoardIssue[] },
  label: string | null | undefined,
): readonly BoardIssue[] {
  if (!label) return board.issues ?? [];
  const needle = label.toLowerCase();
  return (board.issues ?? []).filter((issue) =>
    (issue.labels ?? []).some((candidate) => candidate.toLowerCase() === needle),
  );
}

export type StateName = "open" | "closed";

/**
 * The lab's own exercise, as the bundled example: filterByState as the card's filter.mjs writes it. The state is read without
 * regard to case or surrounding space, and anything but "open" or "closed" is refused.
 */
export function filterByState(issues: readonly BoardIssue[], state: StateName): readonly BoardIssue[] {
  const normalized = String(state ?? "").trim().toLowerCase();
  if (normalized !== "open" && normalized !== "closed") {
    throw new Error('state must be "open" or "closed"');
  }
  return issues.filter((issue) => String(issue?.state ?? "").toLowerCase() === normalized);
}

/** What the learner has applied: nothing, a state, or a label. The board shows one filter at a time, the one chosen last. */
export type Filter =
  | { readonly kind: "all" }
  | { readonly kind: "state"; readonly state: StateName }
  | { readonly kind: "label"; readonly label: string };

/** No filter: every issue on the board. */
export const ALL_ISSUES: Filter = { kind: "all" };

export function applyFilter(board: BoardFixture, filter: Filter): readonly BoardIssue[] {
  switch (filter.kind) {
    case "all":
      return board.issues;
    case "state":
      return filterByState(board.issues, filter.state);
    case "label":
      return filterByLabel(board, filter.label);
  }
}

export type Tone = "ready" | "blocked" | "closed";

export interface Row {
  issue: BoardIssue;
  tone: Tone;
  /** The status text the real renderer prints: "closed", "ready" or "blocked by 53, 54". */
  status: string;
  blockedBy: readonly number[];
}

/** render.mjs renderBoard's status class for an issue. */
export function toneOf(issue: BoardIssue, readiness: Readiness | undefined): Tone {
  if (issue.state === "closed") return "closed";
  return readiness?.ready ? "ready" : "blocked";
}

/** render.mjs renderBoard's status text for an issue. */
export function statusLabel(issue: BoardIssue, readiness: Readiness | undefined): string {
  if (issue.state === "closed") return "closed";
  if (readiness?.ready) return "ready";
  return `blocked by ${readiness?.blockedBy.join(", ") || "?"}`;
}

/**
 * The visible rows for a filter. Readiness is computed on the whole board first and only then are rows chosen, as the real canvas
 * does: computed afterwards, an issue whose dependency the filter hid would read as blocked by something the board no longer holds.
 */
export function rowsOf(board: BoardFixture, filter: Filter): Row[] {
  const readiness = new Map(computeReadiness(board).map((entry) => [entry.number, entry]));
  return applyFilter(board, filter).map((issue) => {
    const entry = readiness.get(issue.number);
    return {
      issue,
      tone: toneOf(issue, entry),
      status: statusLabel(issue, entry),
      blockedBy: entry?.blockedBy ?? [],
    };
  });
}

export function tallyOf(rows: readonly Row[]): Record<Tone, number> {
  const tally: Record<Tone, number> = { ready: 0, blocked: 0, closed: 0 };
  for (const row of rows) tally[row.tone] += 1;
  return tally;
}

/**
 * The distinct labels on a board, one choice per label however it is spelled, each in its first spelling, in a fixed order: by
 * lower-case text, compared code unit by code unit, so the order does not depend on a locale.
 */
export function labelsOf(board: { issues?: readonly BoardIssue[] }): string[] {
  const first = new Map<string, string>();
  for (const issue of board.issues ?? []) {
    for (const candidate of issue.labels ?? []) {
      if (!first.has(candidate.toLowerCase())) first.set(candidate.toLowerCase(), candidate);
    }
  }
  return [...first.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([, spelling]) => spelling);
}

/**
 * The first ready row whose dependency this filter hides, if there is one: the case that shows readiness was computed before the
 * filter, because a ready issue is on screen with the issue it waited for nowhere to be seen.
 */
export function hiddenDependency(
  board: BoardFixture,
  rows: readonly Row[],
): { ready: number; hidden: number } | null {
  const shown = new Set(rows.map((row) => row.issue.number));
  const held = new Set(board.issues.map((issue) => issue.number));
  for (const row of rows) {
    if (row.tone !== "ready") continue;
    const hidden = (row.issue.dependsOn ?? []).find((dependency) => held.has(dependency) && !shown.has(dependency));
    if (hidden !== undefined) return { ready: row.issue.number, hidden };
  }
  return null;
}

export interface EscapeReport {
  raw: string;
  encoded: string;
  /** The special characters `raw` holds and the entity each became, in the order the chain applies them. */
  kinds: readonly { char: string; entity: string }[];
}

/** What the escaping inspector shows for a piece of untrusted text. */
export function escapeReport(raw: string): EscapeReport {
  return { raw, encoded: escapeHtml(raw), kinds: ESCAPES.filter((escape) => raw.includes(escape.char)) };
}
