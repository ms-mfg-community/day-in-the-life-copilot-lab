import { eventLine } from "./event-line";
import { configOf } from "./fixture";
import type { ArgRule, IssuedCallConfig, TrialEvent } from "./issued-rule";
import { deliveredEvents, judgeEvents, REASON_NOT_A_DISPATCH, type Hit, type Judgement, type RuleKey } from "./replay";
import { hasEnded, totalOf, trialOf, variantOf, verdictOf, type ReplayState } from "./replay-state";

/**
 * What the replay player draws, decided from its state: the events as JSON lines with what the rule did with each, the match
 * chain for the event the learner is on, the rule board, and the verdict. Plain data in, plain data out, so a test can read
 * every sentence a learner would read without a browser. The component renders it and decides nothing.
 */

// ── the events ───────────────────────────────────────────────────────────────

/** match, trip, waiting, completes and ignored are what the rule did with a delivered event; cut and later are not delivered. */
export type RowTone = "match" | "trip" | "waiting" | "completes" | "ignored" | "cut" | "later";

export interface RowView {
  index: number;
  type: string;
  line: string;
  tone: RowTone;
  /** The one word beside the line; empty for an event that has not been delivered. */
  tag: string;
  current: boolean;
  /** Pieces of `line` the rule matched on, to highlight: the `"agent_type":"code-reviewer"` of a dispatch. */
  marks: readonly string[];
}

const TAGS: Readonly<Record<RowTone, string>> = {
  match: "match",
  trip: "tripped",
  waiting: "waiting",
  completes: "completes",
  ignored: "ignored",
  cut: "cut",
  later: "",
};

function judgementsOf(state: ReplayState): readonly Judgement[] {
  const trial = trialOf(state);
  const variant = variantOf(state);
  return judgeEvents(deliveredEvents(trial.events, variant).slice(0, state.delivered), configOf(trial), variant);
}

/** The piece of the event's line that made a rule value hit: the field that named the agent, the tool name, the skill name. */
function markOf(hit: Hit): string {
  const via = hit.via;
  if (via?.how === "launchedAgentIds") return `"${hit.value}"`;
  if (via?.how === "agentId") return `"agentId":${JSON.stringify(hit.value)}`;
  if (via?.how === "argument") return `"${via.key ?? "agent_type"}":${JSON.stringify(hit.value)}`;
  if (hit.rule.endsWith("Tools")) return `"toolName":${JSON.stringify(hit.value)}`;
  if (hit.rule.endsWith("Skills")) return `"name":${JSON.stringify(hit.value)}`;
  return "";
}

const MARKED: readonly RowTone[] = ["match", "trip", "waiting"];

function rowsOf(state: ReplayState, judgements: readonly Judgement[]): RowView[] {
  const total = totalOf(state);
  return trialOf(state).events.map((event, index) => {
    const judgement = judgements[index];
    const tone: RowTone = index >= total ? "cut" : index >= state.delivered ? "later" : (judgement?.state ?? "ignored");
    const marks = MARKED.includes(tone) ? (judgement?.hits ?? []).map(markOf).filter((mark) => mark !== "") : [];
    return { index, type: event.type, line: eventLine(event), tone, tag: TAGS[tone], current: index === state.delivered - 1, marks };
  });
}

// ── the match chain ──────────────────────────────────────────────────────────

export interface LinkView {
  text: string;
  /** lit: this link holds for the event; dim: not reached or not this event; broken: this is where the chain stops. */
  state: "lit" | "dim" | "broken";
}

export interface ChainView {
  links: LinkView[];
  caption: string;
}

type Primary = { rule: RuleKey; value: string };

const valuesOf = (config: IssuedCallConfig, rule: RuleKey): string[] => {
  const raw = config[rule] as readonly (string | ArgRule)[] | undefined;
  return (raw ?? []).map((value) => (typeof value === "string" ? value : `${value.toolName} ~ ${value.substring}`));
};

/**
 * The order the rules are listed and a chain is drawn for: the ones that must be met first, then the ones that must stay clear,
 * and agents before skills before tools before argument text, because the lab is about who was dispatched.
 */
const DISPLAY_ORDER: readonly RuleKey[] = [
  "requiredAgents",
  "requiredSkills",
  "requiredTools",
  "requiredArgSubstrings",
  "forbiddenAgents",
  "forbiddenSkills",
  "forbiddenTools",
  "forbiddenArgSubstrings",
];

/** The rule value a chain is drawn for when no event has matched: the first required one, then the first forbidden one. */
function primaryOf(config: IssuedCallConfig): Primary | null {
  for (const rule of DISPLAY_ORDER) {
    const value = valuesOf(config, rule)[0];
    if (value !== undefined) return { rule, value };
  }
  return null;
}

