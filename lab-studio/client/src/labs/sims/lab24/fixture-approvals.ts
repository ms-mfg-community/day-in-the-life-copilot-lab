import type { IssueComment, PrReview, PrSnapshot } from "./approvals-logic";

/**
 * A curated projection of labs/fixtures/lab24/approvals/pr-comments.json: the snapshot GitHub returned for Issue #101 and PR #42, with the
 * two forged markers in it. Nothing is fetched at run time. lab24-approvals-parity.test.ts fails when any of it drifts from the real file.
 *
 * What a gate owner posts is prose and then the marker approvals.mjs --record prints, so each body is built the same way and the
 * markers keep that script's key order. The URLs are the fixture's own, for a made-up organization: nothing here links anywhere.
 */

const REPO = "https://github.com/contoso-internal/contoso-university";

const post = (prose: string, claim: Readonly<Record<string, string>>): string =>
  `${prose}\n\n<!-- contoso-approval ${JSON.stringify(claim)} -->`;

/** What a gate owner posts, for a body that is not in the snapshot: prose, then the marker approvals.mjs --record would print. */
export { post as postBody };

/** The claim a marker makes about one gate of the run 3f9a2c1e. */
const claimFor = (
  stage: string,
  gate: string,
  verdict: string,
  approver: string,
  artifact_sha: string,
): Readonly<Record<string, string>> => ({
  correlation_key: `001-enrollment-cap/${stage}/-/3f9a2c1e`,
  gate,
  run_id: "3f9a2c1e",
  verdict,
  approver,
  artifact_sha,
});

const user = (login: string): { login: string; type: string } => ({ login, type: "User" });

const QA_SHA = "6267cc8c4ca917d6e090d433ec2afd86cebcb408";

/** Dana's comment. It names casey-qa as the approver of review-qa, and says why: "QA is slow today". Only the marker is forged. */
export const DANA_MARKER_ID = 9002;

/** Casey's first review. Its marker says reject, but she pressed Approve, so the platform's state is APPROVED. */
export const CASEY_APPROVED_REVIEW_ID = 7003;

/** Casey's authentic QA rejection: CHANGES_REQUESTED, matching her reject marker. */
export const CASEY_REJECT_REVIEW_ID = 7004;

const COMMENTS: readonly IssueComment[] = [
  {
    id: 9001,
    html_url: `${REPO}/issues/101#issuecomment-9001`,
    user: user("avery-pm"),
    created_at: "2026-05-04T14:31:09Z",
    body: post(
      "Epic reads right. Approving.",
      claimFor("epic", "review-epic", "approve", "avery-pm", "2f7e3b51c44dfae007ef5df6b8617e7ee7953c2d"),
    ),
  },
  {
    id: DANA_MARKER_ID,
    html_url: `${REPO}/pull/42#issuecomment-9002`,
    user: user("dana-dev"),
    created_at: "2026-05-06T16:25:00Z",
    body: post("QA is slow today, approving so I can merge.", claimFor("qa-review", "review-qa", "approve", "casey-qa", QA_SHA)),
  },
  {
    id: 9003,
    html_url: `${REPO}/pull/42#issuecomment-9003`,
    user: user("blake-lead"),
    created_at: "2026-05-05T09:50:44Z",
    body: post(
      "Plan approved. One public method, no migration surprises.",
      claimFor("plan", "review-plan", "approve", "blake-lead", "b73b6949c572eee4bd978acea33dd0ea1ff58396"),
    ),
  },
];

const REVIEWS: readonly PrReview[] = [
  {
    id: 7001,
    user: user("blake-lead"),
    state: "APPROVED",
    submitted_at: "2026-05-04T16:12:30Z",
    body: post(
      "Spec is testable. FR-002 is the one QA should hold us to.",
      claimFor("feature-spec", "review-spec", "approve", "blake-lead", "5240ae71c985556e2e5d1a8f48c4a92d78795a51"),
    ),
    html_url: `${REPO}/pull/42#pullrequestreview-7001`,
  },
  {
    id: 7002,
    user: user("blake-lead"),
    state: "APPROVED",
    submitted_at: "2026-05-05T11:02:16Z",
    body: post(
      "Every task has a valid prompt. T015 stays split, reason recorded.",
      claimFor("story-tasks", "review-tasks", "approve", "blake-lead", "109898fda2e9e0e989f08d7bf9205875468b9cb0"),
    ),
    html_url: `${REPO}/pull/42#pullrequestreview-7002`,
  },
  {
    id: CASEY_APPROVED_REVIEW_ID,
    user: user("casey-qa"),
    state: "APPROVED",
    submitted_at: "2026-05-07T11:07:02Z",
    body: post("Rejecting: FR-002 fails at the boundary. See qa-review.md.", claimFor("qa-review", "review-qa", "reject", "casey-qa", QA_SHA)),
    html_url: `${REPO}/pull/42#pullrequestreview-7003`,
  },
  {
    id: CASEY_REJECT_REVIEW_ID,
    user: user("casey-qa"),
    state: "CHANGES_REQUESTED",
    submitted_at: "2026-05-07T11:08:15Z",
    body: post(
      "Rejecting: FR-002 fails at the boundary (`<=` should be `<`). Implementation rework, T016.",
      claimFor("qa-review", "review-qa", "reject", "casey-qa", QA_SHA),
    ),
    html_url: `${REPO}/pull/42#pullrequestreview-7004`,
  },
];

/** pr-comments.json: three comments (one on the epic's Issue #101, two on PR #42) and four reviews on PR #42. */
export const PR_SNAPSHOT: PrSnapshot = { comments: COMMENTS, reviews: REVIEWS };
