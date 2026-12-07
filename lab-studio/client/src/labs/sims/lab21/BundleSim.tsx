import { useState } from "react";
import { LoadLifecycle } from "./LoadLifecycle";
import { PreflightPanel } from "./PreflightPanel";
import { QaRehearsal } from "./QaRehearsal";
import "./lab21-base.css";

/**
 * Coordinates the three panels inside lab21/bundle's single SimFrame so only the active panel keeps its
 * expanded result open while the learner moves through the route (walk -> QA rehearsal -> preflight).
 */
export type BundlePanel = "lifecycle" | "qa" | "preflight";

export function BundleSim(): JSX.Element {
  const [active, setActive] = useState<BundlePanel>("lifecycle");
  return (
    <div className="l21-bundle">
      <div
        className="l21-panel"
        data-panel="lifecycle"
        data-expanded={String(active === "lifecycle")}
        onClickCapture={() => setActive("lifecycle")}
      >
        <LoadLifecycle onInteract={() => setActive("lifecycle")} />
      </div>
      <div
        className="l21-panel"
        data-panel="qa"
        data-expanded={String(active === "qa")}
      >
        <QaRehearsal expanded={active === "qa"} onInteract={() => setActive("qa")} />
      </div>
      <div
        className="l21-panel"
        data-panel="preflight"
        data-expanded={String(active === "preflight")}
      >
        <PreflightPanel onInteract={() => setActive("preflight")} />
      </div>
    </div>
  );
}
