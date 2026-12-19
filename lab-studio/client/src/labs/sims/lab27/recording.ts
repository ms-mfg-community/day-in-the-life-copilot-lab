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

export const ADOPTION_RULE = "switch only to a model that costs less and is at least as good, with pass^K on p0 stimuli not lower";
export const MODEL_CASES = 3;
export const REPEATS = 5;
export const RECORDING: RecordedComparison[] = [
  { experiment: "t4-models", baseline: "model-haiku", treatment: "model-sonnet", variants: [
    { variant: "model-haiku", model: "claude-haiku-4.5", passRate: 0.8, passAtK: 1, passPowK: 0.6666666666666666, meanRootOnlyAicPerTrial: 3.2726323333333336, aicPerPassingTrial: 4.090790416666667, meanWallTimeMs: 19563.8, meanTurns: 6.8 },
    { variant: "model-sonnet", model: "claude-sonnet-5", passRate: 0.8666666666666667, passAtK: 1, passPowK: 0.3333333333333333, meanRootOnlyAicPerTrial: 8.235826666666666, aicPerPassingTrial: 9.502876923076924, meanWallTimeMs: 21247.666666666668, meanTurns: 6.666666666666667 },
  ], deltas: { passRate: 0.06666666666666665, passPowK: -0.3333333333333333, meanRootOnlyAicPerTrial: 4.963194333333332, aicPerPassingTrial: 5.412086506410257 }, adoption: "Stay on claude-haiku-4.5: the treatment costs more and p0 pass^K is lower." },
  { experiment: "t5-agent", baseline: "agent-baseline", treatment: "agent-with-code-reviewer", variants: [
    { variant: "agent-baseline", model: "claude-haiku-4.5", passRate: 1, passAtK: 1, passPowK: 1, meanRootOnlyAicPerTrial: 2.5198535, aicPerPassingTrial: 2.5198535, meanWallTimeMs: 14475.5, meanTurns: 2.9 },
    { variant: "agent-with-code-reviewer", model: "claude-haiku-4.5", passRate: 1, passAtK: 1, passPowK: 1, meanRootOnlyAicPerTrial: 1.8220344999999998, aicPerPassingTrial: 1.8220344999999998, meanWallTimeMs: 9139.6, meanTurns: 3.4 },
  ], deltas: { passRate: 0, passPowK: 0, meanRootOnlyAicPerTrial: -0.6978190000000002, aicPerPassingTrial: -0.6978190000000002 }, adoption: "No evidence of value-add: code-reviewer was never dispatched (0/10)." },
  { experiment: "t6-skill", baseline: "skill-baseline", treatment: "skill-with-dotnet-testing", variants: [
    { variant: "skill-baseline", model: "claude-haiku-4.5", passRate: 0.6, passAtK: 1, passPowK: 0.5, meanRootOnlyAicPerTrial: 4.149247, aicPerPassingTrial: 6.9154116666666665, meanWallTimeMs: 27271.6, meanTurns: 10.6 },
    { variant: "skill-with-dotnet-testing", model: "claude-haiku-4.5", passRate: 0.8, passAtK: 1, passPowK: 0.5, meanRootOnlyAicPerTrial: 4.9887715, aicPerPassingTrial: 6.235964375, meanWallTimeMs: 29375.5, meanTurns: 11.7 },
  ], deltas: { passRate: 0.20000000000000007, passPowK: 0, meanRootOnlyAicPerTrial: 0.8395245000000005, aicPerPassingTrial: -0.6794472916666665 }, adoption: "Better, and costs more per trial: the rule does not adopt it. The skill activated 3/5; activity is not the outcome." },
];

export const signed = (value: number): string => `${value > 0 ? "+" : ""}${value.toFixed(2)}`;

export function modelCounts(variant: RecordedVariant): { passing: number; trials: number; allPassP0: number; p0: number } {
  return { passing: Math.round(variant.passRate * MODEL_CASES * REPEATS), trials: MODEL_CASES * REPEATS, allPassP0: Math.round(variant.passPowK * MODEL_CASES), p0: MODEL_CASES };
}

export function modelVerdict(): string {
  const [baseline, treatment] = RECORDING[0]!.variants;
  const haiku = modelCounts(baseline!);
  const sonnet = modelCounts(treatment!);
  const costRatio = (treatment!.meanRootOnlyAicPerTrial / baseline!.meanRootOnlyAicPerTrial).toFixed(1);
  return `Stay on ${baseline!.model}. Sonnet passes ${sonnet.passing}/${sonnet.trials} trials against haiku's ${haiku.passing}/${haiku.trials}, but its all-pass on p0 cases falls to ${sonnet.allPassP0} of ${sonnet.p0} against ${haiku.allPassP0} of ${haiku.p0}, and it costs about ${costRatio} times as much per trial.`;
}
