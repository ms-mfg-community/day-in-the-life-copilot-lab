import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Lab 21's managed-settings console (client/src/labs/sims/lab21). Every decision it makes lives in policy.ts as a pure
 * function, tested here directly: what Publish applies, what Try install judges against, and what removing an entry or
 * choosing `[]` changes. The console component only renders this state; its keyboard and pixels are driven in a real
 * browser by tests/labs/studio-sim-lab21.mjs.
 */

const here = dirname(fileURLToPath(import.meta.url));
const client = resolve(here, "../../client/src");

const INTERNAL = "contoso-internal/enterprise-copilot-harness";
const PLUGINS = "github/copilot-plugins";
const AWESOME = "github/awesome-copilot";
const BLOCKED = "random-org/unreviewed-plugins";

interface Source {
  source: string;
  repo: string;
}

interface Settings {
  extraKnownMarketplaces: Record<string, unknown>;
  enabledPlugins: Record<string, boolean>;
  strictKnownMarketplaces: Source[];
  telemetry: Record<string, unknown>;
}

interface Decision {
  source: string;
  verdict: "allowed" | "refused";
  reason: "no-policy" | "listed" | "not-listed" | "empty-array";
  registeredAs: string | null;
  enabled: string[];
  detail: string;
  explanation: string;
}

interface State {
  org: string;
  draftAllow: string[];
  published: { org: string; path: string; settings: Settings } | null;
  trySource: string;
  attempt: Decision | null;
  installs: string[];
}

interface PolicyModule {
  initialConsole: () => State;
  publishPath: (org: string) => string;
  draftSettings: (state: State) => Settings;
  previewJson: (state: State) => string;
  selectOrg: (state: State, org: string) => State;
  removeAllowed: (state: State, repo: string) => State;
  restoreAllowed: (state: State, repo: string) => State;
  totalLockdown: (state: State) => State;
  pickSource: (state: State, repo: string) => State;
  publish: (state: State) => State;
  tryInstall: (state: State) => State;
  decideInstall: (published: State["published"], repo: string) => Decision;
  publishState: (state: State) => "none" | "current" | "stale";
  allowlistText: (settings: Settings) => string;
  appliedSummary: (state: State) => string;
}

interface FixtureModule {
  EXAMPLE_MANAGED_SETTINGS: Settings;
  SOURCE_ORGS: readonly string[];
  INSTALL_SOURCES: readonly { repo: string }[];
}

let logic: PolicyModule;
let fixture: FixtureModule;

beforeAll(async () => {
  logic = await vi.importActual<PolicyModule>(resolve(client, "labs/sims/lab21/policy.ts"));
  fixture = await vi.importActual<FixtureModule>(resolve(client, "labs/sims/lab21/fixture-policy.ts"));
});

/** A console with the example already published, the way the learner gets there in the first criterion. */
const published = (): State => logic.publish(logic.initialConsole());
const tried = (state: State, repo: string): State => logic.tryInstall(logic.pickSource(state, repo));

describe("the console starts on the example, unpublished", () => {
  it("initialConsole.draft.isTheExampleAllowlistInItsOwnOrder", () => {
    const state = logic.initialConsole();

    expect(state.draftAllow).toEqual([INTERNAL, PLUGINS, AWESOME]);
    expect(logic.draftSettings(state)).toEqual(fixture.EXAMPLE_MANAGED_SETTINGS);
  });

  it("initialConsole.nothingIsPublishedAndNothingHasBeenTried", () => {
    const state = logic.initialConsole();

    expect(state.published).toBeNull();
    expect(state.attempt).toBeNull();
    expect(state.installs).toEqual([]);
    expect(logic.publishState(state)).toBe("none");
  });

  it("initialConsole.opensOnTheFirstExampleOrgAndTheInternalSource", () => {
    const state = logic.initialConsole();

    expect(state.org).toBe(fixture.SOURCE_ORGS[0]);
    expect(state.trySource).toBe(INTERNAL);
  });

  it("initialConsole.offersTheFourSourcesTheSpecNames", () => {
    expect(fixture.INSTALL_SOURCES.map((s) => s.repo)).toEqual([INTERNAL, PLUGINS, AWESOME, BLOCKED]);
  });
});

