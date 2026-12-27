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
import { runVallyCommand, type StudioMode } from "../src/vally-runner.js";
import { runIssuedGraderCases, runVerify } from "../src/verify.js";
import { SANDBOX_DIR } from "../src/sandbox.js";

const here = dirname(fileURLToPath(import.meta.url));
const studio = resolve(here, "../..");

const GRADER_PATH = ".github/evals/graders/tool-calls-issued.mjs";
const VALLY_PATH = ".vally.yaml";
const EVAL_PATH = "evals/hermetic/reviewer-routing/eval.yaml";
const RESULTS_PATH = "vally-results/2026-11-24T15-00-00Z/results.jsonl";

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

function writeValidWorkspace(): void {
  writeWorkspaceFile(GRADER_PATH, VALID_GRADER);
  writeWorkspaceFile(VALLY_PATH, VALID_VALLY);
  writeWorkspaceFile(EVAL_PATH, VALID_EVAL);
}

function stageMock(): void {
  const addition = `    agent_environment:
      files:
        - src: "../../../evals/fixtures/mock-reviewer-dispatch.json"
          dest: ".mock-executor/route-pr-diff-to-code-reviewer.json"
`;
  writeWorkspaceFile(EVAL_PATH, VALID_EVAL.replace("    tags:\n", addition + "    tags:\n"));
}

describe("Lab 27 real Vally and honest Verify", () => {
  it("file presence alone cannot pass any runnable step", async () => {
    writeValidWorkspace();
    expect((await runVerify("lab27/eval-spec", "local")).message).toMatch(/Check your eval file with `vally lint`/);
    expect((await runVerify("lab27/graders", "local")).message).toMatch(/do the practice in step 2/);
    expect((await runVerify("lab27/guard", "local")).message).toMatch(/Run.*pre-tool-guard/);
    expect((await runVerify("lab27/cost", "local")).message).toMatch(/Run.*eval-cost/);
    expect((await runVerify("lab27/compare", "local")).message).toMatch(/Run the practice above, and wait for exit code 0/);
  });

  it("hosted Verify refuses learner code even when a grader file exists", async () => {
    writeWorkspaceFile(GRADER_PATH, VALID_GRADER);
    expect(await runVerify("lab27/graders", "hosted")).toMatchObject({ pass: false, message: expect.stringMatching(/does not run a grader you wrote/) });
  });

  it("static config failures still give the next concrete fix", async () => {
    expect((await runVerify("lab27/eval-spec", "local")).message).toContain(".vally.yaml");
    writeWorkspaceFile(VALLY_PATH, VALID_VALLY.replace("  RUN_DIR:", "  RUN_FOLDER:"));
    expect((await runVerify("lab27/eval-spec", "local")).message).toContain("RUN_DIR");
    writeValidWorkspace();
    writeWorkspaceFile(EVAL_PATH, VALID_EVAL.replace("threshold: 1.0", "threshold: 1.5"));
    expect((await runVerify("lab27/eval-spec", "local")).message).toContain("threshold: 1.0");
  });

  it("converts Lab 27 Verify rejections into a failed result", async () => {
    writeValidWorkspace();
    mkdirSync(resolve(SANDBOX_DIR, "vally-results", "last-lint.txt"), { recursive: true });
    commandHistory.push({ line: `vally lint -e ${EVAL_PATH} --strict`, mode: "shell", at: Date.now(), exitCode: 0, real: true });
    const result = await runVerify("lab27/eval-spec", "local");
    expect(result).toEqual({ pass: false, message: "Lab 27 verification failed. Check the workspace files and try again." });
  });

  describe.each([
    ["on the learner's own machine", "local", ""],
    ["on a hosted site where every learner has a sandbox of their own", "hosted", "1"],
  ] as const)("%s", (_where, mode, ownGraders) => {
    beforeEach(() => { vi.stubEnv("LAB_STUDIO_OWN_GRADERS", ownGraders); });
    afterEach(() => vi.unstubAllEnvs());

    it("real strict lint is red then green, and a real learner mock is red then green", async () => {
      writeValidWorkspace();
      writeWorkspaceFile(EVAL_PATH, VALID_EVAL.replace("threshold: 1.0", "threshold: 1.5"));
      const bad = await terminal(`vally lint -e ${EVAL_PATH} --strict`, mode);
      expect(bad.exitCode).toBe(1);
      expect(bad.redEvidence).toBe("threshold");
      expect(bad.blocks.every((b) => b.sim !== true)).toBe(true);
      expect(bad.blocks.map((b) => b.text).join("\n")).toMatch(/scoring-threshold-range|threshold/);
      writeWorkspaceFile(EVAL_PATH, VALID_EVAL);
      const lint = await terminal(`vally lint -e ${EVAL_PATH} --strict`, mode);
      expect(lint.exitCode).toBe(0);
      const red = await terminal("vally eval --suite pr-gate --executor mock --require-pass", mode);
      expect(red.exitCode).toBe(1);
      expect(red.redEvidence).toBe("failed-trial");
      expect(readWorkspaceFile("vally-results/results.jsonl")).toContain('"type":"trial-result"');
      expect((await runVerify("lab27/eval-spec", mode)).message).toMatch(/Your last run failed/);
      stageMock();
      const green = await terminal("vally eval --suite pr-gate --executor mock --require-pass", mode);
      expect(green.exitCode).toBe(0);
      expect((await runVerify("lab27/eval-spec", mode)).pass).toBe(true);
      expect((await terminal("vally eval --suite pr-gate --executor mock --skip-grade", mode)).exitCode).toBe(0);
      expect(await runVerify("lab27/eval-spec", mode)).toMatchObject({ pass: false, message: expect.stringMatching(/was not graded/) });
    }, 90_000);

    it("real grade history and a confined learner grader both have to pass", async () => {
      writeValidWorkspace();
      await terminal("vally eval --suite pr-gate --executor mock", mode);
      await terminal(`vally grade -e ${EVAL_PATH} --workspace . < vally-results/results.jsonl`, mode);
      expect((await runVerify("lab27/graders", mode)).pass).toBe(true);
      writeWorkspaceFile(GRADER_PATH, ALWAYS_PASS);
      expect((await runVerify("lab27/graders", mode)).message).toMatch(/must fail/);
    }, 90_000);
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
