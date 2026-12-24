import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it, vi } from "vitest";

/**
 * The Lab 24 task-prompt rules the browser can run (client/src/labs/sims/lab24/task-rules.ts), tested directly: the checks the break-and-
 * repair editor and the rework simulation trip, the dispatch the registry resolves, the plain-language prompt and the YAML the editor
 * generates. That they agree with the real validate-tasks.mjs is lab24-task-parity.test.ts's job; this file pins what each one says.
 */

const here = dirname(fileURLToPath(import.meta.url));
const sims = resolve(here, "../../client/src/labs/sims/lab24");

interface Prompt {
  id: string;
  text: string;
  objective: string;
  deliverable: string;
  sizing: { self_sufficient: boolean };
  context: string[];
  fresh_session: boolean;
  constraints: string[];
  do_not_modify: string[];
  owned_files: string[];
  agent: string;
  tier: string;
  fallback_tier: string;
  acceptance: { command: string; expect: string };
  execution: string;
  escalation: { ladder: string[]; retry_budget: number; stop_rule: string };
  supersedes?: string;
  correlation_key: string;
}

interface Problem {
  field: string;
  message: string;
}

interface Rules {
  MAX_OWNED_FILES: number;
  problems: (prompt: Prompt, fileIds: readonly string[]) => Problem[];
  dispatchOf: (prompt: Prompt) => Record<string, string> | undefined;
  renderPrompt: (prompt: Prompt) => string;
  yamlOf: (prompt: Prompt) => string;
}

interface Fixture {
  T014: Prompt;
  T016: Prompt;
  REGISTRY_TIERS: string[];
  TIER_MODEL: Record<string, string>;
}

let rules: Rules;
let fixture: Fixture;

beforeAll(async () => {
  rules = await vi.importActual<Rules>(resolve(sims, "task-rules.ts"));
  fixture = await vi.importActual<Fixture>(resolve(sims, "fixture-task.ts"));
});

const T014_DISPATCH =
  '{"agent":"task-executor","tier":"standard","model":"claude-sonnet-5","fallback_model":"claude-opus-5.5","execution":"agent"}';

const withOwned = (...files: string[]): Prompt => ({
  ...fixture.T014,
  owned_files: [...fixture.T014.owned_files, ...files],
});

const FILE_IDS = ["T014"];

describe("the healthy task prompts", () => {
  it("problems.t014TheNodeAdaptedSeed.hasNone", () => {
    expect(rules.problems(fixture.T014, FILE_IDS)).toEqual([]);
  });

  it("problems.t016TheRealReworkTaskBesideT014.hasNone", () => {
    expect(rules.problems(fixture.T016, ["T014", "T016"])).toEqual([]);
  });

  it("t014.ownsOneFileAndProtectsCourseTs", () => {
    expect(fixture.T014.owned_files).toEqual(["src/services/enrollment-cap.ts"]);
    expect(fixture.T014.do_not_modify).toEqual(["src/entities/course.ts"]);
  });

  it("t016.supersedesT014UnderTheReworkKeyAndCarriesQasFindingInItsContext", () => {
    expect(fixture.T016).toMatchObject({
      id: "T016",
      supersedes: "T014",
      correlation_key: "001-enrollment-cap/rework/T016/3f9a2c1e",
    });
    expect(fixture.T016.context).toContain("specs/001-enrollment-cap/qa-review.md");
    expect(fixture.T016.constraints).toEqual(["Change the comparison only. Do not touch the tests to make them pass."]);
    expect(fixture.T016.escalation.stop_rule).toBe("Round 2 of 2. If QA rejects again, escalate to the review-spec owner.");
  });
});

describe("a fourth owned file", () => {
  it("problems.threeOwnedFiles.isStillWithinTheSizingRule", () => {
    expect(rules.MAX_OWNED_FILES).toBe(3);
    expect(rules.problems(withOwned("src/routes/students.ts", "src/repos/student-repo.ts"), FILE_IDS)).toEqual([]);
  });

  it("problems.aFourthOwnedFile.isASizingProblemOnOwnedFiles", () => {
    const prompt = withOwned("src/routes/students.ts", "src/repos/student-repo.ts", "tests/student-repo.test.ts");

    expect(rules.problems(prompt, FILE_IDS)).toEqual([
      { field: "owned_files", message: "sizing: more than 3 owned files, split the task" },
    ]);
  });

  it("problems.fiveOwnedFiles.sayTheSameOnceAndNeverCountTheExtras", () => {
    const prompt = withOwned("a.ts", "b.ts", "c.ts", "d.ts");

    expect(rules.problems(prompt, FILE_IDS)).toHaveLength(1);
  });
});

