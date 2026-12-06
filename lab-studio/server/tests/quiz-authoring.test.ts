import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

/**
 * Quiz-authoring lint (audit AUDIT-REPORT section 2.5). All 22 quizzes answer `correct={1}`, usually on the longest
 * option, so "pick B" passes without reading. The fix is at author time, never a runtime shuffle: a lab opts in by
 * carrying the marker below as a comment line of its own, and from then on its quizzes must obey two rules.
 *
 *   R1  each quiz's correct option is at most 1.15 x the length of its longest distractor;
 *   R2  once three or more quizzes are enrolled, their `correct` indices are not all equal.
 *
 * Enrolment is self-service on purpose: each lab stream adds the marker to its own labNN.tsx, so this file is never
 * edited by a lab stream. Lab 10 stays out for good: the locked portfolio test memory-sync.spec.ts answers both of its
 * quizzes with `.nth(1)`, so they must keep `correct={1}`.
 */

const here = dirname(fileURLToPath(import.meta.url));
const LABS_DIR = resolve(here, "../../client/src/labs");

const MARKER = "// quiz-authoring: balanced";
/** R1 as integer arithmetic: 1.15 is not exact in floating point, so 115 against 100 must not round the wrong way. */
const MAX_PERCENT = 115;
const MIN_QUIZZES_FOR_SPREAD = 3;

interface Quiz {
  options: string[];
  correct: number;
}

// ── a small reader for the one JSX shape the labs use ────────────────────────

const isQuote = (c: string | undefined): c is string =>
  c === '"' || c === "'" || c === "`";

/** The index of the quote that closes the JS string opening at `start`, honouring backslash escapes; -1 if none. */
function closingQuote(source: string, start: number): number {
  const quote = source[start];
  for (let i = start + 1; i < source.length; i += 1) {
    if (source[i] === "\\") i += 1;
    else if (source[i] === quote) return i;
  }
  return -1;
}

/** The first index at or after `from` that is not whitespace or part of a comment. */
function skipSpace(source: string, from: number): number {
  let i = from;
  for (;;) {
    while (i < source.length && /\s/.test(source[i] ?? "")) i += 1;
    if (source.startsWith("//", i)) {
      const eol = source.indexOf("\n", i);
      i = eol === -1 ? source.length : eol + 1;
    } else if (source.startsWith("/*", i)) {
      const end = source.indexOf("*/", i + 2);
      i = end === -1 ? source.length : end + 2;
    } else return i;
  }
}

/** The index just past the `}` that closes the expression whose `{` is at `open`; -1 if it never closes. */
function closingBrace(source: string, open: number): number {
  let depth = 0;
  for (let i = open; i < source.length; i += 1) {
    const c = source[i];
    if (isQuote(c)) {
      i = closingQuote(source, i);
      if (i === -1) return -1;
    } else if (c === "{") depth += 1;
    else if (c === "}" && (depth -= 1) === 0) return i + 1;
  }
  return -1;
}

interface Attribute {
  name: string;
  /** `string` for a JSX string attribute, `expression` for a `{...}` one. */
  kind: "string" | "expression";
  /** The text between the quotes, or between the braces. */
  raw: string;
}

/** The attributes of the opening tag that starts at `from` and the index just past it, or undefined when unreadable. */
function readTag(
  source: string,
  from: number,
): { attributes: Attribute[]; end: number } | undefined {
  const attributes: Attribute[] = [];
  let i = from;
  for (;;) {
    i = skipSpace(source, i);
    if (source.startsWith("/>", i)) return { attributes, end: i + 2 };
    if (source[i] === ">") return { attributes, end: i + 1 };
    const name = /^[\w:-]+/.exec(source.slice(i))?.[0];
    if (!name || source[i + name.length] !== "=") return undefined;
    i += name.length + 1;
    const open = source[i];
    if (open === '"' || open === "'") {
      const end = source.indexOf(open, i + 1); // a JSX attribute string has no escapes
      if (end === -1) return undefined;
      attributes.push({ name, kind: "string", raw: source.slice(i + 1, end) });
      i = end + 1;
    } else if (open === "{") {
      const end = closingBrace(source, i);
      if (end === -1) return undefined;
      attributes.push({ name, kind: "expression", raw: source.slice(i + 1, end - 1) });
      i = end;
    } else return undefined;
  }
}

