import type { ReactNode } from "react";
import "./record-sources.css";

/**
 * Step 2's reference drawer: what each of the four Log Analytics tables holds and where it comes from, how the records are keyed,
 * and, as children, the guards a query needs. All of it sits in one wrapper the stylesheet answers to, because the manual is about
 * 190 px wide at 390 px and about 104 px of that is inside a drawer, while a plain table of four unbreakable names is 338 px wide
 * whatever the column is, and it used to push the whole manual sideways. In a narrow container the table stacks into cards, and a
 * long key breaks at its slashes, or anywhere, rather than overflow.
 *
 * The table roles are written out, as GridViews.tsx writes them: a table whose display changes loses its meaning in some browsers,
 * and a learner with a screen reader meets the same rows and columns at every width.
 */

const COLUMNS = ["Table", "Source", "What it answers"] as const;

interface RecordSource {
  readonly table: string;
  readonly source: ReactNode;
  readonly answers: string;
}

/** The four tables, in the order the lab lists them. The dwell row says p50 because the shipped stage-dwell.kql returns the median only. */
const SOURCES: readonly RecordSource[] = [
  { table: "CopilotSpans_CL", source: "Copilot OTel exporter", answers: "Root-only AIC per task, model usage, tool error rates" },
  { table: "SdlcStageEvents_CL", source: <code>stage-events/*.jsonl</code>, answers: "Stage transitions, rework counts, artifact blob SHAs" },
  {
    table: "SdlcStepLog_CL",
    source: (
      <>
        Spec Kit <code>log.jsonl</code>
      </>
    ),
    answers: "Dwell time per step attempt (p50)",
  },
  { table: "SdlcApprovals_CL", source: "Authentic PR reviews/comments", answers: "True QA reject rate and spec-scope escalations" },
];

export function RecordSources({ children }: { children?: ReactNode }): JSX.Element {
  return (
    <div className="qref" data-qref="reference">
      <p>
        Spans measure activity and cost, not SDLC outcomes. Lab 25 ingests four custom Log Analytics tables. Spans, stage events and
        approvals carry the shared <code>correlation_key</code> (
        <code>
          &lt;feature&gt;/<wbr />
          &lt;stage&gt;/<wbr />
          &lt;task&gt;/<wbr />
          &lt;run&gt;
        </code>
        ); the step log carries only its <code>RunId</code>. The provenance query is a union grouped by that key, not a four-way join.
      </p>
      <table className="qref-grid" role="table" aria-label="The four record sources" data-qref="sources">
        <thead role="rowgroup">
          <tr role="row">
            {COLUMNS.map((column) => (
              <th key={column} scope="col" role="columnheader">
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody role="rowgroup">
          {SOURCES.map((entry) => (
            <tr key={entry.table} role="row">
              <th scope="row" role="rowheader">
                <code>{entry.table}</code>
              </th>
              <td role="cell" data-label={COLUMNS[1]}>
                {entry.source}
              </td>
              <td role="cell" data-label={COLUMNS[2]}>
                {entry.answers}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {children}
    </div>
  );
}
