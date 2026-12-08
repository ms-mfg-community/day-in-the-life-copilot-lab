import { useId } from "react";
import { Action } from "./Action";
import {
  STAGES,
  STAGE_COMMANDS,
  STAGE_LABELS,
  drillEditOf,
  stageEnabled,
  stageStatus,
  type DrillAction,
  type DrillState,
} from "./drill";
import { DRILL_EDITS, type DrillEdit } from "./fixture-drill";
import { OVERLAY_FILE_NAME } from "./fixture-overlay";
import type { Stage } from "./overlay";
import "./runner.css";
import "./declare.css";
import "./drill.css";

/**
 * The "Try a broken overlay" tab, for one drill state: change one line of the overlay, then press Add, Resolve and Run in order.
 * It decides nothing: which stage can be pressed, what each printed and why a stage has no verdict are all read off the state
 * (drill.ts). The line that changed is shown as a diff, and every stage row says its verdict in words, so no state depends on
 * colour. The container (Rehearsal) holds the state, so switching tabs does not lose it.
 */

type Dispatch = (action: DrillAction) => void;

/** The line the edit changes, as a diff: its number, the part of the overlay it belongs to, the fixture's line and the edited one. */
function ChangedLine({ edit }: { edit: DrillEdit | null }): JSX.Element {
  if (edit === null) {
    return <p className="wfr-label">No edit yet: the overlay is the fixture as the lab ships it.</p>;
  }
  return (
    <section className="wfr-card" aria-label="The changed line" data-wfr-drl="changed-line">
      <p className="wfr-label">
        {OVERLAY_FILE_NAME} · line {edit.line} · {edit.about}
      </p>
      <pre className="wfr-pre">{`- ${edit.before}\n+ ${edit.after}`}</pre>
    </section>
  );
}

function StageRow({ state, stage, statusId }: { state: DrillState; stage: Stage; statusId: string }): JSX.Element {
  const status = stageStatus(state, stage);
  const result = state.results[stage];
  return (
    <li className={`wfr-drl-stage wfr-drl-${status.kind}`} data-wfr-drl={`stage-${stage}`}>
      <p className="wfr-drl-head">
        <strong>{STAGE_LABELS[stage]}</strong> <code>{STAGE_COMMANDS[stage]}</code>
        <span className="wfr-drl-status" id={statusId}>
          {status.text}
        </span>
      </p>
      {result ? (
        <>
          <pre className="wfr-pre">{result.output.join("\n")}</pre>
          {result.note ? <p className="wfr-label">{result.note}</p> : null}
        </>
      ) : null}
    </li>
  );
}

/** The three edits as toggle buttons, one at a time, and the explicit way back to the fixture's own line. */
function EditChoices({ state, dispatch }: { state: DrillState; dispatch: Dispatch }): JSX.Element {
  const labelId = useId();
  return (
    <div className="wfr-drl-set" role="group" aria-labelledby={labelId}>
      <span className="wfr-label" id={labelId}>
        One edit at a time
      </span>
      <div className="wfr-btns">
        {DRILL_EDITS.map((edit) => (
          <button
            key={edit.id}
            type="button"
            className="wfr-btn"
            aria-pressed={state.edit === edit.id}
            onClick={() => dispatch(state.edit === edit.id ? { type: "restore" } : { type: "edit", edit: edit.id })}
          >
            {edit.label}
          </button>
        ))}
        <Action label="Restore the original line" enabled={state.edit !== null} onPress={() => dispatch({ type: "restore" })} />
      </div>
    </div>
  );
}

/** Add, Resolve and Run, in order. One that cannot be pressed yet points at the row that says why. */
function StageButtons({
  state,
  dispatch,
  statusId,
}: {
  state: DrillState;
  dispatch: Dispatch;
  statusId: (stage: Stage) => string;
}): JSX.Element {
  const next = STAGES.find((stage) => stageEnabled(state, stage) && state.results[stage] === null);
  return (
    <div className="wfr-btns" role="group" aria-label="Stages, in order">
      {STAGES.map((stage) => (
        <Action
          key={stage}
          label={STAGE_LABELS[stage]}
          enabled={stageEnabled(state, stage)}
          primary={stage === next}
          hint={statusId(stage)}
          onPress={() => dispatch({ type: "stage", stage })}
        />
      ))}
    </div>
  );
}

export function DrillView({ state, dispatch }: { state: DrillState; dispatch: Dispatch }): JSX.Element {
  const base = useId();
  const statusId = (stage: Stage): string => `${base}-${stage}`;
  return (
    <div className="wfr wfr-drl">
      <p>
        Change one line of {OVERLAY_FILE_NAME}, then press Add, Resolve and Run in order. Each stage checks only its own part.
      </p>
      <p>
        Try <code>on_reject: rework</code> first: which stage refuses it? The other two edits are follow-ups; each stops at its
        first refusal. Run in this tab checks the overlay&apos;s configuration and does not start the runner.
      </p>
      <EditChoices state={state} dispatch={dispatch} />
      <ChangedLine edit={state.edit === null ? null : drillEditOf(state.edit)} />
      <StageButtons state={state} dispatch={dispatch} statusId={statusId} />
      <ol className="wfr-drl-stages" aria-label="What each stage said">
        {STAGES.map((stage) => (
          <StageRow key={stage} state={state} stage={stage} statusId={statusId(stage)} />
        ))}
      </ol>
      <p className="wfr-drl-rule">
        A ✓ from one stage says nothing about the next: run all three, in that order, before you believe an overlay works.
      </p>
    </div>
  );
}
