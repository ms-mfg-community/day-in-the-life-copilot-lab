import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Upstream-only drift test for the Lab 24 task-prompt simulations. It reads the real fixtures and runs the real validator,
 * validate-tasks.mjs, as the oracle, and fails when the TypeScript port (client/src/labs/sims/lab24/task-rules.ts) or a projection of a
 * fixture (fixture-task.ts) disagrees with them.
 *
 * The script runs in Node itself, in one child process per question. Its YAML reader, js-yaml, is not something lab-studio installs, but
 * `validate` takes the reader as an argument, and JSON is YAML: each task block is written out as JSON and read with `JSON.parse`, so
 * every check the real validator makes runs on the prompt exactly as it would on the same prompt written in YAML.
 */

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "../../..");
const fixtures = resolve(repo, "labs/fixtures/lab24");
const sims = resolve(here, "../../client/src/labs/sims/lab24");
const VALIDATE_SCRIPT = pathToFileURL(resolve(fixtures, "contoso-sdlc/scripts/validate-tasks.mjs")).href;

const readText = (path: string): string => readFileSync(path, "utf8").replace(/\r\n/g, "\n");

interface Prompt {
  id: string;
  text: string;
  summary: string;
  tier: string;
  fallback_tier: string;
  owned_files: string[];
  do_not_modify: string[];
  supersedes?: string;
  [key: string]: unknown;
}

interface Context {
  root: string;
  feature: string;
  agents: string[];
  tiers: string[];
  models: Record<string, string[]>;
}

interface Validated {
  tasks: { id: string; block: string | null; text: string }[];
  errors: string[];
}

type Answer = { value: unknown } | { error: string };

interface Call {
  fn: "validate" | "renderPrompt" | "extractTasks";
  args: unknown[];
}

