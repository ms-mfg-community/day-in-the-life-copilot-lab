/**
 * A curated projection of the three role agents of enterprise-harness-bundle (agents/spec-author.md, agents/task-executor.md,
 * agents/qa-reviewer.md): each one's name, description and `tools:` list, and the skill it is paired with. They are the rows of the
 * role table, the tool list the load-lifecycle step reveals and the tool list the QA rehearsal holds the reviewer to. Bundled at
 * build time; nothing is fetched. lab-studio/server/tests/lab21-qa-parity.test.ts reads the real agent and skill files and fails when
 * this file drifts from them.
 */

export interface Role {
  readonly name: string;
  readonly description: string;
  readonly tools: readonly string[];
  /** The skill the role is paired with in skills/<skill>/SKILL.md. */
  readonly skill: string;
}

/** How every role agent loads: the bundle README's and the lab's "Load lifecycle" table both say so. */
export const AGENT_LOAD_MODE = "Dispatcher-mediated";

export const ROLES: readonly Role[] = [
  {
    name: "spec-author",
    description: "Turn a feature request into a reviewable, testable specification.",
    tools: ["read", "search", "edit", "agent"],
    skill: "spec-authoring",
  },
  {
    name: "task-executor",
    description: "Implement approved requirements in small, verifiable changes.",
    tools: ["read", "search", "edit", "execute"],
    skill: "task-execution",
  },
  {
    name: "qa-reviewer",
    description: "Check an implementation against its requirements and test evidence.",
    tools: ["read", "search", "execute", "qa-boundary/write_verdict"],
    skill: "qa-review",
  },
];

/** What each skill says about when to load it (its frontmatter `description`): skills are matched from these. */
export const SKILL_DESCRIPTIONS: Readonly<Record<string, string>> = {
  "spec-authoring": "Create concise, testable requirements with explicit assumptions and review.",
  "task-execution": "Implement approved tasks with traceability and deterministic verification.",
  "qa-review":
    "Review approved work against its specification, tasks, diff, and executed evidence, then emit an approve or reject verdict.",
};

export const QA_REVIEWER = "qa-reviewer";

/** The tools of the role with this name; empty for a name the bundle does not have. */
export function toolsOf(name: string): readonly string[] {
  return ROLES.find((role) => role.name === name)?.tools ?? [];
}
