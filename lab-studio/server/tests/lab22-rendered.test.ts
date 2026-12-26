import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Children, Fragment, createElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { initialScene, reduce, type Action, type Scene } from "../../client/src/labs/sims/lab22/scene.js";

/**
 * Lab 22's first step as the manual renders it: what it holds, in what order, the copy that tells a learner the truth about the
 * optional bench, and the budget a step that leads with an interaction has to keep. The step is imported through Vite, as the
 * lessons are, and rendered the way phase6-rendered.test.ts renders every step body.
 */

const here = dirname(fileURLToPath(import.meta.url));
const client = resolve(here, "../../client/src");
const SIMS = join(client, "labs/sims/lab22");

interface Step {
  key: string;
  title: string;
  kind: string;
  verifyId?: string;
  quiz?: boolean;
  simCompletes?: boolean;
  body: ReactNode;
}
interface LabsModule {
  labs: { id: string; steps: Step[] }[];
}
interface KitModule {
  TRACK5_FIGURES: { lab22: { src: string; stillSrc: string; title: string; description: string } };
}

let preset: Step;
let catalog: Step;
let kit: KitModule;

beforeAll(async () => {
  const curriculum = await vi.importActual<LabsModule>(resolve(client, "labs/index.ts"));
  kit = await vi.importActual<KitModule>(resolve(client, "labs/kit/index.ts"));
  const steps = curriculum.labs.find((lab) => lab.id === "lab22")?.steps ?? [];
  preset = steps.find((step) => step.key === "lab22/preset") as Step;
  catalog = steps.find((step) => step.key === "lab22/catalog") as Step;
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

/** The step as a learner sees it before opening anything: no privilege note, and each closed drawer reduced to its summary. */
function visibleText(html: string): string {
  const withoutNote = html.replace(/^<div class="note">[\s\S]*?<\/div>/, " ");
  const closed = withoutNote.replace(/<details\b[^>]*>\s*<summary>([\s\S]*?)<\/summary>[\s\S]*?<\/details>/g, " $1 ");
  return plain(closed);
}

const wordCount = (text: string): number => (text === "" ? 0 : text.split(" ").length);

/** Every element reachable through props.children, as phase6-rendered's walker finds the cards. */
function elements(node: ReactNode): ReactElement<Record<string, unknown>>[] {
  return Children.toArray(node).flatMap((child) => {
    if (!isValidElement<Record<string, unknown>>(child)) return [];
    return [child, ...elements(child.props.children as ReactNode)];
  });
}

describe("lab22/preset is a simulation step with an optional bench", () => {
  it("step.kind.isSim", () => {
    expect(preset.kind).toBe("sim");
  });

  it("step.completion.isTheSimulationSoItIsFlaggedAndKeepsItsVerifyIdForTheBench", () => {
    expect({ simCompletes: preset.simCompletes, verifyId: preset.verifyId, quiz: Boolean(preset.quiz) }).toEqual({
      simCompletes: true,
      verifyId: "lab22/preset",
      quiz: false,
    });
  });

  it("step.title.namesTheDrill", () => {
    expect(preset.title).toBe("Resolve, break and repair a preset");
  });

  it("step.catalogStep.isASimulationStepThatStillCompletesByItsQuizAlone", () => {
    expect({
      key: catalog.key,
      kind: catalog.kind,
      quiz: catalog.quiz,
      title: catalog.title,
      verifyId: catalog.verifyId,
      simCompletes: catalog.simCompletes,
    }).toEqual({
      key: "lab22/catalog",
      kind: "sim",
      quiz: true,
      title: "Catch the green exit and govern discovery",
      verifyId: undefined,
      simCompletes: undefined,
    });
  });
});

describe("what the step holds, in order", () => {
  const html = (): string => htmlOf(preset.body);
  const at = (needle: string): number => html().indexOf(needle);

  it("order.thePrivilegeNote.leads", () => {
    expect(html().startsWith('<div class="note"><strong>Privilege and admin boundary.</strong>')).toBe(true);
  });

  it("order.theFigure.comesAfterTheNoteAndBeforeTheSimulation", () => {
    expect(at("</div>") < at('<figure class="kit-figure">') && at('<figure class="kit-figure">') < at('<section class="sim-frame"')).toBe(true);
  });

  it("order.theLead.isSetApartFromTheFigureCaptionSoTheWordCounterDoesNotJoinTheirWords", () => {
    // The counters read textContent, which puts no gap between adjacent elements: without this space the lead's last word and the
    // caption's first are counted as one.
    expect(html()).toMatch(/<p class="step-lead">[\s\S]*?<\/p> <figure class="kit-figure">/);
  });

  it("reference.theTieBreakBetweenPresets.isKeptInTheClosedDrawer", () => {
    const drawer = /<details class="kit-drawer">([\s\S]*?)<\/details>/.exec(html())?.[1] ?? "";

    expect(drawer).toContain("Priority defaults to <code>10</code>; lower numbers win, and ties break alphabetically by preset id.");
  });

  it("order.theReferenceDrawer.comesAfterTheSimulationAndBeforeTheBench", () => {
    const reference = at("Reference: the four layers and the four strategies");

    expect(at('<section class="sim-frame"') < reference && reference < at('class="kit-drawer bench-drawer"')).toBe(true);
  });

  it("order.theBenchDrawer.isLastAndHoldsBothCardsAndTheCmd", () => {
    const bench = html().slice(at('class="kit-drawer bench-drawer"'));

    expect([bench.includes("preset.yml"), bench.includes("plan-template.md"), bench.includes("Run it ▸")]).toEqual([true, true, true]);
  });

  it("order.theCardsAndTheCmd.areNotOutsideTheBenchDrawer", () => {
    const beforeBench = html().slice(0, at('class="kit-drawer bench-drawer"'));

    expect(["Insert for me ▸", "Run it ▸"].filter((label) => beforeBench.includes(label))).toEqual([]);
  });

  it("simFrame.aStepThatCompletesInTheBrowser.saysOnlyProgressIsSaved", () => {
    expect(html()).toContain("only step progress is saved in this browser");
  });

  it("simFrame.theFrame.isTheOnlyOneInTheStep", () => {
    expect((html().match(/class="sim-frame"/g) ?? []).length).toBe(1);
  });

  it("benchDrawer.theStep.holdsExactlyOne", () => {
    expect((html().match(/class="kit-drawer bench-drawer"/g) ?? []).length).toBe(1);
  });

  it("cmd.theStep.holdsExactlyOneWithTheLinesTheTablesPin", () => {
    const cmds = elements(preset.body).filter((element) => Array.isArray(element.props.lines));

    expect(cmds.map((cmd) => cmd.props.lines)).toEqual([
      [
        "specify preset list",
        "specify preset resolve plan-template",
        "specify preset catalog list",
        "specify bundle validate --path ../labs/fixtures/lab22/contoso-sdd-bundle --offline",
      ],
    ]);
  });
});

describe("the figure", () => {
  it("figure.theStep.usesTheLab22CaptureWithEnlargeAndATextDescription", () => {
    const html = htmlOf(preset.body);

    expect([html.includes(kit.TRACK5_FIGURES.lab22.stillSrc), html.includes("Enlarge ⤢"), html.includes("Text description")]).toEqual([
      true,
      true,
      true,
    ]);
  });

  it("figure.theStep.showsTheStillCaptureAloneWithEnlargeAsItsOnlyButtonAndNoMotionControl", () => {
    const { src, stillSrc } = kit.TRACK5_FIGURES.lab22;
    const figure = /<figure class="kit-figure">[\s\S]*?<\/figure>/.exec(htmlOf(preset.body))?.[0] ?? "";

    expect(figure, "the step holds the kit's Figure").not.toBe("");
    expect(figure).toContain(`<img src="${stillSrc}"`);
    expect(figure, "the animated copy is not in the page").not.toContain(src);
    expect(figure.match(/<button /g), "Enlarge is the only button in the figure").toHaveLength(1);
    expect(figure).not.toMatch(/Play animation|Pause animation|Reduced motion|kit-figure-motion/);
  });

  it("figure.theCaption.namesThePanelsTheCaptureHas", () => {
    const caption = /<figcaption><span class="kit-figure-cap">([\s\S]*?)<\/span>/.exec(htmlOf(preset.body))?.[1] ?? "";

    expect(["resolution stack", "catalog governance", "bundle validation"].filter((panel) => !caption.includes(panel))).toEqual([]);
  });

  it("figure.theCaption.namesTheSameThreePanelsAsTheCapturesOwnTitle", () => {
    const { title } = kit.TRACK5_FIGURES.lab22;

    expect(["resolution stack", "catalog governance", "bundle validation"].filter((panel) => !title.includes(panel))).toEqual([]);
  });
});

describe("what the privilege note tells a signed-out learner", () => {
  const note = (): string => plain(/^<div class="note">([\s\S]*?)<\/div>/.exec(htmlOf(preset.body))?.[1] ?? "");

  it("note.theBrowserSimulation.isSaidToExploreResolutionAndCatalogBehavior", () => {
    expect(note()).toContain("This browser simulation explores resolution and catalog behavior;");
  });

  it("note.authoringTheFilesAndTheSimulatedBundleValidation.belongToTheOptionalBenchAndNotTheSimulation", () => {
    expect(note()).toContain("authoring the files and the simulated bundle validation belong to the optional workspace practice");
    expect(note()).not.toContain("Here they run in a browser simulation");
  });
});

describe("what the bench copy tells a learner", () => {
  const text = (): string => plain(htmlOf(preset.body));

  it.each([
    ["Verify is described as a two-file check", "two-file check"],
    ["the way back from a broken wrapper is kept", "Insert the card again"],
    ["the warnings print with the chain on the bench", "the chain stays, and the warnings print with it"],
    ["the bundle check says it prints notices before the valid line", "two notices before the valid line"],
  ])("benchCopy.%s", (_what, phrase) => {
    expect(text()).toContain(phrase);
  });

  it("benchCopy.verify.isNotSaidToCheckTheComposedOutputOrTheThreeStrategies", () => {
    const sentence = /Verify, below the step, is[^.]*\.[^.]*\./.exec(text())?.[0] ?? "";

    expect(sentence).toContain("never reads the composed output");
  });
});

describe("the explorer's markup", () => {
  let explorer: string;

  beforeAll(async () => {
    const { Composition } = await vi.importActual<{ Composition: () => JSX.Element }>(
      resolve(client, "labs/sims/lab22/Composition.tsx"),
    );
    explorer = renderToStaticMarkup(createElement(Composition));
  });

  /** Every button of the explorer: its text and its aria-pressed, in document order. */
  const buttons = (): { text: string; pressed: string | undefined }[] =>
    [...explorer.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)].map((match) => ({
      text: plain(match[2] ?? ""),
      pressed: /aria-pressed="(true|false)"/.exec(match[1] ?? "")?.[1],
    }));

  it("explorer.theFirstView.putsPlanTemplateAndTheFixturePresetOn", () => {
    expect(buttons().filter((b) => b.pressed === "true").map((b) => b.text)).toEqual(["plan-template", "Fixture preset"]);
  });

  it("explorer.theChoices.areTheTemplatesTheLayersAndNoStrategyYet", () => {
    expect(buttons().filter((b) => b.pressed !== undefined).map((b) => b.text)).toEqual([
      "spec-template",
      "plan-template",
      "tasks-template",
      "Fixture preset",
      "Illustrative extension",
      "Project override",
    ]);
  });

  it("explorer.theLayerHint.statesThePerTemplateRuleAndCuesOneComparisonAndNotTheTieBreak", () => {
    const text = plain(explorer);

    expect(text).toContain(
      "A preset supplies defaults; each template resolves independently. Turn Project override on for plan-template, check spec-template is unchanged, then turn it off before the drill.",
    );
    expect(text).not.toContain("tie goes to the first id alphabetically");
  });

  it("explorer.theDrillMoves.areThreePlainButtonsThatAreNotToggles", () => {
    expect(buttons().filter((b) => b.pressed === undefined).map((b) => b.text)).toEqual([
      "Edit source wrapper",
      "Restore source wrapper",
      "Reinstall",
    ]);
  });

  it("explorer.everyButton.isATypeButtonSoItNeverSubmitsAForm", () => {
    const all = [...explorer.matchAll(/<button\b([^>]*)>/g)].map((match) => match[1] ?? "");

    expect(all.filter((attrs) => !/type="button"/.test(attrs))).toEqual([]);
  });

  it("explorer.eachGroupOfChoices.isLabelledByAnElementThatExists", () => {
    const groups = [...explorer.matchAll(/<div[^>]*role="group"[^>]*>/g)].map((match) => match[0]);
    const unlabelled = groups.filter((group) => {
      const id = /aria-labelledby="([^"]+)"/.exec(group)?.[1];
      const label = /aria-label="[^"]+"/.test(group);
      return !label && !(id && explorer.includes(`id="${id}"`));
    });

    expect({ groups: groups.length, unlabelled }).toEqual({ groups: 3, unlabelled: [] });
  });

  it("explorer.theDrillProgress.marksTheNextStepAsCurrent", () => {
    expect(explorer.match(/<li data-state="next" aria-current="step">([^<]*)</)?.[1]).toBe("Edit the source wrapper");
  });

  it("explorer.theResult.hasTheSeparatePiecesTheAcceptanceTestsReadByName", () => {
    expect(
      ["top-layer", "chain", "preview", "order", "drill", "drill-steps"].filter((hook) => !explorer.includes(`data-comp="${hook}"`)),
    ).toEqual([]);
  });

  it("explorer.theFirstView.hasNoWarningsAndAComposedPreview", () => {
    expect([explorer.includes('data-comp="warnings"'), explorer.includes('data-state="composed"')]).toEqual([false, true]);
  });

  it("explorer.theRepairedMessage.isNotShownBeforeTheDrillIsDone", () => {
    expect(explorer.includes("Repaired")).toBe(false);
  });
});

