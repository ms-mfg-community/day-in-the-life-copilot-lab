import { readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Upstream-only drift test for the Track 5 figures the kit bundles (client/src/labs/kit/assets). The real labs embed these
 * SVGs from docs/images/labs/; the studio ships a copy so the figure works with no network, and a copy can drift. This fails
 * when a copy stops matching its original, when the registry's title stops being the SVG's own <title>, when its description
 * stops being the SVG's own <desc> with the leading "Animated " removed and the next word capitalised, or when an asset gains
 * anything that could run: a script, an event handler or a link out.
 *
 * Each figure also ships a still copy, <name>-still.svg, which is all the Figure shows, inline and enlarged: there is no control
 * that plays the animation, so no description calls the picture animated either. The still copy is the original plus one line,
 * and this fails when it is anything else.
 */

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../..");
const assetsDir = resolve(root, "lab-studio/client/src/labs/kit/assets");
const originalsDir = resolve(root, "docs/images/labs");

const FIGURES = {
  lab21: "lab21-managed-settings-lockdown.svg",
  lab22: "lab22-speckit-org-catalog.svg",
  lab23: "lab23-sdlc-gates-rework.svg",
  lab24: "lab24-funnel-task-dispatch.svg",
  lab26: "lab26-copilot-app-canvases.svg",
} as const;

const stillOf = (file: string): string => file.replace(/\.svg$/, "-still.svg");

/**
 * The one line a still copy adds: the rule each SVG's own prefers-reduced-motion block applies to its animated parts, applied to
 * every element, so that nothing moves and nothing that the animation would have shown or hidden changes.
 */
const STILL_RULE = "  <style>* { animation: none !important; transition: none !important; }</style>";

/** An SVG's opening tag, which in every one of these files is the whole of its first line. */
const OPENING_TAG = /^<svg\b[^>]*>\n/;

/** What a still copy of `original` must be: the original with STILL_RULE on a line of its own right after the opening tag. */
function expectedStill(original: string): string | null {
  const opening = OPENING_TAG.exec(original)?.[0];
  return opening === undefined ? null : `${opening}${STILL_RULE}\n${original.slice(opening.length)}`;
}

const lf = (text: string): string => text.replace(/\r\n/g, "\n");
const read = (dir: string, file: string): string => lf(readFileSync(resolve(dir, file), "utf8"));

/** XML character data as text: the five named entities and numeric references, whitespace collapsed. */
function plain(xml: string): string {
  return xml
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_m, dec: string) => String.fromCodePoint(Number(dec)))
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

