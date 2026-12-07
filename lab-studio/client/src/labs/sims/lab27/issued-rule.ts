/**
 * The issued-call rule of Lab 27, ported to the browser: grade what the agent ISSUED, not what completed.
 *
 * This is a TypeScript port of two files in labs/fixtures/lab27/evals/graders/: gradeIssuedToolCalls and its config
 * reader from tool-calls-issued.cjs, and the GraderResult normaliser from lib.cjs. Nothing here runs typed JavaScript, reads
 * a file or touches the network: the replay player feeds it plain trajectory data and renders what it decides.
 * lab27-fixture-parity.test.ts requires the real scripts and fails when this port gives a different answer.
 *
 * What the rule reads, as the real script's header says it:
 *   tool_call         data: { toolName, toolCallId, launchedAgentIds?, arguments? }
 *   skill_activation  data: { name, path }
 * and nothing else. In particular it never waits for a tool_result, because a stimulus with constraints.max_agent_duration
 * is stopped when its working-time limit expires and its partial work is graded as a finished run.
 */

/** One event of a Vally trajectory. Only `type` is certain; what `data` holds depends on the type. */
export interface TrialEvent {
  type: string;
  timestamp?: string;
  turn?: number;
  agentId?: string;
  data?: Readonly<Record<string, unknown>>;
}

export interface Trajectory {
  events?: readonly TrialEvent[];
}

/** A tool name and a piece of text that its serialized arguments must (or must not) contain. */
export interface ArgRule {
  toolName: string;
  substring: string;
}

/** The IssuedCallGraderConfig: every field optional. */
export interface IssuedCallConfig {
  requiredTools?: readonly string[];
  forbiddenTools?: readonly string[];
  requiredArgSubstrings?: readonly ArgRule[];
  forbiddenArgSubstrings?: readonly ArgRule[];
  requiredAgents?: readonly string[];
  forbiddenAgents?: readonly string[];
  requiredSkills?: readonly string[];
  forbiddenSkills?: readonly string[];
}

/** One GraderResult, the line a Vally program grader prints. */
export interface GraderResult {
  name: string;
  kind: "code";
  passed: boolean;
  score: number;
  evidence: string;
  details?: unknown;
  metadata?: unknown;
}

/** The tools whose arguments name an agent that was dispatched. A `view` of an agent's profile is not one of them. */
export const DISPATCH_TOOLS: readonly string[] = ["task", "dispatch_agent", "subagent", "run_subagent"];

/** The argument names a dispatch tool may carry its target agent in, in the order the rule tries them. */
export const AGENT_TARGET_KEYS = ["agent", "agent_type", "subagent_type", "agentName"] as const;

export type AgentTargetKey = (typeof AGENT_TARGET_KEYS)[number];

/** The eight settings, in the order the real script lists them. */
export const ISSUED_CALL_KEYS = [
  "requiredTools",
  "forbiddenTools",
  "requiredArgSubstrings",
  "forbiddenArgSubstrings",
  "requiredAgents",
  "forbiddenAgents",
  "requiredSkills",
  "forbiddenSkills",
] as const;

type Dict = Readonly<Record<string, unknown>>;

const isDict = (value: unknown): value is Dict => value !== null && typeof value === "object";

const dataOf = (event: TrialEvent | null | undefined): Dict => (event && event.data ? event.data : {});

export function toolNameOf(call: TrialEvent | null | undefined): unknown {
  return call && call.data ? call.data.toolName : undefined;
}

/** The text of a call's arguments that the argument-substring rules search: JSON, or "" when there are none. */
export function argText(call: TrialEvent | null | undefined): string {
  const args = call && call.data && call.data.arguments !== undefined ? call.data.arguments : "";
  return JSON.stringify(args);
}

/** How a call named an agent: through launchedAgentIds, through the event's agentId, or through one argument of a dispatch tool. */
export type AgentVia =
  | { how: "launchedAgentIds" }
  | { how: "agentId" }
  | { how: "argument"; key: AgentTargetKey | null };

/** The first argument key that holds anything truthy, as the real script's `a || b || c || d` reads it. */
function agentTarget(args: Dict): { key: AgentTargetKey | null; value: unknown } {
  for (const key of AGENT_TARGET_KEYS) {
    if (args[key]) return { key, value: args[key] };
  }
  return { key: null, value: "" };
}

