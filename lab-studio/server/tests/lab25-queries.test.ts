import { describe, expect, it } from "vitest";
import { DATASET, type Dataset, type SpanRow } from "../../client/src/labs/sims/lab25/fixture.js";
import {
  DEFAULT_CHANGE_AT,
  contribution,
  costDoubleCount,
  costPerTask,
  isRoot,
  percentile,
  rejectRate,
  round,
  windowOf,
} from "../../client/src/labs/sims/lab25/queries.js";

/**
 * The pure query mirrors the Lab 25 console runs, over the projected fixture: the numbers the lab names for cost-double-count,
 * cost-per-task and reject-rate, the rules each query applies, and the contribution breakdown that the Root only / All spans switch
 * reads. lab25-fixture-parity.test.ts holds the same functions to the real mirror; these pin what they mean.
 */

const span = (overrides: Partial<SpanRow>): SpanRow => ({
  TimeGenerated: "2026-09-01T00:00:00.000Z",
  SpanName: "invoke_agent",
  HasParent: false,
  NanoAiu: 0,
  CorrelationKey: "",
  BundleVersion: "",
  ...overrides,
});
const withSpans = (spans: readonly SpanRow[]): Dataset => ({ ...DATASET, CopilotSpans: spans });

describe("percentile", () => {
  it("percentile.noValues.isNull", () => {
    expect(percentile([], 50)).toBeNull();
  });

  it("percentile.nearestRank.picksTheCeilingOfPTimesNAsTheMirrorDoes", () => {
    expect(percentile([4, 1, 3, 2], 50)).toBe(2);
  });

  it("percentile.p95OfTwentyValues.isTheNinetyFifthInOrder", () => {
    const values = Array.from({ length: 20 }, (_, i) => i + 1);

    expect(percentile(values, 95)).toBe(19);
  });

  it("percentile.aSingleValue.isThatValueAtEveryRank", () => {
    expect([percentile([7], 0), percentile([7], 50), percentile([7], 100)]).toEqual([7, 7, 7]);
  });

  it("percentile.theInput.isNotReordered", () => {
    const input = [3, 1, 2];

    percentile(input, 50);

    expect(input).toEqual([3, 1, 2]);
  });
});

describe("round, windowOf and isRoot", () => {
  it("round.null.staysNull", () => {
    expect(round(null)).toBeNull();
  });

  it("round.default.isThreePlaces", () => {
    expect(round(113.2209712)).toBe(113.221);
  });

  it("round.twoPlaces.isWhatOvercountUses", () => {
    expect(round(2.0004, 2)).toBe(2);
  });

  it("windowOf.aTimeBeforeTheChange.isBaseline", () => {
    expect(windowOf("2026-09-14T23:59:59.999Z", DEFAULT_CHANGE_AT)).toBe("baseline");
  });

  it("windowOf.theChangeInstantItself.isAfterBecauseTheKqlComparesWithLessThan", () => {
    expect(windowOf("2026-09-15T00:00:00.000Z", DEFAULT_CHANGE_AT)).toBe("after");
  });

  it("isRoot.anInvokeAgentWithNoParent.isTheRoot", () => {
    expect(isRoot(span({ SpanName: "invoke_agent", HasParent: false }))).toBe(true);
  });

  it("isRoot.aPermissionSpanWithNoParent.isNotARootBecauseTheNameMatters", () => {
    expect(isRoot(span({ SpanName: "permission", HasParent: false }))).toBe(false);
  });

  it("isRoot.aSubagentInvokeAgentWithAParent.isNotARoot", () => {
    expect(isRoot(span({ SpanName: "invoke_agent", HasParent: true }))).toBe(false);
  });

  it("isRoot.aChatSpan.isNotARoot", () => {
    expect(isRoot(span({ SpanName: "chat", HasParent: true }))).toBe(false);
  });
});

describe("costDoubleCount over the fixture", () => {
  it("costDoubleCount.theBaselineWindow.is113Point221RootOnlyAnd226Point442AllSpans", () => {
    expect(costDoubleCount(DATASET)[0]).toEqual({ Window: "baseline", RootOnlyAiu: 113.221, AllSpansAiu: 226.442, Overcount: 2 });
  });

  it("costDoubleCount.theAfterWindow.is139Point846RootOnlyAnd279Point692AllSpans", () => {
    expect(costDoubleCount(DATASET)[1]).toEqual({ Window: "after", RootOnlyAiu: 139.846, AllSpansAiu: 279.692, Overcount: 2 });
  });

  it("costDoubleCount.theWindows.areBaselineThenAfter", () => {
    expect(costDoubleCount(DATASET).map((row) => row.Window)).toEqual(["baseline", "after"]);
  });

  it("costDoubleCount.aChangeDateAfterEverySpan.leavesTheAfterWindowEmpty", () => {
    const rows = costDoubleCount(DATASET, { changeAt: "2027-01-01T00:00:00Z" });

    expect(rows[1]).toEqual({ Window: "after", RootOnlyAiu: 0, AllSpansAiu: 0, Overcount: null });
  });

  it("costDoubleCount.aChangeDateBeforeEverySpan.putsEverythingInTheAfterWindow", () => {
    const [baseline, after] = costDoubleCount(DATASET, { changeAt: "2026-01-01T00:00:00Z" });

    expect([baseline?.AllSpansAiu, after?.RootOnlyAiu]).toEqual([0, 253.067]);
  });

  it("costDoubleCount.aPermissionSpanWithNoParent.isNotCountedByTheRootFilterButIsByTheNaiveSum", () => {
    const rows = costDoubleCount(withSpans([span({ NanoAiu: 3e9 }), span({ SpanName: "permission", NanoAiu: 5e9 })]));

    expect(rows[0]).toMatchObject({ RootOnlyAiu: 3, AllSpansAiu: 8 });
  });

  it("costDoubleCount.noSpans.givesZeroAndNoOvercount", () => {
    expect(costDoubleCount(withSpans([]))[0]).toEqual({ Window: "baseline", RootOnlyAiu: 0, AllSpansAiu: 0, Overcount: null });
  });
});

