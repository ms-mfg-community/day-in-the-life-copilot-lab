import { useId } from "react";
import { Action } from "./Action";
import {
  canAddOverlay,
  canResolve,
  canRestore,
  canShorten,
  manifestRows,
  placeHint,
  type Attempt,
  type DeclareAction,
  type DeclareState,
} from "./declare";
import { EXTENSION_ID, NAMESPACE_RULE, OVERLAY_ADD, RESOLVE_COMMAND } from "./fixture-declare";
import type { StageResult } from "./overlay";

/**
 * The two cards of the declare-then-place exercise: declare the extension (try `specify extension add --dev` with the real or the
 * shortened command name), then place the overlay (add it, then resolve it). Each card shows what its last press printed, as text,
 * with a verdict word beside it, so no state depends on colour. A control that does not apply yet stays focusable and says why.
 */

type Dispatch = (action: DeclareAction) => void;

/** What the last Try printed: the commands typed, what they said, and the lab's one sentence about why. */
function Attempted({ attempt }: { attempt: Attempt | null }): JSX.Element {
  if (attempt === null) return <p className="wfr-label">Nothing tried yet.</p>;
  return (
    <div className={attempt.ok ? "wfr-dcl-out wfr-dcl-pass" : "wfr-dcl-out wfr-dcl-refused"} data-wfr-dcl="attempt">
      <p className="wfr-dcl-verdict">{attempt.ok ? "✓ Added" : "✕ Refused"}</p>
      <pre className="wfr-pre">{attempt.output.join("\n")}</pre>
      {attempt.note ? <p>{attempt.note}</p> : null}
    </div>
  );
}

/** One stage's result under the place card: its command, then what it printed. */
function Printed({ name, command, result }: { name: string; command: string; result: StageResult | null }): JSX.Element | null {
  if (result === null) return null;
  return (
    <div className={result.ok ? "wfr-dcl-out wfr-dcl-pass" : "wfr-dcl-out wfr-dcl-refused"} data-wfr-dcl={name.toLowerCase()}>
      <p className="wfr-dcl-verdict">
        {result.ok ? "✓" : "✕"} {name} {result.headline}
      </p>
      <pre className="wfr-pre">{`$ ${command}\n${result.output.join("\n")}`}</pre>
    </div>
  );
}

export function ExtensionCard({ state, dispatch }: { state: DeclareState; dispatch: Dispatch }): JSX.Element {
  const titleId = useId();
  return (
    <section className="wfr-card" aria-labelledby={titleId}>
      <h3 id={titleId}>1 · Declare: the extension</h3>
      <p>Declaring makes the two commands available. It places nothing.</p>
      <p className="wfr-label">extension.yml, trimmed</p>
      <pre className="wfr-pre" data-wfr-dcl="manifest">
        {manifestRows(state).map((row, i) => (
          <span key={i} className="wfr-dcl-row">
            {i > 0 ? "\n" : null}
            {row.text}
            {row.edited ? <span className="wfr-dcl-edited">{"  ← edited"}</span> : null}
          </span>
        ))}
      </pre>
      <p>{NAMESPACE_RULE}</p>
      <div className="wfr-btns">
        <Action label="Shorten the epic name" enabled={canShorten(state)} onPress={() => dispatch({ type: "shorten" })} />
        <Action label="Restore the epic name" enabled={canRestore(state)} onPress={() => dispatch({ type: "restore" })} />
        <Action
          label="Try specify extension add --dev"
          enabled
          primary
          onPress={() => dispatch({ type: "try-extension" })}
        />
      </div>
      <Attempted attempt={state.attempt} />
    </section>
  );
}

export function PlaceCard({ state, dispatch }: { state: DeclareState; dispatch: Dispatch }): JSX.Element {
  const titleId = useId();
  const hintId = useId();
  return (
    <section className="wfr-card" aria-labelledby={titleId}>
      <h3 id={titleId}>2 · Place: the overlay</h3>
      <p>Add overlay registers where the commands and their gates go. Resolve previews the result without running anything.</p>
      <p className="wfr-label">
        Extension {EXTENSION_ID}: {state.installed ? "✓ added" : "not added yet"}
      </p>
      <div className="wfr-btns">
        <Action
          label="Add overlay"
          enabled={canAddOverlay(state)}
          primary={canAddOverlay(state)}
          hint={hintId}
          onPress={() => dispatch({ type: "add-overlay" })}
        />
        <Action
          label="Resolve"
          enabled={canResolve(state)}
          primary={canResolve(state)}
          hint={hintId}
          onPress={() => dispatch({ type: "resolve" })}
        />
      </div>
      <p className="wfr-label" id={hintId}>
        {placeHint(state)}
      </p>
      <Printed name="Add" command={OVERLAY_ADD} result={state.add} />
      <Printed name="Resolve" command={RESOLVE_COMMAND} result={state.resolve} />
    </section>
  );
}
