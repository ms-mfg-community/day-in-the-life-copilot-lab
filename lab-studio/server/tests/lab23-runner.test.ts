import { describe, expect, it } from "vitest";
import {
  RUN_ID,
  RUN_INPUT,
  STATE_FILE,
  STEPS,
} from "../../client/src/labs/sims/lab23/fixture.js";
import {
  canAnswer,
  canNext,
  canResume,
  canWork,
  currentStep,
  initialState,
  movesFocus,
  reduce,
  stepState,
  viewOf,
  type RunnerAction,
  type RunnerState,
} from "../../client/src/labs/sims/lab23/runner.js";
import {
  diffRows,
  qaView,
  stateObject,
  stateText,
} from "../../client/src/labs/sims/lab23/run-state.js";

/**
 * Lab 23's workflow runner: the pure state machine behind the browser rehearsal of the ten-step overlaid workflow.
 * The component only renders what these functions decide, so every acceptance criterion in the spec is proven here
 * first and driven again in a real browser by tests/labs/studio-sim-lab23.mjs. The fixture parity test
 * (lab23-fixture-parity.test.ts) holds the projection in fixture.ts to the real fixtures.
 */

const next: RunnerAction = { type: "next" };
const approve: RunnerAction = { type: "answer", choice: "approve" };
const reject: RunnerAction = { type: "answer", choice: "reject" };
const resume: RunnerAction = { type: "resume" };
const fix: RunnerAction = { type: "fix" };
const refreshQa: RunnerAction = { type: "refresh-qa" };

const play = (...actions: readonly RunnerAction[]): RunnerState =>
  actions.reduce(reduce, initialState());

/** Epic, then the three gates approved, then tasks, implement and qa-review: the run stands at review-qa, unanswered. */
const TO_REVIEW_QA: readonly RunnerAction[] = [
  next, approve, next, approve, next, approve, next, next, next,
];

const atReviewQa = (): RunnerState => play(...TO_REVIEW_QA);
const parkedAtReviewQa = (): RunnerState => play(...TO_REVIEW_QA, reject);

const stepIds = STEPS.map((step) => step.id);

describe("the ten steps the runner walks", () => {
  it("steps.resolvedOrder.isTheTenOverlaidStepsInOrder", () => {
    expect(stepIds).toEqual([
      "epic",
      "review-epic",
      "specify",
      "review-spec",
      "plan",
      "review-plan",
      "tasks",
      "implement",
      "qa-review",
      "review-qa",
    ]);
  });

  it("steps.gates.areTheFourTheRunnerStopsAt", () => {
    const gates = STEPS.filter((step) => step.kind === "gate").map((step) => step.id);

    expect(gates).toEqual(["review-epic", "review-spec", "review-plan", "review-qa"]);
  });

  it("steps.overlayGates.declareRetryAndBaseGatesUseTheDocumentedAbortDefault", () => {
    const policies = STEPS.flatMap((step) =>
      step.kind === "gate"
        ? [`${step.id}:${step.layer}:${step.gate.onReject}:${step.gate.policy}`]
        : [],
    );

    expect(policies).toEqual([
      "review-epic:overlay:retry:declared",
      "review-spec:base:abort:default",
      "review-plan:base:abort:default",
      "review-qa:overlay:retry:declared",
    ]);
  });

  it("run.identity.isTheCapturedRunAndTheEnrollmentCapInput", () => {
    expect(RUN_ID).toBe("7996baf9");
    expect(RUN_INPUT).toBe("Cap course enrollment at the course capacity");
    expect(STATE_FILE).toBe(".specify/workflows/runs/7996baf9/state.json");
  });
});