function decodeEscapes(body: string): string {
  return body.replace(
    /\\(?:u\{([0-9a-fA-F]+)\}|u([0-9a-fA-F]{4})|x([0-9a-fA-F]{2})|([\s\S]))/g,
    (_match, braced?: string, four?: string, two?: string, other?: string) => {
      const hex = braced ?? four ?? two;
      if (hex !== undefined) return String.fromCodePoint(parseInt(hex, 16));
      const simple: Record<string, string> = { n: "\n", t: "\t", r: "\r", "\n": "" };
      return simple[other ?? ""] ?? other ?? "";
    },
  );
}

/** `["a", 'b', `c`,]` as strings; undefined for anything else, such as a variable, a call or `"a" + "b"`. */
function parseStringArray(raw: string): string[] | undefined {
  let i = skipSpace(raw, 0);
  if (raw[i] !== "[") return undefined;
  i += 1;
  const items: string[] = [];
  for (;;) {
    i = skipSpace(raw, i);
    if (raw[i] === "]") return skipSpace(raw, i + 1) === raw.length ? items : undefined;
    if (!isQuote(raw[i])) return undefined;
    const end = closingQuote(raw, i);
    if (end === -1) return undefined;
    const body = raw.slice(i + 1, end);
    if (raw[i] === "`" && body.includes("${")) return undefined;
    items.push(decodeEscapes(body));
    i = skipSpace(raw, end + 1);
    if (raw[i] === ",") i += 1;
    else if (raw[i] !== "]") return undefined;
  }
}

/** One `<Quiz ... />` as its options and correct index, or the reason it cannot be read. */
function parseQuiz(source: string, from: number): Quiz | string {
  const tag = readTag(source, from + "<Quiz".length);
  if (!tag) return "its opening tag has an attribute this lint cannot read";
  const find = (name: string): Attribute | undefined =>
    tag.attributes.find((attribute) => attribute.name === name);
  const options = find("options");
  const correct = find("correct");
  const list = options?.kind === "expression" ? parseStringArray(options.raw) : undefined;
  if (!list) return "options must be an array literal of plain string literals";
  const index = correct?.kind === "expression" ? /^\s*(\d+)\s*$/.exec(correct.raw)?.[1] : undefined;
  if (index === undefined) return "correct must be a number literal";
  if (list.length < 2) return "a quiz needs at least two options";
  if (Number(index) >= list.length) return `correct={${index}} is outside its ${list.length} options`;
  return { options: list, correct: Number(index) };
}

/** Every `<Quiz` in a lab file, each as a quiz or the reason it cannot be read, with its 1-based line. */
function quizzesIn(source: string): { line: number; quiz: Quiz | string }[] {
  return [...source.matchAll(/<Quiz\b/g)].map((match) => ({
    line: source.slice(0, match.index).split("\n").length,
    quiz: parseQuiz(source, match.index ?? 0),
  }));
}

// ── the two rules ────────────────────────────────────────────────────────────

/** R1: the correct option is at most 1.15 x its longest distractor. Returns the violation, or undefined. */
function lengthViolation(quiz: Quiz): string | undefined {
  const right = quiz.options[quiz.correct]?.length ?? 0;
  const longest = Math.max(
    ...quiz.options.filter((_option, i) => i !== quiz.correct).map((option) => option.length),
  );
  return right * 100 > longest * MAX_PERCENT
    ? `the correct option is ${right} characters and its longest distractor is ${longest}, which is more than 1.15 x`
    : undefined;
}

