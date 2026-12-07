import { describe, expect, it } from "vitest";
import {
  CONFIG_NAMES,
  ELIDED,
  INSTALL_COMMAND,
  ORG_REPLACED_NOTE,
  REVIEW_NOTE,
  SAMPLE_NOTE,
  SEARCH_COMMAND,
  activeCatalogs,
  catalogLine,
  installFromStack,
  precedence,
  projectYaml,
  runCommand,
  runOn,
  searchStack,
  sourceLine,
  sourceOf,
  type ConfigName,
} from "../../client/src/labs/sims/lab22/catalog-stack.js";
import {
  BUILT_IN_COMMUNITY,
  BUILT_IN_DEFAULT,
  CONFIG_LINE,
  CONTOSO_APPROVED,
  NO_RESULTS,
  SAMPLE_ID,
  USING_BUILT_INS,
  YAML_COMMUNITY,
  YAML_HEAD,
  YAML_ORG,
  notFoundLine,
  refusalLines,
  type Catalog,
} from "../../client/src/labs/sims/lab22/fixture-catalog.js";

/**
 * The catalog simulation's logic, apart from the component that renders it and the scene it keeps: how Spec Kit picks the
 * catalogs, what a search and an install-by-ID do with them, and what each prints. lab22-catalog-scene.test.ts holds the scene and
 * what a screen reader hears; lab22-catalog-parity.test.ts holds this logic and its data to the real fixture files.
 */

const catalog = (overrides: Partial<Catalog> & Pick<Catalog, "name">): Catalog => ({
  priority: 1,
  installAllowed: true,
  url: `https://example.test/${overrides.name}.json`,
  description: "",
  reachable: true,
  sampleIds: [],
  ...overrides,
});

describe("the active catalogs of each config", () => {
  it("activeCatalogs.noProjectFile.isTheBuiltInDefaultThenCommunity", () => {
    expect(activeCatalogs("builtin").map((c) => [c.name, c.priority, c.installAllowed])).toEqual([
      ["default", 1, true],
      ["community", 2, false],
    ]);
  });

  it("activeCatalogs.anOrgOnlyProjectFile.replacesTheBuiltInsInsteadOfAddingToThem", () => {
    expect(activeCatalogs("org").map((c) => c.name)).toEqual(["contoso-approved"]);
  });

  it("activeCatalogs.theRedeclaredFile.putsCommunityBackAsDiscoveryOnly", () => {
    expect(activeCatalogs("redeclared").map((c) => [c.name, c.priority, c.installAllowed])).toEqual([
      ["contoso-approved", 1, true],
      ["community", 2, false],
    ]);
  });

  it.each(CONFIG_NAMES)("activeCatalogs.%s.areInPriorityOrderLowestNumberFirst", (name) => {
    const priorities = activeCatalogs(name).map((c) => c.priority);

    expect(priorities).toEqual([...priorities].sort((a, b) => a - b));
  });

  it("sourceOf.noFile.isTheBuiltInsAndAnyFileIsTheProject", () => {
    expect(CONFIG_NAMES.map(sourceOf)).toEqual(["builtin", "project", "project"]);
  });

  it("sourceLine.eachSource.isTheLineCatalogListEndsWith", () => {
    expect(CONFIG_NAMES.map(sourceLine)).toEqual([USING_BUILT_INS, CONFIG_LINE, CONFIG_LINE]);
  });

  it("catalogLine.aCatalog.isNamePriorityAndWhetherItInstalls", () => {
    expect([catalogLine(BUILT_IN_DEFAULT), catalogLine(BUILT_IN_COMMUNITY)]).toEqual([
      "default (priority 1) — install allowed",
      "community (priority 2) — discovery only",
    ]);
  });
});

describe("the precedence strip", () => {
  const layers = (name: ConfigName): string[] => precedence(name).map((layer) => `${layer.id}:${layer.state}`);

  it("precedence.theOrder.isEnvThenProjectThenUserThenBuiltIns", () => {
    expect(precedence("builtin").map((layer) => layer.id)).toEqual(["env", "project", "user", "builtin"]);
  });

  it("precedence.withNoProjectFile.theBuiltInsAreTheFirstThatExists", () => {
    expect(layers("builtin")).toEqual(["env:absent", "project:absent", "user:absent", "builtin:active"]);
  });

  it.each(["org", "redeclared"] as const)(
    "precedence.%s.theProjectFileIsActiveAndTheLayersUnderItAreNeverRead",
    (name) => {
      expect(layers(name)).toEqual(["env:absent", "project:active", "user:skipped", "builtin:skipped"]);
    },
  );

  it.each(CONFIG_NAMES)("precedence.%s.exactlyOneLayerIsActiveBecauseTheFirstThatExistsWins", (name) => {
    expect(precedence(name).filter((layer) => layer.state === "active")).toHaveLength(1);
  });

  it("precedence.theEnvVariable.isNamedByTheLabsVariableAndIsNeverSetHere", () => {
    const [env] = precedence("builtin");

    expect([env?.name, env?.tag]).toEqual(["SPECKIT_PRESET_CATALOG_URL", "unset"]);
  });

  it("precedence.theShortNames.areTheSpecsEnvProjectUserBuiltIns", () => {
    expect(precedence("builtin").map((layer) => layer.label)).toEqual(["env", "project", "user", "built-ins"]);
  });

  it.each(CONFIG_NAMES)("precedence.%s.everyStateHasAWordForIt", (name) => {
    expect(precedence(name).every((layer) => layer.tag.length > 0)).toBe(true);
  });
});

