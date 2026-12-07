import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Upstream-only parity for Lab 21's load-lifecycle step-through and Spec Kit launch preview (client/src/labs/sims/lab21): they teach what
 * the lab teaches, so they are held to it.
 *
 *  - The three load modes are the rows of the lab's "Load lifecycle" table, cell for cell, and the bundle README says the same.
 *  - The dispatched QA role's tool list in the walk is the real agent file's, and the skill it matches is the real skill's.
 *  - The unmatched-turn lesson (a mandatory rule does not belong only in a skill) is the lab's and the README's.
 *  - The launch preview's command is the epic's, its --yolo behaviour is the lab's, and its pending managed-key row says what the lab says.
 */

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../..");
const client = resolve(here, "../../client/src");

const text = (...parts: string[]): string => readFileSync(join(root, ...parts), "utf8").replace(/\r\n/g, "\n");
const flat = (value: string): string => value.replace(/\s+/g, " ");

interface LifecycleFixture {
  LOAD_MODES: { primitive: string; mode: string; implication: string }[];
  NODE_COPY: Record<string, { label: string; tag: string; detail: string }>;
  OUTCOME_COPY: Record<string, { text: string }>;
  QA_SKILL: string;
  QA_TOOL_LIST: string;
}
interface LaunchFixture {
  ENV_VAR: string;
  ENV_ZERO: string;
  BASE_COMMAND: string;
  BYPASS_FLAG: string;
  GRANTS_REQUIRED: string;
  EXTRA_ARGS_VAR: string;
  BYPASS_KEY: string;
  BYPASS_STATUS: string;
  SHELL_COMMANDS: { bash: string; powershell: string };
}

let lifecycle: LifecycleFixture;
let launch: LaunchFixture;

beforeAll(async () => {
  const sims = resolve(client, "labs/sims/lab21");
  lifecycle = await vi.importActual<LifecycleFixture>(resolve(sims, "fixture-lifecycle.ts"));
  launch = await vi.importActual<LaunchFixture>(resolve(sims, "fixture-launch.ts"));
});

// ── the load lifecycle ───────────────────────────────────────────────────────

/** The cells of each body row of the lab's "Load lifecycle" table, trimmed. */
function labLoadTable(): string[][] {
  const lab = text("labs", "lab21.md");
  const from = lab.indexOf("### Load lifecycle");
  if (from < 0) throw new Error("labs/lab21.md no longer has its Load lifecycle table where the step-through expects it");
  const rows = lab
    .slice(from)
    .split("\n")
    .slice(1)
    .filter((line) => line.trim() !== "")
    .filter((_, i, all) => all.slice(0, i + 1).every((line) => line.startsWith("|")))
    .filter((line) => line.startsWith("|"));
  return rows.slice(2).map((row) => row.split("|").slice(1, -1).map((cell) => cell.trim()));
}

describe("the load modes are the lab's table", () => {
  it("loadModes.areTheRowsOfTheLabsLoadLifecycleTableCellForCell", () => {
    expect(labLoadTable()).toHaveLength(3);
    expect(lifecycle.LOAD_MODES.map((row) => [row.primitive, row.mode, row.implication])).toEqual(labLoadTable());
  });

  it("loadModes.theBundleReadmeCallsTheSkillsLazyAndTheAgentsDispatcherMediated", () => {
    const readme = text("enterprise-harness-bundle", "README.md");

    expect(readme).toMatch(/`qa-review` skill\s+\| Lazy\/on-demand/);
    expect(readme).toMatch(/`qa-reviewer` agent\s+\| Dispatcher-mediated/);
  });

  it("walkTags.nameTheModesTheTableDoes", () => {
    expect(lifecycle.NODE_COPY.turn?.tag).toBe("eager");
    expect(lifecycle.NODE_COPY.skill?.tag).toBe("on demand");
    expect(lifecycle.NODE_COPY.agent?.tag).toBe("dispatched");
    expect(lifecycle.LOAD_MODES[0]?.mode.toLowerCase()).toContain("eager");
    expect(lifecycle.LOAD_MODES[1]?.mode.toLowerCase()).toContain("on-demand");
    expect(lifecycle.LOAD_MODES[2]?.mode.toLowerCase()).toContain("dispatch");
  });
});

describe("the dispatched role and the matched skill are the bundle's", () => {
  it("dispatchQa.listsTheRealAgentsToolsInTheRealOrder", () => {
    const agent = text("enterprise-harness-bundle", "agents", "qa-reviewer.md");
    const tools = [...agent.matchAll(/^ {2}- (\S+)$/gm)].map((match) => match[1] ?? "").slice(0, 4);

    expect(tools).toEqual(["read", "search", "execute", "qa-boundary/write_verdict"]);
    expect(lifecycle.QA_TOOL_LIST).toBe(tools.join(", "));
    expect(lifecycle.NODE_COPY.agent?.detail).toContain(tools.join(", "));
  });

  it("dispatchQa.saysThereIsNoEditToolAsTheLabAndTheAgentDo", () => {
    expect(lifecycle.NODE_COPY.agent?.detail).toMatch(/No edit\./);
    expect(flat(text("labs", "lab21.md"))).toContain("and no `edit` tool");
    expect(flat(text("enterprise-harness-bundle", "agents", "qa-reviewer.md"))).toContain("There is no `edit` tool.");
  });

  it("matchASkill.namesTheRealSkillAndSaysItIsMatchedFromItsDescription", () => {
    const skill = text("enterprise-harness-bundle", "skills", "qa-review", "SKILL.md");

    expect(skill).toMatch(/^name: qa-review$/m);
    expect(skill).toMatch(/^description: .+$/m);
    expect(lifecycle.QA_SKILL).toBe("qa-review");
    expect(lifecycle.NODE_COPY.skill?.detail).toContain("matches its description");
    expect(flat(text("labs", "lab21.md"))).toContain("matched from their descriptions");
  });

  it("startTurn.theLabSaysEagerInstructionsApplyToEveryRelevantTurn", () => {
    expect(lifecycle.NODE_COPY.turn?.detail).toContain("every relevant turn");
    expect(lifecycle.LOAD_MODES[0]?.implication).toContain("every relevant turn");
  });
});