/** Ask validate-tasks.mjs. `validate` is given a reader that parses JSON, which the blocks written here are. */
function askOracle(calls: readonly Call[]): Answer[] {
  const program = [
    `import { readFileSync } from "node:fs";`,
    `import * as oracle from ${JSON.stringify(VALIDATE_SCRIPT)};`,
    `const calls = JSON.parse(readFileSync(0, "utf8"));`,
    `const run = ({ fn, args }) => fn === "validate" ? oracle.validate(args[0], { ...args[1], warnings: [] }, { load: JSON.parse }) : oracle[fn](...args);`,
    `const answer = (call) => { try { return { value: run(call) }; } catch (error) { return { error: error.message }; } };`,
    `process.stdout.write(JSON.stringify(calls.map(answer)));`,
  ].join(" ");
  const stdout = execFileSync(process.execPath, ["--input-type=module", "-e", program], {
    input: JSON.stringify(calls),
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  return JSON.parse(stdout) as Answer[];
}

const valueOf = (answer: Answer | undefined): unknown => {
  if (!answer || "error" in answer) throw new Error(`the oracle failed: ${JSON.stringify(answer)}`);
  return answer.value;
};

interface Rules {
  problems: (prompt: Prompt, fileIds: readonly string[]) => { field: string; message: string }[];
  dispatchOf: (prompt: Prompt) => Record<string, string> | undefined;
  renderPrompt: (prompt: Prompt) => string;
  yamlOf: (prompt: Prompt) => string;
}

interface Fixture {
  T014: Prompt;
  T016: Prompt;
  REGISTRY_TIERS: string[];
  TIER_MODEL: Record<string, string>;
  FEATURE: string;
}

let rules: Rules;
let fixture: Fixture;
let models: Record<string, string[]>;
let agents: string[];
let realTasks: string;

/** The tiers and their models from docs/_meta/registry.yaml's `models:` block: `default` is a model-selection mode, not a tier. */
function registryModels(text: string): Record<string, string[]> {
  const lines = text.split("\n");
  const found: Record<string, string[]> = {};
  let tier = "";
  for (const line of lines.slice(lines.indexOf("models:") + 1)) {
    if (/^\S/.test(line) && !line.startsWith("#")) break;
    const head = /^ {2}([a-z]+):\s*(\S.*)?$/.exec(line);
    if (head) {
      tier = head[1] ?? "";
      found[tier] = head[2] ? [head[2]] : [];
      continue;
    }
    const model = /^ {4}- (\S+)/.exec(line);
    if (model && tier) found[tier]?.push(model[1] ?? "");
  }
  return found;
}

beforeAll(async () => {
  rules = await vi.importActual<Rules>(resolve(sims, "task-rules.ts"));
  fixture = await vi.importActual<Fixture>(resolve(sims, "fixture-task.ts"));
  models = registryModels(readText(resolve(repo, "docs/_meta/registry.yaml")));
  const manifest = readText(resolve(repo, "enterprise-harness-bundle/manifest.yaml"));
  const listed = /^entrypoints:\n {2}agents:\n((?: {4}- .*\n)+)/m.exec(manifest)?.[1] ?? "";
  agents = listed
    .split("\n")
    .filter(Boolean)
    .map((line) => line.replace(/^ {4}- agents\//, "").replace(/\.md$/, ""));
  realTasks = readText(resolve(fixtures, "specs/001-enrollment-cap/tasks.md"));
});

// ── the projections are the fixtures ──────────────────────────────────────────────────────────────────────────────────────────

describe("the projections are the fixtures", () => {
  it("registryTiers.areTheModelsKeysOfTheRegistryLessDefault", () => {
    expect(Object.keys(models).filter((key) => key !== "default")).toEqual(fixture.REGISTRY_TIERS);
  });

  it("tierModel.isTheFirstModelOfEachRegistryTier", () => {
    for (const tier of fixture.REGISTRY_TIERS) {
      expect(fixture.TIER_MODEL[tier], tier).toBe(models[tier]?.[0]);
    }
    expect(Object.keys(fixture.TIER_MODEL).sort()).toEqual([...fixture.REGISTRY_TIERS].sort());
  });

  it("agents.theHarnessManifestNamesTheOneEveryTaskInThisLabUses", () => {
    expect(agents).toEqual(["spec-author", "task-executor", "qa-reviewer"]);
    expect(agents).toContain(fixture.T014.agent);
    expect(agents).toContain(fixture.T016.agent);
  });

  it("t016.isTheFixturesTaskBlockCharacterForCharacterAndItsTaskLine", () => {
    const [answer] = askOracle([{ fn: "extractTasks", args: [realTasks] }]);
    const real = (valueOf(answer) as Validated["tasks"]).find((task) => task.id === "T016");

    expect(rules.yamlOf(fixture.T016)).toBe(real?.block);
    expect(real?.text.trim()).toBe(fixture.T016.text);
    expect(fixture.T016.text).toContain(fixture.T016.summary);
  });

  it("t014.keepsEveryFactTheDispatchAndTheKeyDependOnFromTheFixturesT014", () => {
    // The bench card adapts the fixture's .NET paths and wording to the Node workspace, and nothing that decides the dispatch.
    const [answer] = askOracle([{ fn: "extractTasks", args: [realTasks] }]);
    const real = (valueOf(answer) as Validated["tasks"]).find((task) => task.id === "T014");
    const realLines = new Set(String(real?.block).split("\n"));

    const kept = [
      "sizing:",
      "  self_sufficient: true",
      "fresh_session: true",
      "agent: task-executor",
      "tier: standard",
      "fallback_tier: premium",
      "acceptance:",
      "  expect: exit 0",
      "execution: agent",
      "escalation:",
      "  ladder: [self-heal, redispatch, stage-owner, scope-change]",
      "  retry_budget: 2",
      "  stop_rule: Stop when the acceptance command fails twice or the spec looks wrong.",
      "correlation_key: 001-enrollment-cap/implement/T014/3f9a2c1e",
    ];
    const mine = new Set(rules.yamlOf(fixture.T014).split("\n"));
    for (const line of kept) {
      expect(realLines.has(line), `the fixture has ${line}`).toBe(true);
      expect(mine.has(line), `the simulation has ${line}`).toBe(true);
    }
    expect(real?.text.trim().startsWith("[US1] Create the capacity rule")).toBe(true);
    expect(fixture.T014.text.startsWith("[US1] Create the capacity rule")).toBe(true);
  });
});

// ── the same decisions as validate-tasks.mjs ──────────────────────────────────────────────────────────────────────────────────

const FIELDS_NOT_IN_YAML = ["id", "text", "summary"];

/** A prompt as its YAML block holds it, written as JSON. An empty tier is a `tier:` with no value, which is null. */
const blockOf = (prompt: Prompt): string => {
  const kept = Object.fromEntries(
    Object.entries({ ...prompt, tier: prompt.tier === "" ? null : prompt.tier }).filter(([key]) => !FIELDS_NOT_IN_YAML.includes(key)),
  );
  return JSON.stringify(kept, null, 2);
};

const tasksFile = (prompts: readonly Prompt[]): string =>
  [
    "# Tasks: 001-enrollment-cap",
    "",
    ...prompts.flatMap((prompt) => [
      `- [ ] ${prompt.id} ${prompt.text}`,
      "",
      "  ```yaml task-prompt",
      ...blockOf(prompt)
        .split("\n")
        .map((line) => `  ${line}`),
      "  ```",
      "",
    ]),
  ].join("\n");

const context = (root: string): Context => ({
  root,
  feature: "001-enrollment-cap",
  agents,
  tiers: Object.keys(models).filter((key) => key !== "default"),
  models,
});

/** Every check the simulation makes, as the words the validator prints for it. The rest of the validator's checks are not simulated. */
const SIMULATED =
  /^(missing fields: tier$|sizing: more than \d+ owned files|.* is both owned and do-not-modify$|tier |fallback_tier |supersedes )/;

const messagesFor = (errors: readonly string[], id: string): string[] =>
  errors
    .map((error) => new RegExp(`^line \\d+ ${id}: (.*)$`).exec(error)?.[1])
    .filter((message): message is string => message !== undefined);

/** A task that exists so `supersedes: T014` has something to name, valid wherever T016 is: it is T016's block under T014's id. */
const stand_in = (): Prompt => ({
  ...fixture.T016,
  id: "T014",
  text: "[US1] Create the capacity rule in `dotnet/ContosoUniversity.Core/Services/EnrollmentCapPolicy.cs`",
  correlation_key: "001-enrollment-cap/implement/T014/3f9a2c1e",
  supersedes: undefined,
});

const without = (prompt: Prompt, key: string): Prompt => {
  const { [key]: _gone, ...rest } = prompt;
  return rest as Prompt;
};

const NODE_FILES = ["src/routes/students.ts", "src/repos/student-repo.ts", "tests/student-repo.test.ts", "src/entities/course.ts"];

function nodeVariants(): Prompt[] {
  const base = fixture.T014;
  const owning = (...extra: string[]): Prompt => ({ ...base, owned_files: [...base.owned_files, ...extra] });
  return [
    base,
    owning(NODE_FILES[0] as string),
    owning(NODE_FILES[0] as string, NODE_FILES[1] as string),
    owning(NODE_FILES[0] as string, NODE_FILES[1] as string, NODE_FILES[2] as string),
    owning(...NODE_FILES),
    owning(NODE_FILES[3] as string),
    owning(NODE_FILES[0] as string, NODE_FILES[3] as string),
    owning("src/entities/course.tsx"),
    owning("src/entities/course.ts", "src/entities/course.ts"),
    { ...owning(NODE_FILES[3] as string), do_not_modify: ["src/entities/"] },
    { ...owning("src/entities/instructor.ts"), do_not_modify: ["src/entities/"] },
    { ...owning("src/entities/instructor.ts"), do_not_modify: ["src/entities"] },
    { ...base, owned_files: [] },
    { ...base, owned_files: ["src/other.ts"] },
    ...["claude-sonnet-5", "cheap", "premium", "Standard", "gpt-5.4", "standard ", "auto", "default", "5"].map((tier) => ({ ...base, tier })),
    { ...base, tier: "" },
    { ...owning(...NODE_FILES), tier: "" },
    ...["claude-opus-5.5", "standard", "cheap", "", "nope"].map((fallback_tier) => ({ ...base, fallback_tier })),
    ...["claude-sonnet-5", "premium", "cheap"].flatMap((tier) =>
      ["claude-opus-5.5", "premium", "cheap", "standard"].map((fallback_tier) => ({ ...base, tier, fallback_tier })),
    ),
    { ...base, supersedes: "T014" },
    { ...base, supersedes: "T016" },
    { ...owning(...NODE_FILES), tier: "claude-sonnet-5", fallback_tier: "claude-sonnet-5" },
  ];
}

function reworkVariants(): Prompt[] {
  const base = fixture.T016;
  return [
    base,
    { ...base, supersedes: "T016" },
    { ...base, supersedes: "T099" },
    without(base, "supersedes"),
    { ...base, tier: "claude-sonnet-5" },
    { ...base, tier: "premium" },
    { ...base, owned_files: [...base.owned_files, "dotnet/ContosoUniversity.Tests/EnrollmentCapPolicyTests.cs"] },
    { ...base, owned_files: [...base.owned_files, "dotnet/ContosoUniversity.Tests/"] },
    { ...base, owned_files: [...base.owned_files, "a.cs", "b.cs", "c.cs"] },
  ];
}

describe("the port makes the same decisions as validate-tasks.mjs", () => {
  it("t014.theNodeAdaptedSeedBesideNothing.isFullyValidToTheRealValidator", () => {
    const [answer] = askOracle([{ fn: "validate", args: [tasksFile([fixture.T014]), context(repo)] }]);

    expect((valueOf(answer) as Validated).errors).toEqual([]);
  });

  it("t016.theFixturesReworkTaskBesideATaskItSupersedes.isFullyValidToTheRealValidator", () => {
    const [answer] = askOracle([{ fn: "validate", args: [tasksFile([stand_in(), fixture.T016]), context(fixtures)] }]);

    expect((valueOf(answer) as Validated).errors).toEqual([]);
  });

  it("problems.everyVariantOfT014.isTheMessagesTheRealValidatorPrintsForTheChecksTheSimulationMakes", () => {
    // Arrange
    const variants = nodeVariants();

    // Act
    const answers = askOracle(variants.map((prompt) => ({ fn: "validate", args: [tasksFile([prompt]), context(repo)] })));

    // Assert
    variants.forEach((prompt, at) => {
      const real = messagesFor((valueOf(answers[at]) as Validated).errors, prompt.id).filter((message) => SIMULATED.test(message));
      const mine = rules.problems(prompt, [prompt.id]).map((problem) => problem.message);
      expect(mine, blockOf(prompt)).toEqual(real);
    });
    expect(variants.length).toBeGreaterThan(40);
  });

  it("problems.everyVariantOfT016BesideATaskItMayName.isTheMessagesTheRealValidatorPrintsForTheChecksTheSimulationMakes", () => {
    const variants = reworkVariants();

    const answers = askOracle(variants.map((prompt) => ({ fn: "validate", args: [tasksFile([stand_in(), prompt]), context(fixtures)] })));

    variants.forEach((prompt, at) => {
      const real = messagesFor((valueOf(answers[at]) as Validated).errors, prompt.id).filter((message) => SIMULATED.test(message));
      const mine = rules.problems(prompt, ["T014", prompt.id]).map((problem) => problem.message);
      expect(mine, blockOf(prompt)).toEqual(real);
    });
  });

  it("problems.theCheckedMessages.areAllReallyPrintedByTheValidatorForSomeVariant", () => {
    // Guards the guard: the matrix has to make the real validator print every kind of message the simulation claims to reproduce.
    const asked = nodeVariants();
    const answers = askOracle(asked.map((prompt) => ({ fn: "validate", args: [tasksFile([prompt]), context(repo)] })));

    const printed = asked.flatMap((prompt, at) => messagesFor((valueOf(answers[at]) as Validated).errors, prompt.id));

    for (const kind of [
      /^missing fields: tier$/,
      /^sizing: more than 3 owned files, split the task$/,
      / is both owned and do-not-modify$/,
      /^tier .* is not a registry tier \(cheap, standard, premium\)$/,
      /^fallback_tier .* is not a registry tier$/,
      /^fallback_tier must differ from tier$/,
      /^supersedes .* must name another task in this file$/,
    ]) {
      expect(
        printed.some((message) => kind.test(message)),
        String(kind),
      ).toBe(true);
    }
  });

  it("renderPrompt.theSeedsAndEditedPrompts.isTheOraclesPromptCharacterForCharacter", () => {
    const prompts = [...nodeVariants(), ...reworkVariants()].filter((prompt) => prompt.tier !== "" && prompt.owned_files.length > 0);

    const answers = askOracle(prompts.map((prompt) => ({ fn: "renderPrompt", args: [JSON.parse(blockOf(prompt))] })));

    prompts.forEach((prompt, at) => {
      expect(rules.renderPrompt(prompt), blockOf(prompt)).toBe(valueOf(answers[at]));
    });
  });

  it("dispatchOf.everyTierAndFallbackPair.isTheFirstModelOfEachInTheRegistryInTheScriptsKeyOrder", () => {
    for (const tier of fixture.REGISTRY_TIERS) {
      for (const fallback_tier of fixture.REGISTRY_TIERS.filter((other) => other !== tier)) {
        const dispatch = rules.dispatchOf({ ...fixture.T014, tier, fallback_tier });

        expect(dispatch, `${tier} then ${fallback_tier}`).toEqual({
          agent: "task-executor",
          tier,
          model: models[tier]?.[0],
          fallback_model: models[fallback_tier]?.[0],
          execution: "agent",
        });
        expect(Object.keys(dispatch ?? {})).toEqual(["agent", "tier", "model", "fallback_model", "execution"]);
      }
    }
  });
});
