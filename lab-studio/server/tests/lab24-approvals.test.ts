import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it, vi } from "vitest";

/**
 * The Lab 24 approvals counter ported to TypeScript (client/src/labs/sims/lab24/approvals-logic.ts), tested directly: what counts as a
 * decision of record, what is thrown out and why, the same decision posted twice, and the rework-round cap. That the port agrees with
 * the real approvals.mjs on every input is lab24-approvals-parity.test.ts's job; this file pins what the lab teaches about each case.
 */

const here = dirname(fileURLToPath(import.meta.url));
const sims = resolve(here, "../../client/src/labs/sims/lab24");

interface Roles {
  max_rework_rounds: number;
  gates: Record<string, string>;
}

interface Comment {
  id: number;
  html_url: string;
  user: { login: string; type?: string };
  created_at: string;
  body: string;
}

interface Review {
  id: number;
  html_url: string;
  user: { login: string; type?: string };
  state: string;
  submitted_at: string;
  body: string;
}

interface Snapshot {
  comments: Comment[];
  reviews: Review[];
}

interface ApprovalRecord {
  correlation_key: string;
  gate: string;
  run_id: string;
  verdict: string;
  approver: string;
  artifact_sha: string | null;
  source: string;
  at: string;
  escalated_to?: string;
}

interface Invalid {
  author?: string;
  correlation_key?: unknown;
  reason: string;
}

type Found = { record: ApprovalRecord } | { invalid: Invalid };

interface Counted {
  records: ApprovalRecord[];
  invalid: Invalid[];
  counts: { approve: number; reject: number; escalated: number };
  rework_rounds: number;
  max_rework_rounds: number;
  round_cap_reached: boolean;
}

interface Posted {
  kind: "comment" | "review";
  item: Comment | Review;
}

interface Port {
  count: (input: Snapshot, roles: Roles) => Counted;
  collect: (
    body: string,
    author: string | undefined,
    at: string,
    source: string,
    gates: Record<string, string>,
    review?: Review,
  ) => Found[];
  checkPosted: (posted: Posted, roles: Roles) => Found[];
  markersOf: (body: string) => string[];
  proseOf: (body: string | null | undefined) => string;
}

let port: Port;
let snapshot: Snapshot;
let roles: Roles;

beforeAll(async () => {
  port = await vi.importActual<Port>(resolve(sims, "approvals-logic.ts"));
  ({ PR_SNAPSHOT: snapshot } = await vi.importActual<{ PR_SNAPSHOT: Snapshot }>(resolve(sims, "fixture-approvals.ts")));
  ({ ROLES: roles } = await vi.importActual<{ ROLES: Roles }>(resolve(sims, "fixture-roles.ts")));
});

const QA_KEY = "001-enrollment-cap/qa-review/-/3f9a2c1e";
const QA_SHA = "6267cc8c4ca917d6e090d433ec2afd86cebcb408";
const SECOND_QA_SHA = "0123456789abcdef0123456789abcdef01234567";

/** The marker a gate owner pastes into a review or comment, as approvals.mjs --record prints it. */
const marker = (claim: object): string => `<!-- contoso-approval ${JSON.stringify(claim)} -->`;

const claim = (change: object = {}): object => ({
  correlation_key: QA_KEY,
  gate: "review-qa",
  run_id: "3f9a2c1e",
  verdict: "reject",
  approver: "casey-qa",
  artifact_sha: QA_SHA,
  ...change,
});

const review = (id: number, login: string, state: string, at: string, body: string): Review => ({
  id,
  html_url: `https://github.com/contoso-internal/contoso-university/pull/42#pullrequestreview-${id}`,
  user: { login, type: "User" },
  state,
  submitted_at: at,
  body,
});

const comment = (id: number, login: string, at: string, body: string): Comment => ({
  id,
  html_url: `https://github.com/contoso-internal/contoso-university/pull/42#issuecomment-${id}`,
  user: { login, type: "User" },
  created_at: at,
  body,
});

