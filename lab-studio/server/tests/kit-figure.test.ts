import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createElement, type ComponentType, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Figure and its Enlarge button (client/src/labs/kit), rendered to static markup the way phase6-rendered renders every step
 * body, so a step that holds a Figure stays server-renderable. The figure is always the still copy and carries no motion
 * control: nothing here reads the window, and nothing the figure shows depends on a motion setting. The dialog, focus and
 * zoom need a browser and are driven in kit.spec.ts.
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

  it("render.theAnimatedCopy.isNotInThePageAtAll", () => {
    expect(figure.stillSrc).not.toBe(figure.src);
    expect(html).not.toContain(figure.src);
  });

  it("render.theFigcaption.holdsTheCaptionThenEnlargeAndNothingElse", () => {
    const caption = /<figcaption>([\s\S]*?)<\/figcaption>/.exec(html)?.[1] ?? "";
    const enlarge = '<button type="button" class="kit-enlarge" aria-haspopup="dialog">Enlarge ⤢</button>';

    expect(html.startsWith('<figure class="kit-figure">')).toBe(true);
    expect(caption).toContain('<span class="kit-figure-cap">Four layers, then the catalog, then the bundle.</span>');
    expect(caption).toContain(enlarge);
    expect(caption.indexOf(enlarge), "Enlarge follows the caption").toBeGreaterThan(caption.indexOf("kit-figure-cap"));
    expect(caption.match(/<button /g), "Enlarge is the only button in the caption").toHaveLength(1);
  });

  it("render.theFigure.hasNoMotionControlAndNoReducedMotionNote", () => {
    expect(html.match(/<button /g), "Enlarge is the figure's only button").toHaveLength(1);
    expect(html).not.toContain("kit-figure-motion");
    expect(html).not.toContain("Play animation");
    expect(html).not.toContain("Pause animation");
    expect(html).not.toContain("Reduced motion");
  });

  it("render.theTextDescription.isAClosedDetailsHoldingTheFiguresDescription", () => {
    expect(html).toContain(
      `<details class="kit-figure-desc"><summary>Text description</summary><p>${figure.description}</p></details>`,
    );
    expect(figure.description).not.toMatch(/\banimat(ed|ion)\b/i);
  });

  it("render.theDialog.isClosedAndEmptyUntilOpenedSoThePictureIsNotInThePageTwice", () => {
    const dialog = /<dialog [^>]*>([\s\S]*?)<\/dialog>/.exec(html);

    expect(dialog?.[0]).toMatch(/^<dialog class="kit-dialog" aria-labelledby="[^"]+"><\/dialog>$/);
    expect(html.match(/<img /g)).toHaveLength(1);
    expect(html).not.toContain("open");
  });
});