describe("the drill panel when nothing shows the break", () => {
  type Panel = (props: {
    scene: Scene;
    onAct: (action: Action) => void;
    onInspectResult?: () => void;
    onShowPlanLayers?: () => void;
  }) => JSX.Element;
  let panel: (scene: Scene, onInspectResult?: () => void, onShowPlanLayers?: () => void) => string;

  beforeAll(async () => {
    const { DrillPanel } = await vi.importActual<{ DrillPanel: Panel }>(resolve(client, "labs/sims/lab22/DrillPanel.tsx"));
    panel = (scene, onInspectResult, onShowPlanLayers) =>
      renderToStaticMarkup(createElement(DrillPanel, { scene, onAct: () => undefined, onInspectResult, onShowPlanLayers }));
  });

  const PRESET: Action = { type: "toggle", layer: "preset" };
  const OVERRIDE: Action = { type: "toggle", layer: "override" };
  const EDIT: Action = { type: "edit-source" };
  const RESTORE: Action = { type: "restore-source" };
  const REINSTALL: Action = { type: "reinstall" };
  const play = (...actions: readonly Action[]): Scene => actions.reduce(reduce, initialScene);

  it.each<[string, Action]>([
    ["thePresetSwitchedOff", PRESET],
    ["aProjectOverrideOn", OVERRIDE],
  ])("hint.%s.explainsWhyTheBrokenReinstallShowsNothingAndOffersShowPlanLayers", (_name, hide) => {
    const html = panel(play(hide, EDIT, REINSTALL), () => undefined, () => undefined);
    const text = plain(html);

    expect(text).toContain("Plan-template is not reading the broken wrapper. Turn Fixture preset on and Project override off.");
    expect(text).toContain("Show plan layers ↑");
    expect(html.match(/<li data-state="next" aria-current="step">([^<]*)</)?.[1]).toBe("Show the break on plan-template");
    expect(html).not.toContain('data-comp="drill-broken"');
    expect(html).not.toContain('data-comp="drill-repair-hidden"');
  });

  it.each<[string, Action]>([
    ["thePresetSwitchedOff", PRESET],
    ["aProjectOverrideOn", OVERRIDE],
  ])("repairHidden.%s.promptsToRevealTheRepairedPlanBeforeCompleting", (_name, hide) => {
    const html = panel(play(EDIT, REINSTALL, hide, RESTORE, REINSTALL), () => undefined, () => undefined);
    const text = plain(html);

    expect(html).toContain('data-comp="drill-repair-hidden"');
    expect(text).toContain("Wrapper repaired, but plan-template is not reading it. Turn Fixture preset on and Project override off.");
    expect(text).toContain("Show plan layers ↑");
    expect(html.match(/<li data-state="next" aria-current="step">([^<]*)</)?.[1]).toBe("Show the repaired plan");
    expect(html).not.toContain('data-comp="drill-done"');
  });

  it("brokenCue.whenTheBreakIsVisible.showsTheInlineSummaryAndInspectJump", () => {
    const html = panel(play(EDIT, REINSTALL), () => undefined);

    expect(html).toContain('data-comp="drill-broken"');
    expect(plain(html)).toContain("Same chain. Two warnings. No composed output.");
    expect(plain(html)).toContain("Inspect result ↑");
    expect(html.match(/<li data-state="next" aria-current="step">([^<]*)</)?.[1]).toBe(
      "Inspect the result, then restore the token",
    );
    expect(html).not.toContain('data-comp="drill-hidden"');
  });

  it("hint.theFirstView.hasNone", () => {
    expect(panel(initialScene)).not.toContain('data-comp="drill-hidden"');
  });

  it("hint.aSourceEditAlone.hasNoneBecauseTheInstalledCopyIsStillGood", () => {
    expect(panel(play(PRESET, EDIT))).not.toContain('data-comp="drill-hidden"');
  });

  it("hint.aBreakOnScreen.hasNoneBecauseTheWarningsSayItAll", () => {
    expect(panel(play(EDIT, REINSTALL))).not.toContain('data-comp="drill-hidden"');
  });

  it("hint.onceTheWrapperIsRepaired.hasNone", () => {
    expect(panel(play(PRESET, EDIT, REINSTALL, RESTORE, REINSTALL))).not.toContain('data-comp="drill-hidden"');
  });

  it("hint.onceTheLayerIsSwitchedBack.hasNone", () => {
    expect(panel(play(PRESET, EDIT, REINSTALL, PRESET))).not.toContain('data-comp="drill-hidden"');
  });

  it("hint.theMarkup.followsTheDrillMovesSoThePressedButtonDoesNotShift", () => {
    const html = panel(play(PRESET, EDIT, REINSTALL));

    expect(html.indexOf('data-comp="drill-hidden"')).toBeGreaterThan(html.lastIndexOf("</button>"));
  });
});

