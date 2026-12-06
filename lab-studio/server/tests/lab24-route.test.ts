import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it, vi } from "vitest";

/**
 * The Lab 24 router ported to TypeScript (client/src/labs/sims/lab24/route.ts), tested directly: the newest event, the CODEOWNERS
 * lookup, and where each stage event lands. That the port agrees with the real route.mjs, for every fixture event, is
 * lab24-fixture-parity.test.ts's job; this file pins what the lab teaches about each stage. The guard is lab24-guard.test.ts's
 * and the agent's proposal lab24-proposal.test.ts's.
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

interface RouteModule {
  latestEvent: (events: readonly StageEvent[]) => StageEvent;
  codeownersFor: (path: string, text: string) => string[];
  route: (event: StageEvent, roles: unknown, codeowners: string) => Route;
}

let port: RouteModule;
let events: readonly StageEvent[];
let roles: unknown;
let codeowners: string;

beforeAll(async () => {
  port = await vi.importActual<RouteModule>(resolve(sims, "route.ts"));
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

  it("route.anEventWithBothTargets.prefersThePullRequestAndKeepsItsReviewers", () => {
    // record-stage.mjs accepts both --issue and --pr on the same event.
    const both = { ...eventFor("story-tasks"), issue: eventFor("epic").issue };

    const routed = port.route(both, roles, codeowners);

    expect(routed.target).toEqual({ kind: "pr", number: 42 });
    expect(routed.reviewers).toEqual(["dana-dev"]);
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
