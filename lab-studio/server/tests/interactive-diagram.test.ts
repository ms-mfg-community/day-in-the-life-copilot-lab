import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  Fragment,
  createElement,
  type ReactNode,
} from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";
import {
  bandHighlights,
  canStep,
  contribution,
  doubleCountFactor,
  formatAic,
  formatFactor,
  formatNano,
  nextFocusIndex,
  pipelineReducer,
  ROOT_FILTER,
  spanDepth,
  spanTreeReducer,
  stageFacts,
  stageForm,
  stepBadge,
  stepSelection,
  sumNanoAiu,
  toggleSelection,
  type PipelineBand,
  type PipelineStage,
  type SpanSpec,
  type UnitSpec,
} from "../../client/src/labs/diagram-logic.js";

const here = dirname(fileURLToPath(import.meta.url));
const client = resolve(here, "../../client/src");

// ── fixtures: the numbers the Lab 25 quiz uses ─────────────────────────────

const nano = (aic: number): number => Math.round(aic * 1e9);
const span = (overrides: Partial<SpanSpec> & Pick<SpanSpec, "id">): SpanSpec => ({
  spanName: overrides.id,
  parentSpanId: "",
  nanoAiu: 0,
  role: "",
  summary: "",
  ...overrides,
});
const ROOT = span({ id: "root", spanName: "invoke_agent", nanoAiu: nano(113.2) });
const CHAT = span({
  id: "chat",
  spanName: "chat claude-haiku-4.5",
  parentSpanId: "root",
  nanoAiu: nano(113.2),
});
const TOOL = span({ id: "tool", spanName: "execute_tool bash", parentSpanId: "root" });
/** Permission spans also have an empty ParentSpanId, which is why the cost filter checks the name too. */
const PERMISSION = span({ id: "permission", spanName: "permission", nanoAiu: nano(7) });

const ORDER = ["stimulus", "executor", "trajectory", "graders", "score"] as const;

// ── the real client modules, imported through Vite like the lessons are ─────

interface Step {
  key: string;
  body: ReactNode;
}
interface Lab {
  id: string;
  steps: Step[];
}
interface Lab25Module {
  lab25: Lab;
  SPAN_TREE: SpanSpec[];
  AIC_UNIT: UnitSpec;
}
interface Lab27Module {
  lab27: Lab;
  PIPELINE_STAGES: PipelineStage[];
  PIPELINE_BANDS: PipelineBand[];
}

let lab25: Lab25Module;
let lab27: Lab27Module;

beforeAll(async () => {
  lab25 = await vi.importActual<Lab25Module>(resolve(client, "labs/lab25.tsx"));
  lab27 = await vi.importActual<Lab27Module>(resolve(client, "labs/lab27.tsx"));
});

const htmlOf = (node: ReactNode): string =>
  renderToStaticMarkup(createElement(Fragment, null, node));

function plain(html: string): string {
  return html
    .replace(/<[^>]*>/g, " ")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

interface PressButton {
  pressed: "true" | "false";
  text: string;
  attrs: string;
}

/** Every <button> that declares aria-pressed, with its visible text (the ●/○ state glyph is decoration). */
function pressButtons(html: string): PressButton[] {
  return [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)].flatMap(
    (match) => {
      const attrs = match[1] ?? "";
      const pressed = /aria-pressed="(true|false)"/.exec(attrs)?.[1];
      return pressed === "true" || pressed === "false"
        ? [{ pressed, text: plain(match[2] ?? "").replace(/[●○]\s*/g, ""), attrs }]
        : [];
    },
  );
}

const stepBody = (lab: Lab, key: string): ReactNode => {
  const found = lab.steps.find((candidate) => candidate.key === key);
  if (!found) throw new Error(`Missing step ${key}`);
  return found.body;
};

