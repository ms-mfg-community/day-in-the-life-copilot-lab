import { useEffect, useRef, useState, type ReactNode, type Ref } from "react";
import { SimFrame, useSim } from "./SimFrame";
import { useWorkspaceRunning } from "./workspace";
import "./kit-replay.css";

/**
 * An exercise with a real tool behind it. With a running workspace the learner runs the tool (the children: file cards and
 * commands). Without one they play back what it printed, and say what they expect before each part. Both tell the same story.
 */

/** One part of a recording: what the learner is asked first, and then what the tool printed. */
export interface RecordedRun {
  id: string;
  /** What to look at before answering. */
  show?: ReactNode;
  ask: string;
  choices: readonly [string, string];
  right: 0 | 1;
  /** What the terminal showed, word for word. */
  output: string;
  explain: ReactNode;
}

interface ReplayViewProps {
  runs: readonly RecordedRun[];
  answers: readonly number[];
  /** How many answered parts the learner has moved on from. */
  seen: number;
  onAnswer: (choice: 0 | 1) => void;
  onNext: () => void;
  panelRef?: Ref<HTMLDivElement>;
}

const verdictOf = (run: RecordedRun, answer: number | undefined): string =>
  answer === run.right ? "Right." : "Not quite.";

function Printed({ children }: { children: string }): JSX.Element {
  return (
    <pre className="replay-term" role="region" aria-label="What the terminal showed" tabIndex={0}>
      {children}
    </pre>
  );
}

/** The recording at one point in time, apart from its state, so that a test can render any point. */
export function ReplayView({ runs, answers, seen, onAnswer, onNext, panelRef }: ReplayViewProps): JSX.Element {
  const run = runs[seen];
  if (!run) {
    return (
      <div className="replay" ref={panelRef} tabIndex={-1}>
        <p>That&apos;s the whole recording:</p>
        <Printed>{runs.map((each) => each.output).join("\n")}</Printed>
        <ol>{runs.map((each) => <li key={each.id}>{each.explain}</li>)}</ol>
      </div>
    );
  }
  const answered = answers.length > seen;
  return (
    <div className="replay" ref={panelRef} tabIndex={-1}>
      <p className="replay-count">{seen + 1} of {runs.length}</p>
      {answered ? (
        <>
          <Printed>{run.output}</Printed>
          <p><strong>{verdictOf(run, answers[seen])}</strong> {run.explain}</p>
          <button type="button" className="replay-next" onClick={onNext}>
            {seen + 1 === runs.length ? "Show it all ▸" : "Next ▸"}
          </button>
        </>
      ) : (
        <>
          {run.show}
          <p>{run.ask}</p>
          <div className="replay-choices" role="group" aria-label={run.ask}>
            {run.choices.map((choice, index) => (
              <button key={choice} type="button" onClick={() => onAnswer(index as 0 | 1)}>{choice}</button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function Replay({ runs, onStart }: { runs: readonly RecordedRun[]; onStart: () => void }): JSX.Element {
  const { announce, complete } = useSim();
  const [answers, setAnswers] = useState<readonly number[]>([]);
  const [seen, setSeen] = useState(0);
  const panel = useRef<HTMLDivElement>(null);
  // The button that was pressed is gone after each move, so focus goes to what replaced it, never on arrival.
  useEffect(() => {
    if (answers.length > 0) panel.current?.focus({ preventScroll: true });
  }, [answers.length, seen]);

  const answer = (choice: 0 | 1): void => {
    const run = runs[answers.length];
    if (!run) return;
    onStart();
    setAnswers([...answers, choice]);
    announce(verdictOf(run, choice));
    if (answers.length + 1 === runs.length) complete();
  };
  return <ReplayView runs={runs} answers={answers} seen={seen} onAnswer={answer} onNext={() => setSeen(seen + 1)} panelRef={panel} />;
}

/** Something that only works in a workspace, and what to say without one. */
export function WithWorkspace({ otherwise, children }: { otherwise: ReactNode; children: ReactNode }): JSX.Element {
  return <>{useWorkspaceRunning() ? children : otherwise}</>;
}

export interface RunOrReplayProps {
  title: string;
  /** Where the recording comes from, as a sentence. */
  recorded: string;
  /** The step that playing the recording to the end completes. */
  completesStep?: string;
  runs: readonly RecordedRun[];
  /** What the learner does with a workspace. */
  children: ReactNode;
}

export function RunOrReplay({ title, recorded, completesStep, runs, children }: RunOrReplayProps): JSX.Element {
  const running = useWorkspaceRunning();
  // Until the learner chooses, the workspace decides. A recording that has been started stays, even if a workspace comes up.
  const [chosen, setChosen] = useState<"run" | "replay" | null>(null);
  const replaying = chosen === null ? !running : chosen === "replay";
  return (
    <div className="run-or-replay">
      {running || chosen === "run" ? (
        <div className="run-modes" role="group" aria-label="How to do this exercise">
          <button type="button" aria-pressed={!replaying} onClick={() => setChosen("run")}>Run it yourself</button>
          <button type="button" aria-pressed={replaying} onClick={() => setChosen("replay")}>Play back a recording</button>
        </div>
      ) : null}
      {replaying ? (
        <SimFrame title={title} recorded={recorded} completesStep={completesStep}>
          <Replay runs={runs} onStart={() => setChosen("replay")} />
          {running ? null : (
            <p className="replay-hint">
              You can finish this step without a workspace. To run it yourself, sign in with a GitHub account that has Copilot and
              select Start workspace.
            </p>
          )}
        </SimFrame>
      ) : children}
    </div>
  );
}
