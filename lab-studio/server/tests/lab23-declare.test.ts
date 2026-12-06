import { describe, expect, it } from "vitest";
import { STEPS } from "../../client/src/labs/sims/lab23/fixture.js";
import {
  canAddOverlay,
  canResolve,
  canRestore,
  canShorten,
  describeAnchor,
  describeNode,
  initialState,
  isResolved,
  manifestRows,
  mapNodes,
  mapTitle,
  placeHint,
  reduce,
  type DeclareAction,
  type DeclareState,
} from "../../client/src/labs/sims/lab23/declare.js";
import { stepAfterKey, tabStopId } from "../../client/src/labs/sims/lab23/map-nav.js";

/**
 * The pure state machine behind Lab 23's declare-then-place map (spec B1): try `specify extension add --dev` with the right and
 * the shortened command name, add the overlay, resolve it, and watch six steps become ten. The component renders what these
 * functions decide. lab23-fixture-parity.test.ts holds the projection to the real manifest, overlay and lab; the browser
 * acceptance tests (tests/labs/studio-sim-lab23.mjs) drive it again signed out.
 */

const shorten: DeclareAction = { type: "shorten" };
const restore: DeclareAction = { type: "restore" };
const tryAdd: DeclareAction = { type: "try-extension" };
const addOverlay: DeclareAction = { type: "add-overlay" };
const resolve: DeclareAction = { type: "resolve" };

const play = (...actions: readonly DeclareAction[]): DeclareState => actions.reduce(reduce, initialState());

const NAMESPACE_ERROR =
  "Validation Error: Command 'speckit.contoso.epic' must use extension namespace 'contoso-review'";

describe("the map before anything is done", () => {
  it("initial.theMap.showsTheSixBaseStepsInOrderAndNothingElse", () => {
    const nodes = mapNodes(initialState());

    expect(nodes.map((node) => node.id)).toEqual(["specify", "review-spec", "plan", "review-plan", "tasks", "implement"]);
    expect(nodes.every((node) => node.layer === "base")).toBe(true);
    expect(isResolved(initialState())).toBe(false);
    expect(mapTitle(initialState())).toBe("Base workflow: 6 steps");
  });

  it("initial.theBaseSteps.areLabelledBaseAndTheTwoGatesAreLabelledGateToo", () => {
    expect(mapNodes(initialState()).map((node) => node.tag)).toEqual([
      "base",
      "base · gate",
      "base",
      "base · gate",
      "base",
      "base",
    ]);
  });

  it("initial.nothingHasHappened", () => {
    const state = initialState();

    expect(state).toMatchObject({ epicName: "fixture", installed: false, attempt: null, add: null, resolve: null, seq: 0 });
  });

  it("initial.onlyTheDeclareStageIsOpen", () => {
    const state = initialState();

    expect([canShorten(state), canRestore(state), canAddOverlay(state), canResolve(state)]).toEqual([
      true,
      false,
      false,
      false,
    ]);
  });

  it("initial.theManifest.showsTheFixturesLinesWithTheRealCommandName", () => {
    expect(manifestRows(initialState())).toEqual([
      { text: "extension:", edited: false },
      { text: "  id: contoso-review", edited: false },
      { text: "provides:", edited: false },
      { text: "  commands:", edited: false },
      { text: "    - name: speckit.contoso-review.epic", edited: false },
      { text: "    - name: speckit.contoso-review.qa-review", edited: false },
    ]);
  });
});

describe("the shortened command name fails at install, with the lab's namespace error", () => {
  it("shorten.editsTheEpicLineAndMarksItEdited", () => {
    const rows = manifestRows(play(shorten));

    expect(rows[4]).toEqual({ text: "    - name: speckit.contoso.epic", edited: true });
    expect(rows.filter((row) => row.edited)).toHaveLength(1);
  });

  it("shorten.thenRestore.putsTheManifestBack", () => {
    expect(manifestRows(play(shorten, restore))).toEqual(manifestRows(initialState()));
    expect([canShorten(play(shorten)), canRestore(play(shorten))]).toEqual([false, true]);
  });

  it("try.withTheShortenedName.printsTheNamespaceErrorVerbatim", () => {
    const state = play(shorten, tryAdd);

    expect(state.attempt?.ok).toBe(false);
    expect(state.attempt?.output).toEqual(["$ specify extension add --dev /tmp/broken-copy", NAMESPACE_ERROR]);
    expect(state.installed).toBe(false);
  });

  it("try.withTheShortenedName.saysItFailsAtInstallNotAtParse", () => {
    expect(play(shorten, tryAdd).attempt?.note).toBe(
      "It fails at install, not when the YAML is parsed: a manifest that loads fine can still be rejected.",
    );
  });

  it("try.withTheShortenedNameAfterInstalling.needsForceAndSaysWhy", () => {
    const state = play(tryAdd, shorten, tryAdd);

    expect(state.attempt?.output).toEqual(["$ specify extension add --dev /tmp/broken-copy --force", NAMESPACE_ERROR]);
    expect(state.attempt?.note).toContain("--force");
    expect(state.attempt?.note).toContain("Extension 'contoso-review' is already installed");
    expect(state.installed).toBe(true);
  });

  it("try.withTheShortenedName.leavesTheOverlayStageClosed", () => {
    expect(canAddOverlay(play(shorten, tryAdd))).toBe(false);
  });
});

