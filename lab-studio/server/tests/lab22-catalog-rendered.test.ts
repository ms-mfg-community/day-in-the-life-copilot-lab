import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Children, Fragment, createElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { CONFIG_NAMES, REVIEW_NOTE, STRIP_CONDITION, runCommand } from "../../client/src/labs/sims/lab22/catalog-stack.js";
import {
  idlePlan,
  initialCatalog,
  reduceCatalog,
  type CatalogAction,
  type CatalogScene,
} from "../../client/src/labs/sims/lab22/catalog-scene.js";
import type { InitScene } from "../../client/src/labs/sims/lab22/init.js";

/**
 * Lab 22's second step as the manual renders it: what it holds and in what order, the markup of the catalog simulation and the
 * green-exit drill in the states a learner reaches, and the budget a step that leads with an interaction has to keep. The step is
 * imported through Vite, as the lessons are, and rendered the way phase6-rendered.test.ts renders every step body. The two
 * components' state is private to them, so each is drawn from its View with a scene chosen here.
 */

const here = dirname(fileURLToPath(import.meta.url));
const client = resolve(here, "../../client/src");

interface Step {
  key: string;
  body: ReactNode;
}
interface LabsModule {
  labs: { id: string; steps: Step[] }[];
}
type CatalogViewType = (props: { scene: CatalogScene; onAct: (action: CatalogAction) => void }) => JSX.Element;
type GreenExitViewType = (props: { scene: InitScene; onStep: (step: 0 | 1 | 2) => void }) => JSX.Element;

let step: Step;
let CatalogView: CatalogViewType;
let GreenExitView: GreenExitViewType;

beforeAll(async () => {
  const curriculum = await vi.importActual<LabsModule>(resolve(client, "labs/index.ts"));
  step = curriculum.labs.find((lab) => lab.id === "lab22")?.steps.find((s) => s.key === "lab22/catalog") as Step;
  ({ CatalogView } = await vi.importActual<{ CatalogView: CatalogViewType }>(resolve(client, "labs/sims/lab22/Catalog.tsx")));
  ({ GreenExitView } = await vi.importActual<{ GreenExitView: GreenExitViewType }>(resolve(client, "labs/sims/lab22/GreenExit.tsx")));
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
  const closed = html.replace(/<details\b[^>]*>\s*<summary>([\s\S]*?)<\/summary>[\s\S]*?<\/details>/g, " $1 ");
  return plain(closed);
}

const wordCount = (text: string): number => (text === "" ? 0 : text.split(" ").length);
const noop = (): void => undefined;

/** Every element reachable through props.children, as phase6-rendered's walker finds the cards. */
function elements(node: ReactNode): ReactElement<Record<string, unknown>>[] {
  return Children.toArray(node).flatMap((child) => {
    if (!isValidElement<Record<string, unknown>>(child)) return [];
    return [child, ...elements(child.props.children as ReactNode)];
  });
}

const catalogHtml = (scene: CatalogScene): string => renderToStaticMarkup(createElement(CatalogView, { scene, onAct: noop }));
const greenHtml = (stage: 0 | 1 | 2 | 3): string => renderToStaticMarkup(createElement(GreenExitView, { scene: { stage }, onStep: noop }));
const play = (...actions: readonly CatalogAction[]): CatalogScene => actions.reduce(reduceCatalog, initialCatalog);
const config = (name: (typeof CONFIG_NAMES)[number]): CatalogAction => ({ type: "config", config: name });
const run = (command: "search" | "install"): CatalogAction => ({ type: "run", command });

/** Every button of a markup string: its text, its aria-pressed and its aria-disabled, in document order. */
const buttons = (html: string): { text: string; pressed: string | undefined; disabled: string | undefined; type: string | undefined }[] =>
  [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)].map((match) => ({
    text: plain(match[2] ?? ""),
    pressed: /aria-pressed="(true|false)"/.exec(match[1] ?? "")?.[1],
    disabled: /aria-disabled="(true|false)"/.exec(match[1] ?? "")?.[1],
    type: /type="(\w+)"/.exec(match[1] ?? "")?.[1],
  }));

