import {
  BUILT_IN_COMMUNITY,
  BUILT_IN_DEFAULT,
  CONFIG_LINE,
  CONTOSO_APPROVED,
  DECLARED_COMMUNITY,
  NO_RESULTS,
  SAMPLE_ID,
  SAMPLE_QUERY,
  USING_BUILT_INS,
  YAML_COMMUNITY,
  YAML_HEAD,
  YAML_ORG,
  notFoundLine,
  refusalLines,
  type Catalog,
} from "./fixture-catalog.js";
import { line, type ExitCode, type OutLine } from "./out-line.js";

/**
 * How Spec Kit finds its preset catalogs, and what `specify preset search` and `specify preset add <id>` do with them. Pure:
 * a catalog config in, the active catalogs and what a command prints out.
 *
 *  - Spec Kit uses the FIRST source that supplies a valid, nonempty catalog list: the SPECKIT_PRESET_CATALOG_URL variable, then the
 *    project's .specify/preset-catalogs.yml, then the user's, then the built-in stack. They never merge, so a project file that
 *    lists only the org's catalog leaves community out entirely. A file that exists but holds `catalogs: []` supplies nothing and
 *    falls through to the user's file or the built-ins; both project files this simulation shows are valid and nonempty.
 *  - Search and add read every active catalog. A catalog whose URL does not answer is skipped without a word.
 *  - A preset found in a discovery-only catalog (`install_allowed: false`) is refused by ID and pointed at `--from`, and the
 *    simulation adds what the lab says the refusal means: the archive goes through review first. An ID no active catalog lists
 *    is "not found", which is a different failure from a refusal and is not sent to review.
 */

/** Which catalog config the project has: none (the built-ins), the org's catalog alone, or the org's with community re-declared. */
export type ConfigName = "builtin" | "org" | "redeclared";
export const CONFIG_NAMES: readonly ConfigName[] = ["builtin", "org", "redeclared"];
export type CommandName = "search" | "install";
export type Source = "builtin" | "project";

/** The catalogs a config makes active, highest priority (lowest number) first. */
export function activeCatalogs(config: ConfigName): readonly Catalog[] {
  switch (config) {
    case "builtin":
      return [BUILT_IN_DEFAULT, BUILT_IN_COMMUNITY];
    case "org":
      return [CONTOSO_APPROVED];
    case "redeclared":
      return [CONTOSO_APPROVED, DECLARED_COMMUNITY];
  }
}

export const sourceOf = (config: ConfigName): Source => (config === "builtin" ? "builtin" : "project");

/** The line `specify preset catalog list` ends with: which source supplied the catalogs. */
export const sourceLine = (config: ConfigName): string => (config === "builtin" ? USING_BUILT_INS : CONFIG_LINE);

/** One catalog in the form the bench's `specify preset catalog list` prints it. The built-in stack is shown in the same form. */
export const catalogLine = (catalog: Catalog): string =>
  `${catalog.name} (priority ${catalog.priority}) — ${catalog.installAllowed ? "install allowed" : "discovery only"}`;

// ── the precedence strip ───────────────────────────────────────────────────────

export type LayerId = "env" | "project" | "user" | "builtin";
export type LayerState = "active" | "skipped" | "absent";

export interface Layer {
  readonly id: LayerId;
  /** The short name the strip shows. */
  readonly label: string;
  /** What the layer is in full: the variable, the file or the stack. */
  readonly name: string;
  readonly state: LayerState;
  /** The word the strip prints for the state, so the state is a word as well as a style. */
  readonly tag: string;
}

/**
 * The four sources in the order Spec Kit tries them. With no project config the built-in stack is the first with a catalog list.
 * Once the project's file holds one it is, and the user file and the built-ins are never read.
 */
export function precedence(config: ConfigName): readonly Layer[] {
  const project = config !== "builtin";
  return [
    { id: "env", label: "env", name: "SPECKIT_PRESET_CATALOG_URL", state: "absent", tag: "unset" },
    {
      id: "project",
      label: "project",
      name: ".specify/preset-catalogs.yml",
      state: project ? "active" : "absent",
      tag: project ? "active" : "absent",
    },
    {
      id: "user",
      label: "user",
      name: "~/.specify/preset-catalogs.yml",
      state: project ? "skipped" : "absent",
      tag: project ? "skipped" : "absent",
    },
    {
      id: "builtin",
      label: "built-ins",
      name: "default + community",
      state: project ? "skipped" : "active",
      tag: project ? "skipped" : "active",
    },
  ];
}

