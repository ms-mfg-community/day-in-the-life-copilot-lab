import { caseById } from "./fixture";
import type { ReplayAction, ReplayState } from "./replay-state";
import { viewOf, type ReplayView } from "./replay-view";

/**
 * What the polite live region says after an action, so a learner who cannot see the player hears the same story: which event they
 * are on and what the rule did with it, what a what-if changed, and the verdict once the trial has ended. It is deliberately short:
 * the explaining sentences are on the page, and this only says where things now stand. Plain text from the same view the component
 * draws, so the two cannot disagree.
 */

/** "PASS, 100%." or "FAIL, 0%: Missing required agent dispatch: code-reviewer.", or "Not judged yet." while the trial runs. */
function verdictSentence(view: ReplayView): string {
  const { verdict } = view;
  if (verdict.state === "pending") return "Not judged yet.";
  return verdict.state === "pass" ? `PASS, ${verdict.score}.` : `FAIL, ${verdict.score}: ${verdict.evidence}.`;
}

/** What to add after "Event 4 of 8: tool_call, match.": what it matched, or why the rule did not credit it. */
function detailOf(view: ReplayView, row: ReplayView["rows"][number]): string {
  if (row.tone === "match" || row.tone === "completes") return `${view.chain.links[1]?.text ?? ""}.`;
  if (row.tone === "ignored") return view.chain.links[1]?.state === "broken" ? view.chain.caption : "";
  return view.chain.caption;
}

function eventSentence(view: ReplayView): string {
  if (view.delivered === 0) return "Back at the start: no events delivered.";
  const row = view.rows[view.delivered - 1];
  if (!row) return "";
  const head = `Event ${view.delivered} of ${view.total}: ${row.type}, ${row.tag}.`;
  const ended = view.verdict.state === "pending" ? "" : ` Trial over. ${verdictSentence(view)}`;
  return `${head} ${detailOf(view, row)}${ended}`.replace(/\s+/g, " ").trim();
}

/** The sentence to announce after `action` took the player to `next`. */
export function announcementFor(action: ReplayAction, next: ReplayState): string {
  const view = viewOf(next);
  switch (action.type) {
    case "step":
    case "to":
      return eventSentence(view);
    case "case":
      return `${caseById(next.caseId).label}. ${view.total} events. Step forward to begin.`;
    case "cut":
      return next.cut
        ? `Cut: the trial ends after event ${view.total}. ${verdictSentence(view)}`
        : `The trial is whole again: ${view.total} events. ${verdictSentence(view)}`;
    case "require":
      return `${next.requireCompletion ? "Completion required." : "Completion no longer required."} ${verdictSentence(view)}`;
    case "reset":
      return `Reset: the stock rule and the whole trial are back. ${verdictSentence(view)}`;
  }
}
