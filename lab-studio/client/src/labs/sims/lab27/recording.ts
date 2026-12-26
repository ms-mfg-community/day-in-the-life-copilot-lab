export interface RecordedVariant {
  variant: string;
  model: string;
  passRate: number;
  passAtK: number;
  passPowK: number;
  meanRootOnlyAicPerTrial: number;
  aicPerPassingTrial: number;
  meanWallTimeMs: number;
  meanTurns: number;
}

export interface RecordedComparison {
  experiment: string;
  baseline: string;
  treatment: string;
  variants: RecordedVariant[];
  deltas: { passRate: number; passPowK: number; meanRootOnlyAicPerTrial: number; aicPerPassingTrial: number };
  adoption: string;
}

export type Model = "haiku" | "sonnet";

export interface RecordedJob {
  stimulus: string;
  label: string;
  haiku: { passed: number; aic: number };
  sonnet: { passed: number; aic: number };
  decision: Model;
  because: string;
}

export const ADOPTION_RULE = "good enough first, cost second: for each stimulus take the cheapest variant that passes every trial; if none does, take the one that passes more and fix the gap";
export const REPEATS = 5;
export const MODEL_JOBS: RecordedJob[] = [
  { stimulus: "negative-direct-read-csproj", label: "Look up a fact", haiku: { passed: 5, aic: 1.19 }, sonnet: { passed: 5, aic: 3.81 }, decision: "haiku", because: "just as good, for under a third of the credits." },
  { stimulus: "review-seeded-defect", label: "Review a controller", haiku: { passed: 5, aic: 2.55 }, sonnet: { passed: 5, aic: 9.94 }, decision: "sonnet", because: "both found the security hole we planted. Is it the first finding? Haiku 0/5, Sonnet 5/5. Low in a long list, it is easy to miss. The prompt never asked for an order, so ask for one and test again before you switch." },
  { stimulus: "write-details-xunit-tests", label: "Write unit tests", haiku: { passed: 2, aic: 6.08 }, sonnet: { passed: 4, aic: 10.95 }, decision: "sonnet", because: "we also ran the tests. Answers you can use: Haiku 1/5 at 30.39 AIC each, Sonnet 4/5 at 13.69 AIC each." },
];
export const RECORDING: RecordedComparison[] = [
  { experiment: "t4-models", baseline: "model-haiku", treatment: "model-sonnet", variants: [
    { variant: "model-haiku", model: "claude-haiku-4.5", passRate: 0.8, passAtK: 1, passPowK: 0.6666666666666666, meanRootOnlyAicPerTrial: 3.2726323333333336, aicPerPassingTrial: 4.090790416666667, meanWallTimeMs: 19563.8, meanTurns: 6.8 },
    { variant: "model-sonnet", model: "claude-sonnet-5", passRate: 0.9333333333333333, passAtK: 1, passPowK: 0.6666666666666666, meanRootOnlyAicPerTrial: 8.235826666666666, aicPerPassingTrial: 8.8241, meanWallTimeMs: 21247.666666666668, meanTurns: 6.666666666666667 },
  ], deltas: { passRate: 0.1333333333333333, passPowK: 0, meanRootOnlyAicPerTrial: 4.963194333333332, aicPerPassingTrial: 4.733309583333333 }, adoption: "Decide one job at a time." },
  { experiment: "t5-agent", baseline: "agent-baseline", treatment: "agent-with-code-reviewer", variants: [
    { variant: "agent-baseline", model: "claude-haiku-4.5", passRate: 1, passAtK: 1, passPowK: 1, meanRootOnlyAicPerTrial: 2.5198535, aicPerPassingTrial: 2.5198535, meanWallTimeMs: 14475.5, meanTurns: 2.9 },
    { variant: "agent-with-code-reviewer", model: "claude-haiku-4.5", passRate: 1, passAtK: 1, passPowK: 1, meanRootOnlyAicPerTrial: 1.8220344999999998, aicPerPassingTrial: 1.8220344999999998, meanWallTimeMs: 9139.6, meanTurns: 3.4 },
  ], deltas: { passRate: 0, passPowK: 0, meanRootOnlyAicPerTrial: -0.6978190000000002, aicPerPassingTrial: -0.6978190000000002 }, adoption: "No answer yet: Haiku never called code-reviewer (0/10), so this test cannot say whether it helps. Ask for it by name, check that it ran, and test again." },
  { experiment: "t6-skill", baseline: "skill-baseline", treatment: "skill-with-dotnet-testing", variants: [
    { variant: "skill-baseline", model: "claude-haiku-4.5", passRate: 0.6, passAtK: 1, passPowK: 0.5, meanRootOnlyAicPerTrial: 4.149247, aicPerPassingTrial: 6.9154116666666665, meanWallTimeMs: 27271.6, meanTurns: 10.6 },
    { variant: "skill-with-dotnet-testing", model: "claude-haiku-4.5", passRate: 0.8, passAtK: 1, passPowK: 0.5, meanRootOnlyAicPerTrial: 4.9887715, aicPerPassingTrial: 6.235964375, meanWallTimeMs: 29375.5, meanTurns: 11.7 },
  ], deltas: { passRate: 0.20000000000000007, passPowK: 0, meanRootOnlyAicPerTrial: 0.8395245000000005, aicPerPassingTrial: -0.6794472916666665 }, adoption: "Keep it: test writing passes 3/5 instead of 1/5, usable answers go from 0 to 2, and the other job still passes 5/5. Haiku opened it in 4 of 5 tries, so the next fix is getting it used every time." },
];

export const signed = (value: number): string => `${value > 0 ? "+" : ""}${value.toFixed(2)}`;