const caseyReject = (id: number, at: string, change: object = {}): Review =>
  review(id, "casey-qa", "CHANGES_REQUESTED", at, `Rejecting again.\n\n${marker(claim(change))}`);

const withExtra = (extra: Review): Snapshot => ({ ...snapshot, reviews: [...snapshot.reviews, extra] });

const reasonsOf = (found: readonly Found[]): string[] =>
  found.flatMap((entry) => ("invalid" in entry ? [entry.invalid.reason] : []));

describe("the seeded snapshot, counted whole", () => {
  it("count.theSeededSnapshot.isFiveRecordsTwoInvalidFourApproveOneRejectNoneEscalatedRoundOneOfTwo", () => {
    // Arrange: the snapshot GitHub returned for Issue #101 and PR #42, with two forged markers in it.

    // Act
    const counted = port.count(snapshot, roles);

    // Assert
    expect(counted.records).toHaveLength(5);
    expect(counted.invalid).toHaveLength(2);
    expect(counted.counts).toEqual({ approve: 4, reject: 1, escalated: 0 });
    expect(counted.rework_rounds).toBe(1);
    expect(counted.max_rework_rounds).toBe(2);
    expect(counted.round_cap_reached).toBe(false);
  });

  it("count.theSeededSnapshot.listsTheFiveGatesOldestFirstByThePlatformsTimestamps", () => {
    const counted = port.count(snapshot, roles);

    expect(counted.records.map((record) => record.gate)).toEqual([
      "review-epic",
      "review-spec",
      "review-plan",
      "review-tasks",
      "review-qa",
    ]);
    expect(counted.records.map((record) => record.at)).toEqual([
      "2026-05-04T14:31:09Z",
      "2026-05-04T16:12:30Z",
      "2026-05-05T09:50:44Z",
      "2026-05-05T11:02:16Z",
      "2026-05-07T11:08:15Z",
    ]);
  });

  it("count.theSeededSnapshot.takesSourceAndTimeFromThePlatformSoAnEpicCommentIsACommentAndASpecReviewIsAPrReview", () => {
    const [epic, spec] = port.count(snapshot, roles).records;

    expect(epic).toMatchObject({ gate: "review-epic", source: "comment", approver: "avery-pm" });
    expect(spec).toMatchObject({ gate: "review-spec", source: "pr-review", approver: "blake-lead" });
  });

  it("count.theSeededSnapshot.theOneRejectionIsCaseysChangesRequestedReviewAndNotHerApprovedStateOne", () => {
    const rejects = port.count(snapshot, roles).records.filter((record) => record.verdict === "reject");

    expect(rejects).toHaveLength(1);
    expect(rejects[0]).toMatchObject({ gate: "review-qa", approver: "casey-qa", source: "pr-review", at: "2026-05-07T11:08:15Z" });
  });

  it("count.theSeededSnapshot.namesWhyDanasMarkerAndCaseysApprovedReviewWereThrownOut", () => {
    const { invalid } = port.count(snapshot, roles);

    expect(invalid).toEqual([
      { author: "dana-dev", correlation_key: QA_KEY, reason: "approver casey-qa is not the author dana-dev" },
      { author: "casey-qa", correlation_key: QA_KEY, reason: "review state APPROVED contradicts reject" },
    ]);
  });
});