/**
 * What "existing" means in the strip's rule, set beside the strip once a project file is in force. A file that exists but holds no
 * catalogs (`catalogs: []`) is passed over, so the rule is not "the first file that exists". Both project files the simulation
 * shows are valid and nonempty, so it is said, not demonstrated. With no file there is nothing for it to qualify.
 */
export const STRIP_CONDITION = "Only a valid, nonempty catalogs list counts.";
export const stripCondition = (config: ConfigName): string | null => (config === "builtin" ? null : STRIP_CONDITION);

// ── the project's catalog file ─────────────────────────────────────────────────

export type YamlEntry = "head" | "org" | "community";

export interface YamlLine {
  readonly text: string;
  readonly entry: YamlEntry;
}

/** Stands where a line of the file is left out of what the simulation shows. The whole file is in the step's reference drawer. */
export const ELIDED = "    …";

/** An entry's lines with `description:` left out, marked where it stood. What the lesson turns on stays: the name, the URL, the priority and `install_allowed`. */
const excerpt = (lines: readonly string[]): readonly string[] =>
  lines.map((text) => (/^\s+description:/.test(text) ? ELIDED : text));

/**
 * The project's .specify/preset-catalogs.yml as the fixture has it, without its comments and with each `description:` line marked
 * as left out, or null when there is no file. The community entry is the part a learner adds by re-declaring it.
 */
export function projectYaml(config: ConfigName): readonly YamlLine[] | null {
  if (config === "builtin") return null;
  const tagged = (lines: readonly string[], entry: YamlEntry): YamlLine[] => lines.map((text) => ({ text, entry }));
  return [
    ...tagged(YAML_HEAD, "head"),
    ...tagged(excerpt(YAML_ORG), "org"),
    ...(config === "redeclared" ? tagged(excerpt(YAML_COMMUNITY), "community") : []),
  ];
}

/**
 * What the closed disclosure around the project's file is called. The org-only file is named as that; the re-declared one by the
 * setting the lesson turns on, so the discovery-only setting is still in view while the whole file, with its added lines marked,
 * is one click away.
 */
export const YAML_TITLES = { org: "Org-only YAML", redeclared: "YAML: community install_allowed: false" } as const;

// ── search and add, on any stack ───────────────────────────────────────────────

export interface Hit {
  readonly id: string;
  readonly catalog: string;
  readonly installAllowed: boolean;
}

/**
 * Every preset the stack lists, by ID. An unreachable catalog lists nothing. A lower priority number wins an ID two catalogs
 * share, as `_get_merged_packs` merges them: it walks from the highest number down, so the lowest number is written last.
 */
function merged(stack: readonly Catalog[]): ReadonlyMap<string, Hit> {
  const byId = new Map<string, Hit>();
  for (const catalog of [...stack].sort((a, b) => b.priority - a.priority)) {
    if (!catalog.reachable) continue;
    for (const id of catalog.sampleIds) {
      byId.set(id, { id, catalog: catalog.name, installAllowed: catalog.installAllowed });
    }
  }
  return byId;
}

/** `specify preset search <query>`: the presets whose ID holds the query, any case. The simulation knows a sample by its ID alone. */
export function searchStack(stack: readonly Catalog[], query: string): readonly Hit[] {
  const needle = query.trim().toLowerCase();
  return [...merged(stack).values()].filter((hit) => hit.id.toLowerCase().includes(needle));
}

export type Install =
  | { readonly kind: "refused"; readonly id: string; readonly catalog: string }
  | { readonly kind: "not-found"; readonly id: string }
  | { readonly kind: "allowed"; readonly id: string; readonly catalog: string };

/** `specify preset add <id>`: which catalog lists the ID decides it. "allowed" means Spec Kit would go on to download; this never does. */
export function installFromStack(stack: readonly Catalog[], id: string): Install {
  const hit = merged(stack).get(id);
  if (!hit) return { kind: "not-found", id };
  return hit.installAllowed
    ? { kind: "allowed", id, catalog: hit.catalog }
    : { kind: "refused", id, catalog: hit.catalog };
}

// ── what a command prints ──────────────────────────────────────────────────────

export type Outcome = "found" | "none" | "refused" | "not-found" | "allowed";