describe("the real command name installs, and the extension list shows Commands: 2", () => {
  it("try.withTheRealName.showsTheAddAndTheListWithCommandsTwo", () => {
    const state = play(tryAdd);

    expect(state.attempt?.ok).toBe(true);
    expect(state.attempt?.output).toEqual([
      "$ specify extension add --dev ../labs/fixtures/lab23/contoso-review",
      "Added contoso-review (simulated: nothing was installed).",
      "$ specify extension list",
      "contoso-review · Commands: 2",
    ]);
    expect(state.installed).toBe(true);
  });

  it("try.afterTheErrorThenRestore.showsCommandsTwo", () => {
    const state = play(shorten, tryAdd, restore, tryAdd);

    expect(state.attempt?.output.at(-1)).toBe("contoso-review · Commands: 2");
    expect(state.installed).toBe(true);
  });

  it("try.theCountIsTheNumberOfCommandsTheManifestDeclares", () => {
    expect(manifestRows(initialState()).filter((row) => row.text.includes("- name: speckit."))).toHaveLength(2);
  });

  it("try.twiceWithTheRealName.repeatsTheLabsAlreadyInstalledMessage", () => {
    const state = play(tryAdd, tryAdd);

    expect(state.attempt?.ok).toBe(false);
    expect(state.attempt?.output).toEqual([
      "$ specify extension add --dev ../labs/fixtures/lab23/contoso-review",
      "Extension 'contoso-review' is already installed",
    ]);
    expect(state.installed).toBe(true);
  });

  it("try.installing.opensTheOverlayStage", () => {
    const state = play(tryAdd);

    expect([canAddOverlay(state), canResolve(state)]).toEqual([true, false]);
  });
});

describe("the overlay is added, then resolved, in that order", () => {
  it("addOverlay.beforeTheExtensionIsInstalled.isRefusedAndChangesNothing", () => {
    const before = initialState();

    expect(reduce(before, addOverlay)).toBe(before);
  });

  it("addOverlay.afterInstalling.passesAndSaysWhereItLands", () => {
    const state = play(tryAdd, addOverlay);

    expect(state.add).toMatchObject({ stage: "add", ok: true });
    expect(state.add?.output).toEqual([
      "Added overlay 'contoso-stages' (simulated): its manifest shape is valid.",
      "Lands at .specify/workflows/overlays/speckit/contoso-stages.yml: under speckit, the workflow it extends, not under its own id.",
    ]);
    expect(isResolved(state)).toBe(false);
    expect(mapNodes(state)).toHaveLength(6);
  });

  it("addOverlay.opensResolveAndClosesItself", () => {
    const state = play(tryAdd, addOverlay);

    expect([canAddOverlay(state), canResolve(state)]).toEqual([false, true]);
  });

  it("resolve.beforeTheOverlayIsAdded.isRefusedAndChangesNothing", () => {
    const before = play(tryAdd);

    expect(reduce(before, resolve)).toBe(before);
  });

  it("resolve.afterAdding.passesWithTheTenStepsAndTheFourTheOverlayPlaced", () => {
    const state = play(tryAdd, addOverlay, resolve);

    expect(state.resolve).toMatchObject({ stage: "resolve", ok: true });
    expect(state.resolve?.output).toEqual(["✓ Resolved speckit: 10 steps, 4 from project:contoso-stages."]);
    expect(isResolved(state)).toBe(true);
    expect(canResolve(state)).toBe(false);
  });

  it("resolve.theMap.nowListsTheTenStepsInTheResolvedOrder", () => {
    const nodes = mapNodes(play(tryAdd, addOverlay, resolve));

    expect(nodes.map((node) => node.id)).toEqual(STEPS.map((step) => step.id));
    expect(mapTitle(play(tryAdd, addOverlay, resolve))).toBe("Overlaid workflow: 10 steps");
  });

  it("resolve.theMap.hasSixBaseStepsAndFourOverlayStepsLabelledInText", () => {
    const nodes = mapNodes(play(tryAdd, addOverlay, resolve));

    expect(nodes.filter((node) => node.tag.startsWith("base"))).toHaveLength(6);
    expect(nodes.filter((node) => node.tag.startsWith("overlay"))).toHaveLength(4);
    expect(nodes.filter((node) => node.tag.endsWith("gate")).map((node) => node.id)).toEqual([
      "review-epic",
      "review-spec",
      "review-plan",
      "review-qa",
    ]);
    expect(nodes.map((node) => node.tag)).toEqual([
      "overlay",
      "overlay · gate",
      "base",
      "base · gate",
      "base",
      "base · gate",
      "base",
      "base",
      "overlay",
      "overlay · gate",
    ]);
  });

  it("resolve.theBaseStepsKeepTheirPlace", () => {
    const base = (state: DeclareState): string[] =>
      mapNodes(state)
        .filter((node) => node.layer === "base")
        .map((node) => node.id);

    expect(base(play(tryAdd, addOverlay, resolve))).toEqual(base(initialState()));
  });

  it("resolve.doneInAnyOtherOrder.neverGetsToTheTenNodeMap", () => {
    const wrongOrders: readonly (readonly DeclareAction[])[] = [
      [resolve],
      [addOverlay, resolve],
      [shorten, tryAdd, addOverlay, resolve],
    ];

    for (const actions of wrongOrders) expect(isResolved(play(...actions))).toBe(false);
  });

  it("resolve.afterEarlierFailedAttempts.stillReachesTheMapOnceTheNameIsRestored", () => {
    const state = play(shorten, tryAdd, restore, tryAdd, addOverlay, resolve);

    expect(isResolved(state)).toBe(true);
    expect(mapNodes(state)).toHaveLength(10);
  });
});

