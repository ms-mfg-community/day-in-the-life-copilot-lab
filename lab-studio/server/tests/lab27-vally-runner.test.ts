import { mkdirSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it } from "vitest";
import { resetSandbox, SANDBOX_DIR, writeWorkspaceFile } from "../src/sandbox.js";
import { runTerminalLine } from "../src/sim-terminal.js";
import { canonicalPath, classifyVally, runVallyCommand, studioMode, VALLY_LIMITS } from "../src/vally-runner.js";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "../../..");
const require = createRequire(import.meta.url);
const spec = "evals/hermetic/reviewer-routing/eval.yaml";

beforeEach(() => resetSandbox());

describe("Lab 27 real Vally runner", () => {
  it("pins Vally to the registry and resolves an SDK at least as new as the recording", () => {
    const registry = readFileSync(resolve(repo, "docs/_meta/registry.yaml"), "utf8");
    const pin = /^vally_cli_version:\s*["']?([^"'\s#]+)/m.exec(registry)?.[1];
    const packageJson = JSON.parse(readFileSync(resolve(here, "../package.json"), "utf8"));
    const provenance = JSON.parse(readFileSync(resolve(repo, "labs/fixtures/lab27/evals/fixtures/recorded-live/provenance.json"), "utf8"));
    const cli = require.resolve("@microsoft/vally-cli/package.json");
    const sdk = require.resolve("@github/copilot-sdk", { paths: [dirname(cli)] });
    const version = JSON.parse(readFileSync(resolve(dirname(sdk), "../..", "package.json"), "utf8")).version as string;
    const compare = (a: string, b: string) => a.split(".").map(Number).reduce((delta, n, i) => delta || n - Number(b.split(".")[i]), 0);
    expect(packageJson.dependencies["@microsoft/vally-cli"]).toBe(pin);
    expect(packageJson.dependencies["@microsoft/vally-cli"]).toBe("0.21.0");
    expect(compare(version, provenance.copilotSdkVersion)).toBeGreaterThanOrEqual(0);
  });

  it("returns an action, never simulates Vally, and parses stdin and opt-in", () => {
    const action = runTerminalLine(`vally grade -e ${spec} < saved.jsonl`, "shell");
    expect(action).toMatchObject({ action: "vally-run", args: ["grade", "-e", spec], stdinFile: "saved.jsonl" });
    expect(runTerminalLine("vally --version", "shell")).toMatchObject({ action: "vally-run", args: ["--version"] });
    expect(runTerminalLine("vally eval --executor mock --confirm-live --max-aic 5", "shell")).toMatchObject({
      action: "vally-run", liveOptIn: { confirmLive: true, maxAic: 5 },
    });
  });

  it("classifies prompt and panel graders as billable even under mock without skip-grade", () => {
    writeWorkspaceFile(spec, "name: test\nstimuli:\n  - name: case\n    graders:\n      - type: prompt\n        name: judge\n");
    expect(classifyVally(["eval", "-e", spec, "--executor", "mock"], "local", SANDBOX_DIR).billable).toBe(true);
    expect(classifyVally(["eval", "-e", spec, "--executor", "mock", "--skip-grade"], "local", SANDBOX_DIR).billable).toBe(false);
    expect(classifyVally(["grade", "-e", spec], "local", SANDBOX_DIR).billable).toBe(true);
    writeWorkspaceFile(spec, "name: test\nstimuli:\n  - name: case\n    graders:\n      - type: panel\n        name: judge\n");
    expect(classifyVally(["eval", "-e", spec, "--executor", "mock"], "local", SANDBOX_DIR).billable).toBe(true);
  });

  it("refuses flags, live runs and hosted learner graders without a process", async () => {
    for (const args of [["eval", "--executor-plugin", "x"], ["grade", "--backend", "x"], ["lint", "--in-place"], ["serve"], ["eval", "--executor", "mock", "--shard-strategy", "x"]]) {
      const result = await runVallyCommand({ args, mode: "local", root: SANDBOX_DIR });
      expect(result.exitCode).toBe(403);
      expect(result.blocks.every((b) => b.sim !== true)).toBe(true);
    }
    expect((await runVallyCommand({ args: ["eval", "-e", spec], mode: "hosted", root: SANDBOX_DIR })).exitCode).toBe(403);
    writeWorkspaceFile("evals/custom.yaml", "name: learner\nstimuli: []");
    expect((await runVallyCommand({ args: ["eval", "-e", "evals/custom.yaml", "--executor", "mock"], mode: "hosted", root: SANDBOX_DIR })).exitCode).toBe(403);
    expect((await runVallyCommand({ args: ["compare"], mode: "local", root: SANDBOX_DIR })).exitCode).toBe(403);
  });

  it("confines canonical paths and rejects symlink escapes and host paths", () => {
    const outside = join(SANDBOX_DIR, "..", "outside");
    mkdirSync(outside, { recursive: true });
    symlinkSync(outside, join(SANDBOX_DIR, "escape"), process.platform === "win32" ? "junction" : "dir");
    expect(() => canonicalPath(SANDBOX_DIR, "escape/file")).toThrow(/sandbox/i);
    expect(() => canonicalPath(SANDBOX_DIR, "../outside/file")).toThrow(/sandbox/i);
    expect(() => canonicalPath(SANDBOX_DIR, outside)).toThrow(/sandbox/i);
    expect(canonicalPath(SANDBOX_DIR, "new/results.jsonl")).toBe(realpathSync(SANDBOX_DIR) + "/new/results.jsonl".replace(/\//g, process.platform === "win32" ? "\\" : "/"));
  });

  it("uses the real pinned binary and writes output without a simulated badge", async () => {
    const result = await runVallyCommand({ args: ["--version"], mode: "local", root: SANDBOX_DIR });
    expect(result.exitCode).toBe(0);
    expect(result.blocks.map((b) => b.text).join("\n")).toMatch(/0\.21\.0/);
    expect(result.blocks.every((b) => b.sim !== true)).toBe(true);
  });

  it("runs the shipped self-check in hosted mode with the frozen live recording", async () => {
    const result = await runVallyCommand({
      args: ["node", "evals/graders/self-check.cjs"],
      mode: "hosted",
      root: SANDBOX_DIR,
    });
    expect(result.exitCode, result.blocks.map((b) => b.text).join("\n")).toBe(0);
    expect(result.blocks.map((b) => b.text).join("\n")).toMatch(/self-check: 5\/5 checks passed/);
  });

  it("locks one sandbox at a time and exposes explicit time and output caps", async () => {
    const outputs = await Promise.all([
      runVallyCommand({ args: ["--version"], mode: "local", root: SANDBOX_DIR }),
      runVallyCommand({ args: ["--version"], mode: "local", root: SANDBOX_DIR }),
    ]);
    expect(outputs.map((out) => out.exitCode).sort()).toEqual([0, 409]);
    expect(VALLY_LIMITS).toEqual({ freeTimeout: 30_000, liveTimeout: 120_000, maxBuffer: 512 * 1024, gradeTimeout: 120_000, gradeMaxBuffer: 2 * 1024 * 1024, evalTimeout: 120_000 });
  });

  it("inspects every repeated spec and refuses a local billable command without opt-in", () => {
    writeWorkspaceFile("evals/static.yaml", "name: static\nstimuli:\n  - name: case\n    graders:\n      - type: program\n");
    writeWorkspaceFile("evals/judge.yaml", "name: judge\nstimuli:\n  - name: case\n    graders:\n      - type: panel\n");
    expect(classifyVally(["eval", "-e", "evals/static.yaml", "-e", "evals/judge.yaml", "--executor", "mock"], "local", SANDBOX_DIR).billable).toBe(true);
  });

  it("counts filtered suite stimuli and explicit model/run combinations", () => {
    writeWorkspaceFile(".vally.yaml", "suites:\n  pr-gate:\n    evals: [evals/filter.yaml]\n    filter:\n      priority: p0\n");
    writeWorkspaceFile("evals/filter.yaml", "name: filtered\nstimuli:\n  - name: one\n    tags:\n      priority: p0\n  - name: two\n    tags:\n      priority: p1\n");
    expect(classifyVally(["eval", "--suite", "pr-gate", "--executor", "mock", "--runs", "3", "--model", "claude-haiku-4.5,claude-sonnet-5"], "local", SANDBOX_DIR).estimate).toEqual({ stimuli: 1, runs: 3, models: 2, trials: 6, judgePasses: 0 });
  });

  it("hosted lint checks the learner spec while eval uses only the shipped static spec", async () => {
    const source = readFileSync(resolve(here, "../../client/src/labs/lab27.tsx"), "utf8");
    const learner = /const REVIEWER_ROUTING_EVAL_YAML = `((?:[^`\\]|\\.)*)`;/.exec(source)?.[1] ?? "";
    const grader = /const ISSUED_GRADER_MJS = `((?:[^`\\]|\\.)*)`;/.exec(source)?.[1] ?? "";
    writeWorkspaceFile(".github/evals/graders/tool-calls-issued.mjs", grader);
    writeWorkspaceFile(spec, learner.replace("threshold: 1.0", "threshold: 1.5"));
    const red = await runVallyCommand({ args: ["lint", "-e", spec, "--strict"], mode: "hosted", root: SANDBOX_DIR });
    expect(red.exitCode).toBe(1);
    writeWorkspaceFile(spec, learner);
    const green = await runVallyCommand({ args: ["lint", "-e", spec, "--strict"], mode: "hosted", root: SANDBOX_DIR });
    expect(green.exitCode, green.blocks.map((block) => block.text).join("\n")).toBe(0);
    const mock = await runVallyCommand({ args: ["eval", "-e", spec, "--executor", "mock", "--workers", "1"], mode: "hosted", root: SANDBOX_DIR });
    expect(mock.exitCode).toBe(0);
    const gate = await runVallyCommand({ args: ["eval", "-e", spec, "--executor", "mock", "--workers", "1", "--require-pass"], mode: "hosted", root: SANDBOX_DIR });
    expect(gate.exitCode).toBe(1);
    expect(gate.blocks.every((block) => block.sim !== true)).toBe(true);
  }, 90_000);

  it("uses only explicit deployment configuration and fails closed", () => {
    expect(studioMode({ LAB_STUDIO_MODE: "local", LAB_STUDIO_HOST: "0.0.0.0" })).toBe("local");
    expect(studioMode({ LAB_STUDIO_HOSTED: "1", LAB_STUDIO_HOST: "localhost" })).toBe("hosted");
    expect(studioMode({ LAB_STUDIO_MODE: "local", LAB_STUDIO_HOSTED: "1" })).toBe("hosted");
    expect(studioMode({ LAB_STUDIO_HOST: "0.0.0.0" })).toBe("hosted");
    expect(studioMode({ LAB_STUDIO_MODE: "unexpected" })).toBe("hosted");
    expect(studioMode({})).toBe("hosted");
  });
});
