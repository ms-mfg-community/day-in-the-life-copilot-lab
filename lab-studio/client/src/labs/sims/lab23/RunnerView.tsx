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
  return (
    <div className="wfr">
      <RunHeader />
      <StepList state={state} />
      {qa ? <QaPanel qa={qa} /> : lastCommand ? <ArtifactPanel stepId={lastCommand} /> : null}
      <Controls state={state} dispatch={dispatch} />
      {canWork(state) ? <WorkPanel state={state} dispatch={dispatch} /> : null}
      <ResultBox state={state} />
      <StateBox state={state} />
      <RequiredLines />
    </div>
  );
}