describe("trying one posted item adds no record", () => {
  const posted = (kind: "comment" | "review", id: number): Posted => {
    const item = [...snapshot.comments, ...snapshot.reviews].find((candidate) => candidate.id === id);
    if (!item) throw new Error(`the snapshot has no item ${id}`);
    return { kind, item };
  };

  it("checkPosted.danasComment.isAnAuthorMismatchAndNoRecord", () => {
    const found = port.checkPosted(posted("comment", 9002), roles);

    expect(found).toEqual([
      { invalid: { author: "dana-dev", correlation_key: QA_KEY, reason: "approver casey-qa is not the author dana-dev" } },
    ]);
  });

  it("checkPosted.caseysApprovedStateReview.isAVerdictStateMismatchAndNoRecord", () => {
    const found = port.checkPosted(posted("review", 7003), roles);

    expect(found).toEqual([
      { invalid: { author: "casey-qa", correlation_key: QA_KEY, reason: "review state APPROVED contradicts reject" } },
    ]);
  });

  it("checkPosted.caseysChangesRequestedReview.isTheOneRecordThatCounts", () => {
    const found = port.checkPosted(posted("review", 7004), roles);

    expect(found).toEqual([
      {
        record: {
          correlation_key: QA_KEY,
          gate: "review-qa",
          run_id: "3f9a2c1e",
          verdict: "reject",
          approver: "casey-qa",
          artifact_sha: QA_SHA,
          source: "pr-review",
          at: "2026-05-07T11:08:15Z",
        },
      },
    ]);
  });

  it("checkPosted.theEpicIssueComment.isARecordFromTheCommentSource", () => {
    const [found] = port.checkPosted(posted("comment", 9001), roles);

    expect(found).toMatchObject({ record: { gate: "review-epic", source: "comment", at: "2026-05-04T14:31:09Z" } });
  });

  it("checkPosted.anyItem.leavesTheSnapshotAndItsCountsAlone", () => {
    const before = JSON.stringify(snapshot);

    for (const id of [9001, 9002, 7003, 7004]) port.checkPosted(posted(id < 9000 ? "review" : "comment", id), roles);

    expect(JSON.stringify(snapshot)).toBe(before);
    expect(port.count(snapshot, roles).records).toHaveLength(5);
  });
});