describe("what the step holds, in order", () => {
  const html = (): string => htmlOf(step.body);
  const at = (needle: string): number => html().indexOf(needle);

  it("order.theGreenExitFrame.comesBeforeTheCatalogFrame", () => {
    expect(at("Green exit, nothing installed")).toBeGreaterThan(-1);
    expect(at("Green exit, nothing installed")).toBeLessThan(at("Search, lose, restore, refuse"));
  });

  it("order.theQuiz.comesAfterBothSimulationsAndBeforeTheReferenceDrawer", () => {
    expect(at("Search, lose, restore, refuse")).toBeLessThan(at('<div class="quiz">'));
    expect(at('<div class="quiz">')).toBeLessThan(at('class="kit-drawer"'));
  });

  it("frames.theStep.holdsExactlyTwoSimulationFrames", () => {
    expect((html().match(/class="sim-frame"/g) ?? []).length).toBe(2);
  });

  it("frames.aQuizStep.completesByItsQuizSoNoFrameSaysItSavesProgress", () => {
    expect(html()).not.toContain("only step progress is saved in this browser");
    expect(html()).toContain("nothing is installed, sent to GitHub or saved");
  });

  it("frames.eachFrame.isBadgedSimulated", () => {
    expect((html().match(/badge sim/g) ?? []).length).toBe(2);
  });

  it("bench.aStepWithNoCardsOrCommand.holdsNoBenchDrawerNoCmdAndNoFileCard", () => {
    const all = elements(step.body);

    expect(html()).not.toContain("bench-drawer");
    expect(all.filter((element) => Array.isArray(element.props.lines))).toEqual([]);
    expect(all.filter((element) => typeof element.props.path === "string")).toEqual([]);
  });

  it("drawer.theStep.holdsExactlyOneAndItIsClosed", () => {
    const drawers = html().match(/<details\b[^>]*>/g) ?? [];

    expect(drawers).toEqual(['<details class="kit-drawer">']);
  });
});

describe("the quiz predicts what the simulation shows", () => {
  const quiz = (): ReactElement<Record<string, unknown>> => {
    const found = elements(step.body).find((element) => typeof element.props.stepKey === "string");
    if (!found) throw new Error("the step has no Quiz");
    return found;
  };

  it("quiz.theQuiz.isBoundToTheStepAndAsksForAPrediction", () => {
    expect(quiz().props.stepKey).toBe("lab22/catalog");
    expect(String(quiz().props.question)).toMatch(/^Predict: /);
  });

  it("quiz.theAnswer.isTheNotFoundOutcomeTheSimulationShowsUnderAnOrgOnlyFile", () => {
    const options = quiz().props.options as string[];
    const right = options[quiz().props.correct as number] ?? "";

    expect(right).toMatch(/^Not found: /);
    expect(runCommand("org", "install").outcome).toBe("not-found");
  });

  it("quiz.theCorrectIndex.isNotTheOneEveryOtherQuizUses", () => {
    expect(quiz().props.correct).not.toBe(1);
  });

  it("quiz.theOptions.areThreeAndTheirLengthsAreBalanced", () => {
    const options = quiz().props.options as string[];
    const right = options[quiz().props.correct as number]?.length ?? 0;
    const longest = Math.max(...options.filter((_, i) => i !== quiz().props.correct).map((option) => option.length));

    expect(options).toHaveLength(3);
    expect(right * 100).toBeLessThanOrEqual(longest * 115);
  });

  it("quiz.theExplanation.saysTheFileReplacesTheBuiltInsSoCommunityIsGone", () => {
    expect(String(quiz().props.explain)).toMatch(/replaces the built-ins.*community is gone.*not found/);
  });
});

