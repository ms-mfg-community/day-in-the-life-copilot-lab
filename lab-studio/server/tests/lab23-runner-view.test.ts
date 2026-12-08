import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";
import {
  initialState,
  reduce,
  type RunnerAction,
  type RunnerState,
} from "../../client/src/labs/sims/lab23/runner.js";

/**
 * What Lab 23's workflow runner shows in each state, rendered to static markup the way phase6-rendered renders every step
 * body: this Node environment has no window and no document, so a render that reached for either would throw. The decisions
 * are the state machine's (lab23-runner.test.ts); these tests prove the view puts them on the page as text, with the right
 * controls and no others. Keyboard, focus, announcements and layout need a browser: tests/labs/studio-sim-lab23.mjs.
 */

const here = dirname(fileURLToPath(import.meta.url));
const client = resolve(here, "../../client/src");

interface ViewProps {
  state: RunnerState;
  dispatch: (action: RunnerAction) => void;
}

let RunnerView: ComponentType<ViewProps>;
let WorkflowRunner: ComponentType;

beforeAll(async () => {
  ({ RunnerView } = await vi.importActual<{ RunnerView: ComponentType<ViewProps> }>(
    resolve(client, "labs/sims/lab23/RunnerView.tsx"),
  ));
  ({ WorkflowRunner } = await vi.importActual<{ WorkflowRunner: ComponentType }>(
    resolve(client, "labs/sims/lab23/WorkflowRunner.tsx"),
  ));
});

const next: RunnerAction = { type: "next" };
const approve: RunnerAction = { type: "answer", choice: "approve" };
const reject: RunnerAction = { type: "answer", choice: "reject" };
const play = (...actions: readonly RunnerAction[]): RunnerState =>
  actions.reduce(reduce, initialState());
const TO_REVIEW_QA: readonly RunnerAction[] = [next, approve, next, approve, next, approve, next, next, next];

const markup = (state: RunnerState): string =>
  renderToStaticMarkup(createElement(RunnerView, { state, dispatch: () => undefined }));

