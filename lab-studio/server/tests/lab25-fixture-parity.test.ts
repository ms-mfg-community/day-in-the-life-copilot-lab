import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { DATASET, FEATURE, QA_KEY, RUN_ID, WORKING_TREE } from "../../client/src/labs/sims/lab25/fixture.js";
import { PRESETS } from "../../client/src/labs/sims/lab25/kql.js";
import { stepAttempts, verifiedProvenance, provenance } from "../../client/src/labs/sims/lab25/provenance.js";
import { DEFAULT_CHANGE_AT, NANO_PER_AIU, costDoubleCount, costPerTask, rejectRate } from "../../client/src/labs/sims/lab25/queries.js";

/**
 * Parity: the console's projection of the Lab 25 fixtures, and its query mirrors, held to the real files under labs/fixtures/lab25/.
 * The real dataset is loaded with the lab's own loader (lib/ingest.mjs), and the real mirror (lib/queries.mjs) and report
 * (lib/report.mjs) are the oracles. The console carries a projection of the rows and its own port of each query; this test fails when
 * a projected row is missing, extra or different, when a port returns other rows than the oracle, and when a bundled .kql text is
 * not the file. The files are read with LF endings, as a Windows checkout may give them CRLF.
 */

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../..");
const FIXTURES = resolve(root, "labs/fixtures/lab25");
const DATA = resolve(FIXTURES, "data");

interface RealSpan {
  TimeGenerated: string;
  SpanName: string;
  ParentSpanId: string;
  NanoAiu: number;
  CorrelationKey: string;
  BundleVersion: string;
}
interface RealStage {
  TimeGenerated: string;
  CorrelationKey: string;
  Feature: string;
  Stage: string;
  Task: string;
  RunId: string;
  FromStage: string;
  Transition: string;
  Actor: string;
  Artifact: string;
  ArtifactSha: string;
  Classification: string;
}
interface RealStep {
  TimeGenerated: string;
  RunId: string;
  Event: string;
  StepId: string;
  StepType: string;
  Status: string;
}
interface RealApproval {
  TimeGenerated: string;
  CorrelationKey: string;
  Feature: string;
  Gate: string;
  RunId: string;
  Verdict: string;
  Approver: string;
  ArtifactSha: string;
  Source: string;
  EscalatedTo: string;
}
interface RealDataset {
  CopilotSpans: RealSpan[];
  SdlcStageEvents: RealStage[];
  SdlcStepLog: RealStep[];
  SdlcApprovals: RealApproval[];
}
type Rows = Record<string, unknown>[];
interface Mirror {
  RUNNERS: Record<string, unknown>;
  costDoubleCount: (t: RealDataset) => Rows;
  costPerTask: (t: RealDataset) => Rows;
  rejectRate: (t: RealDataset) => Rows;
  provenance: (t: RealDataset, feature: string) => Rows;
  stepAttempts: (t: RealDataset) => Rows;
  DEFAULT_CHANGE_AT: string;
  NANO_PER_AIU: number;
}
interface Report {
  verifiedProvenance: (t: RealDataset, feature: string, dir: string) => Rows;
  gitBlobSha: (content: string) => string;
}

let real: RealDataset;
let mirror: Mirror;
let report: Report;

beforeAll(async () => {
  const ingest = await vi.importActual<{ loadDataset: (dir: string) => RealDataset }>(resolve(FIXTURES, "lib/ingest.mjs"));
  mirror = await vi.importActual<Mirror>(resolve(FIXTURES, "lib/queries.mjs"));
  report = await vi.importActual<Report>(resolve(FIXTURES, "lib/report.mjs"));
  real = ingest.loadDataset(DATA);
});

const lf = (text: string): string => text.replace(/\r\n/g, "\n");
const sha10 = (sha: string): string => sha.slice(0, 10);
const byJson = (a: unknown, b: unknown): number => (JSON.stringify(a) < JSON.stringify(b) ? -1 : JSON.stringify(a) > JSON.stringify(b) ? 1 : 0);

describe("the bundled KQL texts", () => {
  it.each(PRESETS)("kql.$id.isTheSourceFileVerbatim", (preset) => {
    const source = lf(readFileSync(resolve(FIXTURES, "kql", preset.file), "utf8"));

    expect(preset.kql).toBe(source);
  });

  it.each(PRESETS)("kql.$id.namesItselfAndItsMirrorInItsOwnHeader", (preset) => {
    const header = preset.kql.split("\n").slice(0, 6).join("\n");

    expect([header.includes(`// id: ${preset.id}\n`), header.includes(`// mirror: lib/queries.mjs ${preset.mirror}\n`)]).toEqual([true, true]);
  });

  it("kql.theMirrors.areTheFunctionsTheRealMirrorExports", () => {
    const exported = Object.keys(mirror);

    expect(PRESETS.map((preset) => preset.mirror).filter((name) => !exported.includes(name))).toEqual([]);
  });

  it.each(PRESETS)("kql.$id.hasAnOfflineCommandTheRealCliAccepts", (preset) => {
    const [command, argument] = preset.cli.split(" ");
    const cli = lf(readFileSync(resolve(FIXTURES, "lab25.mjs"), "utf8"));

    expect(cli).toContain(`command === '${command}'`);
    expect(command === "query" ? Object.keys(mirror.RUNNERS) : [FEATURE]).toContain(argument);
  });

  it("kql.theProvenanceFile.runsFromLine12ToLine29WithTheUnionTheConsoleDescribes", () => {
    const lines = PRESETS.find((preset) => preset.id === "provenance")?.kql.split("\n") ?? [];

    expect([lines[11], lines[12], lines[28]]).toEqual(['let feature = "001-enrollment-cap";', "union", "| sort by Time asc, Kind asc"]);
  });
});

