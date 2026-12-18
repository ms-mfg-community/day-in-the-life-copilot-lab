import { useState } from "react";
import { Drawer, useSim } from "../../kit";
import { ADOPTION_RULE, RECORDING, signed } from "./recording";
import "./evidence.css";

export function CompareRecording(): JSX.Element {
  const { announce, complete } = useSim();
  const [selected, setSelected] = useState(0);
  const [seen, setSeen] = useState([0]);
  const current = RECORDING[selected] ?? RECORDING[0]!;
  const choose = (index: number): void => {
    setSelected(index);
    const next = [...new Set([...seen, index])];
    setSeen(next);
    announce(RECORDING[index]?.adoption ?? "");
    if (next.length === RECORDING.length) complete();
  };
  return (
    <div className="tp-evidence">
      <p>Frozen live recording, K = 5. Read it free; do not treat a synthetic replay as a benchmark.</p>
      <div className="tp-evidence-controls" role="group" aria-label="Frozen comparisons">
        {["Models", "Agents", "Skills"].map((label, index) => <button key={label} type="button" aria-pressed={selected === index} onClick={() => choose(index)}>{label}</button>)}
      </div>
      <table><thead><tr><th>Variant</th><th>pass@K</th><th>pass^K</th><th>AIC/trial</th><th>AIC/pass</th></tr></thead>
        <tbody>{current.variants.map((variant) => <tr key={variant.variant}><td>{variant.variant}</td><td>{variant.passAtK.toFixed(2)}</td><td>{variant.passPowK.toFixed(2)}</td><td>{variant.meanRootOnlyAicPerTrial.toFixed(2)}</td><td>{variant.aicPerPassingTrial.toFixed(2)}</td></tr>)}</tbody>
      </table>
      <Drawer title="Variant detail: pass rate, wall time and turns"><ul>{current.variants.map((variant) => <li key={variant.variant}>{variant.variant}: pass rate {(variant.passRate * 100).toFixed(0)}%; wall {variant.meanWallTimeMs.toFixed(1)} ms; turns {variant.meanTurns.toFixed(2)}.</li>)}</ul></Drawer>
      <p>Delta: pass rate {signed(current.deltas.passRate)}, pass^K {signed(current.deltas.passPowK)}, AIC/trial {signed(current.deltas.meanRootOnlyAicPerTrial)}, AIC/pass {signed(current.deltas.aicPerPassingTrial)}.</p>
      <p><strong>{current.adoption}</strong></p>
      <p><strong>Adoption rule:</strong> {ADOPTION_RULE}.</p>
    </div>
  );
}
