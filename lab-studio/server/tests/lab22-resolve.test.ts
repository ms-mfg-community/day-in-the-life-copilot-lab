import { describe, expect, it } from "vitest";
import {
  CORE_TEXT,
  CORE_TOKEN,
  GATE_HEADING,
  GOVERNANCE_HEADING,
  PLAN_WRAPPER,
  PRESET,
  SIGN_OFF_HEADING,
  SPEC_RISK_HEADING,
} from "../../client/src/labs/sims/lab22/fixture.js";
import {
  CANNOT_PRODUCE,
  COMPOSITION_ERROR,
  compose,
  flatten,
  orderOf,
  resolveLayers,
  visibleLines,
  wrapError,
  type Layer,
} from "../../client/src/labs/sims/lab22/resolve.js";
import {
  BROKEN_RESULT_SUMMARY,
  DRILL_STEPS,
  HIDDEN_BREAK_NOTE,
  HIDDEN_REPAIR_NOTE,
  SHOW_BREAK_STEP,
  SHOW_REPAIR_STEP,
  announcement,
  breakHidden,
  breakShown,
  cycleComplete,
  drillLabels,
  drillStage,
  initialScene,
  layersFor,
  reduce,
  repairHidden,
  resolveScene,
  type Action,
  type Scene,
} from "../../client/src/labs/sims/lab22/scene.js";

/**
 * The composition explorer's decisions, apart from the component that renders them: how a stack of layers composes (the
 * rules `specify preset resolve` follows), what a Scene resolves to, and which moves of the break-and-repair drill finish
 * the step. lab22-fixture-parity.test.ts holds the same logic to the real fixture files.
 */

const layer = (overrides: Partial<Layer> & Pick<Layer, "source" | "strategy" | "text">): Layer => ({
  file: `.specify/${overrides.source}.md`,
  names: { whole: overrides.source },
  illustrative: false,
  schematic: false,
  ...overrides,
});

const CORE = layer({ source: "core", strategy: "replace", text: "BASE" });
const play = (...actions: readonly Action[]): Scene => actions.reduce(reduce, initialScene);
const EDIT: Action = { type: "edit-source" };
const RESTORE: Action = { type: "restore-source" };
const REINSTALL: Action = { type: "reinstall" };

