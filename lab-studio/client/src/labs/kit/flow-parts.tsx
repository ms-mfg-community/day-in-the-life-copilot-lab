import { useId, useState, type KeyboardEvent, type ReactNode } from "react";
import { canStep, nextFocusIndex, stepBadge } from "../diagram-logic";
import {
  TONE_GLYPH,
  edgesFrom,
  listedNodes,
  nodeStatus,
  returnWalkTarget,
  tabStopId,
  type FlowAction,
  type FlowEdge,
  type FlowNode,
  type FlowOutcome,
  type FlowState,
  type FlowToggle,
  type NodeStatus,
} from "./flow-logic";

/**
 * The pieces a FlowStepper draws. Each is a plain function of what the pure logic decided, so the same state can be drawn
 * twice, in the manual and in the Enlarge dialog, and stay one stepper. Every node and choice is a real button with
 * aria-pressed, the inspector and the outcome are polite live regions, and nothing here reads the window or the document
 * while rendering.
 */

/**
 * Arrow keys, Home and End move focus between the buttons of the group that holds it: the nodes, the what-if choices, the
 * walk buttons. A vertical group also answers Up and Down. Enter and Space stay with the button, so the browser's own
 * activation presses it.
 */
function groupKeyHandler(event: KeyboardEvent<HTMLElement>): void {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const target = event.target as HTMLElement;
  if (target.tagName !== "BUTTON") return;
  const group = target.closest<HTMLElement>("[data-flow-group]");
  if (!group || !event.currentTarget.contains(group)) return;
  const buttons = Array.from(group.querySelectorAll<HTMLElement>("button"));
  const next = nextFocusIndex(
    buttons.indexOf(target),
    buttons.length,
    event.key,
    group.dataset.flowGroup === "vertical",
  );
  if (next === null) return;
  event.preventDefault();
  buttons[next]?.focus();
}

