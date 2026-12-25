import { createHash } from "node:crypto";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  Children,
  Fragment,
  createElement,
  isValidElement,
  type ComponentType,
  type ReactElement,
  type ReactNode,
} from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";
import {
  parseFrontmatter,
  readWorkspaceFile,
  resetSandbox,
  writeWorkspaceFile,
} from "../src/sandbox.js";
import { runVerify } from "../src/verify.js";
import { commandHistory, recordVallyExit, runTerminalLine, type TermBlock } from "../src/sim-terminal.js";
import { runVallyCommand } from "../src/vally-runner.js";
import { SANDBOX_DIR } from "../src/sandbox.js";
import { formatLabRange } from "../../client/src/labs/tracks.js";

const here = dirname(fileURLToPath(import.meta.url));
const client = resolve(here, "../../client/src");
// These two tests replay every Track 5 card and command through the real bench and verifier: about 4 s alone,
// but past the suite's 30 s limit when five worktrees run their gates at once on one machine.
const HEAVY_REPLAY_TIMEOUT_MS = 180_000;
const NUMERIC_IDS = Array.from(
  { length: 27 },
  (_, index) => `lab${String(index + 1).padStart(2, "0")}`,
);
const PATH_IDS = [
  "lab01", "lab02", "lab03", "lab04", "lab05", "lab06", "lab07",
  "lab08", "lab09", "lab10", "lab12", "lab15", "lab11", "lab13",
  "lab14", "lab16", "lab17", "lab18", "lab19", "lab20",
  "lab21", "lab22", "lab23", "lab24", "lab25", "lab26", "lab27",
];

// Import the real client modules through Vite, not a text search or a mock.
// Non-literal paths let the server's NodeNext typecheck remain independent of
// the client's JSX compiler configuration.
interface Step {
  key: string;
  verifyId?: string;
  quiz?: boolean;
  body: ReactNode;
}

interface Lab {
  id: string;
  number: string;
  title: string;
  steps: Step[];
}

interface LabModule {
  labs: Lab[];
  labIndexById: (id: string) => number;
  nextLabIdx: (index: number) => number | undefined;
  previousLabIdx: (index: number) => number | undefined;
}

interface ContentProps {
  children?: ReactNode;
  path?: string;
  content?: string;
  correct?: number;
  options?: string[];
  stepKey?: string;
  lines?: string[];
  label?: string;
  restart?: boolean;
}

let curriculum: LabModule;
let Home: ComponentType;
let Rail: ComponentType;

beforeAll(async () => {
  curriculum = await vi.importActual<LabModule>(resolve(client, "labs/index.ts"));
  ({ Home } = await vi.importActual<{ Home: ComponentType }>(
    resolve(client, "components/Home.tsx"),
  ));
  ({ Rail } = await vi.importActual<{ Rail: ComponentType }>(
    resolve(client, "components/Rail.tsx"),
  ));
});

function step(key: string): Step {
  const found = curriculum.labs
    .flatMap((lab) => lab.steps)
    .find((candidate) => candidate.key === key);
  if (!found) throw new Error(`Missing step ${key}`);
  return found;
}

function elements(node: ReactNode): ReactElement<ContentProps>[] {
  return Children.toArray(node).flatMap((child) => {
    if (!isValidElement<ContentProps>(child)) return [];
    return [child, ...elements(child.props.children)];
  });
}

function card(key: string, path: string): string {
  const content = elements(step(key).body).find(
    (element) => element.props.path === path,
  )?.props.content;
  if (typeof content !== "string") {
    throw new Error(`${key} has no writable card for ${path}`);
  }
  return content;
}

const htmlOf = (node: ReactNode): string =>
  renderToStaticMarkup(createElement(Fragment, null, node));

function plain(html: string): string {
  return html
    .replace(/<[^>]*>/g, " ")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .replace(/\(\s+/g, "(")
    .replace(/\s+\)/g, ")")
    .trim();
}

