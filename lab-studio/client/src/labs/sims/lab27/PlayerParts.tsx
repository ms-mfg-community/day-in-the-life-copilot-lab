import { useId, type KeyboardEvent } from "react";
import { CASES, caseById } from "./fixture";
import type { ReplayAction, ReplayState } from "./replay-state";
import type { ChainView, LinkView, ReplayView, RowView, RuleView, VerdictView } from "./replay-view";

/**
 * What the Lab 27 replay player draws. Each piece is a plain function of the state and the view in ./replay-state and
 * ./replay-view, which decide everything. Every control is a real button (a toggle carries aria-pressed, and a step that cannot be
 * taken says so with aria-disabled and stays focusable), the trial is chosen with native radios, and every state is a word
 * beside its mark, so colour is never the only signal. Nothing here reads the window or the document while rendering.
 *
 * TrajectoryPlayer lays them out so that the exercise (the events, the controls, the verdict and the match chain) is in the first
 * viewport of a laptop, and what only chooses another trial comes last.
 */

export type Act = (action: ReplayAction) => void;

const STEP: ReplayAction = { type: "step", delta: 1 };
const BACK: ReplayAction = { type: "step", delta: -1 };
const RESET: ReplayAction = { type: "reset" };

/** The keys that move the replay while the events have focus. Enter and Space deliver the next event, like an arrow key does. */
const KEYS: Readonly<Record<string, ReplayAction>> = {
  ArrowDown: STEP,
  ArrowRight: STEP,
  Enter: STEP,
  " ": STEP,
  ArrowUp: BACK,
  ArrowLeft: BACK,
  Home: { type: "to", at: "start" },
  End: { type: "to", at: "end" },
};

const LINK_WORD: Readonly<Record<LinkView["state"], string>> = { lit: "holds", dim: "not reached", broken: "stops here" };

