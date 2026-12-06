import { Choice, ChoiceSet } from "./Controls.js";
import {
  explainSum,
  formatAic,
  formatOvercount,
  formatRate,
  qaLine,
  type CostResult,
  type PerTaskResult,
  type RejectResult,
} from "./console-state.js";
import type { ContributionLine, SumMode } from "./queries.js";

/**
 * The grids for the three presets that return a table: what each query returned, and under the cost grid the switch that changes
 * which rows a dashboard sums. They render a result that console-state.ts computed from the fixture's rows and decide nothing.
 *
 * A grid is a table, and at the width of a narrow column the stylesheet stacks each row into a card whose cells carry their column's
 * name (`data-label`). Changing a table's display drops its meaning in some browsers, so the table roles are written out: a learner
 * with a screen reader meets the same rows and columns at every width.
 */

const COUNTED_MARK: Readonly<Record<ContributionLine["Counted"], { mark: string; label: string }>> = {
  all: { mark: "✓", label: "counted" },
  some: { mark: "◐", label: "partly counted" },
  none: { mark: "–", label: "not counted" },
};

function Head({ columns }: { columns: readonly string[] }): JSX.Element {
  return (
    <thead role="rowgroup">
      <tr role="row">
        {columns.map((column) => (
          <th key={column} scope="col" role="columnheader">
            {column}
          </th>
        ))}
      </tr>
    </thead>
  );
}

function Breakdown({ summed }: { summed: CostResult["contribution"] }): JSX.Element {
  return (
    <table className="qc-grid qc-breakdown" role="table" data-qc="breakdown" aria-label="The rows a dashboard sums, by span name">
      <Head columns={["Span", "baseline rows, AIC", "after rows, AIC"]} />
      <tbody role="rowgroup">
        {summed.Lines.map((line) => (
          <tr key={line.SpanName} role="row" data-span={line.SpanName} data-counted={line.Counted}>
            <th scope="row" role="rowheader">
              <span className="qc-mark" role="img" aria-label={COUNTED_MARK[line.Counted].label}>
                {COUNTED_MARK[line.Counted].mark}
              </span>{" "}
              <span className="qc-struck">{line.SpanName}</span>
            </th>
            {line.ByWindow.map((cell) => (
              <td key={cell.Window} role="cell" data-window={cell.Window} data-label={`${cell.Window} rows, AIC`}>
                <span className="qc-n">{cell.Rows}</span>{" "}
                <span className="qc-aic">{formatAic(cell.Aic)}</span>
              </td>
            ))}
          </tr>
        ))}
      </tbody>
      <tfoot role="rowgroup">
        <tr role="row" data-qc="summed">
          <th scope="row" role="rowheader">
            Summed
          </th>
          {summed.Totals.map((total) => (
            <td key={total.Window} role="cell" data-window={total.Window} data-label={`${total.Window} rows, AIC`}>
              <span className="qc-n">
                {total.Rows} of {total.OfRows}
              </span>{" "}
              <span className="qc-aic">{formatAic(total.Aic)}</span>
            </td>
          ))}
        </tr>
      </tfoot>
    </table>
  );
}

export function CostView({ result, mode, onSum }: { result: CostResult; mode: SumMode; onSum: (mode: SumMode) => void }): JSX.Element {
  return (
    <div className="qc-view" data-qc-view="cost-double-count">
      <h3 className="qc-h">cost-double-count, in AIC</h3>
      <table className="qc-grid" role="table" data-qc="grid" aria-label="Root-only and all-spans AIC per window">
        <Head columns={["Window", "Root only", "All spans", "Overcount"]} />
        <tbody role="rowgroup">
          {result.rows.map((row) => (
            <tr key={row.Window} role="row" data-window={row.Window}>
              <th scope="row" role="rowheader">
                {row.Window}
              </th>
              <td role="cell" data-col="root" data-label="Root only">
                {formatAic(row.RootOnlyAiu)}
              </td>
              <td role="cell" data-col="all" data-label="All spans">
                {formatAic(row.AllSpansAiu)}
              </td>
              <td role="cell" data-col="overcount" data-label="Overcount">
                {formatOvercount(row.Overcount)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <ChoiceSet label="A dashboard that sums">
        <Choice pressed={mode === "root"} onPress={() => onSum("root")}>
          Root only
        </Choice>
        <Choice pressed={mode === "all"} onPress={() => onSum("all")}>
          All spans
        </Choice>
      </ChoiceSet>
      <Breakdown summed={result.contribution} />
      <p className="qc-why" data-qc="why">
        {explainSum(result.contribution)}
      </p>
    </div>
  );
}

export function RejectView({ result }: { result: RejectResult }): JSX.Element {
  return (
    <div className="qc-view" data-qc-view="reject-rate">
      <h3 className="qc-h">reject-rate</h3>
      <table className="qc-grid" role="table" data-qc="grid" aria-label="Reject rate per gate per window">
        <Head columns={["Window", "Gate", "Decisions (n)", "Rejects", "Rate"]} />
        <tbody role="rowgroup">
          {result.rows.map((row) => (
            <tr key={`${row.Window}/${row.Gate}`} role="row" data-window={row.Window} data-gate={row.Gate} data-focus={row.Gate === "review-qa"}>
              <th scope="row" role="rowheader">
                {row.Window}
              </th>
              <td role="cell" data-label="Gate">
                {row.Gate}
              </td>
              <td role="cell" data-col="decisions" data-label="Decisions (n)">
                {row.Decisions}
              </td>
              <td role="cell" data-col="rejects" data-label="Rejects">
                {row.Rejects}
              </td>
              <td role="cell" data-col="rate" data-label="Rate">
                {formatRate(row.RejectRate)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="qc-why" data-qc="qa-line">
        {qaLine(result)}
      </p>
    </div>
  );
}

export function PerTaskView({ result }: { result: PerTaskResult }): JSX.Element {
  return (
    <div className="qc-view" data-qc-view="cost-per-task">
      <h3 className="qc-h">cost-per-task, in AIC</h3>
      <table className="qc-grid" role="table" data-qc="grid" aria-label="AIC per task per window">
        <Head columns={["Window", "Tasks", "p50", "p95", "Max"]} />
        <tbody role="rowgroup">
          {result.rows.map((row) => (
            <tr key={row.Window} role="row" data-window={row.Window}>
              <th scope="row" role="rowheader">
                {row.Window}
              </th>
              <td role="cell" data-col="tasks" data-label="Tasks">
                {row.Tasks}
              </td>
              <td role="cell" data-col="p50" data-label="p50">
                {formatAic(row.P50Aiu)}
              </td>
              <td role="cell" data-col="p95" data-label="p95">
                {formatAic(row.P95Aiu)}
              </td>
              <td role="cell" data-col="max" data-label="Max">
                {formatAic(row.MaxAiu)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="qc-why">Root spans only, summed per task. p95 is the high end of the cost per task.</p>
    </div>
  );
}
