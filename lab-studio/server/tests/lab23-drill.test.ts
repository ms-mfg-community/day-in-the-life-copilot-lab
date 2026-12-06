import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { DRILL_EDITS, type DrillEditId } from "../../client/src/labs/sims/lab23/fixture-drill.js";
import { FIXTURE_OVERLAY } from "../../client/src/labs/sims/lab23/fixture-overlay.js";
import {
  STAGES,
  STAGE_COMMANDS,
  applyDrillEdit,
  initialState,
  overlayOf,
  reduce,
  stageEnabled,
  stageStatus,
  type DrillAction,
  type DrillState,
} from "../../client/src/labs/sims/lab23/drill.js";
import { checkResolve } from "../../client/src/labs/sims/lab23/overlay.js";
import type { Stage } from "../../client/src/labs/sims/lab23/overlay.js";

/**
 * The pure state machine behind Lab 23's "Try a broken overlay" tab (spec B2). The learner changes one line of the overlay, then
 * presses Add, Resolve and Run in that order. Each stage checks only its own part, so each of the three edits is caught at a
 * different stage, and changing the edit clears every result downstream of it. The drill is isolated: it never reads or writes
 * the runner's state and never starts a run. lab23-fixture-parity.test.ts holds the edits to the real overlay's lines.
 */

const edit = (id: DrillEditId): DrillAction => ({ type: "edit", edit: id });
const restore: DrillAction = { type: "restore" };
const press = (stage: Stage): DrillAction => ({ type: "stage", stage });
const add = press("add");
const resolveStage = press("resolve");
const run = press("run");

const play = (...actions: readonly DrillAction[]): DrillState => actions.reduce(reduce, initialState());

describe("the drill before anything is pressed", () => {
  it("initial.noEditAndNoResult", () => {
    expect(initialState()).toMatchObject({ edit: null, results: { add: null, resolve: null, run: null }, seq: 0 });
    expect(overlayOf(initialState())).toEqual(FIXTURE_OVERLAY);
  });

  it("initial.onlyAddCanBePressedAndTheOthersWaitForTheStageBeforeThem", () => {
    const state = initialState();

    expect(STAGES.map((stage) => stageEnabled(state, stage))).toEqual([true, false, false]);
    expect(STAGES.map((stage) => stageStatus(state, stage))).toEqual([
      { kind: "todo", text: "not run yet" },
      { kind: "waiting", text: "waits for Add" },
      { kind: "waiting", text: "waits for Resolve" },
    ]);
  });

  it("stages.eachRunsTheCommandTheLabTypesForIt", () => {
    expect({ ...STAGE_COMMANDS }).toEqual({
      add: "specify workflow overlay add",
      resolve: "specify workflow resolve speckit",
      run: "specify workflow run speckit",
    });
  });
});

describe("with no edit, the fixture passes all three stages in order", () => {
  it("fixture.addThenResolveThenRun.passesEachAndOpensTheNext", () => {
    const afterAdd = play(add);
    expect(afterAdd.results.add).toMatchObject({ ok: true, headline: "passed" });
    expect(stageEnabled(afterAdd, "resolve")).toBe(true);

    const afterResolve = reduce(afterAdd, resolveStage);
    expect(afterResolve.results.resolve?.output[0]).toBe("✓ Resolved speckit: 10 steps, 4 from project:contoso-stages.");
    expect(stageEnabled(afterResolve, "run")).toBe(true);

    const afterRun = reduce(afterResolve, run);
    expect(afterRun.results.run).toMatchObject({ ok: true, headline: "accepted" });
    expect(STAGES.map((stage) => stageStatus(afterRun, stage).text)).toEqual(["✓ passed", "✓ passed", "✓ accepted"]);
  });

  it("fixture.pressingOutOfOrder.changesNothing", () => {
    const state = initialState();

    expect(reduce(state, resolveStage)).toBe(state);
    expect(reduce(state, run)).toBe(state);
    const added = play(add);
    expect(reduce(added, run)).toBe(added);
  });
});

