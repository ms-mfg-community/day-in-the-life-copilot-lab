import { T014 } from "./fixture-task";
import { PRIMARY_FILE, type EditorAction, type EditorState } from "./task-editor-state";
import { viewOf, type EditorView } from "./task-editor-view";
import { MAX_OWNED_FILES } from "./task-rules";

/**
 * What the break-and-repair editor draws: the owned-files choices, the tier field, and the result below them. Each is a plain function of
 * the view in ./task-editor-view, which decides everything. Every control is a real button or a labelled field, a toggle carries
 * aria-pressed, and every problem is a sentence beside a mark, so colour is never the only signal. Nothing here reads the window or the
 * document while rendering.
 */

type Act = (action: EditorAction) => void;

/**
 * The control a repair hands keyboard focus to. Repair is the one button here that disappears once it has worked, and a keyboard user who
 * had pressed it would be left on nothing, so the editor moves focus to the first control of the field it repaired. `id` is the editor's own.
 */
export const focusTargetId = (field: "owned_files" | "tier", id: string): string =>
  field === "tier" ? `${id}-tier-input` : `${id}-owned-first`;

/** A field's problems, in the validator's words, with the one button that puts that field back. */
function Problems({ id, items, onRepair }: { id: string; items: readonly string[]; onRepair: () => void }): JSX.Element | null {
  if (items.length === 0) return null;
  return (
    <div className="ted-problems" data-ted="problems">
      <ul id={id}>
        {items.map((text) => (
          <li key={text} data-ted="error">
            <span aria-hidden="true">✕ </span>
            {text}
          </li>
        ))}
      </ul>
      <button type="button" className="l24-btn" aria-describedby={id} onClick={onRepair}>
        Repair
      </button>
    </div>
  );
}

/**
 * The file on the task line, always owned, and the files the learner can take on, one of which is protected. At the limit of three it says
 * that any further file is a 4th owned file, which is the one the validator refuses.
 */
export function OwnedFiles({ view, act, id }: { view: EditorView; act: Act; id: string }): JSX.Element {
  return (
    <fieldset className="ted-field" data-ted="owned_files" aria-describedby={view.ownedProblems.length > 0 ? id : undefined}>
      <legend className="ted-legend">
        <code>owned_files</code>
        <span data-ted="count">
          {view.ownedCount} of {MAX_OWNED_FILES} allowed
        </span>
      </legend>
      <div className="ted-chips">
        <span className="ted-locked" data-ted="locked">
          <span aria-hidden="true">🔒 </span>
          <code>{PRIMARY_FILE}</code>
          <span className="l24-soft">on the task line</span>
        </span>
        {view.files.map((file, at) => (
          <button
            key={file.path}
            id={at === 0 ? `${id}-first` : undefined}
            type="button"
            className="l24-btn ted-file"
            aria-pressed={file.pressed}
            onClick={() => act({ type: "toggle", file: file.path })}
          >
            {file.path}
          </button>
        ))}
      </div>
      <p className="l24-soft">
        do_not_modify: <code>{T014.do_not_modify.join(", ")}</code>
      </p>
      {view.ownedCount === MAX_OWNED_FILES ? (
        <p className="l24-soft" data-ted="limit">
          Limit reached: any further file is a 4th owned file.
        </p>
      ) : null}
      <Problems id={id} items={view.ownedProblems} onRepair={() => act({ type: "repair", field: "owned_files" })} />
    </fieldset>
  );
}

/** The tier, typed, because a model ID pasted into it is the real mistake. The fallback tier is shown and not editable. */
export function TierField({ value, view, act, id }: { value: string; view: EditorView; act: Act; id: string }): JSX.Element {
  const invalid = view.tierProblems.length > 0;
  return (
    <div className="ted-field" data-ted="tier">
      <label className="ted-legend" htmlFor={`${id}-input`}>
        <code>tier</code>
      </label>
      <input
        id={`${id}-input`}
        className="l24-input"
        type="text"
        value={value}
        autoComplete="off"
        spellCheck={false}
        maxLength={40}
        aria-invalid={invalid ? true : undefined}
        aria-describedby={invalid ? id : undefined}
        onChange={(event) => act({ type: "tier", value: event.target.value })}
      />
      <p className="l24-soft">
        fallback_tier: <code>{T014.fallback_tier}</code>
      </p>
      <Problems id={id} items={view.tierProblems} onRepair={() => act({ type: "repair", field: "tier" })} />
    </div>
  );
}

/** Blocked while the validator rejects the task, and says how to get the preview back; otherwise the dispatch the registry resolves from the tier names. */
export function Outcome({ view }: { view: EditorView }): JSX.Element {
  const preview = view.preview;
  if (!preview) {
    return (
      <div className="l24-result is-bad" data-ted="blocked">
        <p>
          <span className="l24-tag">✕ Preview blocked.</span> Fix every fault above before moving on, or Reset. Repair restores the preview.
        </p>
      </div>
    );
  }
  return (
    <div className="l24-result is-ok" data-ted="preview">
      <p className="ted-caption">
        <span className="l24-tag">✓ Registry-resolved dispatch preview.</span> Nothing ran.
      </p>
      <p data-ted="resolution">
        tier <code>{preview.tier}</code> → <code>{preview.model}</code>, fallback_tier <code>{preview.fallbackTier}</code> →{" "}
        <code>{preview.fallbackModel}</code>
      </p>
      <details className="l24-more">
        <summary>Dispatch JSON</summary>
        <pre className="l24-pre" data-ted="dispatch">
          {preview.dispatch}
        </pre>
      </details>
    </div>
  );
}

/** The whole editor for one state: the two fields, the result, and the two drawers. The prompt's drawer exists only once the task passes. */
export function EditorBody({ state, act, id }: { state: EditorState; act: Act; id: string }): JSX.Element {
  const view = viewOf(state);
  return (
    <div className="l24 ted">
      <OwnedFiles view={view} act={act} id={`${id}-owned`} />
      <TierField value={state.tier} view={view} act={act} id={`${id}-tier`} />
      <Outcome view={view} />
      <details className="l24-more">
        <summary>Generated YAML</summary>
        <pre className="l24-pre" data-ted="yaml">
          {view.yaml}
        </pre>
      </details>
      {view.promptText === undefined ? null : (
        <details className="l24-more">
          <summary>Plain-language prompt</summary>
          <pre className="l24-pre" data-ted="prompt">
            {view.promptText}
          </pre>
          <p className="l24-soft">
            Acceptance is the instruction for judging the result. The preview did not run <code>{T014.acceptance.command}</code>.
          </p>
        </details>
      )}
    </div>
  );
}