function rows(html: string): string[][] {
  return [...html.matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map((row) =>
    [...(row[1] ?? "").matchAll(/<td>([\s\S]*?)<\/td>/g)].map((cell) =>
      plain(cell[1] ?? ""),
    ),
  );
}

describe("Phase 6 executable client contracts", () => {
  it("labIndices.numericSlots.preservePersistedLabLocations", () => {
    expect(curriculum.labs.map((lab) => lab.id)).toEqual(NUMERIC_IDS);
    for (const [index, id] of NUMERIC_IDS.entries()) {
      expect(curriculum.labIndexById(id)).toBe(index);
      expect(curriculum.labs[index]?.number).toBe(id.slice(3));
    }
    expect(curriculum.labIndexById("lab99")).toBe(-1);
  });

  it("labIndices.nextAndPrevious.followEveryTrackHandoff", () => {
    for (const [position, id] of PATH_IDS.entries()) {
      const index = curriculum.labIndexById(id);
      const next = curriculum.nextLabIdx(index);
      const previous = curriculum.previousLabIdx(index);
      expect(next === undefined ? undefined : curriculum.labs[next]?.id).toBe(
        PATH_IDS[position + 1],
      );
      expect(
        previous === undefined ? undefined : curriculum.labs[previous]?.id,
      ).toBe(PATH_IDS[position - 1]);
    }
  });

  it("labIndices.invalidSavedLocations.haveNoNeighbor", () => {
    for (const index of [-1, 27, 999, 0.5, Number.NaN]) {
      expect(curriculum.nextLabIdx(index)).toBeUndefined();
      expect(curriculum.previousLabIdx(index)).toBeUndefined();
    }
  });

  it("labRanges.duplicatesAndUnsortedInput.doNotMutateTheCaller", () => {
    const input = Object.freeze(["lab15", "lab10", "lab08", "lab10", "lab09"]);
    expect(formatLabRange(input)).toBe("08–10, 15");
    expect(input).toEqual(["lab15", "lab10", "lab08", "lab10", "lab09"]);
  });

  it("shippedSteps.completionModes.remainBoundToTheirOriginalKeys", () => {
    // Derived from the actual pre-Phase-6 files at b7a592b, not an author's
    // checklist. A registry-wide existence test cannot detect swapped bindings.
    const original: Record<string, string | "read" | "quiz"> = {
      "lab01/map": "lab01/explore",
      "lab01/marketplace": "lab01/marketplace",
      "lab01/hierarchy": "read",
      "lab01/try": "lab01/try-planner",
      "lab02/repo-rules": "lab02/repo-rules",
      "lab02/path-rule": "lab02/path-rule",
      "lab02/agents-md": "lab02/agents-md",
      "lab02/reload": "lab02/reload",
      "lab03/anatomy": "lab03/anatomy",
      "lab03/create": "lab03/create-agent",
      "lab03/select": "lab03/select-agent",
      "lab03/test": "lab03/test-agent",
      "lab04/anatomy": "lab04/skill-anatomy",
      "lab04/create": "lab04/create-skill",
      "lab04/activate": "lab04/activate",
      "lab04/prompts": "read",
      "lab05/inspect": "lab05/inspect",
      "lab05/add": "lab05/add-server",
      "lab05/use": "lab05/use-mcp",
      "lab05/lessons": "lab05/lessons",
      "lab06/config": "lab06/config",
      "lab06/ipc": "read",
      "lab06/create": "lab06/create-hook",
      "lab06/live": "lab06/live",
      "lab07/design": "read",
      "lab07/workers": "lab07/workers",
      "lab07/orchestrator": "lab07/orchestrator",
      "lab07/delegate": "lab07/delegate",
      "lab19/workflow": "lab19/workflow",
      "lab19/dryrun": "lab19/dryrun",
      "lab19/bounded": "quiz",
    };
    for (const [key, completion] of Object.entries(original)) {
      const current = step(key);
      expect(current.verifyId ?? (current.quiz ? "quiz" : "read"), key).toBe(
        completion,
      );
    }
  });

  it("homeAndRail.renderFiveAccessibleGroups.withAllTwentySevenLabsInPathOrder", () => {
    const home = htmlOf(createElement(Home));
    const rail = htmlOf(createElement(Rail));
    expect(
      [...home.matchAll(/<section[^>]*aria-labelledby="home-(track\d)"/g)].map(
        (match) => match[1],
      ),
    ).toEqual(["track1", "track2", "track3", "track4", "track5"]);
    expect(
      [...rail.matchAll(/role="group" aria-labelledby="rail-(track\d)"/g)].map(
        (match) => match[1],
      ),
    ).toEqual(["track1", "track2", "track3", "track4", "track5"]);
    expect(rows(home).flatMap((row) => row[0]?.match(/^\d{2}/) ?? [])).toEqual(
      PATH_IDS.map((id) => id.slice(3)),
    );
    const headings = [...rail.matchAll(/class="rail-lab-head[^"]*">([\s\S]*?)<\/button>/g)];
    expect(headings.map((match) => plain(match[1] ?? "").slice(0, 2))).toEqual(
      PATH_IDS.map((id) => id.slice(3)),
    );
    expect(plain(home)).toContain("27 labs · 5 tracks");
    expect(plain(home)).not.toMatch(/first five labs|The five labs|Labs 01–05/i);
  });
});

describe("Phase 6 rendered lessons and their real writable artifacts", () => {
  it("perLabNotes.renderedSteps.keepDebuggingAndPrerequisiteGuidance", () => {
    // Source-text matches can survive a commented-out or disconnected body.
    // Guard the rendered content on the actual step, including display-only
    // examples that must not silently disappear while their constants remain.
    const notes: readonly [string, readonly (string | RegExp)[]][] = [
      ["lab01/map", [".github/instructions/", ".github/hooks/"]],
      ["lab01/hierarchy", ["disable-model-invocation"]],
      ["lab01/try", ["/env", "/instructions", "Show Agent Debug Logs"]],
      ["lab01/marketplace", [/optional/i, "simulated"]],
      ["lab02/path-rule", ["230 lines", "applyTo", "Spot the Anti-Pattern"]],
      ["lab02/agents-md", ["ADR-001", "Operational Notes", "20%", "arXiv:2602.11988"]],
      ["lab02/reload", ["/instructions", "/env", "/context"]],
      ["lab03/test", ["/context", /experimental/i, "Show Agent Debug Logs"]],
      ["lab04/activate", ["/skills list", "/context", /experimental/i]],
      ["lab04/prompts", ["${input:", "ADD:", "description", "Spot the Anti-Pattern"]],
      ["lab05/use", ["/mcp list", "/mcp get", "mcp-servers:", "Lab 03"]],
      ["lab05/lessons", ["Lab 10", /preview/i, ".copilot/lessons/", "live tools"]],
      ["lab07/workers", ["contoso-qa", "before you run", "no two-worker fallback"]],
      ["lab07/delegate", ["Agent Flow Chart", "/tasks", "press f"]],
      ["lab19/dryrun", [".github/prompts/", "ADD:", "Retired model ID"]],
    ];
    for (const [key, needles] of notes) {
      const rendered = plain(htmlOf(step(key).body));
      for (const needle of needles) {
        const present =
          typeof needle === "string"
            ? rendered.includes(needle)
            : needle.test(rendered);
        expect(present, `${key} must render ${String(needle)}`).toBe(true);
      }
    }
  });

  it("agentsMd.insertedCard.persistsOperationalNotesAndPassesTheRealVerifier", { timeout: HEAVY_REPLAY_TIMEOUT_MS }, () => {
    resetSandbox();
    expect(runVerify("lab02/agents-md").pass).toBe(false);
    const content = card("lab02/agents-md", "AGENTS.md");
    writeWorkspaceFile("AGENTS.md", content);
    const saved = readWorkspaceFile("AGENTS.md");
    expect(saved).toBe(content);
    expect(saved).toContain("## Operational Notes");
    expect(saved).toContain("enrollmentDate");
    expect(saved).toContain("immutable copies");
    expect(saved).not.toMatch(/ADR-001|Architecture Decisions|## Layout/);
    expect(runVerify("lab02/agents-md").pass).toBe(true);
    // Repeating the actual card write stays complete and never accumulates ADRs.
    writeWorkspaceFile("AGENTS.md", content);
    expect(readWorkspaceFile("AGENTS.md")).toBe(saved);
    expect(runVerify("lab02/agents-md").pass).toBe(true);
  });

  it("devAgent.mcpPreview.isDisplayOnlyAndNeverEnablesMcpBeforeLab05", () => {
    const body = step("lab03/create").body;
    const preview = plain(htmlOf(body));
    const content = card("lab03/create", ".github/agents/contoso-dev.agent.md");
    expect(preview).toContain("mcp-servers:");
    expect(preview).toContain("after Lab 05");
    expect(content).not.toMatch(/mcp-servers:|lab-docs/);
    expect(parseFrontmatter(content).data.tools).toContain("read");
  });

  it("hooks.lifecycleRows.bindAllFifteenEventsToTheirDocumentedAliases", () => {
    const html = htmlOf(step("lab06/config").body);
    const deepDive = /<details[^>]*>([\s\S]*?)<\/details>/.exec(html)?.[1] ?? "";
    const aliases: Record<string, string> = {
      sessionStart: "SessionStart",
      userPromptSubmitted: "UserPromptSubmit",
      userPromptTransformed: "no alias",
      permissionRequest: "PermissionRequest",
      preToolUse: "PreToolUse",
      preMcpToolCall: "no alias",
      postToolUse: "PostToolUse",
      postToolUseFailure: "PostToolUseFailure",
      subagentStart: "no alias",
      subagentStop: "SubagentStop",
      agentStop: "Stop",
      preCompact: "PreCompact",
      notification: "no alias",
      errorOccurred: "ErrorOccurred",
      sessionEnd: "SessionEnd",
    };
    const events = rows(deepDive).filter((row) => row.length > 0);
    expect(events).toHaveLength(15);
    for (const [event, alias] of Object.entries(aliases)) {
      const row = events.find((entry) => entry[0]?.startsWith(`${event} `));
      expect(row?.[0], event).toBe(`${event} (${alias})`);
      expect(row?.[1]?.length, event).toBeGreaterThan(10);
      expect(row?.[2]?.length, event).toBeGreaterThan(10);
    }
    expect(plain(deepDive)).toContain("CLI build setting hooks.preMcpToolCall");
    expect(plain(deepDive)).toContain("Fourteen are listed in GitHub's hooks-reference");
  });

  it("hooks.typesExample.isValidDisplayOnlyJsonAndTheQuizTeachesFailOpen", () => {
    const body = step("lab06/types").body;
    const descendants = elements(body);
    const example = descendants.find(
      (element) =>
        typeof element.props.children === "string" &&
        element.props.children.startsWith('{\n  "version": 1,'),
    )?.props.children;
    expect(typeof example).toBe("string");
    const config = JSON.parse(String(example)) as {
      hooks: Record<string, Record<string, unknown>[]>;
    };
    expect(config.hooks.sessionStart?.[0]?.type).toBe("prompt");
    expect(config.hooks.preToolUse?.[0]).toMatchObject({
      type: "command",
      exec: "node",
      args: ["scripts/hooks/guard-env.mjs"],
    });
    expect(config.hooks.preToolUse?.[0]).not.toHaveProperty("bash");
    expect(config.hooks.postToolUse?.[0]).toMatchObject({
      type: "http",
      url: "https://audit.example.com/copilot-hooks",
      allowedEnvVars: ["AUDIT_TOKEN"],
    });
    expect(descendants.filter((element) => element.props.path)).toEqual([]);
    const quiz = descendants.find(
      (element) => element.props.stepKey === "lab06/types",
    );
    expect(quiz?.props.options?.[quiz.props.correct ?? -1]).toContain("fail-open");
    expect(plain(htmlOf(body))).toContain("VS Code's Copilot harness");
  });

  it("debugToolkit.renderedMetadataAndOptInContent.keepTheSourcePrecisionRules", () => {
    const html = htmlOf(step("lab06/debug").body);
    const metadata = rows(html).find((row) => row[0] === "workspace.yaml");
    expect(metadata?.[1]).toContain("id");
    expect(metadata?.[1]).toContain("updated_at");
    expect(metadata?.[1]).not.toContain("summary");
    const text = plain(html);
    expect(text).toContain("chronological event log");
    expect(text).toContain('source: "local"');
    expect(text).toContain("search_index");
    expect(text).toContain("session_usage");
    expect(text).toContain("created when the session uses plans");
    expect(text).toContain("created when the session uses that tool");
    expect(text).toContain("OTEL_INSTRUMENTATION_GENAI_CAPTURE_CONTENT=SPAN_ONLY");
    expect(text).toContain("By default only metadata is recorded");
    expect(text).toContain("separate content events aren't exported");
    expect(text).toContain("read it: they can hold prompts");
  });

  it("track5Labs.insertedCards.passTheirRealServerVerifiers", async () => {
    resetSandbox();
    const cases: ReadonlyArray<{
      stepKey: string;
      verifyId: string;
      files: readonly string[];
    }> = [
      {
        stepKey: "lab21/bundle",
        verifyId: "lab21/bundle",
        files: ["enterprise/qa-reviewer.agent.md"],
      },
      {
        stepKey: "lab22/preset",
        verifyId: "lab22/preset",
        files: [
          ".specify/presets/contoso-sdd/preset.yml",
          ".specify/presets/contoso-sdd/templates/plan-template.md",
        ],
      },
      {
        stepKey: "lab23/overlay",
        verifyId: "lab23/overlay",
        files: [".specify/workflows/overlays/speckit/contoso-stages.yml"],
      },
      {
        stepKey: "lab24/task-prompt",
        verifyId: "lab24/task-prompt",
        files: ["specs/001-enrollment-cap/tasks.md"],
      },
      {
        stepKey: "lab25/telemetry",
        verifyId: "lab25/telemetry",
        files: ["enterprise/managed-settings.telemetry.json"],
      },
      {
        stepKey: "lab26/canvas",
        verifyId: "lab26/canvas",
        files: [".github/extensions/sdlc-filter/filter.mjs"],
      },
      {
        stepKey: "lab27/graders",
        verifyId: "lab27/graders",
        files: [".github/evals/graders/tool-calls-issued.mjs", ".vally.yaml", "evals/hermetic/reviewer-routing/eval.yaml"],
      },
      {
        stepKey: "lab27/eval-spec",
        verifyId: "lab27/eval-spec",
        files: [".github/evals/graders/tool-calls-issued.mjs", ".vally.yaml", "evals/hermetic/reviewer-routing/eval.yaml"],
      },
    ];

    for (const c of cases) {
      if (c.verifyId.startsWith("lab27/")) {
        resetSandbox();
        commandHistory.length = 0;
      }
      const before = await runVerify(c.verifyId, "local");
      expect(before.pass, `${c.verifyId} should fail before writing files`).toBe(false);
      for (const path of c.files) {
        const owner = c.verifyId === "lab27/graders" && path !== ".github/evals/graders/tool-calls-issued.mjs" ? "lab27/eval-spec" : c.verifyId === "lab27/eval-spec" && path === ".github/evals/graders/tool-calls-issued.mjs" ? "lab27/graders" : c.stepKey;
        writeWorkspaceFile(path, card(owner, path));
      }
      if (c.verifyId.startsWith("lab27/")) {
        const run = async (line: string): Promise<void> => {
          const action = runTerminalLine(line, "shell");
          if (!("action" in action) || action.action !== "vally-run") throw new Error(`Not a Vally action: ${line}`);
          const out = await runVallyCommand({ args: action.args, stdinFile: action.stdinFile, mode: "local", root: SANDBOX_DIR });
          recordVallyExit(line, out.exitCode, out.started, out.redEvidence);
        };
        if (c.verifyId === "lab27/graders") {
          await run("vally eval --suite pr-gate --executor mock");
          await run("vally grade -e evals/hermetic/reviewer-routing/eval.yaml --workspace . < vally-results/results.jsonl");
        } else {
          // The spec's red -> fix -> green loop: a strict-lint failure, then a red mock gate before the fixture.
          const spec = "evals/hermetic/reviewer-routing/eval.yaml";
          const good = readWorkspaceFile(spec);
          writeWorkspaceFile(spec, good.replace("threshold: 1.0", "threshold: 1.5"));
          await run("vally lint -e evals/hermetic/reviewer-routing/eval.yaml --strict");
          writeWorkspaceFile(spec, good);
          await run("vally lint -e evals/hermetic/reviewer-routing/eval.yaml --strict");
          await run("vally eval --suite pr-gate --executor mock --require-pass");
          writeWorkspaceFile(spec, good.replace("    tags:\n", `    agent_environment:\n      files:\n        - src: "../../../evals/fixtures/mock-reviewer-dispatch.json"\n          dest: ".mock-executor/route-pr-diff-to-code-reviewer.json"\n    tags:\n`));
          await run("vally eval --suite pr-gate --executor mock --require-pass");
        }
      }
      const res = await runVerify(c.verifyId, "local");
      expect(res.pass, `${c.verifyId}: ${res.message}`).toBe(true);
    }
  }, 180_000);
});

/**
 * The Track 5 labs whose first step is interactive. Each keeps its original step
 * key, verifier and card, and adds a privilege-boundary note plus one <Cmd> that
 * runs in the bench terminal against the files the card writes. A lab's facts live
 * only in its own entry: `keys` is its full ordered step list, so a lab that gains
 * a step edits its entry and nothing else.
 */
const TRACK5_INTERACTIVE: ReadonlyArray<{
  lab: string;
  /** Every step key of the lab, in order. */
  keys: readonly string[];
  bundleKey: string;
  verifyId: string;
  quizKey: string;
  files: readonly string[];
  boundary: readonly string[];
  cmdLabel: string;
  cmdLines: readonly string[];
  /** A Cmd that opens with `copilot` restarts a session already open, rather than prompting it. */
  restart?: boolean;
  /** Whether the commands read a file the card writes (Lab 26's /extensions does not). */
  readsCards: boolean;
  /** Output that must appear once the cards are written. */
  output: readonly string[];
  /** Blocks that are not badged SIM because they come from a live session line. */
  unbadged: readonly string[];
}> = [
  {
    lab: "lab21",
    keys: ["lab21/bundle", "lab21/lockdown"],
    bundleKey: "lab21/bundle",
    verifyId: "lab21/bundle",
    quizKey: "lab21/lockdown",
    files: ["enterprise/qa-reviewer.agent.md"],
    boundary: [
      "GitHub Enterprise or organization admin",
      ".github-private",
      "OS admin or MDM",
    ],
    cmdLabel: "Run the bundle installer dry-run in the bench terminal",
    cmdLines: ["node enterprise-harness-bundle/scripts/install.mjs"],
    readsCards: true,
    output: [
      "enterprise-harness-bundle dry-run: enterprise-harness@0.1.0 ok=true",
      '"resolved":{"agents":["agents/spec-author.md","agents/task-executor.md","agents/qa-reviewer.md"]',
    ],
    unbadged: [],
  },
  {
    lab: "lab22",
    keys: ["lab22/preset", "lab22/catalog"],
    bundleKey: "lab22/preset",
    verifyId: "lab22/preset",
    quizKey: "lab22/catalog",
    files: [
      ".specify/presets/contoso-sdd/preset.yml",
      ".specify/presets/contoso-sdd/templates/plan-template.md",
    ],
    boundary: [
      "organization admin or platform owner",
      "contoso/spec-kit-catalog",
      "SPECKIT_PRESET_CATALOG_URL",
    ],
    cmdLabel: "Resolve the template stack and inspect catalog governance",
    cmdLines: [
      "specify preset list",
      "specify preset resolve plan-template",
      "specify preset catalog list",
      "specify bundle validate --path ../labs/fixtures/lab22/contoso-sdd-bundle --offline",
    ],
    readsCards: true,
    output: [
      "Contoso SDD Standards (contoso-sdd) v1.0.0 — enabled — priority 10 (replace, wrap, append)",
      "1. [base] core → .specify/templates/plan-template.md",
      "2. [wrap] contoso-sdd v1.0.0 → .specify/presets/contoso-sdd/templates/plan-template.md",
      "contoso-approved (priority 1) — install allowed",
      "community (priority 2) — discovery only",
      "✓ contoso-sdd is well-formed and valid.",
    ],
    unbadged: [],
  },
  {
    lab: "lab23",
    keys: ["lab23/overlay", "lab23/caveats"],
    bundleKey: "lab23/overlay",
    verifyId: "lab23/overlay",
    quizKey: "lab23/caveats",
    files: [".specify/workflows/overlays/speckit/contoso-stages.yml"],
    boundary: [
      "authenticated Copilot CLI coding agent",
      "branch protection",
      "CODEOWNERS",
    ],
    cmdLabel:
      "Resolve the 10-step overlaid workflow, pause at review-qa, and resume",
    cmdLines: [
      "specify workflow resolve speckit",
      'specify workflow run speckit --input spec="Cap course enrollment at the course capacity"',
      "specify workflow status 7996baf9 --json",
      "specify workflow resume 7996baf9",
    ],
    readsCards: true,
    output: [
      "• epic: project:contoso-stages",
      "• qa-review: project:contoso-stages",
      "✓ Resolved speckit: 10 steps, 4 from project:contoso-stages.",
      "Status: paused | Run ID: 7996baf9 (stopped at gate review-qa",
      '"status": "paused"',
      // Resume cannot answer a gate: with no terminal the gate returns PAUSED and the run stays paused.
      "Gate review-qa ran again. With no interactive terminal it returned PAUSED instead of prompting.",
      "The browser runner in this lab is where a gate is answered.",
    ],
    unbadged: [],
  },
  {
    lab: "lab24",
    keys: ["lab24/task-prompt", "lab24/funnel"],
    bundleKey: "lab24/task-prompt",
    verifyId: "lab24/task-prompt",
    quizKey: "lab24/funnel",
    files: ["specs/001-enrollment-cap/tasks.md"],
    boundary: [
      "organization Projects admin",
      "speckit.taskstoissues",
      "GitHub MCP server",
    ],
    cmdLabel:
      "Validate the task prompt, compute the route, and audit PR approvals",
    cmdLines: [
      "node labs/fixtures/lab24/contoso-sdlc/scripts/validate-tasks.mjs specs/001-enrollment-cap/tasks.md --dispatch T014",
      "node labs/fixtures/lab24/scripts/route.mjs --events labs/fixtures/lab24/stage-events",
      "node labs/fixtures/lab24/scripts/approvals.mjs --count labs/fixtures/lab24/approvals/pr-comments.json",
    ],
    readsCards: true,
    output: [
      '{"agent":"task-executor","tier":"standard","model":"claude-sonnet-5","fallback_model":"claude-opus-5.5","execution":"agent"}',
      '"correlation_key": "001-enrollment-cap/rework/T016/3f9a2c1e"',
      '"notify": "dana-dev"',
      'counts:   {"approve": 4, "reject": 1, "escalated": 0}',
      "rework_rounds: 1 of 2",
    ],
    unbadged: [],
  },
  {
    lab: "lab26",
    keys: ["lab26/canvas", "lab26/trust"],
    bundleKey: "lab26/canvas",
    verifyId: "lab26/canvas",
    quizKey: "lab26/trust",
    files: [".github/extensions/sdlc-filter/filter.mjs"],
    boundary: [
      "project-scoped extensions",
      "repository write permission",
      "dryRun: false",
    ],
    cmdLabel: "Inspect the workbench extension and canvas registration",
    // The shell lists the workbench itself, so no `copilot` line starts a live session.
    cmdLines: ["copilot extensions"],
    restart: false,
    readsCards: false,
    output: [
      "project:enterprise-sdlc-workbench [running] — canvases: sdlc-board, code-map, release-composer",
    ],
    // Every block is the simulator's own, so every one carries the SIM badge.
    unbadged: [],
  },
];

/** Run a <Cmd>'s lines the way the studio does: one at a time, in the mode the last line left. */
function runCmdLines(lines: readonly string[]): TermBlock[] {
  const blocks: TermBlock[] = [];
  let mode: "shell" | "copilot" = "shell";
  for (const line of lines) {
    const result = runTerminalLine(line, mode);
    blocks.push(...result.blocks);
    if ("action" in result) {
      if (result.action === "enter-copilot") mode = "copilot";
      if (result.action === "exit-copilot") mode = "shell";
    }
  }
  return blocks;
}

describe("Phase 6 Track 5 labs that run in the bench terminal", () => {
  it("qa.track5Cards.preserveThePreRemediationFileContents", () => {
    // SHA-256 of the cooked template literals at b8ac8e2 (before these adaptations),
    // with LF endings. A card can still verify after its original content changes.
    const original = [
      [
        "lab21/bundle",
        "enterprise/qa-reviewer.agent.md",
        "09b14fd3e4c2e74ce2a0e4a28f4db2d1594f6f136450e6984f732e06a048746d",
      ],
      [
        "lab22/preset",
        ".specify/presets/contoso-sdd/preset.yml",
        "1c6f030cbbfae7eea46e2c6b000d6cdac84c35d7b1bc56e738e446d6ab76a7f8",
      ],
      [
        "lab22/preset",
        ".specify/presets/contoso-sdd/templates/plan-template.md",
        "43f97ea8fec56fe293f7d4176d07be36c4ed7d6dc262b4249abc2504352d5229",
      ],
      [
        "lab23/overlay",
        ".specify/workflows/overlays/speckit/contoso-stages.yml",
        "072c831c36d89814c65fdb320328d2f88c5ff64941b28d25b78898ae72e3dc47",
      ],
      [
        "lab24/task-prompt",
        "specs/001-enrollment-cap/tasks.md",
        "01b6766e512a4b866ce37d06d85aaf54940f7fdf35f75afa8a214ae3392e1918",
      ],
      [
        "lab26/canvas",
        ".github/extensions/sdlc-filter/filter.mjs",
        "774dc6011d8901ed52ddf84b470cc21fd713a792edf7aa0566e0422d71ee2d4c",
      ],
    ] as const;
    for (const [key, path, digest] of original) {
      expect(
        createHash("sha256")
          .update(card(key, path).replace(/\r\n/g, "\n"))
          .digest("hex"),
        `${key}: ${path}`,
      ).toBe(digest);
    }
  });

  it("track5Labs.stepOne.keepsItsBindingsAndAddsTheBoundaryNoteAndOneRunnableCmd", () => {
    for (const c of TRACK5_INTERACTIVE) {
      const lab = curriculum.labs[curriculum.labIndexById(c.lab)];
      // The lab's whole step list is pinned in its own entry, so a lab that gains a step edits that entry only.
      expect(
        lab?.steps.map((s) => s.key),
        c.lab,
      ).toEqual(c.keys);
      const bundle = step(c.bundleKey);
      expect(bundle.verifyId, c.bundleKey).toBe(c.verifyId);
      expect(bundle.quiz, c.bundleKey).toBeFalsy();
      expect(step(c.quizKey).quiz, c.quizKey).toBe(true);
      expect(step(c.quizKey).verifyId, c.quizKey).toBeUndefined();

      const html = htmlOf(bundle.body);
      expect(
        html.startsWith(
          '<div class="note"><strong>Privilege and admin boundary.</strong>',
        ),
        `${c.bundleKey}: the privilege note comes first`,
      ).toBe(true);
      const text = plain(html);
      for (const phrase of c.boundary) {
        expect(text, `${c.bundleKey}: ${phrase}`).toContain(phrase);
      }

      const all = elements(bundle.body);
      const cmds = all.filter((element) => Array.isArray(element.props.lines));
      expect(cmds, `${c.bundleKey} has exactly one <Cmd>`).toHaveLength(1);
      expect(cmds[0]?.props.label, c.bundleKey).toBe(c.cmdLabel);
      expect(cmds[0]?.props.lines, c.bundleKey).toEqual(c.cmdLines);
      expect(Boolean(cmds[0]?.props.restart), `${c.bundleKey}: restart`).toBe(
        Boolean(c.restart),
      );
      // The commands read the cards' files, so the Cmd comes after every card.
      const cmdAt = all.findIndex((element) => element === cmds[0]);
      for (const path of c.files) {
        const cardAt = all.findIndex((element) => element.props.path === path);
        expect(cardAt, `${c.bundleKey}: card ${path}`).toBeGreaterThanOrEqual(
          0,
        );
        expect(
          cardAt,
          `${c.bundleKey}: card ${path} before the Cmd`,
        ).toBeLessThan(cmdAt);
      }
    }
  });

  it("track5Labs.cmdLines.needTheirCardsThenRunCleanlyAndLeaveTheVerifierGreen", { timeout: HEAVY_REPLAY_TIMEOUT_MS }, () => {
    for (const c of TRACK5_INTERACTIVE) {
      resetSandbox();
      if (c.readsCards) {
        const early = runCmdLines(c.cmdLines);
        expect(
          early.some((b) => b.tone === "error"),
          `${c.lab}: the commands cannot succeed before the cards are written`,
        ).toBe(true);
      }

      resetSandbox();
      for (const path of c.files) {
        writeWorkspaceFile(path, card(c.bundleKey, path));
      }
      const blocks = runCmdLines(c.cmdLines);
      const output = blocks.map((b) => b.text).join("\n");

      expect(
        blocks.filter((b) => b.tone === "error").map((b) => b.text),
        `${c.lab}: no error output once the cards are written`,
      ).toEqual([]);
      for (const expected of c.output) {
        expect(output, `${c.lab}: ${expected}`).toContain(expected);
      }
      expect(
        blocks.filter((b) => !b.sim).map((b) => b.text),
        `${c.lab}: only live session lines go unbadged`,
      ).toEqual(c.unbadged);
      const verified = runVerify(c.verifyId);
      expect(verified.pass, `${c.verifyId}: ${verified.message}`).toBe(true);
    }
  });

  it("track5Labs.stepOne.labsThatInviteBreakingTheCardFileSayHowToPutItBack", () => {
    // Labs 21-23 ask the learner to break the file a card wrote (add `edit`, delete {CORE_TEMPLATE},
    // set `on_reject: rework`) and run the Cmd again. Without a way back, the step's own verifier
    // is left failing on the file the learner broke.
    for (const key of ["lab21/bundle", "lab22/preset", "lab23/overlay"]) {
      expect(plain(htmlOf(step(key).body)), key).toContain(
        "Insert the card again",
      );
    }
  });

  it("track5Labs.lab23.reworkOnTheLastGateOfTheRealCard.isRefusedByTheBenchAndTheVerifier", () => {
    resetSandbox();
    const path = ".specify/workflows/overlays/speckit/contoso-stages.yml";
    const cardOverlay = card("lab23/overlay", path);
    // The run parks on review-qa, the last gate, so that is the one a learner edits. The review-epic
    // gate still says `on_reject: retry`.
    const retry = "on_reject: retry";
    const lastGate = cardOverlay.lastIndexOf(retry);
    expect(lastGate, "the card has two gates").toBeGreaterThan(
      cardOverlay.indexOf(retry),
    );
    writeWorkspaceFile(
      path,
      `${cardOverlay.slice(0, lastGate)}on_reject: rework${cardOverlay.slice(lastGate + retry.length)}`,
    );

    const refused = runTerminalLine("specify workflow run speckit", "shell");
    const verified = runVerify("lab23/overlay");

    expect(
      refused.blocks.some(
        (b) => b.tone === "error" && b.text.includes("(found 'rework')"),
      ),
    ).toBe(true);
    expect(verified.pass, verified.message).toBe(false);
    expect(verified.message).toContain("(found 'rework')");

    // Inserting the card again puts the file back, and the same verifier passes.
    writeWorkspaceFile(path, cardOverlay);
    expect(runVerify("lab23/overlay").pass).toBe(true);
  });
});

interface KitDrawers {
  BenchDrawer: ComponentType<{ children?: ReactNode }>;
  Drawer: ComponentType<{ title: ReactNode; children?: ReactNode }>;
}

interface BenchCards {
  FileCard: ComponentType<{ path: string; content: string }>;
  Cmd: ComponentType<{ lines: string[]; label?: string }>;
}

describe("Phase 6 kit drawers keep a step's bench cards findable", () => {
  let kit: KitDrawers;
  let cards: BenchCards;

  beforeAll(async () => {
    kit = await vi.importActual<KitDrawers>(resolve(client, "labs/kit/index.ts"));
    cards = await vi.importActual<BenchCards>(resolve(client, "labs/content.tsx"));
  });

  /** A synthetic step body: the privilege note, then the step's cards inside the given container. */
  const bodyWith = (container: ComponentType<{ children?: ReactNode }>): ReactNode =>
    createElement(
      Fragment,
      null,
      createElement("div", { className: "note" }, "Privilege and admin boundary."),
      createElement(
        container,
        null,
        createElement(cards.FileCard, {
          path: "enterprise/qa-reviewer.agent.md",
          content: "---\nname: qa-reviewer\n---\n",
        }),
        createElement(cards.Cmd, {
          lines: ["node enterprise-harness-bundle/scripts/install.mjs"],
          label: "Run the dry-run",
        }),
      ),
    );

  it("benchDrawer.nestedFileCardAndCmd.areStillFoundByTheWalkerThatFollowsPropsChildren", () => {
    const all = elements(bodyWith(kit.BenchDrawer));

    expect(
      all.filter((element) => typeof element.props.path === "string").map((element) => element.props.path),
    ).toEqual(["enterprise/qa-reviewer.agent.md"]);
    expect(
      all.filter((element) => Array.isArray(element.props.lines)).map((element) => element.props.lines),
    ).toEqual([["node enterprise-harness-bundle/scripts/install.mjs"]]);
  });

  it("benchDrawer.theCardKeepsItsPlaceBeforeTheCmd.theOrderTheTrack5ContractReads", () => {
    const all = elements(bodyWith(kit.BenchDrawer));
    const cardAt = all.findIndex((element) => typeof element.props.path === "string");
    const cmdAt = all.findIndex((element) => Array.isArray(element.props.lines));

    expect(cardAt).toBeGreaterThanOrEqual(0);
    expect(cardAt).toBeLessThan(cmdAt);
  });

  it("drawer.insideABenchDrawer.stillLetsTheWalkerThrough", () => {
    const nested = createElement(
      kit.BenchDrawer,
      null,
      createElement(
        kit.Drawer,
        { title: "Full listing" },
        createElement(cards.FileCard, { path: "a.md", content: "x" }),
        createElement(cards.Cmd, { lines: ["node a.mjs"] }),
      ),
    );
    const all = elements(nested);

    expect(all.filter((element) => typeof element.props.path === "string")).toHaveLength(1);
    expect(all.filter((element) => Array.isArray(element.props.lines))).toHaveLength(1);
  });

  it("kitContainers.themselves.carryNoPropTheWalkerReadsAsACard", () => {
    // Tests find Cmd, FileCard and Quiz by prop name, so a kit container must not look like one.
    const all = elements(bodyWith(kit.BenchDrawer));
    const containers = all.filter((element) => element.type === kit.BenchDrawer || element.type === kit.Drawer);

    expect(containers).toHaveLength(1);
    for (const container of containers) {
      for (const reserved of ["lines", "path", "content", "options", "correct", "stepKey"]) {
        expect(container.props, reserved).not.toHaveProperty(reserved);
      }
    }
  });
});
