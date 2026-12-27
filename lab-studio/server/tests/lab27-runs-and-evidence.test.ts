import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import Fastify from "fastify";
import { beforeEach, expect, it, vi } from "vitest";
import { registerRoutes } from "../src/routes.js";
import { bridge } from "../src/copilot-bridge.js";
import { resetSandbox, SANDBOX_DIR, writeWorkspaceFile } from "../src/sandbox.js";
import { commandHistory, takeStdin } from "../src/sim-terminal.js";
import { classifyVally, isVallyBusy, runVallyCommand } from "../src/vally-runner.js";

const require = createRequire(import.meta.url);
const core = createRequire(require.resolve("@microsoft/vally-cli/package.json"));
const resultsPath = "vally-results/results.jsonl";
const costOutput = join(SANDBOX_DIR, "vally-results", "last-eval-cost.txt");
const costCommand = (ceiling: number) => `node evals/graders/eval-cost.cjs evals/fixtures/recorded-results.jsonl --max-aic ${ceiling}`;
const fixture = (path: string, value: object) => writeWorkspaceFile(path, JSON.stringify(value));
const costRoutes = () => {
  const app = Fastify();
  registerRoutes(app, "local");
  return {
    run: (ceiling: number) => app.inject({ method: "POST", url: "/api/terminal", payload: { line: costCommand(ceiling), mode: "shell" } }),
    verify: () => app.inject({ method: "POST", url: "/api/verify", payload: { id: "lab27/cost" } }),
    close: () => app.close(),
  };
};

beforeEach(() => {
  resetSandbox();
  commandHistory.length = 0;
});

it("does not reset the workspace under a Vally command that is still running", async () => {
  const app = Fastify();
  registerRoutes(app, "local");
  const reset = () => app.inject({ method: "POST", url: "/api/sandbox/reset" });
  const running = app.inject({ method: "POST", url: "/api/terminal", payload: { line: "vally --version", mode: "shell" } }).then((response) => response.json<{ exitCode: number }>());
  await vi.waitFor(() => expect(isVallyBusy()).toBe(true), { timeout: 10_000, interval: 5 });
  expect((await reset()).statusCode).toBe(409);
  expect((await running).exitCode).toBe(0);
  expect((await reset()).statusCode).toBe(200);
  await app.close();
}, 30_000);

it("does not reset if a Vally command starts while the session is ending", async () => {
  const app = Fastify();
  registerRoutes(app, "local");
  let finishSession!: () => void;
  const ending = new Promise<void>((resolve) => { finishSession = resolve; });
  const endSession = vi.spyOn(bridge, "endSession").mockReturnValue(ending);
  let running: Promise<unknown> | undefined;
  writeWorkspaceFile("keep.txt", "keep");
  try {
    const reset = app.inject({ method: "POST", url: "/api/sandbox/reset" });
    await vi.waitFor(() => expect(endSession).toHaveBeenCalledOnce());
    running = app.inject({ method: "POST", url: "/api/terminal", payload: { line: "vally --version", mode: "shell" } }).then((response) => response);
    await vi.waitFor(() => expect(isVallyBusy()).toBe(true), { timeout: 10_000, interval: 5 });
    finishSession();
    expect((await reset).statusCode).toBe(409);
    expect(readFileSync(join(SANDBOX_DIR, "keep.txt"), "utf8")).toBe("keep");
  } finally {
    finishSession();
    await running;
    endSession.mockRestore();
    await app.close();
  }
}, 30_000);

it("reads a redirect as a shell does: with or without a space, and wherever it is on the line", async () => {
  expect(takeStdin(["node", "tool.cjs", "<", "in.json", "--max-aic", "5"])).toEqual({ args: ["node", "tool.cjs", "--max-aic", "5"], stdinFile: "in.json" });
  const app = Fastify();
  registerRoutes(app, "local");
  const guard = await app.inject({ method: "POST", url: "/api/terminal", payload: { line: "node evals/guards/hooks/pre-tool-guard.cjs <evals/fixtures/hook-payload-git-push.json", mode: "shell" } });
  expect(guard.json<{ blocks: { text: string }[] }>().blocks.map((block) => block.text).join("\n")).toContain('"permissionDecision":"deny"');
  await app.close();
}, 30_000);

