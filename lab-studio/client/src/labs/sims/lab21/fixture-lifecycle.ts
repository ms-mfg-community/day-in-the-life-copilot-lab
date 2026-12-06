import { QA_REVIEWER, toolsOf } from "./fixture-roles";

/**
 * A curated projection of how the bundle's primitives load (labs/lab21.md, "Load lifecycle", and the bundle README's "Components and
 * load modes"), and the words the step-through says about each. Bundled at build time; nothing is fetched.
 * lab-studio/server/tests/lab21-load-parity.test.ts reads the lab, the README and the real agent and skill files and fails when this
 * file drifts from them.
 */

/** One row of the lab's "Load lifecycle" table, in the lab's words. */
export interface LoadMode {
  readonly primitive: string;
  readonly mode: string;
  readonly implication: string;
}

export const LOAD_MODES: readonly LoadMode[] = [
  {
    primitive: "Repository/enterprise instructions",
    mode: "Eager preload",
    implication: "Put rules here when they must apply to every relevant turn.",
  },
  {
    primitive: "Skills",
    mode: "Lazy/on-demand, matched from their descriptions",
    implication: "Do not hide non-negotiable policy in an auto-activated skill.",
  },
  {
    primitive: "Agents",
    mode: "Dispatcher-mediated",
    implication: "Select the role explicitly or let a supported client dispatch it.",
  },
];

/** The skill the QA reviewer pairs with, and the tool list the dispatcher gives the reviewer. */
export const QA_SKILL = "qa-review";
export const QA_TOOL_LIST = toolsOf(QA_REVIEWER).join(", ");

/** What each node of the walk says, and its load mode as a short tag. */
export const NODE_COPY = {
  turn: {
    label: "Start turn",
    tag: "eager",
    detail: "Instructions load first, on every relevant turn. Put a rule here when it must always apply.",
  },
  skill: {
    label: "Match a skill",
    tag: "on demand",
    detail: `A skill loads on demand, only when the turn matches its description. ${QA_SKILL} loads when the wording fits.`,
  },
  agent: {
    label: "Dispatch QA",
    tag: "dispatched",
    detail: `The dispatcher selects ${QA_REVIEWER}. Its tools: ${QA_TOOL_LIST}. No edit.`,
  },
} as const;

/** The what-if: does this turn's wording match the QA skill's description? */
export const TURN_COPY = {
  label: "This turn",
  match: "Matches qa-review",
  miss: "Matches no skill",
} as const;

/** What the learner is told for each choice, and the word each node shows beside its tint. */
export const OUTCOME_COPY = {
  match: {
    text: `${QA_SKILL} matches this turn, so it loads on demand, and QA runs with its own tools only.`,
    turn: "loaded",
    skill: `${QA_SKILL} loaded`,
  },
  miss: {
    text: `No skill matches this turn, so ${QA_SKILL} never loads and a mandatory rule kept only there is skipped. Keep it in instructions.`,
    turn: "loaded",
    skill: "not loaded",
  },
} as const;
