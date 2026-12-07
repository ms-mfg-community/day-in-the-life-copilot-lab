import { caseById, configOf, type CaseId, type TrialCase } from "./fixture";
import type { GraderResult } from "./issued-rule";
import { cutIndex, deliveredEvents, isBroken, judge, STOCK, type Variant } from "./replay";

/**
 * The replay player's state machine, as a pure reducer. The learner delivers a trial's events one at a time to the issued-call
 * rule, may cut the trial before its first tool_result or make the grader require completion, and may reset both. The verdict is
 * only ever read once the trial has ended, because a rule that asks for something (a required agent) is judged missing only
 * when nothing more can arrive.
 *
 * It also keeps the one fact the step's completion needs: whether the learner has seen the trial pass, then caused a fail, then
 * restored the pass. `milestone` moves along that path on one trial: choosing another trial drops both what-ifs, so it starts the
 * path over (a break the learner never put right must not be "restored" by another trial's pass), and once restored it stays so.
 */

export type Milestone = "start" | "saw-pass" | "saw-fail" | "restored";

export interface ReplayState {
  caseId: CaseId;
  /** How many events of the trial have been delivered to the rule. */
  delivered: number;
  /** Cut before result: the trial stops where its first tool_result would arrive. */
  cut: boolean;
  /** Require completion: a tool_call counts only once its tool_result has arrived. */
  requireCompletion: boolean;
  milestone: Milestone;
}

export const initialReplay: ReplayState = { caseId: "recorded", delivered: 0, cut: false, requireCompletion: false, milestone: "start" };

export type ReplayAction =
  | { type: "step"; delta: 1 | -1 }
  | { type: "to"; at: "start" | "end" }
  | { type: "case"; id: CaseId }
  | { type: "cut" }
  | { type: "require" }
  | { type: "reset" };

export const variantOf = (state: ReplayState): Variant => ({ cut: state.cut, requireCompletion: state.requireCompletion });

export const trialOf = (state: ReplayState): TrialCase => caseById(state.caseId);

/** How many events the trial delivers in all, with or without its cut. */
export const totalOf = (state: ReplayState): number => deliveredEvents(trialOf(state).events, variantOf(state)).length;

/** The trial has delivered every event it is going to, so the rule can judge what is still missing. */
export const hasEnded = (state: ReplayState): boolean => state.delivered > 0 && state.delivered >= totalOf(state);

/** Whether the trial has a tool_result to cut before. */
export const canCut = (state: ReplayState): boolean => cutIndex(trialOf(state).events) !== -1;

/** The rule's verdict on the whole trial, or null while it is still running. */
export function verdictOf(state: ReplayState): GraderResult | null {
  if (!hasEnded(state)) return null;
  const variant = variantOf(state);
  return judge(deliveredEvents(trialOf(state).events, variant), configOf(trialOf(state)), variant);
}

/** What the stock rule makes of the whole, uncut trial: whether a fail seen later was the learner's doing. */
export const baselinePasses = (state: ReplayState): boolean => judge(trialOf(state).events, configOf(trialOf(state)), STOCK).passed;

const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value));

function toggleCut(state: ReplayState): ReplayState {
  if (!canCut(state)) return state;
  if (state.cut) return { ...state, cut: false };
  const cut = { ...state, cut: true };
  // The trial stops here, so it has ended: the learner is not asked to click through events that will never arrive.
  return { ...cut, delivered: totalOf(cut) };
}

/** The same trial with the stock rule and none of it cut, replayed to its end. */
function restored(state: ReplayState): ReplayState {
  const plain = { ...state, cut: false, requireCompletion: false };
  return { ...plain, delivered: totalOf(plain) };
}

/**
 * Choosing another trial drops both what-ifs, so a break the learner had made is gone without their having put it right. The path
 * (the pass seen, the fail caused, the pass put back) is walked on one trial, so it starts over on the next. Only a finished path
 * stays finished.
 */
const leaving = (milestone: Milestone): Milestone => (milestone === "restored" ? milestone : "start");

function same(a: ReplayState, b: ReplayState): boolean {
  return a.caseId === b.caseId && a.delivered === b.delivered && a.cut === b.cut && a.requireCompletion === b.requireCompletion;
}

function apply(state: ReplayState, action: ReplayAction): ReplayState {
  switch (action.type) {
    case "step":
      return { ...state, delivered: clamp(state.delivered + action.delta, 0, totalOf(state)) };
    case "to":
      return { ...state, delivered: action.at === "start" ? 0 : totalOf(state) };
    case "case":
      return action.id === state.caseId
        ? state
        : { ...state, caseId: action.id, delivered: 0, cut: false, requireCompletion: false, milestone: leaving(state.milestone) };
    case "cut":
      return toggleCut(state);
    case "require":
      return { ...state, requireCompletion: !state.requireCompletion };
    case "reset":
      return restored(state);
  }
}

/** Seen the pass, then a fail the learner caused, then the pass again with the break undone: each only once the trial has ended. */
function nextMilestone(previous: Milestone, state: ReplayState): Milestone {
  const verdict = verdictOf(state);
  if (previous === "restored" || verdict === null) return previous;
  const broken = isBroken(variantOf(state));
  if (verdict.passed) {
    if (previous === "start") return "saw-pass";
    return previous === "saw-fail" && !broken ? "restored" : previous;
  }
  return previous === "saw-pass" && broken && baselinePasses(state) ? "saw-fail" : previous;
}

export function replayReducer(state: ReplayState, action: ReplayAction): ReplayState {
  const next = apply(state, action);
  if (same(state, next)) return state;
  return { ...next, milestone: nextMilestone(next.milestone, next) };
}
