import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * The rules Lab 21's simulations (client/src/labs/sims/lab21) keep, each of which has broken a gate before. They are the kit's own
 * rules (kit-contract.test.ts holds the kit to them) applied to a lab's simulation folder:
 *
 *  - Tests find Cmd, FileCard and Quiz by prop name, label and class, so a simulation never takes a prop named lines, path,
 *    content, options, correct or stepKey, never uses the exact button labels those cards use, and never uses the classes
 *    snippet, note, verify-card, quiz or idg.
 *  - A simulation is deterministic and local: no network, no studio API or store, no browser globals, and nothing that animates.
 *  - Files stay under 400 lines and leave no console output behind.
 *  - Only a package, a sibling file or the kit is imported, never another lab or a file outside lab-studio/.
 */

const here = dirname(fileURLToPath(import.meta.url));
const SIMS = resolve(here, "../../client/src/labs/sims/lab21");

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

interface Source {
  file: string;
  text: string;
}

const sources = (): Source[] =>
  readdirSync(SIMS, { withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.(tsx?|css)$/.test(entry.name))
    .map((entry) => ({
      file: relative(SIMS, join(SIMS, entry.name)).replace(/\\/g, "/"),
      text: readFileSync(join(SIMS, entry.name), "utf8").replace(/\r\n/g, "\n"),
    }));

/** The source with // and block comments blanked, so a rule is judged on code and not on prose that names it. */
const code = (text: string): string =>
  text.replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, " ")).replace(/(^|[^:])\/\/.*$/gm, "$1");

const typescript = sources().filter(({ file }) => /\.tsx?$/.test(file));
const markup = typescript.filter(({ file }) => file.endsWith(".tsx"));
const styles = sources().filter(({ file }) => file.endsWith(".css"));

/**
 * The class tokens the markup writes: the text of a className string, the fixed text of a template, and the quoted branches of a
 * ternary inside one (a comparison such as `mode === "none"` is not a class and is left out).
 */
function classTokens(text: string): string[] {
  const attribute = /className=(?:"([^"]*)"|\{`((?:[^`$]|\$\{[^}]*\})*)`\}|\{"([^"]*)"\})/g;
  return [...text.matchAll(attribute)]
    .flatMap((match) => {
      const template = match[2];
      if (template === undefined) return (match[1] ?? match[3] ?? "").split(/\s+/);
      const branches = [...template.matchAll(/[?:]\s*"([^"]*)"/g)].map((branch) => branch[1] ?? "");
      return [template.replace(/\$\{[^}]*\}/g, " "), ...branches].flatMap((part) => part.split(/\s+/));
    })
    .filter((token) => token !== "");
}

const isReservedClass = (token: string): boolean =>
  RESERVED_CLASSES.includes(token) || token === "idg" || token.startsWith("idg-");

describe("the simulation folder is found, so the scans below are not about nothing", () => {
  it("sims.lab21.holdsTheLogicTheComponentsAndTheStyles", () => {
    expect(sources().map(({ file }) => file).sort()).toEqual([
      "BundleSim.tsx",
      "InstallTry.tsx",
      "LaunchPreview.tsx",
      "LoadLifecycle.tsx",
      "PolicyConsole.tsx",
      "PolicyPanes.tsx",
      "PreflightPanel.tsx",
      "QaRehearsal.tsx",
      "RoleTable.tsx",
      "fixture-bundle.ts",
      "fixture-launch.ts",
      "fixture-lifecycle.ts",
      "fixture-policy.ts",
      "fixture-qa.ts",
      "fixture-roles.ts",
      "lab21-base.css",
      "lab21-console.css",
      "lab21-launch.css",
      "lab21-preflight.css",
      "lab21-qa.css",
      "launch.ts",
      "lifecycle.ts",
      "policy.ts",
      "preflight.ts",
      "qa-rehearsal.ts",
    ]);
  });

  it("sims.lab21.holdsNoExtraAssetsBesidesSourceAndStyles", () => {
    expect(readdirSync(SIMS).filter((name) => !/\.(tsx?|css)$/.test(name))).toEqual([]);
  });
});

