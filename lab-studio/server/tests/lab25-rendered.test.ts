import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Children, Fragment, createElement, isValidElement, type ComponentType, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";
import {
  initialState,
  reduce,
  resultFor,
  type Action,
  type ConsoleState,
  type CostResult,
  type PerTaskResult,
  type ProvenanceResult,
  type RejectResult,
} from "../../client/src/labs/sims/lab25/console-state.js";
import { QA_KEY } from "../../client/src/labs/sims/lab25/fixture.js";

/**
 * Lab 25's two steps as the manual renders them, and the console's markup in each state it can be in: what the steps hold and in
 * what order, that step 1 completes through its span tree, the words a learner reads before opening anything, the
 * controls and what they announce through aria-pressed, and the rules every simulation keeps (no reserved names, no browser globals
 * at render, files under 400 lines). The steps are imported through Vite, as the lessons are, and rendered the way
 * phase6-rendered.test.ts renders every step body.
 */

const here = dirname(fileURLToPath(import.meta.url));
const client = resolve(here, "../../client/src");
const SIMS = join(client, "labs/sims/lab25");
const LAB_FILE = join(client, "labs/lab25.tsx");

interface Step {
  key: string;
  title: string;
  kind: string;
  verifyId?: string;
  quiz?: boolean;
  simCompletes?: boolean;
  body: ReactNode;
}
interface LabModule {
  lab25: { id: string; steps: Step[] };
}
interface GridViews {
  CostView: ComponentType<{ result: CostResult; mode: "root" | "all"; onSum: (mode: "root" | "all") => void }>;
  RejectView: ComponentType<{ result: RejectResult }>;
  PerTaskView: ComponentType<{ result: PerTaskResult }>;
}
interface ProvenanceViews {
  ProvenanceView: ComponentType<{ result: ProvenanceResult; selected: string | null; onKey: (key: string) => void; onHide: () => void }>;
}

let telemetry: Step;
let kql: Step;
let views: GridViews;
let provenanceView: ProvenanceViews;
let consoleMarkup: string;

beforeAll(async () => {
  const { lab25 } = await vi.importActual<LabModule>(resolve(client, "labs/lab25.tsx"));
  telemetry = lab25.steps.find((step) => step.key === "lab25/telemetry") as Step;
  kql = lab25.steps.find((step) => step.key === "lab25/kql") as Step;
  views = await vi.importActual<GridViews>(resolve(client, "labs/sims/lab25/GridViews.tsx"));
  provenanceView = await vi.importActual<ProvenanceViews>(resolve(client, "labs/sims/lab25/ProvenanceView.tsx"));
  const { QueryConsole } = await vi.importActual<{ QueryConsole: () => JSX.Element }>(resolve(client, "labs/sims/lab25/QueryConsole.tsx"));
  consoleMarkup = renderToStaticMarkup(createElement(QueryConsole));
});

const htmlOf = (node: ReactNode): string => renderToStaticMarkup(createElement(Fragment, null, node));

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

/** The step as a learner sees it before opening anything: each closed drawer reduced to its summary. */
function visibleText(html: string): string {
  return plain(html.replace(/<details\b[^>]*>\s*<summary>([\s\S]*?)<\/summary>[\s\S]*?<\/details>/g, " $1 "));
}
const wordCount = (text: string): number => (text === "" ? 0 : text.split(" ").length);

function elements(node: ReactNode): ReactElement<Record<string, unknown>>[] {
  return Children.toArray(node).flatMap((child) => {
    if (!isValidElement<Record<string, unknown>>(child)) return [];
    return [child, ...elements(child.props.children as ReactNode)];
  });
}

/** Every button: its text and its aria-pressed, in document order. */
const buttons = (html: string): { text: string; pressed: string | undefined; label: string | undefined }[] =>
  [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)].map((match) => ({
    text: plain(match[2] ?? ""),
    pressed: /aria-pressed="(true|false)"/.exec(match[1] ?? "")?.[1],
    label: /aria-label="([^"]*)"/.exec(match[1] ?? "")?.[1],
  }));

const play = (...actions: readonly Action[]): ConsoleState => actions.reduce(reduce, initialState);
const noop = (): void => undefined;

/** Every timeline row in the markup, in document order, with what the stylesheet and the tests read off it. */
const rowsOf = (html: string): { kind: string; joined: string; selected: string; text: string }[] =>
  [...html.matchAll(/<li class="qc-row" data-kind="(\w+)" data-joined="(true|false)" data-key="[^"]*" data-selected="(true|false)"[^>]*>([\s\S]*?)<\/li>/g)].map((m) => ({
    kind: m[1] ?? "",
    joined: m[2] ?? "",
    selected: m[3] ?? "",
    text: plain(m[4] ?? ""),
  }));

