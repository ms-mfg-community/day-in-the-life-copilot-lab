import { useId } from "react";
import { Drawer } from "../../kit";
import { SAMPLE_FIX } from "./fixture-qa";
import { RUN_ID, type Choice, type StepDef } from "./fixture";
import {
  canAnswer,
  canNext,
  currentStep,
  type RunnerAction,
  type RunnerState,
} from "./runner";

type Dispatch = (action: RunnerAction) => void;
type GateStep = Extract<StepDef, { kind: "gate" }>;

/**
 * Where the learner acts: run the next command, answer the gate that is asking, resume a parked run, or read how the run
 * ended. A control appears only when its action applies, so nothing on this card can be pressed to no effect. The element
 * marked data-wfr-focus is where keyboard focus goes after each action, so the next decision is the next thing reached.
 */

const CHOICE_LABEL: Record<Choice, string> = { approve: "Approve", reject: "Reject" };

function ReadyPanel({ state, dispatch }: { state: RunnerState; dispatch: Dispatch }): JSX.Element {
  const step = currentStep(state);
  const command = step.kind === "command" ? step.command : "";
  return (
    <div className="wfr-act">
      <h3>{state.started ? `Next: run ${step.id}` : `Start run ${RUN_ID}: run ${step.id}`}</h3>
      <p className="wfr-label">
        <code>{command}</code> · simulated
      </p>
      <div className="wfr-btns">
        <button
          type="button"
          className="wfr-btn wfr-primary"
          data-wfr-focus
          onClick={() => dispatch({ type: "next" })}
        >
          Run next step
        </button>
      </div>
    </div>
  );
}

function policyText(step: GateStep): string {
  const { onReject, policy } = step.gate;
  if (onReject === "retry") return "on_reject: retry. A rejection parks the run on this gate.";
  return policy === "default"
    ? "on_reject: abort, the documented default. The base workflow sets no policy, so this rehearsal uses it: a rejection fails the run."
    : "on_reject: abort. A rejection fails the run.";
}

function GatePanel({ step, dispatch }: { step: GateStep; dispatch: Dispatch }): JSX.Element {
  const titleId = useId();
  return (
    <div className="wfr-act wfr-ask" role="group" aria-labelledby={titleId} tabIndex={-1} data-wfr-focus>
      <h3 id={titleId}>
        Gate <code>{step.id}</code> is asking
      </h3>
      {step.gate.message ? <p>“{step.gate.message}”</p> : null}
      <p className="wfr-label">{policyText(step)}</p>
      <div className="wfr-btns">
        {step.gate.answers.map((choice) => (
          <button
            key={choice}
            type="button"
            className="wfr-btn"
            onClick={() => dispatch({ type: "answer", choice })}
          >
            {CHOICE_LABEL[choice]}
          </button>
        ))}
      </div>
    </div>
  );
}

function PausedPanel({
  state,
  dispatch,
  workFirst,
  resumePrimary,
}: {
  state: RunnerState;
  dispatch: Dispatch;
  workFirst?: boolean;
  resumePrimary?: boolean;
}): JSX.Element {
  return (
    <div
      className="wfr-act wfr-park"
      tabIndex={workFirst ? undefined : -1}
      data-wfr-focus={workFirst ? undefined : ""}
    >
      <h3>
        Paused at <code>{currentStep(state).id}</code>, step index {state.index}
      </h3>
      <p>
        {workFirst
          ? "Parked without rewinding. Resume (early or after QA) re-asks this gate and never approves for you."
          : "Parked on this gate without rewinding. Resume asks this same gate again and never approves for you."}
      </p>
      <div className="wfr-btns">
        <button
          type="button"
          className={resumePrimary ? "wfr-btn wfr-primary" : "wfr-btn"}
          onClick={() => dispatch({ type: "resume" })}
        >
          Resume
        </button>
      </div>
    </div>
  );
}

function EndPanel({ state }: { state: RunnerState }): JSX.Element {
  const failed = state.status === "failed";
  return (
    <div className={`wfr-act ${failed ? "wfr-fail" : "wfr-ok"}`} tabIndex={-1} data-wfr-focus>
      <h3>
        {failed ? (
          <>
            Run failed at <code>{currentStep(state).id}</code>
          </>
        ) : (
          "Run completed"
        )}
      </h3>
      <p>
        {failed ? `${state.error ?? ""} The run stops here.` : "Every gate was answered."} Reset ↺ above starts
        over.
      </p>
    </div>
  );
}

export function Controls({
  state,
  dispatch,
  workFirst = false,
  resumePrimary = true,
}: {
  state: RunnerState;
  dispatch: Dispatch;
  workFirst?: boolean;
  resumePrimary?: boolean;
}): JSX.Element {
  const step = currentStep(state);
  if (canNext(state)) return <ReadyPanel state={state} dispatch={dispatch} />;
  if (canAnswer(state) && step.kind === "gate") return <GatePanel step={step} dispatch={dispatch} />;
  if (state.status === "paused") {
    return (
      <PausedPanel
        state={state}
        dispatch={dispatch}
        workFirst={workFirst}
        resumePrimary={resumePrimary}
      />
    );
  }
  return <EndPanel state={state} />;
}

/** Apply a fix and run QA again: both happen outside the run, so neither one touches the run's position. */
export function WorkPanel({
  state,
  dispatch,
  focusTarget = false,
  qaApproved = false,
}: {
  state: RunnerState;
  dispatch: Dispatch;
  focusTarget?: boolean;
  qaApproved?: boolean;
}): JSX.Element {
  const titleId = useId();
  const fixPrimary = focusTarget && !state.fixApplied;
  const refreshPrimary = focusTarget && state.fixApplied && !qaApproved;
  return (
    <section
      className="wfr-work"
      aria-labelledby={titleId}
      tabIndex={focusTarget ? -1 : undefined}
      data-wfr-focus={focusTarget ? "" : undefined}
    >
      <h3 id={titleId}>Work outside the run</h3>
      <p>No workflow command runs: change the code, then rerun QA.</p>
      <p className="wfr-label">Sample fix · {state.fixApplied ? "✓ applied" : "not applied yet"}</p>
      <div className="wfr-btns">
        <button
          type="button"
          className={fixPrimary ? "wfr-btn wfr-primary" : "wfr-btn"}
          aria-disabled={state.fixApplied ? true : undefined}
          onClick={() => {
            if (!state.fixApplied) dispatch({ type: "fix" });
          }}
        >
          Apply the sample fix
        </button>
        <button
          type="button"
          className={refreshPrimary ? "wfr-btn wfr-primary" : "wfr-btn"}
          onClick={() => dispatch({ type: "refresh-qa" })}
        >
          Refresh QA
        </button>
      </div>
      <Drawer title="Sample fix diff">
        <pre className="wfr-pre">{`- ${SAMPLE_FIX.removed}\n+ ${SAMPLE_FIX.added}\n+ ${SAMPLE_FIX.tests}`}</pre>
      </Drawer>
    </section>
  );
}