const textOf = (svg: string, tag: "title" | "desc"): string =>
  plain(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`).exec(svg)?.[1] ?? "");

/**
 * The text description the Figure shows for an SVG's own <desc>: without its leading "Animated " and with the next character
 * capitalised, because the Figure shows the capture still and has no control that plays it. Any other <desc> is left as it is.
 */
const describedStill = (desc: string): string => desc.replace(/^Animated (\S)/, (_match, next: string) => next.toUpperCase());

/** A word that calls the picture animated: nothing a learner reads about a figure that never moves may use it. */
const CALLS_IT_ANIMATED = /\banimat(ed|ion)\b/i;

/** What an SVG that is not self-contained and inert would contain. Each entry is a name and the pattern that finds it. */
const UNSAFE: readonly (readonly [string, RegExp])[] = [
  ["a <script> element", /<script/i],
  ['an href="http…" link out', /\bhref="http/i],
  ['an xlink:href="http…" link out', /xlink:href="http/i],
  ["an on…= event-handler attribute", /<[^>]*\son[a-z]+\s*=/i],
];

const unsafeIn = (svg: string): string[] =>
  UNSAFE.filter(([, pattern]) => pattern.test(svg)).map(([name]) => name);

interface Registry {
  TRACK5_FIGURES: Record<string, { src: string; stillSrc: string; title: string; description: string }>;
}

describe("the Track 5 figures the kit bundles", () => {
  let registry: Registry["TRACK5_FIGURES"];

  beforeAll(async () => {
    ({ TRACK5_FIGURES: registry } = await vi.importActual<Registry>(
      resolve(root, "lab-studio/client/src/labs/kit/assets/index.ts"),
    ));
  });

  it("assets.theKitFolder.holdsTheFiveFiguresAndOneStillCopyOfEach", () => {
    const svgs = readdirSync(assetsDir).filter((file) => file.endsWith(".svg")).sort();
    const originals = Object.values(FIGURES);

    expect(svgs).toEqual([...originals, ...originals.map(stillOf)].sort());
  });

  it.each(Object.entries(FIGURES))("%s: the copy is the original after LF normalisation", (_key, file) => {
    expect(read(assetsDir, file)).toBe(read(originalsDir, file));
  });

  it.each(Object.entries(FIGURES))("%s: the still copy is the original with one line added after its opening tag", (_key, file) => {
    const original = read(assetsDir, file);

    expect(expectedStill(original), "the original opens with its <svg …> tag on a line of its own").not.toBeNull();
    expect(read(assetsDir, stillOf(file))).toBe(expectedStill(original));
  });

  it.each(Object.entries(FIGURES))("%s: the original already switches its animation off under prefers-reduced-motion, as the still copy does", (_key, file) => {
    expect(read(assetsDir, file)).toMatch(/@media \(prefers-reduced-motion: reduce\)\s*\{[^{}]*\{\s*animation: none !important;/);
  });

  it("registry.TRACK5_FIGURES.isKeyedLab21To24AndLab26", () => {
    expect(Object.keys(registry).sort()).toEqual(["lab21", "lab22", "lab23", "lab24", "lab26"]);
  });

  it.each(Object.entries(FIGURES))("%s: the registry's src is the bundled copy", (key, file) => {
    const { src } = registry[key] ?? { src: "" };

    expect(typeof src).toBe("string");
    expect(src, `${key}'s src`).toContain(file.replace(/\.svg$/, ""));
    expect(src, `${key}'s src is the animated copy, not the still one`).not.toContain("-still");
  });

  it.each(Object.entries(FIGURES))("%s: the registry's stillSrc is the bundled still copy", (key, file) => {
    const { src, stillSrc } = registry[key] ?? { src: "", stillSrc: "" };

    expect(typeof stillSrc).toBe("string");
    expect(stillSrc, `${key}'s stillSrc`).toContain(stillOf(file).replace(/\.svg$/, ""));
    expect(stillSrc, "the two copies are two different files").not.toBe(src);
  });

  it.each(Object.entries(FIGURES))("%s: the registry's title is the SVG's own <title> and its description the SVG's own <desc> less the leading Animated", (key, file) => {
    const svg = read(assetsDir, file);
    const entry = registry[key];

    expect(entry?.title).toBe(textOf(svg, "title"));
    expect(entry?.description).toBe(describedStill(textOf(svg, "desc")));
    expect(entry?.title.length, "an empty title would be an empty alt").toBeGreaterThan(10);
    expect(entry?.description.length, "the text description should describe the picture").toBeGreaterThan(200);
  });

  it.each(Object.entries(FIGURES))("%s: no description calls the still figure animated", (key) => {
    expect(registry[key]?.description).not.toMatch(CALLS_IT_ANIMATED);
  });

  it.each(Object.entries(FIGURES))("%s: the SVG holds no script, no event handler and no link out", (_key, file) => {
    expect(unsafeIn(read(assetsDir, file))).toEqual([]);
  });

  it.each(Object.entries(FIGURES))("%s: the still copy holds no script, no event handler and no link out", (_key, file) => {
    expect(unsafeIn(read(assetsDir, stillOf(file)))).toEqual([]);
  });

  it.each(Object.entries(FIGURES))("%s: is 1600 by 920, as the Figure's img says", (_key, file) => {
    const svg = read(assetsDir, file);

    expect(svg).toMatch(/<svg\b[^>]*\swidth="1600"/);
    expect(svg).toMatch(/<svg\b[^>]*\sheight="920"/);
  });

  it("checker.isLive.itFlagsEachUnsafeConstructAndLeavesPlainTextAlone", () => {
    expect(unsafeIn('<svg><script>alert(1)</script></svg>')).toEqual(["a <script> element"]);
    expect(unsafeIn('<svg><a href="https://example.com/x"><text>x</text></a></svg>')).toEqual(['an href="http…" link out']);
    expect(unsafeIn('<svg><use xlink:href="http://example.com/x.svg#a"/></svg>')).toEqual([
      'an href="http…" link out',
      'an xlink:href="http…" link out',
    ]);
    expect(unsafeIn('<svg onload="boom()"><rect/></svg>')).toEqual(["an on…= event-handler attribute"]);
    expect(unsafeIn("<svg><text>on_reject: retry, ok=true, version=1</text></svg>")).toEqual([]);
  });

  it("textOf.entitiesAndLineBreaks.areDecodedAndCollapsed", () => {
    expect(textOf("<svg><title>A &amp; B &lt;c&gt;\n  d</title></svg>", "title")).toBe("A & B <c> d");
  });

  it("describedStill.isLive.itDropsTheLeadingAnimatedAndCapitalisesTheNextWordAndLeavesAnyOtherTextAlone", () => {
    expect(describedStill("Animated three-stage execution diagram captured from a repository.")).toBe(
      "Three-stage execution diagram captured from a repository.",
    );
    expect(describedStill("Animated diagram captured from a run.")).toBe("Diagram captured from a run.");
    expect(describedStill("A diagram of an Animated stage.")).toBe("A diagram of an Animated stage.");
    expect(CALLS_IT_ANIMATED.test("Animated diagram")).toBe(true);
    expect(CALLS_IT_ANIMATED.test("the animation loops")).toBe(true);
    expect(CALLS_IT_ANIMATED.test("Diagram captured from a run, with no motion.")).toBe(false);
  });

  it("expectedStill.isLive.itPutsTheRuleOnItsOwnLineAfterTheOpeningTagAndRefusesAFileWithoutOne", () => {
    const original = '<svg xmlns="http://www.w3.org/2000/svg" width="1600">\n  <title>T</title>\n</svg>\n';

    expect(expectedStill(original)).toBe(
      `<svg xmlns="http://www.w3.org/2000/svg" width="1600">\n${STILL_RULE}\n  <title>T</title>\n</svg>\n`,
    );
    expect(expectedStill(`<?xml version="1.0"?>\n${original}`)).toBeNull();
  });
});