describe("running the workflow one step at a time", () => {
  it("initialState.beforeAnyClick.hasNoRunAndOffersOnlyRunNextStep", () => {
    const state = initialState();

    expect(state.started).toBe(false);
    expect(viewOf(state)).toBeNull();
    expect(stateText(state)).toBeNull();
    expect([canNext(state), canAnswer(state), canResume(state), canWork(state)]).toEqual([
      true,
      false,
      false,
      false,
    ]);
  });

  it("next.theFirstClick.startsTheRunRunsEpicAndStopsAtReviewEpic", () => {
    const state = play(next);

    expect(state.started).toBe(true);
    expect(viewOf(state)).toEqual({
      status: "running",
      stepId: "review-epic",
      stepIndex: 1,
      choice: "none",
    });
    expect([canNext(state), canAnswer(state)]).toEqual([false, true]);
    expect(state.notice).toContain("epic");
    expect(state.notice).toContain("review-epic");
  });

  it("next.whileAGateIsWaiting.doesNothing", () => {
    const state = play(next);

    expect(reduce(state, next)).toBe(state);
  });

  it("next.betweenTheGates.stopsAtEachOfTheFourInOrder", () => {
    const stops: string[] = [];
    let state = initialState();
    for (const action of [
      next, approve, next, approve, next, approve, next, next, next,
    ] as const) {
      state = reduce(state, action);
      if (canAnswer(state)) stops.push(currentStep(state).id);
    }

    expect(stops).toEqual(["review-epic", "review-spec", "review-plan", "review-qa"]);
  });

  it("answer.approve.recordsTheChoiceAndMovesToTheNextStep", () => {
    const state = play(next, approve);

    expect(viewOf(state)).toEqual({
      status: "running",
      stepId: "specify",
      stepIndex: 2,
      choice: "approve (review-epic)",
    });
    expect(canNext(state)).toBe(true);
  });

  it("answer.withNoGateWaiting.doesNothing", () => {
    const fresh = initialState();
    const midway = play(next, approve);

    expect(reduce(fresh, approve)).toBe(fresh);
    expect(reduce(midway, reject)).toBe(midway);
  });

  it("stepState.walkingTheRun.labelsDoneCurrentAndPendingSteps", () => {
    const state = play(next, approve, next);

    expect(STEPS.map((_step, i) => stepState(state, i))).toEqual([
      "done",
      "done",
      "done",
      "asking",
      "pending",
      "pending",
      "pending",
      "pending",
      "pending",
      "pending",
    ]);
    expect(stepState(initialState(), 0)).toBe("next");
    expect(stepState(initialState(), 1)).toBe("pending");
  });
});

describe("rejecting a gate", () => {
  it("answer.rejectAtReviewEpic.parksTheRunThereAndDoesNotSkipIt", () => {
    const state = play(next, reject);

    expect(viewOf(state)).toEqual({
      status: "paused",
      stepId: "review-epic",
      stepIndex: 1,
      choice: "reject (review-epic)",
    });
    expect(canNext(state)).toBe(false);
    expect(canAnswer(state)).toBe(false);
    expect(canResume(state)).toBe(true);
    expect(stepState(state, 1)).toBe("paused");
    expect(stepState(state, 2)).toBe("pending");
  });

  it("answer.rejectAtABaseGate.failsTheRunBecauseTheDefaultIsAbort", () => {
    const state = play(next, approve, next, reject);

    expect(viewOf(state)).toEqual({
      status: "failed",
      stepId: "review-spec",
      stepIndex: 3,
      choice: "reject (review-spec)",
    });
    expect(state.error).toContain("review-spec");
    expect(state.error).toContain("abort");
    expect([canNext(state), canAnswer(state), canResume(state)]).toEqual([false, false, false]);
    expect(stepState(state, 3)).toBe("failed");
  });

  it("answer.approveTheFirstThreeGatesThenRejectReviewQa.parksTheRunWithChoiceReject", () => {
    const state = parkedAtReviewQa();
    const written = stateObject(state);

    expect(viewOf(state)).toEqual({
      status: "paused",
      stepId: "review-qa",
      stepIndex: 9,
      choice: "reject (review-qa)",
    });
    expect(written).toMatchObject({
      run_id: "7996baf9",
      status: "paused",
      current_step_index: 9,
      current_step_id: "review-qa",
      error: null,
    });
    expect(stateText(state)).toContain('"choice": "reject"');
    expect(stateText(state)).toContain('"status": "paused"');
  });
});

