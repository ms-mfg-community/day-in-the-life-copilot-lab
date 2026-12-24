import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir, tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runVallyCommand, SHIPPED_ROOT, VALLY_LIMITS } from "../src/vally-runner.js";

const { execFile } = vi.hoisted(() => ({ execFile: vi.fn() }));
vi.mock("node:child_process", () => ({ execFile }));

const require = createRequire(import.meta.url);
const spec = "eval.yaml";
const results = '{"type":"trial-result","stimulus":"one"}\n';
const freeTimeout = 30_000;
const liveTimeout = 120_000;
const maxBuffer = 512 * 1024;
const costCeiling = 2.5;
const version = "0.21.0\n";
const mockEval = ["eval", "-e", spec, "--executor", "mock"];

type ChildError = Error & { code?: string | number; killed?: boolean };
type ChildCallback = (error: ChildError | null, stdout: string, stderr: string) => void;

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "lab27-process-"));
  writeFileSync(join(root, spec), "name: example\nstimuli:\n  - name: one\n    prompt: Read the example.\n");
  execFile.mockReset();
});

afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

function finish(callback: ChildCallback, error: ChildError | null, stdout = "", spawned = true) {
  const stdin = { on: vi.fn(), end: vi.fn() };
  const handlers = new Map<string, () => void>();
  queueMicrotask(() => {
    if (spawned) handlers.get("spawn")?.();
    callback(error, stdout, "");
  });
  return { stdin, on: vi.fn((event: string, handler: () => void) => handlers.set(event, handler)) };
}

/** Like Vally: each run that has an output folder writes a new run folder in it; `compare` has none. */
function writeTrial(args: string[]): string | undefined {
  const at = args.indexOf("--output-dir");
  if (at < 0) return undefined;
  const output = args[at + 1]!;
  let name = "example-run";
  for (let index = 2; existsSync(join(output, name)); index++) name = `example-run-${index}`;
  const artifact = join(output, name, "results.jsonl");
  mkdirSync(dirname(artifact), { recursive: true });
  writeFileSync(artifact, results);
  return artifact;
}