describe("the project's catalog file", () => {
  const texts = (name: ConfigName): string[] => (projectYaml(name) ?? []).map((l) => l.text);
  const ORG_URL = '    url: "https://raw.githubusercontent.com/contoso/spec-kit-catalog/main/catalog.json"';
  const COMMUNITY_URL = '    url: "https://raw.githubusercontent.com/github/spec-kit/main/presets/catalog.community.json"';
  const ORG_EXCERPT = ["catalogs:", '  - name: "contoso-approved"', ORG_URL, "    priority: 1", "    install_allowed: true", ELIDED];
  const COMMUNITY_EXCERPT = ['  - name: "community"', COMMUNITY_URL, "    priority: 2", "    install_allowed: false", ELIDED];

  it("projectYaml.noProjectFile.hasNoYaml", () => {
    expect(projectYaml("builtin")).toBeNull();
  });

  it("projectYaml.orgOnly.isTheHeaderAndTheOrgEntryAlone", () => {
    expect(texts("org")).toEqual(ORG_EXCERPT);
  });

  it("projectYaml.redeclared.addsTheCommunityEntryAfterTheOrgEntry", () => {
    expect(texts("redeclared")).toEqual([...ORG_EXCERPT, ...COMMUNITY_EXCERPT]);
  });

  it("projectYaml.theOrgOnlyFile.isAnUntouchedPrefixOfTheRedeclaredOne", () => {
    expect(texts("redeclared").slice(0, texts("org").length)).toEqual(texts("org"));
  });

  it("projectYaml.theLinesTheLearnerAdds.areExactlyTheCommunityEntry", () => {
    const added = (projectYaml("redeclared") ?? []).filter((l) => l.entry === "community").map((l) => l.text);

    expect(added).toEqual(COMMUNITY_EXCERPT);
  });

  it("projectYaml.orgOnly.hasNoCommunityLine", () => {
    expect((projectYaml("org") ?? []).some((l) => l.entry === "community")).toBe(false);
  });

  it("projectYaml.theCommunityEntry.isDiscoveryOnly", () => {
    expect(texts("redeclared")).toContain("    install_allowed: false");
  });

  it("projectYaml.theDescriptionLines.areLeftOutAndEachMarkedWhereItStood", () => {
    const shown = texts("redeclared");

    expect(shown.filter((text) => /\bdescription:/.test(text))).toEqual([]);
    expect(shown.filter((text) => text === ELIDED)).toHaveLength(2);
  });

  it("projectYaml.theUrlLines.stayBecauseTheyNameWhereEachCatalogComesFrom", () => {
    expect(texts("redeclared").filter((text) => /^\s+url:/.test(text))).toEqual([ORG_URL, COMMUNITY_URL]);
  });

  it("projectYaml.theExcerpt.keepsTheLineCountOfTheFile", () => {
    expect(texts("redeclared")).toHaveLength(YAML_HEAD.length + YAML_ORG.length + YAML_COMMUNITY.length);
  });
});

