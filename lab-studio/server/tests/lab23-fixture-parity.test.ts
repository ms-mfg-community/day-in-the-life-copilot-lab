import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  ARTIFACTS,
  QA_CRITERIA,
  QA_ROUTING,
  SAMPLE_FIX,
  qaCounts,
  qaVerdict,
  type QaCounts,
} from "../../client/src/labs/sims/lab23/fixture-qa.js";
import {
  OVERLAY_SOURCE,
  RUN_ID,
  RUN_INPUT,
  SIBLING_FILES,
  STEPS,
  WORKFLOW_ID,
} from "../../client/src/labs/sims/lab23/fixture.js";
import { stateObject } from "../../client/src/labs/sims/lab23/run-state.js";
import {
  canAnswer,
  canNext,
  canResume,
  currentStep,
  initialState,
  reduce,
  type RunnerAction,
  type RunnerState,
} from "../../client/src/labs/sims/lab23/runner.js";
import { initialState as declareInitial, mapNodes, reduce as declareReduce } from "../../client/src/labs/sims/lab23/declare.js";
import {
  BROKEN_COPY_ADD,
  COMMAND_NAMES,
  EPIC_NAME_LINE,
  EXTENSION_ADD,
  EXTENSION_ID,
  EXTENSION_LIST,
  MANIFEST_EXCERPT,
  NAMESPACE_RULE,
  NODE_FACTS,
  OVERLAY_ADD,
  OVERLAY_INSTALLED_AT,
  RESOLVE_COMMAND,
  SHORT_EPIC_NAME,
} from "../../client/src/labs/sims/lab23/fixture-declare.js";
import { FIXTURE_OVERLAY, OVERLAY_FILE_NAME } from "../../client/src/labs/sims/lab23/fixture-overlay.js";
import { DRILL_EDITS } from "../../client/src/labs/sims/lab23/fixture-drill.js";
import { applyDrillEdit } from "../../client/src/labs/sims/lab23/drill.js";
import {
  BASE_STEP_IDS,
  ON_REJECT_VALUES,
  checkAdd,
  checkResolve,
  checkRun,
  resolveOrder as overlayResolveOrder,
} from "../../client/src/labs/sims/lab23/overlay.js";

/**
 * Upstream-only parity test for Lab 23's workflow runner, its declare-then-place map and its break-it drill. The projections
 * in sims/lab23 (fixture.ts, fixture-qa.ts, fixture-overlay.ts, fixture-declare.ts) and the pure logic that reads them are held
 * to the real files they stand for: labs/fixtures/lab23 (the overlay, the extension manifest, the QA template and the qa-review
 * command), the lab's own text (labs/lab23.md) and its figure. The lab ships no helper scripts for this stage, so the oracle
 * here is a small reader for those files, written independently of the projection: it resolves the overlay against the base
 * workflow by the documented rules and the runner must agree with it.
 */

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../..");
const read = (...parts: string[]): string =>
  readFileSync(resolve(root, ...parts), "utf8").replace(/\r\n/g, "\n");

/** `needle` is in `text`. A failure names the file and the missing text: `toContain` would print the whole file. */
const mentions = (file: string, text: string, needle: string): void => {
  expect(text.includes(needle), `${file} should contain ${JSON.stringify(needle)}`).toBe(true);
};

const overlayYml = read("labs/fixtures/lab23/overlays/contoso-stages.yml");
const extensionYml = read("labs/fixtures/lab23/contoso-review/extension.yml");
const qaTemplate = read("labs/fixtures/lab23/contoso-review/templates/qa-review-template.md");
const epicTemplate = read("labs/fixtures/lab23/contoso-review/templates/epic-template.md");
const qaCommand = read("labs/fixtures/lab23/contoso-review/commands/speckit.contoso-review.qa-review.md");
const labText = read("labs/lab23.md");
const figure = read("docs/images/labs/lab23-sdlc-gates-rework.svg");
const benchSource = read("lab-studio/server/src/sim-terminal.ts");

// ── the oracle: the real files, read on their own terms ──────────────────────────

interface Resolved {
  id: string;
  layer: "base" | "overlay";
  kind: "command" | "gate";
  command?: string;
  message?: string;
  answers?: string[];
  onReject?: string;
}

/** The base speckit workflow as the lab lists it in section 23.1: the first yaml block after that heading. */
function baseSteps(): Resolved[] {
  const section = labText.slice(labText.indexOf("## 23.1"));
  const block = /```yaml\n([\s\S]*?)```/.exec(section)?.[1] ?? "";
  return [...block.matchAll(/- id: (\S+)\n(?:\s+(command|type): (\S+))?/g)].map((m) => ({
    id: m[1] ?? "",
    layer: "base",
    kind: m[2] === "type" ? "gate" : "command",
    ...(m[2] === "command" ? { command: m[3] } : {}),
  }));
}

interface Edit extends Resolved {
  operation: "insert_before" | "insert_after";
  anchor: string;
}

