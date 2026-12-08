import { useState } from "react";
import { Drawer, useSim } from "../../kit";
import { ENV_ZERO, EXTRA_ARGS_VAR, SHELL_COMMANDS } from "./fixture-launch";
import { INITIAL_MODE, bypassRow, launchView, toggleMode, type LaunchMode } from "./launch";
import "./lab21-base.css";
import "./lab21-launch.css";

/**
 * The Spec Kit launch preview: the command Spec Kit's Copilot integration runs for each workflow step, and what the learner changes by
 * setting SPECKIT_COPILOT_ALLOW_ALL_TOOLS=0. By default the command ends with --yolo; with =0 it does not, and the step's tools have to be
 * granted explicitly. The managed permissions.disableBypassPermissionsMode row below is read-only and pending in both modes: this
 * preview is not that test, and it never settles it, which is what the notice under the status asks the learner to see. Every decision is
 * a pure function in launch.ts.
 */

/** The managed key's row: no control on it, and the same words whatever the toggle says. */
function BypassRow(): JSX.Element {
  const row = bypassRow();
  return (
    <dl className="l21-bypass">
      <dt>
        <code>{row.key}</code> (read-only)
      </dt>
      <dd>
        {row.value}. <strong>{row.status}</strong>
      </dd>
    </dl>
  );
}

/** The two collapsed references: the lab's own shell commands, and the two ways a step gets its tools without --yolo. */
function References(): JSX.Element {
  return (
    <>
      <Drawer title="Set it in your shell, as the lab does">
        <p>Deployment reference only: this simulation never runs these, and setting the variable does not test the managed key.</p>
        <p>WSL/Bash:</p>
        <pre className="l21-json">{SHELL_COMMANDS.bash}</pre>
        <p>PowerShell:</p>
        <pre className="l21-json">{SHELL_COMMANDS.powershell}</pre>
      </Drawer>
      <Drawer title="How a step gets its tools without --yolo">
        <p>
          Grant what the step needs with managed <code>permissions.allow</code> rules, such as narrowly scoped <code>Shell(...)</code> and{" "}
          <code>Edit(...)</code> patterns, or pass <code>--allow-tool</code> through <code>{EXTRA_ARGS_VAR}</code>. The second is not yet verified
          under <code>{bypassRow().key}</code>.
        </p>
        <p>
          That test needs an OS administrator or MDM, because it writes the machine-level managed-settings file. Until a controlled test
          settles <code>github/copilot-cli#4528</code>, the lab keeps the safe default and does not claim the interaction is resolved.
        </p>
      </Drawer>
    </>
  );
}

export function LaunchPreview(): JSX.Element {
  const { announce } = useSim();
  const [mode, setMode] = useState<LaunchMode>(INITIAL_MODE);
  const view = launchView(mode);

  const flip = (): void => {
    const next = toggleMode(mode);
    setMode(next);
    announce(launchView(next).announcement);
  };

  return (
    <div className="l21-sim l21-launch" data-sim="launch-preview">
      <h3>Tool approval: Spec Kit launches Copilot per stage</h3>
      <div className="l21-actions">
        <button type="button" className="l21-btn" aria-pressed={mode === "zero"} onClick={flip}>
          {ENV_ZERO}
        </button>
      </div>
      <p className="l21-env">{view.env}</p>
      <pre className="l21-cmd" role="group" aria-label="Launch command for each step">
        {view.command}
      </pre>
      <p className="l21-launch-status" data-grants={String(view.grantsRequired)}>
        {view.status}
      </p>
      {view.notice ? <p className="l21-notice">{view.notice}</p> : null}
      <BypassRow />
      <References />
    </div>
  );
}
