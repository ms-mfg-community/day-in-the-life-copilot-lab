import { FlowStepper } from "../../kit";
import { LIFECYCLE_ORDER, TURN_TOGGLE, lifecycleNodes, lifecycleOutcome } from "./lifecycle";

/**
 * How one turn loads the bundle's primitives, as the kit's FlowStepper walks it: Start turn lights the eager instructions, Match a skill
 * reveals qa-review on demand, Dispatch QA reveals its tool list, and one what-if turns a matching turn into one that matches no skill.
 * What each node says and what the what-if decides are pure data and a pure function in lifecycle.ts; the kit does the walking, the
 * keyboard, the inspector, Enlarge and the reduced-motion handling, so this draws nothing of its own.
 */

const NODES = lifecycleNodes();
const TOGGLES = [TURN_TOGGLE];

export function LoadLifecycle({ onInteract }: { onInteract?: () => void } = {}): JSX.Element {
  return (
    <FlowStepper
      title="Load order (example)"
      nodes={NODES}
      order={LIFECYCLE_ORDER}
      toggles={TOGGLES}
      outcome={lifecycleOutcome}
      onChange={onInteract}
    />
  );
}
