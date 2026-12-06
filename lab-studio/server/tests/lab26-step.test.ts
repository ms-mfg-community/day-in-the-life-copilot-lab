import { readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Children, Fragment, createElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { EPIC_001_BOARD } from "../../client/src/labs/sims/lab26/fixture.js";
import { boardOf, boardReducer, initialBoard, type BoardState } from "../../client/src/labs/sims/lab26/board-state.js";
import { viewOf } from "../../client/src/labs/sims/lab26/board-view.js";
import { labelsOf, type Filter } from "../../client/src/labs/sims/lab26/board.js";

/**
 * Lab 26's first step as the learner receives it: a simulation that completes the step, in a kit SimFrame, in front of an optional
 * signed-in bench. These read the real step through the same module graph the studio builds and render its body the way
 * phase6-rendered does, so a step that reached for window or document while rendering fails here. They also read the simulation's
 * own source, because two of its promises are about what the code never does: it never turns a string into markup, and it never
 * reaches for the browser or the network.
 */

const here = dirname(fileURLToPath(import.meta.url));
const client = resolve(here, "../../client/src");
const sims = resolve(client, "labs/sims/lab26");

interface Step {
  key: string;
  title: string;
  kind: string;
  verifyId?: string;
  quiz?: boolean;
  simCompletes?: boolean;
  body: ReactNode;
}

interface Lab {
  id: string;
  steps: Step[];
}

interface Props {
  children?: ReactNode;
  path?: string;
  lines?: string[];
  completesStep?: string;
  title?: unknown;
  [key: string]: unknown;
}

let lab: Lab;

beforeAll(async () => {
  const curriculum = await vi.importActual<{ labs: Lab[]; labIndexById: (id: string) => number }>(
    resolve(client, "labs/index.ts"),
  );
  lab = curriculum.labs[curriculum.labIndexById("lab26")] as Lab;
});

const step = (key: string): Step => {
  const found = lab.steps.find((candidate) => candidate.key === key);
  if (!found) throw new Error(`Lab 26 has no step ${key}`);
  return found;
};

const html = (node: ReactNode): string => renderToStaticMarkup(createElement(Fragment, null, node));

function elements(node: ReactNode): ReactElement<Props>[] {
  return Children.toArray(node).flatMap((child) => {
    if (!isValidElement<Props>(child)) return [];
    return [child, ...elements(child.props.children)];
  });
}

const CANVAS = "lab26/canvas";
const frameOf = (markup: string): string => /<section class="sim-frame"[\s\S]*?<\/section>/.exec(markup)?.[0] ?? "";

describe("lab26/canvas is a simulation that completes the step", () => {
  it("step.flags.areASimulationWithAnOptionalBenchVerifier", () => {
    const first = step(CANVAS);

    expect(first).toMatchObject({ kind: "sim", verifyId: CANVAS, simCompletes: true });
    expect(first.quiz).toBeFalsy();
    expect(first.title).toBe("Filter the board and inspect escaped text");
  });

  it("step.stillHasBothOfItsOriginalKeys", () => {
    expect(lab.steps.map((candidate) => candidate.key)).toEqual(["lab26/canvas", "lab26/trust"]);
  });

  it("body.startsWithThePrivilegeNoteSoThePinnedBoundaryContractHolds", () => {
    expect(html(step(CANVAS).body).startsWith('<div class="note"><strong>Privilege and admin boundary.</strong>')).toBe(true);
  });

  it("body.hasExactlyOneSimFrameBoundToTheStepsOwnKey", () => {
    const frames = elements(step(CANVAS).body).filter((element) => element.props.completesStep !== undefined);

    expect(frames).toHaveLength(1);
    expect(frames[0]?.props.completesStep).toBe(CANVAS);
    expect(frames[0]?.props.title).toBe("The sdlc-board canvas");
  });

  it("body.theSimulation.isAmberBadgedAndSaysItIsSimulatedWithNoSecondFrame", () => {
    const markup = html(step(CANVAS).body);

    expect(markup.match(/<section class="sim-frame"/g)).toHaveLength(1);
    expect(markup).toContain('<span class="badge sim">simulated</span>');
    expect(markup).toContain("Simulated in your browser");
  });

  it("body.theNote.thenTheSimulation.thenTheReference", () => {
    const markup = html(step(CANVAS).body);
    const at = (needle: string): number => markup.indexOf(needle);

    expect(at('<section class="sim-frame"')).toBeGreaterThan(at("Privilege and admin boundary."));
    expect(at("Reference: canvases, modes and policy")).toBeGreaterThan(at('<section class="sim-frame"'));
  });

  it("body.theSimulationOpensWithItsInvitationBeforeAnyControl", () => {
    const frame = frameOf(html(step(CANVAS).body));

    expect(frame).toContain("Filter the board, then feed it a hostile title.");
    expect(frame.indexOf("feed it a hostile title")).toBeLessThan(frame.indexOf('aria-pressed="'));
  });

  it("body.theReferenceDrawer.keepsTheThreeCanvasesTheirModesAndThePolicyAndIsClosed", () => {
    const markup = html(step(CANVAS).body);
    const reference =
      /<details class="kit-drawer"><summary>Reference: canvases, modes and policy<\/summary>([\s\S]*?)<\/details>/.exec(
        markup,
      )?.[1] ?? "";

    for (const canvas of ["sdlc-board", "code-map", "release-composer"]) expect(reference, canvas).toContain(`<code>${canvas}</code>`);
    expect(reference).toContain("<strong>Modes.</strong>");
    expect(reference).toContain("<strong>Policy.</strong>");
    expect(reference).toContain("project-scoped");
    expect(reference).not.toContain("Run it ▸");
  });
});

describe("the board component is imported the way a case-insensitive checkout can resolve", () => {
  // Board.tsx and board.ts differ only in case, so an extensionless or `.js` import of the component resolves to board.ts on Windows
  // and macOS, and TypeScript refuses the program. `.jsx` maps to the `.tsx` file only. This pins that, so a tidy-up does not undo it.
  it("lab26.tsx.importsBoardWithAJsxExtensionAndNeverByAnExtensionlessOrJsName", () => {
    const source = readFileSync(resolve(client, "labs/lab26.tsx"), "utf8");

    expect(source).toMatch(/from "\.\/sims\/lab26\/Board\.jsx"/);
    expect(source).not.toMatch(/from "\.\/sims\/lab26\/Board(\.js)?"/);
  });

  it("sims.lab26.holdBothBoardTsxAndBoardTsSoTheCaseCollisionTheImportAvoidsIsReal", () => {
    expect(readdirSync(sims)).toEqual(expect.arrayContaining(["Board.tsx", "board.ts"]));
  });

  it("sims.lab26.noFileImportsTheComponentByAnyNameButItsJsxOne", () => {
    for (const { file, source } of simSources()) expect(source, file).not.toMatch(/from\s+["']\.\/Board(\.js|\.tsx)?["']/);
  });
});

describe("every state the board can be in renders its fixture text as text", () => {
  /** The tags the board's own markup is made of. A title, a label or a pull request's title can never add to this list. */
  const OWN_TAGS = new Set(["header", "p", "dl", "div", "dt", "dd", "span", "button", "ul", "li", "section", "h3", "pre", "details", "summary"]);

  /** Every state a learner can reach: each board, each filter on it, and no inspector or the inspector on each row it shows. */
  function reachableStates(): BoardState[] {
    const states: BoardState[] = [];
    for (const fixtureId of ["epic-001", "adversarial"] as const) {
      const board = boardReducer(initialBoard, { type: "fixture", fixture: fixtureId });
      const filters: Filter[] = [
        { kind: "all" },
        { kind: "state", state: "open" },
        { kind: "state", state: "closed" },
        ...labelsOf(boardOf(fixtureId)).map((label): Filter => ({ kind: "label", label })),
      ];
      for (const filter of filters) {
        const filtered = boardReducer(board, { type: "filter", filter });
        states.push(filtered);
        for (const row of viewOf(filtered).rows) states.push(boardReducer(filtered, { type: "inspect", issue: row.number }));
      }
    }
    return states;
  }

  it("states.everyBoardEveryFilterAndEveryInspectedRow.addNoTagAndNoEventHandlerAndRaiseNoReactWarning", async () => {
    const parts = await vi.importActual<Record<string, (props: never) => ReactElement>>(resolve(sims, "BoardParts.tsx"));
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const act = (): void => undefined;
    const states = reachableStates();

    try {
      for (const state of states) {
        const view = viewOf(state);
        const markup = renderToStaticMarkup(
          createElement(
            Fragment,
            null,
            createElement(parts.Source as never, { view }),
            createElement(parts.Controls as never, { view, act }),
            createElement(parts.RowList as never, { view, act }),
            createElement(parts.Todo as never, { items: view.todo }),
            createElement(parts.FixtureDetails as never, { board: view.board }),
          ),
        );
        const tags = [...markup.matchAll(/<([a-z][a-z0-9]*)\b([^>]*)>/gi)];

        expect(tags.map((tag) => tag[1]).filter((name) => !OWN_TAGS.has(name ?? "")), JSON.stringify(state)).toEqual([]);
        expect(tags.filter((tag) => /\son[a-z]+=/i.test(tag[2] ?? "")).map((tag) => tag[0]), JSON.stringify(state)).toEqual([]);
        expect(markup, JSON.stringify(state)).not.toMatch(/<script|<img|<iframe|<b>|javascript:/i);
      }
      expect(errors).not.toHaveBeenCalled();
    } finally {
      errors.mockRestore();
    }
    // The count is real: two boards, their filters, and an inspector on every row each filter shows (54 today).
    expect(states.length).toBeGreaterThanOrEqual(50);
  });

  it("states.theHostileBoardWithItsInspectorOpen.carriesTheHostileTextAsEscapedTextNotAsATag", async () => {
    const parts = await vi.importActual<Record<string, (props: never) => ReactElement>>(resolve(sims, "BoardParts.tsx"));
    const state = boardReducer(boardReducer(initialBoard, { type: "fixture", fixture: "adversarial" }), { type: "inspect", issue: 999 });
    const markup = renderToStaticMarkup(createElement(parts.RowList as never, { view: viewOf(state), act: () => undefined }));

    expect(markup).toContain("&lt;script&gt;alert(&#x27;xss&#x27;)&lt;/script&gt;");
    expect(markup).toContain("&lt;img src=x onerror=alert(1)&gt;");
    expect(markup).toContain("&amp;lt;img src=x onerror=alert(1)&amp;gt;");
  });
});

describe("a board with no rows says so instead of drawing an empty list", () => {
  it("rowList.noRows.rendersTheMessageAndNoList_andRowsRenderTheirTitlesAsEscapedText", async () => {
    const parts = await vi.importActual<{ RowList: (props: { view: unknown; act: () => void }) => ReactElement }>(
      resolve(sims, "BoardParts.tsx"),
    );
    const view = (rows: unknown[]): unknown => ({ rows, inspector: null });
    const row = {
      number: 999,
      title: `<img src=x onerror=alert(1)>`,
      status: "ready",
      tone: "ready",
      inspected: false,
      action: { type: "inspect", issue: 999 },
    };

    const empty = renderToStaticMarkup(createElement(parts.RowList, { view: view([]), act: () => undefined }));
    const one = renderToStaticMarkup(createElement(parts.RowList, { view: view([row]), act: () => undefined }));

    expect(empty).toBe('<p class="brd-empty" data-brd="empty">No issue matches this filter.</p>');
    expect(one).toContain('<p class="brd-title" data-brd="title">&lt;img src=x onerror=alert(1)&gt;</p>');
    expect(one).not.toContain("<img");
  });
});

describe("the lab's animated figure follows the privilege note", () => {
  it("body.isTheNoteThenTheFigureThenTheSimulation", () => {
    const markup = html(step(CANVAS).body);
    const at = (needle: string): number => markup.indexOf(needle);

    expect(markup.match(/<figure class="kit-figure">/g)).toHaveLength(1);
    expect(at('<figure class="kit-figure">')).toBeGreaterThan(at("Privilege and admin boundary."));
    expect(at('<section class="sim-frame"')).toBeGreaterThan(at('<figure class="kit-figure">'));
  });

  it("figure.theLab26Capture.isOnTheStepWithTheRealSvgAltEnlargeAndATextDescription", () => {
    const figure = /<figure class="kit-figure">[\s\S]*?<\/figure>/.exec(html(step(CANVAS).body))?.[0] ?? "";

    expect(figure).toMatch(/<img [^>]*src="[^"]*lab26-copilot-app-canvases[^"]*\.svg"/);
    expect(figure).toContain(
      'alt="Lab 26 live execution capture: Copilot App canvases (sdlc-board, code-map, release-composer), capability-token boundary, and audit dispatch"',
    );
    expect(figure).toContain("Enlarge ⤢");
    expect(figure).toContain("<summary>Text description</summary>");
    expect(figure).toContain("per-instance window.CAPABILITY_TOKEN required for mutating actions");
  });

  it("figure.theCaption.namesDisplayActionRequestHostAndUpdatedDisplayAndTheCapabilityTokenBoundary", () => {
    const caption = /<span class="kit-figure-cap">([\s\S]*?)<\/span>/.exec(html(step(CANVAS).body))?.[1] ?? "";
    const flat = caption.replace(/\s+/g, " ");

    expect(flat.toLowerCase()).toContain("display → action request → host → updated display");
    expect(flat).toContain("capability token");
    expect(flat).toContain("boundary");
  });
});

describe("the optional bench is one drawer holding the card and the shell command", () => {
  const drawer = (): string => /<details class="kit-drawer bench-drawer">([\s\S]*?)<\/details>/.exec(html(step(CANVAS).body))?.[1] ?? "";

  it("benchDrawer.isTheOnlyOneInTheStep_andIsClosedByDefault", () => {
    const markup = html(step(CANVAS).body);

    expect(markup.match(/class="kit-drawer bench-drawer"/g)).toHaveLength(1);
    expect(markup).toContain('<details class="kit-drawer bench-drawer"><summary>Optional · practice on the signed-in bench (Insert, Run it, Verify)</summary>');
  });

  it("benchDrawer.holdsTheUnchangedFileCardThenTheCmdAndNothingElseDoes", () => {
    const all = elements(step(CANVAS).body);
    const cards = all.filter((element) => typeof element.props.path === "string");
    const cmds = all.filter((element) => Array.isArray(element.props.lines));
    const inside = drawer();

    expect(cards.map((card) => card.props.path)).toEqual([".github/extensions/sdlc-filter/filter.mjs"]);
    expect(cmds).toHaveLength(1);
    expect(inside.indexOf("Insert for me ▸")).toBeGreaterThan(-1);
    expect(inside.indexOf("Run it ▸")).toBeGreaterThan(inside.indexOf("Insert for me ▸"));
    expect(html(step(CANVAS).body).indexOf("Insert for me ▸")).toBeGreaterThan(html(step(CANVAS).body).indexOf('class="kit-drawer bench-drawer"'));
    expect(frameOf(html(step(CANVAS).body))).not.toContain("Run it ▸");
  });

  it("cmd.listsTheWorkbenchFromTheShell_withTheOriginalLabelAndNoRestart", () => {
    const [cmd] = elements(step(CANVAS).body).filter((element) => Array.isArray(element.props.lines));

    expect(cmd?.props.lines).toEqual(["copilot extensions"]);
    expect(cmd?.props.label).toBe("Inspect the workbench extension and canvas registration");
    expect(cmd?.props.restart).toBeUndefined();
    expect(drawer()).not.toContain("restarts the session");
  });

  it.each([["lab26/canvas"], ["lab26/trust"]])("cmds.%s.noneStartsALiveCopilotSessionOrTypesASlashCommand", (key) => {
    for (const cmd of elements(step(key).body).filter((element) => Array.isArray(element.props.lines))) {
      for (const line of cmd.props.lines ?? []) {
        expect(line.trim(), line).not.toBe("copilot");
        expect(line.trim().startsWith("/"), line).toBe(false);
      }
      expect(cmd.props.restart, "no restart").toBeFalsy();
    }
  });

  it("body.isTheNoteThenTheFigureThenTheSimulationThenTheReferenceThenTheBench", () => {
    const markup = html(step(CANVAS).body);
    const at = (needle: string): number => markup.indexOf(needle);

    expect(at('<figure class="kit-figure">')).toBeGreaterThan(at("Privilege and admin boundary."));
    expect(at('<section class="sim-frame"')).toBeGreaterThan(at('<figure class="kit-figure">'));
    expect(at("Reference: canvases, modes and policy")).toBeGreaterThan(at('<section class="sim-frame"'));
    expect(at('class="kit-drawer bench-drawer"')).toBeGreaterThan(at("Reference: canvases, modes and policy"));
  });

  it("drawer.saysWhatTheListingIsAndIsNot", () => {
    const inside = drawer().replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");

    expect(inside).toContain("copilot extensions prints a simulated listing");
    expect(inside).toContain("no Copilot session starts");
    expect(inside).toContain("does not prove an extension loaded in a real session");
  });
});

describe("the board at the start, as the step renders it", () => {
  /**
   * What a reader sees: the text of the markup with every drawer closed down to its summary, less the privilege note, counted as
   * words (a token with a letter or a digit in it), so an arrow or a tick mark is not one. Tags are replaced by spaces, so two
   * elements that sit side by side are two words, as they are on screen.
   */
  const visibleWords = (markup: string): number => {
    const text = markup
      .replace(/<details[^>]*>\s*<summary>([\s\S]*?)<\/summary>[\s\S]*?<\/details>/g, " $1 ")
      .replace(/^<div class="note">[\s\S]*?<\/div>/, " ")
      .replace(/<[^>]*>/g, " ");
    return text.split(/\s+/).filter((token) => /[\p{L}\p{N}]/u.test(token)).length;
  };

  it("body.visibleWordsOutsideDrawersAndThePrivilegeNote.stayWithinTheBudgetTheTenRowsAllow", () => {
    // The target is about 250 words a step. The Manual adds the eyebrow, the heading and two completion cards (about 40 words)
    // around this body, and the ten issues are about 135 words of fixture data before the step has said anything, so the body is
    // held to what it measures with a little room: the browser test holds the whole step and what it says outside the rows.
    expect(visibleWords(html(step(CANVAS).body))).toBeLessThanOrEqual(290);
  });

  const frame = (): string => frameOf(html(step(CANVAS).body));
  const buttons = (markup: string): [string, string][] =>
    [...markup.matchAll(/<button type="button" class="brd-choice" aria-pressed="(true|false)">([^<]*)<\/button>/g)].map(
      (match) => [match[2] ?? "", match[1] ?? ""],
    );

  it("mode.saysSimulatedFixtureAndTheFixturesOwnThreeFacts", () => {
    const markup = frame();

    expect(markup).toContain('data-brd="mode">Simulated · Fixture</p>');
    expect(markup).toContain(`<dd data-brd="sourceRepo">${EPIC_001_BOARD.sourceRepo}</dd>`);
    expect(markup).toContain(`<dd data-brd="capturedAt">${EPIC_001_BOARD.capturedAt}</dd>`);
    expect(markup).toContain(`<dd data-brd="schemaVersion">${EPIC_001_BOARD.schemaVersion}</dd>`);
  });

  it("filters.areToggleButtonsAndAllAndAnyLabelAndTheEpicBoardAreTheOnesPressed", () => {
    expect(buttons(frame())).toEqual([
      ["EPIC-001 board", "true"],
      ["Adversarial board", "false"],
      ["All", "true"],
      ["Open", "false"],
      ["Closed", "false"],
      ["Any label", "true"],
      ["agentic-workflows", "false"],
      ["documentation", "false"],
      ["enterprise-harness", "false"],
    ]);
  });

  it("rows.areTenInFixtureOrderEachWithItsOwnInspectToggleAndNoneInspected", () => {
    const markup = frame();
    const numbers = [...markup.matchAll(/data-brd-row="(\d+)"/g)].map((match) => Number(match[1]));
    const inspect = [...markup.matchAll(/<button type="button" class="brd-inspect" aria-pressed="(true|false)" aria-label="Inspect #(\d+)">Inspect<\/button>/g)];

    expect(numbers).toEqual(EPIC_001_BOARD.issues.map((issue) => issue.number));
    expect(inspect.map((match) => Number(match[2]))).toEqual(numbers);
    expect(inspect.every((match) => match[1] === "false")).toBe(true);
    expect(markup).not.toContain('data-brd="inspector"');
  });

  it("rows.carryTheRealStatusesAndEveryTitleIsEscapedTextNotMarkup", () => {
    const markup = frame();
    const row = (issue: number): string => new RegExp(`<li[^>]*data-brd-row="${issue}"[\\s\\S]*?</li>`).exec(markup)?.[0] ?? "";

    expect(row(53)).toContain('data-brd="status">ready</span>');
    expect(row(59)).toContain('data-brd="status">blocked by 53</span>');
    expect(row(52)).toContain('data-brd="status">closed</span>');
    expect(row(53)).toContain('<p class="brd-title" data-brd="title">Lab 24 - notification funnel and executable tasks (EPIC-001 U4)</p>');
  });

  it("summary.saysAllTenOfTen", () => {
    expect(frame()).toContain('data-brd="summary">All: 10 of 10 issues</p>');
  });

  it("checklist.startsWithThreeThingsToDoAndNoneDone", () => {
    const todo = /<div class="brd-todo"[\s\S]*?<\/div>/.exec(frame())?.[0] ?? "";

    expect(todo).toContain("To finish this step");
    expect(todo.match(/data-done="false"/g)).toHaveLength(3);
    expect(todo).not.toContain('data-done="true"');
    expect(todo).toContain("Apply Open");
    expect(todo).toContain("Apply Closed");
    expect(todo).toContain("Inspect #999 on the adversarial board");
  });

  it("bundledLine.saysTheHelpersAreTheBundledExampleNotTheLearnersWorkspaceCode_andThatOpenAndClosedAreTheFilterTheShippedBoardLacks", () => {
    const line = /<p class="brd-bundled"[^>]*>([^<]*)<\/p>/.exec(frame())?.[1] ?? "";

    expect(line).toContain("computeReadiness, filterByLabel and escapeHtml");
    expect(line).toContain("bundled example");
    expect(line).toContain("not your workspace code");
    expect(line.replace(/\s+/g, " ")).toContain("Open and Closed are filterByState, which the shipped board lacks until you add it.");
  });

  it("fixtureDetails.isAClosedDrawerHoldingTheEpicTheNoteAndTheSyntheticRuns", () => {
    const drawer = /<details class="kit-drawer"><summary>Fixture: epic, note, synthetic runs[\s\S]*?<\/details>/.exec(frame())?.[0] ?? "";

    expect(drawer).toContain("synthetic");
    expect(drawer).toContain("Epic #47");
    expect(drawer).toContain("weekly-content-audit");
    expect(drawer).toContain("Fixture note:");
  });

  it("markup.usesNoClassOrControlLabelTheCardTestsLookFor", () => {
    const markup = frame();
    const classes = [...markup.matchAll(/class="([^"]*)"/g)].flatMap((match) => (match[1] ?? "").split(/\s+/));

    expect(markup.length).toBeGreaterThan(0);
    for (const reserved of ["snippet", "note", "verify-card", "quiz"]) expect(classes, reserved).not.toContain(reserved);
    expect(classes.filter((token) => token === "idg" || token.startsWith("idg-"))).toEqual([]);
    for (const label of ["Run it ▸", "Insert for me ▸", "Written ✓", "Verify ▸", "Verify again", "Check answer ▸", "Mark complete ▸", "Send to Copilot ▸"]) {
      expect(markup, label).not.toContain(label);
    }
  });

  it("markup.holdsNoScriptElementNoImageAndNoInlineEventHandler", () => {
    const markup = frame();

    expect(markup).not.toMatch(/<script\b/i);
    expect(markup).not.toMatch(/<img\b/i);
    expect(markup).not.toMatch(/\son[a-z]+=/i);
  });
});

// ── what the simulation's own source never does ──────────────────────────────────────────────────────────────────────────────

/** Where a source file turns a string into markup, which is the thing escapeHtml exists to make safe and this board never needs. */
const MARKUP_SINKS = new Set([
  "dangerouslySetInnerHTML",
  "innerHTML",
  "outerHTML",
  "insertAdjacentHTML",
  "createContextualFragment",
  "srcdoc",
  "srcDoc",
]);

/** The browser and network globals a simulation must not touch: a step body is server-rendered, and the board promises no requests. */
const BROWSER_GLOBALS = new Set([
  "window",
  "document",
  "localStorage",
  "sessionStorage",
  "matchMedia",
  "navigator",
  "fetch",
  "XMLHttpRequest",
  "WebSocket",
  "EventSource",
  "eval",
]);

const parse = (source: string): ts.SourceFile =>
  ts.createSourceFile("sample.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);

function walk(source: string, onNode: (node: ts.Node) => void): void {
  const visit = (node: ts.Node): void => {
    onNode(node);
    ts.forEachChild(node, visit);
  };
  visit(parse(source));
}

/**
 * Every use in code, never in a comment or a string, of a markup sink: a JSX attribute, a property read or written, a string-keyed
 * element access or an object key with one of those names.
 */
function markupSinksIn(source: string): string[] {
  const found: string[] = [];
  walk(source, (node) => {
    if (ts.isJsxAttribute(node)) found.push(node.name.getText());
    else if (ts.isPropertyAccessExpression(node)) found.push(node.name.text);
    else if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression)) {
      found.push(node.argumentExpression.text);
    } else if (ts.isPropertyAssignment(node) || ts.isShorthandPropertyAssignment(node)) found.push(node.name.getText());
  });
  return found.filter((name) => MARKUP_SINKS.has(name));
}

/**
 * Every use in code of a browser or network global as a free identifier. The `b` of `a.b`, a JSX attribute's name and an object
 * key are names that happen to match, not uses of the global, so they do not count.
 */
function browserGlobalsIn(source: string): string[] {
  const found: string[] = [];
  walk(source, (node) => {
    if (!ts.isIdentifier(node) || !BROWSER_GLOBALS.has(node.text)) return;
    const parent = node.parent;
    const isName =
      ((ts.isPropertyAccessExpression(parent) || ts.isJsxAttribute(parent)) && parent.name === node) ||
      ((ts.isPropertyAssignment(parent) || ts.isShorthandPropertyAssignment(parent)) && parent.name === node);
    if (!isName) found.push(node.text);
  });
  return found;
}

function simSources(): { file: string; source: string }[] {
  return readdirSync(sims)
    .filter((file) => /\.tsx?$/.test(file))
    .map((file) => ({ file, source: readFileSync(resolve(sims, file), "utf8") }));
}

describe("the simulation's source never turns a string into markup and never reaches for the browser", () => {
  it("scanner.markupSinks.findsEachFormInCodeAndIgnoresCommentsAndStrings", () => {
    const bad = [
      "const a = <div dangerouslySetInnerHTML={{ __html: t }} />;",
      "el.innerHTML = t;",
      "el.outerHTML = t;",
      "el.insertAdjacentHTML('beforeend', t);",
      "range.createContextualFragment(t);",
      "const b = <iframe srcDoc={t} />;",
      "const c = <iframe srcdoc={t} />;",
      "const d = { dangerouslySetInnerHTML: t };",
      "el['innerHTML'] = t;",
    ];
    const clean = [
      "// innerHTML is what escapeHtml guards, and dangerouslySetInnerHTML is never used",
      "/* srcdoc */ const t = 1;",
      'const s = "<img src=x onerror=alert(1)> innerHTML dangerouslySetInnerHTML";',
      "const u = <p>{title}</p>;",
    ];

    for (const source of bad) expect(markupSinksIn(source), source).not.toEqual([]);
    for (const source of clean) expect(markupSinksIn(source), source).toEqual([]);
  });

  it("scanner.browserGlobals.findsEachAndIgnoresPropertiesOfTheSameName", () => {
    const bad = [
      "const w = window.innerWidth;",
      "document.title = 'x';",
      "localStorage.setItem('a', 'b');",
      "matchMedia('(prefers-reduced-motion)');",
      "fetch('/api');",
      "new WebSocket('ws://x');",
      "eval('1');",
    ];
    const clean = ["const x = props.window;", "const y = { fetch: 1 };", "// window document fetch", "const z = 'localStorage';"];

    for (const source of bad) expect(browserGlobalsIn(source), source).not.toEqual([]);
    for (const source of clean) expect(browserGlobalsIn(source), source).toEqual([]);
  });

  it("sims.lab26.hasSourcesToScan_includingTheComponentAndItsParts", () => {
    const files = simSources().map((entry) => entry.file);

    expect(files).toEqual(expect.arrayContaining(["Board.tsx", "BoardParts.tsx", "board.ts", "board-state.ts", "board-view.ts", "fixture.ts"]));
  });

  it("sims.lab26.useNoMarkupSinkInAnyFile", () => {
    for (const { file, source } of simSources()) expect(markupSinksIn(source), file).toEqual([]);
  });

  it("sims.lab26.touchNoBrowserOrNetworkGlobalInAnyFile", () => {
    for (const { file, source } of simSources()) expect(browserGlobalsIn(source), file).toEqual([]);
  });

  it("sims.lab26.holdNoStepKeyLiteralForTheLabContentParserToMisread", () => {
    // lab-content.test.ts reads step keys from the text `key: "labNN/..."` in labNN.tsx; data kept in sims/ must never look like one.
    for (const { file, source } of simSources()) expect(source, file).not.toMatch(/\bkey:\s*"lab\d{2}\//);
  });

  it("sims.lab26.importNothingFromOutsideLabStudio", () => {
    for (const { file, source } of simSources()) {
      for (const match of source.matchAll(/\bfrom\s+["'](\.{1,2}\/[^"']*)["']/g)) {
        const target = resolve(sims, match[1] ?? "");
        expect(target.startsWith(resolve(client, "..")), `${file} imports ${match[1]}`).toBe(true);
      }
    }
  });
});

describe("the kit's completion chip may wrap inside Lab 26's frame", () => {
  // ghcp-was-here: kit bug. SimFrame's .sim-chip is white-space: nowrap, so "✓ Step complete" is wider than the frame's head in the
  // 190 px manual column of a 390 px phone and the frame scrolls sideways once the step is complete. A stylesheet cannot be laid
  // out here, so this checks the pair the workaround is made of (the wrapper and the rule scoped to it); the browser test in
  // tests/labs/studio-sim-lab26.mjs measures that the frame fits.
  const rulesTouchingTheChip = (): { selector: string; declarations: string }[] => {
    const css = readFileSync(resolve(sims, "board.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    return [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .map((match) => ({ selector: (match[1] ?? "").trim(), declarations: match[2] ?? "" }))
      .filter((rule) => rule.selector.includes("sim-chip"));
  };

  it("body.theSimFrame.sitsDirectlyInsideTheWrapperTheChipRuleIsScopedTo", () => {
    expect(html(step(CANVAS).body)).toContain('<div class="brd-frame"><section class="sim-frame"');
  });

  it("css.theChipRule.letsTheChipWrapAndBreakAnywhere", () => {
    const [rule] = rulesTouchingTheChip();

    expect(rule?.declarations).toMatch(/white-space:\s*normal/);
    expect(rule?.declarations).toMatch(/overflow-wrap:\s*anywhere/);
  });

  it("css.theChipRule.reachesOnlyTheChipInsideLab26sOwnWrapperAndNeverAnotherLabsFrame", () => {
    expect(rulesTouchingTheChip().map((rule) => rule.selector)).toEqual([".manual .brd-frame .sim-chip"]);
  });
});

describe("lab26/trust hands the learner on only once the quiz is answered", () => {
  const TRUST = "lab26/trust";
  const quiz = (): Props | undefined => elements(step(TRUST).body).find((element) => element.props.stepKey === TRUST)?.props;
  const options = (): string[] => (quiz()?.options as string[] | undefined) ?? [];

  it("step.stillAReadingStepCompletedByItsQuiz", () => {
    expect(step(TRUST)).toMatchObject({ kind: "read", quiz: true });
    expect(step(TRUST).verifyId).toBeUndefined();
    expect(step(TRUST).simCompletes).toBeFalsy();
  });

  it("body.beforeAnyAnswer.holdsNoCompletionNoteAndNoHandOffToLab27", () => {
    const markup = html(step(TRUST).body);

    expect(markup).not.toContain("Lab 26 Complete");
    expect(markup).not.toContain("Lab 26 complete");
    expect(markup).not.toContain("Lab 27");
    expect(markup).not.toContain("Continue to");
    expect(markup).not.toContain('<div class="note">');
  });

  it("explain.theSuccessFeedback.carriesTheHandOffToLab27AndKeepsTheReasonWhy", () => {
    const explain = String(quiz()?.explain ?? "");

    expect(explain).toContain("Separating save_draft from publish keeps local iteration safe");
    expect(explain).toContain("Lab 26 complete!");
    expect(explain).toContain("Continue to Lab 27 — Evaluating Agents, Skills, and Models with Vally and AgentEvals");
    expect(explain).toContain("Track 5 (Labs 21–27) enterprise agentic SDLC harness");
    expect(explain).toContain("deterministic Vally program graders, hook guard evaluations, AgentEvals specs, and OpenTelemetry evaluation events");
  });

  it("quiz.theRightAnswerIsNotTheSecondOption_andItIsTheOneAboutAReversibleSaveAndAnExternalPublish", () => {
    expect(quiz()?.correct).toBe(0);
    expect(options()[0]).toMatch(/^Saving a draft is a reversible local write/);
    expect(options()[0]).toContain("per-instance capability token");
    expect(options()).toHaveLength(3);
  });

  it("quiz.theCorrectOption.isNoMoreThanOneAndAFifteenthTimesTheLongestWrongOne", () => {
    const correct = Number(quiz()?.correct);
    const right = options()[correct]?.length ?? 0;
    const longestWrong = Math.max(...options().filter((_option, at) => at !== correct).map((option) => option.length));

    expect(right).toBeGreaterThan(0);
    expect(right * 100).toBeLessThanOrEqual(longestWrong * 115);
  });

  it("quiz.everyWrongOption.isAClaimTheLabContradicts", () => {
    const wrong = options().filter((_option, at) => at !== Number(quiz()?.correct));

    expect(wrong.map((option) => option.split(" ")[0])).toEqual(["Because", "Capability"]);
    expect(wrong[0]).toContain("Copilot SDK only allows one filesystem call per action");
    expect(wrong[1]).toContain("encrypt the release notes in transit");
  });

  it("lab26.tsx.isEnrolledInTheQuizLintWithTheMarkerOnALineOfItsOwn", () => {
    const source = readFileSync(resolve(client, "labs/lab26.tsx"), "utf8");

    expect(source.split(/\r?\n/)).toContain("// quiz-authoring: balanced");
  });

  it("body.keepsTheFiveInvariantsAboveTheQuiz", () => {
    const markup = html(step(TRUST).body);

    expect(markup.indexOf("five canvas security invariants")).toBeGreaterThan(-1);
    expect(markup.indexOf("five canvas security invariants")).toBeLessThan(markup.indexOf('<div class="quiz">'));
  });
});
