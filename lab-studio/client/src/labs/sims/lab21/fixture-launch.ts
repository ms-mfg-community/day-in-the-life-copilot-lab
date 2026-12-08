/**
 * A curated projection of what Spec Kit's Copilot integration launches for each workflow step, and of the one managed key whose
 * interaction with it is still open (labs/lab21.md, "Spec Kit `--yolo` compatibility result", and EPIC-001 section A.4). Bundled at
 * build time; nothing is fetched and nothing is launched. lab-studio/server/tests/lab21-load-parity.test.ts reads the lab and the epic
 * and fails when this file drifts from them.
 */

/** The environment variable that switches off Spec Kit's default bypass flag, and the value that does. */
export const ENV_VAR = "SPECKIT_COPILOT_ALLOW_ALL_TOOLS";
export const ENV_ZERO = `${ENV_VAR}=0`;

/** What the learner is asked to notice once the flag is gone: the flag moved, the managed key's row did not. */
export const ZERO_NOTICE = "Notice: --yolo gone, Pending row unchanged.";

/**
 * Each step runs `copilot -p … --agent speckit.<stem> --yolo` unless the variable is 0 (EPIC-001 section A.4). The prompt is the
 * epic's own ellipsis, and the stem is the workflow step's.
 */
export const BASE_COMMAND = "copilot -p … --agent speckit.<stem>";
export const BYPASS_FLAG = "--yolo";

/** How a step gets its tools without the flag: the lab's two interim paths, the second still unverified under the managed key. */
export const GRANTS_REQUIRED = "Explicit tool grants still required";
export const EXTRA_ARGS_VAR = "SPECKIT_INTEGRATION_COPILOT_EXTRA_ARGS";

/** The lab's two ways to set the variable before `specify workflow run`, exactly as its code blocks show them. */
export const SHELL_COMMANDS = {
  bash: `export ${ENV_ZERO}\nspecify workflow run <workflow>`,
  powershell: `$env:${ENV_VAR} = "0"\nspecify workflow run <workflow>`,
} as const;

/**
 * The managed key the lab leaves unset until a controlled test settles whether `-p --yolo` bypasses it (github/copilot-cli#4528, the
 * epic's Q8). The test writes the machine-level managed-settings file, so it needs an OS administrator or MDM.
 */
export const BYPASS_KEY = "permissions.disableBypassPermissionsMode";
export const BYPASS_VALUE = "not set in the baseline";
export const BYPASS_STATUS = "Controlled OS-admin/MDM test pending";
