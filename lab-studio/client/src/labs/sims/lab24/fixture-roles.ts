import type { Roles } from "./route";

/**
 * Curated projections of the Lab 24 fixtures the funnel simulation reads: the role table, the CODEOWNERS file and the people
 * in them. Nothing is fetched at run time. lab24-fixture-parity.test.ts fails when any of it drifts from the real files.
 */

/** labs/fixtures/lab24/roles.json: who is told when each stage finishes, where they work, and which gate each person owns. */
export const ROLES: Roles = {
  schema: "contoso-sdlc-roles/1",
  max_rework_rounds: 2,
  stages: {
    epic: {
      next: "review-epic",
      notify: "avery-pm",
      project_status: "Epic review",
      surface: "GitHub Copilot app",
    },
    "feature-spec": {
      next: "review-spec",
      notify: "blake-lead",
      project_status: "Spec review",
      surface: "GitHub Copilot app",
    },
    plan: {
      next: "review-plan",
      notify: "blake-lead",
      project_status: "Plan review",
      surface: "IDE",
    },
    "story-tasks": {
      next: "review-tasks",
      notify: "blake-lead",
      project_status: "Tasks review",
      surface: "Pull request",
    },
    implement: {
      next: "qa-review",
      notify: "casey-qa",
      project_status: "QA review",
      surface: "Copilot CLI",
    },
    "qa-review": {
      next: "review-qa",
      notify: "casey-qa",
      project_status: "QA verdict",
      surface: "Pull request",
    },
  },
  rework: {
    implementation: {
      next: "implement",
      notify: "dana-dev",
      project_status: "Rework",
      surface: "Copilot CLI",
    },
    "spec-scope": {
      next: "review-spec",
      notify: "blake-lead",
      project_status: "Spec re-review",
      surface: "Pull request",
    },
  },
  gates: {
    "review-epic": "avery-pm",
    "review-spec": "blake-lead",
    "review-plan": "blake-lead",
    "review-tasks": "blake-lead",
    "review-qa": "casey-qa",
  },
};

/**
 * labs/fixtures/lab24/CODEOWNERS. PR reviewers come from here, by GitHub's rule that the last matching pattern wins. The role
 * table says who is up next; this says who reviews the file. Neither is the agent's call.
 */
export const CODEOWNERS_TEXT = `# Lab 24 fixture CODEOWNERS. The funnel requests PR reviews from these owners.
# GitHub semantics: the LAST matching pattern wins, so order general -> specific.

*                               @contoso-internal/copilot-platform
/specs/                         @blake-lead
/specs/**/tasks.md              @blake-lead @dana-dev
/specs/**/qa-review.md          @casey-qa
/dotnet/                        @dana-dev
`;

export interface Person {
  /** The first name the lab's prose and the acceptance tests use. */
  name: string;
  /** Their job, from labs/lab24.md §24.1. */
  role: string;
}

/** The four logins in roles.json, by login. The names are how the learner talks about them: "Avery", "Blake", "Casey", "Dana". */
export const PEOPLE: Readonly<Record<string, Person>> = {
  "avery-pm": { name: "Avery", role: "PM" },
  "blake-lead": { name: "Blake", role: "tech lead" },
  "casey-qa": { name: "Casey", role: "QA" },
  "dana-dev": { name: "Dana", role: "developer" },
};

/** What a login is called on screen: the first name when the lab names one, else the login itself. */
export function nameOf(login: string): string {
  return PEOPLE[login]?.name ?? login;
}

/**
 * What .github/workflows/sdlc-funnel.md configures that the simulation shows. `staged: true` is the workshop setting: every
 * write is previewed and none is applied. `assignAllowed` is the assign-to-user allowlist, which is why a wrong assignee
 * still passes safe outputs and only the guard catches it.
 */
export const FUNNEL_WORKFLOW = {
  staged: true,
  assignAllowed: ["avery-pm", "blake-lead", "casey-qa", "dana-dev"],
} as const;
