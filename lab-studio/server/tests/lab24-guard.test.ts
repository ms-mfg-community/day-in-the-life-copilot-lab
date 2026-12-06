import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it, vi } from "vitest";

/**
 * The Lab 24 guard ported to TypeScript (client/src/labs/sims/lab24/route.ts, `check` and `expectedTypes`): `route.mjs --check`.
 * It rejects every proposal that is not the route, one line per mismatch: a wrong assignee or status, a missing, doubled or
 * unknown write, a write aimed at another pull request, a comment without the key or mentioning someone not routed. That the port
 * says the same as the real script is lab24-fixture-parity.test.ts's job; the router it checks against is lab24-route.test.ts's.
 */

const here = dirname(fileURLToPath(import.meta.url));
const sims = resolve(here, "../../client/src/labs/sims/lab24");

interface Route {
  notify: string;
  [key: string]: unknown;
}

interface StageEvent {
  stage: string;
  pr?: number;
  [key: string]: unknown;
}

interface Item {
  type: string;
  [key: string]: unknown;
}

interface Output {
  items?: Item[];
}

interface Edits {
  assignee: boolean;
  status: boolean;
}

interface RouteModule {
  route: (event: StageEvent, roles: unknown, codeowners: string) => Route;
  expectedTypes: (r: Route) => string[];
  check: (r: Route, output: Output) => string[];
}

interface ProposalModule {
  NO_EDITS: Edits;
  computedProposal: (r: Route) => Output;
  applyEdits: (o: Output, r: Route, e: Edits) => Output;
  sampleComment: (r: Route) => string;
}

let port: RouteModule;
let proposals: ProposalModule;
let events: readonly StageEvent[];
let roles: unknown;
let codeowners: string;

beforeAll(async () => {
  port = await vi.importActual<RouteModule>(resolve(sims, "route.ts"));
  proposals = await vi.importActual<ProposalModule>(resolve(sims, "proposal.ts"));
  ({ STAGE_EVENTS: events } = await vi.importActual<{ STAGE_EVENTS: readonly StageEvent[] }>(
    resolve(sims, "fixture-events.ts"),
  ));
  const fixture = await vi.importActual<{ ROLES: unknown; CODEOWNERS_TEXT: string }>(
    resolve(sims, "fixture-roles.ts"),
  );
  roles = fixture.ROLES;
  codeowners = fixture.CODEOWNERS_TEXT;
});

const eventFor = (stage: string): StageEvent => {
  const found = events.find((event) => event.stage === stage);
  if (!found) throw new Error(`no ${stage} event in the fixture`);
  return found;
};
const routeFor = (stage: string): Route => port.route(eventFor(stage), roles, codeowners);

