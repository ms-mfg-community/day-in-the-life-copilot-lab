import {
  checkPosted,
  count,
  markersOf,
  proseOf,
  type ApprovalRecord,
  type CountResult,
  type Found,
  type Posted,
} from "./approvals-logic";
import type { ApprovalsAction, ApprovalsState } from "./approvals-state";
import { PR_SNAPSHOT } from "./fixture-approvals";
import { ROLES, nameOf } from "./fixture-roles";

/**
 * What the approvals timeline shows, as plain data derived from its state: the Issue #101 and PR #42 items oldest first, each with only
 * what GitHub says about it, its marker body apart from that, and, once the learner has tried it or counted the seed, why it counted or
 * did not. Every row's reason is the counter's own. The component draws this and decides nothing.
 */

/** Why one row counted, or why it did not. A record is numbered by its place in the list of records on file. */
export interface Verdict {
  tone: "ok" | "bad";
  tag: string;
  text: string;
}

export interface RowView {
  id: number;
  kind: "comment" | "review";
  /** What GitHub says, and nobody can edit: the author, the review's state and the time. */
  author: string;
  state: string | undefined;
  at: string;
  /** What the poster wrote: the words, then the marker. Only a claim. */
  body: string;
  verdict: Verdict | undefined;
}

export interface GroupView {
  /** "Issue #101" or "PR #42": where the items were posted. */
  heading: string;
  rows: readonly RowView[];
}

export interface RecordRow {
  gate: string;
  verdict: string;
  approver: string;
  /** `comment` or `pr-review`: the platform's word for where it was posted. */
  source: string;
}

export interface SummaryView {
  records: number;
  invalid: number;
  approve: number;
  reject: number;
  escalated: number;
  /** "1 of 2": the rework rounds used, and the cap. */
  round: string;
}

export interface ApprovalsView {
  groups: readonly GroupView[];
  /** How many records are on file. Trying a marker never adds one, so it stays 0 until the seed is counted. */
  recordsOnFile: number;
  records: readonly RecordRow[];
  summary: SummaryView | undefined;
}

type Item = Posted & { id: number; at: string };

/** Every comment and review in the snapshot, oldest first by the platform's own timestamps. */
const ITEMS: readonly Item[] = [
  ...(PR_SNAPSHOT.comments ?? []).map((item): Item => ({ kind: "comment", item, id: item.id, at: item.created_at })),
  ...(PR_SNAPSHOT.reviews ?? []).map((item): Item => ({ kind: "review", item, id: item.id, at: item.submitted_at })),
].sort((a, b) => a.at.localeCompare(b.at));

const SEEDED: CountResult = count(PR_SNAPSHOT, ROLES);

/** "Issue #101" or "PR #42", read from the item's own URL. */
function headingOf(item: Item): string {
  const where = /\/(issues|pull)\/(\d+)#/.exec(item.item.html_url);
  return `${where?.[1] === "pull" ? "PR" : "Issue"} #${where?.[2] ?? "?"}`;
}

const authorOf = (item: Item): string => item.item.user?.login ?? "unknown";

/** The three kinds of mismatch the lab names, and a plain "not counted" for any other reason the counter has. */
export function tagOf(reason: string): string {
  if (/^approver .* is not the author /.test(reason)) return "Author mismatch";
  if (/^review state .* contradicts /.test(reason)) return "Verdict/state mismatch";
  if (/ does not own /.test(reason)) return "Not the gate owner";
  return "Not counted";
}

function pretty(text: string): string {
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}

/** What the poster wrote: the words, then each marker spread over lines so its claims can be read one by one. */
function bodyOf(item: Item): string {
  const markers = markersOf(item.item.body).map((text) => `<!-- contoso-approval ${pretty(text)} -->`);
  return [proseOf(item.item.body), ...markers].filter(Boolean).join("\n\n");
}

const sameRecord = (a: ApprovalRecord, b: ApprovalRecord): boolean =>
  [a.at, a.gate, a.verdict, a.approver, a.source].join("|") === [b.at, b.gate, b.verdict, b.approver, b.source].join("|");

/** What the counter says about one item on its own, as a verdict; the first marker in the body is the one a row speaks for. */
function verdictOf(item: Item, numbered: boolean): Verdict | undefined {
  const [found] = checkPosted(item, ROLES) as [Found | undefined];
  if (!found) return undefined;
  if ("invalid" in found) {
    return { tone: "bad", tag: tagOf(found.invalid.reason), text: `${found.invalid.reason}. No record.` };
  }
  if (!numbered) return undefined;
  const at = SEEDED.records.findIndex((record) => sameRecord(record, found.record));
  return at < 0
    ? { tone: "bad", tag: "Duplicate", text: "The same decision is already on file. No record." }
    : { tone: "ok", tag: `Record ${at + 1}`, text: "" };
}

function rowOf(item: Item, state: ApprovalsState): RowView {
  const shown = state.counted || state.tried.includes(item.id);
  return {
    id: item.id,
    kind: item.kind,
    author: authorOf(item),
    state: item.kind === "review" ? item.item.state : undefined,
    at: item.at,
    body: bodyOf(item),
    verdict: shown ? verdictOf(item, state.counted) : undefined,
  };
}

/** Everything the timeline draws, from its state. */
export function viewOf(state: ApprovalsState): ApprovalsView {
  const headings = [...new Set(ITEMS.map(headingOf))];
  const result = state.counted ? SEEDED : undefined;
  return {
    groups: headings.map((heading) => ({
      heading,
      rows: ITEMS.filter((item) => headingOf(item) === heading).map((item) => rowOf(item, state)),
    })),
    recordsOnFile: result?.records.length ?? 0,
    records: (result?.records ?? []).map(({ gate, verdict, approver, source }) => ({ gate, verdict, approver, source })),
    summary: result && {
      records: result.records.length,
      invalid: result.invalid.length,
      approve: result.counts.approve,
      reject: result.counts.reject,
      escalated: result.counts.escalated,
      round: `${result.rework_rounds} of ${result.max_rework_rounds}`,
    },
  };
}

/** "Dana's marker", "Casey's APPROVED review": how the learner names the item they tried. */
function labelOf(item: Item): string {
  const what = item.kind === "comment" ? "marker" : `${item.item.state} review`;
  return `${nameOf(authorOf(item))}'s ${what}`;
}

/** The sentence the polite live region says after an action: the outcome, and that a try adds no record. */
export function messageFor(action: ApprovalsAction, _state: ApprovalsState): string {
  if (action.type === "count") {
    const r = SEEDED;
    return (
      `Counted the complete seed: ${r.records.length} records, ${r.invalid.length} invalid. ` +
      `Approve ${r.counts.approve}, reject ${r.counts.reject}, escalated ${r.counts.escalated}. ` +
      `Rework round ${r.rework_rounds} of ${r.max_rework_rounds}.`
    );
  }
  const item = ITEMS.find((candidate) => candidate.id === action.id);
  const verdict = item && verdictOf(item, false);
  if (!item || !verdict) return "";
  return `${labelOf(item)} is not counted. ${verdict.tag}: ${verdict.text.replace(/\. No record\.$/, "")}. No record added.`;
}
