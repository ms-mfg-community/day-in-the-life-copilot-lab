import { useStudio } from "../../store";

/** True while a workspace answers: always on the learner's own machine, and on the hosted site once it has started. */
export const useWorkspaceRunning = (): boolean => useStudio((s) => s.sessionMeta !== null);
