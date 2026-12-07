import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Lab 21's load-lifecycle step-through (client/src/labs/sims/lab21): how one turn loads the bundle's primitives, as the kit's
 * FlowStepper walks it. The three nodes (Start turn, Match a skill, Dispatch QA), their load modes and the what-if toggle's outcome are
 * pure data and a pure function in lifecycle.ts, tested here; the component hands them to the kit. lab21-load-parity.test.ts holds the
 * load modes and the unmatched-turn lesson to the lab, the bundle README and the real agent and skill files.
 */

const here = dirname(fileURLToPath(import.meta.url));
const client = resolve(here, "../../client/src");

const QA_TOOLS = "read, search, execute, qa-boundary/write_verdict";

interface Node {
  id: string;
  label: string;
  tag: string;
  title?: string;
  detail: string;
}
interface Outcome {
  text: string;
  nodes?: Record<string, { tone: string; tag: string }>;
}
interface Toggle {
  id: string;
  label: string;
  initial?: string;
  choices: { value: string; label: string }[];
}
interface Logic {
  LIFECYCLE_ORDER: string[];
  TURN_TOGGLE: Toggle;
  lifecycleNodes: () => Node[];
  lifecycleOutcome: (values: Record<string, string>) => Outcome;
}
interface Fixture {
  LOAD_MODES: { primitive: string; mode: string; implication: string }[];
}

let logic: Logic;
let fixture: Fixture;

beforeAll(async () => {
  logic = await vi.importActual<Logic>(resolve(client, "labs/sims/lab21/lifecycle.ts"));
  fixture = await vi.importActual<Fixture>(resolve(client, "labs/sims/lab21/fixture-lifecycle.ts"));
});

const nodeOf = (id: string): Node => {
  const found = logic.lifecycleNodes().find((node) => node.id === id);
  if (!found) throw new Error(`no node ${id}`);
  return found;
};

describe("the walk", () => {
  it("lifecycleNodes.areStartTurnMatchASkillAndDispatchQaInThatOrder", () => {
    expect(logic.lifecycleNodes().map((node) => node.label)).toEqual(["Start turn", "Match a skill", "Dispatch QA"]);
    expect(logic.LIFECYCLE_ORDER).toEqual(logic.lifecycleNodes().map((node) => node.id));
  });

  it("lifecycleNodes.eachNamesItsLoadMode", () => {
    expect(logic.lifecycleNodes().map((node) => node.tag)).toEqual(["eager", "on demand", "dispatched"]);
  });

  it("lifecycleNodes.theFirstLightsTheEagerInstructions", () => {
    expect(nodeOf("turn").detail).toMatch(/instructions/i);
    expect(nodeOf("turn").detail).toMatch(/every (relevant )?turn/i);
  });

  it("lifecycleNodes.theSecondRevealsTheQaReviewSkillOnDemand", () => {
    expect(nodeOf("skill").detail).toContain("qa-review");
    expect(nodeOf("skill").detail).toMatch(/on demand/i);
    expect(nodeOf("skill").detail).toMatch(/description/i);
  });

  it("lifecycleNodes.theThirdRevealsTheQaToolListNoEditAndExplicitSkillInvocation", () => {
    expect(nodeOf("agent").detail).toContain(QA_TOOLS);
    expect(nodeOf("agent").detail).toMatch(/no edit/i);
    expect(nodeOf("agent").detail).toMatch(/runs qa-review explicitly/i);
  });

  it("lifecycleNodes.hasNoDetailLongerThanAShortParagraph", () => {
    for (const node of logic.lifecycleNodes()) expect(node.detail.split(/\s+/).length, node.id).toBeLessThanOrEqual(30);
  });
});

