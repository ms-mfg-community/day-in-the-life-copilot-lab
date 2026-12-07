import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it, vi } from "vitest";

/**
 * The Lab 24 rework simulation's pure logic (client/src/labs/sims/lab24/rework-state.ts and rework-view.ts): what each choice does, what
 * the learner is shown for it, and what the live region says. The component only draws this. The rules it leans on are lab24-rework.test.ts's.
 */

const here = dirname(fileURLToPath(import.meta.url));
const sims = resolve(here, "../../client/src/labs/sims/lab24");

type Classification = "implementation" | "spec-scope";

interface State {
  choice: "none" | "again" | "new";
  next: "none" | "resume" | "qa";
  classification: Classification;
  duplicate: boolean;
  distinct: boolean;
}

type Action =
  | { type: "choose"; choice: "again" | "new" }
  | { type: "next"; next: "resume" | "qa" }
  | { type: "classify"; classification: Classification }
  | { type: "post"; kind: "duplicate" | "distinct" };

interface View {
  scenario: string;
  choice: string;
  again?: { headline: string; rows: { issue: string; text: string }[]; created: number };
  supersede?: {
    validator: string;
    issues: { title: string; state: string; note: string }[];
    key: string;
    context: string;
    constraint: string;
    preview: { target: string; notify: string; reviewers: string; status: string };
  };
  next?: { kind: string; headline: string; reads: string[]; notRead: string[]; then: string };
  alternatives: {
    classification: Classification;
    handoff: { line: string; escalated: string | undefined; resumes: string };
    posted: { duplicate: boolean; distinct: boolean };
    counted: { records: number; rejects: number; round: string; capReached: boolean; text: string };
  };
}

interface Model {
  initialRework: State;
  reworkReducer: (state: State, action: Action) => State;
}

interface Views {
  viewOf: (state: State) => View;
  messageFor: (action: Action, state: State) => string;
}

let model: Model;
let views: Views;

beforeAll(async () => {
  model = await vi.importActual<Model>(resolve(sims, "rework-state.ts"));
  views = await vi.importActual<Views>(resolve(sims, "rework-view.ts"));
});

const run = (...actions: Action[]): State => actions.reduce(model.reworkReducer, model.initialRework);
const NEW: Action = { type: "choose", choice: "new" };
const AGAIN: Action = { type: "choose", choice: "again" };

describe("what the learner can do", () => {
  it("initialRework.hasChosenNothingAndLooksAtTheImplementationClassification", () => {
    expect(model.initialRework).toEqual({ choice: "none", next: "none", classification: "implementation", duplicate: false, distinct: false });
  });

  it("choose.eitherTask.isChosenAndChoosingItAgainChangesNothing", () => {
    expect(run(AGAIN).choice).toBe("again");
    expect(run(NEW).choice).toBe("new");
    const chosen = run(NEW);
    expect(model.reworkReducer(chosen, NEW)).toBe(chosen);
  });

  it("choose.theOtherTask.startsTheNextMoveOver", () => {
    expect(run(NEW, { type: "next", next: "qa" }, AGAIN).next).toBe("none");
    expect(run(NEW, { type: "next", next: "qa" }, AGAIN, NEW).next).toBe("none");
  });

  it("next.afterT016IsAdded.isChosenOnceAndTheOtherReplacesIt", () => {
    expect(run(NEW, { type: "next", next: "resume" }).next).toBe("resume");
    expect(run(NEW, { type: "next", next: "resume" }, { type: "next", next: "qa" }).next).toBe("qa");
    const resumed = run(NEW, { type: "next", next: "resume" });
    expect(model.reworkReducer(resumed, { type: "next", next: "resume" })).toBe(resumed);
  });

  it("next.beforeT016IsAdded.isNotOfferedSoItChangesNothing", () => {
    for (const before of [run(), run(AGAIN)]) {
      expect(model.reworkReducer(before, { type: "next", next: "resume" })).toBe(before);
      expect(model.reworkReducer(before, { type: "next", next: "qa" })).toBe(before);
    }
  });

  it("classify.eitherClassification.isChosenAndTheSameOneAgainChangesNothing", () => {
    expect(run({ type: "classify", classification: "spec-scope" }).classification).toBe("spec-scope");
    expect(model.reworkReducer(model.initialRework, { type: "classify", classification: "implementation" })).toBe(model.initialRework);
  });

  it("post.eachSecondRejection.isPostedAndWithdrawnByPostingItAgain", () => {
    expect(run({ type: "post", kind: "duplicate" }).duplicate).toBe(true);
    expect(run({ type: "post", kind: "duplicate" }, { type: "post", kind: "duplicate" }).duplicate).toBe(false);
    expect(run({ type: "post", kind: "distinct" }).distinct).toBe(true);
    expect(run({ type: "post", kind: "duplicate" }, { type: "post", kind: "distinct" })).toMatchObject({ duplicate: true, distinct: true });
  });
});

