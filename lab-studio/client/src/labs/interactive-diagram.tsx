import { useReducer, useRef, type KeyboardEvent, type ReactNode } from "react";
import {
  bandHighlights,
  canStep,
  contribution,
  doubleCountFactor,
  formatAic,
  formatFactor,
  formatNano,
  nextFocusIndex,
  pipelineReducer,
  ROOT_FILTER,
  spanDepth,
  spanTreeReducer,
  stageFacts,
  stageForm,
  stepBadge,
  sumNanoAiu,
  type PipelineBand,
  type PipelineStage,
  type SpanSpec,
  type SpanTreeAction,
  type StageFact,
  type UnitSpec,
} from "./diagram-logic";
import { useSim } from "./kit";

/**
 * Interactive diagrams for the lab manuals. What is selected and what is summed is decided by
 * the pure functions in ./diagram-logic; these components only draw it. Every node is a real
 * button with aria-pressed, the inspector is a polite live region, and nothing here reads the
 * window or the document while rendering, so a step body can be server-rendered.
 */

/**
 * Arrow keys, Home and End move focus between the buttons of the group that holds it: the nodes,
 * the cost bands, the walk buttons, the two sums. A vertical group also answers Up and Down.
 * Enter and Space stay with the button, so the browser's own activation presses it.
 */
function groupKeyHandler(event: KeyboardEvent<HTMLElement>): void {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const target = event.target as HTMLElement;
  const group = target.closest<HTMLElement>("[data-diagram-group]");
  if (!group || !event.currentTarget.contains(group)) return;
  if (target.tagName !== "BUTTON") return;
  const buttons = Array.from(group.querySelectorAll<HTMLElement>("button"));
  const next = nextFocusIndex(
    buttons.indexOf(target),
    buttons.length,
    event.key,
    group.dataset.diagramGroup === "vertical",
  );
  if (next === null) return;
  event.preventDefault();
  buttons[next]?.focus();
}

/** A filled dot for the selected node and a ring for the rest: the state is a shape, not only a color. */
function Radio({ on }: { on: boolean }): JSX.Element {
  return (
    <span className="idg-radio" aria-hidden="true">
      {on ? "●" : "○"}
    </span>
  );
}

