import { CORE_TOKEN, PRESET_TEMPLATES } from "./fixture.js";
import {
  BROKEN_RESULT_SUMMARY,
  HIDDEN_BREAK_NOTE,
  HIDDEN_REPAIR_NOTE,
  breakHidden,
  breakShown,
  cycleComplete,
  drillLabels,
  drillStage,
  repairHidden,
  type Action,
  type Scene,
} from "./scene.js";

/**
 * The failure drill. Spec Kit copies a preset into the project when it is installed, and resolves from that copy, so editing
 * the fixture does nothing until the preset is reinstalled. Two files are shown, each with the state of its {CORE_TEMPLATE},
 * and the three moves: edit the source, restore it, reinstall. When the installed wrapper is broken or repaired but
 * plan-template does not read it (the preset off, or an override on top), one cue says why and jumps to plan-template's layers.
 */

const PLAN_FILE = PRESET_TEMPLATES["plan-template"].file;

function FileRow({
  label,
  where,
  file,
  present,
}: {
  label: string;
  where: "source" | "installed";
  file: string;
  present: boolean;
}): JSX.Element {
  return (
    <div className="comp-file" data-file={where} data-token={present ? "present" : "missing"}>
      <dt>{label}</dt>
      <dd>
        <code>{file}</code>
        <span className="comp-token">
          <span aria-hidden="true">{present ? "✓ " : "✕ "}</span>
          {CORE_TOKEN} {present ? "present" : "missing"}
        </span>
      </dd>
    </div>
  );
}

function Progress({ scene }: { scene: Scene }): JSX.Element {
  const stage = drillStage(scene);
  const labels = drillLabels(scene);
  return (
    <ol className="comp-steps" aria-label="Drill progress" data-comp="drill-steps">
      {labels.map((label, i) => {
        const state = i < stage ? "done" : i === stage ? "next" : "todo";
        return (
          <li key={i} data-state={state} aria-current={state === "next" ? "step" : undefined}>
            {label}
            {state === "done" ? <span className="comp-sr"> (done)</span> : null}
          </li>
        );
      })}
    </ol>
  );
}

export function DrillPanel({
  scene,
  onAct,
  onInspectResult,
  onShowPlanLayers,
}: {
  scene: Scene;
  onAct: (action: Action) => void;
  onInspectResult?: () => void;
  onShowPlanLayers?: () => void;
}): JSX.Element {
  return (
    <section className="comp-drill" aria-label="Wrapper drill" data-comp="drill">
      <h3 className="comp-h">Wrapper drill</h3>
      <dl className="comp-files">
        <FileRow
          label="Source wrapper"
          where="source"
          file={PLAN_FILE}
          present={scene.sourceHasToken}
        />
        <FileRow
          label="Installed copy"
          where="installed"
          file={PLAN_FILE}
          present={scene.installedHasToken}
        />
      </dl>
      <span className="comp-hint">Resolve reads the installed copy; reinstall refreshes it.</span>
      <div className="comp-group" role="group" aria-label="Drill moves">
        <button type="button" className="comp-move" onClick={() => onAct({ type: "edit-source" })}>
          Edit source wrapper
        </button>
        <button type="button" className="comp-move" onClick={() => onAct({ type: "restore-source" })}>
          Restore source wrapper
        </button>
        <button type="button" className="comp-move" onClick={() => onAct({ type: "reinstall" })}>
          Reinstall
        </button>
      </div>
      {breakShown(scene) ? (
        <div className="comp-broken-cue" data-comp="drill-broken">
          <span>{BROKEN_RESULT_SUMMARY}</span>
          {onInspectResult ? (
            <button type="button" className="comp-jump" onClick={onInspectResult}>
              Inspect result ↑
            </button>
          ) : null}
        </div>
      ) : null}
      {breakHidden(scene) ? (
        <div className="comp-hidden-cue" data-comp="drill-hidden">
          <span>{HIDDEN_BREAK_NOTE}</span>
          {onShowPlanLayers ? (
            <button type="button" className="comp-jump" onClick={onShowPlanLayers}>
              Show plan layers ↑
            </button>
          ) : null}
        </div>
      ) : null}
      {repairHidden(scene) ? (
        <div className="comp-hidden-cue" data-comp="drill-repair-hidden">
          <span>{HIDDEN_REPAIR_NOTE}</span>
          {onShowPlanLayers ? (
            <button type="button" className="comp-jump" onClick={onShowPlanLayers}>
              Show plan layers ↑
            </button>
          ) : null}
        </div>
      ) : null}
      <Progress scene={scene} />
      {cycleComplete(scene) ? (
        <span className="comp-done" data-comp="drill-done">
          ✓ Repaired: break, reinstall, restore, reinstall.
        </span>
      ) : null}
    </section>
  );
}
