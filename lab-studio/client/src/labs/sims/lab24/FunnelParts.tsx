import { nameOf } from "./fixture-roles";
import { STAGES, previousOf, type FunnelAction, type FunnelState } from "./funnel-state";
import type { FunnelView, Mark, NodeId, NodeView, PushedView } from "./funnel-view";
import { hasEdits } from "./proposal";

/**
 * What the Lab 24 funnel simulation draws: the controls that start a run, and the six nodes with whatever each has to show once
 * it is reached. Each is a plain function of the state and the view in ./funnel-state and ./funnel-view, which decide everything. Every
 * control is a real button, a toggle carries aria-pressed, and every status is a word beside its mark, so colour is never the only
 * signal. Nothing here reads the window or the document while rendering.
 */

type Act = (action: FunnelAction) => void;

const GLYPH: Readonly<Record<Mark, string>> = {
  waiting: "○",
  reached: "●",
  caution: "!",
  refused: "✕",
  allowed: "✓",
};

/** One choice among a few, as a toggle: exactly one pressed. A choice that cannot be made says so, and stays focusable. */
function Choice({
  label,
  pressed,
  unavailable,
  onChoose,
}: {
  label: string;
  pressed: boolean;
  unavailable?: boolean;
  onChoose: () => void;
}): JSX.Element {
  return (
    <button
      type="button"
      className="fun-choice"
      aria-pressed={pressed}
      aria-disabled={unavailable ? true : undefined}
      onClick={() => {
        if (!unavailable) onChoose();
      }}
    >
      {label}
    </button>
  );
}

/** Which stage event to send, whether the push carries two, and the two things to do with it. */
export function Controls({ state, act }: { state: FunnelState; act: Act }): JSX.Element {
  const hasEarlier = previousOf(state.stage) !== undefined;
  return (
    <div className="fun-controls">
      <div className="fun-group" role="group" aria-label="Stage event">
        <span className="fun-label" aria-hidden="true">
          Stage
        </span>
        <div className="fun-choices">
          {STAGES.map((stage) => (
            <Choice
              key={stage}
              label={stage}
              pressed={state.stage === stage}
              onChoose={() => act({ type: "choose", stage })}
            />
          ))}
        </div>
      </div>
      <div className="fun-group" role="group" aria-label="Events in this push">
        <span className="fun-label" aria-hidden="true">
          Event count
        </span>
        <div className="fun-choices">
          <Choice label="One" pressed={!state.replay} onChoose={() => act({ type: "replay", on: false })} />
          <Choice
            label="Two together"
            pressed={state.replay}
            unavailable={!hasEarlier}
            onChoose={() => act({ type: "replay", on: true })}
          />
          {hasEarlier ? null : <span className="fun-hint">{state.stage} has no earlier event.</span>}
        </div>
      </div>
      <div className="fun-actions">
        <button type="button" className="fun-button" onClick={() => act({ type: "save" })}>
          Save locally
        </button>
        <button type="button" className="fun-button fun-primary" onClick={() => act({ type: "push" })}>
          Push signal
        </button>
      </div>
    </div>
  );
}

function RouteBody({ pushed, stage }: { pushed: PushedView; stage: string }): JSX.Element {
  return (
    <div className="fun-body">
      <p className="fun-summary" data-fun="summary">
        <strong>{pushed.summary}</strong>
      </p>
      <p>
        Reviewers: <span data-fun="reviewers">{pushed.reviewers}</span>
        <span className="fun-why"> · {pushed.reviewersWhy}</span>
      </p>
      {pushed.skipped.map((skipped) => (
        <p key={skipped.stage} data-fun="skipped">
          Passed over: {skipped.stage}. {nameOf(skipped.notify)} is never told &ldquo;{skipped.status}&rdquo;. Push each
          signal on its own.
        </p>
      ))}
      {stage === "rework" ? <p className="fun-why">Key: rework/T016, as in the fixtures.</p> : null}
    </div>
  );
}

function WritesBody({ state, pushed, act }: { state: FunnelState; pushed: PushedView; act: Act }): JSX.Element {
  return (
    <div className="fun-body">
      <dl className="fun-writes">
        {pushed.rows.map((row) => (
          <div key={row.kind} className={row.changed ? "fun-write is-changed" : "fun-write"}>
            <dt>{row.kind}</dt>
            <dd>
              {row.value}
              {row.changed ? <strong> (changed)</strong> : null}
            </dd>
          </div>
        ))}
      </dl>
      <div className="fun-actions">
        <button
          type="button"
          className="fun-button"
          aria-pressed={state.edits.assignee}
          onClick={() => act({ type: "alter", field: "assignee" })}
        >
          Change the assignee
        </button>
        <button
          type="button"
          className="fun-button"
          aria-pressed={state.edits.status}
          onClick={() => act({ type: "alter", field: "status" })}
        >
          Change the status
        </button>
        <button
          type="button"
          className="fun-button"
          aria-disabled={!hasEdits(state.edits) ? true : undefined}
          onClick={() => act({ type: "restore" })}
        >
          Restore the computed proposal
        </button>
      </div>
      <pre className="fun-comment" data-fun="comment">
        {pushed.comment}
      </pre>
    </div>
  );
}

