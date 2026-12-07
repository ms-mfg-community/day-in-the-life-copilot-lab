import { useReducer } from "react";
import { useSim } from "../../kit";
import { ReworkBody } from "./ReworkParts";
import { initialRework, reworkReducer, type ReworkAction } from "./rework-state";
import { messageFor } from "./rework-view";
import "./lab24-controls.css";
import "./rework.css";

/**
 * Lab 24's rework decision: QA rejected T014 because a course at capacity accepted one more student. Project T014 again and nothing is
 * created, because its id is already in an issue title, open or closed. Add T016 and validate it and it is a distinct task that links the old
 * issue and closes it, under the real rework key, with QA's finding in its context; the staged hand-off lands on Dana, in Copilot CLI, with
 * the Rework status, on PR #42. Then resume only asks the gate again and does not run QA, while fresh QA reads the spec, the diff and tasks.md.
 * The drawer holds the alternatives: a scope change, which routes to Blake first, and a second rejection, which a repeat does not count.
 * Everything it decides is the pure state machine in ./rework-state and the rules in ./rework-logic; everything it says is ./rework-view.
 *
 * Simulated: the rules are the lab's, the hand-off is the funnel's own router, and nothing is created, closed, posted or saved anywhere. It
 * runs inside a SimFrame, which owns the live region and Reset.
 */
export function Rework({ counted = true }: { counted?: boolean } = {}): JSX.Element {
  const { announce } = useSim();
  const [state, dispatch] = useReducer(reworkReducer, initialRework);

  /** Apply an action and say what it did; an action that changes nothing is neither applied nor said. */
  const act = (action: ReworkAction): void => {
    if (!counted && action.type === "choose") {
      announce("Count the complete seed above first to establish Casey's valid QA rejection.");
      return;
    }
    const next = reworkReducer(state, action);
    if (next === state) return;
    dispatch(action);
    announce(messageFor(action, next));
  };

  return <ReworkBody state={state} act={act} counted={counted} />;
}
