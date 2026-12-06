import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Fragment, createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";

/**
 * What Lab 23's two steps are after Loop A, read from the lab file as text and from the steps as rendered markup: the step
 * keys the learner's progress hangs on, where the figure and the runner sit, that the quiz comes after the runner and
 * completes the step, the copy that says what the bench replay assumes, and the visible-word budget the common spec sets
 * (about 250 words a step outside drawers and the privilege note). The runner's own behaviour is in lab23-runner*.test.ts.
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

/** Visible words the way the spec counts them: outside every drawer (<details>) and outside the privilege note. */
function visibleWords(markup: string): number {
  const text = plain(markup.replace(/<details[\s\S]*?<\/details>/g, " ").replace(/^<div class="note">[\s\S]*?<\/div>/, " "));
  return text === "" ? 0 : text.split(" ").length;
}

describe("Lab 23's steps keep their identity and say what they are now", () => {
  it("steps.keys.areTheTwoThatShippedInTheSameOrder", () => {
    expect(steps.map((step) => step.key)).toEqual(["lab23/overlay", "lab23/caveats"]);
  });

  it("steps.titles.sayDeclareAndResolveThenRejectFixResume", () => {
    expect(steps.map((step) => step.title)).toEqual([
      "Declare the stages and resolve the overlay",
      "Reject, fix and resume the same gate",
    ]);
  });

  it("step1.completion.keepsItsVerifyIdAndStaysMixed", () => {
    expect(steps[0]?.kind).toBe("mixed");
    expect(steps[0]?.verifyId).toBe("lab23/overlay");
    expect(steps[0]?.quiz).toBeFalsy();
    expect(steps[0]?.simCompletes).toBeFalsy();
  });

  it("step2.completion.isASimStepThatTheQuizCompletesAndTheRunnerDoesNot", () => {
    expect(steps[1]?.kind).toBe("sim");
    expect(steps[1]?.quiz).toBe(true);
    expect(steps[1]?.verifyId).toBeUndefined();
    expect(steps[1]?.simCompletes).toBeFalsy();
    expect(source).not.toContain("completesStep");
  });

  it("lab23.source.enrolsInTheQuizLintAndLeavesTheQuizOffIndexOne", () => {
    expect(source).toMatch(/^\/\/ quiz-authoring: balanced$/m);
    expect(/<Quiz[\s\S]*?correct=\{(\d+)\}/.exec(source)?.[1]).not.toBe("1");
  });
});

describe("step 1: the figure, then the bench, then the copy about the replay", () => {
  it("step1.order.isThePrivilegeNoteThenTheFigureThenTheCardThenTheCmd", () => {
    const markup = html(steps[0]?.body);

    expect(markup.startsWith('<div class="note"><strong>Privilege and admin boundary.</strong>')).toBe(true);
    const figure = markup.indexOf('<figure class="kit-figure">');
    const card = markup.indexOf("contoso-stages.yml");
    const cmd = markup.indexOf("Run it ▸");
    expect(markup.indexOf("</div>")).toBeLessThan(figure);
    expect(markup.slice(markup.indexOf("</div>") + "</div>".length).startsWith('<figure class="kit-figure">')).toBe(true);
    expect(figure).toBeLessThan(card);
    expect(card).toBeLessThan(cmd);
  });

  it("step1.figure.isTheLabs23CaptureWithTheThreeThingsItShowsInItsCaption", () => {
    const markup = html(steps[0]?.body);

    expect(markup).toContain("Lab 23 live execution capture");
    expect(plain(markup)).toContain(
      "The 10-step overlaid workflow, the gate pause in state.json, and the reject–fix–resume loop.",
    );
    expect(markup).toContain("Enlarge ⤢");
    expect(markup).toContain("Text description");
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

  it("step1.bench.stillHasExactlyOneFileCardAndOneCmdVisibleAndUnchanged", () => {
    const markup = html(steps[0]?.body);

    expect(markup.match(/Insert for me ▸/g)).toHaveLength(1);
    expect(markup.match(/Run it ▸/g)).toHaveLength(1);
    expect(markup).not.toContain("bench-drawer");
  });
});

describe("step 2: the runner, then the quiz that completes the step", () => {
  it("step2.order.isTheRunnerInItsFrameThenTheQuiz", () => {
    const markup = html(steps[1]?.body);

    expect(markup.indexOf('class="sim-frame"')).toBeGreaterThan(-1);
    expect(markup.indexOf('class="quiz"')).toBeGreaterThan(markup.indexOf('class="sim-frame"'));
    expect(markup.indexOf("</section>")).toBeLessThan(markup.indexOf('class="quiz"'));
  });

  it("step2.frame.isTitledAndCarriesTheAmberSimulatedBadgeAndReset", () => {
    const markup = html(steps[1]?.body);

    expect(markup).toContain("Run the overlaid workflow: reject, fix, resume");
    expect(markup).toContain("simulated");
    expect(markup).toContain("Reset ↺");
  });

  it("step2.quiz.asksWhatStaysUnchangedWhenARejectedRunResumes", () => {
    const text = plain(html(steps[1]?.body));

    expect(text).toContain("What stays unchanged?");
    expect(text).toContain("reject review-qa, apply the sample fix, refresh QA and press Resume");
  });

  it("step2.visibleWords.stayWithinTheSpecsBudgetOfAbout250", () => {
    // Measured at 248. The ceiling leaves room for a word or two, not for a paragraph: copy added here is copy to cut elsewhere.
    expect(visibleWords(html(steps[1]?.body))).toBeLessThanOrEqual(260);
  });

  it("step1.visibleWords.areLowerThanTheStepWasBeforeLoopA", () => {
    // The audit measured 414 words for the step as it shipped. The SHA-pinned card and the Cmd stay visible in Loop A,
    // so the step cannot reach 250 until Loop B moves them into the bench drawer; it must not grow in the meantime.
    expect(visibleWords(html(steps[0]?.body))).toBeLessThan(414);
  });
});
