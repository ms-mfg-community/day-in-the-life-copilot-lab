import { useId } from "react";
import { Drawer } from "../../kit";
import type { BoardAction } from "./board-state.js";
import type { BoardFixture } from "./board.js";
import { encodedLine, type BoardView, type Choice, type InspectorView, type RowView, type TodoItem } from "./board-view.js";

/**
 * The parts the Lab 26 board is drawn from. Each one only renders the data it is given and calls `act` with the action a choice or
 * row carries: there is no decision in here. Every piece of text that came from a fixture (a title, a label, a pull request's title,
 * a workflow's name) is rendered as a React text child, which the browser shows as text and never reads as markup. Nothing in this
 * folder builds HTML from a string, because that is exactly what escapeHtml exists to make safe, and the lesson is that the board
 * does not need to.
 */

export type Act = (action: BoardAction) => void;

/** The mode badge and the three facts that say where the board came from. */
export function Source({ view }: { view: BoardView }): JSX.Element {
  const facts: readonly [string, string][] = [
    ["sourceRepo", view.source.sourceRepo],
    ["capturedAt", view.source.capturedAt],
    ["schemaVersion", view.source.schemaVersion],
  ];
  return (
    <header className="brd-source">
      <p className="brd-mode" data-brd="mode">
        {view.mode}
      </p>
      <dl className="brd-facts">
        {facts.map(([name, value]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd data-brd={name}>{value}</dd>
          </div>
        ))}
      </dl>
    </header>
  );
}

function ToggleGroup({ name, choices, act }: { name: string; choices: readonly Choice[]; act: Act }): JSX.Element {
  const labelId = useId();
  return (
    <div className="brd-group">
      <span className="brd-label" id={labelId}>
        {name}
      </span>
      <div className="brd-choices" role="group" aria-labelledby={labelId}>
        {choices.map((choice) => (
          <button
            key={choice.id}
            type="button"
            className="brd-choice"
            aria-pressed={choice.pressed}
            onClick={() => act(choice.action)}
          >
            {choice.text}
          </button>
        ))}
      </div>
    </div>
  );
}

export function Controls({ view, act }: { view: BoardView; act: Act }): JSX.Element {
  return (
    <div className="brd-controls">
      <ToggleGroup name="Fixture" choices={view.fixtures} act={act} />
      <ToggleGroup name="State" choices={view.states} act={act} />
      <ToggleGroup name="Label" choices={view.labels} act={act} />
    </div>
  );
}

/** The escaping inspector: one untrusted title, raw and encoded, both shown as text, with what the fixture says about the issue. */
function Inspector({ inspector }: { inspector: InspectorView }): JSX.Element {
  const { synthetic } = inspector;
  const bare = synthetic.pullRequests.length === 0 && synthetic.checks.length === 0;
  const changedLabels = inspector.labels.filter((label) => label.kinds.length > 0);
  const plainLabels = inspector.labels.filter((label) => label.kinds.length === 0);
  return (
    <section className="brd-inspector" data-brd="inspector" aria-label={`Escaping inspector for #${inspector.number}`}>
      <h3 className="brd-h">Escaping inspector · #{inspector.number}</h3>
      <p className="brd-k">Raw title</p>
      <pre className="brd-code" data-brd="raw">
        {inspector.title.raw}
      </pre>
      <p className="brd-k">After escapeHtml()</p>
      <pre className="brd-code" data-brd="encoded">
        {inspector.title.encoded}
      </pre>
      <p className="brd-small" data-brd="encoded-line">
        {encodedLine(inspector.title)}
      </p>
      {changedLabels.map((label, at) => (
        <p className="brd-small" key={`${at}:${label.raw}`} data-brd="label">
          Label <span className="brd-text">{label.raw}</span> → <span className="brd-text">{label.encoded}</span>
        </p>
      ))}
      {plainLabels.length > 0 ? (
        <p className="brd-small" data-brd="labels-unchanged">
          Labels <span className="brd-text">{plainLabels.map((label) => label.raw).join(", ")}</span>: unchanged by escapeHtml()
        </p>
      ) : null}
      {inspector.dependsOn.length > 0 ? (
        <p className="brd-small" data-brd="depends-on">
          Depends on{" "}
          {inspector.dependsOn.map((dependency) => `#${dependency.number} (${dependency.state ?? "not on this board"})`).join(", ")}
        </p>
      ) : null}
      <p className="brd-k">Synthetic details, invented for teaching</p>
      {bare ? <p className="brd-small">No linked pull request or check in the fixture.</p> : null}
      {synthetic.pullRequests.map((pr, at) => (
        <p className="brd-small" key={`${at}:${pr.number}`}>
          Linked PR #{pr.number} {pr.state}: <span className="brd-text">{pr.title}</span>
        </p>
      ))}
      {synthetic.checks.map((check, at) => (
        <p className="brd-small" key={`${at}:${check.name}`}>
          Check <span className="brd-text">{check.name}</span>: {check.conclusion}
        </p>
      ))}
    </section>
  );
}

