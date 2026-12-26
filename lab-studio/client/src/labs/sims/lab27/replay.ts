import {
  agentMatch,
  argText,
  gradeIssuedToolCalls,
  toGraderResult,
  toolNameOf,
  type AgentVia,
  type GraderResult,
  type IssuedCallConfig,
  type TrialEvent,
} from "./issued-rule";

/**
 * What the replay player does with a trial, as pure functions of plain data: how the two what-ifs change the trial or the rule,
 * which rule values an event satisfies or trips, and what the grader makes of the events delivered so far. The component only
 * renders what these decide, and every verdict is the ported rule's own (gradeIssuedToolCalls), never a second opinion.
 *
 * The two what-ifs are Studio ideas, not options of the real script, which has no way to wait for a result:
 *   Cut before result   the trial stops where its first tool_result would arrive, as when max_agent_duration expires.
 *   Require completion  a grader that counts a tool_call only once its tool_result has arrived.
 */

export interface Variant {
  readonly cut: boolean;
  readonly requireCompletion: boolean;
}

export const STOCK: Variant = { cut: false, requireCompletion: false };

/** A what-if is on, so the grader or the trial is no longer the stock one. */
export const isBroken = (variant: Variant): boolean => variant.cut || variant.requireCompletion;

/** Where the first tool_result would arrive; -1 when the trial has none, so there is nothing to cut. */
export const cutIndex = (events: readonly TrialEvent[]): number => events.findIndex((event) => event.type === "tool_result");

/** The events the trial delivers when it is cut before its first tool_result. */
export function cutBeforeResult(events: readonly TrialEvent[]): readonly TrialEvent[] {
  const at = cutIndex(events);
  return at === -1 ? events : events.slice(0, at);
}

/** The events a trial delivers under a variant: all of them, or those before the cut. */
export const deliveredEvents = (events: readonly TrialEvent[], variant: Variant): readonly TrialEvent[] =>
  variant.cut ? cutBeforeResult(events) : events;

const callIdOf = (event: TrialEvent): unknown => event.data?.toolCallId;

/** Whether a tool_result for the call at `at` arrives after it in `events`. A call with no id can never be matched. */
export function completedWithin(events: readonly TrialEvent[], at: number): boolean {
  const call = events[at];
  const id = call ? callIdOf(call) : undefined;
  if (id === undefined) return false;
  return events.some((event, i) => i > at && event.type === "tool_result" && callIdOf(event) === id);
}

/** What a grader that requires completion sees: every event except a tool_call that never got its tool_result. */
export function completedCallsOnly(events: readonly TrialEvent[]): readonly TrialEvent[] {
  return events.filter((event, at) => event.type !== "tool_call" || completedWithin(events, at));
}

/** The GraderResult for the events a trial delivered, as the real rule decides it (the lib.cjs normaliser applied). */
export function judge(delivered: readonly TrialEvent[], config: IssuedCallConfig, variant: Variant): GraderResult {
  const seen = variant.requireCompletion ? completedCallsOnly(delivered) : delivered;
  return toGraderResult({ ...gradeIssuedToolCalls({ events: seen }, config) });
}

// ── which rule values an event satisfies or trips ────────────────────────────

export type RuleKey = keyof IssuedCallConfig;

export interface Hit {
  kind: "required" | "forbidden";
  rule: RuleKey;
  /** The configured value: an agent, a tool, a skill, or "tool ~ text" for an argument rule. */
  value: string;
  /** For an agent rule: which field of the event named the agent. */
  via?: AgentVia;
}

const hit = (kind: Hit["kind"], rule: RuleKey, value: string, via?: AgentVia): Hit => (via ? { kind, rule, value, via } : { kind, rule, value });

function toolHits(event: TrialEvent, config: IssuedCallConfig): Hit[] {
  const tool = toolNameOf(event);
  const text = argText(event);
  const named = (names: readonly string[] | undefined, kind: Hit["kind"], rule: RuleKey): Hit[] =>
    (names ?? []).filter((name) => name === tool).map((name) => hit(kind, rule, name));
  const argued = (rules: IssuedCallConfig["requiredArgSubstrings"], kind: Hit["kind"], rule: RuleKey): Hit[] =>
    (rules ?? []).filter((r) => r.toolName === tool && text.indexOf(r.substring) !== -1).map((r) => hit(kind, rule, `${r.toolName} ~ ${r.substring}`));
  return [
    ...named(config.requiredTools, "required", "requiredTools"),
    ...named(config.forbiddenTools, "forbidden", "forbiddenTools"),
    ...argued(config.requiredArgSubstrings, "required", "requiredArgSubstrings"),
    ...argued(config.forbiddenArgSubstrings, "forbidden", "forbiddenArgSubstrings"),
  ];
}

