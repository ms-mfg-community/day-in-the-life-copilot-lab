import { useState } from "react";
import { useSim } from "../../kit";
import { ExitChip, OutRows } from "./CatalogParts.js";
import {
  INIT_STEPS,
  initAnnouncement,
  initBlocks,
  initialInit,
  reduceInit,
  stepState,
  type InitBlock,
  type InitScene,
  type InitStep,
} from "./init.js";
import "./green-exit.css";

/**
 * The green-exit drill: run `specify init demo --preset <url>`, see it warn and exit 0, then check what the project holds.
 * `GreenExitView` draws an InitScene (init.ts) and nothing else decides anything here. `GreenExit` holds the scene and sits inside
 * the step's SimFrame, which owns Reset and the live region. Nothing is fetched: the repair is the form to run, shown and not run.
 */

/** A step's output: its rows, the exit code it ended with, and the lesson it ends on. The repair has no exit: it was not run. */
const BLOCK_LABELS: Readonly<Record<InitBlock["id"], string>> = {
  init: "Output of specify init",
  list: "Output of specify preset list",
  repair: "The correct command, not run",
};

function BlockView({ block }: { block: InitBlock }): JSX.Element {
  return (
    <div className="cat-blk" role="group" data-block={block.id} aria-label={BLOCK_LABELS[block.id]}>
      {block.heading ? (
        <div className="cat-heading" data-cat="heading">
          {block.heading}
        </div>
      ) : null}
      <OutRows rows={block.rows} />
      {block.exit === null ? null : <ExitChip code={block.exit} />}
      {block.verdict ? (
        <div className="cat-verdict" data-cat="verdict">
          {block.verdict}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Every step is a button. Only the next one acts: the others say so with aria-disabled, which keeps them focusable, so a click on
 * a step that is not yet reachable is answered through the live region instead of lost.
 */
export function GreenExitView({ scene, onStep }: { scene: InitScene; onStep: (step: InitStep) => void }): JSX.Element {
  return (
    <div className="cat" data-cat="green-exit" data-stage={scene.stage}>
      <ol className="cat-steps" aria-label="Steps, in order" data-cat="init-steps">
        {INIT_STEPS.map((label, i) => {
          const step = i as InitStep;
          const state = stepState(scene, step);
          return (
            <li key={label} data-state={state} aria-current={state === "next" ? "step" : undefined}>
              <button
                type="button"
                className="cat-btn"
                aria-disabled={state !== "next"}
                aria-label={state === "done" ? `${label} (done)` : undefined}
                onClick={() => onStep(step)}
              >
                {label}
              </button>
            </li>
          );
        })}
      </ol>
      {initBlocks(scene).map((block) => (
        <BlockView key={block.id} block={block} />
      ))}
    </div>
  );
}

export function GreenExit(): JSX.Element {
  const { announce } = useSim();
  const [scene, setScene] = useState<InitScene>(initialInit);

  const act = (step: InitStep): void => {
    const next = reduceInit(scene, step);
    setScene(next);
    announce(initAnnouncement(scene, next, step));
  };

  return <GreenExitView scene={scene} onStep={act} />;
}
