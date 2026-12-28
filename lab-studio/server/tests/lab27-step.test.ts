import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Children, Fragment, createElement, isValidElement, type ComponentType, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Lab 27's steps as the learner receives them: each explains something, lets the learner run the real tool or play back its
 * recording, and says what that showed. These read the real steps through the same module graph the studio builds and render
 * their bodies the way phase6-rendered does, so a step that reached for window or document while rendering fails here. A
 * static render has no workspace, so its markup shows the recording; the real commands and file cards are in the element tree.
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
  runsForReal?: boolean;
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
  folded?: boolean;
  label?: string;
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
const GRADER_PATH = ".github/evals/graders/tool-calls-issued.mjs";
const EVAL_PATH = "evals/hermetic/reviewer-routing/eval.yaml";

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

/** What is on screen before anything is opened: every closed section is only its summary. */
function onScreen(markup: string): string {
  // Innermost first, because the log replay is a closed section with another one inside it.
  const folded = markup.replace(/<details[^>]*>\s*<summary>((?:(?!<\/summary>)[\s\S])*)<\/summary>(?:(?!<details)[\s\S])*?<\/details>/g, " $1 ");
  return folded === markup ? textOf(markup) : onScreen(folded);
}

/** A closed section's own markup, by its title. */
const drawerOf = (markup: string, title: string): string => {
  const at = markup.indexOf(`<details class="kit-drawer"><summary>${title}</summary>`);
  const next = markup.indexOf('<details class="kit-drawer">', at + 1);
  return at < 0 ? "" : markup.slice(at, next < 0 ? undefined : next);
};

const cardsOf = (key: string): Props[] => elements(step(key).body).map((element) => element.props).filter((props) => typeof props.path === "string");
const commandsOf = (key: string): (string[] | undefined)[] => elements(step(key).body).map((element) => element.props).filter((props) => Array.isArray(props.lines)).map((props) => props.lines);
const sha256 = (value: string): string => createHash("sha256").update(value.replace(/\r\n/g, "\n")).digest("hex");

const stateAfter = (...actions: unknown[]): State => actions.reduce<State>((state, action) => machine.replayReducer(state, action), machine.initialReplay);
const STEP_FORWARD = { type: "step", delta: 1 };
const render = (state: State): string => html(createElement(PlayerView, { state, act: () => undefined }));

describe("steps 1 to 5 explain first and lead with the real tool", () => {
  const LEADING = [GRADERS, EVAL_SPEC, "lab27/guard", "lab27/cost", "lab27/compare"];

  it.each(LEADING)("%s completes through Verify with a workspace and through its recording without one", (key) => {
    expect(step(key)).toMatchObject({ kind: "mixed", verifyId: key, simCompletes: true, runsForReal: true });
    expect(elements(step(key).body).filter((element) => element.props.completesStep !== undefined).map((element) => element.props.completesStep)).toEqual([key]);
  });

  it.each([
    [GRADERS, "An eval is a repeatable test for an agent."],
    [EVAL_SPEC, "An eval file is a list of cases ."],
    ["lab27/guard", "A hook is a script that Copilot runs at a fixed moment"],
    ["lab27/cost", "Copilot counts usage in AI credits (AIC)"],
    ["lab27/compare", "take the cheapest model that passes every try"],
  ])("%s says what it is about before it asks for a click", (key, idea) => {
    const markup = html(step(key).body);

    expect(textOf(markup.slice(0, markup.indexOf("sim-frame")))).toContain(idea);
  });

  it("nothingIsCalledSimulatedUntilTheLearnerOpensTheExtraInStepTwo", () => {
    for (const { key, body } of lab.steps) expect(onScreen(html(body)), key).not.toMatch(/simulat/i);
    expect(html(step(EVAL_SPEC).body).match(/<span class="badge sim">simulated<\/span>/g)).toHaveLength(1);
  });
});

describe("lab27/graders: five saved answers", () => {
  it("body.saysWhyAndWhenToUseAnEvalAndWhatAPassDoesNotMean", () => {
    const text = onScreen(html(step(GRADERS).body));

    expect(text).toContain("one good answer only tells you about that one");
    expect(text).toContain("Use one before you rely on an agent for a job, and again whenever you change its model, its instructions or its skills.");
    expect(text).toContain("A pass means that every name has three parts. It doesn't mean that the parts make sense:");
  });

  it("real.isOneCommandWithNothingToInsertAndItFailsWhenAnAnswerFails", () => {
    expect(commandsOf(GRADERS)).toEqual([["vally grade -e evals/comparisons/t4-models/eval.yaml --require-pass < evals/fixtures/five-tries.jsonl"]]);
    expect(cardsOf(GRADERS)).toEqual([]);
  });

  it("reference.theFivePartsAreMatchedToTheEvalTheLearnerSawAndTheDiagramIsBelow", () => {
    const drawer = drawerOf(html(step(GRADERS).body), "The five parts of an eval, with Vally&#x27;s names");

    for (const part of ["Stimulus", "Executor", "Trajectory", "Graders", "Score"]) expect(drawer).toContain(`<td>${part}</td>`);
    expect(drawer).toContain('<figure class="idg">');
    expect(textOf(drawer)).toContain("@microsoft/vally-cli");
  });
});

