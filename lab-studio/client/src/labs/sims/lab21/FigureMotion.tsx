import { useState, type ReactNode } from "react";
import { Figure, type FigureAsset } from "../../kit";
import stillSrc from "./figure-still.svg";
import "./lab21-figure.css";

/**
 * The lab's figure, still until the learner asks for motion. It is the kit's Figure with Enlarge and the text description, plus one
 * toggle under it: "Animate the figure". Off, the picture is figure-still.svg, the same drawing with its animations switched off, and
 * the toggle puts the kit's animated SVG in its place (so Enlarge shows whichever the learner chose). On is `aria-pressed`, and the
 * browser announces that, so it needs no live region of its own. Under prefers-reduced-motion the stylesheet takes the toggle away and
 * says why, so the animated picture can never be switched on there.
 *
 * ghcp-was-here: works around a kit bug, "Figure autoplays its SVG". kit/Figure.tsx shows the SVG in an <img>, and the SVG's own CSS
 * loops its flow dashes, pulses and scan bar forever, so the picture moves the moment the step opens, with no learner action and no
 * way to stop it, against the common rule that nothing animates unless the learner triggers it. A reduced-motion setting of the system or
 * browser does stop it, but Playwright's reducedMotion emulation did not reach an SVG inside an <img> in the Chromium it drives (a test
 * that only emulates it saw the figure move), and a learner who has not set it has no control. The kit is not edited here, so the Figure
 * is handed a still copy of the same drawing and the learner switches the real one on and off. Once the kit's Figure opens still and
 * carries its own play/pause control, delete this file, figure-still.svg and lab21-figure.css, and use <Figure> in lab21.tsx again.
 */

export function FigureMotion({ figure, caption }: { figure: FigureAsset; caption: ReactNode }): JSX.Element {
  const [animated, setAnimated] = useState(false);
  const shown: FigureAsset = animated ? figure : { ...figure, src: stillSrc };
  return (
    <>
      <Figure figure={shown} caption={caption} />
      <div className="l21-motion">
        <button type="button" className="l21-motion-btn" aria-pressed={animated} onClick={() => setAnimated(!animated)}>
          Animate the figure
        </button>
        <span className="l21-motion-note l21-motion-state">
          {animated ? "On. Press again to stop it." : "Off. The figure only moves when you ask."}
        </span>
        <span className="l21-motion-note l21-motion-reduced">Reduced motion is on, so the figure stays still.</span>
      </div>
    </>
  );
}
