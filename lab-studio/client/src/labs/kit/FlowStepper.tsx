import { useEffect, useReducer, useRef, type Dispatch } from "react";
import { Enlarge } from "./Enlarge";
import { FlowView } from "./flow-parts";
import {
  PLAY_STEP_MS,
  flowReducer,
  initialFlowState,
  resolveOrder,
  type FlowAction,
  type FlowEdge,
  type FlowNode,
  type FlowOutcome,
  type FlowToggle,
  type FlowValues,
  type OutcomeFn,
} from "./flow-logic";
import { useReducedMotion } from "./motion";
import "./kit.css";

/**
 * Re-teach a figure's logic as a step-through. Each node is a button; Prev, Next and a user-started Play walk an authored
 * order; a polite inspector reads the selected node; what-if toggles feed a pure `outcome` function the caller supplies, and
 * the stepper writes its text and tints the nodes by it, always with a word beside the tint. Nothing autoplays, and under
 * prefers-reduced-motion nothing animates (Play still steps). Enlarge shows the same stepper, sharing its state, in a dialog.
 * What is selected and how it walks are the pure functions in ./flow-logic and ../diagram-logic; these components draw them.
 */

export type {
  FlowEdge,
  FlowNode,
  FlowOutcome,
  FlowToggle,
  FlowValues,
  OutcomeFn,
} from "./flow-logic";

export interface FlowSnapshot {
  selected: string | null;
  values: FlowValues;
}

export interface FlowStepperProps {
  /** The stepper's heading, and the Enlarge dialog's name. */
  title: string;
  nodes: readonly FlowNode[];
  /** Simple connectors, drawn under their source node. Optional. */
  edges?: readonly FlowEdge[];
  /** The walk order for Prev, Next and Play, by node id. Defaults to the nodes' own order. */
  order?: readonly string[];
  /** What-if controls. Each is one labelled group of buttons, exactly one pressed. */
  toggles?: readonly FlowToggle[];
  /** Pure: the toggles' values in, the outcome text and each node's status out. */
  outcome?: OutcomeFn;
  /** Called when the selection or a toggle changes, never on the first render. */
  onChange?: (snapshot: FlowSnapshot) => void;
}

/** While Play runs, advance one node every PLAY_STEP_MS. The timer exists only then, and only because the learner pressed Play. */
function usePlayTimer(
  playing: boolean,
  order: readonly string[],
  dispatch: Dispatch<FlowAction>,
): void {
  const orderRef = useRef(order);
  orderRef.current = order;
  useEffect(() => {
    if (!playing) return undefined;
    const timer = setInterval(
      () => dispatch({ type: "tick", order: orderRef.current }),
      PLAY_STEP_MS,
    );
    return () => clearInterval(timer);
  }, [playing, dispatch]);
}

/** Tell the caller what changed, once per change: comparing with the last snapshot also keeps StrictMode's second effect quiet. */
function useChangeNotice(
  onChange: ((snapshot: FlowSnapshot) => void) | undefined,
  selected: string | null,
  values: FlowValues,
): void {
  const last = useRef({ selected, values });
  useEffect(() => {
    if (last.current.selected === selected && last.current.values === values) return;
    last.current = { selected, values };
    onChange?.({ selected, values });
  }, [onChange, selected, values]);
}

export function FlowStepper(props: FlowStepperProps): JSX.Element {
  const { title, nodes } = props;
  const toggles = props.toggles ?? [];
  const edges = props.edges ?? [];
  const order = resolveOrder(nodes, props.order);
  const [state, dispatch] = useReducer(flowReducer, toggles, initialFlowState);
  const outcome: FlowOutcome | undefined = props.outcome?.(state.values);
  const motion = useReducedMotion() ? "reduced" : "ok";
  usePlayTimer(state.playing, order, dispatch);
  useChangeNotice(props.onChange, state.selected, state.values);

  const shared = { title, nodes, edges, order, toggles, outcome, state, dispatch, motion } as const;
  return (
    <FlowView
      {...shared}
      enlarge={
        <Enlarge title={title}>
          <FlowView {...shared} enlarged />
        </Enlarge>
      }
    />
  );
}
