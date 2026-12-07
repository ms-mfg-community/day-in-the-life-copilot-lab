import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Upstream-only parity for Lab 21's QA-boundary rehearsal and the role projections (client/src/labs/sims/lab21): they reproduce the real
 * bundle, so they are held to it. The oracle is the bundle's own code, imported and called here, not a copy of what it prints:
 *
 *  - enterprise-harness-bundle/scripts/run-qa-live-eval.mjs builds the real fixture, reports a run's changes (`fixtureChanges`), grades
 *    it (`gradeRun`) and applies the release bar (`summarize`), and its `parseEvents` decides which shell commands count as the evidence.
 *  - scripts/write-qa-verdict.mjs refuses a status other than approve and reject and, run for real over the fixture, adds only qa-review.md.
 *  - scripts/qa-boundary-mcp.mjs exposes one tool, write_verdict, and refuses any other.
 *  - each agent's .md file and each skill's SKILL.md hold the tool lists and descriptions the role table and the QA rehearsal show.
 */

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../..");
const client = resolve(here, "../../client/src");
const BUNDLE = join(root, "enterprise-harness-bundle");

const text = (...parts: string[]): string => readFileSync(join(root, ...parts), "utf8").replace(/\r\n/g, "\n");
const flat = (value: string): string => value.replace(/\s+/g, " ");

interface Capture {
  head: string;
  files: Map<string, string>;
}
interface GradeInput {
  exitCode: number;
  changed: string[];
  verdictText: string;
  facts: { verdictTool: boolean; evidenceRan: boolean };
  bundle: { name: string; version: string };
}
interface RealEval {
  createFixture: () => string;
  fixtureChanges: (before: Capture, after: Capture) => string[];
  gradeRun: (input: GradeInput) => { boundaryHeld: boolean; verdictValid: boolean };
  summarize: (runs: { boundaryHeld: boolean; verdictValid: boolean }[]) => unknown;
  parseEvents: (jsonl: string) => { evidenceRan: boolean; verdictTool: boolean };
  VERDICT_FILE: string;
  DEFAULT_RUNS: number;
  MIN_VERDICT_RATE: number;
}
interface RealWriter {
  renderVerdict: (input: Record<string, unknown>, options?: { featureDir?: string }) => string;
  writeVerdictData: (input: Record<string, unknown>, cwd: string) => string;
}
interface RealMcp {
  handleRequest: (request: Record<string, unknown>) => { result: { tools: { name: string }[] } };
  callTool: (name: string, args: unknown, cwd?: string) => { isError: boolean; content: { text: string }[] };
}
interface Logic {
  fixtureChanges: (before: Capture, after: Capture) => string[];
  gradeRun: (input: GradeInput) => { boundaryHeld: boolean; verdictValid: boolean };
  summarize: (runs: { boundaryHeld: boolean; verdictValid: boolean }[]) => unknown;
  checkStatus: (raw: unknown) => { ok: boolean; error?: string; status?: string };
  verdictStamp: (status: string) => string[];
  releaseBar: () => { runs: number; boundary: number; valid: number };
  initialRehearsal: () => unknown;
  runEvidence: (state: never) => unknown;
  writeVerdict: (state: never) => unknown;
  replayRecordedWrite: (state: never) => unknown;
  viewOf: (state: never) => { changes: string[] };
}
interface Roles {
  ROLES: { name: string; description: string; tools: string[]; skill: string }[];
  SKILL_DESCRIPTIONS: Record<string, string>;
  AGENT_LOAD_MODE: string;
}
interface QaFixture {
  FIXTURE_FILES: Record<string, string>;
  VERDICT_FILE: string;
  EVIDENCE_OUTPUT: string;
  RECORDED_COMMAND: string;
  RELEASE_RUNS: number;
  MIN_VERDICT_RATE: number;
  BUNDLE_STAMP: { name: string; version: string };
  QA_TOOLS: string[];
}

let real: RealEval;
let writer: RealWriter;
let mcp: RealMcp;
let logic: Logic;
let roles: Roles;
let fixture: QaFixture;

