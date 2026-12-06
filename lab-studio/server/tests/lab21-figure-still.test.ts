import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Lab 21's figure opens as a still picture and moves only once the learner turns the animation on (sims/lab21/FigureMotion.tsx).
 * The kit's Figure shows its SVG in an <img>, and the SVG's own CSS loops its flow dashes, pulses and scan bar forever, so the
 * still picture is a second SVG beside the lab's components: the kit's drawing, byte for byte after LF normalisation, plus one
 * style element that switches every animation off. This keeps the two in step. When the kit's drawing changes, the still has to
 * be made again, and this fails until it is.
 */

const here = dirname(fileURLToPath(import.meta.url));
const labs = resolve(here, "../../client/src/labs");

const lf = (text: string): string => text.replace(/\r\n/g, "\n");
const read = (...parts: string[]): string => lf(readFileSync(resolve(labs, ...parts), "utf8"));

const animated = read("kit", "assets", "lab21-managed-settings-lockdown.svg");
const still = read("sims", "lab21", "figure-still.svg");

/** The only thing the still adds, on the lines right after the opening <svg> tag. */
const ADDED = [
  "  <!-- Still copy of the kit's lab21-managed-settings-lockdown.svg: the same drawing with every CSS animation switched off. Lab 21 shows it until the learner asks for motion. lab21-figure-still.test.ts keeps the two in step. -->",
  "  <style>* { animation: none !important; transition: none !important; }</style>",
  "",
].join("\n");

const madeFrom = (svg: string): string => svg.replace(/^(<svg\b[^>]*>\n)/, (_match, open: string) => `${open}${ADDED}`);

/** What an SVG that is not self-contained and inert would contain: the same checks kit-assets.test.ts holds the kit's copies to. */
const UNSAFE: readonly (readonly [string, RegExp])[] = [
  ["a <script> element", /<script/i],
  ['an href="http…" link out', /\bhref="http/i],
  ['an xlink:href="http…" link out', /xlink:href="http/i],
  ["an on…= event-handler attribute", /<[^>]*\son[a-z]+\s*=/i],
];
const unsafeIn = (svg: string): string[] => UNSAFE.filter(([, pattern]) => pattern.test(svg)).map(([name]) => name);

/** Animation that a stylesheet rule cannot switch off. */
const SMIL = /<(?:animate|animateTransform|animateMotion|set)\b/i;

describe("lab 21's still figure", () => {
  it("still.isTheKitsDrawingWithOnlyTheNoMotionStyleAdded", () => {
    expect(still).toBe(madeFrom(animated));
  });

  it("original.reallyLoopsItsAnimationsSoTheStillHasSomethingToStop", () => {
    expect(animated).toMatch(/@keyframes\s+dashFlow/);
    expect(animated).toMatch(/\.flow-line\s*\{[^}]*animation:\s*dashFlow[^;}]*infinite/);
  });

  it("original.andStill.useNoAnimationElementThatCssCannotSwitchOff", () => {
    expect(animated).not.toMatch(SMIL);
    expect(still).not.toMatch(SMIL);
  });

  it("still.keepsTheOriginalsTitleDescriptionAndSize", () => {
    for (const tag of ["title", "desc"]) {
      const pattern = new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?</${tag}>`);
      expect(pattern.exec(still)?.[0], tag).toBe(pattern.exec(animated)?.[0]);
    }
    expect(still).toMatch(/<svg\b[^>]*\swidth="1600"/);
    expect(still).toMatch(/<svg\b[^>]*\sheight="920"/);
  });

  it("still.holdsNoScriptNoEventHandlerAndNoLinkOut", () => {
    expect(unsafeIn(still)).toEqual([]);
  });

  it("checker.isLive.aStillWithoutTheStyleOrWithAScriptIsNotAccepted", () => {
    expect(madeFrom(animated)).not.toBe(animated);
    expect(unsafeIn(`${still}<script>alert(1)</script>`)).toEqual(["a <script> element"]);
    expect(SMIL.test('<svg><rect><animate attributeName="x" to="1"/></rect></svg>')).toBe(true);
  });
});