describe("Publish applies the draft to the selected source org", () => {
  it("publish.recordsTheDraftAndWhereItWasPublished", () => {
    const state = logic.publish(logic.selectOrg(logic.initialConsole(), fixture.SOURCE_ORGS[1] as string));

    expect(state.published?.org).toBe(fixture.SOURCE_ORGS[1]);
    expect(state.published?.path).toBe(`${fixture.SOURCE_ORGS[1]}/.github-private/copilot/managed-settings.json`);
    expect(state.published?.settings).toEqual(fixture.EXAMPLE_MANAGED_SETTINGS);
    expect(logic.publishState(state)).toBe("current");
  });

  it("publishPath.isTheFileInTheSourceOrgsGithubPrivateRepo", () => {
    expect(logic.publishPath("contoso-internal")).toBe("contoso-internal/.github-private/copilot/managed-settings.json");
  });

  it("selectOrg.afterPublishing.doesNotMoveTheFileUntilPublishedAgain", () => {
    const first = published();
    const moved = logic.selectOrg(first, fixture.SOURCE_ORGS[1] as string);

    expect(moved.org).toBe(fixture.SOURCE_ORGS[1]);
    expect(moved.published?.org).toBe(fixture.SOURCE_ORGS[0]);
    expect(logic.publish(moved).published?.org).toBe(fixture.SOURCE_ORGS[1]);
  });

  it("selectOrg.anOrgThatIsNotAnExample.isIgnored", () => {
    const state = logic.initialConsole();

    expect(logic.selectOrg(state, "someone-else")).toEqual(state);
  });

  it("publish.clearsTheLastAttemptSoTheLearnerTriesAgainAgainstTheNewPolicy", () => {
    const afterTry = tried(logic.initialConsole(), BLOCKED);
    expect(afterTry.attempt?.verdict).toBe("allowed");

    expect(logic.publish(afterTry).attempt).toBeNull();
  });

  it("publish.startsTheInstallLogOverSoARefusalUnderTheNewPolicyVisiblyAddsNothing", () => {
    const afterInstall = tried(logic.initialConsole(), BLOCKED);
    expect(afterInstall.installs, "allowed before any policy, and recorded").toEqual([BLOCKED]);

    const applied = logic.publish(afterInstall);
    expect(applied.installs).toEqual([]);
    expect(tried(applied, BLOCKED).installs, "refused now, and nothing is recorded").toEqual([]);
  });
});