describe("the simulations keep their names clear of the cards the tests look for", () => {
  it("props.noSimulation.declaresOrPassesAPropNamedLikeACardProp", () => {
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

  it("labels.noSimulation.usesAnExactLabelOfCmdFileCardQuizOrVerify", () => {
    const offending = sources().flatMap(({ file, text }) =>
      RESERVED_LABELS.filter((label) => code(text).includes(label)).map((label) => `${file} uses "${label}"`),
    );

    expect(offending).toEqual([]);
  });

  it("classes.noSimulationMarkup.usesSnippetNoteVerifyCardQuizOrIdg", () => {
    const offending = markup.flatMap(({ file, text }) =>
      classTokens(code(text)).filter(isReservedClass).map((token) => `${file} uses the class "${token}"`),
    );

    expect(offending).toEqual([]);
  });

  it("classes.theStylesheet.neverStylesTheReservedClasses", () => {
    const css = styles.map(({ text }) => text).join("\n");
    const offending = [...css.matchAll(/\.(snippet|note|verify-card|quiz|idg)(?![\w-])/g)].map((match) => match[0]);

    expect(css.length).toBeGreaterThan(0);
    expect(offending).toEqual([]);
  });

  it("classes.everyClassTheSimulationsWrite.isPrefixedSoNoneReachesTheManualsOwnMarkup", () => {
    const unprefixed = markup.flatMap(({ file, text }) =>
      classTokens(code(text))
        .filter((token) => !token.startsWith("l21-") && !["is-primary", "is-wide", "is-removed", "is-active"].includes(token))
        .map((token) => `${file} uses the class "${token}"`),
    );

    expect(unprefixed).toEqual([]);
  });

  it("classifier.isLive.itFlagsAReservedClassAndLeavesTheLabsClassesAlone", () => {
    expect(classTokens('<div className="l21-pane note" />').filter(isReservedClass)).toEqual(["note"]);
    expect(classTokens("<div className={`idg-node ${x}`} />").filter(isReservedClass)).toEqual(["idg-node"]);
    expect(classTokens('<div className="l21-pane is-wide" />').filter(isReservedClass)).toEqual([]);
  });

  it("classifier.reads.theFixedPartAndTheQuotedBranchesOfATemplateButNotAComparison", () => {
    expect(classTokens('<li className={`l21-row${kept ? "" : " is-removed"}`} />')).toEqual(["l21-row", "is-removed"]);
    expect(classTokens('<div className={`l21-status${mode === "none" ? "" : " is-active"}`} />')).toEqual(["l21-status", "is-active"]);
    expect(classTokens('<div className={`snippet${hot ? " note" : ""}`} />').filter(isReservedClass)).toEqual(["snippet", "note"]);
  });
});

describe("the simulations are deterministic and local", () => {
  it("network.noSimulation.reachesForTheNetworkTheStudioApiOrItsStore", () => {
    const offending = typescript.flatMap(({ file, text }) =>
      [/\bfetch\s*\(/, /XMLHttpRequest/, /WebSocket/, /EventSource/, /sendBeacon/, /\/api\b/, /\bimport\s*\(/]
        .filter((pattern) => pattern.test(code(text)))
        .map((pattern) => `${file} matches ${pattern}`),
    );

    expect(offending).toEqual([]);
  });

  it("imports.everyOne.isAPackageASiblingOrTheKit", () => {
    const offending = typescript.flatMap(({ file, text }) =>
      [...code(text).matchAll(/\bfrom\s+"([^"]+)"/g)]
        .map((match) => match[1] as string)
        .filter((specifier) => !(specifier === "react" || specifier.startsWith("./") || specifier === "../../kit"))
        .map((specifier) => `${file} imports ${specifier}`),
    );

    expect(offending).toEqual([]);
  });

  it("browserGlobals.noSimulation.readsTheWindowTheDocumentStorageOrMatchMedia", () => {
    const offending = typescript.flatMap(({ file, text }) =>
      ["window", "document", "localStorage", "sessionStorage", "matchMedia", "navigator"]
        .filter((name) => new RegExp(`\\b${name}\\b`).test(code(text)))
        .map((name) => `${file} reads ${name}`),
    );

    expect(offending).toEqual([]);
  });

  it("time.noSimulation.usesTimersOrRandomness", () => {
    const offending = typescript.flatMap(({ file, text }) =>
      [/setTimeout/, /setInterval/, /requestAnimationFrame/, /Math\.random/, /Date\.now/, /new Date/]
        .filter((pattern) => pattern.test(code(text)))
        .map((pattern) => `${file} matches ${pattern}`),
    );

    expect(offending).toEqual([]);
  });

  it("motion.theStylesheet.neverAnimatesOrTransitions", () => {
    const css = styles.map(({ text }) => code(text)).join("\n");

    expect(css).not.toMatch(/@keyframes|animation\s*:|transition\s*:|scroll-behavior/);
  });
});

describe("the simulations stay small and quiet", () => {
  it("files.everyOne.isUnder400Lines", () => {
    const long = sources()
      .map(({ file, text }) => ({ file, lines: text.split("\n").length }))
      .filter(({ lines }) => lines > 400);

    expect(long).toEqual([]);
  });

  it("console.noSimulationSource.leavesOutputBehind", () => {
    const offending = typescript
      .filter(({ text }) => /(?<![\w./-])console\.(?:log|info|warn|error|debug|trace|table|dir)\b/.test(code(text)))
      .map(({ file }) => file);

    expect(offending).toEqual([]);
  });

  it("names.noFileHere.isNamedLabNNTsx", () => {
    expect(sources().filter(({ file }) => /^lab\d+\.tsx$/.test(file))).toEqual([]);
  });

  it("names.theComponentFileDoesNotShareItsBaseNameWithALogicFileSoImportsResolveOnCaseInsensitiveDisks", () => {
    const bases = sources().map(({ file }) => file.replace(/\.[^.]+$/, "").toLowerCase());

    expect(bases.filter((base, i) => bases.indexOf(base) !== i)).toEqual([]);
  });
});