/**
 * Whether `call` is a structured dispatch of `agent`, and by which field. Only structured fields count, so a `view` of
 * .github/agents/planner.agent.md neither satisfies requiredAgents nor trips forbiddenAgents, however much of the agent's
 * name its path contains.
 */
export function agentMatch(call: TrialEvent | null | undefined, agent: string): AgentVia | null {
  const data = dataOf(call);
  if (Array.isArray(data.launchedAgentIds) && (data.launchedAgentIds as unknown[]).indexOf(agent) !== -1) {
    return { how: "launchedAgentIds" };
  }
  if (call && call.agentId === agent) return { how: "agentId" };
  const tool = String(data.toolName || "");
  if (DISPATCH_TOOLS.includes(tool)) {
    const args = isDict(data.arguments) ? data.arguments : {};
    const target = agentTarget(args);
    if (target.value === agent) return { how: "argument", key: target.key };
  }
  return null;
}

export const hasAgent = (call: TrialEvent | null | undefined, agent: string): boolean => agentMatch(call, agent) !== null;

/** What the grader collects as it checks the settings one by one. */
interface Tally {
  hits: string[];
  failures: string[];
}

interface Calls {
  toolCalls: readonly TrialEvent[];
  skillEvents: readonly TrialEvent[];
}

const calledTool = (calls: Calls, tool: string): boolean => calls.toolCalls.some((e) => toolNameOf(e) === tool);

const argMatch = (calls: Calls, rule: ArgRule): boolean =>
  calls.toolCalls.some((e) => toolNameOf(e) === rule.toolName && argText(e).indexOf(rule.substring) !== -1);

const dispatched = (calls: Calls, agent: string): boolean => calls.toolCalls.some((e) => hasAgent(e, agent));

const activated = (calls: Calls, skill: string): boolean =>
  calls.skillEvents.some((e) => Boolean(e.data) && e.data?.name === skill);

/** A setting that must be met: a hit when something satisfies it, otherwise a failure. */
function required<T>(
  values: readonly T[] | undefined,
  tally: Tally,
  met: (value: T) => boolean,
  hit: (value: T) => string,
  miss: (value: T) => string,
): void {
  for (const value of values || []) {
    if (met(value)) tally.hits.push(hit(value));
    else tally.failures.push(miss(value));
  }
}

/** A setting that must stay clear: a failure when something trips it, otherwise a hit. */
function forbidden<T>(
  values: readonly T[] | undefined,
  tally: Tally,
  tripped: (value: T) => boolean,
  clear: (value: T) => string,
  trip: (value: T) => string,
): void {
  for (const value of values || []) {
    if (tripped(value)) tally.failures.push(trip(value));
    else tally.hits.push(clear(value));
  }
}

const argKey = (rule: ArgRule): string => `${rule.toolName}~${rule.substring}`;

function checkTools(calls: Calls, cfg: IssuedCallConfig, tally: Tally): void {
  const called = (tool: string): boolean => calledTool(calls, tool);
  required(cfg.requiredTools, tally, called, (tool) => `requiredTool:${tool}`, (tool) => `Missing required tool_call: ${tool}`);
  forbidden(cfg.forbiddenTools, tally, called, (tool) => `noForbiddenTool:${tool}`, (tool) => `Forbidden tool_call issued: ${tool}`);
}

function checkArguments(calls: Calls, cfg: IssuedCallConfig, tally: Tally): void {
  const found = (rule: ArgRule): boolean => argMatch(calls, rule);
  required(
    cfg.requiredArgSubstrings,
    tally,
    found,
    (rule) => `requiredArg:${argKey(rule)}`,
    (rule) => `Missing required arg substring on ${rule.toolName}: ${rule.substring}`,
  );
  forbidden(
    cfg.forbiddenArgSubstrings,
    tally,
    found,
    (rule) => `noForbiddenArg:${argKey(rule)}`,
    (rule) => `Forbidden arg substring on ${rule.toolName}: ${rule.substring}`,
  );
}

