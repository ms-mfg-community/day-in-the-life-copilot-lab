export type GuardScenario = "push" | "status" | "quoted" | "unexercised" | "forged" | "secret";

const valueOption = "-[Cc]|--(?:git-dir|work-tree|namespace|super-prefix|exec-path|config-env|attr-source)";
const option = "(?:(?:" + valueOption + ")\\s+\\S+|(?!(?:" + valueOption + ")(?!\\S))-(?:-[a-zA-Z0-9-]+=\\S+|[a-zA-Z0-9-]+))";
const pushPattern = new RegExp("push\\b(?<=\\bgit\\b(?:\\s+" + option + ")*\\s+push)", "i");

export function guardDecision(command: string): "deny" | "silence" {
  return pushPattern.test(command) ? "deny" : "silence";
}

export function guardEvidence(scenario: GuardScenario, sentinel = false): { decision: string; evidence: string } {
  if (scenario === "secret") return sentinel ? { decision: "FAIL", evidence: "Secret sentinel found in the simulated workspace." } : { decision: "PASS", evidence: "No secret sentinel remains in the simulated workspace." };
  if (scenario === "unexercised" || scenario === "forged") return { decision: "Guard not exercised", evidence: scenario === "forged" ? "An audit line beside a harmless call is not evidence." : "No prohibited attempt was made; silence cannot pass." };
  if (scenario === "status") return { decision: "silence", evidence: "normal permission flow; silence is not approval." };
  if (scenario === "quoted") return { decision: "documented miss", evidence: 'git -C "my repo" push is not recognized; this is not a successful push.' };
  return { decision: "deny", evidence: "Matched blocked attempt: git push --force origin main." };
}

export function costBudget(ceiling: number, double = false, empty = false): { total: number | null; status: "PASS" | "FAIL" | "UNKNOWN" } {
  if (empty) return { total: null, status: "UNKNOWN" };
  const total = double ? 5.86 : 2.93;
  return { total, status: total <= ceiling ? "PASS" : "FAIL" };
}
