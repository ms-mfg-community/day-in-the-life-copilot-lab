import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";
import {
  initialState,
  reduce,
  type DrillAction,
  type DrillState,
} from "../../client/src/labs/sims/lab23/drill.js";
import type { DrillEditId } from "../../client/src/labs/sims/lab23/fixture-drill.js";
import { TABS, tabAfterKey } from "../../client/src/labs/sims/lab23/tabs.js";

/**
 * What Lab 23's "Try a broken overlay" tab shows in each state, rendered to static markup the way phase6-rendered renders every
 * step body, and what its tab strip decides about the keyboard. The decisions are the state machine's (lab23-drill.test.ts);
 * these tests prove the view puts them on the page as text, with the right controls dimmed and a verdict word on every row.
 * Focus, announcements, the tab switch and layout need a browser: tests/labs/studio-sim-lab23.mjs.
 */

const here = dirname(fileURLToPath(import.meta.url));
const client = resolve(here, "../../client/src");

let DrillView: ComponentType<{ state: DrillState; dispatch: (action: DrillAction) => void }>;
let Rehearsal: ComponentType;

beforeAll(async () => {
  ({ DrillView } = await vi.importActual<{
    DrillView: ComponentType<{ state: DrillState; dispatch: (action: DrillAction) => void }>;
  }>(resolve(client, "labs/sims/lab23/DrillView.tsx")));
  ({ Rehearsal } = await vi.importActual<{ Rehearsal: ComponentType }>(resolve(client, "labs/sims/lab23/Rehearsal.tsx")));
  // Loading the kit and the components is the slow part, and slower still when the whole suite runs at once.
}, 60_000);

const edit = (id: DrillEditId): DrillAction => ({ type: "edit", edit: id });
const restore: DrillAction = { type: "restore" };
const add: DrillAction = { type: "stage", stage: "add" };
const resolveStage: DrillAction = { type: "stage", stage: "resolve" };
const run: DrillAction = { type: "stage", stage: "run" };

const play = (...actions: readonly DrillAction[]): DrillState => actions.reduce(reduce, initialState());
const view = (state: DrillState): string =>
  renderToStaticMarkup(createElement(DrillView, { state, dispatch: () => undefined }));

function plain(html: string): string {
  return html
    .replace(/<[^>]*>/g, " ")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#x2F;/g, "/")
    .replace(/\s+/g, " ")
    .trim();
}

interface Btn {
  label: string;
  disabled: boolean;
  pressed: boolean | null;
}

const buttonsOf = (html: string): Btn[] =>
  [...html.matchAll(/<button([^>]*)>([\s\S]*?)<\/button>/g)].map((match) => {
    const pressed = /aria-pressed="(true|false)"/.exec(match[1] ?? "")?.[1];
    return {
      label: plain(match[2] ?? ""),
      disabled: /aria-disabled="true"/.test(match[1] ?? ""),
      pressed: pressed === undefined ? null : pressed === "true",
    };
  });

/** The row of one stage as text. */
const rowText = (html: string, stage: "add" | "resolve" | "run"): string => {
  const row = new RegExp(`<li[^>]*data-wfr-drl="stage-${stage}"[^>]*>([\\s\\S]*?)</li>`).exec(html)?.[1];
  return plain(row ?? "");
};

describe("the drill before anything is pressed", () => {
  it("initial.offersTheThreeEditsRestoreAndTheThreeStagesInOrder", () => {
    expect(buttonsOf(view(initialState())).map((button) => button.label)).toEqual([
      "id: contoso.stages",
      "insert_after: epic",
      "on_reject: rework",
      "Restore the original line",
      "Add",
      "Resolve",
      "Run",
    ]);
  });

  it("initial.noEditIsPressedAndOnlyAddCanBePressed", () => {
    const buttons = buttonsOf(view(initialState()));

    expect(buttons.slice(0, 3).map((button) => button.pressed)).toEqual([false, false, false]);
    expect(buttons.map((button) => button.disabled)).toEqual([false, false, false, true, false, true, true]);
  });

  it("initial.saysNoEditYetAndEachRowSaysWhyItHasNoVerdict", () => {
    const html = view(initialState());

    expect(plain(html)).toContain("No edit yet: the overlay is the fixture as the lab ships it.");
    expect(rowText(html, "add")).toBe("Add specify workflow overlay add not run yet");
    expect(rowText(html, "resolve")).toBe("Resolve specify workflow resolve speckit waits for Add");
    expect(rowText(html, "run")).toBe("Run specify workflow run speckit waits for Resolve");
  });

  it("initial.carriesTheLabsClosingLineAboutRunningAllThreeInOrder", () => {
    expect(plain(view(initialState()))).toContain(
      "A ✓ from one stage says nothing about the next: run all three, in that order, before you believe an overlay works.",
    );
  });

  it("dimmedStages.pointAtTheRowThatSaysWhy", () => {
    const html = view(initialState());
    const statusIds = [...html.matchAll(/<span class="wfr-drl-status" id="([^"]+)"/g)].map((match) => match[1]);
    const described = [...html.matchAll(/aria-describedby="([^"]+)"/g)].map((match) => match[1]);

    expect(statusIds).toHaveLength(3);
    expect(described).toEqual([statusIds[1], statusIds[2]]);
  });
});

