import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { beforeEach, describe, expect, it } from "vitest";
import { resetSandbox, SANDBOX_DIR, writeWorkspaceFile } from "../src/sandbox.js";
import { commandHistory, recordVallyExit } from "../src/sim-terminal.js";
import { classifyVally, runVallyCommand, SHIPPED_ROOT, VALLY_LIMITS } from "../src/vally-runner.js";
import { runVerify } from "../src/verify.js";

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const judgeSpec = "evals/llm-judge/review-quality/eval.yaml";
const compareSpec = "evals/comparisons/t4-models/eval.yaml";
const recording = "evals/fixtures/recorded-live/t4-models/model-haiku/results.jsonl";
const compareArgs = ["grade", "-e", compareSpec, "--workspace", ".", "--output", "jsonl"];
const compareLine = `vally ${compareArgs.join(" ")} < ${recording}`;

beforeEach(() => { resetSandbox(); commandHistory.length = 0; });

function shipJudge(): void {
  writeWorkspaceFile(".vally.yaml", "params:\n  MODEL: claude-haiku-4.5\n");
  writeWorkspaceFile(judgeSpec, readFileSync(join(SHIPPED_ROOT, judgeSpec), "utf8"));
}

function record(line: string, exitCode: number): void {
  commandHistory.push({ line, mode: "shell", at: Date.now() });
  recordVallyExit(line, exitCode);
}

/** Async on purpose: a synchronous spawn blocks the Vitest worker, whose RPC to the main process then times out under load. */
function childRun(args: string[], stdinFile: string, mode: "local" | "hosted"): Promise<{ status: number | null; stderr: string; result?: { exitCode: number; text: string } }> {
  const script = `import { runVallyCommand } from "./src/vally-runner.ts";
const result = await runVallyCommand({ args: JSON.parse(process.argv[2]), stdinFile: process.argv[3], mode: process.argv[4], root: process.argv[1] });
process.stdout.write(JSON.stringify({ exitCode: result.exitCode, text: result.blocks.map((block) => block.text).join("\\n") }));`;
  return new Promise((resolveRun) => {
    execFile(process.execPath, ["--import", pathToFileURL(require.resolve("tsx")).href, "--input-type=module", "-e", script, SANDBOX_DIR, JSON.stringify(args), stdinFile, mode], {
      // Above the runner's own bounded grade allowance, so the runner, not this harness, decides a timeout.
      cwd: resolve(here, ".."), encoding: "utf8", timeout: VALLY_LIMITS.gradeTimeout + 30_000, maxBuffer: 16 * 1024 * 1024,
      env: { ...process.env, VALLY_TELEMETRY_OPTOUT: "1", DO_NOT_TRACK: "1" },
    }, (error, stdout, stderr) => {
      const code = (error as { code?: unknown } | null)?.code;
      const status = error ? (typeof code === "number" ? code : null) : 0;
      resolveRun({ status, stderr, ...(status === 0 && stdout ? { result: JSON.parse(stdout) } : {}) });
    });
  });
}

