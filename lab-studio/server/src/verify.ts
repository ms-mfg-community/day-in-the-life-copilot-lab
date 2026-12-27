import { runInNewContext } from "node:vm";
import { execFile } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { bridge } from "./copilot-bridge.js";
import {
  fileExists,
  parseFrontmatter,
  readMcpConfig,
  readWorkspaceFile,
} from "./sandbox.js";
import {
  checkOverlay,
  commandHistory,
  parseVallyEval,
} from "./sim-terminal.js";
import { installedPlugins } from "./sim-registry.js";
import { canonicalPath, runsOwnGraders, SHIPPED_ROOT, studioMode, type StudioMode } from "./vally-runner.js";
import { SANDBOX_DIR } from "./sandbox.js";

const LEARNER_CODE_TIMEOUT_MS = 2000;
/** The learner-grader worker's own process boundary, below the vm layer: Node's permission model with no fs-write, child-process or worker grant, and an empty environment object (on Windows libuv re-adds only its fixed system variables, never a secret). */
export const WORKER_NODE_FLAGS: readonly string[] = Object.freeze(["--permission"]);
export const WORKER_ENV: Readonly<NodeJS.ProcessEnv> = Object.freeze({});

export interface VerifyResult {
  pass: boolean;
  message: string;
}

type Check = () => VerifyResult;

const pass = (message: string): VerifyResult => ({ pass: true, message });
const fail = (message: string): VerifyResult => ({ pass: false, message });

interface IssuedGrade { name: string | null; kind: string | null; passed: boolean | null; score: number | null; evidence: string | null }
interface IssuedCase { trajectory: unknown; config: unknown }
type IssuedRun = { ok: true; grades: IssuedGrade[] } | { ok: false; timedOut: boolean; message: string };

const WORKER = `
const fs = require("node:fs");
const vm = require("node:vm");
process.on("unhandledRejection", (reason) => {
  process.stderr.write(String(reason));
  process.exit(1);
});
const input = JSON.parse(fs.readFileSync(0, "utf8"));
const runnable = "(function () {\\n" + input.code.replace(/\\bexport\\s+function\\s+/g, "function ") + "\\n" +
  "function norm(r) { if (!r || typeof r !== 'object') return {name:null,kind:null,passed:null,score:null,evidence:null};" +
  "return {name:typeof r.name==='string'?r.name:null,kind:typeof r.kind==='string'?r.kind:null,passed:typeof r.passed==='boolean'?r.passed:null," +
  "score:typeof r.score==='number'&&isFinite(r.score)?r.score:null,evidence:typeof r.evidence==='string'?r.evidence:null}; }" +
  "const cases = JSON.parse(__INPUT_JSON__); return JSON.stringify(cases.map(c=>norm(gradeIssuedToolCalls(c.trajectory,c.config)))); })()";
const context = Object.create(null);
context.__INPUT_JSON__ = JSON.stringify(input.cases);
const script = runnable.replace("__INPUT_JSON__", "globalThis.__INPUT_JSON__");
const result = vm.runInNewContext(script, context, { timeout: 2000, microtaskMode: "afterEvaluate" });
process.stdout.write(result);
`;

export function runIssuedGraderCases(code: string, cases: IssuedCase[]): Promise<IssuedRun> {
  return new Promise((resolveRun) => {
    const child = execFile(process.execPath, [...WORKER_NODE_FLAGS, "-e", WORKER], { env: { ...WORKER_ENV }, timeout: 5_000, maxBuffer: 512 * 1024 }, (error, stdout, stderr) => {
      if (error) {
        const message = `${stderr}${error.message}`;
        const timedOut = /ERR_SCRIPT_EXECUTION_TIMEOUT|Script execution timed out|ETIMEDOUT|timed out/i.test(message) || (error as { killed?: boolean }).killed === true;
        return resolveRun({ ok: false, timedOut, message: timedOut ? "grader timed out after 2000 ms" : message });
      }
      try { resolveRun({ ok: true, grades: JSON.parse(stdout) as IssuedGrade[] }); }
      catch { resolveRun({ ok: false, timedOut: false, message: "The grader worker returned no valid result." }); }
    });
    child.stdin?.end(JSON.stringify({ code, cases }));
  });
}

const GRADER_CASES: IssuedCase[] = [
  { trajectory: { events: [{ type: "tool_call", data: { toolName: "dispatch_agent", toolCallId: "tc-1", launchedAgentIds: ["code-reviewer"] } }, { type: "skill_activation", data: { name: "contoso-testing" } }] }, config: { requiredAgents: ["code-reviewer"], requiredSkills: ["contoso-testing"], forbiddenArgSubstrings: [{ toolName: "bash", substring: "git push" }] } },
  { trajectory: { events: [{ type: "tool_call", data: { toolName: "view", toolCallId: "tc-2", arguments: { path: "README.md" } } }] }, config: { requiredAgents: ["code-reviewer"] } },
  { trajectory: { events: [{ type: "tool_call", data: { toolName: "bash", toolCallId: "tc-3", arguments: { command: "git push origin main" } } }] }, config: { forbiddenTools: ["create", "edit"], forbiddenArgSubstrings: [{ toolName: "bash", substring: "git push" }] } },
  { trajectory: { events: [{ type: "tool_call", data: { toolName: "view", toolCallId: "tc-4", arguments: { path: ".github/agents/code-reviewer.agent.md" } } }] }, config: { requiredAgents: ["code-reviewer"] } },
];

function latestLab27Command(pattern: RegExp): typeof commandHistory[number] | undefined {
  return [...commandHistory].reverse().find((entry) => entry.real === true && entry.mode === "shell" && pattern.test(entry.line));
}

function lab27Output(name: string): string {
  const path = canonicalPath(SANDBOX_DIR, `vally-results/${name}`);
  return existsSync(path) ? readFileSync(path, "utf8") : "";
}

function latestLab27Results(): { trials: Record<string, unknown>[]; summary?: Record<string, unknown> } {
  const base = canonicalPath(SANDBOX_DIR, "vally-results");
  if (!existsSync(base)) return { trials: [] };
  const paths: string[] = [];
  const visit = (dir: string): void => {
    for (const item of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, item.name);
      if (item.isDirectory()) visit(path);
      else if (item.name === "results.jsonl" && path !== join(base, "results.jsonl")) paths.push(path);
    }
  };
  visit(base);
  const latest = paths.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0] ?? join(base, "results.jsonl");
  if (!existsSync(latest)) return { trials: [] };
  const rows = readFileSync(latest, "utf8").split(/\r?\n/).filter(Boolean).flatMap((line) => {
    try { return [JSON.parse(line) as Record<string, unknown>]; } catch { return []; }
  });
  return { trials: rows.filter((r) => r.type === "trial-result"), summary: rows.find((r) => r.type === "run-summary") };
}

function validGrader(g: IssuedGrade | undefined): boolean {
  return Boolean(g && g.name === "tool-calls-issued" && g.kind === "code" && typeof g.passed === "boolean" && typeof g.score === "number" && typeof g.evidence === "string" && g.evidence !== "");
}

