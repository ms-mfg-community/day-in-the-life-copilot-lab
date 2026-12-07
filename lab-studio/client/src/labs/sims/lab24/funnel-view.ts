import { CODEOWNERS_TEXT, ROLES, nameOf } from "./fixture-roles";
import {
  guardErrors,
  eventsUpTo,
  proposalOf,
  pushedEvents,
  routeOf,
  type FunnelState,
} from "./funnel-state";
import { tamperedAssignee } from "./proposal";
import { codeownersFor, latestEvent, route, type AgentItem, type Route, type StageEvent, type Target } from "./route";

/**
 * What the funnel simulation shows, as plain data derived from its state: the six nodes with a status word each, and, once the
 * signal is pushed, the route, the agent's proposed writes, the guard's mismatches and the staged preview. Every status carries
 * a word as well as a mark, so colour is never the only signal. The component draws this and decides nothing.
 */

export type NodeId = "local" | "pushed" | "route" | "writes" | "guard" | "preview";

/** What a node's mark means: not reached, reached, reached but changed, refused, let through. */
export type Mark = "waiting" | "reached" | "caution" | "refused" | "allowed";

export interface NodeView {
  id: NodeId;
  label: string;
  mark: Mark;
  /** The word that goes with the mark. */
  status: string;
}

/** An older event that landed in the same push and was passed over: who it would have told. */
export interface Skipped {
  stage: string;
  notify: string;
  status: string;
}

/** One proposed write, as the agent emits it. */
export interface WriteRow {
  kind: string;
  value: string;
  /** The learner changed this one. */
  changed: boolean;
}

/** The staged preview: what would be written, with each part of the hand-off in its own field. */
export interface Preview {
  target: string;
  /** Who is told and where they work. */
  notify: string;
  reviewers: string;
  status: string;
}

export interface PushedView {
  /** The event the router picked: the newest in the file. */
  routed: StageEvent;
  skipped: readonly Skipped[];
  /** "PR #42 → Blake / Tasks review": where the hand-off lands. */
  summary: string;
  reviewers: string;
  /** Why the reviewers are who they are. */
  reviewersWhy: string;
  rows: readonly WriteRow[];
  comment: string;
  /** What the guard printed, when it rejected. */
  mismatches: readonly string[];
  /** The login the learner assigned, when the allowlist would have accepted it and only the guard refuses. */
  allowedButWrong: string | undefined;
  /** Present only when the guard passed. */
  preview: Preview | undefined;
}

export interface FunnelView {
  nodes: readonly NodeView[];
  /** The one sentence about where things stand: shown, and announced after each action. */
  message: string;
  pushed: PushedView | undefined;
}

const LABELS: Readonly<Record<NodeId, string>> = {
  local: "Local state",
  pushed: "Pushed signal",
  route: "Computed route",
  writes: "Proposed comment and writes",
  guard: "Guard",
  preview: "Staged preview",
};

export const NODE_IDS: readonly NodeId[] = ["local", "pushed", "route", "writes", "guard", "preview"];

/** "Blake (blake-lead)": the name the lab uses and the login the route holds. */
export const who = (login: string): string => {
  const name = nameOf(login);
  return name === login ? login : `${name} (${login})`;
};

export const describeTarget = (target: Target | null): string =>
  target === null ? "no target" : `${target.kind === "pr" ? "PR" : "Issue"} #${target.number}`;

/** Where the hand-off lands, in one line: the target, who is told, and the Project status they get. */
export function summaryOf(r: Route): string {
  return `${describeTarget(r.target)} → ${nameOf(r.notify)} / ${r.project_status}`;
}

/** Who reviews, and why that is who it is: CODEOWNERS says who reviews the file, and the actor never reviews their own hand-off. */
export function reviewersOf(event: StageEvent, r: Route): { list: string; why: string } {
  const people = [...r.reviewers.map(who), ...r.team_reviewers.map((team) => `${team} (team)`)];
  const list = people.length > 0 ? people.join(", ") : "none";
  if (r.target?.kind !== "pr") return { list, why: "an issue has no reviewers" };
  if (!event.artifact) return { list, why: "no single artifact, so CODEOWNERS has nothing to match" };
  const owners = codeownersFor(event.artifact, CODEOWNERS_TEXT).map((owner) => owner.replace(/^@/, ""));
  return owners.includes(event.actor)
    ? { list, why: `${who(event.actor)} is the actor, so left out` }
    : { list, why: "from CODEOWNERS, last matching rule" };
}

function skippedOf(state: FunnelState, routed: StageEvent): Skipped[] {
  return pushedEvents(state)
    .filter((event) => event.stage !== routed.stage)
    .map((event) => {
      const passedOver = route(event, ROLES, CODEOWNERS_TEXT);
      return { stage: event.stage, notify: passedOver.notify, status: passedOver.project_status };
    });
}

const findItem = (items: readonly AgentItem[], type: string): AgentItem | undefined =>
  items.find((item) => item.type === type);

/** The people an add-reviewer write names, or "none" when the route asks for no reviewers. */
function reviewerList(item: AgentItem | undefined): string {
  const people = [
    ...(item?.reviewers ?? []).map(who),
    ...(item?.team_reviewers ?? []).map((team) => `${team} (team)`),
  ];
  return people.length > 0 ? people.join(", ") : "none";
}

