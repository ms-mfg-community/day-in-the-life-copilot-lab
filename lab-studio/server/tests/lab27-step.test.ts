import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Children, Fragment, createElement, isValidElement, type ComponentType, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Lab 27's steps as the learner receives them. The first is a simulation that completes the step: a replay player in a kit
 * SimFrame, then the pipeline diagram (kept visible), the reference in drawers and the optional signed-in bench in its one
 * BenchDrawer. These read the real steps through the same module graph the studio builds and render their bodies the way
 * phase6-rendered does, so a step that reached for window or document while rendering fails here.
 */

const here = dirname(fileURLToPath(import.meta.url));
const client = resolve(here, "../../client/src");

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
  content?: string;
  lines?: string[];
  completesStep?: string;
  title?: unknown;
  [key: string]: unknown;
}

interface State {
  caseId: string;
  delivered: number;
  cut: boolean;
  requireCompletion: boolean;
  milestone: string;
}

let lab: Lab;
let PlayerView: ComponentType<{ state: State; act: () => void }>;
let machine: { initialReplay: State; replayReducer: (state: State, action: unknown) => State };

beforeAll(async () => {
  const curriculum = await vi.importActual<{ labs: Lab[]; labIndexById: (id: string) => number }>(resolve(client, "labs/index.ts"));
  lab = curriculum.labs[curriculum.labIndexById("lab27")] as Lab;
  ({ PlayerView } = await vi.importActual<{ PlayerView: typeof PlayerView }>(resolve(client, "labs/sims/lab27/TrajectoryPlayer.tsx")));
  machine = await vi.importActual<typeof machine>(resolve(client, "labs/sims/lab27/replay-state.ts"));
});

const GRADERS = "lab27/graders";
const EVAL_SPEC = "lab27/eval-spec";
const BRIDGE = "lab27/agentevals-otel";

const step = (key: string): Step => {
  const found = lab.steps.find((candidate) => candidate.key === key);
  if (!found) throw new Error(`Lab 27 has no step ${key}`);
  return found;
};

const html = (node: ReactNode): string => renderToStaticMarkup(createElement(Fragment, null, node));

function elements(node: ReactNode): ReactElement<Props>[] {
  return Children.toArray(node).flatMap((child) => {
    if (!isValidElement<Props>(child)) return [];
    return [child, ...elements(child.props.children)];
  });
}

const decode = (markup: string): string =>
  markup.replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

