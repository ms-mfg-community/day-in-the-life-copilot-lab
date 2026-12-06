import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createElement, type ComponentProps, type ComponentType, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";

/**
 * FlowStepper (client/src/labs/kit). Its decisions are pure functions in flow-logic.ts, tested here directly; the stepper
 * itself is rendered to static markup, the way phase6-rendered renders every step body, so a step that holds one stays
 * server-renderable. Keyboard, focus, Play, motion, Enlarge and width need a browser and are driven in kit.spec.ts.
 */

const here = dirname(fileURLToPath(import.meta.url));
const client = resolve(here, "../../client/src");

interface Node {
  id: string;
  label: string;
  tag?: string;
  title?: string;
  detail: ReactNode;
}

interface Outcome {
  text: string;
  nodes?: Record<string, { tone: string; tag: string }>;
}

interface State {
  selected: string | null;
  values: Record<string, string>;
  playing: boolean;
  lastWalked: string | null;
}

type Action =
  | { type: "select"; id: string; order?: readonly string[] }
  | { type: "step"; delta: 1 | -1; order: readonly string[] }
  | { type: "set"; toggle: string; value: string }
  | { type: "play"; order: readonly string[] }
  | { type: "tick"; order: readonly string[] }
  | { type: "pause" };

interface FlowLogic {
  PLAY_STEP_MS: number;
  TONE_GLYPH: Record<string, string>;
  resolveOrder: (nodes: readonly Node[], order: readonly string[] | undefined) => string[];
  initialValues: (toggles: readonly { id: string; choices: readonly { value: string }[]; initial?: string }[]) => Record<string, string>;
  initialFlowState: (toggles: readonly { id: string; choices: readonly { value: string }[]; initial?: string }[]) => State;
  returnWalkTarget: (order: readonly string[], lastWalked: string | null) => string | undefined;
  flowReducer: (state: State, action: Action) => State;
  nodeStatus: (node: Node, outcome: Outcome | undefined) => { tag: string; tone: string | undefined };
  listedNodes: (nodes: readonly Node[], order: readonly string[]) => Node[];
  edgesFrom: (edges: readonly { from: string; to: string; label?: string }[], id: string) => { from: string; to: string; label?: string }[];
}

const NODES: Node[] = [
  { id: "a", label: "Start turn", tag: "eager", detail: "Eager rules load." },
  { id: "b", label: "Match a skill", tag: "on demand", title: "Match", detail: "A skill is revealed." },
  { id: "c", label: "Dispatch QA", detail: "The agent runs." },
  { id: "d", label: "Finish", detail: "Done." },
];
const ORDER = ["a", "b", "c", "d"];

