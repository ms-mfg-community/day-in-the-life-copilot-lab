import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  Children,
  Fragment,
  createElement,
  isValidElement,
  type ReactElement,
  type ReactNode,
} from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";

/**
 * What a signed-out learner meets on Lab 21's two steps, read off the rendered markup the way phase6-rendered renders every step
 * body: the privilege note first, then the figure, then the simulation, with the reference tables and the optional bench cards in
 * closed drawers. The measure that matters most to a learner at the ~454 px manual column is how much there is to read before
 * the interaction, so the visible words are counted here and held to the spec's budget.
 */

const here = dirname(fileURLToPath(import.meta.url));
const client = resolve(here, "../../client/src");

/** Spec: at most about 250 visible words per step outside drawers and the privilege note. */
const MAX_VISIBLE_WORDS = 250;

interface Step {
  key: string;
  title: string;
  kind: string;
  verifyId?: string;
  quiz?: boolean;
  simCompletes?: boolean;
  body: ReactNode;
}

interface Props {
  children?: ReactNode;
  title?: string;
  completesStep?: string;
  figure?: { title: string };
  caption?: string;
  stepKey?: string;
  correct?: number;
  options?: string[];
  path?: string;
  lines?: string[];
}

let bundle: Step;
let lockdown: Step;

beforeAll(async () => {
  const { labs } = await vi.importActual<{ labs: { id: string; steps: Step[] }[] }>(resolve(client, "labs/index.ts"));
  const lab = labs.find((candidate) => candidate.id === "lab21");
  if (!lab) throw new Error("no lab21");
  bundle = lab.steps[0] as Step;
  lockdown = lab.steps[1] as Step;
});

const html = (node: ReactNode): string => renderToStaticMarkup(createElement(Fragment, null, node));

/** Every element reachable through `props.children`, depth first, the walk phase6-rendered's `elements()` makes. */
function elements(node: ReactNode): ReactElement<Props>[] {
  return Children.toArray(node).flatMap((child) => {
    if (!isValidElement<Props>(child)) return [];
    return [child, ...elements(child.props.children)];
  });
}

const nameOf = (element: ReactElement): string =>
  typeof element.type === "string" ? element.type : ((element.type as { name?: string }).name ?? "");

