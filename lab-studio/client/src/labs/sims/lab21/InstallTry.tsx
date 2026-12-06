import { useId } from "react";
import { INSTALL_SOURCES } from "./fixture-policy";
import { appliedSummary, type ConsoleState, type Decision } from "./policy";
import "./lab21-base.css";
import "./lab21-console.css";

/**
 * Try install: pick a marketplace source and see it allowed or refused by the policy that was PUBLISHED. The verdict is a word and a
 * glyph as well as a colour, and an install is recorded only when it is allowed.
 */

const blurbOf = (repo: string): string => INSTALL_SOURCES.find((source) => source.repo === repo)?.blurb ?? "";

function Result({ attempt }: { attempt: Decision }): JSX.Element {
  const allowed = attempt.verdict === "allowed";
  return (
    <div className="l21-result" data-verdict={attempt.verdict} data-reason={attempt.reason}>
      <p>
        <strong className="l21-verdict">{allowed ? "✓ Allowed" : "✗ Refused"}</strong> <code>{attempt.source}</code> (
        {blurbOf(attempt.source)})
      </p>
      <p>{attempt.detail}</p>
      <p>{allowed ? "Simulated install recorded." : "No install recorded."}</p>
    </div>
  );
}

export interface InstallTryProps {
  state: ConsoleState;
  onPick: (repo: string) => void;
  onTry: () => void;
}

export function InstallTry({ state, onPick, onTry }: InstallTryProps): JSX.Element {
  const selectId = useId();
  return (
    <div className="l21-stack">
      <h3>4 · Install attempt</h3>
      <p>
        Judged by what you published: <strong>{appliedSummary(state)}</strong>. Never by the draft.
      </p>
      <div className="l21-field">
        <label htmlFor={selectId}>Marketplace source</label>
        <select id={selectId} className="l21-select" value={state.trySource} onChange={(event) => onPick(event.target.value)}>
          {INSTALL_SOURCES.map((source) => (
            <option key={source.repo} value={source.repo}>
              {source.repo}
            </option>
          ))}
        </select>
      </div>
      <div className="l21-actions">
        <button type="button" className="l21-btn is-primary" onClick={onTry}>
          Try install
        </button>
      </div>
      {state.attempt ? <Result attempt={state.attempt} /> : null}
      <div className="l21-installs">
        <p>
          <strong>Simulated installs since the last publish:</strong> {state.installs.length === 0 ? "none yet" : state.installs.length}
        </p>
        {state.installs.length > 0 ? (
          <ul role="list" aria-label="Simulated installs">
            {state.installs.map((repo, index) => (
              <li key={`${repo}-${index}`}>
                <code>{repo}</code>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </div>
  );
}