describe("check: the guard rejects a proposal that is not the route", () => {
  const story = (): Route => routeFor("story-tasks");

  it("expectedTypes.aPullRequestWithAReviewer.addsTheReviewRequest", () => {
    expect(port.expectedTypes(story())).toEqual(["assign_to_user", "update_project", "add_comment", "add_reviewer"]);
  });

  it("expectedTypes.anIssueOrAPrWithNoReviewer.hasNoReviewRequest", () => {
    expect(port.expectedTypes(routeFor("epic"))).toEqual(["assign_to_user", "update_project", "add_comment"]);
    expect(port.expectedTypes(routeFor("plan"))).toEqual(["assign_to_user", "update_project", "add_comment"]);
  });

  it("expectedTypes.noTarget.isAJustANoop", () => {
    const { pr: _pr, ...loose } = eventFor("plan");

    expect(port.expectedTypes(port.route(loose as StageEvent, roles, codeowners))).toEqual(["noop"]);
  });

  it.each(["epic", "feature-spec", "plan", "story-tasks", "implement", "qa-review", "rework"])(
    "check.%s.theComputedProposalPasses",
    (stage) => {
      const r = routeFor(stage);

      expect(port.check(r, proposals.computedProposal(r))).toEqual([]);
    },
  );

  it("check.aWrongAssignee.isRejectedNamingBothLogins", () => {
    const r = story();
    const wrong = proposals.applyEdits(proposals.computedProposal(r), r, { ...proposals.NO_EDITS, assignee: true });

    expect(port.check(r, wrong)).toEqual(["assign_to_user: casey-qa != blake-lead"]);
  });

  it("check.aWrongStatus.isRejectedNamingBothStatuses", () => {
    const r = story();
    const wrong = proposals.applyEdits(proposals.computedProposal(r), r, { ...proposals.NO_EDITS, status: true });

    expect(port.check(r, wrong)).toEqual(["update_project: status Done != Tasks review"]);
  });

  it("check.bothChanged.reportsBothLines", () => {
    const r = story();
    const wrong = proposals.applyEdits(proposals.computedProposal(r), r, { assignee: true, status: true });

    expect(port.check(r, wrong)).toHaveLength(2);
  });

  const without = (type: string, r: Route): Output => ({
    items: (proposals.computedProposal(r).items ?? []).filter((item) => item.type !== type),
  });

  it.each(["assign_to_user", "update_project", "add_comment", "add_reviewer"])(
    "check.aMissing.%s.isRejectedAsExpectedExactlyOne",
    (type) => {
      const r = story();

      expect(port.check(r, without(type, r))).toEqual([`${type}: expected exactly 1, got 0`]);
    },
  );

  it("check.aSecondAssignment.isRejectedAsExpectedExactlyOne", () => {
    const r = story();
    const items = proposals.computedProposal(r).items ?? [];

    expect(port.check(r, { items: [...items, ...items.filter((i) => i.type === "assign_to_user")] })).toEqual([
      "assign_to_user: expected exactly 1, got 2",
    ]);
  });

  const replace = (r: Route, type: string, patch: Record<string, unknown>): Output => ({
    items: (proposals.computedProposal(r).items ?? []).map((item) => (item.type === type ? { ...item, ...patch } : item)),
  });

  it("check.aDifferentPullRequestNumber.isRejectedOnEveryWrite", () => {
    const r = story();

    expect(port.check(r, replace(r, "assign_to_user", { issue_number: 43 }))).toEqual([
      "assign_to_user: issue_number 43 != 42",
    ]);
    expect(port.check(r, replace(r, "add_reviewer", { pull_request_number: 43 }))).toEqual([
      "add_reviewer: pull_request_number != 42",
    ]);
    expect(port.check(r, replace(r, "update_project", { content_number: 43 }))).toEqual([
      "update_project: content_number != 42",
    ]);
    expect(port.check(r, replace(r, "add_comment", { item_number: 43 }))).toEqual([
      "add_comment: item_number 43 != 42",
    ]);
  });

  it("check.differentReviewers.isRejected", () => {
    const r = story();

    expect(port.check(r, replace(r, "add_reviewer", { reviewers: ["blake-lead"] }))).toEqual([
      "add_reviewer: reviewers differ from the CODEOWNERS route",
    ]);
  });

  it("check.aCommentWithoutTheCorrelationKeyLine.isRejected", () => {
    const r = story();

    expect(port.check(r, replace(r, "add_comment", { body: "@blake-lead the tasks are ready." }))).toEqual([
      "add_comment: body lacks the correlation key line",
    ]);
  });

  it("check.aCommentThatMentionsSomeoneNotRouted.isRejectedNamingThem", () => {
    const r = story();
    const body = `${proposals.sampleComment(r)}\n\ncc @casey-qa`;

    expect(port.check(r, replace(r, "add_comment", { body }))).toEqual([
      "add_comment: mentions casey-qa, who are not routed",
    ]);
  });

  it("check.aWriteTheFunnelDoesNotMake.isRejected", () => {
    const r = story();
    const items = [...(proposals.computedProposal(r).items ?? []), { type: "create-issue" }];

    expect(port.check(r, { items })).toEqual(["create_issue: not a funnel output"]);
  });

  it("check.aRouteWithNoTarget.allowsOnlyANoop", () => {
    const { pr: _pr, ...loose } = eventFor("plan");
    const r = port.route(loose as StageEvent, roles, codeowners);

    expect(port.check(r, proposals.computedProposal(r))).toEqual([]);
    expect(port.check(r, { items: [{ type: "assign_to_user" }] })).toEqual([
      "noop: expected exactly 1, got 0",
      "assign_to_user: route has no target, only noop is allowed",
    ]);
  });

  it("check.aNoopWhenTheRouteHasATarget.isRejected", () => {
    const r = story();

    expect(port.check(r, { items: [...(proposals.computedProposal(r).items ?? []), { type: "noop" }] })).toEqual([
      "noop: route has a target, so the writes are required",
    ]);
  });

  it("check.noItemsAtAll.reportsEveryMissingWrite", () => {
    const r = story();

    expect(port.check(r, {})).toEqual([
      "assign_to_user: expected exactly 1, got 0",
      "update_project: expected exactly 1, got 0",
      "add_comment: expected exactly 1, got 0",
      "add_reviewer: expected exactly 1, got 0",
    ]);
  });

  it("check.hyphenatedTypeNames.areReadLikeUnderscoredOnes", () => {
    const r = story();
    const dashed: Output = {
      items: (proposals.computedProposal(r).items ?? []).map((item) => ({
        ...item,
        type: item.type.replace(/_/g, "-"),
      })),
    };

    expect(port.check(r, dashed)).toEqual([]);
  });
});