describe("compose: the rules of specify preset resolve", () => {
  it("compose.aTopLayerThatReplaces.winsOutrightAndIgnoresEveryLayerUnderIt", () => {
    const top = layer({ source: "top", strategy: "replace", text: "TOP" });

    const result = compose([top, layer({ source: "wrap", strategy: "wrap", text: `a${CORE_TOKEN}b` }), CORE]);

    expect(result.ok && flatten(result.segments)).toBe("TOP");
  });

  it("compose.aWrap.putsTheLowerLayerWhereTheTokenStands", () => {
    const wrap = layer({ source: "wrap", strategy: "wrap", text: `before\n${CORE_TOKEN}\nafter` });

    const result = compose([wrap, CORE]);

    expect(result.ok && flatten(result.segments)).toBe("before\nBASE\nafter");
  });

  it("compose.aWrap.replacesEveryOccurrenceOfTheToken", () => {
    const wrap = layer({ source: "wrap", strategy: "wrap", text: `${CORE_TOKEN}|${CORE_TOKEN}` });

    const result = compose([wrap, CORE]);

    expect(result.ok && flatten(result.segments)).toBe("BASE|BASE");
  });

  it("compose.aWrapWithoutItsToken.failsWithTheMessageTheCommandPrints", () => {
    const wrap = layer({ source: "contoso-sdd v1.0.0", strategy: "wrap", text: "no token here" });

    const result = compose([wrap, CORE]);

    expect(result).toEqual({ ok: false, error: wrapError("contoso-sdd v1.0.0") });
  });

  it("compose.append.putsTheFragmentAfterTheBaseSeparatedByABlankLine", () => {
    const append = layer({ source: "frag", strategy: "append", text: "FRAGMENT" });

    const result = compose([append, CORE]);

    expect(result.ok && flatten(result.segments)).toBe("BASE\n\nFRAGMENT");
  });

  it("compose.prepend.putsTheSameFragmentBeforeTheBaseSeparatedByABlankLine", () => {
    const prepend = layer({ source: "frag", strategy: "prepend", text: "FRAGMENT" });

    const result = compose([prepend, CORE]);

    expect(result.ok && flatten(result.segments)).toBe("FRAGMENT\n\nBASE");
  });

  it("compose.layersAboveTheBase.composeLowestFirst", () => {
    const append = layer({ source: "a", strategy: "append", text: "A" });
    const wrap = layer({ source: "w", strategy: "wrap", text: `[${CORE_TOKEN}]` });

    const result = compose([wrap, append, CORE]);

    expect(result.ok && flatten(result.segments)).toBe("[BASE\n\nA]");
  });

  it("compose.theBase.isTheNearestReplaceLayerSoAnExtensionUnderneathReplacesCore", () => {
    const extension = layer({ source: "ext", strategy: "replace", text: "EXT" });
    const wrap = layer({ source: "w", strategy: "wrap", text: `(${CORE_TOKEN})` });

    const result = compose([wrap, extension, CORE]);

    expect(result.ok && flatten(result.segments)).toBe("(EXT)");
  });

  it("compose.noLayersAtAll.hasNoBaseAndNoMessage", () => {
    expect(compose([])).toEqual({ ok: false });
  });

  it("compose.eachSegment.keepsTheNameAndSourceOfTheLayerThatWroteIt", () => {
    const wrap = layer({
      source: "w",
      strategy: "wrap",
      text: `up${CORE_TOKEN}down`,
      names: { whole: "wrapper", before: "gate", after: "sign-off" },
    });

    const result = compose([wrap, CORE]);

    expect(result.ok && result.segments.map(({ name, source }) => `${name}@${source}`)).toEqual([
      "gate@w",
      "core@core",
      "sign-off@w",
    ]);
  });
});

describe("visibleLines and orderOf", () => {
  it("visibleLines.blankLinesAndHorizontalRules.areLeftOut", () => {
    const segment = { source: "s", name: "n", text: "one\n\n---\n  \ntwo  \n", schematic: false };

    expect(visibleLines(segment)).toEqual(["one", "two"]);
  });

  it("orderOf.aSingleSegment.saysNothingBecauseNothingWasComposed", () => {
    expect(orderOf([{ source: "s", name: "replacement", text: "x", schematic: false }])).toBe("");
  });

  it("orderOf.aSegmentWithNothingToShow.isNotCountedInTheOrder", () => {
    const blank = { source: "s", name: "gate", text: "\n\n", schematic: false };
    const shown = { source: "s", name: "base", text: "x", schematic: false };

    expect(orderOf([blank, shown])).toBe("");
  });
});