describe("id: contoso.stages is refused at Add", () => {
  const broken = (): DrillState => play(edit("dotted-id"), add);

  it("dottedId.add.refusesTheDotAndNothingGetsInstalled", () => {
    expect(broken().results.add).toMatchObject({ ok: false, headline: "refused" });
    expect(broken().results.add?.output).toEqual([
      "Error: overlay id 'contoso.stages' is not valid: it takes lowercase letters, digits and hyphens only.",
    ]);
  });

  it("dottedId.afterAdd.resolveAndRunAreBlockedBecauseNothingWasAdded", () => {
    const state = broken();

    expect(STAGES.map((stage) => stageEnabled(state, stage))).toEqual([true, false, false]);
    expect(stageStatus(state, "resolve")).toEqual({ kind: "blocked", text: "blocked: Add refused it" });
    expect(stageStatus(state, "run")).toEqual({ kind: "waiting", text: "waits for Resolve" });
    expect(reduce(state, resolveStage)).toBe(state);
  });
});

describe("insert_after: epic on the second edit passes Add and fails Resolve", () => {
  const broken = (): DrillState => play(edit("anchor-on-epic"), add, resolveStage);

  it("anchorOnEpic.add.passes", () => {
    expect(play(edit("anchor-on-epic"), add).results.add?.ok).toBe(true);
  });

  it("anchorOnEpic.resolve.failsWithTheEditOneBaseAnchorError", () => {
    expect(broken().results.resolve).toMatchObject({ ok: false, headline: "refused" });
    expect(broken().results.resolve?.output).toEqual([
      "Error: Overlay 'contoso-stages' has invalid edits:",
      "  - Edit 1: anchor 'epic' does not match any base step id.",
      "Edit numbers count from 0: Edit 1 is the second edit.",
    ]);
  });

  it("anchorOnEpic.run.isBlockedBecauseResolveRefusedIt", () => {
    const state = broken();

    expect(stageEnabled(state, "run")).toBe(false);
    expect(stageStatus(state, "run")).toEqual({ kind: "blocked", text: "blocked: Resolve refused it" });
    expect(reduce(state, run)).toBe(state);
  });
});

describe("on_reject: rework on review-qa alone passes Add, resolves to the same ten nodes, then fails Run", () => {
  const reworked = (): DrillState => play(edit("rework-policy"), add, resolveStage, run);

  it("rework.add.passes", () => {
    expect(reworked().results.add?.ok).toBe(true);
  });

  it("rework.resolve.passesWithTheSameTenNodesAsTheFixture", () => {
    expect(reworked().results.resolve?.ok).toBe(true);
    expect(reworked().results.resolve?.output).toEqual(checkResolve(FIXTURE_OVERLAY).output);
    expect(reworked().results.resolve?.output[1]).toBe(
      "epic → review-epic → specify → review-spec → plan → review-plan → tasks → implement → qa-review → review-qa",
    );
  });

  it("rework.run.failsWithTheAllowedValuesAndWritesNoRunState", () => {
    expect(reworked().results.run).toMatchObject({ ok: false, headline: "refused" });
    expect(reworked().results.run?.output).toEqual([
      "Error: overlay 'contoso-stages': 'on_reject' must be 'abort', 'skip', or 'retry' (found 'rework').",
      "No run state was written.",
    ]);
  });

  it("rework.onlyReviewQaChanges.reviewEpicStillSaysRetry", () => {
    const overlay = overlayOf(play(edit("rework-policy")));

    expect(overlay.edits.map((e) => [e.stepId, e.onReject])).toEqual([
      ["epic", null],
      ["review-epic", "retry"],
      ["qa-review", null],
      ["review-qa", "rework"],
    ]);
  });

  it("rework.restoringRetry.letsRunBeAccepted", () => {
    const state = play(edit("rework-policy"), add, resolveStage, run, restore, add, resolveStage, run);

    expect(state.edit).toBeNull();
    expect(state.results.run).toMatchObject({ ok: true, headline: "accepted" });
  });
});

