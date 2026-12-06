import { useEffect, useReducer, useRef } from "react";
import { useSim } from "../../kit";
import { RunnerView } from "./RunnerView";
import { initialState, reduce } from "./runner";

/**
 * Lab 23's runner: the ten steps of the overlaid workflow, one command at a time, with an explicit answer at each of the four
 * gates. It holds the run's state and, after each action, says what happened through the frame's polite live region and moves
 * keyboard focus to the next decision (the element marked data-wfr-focus). Nothing here reaches the network, the sandbox or the
 * bench: the run, its state.json and its QA verdict are all in this component's state. Reset (the frame's) starts it over.
 */
export function WorkflowRunner(): JSX.Element {
  const { announce } = useSim();
  const [state, dispatch] = useReducer(reduce, undefined, initialState);
  const rootRef = useRef<HTMLDivElement>(null);

  // Not on the first render: the learner has done nothing yet, so there is nothing to announce and focus must stay put.
  useEffect(() => {
    if (state.seq === 0) return;
    announce(state.notice);
    rootRef.current?.querySelector<HTMLElement>("[data-wfr-focus]")?.focus({ preventScroll: true });
  }, [state.seq, state.notice, announce]);

  return (
    <div className="wfr-root" ref={rootRef}>
      <RunnerView state={state} dispatch={dispatch} />
    </div>
  );
}
