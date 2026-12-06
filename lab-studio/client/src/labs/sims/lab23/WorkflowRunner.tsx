import { useCallback, useEffect, useReducer, useRef } from "react";
import { useSim } from "../../kit";
import { RunnerView } from "./RunnerView";
import { initialState, movesFocus, reduce, type RunnerAction } from "./runner";

/**
 * Lab 23's runner: the ten steps of the overlaid workflow, one command at a time, with an explicit answer at each of the four
 * gates. It holds the run's state and, after each action, says what happened through the frame's polite live region. When the
 * action changes what the learner must do next, it also moves keyboard focus to that decision (the element marked
 * data-wfr-focus); the work outside the run leaves focus on the button that was pressed. Nothing here reaches the network, the
 * sandbox or the bench: the run, its state.json and its QA verdict are all in this component's state. Reset (the frame's)
 * starts it over.
 */
export function WorkflowRunner(): JSX.Element {
  const { announce } = useSim();
  const [state, reduceState] = useReducer(reduce, undefined, initialState);
  const rootRef = useRef<HTMLDivElement>(null);
  const focusNext = useRef(false);

  const dispatch = useCallback((action: RunnerAction): void => {
    focusNext.current = movesFocus(action);
    reduceState(action);
  }, []);

  // Not on the first render: the learner has done nothing yet, so there is nothing to announce and focus must stay put.
  useEffect(() => {
    if (state.seq === 0) return;
    announce(state.notice);
    if (focusNext.current) {
      rootRef.current?.querySelector<HTMLElement>("[data-wfr-focus]")?.focus({ preventScroll: true });
    }
  }, [state.seq, state.notice, announce]);

  return (
    <div className="wfr-root" ref={rootRef}>
      <RunnerView state={state} dispatch={dispatch} />
    </div>
  );
}
