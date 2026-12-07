/**
 * The Lab 22 catalog fixtures, projected for the catalog simulation: what labs/fixtures/lab22/preset-catalogs.yml declares, what
 * catalog.json publishes, the built-in stack Spec Kit falls back to, and the words the pinned Spec Kit release prints. It is data,
 * bundled at build time and never fetched. lab22-catalog-parity.test.ts reads the real files and fails when this stops matching
 * them, so a change to a fixture is a failing test here and not a quiet disagreement between the simulation and the lab.
 *
 * The Spec Kit words are quoted from the release the registry pins (docs/_meta/registry.yaml, spec_kit_version 1.0.12):
 * specify_cli/presets/command_add.py, command_search.py, command_list.py, catalog/command_list.py and _catalog.py. They were
 * also checked against that release's own CLI.
 */

/** The search the lab runs, and the community preset ID its capture (docs/images/labs/lab22-speckit-org-catalog.svg) uses. */
export const SAMPLE_QUERY = "governance";
/**
 * An illustrative ID: the lab's figure uses it, and the lab itself says `<a-community-preset-id>`. The real community catalog
 * lists many governance presets under other IDs, so the simulation never claims a count and always labels this one a sample.
 */
export const SAMPLE_ID = "community-governance";

export interface Catalog {
  readonly name: string;
  readonly priority: number;
  /** `install_allowed`: false is discovery-only, which searches and reads but refuses `specify preset add <id>`. */
  readonly installAllowed: boolean;
  readonly url: string;
  readonly description: string;
  /** The URL answers. The Contoso one is illustrative and unreachable, so it lists nothing: an unreachable catalog is skipped. */
  readonly reachable: boolean;
  /** The preset IDs this simulation knows the catalog to list. It carries only the sample, never a real catalog's contents. */
  readonly sampleIds: readonly string[];
}

const DEFAULT_URL = "https://raw.githubusercontent.com/github/spec-kit/main/presets/catalog.json";
const COMMUNITY_URL = "https://raw.githubusercontent.com/github/spec-kit/main/presets/catalog.community.json";

/** The built-in stack, used while no catalog config exists: `default` (installable) and `community` (discovery-only). */
export const BUILT_IN_DEFAULT: Catalog = {
  name: "default",
  priority: 1,
  installAllowed: true,
  url: DEFAULT_URL,
  description: "Built-in catalog of installable presets",
  reachable: true,
  sampleIds: [],
};

export const BUILT_IN_COMMUNITY: Catalog = {
  name: "community",
  priority: 2,
  installAllowed: false,
  url: COMMUNITY_URL,
  description: "Community-contributed presets (discovery only)",
  reachable: true,
  sampleIds: [SAMPLE_ID],
};

/** preset-catalogs.yml's first entry: the org's own catalog. Its URL is illustrative, so it contributes nothing. */
export const CONTOSO_APPROVED: Catalog = {
  name: "contoso-approved",
  priority: 1,
  installAllowed: true,
  url: "https://raw.githubusercontent.com/contoso/spec-kit-catalog/main/catalog.json",
  description: "Contoso-reviewed presets. Installable.",
  reachable: false,
  sampleIds: [],
};

/** preset-catalogs.yml's second entry: community, re-declared so it still exists, with `install_allowed: false`. */
export const DECLARED_COMMUNITY: Catalog = {
  name: "community",
  priority: 2,
  installAllowed: false,
  url: COMMUNITY_URL,
  description: "Community-contributed presets. Discovery only — install via review.",
  reachable: true,
  sampleIds: [SAMPLE_ID],
};

// ── what the commands print ────────────────────────────────────────────────────

/** `specify preset search` with no match. It exits 0: an empty search is not an error. */
export const NO_RESULTS = "No presets found matching your criteria.";
/** The line `specify preset catalog list` ends with when no config file exists, and the one it ends with when the project's does. */
export const USING_BUILT_INS = "Using built-in default catalog stack.";
export const CONFIG_LINE = "Config: .specify/preset-catalogs.yml";

