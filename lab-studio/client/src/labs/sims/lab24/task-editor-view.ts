import { T014 } from "./fixture-task";
import { CANDIDATE_FILES, promptOf, type EditorAction, type EditorState } from "./task-editor-state";
import { MAX_OWNED_FILES, dispatchOf, isProtected, problems, renderPrompt, yamlOf, type Problem } from "./task-rules";

/**
 * What the break-and-repair editor shows, as plain data derived from its state: the file choices, each field's problems in the
 * validator's own words, whether the preview is blocked, and, when it is not, the registry-resolved dispatch. The component draws this
 * and decides nothing.
 */

export interface FileChoice {
  path: string;
  /** Taken on as an owned file. */
  pressed: boolean;
  /** One of the task's do-not-modify paths: taking it on is an overlap. */
  protectedPath: boolean;
}

/** The dispatch the registry resolves from the tier names. It is a preview of `--dispatch`; nothing is dispatched. */
export interface PreviewView {
  tier: string;
  model: string;
  fallbackTier: string;
  fallbackModel: string;
  /** The line `--dispatch` prints, byte for byte. */
  dispatch: string;
}

export interface EditorView {
  files: readonly FileChoice[];
  /** How many files the task owns now, the one on its task line included. */
  ownedCount: number;
  ownedProblems: readonly string[];
  /** The tier's problems, and the fallback tier's, which can only come from what was typed in tier. */
  tierProblems: readonly string[];
  /** Any problem blocks the preview. */
  blocked: boolean;
  preview: PreviewView | undefined;
  yaml: string;
  /** The plain-language prompt: only for a task the validator accepts. */
  promptText: string | undefined;
  /** The one sentence about where things stand. */
  message: string;
}

const messagesOf = (found: readonly Problem[], ...fields: Problem["field"][]): string[] =>
  found.filter((problem) => fields.includes(problem.field)).map((problem) => problem.message);

function messageOf(found: readonly Problem[], preview: PreviewView | undefined): string {
  if (!preview) return `Preview blocked. ${found.map((problem) => problem.message).join(". ")}.`;
  return `No problems. Dispatch preview: tier ${preview.tier} resolves to ${preview.model}, fallback_tier ${preview.fallbackTier} to ${preview.fallbackModel}.`;
}

/** Everything the editor draws, from its state. */
export function viewOf(state: EditorState): EditorView {
  const prompt = promptOf(state);
  const found = problems(prompt, [T014.id]);
  const dispatch = found.length === 0 ? dispatchOf(prompt) : undefined;
  const preview: PreviewView | undefined = dispatch && {
    tier: dispatch.tier,
    model: dispatch.model,
    fallbackTier: prompt.fallback_tier,
    fallbackModel: dispatch.fallback_model,
    dispatch: JSON.stringify(dispatch),
  };
  return {
    files: CANDIDATE_FILES.map((path) => ({
      path,
      pressed: state.added.includes(path),
      protectedPath: isProtected(path, T014.do_not_modify),
    })),
    ownedCount: prompt.owned_files.length,
    ownedProblems: messagesOf(found, "owned_files"),
    tierProblems: messagesOf(found, "tier", "fallback_tier"),
    blocked: found.length > 0,
    preview,
    yaml: yamlOf(prompt),
    promptText: preview ? renderPrompt(prompt) : undefined,
    message: messageOf(found, preview),
  };
}

/** What is true of a view that a learner typing one more letter has not changed: which kinds of problem, not which value was typed. */
const signatureOf = (view: EditorView): string =>
  view.blocked
    ? `blocked:${view.ownedProblems.join("|")}:${view.tierProblems.map((text) => text.replace(/^tier .* is not a registry tier.*$/, "tier is not a registry tier")).join("|")}`
    : `ok:${view.preview?.tier ?? ""}:${view.ownedCount}`;

/**
 * What the polite live region should say after an action, or nothing. A toggle or a repair is one deliberate act and is always said. Typing
 * in tier changes the view with every letter, so it is said only when what is true changes: the preview becomes blocked, a different kind
 * of problem appears, or the preview comes back.
 */
export function announcementFor(action: EditorAction, before: EditorView, after: EditorView): string | undefined {
  if (action.type === "toggle") {
    const taken = after.files.find((file) => file.path === action.file)?.pressed ?? false;
    return `${taken ? "Took on" : "Dropped"} ${action.file}: ${after.ownedCount} of ${MAX_OWNED_FILES} files. ${after.message}`;
  }
  if (signatureOf(before) === signatureOf(after)) return undefined;
  return action.type === "repair" ? `Repaired. ${after.message}` : after.message;
}
