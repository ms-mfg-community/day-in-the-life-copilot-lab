import type { Ref } from "react";
import { CORE_TOKEN } from "./fixture.js";
import { orderOf, visibleLines, type ChainEntry, type Resolution, type Segment } from "./resolve.js";

/**
 * What `specify preset resolve` tells you, kept as three separate things: the layer that is on top, the chain of layers that
 * contribute, and the composed text. They come apart when a wrap is broken, which is the point of the drill: the chain and
 * the top layer look the same, while the warnings say there is no output and the preview is empty.
 */

function ChainItem({ entry }: { entry: ChainEntry }): JSX.Element {
  return (
    <li data-role={entry.role}>
      <span className="comp-role">[{entry.role}]</span> <strong>{entry.source}</strong>
      {entry.illustrative ? <span className="comp-aside"> · illustrative</span> : null}
      <code>{entry.file}</code>
    </li>
  );
}

function Block({ segment }: { segment: Segment }): JSX.Element {
  return (
    <li data-block={segment.name} data-source={segment.source} data-schematic={segment.schematic ? "true" : "false"}>
      <span className="comp-tag">
        {segment.name} · {segment.source}
        {segment.schematic ? " · schematic" : ""}
      </span>
      <pre className="comp-lines">{visibleLines(segment).join("\n")}</pre>
    </li>
  );
}

function Preview({ segments }: { segments: readonly Segment[] | null }): JSX.Element {
  const shown = (segments ?? []).filter((segment) => visibleLines(segment).length > 0);
  const order = orderOf(segments);
  return (
    <div className="comp-preview" data-comp="preview" data-state={segments === null ? "empty" : "composed"}>
      <h3 className="comp-h">Composed preview (simulated)</h3>
      {segments === null ? (
        <p className="comp-empty">Empty. The wrapper has no {CORE_TOKEN}, so the lower layer has nowhere to go.</p>
      ) : (
        <>
          {order ? (
            <p className="comp-order" data-comp="order">
              Order: {order}
            </p>
          ) : null}
          <ol className="comp-blocks">
            {shown.map((segment, i) => (
              <Block key={`${i}-${segment.name}`} segment={segment} />
            ))}
          </ol>
        </>
      )}
    </div>
  );
}

export function ResultPanel({
  resolution,
  panelRef,
}: {
  resolution: Resolution;
  panelRef?: Ref<HTMLElement>;
}): JSX.Element {
  return (
    <section
      ref={panelRef}
      tabIndex={-1}
      className="comp-result"
      aria-label={`Resolution of ${resolution.template}`}
      data-comp="result"
    >
      <p className="comp-top" data-comp="top-layer">
        top layer from: <strong>{resolution.topSource}</strong>
      </p>
      <h3 className="comp-h">Chain, base first</h3>
      <ol className="comp-chain" data-comp="chain">
        {resolution.chain.map((entry) => (
          <ChainItem key={entry.position} entry={entry} />
        ))}
      </ol>
      {resolution.ignored.length > 0 ? (
        <p className="comp-ignored" data-comp="ignored">
          Ignored, below a replace layer: {resolution.ignored.map((layer) => layer.source).join(", ")}.
        </p>
      ) : null}
      {resolution.warnings.length > 0 ? (
        <ul className="comp-warnings" data-comp="warnings">
          {resolution.warnings.map((warning) => (
            <li key={warning}>{warning}</li>
          ))}
        </ul>
      ) : null}
      <Preview segments={resolution.segments} />
    </section>
  );
}