describe("a protected path in owned_files", () => {
  it("problems.ownedAndDoNotModify.isAProblemOnOwnedFilesNamingThePath", () => {
    expect(rules.problems(withOwned("src/entities/course.ts"), FILE_IDS)).toEqual([
      { field: "owned_files", message: "src/entities/course.ts is both owned and do-not-modify" },
    ]);
  });

  it("problems.aFileUnderAProtectedDirectory.isCaughtToo", () => {
    const prompt = { ...fixture.T016, owned_files: [...fixture.T016.owned_files, "dotnet/ContosoUniversity.Tests/EnrollmentCapPolicyTests.cs"] };

    expect(rules.problems(prompt, ["T014", "T016"])).toEqual([
      {
        field: "owned_files",
        message: "dotnet/ContosoUniversity.Tests/EnrollmentCapPolicyTests.cs is both owned and do-not-modify",
      },
    ]);
  });

  it("problems.aFileThatOnlySharesAPrefixWithAProtectedFile.isNotProtected", () => {
    expect(rules.problems(withOwned("src/entities/course.tsx"), FILE_IDS)).toEqual([]);
  });

  it("problems.tooManyFilesAndAProtectedOne.reportsSizingThenTheOverlapAsTheValidatorDoes", () => {
    const prompt = withOwned("src/routes/students.ts", "src/repos/student-repo.ts", "src/entities/course.ts");

    expect(rules.problems(prompt, FILE_IDS).map((problem) => problem.message)).toEqual([
      "sizing: more than 3 owned files, split the task",
      "src/entities/course.ts is both owned and do-not-modify",
    ]);
  });
});

describe("a literal model name in tier", () => {
  it("problems.aModelNameInTier.isAProblemOnTierNamingTheRealTiers", () => {
    expect(rules.problems({ ...fixture.T014, tier: "claude-sonnet-5" }, FILE_IDS)).toEqual([
      { field: "tier", message: "tier claude-sonnet-5 is not a registry tier (cheap, standard, premium)" },
    ]);
  });

  it("problems.everyRegistryTierThatDiffersFromTheFallback.isFine", () => {
    for (const tier of ["cheap", "standard"]) {
      expect(rules.problems({ ...fixture.T014, tier }, FILE_IDS), tier).toEqual([]);
    }
  });

  it("problems.theFallbackTierAsTier.isAProblemBecauseTheFallbackMustDiffer", () => {
    expect(rules.problems({ ...fixture.T014, tier: "premium" }, FILE_IDS)).toEqual([
      { field: "fallback_tier", message: "fallback_tier must differ from tier" },
    ]);
  });

  it("problems.aModelNameInFallbackTier.isAProblemOnFallbackTier", () => {
    expect(rules.problems({ ...fixture.T014, fallback_tier: "claude-opus-5.5" }, FILE_IDS)).toEqual([
      { field: "fallback_tier", message: "fallback_tier claude-opus-5.5 is not a registry tier" },
    ]);
  });

  it("problems.anEmptyTier.isAMissingFieldAndNothingElseIsCheckedBecauseTheValidatorStopsThere", () => {
    const prompt = { ...withOwned("a.ts", "b.ts", "c.ts", "src/entities/course.ts"), tier: "" };

    expect(rules.problems(prompt, FILE_IDS)).toEqual([{ field: "tier", message: "missing fields: tier" }]);
  });

  it("problems.theTierProblemComesAfterTheOwnedFilesProblems", () => {
    const prompt = { ...withOwned("src/entities/course.ts"), tier: "claude-sonnet-5" };

    expect(rules.problems(prompt, FILE_IDS).map((problem) => problem.field)).toEqual(["owned_files", "tier"]);
  });
});

describe("supersedes", () => {
  it("problems.supersedesATaskInTheFile.isFine", () => {
    expect(rules.problems(fixture.T016, ["T014", "T016"])).toEqual([]);
  });

  it("problems.supersedesATaskThatIsNotInTheFile.isAProblemOnSupersedes", () => {
    expect(rules.problems(fixture.T016, ["T016"])).toEqual([
      { field: "supersedes", message: "supersedes T014 must name another task in this file" },
    ]);
  });

  it("problems.aTaskThatSupersedesItself.isAProblemToo", () => {
    expect(rules.problems({ ...fixture.T016, supersedes: "T016" }, ["T014", "T016"])).toEqual([
      { field: "supersedes", message: "supersedes T016 must name another task in this file" },
    ]);
  });
});

