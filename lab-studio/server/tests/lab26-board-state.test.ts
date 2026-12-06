import { describe, expect, it } from "vitest";
import {
  FIXTURE_CHOICES,
  HOSTILE_ISSUE,
  boardOf,
  boardReducer,
  initialBoard,
  isComplete,
  type BoardAction,
  type BoardState,
} from "../../client/src/labs/sims/lab26/board-state.js";
import { encodedLine, messageOf, viewOf, type Choice } from "../../client/src/labs/sims/lab26/board-view.js";
import { escapeReport, labelsOf, type Filter } from "../../client/src/labs/sims/lab26/board.js";

/**
 * The Lab 26 board as a state machine and as a view: what a press does, what the learner is told, and when the step is complete.
 * The component only renders `viewOf(state)` and dispatches the actions its choices carry, so these tests cover every decision
 * the screen can show without a browser; tests/labs/studio-sim-lab26.mjs covers the screen itself.
 */

const ALL: Filter = { kind: "all" };
const OPEN: Filter = { kind: "state", state: "open" };
const CLOSED: Filter = { kind: "state", state: "closed" };
const label = (text: string): Filter => ({ kind: "label", label: text });

const run = (...actions: BoardAction[]): BoardState => actions.reduce(boardReducer, initialBoard);
const filter = (to: Filter): BoardAction => ({ type: "filter", filter: to });
const fixture = (to: "epic-001" | "adversarial"): BoardAction => ({ type: "fixture", fixture: to });
const inspect = (issue: number): BoardAction => ({ type: "inspect", issue });

const numbers = (state: BoardState): number[] => viewOf(state).rows.map((row) => row.number);
const pressed = (choices: readonly Choice[]): string[] => choices.filter((choice) => choice.pressed).map((choice) => choice.text);

const HOSTILE_TITLE = `<script>alert('xss')</script> & "quoted" <img src=x onerror=alert(1)>`;
const HOSTILE_ENCODED =
  "&lt;script&gt;alert(&#39;xss&#39;)&lt;/script&gt; &amp; &quot;quoted&quot; &lt;img src=x onerror=alert(1)&gt;";

describe("the board at the start", () => {
  it("initialBoard.isTheEpicBoardWithEveryIssueShownNothingInspectedAndNothingDone", () => {
    expect(initialBoard).toEqual({
      fixture: "epic-001",
      filter: ALL,
      inspected: null,
      seen: { open: false, closed: false, hostile: false },
    });
  });

  it("viewOf.theStart.showsSimulatedFixtureAndTheFixturesOwnProvenance", () => {
    const view = viewOf(initialBoard);

    expect(view.mode).toBe("Simulated · Fixture");
    expect(view.source).toEqual({
      sourceRepo: "ms-mfg-community/day-in-the-life-copilot-lab",
      capturedAt: "2026-10-01T23:00:00Z",
      schemaVersion: "v1",
    });
  });

  it("viewOf.theStart.isTenRowsInFixtureOrderWithTheRealStatuses", () => {
    const view = viewOf(initialBoard);

    expect(view.rows.map((row) => [row.number, row.status])).toEqual([
      [48, "closed"],
      [49, "ready"],
      [50, "ready"],
      [51, "closed"],
      [52, "closed"],
      [53, "ready"],
      [54, "ready"],
      [59, "blocked by 53"],
      [55, "blocked by 49, 50, 53, 54, 59"],
      [66, "closed"],
    ]);
    expect(view.summary).toBe("All: 10 of 10 issues");
  });

  it("viewOf.theStart.pressesAllAndAnyLabelAndTheEpicBoardOnly", () => {
    const view = viewOf(initialBoard);

    expect(pressed(view.fixtures)).toEqual(["EPIC-001 board"]);
    expect(pressed(view.states)).toEqual(["All"]);
    expect(pressed(view.labels)).toEqual(["Any label"]);
  });

  it("viewOf.theStart.offersEachFixtureEachStateAndEachLabelOfTheBoard", () => {
    const view = viewOf(initialBoard);

    expect(view.fixtures.map((choice) => choice.text)).toEqual(FIXTURE_CHOICES.map((choice) => choice.label));
    expect(view.states.map((choice) => choice.text)).toEqual(["All", "Open", "Closed"]);
    expect(view.labels.map((choice) => choice.text)).toEqual([
      "Any label",
      "agentic-workflows",
      "documentation",
      "enterprise-harness",
    ]);
  });

  it("viewOf.theStart.hasNoNoteAndNoInspectorAndThreeThingsToDo", () => {
    const view = viewOf(initialBoard);

    expect(view.note).toBeNull();
    expect(view.inspector).toBeNull();
    expect(view.todo).toEqual([
      { text: "Apply Open (EPIC-001)", done: false },
      { text: "Apply Closed (EPIC-001)", done: false },
      { text: "Adversarial: inspect #999", done: false },
    ]);
  });

  it("initialBoard.isNotComplete", () => {
    expect(isComplete(initialBoard)).toBe(false);
  });
});

