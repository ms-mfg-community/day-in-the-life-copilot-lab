import { nameOf } from "./fixture-roles";
import { T014, T016 } from "./fixture-task";
import { summaryOf, type Preview } from "./funnel-view";
import {
  QA_INPUTS,
  QA_NOT_READ,
  countWith,
  handoffFor,
  project,
  t014Issue,
  validateT016,
  type Classification,
} from "./rework-logic";
import type { ReworkAction, ReworkState } from "./rework-state";

/**
 * What the rework simulation shows, as plain data derived from its state: the failed capacity scenario, what projecting T014 again does,
 * what adding T016 does (the validator, the two issues, the new prompt and the staged hand-off), what resume and fresh QA each say, and, in
 * the alternatives, where a scope change lands and how a second rejection counts. The component draws this and decides nothing.
 */

/** What projecting T014 again does, for its issue open and for it closed: the same. */
export interface AgainView {
  headline: string;
  rows: readonly { issue: "open" | "closed"; text: string }[];
  /** How many issues it created in all. */
  created: number;
}

export interface IssueView {
  title: string;
  state: "open" | "closed" | "new";
  note: string;
}

export interface SupersedeView {
  validator: string;
  issues: readonly IssueView[];
  /** The real rework key, from the fixtures, not the figure's implement/T016. */
  key: string;
  /** What carries QA's finding into the new prompt. */
  context: string;
  constraint: string;
  /** The staged preview of the hand-off: nothing is applied. */
  preview: Preview;
}

export interface NextView {
  kind: "resume" | "qa";
  headline: string;
  /** Fresh QA's inputs, and what it does not read. Empty for resume. */
  reads: readonly string[];
  notRead: readonly string[];
  then: string;
}

export interface AlternativesView {
  classification: Classification;
  handoff: { line: string; escalated: string | undefined; resumes: string };
  posted: { duplicate: boolean; distinct: boolean };
  counted: { records: number; rejects: number; round: string; capReached: boolean; text: string };
}

export interface ReworkView {
  scenario: string;
  choice: ReworkState["choice"];
  again: AgainView | undefined;
  supersede: SupersedeView | undefined;
  next: NextView | undefined;
  alternatives: AlternativesView;
}

/** qa-review.md's first finding, tied directly to Casey's authentic Record 5 rejection. */
const SCENARIO = "Record 5 (casey-qa, CHANGES_REQUESTED) rejected T014: capacity 2, two enrolled, and T014 accepted a third (FR-002).";

function againView(): AgainView {
  const rows = (["open", "closed"] as const).map((issue) => {
    const result = project([T014], [t014Issue(issue)]);
    const what = result.skipped.length > 0 ? "T014 is skipped" : "T014 is created";
    return { issue, created: result.created.length, text: `Its issue is ${issue}: ${what}, ${result.created.length} created.` };
  });
  return {
    headline: "Project T014 again creates nothing.",
    rows: rows.map(({ issue, text }) => ({ issue, text })),
    created: rows.reduce((sum, row) => sum + row.created, 0),
  };
}

function supersedeView(): SupersedeView {
  const problems = validateT016();
  const projected = project([T016], [t014Issue("open")]);
  return {
    validator:
      problems.length === 0
        ? "T016 passes the validator: it supersedes T014."
        : `T016 fails the validator: ${problems.map((problem) => problem.message).join("; ")}`,
    issues: projected.issues.map((issue): IssueView =>
      issue.supersedes === undefined
        ? { title: issue.title, state: issue.state, note: issue.state === "closed" ? "closed, title unchanged" : "open" }
        : { title: issue.title, state: "new", note: `new, links the ${issue.supersedes} issue with Supersedes` },
    ),
    key: T016.correlation_key,
    context: T016.context.find((link) => link.endsWith("qa-review.md")) ?? "",
    constraint: T016.constraints[0] ?? "",
    preview: handoffFor("implementation").preview,
  };
}