describe("the what-if toggle", () => {
  it("turnToggle.isOneLabelledChoiceBetweenAMatchAndNoMatchStartingOnAMatch", () => {
    expect(logic.TURN_TOGGLE.choices.map((choice) => choice.value)).toEqual(["match", "miss"]);
    expect(logic.TURN_TOGGLE.initial).toBe("match");
    expect(logic.TURN_TOGGLE.label.length).toBeGreaterThan(0);
    for (const choice of logic.TURN_TOGGLE.choices) expect(choice.label.length).toBeGreaterThan(0);
  });

  it("lifecycleOutcome.aMatchingTurn.loadsTheSkillOnDemandAndRunsQaWithItsOwnToolsOnly", () => {
    const outcome = logic.lifecycleOutcome({ [logic.TURN_TOGGLE.id]: "match" });

    expect(outcome.text).toContain("qa-review");
    expect(outcome.text).toMatch(/loads on demand/i);
    expect(outcome.nodes?.skill).toMatchObject({ tone: "allowed" });
    expect(outcome.nodes?.skill?.tag).toMatch(/loaded/);
    expect(outcome.nodes?.turn).toMatchObject({ tone: "allowed" });
  });

  it("lifecycleOutcome.anUnmatchedTurn.doesNotAutoLoadTheSkillWithoutClaimingItCanNeverLoad", () => {
    const outcome = logic.lifecycleOutcome({ [logic.TURN_TOGGLE.id]: "miss" });

    expect(outcome.text).toMatch(/does not auto-load from this turn/i);
    expect(outcome.text).not.toMatch(/never loads/i);
    expect(outcome.text).toMatch(/mandatory rule/i);
    expect(outcome.text).toMatch(/instructions/i);
    expect(outcome.nodes?.skill).toEqual({ tone: "refused", tag: "not loaded" });
  });

  it("lifecycleOutcome.anUnmatchedTurn.stillLoadsTheEagerInstructions", () => {
    const outcome = logic.lifecycleOutcome({ [logic.TURN_TOGGLE.id]: "miss" });

    expect(outcome.nodes?.turn).toMatchObject({ tone: "allowed" });
  });

  it("lifecycleOutcome.everyTintCarriesAWordSoColourIsNeverTheOnlySignal", () => {
    for (const value of ["match", "miss"]) {
      const nodes = logic.lifecycleOutcome({ [logic.TURN_TOGGLE.id]: value }).nodes ?? {};

      for (const status of Object.values(nodes)) expect(status.tag.trim().length).toBeGreaterThan(0);
    }
  });

  it("lifecycleOutcome.onlyNamesNodesTheWalkHas", () => {
    const ids = new Set(logic.LIFECYCLE_ORDER);

    for (const value of ["match", "miss"]) {
      for (const id of Object.keys(logic.lifecycleOutcome({ [logic.TURN_TOGGLE.id]: value }).nodes ?? {})) expect(ids.has(id), id).toBe(true);
    }
  });

  it("lifecycleOutcome.anyValueButMissIsAMatch", () => {
    expect(logic.lifecycleOutcome({ [logic.TURN_TOGGLE.id]: "whatever" })).toEqual(logic.lifecycleOutcome({ [logic.TURN_TOGGLE.id]: "match" }));
    expect(logic.lifecycleOutcome({})).toEqual(logic.lifecycleOutcome({ [logic.TURN_TOGGLE.id]: "match" }));
  });

  it("lifecycleOutcome.isPure", () => {
    const values = { [logic.TURN_TOGGLE.id]: "miss" };
    const snapshot = JSON.stringify(values);

    expect(logic.lifecycleOutcome(values)).toEqual(logic.lifecycleOutcome(values));
    expect(JSON.stringify(values)).toBe(snapshot);
  });
});

describe("the load modes the walk teaches", () => {
  it("loadModes.areEagerLazyAndDispatcherMediatedInTheLabsOrder", () => {
    expect(fixture.LOAD_MODES.map((row) => row.mode)).toEqual([
      "Eager preload",
      "Lazy/on-demand, matched from their descriptions",
      "Dispatcher-mediated",
    ]);
  });

  it("loadModes.theSkillRowWarnsAgainstHidingNonNegotiablePolicyInASkill", () => {
    expect(fixture.LOAD_MODES[1]?.implication).toBe("Do not hide non-negotiable policy in an auto-activated skill.");
  });
});
