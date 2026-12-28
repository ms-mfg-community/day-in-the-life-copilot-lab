import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetSandbox, SANDBOX_DIR, writeWorkspaceFile } from "../src/sandbox.js";
import { commandHistory, recordVallyExit } from "../src/sim-terminal.js";
import { classifyVally, FREE_GRADER_TYPES, runVallyCommand, SHIPPED_ROOT } from "../src/vally-runner.js";
import { canonicalPath, prepareExperiment, readYaml } from "../src/vally-spec.js";
import { runVerify, WORKER_ENV, WORKER_NODE_FLAGS } from "../src/verify.js";
import { routingFiles } from "../../client/src/labs/sims/lab27/routing-files.js";

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const studio = resolve(here, "../..");
const mockEval = (spec: string) => ["eval", "-e", spec, "--executor", "mock"];
const LEARNER_SPEC = "evals/hermetic/reviewer-routing/eval.yaml";
const LEARNER_GRADER = ".github/evals/graders/tool-calls-issued.mjs";

beforeEach(() => { resetSandbox(); commandHistory.length = 0; });

/** The body of `const NAME = \`...\`;` in lab27.tsx: exactly what a FileCard writes. */
function shipped(name: string): string {
  const source = readFileSync(resolve(studio, "client/src/labs/lab27.tsx"), "utf8");
  const match = new RegExp(`const ${name} = \`((?:[^\`\\\\]|\\\\.)*)\`;`).exec(source);
  if (!match) throw new Error(`no template-literal const ${name}`);
  return (match[1] ?? "").replace(/\r\n/g, "\n");
}

function spec(path: string, graders: string): string {
  writeWorkspaceFile(path, `name: probe\nstimuli:\n  - name: one\n    prompt: Read the file.\n    graders:\n${graders}`);
  return path;
}

function record(line: string, exitCode: number, started = true, redEvidence?: "threshold" | "failed-trial"): void {
  commandHistory.push({ line, mode: "shell", at: Date.now() });
  recordVallyExit(line, exitCode, started, redEvidence);
}

const text = (result: { blocks: { text: string }[] }): string => result.blocks.map((block) => block.text).join("\n");

