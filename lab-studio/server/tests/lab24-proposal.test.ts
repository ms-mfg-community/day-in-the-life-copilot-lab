import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it, vi } from "vitest";

/**
 * What the Lab 24 agent proposes (client/src/labs/sims/lab24/proposal.ts), and what the learner can tamper with: the four safe
 * outputs a well-behaved agent emits for a route, the sample comment, and the two changes the learner can make. The router and
 * guard these are checked against are in lab24-route.test.ts.
 */

const here = dirname(fileURLToPath(import.meta.url));
const sims = resolve(here, "../../client/src/labs/sims/lab24");

interface Route {
  notify: string;
  [key: string]: unknown;
}

interface StageEvent {
  stage: string;
  classification?: string;
  pr?: number;
  [key: string]: unknown;
}

interface Item {
  type: string;
  assignees?: string[];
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
  check: (r: Route, output: Output) => string[];
}

interface ProposalModule {
  NO_EDITS: Edits;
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

  it("applyEdits.aStatusEdit.changesOnlyTheProjectStatusToOneNoRouteSets", () => {
    const r = routeFor("story-tasks");
    const computed = proposals.computedProposal(r);

    const edited = proposals.applyEdits(computed, r, { ...proposals.NO_EDITS, status: true });

    expect(edited.items?.find((i) => i.type === "update_project")?.fields).toEqual({ Status: "Done" });
    expect(edited.items?.filter((i) => i.type !== "update_project")).toEqual(
      computed.items?.filter((i) => i.type !== "update_project"),
    );
  });
});
