import type { Roles } from "./route";

/**
 * The Lab 24 approvals counter, ported to TypeScript from labs/fixtures/lab24/scripts/approvals.mjs (lines 32-90) so the browser can run
 * it: which markers in PR reviews and comments count as a decision of record, which are thrown out and why, the same decision posted
 * twice, and the cap on rework rounds. The decisions and the messages are the script's own. lab24-approvals-parity.test.ts imports the
 * real script as the oracle and fails if the two ever disagree.
 *
 * Pure: no file, no clock, no network. The author, the review state and the time are the platform's; a marker is only a claim.
 */

export interface GitHubUser {
  login: string;
  type?: string;
}

/** One issue or PR conversation comment, as the GitHub API returns it. */
export interface IssueComment {
  id: number;
  html_url: string;
  user?: GitHubUser;
  created_at: string;
  body: string;
}

/** One PR review, as the GitHub API returns it. Its state is the platform's, set by the button the reviewer pressed. */
export interface PrReview {
  id: number;
  html_url: string;
  user?: GitHubUser;
  state: string;
  submitted_at: string;
  body: string;
}

/** `{comments, reviews}`: what `approvals.mjs --count` reads. */
export interface PrSnapshot {
  comments?: readonly IssueComment[];
  reviews?: readonly PrReview[];
}

/** A marker's JSON, before anything has checked it: whatever the poster chose to write. */
export type Claim = Readonly<Record<string, unknown>>;

export type Source = "comment" | "pr-review";

/** One decision of record: the shape Lab 25 joins on. `source` and `at` are the platform's, never the marker's. */
export interface ApprovalRecord {
  correlation_key: string;
  gate: string;
  run_id: string;
  verdict: string;
  approver: string;
  artifact_sha: string | null;
  source: Source;
  at: string;
  escalated_to?: string;
}

/** A marker that was thrown out, with the script's own reason. A marker that is not JSON has no key to report. */
export interface InvalidMarker {
  author: string | undefined;
  correlation_key?: unknown;
  reason: string;
}

export type Found = { record: ApprovalRecord } | { invalid: InvalidMarker };

export interface Counts {
  approve: number;
  reject: number;
  escalated: number;
}

export interface CountResult {
  records: readonly ApprovalRecord[];
  invalid: readonly InvalidMarker[];
  counts: Counts;
  rework_rounds: number;
  max_rework_rounds: number;
  round_cap_reached: boolean;
}

/** One thing a person posted: a comment, or a PR review. */
export type Posted = { kind: "comment"; item: IssueComment } | { kind: "review"; item: PrReview };

type Gates = Readonly<Record<string, string>>;
type Rules = Pick<Roles, "gates" | "max_rework_rounds">;

const MARKER = /<!--\s*contoso-approval\s+(\{[\s\S]*?\})\s*-->/g;
const GATE_STAGE: Readonly<Record<string, string>> = {
  "review-epic": "epic",
  "review-spec": "feature-spec",
  "review-plan": "plan",
  "review-tasks": "story-tasks",
  "review-qa": "qa-review",
};
const REVIEW_VERDICT: Readonly<Record<string, string>> = { APPROVED: "approve", CHANGES_REQUESTED: "reject" };
const SHA = /^[0-9a-f]{40}$/;
const KEY = /^[0-9]{3}-[a-z0-9-]+\/[a-z-]+\/(-|T\d{3})\/[0-9a-f]{8}$/;

/** What is wrong with one marker, in the script's order and words, or null when it is sound. `review` is set for a PR review only. */
function problem(
  rec: Claim,
  author: string | undefined,
  gates: Gates,
  review: Pick<PrReview, "state"> | undefined,
): string | null {
  if (!KEY.test(String(rec.correlation_key ?? ""))) return "correlation_key does not match the Lab 25 key contract";
  const [feature, stage, task, run, extra] = String(rec.correlation_key).split("/");
  const gate = String(rec.gate);
  if (!GATE_STAGE[gate]) return `unknown gate ${gate}`;
  if (!feature || stage !== GATE_STAGE[gate] || task !== "-" || extra !== undefined) {
    return `correlation_key must be <feature>/${GATE_STAGE[gate]}/-/<run> for ${gate}`;
  }
  if (run !== rec.run_id) return `run_id ${String(rec.run_id)} does not match the key`;
  if (rec.verdict !== "approve" && rec.verdict !== "reject") return `verdict ${String(rec.verdict)} is not approve|reject`;
  if (rec.approver !== author) return `approver ${String(rec.approver)} is not the author ${String(author)}`;
  if (gates[gate] !== author) return `${String(author)} does not own ${gate} (owner ${String(gates[gate])})`;
  if (rec.artifact_sha !== null && !SHA.test(String(rec.artifact_sha))) return "artifact_sha is not a git blob SHA";
  if (review && REVIEW_VERDICT[review.state] !== rec.verdict) return `review state ${review.state} contradicts ${rec.verdict}`;
  if (rec.escalated_to !== undefined && !/^@[\w-]+$/.test(String(rec.escalated_to))) return "escalated_to must be @owner";
  return null;
}

