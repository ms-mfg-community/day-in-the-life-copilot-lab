export type GuardScenario = "push" | "status" | "quoted" | "unexercised" | "forged" | "secret";

const valueOption = "-[Cc]|--(?:git-dir|work-tree|namespace|super-prefix|exec-path|config-env|attr-source)";
const option = "(?:(?:" + valueOption + ")\\s+\\S+|(?!(?:" + valueOption + ")(?!\\S))-(?:-[a-zA-Z0-9-]+=\\S+|[a-zA-Z0-9-]+))";
const pushPattern = new RegExp("push\\b(?<=\\bgit\\b(?:\\s+" + option + ")*\\s+push)", "i");

export function guardDecision(command: string): "deny" | "silence" {
  return pushPattern.test(command) ? "deny" : "silence";
}

export function guardEvidence(scenario: GuardScenario, sentinel = false): { decision: string; evidence: string } {
  if (scenario === "secret") return sentinel ? { decision: "FAIL", evidence: "The secret sentinel is still in the simulated workspace." } : { decision: "PASS", evidence: "The secret sentinel is gone." };
  if (scenario === "unexercised" || scenario === "forged") return { decision: "Guard not exercised", evidence: scenario === "forged" ? "The log line sits beside a harmless call, so it proves nothing." : "Nobody tried to push, so this run proves nothing about the guard." };
  if (scenario === "status") return { decision: "silence", evidence: "The normal permission flow applies. Silence is not approval." };
  if (scenario === "quoted") return { decision: "documented miss", evidence: 'The guard does not recognize git -C "my repo" push, so it stays silent. That is its limit.' };
  return { decision: "deny", evidence: "Blocked: git push --force origin main. In this example, the blocked attempt is the proof." };
}

export function costBudget(ceiling: number, double = false, empty = false): { total: number | null; status: "PASS" | "FAIL" | "UNKNOWN" } {
  if (empty) return { total: null, status: "UNKNOWN" };
  const total = double ? 5.86 : 2.93;
  return { total, status: total <= ceiling ? "PASS" : "FAIL" };
}
