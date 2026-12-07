import { useRef, useState } from "react";
import { useSim } from "../../kit";
import { Controls } from "./Controls.js";
import { DrillPanel } from "./DrillPanel.js";
import { ResultPanel } from "./ResultPanel.js";
import { announcement, cycleComplete, initialScene, reduce, resolveScene, type Action, type Scene } from "./scene.js";
import "./composition.css";

/**
 * The Lab 22 composition explorer: pick a template, switch layers on and off, see which layer is on top, the chain, and the
 * composed text, then break the plan wrapper, reinstall, restore and reinstall. It renders a Scene (scene.ts) and nothing else
 * decides anything here. It sits inside the step's SimFrame, which owns Reset and the step's completion: the last reinstall of
 * the drill calls complete(), and no request leaves the browser.
 */
export function Composition(): JSX.Element {
  const { announce, complete } = useSim();
  const [scene, setScene] = useState<Scene>(initialScene);
  const layersRef = useRef<HTMLDivElement>(null);
  const resultRef = useRef<HTMLElement>(null);

  const act = (action: Action): void => {
    const next = reduce(scene, action);
    setScene(next);
    announce(announcement(scene, next, action));
    if (!cycleComplete(scene) && cycleComplete(next)) complete();
  };

  const inspectResult = (): void => {
    if (scene.template !== "plan-template") act({ type: "select", template: "plan-template" });
    resultRef.current?.scrollIntoView({ block: "start" });
    resultRef.current?.focus();
  };

  const showPlanLayers = (): void => {
    if (scene.template !== "plan-template") act({ type: "select", template: "plan-template" });
    layersRef.current?.scrollIntoView({ block: "start" });
    layersRef.current?.focus();
  };

  return (
    <div className="comp" data-comp="explorer">
      <Controls scene={scene} onAct={act} layersRef={layersRef} />
      <ResultPanel resolution={resolveScene(scene)} panelRef={resultRef} />
      <DrillPanel scene={scene} onAct={act} onInspectResult={inspectResult} onShowPlanLayers={showPlanLayers} />
    </div>
  );
}
