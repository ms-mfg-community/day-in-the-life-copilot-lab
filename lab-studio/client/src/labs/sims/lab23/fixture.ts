/**
 * The overlaid speckit workflow Lab 23's runner rehearses, projected from the lab's own files and held to them by
 * lab23-fixture-parity.test.ts: the base workflow listed in labs/lab23.md section 23.1, the four steps that
 * labs/fixtures/lab23/overlays/contoso-stages.yml inserts, and the command names that
 * labs/fixtures/lab23/contoso-review/extension.yml declares. This is data only. Nothing in the client reads a file at run
 * time, and nothing here is output from a real Spec Kit run.
 */

/** The run the lab captured (labs/lab23.md section 23.7 and its figure), so the rehearsal reads like the real thing. */
export const RUN_ID = "7996baf9";
export const WORKFLOW_ID = "speckit";
/** What `specify workflow resolve` prints beside a step an overlay placed. */
export const OVERLAY_SOURCE = "project:contoso-stages";
/** The `--input spec=...` the lab starts its run with. */
export const RUN_INPUT = "Cap course enrollment at the course capacity";
export const RUN_DIR = `.specify/workflows/runs/${RUN_ID}`;
export const STATE_FILE = `${RUN_DIR}/state.json`;

export type Layer = "base" | "overlay";
export type Choice = "approve" | "reject";
/** `skip` is the third value Spec Kit accepts. Nothing in this workflow uses it, so the runner does not model it. */
export type OnReject = "abort" | "retry";

export interface GateDef {
  /** What the gate asks. The lab does not print the base workflow's own messages, so a base gate has none to show. */
  message: string | null;
  /** The answers on offer: a gate's `options` default to approve and reject (labs/lab23.md section 23.5). */
  answers: readonly Choice[];
  onReject: OnReject;
  /** "declared": the overlay says so. "default": the base lists no policy, so the documented default applies. */
  policy: "declared" | "default";
}

export type StepDef =
  | { id: string; layer: Layer; kind: "command"; command: string }
  | { id: string; layer: Layer; kind: "gate"; gate: GateDef };

/** The base gates list no `on_reject`, so the documented default, `abort`, is what this rehearsal applies to them. */
const BASE_GATE: GateDef = {
  message: null,
  answers: ["approve", "reject"],
  onReject: "abort",
  policy: "default",
};

/** The ten steps of the overlaid workflow, in the order `specify workflow resolve speckit` lists them. */
export const STEPS: readonly StepDef[] = [
  { id: "epic", layer: "overlay", kind: "command", command: "speckit.contoso-review.epic" },
  {
    id: "review-epic",
    layer: "overlay",
    kind: "gate",
    gate: {
      message: "Approve the epic before any spec is written.",
      answers: ["approve", "reject"],
      onReject: "retry",
      policy: "declared",
    },
  },
  { id: "specify", layer: "base", kind: "command", command: "speckit.specify" },
  { id: "review-spec", layer: "base", kind: "gate", gate: BASE_GATE },
  { id: "plan", layer: "base", kind: "command", command: "speckit.plan" },
  { id: "review-plan", layer: "base", kind: "gate", gate: BASE_GATE },
  { id: "tasks", layer: "base", kind: "command", command: "speckit.tasks" },
  { id: "implement", layer: "base", kind: "command", command: "speckit.implement" },
  {
    id: "qa-review",
    layer: "overlay",
    kind: "command",
    command: "speckit.contoso-review.qa-review",
  },
  {
    id: "review-qa",
    layer: "overlay",
    kind: "gate",
    gate: {
      message: "QA verdict: approve to close the feature, reject to send it back.",
      answers: ["approve", "reject"],
      onReject: "retry",
      policy: "declared",
    },
  },
];

export const LAST_INDEX = STEPS.length - 1;

/**
 * The files a run keeps beside state.json (labs/lab23.md section 23.7), for the disclosure under the virtual state. The
 * lab lists them in a directory sketch, and lab23-fixture-parity.test.ts holds these names to that sketch.
 */
export const SIBLING_FILES: readonly { file: string; what: string }[] = [
  { file: "inputs.json", what: "the inputs the run was started with: here, the enrollment-cap sentence." },
  { file: "log.jsonl", what: "an append-only event log." },
  {
    file: "workflow.yml",
    what: "the composed workflow this run started from, so changing an overlay mid-run does not retarget a run already in flight.",
  },
];

/** The step at `index`. The runner keeps its cursor inside the list, so a miss is a bug and not a state to render. */
export function stepAt(index: number): StepDef {
  const step = STEPS[index];
  if (!step) throw new RangeError(`the overlaid workflow has no step at index ${index}`);
  return step;
}
