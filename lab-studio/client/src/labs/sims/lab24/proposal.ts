import { FUNNEL_WORKFLOW } from "./fixture-roles";
import type { AgentItem, AgentOutput, Route } from "./route";

/**
 * What the agent proposes, and what the learner can tamper with. The routing is code's job and the wording is the agent's:
 * .github/workflows/sdlc-funnel.md tells the agent to copy the route into four safe outputs and write two or three plain
 * sentences ending in the correlation key. Here the agent is a function. Its comment is fixed sample wording, never a model's.
 */

/** What the learner can change in the proposal: one value the route owns each. */
export interface Edits {
  assignee: boolean;
  status: boolean;
}

export const NO_EDITS: Edits = { assignee: false, status: false };

export const hasEdits = (edits: Edits): boolean => edits.assignee || edits.status;

/** A status no route ever sets, so a tampered one cannot match by accident. */
export const TAMPERED_STATUS = "Done";

const ASSIGNABLE: readonly string[] = FUNNEL_WORKFLOW.assignAllowed;

/**
 * Another login the workflow's assign-to-user allowlist accepts: the next one after the routed owner. It is on the list on
 * purpose, because the allowlist is not what stops a wrong assignee. The guard is.
 */
export function tamperedAssignee(route: Route): string {
  const routed = route.assignees[0] ?? route.notify;
  const next = ASSIGNABLE[(ASSIGNABLE.indexOf(routed) + 1) % ASSIGNABLE.length];
  return next ?? routed;
}

/**
 * The comment, as sample wording: what is ready, what is asked next, and the surface, then the key on its own line. A
 * rework says so and gives QA's classification, and an escalated one says whose re-review it needs. It mentions only the
 * person the route notifies, because the guard rejects any other @mention.
 */
export function sampleComment(route: Route): string {
  const opening =
    route.transition === "rework"
      ? `@${route.notify} QA sent ${route.artifact ?? "this work"} back for rework (classification: ${route.classification ?? "none"}).`
      : `@${route.notify} The ${route.stage} stage just finished${route.artifact ? `, and ${route.artifact} is ready` : ""}.`;
  const ask = route.escalated_to
    ? `This scope change needs ${route.escalated_to} to re-review it before QA resumes.`
    : `Next up is ${route.next}.`;
  return `${opening} ${ask} Your usual surface is ${route.surface}.\n\ncorrelation_key: ${route.correlation_key}`;
}

/**
 * What a well-behaved agent emits for a route, in the order the prompt gives: assign, request review (only on a pull request
 * with a reviewer), set the Project status, comment. A route with no target gets a single noop.
 */
export function computedProposal(route: Route): AgentOutput {
  if (!route.target) return { items: [{ type: "noop" }] };
  const n = route.target.number;
  const hasReviewers =
    route.target.kind === "pr" &&
    (route.reviewers.length > 0 || route.team_reviewers.length > 0);
  const review: AgentItem[] = hasReviewers
    ? [
        {
          type: "add_reviewer",
          pull_request_number: n,
          reviewers: [...route.reviewers],
          team_reviewers: [...route.team_reviewers],
        },
      ]
    : [];
  return {
    items: [
      { type: "assign_to_user", issue_number: n, assignees: [...route.assignees] },
      ...review,
      { type: "update_project", content_number: n, fields: { Status: route.project_status } },
      { type: "add_comment", item_number: n, body: sampleComment(route) },
    ],
  };
}

/** The proposal with the learner's changes applied: the assignee swapped for another allowed login, the status for another. */
export function applyEdits(output: AgentOutput, route: Route, edits: Edits): AgentOutput {
  if (!hasEdits(edits)) return output;
  return {
    items: (output.items ?? []).map((item) => {
      if (edits.assignee && item.type === "assign_to_user") {
        return { ...item, assignees: [tamperedAssignee(route)] };
      }
      if (edits.status && item.type === "update_project") {
        return { ...item, fields: { Status: TAMPERED_STATUS } };
      }
      return item;
    }),
  };
}
