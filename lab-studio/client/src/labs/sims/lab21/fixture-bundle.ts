/**
 * A curated projection of the Lab 21 role bundle for the browser preflight: the entrypoints of
 * enterprise-harness-bundle/manifest.yaml (lines 16-24), which is what the real installer's dry-run resolves.
 * Bundled at build time; nothing is fetched. lab-studio/server/tests/lab21-fixture-parity.test.ts parses the real manifest and runs the
 * real installer, and fails when this file or preflight.ts disagrees with either.
 */

/** The kinds of entrypoint the installer resolves, in the order it prints them (install.mjs `ENTRYPOINT_KINDS`). */
export const ENTRYPOINT_KINDS = ["agents", "skills", "hooks", "prompts"] as const;

export type EntrypointKind = (typeof ENTRYPOINT_KINDS)[number];

export interface BundleManifest {
  readonly name: string;
  readonly version: string;
  readonly entrypoints: Readonly<Record<EntrypointKind, readonly string[]>>;
}

export const BUNDLE_MANIFEST: BundleManifest = {
  name: "enterprise-harness",
  version: "0.1.0",
  entrypoints: {
    agents: ["agents/spec-author.md", "agents/task-executor.md", "agents/qa-reviewer.md"],
    skills: ["skills/spec-authoring/SKILL.md", "skills/task-execution/SKILL.md", "skills/qa-review/SKILL.md"],
    hooks: [],
    prompts: [],
  },
};

/** The entrypoint the learner removes: the QA reviewer, whose missing file the dry-run names. */
export const QA_ENTRYPOINT = "agents/qa-reviewer.md";

/** The command the lab runs, and the prefix of the summary line it prints. */
export const INSTALL_COMMAND = "node enterprise-harness-bundle/scripts/install.mjs";
export const SUMMARY_PREFIX = "enterprise-harness-bundle dry-run:";
