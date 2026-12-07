import { describe, expect, it } from "vitest";
import { CONFIG_NAMES, runCommand, type CommandName, type ConfigName } from "../../client/src/labs/sims/lab22/catalog-stack.js";
import {
  catalogAnnouncement,
  idleCue,
  initialCatalog,
  outcomeSentence,
  outputOf,
  reduceCatalog,
  rerunLabel,
  type CatalogAction,
  type CatalogScene,
} from "../../client/src/labs/sims/lab22/catalog-scene.js";

/**
 * The catalog simulation's scene, apart from the component that renders it: what each move leaves, how a search is seen to be
 * lost and to come back as the config changes, that nothing a learner does ever changes what is installed, and the sentence a
 * screen reader hears after each move. lab22-catalog.test.ts holds the logic underneath: the stacks, the search and the install.
 */

const play = (...actions: readonly CatalogAction[]): CatalogScene => actions.reduce(reduceCatalog, initialCatalog);
const config = (name: ConfigName): CatalogAction => ({ type: "config", config: name });
const run = (command: CommandName): CatalogAction => ({ type: "run", command });
const EVERY_MOVE = CONFIG_NAMES.flatMap((name) => (["search", "install"] as const).map((command) => [name, command] as const));

describe("the scene a learner moves through", () => {
  it("initialCatalog.theFirstView.isTheBuiltInsWithNoCommandRunAndContosoSddInstalled", () => {
    expect(initialCatalog).toEqual({ config: "builtin", ran: null, rerun: false, installed: ["contoso-sdd v1.0.0"] });
  });

  it("idleCue.promptsSearchingOnBuiltInsFirst", () => {
    expect(idleCue("builtin")).toBe("Search governance on built-ins first.");
    expect(idleCue("org")).toBe("Use built-ins and search governance first.");
  });

  it("rerunLabel.isSetWhenAConfigChangeRerunsACommandAndClearedOnDirectRun", () => {
    expect(rerunLabel(initialCatalog)).toBeNull();
    expect(rerunLabel(play(run("search")))).toBeNull();
    expect(rerunLabel(play(run("search"), config("org")))).toBe("Search rerun: the project file replaces the built-ins.");
    expect(rerunLabel(play(run("search"), config("org"), config("redeclared")))).toBe("Rerun: community is back.");
    expect(rerunLabel(play(run("search"), config("org"), run("search")))).toBeNull();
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

  it.each(EVERY_MOVE)("reduceCatalog.%s.%s.neverChangesWhatIsInstalled", (name, command) => {
    expect(play(config(name), run(command)).installed).toBe(initialCatalog.installed);
  });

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

  it("announcement.aRefusedInstall.sendsTheArchiveThroughReviewBeforeTheFromForm", () => {
    const sentence = said(play(config("redeclared")), run("install"));

    expect(sentence).toContain("Installed presets are unchanged. Review the archive first, then use --from with its URL.");
  });

  it("announcement.redeclaringCommunityAfterAnInstall.saysTheRefusalAndWhereItSendsTheArchive", () => {
    const asked = play(config("org"), run("install"));

    expect(said(asked, config("redeclared"))).toContain("Exit 1. Installed presets are unchanged. Review the archive first");
  });

  it("announcement.anInstallOfAnIdNoCatalogLists.saysItIsNotFound", () => {
    expect(said(play(config("org")), run("install"))).toContain("failed: not found in catalog");
  });

  it("announcement.choosingTheConfigAlreadyInForce.saysNothing", () => {
    expect(said(initialCatalog, config("builtin"))).toBe("");
  });

  it.each(EVERY_MOVE)("outcomeSentence.%s.%s.nameTheCommandAndItsExitCode", (name, command) => {
    const output = runCommand(name, command);

    expect(outcomeSentence(output)).toContain(`${output.command} `);
    expect(outcomeSentence(output)).toContain(`Exit ${output.exit}.`);
  });

  it.each(EVERY_MOVE)("outcomeSentence.%s.%s.mentionsReviewWhenRefusedAndOnlyThen", (name, command) => {
    const output = runCommand(name, command);

    expect(/review/i.test(outcomeSentence(output))).toBe(output.outcome === "refused");
  });
});
