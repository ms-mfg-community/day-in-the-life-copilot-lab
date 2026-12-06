import type { Operation } from "./fixture-overlay.js";

/**
 * The three single-line edits Lab 23's "Try a broken overlay" tab offers, projected from labs/fixtures/lab23/overlays/
 * contoso-stages.yml and held to it by lab23-fixture-parity.test.ts: for each, the line it changes (its number, the fixture's own
 * text and the edited text) and the same change as a patch to the overlay the stage checks read. Each one is a mistake a
 * different stage catches (labs/lab23.md section 23.8, caveat 5). Data only: nothing here reads a file at run time.
 */

export type DrillEditId = "dotted-id" | "anchor-on-epic" | "rework-policy";

/** The change to the overlay model: its id, or one of its edits (counted from 0, as Spec Kit counts them). */
export type DrillPatch =
  | { readonly target: "id"; readonly value: string }
  | {
      readonly target: "edit";
      readonly index: number;
      readonly operation?: Operation;
      readonly anchor?: string;
      readonly onReject?: string;
    };

export interface DrillEdit {
  readonly id: DrillEditId;
  /** The button's label: the edited text, as the lab names the mistake. */
  readonly label: string;
  /** The line of contoso-stages.yml the edit changes, counted from 1. */
  readonly line: number;
  /** That line as the fixture writes it, and as it reads once edited, indentation included. */
  readonly before: string;
  readonly after: string;
  /** Which part of the overlay the line belongs to, in words. */
  readonly about: string;
  readonly patch: DrillPatch;
}

export const DRILL_EDITS: readonly DrillEdit[] = [
  {
    id: "dotted-id",
    label: "id: contoso.stages",
    line: 15,
    before: "id: contoso-stages",
    after: "id: contoso.stages",
    about: "the overlay's id",
    patch: { target: "id", value: "contoso.stages" },
  },
  {
    id: "anchor-on-epic",
    label: "insert_after: epic",
    line: 42,
    before: "  - insert_before: specify",
    after: "  - insert_after: epic",
    about: "edit 1, the review-epic gate",
    patch: { target: "edit", index: 1, operation: "insert_after", anchor: "epic" },
  },
  {
    id: "rework-policy",
    label: "on_reject: rework",
    line: 74,
    before: "      on_reject: retry",
    after: "      on_reject: rework",
    about: "edit 3, the review-qa gate",
    patch: { target: "edit", index: 3, onReject: "rework" },
  },
];