describe("the reference drawer", () => {
  const drawer = (): string => /<details class="kit-drawer">([\s\S]*?)<\/details>/.exec(htmlOf(step.body))?.[1] ?? "";

  it("drawer.theSummary.namesTheTrapsAndTheFiles", () => {
    expect(drawer()).toContain("Reference: traps, files");
  });

  it("drawer.theFixtureFiles.areShownWhole", () => {
    expect(drawer()).toContain("labs/fixtures/lab22/preset-catalogs.yml");
    expect(drawer()).toContain("labs/fixtures/lab22/catalog.json");
    expect(drawer()).toContain("FIRST MATCH WINS, AND THE LAYERS DO NOT MERGE");
  });

  it("drawer.theSampleId.isSaidToBeIllustrative", () => {
    expect(plain(drawer())).toContain("community-governance is the lab figure's example ID, not an entry in the real community catalog");
  });

  it("drawer.theReviewNote.isSaidToBeTheLabsAndNotSpecKits", () => {
    expect(plain(drawer())).toContain("The review note under it is the lab's, from §22.6 and its figure, not Spec Kit's.");
  });

  it("drawer.theFourTrapsOfTheEarlierStep.areKept", () => {
    const text = plain(drawer());

    expect(["Surface layout split", "--preset does not take a URL", "Catalog config replaces defaults", "specify preset resolve takes a template name"].filter((trap) => !text.includes(trap))).toEqual([]);
  });
});

