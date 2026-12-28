import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * The rules every Track 5 simulation keeps (the common spec, sections 2 to 4), held to Lab 27's own folder, which the kit's
 * contract test does not scan. Each has broken a gate before:
 *
 *  - Tests find Cmd, FileCard and Quiz by prop name and by class, so a simulation never takes a prop named lines, path,
 *    content, options, correct or stepKey, never uses the exact button labels those cards use, and never uses the classes
 *    snippet, note, verify-card, quiz or idg.
 *  - A step body is rendered on the server, so nothing here reads window, document, localStorage or matchMedia, and nothing
 *    reaches the network, the sandbox or the bench: the replay must work signed out.
 *  - The replay never executes typed JavaScript: nothing here evaluates a string, builds a function from one or loads a module
 *    by a computed name.
 *  - Files stay under 400 lines, no console output is left in, and no file is named labNN.tsx.
 */

const here = dirname(fileURLToPath(import.meta.url));
const SIM = resolve(here, "../../client/src/labs/sims/lab27");

const RESERVED_PROPS = ["lines", "path", "content", "options", "correct", "stepKey"];
const RESERVED_LABELS = [
  "Run it ▸",
  "Insert for me ▸",
  "Written ✓",
  "Verify ▸",
  "Verify again",
  "Check answer ▸",
  "Mark complete ▸",
  "Send to Copilot ▸",
];
const RESERVED_CLASSES = ["snippet", "note", "verify-card", "quiz"];
/** What a simulation must not touch: the browser at render time, every way out of the page, and every way to run typed code. */
const FORBIDDEN: readonly (readonly [string, RegExp])[] = [
  ["window", /\bwindow\b/],
  ["document", /\bdocument\b/],
  ["localStorage", /\blocalStorage\b/],
  ["sessionStorage", /\bsessionStorage\b/],
  ["matchMedia", /\bmatchMedia\b/],
  ["fetch(", /\bfetch\s*\(/],
  ["XMLHttpRequest", /\bXMLHttpRequest\b/],
  ["WebSocket", /\bWebSocket\b/],
  ["an /api/ path", /\/api\//],
  ["the studio api client", /from\s+["'][^"']*\/api["']/],
  ["the studio controller", /from\s+["'][^"']*\/controller["']/],
  ["eval(", /\beval\s*\(/],
  ["new Function", /\bnew\s+Function\b/],
  ["Function(", /(^|[^\w.])Function\s*\(/],
  ["a dynamic import(", /\bimport\s*\(/],
  ["require(", /\brequire\s*\(/],
  ["the vm module", /from\s+["'](?:node:)?vm["']/],
  ["child_process", /\bchild_process\b/],
  ["setTimeout with a string", /\bsetTimeout\s*\(\s*["'`]/],
];

interface Source {
  file: string;
  text: string;
}

const sources = (): Source[] =>
  readdirSync(SIM, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.(tsx?|css)$/.test(entry.name))
    .map((entry) => {
      const full = join(entry.parentPath, entry.name);
      return { file: relative(SIM, full).replace(/\\/g, "/"), text: readFileSync(full, "utf8").replace(/\r\n/g, "\n") };
    });

const all = sources();
const scripts = all.filter(({ file }) => /\.tsx?$/.test(file));
const markup = all.filter(({ file }) => file.endsWith(".tsx"));

/** The source with // and block comments blanked, so a rule is judged on code and not on prose that names it. */
const code = (text: string): string =>
  text.replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, " ")).replace(/(^|[^:])\/\/.*$/gm, "$1");

/** Every class token written in a className="…" or className={`…`} in the source. */
function classTokens(text: string): string[] {
  return [...text.matchAll(/className=(?:"([^"]*)"|\{`([^`]*)`\}|\{"([^"]*)"\})/g)]
    .flatMap((match) => (match[1] ?? match[2] ?? match[3] ?? "").split(/\s+/))
    .filter((token) => token !== "" && !token.startsWith("$"));
}

const isReservedClass = (token: string): boolean => RESERVED_CLASSES.includes(token) || token === "idg" || token.startsWith("idg-");

describe("Lab 27's simulation folder is found, so the scans below are not about nothing", () => {
  it("sims.lab27.holdsThePlayerItsPureLogicItsProjectionAndItsStylesheet", () => {
    expect(all.map(({ file }) => file).sort()).toEqual(
      expect.arrayContaining([
        "PlayerParts.tsx",
        "TrajectoryPlayer.tsx",
        "announce.ts",
        "event-line.ts",
        "fixture.ts",
        "issued-rule.ts",
        "player-board.css",
        "player.css",
        "replay-state.ts",
        "replay-view.ts",
        "replay.ts",
      ]),
    );
  });
});

describe("the simulation keeps its names clear of the cards the tests look for", () => {
  it("props.noComponent.declaresOrPassesANameLikeACardProp", () => {
    // The tests look at the props of React elements, so this holds the components (.tsx). The data modules (.ts) are exempt on
    // purpose: the recorded trial's own events carry a field named content (data.content), which is the real trajectory
    // format and is never a prop. The guard below keeps that exemption sound.
    const offending = markup.flatMap(({ file, text }) =>
      code(text)
        .split("\n")
        .flatMap((line, i) => {
          const declared = new RegExp(`^\\s*(?:readonly\\s+)?(${RESERVED_PROPS.join("|")})\\??\\s*:`).exec(line);
          const passed = new RegExp(`\\s(${RESERVED_PROPS.join("|")})=[{"]`).exec(line);
          const name = declared?.[1] ?? passed?.[1];
          return name ? [`${file}:${i + 1} uses the reserved prop name "${name}"`] : [];
        }),
    );

    expect(offending).toEqual([]);
  });

  it("props.noComponent.spreadsAnObjectIntoItsProps", () => {
    // A spread would carry a data object's fields (content, path, …) into a component as props past the scan above.
    const offending = markup.filter(({ text }) => /\{\.\.\.[\w.[\]]+\}/.test(code(text))).map(({ file }) => file);

    expect(offending).toEqual([]);
  });

  it("props.theScan.isLiveForADeclaredAndAPassedName", () => {
    const hit = (line: string): boolean =>
      new RegExp(`^\\s*(?:readonly\\s+)?(${RESERVED_PROPS.join("|")})\\??\\s*:`).test(line) ||
      new RegExp(`\\s(${RESERVED_PROPS.join("|")})=[{"]`).test(line);

    expect(hit("  lines: string[];")).toBe(true);
    expect(hit("  readonly content?: string;")).toBe(true);
    expect(hit('<Rows options={rows} correct="1" />')).toBe(true);
    expect(hit("  rows: readonly RowView[];")).toBe(false);
  });

  it("labels.noControl.usesAnExactLabelOfCmdFileCardQuizOrVerify", () => {
    const offending = scripts.flatMap(({ file, text }) =>
      RESERVED_LABELS.filter((label) => code(text).includes(label)).map((label) => `${file} uses "${label}"`),
    );

    expect(offending).toEqual([]);
  });

  it("labels.noControl.usesTheWordPreviousBecauseTheFirstPreviousButtonOfTheStepIsThePipelineDiagrams", () => {
    // interactive-diagram.test.ts takes the first button whose text holds "Previous" to be the diagram's and checks that it is
    // aria-disabled. The replay comes first in the step, so a button of its own named Previous would be found instead.
    const offending = markup.filter(({ text }) => />[^<>]*\bPrevious\b[^<>]*</.test(code(text))).map(({ file }) => file);

    expect(offending).toEqual([]);
  });

  it("classes.noMarkup.usesSnippetNoteVerifyCardQuizOrIdg", () => {
    const offending = markup.flatMap(({ file, text }) =>
      classTokens(code(text)).filter(isReservedClass).map((token) => `${file} uses the class "${token}"`),
    );

    expect(offending).toEqual([]);
  });

  it("attributes.noMarkup.usesADiagramGroupOrNodeAttributeThePipelineTestsCount", () => {
    // The pipeline diagram's tests count every data-diagram-group in the step body, so the replay must not add one.
    const offending = markup.filter(({ text }) => /data-diagram-/.test(code(text))).map(({ file }) => file);

    expect(offending).toEqual([]);
  });

  it("classes.theStylesheet.onlyStylesTpClassesAndTheOneKitChipWorkaroundAndNeverAReservedOne", () => {
    const css = all
      .filter(({ file }) => file.endsWith(".css"))
      .map(({ text }) => text.replace(/\/\*[\s\S]*?\*\//g, ""))
      .join("\n");
    // Class selectors only: a "." that follows a selector or a space, not the dot in a number such as 0.1.
    const selectors = [...css.matchAll(/(?<![\w\d])\.([a-z][\w-]*)/g)].map((match) => match[1] ?? "");
    const reserved = selectors.filter((name) => isReservedClass(name));
    const outsideThePlayer = [...new Set(selectors)].filter((name) => !name.startsWith("tp") && !["manual", "sim-chip"].includes(name));

    expect(css.length).toBeGreaterThan(0);
    expect(reserved).toEqual([]);
    expect(outsideThePlayer).toEqual([]);
  });

  it("classifier.isLive.itFlagsAReservedClassAndLeavesThePlayersAlone", () => {
    expect(classTokens('<div className="tp-button note" />').filter(isReservedClass)).toEqual(["note"]);
    expect(classTokens("<li className={`tp-link is-${state}`} />").filter(isReservedClass)).toEqual([]);
    expect(classTokens('<div className="idg-node" />').filter(isReservedClass)).toEqual(["idg-node"]);
  });
});

describe("the simulation stays in the browser, renders on the server and never runs typed code", () => {
  it.each(FORBIDDEN)("forbidden.%s.isNeverUsed", (name, pattern) => {
    const offending = scripts.filter(({ text }) => pattern.test(code(text))).map(({ file }) => file);

    expect(offending, `${name} appears in ${offending.join(", ")}`).toEqual([]);
  });

  it("forbidden.theScan.isLiveForEachPattern", () => {
    const hits = (sample: string): string[] => FORBIDDEN.filter(([, pattern]) => pattern.test(code(sample))).map(([name]) => name);

    expect(hits("const w = window.innerWidth;")).toEqual(["window"]);
    expect(hits("await fetch(url);")).toEqual(["fetch("]);
    expect(hits('post("/api/terminal");')).toEqual(["an /api/ path"]);
    expect(hits('import { api } from "../../api";')).toEqual(["the studio api client"]);
    expect(hits("eval(text);")).toEqual(["eval("]);
    expect(hits("const run = new Function(source);")).toEqual(["new Function", "Function("]);
    expect(hits("const run = Function(source);")).toEqual(["Function("]);
    expect(hits("const sig = typeof Function;")).toEqual([]);
    expect(hits("const m = await import(name);")).toEqual(["a dynamic import("]);
    expect(hits("// window.localStorage and eval( are not used")).toEqual([]);
  });
});

describe("the simulation stays small and quiet", () => {
  it("files.everyOne.isUnder400Lines", () => {
    const long = all.map(({ file, text }) => ({ file, lines: text.split("\n").length })).filter(({ lines }) => lines > 400);

    expect(long).toEqual([]);
  });

  it("functions.noOneInTheLogic.isLongerThanFiftyLines", () => {
    // A rough count: a function that starts at a "function" keyword in column 0 and ends at the next "}" in column 0.
    const long = scripts.flatMap(({ file, text }) =>
      [...text.matchAll(/^(?:export )?function [^\n]*\{\n[\s\S]*?\n\}/gm)]
        .map((match) => ({ file, lines: match[0].split("\n").length, head: match[0].split("\n")[0] ?? "" }))
        .filter(({ lines }) => lines > 50),
    );

    expect(long).toEqual([]);
  });

  it("console.noSource.leavesOutputBehind", () => {
    const offending = scripts.filter(({ text }) => /\bconsole\./.test(code(text))).map(({ file }) => file);

    expect(offending).toEqual([]);
  });

  it("names.noFile.isCalledLabNNTsx", () => {
    expect(all.filter(({ file }) => /(^|\/)lab\d+\.tsx$/.test(file)).map(({ file }) => file)).toEqual([]);
  });

  it("stepKeys.noSource.writesAKeyThatLabContentWouldReadAsAStep", () => {
    // lab-content.test.ts reads steps out of labNN.tsx by the text key: "labNN/…". Data belongs here, not in that file,
    // and nothing here may spell that pattern, so a projection can never be taken for a step.
    const offending = scripts.filter(({ text }) => /\bkey:\s*"lab\d{2}\//.test(text)).map(({ file }) => file);

    expect(offending).toEqual([]);
  });
});

describe("the simulation shows AIC and never raw nano-AIU", () => {
  it("text.noSourceOfTheSimulation.writesNanoAiuOrTheBareWordAiu", () => {
    // recorded-runs.tsx is what a real tool printed, word for word, and that tool prints both units.
    const offending = scripts.filter(({ file, text }) => file !== "recorded-runs.tsx" && /nano[-_ ]?aiu|\bAIU\b/i.test(code(text).replace(/\/\*[\s\S]*?\*\//g, ""))).map(({ file }) => file);

    expect(offending).toEqual([]);
  });
});
