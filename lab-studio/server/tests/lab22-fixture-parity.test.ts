import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it } from "vitest";
import { resetSandbox, writeWorkspaceFile } from "../src/sandbox.js";
import { runTerminalLine, type TermBlock } from "../src/sim-terminal.js";
import {
  CORE_DIR,
  CORE_TEXT,
  CORE_TOKEN,
  ELLIPSIS,
  GATE_HEADING,
  GOVERNANCE_HEADING,
  GOVERNANCE_ITEM,
  OVERRIDES_DIR,
  PLAN_WRAPPER,
  PRESET,
  PRESET_TEMPLATES,
  SIGN_OFF_HEADING,
  SPEC_RISK_HEADING,
  SPEC_TEXT,
  SPEC_TITLE,
  GOVERNANCE_TEXT,
  TEMPLATE_NAMES,
  type Strategy,
  type TemplateName,
} from "../../client/src/labs/sims/lab22/fixture.js";
import {
  compose,
  flatten,
  orderOf,
  resolveLayers,
  visibleLines,
  wrapError,
  type Layer,
} from "../../client/src/labs/sims/lab22/resolve.js";
import { initialScene, layersFor, reduce, resolveScene } from "../../client/src/labs/sims/lab22/scene.js";

/**
 * Parity: the composition explorer's projection of the Lab 22 fixtures, and its composition logic, held to the real files under
 * labs/fixtures/lab22/. The explorer carries a few lines of each template, copied; this test reads the files themselves and
 * fails when a copied line is no longer in the file, when preset.yml says something else about a template, or when the logic
 * stops producing gate, base, sign-off for the real wrapper. The files are read with LF endings, as a Windows checkout may
 * give them CRLF.
 */

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../..");
const fixture = (...path: string[]): string =>
  readFileSync(resolve(root, "labs/fixtures/lab22", ...path), "utf8").replace(/\r\n/g, "\n");

const PRESET_YML = fixture("contoso-sdd/preset.yml");
const PLAN_MD = fixture("contoso-sdd/templates/plan-template.md");
const SPEC_MD = fixture("contoso-sdd/templates/spec-template.md");
const TASKS_MD = fixture("contoso-sdd/templates/tasks-governance.md");
const LAB_MD = readFileSync(resolve(root, "labs/lab22.md"), "utf8").replace(/\r\n/g, "\n");
/** The lab's prose with its blockquote marks and line wrapping collapsed, so a sentence that wraps still matches. */
const LAB_FLAT = LAB_MD.replace(/^> ?/gm, "").replace(/\s+/g, " ");

const linesOf = (text: string): string[] => text.split("\n").map((line) => line.trimEnd());
const unquote = (value: string): string => value.trim().replace(/^"(.*)"$/, "$1");