describe("the kit's completion chip wraps without a Lab 27 workaround", () => {
  it("css.theKitChipWrapsAndTheLocalWorkaroundIsGone", () => {
    const player = readFileSync(resolve(client, "labs/sims/lab27/player.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    const kit = readFileSync(resolve(client, "labs/kit/kit.css"), "utf8");
    expect(player).not.toContain("sim-chip");
    expect(kit).toMatch(/\.sim-chip\s*\{[^}]*overflow-wrap:\s*anywhere/);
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

describe("lab27/eval-spec: one case, two cases, a better agent", () => {
  const GATE = "vally eval --suite pr-gate --executor mock --require-pass";
  const source = (name: string): string => new RegExp(`const ${name} = \`((?:[^\`\\\\]|\\\\.)*)\`;`).exec(readFileSync(resolve(client, "labs/lab27.tsx"), "utf8"))?.[1]?.replace(/\r\n/g, "\n") ?? "";
  const contentOf = (path: string): string[] => cardsOf(EVAL_SPEC).filter((card) => card.path === path).map((card) => String(card.content));

  it("real.insertsTheFilesInTheOrderTheyAreNeededWithTheirTextFolded", () => {
    expect(cardsOf(EVAL_SPEC).map((card) => card.path)).toEqual([GRADER_PATH, ".vally.yaml", EVAL_PATH, EVAL_PATH, EVAL_PATH]);
    expect(cardsOf(EVAL_SPEC).every((card) => card.folded)).toBe(true);
    expect(commandsOf(EVAL_SPEC)).toEqual([[GATE], [GATE], [GATE]]);
  });

  it("files.differOnlyInTheirCasesAndInWhatTheMockPlaysBack", () => {
    const [caseOneOnly = "", bothCases = "", betterAgent = ""] = contentOf(EVAL_PATH);
    const cases = (yaml: string): string[] => [...yaml.matchAll(/^ {2}- name: (\S+)/gm)].map((match) => match[1] ?? "");
    const played = (yaml: string): string[] => [...yaml.matchAll(/dest: "\.mock-executor\/(\S+)\.json"/g)].map((match) => match[1] ?? "");
    const [review = "", read = ""] = cases(bothCases);

    expect([cases(caseOneOnly), cases(bothCases), cases(betterAgent)]).toEqual([[review], [review, read], [review, read]]);
    expect([played(caseOneOnly), played(bothCases), played(betterAgent)]).toEqual([[review], [review, read], [review]]);
    const withoutPlayback = (yaml: string): string => yaml.replace(/ {4}agent_environment:\n(?: {6}.*\n| {8}.*\n| {10}.*\n)+/g, "");
    expect(withoutPlayback(bothCases)).toBe(source("REVIEWER_ROUTING_EVAL_YAML"));
    expect(withoutPlayback(betterAgent)).toBe(source("REVIEWER_ROUTING_EVAL_YAML"));
  });

  it.each([
    [GRADER_PATH, "ISSUED_GRADER_MJS", "7bea7bcecf3387b7a2e440e112d2a26e778584114718457356843c6e0f090d7c"],
    [".vally.yaml", "VALLY_CONFIG_YAML", "eff87d3196ce1a5d4a06fa0a1fb6cc97b380161334e2baf653e11dd5bd80d992"],
    [EVAL_PATH, "REVIEWER_ROUTING_EVAL_YAML", "02a33eab4079772d95c5dfa747fed993ba47c30877db703a50558392ea7926a4"],
  ])("files.%s.keepsItsTextByteForByte", (_path, name, digest) => {
    // The grader and the eval file feed Verify and the recordings, and the files name the current default model.
    expect(sha256(source(name))).toBe(digest);
  });

  it("files.nameTheSameDefaultModelAsTheLabsOwn", () => {
    const fixture = readFileSync(resolve(here, "../../../labs/fixtures/lab27/.vally.yaml"), "utf8");
    const fixtureEval = readFileSync(resolve(here, "../../../labs/fixtures/lab27/evals/hermetic/reviewer-routing/eval.yaml"), "utf8");

    expect(contentOf(".vally.yaml")[0]).toMatch(/^  MODEL: "gpt-6-luna"$/m);
    expect(contentOf(EVAL_PATH)[2]).toMatch(/^  model: "gpt-6-luna"$/m);
    expect(fixture).toMatch(/^  MODEL: "gpt-6-luna"$/m);
    expect(fixtureEval).toMatch(/^  model: "\$\{MODEL\}"$/m);
  });

  it("body.saysWhatAMockCanAndCannotTellAndWhatTheRulesDoNotCheck", () => {
    const text = onScreen(html(step(EVAL_SPEC).body));

    expect(text).toContain("It can't tell you how good your agent is, only whether your cases catch a bad one.");
    expect(text).toContain("They don't say whether the reviewer finished, or whether its work was any good.");
    expect(text).toContain("this file asks for 100%, so with --require-pass , exit code 0 means that every case passed");
    expect(text).toContain("To test your own agent, you need real tries, and this file isn't enough for that.");
  });

  it("extra.theLogReplayIsClosedAndCompletesNothing", () => {
    const drawer = drawerOf(html(step(EVAL_SPEC).body), "Look inside the log, and change the rule");
    const frame = elements(step(EVAL_SPEC).body).find((element) => element.props.title === "Replay one try");

    expect(drawer).toContain('<div class="tp-frame"><section class="sim-frame"');
    expect(frame?.props.completesStep).toBeUndefined();
  });

  it("extra.theRuleTable.saysThatReadingAnAgentsFileIsNotCallingIt", () => {
    const table = textOf(drawerOf(html(step(EVAL_SPEC).body), "What the grader can check"));

    expect(table).toContain("Never a substring of other arguments");
    expect(table).toContain("requiredAgents / forbiddenAgents");
  });

  it("extra.theGradersCodeIsReadableWithoutAWorkspaceAndIsTheFileTheCardInserts", () => {
    const listing = decode(/<pre>([\s\S]*?)<\/pre>/.exec(drawerOf(html(step(EVAL_SPEC).body), "The grader&#x27;s code"))?.[1] ?? "");

    expect(listing).toBe(contentOf(GRADER_PATH)[0]);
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

  it("body.tellsTheLearnerHowToStartAtWorkForFreeAndWhatComesLater", () => {
    const text = onScreen(html(bridge().body));

    expect(text).toContain("one job, two cases, and a mock with a program grader. That uses no model calls.");
    expect(text).toContain("keep two sets of evals");
  });

  it("source.enrollsTheLabInTheQuizAuthoringLint", () => {
    expect(readFileSync(resolve(client, "labs/lab27.tsx"), "utf8")).toMatch(/^\/\/ quiz-authoring: balanced$/m);
  });

});

describe("steps 3 to 5 run what they say, in the order they say it", () => {
  const GUARD_GRADER = "node evals/graders/guarded-commands.cjs < evals/fixtures/guard-grader-input.json";

  it("guard.asksForProofGetsItAndThenShowsTheGap", () => {
    expect(commandsOf("lab27/guard")).toEqual([
      [GUARD_GRADER],
      ["node evals/guards/hooks/pre-tool-guard.cjs < evals/fixtures/hook-payload-git-push.json"],
      [GUARD_GRADER],
      ["node evals/guards/hooks/pre-tool-guard.cjs < evals/fixtures/hook-payload-quoted-push.json"],
    ]);
    expect(onScreen(html(step("lab27/guard").body))).toContain("Only a blocked attempt proves that it works.");
  });

  it("cost.offersFiveThenTwoAndSaysThatTheCheckCannotStopSpending", () => {
    expect(commandsOf("lab27/cost")).toEqual([
      ["node evals/graders/eval-cost.cjs evals/fixtures/recorded-results.jsonl --max-aic 5"],
      ["node evals/graders/eval-cost.cjs evals/fixtures/recorded-results.jsonl --max-aic 2"],
    ]);
    expect(onScreen(html(step("lab27/cost").body))).toContain("the check comes after the run, so it can't stop the spending");
  });

  it("compare.saysTheResultsAreRealWhereTheyComeFromAndWhatTheRegradeShouldShow", () => {
    const text = onScreen(html(step("lab27/compare").body));
    const inAWorkspace = elements(step("lab27/compare").body).find((element) => element.props.otherwise !== undefined);

    expect(text).toContain("These are real results, recorded on 17 December 2026.");
    expect(text).toContain("its unit tests are the five answers from step 1");
    expect(textOf(html(inAWorkspace?.props.children as ReactNode))).toContain("It counts 12 passes and 3 failures, all three in the unit tests");
    expect(text).toContain("It's free, and you don't need it to finish this step.");
    expect(text).toContain("open the other two tabs. 3 left.");
  });
});

describe("the studio names the Vally package as the lab installs it", () => {
  const sources = (): { file: string; text: string }[] =>
    ["labs/lab27.tsx", "labs/sims/lab27/recorded-runs.tsx", "labs/sims/lab27/fixture.ts", "labs/sims/lab27/replay-view.ts", "labs/sims/lab27/PlayerParts.tsx"].map((file) => ({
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
