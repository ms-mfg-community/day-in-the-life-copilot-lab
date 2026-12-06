import { describe, expect, it } from "vitest";
import { DATASET, QA_KEY, type Dataset } from "../../client/src/labs/sims/lab25/fixture.js";
import {
  announceHide,
  announceKey,
  announceRun,
  announceSum,
  announcementFor,
  attemptsText,
  countsText,
  evidenceFor,
  explainSum,
  formatAic,
  formatOvercount,
  formatRate,
  initialState,
  qaLine,
  reduce,
  resultFor,
  type Action,
  type ConsoleState,
  type CostResult,
  type ProvenanceResult,
  type RejectResult,
} from "../../client/src/labs/sims/lab25/console-state.js";
import { contribution, isRoot } from "../../client/src/labs/sims/lab25/queries.js";

/**
 * The console's state and what it says, as pure functions: how each control changes the state, the rows each preset returns for it,
 * the evidence beside a highlighted key, and every sentence the live region speaks. The components only render these.
 */

const play = (...actions: readonly Action[]): ConsoleState => actions.reduce(reduce, initialState);
const RUN: Action = { type: "run" };
const preset = (id: "cost-double-count" | "provenance" | "reject-rate" | "cost-per-task"): Action => ({ type: "preset", preset: id });
const provenanceOf = (state: ConsoleState): ProvenanceResult => resultFor("provenance", state) as ProvenanceResult;

describe("how the controls change the state", () => {
  it("initial.theConsole.opensOnCostDoubleCountWithNothingRun", () => {
    expect(initialState).toEqual({ preset: "cost-double-count", ran: null, sum: "root", key: null, spanKeyHidden: false });
  });

  it("run.thePresetInView.isTheOneWhoseRowsShow", () => {
    expect(play(preset("provenance"), RUN).ran).toBe("provenance");
  });

  it("preset.pickingAnotherAfterARun.clearsTheRowsUntilItIsRun", () => {
    expect(play(RUN, preset("reject-rate")).ran).toBeNull();
  });

  it("preset.pickingTheSameOneAgain.keepsItsRows", () => {
    expect(play(RUN, preset("cost-double-count")).ran).toBe("cost-double-count");
  });

  it("preset.comingBackToTheOneThatWasRun.stillNeedsARunBecauseTheRowsWereCleared", () => {
    expect(play(RUN, preset("provenance"), preset("cost-double-count")).ran).toBeNull();
  });

  it("sum.aSwitch.setsTheModeAndTouchesNothingElse", () => {
    expect(play(RUN, { type: "sum", mode: "all" })).toEqual({ ...play(RUN), sum: "all" });
  });

  it("key.aKey.isHighlighted", () => {
    expect(play({ type: "key", key: QA_KEY }).key).toBe(QA_KEY);
  });

  it("key.theSameKeyAgain.clearsTheHighlight", () => {
    expect(play({ type: "key", key: QA_KEY }, { type: "key", key: QA_KEY }).key).toBeNull();
  });

  it("key.anotherKey.replacesTheHighlight", () => {
    expect(play({ type: "key", key: QA_KEY }, { type: "key", key: "x" }).key).toBe("x");
  });

  it("hideKey.theWhatIf.isAToggle", () => {
    expect([play({ type: "hide-key" }).spanKeyHidden, play({ type: "hide-key" }, { type: "hide-key" }).spanKeyHidden]).toEqual([true, false]);
  });

  it("hideKey.theWhatIf.keepsTheHighlightedKey", () => {
    expect(play({ type: "key", key: QA_KEY }, { type: "hide-key" }).key).toBe(QA_KEY);
  });

  it("reduce.aState.isNeverMutated", () => {
    const frozen = Object.freeze({ ...initialState });

    expect(reduce(frozen, RUN)).not.toBe(frozen);
    expect(frozen.ran).toBeNull();
  });
});