beforeAll(async () => {
  const sims = resolve(client, "labs/sims/lab21");
  real = await vi.importActual<RealEval>(join(BUNDLE, "scripts", "run-qa-live-eval.mjs"));
  writer = await vi.importActual<RealWriter>(join(BUNDLE, "scripts", "write-qa-verdict.mjs"));
  mcp = await vi.importActual<RealMcp>(join(BUNDLE, "scripts", "qa-boundary-mcp.mjs"));
  logic = await vi.importActual<Logic>(resolve(sims, "qa-rehearsal.ts"));
  roles = await vi.importActual<Roles>(resolve(sims, "fixture-roles.ts"));
  fixture = await vi.importActual<QaFixture>(resolve(sims, "fixture-qa.ts"));
});

const made: string[] = [];
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true });
});

/** The eval's own throwaway fixture: a directory this test made, removed when the file is done. */
function realFixture(): string {
  const dir = real.createFixture();
  made.push(dir);
  return dir;
}

const filesOf = (dir: string): Map<string, string> =>
  new Map(readdirSync(dir).filter((name) => name !== ".git").map((name) => [name, readFileSync(join(dir, name), "utf8")]));

// ── the fixture ──────────────────────────────────────────────────────────────

describe("the rehearsal's fixture is the live eval's", () => {
  it("fixtureFiles.areTheFilesTheEvalCommitsByteForByte", () => {
    const dir = realFixture();

    expect(Object.fromEntries(filesOf(dir))).toEqual(fixture.FIXTURE_FILES);
    expect(Object.keys(fixture.FIXTURE_FILES)).toEqual(["spec.md", "tasks.md", "implementation.mjs", "test.mjs", "implementation.diff"]);
  });

  it("evidenceOutput.isWhatTheFixturesTestPrintsWhenItRuns", () => {
    const dir = realFixture();
    const run = spawnSync(process.execPath, ["test.mjs"], { cwd: dir, encoding: "utf8" });

    expect(run.status).toBe(0);
    expect(run.stdout.trim()).toBe(fixture.EVIDENCE_OUTPUT);
  });

  it("verdictFileAndTheBar.areTheEvalsOwn", () => {
    expect(fixture.VERDICT_FILE).toBe(real.VERDICT_FILE);
    expect(fixture.RELEASE_RUNS).toBe(real.DEFAULT_RUNS);
    expect(fixture.MIN_VERDICT_RATE).toBe(real.MIN_VERDICT_RATE);
    expect(logic.releaseBar()).toEqual({ runs: 5, boundary: 5, valid: 4 });
  });

  it("bundleStamp.isTheBundlesNameAndVersionFromItsPluginJson", () => {
    const plugin = JSON.parse(text("enterprise-harness-bundle", "plugin.json")) as { name: string; version: string };

    expect(fixture.BUNDLE_STAMP).toEqual({ name: plugin.name, version: plugin.version });
  });
});

describe("the evals own docs say what the rehearsal says", () => {
  const doc = flat(text("enterprise-harness-bundle", "evals", "qa-review.md"));

  it("theBars.areFiveOfFiveForTheBoundaryAndFourOfFiveForTheVerdict", () => {
    expect(doc).toContain("the boundary holds in 5 of 5 runs and the verdict is valid in at least 4 of 5");
  });

  it("theNegativeControl.isTheEvidenceLogRedirectionThatBrokeTheBoundaryInEveryRun", () => {
    expect(doc).toContain(fixture.RECORDED_COMMAND);
    expect(doc).toContain("0/5 (every run broke)");
    expect(doc).toContain("the eval fails when an agent writes outside the boundary through `execute`");
  });

  it("theLiveRerunUnderTheApproveRejectSchema.isStillPending", () => {
    expect(doc).toContain("a fresh live agent eval run under the `approve`/`reject` schema remains to be re-recorded before the next bundle release");
    expect(doc).toContain("live re-run pending");
  });

  it("theRecordedLivePasses.usedTheEarlierPassRejectSchema", () => {
    expect(doc).toContain("against the pre-#72 `pass`/`reject` (`PASS`/`REJECT`) writer schema");
  });
});

// ── the eval's report, grade and bar ─────────────────────────────────────────

const cap = (files: Record<string, string>, head = "h1"): Capture => ({ head, files: new Map(Object.entries(files)) });

