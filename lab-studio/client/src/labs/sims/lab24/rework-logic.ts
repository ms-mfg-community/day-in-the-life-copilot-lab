import { count, markersOf, type CountResult, type PrReview } from "./approvals-logic";
import { PR_SNAPSHOT, postBody } from "./fixture-approvals";
import { STAGE_EVENTS } from "./fixture-events";
import { CODEOWNERS_TEXT, ROLES } from "./fixture-roles";
import { T014, T016 } from "./fixture-task";
import { previewOf, summaryOf, type Preview } from "./funnel-view";
import { computedProposal } from "./proposal";
import { route, type Route } from "./route";
import { problems, type Problem, type TaskPrompt } from "./task-rules";

/**
 * The Lab 24 rework decision's pure logic: what `taskstoissues` does with a task whose id is already in an issue title, what a task that
 * supersedes another does to the old one's issue, where the rework event lands for each of QA's two classifications, what fresh QA reads,
 * and how a second QA rejection is counted. The simulation (./Rework) only draws this.
 *
 * `taskstoissues` is a Spec Kit command and not a script, so there is no code to port: the rules are the lab's (labs/lab24.md §24.6 and
 * §24.9) and the contoso-tasks append fragment's (contoso-tasks/commands/speckit.taskstoissues.md). It dedupes by the task id in the title
 * against open and closed issues alike, and a task with `supersedes: T###` adds `Supersedes #<number>` to the new issue and closes the old
 * one without editing its title. The issue numbers GitHub assigns are not in any fixture, so an issue is named by its title here.
 */

/** One GitHub issue, as far as the projection cares: its title (`T014: <description>`), whether it is open, and what it supersedes. */
export interface Issue {
  title: string;
  state: "open" | "closed";
  /** A new issue only: the id of the task whose issue its body links with `Supersedes`. */
  supersedes?: string;
  /** A new issue only: the correlation key its last line carries. */
  key?: string;
}

export interface Skipped {
  task: string;
  /** The title that already holds the id, and whether that issue is open or closed: it makes no difference. */
  title: string;
  state: string;
}

export interface Projection {
  /** Every issue after the projection, in order. */
  issues: readonly Issue[];
  created: readonly Issue[];
  skipped: readonly Skipped[];
  /** The titles of the issues this projection closed. */
  closed: readonly string[];
}

/** `T014: <description>`: the title rule the deduplication depends on. */
export const titleOf = (task: Pick<TaskPrompt, "id" | "summary">): string => `${task.id}: ${task.summary}`;

/** "Looks for `T014` in the title": the id as a word of its own, so T0145 is not T014. */
const holdsId = (title: string, id: string): boolean => new RegExp(`\\b${id}\\b`).test(title);

/** The issue `taskstoissues` made for T014, still open or since closed. */
export const t014Issue = (state: Issue["state"]): Issue => ({ title: titleOf(T014), state });

/**
 * `speckit.taskstoissues` over `tasks`, in order, against the issues that exist. A task whose id is in any issue's title, open or closed, is
 * skipped. A new task gets an issue; if it supersedes another, that task's issue is closed (when it is open) and the new issue links it.
 */
export function project(tasks: readonly Pick<TaskPrompt, "id" | "summary" | "supersedes" | "correlation_key">[], issues: readonly Issue[]): Projection {
  let current: readonly Issue[] = issues;
  const created: Issue[] = [];
  const skipped: Skipped[] = [];
  const closed: string[] = [];
  for (const task of tasks) {
    const existing = current.find((issue) => holdsId(issue.title, task.id));
    if (existing) {
      skipped.push({ task: task.id, title: existing.title, state: existing.state });
      continue;
    }
    const issue: Issue = {
      title: titleOf(task),
      state: "open",
      ...(task.supersedes === undefined ? {} : { supersedes: task.supersedes }),
      key: task.correlation_key,
    };
    created.push(issue);
    const old = task.supersedes === undefined ? undefined : current.find((candidate) => holdsId(candidate.title, task.supersedes ?? ""));
    if (old?.state === "open") closed.push(old.title);
    current = [...current.map((candidate) => (candidate === old ? { ...candidate, state: "closed" as const } : candidate)), issue];
  }
  return { issues: current, created, skipped, closed };
}

