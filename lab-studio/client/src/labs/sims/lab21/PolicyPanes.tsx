import { useId, type ReactNode } from "react";
import { EXAMPLE_MANAGED_SETTINGS, KEY_JOBS, type MarketplaceKey } from "./fixture-policy";
import { allowlistText, draftSettings, type ConsoleState } from "./policy";
import "./lab21-base.css";
import "./lab21-console.css";

/**
 * The three marketplace keys of the draft, side by side, each headed by the one job it does: registers a marketplace, enables a
 * plugin, allows a source. Only the array has controls. The two maps are the example's, so nothing the learner does changes them:
 * that is the point of the `[]` criterion (registration and enablement stay exactly as they were).
 */

const EXAMPLE_REPOS: readonly string[] = EXAMPLE_MANAGED_SETTINGS.strictKnownMarketplaces.map((entry) => entry.repo);

function KeyPane({ name, wide, children }: { name: MarketplaceKey; wide?: boolean; children: ReactNode }): JSX.Element {
  const headId = useId();
  return (
    <div className={`l21-pane${wide ? " is-wide" : ""}`} role="group" aria-labelledby={headId} data-pane={name}>
      <div className="l21-pane-head">
        <code id={headId}>{name}</code>
        <span className="l21-job">{KEY_JOBS[name]}</span>
      </div>
      {children}
    </div>
  );
}

/** One example entry of the allowlist: in the draft with a Remove, or struck through and flagged with a Restore. */
function EntryRow({ repo, kept, onToggle }: { repo: string; kept: boolean; onToggle: (repo: string) => void }): JSX.Element {
  return (
    <li className={`l21-row${kept ? "" : " is-removed"}`} data-repo={repo} data-kept={String(kept)}>
      <code>{repo}</code>
      {kept ? null : <span className="l21-flag">removed</span>}
      <button
        type="button"
        className="l21-btn"
        aria-label={`${kept ? "Remove" : "Restore"} ${repo} ${kept ? "from" : "to"} the draft`}
        onClick={() => onToggle(repo)}
      >
        {kept ? "Remove" : "Restore"}
      </button>
    </li>
  );
}

export interface DraftPanesProps {
  state: ConsoleState;
  onToggleEntry: (repo: string) => void;
  onLockdown: () => void;
}

export function DraftPanes({ state, onToggleEntry, onLockdown }: DraftPanesProps): JSX.Element {
  const draft = draftSettings(state);
  return (
    <>
      <div className="l21-panes">
        <KeyPane name="extraKnownMarketplaces">
          <pre className="l21-json">{JSON.stringify(draft.extraKnownMarketplaces, null, 2)}</pre>
        </KeyPane>
        <KeyPane name="enabledPlugins">
          <pre className="l21-json">{JSON.stringify(draft.enabledPlugins, null, 2)}</pre>
        </KeyPane>
        <KeyPane name="strictKnownMarketplaces" wide>
          <pre className="l21-json">{allowlistText(draft)}</pre>
          <ul className="l21-rows" role="list" aria-label="Allowlist entries">
            {EXAMPLE_REPOS.map((repo) => (
              <EntryRow key={repo} repo={repo} kept={state.draftAllow.includes(repo)} onToggle={onToggleEntry} />
            ))}
          </ul>
        </KeyPane>
      </div>
      <div className="l21-actions">
        <button type="button" className="l21-btn" onClick={onLockdown}>
          Total lockdown []
        </button>
      </div>
    </>
  );
}