describe("costPerTask over the fixture", () => {
  it("costPerTask.theBaseline.has16TasksP50Of4Point807AndTheTopAt8Point604", () => {
    expect(costPerTask(DATASET)[0]).toEqual({ Window: "baseline", Tasks: 16, P50Aiu: 4.807, P95Aiu: 8.604, MaxAiu: 8.604 });
  });

  it("costPerTask.theAfterWindow.has16TasksAndOneOutlierAt21Point4", () => {
    expect(costPerTask(DATASET)[1]).toEqual({ Window: "after", Tasks: 16, P50Aiu: 5.898, P95Aiu: 21.4, MaxAiu: 21.4 });
  });

  it("costPerTask.stageLevelSessions.areNotTasks", () => {
    const stageOnly = withSpans([span({ NanoAiu: 4e9, CorrelationKey: "001-enrollment-cap/plan/-/3f9a2c1e" })]);

    expect(costPerTask(stageOnly)[0]?.Tasks).toBe(0);
  });

  it("costPerTask.aKeyThatIsNotFourParts.isNotATask", () => {
    const odd = withSpans([span({ NanoAiu: 4e9, CorrelationKey: "FEAT-001/implement/T014" })]);

    expect(costPerTask(odd)[0]?.Tasks).toBe(0);
  });

  it("costPerTask.twoSessionsOfOneTask.areOneTaskWithTheirSum", () => {
    const key = "001-enrollment-cap/implement/T013/3f9a2c1e";
    const rows = costPerTask(withSpans([span({ NanoAiu: 2e9, CorrelationKey: key }), span({ NanoAiu: 3e9, CorrelationKey: key })]));

    expect(rows[0]).toMatchObject({ Tasks: 1, P50Aiu: 5, MaxAiu: 5 });
  });

  it("costPerTask.chatSpans.areNeverSummedBecauseTheRootAlreadyTotalsThem", () => {
    const key = "001-enrollment-cap/implement/T013/3f9a2c1e";
    const rows = costPerTask(withSpans([span({ NanoAiu: 4e9, CorrelationKey: key }), span({ SpanName: "chat", HasParent: true, NanoAiu: 4e9, CorrelationKey: key })]));

    expect(rows[0]?.P50Aiu).toBe(4);
  });

  it("costPerTask.noTasks.givesNullPercentiles", () => {
    expect(costPerTask(withSpans([]))[1]).toEqual({ Window: "after", Tasks: 0, P50Aiu: null, P95Aiu: null, MaxAiu: null });
  });
});

describe("rejectRate over the fixture", () => {
  const qa = (): unknown[] => rejectRate(DATASET).filter((row) => row.Gate === "review-qa");

  it("rejectRate.reviewQa.is5Of9InTheBaselineWhichIs0Point556", () => {
    expect(qa()[0]).toEqual({ Window: "baseline", Gate: "review-qa", Decisions: 9, Rejects: 5, RejectRate: 0.556 });
  });

  it("rejectRate.reviewQa.is1Of5AfterWhichIs0Point2", () => {
    expect(qa()[1]).toEqual({ Window: "after", Gate: "review-qa", Decisions: 5, Rejects: 1, RejectRate: 0.2 });
  });

  it("rejectRate.everyOtherGate.neverRejectedInEitherWindow", () => {
    const others = rejectRate(DATASET).filter((row) => row.Gate !== "review-qa");

    expect(others.filter((row) => row.Rejects > 0)).toEqual([]);
  });

  it("rejectRate.theRows.areSortedByWindowThenGate", () => {
    expect(rejectRate(DATASET).map((row) => `${row.Window}/${row.Gate}`)).toEqual([
      "baseline/review-epic",
      "baseline/review-plan",
      "baseline/review-qa",
      "baseline/review-spec",
      "after/review-epic",
      "after/review-plan",
      "after/review-qa",
      "after/review-spec",
      "after/review-tasks",
    ]);
  });

  it("rejectRate.theDecisionsColumn.countsEveryApprovalOfRecord", () => {
    expect(rejectRate(DATASET).reduce((total, row) => total + row.Decisions, 0)).toBe(DATASET.SdlcApprovals.length);
  });

  it("rejectRate.aGateWithNoRejects.hasARateOfZeroNotNull", () => {
    expect(rejectRate(DATASET)[0]?.RejectRate).toBe(0);
  });
});