const textOf = (markup: string): string => decode(markup.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();

/** What a reader sees: the text of the markup with every drawer closed down to its summary, counted as a browser's innerText would. */
function visibleWords(markup: string): number {
  const collapsed = markup.replace(/<details[^>]*>\s*<summary>([\s\S]*?)<\/summary>[\s\S]*?<\/details>/g, " $1 ");
  return textOf(collapsed).split(" ").filter(Boolean).length;
}

const wordsIn = (markup: string): number => textOf(markup).split(" ").filter(Boolean).length;

/** The pipeline diagram's own markup: the part of the step its tests keep visible and no author of this step can shorten. */
const diagramOf = (markup: string): string => /<figure class="idg">[\s\S]*?<\/figure>/.exec(markup)?.[0] ?? "";

const frameOf = (markup: string): string => /<section class="sim-frame"[\s\S]*?<\/section>/.exec(markup)?.[0] ?? "";

const stateAfter = (...actions: unknown[]): State => actions.reduce<State>((state, action) => machine.replayReducer(state, action), machine.initialReplay);
const STEP_FORWARD = { type: "step", delta: 1 };
const render = (state: State): string => html(createElement(PlayerView, { state, act: () => undefined }));

describe("lab27/graders is a simulation that completes the step", () => {
  it("step.flags.areASimulationWithAnOptionalBenchVerifier", () => {
    const first = step(GRADERS);

    expect(first).toMatchObject({ kind: "sim", verifyId: GRADERS, simCompletes: true });
    expect(first.quiz).toBeFalsy();
    expect(first.title).toBe("Did the agent call the reviewer?");
  });

  it("body.hasExactlyOneSimFrameBoundToTheStepsOwnKey", () => {
    const frames = elements(step(GRADERS).body).filter((element) => element.props.completesStep !== undefined);

    expect(frames).toHaveLength(1);
    expect(frames[0]?.props.completesStep).toBe(GRADERS);
    expect(frames[0]?.props.title).toBe("Replay one try");
  });

  it("body.leadsWithTheSimulationThenTheDiagramThenTheReferenceThenTheBench", () => {
    const markup = html(step(GRADERS).body);
    const at = (needle: string): number => markup.indexOf(needle);

    expect(at('<section class="sim-frame"')).toBeGreaterThanOrEqual(0);
    expect(at('<figure class="idg">')).toBeGreaterThan(at('<section class="sim-frame"'));
    expect(at("<summary>Rule matches</summary>")).toBeGreaterThan(at('<figure class="idg">'));
    expect(at("<summary>Grader</summary>")).toBeGreaterThan(at("<summary>Rule matches</summary>"));
    expect(at("Why this matters")).toBeGreaterThan(at("<summary>Grader</summary>"));
    expect(at('class="kit-drawer bench-drawer"')).toBeGreaterThan(at("Why this matters"));
  });

  it("body.theSimulationIsTheFirstThingInTheStepSoItIsInTheFirstViewport", () => {
    expect(html(step(GRADERS).body).startsWith('<div class="tp-frame"><section class="sim-frame"')).toBe(true);
  });

  it("body.thePipelineDiagramStaysVisibleBecauseItsBrowserSpecsNeedItOnScreen", () => {
    // interactive-diagram.spec.ts waits for `figure.idg` to be visible on a page that renders this step, and the studio's
    // mergedDiagrams browser test clicks its stages, so it must not sit in a closed drawer. Everything before it is balanced.
    const markup = html(step(GRADERS).body);
    const before = markup.slice(0, markup.indexOf('<figure class="idg">'));

    expect((before.match(/<details/g) ?? []).length).toBe((before.match(/<\/details>/g) ?? []).length);
  });

  it("body.theSimulation.isAmberBadgedAndSaysItIsSimulatedWithNoSecondFrame", () => {
    const markup = html(step(GRADERS).body);

    expect(markup.match(/<section class="sim-frame"/g)).toHaveLength(1);
    expect(markup).toContain('<span class="badge sim">simulated</span>');
    expect(markup).toContain("Simulated in your browser");
  });

  it("body.theBenchDrawer.holdsTheUnchangedFileCardAndIsTheOnlyOne", () => {
    const markup = html(step(GRADERS).body);
    const all = elements(step(GRADERS).body);
    const drawer = /<details class="kit-drawer bench-drawer">([\s\S]*?)<\/details>/.exec(markup)?.[1] ?? "";

    expect(markup.match(/class="kit-drawer bench-drawer"/g)).toHaveLength(1);
    expect(all.filter((element) => typeof element.props.path === "string").map((card) => card.props.path)).toEqual([
      ".github/evals/graders/tool-calls-issued.mjs",
    ]);
    expect(drawer).toContain("Insert for me ▸");
    expect(markup.indexOf("Insert for me ▸")).toBeGreaterThan(markup.indexOf('class="kit-drawer bench-drawer"'));
  });

  it("card.theGraderFileCard.keepsItsContentByteForByte", () => {
    // The card's content feeds the lab27/graders verifier, so it never changes. This is its SHA-256 at the base of Loop A.
    const card = elements(step(GRADERS).body).find((element) => element.props.path === ".github/evals/graders/tool-calls-issued.mjs");
    const digest = createHash("sha256").update(String(card?.props.content).replace(/\r\n/g, "\n")).digest("hex");

    expect(digest).toBe("7bea7bcecf3387b7a2e440e112d2a26e778584114718457356843c6e0f090d7c");
  });

  it("bench.theVerifyParagraph.countsTheFourTrajectoriesTheServerChecksAndNeverClaimsTheReplayRunsTypedCode", () => {
    const drawer = /<details class="kit-drawer bench-drawer">([\s\S]*?)<\/details>/.exec(html(step(GRADERS).body))?.[1] ?? "";

    expect(textOf(drawer)).toContain("When both cases pass there, come back here and select Verify.");
    expect(textOf(drawer)).toContain("four short tries");
    expect(textOf(drawer)).toContain("The replay above never runs code you type.");
  });

  it("reference.theRuleTable.saysOnlyStructuredDispatchFieldsNameAnAgentAndNeverASubstring", () => {
    const table = /<table>[\s\S]*?<\/table>/.exec(html(step(GRADERS).body))?.[0] ?? "";

    expect(textOf(table)).toContain("Never a substring of other arguments");
    expect(textOf(table)).not.toContain("serialized arguments");
    expect(textOf(table)).toContain("requiredAgents / forbiddenAgents");
  });

  it("reference.theGuardCeiling.stillNamesThePushTheHookLetsThrough", () => {
    expect(html(step(GRADERS).body).replace(/&quot;/g, '"')).toContain('git -C "my repo" push');
  });

  it("reference.theFiveStageSentence.isStillInTheBody", () => {
    expect(textOf(html(step(GRADERS).body))).toContain("Stimulus → Executor → Trajectory → Graders → Score");
  });

  it("reference.theFullGraderListing.isInAClosedDrawerOfItsOwnThatTheBenchDoesNotHold", () => {
    // A signed-out learner has no bench, so the listing they can read must not be only the bench card's.
    const markup = html(step(GRADERS).body);
    const drawer = /<details class="kit-drawer"><summary>Grader<\/summary>([\s\S]*?)<\/details>/.exec(markup)?.[1] ?? "";
    const bench = /<details class="kit-drawer bench-drawer">([\s\S]*?)<\/details>/.exec(markup)?.[1] ?? "";

    expect(decode(drawer)).toContain("export function gradeIssuedToolCalls(trajectory, config)");
    expect(drawer).not.toContain("Insert for me");
    expect(drawer).not.toContain("Open in Files");
    expect(markup.match(/<details class="kit-drawer"><summary>/g)).toHaveLength(4);
    expect(bench).toContain("Insert for me ▸");
  });

  it("reference.theFullGraderListing.isTheBenchCardsOwnTextWordForWord", () => {
    // It is the same file the card inserts, so it cannot drift from the grader the server checks.
    const markup = html(step(GRADERS).body);
    const drawer = /<details class="kit-drawer"><summary>Grader<\/summary>([\s\S]*?)<\/details>/.exec(markup)?.[1] ?? "";
    const listing = decode(/<pre>([\s\S]*?)<\/pre>/.exec(drawer)?.[1] ?? "");
    const card = elements(step(GRADERS).body).find((element) => element.props.path === ".github/evals/graders/tool-calls-issued.mjs");

    expect(listing.length).toBeGreaterThan(1000);
    expect(listing).toBe(String(card?.props.content));
  });

  it("reference.theFullGraderListing.isTitledApartFromTheCardPathSoNoTestTakesItForTheCard", () => {
    const heads = [...html(step(GRADERS).body).matchAll(/<div class="snippet-head"><span>([^<]*)<\/span>/g)].map((match) => match[1]);

    expect(heads.filter((head) => head === ".github/evals/graders/tool-calls-issued.mjs")).toHaveLength(1);
    expect(heads).toHaveLength(2);
  });

  it("body.theFrameMarkup.usesNoClassOrControlLabelTheCardTestsLookFor", () => {
    const frame = frameOf(html(step(GRADERS).body));
    const classes = [...frame.matchAll(/class="([^"]*)"/g)].flatMap((match) => (match[1] ?? "").split(/\s+/));

    expect(frame.length).toBeGreaterThan(0);
    for (const reserved of ["snippet", "note", "verify-card", "quiz"]) expect(classes, reserved).not.toContain(reserved);
    expect(classes.filter((token) => token === "idg" || token.startsWith("idg-"))).toEqual([]);
    for (const label of ["Run it ▸", "Insert for me ▸", "Written ✓", "Verify ▸", "Verify again", "Check answer ▸", "Mark complete ▸", "Send to Copilot ▸"]) {
      expect(frame, label).not.toContain(label);
    }
  });

  it("body.theFrame.showsAicAndNeverRawNanoAiuAnywhereInTheSimulation", () => {
    expect(frameOf(html(step(GRADERS).body))).not.toMatch(/nano|AIU/);
  });

  it("body.visibleWords.whatTheStepWritesStaysWellUnderTheBudgetOnceThePinnedDiagramIsLeftOut", () => {
    // The manual adds 52 words of its own around every step (the eyebrow, the title, the two completion cards and Back and Next).
    // The pipeline diagram adds about 110 more and has to stay on screen (see above), and the frame's own head and foot and the bench
    // drawer's summary are the kit's 38. The whole page cannot reach 250. What this step writes is held to 160 here, which leaves
    // room to say what a newcomer is looking at, and, state by state, to the browser test.
    const markup = html(step(GRADERS).body);

    expect(visibleWords(markup) - wordsIn(diagramOf(markup))).toBeLessThanOrEqual(160);
    expect(wordsIn(diagramOf(markup)), "the diagram is the one the pinned tests drive").toBeGreaterThan(100);
  });
});

describe("the kit's completion chip wraps without a Lab 27 workaround", () => {
  const rulesTouchingTheChip = (): { selector: string; declarations: string }[] => {
    const css = readFileSync(resolve(client, "labs/sims/lab27/player.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    return [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .map((match) => ({ selector: (match[1] ?? "").trim(), declarations: match[2] ?? "" }))
      .filter((rule) => rule.selector.includes("sim-chip"));
  };

  it("body.theSimFrame.sitsDirectlyInsideTheCompactFrameWrapper", () => {
    expect(html(step(GRADERS).body)).toContain('<div class="tp-frame"><section class="sim-frame"');
  });

  it("css.theKitChipWrapsAndTheLocalWorkaroundIsGone", () => {
    const kit = readFileSync(resolve(client, "labs/kit/kit.css"), "utf8");
    expect(rulesTouchingTheChip()).toEqual([]);
    expect(kit).toMatch(/\.sim-chip\s*\{[^}]*overflow-wrap:\s*anywhere/);
  });

  it("css.theCompactWrapperDoesNotStyleAnotherLabsFrame", () => {
    expect(rulesTouchingTheChip()).toEqual([]);
  });
});

describe("the replay player's markup, state by state", () => {
  it("start.offersTheThreeTrialsWithTheRecordedOneChosenAndTheStudioCasesSaidToBeStudioCases", () => {
    const markup = render(machine.initialReplay);
    const inputs = [...markup.matchAll(/<input type="radio"[^>]*\/><span>([^<]*)<\/span>/g)];
    const recorded = /<input type="radio"[^>]*value="recorded"[^>]*\/>/.exec(markup)?.[0] ?? "";

    expect(inputs.map((match) => match[1])).toEqual(["Sample try", "Studio case: skill activation", "Studio case: profile read"]);
    expect(markup.match(/checked=""/g)).toHaveLength(1);
    expect(recorded).toContain('checked=""');
  });

  it("start.usesNoAriaPressedTrueSoThePinnedPipelineTestsSeeNothingPressed", () => {
    expect(render(machine.initialReplay)).not.toContain('aria-pressed="true"');
  });

  it("start.listsEightEventLinesNoneDeliveredAndSaysNothingIsJudgedYet", () => {
    const markup = render(machine.initialReplay);

    expect((markup.match(/<li class="tp-event is-later"/g) ?? []).length).toBe(8);
    expect(markup).toContain("0 / 8");
    expect(markup).toContain('data-tp-state="pending"');
    expect(markup).toContain("Not judged yet");
  });

  it("start.disablesStepBackWithAriaDisabledAndLeavesItFocusable", () => {
    const back = /<button[^>]*>Step back<\/button>/.exec(render(machine.initialReplay))?.[0] ?? "";

    expect(back).toContain('aria-disabled="true"');
    expect(back).not.toMatch(/\sdisabled(=|\s|>)/);
  });

  it("start.hasBothWhatIfsAsUnpressedToggles", () => {
    const markup = render(machine.initialReplay);

    expect(markup).toMatch(/aria-pressed="false"[^>]*>Cut before result</);
    expect(markup).toMatch(/aria-pressed="false"[^>]*>Require completion</);
    expect(markup).toMatch(/<button[^>]*>Reset rule<\/button>/);
  });

  it("start.saysWhatIsOnScreenAndWhatTheCheckAsksBeforeItNamesTheButtons", () => {
    const text = textOf(render(machine.initialReplay));
    const at = (needle: string): number => text.indexOf(needle);

    expect(at("A made-up try, one line per event.")).toBeGreaterThanOrEqual(0);
    expect(at("The main rule: the agent has to call the code reviewer.")).toBeGreaterThan(at("A made-up try"));
    expect(at("Select Cut before result, then Require completion, then Reset rule.")).toBeGreaterThan(at("The main rule"));
    expect(text, "the check also has rules for what the agent must not do").not.toMatch(/passes if/);
  });

  it("start.makesTheEventListOneTabStopWithAnAccessibleNameThatTellsTheKeys", () => {
    const stage = /<div class="tp-stage"[^>]*>/.exec(render(machine.initialReplay))?.[0] ?? "";

    expect(stage).toContain('tabindex="0"');
    expect(stage).toContain('role="group"');
    expect(stage).toMatch(/aria-label="[^"]*Arrow keys, Enter or Space[^"]*"/);
  });

  it("atTheDispatch.marksTheCurrentEventAndHighlightsTheAgentTypeItMatched", () => {
    const markup = render(stateAfter(STEP_FORWARD, STEP_FORWARD, STEP_FORWARD, STEP_FORWARD));

    expect(markup).toContain('aria-current="step"');
    expect(markup).toContain('<mark class="tp-mark">&quot;agent_type&quot;:&quot;code-reviewer&quot;</mark>');
    expect(markup).toContain('data-tp-tone="match"');
  });

  it("atTheDispatch.litsTheWholeChainFromToolCallToTheRule", () => {
    const chain = /<ol class="tp-chain"[\s\S]*?<\/ol>/.exec(render(stateAfter(STEP_FORWARD, STEP_FORWARD, STEP_FORWARD, STEP_FORWARD)))?.[0] ?? "";

    expect((chain.match(/tp-link is-lit/g) ?? []).length).toBe(3);
    expect(textOf(chain)).toBe("tool_call task.arguments.agent_type: code-reviewer requiredAgents");
  });

  it("cutAndRequired.showsTheFourCutEventsStruckAndTheVerdictFailedAtZero", () => {
    const markup = render(stateAfter(STEP_FORWARD, STEP_FORWARD, STEP_FORWARD, STEP_FORWARD, { type: "cut" }, { type: "require" }));

    expect((markup.match(/tp-event is-cut/g) ?? []).length).toBe(4);
    expect(markup).toContain('data-tp-state="fail"');
    expect(textOf(/<div class="tp-verdict[\s\S]*?<\/div>/.exec(markup)?.[0] ?? "")).toContain("FAIL 0% Missing required agent dispatch: code-reviewer");
  });

  it("profileRead.drawsABrokenLinkAtTheViewCallAndFailsAtZeroAtTheEnd", () => {
    const atTheRead = render(stateAfter({ type: "case", id: "profile" }, STEP_FORWARD, STEP_FORWARD, STEP_FORWARD));
    const atTheEnd = render(stateAfter({ type: "case", id: "profile" }, { type: "to", at: "end" }));

    expect(atTheRead).toContain("tp-link is-broken");
    expect(atTheRead).toContain("view is not a dispatch tool");
    expect(atTheEnd).toContain('data-tp-state="fail"');
  });

  it("studioCases.areDrawnDashedAndLabelledAsStudioCases", () => {
    const markup = render(machine.initialReplay);

    expect((markup.match(/class="tp-case is-studio"/g) ?? []).length).toBe(2);
    expect(markup).toContain("Studio case: skill activation");
  });

  it("layout.isTheExerciseFirstThenTheRuleBoardAndTheChoiceOfAnotherTrial", () => {
    // The events, the controls, the verdict and the match chain have to share a laptop's first screen (the browser test measures
    // it), so what only chooses another trial or lists every rule comes after them.
    const markup = render(machine.initialReplay);
    const order = ['class="tp-note"', 'class="tp-stage"', 'class="tp-controls"', 'class="tp-verdict', 'data-tp="chain"', 'class="tp-rules"', 'class="tp-cases"'].map((needle) => markup.indexOf(needle));

    expect(order.every((position) => position >= 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it("layout.putsTheStepButtonsAndThePositionInTheHeadOfTheEventsSoTheControlsAreOneRow", () => {
    const markup = render(machine.initialReplay);
    const head = textOf(/<div class="tp-head">([\s\S]*?)<\/div>/.exec(markup)?.[1] ?? "");
    const controls = /<div class="tp-controls"[^>]*>([\s\S]*?)<\/div>/.exec(markup)?.[1] ?? "";

    expect(head).toBe("events.jsonl Step back 0 / 8 Step forward");
    expect([...controls.matchAll(/<button[^>]*>([^<]*)<\/button>/g)].map((match) => match[1])).toEqual(["Cut before result", "Require completion", "Reset rule"]);
  });

  it("layout.theFrameHasNoIntroLineSoTheEventsStartRightUnderItsTitle", () => {
    expect(html(step(GRADERS).body)).not.toContain("sim-intro");
  });

  it("everyStateRendersWithoutTheBrowser", () => {
    expect(["document" in globalThis, "window" in globalThis]).toEqual([false, false]);
    expect(() => render(stateAfter({ type: "case", id: "skill" }, { type: "to", at: "end" }, { type: "cut" }))).not.toThrow();
  });
});

describe("lab27/eval-spec leads with a short explanation and an excerpt, and keeps the bench in its one drawer", () => {
  const cardOf = (path: string): string => String(elements(step(EVAL_SPEC).body).find((element) => element.props.path === path)?.props.content);
  const snippet = (): ReactElement<Props> | undefined => elements(step(EVAL_SPEC).body).find((element) => element.props.title === "Excerpt: the threshold and the two cases");
  const benchOf = (markup: string): string => /<details class="kit-drawer bench-drawer">([\s\S]*?)<\/details>/.exec(markup)?.[1] ?? "";

  it("step.keepsItsVerifyIdAndCompletesTheReadRouteInTheBrowser", () => {
    expect(step(EVAL_SPEC)).toMatchObject({ kind: "mixed", verifyId: EVAL_SPEC, simCompletes: true });
  });

  it("body.bindsThePredictionToItsOwnStep", () => {
    const frame = elements(step(EVAL_SPEC).body).find((element) => element.props.completesStep === EVAL_SPEC);
    expect(frame?.props.title).toBe("Which case fails?");
  });

  it("body.leadsWithSignedOutGuidanceAndTheTwoHalvesBeforeTheExcerptAndConfig", () => {
    const markup = html(step(EVAL_SPEC).body);
    const at = (needle: string): number => markup.indexOf(needle);

    expect(at("An eval file lists its test cases and what each one checks")).toBeGreaterThanOrEqual(0);
    expect(at("Predict the outcome below to complete this step")).toBeGreaterThan(at("An eval file lists its test cases"));
    expect(textOf(markup)).toContain("Verify checks what you ran");
    expect(at("Excerpt: the threshold and the two cases")).toBeGreaterThan(at("Predict the outcome below to complete this step"));
    expect(at("<summary>Why this matters</summary>")).toBeGreaterThan(at("Excerpt: the threshold and the two cases"));
    expect(at("sets paths, parameters and suite filters")).toBeGreaterThan(at("<summary>Why this matters</summary>"));
    expect(at('class="kit-drawer bench-drawer"')).toBeGreaterThan(at("sets paths, parameters and suite filters"));
  });

  it("excerpt.isThreeToFiveLinesTitledApartFromTheCardPaths", () => {
    const lines = String(snippet()?.props.children).split("\n");

    expect(lines.length).toBeGreaterThanOrEqual(3);
    expect(lines.length).toBeLessThanOrEqual(5);
    expect([".vally.yaml", "evals/hermetic/reviewer-routing/eval.yaml"]).not.toContain(snippet()?.props.title);
  });

  it("excerpt.everyLineBeforeANoteIsALineOfTheEvalSpecCard", () => {
    const card = cardOf("evals/hermetic/reviewer-routing/eval.yaml");
    const lines = String(snippet()?.props.children)
      .split("\n")
      .map((line) => line.replace(/ #.*$/, ""));

    expect(lines.filter((line) => !card.split("\n").includes(line))).toEqual([]);
  });

  it("excerpt.showsTheThresholdTheRuleAndBothStimuli", () => {
    const text = String(snippet()?.props.children);

    expect(text).toContain("threshold: 1.0");
    expect(text).toContain("requiredAgents: code-reviewer");
    expect(text).toContain("route-pr-diff-to-code-reviewer");
    expect(text).toContain("negative-direct-read-no-mutation-or-push");
  });

  it("bench.holdsTheTwoUnchangedFileCardsInASeparateDrawerBelowTheActions", () => {
    const markup = html(step(EVAL_SPEC).body);
    const all = elements(step(EVAL_SPEC).body);
    const cards = all.filter((element) => typeof element.props.path === "string");
    const cmdAt = all.findIndex((element) => Array.isArray(element.props.lines));

    expect(markup.match(/class="kit-drawer bench-drawer"/g)).toHaveLength(1);
    expect(cards.map((card) => card.props.path)).toEqual([".vally.yaml", "evals/hermetic/reviewer-routing/eval.yaml"]);
    expect(all.findIndex((element) => element.props.path === "evals/hermetic/reviewer-routing/eval.yaml")).toBeGreaterThan(cmdAt);
    expect(markup.indexOf("<summary>Files to insert</summary>")).toBeGreaterThan(markup.indexOf("Run both learner cases: both should pass"));
    expect(all.filter((element) => Array.isArray(element.props.lines)).every((element) => element.props.lines?.length === 1)).toBe(true);
    expect(benchOf(markup)).toContain("Run it ▸");
    expect(markup.indexOf("Run it ▸")).toBeGreaterThan(markup.indexOf('class="kit-drawer bench-drawer"'));
  });

  it("bench.separatesTheLearnerSandboxSequenceFromTheDefaultHostedSequence", () => {
    const cmds = elements(step(EVAL_SPEC).body).filter((element) => Array.isArray(element.props.lines));
    const lint = "vally lint -e evals/hermetic/reviewer-routing/eval.yaml --strict";
    const hostedGate = "vally eval --suite pr-gate --executor mock";
    const strictGate = "vally eval --suite pr-gate --executor mock --require-pass";

    expect(cmds.map((cmd) => cmd.props.lines)).toEqual([
      [lint], [lint], [strictGate], [hostedGate], [strictGate], [strictGate],
      ["vally grade -e evals/hermetic/reviewer-routing/eval.yaml --workspace . < vally-results/results.jsonl"], ["vally --version"],
    ]);
    const text = textOf(html(step(EVAL_SPEC).body));
    expect(text).toContain("Each command ends with an exit code");
    expect(text).toContain("Local mode or hosted mode with LAB_STUDIO_OWN_GRADERS=1");
    expect(text).toContain("Default hosted mode");
    expect(text).toContain("The first shipped case should fail its verdict");
    expect(text).toContain("the second should pass");
    expect(text).toContain("the command should still exit 0");
    expect(text).toContain("Every case is then required to pass, so this is a red check and should exit 1");
    expect(text).not.toContain("Both should pass: 2/2");
    expect(text).not.toContain("lesson cases should pass");
    expect(text).toMatch(/paste these lines below prompt ?\. Line up agent_environment: with prompt: ?, keep tags: on its own line after them/);
  });

  it("cards.keepTheActiveDefaultModelInBothTheConfigAndEval", () => {
    const config = cardOf(".vally.yaml");
    const evalSpec = cardOf("evals/hermetic/reviewer-routing/eval.yaml");
    const fixture = readFileSync(resolve(here, "../../../labs/fixtures/lab27/.vally.yaml"), "utf8");
    const fixtureEval = readFileSync(resolve(here, "../../../labs/fixtures/lab27/evals/hermetic/reviewer-routing/eval.yaml"), "utf8");

    expect(config).toMatch(/^  MODEL: "gpt-6-luna"$/m);
    expect(evalSpec).toMatch(/^  model: "gpt-6-luna"$/m);
    expect(fixture).toMatch(/^  MODEL: "gpt-6-luna"$/m);
    expect(fixtureEval).toMatch(/^  model: "\$\{MODEL\}"$/m);
    expect(config).not.toContain("gpt-5-mini");
    expect(evalSpec).not.toContain("gpt-5-mini");
    expect(fixture).not.toContain("gpt-5-mini");
  });

  it.each([
    [".vally.yaml", "eff87d3196ce1a5d4a06fa0a1fb6cc97b380161334e2baf653e11dd5bd80d992"],
    ["evals/hermetic/reviewer-routing/eval.yaml", "02a33eab4079772d95c5dfa747fed993ba47c30877db703a50558392ea7926a4"],
  ])("card.%s.keepsItsContentByteForByte", (path, digest) => {
    // The cards feed the lab27/eval-spec verifier; these hashes pin the intentional gpt-6-luna successor default.
    expect(createHash("sha256").update(cardOf(path).replace(/\r\n/g, "\n")).digest("hex")).toBe(digest);
  });

  it("bench.saysTheToolIsRealAndNamesThePackageAsItIsInstalled", () => {
    expect(textOf(benchOf(html(step(EVAL_SPEC).body)))).toMatch(/This is the real Vally \( ?@microsoft\/vally-cli ?\)/);
  });

  it("body.visibleWords.stayWithinTheBudgetWithRoomForTheManualsOwnWords", () => {
    // The Manual adds about 40 words (the eyebrow, the title and the Verify card); the target is about 250.
    expect(visibleWords(html(step(EVAL_SPEC).body))).toBeLessThanOrEqual(200);
  });
});

describe("lab27/agentevals-otel follows the fixture and asks a question the learner can predict", () => {
  const bridge = (): Step => step(BRIDGE);
  const snippet = (): string =>
    String(elements(bridge().body).find((element) => element.props.title === "Illustrative bridge: EVAL.yaml and OTel result")?.props.children);
  const quiz = (): ReactElement<Props> | undefined => elements(bridge().body).find((element) => element.props.stepKey === BRIDGE);

  it("step.isAReadingStepCompletedByItsQuizAndHasNoVerifyId", () => {
    expect(bridge()).toMatchObject({ kind: "read", quiz: true });
    expect(bridge().verifyId).toBeUndefined();
    expect(bridge().simCompletes).toBeFalsy();
  });

  it("body.explainsSpansAndSaysItIsAnExampleBeforeTheQuizWithoutGivingTheAnswerAway", () => {
    const markup = html(bridge().body);
    const preamble = textOf(markup.slice(0, markup.indexOf('<div class="quiz">')));

    expect(preamble).toContain("one root span for the whole try, and one inside it for each model call");
    expect(preamble).toContain("This is a worked example. Nothing runs here.");
    expect(preamble, "the quiz asks what the root span means for the total").not.toMatch(/already (?:totals|includes|adds)|double|once|no cost/);
    expect(textOf(markup)).toContain("a real AgentEvals run needs an adapter this repository does not ship");
    expect(snippet()).toContain("Illustrative log event (not emitted here)");
  });

  it("body.keepsTheListingInAReferenceDrawerAfterTheQuiz", () => {
    const markup = html(bridge().body);
    expect(markup).toContain("<summary>Reference: full YAML and OTel listing</summary>");
    expect(markup.indexOf("Reference: full YAML and OTel listing")).toBeGreaterThan(markup.indexOf('<div class="quiz">'));
  });

  it("snippet.theIssuedCallCheckIsACodeJudgeAndTheTrajectoryCheckIsReviewerTrajectory", () => {
    expect(snippet()).toMatch(/- name: issued_tool_calls\s+type: code_judge/);
    expect(snippet()).toMatch(/- name: reviewer_trajectory\s+type: tool_trajectory/);
  });

  it("snippet.neverCallsTheIssuedCallCheckATrajectoryEvaluator", () => {
    expect(snippet()).not.toMatch(/- name: issued_tool_calls\s+type: tool_trajectory/);
  });

  it("snippet.keepsTheOtelEventAndTheRootOnlyCostReminder", () => {
    expect(snippet()).toContain("event_name:                    gen_ai.evaluation.result");
    expect(snippet()).toContain("gen_ai.evaluation.score.label: pass");
    expect(snippet()).toContain("sum github.copilot.nano_aiu on the ROOT invoke_agent span only");
  });

  it("body.keepsTheThreeProjectTableInAReferenceDrawerWithTheAdapterCaveat", () => {
    const markup = html(bridge().body);
    const drawer = /<details class="kit-drawer"><summary>Reference: three AgentEvals projects<\/summary>([\s\S]*?)<\/details>/.exec(markup)?.[1] ?? "";

    expect(textOf(drawer)).toContain("agentevals-dev/agentevals");
    expect(textOf(drawer)).toContain("needs a thin adapter");
    expect(markup.indexOf("Reference: three AgentEvals projects")).toBeGreaterThan(markup.indexOf('<div class="quiz">'));
  });

  it("quiz.predictsTheRootCostOfTheRecordedTrialFromItsNumbers", () => {
    const question = String(quiz()?.props.question);

    expect(question).toContain("0.48 AIC and 0.79 AIC");
    expect(question).toContain("1.27 AIC");
    expect(question).toMatch(/What did this try cost\?$/);
  });

  it("quiz.theRightAnswerIsTheRootsTotal", () => {
    const options = quiz()?.props.options as string[];

    expect(quiz()?.props.correct).toBe(0);
    expect(options[0]).toMatch(/^1\.27 AIC\. The root span already includes both calls/);
  });

  it("quiz.theWrongAnswersArePlausibleSoTheyAreDoubleCountedAndReplacedCost", () => {
    const options = quiz()?.props.options as string[];

    expect(options[1]).toMatch(/^2\.54 AIC\. /);
    expect(options[2]).toMatch(/^0 AIC\. .*replaces the cost/);
  });

  it("quiz.optionLengthsAreBalancedSoLengthIsNoClue", () => {
    const options = quiz()?.props.options as string[];
    const longestWrong = Math.max(...options.slice(1).map((option) => option.length));

    expect(options[0]?.length).toBeLessThanOrEqual(longestWrong * 1.15);
  });

  it("quiz.explainsThatAnEvaluationEventIsAResultNotACostRecord", () => {
    expect(String(quiz()?.props.explain)).toContain("it is a result, not a cost record");
  });

  it("body.promisesNoModelCallsOnlyForAProgramGrader", () => {
    expect(textOf(html(bridge().body))).toContain("a mock with a program grader. That uses no model calls.");
  });

  it("source.enrollsTheLabInTheQuizAuthoringLint", () => {
    expect(readFileSync(resolve(client, "labs/lab27.tsx"), "utf8")).toMatch(/^\/\/ quiz-authoring: balanced$/m);
  });

  it("body.visibleWords.stayWithinTheBudgetWithTheReferenceInADrawer", () => {
    // The Manual adds about 35 words (the eyebrow and the title), so about 210 here is about 245 on screen; the target is about 250.
    expect(visibleWords(html(bridge().body))).toBeLessThanOrEqual(215);
  });
});

describe("Lab 27 bench copy matches what Verify proves", () => {
  it("guard runs the hook before the grader and names the PASS evidence", () => {
    const guard = step("lab27/guard");
    const cmd = elements(guard.body).find((element) => Array.isArray(element.props.lines));
    expect(cmd?.props.lines).toEqual([
      "node evals/guards/hooks/pre-tool-guard.cjs < evals/fixtures/hook-payload-git-push.json",
      "node evals/graders/guarded-commands.cjs < evals/fixtures/guard-grader-input.json",
    ]);
    expect(textOf(html(guard.body))).toContain("These are the real tools, but no push happens.");
    expect(textOf(html(guard.body))).toMatch(/It checks that line against a sample try in which the push was blocked, so it should print "passed":true/);
  });

  it("cost offers 5 then 2 as separate command lines and names the failed budget", () => {
    const cost = step("lab27/cost");
    const cmd = elements(cost.body).find((element) => Array.isArray(element.props.lines));
    expect(cmd?.props.lines).toEqual([
      "node evals/graders/eval-cost.cjs evals/fixtures/recorded-results.jsonl --max-aic 5",
      "node evals/graders/eval-cost.cjs evals/fixtures/recorded-results.jsonl --max-aic 2",
    ]);
    expect(textOf(html(cost.body))).toContain("That second command ends with exit code 1 on purpose.");
  });

  it("compare says that Verify checks every verdict, and that nothing is recorded again", () => {
    const text = textOf(html(step("lab27/compare").body));
    expect(text).toContain("expect 12 passes, 3 failures and exit code 0. The same three tries failed in the saved results");
    expect(text).toContain("Verify checks that every verdict matches.");
    expect(text).toContain("No agent and no model runs");
  });

  it("evidence shows the remaining finish criteria and the optional sentinel", () => {
    expect(textOf(html(step("lab27/guard").body))).toContain("Visit all six cases: 5 left");
    expect(textOf(html(step("lab27/guard").body))).toContain("The secret sentinel is a fake secret. You only need to open that case.");
    expect(textOf(html(step("lab27/cost").body))).toContain("This made-up run of three tries used 2.93 AIC. Try all four cases: 3 left");
    expect(textOf(html(step("lab27/compare").body))).toContain("choose a model for each job and visit all tabs: 3 left");
  });
});

describe("steps 3 to 5 say what they are about before the simulation asks for a click", () => {
  it.each([
    ["lab27/guard", "A push guard is a hook that blocks git push before it runs"],
    ["lab27/cost", "Copilot usage is counted in AI credits (AIC)."],
    ["lab27/compare", "Two models did the same three jobs, five times each."],
  ])("%s", (key, opening) => {
    const markup = html(step(key).body);
    expect(textOf(markup.slice(0, markup.indexOf("sim-frame")))).toContain(opening);
  });
});

describe("the studio names the Vally package as the lab installs it", () => {
  const sources = (): { file: string; text: string }[] =>
    ["labs/lab27.tsx", "labs/sims/lab27/fixture.ts", "labs/sims/lab27/replay-view.ts", "labs/sims/lab27/PlayerParts.tsx"].map((file) => ({
      file,
      text: readFileSync(resolve(client, file), "utf8"),
    }));

  it("lab27.neverWritesTheBarePackageNameTheFixtureCommentUses", () => {
    // labs/lab27.md installs @microsoft/vally-cli; the fixture's .vally.yaml comment says @microsoft/vally, which is not the install.
    const offending = sources().filter(({ text }) => /@microsoft\/vally(?!-cli)/.test(text)).map(({ file }) => file);

    expect(offending).toEqual([]);
  });

  it("lab27.namesTheInstallPackageAtLeastOnce", () => {
    expect(sources().some(({ text }) => text.includes("@microsoft/vally-cli"))).toBe(true);
  });

  it("pipeline.freeClaimsAreExplicitlyLimitedToStaticProgramGraders", async () => {
    const { PIPELINE_BANDS } = await vi.importActual<{ PIPELINE_BANDS: { id: string; detail: string }[] }>(resolve(client, "labs/lab27.tsx"));
    const free = PIPELINE_BANDS.find((band) => band.id === "free")?.detail ?? "";
    expect(free).toContain("static program graders only");
    expect(free).toContain("A prompt or panel judge still bills even on mock.");
  });
});