describe("Lab 27 Vally round-two regressions", () => {
  it("contains an early stdin EOF without crashing the process or hiding the Vally error", async () => {
    const input = "large-input.jsonl";
    writeFileSync(join(SANDBOX_DIR, input), "x".repeat(1024 * 1024), "utf8");
    const child = await childRun(["grade", "-e", "missing.yaml", "--output", "jsonl"], input, "local");
    expect(child.status, child.stderr).toBe(0);
    const result = child.result!;
    expect(result.exitCode).toBe(1);
    expect(result.text).toMatch(/missing\.yaml|ENOENT/i);
    expect(result.text).not.toMatch(/EPIPE|write EOF|Unhandled/i);
  }, 180_000);

  it("re-grades the frozen T4 variant locally and Verify sees the real verdicts", async () => {
    const child = await childRun(compareArgs, recording, "local");
    expect(child.status, child.stderr).toBe(0);
    const result = child.result!;
    record(compareLine, result.exitCode);
    expect(result.exitCode, result.text.slice(0, 1500)).toBe(0);
    expect(existsSync(join(SANDBOX_DIR, compareSpec))).toBe(true);
    expect(readFileSync(join(SANDBOX_DIR, recording))).toEqual(readFileSync(join(SHIPPED_ROOT, recording)));
    expect(existsSync(join(SANDBOX_DIR, "dotnet/ContosoUniversity.Tests/Controllers/StudentsControllerTests.cs"))).toBe(true);
    const rows = readFileSync(join(SANDBOX_DIR, "vally-results/grade-results.jsonl"), "utf8").trim().split("\n").map((line) => JSON.parse(line));
    expect(rows).toHaveLength(15);
    expect(rows.every((row) => row.status === "success" && row.gradeResult && row.trajectory)).toBe(true);
    expect(rows.filter((row) => row.gradeResult.passed)).toHaveLength(12);
    expect(await runVerify("lab27/compare", "local")).toMatchObject({ pass: true });
  }, 180_000);

  it("re-grades the frozen T4 variant hosted without hitting the output cap or touching learner files", async () => {
    const result = await runVallyCommand({ args: compareArgs, stdinFile: recording, mode: "hosted", root: SANDBOX_DIR });
    record(compareLine, result.exitCode);
    expect(result.exitCode, result.blocks.map((block) => block.text).join("\n").slice(0, 1500)).toBe(0);
    const bytes = readFileSync(join(SANDBOX_DIR, "vally-results/grade-results.jsonl"));
    expect(bytes.length).toBeGreaterThan(512 * 1024);
    expect(bytes.toString("utf8").trim().split("\n")).toHaveLength(15);
    expect(createHash("sha256").update(readFileSync(join(SANDBOX_DIR, recording))).digest("hex"))
      .toBe(createHash("sha256").update(readFileSync(join(SHIPPED_ROOT, recording))).digest("hex"));
    expect(await runVerify("lab27/compare", "hosted")).toMatchObject({ pass: true });
  }, 180_000);

  it("matches Vally's comma-list and exclusion tags instead of treating them as literal values", async () => {
    shipJudge();
    const base = ["eval", "--executor", "mock", "-e", judgeSpec];
    for (const tags of [
      ["--tag", "kind=positive,negative"],
      ["--tag", "kind!=negative"],
      ["--tag", "cost=billable,free"],
      ["--tag=kind=positive,negative"],
      ["--tag", "kind=negative", "--tag", "kind=positive"],
    ]) {
      expect(await classifyVally([...base, ...tags], "local", SANDBOX_DIR)).toMatchObject({ billable: true, estimate: { stimuli: 1, judgePasses: 1 } });
      expect((await classifyVally([...base, ...tags, "--skip-grade"], "local", SANDBOX_DIR)).billable).toBe(false);
    }
    expect(await classifyVally([...base, "--tag", "kind!=positive"], "local", SANDBOX_DIR)).toMatchObject({ billable: false, estimate: { stimuli: 0, judgePasses: 0 } });
    expect((await classifyVally([...base, "--tag", "kind=positive,negative", "--tag", "kind!=positive"], "local", SANDBOX_DIR)).billable).toBe(false);
  });

  it("merges eval-level tags and child overrides and discovers all project specs without a selector", async () => {
    writeWorkspaceFile(".vally.yaml", "paths:\n  evals: [evals]\n");
    const spec = "evals/judge/eval.yaml";
    writeWorkspaceFile(spec, "name: judge\ntags:\n  cost: billable\n  tier: shared\nstimuli:\n  - name: one\n    prompt: hi\n    tags:\n      kind: positive\n    graders:\n      - type: prompt\n  - name: two\n    prompt: hi\n    tags:\n      cost: free\n    graders:\n      - type: program\n");
    const base = ["eval", "--executor", "mock"];
    expect(await classifyVally([...base, "-e", spec, "--tag", "cost=billable,free", "--tag", "tier=shared"], "local", SANDBOX_DIR)).toMatchObject({ billable: true, estimate: { stimuli: 2, judgePasses: 1 } });
    expect(await classifyVally([...base, "-e", spec, "--tag", "cost!=billable"], "local", SANDBOX_DIR)).toMatchObject({ billable: false, estimate: { stimuli: 1, judgePasses: 0 } });
    expect(await classifyVally(base, "local", SANDBOX_DIR)).toMatchObject({ billable: true, estimate: { stimuli: 2, judgePasses: 1 } });
    expect(await classifyVally([...base, "--tag", "cost=billable"], "local", SANDBOX_DIR)).toMatchObject({ billable: true, estimate: { stimuli: 1, judgePasses: 1 } });
  });

  it("counts judge passes for matching frozen grade inputs without running a judge", async () => {
    shipJudge();
    const input = "evals/fixtures/recorded-live/t5-agent/review-trajectories.jsonl";
    expect(await classifyVally(["grade", "-e", judgeSpec], "local", SANDBOX_DIR, input)).toMatchObject({ billable: true, estimate: { judgePasses: 10 } });
    expect(existsSync(join(SANDBOX_DIR, input))).toBe(false);
  });

  it("refuses hosted selector-free discovery before any process can start", async () => {
    const result = await runVallyCommand({ args: ["eval", "--executor", "mock"], mode: "hosted", root: SANDBOX_DIR });
    expect(result.exitCode).toBe(403);
    expect(result.blocks.map((block) => block.text).join("\n")).toMatch(/Hosted mode requires a shipped spec or suite/);
  });

  it("honors the last single executor option across both aliases before any process can start", async () => {
    writeWorkspaceFile("evals/static.yaml", "name: static\nstimuli:\n  - name: case\n    prompt: hi\n    graders:\n      - type: program\n");
    const base = ["eval", "-e", "evals/static.yaml"];
    for (const args of [
      [...base, "--executor", "mock", "--executor", "copilot-sdk"],
      [...base, "--executor", "mock", "--agent", "copilot-sdk"],
      [...base, "--agent=mock", "--executor=copilot-sdk"],
      [...base, "--executor=copilot-sdk", "--agent", "copilot"],
    ]) {
      expect((await classifyVally(args, "hosted", SANDBOX_DIR)).billable).toBe(true);
      expect((await classifyVally(args, "local", SANDBOX_DIR)).billable).toBe(true);
    }
    expect((await classifyVally([...base, "--executor", "copilot-sdk", "--executor", "mock"], "local", SANDBOX_DIR)).billable).toBe(false);
    expect((await classifyVally([...base, "--agent=copilot-sdk", "--executor=mock"], "local", SANDBOX_DIR)).billable).toBe(false);
  });
});
