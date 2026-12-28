import { useState } from "react";
import { Drawer, useSim } from "../../kit";
import { ADOPTION_RULE, MODEL_JOBS, RECORDING, REPEATS, signed, type Model, type RecordedComparison } from "./recording";
import "./evidence.css";

const NAMES: Record<Model, string> = { haiku: "claude-haiku-4.5", sonnet: "claude-sonnet-5" };
const TABS = [
  { label: "Models", question: "Which of these jobs can the cheaper model do just as well?", detail: `Each cell shows passes out of ${REPEATS}, then credits per try.` },
  { label: "Agents", question: "Does the code-reviewer agent improve Haiku's reviews?", detail: `A separate test on Haiku, with the agent and without it: ${REPEATS} saved tries of each case.` },
  { label: "Skills", question: "Does the dotnet-testing skill improve the unit tests Haiku writes?", detail: `A separate test on Haiku, with the skill and without it: ${REPEATS} saved tries of each case.` },
];

function JobPicks({ picks, onPick }: { picks: Record<string, Model>; onPick: (stimulus: string, model: Model) => void }): JSX.Element {
  return (
    <table><thead><tr><th>Job</th><th>{NAMES.haiku}</th><th>{NAMES.sonnet}</th><th>Your pick</th></tr></thead>
      <tbody>{MODEL_JOBS.map((job) => <tr key={job.stimulus}>
        <td>{job.label}</td>
        {(["haiku", "sonnet"] as const).map((model) => <td key={model}>{job[model].passed}/{REPEATS}, {job[model].aic.toFixed(2)} AIC</td>)}
        <td><select aria-label={`Your pick: ${job.label}`} value={picks[job.stimulus] ?? ""} onChange={(event) => onPick(job.stimulus, event.target.value as Model)}>
          <option value="" disabled>Choose</option><option value="haiku">Haiku</option><option value="sonnet">Sonnet</option>
        </select></td>
      </tr>)}</tbody>
    </table>
  );
}

function RuleAndMetrics({ comparison: { variants, deltas } }: { comparison: RecordedComparison }): JSX.Element {
  return (
    <Drawer title="Rule and metrics">
      <p>Decision rule: {ADOPTION_RULE}.</p>
      <table><thead><tr><th>Variant</th><th>Pass rate</th><th>pass@K</th><th>pass^K</th><th>AIC/trial</th><th>AIC/pass</th></tr></thead>
        <tbody>{variants.map((v) => <tr key={v.variant}><td>{v.variant}</td><td>{(v.passRate * 100).toFixed(0)}%</td><td>{v.passAtK.toFixed(2)}</td><td>{v.passPowK.toFixed(2)}</td><td>{v.meanRootOnlyAicPerTrial.toFixed(2)}</td><td>{v.aicPerPassingTrial.toFixed(2)}</td></tr>)}</tbody>
      </table>
      <p>pass@K counts a case when any of its K tries passed; pass^K when all did. Delta: pass rate {signed(deltas.passRate)}, pass^K {signed(deltas.passPowK)}, AIC/trial {signed(deltas.meanRootOnlyAicPerTrial)}, AIC/pass {signed(deltas.aicPerPassingTrial)}.</p>
      <ul>{variants.map((v) => <li key={v.variant}>{v.variant}: wall {v.meanWallTimeMs.toFixed(1)} ms; turns {v.meanTurns.toFixed(2)}.</li>)}</ul>
    </Drawer>
  );
}

export function CompareRecording(): JSX.Element {
  const { announce, complete } = useSim();
  const [selected, setSelected] = useState(0);
  const [seen, setSeen] = useState([0]);
  const [picks, setPicks] = useState<Record<string, Model>>({});
  const [revealed, setRevealed] = useState(false);
  const current = RECORDING[selected] ?? RECORDING[0]!;
  const remaining = RECORDING.length - seen.length + (revealed ? 0 : 1);
  const choose = (index: number): void => {
    setSelected(index);
    const next = [...new Set([...seen, index])];
    setSeen(next);
    announce(index === 0 ? TABS[0]!.question : (RECORDING[index]?.adoption ?? ""));
    if (next.length === RECORDING.length && revealed) complete();
  };
  const reveal = (): void => {
    setRevealed(true);
    announce(`What we would do: ${MODEL_JOBS.map((job) => `${job.label}, ${NAMES[job.decision]}`).join("; ")}.`);
    if (seen.length === RECORDING.length) complete();
  };
  return (
    <div className="tp-evidence">
      <p className="tp-evidence-progress">To finish: choose a model for each job, select <strong>Show what we would do</strong>, and open the other two tabs. {remaining} left.</p>
      <div className="tp-evidence-controls" role="group" aria-label="Frozen comparisons">
        {TABS.map(({ label }, index) => <button key={label} type="button" aria-pressed={selected === index} onClick={() => choose(index)}>{label}</button>)}
      </div>
      <p><strong>{TABS[selected]?.question}</strong> {TABS[selected]?.detail}</p>
      {selected === 0 ? <>
        <JobPicks picks={picks} onPick={(stimulus, model) => setPicks({ ...picks, [stimulus]: model })} />
        <button type="button" disabled={Object.keys(picks).length < MODEL_JOBS.length} onClick={reveal}>Show what we would do</button>
        {revealed ? <div className="tp-evidence-outcome">
          <p>What we would do, after a closer look:</p>
          <ul>{MODEL_JOBS.map((job) => <li key={job.stimulus}><strong>{job.label}: {NAMES[job.decision]}</strong>, {job.because}</li>)}</ul>
        </div> : null}
      </> : <p className="tp-evidence-outcome">{current.adoption}</p>}
      <RuleAndMetrics comparison={current} />
    </div>
  );
}
