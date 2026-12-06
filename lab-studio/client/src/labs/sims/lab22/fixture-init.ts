/**
 * The Lab 22 exit-0 trap, projected for the green-exit drill: the example and the warning of labs/lab22.md §22.5, and the few
 * words the pinned Spec Kit release (spec_kit_version 1.0.12 in docs/_meta/registry.yaml) prints around them. Data, bundled at
 * build time. lab22-init-parity.test.ts holds the lab's own words to labs/lab22.md.
 *
 * The Spec Kit words are quoted from specify_cli/command_init.py (the warning and `Project ready.`) and
 * specify_cli/presets/command_list.py (the empty list), and were also checked against that release's own CLI.
 */

/** The project `specify init demo …` creates, a direct child of where it ran. Preset commands act on the project they run in. */
export const PROJECT_DIR = "demo";

/** The lab's example URL. It is illustrative: nothing in the drill fetches it. */
export const ARCHIVE_URL = "https://example.com/preset.zip";

export const INIT_COMMAND = `specify init ${PROJECT_DIR} --integration copilot --preset ${ARCHIVE_URL}`;

/** `--preset` takes an ID, a bundled name or a directory. A URL is none of them, so init warns and carries on. */
export const URL_WARNING = `Warning: Preset '${ARCHIVE_URL}' not found in catalog. Skipping.`;

/** What init prints last of all, in green, whatever became of the preset. It exits 0. */
export const PROJECT_READY = "Project ready.";

/** Between the warning and `Project ready.` init also prints a progress checklist. The drill leaves it out and says so. */
export const ABRIDGED = "…";

export const LIST_COMMAND = "specify preset list";
export const NO_PRESETS = "No presets installed.";
/** An empty `preset list` goes on with a hint, "Install a preset with: specify preset add <pack-name>", which the drill leaves out. */

/** The repair: step into the project init made, then install the archive after init, which is the form that takes a URL. */
export const ENTER_COMMAND = `cd ${PROJECT_DIR}`;
export const ADD_COMMAND = `specify preset add --from ${ARCHIVE_URL}`;
