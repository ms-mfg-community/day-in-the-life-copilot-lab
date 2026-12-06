import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it, vi } from "vitest";

/**
 * The WCAG contrast helper that the browser checks use (tests/labs/helpers/contrast.mjs), and the amber "simulated" badge's
 * colours in styles.css held to AA with it. The browser check measures what the browser drew; this one runs wherever the unit
 * tests do, so a stylesheet edit that drops the badge below 4.5:1 fails even where no browser is installed.
 */

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../..");

interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

interface Contrast {
  parseColor(css: string): Rgba;
  compositeOver(top: string | Rgba, bottom: string | Rgba): Rgba;
  contrastRatio(foreground: string | Rgba, background: string | Rgba): number;
  effectiveBackground(layers: string[], canvas?: string): Rgba;
  contrastOf(color: string, layers: string[]): number;
}

let contrast: Contrast;

beforeAll(async () => {
  contrast = await vi.importActual<Contrast>(resolve(root, "tests/labs/helpers/contrast.mjs"));
});

/** WCAG AA for text under 18.66px bold or 24px regular, which the badge's 10.5px type is. */
const AA = 4.5;

describe("the contrast helper reads colours", () => {
  it.each([
    ["rgb(138, 101, 8)", { r: 138, g: 101, b: 8, a: 1 }],
    ["rgba(184, 134, 15, 0.12)", { r: 184, g: 134, b: 15, a: 0.12 }],
    ["rgb(0 0 0 / 50%)", { r: 0, g: 0, b: 0, a: 0.5 }],
    ["RGB(1, 2, 3)", { r: 1, g: 2, b: 3, a: 1 }],
    ["#8a6508", { r: 138, g: 101, b: 8, a: 1 }],
    ["#fa0", { r: 255, g: 170, b: 0, a: 1 }],
    ["transparent", { r: 0, g: 0, b: 0, a: 0 }],
  ])("parseColor reads %s", (css, expected) => {
    expect(contrast.parseColor(css)).toEqual(expected);
  });

  it("parseColor.anEightDigitHex.carriesItsAlpha", () => {
    expect(contrast.parseColor("#8a650880").a).toBeCloseTo(0.502, 3);
  });

  it.each(["hsl(40 90% 30%)", "color(srgb 1 0 0)", "amber", "rgb(300, 0, 0)", "rgba(0, 0, 0, 2)", "rgb(1, 2)", "rgb(a, b, c)", ""])(
    "parseColor throws on %j instead of returning NaN, which would pass a ratio check for the wrong reason",
    (css) => {
      expect(() => contrast.parseColor(css)).toThrow(/cannot read the colour/);
    },
  );
});

