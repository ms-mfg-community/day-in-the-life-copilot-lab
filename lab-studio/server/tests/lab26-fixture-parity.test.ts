import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it, vi } from "vitest";
import {
  ESCAPES,
  computeReadiness,
  escapeHtml,
  filterByLabel,
  filterByState,
  labelsOf,
  rowsOf,
  type BoardFixture,
  type BoardIssue,
  type Filter,
} from "../../client/src/labs/sims/lab26/board.js";
import { ADVERSARIAL_BOARD, EPIC_001_BOARD } from "../../client/src/labs/sims/lab26/fixture.js";

/**
 * Upstream-only drift test for the Lab 26 board simulation. It reads the real workbench (the two fixture files and the pure helpers in
 * lib/board.mjs and lib/render.mjs) and fails when the bundled copies (sims/lab26/fixture.ts) or the browser port (board.ts)
 * disagree with them. The real helpers are the oracle: they are imported and called, never re-implemented here. The learner's own
 * exercise, the card's filterByState in lab26.tsx, is the oracle for the state filter, because lib/ has no such function.
 * The files are read with LF endings, as a Windows checkout may give them CRLF.
 */

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../..");
const extension = resolve(root, ".github/extensions/enterprise-sdlc-workbench");
const readText = (path: string): string => readFileSync(path, "utf8").replace(/\r\n/g, "\n");
const readJson = (path: string): unknown => JSON.parse(readText(path));

interface RealBoard extends BoardFixture {
  mode: string;
}

interface Real {
  loadFixtureBoard: (path: string) => Promise<RealBoard>;
  computeReadiness: (board: unknown) => unknown;
  filterByLabel: (board: unknown, label?: string) => BoardIssue[];
  escapeHtml: (value: unknown) => string;
  renderBoard: (input: { board: unknown; readiness: unknown; token: string; revision?: number }) => string;
}

let real: Real;

beforeAll(async () => {
  const board = await vi.importActual<Pick<Real, "loadFixtureBoard" | "computeReadiness" | "filterByLabel">>(
    resolve(extension, "lib/board.mjs"),
  );
  const render = await vi.importActual<Pick<Real, "escapeHtml" | "renderBoard">>(resolve(extension, "lib/render.mjs"));
  real = { ...board, ...render };
});

const FIXTURES: readonly { name: string; file: string; board: BoardFixture }[] = [
  { name: "epic-001-board.json", file: "fixtures/epic-001-board.json", board: EPIC_001_BOARD },
  { name: "adversarial-board.json", file: "fixtures/adversarial-board.json", board: ADVERSARIAL_BOARD },
];

/** Every filter a learner can apply to a board, plus the ones only a caller could: other spellings of a label, none, and unknown. */
function filtersFor(board: BoardFixture): Filter[] {
  const labels = labelsOf(board);
  return [
    { kind: "all" },
    { kind: "state", state: "open" },
    { kind: "state", state: "closed" },
    ...labels.map((label): Filter => ({ kind: "label", label })),
    ...labels.map((label): Filter => ({ kind: "label", label: label.toUpperCase() })),
    { kind: "label", label: "no-such-label" },
  ];
}

describe("the bundled fixtures are the fixture files", () => {
  it.each(FIXTURES)("fixture[$name].isItsJsonFileValueForValue", ({ file, board }) => {
    expect(board).toEqual(readJson(resolve(extension, file)));
  });

  it.each(FIXTURES)("fixture[$name].isWhatTheRealLoaderReturnsPlusItsFixtureMode", async ({ file, board }) => {
    const loaded = await real.loadFixtureBoard(resolve(extension, file));

    expect(loaded).toEqual({ mode: "fixture", ...board });
  });
});

