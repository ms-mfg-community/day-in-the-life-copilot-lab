/**
 * The sample artifacts the runner shows, and the QA verdict whose evidence changes when the work is fixed outside the run.
 * Everything here is illustrative: a small, consistent enrollment-cap feature (the one the rest of the arc uses), filled
 * into the shapes the Lab 23 fixtures define. The epic follows templates/epic-template.md, and the verdict follows
 * templates/qa-review-template.md and the rules in commands/speckit.contoso-review.qa-review.md. None of it is output
 * from an agent, and lab23-fixture-parity.test.ts checks the shapes and the rule against those files.
 */

export interface Artifact {
  /** The file the command writes. */
  file: string;
  /** A few lines of it, enough to see what the step produced. */
  rows: readonly string[];
}

const POLICY_FILE = "dotnet/ContosoUniversity.Core/Services/EnrollmentCapPolicy.cs";
/** The line the first implementation gets wrong: a course at capacity accepts one more enrollment. */
const BUGGY_LINE = "return course.Capacity is null || currentEnrollments <= course.Capacity;";
const FIXED_LINE = "return course.Capacity is null || currentEnrollments < course.Capacity;";

/** What each command step before QA writes. The qa-review step writes the verdict below instead. */
export const ARTIFACTS: Readonly<Record<string, Artifact>> = {
  epic: {
    file: ".specify/epics/enrollment-cap/epic.md",
    rows: [
      "# Epic: Course enrollment cap",
      "## Specs under this epic",
      "| Course enrollment cap | specs/001-enrollment-cap/ | Not started |",
    ],
  },
  specify: {
    file: "specs/001-enrollment-cap/spec.md",
    rows: [
      "FR-001  A course may declare a capacity.",
      "FR-002  Refuse an enrollment that would exceed the capacity.",
      "FR-003  A course with no capacity enrolls as today.",
    ],
  },
  plan: {
    file: "specs/001-enrollment-cap/plan.md",
    rows: [
      "Add an optional Capacity to Course and a pure EnrollmentCapPolicy that decides whether one more enrollment fits.",
    ],
  },
  tasks: {
    file: "specs/001-enrollment-cap/tasks.md",
    rows: [
      "- [ ] T014 Create the capacity rule in EnrollmentCapPolicy.cs",
      "- [ ] T015 Write the policy tests",
    ],
  },
  implement: {
    file: POLICY_FILE,
    rows: [BUGGY_LINE],
  },
};

export type Result = "met" | "partial" | "unmet" | "unverified";
export type QaCounts = Readonly<Record<Result, number>>;

export interface Criterion {
  ref: string;
  text: string;
  result: Result;
  /** A structural criterion cites a file and line; a behavioural one cites a command run or a test, with its result. */
  evidence: string;
}

/** Where `speckit.contoso-review.qa-review` writes its verdict (the Lab 24 fixtures use the same name). */
export const QA_FILE = "specs/001-enrollment-cap/qa-review.md";

/** The verdict as QA first writes it, and as it reads once the implementation is fixed and QA runs again. */
export const QA_CRITERIA: Readonly<Record<"before" | "after", readonly Criterion[]>> = {
  before: [
    {
      ref: "FR-001",
      text: "A course may declare a capacity",
      result: "met",
      evidence: "Course.cs:9",
    },
    {
      ref: "FR-002",
      text: "Refuse an enrollment over capacity",
      result: "unmet",
      evidence: "EnrollmentCapPolicy.cs:14 compares with <=, so a course at capacity accepts one more",
    },
    {
      ref: "FR-003",
      text: "No capacity: enrollments as today",
      result: "unverified",
      evidence: "no test or command output cites it",
    },
  ],
  after: [
    {
      ref: "FR-001",
      text: "A course may declare a capacity",
      result: "met",
      evidence: "Course.cs:9",
    },
    {
      ref: "FR-002",
      text: "Refuse an enrollment over capacity",
      result: "met",
      evidence: "dotnet test --filter EnrollmentCapPolicy → passed (EnrollmentCapPolicyTests.cs:31)",
    },
    {
      ref: "FR-003",
      text: "No capacity: enrollments as today",
      result: "met",
      evidence: "same test run → passed (EnrollmentCapPolicyTests.cs:44)",
    },
  ],
};

export function qaCounts(criteria: readonly Criterion[]): QaCounts {
  const count = (result: Result): number => criteria.filter((c) => c.result === result).length;
  return {
    met: count("met"),
    partial: count("partial"),
    unmet: count("unmet"),
    unverified: count("unverified"),
  };
}

/** The template's rule: any unmet or unverified criterion makes the verdict reject. */
export function qaVerdict(counts: QaCounts): "approve" | "reject" {
  return counts.unmet + counts.unverified > 0 ? "reject" : "approve";
}

/** The "Rework routing" a reject carries. `implementation` means the fix fits inside the current spec and plan. */
export const QA_ROUTING = {
  classification: "implementation",
  returnsTo: "implement",
  whatChanges: "EnrollmentCapPolicy.cs, the comparison at line 14",
  rerun: "speckit.contoso-review.qa-review",
} as const;

export type QaRouting = typeof QA_ROUTING;

/** The sample implementation fix applied outside the run. It fits the current spec and plan, so no review gate is involved. */
export const SAMPLE_FIX = {
  file: POLICY_FILE,
  removed: BUGGY_LINE,
  added: FIXED_LINE,
  tests: "EnrollmentCapPolicyTests.cs: add the at-capacity and no-capacity cases",
} as const;
