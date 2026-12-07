import { describe, expect, it } from "vitest";
import {
  ESCAPES,
  applyFilter,
  computeReadiness,
  escapeHtml,
  escapeReport,
  filterByLabel,
  filterByState,
  hiddenDependency,
  labelsOf,
  rowsOf,
  tallyOf,
  type BoardIssue,
  type Filter,
} from "../../client/src/labs/sims/lab26/board.js";
import { ADVERSARIAL_BOARD, EPIC_001_BOARD } from "../../client/src/labs/sims/lab26/fixture.js";

/**
 * The pure half of the Lab 26 board simulation: the three helpers it ports from the real workbench (computeReadiness and
 * filterByLabel from lib/board.mjs, escapeHtml from lib/render.mjs) and the few small ones it adds around them. The numbers
 * below are the spec's acceptance numbers, checked against the real helpers on 2026-12-05; lab26-fixture-parity.test.ts holds
 * the port to the real files, so a number here that stops being true fails there first.
 */

const numbers = (issues: readonly { number: number }[]): number[] => issues.map((issue) => issue.number);
const ALL: Filter = { kind: "all" };
const OPEN: Filter = { kind: "state", state: "open" };
const CLOSED: Filter = { kind: "state", state: "closed" };
const label = (text: string): Filter => ({ kind: "label", label: text });

const HOSTILE_TITLE = `<script>alert('xss')</script> & "quoted" <img src=x onerror=alert(1)>`;
const HOSTILE_ENCODED =
  "&lt;script&gt;alert(&#39;xss&#39;)&lt;/script&gt; &amp; &quot;quoted&quot; &lt;img src=x onerror=alert(1)&gt;";

describe("escapeHtml", () => {
  it.each([
    ["&", "&amp;"],
    ["<", "&lt;"],
    [">", "&gt;"],
    ['"', "&quot;"],
    ["'", "&#39;"],
  ])("escapeHtml.%j.becomesItsEntity", (char, entity) => {
    expect(escapeHtml(char)).toBe(entity);
  });

  it("escapeHtml.theHostileTitleOfTheAdversarialFixture.isTheEncodedStringTheSpecPins", () => {
    expect(escapeHtml(HOSTILE_TITLE)).toBe(HOSTILE_ENCODED);
  });

  it("escapeHtml.anAmpersandIsEncodedFirst.soAnEntityTypedByHandIsNotLeftAsAnEntity", () => {
    expect(escapeHtml("&lt;")).toBe("&amp;lt;");
  });

  it.each([
    [null, ""],
    [undefined, ""],
    [53, "53"],
    ["plain text", "plain text"],
  ])("escapeHtml.%j.isTheStringTheRealOneReturns", (value, expected) => {
    expect(escapeHtml(value)).toBe(expected);
  });

  it("escapeHtml.theAdversarialFixture.holdsTheTitleTheSpecQuotes", () => {
    expect(ADVERSARIAL_BOARD.issues[0]?.title).toBe(HOSTILE_TITLE);
  });
});

describe("computeReadiness", () => {
  const readiness = computeReadiness(EPIC_001_BOARD);
  const of = (issue: number) => readiness.find((entry) => entry.number === issue);

  it("computeReadiness.issue53.isReadyBecauseItsOnlyDependencyIsClosed", () => {
    expect(of(53)).toEqual({ number: 53, ready: true, blockedBy: [] });
  });

  it("computeReadiness.issue59.isBlockedByTheStillOpen53", () => {
    expect(of(59)).toEqual({ number: 59, ready: false, blockedBy: [53] });
  });

  it("computeReadiness.issue55.isBlockedByEveryOpenDependencyAndOnlyThose", () => {
    expect(of(55)).toEqual({ number: 55, ready: false, blockedBy: [49, 50, 53, 54, 59] });
  });

  it("computeReadiness.aClosedIssue.isNeverReady", () => {
    expect(of(52)).toEqual({ number: 52, ready: false, blockedBy: [] });
  });

  it("computeReadiness.eachIssueOfTheBoard.getsOneEntryInBoardOrder", () => {
    expect(numbers(readiness)).toEqual(numbers(EPIC_001_BOARD.issues));
  });

  it("computeReadiness.aDependencyTheBoardDoesNotHold.blocksRatherThanPasses", () => {
    expect(computeReadiness({ issues: [{ number: 2, state: "open", dependsOn: [1] }] })).toEqual([
      { number: 2, ready: false, blockedBy: [1] },
    ]);
  });

  it("computeReadiness.anIssueWithNoDependsOnField.isReadyWhenOpen", () => {
    expect(computeReadiness({ issues: [{ number: 7, state: "open" }] })).toEqual([
      { number: 7, ready: true, blockedBy: [] },
    ]);
  });

  it("computeReadiness.aBoardWithNoIssues.isEmpty", () => {
    expect(computeReadiness({})).toEqual([]);
  });
});