function Facts({ facts }: { facts: StageFact[] }): JSX.Element {
  return (
    <dl className="idg-facts">
      {facts.map((fact) => (
        <div key={fact.label} className={fact.selected ? "is-selected" : undefined}>
          <dt>
            {fact.label}
            {fact.selected ? " · selected band" : ""}
          </dt>
          <dd>{fact.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Inspector({
  id,
  children,
}: {
  id: string;
  children: ReactNode;
}): JSX.Element {
  return (
    <div
      className="idg-inspector"
      id={id}
      role="status"
      aria-live="polite"
      aria-atomic="true"
    >
      {children}
    </div>
  );
}

// ── Lab 25: the span tree and the 2× double count ────────────────────────────

export function SpanTreeDiagram({
  id,
  title,
  spans,
  unit,
  rule,
}: {
  id: string;
  title: string;
  spans: readonly SpanSpec[];
  unit: UnitSpec;
  /** The rule the diagram teaches. It stays visible under the diagram. */
  rule: ReactNode;
}): JSX.Element {
  const [state, dispatch] = useReducer(spanTreeReducer, {
    selected: null,
    mode: "root",
  });
  const { complete } = useSim();
  const explored = useRef({ span: false, sum: false });
  const act = (action: SpanTreeAction): void => {
    if (action.type === "select" && action.id !== state.selected && spans.some((span) => span.id === action.id)) {
      explored.current.span = true;
    }
    if (action.type === "mode" && action.mode !== state.mode) explored.current.sum = true;
    dispatch(action);
    if (explored.current.span && explored.current.sum) complete();
  };
  const inspectorId = `${id}-inspector`;
  const selectedSpan = spans.find((span) => span.id === state.selected);
  const unitSelected = state.selected === unit.id;
  const total = sumNanoAiu(spans, state.mode);
  const factor = doubleCountFactor(spans);
  const isTrueTotal = state.mode === "root";

  return (
    <figure className="idg" onKeyDown={groupKeyHandler}>
      <figcaption className="idg-head">
        <span>{title}</span>
        <span>select a span · arrow keys move between nodes</span>
      </figcaption>
      <div className="idg-body">
        <div
          role="group"
          aria-label="Spans in one turn and the cost unit"
          className="idg-tree"
          data-diagram-group="vertical"
        >
          <div className="idg-spans">
            {spans.map((span) => {
              const selected = state.selected === span.id;
              const counted = contribution(span, state.mode) !== null;
              return (
                <div
                  key={span.id}
                  className={`idg-row depth-${spanDepth(spans, span)}`}
                >
                  <button
                    type="button"
                    className={`idg-node idg-span${selected ? " is-selected" : ""}`}
                    aria-pressed={selected}
                    aria-controls={inspectorId}
                    data-diagram-node={span.id}
                    onClick={() => act({ type: "select", id: span.id })}
                  >
                    <Radio on={selected} />
                    <span className="idg-node-main">
                      <span className="idg-name">{span.spanName}</span>
                      <span className="idg-role">{span.role}</span>
                    </span>
                    <span className="idg-cost">{formatAic(span.nanoAiu)}</span>
                    <span
                      className={`idg-tag ${counted ? "is-counted" : "is-skipped"}`}
                    >
                      {counted ? "counted" : "filtered out"}
                    </span>
                  </button>
                </div>
              );
            })}
          </div>
          <div className="idg-unit-row">
            <button
              type="button"
              className={`idg-node idg-unit${unitSelected ? " is-selected" : ""}`}
              aria-pressed={unitSelected}
              aria-controls={inspectorId}
              data-diagram-node={unit.id}
              onClick={() => act({ type: "select", id: unit.id })}
            >
              <Radio on={unitSelected} />
              <span className="idg-node-main">
                <span className="idg-name">{unit.label}</span>
                <span className="idg-role">attribute · 1 AIC = 1e9 nano-AIU</span>
              </span>
            </button>
          </div>
        </div>

        <div
          role="group"
          aria-label="Sum the cost"
          className="idg-sum"
          data-diagram-group="horizontal"
        >
          <span className="idg-sum-title">Sum the cost</span>
          <div className="idg-seg">
            <button
              type="button"
              aria-pressed={state.mode === "root"}
              onClick={() => act({ type: "mode", mode: "root" })}
            >
              <Radio on={state.mode === "root"} /> Root only
            </button>
            <button
              type="button"
              aria-pressed={state.mode === "all"}
              onClick={() => act({ type: "mode", mode: "all" })}
            >
              <Radio on={state.mode === "all"} /> All spans
            </button>
          </div>
          <div className="idg-filter">
            {isTrueTotal ? (
              <>
                Filter: <code>{ROOT_FILTER}</code>
              </>
            ) : (
              <>Filter: none, so every span&apos;s usage is added</>
            )}
          </div>
          <div className="idg-total" role="status" aria-live="polite">
            <strong>{formatAic(total)}</strong>
            <span className={`idg-verdict ${isTrueTotal ? "is-ok" : "is-bad"}`}>
              {isTrueTotal
                ? "✓ the true total"
                : `✕ ${formatFactor(factor)} the true total: every chat span is counted twice`}
            </span>
          </div>
        </div>

        <Inspector id={inspectorId}>
          {selectedSpan ? (
            <>
              <div className="idg-inspector-title">{selectedSpan.spanName}</div>
              <dl className="idg-facts">
                <div>
                  <dt>What it is</dt>
                  <dd>{selectedSpan.summary}</dd>
                </div>
                <div>
                  <dt>Carries</dt>
                  <dd>
                    {formatAic(selectedSpan.nanoAiu)} (
                    {formatNano(selectedSpan.nanoAiu)} nano-AIU)
                  </dd>
                </div>
                <div>
                  <dt>In the sum</dt>
                  <dd>
                    {contribution(selectedSpan, state.mode) === null
                      ? "filtered out: the root-only filter leaves it out"
                      : "counted"}
                  </dd>
                </div>
              </dl>
            </>
          ) : unitSelected ? (
            <>
              <div className="idg-inspector-title">{unit.label}</div>
              <p>{unit.summary}</p>
            </>
          ) : (
            <p>
              Select a span or the unit to inspect it. Then switch the sum
              between root only and all spans to see the double count.
            </p>
          )}
        </Inspector>

        <div className="note warn idg-rule">{rule}</div>
      </div>
    </figure>
  );
}

// ── Lab 27: the five-stage pipeline and its cost bands ───────────────────────

export function PipelineDiagram({
  id,
  title,
  stages,
  bands,
  note,
}: {
  id: string;
  title: string;
  stages: readonly PipelineStage[];
  bands: readonly PipelineBand[];
  /** A line under the diagram, for names the picture shares with the lab. */
  note?: ReactNode;
}): JSX.Element {
  const [state, dispatch] = useReducer(pipelineReducer, {
    stage: null,
    band: null,
  });
  const inspectorId = `${id}-inspector`;
  const order = stages.map((stage) => stage.id);
  const index = state.stage === null ? null : order.indexOf(state.stage);
  const hits = bandHighlights(stages, state.band);
  const selectedStage = stages.find((stage) => stage.id === state.stage);
  const selectedBand = bands.find((band) => band.id === state.band);
  const step = (delta: 1 | -1): void => {
    if (canStep(order, state.stage, delta)) {
      dispatch({ type: "step", delta, order });
    }
  };

  return (
    <figure className="idg" onKeyDown={groupKeyHandler}>
      <figcaption className="idg-head">
        <span>{title}</span>
        <span>select a stage · arrow keys move between stages</span>
      </figcaption>
      <div className="idg-body">
        <div
          role="group"
          aria-label="Pipeline stages in order"
          data-diagram-group="vertical"
        >
          <ol className="idg-stages">
            {stages.map((stage, i) => {
              const selected = state.stage === stage.id;
              const hit = hits.includes(stage.id);
              const form =
                state.band === null ? null : stageForm(stage, state.band);
              const tag =
                state.band === null ? "" : hit && form ? form.name : "same";
              return (
                <li key={stage.id} className="idg-stage-item">
                  <button
                    type="button"
                    className={`idg-node idg-stage${selected ? " is-selected" : ""}${hit ? ` is-hit band-${state.band}` : ""}`}
                    aria-pressed={selected}
                    aria-controls={inspectorId}
                    data-diagram-node={stage.id}
                    onClick={() => dispatch({ type: "stage", id: stage.id })}
                  >
                    <Radio on={selected} />
                    <span className="idg-stage-num" aria-hidden="true">
                      {i + 1}
                    </span>
                    <span className="idg-node-main">
                      <span className="idg-name">{stage.label}</span>
                      <span className="idg-artifact">{stage.artifact}</span>
                    </span>
                    <span className="idg-stage-tag">{tag || "\u00a0"}</span>
                  </button>
                  {i < stages.length - 1 ? (
                    <span className="idg-arrow" aria-hidden="true">
                      ↓
                    </span>
                  ) : null}
                </li>
              );
            })}
          </ol>
        </div>

        <div
          role="group"
          aria-label="Cost band"
          className="idg-bands"
          data-diagram-group="horizontal"
        >
          {bands.map((band) => {
            const selected = state.band === band.id;
            return (
              <button
                key={band.id}
                type="button"
                className={`idg-node idg-band is-${band.id}${selected ? " is-selected" : ""}`}
                aria-pressed={selected}
                aria-controls={inspectorId}
                data-diagram-band={band.id}
                onClick={() => dispatch({ type: "band", id: band.id })}
              >
                <span className="idg-band-top">
                  <Radio on={selected} />
                  <span className="idg-band-label">{band.label}</span>
                </span>
                <span className="idg-band-scope">
                  {band.tiers} · {band.scope}
                </span>
              </button>
            );
          })}
        </div>
        <p className="idg-legend">
          AIC means AI credits. Pick a cost band to see what changes.
        </p>

        <div
          role="group"
          aria-label="Walk the stages"
          className="idg-stepper"
          data-diagram-group="horizontal"
        >
          <button
            type="button"
            className="idg-step"
            aria-disabled={!canStep(order, state.stage, -1)}
            onClick={() => step(-1)}
          >
            ← Previous
          </button>
          <span className="idg-badge">{stepBadge(index, order.length)}</span>
          <button
            type="button"
            className="idg-step"
            aria-disabled={!canStep(order, state.stage, 1)}
            onClick={() => step(1)}
          >
            Next →
          </button>
        </div>

        <Inspector id={inspectorId}>
          {selectedStage ? (
            <>
              <div className="idg-inspector-title">
                {index === null ? "" : `Stage ${index + 1}: `}
                {selectedStage.label}
              </div>
              <Facts facts={stageFacts(selectedStage, state.band, bands)} />
            </>
          ) : selectedBand ? (
            <>
              <div className="idg-inspector-title">
                {selectedBand.label} · {selectedBand.tiers}
              </div>
              <p>{selectedBand.detail}</p>
              <p>
                Stages that change in this band:{" "}
                {stages
                  .filter((stage) => hits.includes(stage.id))
                  .map((stage) => stage.label)
                  .join(" and ")}
                .
              </p>
            </>
          ) : (
            <p>
              Select a stage, or press Next, to see what it does.
            </p>
          )}
        </Inspector>

        {note ? <p className="idg-note">{note}</p> : null}
      </div>
    </figure>
  );
}
