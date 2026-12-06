import { Controls, WorkPanel } from "./RunnerControls";
import { ArtifactPanel, QaPanel, RequiredLines, ResultBox, StateBox } from "./RunnerPanels";
import { RunHeader, StepList } from "./RunnerSteps";
import { lastCommandId, qaView } from "./run-state";
import { canWork, type RunnerAction, type RunnerState } from "./runner";
import "./runner.css";

/**
 * The runner for one state, as plain markup. It decides nothing: which controls show, what the diff says and which verdict is
 * on screen are all read off the state. WorkflowRunner holds the state and the keyboard focus; the tests render this.
 */
export function RunnerView({
  state,
  dispatch,
}: {
  state: RunnerState;
  dispatch: (action: RunnerAction) => void;
}): JSX.Element {
  const qa = qaView(state);
  const lastCommand = lastCommandId(state);
  const pausedAtQa = state.status === "paused" && canWork(state);
  const qaApproved = qa !== null && qa.verdict === "approve" && !qa.stale;
  return (
    <div className="wfr">
      <RunHeader />
      <StepList state={state} />
      {qa ? <QaPanel qa={qa} /> : lastCommand ? <ArtifactPanel stepId={lastCommand} /> : null}
      {pausedAtQa ? (
        <>
          <WorkPanel state={state} dispatch={dispatch} focusTarget qaApproved={qaApproved} />
          <ResultBox state={state} />
          <Controls state={state} dispatch={dispatch} workFirst resumePrimary={qaApproved} />
        </>
      ) : (
        <>
          <Controls state={state} dispatch={dispatch} />
          <ResultBox state={state} />
          {canWork(state) ? <WorkPanel state={state} dispatch={dispatch} qaApproved={qaApproved} /> : null}
        </>
      )}
      <StateBox state={state} />
      <RequiredLines />
    </div>
  );
}
