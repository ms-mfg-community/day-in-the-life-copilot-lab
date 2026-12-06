import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";
import {
  initialState,
  reduce,
  type DeclareAction,
  type DeclareState,
} from "../../client/src/labs/sims/lab23/declare.js";

/**
 * What Lab 23's declare-then-place exercise shows in each state, rendered to static markup the way phase6-rendered renders every
 * step body: this Node environment has no window and no document, so a render that reached for either would throw. The decisions
 * are the state machine's (lab23-declare.test.ts); these tests prove the cards and the map put them on the page as text, with
 * the right controls and a verdict word beside every result. Keyboard, focus, announcements and layout need a browser:
 * tests/labs/studio-sim-lab23.mjs.
 */

const here = dirname(fileURLToPath(import.meta.url));
const client = resolve(here, "../../client/src");

interface CardProps {
  state: DeclareState;
  dispatch: (action: DeclareAction) => void;
}

let ExtensionCard: ComponentType<CardProps>;
let PlaceCard: ComponentType<CardProps>;
let MapCard: ComponentType<MapProps>;
let DeclareAndPlace: ComponentType;

interface MapProps {
  state: DeclareState;
  selected: string | null;
  onSelect: (id: string) => void;
}

beforeAll(async () => {
  ({ ExtensionCard, PlaceCard } = await vi.importActual<{
    ExtensionCard: ComponentType<CardProps>;
    PlaceCard: ComponentType<CardProps>;
  }>(resolve(client, "labs/sims/lab23/DeclareCards.tsx")));
  ({ MapCard } = await vi.importActual<{ MapCard: ComponentType<MapProps> }>(
    resolve(client, "labs/sims/lab23/DeclareMap.tsx"),
  ));
  ({ DeclareAndPlace } = await vi.importActual<{ DeclareAndPlace: ComponentType }>(
    resolve(client, "labs/sims/lab23/DeclareAndPlace.tsx"),
  ));
  // Loading the kit and the components is the slow part, and slower still when the whole suite runs at once.
}, 60_000);

const shorten: DeclareAction = { type: "shorten" };
const restore: DeclareAction = { type: "restore" };
const tryAdd: DeclareAction = { type: "try-extension" };
const addOverlay: DeclareAction = { type: "add-overlay" };
const resolveOverlay: DeclareAction = { type: "resolve" };

const play = (...actions: readonly DeclareAction[]): DeclareState => actions.reduce(reduce, initialState());

const extensionCard = (state: DeclareState): string =>
  renderToStaticMarkup(createElement(ExtensionCard, { state, dispatch: () => undefined }));
const placeCard = (state: DeclareState): string =>
  renderToStaticMarkup(createElement(PlaceCard, { state, dispatch: () => undefined }));
const mapCard = (state: DeclareState, selected: string | null = null): string =>
  renderToStaticMarkup(createElement(MapCard, { state, selected, onSelect: () => undefined }));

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

/** Each button as `{ label, disabled }`, in order: aria-disabled is how a control says it does not apply yet. */
const buttonsOf = (html: string): { label: string; disabled: boolean }[] =>
  [...html.matchAll(/<button([^>]*)>([\s\S]*?)<\/button>/g)].map((match) => ({
    label: plain(match[2] ?? ""),
    disabled: /aria-disabled="true"/.test(match[1] ?? ""),
  }));

const CARD_BUTTONS = ["Shorten the epic name", "Restore the epic name", "Try specify extension add --dev"];

