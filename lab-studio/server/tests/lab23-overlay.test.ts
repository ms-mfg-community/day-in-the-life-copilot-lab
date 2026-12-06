import { describe, expect, it } from "vitest";
import { STEPS } from "../../client/src/labs/sims/lab23/fixture.js";
import {
  FIXTURE_OVERLAY,
  type Overlay,
  type OverlayEdit,
} from "../../client/src/labs/sims/lab23/fixture-overlay.js";
import {
  BASE_STEP_IDS,
  ON_REJECT_VALUES,
  checkAdd,
  checkResolve,
  checkRun,
  checkStage,
  resolveOrder,
} from "../../client/src/labs/sims/lab23/overlay.js";

/**
 * The three stage checks behind Lab 23's declare-then-place map and its break-it drill. Each one reads only its own stage's
 * part of the overlay, which is the lesson of the lab's validation matrix: a tick from one command says nothing about the next.
 * lab23-fixture-parity.test.ts holds the projection and these checks to the real overlay and to the lab's own text.
 */

const withEdit = (index: number, patch: Partial<OverlayEdit>): Overlay => ({
  ...FIXTURE_OVERLAY,
  edits: FIXTURE_OVERLAY.edits.map((edit, i) => (i === index ? { ...edit, ...patch } : edit)),
});

const dottedId: Overlay = { ...FIXTURE_OVERLAY, id: "contoso.stages" };
const anchorOnEpic = withEdit(1, { operation: "insert_after", anchor: "epic" });
const reworkOnQa = withEdit(3, { onReject: "rework" });

describe("the overlay is resolved against the base workflow", () => {
  it("resolveOrder.theFixture.isTheTenStepsOfTheRunnerInOrder", () => {
    expect(resolveOrder(FIXTURE_OVERLAY)).toEqual(STEPS.map((step) => step.id));
    expect(resolveOrder(FIXTURE_OVERLAY)).toHaveLength(10);
  });

  it("baseSteps.areTheSixOfTheSpeckitWorkflow", () => {
    expect(BASE_STEP_IDS).toEqual(["specify", "review-spec", "plan", "review-plan", "tasks", "implement"]);
  });

  it("resolveOrder.editsSharingAnAnchor.applyInAuthoringOrder", () => {
    const order = resolveOrder(FIXTURE_OVERLAY);

    expect(order.indexOf("epic")).toBeLessThan(order.indexOf("review-epic"));
    expect(order.indexOf("review-epic")).toBe(order.indexOf("specify") - 1);
    expect(order.indexOf("qa-review")).toBeLessThan(order.indexOf("review-qa"));
    expect(order.indexOf("qa-review")).toBe(order.indexOf("implement") + 1);
  });

  it("resolveOrder.withNoEdits.isTheBaseWorkflowAlone", () => {
    expect(resolveOrder({ ...FIXTURE_OVERLAY, edits: [] })).toEqual([...BASE_STEP_IDS]);
  });

  it("resolveOrder.aReversedPairOfEdits.reversesTheirOrderAndNothingElse", () => {
    const [epic, reviewEpic, ...rest] = FIXTURE_OVERLAY.edits;
    if (!epic || !reviewEpic) throw new Error("the fixture overlay has its four edits");

    const order = resolveOrder({ ...FIXTURE_OVERLAY, edits: [reviewEpic, epic, ...rest] });

    expect(order.slice(0, 3)).toEqual(["review-epic", "epic", "specify"]);
  });
});