function GuardBody({ state, pushed, act }: { state: FunnelState; pushed: PushedView; act: Act }): JSX.Element {
  return (
    <div className="fun-body">
      <div className="fun-actions">
        <button type="button" className="fun-button" onClick={() => act({ type: "guard" })}>
          Run the guard
        </button>
        <span className="fun-why">route.mjs --check</span>
      </div>
      {state.verdict === "rejected" ? (
        <div className="fun-verdict" data-fun="verdict">
          {pushed.mismatches.map((line) => (
            <p key={line}>
              <code>{line}</code>
            </p>
          ))}
          <p>Exit 1: the job fails and nothing is written.</p>
          {pushed.allowedButWrong ? (
            <p>The allowlist would accept {pushed.allowedButWrong}. Only the guard knows the route.</p>
          ) : null}
        </div>
      ) : null}
      {state.verdict === "passed" ? (
        <p className="fun-verdict" data-fun="verdict">
          Exit 0: every write matches the route.
        </p>
      ) : null}
    </div>
  );
}

function PreviewBody({ state, pushed }: { state: FunnelState; pushed: PushedView }): JSX.Element | null {
  if (state.verdict === "rejected") {
    return (
      <div className="fun-body">
        <p data-fun="no-preview">No preview: nothing is written. Restore the proposal to get one.</p>
      </div>
    );
  }
  const preview = pushed.preview;
  if (!preview) return null;
  return (
    <div className="fun-body" data-fun="preview">
      <p>
        Nothing applied. <code>staged: true</code> previews every write.
      </p>
      <dl className="fun-fields">
        <div>
          <dt>Target</dt>
          <dd>{preview.target}</dd>
        </div>
        <div>
          <dt>Notify / work surface</dt>
          <dd>{preview.notify}</dd>
        </div>
        <div>
          <dt>Reviewers</dt>
          <dd>{preview.reviewers}</dd>
        </div>
        <div>
          <dt>Project status</dt>
          <dd>{preview.status}</dd>
        </div>
      </dl>
      {state.finished ? (
        <>
          <p className="fun-why" data-fun="handoff">
            Next below: break and repair T014 before Step 2.
          </p>
          <p className="fun-why" data-fun="badge-note">
            The ✓ badge records this funnel only. Add three unprotected files; see Preview blocked; restore the preview.
          </p>
        </>
      ) : null}
    </div>
  );
}

function NodeBody({
  id,
  state,
  view,
  act,
}: {
  id: NodeId;
  state: FunnelState;
  view: FunnelView;
  act: Act;
}): JSX.Element | null {
  const pushed = view.pushed;
  if (id === "local" && state.sent === "local") {
    return (
      <div className="fun-body">
        <p>Saved on this laptop. No push, so no workflow runs and nobody is told.</p>
      </div>
    );
  }
  if (!pushed) return null;
  switch (id) {
    case "pushed":
      return (
        <div className="fun-body">
          <p>
            <code>stage-events/**</code> changed, so sdlc-funnel runs.
          </p>
        </div>
      );
    case "route":
      return <RouteBody pushed={pushed} stage={state.stage} />;
    case "writes":
      return <WritesBody state={state} pushed={pushed} act={act} />;
    case "guard":
      return <GuardBody state={state} pushed={pushed} act={act} />;
    case "preview":
      return <PreviewBody state={state} pushed={pushed} />;
    default:
      return null;
  }
}

function Node({
  node,
  position,
  state,
  view,
  act,
}: {
  node: NodeView;
  position: number;
  state: FunnelState;
  view: FunnelView;
  act: Act;
}): JSX.Element {
  return (
    <li className={`fun-node mark-${node.mark}`} data-fun-node={node.id}>
      <div className="fun-node-head">
        <span className="fun-num" aria-hidden="true">
          {position}
        </span>
        <span className="fun-node-label">{node.label}</span>
        <span className="fun-status" data-fun="status">
          <span aria-hidden="true">{GLYPH[node.mark]} </span>
          {node.status}
        </span>
      </div>
      <NodeBody id={node.id} state={state} view={view} act={act} />
    </li>
  );
}

/** The six nodes in the funnel's order, each with its status word and, once reached, what it produced. */
export function NodeList({ state, view, act }: { state: FunnelState; view: FunnelView; act: Act }): JSX.Element {
  return (
    <ol className="fun-nodes" role="list" aria-label="The funnel, in order">
      {view.nodes.map((node, at) => (
        <Node key={node.id} node={node} position={at + 1} state={state} view={view} act={act} />
      ))}
    </ol>
  );
}
