import {
  BASE_COMMAND,
  BYPASS_FLAG,
  BYPASS_KEY,
  BYPASS_STATUS,
  BYPASS_VALUE,
  ENV_VAR,
  ENV_ZERO,
  GRANTS_REQUIRED,
  ZERO_NOTICE,
} from "./fixture-launch";

/**
 * The Spec Kit launch preview's decisions, as pure functions. Spec Kit's Copilot integration appends `--yolo` to every step it
 * launches unless SPECKIT_COPILOT_ALLOW_ALL_TOOLS=0; without the flag the step has no blanket approval, so the tools it needs have to be
 * granted explicitly. None of this settles whether the managed permissions.disableBypassPermissionsMode key holds against
 * `-p --yolo`: that is a separate, still-pending test, so `bypassRow` does not depend on the mode at all.
 */

export type LaunchMode = "default" | "zero";

export const INITIAL_MODE: LaunchMode = "default";

export interface LaunchView {
  readonly mode: LaunchMode;
  /** The variable as the environment holds it: `SPECKIT_COPILOT_ALLOW_ALL_TOOLS=0`, or not set. */
  readonly env: string;
  /** What each step launches. */
  readonly command: string;
  /** The command ends with `--yolo`. */
  readonly yolo: boolean;
  /** The step has no blanket approval, so its tools have to be granted. */
  readonly grantsRequired: boolean;
  /** One line on what that means for the step. */
  readonly status: string;
  /** What to notice once the flag is gone, or null while it is still there. */
  readonly notice: string | null;
  /** The sentence for the live region when the learner flips the toggle. */
  readonly announcement: string;
}

export function toggleMode(mode: LaunchMode): LaunchMode {
  return mode === "default" ? "zero" : "default";
}

export function launchView(mode: LaunchMode): LaunchView {
  if (mode === "zero") {
    return {
      mode,
      env: ENV_ZERO,
      command: BASE_COMMAND,
      yolo: false,
      grantsRequired: true,
      status: `${GRANTS_REQUIRED}.`,
      notice: ZERO_NOTICE,
      announcement: `${ENV_ZERO}. ${BYPASS_FLAG} is gone from the launch command. ${GRANTS_REQUIRED}. ${BYPASS_KEY}: ${BYPASS_STATUS}.`,
    };
  }
  return {
    mode,
    env: `${ENV_VAR}: not set`,
    command: `${BASE_COMMAND} ${BYPASS_FLAG}`,
    yolo: true,
    grantsRequired: false,
    status: `${BYPASS_FLAG} is appended: a blanket approval for every step.`,
    notice: null,
    announcement: `${ENV_VAR} is not set. The launch command ends with ${BYPASS_FLAG}, a blanket approval for every step.`,
  };
}

export interface BypassRow {
  readonly key: string;
  readonly value: string;
  readonly status: string;
}

/** The managed key's row: the same in both modes, read-only, and pending until a controlled OS-admin or MDM test settles it. */
export function bypassRow(): BypassRow {
  return { key: BYPASS_KEY, value: BYPASS_VALUE, status: BYPASS_STATUS };
}
