/**
 * The Lab 24 router and its guard, ported to TypeScript from labs/fixtures/lab24/scripts/route.mjs (lines 32-146) so the
 * browser can run them: the newest stage event, the CODEOWNERS lookup where the last matching rule wins, the route, the writes
 * the route requires, and the guard that rejects any proposal that differs. The decisions and the messages are the script's own.
 * lab24-fixture-parity.test.ts imports the real script as the oracle and fails if the two ever disagree.
 *
 * Pure: no file, no clock, no network. Nothing here is the agent: the sample wording lives in ./proposal.
 */

/** One line of stage-events/<feature>.jsonl: what record-stage.mjs appends when a Spec Kit stage finishes. */
export interface StageEvent {
  correlation_key: string;
  feature: string;
  stage: string;
  task: string;
  run_id: string;
  from_stage: string | null;
  transition: "advance" | "rework";
  /** Present on a rework event only: what QA decided was wrong. */
  classification?: "implementation" | "spec-scope";
  /** Who finished the stage. Never asked to review their own hand-off. */
  actor: string;
  at: string;
  artifact: string | null;
  artifact_sha: string | null;
  issue?: number;
  pr?: number;
}

/** One row of roles.json: who is told, where they work, and which Project status the item moves to. */
export interface RoleEntry {
  next: string;
  notify: string;
  project_status: string;
  surface: string;
}

export interface Roles {
  schema: string;
  max_rework_rounds: number;
  /** Keyed by the stage that just finished. */
  stages: Readonly<Record<string, RoleEntry>>;
  /** Keyed by QA's classification of a rejection. */
  rework: Readonly<Record<string, RoleEntry>>;
  /** Review gate to the one person whose approval counts. */
  gates: Readonly<Record<string, string>>;
}

export interface Target {
  kind: "pr" | "issue";
  number: number;
}

/** What route.mjs prints as route.json: every decision the agent is not allowed to make. */
export interface Route {
  correlation_key: string;
  stage: string;
  transition: string;
  classification: string | null;
  artifact: string | null;
  next: string;
  notify: string;
  surface: string;
  project_status: string;
  escalated_to: string | null;
  target: Target | null;
  assignees: readonly string[];
  reviewers: readonly string[];
  team_reviewers: readonly string[];
}

/** One safe output the agent proposes. The field names are the safe outputs' own, so most are optional. */
export interface AgentItem {
  type: string;
  assignee?: string;
  assignees?: readonly string[];
  issue_number?: number | string;
  pull_request_number?: number | string;
  reviewers?: readonly string[];
  team_reviewers?: readonly string[];
  content_number?: number | string;
  fields?: { Status?: string; status?: string };
  item_number?: number | string;
  pr_number?: number | string;
  pr?: number | string;
  body?: string;
}

/** agent_output.json: what the guard reads. */
export interface AgentOutput {
  items?: readonly AgentItem[];
}

const INFO_TYPES: ReadonlySet<string> = new Set([
  "noop",
  "missing_tool",
  "missing_data",
  "report_incomplete",
]);

/**
 * On a push the router takes the newest event across all files, by its `at`, and the later line wins a tie. Two events that
 * land in one push therefore notify only the newer: route.mjs documents the upgrade path (diff github.event.before..sha and
 * route every new line) and lab24.md §24.11 caveat 5 says to push each signal on its own.
 */
export function latestEvent(events: readonly StageEvent[]): StageEvent {
  const [first, ...rest] = events;
  if (first === undefined) throw new Error("no stage events found");
  return rest.reduce((a, b) => (Date.parse(b.at) >= Date.parse(a.at) ? b : a), first);
}

