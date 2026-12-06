import { Drawer } from "../../kit";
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

function StepRow({ step, index, status }: { step: StepDef; index: number; status: StepStatus }): JSX.Element {
  const here = status === "next" || status === "asking" || status === "paused" || status === "failed";
  return (
    <li className={`wfr-step wfr-${status}`} aria-current={here ? "step" : undefined}>
      <span className="wfr-num">{index}</span>
      <code className="wfr-id">{step.id}</code>
      <Tags step={step} />
      {STATUS_TEXT[status] ? <span className="wfr-st">{STATUS_TEXT[status]}</span> : null}
    </li>
  );
}

/** The ten resolved steps, numbered the way state.json counts them, with earlier completed rows folded into history. */
export function StepList({ state }: { state: RunnerState }): JSX.Element {
  const entries = STEPS.map((step, index) => ({ step, index, status: stepState(state, index) }));
  let doneCount = 0;
  while (doneCount < entries.length && entries[doneCount]?.status === "done") doneCount += 1;
  const foldCount = doneCount >= 2 ? Math.min(doneCount, entries.length - 1) : 0;
  const folded = entries.slice(0, foldCount);
  const visible = entries.slice(foldCount);

  return (
    <div className="wfr-steps-wrap">
      {folded.length > 0 ? (
        <Drawer title={`${folded.length} completed steps (0–${folded.length - 1})`}>
          <ol className="wfr-steps" aria-label="Completed steps">
            {folded.map(({ step, index, status }) => (
              <StepRow key={step.id} step={step} index={index} status={status} />
            ))}
          </ol>
        </Drawer>
      ) : null}
      <ol className="wfr-steps" aria-label="The ten resolved steps, numbered by current_step_index">
        {visible.map(({ step, index, status }) => (
          <StepRow key={step.id} step={step} index={index} status={status} />
        ))}
      </ol>
      <p className="wfr-cap">
        Numbers are <code>current_step_index</code>, from 0. The base gates list no policy, so this rehearsal
        uses the documented default, <code>abort</code>.
      </p>
    </div>
  );
}
