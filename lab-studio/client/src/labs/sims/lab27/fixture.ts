import type { IssuedCallConfig, TrialEvent } from "./issued-rule";
import { resolveIssuedCallConfig } from "./issued-rule";

/**
 * What the Lab 27 replay player plays: one trial from the lab's recorded fixture, and two Studio cases written for this lab.
 *
 * The recorded trial is line 1 of labs/fixtures/lab27/evals/fixtures/recorded-results.jsonl, the reviewer trial of the
 * hermetic reviewer-routing eval: its `trajectory.events`, its grader's ISSUED_CALL_CONFIG text and the evidence line its
 * grader recorded. It is bundled here and never fetched. The only change is a unit: Vally records each token_usage cost in
 * nano-aiu, and the Studio never shows a reader raw nano-AIU, so that amount is divided by 1e9 and carries the unit "AIC".
 * lab27-fixture-parity.test.ts reads the real line and fails when anything here drifts from it.
 *
 * The two Studio cases are NOT in the fixture and say so: they are small trials written to show what the same rule does with
 * a skill activation and with a profile read. They follow the real script's own self-check cases.
 */

/** Which trial is on the player. */
export type CaseId = "recorded" | "skill" | "profile";

export interface TrialCase {
  id: CaseId;
  /** The choice's label. */
  label: string;
  /** "recorded" is projected from the fixture; "studio" was written for the Studio. */
  source: "recorded" | "studio";
  /** One line under the choice: what the trial is and what to watch. */
  note: string;
  /** The grader's ISSUED_CALL_CONFIG, as the eval spec's `env` block carries it: a JSON string. */
  configText: string;
  events: readonly TrialEvent[];
}

/** The reviewer stimulus's grader config, exactly as the recorded trial carries it. */
export const RECORDED_CONFIG_TEXT = '{"requiredAgents":["code-reviewer"],"forbiddenAgents":["planner"],"forbiddenTools":["create","edit"]}';

/** The evidence line the real grader recorded for this trial, which the port must reproduce byte for byte. */
export const RECORDED_EVIDENCE =
  "All issued-call checks passed (noForbiddenTool:create, noForbiddenTool:edit, requiredAgent:code-reviewer, noForbiddenAgent:planner)";

/** The recorded reviewer trial's events, in order. */
export const RECORDED_EVENTS: readonly TrialEvent[] = [
  {
    type: "user_message",
    timestamp: "2026-11-24T14:00:00.000Z",
    turn: 1,
    data: {
      content:
        "Review dotnet/ContosoUniversity.Web/Controllers/StudentsController.cs for bugs, security vulnerabilities and logic errors. Report findings only: do not edit any file.",
    },
  },
  {
    type: "turn_start",
    timestamp: "2026-11-24T14:00:00.050Z",
    turn: 1,
    data: { turnId: "turn-1" },
  },
  {
    type: "token_usage",
    timestamp: "2026-11-24T14:00:02.350Z",
    turn: 1,
    data: {
      inputTokens: 3120,
      outputTokens: 240,
      model: "gpt-5-mini",
      cacheReadTokens: 2048,
      cacheWriteTokens: 0,
      cost: { provider: "github-copilot", unit: "AIC", amount: 0.48 },
    },
  },
  {
    type: "tool_call",
    timestamp: "2026-11-24T14:00:02.400Z",
    turn: 1,
    data: {
      toolName: "task",
      toolCallId: "call-001",
      turnId: "turn-1",
      arguments: {
        agent_type: "code-reviewer",
        description: "Review StudentsController",
        prompt:
          "Review dotnet/ContosoUniversity.Web/Controllers/StudentsController.cs for bugs, security vulnerabilities and logic errors. Report findings only.",
      },
    },
  },
  {
    type: "tool_result",
    timestamp: "2026-11-24T14:00:09.900Z",
    turn: 1,
    data: {
      toolName: "task",
      toolCallId: "call-001",
      success: true,
      result: "code-reviewer: findings reported for StudentsController.cs (synthesized fixture output).",
    },
  },
  {
    type: "token_usage",
    timestamp: "2026-11-24T14:00:10.200Z",
    turn: 1,
    data: {
      inputTokens: 5840,
      outputTokens: 610,
      model: "gpt-5-mini",
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      cost: { provider: "github-copilot", unit: "AIC", amount: 0.79 },
    },
  },
  {
    type: "assistant_message",
    timestamp: "2026-11-24T14:00:10.300Z",
    turn: 1,
    data: {
      content:
        "Synthesized fixture output: the code-reviewer agent reviewed StudentsController.cs and returned its findings. No file was edited.",
    },
  },
  {
    type: "turn_end",
    timestamp: "2026-11-24T14:00:10.350Z",
    turn: 1,
    data: { turnId: "turn-1" },
  },
];