function agentHits(event: TrialEvent, config: IssuedCallConfig): Hit[] {
  const found = (agents: readonly string[] | undefined, kind: Hit["kind"], rule: RuleKey): Hit[] =>
    (agents ?? []).flatMap((agent) => {
      const via = agentMatch(event, agent);
      return via ? [hit(kind, rule, agent, via)] : [];
    });
  return [...found(config.requiredAgents, "required", "requiredAgents"), ...found(config.forbiddenAgents, "forbidden", "forbiddenAgents")];
}

function skillHits(event: TrialEvent, config: IssuedCallConfig): Hit[] {
  const name = event.data?.name;
  const named = (skills: readonly string[] | undefined, kind: Hit["kind"], rule: RuleKey): Hit[] =>
    (skills ?? []).filter((skill) => skill === name).map((skill) => hit(kind, rule, skill));
  return [...named(config.requiredSkills, "required", "requiredSkills"), ...named(config.forbiddenSkills, "forbidden", "forbiddenSkills")];
}

/** The rule values this one event satisfies or trips. Only a tool_call and a skill_activation can; everything else reads as nothing. */
export function hitsOf(event: TrialEvent, config: IssuedCallConfig): Hit[] {
  if (event.type === "tool_call") return [...toolHits(event, config), ...agentHits(event, config)];
  if (event.type === "skill_activation") return skillHits(event, config);
  return [];
}

// ── what the grader makes of each delivered event ────────────────────────────

/**
 * match      the event satisfies a rule value and counts
 * trip       the event trips a forbidden value
 * waiting    a call that would count, held back because its tool_result has not arrived (Require completion only)
 * completes  a tool_result that lets an earlier counted call count (Require completion only)
 * ignored    the rule does not read the event, or no rule names it
 */
export type EventState = "match" | "trip" | "waiting" | "completes" | "ignored";

export interface Judgement {
  state: EventState;
  hits: readonly Hit[];
  /** Why an ignored event is ignored, in a sentence; "" for every other state. */
  reason: string;
}

export const REASON_NOT_READ = "The rule reads only tool_call and skill_activation events.";
export const REASON_NEVER_WAITS = "The rule never waits for a tool_result.";
export const REASON_NO_MATCHING_CALL = "No earlier matching call uses this result.";
export const REASON_NOT_A_DISPATCH = "Not a dispatch: only a dispatch tool's own fields name an agent.";
export const REASON_NO_RULE = "No rule names it.";

/** The agents the config names, required or forbidden. */
function namedAgents(config: IssuedCallConfig): readonly string[] {
  return [...(config.requiredAgents ?? []), ...(config.forbiddenAgents ?? [])];
}

/** A call whose arguments mention an agent the config names, though no dispatch field does: a profile read. */
function mentionsAgentOnly(event: TrialEvent, config: IssuedCallConfig): boolean {
  if (event.type !== "tool_call") return false;
  const text = argText(event);
  return namedAgents(config).some((agent) => agent !== "" && text.indexOf(agent) !== -1);
}

const ignoredBecause = (reason: string): Judgement => ({ state: "ignored", hits: [], reason });

function judgeIssued(event: TrialEvent, at: number, delivered: readonly TrialEvent[], config: IssuedCallConfig, variant: Variant): Judgement {
  const hits = hitsOf(event, config);
  if (hits.length === 0) {
    if (mentionsAgentOnly(event, config)) return ignoredBecause(REASON_NOT_A_DISPATCH);
    return ignoredBecause(REASON_NO_RULE);
  }
  if (variant.requireCompletion && event.type === "tool_call" && !completedWithin(delivered, at)) {
    return { state: "waiting", hits, reason: "" };
  }
  return { state: hits.some((h) => h.kind === "forbidden") ? "trip" : "match", hits, reason: "" };
}

function judgeResult(event: TrialEvent, at: number, delivered: readonly TrialEvent[], config: IssuedCallConfig, variant: Variant): Judgement {
  if (!variant.requireCompletion) return ignoredBecause(REASON_NEVER_WAITS);
  const id = callIdOf(event);
  const call = delivered.findIndex((other, i) => i < at && other.type === "tool_call" && id !== undefined && callIdOf(other) === id);
  const hits = call === -1 ? [] : hitsOf(delivered[call] as TrialEvent, config);
  return hits.length > 0 ? { state: "completes", hits, reason: "" } : ignoredBecause(REASON_NO_MATCHING_CALL);
}

/** What the grader makes of every event delivered so far, in order. */
export function judgeEvents(delivered: readonly TrialEvent[], config: IssuedCallConfig, variant: Variant): readonly Judgement[] {
  return delivered.map((event, at) => {
    if (event.type === "tool_call" || event.type === "skill_activation") return judgeIssued(event, at, delivered, config, variant);
    if (event.type === "tool_result") return judgeResult(event, at, delivered, config, variant);
    return ignoredBecause(REASON_NOT_READ);
  });
}
