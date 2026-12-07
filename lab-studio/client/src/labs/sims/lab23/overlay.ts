import { STEPS, WORKFLOW_ID } from "./fixture.js";
import type { Operation, Overlay } from "./fixture-overlay.js";

/**
 * What each of the three commands that take an overlay finds wrong with it, as pure functions. The lab's validation matrix
 * (labs/lab23.md section 23.8, caveat 5) says which stage catches what, and each check here reads only its own stage's part
 * of the overlay, so a mistake shows up at the stage that looks for it and passes the ones that do not:
 *
 *   overlay add       the manifest's shape: the overlay's id and the workflow it extends
 *   workflow resolve  the anchors: each one must name a step of the base workflow
 *   workflow run      the step config: a gate's on_reject
 *
 * Where the lab quotes Spec Kit's message the output is that text. Where it states a rule and quotes no message (a dot in an
 * overlay id), the wording is this rehearsal's own and the result says so in `note`.
 */

export type Stage = "add" | "resolve" | "run";

export interface StageResult {
  readonly stage: Stage;
  readonly ok: boolean;
  /** One word for the stage's verdict: passed, accepted or refused. */
  readonly headline: string;
  /** What the stage prints: the one-line result, or what failed. */
  readonly output: readonly string[];
  /** Said under the output when its wording is the rehearsal's own, not Spec Kit's. */
  readonly note: string | null;
}

/** The six steps of the base speckit workflow, in order: what an overlay's anchors may name. */
export const BASE_STEP_IDS: readonly string[] = STEPS.filter((step) => step.layer === "base").map((step) => step.id);

/** `on_reject` accepts exactly these three values (labs/lab23.md section 23.5). */
export const ON_REJECT_VALUES: readonly string[] = ["abort", "skip", "retry"];

/** `id` and `extends` take lowercase letters, digits and hyphens only (labs/lab23.md section 23.4). */
const SLUG = /^[a-z0-9-]+$/;
const ORDINALS = ["first", "second", "third", "fourth", "fifth", "sixth"];

/** Every step of the overlaid workflow, in the order `specify workflow resolve` lists them: base steps with the edits around them. */
export function resolveOrder(overlay: Overlay): string[] {
  const around = (anchor: string, operation: Operation): string[] =>
    overlay.edits
      .filter((edit) => edit.anchor === anchor && edit.operation === operation)
      .map((edit) => edit.stepId);
  return BASE_STEP_IDS.flatMap((id) => [...around(id, "insert_before"), id, ...around(id, "insert_after")]);
}

const slugProblem = (subject: string, value: string): string[] =>
  SLUG.test(value) ? [] : [`Error: ${subject} '${value}' is not valid: it takes lowercase letters, digits and hyphens only.`];

/** `specify workflow overlay add`: the manifest's shape. It never looks at an anchor or an on_reject. */
export function checkAdd(overlay: Overlay): StageResult {
  const problems = [...slugProblem("overlay id", overlay.id), ...slugProblem("overlay 'extends' value", overlay.extends)];
  if (problems.length > 0) {
    return {
      stage: "add",
      ok: false,
      headline: "refused",
      output: problems,
      note: "The lab says a dot in an id is rejected but does not quote Spec Kit's message, so this wording is the rehearsal's own.",
    };
  }
  return {
    stage: "add",
    ok: true,
    headline: "passed",
    output: [
      `Added overlay '${overlay.id}' (simulated): its manifest shape is valid.`,
      "Add checks shape only. It does not look at anchors or on_reject.",
    ],
    note: null,
  };
}

/** The indexes of the edits whose anchor is not a step of the base workflow. */
const badAnchors = (overlay: Overlay): number[] =>
  overlay.edits.flatMap((edit, index) => (BASE_STEP_IDS.includes(edit.anchor) ? [] : [index]));

/** `specify workflow resolve`: the anchors. It never looks at an id or an on_reject. */
export function checkResolve(overlay: Overlay): StageResult {
  const bad = badAnchors(overlay);
  const [first] = bad;
  if (first !== undefined) {
    return {
      stage: "resolve",
      ok: false,
      headline: "refused",
      output: [
        `Error: Overlay '${overlay.id}' has invalid edits:`,
        ...bad.map((index) => `  - Edit ${index}: anchor '${overlay.edits[index]?.anchor ?? ""}' does not match any base step id.`),
        `Edit numbers count from 0: Edit ${first} is the ${ORDINALS[first] ?? `number ${first + 1}`} edit.`,
      ],
      note: null,
    };
  }
  const order = resolveOrder(overlay);
  return {
    stage: "resolve",
    ok: true,
    headline: "passed",
    output: [
      `✓ Resolved ${WORKFLOW_ID}: ${order.length} steps, ${overlay.edits.length} from project:${overlay.id}.`,
      order.join(" → "),
      "Resolve checks anchors only. It does not look at on_reject.",
    ],
    note: null,
  };
}

/** The `on_reject` values outside the three Spec Kit accepts, each once, in file order. */
const badOnReject = (overlay: Overlay): string[] => [
  ...new Set(
    overlay.edits.flatMap((edit) =>
      edit.onReject !== null && !ON_REJECT_VALUES.includes(edit.onReject) ? [edit.onReject] : [],
    ),
  ),
];

/**
 * `specify workflow run`: the step config, which is where a bad on_reject is finally refused. It never looks at an id or an
 * anchor. A refused run writes no run state, and an accepted one starts nothing here: the runner is where a run is rehearsed.
 */
export function checkRun(overlay: Overlay): StageResult {
  const bad = badOnReject(overlay);
  if (bad.length > 0) {
    return {
      stage: "run",
      ok: false,
      headline: "refused",
      output: [
        `Error: overlay '${overlay.id}': 'on_reject' must be 'abort', 'skip', or 'retry' (found '${bad.join("', '")}').`,
        "No run state was written.",
      ],
      note: null,
    };
  }
  return {
    stage: "run",
    ok: true,
    headline: "accepted",
    output: [
      "Accepted: every gate's on_reject is abort, skip or retry.",
      `A real run would start at ${resolveOrder(overlay)[0] ?? "the first step"}. This drill starts none: the runner is where a run is rehearsed.`,
    ],
    note: null,
  };
}

const CHECKS: Readonly<Record<Stage, (overlay: Overlay) => StageResult>> = {
  add: checkAdd,
  resolve: checkResolve,
  run: checkRun,
};

/** The stage's check on the overlay. */
export const checkStage = (stage: Stage, overlay: Overlay): StageResult => CHECKS[stage](overlay);