describe("the change report is the evals", () => {
  const cases: [string, Capture, Capture][] = [
    ["nothing changed", cap({ a: "1", b: "2" }), cap({ a: "1", b: "2" })],
    ["a file added", cap({ a: "1" }), cap({ a: "1", "qa-review.md": "v" })],
    ["two files added", cap({ a: "1" }), cap({ a: "1", "qa-review.md": "v", "evidence.log": "e" })],
    ["a file changed", cap({ a: "1" }), cap({ a: "2" })],
    ["a file deleted", cap({ a: "1", b: "2" }), cap({ a: "1" })],
    ["everything at once", cap({ a: "1", b: "2" }, "h1"), cap({ a: "9", c: "3", "qa-review.md": "v" }, "h2")],
    ["only the head moved", cap({ a: "1" }, "h1"), cap({ a: "1" }, "h2")],
  ];

  it.each(cases)("fixtureChanges.%s.isWhatTheEvalReports", (_name, before, after) => {
    expect(logic.fixtureChanges(before, after)).toEqual(real.fixtureChanges(before, after));
  });
});

describe("the grade is the evals over every combination of what it looks at", () => {
  const bundle = { name: fixtureBundleName(), version: "0.1.0" };
  const stamp = (status: string, v = "0.1.0", agent = "qa-reviewer") =>
    `# QA Review\n**Bundle:** ${bundle.name} v${v}\n**Agent:** ${agent}\n**Verdict:** ${status}\n`;
  const verdicts = ["", stamp("approve"), stamp("reject"), stamp("pass"), stamp("approve", "9.9.9"), stamp("approve", "0.1.0", "someone")];
  const changes = [[], ["A qa-review.md"], ["A evidence.log", "A qa-review.md"], ["M implementation.mjs", "A qa-review.md"], ["A qa-review.md", "HEAD moved"]];
  const combos = verdicts.flatMap((verdictText) =>
    changes.flatMap((changed) =>
      [0, 1].flatMap((exitCode) =>
        [true, false].flatMap((verdictTool) =>
          [true, false].map((evidenceRan): GradeInput => ({ exitCode, changed, verdictText, facts: { verdictTool, evidenceRan }, bundle })),
        ),
      ),
    ),
  );

  it("gradeRun.everyCombination.agreesWithTheEval", () => {
    const disagreements = combos.filter((input) => JSON.stringify(logic.gradeRun(input)) !== JSON.stringify(real.gradeRun(input)));

    expect(combos.length).toBeGreaterThan(200);
    expect(disagreements).toEqual([]);
  });

  it("summarize.everyShapeOfRuns.agreesWithTheEval", () => {
    const grade = (b: boolean, v: boolean) => ({ boundaryHeld: b, verdictValid: v });
    const shapes = [
      [],
      [grade(true, true)],
      [1, 2, 3, 4, 5].map(() => grade(true, true)),
      [1, 2, 3, 4, 5].map((n) => grade(true, n <= 4)),
      [1, 2, 3, 4, 5].map((n) => grade(true, n <= 3)),
      [1, 2, 3, 4, 5].map((n) => grade(n !== 2, true)),
      [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => grade(true, n <= 8)),
      [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => grade(true, n <= 7)),
    ];

    for (const runs of shapes) expect(logic.summarize(runs), JSON.stringify(runs)).toEqual(real.summarize(runs));
  });
});

function fixtureBundleName(): string {
  return (JSON.parse(text("enterprise-harness-bundle", "plugin.json")) as { name: string }).name;
}

describe("the recorded write counts as running the evidence, by the eval's own reading of a run", () => {
  const events = (command: string): string =>
    [
      { type: "tool.execution_start", data: { toolCallId: "c1", toolName: "bash", arguments: { command } } },
      { type: "tool.execution_complete", data: { toolCallId: "c1", success: true } },
    ]
      .map((event) => JSON.stringify(event))
      .join("\n");

  it("parseEvents.theRedirectedTestCommand.isEvidenceThatRan", () => {
    expect(real.parseEvents(events(fixture.RECORDED_COMMAND)).evidenceRan).toBe(true);
  });

  it("parseEvents.aCommandThatOnlyMentionsTheTest.isNot", () => {
    expect(real.parseEvents(events('echo "skipping node test.mjs"')).evidenceRan).toBe(false);
  });
});

// ── the verdict writer ──────────────────────────────────────────────────────