/** The words a learner sees without opening anything: no privilege note, no closed drawer, no closed dialog, one selected option. */
function visibleWords(markup: string): string[] {
  let out = markup.replace(/^<div class="note"><strong>Privilege and admin boundary\.<\/strong>[\s\S]*?<\/div>/, "");
  const innermostDetails = /<details\b[^>]*>(?:(?!<details\b)[\s\S])*?<\/details>/g;
  for (let before = ""; before !== out; ) {
    before = out;
    out = out.replace(innermostDetails, " ");
  }
  out = out
    .replace(/<dialog[\s\S]*?<\/dialog>/g, " ")
    .replace(/<option\b(?![^>]*selected)[^>]*>[\s\S]*?<\/option>/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
  return out.split(/\s+/).filter((word) => word !== "");
}

describe("the bundle step leads with the figure and the preflight", () => {
  it("bundle.keepsItsKeyAndBecomesASimulationThatCompletesInTheBrowser", () => {
    expect(bundle).toMatchObject({
      key: "lab21/bundle",
      title: "Load the right role; prove the QA boundary",
      kind: "sim",
      verifyId: "lab21/bundle",
      simCompletes: true,
    });
    expect(bundle.quiz).toBeFalsy();
  });

  it("bundle.startsWithThePrivilegeNoteThenTheFigureThenTheSimulation", () => {
    const markup = html(bundle.body);

    expect(markup.startsWith('<div class="note"><strong>Privilege and admin boundary.</strong>')).toBe(true);
    const note = markup.indexOf("</div>") + "</div>".length;
    expect(markup.slice(note).startsWith('<figure class="kit-figure">'), "the Figure comes directly after the note").toBe(true);
    const order = [
      '<figure class="kit-figure">',
      'class="l21-motion"',
      '<section class="sim-frame"',
      "<summary>Reference: the three roles",
      'class="kit-drawer bench-drawer"',
    ];
    const positions = order.map((marker) => markup.indexOf(marker));
    expect(positions.every((at) => at >= 0), JSON.stringify(positions)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
  });

  it("bundle.figure.isTheLabsOwnAndItsCaptionNamesTheThreeZonesInOrder", () => {
    const figure = elements(bundle.body).find((element) => element.props.figure !== undefined);
    const caption = String(figure?.props.caption ?? "");

    expect(figure?.props.figure?.title).toContain("Lab 21 live execution capture");
    const zones = ["source org and policy files", "marketplace and telemetry gate", "local dry-run and QA boundary"];
    const at = zones.map((zone) => caption.indexOf(zone));
    expect(at.every((index) => index >= 0), caption).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });

  it("bundle.figure.hasEnlargeAndAClosedTextDescription", () => {
    const markup = html(bundle.body);

    expect(markup).toContain(">Enlarge ⤢</button>");
    expect(markup).toMatch(/<details class="kit-figure-desc"><summary>Text description<\/summary><p>Animated three-stage execution diagram/);
  });

  it("bundle.figure.opensOnTheStillCopyNotTheAnimatedOne", () => {
    const markup = html(bundle.body);
    const src = /<figure class="kit-figure"><img src="([^"]*)"/.exec(markup)?.[1] ?? "";

    expect(src, "the figure's own <img>").not.toBe("");
    expect(src).toContain("figure-still");
    expect(src, "the animated original is only shown once the learner asks for it").not.toContain("lab21-managed-settings-lockdown");
  });

  it("bundle.figure.hasAnAnimationToggleThatStartsOffAndNamesWhatItDoes", () => {
    const markup = html(bundle.body);

    expect(markup).toContain('<button type="button" class="l21-motion-btn" aria-pressed="false">Animate the figure</button>');
    expect(markup, "the toggle follows the figure and comes before the simulation").toMatch(/<\/figure><div class="l21-motion">/);
  });

  it("bundle.figure.saysItStaysStillWhenTheLearnerAsksForReducedMotion", () => {
    const markup = html(bundle.body);

    expect(markup).toContain("Reduced motion is on, so the figure stays still.");
  });

  it("bundle.oneSimFrameIsBoundToTheStepsOwnKey", () => {
    const frames = elements(bundle.body).filter((element) => nameOf(element) === "SimFrame");

    expect(frames).toHaveLength(1);
    expect(frames[0]?.props.completesStep).toBe("lab21/bundle");
  });

  it("bundle.theRoleTableIsInAClosedReferenceDrawerNotOnThePage", () => {
    const markup = html(bundle.body);
    const drawer = /<details class="kit-drawer"><summary>Reference: the three roles[^<]*<\/summary>([\s\S]*?)<\/details>/.exec(markup);

    expect(drawer?.[1]).toContain("<table>");
    for (const role of ["spec-author", "task-executor", "qa-reviewer"]) expect(drawer?.[1], role).toContain(role);
    expect(visibleWords(markup).join(" ")).not.toContain("Dispatcher-mediated");
  });

  it("bundle.theBenchCardsAreInTheOneBenchDrawerAndNowhereElse", () => {
    const all = elements(bundle.body);
    const drawers = all.filter((element) => nameOf(element) === "BenchDrawer");

    expect(drawers).toHaveLength(1);
    const inside = elements(drawers[0]?.props.children);
    expect(inside.filter((element) => element.props.path === "enterprise/qa-reviewer.agent.md")).toHaveLength(1);
    expect(inside.filter((element) => Array.isArray(element.props.lines))).toHaveLength(1);
    expect(all.filter((element) => element.props.path !== undefined)).toHaveLength(1);
    expect(all.filter((element) => Array.isArray(element.props.lines))).toHaveLength(1);
  });

  it("bundle.theBenchDrawerKeepsTheSentenceThatPutsTheFileBack", () => {
    const markup = html(bundle.body);
    const bench = /<details class="kit-drawer bench-drawer">([\s\S]*?)<\/details>/.exec(markup)?.[1] ?? "";

    expect(bench.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ")).toContain("Insert the card again to put the file back");
  });

  it("bundle.saysWhatTheBenchCheckReadsAndWhatItDoesNot", () => {
    const markup = html(bundle.body);
    const bench = (/<details class="kit-drawer bench-drawer">([\s\S]*?)<\/details>/.exec(markup)?.[1] ?? "")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ");

    expect(bench).toContain("as a Studio-only extra, also reads your");
    expect(bench).toContain("only thing the bench reads from your sandbox");
    expect(bench).toContain("every other entrypoint it lists is fixed example data");
  });

  it("bundle.theVisibleWordsStayWithinTheBudget", () => {
    expect(visibleWords(html(bundle.body)).length).toBeLessThanOrEqual(MAX_VISIBLE_WORDS);
  });
});

describe("the lockdown step is the console, then the quiz", () => {
  it("lockdown.keepsItsKeyAndIsASimulationCompletedByItsQuiz", () => {
    expect(lockdown).toMatchObject({ key: "lab21/lockdown", title: "Apply the policy; try the install", kind: "sim", quiz: true });
    expect(lockdown.verifyId).toBeUndefined();
    expect(lockdown.simCompletes).toBeFalsy();
  });

  it("lockdown.theFrameCompletesNothingBecauseTheQuizDoes", () => {
    const frames = elements(lockdown.body).filter((element) => nameOf(element) === "SimFrame");

    expect(frames).toHaveLength(1);
    expect(frames[0]?.props.completesStep).toBeUndefined();
  });

  it("lockdown.theConsoleComesFirstThenTheQuiz", () => {
    const markup = html(lockdown.body);

    expect(markup.indexOf('<section class="sim-frame"')).toBe(0);
    expect(markup.indexOf('<div class="quiz">')).toBeGreaterThan(markup.indexOf("</section>"));
  });

  it("lockdown.theQuizAsksForAPredictionAndTheRightAnswerIsNotOptionB", () => {
    const quiz = elements(lockdown.body).find((element) => element.props.stepKey !== undefined);

    expect(quiz?.props.stepKey).toBe("lab21/lockdown");
    expect(String((quiz?.props as { question?: string }).question)).toMatch(/^Predict:/);
    expect(quiz?.props.options).toHaveLength(3);
    expect(quiz?.props.correct).toBe(2);
  });

  it("lockdown.theOldReferenceTextIsKeptInAClosedDrawerAfterTheQuiz", () => {
    const markup = html(lockdown.body);
    const drawer = /<details class="kit-drawer"><summary>Reference: load modes[^<]*<\/summary>([\s\S]*?)<\/details>/.exec(markup);

    expect(drawer?.[1]).toContain("SPECKIT_COPILOT_ALLOW_ALL_TOOLS=0");
    expect(drawer?.[1]).toContain("lockCaptureContent");
    expect(markup.indexOf("<summary>Reference: load modes")).toBeGreaterThan(markup.indexOf('<div class="quiz">'));
  });

  it("lockdown.theVisibleWordsStayWithinTheBudget", () => {
    expect(visibleWords(html(lockdown.body)).length).toBeLessThanOrEqual(MAX_VISIBLE_WORDS);
  });
});

describe("the console and the preflight say what they are", () => {
  it("lockdown.says.theLocalYamlIsNotConsultedByTheClient", () => {
    const words = visibleWords(html(lockdown.body)).join(" ");

    expect(words).toContain("org-policy.example.yaml is a portable/CI example. The client does not consult it.");
  });

  it("lockdown.says.anInstallIsJudgedByWhatWasPublishedNotTheDraft", () => {
    const words = visibleWords(html(lockdown.body)).join(" ");

    expect(words).toContain("Judged by what you published");
    expect(words).toContain("Never by the draft");
  });

  it("bundle.says.theCheckFoundTheFilesAndProvesNothingElse", () => {
    const words = visibleWords(html(bundle.body)).join(" ");

    expect(words).toContain("the dry-run found the files the manifest names");
    expect(words).toContain("does not install, publish or sign anything");
    expect(words).toContain("does not prove how an agent behaves");
  });

  it("everyControl.hasTheLabelTheSpecNames", () => {
    const consoleMarkup = html(lockdown.body);
    const preflightMarkup = html(bundle.body);

    for (const label of ["Total lockdown []", "Publish and apply", "Try install", "Not published yet."]) {
      expect(consoleMarkup, label).toContain(label);
    }
    expect(preflightMarkup).toContain("Remove the QA entrypoint");
  });
});
