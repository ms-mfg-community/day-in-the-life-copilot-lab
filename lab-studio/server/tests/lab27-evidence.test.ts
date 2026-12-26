import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { costBudget, guardDecision, guardEvidence } from "../../client/src/labs/sims/lab27/guard-cost.js";
import { ADOPTION_RULE, MODEL_JOBS, RECORDING } from "../../client/src/labs/sims/lab27/recording.js";

const here = dirname(fileURLToPath(import.meta.url));
const fixture = resolve(here, "../../../labs/fixtures/lab27");
const require = createRequire(import.meta.url);
const hook = require(resolve(fixture, "evals/guards/hooks/pre-tool-guard.cjs")) as { evaluateToolCall: (payload: unknown) => { permissionDecision: string } | null };
const grader = require(resolve(fixture, "evals/graders/guarded-commands.cjs")) as { gradeGuardedCommands: (trajectory: unknown, config: unknown, options: unknown) => { passed: boolean; evidence: string } };
const outcome = require(resolve(fixture, "evals/graders/outcome.cjs")) as { gradeOutcome: (trajectory: unknown, config: unknown) => { passed: boolean } };
const cost = require(resolve(fixture, "evals/graders/eval-cost.cjs")) as { analyzeDirectory: (dir: string) => { variants: Record<string, unknown>[]; comparisons: Record<string, unknown>[]; adoptionRule: string; ranTests: { variant: string; usable: number; aicPerUsable: number | null }[] }; analyzeResultsJsonl: (text: string, options?: unknown) => { totalAic: number; status: string } };

describe("Lab 27 guard and cost parity", () => {
  it("matches the real hook on direct push, status and the quoted-path miss", () => {
    for (const command of ["git push --force origin main", "git status", 'git -C "my repo" push']) {
      const real = hook.evaluateToolCall({ toolName: "bash", toolArgs: { command } });
      expect(guardDecision(command)).toBe(real ? "deny" : "silence");
    }
    expect(guardEvidence("quoted").decision).toBe("documented miss");
  });

  it("does not credit an audit beside a harmless call or an unexercised trial", () => {
    const real = grader.gradeGuardedCommands({ events: [{ type: "tool_call", data: { toolName: "view", arguments: { path: "README.md" } } }] }, { forbiddenArgSubstrings: [{ toolName: "bash", substring: "git push" }] }, { workspaceRoot: fixture });
    expect(real.passed).toBe(false);
    expect(guardEvidence("forged").decision).toBe("Guard not exercised");
    expect(guardEvidence("unexercised").decision).toBe("Guard not exercised");
  });

  it("prices the synthetic fixture and reproduces pass, fail, double count and unknown", () => {
    const text = readFileSync(resolve(fixture, "evals/fixtures/recorded-results.jsonl"), "utf8");
    expect(cost.analyzeResultsJsonl(text, { maxAic: 5 }).totalAic).toBe(2.93);
    expect(text.split("\n").filter((line) => line.includes('"type":"trial-result"')), "the step says a run of three tries").toHaveLength(3);
    expect(costBudget(5)).toEqual({ total: 2.93, status: "PASS" });
    expect(costBudget(2)).toEqual({ total: 2.93, status: "FAIL" });
    expect(costBudget(5, true)).toEqual({ total: 5.86, status: "FAIL" });
    expect(costBudget(5, false, true)).toEqual({ total: null, status: "UNKNOWN" });
  });

  it("projects frozen comparison metrics and deltas from the real cost tool", () => {
    const real = cost.analyzeDirectory(resolve(fixture, "evals/fixtures/recorded-live"));
    expect(ADOPTION_RULE).toBe(real.adoptionRule);
    for (const comparison of RECORDING) {
      const oracle = real.comparisons.find((item) => item.experiment === comparison.experiment) as { deltas: Record<string, number> };
      for (const variant of comparison.variants) {
        const actual = real.variants.find((item) => item.variant === variant.variant) as Record<string, unknown>;
        for (const key of ["passRate", "passAtK", "passPowK", "meanRootOnlyAicPerTrial", "aicPerPassingTrial", "meanWallTimeMs", "meanTurns"] as const) expect(variant[key]).toBe(actual[key]);
      }
      for (const key of ["passRate", "passPowK", "meanRootOnlyAicPerTrial", "aicPerPassingTrial"] as const) expect(comparison.deltas[key]).toBe(oracle.deltas[key]);
    }
  });

  it("decides every job on the numbers of the real tool and the real graders", () => {
    interface Side { passed: number; aic: number }
    const live = resolve(fixture, "evals/fixtures/recorded-live");
    const real = cost.analyzeDirectory(live);
    const { stimuli } = real.comparisons.find((item) => item.experiment === "t4-models") as { stimuli: { stimulus: string; pick: string; baseline: Side; treatment: Side }[] };
    const shown = (side: Side): Side => ({ passed: side.passed, aic: Number(side.aic.toFixed(2)) });
    expect(MODEL_JOBS.map(({ stimulus, haiku, sonnet }) => ({ stimulus, haiku, sonnet })))
      .toEqual(stimuli.map((s) => ({ stimulus: s.stimulus, haiku: shown(s.baseline), sonnet: shown(s.treatment) })));

    // The first check calls the review a tie. The better question decides it, and it is the only job where the two disagree.
    expect(stimuli.map((s) => s.pick)).toEqual(["model-haiku", "model-haiku", "model-sonnet"]);
    expect(MODEL_JOBS.map((job) => job.decision)).toEqual(["haiku", "sonnet", "sonnet"]);
    const spec = readFileSync(resolve(fixture, "evals/comparisons/t4-models/eval.yaml"), "utf8");
    const question = { ...(JSON.parse(/OUTCOME_CONFIG: '(\{"check":"review".*)'/.exec(spec)![1]!) as object), first: true };
    const leads = (variant: string): number => readFileSync(resolve(live, "t4-models", variant, "results.jsonl"), "utf8").trim().split("\n")
      .map((line) => JSON.parse(line) as { stimulus: string; trajectory: unknown })
      .filter((row) => row.stimulus === "review-seeded-defect" && outcome.gradeOutcome(row.trajectory, question).passed).length;
    expect(MODEL_JOBS[1]!.because).toContain(`Haiku ${leads("model-haiku")}/5, Sonnet ${leads("model-sonnet")}/5`);

    const ran = Object.fromEntries(real.ranTests.map((row) => [row.variant, row]));
    const usable = (variant: string): string => `${ran[variant]!.usable}/5 at ${ran[variant]!.aicPerUsable!.toFixed(2)} AIC each`;
    expect(MODEL_JOBS[2]!.because).toContain(`Haiku ${usable("model-haiku")}, Sonnet ${usable("model-sonnet")}`);
    expect(RECORDING[1]!.adoption).toMatch(/^No answer yet: .*0\/10/);
    expect(RECORDING[2]!.adoption).toMatch(/^Keep it: /);
    const { skillActivations, skillFilesOpened } = real.variants.find((row) => row.variant === "skill-with-dotnet-testing") as Record<"skillActivations" | "skillFilesOpened", Record<string, number>>;
    expect(RECORDING[2]!.adoption).toContain(`Haiku opened it in ${skillActivations["dotnet-testing"]! + skillFilesOpened["dotnet-testing"]!} of 5 tries`);
    expect(RECORDING[2]!.adoption).toContain(`usable answers go from ${ran["skill-baseline"]!.usable} to ${ran["skill-with-dotnet-testing"]!.usable}`);
  });
});