describe("the other reasons a marker is thrown out", () => {
  const checkReview = (change: object, state = "CHANGES_REQUESTED", login = "casey-qa"): string[] =>
    reasonsOf(
      port.checkPosted(
        { kind: "review", item: review(8001, login, state, "2026-05-08T10:00:00Z", marker(claim(change))) },
        roles,
      ),
    );

  it("collect.aBodyWithNoMarker.hasNothingToCount", () => {
    expect(port.collect("LGTM, merging.", "dana-dev", "2026-05-08T10:00:00Z", "comment", roles.gates)).toEqual([]);
  });

  it("collect.aBodyWithTwoMarkers.givesOneOutcomeEach", () => {
    const body = `${marker(claim())}\n${marker(claim({ approver: "dana-dev" }))}`;

    const found = port.collect(body, "casey-qa", "2026-05-08T10:00:00Z", "comment", roles.gates);

    expect(found).toHaveLength(2);
    expect(found.map((entry) => ("record" in entry ? "record" : "invalid"))).toEqual(["record", "invalid"]);
  });

  it("collect.aMarkerThatIsNotJson.isRefusedWithoutACorrelationKey", () => {
    const found = port.collect("<!-- contoso-approval {not json} -->", "casey-qa", "2026-05-08T10:00:00Z", "comment", roles.gates);

    expect(found).toEqual([{ invalid: { author: "casey-qa", reason: "marker is not JSON" } }]);
  });

  it("problem.theApproverIsTheAuthorButDoesNotOwnTheGate.isRefusedNamingTheOwner", () => {
    const found = port.collect(
      marker(claim({ approver: "dana-dev" })),
      "dana-dev",
      "2026-05-08T10:00:00Z",
      "comment",
      roles.gates,
    );

    expect(reasonsOf(found)).toEqual(["dana-dev does not own review-qa (owner casey-qa)"]);
  });

  it("problem.aKeyThatBreaksTheLab25Contract.isRefused", () => {
    expect(checkReview({ correlation_key: "enrollment-cap/qa-review" })).toEqual([
      "correlation_key does not match the Lab 25 key contract",
    ]);
  });

  it("problem.aGateThatIsNotInTheRoleTable.isRefused", () => {
    expect(checkReview({ gate: "review-prod" })).toEqual(["unknown gate review-prod"]);
  });

  it("problem.aKeyForADifferentStageThanTheGate.isRefusedNamingTheStageTheGateNeeds", () => {
    expect(checkReview({ correlation_key: "001-enrollment-cap/plan/-/3f9a2c1e" })).toEqual([
      "correlation_key must be <feature>/qa-review/-/<run> for review-qa",
    ]);
  });

  it("problem.aRunIdThatIsNotTheKeysRun.isRefused", () => {
    expect(checkReview({ run_id: "deadbeef" })).toEqual(["run_id deadbeef does not match the key"]);
  });

  it("problem.aVerdictThatIsNeitherApproveNorReject.isRefused", () => {
    expect(checkReview({ verdict: "maybe" })).toEqual(["verdict maybe is not approve|reject"]);
  });

  it("problem.anArtifactShaThatIsNotABlobSha.isRefusedAndNullIsAllowed", () => {
    expect(checkReview({ artifact_sha: "abc123" })).toEqual(["artifact_sha is not a git blob SHA"]);
    expect(checkReview({ artifact_sha: null })).toEqual([]);
  });

  it("problem.aReviewStateThatContradictsTheVerdict.isRefusedBothWays", () => {
    expect(checkReview({ verdict: "reject" }, "APPROVED")).toEqual(["review state APPROVED contradicts reject"]);
    expect(checkReview({ verdict: "approve" }, "CHANGES_REQUESTED")).toEqual([
      "review state CHANGES_REQUESTED contradicts approve",
    ]);
    expect(checkReview({ verdict: "approve" }, "COMMENTED")).toEqual(["review state COMMENTED contradicts approve"]);
  });

  it("problem.anEscalationThatDoesNotNameAnOwner.isRefused", () => {
    expect(checkReview({ escalated_to: "blake-lead" })).toEqual(["escalated_to must be @owner"]);
    expect(checkReview({ escalated_to: "@blake-lead" })).toEqual([]);
  });

  it("problem.theAuthorChecksComeBeforeTheStateCheck.soAForgedApprovedReviewIsAnAuthorMismatchFirst", () => {
    expect(checkReview({ approver: "casey-qa", verdict: "reject" }, "APPROVED", "dana-dev")).toEqual([
      "approver casey-qa is not the author dana-dev",
    ]);
  });
});