describe("the catalog simulation's markup", () => {
  it("catalog.theFirstView.pressesOnlyTheBuiltIns", () => {
    expect(buttons(catalogHtml(initialCatalog)).filter((b) => b.pressed === "true").map((b) => b.text)).toEqual(["Use built-ins"]);
  });

  it("catalog.theControls.areTheThreeConfigsThenTheTwoCommands", () => {
    expect(buttons(catalogHtml(initialCatalog)).map((b) => b.text)).toEqual([
      "Use built-ins",
      "Apply org-only config",
      "Re-declare community",
      "Search governance",
      "Install by ID",
    ]);
  });

  it("catalog.theConfigChoices.areTogglesAndTheCommandsAreNot", () => {
    expect(buttons(catalogHtml(initialCatalog)).map((b) => b.pressed !== undefined)).toEqual([true, true, true, false, false]);
  });

  it("catalog.everyButton.isATypeButtonSoItNeverSubmitsAForm", () => {
    expect(buttons(catalogHtml(initialCatalog)).filter((b) => b.type !== "button")).toEqual([]);
  });

  it("catalog.eachGroup.hasANameAndTheStripIsLabelledByAnElementThatExists", () => {
    const html = catalogHtml(initialCatalog);
    const groups = [...html.matchAll(/<div[^>]*role="group"[^>]*>/g)].map((m) => m[0]);
    const stripLabel = /<ol[^>]*aria-labelledby="([^"]+)"/.exec(html)?.[1] ?? "";

    expect(groups.map((group) => /aria-label="([^"]+)"/.exec(group)?.[1])).toEqual(["Project config", "Commands"]);
    expect(html).toContain(`id="${stripLabel}"`);
  });

  it("catalog.theStrip.hasTheFourSourcesInOrderWithTheBuiltInsActive", () => {
    const items = [...catalogHtml(initialCatalog).matchAll(/<li data-layer="(\w+)" data-state="(\w+)"/g)].map((m) => `${m[1]}:${m[2]}`);

    expect(items).toEqual(["env:absent", "project:absent", "user:absent", "builtin:active"]);
  });

  it("catalog.theStrip.saysTheFirstExistingSourceWins", () => {
    expect(plain(catalogHtml(initialCatalog))).toContain("First existing wins");
  });

  it("catalog.theStrip.saysWhichFilesCountOnceAProjectFileIsInForceAndIsDescribedByIt", () => {
    for (const name of ["org", "redeclared"] as const) {
      const html = catalogHtml(play(config(name)));
      const describedBy = /<ol[^>]*aria-describedby="([^"]+)"/.exec(html)?.[1] ?? "";

      expect(plain(html), name).toContain(STRIP_CONDITION);
      expect(html, name).toContain(`<span class="cat-qual" id="${describedBy}"`);
    }
    expect(STRIP_CONDITION).toBe("Only a valid, nonempty catalogs list counts.");
  });

  it("catalog.theStrip.saysNothingAboutWhichFilesCountWhileThereIsNoFile", () => {
    const html = catalogHtml(initialCatalog);

    expect(plain(html)).not.toContain(STRIP_CONDITION);
    expect(html).not.toContain("aria-describedby");
  });

  it("catalog.theFirstView.givesTheMovesAfterTheFirstSearchAndOnlyUntilACommandPrints", () => {
    const plan = idlePlan("builtin") ?? "";

    expect(plan).toBe("Next, before the quiz: Apply org-only config and try Install by ID, then Re-declare community and read the rerun of that same install.");
    expect(plain(catalogHtml(initialCatalog))).toContain(plan);
    expect(buttons(catalogHtml(initialCatalog)).map((b) => b.text).filter((label) => plan.includes(label)).sort()).toEqual([
      "Apply org-only config",
      "Install by ID",
      "Re-declare community",
    ]);
    for (const scene of [play(run("search")), play(run("install")), play(config("org")), play(config("redeclared"))]) {
      expect(catalogHtml(scene)).not.toContain('data-cat="plan"');
    }
  });

  it("catalog.theFirstView.showsTheBuiltInStackAsNotAFileAndCuesSearchingBuiltInsFirst", () => {
    const html = catalogHtml(initialCatalog);

    expect(html).toContain("Using built-in default catalog stack.");
    expect(html).toContain('data-cat="builtins"');
    expect([html.includes('data-cat="yaml"'), html.includes('data-outcome="idle"')]).toEqual([false, true]);
    expect(plain(html)).toContain("Search governance on built-ins first.");
  });

  it("catalog.theInstalledPresets.areListedAndNotSaidToBeUnchangedBeforeAnInstall", () => {
    const html = catalogHtml(initialCatalog);

    expect(html).toContain('data-ids="contoso-sdd v1.0.0"');
    expect(html).not.toContain("unchanged");
  });

  it("catalog.theOrgOnlyFile.showsTheHeaderAndTheOrgEntryAndNoCommunityLine", () => {
    const html = catalogHtml(play(config("org")));

    expect([(html.match(/class="cat-yline"/g) ?? []).length, html.includes('data-entry="community"')]).toEqual([6, false]);
    expect(html).toContain("Config: .specify/preset-catalogs.yml");
  });

  it("catalog.theRedeclaredFile.marksTheFiveCommunityLinesAsAdded", () => {
    const html = catalogHtml(play(config("redeclared")));

    expect((html.match(/data-entry="community"/g) ?? []).length).toBe(5);
    expect(html).toContain("install_allowed: false");
  });

  it("catalog.aFoundSearch.showsTheSampleAsADiscoveryOnlyRowAndSaysItIsIllustrative", () => {
    const html = catalogHtml(play(run("search")));

    expect(html).toContain('data-cat="hit" data-id="community-governance"');
    expect(plain(html)).toContain("community catalog discovery only");
    expect(plain(html)).toContain("Illustrative sample");
    expect(html).toContain('data-outcome="found"');
  });

  it("catalog.aSearchUnderTheOrgOnlyFile.printsTheNoResultsLineRerunLabelAndReplacementNote", () => {
    const html = catalogHtml(play(run("search"), config("org")));
    const text = plain(html);

    expect(html).toContain('data-cat="rerun"');
    expect(text).toContain("Search rerun: the project file replaces the built-ins.");
    expect(text).toContain("No presets found matching your criteria.");
    expect(text).toContain("Project file replaces built-ins (no community); contoso-approved's URL is illustrative and unreachable.");
  });

  it("catalog.aRefusedInstall.printsBothRefusalLinesExitOneAndLabelsTheSeparateSampleProject", () => {
    const html = catalogHtml(play(config("redeclared"), run("install")));
    const text = plain(html);

    expect(text).toContain("Error: Preset 'community-governance' is from the 'community' catalog which is discovery-only (install not allowed).");
    expect(text).toContain("Add the catalog with --install-allowed or install from the preset's repository directly with --from.");
    expect(html).toContain('data-exit="1"');
    expect(text).toContain("Separate sample project: contoso-sdd v1.0.0 already present (unchanged)");
    expect(text).not.toContain("§22.4");
  });

  it("catalog.anInstallUnderTheOrgOnlyFile.printsNotFoundAndNotARefusal", () => {
    const text = plain(catalogHtml(play(config("org"), run("install"))));

    expect(text).toContain("Error: Preset 'community-governance' not found in catalog");
    expect(text).not.toContain("discovery-only");
  });

  it("catalog.aRefusedInstall.printsTheReviewNoteAsTheSimulationsOwnSentence", () => {
    const html = catalogHtml(play(config("redeclared"), run("install")));
    const note = /<div class="cat-note" data-cat="note">([^<]*)<\/div>/.exec(html)?.[1] ?? "";

    expect(plain(note)).toBe(REVIEW_NOTE);
  });

  it("catalog.theReviewNote.comesAfterTheExitCodeAndBeforeTheInstalledLine", () => {
    const html = catalogHtml(play(config("redeclared"), run("install")));
    const at = (marker: string): number => html.indexOf(marker);

    expect(at('data-cat="exit"')).toBeLessThan(at('data-cat="note"'));
    expect(at('data-cat="note"')).toBeLessThan(at('data-cat="installed"'));
  });

  it.each(CONFIG_NAMES.flatMap((name) => (["search", "install"] as const).map((command) => [name, command] as const)))(
    "catalog.%s.%s.printsTheReviewNoteWhenRefusedAndOnlyThen",
    (name, command) => {
      const refused = runCommand(name, command).outcome === "refused";

      expect(plain(catalogHtml(play(config(name), run(command)))).includes(REVIEW_NOTE)).toBe(refused);
    },
  );

  it.each(CONFIG_NAMES.flatMap((name) => (["search", "install"] as const).map((command) => [name, command] as const)))(
    "catalog.%s.%s.neverShowsAnInstallSuccess",
    (name, command) => {
      expect(plain(catalogHtml(play(config(name), run(command))))).not.toMatch(/✓|successfully|downloaded/i);
      expect(runCommand(name, command).rows.every((row) => row.tone !== "ok")).toBe(true);
    },
  );
});

