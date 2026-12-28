import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import { labs, nextLabIdx, previousLabIdx, trackOfLab } from "../labs";
import type { LabStep } from "../labs/types";
import { useStudio } from "../store";
import type { VerifyState } from "../types";
import { Badge } from "../labs/content";
import { useWorkspaceRunning } from "../labs/kit/workspace";
import { Home } from "./Home";

/**
 * What a Verify card shows, apart from where its state lives, so its markup can be
 * rendered without a browser. An `optional` card is a signed-in bench check beside a
 * simulation that already completes the step, so it speaks only of its own last result.
 */
export function VerifyCardView({
  done,
  optional,
  recorded,
  result,
  checking,
  onCheck,
}: {
  done: boolean;
  optional?: boolean;
  /** The step may also have been completed by its recording, so "done" does not mean "verified". */
  recorded?: boolean;
  result: VerifyState | null;
  checking: boolean;
  onCheck: () => void;
}): JSX.Element {
  const complete = optional ? result?.pass === true : done;
  const byRecording = complete && recorded === true && result?.pass !== true;
  const handleClick = (): void => {
    if (!checking) onCheck();
  };
  const message = result ? (
    <div className={`verify-msg ${result.pass ? "pass" : "fail"}`}>
      {result.message}
    </div>
  ) : null;
  return (
    <div className={`verify-card${complete ? " pass" : ""}`}>
      <div
        className="verify-row"
        style={optional ? { flexWrap: "wrap", rowGap: 8 } : undefined}
      >
        <strong style={optional ? { fontSize: 14, minWidth: 0 } : { fontSize: 14 }}>
          {optional
            ? "Optional: check your work in the workspace"
            : complete
              ? byRecording ? "Step complete ✓" : "Step verified ✓"
              : "Check your work"}
        </strong>
        <button
          className="action verify"
          onClick={handleClick}
          disabled={optional ? undefined : checking}
          aria-disabled={optional && checking ? true : undefined}
          style={
            optional
              ? {
                  flexShrink: 0,
                  whiteSpace: "nowrap",
                  backgroundColor: "#17692e",
                  color: "#fff",
                }
              : undefined
          }
        >
          {checking ? "Checking…" : complete && !byRecording ? "Verify again" : "Verify ▸"}
        </button>
      </div>
      {optional ? (
        <div role="status" aria-live="polite" aria-atomic="true">
          {message}
        </div>
      ) : (
        message
      )}
    </div>
  );
}

export function VerifyCard({
  verifyId,
  stepKey,
  optional,
  recorded,
}: {
  verifyId: string;
  stepKey: string;
  optional?: boolean;
  recorded?: boolean;
}): JSX.Element {
  const [state, setState] = useState<VerifyState | null>(null);
  const [checking, setChecking] = useState(false);
  const done = useStudio((s) => Boolean(s.progress[stepKey]));
  const markDone = useStudio((s) => s.markDone);

  const check = (): void => {
    if (checking) return;
    setChecking(true);
    api
      .verify(verifyId)
      .then((result) => {
        setState(result);
        if (result.pass) markDone(stepKey);
      })
      .catch((error: unknown) =>
        setState({
          pass: false,
          message: error instanceof Error ? error.message : String(error),
        }),
      )
      .finally(() => setChecking(false));
  };

  return (
    <VerifyCardView
      done={done}
      optional={optional}
      recorded={recorded}
      result={state}
      checking={checking}
      onCheck={check}
    />
  );
}

/** The card for a step a simulation completes: no button, only where the learner stands. */
export function SimDoneCardView({ done, recorded }: { done: boolean; recorded?: boolean }): JSX.Element {
  return (
    <div className={`verify-card${done ? " pass" : ""}`}>
      <div className="verify-row">
        <strong style={{ fontSize: 14 }}>
          {done
            ? "Step complete ✓"
            : recorded
              ? "Play the recording to the end to complete this step."
              : "Finish the simulation above to complete this step."}
        </strong>
      </div>
    </div>
  );
}

export function SimDoneCard({ stepKey, recorded }: { stepKey: string; recorded?: boolean }): JSX.Element {
  const done = useStudio((s) => Boolean(s.progress[stepKey]));
  return <SimDoneCardView done={done} recorded={recorded} />;
}

function MarkReadCard({ stepKey }: { stepKey: string }): JSX.Element {
  const done = useStudio((s) => Boolean(s.progress[stepKey]));
  const markDone = useStudio((s) => s.markDone);
  return (
    <div className={`verify-card${done ? " pass" : ""}`}>
      <div className="verify-row">
        <strong style={{ fontSize: 14 }}>
          {done ? "Step complete ✓" : "Read it? Mark the step complete."}
        </strong>
        <button
          className="action verify"
          onClick={() => markDone(stepKey)}
          disabled={done}
        >
          {done ? "Done" : "Mark complete ▸"}
        </button>
      </div>
    </div>
  );
}