/** The proposed writes as rows. `changed` marks the ones the learner tampered with. */
function rowsOf(items: readonly AgentItem[], state: FunnelState): WriteRow[] {
  return items.map((item) => {
    switch (item.type) {
      case "assign_to_user":
        return { kind: "assign-to-user", value: (item.assignees ?? []).map(who).join(", "), changed: state.edits.assignee };
      case "add_reviewer":
        return { kind: "add-reviewer", value: reviewerList(item), changed: false };
      case "update_project":
        return { kind: "update-project", value: `Status: ${item.fields?.Status ?? ""}`, changed: state.edits.status };
      case "add_comment":
        return { kind: "add-comment", value: "sample wording, not live AI", changed: false };
      default:
        return { kind: item.type, value: "nothing to write", changed: false };
    }
  });
}

/** The preview, built from what the agent proposed and not from the route: it exists only because the guard let it through. */
export function previewOf(r: Route, items: readonly AgentItem[]): Preview {
  const assignee = findItem(items, "assign_to_user")?.assignees?.[0] ?? r.notify;
  return {
    target: describeTarget(r.target),
    notify: `${who(assignee)} · ${r.surface}`,
    reviewers: reviewerList(findItem(items, "add_reviewer")),
    status: findItem(items, "update_project")?.fields?.Status ?? r.project_status,
  };
}

/** The node statuses before anything is pushed: the funnel stops at the first node when the learner only saves. */
function unpushedNodes(state: FunnelState): NodeView[] {
  const saved = state.sent === "local";
  return NODE_IDS.map((id): NodeView => {
    if (id === "local") {
      return {
        id,
        label: LABELS[id],
        mark: saved ? "caution" : "waiting",
        status: saved ? "saved here only, stops here" : "nothing saved yet",
      };
    }
    return { id, label: LABELS[id], mark: "waiting", status: saved ? "not reached, never pushed" : "not reached" };
  });
}

function pushedNodes(state: FunnelState): NodeView[] {
  const altered = state.edits.assignee || state.edits.status;
  const guard: Record<FunnelState["verdict"], [Mark, string]> = {
    unchecked: ["waiting", "not run yet"],
    rejected: ["refused", "rejected"],
    passed: ["allowed", "passed"],
  };
  const preview: Record<FunnelState["verdict"], [Mark, string]> = {
    unchecked: ["waiting", "waits for the guard"],
    rejected: ["refused", "no preview"],
    passed: ["allowed", "staged, nothing applied"],
  };
  const row = (id: NodeId, mark: Mark, status: string): NodeView => ({ id, label: LABELS[id], mark, status });
  return [
    row("local", "reached", "saved"),
    row("pushed", "reached", "pushed"),
    row("route", "reached", "computed"),
    altered ? row("writes", "caution", "altered") : row("writes", "reached", "as computed"),
    row("guard", ...guard[state.verdict]),
    row("preview", ...preview[state.verdict]),
  ];
}

/** The one sentence about where things stand. */
function messageOf(state: FunnelState, pushed: PushedView | undefined): string {
  if (state.sent === "none") return "Nothing is pushed yet, so nobody knows this stage finished.";
  if (state.sent === "local") {
    return "Saved locally. Nothing was pushed, so no workflow ran and nobody was told: the funnel stops at local state.";
  }
  if (!pushed) return "";
  if (state.verdict === "rejected") {
    return `Guard rejected the proposal: ${pushed.mismatches.join("; ")}. The job fails, nothing is written and there is no preview.`;
  }
  if (state.verdict === "passed") {
    // Only a rejection in this push makes its pass a restoration. `finished` is the step's history and outlives the push, so
    // reading it here would claim a restoration that never happened to anyone who goes on to try another event.
    return state.rejected
      ? "Guard passed the restored proposal. Staged preview: nothing applied. You saw the guard reject a tampered route and accept the real one."
      : "Guard passed. Staged preview: nothing applied.";
  }
  if (state.edits.assignee || state.edits.status) {
    return "The proposal no longer matches the route. Run the guard to see what happens.";
  }
  const skipped = pushed.skipped.length > 0 ? ` Only the newest event was routed; ${pushed.skipped.map((s) => s.stage).join(", ")} was passed over.` : "";
  return `Pushed. ${pushed.summary}.${skipped}`;
}

function pushedViewOf(state: FunnelState): PushedView | undefined {
  const r = routeOf(state);
  const proposal = proposalOf(state);
  if (!r || !proposal) return undefined;
  const items = proposal.items ?? [];
  const routed = latestEvent(eventsUpTo(state.stage));
  const reviewers = reviewersOf(routed, r);
  const mismatches = state.verdict === "rejected" ? guardErrors(state).map((line) => `route mismatch: ${line}`) : [];
  return {
    routed,
    skipped: skippedOf(state, routed),
    summary: summaryOf(r),
    reviewers: reviewers.list,
    reviewersWhy: reviewers.why,
    rows: rowsOf(items, state),
    comment: findItem(items, "add_comment")?.body ?? "",
    mismatches,
    allowedButWrong: state.verdict === "rejected" && state.edits.assignee ? tamperedAssignee(r) : undefined,
    preview: state.verdict === "passed" ? previewOf(r, items) : undefined,
  };
}

/** Everything the funnel draws, from its state. */
export function viewOf(state: FunnelState): FunnelView {
  const pushed = pushedViewOf(state);
  return {
    nodes: state.sent === "pushed" ? pushedNodes(state) : unpushedNodes(state),
    message: messageOf(state, pushed),
    pushed,
  };
}
