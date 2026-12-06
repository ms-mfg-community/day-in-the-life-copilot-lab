import { nextFocusIndex } from "../../diagram-logic.js";

/**
 * The keyboard of the declare-then-place map, as pure functions. The steps are one stop in the Tab order, so Tab only has to get
 * into the list and out again however many steps it has, and the arrow keys move between them.
 */

/**
 * Which step is the list's one stop in the Tab order: the one that last had focus, else the selected one, else the first. An id
 * that is no longer a step is passed over, so the list has a stop for as long as it has a step.
 */
export function tabStopId(
  ids: readonly string[],
  focused: string | null,
  selected: string | null,
): string | undefined {
  const isStep = (id: string | null): id is string => id !== null && ids.includes(id);
  if (isStep(focused)) return focused;
  if (isStep(selected)) return selected;
  return ids[0];
}

/**
 * The step that focus moves to when `key` is pressed on `current`: Up and Down step by one and stop at the ends, Home and End
 * jump to them. Null when the key is not one the list uses, or when it would not move anywhere.
 */
export function stepAfterKey(ids: readonly string[], current: string, key: string): string | null {
  const next = nextFocusIndex(ids.indexOf(current), ids.length, key, true);
  const target = next === null ? undefined : ids[next];
  return target !== undefined && target !== current ? target : null;
}
