import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Children, isValidElement, type ReactElement, type ReactNode } from "react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { resetSandbox, writeWorkspaceFile } from "../src/sandbox.js";
import { runTerminalLine } from "../src/sim-terminal.js";

/**
 * The Lab 24 break-and-repair editor's pure logic (client/src/labs/sims/lab24/task-editor-state.ts and task-editor-view.ts): what each edit
 * does, what the validator subset says about it, when the preview is blocked and what it shows when it is not. The component only draws
 * this. That the checks are the real validator's is lab24-task-parity.test.ts's job; this file pins what the learner sees, and that the
 * bench's own validator agrees about which edits break the task.
 */

const here = dirname(fileURLToPath(import.meta.url));
const client = resolve(here, "../../client/src");
const sims = resolve(client, "labs/sims/lab24");

interface State {
  added: readonly string[];
  tier: string;
}

type Action =
  | { type: "toggle"; file: string }
  | { type: "tier"; value: string }
  | { type: "repair"; field: "owned_files" | "tier" };

interface View {
  files: { path: string; pressed: boolean; protectedPath: boolean }[];
  ownedCount: number;
  ownedProblems: string[];
  tierProblems: string[];
  blocked: boolean;
  preview?: { tier: string; model: string; fallbackTier: string; fallbackModel: string; dispatch: string };
  yaml: string;
  promptText?: string;
  message: string;
}

interface Editor {
  PRIMARY_FILE: string;
  CANDIDATE_FILES: string[];
  initialEditor: State;
  sanitizeTier: (value: string) => string;
  editorReducer: (state: State, action: Action) => State;
  promptOf: (state: State) => Record<string, unknown> & { owned_files: string[]; tier: string };
}

interface EditorViewModule {
  viewOf: (state: State) => View;
  announcementFor: (action: Action, before: View, after: View) => string | undefined;
}

interface Rules {
  yamlOf: (prompt: unknown) => string;
}

let editor: Editor;
let view: EditorViewModule;
let rules: Rules;

beforeAll(async () => {
  editor = await vi.importActual<Editor>(resolve(sims, "task-editor-state.ts"));
  view = await vi.importActual<EditorViewModule>(resolve(sims, "task-editor-view.ts"));
  rules = await vi.importActual<Rules>(resolve(sims, "task-rules.ts"));
});

const HEALTHY_DISPATCH =
  '{"agent":"task-executor","tier":"standard","model":"claude-sonnet-5","fallback_model":"claude-opus-5.5","execution":"agent"}';

const STUDENTS = "src/routes/students.ts";
const REPO = "src/repos/student-repo.ts";
const TESTS = "tests/student-repo.test.ts";
const COURSE = "src/entities/course.ts";

const run = (...actions: Action[]): State => actions.reduce(editor.editorReducer, editor.initialEditor);
const toggles = (...files: string[]): Action[] => files.map((file) => ({ type: "toggle", file }));
const viewAfter = (...actions: Action[]): View => view.viewOf(run(...actions));

