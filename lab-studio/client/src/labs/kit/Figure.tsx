import { useEffect, useState, type ReactNode } from "react";
import type { FigureAsset } from "./assets";
import { Enlarge } from "./Enlarge";
import { useReducedMotion } from "./motion";
import "./kit.css";

/**
 * A picture the real lab shows, in the manual: the image, a caption with Play animation and Enlarge, and a text description for
 * anyone who cannot see it. In the ~454 px manual column a 1600x920 capture is far too small to read, so Enlarge opens it in a
 * dialog at Fit, 100% or 150% inside a scrollable viewport.
 *
 * The captures are animated SVGs whose own CSS loops for ever, and an <img> gives the page no way to stop that. So the figure
 * opens on a still copy of each (the same file with its animation switched off) and swaps the animated file in only while the
 * learner has pressed Play animation: nothing moves until they ask. The Enlarge dialog shows whichever copy the figure shows.
 * Under prefers-reduced-motion the figure is always still and the button gives way to a note. The setting is read in an effect,
 * never while rendering, so the server's markup is the still copy with its Play button, and it is followed if it changes while
 * the page is open.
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

/**
 * Whether the figure moves. It starts still, and while reduced motion is on `moving` is false in the same render that learns of
 * it, so nothing moves even for a frame. The learner's Play is forgotten at that point, so turning reduced motion off again does
 * not start the figure by itself.
 */
function useFigureMotion(): { moving: boolean; reduced: boolean; toggle: () => void } {
  const reduced = useReducedMotion();
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    if (reduced) setPlaying(false);
  }, [reduced]);
  return { moving: playing && !reduced, reduced, toggle: () => setPlaying((was) => !was) };
}

/**
 * Play animation or Pause animation and, under reduced motion, the note that says why there is neither. It is a play/pause
 * button: the label names the action it offers and so says the state, once, which is why it carries no aria-pressed. That is
 * for a toggle whose label stays put, and a screen reader would otherwise read both, "Pause animation, pressed".
 */
function MotionToggle({
  moving,
  reduced,
  onToggle,
}: {
  moving: boolean;
  reduced: boolean;
  onToggle: () => void;
}): JSX.Element {
  if (reduced) {
    return <span className="kit-figure-motion-note">Reduced motion is on, so the figure stays still.</span>;
  }
  return (
    <button type="button" className="kit-figure-motion" onClick={onToggle}>
      {moving ? "Pause animation" : "Play animation"}
    </button>
  );
}

export function Figure({
  figure,
  caption,
}: {
  figure: FigureAsset;
  caption: ReactNode;
}): JSX.Element {
  const { moving, reduced, toggle } = useFigureMotion();
  const src = moving ? figure.src : figure.stillSrc;
  return (
    <figure className="kit-figure">
      <img
        src={src}
        alt={figure.title}
        width={WIDTH}
        height={HEIGHT}
        loading="lazy"
      />
      <figcaption>
        <span className="kit-figure-cap">{caption}</span>
        <MotionToggle moving={moving} reduced={reduced} onToggle={toggle} />
        <Enlarge title={figure.title}>
          <Viewer figure={figure} src={src} />
        </Enlarge>
      </figcaption>
      <details className="kit-figure-desc">
        <summary>Text description</summary>
        <p>{figure.description}</p>
      </details>
    </figure>
  );
}