/** `specify preset add <id>` for a preset a discovery-only catalog lists: two lines, exit 1. */
export const refusalLines = (id: string, catalog: string): readonly [string, string] => [
  `Error: Preset '${id}' is from the '${catalog}' catalog which is discovery-only (install not allowed).`,
  "Add the catalog with --install-allowed or install from the preset's repository directly with --from.",
];

/** `specify preset add <id>` for an ID no active catalog lists: one line, exit 1. */
export const notFoundLine = (id: string): string => `Error: Preset '${id}' not found in catalog`;

// ── the files ──────────────────────────────────────────────────────────────────

/** labs/fixtures/lab22/preset-catalogs.yml, line by line. The parity test holds every line to the real file. */
export const CATALOGS_YML_LINES: readonly string[] = [
  "# Copied to .specify/preset-catalogs.yml in a learner's project.",
  "#",
  "# ⚠️ FIRST MATCH WINS, AND THE LAYERS DO NOT MERGE.",
  "# Spec Kit resolves catalogs in this order:",
  "#   1. SPECKIT_PRESET_CATALOG_URL   (a single catalog, replacing everything)",
  "#   2. .specify/preset-catalogs.yml (this file)",
  "#   3. ~/.specify/preset-catalogs.yml",
  "#   4. the built-in stack: `default` (installable) + `community` (discovery-only)",
  "#",
  "# It returns the FIRST layer that exists. So the moment this file exists, step 4",
  "# never runs and the built-in catalogs are gone. Anything you still want must be",
  "# declared here — which is why `community` is re-declared below rather than",
  "# inherited. Delete that second entry and your developers stop being able to",
  "# discover community presets at all.",
  "catalogs:",
  '  - name: "contoso-approved"',
  '    url: "https://raw.githubusercontent.com/contoso/spec-kit-catalog/main/catalog.json"',
  "    priority: 1",
  "    install_allowed: true",
  '    description: "Contoso-reviewed presets. Installable."',
  "",
  "  # Discovery-only: developers can search and read, but `specify preset add <id>`",
  "  # is refused. The refusal names the `--from <archive-url>` form, so this is a",
  "  # redirect into review — not a dead end.",
  '  - name: "community"',
  '    url: "https://raw.githubusercontent.com/github/spec-kit/main/presets/catalog.community.json"',
  "    priority: 2",
  "    install_allowed: false",
  '    description: "Community-contributed presets. Discovery only — install via review."',
];

/** labs/fixtures/lab22/catalog.json: the publisher-side shape of the org's catalog. */
export const CATALOG_JSON_TEXT = `{
  "schema_version": "1.0",
  "updated_at": "2026-09-25T00:00:00Z",
  "catalog_url": "https://raw.githubusercontent.com/contoso/spec-kit-catalog/main/catalog.json",
  "presets": {
    "contoso-sdd": {
      "name": "Contoso SDD Standards",
      "id": "contoso-sdd",
      "version": "1.0.0",
      "description": "Contoso's org-wide spec, plan and tasks templates — one source, no forks.",
      "author": "Contoso Platform Engineering",
      "repository": "https://github.com/contoso/spec-kit-preset-contoso-sdd",
      "download_url": "https://github.com/contoso/spec-kit-preset-contoso-sdd/archive/refs/tags/v1.0.0.zip",
      "license": "MIT",
      "requires": {
        "speckit_version": ">=1.0.0"
      },
      "provides": {
        "templates": 3,
        "commands": 0
      },
      "tags": ["contoso", "governance", "standards"]
    }
  }
}
`;

const isContent = (line: string): boolean => line.trim() !== "" && !line.trimStart().startsWith("#");
const CONTENT = CATALOGS_YML_LINES.filter(isContent);
const ENTRY_AT = CONTENT.flatMap((line, i) => (line.startsWith("  - name:") ? [i] : []));

/** The file without its comments or blank lines, in its three runs: `catalogs:`, the org entry, and the community entry. */
export const YAML_HEAD: readonly string[] = CONTENT.slice(0, ENTRY_AT[0]);
export const YAML_ORG: readonly string[] = CONTENT.slice(ENTRY_AT[0], ENTRY_AT[1]);
export const YAML_COMMUNITY: readonly string[] = CONTENT.slice(ENTRY_AT[1]);