describe("resolveScene: what each template resolves to", () => {
  it("planTemplate.withThePreset.resolvesToGateThenBaseThenSignOff", () => {
    const resolution = resolveScene(initialScene);

    expect(orderOf(resolution.segments)).toBe("gate → base → sign-off");
  });

  it("planTemplate.withThePreset.namesThePresetAsTheTopLayerAndListsCoreThenTheWrap", () => {
    const resolution = resolveScene(initialScene);

    expect({ top: resolution.topSource, chain: resolution.chain.map((c) => `${c.role}:${c.source}`) }).toEqual({
      top: PRESET.source,
      chain: ["base:core", `wrap:${PRESET.source}`],
    });
  });

  it("planTemplate.withThePreset.warnsOfNothing", () => {
    expect(resolveScene(initialScene).warnings).toEqual([]);
  });

  it("planTemplate.theWrapChain.pointsAtTheInstalledCopyNotTheFixture", () => {
    const resolution = resolveScene(initialScene);

    expect(resolution.chain[1]?.file).toBe(".specify/presets/contoso-sdd/templates/plan-template.md");
  });

  it("specTemplate.withThePreset.isReplacedOutrightAndCoreIsIgnored", () => {
    const resolution = resolveScene(reduce(initialScene, { type: "select", template: "spec-template" }));

    expect({
      chain: resolution.chain.map((c) => `${c.role}:${c.source}`),
      ignored: resolution.ignored.map((l) => l.source),
    }).toEqual({ chain: [`replace:${PRESET.source}`], ignored: ["core"] });
  });

  it("specTemplate.withThePreset.carriesTheRiskAndComplianceSectionCoreDoesNotHave", () => {
    const resolution = resolveScene(reduce(initialScene, { type: "select", template: "spec-template" }));
    const text = flatten(resolution.segments ?? []);

    expect(text).toContain(SPEC_RISK_HEADING);
  });

  it("tasksTemplate.asShipped.appendsTheGovernanceFragmentAfterTheBase", () => {
    const resolution = resolveScene(reduce(initialScene, { type: "select", template: "tasks-template" }));

    expect(orderOf(resolution.segments)).toBe("base → governance");
  });

  it("tasksTemplate.withPrepend.movesTheSameFragmentBeforeTheBase", () => {
    const scene = play({ type: "select", template: "tasks-template" }, { type: "strategy", strategy: "prepend" });

    expect(orderOf(resolveScene(scene).segments)).toBe("governance → base");
  });

  it("tasksTemplate.appendAndPrepend.useTheSameFragmentText", () => {
    const appended = resolveScene(play({ type: "select", template: "tasks-template" }));
    const prepended = resolveScene(
      play({ type: "select", template: "tasks-template" }, { type: "strategy", strategy: "prepend" }),
    );
    const fragment = (r: typeof appended): string | undefined =>
      r.segments?.find((s) => s.name === "governance")?.text.trim();

    expect(fragment(prepended)).toBe(fragment(appended));
  });

  it("tasksTemplate.theChainRoleOfTheFragment.followsTheStrategy", () => {
    const scene = play({ type: "select", template: "tasks-template" }, { type: "strategy", strategy: "prepend" });

    expect(resolveScene(scene).chain.map((c) => c.role)).toEqual(["base", "prepend"]);
  });

  it("anyTemplate.withNoLayerSwitchedOn.resolvesToCoreAloneAsTheBase", () => {
    const scene = play({ type: "toggle", layer: "preset" });

    const resolution = resolveScene(scene);

    expect({ top: resolution.topSource, roles: resolution.chain.map((c) => c.role) }).toEqual({
      top: "core",
      roles: ["base"],
    });
  });
});

describe("a project override", () => {
  const withOverride = play({ type: "toggle", layer: "override" });

  it("planTemplate.withAnOverride.winsAndIgnoresThePresetAndCore", () => {
    const resolution = resolveScene(withOverride);

    expect({
      top: resolution.topSource,
      chain: resolution.chain.map((c) => c.role),
      ignored: resolution.ignored.map((l) => l.source),
    }).toEqual({ top: "project override", chain: ["replace"], ignored: [PRESET.source, "core"] });
  });

  it("planTemplate.withAnOverride.hasNoWarningsBecauseTheWrapperIsNeverRead", () => {
    const scene = play(EDIT, REINSTALL, { type: "toggle", layer: "override" });

    expect(resolveScene(scene).warnings).toEqual([]);
  });

  it("specTemplate.whenOnlyPlanHasAnOverride.stillResolvesToThePresetsReplacement", () => {
    const resolution = resolveScene(reduce(withOverride, { type: "select", template: "spec-template" }));

    expect(resolution.topSource).toBe(PRESET.source);
  });

  it("tasksTemplate.whenOnlyPlanHasAnOverride.stillComposesTheFragment", () => {
    const resolution = resolveScene(reduce(withOverride, { type: "select", template: "tasks-template" }));

    expect(orderOf(resolution.segments)).toBe("base → governance");
  });

  it("layersFor.eachTemplate.keepsItsOwnSwitches", () => {
    const planLayers = layersFor(withOverride, "plan-template").map((l) => l.source);
    const specLayers = layersFor(withOverride, "spec-template").map((l) => l.source);

    expect({ planLayers, specLayers }).toEqual({
      planLayers: ["project override", PRESET.source, "core"],
      specLayers: [PRESET.source, "core"],
    });
  });
});

