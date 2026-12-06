import { describe, expect, it } from "vitest";
import { DATASET, FEATURE, QA_KEY, type Dataset } from "../../client/src/labs/sims/lab25/fixture.js";
import {
  clockOf,
  countsForKey,
  dayOf,
  gateLogsFor,
  keysOf,
  provenance,
  revisionOf,
  shortKey,
  stepAttempts,
  verifiedProvenance,
  whenOf,
} from "../../client/src/labs/sims/lab25/provenance.js";

/**
 * The provenance query over feature 001, and what the console reads off it: the union timeline in time order, the QA story the
 * lab teaches (a reject on one revision of qa-review.md, an implementation rework, an approval on a later one), the sessions that
 * turn into unjoined telemetry when the span key is hidden, and the run log's `paused` that proves no verdict.
 */

const REWORK_KEY = "001-enrollment-cap/rework/T013/3f9a2c1e";
const rows = () => provenance(DATASET, FEATURE);
const verified = () => verifiedProvenance(DATASET, FEATURE);
const detailOf = (list: readonly { Detail: string }[]): string[] => list.map((row) => row.Detail);

describe("the union timeline", () => {
  it("timeline.feature001.has24RecordsElevenStageFiveApprovalsAndEightSessionGroups", () => {
    const kinds = rows().map((row) => row.Kind);

    expect(["stage", "approval", "sessions"].map((kind) => kinds.filter((k) => k === kind).length)).toEqual([11, 5, 8]);
  });

  it("timeline.theRows.areInTimeOrder", () => {
    const times = rows().map((row) => row.Time);

    expect(times).toEqual([...times].sort());
  });

  it("timeline.twoRecordsAtTheSameInstant.areOrderedByKind", () => {
    const at = rows().filter((row) => row.Time === "2026-09-02T00:33:53.846Z");

    expect(at.map((row) => row.Kind)).toEqual(["sessions", "stage"]);
  });

  it("timeline.theQaStory.isRejectThenReworkThenApproveInTimeOrder", () => {
    const story = rows()
      .filter((row) => row.Detail.startsWith("review-qa") || row.Detail.startsWith("rework"))
      .map((row) => [row.Time, row.Kind, row.Detail]);

    expect(story).toEqual([
      ["2026-09-02T06:27:35.750Z", "approval", "review-qa reject via pr-review"],
      ["2026-09-02T06:28:35.750Z", "stage", "rework qa-review -> rework [implementation]"],
      ["2026-09-02T10:48:10.416Z", "approval", "review-qa approve via pr-review"],
    ]);
  });

  it("timeline.theRejectAndTheApprove.areCaseysOnDifferentRoundsOfTheSameKey", () => {
    const decisions = rows().filter((row) => row.Kind === "approval" && row.Detail.startsWith("review-qa"));

    expect(decisions.map((row) => [row.Who, row.CorrelationKey, row.ArtifactSha])).toEqual([
      ["casey-qa", QA_KEY, "faaa7b7b3b"],
      ["casey-qa", QA_KEY, "56972dda5f"],
    ]);
  });

  it("timeline.theReworkRecord.hasItsOwnKeyAndTheClassification", () => {
    const rework = rows().find((row) => row.Detail.startsWith("rework"));

    expect(rework?.CorrelationKey).toBe(REWORK_KEY);
  });

  it("timeline.theQaSessionsGroup.isTwoSessionsCosting3Point595AicUnderTheQaKey", () => {
    const group = rows().find((row) => row.Kind === "sessions" && row.CorrelationKey === QA_KEY);

    expect([group?.Detail, group?.BundleVersion, group?.Time]).toEqual(["2 session(s), 3.595 AIC", "1.2.0", "2026-09-02T01:36:26.495Z"]);
  });

  it("timeline.theFirstRecord.isTheEpicWithAStartTransition", () => {
    expect(rows()[0]?.Detail).toBe("advance (start) -> epic");
  });

  it("timeline.aFeatureTheFixtureDoesNotHold.hasNoRows", () => {
    expect(provenance(DATASET, "009-nothing")).toEqual([]);
  });

  it("timeline.everyRowInTheFixture.isJoinedWhileTheSpanKeyIsPresent", () => {
    expect(rows().filter((row) => !row.Joined)).toEqual([]);
  });
});