describe("filterByLabel", () => {
  it("filterByLabel.agenticWorkflows.isIssue53Only", () => {
    expect(numbers(filterByLabel(EPIC_001_BOARD, "agentic-workflows"))).toEqual([53]);
  });

  it("filterByLabel.theLabelInAnotherCase.matchesTheSame", () => {
    expect(numbers(filterByLabel(EPIC_001_BOARD, "Agentic-Workflows"))).toEqual([53]);
  });

  it.each([
    ["", "an empty label"],
    [undefined, "no label"],
  ])("filterByLabel.%j.returnsTheWholeBoard_%s", (value, _why) => {
    expect(filterByLabel(EPIC_001_BOARD, value)).toEqual(EPIC_001_BOARD.issues);
  });

  it("filterByLabel.aLabelNoIssueCarries.isEmpty", () => {
    expect(filterByLabel(EPIC_001_BOARD, "nope")).toEqual([]);
  });

  it("filterByLabel.documentation.isEveryIssueButNone", () => {
    expect(filterByLabel(EPIC_001_BOARD, "documentation")).toHaveLength(EPIC_001_BOARD.issues.length);
  });
});

describe("filterByState", () => {
  it("filterByState.open.isTheSixOpenIssuesInBoardOrder", () => {
    expect(numbers(filterByState(EPIC_001_BOARD.issues, "open"))).toEqual([49, 50, 53, 54, 59, 55]);
  });

  it("filterByState.closed.isTheFourClosedIssuesInBoardOrder", () => {
    expect(numbers(filterByState(EPIC_001_BOARD.issues, "closed"))).toEqual([48, 51, 52, 66]);
  });

  it("filterByState.aStateInAnotherCaseWithSpaces.matchesTheSame", () => {
    expect(numbers(filterByState(EPIC_001_BOARD.issues, " OPEN " as "open"))).toEqual([49, 50, 53, 54, 59, 55]);
  });

  it("filterByState.anIssueWhoseStateIsUppercase.stillMatches", () => {
    const issues: BoardIssue[] = [{ number: 1, state: "OPEN" }, { number: 2, state: "Closed" }];

    expect(numbers(filterByState(issues, "open"))).toEqual([1]);
    expect(numbers(filterByState(issues, "closed"))).toEqual([2]);
  });

  it.each(["all", "merged", ""])("filterByState.%j.throwsTheRealOnesMessage", (state) => {
    expect(() => filterByState(EPIC_001_BOARD.issues, state as "open")).toThrow('state must be "open" or "closed"');
  });
});

describe("applyFilter and rowsOf", () => {
  it("applyFilter.all.isEveryIssue", () => {
    expect(numbers(applyFilter(EPIC_001_BOARD, ALL))).toEqual([48, 49, 50, 51, 52, 53, 54, 59, 55, 66]);
  });

  it("rowsOf.open.isSixRowsWith53ReadyAnd59BlockedBy53", () => {
    const rows = rowsOf(EPIC_001_BOARD, OPEN);

    expect(numbers(rows.map((row) => row.issue))).toEqual([49, 50, 53, 54, 59, 55]);
    expect(rows.find((row) => row.issue.number === 53)).toMatchObject({ tone: "ready", status: "ready" });
    expect(rows.find((row) => row.issue.number === 59)).toMatchObject({
      tone: "blocked",
      status: "blocked by 53",
      blockedBy: [53],
    });
  });

  it("rowsOf.closed.isFourRowsAllClosed", () => {
    const rows = rowsOf(EPIC_001_BOARD, CLOSED);

    expect(numbers(rows.map((row) => row.issue))).toEqual([48, 51, 52, 66]);
    expect(rows.map((row) => [row.tone, row.status])).toEqual(Array(4).fill(["closed", "closed"]));
  });

  it("rowsOf.theAgenticWorkflowsLabel.isIssue53OnlyAndStillReadyAlthoughItsDependencyIsHidden", () => {
    const rows = rowsOf(EPIC_001_BOARD, label("agentic-workflows"));

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ tone: "ready", status: "ready" });
    expect(rows[0]?.issue.dependsOn).toEqual([52]);
  });

  it("rowsOf.readinessIsComputedOnTheWholeBoardBeforeFiltering.soHidingADependencyNeverBlocksAnIssue", () => {
    // Computed after filtering, #53 would lose #52 and read as blocked by it: a dependency the board does not hold blocks.
    const filteredFirst = computeReadiness({ issues: filterByState(EPIC_001_BOARD.issues, "open") });
    const rows = rowsOf(EPIC_001_BOARD, OPEN);

    expect(filteredFirst.find((entry) => entry.number === 53)).toEqual({ number: 53, ready: false, blockedBy: [52] });
    expect(rows.find((row) => row.issue.number === 53)?.tone).toBe("ready");
  });

  it("rowsOf.anIssueThatIsNeitherOpenNorClosedAndBlockedByNothing.saysBlockedByAQuestionMarkAsTheRealRendererDoes", () => {
    // An unknown state is not "open", so it is never ready, and with no dependency to name the renderer falls back to "?".
    const issues: BoardIssue[] = [{ number: 1, state: "draft", title: "t", dependsOn: [] }];

    const [row] = rowsOf({ ...EPIC_001_BOARD, issues }, ALL);

    expect(row).toMatchObject({ tone: "blocked", status: "blocked by ?", blockedBy: [] });
  });

  it("rowsOf.theAdversarialBoard.isOneReadyRowCarryingTheHostileTitleUntouched", () => {
    const rows = rowsOf(ADVERSARIAL_BOARD, ALL);

    expect(rows).toHaveLength(1);
    expect(rows[0]?.issue.title).toBe(HOSTILE_TITLE);
    expect(rows[0]).toMatchObject({ tone: "ready", status: "ready" });
  });
});

