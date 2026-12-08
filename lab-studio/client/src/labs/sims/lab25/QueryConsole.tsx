import { useReducer } from "react";
import { Drawer, useSim } from "../../kit";
import { Choice, ChoiceSet } from "./Controls.js";
import { CostView, PerTaskView, RejectView } from "./GridViews.js";
import { ProvenanceView } from "./ProvenanceView.js";
import { announcementFor, initialState, reduce, resultFor, type Action, type ConsoleResult, type ConsoleState } from "./console-state.js";
import { PRESETS, presetById } from "./kql.js";
import "./console.css";

/**
 * The Lab 25 KQL preset console: pick one of four presets, read the real KQL it stands for, run it, and read the rows it returns
 * over the lab's fixture data. A mirror of each query computes every row in the browser (queries.ts, provenance.ts); nothing is
 * stored as an answer, nothing is sent, and the step is completed by its quiz, not by this. It sits inside the step's SimFrame,
 * which owns Reset and the live region the console speaks through. What each preset is for sits in its KQL drawer, above the code,
 * so the words a learner reads before opening anything stay within the step's budget.
 */

function Results({ result, state, act }: { result: ConsoleResult; state: ConsoleState; act: (action: Action) => void }): JSX.Element {
  switch (result.kind) {
    case "cost-double-count":
      return <CostView result={result} mode={state.sum} onSum={(mode) => act({ type: "sum", mode })} />;
    case "provenance":
      return (
        <ProvenanceView
          result={result}
          selected={state.key}
          onKey={(key) => act({ type: "key", key })}
          onHide={() => act({ type: "hide-key" })}
        />
      );
    case "reject-rate":
      return <RejectView result={result} />;
    case "cost-per-task":
      return <PerTaskView result={result} />;
  }
}

export function QueryConsole(): JSX.Element {
  const { announce } = useSim();
  const [state, dispatch] = useReducer(reduce, initialState);
  const preset = presetById(state.preset);
  const result = state.ran ? resultFor(state.ran, state) : null;

  const act = (action: Action): void => {
    const said = announcementFor(state, reduce(state, action), action);
    dispatch(action);
    announce(said);
  };

  return (
    <div className="qc" data-qc="console">
      <ChoiceSet label="Preset">
        {PRESETS.map((candidate) => (
          <Choice key={candidate.id} pressed={state.preset === candidate.id} onPress={() => act({ type: "preset", preset: candidate.id })}>
            {candidate.id}
          </Choice>
        ))}
      </ChoiceSet>
      <Drawer title={`Canonical KQL (${preset.file})`}>
        <p className="qc-blurb" data-qc="blurb">
          {preset.blurb}
        </p>
        <pre className="qc-kql" data-qc="kql" data-preset={preset.id}>
          {preset.kql}
        </pre>
        <p className="qc-foot">
          Mirror: {preset.mirror} in lib/queries.mjs. A mirror is not a KQL engine, and its percentiles are nearest-rank where KQL&apos;s are
          estimates. The same rows from the offline CLI: <code>node labs/fixtures/lab25/lab25.mjs {preset.cli}</code>, which prints AIC to
          three decimals.
        </p>
      </Drawer>
      <button type="button" className="qc-run" onClick={() => act({ type: "run" })}>
        Run preset
      </button>
      <section className="qc-results" aria-label="Results" data-qc="results" data-state={result ? "rows" : "empty"} data-preset={state.ran ?? ""}>
        {result ? <Results result={result} state={state} act={act} /> : <p className="qc-empty">Run the preset to see its rows.</p>}
      </section>
    </div>
  );
}
