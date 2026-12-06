import { useId, useState } from "react";
import { Drawer, useSim } from "../../kit";
import { InstallTry } from "./InstallTry";
import { DraftPanes } from "./PolicyPanes";
import { SOURCE_ORGS } from "./fixture-policy";
import {
  appliedSummary,
  initialConsole,
  pickSource,
  previewJson,
  publish,
  publishPath,
  publishState,
  removeAllowed,
  restoreAllowed,
  selectOrg,
  totalLockdown,
  tryInstall,
  type ConsoleState,
} from "./policy";
import "./lab21-base.css";
import "./lab21-console.css";

/**
 * The managed-settings console: pick the source org in AI Controls, edit the draft `copilot/managed-settings.json`, Publish it, then
 * Try install against what is ACTIVE. Every decision is a pure function in policy.ts; this only renders the state and says what
 * happened through the frame's live region. It makes no network request and keeps nothing: Reset on the frame starts it over.
 */

function OrgChoice({ org, onOrg }: { org: string; onOrg: (org: string) => void }): JSX.Element {
  const group = useId();
  return (
    <fieldset className="l21-org">
      <legend>1 · Source organization (example)</legend>
      <div className="l21-choices">
        {SOURCE_ORGS.map((name) => (
          <label key={name} className="l21-choice">
            <input type="radio" name={group} value={name} checked={org === name} onChange={() => onOrg(name)} />
            <code>{name}</code>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** What is active: nothing yet, the published policy, or the published policy plus a draft that has moved on from it. */
function PublishStatus({ state }: { state: ConsoleState }): JSX.Element {
  const mode = publishState(state);
  return (
    <div className={`l21-status${mode === "none" ? "" : " is-active"}`} data-state={mode}>
      {state.published ? (
        <p>
          <strong>Active (simulated)</strong> in <code>{state.published.path}</code>
        </p>
      ) : (
        <p>
          <strong>Not published yet.</strong>
        </p>
      )}
      {mode === "stale" ? (
        <p className="l21-stale">Your draft differs from what is active. Publish to apply it.</p>
      ) : null}
    </div>
  );
}

export function PolicyConsole(): JSX.Element {
  const { announce } = useSim();
  const [state, setState] = useState<ConsoleState>(initialConsole);

  const move = (next: ConsoleState, message: string): void => {
    setState(next);
    announce(message);
  };

  const toggleEntry = (repo: string): void => {
    const kept = state.draftAllow.includes(repo);
    const next = kept ? removeAllowed(state, repo) : restoreAllowed(state, repo);
    move(next, `${kept ? "Removed" : "Restored"} ${repo} ${kept ? "from" : "to"} the draft. Not applied until you publish.`);
  };

  const lockdown = (): void => {
    move(totalLockdown(state), "Draft strictKnownMarketplaces is now []. Not applied until you publish.");
  };

  const doPublish = (): void => {
    const next = publish(state);
    move(next, `Published (simulated) to ${next.published?.path ?? ""}. Active (simulated): ${appliedSummary(next)}.`);
  };

  const doTry = (): void => {
    const next = tryInstall(state);
    const attempt = next.attempt;
    move(next, attempt ? `${attempt.explanation} ${attempt.verdict === "allowed" ? "Simulated install recorded." : "No install recorded."}` : "");
  };

  return (
    <div className="l21-sim" data-sim="policy-console">
      <OrgChoice org={state.org} onOrg={(org) => move(selectOrg(state, org), `Source organization ${org}. Publish writes to ${publishPath(org)}.`)} />
      <div className="l21-stack">
        <h3>2 · Example draft policy</h3>
        <DraftPanes state={state} onToggleEntry={toggleEntry} onLockdown={lockdown} />
      </div>
      <div className="l21-stack">
        <h3>3 · Publish</h3>
        <Drawer title="Preview the file Publish writes">
          <p>
            To <code>{publishPath(state.org)}</code>:
          </p>
          <pre className="l21-json">{previewJson(state)}</pre>
          <p>The telemetry endpoint is illustrative: the lab's example provisions no collector.</p>
        </Drawer>
        <div className="l21-actions">
          <button type="button" className="l21-btn is-primary" onClick={doPublish}>
            Publish and apply
          </button>
        </div>
        <PublishStatus state={state} />
      </div>
      <InstallTry state={state} onPick={(repo) => setState(pickSource(state, repo))} onTry={doTry} />
      <p className="l21-aside">
        The local <code>org-policy.example.yaml</code> is a portable/CI example. The client does not consult it.
      </p>
    </div>
  );
}