describe("an illustrative extension", () => {
  const withExtension = play({ type: "toggle", layer: "extension" });

  it("planTemplate.withAnExtension.becomesTheBaseTheWrapperWrapsInsteadOfCore", () => {
    const resolution = resolveScene(withExtension);

    expect({
      roles: resolution.chain.map((c) => c.role),
      sources: resolution.chain.map((c) => c.source),
      ignored: resolution.ignored.map((l) => l.source),
    }).toEqual({
      roles: ["base", "wrap"],
      sources: ["extension:example-ext v1.0.0", PRESET.source],
      ignored: ["core"],
    });
  });

  it("planTemplate.withAnExtension.stillComposesGateThenTheExtensionThenSignOff", () => {
    expect(orderOf(resolveScene(withExtension).segments)).toBe("gate → extension → sign-off");
  });

  it("specTemplate.withAnExtensionUnderneathThePreset.isIgnoredBecauseTheReplaceAboveItWins", () => {
    const scene = play({ type: "select", template: "spec-template" }, { type: "toggle", layer: "extension" });

    expect(resolveScene(scene).ignored.map((l) => l.source)).toEqual(["extension:example-ext v1.0.0", "core"]);
  });

  it("anExtension.alwaysReplaces.soItIsMarkedIllustrative", () => {
    const [extension] = layersFor(play({ type: "toggle", layer: "extension" }, { type: "toggle", layer: "preset" }));

    expect({ strategy: extension?.strategy, illustrative: extension?.illustrative }).toEqual({
      strategy: "replace",
      illustrative: true,
    });
  });
});

describe("the broken wrap", () => {
  const brokenInstall = play(EDIT, REINSTALL);

  it("brokenWrap.afterTheReinstall.keepsTheSameChain", () => {
    const healthy = resolveScene(initialScene).chain;

    expect(resolveScene(brokenInstall).chain).toEqual(healthy);
  });

  it("brokenWrap.afterTheReinstall.warnsTwiceInTheCommandsOwnWords", () => {
    expect(resolveScene(brokenInstall).warnings).toEqual([
      `${COMPOSITION_ERROR}${wrapError(PRESET.source)}`,
      CANNOT_PRODUCE,
    ]);
  });

  it("brokenWrap.afterTheReinstall.hasNoComposedOutput", () => {
    expect(resolveScene(brokenInstall).segments).toBeNull();
  });

  it("brokenWrap.editingTheSourceAlone.leavesTheInstalledResultUnchanged", () => {
    expect(resolveScene(play(EDIT))).toEqual(resolveScene(initialScene));
  });

  it("brokenWrap.restoringTheSourceWithoutReinstalling.leavesTheInstalledCopyBroken", () => {
    expect(resolveScene(play(EDIT, REINSTALL, RESTORE)).warnings).toHaveLength(2);
  });

  it("brokenWrap.restoreThenReinstall.bringsTheComposedOutputBack", () => {
    const repaired = resolveScene(play(EDIT, REINSTALL, RESTORE, REINSTALL));

    expect(orderOf(repaired.segments)).toBe("gate → base → sign-off");
  });

  it("brokenWrap.theWrapperTextWithoutItsToken.hasNoTokenAnywhere", () => {
    const [wrapper] = layersFor(brokenInstall);

    expect(wrapper?.text.includes(CORE_TOKEN)).toBe(false);
  });

  it("brokenWrap.onlyThePlanTemplateReadsTheWrapper", () => {
    const spec = resolveScene(reduce(brokenInstall, { type: "select", template: "spec-template" }));

    expect(spec.warnings).toEqual([]);
  });
});