describe("applying a filter", () => {
  it("open.isSixRowsWith53ReadyAnd59BlockedBy53", () => {
    const state = run(filter(OPEN));

    expect(numbers(state)).toEqual([49, 50, 53, 54, 59, 55]);
    expect(viewOf(state).rows.find((row) => row.number === 53)?.status).toBe("ready");
    expect(viewOf(state).rows.find((row) => row.number === 59)?.status).toBe("blocked by 53");
    expect(viewOf(state).summary).toBe("Open: 6 of 10 issues");
  });

  it("closed.isFourRowsIncluding52", () => {
    expect(numbers(run(filter(CLOSED)))).toEqual([48, 51, 52, 66]);
    expect(viewOf(run(filter(CLOSED))).summary).toBe("Closed: 4 of 10 issues");
  });

  it("theAgenticWorkflowsLabel.isIssue53OnlyAndItStaysReady", () => {
    const state = run(filter(label("agentic-workflows")));

    expect(numbers(state)).toEqual([53]);
    expect(viewOf(state).rows[0]?.status).toBe("ready");
    expect(viewOf(state).summary).toBe("Label agentic-workflows: 1 of 10 issues");
  });

  it("allOverAFilter.isTenRowsAgain", () => {
    expect(numbers(run(filter(OPEN), filter(ALL)))).toHaveLength(10);
  });

  it.each([
    ["open then closed then the label", [filter(OPEN), filter(CLOSED), filter(label("agentic-workflows"))], [53]],
    ["the label then closed then open", [filter(label("agentic-workflows")), filter(CLOSED), filter(OPEN)], [49, 50, 53, 54, 59, 55]],
    ["closed then the label", [filter(CLOSED), filter(label("agentic-workflows"))], [53]],
    ["a label then closed", [filter(label("agentic-workflows")), filter(CLOSED)], [48, 51, 52, 66]],
  ] as const)("theFilterChosenLast.%s.decidesTheRowsWhateverCameBefore", (_name, actions, expected) => {
    expect(numbers(run(...actions))).toEqual(expected);
  });

  it("choosingAState.putsTheLabelBackToAnyLabel_andChoosingALabelLeavesNoStateButtonPressed", () => {
    const labelled = run(filter(label("agentic-workflows")));
    const stated = run(filter(label("agentic-workflows")), filter(OPEN));

    expect(pressed(viewOf(labelled).states)).toEqual([]);
    expect(pressed(viewOf(labelled).labels)).toEqual(["agentic-workflows"]);
    expect(pressed(viewOf(stated).states)).toEqual(["Open"]);
    expect(pressed(viewOf(stated).labels)).toEqual(["Any label"]);
  });

  it("everyChoiceOnTheScreen.carriesAnActionThatMakesItThePressedOne", () => {
    const view = viewOf(initialBoard);

    for (const choice of [...view.states, ...view.labels, ...view.fixtures]) {
      const next = viewOf(boardReducer(initialBoard, choice.action));
      expect(pressed([...next.states, ...next.labels, ...next.fixtures]), choice.text).toContain(choice.text);
    }
  });

  it("aChoiceThatIsAlreadyPressed.carriesNoChange", () => {
    const state = run(filter(OPEN));
    const view = viewOf(state);

    for (const choice of [...view.states, ...view.labels, ...view.fixtures].filter((candidate) => candidate.pressed)) {
      expect(boardReducer(state, choice.action), choice.text).toBe(state);
    }
  });

  it("theSameFilterTwice.isTheSameStateObjectSoNothingIsAnnouncedAgain", () => {
    const once = run(filter(OPEN));

    expect(boardReducer(once, filter(OPEN))).toBe(once);
  });
});

