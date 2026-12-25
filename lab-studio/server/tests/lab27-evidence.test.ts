import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { costBudget, guardDecision, guardEvidence } from "../../client/src/labs/sims/lab27/guard-cost.js";
import { ADOPTION_RULE, RECORDING, modelCounts, modelVerdict } from "../../client/src/labs/sims/lab27/recording.js";

const here = dirname(fileURLToPath(import.meta.url));
const fixture = resolve(here, "../../../labs/fixtures/lab27");
const require = createRequire(import.meta.url);
const hook = require(resolve(fixture, "evals/guards/hooks/pre-tool-guard.cjs")) as { evaluateToolCall: (payload: unknown) => { permissionDecision: string } | null };
const grader = require(resolve(fixture, "evals/graders/guarded-commands.cjs")) as { gradeGuardedCommands: (trajectory: unknown, config: unknown, options: unknown) => { passed: boolean; evidence: string } };
const cost = require(resolve(fixture, "evals/graders/eval-cost.cjs")) as { analyzeDirectory: (dir: string) => { variants: Record<string, unknown>[]; comparisons: Record<string, unknown>[]; adoptionRule: string }; analyzeResultsJsonl: (text: string, options?: unknown) => { totalAic: number; status: string } };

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

  it("derives the model decision and p0 counts from the frozen rates", () => {
    expect(modelCounts(RECORDING[0]!.variants[0]!)).toEqual({ passing: 12, trials: 15, allPassP0: 2, p0: 3 });
    expect(modelCounts(RECORDING[0]!.variants[1]!)).toEqual({ passing: 14, trials: 15, allPassP0: 2, p0: 3 });
    expect(modelVerdict()).toBe("Stay on claude-haiku-4.5. Sonnet passes 14/15 trials against haiku's 12/15, but its all-pass on p0 cases is 2 of 3 against 2 of 3, no higher, and it costs about 2.5 times as much per trial.");
  });

  it("names the deciding skill cost metric instead of substituting AIC per passing trial", () => {
    expect(RECORDING[2]!.adoption).toContain("costs more per trial: the rule does not adopt it");
  });
});