describe("the changed line is shown as a diff", () => {
  it.each([
    ["dotted-id", "id: contoso.stages", "line 15", "the overlay's id", "- id: contoso-stages\n+ id: contoso.stages"],
    ["anchor-on-epic", "insert_after: epic", "line 42", "edit 1, the review-epic gate", "-   - insert_before: specify\n+   - insert_after: epic"],
    ["rework-policy", "on_reject: rework", "line 74", "edit 3, the review-qa gate", "-       on_reject: retry\n+       on_reject: rework"],
  ] as const)("edit.%s.pressesItsButtonAndShowsLineAndBeforeAndAfter", (id, label, line, about, diff) => {
    const html = view(play(edit(id)));
    const pressed = buttonsOf(html).filter((button) => button.pressed === true);
    // The diff is a code block, so its indentation is kept exactly as the fixture writes the line.
    const shown = /data-wfr-drl="changed-line"[\s\S]*?<pre class="wfr-pre">([\s\S]*?)<\/pre>/.exec(html)?.[1];

    expect(pressed.map((button) => button.label)).toEqual([label]);
    expect(plain(html)).toContain(`contoso-stages.yml · ${line} · ${about}`);
    expect(shown).toBe(diff);
    expect(buttonsOf(html)[3]).toMatchObject({ label: "Restore the original line", disabled: false });
  });

  it("restore.takesTheDiffAwayAndUnpressesTheEdit", () => {
    const html = view(play(edit("rework-policy"), restore));

    expect(plain(html)).toContain("No edit yet");
    expect(buttonsOf(html).filter((button) => button.pressed === true)).toEqual([]);
  });
});

describe("each stage row says its verdict in words", () => {
  it("dottedId.addIsRefusedAndTheOthersAreBlockedOrWaiting", () => {
    const html = view(play(edit("dotted-id"), add));

    expect(rowText(html, "add")).toContain("✕ refused");
    expect(rowText(html, "add")).toContain("Error: overlay id 'contoso.stages' is not valid");
    expect(rowText(html, "add")).toContain("does not quote Spec Kit's message");
    expect(rowText(html, "resolve")).toContain("blocked: Add refused it");
    expect(rowText(html, "run")).toContain("waits for Resolve");
  });

  it("anchorOnEpic.addPassesAndResolveRefusesWithTheEditOneErrorAndRunIsBlocked", () => {
    const html = view(play(edit("anchor-on-epic"), add, resolveStage));

    expect(rowText(html, "add")).toContain("✓ passed");
    expect(rowText(html, "resolve")).toContain("✕ refused");
    expect(rowText(html, "resolve")).toContain("Error: Overlay 'contoso-stages' has invalid edits:");
    expect(rowText(html, "resolve")).toContain("- Edit 1: anchor 'epic' does not match any base step id.");
    expect(rowText(html, "resolve")).toContain("Edit numbers count from 0: Edit 1 is the second edit.");
    expect(rowText(html, "run")).toContain("blocked: Resolve refused it");
  });

  it("reworkPolicy.addAndResolvePassWithTheSameTenStepsAndRunIsRefusedWithNoRunState", () => {
    const html = view(play(edit("rework-policy"), add, resolveStage, run));

    expect(rowText(html, "add")).toContain("✓ passed");
    expect(rowText(html, "resolve")).toContain("✓ passed");
    expect(rowText(html, "resolve")).toContain("✓ Resolved speckit: 10 steps, 4 from project:contoso-stages.");
    expect(rowText(html, "resolve")).toContain(
      "epic → review-epic → specify → review-spec → plan → review-plan → tasks → implement → qa-review → review-qa",
    );
    expect(rowText(html, "run")).toContain("✕ refused");
    expect(rowText(html, "run")).toContain("'on_reject' must be 'abort', 'skip', or 'retry' (found 'rework').");
    expect(rowText(html, "run")).toContain("No run state was written.");
  });

  it("restoredRetry.runIsAcceptedAndStartsNothing", () => {
    const html = view(play(edit("rework-policy"), add, resolveStage, run, restore, add, resolveStage, run));

    expect(rowText(html, "run")).toContain("✓ accepted");
    expect(rowText(html, "run")).toContain("This drill starts none");
  });

  it("anEdit.clearsEveryRowBackToItsStartingWords", () => {
    const html = view(play(add, resolveStage, run, edit("dotted-id")));

    expect(rowText(html, "add")).toContain("not run yet");
    expect(rowText(html, "resolve")).toContain("waits for Add");
    expect(rowText(html, "run")).toContain("waits for Resolve");
    expect(html).not.toContain("wfr-pre\">Added");
  });

  it("everyResult.hasASymbolAndAWordNotOnlyAColour", () => {
    for (const state of [play(edit("dotted-id"), add), play(add, resolveStage, run), play(edit("rework-policy"), add, resolveStage, run)]) {
      expect(plain(view(state))).toMatch(/[✓✕] (passed|accepted|refused)/);
    }
  });
});