describe("the draft is never what an install is judged by", () => {
  it("decideInstall.withNothingPublished.allowsEverySourceBecauseNothingRestrictsThem", () => {
    for (const repo of [INTERNAL, PLUGINS, AWESOME, BLOCKED]) {
      const decision = logic.decideInstall(null, repo);

      expect(decision.verdict, repo).toBe("allowed");
      expect(decision.reason, repo).toBe("no-policy");
      expect(decision.registeredAs, repo).toBeNull();
    }
  });

  it("criterionOne.exampleApplied.internalIsAllowedAndTheUnreviewedSourceIsRefusedWithNoInstall", () => {
    const afterInternal = tried(published(), INTERNAL);
    expect(afterInternal.attempt).toMatchObject({ source: INTERNAL, verdict: "allowed", reason: "listed" });
    expect(afterInternal.installs).toEqual([INTERNAL]);

    const afterBlocked = tried(afterInternal, BLOCKED);
    expect(afterBlocked.attempt).toMatchObject({ source: BLOCKED, verdict: "refused", reason: "not-listed" });
    expect(afterBlocked.installs, "a refused install is not recorded").toEqual([INTERNAL]);
  });

  it("criterionOne.exampleApplied.bothFirstPartyMarketplacesAreAllowedBecauseTheExampleListsThem", () => {
    for (const repo of [PLUGINS, AWESOME]) {
      expect(tried(published(), repo).attempt, repo).toMatchObject({ verdict: "allowed", reason: "listed" });
    }
  });

  it("criterionTwo.removingAnEntryFromTheDraft.leavesTheAppliedPolicyAllowingIt", () => {
    const drafted = logic.removeAllowed(published(), PLUGINS);

    expect(drafted.draftAllow).toEqual([INTERNAL, AWESOME]);
    expect(logic.publishState(drafted)).toBe("stale");
    expect(tried(drafted, PLUGINS).attempt).toMatchObject({ verdict: "allowed", reason: "listed" });
  });

  it("criterionTwo.afterApplying.theRemovedSourceIsRefused", () => {
    const applied = logic.publish(logic.removeAllowed(published(), PLUGINS));

    expect(logic.publishState(applied)).toBe("current");
    expect(tried(applied, PLUGINS).attempt).toMatchObject({ verdict: "refused", reason: "not-listed" });
    expect(tried(applied, INTERNAL).attempt, "the entries that stayed are still allowed").toMatchObject({ verdict: "allowed" });
  });

  it("criterionTwo.removingBeforeAnythingIsPublished.stillAllowsBecauseNoPolicyIsApplied", () => {
    const drafted = logic.removeAllowed(logic.initialConsole(), PLUGINS);

    expect(tried(drafted, PLUGINS).attempt).toMatchObject({ verdict: "allowed", reason: "no-policy" });
  });

  it("criterionThree.totalLockdown.refusesEvenTheInternalMarketplaceOnceApplied", () => {
    const drafted = logic.totalLockdown(published());
    expect(drafted.draftAllow).toEqual([]);
    expect(tried(drafted, INTERNAL).attempt, "the unapplied [] changes nothing").toMatchObject({ verdict: "allowed" });

    const applied = logic.publish(drafted);
    const decision = tried(applied, INTERNAL).attempt;
    expect(decision).toMatchObject({ source: INTERNAL, verdict: "refused", reason: "empty-array" });
    expect(applied.installs, "nothing new is recorded").toEqual([]);
    for (const repo of [PLUGINS, AWESOME, BLOCKED]) {
      expect(tried(applied, repo).attempt, repo).toMatchObject({ verdict: "refused", reason: "empty-array" });
    }
  });

  it("criterionThree.totalLockdown.leavesTheRegistrationAndEnablementMapsByteForByte", () => {
    const before = published().published?.settings as Settings;
    const after = logic.publish(logic.totalLockdown(published())).published?.settings as Settings;

    expect(after.strictKnownMarketplaces).toEqual([]);
    expect(JSON.stringify(after.extraKnownMarketplaces)).toBe(JSON.stringify(before.extraKnownMarketplaces));
    expect(JSON.stringify(after.enabledPlugins)).toBe(JSON.stringify(before.enabledPlugins));
  });

  it("criterionThree.theRefusedInternalSourceStillShowsItsRegistrationAndEnablement", () => {
    const decision = tried(logic.publish(logic.totalLockdown(published())), INTERNAL).attempt as Decision;

    expect(decision.registeredAs).toBe("contoso-plugins");
    expect(decision.enabled).toEqual(["enterprise-harness@contoso-plugins"]);
    expect(decision.explanation).toContain("registration and enablement are not permission");
  });

  it("decideInstall.aSourceThatWasNeverRegistered.carriesNoRegistration", () => {
    const decision = logic.decideInstall(published().published, BLOCKED);

    expect(decision.registeredAs).toBeNull();
    expect(decision.enabled).toEqual([]);
    expect(decision.explanation).not.toContain("registration");
  });

  it("decideInstall.explanations.nameTheKeyThatDecidedAndSayWhetherAnInstallWasRecorded", () => {
    const applied = published().published;

    expect(logic.decideInstall(applied, INTERNAL).explanation).toMatch(/^Allowed\..*strictKnownMarketplaces/);
    expect(logic.decideInstall(applied, BLOCKED).explanation).toMatch(/^Refused\..*not in strictKnownMarketplaces/);
    expect(logic.decideInstall(null, BLOCKED).explanation).toMatch(/^Allowed\..*nothing is published/i);
    const lockdown = logic.publish(logic.totalLockdown(published())).published;
    expect(logic.decideInstall(lockdown, PLUGINS).explanation).toMatch(/^Refused\..*\[\].*lockdown/);
  });

  it("decideInstall.detail.isTheExplanationWithoutItsVerdictWord", () => {
    const lockdown = logic.publish(logic.totalLockdown(published())).published;
    const decisions = [
      logic.decideInstall(null, BLOCKED),
      logic.decideInstall(published().published, INTERNAL),
      logic.decideInstall(published().published, BLOCKED),
      logic.decideInstall(lockdown, INTERNAL),
    ];

    for (const decision of decisions) {
      const word = decision.verdict === "allowed" ? "Allowed" : "Refused";

      expect(decision.explanation, decision.reason).toBe(`${word}. ${decision.detail}`);
      expect(decision.detail, decision.reason).not.toMatch(/^(Allowed|Refused)/);
    }
  });
});

