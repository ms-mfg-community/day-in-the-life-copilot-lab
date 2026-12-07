import { describe, expect, it } from "vitest";
import {
  ABRIDGED,
  ADD_COMMAND,
  ARCHIVE_URL,
  ENTER_COMMAND,
  INIT_COMMAND,
  LIST_COMMAND,
  NO_PRESETS,
  PROJECT_DIR,
  PROJECT_READY,
  URL_WARNING,
} from "../../client/src/labs/sims/lab22/fixture-init.js";
import {
  GREEN_VERDICT,
  INIT_STEPS,
  NOT_FETCHED,
  PRESET_RULE,
  REPAIR_HEADING,
  initAnnouncement,
  initBlocks,
  initialInit,
  reduceInit,
  stepState,
  type InitScene,
  type InitStep,
} from "../../client/src/labs/sims/lab22/init.js";

/**
 * The green-exit drill's decisions, apart from the component that renders them: which step is next, what each shows, and the
 * words a screen reader hears. lab22-init-parity.test.ts holds the lab's own words in the fixture to labs/lab22.md.
 */

const STEPS: readonly InitStep[] = [0, 1, 2];
const at = (stage: 0 | 1 | 2 | 3): InitScene => ({ stage });
const play = (...steps: readonly InitStep[]): InitScene => steps.reduce(reduceInit, initialInit);
const texts = (scene: InitScene): string[] => initBlocks(scene).flatMap((block) => block.rows.map((row) => row.text));

describe("the order of the three steps", () => {
  it("steps.theNames.areTheThreeTheLabsTrapIsTaughtIn", () => {
    expect(INIT_STEPS).toEqual(["Run init", "Check installed presets", "Show correct archive command"]);
  });

  it("stepState.theFirstView.hasRunInitNextAndTheRestStillToCome", () => {
    expect(STEPS.map((step) => stepState(initialInit, step))).toEqual(["next", "todo", "todo"]);
  });

  it("stepState.afterTheFirstStep.marksItDoneAndTheSecondNext", () => {
    expect(STEPS.map((step) => stepState(at(1), step))).toEqual(["done", "next", "todo"]);
  });

  it("stepState.afterTheLastStep.hasNoStepNext", () => {
    expect(STEPS.map((step) => stepState(at(3), step))).toEqual(["done", "done", "done"]);
  });

  it("reduceInit.theThreeStepsInOrder.reachTheEnd", () => {
    expect(play(0, 1, 2).stage).toBe(3);
  });

  it.each([1, 2] as const)("reduceInit.step%i.isRefusedWhileAnEarlierStepIsStillToRun", (step) => {
    expect(reduceInit(initialInit, step)).toBe(initialInit);
  });

  it("reduceInit.theThirdStepBeforeTheSecond.isRefused", () => {
    const afterFirst = play(0);

    expect(reduceInit(afterFirst, 2)).toBe(afterFirst);
  });

  it("reduceInit.aStepAlreadyRun.isNotRunAgain", () => {
    const afterTwo = play(0, 1);

    expect([reduceInit(afterTwo, 0), reduceInit(afterTwo, 1)]).toEqual([afterTwo, afterTwo]);
  });

  it("reduceInit.anyStepAfterTheEnd.changesNothing", () => {
    const done = play(0, 1, 2);

    expect(STEPS.map((step) => reduceInit(done, step))).toEqual([done, done, done]);
  });
});

describe("what each step shows", () => {
  it("initBlocks.beforeAnyStep.showsNothing", () => {
    expect(initBlocks(initialInit)).toEqual([]);
  });

  it("initBlocks.eachStageAdds.oneBlockInOrder", () => {
    expect([1, 2, 3].map((stage) => initBlocks(at(stage as 1 | 2 | 3)).map((block) => block.id))).toEqual([
      ["init"],
      ["init", "list"],
      ["init", "list", "repair"],
    ]);
  });

  it("initBlocks.runInit.showsTheLabsCommandWithAUrlAsThePresetAndItsWarning", () => {
    const [init] = initBlocks(at(1));

    expect(init?.rows.map((row) => row.text)).toEqual([`$ ${INIT_COMMAND}`, URL_WARNING, ABRIDGED, PROJECT_READY]);
  });

  it("initBlocks.runInit.isGreenAndExitsZero", () => {
    const [init] = initBlocks(at(1));

    expect([init?.exit, init?.rows.at(-1)?.tone, init?.rows.some((row) => row.tone === "error")]).toEqual([0, "ok", false]);
  });

  it("initBlocks.theWarning.isAWarningToneNotAnError", () => {
    const [init] = initBlocks(at(1));

    expect(init?.rows.find((row) => row.text === URL_WARNING)?.tone).toBe("warn");
  });

  it("initBlocks.theElidedChecklist.isMarkedDim", () => {
    const [init] = initBlocks(at(1));

    expect(init?.rows.find((row) => row.text === ABRIDGED)?.tone).toBe("dim");
  });

  it("initBlocks.checkInstalledPresets.runsPresetListInsideDemoAndFindsNone", () => {
    const list = initBlocks(at(2))[1];

    expect(list?.rows.map((row) => row.text).slice(0, 2)).toEqual([`${PROJECT_DIR}$ ${LIST_COMMAND}`, NO_PRESETS]);
  });

  it("initBlocks.checkInstalledPresets.showsNoExitCodeBecauseOnlyInitsIsTheGreenTheLessonTurnsOn", () => {
    expect(initBlocks(at(2))[1]?.exit).toBeNull();
  });

  it("initBlocks.checkInstalledPresets.endsOnTheLesson", () => {
    expect(initBlocks(at(2))[1]?.verdict).toBe(GREEN_VERDICT);
    expect(GREEN_VERDICT).toBe("Project created; no preset installed.");
  });

  it("initBlocks.theEmptyList.endsOnAnElisionMarkerBecauseTheRealOutputGoesOnWithAHint", () => {
    expect(initBlocks(at(2))[1]?.rows.at(-1)).toEqual({ tone: "dim", text: ABRIDGED });
  });

  it("initBlocks.theGreenExitAndTheEmptyList.areOnScreenTogether", () => {
    const blocks = initBlocks(at(2));

    expect(blocks.map((block) => block.exit)).toEqual([0, null]);
    expect(blocks.flatMap((block) => block.rows.map((row) => row.text))).toEqual(
      expect.arrayContaining([PROJECT_READY, NO_PRESETS]),
    );
  });

  it("initBlocks.initBeforeTheList.leavesTheWarningOnScreenAfterTheListRuns", () => {
    expect(texts(at(2))).toContain(URL_WARNING);
  });
});

