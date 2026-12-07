import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it, vi } from "vitest";

/**
 * The Lab 24 approvals timeline's pure logic (client/src/labs/sims/lab24/approvals-state.ts and approvals-view.ts): what each of the three
 * actions does, what each row of the Issue #101 / PR #42 timeline says about itself, and what is on file. The component only draws this.
 * That the counter is approvals.mjs is lab24-approvals-parity.test.ts's job; this file pins what the learner is shown.
 */

const here = dirname(fileURLToPath(import.meta.url));
const sims = resolve(here, "../../client/src/labs/sims/lab24");

interface State {
  tried: readonly number[];
  counted: boolean;
}

type Action = { type: "try"; id: number } | { type: "count" };

interface Verdict {
  tone: "ok" | "bad";
  tag: string;
  text: string;
}

interface Row {
  id: number;
  kind: "comment" | "review";
  author: string;
  state: string | undefined;
  at: string;
  body: string;
  verdict: Verdict | undefined;
}

interface View {
  groups: { heading: string; rows: Row[] }[];
  recordsOnFile: number;
  records: { gate: string; verdict: string; approver: string; source: string }[];
  summary: { records: number; invalid: number; approve: number; reject: number; escalated: number; round: string } | undefined;
}

interface StateModule {
  TRIES: number[];
  initialApprovals: State;
  approvalsReducer: (state: State, action: Action) => State;
}

interface ViewModule {
  viewOf: (state: State) => View;
  messageFor: (action: Action, state: State) => string;
  tagOf: (reason: string) => string;
}

let model: StateModule;
let views: ViewModule;

beforeAll(async () => {
  model = await vi.importActual<StateModule>(resolve(sims, "approvals-state.ts"));
  views = await vi.importActual<ViewModule>(resolve(sims, "approvals-view.ts"));
});

const DANA = 9002;
const CASEY_APPROVED = 7003;
const run = (...actions: Action[]): State => actions.reduce(model.approvalsReducer, model.initialApprovals);
const rowOf = (view: View, id: number): Row => {
  const found = view.groups.flatMap((group) => group.rows).find((row) => row.id === id);
  if (!found) throw new Error(`no row ${id}`);
  return found;
};

describe("what the learner can do", () => {
  it("tries.areDanasMarkerAndCaseysApprovedStateReviewAndNothingElse", () => {
    expect(model.TRIES).toEqual([DANA, CASEY_APPROVED]);
  });

  it("initialApprovals.hasTriedNothingAndCountedNothing", () => {
    expect(model.initialApprovals).toEqual({ tried: [], counted: false });
  });

  it("try.aMarker.isRecordedOnceAndInTheOrderItWasTried", () => {
    expect(run({ type: "try", id: CASEY_APPROVED }, { type: "try", id: DANA }).tried).toEqual([CASEY_APPROVED, DANA]);
    expect(run({ type: "try", id: DANA }, { type: "try", id: DANA }).tried).toEqual([DANA]);
  });

  it("try.anItemThatIsNotOneOfTheTwoAttempts.changesNothing", () => {
    const before = model.initialApprovals;

    expect(model.approvalsReducer(before, { type: "try", id: 9001 })).toBe(before);
    expect(model.approvalsReducer(before, { type: "try", id: 12345 })).toBe(before);
  });

  it("count.theCompleteSeed.isCountedOnceAndKeepsWhatWasTried", () => {
    const counted = run({ type: "try", id: DANA }, { type: "count" }, { type: "count" });

    expect(counted).toEqual({ tried: [DANA], counted: true });
  });
});