/** Which trial to replay: the recorded one, or one of the Studio's own cases. Native radios, so the arrow keys move between them. */
export function CaseChoice({ state, act }: { state: ReplayState; act: Act }): JSX.Element {
  const name = useId();
  return (
    <fieldset className="tp-cases" aria-label="Trial to replay">
      <div className="tp-case-row">
        {CASES.map((candidate) => (
          <label key={candidate.id} className={candidate.source === "studio" ? "tp-case is-studio" : "tp-case"}>
            <input
              type="radio"
              name={name}
              value={candidate.id}
              checked={state.caseId === candidate.id}
              onChange={() => act({ type: "case", id: candidate.id })}
            />
            <span>{candidate.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** Compact opening block: what is on screen, what the check asks, then the three buttons that finish the step. */
export function TrialNote({ state }: { state: ReplayState }): JSX.Element {
  return (
    <div className="tp-lead-block">
      <p className="tp-lead">
        <span className="tp-note">{caseById(state.caseId).note}</span> The main rule: the agent has to call the code reviewer. The
        review doesn&apos;t have to finish.
      </p>
      <p className="tp-cue" data-tp="cue">
        Select Cut before result, then Require completion, then Reset rule.
      </p>
    </div>
  );
}

/** The line of an event, with the piece the rule matched on picked out. */
function Line({ text, marks }: { text: string; marks: readonly string[] }): JSX.Element {
  const mark = marks.find((candidate) => text.includes(candidate));
  if (!mark) return <code className="tp-line">{text}</code>;
  const at = text.indexOf(mark);
  return (
    <code className="tp-line">
      {text.slice(0, at)}
      <mark className="tp-mark">{mark}</mark>
      {text.slice(at + mark.length)}
    </code>
  );
}

function EventRow({ row }: { row: RowView }): JSX.Element {
  return (
    <li
      className={`tp-event is-${row.tone}${row.current ? " is-current" : ""}`}
      aria-current={row.current ? "step" : undefined}
      data-tp-event={row.index + 1}
      data-tp-tone={row.tone}
    >
      <Line text={row.line} marks={row.marks} />
      <span className="tp-tag">{row.tag}</span>
    </li>
  );
}

/** A step that cannot be taken stays focusable and says so, as the pipeline diagram's Previous and Next do. */
function StepButton({ label, available, onPress }: { label: string; available: boolean; onPress: () => void }): JSX.Element {
  return (
    <button
      type="button"
      className="tp-button tp-step"
      aria-disabled={available ? undefined : true}
      onClick={() => {
        if (available) onPress();
      }}
    >
      {label}
    </button>
  );
}

/**
 * The events as an events.jsonl view, one JSON line each. The list is one stop in the Tab order: with it focused, the arrow keys,
 * Enter and Space deliver the next event or take one back, and Home and End jump to the start and the end of the trial. The two
 * step buttons and the position sit in its head, so stepping and watching the events happen in one strip.
 */
export function Stage({ view, act }: { view: ReplayView; act: Act }): JSX.Element {
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.target !== event.currentTarget || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const action = KEYS[event.key];
    if (!action) return;
    event.preventDefault();
    act(action);
  };
  return (
    <div
      className="tp-stage"
      role="group"
      tabIndex={0}
      aria-label="Events, trimmed to the fields a rule reads. Arrow keys, Enter or Space deliver the next event or take one back. Home and End jump to the start and the end."
      data-tp="events"
      onKeyDown={onKeyDown}
    >
      <div className="tp-head">
        <span>events.jsonl</span>
        <span className="tp-stepper">
          <StepButton label="Step back" available={view.canBack} onPress={() => act(BACK)} />
          <span className="tp-pos" data-tp="position">
            {view.position}
          </span>
          <StepButton label="Step forward" available={view.canStep} onPress={() => act(STEP)} />
        </span>
      </div>
      <ol className="tp-events">
        {view.rows.map((row) => (
          <EventRow key={row.index} row={row} />
        ))}
      </ol>
    </div>
  );
}

function Toggle({ label, pressed, onPress }: { label: string; pressed: boolean; onPress: () => void }): JSX.Element {
  return (
    <button type="button" className="tp-button" aria-pressed={pressed} onClick={onPress}>
      {label}
    </button>
  );
}

/** The two what-ifs and Reset rule. */
export function Controls({ state, act }: { state: ReplayState; act: Act }): JSX.Element {
  return (
    <div className="tp-controls-wrap">
      <div className="tp-controls" role="group" aria-label="What-ifs and reset">
        <Toggle label="Cut before result" pressed={state.cut} onPress={() => act({ type: "cut" })} />
        <Toggle label="Require completion" pressed={state.requireCompletion} onPress={() => act({ type: "require" })} />
        <button type="button" className="tp-button tp-reset" onClick={() => act(RESET)}>
          Reset rule
        </button>
      </div>
    </div>
  );
}

/** The chain from the event to the rule, link by link, lit where it holds: tool_call, then the field, then the rule. */
export function Chain({ chain }: { chain: ChainView }): JSX.Element {
  return (
    <div data-tp="chain">
      <ol className="tp-chain" aria-label="Match chain">
        {chain.links.map((link, at) => (
          <li key={`${at}:${link.text}`} className={`tp-link is-${link.state}`}>
            <span className="tp-glyph" role="img" aria-label={LINK_WORD[link.state]} />
            <code>{link.text}</code>
          </li>
        ))}
      </ol>
      {chain.caption ? <p className="tp-caption">{chain.caption}</p> : null}
    </div>
  );
}

export function Rules({ rules }: { rules: readonly RuleView[] }): JSX.Element {
  return (
    <ul className="tp-rules" aria-label="Rules, judged when the trial ends" data-tp="rules">
      {rules.map((rule) => (
        <li key={`${rule.rule}:${rule.value}`} className={`tp-rule is-${rule.tone}`}>
          <code>{rule.rule}</code>
          <span className="tp-value">{rule.value}</span>
          <span className="tp-status">{rule.text}</span>
        </li>
      ))}
    </ul>
  );
}

export function Verdict({ verdict }: { verdict: VerdictView }): JSX.Element {
  return (
    <div className={`tp-verdict is-${verdict.state}`} data-tp="verdict" data-tp-state={verdict.state}>
      <p className="tp-outcome">
        <strong className="tp-headline">{verdict.headline}</strong>
        {verdict.score ? <span className="tp-score">{verdict.score}</span> : null}
      </p>
      {verdict.evidence ? (
        <p className="tp-evidence">
          <code>{verdict.evidence}</code>
        </p>
      ) : null}
      {verdict.note ? <p className="tp-explain">{verdict.note}</p> : null}
    </div>
  );
}
