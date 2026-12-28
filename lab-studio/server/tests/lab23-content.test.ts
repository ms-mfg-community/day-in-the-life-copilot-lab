import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Fragment, createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";

/**
 * What Lab 23's two steps are after Loop B, read from the lab file as text and from the steps as rendered markup: the step
 * keys the learner's progress hangs on, that step 1 is a simulation step its frame completes (with the bench in one closed
 * drawer and the copy that says what the replay assumes), that step 2 holds the two tabs and a quiz that completes the step,
 * and where the figure and the frames sit. What the pages explain, and how long they are, are in track5-explains.test.ts. The
 * simulations' own behaviour is in lab23-declare, lab23-drill and lab23-runner*.test.ts.
 */

const here = dirname(fileURLToPath(import.meta.url));
const client = resolve(here, "../../client/src");
const source = readFileSync(resolve(client, "labs/lab23.tsx"), "utf8").replace(/\r\n/g, "\n");

interface Step {
  key: string;
  title: string;
  kind: string;
  verifyId?: string;
  quiz?: boolean;
  simCompletes?: boolean;
  body: ReactNode;
}

let steps: Step[];

beforeAll(async () => {
  const curriculum = await vi.importActual<{ labs: { id: string; steps: Step[] }[] }>(resolve(client, "labs/index.ts"));
  steps = curriculum.labs.find((lab) => lab.id === "lab23")?.steps ?? [];
});

const html = (node: ReactNode): string => renderToStaticMarkup(createElement(Fragment, null, node));