describe("the timeline before anything is tried", () => {
  it("groups.theEpicsIssueCommentIsOnIssue101AndTheOtherSixItemsAreOnPr42", () => {
    const { groups } = views.viewOf(model.initialApprovals);

    expect(groups.map((group) => group.heading)).toEqual(["Issue #101", "PR #42"]);
    expect(groups[0]?.rows.map((row) => row.id)).toEqual([9001]);
    expect(groups[1]?.rows).toHaveLength(6);
  });

  it("rows.areOldestFirstByThePlatformsTimestampsSoTheForgeryAndTheRealRejectSitAtTheEnd", () => {
    const rows = views.viewOf(model.initialApprovals).groups.flatMap((group) => group.rows);

    expect(rows.map((row) => row.id)).toEqual([9001, 7001, 9003, 7002, 9002, 7003, 7004]);
    expect(rows.map((row) => row.at)).toEqual([...rows.map((row) => row.at)].sort());
  });

  it("rows.carryOnlyWhatGithubSays_authorKindStateAndTime", () => {
    const view = views.viewOf(model.initialApprovals);

    expect(rowOf(view, DANA)).toMatchObject({ kind: "comment", author: "dana-dev", state: undefined, at: "2026-05-06T16:25:00Z" });
    expect(rowOf(view, CASEY_APPROVED)).toMatchObject({ kind: "review", author: "casey-qa", state: "APPROVED", at: "2026-05-07T11:07:02Z" });
    expect(rowOf(view, 7004)).toMatchObject({ kind: "review", author: "casey-qa", state: "CHANGES_REQUESTED" });
  });

  it("body.theMarkerBodyIsTheProseThenTheMarkerPrettyPrintedAndKeepsTheClaimNamingCasey", () => {
    const { body } = rowOf(views.viewOf(model.initialApprovals), DANA);

    expect(body.startsWith("QA is slow today, approving so I can merge.\n\n<!-- contoso-approval {\n")).toBe(true);
    expect(body).toContain('  "approver": "casey-qa",');
    expect(body).toContain('  "gate": "review-qa",');
    expect(body.endsWith("\n} -->")).toBe(true);
  });

  it("verdicts.noRowHasOneYet", () => {
    const rows = views.viewOf(model.initialApprovals).groups.flatMap((group) => group.rows);

    expect(rows.filter((row) => row.verdict !== undefined)).toEqual([]);
  });

  it("recordsOnFile.isZeroAndNothingIsSummarised", () => {
    const view = views.viewOf(model.initialApprovals);

    expect(view.recordsOnFile).toBe(0);
    expect(view.records).toEqual([]);
    expect(view.summary).toBeUndefined();
  });
});

describe("try Dana's marker", () => {
  it("row.isAnAuthorMismatchSayingWhoWroteItAndWhoItNamed", () => {
    const view = views.viewOf(run({ type: "try", id: DANA }));

    expect(rowOf(view, DANA).verdict).toEqual({
      tone: "bad",
      tag: "Author mismatch",
      text: "approver casey-qa is not the author dana-dev. No record.",
    });
  });

  it("records.noneIsAdded", () => {
    const view = views.viewOf(run({ type: "try", id: DANA }));

    expect(view.recordsOnFile).toBe(0);
    expect(view.records).toEqual([]);
    expect(view.summary).toBeUndefined();
  });

  it("everyOtherRow.isLeftAlone", () => {
    const rows = views.viewOf(run({ type: "try", id: DANA })).groups.flatMap((group) => group.rows);

    expect(rows.filter((row) => row.verdict !== undefined).map((row) => row.id)).toEqual([DANA]);
  });
});

describe("try Casey's APPROVED review", () => {
  it("row.isAVerdictStateMismatchNamingTheStateAndTheVerdict", () => {
    const view = views.viewOf(run({ type: "try", id: CASEY_APPROVED }));

    expect(rowOf(view, CASEY_APPROVED).verdict).toEqual({
      tone: "bad",
      tag: "Verdict/state mismatch",
      text: "review state APPROVED contradicts reject. No record.",
    });
  });

  it("records.noneIsAddedAndTheAuthenticChangesRequestedReviewIsNotYetCounted", () => {
    const view = views.viewOf(run({ type: "try", id: CASEY_APPROVED }));

    expect(view.recordsOnFile).toBe(0);
    expect(rowOf(view, 7004).verdict).toBeUndefined();
  });

  it("bothAttempts.leaveZeroRecordsAndTwoRejectedRows", () => {
    const view = views.viewOf(run({ type: "try", id: DANA }, { type: "try", id: CASEY_APPROVED }));
    const rows = view.groups.flatMap((group) => group.rows);

    expect(view.recordsOnFile).toBe(0);
    expect(rows.filter((row) => row.verdict?.tone === "bad").map((row) => row.id)).toEqual([DANA, CASEY_APPROVED]);
  });
});