/** The overlay's edits, in authoring order, read from the fixture (or from a copy of it) with its comments taken out first. */
function overlayEdits(source: string = overlayYml): Edit[] {
  const code = source
    .split("\n")
    .filter((line) => !/^\s*#/.test(line))
    .join("\n");
  const blocks = code.split(/^(?=\s*- insert_(?:before|after):)/m).filter((b) => /^\s*- insert_/.test(b));
  return blocks.map((block) => {
    const place = /insert_(before|after):\s*(\S+)/.exec(block);
    const type = /^\s+type:\s*(\S+)/m.exec(block)?.[1];
    return {
      operation: place?.[1] === "after" ? "insert_after" : "insert_before",
      anchor: place?.[2] ?? "",
      id: /^\s+id:\s*(\S+)/m.exec(block)?.[1] ?? "",
      layer: "overlay",
      kind: type === "gate" ? "gate" : "command",
      command: /^\s+command:\s*(\S+)/m.exec(block)?.[1],
      message: /^\s+message:\s*"([^"]*)"/m.exec(block)?.[1],
      answers: /^\s+options:\s*\[([^\]]*)\]/m.exec(block)?.[1]?.split(",").map((a) => a.trim()),
      onReject: /^\s+on_reject:\s*(\S+)/m.exec(block)?.[1],
    };
  });
}

/**
 * `specify workflow resolve` as the lab documents it (labs/lab23.md section 23.4): every anchor names a base step, and edits
 * that share an anchor apply in authoring order, not reversed.
 */
function resolveOrder(base: Resolved[], edits: Edit[]): Resolved[] {
  const around = (anchor: string, operation: Edit["operation"]): Edit[] =>
    edits.filter((edit) => edit.anchor === anchor && edit.operation === operation);
  return base.flatMap((step) => [...around(step.id, "insert_before"), step, ...around(step.id, "insert_after")]);
}

/** What the lab says a gate does when the step does not say: `options` default to approve and reject, `on_reject` to abort. */
const DOCUMENTED_GATE_DEFAULTS = { answers: ["approve", "reject"], onReject: "abort" } as const;

const resolved = (): Resolved[] => resolveOrder(baseSteps(), overlayEdits());

describe("the lab's own text says what the oracle assumes", () => {
  it("labText.gateDefaults.areApproveRejectAndAbort", () => {
    mentions("labs/lab23.md", labText, "`options` defaults to `[approve, reject]`");
    mentions("labs/lab23.md", labText, "| `abort` (default) |");
  });

  it("labText.onRejectValues.areExactlyAbortRetrySkip", () => {
    for (const value of ["abort", "retry", "skip"]) mentions("labs/lab23.md", labText, `| \`${value}\``);
    mentions("labs/lab23.md", labText, "`on_reject` accepts exactly three values");
  });

  it("labText.baseWorkflow.hasTheSixStepsAndTwoGatesOfSection231", () => {
    expect(baseSteps().map((step) => `${step.id}:${step.kind}`)).toEqual([
      "specify:command",
      "review-spec:gate",
      "plan:command",
      "review-plan:gate",
      "tasks:command",
      "implement:command",
    ]);
  });

  it("overlay.fourEdits.sitBeforeSpecifyAndAfterImplementInAuthoringOrder", () => {
    expect(overlayEdits().map((e) => `${e.operation}:${e.anchor}:${e.id}`)).toEqual([
      "insert_before:specify:epic",
      "insert_before:specify:review-epic",
      "insert_after:implement:qa-review",
      "insert_after:implement:review-qa",
    ]);
  });
});

describe("the runner's ten steps are the resolved overlaid workflow", () => {
  it("steps.order.matchesTheOverlayResolvedAgainstTheBaseWorkflow", () => {
    expect(STEPS.map((step) => step.id)).toEqual(resolved().map((step) => step.id));
    expect(STEPS).toHaveLength(10);
  });

  it("steps.layers.matchWhatResolveAttributesToTheOverlay", () => {
    const attributed = STEPS.filter((step) => step.layer === "overlay").map((step) => step.id);

    expect(attributed).toEqual(overlayEdits().map((edit) => edit.id));
    expect(attributed).toHaveLength(4);
    expect(OVERLAY_SOURCE).toBe(`project:${/^id:\s*(\S+)/m.exec(overlayYml)?.[1]}`);
    expect(WORKFLOW_ID).toBe(/^extends:\s*(\S+)/m.exec(overlayYml)?.[1]);
  });

  it("steps.kindsAndCommands.matchTheFixtureAndTheBaseListing", () => {
    expect(STEPS.map((step) => [step.id, step.kind, step.kind === "command" ? step.command : null])).toEqual(
      resolved().map((step) => [step.id, step.kind, step.kind === "command" ? step.command : null]),
    );
  });

  it("steps.overlayGates.carryTheFixturesMessageOptionsAndOnReject", () => {
    const fromFixture = overlayEdits().filter((edit) => edit.kind === "gate");

    expect(fromFixture).toHaveLength(2);
    for (const edit of fromFixture) {
      const step = STEPS.find((candidate) => candidate.id === edit.id);
      if (step?.kind !== "gate") throw new Error(`${edit.id} is not a gate in the runner`);
      expect(step.gate, edit.id).toEqual({
        message: edit.message,
        answers: edit.answers,
        onReject: edit.onReject,
        policy: "declared",
      });
    }
  });

  it("steps.baseGates.useTheDocumentedDefaultsBecauseTheBaseListsNoPolicy", () => {
    for (const base of baseSteps().filter((step) => step.kind === "gate")) {
      const step = STEPS.find((candidate) => candidate.id === base.id);
      if (step?.kind !== "gate") throw new Error(`${base.id} is not a gate in the runner`);
      expect(step.gate, base.id).toEqual({
        message: null,
        answers: [...DOCUMENTED_GATE_DEFAULTS.answers],
        onReject: DOCUMENTED_GATE_DEFAULTS.onReject,
        policy: "default",
      });
    }
  });

  it("steps.overlayCommands.areDeclaredByTheExtensionUnderItsOwnNamespace", () => {
    const extensionId = /^extension:\n\s+id:\s*(\S+)/m.exec(extensionYml)?.[1];
    const declared = [...extensionYml.matchAll(/^\s+- name:\s*(speckit\.\S+)/gm)].map((m) => m[1]);
    const used = STEPS.flatMap((step) => (step.kind === "command" && step.layer === "overlay" ? [step.command] : []));

    expect(extensionId).toBe("contoso-review");
    expect(declared).toEqual(["speckit.contoso-review.epic", "speckit.contoso-review.qa-review"]);
    expect(used).toEqual(declared);
    for (const command of used) expect(command.split(".")[1], command).toBe(extensionId);
  });

  it("steps.baseCommands.areTheSpeckitCommandsTheBaseListingNames", () => {
    const used = STEPS.flatMap((step) => (step.kind === "command" && step.layer === "base" ? [step.command] : []));

    expect(used).toEqual(baseSteps().flatMap((step) => (step.command ? [step.command] : [])));
  });
});

