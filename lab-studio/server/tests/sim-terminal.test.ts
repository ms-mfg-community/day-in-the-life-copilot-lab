import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it } from "vitest";
import {
  fileExists,
  readWorkspaceFile,
  resetSandbox,
  writeWorkspaceFile,
} from "../src/sandbox.js";
import { runTerminalLine, type TermBlock } from "../src/sim-terminal.js";
import { runVerify } from "../src/verify.js";

beforeEach(() => {
  resetSandbox();
});

function blocksOf(result: ReturnType<typeof runTerminalLine>): TermBlock[] {
  return result.blocks;
}

function textOf(result: ReturnType<typeof runTerminalLine>): string {
  return blocksOf(result)
    .map((b) => b.text)
    .join("\n");
}

describe("shell commands", () => {
  it("ls.agentsDir.listsPlanner", () => {
    expect(textOf(runTerminalLine("ls .github/agents", "shell"))).toContain(
      "planner.agent.md",
    );
  });

  it("cat.existingFile.printsContent", () => {
    expect(textOf(runTerminalLine("cat AGENTS.md", "shell"))).toContain(
      "Agent Context",
    );
  });

  it("cat.missingFile.errors", () => {
    const result = runTerminalLine("cat nope.txt", "shell");
    expect(blocksOf(result)[0]?.tone).toBe("error");
  });

  it("head.withDashN.limitsLines", () => {
    const result = runTerminalLine("head -n 2 AGENTS.md", "shell");
    expect(blocksOf(result)).toHaveLength(2);
  });

  it("grep.matchingPattern.showsLineNumbers", () => {
    expect(
      textOf(runTerminalLine("grep repository AGENTS.md", "shell")),
    ).toMatch(/\d+:/);
  });

  it("unknownCommand.reportsNotFound", () => {
    expect(textOf(runTerminalLine("frobnicate", "shell"))).toContain(
      "command not found",
    );
  });
});

describe("simulated copilot plugin commands", () => {
  it("marketplaceBrowse.builtinCatalog.listsPluginsWithSimTag", () => {
    const result = runTerminalLine(
      "copilot plugin marketplace browse awesome-copilot",
      "shell",
    );
    expect(textOf(result)).toContain("dotnet-essentials");
    expect(blocksOf(result).every((b) => b.sim)).toBe(true);
  });

  it("install.thenList.showsInstalledPlugin", () => {
    runTerminalLine(
      "copilot plugin install testing-toolkit@awesome-copilot",
      "shell",
    );
    expect(textOf(runTerminalLine("copilot plugin list", "shell"))).toContain(
      "testing-toolkit",
    );
  });

  it("install.unknownPlugin.errors", () => {
    const result = runTerminalLine(
      "copilot plugin install does-not-exist",
      "shell",
    );
    expect(textOf(result)).toContain("not found");
  });
});

describe("copilot CLI argument parsing", () => {
  it("bareCopilot.entersSession", () => {
    const result = runTerminalLine("copilot", "shell");
    expect("action" in result && result.action).toBe("enter-copilot");
  });

  it("promptFlag.withAgent.parsesBoth", () => {
    const result = runTerminalLine(
      'copilot --agent planner -p "plan a feature" --allow-all-tools',
      "shell",
    );
    if (!("action" in result) || result.action !== "prompt")
      throw new Error("expected prompt action");
    expect(result.prompt).toBe("plan a feature");
    expect(result.agent).toBe("planner");
  });

  it("sessionMode.plainText.becomesPrompt", () => {
    const result = runTerminalLine("what is this repo?", "copilot");
    expect("action" in result && result.action).toBe("prompt");
  });

  it("sessionMode.exit.leavesSession", () => {
    const result = runTerminalLine("/exit", "copilot");
    expect("action" in result && result.action).toBe("exit-copilot");
  });

  it("sessionMode.agentWithName.selectsAgent", () => {
    const result = runTerminalLine("/agent contoso-dev", "copilot");
    if (!("action" in result) || result.action !== "select-agent")
      throw new Error("expected select-agent");
    expect(result.agent).toBe("contoso-dev");
  });
});

describe("copilot session /mcp details", () => {
  // The real CLI documents `/mcp get <server>`; earlier labs taught `/mcp show`.
  // Both must open one server's details, or the Lab 05 Debug It note would
  // silently print the whole list instead.
  it("mcpGet.unknownServer.reportsNotConfigured", () => {
    const output = textOf(runTerminalLine("/mcp get nope", "copilot"));

    expect(output).toContain("not configured");
  });

  it("mcpGet.unknownServer.matchesTheShowSpelling", () => {
    const get = textOf(runTerminalLine("/mcp get nope", "copilot"));
    const show = textOf(runTerminalLine("/mcp show nope", "copilot"));

    expect(get).toBe(show);
  });

  it("mcpGet.unknownServer.isAnErrorBlock", () => {
    const result = runTerminalLine("/mcp get nope", "copilot");

    expect(blocksOf(result)[0]?.tone).toBe("error");
  });

  it("mcpList.noSession.stillListsServers", () => {
    const output = textOf(runTerminalLine("/mcp list", "copilot"));

    expect(output).toContain("MCP servers in this session");
  });
});

describe("verify checks against workspace state", () => {
  it("lab02RepoRules.templateState.fails", () => {
    expect(runVerify("lab02/repo-rules").pass).toBe(false);
  });

  it("lab02RepoRules.afterConventionsAdded.passes", () => {
    writeWorkspaceFile(
      ".github/copilot-instructions.md",
      "# Rules\n\n## ContosoUniversity Conventions\n\n- Use the repository pattern via src/repos.\n",
    );
    expect(runVerify("lab02/repo-rules").pass).toBe(true);
  });

  it("lab05AddServer.templateState.failsWithGuidance", () => {
    const result = runVerify("lab05/add-server");
    expect(result.pass).toBe(false);
    expect(result.message).toContain("lab-docs");
  });

  it("lab05AddServer.withLabDocsEntry.passes", () => {
    writeWorkspaceFile(
      ".copilot/mcp-config.json",
      JSON.stringify({
        mcpServers: {
          "lab-docs": {
            type: "local",
            command: "node",
            args: ["./.copilot/mcp/lab-docs.mjs"],
            tools: ["*"],
          },
        },
      }),
    );
    expect(runVerify("lab05/add-server").pass).toBe(true);
  });

  it("lab05AddServer.invalidJson.failsWithParseError", () => {
    writeWorkspaceFile(".copilot/mcp-config.json", "{ broken");
    const result = runVerify("lab05/add-server");
    expect(result.pass).toBe(false);
    expect(result.message).toContain("not valid JSON");
  });

  it("lab03CreateAgent.frontmatterOnly.failsOnMissingBody", () => {
    writeWorkspaceFile(
      ".github/agents/contoso-dev.agent.md",
      '---\nname: "contoso-dev"\ndescription: "Dev"\ntools: ["read"]\n---\n\n(placeholder)\n',
    );
    const result = runVerify("lab03/create-agent");
    expect(result.pass).toBe(false);
    expect(result.message).toContain("Coding Standards");
  });

  it("unknownVerifyId.failsGracefully", () => {
    expect(runVerify("nope/nothing").pass).toBe(false);
  });
});

// ------------------------------------------- labs 21-26: node, specify, /extensions
//
// The commands read the files the Lab 21-24 cards write, so the fixtures below are
// the card contents (phase6-rendered.test.ts runs the lab's own <Cmd> lines against
// the real card text; these tests take each command apart).

type RunResult = ReturnType<typeof runTerminalLine>;

const run = (line: string, mode: "shell" | "copilot" = "shell"): RunResult =>
  runTerminalLine(line, mode);
const allSimulated = (result: RunResult): boolean =>
  blocksOf(result).length > 0 && blocksOf(result).every((b) => b.sim === true);
const hasErrorBlock = (result: RunResult): boolean =>
  blocksOf(result).some((b) => b.tone === "error");
const firstBlock = (result: RunResult): TermBlock => {
  const block = blocksOf(result)[0];
  if (!block) throw new Error("expected at least one block");
  return block;
};

const QA_AGENT_PATH = "enterprise/qa-reviewer.agent.md";
const PRESET_PATH = ".specify/presets/contoso-sdd/preset.yml";
const PLAN_PATH = ".specify/presets/contoso-sdd/templates/plan-template.md";
const OVERLAY_PATH = ".specify/workflows/overlays/speckit/contoso-stages.yml";
const TASKS_PATH = "specs/001-enrollment-cap/tasks.md";
const RUN_STATE_PATH = ".specify/workflows/runs/7996baf9/state.json";

const INSTALL = "node enterprise-harness-bundle/scripts/install.mjs";
const ROUTE =
  "node labs/fixtures/lab24/scripts/route.mjs --events labs/fixtures/lab24/stage-events";
const APPROVALS =
  "node labs/fixtures/lab24/scripts/approvals.mjs --count labs/fixtures/lab24/approvals/pr-comments.json";
const VALIDATE =
  "node labs/fixtures/lab24/contoso-sdlc/scripts/validate-tasks.mjs specs/001-enrollment-cap/tasks.md";

const QA_REVIEWER_AGENT = `---
name: qa-reviewer
description: Check an implementation against its requirements and test evidence.
model: auto
tools: ["read", "search", "execute", "qa-boundary/write_verdict"]
mcp-servers:
  qa-boundary:
    command: node
    args: ["\${PLUGIN_ROOT}/scripts/qa-boundary-mcp.mjs"]
    tools: ["write_verdict"]
---

# QA Reviewer

Run the bundled \`qa-review\` skill against the proposed changes.
`;