describe("changing the edit clears every result downstream of it", () => {
  const allPassed = (): DrillState => play(add, resolveStage, run);

  it("edit.afterAllThreePassed.clearsAddResolveAndRun", () => {
    const state = reduce(allPassed(), edit("rework-policy"));

    expect(state.results).toEqual({ add: null, resolve: null, run: null });
    expect(STAGES.map((stage) => stageEnabled(state, stage))).toEqual([true, false, false]);
  });

  it("restore.afterAFailure.clearsEveryResultAndRestoresTheFixture", () => {
    const state = reduce(play(edit("rework-policy"), add, resolveStage, run), restore);

    expect(state.results).toEqual({ add: null, resolve: null, run: null });
    expect(overlayOf(state)).toEqual(FIXTURE_OVERLAY);
  });

  it("edit.switchingFromOneEditToAnother.clearsToo", () => {
    const state = reduce(play(edit("anchor-on-epic"), add, resolveStage), edit("dotted-id"));

    expect(state.edit).toBe("dotted-id");
    expect(state.results).toEqual({ add: null, resolve: null, run: null });
  });

  it("edit.choosingTheEditAlreadyApplied.changesNothingAndKeepsTheResults", () => {
    const state = play(edit("rework-policy"), add);

    expect(reduce(state, edit("rework-policy"))).toBe(state);
  });

  it("restore.withNothingToRestore.changesNothing", () => {
    const state = play(add);

    expect(reduce(state, restore)).toBe(state);
  });

  it("stage.pressedAgainWithTheSameEdit.givesTheSameResultAndKeepsTheStagesAfterIt", () => {
    const state = allPassed();
    const again = reduce(state, add);

    expect(again.results).toEqual(state.results);
    expect(again.seq).toBe(state.seq + 1);
  });
});

describe("each edit is caught at one stage, and the walk stops there", () => {
  type Reached = "ok" | "refused" | "not reached";

  /** Press Add, Resolve and Run in order on the overlay with one edit: a stage the walk is blocked before is never reached. */
  const walk = (id: DrillEditId): Record<Stage, Reached> => {
    const state = STAGES.reduce((walked, stage) => reduce(walked, press(stage)), play(edit(id)));
    const reached = (stage: Stage): Reached => {
      const result = state.results[stage];
      return result === null ? "not reached" : result.ok ? "ok" : "refused";
    };
    return { add: reached("add"), resolve: reached("resolve"), run: reached("run") };
  };

  it.each([
    ["dotted-id", { add: "refused", resolve: "not reached", run: "not reached" }],
    ["anchor-on-epic", { add: "ok", resolve: "refused", run: "not reached" }],
    ["rework-policy", { add: "ok", resolve: "ok", run: "refused" }],
  ] as const)("matrix.%s.isCaughtWhereTheLabSays", (id, expected) => {
    expect(walk(id)).toEqual(expected);
  });

  it("matrix.noEdit.reachesAndPassesAllThree", () => {
    const state = STAGES.reduce((walked, stage) => reduce(walked, press(stage)), initialState());

    expect(STAGES.map((stage) => state.results[stage]?.ok)).toEqual([true, true, true]);
  });
});