describe("the port makes the same decisions as lib/board.mjs", () => {
  it.each(FIXTURES)("computeReadiness[$name].isTheRealReadinessEntryForEntry", ({ board }) => {
    expect(computeReadiness(board)).toEqual(real.computeReadiness(board));
  });

  it("computeReadiness.aBoardBuiltToTryTheBranches.isTheRealReadiness", () => {
    // Open and closed issues, an unknown dependency, an uppercase state, a missing dependsOn, a self-dependency, a chain.
    const board = {
      issues: [
        { number: 1, state: "closed", dependsOn: [] },
        { number: 2, state: "open", dependsOn: [1] },
        { number: 3, state: "open", dependsOn: [2, 99] },
        { number: 4, state: "OPEN", dependsOn: [] },
        { number: 5, state: "open" },
        { number: 6, state: "open", dependsOn: [6] },
        { number: 7, state: "closed", dependsOn: [3] },
        { number: 8, state: "draft", dependsOn: [] },
      ],
    };

    expect(computeReadiness(board)).toEqual(real.computeReadiness(board));
  });

  it.each(FIXTURES)("filterByLabel[$name].everyLabelAndSomeThatAreNot.isTheRealSubset", ({ board }) => {
    const labels = [...labelsOf(board), ...labelsOf(board).map((label) => label.toUpperCase()), "", "no-such-label"];

    for (const label of labels) {
      expect(filterByLabel(board, label), JSON.stringify(label)).toEqual(real.filterByLabel(board, label));
    }
    expect(filterByLabel(board, undefined)).toEqual(real.filterByLabel(board, undefined));
  });
});

/** Every string the board puts on screen from a fixture, and the awkward ones a caller could pass. */
function textsOf(board: BoardFixture): unknown[] {
  return [
    board.sourceRepo,
    board.capturedAt,
    board.note,
    board.epic?.title,
    ...(board.epic?.labels ?? []),
    ...board.issues.flatMap((issue) => [
      issue.title,
      ...(issue.labels ?? []),
      ...(issue.labels ?? []).map((_label, at, all) => all.slice(0, at + 1).join(", ")),
      ...(issue.linkedPRs ?? []).map((pr) => pr.title),
      ...(issue.checks ?? []).map((check) => check.name),
    ]),
    ...(board.recentRuns ?? []).map((run) => run.workflow),
  ];
}

describe("the port encodes the way lib/render.mjs does", () => {
  const awkward: unknown[] = [
    "",
    "plain",
    "&",
    "<",
    ">",
    '"',
    "'",
    "&amp;",
    "&lt;script&gt;",
    "a & b < c > d \" e ' f",
    "<script>alert('xss')</script>",
    "<img src=x onerror=alert(1)>",
    "javascript:alert(1)",
    "\u00e9\u4e2d\ud83d\ude00",
    "line one\nline two",
    ESCAPES.map((escape) => escape.char).join(""),
    null,
    undefined,
    0,
    53,
    true,
    { toString: () => "<obj>" },
  ];

  it("escapeHtml.everyAwkwardInput.isTheRealEncoding", () => {
    for (const value of awkward) {
      expect(escapeHtml(value), JSON.stringify(value)).toBe(real.escapeHtml(value));
    }
  });

  it.each(FIXTURES)("escapeHtml[$name].everyTitleLabelAndNameOnTheBoard.isTheRealEncoding", ({ board }) => {
    const texts = textsOf(board);

    expect(texts.length).toBeGreaterThan(3);
    for (const value of texts) {
      expect(escapeHtml(value), String(value)).toBe(real.escapeHtml(value));
    }
  });

  it("ESCAPES.theFiveEntities.areExactlyWhatTheRealEncoderProduces_inTheOrderItAppliesThem", () => {
    expect(ESCAPES.map((escape) => escape.entity)).toEqual(ESCAPES.map((escape) => real.escapeHtml(escape.char)));
  });
});

/** The rows renderBoard prints for a board: its class, number, title cell, labels cell and status cell, as the HTML holds them. */
function renderedRows(html: string): { tone: string; number: number; title: string; labels: string; status: string }[] {
  const row = /<tr class="(\w+)">\s*<td>#(\d+)<\/td>\s*<td>([\s\S]*?)<\/td>\s*<td>([\s\S]*?)<\/td>\s*<td>([\s\S]*?)<\/td>/g;
  return [...html.matchAll(row)].map((match) => ({
    tone: match[1] ?? "",
    number: Number(match[2]),
    title: match[3] ?? "",
    labels: match[4] ?? "",
    status: match[5] ?? "",
  }));
}