describe("the green-exit drill's markup", () => {
  it("greenExit.theFirstView.hasOnlyRunInitReachable", () => {
    expect(buttons(greenHtml(0)).map((b) => [b.text, b.disabled])).toEqual([
      ["Run init", "false"],
      ["Check installed presets", "true"],
      ["Show correct archive command", "true"],
    ]);
  });

  it("greenExit.theFirstView.marksTheFirstStepAsCurrentAndShowsNoOutput", () => {
    const html = greenHtml(0);

    expect(html).toMatch(/<li data-state="next" aria-current="step"><button/);
    expect(html).not.toContain("cat-blk");
  });

  it("greenExit.everyButton.isATypeButton", () => {
    expect(buttons(greenHtml(2)).filter((b) => b.type !== "button")).toEqual([]);
  });

  it("greenExit.afterRunInit.showsTheLabsCommandTheWarningProjectReadyAndExitZero", () => {
    const html = greenHtml(1);
    const text = plain(html);

    expect(text).toContain("$ specify init demo --integration copilot --preset https://example.com/preset.zip");
    expect(text).toContain("Warning: Preset 'https://example.com/preset.zip' not found in catalog. Skipping.");
    expect(text).toContain("Project ready.");
    expect(html).toContain('data-exit="0"');
  });

  it("greenExit.afterCheckInstalledPresets.showsNoPresetsNextToTheGreenExit", () => {
    const html = greenHtml(2);

    expect(plain(html)).toContain("demo$ specify preset list No presets installed.");
    expect(plain(html)).toContain("Project created; no preset installed.");
    expect(html).toContain('data-block="init"');
    expect(html).toContain('data-block="list"');
  });

  it("greenExit.theFinalView.namesDemoAsTheTargetAndUsesPresetAddFromNotInitPreset", () => {
    const html = greenHtml(3);
    const text = plain(html);

    expect(text).toContain("Inside demo/, after init (not run):");
    expect(text).toContain("$ cd demo");
    expect(text).toContain("$ specify preset add --from https://example.com/preset.zip");
    expect(text).toContain("init --preset never takes a URL.");
  });

  it("greenExit.theRepair.isNotRunSoItShowsNoExitCodeAndFetchesNothing", () => {
    const html = greenHtml(3);
    const repair = html.slice(html.indexOf('data-block="repair"'));

    expect(repair).not.toContain("data-exit");
    expect(plain(repair)).toContain("Nothing is fetched or installed");
  });

  it("greenExit.everyStage.hasExactlyOneGreenRowAndItIsProjectReady", () => {
    const green = [...greenHtml(3).matchAll(/<div class="cat-row" data-tone="ok">([^<]*)</g)].map((m) => m[1]);

    expect(green).toEqual(["Project ready."]);
  });
});

