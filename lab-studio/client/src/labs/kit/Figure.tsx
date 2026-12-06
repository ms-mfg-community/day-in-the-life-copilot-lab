import { useState, type ReactNode } from "react";
import type { FigureAsset } from "./assets";
import { Enlarge } from "./Enlarge";
import "./kit.css";

/**
 * A picture the real lab shows, in the manual: the image, a caption with Enlarge, and a text description for anyone who
 * cannot see it. In the ~454 px manual column a 1600x920 capture is far too small to read, so Enlarge opens it in a dialog
 * at Fit, 100% or 150% inside a scrollable viewport. The figure itself adds no motion: the animation, and its respect for
 * prefers-reduced-motion, are the SVG's own.
 */

const WIDTH = 1600;
const HEIGHT = 920;

type Zoom = "fit" | "100" | "150";

const ZOOMS: readonly { id: Zoom; label: string }[] = [
  { id: "fit", label: "Fit" },
  { id: "100", label: "100%" },
  { id: "150", label: "150%" },
];

/** The enlarged picture and its zoom buttons. Mounted fresh each time the dialog opens, so it always opens at Fit. */
function Viewer({ figure }: { figure: FigureAsset }): JSX.Element {
  const [zoom, setZoom] = useState<Zoom>("fit");
  return (
    <>
      <div className="kit-zoom" role="group" aria-label="Zoom">
        {ZOOMS.map((option) => (
          <button
            key={option.id}
            type="button"
            aria-pressed={zoom === option.id}
            onClick={() => setZoom(option.id)}
          >
            {option.label}
          </button>
        ))}
        <span className="kit-zoom-hint">For labels, choose 100%, then scroll the image.</span>
      </div>
      {/* tabIndex makes the scrolling region reachable from the keyboard. */}
      <div className="kit-viewport" tabIndex={0} role="region" aria-label="Enlarged figure, scrollable">
        <img
          className={`kit-zoom-${zoom}`}
          src={figure.src}
          alt={figure.title}
          width={WIDTH}
          height={HEIGHT}
        />
      </div>
    </>
  );
}

export function Figure({
  figure,
  caption,
}: {
  figure: FigureAsset;
  caption: ReactNode;
}): JSX.Element {
  return (
    <figure className="kit-figure">
      <img
        src={figure.src}
        alt={figure.title}
        width={WIDTH}
        height={HEIGHT}
        loading="lazy"
      />
      <figcaption>
        <span className="kit-figure-cap">{caption}</span>
        <Enlarge title={figure.title}>
          <Viewer figure={figure} />
        </Enlarge>
      </figcaption>
      <details className="kit-figure-desc">
        <summary>Text description</summary>
        <p>{figure.description}</p>
      </details>
    </figure>
  );
}
