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
 */

const COUNTED_MARK: Readonly<Record<ContributionLine["Counted"], { mark: string; label: string }>> = {
  all: { mark: "✓", label: "counted" },
  some: { mark: "◐", label: "partly counted" },
  none: { mark: "–", label: "not counted" },
};

function Breakdown({ summed }: { summed: CostResult["contribution"] }): JSX.Element {
  return (
    <table className="qc-grid qc-breakdown" data-qc="breakdown" aria-label="The rows a dashboard sums, by span name">
      <thead>
        <tr>
          <th scope="col">Span</th>
          <th scope="col">baseline rows, AIC</th>
          <th scope="col">after rows, AIC</th>
        </tr>
      </thead>
      <tbody>
        {summed.Lines.map((line) => (
          <tr key={line.SpanName} data-span={line.SpanName} data-counted={line.Counted}>
            <th scope="row">
              <span className="qc-mark" role="img" aria-label={COUNTED_MARK[line.Counted].label}>
                {COUNTED_MARK[line.Counted].mark}
              </span>{" "}
              <span className="qc-struck">{line.SpanName}</span>
            </th>
            {line.ByWindow.map((cell) => (
              <td key={cell.Window} data-window={cell.Window}>
                <span className="qc-n">{cell.Rows}</span>{" "}
                <span className="qc-aic">{formatAic(cell.Aic)}</span>
              </td>
            ))}
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr data-qc="summed">
          <th scope="row">Summed</th>
          {summed.Totals.map((total) => (
            <td key={total.Window} data-window={total.Window}>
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
      <table className="qc-grid" data-qc="grid" aria-label="Root-only and all-spans AIC per window">
        <thead>
          <tr>
            <th scope="col">Window</th>
            <th scope="col">Root only</th>
            <th scope="col">All spans</th>
            <th scope="col">Overcount</th>
          </tr>
        </thead>
        <tbody>
          {result.rows.map((row) => (
            <tr key={row.Window} data-window={row.Window}>
              <th scope="row">{row.Window}</th>
              <td data-col="root">{formatAic(row.RootOnlyAiu)}</td>
              <td data-col="all">{formatAic(row.AllSpansAiu)}</td>
              <td data-col="overcount">{formatOvercount(row.Overcount)}</td>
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
      <table className="qc-grid" data-qc="grid" aria-label="Reject rate per gate per window">
        <thead>
          <tr>
            <th scope="col">Window</th>
            <th scope="col">Gate</th>
            <th scope="col">Decisions (n)</th>
            <th scope="col">Rejects</th>
            <th scope="col">Rate</th>
          </tr>
        </thead>
        <tbody>
          {result.rows.map((row) => (
            <tr key={`${row.Window}/${row.Gate}`} data-window={row.Window} data-gate={row.Gate} data-focus={row.Gate === "review-qa"}>
              <th scope="row">{row.Window}</th>
              <td>{row.Gate}</td>
              <td data-col="decisions">{row.Decisions}</td>
              <td data-col="rejects">{row.Rejects}</td>
              <td data-col="rate">{formatRate(row.RejectRate)}</td>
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
      <table className="qc-grid" data-qc="grid" aria-label="AIC per task per window">
        <thead>
          <tr>
            <th scope="col">Window</th>
            <th scope="col">Tasks</th>
            <th scope="col">p50</th>
            <th scope="col">p95</th>
            <th scope="col">Max</th>
          </tr>
        </thead>
        <tbody>
          {result.rows.map((row) => (
            <tr key={row.Window} data-window={row.Window}>
              <th scope="row">{row.Window}</th>
              <td data-col="tasks">{row.Tasks}</td>
              <td data-col="p50">{formatAic(row.P50Aiu)}</td>
              <td data-col="p95">{formatAic(row.P95Aiu)}</td>
              <td data-col="max">{formatAic(row.MaxAiu)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="qc-why">Root spans only, summed per task. p95 is the high end of the cost per task.</p>
    </div>
  );
}
