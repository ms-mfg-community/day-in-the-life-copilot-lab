import { useId } from "react";
import { Drawer } from "../../kit";
import { ARTIFACTS } from "./fixture-qa";
import { SIBLING_FILES, STATE_FILE } from "./fixture";
import { viewOf, type RunnerState } from "./runner";
import { diffRows, stateText, type QaView } from "./run-state";

/**
 * What the run produced and what it changed: the artifact of the last command (or the QA verdict once QA has run), the diff
 * of the fields the lab asks the learner to watch, the virtual state.json itself, and the two sentences the lab insists on.
 * Everything is text, so no state depends on colour or on seeing the page.
 */

/** The result of the last action: what it did in words, and what changed in state.json, field by field. */
export function ResultBox({ state }: { state: RunnerState }): JSX.Element | null {
  const titleId = useId();
  if (state.seq === 0) return null;
  const rows = diffRows(state.previous, viewOf(state));
  return (
    <section className="wfr-result" aria-labelledby={titleId}>
      <h3 id={titleId}>state.json after “{state.lastAction}”</h3>
      <p>{state.notice}</p>
      <ul className="wfr-diff">
        {rows.map((row) => (
          <li key={row.field} className={row.changed ? "wfr-changed" : "wfr-same"}>
            <code>{row.field}:</code>{" "}
            {row.changed ? (
              <>
                {row.before} → <strong>{row.after}</strong>
              </>
            ) : (
              row.after
            )}{" "}
            <span className="wfr-delta">{row.changed ? "changed" : "unchanged"}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** What a command step before QA wrote: a few lines of its sample artifact. */
export function ArtifactPanel({ stepId }: { stepId: string }): JSX.Element | null {
  const artifact = ARTIFACTS[stepId];
  if (!artifact) return null;
  return (
    <section className="wfr-artifact" aria-label={`Sample artifact from ${stepId}`}>
      <h3>
        Sample artifact from <code>{stepId}</code>
      </h3>
      <p className="wfr-label">
        <code>{artifact.file}</code> · illustrative
      </p>
      <pre className="wfr-pre">{artifact.rows.join("\n")}</pre>
    </section>
  );
}

/**
 * The QA slot before the first click, when there is no run and no report: it says so, so the first comparison (QA evidence beside
 * the run's position) has a baseline, and it says where to compare again. Plain text, no code spans, so it reads the same as markup
 * and as the page's text.
 */
export function QaPending(): JSX.Element {
  return (
    <section className="wfr-qa" aria-label="QA verdict">
      <p>No QA evidence or run position recorded yet; epic is next. Compare again at review-qa.</p>
    </section>
  );
}

/** The verdict QA wrote. It changes only when QA runs again after the work outside the run, never by itself. */
export function QaPanel({ qa }: { qa: QaView }): JSX.Element {
  const { counts, routing } = qa;
  const blocker = qa.criteria.find((criterion) => criterion.result === "unmet" || criterion.result === "unverified");
  return (
    <section className="wfr-qa" aria-label="QA verdict">
      <h3>
        <code>qa-review.md</code> · QA run {qa.run}
      </h3>
      <p className="wfr-label">
        <code>{qa.file}</code> · illustrative sample from the qa-review template
      </p>
      <p>
        <strong>Verdict: {qa.verdict}</strong> · Met {counts.met} · Partial {counts.partial} · Unmet {counts.unmet}{" "}
        · Unverified {counts.unverified}
      </p>
      {blocker ? (
        <p className="wfr-lead">
          <code>{blocker.ref}</code> <strong>{blocker.result}</strong> — {blocker.evidence}.
        </p>
      ) : (
        <p className="wfr-lead">
          All {qa.criteria.length} criteria met: <code>FR-002</code> and <code>FR-003</code> passed in{" "}
          <code>EnrollmentCapPolicyTests.cs</code>.
        </p>
      )}
      {qa.stale ? (
        <p className="wfr-stale">The fix is in, but this file still describes the old work. Refresh QA.</p>
      ) : null}
      <Drawer title="Full QA evidence and routing">
        <ul className="wfr-criteria">
          {qa.criteria.map((criterion) => (
            <li key={criterion.ref}>
              <code>{criterion.ref}</code> {criterion.text}: <strong>{criterion.result}</strong> — {criterion.evidence}
            </li>
          ))}
        </ul>
        {routing ? (
          <p>
            Returns to <code>{routing.returnsTo}</code> ({routing.classification}): {routing.whatChanges}. Run{" "}
            <code>{routing.rerun}</code> again; here, Refresh QA is that simulated rerun. The run itself does not rewind.
          </p>
        ) : null}
      </Drawer>
    </section>
  );
}

/** The virtual state.json, and a closed disclosure for the files a run keeps beside it. */
export function StateBox({ state }: { state: RunnerState }): JSX.Element {
  const text = stateText(state);
  return (
    <section className="wfr-state" aria-label="Virtual state.json">
      <h3>
        <code>{STATE_FILE}</code>
      </h3>
      {text === null ? (
        <p>Not created yet: the first step writes it.</p>
      ) : (
        <Drawer title="Full virtual state.json">
          <p className="wfr-label">Virtual and abridged: step_results lists only the gates.</p>
          <pre className="wfr-pre" data-wfr="state-json">
            {text}
          </pre>
        </Drawer>
      )}
      <Drawer title="The run's other files">
        <ul>
          {SIBLING_FILES.map((sibling) => (
            <li key={sibling.file}>
              <code>{sibling.file}</code>: {sibling.what}
            </li>
          ))}
        </ul>
      </Drawer>
    </section>
  );
}

/** The two things the lab says a learner must not take from a local gate (labs/lab23.md sections 23.5 and 23.6). */
export function RequiredLines(): JSX.Element {
  return (
    <ul className="wfr-rules">
      <li>A changed spec or scope needs review elsewhere before resuming.</li>
      <li>A local gate records a choice, not an identity.</li>
    </ul>
  );
}