describe("the drill", () => {
  it("drill.theMovesTheDrillAsksFor.finishItInOrder", () => {
    expect(cycleComplete(play(EDIT, REINSTALL, RESTORE, REINSTALL))).toBe(true);
  });

  it.each<[string, readonly Action[]]>([
    ["nothing done", []],
    ["only the edit", [EDIT]],
    ["edit then reinstall", [EDIT, REINSTALL]],
    ["edit, reinstall, restore", [EDIT, REINSTALL, RESTORE]],
    ["edit then restore, never reinstalled broken", [EDIT, RESTORE, REINSTALL]],
    ["a reinstall of a healthy source", [REINSTALL]],
    ["a restore of a healthy source", [RESTORE, REINSTALL]],
  ])("drill.%s.doesNotFinishTheStep", (_name, actions) => {
    expect(cycleComplete(play(...actions))).toBe(false);
  });

  it("drill.theStageOfEachMove.followsTheDrillSteps", () => {
    const stages = [play(), play(EDIT), play(EDIT, REINSTALL), play(EDIT, REINSTALL, RESTORE), play(EDIT, REINSTALL, RESTORE, REINSTALL)].map(drillStage);

    expect(stages).toEqual([0, 1, 2, 3, 4]);
  });

  it("drill.theSteps.areFourAndTheLastTwoAreReinstalls", () => {
    expect([DRILL_STEPS.length, DRILL_STEPS[1], DRILL_STEPS[3]]).toEqual([4, "Reinstall", "Reinstall"]);
  });

  it("drill.everyMove.bringsThePlanTemplateIntoView", () => {
    const onSpec = reduce(initialScene, { type: "select", template: "spec-template" });

    expect([EDIT, RESTORE, REINSTALL].map((move) => reduce(onSpec, move).template)).toEqual([
      "plan-template",
      "plan-template",
      "plan-template",
    ]);
  });

  it("drill.reinstall.copiesTheSourceOverTheInstalledCopy", () => {
    const scene = play(EDIT, REINSTALL);

    expect({ source: scene.sourceHasToken, installed: scene.installedHasToken }).toEqual({
      source: false,
      installed: false,
    });
  });

  it("drill.theScene.isNeverMutatedByAMove", () => {
    const before = JSON.stringify(initialScene);

    play(EDIT, REINSTALL, { type: "toggle", layer: "override" });

    expect(JSON.stringify(initialScene)).toBe(before);
  });

  it("drill.aSecondRound.keepsTheStepCompleteBecauseTheBreakWasSeen", () => {
    expect(cycleComplete(play(EDIT, REINSTALL, RESTORE, REINSTALL, EDIT))).toBe(true);
  });
});

