import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it } from "vitest";
import { resetSandbox } from "../src/sandbox.js";
import { runTerminalLine } from "../src/sim-terminal.js";
import {
  CONFIG_NAMES,
  ELIDED,
  REVIEW_NOTE,
  activeCatalogs,
  catalogLine,
  precedence,
  projectYaml,
  runCommand,
} from "../../client/src/labs/sims/lab22/catalog-stack.js";
import {
  BUILT_IN_COMMUNITY,
  CATALOGS_YML_LINES,
  CATALOG_JSON_TEXT,
  CONTOSO_APPROVED,
  DECLARED_COMMUNITY,
  SAMPLE_ID,
  SAMPLE_QUERY,
  YAML_COMMUNITY,
  YAML_HEAD,
  YAML_ORG,
  refusalLines,
  type Catalog,
} from "../../client/src/labs/sims/lab22/fixture-catalog.js";
import { PRESET } from "../../client/src/labs/sims/lab22/fixture.js";

/**
 * Parity: the catalog simulation's projection of the Lab 22 catalog fixtures, held to the real files. The simulation carries the
 * two files' text and a few facts about them; this test reads the files themselves and fails when the text is no longer the
 * file's, when preset-catalogs.yml says something else about a catalog, when the lab or its figure stops saying what the
 * simulation shows, or when the bench and the simulation disagree about the refusal. The files are read with LF endings, as a
 * Windows checkout may give them CRLF.
 */

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../..");
const lf = (text: string): string => text.replace(/\r\n/g, "\n");
const read = (...path: string[]): string => lf(readFileSync(resolve(root, ...path), "utf8"));
const fixture = (...path: string[]): string => read("labs/fixtures/lab22", ...path);

const CATALOGS_YML = fixture("preset-catalogs.yml");
const CATALOG_JSON = fixture("catalog.json");
const LAB_MD = read("labs/lab22.md");
/** The lab's prose with its blockquote marks and line wrapping collapsed, so a sentence that wraps still matches. */
const LAB_FLAT = LAB_MD.replace(/^> ?/gm, "").replace(/\s+/g, " ");
const SVG = read("docs/images/labs/lab22-speckit-org-catalog.svg");

const unquote = (value: string): string => value.trim().replace(/^"(.*)"$/, "$1");

