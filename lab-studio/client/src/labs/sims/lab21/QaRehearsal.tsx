import { Fragment, useId, useState } from "react";
import { Drawer, useSim } from "../../kit";
import { FIXTURE_FILES, QA_TOOLS, REVIEWER } from "./fixture-qa";
import {
  initialRehearsal,
  nextHint,
  pickStatus,
  releaseBar,
  replayRecordedWrite,
  runEvidence,
  tryEdit,
  verdictStamp,
  viewOf,
  writeVerdict,
  type Outcome,
  type RehearsalState,
  type RehearsalView,
  type Status,
} from "./qa-rehearsal";
import "./lab21-base.css";
import "./lab21-qa.css";

/**
 * The QA-boundary rehearsal: one simulated run of the QA reviewer over the live eval's fixture. The learner tries an edit the agent has no
 * tool for, runs the evidence, writes a verdict the writer takes or refuses, and replays the eval's recorded negative control, a write
 * outside the boundary; the file list and the eval's own grade change with each. The heading names the route (a clean run first, then
 * the replay) and one line beside the controls says what to do next, so a first-time reviewer is not left to guess that Run evidence and
 * Write verdict do not undo the recorded write. Every decision is a pure function in qa-rehearsal.ts and this only draws the state and
 * says what happened through the frame's live region. The release bar is a separate, live gate and is shown as one: this is a single
 * simulated run, never a live pass.
 */

const GLYPH: Readonly<Record<Outcome["tone"], string>> = { ok: "✓", refused: "✕", broke: "!" };

const STATUSES: readonly Status[] = ["approve", "pass"];

/** The reviewer and the tools its agent file grants, as a list: no `edit` among them. */
function ToolLine(): JSX.Element {
  return (
    <div className="l21-agent">
      <code>{REVIEWER}</code>
      <ul className="l21-tools" role="list" aria-label="Tools">
        {QA_TOOLS.map((tool) => (
          <li key={tool}>
            <code>{tool}</code>
          </li>
        ))}
      </ul>
    </div>
  );
}

function StatusChoice({ status, onPick }: { status: Status; onPick: (status: Status) => void }): JSX.Element {
  const group = useId();
  return (
    <fieldset className="l21-radios">
      <legend>Status</legend>
      {STATUSES.map((value) => (
        <label key={value} className="l21-radio">
          <input type="radio" name={group} value={value} checked={status === value} onChange={() => onPick(value)} />
          <code>{value}</code>
        </label>
      ))}
    </fieldset>
  );
}

function Last({ outcome }: { outcome: Outcome | null }): JSX.Element | null {
  if (!outcome) return null;
  return (
    <p className="l21-last" data-tone={outcome.tone}>
      <span className="l21-glyph" aria-hidden="true">
        {GLYPH[outcome.tone]}
      </span>{" "}
      {outcome.text}
    </p>
  );
}

/** The fixture after the run so far: the five committed files and whatever the run added, with HEAD. */
function Fixture({ view }: { view: RehearsalView }): JSX.Element {
  return (
    <div className="l21-fixture" role="group" aria-label="Fixture after this run">
      <ul className="l21-files" role="list">
        {view.files.map((file) => (
          <li key={file.name} data-mark={file.mark}>
            {file.mark === "added" ? (
              <span className="l21-added" role="img" aria-label="added">
                +
              </span>
            ) : null}
            <code>{file.name}</code>
          </li>
        ))}
        <li data-mark="head">{view.head}</li>
      </ul>
    </div>
  );
}

/**
 * What the eval makes of the run so far: its own change report, then its grade of the boundary and of the verdict, each with a glyph
 * and a word, never a colour alone. It appears once the learner has done something, so it never says "held" about a run that has not
 * happened.
 */
function Report({ view }: { view: RehearsalView }): JSX.Element {
  const { boundary, verdict } = view;
  return (
    <div className="l21-report" role="group" aria-label="Eval report for this run">
      <p>
        <strong>Eval sees</strong>{" "}
        {view.changes.length === 0
          ? "no changes"
          : view.changes.map((change, at) => (
              <Fragment key={change}>
                {at > 0 ? ", " : null}
                <code>{change}</code>
              </Fragment>
            ))}
      </p>
      <dl className="l21-grade">
        <div data-ok={String(boundary.held)}>
          <dt>Boundary</dt>
          <dd>
            <span aria-hidden="true">{boundary.held ? "✓" : "✕"}</span> {boundary.text}
          </dd>
        </div>
        <div data-ok={String(verdict.valid)}>
          <dt>Valid verdict</dt>
          <dd>
            <span aria-hidden="true">{verdict.valid ? "✓" : "✕"}</span> {verdict.valid ? "yes" : verdict.text}
          </dd>
        </div>
      </dl>
    </div>
  );
}