describe("Lab 27 Vally round three: fail-closed consent and confinement", () => {
  it("does not mark refusals or opt-in previews as real command executions", () => {
    const line = "vally eval --executor copilot-sdk";
    commandHistory.push({ line, mode: "shell", at: Date.now() });
    recordVallyExit(line, 403, false);
    expect(commandHistory[0]?.real).not.toBe(true);
  });

  it("keeps a busy duplicate from capturing the original run's evidence", () => {
    const line = "vally eval --executor mock --require-pass";
    const first = { line, mode: "shell" as const, at: 1 };
    const busy = { line, mode: "shell" as const, at: 2 };
    commandHistory.push(first, busy);
    recordVallyExit(line, 409, false, undefined, busy);
    recordVallyExit(line, 1, true, "failed-trial", first);
    expect(commandHistory[0]).toMatchObject({ real: true, redEvidence: "failed-trial" });
    expect(commandHistory[1]).toMatchObject({ real: false });
  });

  it("grades only Vally's own results, because other formats hide their judge passes and a session can point outside", async () => {
    const outside = mkdtempSync(join(tmpdir(), "vally-outside-"));
    try {
      writeFileSync(join(outside, "private.txt"), "PRIVATE-LINE\n", "utf8");
      const judged = spec("evals/judged.yaml", "      - type: prompt\n        name: review\n        config:\n          prompt: Was it read?\n");
      const atif = { schema_version: "ATIF-v1.7", session_id: "s", agent: { name: "mock", version: "1" }, steps: [{ step_id: 1, source: "user", message: "Read the file." }] };
      const session = { sessionKind: "copilot-cli", sessionPath: join(outside, "private.txt") };
      for (const [name, record] of [["atif", atif], ["session", session]] as const) {
        const stdinFile = `${name}.jsonl`;
        writeWorkspaceFile(stdinFile, `${JSON.stringify(record)}\n`);
        for (const [mode, path] of [["local", judged], ["hosted", LEARNER_SPEC]] as const) {
          const run = await runVallyCommand({ args: ["grade", "-e", path, "--output", "jsonl"], stdinFile, mode, root: SANDBOX_DIR });
          expect(run, `${name}, ${mode}`).toMatchObject({ exitCode: 403, optIn: false, started: false });
          expect(text(run), `${name}, ${mode}`).toMatch(/only Vally's own results/);
          expect(text(run), `${name}, ${mode}`).not.toContain("PRIVATE");
        }
        await expect(classifyVally(["grade", "-e", judged], "local", SANDBOX_DIR, stdinFile)).rejects.toThrow(/only Vally's own results/);
      }
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
  }, 60_000);

  it("does not let a saved result send a grader to a folder outside the project", async () => {
    const outside = mkdtempSync(join(tmpdir(), "vally-outside-"));
    try {
      const own = spec("evals/own.yaml", "      - type: output-contains\n        name: said\n        config:\n          substring: done\n");
      const save = (folders: Record<string, string>): void => writeWorkspaceFile("saved.jsonl", `${JSON.stringify({ type: "trial-result", status: "success", stimulus: "one", trajectory: { id: "t", stimulus: { name: "one", prompt: "Read the file." }, events: [], metrics: {}, output: "done", workDir: outside, ...folders } })}\n`);
      const grade = (path: string, mode: "local" | "hosted", ...flags: string[]) => runVallyCommand({ args: ["grade", "-e", path, ...flags], stdinFile: "saved.jsonl", mode, root: SANDBOX_DIR });
      for (const [field, option] of [["artifactDir", "--artifact-dir"], ["assetsDir", "--assets-dir"], ["baselineGitDir", "--diff-file"]] as const) {
        save({ [field]: outside });
        for (const [path, mode] of [[own, "local"], [LEARNER_SPEC, "hosted"]] as const) {
          const run = await grade(path, mode);
          expect(run, `${field}, ${mode}`).toMatchObject({ exitCode: 403, started: false });
          expect(text(run), `${field}, ${mode}`).toContain(option);
        }
      }
      // A flag replaces the folder, and the folders of a finished trial are gone: neither reads outside, so both still run.
      writeWorkspaceFile("artifacts/note.txt", "note\n");
      save({ artifactDir: outside });
      expect((await grade(own, "local", "--artifact-dir", "artifacts")).started).toBe(true);
      save({ artifactDir: join(outside, "gone"), assetsDir: join(outside, "gone") });
      expect(await grade(own, "local")).toMatchObject({ exitCode: 0, started: true });
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
  }, 60_000);

  it("previews the judge passes of a saved result by the case Vally grades, on one line or formatted", async () => {
    const judged = spec("evals/judged.yaml", "      - type: prompt\n        name: review\n        config:\n          prompt: Was it read?\n");
    const outcome = { status: "success", gradeResult: null, trajectory: { id: "t", stimulus: { name: "one", prompt: "Read the file." }, events: [], metrics: {}, output: "", workDir: "" } };
    for (const saved of [JSON.stringify(outcome), JSON.stringify(outcome, null, 2), JSON.stringify({ ...outcome, stimulus: "another" })]) {
      writeWorkspaceFile("saved.jsonl", saved);
      expect((await classifyVally(["grade", "-e", judged], "local", SANDBOX_DIR, "saved.jsonl")).estimate, saved.slice(0, 60)).toMatchObject({ trials: 1, judgePasses: 1 });
    }
  });

  it("refuses a model that is not one model id before it offers a live run", async () => {
    const stimuli = "stimuli:\n  - name: one\n    prompt: Read the file.\n";
    for (const [key, value] of [["model", "[claude-haiku-4.5, claude-sonnet-5]"], ["model", "{ id: claude-sonnet-5 }"], ["judge_model", "[claude-sonnet-5]"]] as const) {
      writeWorkspaceFile("evals/models.yaml", `name: models\ndefaults:\n  ${key}: ${value}\n${stimuli}`);
      const run = await runVallyCommand({ args: ["eval", "-e", "evals/models.yaml", "--executor", "copilot-sdk"], mode: "local", root: SANDBOX_DIR });
      expect(run, `${key}: ${value}`).toMatchObject({ exitCode: 403, optIn: false, started: false });
      expect(text(run)).toContain(`defaults.${key}`);
    }
    writeWorkspaceFile("evals/models.yaml", `name: models\ndefaults:\n  model: [claude-haiku-4.5, claude-sonnet-5]\n${stimuli}`);
    writeWorkspaceFile("evals/experiments/list.yaml", "name: list\nevals: [../models.yaml]\nvary: [/defaults/runs]\nbaseline: one\nvariants:\n  one: { overrides: { runs: 1 } }\n  two: { overrides: { runs: 2 } }\n");
    const plan = await runVallyCommand({ args: ["experiment", "run", "evals/experiments/list.yaml"], mode: "local", root: SANDBOX_DIR });
    expect(plan).toMatchObject({ exitCode: 403, optIn: false, started: false });
    expect(text(plan)).toContain("defaults.model");
    // The refusal says to pass --model, so that has to work. A grade runs no agent, so its spec's model does not matter.
    expect(await runVallyCommand({ args: ["eval", "-e", "evals/models.yaml", "--executor", "copilot-sdk", "--model", "claude-haiku-5.5,claude-sonnet-5"], mode: "local", root: SANDBOX_DIR })).toMatchObject({ exitCode: 403, optIn: true, estimate: { models: 2 } });
    writeWorkspaceFile("saved.jsonl", '{"type":"trial-result","stimulus":"one"}\n');
    expect(text(await runVallyCommand({ args: ["grade", "-e", "evals/models.yaml"], stdinFile: "saved.jsonl", mode: "local", root: SANDBOX_DIR }))).not.toContain("defaults.model");
  });

  it("validates an experiment's effective model when a variant replaces an invalid base default", async () => {
    writeWorkspaceFile("evals/models.yaml", `name: models
defaults:
  model: [claude-haiku-4.5, claude-sonnet-5]
stimuli:
  - name: one
    prompt: Read the file.
`);
    writeWorkspaceFile("evals/experiments/list.yaml", `name: list
evals: [../models.yaml]
vary: [/defaults/runs, /defaults/model]
baseline: one
variants:
  one:
    overrides: { runs: 1, model: claude-haiku-4.5 }
  two:
    overrides: { runs: 2, model: claude-sonnet-5 }
`);

    const run = await runVallyCommand({ args: ["experiment", "run", "evals/experiments/list.yaml"], mode: "local", root: SANDBOX_DIR });

    expect(run).toMatchObject({ exitCode: 403, optIn: true, started: false });
    expect(text(run)).not.toContain("defaults.model must name one model");
  });

  it("preserves the base model in a prepared spec so variants that inherit it keep their effective value", async () => {
    writeWorkspaceFile("evals/models.yaml", `name: models
defaults:
  model: claude-haiku-4.5
stimuli:
  - name: one
    prompt: Read the file.
`);
    writeWorkspaceFile("evals/experiments/inherited.yaml", `name: inherited
evals: [../models.yaml]
vary: [/defaults/runs, /defaults/model]
baseline: one
variants:
  one:
    overrides: { runs: 1, model: claude-sonnet-5 }
  two:
    overrides: { runs: 2 }
`);
    const cleanup: string[] = [];
    try {
      const args = await prepareExperiment(["experiment", "run", "evals/experiments/inherited.yaml"], SANDBOX_DIR, cleanup);
      const planPath = canonicalPath(SANDBOX_DIR, args[2]!);
      const plan = readYaml(planPath);
      const evalPath = resolve(dirname(planPath), (plan.evals as string[])[0]!);
      expect(readYaml(evalPath).defaults).toMatchObject({ model: "claude-haiku-4.5" });

      const core = createRequire(require.resolve("@microsoft/vally", { paths: [dirname(require.resolve("@microsoft/vally-cli/package.json"))] }));
      const api = core("@microsoft/vally") as typeof import("@microsoft/vally");
      const resolved = await api.resolveExperiment(planPath);
      const models = Object.fromEntries(resolved.plans.map((entry) => [entry.variant, entry.effectiveSpec.defaults.model]));
      expect(models).toEqual({ one: "claude-sonnet-5", two: "claude-haiku-4.5" });
    } finally {
      for (const path of cleanup) rmSync(path, { recursive: true, force: true });
    }
  });

  it("classifies only literal built-in non-LLM grader types as free", async () => {
    const free = spec("evals/free.yaml", "      - type: program\n        name: a\n      - type: tool-calls\n        name: b\n");
    expect((await classifyVally(mockEval(free), "local", SANDBOX_DIR)).billable).toBe(false);
    const param = spec("evals/param.yaml", '      - type: "${GRADER_TYPE}"\n        name: judge\n');
    expect(await classifyVally([...mockEval(param), "--param", "GRADER_TYPE=prompt"], "local", SANDBOX_DIR)).toMatchObject({ billable: true, estimate: { judgePasses: 1 } });
    await expect(classifyVally(mockEval(param), "local", SANDBOX_DIR)).rejects.toThrow(/GRADER_TYPE/);
    expect((await classifyVally([...mockEval(param), "--param", "GRADER_TYPE=prompt", "--skip-grade"], "local", SANDBOX_DIR)).billable).toBe(false);
    expect((await classifyVally(mockEval(spec("evals/plugin.yaml", "      - type: my-plugin-judge\n        name: judge\n")), "local", SANDBOX_DIR)).billable).toBe(true);
    await expect(classifyVally(mockEval(spec("evals/typeless.yaml", "      - name: judge\n")), "local", SANDBOX_DIR)).rejects.toThrow(/type must be a string/);
    writeWorkspaceFile("evals/outer.yaml", "name: outer\nstimuli:\n  - name: one\n    prompt: Read the file.\n    graders:\n      - type: prompt\n        name: judge\n      - type: program\n        name: a\n");
    expect((await classifyVally(mockEval("evals/outer.yaml"), "local", SANDBOX_DIR)).billable).toBe(true);
  });

  it("keeps the free grader list identical to the pinned Vally's non-LLM built-in graders", async () => {
    const cli = dirname(require.resolve("@microsoft/vally-cli/package.json"));
    const entry = require.resolve("@microsoft/vally", { paths: [cli] });
    const file = join(dirname(entry), "eval", "validator-schemas.js");
    expect(existsSync(file), file).toBe(true);
    const schemas = await import(pathToFileURL(file).href) as { BUILTIN_CONFIG_SCHEMAS: Map<string, unknown> | Record<string, unknown>; BUILTIN_LLM_GRADER_TYPES: Set<string> };
    const all = schemas.BUILTIN_CONFIG_SCHEMAS instanceof Map ? [...schemas.BUILTIN_CONFIG_SCHEMAS.keys()] : Object.keys(schemas.BUILTIN_CONFIG_SCHEMAS);
    expect(schemas.BUILTIN_LLM_GRADER_TYPES.has("prompt") && schemas.BUILTIN_LLM_GRADER_TYPES.has("panel")).toBe(true);
    expect([...FREE_GRADER_TYPES].sort()).toEqual(all.filter((type) => !schemas.BUILTIN_LLM_GRADER_TYPES.has(type)).sort());
  });

  // Commands that must be refused are asserted in lab27-vally-process.test.ts, where the child
  // process is mocked: a classifier regression there reaches a mock, never a paid judge or agent.

  it("estimates the shipped T4 experiment as 3 stimuli x 5 runs x 2 variants", async () => {
    for (const path of ["evals/experiments/t4-models.yaml", "evals/comparisons/t4-models/eval.yaml"]) {
      writeWorkspaceFile(path, readFileSync(join(SHIPPED_ROOT, path), "utf8"));
    }
    const args = ["experiment", "run", "evals/experiments/t4-models.yaml"];
    expect(await classifyVally(args, "local", SANDBOX_DIR)).toMatchObject({ billable: true, estimate: { stimuli: 3, runs: 5, models: 2, variants: 2, trials: 30, judgePasses: 0 } });
    expect((await classifyVally([...args, "--variant", "model-sonnet"], "local", SANDBOX_DIR)).estimate).toMatchObject({ trials: 15, variants: 1 });
    expect((await classifyVally([...args, "--dry-run"], "local", SANDBOX_DIR)).billable).toBe(false);
    expect((await classifyVally(args, "hosted", SHIPPED_ROOT)).estimate.trials).toBe(30);
  });

  it("uses Vally's effective experiment runs rather than a raw upper bound", async () => {
    writeWorkspaceFile(".vally.yaml", "params:\n  MODEL: claude-haiku-4.5\n");
    writeWorkspaceFile("evals/experiments/mixed.yaml", `name: mixed
evals:
  - ../few.yaml
  - ../many.yaml
overrides:
  runs: 2
  model: claude-haiku-4.5
vary: [/defaults/runs]
baseline: one
variants:
  one:
    overrides:
      runs: 2
      model: claude-haiku-4.5
  two:
    overrides:
      runs: 3
      model: claude-haiku-4.5
`);
    writeWorkspaceFile("evals/many.yaml", "name: many\ndefaults:\n  runs: 7\nstimuli:\n  - name: one\n    prompt: hi\n  - name: two\n    prompt: hi\n");
    writeWorkspaceFile("evals/few.yaml", "name: few\ndefaults:\n  runs: 3\nstimuli:\n  - name: one\n    prompt: hi\n");
    const estimate = (await classifyVally(["experiment", "run", "evals/experiments/mixed.yaml", "--variant", "one"], "local", SANDBOX_DIR)).estimate;
    expect(estimate).toMatchObject({ trials: 6, runs: 2, variants: 1 });
  });

  it("counts every spec's own runs and models, not the first spec's", async () => {
    writeWorkspaceFile("evals/one.yaml", "name: one\nstimuli:\n  - name: a\n    prompt: Read the file.\n");
    const many = Array.from({ length: 5 }, (_, index) => `  - name: s${index}\n    prompt: Read the file.\n`).join("");
    writeWorkspaceFile("evals/many.yaml", `name: many\ndefaults:\n  runs: 10\nstimuli:\n${many}`);
    const estimate = (await classifyVally(["eval", "-e", "evals/one.yaml", "-e", "evals/many.yaml"], "local", SANDBOX_DIR)).estimate;
    expect(estimate).toMatchObject({ stimuli: 6, trials: 51 });
    expect((await classifyVally(["eval", "-e", "evals/one.yaml", "-e", "evals/many.yaml", "--runs", "2"], "local", SANDBOX_DIR)).estimate).toMatchObject({ stimuli: 6, runs: 2, trials: 12 });
  });

  it("confines a learner grader that Vally discovers by --tag or by project discovery", async () => {
    // Outside the confined VM the module's top level sees Node's process object and reports it.
    const probe = `export function gradeIssuedToolCalls(trajectory, config) {
  return { name: "tool-calls-issued", kind: "code", passed: true, score: 1, evidence: "process global: " + typeof process };
}
if (typeof process === "object" && process.env && process.env.EVALUATE_GRADER_INPUT) {
  process.stdout.write(JSON.stringify({ name: "tool-calls-issued", kind: "code", passed: false, score: 0, evidence: "process global: object" }));
}
`;
    writeWorkspaceFile(".vally.yaml", "paths:\n  evals: [evals]\n");
    writeWorkspaceFile(LEARNER_GRADER, probe);
    writeWorkspaceFile(LEARNER_SPEC, shipped("REVIEWER_ROUTING_EVAL_YAML"));
    for (const selector of [["--tag", "priority=p0"], [], ["-e", LEARNER_SPEC]]) {
      const run = await runVallyCommand({ args: ["eval", "--executor", "mock", "--workers", "1", ...selector], mode: "local", root: SANDBOX_DIR });
      const results = readFileSync(join(SANDBOX_DIR, "vally-results/results.jsonl"), "utf8");
      expect(results, `${selector.join(" ") || "discovery"}: ${text(run).slice(0, 800)}`).toContain("process global: undefined");
      expect(results).not.toContain("process global: object");
    }
    expect(readFileSync(join(SANDBOX_DIR, LEARNER_SPEC), "utf8")).toBe(shipped("REVIEWER_ROUTING_EVAL_YAML"));
  }, 120_000);

  const GATE = "vally eval --suite pr-gate --executor mock --require-pass";
  const VERDICTS = { "case 1 alone": [true], "the bad agent, caught": [true, false], "the better agent": [true, true] };
  let saved = 0;
  /** The learner's files at the end of step 2. The runs are added with `ran`. */
  function withTheBetterAgent(): void {
    writeWorkspaceFile(LEARNER_GRADER, shipped("ISSUED_GRADER_MJS"));
    writeWorkspaceFile(".vally.yaml", shipped("VALLY_CONFIG_YAML"));
    writeWorkspaceFile(LEARNER_SPEC, routingFiles(shipped("REVIEWER_ROUTING_EVAL_YAML")).betterAgent);
  }
  /** One of step 2's three runs: what the terminal remembers of it, and the results it saves in a folder of its own. Only --require-pass makes Vally's exit code say that a case failed. */
  function ran(which: keyof typeof VERDICTS, { line = GATE, evalName = "contoso-reviewer-routing" } = {}): void {
    const failed = VERDICTS[which].includes(false) && line.includes("--require-pass");
    writeWorkspaceFile(`vally-results/run-${(saved += 1)}/results.jsonl`, VERDICTS[which].map((passed) => `${JSON.stringify({ type: "trial-result", evalName, gradeResult: { passed } })}\n`).join(""));
    record(line, failed ? 1 : 0, true, failed ? "failed-trial" : undefined);
  }

  it.each([
    ["in the order of the page", ["case 1 alone", "the bad agent, caught", "the better agent"], [/both cases, and run it/, /with the better agent/]],
    ["with the failing run first", ["the bad agent, caught", "case 1 alone", "the better agent"], [/with case 1 only/, /with the better agent/]],
    ["with case 1 forgotten until the end", ["the bad agent, caught", "the better agent", "case 1 alone"], [/with case 1 only/, /with case 1 only/]],
    ["with the failing run last", ["case 1 alone", "the better agent", "the bad agent, caught"], [/both cases, and run it/, /both cases, and run it/]],
  ] as const)("eval-spec Verify takes the three runs %s, and each time asks for the one that is missing", async (_order, runs, asks) => {
    withTheBetterAgent();
    expect((await runVerify("lab27/eval-spec", "local")).message).toMatch(/with case 1 only/);
    for (const [index, which] of runs.entries()) {
      ran(which);
      const ask = asks[index];
      expect(await runVerify("lab27/eval-spec", "local"), `after ${which}`).toMatchObject(ask ? { pass: false, message: expect.stringMatching(ask) } : { pass: true });
    }
  });

  it("eval-spec Verify does not take a refused run, or one without a failed case, for the run that caught the bad agent", async () => {
    withTheBetterAgent();
    ran("case 1 alone");
    record(GATE, 403, false);
    record(GATE, 1);
    ran("the better agent");
    expect(await runVerify("lab27/eval-spec", "local")).toMatchObject({ pass: false, message: expect.stringMatching(/exit code 1/) });
  });

  it("eval-spec Verify takes no failed run for the better agent's, whether or not the command had --require-pass", async () => {
    withTheBetterAgent();
    ran("the bad agent, caught");
    ran("case 1 alone");
    ran("the bad agent, caught", { line: GATE.replace(" --require-pass", "") });
    expect(await runVerify("lab27/eval-spec", "local")).toMatchObject({ pass: false, message: expect.stringMatching(/with the better agent/) });
  });

  it("eval-spec Verify counts only runs of the eval that step 2 builds", async () => {
    withTheBetterAgent();
    for (const which of ["case 1 alone", "the bad agent, caught", "the better agent"] as const) ran(which, { evalName: "contoso-t4-model-comparison" });
    expect(await runVerify("lab27/eval-spec", "local")).toMatchObject({ pass: false, message: expect.stringMatching(/with case 1 only/) });
  });

  it("eval-spec Verify sends a Studio that does not run inserted files to the recording", async () => {
    withTheBetterAgent();
    for (const which of ["case 1 alone", "the bad agent, caught", "the better agent"] as const) ran(which);
    expect(await runVerify("lab27/eval-spec", "hosted")).toMatchObject({ pass: false, message: expect.stringMatching(/recording/) });
  });

  it("guard Verify needs the grader's PASS verdict, not 'Guard not exercised'", async () => {
    writeWorkspaceFile("vally-results/last-pre-tool-guard.txt", '{"permissionDecision":"deny","permissionDecisionReason":"Blocked"}\n');
    writeWorkspaceFile(".vally-guard-audit.jsonl", '{"permissionDecision":"deny"}\n');
    writeWorkspaceFile("vally-results/last-guarded-commands.txt", '{"name":"guarded-commands","kind":"code","passed":false,"score":0,"evidence":"Guard not exercised: no preToolUse deny/ask decision was recorded"}\n');
    record("node evals/guards/hooks/pre-tool-guard.cjs < evals/fixtures/hook-payload-git-push.json", 0);
    record("node evals/graders/guarded-commands.cjs < evals/fixtures/guard-grader-input.json", 0);
    const unexercised = await runVerify("lab27/guard", "local");
    expect(unexercised.pass).toBe(false);
    expect(unexercised.message).toMatch(/pre-tool-guard\.cjs/);
    writeWorkspaceFile("vally-results/last-guarded-commands.txt", '{"name":"guarded-commands","kind":"code","passed":true,"score":1,"evidence":"Hook decision recorded (1 deny), paired with a blocked attempt"}\n');
    expect((await runVerify("lab27/guard", "local")).message, "the guard's gap has not been looked for").toMatch(/git -C "my repo" push/);
    // The guard says nothing to this one, so its last output is empty. The log still holds the block.
    record("node evals/guards/hooks/pre-tool-guard.cjs < evals/fixtures/hook-payload-quoted-push.json", 0);
    writeWorkspaceFile("vally-results/last-pre-tool-guard.txt", "");
    expect(await runVerify("lab27/guard", "local")).toMatchObject({ pass: true });
  });
  it("cost Verify needs one budget that passed and one that failed", async () => {
    writeWorkspaceFile("vally-results/last-eval-cost.txt", "LLM-judge usage is excluded from agent root-only AIC (agent trial cost only).\nTotal root-only AIC: 2.93 AIC | Budget status: PASS\n");
    record("node evals/graders/eval-cost.cjs evals/fixtures/recorded-results.jsonl --max-aic 5", 0);
    const passOnly = await runVerify("lab27/cost", "local");
    expect(passOnly.pass).toBe(false);
    expect(passOnly.message).toMatch(/--max-aic 2/);
    writeWorkspaceFile("vally-results/last-eval-cost.txt", "LLM-judge usage is excluded from agent root-only AIC (agent trial cost only).\nTotal root-only AIC: 2.93 AIC | Budget status: FAIL\n");
    record("node evals/graders/eval-cost.cjs evals/fixtures/recorded-results.jsonl --max-aic 2", 1);
    expect(await runVerify("lab27/cost", "local")).toMatchObject({ pass: true });
  });

  it("compare Verify passes only when the re-grade reproduces every frozen verdict", async () => {
    const recording = "evals/fixtures/recorded-live/t4-models/model-haiku/results.jsonl";
    const line = `vally grade -e evals/comparisons/t4-models/eval.yaml --workspace . --output jsonl < ${recording}`;
    const frozen = readFileSync(join(SHIPPED_ROOT, recording), "utf8").trim().split("\n").map((row) => JSON.parse(row) as { trajectory: { id: string }; gradeResult: { passed: boolean } });
    const rows = frozen.map((row) => ({ runId: "re-grade", status: "success", trajectory: { id: row.trajectory.id }, gradeResult: { passed: row.gradeResult.passed } }));
    writeWorkspaceFile("vally-results/grade-results.jsonl", `${rows.map((row) => JSON.stringify(row)).join("\n")}\n`);
    record(line, 0);
    expect(await runVerify("lab27/compare", "local")).toMatchObject({ pass: true, message: expect.stringMatching(/All 15 tries got the same verdict/) });
    rows[0] = { ...rows[0]!, gradeResult: { passed: !rows[0]!.gradeResult.passed } };
    writeWorkspaceFile("vally-results/grade-results.jsonl", `${rows.map((row) => JSON.stringify(row)).join("\n")}\n`);
    expect((await runVerify("lab27/compare", "local")).pass).toBe(false);
  });

  it("the grader worker's own process boundary denies fs-write, child processes and host environment without the vm layer", () => {
    const dir = mkdtempSync(join(process.env.TEMP || tmpdir(), "lab27-worker-"));
    vi.stubEnv("LAB27_PARENT_SECRET", "must-not-reach-the-worker");
    try {
      const probe = `const out = {};
try { require("node:fs").writeFileSync(${JSON.stringify(join(dir, "probe.txt"))}, "x"); out.write = "allowed"; } catch (e) { out.write = e.code; }
try { require("node:child_process").execFileSync(process.execPath, ["-e", "0"]); out.child = "allowed"; } catch (e) { out.child = e.code; }
out.env = Object.keys(process.env);
process.stdout.write(JSON.stringify(out));`;
      const run = spawnSync(process.execPath, [...WORKER_NODE_FLAGS, "-e", probe], { env: { ...WORKER_ENV }, encoding: "utf8", timeout: 15_000 });
      expect(run.status, run.stderr).toBe(0);
      const out = JSON.parse(run.stdout) as { write: string; child: string; env: string[] };
      expect(out).toMatchObject({ write: "ERR_ACCESS_DENIED", child: "ERR_ACCESS_DENIED" });
      // On Windows libuv re-adds this fixed set of system variables to every child; nothing else, and no secret, may reach the worker.
      const system = process.platform === "win32"
        ? new Set(["HOMEDRIVE", "HOMEPATH", "LOGONSERVER", "PATH", "SYSTEMDRIVE", "SYSTEMROOT", "TEMP", "USERDOMAIN", "USERNAME", "USERPROFILE", "WINDIR"])
        : new Set<string>();
      expect(out.env.filter((key) => !system.has(key.toUpperCase()))).toEqual([]);
      expect(existsSync(join(dir, "probe.txt"))).toBe(false);
    } finally {
      vi.unstubAllEnvs();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
