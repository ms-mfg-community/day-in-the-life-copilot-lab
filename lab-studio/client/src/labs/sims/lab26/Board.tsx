import { useReducer } from "react";
import { useSim } from "../../kit";
import { Controls, FixtureDetails, RowList, Source, Todo } from "./BoardParts.js";
import { boardReducer, initialBoard, isComplete, type BoardAction } from "./board-state.js";
import { messageOf, viewOf } from "./board-view.js";
import "./board.css";

/**
 * The Lab 26 SDLC board, driven by the learner: load a frozen fixture, apply Open, Closed or a label and watch the rows change,
 * then open the escaping inspector on a hostile title and see that it stays text. It sits inside a SimFrame, which owns Reset, the
 * live region and the step's completion: the step is complete once the learner has applied Open and Closed and inspected #999.
 *
 * Simulated: the rows come from the real workbench's own fixture and helpers, bundled and ported to the browser. Nothing here reads a
 * file or calls an API; the only thing it saves is the step's own completion, which the SimFrame records when `complete()` is called.
 * The pull requests, checks and workflow runs in the fixture are synthetic.
 */
export function Board(): JSX.Element {
  const { announce, complete } = useSim();
  const [state, dispatch] = useReducer(boardReducer, initialBoard);
  const view = viewOf(state);

  /** Apply an action, say what is on screen now, and finish the step the first time the learner has done all three things. */
  const act = (action: BoardAction): void => {
    const next = boardReducer(state, action);
    if (next === state) return;
    dispatch(action);
    announce(messageOf(next, action));
    if (isComplete(next) && !isComplete(state)) complete();
  };

  return (
    <div className="brd">
      <Todo items={view.todo} />
      <Source view={view} />
      <Controls view={view} act={act} />
      <p className="brd-summary" data-brd="summary">
        {view.summary}
      </p>
      <RowList view={view} act={act} />
      {view.note ? (
        <p className="brd-aside" data-brd="hidden-dependency">
          {view.note}
        </p>
      ) : null}
      <p className="brd-bundled" data-brd="bundled">
        computeReadiness, filterByLabel and escapeHtml are the bundled example, not your workspace code. Open and Closed
        are filterByState, which the shipped board lacks until you add it.
      </p>
      <FixtureDetails board={view.board} />
    </div>
  );
}