describe("contribution: which rows a dashboard sums", () => {
  const lineOf = (mode: "root" | "all", name: string) => contribution(DATASET, mode).Lines.find((line) => line.SpanName === name);

  it("contribution.rootOnly.sums38RowsOf264InTheBaselineAnd30Of200After", () => {
    expect(contribution(DATASET, "root").Totals.map((t) => [t.Window, t.Rows, t.OfRows])).toEqual([
      ["baseline", 38, 264],
      ["after", 30, 200],
    ]);
  });

  it("contribution.allSpans.sumsEveryRow", () => {
    expect(contribution(DATASET, "all").Totals.map((t) => [t.Rows, t.OfRows])).toEqual([
      [264, 264],
      [200, 200],
    ]);
  });

  it("contribution.rootOnly.reportsTheRootOnlyColumnOfCostDoubleCount", () => {
    expect(contribution(DATASET, "root").Totals.map((t) => t.Aic)).toEqual(costDoubleCount(DATASET).map((row) => row.RootOnlyAiu));
  });

  it("contribution.allSpans.reportsTheAllSpansColumnOfCostDoubleCount", () => {
    expect(contribution(DATASET, "all").Totals.map((t) => t.Aic)).toEqual(costDoubleCount(DATASET).map((row) => row.AllSpansAiu));
  });

  it("contribution.switchingTheMode.changesTheRowsSummedAndTheTotalAndNothingElse", () => {
    const root = contribution(DATASET, "root");
    const all = contribution(DATASET, "all");

    expect(all.Lines.map((line) => line.ByWindow)).toEqual(root.Lines.map((line) => line.ByWindow));
  });

  it("contribution.theLines.areTheRootTheChatCallsThenTheToolsAndPermissions", () => {
    expect(contribution(DATASET, "all").Lines.map((line) => line.SpanName)).toEqual(["invoke_agent", "chat", "execute_tool", "permission"]);
  });

  it("contribution.theBaselineBreakdown.hasChatSpansCarryingTheSameAicAsTheRoots", () => {
    const rows = ["invoke_agent", "chat", "execute_tool", "permission"].map((name) => lineOf("all", name)?.ByWindow[0]);

    expect(rows).toEqual([
      { Window: "baseline", Rows: 38, Aic: 113.221 },
      { Window: "baseline", Rows: 100, Aic: 113.221 },
      { Window: "baseline", Rows: 88, Aic: 0 },
      { Window: "baseline", Rows: 38, Aic: 0 },
    ]);
  });

  it("contribution.theAfterBreakdown.hasTheSameShape", () => {
    const rows = ["invoke_agent", "chat", "execute_tool", "permission"].map((name) => lineOf("all", name)?.ByWindow[1]);

    expect(rows).toEqual([
      { Window: "after", Rows: 30, Aic: 139.846 },
      { Window: "after", Rows: 72, Aic: 139.846 },
      { Window: "after", Rows: 68, Aic: 0 },
      { Window: "after", Rows: 30, Aic: 0 },
    ]);
  });

  it("contribution.rootOnly.countsOnlyTheInvokeAgentLine", () => {
    const counted = contribution(DATASET, "root").Lines.map((line) => [line.SpanName, line.Counted]);

    expect(counted).toEqual([
      ["invoke_agent", "all"],
      ["chat", "none"],
      ["execute_tool", "none"],
      ["permission", "none"],
    ]);
  });

  it("contribution.allSpans.countsEveryLine", () => {
    expect(contribution(DATASET, "all").Lines.map((line) => line.Counted)).toEqual(["all", "all", "all", "all"]);
  });

  it("contribution.aPermissionSpanWithNoParent.isNotSummedByRootOnly", () => {
    const data = withSpans([span({ NanoAiu: 2e9 }), span({ SpanName: "permission", NanoAiu: 9e9 })]);

    expect(contribution(data, "root").Totals[0]).toEqual({ Window: "baseline", Rows: 1, OfRows: 2, Aic: 2 });
  });

  it("contribution.aLineWithSomeRowsCounted.saysSome", () => {
    const data = withSpans([span({ NanoAiu: 2e9 }), span({ HasParent: true, NanoAiu: 1e9 })]);

    expect(contribution(data, "root").Lines[0]?.Counted).toBe("some");
  });

  it("contribution.aChangeDate.movesRowsBetweenTheWindows", () => {
    const moved = contribution(DATASET, "all", { changeAt: "2026-09-01T00:00:00Z" }).Totals.map((t) => t.Rows);

    expect(moved).toEqual([0, 464]);
  });
});