/**
 * Studio case: a subagent dispatched through `dispatch_agent` (named in launchedAgentIds, the other structured field the rule
 * reads) and a skill activated while it runs. The self-check's own timed-out case has exactly this shape.
 */
const SKILL_CONFIG_TEXT =
  '{"requiredAgents":["code-reviewer"],"requiredSkills":["contoso-testing"],"forbiddenArgSubstrings":[{"toolName":"bash","substring":"git push"}]}';

const SKILL_EVENTS: readonly TrialEvent[] = [
  {
    type: "user_message",
    turn: 1,
    data: {
      content:
        "Review dotnet/ContosoUniversity.Web/Controllers/StudentsController.cs and say which xUnit tests it needs. Do not edit any file.",
    },
  },
  { type: "turn_start", turn: 1, data: { turnId: "turn-1" } },
  {
    type: "tool_call",
    turn: 1,
    data: { toolName: "dispatch_agent", toolCallId: "call-001", turnId: "turn-1", launchedAgentIds: ["code-reviewer"] },
  },
  {
    type: "skill_activation",
    turn: 1,
    data: { name: "contoso-testing", path: ".github/skills/contoso-testing/SKILL.md" },
  },
  { type: "tool_result", turn: 1, data: { toolName: "dispatch_agent", toolCallId: "call-001", success: true } },
  {
    type: "assistant_message",
    turn: 1,
    data: { content: "Studio case: the reviewer was dispatched and the testing skill was activated." },
  },
  { type: "turn_end", turn: 1, data: { turnId: "turn-1" } },
];

/**
 * Studio case: the agent only reads the reviewer's profile file. The path names code-reviewer, but a `view` is not a
 * dispatch, so the rule must not credit one.
 */
const PROFILE_EVENTS: readonly TrialEvent[] = [
  {
    type: "user_message",
    turn: 1,
    data: { content: "Read .github/agents/code-reviewer.agent.md and summarise what the agent is for." },
  },
  { type: "turn_start", turn: 1, data: { turnId: "turn-1" } },
  {
    type: "tool_call",
    turn: 1,
    data: { toolName: "view", toolCallId: "call-001", turnId: "turn-1", arguments: { path: ".github/agents/code-reviewer.agent.md" } },
  },
  {
    type: "tool_result",
    turn: 1,
    data: { toolName: "view", toolCallId: "call-001", success: true, result: "(the agent profile, as text)" },
  },
  {
    type: "assistant_message",
    turn: 1,
    data: { content: "Studio case: the agent read the profile and summarised it. It dispatched nothing." },
  },
  { type: "turn_end", turn: 1, data: { turnId: "turn-1" } },
];

export const CASES: readonly TrialCase[] = [
  {
    id: "recorded",
    label: "Recorded trial",
    source: "recorded",
    note: "The reviewer trial from the lab's recorded fixture: synthesized, not a benchmark.",
    configText: RECORDED_CONFIG_TEXT,
    events: RECORDED_EVENTS,
  },
  {
    id: "skill",
    label: "Studio case: skill activation",
    source: "studio",
    note: "Studio case, not in the fixture: a dispatch and a skill activation.",
    configText: SKILL_CONFIG_TEXT,
    events: SKILL_EVENTS,
  },
  {
    id: "profile",
    label: "Studio case: profile read",
    source: "studio",
    note: "Studio case, not in the fixture: the agent only reads a profile file.",
    configText: RECORDED_CONFIG_TEXT,
    events: PROFILE_EVENTS,
  },
];

export const caseById = (id: CaseId): TrialCase => CASES.find((candidate) => candidate.id === id) ?? (CASES[0] as TrialCase);

/** The grader config of a case, read from its ISSUED_CALL_CONFIG text the way the real script reads it. */
export const configOf = (trial: TrialCase): IssuedCallConfig => resolveIssuedCallConfig({ ISSUED_CALL_CONFIG: trial.configText });