describe("the declare card", () => {
  it("initial.offersShortenAndTryAndTheRestoreIsDimmedBecauseThereIsNothingToRestore", () => {
    expect(buttonsOf(extensionCard(initialState()))).toEqual([
      { label: CARD_BUTTONS[0], disabled: false },
      { label: CARD_BUTTONS[1], disabled: true },
      { label: CARD_BUTTONS[2], disabled: false },
    ]);
  });

  it("initial.showsTheManifestsLinesTheRuleAndNothingTriedYet", () => {
    const html = extensionCard(initialState());

    expect(plain(html)).toContain("1 · Declare: the extension");
    expect(html).toMatch(/<pre[^>]*data-wfr-dcl="manifest"[^>]*>[\s\S]*- name: speckit\.contoso-review\.epic[\s\S]*- name: speckit\.contoso-review\.qa-review/);
    expect(plain(html)).toContain("The middle segment of every command name must equal extension.id.");
    expect(plain(html)).toContain("Nothing tried yet.");
    expect(html).not.toContain("wfr-dcl-out");
  });

  it("shortened.marksTheEditedLineInWordsAndSwapsWhichButtonIsDimmed", () => {
    const html = extensionCard(play(shorten));

    expect(plain(html)).toContain("- name: speckit.contoso.epic ← edited");
    expect(plain(html).match(/← edited/g)).toHaveLength(1);
    expect(buttonsOf(html).map((button) => button.disabled)).toEqual([true, false, false]);
  });

  it("refused.printsTheNamespaceErrorVerbatimWithARefusedVerdictAndTheLabsNote", () => {
    const html = extensionCard(play(shorten, tryAdd));

    expect(html).toContain("wfr-dcl-refused");
    expect(plain(html)).toContain("✕ Refused");
    expect(plain(html)).toContain("$ specify extension add --dev /tmp/broken-copy");
    expect(plain(html)).toContain(
      "Validation Error: Command 'speckit.contoso.epic' must use extension namespace 'contoso-review'",
    );
    expect(plain(html)).toContain("It fails at install, not when the YAML is parsed");
  });

  it("added.printsTheListWithCommandsTwoAndAnAddedVerdict", () => {
    const html = extensionCard(play(shorten, tryAdd, restore, tryAdd));

    expect(html).toContain("wfr-dcl-pass");
    expect(plain(html)).toContain("✓ Added");
    expect(plain(html)).toContain("$ specify extension list contoso-review · Commands: 2");
    expect(plain(html)).not.toContain("Validation Error");
  });

  it("everyResult.carriesAVerdictWordAndSymbolSoNoStateIsColourAlone", () => {
    for (const state of [play(shorten, tryAdd), play(tryAdd), play(tryAdd, tryAdd)]) {
      expect(plain(extensionCard(state))).toMatch(/[✓✕] (Added|Refused)/);
    }
  });
});

describe("the place card", () => {
  it("initial.dimsBothButtonsAndSaysToDeclareFirst", () => {
    const html = placeCard(initialState());

    expect(buttonsOf(html)).toEqual([
      { label: "Add overlay", disabled: true },
      { label: "Resolve", disabled: true },
    ]);
    expect(plain(html)).toContain("2 · Place: the overlay");
    expect(plain(html)).toContain("Extension contoso-review: not added yet");
    expect(plain(html)).toContain("Declare first: Add overlay opens once the extension is added.");
  });

  it("dimmedButtons.pointAtTheLineThatSaysWhy", () => {
    const html = placeCard(initialState());
    const hint = /<p[^>]*id="([^"]+)"[^>]*>Declare first/.exec(html)?.[1];

    expect(hint).toBeTruthy();
    expect([...html.matchAll(/aria-describedby="([^"]+)"/g)].map((match) => match[1])).toEqual([hint, hint]);
  });

  it("afterTheExtensionIsAdded.opensAddOverlayAlone", () => {
    const html = placeCard(play(tryAdd));

    expect(buttonsOf(html)).toEqual([
      { label: "Add overlay", disabled: false },
      { label: "Resolve", disabled: true },
    ]);
    expect(plain(html)).toContain("Extension contoso-review: ✓ added");
    expect(plain(html)).toContain("Next: Add overlay.");
  });

  it("afterAdd.printsTheCommandAndWhereTheFileLandsAndOpensResolve", () => {
    const html = placeCard(play(tryAdd, addOverlay));

    expect(buttonsOf(html)).toEqual([
      { label: "Add overlay", disabled: true },
      { label: "Resolve", disabled: false },
    ]);
    expect(plain(html)).toContain("✓ Add passed");
    expect(plain(html)).toContain("$ specify workflow overlay add ../labs/fixtures/lab23/overlays/contoso-stages.yml");
    expect(plain(html)).toContain(
      "Lands at .specify/workflows/overlays/speckit/contoso-stages.yml: under speckit, the workflow it extends, not under its own id.",
    );
    expect(plain(html)).toContain("Next: Resolve.");
  });

  it("afterResolve.printsTheTickWithTheTenStepsAndTheFourTheOverlayPlaced", () => {
    const html = placeCard(play(tryAdd, addOverlay, resolveOverlay));

    expect(plain(html)).toContain("✓ Resolve passed");
    expect(plain(html)).toContain("$ specify workflow resolve speckit ✓ Resolved speckit: 10 steps, 4 from project:contoso-stages.");
    expect(buttonsOf(html).every((button) => button.disabled)).toBe(true);
    expect(plain(html)).toContain("Resolved: the map above now lists all ten steps.");
  });
});

