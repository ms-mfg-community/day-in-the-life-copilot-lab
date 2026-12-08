import type { ApprovalsAction, ApprovalsState } from "./approvals-state";
import { viewOf, type ApprovalsView, type GroupView, type RowView } from "./approvals-view";
import { CASEY_APPROVED_REVIEW_ID, CASEY_REJECT_REVIEW_ID, DANA_MARKER_ID } from "./fixture-approvals";

/**
 * What the approvals timeline draws: the rule it teaches (with a line on what to read in a Marker body until the seed is counted, then
 * folded into a closed disclosure, because by then it has been used), the earlier gate approvals folded into a disclosure, the three PR #42
 * QA-gate rows with each Try button beside its own row, and the Count trigger beside the tally on file, with the word "seed" defined next
 * to it. Each is a plain function of the view in ./approvals-view, which decides everything. A row shows only what GitHub says about it, as
 * text with nothing in it to edit, and keeps the marker body in its own closed drawer; every verdict is a word beside a mark, so colour is
 * never the only signal. Nothing here reads the window or the document while rendering.
 */

type Act = (action: ApprovalsAction) => void;

const QA_ROW_IDS = new Set<number>([DANA_MARKER_ID, CASEY_APPROVED_REVIEW_ID, CASEY_REJECT_REVIEW_ID]);

const TRY_LABELS: Readonly<Record<number, string>> = {
  [DANA_MARKER_ID]: "Try Dana's marker",
  [CASEY_APPROVED_REVIEW_ID]: "Try Casey's APPROVED review",
};

/** A row of the timeline: GitHub's metadata, the marker body (and optional Try button) apart from it, and its verdict. */
function Row({ row, act }: { row: RowView; act: Act }): JSX.Element {
  const verdict = row.verdict;
  const tryLabel = TRY_LABELS[row.id];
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
      <div className="apv-row-tools">
        <details className="l24-more apv-marker">
          <summary>Marker body</summary>
          <pre className="l24-pre" data-apv="body">
            {row.body}
          </pre>
        </details>
        {tryLabel === undefined ? null : (
          <button type="button" className="l24-btn apv-try" onClick={() => act({ type: "try", id: row.id })}>
            {tryLabel}
          </button>
        )}
      </div>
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

function Group({ group, act, label }: { group: GroupView; act: Act; label?: string }): JSX.Element {
  return (
    <div className="apv-group" data-apv-group={group.heading}>
      <p className="apv-heading" role="heading" aria-level={3}>
        {label ?? group.heading}
      </p>
      <ol className="apv-rows" aria-label={`${group.heading}, oldest first`}>
        {group.rows.map((row) => (
          <Row key={row.id} row={row} act={act} />
        ))}
      </ol>
    </div>
  );
}

/** The Count trigger right beside what is on file, so clicking Count updates the tally in view without scrolling. */
function OnFile({ view, act }: { view: ApprovalsView; act: Act }): JSX.Element {
  const summary = view.summary;
  const trigger = (
    <div className="l24-actions">
      <button type="button" className="l24-btn l24-primary" onClick={() => act({ type: "count" })}>
        Count the complete seed
      </button>
      <span className="l24-soft" data-apv="seed">
        Seed: the supplied timeline.
      </span>
    </div>
  );
  if (!summary) {
    return (
      <div className="l24-result" data-apv="on-file">
        {trigger}
        <p className="apv-figures">
          Records of record: <strong data-apv="records">{view.recordsOnFile}</strong>
        </p>
      </div>
    );
  }
  return (
    <div className="l24-result is-ok" data-apv="on-file">
      {trigger}
      <p className="apv-figures">
        <span className="l24-tag">✓ Records of record:</span> <strong data-apv="records">{summary.records}</strong> ·{" "}
        <span data-apv="invalid">{summary.invalid} invalid</span> · approve/reject/escalated{" "}
        <span data-apv="counts">
          {summary.approve}/{summary.reject}/{summary.escalated}
        </span>{" "}
        · round <span data-apv="round">{summary.round}</span>
      </p>
      <p className="apv-qa-link" data-apv="qa-decision">
        Record 5 (<code>casey-qa</code>, <code>CHANGES_REQUESTED</code>) is the one valid QA rejection.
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

/** The whole timeline for one state: the rule, earlier non-QA approvals in a disclosure, the three QA rows, and Count + tally. */
export function ApprovalsBody({ state, act }: { state: ApprovalsState; act: Act }): JSX.Element {
  const view = viewOf(state);
  const earlierGroups: GroupView[] = view.groups
    .map((group) => ({ heading: group.heading, rows: group.rows.filter((row) => !QA_ROW_IDS.has(row.id)) }))
    .filter((group) => group.rows.length > 0);
  const qaGroup: GroupView = {
    heading: "PR #42",
    rows: view.groups.flatMap((group) => group.rows).filter((row) => QA_ROW_IDS.has(row.id)),
  };
  const earlierCount = earlierGroups.reduce((sum, group) => sum + group.rows.length, 0);
  const rule = (
    <p className="apv-rule">
      GitHub sets author, state and time. A marker counts only when author matches approver and gate&apos;s owner (casey-qa for QA), and review state
      matches verdict (reviews only). Repeats count once.
    </p>
  );
  return (
    <div className="l24 apv" role="group" aria-label="Approvals timeline">
      {state.counted ? (
        <details className="l24-more apv-rule-fold" data-apv="rule-fold">
          <summary>Counting rule</summary>
          {rule}
        </details>
      ) : (
        <>
          {rule}
          <p className="apv-hint" data-apv="hint">
            In Marker body, find the claimed approver and verdict.
          </p>
        </>
      )}
      <details className="l24-more apv-earlier" data-apv="earlier">
        <summary>Earlier approvals: Issue #101 &amp; PR #42 ({earlierCount})</summary>
        <div className="apv-earlier-body">
          {earlierGroups.map((group) => (
            <Group key={group.heading} group={group} act={act} />
          ))}
        </div>
      </details>
      <Group group={qaGroup} act={act} label="PR #42 · review-qa" />
      <OnFile view={view} act={act} />
    </div>
  );
}