describe("the drill when nothing reads the wrapper", () => {
  // The wrapper is only read while the fixture preset is a layer of plan-template and no override sits above it. Switch the
  // preset off, or a project override on, and a wrapper without its token breaks nothing the learner can see.
  const PRESET: Action = { type: "toggle", layer: "preset" };
  const OVERRIDE: Action = { type: "toggle", layer: "override" };
  const EXTENSION: Action = { type: "toggle", layer: "extension" };
  const hiders: readonly [string, Action][] = [
    ["thePresetSwitchedOff", PRESET],
    ["aProjectOverrideOn", OVERRIDE],
  ];

  it.each(hiders)("drill.%s.showsNoWarningsAndAComposedPreviewAfterTheBrokenReinstall", (_name, hide) => {
    const resolution = resolveScene(play(hide, EDIT, REINSTALL));

    expect({ warnings: resolution.warnings, composed: resolution.segments !== null }).toEqual({
      warnings: [],
      composed: true,
    });
  });

  it.each(hiders)("drill.%s.doesNotCountTheBrokenReinstallAsSeeingTheBreak", (_name, hide) => {
    expect(play(hide, EDIT, REINSTALL).sawBrokenInstall).toBe(false);
  });

  it.each(hiders)("drill.%s.doesNotFinishTheStepAfterTheWholeCycle", (_name, hide) => {
    expect(cycleComplete(play(hide, EDIT, REINSTALL, RESTORE, REINSTALL))).toBe(false);
  });

  it.each(hiders)("drill.%s.doesNotFinishTheStepEvenWhenTheLayerIsSwitchedBackAfterTheRepair", (_name, hide) => {
    expect(cycleComplete(play(hide, EDIT, REINSTALL, RESTORE, REINSTALL, hide))).toBe(false);
  });

  it.each(hiders)("drill.%s.showsTheBreakOnceTheLayerIsSwitchedBack", (_name, hide) => {
    const revealed = resolveScene(play(hide, EDIT, REINSTALL, hide));

    expect({ warnings: revealed.warnings.length, composed: revealed.segments !== null }).toEqual({
      warnings: 2,
      composed: false,
    });
  });

  it.each(hiders)("drill.%s.finishesTheStepWhenTheBreakIsShownLaterAndThenRepaired", (_name, hide) => {
    expect(cycleComplete(play(hide, EDIT, REINSTALL, hide, RESTORE, REINSTALL))).toBe(true);
  });

  it("drill.anExtensionOnPlanTemplate.doesNotHideTheBreakSoTheCycleStillFinishes", () => {
    expect(cycleComplete(play(EXTENSION, EDIT, REINSTALL, RESTORE, REINSTALL))).toBe(true);
  });

  describe("breakHidden: the installed wrapper is broken and nothing on screen shows it", () => {
    it("breakHidden.theFirstView.isFalse", () => {
      expect(breakHidden(initialScene)).toBe(false);
    });

    it.each(hiders)("breakHidden.%s.isTrueAfterTheBrokenReinstall", (_name, hide) => {
      expect(breakHidden(play(hide, EDIT, REINSTALL))).toBe(true);
    });

    it.each(hiders)("breakHidden.%s.isFalseWhileOnlyTheSourceIsEditedBecauseTheInstalledCopyIsGood", (_name, hide) => {
      expect(breakHidden(play(hide, EDIT))).toBe(false);
    });

    it("breakHidden.aBreakOnScreen.isFalse", () => {
      expect(breakHidden(play(EDIT, REINSTALL))).toBe(false);
    });

    it.each(hiders)("breakHidden.%s.isFalseOnceTheLayerIsSwitchedBackAndTheBreakShows", (_name, hide) => {
      expect(breakHidden(play(hide, EDIT, REINSTALL, hide))).toBe(false);
    });

    it.each(hiders)("breakHidden.%s.isFalseOnceTheWrapperIsRepaired", (_name, hide) => {
      expect(breakHidden(play(hide, EDIT, REINSTALL, RESTORE, REINSTALL))).toBe(false);
    });

    it("breakHidden.aHiddenBreak.staysHiddenWhileAnotherTemplateIsInView", () => {
      const scene = play(PRESET, EDIT, REINSTALL, { type: "select", template: "tasks-template" });

      expect(breakHidden(scene)).toBe(true);
    });

    it("breakHidden.aBreakOnScreen.staysNotHiddenWhileAnotherTemplateIsInView", () => {
      const scene = play(EDIT, REINSTALL, { type: "select", template: "spec-template" });

      expect(breakHidden(scene)).toBe(false);
    });
  });

  describe("breakShown and drillLabels: consistent cues when broken or masked", () => {
    it("breakShown.isTrueOnlyWhenTheInstalledWrapperIsBrokenAndReadable", () => {
      expect([
        breakShown(initialScene),
        breakShown(play(EDIT)),
        breakShown(play(EDIT, REINSTALL)),
        breakShown(play(EDIT, REINSTALL, RESTORE)),
        breakShown(play(EDIT, REINSTALL, RESTORE, REINSTALL)),
        breakShown(play(PRESET, EDIT, REINSTALL)),
        breakShown(play(OVERRIDE, EDIT, REINSTALL)),
        breakShown(play(PRESET, EDIT, REINSTALL, PRESET)),
      ]).toEqual([false, false, true, true, false, false, false, true]);
    });

    it("brokenResultSummary.namesTheChainWarningsAndEmptyOutput", () => {
      expect(BROKEN_RESULT_SUMMARY).toBe("Same chain. Two warnings. No composed output.");
    });

    it.each(hiders)("drillLabels.%s.replacesRestoreCueWithShowTheBreakWhileMasked", (_name, hide) => {
      const masked = play(hide, EDIT, REINSTALL);

      expect({ stage: drillStage(masked), next: drillLabels(masked).at(drillStage(masked)) }).toEqual({
        stage: 2,
        next: SHOW_BREAK_STEP,
      });
    });

    it.each(hiders)("drillLabels.%s.staysOnShowTheBreakEvenIfSourceIsRestoredWhileStillMasked", (_name, hide) => {
      const restoredWhileMasked = play(hide, EDIT, REINSTALL, RESTORE);

      expect({
        stage: drillStage(restoredWhileMasked),
        next: drillLabels(restoredWhileMasked).at(drillStage(restoredWhileMasked)),
      }).toEqual({
        stage: 2,
        next: SHOW_BREAK_STEP,
      });
    });

    it.each(hiders)("drillLabels.%s.returnsToNormalStepsOnceTheBreakIsShown", (_name, hide) => {
      const revealed = play(hide, EDIT, REINSTALL, hide);
      const revealedAfterRestore = play(hide, EDIT, REINSTALL, RESTORE, hide);

      expect({
        revealed: { stage: drillStage(revealed), next: drillLabels(revealed).at(drillStage(revealed)) },
        revealedAfterRestore: {
          stage: drillStage(revealedAfterRestore),
          next: drillLabels(revealedAfterRestore).at(drillStage(revealedAfterRestore)),
        },
      }).toEqual({
        revealed: { stage: 2, next: DRILL_STEPS[2] },
        revealedAfterRestore: { stage: 3, next: DRILL_STEPS[3] },
      });
    });
  });

  describe("repairHidden: seeing the break, then masking before repairing holds completion until the repaired plan is shown", () => {
    it.each(hiders)("repairHidden.%s.holdsCompletionWhenRepairedWhileMasked", (_name, hide) => {
      const maskedRepair = play(EDIT, REINSTALL, hide, RESTORE, REINSTALL);

      expect({
        sawBrokenInstall: maskedRepair.sawBrokenInstall,
        sawRepairedInstall: maskedRepair.sawRepairedInstall,
        repairHidden: repairHidden(maskedRepair),
        complete: cycleComplete(maskedRepair),
        stage: drillStage(maskedRepair),
        nextLabel: drillLabels(maskedRepair).at(drillStage(maskedRepair)),
      }).toEqual({
        sawBrokenInstall: true,
        sawRepairedInstall: false,
        repairHidden: true,
        complete: false,
        stage: 3,
        nextLabel: SHOW_REPAIR_STEP,
      });
    });

    it.each(hiders)("repairHidden.%s.finishesOnceTheMaskingLayerIsRemoved", (_name, hide) => {
      const revealedRepair = play(EDIT, REINSTALL, hide, RESTORE, REINSTALL, hide);

      expect({
        sawRepairedInstall: revealedRepair.sawRepairedInstall,
        repairHidden: repairHidden(revealedRepair),
        complete: cycleComplete(revealedRepair),
        stage: drillStage(revealedRepair),
      }).toEqual({
        sawRepairedInstall: true,
        repairHidden: false,
        complete: true,
        stage: 4,
      });
    });

    it.each(hiders)("repairHidden.%s.announcesHiddenRepairThenDrillFinishedOnReveal", (_name, hide) => {
      const beforeRepair = play(EDIT, REINSTALL, hide, RESTORE);
      const maskedRepair = reduce(beforeRepair, REINSTALL);
      const revealedRepair = reduce(maskedRepair, hide);

      expect(announcement(beforeRepair, maskedRepair, REINSTALL)).toContain(HIDDEN_REPAIR_NOTE);
      expect(announcement(beforeRepair, maskedRepair, REINSTALL)).not.toContain("Drill finished.");
      expect(announcement(maskedRepair, revealedRepair, hide)).toContain("Drill finished.");
    });
  });
});

