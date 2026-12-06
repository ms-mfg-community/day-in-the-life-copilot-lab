import { useEffect, useId, useReducer, useRef, useState, type KeyboardEvent } from "react";
import { useSim } from "../../kit";
import { DrillView } from "./DrillView";
import { WorkflowRunner } from "./WorkflowRunner";
import { initialState, reduce } from "./drill";
import { TABS, tabAfterKey, type TabId } from "./tabs";
import "./drill.css";

type IdOf = (id: TabId, part: "tab" | "panel") => string;

/** The tab buttons: one Tab stop (the selected tab), moved with Left, Right, Home and End, selection following focus. */
function TabStrip({ tab, onChoose, idOf }: { tab: TabId; onChoose: (id: TabId) => void; idOf: IdOf }): JSX.Element {
  const buttons = useRef<Partial<Record<TabId, HTMLButtonElement | null>>>({});

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const next = tabAfterKey(tab, event.key);
    if (next === null) return;
    event.preventDefault();
    onChoose(next);
    buttons.current[next]?.focus();
  };

  return (
    <div className="wfr-tabs" role="tablist" aria-label="Rehearsals" onKeyDown={onKeyDown}>
      {TABS.map(({ id, label }) => (
        <button
          key={id}
          type="button"
          role="tab"
          id={idOf(id, "tab")}
          className="wfr-tab"
          aria-selected={tab === id}
          aria-controls={idOf(id, "panel")}
          tabIndex={tab === id ? 0 : -1}
          ref={(element) => {
            buttons.current[id] = element;
          }}
          onClick={() => onChoose(id)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/**
 * The step's two rehearsals side by side as tabs: the runner (gates, reject, fix, resume) and the isolated "Try a broken overlay"
 * drill. The runner stays mounted while the drill is showing, hidden, so a half-finished run is where the learner left it; the
 * drill's state lives here, above its view, for the same reason. They share the frame's live region and nothing else: the drill
 * never reads or writes the runner's run. The frame's Reset remounts this, so both start over together.
 */
export function Rehearsal(): JSX.Element {
  const { announce } = useSim();
  const [tab, setTab] = useState<TabId>("run");
  const [drill, dispatch] = useReducer(reduce, undefined, initialState);
  const base = useId();

  // Not on the first render, and not when the learner only switches tab: only a drill action changes `seq`.
  useEffect(() => {
    if (drill.seq > 0) announce(drill.notice);
  }, [drill.seq, drill.notice, announce]);

  const idOf: IdOf = (id, part) => `${base}-${id}-${part}`;
  return (
    <div className="wfr-rehearsal">
      <TabStrip tab={tab} onChoose={setTab} idOf={idOf} />
      <div role="tabpanel" id={idOf("run", "panel")} aria-labelledby={idOf("run", "tab")} hidden={tab !== "run"}>
        <div className="wfr wfr-prompt">
          <p>Approve three gates, reject review-qa, fix the work outside the run, then resume the same gate.</p>
        </div>
        <WorkflowRunner />
      </div>
      <div role="tabpanel" id={idOf("drill", "panel")} aria-labelledby={idOf("drill", "tab")} hidden={tab !== "drill"}>
        {tab === "drill" ? <DrillView state={drill} dispatch={dispatch} /> : null}
      </div>
    </div>
  );
}
