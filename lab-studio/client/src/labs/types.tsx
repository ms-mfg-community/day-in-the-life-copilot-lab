import type { ReactNode } from "react";
import type { StepKind } from "../types";

export interface LabStep {
  /** Stable key for progress tracking, e.g. "lab01/explore". */
  key: string;
  title: string;
  kind: StepKind;
  /** Server-side verification id; omit for read-only steps (manual mark-complete). */
  verifyId?: string;
  /** The step completes through an in-body Quiz instead of a verify/mark-read card. */
  quiz?: boolean;
  /** Completes in the browser through a SimFrame bound to this key. A verifyId becomes an optional signed-in bench check. */
  simCompletes?: boolean;
  /** Leads with the real tool: a RunOrReplay, or a recorded SimFrame, bound to this key. With a workspace Verify completes the step, without one the recording does. */
  runsForReal?: boolean;
  body: ReactNode;
}

export interface Lab {
  id: string;
  number: string;
  title: string;
  tagline: string;
  steps: LabStep[];
}
