import { Controls, WorkPanel } from "./RunnerControls";
import { ArtifactPanel, QaPanel, QaPending, RequiredLines, ResultBox, StateBox } from "./RunnerPanels";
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
  // The slot above the controls: QA's verdict once QA has run, the last command's artifact before that, and before the first click
  // (no run, no report) a baseline that says so.
  const evidence = qa ? <QaPanel qa={qa} /> : lastCommand ? <ArtifactPanel stepId={lastCommand} /> : <QaPending />;
  return (
    <div className="wfr">
      <RunHeader />
      <StepList state={state} />
      {evidence}
      {pausedAtQa ? (
        <>
          <WorkPanel state={state} dispatch={dispatch} focusTarget qaApproved={qaApproved} />
          <ResultBox state={state} />
          <Controls state={state} dispatch={dispatch} qa={qa} workFirst resumePrimary={qaApproved} />
        </>
      ) : (
        <>
          <Controls state={state} dispatch={dispatch} qa={qa} />
          <ResultBox state={state} />
          {canWork(state) ? <WorkPanel state={state} dispatch={dispatch} qaApproved={qaApproved} /> : null}
        </>
      )}
      <StateBox state={state} />
      <RequiredLines />
    </div>
  );
}