describe("flow-logic", () => {
  let logic: FlowLogic;
  const run = (state: State, ...actions: Action[]): State => actions.reduce(logic.flowReducer, state);
  const fresh = (): State => logic.initialFlowState([]);

  beforeAll(async () => {
    logic = await vi.importActual<FlowLogic>(resolve(client, "labs/kit/flow-logic.ts"));
  });

  describe("resolveOrder", () => {
    it("resolveOrder.noOrderGiven.isTheNodesOwnOrder", () => {
      expect(logic.resolveOrder(NODES, undefined)).toEqual(ORDER);
    });

    it("resolveOrder.anAuthoredOrder.isKept", () => {
      expect(logic.resolveOrder(NODES, ["c", "a"])).toEqual(["c", "a"]);
    });

    it("resolveOrder.anUnknownOrRepeatedId.isDropped", () => {
      expect(logic.resolveOrder(NODES, ["a", "ghost", "b", "a"])).toEqual(["a", "b"]);
    });

    it("resolveOrder.anEmptyOrder.walksNothing", () => {
      expect(logic.resolveOrder(NODES, [])).toEqual([]);
    });
  });

  describe("initial state", () => {
    const toggles = [
      { id: "policy", choices: [{ value: "list" }, { value: "empty" }] },
      { id: "prompt", choices: [{ value: "match" }, { value: "miss" }], initial: "miss" },
      { id: "bare", choices: [] },
    ];

    it("initialValues.eachToggle.startsAtItsInitialOrItsFirstChoice", () => {
      expect(logic.initialValues(toggles)).toEqual({ policy: "list", prompt: "miss", bare: "" });
    });

    it("initialFlowState.beforeAnything.selectsNothingAndIsNotPlaying", () => {
      expect(logic.initialFlowState(toggles)).toEqual({
        selected: null,
        values: { policy: "list", prompt: "miss", bare: "" },
        playing: false,
        lastWalked: null,
      });
    });
  });

  describe("selecting and stepping", () => {
    it("select.aNode.selectsIt", () => {
      expect(run(fresh(), { type: "select", id: "b" }).selected).toBe("b");
    });

    it("select.theSelectedNodeAgain.clearsIt", () => {
      expect(run(fresh(), { type: "select", id: "b" }, { type: "select", id: "b" }).selected).toBeNull();
    });

    it("select.anotherNode.replacesTheSelection", () => {
      expect(run(fresh(), { type: "select", id: "b" }, { type: "select", id: "c" }).selected).toBe("c");
    });

    it("step.nextFromNothing.landsOnTheFirstAndPreviousStaysOnNothing", () => {
      expect(run(fresh(), { type: "step", delta: 1, order: ORDER }).selected).toBe("a");
      expect(run(fresh(), { type: "step", delta: -1, order: ORDER }).selected).toBeNull();
    });

    it("step.atEitherEnd.clamps", () => {
      const last = run(fresh(), { type: "select", id: "d" });

      expect(run(last, { type: "step", delta: 1, order: ORDER }).selected).toBe("d");
      expect(run(fresh(), { type: "select", id: "a" }, { type: "step", delta: -1, order: ORDER }).selected).toBe("a");
    });

    it("step.followsTheAuthoredOrderNotTheNodeOrder", () => {
      const order = ["c", "a"];
      const first = run(fresh(), { type: "step", delta: 1, order });

      expect(first.selected).toBe("c");
      expect(run(first, { type: "step", delta: 1, order }).selected).toBe("a");
    });

    it("step.aNodeOutsideTheOrder.isLeftAlone", () => {
      const out = run(fresh(), { type: "select", id: "d" });

      expect(run(out, { type: "step", delta: 1, order: ["a", "b"] }).selected).toBe("d");
    });
  });

  describe("what-if values", () => {
    it("set.aToggle.changesOnlyThatValueAndMutatesNothing", () => {
      const before = logic.initialFlowState([
        { id: "policy", choices: [{ value: "list" }, { value: "empty" }] },
        { id: "prompt", choices: [{ value: "match" }] },
      ]);
      const after = run(before, { type: "set", toggle: "policy", value: "empty" });

      expect(after.values).toEqual({ policy: "empty", prompt: "match" });
      expect(before.values).toEqual({ policy: "list", prompt: "match" });
      expect(after.selected).toBeNull();
    });
  });

  describe("Play", () => {
    it("play.fromNothing.selectsTheFirstAndStartsPlaying", () => {
      expect(run(fresh(), { type: "play", order: ORDER })).toMatchObject({ selected: "a", playing: true });
    });

    it("play.fromTheMiddle.carriesOnFromWhereItIs", () => {
      const middle = run(fresh(), { type: "select", id: "b" });

      expect(run(middle, { type: "play", order: ORDER })).toMatchObject({ selected: "b", playing: true });
    });

    it("play.fromTheLastNode.startsAgainAtTheFirst", () => {
      const last = run(fresh(), { type: "select", id: "d" });

      expect(run(last, { type: "play", order: ORDER })).toMatchObject({ selected: "a", playing: true });
    });

    it("play.withNothingToWalk.doesNothing", () => {
      expect(run(fresh(), { type: "play", order: [] })).toEqual(fresh());
    });

    it("tick.whilePlaying.advancesOneNodeAndStopsOnTheLast", () => {
      let state = run(fresh(), { type: "play", order: ORDER });
      const seen: (string | null)[] = [state.selected];
      for (let tick = 0; tick < 5; tick += 1) {
        state = run(state, { type: "tick", order: ORDER });
        seen.push(state.selected);
      }

      expect(seen).toEqual(["a", "b", "c", "d", "d", "d"]);
      expect(state.playing).toBe(false);
    });

    it("tick.whenNotPlaying.changesNothing", () => {
      const idle = run(fresh(), { type: "select", id: "b" });

      expect(run(idle, { type: "tick", order: ORDER })).toBe(idle);
    });

    it("pause.whilePlaying.stopsItAndKeepsTheSelection", () => {
      const playing = run(fresh(), { type: "play", order: ORDER }, { type: "tick", order: ORDER });

      expect(run(playing, { type: "pause" })).toMatchObject({ selected: "b", playing: false });
    });

    it("select.andStepByHand.eachStopPlay", () => {
      const playing = run(fresh(), { type: "play", order: ORDER });

      expect(run(playing, { type: "select", id: "c" }).playing).toBe(false);
      expect(run(playing, { type: "step", delta: 1, order: ORDER }).playing).toBe(false);
    });

    it("PLAY_STEP_MS.isLongEnoughToReadAStep", () => {
      expect(logic.PLAY_STEP_MS).toBeGreaterThanOrEqual(1000);
    });
  });

  describe("what the nodes show", () => {
    const outcome: Outcome = {
      text: "Refused.",
      nodes: { c: { tone: "refused", tag: "refused" } },
    };

    it("nodeStatus.aNodeTheOutcomeNames.showsItsWordAndTone", () => {
      expect(logic.nodeStatus(NODES[2] as Node, outcome)).toEqual({ tag: "refused", tone: "refused" });
    });

    it("nodeStatus.aNodeTheOutcomeLeavesOut.keepsItsOwnTagAndNoTint", () => {
      expect(logic.nodeStatus(NODES[0] as Node, outcome)).toEqual({ tag: "eager", tone: undefined });
      expect(logic.nodeStatus(NODES[2] as Node, undefined)).toEqual({ tag: "", tone: undefined });
    });

    it("nodeStatus.theOutcomesWord.replacesTheNodesOwnTag", () => {
      const replaced: Outcome = { text: "x", nodes: { a: { tone: "allowed", tag: "allowed" } } };

      expect(logic.nodeStatus(NODES[0] as Node, replaced).tag).toBe("allowed");
    });

    it("TONE_GLYPH.everyTone.hasAGlyphSoATintIsNeverColourAlone", () => {
      expect(Object.keys(logic.TONE_GLYPH).sort()).toEqual(["allowed", "caution", "info", "refused"]);
      for (const glyph of Object.values(logic.TONE_GLYPH)) expect(glyph.length).toBeGreaterThan(0);
    });

    it("listedNodes.theOrderFirst.thenAnyNodeTheOrderLeavesOut", () => {
      expect(logic.listedNodes(NODES, ["c", "a"]).map((node) => node.id)).toEqual(["c", "a", "b", "d"]);
    });

    it("edgesFrom.aNode.returnsItsOutgoingEdgesInAuthoredOrder", () => {
      const edges = [
        { from: "a", to: "b" },
        { from: "b", to: "c", label: "if matched" },
        { from: "a", to: "d", label: "if not" },
      ];

      expect(logic.edgesFrom(edges, "a").map((edge) => edge.to)).toEqual(["b", "d"]);
      expect(logic.edgesFrom(edges, "d")).toEqual([]);
    });

    it("returnWalkTarget.returnsLastWalkedInOrderElseFirstWalkedStep", () => {
      const partial = ["a", "b"];
      const walked = run(fresh(), { type: "step", delta: 1, order: partial }, { type: "step", delta: 1, order: partial });
      const offBranch = run(walked, { type: "select", id: "c", order: partial });

      expect(offBranch.selected).toBe("c");
      expect(offBranch.lastWalked).toBe("b");
      expect(logic.returnWalkTarget(partial, offBranch.lastWalked)).toBe("b");
      expect(logic.returnWalkTarget(partial, null)).toBe("a");
      expect(logic.returnWalkTarget(partial, "c")).toBe("a");
      expect(logic.returnWalkTarget([], null)).toBeUndefined();
    });
  });
});