describe("hiding the span key", () => {
  const hidden = () => provenance(DATASET, FEATURE, { spanKey: false });

  it("hidden.theSessionsRows.areStillThereWithNoKeyAndMarkedUnjoined", () => {
    const sessions = hidden().filter((row) => row.Kind === "sessions");

    expect([sessions.length, sessions.filter((row) => row.Joined || row.CorrelationKey !== "")]).toEqual([8, []]);
  });

  it("hidden.theStageAndApprovalRows.areExactlyWhatTheyWere", () => {
    const durable = (list: ReturnType<typeof rows>) => list.filter((row) => row.Kind !== "sessions");

    expect(durable(hidden())).toEqual(durable(rows()));
  });

  it("hidden.theRejectAndTheApprove.stayVisible", () => {
    expect(detailOf(hidden().filter((row) => row.Kind === "approval")).filter((d) => d.startsWith("review-qa"))).toEqual([
      "review-qa reject via pr-review",
      "review-qa approve via pr-review",
    ]);
  });

  it("hidden.theRowOrder.doesNotChangeBecauseAUnjoinedRowSortsAsASessionsRow", () => {
    expect(hidden().map((row) => [row.Time, row.Kind])).toEqual(rows().map((row) => [row.Time, row.Kind]));
  });

  it("hidden.theSessionNumbers.areUnchangedBecauseItIsTheSameTelemetry", () => {
    expect(detailOf(hidden().filter((row) => row.Kind === "sessions"))).toEqual(detailOf(rows().filter((row) => row.Kind === "sessions")));
  });

  it("hidden.noSessionRow.canBeSelectedByAKey", () => {
    expect(countsForKey(hidden(), QA_KEY)).toEqual({ stage: 2, approval: 2, sessions: 0 });
  });

  it("hidden.theKeysToPickFrom.stayTheSameBecauseTheDurableRowsCarryThemAll", () => {
    expect(keysOf(hidden())).toEqual(keysOf(rows()));
  });

  it("hidden.keyedSpans.areNotTouchedByAskingForTheKeylessView", () => {
    hidden();

    expect(DATASET.CopilotSpans.filter((span) => span.CorrelationKey === "")).toEqual([]);
  });
});

describe("the check the offline CLI prints", () => {
  const stage = (sha: string) => verified().find((row) => row.Kind === "stage" && row.ArtifactSha === sha);

  it("verified.theFirstQaReviewSha.isAnEarlierRevision", () => {
    expect(stage("faaa7b7b3b")?.Verified).toBe("earlier revision");
  });

  it("verified.theLaterQaReviewSha.matchesTheWorkingTree", () => {
    expect(stage("56972dda5f")?.Verified).toBe("matches working tree");
  });

  it("verified.theRejectDecision.isOnARecordedStageArtifact", () => {
    const reject = verified().find((row) => row.Detail === "review-qa reject via pr-review");

    expect(reject?.Verified).toBe("decision on a recorded stage artifact");
  });

  it("verified.everyDecisionOfFeature001.isOnARecordedStageArtifact", () => {
    const approvals = verified().filter((row) => row.Kind === "approval");

    expect(approvals.filter((row) => row.Verified !== "decision on a recorded stage artifact")).toEqual([]);
  });

  it("verified.aStageRecordWithNoArtifact.saysNothing", () => {
    expect(verified().find((row) => row.Detail === "advance story-tasks -> implement")?.Verified).toBe("");
  });

  it("verified.aDecisionOnAShaNoStageCarries.saysThereIsNoMatchingStageArtifact", () => {
    const data: Dataset = {
      ...DATASET,
      SdlcApprovals: DATASET.SdlcApprovals.map((a) => (a.Verdict === "reject" && a.Feature === FEATURE ? { ...a, ArtifactSha: "0000000000" } : a)),
    };
    const reject = verifiedProvenance(data, FEATURE).find((row) => row.Detail === "review-qa reject via pr-review");

    expect(reject?.Verified).toBe("NO matching stage artifact");
  });

  it("verified.anArtifactThatIsNotInTheWorkingTree.saysSo", () => {
    const data: Dataset = {
      ...DATASET,
      SdlcStageEvents: DATASET.SdlcStageEvents.map((e) => (e.Artifact.endsWith("plan.md") ? { ...e, Artifact: "specs/001-enrollment-cap/gone.md" } : e)),
    };

    expect(verifiedProvenance(data, FEATURE).find((row) => row.Artifact.endsWith("gone.md"))?.Verified).toBe("not in working tree");
  });

  it("revision.theRejectRow.sharesItsStageRecordsEarlierRevision", () => {
    const list = verified();
    const reject = list.find((row) => row.Detail === "review-qa reject via pr-review");

    expect(reject && revisionOf(list, reject)).toBe("earlier revision");
  });

  it("revision.theApproveRow.isTheLatestRevision", () => {
    const list = verified();
    const approve = list.find((row) => row.Detail === "review-qa approve via pr-review");

    expect(approve && revisionOf(list, approve)).toBe("latest revision");
  });

  it("revision.aSessionsRow.hasNone", () => {
    const list = verified();
    const sessions = list.find((row) => row.Kind === "sessions");

    expect(sessions && revisionOf(list, sessions)).toBe("");
  });
});

