import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it, vi } from "vitest";

/**
 * The Lab 24 funnel simulation's decisions (client/src/labs/sims/lab24/funnel-state.ts) and the words it shows for them
 * (funnel-view.ts), driven as the learner would: pick a stage, save or push it, change the agent's proposal, run the guard,
 * restore. Both are pure; what the component draws from them is covered in the browser by tests/labs/studio-sim-lab24.mjs.
 */

const here = dirname(fileURLToPath(import.meta.url));
const sims = resolve(here, "../../client/src/labs/sims/lab24");

type Verdict = "unchecked" | "rejected" | "passed";

interface State {
  stage: string;
  replay: boolean;
  sent: "none" | "local" | "pushed";
  edits: { assignee: boolean; status: boolean };
  verdict: Verdict;
  rejected: boolean;
  finished: boolean;
}

type Action =
  | { type: "choose"; stage: string }
  | { type: "replay"; on: boolean }
  | { type: "save" }
  | { type: "push" }
  | { type: "alter"; field: "assignee" | "status" }
  | { type: "guard" }
  | { type: "restore" };

interface FunnelModule {
  STAGES: readonly string[];
  initialFunnel: State;
  funnelReducer: (state: State, action: Action) => State;
  previousOf: (stage: string) => { stage: string } | undefined;
  pushedEvents: (state: State) => readonly { stage: string }[];
}

interface Node {
  id: string;
  label: string;
  mark: string;
  status: string;
}

interface Pushed {
  routed: { stage: string };
  skipped: readonly { stage: string; notify: string; status: string }[];
  summary: string;
  reviewers: string;
  reviewersWhy: string;
  rows: readonly { kind: string; value: string; changed: boolean }[];
  comment: string;
  mismatches: readonly string[];
  allowedButWrong: string | undefined;
  preview: { target: string; notify: string; reviewers: string; status: string } | undefined;
}

interface View {
  nodes: readonly Node[];
  message: string;
  pushed: Pushed | undefined;
}

interface ViewModule {
  NODE_IDS: readonly string[];
  viewOf: (state: State) => View;
}

let funnel: FunnelModule;
let views: ViewModule;

beforeAll(async () => {
  funnel = await vi.importActual<FunnelModule>(resolve(sims, "funnel-state.ts"));
  views = await vi.importActual<ViewModule>(resolve(sims, "funnel-view.ts"));
});

const play = (...actions: Action[]): State =>
  actions.reduce(funnel.funnelReducer, funnel.initialFunnel);
const viewOf = (...actions: Action[]): View => views.viewOf(play(...actions));
const pushedOf = (...actions: Action[]): Pushed => {
  const pushed = viewOf(...actions).pushed;
  if (!pushed) throw new Error("expected a pushed view");
  return pushed;
};
const node = (view: View, id: string): Node => {
  const found = view.nodes.find((n) => n.id === id);
  if (!found) throw new Error(`no ${id} node`);
  return found;
};

const push = (stage: string): Action[] => [{ type: "choose", stage }, { type: "push" }];
const alter = (field: "assignee" | "status"): Action => ({ type: "alter", field });

describe("the funnel at the start", () => {
  it("initial.theFirstStageIsChosenAndNothingIsSent", () => {
    expect(funnel.initialFunnel).toMatchObject({ stage: "epic", sent: "none", verdict: "unchecked", finished: false });
  });

  it("stages.areTheSevenFixtureEventsInOrder", () => {
    expect(funnel.STAGES).toEqual(["epic", "feature-spec", "plan", "story-tasks", "implement", "qa-review", "rework"]);
  });

  it("view.beforeAnythingIsSent.hasSixWaitingNodesInTheFunnelOrderAndNoPushedView", () => {
    const view = viewOf();

    expect(view.nodes.map((n) => n.label)).toEqual([
      "Local state",
      "Pushed signal",
      "Computed route",
      "Proposed comment and writes",
      "Guard",
      "Staged preview",
    ]);
    expect(view.nodes.every((n) => n.mark === "waiting")).toBe(true);
    expect(view.pushed).toBeUndefined();
    expect(view.message).toBe("Nothing is pushed yet, so nobody knows this stage finished.");
  });
});