describe("the starting point is the healthy T014", () => {
  it("initialEditor.ownsOnlyTheFileOnTheTaskLineAndNamesTheStandardTier", () => {
    expect(editor.initialEditor).toEqual({ added: [], tier: "standard" });
    expect(editor.PRIMARY_FILE).toBe("src/services/enrollment-cap.ts");
  });

  it("candidates.areThreeFilesThatExistInTheWorkspaceAndTheProtectedOneLast", () => {
    expect(editor.CANDIDATE_FILES).toEqual([STUDENTS, REPO, TESTS, COURSE]);
  });

  it("viewOf.theHealthyTask.isNotBlockedAndPreviewsTheExactBenchDispatch", () => {
    const healthy = view.viewOf(editor.initialEditor);

    expect(healthy.blocked).toBe(false);
    expect(healthy.ownedProblems).toEqual([]);
    expect(healthy.tierProblems).toEqual([]);
    expect(healthy.preview).toEqual({
      tier: "standard",
      model: "claude-sonnet-5",
      fallbackTier: "premium",
      fallbackModel: "claude-opus-5.5",
      dispatch: HEALTHY_DISPATCH,
    });
  });

  it("viewOf.theHealthyTask.showsTheFilesWithNoneChosenAndCountsOneOfThree", () => {
    const healthy = view.viewOf(editor.initialEditor);

    expect(healthy.files).toEqual([
      { path: STUDENTS, pressed: false, protectedPath: false },
      { path: REPO, pressed: false, protectedPath: false },
      { path: TESTS, pressed: false, protectedPath: false },
      { path: COURSE, pressed: false, protectedPath: true },
    ]);
    expect(healthy.ownedCount).toBe(1);
  });

  it("viewOf.theHealthyTask.unlocksThePlainLanguagePromptAndGeneratesTheYaml", () => {
    const healthy = view.viewOf(editor.initialEditor);

    expect(healthy.promptText).toContain("You own only:\n- src/services/enrollment-cap.ts");
    expect(healthy.promptText).toContain("Done when `npm test` gives: exit 0");
    expect(healthy.yaml).toBe(rules.yamlOf(editor.promptOf(editor.initialEditor)));
  });
});

describe("each edit", () => {
  it("toggle.aCandidate.addsItAndAgainRemovesIt", () => {
    expect(run({ type: "toggle", file: STUDENTS }).added).toEqual([STUDENTS]);
    expect(run({ type: "toggle", file: STUDENTS }, { type: "toggle", file: STUDENTS }).added).toEqual([]);
  });

  it("toggle.severalCandidates.areKeptInTheOrderTheyWereAdded", () => {
    expect(run(...toggles(TESTS, STUDENTS)).added).toEqual([TESTS, STUDENTS]);
    expect(run(...toggles(TESTS, STUDENTS, TESTS)).added).toEqual([STUDENTS]);
  });

  it("toggle.aFileThatIsNotACandidate.changesNothing", () => {
    const before = editor.initialEditor;

    expect(editor.editorReducer(before, { type: "toggle", file: "src/other.ts" })).toBe(before);
    expect(editor.editorReducer(before, { type: "toggle", file: editor.PRIMARY_FILE })).toBe(before);
  });

  it("tier.typing.setsTheTierAsTyped", () => {
    expect(run({ type: "tier", value: "claude-sonnet-5" }).tier).toBe("claude-sonnet-5");
    expect(run({ type: "tier", value: "" }).tier).toBe("");
  });

  it("tier.charactersThatCannotBeInATierOrAModelId.areDroppedAndTheLengthIsCapped", () => {
    expect(editor.sanitizeTier("claude sonnet:5 # x")).toBe("claudesonnet5x");
    expect(editor.sanitizeTier("gpt-5.4_mini")).toBe("gpt-5.4_mini");
    expect(editor.sanitizeTier("a".repeat(80))).toHaveLength(40);
  });

  it("tier.theSameValue.changesNothing", () => {
    const before = editor.initialEditor;

    expect(editor.editorReducer(before, { type: "tier", value: "standard" })).toBe(before);
  });
});

describe("a fourth owned file", () => {
  it("viewOf.threeFilesInAll.isStillWithinTheRule", () => {
    const three = viewAfter(...toggles(STUDENTS, REPO));

    expect(three.blocked).toBe(false);
    expect(three.ownedCount).toBe(3);
  });

  it("viewOf.aFourthFile.isASizingErrorOnOwnedFilesAndBlocksThePreview", () => {
    const four = viewAfter(...toggles(STUDENTS, REPO, TESTS));

    expect(four.ownedCount).toBe(4);
    expect(four.ownedProblems).toEqual(["sizing: more than 3 owned files, split the task"]);
    expect(four.tierProblems).toEqual([]);
    expect(four.blocked).toBe(true);
    expect(four.preview).toBeUndefined();
    expect(four.promptText).toBeUndefined();
  });

  it("viewOf.theGeneratedYaml.showsTheFourFilesWhileTheTaskIsBroken", () => {
    const four = viewAfter(...toggles(STUDENTS, REPO, TESTS));

    expect(four.yaml).toContain(`owned_files:\n  - src/services/enrollment-cap.ts\n  - ${STUDENTS}\n  - ${REPO}\n  - ${TESTS}\n`);
  });
});

