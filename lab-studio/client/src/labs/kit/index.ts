/**
 * The simulation kit: the pieces a lab builds its in-browser simulations from. Import from here, never from a
 * file inside the folder, so the kit can move things around. See "Simulation kit" in lab-studio/README.md.
 */
export { SimFrame, useSim } from "./SimFrame";
export type { SimApi, SimFrameProps } from "./SimFrame";
export { BenchDrawer, Drawer } from "./Drawer";
