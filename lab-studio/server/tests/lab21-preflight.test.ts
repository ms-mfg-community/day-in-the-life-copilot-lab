import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Lab 21's browser preflight (client/src/labs/sims/lab21). The dry-run it shows is the real installer's
 * (enterprise-harness-bundle/scripts/install.mjs) over the manifest's entrypoints: a file that is missing is an error that names
 * it, anything else is resolved, and `ok` is "no errors". The decisions live in preflight.ts as pure functions, tested here; the
 * component only renders them, and tests/labs/studio-sim-lab21.mjs drives it in a real browser. lab21-fixture-parity.test.ts holds
 * the projection and the output format to the real manifest and the real script.
 */

const here = dirname(fileURLToPath(import.meta.url));
const client = resolve(here, "../../client/src");

const QA = "agents/qa-reviewer.md";
const SUMMARY_OK = "enterprise-harness-bundle dry-run: enterprise-harness@0.1.0 ok=true";
const SUMMARY_FAIL = "enterprise-harness-bundle dry-run: enterprise-harness@0.1.0 ok=false";
const AGENTS = ["agents/spec-author.md", "agents/task-executor.md", QA];
const SKILLS = ["skills/spec-authoring/SKILL.md", "skills/task-execution/SKILL.md", "skills/qa-review/SKILL.md"];

interface Row {
  kind: string;
  declared: number;
  found: number;
  entries: { path: string; found: boolean }[];
}

interface Result {
  ok: boolean;
  errors: string[];
  resolved: Record<string, string[]>;
  rows: Row[];
}

interface State {
  qaRemoved: boolean;
  sawFailure: boolean;
}

interface PreflightModule {
  dryRun: (missing: readonly string[]) => Result;
  summaryLine: (result: Result) => string;
  errorLines: (result: Result) => string[];
  jsonLine: (result: Result) => string;
  outputLines: (result: Result) => string[];
  initialPreflight: () => State;
  toggleQa: (state: State) => State;
  missingFor: (state: State) => string[];
  recovered: (state: State) => boolean;
}

interface FixtureModule {
  BUNDLE_MANIFEST: { name: string; version: string; entrypoints: Record<string, string[]> };
  QA_ENTRYPOINT: string;
  ENTRYPOINT_KINDS: readonly string[];
}

let logic: PreflightModule;
let fixture: FixtureModule;

beforeAll(async () => {
  logic = await vi.importActual<PreflightModule>(resolve(client, "labs/sims/lab21/preflight.ts"));
  fixture = await vi.importActual<FixtureModule>(resolve(client, "labs/sims/lab21/fixture-bundle.ts"));
});

describe("the manifest result when every entrypoint is found", () => {
  it("dryRun.nothingMissing.isOkWithThreeAgentsThreeSkillsAndEmptyHooksAndPrompts", () => {
    const result = logic.dryRun([]);

    expect(result.ok).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.resolved).toEqual({ agents: AGENTS, skills: SKILLS, hooks: [], prompts: [] });
  });

  it("dryRun.rows.areNamedByKindInTheScriptsOrderWithTheirCounts", () => {
    const rows = logic.dryRun([]).rows;

    expect(rows.map((row) => row.kind)).toEqual(["agents", "skills", "hooks", "prompts"]);
    expect(rows.map((row) => [row.declared, row.found])).toEqual([
      [3, 3],
      [3, 3],
      [0, 0],
      [0, 0],
    ]);
    expect(rows[0]?.entries).toEqual(AGENTS.map((path) => ({ path, found: true })));
  });

  it("summaryLine.isTheScriptsOwnFirstLine", () => {
    expect(logic.summaryLine(logic.dryRun([]))).toBe(SUMMARY_OK);
  });

  it("jsonLine.isTheScriptsOwnCompactJson", () => {
    expect(logic.jsonLine(logic.dryRun([]))).toBe(
      `{"ok":true,"errors":[],"resolved":{"agents":${JSON.stringify(AGENTS)},"skills":${JSON.stringify(SKILLS)},"hooks":[],"prompts":[]}}`,
    );
  });

  it("outputLines.whenOk.areTheSummaryThenTheJsonLine", () => {
    const result = logic.dryRun([]);

    expect(logic.outputLines(result)).toEqual([SUMMARY_OK, logic.jsonLine(result)]);
  });
});

