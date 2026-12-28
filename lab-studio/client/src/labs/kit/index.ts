/**
 * The simulation kit: the pieces a lab builds its in-browser simulations from. Import from here, never from a
 * file inside the folder, so the kit can move things around. See "Simulation kit" in lab-studio/README.md.
 */
export { SimFrame, useSim } from "./SimFrame";
export type { SimApi, SimFrameProps } from "./SimFrame";
export { BenchDrawer, Drawer } from "./Drawer";
export { RunOrReplay, WithWorkspace } from "./RunOrReplay";
export type { RecordedRun, RunOrReplayProps } from "./RunOrReplay";
export { useWorkspaceRunning } from "./workspace";
export { Figure } from "./Figure";
export { TRACK5_FIGURES } from "./assets";
export type { FigureAsset, Track5FigureKey } from "./assets";
export { FlowStepper } from "./FlowStepper";
export type {
  FlowEdge,
  FlowNode,
  FlowOutcome,
  FlowSnapshot,
  FlowStepperProps,
  FlowToggle,
  FlowValues,
  OutcomeFn,
} from "./FlowStepper";
export { planCmdRun } from "./cmd-plan";
export type { CmdPlan } from "./cmd-plan";
