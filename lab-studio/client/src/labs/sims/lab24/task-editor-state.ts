import { T014 } from "./fixture-task";
import type { TaskPrompt } from "./task-rules";

/**
 * The break-and-repair editor's decisions, as a pure state machine: which extra files the learner has taken on, and what they typed in
 * tier. The task starts as the healthy T014 the bench card writes, so repairing it, or resetting, gives back the exact dispatch the bench
 * prints. ./task-editor-view turns this into words and the component only draws that.
 *
 * It is a simulated subset on purpose: two fields can be edited. The files to take on are a fixed few, so no free text can build a state
 * the checks in ./task-rules were not written for; the tier is typed, because a model ID pasted into it is the real mistake.
 */

/** The file on T014's own task line: always owned, and never one of the choices. */
export const PRIMARY_FILE: string = T014.owned_files[0] ?? "";

/**
 * Files a task like this tends to grow to cover: the route, the repo and its tests, all in the studio's workspace. The last is one of T014's
 * do-not-modify paths, so taking it on is the break that is not about how many files there are.
 */
export const CANDIDATE_FILES: readonly string[] = [
  "src/routes/students.ts",
  "src/repos/student-repo.ts",
  "tests/student-repo.test.ts",
  "src/entities/course.ts",
];

/** A tier or a model ID is a short word with dots, dashes and underscores in it, so nothing else is let into the field. */
export const MAX_TIER_LENGTH = 40;
export const sanitizeTier = (value: string): string => value.replace(/[^A-Za-z0-9._-]/g, "").slice(0, MAX_TIER_LENGTH);

export interface EditorState {
  /** The extra files taken on, in the order the learner took them. */
  added: readonly string[];
  /** What the tier field holds, as typed. */
  tier: string;
}

export const initialEditor: EditorState = { added: [], tier: T014.tier };

export type EditorAction =
  | { type: "toggle"; file: string }
  | { type: "tier"; value: string }
  | { type: "repair"; field: "owned_files" | "tier" };

export function editorReducer(state: EditorState, action: EditorAction): EditorState {
  switch (action.type) {
    case "toggle": {
      if (!CANDIDATE_FILES.includes(action.file)) return state;
      const added = state.added.includes(action.file)
        ? state.added.filter((file) => file !== action.file)
        : [...state.added, action.file];
      return { ...state, added };
    }
    case "tier": {
      const tier = sanitizeTier(action.value);
      return tier === state.tier ? state : { ...state, tier };
    }
    case "repair":
      if (action.field === "owned_files") return state.added.length === 0 ? state : { ...state, added: [] };
      return state.tier === initialEditor.tier ? state : { ...state, tier: initialEditor.tier };
  }
}

/** T014 with the learner's edits: the prompt the checks run on and the YAML shows. */
export function promptOf(state: EditorState): TaskPrompt {
  return { ...T014, owned_files: [PRIMARY_FILE, ...state.added], tier: state.tier };
}