describe("announcement", () => {
  const next = (before: Scene, action: Action): string => announcement(before, reduce(before, action), action);

  it("announcement.aBrokenInstall.saysTheChainIsThereAndThePreviewIsNot", () => {
    const message = next(play(EDIT), REINSTALL);

    expect(message).toContain("2 warnings, and the composed preview is empty");
  });

  it("announcement.aHealthyPlan.readsTheOrder", () => {
    expect(next(initialScene, { type: "select", template: "plan-template" })).toBe(
      `plan-template: top layer from ${PRESET.source}. Composed order: gate → base → sign-off.`,
    );
  });

  it("announcement.theFinalReinstall.saysTheDrillIsFinished", () => {
    expect(next(play(EDIT, REINSTALL, RESTORE), REINSTALL)).toContain("Drill finished.");
  });

  it("announcement.aToggle.saysWhichLayerAndWhetherItIsOn", () => {
    expect(next(initialScene, { type: "toggle", layer: "override" })).toContain("Project override on for plan-template.");
  });

  it("announcement.theSourceEdit.saysTheInstalledCopyIsUnchanged", () => {
    expect(next(initialScene, EDIT)).toContain("The installed copy is unchanged.");
  });

  it("announcement.restoringBeforeReinstalling.saysTheInstalledCopyIsStillBroken", () => {
    expect(next(play(EDIT, REINSTALL), RESTORE)).toContain("still broken until you reinstall");
  });

  it("announcement.aTemplateAnOverrideReplaces.saysItReplacesEveryLayerBelow", () => {
    const scene = play({ type: "toggle", layer: "override" });

    expect(next(scene, { type: "select", template: "plan-template" })).toContain("It replaces every layer below it.");
  });

  it("announcement.theStrategySwitch.saysWhichSideOfTheBase", () => {
    const scene = play({ type: "select", template: "tasks-template" });

    expect(next(scene, { type: "strategy", strategy: "prepend" })).toContain("prepended before the base");
  });

  it("announcement.aBrokenReinstallNothingReads.saysWhyNothingChangedAndWhatToSwitch", () => {
    const message = next(play({ type: "toggle", layer: "preset" }, EDIT), REINSTALL);

    expect(message).toContain(HIDDEN_BREAK_NOTE);
  });

  it("announcement.aLayerSwitchedOffOverABrokenInstall.saysTheWrapperIsNowHidden", () => {
    const message = next(play(EDIT, REINSTALL), { type: "toggle", layer: "preset" });

    expect(message).toContain(HIDDEN_BREAK_NOTE);
  });

  it("announcement.aBrokenReinstallOnScreen.doesNotSayItIsHidden", () => {
    expect(next(play(EDIT), REINSTALL)).not.toContain("is not reading it");
  });

  it("announcement.aMoveWhileTheBreakIsStillHidden.doesNotSayItAgain", () => {
    const hidden = play({ type: "toggle", layer: "preset" }, EDIT, REINSTALL);

    expect(next(hidden, RESTORE)).not.toContain("is not reading it");
  });

  it("announcement.switchingTheLayerBackOverAHiddenBreak.readsTheWarningsNotTheHiddenNote", () => {
    const hidden = play({ type: "toggle", layer: "preset" }, EDIT, REINSTALL);

    expect(next(hidden, { type: "toggle", layer: "preset" })).toContain("2 warnings, and the composed preview is empty");
  });
});

describe("the projection's own text", () => {
  it("planWrapper.theProjection.putsTheGateAboveTheTokenAndTheSignOffBelowIt", () => {
    const at = (needle: string): number => PLAN_WRAPPER.indexOf(needle);

    expect(at(GATE_HEADING) < at(CORE_TOKEN) && at(CORE_TOKEN) < at(SIGN_OFF_HEADING)).toBe(true);
  });

  it("planWrapper.theProjection.carriesTheTokenExactlyOnce", () => {
    expect(PLAN_WRAPPER.split(CORE_TOKEN)).toHaveLength(2);
  });

  it("coreText.everyTemplate.isMarkedWithAnElision", () => {
    expect(Object.values(CORE_TEXT).every((text) => text.includes("…"))).toBe(true);
  });

  it("governance.theFragmentHeading.isInTheTasksFragment", () => {
    const [fragment] = layersFor(play({ type: "select", template: "tasks-template" }));

    expect(fragment?.text).toContain(GOVERNANCE_HEADING);
  });

  it("resolveLayers.aStackWithNoLayers.resolvesToNothing", () => {
    expect(resolveLayers("plan-template", []).segments).toBeNull();
  });
});