interface StepperModule {
  FlowStepper: ComponentType<{
    title: string;
    nodes: readonly Node[];
    edges?: readonly { from: string; to: string; label?: string }[];
    order?: readonly string[];
    toggles?: readonly { id: string; label: string; choices: readonly { value: string; label: string }[]; initial?: string }[];
    outcome?: (values: Record<string, string>) => Outcome;
  }>;
}

describe("FlowStepper, rendered without a browser", () => {
  let kit: StepperModule;

  beforeAll(async () => {
    kit = await vi.importActual<StepperModule>(resolve(client, "labs/kit/index.ts"));
  });

  const toggles = [
    { id: "policy", label: "Marketplace policy", choices: [{ value: "list", label: "Explicit list" }, { value: "empty", label: "Empty list" }] },
  ];
  const outcome = (values: Record<string, string>): Outcome =>
    values.policy === "empty"
      ? { text: "Install refused.", nodes: { c: { tone: "refused", tag: "refused" } } }
      : { text: "Install allowed.", nodes: { c: { tone: "allowed", tag: "allowed" } } };
  const stepper = (props: Partial<ComponentProps<StepperModule["FlowStepper"]>> = {}): string =>
    renderToStaticMarkup(
      createElement(kit.FlowStepper, {
        title: "One turn",
        nodes: NODES,
        edges: [{ from: "a", to: "b", label: "if matched" }],
        order: ["a", "b", "c", "d"],
        toggles,
        outcome,
        ...props,
      }),
    );

  it("render.inANodeEnvironment.touchesNeitherWindowNorDocumentNorMatchMedia", () => {
    const globals = globalThis as Record<string, unknown>;

    expect(globals.window).toBeUndefined();
    expect(globals.document).toBeUndefined();
    expect(globals.matchMedia).toBeUndefined();
    expect(() => stepper()).not.toThrow();
  });

  it("render.everyNode.isAButtonWithAriaPressedAndItsStatusTag", () => {
    const html = stepper();

    for (const node of NODES) {
      expect(html).toContain(`data-flow-node="${node.id}"`);
    }
    expect(html.match(/<button type="button" class="flow-node[^"]*" aria-pressed="false"/g)).toHaveLength(4);
    expect(html).toContain('<span class="flow-tag">eager</span>');
  });

  it("render.theOutcomeTint.alwaysComesWithItsWordAndAGlyph", () => {
    expect(stepper()).toContain(
      '<span class="flow-tag"><span aria-hidden="true">✓ </span>allowed</span>',
    );
    expect(stepper({ toggles: [{ ...toggles[0], initial: "empty" } as never] })).toContain(
      '<span class="flow-tag"><span aria-hidden="true">✕ </span>refused</span>',
    );
  });

  it("render.theWalkButtons.startWithPrevDisabledAndNextEnabledAndNoStepChosen", () => {
    const html = stepper();

    expect(html).toContain('class="flow-step flow-prev" aria-disabled="true">Prev</button>');
    expect(html).toContain('class="flow-step flow-next" aria-disabled="false">Next</button>');
    expect(html).toContain('<span class="flow-badge">4 steps</span>');
    expect(html).toContain('data-playing="false"');
    expect(html).toContain(">Play</button>");
  });

  it("render.theLiveRegions.arePoliteStatusRegions", () => {
    const html = stepper();

    expect(html.match(/role="status" aria-live="polite" aria-atomic="true"/g)).toHaveLength(2);
    expect(html).toContain("Select a step, or press Next to walk the flow.");
    expect(html).toContain('<strong>Predicted outcome (current choices)</strong> <span>Install allowed.</span>');
  });

  it("render.theOperatingCue.appearsBeforeTheNodeList", () => {
    const html = stepper();

    expect(html.indexOf('class="flow-hint"')).toBeGreaterThan(-1);
    expect(html.indexOf('class="flow-hint"')).toBeLessThan(html.indexOf('class="flow-nodes"'));
  });

  it("render.theWhatIfToggles.areLabelledGroupsWithOneButtonPressed", () => {
    const html = stepper();

    expect(html).toContain('role="group" aria-label="Marketplace policy"');
    expect(html).toContain('aria-pressed="true" data-flow-toggle="policy" data-flow-choice="list"');
    expect(html).toContain('aria-pressed="false" data-flow-toggle="policy" data-flow-choice="empty"');
  });

  it("render.theEdges.areConnectorsUnderTheirSourceNode", () => {
    expect(stepper()).toContain(
      '<ul class="flow-edges" aria-label="Leads to"><li class="flow-edge"><span aria-hidden="true">↓ </span>if matched, then <strong>Match a skill</strong></li></ul>',
    );
  });

  it("render.theTextVersion.isAClosedDetailsListingEveryNodeInOrder", () => {
    const html = stepper({ order: ["c", "a", "b", "d"] });
    const list = /<details class="flow-text"><summary>Text version<\/summary><ol>([\s\S]*?)<\/ol><\/details>/.exec(html)?.[1] ?? "";

    expect([...list.matchAll(/<strong>([^<]+)<\/strong>/g)].map((match) => match[1])).toEqual([
      "Dispatch QA",
      "Start turn",
      "Match a skill",
      "Finish",
    ]);
    expect(html).not.toMatch(/<details class="flow-text" open/);
  });

  it("render.aStepperWithNoTogglesOrOutcome.drawsNeither", () => {
    const html = stepper({ toggles: undefined, outcome: undefined });

    expect(html).not.toContain("flow-toggles");
    expect(html).not.toContain("flow-outcome");
    expect(html.match(/role="status"/g)).toHaveLength(1);
  });

  it("render.enlarge.isOneButtonAndAClosedEmptyDialog", () => {
    const html = stepper();

    expect(html).toContain('<button type="button" class="kit-enlarge" aria-haspopup="dialog">Enlarge ⤢</button>');
    expect(html).toMatch(/<dialog class="kit-dialog" aria-labelledby="[^"]+"><\/dialog>/);
    expect(html.match(/<figure /g)).toHaveLength(1);
  });

  it("render.motionAttribute.isOkOnTheServerAndTheFirstPaint", () => {
    expect(stepper()).toContain('data-motion="ok"');
  });
});
