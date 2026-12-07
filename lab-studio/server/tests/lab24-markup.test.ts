import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Lab 24's three simulations must not run words together. Two inline elements that touch with no space between them, such as a title and
 * its note, are one word to a screen reader and to anyone who copies the text, however far apart the stylesheet puts them. Taking the
 * markup of every state the learner can reach, this finds each such pair and holds it to the only two cases that are not a defect: the
 * parent lays its children out as separate boxes (a flex row, which the stylesheet is read to confirm), or the next element opens with the
 * punctuation that separates a list. The Rework issue rows were the one real instance, and are the negative control's model.
 */

const here = dirname(fileURLToPath(import.meta.url));
const sims = resolve(here, "../../client/src/labs/sims/lab24");

const INLINE = new Set(["span", "strong", "code", "em", "b", "i", "a", "time"]);
const VOID = new Set(["input", "br", "img", "hr"]);

interface Touching {
  parent: string;
  before: string;
  after: string;
  /** The text that opens the second element: a list's comma is a separator. */
  next: string;
}

/** Every place where one inline element closes and another opens with nothing between them, not even a space. */
function touchingInline(markup: string): Touching[] {
  const found: Touching[] = [];
  const stack: string[] = [];
  let closed: string | undefined;
  for (const token of markup.matchAll(/<(\/?)([a-zA-Z][a-zA-Z0-9]*)([^>]*)>|([^<]+)/g)) {
    if (token[4] !== undefined) {
      closed = undefined;
      continue;
    }
    const tag = token[2] ?? "";
    if (token[1] === "/") {
      stack.pop();
      closed = INLINE.has(tag) ? tag : undefined;
      continue;
    }
    if (INLINE.has(tag) && closed !== undefined) {
      const rest = markup.slice((token.index ?? 0) + token[0].length);
      found.push({ parent: stack[stack.length - 1] ?? "", before: closed, after: tag, next: /^\s*(?:<[^>]*>\s*)*([^<\s])/.exec(rest)?.[1] ?? "" });
    }
    closed = undefined;
    if (!VOID.has(tag) && !/\/\s*$/.test(token[3] ?? "")) stack.push(`${tag}${token[3] ?? ""}`);
  }
  return found;
}

const classesOf = (parent: string): string[] => (/class="([^"]*)"/.exec(parent)?.[1] ?? "").split(/\s+/).filter(Boolean);

