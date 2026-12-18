import { useState } from "react";
import { useSim } from "../../kit";
import { costBudget } from "./guard-cost";
import "./evidence.css";

export function CostBudget(): JSX.Element {
  const { announce, complete } = useSim();
  const [ceiling, setCeiling] = useState(5);
  const [double, setDouble] = useState(false);
  const [empty, setEmpty] = useState(false);
  const [seen, setSeen] = useState<string[]>(["5"]);
  const value = costBudget(ceiling, double, empty);
  const choose = (next: number, twice = false, mock = false, id = String(next)): void => {
    setCeiling(next); setDouble(twice); setEmpty(mock);
    const nextSeen = [...new Set([...seen, id])];
    setSeen(nextSeen);
    const result = costBudget(next, twice, mock);
    announce(`${result.total ?? "UNKNOWN"} ${result.status}${twice ? " — double count" : ""}`);
    if (["5", "2", "double", "empty"].every((key) => nextSeen.includes(key))) complete();
  };
  return (
    <div className="tp-evidence">
      <p>Price the synthetic 2.93 AIC fixture. A root already totals its calls; never add both.</p>
      <div className="tp-evidence-controls" role="group" aria-label="Cost budget cases">
        <button type="button" aria-pressed={ceiling === 5 && !double && !empty} onClick={() => choose(5)}>5 AIC ceiling</button>
        <button type="button" aria-pressed={ceiling === 2 && !double && !empty} onClick={() => choose(2)}>2 AIC ceiling</button>
        <button type="button" aria-pressed={double} onClick={() => choose(5, true, false, "double")}>Add per-call amounts</button>
        <button type="button" aria-pressed={empty} onClick={() => choose(5, false, true, "empty")}>Empty mock</button>
      </div>
      <p className="tp-evidence-outcome" role="status"><strong>{value.total?.toFixed(2) ?? "UNKNOWN"} {value.status}</strong>{double ? " — double count (2×)" : ""}</p>
      <p>Judge usage is outside agent root-only AIC.</p>
    </div>
  );
}
