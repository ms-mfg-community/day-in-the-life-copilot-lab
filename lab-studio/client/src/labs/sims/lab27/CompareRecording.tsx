import { useState } from "react";
import { Drawer, useSim } from "../../kit";
import { ADOPTION_RULE, RECORDING, REPEATS, modelCounts, modelVerdict, signed, type RecordedVariant } from "./recording";
import "./evidence.css";

function VariantRow({ variant, models }: { variant: RecordedVariant; models: boolean }): JSX.Element {
  const counts = models ? modelCounts(variant) : null;
  return <tr><td>{variant.variant}</td><td>{variant.passAtK.toFixed(2)}</td><td>{variant.passPowK.toFixed(2)}{counts ? ` (${counts.allPassP0}/${counts.p0} p0)` : ""}</td><td>{variant.meanRootOnlyAicPerTrial.toFixed(2)}</td><td>{variant.aicPerPassingTrial.toFixed(2)}</td><td>{counts ? `${counts.passing}/${counts.trials}` : `${(variant.passRate * 100).toFixed(0)}%`}</td></tr>;
}

export function CompareRecording(): JSX.Element {
  const { announce, complete } = useSim();
  const [selected, setSelected] = useState(0);
  const [seen, setSeen] = useState([0]);
  const [choice, setChoice] = useState<"stay" | "switch" | null>(null);
  const [revealed, setRevealed] = useState(false);
  const current = RECORDING[selected] ?? RECORDING[0]!;
  const models = selected === 0;
  const remaining = RECORDING.length - seen.length + (revealed ? 0 : 1);
  const choose = (index: number): void => {
    setSelected(index);
    const next = [...new Set([...seen, index])];
    setSeen(next);
    announce(index === 0 ? (revealed ? modelVerdict() : "Models: choose an adoption decision before the verdict.") : (RECORDING[index]?.adoption ?? ""));
    if (next.length === RECORDING.length && revealed) complete();
  };
  const showVerdict = (): void => {
    if (!choice) return;
    setRevealed(true);
    announce(modelVerdict());
    if (seen.length === RECORDING.length) complete();
  };
  const skill = current.variants;
  return (
    <div className="tp-evidence">
      <p>K = {REPEATS}; frozen, free.</p>
      <p className="tp-evidence-progress">Finish: visit all tabs and choose a model: {remaining} left.</p>
      <div className="tp-evidence-controls" role="group" aria-label="Frozen comparisons">
        {["Models", "Agents", "Skills"].map((label, index) => <button key={label} type="button" aria-pressed={selected === index} onClick={() => choose(index)}>{label}</button>)}
      </div>
      <p>Pass rate: passing trials out of all trials. Any-pass (pass@K): a case counts if at least one of its K repeats passed. All-pass (pass^K): a case counts if all K repeats passed. p0: the must-not-regress priority.</p>
      <table><thead><tr><th>Variant</th><th>pass@K</th><th>pass^K</th><th>AIC/trial</th><th>AIC/pass</th><th>Pass rate</th></tr></thead>
        <tbody>{current.variants.map((variant) => <VariantRow key={variant.variant} variant={variant} models={models} />)}</tbody>
      </table>
      <Drawer title="Deltas, wall time, turns"><p>Delta: pass rate {signed(current.deltas.passRate)}, pass^K {signed(current.deltas.passPowK)}, AIC/trial {signed(current.deltas.meanRootOnlyAicPerTrial)}, AIC/pass {signed(current.deltas.aicPerPassingTrial)}.</p><ul>{current.variants.map((variant) => <li key={variant.variant}>{variant.variant}: wall {variant.meanWallTimeMs.toFixed(1)} ms; turns {variant.meanTurns.toFixed(2)}.</li>)}</ul></Drawer>
      <p><strong>Adoption rule:</strong> {ADOPTION_RULE}.</p>
      {models ? <>
        <fieldset className="tp-evidence-choice"><legend>Which model?</legend>
          <label><input type="radio" name="model-decision" value="stay" checked={choice === "stay"} onChange={() => setChoice("stay")} /> Stay on claude-haiku-4.5</label>
          <label><input type="radio" name="model-decision" value="switch" checked={choice === "switch"} onChange={() => setChoice("switch")} /> Switch to claude-sonnet-5</label>
        </fieldset>
        <button type="button" disabled={!choice} onClick={showVerdict}>Show verdict</button>
        {revealed ? <p className="tp-evidence-outcome"><strong>{modelVerdict()}</strong> {choice === "stay" ? "Matches the recording." : "Your choice: switch. The recording supports staying."}</p> : null}
      </> : <p><strong>{current.adoption}</strong></p>}
      {selected === 2 ? <><p>Costs more per trial ({skill[1]!.meanRootOnlyAicPerTrial.toFixed(2)} vs {skill[0]!.meanRootOnlyAicPerTrial.toFixed(2)} AIC); costs less per passing trial ({skill[1]!.aicPerPassingTrial.toFixed(2)} vs {skill[0]!.aicPerPassingTrial.toFixed(2)} AIC).</p><p>The rule uses mean root-only AIC per trial, not per passing trial. Skills pass^K is overall; the negative is p1.</p></> : null}
    </div>
  );
}