describe("a protected path in owned_files", () => {
  it("viewOf.theProtectedFile.isAnOverlapErrorNamingItAndBlocksThePreview", () => {
    const protectedOne = viewAfter(...toggles(COURSE));

    expect(protectedOne.ownedProblems).toEqual(["src/entities/course.ts is both owned and do-not-modify"]);
    expect(protectedOne.blocked).toBe(true);
    expect(protectedOne.preview).toBeUndefined();
  });

  it("viewOf.theProtectedFileChip.isPressedAndStillMarkedProtected", () => {
    const chip = viewAfter(...toggles(COURSE)).files.find((file) => file.path === COURSE);

    expect(chip).toEqual({ path: COURSE, pressed: true, protectedPath: true });
  });
});

describe("a literal model name in tier", () => {
  it("viewOf.aModelNameInTier.isATierErrorNamingTheRealTiersAndBlocksThePreview", () => {
    const literal = viewAfter({ type: "tier", value: "claude-sonnet-5" });

    expect(literal.tierProblems).toEqual(["tier claude-sonnet-5 is not a registry tier (cheap, standard, premium)"]);
    expect(literal.ownedProblems).toEqual([]);
    expect(literal.blocked).toBe(true);
    expect(literal.preview).toBeUndefined();
  });

  it("viewOf.theCheapTier.isValidAndTheRegistryPicksADifferentModel", () => {
    const cheap = viewAfter({ type: "tier", value: "cheap" });

    expect(cheap.blocked).toBe(false);
    expect(cheap.preview).toMatchObject({ tier: "cheap", model: "claude-haiku-5.5", fallbackTier: "premium", fallbackModel: "claude-opus-5.5" });
  });

  it("viewOf.theFallbackTierAsTier.isAFallbackMustDifferErrorShownWithTheTierField", () => {
    const same = viewAfter({ type: "tier", value: "premium" });

    expect(same.tierProblems).toEqual(["fallback_tier must differ from tier"]);
    expect(same.blocked).toBe(true);
  });

  it("viewOf.anEmptyTier.isAMissingFieldAndHidesEveryOtherProblem", () => {
    const empty = viewAfter(...toggles(STUDENTS, REPO, TESTS, COURSE), { type: "tier", value: "" });

    expect(empty.tierProblems).toEqual(["missing fields: tier"]);
    expect(empty.ownedProblems).toEqual([]);
    expect(empty.blocked).toBe(true);
    expect(empty.yaml).toContain("\ntier:\n");
  });

  it("viewOf.twoBreaksAtOnce.areBothShownEachUnderItsOwnField", () => {
    const both = viewAfter(...toggles(COURSE), { type: "tier", value: "claude-sonnet-5" });

    expect(both.ownedProblems).toHaveLength(1);
    expect(both.tierProblems).toHaveLength(1);
    expect(both.blocked).toBe(true);
  });
});

