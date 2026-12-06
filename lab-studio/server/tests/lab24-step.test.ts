import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Children, Fragment, createElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Lab 24's first step as the learner receives it: a simulation that completes the step, in a kit SimFrame, with the optional
 * signed-in bench in its one BenchDrawer. These read the real step through the same module graph the studio builds, and render
 * its body the way phase6-rendered does, so a step that reached for window or document while rendering fails here.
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
  lab = curriculum.labs[curriculum.labIndexById("lab24")] as Lab;
});

const step = (key: string): Step => {
  const found = lab.steps.find((candidate) => candidate.key === key);
  if (!found) throw new Error(`Lab 24 has no step ${key}`);
  return found;
};

const html = (node: ReactNode): string => renderToStaticMarkup(createElement(Fragment, null, node));

function elements(node: ReactNode): ReactElement<Props>[] {
  return Children.toArray(node).flatMap((child) => {
    if (!isValidElement<Props>(child)) return [];
    return [child, ...elements(child.props.children)];
  });
}

/** What a reader sees: the text of the markup with every drawer closed down to its summary, less the privilege note. */
function visibleWords(markup: string): number {
  const entities: Record<string, string> = { amp: "&", quot: '"', lt: "<", gt: ">", "#x27": "'" };
  const text = markup
    .replace(/<details[^>]*>\s*<summary>([\s\S]*?)<\/summary>[\s\S]*?<\/details>/g, " $1 ")
    .replace(/^<div class="note">[\s\S]*?<\/div>/, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&(amp|quot|lt|gt|#x27);/g, (_match, name: string) => entities[name] ?? " ");
  return text.split(/\s+/).filter(Boolean).length;
}

const TASK_PROMPT = "lab24/task-prompt";

describe("lab24/task-prompt is a simulation that completes the step", () => {
  it("step.flags.areASimulationWithAnOptionalBenchVerifier", () => {
    const first = step(TASK_PROMPT);

    expect(first).toMatchObject({ kind: "sim", verifyId: TASK_PROMPT, simCompletes: true });
    expect(first.quiz).toBeFalsy();
    expect(first.title).toBe("Push a signal, guard the hand-off, repair T014");
  });

  it("body.startsWithThePrivilegeNoteSoThePinnedBoundaryContractHolds", () => {
    expect(html(step(TASK_PROMPT).body).startsWith('<div class="note"><strong>Privilege and admin boundary.</strong>')).toBe(
      true,
    );
  });

  it("body.hasExactlyOneSimFrameBoundToTheStepsOwnKey", () => {
    const frames = elements(step(TASK_PROMPT).body).filter((element) => element.props.completesStep !== undefined);

    expect(frames).toHaveLength(1);
    expect(frames[0]?.props.completesStep).toBe(TASK_PROMPT);
    expect(frames[0]?.props.title).toBe("Push a stage event, guard the hand-off");
  });

  it("body.isTheNoteThenTheFigureThenTheFunnelThenTheEditorThenTheReferenceThenTheBench", () => {
    const markup = html(step(TASK_PROMPT).body);
    const at = (needle: string): number => markup.indexOf(needle);
    const frames = [...markup.matchAll(/<section class="sim-frame"/g)].map((match) => match.index ?? -1);

    expect(at('<figure class="kit-figure">')).toBeGreaterThan(at("Privilege and admin boundary."));
    expect(frames).toHaveLength(2);
    expect(frames[0]).toBeGreaterThan(at('<figure class="kit-figure">'));
    expect(at("Push a stage event, guard the hand-off")).toBeGreaterThan(at('<figure class="kit-figure">'));
    expect(at("Break and repair T014&#x27;s task prompt")).toBeGreaterThan(at("Push a stage event, guard the hand-off"));
    expect(at("Break and repair T014&#x27;s task prompt")).toBeLessThan(at("Reference: the task-as-prompt contract"));
    expect(at("Reference: the task-as-prompt contract")).toBeGreaterThan(frames[1] ?? Infinity);
    expect(at('class="kit-drawer bench-drawer"')).toBeGreaterThan(at("Reference: the task-as-prompt contract"));
  });

  it("body.theSimulationOpensWithTheProblemBeforeAnyControl", () => {
    const frame = /<section class="sim-frame"[\s\S]*?<\/section>/.exec(html(step(TASK_PROMPT).body))?.[0] ?? "";

    expect(frame).toContain("The tasks are ready. Who knows to review them?");
    expect(frame.indexOf("Who knows to review them?")).toBeLessThan(frame.indexOf("fun-choice"));
  });

  it("figure.theLab24Capture.isOnTheStepWithTheRealSvgAltEnlargeAndATextDescription", () => {
    const markup = html(step(TASK_PROMPT).body);
    const figure = /<figure class="kit-figure">[\s\S]*?<\/figure>/.exec(markup)?.[0] ?? "";

    expect(markup.match(/<figure class="kit-figure">/g)).toHaveLength(1);
    expect(figure).toMatch(/<img [^>]*src="[^"]*lab24-funnel-task-dispatch-still[^"]*\.svg"/);
    expect(figure).toContain(
      'alt="Lab 24 live execution capture: Stage event routing funnel, executable task-prompt validation and dispatch, and approvals of record"',
    );
    expect(figure).toContain("Enlarge ⤢");
    expect(figure).toContain("<summary>Text description</summary>");
    expect(figure).toContain("Column 1 shows a committed stage event");
  });

  it("figure.theCaption.saysTheFiguresImplementT016IsReworkT016InTheFixtures", () => {
    const caption = /<span class="kit-figure-cap">([\s\S]*?)<\/span>/.exec(html(step(TASK_PROMPT).body))?.[1] ?? "";

    expect(caption).toContain("<code>implement/T016</code>");
    expect(caption).toContain("<code>rework/T016</code>");
    expect(caption).toContain("the fixtures");
  });

  it("body.theTwoSimulations.areAmberBadgedAndSaySoAndOnlyTheFunnelsFrameCompletesTheStep", () => {
    const markup = html(step(TASK_PROMPT).body);
    const bound = elements(step(TASK_PROMPT).body).filter((element) => element.props.title !== undefined && typeof element.props.title === "string");

    expect(markup.match(/<section class="sim-frame"/g)).toHaveLength(2);
    expect(markup.match(/<span class="badge sim">simulated<\/span>/g)).toHaveLength(2);
    expect(markup.match(/Simulated in your browser/g)).toHaveLength(2);
    expect(bound.filter((frame) => frame.props.completesStep === TASK_PROMPT).map((frame) => frame.props.title)).toEqual([
      "Push a stage event, guard the hand-off",
    ]);
  });

  it("body.theBenchDrawer.holdsTheUnchangedFileCardThenTheUnchangedCmdAndIsTheOnlyOne", () => {
    const markup = html(step(TASK_PROMPT).body);
    const all = elements(step(TASK_PROMPT).body);
    const drawer = /<details class="kit-drawer bench-drawer">([\s\S]*?)<\/details>/.exec(markup)?.[1] ?? "";
    const cmds = all.filter((element) => Array.isArray(element.props.lines));
    const cards = all.filter((element) => typeof element.props.path === "string");

    expect(markup.match(/class="kit-drawer bench-drawer"/g)).toHaveLength(1);
    expect(cards.map((card) => card.props.path)).toEqual(["specs/001-enrollment-cap/tasks.md"]);
    expect(cmds.map((cmd) => cmd.props.lines)).toEqual([
      [
        "node labs/fixtures/lab24/contoso-sdlc/scripts/validate-tasks.mjs specs/001-enrollment-cap/tasks.md --dispatch T014",
        "node labs/fixtures/lab24/scripts/route.mjs --events labs/fixtures/lab24/stage-events",
        "node labs/fixtures/lab24/scripts/approvals.mjs --count labs/fixtures/lab24/approvals/pr-comments.json",
      ],
    ]);
    expect(drawer.indexOf("Insert for me ▸")).toBeGreaterThan(-1);
    expect(drawer.indexOf("Run it ▸")).toBeGreaterThan(drawer.indexOf("Insert for me ▸"));
    expect(markup.indexOf("Insert for me ▸")).toBeGreaterThan(markup.indexOf('class="kit-drawer bench-drawer"'));
  });

  it("body.theReferenceDrawer.keepsTheTaskPromptRulesAndHoldsNoBenchCard", () => {
    const markup = html(step(TASK_PROMPT).body);
    const reference = /<details class="kit-drawer"><summary>Reference: the task-as-prompt contract<\/summary>([\s\S]*?)<\/details>/.exec(markup)?.[1] ?? "";

    expect(reference).toContain("Sizing rule:");
    expect(reference).toContain("Registry tiers, never model literals:");
    expect(reference).toContain("Correlation key:");
    expect(reference).not.toContain("Run it ▸");
    expect(reference).not.toContain("Insert for me ▸");
  });

  it("body.theFunnelMarkup.usesNoClassOrControlLabelTheCardTestsLookFor", () => {
    const frame = /<section class="sim-frame"[\s\S]*?<\/section>/.exec(html(step(TASK_PROMPT).body))?.[0] ?? "";
    const classes = [...frame.matchAll(/class="([^"]*)"/g)].flatMap((match) => (match[1] ?? "").split(/\s+/));

    expect(frame.length).toBeGreaterThan(0);
    for (const reserved of ["snippet", "note", "verify-card", "quiz"]) {
      expect(classes, reserved).not.toContain(reserved);
    }
    expect(classes.filter((token) => token === "idg" || token.startsWith("idg-"))).toEqual([]);
    for (const label of ["Run it ▸", "Insert for me ▸", "Written ✓", "Verify ▸", "Verify again", "Check answer ▸", "Mark complete ▸", "Send to Copilot ▸"]) {
      expect(frame, label).not.toContain(label);
    }
  });

  it("body.theFunnelAtTheStart.showsTheSevenStagesTheTwoActionsAndTheSixNodesAndNothingPushed", () => {
    const frame = /<section class="sim-frame"[\s\S]*?<\/section>/.exec(html(step(TASK_PROMPT).body))?.[0] ?? "";
    const pressed = [...frame.matchAll(/<button type="button" class="fun-choice" aria-pressed="(true|false)"[^>]*>([^<]*)<\/button>/g)];

    expect(pressed.map((match) => match[2])).toEqual([
      "epic",
      "feature-spec",
      "plan",
      "story-tasks",
      "implement",
      "qa-review",
      "rework",
      "One",
      "Two together",
    ]);
    expect(pressed.filter((match) => match[1] === "true").map((match) => match[2])).toEqual(["epic", "One"]);
    expect(frame).toContain("Save locally");
    expect(frame).toContain("Push signal");
    for (const label of ["Local state", "Pushed signal", "Computed route", "Proposed comment and writes", "Guard", "Staged preview"]) {
      expect(frame, label).toContain(label);
    }
    expect(frame).toContain("nothing saved yet");
    expect(frame).not.toContain("Run the guard");
    expect(frame).not.toContain("Reviewers");
  });

  it("body.visibleWordsOutsideDrawersAndThePrivilegeNote.stayUnderTheBudgetWithRoomForTheCompletionCards", () => {
    // The Manual adds a completion card and the optional Verify card (about 17 words) under the body; the target is about 250.
    expect(visibleWords(html(step(TASK_PROMPT).body))).toBeLessThanOrEqual(230);
  });

  const editorFrame = (): string => (html(step(TASK_PROMPT).body).match(/<section class="sim-frame"[\s\S]*?<\/section>/g) ?? [])[1] ?? "";

  it("body.theEditorFrame.isAnAmberSimulatedSubsetOfTheValidatorAfterTheFunnelsFrame", () => {
    const frames = html(step(TASK_PROMPT).body).match(/<section class="sim-frame"[\s\S]*?<\/section>/g) ?? [];

    expect(frames).toHaveLength(2);
    expect(editorFrame()).toContain("Break and repair T014&#x27;s task prompt");
    expect(editorFrame()).toContain("Simulated subset of <code>validate-tasks.mjs</code>");
    expect(editorFrame()).toContain('<div class="l24 ted">');
    expect(editorFrame()).toContain("Registry-resolved dispatch preview");
    expect(frames[0]).not.toContain("l24 ted");
  });

  it("body.theEditorFrame.startsHealthyWithTheExactBenchDispatchAndNothingBlocked", () => {
    const frame = editorFrame();

    expect(frame).toContain("{&quot;agent&quot;:&quot;task-executor&quot;,&quot;tier&quot;:&quot;standard&quot;,&quot;model&quot;:&quot;claude-sonnet-5&quot;,&quot;fallback_model&quot;:&quot;claude-opus-5&quot;,&quot;execution&quot;:&quot;agent&quot;}");
    expect(frame).not.toContain('data-ted="blocked"');
    expect(frame).toContain("1 of 3 allowed");
  });

  it("body.theEditorFrameMarkup.usesNoClassOrControlLabelTheCardTestsLookFor", () => {
    const frame = editorFrame();
    const classes = [...frame.matchAll(/class="([^"]*)"/g)].flatMap((match) => (match[1] ?? "").split(/\s+/));

    expect(frame.length).toBeGreaterThan(0);
    for (const reserved of ["snippet", "note", "verify-card", "quiz"]) {
      expect(classes, reserved).not.toContain(reserved);
    }
    expect(classes.filter((token) => token === "idg" || token.startsWith("idg-"))).toEqual([]);
    for (const label of ["Run it ▸", "Insert for me ▸", "Written ✓", "Verify ▸", "Verify again", "Check answer ▸", "Mark complete ▸", "Send to Copilot ▸"]) {
      expect(frame, label).not.toContain(label);
    }
  });

  it("body.theEditorFrame.addsAboutSeventyVisibleWordsAndNoMore", () => {
    // Two simulations share one step, so each is held to its share of the target: with the funnel's frame, the figure and the drawers'
    // summaries, this frame is what keeps the step's opening state under about 250 words, counted with every drawer closed.
    expect(visibleWords(editorFrame())).toBeLessThanOrEqual(75);
  });
});

describe("the kit's completion chip may wrap inside Lab 24's frame", () => {
  // ghcp-was-here: kit bug. SimFrame's .sim-chip is white-space: nowrap, so "✓ Step complete" is wider than the frame's head in the
  // 190 px manual column of a 390 px phone and the frame scrolls sideways once the step is complete. A stylesheet cannot be laid
  // out here, so this checks the pair the workaround is made of (the wrapper and the rule scoped to it); the browser test in
  // tests/labs/studio-sim-lab24.mjs measures that the frame fits.
  const rulesTouchingTheChip = (): { selector: string; declarations: string }[] => {
    const css = readFileSync(resolve(client, "labs/sims/lab24/funnel.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    return [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .map((match) => ({ selector: (match[1] ?? "").trim(), declarations: match[2] ?? "" }))
      .filter((rule) => rule.selector.includes("sim-chip"));
  };

  it("body.theSimFrame.sitsDirectlyInsideTheWrapperTheChipRuleIsScopedTo", () => {
    expect(html(step(TASK_PROMPT).body)).toContain('<div class="fun-frame"><section class="sim-frame"');
  });

  it("css.theChipRule.letsTheChipWrapAndBreakAnywhere", () => {
    const [rule] = rulesTouchingTheChip();

    expect(rule?.declarations).toMatch(/white-space:\s*normal/);
    expect(rule?.declarations).toMatch(/overflow-wrap:\s*anywhere/);
  });

  it("css.theChipRule.reachesOnlyTheChipInsideLab24sOwnWrapperAndNeverAnotherLabsFrame", () => {
    expect(rulesTouchingTheChip().map((rule) => rule.selector)).toEqual([".manual .fun-frame .sim-chip"]);
  });
});

describe("lab24/funnel teaches both approval checks before its quiz", () => {
  it("step.stillAReadingStepCompletedByItsQuiz", () => {
    expect(step("lab24/funnel")).toMatchObject({ kind: "read", quiz: true });
    expect(step("lab24/funnel").verifyId).toBeUndefined();
    expect(step("lab24/funnel").simCompletes).toBeFalsy();
  });

  it("body.teachesBothAuthorAndReviewStateChecksAndCaseysGateOwnershipBeforeTheQuiz", () => {
    const markup = html(step("lab24/funnel").body);
    const quizAt = markup.indexOf('<div class="quiz"');
    const beforeQuiz = quizAt === -1 ? markup : markup.slice(0, quizAt);

    expect(quizAt).toBeGreaterThan(0);
    expect(beforeQuiz).toContain("<code>review-qa</code>");
    expect(beforeQuiz).toContain("<code>casey-qa</code>");
    expect(beforeQuiz).toContain("<code>APPROVED</code>");
    expect(beforeQuiz).toContain("<code>CHANGES_REQUESTED</code>");
    expect(beforeQuiz).toContain("<code>verdict</code>");
  });

  it("body.keepsReworkAndLiveSetupInAReferenceDrawerSoVisibleWordsStayUnderBudget", () => {
    const markup = html(step("lab24/funnel").body);
    const drawer =
      /<details class="kit-drawer"><summary>Reference: rework branches and live repository setup<\/summary>([\s\S]*?)<\/details>/.exec(
        markup,
      )?.[1] ?? "";

    expect(drawer).toContain("supersedes: T014");
    expect(drawer).toContain("spec-scope");
    expect(drawer).toContain("specify workflow resume");
    expect(visibleWords(markup)).toBeLessThanOrEqual(230);
  });

  it("quiz.asksForValidDecisionRecordsAndTheRightAnswerIsNotTheSecondOption", () => {
    const quiz = elements(step("lab24/funnel").body).find((element) => element.props.stepKey === "lab24/funnel");

    expect(quiz?.props.question).toContain("valid decision records");
    expect(quiz?.props.correct).toBe(2);
    expect((quiz?.props.options as string[] | undefined)?.[2]).toMatch(/^Zero:/);
  });
});