describe("the rows each preset returns", () => {
  it("cost.theGrid.isTheCostDoubleCountRows", () => {
    const result = resultFor("cost-double-count", initialState) as CostResult;

    expect(result.rows.map((row) => [row.Window, row.RootOnlyAiu, row.AllSpansAiu, row.Overcount])).toEqual([
      ["baseline", 113.221, 226.442, 2],
      ["after", 139.846, 279.692, 2],
    ]);
  });

  it("cost.theBreakdown.followsTheSwitch", () => {
    const all = resultFor("cost-double-count", play({ type: "sum", mode: "all" })) as CostResult;

    expect(all.contribution.Totals.map((t) => t.Rows)).toEqual([264, 200]);
  });

  it("cost.theGridItself.doesNotChangeWithTheSwitch", () => {
    const root = resultFor("cost-double-count", initialState) as CostResult;
    const all = resultFor("cost-double-count", play({ type: "sum", mode: "all" })) as CostResult;

    expect(all.rows).toEqual(root.rows);
  });

  it("reject.theQaRows.are5Of9AndThen1Of5", () => {
    const result = resultFor("reject-rate", initialState) as RejectResult;

    expect(result.qa.map((row) => [row.Window, row.Rejects, row.Decisions, row.RejectRate])).toEqual([
      ["baseline", 5, 9, 0.556],
      ["after", 1, 5, 0.2],
    ]);
  });

  it("perTask.theRows.have16TasksInEachWindow", () => {
    const result = resultFor("cost-per-task", initialState);

    expect(result.kind === "cost-per-task" && result.rows.map((row) => row.Tasks)).toEqual([16, 16]);
  });

  it("provenance.theTimeline.has24RecordsAndOpensOnTheQaStoryWith17Waiting", () => {
    const result = provenanceOf(initialState);

    expect([result.records.length, result.earlier]).toEqual([24, 17]);
  });

  it("provenance.theStoryAfterTheDrawer.startsAtTheFirstRecordOfTheQaKey", () => {
    const result = provenanceOf(initialState);

    expect(result.records[result.earlier]?.row.CorrelationKey).toBe(QA_KEY);
  });

  it("provenance.theKeysToPickFrom.are10", () => {
    expect(provenanceOf(initialState).keys).toHaveLength(10);
  });

  it("provenance.theStoryRecords.arePaperedWithTheirRevisions", () => {
    const result = provenanceOf(initialState);
    const story = result.records.slice(result.earlier).map(({ row, revision }) => [row.Kind, row.Detail, revision]);

    expect(story).toEqual([
      ["sessions", "2 session(s), 3.595 AIC", ""],
      ["stage", "advance implement -> qa-review", "earlier revision"],
      ["approval", "review-qa reject via pr-review", "earlier revision"],
      ["stage", "rework qa-review -> rework [implementation]", ""],
      ["sessions", "1 session(s), 2.789 AIC", ""],
      ["stage", "advance rework -> qa-review", "latest revision"],
      ["approval", "review-qa approve via pr-review", "latest revision"],
    ]);
  });

  it("provenance.hidingTheSpanKey.keepsTheSplitSoTheUnjoinedRowsStayInView", () => {
    const hidden = provenanceOf(play({ type: "hide-key" }));
    const story = hidden.records.slice(hidden.earlier);

    expect([hidden.earlier, story.filter((record) => !record.row.Joined).length]).toEqual([17, 2]);
  });

  it("provenance.hidingTheSpanKey.keepsTheKeysToPickFrom", () => {
    expect(provenanceOf(play({ type: "hide-key" })).keys).toEqual(provenanceOf(initialState).keys);
  });

  it("resultFor.everyPresetRecomputesItsRowsFromTheSuppliedRecords", () => {
    const taskKey = "001-enrollment-cap/implement/T013/3f9a2c1e";
    const data: Dataset = {
      CopilotSpans: DATASET.CopilotSpans
        .filter((span) => isRoot(span) && span.CorrelationKey === taskKey)
        .map((span) => ({ ...span, NanoAiu: 6_250_000_000 })),
      SdlcApprovals: DATASET.SdlcApprovals.filter((row) => row.CorrelationKey === QA_KEY && row.Verdict === "reject"),
      SdlcStageEvents: [],
      SdlcStepLog: [],
    };

    expect(resultFor("cost-double-count", initialState, data)).toMatchObject({
      rows: [
        { Window: "baseline", RootOnlyAiu: 6.25, AllSpansAiu: 6.25, Overcount: 1 },
        { Window: "after", RootOnlyAiu: 0, AllSpansAiu: 0, Overcount: null },
      ],
      contribution: {
        Totals: [
          { Window: "baseline", Rows: 1, OfRows: 1, Aic: 6.25 },
          { Window: "after", Rows: 0, OfRows: 0, Aic: 0 },
        ],
      },
    });
    expect(resultFor("provenance", initialState, data)).toMatchObject({
      records: [
        { row: { CorrelationKey: taskKey, Kind: "sessions", Detail: "1 session(s), 6.25 AIC" } },
        { row: { CorrelationKey: QA_KEY, Kind: "approval", Verified: "NO matching stage artifact" } },
      ],
    });
    expect(resultFor("reject-rate", initialState, data)).toMatchObject({
      rows: [{ Window: "baseline", Gate: "review-qa", Decisions: 1, Rejects: 1, RejectRate: 1 }],
    });
    expect(resultFor("cost-per-task", initialState, data)).toMatchObject({
      rows: [
        { Window: "baseline", Tasks: 1, P50Aiu: 6.25, P95Aiu: 6.25, MaxAiu: 6.25 },
        { Window: "after", Tasks: 0, P50Aiu: null, P95Aiu: null, MaxAiu: null },
      ],
    });
  });
});

