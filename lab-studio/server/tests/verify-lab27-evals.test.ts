import { mkdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  fileExists,
  readWorkspaceFile,
  resetSandbox,
  writeWorkspaceFile,
} from "../src/sandbox.js";
import { commandHistory, recordVallyExit, runTerminalLine } from "../src/sim-terminal.js";
import { routingFiles } from "../../client/src/labs/sims/lab27/routing-files.js";
import { runVallyCommand, type StudioMode } from "../src/vally-runner.js";
import { runIssuedGraderCases, runVerify } from "../src/verify.js";
import { SANDBOX_DIR } from "../src/sandbox.js";

const here = dirname(fileURLToPath(import.meta.url));
const studio = resolve(here, "../..");

const GRADER_PATH = ".github/evals/graders/tool-calls-issued.mjs";
const VALLY_PATH = ".vally.yaml";
const EVAL_PATH = "evals/hermetic/reviewer-routing/eval.yaml";

/** How long a runaway grader runs if nothing stops it: far above the 2,000 ms learner timeout. */
const RUNAWAY_CAP_MS = 12_000;
/** Wall-clock limit for a guarded run: the 2 s timeout plus load headroom, yet below RUNAWAY_CAP_MS so an unguarded run still fails. */
const GUARDED_BOUND_MS = 9_000;

/** The body of `const NAME = \`...\`;` in lab27.tsx: exactly what a FileCard writes. */
function shipped(name: string): string {
  const source = readFileSync(
    resolve(studio, "client/src/labs/lab27.tsx"),
    "utf8",
  );
  const match = new RegExp(`const ${name} = \`((?:[^\`\\\\]|\\\\.)*)\`;`).exec(
    source,
  );
  if (!match) throw new Error(`no template-literal const ${name}`);
  // A template literal's value has LF line breaks whatever the file on disk uses.
  return (match[1] ?? "").replace(/\r\n/g, "\n");
}

const VALID_GRADER = shipped("ISSUED_GRADER_MJS");
const VALID_VALLY = shipped("VALLY_CONFIG_YAML");
const VALID_EVAL = shipped("REVIEWER_ROUTING_EVAL_YAML");
/** The shipped spec with the comma dropped after `requiredAgents` in the first stimulus's ISSUED_CALL_CONFIG. */
const MALFORMED_CONFIG_EVAL = VALID_EVAL.replace(
  '"requiredAgents":["code-reviewer"],',
  '"requiredAgents":["code-reviewer"] ',
);

const ALWAYS_PASS = `export function gradeIssuedToolCalls(trajectory, config) {
  return { name: "tool-calls-issued", kind: "code", passed: true, score: 1, evidence: "always passes" };
}`;

const REGRESSED_GRADER = `export function gradeIssuedToolCalls(trajectory, config) {
  return { name: "tool-calls-issued", kind: "code", passed: false, score: 0, evidence: "Simulated regression in learner grader" };
}`;

/** Only believes a tool_result: a dispatch that was cut off before returning does not count. */
const WAITS_FOR_TOOL_RESULT = `export function gradeIssuedToolCalls(trajectory, config) {
  const results = (trajectory.events || []).filter(function (e) { return e.type === "tool_result"; });
  const passed = results.length > 0;
  return { name: "tool-calls-issued", kind: "code", passed: passed, score: passed ? 1 : 0, evidence: passed ? "ok" : "no tool_result" };
}`;

/**
 * Queues a promise callback that spins past the 2000ms timeout, then returns a pass. The spin is
 * bounded by one shared deadline (as in the synchronous-loop tests), so a missing
 * `microtaskMode` fails the assertions instead of wedging the Vitest worker.
 */
const QUEUES_A_RUNAWAY_PROMISE_CALLBACK = `const deadline = Date.now() + ${RUNAWAY_CAP_MS};
export function gradeIssuedToolCalls(trajectory, config) {
  Promise.resolve().then(function () { while (Date.now() < deadline) {} });
  return { name: "tool-calls-issued", kind: "code", passed: true, score: 1, evidence: "ok" };
}`;

