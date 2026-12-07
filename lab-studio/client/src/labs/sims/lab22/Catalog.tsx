import { useState } from "react";
import { useSim } from "../../kit";
import { CommandButtons, ConfigChoices, InstalledLine, OutputPanel, SourcePanel, Strip } from "./CatalogParts.js";
import {
  catalogAnnouncement,
  idleCue,
  initialCatalog,
  outputOf,
  reduceCatalog,
  rerunLabel,
  type CatalogAction,
  type CatalogScene,
} from "./catalog-scene.js";

/**
 * The catalog simulation: start on the built-in catalogs, apply an org-only project config, re-declare community, and search and
 * install by ID as the config changes. `CatalogView` draws a CatalogScene (catalog-scene.ts) and nothing else decides anything
 * here. `Catalog` holds the scene and sits inside the step's SimFrame, which owns Reset and the live region. No request leaves
 * the browser.
 */
export function CatalogView({ scene, onAct }: { scene: CatalogScene; onAct: (action: CatalogAction) => void }): JSX.Element {
  return (
    <div className="cat" data-cat="catalog">
      <Strip config={scene.config} />
      <ConfigChoices config={scene.config} onPick={(config) => onAct({ type: "config", config })} />
      <SourcePanel config={scene.config} />
      <CommandButtons onRun={(command) => onAct({ type: "run", command })} />
      <OutputPanel output={outputOf(scene)} rerun={rerunLabel(scene)} idle={idleCue(scene.config)} />
      <InstalledLine scene={scene} />
    </div>
  );
}

export function Catalog(): JSX.Element {
  const { announce } = useSim();
  const [scene, setScene] = useState<CatalogScene>(initialCatalog);

  const act = (action: CatalogAction): void => {
    const next = reduceCatalog(scene, action);
    setScene(next);
    announce(catalogAnnouncement(scene, next, action));
  };

  return <CatalogView scene={scene} onAct={act} />;
}
