import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Upstream-only drift test for the Lab 24 approvals simulation. It reads the real fixtures and runs the real counter, approvals.mjs, as
 * the oracle, and fails when the TypeScript port (client/src/labs/sims/lab24/approvals-logic.ts) or the projection of the PR snapshot
 * (fixture-approvals.ts) disagrees with them. The simulation reproduces the lab; this keeps it so.
 *
 * The script runs in Node itself, in one child process per question: it opens with a `#!/usr/bin/env node` line, which Node reads and
 * the test runner's own module transform does not. The script exports `count` and `marker` only; the checks for one marker are inside it,
 * so a single posted item is asked about as a snapshot of one.
 */

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "../../..");
const fixtures = resolve(repo, "labs/fixtures/lab24");
const sims = resolve(here, "../../client/src/labs/sims/lab24");
const APPROVALS_SCRIPT = pathToFileURL(resolve(fixtures, "scripts/approvals.mjs")).href;

const readText = (path: string): string => readFileSync(path, "utf8").replace(/\r\n/g, "\n");
const viaJson = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

interface Json {
  [key: string]: unknown;
}

interface Roles extends Json {
  gates: Record<string, string>;
  max_rework_rounds: number;
}

interface Item extends Json {
  id: number;
  body?: string | null;
  user?: { login: string };
}

interface Snapshot {
  comments?: Item[];
  reviews?: Item[];
}

type Answer = { value: unknown } | { error: string };

interface Call {
  fn: "count" | "marker";
  args: unknown[];
}