describe("repair", () => {
  const BREAKS: { name: string; actions: Action[]; field: "owned_files" | "tier" }[] = [
    { name: "aFourthFile", actions: toggles(STUDENTS, REPO, TESTS), field: "owned_files" },
    { name: "aProtectedPath", actions: toggles(COURSE), field: "owned_files" },
    { name: "aModelNameInTier", actions: [{ type: "tier", value: "claude-sonnet-5" }], field: "tier" },
    { name: "theFallbackTierAsTier", actions: [{ type: "tier", value: "premium" }], field: "tier" },
    { name: "anEmptyTier", actions: [{ type: "tier", value: "" }], field: "tier" },
  ];

  it.each(BREAKS)("repair.restoresTheExactHealthyViewAndDispatchAfter_$name", ({ actions, field }) => {
    const repaired = view.viewOf(run(...actions, { type: "repair", field }));

    expect(repaired).toEqual(view.viewOf(editor.initialEditor));
    expect(repaired.preview?.dispatch).toBe(HEALTHY_DISPATCH);
  });

  it("repair.theOtherField.leavesAnUnrelatedBreakAlone", () => {
    const state = run(...toggles(COURSE), { type: "tier", value: "claude-sonnet-5" }, { type: "repair", field: "tier" });

    expect(state.tier).toBe("standard");
    expect(state.added).toEqual([COURSE]);
    expect(view.viewOf(state).blocked).toBe(true);
  });

  it("repair.ownedFiles.dropsEveryFileTheLearnerAddedSoAHealthyChoiceMadeBeforeIsGoneToo", () => {
    expect(run(...toggles(STUDENTS), { type: "repair", field: "owned_files" }).added).toEqual([]);
  });

  it("repair.nothingToRepair.changesNothing", () => {
    const before = editor.initialEditor;

    expect(editor.editorReducer(before, { type: "repair", field: "owned_files" })).toBe(before);
    expect(editor.editorReducer(before, { type: "repair", field: "tier" })).toBe(before);
  });

  it("reset.aNewEditor.isTheHealthyViewAgain", () => {
    expect(view.viewOf(editor.initialEditor).preview?.dispatch).toBe(HEALTHY_DISPATCH);
  });
});

describe("what the live region says", () => {
  const announce = (before: Action[], action: Action): string | undefined => {
    const state = run(...before);
    return view.announcementFor(action, view.viewOf(state), view.viewOf(editor.editorReducer(state, action)));
  };

  it("announcementFor.aBreak.saysWhatIsWrongAndThatThePreviewIsBlocked", () => {
    const said = announce(toggles(STUDENTS, REPO), { type: "toggle", file: TESTS });

    expect(said).toContain("sizing: more than 3 owned files, split the task");
    expect(said).toContain("Preview blocked");
  });

  it("announcementFor.aRepair.saysThePreviewIsBackAndNamesTheResolvedModels", () => {
    const said = announce(toggles(STUDENTS, REPO, TESTS), { type: "repair", field: "owned_files" });

    expect(said).toContain("Repaired");
    expect(said).toContain("standard");
    expect(said).toContain("claude-sonnet-5");
    expect(said).toContain("claude-opus-5.5");
  });

  it("announcementFor.aValidEditThatKeepsThePreview.saysTheNewResolution", () => {
    const said = announce([], { type: "toggle", file: STUDENTS });

    expect(said).toContain("No problems");
  });

  it("announcementFor.typingMoreOfAWrongTier.isQuietBecauseNothingNewIsTrue", () => {
    expect(announce([{ type: "tier", value: "cl" }], { type: "tier", value: "cla" })).toBeUndefined();
    expect(announce([{ type: "tier", value: "claude-sonnet-" }], { type: "tier", value: "claude-sonnet-5" })).toBeUndefined();
  });

  it("announcementFor.typingTheFirstWrongCharacter.saysThePreviewIsBlocked", () => {
    expect(announce([], { type: "tier", value: "standardx" })).toContain("Preview blocked");
  });

  it("announcementFor.typingTheTierBackToAGoodOne.saysThePreviewIsBack", () => {
    expect(announce([{ type: "tier", value: "standardx" }], { type: "tier", value: "standard" })).toContain("No problems");
  });

  it("announcementFor.anActionThatChangedNothing.saysNothing", () => {
    expect(announce([], { type: "repair", field: "tier" })).toBeUndefined();
  });
});