describe("count the complete seed", () => {
  const counted = (): View => views.viewOf(run({ type: "count" }));

  it("summary.isFiveRecordsTwoInvalidFourOneZeroRoundOneOfTwo", () => {
    expect(counted().summary).toEqual({ records: 5, invalid: 2, approve: 4, reject: 1, escalated: 0, round: "1 of 2" });
    expect(counted().recordsOnFile).toBe(5);
  });

  it("records.areTheFiveGatesOldestFirstWithApproverAndPlatformSource", () => {
    expect(counted().records).toEqual([
      { gate: "review-epic", verdict: "approve", approver: "avery-pm", source: "comment" },
      { gate: "review-spec", verdict: "approve", approver: "blake-lead", source: "pr-review" },
      { gate: "review-plan", verdict: "approve", approver: "blake-lead", source: "comment" },
      { gate: "review-tasks", verdict: "approve", approver: "blake-lead", source: "pr-review" },
      { gate: "review-qa", verdict: "reject", approver: "casey-qa", source: "pr-review" },
    ]);
  });

  it("rows.everyRowSaysWhyItCountedOrWhyItDidNot", () => {
    const view = counted();

    expect(rowOf(view, 9001).verdict).toEqual({ tone: "ok", tag: "Record 1", text: "" });
    expect(rowOf(view, 7001).verdict).toEqual({ tone: "ok", tag: "Record 2", text: "" });
    expect(rowOf(view, 9003).verdict).toEqual({ tone: "ok", tag: "Record 3", text: "" });
    expect(rowOf(view, 7002).verdict).toEqual({ tone: "ok", tag: "Record 4", text: "" });
    expect(rowOf(view, 7004).verdict).toEqual({ tone: "ok", tag: "Record 5", text: "" });
    expect(rowOf(view, DANA).verdict).toMatchObject({ tone: "bad", tag: "Author mismatch" });
    expect(rowOf(view, CASEY_APPROVED).verdict).toMatchObject({ tone: "bad", tag: "Verdict/state mismatch" });
  });

  it("theAuthenticQaRejection.isRecordFiveAndTheOnlyRejection", () => {
    const view = counted();

    expect(view.records.filter((record) => record.verdict === "reject")).toHaveLength(1);
    expect(rowOf(view, 7004).verdict?.tag).toBe("Record 5");
  });

  it("countingAfterTheTries.givesTheSameResultAsCountingFirst", () => {
    const after = views.viewOf(run({ type: "try", id: DANA }, { type: "try", id: CASEY_APPROVED }, { type: "count" }));

    expect(after).toEqual(counted());
  });
});

describe("what the live region says", () => {
  it("messageFor.tryDana.saysItIsNotCountedWhyAndThatNoRecordWasAdded", () => {
    expect(views.messageFor({ type: "try", id: DANA }, run({ type: "try", id: DANA }))).toBe(
      "Dana's marker is not counted. Author mismatch: approver casey-qa is not the author dana-dev. No record added.",
    );
  });

  it("messageFor.tryCasey.saysTheStateContradictsTheVerdict", () => {
    expect(views.messageFor({ type: "try", id: CASEY_APPROVED }, run({ type: "try", id: CASEY_APPROVED }))).toBe(
      "Casey's APPROVED review is not counted. Verdict/state mismatch: review state APPROVED contradicts reject. No record added.",
    );
  });

  it("messageFor.count.saysTheWholeResultInOneSentenceEach", () => {
    expect(views.messageFor({ type: "count" }, run({ type: "count" }))).toBe(
      "Counted the complete seed: 5 records, 2 invalid. Approve 4, reject 1, escalated 0. Rework round 1 of 2.",
    );
  });

  it("tagOf.namesEachKindOfMismatchTheCounterReports", () => {
    expect(views.tagOf("approver casey-qa is not the author dana-dev")).toBe("Author mismatch");
    expect(views.tagOf("review state APPROVED contradicts reject")).toBe("Verdict/state mismatch");
    expect(views.tagOf("dana-dev does not own review-qa (owner casey-qa)")).toBe("Not the gate owner");
    expect(views.tagOf("artifact_sha is not a git blob SHA")).toBe("Not counted");
  });
});
