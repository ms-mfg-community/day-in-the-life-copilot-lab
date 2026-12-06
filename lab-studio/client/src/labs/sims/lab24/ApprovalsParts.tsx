import type { ApprovalsAction, ApprovalsState } from "./approvals-state";
import { viewOf, type ApprovalsView, type GroupView, type RowView } from "./approvals-view";
import { CASEY_APPROVED_REVIEW_ID, DANA_MARKER_ID } from "./fixture-approvals";

/**
 * What the approvals timeline draws: the rule it teaches, the three buttons, the two groups of rows, and what is on file. Each is a plain
 * function of the view in ./approvals-view, which decides everything. A row shows only what GitHub says about it, as text with nothing in it
 * to edit, and keeps the marker body in its own closed drawer; every verdict is a word beside a mark, so colour is never the only signal.
 * Nothing here reads the window or the document while rendering.
 */

type Act = (action: ApprovalsAction) => void;

/** A row of the timeline: GitHub's metadata, the marker body apart from it, and, once asked, why it counted or did not. */
function Row({ row }: { row: RowView }): JSX.Element {
  const verdict = row.verdict;
  return (
    <li className={verdict ? `apv-row is-${verdict.tone}` : "apv-row"} data-apv-item={row.id}>
      <div className="apv-meta" role="group" aria-label="GitHub metadata, read-only">
        <span aria-hidden="true">🔒</span>
        <strong className="apv-author">{row.author}</strong>
        <span className="apv-kind">{row.kind}</span>
        {row.state === undefined ? null : <span className="apv-state">{row.state}</span>}
        <time className="apv-time" dateTime={row.at}>
          {row.at}
        </time>
      </div>
      <details className="l24-more apv-marker">
        <summary>Marker body</summary>
        <pre className="l24-pre" data-apv="body">
          {row.body}
        </pre>
      </details>
      {verdict === undefined ? null : (
        <p className="apv-verdict" data-apv="verdict">
          <span className={`l24-tag is-${verdict.tone}`}>
            <span aria-hidden="true">{verdict.tone === "ok" ? "✓" : "✕"} </span>
            {verdict.tag}
          </span>
          {verdict.text === "" ? null : <> {verdict.text}</>}
        </p>
      )}
    </li>
  );
}

function Group({ group }: { group: GroupView }): JSX.Element {
  return (
    <div className="apv-group" data-apv-group={group.heading}>
      <p className="apv-heading" role="heading" aria-level={3}>
        {group.heading}
      </p>
      <ol className="apv-rows" aria-label={`${group.heading}, oldest first`}>
        {group.rows.map((row) => (
          <Row key={row.id} row={row} />
        ))}
      </ol>
    </div>
  );
}

/** What is on file: nothing until the seed is counted, then the counter's own summary and the records themselves. */
function OnFile({ view }: { view: ApprovalsView }): JSX.Element {
  const summary = view.summary;
  if (!summary) {
    return (
      <div className="l24-result" data-apv="on-file">
        <p className="apv-figures">
          Records of record: <strong data-apv="records">{view.recordsOnFile}</strong>
        </p>
      </div>
    );
  }
  return (
    <div className="l24-result is-ok" data-apv="on-file">
      <p className="apv-figures">
        <span className="l24-tag">✓ Records of record:</span> <strong data-apv="records">{summary.records}</strong> ·{" "}
        <span data-apv="invalid">{summary.invalid} invalid</span> · approve/reject/escalated{" "}
        <span data-apv="counts">
          {summary.approve}/{summary.reject}/{summary.escalated}
        </span>{" "}
        · round <span data-apv="round">{summary.round}</span>
      </p>
      <details className="l24-more apv-more">
        <summary>Records on file</summary>
        <ol className="apv-records" data-apv="list">
          {view.records.map((record, at) => (
            <li key={at}>
              <code>{record.gate}</code> {record.verdict}, {record.approver}, {record.source}
            </li>
          ))}
        </ol>
      </details>
    </div>
  );
}

/** The whole timeline for one state: the rule, the three buttons, the two groups, and what is on file. */
export function ApprovalsBody({ state, act }: { state: ApprovalsState; act: Act }): JSX.Element {
  const view = viewOf(state);
  return (
    <div className="l24 apv" role="group" aria-label="Approvals timeline">
      <p className="apv-rule">
        GitHub sets the author, state and time. A marker counts only if its author is the approver it names and the gate&apos;s owner, and a
        review&apos;s state agrees with its verdict. The same decision posted twice counts once.
      </p>
      <div className="l24-actions" role="group" aria-label="Try the two attempts, then count">
        <button type="button" className="l24-btn" onClick={() => act({ type: "try", id: DANA_MARKER_ID })}>
          Try Dana&apos;s marker
        </button>
        <button type="button" className="l24-btn" onClick={() => act({ type: "try", id: CASEY_APPROVED_REVIEW_ID })}>
          Try Casey&apos;s APPROVED review
        </button>
        <button type="button" className="l24-btn l24-primary" onClick={() => act({ type: "count" })}>
          Count the complete seed
        </button>
      </div>
      {view.groups.map((group) => (
        <Group key={group.heading} group={group} />
      ))}
      <OnFile view={view} />
    </div>
  );
}
