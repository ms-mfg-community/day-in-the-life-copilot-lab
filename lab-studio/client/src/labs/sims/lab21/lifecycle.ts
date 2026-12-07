import type { FlowNode, FlowOutcome, FlowToggle, FlowValues } from "../../kit";
import { NODE_COPY, OUTCOME_COPY, TURN_COPY } from "./fixture-lifecycle";

/**
 * The load-lifecycle step-through's decisions, as pure data and one pure function. The kit's FlowStepper draws them: three nodes the
 * learner walks (Start turn lights the eager instructions, Match a skill reveals qa-review on demand, Dispatch QA reveals its tool
 * list) and one what-if, whether this turn's wording matches the skill's description. An unmatched turn never loads the skill, which
 * is the lab's reason mandatory rules do not belong only in a skill.
 */

type NodeId = keyof typeof NODE_COPY;

/** The walk's order, by node id. */
export const LIFECYCLE_ORDER: readonly NodeId[] = ["turn", "skill", "agent"];

export function lifecycleNodes(): FlowNode[] {
  return LIFECYCLE_ORDER.map((id) => ({
    id,
    label: NODE_COPY[id].label,
    tag: NODE_COPY[id].tag,
    detail: NODE_COPY[id].detail,
  }));
}

/** One labelled choice, exactly one pressed, starting on a match. */
export const TURN_TOGGLE: FlowToggle = {
  id: "prompt",
  label: TURN_COPY.label,
  initial: "match",
  choices: [
    { value: "match", label: TURN_COPY.match },
    { value: "miss", label: TURN_COPY.miss },
  ],
};

/** The toggle's value in, the sentence and each node's word and tint out. Any value but "miss" is a match. */
export function lifecycleOutcome(values: FlowValues): FlowOutcome {
  const copy = values[TURN_TOGGLE.id] === "miss" ? OUTCOME_COPY.miss : OUTCOME_COPY.match;
  const missed = copy === OUTCOME_COPY.miss;
  return {
    text: copy.text,
    nodes: {
      turn: { tone: "allowed", tag: copy.turn },
      skill: { tone: missed ? "refused" : "allowed", tag: copy.skill },
    },
  };
}