describe("overlay add checks the manifest's shape and nothing else", () => {
  it("add.theFixture.passes", () => {
    const result = checkAdd(FIXTURE_OVERLAY);

    expect(result).toMatchObject({ stage: "add", ok: true, headline: "passed", note: null });
    expect(result.output.join("\n")).toContain("'contoso-stages'");
  });

  it("add.aDotInTheId.isRefusedWithTheRehearsalsOwnWordingAndSaysSo", () => {
    const result = checkAdd(dottedId);

    expect(result.ok).toBe(false);
    expect(result.headline).toBe("refused");
    expect(result.output).toEqual([
      "Error: overlay id 'contoso.stages' is not valid: it takes lowercase letters, digits and hyphens only.",
    ]);
    expect(result.note).toContain("does not quote Spec Kit's message");
  });

  it("add.aDotInExtends.isRefusedToo", () => {
    const result = checkAdd({ ...FIXTURE_OVERLAY, extends: "spec.kit" });

    expect(result.ok).toBe(false);
    expect(result.output).toEqual([
      "Error: overlay 'extends' value 'spec.kit' is not valid: it takes lowercase letters, digits and hyphens only.",
    ]);
  });

  it.each([
    ["an uppercase letter", "Contoso-stages"],
    ["an underscore", "contoso_stages"],
    ["a space", "contoso stages"],
    ["an empty id", ""],
  ])("add.%s.isRefused", (_name, id) => {
    expect(checkAdd({ ...FIXTURE_OVERLAY, id }).ok).toBe(false);
  });

  it.each([
    ["only letters", "stages"],
    ["digits", "stages2"],
    ["hyphens", "contoso-stages-v2"],
  ])("add.%s.isAccepted", (_name, id) => {
    expect(checkAdd({ ...FIXTURE_OVERLAY, id }).ok).toBe(true);
  });

  it("add.aBadAnchor.stillPassesBecauseAddDoesNotLookAtAnchors", () => {
    expect(checkAdd(anchorOnEpic).ok).toBe(true);
  });

  it("add.aBadOnReject.stillPassesBecauseAddDoesNotLookAtOnReject", () => {
    expect(checkAdd(reworkOnQa).ok).toBe(true);
  });
});

describe("workflow resolve checks the anchors and nothing else", () => {
  it("resolve.theFixture.passesWithTheTenStepsAndTheFourTheOverlayPlaced", () => {
    const result = checkResolve(FIXTURE_OVERLAY);

    expect(result).toMatchObject({ stage: "resolve", ok: true, headline: "passed", note: null });
    expect(result.output[0]).toBe("✓ Resolved speckit: 10 steps, 4 from project:contoso-stages.");
    expect(result.output[1]).toBe(
      "epic → review-epic → specify → review-spec → plan → review-plan → tasks → implement → qa-review → review-qa",
    );
  });

  it("resolve.anAnchorOnAnInsertedStep.failsWithTheLabsEditOneError", () => {
    const result = checkResolve(anchorOnEpic);

    expect(result.ok).toBe(false);
    expect(result.headline).toBe("refused");
    expect(result.output).toEqual([
      "Error: Overlay 'contoso-stages' has invalid edits:",
      "  - Edit 1: anchor 'epic' does not match any base step id.",
      "Edit numbers count from 0: Edit 1 is the second edit.",
    ]);
  });

  it("resolve.everyBadAnchor.isListedWithItsOwnEditNumber", () => {
    const both = {
      ...FIXTURE_OVERLAY,
      edits: FIXTURE_OVERLAY.edits.map((edit, i) =>
        i === 1 ? { ...edit, anchor: "epic" } : i === 3 ? { ...edit, anchor: "qa-review" } : edit,
      ),
    };

    expect(checkResolve(both).output).toEqual([
      "Error: Overlay 'contoso-stages' has invalid edits:",
      "  - Edit 1: anchor 'epic' does not match any base step id.",
      "  - Edit 3: anchor 'qa-review' does not match any base step id.",
      "Edit numbers count from 0: Edit 1 is the second edit.",
    ]);
  });

  it("resolve.anAnchorThatIsNotAStepAtAll.failsToo", () => {
    expect(checkResolve(withEdit(0, { anchor: "deploy" })).output[1]).toBe(
      "  - Edit 0: anchor 'deploy' does not match any base step id.",
    );
  });

  it("resolve.aBadOnReject.stillResolvesToTheSameTenNodes", () => {
    const result = checkResolve(reworkOnQa);

    expect(result.ok).toBe(true);
    expect(result.output).toEqual(checkResolve(FIXTURE_OVERLAY).output);
  });

  it("resolve.aDotInTheId.isNotItsConcern", () => {
    const result = checkResolve(dottedId);

    expect(result.ok).toBe(true);
    expect(result.output[0]).toBe("✓ Resolved speckit: 10 steps, 4 from project:contoso.stages.");
  });
});

