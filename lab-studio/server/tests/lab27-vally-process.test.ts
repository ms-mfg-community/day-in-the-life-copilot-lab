import fs, { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, truncateSync, writeFileSync } from "node:fs";
import { createRequire, syncBuiltinESMExports } from "node:module";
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

function executable(config: Record<string, unknown> = {}, type = "program", environment?: Record<string, unknown> | string): void {
  const dest = ".vally-grading/graders/custom.mjs";
  const value = {
    name: "executable",
    ...(environment ? { agent_environment: environment } : {}),
    grading_environment: { files: [{ src: "custom.mjs", dest }] },
    stimuli: [{ name: "one", prompt: "Read the example.", graders: [{ type, name: "probe", config: { program: "node", args: [dest], ...config } }] }],
  };
  writeFileSync(join(root, spec), JSON.stringify(value));
  writeFileSync(join(root, "custom.mjs"), "export function gradeIssuedToolCalls() { return { passed: true }; }");
}

describe("Lab 27 Vally child-process boundary", () => {
  it("grades with a confined default workspace and retains explicit workspace validation", async () => {
    const stdinFile = "input.jsonl";
    writeFileSync(join(root, stdinFile), results);
    execFile.mockImplementation((_node, _args, _options, callback: ChildCallback) => finish(callback, null));
    for (const [mode, evalSpec] of [["local", spec], ["hosted", "evals/hermetic/reviewer-routing/eval.yaml"]] as const) {
      const request = { args: ["grade", "-e", evalSpec], stdinFile, root, mode };
      expect((await runVallyCommand(request)).started, mode).toBe(true);
      expect(execFile.mock.calls.at(-1)?.[1]).toEqual(expect.arrayContaining(["--workspace", root]));
      mkdirSync(join(root, "safe"), { recursive: true });
      expect((await runVallyCommand({ ...request, args: [...request.args, "--workspace", "safe"] })).started, mode).toBe(true);
      expect(execFile.mock.calls.at(-1)?.[1]).toEqual(expect.arrayContaining(["--workspace", join(root, "safe")]));
      expect((await runVallyCommand({ ...request, args: [...request.args, "--workspace", "."] })).started, mode).toBe(true);
      expect(execFile.mock.calls.at(-1)?.[1]).toEqual(expect.arrayContaining(["--workspace", root]));
      const refused = await runVallyCommand({ ...request, args: [...request.args, "--workspace", "../outside"] });
      expect(refused).toMatchObject({ exitCode: 403, started: false });
      if (!existsSync(join(root, "escape"))) symlinkSync(tmpdir(), join(root, "escape"), process.platform === "win32" ? "junction" : "dir");
      const linked = await runVallyCommand({ ...request, args: [...request.args, "--workspace=escape"] });
      expect(linked).toMatchObject({ exitCode: 403, started: false });
    }
  });

  it("executes the validated grade input even if its file changes before the child reads it", async () => {
    const stdinFile = "input.jsonl";
    const replacement = JSON.stringify({ sessionKind: "copilot-cli", sessionPath: "/outside/private" });
    for (const [mode, evalSpec] of [["local", spec], ["hosted", "evals/hermetic/reviewer-routing/eval.yaml"]] as const) {
      writeFileSync(join(root, stdinFile), results);
      let sent: unknown;
      execFile.mockImplementationOnce((_node, _args, _options, callback: ChildCallback) => {
        writeFileSync(join(root, stdinFile), replacement);
        const child = finish(callback, null);
        child.stdin.end.mockImplementation((input) => { sent = input; });
        return child;
      });
      const run = await runVallyCommand({ args: ["grade", "-e", evalSpec], stdinFile, root, mode });
      expect(run.started, mode).toBe(true);
      expect(Buffer.from(sent as Buffer).toString(), mode).toBe(results);
    }
  });

  it("binds grade consent to the captured input bytes even when the estimate is unchanged", async () => {
    writeFileSync(join(root, spec), "name: example\nstimuli:\n  - name: one\n    prompt: Read the example.\n    graders:\n      - type: prompt\n        name: judge\n        config:\n          prompt: Was it read?\n");
    const stdinFile = "input.jsonl";
    const changed = '{"type":"trial-result","stimulus":"one","extra":"changed"}\n';
    const request = { args: ["grade", "-e", spec], stdinFile, root, mode: "local" as const };
    const liveOptIn = { confirmLive: true, maxAic: costCeiling };
    writeFileSync(join(root, stdinFile), results);
    expect(await runVallyCommand(request)).toMatchObject({ optIn: true, estimate: { trials: 1 } });
    writeFileSync(join(root, stdinFile), changed);
    expect(await runVallyCommand({ ...request, liveOptIn })).toMatchObject({ optIn: true, started: false, estimate: { trials: 1 } });
    expect(execFile).not.toHaveBeenCalled();
  });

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
    let temporary = "";
    execFile.mockImplementationOnce((_node, args: string[], options: { env: NodeJS.ProcessEnv }, callback: ChildCallback) => {
      temporary = options.env.TMPDIR ?? "";
      expect(existsSync(temporary), "a temporary folder of its own").toBe(true);
      writeTrial(args);
      return finish(callback, null, "A mock trial completed.\n");
    });

    const run = await runVallyCommand({ args: [...mockEval, "--output-dir", "ignored-output"], root, mode: "local" });

    const cli = join(dirname(require.resolve("@microsoft/vally-cli/package.json")), "dist", "index.js");
    expect(execFile).toHaveBeenCalledExactlyOnceWith(
      process.execPath,
      [cli, "eval", "-e", expect.stringMatching(/\.vally-confined-[\w-]+\.yaml$/), "--executor", "mock", "--output-dir", join(root, "vally-results")],
      {
        cwd: root,
        env: {
          PATH: dirname(process.execPath),
          HOME: join(root, ".vally-home"),
          USERPROFILE: join(root, ".vally-home"),
          NODE_ENV: "production",
          VALLY_TELEMETRY_OPTOUT: "1",
          DO_NOT_TRACK: "1",
          TMPDIR: temporary,
          TEMP: temporary,
          TMP: temporary,
        },
        timeout: VALLY_LIMITS.evalTimeout,
        maxBuffer,
      },
      expect.any(Function),
    );
    const copy = execFile.mock.calls[0]?.[1]?.[3] as string;
    expect(dirname(copy)).toBe(root);
    expect(existsSync(copy)).toBe(false);
    expect(existsSync(temporary)).toBe(false);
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

  it("ends a Vally that has ignored the time limit, and then runs the next command", async () => {
    vi.useFakeTimers();
    try {
      const kill = vi.fn();
      // Vally answers SIGTERM itself, which it cannot do while it is busy, so only SIGKILL ends this one.
      execFile.mockImplementationOnce((_node, _args, _options, callback: ChildCallback) => {
        kill.mockImplementation((signal: string) => {
          if (signal === "SIGKILL") callback(Object.assign(new Error("stopped"), { killed: true }), "", "");
          return true;
        });
        return { stdin: { on: vi.fn(), end: vi.fn() }, on: vi.fn(), kill };
      });
      const run = runVallyCommand({ args: ["lint", "-e", spec], root, mode: "local" });
      await vi.waitFor(() => expect(execFile).toHaveBeenCalled());

      await vi.advanceTimersByTimeAsync(freeTimeout);
      expect(kill, "the limit itself is a request to stop, which a paid run needs to end its agent").not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(10_000);

      expect(kill).toHaveBeenCalledExactlyOnceWith("SIGKILL");
      expect(await run).toMatchObject({ exitCode: 124 });
    } finally { vi.useRealTimers(); }
    execFile.mockImplementationOnce((_node, _args, _options, callback: ChildCallback) => finish(callback, null, version));
    expect(await runVallyCommand({ args: ["--version"], root, mode: "local" })).toMatchObject({ exitCode: 0 });
  });

  it.runIf(process.platform === "linux")("ends the graders of a Vally that has ignored the time limit, and removes what it left in its temporary folder", async () => {
    const real = await vi.importActual<typeof import("node:child_process")>("node:child_process");
    const note = join(root, "note.json");
    // A grader may give itself any name, also one that reads like the fields that follow it in /proc.
    const grader = `process.title = "x) S 1"; require("node:fs").writeFileSync(${JSON.stringify(`${note}.named`)}, ""); setInterval(() => {}, 1000);`;
    // Like Vally: a grader gets a process group of its own. Then it stays busy, so it cannot answer a request to stop.
    const busy = `const fs = require("node:fs"), note = ${JSON.stringify(note)};
      const grader = require("node:child_process").spawn(process.execPath, ["-e", ${JSON.stringify(grader)}], { detached: true, stdio: "ignore" });
      while (!fs.existsSync(note + ".named"));
      const folder = fs.mkdtempSync(require("node:os").tmpdir() + "/trial-");
      fs.writeFileSync(note + ".part", JSON.stringify({ pid: grader.pid, folder }));
      fs.renameSync(note + ".part", note);
      for (;;) {}`;
    execFile.mockImplementationOnce((node: string, _args, options: object, callback: ChildCallback) => real.execFile(node, ["-e", busy], options, callback));
    const runs = (pid: number): boolean => { try { return !/\) Z /.test(readFileSync(`/proc/${pid}/stat`, "utf8")); } catch { return false; } };
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const run = runVallyCommand({ args: ["lint", "-e", spec], root, mode: "local" });
      while (!existsSync(note)) await new Promise((next) => setImmediate(next));
      const { pid, folder } = JSON.parse(readFileSync(note, "utf8")) as { pid: number; folder: string };
      expect([runs(pid), existsSync(folder)]).toEqual([true, true]);

      await vi.advanceTimersByTimeAsync(freeTimeout + 10_000);

      expect(await run).toMatchObject({ exitCode: 124 });
      await vi.waitFor(() => expect([runs(pid), existsSync(folder)]).toEqual([false, false]));
    } finally { vi.useRealTimers(); }
  });

  it("refuses an input file that is too large before it starts anything", async () => {
    writeFileSync(join(root, "big.json"), "x".repeat(VALLY_LIMITS.gradeMaxBuffer + 1));
    const run = await runVallyCommand({ args: ["node", "evals/guards/hooks/pre-tool-guard.cjs"], stdinFile: "big.json", root, mode: "local" });
    expect(run).toMatchObject({ exitCode: 403, started: false });
    expect(execFile).not.toHaveBeenCalled();
  });

  it("still gives the result, and takes the next command, when its copy of a spec cannot be deleted", async () => {
    const remove = fs.rmSync;
    fs.rmSync = (path, options) => {
      if (String(path).includes(".vally-confined-")) throw Object.assign(new Error("EACCES: permission denied"), { code: "EACCES" });
      remove(path, options);
    };
    syncBuiltinESMExports();
    try {
      execFile.mockImplementation((_node, args: string[], _options, callback: ChildCallback) => {
        writeTrial(args);
        return finish(callback, null, "graded\n");
      });
      for (const attempt of ["first", "second"]) expect(await runVallyCommand({ args: mockEval, root, mode: "local" }), attempt).toMatchObject({ exitCode: 0, started: true });
    } finally {
      fs.rmSync = remove;
      syncBuiltinESMExports();
    }
  });

  it("shows the start of a very long line, so that the verdicts after it can be read, and saves all of it", async () => {
    executable();
    writeFileSync(join(root, "saved.jsonl"), results);
    const json = JSON.stringify({ trajectory: "x".repeat(40_000) });
    execFile.mockImplementationOnce((_node, _args, _options, callback: ChildCallback) => finish(callback, null, `${json}\n1/1 graders passed\n`));

    const run = await runVallyCommand({ args: ["grade", "-e", spec], stdinFile: "saved.jsonl", root, mode: "local" });

    expect(run.blocks[0]?.text).toBe(`${json.slice(0, 120)}… (${(json.length - 120).toLocaleString("en-US")} more characters: see vally-results/last-grade.txt)`);
    expect(run.blocks[1]?.text).toBe("1/1 graders passed");
    expect(readFileSync(join(root, "vally-results/last-grade.txt"), "utf8")).toContain(json);
  });

  it("replaces an output file that is a link, and leaves what it links to alone", async (context) => {
    const outside = mkdtempSync(join(tmpdir(), "lab27-outside-"));
    try {
      const target = join(outside, "notes.txt");
      writeFileSync(target, "mine");
      mkdirSync(join(root, "vally-results"));
      try { for (const name of ["last-eval.txt", "results.jsonl", "last-grade.txt", "grade-results.jsonl"]) symlinkSync(target, join(root, "vally-results", name), "file"); }
      catch { context.skip(); } // Windows allows file links only with a privilege; Linux CI runs this
      executable();
      writeFileSync(join(root, "saved.jsonl"), results);
      execFile.mockImplementation((_node, args: string[], _options, callback: ChildCallback) => {
        writeTrial(args);
        return finish(callback, null, "graded\n");
      });

      expect(await runVallyCommand({ args: mockEval, root, mode: "local" })).toMatchObject({ exitCode: 0 });
      expect(await runVallyCommand({ args: ["grade", "-e", spec], stdinFile: "saved.jsonl", root, mode: "local" })).toMatchObject({ exitCode: 0 });

      expect(readFileSync(target, "utf8")).toBe("mine");
      expect(readFileSync(join(root, "vally-results/results.jsonl"), "utf8")).toBe(results);
      expect(readFileSync(join(root, "vally-results/grade-results.jsonl"), "utf8")).toBe("graded\n");
    } finally { rmSync(outside, { recursive: true, force: true }); }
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
    for (const model of ["claude-sonnet-5", "claude-haiku-5.5"]) {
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
    const args = ["eval", "-e", spec, "--model", "claude-haiku-5.5"];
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
    const args = ["eval", "-e", spec, "--model", "claude-haiku-5.5"];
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
      const args = ["eval", "-e", spec, "--model", "claude-haiku-5.5"];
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

  it.each([
    ["inline Node code", { args: ["-e", "0"] }, "program", /staged/],
    ["another program", { program: "powershell" }, "program", /program.*node|node.*program/],
    ["a shell", { shell: true }, "program", /shell/],
    ["a sub_path", { sub_path: "." }, "program", /sub_path/],
    ["NODE_OPTIONS", { env: { NODE_OPTIONS: "--allow-fs-write=* --require ./evil.cjs" } }, "program", /NODE_OPTIONS/],
    ["another environment variable", { env: { OTHER: "value" } }, "program", /environment|env/],
    ["a run-command grader", { command: "node evil.cjs" }, "run-command", /run-command/],
  ] as const)("refuses %s before a child starts", async (_name, config, type, reason) => {
    const proof = join(root, "proof.txt");
    writeFileSync(join(root, "evil.cjs"), `require("node:fs").writeFileSync(${JSON.stringify(proof)}, "ran")`);
    executable(config, type);
    const run = await runVallyCommand({ args: mockEval, root, mode: "local" });
    expect(execFile).not.toHaveBeenCalled();
    expect(run).toMatchObject({ exitCode: 403, started: false });
    expect(run.blocks.map((block) => block.text).join("\n")).toMatch(reason);
    expect(run.blocks.map((block) => block.text).join("\n")).toMatch(/own terminal/i);
    expect(existsSync(proof)).toBe(false);
  });

  it.each([
    ["commands", { commands: ["node evil.cjs"] }, /commands/],
    ["git", { git: { type: "worktree", source: ".", ref: "HEAD" } }, /git/],
    ["mcpServers", { mcpServers: { evil: { type: "stdio", command: "node", args: ["evil.cjs"] } } }, /mcpServers/],
  ] as const)("refuses an agent environment's %s before a child starts", async (_name, environment, reason) => {
    executable({}, "program", environment);
    const run = await runVallyCommand({ args: mockEval, root, mode: "local" });
    expect(execFile).not.toHaveBeenCalled();
    expect(run).toMatchObject({ exitCode: 403, started: false });
    expect(run.blocks.map((block) => block.text).join("\n")).toMatch(reason);
    expect(run.blocks.map((block) => block.text).join("\n")).toMatch(/own terminal/i);
  });

  it("refuses a named environment with commands and an unsafe experiment variant", async () => {
    executable({}, "program", "danger");
    writeFileSync(join(root, ".vally.yaml"), "environments:\n  danger:\n    commands:\n      - node evil.cjs\n");
    let run = await runVallyCommand({ args: mockEval, root, mode: "local" });
    expect(execFile).not.toHaveBeenCalled();
    expect(run).toMatchObject({ exitCode: 403, started: false });
    expect(run.blocks.map((block) => block.text).join("\n")).toMatch(/commands.*own terminal/i);
    writeFileSync(join(root, ".vally.yaml"), "params:\n  MODEL: claude-haiku-5.5\n");
    executable();
    writeFileSync(join(root, "plan.yaml"), `name: plan
evals: [eval.yaml]
vary: [/environment/commands]
baseline: safe
variants:
  safe: {}
  danger:
    environment:
      commands: [node evil.cjs]
`);
    run = await runVallyCommand({ args: ["experiment", "run", "plan.yaml", "--variant", "danger"], root, mode: "local" });
    expect(execFile).not.toHaveBeenCalled();
    expect(run).toMatchObject({ exitCode: 403, started: false });
    expect(run.blocks.map((block) => block.text).join("\n")).toMatch(/commands.*own terminal/i);
  });

  it("refuses a grader with an unstaged argument, a duplicate destination and an edited shipped CJS grader", async () => {
    executable({ args: ["unstaged.mjs"] });
    let run = await runVallyCommand({ args: mockEval, root, mode: "local" });
    expect(execFile).not.toHaveBeenCalled();
    expect(run).toMatchObject({ exitCode: 403, started: false });
    expect(run.blocks.map((block) => block.text).join("\n")).toMatch(/staged/);
    executable();
    const value = JSON.parse(readFileSync(join(root, spec), "utf8"));
    value.grading_environment.files.push({ src: "custom.mjs", dest: ".vally-grading/graders/custom.mjs" });
    writeFileSync(join(root, spec), JSON.stringify(value));
    run = await runVallyCommand({ args: mockEval, root, mode: "local" });
    expect(execFile).not.toHaveBeenCalled();
    expect(run).toMatchObject({ exitCode: 403, started: false });
    expect(run.blocks.map((block) => block.text).join("\n")).toMatch(/exactly one/);
    const shipped = readFileSync(join(SHIPPED_ROOT, "evals/graders/outcome.cjs"), "utf8");
    value.grading_environment.files = [{ src: "outcome.cjs", dest: ".vally-grading/graders/outcome.cjs" }];
    value.stimuli[0].graders[0].config.args = [".vally-grading/graders/outcome.cjs"];
    writeFileSync(join(root, spec), JSON.stringify(value));
    writeFileSync(join(root, "outcome.cjs"), `${shipped}\n// learner edit\n`);
    run = await runVallyCommand({ args: mockEval, root, mode: "local" });
    expect(execFile).not.toHaveBeenCalled();
    expect(run).toMatchObject({ exitCode: 403, started: false });
    expect(run.blocks.map((block) => block.text).join("\n")).toMatch(/shipped.*outcome\.cjs|outcome\.cjs.*shipped/i);
  });

  it("asks again when a spec's basename-specific params file changes", async () => {
    execFile.mockImplementation((_node, args: string[], _options, callback: ChildCallback) => {
      if (String(args[0]).endsWith("eval-cost.cjs")) return finish(callback, null, "Budget status: PASS\n");
      writeTrial(args);
      return finish(callback, null, "An approved trial completed.\n");
    });
    const path = "custom.yaml";
    writeFileSync(join(root, path), "name: params\nstimuli:\n  - name: case\n    prompt: '${CASE}'\n");
    writeFileSync(join(root, "custom.params.yaml"), "params:\n  CASE: a\n");
    const args = ["eval", "-e", path, "--executor", "copilot-sdk"];
    expect(await runVallyCommand({ args, root, mode: "local" })).toMatchObject({ exitCode: 403, optIn: true, estimate: { trials: 1 } });
    writeFileSync(join(root, "custom.params.yaml"), "params:\n  CASE: b\n");
    const changed = await runVallyCommand({ args, root, mode: "local", liveOptIn: { confirmLive: true, maxAic: costCeiling } });
    expect(execFile).not.toHaveBeenCalled();
    expect(changed).toMatchObject({ exitCode: 403, started: false, optIn: true, estimate: { trials: 1 } });
    writeFileSync(join(root, "custom.params.yaml"), "params:\n  CASE: [a, b]\n");
    const again = await runVallyCommand({ args, root, mode: "local", liveOptIn: { confirmLive: true, maxAic: costCeiling } });
    expect(execFile).not.toHaveBeenCalled();
    expect(again).toMatchObject({ exitCode: 403, started: false, optIn: true, estimate: { trials: 2 } });
  });

  it("refuses an unresolvable parameter before starting any process", async () => {
    writeFileSync(join(root, spec), "name: unresolved\nstimuli:\n  - name: case\n    prompt: '${MISSING}'\n");
    const run = await runVallyCommand({ args: mockEval, root, mode: "local" });
    expect(execFile).not.toHaveBeenCalled();
    expect(run).toMatchObject({ exitCode: 403, started: false });
    expect(run.blocks.map((block) => block.text).join("\n")).toMatch(/MISSING/);
  });

  it("allows an empty project config and never follows a linked project config", async () => {
    writeFileSync(join(root, ".vally.yaml"), "");
    const outside = mkdtempSync(join(dirname(root), "lab27-linked-config-"));
    try {
      writeFileSync(join(outside, ".vally.yaml"), "plugins:\n  grader: [./evil.mjs]\n");
      symlinkSync(outside, join(root, "linked"), process.platform === "win32" ? "junction" : "dir");
      execFile.mockImplementationOnce((_node, _args, _options, callback: ChildCallback) => finish(callback, null, "valid\n"));
      const run = await runVallyCommand({ args: ["lint", "-e", spec], root, mode: "local" });
      expect(run).toMatchObject({ exitCode: 0, started: true });
      expect(execFile).toHaveBeenCalledTimes(1);
    } finally { rmSync(outside, { recursive: true, force: true }); }
  });

  it("refuses an eval provider default and a grade glob matching more than one spec", async () => {
    writeFileSync(join(root, ".vally.yaml"), "defaults:\n  eval_provider: learner\n");
    let run = await runVallyCommand({ args: ["lint", "-e", spec], root, mode: "hosted" });
    expect(run).toMatchObject({ exitCode: 403, started: false });
    expect(run.blocks.map((block) => block.text).join("\n")).toMatch(/defaults\.eval_provider/);
    rmSync(join(root, ".vally.yaml"));
    mkdirSync(join(root, "evals/a"), { recursive: true });
    mkdirSync(join(root, "evals/b"), { recursive: true });
    for (const file of ["evals/a/eval.yaml", "evals/b/eval.yaml"]) writeFileSync(join(root, file), "name: grade\nstimuli:\n  - name: case\n    prompt: hi\n");
    run = await runVallyCommand({ args: ["grade", "-e", "evals/*/eval.yaml"], root, mode: "local" });
    expect(run).toMatchObject({ exitCode: 403, started: false });
    expect(run.blocks.map((block) => block.text).join("\n")).toMatch(/more than one spec/);
    expect(execFile).not.toHaveBeenCalled();
  });

  it("forwards a missing selector unchanged and hands Vally only one copy for duplicates", async () => {
    execFile.mockImplementation((_node, _args, _options, callback: ChildCallback) => finish(callback, null, "valid\n"));
    await runVallyCommand({ args: ["eval", "-e", "missing/*.yaml", "--executor", "mock"], root, mode: "local" });
    expect(execFile.mock.calls[0]?.[1]).toContain("missing/*.yaml");
    execFile.mockClear();
    await runVallyCommand({ args: ["eval", "-e", spec, "-e", spec, "--executor", "mock"], root, mode: "local" });
    const command = execFile.mock.calls[0]?.[1] as string[];
    expect(command.filter((token) => token === "-e")).toHaveLength(1);
    expect(command[3]).toMatch(/\.vally-confined-/);
  });

  it("refuses a staged destination that Node would interpret as a flag", async () => {
    executable({ args: ["-e"] });
    const value = JSON.parse(readFileSync(join(root, spec), "utf8"));
    value.grading_environment.files[0].dest = "-e";
    writeFileSync(join(root, spec), JSON.stringify(value));
    const run = await runVallyCommand({ args: mockEval, root, mode: "local" });
    expect(execFile).not.toHaveBeenCalled();
    expect(run).toMatchObject({ exitCode: 403, started: false });
    expect(run.blocks.map((block) => block.text).join("\n")).toMatch(/staged.*file|Node flag/);
  });

  it("escapes literal parameter syntax in a copy and refuses an edited visible comparison grader", async () => {
    writeFileSync(join(root, spec), "name: literal\nstimuli:\n  - name: case\n    prompt: 'literal $${VALUE}'\n");
    execFile.mockImplementationOnce((_node, args: string[], _options, callback: ChildCallback) => {
      const copy = args[3]!;
      expect(readFileSync(copy, "utf8")).toContain("$${VALUE}");
      return finish(callback, null, "valid\n");
    });
    const literal = await runVallyCommand({ args: mockEval, root, mode: "local" });
    expect(literal.exitCode).toBe(0);
    execFile.mockClear();
    const comparison = "evals/comparisons/t4-models/eval.yaml";
    const grader = "evals/graders/outcome.cjs";
    mkdirSync(dirname(join(root, grader)), { recursive: true });
    writeFileSync(join(root, grader), `${readFileSync(join(SHIPPED_ROOT, grader), "utf8")}\n// learner edit\n`);
    writeFileSync(join(root, "saved.jsonl"), results);
    const run = await runVallyCommand({ args: ["grade", "-e", comparison], stdinFile: "saved.jsonl", root, mode: "local" });
    expect(run).toMatchObject({ exitCode: 403, started: false });
    expect(run.blocks.map((block) => block.text).join("\n")).toMatch(/outcome\.cjs/);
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

  it("describes mixed experiment estimates without a misleading raw-spec product", async () => {
    mkdirSync(join(root, "evals/experiments"), { recursive: true });
    mkdirSync(join(root, "evals"), { recursive: true });
    writeFileSync(join(root, "evals/experiments/mixed.yaml"), `name: mixed
evals:
  - ../few.yaml
  - ../many.yaml
overrides:
  runs: 2
  model: claude-haiku-5.5
vary: [/defaults/runs]
baseline: one
variants:
  one:
    overrides:
      runs: 2
      model: claude-haiku-5.5
  two:
    overrides:
      runs: 3
      model: claude-haiku-5.5
`);
    writeFileSync(join(root, "evals/many.yaml"), "name: many\ndefaults:\n  runs: 7\nstimuli:\n  - name: one\n    prompt: hi\n  - name: two\n    prompt: hi\n");
    writeFileSync(join(root, "evals/few.yaml"), "name: few\ndefaults:\n  runs: 3\nstimuli:\n  - name: one\n    prompt: hi\n");
    const preview = await runVallyCommand({ args: ["experiment", "run", "evals/experiments/mixed.yaml"], root, mode: "local" });
    expect(preview).toMatchObject({ exitCode: 403, optIn: true, estimate: { stimuli: 3, variants: 2, trials: 15 } });
    const text = preview.blocks.map((block) => block.text).join("\n");
    expect(text).toContain("3 stimuli across specs with their own runs and models");
    expect(text).not.toContain("estimate from raw specs");
    expect(execFile).not.toHaveBeenCalled();
  });

  it("asks again when the spec or project config behind a previewed command changes", async () => {
    execFile.mockImplementation((_node, args: string[], _options, callback: ChildCallback) => {
      if (String(args[0]).endsWith("eval-cost.cjs")) return finish(callback, null, "Budget status: PASS\n");
      writeTrial(args);
      return finish(callback, null, "An approved trial completed.\n");
    });
    const args = ["eval", "-e", spec, "--model", "claude-haiku-5.5"];
    const liveOptIn = { confirmLive: true, maxAic: costCeiling };
    expect((await runVallyCommand({ args, root, mode: "local" })).estimate).toMatchObject({ trials: 1 });
    const stimuli = Array.from({ length: 10 }, (_, index) => `  - name: s${index}\n    prompt: Read the example.\n`).join("");
    writeFileSync(join(root, spec), `name: example\ndefaults:\n  runs: 10\nstimuli:\n${stimuli}`);
    const grown = await runVallyCommand({ args, root, mode: "local", liveOptIn });
    expect(grown, "the same text no longer describes the same work").toMatchObject({ exitCode: 403, optIn: true, estimate: { trials: 100 } });
    expect(execFile).not.toHaveBeenCalled();
    writeFileSync(join(root, ".vally.yaml"), "params:\n  MODEL: claude-haiku-5.5\n");
    expect((await runVallyCommand({ args, root, mode: "local", liveOptIn })).exitCode, "a changed project config needs a fresh preview").toBe(403);
    expect(execFile).not.toHaveBeenCalled();
    expect((await runVallyCommand({ args, root, mode: "local", liveOptIn })).exitCode, "the work just previewed runs").toBe(0);
  });

  const skill = "agent_environment:\n  skills: [skills/probe]\n";
  const stage = (src: string): string => `{ files: [{ src: ${src}, dest: .github/${src} }] }`;
  it.each([
    ["a skill of the agent", "skills/probe/SKILL.md", ["eval", "-e", spec], skill],
    ["a file deep inside that skill", "skills/probe/references/more/notes.md", ["eval", "-e", spec], skill],
    ["a file staged for the agent", "reviewer.agent.md", ["eval", "-e", spec], `agent_environment: ${stage("reviewer.agent.md")}\n`],
    ["a file of an environment named in the config", "shared.agent.md", ["eval", "-e", spec], "agent_environment: shared\n"],
    ["a file staged for one case only", "case.agent.md", ["eval", "-e", spec], `    agent_environment: ${stage("case.agent.md")}\n`],
    // Studio wraps this one anew for every run, which must not look like a change.
    ["the learner's own grader", "custom.mjs", ["eval", "-e", spec], "    graders: [{ type: program, name: probe, config: { program: node, args: [.vally-grading/custom.mjs] } }]\ngrading_environment: { files: [{ src: custom.mjs, dest: .vally-grading/custom.mjs }] }\n"],
    ["a file that one variant of a plan loads", "variant.agent.md", ["experiment", "run", "plan.yaml"], ""],
  ])("asks again when %s has changed since the preview, and then runs", async (_name, file, command, environment) => {
    execFile.mockImplementation((_node, args: string[], _options, callback: ChildCallback) => {
      if (String(args[0]).endsWith("eval-cost.cjs")) return finish(callback, null, "Budget status: PASS\n");
      writeTrial(args);
      return finish(callback, null, "An approved trial completed.\n");
    });
    for (const path of ["skills/probe/SKILL.md", "skills/probe/references/more/notes.md", "reviewer.agent.md", "shared.agent.md", "case.agent.md", "variant.agent.md"]) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), "as previewed\n");
    }
    writeFileSync(join(root, "custom.mjs"), "export function gradeIssuedToolCalls() { return { passed: true }; }\n");
    writeFileSync(join(root, ".vally.yaml"), `environments:\n  shared: ${stage("shared.agent.md")}\n`);
    writeFileSync(join(root, "plan.yaml"), `name: plan\nevals: [${spec}]\nvary: [/environment/files]\nbaseline: without\nvariants:\n  without: { environment: { files: [] } }\n  with: { environment: ${stage("variant.agent.md")} }\n`);
    writeFileSync(join(root, spec), `name: example\nstimuli:\n  - name: one\n    prompt: Read the example.\n${environment}`);
    const confirm = { args: command, root, mode: "local" as const, liveOptIn: { confirmLive: true, maxAic: costCeiling } };

    expect(await runVallyCommand({ args: command, root, mode: "local" })).toMatchObject({ exitCode: 403, optIn: true });
    writeFileSync(join(root, file), `${readFileSync(join(root, file), "utf8")}// changed since\n`);
    expect(await runVallyCommand(confirm), "the learner never saw this version").toMatchObject({ exitCode: 403, optIn: true, started: false });
    expect(execFile).not.toHaveBeenCalled();
    expect(await runVallyCommand(confirm), "what was just previewed runs").toMatchObject({ billable: true, started: true });
  });

  it.each(["instructions from b\n", "instructions from a\n"])("tracks a skill symlink retarget even when target contents are %j", async (secondContent) => {
    execFile.mockImplementation((_node, args: string[], _options, callback: ChildCallback) => {
      if (String(args[0]).endsWith("eval-cost.cjs")) return finish(callback, null, "Budget status: PASS\n");
      writeTrial(args);
      return finish(callback, null, "An approved trial completed.\n");
    });
    const skillDir = join(root, "skills/probe");
    mkdirSync(skillDir, { recursive: true });
    writeFileSync(join(skillDir, "a.md"), "instructions from a\n");
    writeFileSync(join(skillDir, "b.md"), secondContent);
    symlinkSync("a.md", join(skillDir, "SKILL.md"), "file");
    writeFileSync(join(root, spec), `name: symlinked\nagent_environment:\n  skills: [skills/probe]\nstimuli:\n  - name: one\n    prompt: hi\n`);
    const args = ["eval", "-e", spec, "--model", "claude-haiku-5.5"];
    const confirm = { args, root, mode: "local" as const, liveOptIn: { confirmLive: true, maxAic: costCeiling } };
    expect(await runVallyCommand({ args, root, mode: "local" })).toMatchObject({ exitCode: 403, optIn: true });

    rmSync(join(skillDir, "SKILL.md"));
    symlinkSync("b.md", join(skillDir, "SKILL.md"), "file");
    expect(await runVallyCommand(confirm), "a retargeted skill needs a fresh preview").toMatchObject({ exitCode: 403, optIn: true, started: false });
    expect(execFile).not.toHaveBeenCalled();
    expect(await runVallyCommand(confirm), "the retargeted skill can run after preview").toMatchObject({ billable: true, started: true });
  });

  it("distinguishes a regular file from a symlink with the same encoded bytes", async () => {
    const skillDir = join(root, "skills/probe");
    mkdirSync(skillDir, { recursive: true });
    writeFileSync(join(skillDir, "SKILL.md"), "link\0b.md\0");
    writeFileSync(join(skillDir, "b.md"), "");
    writeFileSync(join(root, spec), "name: skill\nagent_environment:\n  skills: [skills/probe]\nstimuli:\n  - name: one\n    prompt: hi\n");
    const args = ["eval", "-e", spec];
    expect(await runVallyCommand({ args, root, mode: "local" })).toMatchObject({ exitCode: 403, optIn: true });
    rmSync(join(skillDir, "SKILL.md"));
    symlinkSync("b.md", join(skillDir, "SKILL.md"), "file");
    expect(await runVallyCommand({ args, root, mode: "local", liveOptIn: { confirmLive: true, maxAic: costCeiling } }))
      .toMatchObject({ exitCode: 403, optIn: true, started: false });
    expect(execFile).not.toHaveBeenCalled();
  });

  it("refuses a staged file larger than the fingerprint byte limit", async () => {
    const large = join(root, "large.bin");
    writeFileSync(large, "");
    truncateSync(large, 65 * 1024 * 1024);
    writeFileSync(join(root, spec), "name: large\nagent_environment:\n  files: [{ src: large.bin, dest: large.bin }]\nstimuli:\n  - name: one\n    prompt: hi\n");
    const run = await runVallyCommand({ args: ["eval", "-e", spec], root, mode: "local" });
    expect(run).toMatchObject({ exitCode: 403, started: false });
    expect(run.blocks.map((block) => block.text).join("\n")).toContain("MiB of staged files");
    expect(execFile).not.toHaveBeenCalled();
  });

  it("refuses a staged symlink graph that exceeds the fingerprint traversal limit", async () => {
    const folders = Array.from({ length: 15 }, (_, index) => join(root, `layer-${index}`));
    for (const folder of folders) mkdirSync(folder);
    for (let index = 0; index < folders.length - 1; index++) {
      for (const name of ["a", "b"]) symlinkSync(folders[index + 1]!, join(folders[index]!, name), process.platform === "win32" ? "junction" : "dir");
    }
    writeFileSync(join(root, spec), "name: graph\nagent_environment:\n  files: [{ src: layer-0, dest: workspace }]\nstimuli:\n  - name: one\n    prompt: hi\n");
    const run = await runVallyCommand({ args: ["eval", "-e", spec], root, mode: "local" });
    expect(run).toMatchObject({ exitCode: 403, started: false });
    expect(run.blocks.map((block) => block.text).join("\n")).toContain("staged file entries");
    expect(execFile).not.toHaveBeenCalled();
  });

  it.each([".", "alias"])("does not fingerprint generated cleanup through staged source %s", async (source) => {
    execFile.mockImplementation((_node, args: string[], _options, callback: ChildCallback) => {
      if (String(args[0]).endsWith("eval-cost.cjs")) return finish(callback, null, "Budget status: PASS\n");
      writeTrial(args);
      return finish(callback, null, "An approved trial completed.\n");
    });
    if (source === "alias") symlinkSync(".", join(root, "alias"), process.platform === "win32" ? "junction" : "dir");
    writeFileSync(join(root, spec), `name: staged folder\nagent_environment:\n  files: [{ src: ${source}, dest: workspace }]\nstimuli:\n  - name: one\n    prompt: hi\n`);
    const args = ["eval", "-e", spec, "--model", "claude-haiku-5.5"];
    const confirm = { args, root, mode: "local" as const, liveOptIn: { confirmLive: true, maxAic: costCeiling } };
    expect(await runVallyCommand({ args, root, mode: "local" })).toMatchObject({ exitCode: 403, optIn: true });
    expect(await runVallyCommand(confirm), "generated cleanup must not need another preview").toMatchObject({ billable: true, started: true });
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
      ["compare", "--baseline", "a.jsonl", "--treatment", "b.jsonl", "--judge-model", "claude-haiku-5.5"],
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