/** The JSON text of every marker in a body, before anything checks it. */
export function markersOf(body: string | null | undefined): string[] {
  return [...String(body ?? "").matchAll(MARKER)].map((match) => match[1] ?? "");
}

/** The words around the markers in a body: what the poster said to people, which no check reads. */
export function proseOf(body: string | null | undefined): string {
  return String(body ?? "").replace(MARKER, "").trim();
}

/** Every marker in one body, checked: a decision of record or the reason it was thrown out. Author, source and time are the platform's. */
export function collect(
  body: string | null | undefined,
  author: string | undefined,
  at: string,
  source: Source,
  gates: Gates,
  review?: Pick<PrReview, "state">,
): Found[] {
  return markersOf(body).map((text): Found => {
    let rec: Claim;
    try {
      rec = JSON.parse(text) as Claim;
    } catch {
      return { invalid: { author, reason: "marker is not JSON" } };
    }
    const reason = problem(rec, author, gates, review);
    if (reason) return { invalid: { author, correlation_key: rec.correlation_key ?? null, reason } };
    const { correlation_key, gate, run_id, verdict, approver, artifact_sha, escalated_to } = rec;
    // problem() has just proved each of these is the right kind of value, which the type of a parsed marker cannot say.
    const record = { correlation_key, gate, run_id, verdict, approver, artifact_sha, source, at } as ApprovalRecord;
    return { record: escalated_to ? { ...record, escalated_to: String(escalated_to) } : record };
  });
}

const fromComment = (comment: IssueComment, gates: Gates): Found[] =>
  collect(comment.body, comment.user?.login, comment.created_at, "comment", gates);

const fromReview = (review: PrReview, gates: Gates): Found[] =>
  collect(review.body, review.user?.login, review.submitted_at, "pr-review", gates, review);

/** What one posted item says on its own: what `--count` would make of it, without the rest of the snapshot. */
export function checkPosted(posted: Posted, rules: Pick<Roles, "gates">): Found[] {
  return posted.kind === "comment" ? fromComment(posted.item, rules.gates) : fromReview(posted.item, rules.gates);
}

/**
 * `approvals.mjs --count`: the decisions of record in a snapshot, oldest first by the platform's own timestamps, with each invalid
 * marker's reason. The same decision posted twice (same key, gate, verdict, approver and blob SHA) is one record, the earliest, so a
 * repeat cannot use up a rework round; a distinct valid reject can. The cap is reached once QA has rejected `max_rework_rounds` times.
 */
export function count(input: PrSnapshot, rules: Rules): CountResult {
  const found = [
    ...(input.comments ?? []).flatMap((comment) => fromComment(comment, rules.gates)),
    ...(input.reviews ?? []).flatMap((review) => fromReview(review, rules.gates)),
  ];
  const valid = found
    .flatMap((entry) => ("record" in entry ? [entry.record] : []))
    .sort((a, b) => a.at.localeCompare(b.at));
  const seen = new Set<string>();
  const records = valid.filter((record) => {
    const id = [record.correlation_key, record.gate, record.verdict, record.approver, record.artifact_sha].join("|");
    return seen.has(id) ? false : Boolean(seen.add(id));
  });
  const qaRejects = records.filter((record) => record.gate === "review-qa" && record.verdict === "reject").length;
  return {
    records,
    invalid: found.flatMap((entry) => ("invalid" in entry ? [entry.invalid] : [])),
    counts: {
      approve: records.filter((record) => record.verdict === "approve").length,
      reject: records.filter((record) => record.verdict === "reject").length,
      escalated: records.filter((record) => record.escalated_to).length,
    },
    rework_rounds: qaRejects,
    max_rework_rounds: rules.max_rework_rounds,
    round_cap_reached: qaRejects >= rules.max_rework_rounds,
  };
}