describe("step 1 completes through the span tree", () => {
  it("step1.theStep.keepsItsKeyKindAndVerifier", () => {
    expect({ key: telemetry.key, kind: telemetry.kind, verifyId: telemetry.verifyId, quiz: Boolean(telemetry.quiz), simCompletes: Boolean(telemetry.simCompletes) }).toEqual({
      key: "lab25/telemetry",
      kind: "mixed",
      verifyId: "lab25/telemetry",
      quiz: false,
      simCompletes: true,
    });
  });

  it("step1.theTree.isSaidToHaveTheShapeOfOneTurnAndTheNumbersOfMany", () => {
    const text = plain(htmlOf(telemetry.body));

    expect(text).toContain("The tree has the shape of one turn. Its numbers are sums over many turns, from sample data.");
  });

  it("step1.theSchematicLine.sitsRightBeforeTheSpanTree", () => {
    const html = htmlOf(telemetry.body);
    const line = html.indexOf("The tree has the shape of one turn.");

    expect(line).toBeGreaterThan(-1);
    expect(html.slice(line)).toMatch(/^[^<]*<\/p><section class="sim-frame"/);
    expect(html.indexOf("<figure")).toBeGreaterThan(html.indexOf('class="sim-frame"'));
  });

  it("step1.theSchematicLine.doesNotSayTheDoubledTotalBeforeALearnerToggles", () => {
    expect(plain(htmlOf(telemetry.body))).not.toContain("226.4 AIC");
  });

  it("step1.theSpanTree.isStillTheOnlyFigureOfItsKind", () => {
    expect((htmlOf(telemetry.body).match(/<figure\b/g) ?? []).length).toBe(1);
  });

  it("step1.theFileCard.isTheOneItWasWithItsContentUntouched", () => {
    const card = elements(telemetry.body).find((element) => element.props.path === "enterprise/managed-settings.telemetry.json");

    expect(createHash("sha256").update(String(card?.props.content).replace(/\r\n/g, "\n")).digest("hex")).toBe(
      "e51040a1a550f1227c178371cc94a8aca4d10799609cbf1f6391b56d694607bc",
    );
  });

  it("step1.theStep.holdsOneBoundExerciseAndNoSecondFileCard", () => {
    const html = htmlOf(telemetry.body);
    const cards = elements(telemetry.body).filter((element) => typeof element.props.path === "string");
    const frame = elements(telemetry.body).find((element) => element.props.completesStep === "lab25/telemetry");

    expect([html.includes('class="sim-frame"'), cards.length]).toEqual([true, 1]);
    expect(elements(frame?.props.children as ReactNode).some((element) => element.props.id === "lab25-span-tree")).toBe(true);
  });

  it("step1.theNote.makesTheExerciseEnoughAndTheWorkspaceCheckOptional", () => {
    const text = plain(htmlOf(telemetry.body));

    expect(text).toContain("Select a span and switch the sum to complete this step without a workspace.");
    expect(text).toContain("With a workspace, select Insert for me and then Verify to check the settings.");
    expect(text).not.toContain("This one then stays unchecked");
  });
});