/** R2: three or more quizzes do not all share one correct index. Returns the violation, or undefined. */
function spreadViolation(quizzes: readonly Quiz[]): string | undefined {
  if (quizzes.length < MIN_QUIZZES_FOR_SPREAD) return undefined;
  const indices = new Set(quizzes.map((quiz) => quiz.correct));
  return indices.size === 1
    ? `all ${quizzes.length} enrolled quizzes answer correct={${[...indices][0]}}`
    : undefined;
}

// ── the real labs ────────────────────────────────────────────────────────────

/** Standalone `// ...` comment lines outside block comments, strings and JSX text. */
function standaloneLineComments(source: string): string[] {
  const sf = ts.createSourceFile("lab.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const seen = new Set<number>();
  const comments: string[] = [];
  const collect = (ranges: readonly ts.CommentRange[] | undefined): void => {
    for (const r of ranges ?? []) {
      if (r.kind !== ts.SyntaxKind.SingleLineCommentTrivia || seen.has(r.pos)) continue;
      seen.add(r.pos);
      const lineStart = source.lastIndexOf("\n", r.pos - 1) + 1;
      if (/^[ \t]*$/.test(source.slice(lineStart, r.pos))) comments.push(source.slice(r.pos, r.end).trim());
    }
  };
  const visit = (node: ts.Node): void => {
    if (node.kind === ts.SyntaxKind.JsxText) return;
    collect(ts.getLeadingCommentRanges(source, node.pos));
    collect(ts.getTrailingCommentRanges(source, node.end));
    for (const child of node.getChildren(sf)) visit(child);
  };
  visit(sf);
  return comments;
}

/** The marker is an active line comment on a line of its own. Block comments, strings and mentions enrol nothing. */
const isMarkerLine = (line: string): boolean => line.trim() === MARKER;
const isEnrolled = (source: string): boolean => standaloneLineComments(source).some(isMarkerLine);
/** A comment that opens with the marker's name and is not the marker: a typo that would leave its lab silently unlinted. */
const isStrayMarker = (line: string): boolean => /^\s*\/\/\s*quiz-authoring\s*:/i.test(line) && !isMarkerLine(line);

const labFiles = readdirSync(LABS_DIR)
  .filter((file) => /^lab\d+\.tsx$/.test(file))
  .sort();
const read = (file: string): string => readFileSync(join(LABS_DIR, file), "utf8").replace(/\r\n/g, "\n");
const enrolled = labFiles.filter((file) => isEnrolled(read(file)));

/** Labs 01-20 predate Track 5 and no lab stream edits them, so they are a fixed corpus to prove the reader against. */
const legacyLabFiles = labFiles.filter((file) => Number(/\d+/.exec(file)?.[0]) <= 20);

/** Every violation in one enrolled lab's source, each naming its file and line. */
function violationsIn(file: string, source: string): string[] {
  return quizzesIn(source).flatMap(({ line, quiz }): string[] => {
    const where = `${file}:${line}`;
    if (typeof quiz === "string") return [`${where}: ${quiz}`];
    const violation = lengthViolation(quiz);
    return violation ? [`${where}: ${violation}`] : [];
  });
}

describe("quiz-authoring lint: the reader", () => {
  it("reads options and correct across quote styles, escapes, a > inside a string, comments and a trailing comma", () => {
    // Arrange
    const source = [
      "<>",
      "  <Quiz",
      '    stepKey="lab99/x"',
      '    question="Which <FEATURE_DIR> wins?"',
      "    options={[",
      '      "double",',
      "      'it\\'s single', // a comment between options",
      "      `back\\ntick`,",
      "    ]}",
      "    correct={2}",
      '    explain="Because."',
      "  />",
      "</>",
    ].join("\n");

    // Act
    const [found] = quizzesIn(source);

    // Assert
    expect(found?.line).toBe(2);
    expect(found?.quiz).toEqual({ options: ["double", "it's single", "back\ntick"], correct: 2 });
  });

  it("reads a quiz whose correct comes before its options", () => {
    const source = '<Quiz correct={0} options={["a", "b"]} />';

    expect(quizzesIn(source)[0]?.quiz).toEqual({ options: ["a", "b"], correct: 0 });
  });

  it.each([
    ["options held in a variable", "<Quiz options={OPTIONS} correct={1} />", /array literal/],
    ["a concatenated option", '<Quiz options={["a" + "b", "c"]} correct={1} />', /array literal/],
    ["a template option with a substitution", "<Quiz options={[`a ${x}`, \"c\"]} correct={1} />", /array literal/],
    ["correct from an expression", '<Quiz options={["a", "b"]} correct={pick()} />', /correct must be a number/],
    ["a single option", '<Quiz options={["a"]} correct={0} />', /at least two/],
    ["correct past the last option", '<Quiz options={["a", "b"]} correct={2} />', /outside its 2 options/],
    ["a spread attribute", '<Quiz {...props} options={["a", "b"]} correct={0} />', /cannot read/],
  ])("names the reason when it cannot read %s", (_name, source, reason) => {
    const quiz = quizzesIn(source)[0]?.quiz;

    expect(typeof quiz === "string" ? quiz : "<read>").toMatch(reason);
  });
});

describe("quiz-authoring lint: R1, the correct option is not the longest by more than 1.15 x", () => {
  const quiz = (correct: number, ...lengths: number[]): Quiz => ({
    options: lengths.map((length) => "x".repeat(length)),
    correct,
  });

  it("passes at exactly 1.15 x the longest distractor", () => {
    expect(lengthViolation(quiz(1, 60, 115, 100))).toBeUndefined();
  });

  it("fails one character past 1.15 x, and says by how much", () => {
    expect(lengthViolation(quiz(1, 60, 116, 100))).toBe(
      "the correct option is 116 characters and its longest distractor is 100, which is more than 1.15 x",
    );
  });

  it("passes a short correct option wherever it sits", () => {
    expect(lengthViolation(quiz(0, 40, 100, 90))).toBeUndefined();
  });
});

describe("quiz-authoring lint: R2, the correct indices are not all equal", () => {
  const quizzes = (...correct: number[]): Quiz[] =>
    correct.map((index) => ({ options: ["a", "b", "c"], correct: index }));

  it("fails when three quizzes all answer the same index", () => {
    expect(spreadViolation(quizzes(1, 1, 1))).toBe("all 3 enrolled quizzes answer correct={1}");
  });

  it("passes three quizzes that differ in at least one index", () => {
    expect(spreadViolation(quizzes(1, 1, 2))).toBeUndefined();
  });

  it("does not apply below three quizzes", () => {
    expect(spreadViolation(quizzes(1, 1))).toBeUndefined();
    expect(spreadViolation(quizzes())).toBeUndefined();
  });
});

describe("quiz-authoring lint: an enrolled lab", () => {
  it("fails an unreadable quiz with a message that names the file and the line", () => {
    // Arrange
    const source = ["<>", '  <Quiz options={OPTIONS} correct={1} question="q" />', "</>"].join("\n");

    // Act
    const violations = violationsIn("lab99.tsx", source);

    // Assert
    expect(violations).toEqual(["lab99.tsx:2: options must be an array literal of plain string literals"]);
  });

  it("fails a readable quiz that breaks R1, naming the file and the line", () => {
    const longRight = "x".repeat(116);
    const source = `<Quiz options={["${"y".repeat(100)}", "${longRight}"]} correct={1} />`;

    expect(violationsIn("lab99.tsx", source)).toEqual([
      "lab99.tsx:1: the correct option is 116 characters and its longest distractor is 100, which is more than 1.15 x",
    ]);
  });

  it("passes a quiz that obeys R1", () => {
    const source = `<Quiz options={["${"y".repeat(100)}", "${"x".repeat(115)}"]} correct={1} />`;

    expect(violationsIn("lab99.tsx", source)).toEqual([]);
  });
});

describe("quiz-authoring lint: enrolment is the marker comment on a line of its own", () => {
  const mention = `// Do not add ${MARKER} until the answer choices are rewritten.`;
  const blockMention = `/* Leave the opt-in off until the choices are rewritten:\n${MARKER}\n*/`;
  // A real, large lab file for the cases below. Lab 21 opted in with the marker (as every Track 5 lab does), so its own opt-in
  // line is taken out: what these cases prove is that a comment which only MENTIONS the marker enrols nothing.
  const lab21WithoutItsOptIn = read("lab21.tsx")
    .split("\n")
    .filter((line) => line.trim() !== MARKER)
    .join("\n");

  it.each([
    ["the marker alone", `${MARKER}\n`, true],
    ["the marker indented, with trailing spaces", `const a = 1;\n    ${MARKER}  \n`, true],
    ["a comment that mentions it", mention, false],
    ["a comment that ends by naming it", `// To opt in, add ${MARKER}`, false],
    ["the marker followed by more words", `${MARKER} once the quizzes are rewritten`, false],
    ["the marker after code", `const a = 1; ${MARKER}`, false],
    ["the marker inside a block comment", `${blockMention}\nexport const x = 1;\n`, false],
    ["the marker inside a JSX block comment", `export const x = <div>{/*\n${MARKER}\n*/}</div>;\n`, false],
    ["the marker inside a template literal", `const s = \`\n${MARKER}\n\`;\n`, false],
    ["Lab 21 under a comment that mentions it", `${mention}\n${lab21WithoutItsOptIn}`, false],
    ["Lab 21 under a block comment containing the marker", `${blockMention}\n${lab21WithoutItsOptIn}`, false],
    ["Lab 21 as it is, with its own opt-in line", read("lab21.tsx"), true],
  ])("%s enrols: %s", (_name, source, enrols) => {
    expect(isEnrolled(source)).toBe(enrols);
  });

  it.each([
    [`${MARKER}.`, true],
    ["//quiz-authoring: balanced", true],
    [`${MARKER} for now`, true],
    [MARKER, false],
    [mention, false],
  ])("treats the comment %j as a stray marker: %s", (line, stray) => {
    expect(isStrayMarker(line)).toBe(stray);
  });
});

describe("quiz-authoring lint: the labs", () => {
  it("finds the lab files it lints, so enrolment is not checked against nothing", () => {
    expect(labFiles).toContain("lab10.tsx");
    expect(labFiles.length).toBeGreaterThanOrEqual(27);
  });

  it("reads every quiz in Labs 01-20, so the reader is proven against the real corpus and not only samples", () => {
    const found = legacyLabFiles.flatMap((file) =>
      quizzesIn(read(file)).map(({ line, quiz }) => ({ where: `${file}:${line}`, quiz })),
    );
    const unreadable = found.filter(({ quiz }) => typeof quiz === "string").map(({ where }) => where);

    expect(found.length).toBeGreaterThanOrEqual(15);
    expect(unreadable).toEqual([]);
  });

  it("never enrols Lab 10: a locked portfolio test pins its quizzes to correct={1}", () => {
    expect(isEnrolled(read("lab10.tsx"))).toBe(false);
  });

  it("has no marker typed slightly wrong, which would leave a lab silently unlinted", () => {
    const stray = labFiles.flatMap((file) =>
      standaloneLineComments(read(file)).filter(isStrayMarker).map((line) => `${file}: ${line}`),
    );

    expect(stray).toEqual([]);
  });

  it(`reads every quiz in the ${enrolled.length} enrolled lab(s) and holds each to R1`, () => {
    expect(enrolled.flatMap((file) => violationsIn(file, read(file)))).toEqual([]);
  });

  it("holds the enrolled quizzes together to R2", () => {
    const quizzes = enrolled.flatMap((file) =>
      quizzesIn(read(file)).flatMap(({ quiz }) => (typeof quiz === "string" ? [] : [quiz])),
    );

    expect(spreadViolation(quizzes)).toBeUndefined();
  });
});
