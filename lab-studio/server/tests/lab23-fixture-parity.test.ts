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

/**
 * Upstream-only parity test for Lab 23's workflow runner. The projection in sims/lab23/fixture.ts and the pure logic in
 * runner.ts are held to the real files they stand for: labs/fixtures/lab23 (the overlay, the extension manifest, the QA
 * template and the qa-review command), the lab's own text (labs/lab23.md) and its figure. The lab ships no helper scripts
 * for this stage, so the oracle here is a small reader for those files, written independently of the projection: it
 * resolves the overlay against the base workflow by the documented rules and the runner must agree with it.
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

/** The overlay's edits, in authoring order, read from the fixture with its comments taken out first. */
function overlayEdits(): Edit[] {
  const code = overlayYml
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
