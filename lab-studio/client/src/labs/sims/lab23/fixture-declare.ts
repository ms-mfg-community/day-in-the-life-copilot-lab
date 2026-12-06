/**
 * What Lab 23's declare-then-place map shows, projected from the lab's own files and held to them by
 * lab23-fixture-parity.test.ts: the extension manifest (labs/fixtures/lab23/contoso-review/extension.yml), the overlay
 * (labs/fixtures/lab23/overlays/contoso-stages.yml) and the base workflow the lab lists in section 23.1. Commands and paths are
 * the ones the lab types. This is data only. Nothing in the client reads a file at run time, and nothing here is output from
 * a real Spec Kit run.
 */

export const EXTENSION_ID = "contoso-review";
/** The commands the manifest declares, in the order it declares them. */
export const COMMAND_NAMES: readonly string[] = ["speckit.contoso-review.epic", "speckit.contoso-review.qa-review"];
/** The shortened name the lab warns about: its middle segment is `contoso`, not the extension id. */
export const SHORT_EPIC_NAME = "speckit.contoso.epic";

/** The install command as labs/lab23.md section 23.3 types it, and the copy it has the learner break (with --force). */
export const EXTENSION_ADD = "specify extension add --dev ../labs/fixtures/lab23/contoso-review";
export const BROKEN_COPY_ADD = "specify extension add --dev /tmp/broken-copy";
export const EXTENSION_LIST = "specify extension list";
export const OVERLAY_ADD = "specify workflow overlay add ../labs/fixtures/lab23/overlays/contoso-stages.yml";
export const RESOLVE_COMMAND = "specify workflow resolve speckit";
/** Where `overlay add` puts the file: under the workflow it extends, not under its own id (labs/lab23.md section 23.4). */
export const OVERLAY_INSTALLED_AT = ".specify/workflows/overlays/speckit/contoso-stages.yml";

export interface ManifestLine {
  /** The line of extension.yml this one is, counted from 1. */
  readonly line: number;
  /** The line exactly as the file writes it. */
  readonly text: string;
}

/** extension.yml trimmed to the lines the namespace rule is about: the id and the two command names. */
export const MANIFEST_EXCERPT: readonly ManifestLine[] = [
  { line: 3, text: "extension:" },
  { line: 4, text: "  id: contoso-review" },
  { line: 17, text: "provides:" },
  { line: 18, text: "  commands:" },
  { line: 19, text: "    - name: speckit.contoso-review.epic" },
  { line: 22, text: "    - name: speckit.contoso-review.qa-review" },
];

/** The line the learner can shorten. */
export const EPIC_NAME_LINE = 19;

/** The manifest's own statement of the rule, extension.yml line 14. */
export const NAMESPACE_RULE = "The middle segment of every command name must equal extension.id.";

export interface NodeFacts {
  /** The lines that define the step, as the fixture or the lab writes them. */
  readonly excerpt: readonly string[];
  /** Why the step sits where it does. */
  readonly why: string;
}

const BASE_STEP = "A step of Spec Kit's base speckit workflow. The overlay leaves it alone.";
const BASE_GATE =
  "A gate in the base workflow. It lists no on_reject, so the documented default, abort, applies: a rejection fails the run.";

/** Each step's excerpt and its reason, by step id. The four overlay steps quote their edit from the overlay, comments left out. */
export const NODE_FACTS: Readonly<Record<string, NodeFacts>> = {
  epic: {
    excerpt: [
      "- insert_before: specify",
      "  step:",
      "    id: epic",
      "    command: speckit.contoso-review.epic",
      '    integration: "{{ inputs.integration }}"',
      "    input:",
      '      args: "{{ inputs.spec }}"',
    ],
    why: "Both front edits anchor on specify, and edits that share an anchor apply in authoring order, so epic comes first.",
  },
  "review-epic": {
    excerpt: [
      "- insert_before: specify",
      "  step:",
      "    id: review-epic",
      "    type: gate",
      '    message: "Approve the epic before any spec is written."',
      "    options: [approve, reject]",
      "    on_reject: retry",
    ],
    why: "Its anchor is specify, not epic. An anchor must name a base step, and epic is inserted by this same overlay: insert_after: epic fails with “Edit 1: anchor 'epic' does not match any base step id.” Authoring order still puts epic first.",
  },
  specify: {
    excerpt: ["- id: specify", "  command: speckit.specify"],
    why: "The anchor for both front edits: epic and review-epic are inserted before it. The overlay never edits it.",
  },
  "review-spec": { excerpt: ["- id: review-spec", "  type: gate"], why: BASE_GATE },
  plan: { excerpt: ["- id: plan", "  command: speckit.plan"], why: BASE_STEP },
  "review-plan": { excerpt: ["- id: review-plan", "  type: gate"], why: BASE_GATE },
  tasks: { excerpt: ["- id: tasks", "  command: speckit.tasks"], why: BASE_STEP },
  implement: {
    excerpt: ["- id: implement", "  command: speckit.implement"],
    why: "The last base step: the workflow ends here with no gate after it. Both rear edits anchor on it.",
  },
  "qa-review": {
    excerpt: [
      "- insert_after: implement",
      "  step:",
      "    id: qa-review",
      "    command: speckit.contoso-review.qa-review",
      '    integration: "{{ inputs.integration }}"',
      "    input:",
      '      args: "{{ inputs.spec }}"',
    ],
    why: "The base workflow ends on implement with no gate, so the QA stage is a genuine addition, anchored on implement.",
  },
  "review-qa": {
    excerpt: [
      "- insert_after: implement",
      "  step:",
      "    id: review-qa",
      "    type: gate",
      '    message: "QA verdict: approve to close the feature, reject to send it back."',
      "    options: [approve, reject]",
      "    on_reject: retry",
    ],
    why: "Also anchored on implement, and applied after qa-review because siblings keep authoring order. Rejecting it parks the run on this gate (on_reject: retry).",
  },
};
