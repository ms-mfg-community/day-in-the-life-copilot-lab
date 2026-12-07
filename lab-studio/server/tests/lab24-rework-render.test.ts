import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";

/**
 * The rework simulation as the learner receives it, in each state that matters: nothing chosen, T014 projected again, T016 added, each of the
 * next two moves, and the alternatives. These render the markup (client/src/labs/sims/lab24/ReworkParts.tsx) on the server the way
 * phase6-rendered does, so a component that reached for window or document while rendering fails here, and read it for what a learner and a
 * screen reader are given: pressed states on every choice, each outcome as a sentence beside a mark, and the alternatives in a closed drawer.
 * What a click does is the state machine's (lab24-rework-sim.test.ts) and the browser acceptance test's (tests/labs/studio-sim-lab24.mjs).
 */

const here = dirname(fileURLToPath(import.meta.url));
const sims = resolve(here, "../../client/src/labs/sims/lab24");

interface State {
  choice: "none" | "again" | "new";
  next: "none" | "resume" | "qa";
  classification: "implementation" | "spec-scope";
  duplicate: boolean;
  distinct: boolean;
}

interface Parts {
  ReworkBody: (props: { state: State; act: () => void; counted?: boolean }) => JSX.Element;
}

let parts: Parts;
let initial: State;

beforeAll(async () => {
  parts = await vi.importActual<Parts>(resolve(sims, "ReworkParts.tsx"));
  ({ initialRework: initial } = await vi.importActual<{ initialRework: State }>(resolve(sims, "rework-state.ts")));
});

const render = (state: State, counted = true): string =>
  renderToStaticMarkup(createElement(parts.ReworkBody, { state, act: () => undefined, counted }));

/** The element carrying `data-rwk="name"`, with everything inside it: its closing tag is found by counting tags of the same name. */
function block(markup: string, name: string): string {
  const open = new RegExp(`<(\\w+)[^>]*data-rwk="${name}"[^>]*>`).exec(markup);
  if (!open) return "";
  const tags = new RegExp(`</?${open[1]}\\b[^>]*>`, "g");
  tags.lastIndex = open.index;
  let depth = 0;
  for (let found = tags.exec(markup); found; found = tags.exec(markup)) {
    depth += found[0].startsWith("</") ? -1 : 1;
    if (depth === 0) return markup.slice(open.index, found.index + found[0].length);
  }
  return markup.slice(open.index);
}