describe("the view before anything is chosen", () => {
  it("scenario.isTheFailedCapacityScenarioFromQasFinding", () => {
    expect(views.viewOf(model.initialRework).scenario).toBe(
      "Record 5 (casey-qa, CHANGES_REQUESTED) rejected T014: capacity 2, two enrolled, and T014 accepted a third (FR-002).",
    );
  });

  it("outcome.hasNothingYet", () => {
    const view = views.viewOf(model.initialRework);

    expect(view.choice).toBe("none");
    expect(view.again).toBeUndefined();
    expect(view.supersede).toBeUndefined();
    expect(view.next).toBeUndefined();
  });

  it("alternatives.startAtTheSeededRoundWithTheImplementationHandOff", () => {
    const { alternatives } = views.viewOf(model.initialRework);

    expect(alternatives.classification).toBe("implementation");
    expect(alternatives.handoff).toEqual({
      line: "PR #42 → Dana / Rework",
      escalated: undefined,
      resumes: "Dana reworks it under a new task; QA resumes after.",
    });
    expect(alternatives.counted).toEqual({
      records: 5,
      rejects: 1,
      round: "1 of 2",
      capReached: false,
      text: "5 records, 1 QA rejection, round 1 of 2.",
    });
  });
});

describe("project T014 again", () => {
  it("again.createsNothingAndSkipsItWhetherItsIssueIsOpenOrClosed", () => {
    const { again, choice } = views.viewOf(run(AGAIN));

    expect(choice).toBe("again");
    expect(again?.headline).toBe("Project T014 again creates nothing.");
    expect(again?.created).toBe(0);
    expect(again?.rows).toEqual([
      { issue: "open", text: "Its issue is open: T014 is skipped, 0 created." },
      { issue: "closed", text: "Its issue is closed: T014 is skipped, 0 created." },
    ]);
  });

  it("again.hasNoNewTaskAndNothingToDoNext", () => {
    const view = views.viewOf(run(AGAIN));

    expect(view.supersede).toBeUndefined();
    expect(view.next).toBeUndefined();
  });
});

describe("add and validate T016", () => {
  it("supersede.isAValidDistinctTaskThatLinksAndClosesTheOldIssueUnderTheReworkKey", () => {
    const { supersede, again } = views.viewOf(run(NEW));

    expect(again).toBeUndefined();
    expect(supersede?.validator).toBe("T016 passes the validator: it supersedes T014.");
    expect(supersede?.issues).toEqual([
      { title: "T014: Create the capacity rule", state: "closed", note: "closed, title unchanged" },
      { title: "T016: Fix the boundary", state: "new", note: "new, links the T014 issue with Supersedes" },
    ]);
    expect(supersede?.key).toBe("001-enrollment-cap/rework/T016/3f9a2c1e");
  });

  it("supersede.theNewPrompt.carriesQasFindingAndATighterConstraint", () => {
    const { supersede } = views.viewOf(run(NEW));

    expect(supersede?.context).toBe("specs/001-enrollment-cap/qa-review.md");
    expect(supersede?.constraint).toBe("Change the comparison only. Do not touch the tests to make them pass.");
  });

  it("supersede.theStagedPreview.isDanaOnCopilotCliWithTheReworkStatusOnPr42", () => {
    const { supersede } = views.viewOf(run(NEW));

    expect(supersede?.preview).toEqual({
      target: "PR #42",
      notify: "Dana (dana-dev) · Copilot CLI",
      reviewers: "Blake (blake-lead), Dana (dana-dev)",
      status: "Rework",
    });
  });

  it("next.beforeTheLearnerPicksOne.isStillNothing", () => {
    expect(views.viewOf(run(NEW)).next).toBeUndefined();
  });
});

describe("resume only, and start fresh QA", () => {
  it("resumeOnly.asksTheGateAgainAndDoesNotRunQaSoTheRejectionStands", () => {
    const { next } = views.viewOf(run(NEW, { type: "next", next: "resume" }));

    expect(next?.kind).toBe("resume");
    expect(next?.headline).toBe("Resume only asks the gate again; does not run QA.");
    expect(next?.then).toBe("review-qa asks again with no new verdict on file, so the rejection stands: round 1 of 2.");
    expect(next?.reads).toEqual([]);
  });

  it("startFreshQa.readsTheSpecTheDiffAndTasksMdAndNotTheChatOrTheSummary", () => {
    const { next } = views.viewOf(run(NEW, { type: "next", next: "qa" }));

    expect(next?.kind).toBe("qa");
    expect(next?.headline).toBe("Start fresh QA (after Dana applies T016): a new process, not this chat.");
    expect(next?.reads).toEqual(["specs/001-enrollment-cap/spec.md", "the PR #42 diff", "specs/001-enrollment-cap/tasks.md"]);
    expect(next?.notRead).toEqual(["the implementer's summary", "the chat transcript", "the PR description"]);
    expect(next?.then).toBe("Then record its verdict, post the approval of record and resume.");
  });
});