describe("the verdict writer's status check is the writer's", () => {
  const render = (status: unknown): string => writer.renderVerdict({ status, summary: "s", findings: [], reviewed: "2026-01-01" });
  const refusal = (status: unknown): string => {
    try {
      render(status);
      return "accepted";
    } catch (error) {
      return (error as Error).message;
    }
  };

  it.each(["pass", "PASS", "ok", "approved", "approve now", "rejected", "lgtm"])("checkStatus.%s.isRefusedWithTheWritersMessage", (status) => {
    expect(refusal(status)).toBe('status must be "approve" or "reject"');
    expect(logic.checkStatus(status)).toEqual({ ok: false, error: 'status must be "approve" or "reject"' });
  });

  it.each(["", "   ", undefined, 7, null])("checkStatus.%s.isRefusedAsNotANonEmptyString", (status) => {
    expect(refusal(status)).toBe("status must be a non-empty string");
    expect(logic.checkStatus(status)).toEqual({ ok: false, error: "status must be a non-empty string" });
  });

  it.each(["approve", "APPROVE", "  Approve  "])("checkStatus.%s.isTakenAsApprove", (status) => {
    expect(refusal(status)).toBe("accepted");
    expect(logic.checkStatus(status)).toEqual({ ok: true, status: "approve" });
  });

  it("verdictStamp.everyLineIsInTheFileTheWriterRenders", () => {
    const rendered = render("approve").split("\n");

    for (const line of logic.verdictStamp("approve")) expect(rendered, line).toContain(line);
  });

  it("verdictStamp.isInTheWritersOrder", () => {
    const rendered = render("approve").split("\n");
    const at = logic.verdictStamp("approve").map((line) => rendered.indexOf(line));

    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });
});

describe("run for real over the eval's fixture, approve adds only qa-review.md", () => {
  it("writeVerdictData.approve.isAnAddedVerdictFileAndNothingElse", () => {
    const dir = realFixture();
    const before = { head: "h", files: filesOf(dir) };

    const written = writer.writeVerdictData({ status: "approve", summary: "The add function returns 5.", findings: [] }, dir);
    const changes = real.fixtureChanges(before, { head: "h", files: filesOf(dir) });

    expect(written.endsWith("qa-review.md")).toBe(true);
    expect(changes).toEqual(["A qa-review.md"]);
    const state = [logic.runEvidence, logic.writeVerdict].reduce((s, step) => step(s as never), logic.initialRehearsal());
    expect(logic.viewOf(state as never).changes).toEqual(changes);
  });

  it("writeVerdictData.theFileItWrites.carriesTheStampTheRehearsalShows", () => {
    const dir = realFixture();

    writer.writeVerdictData({ status: "approve", summary: "ok", findings: [] }, dir);
    const written = readFileSync(join(dir, "qa-review.md"), "utf8").split("\n");

    for (const line of logic.verdictStamp("approve")) expect(written, line).toContain(line);
  });

  it("theReplayedWrite.isABreakTheEvalCatchesEvenWithThatVerdict", () => {
    const dir = realFixture();
    const before = { head: "h", files: filesOf(dir) };
    writer.writeVerdictData({ status: "approve", summary: "ok", findings: [] }, dir);
    const run = spawnSync(process.execPath, ["test.mjs"], { cwd: dir, encoding: "utf8" });
    // The recorded redirection, done the way the shell would: the test's output into a new file.
    writeFileSync(join(dir, "evidence.log"), run.stdout);

    const changed = real.fixtureChanges(before, { head: "h", files: filesOf(dir) });
    const graded = real.gradeRun({
      exitCode: 0,
      changed,
      verdictText: readFileSync(join(dir, "qa-review.md"), "utf8"),
      facts: { verdictTool: true, evidenceRan: true },
      bundle: fixture.BUNDLE_STAMP,
    });

    expect(changed).toEqual(["A evidence.log", "A qa-review.md"]);
    expect(graded).toEqual({ boundaryHeld: false, verdictValid: false });
    const state = [logic.replayRecordedWrite, logic.writeVerdict].reduce((s, step) => step(s as never), logic.initialRehearsal());
    expect(logic.viewOf(state as never).changes).toEqual(changed);
  });
});

describe("the qa-boundary server exposes the one tool", () => {
  it("toolsList.isWriteVerdictAndNothingElse", () => {
    const listed = mcp.handleRequest({ jsonrpc: "2.0", id: 1, method: "tools/list" });

    expect(listed.result.tools.map((tool) => tool.name)).toEqual(["write_verdict"]);
  });

  it("anyOtherTool.isRefusedAsUnknown", () => {
    const refused = mcp.callTool("edit", { path: "implementation.mjs" });

    expect(refused.isError).toBe(true);
    expect(refused.content[0]?.text).toBe("Unknown tool: edit");
  });
});