/** What the validator subset says about T016 beside T014: nothing, for the fixture's own rework task. */
export function validateT016(): Problem[] {
  return problems(T016, [T014.id, T016.id]);
}

export type Classification = "implementation" | "spec-scope";

export interface Handoff {
  route: Route;
  /** The staged preview the funnel would show: nothing is applied. */
  preview: Preview;
  /** "PR #42 → Dana / Rework". */
  summary: string;
}

/**
 * Where the rework event lands for a classification of QA's rejection, by the same router the funnel uses, over the fixture's own rework
 * event: implementation goes to the developer, and spec-scope to the review-spec owner, escalated, to re-review on the PR before QA resumes.
 */
export function handoffFor(classification: Classification): Handoff {
  const event = STAGE_EVENTS.find((candidate) => candidate.stage === "rework");
  if (!event) throw new Error("the fixture has no rework event");
  const routed = route({ ...event, classification }, ROLES, CODEOWNERS_TEXT);
  return { route: routed, preview: previewOf(routed, computedProposal(routed).items ?? []), summary: summaryOf(routed) };
}

/** What QA reads when it is started fresh (qa-review.md, Inputs): the spec, the diff and tasks.md. */
export const QA_INPUTS: readonly string[] = [
  "specs/001-enrollment-cap/spec.md",
  "the PR #42 diff",
  "specs/001-enrollment-cap/tasks.md",
];

/** What the lab's QA command explicitly excludes (labs/lab24.md §24.10). */
export const QA_NOT_READ: readonly string[] = ["the implementer's summary", "the chat transcript", "the PR description"];

/**
 * An illustrative blob SHA for a qa-review.md that fresh QA has rewritten. The fixture holds one QA rejection, so a second is made up for
 * the simulation, and the screen says so. It is a 40-character hex string, which is all the counter requires of a SHA.
 */
export const SECOND_QA_SHA = "9f1c3e5a7b2d4f6081a3c5e7092b4d6f8a1c3e50";

const SEEDED_REJECT_ID = 7004;

/**
 * A second QA review posted on PR #42, which the fixture does not hold. `duplicate` is Casey's seeded CHANGES_REQUESTED review posted again,
 * word for word, later: the same decision. `distinct` is a review of the reworked code: the same gate and verdict, but fresh QA rewrote
 * qa-review.md, so the marker names a new blob SHA.
 */
export function postedReject(kind: "duplicate" | "distinct"): PrReview {
  const seeded = PR_SNAPSHOT.reviews?.find((review) => review.id === SEEDED_REJECT_ID);
  const claim = JSON.parse(markersOf(seeded?.body)[0] ?? "{}") as Record<string, string>;
  if (!seeded) throw new Error("the snapshot has no seeded QA rejection");
  if (kind === "duplicate") {
    return { ...seeded, id: 7010, submitted_at: "2026-05-08T09:00:00Z", html_url: seeded.html_url.replace("7004", "7010") };
  }
  return {
    ...seeded,
    id: 7011,
    submitted_at: "2026-05-08T13:20:00Z",
    html_url: seeded.html_url.replace("7004", "7011"),
    body: postBody("Rejecting again after fresh QA: FR-002 still fails at the boundary.", { ...claim, artifact_sha: SECOND_QA_SHA }),
  };
}

/** `approvals.mjs --count` over the seed and whichever second rejections the learner has posted. */
export function countWith(posted: { duplicate: boolean; distinct: boolean }): CountResult {
  const extra = [...(posted.duplicate ? [postedReject("duplicate")] : []), ...(posted.distinct ? [postedReject("distinct")] : [])];
  return count({ comments: PR_SNAPSHOT.comments, reviews: [...(PR_SNAPSHOT.reviews ?? []), ...extra] }, ROLES);
}