/** The `preset:` block's id and version, and each `provides.templates` entry, read from preset.yml without a YAML library. */
function readPreset(yaml: string): {
  id: string;
  version: string;
  templates: { name: string; file: string; strategy: string | undefined }[];
} {
  const lines = linesOf(yaml);
  const field = (key: string, from: number, to: number): string => {
    const hit = lines.slice(from, to).find((line) => new RegExp(`^\\s+${key}:`).test(line));
    return unquote((hit ?? "").replace(new RegExp(`^\\s+${key}:`), "").replace(/\s+#.*$/, ""));
  };
  const presetAt = lines.findIndex((line) => line === "preset:");
  const presetEnd = lines.findIndex((line, i) => i > presetAt && /^\S/.test(line));
  const starts = lines.flatMap((line, i) => (/^\s+-\s+type:\s*"template"/.test(line) ? [i] : []));
  const tagsAt = lines.findIndex((line) => line === "tags:");
  return {
    id: field("id", presetAt, presetEnd),
    version: field("version", presetAt, presetEnd),
    templates: starts.map((start, n) => {
      const end = starts[n + 1] ?? (tagsAt > start ? tagsAt : lines.length);
      const strategy = field("strategy", start, end);
      return { name: field("name", start, end), file: field("file", start, end), strategy: strategy || undefined };
    }),
  };
}

describe("preset.yml and the explorer's projection of it", () => {
  const preset = readPreset(PRESET_YML);

  it("preset.theIdAndVersion.areThePresetTheExplorerNames", () => {
    expect({ id: preset.id, version: preset.version }).toEqual({ id: PRESET.id, version: PRESET.version });
  });

  it("preset.theSourceLabel.isTheIdThenVAndTheVersionAsTheCommandPrintsIt", () => {
    expect(PRESET.source).toBe(`${preset.id} v${preset.version}`);
  });

  it("preset.templates.areExactlyTheThreeTheExplorerOffers", () => {
    expect(preset.templates.map((t) => t.name).sort()).toEqual([...TEMPLATE_NAMES].sort());
  });

  it.each(TEMPLATE_NAMES)("preset.%s.hasTheFileTheExplorerComposes", (name: TemplateName) => {
    const entry = preset.templates.find((t) => t.name === name);

    expect(entry?.file).toBe(PRESET_TEMPLATES[name].file);
  });

  it.each(TEMPLATE_NAMES)("preset.%s.hasTheStrategyTheExplorerUsesOrTheDefaultReplace", (name: TemplateName) => {
    const declared = preset.templates.find((t) => t.name === name)?.strategy;

    expect((declared ?? "replace") as Strategy).toBe(PRESET_TEMPLATES[name].strategy);
  });

  it("preset.theManifest.setsNoPriorityWhichIsWhyItTakesTheDefaultTen", () => {
    expect([/^\s*priority:/m.test(PRESET_YML), PRESET.priority]).toEqual([false, 10]);
  });

  it("preset.theNameAndTheFile.differForTheAppendedFragment", () => {
    expect(PRESET_TEMPLATES["tasks-template"].file).not.toContain("tasks-template");
  });

  it("lab.thePriorityRule.saysDefaultTenLowerWinsAndTiesBreakAlphabetically", () => {
    expect(LAB_FLAT).toContain("Priority defaults to `10`; **lower numbers win**; ties break alphabetically by preset id");
  });

  it("lab.theFourLayers.areTheDirectoriesTheExplorerUses", () => {
    const rows = LAB_MD.split("\n").filter((line) => /^\| [1-4] \|/.test(line));

    expect(rows.map((row) => row.split("|")[3]?.trim())).toEqual([
      `\`${OVERRIDES_DIR}/\``,
      "`.specify/presets/<id>/`",
      "`.specify/extensions/<id>/`",
      `\`${CORE_DIR}/\``,
    ]);
  });
});

describe("the template excerpts are copied from the fixture templates", () => {
  const present = (text: string, line: string): boolean => linesOf(text).includes(line);

  it.each([
    ["the gate heading", GATE_HEADING],
    ["the sign-off heading", SIGN_OFF_HEADING],
  ])("planTemplate.%s.isALineOfThePlanFixture", (_what, line) => {
    expect(present(PLAN_MD, line)).toBe(true);
  });

  it.each([
    ["the title", SPEC_TITLE],
    ["the risk section", SPEC_RISK_HEADING],
  ])("specTemplate.%s.isALineOfTheSpecFixture", (_what, line) => {
    expect(present(SPEC_MD, line)).toBe(true);
  });

  it.each([
    ["the heading", GOVERNANCE_HEADING],
    ["the first task", GOVERNANCE_ITEM],
  ])("tasksGovernance.%s.isALineOfTheTasksFixture", (_what, line) => {
    expect(present(TASKS_MD, line)).toBe(true);
  });

  it("planTemplate.theToken.standsAloneOnALineExactlyOnce", () => {
    expect(linesOf(PLAN_MD).filter((line) => line === CORE_TOKEN)).toHaveLength(1);
  });

  it("planTemplate.theToken.isNamedNowhereElseInTheFileSoDeletingItIsNotMasked", () => {
    expect(PLAN_MD.split(CORE_TOKEN)).toHaveLength(2);
  });

  it("planTemplate.theProjection.keepsTheGateTheTokenAndTheSignOffInTheFilesOrder", () => {
    const real = (needle: string): number => PLAN_MD.indexOf(needle);
    const projected = (needle: string): number => PLAN_WRAPPER.indexOf(needle);
    const order = (at: (n: string) => number): boolean =>
      at(GATE_HEADING) < at(CORE_TOKEN) && at(CORE_TOKEN) < at(SIGN_OFF_HEADING);

    expect([order(real), order(projected)]).toEqual([true, true]);
  });

  it("planTemplate.everyLineOfTheProjectedWrapper.isInTheFileOrIsTheMarkedElision", () => {
    const fileLines = new Set(linesOf(PLAN_MD));
    const stray = linesOf(PLAN_WRAPPER).filter((line) => line !== "" && line !== ELLIPSIS && !fileLines.has(line));

    expect(stray).toEqual([]);
  });

  it("specAndTasks.everyLineOfTheProjections.isInTheFileOrIsTheMarkedElision", () => {
    const stray = [
      ...linesOf(SPEC_TEXT).filter((line) => line !== "" && line !== ELLIPSIS && !linesOf(SPEC_MD).includes(line)),
      ...linesOf(GOVERNANCE_TEXT).filter((line) => line !== "" && line !== ELLIPSIS && !linesOf(TASKS_MD).includes(line)),
    ];

    expect(stray).toEqual([]);
  });
});

// ── the logic, run on the real fixture files ─────────────────────────────────

const realLayer = (
  strategy: Strategy,
  text: string,
  names: Layer["names"],
  file = "x.md",
  source: string = PRESET.source,
): Layer => ({ source, file, strategy, text, names, illustrative: false, schematic: false });

const coreFor = (template: TemplateName): Layer => ({
  source: "core",
  file: `${CORE_DIR}/${template}.md`,
  strategy: "replace",
  text: CORE_TEXT[template],
  names: { whole: "base" },
  illustrative: false,
  schematic: true,
});

const PLAN_NAMES = { whole: "wrapper", before: "gate", after: "sign-off" } as const;

describe("the composition logic on the real fixture files", () => {
  it("planTemplate.theRealWrapperOverCore.resolvesToGateThenBaseThenSignOff", () => {
    const resolution = resolveLayers("plan-template", [realLayer("wrap", PLAN_MD, PLAN_NAMES), coreFor("plan-template")]);

    expect(orderOf(resolution.segments)).toBe("gate → base → sign-off");
  });

  it("planTemplate.theComposedText.hasTheGateBeforeTheBaseBeforeTheSignOff", () => {
    const result = compose([realLayer("wrap", PLAN_MD, PLAN_NAMES), coreFor("plan-template")]);
    const text = result.ok ? flatten(result.segments) : "";
    const base = CORE_TEXT["plan-template"].split("\n")[0] ?? "";

    expect(text.indexOf(GATE_HEADING) < text.indexOf(base) && text.indexOf(base) < text.indexOf(SIGN_OFF_HEADING)).toBe(true);
  });

  it("planTemplate.theComposedText.leavesNoTokenBehind", () => {
    const result = compose([realLayer("wrap", PLAN_MD, PLAN_NAMES), coreFor("plan-template")]);

    expect(result.ok && flatten(result.segments).includes(CORE_TOKEN)).toBe(false);
  });

  it("planTemplate.theComposedText.isTheWrapperWithTheBaseWhereTheTokenStood", () => {
    const result = compose([realLayer("wrap", PLAN_MD, PLAN_NAMES), coreFor("plan-template")]);

    expect(result.ok && flatten(result.segments)).toBe(PLAN_MD.replace(CORE_TOKEN, CORE_TEXT["plan-template"]));
  });

  it("planTemplate.theRealWrapperWithItsTokenDeleted.failsAsTheLabSays", () => {
    const broken = PLAN_MD.replace(CORE_TOKEN, "");

    const result = compose([realLayer("wrap", broken, PLAN_NAMES), coreFor("plan-template")]);

    expect(result).toEqual({ ok: false, error: wrapError(PRESET.source) });
  });

  it("planTemplate.theWarningTheExplorerPrints.isTheLabsMessageWordForWord", () => {
    const [warning] = resolveScene(reduce(reduce(initialScene, { type: "edit-source" }), { type: "reinstall" })).warnings;

    expect(LAB_FLAT).toContain(
      `Warning: composition error: Wrap strategy in 'contoso-sdd v1.0.0' is missing the {CORE_TEMPLATE} placeholder. The wrapper must contain {CORE_TEMPLATE} to indicate where the lower-priority content should be inserted.`,
    );
    expect(warning).toBe(
      `Warning: composition error: Wrap strategy in 'contoso-sdd v1.0.0' is missing the {CORE_TEMPLATE} placeholder. The wrapper must contain {CORE_TEMPLATE} to indicate where the lower-priority content should be inserted.`,
    );
  });

  it("tasksGovernance.theRealFragmentAppended.landsAfterTheBase", () => {
    const result = compose([realLayer("append", TASKS_MD, { whole: "governance" }), coreFor("tasks-template")]);
    const text = result.ok ? flatten(result.segments) : "";

    expect(text.indexOf(CORE_TEXT["tasks-template"].trim()) < text.indexOf(GOVERNANCE_HEADING)).toBe(true);
  });

  it("tasksGovernance.theSameRealFragmentPrepended.landsBeforeTheBase", () => {
    const result = compose([realLayer("prepend", TASKS_MD, { whole: "governance" }), coreFor("tasks-template")]);
    const text = result.ok ? flatten(result.segments) : "";

    expect(text.indexOf(GOVERNANCE_HEADING) < text.indexOf(CORE_TEXT["tasks-template"].trim())).toBe(true);
  });

  it("specTemplate.theRealReplacement.isTheWholeOutputAndCoreIsNotRead", () => {
    const result = compose([realLayer("replace", SPEC_MD, { whole: "replacement" }), coreFor("spec-template")]);

    expect(result.ok && flatten(result.segments)).toBe(SPEC_MD);
  });
});

describe("what the explorer shows is a subset of what the real files compose to", () => {
  const realComposed = (template: TemplateName): string[] => {
    const entry = PRESET_TEMPLATES[template];
    const text = { "spec-template": SPEC_MD, "plan-template": PLAN_MD, "tasks-template": TASKS_MD }[template];
    const result = compose([
      realLayer(entry.strategy, text, { whole: "x", before: "x", after: "x" }),
      coreFor(template),
    ]);
    return result.ok ? linesOf(flatten(result.segments)) : [];
  };

  it.each(TEMPLATE_NAMES)("%s.everyFixtureLineTheExplorerPrints.isInTheRealComposedText", (template: TemplateName) => {
    const scene = reduce(initialScene, { type: "select", template });
    const shown = (resolveScene(scene).segments ?? [])
      .filter((segment) => !segment.schematic)
      .flatMap((segment) => visibleLines(segment))
      .filter((line) => line !== ELLIPSIS);
    const real = new Set(realComposed(template));

    expect(shown.filter((line) => !real.has(line))).toEqual([]);
  });

  it.each(TEMPLATE_NAMES)("%s.theExplorersPresetLayer.pointsAtTheInstalledCopyOfTheFileThePresetNames", (template: TemplateName) => {
    const [presetLayerOfScene] = layersFor(reduce(initialScene, { type: "select", template }), template);

    expect(presetLayerOfScene?.file).toBe(`${PRESET.installedDir}/${PRESET_TEMPLATES[template].file}`);
  });
});

// ── the bench, held to the same fixtures and to the explorer ─────────────────

const BUNDLE_YML = fixture("contoso-sdd-bundle/bundle.yml");
const CATALOGS_YML = fixture("preset-catalogs.yml");
const BUNDLE_PATH = "../labs/fixtures/lab22/contoso-sdd-bundle";

interface Component {
  kind: "presets" | "extensions" | "workflows";
  id: string;
  version: string;
  priority: string | undefined;
  strategy: string | undefined;
}

/** bundle.yml's id and `provides:` components, read without a YAML library. Comments are skipped. */
function readBundle(yaml: string): { id: string; components: Component[] } {
  const lines = linesOf(yaml);
  const value = (line: string | undefined, key: string): string =>
    unquote((line ?? "").replace(new RegExp(`^\\s+(?:-\\s+)?${key}:`), "").replace(/\s+#.*$/, ""));
  const components: Component[] = [];
  let kind: Component["kind"] | undefined;
  for (const line of lines) {
    const heading = /^ {2}(presets|extensions|workflows):\s*$/.exec(line)?.[1] as Component["kind"] | undefined;
    if (heading) kind = heading;
    else if (kind && /^ {4}- id:/.test(line)) {
      components.push({ kind, id: value(line, "id"), version: "", priority: undefined, strategy: undefined });
    } else if (kind && /^ {6}(version|priority|strategy):/.test(line)) {
      const current = components[components.length - 1];
      const key = /^ {6}(version|priority|strategy):/.exec(line)?.[1] as "version" | "priority" | "strategy";
      if (current) components[components.length - 1] = { ...current, [key]: value(line, key) };
    }
  }
  return { id: value(lines.find((line) => /^ {2}id:/.test(line)), "id"), components };
}

/** preset-catalogs.yml's catalogs, read the same way. */
function readCatalogs(yaml: string): { name: string; priority: number; installAllowed: boolean }[] {
  const lines = linesOf(yaml);
  const starts = lines.flatMap((line, i) => (/^\s+-\s+name:/.test(line) ? [i] : []));
  return starts.map((start, n) => {
    const block = lines.slice(start, starts[n + 1] ?? lines.length);
    const pick = (key: string): string => {
      const found = block.find((line) => new RegExp(`^\\s+(?:-\\s+)?${key}:`).test(line)) ?? "";
      return unquote(found.replace(new RegExp(`^\\s+(?:-\\s+)?${key}:`), "").replace(/\s+#.*$/, ""));
    };
    return { name: pick("name"), priority: Number(pick("priority")), installAllowed: pick("install_allowed") === "true" };
  });
}

describe("the bench agrees with the fixtures and with the explorer", () => {
  beforeEach(() => {
    resetSandbox();
  });

  const bench = (line: string): TermBlock[] => runTerminalLine(line, "shell").blocks;
  const texts = (line: string): string[] => bench(line).map((block) => block.text);
  const writePreset = (planWrapper: string): void => {
    writeWorkspaceFile(`${PRESET.installedDir}/preset.yml`, "preset:\n  id: contoso-sdd\n");
    writeWorkspaceFile(`${PRESET.installedDir}/${PRESET_TEMPLATES["plan-template"].file}`, planWrapper);
  };
  const chainLines = (resolution: ReturnType<typeof resolveScene>): string[] =>
    resolution.chain.map((entry) => `${entry.position}. [${entry.role}] ${entry.source} → ${entry.file}`);
  const brokenScene = reduce(reduce(initialScene, { type: "edit-source" }), { type: "reinstall" });
  const bundle = readBundle(BUNDLE_YML);
  /** What the lab's scenario cannot resolve yet: every component but the preset, which §22.4 installed. */
  const unresolved = bundle.components.filter((component) => component.kind !== "presets");
  const singular = (component: Component): string => component.kind.slice(0, -1);

  it("catalogList.everyLine.isTheCatalogPresetCatalogsYmlDeclares", () => {
    const expected = readCatalogs(CATALOGS_YML).map(
      (catalog) => `${catalog.name} (priority ${catalog.priority}) — ${catalog.installAllowed ? "install allowed" : "discovery only"}`,
    );

    expect(texts("specify preset catalog list")).toEqual(expected);
  });

  it("bundleYml.thePresetReference.carriesTheTwoFieldsTheLabSaysAreRequired", () => {
    const preset = bundle.components.find((component) => component.kind === "presets");

    expect({ priority: preset?.priority, strategy: preset?.strategy }).toEqual({ priority: "5", strategy: "replace" });
  });

  it("bundleYml.theComponentsTheLabCannotResolve.areTheExtensionAndTheWorkflowAtTheirPinnedVersions", () => {
    expect(unresolved.map((c) => `${singular(c)}:${c.id}@${c.version}`)).toEqual([
      "extension:contoso-review@1.0.0",
      "workflow:contoso-sdlc@1.0.0",
    ]);
  });

  it("bundleValidate.offline.noticesNameEachUnresolvedComponentThenTheValidLineNamesTheBundle", () => {
    const expected = [
      ...unresolved.map(
        (c) => `! Could not verify ${singular(c)} '${c.id}' offline (not bundled or installed); re-run validate online to check catalogs.`,
      ),
      `✓ ${bundle.id} is well-formed and valid.`,
    ];

    expect(texts(`specify bundle validate --path ${BUNDLE_PATH} --offline`)).toEqual(expected);
  });

  it("bundleValidate.offline.acceptsTheSameFixturePathWithWindowsSeparators", () => {
    const windowsPath = BUNDLE_PATH.replaceAll("/", "\\");
    const canonical = bench(`specify bundle validate --path ${BUNDLE_PATH} --offline`);

    expect(bench(`specify bundle validate --path ${windowsPath} --offline`)).toEqual(canonical);
    expect(canonical.at(-1)).toMatchObject({ text: `✓ ${bundle.id} is well-formed and valid.`, tone: "success", sim: true });
  });

  it("bundleValidate.online.listsEachUnresolvedReferenceWithItsVersionAndNotThePreset", () => {
    const expected = [
      "Manifest is invalid:",
      ...unresolved.map(
        (c) => `  - Unresolved reference ${singular(c)}:${c.id}@${c.version}: ${singular(c)} '${c.id}' is not bundled, installed, or present in any active catalog.`,
      ),
    ];

    expect(texts(`specify bundle validate --path ${BUNDLE_PATH}`)).toEqual(expected);
  });

  it("presetResolve.theHealthyChain.isTheExplorersChainLineForLine", () => {
    writePreset(PLAN_WRAPPER);

    expect(texts("specify preset resolve plan-template").slice(1)).toEqual(chainLines(resolveScene(initialScene)));
  });

  it("presetResolve.theBrokenWrap.printsTheSameChainAsTheExplorerAndTheExplorersWarnings", () => {
    writePreset(PLAN_WRAPPER.replace(CORE_TOKEN, ""));
    const printed = bench("specify preset resolve plan-template");
    const resolution = resolveScene(brokenScene);

    expect(printed.map((block) => block.text)).toEqual(expect.arrayContaining(chainLines(resolution)));
    expect(printed.filter((block) => block.tone === "error").map((block) => block.text).join(" ")).toBe(resolution.warnings.join(" "));
  });

  it("presetResolve.theBrokenWrap.keepsEveryLineOfTheHealthyOutput", () => {
    writePreset(PLAN_WRAPPER);
    const healthy = texts("specify preset resolve plan-template");
    writePreset(PLAN_WRAPPER.replace(CORE_TOKEN, ""));

    expect(texts("specify preset resolve plan-template")).toEqual(expect.arrayContaining(healthy));
  });
});
