import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";

/**
 * The break-and-repair editor as the learner receives it, in each state that matters: healthy, with a fourth file, with a protected file,
 * with a model name in tier. These render the editor's markup (client/src/labs/sims/lab24/TaskEditorParts.tsx) on the server the way
 * phase6-rendered does, so a component that reached for window or document while rendering fails here, and read the markup for what a
 * learner and a screen reader are given: labels, pressed states, the problem beside its field, the one Repair button, and the preview.
 * What a click does is the state machine's (lab24-task-editor.test.ts) and the browser acceptance test's (tests/labs/studio-sim-lab24.mjs).
 */

const here = dirname(fileURLToPath(import.meta.url));
const sims = resolve(here, "../../client/src/labs/sims/lab24");

interface State {
  added: readonly string[];
  tier: string;
}

interface Parts {
  EditorBody: (props: { state: State; act: () => void; id: string }) => JSX.Element;
  focusTargetId: (field: "owned_files" | "tier", id: string) => string;
}

interface Editor {
  initialEditor: State;
}

let parts: Parts;
let initial: State;

beforeAll(async () => {
  parts = await vi.importActual<Parts>(resolve(sims, "TaskEditorParts.tsx"));
  ({ initialEditor: initial } = await vi.importActual<Editor>(resolve(sims, "task-editor-state.ts")));
});

const render = (state: State): string => renderToStaticMarkup(createElement(parts.EditorBody, { state, act: () => undefined, id: "t" }));

const DISPATCH =
  '{"agent":"task-executor","tier":"standard","model":"claude-sonnet-5","fallback_model":"claude-opus-5.5","execution":"agent"}';

const field = (markup: string, name: string): string =>
  new RegExp(`<(?:fieldset|div) class="ted-field" data-ted="${name}"[\\s\\S]*?(?=<(?:fieldset|div) class="ted-field"|<div class="l24-result)`).exec(markup)?.[0] ?? "";

const pressed = (markup: string): string[] =>
  [...markup.matchAll(/<button[^>]*class="l24-btn ted-file"[^>]*aria-pressed="(true|false)"[^>]*>([^<]*)<\/button>/g)]
    .filter((match) => match[1] === "true")
    .map((match) => match[2] ?? "");