describe("save locally stops at the first node", () => {
  it("save.theEvent.isKeptOnTheLaptopAndEveryLaterNodeIsNotReached", () => {
    const view = viewOf({ type: "save" });

    expect(node(view, "local")).toMatchObject({ mark: "caution", status: "saved here only, stops here" });
    for (const id of ["pushed", "route", "writes", "guard", "preview"]) {
      expect(node(view, id), id).toMatchObject({ mark: "waiting", status: "not reached, never pushed" });
    }
    expect(view.pushed).toBeUndefined();
    expect(view.message).toContain("Nothing was pushed, so no workflow ran and nobody was told");
  });

  it("save.thenPush.carriesOnToTheRoute", () => {
    const view = viewOf({ type: "save" }, { type: "push" });

    expect(node(view, "local")).toMatchObject({ mark: "reached", status: "saved" });
    expect(node(view, "route").status).toBe("computed");
  });

  it("save.guardOrAlterOrRestoreBeforeAPush.doNothing", () => {
    const saved = play({ type: "save" });

    for (const action of [{ type: "guard" }, alter("assignee"), { type: "restore" }] as Action[]) {
      expect(funnel.funnelReducer(saved, action), action.type).toBe(saved);
    }
  });
});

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

describe("tampering and the guard", () => {
  it("alter.theAssignee.marksTheWriteChangedAndLeavesTheGuardUnrun", () => {
    const view = viewOf(...push("story-tasks"), alter("assignee"));

    expect(view.pushed?.rows[0]).toEqual({ kind: "assign-to-user", value: "Casey (casey-qa)", changed: true });
    expect(node(view, "writes")).toMatchObject({ mark: "caution", status: "altered" });
    expect(node(view, "guard").status).toBe("not run yet");
    expect(view.pushed?.preview).toBeUndefined();
    expect(view.message).toBe("The proposal no longer matches the route. Run the guard to see what happens.");
  });

  it("guard.aTamperedAssignee.isRejectedWithTheScriptsMessageAndThereIsNoPreview", () => {
    const view = viewOf(...push("story-tasks"), alter("assignee"), { type: "guard" });

    expect(view.pushed?.mismatches).toEqual(["route mismatch: assign_to_user: casey-qa != blake-lead"]);
    expect(view.pushed?.preview).toBeUndefined();
    expect(node(view, "guard")).toMatchObject({ mark: "refused", status: "rejected" });
    expect(node(view, "preview")).toMatchObject({ mark: "refused", status: "no preview" });
    expect(view.pushed?.allowedButWrong).toBe("casey-qa");
    expect(view.message).toBe(
      "Guard rejected the proposal: route mismatch: assign_to_user: casey-qa != blake-lead. The job fails, nothing is written and there is no preview.",
    );
  });

  it("guard.aTamperedStatus.isRejectedAndTheAllowlistIsNotInvolved", () => {
    const view = viewOf(...push("epic"), alter("status"), { type: "guard" });

    expect(view.pushed?.mismatches).toEqual(["route mismatch: update_project: status Done != Epic review"]);
    expect(view.pushed?.allowedButWrong).toBeUndefined();
    expect(view.pushed?.rows.find((row) => row.kind === "update-project")).toMatchObject({
      value: "Status: Done",
      changed: true,
    });
  });

  it("guard.theUntamperedProposal.passesAndStagesAPreviewWithEachPartOfTheHandOffInItsOwnField", () => {
    const view = viewOf(...push("story-tasks"), { type: "guard" });

    expect(view.pushed?.preview).toEqual({
      target: "PR #42",
      notify: "Blake (blake-lead) · Pull request",
      reviewers: "Dana (dana-dev)",
      status: "Tasks review",
    });
    expect(node(view, "guard")).toMatchObject({ mark: "allowed", status: "passed" });
    expect(node(view, "preview")).toMatchObject({ mark: "allowed", status: "staged, nothing applied" });
    expect(view.message).toBe("Guard passed. Staged preview: nothing applied.");
  });

  it("restore.afterARejection.sendsTheComputedProposalBackThroughTheGuardAndStagesThePreview", () => {
    const state = play(...push("story-tasks"), alter("assignee"), { type: "guard" }, { type: "restore" });
    const view = views.viewOf(state);

    expect(state.edits).toEqual({ assignee: false, status: false });
    expect(state.verdict).toBe("passed");
    expect(view.pushed?.preview?.status).toBe("Tasks review");
    expect(view.pushed?.mismatches).toEqual([]);
    expect(view.pushed?.rows[0]?.changed).toBe(false);
    expect(view.message).toContain("Staged preview: nothing applied.");
  });

  it("restore.beforeTheGuardHasRun.clearsTheChangesAndLeavesTheGuardUnrun", () => {
    const state = play(...push("story-tasks"), alter("assignee"), { type: "restore" });

    expect(state.edits).toEqual({ assignee: false, status: false });
    expect(state.verdict).toBe("unchecked");
    expect(state.finished).toBe(false);
  });

  it("restore.withNothingChanged.isANoop", () => {
    const pushed = play(...push("epic"));

    expect(funnel.funnelReducer(pushed, { type: "restore" })).toBe(pushed);
  });

  it("alter.thenAlterAgain.putsTheValueBack", () => {
    const state = play(...push("epic"), alter("assignee"), alter("assignee"));

    expect(state.edits.assignee).toBe(false);
    expect(state.verdict).toBe("unchecked");
  });

  it("alter.afterAPass.takesThePreviewAwayUntilTheGuardRunsAgain", () => {
    const state = play(...push("epic"), { type: "guard" }, alter("status"));

    expect(state.verdict).toBe("unchecked");
    expect(views.viewOf(state).pushed?.preview).toBeUndefined();
  });

  it("guard.bothValuesChanged.reportsBothMismatches", () => {
    const view = viewOf(...push("story-tasks"), alter("assignee"), alter("status"), { type: "guard" });

    expect(view.pushed?.mismatches).toHaveLength(2);
  });
});