beforeEach(() => { resetSandbox(); commandHistory.length = 0; });

const caseFor = (toolName = "dispatch_agent", agent = "code-reviewer") => ({ trajectory: { events: [{ type: "tool_call", data: { toolName, toolCallId: "tc", launchedAgentIds: [agent] } }] }, config: { requiredAgents: [agent] } });

async function terminal(line: string, mode: StudioMode = "local") {
  const action = runTerminalLine(line, "shell");
  if (!("action" in action) || action.action !== "vally-run") throw new Error(`Not a Vally action: ${line}`);
  const result = await runVallyCommand({ args: action.args, stdinFile: action.stdinFile, liveOptIn: action.liveOptIn, mode, root: SANDBOX_DIR });
  recordVallyExit(line, result.exitCode, result.started, result.redEvidence);
  return result;
}

const ROUTING = routingFiles(VALID_EVAL);
const GATE = "vally eval --suite pr-gate --executor mock --require-pass";
const GRADE_FIVE = "vally grade -e evals/comparisons/t4-models/eval.yaml --require-pass < evals/fixtures/five-tries.jsonl";
const ROUTING_EVAL = "contoso-reviewer-routing";

const trial = (evalName = ROUTING_EVAL, passed?: boolean) => ({
  type: "trial-result",
  evalName,
  ...(passed === undefined ? {} : { gradeResult: { passed } }),
});

function saveTrials(run: string, tries: readonly { type: string; evalName: string; gradeResult?: { passed?: boolean } }[]): void {
  writeWorkspaceFile(`vally-results/${run}/results.jsonl`, `${tries.map((row) => JSON.stringify(row)).join("\n")}\n`);
}

function writeValidWorkspace(): void {
  writeWorkspaceFile(GRADER_PATH, VALID_GRADER);
  writeWorkspaceFile(VALLY_PATH, VALID_VALLY);
  writeWorkspaceFile(EVAL_PATH, ROUTING.betterAgent);
}