describe("the evidence beside a key", () => {
  const evidence = (key: string, state: ConsoleState = initialState) => evidenceFor(provenanceOf(state), key);

  it("evidence.theQaKey.countsItsFiveRecordsAndFindsTheEarlierRevision", () => {
    const { counts, earlier } = evidence(QA_KEY);

    expect([counts, earlier]).toEqual([{ stage: 2, approval: 2, sessions: 1 }, [{ sha: "faaa7b7b3b", file: "qa-review.md" }]]);
  });

  it("evidence.theQaKey.carriesTheRunLogWhoseReviewQaPausedOnce", () => {
    const [log] = evidence(QA_KEY).logs;

    expect([log?.gate, log?.runId, log?.paused, log?.attempts.map((a) => a.Status)]).toEqual(["review-qa", "3f9a2c1e", true, ["paused", "completed"]]);
  });

  it("evidence.theEpicKey.hasItsGateAndNoEarlierRevision", () => {
    const { logs, earlier } = evidence("001-enrollment-cap/epic/-/3f9a2c1e");

    expect([logs.map((l) => [l.gate, l.paused]), earlier]).toEqual([[["review-epic", false]], []]);
  });

  it("evidence.aKeyWithNoDecision.hasNoRunLog", () => {
    expect(evidence("001-enrollment-cap/implement/T011/3f9a2c1e").logs).toEqual([]);
  });

  it("evidence.theQaKeyWithTheSpanKeyHidden.hasNoSessionsGroupButKeepsEverythingDurable", () => {
    const { counts, logs } = evidence(QA_KEY, play({ type: "hide-key" }));

    expect([counts, logs.length]).toEqual([{ stage: 2, approval: 2, sessions: 0 }, 1]);
  });

  it("evidence.theReworkKey.hasNoDecisionSoItNeverShowsTheRunLog", () => {
    expect(evidence("001-enrollment-cap/rework/T013/3f9a2c1e").logs).toEqual([]);
  });
});

describe("how numbers are shown", () => {
  it.each([
    [113.221, "113.2"],
    [226.442, "226.4"],
    [139.846, "139.8"],
    [279.692, "279.7"],
    [21.4, "21.4"],
    [4.807, "4.8"],
    [0, "0"],
    [null, "—"],
  ])("formatAic.%s.is%s", (value, expected) => {
    expect(formatAic(value)).toBe(expected);
  });

  it("formatRate.aRate.isTheThreePlacesTheQueryRounds", () => {
    expect([formatRate(0.556), formatRate(0.2), formatRate(0), formatRate(null)]).toEqual(["0.556", "0.2", "0", "—"]);
  });

  it("formatOvercount.two.is2Times", () => {
    expect([formatOvercount(2), formatOvercount(null)]).toEqual(["2×", "—"]);
  });

  it("formatAic.noNanoAiuValue.canBeShownBecauseTheFormatterOnlyKnowsAic", () => {
    expect(formatAic(1910272810 / 1e9)).toBe("1.9");
  });
});

