import {
  EXAMPLE_MANAGED_SETTINGS,
  INSTALL_SOURCES,
  POLICY_FILE,
  POLICY_REPO,
  SOURCE_ORGS,
  type ManagedSettings,
} from "./fixture-policy";

/**
 * The managed-settings console's decisions, as pure functions over an immutable state. The component only renders what these
 * return. The rule the whole console teaches is in `tryInstall`: an install is judged by the policy that was PUBLISHED, never by
 * the draft the learner is still editing.
 */

export type Verdict = "allowed" | "refused";

/**
 * Why an install was decided the way it was: nothing is published (so nothing restricts a source), the source is in
 * `strictKnownMarketplaces`, it is not in a non-empty array, or the array is `[]` (complete lockdown).
 */
export type DecisionReason = "no-policy" | "listed" | "not-listed" | "empty-array";

/** What Publish applied: the draft as it was, and where it was committed. */
export interface PublishedPolicy {
  readonly org: string;
  readonly path: string;
  readonly settings: ManagedSettings;
}

/** One Try install, judged. `registeredAs` and `enabled` say what the applied policy registers and enables for that source. */
export interface Decision {
  readonly source: string;
  readonly verdict: Verdict;
  readonly reason: DecisionReason;
  readonly registeredAs: string | null;
  readonly enabled: readonly string[];
  /** Why, in a sentence or two, without the verdict word: the console shows the verdict as its own tag. */
  readonly detail: string;
  /** The verdict word, then the detail: what the live region says. */
  readonly explanation: string;
}

export interface ConsoleState {
  /** The source org selected in AI Controls: where Publish writes. */
  readonly org: string;
  /** The repos in the draft `strictKnownMarketplaces`, in the example's order. Only entries of the example can ever be in it. */
  readonly draftAllow: readonly string[];
  /** The applied policy, or null until the first Publish. */
  readonly published: PublishedPolicy | null;
  /** The source the next Try install judges. */
  readonly trySource: string;
  /** The last Try install, cleared whenever the policy changes under it. */
  readonly attempt: Decision | null;
  /** Every allowed Try install since the last Publish, in order. A refused one is never here. */
  readonly installs: readonly string[];
}

const EXAMPLE_ALLOW: readonly string[] = EXAMPLE_MANAGED_SETTINGS.strictKnownMarketplaces.map((entry) => entry.repo);

export function initialConsole(): ConsoleState {
  return {
    org: SOURCE_ORGS[0] ?? "",
    draftAllow: EXAMPLE_ALLOW,
    published: null,
    trySource: INSTALL_SOURCES[0]?.repo ?? "",
    attempt: null,
    installs: [],
  };
}

/** `<source-org>/.github-private/copilot/managed-settings.json`: where Publish writes the file. */
export function publishPath(org: string): string {
  return `${org}/${POLICY_REPO}/${POLICY_FILE}`;
}

/** The example with the draft allowlist: the file as it would be published right now. */
export function draftSettings(state: ConsoleState): ManagedSettings {
  return {
    ...EXAMPLE_MANAGED_SETTINGS,
    strictKnownMarketplaces: EXAMPLE_MANAGED_SETTINGS.strictKnownMarketplaces.filter((entry) =>
      state.draftAllow.includes(entry.repo),
    ),
  };
}

/** The draft as the file's own text, two-space indented like the lab's block. */
export function previewJson(state: ConsoleState): string {
  return JSON.stringify(draftSettings(state), null, 2);
}

/** The `strictKnownMarketplaces` array one entry per line, in its real shape, for the console's pane: `[]` when it is empty. */
export function allowlistText(settings: ManagedSettings): string {
  const entries = settings.strictKnownMarketplaces;
  if (entries.length === 0) return "[]";
  const lines = entries.map(
    (entry, index) => `  { "source": "${entry.source}", "repo": "${entry.repo}" }${index < entries.length - 1 ? "," : ""}`,
  );
  return ["[", ...lines, "]"].join("\n");
}

/** What Try install is judged by right now, in a few words: the published array, never the draft. */
export function appliedSummary(state: ConsoleState): string {
  if (!state.published) return "nothing is published yet";
  const count = state.published.settings.strictKnownMarketplaces.length;
  if (count === 0) return "[] (complete lockdown)";
  return `an allowlist of ${count} ${count === 1 ? "source" : "sources"}`;
}

export function selectOrg(state: ConsoleState, org: string): ConsoleState {
  if (!SOURCE_ORGS.includes(org) || org === state.org) return state;
  return { ...state, org };
}

export function removeAllowed(state: ConsoleState, repo: string): ConsoleState {
  if (!state.draftAllow.includes(repo)) return state;
  return { ...state, draftAllow: state.draftAllow.filter((entry) => entry !== repo) };
}