describe("the run the runner rehearses is the one the lab captured", () => {
  it("run.id.isTheRunTheFigureShowsAndTheBenchesRunId", () => {
    mentions("the figure", figure, RUN_ID);
    mentions("the figure", figure, `.specify/workflows/runs/${RUN_ID}/state.json`);
    expect(/const RUN_ID = "([0-9a-f]{8})"/.exec(benchSource)?.[1]).toBe(RUN_ID);
  });

  it("run.input.isTheSpecTheLabStartsTheRunWith", () => {
    mentions("labs/lab23.md", labText, `specify workflow run speckit --input spec="${RUN_INPUT}"`);
  });

  it("stateJson.fields.areTheOnesTheLabListsInTheOrderItListsThemPlusTheRunIdTheFigureShows", () => {
    const listed = /state\.json\s+# (.*)/.exec(labText)?.[1]?.split(",").map((field) => field.trim());

    expect(listed).toEqual(["status", "current_step_index", "current_step_id", "step_results", "error"]);
    expect(Object.keys(stateObject(initialState())).filter((key) => key !== "run_id")).toEqual(listed);
    mentions("the figure", figure, '"run_id"');
    mentions("the figure", figure, '"choice"');
  });

  it("siblingFiles.names.matchTheDirectorySketchInTheLab", () => {
    const sketch = [...labText.matchAll(/^\s{2}(\S+\.(?:json|jsonl|yml))\s+#/gm)].map((m) => m[1]);

    expect(sketch).toEqual(["state.json", "inputs.json", "log.jsonl", "workflow.yml"]);
    expect(SIBLING_FILES.map((entry) => entry.file)).toEqual(sketch.slice(1));
  });
});

describe("the QA verdict follows the template and the qa-review command", () => {
  const TEMPLATE = "qa-review-template.md";
  const COMMAND = "speckit.contoso-review.qa-review.md";

  it("template.resultsAndCounts.useTheTemplatesVocabulary", () => {
    for (const label of ["Met", "Partial", "Unmet", "Unverified"]) mentions(TEMPLATE, qaTemplate, `| ${label} |`);
    mentions(TEMPLATE, qaTemplate, "met / partial / unmet / unverified");
    const used = new Set([...QA_CRITERIA.before, ...QA_CRITERIA.after].map((criterion) => criterion.result));
    for (const result of used) mentions(TEMPLATE, qaTemplate, result);
    expect(Object.keys(qaCounts([]))).toEqual(["met", "partial", "unmet", "unverified"]);
  });

  it("verdict.rule.isAnyUnmetOrUnverifiedMakesItReject", () => {
    mentions(TEMPLATE, qaTemplate, "**Any `unmet` or `unverified` makes the verdict `reject`.**");
    mentions(COMMAND, qaCommand, "at least one criterion is unmet, or at least one is unverified");
    const counts = (over: Partial<Record<keyof QaCounts, number>>): QaCounts => ({
      met: 3,
      partial: 0,
      unmet: 0,
      unverified: 0,
      ...over,
    });

    expect(qaVerdict(counts({}))).toBe("approve");
    expect(qaVerdict(counts({ unmet: 1 }))).toBe("reject");
    expect(qaVerdict(counts({ unverified: 1 }))).toBe("reject");
    expect(qaVerdict(counts({ unmet: 1, unverified: 1 }))).toBe("reject");
  });

  it("verdict.sample.startsAsARejectWithUnmetAndUnverifiedEvidenceAndEndsAsAnApprove", () => {
    expect(qaVerdict(qaCounts(QA_CRITERIA.before))).toBe("reject");
    expect(qaCounts(QA_CRITERIA.before)).toMatchObject({ unmet: 1, unverified: 1 });
    expect(qaVerdict(qaCounts(QA_CRITERIA.after))).toBe("approve");
    expect(QA_CRITERIA.after.map((c) => c.ref)).toEqual(QA_CRITERIA.before.map((c) => c.ref));
  });

  it("routing.reject.usesTheTemplatesFieldsAndTheCommandsClassifications", () => {
    for (const field of ["**Returns to:**", "**What changes:**", "**Re-run needed:**"]) {
      mentions(TEMPLATE, qaTemplate, field);
    }
    mentions(TEMPLATE, qaTemplate, "[epic | specify | plan | tasks | implement]");
    mentions(COMMAND, qaCommand, "**`implementation`** — the fix fits inside the current spec and plan.");
    mentions(COMMAND, qaCommand, "**`spec-scope`** — the fix needs the spec, plan or scope to change.");
    expect(["implementation", "spec-scope"]).toContain(QA_ROUTING.classification);
    expect(["epic", "specify", "plan", "tasks", "implement"]).toContain(QA_ROUTING.returnsTo);
    // The command to run again is one the extension declares, and it is the qa-review step's own command.
    mentions("extension.yml", extensionYml, `- name: ${QA_ROUTING.rerun}`);
    const qaStep = STEPS.find((step) => step.id === "qa-review");
    expect(qaStep?.kind === "command" ? qaStep.command : undefined).toBe(QA_ROUTING.rerun);
  });

  it("routing.theSampleFix.staysInsideTheCurrentSpecAndPlan", () => {
    expect(QA_ROUTING.classification).toBe("implementation");
    expect(SAMPLE_FIX.removed).not.toBe(SAMPLE_FIX.added);
    expect(ARTIFACTS.implement?.rows).toContain(SAMPLE_FIX.removed);
    expect(ARTIFACTS.implement?.file).toBe(SAMPLE_FIX.file);
  });

  it("epicArtifact.shape.followsTheEpicTemplate", () => {
    const epic = ARTIFACTS.epic;

    expect(epic?.file).toMatch(/^\.specify\/epics\/[a-z0-9-]+\/epic\.md$/);
    mentions("epic-template.md", epicTemplate, "## Specs under this epic");
    mentions("epic-template.md", epicTemplate, "| Spec | Feature directory | Status |");
    mentions("epic-template.md", epicTemplate, "Not started");
    expect(epic?.rows).toContain("## Specs under this epic");
    expect(epic?.rows.some((row) => /^\| .+ \| specs\/[\w-]+\/ \| Not started \|$/.test(row))).toBe(true);
  });
});


/**
 * The runner must never emit a step order that skips a gate. The gate positions here come from the real fixtures, not from
 * the projection. Walking every state the five actions can reach (the breadth-first closure, with the QA run counter capped
 * so it is finite) the cursor moves forward by at most one step, only past a gate that was approved and never past a
 * rejected one; and a run that approves everything visits exactly the resolved order.
 */
describe("the runner never skips a gate", () => {
  const next: RunnerAction = { type: "next" };
  const approve: RunnerAction = { type: "answer", choice: "approve" };
  const reject: RunnerAction = { type: "answer", choice: "reject" };
  const ACTIONS: readonly RunnerAction[] = [
    next,
    approve,
    reject,
    { type: "resume" },
    { type: "fix" },
    { type: "refresh-qa" },
  ];

  const resolvedIds = (): string[] => resolved().map((step) => step.id);
  const gateIndexes = (): number[] =>
    resolved().flatMap((step, i) => (step.kind === "gate" ? [i] : []));

  const coreKey = (s: RunnerState): string =>
    JSON.stringify([s.started, s.status, s.index, s.choices, s.lastAnswer, s.error, Math.min(s.qaRuns, 2), s.fixApplied, s.qaShown]);

  const reachable = (): RunnerState[] => {
    const seen = new Map<string, RunnerState>([[coreKey(initialState()), initialState()]]);
    const queue: RunnerState[] = [initialState()];
    for (let state = queue.shift(); state; state = queue.shift()) {
      for (const action of ACTIONS) {
        const after = reduce(state, action);
        if (!seen.has(coreKey(after))) {
          seen.set(coreKey(after), after);
          queue.push(after);
        }
      }
    }
    return [...seen.values()];
  };

  it("approvingEverything.visitsExactlyTheResolvedOrderAndStopsAtEveryGate", () => {
    const visited: string[] = [];
    const stoppedAt: string[] = [];
    let state = initialState();
    while (state.status === "running") {
      const step = currentStep(state);
      if (!visited.includes(step.id) || canAnswer(state)) visited.push(step.id);
      if (canAnswer(state)) stoppedAt.push(step.id);
      const after = reduce(state, canAnswer(state) ? approve : next);
      if (after === state) break;
      state = after;
    }

    expect(state.status).toBe("completed");
    expect([...new Set(visited)]).toEqual(resolvedIds());
    expect(stoppedAt).toEqual(resolved().filter((step) => step.kind === "gate").map((step) => step.id));
  });

  it("reachableStates.everyOne.hasApprovedEveryGateBeforeTheCursor", () => {
    const states = reachable();
    const ids = resolvedIds();

    // The closure is not vacuous: it reaches every step and every status, so the checks below cover the whole run.
    expect(new Set(states.map((state) => state.index))).toEqual(new Set(ids.map((_id, i) => i)));
    expect(new Set(states.map((state) => state.status))).toEqual(
      new Set(["running", "paused", "completed", "failed"]),
    );
    for (const state of states) {
      for (const gate of gateIndexes().filter((i) => i < state.index)) {
        expect(state.choices[ids[gate] ?? ""], `${coreKey(state)} passed ${ids[gate]}`).toBe("approve");
      }
      if (state.status === "completed") expect(state.choices[ids[ids.length - 1] ?? ""]).toBe("approve");
    }
  });

  it("transitions.everyOne.moveTheCursorByAtMostOneAndOnlyPastAnApprovedGate", () => {
    for (const state of reachable()) {
      for (const action of ACTIONS) {
        const after = reduce(state, action);
        expect(after.index - state.index, `${coreKey(state)} ${action.type}`).toBeLessThanOrEqual(1);
        expect(after.index).toBeGreaterThanOrEqual(state.index);
        if (after.index > state.index && currentStep(state).kind === "gate") expect(action).toEqual(approve);
        if (action === reject) expect(after.index).toBe(state.index);
        if (canNext(state) === false && action.type === "next") expect(after).toBe(state);
        if (canResume(state) === false && action.type === "resume") expect(after).toBe(state);
      }
    }
  });

  it("reachableStates.aPausedRunIsParkedOnTheGateItRejected", () => {
    for (const state of reachable()) {
      if (state.status === "paused") {
        expect(currentStep(state).kind).toBe("gate");
        expect(state.choices[currentStep(state).id]).toBe("reject");
      }
      if (state.status === "completed") expect(state.index).toBe(resolvedIds().length - 1);
    }
  });
});

// ── Loop B: the overlay, the manifest and the map, held to the real files ───────────────────────────────────────────────

/** The lab text with its blockquote markers taken off and its line wraps joined, so a wrapped quotation matches on one line. */
const labFlat = labText.replace(/^> ?/gm, "").replace(/\s+/g, " ");
/** The manifest's comments as prose: the `#` markers off and the wraps joined. */
const manifestFlat = extensionYml.replace(/^\s*# ?/gm, "").replace(/\s+/g, " ");
const manifestLines = extensionYml.split("\n");

/** The command names extension.yml declares under `provides.commands`, in order. */
function manifestCommands(): string[] {
  const block = /^ {2}commands:\n([\s\S]*?)^ {2}(?:templates|scripts):/m.exec(extensionYml)?.[1] ?? "";
  return [...block.matchAll(/^\s+- name:\s*(\S+)/gm)].map((match) => match[1] ?? "");
}

/**
 * Each edit of the overlay as the map's inspector quotes it: its own lines, with comments and blank lines left out and the
 * list's two-space indent taken off.
 */
function editBlocks(source: string = overlayYml): string[][] {
  const blocks: string[][] = [];
  for (const line of source.slice(source.indexOf("\nedits:") + "\nedits:".length).split("\n")) {
    if (/^\s*(#.*)?$/.test(line)) continue;
    if (/^ {2}- insert_/.test(line)) blocks.push([]);
    blocks.at(-1)?.push(line.slice(2));
  }
  return blocks;
}

/** Each step of the base workflow as the lab lists it in section 23.1, the list's two-space indent taken off. */
function baseBlocks(): string[][] {
  const block = /```yaml\n([\s\S]*?)```/.exec(labText.slice(labText.indexOf("## 23.1")))?.[1] ?? "";
  const blocks: string[][] = [];
  for (const line of block.split("\n").slice(1)) {
    if (line.trim() === "") continue;
    if (/^ {2}- id:/.test(line)) blocks.push([]);
    blocks.at(-1)?.push(line.slice(2));
  }
  return blocks;
}

/** The `on_reject` values the lab's table says are accepted: the first cell of each row of the table in section 23.5. */
const labOnRejectValues = (): string[] => [...labText.matchAll(/^\| `(abort|retry|skip)`/gm)].map((match) => match[1] ?? "");

/**
 * What each stage refuses in a copy of the overlay, read from the text by the lab's rules and not from the projection: `add`
 * judges the ids, `resolve` the anchors against the lab's base listing, `run` each gate's `on_reject` against the lab's table.
 */
function oracleVerdicts(text: string): { add: boolean; resolve: boolean; run: boolean } {
  const slug = (value: string): boolean => /^[a-z0-9-]+$/.test(value);
  const edits = overlayEdits(text);
  return {
    add: slug(/^id:\s*(\S+)/m.exec(text)?.[1] ?? "") && slug(/^extends:\s*(\S+)/m.exec(text)?.[1] ?? ""),
    resolve: edits.every((edit) => baseSteps().some((step) => step.id === edit.anchor)),
    run: edits
      .filter((edit) => edit.kind === "gate")
      .every((edit) => labOnRejectValues().includes(edit.onReject ?? "abort")),
  };
}

describe("the overlay projection is the real overlay", () => {
  it("overlay.idExtendsAndFileName.areTheFixturesOwn", () => {
    expect(FIXTURE_OVERLAY.id).toBe(/^id:\s*(\S+)/m.exec(overlayYml)?.[1]);
    expect(FIXTURE_OVERLAY.extends).toBe(/^extends:\s*(\S+)/m.exec(overlayYml)?.[1]);
    expect(OVERLAY_FILE_NAME).toBe("contoso-stages.yml");
    mentions("labs/lab23.md", labText, `overlays/${OVERLAY_FILE_NAME}`);
  });

  it("overlay.edits.areTheFixturesFourInAuthoringOrder", () => {
    expect(
      FIXTURE_OVERLAY.edits.map((edit) => [edit.operation, edit.anchor, edit.stepId, edit.onReject]),
    ).toEqual(overlayEdits().map((edit) => [edit.operation, edit.anchor, edit.id, edit.onReject ?? null]));
  });

  it("overlay.baseStepIds.areTheSixTheLabListsInSection231", () => {
    expect([...BASE_STEP_IDS]).toEqual(baseSteps().map((step) => step.id));
  });

  it("overlay.resolveOrder.isTheOracleResolutionOfTheRealFiles", () => {
    expect(overlayResolveOrder(FIXTURE_OVERLAY)).toEqual(resolved().map((step) => step.id));
  });
});

describe("the three stage checks split the work as the lab's validation matrix does", () => {
  it("matrix.theLabTable.namesWhatEachCommandCatchesAndMisses", () => {
    mentions("labs/lab23.md", labText, "| `overlay add` | Manifest shape — dots in `id`, mixed edit forms, bad step ids | Bad anchors, bad `on_reject` |");
    mentions("labs/lab23.md", labText, "| `workflow resolve` | Anchors that don't match a base step | Bad `on_reject` |");
    mentions("labs/lab23.md", labText, "| `workflow run` | Step config — including `on_reject` | — |");
  });

  it("matrix.theRealOverlay.passesAllThreeStagesBothForTheOracleAndForTheChecks", () => {
    expect(oracleVerdicts(overlayYml)).toEqual({ add: true, resolve: true, run: true });
    expect([checkAdd(FIXTURE_OVERLAY).ok, checkResolve(FIXTURE_OVERLAY).ok, checkRun(FIXTURE_OVERLAY).ok]).toEqual([
      true,
      true,
      true,
    ]);
  });

  it("onReject.theAllowedValues.areTheThreeTheLabsTableGives", () => {
    expect([...ON_REJECT_VALUES].sort()).toEqual(["abort", "retry", "skip"]);
    expect(labOnRejectValues().sort()).toEqual([...ON_REJECT_VALUES].sort());
  });

  it("messages.theAnchorError.isTheLabsOwnWithEditNumbersCountedFromZero", () => {
    mentions(
      "labs/lab23.md",
      labFlat,
      "Error: Overlay 'contoso-stages' has invalid edits: - Edit 1: anchor 'epic' does not match any base step id.",
    );
    mentions("labs/lab23.md", labFlat, 'Edit indices are **zero-based**, so "Edit 1" is the second edit.');
    const refused = checkResolve({
      ...FIXTURE_OVERLAY,
      edits: FIXTURE_OVERLAY.edits.map((edit, i) => (i === 1 ? { ...edit, operation: "insert_after", anchor: "epic" } : edit)),
    });
    expect(refused.output.slice(0, 2).join(" ").replace(/\s+/g, " ")).toBe(
      "Error: Overlay 'contoso-stages' has invalid edits: - Edit 1: anchor 'epic' does not match any base step id.",
    );
  });

  it("messages.theOnRejectError.quotesTheLabAndTheBenchsOwnWording", () => {
    mentions("labs/lab23.md", labFlat, "'on_reject' must be 'abort', 'skip', or 'retry'");
    mentions("sim-terminal.ts", benchSource, "'on_reject' must be 'abort', 'skip', or 'retry' (found '");
    mentions("sim-terminal.ts", benchSource, "has invalid edits:");
    mentions("sim-terminal.ts", benchSource, "does not match any base step id.");
  });

  it("messages.aDotInAnId.isRejectedAsTheLabAndTheFixtureSayWithoutQuotingAMessage", () => {
    mentions("labs/lab23.md", labFlat, "a dot is rejected**, so `contoso.stages` is not a legal overlay id.");
    mentions("contoso-stages.yml", overlayYml, "`id` and `extends` accept lowercase letters, digits and hyphens only.");
    expect(labText).not.toMatch(/Invalid overlay|overlay id '/i);
    expect(checkAdd({ ...FIXTURE_OVERLAY, id: "contoso.stages" }).note).not.toBeNull();
  });
});

describe("the manifest projection is the real extension.yml", () => {
  it("excerpt.everyLine.isTheFilesOwnLineAtItsLineNumber", () => {
    for (const row of MANIFEST_EXCERPT) {
      expect(manifestLines[row.line - 1], `extension.yml line ${row.line}`).toBe(row.text);
    }
    expect(MANIFEST_EXCERPT.map((row) => row.line)).toEqual([...MANIFEST_EXCERPT.map((row) => row.line)].sort((a, b) => a - b));
  });

  it("extension.idAndCommands.areTheManifests", () => {
    expect(EXTENSION_ID).toBe(/^extension:\n\s+id:\s*(\S+)/m.exec(extensionYml)?.[1]);
    expect([...COMMAND_NAMES]).toEqual(manifestCommands());
    expect(manifestLines[EPIC_NAME_LINE - 1]).toBe(`    - name: ${COMMAND_NAMES[0]}`);
  });

  it("commands.theCountTheListShows.isTheLabsCommandsTwo", () => {
    mentions("labs/lab23.md", labText, "**Commands: 2**");
    expect(COMMAND_NAMES).toHaveLength(2);
    expect(declareReduce(declareInitial(), { type: "try-extension" }).attempt?.output.at(-1)).toBe(
      `${EXTENSION_ID} · Commands: 2`,
    );
  });

  it("namespace.theRule.isTheManifestsOwnCommentAndTheShortNameBreaksIt", () => {
    mentions("extension.yml", manifestFlat.toLowerCase(), NAMESPACE_RULE.replace(/\.$/, " above.").toLowerCase());
    expect(SHORT_EPIC_NAME.split(".")[1]).not.toBe(EXTENSION_ID);
    expect(COMMAND_NAMES.every((name) => name.split(".")[1] === EXTENSION_ID)).toBe(true);
    mentions("extension.yml", manifestFlat, `\`${SHORT_EPIC_NAME}\` is rejected at install with: Command '${SHORT_EPIC_NAME}' must use extension namespace '${EXTENSION_ID}'`);
  });

  it("namespace.theError.isTheLabsOwnAtInstall", () => {
    const error = `Validation Error: Command '${SHORT_EPIC_NAME}' must use extension namespace '${EXTENSION_ID}'`;

    mentions("labs/lab23.md", labFlat, error);
    expect(declareReduce(declareReduce(declareInitial(), { type: "shorten" }), { type: "try-extension" }).attempt?.output).toContain(error);
    mentions("labs/lab23.md", labFlat, "It fires at **install**, not when the YAML is parsed");
  });

  it("commands.theOnesTheLabTypes.areTheOnesTheSimulationShows", () => {
    for (const command of [EXTENSION_ADD, EXTENSION_LIST, `${BROKEN_COPY_ADD} --force`, OVERLAY_ADD, RESOLVE_COMMAND]) {
      mentions("labs/lab23.md", labText, command);
    }
    mentions("labs/lab23.md", labText, OVERLAY_INSTALLED_AT);
    mentions("labs/lab23.md", labFlat, `Extension '${EXTENSION_ID}' is already installed`);
    mentions("labs/lab23.md", labFlat, "without `--force` you'll just get");
  });
});

describe("the map's steps are the lab's steps", () => {
  const atTheMap = (): ReturnType<typeof mapNodes> =>
    mapNodes(
      (["try-extension", "add-overlay", "resolve"] as const).reduce(
        (state, type) => declareReduce(state, { type }),
        declareInitial(),
      ),
    );

  it("map.beforeResolve.isTheSixBaseStepsOfTheLabsListing", () => {
    expect(mapNodes(declareInitial()).map((node) => node.id)).toEqual(baseSteps().map((step) => step.id));
  });

  it("map.afterResolve.isTheOracleResolutionWithTheFourOverlayStepsAttributedToTheOverlay", () => {
    const nodes = atTheMap();

    expect(nodes.map((node) => node.id)).toEqual(resolved().map((step) => step.id));
    expect(nodes.filter((node) => node.layer === "overlay").map((node) => node.id)).toEqual(overlayEdits().map((edit) => edit.id));
    expect(nodes.filter((node) => node.attribution !== "base").every((node) => node.attribution === OVERLAY_SOURCE)).toBe(true);
    expect(nodes.filter((node) => node.kind === "gate").map((node) => node.id)).toEqual(
      resolved().filter((step) => step.kind === "gate").map((step) => step.id),
    );
  });

  it("facts.everyStep.hasAnExcerptAndNothingElseIsDescribed", () => {
    expect(Object.keys(NODE_FACTS).sort()).toEqual(resolved().map((step) => step.id).sort());
  });

  it("excerpts.theOverlaySteps.areTheFixturesEditsWithCommentsLeftOut", () => {
    const blocks = editBlocks();

    expect(blocks).toHaveLength(4);
    overlayEdits().forEach((edit, i) => {
      expect(NODE_FACTS[edit.id]?.excerpt, edit.id).toEqual(blocks[i]);
    });
  });

  it("excerpts.theBaseSteps.areTheLabsListingOfSection231", () => {
    const blocks = baseBlocks();

    expect(blocks).toHaveLength(6);
    baseSteps().forEach((step, i) => {
      expect(NODE_FACTS[step.id]?.excerpt, step.id).toEqual(blocks[i]);
    });
  });

  it("anchors.eachOverlayStep.isPlacedByTheEditAndAnchorTheFixtureWrites", () => {
    const placed = atTheMap().filter((node) => node.layer === "overlay");

    overlayEdits().forEach((edit, i) => {
      expect(placed.find((node) => node.id === edit.id)?.placedBy, edit.id).toEqual({
        edit: i,
        operation: edit.operation,
        anchor: edit.anchor,
      });
    });
    expect(atTheMap().filter((node) => node.layer === "base").every((node) => node.placedBy === null)).toBe(true);
  });

  it("reasons.theClaimsTheyMake.holdInTheRealFiles", () => {
    const edits = overlayEdits();
    // "Both front edits anchor on specify … both rear edits on implement", and the epic edit comes first.
    expect(edits.map((edit) => edit.anchor)).toEqual(["specify", "specify", "implement", "implement"]);
    mentions("labs/lab23.md", labFlat, "sibling edits sharing an anchor apply in authoring order".replace("sibling", "Sibling"));
    // review-epic's reason quotes the lab's error for an anchor on epic.
    mentions("labs/lab23.md", labFlat, "Edit 1: anchor 'epic' does not match any base step id.");
    expect(NODE_FACTS["review-epic"]?.why).toContain("Edit 1: anchor 'epic' does not match any base step id.");
    // The base listing writes no on_reject, and the lab's table makes abort the default.
    expect(baseBlocks().flat().some((line) => line.includes("on_reject"))).toBe(false);
    mentions("labs/lab23.md", labText, "| `abort` (default) |");
    // "The workflow ends on implement", with no gate after it.
    mentions("labs/lab23.md", labFlat, "**The workflow ends on `implement`.**");
    mentions("labs/lab23.md", labFlat, "There is no gate after implementation.");
  });
});

describe("the drill's three edits are single lines of the real overlay", () => {
  const overlayLines = overlayYml.split("\n");
  /** The overlay with one line replaced, as a learner's edit would leave it. */
  const withLine = (line: number, text: string): string =>
    overlayLines.map((existing, i) => (i === line - 1 ? text : existing)).join("\n");
  /** The line each edit of the overlay starts on, counted from 1. */
  const editStarts = overlayLines.flatMap((line, i) => (/^ {2}- insert_/.test(line) ? [i + 1] : []));
  const editNumberOfLine = (line: number): number => editStarts.filter((start) => start <= line).length - 1;

  it("edits.theLineBefore.isTheFixturesOwnLineAtItsNumber", () => {
    for (const edit of DRILL_EDITS) expect(overlayLines[edit.line - 1], `${edit.id}: line ${edit.line}`).toBe(edit.before);
  });

  it("edits.theEditedCopy.differsFromTheFixtureOnThatOneLineOnly", () => {
    for (const edit of DRILL_EDITS) {
      const edited = withLine(edit.line, edit.after).split("\n");
      const differing = edited.flatMap((line, i) => (line === overlayLines[i] ? [] : [i + 1]));

      expect(differing, edit.id).toEqual([edit.line]);
    }
  });

  it("edits.thePatchedModel.isWhatTheOracleReadsBackFromTheEditedText", () => {
    for (const edit of DRILL_EDITS) {
      const text = withLine(edit.line, edit.after);
      const patched = applyDrillEdit(FIXTURE_OVERLAY, edit.id);

      expect(patched.id, edit.id).toBe(/^id:\s*(\S+)/m.exec(text)?.[1]);
      expect(patched.extends, edit.id).toBe(/^extends:\s*(\S+)/m.exec(text)?.[1]);
      expect(
        patched.edits.map((e) => [e.operation, e.anchor, e.stepId, e.onReject]),
        edit.id,
      ).toEqual(overlayEdits(text).map((e) => [e.operation, e.anchor, e.id, e.onReject ?? null]));
    }
  });

  it("edits.theThreeChecks.agreeWithTheOracleAboutEachEditedText", () => {
    for (const edit of DRILL_EDITS) {
      const patched = applyDrillEdit(FIXTURE_OVERLAY, edit.id);

      expect(
        { add: checkAdd(patched).ok, resolve: checkResolve(patched).ok, run: checkRun(patched).ok },
        edit.id,
      ).toEqual(oracleVerdicts(withLine(edit.line, edit.after)));
    }
  });

  it("edits.eachIsCaughtAtExactlyOneStage", () => {
    const caught = DRILL_EDITS.map((edit) => {
      const verdicts = oracleVerdicts(withLine(edit.line, edit.after));
      return Object.entries(verdicts).flatMap(([stage, ok]) => (ok ? [] : [stage]));
    });

    expect(caught).toEqual([["add"], ["resolve"], ["run"]]);
  });

  it("edits.theAbout.namesTheOverlayEditTheLineBelongsTo", () => {
    expect(editStarts).toEqual([34, 42, 60, 68]);
    expect(DRILL_EDITS.map((edit) => editNumberOfLine(edit.line))).toEqual([-1, 1, 3]);
    expect(DRILL_EDITS.map((edit) => edit.about)).toEqual([
      "the overlay's id",
      "edit 1, the review-epic gate",
      "edit 3, the review-qa gate",
    ]);
    expect(overlayEdits()[1]?.id).toBe("review-epic");
    expect(overlayEdits()[3]?.id).toBe("review-qa");
  });

  it("edits.theSecondEdit.isTheOneTheLabsEditOneErrorNames", () => {
    mentions("labs/lab23.md", labFlat, "Edit indices are **zero-based**, so \"Edit 1\" is the second edit.");
    mentions("labs/lab23.md", labFlat, "`insert_after: epic`");
    mentions("contoso-stages.yml", overlayYml, "- insert_after: epic");
    mentions("labs/lab23.md", labFlat, "`on_reject: rework` is rejected");
    mentions("labs/lab23.md", labFlat, "The error appears at `specify workflow run`, not at `overlay add` or `resolve`.");
  });
});