describe("the sentences under the grids", () => {
  const attempt = (status: string, completed: string) => ({ RunId: "r", StepId: "review-qa", Started: completed, Completed: completed, Status: status, Minutes: 1 });

  it("attempts.twoOnTheSameDay.readAsAClockEach", () => {
    expect(attemptsText([attempt("paused", "2026-09-02T06:27:35.750Z"), attempt("completed", "2026-09-02T10:48:10.416Z")])).toBe("paused 06:27, then completed 10:48");
  });

  it("attempts.oneOnAnotherDay.carriesItsDate", () => {
    expect(attemptsText([attempt("paused", "2026-09-02T06:27:35.750Z"), attempt("completed", "2026-09-03T10:48:10.416Z")])).toBe("paused 06:27, then completed 09-03 10:48");
  });

  it("attempts.none.isEmpty", () => {
    expect(attemptsText([])).toBe("");
  });

  it("explain.allSpans.saysChatRowsRepeatTheRootsAicFromTheCountedRows", () => {
    expect(explainSum(contribution(DATASET, "all"))).toBe(
      "Each chat row repeats AIC its root already totals: 100 rows carrying 113.2 AIC in the baseline. All spans counts it twice.",
    );
  });

  it("explain.rootOnly.namesTheTwoPartsOfTheFilterAndThePermissionSpans", () => {
    expect(explainSum(contribution(DATASET, "root"))).toBe(
      "Only invoke_agent rows with an empty ParentSpanId count. The 38 baseline permission spans are parentless too, so the name is tested as well.",
    );
  });

  it("qaLine.theRejectRate.isFiveOfNineThenOneOfFiveWithTheRates", () => {
    expect(qaLine(resultFor("reject-rate", initialState) as RejectResult)).toBe(
      "review-qa rejected 5/9 (0.556) in the baseline and 1/5 (0.2) after.",
    );
  });

  it("counts.aKeysRecords.readAsAPhrase", () => {
    expect(countsText({ stage: 2, approval: 2, sessions: 1 })).toBe("2 stage records, 2 approvals, 1 sessions group");
  });

  it("counts.oneOfEach.isSingular", () => {
    expect(countsText({ stage: 1, approval: 1, sessions: 0 })).toBe("1 stage record, 1 approval, 0 sessions groups");
  });
});