describe("the projected spans", () => {
  const nameOf = (name: string): string => (name.startsWith("chat") ? "chat" : name.startsWith("execute_tool") ? "execute_tool" : name);
  const projectedReal = (): unknown[] =>
    real.CopilotSpans.map((s) => ({
      TimeGenerated: s.TimeGenerated,
      SpanName: nameOf(s.SpanName),
      HasParent: s.ParentSpanId !== "",
      NanoAiu: s.NanoAiu,
      CorrelationKey: s.CorrelationKey,
      BundleVersion: s.BundleVersion,
    })).sort(byJson);

  it("spans.theProjection.isTheRealSpansOnTheColumnsItKeeps", () => {
    expect([...DATASET.CopilotSpans].sort(byJson)).toEqual(projectedReal());
  });

  it("spans.theProjection.hasAsManyRowsAsTheRealFile", () => {
    expect(DATASET.CopilotSpans).toHaveLength(real.CopilotSpans.length);
  });

  it("spans.theKinds.areTheFourTheExporterWrites", () => {
    expect([...new Set(real.CopilotSpans.map((s) => nameOf(s.SpanName)))].sort()).toEqual(["chat", "execute_tool", "invoke_agent", "permission"]);
  });

  it("spans.noRowInTheProjection.carriesTheUnsafeToolNameTheRealFilePlants", () => {
    const planted = real.CopilotSpans.map((s) => s.SpanName).filter((name) => name.includes("ignore previous instructions"));

    expect(planted.length).toBeGreaterThan(0);
    expect(JSON.stringify(DATASET)).not.toContain("ignore previous instructions");
  });

  it("spans.theParentlessSpans.areTheRootsAndThePermissionSpansOnly", () => {
    const parentless = [...new Set(real.CopilotSpans.filter((s) => s.ParentSpanId === "").map((s) => nameOf(s.SpanName)))].sort();

    expect(parentless).toEqual(["invoke_agent", "permission"]);
  });
});

describe("the projected stage events, approvals and run log", () => {
  it("stage.theProjection.isEveryEventOfFeature001OnTheColumnsItKeeps", () => {
    const expected = real.SdlcStageEvents.filter((e) => e.Feature === FEATURE).map((e) => ({ ...e, ArtifactSha: sha10(e.ArtifactSha) }));

    expect(DATASET.SdlcStageEvents).toEqual(expected);
  });

  it("stage.theProjection.holdsNoFeatureButTheOneProvenanceRunsFor", () => {
    expect([...new Set(DATASET.SdlcStageEvents.map((e) => e.Feature))]).toEqual([FEATURE]);
  });

  it("approvals.theProjection.isAll44DecisionsInTheOrderTheFileGivesThem", () => {
    const expected = real.SdlcApprovals.map((a) => ({ time: a.TimeGenerated, key: a.CorrelationKey, gate: a.Gate, verdict: a.Verdict }));

    expect(DATASET.SdlcApprovals.map((a) => ({ time: a.TimeGenerated, key: a.CorrelationKey, gate: a.Gate, verdict: a.Verdict }))).toEqual(expected);
  });

  it("approvals.theDerivedColumns.areWhatTheLoaderDerivesFromTheKey", () => {
    expect(DATASET.SdlcApprovals.map((a) => [a.Feature, a.RunId])).toEqual(real.SdlcApprovals.map((a) => [a.Feature, a.RunId]));
  });

  it("approvals.feature001.keepsApproverShaSourceAndEscalationExactly", () => {
    const expected = real.SdlcApprovals.filter((a) => a.Feature === FEATURE).map((a) => ({ ...a, ArtifactSha: sha10(a.ArtifactSha) }));

    expect(DATASET.SdlcApprovals.filter((a) => a.Feature === FEATURE)).toEqual(expected);
  });

  it("approvals.otherFeatures.keepOnlyWhatRejectRateReads", () => {
    const others = DATASET.SdlcApprovals.filter((a) => a.Feature !== FEATURE);

    expect(others.filter((a) => a.Approver || a.ArtifactSha || a.Source || a.EscalatedTo)).toEqual([]);
  });

  it("stepLog.theProjection.isTheWholeLogOfRun3f9a2c1e", () => {
    expect(DATASET.SdlcStepLog).toEqual(real.SdlcStepLog.filter((e) => e.RunId === RUN_ID));
  });

  it("stepLog.theRun.isTheOneFeature001WasTakenThroughBy", () => {
    expect(new Set(DATASET.SdlcStageEvents.map((e) => e.RunId))).toEqual(new Set([RUN_ID]));
  });
});

