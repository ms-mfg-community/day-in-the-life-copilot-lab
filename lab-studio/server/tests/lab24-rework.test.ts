import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it, vi } from "vitest";

/**
 * The Lab 24 rework decision's pure logic (client/src/labs/sims/lab24/rework-logic.ts): what `taskstoissues` does with a task whose id is
 * already in an issue title, what a task that supersedes another does to its issue, where the rework event lands for each classification,
 * and how a second QA rejection counts. The simulation only draws this. That the rules it leans on are the real scripts' is
 * lab24-task-parity.test.ts's, lab24-approvals-parity.test.ts's and lab24-fixture-parity.test.ts's job; this file pins what the lab teaches.
 */

const here = dirname(fileURLToPath(import.meta.url));
const sims = resolve(here, "../../client/src/labs/sims/lab24");

interface Issue {
  title: string;
  state: "open" | "closed";
  supersedes?: string;
  key?: string;
}

interface Task {
  id: string;
  summary: string;
  supersedes?: string;
  correlation_key: string;
}

interface Projection {
  issues: Issue[];
  created: Issue[];
  skipped: { task: string; title: string; state: string }[];
  closed: string[];
}

interface Preview {
  target: string;
  notify: string;
  reviewers: string;
  status: string;
}

interface Handoff {
  route: {
    notify: string;
    surface: string;
    project_status: string;
    escalated_to: string | null;
    target: { kind: string; number: number } | null;
    reviewers: string[];
    correlation_key: string;
    classification: string | null;
  };
  preview: Preview;
  summary: string;
}

interface Counted {
  records: { verdict: string; gate: string; at: string }[];
  counts: { approve: number; reject: number; escalated: number };
  rework_rounds: number;
  max_rework_rounds: number;
  round_cap_reached: boolean;
}

interface Rework {
  titleOf: (task: Task) => string;
  project: (tasks: readonly Task[], issues: readonly Issue[]) => Projection;
  t014Issue: (state: "open" | "closed") => Issue;
  validateT016: () => { field: string; message: string }[];
  handoffFor: (classification: "implementation" | "spec-scope") => Handoff;
  QA_INPUTS: string[];
  QA_NOT_READ: string[];
  SECOND_QA_SHA: string;
  countWith: (posted: { duplicate: boolean; distinct: boolean }) => Counted;
  postedReject: (kind: "duplicate" | "distinct") => { id: number; state: string; submitted_at: string; body: string };
}

interface Fixture {
  T014: Task;
  T016: Task;
}

let rework: Rework;
let tasks: Fixture;

beforeAll(async () => {
  rework = await vi.importActual<Rework>(resolve(sims, "rework-logic.ts"));
  tasks = await vi.importActual<Fixture>(resolve(sims, "fixture-task.ts"));
});