const isSkillRule = (rule: RuleKey): boolean => rule.endsWith("Skills");

/** What the second link says for a rule value: the field of the event the rule reads, with the value it looks for. */
function fieldText(rule: RuleKey, value: string, event?: TrialEvent, hit?: Hit): string {
  const tool = String(event?.data?.toolName ?? "task");
  if (rule.endsWith("Agents")) {
    const via = hit?.via;
    if (via?.how === "launchedAgentIds") return `${tool}.launchedAgentIds: ${value}`;
    if (via?.how === "agentId") return `agentId: ${value}`;
    const key = via?.how === "argument" ? (via.key ?? "agent_type") : "agent_type";
    return `${tool}.arguments.${key}: ${value}`;
  }
  if (rule.endsWith("Tools")) return `toolName: ${value}`;
  if (isSkillRule(rule)) return `data.name: ${value}`;
  return `arguments: ${value}`;
}

const kindOf = (rule: RuleKey): string => (isSkillRule(rule) ? "skill_activation" : "tool_call");

const chain = (rule: RuleKey, field: string, state: LinkView["state"], last: LinkView["state"] = state): LinkView[] => [
  { text: kindOf(rule), state },
  { text: field, state },
  { text: rule, state: last },
];

const CAPTIONS: Readonly<Record<string, string>> = {
  waiting: "Issued, but it counts only once its tool_result arrives.",
  waitingForever: "Issued, but its tool_result never arrived, so it does not count.",
  trip: "Forbidden: this fails the trial.",
  completes: "The result lets the call count.",
  start: "Step forward to begin.",
};

function chainOfHit(row: RowView, judgement: Judgement, event: TrialEvent, delivered: readonly TrialEvent[], ended: boolean): ChainView {
  const hit = judgement.hits[0] as Hit;
  const caption = CAPTIONS[row.tone === "waiting" && ended ? "waitingForever" : row.tone] ?? "";
  if (row.tone === "completes") {
    const call = delivered.findIndex((other, at) => at < row.index && other.type === "tool_call" && other.data?.toolCallId === event.data?.toolCallId);
    return {
      links: [
        { text: "tool_result", state: "lit" },
        { text: `answers the call at event ${call + 1}`, state: "lit" },
        { text: hit.rule, state: "lit" },
      ],
      caption,
    };
  }
  const links = chain(hit.rule, fieldText(hit.rule, hit.value, event, hit), "lit", row.tone === "waiting" ? "dim" : "lit");
  return { links, caption };
}

function chainOfIgnored(judgement: Judgement, event: TrialEvent, config: IssuedCallConfig, primary: Primary | null): ChainView {
  if (judgement.reason === REASON_NOT_A_DISPATCH) {
    const agents = config.requiredAgents?.length ? "requiredAgents" : "forbiddenAgents";
    const tool = String(event.data?.toolName ?? "tool");
    return {
      links: [
        { text: "tool_call", state: "lit" },
        { text: `${tool} is not a dispatch tool`, state: "broken" },
        { text: agents, state: "dim" },
      ],
      caption: judgement.reason,
    };
  }
  return { links: primary ? chain(primary.rule, fieldText(primary.rule, primary.value), "dim") : [], caption: judgement.reason };
}

function chainOf(state: ReplayState, rows: readonly RowView[], judgements: readonly Judgement[]): ChainView {
  const config = configOf(trialOf(state));
  const primary = primaryOf(config);
  const current = state.delivered - 1;
  const row = rows[current];
  const judgement = judgements[current];
  const delivered = deliveredEvents(trialOf(state).events, variantOf(state)).slice(0, state.delivered);
  const event = delivered[current];
  if (!row || !judgement || !event) {
    return { links: primary ? chain(primary.rule, fieldText(primary.rule, primary.value), "dim") : [], caption: CAPTIONS.start ?? "" };
  }
  return judgement.hits.length > 0
    ? chainOfHit(row, judgement, event, delivered, hasEnded(state))
    : chainOfIgnored(judgement, event, config, primary);
}

// ── the rule board ───────────────────────────────────────────────────────────

export interface RuleView {
  rule: RuleKey;
  /** The configured value, or every value of a rule that is in the same state, joined: "create, edit". */
  value: string;
  /** The status in words: matched at an event, waiting, missing, clear, tripped. */
  text: string;
  tone: "ok" | "bad" | "wait";
}

interface Entry {
  rule: RuleKey;
  value: string;
  kind: "required" | "forbidden";
}

function entriesOf(config: IssuedCallConfig): Entry[] {
  return DISPLAY_ORDER.flatMap((rule) =>
    valuesOf(config, rule).map((value) => ({ rule, value, kind: rule.startsWith("required") ? ("required" as const) : ("forbidden" as const) })),
  );
}