describe("finishing the step: see a rejection, then a staged preview", () => {
  it("finished.rejectThenRestore.isTrue", () => {
    expect(play(...push("story-tasks"), alter("assignee"), { type: "guard" }, { type: "restore" }).finished).toBe(true);
    expect(
      views.viewOf(play(...push("epic"), alter("status"), { type: "guard" }, { type: "restore" })).message,
    ).toBe(
      "Guard passed the restored proposal. Staged preview: nothing applied. You saw the guard reject a tampered route and accept the real one.",
    );
  });

  it("finished.rejectThenUndoTheChangeByHandThenRunTheGuard.isTrue", () => {
    const state = play(...push("epic"), alter("assignee"), { type: "guard" }, alter("assignee"), { type: "guard" });

    expect(state.verdict).toBe("passed");
    expect(state.finished).toBe(true);
  });

  it("finished.aPreviewWithoutEverSeeingARejection.isFalse", () => {
    expect(play(...push("epic"), { type: "guard" }).finished).toBe(false);
  });

  it("finished.aRejectionAloneOrAnAlterationAlone.isFalse", () => {
    expect(play(...push("epic"), alter("assignee"), { type: "guard" }).finished).toBe(false);
    expect(play(...push("epic"), alter("assignee")).finished).toBe(false);
  });

  it("finished.aRejectionInOnePushThenAPassInAnother.isFalse", () => {
    const state = play(
      ...push("epic"),
      alter("assignee"),
      { type: "guard" },
      ...push("rework"),
      { type: "guard" },
    );

    expect(state.verdict).toBe("passed");
    expect(state.finished).toBe(false);
  });

  it("finished.onceTrue.survivesAnotherStageAndAnotherPush", () => {
    const state = play(
      ...push("epic"),
      alter("assignee"),
      { type: "guard" },
      { type: "restore" },
      ...push("story-tasks"),
    );

    expect(state.finished).toBe(true);
    expect(state.verdict).toBe("unchecked");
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

describe("choosing a stage", () => {
  it("choose.anotherStage.startsAFreshRunButKeepsWhatTheLearnerFinished", () => {
    const finished = play(...push("epic"), alter("assignee"), { type: "guard" }, { type: "restore" });

    const next = funnel.funnelReducer(finished, { type: "choose", stage: "plan" });

    expect(next).toMatchObject({ stage: "plan", sent: "none", verdict: "unchecked", rejected: false, finished: true });
  });

  it("choose.theStageAlreadyChosen.isANoopSoARunIsNotThrownAway", () => {
    const pushed = play(...push("plan"));

    expect(funnel.funnelReducer(pushed, { type: "choose", stage: "plan" })).toBe(pushed);
  });

  it("choose.anUnknownStage.isIgnored", () => {
    const state = play();

    expect(funnel.funnelReducer(state, { type: "choose", stage: "deploy" })).toBe(state);
  });
});