describe("the allowlist rows the learner edits", () => {
  it("removeAllowed.takesOneEntryOutAndKeepsTheOthersInOrder", () => {
    const state = logic.removeAllowed(logic.initialConsole(), PLUGINS);

    expect(state.draftAllow).toEqual([INTERNAL, AWESOME]);
    expect(logic.draftSettings(state).strictKnownMarketplaces.map((s) => s.repo)).toEqual([INTERNAL, AWESOME]);
  });

  it("restoreAllowed.putsAnEntryBackWhereTheExampleHadIt", () => {
    const removed = logic.removeAllowed(logic.removeAllowed(logic.initialConsole(), INTERNAL), AWESOME);
    expect(removed.draftAllow).toEqual([PLUGINS]);

    expect(logic.restoreAllowed(removed, AWESOME).draftAllow).toEqual([PLUGINS, AWESOME]);
    expect(logic.restoreAllowed(removed, INTERNAL).draftAllow).toEqual([INTERNAL, PLUGINS]);
  });

  it("restoreAllowed.everyEntry.returnsTheExampleExactly", () => {
    let state = logic.totalLockdown(logic.initialConsole());
    for (const repo of [AWESOME, INTERNAL, PLUGINS]) state = logic.restoreAllowed(state, repo);

    expect(logic.draftSettings(state)).toEqual(fixture.EXAMPLE_MANAGED_SETTINGS);
  });

  it("removeAndRestore.areIdempotent", () => {
    const state = logic.initialConsole();

    expect(logic.restoreAllowed(state, PLUGINS)).toEqual(state);
    expect(logic.removeAllowed(logic.removeAllowed(state, PLUGINS), PLUGINS)).toEqual(logic.removeAllowed(state, PLUGINS));
  });

  it("restoreAllowed.aSourceTheExampleNeverListed.cannotBeAdded", () => {
    const state = logic.restoreAllowed(logic.initialConsole(), BLOCKED);

    expect(state.draftAllow).toEqual([INTERNAL, PLUGINS, AWESOME]);
  });

  it("totalLockdown.setsTheDraftToAnEmptyArray", () => {
    const settings = logic.draftSettings(logic.totalLockdown(logic.initialConsole()));

    expect(settings.strictKnownMarketplaces).toEqual([]);
    expect(JSON.stringify(settings.strictKnownMarketplaces)).toBe("[]");
  });

  it("publishState.tracksWhetherTheDraftIsWhatIsApplied", () => {
    const applied = published();
    expect(logic.publishState(applied)).toBe("current");

    const edited = logic.removeAllowed(applied, AWESOME);
    expect(logic.publishState(edited)).toBe("stale");
    expect(logic.publishState(logic.restoreAllowed(edited, AWESOME)), "putting it back makes the draft current again").toBe("current");
  });
});

describe("Try install", () => {
  it("pickSource.choosesTheSourceTheNextTryJudges", () => {
    const state = logic.pickSource(published(), BLOCKED);

    expect(state.trySource).toBe(BLOCKED);
    expect(logic.tryInstall(state).attempt?.source).toBe(BLOCKED);
  });

  it("pickSource.aSourceNotInThePicker.isIgnored", () => {
    const state = published();

    expect(logic.pickSource(state, "made-up/repo")).toEqual(state);
  });

  it("tryInstall.recordsEachAllowedInstallInOrder", () => {
    let state = published();
    for (const repo of [PLUGINS, INTERNAL, BLOCKED, AWESOME]) state = tried(state, repo);

    expect(state.installs).toEqual([PLUGINS, INTERNAL, AWESOME]);
  });
});

