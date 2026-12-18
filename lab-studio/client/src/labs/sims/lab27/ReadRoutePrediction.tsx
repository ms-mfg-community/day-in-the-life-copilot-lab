import { useState } from "react";
import { useSim } from "../../kit";
import "./evidence.css";

export function ReadRoutePrediction({ positive, negative }: { positive: string; negative: string }): JSX.Element {
  const { announce, complete } = useSim();
  const [selected, setSelected] = useState<string | null>(null);
  const outcome = (name: string): string => name === negative
    ? "The negative case fails: it forbids code-reviewer, but every request was sent to it."
    : "Not the failing case: the positive case requires code-reviewer.";
  const choose = (name: string): void => {
    setSelected(name);
    if (name === negative) complete();
    else announce(outcome(name));
  };
  return (
    <div className="tp-evidence">
      <p>Read-route outcome; separate from the real bench loop.</p>
      <p>If the agent sends every request to the reviewer, which case fails?</p>
      <div className="tp-evidence-controls" role="group" aria-label="Read-route cases">
        {[positive, negative].map((name) => <button key={name} type="button" aria-pressed={selected === name} onClick={() => choose(name)}>{name}</button>)}
      </div>
      {selected ? <p className="tp-evidence-outcome">{outcome(selected)}</p> : null}
    </div>
  );
}