// ════════════════════════════════════════════════════════════════════════════
describe("diagram selection logic", () => {
  it("toggleSelection.anUnselectedNode.becomesTheSelection", () => {
    expect(toggleSelection(null, "chat")).toBe("chat");
  });

  it("toggleSelection.theSelectedNode.clearsTheSelection", () => {
    expect(toggleSelection("chat", "chat")).toBeNull();
  });

  it("toggleSelection.anotherNode.replacesTheSelectionInsteadOfAddingToIt", () => {
    expect(toggleSelection("root", "chat")).toBe("chat");
  });

  it("stepSelection.fromNothing.nextLandsOnTheFirstStage", () => {
    expect(stepSelection(ORDER, null, 1)).toBe("stimulus");
  });

  it("stepSelection.fromNothing.previousStaysOnNothing", () => {
    expect(stepSelection(ORDER, null, -1)).toBeNull();
  });

  it("stepSelection.inTheMiddle.walksOneStageInOrder", () => {
    expect([stepSelection(ORDER, "executor", 1), stepSelection(ORDER, "executor", -1)]).toEqual([
      "trajectory",
      "stimulus",
    ]);
  });

  it("stepSelection.atTheLastStage.nextClampsInsteadOfRunningOff", () => {
    expect(stepSelection(ORDER, "score", 1)).toBe("score");
  });

  it("stepSelection.atTheFirstStage.previousClampsInsteadOfClearing", () => {
    expect(stepSelection(ORDER, "stimulus", -1)).toBe("stimulus");
  });

  it("stepSelection.anUnknownId.isLeftAlone", () => {
    expect(stepSelection(ORDER, "nonsense", 1)).toBe("nonsense");
  });

  it("stepSelection.anEmptyOrder.selectsNothing", () => {
    expect(stepSelection([], null, 1)).toBeNull();
  });

  it("canStep.onlyWhereAStepWouldMove", () => {
    expect([
      canStep(ORDER, null, -1),
      canStep(ORDER, null, 1),
      canStep(ORDER, "stimulus", -1),
      canStep(ORDER, "stimulus", 1),
      canStep(ORDER, "score", 1),
      canStep(ORDER, "score", -1),
    ]).toEqual([false, true, false, true, false, true]);
  });

  it("stepBadge.aSelectedStage.readsStepNOfTotal", () => {
    expect(stepBadge(1, 5)).toBe("Step 2 of 5");
  });

  it("stepBadge.beforeTheWalkStarts.countsTheSteps", () => {
    expect(stepBadge(null, 5)).toBe("5 steps");
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe("diagram keyboard logic", () => {
  it("nextFocusIndex.arrowRight.movesToTheNextNode", () => {
    expect(nextFocusIndex(1, 5, "ArrowRight")).toBe(2);
  });

  it("nextFocusIndex.arrowLeft.movesToThePreviousNode", () => {
    expect(nextFocusIndex(3, 5, "ArrowLeft")).toBe(2);
  });

  it("nextFocusIndex.arrowRightOnTheLastNode.clampsInsteadOfWrapping", () => {
    expect(nextFocusIndex(4, 5, "ArrowRight")).toBe(4);
  });

  it("nextFocusIndex.arrowLeftOnTheFirstNode.clampsInsteadOfWrapping", () => {
    expect(nextFocusIndex(0, 5, "ArrowLeft")).toBe(0);
  });

  it("nextFocusIndex.homeAndEnd.jumpToTheEnds", () => {
    expect([nextFocusIndex(2, 5, "Home"), nextFocusIndex(2, 5, "End")]).toEqual([0, 4]);
  });

  it("nextFocusIndex.aVerticalTree.alsoAnswersArrowUpAndDown", () => {
    expect([nextFocusIndex(1, 4, "ArrowDown", true), nextFocusIndex(1, 4, "ArrowUp", true)]).toEqual([
      2, 0,
    ]);
  });

  it("nextFocusIndex.aHorizontalRow.leavesArrowUpAndDownToThePage", () => {
    expect([nextFocusIndex(1, 5, "ArrowDown"), nextFocusIndex(1, 5, "ArrowUp")]).toEqual([null, null]);
  });

  it("nextFocusIndex.anyOtherKey.isNotHandled", () => {
    expect([nextFocusIndex(1, 5, "Enter"), nextFocusIndex(1, 5, "a"), nextFocusIndex(1, 5, "Tab")]).toEqual([
      null,
      null,
      null,
    ]);
  });

  it("nextFocusIndex.focusOutsideTheNodes.isNotHandled", () => {
    expect([nextFocusIndex(-1, 5, "ArrowRight"), nextFocusIndex(0, 0, "ArrowRight")]).toEqual([null, null]);
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe("span cost logic", () => {
  it("sumNanoAiu.rootOnly.countsTheTurnTotalOnce", () => {
    expect(formatAic(sumNanoAiu([ROOT, CHAT, TOOL], "root"))).toBe("113.2 AIC");
  });

  it("sumNanoAiu.allSpans.countsEveryChatSpanTwice", () => {
    expect(formatAic(sumNanoAiu([ROOT, CHAT, TOOL], "all"))).toBe("226.4 AIC");
  });

  it("sumNanoAiu.rootOnly.checksTheSpanNameNotJustAnEmptyParent", () => {
    // A filter on ParentSpanId alone would let the permission span in and report 120.2 AIC.
    expect(formatAic(sumNanoAiu([ROOT, CHAT, TOOL, PERMISSION], "root"))).toBe("113.2 AIC");
  });

  it("sumNanoAiu.noSpans.isZero", () => {
    expect(sumNanoAiu([], "all")).toBe(0);
  });

  it("spanDepth.aRootIsAtDepthZeroAndItsChildrenAtDepthOne", () => {
    expect([spanDepth([ROOT, CHAT, TOOL], ROOT), spanDepth([ROOT, CHAT, TOOL], CHAT)]).toEqual([0, 1]);
  });

  it("spanDepth.aSpanWhoseParentIsMissingOrLoops.stopsInsteadOfRecursingForever", () => {
    const orphan = span({ id: "orphan", parentSpanId: "gone" });
    const a = span({ id: "a", parentSpanId: "b" });
    const b = span({ id: "b", parentSpanId: "a" });

    expect([spanDepth([orphan], orphan), spanDepth([a, b], a)]).toEqual([0, 1]);
  });

  it("doubleCountFactor.aRootAndItsChatSpan.isTwo", () => {
    expect([doubleCountFactor([ROOT, CHAT, TOOL]), formatFactor(2)]).toEqual([2, "2×"]);
  });

  it("doubleCountFactor.aRootWithNoCost.doesNotDivideByZero", () => {
    expect(doubleCountFactor([span({ id: "root", spanName: "invoke_agent" })])).toBe(1);
  });

  it("formatAic.rawNanoAiu.isShownAsAicWithoutTrailingZeros", () => {
    expect([formatAic(113_200_000_000), formatAic(226_400_000_000), formatAic(0), formatAic(50_000_000)]).toEqual([
      "113.2 AIC",
      "226.4 AIC",
      "0 AIC",
      "0.05 AIC",
    ]);
  });

  it("contribution.rootOnly.skipsTheChatSpan", () => {
    expect([contribution(ROOT, "root"), contribution(CHAT, "root"), contribution(TOOL, "root")]).toEqual([
      nano(113.2),
      null,
      null,
    ]);
  });

  it("formatNano.rawNanoAiu.getsThousandsSeparatorsSoTheUnitConversionIsReadable", () => {
    expect([formatNano(113_200_000_000), formatNano(0)]).toEqual(["113,200,000,000", "0"]);
  });

  it("rootFilter.theCostQueryFilter.checksTheSpanNameAndAnEmptyParent", () => {
    expect(ROOT_FILTER).toBe('SpanName == "invoke_agent" and isempty(ParentSpanId)');
  });

  it("contribution.allSpans.countsEverySpan", () => {
    expect([contribution(ROOT, "all"), contribution(CHAT, "all"), contribution(TOOL, "all")]).toEqual([
      nano(113.2),
      nano(113.2),
      0,
    ]);
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe("span tree reducer", () => {
  const start = { selected: null, mode: "root" } as const;

  it("spanTreeReducer.selectingANode.selectsIt", () => {
    expect(spanTreeReducer(start, { type: "select", id: "chat" }).selected).toBe("chat");
  });

  it("spanTreeReducer.selectingTheSelectedNode.clearsIt", () => {
    const selected = spanTreeReducer(start, { type: "select", id: "chat" });

    expect(spanTreeReducer(selected, { type: "select", id: "chat" }).selected).toBeNull();
  });

  it("spanTreeReducer.switchingTheSum.leavesTheSelectionAlone", () => {
    const selected = spanTreeReducer(start, { type: "select", id: "chat" });

    expect(spanTreeReducer(selected, { type: "mode", mode: "all" })).toEqual({ selected: "chat", mode: "all" });
  });

  it("spanTreeReducer.selectingANode.leavesTheSumAlone", () => {
    const all = spanTreeReducer(start, { type: "mode", mode: "all" });

    expect(spanTreeReducer(all, { type: "select", id: "root" }).mode).toBe("all");
  });

  it("spanTreeReducer.choosingTheActiveSumAgain.keepsExactlyOneModeOn", () => {
    expect(spanTreeReducer(start, { type: "mode", mode: "root" })).toEqual(start);
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe("pipeline logic", () => {
  const start = { stage: null, band: null } as const;

  it("pipelineReducer.selectingAStage.togglesIt", () => {
    const on = pipelineReducer(start, { type: "stage", id: "executor" });
    const off = pipelineReducer(on, { type: "stage", id: "executor" });

    expect([on.stage, off.stage]).toEqual(["executor", null]);
  });

  it("pipelineReducer.selectingABand.togglesIt", () => {
    const on = pipelineReducer(start, { type: "band", id: "billable" });
    const off = pipelineReducer(on, { type: "band", id: "billable" });

    expect([on.band, off.band]).toEqual(["billable", null]);
  });

  it("pipelineReducer.theOtherBand.replacesTheFirst", () => {
    const free = pipelineReducer(start, { type: "band", id: "free" });

    expect(pipelineReducer(free, { type: "band", id: "billable" }).band).toBe("billable");
  });

  it("pipelineReducer.aStageAndABand.areIndependent", () => {
    const bandFirst = pipelineReducer(pipelineReducer(start, { type: "band", id: "free" }), {
      type: "stage",
      id: "graders",
    });
    const stageFirst = pipelineReducer(pipelineReducer(start, { type: "stage", id: "graders" }), {
      type: "band",
      id: "free",
    });

    expect([bandFirst, stageFirst]).toEqual([
      { stage: "graders", band: "free" },
      { stage: "graders", band: "free" },
    ]);
  });

  it("pipelineReducer.stepping.walksTheStagesAndKeepsTheBand", () => {
    const free = pipelineReducer(start, { type: "band", id: "free" });
    const one = pipelineReducer(free, { type: "step", delta: 1, order: ORDER });
    const two = pipelineReducer(one, { type: "step", delta: 1, order: ORDER });

    expect([one, two]).toEqual([
      { stage: "stimulus", band: "free" },
      { stage: "executor", band: "free" },
    ]);
  });

  it("pipelineReducer.steppingPastTheLastStage.clamps", () => {
    const last = pipelineReducer(start, { type: "stage", id: "score" });

    expect(pipelineReducer(last, { type: "step", delta: 1, order: ORDER }).stage).toBe("score");
  });

  it("pipelineReducer.steppingBackFromTheFirstStage.clamps", () => {
    const first = pipelineReducer(start, { type: "stage", id: "stimulus" });

    expect(pipelineReducer(first, { type: "step", delta: -1, order: ORDER }).stage).toBe("stimulus");
  });

  it("pipelineStages.shippedForLab27.runStimulusToScoreInOrderWithTheBriefsArtifacts", () => {
    expect(lab27.PIPELINE_STAGES.map((stage) => [stage.label, stage.artifact])).toEqual([
      ["Stimulus", "eval.yaml + prompts"],
      ["Executor", "copilot / mock"],
      ["Trajectory", "events.jsonl + workspace + spans"],
      ["Graders", "program / prompt / panel"],
      ["Score", "PASS / FAIL + AIC budget"],
    ]);
  });

  it("pipelineStages.shippedForLab27.useNoneOfTheTermsTheLabNeverUses", () => {
    const words = lab27.PIPELINE_STAGES.flatMap((stage) => [
      stage.artifact,
      stage.summary,
      stage.sameInEveryTier ?? "",
      ...[stage.forms.free, stage.forms.billable].flatMap((form) => (form ? [form.name, form.detail] : [])),
    ]).join("\n");

    expect(words).not.toMatch(/test\.yaml|dry-run|dry run|otel_span|file \/ text/);
  });

  it("pipelineBands.shippedForLab27.areTheFreeBandAndTheBillableBand", () => {
    expect(lab27.PIPELINE_BANDS.map((band) => [band.id, band.label])).toEqual([
      ["free", "0 AIC"],
      ["billable", "Billable AIC"],
    ]);
  });

  it("pipelineBands.theFreeBand.saysWhichStagesEachOfflineCommandTouches", () => {
    const free = lab27.PIPELINE_BANDS.find((band) => band.id === "free") as PipelineBand;

    expect(free.detail).toMatch(/Tier 0 tests the grader and accounting scripts directly/);
    expect(free.detail).toMatch(/vally lint checks eval\.yaml statically and touches only the Stimulus/);
    expect(free.detail).toMatch(/vally grade starts at the Trajectory and runs program graders/);
    expect(free.detail).toMatch(/vally eval with the mock executor runs all five stages offline at 0 AIC/);
    expect(free.detail).toMatch(/0 AIC/);
  });

  it("pipelineBands.theBillableBand.readsTokenUsageInNanoAiuAndSaysWhenToRunIt", () => {
    const billable = lab27.PIPELINE_BANDS.find((band) => band.id === "billable") as PipelineBand;

    expect(billable.scope).toBe("token_usage nano-aiu ÷ 1e9 · when prompts, models or hooks change");
    expect(billable.detail).toContain('cost.unit "nano-aiu"');
    expect(billable.detail).toMatch(/github\.copilot\.nano_aiu is the Lab 25 OpenTelemetry attribute on the root invoke_agent span/);
    expect(billable.detail).not.toMatch(/nightly/);
  });

  it("pipeline.shippedForLab27.drawsTheSameWordsAsTheLabsSvg", () => {
    const svg = readFileSync(resolve(here, "../../../docs/images/labs/vally-eval-pipeline.svg"), "utf8");
    const drawn = [...svg.matchAll(/<text\b[^>]*>([^<]*)<\/text>/g)].map((match) => (match[1] ?? "").trim());
    const parts = (artifact: string): string[] => artifact.split(/\s+[+/]\s+/);
    const forms = lab27.PIPELINE_STAGES.flatMap((stage) =>
      [stage.forms.free, stage.forms.billable].flatMap((form) => (form ? [form.name] : [])),
    );

    // The bands read the same in both drawings: label, then scope.
    expect(lab27.PIPELINE_BANDS.map((band) => `${band.label} · ${band.scope}`).filter((line) => !drawn.includes(line))).toEqual([]);
    // Every stage name and every pill is a word the SVG draws.
    expect(lab27.PIPELINE_STAGES.map((stage) => stage.label).filter((label) => !drawn.includes(label))).toEqual([]);
    expect(forms.filter((name) => !drawn.includes(name))).toEqual([]);
    // Every word of every artifact is on the SVG, on a card line of its own or inside one.
    const onCards = drawn.join("\n");
    expect(
      lab27.PIPELINE_STAGES.flatMap((stage) => parts(stage.artifact)).filter((word) => !onCards.includes(word)),
    ).toEqual([]);
  });

  it("stageForm.theExecutor.isAMockInTheFreeBandAndTheLiveCliInTheBillableBand", () => {
    const executor = lab27.PIPELINE_STAGES.find((stage) => stage.id === "executor") as PipelineStage;

    expect([stageForm(executor, "free")?.name, stageForm(executor, "billable")?.name]).toEqual([
      "mock",
      "copilot CLI",
    ]);
  });

  it("stageForm.theFreeExecutor.saysWhatTheMockReturnsAndThatVallyGradeRunsNoExecutor", () => {
    const executor = lab27.PIPELINE_STAGES.find((stage) => stage.id === "executor") as PipelineStage;

    const detail = stageForm(executor, "free")?.detail ?? "";

    expect(detail).toContain(".mock-executor/<stimulus>.json");
    expect(detail).toContain("echoes the prompt with no events");
    expect(detail).toMatch(/vally grade[^.]*no executor|vally grade skips the executor/);
    expect(detail).toContain("events.jsonl");
  });

  it("stageForm.theTrajectory.isRecordedInTheFreeBandAndCapturedLiveInTheBillableBand", () => {
    const trajectory = lab27.PIPELINE_STAGES.find((stage) => stage.id === "trajectory") as PipelineStage;

    expect([stageForm(trajectory, "free")?.name, stageForm(trajectory, "billable")?.name]).toEqual([
      "recorded",
      "captured live",
    ]);
  });

  it("stageForm.theBillableTrajectory.readsTokenUsageEventsInNanoAiuAndDividesBy1e9", () => {
    const trajectory = lab27.PIPELINE_STAGES.find((stage) => stage.id === "trajectory") as PipelineStage;

    const detail = stageForm(trajectory, "billable")?.detail ?? "";

    expect(detail).toContain("token_usage");
    expect(detail).toContain('cost.unit "nano-aiu"');
    expect(detail).toContain("1e9");
  });

  it("stageFacts.theGraders.sayProgramGradersCostNothingAndLlmJudgesCanBeBilled", () => {
    const graders = lab27.PIPELINE_STAGES.find((stage) => stage.id === "graders") as PipelineStage;

    const everyTier = stageFacts(graders, null, lab27.PIPELINE_BANDS).find((fact) => fact.label === "Every tier")?.value ?? "";

    expect(everyTier).toMatch(/program graders[^.]*0 AIC/);
    expect(everyTier).toMatch(/prompt or panel[^.]*invokes? a model during eval or grade[^.]*billable/);
    expect(everyTier).toContain("A rubric in EVAL.yaml is an AgentEvals spec, not a Vally grader");
  });

  it("stageFacts.theStimulus.saysVallyLintTouchesOnlyThisStage", () => {
    const stimulus = lab27.PIPELINE_STAGES.find((stage) => stage.id === "stimulus") as PipelineStage;

    const everyTier = stageFacts(stimulus, null, lab27.PIPELINE_BANDS).find((fact) => fact.label === "Every tier")?.value ?? "";

    expect(everyTier).toMatch(/vally lint checks it statically[^.]*only this stage/);
  });

  it("stageForm.aStageThatDoesNotChangeWithTheTier.hasNoBandSpecificForm", () => {
    const graders = lab27.PIPELINE_STAGES.find((stage) => stage.id === "graders") as PipelineStage;

    expect([stageForm(graders, "free"), stageForm(graders, "billable")]).toEqual([null, null]);
  });

  it("bandHighlights.eitherBand.marksTheStagesWhoseFormChangesWithTheTier", () => {
    expect([
      bandHighlights(lab27.PIPELINE_STAGES, "free"),
      bandHighlights(lab27.PIPELINE_STAGES, "billable"),
    ]).toEqual([
      ["executor", "trajectory"],
      ["executor", "trajectory"],
    ]);
  });

  it("bandHighlights.noBand.marksNothing", () => {
    expect(bandHighlights(lab27.PIPELINE_STAGES, null)).toEqual([]);
  });

  it("stageFacts.theExecutorInTheFreeBand.namesTheArtifactBothTiersAndTheSelectedBand", () => {
    const executor = lab27.PIPELINE_STAGES.find((stage) => stage.id === "executor") as PipelineStage;

    const facts = stageFacts(executor, "free", lab27.PIPELINE_BANDS);

    expect(facts.find((fact) => fact.label === "Artifact")?.value).toBe("copilot / mock");
    expect(facts.filter((fact) => fact.selected).map((fact) => fact.label)).toEqual(["Tiers 0–1 · 0 AIC"]);
    expect(facts.map((fact) => fact.label)).toContain("Tier 2 · Billable AIC");
  });

  it("stageFacts.aStageThatDoesNotChange.saysItRunsTheSameInEveryTier", () => {
    const score = lab27.PIPELINE_STAGES.find((stage) => stage.id === "score") as PipelineStage;

    const facts = stageFacts(score, null, lab27.PIPELINE_BANDS);

    expect(facts.map((fact) => fact.label)).toEqual(["What it is", "Artifact", "Runs in", "Every tier"]);
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe("Lab 25 span tree, as the shipped step renders it", () => {
  const body = (): ReactNode => stepBody(lab25.lab25, "lab25/telemetry");

  it("spanTree.shippedForLab25.sumsTo113Point2RootOnlyAnd226Point4AcrossAllSpans", () => {
    const sums = (["root", "all"] as const).map((mode) => formatAic(sumNanoAiu(lab25.SPAN_TREE, mode)));

    expect(sums).toEqual(["113.2 AIC", "226.4 AIC"]);
  });

  it("spanTree.shippedForLab25.carriesTheQuizsRootChatAndToolFigures", () => {
    const aics = lab25.SPAN_TREE.map((s) => [s.spanName, formatAic(s.nanoAiu)]);

    expect(aics).toEqual([
      ["invoke_agent", "113.2 AIC"],
      ["chat claude-haiku-4.5", "113.2 AIC"],
      ["execute_tool bash", "0 AIC"],
    ]);
  });

  it("spanTree.shippedForLab25.saysThe113Point2AicIsFromTheSampleFixture", () => {
    const withFigure = [
      ...lab25.SPAN_TREE.filter((s) => s.nanoAiu > 0).map((s) => [s.spanName, s.summary]),
      ["the unit", lab25.AIC_UNIT.summary],
    ];

    expect(withFigure.filter(([, text]) => !(text ?? "").includes("113.2 AIC (sample fixture)")).map(([name]) => name)).toEqual([]);
  });

  it("aicUnit.shippedForLab25.saysToLeadWithAicAndKeepRawNanoAiuInParenthesesOrSpanAttributes", () => {
    expect(lab25.AIC_UNIT.summary).toContain(
      "Lead with AIC (raw nano-AIU divided by 1e9); keep raw nano-AIU in parentheses or span attributes only.",
    );
    expect(lab25.AIC_UNIT.summary).not.toMatch(/never the raw number/);
  });

  it("spanTreeStep.render.hasAPressableButtonForEverySpanAndTheUnit", () => {
    const html = htmlOf(body());

    const labels = pressButtons(html).map((button) => button.text);

    for (const needle of ["invoke_agent", "chat claude-haiku-4.5", "execute_tool bash", "github.copilot.nano_aiu"]) {
      expect(
        labels.some((label) => label.includes(needle)),
        `no aria-pressed button for ${needle}`,
      ).toBe(true);
    }
    expect(labels.some((label) => label.includes("AIC"))).toBe(true);
  });

  it("spanTreeStep.render.startsWithNoNodeSelectedAndTheRootOnlySumOn", () => {
    const html = htmlOf(body());

    const nodes = pressButtons(html).filter((button) => button.attrs.includes("data-diagram-node"));
    const sums = pressButtons(html).filter((button) => /^(Root only|All spans)/.test(button.text));

    expect(nodes.length).toBeGreaterThanOrEqual(4);
    expect(nodes.filter((node) => node.pressed === "true")).toEqual([]);
    expect(sums.map((sum) => [sum.text.split(" ").slice(0, 2).join(" "), sum.pressed])).toEqual([
      ["Root only", "true"],
      ["All spans", "false"],
    ]);
  });

  it("spanTreeStep.render.showsTheTrueTotalFirst", () => {
    const text = plain(htmlOf(body()));

    expect(text).toContain("113.2 AIC");
    expect(text).not.toContain("226.4 AIC");
  });

  it("spanTreeStep.render.printsTheFilterTheRootOnlySumUses", () => {
    const text = plain(htmlOf(body()));

    expect(text).toContain('Filter: SpanName == "invoke_agent" and isempty(ParentSpanId)');
  });

  it("spanTreeStep.render.nestsTheChatAndToolSpansUnderTheRoot", () => {
    const html = htmlOf(body());

    const depths = [...html.matchAll(/idg-row depth-(\d)/g)].map((match) => match[1]);

    expect(depths).toEqual(["0", "1", "1"]);
  });

  it("spanTreeStep.render.keepsTheCriticalRuleVisible", () => {
    const text = plain(htmlOf(body()));

    expect(text).toContain(
      'CRITICAL: Always filter SpanName == "invoke_agent" and isempty(ParentSpanId) when summing AIC.',
    );
    expect(text).toContain("Summing all spans double-counts every chat span (2×).");
  });

  it("spanTreeStep.render.leavesNoAsciiSpanTreeBehind", () => {
    const html = htmlOf(body());

    expect(html).not.toMatch(/├──|└──/);
    expect(html).not.toContain("class=\"snippet\"><div class=\"snippet-head\"><span>span tree");
  });

  it("spanTreeStep.render.hasALabelledGroupAndAPoliteInspector", () => {
    const html = htmlOf(body());

    expect(html).toMatch(/<figure[^>]*class="idg"/);
    expect(html).toMatch(/role="group"[^>]*aria-label="[^"]*[Ss]pans[^"]*"|aria-label="[^"]*[Ss]pans[^"]*"[^>]*role="group"/);
    expect(html).toMatch(/class="idg-inspector"[^>]*role="status"[^>]*aria-live="polite"/);
  });

  it("spanTreeStep.render.scopesArrowKeysToTheNodesThenToTheSumModes", () => {
    const html = htmlOf(body());

    const vertical = html.indexOf('data-diagram-group="vertical"');
    const horizontal = html.indexOf('data-diagram-group="horizontal"');
    const nodes = [...html.matchAll(/data-diagram-node="/g)].map((match) => match.index ?? -1);

    expect(vertical).toBeGreaterThan(-1);
    expect(horizontal).toBeGreaterThan(vertical);
    expect(nodes.every((at) => at > vertical && at < horizontal)).toBe(true);
  });

  it("spanTreeStep.render.givesEveryNodeAButtonTypeSoItNeverSubmitsAForm", () => {
    const html = htmlOf(body());

    const nodes = pressButtons(html);

    expect(nodes.length).toBeGreaterThan(0);
    expect(nodes.filter((node) => !/type="button"/.test(node.attrs))).toEqual([]);
  });

  it("spanTreeStep.render.keepsTheTelemetryCardAndTheOpeningParagraph", () => {
    const text = plain(htmlOf(body()));

    expect(text).toContain("COPILOT_OTEL_ENABLED=true");
    expect(text).toContain("enterprise/managed-settings.telemetry.json");
  });

  it("spanTreeStep.render.neverShowsTheBareWordAiu", () => {
    const text = plain(htmlOf(body())).replace(/nano[-_]aiu/gi, "");

    expect(text).not.toMatch(/\bAIU\b/);
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe("Lab 27 pipeline, as the shipped first step renders it", () => {
  const body = (): ReactNode => stepBody(lab27.lab27, "lab27/graders");

  it("pipelineStep.render.hasAPressableButtonForEveryStageAndBothBands", () => {
    const html = htmlOf(body());

    const labels = pressButtons(html).map((button) => button.text);

    for (const needle of ["Stimulus", "Executor", "Trajectory", "Graders", "Score", "0 AIC", "Billable AIC"]) {
      expect(
        labels.some((label) => label.includes(needle)),
        `no aria-pressed button for ${needle}`,
      ).toBe(true);
    }
  });

  it("pipelineStep.render.startsWithNothingPressed", () => {
    const html = htmlOf(body());

    expect(pressButtons(html).filter((button) => button.pressed === "true")).toEqual([]);
  });

  it("pipelineStep.render.listsTheFiveStagesInOrder", () => {
    const html = htmlOf(body());

    const stages = pressButtons(html)
      .filter((button) => button.attrs.includes("data-diagram-node"))
      .map((button) => button.text.replace(/^\d\s*/, "").split(" ")[0]);

    expect(stages).toEqual(["Stimulus", "Executor", "Trajectory", "Graders", "Score"]);
  });

  it("pipelineStep.render.showsTheStepBadgeAndTheWalkButtons", () => {
    const text = plain(htmlOf(body()));

    expect(text).toContain("5 steps");
    expect(text).toContain("Previous");
    expect(text).toContain("Next");
  });

  it("pipelineStep.render.disablesPreviousBeforeTheWalkStartsWithoutDroppingFocus", () => {
    const html = htmlOf(body());

    const previous = /<button[^>]*>(?:(?!<\/button>)[\s\S])*Previous[\s\S]*?<\/button>/.exec(html)?.[0] ?? "";

    expect(previous).toContain('aria-disabled="true"');
    expect(previous).not.toMatch(/\sdisabled(=|\s|>)/);
  });

  it("pipelineStep.render.hasALabelledGroupAndAPoliteInspector", () => {
    const html = htmlOf(body());

    expect(html).toMatch(/<figure[^>]*class="idg"/);
    expect(html).toMatch(/role="group"[^>]*aria-label="[^"]*[Ss]tages[^"]*"|aria-label="[^"]*[Ss]tages[^"]*"[^>]*role="group"/);
    expect(html).toMatch(/class="idg-inspector"[^>]*role="status"[^>]*aria-live="polite"/);
  });

  it("pipelineStep.render.scopesArrowKeysToTheStagesTheBandsAndTheWalkButtons", () => {
    const html = htmlOf(body());

    const groups = [...html.matchAll(/data-diagram-group="(vertical|horizontal)"/g)].map((match) => match[1]);

    expect(groups).toEqual(["vertical", "horizontal", "horizontal"]);
  });

  it("pipelineStep.render.namesTheCostBoundary", () => {
    const text = plain(htmlOf(body()));

    expect(text).toContain("Tiers 0–1");
    expect(text).toContain("Tier 2");
    expect(text).toContain("token_usage nano-aiu ÷ 1e9");
  });

  it("pipelineStep.render.usesTheLabsOwnTermsAndNoTranslationNote", () => {
    const html = htmlOf(body());
    const text = plain(html);

    expect(html).not.toContain("idg-note");
    expect(text).not.toMatch(/stands for the eval spec|test\.yaml|dry-run|otel_span/);
    expect(text).toContain("eval.yaml + prompts");
    expect(text).toContain("copilot / mock");
    expect(text).toContain("program / prompt / panel");
  });

  it("pipelineStep.render.namesTheFivePartsInTheTableAboveTheDiagramInTheDiagramsOrder", () => {
    const html = htmlOf(body());
    const table = plain(html.slice(html.indexOf("The five parts of an eval, with Vally"), html.indexOf('<figure class="idg">')));

    expect(lab27.PIPELINE_STAGES.map((stage) => table.indexOf(` ${stage.label} `)).every((at, index, all) => at > (all[index - 1] ?? 0))).toBe(true);
  });

  it("pipelineStep.render.keepsTheBareWordAiuOutOfEveryLabel", () => {
    const text = plain(htmlOf(body())).replace(/nano[-_]aiu/gi, "");

    expect(text).not.toMatch(/\bAIU\b/);
  });

  it("pipelineStep.render.runsWithoutABrowser", () => {
    // Server rendering is the contract: nothing may reach for window or document during render.
    expect(["document" in globalThis, "window" in globalThis]).toEqual([false, false]);
    expect(() => htmlOf(body())).not.toThrow();
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe("interactive diagram styles", () => {
  const css = readFileSync(resolve(client, "styles.css"), "utf8").replace(/\r\n/g, "\n");
  const section = (): string => css.slice(css.indexOf("interactive diagrams"));

  it("styles.interactiveDiagrams.haveTheirOwnSection", () => {
    expect(css).toContain("interactive diagrams");
  });

  it("styles.nodes.areAtLeast24PixelsTall", () => {
    const rule = /\.idg-node\s*\{[^}]*min-height:\s*(\d+)px/.exec(section());

    expect(Number(rule?.[1])).toBeGreaterThanOrEqual(24);
  });

  it("styles.buttons.showAVisibleFocusRing", () => {
    expect(section()).toMatch(/\.idg button:focus-visible\s*\{[^}]*outline:\s*[23]px solid/);
  });

  it("styles.motion.isSwitchedOffUnderReducedMotion", () => {
    expect(section()).toMatch(
      /@media \(prefers-reduced-motion: reduce\)\s*\{[^@]*\.idg[^@]*transition:\s*none/,
    );
  });
});