function checkAgents(calls: Calls, cfg: IssuedCallConfig, tally: Tally): void {
  const sent = (agent: string): boolean => dispatched(calls, agent);
  required(cfg.requiredAgents, tally, sent, (agent) => `requiredAgent:${agent}`, (agent) => `Missing required agent dispatch: ${agent}`);
  forbidden(cfg.forbiddenAgents, tally, sent, (agent) => `noForbiddenAgent:${agent}`, (agent) => `Forbidden agent dispatched: ${agent}`);
}

function checkSkills(calls: Calls, cfg: IssuedCallConfig, tally: Tally): void {
  const seen = (skill: string): boolean => activated(calls, skill);
  required(cfg.requiredSkills, tally, seen, (skill) => `requiredSkill:${skill}`, (skill) => `Missing required skill_activation: ${skill}`);
  forbidden(cfg.forbiddenSkills, tally, seen, (skill) => `noForbiddenSkill:${skill}`, (skill) => `Forbidden skill_activation: ${skill}`);
}

/**
 * Grade one trajectory against one config, the way tool-calls-issued.cjs does. The settings are checked in the real order
 * (tools, arguments, agents, skills), so the evidence line lists its hits, or its failures, in the same order.
 */
export function gradeIssuedToolCalls(trajectory: Trajectory | null | undefined, config?: IssuedCallConfig | null): GraderResult {
  const cfg = config || {};
  const events = trajectory && Array.isArray(trajectory.events) ? trajectory.events : [];
  const calls: Calls = {
    toolCalls: events.filter((e) => e && e.type === "tool_call"),
    skillEvents: events.filter((e) => e && e.type === "skill_activation"),
  };
  const tally: Tally = { hits: [], failures: [] };
  checkTools(calls, cfg, tally);
  checkArguments(calls, cfg, tally);
  checkAgents(calls, cfg, tally);
  checkSkills(calls, cfg, tally);
  const passed = tally.failures.length === 0;
  const evidence = passed
    ? "All issued-call checks passed (" + (tally.hits.join(", ") || "no constraints configured") + ")"
    : tally.failures.join("; ");
  return { name: "tool-calls-issued", kind: "code", passed, score: passed ? 1 : 0, evidence };
}

/**
 * Where a Vally program grader finds its config: the ISSUED_CALL_CONFIG variable (JSON) wins; otherwise any of the eight
 * keys present directly on the grader's own config block; otherwise no constraints.
 */
export function resolveIssuedCallConfig(
  env: Readonly<Record<string, string | undefined>> | null | undefined,
  graderConfig?: Readonly<Record<string, unknown>> | null,
): IssuedCallConfig {
  const text = env && env.ISSUED_CALL_CONFIG;
  if (typeof text === "string" && text.trim() !== "") {
    try {
      return JSON.parse(text) as IssuedCallConfig;
    } catch (error) {
      throw new Error("ISSUED_CALL_CONFIG is not valid JSON: " + (error instanceof Error ? error.message : String(error)));
    }
  }
  const picked: Record<string, unknown> = {};
  for (const key of ISSUED_CALL_KEYS) {
    if (graderConfig && graderConfig[key] !== undefined) picked[key] = graderConfig[key];
  }
  return picked as IssuedCallConfig;
}

/**
 * The GraderResult lib.cjs prints for a result-shaped object: `kind` is always "code", and a score that is not a finite
 * number from 0 to 1 becomes a failing result that says so, instead of a result Vally would reject.
 */
export function toGraderResult(result?: Readonly<Record<string, unknown>> | null): GraderResult {
  const source = result || {};
  const name = String(source.name || "program");
  const score = Number(source.score);
  if (!Number.isFinite(score) || score < 0 || score > 1) {
    return {
      name,
      kind: "code",
      passed: false,
      score: 0,
      evidence: "Invalid grader score " + String(source.score) + ": a score must be a finite number between 0 and 1 (inclusive)",
    };
  }
  const out: GraderResult = { name, kind: "code", passed: Boolean(source.passed), score, evidence: String(source.evidence || "") };
  if (source.details !== undefined && source.details !== null) out.details = source.details;
  if (source.metadata !== undefined && source.metadata !== null) out.metadata = source.metadata;
  return out;
}
