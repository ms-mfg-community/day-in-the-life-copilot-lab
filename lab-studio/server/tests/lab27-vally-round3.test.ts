import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetSandbox, SANDBOX_DIR, writeWorkspaceFile } from "../src/sandbox.js";
import { commandHistory, recordVallyExit } from "../src/sim-terminal.js";
import { classifyVally, FREE_GRADER_TYPES, runVallyCommand, SHIPPED_ROOT } from "../src/vally-runner.js";
import { runVerify, WORKER_ENV, WORKER_NODE_FLAGS } from "../src/verify.js";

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

function record(line: string, exitCode: number): void {
  commandHistory.push({ line, mode: "shell", at: Date.now() });
  recordVallyExit(line, exitCode);
}

const text = (result: { blocks: { text: string }[] }): string => result.blocks.map((block) => block.text).join("\n");

describe("Lab 27 Vally round three: fail-closed consent and confinement", () => {
  it("classifies only literal built-in non-LLM grader types as free", () => {
    const free = spec("evals/free.yaml", "      - type: program\n        name: a\n      - type: tool-calls\n        name: b\n");
    expect(classifyVally(mockEval(free), "local", SANDBOX_DIR).billable).toBe(false);
    const param = spec("evals/param.yaml", '      - type: "${GRADER_TYPE}"\n        name: judge\n');
    expect(classifyVally([...mockEval(param), "--param", "GRADER_TYPE=prompt"], "local", SANDBOX_DIR)).toMatchObject({ billable: true, estimate: { judgePasses: 1 } });
    expect(classifyVally(mockEval(param), "local", SANDBOX_DIR).billable).toBe(true);
    expect(classifyVally([...mockEval(param), "--param", "GRADER_TYPE=prompt", "--skip-grade"], "local", SANDBOX_DIR).billable).toBe(false);
    expect(classifyVally(mockEval(spec("evals/plugin.yaml", "      - type: my-plugin-judge\n        name: judge\n")), "local", SANDBOX_DIR).billable).toBe(true);
    expect(classifyVally(mockEval(spec("evals/typeless.yaml", "      - name: judge\n")), "local", SANDBOX_DIR).billable).toBe(true);
    writeWorkspaceFile("evals/outer.yaml", "name: outer\ngraders:\n  - type: prompt\n    name: judge\nstimuli:\n  - name: one\n    prompt: Read the file.\n    graders:\n      - type: program\n        name: a\n");
    expect(classifyVally(mockEval("evals/outer.yaml"), "local", SANDBOX_DIR).billable).toBe(true);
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

  it("estimates the shipped T4 experiment as 3 stimuli x 5 runs x 2 variants", () => {
    for (const path of ["evals/experiments/t4-models.yaml", "evals/comparisons/t4-models/eval.yaml"]) {
      writeWorkspaceFile(path, readFileSync(join(SHIPPED_ROOT, path), "utf8"));
    }
    const args = ["experiment", "run", "evals/experiments/t4-models.yaml"];
    expect(classifyVally(args, "local", SANDBOX_DIR)).toMatchObject({ billable: true, estimate: { stimuli: 3, runs: 5, models: 2, variants: 2, trials: 30, judgePasses: 0 } });
    expect(classifyVally([...args, "--variant", "model-sonnet"], "local", SANDBOX_DIR).estimate).toMatchObject({ trials: 15, variants: 1 });
    expect(classifyVally([...args, "--dry-run"], "local", SANDBOX_DIR).billable).toBe(false);
    expect(classifyVally(args, "hosted", SHIPPED_ROOT).estimate.trials).toBe(30);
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

  it("hosted eval-spec Verify needs the exit-0 mock run as well as the require-pass red run", async () => {
    writeWorkspaceFile(LEARNER_GRADER, shipped("ISSUED_GRADER_MJS"));
    writeWorkspaceFile(".vally.yaml", shipped("VALLY_CONFIG_YAML"));
    writeWorkspaceFile(LEARNER_SPEC, shipped("REVIEWER_ROUTING_EVAL_YAML"));
    writeWorkspaceFile("vally-results/last-lint.txt", `✔ ${LEARNER_SPEC} is valid\n`);
    writeWorkspaceFile("vally-results/run-1/results.jsonl", `${JSON.stringify({ type: "trial-result", stimulus: "route-pr-diff-to-code-reviewer", gradeResult: { passed: false } })}\n`);
    record(`vally lint -e ${LEARNER_SPEC} --strict`, 0);
    record("vally eval --suite pr-gate --executor mock --require-pass", 1);
    const redOnly = await runVerify("lab27/eval-spec", "hosted");
    expect(redOnly.pass).toBe(false);
    expect(redOnly.message).toMatch(/exit 0/);
    record("vally eval --suite pr-gate --executor mock --require-pass", 0);
    record("vally eval --suite pr-gate --executor mock --require-pass", 1);
    expect((await runVerify("lab27/eval-spec", "hosted")).pass, "a green run with --require-pass is not the free exit-0 run").toBe(false);
    record("vally eval --suite pr-gate --executor mock", 0);
    record("vally eval --suite pr-gate --executor mock --require-pass", 1);
    expect(await runVerify("lab27/eval-spec", "hosted")).toMatchObject({ pass: true });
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