describe("search on a stack of catalogs", () => {
  it("searchStack.governanceOnTheBuiltIns.findsTheCommunitySample", () => {
    expect(searchStack(activeCatalogs("builtin"), "governance")).toEqual([
      { id: SAMPLE_ID, catalog: "community", installAllowed: false },
    ]);
  });

  it("searchStack.governanceUnderTheOrgOnlyFile.findsNothingBecauseCommunityWasReplaced", () => {
    expect(searchStack(activeCatalogs("org"), "governance")).toEqual([]);
  });

  it("searchStack.governanceOnceCommunityIsRedeclared.findsTheSampleAgain", () => {
    expect(searchStack(activeCatalogs("redeclared"), "governance").map((h) => h.id)).toEqual([SAMPLE_ID]);
  });

  it.each(["GOVERNANCE", "Govern", "community-gov"])("searchStack.%s.matchesTheIdInAnyCase", (query) => {
    expect(searchStack(activeCatalogs("builtin"), query)).toHaveLength(1);
  });

  it("searchStack.aQueryTheIdDoesNotHold.findsNothing", () => {
    expect(searchStack(activeCatalogs("builtin"), "kubernetes")).toEqual([]);
  });

  it("searchStack.anEmptyQuery.listsEverythingTheStackCanSee", () => {
    expect(searchStack(activeCatalogs("builtin"), "  ")).toHaveLength(1);
  });

  it("searchStack.anUnreachableCatalog.listsNothingEvenWhenItHoldsTheId", () => {
    const silent = catalog({ name: "silent", reachable: false, sampleIds: ["secret-governance"] });

    expect(searchStack([silent], "governance")).toEqual([]);
  });

  it("searchStack.theContosoCatalog.listsNothingBecauseItsUrlIsIllustrative", () => {
    expect(CONTOSO_APPROVED.reachable).toBe(false);
  });

  it("a duplicate ID uses the higher-precedence catalog's policy for search and install in either input order", () => {
    const preferred = catalog({ name: "preferred", priority: 1, installAllowed: false, sampleIds: [SAMPLE_ID] });
    const fallback = catalog({ name: "fallback", priority: 2, sampleIds: [SAMPLE_ID] });

    for (const stack of [[preferred, fallback], [fallback, preferred]]) {
      const before = stack.map(({ name }) => name);

      expect(searchStack(stack, SAMPLE_ID)).toEqual([{ id: SAMPLE_ID, catalog: "preferred", installAllowed: false }]);
      expect(installFromStack(stack, SAMPLE_ID)).toEqual({ kind: "refused", id: SAMPLE_ID, catalog: "preferred" });
      expect(stack.map(({ name }) => name)).toEqual(before);
    }
  });
});

describe("install by ID on a stack of catalogs", () => {
  it("installFromStack.theSampleOnTheBuiltIns.isRefusedByCommunity", () => {
    expect(installFromStack(activeCatalogs("builtin"), SAMPLE_ID)).toEqual({ kind: "refused", id: SAMPLE_ID, catalog: "community" });
  });

  it("installFromStack.theSampleUnderTheOrgOnlyFile.isNotFoundBecauseNoActiveCatalogListsIt", () => {
    expect(installFromStack(activeCatalogs("org"), SAMPLE_ID)).toEqual({ kind: "not-found", id: SAMPLE_ID });
  });

  it("installFromStack.theSampleOnceCommunityIsRedeclared.isRefusedAgain", () => {
    expect(installFromStack(activeCatalogs("redeclared"), SAMPLE_ID)).toEqual({ kind: "refused", id: SAMPLE_ID, catalog: "community" });
  });

  it("installFromStack.anIdInAnInstallableCatalog.isAllowed", () => {
    const open = catalog({ name: "open", installAllowed: true, sampleIds: ["approved-preset"] });

    expect(installFromStack([open], "approved-preset")).toEqual({ kind: "allowed", id: "approved-preset", catalog: "open" });
  });

  it("installFromStack.anIdThatDiffersOnlyInCase.isNotFound", () => {
    expect(installFromStack(activeCatalogs("builtin"), "Community-Governance").kind).toBe("not-found");
  });

  it("installFromStack.anIdInAnUnreachableCatalog.isNotFound", () => {
    const silent = catalog({ name: "silent", reachable: false, sampleIds: ["hidden"] });

    expect(installFromStack([silent], "hidden").kind).toBe("not-found");
  });
});