describe("work outside the run", () => {
  it("work.beforeQaHasRun.isNotOffered", () => {
    expect(canWork(initialState())).toBe(false);
    expect(canWork(play(next, approve, next, approve))).toBe(false);
    expect(reduce(initialState(), fix)).toEqual(initialState());
  });

  it("qaView.whenQaFirstRuns.showsARejectWithUnmetAndUnverifiedEvidence", () => {
    const qa = qaView(atReviewQa());

    expect(qa?.run).toBe(1);
    expect(qa?.verdict).toBe("reject");
    expect(qa?.counts).toEqual({ met: 1, partial: 0, unmet: 1, unverified: 1 });
    expect(qa?.criteria.filter((c) => c.result === "unmet")).toHaveLength(1);
    expect(qa?.criteria.filter((c) => c.result === "unverified")).toHaveLength(1);
    expect(qa?.stale).toBe(false);
    expect(qaView(initialState())).toBeNull();
  });

  it("fixThenRefresh.afterTheRejection.changesTheQaArtifactAndNotTheRunPosition", () => {
    const parked = parkedAtReviewQa();
    const fixedAndRefreshed = reduce(reduce(parked, fix), refreshQa);

    expect(qaView(fixedAndRefreshed)?.verdict).toBe("approve");
    expect(qaView(fixedAndRefreshed)?.counts).toEqual({ met: 3, partial: 0, unmet: 0, unverified: 0 });
    expect(qaView(fixedAndRefreshed)?.run).toBe(2);
    expect(viewOf(fixedAndRefreshed)).toEqual(viewOf(parked));
    expect(stateText(fixedAndRefreshed)).toBe(stateText(parked));
    expect(qaView(parked)?.verdict).toBe("reject");
  });

  it("fix.withoutRefreshingQa.leavesTheArtifactStaleAndSaysSo", () => {
    const fixedOnly = reduce(parkedAtReviewQa(), fix);

    expect(qaView(fixedOnly)?.verdict).toBe("reject");
    expect(qaView(fixedOnly)?.stale).toBe(true);
    expect(fixedOnly.notice).toContain("qa-review.md");
  });

  it("refreshQa.beforeTheFix.showsTheSameEvidenceAgainAsANewQaRun", () => {
    const parked = parkedAtReviewQa();
    const refreshed = reduce(parked, refreshQa);

    expect(qaView(refreshed)?.verdict).toBe("reject");
    expect(qaView(refreshed)?.criteria).toEqual(qaView(parked)?.criteria);
    expect(qaView(refreshed)?.run).toBe(2);
    expect(refreshed.notice).toContain("same");
  });

  it("fix.appliedTwice.isIdempotent", () => {
    const once = reduce(parkedAtReviewQa(), fix);

    expect(reduce(once, fix)).toBe(once);
  });

  it("work.afterTheRunCompletes.isNoLongerOffered", () => {
    const done = play(...TO_REVIEW_QA, approve);

    expect(done.status).toBe("completed");
    expect(canWork(done)).toBe(false);
    expect(reduce(done, fix)).toBe(done);
    expect(reduce(done, refreshQa)).toBe(done);
  });
});

describe("resuming the rejected run", () => {
  it("resume.afterTheFix.asksTheSameGateAgainAndNeverApprovesForTheLearner", () => {
    const fixed = reduce(reduce(parkedAtReviewQa(), fix), refreshQa);

    const resumed = reduce(fixed, resume);

    expect(viewOf(resumed)).toMatchObject({ status: "running", stepId: "review-qa", stepIndex: 9 });
    expect(canAnswer(resumed)).toBe(true);
    expect(resumed.status).not.toBe("completed");
    expect(stateObject(resumed).step_results).toEqual({
      "review-epic": { output: { choice: "approve" } },
      "review-spec": { output: { choice: "approve" } },
      "review-plan": { output: { choice: "approve" } },
      "review-qa": { output: { choice: "reject" } },
    });
    expect(resumed.notice).toContain("review-qa");
  });

  it("resume.beforeTheFix.isAllowedAndShowsTheUnchangedEvidence", () => {
    const parked = parkedAtReviewQa();

    const early = reduce(parked, resume);

    expect(canAnswer(early)).toBe(true);
    expect(qaView(early)).toEqual(qaView(parked));
    expect(viewOf(early)).toMatchObject({ stepId: "review-qa", stepIndex: 9 });
  });

  it("resume.thenRejectAgain.reParksTheRunOnTheSameGate", () => {
    const again = play(...TO_REVIEW_QA, reject, resume, reject);

    expect(viewOf(again)).toEqual({
      status: "paused",
      stepId: "review-qa",
      stepIndex: 9,
      choice: "reject (review-qa)",
    });
    expect(canResume(again)).toBe(true);
  });

  it("resume.thenApprove.completesTheRunInTheVirtualState", () => {
    const done = play(...TO_REVIEW_QA, reject, fix, refreshQa, resume, approve);

    expect(done.status).toBe("completed");
    expect(JSON.parse(stateText(done) ?? "{}")).toMatchObject({
      run_id: "7996baf9",
      status: "completed",
      current_step_id: "review-qa",
      current_step_index: 9,
      error: null,
    });
    expect(stateText(done)).toContain('"choice": "approve"');
    expect(stepState(done, 9)).toBe("done");
    expect([canNext(done), canAnswer(done), canResume(done)]).toEqual([false, false, false]);
  });

  it("answer.approveOverAStaleRejectVerdict.isAllowedAndSaysTheGateDoesNotReadTheFile", () => {
    const done = play(...TO_REVIEW_QA, reject, resume, approve);

    expect(done.status).toBe("completed");
    expect(done.notice).toContain("qa-review.md");
  });

  it("resume.whenTheRunIsNotPaused.doesNothing", () => {
    const open = atReviewQa();

    expect(reduce(initialState(), resume)).toEqual(initialState());
    expect(reduce(open, resume)).toBe(open);
  });
});