describe("what the live region says", () => {
  it("announceRun.costDoubleCount.givesBothWindowsOverbothColumns", () => {
    expect(announceRun(resultFor("cost-double-count", initialState))).toBe(
      "cost-double-count ran. baseline: root only 113.2 AIC, all spans 226.4 AIC, overcount 2×. after: root only 139.8 AIC, all spans 279.7 AIC, overcount 2×.",
    );
  });

  it("announceRun.provenance.countsTheRecordsByKind", () => {
    expect(announceRun(resultFor("provenance", initialState))).toBe(
      "provenance ran for 001-enrollment-cap: 24 records, 11 stage, 5 approvals, 8 sessions groups.",
    );
  });

  it("announceRun.provenanceWithTheKeyHidden.callsTheSessionsUnjoinedSessionTelemetry", () => {
    expect(announceRun(resultFor("provenance", play({ type: "hide-key" })))).toContain("8 unjoined session telemetry rows");
  });

  it("announceRun.rejectRate.saysTheQaGateInBothWindows", () => {
    expect(announceRun(resultFor("reject-rate", initialState))).toBe(
      "reject-rate ran. review-qa rejected 5 of 9 (0.556) in the baseline and 1 of 5 (0.2) after.",
    );
  });

  it("announceRun.costPerTask.givesTasksAndPercentilesInBothWindows", () => {
    expect(announceRun(resultFor("cost-per-task", initialState))).toBe(
      "cost-per-task ran. baseline: 16 tasks, p50 4.8, p95 8.6 AIC. after: 16 tasks, p50 5.9, p95 21.4 AIC.",
    );
  });

  it("announceSum.allSpans.givesTheRowsAndTheAicOfEachWindow", () => {
    expect(announceSum(contribution(DATASET, "all"))).toBe(
      "Summing all spans: baseline 226.4 AIC from 264 of 264 rows, after 279.7 AIC from 200 of 200 rows.",
    );
  });

  it("announceSum.rootOnly.givesTheFewerRows", () => {
    expect(announceSum(contribution(DATASET, "root"))).toBe(
      "Summing root only: baseline 113.2 AIC from 38 of 264 rows, after 139.8 AIC from 30 of 200 rows.",
    );
  });

  it("announceKey.theQaKey.namesItAndItsRecords", () => {
    expect(announceKey(QA_KEY, { stage: 2, approval: 2, sessions: 1 })).toBe(
      "Highlighting 001-enrollment-cap/qa-review/-/3f9a2c1e: 2 stage records, 2 approvals, 1 sessions group.",
    );
  });

  it("announceKey.noKey.saysTheHighlightIsCleared", () => {
    expect(announceKey(null, null)).toBe("Highlight cleared.");
  });

  it("announceHide.hiding.saysTheSessionsAreUnjoinedAndTheApprovalsStay", () => {
    expect(announceHide(true, provenanceOf(play({ type: "hide-key" })))).toBe(
      "Span key hidden. 8 sessions rows read unjoined session telemetry; approvals stay.",
    );
  });

  it("announceHide.restoring.saysTheSessionsAreJoinedAgain", () => {
    expect(announceHide(false, provenanceOf(initialState))).toBe("Span key restored. Sessions are joined by CorrelationKey again.");
  });

  it("announcementFor.pickingAPreset.saysToRunItAndWhenRowsWereCleared", () => {
    const ran = play(RUN);
    const action = preset("provenance");

    expect(announcementFor(ran, reduce(ran, action), action)).toBe("provenance selected. Results cleared. Run preset to see its rows.");
  });

  it("announcementFor.pickingAPresetBeforeAnyRun.doesNotClaimToHaveClearedAnything", () => {
    const action = preset("provenance");

    expect(announcementFor(initialState, reduce(initialState, action), action)).toBe("provenance selected. Run preset to see its rows.");
  });

  it("announcementFor.run.isTheRunSentenceForThePresetInView", () => {
    const state = play(preset("reject-rate"));

    expect(announcementFor(state, reduce(state, RUN), RUN)).toContain("reject-rate ran.");
  });

  it("announcementFor.aSwitch.isTheSumSentence", () => {
    const action: Action = { type: "sum", mode: "all" };

    expect(announcementFor(initialState, reduce(initialState, action), action)).toContain("Summing all spans");
  });

  it("announcementFor.selectingThenClearingAKey.saysHighlightingThenCleared", () => {
    const select: Action = { type: "key", key: QA_KEY };
    const selected = reduce(initialState, select);

    expect([
      announcementFor(initialState, selected, select).startsWith("Highlighting 001-enrollment-cap/qa-review/-/3f9a2c1e"),
      announcementFor(selected, reduce(selected, select), select),
    ]).toEqual([true, "Highlight cleared."]);
  });

  it("announcementFor.hidingTheSpanKey.isTheHideSentence", () => {
    const action: Action = { type: "hide-key" };

    expect(announcementFor(initialState, reduce(initialState, action), action)).toContain("unjoined session telemetry");
  });

  it("announcements.noSentence.everSaysNanoAiu", () => {
    const states = [play(RUN), play(preset("provenance"), RUN), play(preset("reject-rate"), RUN), play(preset("cost-per-task"), RUN)];

    expect(states.map((s) => announceRun(resultFor(s.preset, s)).toLowerCase().includes("nano"))).toEqual([false, false, false, false]);
  });
});