const PRESET_YML = `preset:
  id: contoso-sdd
  name: "Contoso Enterprise SDD Preset"
  version: "1.0.0"

provides:
  templates:
    - type: template
      name: spec-template
      file: templates/spec-template.md
      strategy: replace
    - type: template
      name: plan-template
      file: templates/plan-template.md
      strategy: wrap
    - type: template
      name: tasks-template
      file: templates/tasks-governance.md
      strategy: append
`;

const PLAN_WRAP_TEMPLATE = `# Contoso Architecture & Security Gate (Wrapper)

{CORE_TEMPLATE}

## Contoso Sign-Off Checklist
- [ ] Threat model reviewed
`;

const OVERLAY_YML = `id: contoso-stages
extends: speckit
priority: 10

edits:
  - insert_before: specify
    step:
      id: epic
      command: speckit.contoso-review.epic

  - insert_before: specify
    step:
      id: review-epic
      type: gate
      options: [approve, reject]
      on_reject: retry

  - insert_after: implement
    step:
      id: qa-review
      command: speckit.contoso-review.qa-review

  - insert_after: implement
    step:
      id: review-qa
      type: gate
      options: [approve, reject]
      on_reject: retry
`;

const TASKS_MD = `# Tasks: 001-enrollment-cap

- [ ] T014 [US1] Create the capacity rule in \`src/services/enrollment-cap.ts\`

  \`\`\`yaml task-prompt
  objective: Decide whether one more enrollment fits in a course.
  deliverable: canEnroll(course, currentEnrollments) returning boolean.
  sizing:
    self_sufficient: true
  context:
    - README.md
    - AGENTS.md
  fresh_session: true
  constraints:
    - Pure function. No database, no HTTP state.
  do_not_modify:
    - src/entities/course.ts
  owned_files:
    - src/services/enrollment-cap.ts
  agent: task-executor
  tier: standard
  fallback_tier: premium
  acceptance:
    command: npm test
    expect: exit 0
  execution: agent
  escalation:
    ladder: [self-heal, redispatch, stage-owner, scope-change]
    retry_budget: 2
    stop_rule: Stop when the acceptance command fails twice or the spec looks wrong.
  correlation_key: 001-enrollment-cap/implement/T014/3f9a2c1e
  \`\`\`
`;

const writeQaAgent = (content = QA_REVIEWER_AGENT): void =>
  writeWorkspaceFile(QA_AGENT_PATH, content);
const writePreset = (): void => {
  writeWorkspaceFile(PRESET_PATH, PRESET_YML);
  writeWorkspaceFile(PLAN_PATH, PLAN_WRAP_TEMPLATE);
};
const writeOverlay = (content = OVERLAY_YML): void =>
  writeWorkspaceFile(OVERLAY_PATH, content);
const writeTasks = (content = TASKS_MD): void =>
  writeWorkspaceFile(TASKS_PATH, content);

const here = dirname(fileURLToPath(import.meta.url));
const REGISTRY = readFileSync(
  resolve(here, "../../../docs/_meta/registry.yaml"),
  "utf8",
);

describe("help output", () => {
  it("help.listsSpecifyAndNodeAsSimulatedLabCommands", () => {
    const output = textOf(run("help"));

    expect(output).toContain("specify");
    expect(output).toContain("(Labs 22–24, simulated)");
    expect(output).toContain("node <script>.mjs");
    expect(output).toContain("(Labs 21 & 24, simulated)");
  });
});

describe("simulated node scripts: install.mjs (lab 21)", () => {
  it("install.noQaAgentYet.errorsNamingTheEntrypointAndTheCard", () => {
    const result = run(INSTALL);

    expect(firstBlock(result).tone).toBe("error");
    expect(allSimulated(result)).toBe(true);
    expect(textOf(result)).toContain("ok=false");
    expect(textOf(result)).toContain(
      "missing agents entrypoint: agents/qa-reviewer.md",
    );
    expect(textOf(result)).toContain(QA_AGENT_PATH);
  });

  it("install.validQaAgent.printsTheDryRunLineAndTheResolvedBundle", () => {
    writeQaAgent();

    const result = run(INSTALL);

    expect(blocksOf(result).map((b) => b.text)).toEqual([
      "enterprise-harness-bundle dry-run: enterprise-harness@0.1.0 ok=true",
      '{"ok":true,"errors":[],"resolved":{"agents":["agents/spec-author.md","agents/task-executor.md","agents/qa-reviewer.md"],"skills":["skills/spec-authoring/SKILL.md","skills/task-execution/SKILL.md","skills/qa-review/SKILL.md"],"hooks":[],"prompts":[]}}',
    ]);
    expect(allSimulated(result)).toBe(true);
    expect(hasErrorBlock(result)).toBe(false);
  });

  it("install.leadingDotSlash.isNormalized", () => {
    writeQaAgent();

    expect(
      textOf(run("node ./enterprise-harness-bundle/scripts/install.mjs")),
    ).toContain("ok=true");
  });

  it("qa.install.windowsPathSpelling.runsWithoutChangingTheAgent", () => {
    writeQaAgent();
    const before = readWorkspaceFile(QA_AGENT_PATH);

    const result = run("node .\\enterprise-harness-bundle\\scripts\\install.mjs");

    expect(textOf(result)).toBe(textOf(run(INSTALL)));
    expect(hasErrorBlock(result)).toBe(false);
    expect(allSimulated(result)).toBe(true);
    expect(readWorkspaceFile(QA_AGENT_PATH)).toBe(before);
  });

  it("install.qaAgentWithEdit.failsNamingTheWriteBoundary", () => {
    writeQaAgent(
      QA_REVIEWER_AGENT.replace('"execute", ', '"execute", "edit", '),
    );

    const result = run(INSTALL);

    expect(firstBlock(result).tone).toBe("error");
    expect(allSimulated(result)).toBe(true);
    expect(textOf(result)).toContain("ok=false");
    expect(textOf(result)).toContain("tools must not include edit");
    expect(textOf(result)).toContain('"ok":false');
  });

  it("install.qaAgentWithWildcardTools.fails", () => {
    writeQaAgent(QA_REVIEWER_AGENT.replace(/^tools: \[.*\]$/m, 'tools: ["*"]'));

    const result = run(INSTALL);

    expect(textOf(result)).toContain("ok=false");
    expect(textOf(result)).toContain("a * wildcard");
  });

  it("install.qaAgentWithoutWriteVerdict.fails", () => {
    writeQaAgent(
      QA_REVIEWER_AGENT.replace(', "qa-boundary/write_verdict"]', "]"),
    );

    const result = run(INSTALL);

    expect(textOf(result)).toContain("ok=false");
    expect(textOf(result)).toContain(
      "tools must include qa-boundary/write_verdict",
    );
  });

  it("install.qaAgentWithoutTheBoundaryServer.passesTheDryRunButNotTheVerifier", () => {
    // The dry-run reads the tool list. Declaring the qa-boundary MCP server is the
    // verifier's job, so the step still fails until the learner keeps that block.
    writeQaAgent(
      QA_REVIEWER_AGENT.replace(/^mcp-servers:[\s\S]*?(?=^---$)/m, ""),
    );

    expect(textOf(run(INSTALL))).toContain("ok=true");
    const verified = runVerify("lab21/bundle");
    expect(verified.pass).toBe(false);
    expect(verified.message).toContain("mcp-servers: qa-boundary");
  });

  it("install.toolVerdict.agreesWithTheLab21BundleVerifier", () => {
    const variants: ReadonlyArray<readonly [string, string]> = [
      ["valid", QA_REVIEWER_AGENT],
      [
        "block-style tools list",
        QA_REVIEWER_AGENT.replace(
          /^tools: \[.*\]$/m,
          "tools:\n  - read\n  - qa-boundary/write_verdict",
        ),
      ],
      ["edit added", QA_REVIEWER_AGENT.replace('"read", ', '"read", "edit", ')],
      [
        "write alias added",
        QA_REVIEWER_AGENT.replace('"read", ', '"read", "write", '),
      ],
      [
        "wildcard",
        QA_REVIEWER_AGENT.replace(/^tools: \[.*\]$/m, 'tools: ["*"]'),
      ],
      [
        "no write_verdict",
        QA_REVIEWER_AGENT.replace(', "qa-boundary/write_verdict"]', "]"),
      ],
      ["no tools line", QA_REVIEWER_AGENT.replace(/^tools: \[.*\]\n/m, "")],
    ];
    for (const [name, content] of variants) {
      writeQaAgent(content);
      const installed = textOf(run(INSTALL)).includes("ok=true");

      expect(installed, `${name}: dry-run vs lab21/bundle verifier`).toBe(
        runVerify("lab21/bundle").pass,
      );
    }
  });
});

