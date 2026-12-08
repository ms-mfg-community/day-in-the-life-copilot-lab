import { useState } from "react";
import { Drawer, useSim } from "../../kit";
import {
  dryRun,
  errorLines,
  initialPreflight,
  jsonLine,
  missingFor,
  recovered,
  summaryLine,
  toggleQa,
  type KindRow,
  type PreflightState,
} from "./preflight";
import "./lab21-base.css";
import "./lab21-preflight.css";

/**
 * The bundle preflight in the browser: the manifest's entrypoints as named rows, and the installer's own output under them. The
 * learner removes the QA entrypoint to watch `ok=false` name the missing file, restores it to see `ok=true`, and that recovery
 * completes the step. The check proves one thing, that the files the manifest names were found, and the page says so.
 *
 * This file is not `Preflight.tsx` because preflight.ts (its pure logic) sits beside it: on a case-insensitive file system
 * (Windows, macOS) the import `./Preflight` would resolve to `preflight.ts` before it ever found a `.tsx`.
 */

/** The mark beside a found file: a drawn tick, not a typed character, so it is a picture with the name "found" and not another word. */
function Tick(): JSX.Element {
  return (
    <svg className="l21-tick" role="img" aria-label="found" viewBox="0 0 12 12" focusable="false">
      <path d="M2 6.5 5 9.5 10 3" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function KindRowView({ row }: { row: KindRow }): JSX.Element {
  return (
    <li className="l21-kind" data-kind={row.kind}>
      <div className="l21-kind-head">
        <strong>{row.kind}</strong>
        <span className="l21-count">{row.declared === 0 ? "empty (none declared)" : `${row.found} of ${row.declared} found`}</span>
      </div>
      {row.entries.length > 0 ? (
        <ul className="l21-entries" role="list">
          {row.entries.map((entry) => (
            <li key={entry.path} data-found={String(entry.found)}>
              <code>{entry.path}</code>
              <span className="l21-state" data-found={String(entry.found)}>
                {entry.found ? <Tick /> : "✗ missing"}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}

/** The summary and error lines, as the script prints them: the words ok=true and ok=false carry the result, the tint only echoes it. */
function Output({ printed, ok }: { printed: readonly string[]; ok: boolean }): JSX.Element {
  return (
    <pre className="l21-out" role="group" data-ok={String(ok)} aria-label="Installer output">
      {printed.map((line, index) => (
        <span key={line} data-tone={index > 0 || !ok ? "bad" : "ok"}>
          {index < printed.length - 1 ? `${line}\n` : line}
        </span>
      ))}
    </pre>
  );
}

export function PreflightPanel({ onInteract }: { onInteract?: () => void } = {}): JSX.Element {
  const { announce, complete, completed } = useSim();
  const [state, setState] = useState<PreflightState>(initialPreflight);
  const result = dryRun(missingFor(state));

  const toggle = (): void => {
    const next = toggleQa(state);
    const after = dryRun(missingFor(next));
    setState(next);
    onInteract?.();
    announce(after.ok ? `${summaryLine(after)}. Every entrypoint was found.` : `${summaryLine(after)}. ${after.errors.join(" ")}`);
    if (recovered(next)) complete();
  };

  return (
    <div className="l21-sim" data-sim="preflight">
      <h3>Preflight</h3>
      <div className="l21-actions">
        <button type="button" className="l21-btn is-primary" onClick={toggle}>
          {state.qaRemoved ? "Restore the QA agent file" : "Delete the QA agent file"}
        </button>
      </div>
      <ul className="l21-kinds" role="list" aria-label="Manifest result">
        {result.rows.map((row) => (
          <KindRowView key={row.kind} row={row} />
        ))}
      </ul>
      <Output printed={[summaryLine(result), ...errorLines(result)]} ok={result.ok} />
      <p className="l21-proves" data-ok={String(result.ok)}>
        {result.ok ? (
          <>
            <strong>What ok=true proves:</strong> the dry-run found the files the manifest names. It does not install, publish or sign anything, and does not prove how an agent behaves.
          </>
        ) : (
          <>
            <strong>What ok=false proves:</strong> a manifest entrypoint is missing on disk. The dry-run only checks file presence; it does not install, publish, sign or test how an agent behaves.
          </>
        )}
      </p>
      {completed ? (
        <p className="l21-exit">
          <strong>Exit check:</strong> what did each check establish? What&apos;s untested?
        </p>
      ) : null}
      <Drawer title="The JSON line the script also prints">
        <pre className="l21-json">{jsonLine(result)}</pre>
      </Drawer>
    </div>
  );
}
