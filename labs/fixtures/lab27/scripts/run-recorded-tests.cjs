"use strict";

/*
 * run-recorded-tests.cjs: do the unit tests that the agents wrote compile and pass?
 *
 * The outcome grader reads test names. This script goes one step further: it takes
 * the C# out of every saved write-details-xunit-tests answer, compiles it in a copy
 * of the repository's own test project and runs it against the real controller.
 *
 * Usage (from labs/fixtures/lab27; takes a few minutes and makes no model call):
 *   node scripts/run-recorded-tests.cjs            print the results
 *   node scripts/run-recorded-tests.cjs --write    also save them to evals/fixtures/recorded-live/ran-tests.json
 *
 * Needs the .NET 8 SDK or newer. It compiles and runs code that a model wrote: read the answers
 * first, or run it in a container or a Codespace.
 */

const { spawnSync } = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const LIVE = path.resolve(__dirname, "../evals/fixtures/recorded-live");
const DOTNET = path.resolve(__dirname, "../../../../dotnet");
const STIMULUS = "write-details-xunit-tests";
const VARIANTS = ["t4-models/model-haiku", "t4-models/model-sonnet", "t6-skill/skill-baseline", "t6-skill/skill-with-dotnet-testing"];

/** The fenced code blocks of an answer that hold tests. */
function testCode(answer) {
  return Array.from(answer.matchAll(/```[^\n]*\n([\s\S]*?)```/g), function (m) { return m[1]; })
    .filter(function (block) { return /\[\s*(?:Fact|Theory)\b/.test(block); }).join("\n");
}

function savedAnswers() {
  return VARIANTS.flatMap(function (dir) {
    return fs.readFileSync(path.join(LIVE, dir, "results.jsonl"), "utf8").split(/\r?\n/).filter(Boolean)
      .map(function (line) { return JSON.parse(line); })
      .filter(function (row) { return row.stimulus === STIMULUS; })
      .map(function (row) {
        const code = testCode(row.trajectory.output);
        return { variant: row.variant, trial: row.trialIndex + 1, code, sha256: crypto.createHash("sha256").update(code).digest("hex") };
      });
  });
}

/** The repository's test project, with absolute references, so that it builds from anywhere. */
function writeProject(dir) {
  const source = path.join(DOTNET, "ContosoUniversity.Tests");
  const project = fs.readFileSync(path.join(source, "ContosoUniversity.Tests.csproj"), "utf8")
    .replace(/ProjectReference Include="([^"]+)"/g, function (_, file) { return 'ProjectReference Include="' + path.resolve(source, file.replace(/\\/g, "/")) + '"'; });
  fs.writeFileSync(path.join(dir, "Answer.csproj"), project);
}

function runAnswer(dir, answer) {
  // The marker proves that these results come from this answer and not from an earlier build.
  const marker = "Marker_" + answer.sha256.slice(0, 12);
  fs.writeFileSync(path.join(dir, "Answer.cs"), answer.code + "\npublic class " + marker + " { [Xunit.Fact] public void Ran() { } }\n");
  const report = path.join(dir, "report.trx");
  fs.rmSync(report, { force: true });
  const run = spawnSync("dotnet", ["test", path.join(dir, "Answer.csproj"), "--nologo", "--results-directory", dir, "--logger", "trx;LogFileName=report.trx"],
    { encoding: "utf8", env: Object.assign({ DOTNET_CLI_TELEMETRY_OPTOUT: "1", DOTNET_CLI_UI_LANGUAGE: "en" }, process.env), maxBuffer: 1 << 26 });
  if (run.error) throw new Error("dotnet did not start: " + run.error.message + ". Install the .NET 8 SDK.");
  const base = { variant: answer.variant, trial: answer.trial, sha256: answer.sha256 };
  const error = /Answer\.cs\(\d+,\d+\): error (CS\d+: [^\r\n[]+)/.exec(run.stdout);
  if (error) return Object.assign(base, { compiles: false, error: error[1].trim() });
  const trx = fs.existsSync(report) ? fs.readFileSync(report, "utf8") : "";
  if (!trx.includes(marker)) throw new Error("no results for " + answer.variant + " trial " + answer.trial + ":\n" + run.stdout.slice(-2000));
  const count = function (outcome) { return (trx.match(new RegExp('<UnitTestResult [^>]*outcome="' + outcome + '"', "g")) || []).length; };
  return Object.assign(base, { compiles: true, passed: count("Passed") - 1, failed: count("Failed") });
}

function main() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lab27-tests-"));
  try {
    writeProject(dir);
    const answers = savedAnswers().map(function (answer) {
      const result = runAnswer(dir, answer);
      console.log((result.variant + " trial " + result.trial).padEnd(36) +
        (result.compiles ? result.passed + " passed, " + result.failed + " failed" : "does not compile: " + result.error));
      return result;
    });
    if (process.argv.includes("--write")) fs.writeFileSync(path.join(LIVE, "ran-tests.json"), JSON.stringify({ stimulus: STIMULUS, answers }, null, 2) + "\n");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

module.exports = { savedAnswers, testCode };
if (require.main === module) main();
