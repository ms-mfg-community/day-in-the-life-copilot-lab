import { execFile } from "node:child_process";
import { existsSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetSandbox, SANDBOX_DIR, writeWorkspaceFile } from "../src/sandbox.js";
import { classifyVally, runVallyCommand, SHIPPED_ROOT } from "../src/vally-runner.js";
import { canonicalPath, cliRoot, newResolution, prepareExperiment, savedResults, selectSpecs } from "../src/vally-spec.js";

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

const text = (run: { blocks: { text: string }[] }): string => run.blocks.map((block) => block.text).join("\n");

describe("a learner's own grader on a hosted site where every learner has a sandbox of their own", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("runs, confined, with the mock executor, and only once the deployment says so", async () => {
    learner("custom.mjs");
    const args = ["eval", "-e", spec, "--executor", "mock", "--workers", "1"];
    expect(await runVallyCommand({ args, mode: "hosted", root: SANDBOX_DIR })).toMatchObject({ exitCode: 403, started: false });

    vi.stubEnv("LAB_STUDIO_OWN_GRADERS", "1");
    const run = await runVallyCommand({ args, mode: "hosted", root: SANDBOX_DIR });

    expect(run.exitCode, text(run)).toBe(0);
    expect(readFileSync(join(SANDBOX_DIR, "vally-results/results.jsonl"), "utf8")).toContain("process global: undefined");
    expect(existsSync(proof)).toBe(false);
  }, 120_000);

  it.each([
    [["eval", "-e", spec, "--executor", "copilot"]],
    [["eval", "-e", spec]],
    [["compare", "--baseline", "vally-results/a", "--treatment", "vally-results/b"]],
  ])("still refuses a paid run, even one that is confirmed: %j", async (args) => {
    learner("custom.mjs");
    vi.stubEnv("LAB_STUDIO_OWN_GRADERS", "1");
    const run = await runVallyCommand({ args, mode: "hosted", root: SANDBOX_DIR, liveOptIn: { confirmLive: true, maxAic: 5 } });
    expect(run).toMatchObject({ exitCode: 403, started: false });
    expect(text(run)).toMatch(/Billable Vally commands are disabled in hosted Studio/);
  });
});