describe("the virtual state.json and its diff", () => {
  it("stateText.listsTheRunFieldsTheLabWatchesAndIsValidJson", () => {
    const text = stateText(parkedAtReviewQa());

    expect(text).not.toBeNull();
    const parsed: unknown = JSON.parse(text ?? "");
    expect(parsed).toEqual(stateObject(parkedAtReviewQa()));
    expect(Object.keys(parsed as object)).toEqual([
      "run_id",
      "status",
      "current_step_index",
      "current_step_id",
      "step_results",
      "error",
    ]);
  });

  it("stateText.everyStateTheRunnerCanReach.isValidJsonThatMatchesTheObject", () => {
    for (const actions of [
      [next],
      [next, approve],
      [next, reject],
      [next, approve, next, reject],
      [...TO_REVIEW_QA],
      [...TO_REVIEW_QA, reject],
      [...TO_REVIEW_QA, reject, resume, approve],
    ]) {
      const state = play(...actions);

      expect(JSON.parse(stateText(state) ?? ""), actions.map((a) => a.type).join(">")).toEqual(
        stateObject(state),
      );
    }
  });

  it("stateText.aFailedRun.carriesTheErrorAndNoLaterStep", () => {
    const failed = play(next, approve, next, reject);

    expect(stateObject(failed).error).toContain("review-spec");
    expect(stateObject(failed).current_step_id).toBe("review-spec");
    expect(Object.keys(stateObject(failed).step_results)).toEqual(["review-epic", "review-spec"]);
  });

  it("diffRows.rejectAtReviewQa.changesStatusAndChoiceButNotThePosition", () => {
    const before = atReviewQa();
    const after = reduce(before, reject);

    expect(diffRows(after.previous, viewOf(after))).toEqual([
      { field: "status", before: "running", after: "paused", changed: true },
      { field: "current_step_id", before: "review-qa", after: "review-qa", changed: false },
      { field: "current_step_index", before: "9", after: "9", changed: false },
      { field: "choice", before: "approve (review-plan)", after: "reject (review-qa)", changed: true },
    ]);
  });

  it("diffRows.applyingTheFixAndRefreshingQa.changesNothingInStateJson", () => {
    const fixed = reduce(parkedAtReviewQa(), fix);
    const refreshed = reduce(fixed, refreshQa);

    for (const state of [fixed, refreshed]) {
      expect(diffRows(state.previous, viewOf(state)).filter((row) => row.changed)).toEqual([]);
    }
  });

  it("diffRows.resume.changesStatusOnlyAndKeepsTheLastChoiceUntilTheGateIsAnswered", () => {
    const parked = parkedAtReviewQa();
    const resumed = reduce(parked, resume);

    expect(diffRows(resumed.previous, viewOf(resumed))).toEqual([
      { field: "status", before: "paused", after: "running", changed: true },
      { field: "current_step_id", before: "review-qa", after: "review-qa", changed: false },
      { field: "current_step_index", before: "9", after: "9", changed: false },
      { field: "choice", before: "reject (review-qa)", after: "reject (review-qa)", changed: false },
    ]);
  });

  it("diffRows.theFirstClick.comesFromNoFileAtAll", () => {
    const first = play(next);

    expect(diffRows(first.previous, viewOf(first))).toEqual([
      { field: "status", before: "—", after: "running", changed: true },
      { field: "current_step_id", before: "—", after: "review-epic", changed: true },
      { field: "current_step_index", before: "—", after: "1", changed: true },
      { field: "choice", before: "—", after: "none", changed: true },
    ]);
  });
});

describe("the reducer", () => {
  const freeze = <T extends object>(value: T): T => {
    for (const inner of Object.values(value)) {
      if (inner !== null && typeof inner === "object") freeze(inner);
    }
    return Object.freeze(value);
  };

  it("movesFocus.onlyTheActionsThatChangeTheDecisionPoint.moveKeyboardFocus", () => {
    // Run, answer and resume change what the learner must do next, so focus follows. The work outside the run does not:
    // the learner pressed one of its buttons and is about to press the other, so focus stays where they left it.
    expect([next, approve, reject, resume].map(movesFocus)).toEqual([true, true, true, true]);
    expect([fix, refreshQa].map(movesFocus)).toEqual([false, false]);
  });

  it("reduce.everyAction.returnsANewStateAndNeverMutatesTheOldOne", () => {
    let state = freeze(initialState());
    for (const action of [...TO_REVIEW_QA, reject, fix, refreshQa, resume, approve]) {
      const after = reduce(state, action);
      expect(after).not.toBe(state);
      state = freeze(after);
    }

    expect(state.status).toBe("completed");
  });

  it("reduce.eachAcceptedAction.countsOnceSoTheViewCanTellAnActionHappened", () => {
    const states = [initialState()];
    for (const action of [next, approve, next]) {
      states.push(reduce(states[states.length - 1] ?? initialState(), action));
    }

    expect(states.map((state) => state.seq)).toEqual([0, 1, 2, 3]);
  });
});