/**
 * "All" is the way back from any filter, and its pressed state is a promise: aria-pressed="true" tells a screen reader that the
 * board is not filtered. The board shows one filter at a time, so while a label (or Open, or Closed) is applied "All" must read
 * as not pressed, and pressing it must clear that filter. It once read as pressed while a label hid nine of the ten issues, and
 * pressing it did nothing.
 */
describe("the All button", () => {
  const allOf = (state: BoardState): Choice => {
    const found = viewOf(state).states.find((choice) => choice.text === "All");
    if (!found) throw new Error("the State group has no All button");
    return found;
  };
  const labelled = run(filter(label("agentic-workflows")));
  /** Every filter each board offers: nothing, Open, Closed and each label it carries, each named by the board it is on. */
  const everyFilter = FIXTURE_CHOICES.flatMap(({ id }) =>
    [ALL, OPEN, CLOSED, ...labelsOf(boardOf(id)).map(label)].map(
      (to) => [`${id} ${to.kind === "label" ? `label ${to.label}` : to.kind === "state" ? to.state : "all"}`, id, to] as const,
    ),
  );

  it("whileALabelIsTheFilter.isNotPressedBecauseNineOfTheTenIssuesAreHidden", () => {
    expect(viewOf(labelled).rows).toHaveLength(1);
    expect(allOf(labelled).pressed).toBe(false);
  });

  it("whileALabelIsTheFilter.carriesTheAllFilterSoPressingItIsAChangeAndNotARepeat", () => {
    expect(allOf(labelled).action).toEqual(filter(ALL));
    expect(boardReducer(labelled, allOf(labelled).action)).not.toBe(labelled);
  });

  it("pressedWhileALabelIsTheFilter.showsEveryIssueAgain", () => {
    const next = boardReducer(labelled, allOf(labelled).action);

    expect(numbers(next)).toEqual([48, 49, 50, 51, 52, 53, 54, 59, 55, 66]);
    expect(viewOf(next).summary).toBe("All: 10 of 10 issues");
  });

  it("pressedWhileALabelIsTheFilter.putsAllAndAnyLabelBackAsThePressedOnes", () => {
    const next = viewOf(boardReducer(labelled, allOf(labelled).action));

    expect(pressed(next.states)).toEqual(["All"]);
    expect(pressed(next.labels)).toEqual(["Any label"]);
  });

  it("pressedWhileALabelIsTheFilter.saysWhatIsOnScreenNow", () => {
    const { action } = allOf(labelled);

    expect(messageOf(boardReducer(labelled, action), action)).toBe("All: 10 of 10 issues. 4 ready, 2 blocked, 4 closed.");
  });

  it("whileTheLabelEveryIssueCarriesIsTheFilter.isStillNotPressed_theFilterIsTheLabelAlthoughNothingIsHidden", () => {
    const everyIssue = run(filter(label("documentation")));

    expect(numbers(everyIssue)).toHaveLength(10);
    expect(viewOf(everyIssue).summary).toBe("Label documentation: 10 of 10 issues");
    expect(allOf(everyIssue).pressed).toBe(false);
    expect(viewOf(boardReducer(everyIssue, allOf(everyIssue).action)).summary).toBe("All: 10 of 10 issues");
  });

  it("whenNothingIsFiltered.isPressedAndPressingItChangesNothing", () => {
    expect(allOf(initialBoard).pressed).toBe(true);
    expect(boardReducer(initialBoard, allOf(initialBoard).action)).toBe(initialBoard);
  });

  it.each(everyFilter)("%s.allIsPressedOnlyForTheAllFilter", (_name, id, to) => {
    expect(allOf(run(fixture(id), filter(to))).pressed).toBe(to.kind === "all");
  });

  it.each(everyFilter)("%s.pressingAllShowsEveryIssueOfTheBoard", (_name, id, to) => {
    const state = run(fixture(id), filter(to));

    expect(numbers(boardReducer(state, allOf(state).action))).toHaveLength(boardOf(id).issues.length);
  });
});