describe("the alternatives", () => {
  it("scopeChange.routesToBlakeOnPr42AndEscalatesToHimBeforeQaResumes", () => {
    const { alternatives } = views.viewOf(run({ type: "classify", classification: "spec-scope" }));

    expect(alternatives.classification).toBe("spec-scope");
    expect(alternatives.handoff).toEqual({
      line: "PR #42 → Blake / Spec re-review",
      escalated: "@blake-lead",
      resumes: "Blake re-reviews the change on the PR before QA resumes.",
    });
  });

  it("scopeChange.doesNotChangeWhatT016SaysBecauseItIsAnotherBranch", () => {
    const before = views.viewOf(run(NEW));
    const after = views.viewOf(run(NEW, { type: "classify", classification: "spec-scope" }));

    expect(after.supersede).toEqual(before.supersede);
  });

  it("theSameRejectPostedAgain.isOneRecordSoRoundTwoIsNotUsedUp", () => {
    const { counted } = views.viewOf(run({ type: "post", kind: "duplicate" })).alternatives;

    expect(counted).toEqual({
      records: 5,
      rejects: 1,
      round: "1 of 2",
      capReached: false,
      text: "5 records, 1 QA rejection, round 1 of 2. The same decision posted twice is one record.",
    });
  });

  it("aDistinctValidSecondReject.reachesTheCapAndT016sStopRuleSaysWhatHappensNext", () => {
    const { counted } = views.viewOf(run({ type: "post", kind: "distinct" })).alternatives;

    expect(counted).toEqual({
      records: 6,
      rejects: 2,
      round: "2 of 2",
      capReached: true,
      text: "6 records, 2 QA rejections, round 2 of 2. Cap reached. T016's stop rule: Round 2 of 2. If QA rejects again, escalate to the review-spec owner.",
    });
  });

  it("bothPosted.reachesTheCapWithTheRepeatNotCountedAgain", () => {
    const { counted } = views.viewOf(run({ type: "post", kind: "duplicate" }, { type: "post", kind: "distinct" })).alternatives;

    expect(counted).toMatchObject({ records: 6, rejects: 2, round: "2 of 2", capReached: true });
  });

  it("aPostedReviewThatIsWithdrawn.putsTheSeededRoundBack", () => {
    const { counted } = views.viewOf(run({ type: "post", kind: "distinct" }, { type: "post", kind: "distinct" })).alternatives;

    expect(counted).toMatchObject({ records: 5, round: "1 of 2", capReached: false });
  });
});

describe("what the live region says", () => {
  const said = (action: Action, ...before: Action[]): string => views.messageFor(action, run(...before, action));

  it("messageFor.projectT014Again.saysNothingWasCreatedAndWhy", () => {
    expect(said(AGAIN)).toBe("Project T014 again creates nothing: T014 is in an issue title, open or closed, so it is skipped.");
  });

  it("messageFor.addT016.saysWhatWasCreatedClosedAndWhereTheHandOffLands", () => {
    expect(said(NEW)).toBe(
      "T016 passes the validator and supersedes T014. One issue created, T014's issue closed. Staged preview, nothing applied: PR #42, Dana, Copilot CLI, Rework.",
    );
  });

  it("messageFor.resumeOnly.saysItAsksTheGateAgainAndDoesNotRunQa", () => {
    expect(said({ type: "next", next: "resume" }, NEW)).toBe("Resume only asks the gate again; does not run QA. The rejection stands: round 1 of 2.");
  });

  it("messageFor.startFreshQa.saysWhatItReadsAndWhatItDoesNot", () => {
    expect(said({ type: "next", next: "qa" }, NEW)).toBe(
      "Fresh QA reads the spec, the diff and tasks.md, not the implementer's summary or the chat.",
    );
  });

  it("messageFor.classify.saysWhereItLandsAndWhenQaResumes", () => {
    expect(said({ type: "classify", classification: "spec-scope" })).toBe(
      "Classified as spec-scope. PR #42 → Blake / Spec re-review. Blake re-reviews the change on the PR before QA resumes.",
    );
  });

  it("messageFor.postingADuplicateReject.saysRoundTwoIsNotUsedUp", () => {
    expect(said({ type: "post", kind: "duplicate" })).toBe(
      "Posted a duplicate reject. 5 records, 1 QA rejection, round 1 of 2. The same decision posted twice is one record.",
    );
  });

  it("messageFor.postingADistinctSecondReject.saysTheCapIsReached", () => {
    expect(said({ type: "post", kind: "distinct" })).toContain("round 2 of 2. Cap reached.");
  });

  it("messageFor.withdrawingAPostedReview.saysSo", () => {
    expect(said({ type: "post", kind: "distinct" }, { type: "post", kind: "distinct" })).toBe(
      "Withdrew a distinct second reject. 5 records, 1 QA rejection, round 1 of 2.",
    );
  });
});