it("matches persisted mock trials for a matrix suite with CLI params, runs and repeated models", async () => {
  const first = "evals/qa-first.yaml";
  const second = "evals/qa-second.yaml";
  const suiteParams = { SUBJECT: "project subject", CASE: ["required", "optional"] };
  const cliParams = { SUBJECT: "CLI subject" };
  fixture(".vally.yaml", {
    params: suiteParams,
    suites: { release: { evals: [first, second], filter: { priority: "required" } } },
  });
  fixture(first, {
    name: "qa-first",
    defaults: { runs: 3 },
    stimuli: [{ name: "matrix", prompt: "${SUBJECT}", tags: { priority: "${CASE}" } }],
  });
  fixture("evals/qa-first.params.yaml", { params: { SUBJECT: "spec subject" } });
  fixture(second, {
    name: "qa-second",
    defaults: { runs: 4 },
    stimuli: [
      { name: "included", prompt: "Read the example.", tags: { priority: "required" } },
      { name: "excluded", prompt: "Read the example.", tags: { priority: "optional" } },
    ],
  });
  const { loadEvalWithParams } = core("@microsoft/vally/params") as typeof import("@microsoft/vally/params");
  const specs = await Promise.all([first, second].map((path) =>
    loadEvalWithParams(join(SANDBOX_DIR, path), { suiteParams, cliParams })));
  const selected = specs.flatMap(({ spec }) => spec.stimuli.filter((stimulus) => stimulus.tags?.priority === "required"));
  expect(specs[0]?.spec.stimuli).toHaveLength(2);
  expect(selected[0]?.prompt).toBe(cliParams.SUBJECT);

  const models = ["claude-haiku-4.5", "claude-sonnet-5"];
  const runs = 2;
  const args = ["eval", "--suite", "release", "--executor", "mock", "--workers", "1", "--param", `SUBJECT=${cliParams.SUBJECT}`,
    "--runs", String(runs), "--model", [...models, models[0]].join(",")];
  const classification = await classifyVally(args, "local", SANDBOX_DIR);
  expect(classification).toMatchObject({ billable: false, estimate: { trials: selected.length * runs * models.length, judgePasses: 0 } });
  const result = await runVallyCommand({ args, root: SANDBOX_DIR, mode: "local" });
  expect(result.exitCode, result.blocks.map((block) => block.text).join("\n")).toBe(0);
  const trials = readFileSync(join(SANDBOX_DIR, resultsPath), "utf8").trim().split("\n")
    .map((line) => JSON.parse(line) as { type: string; stimulus: string })
    .filter((row) => row.type === "trial-result");
  expect(trials.map((trial) => trial.stimulus).sort()).toEqual(
    selected.flatMap(({ name }) => Array<string>(runs * models.length).fill(name)).sort(),
  );
}, 120_000);

it("uses each resolved experiment eval's runs after filtering to one variant", async () => {
  const file = "evals/qa-plan.yaml";
  const selectedFiles = ["qa-a.yaml", "qa-b.yaml"];
  for (const [name, runs] of [["qa-a", 1], ["qa-b", 4], ["qa-excluded", 9]] as const) {
    fixture(`evals/${name}.yaml`, { name, defaults: { runs }, stimuli: [{ name, prompt: "Read the example." }] });
  }
  fixture(file, {
    name: "qa-plan",
    evals: [...selectedFiles, "qa-excluded.yaml"],
    vary: ["/defaults/model"],
    baseline: "base",
    variants: {
      base: { overrides: { model: "claude-haiku-4.5" } },
      alternate: { overrides: { model: "claude-sonnet-5" } },
    },
  });
  const { resolveExperiment } = core("@microsoft/vally") as typeof import("@microsoft/vally");
  const resolved = await resolveExperiment(join(SANDBOX_DIR, file), { evalFilters: selectedFiles });
  const plans = resolved.plans.filter((entry) => entry.variant === "alternate");
  expect(plans.map((entry) => entry.effectiveSpec.defaults.runs)).toEqual([1, 4]);
  const args = ["experiment", "run", file, "--variant", "alternate", ...selectedFiles.flatMap((path) => ["--eval-filter", path])];
  const count = (override?: number) => plans.reduce((n, entry) =>
    n + entry.effectiveSpec.stimuli.length * (override ?? entry.effectiveSpec.defaults.runs ?? 1), 0);
  expect((await classifyVally(args, "local", SANDBOX_DIR)).estimate).toMatchObject({ variants: 1, trials: count() });
  expect((await classifyVally([...args, "--runs", "3"], "local", SANDBOX_DIR)).estimate).toMatchObject({ variants: 1, trials: count(3) });
});

it("does not let a refused Node tool replace real budget history or evidence", async () => {
  const routes = costRoutes();
  try {
    expect((await routes.run(5)).json()).toMatchObject({ exitCode: 0 });
    expect((await routes.run(2)).json()).toMatchObject({ exitCode: 1 });
    const evidence = readFileSync(costOutput, "utf8");
    expect(evidence).toContain("Budget status: FAIL");
    expect((await routes.verify()).json()).toMatchObject({ pass: true });

    expect((await routes.run(0)).json()).toMatchObject({ exitCode: 403 });
    expect(commandHistory.filter((entry) => entry.real).map(({ line, exitCode }) => ({ line, exitCode }))).toEqual([
      { line: costCommand(5), exitCode: 0 },
      { line: costCommand(2), exitCode: 1 },
    ]);
    expect(readFileSync(costOutput, "utf8")).toBe(evidence);
    expect((await routes.verify()).json()).toMatchObject({ pass: true });
  } finally {
    await routes.close();
  }
});

it("returns HTTP 200 with a failed Verify result when a budget logfile becomes a directory", async () => {
  const routes = costRoutes();
  try {
    expect((await routes.run(5)).json()).toMatchObject({ exitCode: 0 });
    expect((await routes.run(2)).json()).toMatchObject({ exitCode: 1 });
    const evidence = readFileSync(costOutput, "utf8");
    rmSync(costOutput);
    mkdirSync(costOutput);

    const response = await routes.verify();
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ pass: false, message: "Lab 27 verification failed. Check the workspace files and try again." });

    rmSync(costOutput, { recursive: true });
    writeFileSync(costOutput, evidence);
    expect((await routes.verify()).json()).toMatchObject({ pass: true });
  } finally {
    await routes.close();
  }
});