describe("the healthy editor", () => {
  it("owned_files.opensWithTheFileOnTheTaskLineLockedAndNothingElseTakenOn", () => {
    const owned = field(render(initial), "owned_files");

    expect(owned).toContain("<code>owned_files</code>");
    expect(owned).toContain("1 of 3 allowed");
    expect(owned).toContain('data-ted="locked"');
    expect(owned).toContain("<code>src/services/enrollment-cap.ts</code>");
    expect(owned).toContain("on the task line");
    expect(owned).toContain("do_not_modify: <code>src/entities/course.ts</code>");
    expect(pressed(render(initial))).toEqual([]);
  });

  it("owned_files.offersFourFilesAsPressableToggles", () => {
    const toggles = [...render(initial).matchAll(/<button[^>]*class="l24-btn ted-file"[^>]*aria-pressed="false"[^>]*>([^<]*)<\/button>/g)].map(
      (match) => match[1],
    );

    expect(toggles).toEqual(["src/routes/students.ts", "src/repos/student-repo.ts", "tests/student-repo.test.ts", "src/entities/course.ts"]);
  });

  it("tier.isALabelledTextFieldHoldingStandardWithTheFallbackShownBesideIt", () => {
    const tier = field(render(initial), "tier");

    expect(tier).toMatch(/<label class="ted-legend" for="t-tier-input"><code>tier<\/code><\/label>/);
    expect(tier).toMatch(/<input id="t-tier-input"[^>]*type="text"[^>]*value="standard"/);
    expect(tier).not.toContain("aria-invalid");
    expect(tier).toContain("fallback_tier: <code>premium</code>");
  });

  it("preview.isLabelledRegistryResolvedAndPutsTheRawDispatchJsonInAClosedDisclosure", () => {
    const markup = render(initial);
    const preview = /<div class="l24-result is-ok" data-ted="preview">[\s\S]*?<\/details><\/div>/.exec(markup)?.[0] ?? "";

    expect(preview).toContain("Registry-resolved dispatch preview");
    expect(preview).toContain("Nothing ran.");
    expect(preview).toContain("tier <code>standard</code> → <code>claude-sonnet-5</code>, fallback_tier <code>premium</code> → <code>claude-opus-5.5</code>");
    expect(preview).toContain(`<details class="l24-more"><summary>Dispatch JSON</summary><pre class="l24-pre" data-ted="dispatch">${DISPATCH.replace(/"/g, "&quot;")}</pre></details>`);
    expect(markup).not.toContain('data-ted="blocked"');
  });

  it("drawers.thePromptDrawerSaysAcceptanceIsTheInstructionForJudgingTheResultAndNotATestThePreviewRan", () => {
    const prompt = /<summary>Plain-language prompt<\/summary>[\s\S]*?<\/details>/.exec(render(initial))?.[0] ?? "";

    expect(prompt).toContain("Done when `npm test` gives: exit 0");
    expect(prompt).toContain("Acceptance is the instruction for judging the result. The preview did not run <code>npm test</code>.");
  });

  it("drawers.holdTheGeneratedYamlAndThePlainLanguagePromptClosed", () => {
    const markup = render(initial);

    expect(markup).toMatch(/<details class="l24-more"><summary>Generated YAML<\/summary><pre class="l24-pre" data-ted="yaml">objective: /);
    expect(markup).toMatch(/<details class="l24-more"><summary>Plain-language prompt<\/summary><pre class="l24-pre" data-ted="prompt">Decide whether/);
    expect(markup).not.toMatch(/<details[^>]*\sopen/);
  });
});

describe("a fourth owned file", () => {
  const four = (): string => render({ ...initial, added: ["src/routes/students.ts", "src/repos/student-repo.ts", "tests/student-repo.test.ts"] });

  it("owned_files.countsFourOfThreeAndShowsTheSizingErrorBesideTheFieldWithOneRepair", () => {
    const owned = field(four(), "owned_files");

    expect(owned).toContain("4 of 3 allowed");
    expect(pressed(four())).toEqual(["src/routes/students.ts", "src/repos/student-repo.ts", "tests/student-repo.test.ts"]);
    expect(owned).toMatch(/<li data-ted="error"><span aria-hidden="true">✕ <\/span>sizing: more than 3 owned files, split the task<\/li>/);
    expect(owned.match(/>Repair<\/button>/g)).toHaveLength(1);
  });

  it("owned_files.theRepairButtonAndTheFieldsetAreDescribedByTheListOfProblems", () => {
    const owned = field(four(), "owned_files");
    const listId = /<ul id="([^"]+)"/.exec(owned)?.[1];

    expect(listId).toBe("t-owned");
    expect(owned).toContain(`aria-describedby="${listId}"`);
    expect(owned.match(new RegExp(`aria-describedby="${listId}"`, "g"))).toHaveLength(2);
  });

  it("preview.isBlockedNamesNoDispatchAndLocksThePrompt", () => {
    const markup = four();

    expect(markup).toContain('<div class="l24-result is-bad" data-ted="blocked">');
    expect(markup).toContain("Preview blocked.");
    expect(markup).not.toContain('data-ted="preview"');
    expect(markup).not.toContain('data-ted="dispatch"');
    expect(markup).not.toContain("Plain-language prompt");
    expect(markup).not.toContain("claude-sonnet-5");
  });

  it("tier.hasNoProblemBecauseTheBreakIsInOwnedFiles", () => {
    expect(field(four(), "tier")).not.toContain('data-ted="problems"');
  });
});

describe("a protected path in owned_files", () => {
  it("owned_files.showsTheOverlapErrorNamingTheFileAndTheToggleIsPressed", () => {
    const markup = render({ ...initial, added: ["src/entities/course.ts"] });

    expect(pressed(markup)).toEqual(["src/entities/course.ts"]);
    expect(field(markup, "owned_files")).toContain("src/entities/course.ts is both owned and do-not-modify");
    expect(markup).toContain('data-ted="blocked"');
  });
});

