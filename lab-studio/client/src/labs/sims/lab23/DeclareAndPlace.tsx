import { useEffect, useReducer, useState } from "react";
import { toggleSelection } from "../../diagram-logic";
import { useSim } from "../../kit";
import { ExtensionCard, PlaceCard } from "./DeclareCards";
import { MapCard } from "./DeclareMap";
import { describeNode, initialState, isResolved, mapNodes, reduce } from "./declare";
import "./runner.css";
import "./declare.css";

/**
 * Lab 23's declare-then-place exercise: declare the extension, place the overlay, and watch the map grow from the six base steps
 * to the ten the lab lists. It holds the state (declare.ts decides everything), which step of the map is open, and, after each
 * action, says what happened through the frame's polite live region. Resolving the overlay is the end state: it completes the
 * step the frame is bound to. Nothing here reaches the network, the sandbox or the bench: the extension, the overlay and the map
 * are all in this component's state. Reset (the frame's) starts it over.
 */
export function DeclareAndPlace(): JSX.Element {
  const { announce, complete } = useSim();
  const [state, dispatch] = useReducer(reduce, undefined, initialState);
  const [selected, setSelected] = useState<string | null>(null);

  // Not on the first render: the learner has done nothing yet, so there is nothing to announce.
  useEffect(() => {
    if (state.seq > 0) announce(state.notice);
  }, [state.seq, state.notice, announce]);

  const resolved = isResolved(state);
  useEffect(() => {
    if (resolved) complete();
  }, [resolved, complete]);

  const choose = (id: string): void => {
    const next = toggleSelection(selected, id);
    const node = mapNodes(state).find((candidate) => candidate.id === id);
    setSelected(next);
    announce(next !== null && node ? describeNode(node) : `Hid the detail of ${id}.`);
  };

  return (
    <div className="wfr wfr-dcl">
      <MapCard state={state} selected={selected} onSelect={choose} />
      <ExtensionCard state={state} dispatch={dispatch} />
      <PlaceCard state={state} dispatch={dispatch} />
    </div>
  );
}