describe("the console never mutates the state it is given", () => {
  it("everyTransition.returnsANewStateAndLeavesTheOldOneAlone", () => {
    const drafted = logic.removeAllowed(published(), PLUGINS);
    const cases: ReadonlyArray<readonly [string, State, (state: State) => State]> = [
      ["selectOrg", published(), (s) => logic.selectOrg(s, fixture.SOURCE_ORGS[1] as string)],
      ["removeAllowed", published(), (s) => logic.removeAllowed(s, PLUGINS)],
      ["restoreAllowed", drafted, (s) => logic.restoreAllowed(s, PLUGINS)],
      ["totalLockdown", published(), (s) => logic.totalLockdown(s)],
      ["pickSource", published(), (s) => logic.pickSource(s, BLOCKED)],
      ["publish", drafted, (s) => logic.publish(s)],
      ["tryInstall", published(), (s) => logic.tryInstall(s)],
    ];

    for (const [name, start, transition] of cases) {
      const snapshot = JSON.stringify(start);
      const next = transition(start);

      expect(JSON.stringify(start), `${name} left its input alone`).toBe(snapshot);
      expect(next, `${name} returned a new state`).not.toBe(start);
    }
  });

  it("aTransitionThatChangesNothing.handsBackTheSameStateSoTheViewDoesNotRerender", () => {
    const state = logic.initialConsole();

    expect(logic.restoreAllowed(state, PLUGINS)).toBe(state);
    expect(logic.removeAllowed(state, BLOCKED)).toBe(state);
    expect(logic.selectOrg(state, state.org)).toBe(state);
    expect(logic.pickSource(state, state.trySource)).toBe(state);
    expect(logic.totalLockdown(logic.totalLockdown(state))).toEqual(logic.totalLockdown(state));
  });

  it("draftSettings.neverSharesTheExamplesArrayWithTheState", () => {
    const settings = logic.draftSettings(logic.initialConsole());

    expect(settings.strictKnownMarketplaces).not.toBe(fixture.EXAMPLE_MANAGED_SETTINGS.strictKnownMarketplaces);
  });
});

describe("the preview is the file Publish writes", () => {
  it("previewJson.isTheDraftAsTwoSpaceIndentedJson", () => {
    const state = logic.removeAllowed(logic.initialConsole(), AWESOME);

    expect(logic.previewJson(state)).toBe(JSON.stringify(logic.draftSettings(state), null, 2));
    expect(JSON.parse(logic.previewJson(state)).strictKnownMarketplaces).toHaveLength(2);
  });
});

describe("what the console says about the allowlist", () => {
  it("allowlistText.putsEachEntryOnItsOwnLineAndParsesBackToTheDraftArray", () => {
    const settings = logic.draftSettings(logic.removeAllowed(logic.initialConsole(), PLUGINS));
    const shown = logic.allowlistText(settings);

    expect(shown.split("\n")).toEqual([
      "[",
      `  { "source": "github", "repo": "${INTERNAL}" },`,
      `  { "source": "github", "repo": "${AWESOME}" }`,
      "]",
    ]);
    expect(JSON.parse(shown)).toEqual(settings.strictKnownMarketplaces);
  });

  it("allowlistText.anEmptyDraft.isTheEmptyArrayOnOneLine", () => {
    expect(logic.allowlistText(logic.draftSettings(logic.totalLockdown(logic.initialConsole())))).toBe("[]");
  });

  it("appliedSummary.sayWhatTryInstallIsJudgedBy", () => {
    const applied = published();

    expect(logic.appliedSummary(logic.initialConsole())).toBe("nothing is published yet");
    expect(logic.appliedSummary(applied)).toBe("an allowlist of 3 sources");
    expect(logic.appliedSummary(logic.publish(logic.removeAllowed(applied, AWESOME)))).toBe("an allowlist of 2 sources");
    expect(logic.appliedSummary(logic.publish(logic.removeAllowed(logic.totalLockdown(applied), INTERNAL)))).toBe("[] (complete lockdown)");
  });

  it("appliedSummary.followsThePublishedPolicyNotTheDraft", () => {
    const edited = logic.totalLockdown(published());

    expect(logic.appliedSummary(edited)).toBe("an allowlist of 3 sources");
  });

  it("appliedSummary.oneSourceIsSingular", () => {
    const one = logic.publish(logic.removeAllowed(logic.removeAllowed(logic.initialConsole(), PLUGINS), AWESOME));

    expect(logic.appliedSummary(one)).toBe("an allowlist of 1 source");
  });
});