// ── the editor's YAML is the card's YAML, and the bench's validator agrees about what is broken ─────────────────────────────────────

interface Step {
  key: string;
  body: ReactNode;
}

interface Props {
  children?: ReactNode;
  path?: string;
  content?: string;
}

function elements(node: ReactNode): ReactElement<Props>[] {
  return Children.toArray(node).flatMap((child) => {
    if (!isValidElement<Props>(child)) return [];
    return [child, ...elements(child.props.children)];
  });
}

describe("the editor and the bench card", () => {
  it("yaml.theHealthyEditor.isTheT014BlockTheBenchCardWritesLineForLine", async () => {
    const curriculum = await vi.importActual<{ labs: { id: string; steps: Step[] }[] }>(resolve(client, "labs/index.ts"));
    const step = curriculum.labs.find((lab) => lab.id === "lab24")?.steps.find((candidate) => candidate.key === "lab24/task-prompt");
    const card = elements(step?.body).find((element) => element.props.path === "specs/001-enrollment-cap/tasks.md");
    const block = /```yaml task-prompt\n([\s\S]*?)\n\s*```/.exec(card?.props.content ?? "")?.[1] ?? "";

    expect(block.split("\n").map((line) => line.replace(/^ {2}/, "")).join("\n")).toBe(view.viewOf(editor.initialEditor).yaml);
  });
});

describe("the bench's validator agrees about which edits break the task", () => {
  beforeEach(() => {
    resetSandbox();
  });

  const tasksFile = (yaml: string): string =>
    [
      "# Tasks: 001-enrollment-cap",
      "",
      "- [ ] T014 [US1] Create the capacity rule in `src/services/enrollment-cap.ts`",
      "",
      "  ```yaml task-prompt",
      ...yaml.split("\n").map((line) => `  ${line}`),
      "  ```",
      "",
    ].join("\n");

  const bench = (state: State): { ok: boolean; text: string } => {
    writeWorkspaceFile("specs/001-enrollment-cap/tasks.md", tasksFile(view.viewOf(state).yaml));
    const result = runTerminalLine(
      "node labs/fixtures/lab24/contoso-sdlc/scripts/validate-tasks.mjs specs/001-enrollment-cap/tasks.md --dispatch T014",
      "shell",
    );
    return {
      ok: result.blocks.every((block) => block.tone !== "error"),
      text: result.blocks.map((block) => block.text).join("\n"),
    };
  };

  it("bench.theHealthyEditor.printsTheDispatchThePreviewShows", () => {
    expect(bench(editor.initialEditor)).toEqual({ ok: true, text: HEALTHY_DISPATCH });
  });

  it("bench.aValidEditThatChangesTheModel.printsTheDispatchThePreviewShows", () => {
    const cheap = run({ type: "tier", value: "cheap" });

    expect(bench(cheap).text).toBe(view.viewOf(cheap).preview?.dispatch);
  });

  it.each([
    { name: "aFourthFile", actions: toggles(STUDENTS, REPO, TESTS), says: "sizing: more than 3 owned files, split the task" },
    { name: "aProtectedPath", actions: toggles(COURSE), says: "src/entities/course.ts is both owned and do-not-modify" },
    { name: "aModelNameInTier", actions: [{ type: "tier", value: "claude-sonnet-5" } as Action], says: "tier claude-sonnet-5 is not a registry tier" },
    { name: "theFallbackTierAsTier", actions: [{ type: "tier", value: "premium" } as Action], says: "fallback_tier must differ from tier" },
  ])("bench.isRefusedBothHereAndByTheBenchWithTheSameFieldError_$name", ({ actions, says }) => {
    const state = run(...actions);

    const benched = bench(state);

    expect(view.viewOf(state).blocked).toBe(true);
    expect(benched.ok).toBe(false);
    expect(benched.text).toContain(says);
    expect(benched.text).not.toContain('"agent"');
  });
});
