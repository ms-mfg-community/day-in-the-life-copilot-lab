import { describe, expect, it } from "vitest";
import {
  CONFIG_NAMES,
  ELIDED,
  INSTALL_COMMAND,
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
  type CommandName,
  type ConfigName,
} from "../../client/src/labs/sims/lab22/catalog-stack.js";
import {
  catalogAnnouncement,
  initialCatalog,
  outcomeSentence,
  outputOf,
  reduceCatalog,
  type CatalogAction,
  type CatalogScene,
} from "../../client/src/labs/sims/lab22/catalog-scene.js";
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
 * The catalog simulation's decisions, apart from the component that renders them: how Spec Kit picks the catalogs, what a search
 * and an install-by-ID do with them, and what the learner sees change as the project's config does. lab22-catalog-parity.test.ts
 * holds the same logic and its data to the real fixture files.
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

const play = (...actions: readonly CatalogAction[]): CatalogScene => actions.reduce(reduceCatalog, initialCatalog);
const config = (name: ConfigName): CatalogAction => ({ type: "config", config: name });
const run = (command: CommandName): CatalogAction => ({ type: "run", command });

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
  const ORG_EXCERPT = ["catalogs:", '  - name: "contoso-approved"', ELIDED, "    priority: 1", "    install_allowed: true", ELIDED];
  const COMMUNITY_EXCERPT = ['  - name: "community"', ELIDED, "    priority: 2", "    install_allowed: false", ELIDED];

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

  it("projectYaml.theLongUrlAndDescriptionLines.areLeftOutAndEachMarkedWhereItStood", () => {
    const shown = texts("redeclared");

    expect(shown.filter((text) => /\b(url|description):/.test(text))).toEqual([]);
    expect(shown.filter((text) => text === ELIDED)).toHaveLength(4);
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

  it("searchStack.anIdTwoCatalogsShare.belongsToTheLowerPriorityNumber", () => {
    const winner = catalog({ name: "first", priority: 1, installAllowed: true, sampleIds: ["shared"] });
    const loser = catalog({ name: "second", priority: 2, installAllowed: false, sampleIds: ["shared"] });

    expect(searchStack([loser, winner], "shared")).toEqual([{ id: "shared", catalog: "first", installAllowed: true }]);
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

  it("runCommand.searchUnderTheOrgOnlyFile.saysWhyTheOrgCatalogAddsNothing", () => {
    expect(runCommand("org", "search").note).toBe("contoso-approved's URL is illustrative and unreachable, so it lists nothing here.");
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

describe("the scene a learner moves through", () => {
  it("initialCatalog.theFirstView.isTheBuiltInsWithNoCommandRunAndContosoSddInstalled", () => {
    expect(initialCatalog).toEqual({ config: "builtin", ran: null, installed: ["contoso-sdd v1.0.0"] });
  });

  it("outputOf.beforeAnyCommand.isNull", () => {
    expect(outputOf(initialCatalog)).toBeNull();
  });

  it("reduceCatalog.choosingAConfig.changesItAndKeepsTheLastCommand", () => {
    const scene = play(run("search"), config("org"));

    expect([scene.config, scene.ran]).toEqual(["org", "search"]);
  });

  it("reduceCatalog.choosingTheConfigAlreadyInForce.returnsTheSameScene", () => {
    expect(reduceCatalog(initialCatalog, config("builtin"))).toBe(initialCatalog);
  });

  it("reduceCatalog.runningACommand.recordsItAndKeepsTheConfig", () => {
    const scene = play(config("redeclared"), run("install"));

    expect([scene.config, scene.ran]).toEqual(["redeclared", "install"]);
  });

  it("reduceCatalog.theSearchIsFoundThenLostThenBack.followsTheConfig", () => {
    const outcomes = [
      play(run("search")),
      play(run("search"), config("org")),
      play(run("search"), config("org"), config("redeclared")),
    ].map((scene) => outputOf(scene)?.outcome);

    expect(outcomes).toEqual(["found", "none", "found"]);
  });

  it("reduceCatalog.theWholeStory.endsRefusedWithTheInstalledPresetsUnchanged", () => {
    const scene = play(run("search"), config("org"), config("redeclared"), run("install"));

    expect([outputOf(scene)?.outcome, scene.installed]).toEqual(["refused", initialCatalog.installed]);
  });

  it.each(CONFIG_NAMES.flatMap((name) => (["search", "install"] as const).map((command) => [name, command] as const)))(
    "reduceCatalog.%s.%s.neverChangesWhatIsInstalled",
    (name, command) => {
      expect(play(config(name), run(command)).installed).toBe(initialCatalog.installed);
    },
  );

  it("reduceCatalog.anyMove.neverMutatesTheSceneItWasGiven", () => {
    const before = JSON.stringify(initialCatalog);

    play(config("org"), run("search"), config("redeclared"), run("install"));

    expect(JSON.stringify(initialCatalog)).toBe(before);
  });
});

describe("what a screen reader is told", () => {
  const said = (prev: CatalogScene, action: CatalogAction): string => catalogAnnouncement(prev, reduceCatalog(prev, action), action);

  it("announcement.applyingTheOrgOnlyFileWithNoCommandRun.saysCommunityIsNoLongerActive", () => {
    expect(said(initialCatalog, config("org"))).toBe(
      "Org-only project config applied. The file replaces the built-ins, so community is no longer active.",
    );
  });

  it("announcement.applyingTheOrgOnlyFileAfterASearch.saysWhatTheSearchPrintsNow", () => {
    const searched = play(run("search"));

    expect(said(searched, config("org"))).toContain("Run again: specify preset search governance found no presets. Exit 0.");
  });

  it("announcement.redeclaringCommunityAfterASearch.saysTheSampleIsBack", () => {
    const lost = play(run("search"), config("org"));

    expect(said(lost, config("redeclared"))).toContain("found the illustrative sample community-governance, from the community catalog");
  });

  it("announcement.aSearch.saysWhatItFound", () => {
    expect(said(initialCatalog, run("search"))).toBe(
      "specify preset search governance found the illustrative sample community-governance, from the community catalog. Exit 0.",
    );
  });

  it("announcement.aRefusedInstall.saysNothingWasInstalled", () => {
    const sentence = said(play(config("redeclared")), run("install"));

    expect(sentence).toContain("was refused: the community catalog is discovery-only. Exit 1. Installed presets are unchanged.");
  });

  it("announcement.anInstallOfAnIdNoCatalogLists.saysItIsNotFound", () => {
    expect(said(play(config("org")), run("install"))).toContain("failed: not found in catalog");
  });

  it("announcement.choosingTheConfigAlreadyInForce.saysNothing", () => {
    expect(said(initialCatalog, config("builtin"))).toBe("");
  });

  it.each(CONFIG_NAMES.flatMap((name) => (["search", "install"] as const).map((command) => [name, command] as const)))(
    "outcomeSentence.%s.%s.nameTheCommandAndItsExitCode",
    (name, command) => {
      const output = runCommand(name, command);

      expect(outcomeSentence(output)).toContain(`${output.command} `);
      expect(outcomeSentence(output)).toContain(`Exit ${output.exit}.`);
    },
  );
});