describe("each overlay step says where it came from, where it anchors and why", () => {
  const nodeOf = (id: string) => {
    const node = mapNodes(play(tryAdd, addOverlay, resolve)).find((candidate) => candidate.id === id);
    if (!node) throw new Error(`no node ${id}`);
    return node;
  };

  it("reviewEpic.isPlacedByEditOneAnchoredOnSpecifyAndSaysWhyNotEpic", () => {
    const node = nodeOf("review-epic");

    expect(node).toMatchObject({
      layer: "overlay",
      kind: "gate",
      attribution: "project:contoso-stages",
      placedBy: { edit: 1, operation: "insert_before", anchor: "specify" },
    });
    expect(node.why).toContain("Its anchor is specify, not epic");
    expect(node.why).toContain("Edit 1: anchor 'epic' does not match any base step id.");
    expect(node.excerpt).toContain("    on_reject: retry");
  });

  it("theFourOverlaySteps.anchorOnSpecifyAndImplementAsTheFixtureSays", () => {
    const placed = mapNodes(play(tryAdd, addOverlay, resolve))
      .filter((node) => node.layer === "overlay")
      .map((node) => `${node.id}: ${node.placedBy?.operation} ${node.placedBy?.anchor} (edit ${node.placedBy?.edit})`);

    expect(placed).toEqual([
      "epic: insert_before specify (edit 0)",
      "review-epic: insert_before specify (edit 1)",
      "qa-review: insert_after implement (edit 2)",
      "review-qa: insert_after implement (edit 3)",
    ]);
  });

  it("aBaseStep.isAttributedToBaseAndHasNoEditOrAnchor", () => {
    const node = nodeOf("review-spec");

    expect(node).toMatchObject({ layer: "base", kind: "gate", attribution: "base", placedBy: null });
    expect(node.excerpt).toEqual(["- id: review-spec", "  type: gate"]);
    expect(node.why).toContain("abort");
  });

  it("everyNode.hasAnExcerptAndAReason", () => {
    for (const node of mapNodes(play(tryAdd, addOverlay, resolve))) {
      expect(node.excerpt.length, node.id).toBeGreaterThanOrEqual(2);
      expect(node.why.length, node.id).toBeGreaterThan(20);
    }
  });
});