describe("the repair", () => {
  const repair = (): ReturnType<typeof initBlocks>[number] => initBlocks(at(3))[2] ?? { id: "repair", heading: null, rows: [], exit: null, verdict: null };

  it("repair.theHeading.namesDemoAsTheTargetAndSaysItIsNotRun", () => {
    expect(repair().heading).toBe(REPAIR_HEADING);
    expect(repair().heading).toMatch(/demo\/.*not run/);
  });

  it("repair.theCommands.areCdDemoThenPresetAddFromTheArchive", () => {
    expect(repair().rows.slice(0, 2).map((row) => row.text)).toEqual([`$ ${ENTER_COMMAND}`, `$ ${ADD_COMMAND}`]);
  });

  it("repair.theForm.isPresetAddFromAndNotInitPreset", () => {
    const commands = repair().rows.filter((row) => row.tone === "cmd").map((row) => row.text);

    expect(commands.some((text) => /specify preset add --from https:\/\/example\.com\/preset\.zip$/.test(text))).toBe(true);
    expect(commands.filter((text) => text.includes("--preset"))).toEqual([]);
  });

  it("repair.theRepair.isNeverRunSoItHasNoExitCode", () => {
    expect(repair().exit).toBeNull();
  });

  it("repair.theNotes.saySoNothingIsFetchedAndWhyInitPresetFailed", () => {
    expect(repair().rows.slice(2).map((row) => row.text)).toEqual([NOT_FETCHED, PRESET_RULE]);
  });

  it("repair.theUrl.isTheSameOneInitWasGiven", () => {
    expect(ADD_COMMAND.endsWith(ARCHIVE_URL) && INIT_COMMAND.endsWith(ARCHIVE_URL)).toBe(true);
  });

  it("repair.theTarget.isTheProjectInitCreated", () => {
    expect(INIT_COMMAND).toContain(`init ${PROJECT_DIR} `);
    expect(ENTER_COMMAND).toBe(`cd ${PROJECT_DIR}`);
  });
});

describe("nothing is fetched or claimed installed", () => {
  const everyStage = [1, 2, 3] as const;

  it.each(everyStage)("claims.stage%i.noRowSaysAnythingWasInstalledExceptTheEmptyList", (stage) => {
    const claims = texts(at(stage)).filter((text) => /install/i.test(text));

    expect(claims.every((text) => /No presets installed\.|Nothing is fetched or installed\./.test(text))).toBe(true);
  });

  it.each(everyStage)("claims.stage%i.noRowHasASuccessTickOrTheWordInstalledAsAFact", (stage) => {
    expect(texts(at(stage)).filter((text) => /✓|\bsuccessfully\b|\bdownloaded\b|\bfetched from\b/i.test(text))).toEqual([]);
  });

  it("claims.theOnlyGreenRow.isProjectReady", () => {
    const green = initBlocks(at(3)).flatMap((block) => block.rows).filter((row) => row.tone === "ok");

    expect(green.map((row) => row.text)).toEqual([PROJECT_READY]);
  });

  it("claims.theRepair.saysNothingIsFetchedOrInstalled", () => {
    expect(texts(at(3))).toContain("Nothing is fetched or installed.");
  });
});

describe("what a screen reader is told", () => {
  const said = (before: InitScene, step: InitStep): string => initAnnouncement(before, reduceInit(before, step), step);

  it("announcement.runInit.saysItWarnedPrintedProjectReadyAndExitedZero", () => {
    expect(said(initialInit, 0)).toBe("Ran specify init with a URL as --preset. It printed a warning, then Project ready, and exited 0.");
  });

  it("announcement.checkInstalledPresets.saysNoPresetIsInstalled", () => {
    expect(said(play(0), 1)).toBe("In demo, specify preset list says No presets installed. The green exit left no preset.");
  });

  it("announcement.showCorrectArchiveCommand.saysItIsNotRun", () => {
    expect(said(play(0, 1), 2)).toContain("Not run: nothing is fetched or installed.");
  });

  it("announcement.aStepAhead.saysWhichToRunFirst", () => {
    expect(said(initialInit, 2)).toBe('Run "Run init" first.');
  });

  it("announcement.aStepAlreadyRun.saysSo", () => {
    expect(said(play(0, 1), 0)).toBe("Run init already ran.");
  });

  it("announcement.theLastStepRunAgain.saysSo", () => {
    expect(said(play(0, 1, 2), 2)).toBe("Show correct archive command already ran.");
  });
});
