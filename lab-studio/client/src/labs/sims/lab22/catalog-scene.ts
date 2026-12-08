import { runCommand, type CommandName, type CommandOutput, type ConfigName } from "./catalog-stack.js";
import { PRESET } from "./fixture.js";

/**
 * What the catalog simulation is showing, and the moves a learner can make. Pure: the component only renders a CatalogScene and
 * hands each click to `reduceCatalog`.
 *
 * The last command re-runs under whatever config the learner picks next, so what is on screen is always what that command prints
 * under the config in force, never the output of a config that is gone. That is how a search is seen to be lost and to come back.
 */

export interface CatalogScene {
  readonly config: ConfigName;
  /** The last command run, which is shown again whenever the config changes. */
  readonly ran: CommandName | null;
  /** True when the current output was refreshed automatically by switching configs after a command had already run. */
  readonly rerun: boolean;
  /** The presets this separate sample project already has installed; no move here changes them. */
  readonly installed: readonly string[];
}

export type CatalogAction =
  | { readonly type: "config"; readonly config: ConfigName }
  | { readonly type: "run"; readonly command: CommandName };

/** The preset already present in this separate sample project, as `preset list` names it. */
export const INSTALLED_BEFORE: readonly string[] = [`${PRESET.id} v${PRESET.version}`];

/** What a learner meets first: the built-in catalogs, no project file, and no command run. */
export const initialCatalog: CatalogScene = { config: "builtin", ran: null, rerun: false, installed: INSTALLED_BEFORE };

export const CONFIG_LABELS: Readonly<Record<ConfigName, string>> = {
  builtin: "Use built-ins",
  org: "Apply org-only config",
  redeclared: "Re-declare community",
};

export const COMMAND_LABELS: Readonly<Record<CommandName, string>> = {
  search: "Search governance",
  install: "Install by ID",
};

/** What the idle output panel tells a learner to do first so they see the result before losing it. */
export const idleCue = (config: ConfigName): string =>
  config === "builtin" ? "Search governance on built-ins first." : "Use built-ins and search governance first.";

/**
 * What follows that first search, in the same panel and only until a command has printed: the moves that put one ID under two
 * configs, so it is seen missing and then refused, and the rerun to read. It says what to do, not what happens, so the quiz stays a
 * prediction. Only the built-ins have a first search still to make; any other config is sent back to it by `idleCue`.
 */
export const idlePlan = (config: ConfigName): string | null =>
  config === "builtin"
    ? `Next, before the quiz: ${CONFIG_LABELS.org} and try ${COMMAND_LABELS.install}, then ${CONFIG_LABELS.redeclared} and read the rerun of that same install.`
    : null;

/** Label shown above refreshed output when a config switch automatically reran the last command. */
export function rerunLabel(scene: CatalogScene): string | null {
  if (!scene.rerun || !scene.ran) return null;
  const verb = scene.ran === "search" ? "Search" : "Install";
  switch (scene.config) {
    case "org":
      return `${verb} rerun: the project file replaces the built-ins.`;
    case "redeclared":
      return "Rerun: community is back.";
    case "builtin":
      return "Rerun on built-ins.";
  }
}

/**
 * A move, and the scene it leaves. Choosing a config changes the active catalogs and marks any existing command as rerun;
 * running a command records it directly. Neither touches `installed`: a refused or unknown ID installs nothing.
 */
export function reduceCatalog(scene: CatalogScene, action: CatalogAction): CatalogScene {
  if (action.type === "config") {
    return scene.config === action.config ? scene : { ...scene, config: action.config, rerun: scene.ran !== null };
  }
  return { ...scene, ran: action.command, rerun: false };
}

/** What the last command prints under the config in force, or null before any command ran. */
export const outputOf = (scene: CatalogScene): CommandOutput | null =>
  scene.ran ? runCommand(scene.config, scene.ran) : null;

// ── what a screen reader is told ───────────────────────────────────────────────

/** The refusal's review note as it reads aloud: the drawn one holds the placeholder `<archive-url>`, which a screen reader would spell out. */
const REVIEW_SPOKEN = "Review the archive first, then use --from with its URL.";

const CONFIG_NOTES: Readonly<Record<ConfigName, string>> = {
  builtin: "Built-ins in use: default and community, and no project file.",
  org: "Org-only project config applied. The file replaces the built-ins, so community is no longer active.",
  redeclared: "Community re-declared with install_allowed false. It is active again, discovery only.",
};

/** One sentence for what a command printed, for a learner who does not see the output panel. */
export function outcomeSentence(output: CommandOutput): string {
  const hit = output.hits[0];
  switch (output.outcome) {
    case "found":
      return `${output.command} found the illustrative sample ${hit?.id ?? ""}, from the ${output.catalog ?? ""} catalog. Exit ${output.exit}.`;
    case "none":
      return `${output.command} found no presets. Exit ${output.exit}.`;
    case "refused":
      return `${output.command} was refused: the ${output.catalog ?? ""} catalog is discovery-only. Exit ${output.exit}. Installed presets are unchanged. ${REVIEW_SPOKEN}`;
    case "not-found":
      return `${output.command} failed: not found in catalog, because no active catalog lists it. Exit ${output.exit}. Installed presets are unchanged.`;
    case "allowed":
      return `${output.command} is allowed by the ${output.catalog ?? ""} catalog, but nothing is fetched or installed here. Exit ${output.exit}.`;
  }
}

/**
 * The sentence announced after a move. A config change says what the config did and, when a command had run, what that command
 * prints now. A command says what it printed. Picking the config already in force says nothing.
 */
export function catalogAnnouncement(prev: CatalogScene, next: CatalogScene, action: CatalogAction): string {
  const output = outputOf(next);
  if (action.type === "run") return output ? outcomeSentence(output) : "";
  if (prev.config === next.config) return "";
  return output ? `${CONFIG_NOTES[next.config]} Run again: ${outcomeSentence(output)}` : CONFIG_NOTES[next.config];
}