describe("keys, counts and labels", () => {
  it("keys.feature001.has10KeysInTheOrderTheyFirstAppear", () => {
    expect(keysOf(rows()).map(shortKey)).toEqual([
      "epic",
      "feature-spec",
      "plan",
      "story-tasks",
      "implement/T011",
      "implement/T012",
      "implement/T013",
      "implement/T014",
      "qa-review",
      "rework/T013",
    ]);
  });

  it("counts.theQaKey.is2StageRecords2ApprovalsAndOneSessionsGroup", () => {
    expect(countsForKey(rows(), QA_KEY)).toEqual({ stage: 2, approval: 2, sessions: 1 });
  });

  it("counts.theReworkKey.isOneStageRecordAndOneSessionsGroup", () => {
    expect(countsForKey(rows(), REWORK_KEY)).toEqual({ stage: 1, approval: 0, sessions: 1 });
  });

  it("counts.aKeyNoRowCarries.isAllZero", () => {
    expect(countsForKey(rows(), "001-enrollment-cap/nothing/-/3f9a2c1e")).toEqual({ stage: 0, approval: 0, sessions: 0 });
  });

  it.each([
    [QA_KEY, "qa-review"],
    ["001-enrollment-cap/implement/T013/3f9a2c1e", "implement/T013"],
    [REWORK_KEY, "rework/T013"],
    ["", ""],
    ["a/b", ""],
  ])("shortKey.%s.is%s", (key, expected) => {
    expect(shortKey(key)).toBe(expected);
  });

  it("whenOf.anIsoTime.isTheMonthDayAndMinuteInUtc", () => {
    expect(whenOf("2026-09-02T06:27:35.750Z")).toBe("09-02 06:27");
  });

  it("dayOf.andClockOf.splitAnIsoTimeWithoutReadingAnyTimeZone", () => {
    expect([dayOf("2026-09-02T06:27:35.750Z"), clockOf("2026-09-02T06:27:35.750Z")]).toEqual(["09-02", "06:27"]);
  });
});

describe("the run log of 3f9a2c1e", () => {
  const reviewQa = () => stepAttempts(DATASET).filter((attempt) => attempt.StepId === "review-qa");

  it("attempts.reviewQa.isTwoAttemptsThePausedOneThenTheCompletedOne", () => {
    expect(reviewQa().map((a) => [a.Started, a.Completed, a.Status])).toEqual([
      ["2026-09-02T01:47:18.552Z", "2026-09-02T06:27:35.750Z", "paused"],
      ["2026-09-02T07:25:46.349Z", "2026-09-02T10:48:10.416Z", "completed"],
    ]);
  });

  it("attempts.thePausedOne.endsAtTheInstantOfTheRejectButSaysNothingAboutAVerdict", () => {
    const paused = reviewQa()[0];
    const reject = rows().find((row) => row.Detail === "review-qa reject via pr-review");

    expect(paused?.Completed).toBe(reject?.Time);
  });

  it("attempts.theMinutes.areTheGapBetweenStartAndCompletion", () => {
    expect(reviewQa()[1]?.Minutes).toBeCloseTo(202.4, 1);
  });

  it("attempts.aStartWithNoCompletion.isDropped", () => {
    const data: Dataset = { ...DATASET, SdlcStepLog: DATASET.SdlcStepLog.slice(0, 3) };

    expect(stepAttempts(data).map((a) => a.StepId)).toEqual(["epic"]);
  });

  it("gates.theQaKey.hasTheReviewQaGateWhichPausedOnce", () => {
    const [gate] = gateLogsFor(DATASET, QA_KEY);

    expect([gate?.gate, gate?.runId, gate?.attempts.length, gate?.paused]).toEqual(["review-qa", "3f9a2c1e", 2, true]);
  });

  it("gates.theEpicKey.hasItsGateWhichNeverPaused", () => {
    const [gate] = gateLogsFor(DATASET, "001-enrollment-cap/epic/-/3f9a2c1e");

    expect([gate?.gate, gate?.attempts.length, gate?.paused]).toEqual(["review-epic", 1, false]);
  });

  it("gates.aKeyNoDecisionWasMadeOn.hasNoGate", () => {
    expect(gateLogsFor(DATASET, "001-enrollment-cap/implement/T011/3f9a2c1e")).toEqual([]);
  });
});