describe("the step leads with the interaction", () => {
  it("words.outsideTheDrawersAndThePrivilegeNote.stayWithinTheBudget", () => {
    const words = wordCount(visibleText(htmlOf(preset.body)));

    expect(words, `the step shows ${words} words before anything is opened`).toBeLessThanOrEqual(250);
  });

  it("words.theBudgetCounter.isLive", () => {
    const html = '<div class="note">a b c</div><p>one two</p><details class="kit-drawer"><summary>Open it</summary><p>hidden words here</p></details>';

    expect(wordCount(visibleText(html))).toBe(4);
  });
});

describe("the simulation's source keeps the studio's rules", () => {
  /** Every source file of the simulation, by path relative to its folder. */
  const sources = (): { file: string; text: string }[] =>
    readdirSync(SIMS, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => {
        const full = join(entry.parentPath, entry.name);
        return { file: relative(SIMS, full).replace(/\\/g, "/"), text: readFileSync(full, "utf8").replace(/\r\n/g, "\n") };
      });
  const code = (text: string): string =>
    text.replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, " ")).replace(/(^|[^:])\/\/.*$/gm, "$1");
  const scripts = (): { file: string; text: string }[] => sources().filter(({ file }) => /\.tsx?$/.test(file));

  it("sources.theFolder.isFoundSoTheScansBelowAreNotAboutNothing", () => {
    expect(sources().map(({ file }) => file)).toEqual(
      expect.arrayContaining(["Composition.tsx", "resolve.ts", "scene.ts", "fixture.ts", "composition.css"]),
    );
  });

  it("sources.everyFile.isUnder400Lines", () => {
    expect(sources().filter(({ text }) => text.split("\n").length > 400).map(({ file }) => file)).toEqual([]);
  });

  it("sources.noFile.takesAPropNamedLikeACardProp", () => {
    const reserved = ["lines", "path", "content", "options", "correct", "stepKey"];
    const offending = scripts().flatMap(({ file, text }) =>
      code(text)
        .split("\n")
        .flatMap((line, i) => {
          const declared = new RegExp(`^\\s*(?:readonly\\s+)?(${reserved.join("|")})\\??\\s*:`).exec(line);
          const passed = new RegExp(`\\s(${reserved.join("|")})=[{"]`).exec(line);
          const name = declared?.[1] ?? passed?.[1];
          return name ? [`${file}:${i + 1} uses the reserved prop name "${name}"`] : [];
        }),
    );

    expect(offending).toEqual([]);
  });

  it("sources.noControl.usesAnExactLabelOfCmdFileCardQuizOrVerify", () => {
    const labels = ["Run it ▸", "Insert for me ▸", "Written ✓", "Verify ▸", "Verify again", "Check answer ▸", "Mark complete ▸", "Send to Copilot ▸"];

    expect(scripts().flatMap(({ file, text }) => labels.filter((label) => code(text).includes(label)).map((label) => `${file}: ${label}`))).toEqual([]);
  });

  it("sources.noMarkup.usesSnippetNoteVerifyCardQuizOrIdgClasses", () => {
    const tokens = scripts().flatMap(({ file, text }) =>
      [...code(text).matchAll(/className=(?:"([^"]*)"|\{`([^`]*)`\}|\{"([^"]*)"\})/g)]
        .flatMap((match) => (match[1] ?? match[2] ?? match[3] ?? "").split(/\s+/))
        .filter((token) => ["snippet", "note", "verify-card", "quiz", "idg"].includes(token) || token.startsWith("idg-"))
        .map((token) => `${file}: ${token}`),
    );

    expect(tokens).toEqual([]);
  });

  it("sources.theStylesheet.neverStylesTheReservedClasses", () => {
    const css = sources().filter(({ file }) => file.endsWith(".css")).map(({ text }) => text).join("\n");

    expect([...css.matchAll(/\.(snippet|note|verify-card|quiz|idg)(?![\w-])/g)].map((match) => match[0])).toEqual([]);
  });

  it("sources.noFile.leavesConsoleOutputBehind", () => {
    expect(scripts().filter(({ text }) => /\bconsole\./.test(code(text))).map(({ file }) => file)).toEqual([]);
  });

  it("sources.noFile.readsTheWindowTheDocumentOrStorageSoTheStepCanBeServerRendered", () => {
    expect(
      scripts().filter(({ text }) => /\b(window|document|localStorage|sessionStorage|matchMedia)\b/.test(code(text))).map(({ file }) => file),
    ).toEqual([]);
  });

  it("sources.noFile.makesARequestOrReachesTheStudiosApi", () => {
    expect(
      scripts()
        .filter(({ text }) => /\bfetch\(|XMLHttpRequest|\/api\/|from "[./]*(\.\.\/)+api"|\.\.\/(\.\.\/)*controller|\.\.\/(\.\.\/)*store/.test(code(text)))
        .map(({ file }) => file),
    ).toEqual([]);
  });

  it("sources.noFile.writesAStepKeyTheLabContentParserWouldCount", () => {
    expect(scripts().filter(({ text }) => /\bkey:\s*"lab\d{2}\//.test(text)).map(({ file }) => file)).toEqual([]);
  });

  it("sources.noFileOutsideTheLabFile.isNamedLabNNTsx", () => {
    expect(sources().filter(({ file }) => /^lab\d+\.tsx$/.test(file.split("/").pop() ?? "")).map(({ file }) => file)).toEqual([]);
  });
});
