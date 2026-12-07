import { useReducer } from "react";
import { useSim } from "../../kit";
import { ApprovalsBody } from "./ApprovalsParts";
import { approvalsReducer, initialApprovals, type ApprovalsAction } from "./approvals-state";
import { messageFor } from "./approvals-view";
import "./lab24-controls.css";
import "./approvals.css";

/**
 * Lab 24's approvals timeline: Issue #101 and PR #42 as GitHub returned them, with the platform's own author, state and time on each item
 * and the marker body apart from them. Try Dana's marker and Casey's APPROVED review and the counter says why each is not counted, and that
 * neither adds a record; count the complete seed and it says five records, two invalid, 4/1/0, round 1 of 2. Everything it decides is the
 * pure state machine in ./approvals-state and the counter in ./approvals-logic; everything it says is ./approvals-view.
 *
 * Simulated: the snapshot is the lab's own fixture, bundled; nothing is fetched, posted or saved. It runs inside a SimFrame, which owns the
 * live region and Reset.
 */
export function Approvals({ onCount }: { onCount?: () => void } = {}): JSX.Element {
  const { announce } = useSim();
  const [state, dispatch] = useReducer(approvalsReducer, initialApprovals);

  /** Apply an action and say the outcome. Asking the same question again is answered again, so it is never silent. */
  const act = (action: ApprovalsAction): void => {
    dispatch(action);
    if (action.type === "count") onCount?.();
    announce(messageFor(action, approvalsReducer(state, action)));
  };

  return <ApprovalsBody state={state} act={act} />;
}