describe("input that must not hang the Studio or reach outside the project", () => {
  const plain = "name: plain\nstimuli:\n  - name: case\n    prompt: hi\n    graders:\n      - type: completed\n        name: done\n";
  const long = `# ${"x".repeat(6 * 1024)}\n`; // the lesson's longest eval file is about 6 KiB
  const plan = (evals: string, variants = 2): string => `name: plan\nevals: ["${evals}"]\nvary: [/defaults/model]\nbaseline: v0\nvariants:\n${
    Array.from({ length: variants }, (_, n) => `  v${n}: { overrides: { model: model-${n} } }\n`).join("")}`;
  const parameterized = (values: number): void => {
    writeWorkspaceFile("evals/many.yaml", `${long}${plain.replace("hi", "'${A}'")}`);
    writeWorkspaceFile("evals/many.params.yaml", `params:\n  A: [${Array.from({ length: values }, (_, n) => n).join(", ")}]\n`);
  };

  // Harmless patterns of the shapes that can take very long to match, so that a failure here fails and does not hang.
  it.each([
    ["a group in a filter", "hosted", ["experiment", "run", "evals/experiments/t4-models.yaml", "--dry-run", "--eval-filter", "(t4)*"]],
    ["a row of wildcards in a filter", "hosted", ["experiment", "run", "evals/experiments/t4-models.yaml", "--dry-run", "--eval-filter", "*a*b*c*"]],
    ["a group in a spec path", "local", ["eval", "-e", "evals/(hermetic)/probe/eval.yaml", "--executor", "mock"]],
    ["a list in a suite", "local", ["eval", "--suite", "slow", "--executor", "mock"]],
    ["a list in the file names a suite looks for", "local", ["eval", "--suite", "names", "--executor", "mock"]],
    ["a list in a plan", "local", ["experiment", "run", "evals/plan.yaml", "--dry-run"]],
    ["a pattern in a plan that is also the name of a file", "local", ["experiment", "run", "evals/named.yaml", "--dry-run"]],
    ["the name of a file that a plan finds by a plain pattern", "local", ["experiment", "run", "evals/found.yaml", "--dry-run"]],
  ] as const)("refuses %s", async (_name, mode, args) => {
    learner("custom.mjs");
    writeWorkspaceFile("evals/(a)+.yaml", plain);
    writeWorkspaceFile("evals/named.yaml", plan("(a)+.yaml"));
    writeWorkspaceFile("evals/comparisons/(a)+/eval.yaml", plain);
    writeWorkspaceFile("evals/comparisons/t4-models/eval.yaml", readFileSync(join(SHIPPED_ROOT, "evals/comparisons/t4-models/eval.yaml"), "utf8"));
    writeWorkspaceFile("evals/found.yaml", plan("comparisons/*/eval.yaml"));
    const names = args.some((arg) => arg === "names") ? "paths:\n  evalFilenames: ['{eval,other}.yaml']\n" : "";
    writeWorkspaceFile(".vally.yaml", `${names}suites:\n  slow:\n    evals: ['evals/{hermetic,guards}/probe/eval.yaml']\n  names:\n    filter: { priority: p0 }\n`);
    writeWorkspaceFile("evals/plan.yaml", "name: plan\nevals: ['{hermetic,guards}/probe/eval.yaml']\nvariants:\n  one: {}\n");
    const run = await runVallyCommand({ args: [...args], mode, root: SANDBOX_DIR });
    expect(run, text(run)).toMatchObject({ exitCode: 403, started: false });
    expect(text(run)).toMatch(/pattern with groups or more than 3 wildcards/);
  }, 60_000);

  it("still finds a spec by a pattern with three wildcards", async () => {
    learner("custom.mjs");
    const found = await selectSpecs(["eval", "-e", "evals/**/pro*/eval*.yaml"], SANDBOX_DIR);
    expect(found.paths).toEqual([canonicalPath(SANDBOX_DIR, spec)]);
  });

  it("checks the paths of a spec that is not valid YAML in time that grows with its length, not with its square", async () => {
    writeWorkspaceFile(spec, `a: [${"\n".repeat(60_000)}b: }{\ngrading_environment:\n  files:\n    - src:\n        "../../../../outside.mjs"\n`);
    vi.stubEnv("LAB_STUDIO_OWN_GRADERS", "1"); // no copy of the lesson's files to time as well
    const started = performance.now();
    const run = await runVallyCommand({ args: ["lint", "-e", spec], mode: "hosted", root: SANDBOX_DIR });
    const took = performance.now() - started;
    vi.unstubAllEnvs();
    expect(run, text(run)).toMatchObject({ exitCode: 403, started: false });
    expect(text(run)).toContain("Path escapes the sandbox");
    expect(took, "about 0.1 s; the check that read the whole file from every line took 1.6 s").toBeLessThan(1_000);
  });

  it.each([
    ["a spec, to check its paths", "hosted", spec, ["lint", "-e", spec]],
    ["a spec", "local", spec, ["eval", "-e", spec, "--executor", "mock"]],
    ["the parameters beside a spec", "local", "evals/hermetic/probe/eval.params.yaml", ["eval", "-e", spec, "--executor", "mock"]],
    ["a config", "local", ".vally.yaml", ["lint", "-e", spec]],
    ["a plan", "local", "evals/plan.yaml", ["experiment", "run", "evals/plan.yaml", "--dry-run"]],
    ["a spec a plan names", "local", "evals/big.txt", ["experiment", "run", "evals/plan.yaml", "--dry-run"]],
  ] as const)("refuses %s that is too large to read safely", async (_name, mode, file, args) => {
    learner("custom.mjs");
    writeWorkspaceFile("evals/plan.yaml", "name: plan\nevals: [big.txt]\nvariants:\n  one: {}\n");
    writeWorkspaceFile(file, `# ${"x".repeat(70 * 1024)}\n`);
    const run = await runVallyCommand({ args: [...args], mode, root: SANDBOX_DIR });
    expect(run, text(run)).toMatchObject({ exitCode: 403, started: false });
    expect(text(run)).toMatch(/up to 64 KiB/);
  });

  it.each([
    ["an eval file with a hundred combinations of its parameters", ["eval", "-e", "evals/many.yaml", "--executor", "mock"]],
    ["a plan with many variants", ["experiment", "run", "evals/variants.yaml", "--dry-run"]],
    ["a plan whose variants come from a matrix", ["experiment", "run", "evals/matrix.yaml", "--dry-run"]],
    ["one eval file named many times", ["lint", ...Array.from({ length: 60 }, () => ["-e", "evals/plain.yaml"]).flat()]],
  ])("refuses %s, because all of it together would keep the Studio busy", async (_name, args) => {
    parameterized(100);
    writeWorkspaceFile("evals/plain.yaml", `${long}${plain}`);
    writeWorkspaceFile("evals/variants.yaml", plan("plain.yaml", 60));
    const values = (axis: string): string => `[${Array.from({ length: 8 }, (_, n) => `${axis}${n}`).join(", ")}]`;
    writeWorkspaceFile("evals/matrix.yaml", `name: matrix\nevals: [plain.yaml]\nbaseline: { model: m0, judge: j0 }\nmatrix:\n  model: { path: /defaults/model, values: ${values("m")} }\n  judge: { path: /defaults/judge_model, values: ${values("j")} }\n`);
    vi.stubEnv("LAB_STUDIO_OWN_GRADERS", "1");
    const run = await runVallyCommand({ args, mode: "hosted", root: SANDBOX_DIR });
    vi.unstubAllEnvs();
    expect(run, text(run)).toMatchObject({ exitCode: 403, started: false });
    expect(text(run)).toMatch(/^Lab Studio does not run a command that reads more than 256 KiB of eval files/);
  }, 60_000);

  it("refuses a workspace with several very long configs, because it reads every one of them", async () => {
    for (let n = 0; n < 5; n++) writeWorkspaceFile(`evals/part-${n}/.vally.yaml`, `# ${"x".repeat(60 * 1024)}\n`);
    writeWorkspaceFile("evals/plain.yaml", plain);
    const run = await runVallyCommand({ args: ["lint", "-e", "evals/plain.yaml"], mode: "local", root: SANDBOX_DIR });
    expect(run, text(run)).toMatchObject({ exitCode: 403, started: false });
    expect(text(run)).toMatch(/^Lab Studio does not run a command that reads more than 256 KiB of eval files/);
  }, 60_000);

  it("leaves room for ordinary work: twenty combinations of a file as long as the lesson's longest", async () => {
    parameterized(20);
    expect(await classifyVally(["eval", "-e", "evals/many.yaml", "--executor", "mock"], "local", SANDBOX_DIR)).toMatchObject({ billable: false, estimate: { trials: 20 } });
  });

  it("leaves nothing running when Vally cannot be started, which would stop the whole Studio later", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const run = await runVallyCommand({ args: ["lint", "--param", "A=x\0y"], mode: "local", root: SANDBOX_DIR }); // Node refuses a NUL character
      expect(run, text(run)).toMatchObject({ exitCode: 403, started: false });
      expect(vi.getTimerCount()).toBe(0);
    } finally { vi.useRealTimers(); }
  });

  it("checks every eval file in a folder, which lint accepts", async () => {
    writeWorkspaceFile("evals/one/eval.yaml", plain);
    writeWorkspaceFile("evals/two/eval.yaml", plain);
    vi.stubEnv("LAB_STUDIO_OWN_GRADERS", "1");
    try {
      const args = ["lint", "-e", "evals"];
      const run = await runVallyCommand({ args, mode: "hosted", root: SANDBOX_DIR });
      expect(run.exitCode, text(run)).toBe(0);
      expect(text(run).match(/eval\.yaml is valid/g)).toHaveLength(2);

      writeWorkspaceFile("evals/two/eval.yaml", `${plain}grading_environment:\n  files:\n    - src: ../../../outside.mjs\n      dest: outside.mjs\n`);
      const outside = await runVallyCommand({ args, mode: "hosted", root: SANDBOX_DIR });
      expect(outside, text(outside)).toMatchObject({ exitCode: 403, started: false });
      expect(text(outside)).toMatch(/Path escapes the sandbox/);
    } finally { vi.unstubAllEnvs(); }
  }, 60_000);

  it.each([
    ["a file for the agent", "agent_environment:\n  files: [{ src: ../../../outside.txt, dest: inside.txt }]\n"],
    ["a file for the agent, by its full path", `agent_environment:\n  files: [{ src: ${JSON.stringify(join(dirname(SANDBOX_DIR), "outside.txt"))}, dest: inside.txt }]\n`],
    ["a file for the graders", "grading_environment:\n  files: [{ src: ../../../outside.txt, dest: inside.txt }]\n"],
    ["a file of a named environment", "agent_environment: shared\n"],
  ])("refuses to stage %s from outside the project, as lint does", async (_name, environment) => {
    const outside = join(dirname(SANDBOX_DIR), "outside.txt");
    writeWorkspaceFile(".vally.yaml", "environments:\n  shared:\n    files: [{ src: ../../../outside.txt, dest: inside.txt }]\n");
    writeWorkspaceFile("evals/one/eval.yaml", `${plain}${environment}`);
    writeFileSync(outside, "not the learner's");
    try {
      const run = await runVallyCommand({ args: ["eval", "-e", "evals/one/eval.yaml", "--executor", "mock"], mode: "local", root: SANDBOX_DIR });
      expect(run, text(run)).toMatchObject({ exitCode: 403, started: false });
      expect(text(run)).toMatch(/^Path escapes the sandbox/);
    } finally { rmSync(outside, { force: true }); }
  }, 60_000);

  it.each<[string, string, string[]?]>([
    ["RUN_DIR", "{ RUN_DIR: /tmp/outside }"],
    ["runDir", `{ GUARD_CONFIG: '{"runDir":"../outside"}' }`],
    ["eventsPath", `{ GUARD_CONFIG: '{"eventsPath":"/tmp/outside.jsonl"}' }`],
    ["eventsPath, through a link,", `{ GUARD_CONFIG: '{"eventsPath":"linked/outside.jsonl"}' }`],
    ["eventsPath, seen from a run's own folder,", `{ GUARD_CONFIG: '{"eventsPath":"../${basename(SANDBOX_DIR)}/events.jsonl"}' }`],
    ["eventsPath, through a link in the graded folder,", `{ GUARD_CONFIG: '{"eventsPath":"within/outside.jsonl"}' }`, ["grade", "-e", "evals/one/eval.yaml", "--workspace", "graded"]],
  ])("refuses a grader whose %s is outside the project, as --param does", async (_name, env, args = ["eval", "-e", "evals/one/eval.yaml", "--executor", "mock"]) => {
    writeWorkspaceFile("graded/result.txt", "graded");
    writeWorkspaceFile("saved.jsonl", '{"type":"trial-result","stimulus":"case"}\n');
    for (const link of ["linked", "graded/within"]) symlinkSync(dirname(SANDBOX_DIR), join(SANDBOX_DIR, link), process.platform === "win32" ? "junction" : "dir");
    writeWorkspaceFile("evals/graders/guarded-commands.cjs", readFileSync(join(SHIPPED_ROOT, "evals/graders/guarded-commands.cjs"), "utf8"));
    writeWorkspaceFile("evals/one/eval.yaml", `name: one\ngrading_environment:\n  files: [{ src: ../graders/guarded-commands.cjs, dest: guard.cjs }]\nstimuli:\n  - name: case\n    prompt: hi\n    graders:\n      - type: program\n        name: guard\n        config: { program: node, args: [guard.cjs], env: ${env} }\n`);
    const run = await runVallyCommand({ args, stdinFile: args[0] === "grade" ? "saved.jsonl" : undefined, mode: "local", root: SANDBOX_DIR });
    expect(run, text(run)).toMatchObject({ exitCode: 403, started: false });
    expect(text(run)).toMatch(/^Lab Studio does not run a grader that looks outside the project/);
  }, 60_000);

  it("still prepares a plan whose variant takes a file from outside the workspace, as two of the lesson's own plans do", async () => {
    writeWorkspaceFile("evals/one/eval.yaml", plain);
    writeWorkspaceFile("evals/plan.yaml", `name: plan\nevals: [one/eval.yaml]\nvary: [/environment/files]\nbaseline: without\nvariants:\n  without: { environment: { files: [] } }\n  with: { environment: { files: [{ src: ../../agent.md, dest: agent.md }] } }\n`);
    const cleanup: string[] = [];
    try {
      const args = await prepareExperiment(["experiment", "run", "evals/plan.yaml"], SANDBOX_DIR, cleanup, newResolution());
      expect(args[2]).toMatch(/\.vally-plan-[\w-]+\.yaml$/);
    } finally { for (const path of cleanup) rmSync(path, { recursive: true, force: true }); }
  });

  it("refuses saved results that are too large to grade", async () => {
    learner("custom.mjs");
    writeWorkspaceFile("saved.jsonl", `${JSON.stringify({ type: "log", text: "x".repeat(2 * 1024 * 1024) })}\n`);
    const run = await runVallyCommand({ args: ["grade", "-e", spec], stdinFile: "saved.jsonl", mode: "local", root: SANDBOX_DIR });
    expect(run, text(run)).toMatchObject({ exitCode: 403, started: false });
    expect(text(run)).toMatch(/up to 2048 KiB/);
  });

  it.each([" RUN_DIR=/outside", "RUN_DIR = /outside", "RUN_DIR=\t../outside"])("refuses a path parameter however it is spaced: %j", async (param) => {
    learner("custom.mjs");
    const run = await runVallyCommand({ args: ["lint", "-e", spec, "--param", param], mode: "local", root: SANDBOX_DIR });
    expect(run, text(run)).toMatchObject({ exitCode: 403, started: false });
    expect(text(run)).toMatch(/path parameters must stay inside the sandbox/);
  });

  it("refuses a plugin in a config above the workspace, which Vally also finds", async () => {
    learner("custom.mjs");
    const above = join(dirname(SANDBOX_DIR), ".vally.yaml");
    expect(existsSync(above), "nothing of anyone else's is replaced").toBe(false);
    writeFileSync(above, "plugins:\n  grader: [./evil.mjs]\n");
    try {
      const run = await runVallyCommand({ args: ["lint", "-e", spec], mode: "hosted", root: SANDBOX_DIR });
      expect(run, text(run)).toMatchObject({ exitCode: 403, started: false });
      expect(text(run)).toMatch(/never loads Vally plugins/);
    } finally { rmSync(above, { force: true }); }
  });

  it("reads each saved result as Vally does, which drops a byte-order mark first", () => {
    const line = (value: unknown): Buffer => Buffer.from(`\uFEFF${JSON.stringify(value)}\n{"type":"run-summary"}\n`);
    const results = savedResults(SANDBOX_DIR, "saved.jsonl", line({ type: "trial-result", trajectory: { artifactDir: "../outside" } }));
    expect(results).toHaveLength(2);
    expect(() => savedResults(SANDBOX_DIR, "saved.jsonl", line({ schema_version: "ATIF-v1.4", session_id: "s", agent: { name: "a", version: "1" }, steps: [] }))).toThrow(/only Vally's own results/);
  });
});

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

  it("parses the captured stdin snapshot instead of rereading a changed file", () => {
    const path = "saved.jsonl";
    writeWorkspaceFile(path, '{"type":"trial-result","stimulus":"changed"}\n');
    const snapshot = Buffer.from('{"type":"trial-result","stimulus":"captured"}\n');

    expect(savedResults(SANDBOX_DIR, path, snapshot)).toEqual([{ type: "trial-result", stimulus: "captured" }]);
  });

  it("uses the shipped copy of a frozen recording ahead of a workspace copy", () => {
    const path = "evals/fixtures/recorded-live/t4-models/model-haiku/results.jsonl";
    writeWorkspaceFile(path, '{"type":"trial-result","stimulus":"workspace-copy"}\n');

    expect(savedResults(SANDBOX_DIR, path)).toEqual(savedResults(SHIPPED_ROOT, path));
  });

  it("selects a suite whose evals key is Vally's scalar form", async () => {
    writeWorkspaceFile(".vally.yaml", "suites:\n  one:\n    evals: evals/one.yaml\n");
    writeWorkspaceFile("evals/one.yaml", "name: one\nstimuli:\n  - name: case\n    prompt: hi\n");
    expect((await selectSpecs(["eval", "--suite", "one"], SANDBOX_DIR)).paths).toEqual([join(SANDBOX_DIR, "evals/one.yaml")]);
  });

  const item = (name: string, tags?: object, extra: object = {}): object => ({ name, prompt: "hi", tags, ...extra });
  const one = (...stimuli: object[]): object => ({ name: "one", stimuli });
  const suite = (evals: string[], filter: object, more: object = {}): object => ({ suites: { s: { evals, filter } }, ...more });
  const staged = (file: string): object => ({ environments: { base: { files: [{ src: `../${file}`, dest: file }] } } });
  const suites: [string, Record<string, object | string>, string[]][] = [
    ["a tag value with a comma, and a case tagged studio-suite", {
      ".vally.yaml": suite(["evals/one.yaml"], { group: ["core,extended", "smoke"] }),
      "evals/one.yaml": one(item("compound", { group: "core,extended" }), item("plain", { group: "smoke" }), item("other", { group: "extended", "studio-suite": "yes" })),
    }, ["compound", "plain"]],
    ["an include/exclude object, which 0.21.0 does not read as one", {
      ".vally.yaml": suite(["evals/one.yaml"], { include: { group: "release" }, exclude: { lane: "slow" } }),
      "evals/one.yaml": one(item("fast", { group: "release", lane: "fast" })),
    }, []],
    ["a folder in evals", { ".vally.yaml": suite(["evals"], { group: "release" }), "evals/eval.yaml": one(item("fast", { group: "release" })) }, []],
    ["a parameter that a nested .vally.yaml also sets", {
      ".vally.yaml": suite(["evals/one.yaml"], { kind: "release" }, { params: { KIND: "release" } }),
      "evals/.vally.yaml": { params: { KIND: "draft" } },
      "evals/one.yaml": one(item("chosen", { kind: "${KIND}" }), item("other", { kind: "draft" })),
    }, ["chosen"]],
    ["an environment that a nested .vally.yaml also names", {
      ".vally.yaml": suite(["evals/one.yaml"], { group: "release" }, staged("root.txt")),
      "evals/.vally.yaml": staged("nested.txt"),
      "root.txt": "root", "nested.txt": "nested",
      "evals/one.yaml": { ...one(item("chosen", { group: "release" }, { graders: [{ type: "file-exists", name: "root", config: { path: "root.txt" } }] })), agent_environment: "base" },
    }, ["chosen"]],
    ["a case outside the suite that Studio would refuse", {
      ".vally.yaml": suite(["evals/one.yaml"], { group: "release" }),
      "evals/one.yaml": one(item("chosen", { group: "release" }), item("other", { group: "draft" }, { graders: [{ type: "run-command", name: "no", config: { command: "exit 0" } }] })),
    }, ["chosen"]],
  ];
  it.each(suites)("runs what Vally runs for a suite: %s", async (_name, files, expected) => {
    for (const [path, content] of Object.entries(files)) writeWorkspaceFile(path, typeof content === "string" ? content : JSON.stringify(content));
    const trials = (folder: string): string[] => (existsSync(folder) ? readdirSync(folder, { recursive: true }) : []).map(String).filter((path) => /[\\/]results\.jsonl$/.test(path))
      .flatMap((path) => readFileSync(join(folder, path), "utf8").split("\n").filter(Boolean)).map((line) => JSON.parse(line) as { type: string; stimulus: string })
      .filter((row) => row.type === "trial-result").map((row) => row.stimulus).sort();
    const args = ["eval", "--suite", "s", "--executor", "mock", "--workers", "1", "--require-pass"];
    const native = await new Promise<number>((done) => {
      execFile(process.execPath, [join(cliRoot, "dist/index.js"), ...args, "--output-dir", join(SANDBOX_DIR, "native")],
        { cwd: SANDBOX_DIR, env: { ...process.env, VALLY_TELEMETRY_OPTOUT: "1" } }, (error) => done(error ? Number(error.code) : 0));
    });
    expect(trials(join(SANDBOX_DIR, "native"))).toEqual(expected);
    expect((await classifyVally(args, "local", SANDBOX_DIR)).estimate.trials).toBe(expected.length);
    const run = await runVallyCommand({ args, mode: "local", root: SANDBOX_DIR });
    expect(run.exitCode, run.blocks.map((block) => block.text).join("\n")).toBe(native);
    expect(trials(join(SANDBOX_DIR, "vally-results"))).toEqual(expected);
  }, 120_000);

  it.each([
    ["a suite", { suites: { s: { evals: ["../**/none.yaml"] } } }, ["--suite", "s"]],
    ["project discovery", { paths: { evals: [".."] } }, ["--tag", "group=release"]],
  ])("refuses to search outside the project for %s", async (_name, config, selector) => {
    writeWorkspaceFile(".vally.yaml", JSON.stringify(config));
    await expect(selectSpecs(["eval", ...selector], SANDBOX_DIR)).rejects.toThrow("Path escapes the sandbox");
  });

  it("leaves a command without a selector to Vally, which runs nothing", async () => {
    writeWorkspaceFile("evals/eval.yaml", JSON.stringify(one(item("found"))));
    const args = ["eval", "--executor", "mock"];
    expect((await classifyVally(args, "local", SANDBOX_DIR)).estimate.trials).toBe(0);
    const run = await runVallyCommand({ args, mode: "local", root: SANDBOX_DIR });
    expect(run).toMatchObject({ exitCode: 1, started: true });
    expect(run.blocks.map((block) => block.text).join("\n")).toContain("Provide --eval-spec");
  }, 60_000);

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
