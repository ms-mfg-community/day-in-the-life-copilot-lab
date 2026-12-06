import { REGISTRY_TIERS, TIER_MODEL } from "./fixture-task";

/**
 * The Lab 24 task-prompt rules the browser can run, ported to TypeScript from labs/fixtures/lab24/contoso-sdlc/scripts/validate-tasks.mjs:
 * `checkPrompt` for the checks the break-and-repair editor and the rework simulation can trip, `renderPrompt` for the plain-language
 * prompt (`--print`), and the dispatch `--dispatch` prints. The decisions and the messages are the script's own, in its order.
 * lab24-task-parity.test.ts imports the real script as the oracle and fails if the two ever disagree.
 *
 * It is a simulated SUBSET of the validator, on purpose. Checked here: a missing tier, more than three owned files, an owned file that
 * is also do-not-modify, a tier that is not a registry tier, a fallback tier that is not one or is the same as the tier, and a
 * `supersedes` that names no other task. Not checked: every other field, and whether a `context` link resolves, which needs the files.
 *
 * Pure: no file, no clock, no network.
 */

/** One `yaml task-prompt` block as validate-tasks.mjs reads it, with the task's own line and id. Field names are the YAML's. */
export interface TaskPrompt {
  id: string;
  /** What is on the task's own line after its id: the story tag and the description, with the files it names in backticks. */
  text: string;
  /** The description alone, for an issue title (`T014: <description>`). */
  summary: string;
  objective: string;
  deliverable: string;
  sizing: { self_sufficient: boolean };
  context: readonly string[];
  fresh_session: boolean;
  constraints: readonly string[];
  do_not_modify: readonly string[];
  owned_files: readonly string[];
  agent: string;
  /** A registry tier. An empty string is a `tier:` with no value, which the validator reads as missing. */
  tier: string;
  fallback_tier: string;
  acceptance: { command: string; expect: string };
  execution: string;
  escalation: { ladder: readonly string[]; retry_budget: number; stop_rule: string };
  supersedes?: string;
  correlation_key: string;
}

/** The field a problem is about, so the editor can print it beside the field. */
export type RuleField = "owned_files" | "tier" | "fallback_tier" | "supersedes";

export interface Problem {
  field: RuleField;
  /** The validator's own words, without the `<file>: line N T0xx:` it prints in front. */
  message: string;
}

export const MAX_OWNED_FILES = 3;

/** Whether `file` is protected by one of the do-not-modify entries: a directory entry (ending in `/`) holds everything under it. */
export const isProtected = (file: string, doNotModify: readonly string[]): boolean =>
  doNotModify.some((entry) => (entry.endsWith("/") ? file.startsWith(entry) : file === entry));

/**
 * What is wrong with one task prompt, in the validator's order and words; nothing when it is sound as far as these rules go.
 * `fileIds` are the ids of every task in the file, which `supersedes` has to name one of.
 */
export function problems(prompt: TaskPrompt, fileIds: readonly string[]): Problem[] {
  // A required field with no value stops the validator at once: it prints that one line and checks nothing else.
  if (prompt.tier === "") return [{ field: "tier", message: "missing fields: tier" }];
  const found: Problem[] = [];
  if (prompt.owned_files.length > MAX_OWNED_FILES) {
    found.push({ field: "owned_files", message: `sizing: more than ${MAX_OWNED_FILES} owned files, split the task` });
  }
  for (const file of prompt.owned_files) {
    if (isProtected(file, prompt.do_not_modify)) {
      found.push({ field: "owned_files", message: `${file} is both owned and do-not-modify` });
    }
  }
  if (!REGISTRY_TIERS.includes(prompt.tier)) {
    found.push({ field: "tier", message: `tier ${prompt.tier} is not a registry tier (${REGISTRY_TIERS.join(", ")})` });
  }
  if (!REGISTRY_TIERS.includes(prompt.fallback_tier)) {
    found.push({ field: "fallback_tier", message: `fallback_tier ${prompt.fallback_tier} is not a registry tier` });
  }
  if (prompt.tier === prompt.fallback_tier) {
    found.push({ field: "fallback_tier", message: "fallback_tier must differ from tier" });
  }
  if (prompt.supersedes !== undefined && (prompt.supersedes === prompt.id || !fileIds.includes(prompt.supersedes))) {
    found.push({ field: "supersedes", message: `supersedes ${prompt.supersedes} must name another task in this file` });
  }
  return found;
}

/** `--dispatch`'s JSON: the task names a tier and the registry picks the model. The keys are in the script's order. */
export interface Dispatch {
  agent: string;
  tier: string;
  model: string;
  fallback_model: string;
  execution: string;
}

/** What `--dispatch` prints for a sound prompt: the first model of its tier and of its fallback tier. Nothing for an unknown tier. */
export function dispatchOf(prompt: TaskPrompt): Dispatch | undefined {
  if (!REGISTRY_TIERS.includes(prompt.tier) || !REGISTRY_TIERS.includes(prompt.fallback_tier)) return undefined;
  const model = TIER_MODEL[prompt.tier];
  const fallback = TIER_MODEL[prompt.fallback_tier];
  if (model === undefined || fallback === undefined) return undefined;
  return { agent: prompt.agent, tier: prompt.tier, model, fallback_model: fallback, execution: prompt.execution };
}

const bullets = (items: readonly string[]): string => items.map((item) => `- ${item}`).join("\n");

/** `--print`: the prompt in plain sentences, which is what `copilot -p` would be given. */
export function renderPrompt(p: TaskPrompt): string {
  return [
    p.objective,
    `Deliverable: ${p.deliverable}`,
    `Read these first:\n${bullets(p.context)}`,
    `Constraints:\n${bullets(p.constraints)}`,
    `Do not modify:\n${bullets(p.do_not_modify)}`,
    `You own only:\n${bullets(p.owned_files)}`,
    `Done when \`${p.acceptance.command}\` gives: ${p.acceptance.expect}`,
    `If blocked: ${p.escalation.ladder.join(" -> ")}. Retry budget ${p.escalation.retry_budget}. ${p.escalation.stop_rule}`,
    `Correlation key: ${p.correlation_key}`,
  ].join("\n\n");
}

const listing = (key: string, items: readonly string[]): string[] => [`${key}:`, ...items.map((item) => `  - ${item}`)];

/** The `yaml task-prompt` block for a prompt, as the card writes it, in the fixture's key order. */
export function yamlOf(p: TaskPrompt): string {
  return [
    `objective: ${p.objective}`,
    `deliverable: ${p.deliverable}`,
    "sizing:",
    `  self_sufficient: ${p.sizing.self_sufficient}`,
    ...listing("context", p.context),
    `fresh_session: ${p.fresh_session}`,
    ...listing("constraints", p.constraints),
    ...listing("do_not_modify", p.do_not_modify),
    ...listing("owned_files", p.owned_files),
    `agent: ${p.agent}`,
    p.tier === "" ? "tier:" : `tier: ${p.tier}`,
    `fallback_tier: ${p.fallback_tier}`,
    "acceptance:",
    `  command: ${p.acceptance.command}`,
    `  expect: ${p.acceptance.expect}`,
    `execution: ${p.execution}`,
    "escalation:",
    `  ladder: [${p.escalation.ladder.join(", ")}]`,
    `  retry_budget: ${p.escalation.retry_budget}`,
    `  stop_rule: ${p.escalation.stop_rule}`,
    ...(p.supersedes === undefined ? [] : [`supersedes: ${p.supersedes}`]),
    `correlation_key: ${p.correlation_key}`,
  ].join("\n");
}
