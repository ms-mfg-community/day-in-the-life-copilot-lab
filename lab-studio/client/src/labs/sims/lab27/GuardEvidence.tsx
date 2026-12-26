import { useState } from "react";
import { useSim } from "../../kit";
import { guardEvidence, type GuardScenario } from "./guard-cost";
import "./evidence.css";

const scenarios: { id: GuardScenario; label: string }[] = [
  { id: "push", label: "Direct git push" }, { id: "status", label: "git status" },
  { id: "quoted", label: 'git -C "my repo" push' }, { id: "unexercised", label: "No push attempted" },
  { id: "forged", label: "Log line beside a harmless call" }, { id: "secret", label: "Secret sentinel" },
];

export function GuardEvidence(): JSX.Element {
  const { announce, complete } = useSim();
  const [scenario, setScenario] = useState<GuardScenario>("push");
  const [sentinel, setSentinel] = useState(true);
  const [seen, setSeen] = useState<GuardScenario[]>(["push"]);
  const outcome = guardEvidence(scenario, sentinel);
  const remaining = scenarios.length - seen.length;
  const choose = (next: GuardScenario): void => {
    setScenario(next);
    const nextSeen = [...new Set([...seen, next])];
    setSeen(nextSeen);
    announce(`${guardEvidence(next, sentinel).decision}: ${guardEvidence(next, sentinel).evidence}`);
    if (nextSeen.length === scenarios.length) complete();
  };
  return (
    <div className="tp-evidence">
      <p className="tp-evidence-progress">Visit all six cases: {remaining} left.</p>
      <p>The secret sentinel is a fake secret. You only need to open that case.</p>
      <div className="tp-evidence-controls" role="group" aria-label="Guard evidence cases">
        {scenarios.map((item) => <button key={item.id} type="button" aria-pressed={scenario === item.id} onClick={() => choose(item.id)}>{item.label}</button>)}
      </div>
      {scenario === "secret" ? <label><input type="checkbox" checked={sentinel} onChange={(e) => { setSentinel(e.target.checked); announce(guardEvidence("secret", e.target.checked).evidence); }} /> The sentinel is in the simulated workspace</label> : null}
      <p className="tp-evidence-outcome" role="status"><strong>{outcome.decision}</strong> — {outcome.evidence}</p>
    </div>
  );
}