describe("simulated node scripts: route.mjs and approvals.mjs (lab 24)", () => {
  it("route.anyEventsArgument.printsTheDeterministicReworkRoute", () => {
    const result = run(ROUTE);

    expect(allSimulated(result)).toBe(true);
    expect(JSON.parse(textOf(result))).toEqual({
      correlation_key: "001-enrollment-cap/rework/T016/3f9a2c1e",
      stage: "rework",
      transition: "rework",
      classification: "implementation",
      artifact: "specs/001-enrollment-cap/tasks.md",
      next: "implement",
      notify: "dana-dev",
      surface: "Copilot CLI",
      project_status: "Rework",
      escalated_to: null,
      target: { kind: "pr", number: 42 },
      assignees: ["dana-dev"],
      reviewers: ["blake-lead", "dana-dev"],
      team_reviewers: [],
    });
  });

  it("route.sameInputTwice.printsIdenticalOutput", () => {
    expect(textOf(run(ROUTE))).toBe(textOf(run(ROUTE)));
  });

  it("route.checkFlag.isNotSimulatedAndSaysSo", () => {
    const result = run(`${ROUTE} --check agent_output.json`);

    expect(firstBlock(result).tone).toBe("error");
    expect(allSimulated(result)).toBe(true);
    expect(textOf(result)).toContain("--check");
    expect(textOf(result)).not.toContain("correlation_key");
  });

  it("approvals.count.printsTheForgedMarkersAndTheRoundCap", () => {
    const result = run(APPROVALS);

    expect(textOf(result)).toBe(
      [
        "invalid:  2   dana-dev posted a review-qa approval naming casey-qa",
        "              casey-qa's APPROVED review carried a reject marker",
        'counts:   {"approve": 4, "reject": 1, "escalated": 0}',
        "rework_rounds: 1 of 2",
      ].join("\n"),
    );
    expect(allSimulated(result)).toBe(true);
  });

  it("approvals.recordFlag.isNotSimulatedAndSaysSo", () => {
    const result = run(
      "node labs/fixtures/lab24/scripts/approvals.mjs --record --gate review-plan",
    );

    expect(firstBlock(result).tone).toBe("error");
    expect(allSimulated(result)).toBe(true);
    expect(textOf(result)).toContain("--record");
  });
});

/**
 * The rework task the lab seeds beside T014 (labs/fixtures/lab24/specs/001-enrollment-cap/tasks.md): its own block, a new id,
 * `supersedes: T014`, and the rework key. Adapted to the card's Node paths.
 */
const T016_BLOCK = `
- [ ] T016 [US1] Fix the boundary in \`src/services/enrollment-cap.ts\`

  \`\`\`yaml task-prompt
  objective: Refuse the enrollment that would make enrollments exceed capacity.
  deliverable: canEnroll returns false when currentEnrollments equals capacity.
  sizing:
    self_sufficient: true
  context:
    - README.md
    - specs/001-enrollment-cap/qa-review.md
  fresh_session: true
  constraints:
    - Change the comparison only. Do not touch the tests to make them pass.
  do_not_modify:
    - tests/
  owned_files:
    - src/services/enrollment-cap.ts
  agent: task-executor
  tier: standard
  fallback_tier: premium
  acceptance:
    command: npm test
    expect: exit 0
  execution: agent
  escalation:
    ladder: [self-heal, stage-owner]
    retry_budget: 1
    stop_rule: Round 2 of 2. If QA rejects again, escalate to the review-spec owner.
  supersedes: T014
  correlation_key: 001-enrollment-cap/rework/T016/3f9a2c1e
  \`\`\`
`;
const T014_DISPATCH =
  '{"agent":"task-executor","tier":"standard","model":"claude-sonnet-5","fallback_model":"claude-opus-5.5","execution":"agent"}';