describe("the three edits are single lines of the overlay and change nothing else", () => {
  it("edits.areTheThreeTheSpecNames", () => {
    expect(DRILL_EDITS.map((e) => e.id)).toEqual(["dotted-id", "anchor-on-epic", "rework-policy"]);
    expect(DRILL_EDITS.map((e) => e.label)).toEqual(["id: contoso.stages", "insert_after: epic", "on_reject: rework"]);
  });

  it.each(DRILL_EDITS)("edit.$id.changesOneLineAndItsLabelIsTheEditedText", (drillEdit) => {
    expect(drillEdit.before).not.toBe(drillEdit.after);
    expect(drillEdit.after).toContain(drillEdit.label);
    expect(drillEdit.line).toBeGreaterThan(0);
  });

  it("applyDrillEdit.dottedId.changesTheIdAlone", () => {
    expect(applyDrillEdit(FIXTURE_OVERLAY, "dotted-id")).toEqual({ ...FIXTURE_OVERLAY, id: "contoso.stages" });
  });

  it("applyDrillEdit.anchorOnEpic.changesTheSecondEditsOperationAndAnchorAlone", () => {
    const edited = applyDrillEdit(FIXTURE_OVERLAY, "anchor-on-epic");

    expect(edited.edits[1]).toEqual({ operation: "insert_after", anchor: "epic", stepId: "review-epic", onReject: "retry" });
    expect(edited.edits.filter((_e, i) => i !== 1)).toEqual(FIXTURE_OVERLAY.edits.filter((_e, i) => i !== 1));
    expect({ ...edited, edits: [] }).toEqual({ ...FIXTURE_OVERLAY, edits: [] });
  });

  it("applyDrillEdit.reworkPolicy.changesReviewQasOnRejectAlone", () => {
    const edited = applyDrillEdit(FIXTURE_OVERLAY, "rework-policy");

    expect(edited.edits[3]).toEqual({ operation: "insert_after", anchor: "implement", stepId: "review-qa", onReject: "rework" });
    expect(edited.edits.filter((_e, i) => i !== 3)).toEqual(FIXTURE_OVERLAY.edits.filter((_e, i) => i !== 3));
  });

  it("applyDrillEdit.noEdit.isTheFixtureItself", () => {
    expect(applyDrillEdit(FIXTURE_OVERLAY, null)).toBe(FIXTURE_OVERLAY);
  });

  it("applyDrillEdit.neverChangesTheFixture", () => {
    const frozen = JSON.stringify(FIXTURE_OVERLAY);

    for (const drillEdit of DRILL_EDITS) applyDrillEdit(FIXTURE_OVERLAY, drillEdit.id);

    expect(JSON.stringify(FIXTURE_OVERLAY)).toBe(frozen);
  });
});

describe("what each action says, in words, for the live region", () => {
  it("notices.anEdit.namesTheLineAndSaysTheResultsAreCleared", () => {
    expect(play(edit("rework-policy")).notice).toBe(
      "Changed line 74 of contoso-stages.yml to on_reject: rework. The stage results are cleared: run Add, Resolve and Run again.",
    );
    expect(play(edit("rework-policy"), restore).notice).toBe(
      "Restored line 74 of contoso-stages.yml to on_reject: retry. The stage results are cleared: run Add, Resolve and Run again.",
    );
  });

  it("notices.aStage.saysItsVerdictAndWhatItPrinted", () => {
    expect(play(add).notice).toBe("Add passed. Added overlay 'contoso-stages' (simulated): its manifest shape is valid.");
    expect(play(edit("dotted-id"), add).notice).toBe(
      "Add refused. Error: overlay id 'contoso.stages' is not valid: it takes lowercase letters, digits and hyphens only.",
    );
    expect(play(edit("rework-policy"), add, resolveStage, run).notice).toBe(
      "Run refused. Error: overlay 'contoso-stages': 'on_reject' must be 'abort', 'skip', or 'retry' (found 'rework'). No run state was written.",
    );
  });

  it("seq.countsAcceptedActionsOnly", () => {
    expect(play(edit("dotted-id"), add, resolveStage, run).seq).toBe(2);
    expect(play(restore, resolveStage).seq).toBe(0);
  });

  it("reduce.neverChangesTheStateItWasGiven", () => {
    const state = play(edit("rework-policy"), add);
    const frozen = JSON.stringify(state);

    reduce(state, resolveStage);
    reduce(state, restore);

    expect(JSON.stringify(state)).toBe(frozen);
  });
});

describe("the drill is isolated from the runner", () => {
  it("source.theDrillImportsNothingOfTheRunnersRunStateOrItsQaVerdict", () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const source = readFileSync(resolve(here, "../../client/src/labs/sims/lab23/drill.ts"), "utf8");

    expect(source).not.toMatch(/from\s+["']\.\/(runner|run-state|fixture-qa)/);
  });

  it("run.evenWhenAccepted.startsNoRunAndWritesNoState", () => {
    const accepted = play(add, resolveStage, run).results.run;

    expect(accepted?.output.join(" ")).toContain("This drill starts none");
    expect(Object.keys(play(add, resolveStage, run)).sort()).toEqual(["edit", "lastAction", "notice", "results", "seq"]);
  });
});