describe("what a command prints under each config", () => {
  it("runCommand.searchOnTheBuiltIns.findsTheSampleAndSaysItIsIllustrative", () => {
    const output = runCommand("builtin", "search");

    expect([output.outcome, output.exit, output.hits.map((h) => h.id), output.note]).toEqual(["found", 0, [SAMPLE_ID], SAMPLE_NOTE]);
  });

  it("runCommand.searchUnderTheOrgOnlyFile.printsTheNoResultsLineAndExitsZero", () => {
    const output = runCommand("org", "search");

    expect([output.outcome, output.exit, output.rows.map((r) => r.text)]).toEqual(["none", 0, [NO_RESULTS]]);
  });

  it("runCommand.searchUnderTheOrgOnlyFile.leadsWithReplacementAndKeepsUrlSecondary", () => {
    expect(runCommand("org", "search").note).toBe(ORG_REPLACED_NOTE);
    expect(ORG_REPLACED_NOTE.toLowerCase().indexOf("replaces")).toBeLessThan(ORG_REPLACED_NOTE.toLowerCase().indexOf("unreachable"));
  });

  it("runCommand.searchOnceCommunityIsRedeclared.findsTheSampleAgain", () => {
    expect(runCommand("redeclared", "search").outcome).toBe("found");
  });

  it.each(["builtin", "redeclared"] as const)("runCommand.install.%s.isRefusedWithTheTwoLinesAndExitsOne", (name) => {
    const output = runCommand(name, "install");

    expect([output.outcome, output.exit, output.rows.map((r) => r.text)]).toEqual([
      "refused",
      1,
      [...refusalLines(SAMPLE_ID, "community")],
    ]);
  });

  it("runCommand.theRefusal.namesTheFromFormAsTheWayToReview", () => {
    expect(runCommand("redeclared", "install").rows[1]?.text).toContain("--from");
  });

  it("runCommand.theRefusalLines.areErrorToned", () => {
    expect(runCommand("redeclared", "install").rows.map((r) => r.tone)).toEqual(["error", "error"]);
  });

  it.each(["builtin", "redeclared"] as const)("runCommand.install.%s.theRefusalCarriesTheNoteThatSendsTheArchiveThroughReview", (name) => {
    expect(runCommand(name, "install").note).toBe(REVIEW_NOTE);
  });

  it("runOn.theRefusalOfAnyDiscoveryOnlyCatalog.carriesTheReviewNoteNotJustCommunitys", () => {
    const closed = catalog({ name: "closed", installAllowed: false, sampleIds: [SAMPLE_ID] });

    expect(runOn([closed], "install").note).toBe(REVIEW_NOTE);
  });

  it.each(CONFIG_NAMES.flatMap((name) => (["search", "install"] as const).map((command) => [name, command] as const)))(
    "runCommand.%s.%s.carriesTheReviewNoteWhenRefusedAndOnlyThen",
    (name, command) => {
      const output = runCommand(name, command);

      expect(output.note === REVIEW_NOTE).toBe(output.outcome === "refused");
    },
  );

  it("runOn.anIdAnInstallableCatalogLists.isNotSentToReview", () => {
    const open = catalog({ name: "open", installAllowed: true, sampleIds: [SAMPLE_ID] });

    expect(runOn([open], "install").note).not.toBe(REVIEW_NOTE);
  });

  it("REVIEW_NOTE.theSentence.isReviewTheArchiveFirstThenTheFromForm", () => {
    expect(REVIEW_NOTE).toBe("Review the archive first, then --from <archive-url>.");
  });

  it("REVIEW_NOTE.theSentence.neverClaimsAnApprovalAFetchOrAnInstall", () => {
    expect(REVIEW_NOTE).not.toMatch(/\b(approved|fetched|downloaded|installed|published)\b/i);
  });

  it("runCommand.installUnderTheOrgOnlyFile.isNotFoundAndExitsOne", () => {
    const output = runCommand("org", "install");

    expect([output.outcome, output.exit, output.rows.map((r) => r.text)]).toEqual(["not-found", 1, [notFoundLine(SAMPLE_ID)]]);
  });

  it("runCommand.aRefusalAndANotFound.shareAnExitCodeButAreDifferentOutcomes", () => {
    expect([runCommand("org", "install").exit, runCommand("redeclared", "install").exit]).toEqual([1, 1]);
    expect(runCommand("org", "install").outcome).not.toBe(runCommand("redeclared", "install").outcome);
  });

  it.each(CONFIG_NAMES)("runCommand.search.%s.exitsZeroEvenWhenItFindsNothing", (name) => {
    expect(runCommand(name, "search").exit).toBe(0);
  });

  it("runCommand.commandsShown.areTheLabsSearchAndTheCapturesAdd", () => {
    expect([SEARCH_COMMAND, INSTALL_COMMAND]).toEqual([
      "specify preset search governance",
      "specify preset add community-governance",
    ]);
  });

  it("runOn.anAllowedInstall.saysNothingIsFetchedAndNeverClaimsAnInstall", () => {
    const open = catalog({ name: "open", installAllowed: true, sampleIds: [SAMPLE_ID] });

    const output = runOn([open], "install");

    expect(output.rows.map((r) => r.text).join(" ")).toMatch(/nothing is fetched or installed here/);
  });

  it("runCommand.noOutput.claimsAnInstallHappened", () => {
    const everything = CONFIG_NAMES.flatMap((name) =>
      (["search", "install"] as const).flatMap((command) => runCommand(name, command).rows.map((r) => r.text)),
    );

    expect(everything.filter((text) => /\binstalled\b|✓/i.test(text))).toEqual([]);
  });
});
