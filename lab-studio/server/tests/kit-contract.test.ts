import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Fragment, createElement, type ComponentType, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";

/**
 * The rules the simulation kit (client/src/labs/kit) must keep, each of which has broken a gate before:
 *
 *  - Tests find Cmd, FileCard and Quiz by prop name and by class, so kit components never take a prop named lines, path,
 *    content, options, correct or stepKey, never use the exact button labels those cards use, and never use the classes
 *    snippet, note, verify-card, quiz or idg.
 *  - Files stay under 400 lines, and no console output is left in.
 *  - Portfolio collects lessons with /^lab\d+\.tsx$/, so no file under client/src is named labNN.tsx but the 27 labs.
 *  - A step holds at most one BenchDrawer, and a drawer is a native <details>, closed by default.
 */

const here = dirname(fileURLToPath(import.meta.url));
const client = resolve(here, "../../client/src");
const KIT = join(client, "labs/kit");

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

/** Every source file of the kit, by path relative to the kit folder, comments included. */
function kitSources(): { file: string; text: string }[] {
  return readdirSync(KIT, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.(tsx?|css)$/.test(entry.name))
    .map((entry) => {
      const full = join(entry.parentPath, entry.name);
      return { file: relative(KIT, full).replace(/\\/g, "/"), text: readFileSync(full, "utf8").replace(/\r\n/g, "\n") };
    });
}

const markup = kitSources().filter(({ file }) => file.endsWith(".tsx"));

/** The source with // and block comments blanked, so a rule is judged on code and not on prose that names it. */
const code = (text: string): string =>
  text.replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, " ")).replace(/(^|[^:])\/\/.*$/gm, "$1");

/** Every class token written in a className="…" or className={`…`} in the source. */
function classTokens(text: string): string[] {
  return [...text.matchAll(/className=(?:"([^"]*)"|\{`([^`]*)`\}|\{"([^"]*)"\})/g)]
    .flatMap((match) => (match[1] ?? match[2] ?? match[3] ?? "").split(/\s+/))
    .filter((token) => token !== "" && !token.startsWith("$"));
}

const isReservedClass = (token: string): boolean =>
  RESERVED_CLASSES.includes(token) || token === "idg" || token.startsWith("idg-");

describe("the kit keeps its names clear of the cards the tests look for", () => {
  it("kit.sources.areFoundSoTheScansBelowAreNotAboutNothing", () => {
    const files = kitSources().map(({ file }) => file);

    expect(files).toEqual(expect.arrayContaining(["SimFrame.tsx", "Drawer.tsx", "index.ts", "kit.css"]));
  });

  it("props.noKitComponent.declaresOrPassesAPropNamedLikeACardProp", () => {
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

  it("labels.noKitControl.usesAnExactLabelOfCmdFileCardQuizOrVerify", () => {
    const offending = kitSources().flatMap(({ file, text }) =>
      RESERVED_LABELS.filter((label) => code(text).includes(label)).map((label) => `${file} uses "${label}"`),
    );

    expect(offending).toEqual([]);
  });

  it("classes.noKitMarkup.usesSnippetNoteVerifyCardQuizOrIdg", () => {
    const offending = markup.flatMap(({ file, text }) =>
      classTokens(code(text)).filter(isReservedClass).map((token) => `${file} uses the class "${token}"`),
    );

    expect(offending).toEqual([]);
  });

  it("classes.theKitStylesheets.neverStyleTheReservedClasses", () => {
    const css = kitSources().filter(({ file }) => file.endsWith(".css")).map(({ text }) => text).join("\n");
    const offending = [...css.matchAll(/\.(snippet|note|verify-card|quiz|idg)(?![\w-])/g)].map((match) => match[0]);

    expect(css.length).toBeGreaterThan(0);
    expect(offending).toEqual([]);
  });

  it("classifier.isLive.itFlagsAReservedClassAndLeavesKitClassesAlone", () => {
    expect(classTokens('<div className="kit-drawer bench-drawer note" />').filter(isReservedClass)).toEqual(["note"]);
    expect(classTokens("<div className={`idg-node ${x}`} />").filter(isReservedClass)).toEqual(["idg-node"]);
    expect(classTokens('<div className="sim-frame flow-node" />').filter(isReservedClass)).toEqual([]);
  });
});

describe("the kit stays small and quiet", () => {
  it("files.everyKitFile.isUnder400Lines", () => {
    const long = kitSources()
      .map(({ file, text }) => ({ file, lines: text.split("\n").length }))
      .filter(({ lines }) => lines > 400);

    expect(long).toEqual([]);
  });

  it("console.noKitSource.leavesOutputBehind", () => {
    const offending = kitSources()
      .filter(({ file, text }) => !file.endsWith(".css") && /\bconsole\./.test(code(text)))
      .map(({ file }) => file);

    expect(offending).toEqual([]);
  });
});

describe("no new file is named labNN.tsx", () => {
  /** Every file under client/src whose name is labNN.tsx, by path relative to it. */
  function numberedLabFiles(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) return numberedLabFiles(full);
      return /^lab\d+\.tsx$/.test(name) ? [relative(client, full).replace(/\\/g, "/")] : [];
    });
  }

  it("labFiles.underTheClient.areExactlyTheTwentySevenLabs", () => {
    const expected = Array.from({ length: 27 }, (_, i) => `labs/lab${String(i + 1).padStart(2, "0")}.tsx`);

    expect(numberedLabFiles(client).sort()).toEqual(expected);
  });
});

