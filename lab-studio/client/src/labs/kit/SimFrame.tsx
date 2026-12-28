import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useStudio } from "../../store";
import { Badge } from "../content";
import { createAnnouncer } from "./announcer";
import "./kit.css";

/**
 * The container every simulation sits in: an amber "simulated" frame with a title, a Reset, a polite live
 * region and the one-line promise that nothing leaves the browser. A simulation inside it reaches the frame
 * through useSim(). Nothing here reads the window or the document while rendering, so a step body that holds
 * a SimFrame can be server-rendered.
 */

/** What a simulation inside a SimFrame can do. Outside one the three are inert, so a simulation renders alone. */
export interface SimApi {
  /** Say something through the frame's polite live region. The same message twice is heard twice. */
  announce: (message: string) => void;
  /** Complete the step the frame is bound to. Idempotent: only the first call has an effect. */
  complete: () => void;
  /** The step is complete: finished in this visit, or recorded in an earlier one. */
  completed: boolean;
}

const inert: SimApi = {
  announce: () => undefined,
  complete: () => undefined,
  completed: false,
};

const SimContext = createContext<SimApi>(inert);

export function useSim(): SimApi {
  return useContext(SimContext);
}

interface SimFrameState {
  api: SimApi;
  /** The live region's text. */
  message: string;
  /** Bumped by Reset; keying the children on it remounts them, so every bit of their state starts over. */
  epoch: number;
  reset: () => void;
}

function useSimFrame(
  completesStep: string | undefined,
  onReset: (() => void) | undefined,
): SimFrameState {
  const markDone = useStudio((s) => s.markDone);
  const recorded = useStudio((s) =>
    completesStep ? Boolean(s.progress[completesStep]) : false,
  );
  const [message, setMessage] = useState("");
  const [finished, setFinished] = useState(false);
  const [epoch, setEpoch] = useState(0);
  // A ref as well as state: two complete() calls in one tick must still be one completion.
  const finishedRef = useRef(false);
  const announcer = useMemo(() => createAnnouncer(setMessage), []);
  useEffect(() => () => announcer.dispose(), [announcer]);
  const { announce } = announcer;

  const completed = finished || recorded;

  const complete = useCallback((): void => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    setFinished(true);
    if (completesStep && !useStudio.getState().progress[completesStep]) {
      markDone(completesStep);
    }
    announce(completesStep ? "Step complete." : "Simulation complete.");
  }, [announce, completesStep, markDone]);

  const reset = useCallback((): void => {
    setEpoch((n) => n + 1);
    onReset?.();
    announce(
      completesStep && completed
        ? "Simulation reset. Step progress kept."
        : "Simulation reset.",
    );
  }, [announce, completed, completesStep, onReset]);

  const api = useMemo<SimApi>(
    () => ({ announce, complete, completed }),
    [announce, complete, completed],
  );
  return { api, message, epoch, reset };
}

export interface SimFrameProps {
  title: string;
  /** The step this simulation completes, for example "lab21/bundle". Leave it out when it completes nothing. */
  completesStep?: string;
  /** A line or two under the title: what to try. */
  intro?: ReactNode;
  /** For a frame that shows real, saved results: where they come from, as a sentence. The badge then says "recorded". */
  recorded?: string;
  /** Called by Reset after the simulation has restarted, for state its children do not own. */
  onReset?: () => void;
  children: ReactNode;
}

export function SimFrame({
  title,
  completesStep,
  intro,
  recorded,
  onReset,
  children,
}: SimFrameProps): JSX.Element {
  const titleId = useId();
  const { api, message, epoch, reset } = useSimFrame(completesStep, onReset);
  return (
    <SimContext.Provider value={api}>
      <section className={recorded ? "sim-frame is-recorded" : "sim-frame"} aria-labelledby={titleId}>
        <div className="sim-head">
          <Badge kind={recorded ? "recorded" : "sim"} />
          <h2 className="sim-title" id={titleId}>
            {title}
          </h2>
          {api.completed ? (
            <span className="sim-chip">
              {completesStep ? "✓ Step complete" : recorded ? "✓ Complete" : "✓ Simulation complete"}
            </span>
          ) : null}
          <button type="button" className="sim-reset" onClick={reset}>
            Reset ↺
          </button>
        </div>
        {intro ? <div className="sim-intro">{intro}</div> : null}
        <div className="sim-body" key={epoch}>
          {children}
        </div>
        <div className="sim-live" role="status" aria-live="polite" aria-atomic="true">
          {message}
        </div>
        <p className="sim-foot">
          {recorded
            ? `${recorded} Nothing runs here; only step progress is saved in this browser.`
            : completesStep
            ? "Simulated in your browser — nothing is installed or sent to GitHub; only step progress is saved in this browser."
            : "Simulated in your browser — nothing is installed, sent to GitHub or saved."}
        </p>
      </section>
    </SimContext.Provider>
  );
}