function Toggles({
  toggles,
  state,
  dispatch,
}: {
  toggles: readonly FlowToggle[];
  state: FlowState;
  dispatch: (action: FlowAction) => void;
}): JSX.Element | null {
  if (toggles.length === 0) return null;
  return (
    <div className="flow-toggles">
      {toggles.map((toggle) => (
        <div
          key={toggle.id}
          className="flow-toggle"
          role="group"
          aria-label={toggle.label}
          data-flow-group="horizontal"
        >
          <span className="flow-toggle-label" aria-hidden="true">
            {toggle.label}
          </span>
          <div className="flow-choices">
            {toggle.choices.map((choice) => (
              <button
                key={choice.value}
                type="button"
                aria-pressed={state.values[toggle.id] === choice.value}
                data-flow-toggle={toggle.id}
                data-flow-choice={choice.value}
                onClick={() =>
                  dispatch({ type: "set", toggle: toggle.id, value: choice.value })
                }
              >
                {choice.label}
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function Connectors({
  edges,
  nodes,
}: {
  edges: readonly FlowEdge[];
  nodes: readonly FlowNode[];
}): JSX.Element | null {
  if (edges.length === 0) return null;
  return (
    <ul className="flow-edges" aria-label="Leads to">
      {edges.map((edge) => (
        <li key={`${edge.to}:${edge.label ?? ""}`} className="flow-edge">
          <span aria-hidden="true">↓ </span>
          {edge.label ? `${edge.label}, then ` : "then "}
          <strong>{nodes.find((node) => node.id === edge.to)?.label ?? edge.to}</strong>
        </li>
      ))}
    </ul>
  );
}

function NodeButton({
  node,
  status,
  selected,
  tabStop,
  inspectorId,
  onSelect,
  onFocus,
}: {
  node: FlowNode;
  status: NodeStatus;
  selected: boolean;
  /** This node is the list's one stop in the Tab order; the others are reached with the arrow keys. */
  tabStop: boolean;
  inspectorId: string;
  onSelect: () => void;
  onFocus: () => void;
}): JSX.Element {
  const classes = ["flow-node"];
  if (selected) classes.push("is-selected");
  if (status.tone) classes.push(`tone-${status.tone}`);
  return (
    <button
      type="button"
      className={classes.join(" ")}
      aria-pressed={selected}
      aria-controls={inspectorId}
      tabIndex={tabStop ? 0 : -1}
      data-flow-node={node.id}
      onClick={onSelect}
      onFocus={onFocus}
    >
      <span className="flow-dot" aria-hidden="true">
        {selected ? "●" : "○"}
      </span>
      <span className="flow-label">{node.label}</span>
      <span className="flow-tag">
        {status.tone ? <span aria-hidden="true">{TONE_GLYPH[status.tone]} </span> : null}
        {status.tag}
      </span>
    </button>
  );
}

/**
 * The nodes are one stop in the Tab order, the one that last had focus (see tabStopId), and the arrow keys, Home and End move
 * within them: a flow can have many nodes, and Tab should not walk through every one to leave. The what-if choices and the walk
 * buttons are few, so they stay in the Tab order as they are, with the arrow keys as a shortcut.
 */
function Nodes({
  nodes,
  all,
  edges,
  order,
  state,
  outcome,
  inspectorId,
  dispatch,
}: {
  nodes: readonly FlowNode[];
  all: readonly FlowNode[];
  edges: readonly FlowEdge[];
  order: readonly string[];
  state: FlowState;
  outcome: FlowOutcome | undefined;
  inspectorId: string;
  dispatch: (action: FlowAction) => void;
}): JSX.Element {
  const [focused, setFocused] = useState<string | null>(null);
  const stop = tabStopId(nodes, focused, state.selected);
  return (
    <div role="group" aria-label="Steps in order" data-flow-group="vertical">
      <p className="flow-hint">
        Use Up/Down arrows to move between steps, Enter or Space to inspect, or Prev and Next to walk in order.
      </p>
      <ol className="flow-nodes">
        {nodes.map((node) => (
          <li key={node.id} className="flow-item">
            <NodeButton
              node={node}
              status={nodeStatus(node, outcome)}
              selected={state.selected === node.id}
              tabStop={node.id === stop}
              inspectorId={inspectorId}
              onSelect={() => dispatch({ type: "select", id: node.id, order })}
              onFocus={() => setFocused(node.id)}
            />
            <Connectors edges={edgesFrom(edges, node.id)} nodes={all} />
          </li>
        ))}
      </ol>
    </div>
  );
}

function Walk({
  order,
  state,
  dispatch,
}: {
  order: readonly string[];
  state: FlowState;
  dispatch: (action: FlowAction) => void;
}): JSX.Element {
  const at = state.selected === null ? -1 : order.indexOf(state.selected);
  const offWalk = state.selected !== null && at < 0;
  const returnTarget = offWalk ? returnWalkTarget(order, state.lastWalked) : undefined;
  const canPrev = canStep(order, state.selected, -1);
  const canNext = canStep(order, state.selected, 1);
  // aria-disabled, not disabled: a button that cannot step stays where the keyboard left focus.
  const step = (delta: 1 | -1, can: boolean) => (): void => {
    if (can) dispatch({ type: "step", delta, order });
  };
  return (
    <div className="flow-nav" role="group" aria-label="Walk the flow" data-flow-group="horizontal">
      <button type="button" className="flow-step flow-prev" aria-disabled={!canPrev} onClick={step(-1, canPrev)}>
        Prev
      </button>
      <span className="flow-badge">
        {offWalk ? `Branch · outside ${order.length}-step walk` : stepBadge(at < 0 ? null : at, order.length)}
      </span>
      <button type="button" className="flow-step flow-next" aria-disabled={!canNext} onClick={step(1, canNext)}>
        Next
      </button>
      {returnTarget ? (
        <button
          type="button"
          className="flow-return"
          onClick={() => dispatch({ type: "select", id: returnTarget, order })}
        >
          Return to walk
        </button>
      ) : null}
      <button
        type="button"
        className="flow-play"
        data-playing={state.playing}
        aria-disabled={order.length === 0}
        onClick={() => dispatch(state.playing ? { type: "pause" } : { type: "play", order })}
      >
        {state.playing ? "Pause" : "Play"}
      </button>
    </div>
  );
}

/** What the selected node says, in a polite live region so a screen reader hears it change with the selection. */
function Inspector({
  id,
  node,
  outcome,
  offWalk,
}: {
  id: string;
  node: FlowNode | undefined;
  outcome: FlowOutcome | undefined;
  offWalk: boolean;
}): JSX.Element {
  const override = node ? outcome?.nodes?.[node.id] : undefined;
  return (
    <div className="flow-inspector" id={id} role="status" aria-live="polite" aria-atomic="true">
      {node ? (
        <>
          <div className="flow-inspector-title">{node.title ?? node.label}</div>
          {override ? (
            <p className="flow-status">
              For current choices: <span aria-hidden="true">{TONE_GLYPH[override.tone]} </span>
              {override.tag}
            </p>
          ) : node.tag ? (
            <p className="flow-status">Role: {node.tag}</p>
          ) : null}
          {offWalk ? (
            <p className="flow-branch-note">
              Outside the main walk — use Return to walk to resume Prev and Next.
            </p>
          ) : null}
          <div className="flow-inspector-detail">
            {override ? (
              <>
                <span className="flow-detail-label">Normal role: </span>
                {node.detail}
              </>
            ) : (
              node.detail
            )}
          </div>
        </>
      ) : (
        <p>Select a step, or press Next to walk the flow.</p>
      )}
    </div>
  );
}

function TextVersion({ nodes }: { nodes: readonly FlowNode[] }): JSX.Element {
  return (
    <details className="flow-text">
      <summary>Text version</summary>
      <ol>
        {nodes.map((node) => (
          <li key={node.id}>
            <strong>{node.label}</strong> — {node.detail}
          </li>
        ))}
      </ol>
    </details>
  );
}

export interface FlowViewProps {
  title: string;
  nodes: readonly FlowNode[];
  edges: readonly FlowEdge[];
  order: readonly string[];
  toggles: readonly FlowToggle[];
  outcome: FlowOutcome | undefined;
  state: FlowState;
  dispatch: (action: FlowAction) => void;
  /** "reduced" when the reader asked for it: the stepper stamps it on itself. */
  motion: "ok" | "reduced";
  /** The Enlarge button, in the manual's copy. The dialog's copy has none, and no text version either. */
  enlarge?: ReactNode;
  enlarged?: boolean;
}

export function FlowView(props: FlowViewProps): JSX.Element {
  const { title, nodes, edges, order, toggles, outcome, state, dispatch } = props;
  const inspectorId = useId();
  const listed = listedNodes(nodes, order);
  const selected = nodes.find((node) => node.id === state.selected);
  const offWalk = state.selected !== null && !order.includes(state.selected);
  return (
    <figure
      className={`flow${props.enlarged ? " is-enlarged" : ""}`}
      data-motion={props.motion}
      data-flow-view={props.enlarged ? "enlarged" : "page"}
      onKeyDown={groupKeyHandler}
    >
      <figcaption className="flow-head">
        <span className="flow-title">{title}</span>
        {props.enlarge}
      </figcaption>
      <div className="flow-body">
        <Toggles toggles={toggles} state={state} dispatch={dispatch} />
        {outcome ? (
          <div className="flow-outcome" role="status" aria-live="polite" aria-atomic="true">
            <strong>Predicted outcome (current choices)</strong> <span>{outcome.text}</span>
          </div>
        ) : null}
        <Nodes
          nodes={listed}
          all={nodes}
          edges={edges}
          order={order}
          state={state}
          outcome={outcome}
          inspectorId={inspectorId}
          dispatch={dispatch}
        />
        <Walk order={order} state={state} dispatch={dispatch} />
        <Inspector id={inspectorId} node={selected} outcome={outcome} offWalk={offWalk} />
        {props.enlarged ? null : <TextVersion nodes={listed} />}
      </div>
    </figure>
  );
}