describe("tallyOf", () => {
  it("tallyOf.open.isFourReadyAndTwoBlocked", () => {
    expect(tallyOf(rowsOf(EPIC_001_BOARD, OPEN))).toEqual({ ready: 4, blocked: 2, closed: 0 });
  });

  it("tallyOf.all.isFourReadyTwoBlockedAndFourClosed", () => {
    expect(tallyOf(rowsOf(EPIC_001_BOARD, ALL))).toEqual({ ready: 4, blocked: 2, closed: 4 });
  });
});

describe("labelsOf", () => {
  it("labelsOf.theEpicBoard.isTheThreeLabelsSortedAndEachOnce", () => {
    expect(labelsOf(EPIC_001_BOARD)).toEqual(["agentic-workflows", "documentation", "enterprise-harness"]);
  });

  it("labelsOf.theAdversarialBoard.isItsOneHostileLabelUntouched", () => {
    expect(labelsOf(ADVERSARIAL_BOARD)).toEqual(["<b>bold-label</b>"]);
  });

  it("labelsOf.twoSpellingsOfOneLabel.areOneChoiceWithTheFirstSpelling", () => {
    const issues: BoardIssue[] = [
      { number: 1, state: "open", labels: ["Docs"] },
      { number: 2, state: "open", labels: ["docs", "api"] },
    ];

    expect(labelsOf({ issues })).toEqual(["api", "Docs"]);
  });
});

describe("hiddenDependency", () => {
  it("hiddenDependency.open.is53ReadyAlthough52IsHidden", () => {
    expect(hiddenDependency(EPIC_001_BOARD, rowsOf(EPIC_001_BOARD, OPEN))).toEqual({ ready: 53, hidden: 52 });
  });

  it("hiddenDependency.theAgenticWorkflowsLabel.is53ReadyAlthough52IsHidden", () => {
    expect(hiddenDependency(EPIC_001_BOARD, rowsOf(EPIC_001_BOARD, label("agentic-workflows")))).toEqual({
      ready: 53,
      hidden: 52,
    });
  });

  it.each([
    ["all", ALL],
    ["closed", CLOSED],
  ] as const)("hiddenDependency.%s.hasNothingHiddenThatAReadyRowNeeds", (_name, filter) => {
    expect(hiddenDependency(EPIC_001_BOARD, rowsOf(EPIC_001_BOARD, filter))).toBeNull();
  });
});

describe("escapeReport", () => {
  it("escapeReport.theHostileTitle.listsAllFiveEscapesInTheOrderOfTheChain", () => {
    const report = escapeReport(HOSTILE_TITLE);

    expect(report.raw).toBe(HOSTILE_TITLE);
    expect(report.encoded).toBe(HOSTILE_ENCODED);
    expect(report.kinds).toEqual(ESCAPES);
  });

  it("escapeReport.aBenignTitle.changesNothing", () => {
    const report = escapeReport("Lab 24 - notification funnel and executable tasks (EPIC-001 U4)");

    expect(report.encoded).toBe(report.raw);
    expect(report.kinds).toEqual([]);
  });

  it("escapeReport.onlyTheCharactersPresent.areListed", () => {
    expect(escapeReport("a < b").kinds).toEqual([{ char: "<", entity: "&lt;" }]);
  });
});