function Row({ row, view, act }: { row: RowView; view: BoardView; act: Act }): JSX.Element {
  return (
    <li
      className={`brd-row brd-${row.tone}${row.inspected ? " is-inspected" : ""}`}
      data-brd-row={row.number}
      data-tone={row.tone}
    >
      <span className="brd-num">#{row.number}</span>
      <p className="brd-title" data-brd="title">
        {row.title}
      </p>
      <div className="brd-meta">
        <span className="brd-status" data-brd="status">
          {row.status}
        </span>
        <button
          type="button"
          className="brd-inspect"
          aria-pressed={row.inspected}
          aria-label={`Inspect #${row.number}`}
          onClick={() => act(row.action)}
        >
          Inspect
        </button>
      </div>
      {row.inspected && view.inspector ? <Inspector inspector={view.inspector} /> : null}
    </li>
  );
}

export function RowList({ view, act }: { view: BoardView; act: Act }): JSX.Element {
  if (view.rows.length === 0) {
    return (
      <p className="brd-empty" data-brd="empty">
        No issue matches this filter.
      </p>
    );
  }
  return (
    <ul className="brd-rows" role="list" aria-label="Issues on the board" data-brd="rows">
      {view.rows.map((row) => (
        <Row key={row.number} row={row} view={view} act={act} />
      ))}
    </ul>
  );
}

/** What is left to do. The words change with the state, not only the mark, so no state rests on a glyph or a colour. */
export function Todo({ items }: { items: readonly TodoItem[] }): JSX.Element {
  return (
    <div className="brd-todo" data-brd="todo">
      <span className="brd-label">To finish this step</span>
      <ul role="list">
        {items.map((item) => (
          <li key={item.text} data-done={item.done}>
            <span aria-hidden="true">{item.done ? "✓" : "○"}</span> {item.text}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** What the fixture says about itself, closed by default: the epic it belongs to, its own note, and its synthetic workflow runs. */
export function FixtureDetails({ board }: { board: BoardFixture }): JSX.Element {
  const { epic, recentRuns } = board;
  return (
    <Drawer title="Fixture: epic, note, synthetic runs">
      {epic ? (
        <p>
          Epic #{epic.number}: <span className="brd-text">{epic.title}</span> ({epic.state}; labels{" "}
          <span className="brd-text">{epic.labels.join(", ")}</span>)
        </p>
      ) : null}
      <p>
        Fixture note: <span className="brd-text">{board.note}</span>
      </p>
      {recentRuns && recentRuns.length > 0 ? (
        <>
          <p className="brd-k">Recent workflow runs, synthetic</p>
          <ul>
            {recentRuns.map((run) => (
              <li key={`${run.workflow}${run.createdAt}`}>
                <span className="brd-text">{run.workflow}</span> — {run.status} / {run.conclusion} — {run.createdAt}
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </Drawer>
  );
}