export type CompletionCardKind =
  | "sim-done"
  | "verify-optional"
  | "verify"
  | "mark-read";

/**
 * The completion cards a step shows, in order. A step whose core is a simulation completes in the
 * browser, so a verifyId there is only an optional signed-in bench check beside it. A step that leads with the
 * real tool shows one card: Verify with a running workspace, and the recording's without one.
 */
export function completionCards(
  step: Pick<LabStep, "verifyId" | "quiz" | "simCompletes" | "runsForReal">,
  workspaceRunning = false,
): CompletionCardKind[] {
  if (step.runsForReal) return workspaceRunning ? ["verify"] : ["sim-done"];
  if (step.simCompletes) {
    return step.verifyId ? ["sim-done", "verify-optional"] : ["sim-done"];
  }
  if (step.verifyId) return ["verify"];
  return step.quiz ? [] : ["mark-read"];
}

function CompletionCardOf({
  kind,
  step,
}: {
  kind: CompletionCardKind;
  step: LabStep;
}): JSX.Element | null {
  switch (kind) {
    case "sim-done":
      return <SimDoneCard stepKey={step.key} recorded={step.runsForReal} />;
    case "verify-optional":
    case "verify":
      return step.verifyId ? (
        <VerifyCard
          verifyId={step.verifyId}
          stepKey={step.key}
          optional={kind === "verify-optional"}
          recorded={step.runsForReal}
        />
      ) : null;
    case "mark-read":
      return <MarkReadCard stepKey={step.key} />;
  }
}

export function Manual(): JSX.Element {
  const location = useStudio((s) => s.location);
  const navigate = useStudio((s) => s.navigate);
  const workspaceRunning = useWorkspaceRunning();
  const scrollRef = useRef<HTMLElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 });
  }, [location]);

  if (location.labIdx < 0) {
    return (
      <main className="manual" ref={scrollRef}>
        <div className="manual-inner">
          <Home />
        </div>
      </main>
    );
  }

  const lab = labs[location.labIdx];
  const step = lab?.steps[location.stepIdx];
  if (!lab || !step) return <main className="manual" />;

  const isFirst = location.stepIdx === 0;
  const isLastStep = location.stepIdx === lab.steps.length - 1;
  // Back and Next follow the learning path (the rail's track order), which is
  // not always numeric order: Track 2 goes Lab 10 -> Lab 12, and Lab 11 is in Track 3.
  const nextIdx = nextLabIdx(location.labIdx);
  const isLastLab = nextIdx === undefined;
  const track = trackOfLab(lab.id);

  const goPrev = (): void => {
    if (!isFirst)
      navigate({ labIdx: location.labIdx, stepIdx: location.stepIdx - 1 });
    else {
      const prevIdx = previousLabIdx(location.labIdx);
      if (prevIdx === undefined) navigate({ labIdx: -1, stepIdx: 0 });
      else
        navigate({
          labIdx: prevIdx,
          stepIdx: (labs[prevIdx]?.steps.length ?? 1) - 1,
        });
    }
  };

  const goNext = (): void => {
    if (!isLastStep)
      navigate({ labIdx: location.labIdx, stepIdx: location.stepIdx + 1 });
    else if (nextIdx !== undefined) navigate({ labIdx: nextIdx, stepIdx: 0 });
  };

  const badgeKind =
    step.kind === "live" ? "live" : step.kind === "sim" ? "sim" : "read";

  return (
    <main className="manual" ref={scrollRef}>
      <div className="manual-inner">
        <div className="eyebrow">
          <span>
            {track ? `Track ${track.number} · ` : ""}Lab {lab.number} ·{" "}
            {lab.title}
          </span>
          <span>
            step {location.stepIdx + 1} / {lab.steps.length}
          </span>
          {step.kind !== "mixed" ? <Badge kind={badgeKind} /> : null}
        </div>
        <h1>{step.title}</h1>
        <div key={`body-${step.key}`}>{step.body}</div>
        {completionCards(step, workspaceRunning).map((kind) => (
          <CompletionCardOf key={`${kind}-${step.key}`} kind={kind} step={step} />
        ))}
        <div className="step-nav">
          <button onClick={goPrev}>← Back</button>
          {!(isLastStep && isLastLab) ? (
            <button className="primary" onClick={goNext}>
              {isLastStep
                ? `Next: Lab ${nextIdx !== undefined ? (labs[nextIdx]?.number ?? "") : ""}`
                : "Next step"}{" "}
              →
            </button>
          ) : (
            <button
              className="primary"
              onClick={() => navigate({ labIdx: -1, stepIdx: 0 })}
            >
              Finish ✓
            </button>
          )}
        </div>
      </div>
    </main>
  );
}