describe("the note about a hidden dependency", () => {
  it("open.saysThat53IsReadyBecause52IsClosedAndNotAbsentAndReadinessRunsOnAllTenFirst", () => {
    expect(viewOf(run(filter(OPEN))).note).toBe(
      "#53 is ready because #52 is closed (hidden here, not absent) — readiness runs on all 10 issues first.",
    );
  });

  it("theLabel.saysTheSame", () => {
    expect(viewOf(run(filter(label("agentic-workflows")))).note).toContain("#53 is ready because #52 is closed (hidden here, not absent)");
  });

  it.each([["all", ALL], ["closed", CLOSED]])("%s.hasNoNote", (_name, to) => {
    expect(viewOf(run(filter(to))).note).toBeNull();
  });
});

describe("the adversarial board", () => {
  it("switching.isOneReadyRowWhoseTitleIsTheHostileTextUntouched", () => {
    const view = viewOf(run(fixture("adversarial")));

    expect(view.rows).toHaveLength(1);
    expect(view.rows[0]).toMatchObject({ number: HOSTILE_ISSUE, title: HOSTILE_TITLE, status: "ready" });
    expect(view.summary).toBe("All: 1 of 1 issue");
    expect(pressed(view.fixtures)).toEqual(["Adversarial board"]);
  });

  it("switching.offersItsOwnLabelAsAChoice", () => {
    expect(viewOf(run(fixture("adversarial"))).labels.map((choice) => choice.text)).toEqual([
      "Any label",
      "<b>bold-label</b>",
    ]);
  });

  it("switching.startsTheNewBoardFromAllAndAnyLabelWithNothingInspected", () => {
    const state = run(filter(label("agentic-workflows")), inspect(53), fixture("adversarial"));

    expect(state.filter).toEqual(ALL);
    expect(state.inspected).toBeNull();
    expect(pressed(viewOf(state).states)).toEqual(["All"]);
  });

  it("switchingToTheBoardAlreadyShown.changesNothing", () => {
    expect(boardReducer(initialBoard, fixture("epic-001"))).toBe(initialBoard);
  });

  it("switchingBack.isTheEpicBoardAtAllAgain", () => {
    expect(numbers(run(fixture("adversarial"), fixture("epic-001")))).toHaveLength(10);
  });

  it("closed.onTheAdversarialBoard.isEmptyAndSaysSo", () => {
    const state = run(fixture("adversarial"), filter(CLOSED));

    expect(numbers(state)).toEqual([]);
    expect(viewOf(state).summary).toBe("Closed: 0 of 1 issue");
  });

  it("theHostileLabel.isAChoiceThatShowsTheOneIssueAndNamesItselfAsTextInTheSummary", () => {
    const state = run(fixture("adversarial"), filter(label("<b>bold-label</b>")));

    expect(numbers(state)).toEqual([999]);
    expect(viewOf(state).summary).toBe("Label <b>bold-label</b>: 1 of 1 issue");
    expect(messageOf(state, filter(label("<b>bold-label</b>")))).toBe("Label <b>bold-label</b>: 1 of 1 issue. 1 ready.");
    expect(pressed(viewOf(state).labels)).toEqual(["<b>bold-label</b>"]);
  });
});

