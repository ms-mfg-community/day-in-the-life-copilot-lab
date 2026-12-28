import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Fragment, createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Labs 21 to 26 explain themselves. Before the first exercise a learner reads what the thing is and why it matters, and after the last
 * one what they just saw. Once a step had to stay under 250 words with its simulation, so it explained itself in about 30. Lab 27 has
 * the same rule in tests/labs/studio-sim-lab27.mjs, in a browser, because its page is a different one with a workspace.
 */

const client = resolve(dirname(fileURLToPath(import.meta.url)), "../../client/src");

interface Step {
  key: string;
  kind: string;
  body: ReactNode;
}

const KEYS = [21, 22, 23, 24, 25, 26].flatMap((lab) => [0, 1].map((step) => [`lab${lab} step ${step + 1}`, lab, step] as const));
let labs: { id: string; steps: Step[] }[];

beforeAll(async () => {
  ({ labs } = await vi.importActual<{ labs: typeof labs }>(resolve(client, "labs/index.ts")));
});

const stepOf = (lab: number, step: number): Step => labs.find((each) => each.id === `lab${lab}`)?.steps[step] as Step;
const markupOf = (step: Step): string => renderToStaticMarkup(createElement(Fragment, null, step.body));

/** Replaces every element that `opening` finds, with all that is in it. */
function replaceElements(markup: string, opening: RegExp, by: string): string {
  const found = opening.exec(markup);
  if (!found) return markup;
  const tags = new RegExp(`<(/?)${found[1]}\\b`, "g");
  tags.lastIndex = found.index;
  let depth = 0;
  let end = markup.length;
  for (let tag = tags.exec(markup); tag; tag = tags.exec(markup)) {
    depth += tag[1] ? -1 : 1;
    if (depth === 0) {
      end = markup.indexOf(">", tag.index) + 1;
      break;
    }
  }
  return replaceElements(markup.slice(0, found.index) + by + markup.slice(end), opening, by);
}

const EXERCISE = "\u0001";
const QUIZ = "\u0002";
const CLOSED = /<(details)\b/;
/** Pictures, and Lab 25's settings file: something to look at, not something to do. */
const SHOWN = /<(figure|div)\b[^>]*class="(?:kit-figure|snippet)\b[^"]*"/;
const NOTE = /<(div) class="note/;
const DOING = /<(section|div)\b[^>]*class="(?:sim-frame|idg)\b[^"]*"/;
const ASKING = /<(div)\b[^>]*class="quiz\b[^"]*"/;

/** What the page says by itself. Notes do not count: the admin note alone has 100 words, and it explains no exercise. */
function explanation(markup: string): string {
  const open = replaceElements(replaceElements(replaceElements(markup, CLOSED, " "), SHOWN, " "), NOTE, " ");
  return replaceElements(replaceElements(open, DOING, EXERCISE), ASKING, QUIZ);
}

const wordsIn = (markup: string): number => markup.replace(/<[^>]*>/g, " ").split(/[\s\u0001\u0002]+/).filter(Boolean).length;

/** Everything on screen as the step opens: a closed section is only its title. */
const onScreen = (markup: string): string => {
  const folded = markup.replace(/<details[^>]*>\s*(<summary[^>]*>(?:(?!<\/summary>)[\s\S])*<\/summary>)(?:(?!<details)[\s\S])*?<\/details>/g, "$1");
  return folded === markup ? markup : onScreen(folded);
};

describe("Labs 21 to 26 explain themselves", () => {
  it.each(KEYS)("%s says what it is about before there is anything to do", (_name, lab, index) => {
    const text = explanation(markupOf(stepOf(lab, index)));
    const before = text.slice(0, text.search(/[\u0001\u0002]/));

    expect(wordsIn(before)).toBeGreaterThanOrEqual(60);
  });

  it.each(KEYS.filter(([, lab, index]) => !(lab === 26 && index === 1)))("%s says afterwards what the learner just saw", (_name, lab, index) => {
    const text = explanation(markupOf(stepOf(lab, index)));
    const after = text.slice(text.lastIndexOf(EXERCISE));

    expect(after).toContain("<h2>What you just saw</h2>");
    expect(wordsIn(after)).toBeGreaterThanOrEqual(40);
  });

  // The simulations hold up to 250 words of their own, so this leaves some 450 for the page around them.
  it.each(KEYS)("%s is not a wall of text", (_name, lab, index) => {
    expect(wordsIn(onScreen(markupOf(stepOf(lab, index))))).toBeLessThanOrEqual(700);
  });

  it.each([21, 22, 23, 24, 26])("Lab %s shows its picture and its admin note after the exercise, and not in a closed section", (lab) => {
    const open = replaceElements(markupOf(stepOf(lab, 0)), CLOSED, " ");
    const order = [
      open.lastIndexOf('<section class="sim-frame"'),
      ...["<h2>What you just saw</h2>", '<figure class="kit-figure">', "<strong>Privilege and admin boundary.</strong>"].map((marker) => open.indexOf(marker)),
    ];

    expect(order.every((at) => at >= 0), JSON.stringify(order)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });
});