const seededRound = (): string => {
  const seeded = countWith({ duplicate: false, distinct: false });
  return `${seeded.rework_rounds} of ${seeded.max_rework_rounds}`;
};

function nextView(next: ReworkState["next"]): NextView | undefined {
  if (next === "resume") {
    return {
      kind: "resume",
      headline: "Resume only asks the gate again; does not run QA.",
      reads: [],
      notRead: [],
      then: `review-qa asks again with no new verdict on file, so the rejection stands: round ${seededRound()}.`,
    };
  }
  if (next === "qa") {
    return {
      kind: "qa",
      headline: "Start fresh QA (after Dana applies T016): a new process, not this chat.",
      reads: QA_INPUTS,
      notRead: QA_NOT_READ,
      then: "Then record its verdict, post the approval of record and resume.",
    };
  }
  return undefined;
}

const resumesFor = (classification: Classification, who: string): string =>
  classification === "spec-scope"
    ? `${who} re-reviews the change on the PR before QA resumes.`
    : `${who} reworks it under a new task; QA resumes after.`;

function alternativesView(state: ReworkState): AlternativesView {
  const handoff = handoffFor(state.classification);
  const counted = countWith({ duplicate: state.duplicate, distinct: state.distinct });
  const records = counted.records.length;
  const rejects = counted.counts.reject;
  const round = `${counted.rework_rounds} of ${counted.max_rework_rounds}`;
  const tail = counted.round_cap_reached
    ? ` Cap reached. T016's stop rule: ${T016.escalation.stop_rule}`
    : state.duplicate
      ? " The same decision posted twice is one record."
      : "";
  return {
    classification: state.classification,
    handoff: {
      line: summaryOf(handoff.route),
      escalated: handoff.route.escalated_to ?? undefined,
      resumes: resumesFor(state.classification, nameOf(handoff.route.notify)),
    },
    posted: { duplicate: state.duplicate, distinct: state.distinct },
    counted: {
      records,
      rejects,
      round,
      capReached: counted.round_cap_reached,
      text: `${records} records, ${rejects} QA rejection${rejects === 1 ? "" : "s"}, round ${round}.${tail}`,
    },
  };
}

/** Everything the rework simulation draws, from its state. */
export function viewOf(state: ReworkState): ReworkView {
  return {
    scenario: SCENARIO,
    choice: state.choice,
    again: state.choice === "again" ? againView() : undefined,
    supersede: state.choice === "new" ? supersedeView() : undefined,
    next: state.choice === "new" ? nextView(state.next) : undefined,
    alternatives: alternativesView(state),
  };
}

const POSTED: Readonly<Record<"duplicate" | "distinct", string>> = {
  duplicate: "a duplicate reject",
  distinct: "a distinct second reject",
};

/** The sentence the polite live region says after an action, from the state the action left. */
export function messageFor(action: ReworkAction, state: ReworkState): string {
  const alternatives = alternativesView(state);
  switch (action.type) {
    case "choose": {
      if (action.choice === "again") {
        return "Project T014 again creates nothing: T014 is in an issue title, open or closed, so it is skipped.";
      }
      const { route } = handoffFor("implementation");
      return (
        "T016 passes the validator and supersedes T014. One issue created, T014's issue closed. " +
        `Staged preview, nothing applied: PR #${route.target?.number ?? "?"}, ${nameOf(route.notify)}, ${route.surface}, ${route.project_status}.`
      );
    }
    case "next":
      return action.next === "resume"
        ? `Resume only asks the gate again; does not run QA. The rejection stands: round ${seededRound()}.`
        : "Fresh QA reads the spec, the diff and tasks.md, not the implementer's summary or the chat.";
    case "classify":
      return `Classified as ${action.classification}. ${alternatives.handoff.line}. ${alternatives.handoff.resumes}`;
    case "post":
      return `${state[action.kind] ? "Posted" : "Withdrew"} ${POSTED[action.kind]}. ${alternatives.counted.text}`;
  }
}