describe("simulated node scripts: validate-tasks.mjs (lab 24)", () => {
  it("validateTasks.noTasksFile.errorsNamingTheCard", () => {
    const result = run(VALIDATE);

    expect(firstBlock(result).tone).toBe("error");
    expect(allSimulated(result)).toBe(true);
    expect(textOf(result)).toContain(`${TASKS_PATH} not found`);
  });

  it("validateTasks.cardContent.reportsOneValidTaskPrompt", () => {
    writeTasks();

    const result = run(VALIDATE);

    expect(textOf(result)).toBe(`${TASKS_PATH}: 1 task prompt valid`);
    expect(allSimulated(result)).toBe(true);
    expect(hasErrorBlock(result)).toBe(false);
  });

  it("validateTasks.fixturePathArgument.stillReadsTheWorkspaceTasksFile", () => {
    writeTasks();

    const result = run(
      "node labs/fixtures/lab24/contoso-sdlc/scripts/validate-tasks.mjs labs/fixtures/lab24/specs/001-enrollment-cap/tasks.md",
    );

    expect(textOf(result)).toBe(`${TASKS_PATH}: 1 task prompt valid`);
  });

  it("validateTasks.dispatchT014.printsTheStandardTierDispatch", () => {
    writeTasks();

    const result = run(`${VALIDATE} --dispatch T014`);

    expect(textOf(result)).toBe(
      '{"agent":"task-executor","tier":"standard","model":"claude-sonnet-5","fallback_model":"claude-opus-5.5","execution":"agent"}',
    );
    expect(allSimulated(result)).toBe(true);
  });

  it("validateTasks.dispatchT016WithOnlyT014.errorsAndDoesNotFallBackToT014", () => {
    writeTasks();

    const result = run(`${VALIDATE} --dispatch T016`);

    expect(firstBlock(result).tone).toBe("error");
    expect(allSimulated(result)).toBe(true);
    expect(textOf(result)).toContain("validate-tasks.mjs: no task T016");
    expect(textOf(result)).not.toContain('"agent"');
    expect(textOf(result)).not.toBe(T014_DISPATCH);
  });

  it("validateTasks.dispatchT016WithItsOwnBlock.resolvesTheFixturesRealSupersedingTask", () => {
    writeTasks(`${TASKS_MD}${T016_BLOCK}`);

    expect(textOf(run(VALIDATE))).toBe(`${TASKS_PATH}: 2 task prompts valid`);
    const result = run(`${VALIDATE} --dispatch T016`);

    expect(hasErrorBlock(result)).toBe(false);
    expect(allSimulated(result)).toBe(true);
    expect(textOf(result)).toBe(T014_DISPATCH);
  });

  it("validateTasks.dispatchT016WithItsOwnBlock.resolvesT016sOwnAgentTierModelAndFallbackNotT014s", () => {
    writeTasks(
      `${TASKS_MD}${T016_BLOCK.replace("agent: task-executor", "agent: focused-implementer")
        .replace("tier: standard", "tier: premium")
        .replace("fallback_tier: premium", "fallback_tier: standard")}`,
    );

    const result = run(`${VALIDATE} --dispatch T016`);

    expect(hasErrorBlock(result)).toBe(false);
    expect(JSON.parse(textOf(result))).toEqual({
      agent: "focused-implementer",
      tier: "premium",
      model: "claude-opus-5.5",
      fallback_model: "claude-sonnet-5",
      execution: "agent",
    });
  });

  it("validateTasks.dispatchT014WithATaskT016Present.isStillByteForByteThePinnedLine", () => {
    writeTasks(
      `${TASKS_MD}${T016_BLOCK.replace("tier: standard", "tier: premium").replace("fallback_tier: premium", "fallback_tier: cheap")}`,
    );

    expect(textOf(run(`${VALIDATE} --dispatch T014`))).toBe(T014_DISPATCH);
  });

  it("validateTasks.dispatchT016WithoutT014.errors", () => {
    writeTasks(
      TASKS_MD.replace("T014 [US1]", "T020 [US1]").replace("T014/", "T020/"),
    );

    const result = run(`${VALIDATE} --dispatch T016`);

    expect(firstBlock(result).tone).toBe("error");
    expect(textOf(result)).toContain("no task T016");
  });

  it("validateTasks.dispatchUnknownTask.errorsListingTheTasksItHas", () => {
    writeTasks();

    const result = run(`${VALIDATE} --dispatch T999`);

    expect(firstBlock(result).tone).toBe("error");
    expect(textOf(result)).toContain("no task T999");
    expect(textOf(result)).toContain("T014");
  });

  it("validateTasks.dispatchWithoutAnId.errors", () => {
    writeTasks();

    const result = run(`${VALIDATE} --dispatch`);

    expect(firstBlock(result).tone).toBe("error");
    expect(textOf(result)).toContain("--dispatch needs a task id");
  });

  it("validateTasks.dispatch.followsTheTiersInTheFileAndTheRegistryModels", () => {
    const registryModel = (tier: string): string | undefined =>
      new RegExp(`^ {2}${tier}:\\s*\\r?\\n\\s+-\\s+(\\S+)`, "m").exec(
        REGISTRY,
      )?.[1];
    const cases: ReadonlyArray<readonly [string, string]> = [
      ["cheap", "standard"],
      ["standard", "premium"],
      ["premium", "standard"],
    ];
    for (const [tier, fallback] of cases) {
      writeTasks(
        TASKS_MD.replace("tier: standard", `tier: ${tier}`).replace(
          "fallback_tier: premium",
          `fallback_tier: ${fallback}`,
        ),
      );

      const dispatch = JSON.parse(textOf(run(`${VALIDATE} --dispatch T014`)));

      expect(dispatch.tier).toBe(tier);
      expect(dispatch.model).toBe(registryModel(tier));
      expect(dispatch.fallback_model).toBe(registryModel(fallback));
    }
  });

  it("validateTasks.dispatchWithoutFallbackTier.fallsBackOneTierUp", () => {
    writeTasks(TASKS_MD.replace("  fallback_tier: premium\n", ""));

    const dispatch = JSON.parse(textOf(run(`${VALIDATE} --dispatch T014`)));

    expect(dispatch).toMatchObject({
      tier: "standard",
      fallback_model: "claude-opus-5.5",
    });
  });

  it("qa.validateTasks.multipleCrLfPrompts.dispatchesTheRequestedTask", () => {
    const second = TASKS_MD.replaceAll("T014", "T020")
      .replace(/^# Tasks:[^\n]*\n\n/, "")
      .replace("agent: task-executor", "agent: focused-implementer")
      .replace("tier: standard", "tier: cheap")
      .replace("fallback_tier: premium", "fallback_tier: standard")
      .replace("execution: agent", "execution: split");
    const content = `${TASKS_MD}\n## Follow-up\n\n${second}`.replace(/\n/g, "\r\n");
    writeTasks(content);

    expect(textOf(run(VALIDATE))).toBe(`${TASKS_PATH}: 2 task prompts valid`);
    const result = run(`${VALIDATE} --dispatch T020`);

    expect(hasErrorBlock(result)).toBe(false);
    expect(allSimulated(result)).toBe(true);
    expect(JSON.parse(textOf(result))).toEqual({
      agent: "focused-implementer",
      tier: "cheap",
      model: "claude-haiku-5.5",
      fallback_model: "claude-sonnet-5",
      execution: "split",
    });
    expect(readWorkspaceFile(TASKS_PATH)).toBe(content);
  });

  it("qa.validateTasks.emptyLists.refusesDispatchAndAcceptsExactlyThreeOwnedFiles", () => {
    writeTasks(
      TASKS_MD.replace(
        "  owned_files:\n    - src/services/enrollment-cap.ts\n",
        "  owned_files: []\n",
      ).replace(
        "  do_not_modify:\n    - src/entities/course.ts\n",
        "  do_not_modify: []\n",
      ),
    );

    const refused = run(`${VALIDATE} --dispatch T014`);

    expect(textOf(refused)).toContain("owned_files must be a non-empty list");
    expect(textOf(refused)).toContain("do_not_modify must be a non-empty list");
    expect(hasErrorBlock(refused)).toBe(true);
    expect(allSimulated(refused)).toBe(true);
    expect(textOf(refused)).not.toContain('"agent":');

    writeTasks(
      TASKS_MD.replace(
        "    - src/services/enrollment-cap.ts\n",
        "    - src/services/enrollment-cap.ts\n    - src/a.ts\n    - src/b.ts\n",
      ),
    );
    const accepted = run(`${VALIDATE} --dispatch T014`);
    expect(hasErrorBlock(accepted)).toBe(false);
    expect(JSON.parse(textOf(accepted)).agent).toBe("task-executor");
  });

  it("qa.validateTasks.missingAcceptanceCommand.refusesDispatch", () => {
    writeTasks(TASKS_MD.replace("    command: npm test\n", ""));

    const result = run(`${VALIDATE} --dispatch T014`);

    expect(textOf(result)).toContain("acceptance needs a command and an expect");
    expect(hasErrorBlock(result)).toBe(true);
    expect(allSimulated(result)).toBe(true);
    expect(textOf(result)).not.toContain('"agent":');
  });

  it("qa.validateTasks.invalidFallbackTier.refusesDispatch", () => {
    writeTasks(
      TASKS_MD.replace("fallback_tier: premium", "fallback_tier: claude-opus-5.5"),
    );

    const result = run(`${VALIDATE} --dispatch T014`);

    expect(textOf(result)).toContain(
      "fallback_tier claude-opus-5.5 is not a registry tier",
    );
    expect(hasErrorBlock(result)).toBe(true);
    expect(allSimulated(result)).toBe(true);
    expect(textOf(result)).not.toContain('"agent":');
  });

  it("qa.validateTasks.invalidExecutionMode.refusesDispatch", () => {
    writeTasks(TASKS_MD.replace("execution: agent", "execution: manual"));

    const result = run(`${VALIDATE} --dispatch T014`);

    expect(textOf(result)).toContain("execution must be one of agent | split | human");
    expect(hasErrorBlock(result)).toBe(true);
    expect(allSimulated(result)).toBe(true);
    expect(textOf(result)).not.toContain('"agent":');
  });

  it("qa.validateTasks.optionalDispatchFields.defaultForEveryTier", () => {
    const cases = [
      ["cheap", "claude-haiku-5.5", "claude-sonnet-5"],
      ["standard", "claude-sonnet-5", "claude-opus-5.5"],
      ["premium", "claude-opus-5.5", "claude-opus-5.5"],
    ] as const;
    for (const [tier, model, fallback] of cases) {
      writeTasks(
        TASKS_MD.replace("  agent: task-executor\n", "")
          .replace("  fallback_tier: premium\n", "")
          .replace("  execution: agent\n", "")
          .replace("  tier: standard\n", `  tier: ${tier}\n`),
      );

      const result = run(`${VALIDATE} --dispatch T014`);

      expect(hasErrorBlock(result), tier).toBe(false);
      expect(allSimulated(result), tier).toBe(true);
      expect(JSON.parse(textOf(result)), tier).toEqual({
        agent: "task-executor",
        tier,
        model,
        fallback_model: fallback,
        execution: "agent",
      });
    }
  });

  it("validateTasks.modelLiteralTier.fails", () => {
    writeTasks(TASKS_MD.replace("tier: standard", "tier: claude-sonnet-5"));

    const result = run(VALIDATE);

    expect(firstBlock(result).tone).toBe("error");
    expect(allSimulated(result)).toBe(true);
    expect(textOf(result)).toContain(
      "tier claude-sonnet-5 is not a registry tier (cheap, standard, premium)",
    );
  });

  it("validateTasks.threeSegmentCorrelationKey.fails", () => {
    writeTasks(
      TASKS_MD.replace(
        "correlation_key: 001-enrollment-cap/implement/T014/3f9a2c1e",
        "correlation_key: 001-enrollment-cap/implement/T014",
      ),
    );

    const result = run(VALIDATE);

    expect(textOf(result)).toContain("correlation_key must be");
    expect(textOf(result)).toContain("four segments");
  });

  it("validateTasks.missingOwnedFiles.failsNamingTheField", () => {
    writeTasks(
      TASKS_MD.replace(
        "  owned_files:\n    - src/services/enrollment-cap.ts\n",
        "",
      ),
    );

    expect(textOf(run(VALIDATE))).toContain("missing fields: owned_files");
  });

  it("validateTasks.missingDoNotModifyAcceptanceTierAndKey.failsNamingEveryField", () => {
    writeTasks(
      "# Tasks\n\n- [ ] T014 [US1] Thing\n\n  ```yaml task-prompt\n  objective: x\n  owned_files:\n    - src/a.ts\n  ```\n",
    );

    expect(textOf(run(VALIDATE))).toContain(
      "missing fields: do_not_modify, acceptance, tier, correlation_key",
    );
  });

  it("validateTasks.ownedFileThatIsAlsoDoNotModify.fails", () => {
    writeTasks(
      TASKS_MD.replace("    - src/entities/course.ts", "    - src/services/"),
    );

    expect(textOf(run(VALIDATE))).toContain(
      "src/services/enrollment-cap.ts is both owned and do-not-modify",
    );
  });

  it("validateTasks.moreThanThreeOwnedFiles.failsOnSizing", () => {
    writeTasks(
      TASKS_MD.replace(
        "    - src/services/enrollment-cap.ts\n",
        "    - src/a.ts\n    - src/b.ts\n    - src/c.ts\n    - src/d.ts\n",
      ),
    );

    expect(textOf(run(VALIDATE))).toContain(
      "sizing: more than 3 owned files, split the task",
    );
  });

  it("validateTasks.acceptanceWithoutExpect.fails", () => {
    writeTasks(TASKS_MD.replace("    expect: exit 0\n", ""));

    expect(textOf(run(VALIDATE))).toContain(
      "acceptance needs a command and an expect",
    );
  });

  it("validateTasks.fallbackTierEqualToTier.fails", () => {
    writeTasks(
      TASKS_MD.replace("fallback_tier: premium", "fallback_tier: standard"),
    );

    expect(textOf(run(VALIDATE))).toContain(
      "fallback_tier must differ from tier",
    );
  });

  it("validateTasks.inlineOwnedFilesList.isReadLikeABlockList", () => {
    writeTasks(
      TASKS_MD.replace(
        "  owned_files:\n    - src/services/enrollment-cap.ts\n",
        "  owned_files: [src/services/enrollment-cap.ts]\n",
      ),
    );

    expect(textOf(run(VALIDATE))).toBe(`${TASKS_PATH}: 1 task prompt valid`);
  });

  it("validateTasks.taskLineWithoutAPromptBlock.fails", () => {
    writeTasks("# Tasks\n\n- [ ] T014 [US1] No block here\n");

    const result = run(VALIDATE);

    expect(textOf(result)).toBe(
      `${TASKS_PATH}: line 3 T014: no yaml task-prompt block`,
    );
    expect(hasErrorBlock(result)).toBe(true);
  });

  it("validateTasks.fileWithNoTasks.fails", () => {
    writeTasks("# Tasks\n\nnothing yet\n");

    expect(textOf(run(VALIDATE))).toContain("no T tasks found");
  });

  it("validateTasks.humanExecution.isNotDispatched", () => {
    writeTasks(TASKS_MD.replace("execution: agent", "execution: human"));

    const result = run(`${VALIDATE} --dispatch T014`);

    expect(firstBlock(result).tone).toBe("error");
    expect(textOf(result)).toContain("execution: human");
  });

  it("validateTasks.invalidFile.failsBeforeDispatching", () => {
    writeTasks(TASKS_MD.replace("tier: standard", "tier: gpt-5"));

    const result = run(`${VALIDATE} --dispatch T014`);

    expect(textOf(result)).toContain("is not a registry tier");
    expect(textOf(result)).not.toContain('"agent"');
  });

  it("validateTasks.printAndStampRun.areNotSimulatedAndSaySo", () => {
    writeTasks();

    for (const flag of ["--print T014", "--stamp-run 3f9a2c1e"]) {
      const result = run(`${VALIDATE} ${flag}`);

      expect(firstBlock(result).tone).toBe("error");
      expect(textOf(result)).toContain("not simulated");
    }
  });
});

describe("simulated node: anything else", () => {
  it("node.unknownScript.listsTheSimulatedScriptsAsAnError", () => {
    const result = run("node ./scripts/other.mjs");

    expect(firstBlock(result).tone).toBe("error");
    expect(allSimulated(result)).toBe(true);
    expect(textOf(result)).toContain("cannot run scripts/other.mjs");
    expect(textOf(result)).toContain(
      "enterprise-harness-bundle/scripts/install.mjs",
    );
    expect(textOf(result)).toContain("labs/fixtures/lab24/scripts/route.mjs");
  });

  it("node.bareCommand.saysNoScriptWasGiven", () => {
    expect(textOf(run("node"))).toContain("no script given");
  });
});

describe("simulated specify CLI: version and presets (lab 22)", () => {
  it("specifyVersion.andCheck.printTheRegistryPin", () => {
    const pin = /^spec_kit_version:\s*"?([\d.]+)"?/m.exec(REGISTRY)?.[1];
    const expected = `specify ${pin} (simulated — pinned in docs/_meta/registry.yaml)`;

    for (const line of ["specify --version", "specify check"]) {
      const result = run(line);

      expect(textOf(result), line).toBe(expected);
      expect(allSimulated(result)).toBe(true);
    }
  });

  it("specify.unknownSubcommand.printsTheSupportedUsage", () => {
    const result = run("specify init demo");

    expect(textOf(result)).toContain("supported:");
    expect(textOf(result)).toContain("workflow (resolve speckit");
    expect(allSimulated(result)).toBe(true);
  });

  it("presetList.noPresetYet.errorsNamingTheCard", () => {
    const result = run("specify preset list");

    expect(firstBlock(result).tone).toBe("error");
    expect(allSimulated(result)).toBe(true);
    expect(textOf(result)).toContain(`${PRESET_PATH} not found`);
  });

  it("presetList.authoredPreset.printsTheEnabledPreset", () => {
    writePreset();

    const result = run("specify preset list");

    expect(textOf(result)).toBe(
      "Contoso SDD Standards (contoso-sdd) v1.0.0 — enabled — priority 10 (replace, wrap, append)",
    );
    expect(allSimulated(result)).toBe(true);
  });

  it("presetResolve.planTemplateWithPlaceholder.printsTheWrapChain", () => {
    writePreset();

    const result = run("specify preset resolve plan-template");

    expect(blocksOf(result).map((b) => b.text)).toEqual([
      "plan-template: composition chain (top layer from: contoso-sdd v1.0.0, strategy: wrap)",
      "1. [base] core → .specify/templates/plan-template.md",
      "2. [wrap] contoso-sdd v1.0.0 → .specify/presets/contoso-sdd/templates/plan-template.md",
    ]);
    expect(allSimulated(result)).toBe(true);
    expect(hasErrorBlock(result)).toBe(false);
  });

  describe("presetResolve with a wrapper that lost its {CORE_TEMPLATE}", () => {
    const CHAIN = [
      "plan-template: composition chain (top layer from: contoso-sdd v1.0.0, strategy: wrap)",
      "1. [base] core → .specify/templates/plan-template.md",
      "2. [wrap] contoso-sdd v1.0.0 → .specify/presets/contoso-sdd/templates/plan-template.md",
    ];
    const WARNINGS = [
      "Warning: composition error: Wrap strategy in 'contoso-sdd v1.0.0' is missing the {CORE_TEMPLATE} placeholder.",
      "The wrapper must contain {CORE_TEMPLATE} to indicate where the lower-priority content should be inserted.",
      "Warning: composition cannot produce output (no base layer with 'replace' strategy)",
    ];
    const resolveBroken = (): RunResult => {
      writePreset();
      writeWorkspaceFile(
        PLAN_PATH,
        PLAN_WRAP_TEMPLATE.replace("{CORE_TEMPLATE}", ""),
      );
      return run("specify preset resolve plan-template");
    };
    const texts = (result: RunResult): string[] =>
      blocksOf(result).map((b) => b.text);

    it("presetResolve.planTemplateWithoutPlaceholder.stillPrintsTheSameChain", () => {
      const result = resolveBroken();

      expect(texts(result).filter((text) => CHAIN.includes(text))).toEqual(
        CHAIN,
      );
    });

    it("presetResolve.planTemplateWithoutPlaceholder.warnsInTheCommandsWordsAsErrors", () => {
      const result = resolveBroken();

      expect(
        blocksOf(result)
          .filter((b) => b.tone === "error")
          .map((b) => b.text),
      ).toEqual(WARNINGS);
    });

    it("presetResolve.planTemplateWithoutPlaceholder.printsTheWarningsAboveTheChainLikeTheRealCommand", () => {
      const result = texts(resolveBroken());

      expect(result.indexOf(WARNINGS[2] ?? "")).toBeLessThan(
        result.indexOf(CHAIN[1] ?? ""),
      );
    });

    it("presetResolve.planTemplateWithoutPlaceholder.keepsEveryLineOfTheHealthyOutput", () => {
      writePreset();
      const healthy = texts(run("specify preset resolve plan-template"));

      expect(texts(resolveBroken())).toEqual(expect.arrayContaining(healthy));
    });

    it("presetResolve.planTemplateWithoutPlaceholder.doesNotToneTheChainAsAnError", () => {
      const result = resolveBroken();

      expect(
        blocksOf(result)
          .filter((b) => CHAIN.includes(b.text))
          .map((b) => b.tone),
      ).toEqual([undefined, undefined, undefined]);
    });

    it("presetResolve.planTemplateWithoutPlaceholder.endsWithTheHintToPutTheTokenBack", () => {
      const last = blocksOf(resolveBroken()).at(-1);

      expect(last).toMatchObject({
        text: `Put {CORE_TEMPLATE} back in ${PLAN_PATH} (once), then resolve again.`,
        tone: "dim",
      });
    });

    it("presetResolve.planTemplateWithoutPlaceholder.isSimulatedThroughout", () => {
      expect(allSimulated(resolveBroken())).toBe(true);
    });
  });

  it("presetResolve.placeholderRestored.chainsAgain", () => {
    writePreset();
    writeWorkspaceFile(
      PLAN_PATH,
      PLAN_WRAP_TEMPLATE.replace("{CORE_TEMPLATE}", ""),
    );
    expect(textOf(run("specify preset resolve plan-template"))).toContain(
      "composition error",
    );

    writeWorkspaceFile(PLAN_PATH, PLAN_WRAP_TEMPLATE);

    expect(textOf(run("specify preset resolve plan-template"))).toContain(
      "2. [wrap] contoso-sdd v1.0.0",
    );
  });

  it("presetResolve.missingPlanTemplate.errorsNamingTheCard", () => {
    const result = run("specify preset resolve plan-template");

    expect(firstBlock(result).tone).toBe("error");
    expect(textOf(result)).toContain(`${PLAN_PATH} not found`);
  });

  it("presetResolve.specTemplate.printsTheReplaceLayer", () => {
    const result = run("specify preset resolve spec-template");

    expect(textOf(result)).toBe(
      "spec-template: .specify/presets/contoso-sdd/templates/spec-template.md (top layer from: contoso-sdd v1.0.0, strategy: replace)",
    );
    expect(allSimulated(result)).toBe(true);
  });

  it("presetResolve.presetIdOrNoName.errors", () => {
    const byId = run("specify preset resolve contoso-sdd");
    const bare = run("specify preset resolve");

    expect(firstBlock(byId).tone).toBe("error");
    expect(textOf(byId)).toContain("not a preset id");
    expect(firstBlock(bare).tone).toBe("error");
    expect(textOf(bare)).toContain("usage: specify preset resolve");
  });

  it("presetCatalogList.printsInstallableAndDiscoveryOnlyCatalogs", () => {
    const result = run("specify preset catalog list");

    expect(blocksOf(result).map((b) => b.text)).toEqual([
      "contoso-approved (priority 1) — install allowed",
      "community (priority 2) — discovery only",
    ]);
    expect(allSimulated(result)).toBe(true);
  });

  it("presetAdd.communityPresetId.isRefusedAsDiscoveryOnly", () => {
    const result = run("specify preset add acme-governance");

    expect(firstBlock(result)).toMatchObject({
      text: "Error: Preset 'acme-governance' is from the 'community' catalog which is discovery-only (install not allowed). Add the catalog with --install-allowed or install from the preset's repository directly with --from.",
      tone: "error",
      sim: true,
    });
    expect(blocksOf(result)).toHaveLength(1);
  });

  it("presetAdd.devAndFromForms.areNotTheCommunityRefusal", () => {
    writePreset();

    const dev = run(
      "specify preset add --dev ../labs/fixtures/lab22/contoso-sdd",
    );
    const from = run(
      "specify preset add --from https://example.com/preset.zip",
    );

    expect(textOf(dev)).toContain("Preset 'contoso-sdd' v1.0.0 is installed");
    expect(hasErrorBlock(dev)).toBe(false);
    expect(textOf(from)).toContain("does not simulate");
    expect(textOf(from)).not.toContain("discovery-only");
    expect(textOf(from)).not.toContain("community");
  });

  it("presetAdd.devWithoutAuthoredPreset.errors", () => {
    const result = run(
      "specify preset add --dev ../labs/fixtures/lab22/contoso-sdd",
    );

    expect(firstBlock(result).tone).toBe("error");
    expect(textOf(result)).toContain(PRESET_PATH);
  });

  it("presetAdd.orgPreset.saysAlreadyInstalledOrNotInAnyCatalog", () => {
    expect(textOf(run("specify preset add contoso-sdd"))).toContain(
      "not found in any active catalog",
    );

    writePreset();

    expect(textOf(run("specify preset add contoso-sdd"))).toContain(
      "already installed",
    );
  });

  it("presetAdd.noArgument.printsUsage", () => {
    expect(firstBlock(run("specify preset add")).tone).toBe("error");
  });

  it("presetCatalogs.addAndRemove.areNotSimulated", () => {
    expect(
      textOf(run("specify preset catalog add https://example.com/c.json")),
    ).toContain("usage: specify preset catalog list");
  });

  describe("bundleValidate depends on its flags", () => {
    const FIXTURE = "../labs/fixtures/lab22/contoso-sdd-bundle";
    const EXTENSION_NOTICE =
      "! Could not verify extension 'contoso-review' offline (not bundled or installed); re-run validate online to check catalogs.";
    const WORKFLOW_NOTICE =
      "! Could not verify workflow 'contoso-sdlc' offline (not bundled or installed); re-run validate online to check catalogs.";
    const VALID = "✓ contoso-sdd is well-formed and valid.";
    const texts = (result: RunResult): string[] =>
      blocksOf(result).map((b) => b.text);

    it("bundleValidate.noPath.looksInTheProjectDoesNotFindTheManifestAndErrors", () => {
      const result = run("specify bundle validate");

      expect(blocksOf(result)).toEqual([
        {
          text: "Error: No bundle.yml found at '~/labs/contoso-university/bundle.yml'.",
          tone: "error",
          sim: true,
        },
      ]);
    });

    it("bundleValidate.offlineWithoutPath.stillLooksInTheProjectAndErrors", () => {
      const result = run("specify bundle validate --offline");

      expect([textOf(result).includes("No bundle.yml found"), hasErrorBlock(result)]).toEqual([true, true]);
    });

    it("bundleValidate.noPath.neverPrintsTheValidLine", () => {
      expect(textOf(run("specify bundle validate"))).not.toContain(VALID);
    });

    it("bundleValidate.pathAndOffline.printsTheTwoNoticesThenTheValidLine", () => {
      const result = run(`specify bundle validate --path ${FIXTURE} --offline`);

      expect(texts(result)).toEqual([EXTENSION_NOTICE, WORKFLOW_NOTICE, VALID]);
    });

    it("bundleValidate.pathAndOffline.noticesAreSimulatedAndNotErrorToned", () => {
      const result = run(`specify bundle validate --path ${FIXTURE} --offline`);

      expect({
        simulated: allSimulated(result),
        error: hasErrorBlock(result),
        tones: blocksOf(result).map((b) => b.tone),
      }).toEqual({
        simulated: true,
        error: false,
        tones: [undefined, undefined, "success"],
      });
    });

    it.each([
      ["the flags in the other order", `--offline --path ${FIXTURE}`],
      ["the equals form of --path", `--path=${FIXTURE} --offline`],
      ["a trailing slash", `--path ${FIXTURE}/ --offline`],
      ["the manifest file itself", `--path ${FIXTURE}/bundle.yml --offline`],
    ])("bundleValidate.pathAndOffline.accepts %s", (_what, flags) => {
      expect(texts(run(`specify bundle validate ${flags}`))).toEqual([
        EXTENSION_NOTICE,
        WORKFLOW_NOTICE,
        VALID,
      ]);
    });

    it("bundleValidate.pathWithoutOffline.namesTheTwoUnresolvedReferences", () => {
      const result = run(`specify bundle validate --path ${FIXTURE}`);

      expect(texts(result)).toEqual([
        "Manifest is invalid:",
        "  - Unresolved reference extension:contoso-review@1.0.0: extension 'contoso-review' is not bundled, installed, or present in any active catalog.",
        "  - Unresolved reference workflow:contoso-sdlc@1.0.0: workflow 'contoso-sdlc' is not bundled, installed, or present in any active catalog.",
      ]);
    });

    it("bundleValidate.pathWithoutOffline.isErrorTonedAndSimulated", () => {
      const result = run(`specify bundle validate --path ${FIXTURE}`);

      expect([
        blocksOf(result).every((b) => b.tone === "error"),
        allSimulated(result),
      ]).toEqual([true, true]);
    });

    it("bundleValidate.pathWithoutOffline.doesNotNameThePresetBecauseItResolves", () => {
      const output = textOf(run(`specify bundle validate --path ${FIXTURE}`));

      expect([
        output.includes("contoso-sdd"),
        output.includes("preset"),
        output.includes(VALID),
      ]).toEqual([false, false, false]);
    });

    it("bundleValidate.pathAndOffline.doesNotDependOnTheCardsHavingBeenWritten", () => {
      const without = texts(
        run(`specify bundle validate --path ${FIXTURE} --offline`),
      );
      writePreset();

      expect(
        texts(run(`specify bundle validate --path ${FIXTURE} --offline`)),
      ).toEqual(without);
    });

    it.each([
      ["a directory that is not the fixture", "./elsewhere", "./elsewhere/bundle.yml"],
      ["an absolute path outside the sandbox", "/etc", "/etc/bundle.yml"],
      ["a manifest file that is not the fixture's", "./other/bundle.yml", "./other/bundle.yml"],
    ])("bundleValidate.pathTo.%s.isNotFoundAndIsNeverRead", (_what, path, manifest) => {
      const result = run(`specify bundle validate --path ${path} --offline`);

      expect(blocksOf(result)).toEqual([
        {
          text: `Error: No bundle.yml found at '${manifest}'.`,
          tone: "error",
          sim: true,
        },
      ]);
    });

    it.each([
      ["at the end", "specify bundle validate --path"],
      ["before another flag", "specify bundle validate --path --offline"],
      ["as an empty equals form", "specify bundle validate --path= --offline"],
    ])("bundleValidate.pathWithNoValue.%s.saysItNeedsAnArgument", (_where, line) => {
      expect(texts(run(line))).toEqual([
        "Error: Option '--path' requires an argument.",
      ]);
    });

    it("bundleValidate.anotherSubcommand.printsTheUsage", () => {
      expect(texts(run("specify bundle"))).toEqual([
        "usage: specify bundle validate [--path <dir>] [--offline]",
      ]);
    });
  });
});

describe("simulated specify CLI: workflow overlay, run and rework (lab 23)", () => {
  it("workflowResolve.cardOverlay.printsTheTenStepAttributionAndATick", () => {
    writeOverlay();

    const result = run("specify workflow resolve speckit");

    expect(blocksOf(result).map((b) => b.text)).toEqual([
      "Step attribution:",
      "  • epic: project:contoso-stages",
      "  • review-epic: project:contoso-stages",
      "  • specify: base",
      "  • review-spec: base",
      "  • plan: base",
      "  • review-plan: base",
      "  • tasks: base",
      "  • implement: base",
      "  • qa-review: project:contoso-stages",
      "  • review-qa: project:contoso-stages",
      "✓ Resolved speckit: 10 steps, 4 from project:contoso-stages.",
    ]);
    expect(allSimulated(result)).toBe(true);
  });

  it("workflowResolve.noOverlayYet.errorsNamingTheExtendedWorkflowsPath", () => {
    const result = run("specify workflow resolve speckit");

    expect(firstBlock(result).tone).toBe("error");
    expect(allSimulated(result)).toBe(true);
    expect(textOf(result)).toContain(OVERLAY_PATH);
  });

  it("workflowResolve.reworkOnReject.passesBecauseResolveChecksAnchorsOnly", () => {
    writeOverlay(
      OVERLAY_YML.replaceAll("on_reject: retry", "on_reject: rework"),
    );

    const result = run("specify workflow resolve speckit");

    expect(hasErrorBlock(result)).toBe(false);
    expect(textOf(result)).toContain("Step attribution");
    expect(textOf(result)).toContain("✓ Resolved speckit");
    expect(textOf(result)).not.toContain("Heads-up");
    expect(textOf(result)).not.toContain("only at 'specify workflow run'");
    expect(allSimulated(result)).toBe(true);
  });

  it("workflowResolve.gatePolicyThatRunWouldAskToChange.stillPassesAtResolve", () => {
    for (const yml of [
      OVERLAY_YML.replaceAll("      on_reject: retry\n", ""),
      OVERLAY_YML.replaceAll("on_reject: retry", "on_reject: abort"),
      OVERLAY_YML.replaceAll("on_reject: retry", "on_reject: skip"),
    ]) {
      writeOverlay(yml);

      expect(hasErrorBlock(run("specify workflow resolve speckit"))).toBe(false);
    }
  });

  it("workflowResolve.wrongExtends.fails", () => {
    writeOverlay(
      OVERLAY_YML.replace("extends: speckit", "extends: contoso-sdlc"),
    );

    expect(textOf(run("specify workflow resolve speckit"))).toContain(
      "must declare 'extends: speckit'",
    );
  });

  it("workflowResolve.anchorOnAStepTheOverlayInserted.failsWithTheBaseStepMessage", () => {
    writeOverlay(
      OVERLAY_YML.replace(
        "insert_before: specify\n    step:\n      id: review-epic",
        "insert_after: epic\n    step:\n      id: review-epic",
      ),
    );

    const result = run("specify workflow resolve speckit");

    expect(textOf(result)).toContain(
      "Overlay 'contoso-stages' has invalid edits:",
    );
    expect(textOf(result)).toContain(
      "Edit 1: anchor 'epic' does not match any base step id.",
    );
  });

  it("workflowResolve.missingRequiredAnchors.fails", () => {
    writeOverlay(
      OVERLAY_YML.replaceAll("insert_after: implement", "insert_after: tasks"),
    );

    expect(textOf(run("specify workflow resolve speckit"))).toContain(
      "must anchor its stages on base steps",
    );
  });

  it("workflowResolve.otherWorkflowOrNone.errors", () => {
    writeOverlay();

    expect(textOf(run("specify workflow resolve contoso-sdlc"))).toContain(
      "workflow 'contoso-sdlc' not found",
    );
    expect(textOf(run("specify workflow resolve"))).toContain(
      "usage: specify workflow resolve speckit",
    );
  });

  it("workflowRun.cardOverlay.parksTheRunOnReviewQaAndWritesItsState", () => {
    writeOverlay();

    const result = run("specify workflow run speckit");

    expect(textOf(result)).toBe(
      "Status: paused | Run ID: 7996baf9 (stopped at gate review-qa — resume with: specify workflow resume 7996baf9)",
    );
    expect(allSimulated(result)).toBe(true);
    expect(readWorkspaceFile(RUN_STATE_PATH)).toBe(
      '{"run_id":"7996baf9","workflow_id":"speckit","status":"paused","current_step_id":"review-qa","on_reject":"retry"}',
    );
  });

  it("workflowRun.noOverlay.errorsAndWritesNoState", () => {
    const result = run("specify workflow run speckit");

    expect(firstBlock(result).tone).toBe("error");
    expect(fileExists(RUN_STATE_PATH)).toBe(false);
  });

  it("workflowRun.reworkOnReject.failsAndWritesNoState", () => {
    writeOverlay(
      OVERLAY_YML.replaceAll("on_reject: retry", "on_reject: rework"),
    );

    const result = run("specify workflow run speckit");

    expect(firstBlock(result).tone).toBe("error");
    expect(textOf(result)).toContain(
      "'on_reject' must be 'abort', 'skip', or 'retry'",
    );
    expect(textOf(result)).not.toContain("Heads-up");
    expect(fileExists(RUN_STATE_PATH)).toBe(false);
  });

  it("workflowRun.gatePolicyThatCannotParkTheRun.failsAskingForRetryAndWritesNoState", () => {
    // resolve passes these (it checks anchors only); the bench's run parks on a gate, so it needs a `retry` one.
    for (const yml of [
      OVERLAY_YML.replaceAll("      on_reject: retry\n", ""),
      OVERLAY_YML.replaceAll("on_reject: retry", "on_reject: abort"),
      OVERLAY_YML.replaceAll("on_reject: retry", "on_reject: skip"),
    ]) {
      writeOverlay(yml);

      const result = run("specify workflow run speckit");

      expect(firstBlock(result).tone).toBe("error");
      expect(textOf(result)).toContain("set 'on_reject: retry'");
      expect(fileExists(RUN_STATE_PATH)).toBe(false);
    }
  });

  it("qa.workflowRun.refusedOverlay.preservesTheExistingCompletedRun", () => {
    // The bench never completes a run itself (resume returns PAUSED), so a completed run is one a real CLI left behind.
    writeOverlay();
    run("specify workflow run speckit");
    writeWorkspaceFile(
      RUN_STATE_PATH,
      `${JSON.stringify({ ...JSON.parse(readWorkspaceFile(RUN_STATE_PATH)), status: "completed" }, null, 2)}\n`,
    );
    const before = readWorkspaceFile(RUN_STATE_PATH);
    writeOverlay(OVERLAY_YML.replaceAll("on_reject: retry", "on_reject: rework"));

    const result = run("specify workflow run speckit");

    expect(readWorkspaceFile(RUN_STATE_PATH)).toBe(before);
    expect(hasErrorBlock(result)).toBe(true);
    expect(allSimulated(result)).toBe(true);
    expect(JSON.parse(textOf(run("specify workflow status 7996baf9 --json"))).status)
      .toBe("completed");
    expect(runVerify("lab23/overlay").pass).toBe(false);
  });

  it("qa.workflowRun.unknownWorkflow.neverOverwritesAnExistingRun", () => {
    writeOverlay();
    run("specify workflow run speckit");
    run("specify workflow resume 7996baf9");
    const before = readWorkspaceFile(RUN_STATE_PATH);

    for (const line of ["specify workflow run", "specify workflow run typo"]) {
      const result = run(line);

      expect(readWorkspaceFile(RUN_STATE_PATH), line).toBe(before);
      expect(hasErrorBlock(result), line).toBe(true);
      expect(allSimulated(result), line).toBe(true);
    }
  });

  it("workflowStatus.noRuns.saysSoAndJsonIsAnEmptyArray", () => {
    expect(textOf(run("specify workflow status"))).toContain(
      "No workflow runs yet",
    );
    expect(JSON.parse(textOf(run("specify workflow status --json")))).toEqual(
      [],
    );
  });

  it("workflowStatus.afterARun.printsThePausedRunAsTextAndJson", () => {
    writeOverlay();
    run("specify workflow run speckit");

    const text = run("specify workflow status 7996baf9");
    const everyRun = run("specify workflow status");
    const json = run("specify workflow status 7996baf9 --json");
    const jsonList = run("specify workflow status --json");

    expect(textOf(text)).toBe(
      "Status: paused | Run ID: 7996baf9 (stopped at gate review-qa — resume with: specify workflow resume 7996baf9)",
    );
    expect(textOf(everyRun)).toBe(textOf(text));
    expect(JSON.parse(textOf(json))).toEqual({
      run_id: "7996baf9",
      workflow_id: "speckit",
      status: "paused",
      current_step_id: "review-qa",
      on_reject: "retry",
    });
    expect(JSON.parse(textOf(jsonList))).toHaveLength(1);
    expect(allSimulated(json)).toBe(true);
  });

  it("qa.workflowStatus.multipleRuns.ignoresNonRunEntriesAndReadsWithoutWriting", () => {
    writeOverlay();
    run("specify workflow run speckit");
    const paused = readWorkspaceFile(RUN_STATE_PATH);
    const completedPath = ".specify/workflows/runs/00000001/state.json";
    const completed = {
      ...JSON.parse(paused),
      run_id: "00000001",
      status: "completed",
    };
    const saved = `${JSON.stringify(completed, null, 2)}\n`;
    writeWorkspaceFile(completedPath, saved);
    writeWorkspaceFile(".specify/workflows/runs/ffffffff/notes.md", "No state yet.");
    writeWorkspaceFile(".specify/workflows/runs/notes.md", "Not a run directory.");

    const json = run("specify workflow status --json");
    const text = run("specify workflow status");

    expect(JSON.parse(textOf(json))).toEqual([completed, JSON.parse(paused)]);
    expect(blocksOf(text).map((b) => b.text)).toEqual([
      "Status: completed | Run ID: 00000001",
      "Status: paused | Run ID: 7996baf9 (stopped at gate review-qa — resume with: specify workflow resume 7996baf9)",
    ]);
    expect(allSimulated(json)).toBe(true);
    expect(allSimulated(text)).toBe(true);
    expect(readWorkspaceFile(completedPath)).toBe(saved);
    expect(readWorkspaceFile(RUN_STATE_PATH)).toBe(paused);
  });

  it("workflowStatus.unknownOrMalformedRunId.errors", () => {
    expect(textOf(run("specify workflow status 3f9a2c1e"))).toContain(
      "run '3f9a2c1e' not found",
    );
    expect(textOf(run("specify workflow status ../../etc"))).toContain(
      "is not a run id",
    );
  });

  it("workflowResume.pausedRun.returnsPausedInsteadOfPromptingAndNeverApproves", () => {
    writeOverlay();
    run("specify workflow run speckit");

    const result = run("specify workflow resume 7996baf9");

    expect(blocksOf(result).map((b) => b.text)).toEqual([
      "Resuming run 7996baf9 at gate review-qa …",
      "Gate review-qa ran again. With no interactive terminal it returned PAUSED instead of prompting.",
      "Status: paused | Run ID: 7996baf9 (stopped at gate review-qa — resume with: specify workflow resume 7996baf9)",
      "No gate was answered. The browser runner in this lab is where a gate is answered.",
    ]);
    expect(hasErrorBlock(result)).toBe(false);
    expect(allSimulated(result)).toBe(true);
    expect(textOf(result)).not.toMatch(/approve|completed/i);
    expect(readWorkspaceFile(RUN_STATE_PATH)).toContain('"status": "paused"');
    expect(JSON.parse(readWorkspaceFile(RUN_STATE_PATH))).toEqual({
      run_id: "7996baf9",
      workflow_id: "speckit",
      status: "paused",
      current_step_id: "review-qa",
      on_reject: "retry",
    });
    expect(textOf(run("specify workflow status 7996baf9"))).toBe(
      "Status: paused | Run ID: 7996baf9 (stopped at gate review-qa — resume with: specify workflow resume 7996baf9)",
    );
  });

  it("workflowResume.completedRun.cannotBeResumedAgain", () => {
    // The bench never completes a run itself, so this is a run a real CLI completed.
    writeWorkspaceFile(
      RUN_STATE_PATH,
      JSON.stringify({ run_id: "7996baf9", workflow_id: "speckit", status: "completed", current_step_id: "review-qa" }),
    );

    const result = run("specify workflow resume 7996baf9");

    expect(firstBlock(result).tone).toBe("error");
    expect(textOf(result)).toContain("is completed, not paused");
  });

  it("workflowResume.runAgainAfterAResume.parksTheRunOnTheGateAgain", () => {
    writeOverlay();
    run("specify workflow run speckit");
    run("specify workflow resume 7996baf9");

    run("specify workflow run speckit");

    expect(JSON.parse(readWorkspaceFile(RUN_STATE_PATH)).status).toBe("paused");
  });

  it("workflowResume.unknownRunNoIdOrBadId.errors", () => {
    expect(textOf(run("specify workflow resume 3f9a2c1e"))).toContain(
      "run '3f9a2c1e' not found",
    );
    expect(textOf(run("specify workflow resume"))).toContain(
      "usage: specify workflow resume <run-id>",
    );
    expect(textOf(run("specify workflow resume not-an-id"))).toContain(
      "is not a run id",
    );
  });

  it("workflowResume.statusFileThatIsNotJson.errors", () => {
    writeWorkspaceFile(RUN_STATE_PATH, "{ broken");

    expect(firstBlock(run("specify workflow resume 7996baf9")).tone).toBe(
      "error",
    );
    expect(textOf(run("specify workflow status 7996baf9"))).toContain(
      "is not a JSON run state",
    );
  });

  it("workflow.unsupportedVerb.printsUsage", () => {
    expect(textOf(run("specify workflow overlay list speckit"))).toContain(
      "supported:",
    );
  });

  it("overlayVerifier.reworkOnTheReviewQaGateOnly.failsLikeTheBench", () => {
    // The run parks on review-qa, so it is the obvious gate to edit. The review-epic gate still says
    // `on_reject: retry`, which is all a "retry appears somewhere in the file" check ever looked for.
    const retry = "on_reject: retry";
    const lastGate = OVERLAY_YML.lastIndexOf(retry);
    writeOverlay(
      `${OVERLAY_YML.slice(0, lastGate)}on_reject: rework${OVERLAY_YML.slice(lastGate + retry.length)}`,
    );

    const refused = run("specify workflow run speckit");
    const verified = runVerify("lab23/overlay");

    expect(firstBlock(refused).tone).toBe("error");
    expect(textOf(refused)).toContain("(found 'rework')");
    expect(fileExists(RUN_STATE_PATH)).toBe(false);
    expect(verified.pass).toBe(false);
    expect(verified.message).toContain("(found 'rework')");
  });

  it("overlayVerifier.verdict.agreesWithRunAndResolveOnlyChecksAnchors", () => {
    // Same idea as install.toolVerdict.agreesWithTheLab21BundleVerifier: `run` and the step's verifier look at one file
    // with one full check, so neither may accept what the other refuses. `resolve` checks anchors only, as real Spec
    // Kit does (labs/lab23.md caveat 5), so it passes every overlay whose only problem is its gate policy.
    const retry = "on_reject: retry";
    const lastGate = OVERLAY_YML.lastIndexOf(retry);
    const variants: ReadonlyArray<readonly [string, string, boolean, boolean]> = [
      ["card overlay", OVERLAY_YML, true, true],
      [
        "review-qa gate on rework",
        `${OVERLAY_YML.slice(0, lastGate)}on_reject: rework${OVERLAY_YML.slice(lastGate + retry.length)}`,
        true,
        false,
      ],
      [
        "review-epic gate on rework",
        OVERLAY_YML.replace(retry, "on_reject: rework"),
        true,
        false,
      ],
      [
        "both gates on rework",
        OVERLAY_YML.replaceAll(retry, "on_reject: rework"),
        true,
        false,
      ],
      [
        "one gate abort, the other retry",
        OVERLAY_YML.replace(retry, "on_reject: abort"),
        true,
        true,
      ],
      [
        "every gate abort",
        OVERLAY_YML.replaceAll(retry, "on_reject: abort"),
        true,
        false,
      ],
      [
        "every gate skip",
        OVERLAY_YML.replaceAll(retry, "on_reject: skip"),
        true,
        false,
      ],
      [
        "no on_reject at all",
        OVERLAY_YML.replaceAll(`      ${retry}\n`, ""),
        true,
        false,
      ],
      [
        "a comment that names rework",
        `${OVERLAY_YML}# on_reject: rework is refused\n`,
        true,
        true,
      ],
      [
        "retry followed by a comment",
        OVERLAY_YML.replaceAll(retry, `${retry} # keeps the run paused`),
        true,
        true,
      ],
      [
        "extends another workflow",
        OVERLAY_YML.replace("extends: speckit", "extends: contoso-sdlc"),
        false,
        false,
      ],
      [
        "extends a longer id",
        OVERLAY_YML.replace("extends: speckit", "extends: speckit-fork"),
        false,
        false,
      ],
      [
        "anchor on a step the overlay inserted",
        OVERLAY_YML.replace(
          "insert_before: specify\n    step:\n      id: review-epic",
          "insert_after: epic\n    step:\n      id: review-epic",
        ),
        false,
        false,
      ],
      [
        "no insert_after: implement",
        OVERLAY_YML.replaceAll(
          "insert_after: implement",
          "insert_after: tasks",
        ),
        false,
        false,
      ],
    ];
    for (const [name, content, resolveAccepts, runAccepts] of variants) {
      writeOverlay(content);
      const resolved = !hasErrorBlock(run("specify workflow resolve speckit"));
      const ran = !hasErrorBlock(run("specify workflow run speckit"));
      const verified = runVerify("lab23/overlay");

      expect(resolved, `${name}: specify workflow resolve`).toBe(resolveAccepts);
      expect(ran, `${name}: specify workflow run`).toBe(runAccepts);
      expect(
        verified.pass,
        `${name}: lab23/overlay verifier (${verified.message})`,
      ).toBe(runAccepts);
    }
  });
});

describe("simulated /extensions (lab 26)", () => {
  const LISTING =
    "project:enterprise-sdlc-workbench [running] — canvases: sdlc-board, code-map, release-composer";

  it("extensions.inACopilotSession.listsTheWorkbenchAndItsThreeCanvases", () => {
    const result = run("/extensions", "copilot");

    expect(textOf(result)).toBe(LISTING);
    expect(allSimulated(result)).toBe(true);
    expect("action" in result).toBe(false);
  });

  it("copilotExtensions.fromTheShell.printsTheSameListing", () => {
    const result = run("copilot extensions");

    expect(textOf(result)).toBe(LISTING);
    expect(allSimulated(result)).toBe(true);
    expect("action" in result).toBe(false);
  });

  it("extensions.slashCommandInTheShell.isNotAShellCommand", () => {
    expect(textOf(run("/extensions"))).toContain("command not found");
  });

  it("slashCommands.unknownOne.pointsAtExtensionsToo", () => {
    expect(textOf(run("/nope", "copilot"))).toContain("/extensions");
  });
});

// ------------------------------------- shell commands typed inside a Copilot session
//
// A Cmd card runs its lines in whatever mode the terminal is in. In `copilot>` mode a shell line would reach live Copilot as
// a prompt, so the session refuses the lines the labs run as shell commands and keeps the mode. The card guards the click
// (planCmdRun); this is the server's own answer for a line typed, or a card that was sent anyway.

describe("a shell command typed inside a Copilot session", () => {
  const refusal = (command: string): string =>
    `${command} is a shell command, and you're inside a Copilot session. Type /exit, then run it again.`;

  it.each([
    ["specify preset list", "specify"],
    ["vally lint", "vally"],
    ["node enterprise-harness-bundle/scripts/install.mjs", "node"],
    ["specify", "specify"],
    ["vally --version", "vally"],
    ["node labs/fixtures/lab24/scripts/route.mjs --events labs/fixtures/lab24/stage-events", "node"],
  ])("sessionMode.%s.isRefusedNamingTheCommandAndKeepsTheMode", (line, command) => {
    const result = run(line, "copilot");

    expect(textOf(result)).toBe(refusal(command));
    expect(blocksOf(result)).toHaveLength(1);
    expect(firstBlock(result).tone).toBe("error");
    expect(firstBlock(result).sim).toBe(true);
    // No action: the route answers with the mode it was given, so the terminal stays in the session.
    expect("action" in result).toBe(false);
  });

  it.each([
    "node is a runtime",
    "node",
    "node scripts",
    "what does specify mean here?",
    "Specify the acceptance criteria",
    "run vally lint for me",
    "explain node install.mjs",
  ])("sessionMode.prose.%j.stillBecomesAPrompt", (line) => {
    const result = run(line, "copilot");

    expect("action" in result && result.action).toBe("prompt");
    expect("action" in result && result.action === "prompt" && result.prompt).toBe(line);
    expect(blocksOf(result)).toEqual([]);
  });

  it("sessionMode.slashCommands.areUnchanged", () => {
    expect("action" in run("/exit", "copilot") && (run("/exit", "copilot") as { action: string }).action).toBe(
      "exit-copilot",
    );
    expect(textOf(run("/extensions", "copilot"))).toContain("project:enterprise-sdlc-workbench");
  });

  it("shellMode.theSameLines.runAsBeforeAndAreNeverRefused", () => {
    for (const line of [
      "specify preset list",
      "vally --version",
      "node enterprise-harness-bundle/scripts/install.mjs",
    ]) {
      expect(textOf(run(line, "shell")), line).not.toContain("is a shell command");
    }
    expect(run("vally --version", "shell")).toMatchObject({ action: "vally-run", args: ["--version"] });
    expect(allSimulated(run("specify preset list", "shell"))).toBe(true);
  });

  it("shellMode.copilotItself.stillStartsASession", () => {
    expect("action" in run("copilot") && (run("copilot") as { action: string }).action).toBe("enter-copilot");
  });
});
