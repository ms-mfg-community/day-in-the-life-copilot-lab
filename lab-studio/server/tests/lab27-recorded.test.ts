import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeEach, beforeAll, describe, expect, it, vi } from "vitest";
import { resetSandbox, SANDBOX_DIR, writeWorkspaceFile } from "../src/sandbox.js";
import { runVallyCommand } from "../src/vally-runner.js";

/**
 * Lab 27 shows visitors without a workspace what the real tools printed, under the label "recorded". Every command runs again
 * here, through the runner that a learner's terminal uses, and has to print the same. No model is called and no credits are used.
 */

const here = dirname(fileURLToPath(import.meta.url));
const client = resolve(here, "../../client/src/labs");
const recording = resolve(here, "../../../labs/fixtures/lab27/evals/fixtures/recorded-live/t4-models/model-haiku/results.jsonl");
const fiveTries = resolve(here, "../template/evals/fixtures/five-tries.jsonl");

interface Run { id: string; right: 0 | 1; output: string }
interface Recorded {
  TEST_NAMES: readonly (readonly string[])[];
  FIVE_ANSWERS: readonly Run[];
  ROUTING_RUNS: readonly Run[];
  GUARD_RUNS: readonly Run[];
  COST_RUNS: readonly Run[];
}
interface Files { caseOneOnly: string; bothCases: string; betterAgent: string }

let recorded: Recorded;
let files: Files;

/** The body of `const NAME = \`...\`;` in lab27.tsx: exactly what a FileCard writes. */
function shipped(name: string): string {
  const source = readFileSync(resolve(client, "lab27.tsx"), "utf8");
  const match = new RegExp(`const ${name} = \`((?:[^\`\\\\]|\\\\.)*)\`;`).exec(source);
  if (!match) throw new Error(`no template-literal const ${name}`);
  return (match[1] ?? "").replace(/\r\n/g, "\n");
}

beforeAll(async () => {
  recorded = await vi.importActual<Recorded>(resolve(client, "sims/lab27/recorded-runs.tsx"));
  const { routingFiles } = await vi.importActual<{ routingFiles: (spec: string) => Files }>(resolve(client, "sims/lab27/routing-files.ts"));
  files = routingFiles(shipped("REVIEWER_ROUTING_EVAL_YAML"));
});

beforeEach(() => resetSandbox());

/** The run's folder and id differ every time, and Windows writes paths with a backslash. */
const comparable = (text: string): string =>
  text.replace(/<workspace>[^\s()]*/g, (path) => path.replace(/\\/g, "/")).replace(/\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z/g, "<time>").replace(/^Run ID {2}\S+$/gm, "Run ID  <id>");

/** Run the command that opens a recording (its "$ " line) and return what the terminal shows for it. */
async function again(output: string): Promise<string> {
  const line = output.slice(2, output.indexOf("\n"));
  const [command = "", stdinFile] = line.split(" < ");
  const tokens = command.split(" ");
  const args = tokens[0] === "vally" ? tokens.slice(1) : tokens;
  const result = await runVallyCommand({ args, stdinFile, mode: "local", root: SANDBOX_DIR });
  return comparable([`$ ${line}`, ...result.blocks.map((block) => block.text)].join("\n"));
}

const trials = (file: string): { stimulus: string; trajectory: { events: { type: string; data?: { content?: string } }[] }; gradeResult: { passed: boolean } }[] =>
  readFileSync(file, "utf8").trim().split(/\r?\n/).map((line) => JSON.parse(line));

describe("the five saved answers are the recorded ones", () => {
  it("fiveTries.isExactlyTheUnitTestTriesOfTheRecording", () => {
    const wanted = readFileSync(recording, "utf8").split(/\r?\n/).filter((line) => line.includes('"stimulus":"write-details-xunit-tests"'));

    expect(wanted).toHaveLength(5);
    expect(readFileSync(fiveTries, "utf8").trim().split(/\r?\n/)).toEqual(wanted);
  });

  it("testNames.areTheTestMethodsInEachAnswer", () => {
    const inAnswer = trials(fiveTries).map(({ trajectory }) => {
      const text = trajectory.events.filter((event) => event.type === "assistant_message").map((event) => event.data?.content ?? "").join("\n");
      return [...text.matchAll(/public\s+(?:async\s+)?(?:Task|void)\s+(\w+)\s*\(/g)].map((match) => match[1]);
    });

    expect(recorded.TEST_NAMES).toEqual(inAnswer);
  });

  it("questions.haveTheVerdictOfTheRecordingAsTheirRightAnswer", () => {
    expect(recorded.FIVE_ANSWERS.map((run) => run.right === 0)).toEqual(trials(fiveTries).map((trial) => trial.gradeResult.passed));
  });
});

describe("every recording is what the real tool prints today", () => {
  it("step1.vallyGradesTheFiveAnswersTheSameWay", async () => {
    const whole = recorded.FIVE_ANSWERS.map((run) => run.output).join("\n");

    expect(await again(whole)).toBe(comparable(whole));
  }, 240_000);

  it("step2.theBadAgentPassesOneCaseFailsTwoAndTheBetterOnePasses", async () => {
    writeWorkspaceFile(".github/evals/graders/tool-calls-issued.mjs", shipped("ISSUED_GRADER_MJS"));
    writeWorkspaceFile(".vally.yaml", shipped("VALLY_CONFIG_YAML"));
    for (const [index, version] of [files.caseOneOnly, files.bothCases, files.betterAgent].entries()) {
      const { id, output } = recorded.ROUTING_RUNS[index]!;
      writeWorkspaceFile("evals/hermetic/reviewer-routing/eval.yaml", version);

      expect(await again(output), id).toBe(comparable(output));
    }
  }, 240_000);

  it("step3.theGraderWantsProofTheGuardGivesItAndMissesTheOtherSpelling", async () => {
    for (const { id, output } of recorded.GUARD_RUNS) expect(await again(output), id).toBe(comparable(output));
  }, 60_000);

  it("step4.theBudgetCheckPassesAtFiveAndFailsAtTwo", async () => {
    for (const { id, output } of recorded.COST_RUNS) expect(await again(output), id).toBe(comparable(output));
  }, 60_000);
});