describe("projecting a task into issues", () => {
  it("titleOf.aTask.isItsIdAColonAndItsDescriptionTheTitleRuleTheDedupeDependsOn", () => {
    expect(rework.titleOf(tasks.T014)).toBe("T014: Create the capacity rule");
    expect(rework.titleOf(tasks.T016)).toBe("T016: Fix the boundary");
  });

  it("project.t014AgainWithItsIssueOpen.createsNothingAndSkipsIt", () => {
    // Arrange: QA rejected T014, and its issue is still open.
    const issues = [rework.t014Issue("open")];

    // Act
    const result = rework.project([tasks.T014], issues);

    // Assert
    expect(result.created).toEqual([]);
    expect(result.skipped).toEqual([{ task: "T014", title: "T014: Create the capacity rule", state: "open" }]);
    expect(result.issues).toEqual(issues);
    expect(result.closed).toEqual([]);
  });

  it("project.t014AgainWithItsIssueClosed.stillCreatesNothingBecauseTheTitleStaysInTheTracker", () => {
    const result = rework.project([tasks.T014], [rework.t014Issue("closed")]);

    expect(result.created).toEqual([]);
    expect(result.skipped).toEqual([{ task: "T014", title: "T014: Create the capacity rule", state: "closed" }]);
  });

  it("project.t016WhichSupersedesT014.createsItsOwnIssueLinksTheOldOneAndClosesIt", () => {
    const result = rework.project([tasks.T016], [rework.t014Issue("open")]);

    expect(result.created).toEqual([
      { title: "T016: Fix the boundary", state: "open", supersedes: "T014", key: "001-enrollment-cap/rework/T016/3f9a2c1e" },
    ]);
    expect(result.skipped).toEqual([]);
    expect(result.closed).toEqual(["T014: Create the capacity rule"]);
    expect(result.issues.map((issue) => [issue.title, issue.state])).toEqual([
      ["T014: Create the capacity rule", "closed"],
      ["T016: Fix the boundary", "open"],
    ]);
  });

  it("project.theOldIssue.keepsItsTitleSoNothingRenamesTheHistory", () => {
    const [old] = rework.project([tasks.T016], [rework.t014Issue("open")]).issues;

    expect(old?.title).toBe("T014: Create the capacity rule");
  });

  it("project.t016WithT014sIssueAlreadyClosed.stillLinksItAndHasNothingToClose", () => {
    const result = rework.project([tasks.T016], [rework.t014Issue("closed")]);

    expect(result.created[0]?.supersedes).toBe("T014");
    expect(result.closed).toEqual([]);
    expect(result.issues[0]?.state).toBe("closed");
  });

  it("project.t016WithNoIssueForT014.isCreatedAndThereIsNothingToClose", () => {
    const result = rework.project([tasks.T016], []);

    expect(result.created).toHaveLength(1);
    expect(result.closed).toEqual([]);
  });

  it("project.t016ProjectedTwice.isSkippedTheSecondTimeBecauseItsIdIsNowInATitleToo", () => {
    const first = rework.project([tasks.T016], [rework.t014Issue("open")]);

    const second = rework.project([tasks.T016], first.issues);

    expect(second.created).toEqual([]);
    expect(second.skipped.map((one) => one.task)).toEqual(["T016"]);
  });

  it("project.anIssueRenamedSoItsTitleNoLongerHoldsTheId.isNotSeenAndTheTaskIsProjectedAgain", () => {
    // Caveat 4 of the lab: taskstoissues matches by title only.
    const renamed: Issue = { title: "Capacity rule (renamed)", state: "open" };

    const result = rework.project([tasks.T014], [renamed]);

    expect(result.created).toHaveLength(1);
    expect(result.skipped).toEqual([]);
  });

  it("project.anIdThatOnlySharesDigitsWithAnother.isNotTheSameTask", () => {
    const other: Issue = { title: "T0145: Something else", state: "open" };

    expect(rework.project([tasks.T014], [other]).created).toHaveLength(1);
  });

  it("project.anyInput.isNeverChanged", () => {
    const issues = [rework.t014Issue("open")];
    const before = JSON.stringify(issues);

    rework.project([tasks.T016, tasks.T014], issues);

    expect(JSON.stringify(issues)).toBe(before);
  });
});

describe("validating T016", () => {
  it("validateT016.theFixturesReworkTask.passesBesideT014", () => {
    expect(rework.validateT016()).toEqual([]);
  });
});

