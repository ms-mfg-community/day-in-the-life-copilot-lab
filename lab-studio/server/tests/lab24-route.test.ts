import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it, vi } from "vitest";

/**
 * The Lab 24 router and guard ported to TypeScript (client/src/labs/sims/lab24/route.ts), and the agent's proposal the learner
 * tampers with (proposal.ts). Both are pure, so they are tested directly. That the port agrees with the real route.mjs, for
 * every fixture event, is lab24-fixture-parity.test.ts's job; this file pins what the lab teaches about each stage.
 */

const here = dirname(fileURLToPath(import.meta.url));
const sims = resolve(here, "../../client/src/labs/sims/lab24");

interface Target {
  kind: string;
  number: number;
}

interface Route {
  correlation_key: string;
  stage: string;
  transition: string;
  classification: string | null;
  artifact: string | null;
  next: string;
  notify: string;
  surface: string;
  project_status: string;
  escalated_to: string | null;
  target: Target | null;
  assignees: string[];
  reviewers: string[];
  team_reviewers: string[];
}

interface StageEvent {
  stage: string;
  at: string;
  actor: string;
  transition: string;
  classification?: string;
  artifact: string | null;
  issue?: number;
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

interface RouteModule {
  latestEvent: (events: readonly StageEvent[]) => StageEvent;
  codeownersFor: (path: string, text: string) => string[];
  route: (event: StageEvent, roles: unknown, codeowners: string) => Route;
  expectedTypes: (r: Route) => string[];
  check: (r: Route, output: Output) => string[];
}

interface Edits {
  assignee: boolean;
  status: boolean;
}

interface ProposalModule {
  NO_EDITS: Edits;
  TAMPERED_STATUS: string;
  tamperedAssignee: (r: Route) => string;
  sampleComment: (r: Route) => string;
  computedProposal: (r: Route) => Output;
  applyEdits: (o: Output, r: Route, e: Edits) => Output;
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

describe("latestEvent: the router takes the newest event in the file", () => {
  it("latestEvent.eventsInAnyOrder.picksTheOneWithTheLatestAt", () => {
    // Arrange
    const early = { ...eventFor("epic") };
    const late = { ...eventFor("rework") };

    // Act / Assert
    expect(port.latestEvent([late, early])).toBe(late);
    expect(port.latestEvent([early, late])).toBe(late);
  });

  it("latestEvent.twoEventsWithTheSameAt.theLaterLineWins", () => {
    const first = { ...eventFor("plan"), at: "2026-05-05T09:12:03Z", tag: "first" };
    const second = { ...eventFor("story-tasks"), at: "2026-05-05T09:12:03Z", tag: "second" };

    expect(port.latestEvent([first, second]).tag).toBe("second");
  });

  it("latestEvent.noEvents.throwsTheRouterMessage", () => {
    expect(() => port.latestEvent([])).toThrow("no stage events found");
  });
});

describe("codeownersFor: the last matching rule wins", () => {
  it("codeownersFor.tasksMd.isTheMoreSpecificRuleNotTheSpecsDirectory", () => {
    expect(port.codeownersFor("specs/001-enrollment-cap/tasks.md", codeowners)).toEqual([
      "@blake-lead",
      "@dana-dev",
    ]);
  });

  it("codeownersFor.otherSpecFile.fallsBackToTheSpecsDirectoryOwner", () => {
    expect(port.codeownersFor("specs/001-enrollment-cap/spec.md", codeowners)).toEqual(["@blake-lead"]);
  });

  it("codeownersFor.aFileNoRuleNamesButTheCatchAll.goesToTheTeam", () => {
    expect(port.codeownersFor("README.md", codeowners)).toEqual(["@contoso-internal/copilot-platform"]);
  });

  it("codeownersFor.commentsAndBlankLinesAndCrlf.areIgnored", () => {
    const text = "# who reviews\r\n\r\n* @a  # trailing comment\r\n/docs/ @b\r\n";

    expect(port.codeownersFor("docs/x.md", text)).toEqual(["@b"]);
    expect(port.codeownersFor("src/x.md", text)).toEqual(["@a"]);
  });
});

describe("route: where each stage event lands", () => {
  const expected: ReadonlyArray<{
    stage: string;
    target: Target;
    notify: string;
    surface: string;
    status: string;
    next: string;
    reviewers: string[];
  }> = [
    { stage: "epic", target: { kind: "issue", number: 101 }, notify: "avery-pm", surface: "GitHub Copilot app", status: "Epic review", next: "review-epic", reviewers: [] },
    { stage: "feature-spec", target: { kind: "pr", number: 42 }, notify: "blake-lead", surface: "GitHub Copilot app", status: "Spec review", next: "review-spec", reviewers: ["blake-lead"] },
    { stage: "plan", target: { kind: "pr", number: 42 }, notify: "blake-lead", surface: "IDE", status: "Plan review", next: "review-plan", reviewers: [] },
    { stage: "story-tasks", target: { kind: "pr", number: 42 }, notify: "blake-lead", surface: "Pull request", status: "Tasks review", next: "review-tasks", reviewers: ["dana-dev"] },
    { stage: "implement", target: { kind: "pr", number: 42 }, notify: "casey-qa", surface: "Copilot CLI", status: "QA review", next: "qa-review", reviewers: [] },
    { stage: "qa-review", target: { kind: "pr", number: 42 }, notify: "casey-qa", surface: "Pull request", status: "QA verdict", next: "review-qa", reviewers: [] },
    { stage: "rework", target: { kind: "pr", number: 42 }, notify: "dana-dev", surface: "Copilot CLI", status: "Rework", next: "implement", reviewers: ["blake-lead", "dana-dev"] },
  ];

  it.each(expected)(
    "route.($stage).landsOnTheTargetOwnerSurfaceStatusAndReviewersTheLabDescribes",
    ({ stage, target, notify, surface, status, next, reviewers }) => {
      // Act
      const r = routeFor(stage);

      // Assert
      expect(r.target).toEqual(target);
      expect(r.notify).toBe(notify);
      expect(r.assignees).toEqual([notify]);
      expect(r.surface).toBe(surface);
      expect(r.project_status).toBe(status);
      expect(r.next).toBe(next);
      expect(r.reviewers).toEqual(reviewers);
      expect(r.team_reviewers).toEqual([]);
    },
  );

  it("route.storyTasks.leavesTheActorBlakeOutOfTheReviewersAndKeepsDana", () => {
    const r = routeFor("story-tasks");

    expect(eventFor("story-tasks").actor).toBe("blake-lead");
    expect(r.reviewers).not.toContain("blake-lead");
    expect(r.reviewers).toEqual(["dana-dev"]);
  });

  it("route.rework.printsTheSeededRouteTheBenchAndTheLabShow", () => {
    expect(routeFor("rework")).toEqual({
      correlation_key: "001-enrollment-cap/rework/T016/3f9a2c1e",
      stage: "rework",
      transition: "rework",
      classification: "implementation",
      artifact: "specs/001-enrollment-cap/tasks.md",
      next: "implement",
      notify: "dana-dev",
      surface: "Copilot CLI",
      project_status: "Rework",
      escalated_to: null,
      target: { kind: "pr", number: 42 },
      assignees: ["dana-dev"],
      reviewers: ["blake-lead", "dana-dev"],
      team_reviewers: [],
    });
  });

  it("route.aSpecScopeRework.goesToBlakeAndIsEscalatedToHim", () => {
    const event = { ...eventFor("rework"), classification: "spec-scope" };

    const r = port.route(event, roles, codeowners);

    expect(r).toMatchObject({ notify: "blake-lead", project_status: "Spec re-review", escalated_to: "@blake-lead" });
  });

  it("route.aReworkWithoutAClassification.throwsLikeTheRouter", () => {
    const { classification: _dropped, ...unclassified } = eventFor("rework");

    expect(() => port.route(unclassified as StageEvent, roles, codeowners)).toThrow(
      "no route for stage=rework classification=undefined",
    );
  });

  it("route.aStageNoRoleTableKnows.throws", () => {
    expect(() => port.route({ ...eventFor("plan"), stage: "deploy" }, roles, codeowners)).toThrow(
      "no route for stage=deploy",
    );
  });

  it("route.anEventWithNeitherAPrNorAnIssue.hasNoTargetAndNoAssignees", () => {
    const { pr: _pr, ...loose } = eventFor("plan");

    const r = port.route(loose as StageEvent, roles, codeowners);

    expect(r.target).toBeNull();
    expect(r.assignees).toEqual([]);
    expect(r.reviewers).toEqual([]);
  });

  it("route.aTeamOwner.becomesATeamReviewerWithoutItsOrganisation", () => {
    const text = "/specs/ @blake-lead @contoso-internal/copilot-platform\n";

    const r = port.route(eventFor("feature-spec"), roles, text);

    expect(r.reviewers).toEqual(["blake-lead"]);
    expect(r.team_reviewers).toEqual(["copilot-platform"]);
  });
});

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

describe("the agent's proposal and the learner's tampering", () => {
  it("computedProposal.aPullRequestWithAReviewer.emitsAssignReviewProjectCommentInThePromptOrder", () => {
    const r = routeFor("story-tasks");

    expect((proposals.computedProposal(r).items ?? []).map((item) => item.type)).toEqual([
      "assign_to_user",
      "add_reviewer",
      "update_project",
      "add_comment",
    ]);
  });

  it("computedProposal.aRouteWithNoTarget.isASingleNoop", () => {
    const { pr: _pr, ...loose } = eventFor("plan");
    const r = port.route(loose as StageEvent, roles, codeowners);

    expect(proposals.computedProposal(r)).toEqual({ items: [{ type: "noop" }] });
  });

  it("sampleComment.anAdvance.mentionsOnlyTheRoutedPersonAndEndsWithTheKeyLine", () => {
    const r = routeFor("story-tasks");

    const comment = proposals.sampleComment(r);

    expect(comment.startsWith("@blake-lead ")).toBe(true);
    expect(comment).toContain("story-tasks stage just finished");
    expect(comment).toContain("specs/001-enrollment-cap/tasks.md is ready");
    expect(comment).toContain("Next up is review-tasks.");
    expect(comment).toContain("Your usual surface is Pull request.");
    expect(comment.match(/@[\w-]+/g)).toEqual(["@blake-lead"]);
    expect(comment.endsWith("\n\ncorrelation_key: 001-enrollment-cap/story-tasks/-/3f9a2c1e")).toBe(true);
  });

  it("sampleComment.aRework.saysSoAndGivesTheClassification", () => {
    const comment = proposals.sampleComment(routeFor("rework"));

    expect(comment).toContain("QA sent specs/001-enrollment-cap/tasks.md back for rework (classification: implementation).");
    expect(comment).toContain("correlation_key: 001-enrollment-cap/rework/T016/3f9a2c1e");
  });

  it("sampleComment.anEscalatedRework.saysWhoseReReviewItNeedsBeforeQaResumes", () => {
    const event = { ...eventFor("rework"), classification: "spec-scope" };
    const r = port.route(event, roles, codeowners);

    const comment = proposals.sampleComment(r);

    expect(comment).toContain("This scope change needs @blake-lead to re-review it before QA resumes.");
    expect(port.check(r, proposals.computedProposal(r))).toEqual([]);
  });

  it("sampleComment.aStageWithNoArtifact.leavesTheArtifactClauseOut", () => {
    const comment = proposals.sampleComment(routeFor("implement"));

    expect(comment).toContain("The implement stage just finished.");
    expect(comment).not.toContain("is ready");
  });

  it("tamperedAssignee.everyRoute.isAnotherLoginTheAllowlistAccepts", () => {
    const allowed = ["avery-pm", "blake-lead", "casey-qa", "dana-dev"];

    for (const stage of ["epic", "story-tasks", "implement", "rework"]) {
      const r = routeFor(stage);
      const wrong = proposals.tamperedAssignee(r);

      expect(allowed, stage).toContain(wrong);
      expect(wrong, stage).not.toBe(r.notify);
    }
  });

  it("applyEdits.noEdits.returnsTheSameProposalObject", () => {
    const r = routeFor("epic");
    const computed = proposals.computedProposal(r);

    expect(proposals.applyEdits(computed, r, proposals.NO_EDITS)).toBe(computed);
  });

  it("applyEdits.anAssigneeEdit.changesOnlyTheAssignmentAndLeavesTheOriginalAlone", () => {
    const r = routeFor("story-tasks");
    const computed = proposals.computedProposal(r);
    const before = JSON.stringify(computed);

    const edited = proposals.applyEdits(computed, r, { ...proposals.NO_EDITS, assignee: true });

    expect(JSON.stringify(computed)).toBe(before);
    expect(edited.items?.find((i) => i.type === "assign_to_user")?.assignees).toEqual(["casey-qa"]);
    expect(edited.items?.filter((i) => i.type !== "assign_to_user")).toEqual(
      computed.items?.filter((i) => i.type !== "assign_to_user"),
    );
  });
});
