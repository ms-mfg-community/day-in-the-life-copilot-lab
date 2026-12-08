import {
  ABRIDGED,
  ADD_COMMAND,
  ENTER_COMMAND,
  INIT_COMMAND,
  LIST_COMMAND,
  NO_PRESETS,
  PROJECT_DIR,
  PROJECT_READY,
  URL_WARNING,
} from "./fixture-init.js";
import { line, type ExitCode, type OutLine } from "./out-line.js";

/**
 * The green-exit drill: `specify init demo --preset <url>` warns, carries on and exits 0, and the project it made has no preset.
 * Pure: how far the learner has got in, and what each step shows. The component only renders it.
 *
 * Three steps, in order. Each one shows what it printed and keeps what the one before it printed on screen, so the exit code and
 * the empty list sit in one view. Nothing is fetched and nothing is installed: the repair is shown as the form to run, not run.
 */

export const INIT_STEPS = ["Run init", "Check installed presets", "Show correct archive command"] as const;
export type InitStep = 0 | 1 | 2;
/** How many steps are done: 0 before the first, 3 after the last. */
export type Stage = 0 | 1 | 2 | 3;

export interface InitScene {
  readonly stage: Stage;
}

export const initialInit: InitScene = { stage: 0 };

export type StepState = "done" | "next" | "todo";

export const stepState = (scene: InitScene, step: InitStep): StepState =>
  step < scene.stage ? "done" : step === scene.stage ? "next" : "todo";

/** A step runs only when it is the next one: a step ahead is refused and one already run is not run again. */
export function reduceInit(scene: InitScene, step: InitStep): InitScene {
  return step === scene.stage ? { stage: (scene.stage + 1) as Stage } : scene;
}

// ── what each step shows ───────────────────────────────────────────────────────

export interface InitBlock {
  readonly id: "init" | "list" | "repair";
  /** A line above the rows that says where and when the commands apply, or null. */
  readonly heading: string | null;
  readonly rows: readonly OutLine[];
  /**
   * The exit code the block shows, or null when it shows none. Only init's is shown: it is the green the lesson turns on. The
   * list's is the same 0 and says nothing, and the repair is shown and not run.
   */
  readonly exit: ExitCode | null;
  /** What the block shows a learner, in the drill's own words, or null. */
  readonly verdict: string | null;
}

export const GREEN_VERDICT = "Project created; no preset installed.";
export const REPAIR_HEADING = `Inside ${PROJECT_DIR}/, after init (not run):`;
export const NOT_FETCHED = "Nothing is fetched or installed.";
export const PRESET_RULE = "init --preset never takes a URL.";

const initBlock = (): InitBlock => ({
  id: "init",
  heading: null,
  rows: [
    line("cmd", `$ ${INIT_COMMAND}`),
    line("warn", URL_WARNING),
    line("dim", ABRIDGED),
    line("ok", PROJECT_READY),
  ],
  exit: 0,
  verdict: null,
});

const listBlock = (): InitBlock => ({
  id: "list",
  heading: null,
  rows: [line("cmd", `${PROJECT_DIR}$ ${LIST_COMMAND}`), line("warn", NO_PRESETS), line("dim", ABRIDGED)],
  exit: null,
  verdict: GREEN_VERDICT,
});

const repairBlock = (): InitBlock => ({
  id: "repair",
  heading: REPAIR_HEADING,
  rows: [
    line("cmd", `$ ${ENTER_COMMAND}`),
    line("cmd", `$ ${ADD_COMMAND}`),
    line("dim", NOT_FETCHED),
    line("dim", PRESET_RULE),
  ],
  exit: null,
  verdict: null,
});

/** What the closed disclosure around the repair's two notes is called. */
export const COMMAND_NOTES_TITLE = "Command notes";

/**
 * The repair's two dim rows say what its commands are not doing, so they are kept whole and in order but one click away, and the
 * target and both commands stay on screen. The dim rows of the other blocks are the elision marker, which stays where it is.
 */
export function splitNotes(block: InitBlock): { readonly shown: readonly OutLine[]; readonly notes: readonly OutLine[] } {
  if (block.id !== "repair") return { shown: block.rows, notes: [] };
  return { shown: block.rows.filter((row) => row.tone !== "dim"), notes: block.rows.filter((row) => row.tone === "dim") };
}

/** Every step done so far, in order. */
export function initBlocks(scene: InitScene): readonly InitBlock[] {
  return [initBlock, listBlock, repairBlock].slice(0, scene.stage).map((make) => make());
}

// ── what a screen reader is told ───────────────────────────────────────────────

const STEP_SENTENCES: readonly [string, string, string] = [
  "Ran specify init with a URL as --preset. It printed a warning, then Project ready, and exited 0.",
  `In ${PROJECT_DIR}, specify preset list says ${NO_PRESETS} The green exit left no preset.`,
  `The correct form, run inside ${PROJECT_DIR} after init, is specify preset add --from the archive URL. Not run: nothing is fetched or installed.`,
];

/**
 * The sentence announced after a click. A step ahead of the next one says which to run first, and one already run says so;
 * neither changes the scene.
 */
export function initAnnouncement(prev: InitScene, next: InitScene, step: InitStep): string {
  if (next !== prev) return STEP_SENTENCES[step];
  return step > prev.stage ? `Run "${INIT_STEPS[prev.stage as InitStep]}" first.` : `${INIT_STEPS[step]} already ran.`;
}