describe("the tab strip", () => {
  it("tabs.areTheRunnerFirstAndTheBrokenOverlayDrillSecond", () => {
    expect(TABS.map((tab) => [tab.id, tab.label])).toEqual([
      ["run", "Run the workflow"],
      ["drill", "Try a broken overlay"],
    ]);
  });

  it.each([
    ["run", "ArrowRight", "drill"],
    ["drill", "ArrowLeft", "run"],
    ["drill", "Home", "run"],
    ["run", "End", "drill"],
  ] as const)("tabAfterKey.%s.%s.movesTo%s", (current, key, expected) => {
    expect(tabAfterKey(current, key)).toBe(expected);
  });

  it.each([
    ["run", "ArrowLeft"],
    ["drill", "ArrowRight"],
    ["run", "Home"],
    ["drill", "End"],
    ["run", "ArrowDown"],
    ["run", "Enter"],
    ["drill", "Tab"],
  ] as const)("tabAfterKey.%s.%s.staysPutOrIsNotOurs", (current, key) => {
    expect(tabAfterKey(current, key)).toBeNull();
  });

  it("rehearsal.serverRender.isAnAccessibleTabListWithTheRunnerSelectedAndTheDrillPanelEmpty", () => {
    const html = renderToStaticMarkup(createElement(Rehearsal));
    const tabs = [...html.matchAll(/<button([^>]*role="tab"[^>]*)>([^<]*)<\/button>/g)];

    expect(html).toContain('role="tablist"');
    expect(tabs.map((tab) => tab[2])).toEqual(["Run the workflow", "Try a broken overlay"]);
    expect(tabs.map((tab) => /aria-selected="true"/.test(tab[1] ?? ""))).toEqual([true, false]);
    // Roving tab index: only the selected tab is a stop in the Tab order.
    expect(tabs.map((tab) => /tabindex="(-?\d+)"/.exec(tab[1] ?? "")?.[1])).toEqual(["0", "-1"]);
    // Each tab controls a panel that exists, and the panel names the tab that labels it.
    for (const tab of tabs) {
      const controls = /aria-controls="([^"]+)"/.exec(tab[1] ?? "")?.[1] ?? "";
      const own = /id="([^"]+)"/.exec(tab[1] ?? "")?.[1] ?? "";
      expect(html).toContain(`id="${controls}"`);
      expect(html).toMatch(new RegExp(`role="tabpanel"[^>]*aria-labelledby="${own.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"`));
    }
    expect(html.match(/role="tabpanel"/g)).toHaveLength(2);
    expect(html.match(/ hidden=""/g)).toHaveLength(1);
    expect(html).not.toContain("wfr-drl");
  });
});

describe("the drill never shows the runner's run", () => {
  it("view.hasNoStateJsonOrQaVerdictOfItsOwn", () => {
    const text = plain(view(play(edit("rework-policy"), add, resolveStage, run)));

    expect(text).not.toContain("current_step_index");
    expect(text).not.toContain("qa-review.md");
    expect(text).not.toContain("7996baf9");
  });
});
