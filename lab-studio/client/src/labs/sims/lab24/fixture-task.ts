import type { TaskPrompt } from "./task-rules";

/**
 * Curated projections of what the Lab 24 task-prompt simulations read: the registry's tiers, and the two task prompts the lab is about.
 * Nothing is fetched at run time. lab24-task-parity.test.ts fails when any of it drifts from the real files.
 */

/** docs/_meta/registry.yaml `models:`, less `default`: the tiers a task may name. A task names a tier, never a model. */
export const REGISTRY_TIERS: readonly string[] = ["cheap", "standard", "premium"];

/** The first model of each tier: what `validate-tasks.mjs --dispatch` resolves (`ctx.models[tier][0]`). */
export const TIER_MODEL: Readonly<Record<string, string>> = {
  cheap: "claude-haiku-5.5",
  standard: "claude-sonnet-5",
  premium: "claude-opus-5.5",
};

/** The id of the feature every prompt here belongs to, and the run id its keys end in. */
export const FEATURE = "001-enrollment-cap";
export const RUN_ID = "3f9a2c1e";

/**
 * T014, as the lab's bench card writes it for the studio's Node workspace (lab24.tsx): the card adapts the fixture's .NET paths to
 * `src/`, and nothing else. This is the task the break-and-repair editor starts from, so what the learner repairs is what the bench
 * card holds.
 */
export const T014: TaskPrompt = {
  id: "T014",
  summary: "Create the capacity rule",
  text: "[US1] Create the capacity rule in `src/services/enrollment-cap.ts`",
  objective: "Decide whether one more enrollment fits in a course.",
  deliverable: "canEnroll(course, currentEnrollments) returning boolean.",
  sizing: { self_sufficient: true },
  context: ["README.md", "AGENTS.md"],
  fresh_session: true,
  constraints: ["Pure function. No database, no HTTP state."],
  do_not_modify: ["src/entities/course.ts"],
  owned_files: ["src/services/enrollment-cap.ts"],
  agent: "task-executor",
  tier: "standard",
  fallback_tier: "premium",
  acceptance: { command: "npm test", expect: "exit 0" },
  execution: "agent",
  escalation: {
    ladder: ["self-heal", "redispatch", "stage-owner", "scope-change"],
    retry_budget: 2,
    stop_rule: "Stop when the acceptance command fails twice or the spec looks wrong.",
  },
  correlation_key: `${FEATURE}/implement/T014/${RUN_ID}`,
};

/**
 * T016, exactly as labs/fixtures/lab24/specs/001-enrollment-cap/tasks.md (lines 117-152) writes it: the rework task. It rewrites T014
 * under a new id, because `taskstoissues` skips an id that is already in an issue title, and it says so with `supersedes: T014`. It
 * carries what QA found (qa-review.md in its context) and a tighter constraint. Its key is the fixtures' rework/T016, not the figure's
 * implement/T016.
 */
export const T016: TaskPrompt = {
  id: "T016",
  summary: "Fix the boundary",
  text: "[US1] Fix the boundary in `dotnet/ContosoUniversity.Core/Services/EnrollmentCapPolicy.cs`",
  objective: "Refuse the enrollment that would make enrollments exceed capacity.",
  deliverable: "CanEnroll returns false when currentEnrollments equals Capacity.",
  sizing: { self_sufficient: true },
  context: ["specs/001-enrollment-cap/spec.md#requirements", "specs/001-enrollment-cap/qa-review.md"],
  fresh_session: true,
  constraints: ["Change the comparison only. Do not touch the tests to make them pass."],
  do_not_modify: ["dotnet/ContosoUniversity.Tests/"],
  owned_files: ["dotnet/ContosoUniversity.Core/Services/EnrollmentCapPolicy.cs"],
  agent: "task-executor",
  tier: "standard",
  fallback_tier: "premium",
  acceptance: { command: "dotnet test dotnet/ContosoUniversity.sln --filter EnrollmentCapPolicy", expect: "exit 0" },
  execution: "agent",
  escalation: {
    ladder: ["self-heal", "stage-owner"],
    retry_budget: 1,
    stop_rule: "Round 2 of 2. If QA rejects again, escalate to the review-spec owner.",
  },
  supersedes: "T014",
  correlation_key: `${FEATURE}/rework/T016/${RUN_ID}`,
};