function patternToRegex(pattern: string): RegExp {
  const anchored = pattern.startsWith("/");
  const unrooted = pattern.replace(/^\//, "");
  const dirOnly = unrooted.endsWith("/");
  const body = dirOnly ? unrooted.slice(0, -1) : unrooted;
  const escape = (s: string): string => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&");
  const glob = body
    .split("**")
    .map((part) => part.split("*").map(escape).join("[^/]*"))
    .join(".*");
  const prefix = anchored || body.includes("/") ? "^" : "^(?:.*/)?";
  return new RegExp(`${prefix}${glob}${dirOnly ? "/.*" : "(?:/.*)?"}$`);
}

/** The owners of `path` in a CODEOWNERS text. GitHub semantics: the last matching rule wins. */
export function codeownersFor(path: string, text: string): string[] {
  const rules = text
    .split(/\r?\n/)
    .map((line) => line.replace(/#.*/, "").trim())
    .filter(Boolean)
    .map((line) => line.split(/\s+/));
  const match = rules.filter(([pattern]) => patternToRegex(pattern ?? "").test(path)).pop();
  return match ? match.slice(1) : [];
}

/** Stage event + role table + CODEOWNERS in, the route out. A rework event is routed by its classification, not its stage. */
export function route(event: StageEvent, roles: Roles, codeownersText: string): Route {
  const rework = event.transition === "rework";
  const entry = rework
    ? roles.rework[event.classification ?? ""]
    : roles.stages[event.stage];
  if (!entry) {
    throw new Error(
      `no route for stage=${event.stage} classification=${String(event.classification)}`,
    );
  }
  const target: Target | null = event.pr
    ? { kind: "pr", number: event.pr }
    : event.issue
      ? { kind: "issue", number: event.issue }
      : null;
  const owners =
    target?.kind === "pr" && event.artifact
      ? codeownersFor(event.artifact, codeownersText)
      : [];
  // GitHub refuses a review request to the author, so the actor is never a reviewer.
  const handles = owners
    .map((owner) => owner.replace(/^@/, ""))
    .filter((handle) => handle !== event.actor);
  return {
    correlation_key: event.correlation_key,
    stage: event.stage,
    transition: event.transition,
    classification: rework ? (event.classification ?? null) : null,
    artifact: event.artifact ?? null,
    next: entry.next,
    notify: entry.notify,
    surface: entry.surface,
    project_status: entry.project_status,
    escalated_to:
      rework && event.classification === "spec-scope" ? `@${entry.notify}` : null,
    target,
    assignees: target ? [entry.notify] : [],
    reviewers: handles.filter((handle) => !handle.includes("/")),
    team_reviewers: handles
      .filter((handle) => handle.includes("/"))
      .map((handle) => handle.split("/")[1] ?? ""),
  };
}

const sameSet = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((x) => b.includes(x));

/** The writes the route requires, exactly once each. Anything else is rejected. */
export function expectedTypes(r: Route): string[] {
  if (!r.target) return ["noop"];
  const hasReviewers =
    r.target.kind === "pr" &&
    (r.reviewers.length > 0 || r.team_reviewers.length > 0);
  return [
    "assign_to_user",
    "update_project",
    "add_comment",
    ...(hasReviewers ? ["add_reviewer"] : []),
  ];
}

function checkAssign(item: AgentItem, r: Route, n: number): string | null {
  const who = [item.assignee, ...(item.assignees ?? [])].filter(
    (login): login is string => Boolean(login),
  );
  if (Number(item.issue_number) !== n) {
    return `assign_to_user: issue_number ${String(item.issue_number)} != ${n}`;
  }
  return sameSet(who, r.assignees)
    ? null
    : `assign_to_user: ${who.join(",")} != ${r.assignees.join(",")}`;
}

function checkReviewer(item: AgentItem, r: Route, n: number): string | null {
  if (r.target?.kind !== "pr") return "add_reviewer: target is not a pull request";
  if (Number(item.pull_request_number) !== n) {
    return `add_reviewer: pull_request_number != ${n}`;
  }
  const ok =
    sameSet(item.reviewers ?? [], r.reviewers) &&
    sameSet(item.team_reviewers ?? [], r.team_reviewers);
  return ok ? null : "add_reviewer: reviewers differ from the CODEOWNERS route";
}

function checkProject(item: AgentItem, r: Route, n: number): string | null {
  const status = item.fields?.Status ?? item.fields?.status;
  if (Number(item.content_number) !== n) {
    return `update_project: content_number != ${n}`;
  }
  return status === r.project_status
    ? null
    : `update_project: status ${String(status)} != ${r.project_status}`;
}

function checkComment(item: AgentItem, r: Route, n: number): string | null {
  const num = Number(item.item_number ?? item.pr_number ?? item.pr);
  if (num !== n) return `add_comment: item_number ${num} != ${n}`;
  const keyLine = `correlation_key: ${r.correlation_key}`;
  const body = String(item.body);
  if (!body.includes(keyLine)) return "add_comment: body lacks the correlation key line";
  const allowed = [r.notify, r.escalated_to?.replace(/^@/, "")].filter(Boolean);
  const stray = [...body.matchAll(/@([\w-]+(?:\/[\w-]+)?)/g)]
    .map((match) => match[1] ?? "")
    .filter((handle) => !allowed.includes(handle));
  return stray.length
    ? `add_comment: mentions ${stray.join(", ")}, who are not routed`
    : null;
}

function checkItem(item: AgentItem, r: Route): string | null {
  const type = String(item.type).replace(/-/g, "_");
  if (!r.target) {
    return type === "noop" ? null : `${type}: route has no target, only noop is allowed`;
  }
  if (INFO_TYPES.has(type)) {
    return `${type}: route has a target, so the writes are required`;
  }
  const n = r.target.number;
  if (type === "assign_to_user") return checkAssign(item, r, n);
  if (type === "add_reviewer") return checkReviewer(item, r, n);
  if (type === "update_project") return checkProject(item, r, n);
  if (type === "add_comment") return checkComment(item, r, n);
  return `${type}: not a funnel output`;
}

/**
 * The guard, `route.mjs --check`: what is wrong with an agent's proposal, one line per mismatch, none when it is the route.
 * The real script prints each as `route mismatch: <line>` and exits 1 when there is any, so the safe-outputs job fails and
 * nothing is written.
 */
export function check(r: Route, agentOutput: AgentOutput): string[] {
  const items = agentOutput.items ?? [];
  const types = items.map((item) => String(item.type).replace(/-/g, "_"));
  const counts = expectedTypes(r).flatMap((type) => {
    const n = types.filter((x) => x === type).length;
    return n === 1 ? [] : [`${type}: expected exactly 1, got ${n}`];
  });
  return [
    ...counts,
    ...items.map((item) => checkItem(item, r)).filter((line): line is string => line !== null),
  ];
}
