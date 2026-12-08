import type { ReworkAction, ReworkState } from "./rework-state";
import { viewOf, type AgainView, type AlternativesView, type NextView, type SupersedeView } from "./rework-view";

/**
 * What the rework simulation draws: the failed capacity scenario, a line that ties it to the code and not the prompt and says what projecting
 * is (until a choice is made), the two choices, what each choice shows (T016's issue list as what projecting it would give), what resume and
 * fresh QA say, and the drawer of alternatives. Each is a plain function of the view in ./rework-view, which decides everything. Every control
 * is a real button, a choice carries aria-pressed, and every outcome is a sentence beside a mark, so colour is never the only signal. Nothing
 * here reads the window or the document while rendering.
 */

type Act = (action: ReworkAction) => void;

/** Project T014 again: nothing is created, whether the old issue is open or closed. */
function Again({ view }: { view: AgainView }): JSX.Element {
  return (
    <div className="l24-result is-info" data-rwk="again">
      <p>
        <span className="l24-tag">✕ {view.headline}</span>
      </p>
      <ul className="rwk-rows">
        {view.rows.map((row) => (
          <li key={row.issue} data-rwk-issue={row.issue}>
            {row.text}
          </li>
        ))}
      </ul>
      <p className="l24-soft">taskstoissues skips an id already in an issue title.</p>
    </div>
  );
}

/** What fresh QA reads, or what resume does on its own. */
function Next({ view }: { view: NextView }): JSX.Element {
  return (
    <div className="rwk-next" data-rwk="next" data-rwk-next={view.kind}>
      <p>
        <strong>{view.headline}</strong>
      </p>
      {view.reads.length === 0 ? null : (
        <p data-rwk="reads">
          Reads:{" "}
          {view.reads.map((read, at) => (
            <span key={read}>
              {at > 0 ? ", " : ""}
              {read.includes("/") ? <code>{read}</code> : read}
            </span>
          ))}
          . Does not read: {view.notRead.join(", ")}.
        </p>
      )}
      <p className="l24-soft">{view.then}</p>
    </div>
  );
}

/** T016 added: its validator line, its two issues, its new prompt, its staged hand-off, and the two ways to go on. */
function Supersede({ view, next, act }: { view: SupersedeView; next: NextView | undefined; act: Act }): JSX.Element {
  const state = (kind: "resume" | "qa"): boolean => next?.kind === kind;
  return (
    <div className="l24-result is-ok" data-rwk="supersede">
      <p data-rwk="validator">
        <span className="l24-tag">✓</span> {view.validator}
      </p>
      <p className="rwk-projection" data-rwk="projection">
        Projecting the validated T016 would give:
      </p>
      <ul className="rwk-issues" aria-label="Issues after projecting T016">
        {view.issues.map((issue) => (
          <li key={issue.title} className={`rwk-issue is-${issue.state}`} data-rwk-issue={issue.title.slice(0, 4)}>
            <strong>{issue.title}</strong> <span className="l24-tag">{issue.note}</span>
          </li>
        ))}
      </ul>
      <details className="l24-more" data-rwk="prompt-drawer">
        <summary>T016 task prompt: rework/T016</summary>
        <dl className="rwk-fields" data-rwk="prompt">
          <div>
            <dt>key</dt>
            <dd>
              <code data-rwk="key">{view.key}</code>
            </dd>
          </div>
          <div>
            <dt>context</dt>
            <dd>
              <code>{view.context}</code> carries QA&apos;s finding
            </dd>
          </div>
          <div>
            <dt>constraint</dt>
            <dd>{view.constraint}</dd>
          </div>
        </dl>
      </details>
      <p className="rwk-head">
        <span className="l24-tag">Staged preview, nothing applied</span>
      </p>
      <dl className="rwk-fields" data-rwk="preview">
        <div>
          <dt>Target</dt>
          <dd>{view.preview.target}</dd>
        </div>
        <div>
          <dt>Notify / work surface</dt>
          <dd>{view.preview.notify}</dd>
        </div>
        <div>
          <dt>Reviewers</dt>
          <dd>{view.preview.reviewers}</dd>
        </div>
        <div>
          <dt>Project status</dt>
          <dd>{view.preview.status}</dd>
        </div>
      </dl>
      <p className="l24-soft" data-rwk="after-fix">
        Assume Dana applied T016 on PR #42:
      </p>
      <div className="l24-actions" role="group" aria-label="Go on from T016">
        <button type="button" className="l24-btn" aria-pressed={state("resume")} onClick={() => act({ type: "next", next: "resume" })}>
          Resume only
        </button>
        <button type="button" className="l24-btn" aria-pressed={state("qa")} onClick={() => act({ type: "next", next: "qa" })}>
          Start fresh QA
        </button>
      </div>
      {next === undefined ? null : <Next view={next} />}
    </div>
  );
}