describe("step 2 is the console, then the quiz", () => {
  const html = (): string => htmlOf(kql.body);
  const at = (needle: string): number => html().indexOf(needle);

  it("step2.theStep.isASimulationQuizStepWithNoVerifierAndNoSimCompletion", () => {
    expect({ key: kql.key, kind: kql.kind, quiz: kql.quiz, verifyId: kql.verifyId, simCompletes: kql.simCompletes }).toEqual({
      key: "lab25/kql",
      kind: "sim",
      quiz: true,
      verifyId: undefined,
      simCompletes: undefined,
    });
  });

  it("step2.theTitle.saysWhatTheStepIsAbout", () => {
    expect(kql.title).toBe("Ask the records a question");
  });

  it("step2.theFrame.isTheOnlyOneAndSaysNothingIsSavedBecauseItCompletesNothing", () => {
    expect([(html().match(/class="sim-frame"/g) ?? []).length, html().includes("nothing is installed, sent to GitHub or saved")]).toEqual([1, true]);
  });

  it("step2.theFrame.carriesNoCompletionBinding", () => {
    expect(html().includes("Step complete")).toBe(false);
  });

  it("step2.theOrder.isTheConsoleThenTheQuizThenTheReferenceDrawer", () => {
    const reference = at("Reference: record sources and guards");

    expect(at('<section class="sim-frame"') < at('<div class="quiz">') && at('<div class="quiz">') < reference).toBe(true);
  });

  it("step2.theInstructions.leadThroughTheQaProofBeforeTheConsole", () => {
    const before = plain(html().slice(0, html().indexOf('data-qc="console"')));
    const order = ["Select provenance and then Run preset", "select qa-review", "Select Hide the span key"].map((needle) => before.indexOf(needle));

    expect(order.every((at) => at >= 0), JSON.stringify(order)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it("step2.theQuiz.isBoundToItsOwnStepAndNotTheOldCostQuestion", () => {
    const quiz = elements(kql.body).find((element) => element.props.stepKey === "lab25/kql");

    expect(String(quiz?.props.question)).toBe("With the span key hidden, which record still proves Casey rejected QA?");
    expect(html()).not.toContain("226.4 AIC instead of the true 113.2 AIC");
  });

  it("step2.theQuiz.hasItsCorrectAnswerOnTheApprovalNotOnIndexOne", () => {
    const quiz = elements(kql.body).find((element) => element.props.stepKey === "lab25/kql");
    const options = quiz?.props.options as string[];

    expect([quiz?.props.correct, options[quiz?.props.correct as number]]).toEqual([2, "An approval row: review-qa reject on a recorded SHA"]);
  });

  it("step2.theQuiz.hasOneDistractorForThePausedRunLogAndOneForTheSessionsRow", () => {
    const options = elements(kql.body).find((element) => element.props.stepKey === "lab25/kql")?.props.options as string[];

    expect([options.filter((o) => o.includes("paused")).length, options.filter((o) => o.startsWith("A sessions row")).length]).toEqual([1, 1]);
  });

  it("step2.theReference.isAClosedDrawerWithTheFourTablesAndTheThreeGuards", () => {
    const start = html().lastIndexOf('<details class="kit-drawer">', at("Reference: record sources and guards"));
    const reference = html().slice(start);

    expect(["CopilotSpans_CL", "SdlcStageEvents_CL", "SdlcStepLog_CL", "SdlcApprovals_CL", "Three statistical &amp; operational guards"].filter((needle) => !reference.includes(needle))).toEqual([]);
    expect(reference.startsWith('<details class="kit-drawer"><summary>Reference: record sources and guards')).toBe(true);
  });

  it("step2.theDwellRow.saysP50BecauseTheShippedQueryReturnsP50Only", () => {
    const text = plain(html());

    expect(text).toContain("Dwell time per step attempt (p50)");
    expect(text).not.toContain("p50/p95");
  });

  it("step2.theReference.saysTheStepLogCarriesOnlyItsRunIdAndThatProvenanceIsAUnion", () => {
    const text = plain(html());

    expect(text).toContain("the step log carries only its RunId");
    expect(text).toContain("The provenance query is a union grouped by that key, not a four-way join.");
  });

  it("step2.theStep.holdsNoBenchCardAndNoFileCard", () => {
    const all = elements(kql.body);

    expect(all.filter((element) => typeof element.props.path === "string" || Array.isArray(element.props.lines))).toEqual([]);
    expect(["Insert for me ▸", "Run it ▸", "Verify ▸", "Send to Copilot ▸"].filter((label) => html().includes(label))).toEqual([]);
  });

  it("step2.theStep.carriesNoRawNanoAiuValueInAnyMarkup", () => {
    const withoutTheKqlText = html().replace(/<pre class="qc-kql"[\s\S]*?<\/pre>/g, "");

    expect(withoutTheKqlText.toLowerCase()).not.toMatch(/nano[-_ ]?aiu/);
  });
});

/**
 * The reference drawer in a narrow column. At 390 by 844 the studio leaves the manual about 190 px and the drawer's content about
 * 104 px, and a plain table of unbreakable names is 338 px wide whatever the column is, so it used to push the whole manual sideways
 * (scrollWidth 381 against clientWidth 190). The drawer now sits in one wrapper the stylesheet answers to: its table stacks into
 * cards in a narrow container, and a long key breaks rather than overflow. studio-sim-lab25.mjs (A1.19) measures the result in a browser.
 */
describe("the reference drawer fits a narrow column", () => {
  const drawer = (): string => {
    const html = htmlOf(kql.body);
    const start = html.lastIndexOf('<details class="kit-drawer">', html.indexOf("Reference: record sources and guards"));
    return html.slice(start, html.indexOf("</details>", start) + "</details>".length);
  };
  const table = (): string => /<table\b[\s\S]*?<\/table>/.exec(drawer())?.[0] ?? "";
  const stylesheet = (): string => readFileSync(join(SIMS, "record-sources.css"), "utf8").replace(/\r\n/g, "\n");

  it("reference.theWholeDrawer.sitsInOneWrapperThatEverythingInItAnswersTo", () => {
    const wrapper = /<div class="qref"[^>]*>([\s\S]*)<\/div><\/details>$/.exec(drawer())?.[1] ?? "";

    expect(["<p>", "<table", 'class="note warn"'].filter((part) => !wrapper.includes(part))).toEqual([]);
  });

  it("reference.theTable.isATableWithItsRolesWrittenOutBecauseTheNarrowLayoutChangesItsDisplay", () => {
    expect([(table().match(/<table(?![^>]*role="table")/g) ?? []).length, (table().match(/<tr(?![^>]*role="row")/g) ?? []).length, (table().match(/<t(?:head|body)(?![^>]*role="rowgroup")/g) ?? []).length]).toEqual([0, 0, 0]);
  });

  it("reference.theHeaderRow.namesTheThreeColumns", () => {
    expect([...table().matchAll(/<th scope="col" role="columnheader">([^<]*)<\/th>/g)].map((match) => match[1])).toEqual(["Table", "Source", "What it answers"]);
  });

  it("reference.everyCell.carriesTheNameOfItsColumnForTheStackedLayout", () => {
    const labels = [...table().matchAll(/<td\b[^>]*data-label="([^"]*)"/g)].map((match) => match[1]);

    expect(labels).toEqual(Array.from({ length: 4 }, () => ["Source", "What it answers"]).flat());
    expect((table().match(/<td(?![^>]*data-label=)/g) ?? []).length).toBe(0);
  });

  it("reference.theFourTableNames.areTheRowHeadersWhichTheStackedCardsUseAsTheirTitles", () => {
    expect([...table().matchAll(/<th scope="row" role="rowheader"><code>([^<]*)<\/code><\/th>/g)].map((match) => match[1])).toEqual([
      "CopilotSpans_CL",
      "SdlcStageEvents_CL",
      "SdlcStepLog_CL",
      "SdlcApprovals_CL",
    ]);
  });

  it("reference.theKeyExample.canBreakAtItsSlashesBeforeItBreaksInsideAName", () => {
    expect(drawer()).toContain("&lt;feature&gt;/<wbr/>&lt;stage&gt;/<wbr/>&lt;task&gt;/<wbr/>&lt;run&gt;");
  });

  it("reference.theStylesheet.stacksTheTableInANarrowContainerAndBreaksALongKeyInsteadOfOverflowing", () => {
    const css = stylesheet();
    const narrow = /@container \(max-width: \d+px\) \{([\s\S]*?)\n\}/.exec(css)?.[1];

    expect(css).toMatch(/\.qref \{[^}]*container-type:\s*inline-size/);
    expect(css).toMatch(/\.qref > :not\(\.qref-grid\) \{[^}]*overflow-wrap:\s*anywhere/);
    expect(narrow).toMatch(/\.qref-grid td \{[^}]*display:\s*block/);
    expect(narrow).toMatch(/\.qref-grid td::before \{[^}]*content:\s*attr\(data-label\)/);
    expect(narrow).toMatch(/overflow-wrap:\s*anywhere/);
  });
});

describe("the console before anything is run", () => {
  it("console.thePresets.areTheFourInTheOrderTheSpecNamesWithTheFirstPressed", () => {
    expect(buttons(consoleMarkup).filter((b) => b.pressed !== undefined).map((b) => [b.text, b.pressed])).toEqual([
      ["cost-double-count", "true"],
      ["provenance", "false"],
      ["reject-rate", "false"],
      ["cost-per-task", "false"],
    ]);
  });

  it("console.theOnlyPlainButton.isRunPreset", () => {
    expect(buttons(consoleMarkup).filter((b) => b.pressed === undefined).map((b) => b.text)).toEqual(["Run preset"]);
  });

  it("console.theKqlDrawer.isClosedAndNamesTheFile", () => {
    expect(consoleMarkup).toContain('<details class="kit-drawer"><summary>Canonical KQL (cost-double-count.kql)</summary>');
  });

  it("console.theKqlText.isTheFileVerbatimInsideItsDrawer", () => {
    expect(consoleMarkup).toContain("RootOnlyAiu = sumif(NanoAiu, SpanName == &quot;invoke_agent&quot; and isempty(ParentSpanId)) / 1e9,");
  });

  it("console.theResults.areEmptyUntilItIsRun", () => {
    expect([consoleMarkup.includes('data-state="empty"'), consoleMarkup.includes("Run the preset to see its rows.")]).toEqual([true, true]);
  });

  it("console.theBlurb.saysWhatThePresetIsFor", () => {
    expect(consoleMarkup).toContain("Root-only AIC next to the naive sum of every span.");
  });

  it("console.theKqlDrawer.namesTheOfflineCommandThatPrintsTheSameRows", () => {
    expect(plain(consoleMarkup)).toContain("node labs/fixtures/lab25/lab25.mjs query cost-double-count");
  });

  it("console.everyButton.isATypeButtonSoItNeverSubmitsAForm", () => {
    const all = [...consoleMarkup.matchAll(/<button\b([^>]*)>/g)].map((match) => match[1] ?? "");

    expect(all.filter((attrs) => !/type="button"/.test(attrs))).toEqual([]);
  });

  it("console.eachGroupOfChoices.isLabelledByAnElementThatExists", () => {
    const groups = [...consoleMarkup.matchAll(/<div[^>]*role="group"[^>]*>/g)].map((match) => match[0]);
    const unlabelled = groups.filter((group) => {
      const id = /aria-labelledby="([^"]+)"/.exec(group)?.[1];
      return !(id && consoleMarkup.includes(`id="${id}"`));
    });

    expect({ groups: groups.length, unlabelled }).toEqual({ groups: 1, unlabelled: [] });
  });
});

describe("the cost grid and the switch", () => {
  const cost = (state: ConsoleState): string =>
    renderToStaticMarkup(createElement(views.CostView, { result: resultFor("cost-double-count", state) as CostResult, mode: state.sum, onSum: noop }));

  it("grids.everyCell.carriesTheNameOfItsColumnForTheNarrowLayoutAndEveryRowCarriesItsRole", () => {
    const html = [
      cost(initialState),
      renderToStaticMarkup(createElement(views.RejectView, { result: resultFor("reject-rate", initialState) as RejectResult })),
      renderToStaticMarkup(createElement(views.PerTaskView, { result: resultFor("cost-per-task", initialState) as PerTaskResult })),
    ].join("");

    expect([(html.match(/<td(?![^>]*data-label=)/g) ?? []).length, (html.match(/<tr(?![^>]*role="row")/g) ?? []).length, (html.match(/<table(?![^>]*role="table")/g) ?? []).length]).toEqual([0, 0, 0]);
  });

  it("cost.theGrid.hasBothWindowsBothColumnsAndTheOvercount", () => {
    const rows = [...cost(initialState).matchAll(/<tr[^>]*data-window="(baseline|after)"[^>]*><th[^>]*>[^<]*<\/th><td[^>]*data-col="root"[^>]*>([^<]*)<\/td><td[^>]*data-col="all"[^>]*>([^<]*)<\/td><td[^>]*data-col="overcount"[^>]*>([^<]*)<\/td>/g)];

    expect(rows.map((m) => m.slice(1))).toEqual([
      ["baseline", "113.2", "226.4", "2×"],
      ["after", "139.8", "279.7", "2×"],
    ]);
  });

  it("cost.theSwitch.hasRootOnlyPressedFirstAndAllSpansNot", () => {
    expect(buttons(cost(initialState)).map((b) => [b.text, b.pressed])).toEqual([
      ["Root only", "true"],
      ["All spans", "false"],
    ]);
  });

  it("cost.switchingToAllSpans.pressesAllSpansAndSumsEveryRow", () => {
    const html = cost(play({ type: "sum", mode: "all" }));

    expect(buttons(html).map((b) => [b.text, b.pressed])).toEqual([
      ["Root only", "false"],
      ["All spans", "true"],
    ]);
    expect([...html.matchAll(/<tr role="row" data-qc="summed">[\s\S]*?<\/tr>/g)][0]?.[0]).toContain("264 of 264");
  });

  it("cost.rootOnly.marksOnlyInvokeAgentAsCounted", () => {
    const marks = [...cost(initialState).matchAll(/data-span="([a-z_]+)" data-counted="(all|some|none)"/g)].map((m) => [m[1], m[2]]);

    expect(marks).toEqual([
      ["invoke_agent", "all"],
      ["chat", "none"],
      ["execute_tool", "none"],
      ["permission", "none"],
    ]);
  });

  it("cost.theCountedMarks.areWordsForAScreenReaderAndNotColourAlone", () => {
    const html = cost(initialState);

    expect([html.includes('aria-label="counted">✓<'), html.includes('aria-label="not counted">–<')]).toEqual([true, true]);
  });

  it("cost.theExplanation.followsTheMode", () => {
    expect([plain(cost(initialState)).includes("Only invoke_agent rows"), plain(cost(play({ type: "sum", mode: "all" }))).includes("All spans counts it twice.")]).toEqual([true, true]);
  });

  it("cost.theGridCells.areAicToOneDecimalAndNeverANanoValue", () => {
    expect(plain(cost(initialState))).not.toMatch(/\d{7,}/);
  });
});

describe("the reject-rate and cost-per-task grids", () => {
  const reject = (): string => renderToStaticMarkup(createElement(views.RejectView, { result: resultFor("reject-rate", initialState) as RejectResult }));
  const perTask = (): string => renderToStaticMarkup(createElement(views.PerTaskView, { result: resultFor("cost-per-task", initialState) as PerTaskResult }));

  it("reject.theQaRows.showFiveOfNineAndOneOfFiveAndAreMarkedAsTheFocus", () => {
    const rows = [...reject().matchAll(/<tr[^>]*data-window="(baseline|after)" data-gate="review-qa" data-focus="true">[\s\S]*?data-col="decisions"[^>]*>(\d+)<\/td><td[^>]*data-col="rejects"[^>]*>(\d+)<\/td><td[^>]*data-col="rate"[^>]*>([\d.]+)</g)];

    expect(rows.map((m) => m.slice(1))).toEqual([
      ["baseline", "9", "5", "0.556"],
      ["after", "5", "1", "0.2"],
    ]);
  });

  it("reject.theGrid.hasNineRowsAndOnlyTwoAreTheFocus", () => {
    const html = reject();

    expect([(html.match(/data-gate="/g) ?? []).length, (html.match(/data-focus="true"/g) ?? []).length]).toEqual([9, 2]);
  });

  it("reject.theLine.saysFiveOfNineThenOneOfFive", () => {
    expect(plain(reject())).toContain("review-qa rejected 5/9 (0.556) in the baseline and 1/5 (0.2) after.");
  });

  it("reject.theDecisionsColumn.isLabelledAsTheSampleSize", () => {
    expect(plain(reject())).toContain("Decisions (n)");
  });

  it("perTask.theGrid.hasSixteenTasksAndTheOutlierAt21Point4", () => {
    const cells = [...perTask().matchAll(/data-col="(tasks|p50|p95|max)"[^>]*>([^<]*)</g)].map((m) => `${m[1]}=${m[2]}`);

    expect(cells).toEqual(["tasks=16", "p50=4.8", "p95=8.6", "max=8.6", "tasks=16", "p50=5.9", "p95=21.4", "max=21.4"]);
  });
});

describe("the provenance timeline", () => {
  const view = (state: ConsoleState, selected: string | null = null): string =>
    renderToStaticMarkup(
      createElement(provenanceView.ProvenanceView, { result: resultFor("provenance", state) as ProvenanceResult, selected, onKey: noop, onHide: noop }),
    );
  const story = (html: string) => rowsOf(html.slice(html.indexOf("</details>")));

  it("timeline.theQaStory.showsTheRejectThenTheReworkThenTheApproveInTimeOrder", () => {
    const rows = story(view(initialState));
    const at = (needle: string): number => rows.findIndex((row) => row.text.includes(needle));

    expect([at("review-qa reject via pr-review"), at("rework qa-review -> rework [implementation]"), at("review-qa approve via pr-review")].every((i) => i >= 0)).toBe(true);
    expect(at("review-qa reject via pr-review")).toBeLessThan(at("rework qa-review -> rework [implementation]"));
    expect(at("rework qa-review -> rework [implementation]")).toBeLessThan(at("review-qa approve via pr-review"));
  });

  it("timeline.theRejectRow.carriesTheClockTheShaTheRecordedArtifactTagAndTheEarlierRevisionTag", () => {
    const reject = story(view(initialState)).find((row) => row.text.includes("review-qa reject"));

    expect(reject?.text).toBe("06:27 approval qa-review review-qa reject via pr-review casey-qa faaa7b7b3b recorded artifact earlier revision");
  });

  it("timeline.theApproveRow.isOnTheLaterShaAndTheLatestRevision", () => {
    const approve = story(view(initialState)).find((row) => row.text.includes("review-qa approve"));

    expect(approve?.text).toBe("10:48 approval qa-review review-qa approve via pr-review casey-qa 56972dda5f recorded artifact latest revision");
  });

  it("timeline.theReworkRow.isTheStageRecordWithItsClassification", () => {
    const rework = story(view(initialState)).find((row) => row.text.includes("rework qa-review"));

    expect(rework?.text).toBe("06:28 stage rework/T013 rework qa-review -> rework [implementation] casey-qa");
  });

  it("timeline.theFirstQaStageRecord.namesItsArtifactAndTheEarlierRevisionOfIt", () => {
    const first = story(view(initialState)).find((row) => row.text.includes("advance implement -> qa-review"));

    expect(first?.text).toBe("01:46 stage qa-review advance implement -> qa-review casey-qa qa-review.md faaa7b7b3b earlier revision");
  });

  it("timeline.theRecordedArtifactTag.isMarkedOkAndDrawnWithATickByTheStylesheetNotTheText", () => {
    const html = view(initialState);

    expect([html.includes('data-ok="true">recorded artifact'), html.includes("✓")]).toEqual([true, false]);
  });

  it("timeline.everyTag.isSeparatedFromTheWordBeforeItByARealSpaceNotOnlyByMargin", () => {
    const html = view(initialState);

    expect((html.match(/<span class="qc-tag"/g) ?? []).length).toBeGreaterThan(0);
    expect(html.match(/[^\s]<span class="qc-tag"/g)).toBeNull();
  });

  it("timeline.theStory.has7RowsAndTheEarlierRecordsWaitInAClosedDrawerOf17", () => {
    const html = view(initialState);
    const drawer = /<details class="kit-drawer"><summary>([^<]*)<\/summary>([\s\S]*?)<\/details>/.exec(html);

    expect([story(html).length, drawer?.[1], rowsOf(drawer?.[2] ?? "").length]).toEqual([7, "Earlier records (17)", 17]);
  });

  it("timeline.theRecords.areListedUnderTheDayTheyFallOnWithTheClockOnEachRow", () => {
    const html = view(initialState);
    const drawer = /<details class="kit-drawer">[\s\S]*?<\/details>/.exec(html)?.[0] ?? "";

    expect([[...drawer.matchAll(/qc-day-label">([^<]*)</g)].map((m) => m[1]), [...html.slice(html.indexOf("</details>")).matchAll(/qc-day-label">([^<]*)</g)].map((m) => m[1])]).toEqual([
      ["09-01", "09-02"],
      ["09-02"],
    ]);
  });

  it("timeline.theUnionNote.saysItIsAUnionGroupedByTheKeyAndNotAFourWayJoin", () => {
    expect(plain(view(initialState))).toContain("The canonical query is a union grouped by CorrelationKey, not a four-way join.");
  });

  it("timeline.theHeading.namesTheFeatureAndSaysTheTimesAreUtc", () => {
    expect(plain(view(initialState))).toContain("provenance, 001-enrollment-cap (UTC)");
  });

  it("keys.thePicker.has10ToggleButtonsNamedByTheFullKeyAndNoneIsPressedAtFirst", () => {
    const keys = buttons(view(initialState)).filter((b) => b.pressed !== undefined && b.label !== undefined);

    expect([keys.length, keys.filter((b) => b.pressed === "true"), keys.some((b) => b.label === QA_KEY && b.text === "qa-review")]).toEqual([10, [], true]);
  });

  it("keys.selectingTheQaKey.highlightsItsFiveRecordsAndNoOthers", () => {
    const highlighted = rowsOf(view(initialState, QA_KEY)).filter((row) => row.selected === "true");

    expect(highlighted.map((row) => row.kind).sort()).toEqual(["approval", "approval", "sessions", "stage", "stage"]);
  });

  it("keys.theHighlightedRows.areMarkedCurrentForAScreenReader", () => {
    const html = view(initialState, QA_KEY);

    expect((html.match(/aria-current="true"/g) ?? []).length).toBe(5);
  });

  it("keys.theSelectedKey.isPressed", () => {
    const pressed = buttons(view(initialState, QA_KEY)).filter((b) => b.pressed === "true" && b.label === QA_KEY);

    expect(pressed).toHaveLength(1);
  });

  it("evidence.theQaKey.showsTheFullKeyTheEarlierRevisionAndThePausedRunLog", () => {
    const text = plain(view(initialState, QA_KEY));

    expect(text).toContain(`Key ${QA_KEY}`);
    expect(text).toContain("faaa7b7b3b is an earlier revision: qa-review.md changed since.");
    expect(text).toContain("Run log 09-02, review-qa: paused 06:27, then completed 10:48.");
    expect(text).toContain("paused is logged for a reject and a plain pause: it proves no verdict.");
  });

  it("evidence.noKeySelected.hasNoEvidencePanel", () => {
    expect(view(initialState)).not.toContain('data-qc="evidence"');
  });

  it("evidence.aKeyWithoutADecision.showsNoRunLogAndNoRevisionLine", () => {
    const html = view(initialState, "001-enrollment-cap/rework/T013/3f9a2c1e");

    expect([html.includes('data-qc="evidence-log"'), html.includes('data-qc="evidence-revision"')]).toEqual([false, false]);
  });

  it("evidence.aGateThatNeverPaused.saysWhatTheLogSaysAndNothingAboutPauses", () => {
    const text = plain(view(initialState, "001-enrollment-cap/epic/-/3f9a2c1e"));

    expect(text).toContain("Run log 09-01, review-epic: completed 14:03.");
    expect(text).not.toContain("proves no verdict");
  });
});

describe("hiding the span key", () => {
  const hiddenState = play({ type: "hide-key" });
  const view = (selected: string | null = null): string =>
    renderToStaticMarkup(
      createElement(provenanceView.ProvenanceView, { result: resultFor("provenance", hiddenState) as ProvenanceResult, selected, onKey: noop, onHide: noop }),
    );
  const sessionsRows = (html: string): string[] =>
    [...html.matchAll(/<li class="qc-row" data-kind="sessions"[^>]*>([\s\S]*?)<\/li>/g)].map((m) => plain(m[1] ?? ""));

  it("hidden.everySessionsRow.readsUnjoinedSessionTelemetry", () => {
    const rows = sessionsRows(view());

    expect([rows.length, rows.filter((text) => !text.includes("unjoined session telemetry")).length]).toEqual([8, 0]);
  });

  it("hidden.theQaStory.shows2UnjoinedRowsAndNoKeyLabelOnThem", () => {
    const html = view();
    const rows = sessionsRows(html.slice(html.indexOf("</details>")));

    expect(rows).toEqual(["01:36 unjoined session telemetry 2 session(s), 3.595 AIC", "06:29 unjoined session telemetry 1 session(s), 2.789 AIC"]);
  });

  it("hidden.theToggle.isPressed", () => {
    expect(buttons(view()).find((b) => b.text === "Hide the span key")?.pressed).toBe("true");
  });

  it("hidden.theRejectAndTheApprove.areStillThere", () => {
    const text = plain(view());

    expect([text.includes("review-qa reject via pr-review"), text.includes("review-qa approve via pr-review")]).toEqual([true, true]);
  });

  it("hidden.aNote.saysSessionsJoinNothingWithoutTheSpanKey", () => {
    expect(plain(view())).toContain("No span key: sessions join nothing.");
  });

  it("hidden.theQaKey.stillHighlightsItsStageRecordsAndApprovalsButNoSessionsRow", () => {
    const selectedKinds = rowsOf(view(QA_KEY)).filter((row) => row.selected === "true").map((row) => row.kind).sort();

    expect(selectedKinds).toEqual(["approval", "approval", "stage", "stage"]);
  });

  it("hidden.theSessionsRowsOfTheKeyedView.areNotCalledUnjoined", () => {
    const keyed = renderToStaticMarkup(
      createElement(provenanceView.ProvenanceView, { result: resultFor("provenance", initialState) as ProvenanceResult, selected: null, onKey: noop, onHide: noop }),
    );

    expect(plain(keyed)).not.toContain("unjoined session telemetry");
  });

  it("hidden.theUnjoinedRows.areMarkedSoInTheMarkupForTheStylesheetAndTheTests", () => {
    expect((view().match(/data-kind="sessions" data-joined="false"/g) ?? []).length).toBe(8);
  });
});

describe("the words a learner reads in each state", () => {
  /** The console in one state: its controls and the result. What the page says around it does not count. */
  const consoleWords = (result: string): number => {
    const page = htmlOf(kql.body);
    const frame = visibleText(page.slice(page.indexOf('<section class="sim-frame"'), page.indexOf("</section>"))).replace("Run the preset to see its rows.", "");
    return wordCount(`${frame} ${result}`.replace(/\s+/g, " ").trim());
  };
  const render = (node: ReactNode): string => visibleText(renderToStaticMarkup(createElement(Fragment, null, node)));
  const provenance = (state: ConsoleState, selected: string | null): string =>
    render(createElement(provenanceView.ProvenanceView, { result: resultFor("provenance", state) as ProvenanceResult, selected, onKey: noop, onHide: noop }));

  it.each([
    ["cost-double-count, root only", (): string => render(createElement(views.CostView, { result: resultFor("cost-double-count", initialState) as CostResult, mode: "root", onSum: noop }))],
    [
      "cost-double-count, all spans",
      (): string => render(createElement(views.CostView, { result: resultFor("cost-double-count", play({ type: "sum", mode: "all" })) as CostResult, mode: "all", onSum: noop })),
    ],
    ["reject-rate", (): string => render(createElement(views.RejectView, { result: resultFor("reject-rate", initialState) as RejectResult }))],
    ["cost-per-task", (): string => render(createElement(views.PerTaskView, { result: resultFor("cost-per-task", initialState) as PerTaskResult }))],
    ["provenance", (): string => provenance(initialState, null)],
    ["provenance, QA key highlighted", (): string => provenance(initialState, QA_KEY)],
    ["provenance, span key hidden", (): string => provenance(play({ type: "hide-key" }), null)],
    ["provenance, span key hidden, QA key highlighted", (): string => provenance(play({ type: "hide-key" }), QA_KEY)],
  ])("budget.%s.staysWithinAbout250VisibleWords", (_state, text) => {
    expect(consoleWords(text())).toBeLessThanOrEqual(250);
  });
});

describe("the rules every simulation keeps", () => {
  const RESERVED_PROPS = ["lines", "path", "content", "options", "correct", "stepKey"];
  const RESERVED_LABELS = ["Run it ▸", "Insert for me ▸", "Written ✓", "Verify ▸", "Verify again", "Check answer ▸", "Mark complete ▸", "Send to Copilot ▸"];
  const BROWSER_ONLY = /\b(?:window|document)\s*\.|\b(?:localStorage|sessionStorage|matchMedia|XMLHttpRequest)\b|\bfetch\s*\(|\bnew\s+WebSocket\b|\bnavigator\s*\./;

  const sources = readdirSync(SIMS)
    .filter((name) => /\.(tsx?|css)$/.test(name))
    .map((name) => ({ name, text: readFileSync(join(SIMS, name), "utf8").replace(/\r\n/g, "\n") }));
  const code = (text: string): string =>
    text.replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, " ")).replace(/(^|[^:])\/\/.*$/gm, "$1");
  const ts = sources.filter(({ name }) => name.endsWith(".ts") || name.endsWith(".tsx"));
  const tsx = sources.filter(({ name }) => name.endsWith(".tsx"));

  it("files.theFolder.holdsTheModulesTheSpecNamesAndNothingNamedLabNN", () => {
    const names = sources.map(({ name }) => name);

    expect(names).toEqual(expect.arrayContaining(["QueryConsole.tsx", "queries.ts", "fixture.ts", "console.css", "kql.ts"]));
    expect(names.filter((name) => /^lab\d+\.tsx$/.test(name))).toEqual([]);
  });

  it("files.everyFile.isUnder400Lines", () => {
    expect(sources.map(({ name, text }) => ({ name, lines: text.split("\n").length })).filter(({ lines }) => lines > 400)).toEqual([]);
  });

  it("console.noSource.leavesOutputBehind", () => {
    expect(ts.filter(({ text }) => /\bconsole\.(?:log|warn|error|info|debug|trace)\b/.test(code(text))).map(({ name }) => name)).toEqual([]);
  });

  it("render.noModuleTouchesABrowserGlobalOrTheNetwork", () => {
    expect(ts.filter(({ text }) => BROWSER_ONLY.test(code(text))).map(({ name }) => name)).toEqual([]);
  });

  it("props.noComponentDeclaresOrPassesAReservedPropName", () => {
    const offending = tsx.flatMap(({ name, text }) =>
      code(text)
        .split("\n")
        .flatMap((line, i) => {
          const declared = new RegExp(`^\\s*(?:readonly\\s+)?(${RESERVED_PROPS.join("|")})\\??\\s*:`).exec(line);
          const passed = new RegExp(`\\s(${RESERVED_PROPS.join("|")})=[{"]`).exec(line);
          const reserved = declared?.[1] ?? passed?.[1];
          return reserved ? [`${name}:${i + 1} uses "${reserved}"`] : [];
        }),
    );

    expect(offending).toEqual([]);
  });

  it("labels.noControlUsesTheExactLabelOfACardOrTheVerifier", () => {
    expect(ts.flatMap(({ name, text }) => RESERVED_LABELS.filter((label) => code(text).includes(label)).map((label) => `${name} uses "${label}"`))).toEqual([]);
  });

  it("classes.noMarkupUsesSnippetNoteVerifyCardQuizOrIdg", () => {
    const tokens = tsx.flatMap(({ name, text }) =>
      [...code(text).matchAll(/className=(?:"([^"]*)"|\{`([^`]*)`\}|\{"([^"]*)"\})/g)]
        .flatMap((match) => (match[1] ?? match[2] ?? match[3] ?? "").split(/\s+/))
        .filter((token) => ["snippet", "note", "verify-card", "quiz", "idg"].includes(token) || token.startsWith("idg-"))
        .map((token) => `${name} uses the class "${token}"`),
    );

    expect(tokens).toEqual([]);
  });

  it("css.theStylesheet.neverStylesAReservedClassAndNeverUppercasesAnything", () => {
    const css = sources.filter(({ name }) => name.endsWith(".css")).map(({ text }) => text).join("\n");

    expect([...css.matchAll(/\.(snippet|note|verify-card|quiz|idg)(?![\w-])/g)].map((m) => m[0])).toEqual([]);
    expect(/text-transform:\s*uppercase/.test(css)).toBe(false);
  });

  it("css.noRuleAnimatesOrTransitionsSoNothingMovesUnderReducedMotion", () => {
    const css = sources.filter(({ name }) => name.endsWith(".css")).map(({ text }) => code(text)).join("\n");

    expect(/\b(animation|transition|@keyframes)\b/.test(css)).toBe(false);
  });

  it("lab25.theLabFile.carriesTheQuizMarkerAsALineOfItsOwn", () => {
    expect(readFileSync(LAB_FILE, "utf8").replace(/\r\n/g, "\n").split("\n")).toContain("// quiz-authoring: balanced");
  });

  it("lab25.theLabFile.keepsNoStepKeyPatternInData", () => {
    const keys = [...readFileSync(LAB_FILE, "utf8").matchAll(/\bkey:\s*"(lab\d{2}\/[\w-]+)"/g)].map((m) => m[1]);

    expect(keys).toEqual(["lab25/telemetry", "lab25/kql"]);
  });
});