describe("the step leads with the interaction", () => {
  const words = (): number => wordCount(visibleText(htmlOf(step.body)));
  const catalogWords = (scene: CatalogScene): number => wordCount(visibleText(catalogHtml(scene)));
  const greenWords = (stage: 0 | 1 | 2 | 3): number => wordCount(visibleText(greenHtml(stage)));

  it("words.theFirstView.staysWithinTheBudget", () => {
    expect(words(), `the step shows ${words()} words before anything is opened`).toBeLessThanOrEqual(250);
  });

  it("words.theBusiestStateOfBothSimulationsAndTheRightAnswerExplained.staysWithinTheBudget", () => {
    const busiestCatalog = Math.max(
      ...CONFIG_NAMES.flatMap((name) =>
        (["search", "install"] as const).flatMap((command) => [
          catalogWords(play(config(name), run(command))),
          catalogWords(play(run(command), config(name))),
        ]),
      ),
    );
    const explain = elements(step.body).find((element) => typeof element.props.stepKey === "string")?.props.explain;
    const explained = wordCount(`✓ Right. ${String(explain)}`);

    const worst = words() - catalogWords(initialCatalog) - greenWords(0) + busiestCatalog + greenWords(3) + explained;

    expect(worst, `the busiest state of the step shows ${worst} words`).toBeLessThanOrEqual(250);
  });

  it("words.theBuiltInsRerunOfTheInstallWithTheRightAnswerExplained.staysWithinTheBudget", () => {
    // The state the estimator above does not reach: the install read on the org-only file, then again once the built-ins are back,
    // where their listing is on screen. It is the busiest the step gets, and it sits on the cap.
    const rerun = catalogWords(play(config("org"), run("install"), config("builtin")));
    const explain = elements(step.body).find((element) => typeof element.props.stepKey === "string")?.props.explain;
    const worst = words() - catalogWords(initialCatalog) - greenWords(0) + rerun + greenWords(3) + wordCount(`✓ Right. ${String(explain)}`);

    expect(worst, `the built-ins rerun shows ${worst} words`).toBeLessThanOrEqual(250);
  });

  it("words.theBudgetCounter.isLive", () => {
    const html = "<p>one two</p><details class=\"kit-drawer\"><summary>Open it</summary><p>hidden words here</p></details>";

    expect(wordCount(visibleText(html))).toBe(4);
  });
});