/** A scope change, and a second rejection: where each lands and how it counts. Closed until the learner opens it. */
function Alternatives({ view, act }: { view: AlternativesView; act: Act }): JSX.Element {
  const classify = (classification: "implementation" | "spec-scope"): JSX.Element => (
    <button
      type="button"
      className="l24-btn"
      aria-pressed={view.classification === classification}
      onClick={() => act({ type: "classify", classification })}
    >
      {classification}
    </button>
  );
  return (
    <details className="l24-more rwk-alt" data-rwk="alternatives">
      <summary>Alternatives: a scope change, a second rejection</summary>
      <p className="l24-soft" data-rwk="alt-note">
        These posts change the tally the quiz asks about. Predict from the original seed first; press a post again to take it back.
      </p>
      <div className="rwk-alt-group" role="group" aria-label="If QA classifies the rejection as">
        <span className="l24-soft">If QA classifies the rejection as</span>
        <div className="l24-actions">
          {classify("implementation")}
          {classify("spec-scope")}
        </div>
        <p data-rwk="handoff">
          <span className="l24-tag">{view.handoff.line}</span>
          {view.handoff.escalated === undefined ? null : (
            <>
              {" "}
              escalated_to <code>{view.handoff.escalated}</code>.
            </>
          )}{" "}
          {view.handoff.resumes}
        </p>
      </div>
      <div className="rwk-alt-group" role="group" aria-label="If QA rejects again">
        <span className="l24-soft">If fresh QA rejects again, Casey posts</span>
        <div className="l24-actions">
          <button type="button" className="l24-btn" aria-pressed={view.posted.duplicate} onClick={() => act({ type: "post", kind: "duplicate" })}>
            Post a duplicate reject
          </button>
          <button type="button" className="l24-btn" aria-pressed={view.posted.distinct} onClick={() => act({ type: "post", kind: "distinct" })}>
            Post a distinct second reject
          </button>
        </div>
        <p data-rwk="counted">
          <span className={view.counted.capReached ? "l24-tag is-bad" : "l24-tag"}>{view.counted.capReached ? "✕ " : "✓ "}</span>
          {view.counted.text}
        </p>
        {view.posted.distinct ? (
          <p className="l24-soft">The fixture holds one QA rejection, so this second review is illustrative and its blob SHA is made up.</p>
        ) : null}
      </div>
    </details>
  );
}

/** The whole rework simulation for one state: the scenario, the two choices, what the choice shows, and the alternatives. */
export function ReworkBody({ state, act, counted = true }: { state: ReworkState; act: Act; counted?: boolean }): JSX.Element {
  const view = viewOf(state);
  return (
    <div className="l24 rwk" role="group" aria-label="Rework">
      <p className="rwk-scenario" data-rwk="scenario">
        {counted ? view.scenario : "Count the timeline above first to establish Casey's valid QA rejection."}
      </p>
      {counted && state.choice === "none" ? (
        <p className="rwk-bridge" data-rwk="bridge">
          QA rejected the code T014 produced, not its prompt. Projecting creates GitHub issues from tasks.
        </p>
      ) : null}
      <div className="l24-actions" role="group" aria-label="What to do about T014">
        <button
          type="button"
          className="l24-btn"
          aria-pressed={state.choice === "again"}
          aria-disabled={!counted ? true : undefined}
          onClick={() => act({ type: "choose", choice: "again" })}
        >
          Project T014 again
        </button>
        <button
          type="button"
          className="l24-btn"
          aria-pressed={state.choice === "new"}
          aria-disabled={!counted ? true : undefined}
          onClick={() => act({ type: "choose", choice: "new" })}
        >
          Add and validate T016
        </button>
      </div>
      {counted && view.again !== undefined ? <Again view={view.again} /> : null}
      {counted && view.supersede !== undefined ? <Supersede view={view.supersede} next={view.next} act={act} /> : null}
      <Alternatives view={view.alternatives} act={act} />
    </div>
  );
}