const sameEntry = (hit: Hit, entry: Entry): boolean => hit.rule === entry.rule && hit.value === entry.value;

function statusOf(entry: Entry, judgements: readonly Judgement[], ended: boolean): Pick<RuleView, "text" | "tone"> {
  const credited = judgements.findIndex((j) => (j.state === "match" || j.state === "trip") && j.hits.some((h) => sameEntry(h, entry)));
  if (credited !== -1) {
    return entry.kind === "required" ? { text: `matched · event ${credited + 1}`, tone: "ok" } : { text: `tripped · event ${credited + 1}`, tone: "bad" };
  }
  if (entry.kind === "forbidden") return ended ? { text: "clear", tone: "ok" } : { text: "clear so far", tone: "wait" };
  const held = judgements.findIndex((j) => j.state === "waiting" && j.hits.some((h) => sameEntry(h, entry)));
  if (held !== -1) return ended ? { text: `missing · event ${held + 1} never completed`, tone: "bad" } : { text: "waiting for its tool_result", tone: "wait" };
  return ended ? { text: "missing", tone: "bad" } : { text: "waiting", tone: "wait" };
}

/** Values of one rule that are in the same state share a row, so forbiddenTools reads "create, edit  clear". */
function merged(rows: readonly RuleView[]): RuleView[] {
  return rows.reduce<RuleView[]>((out, row) => {
    const last = out[out.length - 1];
    if (last && last.rule === row.rule && last.text === row.text && last.tone === row.tone) {
      return [...out.slice(0, -1), { ...last, value: `${last.value}, ${row.value}` }];
    }
    return [...out, row];
  }, []);
}

function rulesOf(state: ReplayState, judgements: readonly Judgement[]): RuleView[] {
  const ended = hasEnded(state);
  return merged(entriesOf(configOf(trialOf(state))).map((entry) => ({ rule: entry.rule, value: entry.value, ...statusOf(entry, judgements, ended) })));
}

// ── the verdict ──────────────────────────────────────────────────────────────

export interface VerdictView {
  state: "pending" | "pass" | "fail";
  headline: string;
  /** "100%" or "0%": the rule's score as a percentage; empty until the trial has ended. */
  score: string;
  /** The grader's own evidence line. */
  evidence: string;
  /** What this outcome teaches, in a sentence. */
  note: string;
}

export const NOTES = {
  pending: "A missing rule is judged only when the trial ends.",
  cutPasses: "Cut before any tool_result and still a pass: the rule reads each call when it is issued.",
  requirePasses: "It passes only because this trial finished. Cut it, and the dispatch stops counting.",
  requireFails: "A grader that requires completion never counts a call that has no tool_result.",
  notADispatch: "Reading a profile is not a dispatch, so the rule credits none.",
} as const;

function noteOf(state: ReplayState, passed: boolean, judgements: readonly Judgement[]): string {
  if (!passed && judgements.some((j) => j.reason === REASON_NOT_A_DISPATCH)) return NOTES.notADispatch;
  if (!passed) return state.requireCompletion ? NOTES.requireFails : "";
  if (state.cut) return NOTES.cutPasses;
  return state.requireCompletion ? NOTES.requirePasses : "";
}

function verdictViewOf(state: ReplayState, judgements: readonly Judgement[]): VerdictView {
  const result = verdictOf(state);
  if (result === null) return { state: "pending", headline: "Not judged yet", score: "", evidence: "", note: NOTES.pending };
  return {
    state: result.passed ? "pass" : "fail",
    headline: result.passed ? "PASS" : "FAIL",
    score: `${Math.round(result.score * 100)}%`,
    evidence: result.evidence,
    note: noteOf(state, result.passed, judgements),
  };
}

// ── everything the component draws ───────────────────────────────────────────

export interface ReplayView {
  caseId: ReplayState["caseId"];
  rows: RowView[];
  /** "4 / 8": events delivered over the events the trial will deliver (fewer once it is cut). */
  position: string;
  delivered: number;
  total: number;
  chain: ChainView;
  rules: RuleView[];
  verdict: VerdictView;
  canBack: boolean;
  canStep: boolean;
}

export function viewOf(state: ReplayState): ReplayView {
  const judgements = judgementsOf(state);
  const rows = rowsOf(state, judgements);
  const total = totalOf(state);
  return {
    caseId: state.caseId,
    rows,
    position: `${state.delivered} / ${total}`,
    delivered: state.delivered,
    total,
    chain: chainOf(state, rows, judgements),
    rules: rulesOf(state, judgements),
    verdict: verdictViewOf(state, judgements),
    canBack: state.delivered > 0,
    canStep: state.delivered < total,
  };
}
