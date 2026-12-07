import { useState } from "react";
import { Approvals } from "./Approvals";
import { Rework } from "./Rework";

/**
 * Coordinates the approvals timeline and the rework decision inside Step 2's SimFrame: the learner counts the timeline first to
 * establish Casey's valid QA rejection (Record 5) on file, and that unlocks the rework choices below it. Resetting the SimFrame
 * remounts this component, so both halves start over together.
 */
export function QaDecisionFlow(): JSX.Element {
  const [counted, setCounted] = useState(false);
  return (
    <>
      <Approvals onCount={() => setCounted(true)} />
      <Rework counted={counted} />
    </>
  );
}