describe("the unmatched turn teaches the lab's lesson", () => {
  it("theLab.saysNotToHideNonNegotiablePolicyInAnAutoActivatedSkill", () => {
    expect(flat(text("labs", "lab21.md"))).toContain("Do not hide non-negotiable policy in an auto-activated skill.");
  });

  it("theBundleReadme.saysMandatoryRulesBelongInInstructionsNotInASkillWhoseActivationIsProbabilistic", () => {
    expect(flat(text("enterprise-harness-bundle", "README.md"))).toContain(
      "Rules that must apply on every turn belong in enterprise/repository instructions, managed settings, hooks, or deterministic checks—not in a skill whose activation depends on probabilistic description matching.",
    );
  });

  it("dispatchQa.distinguishesExplicitSkillInvocationAsTheAgentFileDoes", () => {
    expect(lifecycle.NODE_COPY.agent?.detail).toContain("runs qa-review explicitly");
    expect(flat(text("enterprise-harness-bundle", "agents", "qa-reviewer.md"))).toContain("Run the bundled `qa-review` skill");
  });

  it("theOutcome.saysTheSkillDoesNotAutoLoadFromThisTurnAndAMandatoryRuleBelongsInInstructions", () => {
    const miss = lifecycle.OUTCOME_COPY.miss?.text ?? "";

    expect(miss).toContain("does not auto-load from this turn");
    expect(miss).not.toContain("never loads");
    expect(miss).toContain("mandatory rule");
    expect(miss).toContain("Keep it in instructions");
  });
});

// ── the launch preview ───────────────────────────────────────────────────────

describe("the launch preview is the lab's and the epic's", () => {
  const lab = flat(text("labs", "lab21.md"));
  const epic = flat(text("docs", "epics", "EPIC-001-enterprise-agentic-sdlc-harness.md"));

  it("theLab.saysSpecKitAppendsYoloByDefaultUnlessTheVariableIsZero", () => {
    expect(lab).toContain(`appends \`${launch.BYPASS_FLAG}\` by default unless \`${launch.ENV_ZERO}\``);
    expect(launch.ENV_ZERO).toBe("SPECKIT_COPILOT_ALLOW_ALL_TOOLS=0");
  });

  it("theEpic.givesTheStepCommandThePreviewShows", () => {
    expect(epic).toContain(`\`${launch.BASE_COMMAND} ${launch.BYPASS_FLAG}\``);
  });

  it("theEpic.saysTheExtraArgsVariableIsAppendedToEveryStep", () => {
    expect(epic).toContain(`\`${launch.EXTRA_ARGS_VAR}\` is appended to every step`);
  });

  it("theLab.givesTheTwoWaysToGrantToolsWithoutTheFlag", () => {
    expect(lab).toContain("managed `permissions.allow` rules");
    expect(lab).toContain(`pass \`--allow-tool\` through \`${launch.EXTRA_ARGS_VAR}\``);
    expect(lab).toContain(`not yet verified under \`${launch.BYPASS_KEY}\``);
  });

  it("theLab.leavesTheManagedKeyUnsetUntilAControlledTestSettlesIt", () => {
    expect(lab).toContain(`Do **not** add \`${launch.BYPASS_KEY}\` to this baseline yet.`);
    expect(lab).toContain("The issue remains open.");
    expect(lab).toContain("a controlled enterprise test with admin access should resolve it");
  });

  it("theLab.saysTheTestNeedsAnOsAdministratorOrMdm", () => {
    expect(lab).toContain("Requires OS Administrator / MDM");
    expect(lab).toContain(`testing \`${launch.BYPASS_KEY}\` against Spec Kit's \`-p --yolo\` invocation`);
    expect(launch.BYPASS_STATUS).toBe("Controlled OS-admin/MDM test pending");
  });

  it("theLab.callsZeroTheSafeDefaultAndNotAClaimThatTheInteractionIsResolved", () => {
    expect(lab).toContain("This is a deliberate safe default, not a claim that the product interaction is resolved.");
    expect(launch.GRANTS_REQUIRED).toBe("Explicit tool grants still required");
  });

  it("shellCommands.areTheLabsTwoCodeBlocksVerbatim", () => {
    const raw = text("labs", "lab21.md");

    expect(raw).toContain(`\`\`\`bash\n${launch.SHELL_COMMANDS.bash}\n\`\`\``);
    expect(raw).toContain(`\`\`\`powershell\n${launch.SHELL_COMMANDS.powershell}\n\`\`\``);
  });
});
