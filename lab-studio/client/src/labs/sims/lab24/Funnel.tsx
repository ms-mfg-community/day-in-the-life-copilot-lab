import { useReducer } from "react";
import { useSim } from "../../kit";
import { Controls, NodeList } from "./FunnelParts";
import { funnelReducer, initialFunnel, type FunnelAction } from "./funnel-state";
import { viewOf } from "./funnel-view";
import "./funnel.css";

/**
 * The Lab 24 funnel, driven by the learner: pick a stage event and either keep it on the laptop or push it, see where the
 * hand-off lands, change one thing the agent proposes, run the guard, and put it back. Everything it decides is the pure state
 * machine in ./funnel-state; everything it says is ./funnel-view. It runs inside a SimFrame, which owns Reset, the live region and the
 * step's completion: the learner finishes the step by seeing the guard reject a tampered route and then let the restored one through.
 *
 * Simulated: the route is route.mjs's own logic ported to the browser, the comment is fixed sample wording and not a model's,
 * and nothing here reads a file, calls an API or writes anywhere.
 */
export function Funnel(): JSX.Element {
  const { announce, complete } = useSim();
  const [state, dispatch] = useReducer(funnelReducer, initialFunnel);
  const view = viewOf(state);

  /** Apply an action, say where things stand, and finish the step the first time the learner has seen both halves. */
  const act = (action: FunnelAction): void => {
    const next = funnelReducer(state, action);
    if (next === state) return;
    dispatch(action);
    announce(viewOf(next).message);
    if (next.finished && !state.finished) complete();
  };

  return (
    <div className="fun">
      <Controls state={state} act={act} />
      <NodeList state={state} view={view} act={act} />
    </div>
  );
}
