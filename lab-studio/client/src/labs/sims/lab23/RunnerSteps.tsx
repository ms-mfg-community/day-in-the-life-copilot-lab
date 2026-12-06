import { RUN_ID, RUN_INPUT, STEPS, type StepDef } from "./fixture";
import { stepState, type RunnerState, type StepStatus } from "./runner";

/** What each step's row says about where the run is. Every state carries words and a symbol, never colour alone. */
const STATUS_TEXT: Record<StepStatus, string> = {
  done: "✓ done",
  next: "▸ next",
  asking: "▸ asking you",
  paused: "■ paused here",
  failed: "✕ failed",
  pending: "",
};

/** The layer a step came from and, for a gate, its policy. A base gate's policy is the documented default. */
function Tags({ step }: { step: StepDef }): JSX.Element {
  if (step.kind === "command") return <span className="wfr-tag">{step.layer}</span>;
  const { onReject, policy } = step.gate;
  return (
    <>
      <span className="wfr-tag">{step.layer}</span>
      <span className="wfr-tag wfr-gate-tag">gate</span>
      <span className="wfr-pol">
        {policy === "default" ? `on_reject ${onReject} (default)` : `on_reject ${onReject}`}
      </span>
    </>
  );
}

export function RunHeader(): JSX.Element {
  return (
    <p className="wfr-run">
      <strong>
        Run <code>{RUN_ID}</code>
      </strong>{" "}
      · input <code>spec</code> = “{RUN_INPUT}”
    </p>
  );
}

/** The ten resolved steps, numbered the way state.json counts them, with where the run stands. */
export function StepList({ state }: { state: RunnerState }): JSX.Element {
  return (
    <div className="wfr-steps-wrap">
      <ol className="wfr-steps" aria-label="The ten resolved steps, numbered by current_step_index">
        {STEPS.map((step, i) => {
          const status = stepState(state, i);
          const here = status === "next" || status === "asking" || status === "paused" || status === "failed";
          return (
            <li
              key={step.id}
              className={`wfr-step wfr-${status}`}
              aria-current={here ? "step" : undefined}
            >
              <span className="wfr-num">{i}</span>
              <code className="wfr-id">{step.id}</code>
              <Tags step={step} />
              {STATUS_TEXT[status] ? <span className="wfr-st">{STATUS_TEXT[status]}</span> : null}
            </li>
          );
        })}
      </ol>
      <p className="wfr-cap">
        Numbers are <code>current_step_index</code>, from 0. The base gates list no policy, so this rehearsal
        uses the documented default, <code>abort</code>.
      </p>
    </div>
  );
}