describe("workflow run checks the step config, where on_reject is finally refused", () => {
  it("run.theFixture.isAcceptedAndStartsNothing", () => {
    const result = checkRun(FIXTURE_OVERLAY);

    expect(result).toMatchObject({ stage: "run", ok: true, headline: "accepted", note: null });
    expect(result.output.join("\n")).toContain("A real run would start at epic. This drill starts none");
  });

  it("run.reworkOnAGate.isRefusedWithTheAllowedValuesAndNoRunState", () => {
    const result = checkRun(reworkOnQa);

    expect(result.ok).toBe(false);
    expect(result.headline).toBe("refused");
    expect(result.output).toEqual([
      "Error: overlay 'contoso-stages': 'on_reject' must be 'abort', 'skip', or 'retry' (found 'rework').",
      "No run state was written.",
    ]);
  });

  it("run.theAllowedValues.arePrintedInTheOrderTheLabGivesThem", () => {
    expect([...ON_REJECT_VALUES]).toEqual(["abort", "skip", "retry"]);
  });

  it.each(ON_REJECT_VALUES)("run.%s.isAccepted", (value) => {
    expect(checkRun(withEdit(3, { onReject: value })).ok).toBe(true);
  });

  it("run.eachBadValue.isNamedOnceEvenWhenTwoGatesUseIt", () => {
    const twice = withEdit(1, { onReject: "rework" });
    const both: Overlay = { ...twice, edits: twice.edits.map((edit, i) => (i === 3 ? { ...edit, onReject: "rework" } : edit)) };

    expect(checkRun(both).output[0]).toContain("(found 'rework').");
  });

  it("run.differentBadValues.areAllNamed", () => {
    const twice = withEdit(1, { onReject: "rework" });
    const both: Overlay = { ...twice, edits: twice.edits.map((edit, i) => (i === 3 ? { ...edit, onReject: "needs-work" } : edit)) };

    expect(checkRun(both).output[0]).toContain("(found 'rework', 'needs-work').");
  });

  it("run.aCommandStep.hasNoOnRejectToJudge", () => {
    expect(FIXTURE_OVERLAY.edits.filter((edit) => edit.onReject === null).map((edit) => edit.stepId)).toEqual([
      "epic",
      "qa-review",
    ]);
    expect(checkRun(FIXTURE_OVERLAY).ok).toBe(true);
  });

  it("run.aDotInTheIdAndABadAnchor.areNotItsConcern", () => {
    expect(checkRun(dottedId).ok).toBe(true);
    expect(checkRun(anchorOnEpic).ok).toBe(true);
  });
});

describe("each stage catches its own mistake and lets the other two through", () => {
  const stages = ["add", "resolve", "run"] as const;
  const mistakes: readonly { name: string; overlay: Overlay; catchesAt: (typeof stages)[number] }[] = [
    { name: "a dot in the id", overlay: dottedId, catchesAt: "add" },
    { name: "an anchor on epic", overlay: anchorOnEpic, catchesAt: "resolve" },
    { name: "on_reject: rework", overlay: reworkOnQa, catchesAt: "run" },
  ];

  it.each(mistakes)("matrix.$name.isCaughtOnlyAt$catchesAt", ({ overlay, catchesAt }) => {
    const verdicts = Object.fromEntries(stages.map((stage) => [stage, checkStage(stage, overlay).ok]));

    expect(verdicts).toEqual(Object.fromEntries(stages.map((stage) => [stage, stage !== catchesAt])));
  });

  it("matrix.theFixture.passesAllThree", () => {
    expect(stages.map((stage) => checkStage(stage, FIXTURE_OVERLAY).ok)).toEqual([true, true, true]);
  });

  it("checks.noneOfThem.changesItsInput", () => {
    const frozen = JSON.stringify(FIXTURE_OVERLAY);

    for (const stage of stages) checkStage(stage, FIXTURE_OVERLAY);

    expect(JSON.stringify(FIXTURE_OVERLAY)).toBe(frozen);
  });
});