/** preset-catalogs.yml's catalogs, every field the simulation carries, read without a YAML library. */
function readCatalogs(yaml: string): Pick<Catalog, "name" | "url" | "priority" | "installAllowed" | "description">[] {
  const lines = yaml.split("\n");
  const starts = lines.flatMap((text, i) => (/^\s+-\s+name:/.test(text) ? [i] : []));
  return starts.map((start, n) => {
    const block = lines.slice(start, starts[n + 1] ?? lines.length);
    const pick = (key: string): string => {
      const found = block.find((text) => new RegExp(`^\\s+(?:-\\s+)?${key}:`).test(text)) ?? "";
      return unquote(found.replace(new RegExp(`^\\s+(?:-\\s+)?${key}:`), "").replace(/\s+#.*$/, ""));
    };
    return {
      name: pick("name"),
      url: pick("url"),
      priority: Number(pick("priority")),
      installAllowed: pick("install_allowed") === "true",
      description: pick("description"),
    };
  });
}

const fields = (c: Catalog): Pick<Catalog, "name" | "url" | "priority" | "installAllowed" | "description"> => ({
  name: c.name,
  url: c.url,
  priority: c.priority,
  installAllowed: c.installAllowed,
  description: c.description,
});

describe("preset-catalogs.yml and the simulation's projection of it", () => {
  const catalogs = readCatalogs(CATALOGS_YML);
  const content = CATALOGS_YML.split("\n").filter((text) => text.trim() !== "" && !text.trimStart().startsWith("#"));

  it("file.theEmbeddedText.isTheFilesTextLineForLine", () => {
    expect(`${CATALOGS_YML_LINES.join("\n")}\n`).toBe(CATALOGS_YML);
  });

  it("file.theFixture.declaresExactlyTheTwoCatalogsTheSimulationUses", () => {
    expect(catalogs.map((c) => c.name)).toEqual(["contoso-approved", "community"]);
  });

  it("file.theOrgCatalog.hasTheFieldsTheSimulationUses", () => {
    expect(catalogs[0]).toEqual(fields(CONTOSO_APPROVED));
  });

  it("file.theCommunityCatalog.hasTheFieldsTheSimulationUsesForItsRedeclaration", () => {
    expect(catalogs[1]).toEqual(fields(DECLARED_COMMUNITY));
  });

  it("file.theOrgCatalog.allowsInstallsAndCommunityDoesNot", () => {
    expect(catalogs.map((c) => c.installAllowed)).toEqual([true, false]);
  });

  it("file.theCommentFreeLines.arePreciselyTheThreeRunsTheSimulationShows", () => {
    expect([...YAML_HEAD, ...YAML_ORG, ...YAML_COMMUNITY]).toEqual(content);
  });

  it.each(["org", "redeclared"] as const)(
    "file.theExcerptShownUnder%s.isTheFilesOwnLinesWithOnlyDescriptionLeftOut",
    (name) => {
      const shown = (projectYaml(name) ?? []).map((row) => row.text);
      const same = shown.map((text, i) => (text === ELIDED ? /^\s+description:/.test(content[i] ?? "") : text === content[i]));

      expect(same.filter((ok) => !ok)).toEqual([]);
      expect(shown.length).toBeGreaterThan(0);
    },
  );

  it("file.theOrgOnlyExcerpt.endsWhereTheOrgEntryEndsInTheFile", () => {
    expect((projectYaml("org") ?? []).length).toBe(content.indexOf('  - name: "community"'));
  });

  it("file.theHeader.isTheCatalogsKeyAlone", () => {
    expect(YAML_HEAD).toEqual(["catalogs:"]);
  });

  it("file.eachEntry.startsAtItsNameLine", () => {
    expect([YAML_ORG[0], YAML_COMMUNITY[0]]).toEqual(['  - name: "contoso-approved"', '  - name: "community"']);
  });

  it("file.theCommunityEntry.isTheLastInTheFileSoTheOrgOnlyFileIsItsPrefix", () => {
    expect(content.slice(0, YAML_HEAD.length + YAML_ORG.length)).toEqual([...YAML_HEAD, ...YAML_ORG]);
  });

  it("file.theCommunityPriority.isLowerInPrecedenceThanTheOrgCatalog", () => {
    expect(DECLARED_COMMUNITY.priority).toBeGreaterThan(CONTOSO_APPROVED.priority);
  });

  it("file.theFixtureCommunityCatalog.pointsAtTheSameUrlAsTheBuiltInOne", () => {
    expect(DECLARED_COMMUNITY.url).toBe(BUILT_IN_COMMUNITY.url);
  });

  it("file.theCommunityEntrysComment.callsTheRefusalARedirectIntoReview", () => {
    const comments = CATALOGS_YML.replace(/\n\s*#/g, "").replace(/\s+/g, " ");

    expect(comments).toContain("so this is a redirect into review — not a dead end.");
  });
});

describe("catalog.json and the simulation's projection of it", () => {
  const published = JSON.parse(CATALOG_JSON) as {
    catalog_url: string;
    presets: Record<string, { id: string; version: string; tags: string[]; download_url: string }>;
  };

  it("file.theEmbeddedText.isTheFilesTextExactly", () => {
    expect(CATALOG_JSON_TEXT).toBe(CATALOG_JSON);
  });

  it("file.theCatalogUrl.isTheUrlPresetCatalogsYmlGivesTheOrgCatalog", () => {
    expect(published.catalog_url).toBe(CONTOSO_APPROVED.url);
  });

  it("file.thePublishedPreset.isTheOneTheLabInstalls", () => {
    expect([published.presets["contoso-sdd"]?.id, published.presets["contoso-sdd"]?.version]).toEqual([PRESET.id, PRESET.version]);
  });

  it("file.thePublishedPreset.isTaggedWithTheSearchTermSoARealOrgCatalogWouldListIt", () => {
    expect(published.presets["contoso-sdd"]?.tags).toContain(SAMPLE_QUERY);
  });

  it("file.theCatalog.publishesAnArchiveUrlThatFromWouldTake", () => {
    expect(published.presets["contoso-sdd"]?.download_url).toMatch(/\.zip$/);
  });
});

describe("the lab and its figure say what the simulation shows", () => {
  it("lab.thePrecedenceList.namesTheFourSourcesTheStripShows", () => {
    const names = precedence("builtin").map((layer) => layer.name);

    expect(names.slice(0, 3).filter((name) => !LAB_FLAT.includes(`\`${name}\``))).toEqual([]);
    expect(LAB_FLAT).toContain("the built-in stack: `default` (installable) + `community` (discovery-only)");
  });

  it("lab.theFourSources.areListedInThePrecedenceOrderTheStripUses", () => {
    const list = LAB_FLAT.slice(LAB_FLAT.indexOf("Spec Kit resolves catalogs in this order"));
    const at = precedence("builtin")
      .slice(0, 3)
      .map((layer) => list.indexOf(`\`${layer.name}\``));

    expect(at.every((i) => i >= 0)).toBe(true);
    expect(at).toEqual([...at].sort((a, b) => a - b));
  });

  it("lab.theFirstSourceThatExists.winsAndTheLayersDoNotMerge", () => {
    expect(LAB_FLAT).toContain("returns the **first layer that exists**");
    expect(LAB_FLAT).toContain("The moment step 2 exists, **step 4 never runs**");
  });

  it("lab.aProjectCatalogConfig.replacesTheDefaultsAndDoesNotMerge", () => {
    expect(LAB_FLAT).toContain("Catalog config *replaces* the defaults. It does not merge.");
  });

  it("lab.theContosoCatalogUrl.isIllustrativeAndContributesNothing", () => {
    expect(LAB_FLAT).toContain("The Contoso catalog URL in the fixture is illustrative and unreachable, so it contributes nothing");
    expect(CONTOSO_APPROVED.reachable).toBe(false);
  });

  it("lab.theSearch.isTheOneTheSimulationRuns", () => {
    expect(LAB_FLAT).toContain(`specify preset search ${SAMPLE_QUERY}`);
  });

  it("lab.theInstall.isRefusedAndNamesTheFromFormToUseInstead", () => {
    expect(LAB_FLAT).toContain("The install is **refused**, and the refusal names the `--from <archive-url>` form to use instead.");
    expect(refusalLines(SAMPLE_ID, "community")[1]).toContain("--from");
  });

  it("lab.aDiscoveryOnlyCatalog.redirectsDevelopersIntoReview", () => {
    expect(LAB_FLAT).toContain("Discovery-only redirects developers into review.");
  });

  it("lab.theReviewStep.comesBeforeAnArchiveIsInstalledWithFrom", () => {
    expect(LAB_FLAT).toContain("routing unreviewed presets through a review step before anyone installs an archive with `--from <url>`");
  });

  it("lab.theReviewNote.putsReviewBeforeTheFromFormAsTheLabDoes", () => {
    expect(REVIEW_NOTE.toLowerCase().indexOf("review")).toBeLessThan(REVIEW_NOTE.indexOf("--from"));
  });

  it("lab.theCommunityIdInTheLab.isAPlaceholderSoTheSampleIsLabelledIllustrative", () => {
    expect(LAB_FLAT).toContain("specify preset add <a-community-preset-id>");
    expect(LAB_FLAT).not.toContain(SAMPLE_ID);
  });

  it("figure.theCapture.usesTheSampleIdForTheRefusedInstall", () => {
    expect(SVG).toContain(`specify preset add ${SAMPLE_ID}`);
    expect(SVG).toContain(`Preset '${SAMPLE_ID}' is from the`);
  });

  it("figure.theRefusalPanel.redirectsToReviewBeforeTheFromForm", () => {
    expect(SVG).toContain("Redirects to review before: specify preset add --from");
  });

  it("figure.theCapture.listsTheFixtureCatalogsWithTheirPriorities", () => {
    expect(SVG).toContain("contoso-approved (priority 1)");
    expect(SVG).toContain("community (priority 2)");
  });

  it("figure.theCapturesPrecedencePanel.listsTheFourSourcesInTheStripsOrder", () => {
    const panel = SVG.slice(SVG.indexOf("Catalog Precedence (First Layer Wins)"));
    const at = ["SPECKIT_PRESET_CATALOG_URL", ".specify/preset-catalogs.yml", "~/.specify/preset-catalogs.yml", "Built-in default + community"].map(
      (name) => panel.indexOf(name),
    );

    expect(at.every((i) => i >= 0) && at.join() === [...at].sort((a, b) => a - b).join()).toBe(true);
  });
});

describe("the bench and the simulation agree", () => {
  beforeEach(() => {
    resetSandbox();
  });

  const bench = (line: string): string[] => runTerminalLine(line, "shell").blocks.map((block) => block.text);

  it("refusal.theBenchsAddOfAnId.isTheSimulationsTwoLinesJoined", () => {
    const [refusal] = bench(`specify preset add ${SAMPLE_ID}`);

    expect(refusal).toBe(refusalLines(SAMPLE_ID, "community").join(" "));
  });

  it("refusal.theSimulationsInstallUnderTheRedeclaredConfig.printsTheSameWordsAsTheBench", () => {
    const [refusal] = bench(`specify preset add ${SAMPLE_ID}`);
    const printed = runCommand("redeclared", "install").rows.map((row) => row.text);

    expect(printed.join(" ")).toBe(refusal);
  });

  it("catalogList.theBenchsLines.areTheSimulationsRedeclaredStackLineForLine", () => {
    expect(bench("specify preset catalog list")).toEqual(activeCatalogs("redeclared").map(catalogLine));
  });

  it("catalogList.theBuiltInCommunityLine.isTheBenchsCommunityLine", () => {
    expect(bench("specify preset catalog list")[1]).toBe(catalogLine(BUILT_IN_COMMUNITY));
  });

  it.each(CONFIG_NAMES)("catalogList.%s.everyActiveCatalogIsOneLineTheBenchCouldPrint", (name) => {
    expect(activeCatalogs(name).map(catalogLine).every((text) => /^[\w-]+ \(priority \d+\) — (install allowed|discovery only)$/.test(text))).toBe(true);
  });
});
