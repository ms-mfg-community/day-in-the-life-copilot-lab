import { useEffect, useId, useReducer, useRef } from "react";
import { useSim } from "../../kit";
import { EditorBody, focusTargetId } from "./TaskEditorParts";
import { editorReducer, initialEditor, type EditorAction } from "./task-editor-state";
import { announcementFor, viewOf } from "./task-editor-view";
import "./lab24-controls.css";
import "./task-editor.css";

/**
 * Lab 24's break-and-repair editor: T014's task prompt, with two fields the learner can edit and the validator's checks beside them. Take
 * on a fourth file, or a file the task must not touch, or type a model name where a tier belongs, and the field says what is wrong in the
 * validator's own words and the preview is blocked; repair it, or Reset the frame, and the exact dispatch comes back. Everything it decides
 * is the pure state machine in ./task-editor-state, the checks in ./task-rules, and everything it says is ./task-editor-view.
 *
 * Simulated, and a subset: it runs a few of validate-tasks.mjs's checks in the browser, resolves the dispatch from the registry's tiers
 * and reads and writes nothing. The acceptance command is shown as the instruction for judging the result; it is never run.
 */
export function TaskEditor(): JSX.Element {
  const { announce } = useSim();
  const [state, dispatch] = useReducer(editorReducer, initialEditor);
  const id = useId();
  /** Where focus goes once a repair has removed the Repair button that had it. */
  const refocus = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (refocus.current === undefined) return;
    document.getElementById(refocus.current)?.focus();
    refocus.current = undefined;
  }, [state]);

  /** Apply an edit and say what it did; an edit that changes nothing is neither applied nor said. */
  const act = (action: EditorAction): void => {
    const next = editorReducer(state, action);
    if (next === state) return;
    if (action.type === "repair") refocus.current = focusTargetId(action.field, id);
    dispatch(action);
    const said = announcementFor(action, viewOf(state), viewOf(next));
    if (said) announce(said);
  };

  return <EditorBody state={state} act={act} id={id} />;
}