describe("a model name in tier", () => {
  const literal = (): string => render({ ...initial, tier: "claude-sonnet-5" });

  it("tier.isMarkedInvalidDescribedByItsProblemAndShowsTheValidatorsSentenceWithOneRepair", () => {
    const tier = field(literal(), "tier");

    expect(tier).toMatch(/<input id="t-tier-input"[^>]*value="claude-sonnet-5"/);
    expect(tier).toContain('aria-invalid="true"');
    expect(tier).toContain('aria-describedby="t-tier"');
    expect(tier).toContain('<ul id="t-tier">');
    expect(tier).toContain("tier claude-sonnet-5 is not a registry tier (cheap, standard, premium)");
    expect(tier.match(/>Repair<\/button>/g)).toHaveLength(1);
  });

  it("owned_files.hasNoProblemBecauseTheBreakIsInTier", () => {
    expect(field(literal(), "owned_files")).not.toContain('data-ted="problems"');
    expect(literal()).toContain('data-ted="blocked"');
  });

  it("tier.anEmptyTierIsAMissingFieldAndOnlyThat", () => {
    const empty = render({ added: ["src/entities/course.ts", "src/routes/students.ts"], tier: "" });

    expect(field(empty, "tier")).toContain("missing fields: tier");
    expect(field(empty, "owned_files")).not.toContain('data-ted="problems"');
  });
});

describe("the controls a repair hands keyboard focus to", () => {
  // Repair is the one control that disappears when it has done its job. A keyboard user who pressed it would be left on nothing, so the
  // component moves focus to the first control of the field it repaired. These are the ids it moves it to; the browser test proves it does.
  it("focusTargetId.namesTheFirstFileToggleAndTheTierInputAndBothExistInTheMarkup", () => {
    const markup = render(initial);

    expect(parts.focusTargetId("owned_files", "t")).toBe("t-owned-first");
    expect(parts.focusTargetId("tier", "t")).toBe("t-tier-input");
    expect(/<button[^>]*\sid="t-owned-first"[^>]*>([^<]*)<\/button>/.exec(markup)?.[1]).toBe("src/routes/students.ts");
    expect(/<input id="t-tier-input"/.test(markup)).toBe(true);
  });

  it("everyId.isUniqueInEveryState", () => {
    const states: State[] = [
      initial,
      { ...initial, added: ["src/routes/students.ts", "src/repos/student-repo.ts", "tests/student-repo.test.ts"] },
      { added: ["src/entities/course.ts"], tier: "claude-sonnet-5" },
    ];

    for (const state of states) {
      const ids = [...render(state).matchAll(/\sid="([^"]+)"/g)].map((match) => match[1]);

      expect(ids.length).toBeGreaterThan(1);
      expect(new Set(ids).size, ids.join(", ")).toBe(ids.length);
    }
  });
});

describe("markup hygiene", () => {
  const states = (): State[] => [
    initial,
    { ...initial, added: ["src/routes/students.ts", "src/repos/student-repo.ts", "tests/student-repo.test.ts"] },
    { ...initial, tier: "claude-sonnet-5" },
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

  it("buttons.areAllRealButtonsOfTypeButton", () => {
    for (const state of states()) {
      const buttons = [...render(state).matchAll(/<button\b[^>]*>/g)].map((match) => match[0]);

      expect(buttons.length).toBeGreaterThan(0);
      for (const button of buttons) expect(button).toContain('type="button"');
    }
  });

  it("everyToggle.carriesAriaPressed", () => {
    const toggles = [...render(initial).matchAll(/<button[^>]*class="l24-btn ted-file"[^>]*>/g)].map((match) => match[0]);

    expect(toggles).toHaveLength(4);
    for (const toggle of toggles) expect(toggle).toMatch(/aria-pressed="(true|false)"/);
  });
});
