import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Where a pushed Lab 24 stage event lands, and the two-event push (client/src/labs/sims/lab24/funnel-state.ts and
 * funnel-view.ts): the target, who is told and the Project status for each of the seven fixture events, who reviews and why, the
 * agent's proposed writes, and that when two events land in one push only the newest is routed. The save, tamper, guard and
 * finish decisions are lab24-funnel.test.ts's.
 */

const here = dirname(fileURLToPath(import.meta.url));
const sims = resolve(here, "../../client/src/labs/sims/lab24");

interface State {
  stage: string;
  replay: boolean;
  sent: "none" | "local" | "pushed";
  verdict: "unchecked" | "rejected" | "passed";
  [key: string]: unknown;
}

type Action =
  | { type: "choose"; stage: string }
  | { type: "replay"; on: boolean }
  | { type: "save" }
  | { type: "push" };

interface FunnelModule {
  STAGES: readonly string[];
  initialFunnel: State;
  funnelReducer: (state: State, action: Action) => State;
  previousOf: (stage: string) => { stage: string } | undefined;
  pushedEvents: (state: State) => readonly { stage: string }[];
}

interface Pushed {
  routed: { stage: string };
  skipped: readonly { stage: string; notify: string; status: string }[];
  summary: string;
  reviewers: string;
  reviewersWhy: string;
  rows: readonly { kind: string; value: string; changed: boolean }[];
  comment: string;
  preview: unknown;
}

interface View {
  nodes: readonly { id: string; mark: string; status: string }[];
  message: string;
  pushed: Pushed | undefined;
}

interface ViewModule {
  viewOf: (state: State) => View;
}

let funnel: FunnelModule;
let views: ViewModule;

beforeAll(async () => {
  funnel = await vi.importActual<FunnelModule>(resolve(sims, "funnel-state.ts"));
  views = await vi.importActual<ViewModule>(resolve(sims, "funnel-view.ts"));
});

const play = (...actions: Action[]): State => actions.reduce(funnel.funnelReducer, funnel.initialFunnel);
const viewOf = (...actions: Action[]): View => views.viewOf(play(...actions));
const pushedOf = (...actions: Action[]): Pushed => {
  const pushed = viewOf(...actions).pushed;
  if (!pushed) throw new Error("expected a pushed view");
  return pushed;
};
const push = (stage: string): Action[] => [{ type: "choose", stage }, { type: "push" }];

describe("push: where the hand-off lands", () => {
  const summaries: ReadonlyArray<[string, string]> = [
    ["epic", "Issue #101 → Avery / Epic review"],
    ["feature-spec", "PR #42 → Blake / Spec review"],
    ["plan", "PR #42 → Blake / Plan review"],
    ["story-tasks", "PR #42 → Blake / Tasks review"],
    ["implement", "PR #42 → Casey / QA review"],
    ["qa-review", "PR #42 → Casey / QA verdict"],
    ["rework", "PR #42 → Dana / Rework"],
  ];

  it.each(summaries)("push.%s.landsAt", (stage, summary) => {
    expect(pushedOf(...push(stage)).summary).toBe(summary);
  });

  it("push.epic.isAnIssueWithNoReviewers", () => {
    const pushed = pushedOf(...push("epic"));

    expect(pushed.reviewers).toBe("none");
    expect(pushed.reviewersWhy).toBe("an issue has no reviewers");
  });

  it("push.storyTasks.requestsDanaAndLeavesTheActorBlakeOut", () => {
    const pushed = pushedOf(...push("story-tasks"));

    expect(pushed.reviewers).toBe("Dana (dana-dev)");
    expect(pushed.reviewersWhy).toBe("Blake (blake-lead) is the actor, so left out");
  });

  const reviewerCases: ReadonlyArray<[string, string, string]> = [
    ["feature-spec", "Blake (blake-lead)", "from CODEOWNERS, last matching rule"],
    ["plan", "none", "Blake (blake-lead) is the actor, so left out"],
    ["implement", "none", "no single artifact, so CODEOWNERS has nothing to match"],
    ["qa-review", "none", "Casey (casey-qa) is the actor, so left out"],
    ["rework", "Blake (blake-lead), Dana (dana-dev)", "from CODEOWNERS, last matching rule"],
  ];

  it.each(reviewerCases)("push.%s.reviewersAre", (stage, list, why) => {
    const pushed = pushedOf(...push(stage));

    expect(pushed.reviewers).toBe(list);
    expect(pushed.reviewersWhy).toBe(why);
  });

  it("push.theNodes.areReachedThroughTheRouteAndTheGuardIsNotRunYet", () => {
    const view = viewOf(...push("story-tasks"));

    expect(view.nodes.map((n) => [n.id, n.mark, n.status])).toEqual([
      ["local", "reached", "saved"],
      ["pushed", "reached", "pushed"],
      ["route", "reached", "computed"],
      ["writes", "reached", "as computed"],
      ["guard", "waiting", "not run yet"],
      ["preview", "waiting", "waits for the guard"],
    ]);
    expect(view.message).toBe("Pushed. PR #42 → Blake / Tasks review.");
  });

  it("push.theProposedWrites.listAssignReviewProjectAndCommentWithSampleWording", () => {
    const pushed = pushedOf(...push("story-tasks"));

    expect(pushed.rows).toEqual([
      { kind: "assign-to-user", value: "Blake (blake-lead)", changed: false },
      { kind: "add-reviewer", value: "Dana (dana-dev)", changed: false },
      { kind: "update-project", value: "Status: Tasks review", changed: false },
      { kind: "add-comment", value: "sample wording, not live AI", changed: false },
    ]);
    expect(pushed.comment).toContain("@blake-lead");
    expect(pushed.comment).toContain("correlation_key: 001-enrollment-cap/story-tasks/-/3f9a2c1e");
  });

  it("push.thePreview.isAbsentUntilTheGuardPasses", () => {
    expect(pushedOf(...push("epic")).preview).toBeUndefined();
  });

  it("push.theRework.keepsTheFixturesTaskKeyNotTheFiguresImplementT016", () => {
    const pushed = pushedOf(...push("rework"));

    expect(pushed.comment).toContain("correlation_key: 001-enrollment-cap/rework/T016/3f9a2c1e");
    expect(pushed.comment).not.toContain("implement/T016");
  });
});

