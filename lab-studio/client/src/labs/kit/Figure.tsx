import { useState, type ReactNode } from "react";
import type { FigureAsset } from "./assets";
import { Enlarge } from "./Enlarge";
import "./kit.css";

/**
 * A picture the real lab shows, in the manual: the image, a caption with Enlarge, and a text description for anyone who cannot
 * see it. In the ~454 px manual column a 1600x920 capture is far too small to read, so Enlarge opens it in a dialog at Fit, 100%
 * or 150% inside a scrollable viewport.
 *
 * The captures are animated SVGs, but all their motion is a few dashes running along short connectors and borders that pulse
 * faintly: under 1% of the picture changes, inline or enlarged. A Play animation control looked as if it did nothing, so the
 * figure shows the still copy of each (the same file with its animation switched off) everywhere and offers no motion at all.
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
function Viewer({ figure, src }: { figure: FigureAsset; src: string }): JSX.Element {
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
          src={src}
          alt={figure.title}
          width={WIDTH}
          height={HEIGHT}
        />
      </div>
    </>
  );
}

/** The figure: the still copy inline, Enlarge to read it, and its text description. */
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
        src={figure.stillSrc}
        alt={figure.title}
        width={WIDTH}
        height={HEIGHT}
        loading="lazy"
      />
      <figcaption>
        <span className="kit-figure-cap">{caption}</span>
        <Enlarge title={figure.title}>
          <Viewer figure={figure} src={figure.stillSrc} />
        </Enlarge>
      </figcaption>
      <details className="kit-figure-desc">
        <summary>Text description</summary>
        <p>{figure.description}</p>
      </details>
    </figure>
  );
}