describe("the map", () => {
  const nodeIds = (html: string): string[] => [...html.matchAll(/data-map-node="([^"]+)"/g)].map((match) => match[1] ?? "");
  const tags = (html: string): string[] =>
    [...html.matchAll(/<span class="wfr-map-tag">([^<]*)<\/span>/g)].map((match) => (match[1] ?? "").trim());
  const resolved = (): DeclareState => play(tryAdd, addOverlay, resolveOverlay);
  const nodeButtons = (html: string): string[] =>
    [...html.matchAll(/<button([^>]*data-map-node="[^"]+"[^>]*)>/g)].map((match) => match[1] ?? "");

  it("before.isSixBaseStepsInOrderEachLabelledInText", () => {
    const html = mapCard(initialState());

    expect(plain(html)).toContain("Base workflow: 6 steps");
    expect(nodeIds(html)).toEqual(["specify", "review-spec", "plan", "review-plan", "tasks", "implement"]);
    expect(tags(html)).toEqual(["base", "base · gate", "base", "base · gate", "base", "base"]);
  });

  it("after.isTheTenStepsInTheResolvedOrderWithTheFourInsertedOnesLabelledOverlay", () => {
    const html = mapCard(resolved());

    expect(plain(html)).toContain("Overlaid workflow: 10 steps");
    expect(nodeIds(html)).toEqual([
      "epic",
      "review-epic",
      "specify",
      "review-spec",
      "plan",
      "review-plan",
      "tasks",
      "implement",
      "qa-review",
      "review-qa",
    ]);
    expect(tags(html)).toEqual([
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

  it("everyStepIsAButtonWithAPressedStateAndTheListSaysHowToUseTheKeyboard", () => {
    const html = mapCard(resolved());

    expect(nodeButtons(html)).toHaveLength(10);
    expect(nodeButtons(html).every((attributes) => /aria-pressed="false"/.test(attributes))).toBe(true);
    expect(plain(html)).toContain("Up and Down move between steps. Enter or Space shows a step's detail.");
  });

  it("nothingSelected.opensNoDetailAndTheFirstStepIsTheTabStop", () => {
    const html = mapCard(resolved());

    expect(html).not.toContain("wfr-map-detail");
    expect(nodeButtons(html).map((attributes) => /tabindex="(-?\d+)"/.exec(attributes)?.[1])).toEqual([
      "0", "-1", "-1", "-1", "-1", "-1", "-1", "-1", "-1", "-1",
    ]);
  });

  it("selected.reviewEpic.opensItsDetailDirectlyUnderItAndNowhereElse", () => {
    const html = mapCard(resolved(), "review-epic");
    const detail = /<div class="wfr-map-detail" id="([^"]+)"[^>]*>([\s\S]*?)<\/div>/.exec(html);
    const text = plain(detail?.[2] ?? "");

    expect(html.match(/wfr-map-detail/g)).toHaveLength(1);
    expect(text).toContain("Attribution: project:contoso-stages");
    expect(text).toContain("Anchor: insert_before: specify (edit 1)");
    expect(text).toContain("Its anchor is specify, not epic. An anchor must name a base step, and epic is inserted by this same overlay");
    expect(text).toContain("Edit 1: anchor 'epic' does not match any base step id.");
    expect(text).toContain('id: review-epic type: gate message: "Approve the epic before any spec is written." options: [approve, reject] on_reject: retry');
    // It is the list item right after the pressed button, before the next step.
    const afterButton = html.slice(html.indexOf('data-map-node="review-epic"'));
    expect(afterButton.indexOf("wfr-map-detail")).toBeGreaterThan(-1);
    expect(afterButton.indexOf("wfr-map-detail")).toBeLessThan(afterButton.indexOf('data-map-node="specify"'));
  });

  it("selected.theButton.isPressedAndControlsTheDetailAndIsTheTabStop", () => {
    const html = mapCard(resolved(), "review-epic");
    const attributes = nodeButtons(html);
    const pressed = attributes.filter((a) => /aria-pressed="true"/.test(a));
    const detailId = /<div class="wfr-map-detail" id="([^"]+)"/.exec(html)?.[1];

    expect(pressed).toHaveLength(1);
    expect(pressed[0]).toContain('data-map-node="review-epic"');
    expect(pressed[0]).toContain(`aria-controls="${detailId}"`);
    expect(pressed[0]).toContain('tabindex="0"');
    expect(attributes.filter((a) => /tabindex="0"/.test(a))).toHaveLength(1);
    expect(attributes.filter((a) => /aria-controls/.test(a))).toHaveLength(1);
  });

  it("selected.aBaseStep.saysItHasNoAnchorOfItsOwn", () => {
    const text = plain(mapCard(resolved(), "review-spec"));

    expect(text).toContain("Attribution: base");
    expect(text).toContain("Anchor: none: a step of the base workflow");
    expect(text).toContain("- id: review-spec type: gate");
    expect(text).toContain("It lists no on_reject, so the documented default, abort, applies");
  });

  it("selected.theDetail.isAGroupNamedForItsStep", () => {
    expect(mapCard(resolved(), "qa-review")).toContain('role="group" aria-label="qa-review: where it comes from"');
  });

  it("selected.thePolicyTheBenchTaughtIsInTheExcerptsOfTheTwoOverlayGates", () => {
    const excerpt = (id: string): string => {
      const html = mapCard(resolved(), id);
      return /<pre class="wfr-pre">([\s\S]*?)<\/pre>/.exec(html)?.[1] ?? "";
    };

    expect(excerpt("review-epic")).toContain("on_reject: retry");
    expect(excerpt("review-qa")).toContain("on_reject: retry");
    expect(excerpt("epic")).not.toContain("on_reject");
  });

  it("selected.beforeResolve.aBaseStepOpensToo", () => {
    expect(plain(mapCard(initialState(), "specify"))).toContain("Attribution: base");
  });
});

describe("the whole exercise, server-rendered", () => {
  it("initial.rendersTheThreeCardsAndTheSixStepMapWithoutABrowser", () => {
    const html = renderToStaticMarkup(createElement(DeclareAndPlace));

    expect(plain(html)).toContain("1 · Declare: the extension");
    expect(plain(html)).toContain("2 · Place: the overlay");
    expect(plain(html)).toContain("Base workflow: 6 steps");
    expect(html.match(/data-map-node=/g)).toHaveLength(6);
    expect(html).not.toContain("wfr-map-detail");
  });

  it("initial.leadsWithTheSixStepMapAndNamesTheTwoMissingReviewsBeforeDeclareAndPlace", () => {
    const html = renderToStaticMarkup(createElement(DeclareAndPlace));
    const mapAt = html.indexOf('data-wfr-dcl="map"');
    const declareAt = html.indexOf("1 · Declare: the extension");
    const placeAt = html.indexOf("2 · Place: the overlay");

    expect(mapAt).toBeGreaterThan(-1);
    expect(mapAt).toBeLessThan(declareAt);
    expect(declareAt).toBeLessThan(placeAt);
    expect(html).toContain(
      "Missing reviews: no epic gate before <code>specify</code>, and no QA gate after <code>implement</code>.",
    );
    expect(plain(mapCard(play(tryAdd, addOverlay, resolveOverlay)))).not.toContain("Missing reviews:");
  });

  it("initial.usesTheAmberFramesWordsAndNotItsOwnBadge", () => {
    expect(renderToStaticMarkup(createElement(DeclareAndPlace))).not.toContain("simulated");
  });

  it("initial.hasNoKitStepperSoStepOneHoldsOneEnlargeButtonAndOneDialogForTheFigure", () => {
    expect(renderToStaticMarkup(createElement(DeclareAndPlace))).not.toContain("Enlarge");
  });
});
