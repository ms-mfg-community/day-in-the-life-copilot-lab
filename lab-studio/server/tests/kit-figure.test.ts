import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createElement, type ComponentType, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Figure and its Enlarge button (client/src/labs/kit), rendered to static markup the way phase6-rendered renders every step
 * body, so a step that holds a Figure stays server-renderable. The dialog, focus and zoom need a browser and are driven in
 * kit.spec.ts.
 */

const here = dirname(fileURLToPath(import.meta.url));
const client = resolve(here, "../../client/src");

interface FigureAsset {
  src: string;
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

  it("render.theImage.isFluidLazyAndNamedByTheSvgTitle", () => {
    const image = /<img [^>]*>/.exec(html)?.[0] ?? "";

    expect(image).toContain(`src="${figure.src}"`);
    expect(image).toContain(`alt="${figure.title}"`);
    expect(image).toContain('width="1600"');
    expect(image).toContain('height="920"');
    expect(image).toContain('loading="lazy"');
  });

  it("render.theFigure.holdsTheCaptionAndEnlargeInItsFigcaption", () => {
    const caption = /<figcaption>([\s\S]*?)<\/figcaption>/.exec(html)?.[1] ?? "";

    expect(html.startsWith('<figure class="kit-figure">')).toBe(true);
    expect(caption).toContain('<span class="kit-figure-cap">Four layers, then the catalog, then the bundle.</span>');
    expect(caption).toContain('<button type="button" class="kit-enlarge" aria-haspopup="dialog">Enlarge ⤢</button>');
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
