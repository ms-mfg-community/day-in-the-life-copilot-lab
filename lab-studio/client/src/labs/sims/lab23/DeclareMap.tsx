import { useId, useRef, useState, type KeyboardEvent } from "react";
import { describeAnchor, isResolved, mapNodes, mapTitle, type DeclareState, type MapNode } from "./declare";
import { stepAfterKey, tabStopId } from "./map-nav";

/**
 * The map: the six steps of the base workflow, then the ten the overlay resolves them to, as a vertical list of buttons. Every step
 * is labelled in text, base or overlay and gate, and selecting one opens its detail directly under it (what placed it, where it
 * anchors, why, and the lines that define it), so the answer is next to the step that was chosen however long the list is. The
 * steps are one stop in the Tab order and the arrow keys move between them. What is selected is held above (DeclareAndPlace),
 * which also says it through the frame's live region.
 */

/** What the selected step says about itself. */
function Detail({ node, id }: { node: MapNode; id: string }): JSX.Element {
  return (
    <div className="wfr-map-detail" id={id} role="group" aria-label={`${node.id}: where it comes from`}>
      <p className="wfr-dcl-fact">
        <strong>Attribution:</strong> {node.attribution}
      </p>
      <p className="wfr-dcl-fact">
        <strong>Anchor:</strong> {describeAnchor(node)}
      </p>
      <p className="wfr-dcl-fact">{node.why}</p>
      <pre className="wfr-pre">{node.excerpt.join("\n")}</pre>
    </div>
  );
}

/** One step of the list: its button, and its detail directly under it while it is the chosen one. */
function Step({
  node,
  open,
  tabStop,
  detailId,
  register,
  onFocus,
  onSelect,
}: {
  node: MapNode;
  open: boolean;
  /** This step is the list's one stop in the Tab order; the others are reached with the arrow keys. */
  tabStop: boolean;
  detailId: string;
  register: (element: HTMLButtonElement | null) => void;
  onFocus: () => void;
  onSelect: () => void;
}): JSX.Element {
  return (
    <li className={`wfr-map-item wfr-map-${node.layer}`}>
      <button
        type="button"
        className="wfr-map-node"
        data-map-node={node.id}
        aria-pressed={open}
        aria-controls={open ? detailId : undefined}
        tabIndex={tabStop ? 0 : -1}
        ref={register}
        onFocus={onFocus}
        onClick={onSelect}
      >
        <span className="wfr-map-dot" aria-hidden="true">
          {open ? "●" : "○"}
        </span>
        <span className="wfr-map-name">{node.id}</span>
        <span className="wfr-map-tag">{node.tag}</span>
      </button>
      {open ? <Detail node={node} id={detailId} /> : null}
    </li>
  );
}

export function MapCard({
  state,
  selected,
  onSelect,
}: {
  state: DeclareState;
  selected: string | null;
  onSelect: (id: string) => void;
}): JSX.Element {
  const titleId = useId();
  const hintId = useId();
  const detailId = useId();
  const nodes = mapNodes(state);
  const ids = nodes.map((node) => node.id);
  const [focused, setFocused] = useState<string | null>(null);
  const buttons = useRef<Record<string, HTMLButtonElement | null>>({});
  const stop = tabStopId(ids, focused, selected);

  const onKeyDown = (event: KeyboardEvent<HTMLOListElement>): void => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const current = (event.target as HTMLElement).closest<HTMLElement>("[data-map-node]")?.dataset.mapNode;
    if (current === undefined) return;
    const next = stepAfterKey(ids, current, event.key);
    if (next === null) return;
    event.preventDefault();
    buttons.current[next]?.focus();
  };

  return (
    <section className="wfr-card" aria-labelledby={titleId} data-wfr-dcl="map">
      <h3 id={titleId}>{mapTitle(state)}</h3>
      {!isResolved(state) ? (
        <p className="wfr-dcl-fact">
          Missing reviews: no epic gate before <code>specify</code>, and no QA gate after <code>implement</code>.
        </p>
      ) : (
        <p className="wfr-dcl-fact">
          Now select <code>review-epic</code>: why does it anchor on <code>specify</code> and not on <code>epic</code>?
        </p>
      )}
      <p className="wfr-label" id={hintId}>
        Up and Down move between steps. Enter or Space shows a step&apos;s detail.
      </p>
      <ol className="wfr-map-list" aria-describedby={hintId} onKeyDown={onKeyDown}>
        {nodes.map((node) => (
          <Step
            key={node.id}
            node={node}
            open={selected === node.id}
            tabStop={node.id === stop}
            detailId={detailId}
            register={(element) => {
              buttons.current[node.id] = element;
            }}
            onFocus={() => setFocused(node.id)}
            onSelect={() => onSelect(node.id)}
          />
        ))}
      </ol>
    </section>
  );
}