describe("Lab 27 Vally child-process boundary", () => {
  it("only attributes a failed trial from this run's new result folder", async () => {
    const failed = '{"type":"trial-result","status":"success","gradeResult":{"passed":false}}\n';
    const error = Object.assign(new Error("failed"), { code: 1 });
    mkdirSync(join(root, "vally-results", "old"), { recursive: true });
    writeFileSync(join(root, "vally-results", "old", "results.jsonl"), failed);
    execFile.mockImplementationOnce((_node, _args, _options, callback: ChildCallback) => finish(callback, error, "invalid spec"));
    const unrelated = await runVallyCommand({ args: [...mockEval, "--require-pass"], root, mode: "local" });
    expect(unrelated.redEvidence).toBeUndefined();
    execFile.mockImplementationOnce((_node, args: string[], _options, callback: ChildCallback) => {
      writeFileSync(writeTrial(args)!, failed);
      return finish(callback, error);
    });
    const red = await runVallyCommand({ args: [...mockEval, "--require-pass"], root, mode: "local" });
    expect(red.redEvidence).toBe("failed-trial");
  });

  it("records the threshold diagnostic but not an unrelated lint failure", async () => {
    const error = Object.assign(new Error("failed"), { code: 1 });
    execFile.mockImplementationOnce((_node, _args, _options, callback: ChildCallback) => finish(callback, error, "invalid YAML"));
    const unrelated = await runVallyCommand({ args: ["lint", "-e", spec, "--strict"], root, mode: "local" });
    expect(unrelated.redEvidence).toBeUndefined();
    execFile.mockImplementationOnce((_node, _args, _options, callback: ChildCallback) => finish(callback, error, "scoring-threshold-range"));
    const red = await runVallyCommand({ args: ["lint", "-e", spec, "--strict"], root, mode: "local" });
    expect(red.redEvidence).toBe("threshold");
  });
  it("reports false started when execFile fails before spawning", async () => {
    const noEntry = Object.assign(new Error("spawn ENOENT"), { code: "ENOENT" });
    execFile.mockImplementationOnce((_node, _args, _options, callback: ChildCallback) =>
      finish(callback, noEntry, "", false),
    );

    const run = await runVallyCommand({ args: ["--version"], root, mode: "local" });

    expect(run).toMatchObject({ exitCode: 1, started: false });
  });

  it("uses the installed entrypoint, rehomes artifacts, and gives the child an isolated environment", async () => {
    vi.stubEnv("LAB27_TEST_PRIVATE", "not-forwarded");
    execFile.mockImplementationOnce((_node, args: string[], _options, callback: ChildCallback) => {
      writeTrial(args);
      return finish(callback, null, "A mock trial completed.\n");
    });

    const run = await runVallyCommand({ args: [...mockEval, "--output-dir", "ignored-output"], root, mode: "local" });

    const cli = join(dirname(require.resolve("@microsoft/vally-cli/package.json")), "dist", "index.js");
    expect(execFile).toHaveBeenCalledExactlyOnceWith(
      process.execPath,
      [cli, "eval", "-e", join(root, spec), "--executor", "mock", "--output-dir", join(root, "vally-results")],
      {
        cwd: root,
        env: {
          PATH: dirname(process.execPath),
          HOME: join(root, ".vally-home"),
          USERPROFILE: join(root, ".vally-home"),
          NODE_ENV: "production",
          VALLY_TELEMETRY_OPTOUT: "1",
          DO_NOT_TRACK: "1",
        },
        timeout: VALLY_LIMITS.evalTimeout,
        maxBuffer,
      },
      expect.any(Function),
    );
    expect(run).toMatchObject({ exitCode: 0, started: true, blocks: [{ text: "A mock trial completed.", sim: false }, { text: "exit code 0", sim: false }] });
    expect(readFileSync(join(root, "vally-results/results.jsonl"), "utf8")).toBe(results);
  });

  it("reports timeout and output overflow and accepts a retry in the same sandbox", async () => {
    const killed = Object.assign(new Error("execution was stopped"), { killed: true });
    const overflow = Object.assign(new Error("output overflow"), { code: "ERR_CHILD_PROCESS_STDIO_MAXBUFFER" });
    execFile
      .mockImplementationOnce((_node, _args, _options, callback: ChildCallback) => finish(callback, killed))
      .mockImplementationOnce((_node, _args, _options, callback: ChildCallback) => finish(callback, overflow))
      .mockImplementationOnce((_node, _args, _options, callback: ChildCallback) => finish(callback, null, version));
    const request = { args: ["--version"], root, mode: "local" as const };

    const timedOut = await runVallyCommand(request);
    const tooMuchOutput = await runVallyCommand(request);
    const retry = await runVallyCommand(request);

    expect(timedOut).toMatchObject({ exitCode: 124, blocks: [{ text: expect.stringMatching(/timed out/), sim: false }, { text: "exit code 124", tone: "error" }] });
    expect(tooMuchOutput).toMatchObject({ exitCode: 125, blocks: [{ text: expect.stringMatching(/512 KiB cap/), sim: false }, { text: "exit code 125", tone: "error" }] });
    expect(retry).toMatchObject({ exitCode: 0 });
    expect(readFileSync(join(root, "vally-results/last---version.txt"), "utf8")).toBe(version);
  });

  it("starts an opted-in job only after confirmation and prices its result at the chosen ceiling", async () => {
    const request = { args: ["eval", "-e", spec, "--runs", "2"], root, mode: "local" as const };

    const preview = await runVallyCommand(request);

    expect(preview).toMatchObject({ exitCode: 403, started: false, optIn: true, estimate: { stimuli: 1, runs: 2, models: 1, trials: 2, judgePasses: 0 } });
    expect(execFile).not.toHaveBeenCalled();
    execFile
      .mockImplementationOnce((_node, args: string[], _options, callback: ChildCallback) => {
        writeTrial(args);
        return finish(callback, null, "An approved trial completed.\n");
      })
      .mockImplementationOnce((_node, _args, _options, callback: ChildCallback) => finish(callback, null, "Budget status: PASS\n"));

    const run = await runVallyCommand({ ...request, liveOptIn: { confirmLive: true, maxAic: costCeiling } });

    expect(run).toMatchObject({ exitCode: 0, billable: true, blocks: expect.arrayContaining([{ text: "Budget status: PASS\n", sim: false }]) });
    expect(execFile).toHaveBeenCalledTimes(2);
    expect(execFile).toHaveBeenNthCalledWith(1, process.execPath, expect.any(Array), expect.objectContaining({ timeout: liveTimeout }), expect.any(Function));
    expect(execFile).toHaveBeenNthCalledWith(2, process.execPath, [
      join(SHIPPED_ROOT, "evals/graders/eval-cost.cjs"),
      join(root, "vally-results/example-run/results.jsonl"),
      "--max-aic",
      String(costCeiling),
    ], { cwd: root, env: {}, timeout: freeTimeout, maxBuffer }, expect.any(Function));
  });

  it("launches a confirmed registry model and refuses any model id the registry does not list", async () => {
    execFile.mockImplementation((_node, args: string[], _options, callback: ChildCallback) => {
      if (String(args[0]).endsWith("eval-cost.cjs")) return finish(callback, null, "Budget status: PASS\n");
      writeTrial(args);
      return finish(callback, null, "An approved trial completed.\n");
    });
    const liveOptIn = { confirmLive: true, maxAic: costCeiling };
    for (const model of ["claude-sonnet-5", "claude-haiku-4.5"]) {
      const args = ["eval", "-e", spec, "--model", model];
      expect((await runVallyCommand({ args, root, mode: "local" })).exitCode, `${model} preview`).toBe(403);
      const run = await runVallyCommand({ args, root, mode: "local", liveOptIn });
      expect(run.exitCode, model).toBe(0);
      expect(execFile.mock.calls[0]?.[1]).toEqual(expect.arrayContaining(["--model", model]));
      execFile.mockClear();
    }
    for (const args of [["--model", "gpt-5"], ["--model", "models:"], ["--judge-model", "not-a-model"]]) {
      await runVallyCommand({ args: ["eval", "-e", spec, ...args], root, mode: "local" });
      const refused = await runVallyCommand({ args: ["eval", "-e", spec, ...args], root, mode: "local", liveOptIn });
      expect(refused.exitCode, args.join(" ")).toBe(403);
      expect(execFile).not.toHaveBeenCalled();
    }
  });

  it("fails an approved run whose priced agent AIC exceeds the chosen ceiling", async () => {
    execFile
      .mockImplementationOnce((_node, args: string[], _options, callback: ChildCallback) => {
        writeTrial(args);
        return finish(callback, null, "An approved trial completed.\n");
      })
      .mockImplementationOnce((_node, _args, _options, callback: ChildCallback) =>
        finish(callback, Object.assign(new Error("Command failed"), { code: 1 }), "Total root-only AIC: 2.93 AIC | Budget status: FAIL\n"));

    await runVallyCommand({ args: ["eval", "-e", spec], root, mode: "local" });
    const run = await runVallyCommand({ args: ["eval", "-e", spec], root, mode: "local", liveOptIn: { confirmLive: true, maxAic: 2 } });

    expect(run.exitCode).toBe(1);
    expect(run.blocks.map((block) => block.text).join("\n")).toMatch(/Budget status: FAIL/);
  });

  it("binds live consent to the exact command it previewed, for one run", async () => {
    execFile.mockImplementation((_node, args: string[], _options, callback: ChildCallback) => {
      if (String(args[0]).endsWith("eval-cost.cjs")) return finish(callback, null, "Budget status: PASS\n");
      writeTrial(args);
      return finish(callback, null, "An approved trial completed.\n");
    });
    const args = ["eval", "-e", spec, "--model", "claude-haiku-4.5"];
    const liveOptIn = { confirmLive: true, maxAic: costCeiling };

    const unseen = await runVallyCommand({ args, root, mode: "local", liveOptIn });
    expect(unseen).toMatchObject({ exitCode: 403, optIn: true, estimate: { trials: 1 } });
    expect(unseen.blocks.map((block) => block.text).join("\n")).toContain("1 trials");
    expect(execFile).not.toHaveBeenCalled();
    expect((await runVallyCommand({ args, root, mode: "local", liveOptIn })).exitCode, "the same command after its preview").toBe(0);
    execFile.mockClear();
    expect((await runVallyCommand({ args, root, mode: "local", liveOptIn })).exitCode, "one preview approves one run").toBe(403);
    await runVallyCommand({ args, root, mode: "local" });
    expect((await runVallyCommand({ args: [...args, "--runs", "3"], root, mode: "local", liveOptIn })).exitCode, "a preview never approves a different command").toBe(403);
    expect(execFile).not.toHaveBeenCalled();
  });

  it("runs an approved live eval with the operator's login and an isolated temp root outside the profile", async () => {
    vi.stubEnv("COPILOT_GITHUB_TOKEN", "token-for-test");
    vi.stubEnv("COPILOT_HOME", join(root, "operator-config-home"));
    vi.stubEnv("EVALUATE_USE_HOST_COPILOT_HOME", "1");
    vi.stubEnv("COPILOT_CLI_PATH", join(root, "operator-cli"));
    let env: NodeJS.ProcessEnv = {};
    execFile.mockImplementation((_node, args: string[], options: { env: NodeJS.ProcessEnv }, callback: ChildCallback) => {
      if (String(args[0]).endsWith("eval-cost.cjs")) return finish(callback, null, "Budget status: PASS\n");
      env = options.env;
      writeTrial(args);
      return finish(callback, null, "An approved trial completed.\n");
    });
    const args = ["eval", "-e", spec, "--model", "claude-haiku-4.5"];
    await runVallyCommand({ args, root, mode: "local" });

    const run = await runVallyCommand({ args, root, mode: "local", liveOptIn: { confirmLive: true, maxAic: costCeiling } });

    expect(run.exitCode).toBe(0);
    expect(env).toMatchObject({ COPILOT_GITHUB_TOKEN: "token-for-test", VALLY_TELEMETRY_OPTOUT: "1", DO_NOT_TRACK: "1" });
    for (const name of ["COPILOT_HOME", "EVALUATE_USE_HOST_COPILOT_HOME", "COPILOT_CLI_PATH", "COPILOT_CLI_BINARY_VERSION", "COPILOT_CLI_RESOLVED_DIST_DIR"]) expect(env[name], name).toBeUndefined();
    for (const name of ["HOME", "USERPROFILE"]) if (process.env[name]) expect(env[name], name).toBe(process.env[name]);
    const temp = env.TEMP ?? "";
    expect(temp).not.toBe("");
    expect([env.TMP, env.TMPDIR]).toEqual([temp, temp]);
    expect(relative(homedir(), temp).startsWith(".."), `${temp} must be outside the user profile`).toBe(true);
    expect(relative(root, temp).startsWith(".."), `${temp} must be outside the sandbox`).toBe(true);
    expect(existsSync(temp), "the isolated run folder is removed after the run").toBe(false);
  });

  it("refuses an approved live run when its temp root sits under Copilot or agent configuration", async () => {
    const marked = mkdtempSync(join(tmpdir(), "lab27-marked-"));
    mkdirSync(join(marked, ".github"));
    vi.stubEnv("COPILOT_EVAL_TEMP", join(marked, "evals"));
    try {
      const args = ["eval", "-e", spec, "--model", "claude-haiku-4.5"];
      await runVallyCommand({ args, root, mode: "local" });
      const run = await runVallyCommand({ args, root, mode: "local", liveOptIn: { confirmLive: true, maxAic: costCeiling } });
      expect(run.exitCode).toBe(403);
      expect(run.blocks.map((block) => block.text).join("\n")).toMatch(/not isolated/);
      expect(execFile).not.toHaveBeenCalled();
    } finally {
      rmSync(marked, { recursive: true, force: true });
    }
  });

  it("shows sandbox-relative, escape-free output and ends with the exit code", async () => {
    const home = homedir();
    const stdout = [
      `\u001b[32m✔\u001b[39m Saved ${join(root, "vally-results", "run-1")}`,
      JSON.stringify({ status: "success", trajectory: { workDir: join(root, "work") }, note: join(home, "elsewhere") }),
    ].join("\n");
    execFile.mockImplementationOnce((_node, args: string[], _options, callback: ChildCallback) => {
      writeTrial(args);
      return finish(callback, Object.assign(new Error("failed"), { code: 1 }), `${stdout}\n`);
    });

    const run = await runVallyCommand({ args: mockEval, root, mode: "local" });

    const text = run.blocks.map((block) => block.text).join("\n");
    for (const hidden of [root, JSON.stringify(root).slice(1, -1), home, JSON.stringify(home).slice(1, -1)]) expect(text).not.toContain(hidden);
    expect(text).not.toMatch(/\u001b\[/);
    expect(text).toContain("<workspace>");
    expect(JSON.parse(run.blocks.find((block) => block.text.startsWith("{"))!.text).trajectory.workDir).toMatch(/^<workspace>/);
    expect(run.blocks.at(-1)).toMatchObject({ text: "exit code 1", tone: "error", sim: false });
    expect(readFileSync(join(root, "vally-results/last-eval.txt"), "utf8")).not.toContain(root);
  });

  it("stages the hosted fixture copy outside the learner sandbox and removes it afterwards", async () => {
    let cwd = "";
    execFile.mockImplementationOnce((_node, _args, options: { cwd: string }, callback: ChildCallback) => {
      cwd = options.cwd;
      return finish(callback, null, "valid\n");
    });

    const run = await runVallyCommand({ args: ["lint", "-e", "evals/hermetic/reviewer-routing/eval.yaml", "--strict"], root, mode: "hosted" });

    expect(run.exitCode).toBe(0);
    expect(cwd).not.toBe("");
    expect(relative(root, cwd).startsWith("..")).toBe(true);
    expect(existsSync(cwd)).toBe(false);
  });

  it("gives a free grade its own bounded time and output allowance", async () => {
    writeFileSync(join(root, "saved.jsonl"), results);
    execFile.mockImplementationOnce((_node, _args, _options, callback: ChildCallback) => finish(callback, null, "graded\n"));

    const run = await runVallyCommand({ args: ["grade", "-e", spec], stdinFile: "saved.jsonl", root, mode: "local" });

    expect(run.exitCode).toBe(0);
    expect(execFile.mock.calls[0]?.[2]).toMatchObject({ timeout: VALLY_LIMITS.gradeTimeout, maxBuffer: VALLY_LIMITS.gradeMaxBuffer });
    expect(VALLY_LIMITS).toMatchObject({ gradeTimeout: 120_000, gradeMaxBuffer: 2 * 1024 * 1024, evalTimeout: 120_000 });
  });

  it("refuses a hosted lint whose spec points any path field outside the sandbox", async () => {
    for (const field of ["assets: ../../outside", "artifact_dir: ../../outside", "diff_file: ../../outside.diff"]) {
      writeFileSync(join(root, spec), `name: example\n${field}\nstimuli:\n  - name: one\n    prompt: Read the example.\n`);
      const run = await runVallyCommand({ args: ["lint", "-e", spec, "--strict"], root, mode: "hosted" });
      expect(run.exitCode, field).toBe(403);
      expect(execFile).not.toHaveBeenCalled();
    }
  });

  it("refuses an interpolated judge type without opt-in, in either mode, before any process", async () => {
    writeFileSync(join(root, spec), 'name: example\nstimuli:\n  - name: one\n    prompt: Read the example.\n    graders:\n      - type: "${GRADER_TYPE}"\n        name: judge\n');
    const args = [...mockEval, "--param", "GRADER_TYPE=prompt"];
    expect(await runVallyCommand({ args, root, mode: "local" })).toMatchObject({ exitCode: 403, optIn: true, billable: true });
    expect((await runVallyCommand({ args, root, mode: "hosted" })).exitCode).toBe(403);
    expect(execFile).not.toHaveBeenCalled();
  });

  it("never loads Vally plugins declared in a learner project config", async () => {
    writeFileSync(join(root, ".vally.yaml"), "plugins:\n  grader:\n    - ./judge-plugin.mjs\n");
    writeFileSync(join(root, "saved.jsonl"), "");
    for (const [args, stdinFile] of [[mockEval], [["lint", "-e", spec, "--strict"]], [["grade", "-e", spec], "saved.jsonl"]] as const) {
      const run = await runVallyCommand({ args: [...args], stdinFile, root, mode: "local" });
      expect(run.exitCode, args.join(" ")).toBe(403);
      expect(run.blocks.map((block) => block.text).join("\n")).toMatch(/plugins/);
    }
    expect(execFile).not.toHaveBeenCalled();
  });

  it("previews the real size of a learner copy of the T4 experiment before consent", async () => {
    for (const path of ["evals/experiments/t4-models.yaml", "evals/comparisons/t4-models/eval.yaml"]) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), readFileSync(join(SHIPPED_ROOT, path), "utf8"));
    }
    const preview = await runVallyCommand({ args: ["experiment", "run", "evals/experiments/t4-models.yaml"], root, mode: "local" });
    expect(preview).toMatchObject({ exitCode: 403, optIn: true, estimate: { stimuli: 3, runs: 5, variants: 2, trials: 30 } });
    expect(preview.blocks.map((block) => block.text).join("\n")).toContain("30 trials");
    expect(execFile).not.toHaveBeenCalled();
  });

  it("describes mixed experiment estimates as based on raw specs without parameter expansion", async () => {
    mkdirSync(join(root, "evals/experiments"), { recursive: true });
    mkdirSync(join(root, "evals"), { recursive: true });
    writeFileSync(join(root, "evals/experiments/mixed.yaml"), `name: mixed
evals:
  - ../few.yaml
  - ../many.yaml
overrides:
  runs: 2
  model: claude-haiku-4.5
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
    writeFileSync(join(root, "evals/many.yaml"), "name: many\ndefaults:\n  runs: 7\nstimuli:\n  - name: one\n  - name: two\n");
    writeFileSync(join(root, "evals/few.yaml"), "name: few\ndefaults:\n  runs: 3\nstimuli:\n  - name: one\n");
    const preview = await runVallyCommand({ args: ["experiment", "run", "evals/experiments/mixed.yaml"], root, mode: "local" });
    expect(preview).toMatchObject({ exitCode: 403, optIn: true, estimate: { stimuli: 3, variants: 2, trials: 42 } });
    const text = preview.blocks.map((block) => block.text).join("\n");
    expect(text).toContain("estimate from raw specs (parameter expansions not included): 3 stimuli, 2 variants");
    expect(text).not.toContain("3 stimuli ×");
    expect(execFile).not.toHaveBeenCalled();
  });

  it("asks again when the spec or project config behind a previewed command changes", async () => {
    execFile.mockImplementation((_node, args: string[], _options, callback: ChildCallback) => {
      if (String(args[0]).endsWith("eval-cost.cjs")) return finish(callback, null, "Budget status: PASS\n");
      writeTrial(args);
      return finish(callback, null, "An approved trial completed.\n");
    });
    const args = ["eval", "-e", spec, "--model", "claude-haiku-4.5"];
    const liveOptIn = { confirmLive: true, maxAic: costCeiling };
    expect((await runVallyCommand({ args, root, mode: "local" })).estimate).toMatchObject({ trials: 1 });
    const stimuli = Array.from({ length: 10 }, (_, index) => `  - name: s${index}\n    prompt: Read the example.\n`).join("");
    writeFileSync(join(root, spec), `name: example\ndefaults:\n  runs: 10\nstimuli:\n${stimuli}`);
    const grown = await runVallyCommand({ args, root, mode: "local", liveOptIn });
    expect(grown, "the same text no longer describes the same work").toMatchObject({ exitCode: 403, optIn: true, estimate: { trials: 100 } });
    expect(execFile).not.toHaveBeenCalled();
    writeFileSync(join(root, ".vally.yaml"), "params:\n  MODEL: claude-haiku-4.5\n");
    expect((await runVallyCommand({ args, root, mode: "local", liveOptIn })).exitCode, "a changed project config needs a fresh preview").toBe(403);
    expect(execFile).not.toHaveBeenCalled();
    expect((await runVallyCommand({ args, root, mode: "local", liveOptIn })).exitCode, "the work just previewed runs").toBe(0);
  });

  it("prices only this live experiment's own run folder, never older runs beside it", async () => {
    for (const path of ["evals/experiments/t4-models.yaml", "evals/comparisons/t4-models/eval.yaml"]) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), readFileSync(join(SHIPPED_ROOT, path), "utf8"));
    }
    mkdirSync(join(root, "vally-results", "older-mock-run"), { recursive: true });
    writeFileSync(join(root, "vally-results", "older-mock-run", "results.jsonl"), results);
    let priced = "";
    execFile.mockImplementation((_node, args: string[], _options, callback: ChildCallback) => {
      if (String(args[0]).endsWith("eval-cost.cjs")) { priced = args[1]!; return finish(callback, null, "Budget status: PASS\n"); }
      const output = args[args.indexOf("--output-dir") + 1]!;
      for (const variant of ["model-haiku", "model-sonnet"]) {
        mkdirSync(join(output, "2026-12-18T00-00-00-000Z", variant), { recursive: true });
        writeFileSync(join(output, "2026-12-18T00-00-00-000Z", variant, "results.jsonl"), results);
      }
      return finish(callback, null, "Experiment complete.\n");
    });
    const args = ["experiment", "run", "evals/experiments/t4-models.yaml"];
    await runVallyCommand({ args, root, mode: "local" });

    const run = await runVallyCommand({ args, root, mode: "local", liveOptIn: { confirmLive: true, maxAic: costCeiling } });

    expect(run.exitCode).toBe(0);
    expect(priced).toBe(join(root, "vally-results", "2026-12-18T00-00-00-000Z"));
  });

  it("applies no agent AIC budget to judge-only spend, and says so", async () => {
    execFile.mockImplementation((_node, args: string[], _options, callback: ChildCallback) => {
      if (String(args[0]).endsWith("eval-cost.cjs")) return finish(callback, null, "Budget status: UNKNOWN\n");
      writeTrial(args);
      return finish(callback, null, "Judged.\n");
    });
    writeFileSync(join(root, "judge.yaml"), "name: judge\nstimuli:\n  - name: one\n    prompt: Read the example.\n    graders:\n      - type: prompt\n        name: judge\n");
    writeFileSync(join(root, "a.jsonl"), `${JSON.stringify({ type: "trial-result", stimulus: "one" })}\n`);
    writeFileSync(join(root, "b.jsonl"), `${JSON.stringify({ type: "trial-result", stimulus: "one" })}\n`);
    const liveOptIn = { confirmLive: true, maxAic: costCeiling };
    for (const args of [
      ["eval", "-e", "judge.yaml", "--executor", "mock"],
      ["compare", "--baseline", "a.jsonl", "--treatment", "b.jsonl", "--judge-model", "claude-haiku-4.5"],
    ]) {
      await runVallyCommand({ args, root, mode: "local" });
      execFile.mockClear();
      const run = await runVallyCommand({ args, root, mode: "local", liveOptIn });
      expect(run.exitCode, args.join(" ")).toBe(0);
      expect(execFile, `${args[0]} must not be priced as agent AIC`).toHaveBeenCalledTimes(1);
      expect(run.blocks.map((block) => block.text).join("\n")).toMatch(/judge tokens only/);
    }
  });
});