describe("the rows are the rows renderBoard prints", () => {
  // The real canvas renders the board with its issues filtered and its readiness computed on the whole board: this is that call.
  const render = (board: BoardFixture, issues: readonly BoardIssue[]): string =>
    real.renderBoard({
      board: { ...board, mode: "fixture", issues },
      readiness: real.computeReadiness(board),
      token: "tok",
    });

  it.each(FIXTURES)("rowsOf[$name].everyFilter.isTheRealRendererRowForRow", ({ board }) => {
    for (const filter of filtersFor(board)) {
      const ours = rowsOf(board, filter);
      const html = render(board, ours.map((row) => row.issue));

      expect(
        renderedRows(html),
        JSON.stringify(filter),
      ).toEqual(
        ours.map((row) => ({
          tone: row.tone,
          number: row.issue.number,
          title: escapeHtml(row.issue.title),
          labels: escapeHtml((row.issue.labels ?? []).join(", ")),
          status: escapeHtml(row.status),
        })),
      );
    }
  });

  it.each(FIXTURES)("rowsOf[$name].labelFilter.picksTheIssuesTheRealCanvasActionReturns", ({ board }) => {
    for (const label of labelsOf(board)) {
      const ours = rowsOf(board, { kind: "label", label }).map((row) => row.issue.number);

      expect(ours, label).toEqual(real.filterByLabel(board, label).map((issue) => issue.number));
    }
  });
});

/** The card's own filter.mjs, as lab26.tsx holds it: the exercise the lab asks the learner to write, run here as the oracle. */
function cardFilter(): {
  escapeHtml: (value: unknown) => string;
  filterByState: (issues: unknown, state: unknown) => BoardIssue[];
} {
  const source = readText(resolve(here, "../../client/src/labs/lab26.tsx"));
  const body = /const BOARD_FILTER_MJS = `((?:[^`\\]|\\.)*)`;/.exec(source)?.[1];
  if (!body) throw new Error("lab26.tsx has no BOARD_FILTER_MJS template literal");
  // The card is an ES module; a Function body cannot export, so drop the keyword and hand the two functions back.
  const run = new Function(`${body.replace(/^export /gm, "")}\nreturn { escapeHtml, filterByState };`);
  return run() as ReturnType<typeof cardFilter>;
}

describe("the state filter is the card's filterByState", () => {
  const card = cardFilter();

  it("filterByState.everyStateOfTheEpicBoard.isWhatTheCardReturns", () => {
    for (const state of ["open", "closed", "OPEN", " Closed "]) {
      expect(filterByState(EPIC_001_BOARD.issues, state as "open"), state).toEqual(
        card.filterByState(EPIC_001_BOARD.issues, state),
      );
    }
  });

  it("filterByState.aStateTheCardRefuses.isRefusedWithTheSameMessage", () => {
    for (const state of ["all", "", "merged", undefined, null, 1]) {
      const message = (): unknown => {
        try {
          return card.filterByState(EPIC_001_BOARD.issues, state);
        } catch (error) {
          return (error as Error).message;
        }
      };

      expect(message(), String(state)).toBe('state must be "open" or "closed"');
      expect(() => filterByState(EPIC_001_BOARD.issues, state as "open"), String(state)).toThrow(
        'state must be "open" or "closed"',
      );
    }
  });

  it("escapeHtml.theCardsEncoder.isTheEncoderThePortUses", () => {
    for (const value of ["<script>alert('xss')</script> & \"quoted\"", "plain", "", null, undefined, 7]) {
      expect(escapeHtml(value), String(value)).toBe(card.escapeHtml(value));
    }
  });
});

describe("the simulation's headline facts are the lab's", () => {
  const lab = readText(resolve(root, "labs/lab26.md")).replace(/\s+/g, " ");

  it("lab26.md.names53ReadyBecause52IsClosedAnd59BlockedBy53", () => {
    expect(lab).toContain("issue **#53**, whose dependency **#52** is closed while **#59** is still blocked by **#53**");
  });

  it("lab26.md.definesReadyAsOpenWithEveryDependencyClosed", () => {
    expect(lab).toContain('an issue is "ready" only if it is itself open *and* every issue it depends on is closed');
  });

  it("theBoardAgreesWithTheLab_53IsReadyAnd59IsBlockedBy53", () => {
    const rows = rowsOf(EPIC_001_BOARD, { kind: "all" });

    expect(rows.find((row) => row.issue.number === 53)).toMatchObject({ status: "ready" });
    expect(rows.find((row) => row.issue.number === 59)).toMatchObject({ status: "blocked by 53" });
    expect(rows.find((row) => row.issue.number === 52)).toMatchObject({ status: "closed" });
  });

  it("lab26.md.namesTheAdversarialFixtureAsTheHostileTitleCase", () => {
    expect(lab).toContain("fixtures/adversarial-board.json");
  });
});