describe("the inspector", () => {
  it("inspecting999OnTheAdversarialBoard.showsTheRawTitleAndTheEncodedOneAsText", () => {
    const view = viewOf(run(fixture("adversarial"), inspect(HOSTILE_ISSUE)));

    expect(view.inspector?.number).toBe(999);
    expect(view.inspector?.title.raw).toBe(HOSTILE_TITLE);
    expect(view.inspector?.title.encoded).toBe(HOSTILE_ENCODED);
    expect(view.inspector?.title.kinds.map((kind) => kind.entity)).toEqual(["&amp;", "&lt;", "&gt;", "&quot;", "&#39;"]);
    expect(view.rows[0]?.inspected).toBe(true);
  });

  it("inspecting999.alsoShowsItsHostileLabelRawAndEncoded", () => {
    const view = viewOf(run(fixture("adversarial"), inspect(HOSTILE_ISSUE)));

    expect(view.inspector?.labels.map((entry) => [entry.raw, entry.encoded])).toEqual([
      ["<b>bold-label</b>", "&lt;b&gt;bold-label&lt;/b&gt;"],
    ]);
  });

  it("inspecting53.showsABenignTitleUnchangedAndItsSyntheticDetailsAsSynthetic", () => {
    const view = viewOf(run(inspect(53)));

    expect(view.inspector?.title.raw).toBe("Lab 24 - notification funnel and executable tasks (EPIC-001 U4)");
    expect(view.inspector?.title.kinds).toEqual([]);
    expect(view.inspector?.dependsOn).toEqual([{ number: 52, state: "closed" }]);
    expect(view.inspector?.synthetic).toEqual({ pullRequests: [], checks: [] });
  });

  it("inspecting55.showsEachDependencyWithItsStateOnTheWholeBoardEvenWhenTheFilterHidesIt", () => {
    const view = viewOf(run(filter(OPEN), inspect(55)));

    expect(view.inspector?.dependsOn).toEqual([
      { number: 49, state: "open" },
      { number: 50, state: "open" },
      { number: 51, state: "closed" },
      { number: 52, state: "closed" },
      { number: 53, state: "open" },
      { number: 54, state: "open" },
      { number: 59, state: "open" },
    ]);
  });

  it("inspecting59.carriesItsSyntheticPullRequestAndChecks", () => {
    const view = viewOf(run(inspect(59)));

    expect(view.inspector?.synthetic.pullRequests).toEqual([
      { number: 63, state: "open", title: "Lab 26: Copilot App canvases for SDLC operations" },
    ]);
    expect(view.inspector?.synthetic.checks).toEqual([
      { name: "ci / lab-structure", conclusion: "success" },
      { name: "ci / packaging", conclusion: "pending" },
    ]);
  });

  it("inspectingTheRowAgain.closesTheInspector", () => {
    const state = run(inspect(53), inspect(53));

    expect(state.inspected).toBeNull();
    expect(viewOf(state).inspector).toBeNull();
  });

  it("inspectingAnotherRow.movesTheInspector", () => {
    expect(run(inspect(53), inspect(59)).inspected).toBe(59);
  });

  it("inspectingARowTheFilterHides.changesNothing", () => {
    const state = run(filter(CLOSED));

    expect(boardReducer(state, inspect(53))).toBe(state);
  });

  it("inspectingAnIssueTheBoardDoesNotHold.changesNothing", () => {
    expect(boardReducer(initialBoard, inspect(12345))).toBe(initialBoard);
  });

  it("aFilterThatHidesTheInspectedRow.closesTheInspector_andOneThatKeepsItLeavesItOpen", () => {
    expect(run(inspect(53), filter(CLOSED)).inspected).toBeNull();
    expect(run(inspect(53), filter(OPEN)).inspected).toBe(53);
  });
});