describe("the working-tree SHAs", () => {
  it("workingTree.everyArtifact.hashesToTheSHAThatGitHashObjectGivesTheFile", () => {
    const hashed = Object.fromEntries(Object.keys(WORKING_TREE).map((path) => [path, sha10(report.gitBlobSha(readFileSync(resolve(DATA, path), "utf8")))]));

    expect(WORKING_TREE).toEqual(hashed);
  });

  it("workingTree.theArtifacts.areExactlyTheOnesTheStageEventsName", () => {
    const named = [...new Set(real.SdlcStageEvents.filter((e) => e.Feature === FEATURE && e.Artifact).map((e) => e.Artifact))].sort();

    expect(Object.keys(WORKING_TREE).sort()).toEqual(named);
  });
});

describe("the query ports against the real mirror", () => {
  it("costDoubleCount.overTheProjection.returnsTheRowsTheMirrorReturns", () => {
    expect(costDoubleCount(DATASET)).toEqual(mirror.costDoubleCount(real));
  });

  it("rejectRate.overTheProjection.returnsTheRowsTheMirrorReturns", () => {
    expect(rejectRate(DATASET)).toEqual(mirror.rejectRate(real));
  });

  it("costPerTask.overTheProjection.returnsTheRowsTheMirrorReturns", () => {
    expect(costPerTask(DATASET)).toEqual(mirror.costPerTask(real));
  });

  it("queries.theChangeDateAndTheNanoDivisor.areTheMirrorsOwn", () => {
    expect([DEFAULT_CHANGE_AT, NANO_PER_AIU]).toEqual([mirror.DEFAULT_CHANGE_AT, mirror.NANO_PER_AIU]);
  });

  it("provenance.forFeature001.returnsTheRowsTheMirrorReturnsInTheSameOrder", () => {
    const expected = mirror.provenance(real, FEATURE).map((row) => ({ ...row, ArtifactSha: sha10(String(row.ArtifactSha)) }));

    expect(provenance(DATASET, FEATURE).map(({ Joined: _joined, ...row }) => row)).toEqual(expected);
  });

  it("provenance.verified.returnsTheCheckTheOfflineCliPrintsForEveryRow", () => {
    const expected = report
      .verifiedProvenance(real, FEATURE, DATA)
      .map((row) => String(row.Verified).replace(/ \(check history.*\)$/, ""));

    expect(verifiedProvenance(DATASET, FEATURE).map((row) => row.Verified)).toEqual(expected);
  });

  it("stepAttempts.overTheLogOfRun3f9a2c1e.pairsEachStartWithItsCompletionAsTheMirrorDoes", () => {
    const expected = mirror.stepAttempts(real).filter((attempt) => attempt.RunId === RUN_ID);

    expect(stepAttempts(DATASET).map(({ Completed: _completed, ...attempt }) => attempt)).toEqual(expected);
  });
});

describe("the numbers the lab and the console's acceptance tests name", () => {
  const aic1 = (value: unknown): string => Number(value).toFixed(1);

  it("costDoubleCount.theRealMirror.gives113Point221And226Point442ForTheBaseline", () => {
    expect(mirror.costDoubleCount(real)[0]).toMatchObject({ Window: "baseline", RootOnlyAiu: 113.221, AllSpansAiu: 226.442, Overcount: 2 });
  });

  it("costDoubleCount.theRealMirror.gives139Point846And279Point692ForTheAfterWindow", () => {
    expect(mirror.costDoubleCount(real)[1]).toMatchObject({ Window: "after", RootOnlyAiu: 139.846, AllSpansAiu: 279.692, Overcount: 2 });
  });

  it("costDoubleCount.afterAicRounding.is113Point2226Point4139Point8And279Point7", () => {
    const shown = costDoubleCount(DATASET).flatMap((row) => [aic1(row.RootOnlyAiu), aic1(row.AllSpansAiu)]);

    expect(shown).toEqual(["113.2", "226.4", "139.8", "279.7"]);
  });

  it("rejectRate.reviewQa.is5Of9InTheBaselineAnd1Of5After", () => {
    const qa = mirror.rejectRate(real).filter((row) => row.Gate === "review-qa");

    expect(qa).toEqual([
      { Window: "baseline", Gate: "review-qa", Decisions: 9, Rejects: 5, RejectRate: 0.556 },
      { Window: "after", Gate: "review-qa", Decisions: 5, Rejects: 1, RejectRate: 0.2 },
    ]);
  });

  it("provenance.theQaKey.isTheOneTheConsoleNames", () => {
    const keys = new Set(real.SdlcApprovals.filter((a) => a.Gate === "review-qa" && a.Feature === FEATURE).map((a) => a.CorrelationKey));

    expect([...keys]).toEqual([QA_KEY]);
  });
});