describe("what each action says, in words, for the live region", () => {
  it("describeNode.anOverlayGate.namesItsRoleSourceAnchorAndWhy", () => {
    const node = mapNodes(play(tryAdd, addOverlay, resolve)).find((candidate) => candidate.id === "review-epic");
    if (!node) throw new Error("no review-epic node");

    expect(describeAnchor(node)).toBe("insert_before: specify (edit 1)");
    expect(describeNode(node)).toBe(
      "review-epic, overlay · gate. Attribution: project:contoso-stages. Anchor: insert_before: specify (edit 1). " +
        node.why,
    );
  });

  it("describeNode.aBaseStep.saysItHasNoAnchorOfItsOwn", () => {
    const node = mapNodes(initialState()).find((candidate) => candidate.id === "plan");
    if (!node) throw new Error("no plan node");

    expect(describeAnchor(node)).toBe("none: a step of the base workflow");
    expect(describeNode(node)).toContain("plan, base. Attribution: base. Anchor: none: a step of the base workflow.");
  });

  it("hint.thePlaceCard.saysWhatComesNextInTheOrderDeclareAddResolve", () => {
    expect(placeHint(initialState())).toBe("Declare first: Add overlay opens once the extension is added.");
    expect(placeHint(play(shorten, tryAdd))).toBe("Declare first: Add overlay opens once the extension is added.");
    expect(placeHint(play(tryAdd))).toBe("Next: Add overlay.");
    expect(placeHint(play(tryAdd, addOverlay))).toBe("Next: Resolve.");
    expect(placeHint(play(tryAdd, addOverlay, resolve))).toBe("Resolved: the map above now lists all ten steps.");
  });

  it("notices.everyAction.saysWhatHappened", () => {
    expect(play(shorten).notice).toBe(
      "Shortened the epic command to speckit.contoso.epic. Its middle segment is no longer contoso-review.",
    );
    expect(play(shorten, restore).notice).toBe("Restored speckit.contoso-review.epic.");
    expect(play(shorten, tryAdd).notice).toBe(
      "Install refused: Command 'speckit.contoso.epic' must use extension namespace 'contoso-review'. It fails at install, not at parse.",
    );
    expect(play(tryAdd).notice).toBe(
      "Added contoso-review (simulated). The extension list shows Commands: 2.",
    );
    expect(play(tryAdd, tryAdd).notice).toBe("Extension 'contoso-review' is already installed.");
    expect(play(tryAdd, addOverlay).notice).toBe(
      "Added the overlay (simulated): its manifest shape is valid. It lands under speckit, the workflow it extends.",
    );
    expect(play(tryAdd, addOverlay, resolve).notice).toBe(
      "Resolved speckit: 10 steps, 4 from project:contoso-stages. The map now shows the four inserted steps, marked overlay.",
    );
  });

  it("seq.countsAcceptedActionsAndAnActionThatDoesNotApplyIsNotOne", () => {
    expect(play(shorten, tryAdd, restore, tryAdd, addOverlay, resolve).seq).toBe(6);
    expect(play(addOverlay, resolve, restore).seq).toBe(0);
  });

  it("actions.thatDoNotApply.returnTheStateTheyWereGiven", () => {
    const state = initialState();

    expect(reduce(state, restore)).toBe(state);
    const shortened = play(shorten);
    expect(reduce(shortened, shorten)).toBe(shortened);
  });

  it("reduce.neverChangesTheStateItWasGiven", () => {
    const state = play(tryAdd);
    const frozen = JSON.stringify(state);

    reduce(state, addOverlay);
    reduce(state, shorten);

    expect(JSON.stringify(state)).toBe(frozen);
  });
});

describe("the map's keyboard: the steps are one Tab stop and the arrow keys move between them", () => {
  const IDS = ["epic", "review-epic", "specify", "review-spec"];

  it("tabStop.nothingFocusedOrSelected.isTheFirstStep", () => {
    expect(tabStopId(IDS, null, null)).toBe("epic");
  });

  it("tabStop.aSelectedStep.isTheStopUntilFocusMovesElsewhere", () => {
    expect(tabStopId(IDS, null, "specify")).toBe("specify");
    expect(tabStopId(IDS, "review-spec", "specify")).toBe("review-spec");
  });

  it("tabStop.anIdThatIsNoLongerAStep.isPassedOver", () => {
    expect(tabStopId(["specify", "review-spec"], "epic", "review-epic")).toBe("specify");
    expect(tabStopId([], null, null)).toBeUndefined();
  });

  it.each([
    ["epic", "ArrowDown", "review-epic"],
    ["review-epic", "ArrowUp", "epic"],
    ["epic", "End", "review-spec"],
    ["review-spec", "Home", "epic"],
    ["specify", "ArrowRight", "review-spec"],
  ])("stepAfterKey.%s.%s.movesTo%s", (current, key, expected) => {
    expect(stepAfterKey(IDS, current, key)).toBe(expected);
  });

  it.each([
    ["epic", "ArrowUp"],
    ["review-spec", "ArrowDown"],
    ["epic", "Home"],
    ["review-spec", "End"],
    ["epic", "Enter"],
    ["epic", "Tab"],
    ["not-a-step", "ArrowDown"],
  ])("stepAfterKey.%s.%s.staysPutOrIsNotOurs", (current, key) => {
    expect(stepAfterKey(IDS, current, key)).toBeNull();
  });
});