const ENTITIES: Record<string, string> = { amp: "&", quot: '"', lt: "<", gt: ">", "#x27": "'" };
/** What a reader sees of a piece of markup: tags gone, entities decoded, one space between words. */
const text = (markup: string): string =>
  markup
    .replace(/<[^>]*>/g, " ")
    .replace(/&(amp|quot|lt|gt|#x27);/g, (_match, name: string) => ENTITIES[name] ?? " ")
    .replace(/\s+/g, " ")
    .trim();
const pressed = (markup: string): string[] =>
  [...markup.matchAll(/<button[^>]*aria-pressed="true"[^>]*>([^<]*)<\/button>/g)].map((match) => match[1] ?? "");

describe("before anything is chosen", () => {
  it("beforeCounting.promptsTheLearnerToCountFirstAndDisablesTheReworkChoices", () => {
    const markup = render({ ...initial, choice: "new" }, false);

    expect(markup).toContain("Count the timeline above first to establish Casey&#x27;s valid QA rejection.");
    expect(markup).toMatch(/aria-disabled="true">Project T014 again<\/button>/);
    expect(markup).toMatch(/aria-disabled="true">Add and validate T016<\/button>/);
    expect(markup).not.toContain('data-rwk="supersede"');
  });

  it("scenario.isTheFailedCapacityScenarioTiedToRecord5", () => {
    expect(render(initial)).toContain(
      '<p class="rwk-scenario" data-rwk="scenario">Record 5 (casey-qa, CHANGES_REQUESTED) rejected T014: capacity 2, two enrolled, and T014 accepted a third (FR-002).</p>',
    );
  });

  it("choices.areTwoUnpressedButtonsAndNothingElseIsShownYet", () => {
    const markup = render(initial);

    expect(markup).toContain('<div class="l24-actions" role="group" aria-label="What to do about T014">');
    expect(markup).toMatch(/aria-pressed="false">Project T014 again<\/button>/);
    expect(markup).toMatch(/aria-pressed="false">Add and validate T016<\/button>/);
    expect(markup).not.toContain('data-rwk="again"');
    expect(markup).not.toContain('data-rwk="supersede"');
    expect(markup).not.toContain("Resume only");
    expect(markup).not.toContain("Start fresh QA");
  });

  it("alternatives.areInAClosedDrawerWhoseSummaryNamesBoth", () => {
    const markup = render(initial);

    expect(markup).toContain('<details class="l24-more rwk-alt" data-rwk="alternatives"><summary>Alternatives: a scope change, a second rejection</summary>');
    expect(markup).not.toMatch(/<details[^>]*\sopen/);
  });

  it("alternatives.startWithImplementationPressedAndTheSeededRound", () => {
    const markup = render(initial);

    expect(pressed(markup)).toEqual(["implementation"]);
    expect(markup).toContain("5 records, 1 QA rejection, round 1 of 2.");
    expect(markup).toContain("PR #42 → Dana / Rework");
    expect(markup).not.toContain("illustrative");
  });
});

describe("project T014 again", () => {
  const again = (): string => render({ ...initial, choice: "again" });

  it("choice.isPressedAndShowsNothingCreatedWhetherTheIssueIsOpenOrClosed", () => {
    const markup = again();

    expect(pressed(markup)).toEqual(["Project T014 again", "implementation"]);
    expect(text(block(markup, "again"))).toContain("✕ Project T014 again creates nothing.");
    expect(markup).toContain('<li data-rwk-issue="open">Its issue is open: T014 is skipped, 0 created.</li>');
    expect(markup).toContain('<li data-rwk-issue="closed">Its issue is closed: T014 is skipped, 0 created.</li>');
    expect(markup).toContain("taskstoissues skips an id already in an issue title.");
  });

  it("choice.offersNoTaskToValidateAndNoNextMove", () => {
    expect(again()).not.toContain('data-rwk="supersede"');
    expect(again()).not.toContain("Resume only");
  });
});

describe("add and validate T016", () => {
  const added = (): string => render({ ...initial, choice: "new" });

  it("validator.saysT016PassesAndSupersedesT014", () => {
    expect(text(block(added(), "supersede"))).toContain("✓ T016 passes the validator: it supersedes T014.");
  });

  it("issues.areTheOldOneClosedWithItsTitleUnchangedAndTheNewOneLinkingIt", () => {
    const markup = added();

    expect(markup).toContain('<li class="rwk-issue is-closed" data-rwk-issue="T014"><strong>T014: Create the capacity rule</strong> <span class="l24-tag">closed, title unchanged</span></li>');
    expect(markup).toContain('<li class="rwk-issue is-new" data-rwk-issue="T016"><strong>T016: Fix the boundary</strong> <span class="l24-tag">new, links the T014 issue with Supersedes</span></li>');
  });

  it("issues.readAsWordsNotRunTogetherForAReaderWhoGetsTheTextWithoutTheStyles", () => {
    const rows = [...added().matchAll(/<li class="rwk-issue[^"]*" data-rwk-issue="[^"]*">([\s\S]*?)<\/li>/g)].map((match) => (match[1] ?? "").replace(/<[^>]*>/g, ""));

    expect(rows).toEqual(["T014: Create the capacity rule closed, title unchanged", "T016: Fix the boundary new, links the T014 issue with Supersedes"]);
  });

  it("prompt.sitsInAClosedDisclosureAndCarriesTheRealReworkKeyQasFindingAndTheTighterConstraint", () => {
    const markup = added();
    const drawer = /<details class="l24-more" data-rwk="prompt-drawer"><summary>T016 task prompt: rework\/T016<\/summary>[\s\S]*?<\/details>/.exec(markup)?.[0] ?? "";
    const prompt = text(/<dl class="rwk-fields" data-rwk="prompt">[\s\S]*?<\/dl>/.exec(drawer)?.[0] ?? "");

    expect(drawer.length).toBeGreaterThan(0);
    expect(drawer).not.toMatch(/<details[^>]*\sopen/);
    expect(prompt).toContain("key 001-enrollment-cap/rework/T016/3f9a2c1e");
    expect(prompt).toContain("context specs/001-enrollment-cap/qa-review.md carries QA's finding");
    expect(prompt).toContain("constraint Change the comparison only. Do not touch the tests to make them pass.");
    expect(markup).not.toContain("implement/T016");
  });

  it("preview.isStagedNothingAppliedAndShowsDanaOnCopilotCliWithReworkOnPr42InFourFields", () => {
    const markup = added();
    const preview = text(/<dl class="rwk-fields" data-rwk="preview">[\s\S]*?<\/dl>/.exec(markup)?.[0] ?? "");

    expect(markup).toContain("Staged preview, nothing applied");
    expect(preview).toBe("Target PR #42 Notify / work surface Dana (dana-dev) · Copilot CLI Reviewers Blake (blake-lead), Dana (dana-dev) Project status Rework");
  });

  it("nextMoves.stateThatFreshQaAssumesDanaAppliedT016AndAreTwoUnpressedButtons", () => {
    const markup = added();

    expect(markup).toContain('<p class="l24-soft" data-rwk="after-fix">Assume Dana applied T016 on PR #42:</p>');
    expect(markup).toMatch(/aria-pressed="false">Resume only<\/button>/);
    expect(markup).toMatch(/aria-pressed="false">Start fresh QA<\/button>/);
    expect(markup).not.toContain('data-rwk="next"');
  });
});

describe("resume only and start fresh QA", () => {
  it("resumeOnly.saysItAsksTheGateAgainAndDoesNotRunQa", () => {
    const markup = render({ ...initial, choice: "new", next: "resume" });
    const next = block(markup, "next");

    expect(pressed(markup)).toContain("Resume only");
    expect(next).toContain('data-rwk-next="resume"');
    expect(text(next)).toContain("Resume only asks the gate again; does not run QA.");
    expect(text(next)).toContain("review-qa asks again with no new verdict on file, so the rejection stands: round 1 of 2.");
    expect(next).not.toContain("Reads:");
  });

  it("startFreshQa.listsTheSpecTheDiffAndTasksAsInputsAndStatesDanaAppliedT016", () => {
    const markup = render({ ...initial, choice: "new", next: "qa" });
    const next = text(block(markup, "next"));

    expect(pressed(markup)).toContain("Start fresh QA");
    expect(next).toContain("Start fresh QA (after Dana applies T016): a new process, not this chat.");
    expect(next).toContain("Reads: specs/001-enrollment-cap/spec.md , the PR #42 diff , specs/001-enrollment-cap/tasks.md .");
    expect(next).toContain("Does not read: the implementer's summary, the chat transcript, the PR description.");
  });
});

describe("the alternatives", () => {
  it("scopeChange.routesToBlakeOnPr42EscalatesToHimAndSaysQaWaitsForHisReview", () => {
    const markup = render({ ...initial, classification: "spec-scope" });
    const handoff = text(block(markup, "handoff"));

    expect(pressed(markup)).toEqual(["spec-scope"]);
    expect(handoff).toContain("PR #42 → Blake / Spec re-review");
    expect(handoff).toContain("escalated_to @blake-lead .");
    expect(handoff).toContain("Blake re-reviews the change on the PR before QA resumes.");
  });

  it("duplicateReject.isOneRecordSoRoundTwoIsNotUsedUpAndTheMarkIsNotARefusal", () => {
    const markup = render({ ...initial, duplicate: true });
    const counted = block(markup, "counted");

    expect(pressed(markup)).toContain("Post a duplicate reject");
    expect(text(counted)).toBe("✓ 5 records, 1 QA rejection, round 1 of 2. The same decision posted twice is one record.");
    expect(markup).not.toContain("illustrative");
  });

  it("distinctReject.reachesTheCapWithAWordAndAMarkAndSaysTheSecondReviewIsIllustrative", () => {
    const markup = render({ ...initial, distinct: true });
    const counted = block(markup, "counted");

    expect(pressed(markup)).toContain("Post a distinct second reject");
    expect(counted).toContain('<span class="l24-tag is-bad">✕ </span>');
    expect(text(counted)).toContain("6 records, 2 QA rejections, round 2 of 2. Cap reached. T016's stop rule: Round 2 of 2. If QA rejects again, escalate to the review-spec owner.");
    expect(markup).toContain("The fixture holds one QA rejection, so this second review is illustrative and its blob SHA is made up.");
  });
});

describe("markup hygiene", () => {
  const states = (): State[] => [
    initial,
    { ...initial, choice: "again" },
    { ...initial, choice: "new", next: "qa", classification: "spec-scope", duplicate: true, distinct: true },
  ];

  it("classes.neverUseTheNamesTheCardTestsLookFor", () => {
    for (const state of states()) {
      const classes = [...render(state).matchAll(/class="([^"]*)"/g)].flatMap((match) => (match[1] ?? "").split(/\s+/));

      for (const reserved of ["snippet", "note", "verify-card", "quiz"]) expect(classes, reserved).not.toContain(reserved);
      expect(classes.filter((token) => token === "idg" || token.startsWith("idg-"))).toEqual([]);
    }
  });

  it("controls.neverUseTheLabelsTheStudiosOwnCardsUse", () => {
    for (const state of states()) {
      const markup = render(state);
      for (const label of ["Run it ▸", "Insert for me ▸", "Written ✓", "Verify ▸", "Verify again", "Check answer ▸", "Mark complete ▸", "Send to Copilot ▸"]) {
        expect(markup, label).not.toContain(label);
      }
    }
  });

  it("buttons.areAllRealButtonsOfTypeButtonAndEveryChoiceCarriesAriaPressed", () => {
    for (const state of states()) {
      const buttons = [...render(state).matchAll(/<button\b[^>]*>/g)].map((match) => match[0]);

      expect(buttons.length).toBeGreaterThan(4);
      for (const button of buttons) {
        expect(button).toContain('type="button"');
        expect(button).toMatch(/aria-pressed="(true|false)"/);
      }
    }
  });
});