describe("two stage events in one push: only the newest is routed", () => {
  it("replay.storyTasksWithPlan.routesStoryTasksAndPassesOverPlan", () => {
    const pushed = pushedOf({ type: "choose", stage: "story-tasks" }, { type: "replay", on: true }, { type: "push" });

    expect(pushed.routed.stage).toBe("story-tasks");
    expect(pushed.summary).toBe("PR #42 → Blake / Tasks review");
    expect(pushed.skipped).toEqual([{ stage: "plan", notify: "blake-lead", status: "Plan review" }]);
  });

  it("replay.theMessage.saysOnlyTheNewestWasRouted", () => {
    const view = viewOf({ type: "choose", stage: "rework" }, { type: "replay", on: true }, { type: "push" });

    expect(view.message).toBe(
      "Pushed. PR #42 → Dana / Rework. Only the newest event was routed; qa-review was passed over.",
    );
    expect(view.pushed?.skipped).toEqual([{ stage: "qa-review", notify: "casey-qa", status: "QA verdict" }]);
  });

  it("replay.everyStageWithAnEarlierEvent.routesTheChosenOneAndSkipsTheOneBefore", () => {
    for (const stage of funnel.STAGES.slice(1)) {
      const before = funnel.previousOf(stage)?.stage;
      const pushed = pushedOf({ type: "choose", stage }, { type: "replay", on: true }, { type: "push" });

      expect(pushed.routed.stage, stage).toBe(stage);
      expect(pushed.skipped.map((s) => s.stage), stage).toEqual([before]);
    }
  });

  it("replay.aSinglePush.passesNothingOver", () => {
    expect(pushedOf(...push("story-tasks")).skipped).toEqual([]);
  });

  it("replay.theFirstStage.hasNoEarlierEventSoTheToggleDoesNothing", () => {
    const state = play({ type: "replay", on: true });

    expect(state.replay).toBe(false);
    expect(funnel.previousOf("epic")).toBeUndefined();
  });

  it("replay.choosingTheFirstStageWhileTwoAreSelected.fallsBackToOne", () => {
    const state = play({ type: "choose", stage: "plan" }, { type: "replay", on: true }, { type: "choose", stage: "epic" });

    expect(state).toMatchObject({ stage: "epic", replay: false });
  });

  it("replay.turningItOnAfterAPush.startsANewRunSoThePushIsRedone", () => {
    const state = play(...push("plan"), { type: "replay", on: true });

    expect(state).toMatchObject({ replay: true, sent: "none", verdict: "unchecked" });
  });

  it("pushedEvents.twoEvents.areTheEarlierThenTheChosen", () => {
    const state = play({ type: "choose", stage: "implement" }, { type: "replay", on: true });

    expect(funnel.pushedEvents(state).map((event) => event.stage)).toEqual(["story-tasks", "implement"]);
  });
});