function plain(html: string): string {
  return html
    .replace(/<[^>]*>/g, " ")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

const textOf = (state: RunnerState): string => plain(markup(state));

/** The visible label of every button, in order. */
const buttonsOf = (state: RunnerState): string[] =>
  [...markup(state).matchAll(/<button[^>]*>([\s\S]*?)<\/button>/g)].map((m) => plain(m[1] ?? ""));

/** The text of the first <pre> that holds the virtual state.json. */
const stateJsonOf = (state: RunnerState): string => {
  const pre = [...markup(state).matchAll(/<pre[^>]*data-wfr="state-json"[^>]*>([\s\S]*?)<\/pre>/g)][0]?.[1];
  return (pre ?? "").replace(/&quot;/g, '"');
};

const REQUIRED_LINES = [
  "A changed spec or scope needs review elsewhere",
  "A local gate records a choice, not an identity",
];

describe("the runner before any step has run", () => {
  it("view.initial.offersOnlyRunNextStep", () => {
    expect(buttonsOf(initialState())).toEqual(["Run next step"]);
  });

  it("view.initial.listsTheTenStepsInOrderWithLayerAndGatePolicy", () => {
    const text = textOf(initialState());
    const at = ["epic", "review-epic", "specify", "review-spec", "plan", "review-plan", "tasks", "implement", "qa-review", "review-qa"]
      .map((id) => text.indexOf(` ${id} `));

    expect(at.every((position) => position > -1)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    expect(text.match(/on_reject retry/g)).toHaveLength(2);
    expect(text.match(/on_reject abort \(default\)/g)).toHaveLength(2);
    expect(text).toContain("this rehearsal uses the documented default");
  });

  it("view.initial.namesTheRunAndTheEnrollmentCapInput", () => {
    const text = textOf(initialState());

    expect(text).toContain("7996baf9");
    expect(text).toContain("Cap course enrollment at the course capacity");
  });

  it("view.initial.saysTheStateFileDoesNotExistYet", () => {
    expect(stateJsonOf(initialState())).toBe("");
    expect(textOf(initialState())).toMatch(/not created yet/i);
  });

  it("view.everyState.carriesBothRequiredLines", () => {
    for (const state of [initialState(), play(next), parkedAtQa(), play(...TO_REVIEW_QA, approve)]) {
      for (const line of REQUIRED_LINES) expect(textOf(state), line).toContain(line);
    }
  });

  it("view.initial.explainsTheSiblingFilesInAClosedDisclosure", () => {
    const html = markup(initialState());

    expect(html).toMatch(/<details class="kit-drawer"><summary>[^<]*other files[^<]*<\/summary>/);
    for (const file of ["inputs.json", "log.jsonl", "workflow.yml"]) expect(plain(html)).toContain(file);
    expect(html).not.toMatch(/<details[^>]* open/);
  });

  it("view.initial.putsAnExplicitBaselineInTheQaSlotSoTheFirstComparisonHasSomethingToCompare", () => {
    const html = markup(initialState());
    const slot = /<section class="wfr-qa" aria-label="QA verdict">([\s\S]*?)<\/section>/.exec(html)?.[1] ?? "";

    expect(plain(slot)).toBe("No QA evidence or run position recorded yet; epic is next. Compare again at review-qa.");
    expect(html.indexOf('class="wfr-qa"')).toBeLessThan(html.indexOf("Start run 7996baf9"));
    expect(plain(html)).not.toContain("Verdict:");
  });

  it("view.afterTheFirstClick.theBaselineGivesWayToTheStepsOwnArtifact", () => {
    const text = textOf(play(next));

    expect(text).not.toContain("No QA evidence or run position recorded yet");
    expect(text).toContain("Sample artifact from epic");
  });
});

function parkedAtQa(): RunnerState {
  return play(...TO_REVIEW_QA, reject);
}

describe("the runner at a gate", () => {
  it("view.atTheFirstGate.offersApproveAndRejectAndNotRunNextStep", () => {
    const state = play(next);

    expect(buttonsOf(state)).toEqual(["Approve", "Reject"]);
    expect(textOf(state)).toContain("Approve the epic before any spec is written.");
    expect(textOf(state)).toContain("on_reject: retry");
  });

  it("view.atTheFirstGate.groupsTheAnswersUnderTheGatesName", () => {
    const html = markup(play(next));

    expect(html).toMatch(/role="group" aria-labelledby="[^"]+"/);
    expect(html).toContain("data-wfr-focus");
  });

  it("view.atABaseGate.labelsTheAbortDefaultAsUsedByTheRehearsal", () => {
    const text = textOf(play(next, approve, next));

    expect(text).toContain("review-spec");
    expect(text).toContain("documented default");
    expect(text).toContain("this rehearsal");
    expect(buttonsOf(play(next, approve, next))).toEqual(["Approve", "Reject"]);
  });

  it("view.afterRunNextStep.showsTheCommandsSampleArtifactAsIllustrative", () => {
    const text = textOf(play(next));

    expect(text).toContain(".specify/epics/enrollment-cap/epic.md");
    expect(text).toContain("illustrative");
  });

  it("view.afterEachCommand.replacesThePreviousSampleWithThatCommandsArtifact", () => {
    const samples = [
      [1, "epic", ".specify/epics/enrollment-cap/epic.md", "Specs under this epic"],
      [3, "specify", "specs/001-enrollment-cap/spec.md", "FR-002"],
      [5, "plan", "specs/001-enrollment-cap/plan.md", "pure EnrollmentCapPolicy"],
      [7, "tasks", "specs/001-enrollment-cap/tasks.md", "T014"],
      [8, "implement", "EnrollmentCapPolicy.cs", "currentEnrollments <= course.Capacity"],
    ] as const;

    for (const [actions, command, file, evidence] of samples) {
      const html = markup(play(...TO_REVIEW_QA.slice(0, actions)));
      const panels = [...html.matchAll(/<section[^>]* aria-label="Sample artifact from ([^"]+)">([\s\S]*?)<\/section>/g)];
      expect(panels.map((panel) => panel[1]), command).toEqual([command]);
      const sample = plain(panels[0]?.[2] ?? "");
      expect(sample).toContain(`${file} · illustrative`);
      expect(sample).toContain(evidence);
    }
  });

  it("view.afterTheFirstClick.showsTheVirtualStateFileAndWhatChangedInIt", () => {
    const state = play(next);
    const json = stateJsonOf(state);

    expect(JSON.parse(json)).toMatchObject({ run_id: "7996baf9", status: "running", current_step_id: "review-epic" });
    expect(textOf(state)).toContain("status: — → running changed");
  });
});

describe("the runner parked at review-qa", () => {
  it("view.atReviewQa.placesQaEvidenceBeforeTheGateDecisionAndKeepsDetailsInDrawers", () => {
    const asking = play(...TO_REVIEW_QA);
    const html = markup(asking);

    expect(html.indexOf('class="wfr-qa"')).toBeGreaterThan(-1);
    expect(html.indexOf('class="wfr-qa"')).toBeLessThan(html.indexOf("Gate <code>review-qa</code> is asking"));
    expect(html).toContain("<summary>Full QA evidence and routing</summary>");
    expect(html).toContain("<summary>Full virtual state.json</summary>");

    const visibleOutsideDrawers = (state: RunnerState): number => {
      const stripped = plain(markup(state).replace(/<details[\s\S]*?<\/details>/g, " "));
      return stripped === "" ? 0 : stripped.split(" ").length;
    };
    const parked = parkedAtQa();
    const fixed = reduce(parked, { type: "fix" });
    const refreshed = reduce(fixed, { type: "refresh-qa" });

    // Peak visible words inside the runner (excluding closed drawers) stays compact across QA prompt, parked, fixed and refreshed.
    expect(visibleOutsideDrawers(asking)).toBeLessThanOrEqual(270);
    expect(visibleOutsideDrawers(parked)).toBeLessThanOrEqual(300);
    expect(visibleOutsideDrawers(fixed)).toBeLessThanOrEqual(310);
    expect(visibleOutsideDrawers(refreshed)).toBeLessThanOrEqual(290);
    expect(markup(parked)).toContain("<summary>Sample fix diff</summary>");
  });

  it("view.rejectAtReviewQa.showsPausedTheSameStepAndChoiceReject", () => {
    const json = JSON.parse(stateJsonOf(parkedAtQa())) as Record<string, unknown>;

    expect(json).toMatchObject({
      run_id: "7996baf9",
      status: "paused",
      current_step_index: 9,
      current_step_id: "review-qa",
      error: null,
    });
    expect(stateJsonOf(parkedAtQa())).toContain('"choice": "reject"');
  });

  it("view.rejectAtReviewQa.showsTheDiffWithStatusChangedAndThePositionUnchanged", () => {
    const text = textOf(parkedAtQa());

    expect(text).toContain("status: running → paused changed");
    expect(text).toContain("current_step_id: review-qa unchanged");
    expect(text).toContain("current_step_index: 9 unchanged");
    expect(text).toContain("choice: approve (review-plan) → reject (review-qa) changed");
  });

  it("view.rejectAtReviewQa.offersWorkOutsideTheRunBeforeResumeAndNothingElse", () => {
    expect(buttonsOf(parkedAtQa())).toEqual(["Apply the sample fix", "Refresh QA", "Resume"]);
    expect(textOf(parkedAtQa())).toContain("Work outside the run");
  });

  it("view.rejectAtReviewQa.putsWorkAndStateDiffBeforeSecondaryResumeAndFoldsCompletedSteps", () => {
    const parked = parkedAtQa();
    const fixed = reduce(parked, { type: "fix" });
    const refreshed = reduce(fixed, { type: "refresh-qa" });
    const parkedHtml = markup(parked);
    const fixedHtml = markup(fixed);
    const refreshedHtml = markup(refreshed);

    // Work outside the run and the state.json diff sit between the QA verdict and the paused Resume control.
    expect(parkedHtml.indexOf('class="wfr-qa"')).toBeLessThan(parkedHtml.indexOf('class="wfr-work"'));
    expect(parkedHtml.indexOf('class="wfr-work"')).toBeLessThan(parkedHtml.indexOf('class="wfr-result"'));
    expect(parkedHtml.indexOf('class="wfr-result"')).toBeLessThan(parkedHtml.indexOf('class="wfr-act wfr-park"'));

    // Primary button emphasis follows the rework sequence: Fix -> Refresh QA -> Resume (early Resume stays enabled).
    expect(parkedHtml).toMatch(/class="wfr-btn wfr-primary"[^>]*>Apply the sample fix<\/button>/);
    expect(parkedHtml).toMatch(/class="wfr-btn"[^>]*>Resume<\/button>/);
    expect(fixedHtml).toMatch(/class="wfr-btn wfr-primary"[^>]*>Refresh QA<\/button>/);
    expect(fixedHtml).toMatch(/class="wfr-btn"[^>]*>Resume<\/button>/);
    expect(refreshedHtml).toMatch(/class="wfr-btn wfr-primary"[^>]*>Resume<\/button>/);

    // Completed steps 0-8 fold into a closed history drawer while step 9 stays visible outside it.
    expect(parkedHtml).toContain("<details class=\"kit-drawer\"><summary>9 completed steps (0–8)</summary>");
    const outsideDrawers = plain(parkedHtml.replace(/<details[\s\S]*?<\/details>/g, " "));
    expect(outsideDrawers).toContain("9 review-qa");
    expect(outsideDrawers).not.toContain("0 epic");
    expect(outsideDrawers.split(" ").length).toBeLessThanOrEqual(240);
  });

  it("view.rejectAtReviewQa.showsTheQaVerdictWithUnmetAndUnverifiedEvidence", () => {
    const text = textOf(parkedAtQa());

    expect(text).toContain("Verdict: reject");
    expect(text).toContain("Met 1");
    expect(text).toContain("Unmet 1");
    expect(text).toContain("Unverified 1");
    expect(text).toContain("QA run 1");
    expect(text).toContain("no test or command output cites it");
    expect(text).toContain("specs/001-enrollment-cap/qa-review.md");
    expect(text).toMatch(/illustrative/i);
  });

  it("view.fixAndRefresh.changeTheQaArtifactAndLeaveStateJsonByteForByteTheSame", () => {
    const parked = parkedAtQa();
    const refreshed = reduce(reduce(parked, { type: "fix" }), { type: "refresh-qa" });

    expect(stateJsonOf(refreshed)).toBe(stateJsonOf(parked));
    expect(textOf(refreshed)).toContain("Verdict: approve");
    expect(textOf(refreshed)).toContain("QA run 2");
    expect(textOf(refreshed)).toContain("status: paused unchanged");
    expect(textOf(refreshed)).toContain("current_step_id: review-qa unchanged");
    expect(textOf(refreshed)).toContain("current_step_index: 9 unchanged");
    expect(textOf(refreshed)).toContain("choice: reject (review-qa) unchanged");
  });

  it("view.fixWithoutRefresh.saysTheArtifactStillDescribesTheOldWork", () => {
    const fixedOnly = reduce(parkedAtQa(), { type: "fix" });

    expect(textOf(fixedOnly)).toContain("Verdict: reject");
    expect(textOf(fixedOnly)).toContain("still describes the old work");
    expect(textOf(fixedOnly)).toContain("<= course.Capacity");
    expect(textOf(fixedOnly)).toContain("< course.Capacity");
  });

  it("view.theFixButton.staysInPlaceButSaysAppliedOnceItIs", () => {
    const html = markup(reduce(parkedAtQa(), { type: "fix" }));

    expect(html).toMatch(/<button[^>]*aria-disabled="true"[^>]*>Apply the sample fix<\/button>/);
    expect(plain(html)).toContain("✓ applied");
  });
});

describe("the runner compares QA's recommendation with the run position at the decision", () => {
  const fix: RunnerAction = { type: "fix" };
  const refresh: RunnerAction = { type: "refresh-qa" };

  it("view.atReviewQa.comparesBeforeTheFirstClickInsideTheGateAboveItsButtons", () => {
    const html = markup(play(...TO_REVIEW_QA));
    const gate = html.indexOf("Gate <code>review-qa</code> is asking");
    const cue = html.indexOf("Compare before you click:");

    expect(textOf(play(...TO_REVIEW_QA))).toContain(
      "Compare before you click: QA recommends reject; the run is at review-qa, step index 9, status running.",
    );
    expect(cue).toBeGreaterThan(gate);
    expect(cue).toBeLessThan(html.indexOf(">Approve</button>"));
  });

  it("view.atReviewQa.saysAReportIsARecommendationTheGateNeverReadsAndWhatClosesTheRun", () => {
    const text = textOf(play(...TO_REVIEW_QA));

    expect(text).toContain("A report is a recommendation, not a decision: this gate never reads it.");
    expect(text).toContain("Reject parks the gate; only an Approve after Resume closes the run.");
  });

  it("view.atTheOtherGates.haveNoQaComparison", () => {
    for (const state of [play(next), play(next, approve, next), play(next, approve, next, approve, next)]) {
      expect(textOf(state)).not.toContain("Compare before you click");
      expect(textOf(state)).not.toContain("QA recommends");
    }
  });

  it("view.whenParked.comparesAgainAndOnlyTheQaSideChangesWhenQaRunsAgain", () => {
    const parked = parkedAtQa();
    const refreshed = reduce(reduce(parked, fix), refresh);

    expect(textOf(parked)).toContain("Compare: QA recommends reject; the run is at review-qa, step index 9, status paused.");
    expect(textOf(reduce(parked, fix))).toContain("Compare: QA recommends reject; the run is at review-qa, step index 9, status paused.");
    expect(textOf(refreshed)).toContain("Compare: QA recommends approve; the run is at review-qa, step index 9, status paused.");
  });

  it("view.afterResume.asksAgainWithTheRefreshedRecommendationAndTheSamePosition", () => {
    const resumed = reduce(reduce(reduce(parkedAtQa(), fix), refresh), { type: "resume" });

    expect(textOf(resumed)).toContain(
      "Compare before you click: QA recommends approve; the run is at review-qa, step index 9, status running.",
    );
  });

  it("view.workOutsideTheRun.namesRefreshQaAsTheSimulatedRerunOfQaReview", () => {
    expect(textOf(parkedAtQa())).toContain("then Refresh QA, the simulated rerun of qa-review.");
    expect(textOf(play(...TO_REVIEW_QA))).toContain("then Refresh QA, the simulated rerun of qa-review.");
  });

  it("view.qaRouting.saysRefreshQaIsTheSimulatedRerunAndTheRunDoesNotRewind", () => {
    const text = textOf(parkedAtQa());

    expect(text).toContain("Refresh QA is that simulated rerun");
    expect(text).toContain("The run itself does not rewind.");
  });
});

describe("the runner after resume, and at the end", () => {
  it("view.afterResume.showsTheSameGateUnansweredWithApproveAndRejectAndNoResume", () => {
    const resumed = reduce(parkedAtQa(), { type: "resume" });

    expect(buttonsOf(resumed)).toEqual(["Approve", "Reject", "Apply the sample fix", "Refresh QA"]);
    expect(textOf(resumed)).toContain("review-qa");
    expect(textOf(resumed)).toContain("Nothing was approved for you");
    expect(JSON.parse(stateJsonOf(resumed))).toMatchObject({ status: "running", current_step_id: "review-qa", current_step_index: 9 });
  });

  it("view.rejectingAgain.reParksTheRun", () => {
    const again = play(...TO_REVIEW_QA, reject, { type: "resume" }, reject);

    expect(JSON.parse(stateJsonOf(again))).toMatchObject({ status: "paused", current_step_id: "review-qa" });
    expect(buttonsOf(again)).toEqual(["Apply the sample fix", "Refresh QA", "Resume"]);
  });

  it("view.approvingAfterTheFix.completesTheRunInTheVirtualState", () => {
    const done = play(...TO_REVIEW_QA, reject, { type: "fix" }, { type: "refresh-qa" }, { type: "resume" }, approve);

    expect(buttonsOf(done)).toEqual([]);
    expect(JSON.parse(stateJsonOf(done))).toMatchObject({ status: "completed", current_step_id: "review-qa", current_step_index: 9 });
    expect(textOf(done)).toContain("Run completed");
  });

  it("view.rejectAtReviewEpic.parksTheRunAtReviewEpicAndShowsNoLaterStepDone", () => {
    const parked = play(next, reject);
    const text = textOf(parked);

    expect(JSON.parse(stateJsonOf(parked))).toMatchObject({ status: "paused", current_step_id: "review-epic", current_step_index: 1 });
    expect(text).toContain("Paused at review-epic");
    expect(buttonsOf(parked)).toEqual(["Resume"]);
    // Only epic is done: the run parked on the gate and did not skip it or run anything after it.
    expect(text.match(/✓ done/g)).toHaveLength(1);
  });

  it("view.rejectAtABaseGate.failsTheRunAndOffersNoControls", () => {
    const failed = play(next, approve, next, reject);

    expect(buttonsOf(failed)).toEqual([]);
    expect(textOf(failed)).toContain("Run failed at review-spec");
    expect(JSON.parse(stateJsonOf(failed))).toMatchObject({ status: "failed", current_step_id: "review-spec" });
  });
});

describe("the stateful runner", () => {
  it("workflowRunner.serverRendered.wrapsTheInitialViewAndNeedsNoWindowOrDocument", () => {
    const html = renderToStaticMarkup(createElement(WorkflowRunner));

    expect(plain(html)).toContain("Run next step");
    expect(html).toContain(markup(initialState()));
  });
});
