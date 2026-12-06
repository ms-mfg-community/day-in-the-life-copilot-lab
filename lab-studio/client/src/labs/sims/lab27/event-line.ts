import type { TrialEvent } from "./issued-rule";

/**
 * One line of the replay's events.jsonl view: the event as JSON, cut down to the fields the issued-call rule can read. The real
 * file carries more on every line (timestamps, turn numbers, message text, token counts and costs), and the rule never looks at
 * any of it, so this view leaves it out and says so in its heading. Nothing is rewritten: every key shown is the event's own.
 */

/** The arguments a rule can use: the four agent-target fields of a dispatch, and the two a profile read or a command carries. */
const ARGUMENT_KEYS = ["agent", "agent_type", "subagent_type", "agentName", "path", "command"] as const;

type Dict = Readonly<Record<string, unknown>>;

const isDict = (value: unknown): value is Dict => value !== null && typeof value === "object" && !Array.isArray(value);

function shownArguments(value: unknown): Dict | undefined {
  if (!isDict(value)) return undefined;
  const shown: Record<string, unknown> = {};
  for (const key of ARGUMENT_KEYS) {
    if (typeof value[key] === "string") shown[key] = value[key];
  }
  return Object.keys(shown).length > 0 ? shown : undefined;
}

function shownData(data: Dict): Dict | undefined {
  const shown: Record<string, unknown> = {};
  if (typeof data.toolName === "string") shown.toolName = data.toolName;
  if (Array.isArray(data.launchedAgentIds)) shown.launchedAgentIds = data.launchedAgentIds;
  if (typeof data.name === "string") shown.name = data.name;
  const args = shownArguments(data.arguments);
  if (args) shown.arguments = args;
  return Object.keys(shown).length > 0 ? shown : undefined;
}

/** The event as one compact JSON line, for example {"type":"tool_call","data":{"toolName":"task","arguments":{"agent_type":"code-reviewer"}}}. */
export function eventLine(event: TrialEvent): string {
  const line: Record<string, unknown> = { type: event.type };
  if (event.agentId !== undefined) line.agentId = event.agentId;
  const data = event.data ? shownData(event.data) : undefined;
  if (data) line.data = data;
  return JSON.stringify(line);
}
