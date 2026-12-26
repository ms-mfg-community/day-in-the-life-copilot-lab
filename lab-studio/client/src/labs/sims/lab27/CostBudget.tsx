import { useState } from "react";
import { useSim } from "../../kit";
import { costBudget } from "./guard-cost";
import "./evidence.css";

const CASES = ["5", "2", "double", "empty"];

export function CostBudget(): JSX.Element {
  const { announce, complete } = useSim();
  const [ceiling, setCeiling] = useState(5);
  const [double, setDouble] = useState(false);
  const [empty, setEmpty] = useState(false);
  const [seen, setSeen] = useState<string[]>(["5"]);
  const value = costBudget(ceiling, double, empty);
  const remaining = CASES.filter((key) => !seen.includes(key)).length;
  const choose = (next: number, twice = false, mock = false, id = String(next)): void => {
    setCeiling(next); setDouble(twice); setEmpty(mock);
    const nextSeen = [...new Set([...seen, id])];
    setSeen(nextSeen);
    const result = costBudget(next, twice, mock);
    announce(mock ? "An empty mock records no usage, so it cannot be priced." : `${result.total} ${result.status}${twice ? " — double count" : ""}`);
    if (CASES.every((key) => nextSeen.includes(key))) complete();
  };
  return (
    <div className="tp-evidence">
      <p>This made-up run of three tries used 2.93 AIC.</p>
      <p className="tp-evidence-progress">Try all four cases: {remaining} left.</p>
      <div className="tp-evidence-controls" role="group" aria-label="Cost budget cases">
        <button type="button" aria-pressed={ceiling === 5 && !double && !empty} onClick={() => choose(5)}>5 AIC budget</button>
        <button type="button" aria-pressed={ceiling === 2 && !double && !empty} onClick={() => choose(2)}>2 AIC budget</button>
        <button type="button" aria-pressed={double} onClick={() => choose(5, true, false, "double")}>Add per-call amounts</button>
        <button type="button" aria-pressed={empty} onClick={() => choose(5, false, true, "empty")}>Empty mock</button>
      </div>
      <p className="tp-evidence-outcome" role="status"><strong>{value.total === null ? value.status : `${value.total.toFixed(2)} ${value.status}`}</strong>{double ? " — double count (2×): the root already includes the calls" : ""}</p>
      {empty ? <p>An empty mock records no usage, so it cannot be priced. That means unknown, not zero.</p> : null}
      <p>If a model does the grading, its credits are counted separately.</p>
    </div>
  );
}