describe("completing the step", () => {
  const finish = (...first: BoardAction[]): BoardState => run(...first, fixture("adversarial"), inspect(HOSTILE_ISSUE));

  it("openClosedThenTheHostileRow.completes", () => {
    expect(isComplete(finish(filter(OPEN), filter(CLOSED)))).toBe(true);
  });

  it("closedOpenThenTheHostileRow.completes", () => {
    expect(isComplete(finish(filter(CLOSED), filter(OPEN)))).toBe(true);
  });

  it("theFiltersAppliedAfterSwitchingToTheAdversarialBoard.count", () => {
    expect(isComplete(run(fixture("adversarial"), filter(OPEN), filter(CLOSED), filter(ALL), inspect(HOSTILE_ISSUE)))).toBe(true);
  });

  it.each([
    ["no filter", []],
    ["open only", [filter(OPEN)]],
    ["closed only", [filter(CLOSED)]],
    ["a label only", [filter(label("agentic-workflows"))]],
  ] as const)("%s.beforeTheHostileRow.isNotComplete", (_name, actions) => {
    expect(isComplete(finish(...actions))).toBe(false);
  });

  it("openAndClosedButNeverTheHostileRow.isNotComplete", () => {
    expect(isComplete(run(filter(OPEN), filter(CLOSED), inspect(53), fixture("adversarial")))).toBe(false);
  });

  it("inspectingAnotherRowDoesNotCountForTheHostileOne", () => {
    expect(run(filter(OPEN), filter(CLOSED), filter(ALL), inspect(53)).seen.hostile).toBe(false);
  });

  it("closingTheInspectorKeepsWhatWasSeen", () => {
    expect(isComplete(run(filter(OPEN), filter(CLOSED), fixture("adversarial"), inspect(999), inspect(999)))).toBe(true);
  });

  it("switchingBoardsKeepsWhatWasSeen", () => {
    const state = run(filter(OPEN), filter(CLOSED), fixture("adversarial"), inspect(999), fixture("epic-001"));

    expect(state.seen).toEqual({ open: true, closed: true, hostile: true });
  });

  it("theChecklist.ticksEachItemAsItIsDone", () => {
    const todo = (state: BoardState): [string, boolean][] => viewOf(state).todo.map((item) => [item.text, item.done]);

    expect(todo(run(filter(OPEN)))).toEqual([
      ["Applied Open", true],
      ["Apply Closed (EPIC-001)", false],
      ["Adversarial: inspect #999", false],
    ]);
    expect(todo(finish(filter(OPEN), filter(CLOSED)))).toEqual([
      ["Applied Open", true],
      ["Applied Closed", true],
      ["Inspected #999", true],
    ]);
  });
});

describe("the line under the encoded text", () => {
  it("encodedLine.theHostileTitle.listsEachCharacterAndTheEntityItBecame", () => {
    expect(encodedLine(escapeReport(HOSTILE_TITLE))).toBe(
      "Encoded: & → &amp; · < → &lt; · > → &gt; · \" → &quot; · ' → &#39;",
    );
  });

  it("encodedLine.aBenignTitle.saysNothingWasChanged", () => {
    expect(encodedLine(escapeReport("plain text"))).toBe("No special characters, so the output is the same text.");
  });

  it("encodedLine.oneCharacter.listsOnlyThatOne", () => {
    expect(encodedLine(escapeReport("a < b"))).toBe("Encoded: < → &lt;");
  });
});

describe("what the learner is told", () => {
  const said = (action: BoardAction, before: BoardState = initialBoard): string =>
    messageOf(boardReducer(before, action), action);

  it("open.saysTheCountAndHowManyAreReadyAndBlocked", () => {
    expect(said(filter(OPEN))).toBe("Open: 6 of 10 issues. 4 ready, 2 blocked.");
  });

  it("closed.saysTheCountAndThatTheyAreClosed", () => {
    expect(said(filter(CLOSED))).toBe("Closed: 4 of 10 issues. 4 closed.");
  });

  it("all.saysEveryKind", () => {
    expect(said(filter(ALL), run(filter(OPEN)))).toBe("All: 10 of 10 issues. 4 ready, 2 blocked, 4 closed.");
  });

  it("theLabel.saysTheCount", () => {
    expect(said(filter(label("agentic-workflows")))).toBe("Label agentic-workflows: 1 of 10 issues. 1 ready.");
  });

  it("aFilterThatMatchesNothing.saysSo", () => {
    expect(said(filter(CLOSED), run(fixture("adversarial")))).toBe("Closed: 0 of 1 issue. No issue matches.");
  });

  it("switchingBoards.saysWhichAndHowMany", () => {
    expect(said(fixture("adversarial"))).toBe("Adversarial board loaded: 1 issue.");
    expect(said(fixture("epic-001"), run(fixture("adversarial")))).toBe("EPIC-001 board loaded: 10 issues.");
  });

  it("inspecting.saysWhichIssueAndThatTheTextIsShownAsText", () => {
    expect(said(inspect(53))).toBe("Inspecting #53. Its raw title and its escaped form are shown as text.");
  });

  it("closingTheInspector.saysSo", () => {
    expect(said(inspect(53), run(inspect(53)))).toBe("Inspector closed.");
  });
});