describe("removing the QA entrypoint", () => {
  it("dryRun.qaMissing.isNotOkAndTheErrorNamesTheMissingFile", () => {
    const result = logic.dryRun([QA]);

    expect(result.ok).toBe(false);
    expect(result.errors).toEqual(["missing agents entrypoint: agents/qa-reviewer.md"]);
  });

  it("dryRun.qaMissing.leavesItOutOfResolvedAndMarksItsRow", () => {
    const result = logic.dryRun([QA]);

    expect(result.resolved.agents).toEqual(["agents/spec-author.md", "agents/task-executor.md"]);
    expect(result.resolved.skills).toEqual(SKILLS);
    expect(result.rows[0]).toMatchObject({ kind: "agents", declared: 3, found: 2 });
    expect(result.rows[0]?.entries.find((entry) => entry.path === QA)).toEqual({ path: QA, found: false });
  });

  it("outputLines.whenNotOk.areTheSummaryTheIndentedErrorsThenTheJsonLine", () => {
    const result = logic.dryRun([QA]);

    expect(logic.summaryLine(result)).toBe(SUMMARY_FAIL);
    expect(logic.errorLines(result)).toEqual(["  - missing agents entrypoint: agents/qa-reviewer.md"]);
    expect(logic.outputLines(result)).toEqual([
      SUMMARY_FAIL,
      "  - missing agents entrypoint: agents/qa-reviewer.md",
      logic.jsonLine(result),
    ]);
    expect(JSON.parse(logic.jsonLine(result))).toEqual({
      ok: false,
      errors: ["missing agents entrypoint: agents/qa-reviewer.md"],
      resolved: { agents: ["agents/spec-author.md", "agents/task-executor.md"], skills: SKILLS, hooks: [], prompts: [] },
    });
  });

  it("dryRun.aMissingSkill.isNamedWithItsOwnKind", () => {
    const result = logic.dryRun(["skills/qa-review/SKILL.md"]);

    expect(result.errors).toEqual(["missing skills entrypoint: skills/qa-review/SKILL.md"]);
    expect(result.resolved.skills).toEqual(["skills/spec-authoring/SKILL.md", "skills/task-execution/SKILL.md"]);
  });

  it("dryRun.twoMissing.areReportedInManifestOrder", () => {
    const result = logic.dryRun(["skills/spec-authoring/SKILL.md", "agents/spec-author.md"]);

    expect(result.errors).toEqual([
      "missing agents entrypoint: agents/spec-author.md",
      "missing skills entrypoint: skills/spec-authoring/SKILL.md",
    ]);
    expect(result.ok).toBe(false);
  });

  it("dryRun.aPathTheManifestNeverDeclared.changesNothing", () => {
    expect(logic.dryRun(["agents/not-in-the-manifest.md"])).toEqual(logic.dryRun([]));
  });
});

describe("the learner's remove and restore", () => {
  it("initialPreflight.hasRemovedNothingAndSeenNoFailure", () => {
    const state = logic.initialPreflight();

    expect(state).toEqual({ qaRemoved: false, sawFailure: false });
    expect(logic.missingFor(state)).toEqual([]);
    expect(logic.recovered(state)).toBe(false);
  });

  it("toggleQa.remove.makesTheQaEntrypointMissingAndRemembersTheFailure", () => {
    const state = logic.toggleQa(logic.initialPreflight());

    expect(state).toEqual({ qaRemoved: true, sawFailure: true });
    expect(logic.missingFor(state)).toEqual([QA]);
    expect(logic.dryRun(logic.missingFor(state)).ok).toBe(false);
    expect(logic.recovered(state), "still failing, so not recovered").toBe(false);
  });

  it("toggleQa.restore.afterAFailureIsRecovery", () => {
    const state = logic.toggleQa(logic.toggleQa(logic.initialPreflight()));

    expect(state).toEqual({ qaRemoved: false, sawFailure: true });
    expect(logic.dryRun(logic.missingFor(state)).ok).toBe(true);
    expect(logic.recovered(state)).toBe(true);
  });

  it("recovered.isFalseUntilTheFailureHasBeenSeen", () => {
    expect(logic.recovered({ qaRemoved: false, sawFailure: false })).toBe(false);
    expect(logic.recovered({ qaRemoved: true, sawFailure: true })).toBe(false);
    expect(logic.recovered({ qaRemoved: false, sawFailure: true })).toBe(true);
  });

  it("toggleQa.removingAgain.keepsTheFailureOnRecord", () => {
    const again = logic.toggleQa(logic.toggleQa(logic.toggleQa(logic.initialPreflight())));

    expect(again).toEqual({ qaRemoved: true, sawFailure: true });
  });

  it("toggleQa.neverMutatesItsInput", () => {
    const start = logic.initialPreflight();
    const snapshot = JSON.stringify(start);

    logic.toggleQa(start);

    expect(JSON.stringify(start)).toBe(snapshot);
  });
});

describe("the projection of the manifest", () => {
  it("fixture.entrypoints.areThreeAgentsThreeSkillsAndNothingElse", () => {
    expect(fixture.BUNDLE_MANIFEST.entrypoints).toEqual({ agents: AGENTS, skills: SKILLS, hooks: [], prompts: [] });
    expect(fixture.QA_ENTRYPOINT).toBe(QA);
    expect(fixture.ENTRYPOINT_KINDS).toEqual(["agents", "skills", "hooks", "prompts"]);
    expect(`${fixture.BUNDLE_MANIFEST.name}@${fixture.BUNDLE_MANIFEST.version}`).toBe("enterprise-harness@0.1.0");
  });
});
