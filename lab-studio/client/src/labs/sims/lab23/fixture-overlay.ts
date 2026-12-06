/**
 * The overlay that Lab 23's declare-then-place map and its break-it drill work on, projected from
 * labs/fixtures/lab23/overlays/contoso-stages.yml and held to that file by lab23-fixture-parity.test.ts. It keeps only what the
 * three stage checks read: the overlay's id and the workflow it extends, and for each edit the operation, the anchor, the id
 * of the step it inserts and, for a gate, its `on_reject`. This is data only. Nothing in the client reads a file at run time.
 */

export type Operation = "insert_before" | "insert_after";

export interface OverlayEdit {
  readonly operation: Operation;
  readonly anchor: string;
  /** The id of the step this edit inserts. */
  readonly stepId: string;
  /** A gate's `on_reject`. A command step has none. */
  readonly onReject: string | null;
}

export interface Overlay {
  readonly id: string;
  readonly extends: string;
  /** The edits in authoring order. Spec Kit counts them from 0 in its messages: "Edit 1" is the second. */
  readonly edits: readonly OverlayEdit[];
}

/** The overlay file's name, which the lab and the fixture both call contoso-stages.yml. */
export const OVERLAY_FILE_NAME = "contoso-stages.yml";

export const FIXTURE_OVERLAY: Overlay = {
  id: "contoso-stages",
  extends: "speckit",
  edits: [
    { operation: "insert_before", anchor: "specify", stepId: "epic", onReject: null },
    { operation: "insert_before", anchor: "specify", stepId: "review-epic", onReject: "retry" },
    { operation: "insert_after", anchor: "implement", stepId: "qa-review", onReject: null },
    { operation: "insert_after", anchor: "implement", stepId: "review-qa", onReject: "retry" },
  ],
};
