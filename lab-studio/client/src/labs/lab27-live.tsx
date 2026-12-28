import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import type { VallyEstimate } from "../types";
import { Drawer } from "./kit";
import { MODEL_JOBS, type Model } from "./sims/lab27/recording";

function estimateSize(estimate: VallyEstimate): string {
  const models = estimate.variants !== undefined
    ? `${estimate.variants} variants${estimate.models !== estimate.variants ? ` (${estimate.models} model runs)` : ""}`
    : `${estimate.models} models`;
  return `${estimate.stimuli} stimuli × ${estimate.runs} runs × ${models} = ${estimate.trials} trials; judge passes: ${estimate.judgePasses}`;
}

/** The eval behind the results in step 5. Unlike the file from step 2, it brings everything that a real try needs. */
export const liveCommand = (runs: number, model: string): string =>
  `vally eval -e evals/comparisons/t4-models/eval.yaml --runs ${runs} --model ${model}`;

/** What one try of each job used when we recorded it. */
const recordedAic = (model: Model): string => MODEL_JOBS.reduce((sum, job) => sum + job[model].aic, 0).toFixed(0);

/** Only the learner's own machine may spend credits. The hosted site refuses a paid run, so the section is not shown there. */
export function liveEvalsVisible(health: { hosted?: boolean; liveEvalsAvailable?: boolean }): boolean {
  return health.liveEvalsAvailable === true && health.hosted !== true;
}

export function LiveEvals(): JSX.Element | null {
  const [available, setAvailable] = useState(false);
  const [previewed, setPreviewed] = useState<{ line: string; budget: number; estimate: VallyEstimate } | null>(null);
  const [message, setMessage] = useState("");
  const [run, setRun] = useState<{ line: string; running: boolean; message: string } | null>(null);
  const [runs, setRuns] = useState(1);
  const [budget, setBudget] = useState(15);
  const [model, setModel] = useState("claude-haiku-5.5");
  const revision = useRef(0);
  useEffect(() => { void api.health().then((health) => setAvailable(liveEvalsVisible(health))).catch(() => setAvailable(false)); }, []);
  const command = liveCommand(runs, model);
  const estimate = previewed?.line === command && previewed.budget === budget ? previewed.estimate : null;
  const clearPreview = (): void => {
    revision.current += 1;
    setPreviewed(null);
    setMessage("");
  };
  const preview = (): void => {
    if (run?.running) return;
    clearPreview();
    setRun(null);
    const request = revision.current;
    void api.terminal(command, "shell").then((result) => {
      if (request !== revision.current) return;
      if (result.estimate) setPreviewed({ line: command, budget, estimate: result.estimate });
      setMessage(result.blocks.map((block) => block.text).join("\n"));
    }).catch((error: unknown) => { if (request === revision.current) setMessage(String(error)); });
  };
  const confirm = (): void => {
    if (!available || !previewed || !estimate || run?.running || !Number.isFinite(budget) || budget <= 0) return;
    const { line, budget: previewBudget } = previewed;
    clearPreview();
    setRun({ line, running: true, message: "Live run in progress; the budget is checked after the run." });
    void api.terminal(line, "shell", { confirmLive: true, maxAic: previewBudget }).then((result) => {
      setRun({ line, running: false, message: result.blocks.map((block) => block.text).join("\n") });
    }).catch((error: unknown) => setRun({ line, running: false, message: String(error) }));
  };
  if (!available) return null;
  return (
    <Drawer title="Extra: run the three jobs live (uses credits)">
      <p>
        Our Haiku was version 4.5. Does the newer one do better? This gives the same three jobs to the model you choose,
        with your own Copilot account. When we recorded them, one try of each job used about {recordedAic("haiku")} AIC
        with Haiku and {recordedAic("sonnet")} with Sonnet. Select Preview live cost to see how many tries it will be.
        Nothing starts until you confirm.
      </p>
      <label>Runs <input type="number" min="1" max="10" value={runs} onChange={(e) => { clearPreview(); setRuns(Number(e.target.value)); }} /></label>{" "}
      <label>Model <select value={model} onChange={(e) => { clearPreview(); setModel(e.target.value); }}><option>claude-haiku-5.5</option><option>claude-sonnet-5</option></select></label>{" "}
      <label>Agent AIC budget (checked after the run; it does not stop spending) <input type="number" min="0.01" step="0.01" value={budget} onChange={(e) => { clearPreview(); setBudget(Number(e.target.value)); }} /></label>
      <button type="button" disabled={run?.running || !Number.isInteger(runs) || runs < 1 || runs > 10 || !Number.isFinite(budget) || budget <= 0} onClick={preview}>Preview live cost</button>
      {estimate ? <p>{estimateSize(estimate)}. Agent AIC budget: {budget}. Judge usage is separate.</p> : null}
      <button type="button" disabled={run?.running || !estimate || !Number.isFinite(budget) || budget <= 0} onClick={confirm}>Confirm live opt-in</button>
      <p>Judge usage is separate; a mock eval with an LLM judge still bills.</p>
      {message ? <p role="status">{message}</p> : null}
      {run ? <><p>Run: <code>{run.line}</code></p><p role="status">{run.message}</p></> : null}
    </Drawer>
  );
}