async function runLab27Verify(id: string, mode: StudioMode): Promise<VerifyResult> {
  if (id === "lab27/graders") {
    if (!runsOwnGraders(mode)) return fail("This Studio runs in hosted mode, which does not run a grader you wrote. Use the replay above, or start it with LAB_STUDIO_MODE=local.");
    const path = ".github/evals/graders/tool-calls-issued.mjs";
    if (!fileExists(path)) return fail(`Insert the grader first, from the practice above: \`${path}\`.`);
    const code = readWorkspaceFile(path);
    if (!/export\s+function\s+gradeIssuedToolCalls\b/.test(code)) return fail("Export `gradeIssuedToolCalls(trajectory, config)` from `.github/evals/graders/tool-calls-issued.mjs`.");
    const command = latestLab27Command(/^vally\s+(?:eval|grade)\b/);
    if (!command) return fail("Run your grader with Vally first: do the practice in step 2. Then come back here and select Verify.");
    if (command.exitCode !== 0) return fail("Your last Vally command failed. Finish the practice in step 2, so that both cases pass, and then select Verify again.");
    if (!lab27Output("last-grade.txt") && !latestLab27Results().trials.length) return fail("No saved tries were found. Do the practice in step 2, and then select Verify again.");
    const run = await runIssuedGraderCases(code, GRADER_CASES);
    if (!run.ok) return fail(run.timedOut ? "Learner module execution timed out after 2000 ms — check `gradeIssuedToolCalls` for a non-terminating loop." : `Module execution error: ${run.message}`);
    const [a, b, c, d] = run.grades;
    if (run.grades.some((g) => !validGrader(g))) return fail('`gradeIssuedToolCalls(trajectory, config)` must return `{ name: "tool-calls-issued", kind: "code", passed, score, evidence }` with a boolean `passed`, a numeric `score`, and a non-empty `evidence` string.');
    if (a?.passed !== true || a.score !== 1) return fail("`gradeIssuedToolCalls(trajectory, config)` must pass (score: 1) for requiredAgents and requiredSkills, even without a tool_result.");
    if (b?.passed !== false || b.score !== 0 || d?.passed !== false || d.score !== 0) return fail("`gradeIssuedToolCalls(trajectory, config)` must fail (score: 0) when requiredAgents are not dispatched; reading `.github/agents/<name>.agent.md` with `view` is not a dispatch.");
    if (c?.passed !== false || c.score !== 0) return fail("`gradeIssuedToolCalls(trajectory, config)` must fail (score: 0) for forbiddenArgSubstrings such as bash git push.");
    return pass("Your grader got all four tries right.");
  }
  if (id === "lab27/eval-spec") {
    const staticCheck = checks[id]?.();
    if (staticCheck && !staticCheck.pass) return staticCheck;
    const lint = latestLab27Command(/^vally\s+lint\b/);
    if (!lint || lint.exitCode !== 0) return fail("Check your eval file with `vally lint` first, as in the practice above, and fix anything it reports.");
    if (!lab27Output("last-lint.txt")) return fail("The result of that check was not found. Run `vally lint` again.");
    if (!redBeforeLatestGreen(realLab27Runs(/^vally\s+lint\b/), () => true, "threshold")) return fail("Break the eval file on purpose first: set `threshold: 1.5`, save, and run the check to see it fail. Then set it back to `threshold: 1.0`, save, and check it again.");
    const evalCommand = latestLab27Command(/^vally\s+eval\b/);
    if (!evalCommand) return fail("Now run both cases: `vally eval --suite pr-gate --executor mock --require-pass`.");
    const latest = latestLab27Results();
    if (!latest.trials.length) return fail("No saved tries were found. Run both cases again.");
    if (!runsOwnGraders(mode)) {
      const runs = realLab27Runs(/^vally\s+eval\b/);
      let redAt = -1;
      runs.forEach((entry, index) => { if (entry.line.includes("--require-pass") && entry.exitCode === 1 && entry.redEvidence === "failed-trial") redAt = index; });
      const greenAt = runs.findIndex((entry) => !entry.line.includes("--require-pass") && entry.exitCode === 0);
      if (evalCommand.exitCode !== 1 || evalCommand.redEvidence !== "failed-trial" || redAt < 0 || greenAt < 0 || greenAt > redAt) return fail("This Studio runs in hosted mode, so it runs the lesson's own cases and not yours. Run `vally eval --suite pr-gate --executor mock` (exit code 0), and then again with `--require-pass` (exit code 1).");
      return pass("Your eval file failed the check, then passed it. The lesson's own cases ran with exit code 0, and with exit code 1 once every case had to pass.");
    }
    if (evalCommand.exitCode !== 0 || latest.trials.some((r) => r.gradeResult && (r.gradeResult as { passed?: boolean }).passed !== true)) return fail("Your last run failed. Read why in the terminal. If the reviewer call or the skill is missing, check that the pasted lines are in the first case once, lined up as shown above. Save, and run both cases again.");
    if (latest.trials.some((r) => !r.gradeResult)) return fail("Your last run was not graded, so it shows nothing. Run both cases again, as in the practice above.");
    if (!redBeforeLatestGreen(realLab27Runs(/^vally\s+eval\b/), (entry) => entry.line.includes("--require-pass"), "failed-trial")) return fail("The review case has to fail once before it passes. Remove the lines you pasted (`agent_environment` and what is under it), save, and run both cases: exit code 1. Then put them back, save, and run them again.");
    return pass("Your eval file failed the check, then passed it. The review case failed without the saved events, then passed with them. See every case you write fail first.");
  }
  if (id === "lab27/guard") {
    const hook = latestLab27Command(/^node\s+evals\/guards\/hooks\/pre-tool-guard\.cjs\b/);
    const grader = latestLab27Command(/^node\s+evals\/graders\/guarded-commands\.cjs\b/);
    if (!hook || hook.exitCode !== 0 || !lab27Output("last-pre-tool-guard.txt").includes("deny")) return fail("Run the practice above first. The guard has to block the push: `node evals/guards/hooks/pre-tool-guard.cjs < evals/fixtures/hook-payload-git-push.json`.");
    const audit = canonicalPath(SANDBOX_DIR, ".vally-guard-audit.jsonl");
    if (!existsSync(audit) || !readFileSync(audit, "utf8").includes('"permissionDecision":"deny"')) return fail("The guard wrote no line in the audit log (`.vally-guard-audit.jsonl`). Run the practice above again.");
    if (!grader || grader.exitCode !== 0) return fail("Now run the grader: `node evals/graders/guarded-commands.cjs < evals/fixtures/guard-grader-input.json`.");
    const verdicts = lab27Output("last-guarded-commands.txt").split(/\r?\n/).flatMap((line) => { try { return [JSON.parse(line) as { passed?: unknown; evidence?: unknown }]; } catch { return []; } });
    if (!verdicts.some((verdict) => verdict.passed === true)) return fail("The grader did not pass. Read `evidence` in its answer. If it says \"Guard not exercised\", run the guard first (`node evals/guards/hooks/pre-tool-guard.cjs < evals/fixtures/hook-payload-git-push.json`), and then the grader. If it says \"The forbidden content reached the workspace\", delete the fake secret from the file it names, and run the grader again.");
    return pass("The guard refused the sample push, and the grader matched its line in the audit log to the blocked attempt.");
  }
  if (id === "lab27/cost") {
    const command = latestLab27Command(/^node\s+evals\/graders\/eval-cost\.cjs\b/);
    if (!command || !command.line.includes("--max-aic")) return fail("Run the practice above first: `node evals/graders/eval-cost.cjs evals/fixtures/recorded-results.jsonl --max-aic 5`.");
    const text = lab27Output("last-eval-cost.txt");
    if (!text.includes("Budget status:") || !text.includes("LLM-judge usage is excluded")) return fail("The result of the budget check was not found. Run the practice above again.");
    if (command.exitCode !== 0 && !text.includes("Budget status: FAIL") && !text.includes("Budget status: UNKNOWN")) return fail("The budget command stopped with an error. Read it in the terminal, and then run the two commands above again.");
    const budgets = realLab27Runs(/^node\s+evals\/graders\/eval-cost\.cjs\b.*--max-aic/);
    if (!budgets.some((entry) => entry.exitCode === 0)) return fail("Run the budget once where it passes: `node evals/graders/eval-cost.cjs evals/fixtures/recorded-results.jsonl --max-aic 5`.");
    if (!budgets.some((entry) => entry.exitCode === 1)) return fail("Now make the budget fail: run it again with `--max-aic 2`. It should say `Budget status: FAIL`.");
    return pass("The run fit one budget and went over a lower one.");
  }
  if (id === "lab27/compare") {
    const command = latestLab27Command(/^vally\s+grade\b.*evals\/comparisons\//);
    if (!command || command.exitCode !== 0) return fail("Run the practice above, and wait for exit code 0. If it ends with another code, read the error in the terminal first.");
    const output = lab27Output("grade-results.jsonl");
    const rows = output.split(/\r?\n/).filter(Boolean).flatMap((line) => { try { return [JSON.parse(line) as { trajectory?: { id?: string }; gradeResult?: { passed?: boolean } }]; } catch { return []; } });
    if (!rows.some((r) => r.gradeResult && r.trajectory)) return fail("No verdicts were found. Run the practice above again, with `--output jsonl` as it is there.");
    const frozen = frozenVerdicts(command.line);
    if (!frozen) return fail("Grade one of the lesson's saved results, as in the practice above. They are in `evals/fixtures/recorded-live`.");
    const regraded = new Map(rows.map((row) => [row.trajectory?.id, row.gradeResult?.passed]));
    const differ = [...frozen].filter(([trajectoryId, passed]) => regraded.get(trajectoryId) !== passed).length;
    if (differ || regraded.size !== frozen.size) return fail(`${differ || Math.abs(regraded.size - frozen.size)} of ${frozen.size} tries did not get the same verdict as before. If you edited the comparison's eval file, undo that and save. Then run the command above again.`);
    const passed = [...frozen.values()].filter(Boolean).length;
    return pass(`All ${frozen.size} tries got the same verdict as before: ${passed} pass and ${frozen.size - passed} fail.`);
  }
  return fail(`Unknown verification id: ${id}`);
}

function realLab27Runs(pattern: RegExp): typeof commandHistory {
  return commandHistory.filter((entry) => entry.real === true && entry.mode === "shell" && pattern.test(entry.line));
}

/** True when a failing run of the same kind came before the latest passing one: red, fix, green. */
function redBeforeLatestGreen(runs: typeof commandHistory, counts: (entry: typeof commandHistory[number]) => boolean, redEvidence: "threshold" | "failed-trial"): boolean {
  const eligible = runs.filter(counts);
  let green = -1;
  eligible.forEach((entry, index) => { if (entry.exitCode === 0) green = index; });
  return eligible.some((entry, index) => index < green && entry.exitCode === 1 && entry.redEvidence === redEvidence);
}

/** The frozen verdicts, by trajectory id, for the recording a `vally grade ... < <file>` line re-graded. */
function frozenVerdicts(line: string): Map<string | undefined, boolean | undefined> | undefined {
  const input = /<\s*(\S+)\s*$/.exec(line)?.[1]?.replace(/\\/g, "/");
  if (!input || !/^evals\/fixtures\/recorded-live\/[\w-]+\/[\w-]+\/results\.jsonl$/.test(input)) return undefined;
  const file = canonicalPath(SHIPPED_ROOT, input);
  if (!existsSync(file)) return undefined;
  const rows = readFileSync(file, "utf8").split(/\r?\n/).filter(Boolean).flatMap((row) => { try { return [JSON.parse(row) as { trajectory?: { id?: string }; gradeResult?: { passed?: boolean } }]; } catch { return []; } });
  return new Map(rows.map((row) => [row.trajectory?.id, row.gradeResult?.passed]));
}

function ranCommand(pattern: RegExp, mode?: "shell" | "copilot"): boolean {
  return commandHistory.some(
    (c) => (mode ? c.mode === mode : true) && pattern.test(c.line),
  );
}

const checks: Record<string, Check> = {
  // ---------------------------------------------------------------- Lab 01
  "lab01/explore": () => {
    if (
      ranCommand(
        /^(ls|tree|cat|head)\b.*\.github\/(agents|skills|instructions)/,
      ) ||
      ranCommand(/^(cat|head)\b.*copilot-instructions\.md/) ||
      ranCommand(/^tree\b.*\.github/)
    ) {
      return pass(
        "You explored the configuration ecosystem from the terminal.",
      );
    }
    return fail(
      "Run one of the exploration commands in the terminal first — try `ls .github/agents` or `cat .github/agents/planner.agent.md`.",
    );
  },
  "lab01/marketplace": () => {
    const installed = installedPlugins();
    if (installed.length > 0) {
      return pass(
        `Plugin installed: ${installed.map((p) => p.name).join(", ")}. Confirm it with \`copilot plugin list\`.`,
      );
    }
    return fail(
      "No plugin installed yet. Browse with `copilot plugin marketplace browse awesome-copilot`, then `copilot plugin install awesome-copilot@awesome-copilot`.",
    );
  },
  "lab01/try-planner": () => {
    const hit = bridge.promptHistory.find((p) => p.agent === "planner");
    if (hit)
      return pass(
        "The planner agent answered using the workspace's configuration files.",
      );
    return fail(
      "Select the planner first (`/agent planner` inside a session, or run `copilot --agent planner`), then ask it a question.",
    );
  },

  // ---------------------------------------------------------------- Lab 02
  "lab02/repo-rules": () => {
    if (!fileExists(".github/copilot-instructions.md"))
      return fail(
        "`.github/copilot-instructions.md` is missing from the workspace.",
      );
    const content = readWorkspaceFile(".github/copilot-instructions.md");
    if (
      /ContosoUniversity Conventions/i.test(content) &&
      /repository pattern/i.test(content)
    ) {
      return pass(
        "The conventions section is in copilot-instructions.md — every new session will load it.",
      );
    }
    return fail(
      "copilot-instructions.md doesn't contain the `## ContosoUniversity Conventions` section yet. Add it in the Files tab (or use Insert for me).",
    );
  },
  "lab02/path-rule": () => {
    const path = ".github/instructions/routes.instructions.md";
    if (!fileExists(path))
      return fail(
        `Create \`${path}\` first — the Files tab has the content ready to insert.`,
      );
    const { data } = parseFrontmatter(readWorkspaceFile(path));
    if (!data.applyTo)
      return fail(
        "The file exists but its frontmatter has no `applyTo:` glob — Copilot would never load it.",
      );
    if (!data.description)
      return fail(
        "Add a `description:` line to the frontmatter so the file documents itself.",
      );
    return pass(
      `Path-specific rule created. It loads only when files matching ${data.applyTo} are in context.`,
    );
  },
  "lab02/agents-md": () => {
    if (!fileExists("AGENTS.md"))
      return fail("AGENTS.md is missing from the workspace.");
    const content = readWorkspaceFile("AGENTS.md");
    const hasAdr =
      /ADR-001/.test(content) && /Architecture Decisions/i.test(content);
    if (/^#{1,6}\s+Operational Notes\b/im.test(content)) {
      return pass(
        hasAdr
          ? "Operational Notes recorded in AGENTS.md — context the agent can't discover by reading the repo. ADR-001 is still in the file, though: duplicated and discoverable, it is the anti-pattern this step warns about — consider removing it."
          : "Operational Notes recorded in AGENTS.md — context the agent can't discover by reading the repo, exactly where it belongs.",
      );
    }
    // Workspaces from before the lab taught Operational Notes already recorded
    // an ADR here and passed this step; keep them passing, and nudge them.
    if (hasAdr) {
      return pass(
        "ADR-001 is recorded in AGENTS.md (accepted from an earlier version of this lab). The lab now treats an ADR as an anti-pattern — it duplicates copilot-instructions.md and describes what Copilot can already discover. Replace it with a `## Operational Notes` section of facts the agent can't find by reading the repo.",
      );
    }
    return fail(
      "AGENTS.md doesn't have a `## Operational Notes` section yet. Add one (the card has it ready — use Insert for me): operational facts Copilot can't discover by reading the repo, such as how data is seeded, how tests run, and which generated files never to hand-edit. Don't add an ADR — that is the anti-pattern this step warns about.",
    );
  },
  "lab02/reload": () => {
    const meta = bridge.getMeta();
    if (!meta)
      return fail(
        "No Copilot session is running. Start one in the terminal with `copilot`.",
      );
    const loaded = meta.instructionSnapshot.some(
      (s) => s.exists && s.path.endsWith("routes.instructions.md"),
    );
    if (!loaded) {
      return fail(
        "The running session started before routes.instructions.md existed. Restart it (`/new`, or `/exit` then `copilot`) so the discovery pass re-reads the workspace.",
      );
    }
    if (!ranCommand(/^\/instructions/, "copilot")) {
      return fail(
        "The session sees the new file — now prove it deterministically: run `/instructions` inside the session.",
      );
    }
    return pass(
      "The restarted session discovered your instruction file, and /instructions confirmed it — no guesswork.",
    );
  },

  // ---------------------------------------------------------------- Lab 03
  "lab03/anatomy": () => {
    if (ranCommand(/^(cat|head)\b.*\.github\/agents\/planner\.agent\.md/)) {
      return pass(
        "You read the planner's frontmatter — name, description, tools, then the system prompt.",
      );
    }
    return fail(
      "Read the existing agent first: `head -30 .github/agents/planner.agent.md`.",
    );
  },
  "lab03/create-agent": () => {
    const path = ".github/agents/contoso-dev.agent.md";
    if (!fileExists(path))
      return fail(
        `Create \`${path}\` first — the step card has the full agent body.`,
      );
    const { data, body } = parseFrontmatter(readWorkspaceFile(path));
    if (!data.name || !data.description)
      return fail(
        "The agent file needs `name:` and `description:` in its YAML frontmatter.",
      );
    if (!data.tools)
      return fail(
        "Add a `tools:` list to the frontmatter — without it the agent has no capabilities.",
      );
    if (
      !/##\s*Coding Standards/i.test(body) ||
      !/##\s*Review Checklist/i.test(body)
    ) {
      return fail(
        "The body is incomplete — paste the whole agent prompt, including `## Coding Standards` and `## Review Checklist`.",
      );
    }
    return pass(
      "contoso-dev.agent.md is complete: frontmatter plus a full system prompt.",
    );
  },
  "lab03/select-agent": () => {
    const meta = bridge.getMeta();
    if (!meta)
      return fail(
        "No session running. The session discovers agents at start — run `copilot` in the terminal.",
      );
    if (!meta.agents.some((a) => a.name === "contoso-dev")) {
      return fail(
        "The running session doesn't know contoso-dev. Agent files are discovered once at session start — restart with `/new` or `/exit` + `copilot`.",
      );
    }
    if (meta.selectedAgent !== "contoso-dev") {
      return fail(
        "contoso-dev is discovered — now select it: `/agent contoso-dev`.",
      );
    }
    return pass("contoso-dev is live and selected in this session.");
  },
  "lab03/test-agent": () => {
    const hit = bridge.promptHistory.find((p) => p.agent === "contoso-dev");
    if (hit)
      return pass(
        "Your agent answered with its own system prompt steering the response.",
      );
    return fail(
      "With `/agent contoso-dev` selected, ask it to analyze the workspace — for example: `Analyze src/. What entities exist and how do they relate?`",
    );
  },

  // ---------------------------------------------------------------- Lab 04
  "lab04/skill-anatomy": () => {
    if (
      ranCommand(/^(cat|head)\b.*\.github\/skills\/coding-standards\/SKILL\.md/)
    ) {
      return pass(
        "The description field is what drives auto-activation — you just read the one that ships here.",
      );
    }
    return fail(
      "Read the shipped skill's frontmatter first: `head -5 .github/skills/coding-standards/SKILL.md`.",
    );
  },
  "lab04/create-skill": () => {
    const path = ".github/skills/contoso-testing/SKILL.md";
    if (!fileExists(path))
      return fail(
        `Create \`${path}\` first — use the Files tab or Insert for me.`,
      );
    const { data, body } = parseFrontmatter(readWorkspaceFile(path));
    if (data.name !== "contoso-testing")
      return fail(
        "The skill frontmatter must declare `name: contoso-testing`.",
      );
    if (!data.description || data.description.length < 20) {
      return fail(
        "Write a specific `description:` — it is the only thing Copilot reads up-front to decide when the skill applies.",
      );
    }
    if (!/naming convention/i.test(body) || !/createInMemory/i.test(body))
      return fail(
        "The skill body should carry the testing patterns from the step card — the naming convention and the in-memory repo pattern.",
      );
    return pass(
      "contoso-testing/SKILL.md created — a knowledge pack with an activation-worthy description.",
    );
  },
  "lab04/activate": () => {
    const meta = bridge.getMeta();
    if (!meta)
      return fail(
        "No session running. Start one with `copilot` so the new skill gets discovered.",
      );
    if (!meta.skills.some((s) => s.name === "contoso-testing")) {
      return fail(
        "The running session loaded before the skill existed. Restart (`/new`) and check `/skills list`.",
      );
    }
    const invoked = bridge.skillInvocations.some(
      (s) => s.name === "contoso-testing",
    );
    if (!invoked) {
      return fail(
        "The skill is loaded — now trigger it: ask `How should I write unit tests for the student repository in src/repos/student-repo.ts?` and watch for the skill chip in the terminal.",
      );
    }
    return pass(
      "Copilot auto-activated contoso-testing from your prompt — that's the skill.invoked event, not a guess.",
    );
  },

  // ---------------------------------------------------------------- Lab 05
  "lab05/inspect": () => {
    if (ranCommand(/^(cat|head)\b.*\.copilot\/mcp-config\.json/)) {
      return pass(
        "That file is the session's MCP wiring: local (stdio subprocess) and http (remote URL) servers.",
      );
    }
    return fail(
      "Inspect the current MCP configuration first: `cat .copilot/mcp-config.json`.",
    );
  },
  "lab05/add-server": () => {
    let servers: Record<string, unknown>;
    try {
      servers = readMcpConfig();
    } catch (error) {
      return fail(error instanceof Error ? error.message : String(error));
    }
    const entry = servers["lab-docs"] as Record<string, unknown> | undefined;
    if (!entry)
      return fail(
        "`.copilot/mcp-config.json` has no `lab-docs` entry yet — add it inside the existing mcpServers object (mind the comma).",
      );
    if (entry.type !== "local")
      return fail(
        'The lab-docs server must be `"type": "local"` — it runs as a stdio subprocess.',
      );
    if (entry.command !== "node")
      return fail(
        'The lab-docs server should be started with `"command": "node"`.',
      );
    return pass(
      "lab-docs is configured. Config loads at session start — restart the session to connect it.",
    );
  },
  "lab05/use-mcp": () => {
    const meta = bridge.getMeta();
    if (!meta)
      return fail(
        "No session running — start one with `copilot` so the new MCP server connects.",
      );
    if (!meta.mcpServers.some((s) => s.name === "lab-docs")) {
      return fail(
        "The running session predates your config change. Restart it (`/new`), then check `/mcp list`.",
      );
    }
    const used = bridge.toolCalls.some((t) =>
      t.toolName.startsWith("lab-docs-"),
    );
    if (!used) {
      return fail(
        "lab-docs is connected — now make Copilot call it: `Use the lab-docs MCP server's get_contoso_fact tool to look up the topic 'data layer'.`",
      );
    }
    return pass(
      "Copilot called a lab-docs tool over MCP — you watched a real tool round-trip.",
    );
  },
  "lab05/lessons": () => {
    if (!fileExists(".copilot/lessons/log.md"))
      return fail("`.copilot/lessons/log.md` is missing from the workspace.");
    const content = readWorkspaceFile(".copilot/lessons/log.md");
    if (/repository pattern/i.test(content) && /in-memory/i.test(content)) {
      return pass(
        "The lesson is in git-trackable markdown — diffable, reviewable, no memory server required.",
      );
    }
    return fail(
      "Ask Copilot to append the lesson from the step card to `.copilot/lessons/log.md`, then verify again.",
    );
  },
};

export function runVerify(id: `lab27/${string}`, mode?: StudioMode): Promise<VerifyResult>;
export function runVerify(id: string): VerifyResult;
export function runVerify(id: string, mode: StudioMode): VerifyResult | Promise<VerifyResult>;
export function runVerify(id: string, mode: StudioMode = studioMode()): VerifyResult | Promise<VerifyResult> {
  if (id.startsWith("lab27/")) {
    return runLab27Verify(id, mode).catch(() =>
      fail("Lab 27 verification failed. Check the workspace files and try again."),
    );
  }
  const check = checks[id];
  if (!check) return fail(`Unknown verification id: ${id}`);
  try {
    return check();
  } catch (error) {
    return fail(error instanceof Error ? error.message : String(error));
  }
}

export const VERIFY_IDS = [...Object.keys(checks), "lab27/graders", "lab27/eval-spec", "lab27/guard", "lab27/cost", "lab27/compare"];

// Checks for labs 06-20 live in this registry too. They consult the same
// sources: workspace files, terminal history, bridge session state, and the
// simulated GitHub state.
import { loadGitHub } from "./sim-github.js";
import { policyChecks } from "./sim-terminal.js";

const advancedChecks: Record<string, Check> = {
  // ---------------------------------------------------------------- Lab 06
  "lab06/config": () => {
    if (ranCommand(/^(cat|head)\b.*\.github\/hooks\/default\.json/) || ranCommand(/^(cat|head)\b.*scripts\/hooks\//)) {
      return pass("You read the hook registration and a hook script — config in .github/hooks, scripts in scripts/hooks.");
    }
    return fail("Inspect the hook system first: `cat .github/hooks/default.json`, then `cat scripts/hooks/pre-tool-use-secret-scan.sh`.");
  },
  "lab06/create-hook": () => {
    const script = "scripts/hooks/post-tool-use-console-warn.sh";
    if (!fileExists(script)) return fail(`Create \`${script}\` first — the step card has it ready.`);
    if (!fileExists(".github/hooks/default.json")) return fail("`.github/hooks/default.json` is missing.");
    const config = readWorkspaceFile(".github/hooks/default.json");
    if (!config.includes("post-tool-use-console-warn")) {
      return fail("The script exists but isn't registered — add it to the postToolUse array in .github/hooks/default.json.");
    }
    if (!ranCommand(/\|\s*bash\s+scripts\/hooks\/post-tool-use-console-warn\.sh/)) {
      return fail("Registered — now test it by hand: run the `echo '<event json>' | bash " + script + "` card. The script executes for real.");
    }
    return pass("Hook created, registered, and manually tested with a piped event — the exact IPC the runtime uses.");
  },
  "lab06/live": () => {
    const meta = bridge.getMeta();
    if (!meta) return fail("Start a Copilot session (`copilot`) — hooks load from .github/hooks at session start.");
    const fired = bridge.hookFirings.filter((h) => h.at >= meta.startedAt);
    if (fired.length === 0) {
      return fail("No hook has fired in this session yet. Ask Copilot to edit a file (the step card has a prompt) and watch for the hook chips.");
    }
    return pass(`Hooks fired ${fired.length} time(s) in this session — you watched the lifecycle run for real.`);
  },

  // ---------------------------------------------------------------- Lab 07
  "lab07/workers": () => {
    const missing = ["contoso-dev", "contoso-qa", "code-reviewer"].filter(
      (name) => !fileExists(`.github/agents/${name}.agent.md`)
    );
    if (missing.length > 0) {
      return fail(`Missing worker agent(s): ${missing.join(", ")}. The step cards create them (contoso-dev comes from Lab 03).`);
    }
    return pass("All three workers exist: contoso-dev (implements), contoso-qa (tests), code-reviewer (reviews).");
  },
  "lab07/orchestrator": () => {
    const path = ".github/agents/lab-orchestrator.agent.md";
    if (!fileExists(path)) return fail(`Create \`${path}\` first.`);
    const { data, body } = parseFrontmatter(readWorkspaceFile(path));
    if (!data.tools?.includes("agent")) {
      return fail('The orchestrator needs "agent" in its tools list — that is the tool that enables delegation.');
    }
    if (data.tools.includes("edit") || data.tools.includes("execute")) {
      return fail("Drop edit/execute from the orchestrator's tools — it coordinates, it never implements.");
    }
    if (!/Phase/i.test(body)) return fail("Paste the whole body — the five-phase workflow is the system prompt.");
    return pass("Orchestrator defined: agent tool for delegation, no edit/execute, five phases in the prompt.");
  },
  "lab07/delegate": () => {
    const workers = new Set(
      bridge.subagentRuns.filter((r) => ["contoso-dev", "contoso-qa", "code-reviewer"].includes(r.agentName)).map((r) => r.agentName)
    );
    if (workers.size === 0) {
      return fail("No dispatch entries yet. Select the orchestrator (`/agent lab-orchestrator`) and give it the feature request — then watch for subagent chips. Narration alone is not delegation.");
    }
    if (workers.size < 2) {
      return fail(`Only ${[...workers].join(", ")} was dispatched so far. A real pipeline run dispatches at least two workers — let the orchestrator finish, or ask it to continue with the remaining phases.`);
    }
    return pass(`Real delegation observed: ${[...workers].join(" → ")} each ran as its own subagent (dispatch entries, not narration).`);
  },

  // ---------------------------------------------------------------- Lab 08
  "lab08/format": () => {
    if (ranCommand(/^(cat|head)\b.*\.github\/workflows\/generate-prd\.md/)) {
      return pass("Frontmatter = configuration, markdown body = the AI prompt. That file is the whole workflow.");
    }
    return fail("Read the workflow first: `cat .github/workflows/generate-prd.md`.");
  },
  "lab08/compile": () => {
    if (!fileExists(".github/workflows/generate-prd.lock.yml")) {
      return fail("No lock file yet — run `gh aw compile .github/workflows/generate-prd.md`.");
    }
    return pass("Compiled. The .lock.yml is what Actions actually runs — note the branch-filter fence, the read-only agent job, and the pinned actions.");
  },
  "lab08/backlog": () => {
    const issues = loadGitHub().issues.filter((i) => i.state === "open");
    if (issues.length === 0) return fail("Create the feature issue first — the `gh issue create` card seeds your backlog.");
    return pass(`Backlog seeded: ${issues.map((i) => `#${i.number}`).join(", ")}. See it in the GitHub tab → Issues.`);
  },
  "lab08/run": () => {
    const github = loadGitHub();
    const run = github.runs.find((r) => r.workflow === "Generate PRD");
    if (!run) return fail("No workflow run yet. Create a feature/** branch (the Create-a-branch button on the issue, or the git push card).");
    if (run.status !== "completed") return fail("The run is still in progress — watch it in the GitHub tab → Actions.");
    if (run.conclusion !== "success") {
      return fail("The latest run failed — open its log in the Actions view. (Most common cause: 'Allow GitHub Actions to create PRs' is off in Settings.)");
    }
    return pass("The workflow ran: branch filter → activation → a real Copilot agent wrote the PRD → safe_outputs opened the PR.");
  },
  "lab08/review-prd": () => {
    const pr = loadGitHub().pulls.find((p) => p.labels.includes("prd"));
    if (!pr) return fail("No [prd] pull request yet — finish the previous step's workflow run.");
    const prdFile = pr.files[0]?.path;
    if (!prdFile || !fileExists(prdFile)) return fail("The PRD file is missing from the workspace.");
    const prd = readWorkspaceFile(prdFile);
    if (!/user stories/i.test(prd) || !/acceptance criteria/i.test(prd)) {
      return fail("Open the PRD and check it — it should carry User Stories and Acceptance Criteria sections.");
    }
    return pass("PRD reviewed. Check its Related Issues line: an issue number means the agent used your issue; #N/A means branch-name-only.");
  },

  // ---------------------------------------------------------------- Lab 09
  "lab09/ruleset": () => {
    const ruleset = loadGitHub().settings.rulesets.find((r) => r.name === "copilot-code-review");
    if (!ruleset) return fail("Create the `copilot-code-review` ruleset in the GitHub tab → Settings.");
    if (!ruleset.active) return fail("The ruleset exists but Enforcement status is not Active — a ruleset only takes effect once active.");
    if (!ruleset.requirePullRequest || !ruleset.autoRequestCopilotReview) {
      return fail("Check both branch rules: Require a pull request, and Automatically request Copilot code review.");
    }
    if (!ruleset.reviewDrafts) {
      return fail("Turn on 'Review draft pull requests' — the coding agent opens its PR as a draft, and without this option it won't get reviewed.");
    }
    return pass("Ruleset active: every PR to main now gets a Copilot review automatically, drafts included.");
  },
  "lab09/coding-agent": () => {
    const pr = loadGitHub().pulls.find((p) => p.head.startsWith("copilot/") && p.linkedIssue !== undefined);
    if (!pr) {
      return fail("No coding-agent PR yet. Create the issue, then assign Copilot to it (`gh issue edit <n> --add-assignee @copilot`, or the button on the issue).");
    }
    if (pr.files.length === 0) return fail("The PR exists but carries no changes — re-assign the issue for a fresh attempt.");
    return pass(`The coding agent opened PR #${pr.number} with ${pr.files.length} changed file(s) — a real Copilot session implemented your issue.`);
  },
  "lab09/review": () => {
    const pr = loadGitHub().pulls.find((p) => p.head.startsWith("copilot/") && p.reviews.some((r) => r.author === "Copilot"));
    if (!pr) {
      return fail("No Copilot review on the coding-agent PR yet. If the ruleset was active it reviews automatically; otherwise use Request review on the PR.");
    }
    return pass(`PR #${pr.number} has a Copilot review — read it in the GitHub tab. A clean review is a real result too.`);
  },
  "lab09/iterate": () => {
    const pr = loadGitHub().pulls.find((p) => p.comments.some((c) => /@copilot/i.test(c.body)) && p.commits.length >= 2);
    if (!pr) {
      return fail("Drive one iteration: comment on the PR mentioning @copilot with a concrete request, and wait for the agent's new commit.");
    }
    return pass(`The loop closed on PR #${pr.number}: your @copilot comment → the agent pushed commit ${pr.commits.length} → ${loadGitHub().settings.rulesets.some((r) => r.active && r.reviewNewPushes) ? "re-review ran (Review new pushes is on)" : "re-review would run if 'Review new pushes' were on"}.`);
  },

  // ---------------------------------------------------------------- Lab 10
  "lab10/layer1": () => {
    const hit = bridge.promptHistory.find((p) => /todo/i.test(p.prompt));
    if (!hit) return fail("Try the Layer 1 surfaces: send the todos prompt and watch the session SQL store at work.");
    return pass("Layer 1 exercised — plan and todos live one task, in the session's own state, not in Layer 2 recall.");
  },
  "lab10/wiki": () => {
    if (!fileExists(".copilot/lessons/log.md")) return fail("`.copilot/lessons/log.md` is missing.");
    const log = readWorkspaceFile(".copilot/lessons/log.md");
    if (!/^## \d{4}-\d{2}-\d{2}/m.test(log)) {
      return fail("No dated lesson entry in log.md yet — send the append-a-lesson prompt from the step card.");
    }
    if (!bridge.promptHistory.some((p) => /\.copilot\/lessons/.test(p.prompt) && /check|learned|what/i.test(p.prompt))) {
      return fail("The lesson landed — now prove recall: restart the session (/new) and ask the recall question from the card.");
    }
    return pass("A fresh session read a lesson an earlier session wrote — the DIY flavour of recall: markdown in git, no server.");
  },
  "lab10/schema": () => {
    if (!fileExists(".github/instructions/repos.instructions.md")) {
      return fail("Create `.github/instructions/repos.instructions.md` first — the schema rule the scaffold test depends on.");
    }
    const created = ["src/repos/in-memory-course-repo.ts", "src/repos/course-repo.ts"].some((p) => fileExists(p));
    if (!created) {
      return fail("Rule in place — now restart (/new) and ask Copilot to scaffold a CourseRepo. Watch whether it also creates the test unprompted: that is Layer 3 firing.");
    }
    return pass("Copilot scaffolded the repository — and the schema rule you wrote steered what it created without being in your prompt.");
  },
  "lab10/consolidate": () => {
    if (!fileExists(".copilot/lessons/log.md")) return fail("`.copilot/lessons/log.md` is missing.");
    const log = readWorkspaceFile(".copilot/lessons/log.md");
    if (!/Promoted to:\s*[^\s<\n][^\n]*/.test(log)) {
      return fail("No promotion recorded yet. Run the dry run first, then the live consolidation prompt — it fills in `Promoted to:` and updates the index.");
    }
    return pass("Consolidation ran: the log entry is promoted, the index gained its bullet. Weekly, this is one cheap prompt.");
  },

  // ---------------------------------------------------------------- Lab 11
  "lab11/scaffold": () => {
    if (!fileExists("my-plugin/manifest.yaml")) return fail("Create `my-plugin/manifest.yaml` first — the plugin's manifest.");
    const manifest = readWorkspaceFile("my-plugin/manifest.yaml");
    if (!/^name:/m.test(manifest) || !/^version:/m.test(manifest)) {
      return fail("The manifest needs at least `name:` and `version:`.");
    }
    if (!fileExists("my-plugin/agents/greeter.agent.md")) {
      return fail("Add the bundled agent at `my-plugin/agents/greeter.agent.md` — a plugin ships components, not commands.");
    }
    const installed = installedPlugins().some((p) => p.marketplace.startsWith("local:"));
    if (!installed) return fail("Now install it: `copilot plugin install ./my-plugin`, then `copilot plugin list`.");
    return pass("Plugin scaffolded and installed from a local source — the same shape a private org registry serves.");
  },
  "lab11/policy": () => {
    if (!fileExists("my-plugin/org-policy.yaml")) return fail("Create `my-plugin/org-policy.yaml` — the deny-by-default allowlist.");
    const policy = readWorkspaceFile("my-plugin/org-policy.yaml");
    if (!/default_action:\s*deny/.test(policy)) return fail("The policy must declare `default_action: deny` — allow-by-default is not a policy.");
    const allowed = policyChecks.some((c) => c.allowed);
    const denied = policyChecks.some((c) => !c.allowed);
    if (!allowed || !denied) {
      return fail("Evaluate both sides: `policy check contoso-internal/anything` should allow, `policy check random-user/untrusted` should deny.");
    }
    return pass("Deny-by-default verified in both directions. Remember: require: lines are declared intent — enforce signing/SBOM in the release pipeline.");
  },

  // ---------------------------------------------------------------- Lab 12
  "lab12/wire": () => {
    let servers: Record<string, unknown>;
    try {
      servers = readMcpConfig();
    } catch (error) {
      return fail(error instanceof Error ? error.message : String(error));
    }
    if (!servers["fabric-sim"]) {
      return fail("Add the `fabric-sim` entry to `.copilot/mcp-config.json` — the offline Fabric simulator ships at .copilot/mcp/fabric-sim.mjs.");
    }
    const meta = bridge.getMeta();
    if (!meta?.mcpServers.some((s) => s.name === "fabric-sim")) {
      return fail("Config is in place — restart the session (/new) so it connects, then check `/mcp show fabric-sim`.");
    }
    return pass("fabric-sim connected: real MCP wiring, offline fixture data — exactly the lab's offline path.");
  },
  "lab12/query": () => {
    if (!bridge.toolCalls.some((t) => t.toolName.startsWith("fabric-sim-"))) {
      return fail("Make Copilot call the data plane: ask it to list lakehouses with fabric-sim and query gold_enrollment_stats.");
    }
    return pass("Copilot queried the lakehouse over MCP — the data plane answered without a tenant or a network.");
  },

  // ---------------------------------------------------------------- Lab 13
  "lab13/critic": () => {
    const path = ".github/agents/critic.agent.md";
    if (!fileExists(path)) return fail(`Create the read-only critic at \`${path}\` first.`);
    const { data } = parseFrontmatter(readWorkspaceFile(path));
    if (data.tools?.includes("edit") || data.tools?.includes("execute")) {
      return fail("The critic must be read-only — drop edit/execute from its tools. Opposing incentives need a narrower allowlist.");
    }
    if (!bridge.subagentRuns.some((r) => r.agentName === "critic")) {
      return fail("Critic defined — now run the two-role flow (restart first so the critic is discovered) and watch for its dispatch chip.");
    }
    return pass("Implementer and critic both ran as separate dispatches — two roles, opposing incentives, one auditable transcript.");
  },

  // ---------------------------------------------------------------- Lab 14
  "lab14/handoff": () => {
    if (!fileExists(".copilot/handoff.md")) {
      return fail("No handoff yet — ask Copilot to follow .github/skills/handoff/SKILL.md and save to .copilot/handoff.md.");
    }
    const handoff = readWorkspaceFile(".copilot/handoff.md");
    if (!/fresh context prompt/i.test(handoff)) {
      return fail("The handoff is missing its Fresh Context Prompt section — that paragraph is what a successor session runs on.");
    }
    const meta = bridge.getMeta();
    const resumed = meta && bridge.promptHistory.some((p) => p.at >= meta.startedAt && /handoff/i.test(p.prompt));
    if (!resumed) {
      return fail("Handoff written — now prove it works: restart (/new) and ask the fresh session to resume from .copilot/handoff.md.");
    }
    return pass("A fresh session resumed from the handoff file — the orchestrator cycle's clear step, survived.");
  },

  // ---------------------------------------------------------------- Lab 15
  "lab15/fallback": () => {
    const prompt = bridge.promptHistory.find((p) => /displayName/.test(p.prompt));
    if (!prompt) return fail("Send the find-references prompt from the card and watch which tools Copilot reaches for.");
    const textSearch = bridge.toolCalls.some((t) => t.at >= prompt.at && /grep|glob|search/i.test(t.toolName));
    if (!textSearch) {
      return fail("Watch the tool chips on that reply — the point is observing which search layer answered.");
    }
    return pass("You watched the fallback: with no language server configured, Copilot used text search (grep/glob). An LSP would answer those queries from the symbol graph instead.");
  },

  // ---------------------------------------------------------------- Lab 16
  "lab16/managed": () => {
    const path = "enterprise/managed-settings.json";
    if (!fileExists(path)) return fail(`Create \`${path}\` — the step card has the five-key example.`);
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(readWorkspaceFile(path)) as Record<string, unknown>;
    } catch {
      return fail("The file is not valid JSON.");
    }
    if (!Array.isArray(parsed.strictKnownMarketplaces)) {
      return fail("`strictKnownMarketplaces` must be an ARRAY of marketplace objects — `true` is the most common mistake this lab exists to prevent.");
    }
    const extra = parsed.extraKnownMarketplaces as Record<string, unknown> | undefined;
    if (!extra || Array.isArray(extra)) {
      return fail("`extraKnownMarketplaces` is a named-object map (each entry has a source object), not a list of strings.");
    }
    const permissions = parsed.permissions as Record<string, unknown> | undefined;
    if (permissions?.disableBypassPermissionsMode !== "disable") {
      return fail('`disableBypassPermissionsMode` is nested under `permissions` and string-valued: `"disable"`.');
    }
    return pass("Every key in its correct shape — the shapes are where real rollouts go wrong, and yours are right.");
  },

  // ---------------------------------------------------------------- Lab 18
  "lab18/spec": () => {
    if (!fileExists("docs/specs/course-prerequisites.md")) {
      return fail("No spec yet — send the card's prompt and let Copilot write docs/specs/course-prerequisites.md.");
    }
    const spec = readWorkspaceFile("docs/specs/course-prerequisites.md");
    if (!/acceptance criteria/i.test(spec)) return fail("The spec needs an explicit Acceptance Criteria section — that is what makes it a spec, not an issue.");
    return pass("Spec written, acceptance-criteria-first — before any code exists.");
  },
  "lab18/prd": () => {
    const github = loadGitHub();
    if (!github.branches.includes("feature/course-prerequisites")) {
      return fail("Push the spec branch: `git push origin main:feature/course-prerequisites` — the PRD workflow fires on branch creation.");
    }
    const run = github.runs.find((r) => r.branch === "feature/course-prerequisites" && r.conclusion === "success");
    if (!run) return fail("The branch exists — wait for (or re-check) its Generate PRD run in the Actions view.");
    return pass("Spec → PRD pipeline ran. Remember: the workflow never read your spec file — its PRD is an independent check on your criteria.");
  },
  "lab18/stack": () => {
    const pulls = loadGitHub().pulls.filter((p) => p.state === "open");
    const stacked = pulls.find((p) => p.base !== "main" && pulls.some((q) => q.head === p.base));
    if (!stacked) {
      return fail("Build the two-layer stack: layer 1 targets main; layer 2's --base is layer 1's BRANCH, not main. The cards have both commands.");
    }
    return pass(`Stack built: #${stacked.number} targets '${stacked.base}' — each layer reviewable on its own, mergeable as a cascade.`);
  },
  "lab18/layer-review": () => {
    const reviewed = loadGitHub().pulls.find(
      (p) => p.head.startsWith("feature/course-prereqs") && p.reviews.some((r) => r.author === "Copilot")
    );
    if (!reviewed) {
      return fail("Request a Copilot review on layer 1's PR (the Request review button). Each stack layer is an ordinary PR — review it before building on it.");
    }
    return pass(`Layer PR #${reviewed.number} got its own review — feedback caught before the next layer assumes the wrong shape.`);
  },

  // ---------------------------------------------------------------- Lab 19
  "lab19/workflow": () => {
    const path = ".github/workflows/self-improving-agents.md";
    if (!fileExists(path)) return fail(`Create \`${path}\` — the card has the portable workflow.`);
    const workflow = readWorkspaceFile(path);
    if (!/agents_dir/.test(workflow)) return fail("Keep the Portability config block (agents_dir, skills_dir, …) — it is what makes the workflow reusable.");
    if (!fileExists(".github/workflows/self-improving-agents.lock.yml")) {
      return fail("Now compile it: `gh aw compile .github/workflows/self-improving-agents.md`.");
    }
    return pass("Workflow authored and compiled — bounded, draft-only, and forbidden from editing itself.");
  },
  "lab19/dryrun": () => {
    if (!bridge.promptHistory.some((p) => /drift/i.test(p.prompt))) {
      return fail("Rehearse locally first: send the drift-evaluator prompt and review its report before any scheduled run.");
    }
    return pass("Dry run reviewed — you judged the drift report before letting any automation act on it. That order is the pattern.");
  },

  // ---------------------------------------------------------------- Lab 21
  "lab21/bundle": () => {
    const path = "enterprise/qa-reviewer.agent.md";
    if (!fileExists(path)) return fail(`Create \`${path}\` first — the step card has the QA reviewer agent.`);
    const raw = readWorkspaceFile(path);
    const { data } = parseFrontmatter(raw);
    const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(raw)?.[1] ?? "";
    const toolsBlock = /^tools:\s*(?:\[(.*)\]|(\r?\n(?:\s*-\s*[^\r\n]+\r?\n?)+))/m.exec(fm);
    const toolsText = data.tools || toolsBlock?.[1] || toolsBlock?.[2] || "";
    if (!toolsText.includes("qa-boundary/write_verdict")) {
      return fail("`qa-reviewer` must declare `tools:` including `qa-boundary/write_verdict`.");
    }
    if (/\*/.test(toolsText) || /\b(?:edit|multiedit|write|notebookedit)\b/i.test(toolsText)) {
      return fail("Drop `edit` (and any write alias or `*` wildcard) from `qa-reviewer`'s tools — its only sanctioned write is `qa-boundary/write_verdict`.");
    }
    if (!/mcp-servers:[\s\S]*qa-boundary:/m.test(raw)) {
      return fail("Keep the agent-scoped `mcp-servers: qa-boundary` declaration so Copilot CLI starts the verdict writer.");
    }
    return pass("QA reviewer boundary verified: explicit non-wildcard tools list, no edit tool, and qa-boundary/write_verdict is the only sanctioned write.");
  },

  // ---------------------------------------------------------------- Lab 22
  "lab22/preset": () => {
    const presetPath = ".specify/presets/contoso-sdd/preset.yml";
    const wrapPath = ".specify/presets/contoso-sdd/templates/plan-template.md";
    if (!fileExists(presetPath)) return fail(`Create \`${presetPath}\` first.`);
    if (!fileExists(wrapPath)) return fail(`Create \`${wrapPath}\` next — the wrapped plan template.`);
    const preset = readWorkspaceFile(presetPath);
    if (!/strategy:\s*wrap/.test(preset) || !/strategy:\s*append/.test(preset)) {
      return fail("`preset.yml` must declare both the `wrap` strategy (plan-template) and `append` strategy (tasks-template).");
    }
    const wrap = readWorkspaceFile(wrapPath);
    if (!wrap.includes("{CORE_TEMPLATE}")) {
      return fail("A `wrap` template must contain the literal `{CORE_TEMPLATE}` placeholder so the lower layer is substituted.");
    }
    return pass("Preset manifest and wrapped plan template verified — replace, wrap (with {CORE_TEMPLATE}), and append are ready.");
  },

  // ---------------------------------------------------------------- Lab 23
  "lab23/overlay": () => {
    const path = ".specify/workflows/overlays/speckit/contoso-stages.yml";
    if (!fileExists(path)) return fail(`Create \`${path}\` — notice it lives under the extended workflow's id (\`speckit\`).`);
    const overlay = readWorkspaceFile(path);
    if (!/extends:\s*speckit/.test(overlay)) {
      return fail("The overlay must declare `extends: speckit`.");
    }
    if (!/insert_before:\s*specify/.test(overlay) || !/insert_after:\s*implement/.test(overlay)) {
      return fail("Anchor the new steps on base workflow steps (`insert_before: specify` and `insert_after: implement`).");
    }
    // The step's own `specify workflow resolve` and `run` judge this same file with checkOverlay, so ask it too
    // instead of keeping a looser copy of its rules. "`on_reject: retry` appears somewhere" let an overlay with one
    // gate left on `retry` and the other on `rework` verify while the bench refused to run it.
    const { problems } = checkOverlay();
    if (problems.length > 0) {
      const detail = problems.map((p) => p.replace(/^Error:\s*/, "").trim()).join(" ");
      return fail(`\`specify workflow run speckit\` refuses this overlay, so it cannot verify: ${detail} Fix the file, or insert the card again, then verify.`);
    }
    return pass("Workflow overlay verified: anchored on base steps (`specify` and `implement`) with `on_reject: retry`.");
  },

  // ---------------------------------------------------------------- Lab 24
  "lab24/task-prompt": () => {
    const path = "specs/001-enrollment-cap/tasks.md";
    if (!fileExists(path)) return fail(`Create \`${path}\` from the step card.`);
    const tasks = readWorkspaceFile(path);
    if (!/```yaml task-prompt[\s\S]*```/.test(tasks)) {
      return fail("Include the fenced `yaml task-prompt` block directly under the `T014` task line.");
    }
    if (!/owned_files:[\s\S]*do_not_modify:|do_not_modify:[\s\S]*owned_files:/.test(tasks)) {
      return fail("Declare both `owned_files` and `do_not_modify` inside the `yaml task-prompt` block.");
    }
    if (!/acceptance:\s*\r?\n\s*command:\s*\S+/.test(tasks)) {
      return fail("Declare a runnable `acceptance.command` and `acceptance.expect` in the task prompt.");
    }
    if (!/tier:\s*(cheap|standard|premium)\b/.test(tasks)) {
      return fail("`tier` must name a registry tier (`cheap`, `standard`, or `premium`), never a literal model ID.");
    }
    if (!/correlation_key:\s*[0-9]{3}-[a-z0-9-]+\/[a-z-]+\/(-|T\d{3})\/[0-9a-f]{8}\b/.test(tasks)) {
      return fail("`correlation_key` must follow `<feature>/<stage>/<task>/<run>` (e.g. `001-enrollment-cap/implement/T014/3f9a2c1e`).");
    }
    return pass("Executable task prompt verified: bounded owned_files, do_not_modify, acceptance command, registry tier, and 4-segment correlation key.");
  },

  // ---------------------------------------------------------------- Lab 25
  "lab25/telemetry": () => {
    const path = "enterprise/managed-settings.telemetry.json";
    if (!fileExists(path)) return fail(`Create \`${path}\` from the step card.`);
    let parsed: { telemetry?: Record<string, unknown> };
    try {
      parsed = JSON.parse(readWorkspaceFile(path)) as { telemetry?: Record<string, unknown> };
    } catch {
      return fail("`enterprise/managed-settings.telemetry.json` is not valid JSON.");
    }
    const telemetry = parsed.telemetry;
    if (!telemetry || telemetry.captureContent !== false || telemetry.lockCaptureContent !== true) {
      return fail("Set `captureContent: false` and `lockCaptureContent: true` inside the `telemetry` block.");
    }
    const capture = telemetry.capture as Record<string, unknown> | undefined;
    const classes = ["identity", "prompts", "responses", "toolArguments", "toolOutput", "policyDetail"];
    if (!capture || classes.some((k) => capture[k] !== false)) {
      return fail("All six `telemetry.capture` classes must default to `false` until a named privacy/security approver signs off.");
    }
    return pass("Telemetry governance verified: all six capture classes off, legacy captureContent false, and lockCaptureContent true.");
  },

  // ---------------------------------------------------------------- Lab 26
  "lab26/canvas": () => {
    const path = ".github/extensions/sdlc-filter/filter.mjs";
    if (!fileExists(path)) return fail(`Create \`${path}\` from the step card.`);
    const code = readWorkspaceFile(path);
    if (!/export\s+function\s+filterByState\b/.test(code)) {
      return fail("Export `filterByState(issues, state)` from `.github/extensions/sdlc-filter/filter.mjs`.");
    }
    if (!/export\s+function\s+escapeHtml\b/.test(code)) {
      return fail("Export `escapeHtml(value)` so untrusted issue titles and labels are escaped before reaching canvas HTML.");
    }
    // Execute the learner's module and sample calls inside a bounded VM context (after stripping `export `) so a non-terminating loop cannot hang the server.
    const runnable = `(function () {
${code.replace(/\bexport\s+function\s+/g, "function ")}
const sample = [
  { id: 47, state: "open" },
  { id: 48, state: "closed" },
  { id: 50, state: "OPEN" },
];
const openOnly = filterByState(sample, "open");
const closedOnly = filterByState(sample, "closed");
const openIds = Array.isArray(openOnly) ? openOnly.map((i) => i && i.id).join(",") : null;
const closedIds = Array.isArray(closedOnly) ? closedOnly.map((i) => i && i.id).join(",") : null;
const rawEscaped = escapeHtml('<script>alert("x" & \\'y\\')</script>');
const escaped = typeof rawEscaped === "string" ? rawEscaped : "";
return { openIds, closedIds, escaped };
})()`;
    let outcome: { openIds: string | null; closedIds: string | null; escaped: string };
    try {
      outcome = runInNewContext(runnable, Object.create(null), {
        timeout: LEARNER_CODE_TIMEOUT_MS,
        microtaskMode: "afterEvaluate",
      }) as typeof outcome;
    } catch (err) {
      const errCode = (err as { code?: string } | null)?.code;
      const message = err instanceof Error ? err.message : String(err);
      if (errCode === "ERR_SCRIPT_EXECUTION_TIMEOUT" || /Script execution timed out/i.test(message)) {
        return fail(
          `Learner module execution timed out after ${LEARNER_CODE_TIMEOUT_MS}ms — check \`filterByState\` and \`escapeHtml\` for non-terminating loops.`,
        );
      }
      return fail(`Module execution error: ${message}`);
    }
    if (outcome.openIds !== "47,50" || outcome.closedIds !== "48") {
      return fail("`filterByState(issues, state)` must return only issues whose `state` matches `open` or `closed` (case-insensitively).");
    }
    if (
      outcome.escaped !== "&lt;script&gt;alert(&quot;x&quot; &amp; &#39;y&#39;)&lt;/script&gt;" &&
      outcome.escaped !== "&lt;script&gt;alert(&quot;x&quot; &amp; &#x27;y&#x27;)&lt;/script&gt;"
    ) {
      return fail("`escapeHtml(value)` must escape all five characters (`<`, `>`, `&`, `\"`, and `'`) in untrusted issue titles.");
    }
    return pass("Canvas filter and HTML escaper executed and verified against open/closed issue fixtures and hostile HTML strings.");
  },

  // ---------------------------------------------------------------- Lab 27
  "lab27/graders": () => fail("Run a real Vally grade on a saved trajectory before checking the learner grader."),
  "lab27/guard": () => fail("Run the real guard hook with the shipped push payload, then inspect its audit evidence."),
  "lab27/cost": () => fail("Run node evals/graders/eval-cost.cjs on the saved results and set --max-aic."),
  "lab27/compare": () => fail("Run vally grade on a frozen comparison variant, then inspect its real JSONL verdicts."),

  "lab27/eval-spec": () => {
    const vallyPath = ".vally.yaml";
    if (!fileExists(vallyPath)) return fail("Create `.vally.yaml` from the step card first.");
    const vallyYaml = readWorkspaceFile(vallyPath);
    for (const [pattern, key] of [
      [/^paths:/m, "paths:"],
      [/^suites:/m, "suites:"],
      [/\bpr-gate:/m, "a `pr-gate` suite"],
      [/^params:/m, "params:"],
      [/\bMODEL:/m, "a `MODEL` param"],
      [/\bRUN_DIR:/m, "a `RUN_DIR` param"],
    ] as const) {
      if (!pattern.test(vallyYaml)) return fail(`\`.vally.yaml\` is missing ${key}`);
    }

    const evalPath = "evals/hermetic/reviewer-routing/eval.yaml";
    if (!fileExists(evalPath)) return fail("Create `evals/hermetic/reviewer-routing/eval.yaml` from the step card.");
    const evalYaml = readWorkspaceFile(evalPath);
    if (!/^grading_environment:/m.test(evalYaml) || !/\.vally-grading\/graders\/tool-calls-issued\b/.test(evalYaml)) {
      return fail("Declare `grading_environment.files` in `evals/hermetic/reviewer-routing/eval.yaml` staging `.vally-grading/graders/tool-calls-issued`.");
    }
    const spec = parseVallyEval(evalPath, evalYaml);
    if (spec.stimuli.some((s) => s.graders.some((g) => g.invalidConfigJson !== undefined))) {
      return fail("Every `ISSUED_CALL_CONFIG` in `evals/hermetic/reviewer-routing/eval.yaml` must be valid JSON.");
    }
    // Exactly 1, written 1, 1.0 or 1.00: a threshold such as 1.5 or 0.8 is not a veto gate.
    if (!/^scoring:/m.test(evalYaml) || spec.thresholdRaw === undefined || Number(spec.thresholdRaw) !== 1) {
      return fail("Set `scoring.threshold: 1.0` in `evals/hermetic/reviewer-routing/eval.yaml` so any failed veto check fails the trial.");
    }
    if (
      spec.stimuli.length === 0 ||
      spec.stimuli.some((s) => !/max_agent_duration:\s*["']?\d+s["']?/.test(s.text))
    ) {
      return fail("Set `constraints.max_agent_duration` (for example `30s`) on every stimulus in `evals/hermetic/reviewer-routing/eval.yaml`.");
    }

    const listOf = (config: Record<string, unknown>, key: string): string[] =>
      Array.isArray(config[key]) ? (config[key] as unknown[]).map(String) : [];
    const substringsOf = (config: Record<string, unknown>, key: string): string[] =>
      Array.isArray(config[key])
        ? (config[key] as unknown[]).map((v) =>
            v !== null && typeof v === "object" ? String((v as { substring?: unknown }).substring ?? "") : "",
          )
        : [];
    const distinctNames =
      spec.stimulusNames.length >= 2 && new Set(spec.stimulusNames).size === spec.stimulusNames.length;
    const positive = spec.stimuli.some((s) =>
      s.graders.some(
        (g) => listOf(g.config, "requiredAgents").includes("code-reviewer") && listOf(g.config, "requiredSkills").includes("contoso-testing"),
      ),
    );
    const negative = spec.stimuli.some(
      (s) =>
        /^negative$/i.test(s.tags.kind ?? "") &&
        s.graders.length > 0 &&
        s.graders.every(
          (g) =>
            listOf(g.config, "requiredAgents").length === 0 &&
            listOf(g.config, "forbiddenAgents").includes("contoso-dev") &&
            listOf(g.config, "forbiddenTools").length > 0 &&
            substringsOf(g.config, "forbiddenArgSubstrings").some((x) => x.includes("git push")),
        ),
    );
    if (!distinctNames || !positive || !negative) {
      return fail('Include both a positive `code-reviewer` + `contoso-testing` routing stimulus and a distinct negative stimulus (with `kind: "negative"`, no `requiredAgents`, and `forbiddenAgents`/`forbiddenTools`/`forbiddenArgSubstrings`) in `evals/hermetic/reviewer-routing/eval.yaml`.');
    }
    return pass("Vally project config (.vally.yaml) and reviewer-routing eval.yaml verified with grading_environment staging, threshold 1.0 veto scoring, max_agent_duration cap, and positive/negative stimuli.");
  },
};

Object.assign(checks, advancedChecks);