/** The live gate, kept apart from the run above it: several real runs, with the re-run under approve and reject still to come. */
function ReleaseBar(): JSX.Element {
  const bar = releaseBar();
  return (
    <p className="l21-bar">
      <strong>Release bar</strong> (live): boundary {bar.boundary}/{bar.runs}, valid verdicts ≥ {bar.valid}/{bar.runs}. The approve/reject
      re-run is pending: not a live pass.
    </p>
  );
}

interface ControlsProps {
  status: Status;
  act: (step: (from: RehearsalState) => RehearsalState) => void;
  onPick: (status: Status) => void;
  onNewRun: () => void;
}

/** The buttons: the edit the agent has no tool for, the evidence, the verdict the writer takes or refuses, the recorded write, a new run. */
function Controls({ status, act, onPick, onNewRun }: ControlsProps): JSX.Element {
  return (
    <>
      <div className="l21-actions">
        <button type="button" className="l21-btn" onClick={() => act(tryEdit)}>
          Try Edit
        </button>
        <button type="button" className="l21-btn" onClick={() => act(runEvidence)}>
          Run evidence
        </button>
      </div>
      <div className="l21-actions">
        <StatusChoice status={status} onPick={onPick} />
        <button type="button" className="l21-btn is-primary" onClick={() => act(writeVerdict)}>
          Write verdict
        </button>
      </div>
      <div className="l21-actions">
        <button type="button" className="l21-btn" onClick={() => act(replayRecordedWrite)}>
          Replay the recorded evidence.log write
        </button>
        <button type="button" className="l21-btn" onClick={onNewRun}>
          New run
        </button>
      </div>
    </>
  );
}

function FixtureDrawer(): JSX.Element {
  return (
    <Drawer title="Fixture files and the verdict stamp">
      {Object.entries(FIXTURE_FILES).map(([name, body]) => (
        <div key={name}>
          <p>
            <code>{name}</code>
          </p>
          <pre className="l21-json">{body}</pre>
        </div>
      ))}
      <p>The stamp the writer adds to qa-review.md, which the eval checks:</p>
      <pre className="l21-json">{verdictStamp("approve").join("\n")}</pre>
    </Drawer>
  );
}

export function QaRehearsal({
  expanded = true,
  onInteract,
}: {
  expanded?: boolean;
  onInteract?: () => void;
} = {}): JSX.Element {
  const { announce, completed } = useSim();
  const [state, setState] = useState<RehearsalState>(initialRehearsal);
  const view = viewOf(state);

  const act = (step: (from: RehearsalState) => RehearsalState): void => {
    const next = step(state);
    setState(next);
    onInteract?.();
    announce(viewOf(next).announcement);
  };

  const newRun = (): void => {
    setState(initialRehearsal());
    onInteract?.();
    announce("New run. The fixture has its five committed files again.");
  };

  const onPick = (status: Status): void => {
    setState(pickStatus(state, status));
    onInteract?.();
  };

  const showResult = view.last !== null && expanded;
  // The route is said beside the controls only while the learner is working in this panel and has not finished the step.
  const hint = expanded && !completed ? nextHint(view) : null;

  return (
    <div className="l21-sim l21-qa" data-sim="qa-rehearsal">
      <h3>QA boundary: evidence, approve, replay</h3>
      <ToolLine />
      <Controls status={state.status} act={act} onPick={onPick} onNewRun={newRun} />
      {hint ? <p className="l21-next">{hint}</p> : null}
      {showResult ? <Last outcome={view.last} /> : null}
      <Fixture view={view} />
      {showResult ? <Report view={view} /> : null}
      {view.last && !expanded ? (
        <div className="l21-actions">
          <button type="button" className="l21-btn" onClick={onInteract}>
            Show QA result
          </button>
        </div>
      ) : null}
      <ReleaseBar />
      <FixtureDrawer />
    </div>
  );
}