function plain(markup: string): string {
  return markup
    .replace(/<[^>]*>/g, " ")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

describe("Lab 23's steps keep their identity and say what they are now", () => {
  it("steps.keys.areTheTwoThatShippedInTheSameOrder", () => {
    expect(steps.map((step) => step.key)).toEqual(["lab23/overlay", "lab23/caveats"]);
  });

  it("steps.titles.sayAddYourStagesThenRejectFixAskAgain", () => {
    expect(steps.map((step) => step.title)).toEqual(["Add your own stages to the workflow", "Reject it, fix it, ask again"]);
  });

  it("step1.completion.isASimStepThatItsSimulationCompletesAndItKeepsItsOptionalVerifyId", () => {
    expect(steps[0]?.kind).toBe("sim");
    expect(steps[0]?.verifyId).toBe("lab23/overlay");
    expect(steps[0]?.quiz).toBeFalsy();
    expect(steps[0]?.simCompletes).toBe(true);
  });

  it("step2.completion.isASimStepThatTheQuizCompletesAndTheRehearsalsDoNot", () => {
    expect(steps[1]?.kind).toBe("sim");
    expect(steps[1]?.quiz).toBe(true);
    expect(steps[1]?.verifyId).toBeUndefined();
    expect(steps[1]?.simCompletes).toBeFalsy();
  });

  it("source.completesStep.isBoundToStepOneAloneAndInItsOwnChunk", () => {
    const [stepOne, stepTwo] = source.split(/\bkey:\s*"lab23\/caveats"/);

    expect(stepOne?.match(/\bcompletesStep="([^"]*)"/g)).toEqual(['completesStep="lab23/overlay"']);
    expect(stepTwo).not.toContain("completesStep");
  });

  it("lab23.source.enrolsInTheQuizLintAndLeavesTheQuizOffIndexOne", () => {
    expect(source).toMatch(/^\/\/ quiz-authoring: balanced$/m);
    expect(/<Quiz[\s\S]*?correct=\{(\d+)\}/.exec(source)?.[1]).not.toBe("1");
  });
});

describe("step 1: the figure, then the simulation, then the reference, then the optional bench", () => {
  it("step1.order.isTheSimulationThenTheReferenceThenTheBench", () => {
    const markup = html(steps[0]?.body);
    const frame = markup.indexOf('class="sim-frame"');
    const reference = markup.indexOf("<summary>Why this matters</summary>");

    expect(frame).toBeGreaterThan(-1);
    expect(frame).toBeLessThan(reference);
    expect(reference).toBeLessThan(markup.indexOf("bench-drawer"));
    expect(markup).not.toContain("Reference: why declare, then place");
  });

  it("step1.cards.sayWhatDeclareAndAddAndResolveEachDoBeforeAnyControlIsPressed", () => {
    const text = plain(html(steps[0]?.body));

    expect(text).toContain("Declaring makes the two commands available. It places nothing.");
    expect(text).toContain(
      "Add overlay registers where the commands and their gates go. Resolve previews the result without running anything.",
    );
  });

  it("step1.figure.isTheLabs23CaptureWithTheThreeThingsItShowsInItsCaption", () => {
    const markup = html(steps[0]?.body);

    expect(markup).toContain("Lab 23 live execution capture");
    expect(plain(markup)).toContain(
      "The whole lab in one picture: the ten steps, a paused gate with its file, and the way back after a no.",
    );
    expect(markup).toContain("Enlarge ⤢");
    expect(markup).toContain("Text description");
  });

  it("step1.frame.isTheDeclareExerciseBoundToTheStepAndOpeningWithTheQuestion", () => {
    const markup = html(steps[0]?.body);

    expect(markup).toContain("Declare the stages, then place them");
    expect(plain(markup)).toContain("Where would you stop to review an epic and the implementation?");
    expect(markup).toContain("Reset ↺");
    expect(markup).toContain("Simulated in your browser");
  });

  it("step1.benchCopy.saysTheReplayAssumesEarlierApprovalsAndTheRunnerAnswersGates", () => {
    const text = plain(html(steps[0]?.body));

    expect(text).toContain("assumes the earlier gates were approved");
    expect(text).toContain("no interactive terminal");
    expect(text).toContain("returns PAUSED instead of prompting");
    expect(text).toContain("the browser runner in the next step is where gates are answered");
  });

  it("step1.benchCopy.saysResolvePassesReworkAndRunRefusesIt", () => {
    const text = plain(html(steps[0]?.body));

    expect(text).toContain("resolve still passes, because it checks anchors only");
    expect(text).toContain("run refuses it");
    expect(text).toContain("Insert the card again");
    expect(text).not.toContain("checks it at both");
  });

  it("step1.benchCopy.saysInsertIsNotAddAndTheBrowserRunnerIsASeparateRehearsalFromTheParkedRun", () => {
    const text = plain(html(steps[0]?.body));

    expect(text).toContain("including Add, which Insert for me skips");
    expect(text).toContain("it places the finished file without checking it");
    expect(text).toContain("the browser runner is a separate rehearsal");
    expect(text).toContain("does not continue the run parked here");
  });

  it("step1.bench.isOneFileCardAndOneCmdInsideTheOneClosedBenchDrawerAndNowhereElse", () => {
    const markup = html(steps[0]?.body);
    const drawerAt = markup.indexOf('<details class="kit-drawer bench-drawer">');
    const drawer = markup.slice(drawerAt, markup.indexOf("</details>", drawerAt));

    expect(markup.match(/bench-drawer"/g)).toHaveLength(1);
    expect(markup.match(/Insert for me ▸/g)).toHaveLength(1);
    expect(markup.match(/Run it ▸/g)).toHaveLength(1);
    expect(drawer).toContain("Insert for me ▸");
    expect(drawer).toContain("Run it ▸");
    expect(drawer.indexOf("Insert for me ▸")).toBeLessThan(drawer.indexOf("Run it ▸"));
    expect(markup.slice(drawerAt, drawerAt + 80)).not.toContain(" open");
  });

  it("step1.bench.pointsTheReaderAtTheBrowserDrillForTheSameThreeStages", () => {
    expect(plain(html(steps[0]?.body))).toContain("Try a broken overlay tab runs the same three stages in the browser");
  });
});

describe("step 2: the rehearsals, then the quiz that completes the step", () => {
  it("step2.order.isTheTabbedRehearsalsInTheirFrameThenTheQuiz", () => {
    const markup = html(steps[1]?.body);

    expect(markup.indexOf('class="sim-frame"')).toBeGreaterThan(-1);
    expect(markup.indexOf('class="quiz"')).toBeGreaterThan(markup.indexOf('class="sim-frame"'));
    expect(markup.indexOf("</section>")).toBeLessThan(markup.indexOf('class="quiz"'));
  });

  it("step2.frame.isTitledAndCarriesTheAmberSimulatedBadgeAndReset", () => {
    const markup = html(steps[1]?.body);

    expect(markup).toContain("Run the workflow, then break the overlay");
    expect(markup).toContain("simulated");
    expect(markup).toContain("Reset ↺");
  });

  it("step2.tabs.areTheRunnerSelectedFirstAndTheBrokenOverlayDrillBesideIt", () => {
    const markup = html(steps[1]?.body);
    const tabs = [...markup.matchAll(/<button[^>]*role="tab"[^>]*>([^<]*)<\/button>/g)].map((match) => match[1]);

    expect(markup).toContain('role="tablist"');
    expect(tabs).toEqual(["Run the workflow", "Try a broken overlay"]);
    expect(markup.match(/aria-selected="true"/g)).toHaveLength(1);
    expect(/<button[^>]*aria-selected="true"[^>]*>Run the workflow<\/button>/.test(markup)).toBe(true);
  });

  it("step2.drill.isNotOnThePageUntilItsTabIsChosen", () => {
    const markup = html(steps[1]?.body);

    expect(markup).not.toContain("wfr-drl");
    expect(markup).toContain("Run next step");
  });

  it("step2.instructions.theRunnerTabCarriesItsOwnAndTheFrameHasNoIntroThatWouldDescribeOnlyOneTab", () => {
    const markup = html(steps[1]?.body);

    expect(markup).not.toContain('class="sim-intro"');
    // The runner's own instruction is now its pre-run baseline (the old 16-word runner intro moved into the lead).
    expect(plain(markup)).toContain("No QA evidence or run position recorded yet; epic is next. Compare again at review-qa.");
  });

  it("step2.quiz.asksWhatStaysUnchangedWhenARejectedRunResumes", () => {
    const text = plain(html(steps[1]?.body));

    expect(text).toContain("What stays unchanged?");
    expect(text).toContain("reject review-qa, apply the sample fix, refresh QA and press Resume");
  });

  it("step2.quiz.explainDistinguishesOutsideQaUpdateFromResumeStatusChange", () => {
    const explain = /<Quiz[\s\S]*?explain="([^"]+)"/.exec(source)?.[1] ?? "";

    expect(explain).not.toContain("Only qa-review.md changed");
    expect(explain).toContain("leave state.json unchanged");
    expect(explain).toContain("Resume changes status from paused to running");
    expect(explain).toContain("7996baf9, review-qa and step index 9");
  });
});