export interface CommandOutput {
  readonly command: string;
  readonly outcome: Outcome;
  readonly exit: ExitCode;
  /** What the command prints after the command itself. A found search prints none: its hits are shown as sample rows instead. */
  readonly rows: readonly OutLine[];
  readonly hits: readonly Hit[];
  /** The catalog the outcome turns on: the one that listed a hit, or the one that refused. */
  readonly catalog: string | null;
  /** A sentence of the simulation's own, not the command's, that says what the output cannot. */
  readonly note: string | null;
}

/** What the closed disclosure around a refusal's second line is called. */
export const CLI_DETAIL_TITLE = "CLI detail";

/**
 * A refusal prints two lines. The first is the one the lesson turns on: discovery-only, and the exit code under it. The second
 * offers `--install-allowed` or `--from` "directly", which the review note answers, so it is kept whole and in order but one
 * click away. Every other output is shown in full.
 */
export function splitRows(output: CommandOutput): { readonly shown: readonly OutLine[]; readonly detail: readonly OutLine[] } {
  const at = output.outcome === "refused" ? 1 : output.rows.length;
  return { shown: output.rows.slice(0, at), detail: output.rows.slice(at) };
}

export const SEARCH_COMMAND = `specify preset search ${SAMPLE_QUERY}`;
export const INSTALL_COMMAND = `specify preset add ${SAMPLE_ID}`;

export const SAMPLE_NOTE = "Illustrative sample; the real community catalog lists other IDs.";

/**
 * What a refusal leaves unsaid. Spec Kit's second line offers `--install-allowed` or `--from` "directly", which reads as two ways
 * round the control. The lab says discovery-only redirects into review and `--from` comes after it (labs/lab22.md §22.6; the
 * figure's "Redirects to review before: specify preset add --from <url>"). The simulation's own sentence, not Spec Kit's: nothing
 * is approved or fetched here, and the frame says so.
 */
export const REVIEW_NOTE = "Review the archive first, then --from <archive-url>.";

/** Why an org-only project file finds nothing: it replaces the built-ins (omitting community), and the Contoso URL is illustrative. */
export const ORG_REPLACED_NOTE =
  "Project file replaces built-ins (no community); contoso-approved's URL is illustrative and unreachable.";

/** Why a stack with an unreachable catalog adds nothing: lead with replacement when org-only omits community, keep URL secondary. */
function unreachableNote(stack: readonly Catalog[]): string | null {
  const silent = stack.find((catalog) => !catalog.reachable);
  if (!silent) return null;
  if (silent.name === CONTOSO_APPROVED.name && !stack.some((catalog) => catalog.name === "community")) {
    return ORG_REPLACED_NOTE;
  }
  return `${silent.name}'s URL is illustrative and unreachable, so it lists nothing here.`;
}

function searchOn(stack: readonly Catalog[]): CommandOutput {
  const hits = searchStack(stack, SAMPLE_QUERY);
  const first = hits[0];
  if (first) {
    return { command: SEARCH_COMMAND, outcome: "found", exit: 0, rows: [], hits, catalog: first.catalog, note: SAMPLE_NOTE };
  }
  return {
    command: SEARCH_COMMAND,
    outcome: "none",
    exit: 0,
    rows: [line("warn", NO_RESULTS)],
    hits: [],
    catalog: null,
    note: unreachableNote(stack),
  };
}

function installOn(stack: readonly Catalog[]): CommandOutput {
  const result = installFromStack(stack, SAMPLE_ID);
  const base = { command: INSTALL_COMMAND, hits: [] as readonly Hit[] };
  switch (result.kind) {
    case "refused":
      return {
        ...base,
        outcome: "refused",
        exit: 1,
        rows: refusalLines(result.id, result.catalog).map((text) => line("error", text)),
        catalog: result.catalog,
        note: REVIEW_NOTE,
      };
    case "not-found":
      return {
        ...base,
        outcome: "not-found",
        exit: 1,
        rows: [line("error", notFoundLine(result.id))],
        catalog: null,
        note: unreachableNote(stack),
      };
    case "allowed":
      return {
        ...base,
        outcome: "allowed",
        exit: 0,
        rows: [line("dim", `Install allowed by '${result.catalog}'. Not run: nothing is fetched or installed here.`)],
        catalog: result.catalog,
        note: null,
      };
  }
}

/** What a command prints on a stack of catalogs. */
export const runOn = (stack: readonly Catalog[], command: CommandName): CommandOutput =>
  command === "search" ? searchOn(stack) : installOn(stack);

/** What a command prints under a config. */
export const runCommand = (config: ConfigName, command: CommandName): CommandOutput =>
  runOn(activeCatalogs(config), command);