describe("the contrast helper measures what is behind the text", () => {
  it("contrastRatio.theReferencePoints.matchTheWcagFigures", () => {
    expect(contrast.contrastRatio("#000", "#fff")).toBeCloseTo(21, 5);
    expect(contrast.contrastRatio("#fff", "#000"), "the order of light and dark does not matter").toBeCloseTo(21, 5);
    expect(contrast.contrastRatio("#fff", "#fff")).toBeCloseTo(1, 5);
    expect(contrast.contrastRatio("#767676", "#fff"), "the lightest grey that passes AA on white").toBeCloseTo(4.54, 2);
    expect(contrast.contrastRatio("#777777", "#fff"), "and the next one up, which fails").toBeCloseTo(4.48, 2);
  });

  it("contrastRatio.aSeeThroughForeground.isCompositedOverTheBackgroundFirst", () => {
    expect(contrast.contrastRatio("rgba(0, 0, 0, 0.5)", "#fff")).toBeCloseTo(contrast.contrastRatio("rgb(127.5, 127.5, 127.5)", "#fff"), 6);
  });

  it("contrastRatio.aBackgroundThatIsNotOpaque.throwsSoItIsFlattenedFirst", () => {
    expect(() => contrast.contrastRatio("#000", "rgba(255, 255, 255, 0.5)")).toThrow(/not opaque/);
  });

  it("compositeOver.twelvePercentAmberOverThePaper.isTheBadgesBackground", () => {
    const flat = contrast.compositeOver("rgba(184, 134, 15, 0.12)", "#f2f5f8");

    expect([flat.r, flat.g, flat.b].map((value) => Math.round(value))).toEqual([235, 232, 220]);
    expect(flat.a).toBeCloseTo(1, 9);
  });

  it("compositeOver.aTransparentTopAndAnOpaqueTop.leaveTheBottomAndTheTopAsTheyWere", () => {
    expect(contrast.compositeOver("transparent", "#f2f5f8")).toEqual({ r: 242, g: 245, b: 248, a: 1 });
    expect(contrast.compositeOver("#102030", "#f2f5f8")).toEqual({ r: 16, g: 32, b: 48, a: 1 });
  });

  it("effectiveBackground.theLayersOutward.areFlattenedOverTheCanvasAndSeeThroughOnesLetTheNextShow", () => {
    const layers = ["rgba(184, 134, 15, 0.12)", "rgba(0, 0, 0, 0)", "rgb(242, 245, 248)"];
    const flat = contrast.effectiveBackground(layers);

    expect([flat.r, flat.g, flat.b].map((value) => Math.round(value))).toEqual([235, 232, 220]);
    expect(contrast.effectiveBackground(["rgba(0, 0, 0, 0)"])).toEqual({ r: 255, g: 255, b: 255, a: 1 });
    expect(contrast.effectiveBackground([])).toEqual({ r: 255, g: 255, b: 255, a: 1 });
  });

  it("contrastOf.theBadgeBeforeTheFix.isTheFourPointThreeThreeTheLab22StreamReported", () => {
    const ratio = contrast.contrastOf("rgb(138, 101, 8)", ["rgba(184, 134, 15, 0.12)", "rgb(242, 245, 248)"]);

    expect(ratio).toBeCloseTo(4.33, 2);
    expect(ratio, "so this measure would have failed the old colour").toBeLessThan(AA);
  });
});

describe("the amber simulated badge in styles.css", () => {
  const css = readFileSync(resolve(root, "lab-studio/client/src/styles.css"), "utf8").replace(/\r\n/g, "\n");

  /** The declarations of the rule whose selector is exactly `selector`, by property name. */
  function declarationsOf(selector: string): Record<string, string> {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\:]/g, "\\$&");
    const body = new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([^}]*)\\}`, "m").exec(css)?.[1] ?? "";
    return Object.fromEntries([...body.matchAll(/([\w-]+)\s*:\s*([^;]+);/g)].map((match) => [match[1] as string, (match[2] as string).trim()]));
  }

  const variables = declarationsOf(":root");

  /** `value` with each var(--name) replaced by what :root gives that name. */
  const resolved = (value: string | undefined): string =>
    (value ?? "").replace(/var\((--[\w-]+)\)/g, (_match, name: string) => variables[name] ?? `unknown ${name}`);

  const badge = declarationsOf(".badge.sim");
  const textColour = resolved(badge["color"]);
  const ownBackground = resolved(badge["background"]);

  it("badgeSim.rule.isFoundAndItsColoursResolve", () => {
    expect(Object.keys(badge)).toEqual(expect.arrayContaining(["color", "background", "border"]));
    expect(() => contrast.parseColor(textColour)).not.toThrow();
    expect(() => contrast.parseColor(ownBackground)).not.toThrow();
  });

  it.each([
    ["--paper", "the manual, where the step eyebrow and the home legend show it"],
    ["--paper-raise", "a card or a note, where the simulation frame and the inline notes show it"],
  ])("badgeSim.textOverItsBackground.meetsAAOn %s (%s)", (surface) => {
    const ratio = contrast.contrastOf(textColour, [ownBackground, resolved(`var(${surface})`)]);

    expect(ratio, `${textColour} over ${ownBackground} over ${surface}`).toBeGreaterThanOrEqual(AA);
  });

  it("badgeSim.text.staysAmber", () => {
    const { r, g, b } = contrast.parseColor(textColour);
    const [max, min] = [Math.max(r, g, b), Math.min(r, g, b)];
    const hue = (60 * (max === r ? ((g - b) / (max - min)) % 6 : max === g ? (b - r) / (max - min) + 2 : (r - g) / (max - min) + 4) + 360) % 360;

    expect(hue, "amber, between orange and yellow").toBeGreaterThanOrEqual(35);
    expect(hue).toBeLessThanOrEqual(50);
    expect((max - min) / max, "a saturated colour, not a grey").toBeGreaterThanOrEqual(0.5);
  });
});
