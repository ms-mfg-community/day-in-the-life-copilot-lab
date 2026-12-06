import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createElement, type ComponentType, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Figure and its Enlarge button (client/src/labs/kit), rendered to static markup the way phase6-rendered renders every step
 * body, so a step that holds a Figure stays server-renderable. The first server render is the still copy with a Play animation
 * button: nothing here reads the window, so no motion setting is known yet and the safe picture is the one that does not move.
 * The dialog, focus, zoom, Play and Pause, and the reduced-motion setting need a browser and are driven in kit.spec.ts.
 */

const here = dirname(fileURLToPath(import.meta.url));
const client = resolve(here, "../../client/src");

interface FigureAsset {
  src: string;
  stillSrc: string;
  title: string;
  description: string;
}

interface KitModule {
  Figure: ComponentType<{ figure: FigureAsset; caption: ReactNode }>;
  TRACK5_FIGURES: Record<string, FigureAsset>;
}

describe("Figure, rendered without a browser", () => {
  let kit: KitModule;
  let html: string;
  let figure: FigureAsset;

  beforeAll(async () => {
    kit = await vi.importActual<KitModule>(resolve(client, "labs/kit/index.ts"));
    figure = kit.TRACK5_FIGURES.lab22 as FigureAsset;
    html = renderToStaticMarkup(
      createElement(kit.Figure, { figure, caption: "Four layers, then the catalog, then the bundle." }),
    );
  });

  it("render.inANodeEnvironment.touchesNeitherWindowNorDocument", () => {
    const globals = globalThis as Record<string, unknown>;

    expect(globals.window).toBeUndefined();
    expect(globals.document).toBeUndefined();
    expect(html.length).toBeGreaterThan(0);
  });

  it("render.theImage.isTheStillCopyFluidLazyAndNamedByTheSvgTitle", () => {
    const image = /<img [^>]*>/.exec(html)?.[0] ?? "";

    expect(image).toContain(`src="${figure.stillSrc}"`);
    expect(image).toContain(`alt="${figure.title}"`);
    expect(image).toContain('width="1600"');
    expect(image).toContain('height="920"');
    expect(image).toContain('loading="lazy"');
  });

  it("render.theAnimatedCopy.isNotInThePageUntilTheLearnerPlaysIt", () => {
    expect(figure.stillSrc).not.toBe(figure.src);
    expect(html).not.toContain(figure.src);
  });

  it("render.theFigure.holdsTheCaptionThenPlayAnimationThenEnlargeInItsFigcaption", () => {
    const caption = /<figcaption>([\s\S]*?)<\/figcaption>/.exec(html)?.[1] ?? "";
    const toggle = '<button type="button" class="kit-figure-motion">Play animation</button>';
    const enlarge = '<button type="button" class="kit-enlarge" aria-haspopup="dialog">Enlarge ⤢</button>';

    expect(html.startsWith('<figure class="kit-figure">')).toBe(true);
    expect(caption).toContain('<span class="kit-figure-cap">Four layers, then the catalog, then the bundle.</span>');
    expect(caption).toContain(toggle);
    expect(caption).toContain(enlarge);
    expect(caption.indexOf(toggle), "the toggle sits next to Enlarge, before it").toBeLessThan(caption.indexOf(enlarge));
    expect(caption.indexOf(toggle)).toBeGreaterThan(caption.indexOf("kit-figure-cap"));
  });

  it("render.theFirstRender.hasOneToggleReadingPlayAnimationAndNeitherPauseNorTheReducedMotionNote", () => {
    expect(html.match(/<button [^>]*class="kit-figure-motion"/g)).toHaveLength(1);
    expect(html).not.toContain("Pause animation");
    expect(html).not.toContain("Reduced motion is on");
  });

  it("render.thePlayButton.saysItsStateInItsLabelAloneAndCarriesNoAriaPressed", () => {
    const caption = /<figcaption>([\s\S]*?)<\/figcaption>/.exec(html)?.[1] ?? "";

    expect(caption, "a play/pause button is named by the action it offers; aria-pressed would say the state a second time").not.toContain(
      "aria-pressed",
    );
  });

  it("render.theTextDescription.isAClosedDetailsHoldingTheSvgDesc", () => {
    expect(html).toContain(
      `<details class="kit-figure-desc"><summary>Text description</summary><p>${figure.description}</p></details>`,
    );
  });

  it("render.theDialog.isClosedAndEmptyUntilOpenedSoThePictureIsNotInThePageTwice", () => {
    const dialog = /<dialog [^>]*>([\s\S]*?)<\/dialog>/.exec(html);

    expect(dialog?.[0]).toMatch(/^<dialog class="kit-dialog" aria-labelledby="[^"]+"><\/dialog>$/);
    expect(html.match(/<img /g)).toHaveLength(1);
    expect(html).not.toContain("open");
  });
});