describe("Lab 27 real Vally and honest Verify", () => {
  it("file presence alone cannot pass any runnable step", async () => {
    writeValidWorkspace();
    expect((await runVerify("lab27/graders", "local")).message).toMatch(/Run the command above first/);
    expect((await runVerify("lab27/eval-spec", "local")).message).toMatch(/run the eval with case 1 only/);
    expect((await runVerify("lab27/guard", "local")).message).toMatch(/Run.*pre-tool-guard/);
    expect((await runVerify("lab27/cost", "local")).message).toMatch(/Run.*eval-cost/);
    expect((await runVerify("lab27/compare", "local")).message).toMatch(/Run the command above, and wait for exit code 0/);
  });

  it("step 1's Verify says why a grade without verdicts counts for nothing, and asks for its own command after another step's grade", async () => {
    commandHistory.push({ line: GRADE_FIVE, mode: "shell", at: Date.now(), exitCode: 124, real: true });
    writeWorkspaceFile("vally-results/last-grade.txt", "Vally timed out after 120 s; retry with a smaller run.");
    expect(await runVerify("lab27/graders", "local")).toMatchObject({ pass: false, message: expect.stringMatching(/printed no verdicts.*run the command above again/) });

    commandHistory.push({ line: "vally grade -e evals/comparisons/t4-models/eval.yaml --output jsonl < evals/fixtures/recorded-live/t4-models/model-haiku/results.jsonl", mode: "shell", at: Date.now(), exitCode: 0, real: true });
    writeWorkspaceFile("vally-results/last-grade.txt", Array(15).fill("Score: 100.0% | PASSED (threshold: 100.0%)").join("\n"));
    expect(await runVerify("lab27/graders", "local")).toMatchObject({ pass: false, message: "Run the command above first, and wait for the exit code." });
  });

  it("converts Lab 27 Verify rejections into a failed result", async () => {
    mkdirSync(resolve(SANDBOX_DIR, "vally-results", "last-grade.txt"), { recursive: true });
    commandHistory.push({ line: GRADE_FIVE, mode: "shell", at: Date.now(), exitCode: 1, real: true });
    const result = await runVerify("lab27/graders", "local");
    expect(result).toEqual({ pass: false, message: "Lab 27 verification failed. Check the workspace files and try again." });
  });

  describe.each([
    ["on the learner's own machine", "local", ""],
    ["on a hosted site where every learner has a sandbox of their own", "hosted", "1"],
  ] as const)("%s", (_where, mode, ownGraders) => {
    beforeEach(() => { vi.stubEnv("LAB_STUDIO_OWN_GRADERS", ownGraders); });
    afterEach(() => vi.unstubAllEnvs());

    it("step 1: the five saved answers get their recorded verdicts, and an edited copy does not pass", async () => {
      const run = await terminal(GRADE_FIVE, mode);
      expect(run.exitCode).toBe(1);
      expect(run.blocks.every((block) => block.sim !== true)).toBe(true);
      expect(await runVerify("lab27/graders", mode)).toMatchObject({ pass: true, message: expect.stringMatching(/^2 answers passed and 3 failed/) });

      const tries = readWorkspaceFile("evals/fixtures/five-tries.jsonl").trim().split("\n");
      writeWorkspaceFile("evals/fixtures/five-tries.jsonl", `${tries[0]}\n`);
      await terminal(GRADE_FIVE, mode);
      expect(await runVerify("lab27/graders", mode)).toMatchObject({ pass: false, message: expect.stringMatching(/recorded/) });
    }, 240_000);

    it("step 2: the bad agent passes one case and fails two, and the better one passes both", async () => {
      writeValidWorkspace();
      for (const [spec, exitCode, redEvidence] of [[ROUTING.caseOneOnly, 0, undefined], [ROUTING.bothCases, 1, "failed-trial"], [ROUTING.betterAgent, 0, undefined]] as const) {
        writeWorkspaceFile(EVAL_PATH, spec);
        expect(await terminal(GATE, mode)).toMatchObject({ exitCode, redEvidence });
      }
      expect(readWorkspaceFile("vally-results/results.jsonl")).toContain('"type":"trial-result"');
      expect((await runVerify("lab27/eval-spec", mode)).pass).toBe(true);
    }, 240_000);

    it("step 2: neither an ungraded run nor a failed one without --require-pass counts for the better agent", async () => {
      writeValidWorkspace();
      for (const [spec, line, exitCode] of [
        [ROUTING.caseOneOnly, GATE, 0],
        [ROUTING.bothCases, GATE, 1],
        [ROUTING.bothCases, GATE.replace(" --require-pass", ""), 0],
        [ROUTING.betterAgent, "vally eval --suite pr-gate --executor mock --skip-grade", 0],
      ] as const) {
        writeWorkspaceFile(EVAL_PATH, spec);
        expect((await terminal(line, mode)).exitCode).toBe(exitCode);
      }
      expect(await runVerify("lab27/eval-spec", mode)).toMatchObject({ pass: false, message: expect.stringMatching(/with the better agent/) });
    }, 240_000);
  });

  it("step 2 still checks the learner's own files: a grader that always passes, a bad threshold and a renamed setting", async () => {
    writeValidWorkspace();
    for (const [run, verdicts] of [[true], [true, false], [true, true]].entries()) {
      writeWorkspaceFile(`vally-results/run-${run}/results.jsonl`, verdicts.map((passed) => `${JSON.stringify({ type: "trial-result", evalName: "contoso-reviewer-routing", gradeResult: { passed } })}\n`).join(""));
    }
    commandHistory.push({ line: GATE, mode: "shell", at: Date.now(), exitCode: 0, real: true });
    expect((await runVerify("lab27/eval-spec", "local")).pass).toBe(true);

    for (const [path, broken, reason] of [
      [GRADER_PATH, ALWAYS_PASS, /must fail/],
      [GRADER_PATH, REGRESSED_GRADER, /must pass/],
      [GRADER_PATH, WAITS_FOR_TOOL_RESULT, /must pass/],
      [GRADER_PATH, QUEUES_A_RUNAWAY_PROMISE_CALLBACK, /timed out/],
      [EVAL_PATH, ROUTING.betterAgent.replace("threshold: 1.0", "threshold: 0.5"), /threshold: 1\.0/],
      [EVAL_PATH, MALFORMED_CONFIG_EVAL, /valid JSON/],
      [VALLY_PATH, VALID_VALLY.replace("  RUN_DIR:", "  RUN_FOLDER:"), /RUN_DIR/],
    ] as const) {
      writeWorkspaceFile(path, broken);
      expect(await runVerify("lab27/eval-spec", "local")).toMatchObject({ pass: false, message: expect.stringMatching(reason) });
      writeValidWorkspace();
    }
  }, 60_000);

  it("step 2: mixed results files count only the routing eval's graded tries", async () => {
    writeValidWorkspace();
    commandHistory.push({ line: GATE, mode: "shell", at: Date.now(), exitCode: 0, real: true });
    saveTrials("case-one", [trial("another-eval"), trial(ROUTING_EVAL, true), { type: "run-info", evalName: ROUTING_EVAL }]);
    saveTrials("bad-agent", [trial("another-eval", true), trial(ROUTING_EVAL, true), trial(ROUTING_EVAL, false)]);
    saveTrials("better-agent", [trial(ROUTING_EVAL, true), trial("another-eval", false), trial(ROUTING_EVAL, true)]);
    saveTrials("only-another-eval", [trial("another-eval", true)]);

    expect(await runVerify("lab27/eval-spec", "local")).toMatchObject({ pass: true });
  });

  it("step 2: files with no routing tries or ungraded routing tries cannot satisfy a run", async () => {
    writeValidWorkspace();
    commandHistory.push({ line: GATE, mode: "shell", at: Date.now(), exitCode: 0, real: true });
    saveTrials("only-another-eval", [trial("another-eval", true)]);
    saveTrials("ungraded-routing", [trial(ROUTING_EVAL), trial("another-eval", true)]);
    saveTrials("no-verdict-routing", [{ ...trial(ROUTING_EVAL), gradeResult: {} }]);
    expect(await runVerify("lab27/eval-spec", "local")).toMatchObject({ pass: false, message: expect.stringMatching(/case 1 only/) });

    saveTrials("case-one", [trial("another-eval"), trial(ROUTING_EVAL, true)]);
    expect(await runVerify("lab27/eval-spec", "local")).toMatchObject({ pass: false, message: expect.stringMatching(/with both cases/) });

    saveTrials("ungraded-two", [trial(ROUTING_EVAL, true), trial(ROUTING_EVAL), trial("another-eval", true)]);
    expect(await runVerify("lab27/eval-spec", "local")).toMatchObject({ pass: false, message: expect.stringMatching(/with both cases/) });
  });

  it("real shipped guard and cost tools leave inspectable output", async () => {
    const hook = await runVallyCommand({ args: ["node", "evals/guards/hooks/pre-tool-guard.cjs"], stdinFile: "evals/fixtures/hook-payload-git-push.json", mode: "local", root: SANDBOX_DIR });
    expect(hook.exitCode).toBe(0);
    expect(hook.blocks.map((b) => b.text).join("\n")).toContain("deny");
    const cost = await runVallyCommand({ args: ["node", "evals/graders/eval-cost.cjs", "evals/fixtures/recorded-results.jsonl", "--max-aic", "2"], mode: "local", root: SANDBOX_DIR });
    expect(cost.exitCode).toBe(1);
    expect(cost.blocks.map((b) => b.text).join("\n")).toMatch(/2\.93 AIC.*FAIL/);
  });
});
describe("Lab 27 confined learner worker", () => {
  it("runs the shipped grader and refuses a host object or host Function escape", async () => {
    const code = `export function gradeIssuedToolCalls(trajectory, config) { let escaped = false; try { escaped = ({}).constructor.constructor("return typeof process")() !== "undefined"; } catch {} return { name: "tool-calls-issued", kind: "code", passed: !escaped && typeof process === "undefined" && typeof require === "undefined" && typeof WebSocket === "undefined", score: 1, evidence: String(typeof process) + ":" + String(typeof require) }; }`;
    const result = await runIssuedGraderCases(code, [caseFor()]);
    expect(result).toMatchObject({ ok: true, grades: [{ passed: true, evidence: "undefined:undefined" }] });
    expect(await runIssuedGraderCases(VALID_GRADER, [caseFor()])).toMatchObject({ ok: true, grades: [{ passed: true, score: 1 }] });
  });

  it("a promise rejection is contained in the worker and the parent remains alive", async () => {
    const code = `export function gradeIssuedToolCalls() { Promise.reject(new Error("worker rejection")); return {name:"tool-calls-issued",kind:"code",passed:true,score:1,evidence:"ok"}; }`;
    expect(await runIssuedGraderCases(code, [caseFor()])).toMatchObject({ ok: false, message: expect.stringContaining("worker rejection") });
    expect(await runIssuedGraderCases(VALID_GRADER, [caseFor()])).toMatchObject({ ok: true });
  });

  it("runaway synchronous and queued microtask loops time out without hanging the parent", async () => {
    const loop = `export function gradeIssuedToolCalls() { const end=Date.now()+12000; while(Date.now()<end) {} return {}; }`;
    const queued = `export function gradeIssuedToolCalls() { Promise.resolve().then(()=>{ const end=Date.now()+12000; while(Date.now()<end) {} }); return {}; }`;
    for (const code of [loop, queued]) {
      const start = Date.now();
      expect(await runIssuedGraderCases(code, [caseFor()])).toMatchObject({ ok: false, timedOut: true });
      expect(Date.now() - start).toBeLessThan(9000);
    }
  }, 20_000);

  it("does not expose process, require, filesystem, child process or socket APIs", async () => {
    for (const attempt of ["process.env", "require('node:fs').writeFileSync('/outside','x')", "require('node:child_process').execSync('node -v')", "require('node:net').connect(1,'127.0.0.1')"]) {
      const code = `export function gradeIssuedToolCalls() { ${attempt}; return {}; }`;
      expect(await runIssuedGraderCases(code, [caseFor()])).toMatchObject({ ok: false, message: expect.stringMatching(/not defined|denied/i) });
    }
  });
});

describe("Lab 27 Studio privacy", () => {
  it("contains no host paths, user names or personal agent names", () => {
    const names = [["Saz", "ed"], ["Vash", "er"], ["Kala", "din"], ["V", "in"], ["Khr", "iss"], ["Ho", "id"], ["Sig", "zil"], ["Way", "ne"], ["Ste", "ris"], ["Seba", "rial"], ["Nav", "ani"], ["Na", "le"], ["Tre", "ss"], ["Han", "dy"], ["Ya", "lb"]].map((parts) => new RegExp(`\\b${parts.join("")}\\b`));
    const user = new RegExp(["john", "hain"].join(""), "i");
    const paths = [new RegExp("Users" + "[\\\\/]", "i"), new RegExp("/" + "home" + "/", "i"), /(?<![A-Za-z0-9])[A-Za-z]:[\\/]/];
    for (const file of ["client/src/labs/lab27.tsx", "server/src/verify.ts", "server/src/vally-runner.ts", "server/src/sim-terminal.ts", "README.md"]) {
      const source = readFileSync(resolve(studio, file), "utf8");
      expect(source.split("\n").filter((line) => paths.some((p) => p.test(line)) || user.test(line) || names.some((p) => p.test(line)))).toEqual([]);
    }
  });
});