/** The classes whose rule, in the lab's stylesheets, lays their children out as separate boxes. */
function separateBoxClasses(): Set<string> {
  const css = ["lab24-controls.css", "approvals.css", "rework.css", "task-editor.css"]
    .map((file) => readFileSync(resolve(sims, file), "utf8").replace(/\/\*[\s\S]*?\*\//g, ""))
    .join("\n");
  const found = new Set<string>();
  for (const rule of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!/display:\s*(?:inline-)?(?:flex|grid)\b/.test(rule[2] ?? "")) continue;
    for (const selector of (rule[1] ?? "").split(",")) {
      const last = selector.trim().split(/\s+/).pop() ?? "";
      const named = /^\.([\w-]+)$/.exec(last);
      if (named?.[1]) found.add(named[1]);
    }
  }
  return found;
}

const isBenign = (touching: Touching, boxes: ReadonlySet<string>): boolean =>
  classesOf(touching.parent).some((name) => boxes.has(name)) || /^[,.;:]$/.test(touching.next);

describe("the scanner", () => {
  it("flagsTwoInlineElementsThatTouch", () => {
    expect(touchingInline('<li class="x"><strong>T014: Create</strong><span>closed</span></li>')).toEqual([
      { parent: 'li class="x"', before: "strong", after: "span", next: "c" },
    ]);
    expect(touchingInline("<p><code>a</code><span>b</span><span>c</span></p>")).toHaveLength(2);
  });

  it("doesNotFlagElementsWithASpaceOrABlockBetweenThem", () => {
    expect(touchingInline("<li><strong>T014</strong> <span>closed</span></li>")).toEqual([]);
    expect(touchingInline("<li><strong>T014</strong>{x}<span>closed</span></li>".replace("{x}", ", "))).toEqual([]);
    expect(touchingInline("<div><span>a</span><div>b</div><span>c</span></div>")).toEqual([]);
    expect(touchingInline("<p>text<span>a</span> and <code>b</code></p>")).toEqual([]);
  });

  it("readsTheCommaThatOpensTheNextElementAsTheSeparatorOfAList", () => {
    const [touching] = touchingInline("<p><span>a</span><span>, b</span></p>");

    expect(touching?.next).toBe(",");
    expect(isBenign(touching as Touching, new Set())).toBe(true);
    expect(isBenign({ ...(touching as Touching), next: "b" }, new Set())).toBe(false);
  });
});

describe("the stylesheets", () => {
  it("layOutTheThreeRowsThatHoldTouchingElementsAsSeparateBoxes", () => {
    const boxes = separateBoxClasses();

    for (const name of ["apv-meta", "ted-legend", "ted-locked"]) expect(boxes.has(name), name).toBe(true);
  });
});

describe("every state of the three simulations", () => {
  const markups: { name: string; markup: string }[] = [];

  beforeAll(async () => {
    const noop = (): undefined => undefined;
    const approvals = await vi.importActual<any>(resolve(sims, "ApprovalsParts.tsx"));
    const approvalsState = await vi.importActual<any>(resolve(sims, "approvals-state.ts"));
    const rework = await vi.importActual<any>(resolve(sims, "ReworkParts.tsx"));
    const reworkState = await vi.importActual<any>(resolve(sims, "rework-state.ts"));
    const editor = await vi.importActual<any>(resolve(sims, "TaskEditorParts.tsx"));
    const editorState = await vi.importActual<any>(resolve(sims, "task-editor-state.ts"));

    const a0 = approvalsState.initialApprovals;
    for (const [name, state] of [
      ["approvals: opening", a0],
      ["approvals: both tried", { ...a0, tried: [9002, 7003] }],
      ["approvals: counted", { ...a0, counted: true }],
    ] as const) {
      markups.push({ name, markup: renderToStaticMarkup(createElement(approvals.ApprovalsBody, { state, act: noop })) });
    }

    const r0 = reworkState.initialRework;
    const added = reworkState.reworkReducer(r0, { type: "choose", choice: "new" });
    const distinct = reworkState.reworkReducer(r0, { type: "post", kind: "distinct" });
    markups.push({ name: "rework: before count", markup: renderToStaticMarkup(createElement(rework.ReworkBody, { state: r0, act: noop, counted: false })) });
    for (const [name, state] of [
      ["rework: opening", r0],
      ["rework: project again", reworkState.reworkReducer(r0, { type: "choose", choice: "again" })],
      ["rework: T016 added", added],
      ["rework: resume only", reworkState.reworkReducer(added, { type: "next", next: "resume" })],
      ["rework: fresh QA", reworkState.reworkReducer(added, { type: "next", next: "qa" })],
      ["rework: spec-scope", reworkState.reworkReducer(r0, { type: "classify", classification: "spec-scope" })],
      ["rework: duplicate reject", reworkState.reworkReducer(r0, { type: "post", kind: "duplicate" })],
      ["rework: distinct reject", distinct],
    ] as const) {
      markups.push({ name, markup: renderToStaticMarkup(createElement(rework.ReworkBody, { state, act: noop })) });
    }

    const e0 = editorState.initialEditor;
    for (const [name, state] of [
      ["editor: healthy", e0],
      ["editor: fourth file", { ...e0, added: ["src/routes/students.ts", "src/repos/student-repo.ts", "tests/student-repo.test.ts"] }],
      ["editor: protected path", { ...e0, added: ["src/entities/course.ts"] }],
      ["editor: model name in tier", { ...e0, tier: "claude-sonnet-5" }],
      ["editor: empty tier", { ...e0, tier: "" }],
    ] as const) {
      markups.push({ name, markup: renderToStaticMarkup(createElement(editor.EditorBody, { state, act: noop, id: "t" })) });
    }
  });

  it("render.coversEveryStateTheBrowserTestsReach", () => {
    expect(markups).toHaveLength(17);
    for (const { name, markup } of markups) expect(markup.length, name).toBeGreaterThan(200);
  });

  it("noTwoInlineElementsTouchUnlessTheirParentLaysThemOutAsSeparateBoxesOrTheyAreAListsPunctuation", () => {
    const boxes = separateBoxClasses();
    const offenders = markups.flatMap(({ name, markup }) =>
      touchingInline(markup)
        .filter((touching) => !isBenign(touching, boxes))
        .map((touching) => `${name}: <${touching.before}><${touching.after}> inside <${touching.parent}>`),
    );

    expect([...new Set(offenders)]).toEqual([]);
  });

  it("theListOfWhatFreshQaReadsIsStillAListToAReaderOfTheText", () => {
    const state = markups.find((entry) => entry.name === "rework: fresh QA")?.markup ?? "";
    const reads = (/<p data-rwk="reads">([\s\S]*?)<\/p>/.exec(state)?.[1] ?? "").replace(/<[^>]*>/g, "");

    expect(reads).toBe(
      "Reads: specs/001-enrollment-cap/spec.md, the PR #42 diff, specs/001-enrollment-cap/tasks.md. Does not read: the implementer&#x27;s summary, the chat transcript, the PR description.",
    );
  });
});