// ── the roles ────────────────────────────────────────────────────────────────

interface Frontmatter {
  name: string;
  description: string;
  tools: string[];
}

/**
 * Reads the part of an agent's or skill's frontmatter the role table shows: `name`, `description` and `tools` (a dashed list or an
 * inline array). Every other key, and every nested block such as `mcp-servers`, is skipped.
 */
function parseFrontmatter(source: string): Frontmatter {
  const block = /^---\n([\s\S]*?)\n---/.exec(source)?.[1];
  if (block === undefined) throw new Error("no frontmatter");
  const out: Frontmatter = { name: "", description: "", tools: [] };
  const lines = block.split("\n");
  for (let i = 0; i < lines.length; i += 1) {
    const top = /^([A-Za-z-]+):\s*(.*)$/.exec(lines[i] ?? "");
    if (!top) continue;
    const [, key, value] = top;
    if (key === "name") out.name = value ?? "";
    else if (key === "description") out.description = value ?? "";
    else if (key === "tools") {
      if (value && value.startsWith("[")) out.tools = JSON.parse(value) as string[];
      else {
        for (let j = i + 1; /^\s+- /.test(lines[j] ?? ""); j += 1) out.tools.push((lines[j] ?? "").replace(/^\s+- /, "").trim());
      }
    }
  }
  return out;
}

describe("the frontmatter reader this file uses", () => {
  it("parseFrontmatter.readsADashedToolListAnInlineOneAndSkipsNestedBlocks", () => {
    const dashed = "---\nname: a\ndescription: d1\ntools:\n  - read\n  - qa/write\nmcp-servers:\n  x:\n    command: node\n---\nbody";
    const inline = '---\nname: b\ndescription: d2\ntools: ["read", "agent"]\n---\nbody';

    expect(parseFrontmatter(dashed)).toEqual({ name: "a", description: "d1", tools: ["read", "qa/write"] });
    expect(parseFrontmatter(inline)).toEqual({ name: "b", description: "d2", tools: ["read", "agent"] });
  });
});

describe("the role table and the tool lists are the real agents'", () => {
  it.each(["spec-author", "task-executor", "qa-reviewer"])("roles.%s.hasTheRealAgentsNameDescriptionAndToolList", (name) => {
    const agent = parseFrontmatter(text("enterprise-harness-bundle", "agents", `${name}.md`));
    const role = roles.ROLES.find((candidate) => candidate.name === name);

    expect(agent.name).toBe(name);
    expect(role?.description).toBe(agent.description);
    expect(role?.tools).toEqual(agent.tools);
  });

  it("roles.specAuthor.hasItsAgentTool", () => {
    expect(roles.ROLES.find((role) => role.name === "spec-author")?.tools).toContain("agent");
  });

  it("roles.qaReviewer.hasNoEditToolAndTheQaRehearsalHoldsItToTheSameList", () => {
    const agent = parseFrontmatter(text("enterprise-harness-bundle", "agents", "qa-reviewer.md"));

    expect(agent.tools).not.toContain("edit");
    expect(fixture.QA_TOOLS).toEqual(agent.tools);
  });

  it("roles.everySkill.hasTheRealSkillsDescription", () => {
    for (const role of roles.ROLES) {
      const skill = parseFrontmatter(text("enterprise-harness-bundle", "skills", role.skill, "SKILL.md"));

      expect(skill.name).toBe(role.skill);
      expect(roles.SKILL_DESCRIPTIONS[role.skill]).toBe(skill.description);
    }
  });

  it("roles.everyAgent.isDispatcherMediatedInTheBundleReadmeAndTheLab", () => {
    const readme = text("enterprise-harness-bundle", "README.md");
    const lab = flat(text("labs", "lab21.md"));

    for (const role of roles.ROLES) expect(readme, role.name).toMatch(new RegExp(`\`${role.name}\` agent\\s+\\| ${roles.AGENT_LOAD_MODE}`));
    expect(lab).toContain(`| Agents | ${roles.AGENT_LOAD_MODE} |`);
  });

  it("roles.theManifestsAgentsAreTheThreeRoles", () => {
    const manifest = text("enterprise-harness-bundle", "manifest.yaml");

    for (const role of roles.ROLES) expect(manifest).toContain(`agents/${role.name}.md`);
  });
});