describe("the same decision twice, and the cap on rework rounds", () => {
  it("count.theSameRejectPostedAgain.isOneRecordSoRoundTwoIsNotUsedUp", () => {
    // Arrange: casey-qa posts the identical review a second time, later.
    const again = withExtra(caseyReject(7010, "2026-05-08T09:00:00Z"));

    // Act
    const counted = port.count(again, roles);

    // Assert
    expect(counted.records).toHaveLength(5);
    expect(counted.records.filter((record) => record.verdict === "reject")).toHaveLength(1);
    expect(counted.rework_rounds).toBe(1);
    expect(counted.round_cap_reached).toBe(false);
    expect(counted.invalid).toHaveLength(2);
  });

  it("count.theRepeatedReject.keepsTheEarliestPostSoTheRecordTimeDoesNotMove", () => {
    const counted = port.count(withExtra(caseyReject(7010, "2026-05-08T09:00:00Z")), roles);

    expect(counted.records.find((record) => record.verdict === "reject")?.at).toBe("2026-05-07T11:08:15Z");
  });

  it("count.theRepeatedRejectPostedFirst.stillKeepsTheEarliestNotTheOneListedFirst", () => {
    const earlier = caseyReject(7000, "2026-05-07T09:00:00Z");

    const counted = port.count(withExtra(earlier), roles);

    expect(counted.records.find((record) => record.verdict === "reject")?.at).toBe("2026-05-07T09:00:00Z");
    expect(counted.rework_rounds).toBe(1);
  });

  it("count.aDistinctValidSecondReject.isASecondRecordSoTheCapIsReached", () => {
    // Arrange: fresh QA re-reads the work, so its qa-review.md has a new blob SHA.
    const second = withExtra(caseyReject(7011, "2026-05-08T13:20:00Z", { artifact_sha: SECOND_QA_SHA }));

    // Act
    const counted = port.count(second, roles);

    // Assert
    expect(counted.records.filter((record) => record.verdict === "reject")).toHaveLength(2);
    expect(counted.counts).toEqual({ approve: 4, reject: 2, escalated: 0 });
    expect(counted.rework_rounds).toBe(2);
    expect(counted.round_cap_reached).toBe(true);
  });

  it("count.aSecondRejectThatIsInvalid.doesNotUseUpTheRound", () => {
    const forged = withExtra(
      review(7012, "casey-qa", "APPROVED", "2026-05-08T13:20:00Z", marker(claim({ artifact_sha: SECOND_QA_SHA }))),
    );

    const counted = port.count(forged, roles);

    expect(counted.rework_rounds).toBe(1);
    expect(counted.round_cap_reached).toBe(false);
    expect(counted.invalid).toHaveLength(3);
  });

  it("count.aRejectThatEscalatesToTheSpecOwner.isCountedAsEscalatedAndKeepsTheOwnerOnItsRecord", () => {
    const escalated = withExtra(caseyReject(7013, "2026-05-08T13:20:00Z", { artifact_sha: SECOND_QA_SHA, escalated_to: "@blake-lead" }));

    const counted = port.count(escalated, roles);

    expect(counted.counts.escalated).toBe(1);
    expect(counted.records.find((record) => record.escalated_to)?.escalated_to).toBe("@blake-lead");
  });

  it("count.aCommentThatApprovesTheSameGateTwice.isOneRecord", () => {
    const approve = (id: number, at: string): Comment =>
      comment(id, "blake-lead", at, marker({ ...(claim() as object), correlation_key: "001-enrollment-cap/plan/-/3f9a2c1e", gate: "review-plan", verdict: "approve", approver: "blake-lead", artifact_sha: null }));
    const input: Snapshot = { comments: [approve(1, "2026-05-05T10:00:00Z"), approve(2, "2026-05-05T11:00:00Z")], reviews: [] };

    const counted = port.count(input, roles);

    expect(counted.records).toHaveLength(1);
    expect(counted.records[0]?.at).toBe("2026-05-05T10:00:00Z");
  });

  it("count.anEmptySnapshot.countsNothingAndNeverReachesTheCap", () => {
    expect(port.count({ comments: [], reviews: [] }, roles)).toEqual({
      records: [],
      invalid: [],
      counts: { approve: 0, reject: 0, escalated: 0 },
      rework_rounds: 0,
      max_rework_rounds: 2,
      round_cap_reached: false,
    });
  });
});

describe("markersOf: what a body claims, before anything checks it", () => {
  it("markersOf.aBodyWithProseAndAMarker.givesTheMarkersJsonText", () => {
    const body = `QA is slow today, approving so I can merge.\n\n${marker(claim())}`;

    expect(port.markersOf(body)).toEqual([JSON.stringify(claim())]);
  });

  it("markersOf.aBodyWithNoMarker.givesNone", () => {
    expect(port.markersOf("Looks good.")).toEqual([]);
  });

  it("proseOf.aBodyWithAMarker.isTheWordsAroundItAndNothingOfTheMarker", () => {
    expect(port.proseOf(`QA is slow today, approving so I can merge.\n\n${marker(claim())}`)).toBe(
      "QA is slow today, approving so I can merge.",
    );
    expect(port.proseOf(`Before.\n${marker(claim())}\nAfter.`)).toBe("Before.\n\nAfter.");
  });

  it("proseOf.aBodyWithNoMarkerOrNoBody.isItselfOrEmpty", () => {
    expect(port.proseOf("Looks good.")).toBe("Looks good.");
    expect(port.proseOf(null)).toBe("");
  });
});
