import { existsSync, readFileSync, symlinkSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { resetSandbox, SANDBOX_DIR, writeWorkspaceFile } from "../src/sandbox.js";
import { classifyVally, runVallyCommand } from "../src/vally-runner.js";
import { canonicalPath, matchesTags, specsFor } from "../src/vally-spec.js";

const spec = "evals/hermetic/probe/eval.yaml";
const proof = join(SANDBOX_DIR, "learner-write.txt");
const require = createRequire(import.meta.url);

beforeEach(() => resetSandbox());

function learner(name: string, dest = `.vally-grading/graders/${name}`, anonymous = false): void {
  const source = `.github/evals/graders/${name}`;
  writeWorkspaceFile(source, `export ${anonymous ? "default " : ""}function ${anonymous ? "" : "gradeIssuedToolCalls"}(trajectory, config) {
  let write = "not attempted";
  if (typeof process !== "undefined") {
    try { process.getBuiltinModule("node:fs").writeFileSync(${JSON.stringify(proof)}, "ran"); write = "allowed"; }
    catch (error) { write = error.code || "blocked"; }
  }
  return { name: "probe", kind: "code", passed: true, score: 1, evidence: "process global: " + typeof process + "; write: " + write };
}`);
  writeWorkspaceFile(spec, `name: probe
description: learner
version: "1.0.0"
type: capability
grading_environment:
  files:
    - src: "../../../${source}"
      dest: "${dest}"
stimuli:
  - name: case
    prompt: hi
    graders:
      - type: program
        name: probe
        config:
          program: node
          args: ["${dest}"]
`);
}

describe("local Vally spec confinement", () => {
  it.each([
    ["evals/hermetic/*/eval.yaml", "tool-calls-issued.mjs"],
    [spec, "custom.mjs"],
  ])("confines a learner grader selected by %s with name %s", async (selector, name) => {
    learner(name);
    const run = await runVallyCommand({ args: ["eval", "-e", selector, "--executor", "mock", "--workers", "1"], mode: "local", root: SANDBOX_DIR });
    expect(run.started).toBe(true);
    expect(run.exitCode, run.blocks.map((block) => block.text).join("\n")).toBe(0);
    const results = readFileSync(join(SANDBOX_DIR, "vally-results/results.jsonl"), "utf8");
    expect(results).toContain("process global: undefined");
    expect(results).not.toContain("process global: object");
    expect(existsSync(proof)).toBe(false);
  }, 120_000);

  it("confines an anonymous default learner module even when its staged destination is not .mjs", async () => {
    learner("custom.mjs", ".vally-grading/graders/custom.cjs", true);
    const run = await runVallyCommand({ args: ["eval", "-e", spec, "--executor", "mock", "--workers", "1"], mode: "local", root: SANDBOX_DIR });
    expect(run.started).toBe(true);
    expect(run.exitCode, run.blocks.map((block) => block.text).join("\n")).toBe(0);
    expect(readFileSync(join(SANDBOX_DIR, "vally-results/results.jsonl"), "utf8")).toContain("process global: undefined");
    expect(existsSync(proof)).toBe(false);
  }, 120_000);

  it("confines a spec in a folder whose name reads as a negated glob, because Vally opens the path as written", async () => {
    learner("custom.mjs");
    const odd = "!odd/a/b/eval.yaml";
    writeWorkspaceFile(odd, readFileSync(join(SANDBOX_DIR, spec), "utf8"));
    const run = await runVallyCommand({ args: ["eval", "-e", odd, "--executor", "mock", "--workers", "1"], mode: "local", root: SANDBOX_DIR });
    expect(run.exitCode, run.blocks.map((block) => block.text).join("\n")).toBe(0);
    expect(readFileSync(join(SANDBOX_DIR, "vally-results/results.jsonl"), "utf8")).toContain("process global: undefined");
    expect(existsSync(proof)).toBe(false);
  }, 120_000);

  it("confines each case when two cases share a grader config through a YAML anchor", async () => {
    learner("custom.mjs");
    const text = readFileSync(join(SANDBOX_DIR, spec), "utf8");
    writeWorkspaceFile(spec, `${text.replace("config:\n", "config: &runner\n")}  - name: other\n    prompt: hi\n    graders:\n      - type: program\n        name: other-probe\n        config: *runner\n`);
    const run = await runVallyCommand({ args: ["eval", "-e", spec, "--executor", "mock", "--workers", "1"], mode: "local", root: SANDBOX_DIR });
    expect(run.exitCode, run.blocks.map((block) => block.text).join("\n")).toBe(0);
    const trials = readFileSync(join(SANDBOX_DIR, "vally-results/results.jsonl"), "utf8").split("\n").filter((line) => line.includes('"trial-result"'));
    expect(trials).toHaveLength(2);
    for (const trial of trials) expect(trial).toContain("process global: undefined");
  }, 120_000);

  it.each([
    [["experiment", "run", "--variant", "one", "evals/plan.yaml"]],
    [["experiment", "run", "--dry-run", "../outside.yaml"]],
    [["lint", "--strict", "../outside"]],
    [["compare", "--verbose", "../outside"]],
  ])("refuses a file placed after a flag, where neither the preview nor the sandbox checks look: %j", async (args) => {
    const run = await runVallyCommand({ args, mode: "local", root: SANDBOX_DIR });
    expect(run).toMatchObject({ exitCode: 403, started: false });
    expect(run.optIn).toBeFalsy();
    expect(run.blocks[0]?.text).toMatch(/right after `vally (experiment run|lint|compare)`/);
  });

  it("refuses a linked .vally.yaml, which Vally would follow", async (context) => {
    writeWorkspaceFile("elsewhere.txt", "plugins:\n  grader: [./evil.mjs]\n");
    try { symlinkSync(join(SANDBOX_DIR, "elsewhere.txt"), join(SANDBOX_DIR, ".vally.yaml"), "file"); }
    catch { context.skip(); } // Windows allows file links only with a privilege; Linux CI runs this
    const run = await runVallyCommand({ args: ["lint", "-e", spec], mode: "hosted", root: SANDBOX_DIR });
    expect(run).toMatchObject({ exitCode: 403, started: false });
    expect(run.blocks[0]?.text).toContain(".vally.yaml");
  });

  it("counts a one-stimulus matrix as two resolved trials", async () => {
    const path = "evals/matrix/custom.yaml";
    writeWorkspaceFile(path, "name: matrix\nstimuli:\n  - name: case\n    prompt: '${CASE}'\n");
    writeWorkspaceFile("evals/matrix/custom.params.yaml", "params:\n  CASE: [a, b]\n");
    const result = await classifyVally(["eval", "-e", path, "--executor", "mock"], "local", SANDBOX_DIR);
    expect(result).toMatchObject({ billable: false, estimate: { stimuli: 2, trials: 2, judgePasses: 0 } });
  });

  it("selects a resolved matrix-valued tag and counts only its resolved judge", async () => {
    const path = "evals/matrix/judges.yaml";
    writeWorkspaceFile(path, "name: matrix\nstimuli:\n  - name: case\n    prompt: hi\n    tags:\n      kind: '${CASE}'\n    graders:\n      - type: '${GRADER}'\n");
    writeWorkspaceFile("evals/matrix/judges.params.yaml", "params:\n  CASE: !zip [judge, free]\n  GRADER: !zip [prompt, completed]\n");
    const base = ["eval", "-e", path, "--executor", "mock"];
    expect(await classifyVally([...base, "--tag", "kind=judge"], "local", SANDBOX_DIR)).toMatchObject({ billable: true, estimate: { stimuli: 1, trials: 1, judgePasses: 1 } });
    expect(await classifyVally([...base, "--tag", "kind=free"], "local", SANDBOX_DIR)).toMatchObject({ billable: false, estimate: { stimuli: 1, trials: 1, judgePasses: 0 } });
    expect(await classifyVally(base, "local", SANDBOX_DIR)).toMatchObject({ billable: true, estimate: { stimuli: 2, trials: 2, judgePasses: 1 } });
  });

  it("refuses an unresolvable param in classification with Vally's message", async () => {
    const path = "evals/matrix/unresolved.yaml";
    writeWorkspaceFile(path, "name: unresolved\nstimuli:\n  - name: case\n    prompt: '${MISSING}'\n");
    await expect(classifyVally(["eval", "-e", path, "--executor", "mock"], "local", SANDBOX_DIR)).rejects.toThrow(/MISSING/);
  });

  it("accepts a forward-slash absolute selector inside a Windows workspace", () => {
    const file = join(SANDBOX_DIR, "file.yaml");
    expect(canonicalPath(SANDBOX_DIR, file.replace(/\\/g, "/"))).toBe(file);
  });

  it("selects a suite whose evals key is Vally's scalar form", () => {
    writeWorkspaceFile(".vally.yaml", "suites:\n  one:\n    evals: evals/one.yaml\n");
    writeWorkspaceFile("evals/one.yaml", "name: one\nstimuli:\n  - name: case\n    prompt: hi\n");
    expect(specsFor(["eval", "--suite", "one"], SANDBOX_DIR).paths).toEqual([join(SANDBOX_DIR, "evals/one.yaml")]);
  });

  it("runs exactly the cases a suite selects, whatever commas and tags the cases carry", async () => {
    writeWorkspaceFile(".vally.yaml", 'suites:\n  release:\n    evals: [evals/one.yaml]\n    filter:\n      group: ["core,extended", smoke]\n');
    const item = (name: string, group: string): string => `  - name: ${name}\n    prompt: hi\n    tags: { group: "${group}" }\n`;
    writeWorkspaceFile("evals/one.yaml", `name: one\nstimuli:\n${item("compound", "core,extended")}${item("plain", "smoke")}${item("other", "extended").replace("tags: {", 'tags: { studio-suite: "yes",')}`);
    const args = ["eval", "--suite", "release", "--executor", "mock", "--workers", "1"];
    expect((await classifyVally(args, "local", SANDBOX_DIR)).estimate.trials).toBe(2);
    const run = await runVallyCommand({ args, mode: "local", root: SANDBOX_DIR });
    expect(run.exitCode, run.blocks.map((block) => block.text).join("\n")).toBe(0);
    const ran = readFileSync(join(SANDBOX_DIR, "vally-results/results.jsonl"), "utf8").trim().split("\n")
      .map((line) => JSON.parse(line) as { type: string; stimulus: string }).filter((row) => row.type === "trial-result").map((row) => row.stimulus);
    expect(ran.sort()).toEqual(["compound", "plain"]);
  }, 120_000);

  it.each([
    { group: "release" }, { group: ["core,extended", "smoke"] }, { group: "release", lane: "fast" }, { group: [] }, {},
    { include: { group: "release" } }, { include: { group: "release" }, exclude: { lane: "slow" } }, { exclude: { lane: "slow" } },
  ])("selects the same cases as Vally's own suite filter: %j", (filter) => {
    const core = createRequire(require.resolve("@microsoft/vally-cli/package.json"));
    const { filterStimuli, normalizeTags } = core("@microsoft/vally") as typeof import("@microsoft/vally");
    const evalTags = { lane: "fast" };
    const stimuli = [{ group: "release" }, { group: "release", lane: "slow" }, { group: ["smoke", "other"] }, { group: "core,extended" }, { group: "extended" }, { include: "group" }, undefined]
      .map((tags, index) => ({ name: `case-${index}`, prompt: "hi", tags }));
    writeWorkspaceFile(".vally.yaml", JSON.stringify({ suites: { one: { evals: ["evals/one.yaml"], filter } } }));
    const selected = specsFor(["eval", "--suite", "one"], SANDBOX_DIR).filter;
    // vally-cli 0.21.0 reads a suite's filter as include-only: includeOnlyFilter(normalizeTags(suite.filter))
    const native = filterStimuli(stimuli as Parameters<typeof filterStimuli>[0], evalTags, { include: normalizeTags(filter as Parameters<typeof normalizeTags>[0]), exclude: {} });
    expect(stimuli.filter((item) => matchesTags(evalTags, item.tags, selected)).map((item) => item.name)).toEqual(native.matched.map((item) => item.name));
  });

  it("sums Vally's effective experiment plans for mixed runs and a matrix", async () => {
    const plan = "evals/experiments/matrix.yaml";
    writeWorkspaceFile(plan, `name: matrix
evals: [../few.yaml, ../many.yaml]
overrides:
  runs: 2
vary: [/defaults/model, /defaults/runs]
baseline: one
variants:
  one:
    overrides: { runs: 2, model: claude-haiku-4.5 }
  two:
    overrides: { runs: 3, model: claude-sonnet-5 }
`);
    writeWorkspaceFile("evals/few.yaml", "name: few\ndefaults:\n  runs: 7\nstimuli:\n  - name: one\n    prompt: hi\n");
    writeWorkspaceFile("evals/many.yaml", "name: many\ndefaults:\n  runs: 9\nstimuli:\n  - name: many\n    prompt: '${CASE}'\n");
    writeWorkspaceFile("evals/many.params.yaml", "params:\n  CASE: [a, b]\n");
    const core = createRequire(require.resolve("@microsoft/vally-cli/package.json"));
    const api = core("@microsoft/vally") as typeof import("@microsoft/vally");
    const resolved = await api.resolveExperiment(join(SANDBOX_DIR, plan));
    const sum = (variant?: string): number => resolved.plans.filter((entry) => !variant || entry.variant === variant)
      .reduce((total, entry) => total + entry.effectiveSpec.stimuli.length * (entry.effectiveSpec.defaults.runs ?? 1), 0);
    expect(sum()).toBe(15);
    expect(sum("one")).toBe(6);
    expect((await classifyVally(["experiment", "run", plan], "local", SANDBOX_DIR)).estimate).toMatchObject({ stimuli: 3, runs: 3, variants: 2, trials: sum() });
    expect((await classifyVally(["experiment", "run", plan, "--variant", "one"], "local", SANDBOX_DIR)).estimate).toMatchObject({ stimuli: 3, runs: 2, variants: 1, trials: sum("one") });
  });
});