/** Put an example entry back where the example had it. A source the example never listed cannot be added. */
export function restoreAllowed(state: ConsoleState, repo: string): ConsoleState {
  if (!EXAMPLE_ALLOW.includes(repo) || state.draftAllow.includes(repo)) return state;
  return {
    ...state,
    draftAllow: EXAMPLE_ALLOW.filter((entry) => entry === repo || state.draftAllow.includes(entry)),
  };
}

/** One click: the draft `strictKnownMarketplaces` becomes `[]`. Nothing else in the draft moves. */
export function totalLockdown(state: ConsoleState): ConsoleState {
  if (state.draftAllow.length === 0) return state;
  return { ...state, draftAllow: [] };
}

export function pickSource(state: ConsoleState, repo: string): ConsoleState {
  if (!INSTALL_SOURCES.some((source) => source.repo === repo) || repo === state.trySource) return state;
  return { ...state, trySource: repo };
}

/**
 * Publish and apply: the draft becomes the applied policy, in the selected org. It is a new policy, so the last attempt and the
 * install log start over: a refusal under it then visibly adds nothing, instead of sitting beside an install made before it existed.
 */
export function publish(state: ConsoleState): ConsoleState {
  return {
    ...state,
    published: { org: state.org, path: publishPath(state.org), settings: draftSettings(state) },
    attempt: null,
    installs: [],
  };
}

const sameList = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((entry, index) => entry === b[index]);

/** Nothing published yet, what is published is the draft, or the draft has moved on since (a different allowlist or org). */
export function publishState(state: ConsoleState): "none" | "current" | "stale" {
  const applied = state.published;
  if (!applied) return "none";
  const appliedRepos = applied.settings.strictKnownMarketplaces.map((entry) => entry.repo);
  return applied.org === state.org && sameList(appliedRepos, state.draftAllow) ? "current" : "stale";
}

function registrationOf(settings: ManagedSettings, repo: string): string | null {
  const found = Object.entries(settings.extraKnownMarketplaces).find(([, entry]) => entry.source.repo === repo);
  return found ? found[0] : null;
}

function enabledFrom(settings: ManagedSettings, marketplace: string): readonly string[] {
  return Object.entries(settings.enabledPlugins)
    .filter(([key, on]) => on && key.endsWith(`@${marketplace}`))
    .map(([key]) => key);
}

/** The sentence under a refusal for a source that is still registered and enabled: the point of `[]`. */
function registeredNote(registeredAs: string | null, enabled: readonly string[]): string {
  if (!registeredAs) return "";
  const plugins = enabled.length > 0 ? ` and ${enabled.join(", ")} is enabled` : "";
  return ` It is still registered as ${registeredAs}${plugins}: registration and enablement are not permission.`;
}

function detailOf(reason: DecisionReason, repo: string): string {
  switch (reason) {
    case "no-policy":
      return "Nothing is published yet, so no policy restricts marketplace sources.";
    case "listed":
      return `${repo} is in strictKnownMarketplaces.`;
    case "not-listed":
      return `${repo} is not in strictKnownMarketplaces.`;
    case "empty-array":
      return "strictKnownMarketplaces is [], which is complete marketplace lockdown. Neither first-party repo is exempt.";
  }
}

const VERDICT_WORD: Readonly<Record<Verdict, string>> = { allowed: "Allowed", refused: "Refused" };

function decision(
  repo: string,
  reason: DecisionReason,
  registeredAs: string | null,
  enabled: readonly string[],
): Decision {
  const verdict: Verdict = reason === "no-policy" || reason === "listed" ? "allowed" : "refused";
  const note = verdict === "refused" ? registeredNote(registeredAs, enabled) : "";
  const detail = detailOf(reason, repo) + note;
  return { source: repo, verdict, reason, registeredAs, enabled, detail, explanation: `${VERDICT_WORD[verdict]}. ${detail}` };
}

/** Judge one source against a policy: `null` is "nothing published". The draft is not a parameter, so it cannot be consulted. */
export function decideInstall(published: PublishedPolicy | null, repo: string): Decision {
  if (!published) return decision(repo, "no-policy", null, []);
  const { settings } = published;
  const listed = settings.strictKnownMarketplaces.some((entry) => entry.repo === repo);
  const reason: DecisionReason = listed
    ? "listed"
    : settings.strictKnownMarketplaces.length === 0
      ? "empty-array"
      : "not-listed";
  const registeredAs = registrationOf(settings, repo);
  return decision(repo, reason, registeredAs, registeredAs ? enabledFrom(settings, registeredAs) : []);
}

/** Try install: judge the picked source against the applied policy, and record the install only when it is allowed. */
export function tryInstall(state: ConsoleState): ConsoleState {
  const attempt = decideInstall(state.published, state.trySource);
  return {
    ...state,
    attempt,
    installs: attempt.verdict === "allowed" ? [...state.installs, attempt.source] : state.installs,
  };
}