interface KitModule {
  Drawer: ComponentType<{ title: ReactNode; children?: ReactNode }>;
  BenchDrawer: ComponentType<{ children?: ReactNode }>;
}

interface LabsModule {
  labs: { id: string; steps: { key: string; body: ReactNode }[] }[];
}

describe("drawers", () => {
  let kit: KitModule;
  let curriculum: LabsModule;

  beforeAll(async () => {
    kit = await vi.importActual<KitModule>(resolve(client, "labs/kit/index.ts"));
    curriculum = await vi.importActual<LabsModule>(resolve(client, "labs/index.ts"));
  });

  const html = (node: ReactNode): string => renderToStaticMarkup(createElement(Fragment, null, node));
  const benchDrawers = (body: ReactNode): number => (html(body).match(/class="kit-drawer bench-drawer"/g) ?? []).length;

  it("drawer.rendered.isANativeDetailsClosedByDefaultWithItsTitleAsTheSummary", () => {
    expect(html(createElement(kit.Drawer, { title: "Full file listing" }, createElement("pre", null, "x")))).toBe(
      '<details class="kit-drawer"><summary>Full file listing</summary><pre>x</pre></details>',
    );
  });

  it("benchDrawer.rendered.isADrawerWithTheBenchClassAndTheFixedSummary", () => {
    expect(html(createElement(kit.BenchDrawer, null, createElement("p", null, "cards")))).toBe(
      '<details class="kit-drawer bench-drawer"><summary>Optional · practice on the signed-in bench (Insert, Run it, Verify)</summary><p class="bench-drawer-hint">Use Insert and Run it here; the optional Verify card sits below this step when offered.</p><p>cards</p></details>',
    );
  });

  it("benchDrawer.inEveryRealStep.thereIsAtMostOne", () => {
    const tooMany = curriculum.labs.flatMap((lab) =>
      lab.steps.filter((step) => benchDrawers(step.body) > 1).map((step) => step.key),
    );

    expect(tooMany).toEqual([]);
  });

  it("benchDrawer.theCounter.isLiveForAStepThatHoldsTwo", () => {
    const two = createElement(
      Fragment,
      null,
      createElement(kit.BenchDrawer, null, "a"),
      createElement(kit.BenchDrawer, null, "b"),
    );

    expect(benchDrawers(two)).toBe(2);
    expect(benchDrawers(createElement(kit.BenchDrawer, null, "a"))).toBe(1);
  });
});