/** Ask approvals.mjs: each call is made in order, and an exception comes back as its message. */
function askOracle(calls: readonly Call[]): Answer[] {
  const program = [
    `import { readFileSync } from "node:fs";`,
    `import * as oracle from ${JSON.stringify(APPROVALS_SCRIPT)};`,
    `const calls = JSON.parse(readFileSync(0, "utf8"));`,
    `const answer = ({ fn, args }) => { try { return { value: oracle[fn](...args) }; } catch (error) { return { error: error.message }; } };`,
    `process.stdout.write(JSON.stringify(calls.map(answer)));`,
  ].join(" ");
  const stdout = execFileSync(process.execPath, ["--input-type=module", "-e", program], {
    input: JSON.stringify(calls),
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  return JSON.parse(stdout) as Answer[];
}

const valueOf = (answer: Answer | undefined): unknown => {
  if (!answer || "error" in answer) throw new Error(`the oracle failed: ${JSON.stringify(answer)}`);
  return answer.value;
};

interface Found {
  record?: Json;
  invalid?: Json;
}

interface Port {
  count: (input: Snapshot, roles: Roles) => Json;
  checkPosted: (posted: { kind: "comment" | "review"; item: Item }, roles: Roles) => Found[];
  markersOf: (body: string | null | undefined) => string[];
}

let port: Port;
let snapshot: Snapshot & { comments: Item[]; reviews: Item[] };
let realSnapshot: Snapshot & { comments: Item[]; reviews: Item[] };
let roles: Roles;
let projection: { DANA_MARKER_ID: number; CASEY_APPROVED_REVIEW_ID: number };

beforeAll(async () => {
  port = await vi.importActual<Port>(resolve(sims, "approvals-logic.ts"));
  const fixture = await vi.importActual<
    { PR_SNAPSHOT: Snapshot & { comments: Item[]; reviews: Item[] } } & typeof projection
  >(resolve(sims, "fixture-approvals.ts"));
  snapshot = fixture.PR_SNAPSHOT;
  projection = fixture;
  realSnapshot = JSON.parse(readText(resolve(fixtures, "approvals/pr-comments.json"))) as typeof realSnapshot;
  roles = JSON.parse(readText(resolve(fixtures, "roles.json"))) as Roles;
});

describe("the projection is the fixture", () => {
  it("prSnapshot.isPrCommentsJsonWithNothingAddedDroppedOrReworded", () => {
    expect(viaJson(snapshot)).toEqual(realSnapshot);
  });

  it("prSnapshot.hasThreeCommentsAndFourReviews", () => {
    expect(realSnapshot.comments).toHaveLength(3);
    expect(realSnapshot.reviews).toHaveLength(4);
  });

  it("markerBodies.areBuiltTheWayApprovalsMjsPrintsAMarkerSoTheTextRoundTrips", () => {
    // Arrange: every body in the real file, split into the prose and the marker the script would print for the claim inside it.
    const bodies = [...realSnapshot.comments, ...realSnapshot.reviews].map((item) => String(item.body));
    const claims = bodies.map((body) => JSON.parse(port.markersOf(body)[0] ?? "null") as unknown);

    // Act
    const printed = askOracle(claims.map((claim) => ({ fn: "marker", args: [claim] }))).map(valueOf);

    // Assert
    bodies.forEach((body, at) => {
      expect(body.endsWith(String(printed[at])), body).toBe(true);
    });
  });

  it("theTwoAttempts.areDanasCommentAndCaseysApprovedStateReviewInTheRealFile", () => {
    const dana = realSnapshot.comments.find((item) => item.id === projection.DANA_MARKER_ID);
    const casey = realSnapshot.reviews.find((item) => item.id === projection.CASEY_APPROVED_REVIEW_ID);

    expect(dana?.user?.login).toBe("dana-dev");
    expect(String(dana?.body)).toContain('"approver":"casey-qa"');
    expect(casey).toMatchObject({ user: { login: "casey-qa" }, state: "APPROVED" });
    expect(String(casey?.body)).toContain('"verdict":"reject"');
  });
});

describe("the port counts the seed the way approvals.mjs does", () => {
  it("count.theRealSnapshot.isTheOraclesWholeResultAndTheFixturesFiveRecords", () => {
    const [answer] = askOracle([{ fn: "count", args: [realSnapshot, roles] }]);
    const oracle = valueOf(answer) as Json;

    const counted = viaJson(port.count(snapshot, roles));

    expect(counted).toEqual(oracle);
    expect(counted.records).toEqual(JSON.parse(readText(resolve(fixtures, "approvals/approvals-of-record.json"))));
    expect(counted).toMatchObject({
      counts: { approve: 4, reject: 1, escalated: 0 },
      rework_rounds: 1,
      max_rework_rounds: 2,
      round_cap_reached: false,
    });
  });

  it("count.theRealSnapshot.hasTwoInvalidMarkersTheLabNames", () => {
    const [answer] = askOracle([{ fn: "count", args: [realSnapshot, roles] }]);

    const { invalid } = valueOf(answer) as { invalid: { author: string; reason: string }[] };

    expect(invalid.map((entry) => [entry.author, entry.reason])).toEqual([
      ["dana-dev", "approver casey-qa is not the author dana-dev"],
      ["casey-qa", "review state APPROVED contradicts reject"],
    ]);
  });
});

// ── a matrix of snapshots the seed does not contain ──────────────────────────────────────────────────────────────────────────────

const QA_KEY = "001-enrollment-cap/qa-review/-/3f9a2c1e";
const QA_SHA = "6267cc8c4ca917d6e090d433ec2afd86cebcb408";
const NEW_SHA = "0123456789abcdef0123456789abcdef01234567";

const marker = (claim: Json): string => `<!-- contoso-approval ${JSON.stringify(claim)} -->`;
const qaClaim = (change: Json = {}): Json => ({
  correlation_key: QA_KEY,
  gate: "review-qa",
  run_id: "3f9a2c1e",
  verdict: "reject",
  approver: "casey-qa",
  artifact_sha: QA_SHA,
  ...change,
});
const planClaim = (change: Json = {}): Json => ({
  correlation_key: "001-enrollment-cap/plan/-/3f9a2c1e",
  gate: "review-plan",
  run_id: "3f9a2c1e",
  verdict: "approve",
  approver: "blake-lead",
  artifact_sha: "b73b6949c572eee4bd978acea33dd0ea1ff58396",
  ...change,
});

const review = (id: number, login: string | undefined, state: string | undefined, at: string, body: string | null): Item => ({
  id,
  ...(login ? { user: { login } } : {}),
  ...(state ? { state } : {}),
  submitted_at: at,
  body,
});
const comment = (id: number, login: string | undefined, at: string, body: string | null): Item => ({
  id,
  ...(login ? { user: { login } } : {}),
  created_at: at,
  body,
});

const AT = "2026-05-08T10:00:00Z";

/** One valid-looking review by casey-qa whose marker is changed by `change`, with the state the platform gives it. */
const caseyWith = (change: Json, state = "CHANGES_REQUESTED"): Snapshot => ({
  reviews: [review(1, "casey-qa", state, AT, `Rejecting.\n\n${marker(qaClaim(change))}`)],
});

/** An unrelated claim made by Blake as a comment, with `change` applied. */
const blakeWith = (change: Json): Snapshot => ({
  comments: [comment(2, "blake-lead", AT, marker(planClaim(change)))],
});

const dropSha = (claim: Json): Json => {
  const { artifact_sha: _gone, ...rest } = claim;
  return rest;
};

const MARKER_CHANGES: readonly Json[] = [
  {},
  { correlation_key: "enrollment-cap/qa-review" },
  { correlation_key: "001-enrollment-cap/plan/-/3f9a2c1e" },
  { correlation_key: "001-enrollment-cap/qa-review/T014/3f9a2c1e" },
  { correlation_key: "002-other/qa-review/-/3f9a2c1e" },
  { correlation_key: 5 },
  { correlation_key: null },
  { gate: "review-prod" },
  { gate: "review-plan" },
  { gate: 5 },
  { gate: null },
  { run_id: "deadbeef" },
  { run_id: 5 },
  { verdict: "maybe" },
  { verdict: null },
  { verdict: "approve" },
  { approver: "dana-dev" },
  { approver: 5 },
  { artifact_sha: "abc123" },
  { artifact_sha: null },
  { artifact_sha: 5 },
  { escalated_to: "blake-lead" },
  { escalated_to: "@blake-lead" },
  { escalated_to: "@contoso/team" },
  { escalated_to: "" },
  { escalated_to: 5 },
  { escalated_to: null },
  { unexpected: "extra fields are ignored" },
];

const STATES: readonly string[] = ["CHANGES_REQUESTED", "APPROVED", "COMMENTED", "DISMISSED", "PENDING"];

const BODIES: readonly (string | null)[] = [
  null,
  "",
  "LGTM, merging.",
  "<!-- contoso-approval {not json} -->",
  "<!-- contoso-approval -->",
  `<!--contoso-approval ${JSON.stringify(qaClaim())}-->`,
  `<!--   contoso-approval   ${JSON.stringify(qaClaim())}   -->`,
  `<!-- contoso-approval\n${JSON.stringify(qaClaim(), null, 2)}\n-->`,
  `<!-- contoso-approval {"note":"a } inside a string","correlation_key":"${QA_KEY}"} -->`,
  `${marker(qaClaim())}\n${marker(qaClaim({ approver: "dana-dev" }))}`,
  `${marker(qaClaim())}\n${marker(qaClaim())}`,
  `${marker(qaClaim())}\n${marker(qaClaim({ artifact_sha: NEW_SHA }))}`,
  `<!-- some other comment -->\n${marker(qaClaim())}`,
];

function snapshots(): Snapshot[] {
  const duplicate = review(11, "casey-qa", "CHANGES_REQUESTED", "2026-05-08T09:00:00Z", `Again.\n\n${marker(qaClaim())}`);
  const second = review(12, "casey-qa", "CHANGES_REQUESTED", "2026-05-08T13:20:00Z", `Fresh QA.\n\n${marker(qaClaim({ artifact_sha: NEW_SHA }))}`);
  const early = review(13, "casey-qa", "CHANGES_REQUESTED", "2026-05-06T09:00:00Z", `Earlier.\n\n${marker(qaClaim())}`);
  const escalated = review(14, "casey-qa", "CHANGES_REQUESTED", "2026-05-08T13:20:00Z", `Scope.\n\n${marker(qaClaim({ artifact_sha: NEW_SHA, escalated_to: "@blake-lead" }))}`);
  const withReviews = (...extra: Item[]): Snapshot => ({ ...snapshot, reviews: [...snapshot.reviews, ...extra] });
  const sameInstant = (id: number, gate: string, stage: string, who: string): Item =>
    comment(id, who, AT, marker({ ...planClaim(), correlation_key: `001-enrollment-cap/${stage}/-/3f9a2c1e`, gate, approver: who }));
  return [
    snapshot,
    {},
    { comments: [], reviews: [] },
    { comments: snapshot.comments },
    { reviews: snapshot.reviews },
    ...MARKER_CHANGES.map((change) => caseyWith(change)),
    ...MARKER_CHANGES.map((change) => blakeWith(change)),
    caseyWith({ artifact_sha: undefined as unknown as string }),
    { reviews: [review(3, "casey-qa", "CHANGES_REQUESTED", AT, `Rejecting.\n\n${marker(dropSha(qaClaim()))}`)] },
    ...STATES.flatMap((state) => [caseyWith({}, state), caseyWith({ verdict: "approve" }, state)]),
    { reviews: [review(4, "casey-qa", undefined, AT, marker(qaClaim()))] },
    ...BODIES.map((body) => ({ reviews: [review(5, "casey-qa", "CHANGES_REQUESTED", AT, body)] })),
    ...BODIES.map((body) => ({ comments: [comment(6, "casey-qa", AT, body)] })),
    { comments: [comment(7, undefined, AT, marker(qaClaim()))] },
    { reviews: [review(8, undefined, "CHANGES_REQUESTED", AT, marker(qaClaim()))] },
    { comments: [comment(9, "casey-qa", AT, marker(qaClaim()))] },
    withReviews(duplicate),
    withReviews(second),
    withReviews(early),
    withReviews(duplicate, second),
    withReviews(second, early),
    withReviews(escalated),
    withReviews(duplicate, escalated),
    { ...snapshot, comments: [...snapshot.comments, comment(15, "casey-qa", "2026-05-08T14:00:00Z", marker(qaClaim({ artifact_sha: NEW_SHA })))] },
    { comments: [sameInstant(20, "review-plan", "plan", "blake-lead"), sameInstant(21, "review-spec", "feature-spec", "blake-lead")] },
    { comments: [sameInstant(22, "review-spec", "feature-spec", "blake-lead")], reviews: [review(23, "blake-lead", "APPROVED", AT, marker({ ...planClaim(), correlation_key: "001-enrollment-cap/feature-spec/-/3f9a2c1e", gate: "review-spec" }))] },
  ];
}

describe("the port makes the same decisions as approvals.mjs", () => {
  it("count.everySnapshotInTheMatrix.isTheOraclesWholeResult", () => {
    // Arrange
    const asked = snapshots();

    // Act
    const answers = askOracle(asked.map((input) => ({ fn: "count", args: [input, roles] })));

    // Assert
    asked.forEach((input, at) => {
      expect(viaJson(port.count(input, roles)), JSON.stringify(input)).toEqual(valueOf(answers[at]));
    });
    expect(asked.length).toBeGreaterThan(100);
  });

  it("count.aRoleTableWithADifferentCap.movesWhereTheCapIsReached", () => {
    const caps: Roles[] = [1, 2, 3].map((cap) => ({ ...roles, max_rework_rounds: cap }));
    const second = {
      ...snapshot,
      reviews: [
        ...snapshot.reviews,
        review(12, "casey-qa", "CHANGES_REQUESTED", "2026-05-08T13:20:00Z", marker(qaClaim({ artifact_sha: NEW_SHA }))),
      ],
    };

    const answers = askOracle(caps.map((rules) => ({ fn: "count", args: [second, rules] })));

    caps.forEach((rules, at) => {
      expect(viaJson(port.count(second, rules))).toEqual(valueOf(answers[at]));
    });
  });

  it("count.aRoleTableWithADifferentGateOwner.changesWhichMarkersCount", () => {
    const swapped: Roles = { ...roles, gates: { ...roles.gates, "review-qa": "dana-dev" } };

    const [answer] = askOracle([{ fn: "count", args: [snapshot, swapped] }]);

    expect(viaJson(port.count(snapshot, swapped))).toEqual(valueOf(answer));
  });

  it("checkPosted.everyItemInTheSeedOnItsOwn.isWhatTheOracleMakesOfASnapshotOfJustThatItem", () => {
    // Arrange
    const posted: { kind: "comment" | "review"; item: Item }[] = [
      ...snapshot.comments.map((item) => ({ kind: "comment" as const, item })),
      ...snapshot.reviews.map((item) => ({ kind: "review" as const, item })),
    ];
    const alone = (entry: (typeof posted)[number]): Snapshot =>
      entry.kind === "comment" ? { comments: [entry.item] } : { reviews: [entry.item] };

    // Act
    const answers = askOracle(posted.map((entry) => ({ fn: "count", args: [alone(entry), roles] })));

    // Assert
    posted.forEach((entry, at) => {
      const oracle = valueOf(answers[at]) as { records: Json[]; invalid: Json[] };
      const found = viaJson(port.checkPosted(entry, roles));
      expect(found.flatMap((one) => (one.record ? [one.record] : [])), String(entry.item.id)).toEqual(oracle.records);
      expect(found.flatMap((one) => (one.invalid ? [one.invalid] : [])), String(entry.item.id)).toEqual(oracle.invalid);
    });
  });

  it("checkPosted.theMarkerMatrixOnItsOwn.isWhatTheOracleMakesOfASnapshotOfJustThatReview", () => {
    const asked = [...MARKER_CHANGES.map((change) => caseyWith(change)), ...STATES.map((state) => caseyWith({}, state))];

    const answers = askOracle(asked.map((input) => ({ fn: "count", args: [input, roles] })));

    asked.forEach((input, at) => {
      const oracle = valueOf(answers[at]) as { records: Json[]; invalid: Json[] };
      const [item] = input.reviews ?? [];
      const found = viaJson(port.checkPosted({ kind: "review", item: item as Item }, roles));
      expect(found.flatMap((one) => (one.record ? [one.record] : [])), JSON.stringify(item)).toEqual(oracle.records);
      expect(found.flatMap((one) => (one.invalid ? [one.invalid] : [])), JSON.stringify(item)).toEqual(oracle.invalid);
    });
  });
});