describe("the dispatch the registry resolves", () => {
  it("dispatchOf.t014.isByteForByteTheBenchsPinnedLine", () => {
    expect(JSON.stringify(rules.dispatchOf(fixture.T014))).toBe(T014_DISPATCH);
  });

  it("dispatchOf.t016.resolvesTheSameTierAndFallbackModels", () => {
    expect(rules.dispatchOf(fixture.T016)).toEqual({
      agent: "task-executor",
      tier: "standard",
      model: "claude-sonnet-5",
      fallback_model: "claude-opus-5.5",
      execution: "agent",
    });
  });

  it("dispatchOf.theCheapTier.resolvesToTheFirstModelOfThatTier", () => {
    expect(rules.dispatchOf({ ...fixture.T014, tier: "cheap" })).toMatchObject({ tier: "cheap", model: "claude-haiku-5.5" });
  });

  it("dispatchOf.aTierThatIsNotInTheRegistry.resolvesNothing", () => {
    expect(rules.dispatchOf({ ...fixture.T014, tier: "claude-sonnet-5" })).toBeUndefined();
    expect(rules.dispatchOf({ ...fixture.T014, fallback_tier: "nope" })).toBeUndefined();
  });

  it("registry.namesTheThreeTiersAndTheFirstModelOfEach", () => {
    expect(fixture.REGISTRY_TIERS).toEqual(["cheap", "standard", "premium"]);
    expect(fixture.TIER_MODEL).toEqual({ cheap: "claude-haiku-5.5", standard: "claude-sonnet-5", premium: "claude-opus-5.5" });
  });
});

describe("the plain-language prompt", () => {
  it("renderPrompt.t014.isTheObjectiveThenEachSectionThenTheKey", () => {
    const sections = rules.renderPrompt(fixture.T014).split("\n\n");

    expect(sections).toEqual([
      "Decide whether one more enrollment fits in a course.",
      "Deliverable: canEnroll(course, currentEnrollments) returning boolean.",
      "Read these first:\n- README.md\n- AGENTS.md",
      "Constraints:\n- Pure function. No database, no HTTP state.",
      "Do not modify:\n- src/entities/course.ts",
      "You own only:\n- src/services/enrollment-cap.ts",
      "Done when `npm test` gives: exit 0",
      "If blocked: self-heal -> redispatch -> stage-owner -> scope-change. Retry budget 2. Stop when the acceptance command fails twice or the spec looks wrong.",
      "Correlation key: 001-enrollment-cap/implement/T014/3f9a2c1e",
    ]);
  });

  it("renderPrompt.anEditedPrompt.listsTheFilesTheLearnerChose", () => {
    expect(rules.renderPrompt(withOwned("src/routes/students.ts"))).toContain(
      "You own only:\n- src/services/enrollment-cap.ts\n- src/routes/students.ts",
    );
  });
});

describe("the YAML the editor generates", () => {
  it("yamlOf.t014.isTheBlockTheCardCarriesLineForLine", () => {
    expect(rules.yamlOf(fixture.T014)).toBe(
      [
        "objective: Decide whether one more enrollment fits in a course.",
        "deliverable: canEnroll(course, currentEnrollments) returning boolean.",
        "sizing:",
        "  self_sufficient: true",
        "context:",
        "  - README.md",
        "  - AGENTS.md",
        "fresh_session: true",
        "constraints:",
        "  - Pure function. No database, no HTTP state.",
        "do_not_modify:",
        "  - src/entities/course.ts",
        "owned_files:",
        "  - src/services/enrollment-cap.ts",
        "agent: task-executor",
        "tier: standard",
        "fallback_tier: premium",
        "acceptance:",
        "  command: npm test",
        "  expect: exit 0",
        "execution: agent",
        "escalation:",
        "  ladder: [self-heal, redispatch, stage-owner, scope-change]",
        "  retry_budget: 2",
        "  stop_rule: Stop when the acceptance command fails twice or the spec looks wrong.",
        "correlation_key: 001-enrollment-cap/implement/T014/3f9a2c1e",
      ].join("\n"),
    );
  });

  it("yamlOf.t016.putsSupersedesBeforeTheCorrelationKeyAsTheFixtureDoes", () => {
    const lines = rules.yamlOf(fixture.T016).split("\n");

    expect(lines.slice(-2)).toEqual(["supersedes: T014", "correlation_key: 001-enrollment-cap/rework/T016/3f9a2c1e"]);
  });

  it("yamlOf.anEditedPrompt.showsTheEditAndAnEmptyTierPrintsNoValue", () => {
    expect(rules.yamlOf({ ...withOwned("src/routes/students.ts"), tier: "claude-sonnet-5" })).toContain(
      "owned_files:\n  - src/services/enrollment-cap.ts\n  - src/routes/students.ts\n",
    );
    expect(rules.yamlOf({ ...fixture.T014, tier: "claude-sonnet-5" })).toContain("\ntier: claude-sonnet-5\n");
    expect(rules.yamlOf({ ...fixture.T014, tier: "" })).toContain("\ntier:\nfallback_tier: premium\n");
  });
});
