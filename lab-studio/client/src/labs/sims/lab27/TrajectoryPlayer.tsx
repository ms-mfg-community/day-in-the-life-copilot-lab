import { useReducer } from "react";
import { Drawer, useSim } from "../../kit";
import { announcementFor } from "./announce";
import { Chain, CaseChoice, Controls, Rules, Stage, TrialNote, Verdict, type Act } from "./PlayerParts";
import { initialReplay, replayReducer, type ReplayState } from "./replay-state";
import { viewOf } from "./replay-view";
import "./player.css";
import "./player-board.css";

/**
 * The state and the view of the player, apart from the frame it sits in, so a test can render any state to markup.
 * It decides nothing: the state is the pure reducer in ./replay-state, everything it says is ./replay-view.
 *
 * The order is the exercise first: what is playing, the events (with their step buttons), the two what-ifs, the verdict and the
 * match chain, which is what has to be on a laptop's first screen (lab27.a1 in studio-sim-lab27.mjs measures it at 1366x768 and
 * 1440x900). The rule board and the choice of another trial follow, since neither is needed to watch a verdict flip.
 */
export function PlayerView({ state, act }: { state: ReplayState; act: Act }): JSX.Element {
  const view = viewOf(state);
  return (
    <div className="tp">
      <TrialNote state={state} />
      <Stage view={view} act={act} />
      <Controls state={state} act={act} />
      <Verdict verdict={view.verdict} />
      <Chain chain={view.chain} />
      <Drawer title="Rules"><Rules rules={view.rules} /></Drawer>
      <CaseChoice state={state} act={act} />
    </div>
  );
}

/**
 * The Lab 27 replay player: the learner delivers a recorded trial's events to the issued-call rule one at a time, watches the rule
 * match the dispatch, then cuts the trial before its first tool_result or makes the grader require completion, sees the verdict
 * flip, and resets to put the pass back. It runs inside a SimFrame, which owns the frame's own Reset, the live region and the
 * step's completion: the learner finishes the step by seeing the pass, causing a fail and restoring the pass.
 *
 * Simulated: the events are a recorded fixture, the rule is a TypeScript port of the real grader, and nothing here reads a file,
 * runs typed JavaScript, calls an API or writes anywhere. The two what-ifs are the Studio's own ideas, not options of the real script.
 */
export function TrajectoryPlayer(): JSX.Element {
  const { announce, complete } = useSim();
  const [state, dispatch] = useReducer(replayReducer, initialReplay);

  /** Apply an action, say where things stand, and finish the step the first time the learner has restored a pass they broke. */
  const act: Act = (action) => {
    const next = replayReducer(state, action);
    if (next === state) return;
    dispatch(action);
    announce(announcementFor(action, next));
    if (next.milestone === "restored" && state.milestone !== "restored") complete();
  };

  return <PlayerView state={state} act={act} />;
}
