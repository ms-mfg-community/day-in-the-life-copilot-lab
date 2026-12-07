/**
 * The Lab 22 fixtures, projected for the composition explorer: what labs/fixtures/lab22/contoso-sdd/preset.yml says about each
 * template, and the few lines of each template the explorer shows. It is data, bundled at build time and never fetched.
 * lab22-fixture-parity.test.ts reads the real files and fails when this stops matching them, so a change to a fixture is a
 * failing test here and not a quiet disagreement between the explorer and the lab.
 *
 * The modules in this folder import each other with a `.js` specifier. The server's tests load them directly, and its
 * NodeNext typecheck needs the extension that the client's bundler resolves without.
 */

export const TEMPLATE_NAMES = ["spec-template", "plan-template", "tasks-template"] as const;
export type TemplateName = (typeof TEMPLATE_NAMES)[number];
export type Strategy = "replace" | "prepend" | "append" | "wrap";

/** Where a `wrap` layer says the lower layer goes. A wrapper that does not carry it cannot compose. */
export const CORE_TOKEN = "{CORE_TEMPLATE}";

/** The preset from preset.yml, and where it lives before and after `specify preset add --dev` copies it into a project. */
export const PRESET = {
  id: "contoso-sdd",
  version: "1.0.0",
  /** How `top layer from:` and the composition chain name a preset: its id, then "v" and its version. */
  source: "contoso-sdd v1.0.0",
  /** preset.yml sets no priority, so the preset takes the default. A lower number wins; a tie goes to the first id alphabetically. */
  priority: 10,
  /** The fixture directory a learner edits. */
  sourceDir: "labs/fixtures/lab22/contoso-sdd",
  /** The installed copy, which is what `preset resolve` reads. */
  installedDir: ".specify/presets/contoso-sdd",
} as const;

export interface PresetEntry {
  /** `file:` in preset.yml: where the content lives, relative to the preset. It can differ from the template's `name:`. */
  readonly file: string;
  /** `strategy:` in preset.yml. spec-template names none, so it is the default, replace. */
  readonly strategy: Strategy;
}

/** `provides.templates` in preset.yml: each template the preset composes onto, and how. */
export const PRESET_TEMPLATES: Readonly<Record<TemplateName, PresetEntry>> = {
  "spec-template": { file: "templates/spec-template.md", strategy: "replace" },
  "plan-template": { file: "templates/plan-template.md", strategy: "wrap" },
  "tasks-template": { file: "templates/tasks-governance.md", strategy: "append" },
};

/** The layers a lab fixture does not ship. They are illustrative: the shapes of Spec Kit's own layout, with stand-in text. */
export const CORE_DIR = ".specify/templates";
export const OVERRIDES_DIR = ".specify/templates/overrides";
export const EXTENSION = {
  id: "example-ext",
  /** How the resolver names an extension layer. */
  source: "extension:example-ext v1.0.0",
  dir: ".specify/extensions/example-ext",
} as const;

/** The marker for lines left out of an excerpt. */
export const ELLIPSIS = "…";

// Lines copied from the fixture templates, one per entry, so the parity test can find each in the real file.
export const GATE_HEADING = "## Architecture Review Gate — before planning";
export const SIGN_OFF_HEADING = "## Architecture Review Sign-off — after planning";
export const SPEC_TITLE = "# Contoso Feature Specification: [FEATURE NAME]";
export const SPEC_RISK_HEADING = "## Risk & Compliance";
export const GOVERNANCE_HEADING = "## Contoso Governance Tasks";
export const GOVERNANCE_ITEM = "- [ ] **G1.** Record the data classification in the service catalog entry.";

const lines = (...parts: readonly string[]): string => `${parts.join("\n")}\n`;

/** plan-template.md as a wrapper: the gate above the token and the sign-off below it, with the rules the file puts around it. */
export const PLAN_WRAPPER = [
  lines(GATE_HEADING, ELLIPSIS),
  "---",
  "",
  CORE_TOKEN,
  "",
  "---",
  "",
  lines(SIGN_OFF_HEADING, ELLIPSIS),
].join("\n");

/** spec-template.md, which replaces core's outright. */
export const SPEC_TEXT = lines(SPEC_TITLE, ELLIPSIS, SPEC_RISK_HEADING, ELLIPSIS);

/** tasks-governance.md: a fragment, not a whole template. It only ever adds to the list below or above it. */
export const GOVERNANCE_TEXT = lines(GOVERNANCE_HEADING, GOVERNANCE_ITEM, ELLIPSIS);

const PLAIN = {
  "spec-template": "spec",
  "plan-template": "plan",
  "tasks-template": "tasks",
} as const satisfies Record<TemplateName, string>;

/** Stand-in text for the layers the fixtures do not ship. The explorer labels all of it schematic. */
export const CORE_TEXT: Readonly<Record<TemplateName, string>> = {
  "spec-template": lines("# Feature Specification: [FEATURE NAME]", ELLIPSIS),
  "plan-template": lines("# Implementation Plan: [FEATURE]", ELLIPSIS),
  "tasks-template": lines("# Tasks: [FEATURE NAME]", ELLIPSIS),
};

export const extensionText = (template: TemplateName): string =>
  lines(`# An extension's ${PLAIN[template]} template`, ELLIPSIS);

export const overrideText = (template: TemplateName): string =>
  lines(`# This project's own ${PLAIN[template]} template`, ELLIPSIS);