describe("where the rework event lands", () => {
  it("handoffFor.implementation.isDanaOnCopilotCliWithTheReworkStatusOnPr42", () => {
    const { route, preview, summary } = rework.handoffFor("implementation");

    expect(route).toMatchObject({
      notify: "dana-dev",
      surface: "Copilot CLI",
      project_status: "Rework",
      escalated_to: null,
      target: { kind: "pr", number: 42 },
      classification: "implementation",
      correlation_key: "001-enrollment-cap/rework/T016/3f9a2c1e",
    });
    expect(summary).toBe("PR #42 → Dana / Rework");
    expect(preview).toEqual({
      target: "PR #42",
      notify: "Dana (dana-dev) · Copilot CLI",
      reviewers: "Blake (blake-lead), Dana (dana-dev)",
      status: "Rework",
    });
  });

  it("handoffFor.implementation.leavesQaOutOfTheReviewersBecauseQaIsTheActor", () => {
    expect(rework.handoffFor("implementation").route.reviewers).toEqual(["blake-lead", "dana-dev"]);
  });

  it("handoffFor.specScope.routesToBlakeOnThePullRequestAndEscalatesToHimBeforeQaResumes", () => {
    const { route, preview, summary } = rework.handoffFor("spec-scope");

    expect(route).toMatchObject({
      notify: "blake-lead",
      surface: "Pull request",
      project_status: "Spec re-review",
      escalated_to: "@blake-lead",
      target: { kind: "pr", number: 42 },
      classification: "spec-scope",
    });
    expect(summary).toBe("PR #42 → Blake / Spec re-review");
    expect(preview.notify).toBe("Blake (blake-lead) · Pull request");
  });
});

describe("fresh QA", () => {
  it("qaInputs.areTheSpecTheDiffAndTasksMd", () => {
    expect(rework.QA_INPUTS).toEqual(["specs/001-enrollment-cap/spec.md", "the PR #42 diff", "specs/001-enrollment-cap/tasks.md"]);
  });

  it("qaNotRead.areTheImplementersSummaryTheChatAndThePrDescription", () => {
    expect(rework.QA_NOT_READ).toEqual(["the implementer's summary", "the chat transcript", "the PR description"]);
  });
});

describe("a second QA rejection", () => {
  it("countWith.nothingPosted.isTheSeededRoundOneOfTwo", () => {
    const counted = rework.countWith({ duplicate: false, distinct: false });

    expect(counted.records).toHaveLength(5);
    expect(counted.rework_rounds).toBe(1);
    expect(counted.round_cap_reached).toBe(false);
  });

  it("countWith.theSameRejectPostedAgain.doesNotUseUpRoundTwo", () => {
    const counted = rework.countWith({ duplicate: true, distinct: false });

    expect(counted.records).toHaveLength(5);
    expect(counted.counts).toEqual({ approve: 4, reject: 1, escalated: 0 });
    expect(counted.rework_rounds).toBe(1);
    expect(counted.round_cap_reached).toBe(false);
  });

  it("countWith.aDistinctValidSecondReject.isRecordSixAndReachesTheCap", () => {
    const counted = rework.countWith({ duplicate: false, distinct: true });

    expect(counted.records).toHaveLength(6);
    expect(counted.counts).toEqual({ approve: 4, reject: 2, escalated: 0 });
    expect(counted.rework_rounds).toBe(2);
    expect(counted.max_rework_rounds).toBe(2);
    expect(counted.round_cap_reached).toBe(true);
  });

  it("countWith.bothPosted.stillReachesTheCapWithTheRepeatCountedOnce", () => {
    const counted = rework.countWith({ duplicate: true, distinct: true });

    expect(counted.records).toHaveLength(6);
    expect(counted.rework_rounds).toBe(2);
    expect(counted.round_cap_reached).toBe(true);
  });

  it("postedReject.theRepeat.isTheSeedsOwnReviewWordForWordPostedLater", () => {
    const repeat = rework.postedReject("duplicate");

    expect(repeat.state).toBe("CHANGES_REQUESTED");
    expect(repeat.body).toContain("Rejecting: FR-002 fails at the boundary (`<=` should be `<`). Implementation rework, T016.");
    expect(repeat.submitted_at > "2026-05-07T11:08:15Z").toBe(true);
  });

  it("postedReject.theDistinctOne.carriesANewBlobShaFromFreshQaRereadingTheWork", () => {
    const distinct = rework.postedReject("distinct");

    expect(distinct.body).toContain(rework.SECOND_QA_SHA);
    expect(distinct.body).not.toContain("6267cc8c4ca917d6e090d433ec2afd86cebcb408");
    expect(rework.SECOND_QA_SHA).toMatch(/^[0-9a-f]{40}$/);
    expect(distinct.id).not.toBe(rework.postedReject("duplicate").id);
  });
});
