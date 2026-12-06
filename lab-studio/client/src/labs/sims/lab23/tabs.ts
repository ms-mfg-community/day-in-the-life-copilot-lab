import { nextFocusIndex } from "../../diagram-logic.js";

/**
 * The two tabs beside the runner (spec B2): the runner itself, and the isolated "Try a broken overlay" drill. A tablist is
 * one stop in the Tab order and moves with the arrow keys, Home and End, which is all this decides.
 */

export type TabId = "run" | "drill";

export const TABS: readonly { readonly id: TabId; readonly label: string }[] = [
  { id: "run", label: "Run the workflow" },
  { id: "drill", label: "Try a broken overlay" },
];

/**
 * The tab that keyboard focus and selection move to when `key` is pressed on `current`: Left and Right step by one and stop at
 * the ends, Home and End jump to them. Null when the key is not one the tablist uses, or when it would not move anywhere.
 */
export function tabAfterKey(current: TabId, key: string): TabId | null {
  const at = TABS.findIndex((tab) => tab.id === current);
  const next = nextFocusIndex(at, TABS.length, key);
  const target = next === null ? undefined : TABS[next];
  return target !== undefined && target.id !== current ? target.id : null;
}
