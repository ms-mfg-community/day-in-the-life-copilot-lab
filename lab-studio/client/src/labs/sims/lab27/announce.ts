import { caseById } from "./fixture";
import type { ReplayAction, ReplayState } from "./replay-state";
import { viewOf, type ReplayView } from "./replay-view";

/**
 * What the polite live region says after an action, so a learner who cannot see the player hears the same story: which event they
 * are on and what the rule did with it, what a what-if changed, and the verdict once the trial has ended. Plain text from the same
 * view the component draws, so the two cannot disagree.
 */

const verdictSentence = (view: ReplayView): string => {
  const { verdict } = view;
  if (verdict.state === "pending") return "Not judged yet.";
  return `${verdict.headline}, ${verdict.score}.${verdict.note ? ` ${verdict.note}` : ""}`;
};

function eventSentence(view: ReplayView): string {
  if (view.delivered === 0) return "Back at the start: no events delivered.";
  const row = view.rows[view.delivered - 1];
  if (!row) return "";
  const head = `Event ${view.delivered} of ${view.total}: ${row.type}, ${row.tag}.`;
  const chain = `${view.chain.links.map((link) => link.text).join(" to ")}.`;
  const why = row.tone === "ignored" || row.tone === "waiting" || row.tone === "trip" ? view.chain.caption : chain;
  const ended = view.verdict.state === "pending" ? "" : ` Trial over. ${verdictSentence(view)}`;
  return `${head} ${why}${ended}`.replace(/\s+/g, " ").trim();
}

/** The sentence to announce after `action` took the player to `next`. */
export function announcementFor(action: ReplayAction, next: ReplayState): string {
  const view = viewOf(next);
  switch (action.type) {
    case "step":
    case "to":
      return eventSentence(view);
    case "case":
      return `${caseById(next.caseId).label}. ${view.total} events. Step to deliver the first.`;
    case "cut":
      return next.cut
        ? `Cut before the tool_result: the trial ends after event ${view.total}. ${verdictSentence(view)}`
        : `The trial is whole again: ${view.total} events. ${verdictSentence(view)}`;
    case "require":
      return next.requireCompletion
        ? `Completion required: a call counts only after its tool_result. ${verdictSentence(view)}`
        : `Completion no longer required. ${verdictSentence(view)}`;
    case "reset":
      return `Reset: the stock rule and the whole trial are back. ${verdictSentence(view)}`;
  }
}
