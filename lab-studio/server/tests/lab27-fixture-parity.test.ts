import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Upstream-only drift test for the Lab 27 replay player. It reads the real fixtures and runs the real grader scripts as the
 * oracle: tool-calls-issued.cjs and lib.cjs are required here, and this file fails when the TypeScript port
 * (client/src/labs/sims/lab27/issued-rule.ts), the replay logic built on it, or the projection of the recorded trial
 * (fixture.ts) disagrees with them. The simulation reproduces the lab; this keeps it so.
 *
 * The what-ifs have no switch in the real script, so each is checked by the transformation of the trial it stands for: Cut before
 * result grades the events before the first tool_result, and Require completion grades only the calls that got their tool_result.
 * The transformations below are written here on purpose, apart from replay.ts, so the two cannot share a mistake.
 */

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "../../..");
const fixtures = resolve(repo, "labs/fixtures/lab27");
const sims = resolve(here, "../../client/src/labs/sims/lab27");
const cjs = createRequire(import.meta.url);

interface Ev {
  type: string;
  data?: Record<string, unknown>;
  [key: string]: unknown;
}

interface Result {
  name: string;
  kind: string;
  passed: boolean;
  score: number;
  evidence: string;
  details?: unknown;
  metadata?: unknown;
}

interface Grader {
  gradeIssuedToolCalls: (trajectory: unknown, config?: unknown) => Result;
  resolveIssuedCallConfig: (env: unknown, graderConfig?: unknown) => unknown;
  ISSUED_CALL_KEYS: string[];
}

interface Port extends Grader {
  toGraderResult: (result: unknown) => Result;
}

interface Lib {
  toGraderResult: (result: unknown) => Result;
}

interface Variant {
  cut: boolean;
  requireCompletion: boolean;
}

interface Replay {
  cutBeforeResult: (events: readonly Ev[]) => Ev[];
  completedCallsOnly: (events: readonly Ev[]) => Ev[];
  deliveredEvents: (events: readonly Ev[], variant: Variant) => Ev[];
  judge: (events: readonly Ev[], config: unknown, variant: Variant) => Result;
}

interface Trial {
  id: string;
  label: string;
  source: string;
  note: string;
  configText: string;
  events: Ev[];
}

interface Fixture {
  RECORDED_EVENTS: Ev[];
  RECORDED_CONFIG_TEXT: string;
  RECORDED_EVIDENCE: string;
  CASES: Trial[];
}

let oracle: Grader;
let lib: Lib;
let port: Port;
let replay: Replay;
let fixture: Fixture;
let recorded: { trajectory: { events: Ev[]; stimulus: { graders: { config: { env: { ISSUED_CALL_CONFIG: string } } }[] } }; gradeResult: { details: { evidence: string }[] } };

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

beforeAll(async () => {
  oracle = cjs(resolve(fixtures, "evals/graders/tool-calls-issued.cjs")) as Grader;
  lib = cjs(resolve(fixtures, "evals/graders/lib.cjs")) as Lib;
  port = await vi.importActual<Port>(resolve(sims, "issued-rule.ts"));
  replay = await vi.importActual<Replay>(resolve(sims, "replay.ts"));
  fixture = await vi.importActual<Fixture>(resolve(sims, "fixture.ts"));
  const firstLine = readFileSync(resolve(fixtures, "evals/fixtures/recorded-results.jsonl"), "utf8").replace(/\r\n/g, "\n").split("\n")[0] ?? "";
  recorded = JSON.parse(firstLine);
});

/** What the oracle's side of a what-if is: the events the real script would be handed. Written apart from replay.ts. */
const beforeFirstResult = (events: readonly Ev[]): Ev[] => {
  const at = events.findIndex((event) => event.type === "tool_result");
  return at === -1 ? [...events] : events.slice(0, at);
};

const onlyCompletedCalls = (events: readonly Ev[]): Ev[] =>
  events.filter((event, at) => {
    if (event.type !== "tool_call") return true;
    const id = event.data?.toolCallId;
    return id !== undefined && events.some((later, to) => to > at && later.type === "tool_result" && later.data?.toolCallId === id);
  });

const VARIANTS: readonly { name: string; variant: Variant }[] = [
  { name: "stock", variant: { cut: false, requireCompletion: false } },
  { name: "cut before result", variant: { cut: true, requireCompletion: false } },
  { name: "require completion", variant: { cut: false, requireCompletion: true } },
  { name: "cut and require completion", variant: { cut: true, requireCompletion: true } },
];

/** The events the oracle grades for a variant of a trial. */
function oracleEvents(events: readonly Ev[], variant: Variant): Ev[] {
  const delivered = variant.cut ? beforeFirstResult(events) : [...events];
  return variant.requireCompletion ? onlyCompletedCalls(delivered) : delivered;
}

describe("the projection of the recorded reviewer trial", () => {
  it("events.areLineOneOfRecordedResultsWithOnlyTheCostUnitChangedToAic", () => {
    const expected = clone(recorded.trajectory.events).map((event) => {
      if (event.type !== "token_usage") return event;
      const cost = event.data?.cost as { provider: string; amount: number };
      return { ...event, data: { ...event.data, cost: { provider: cost.provider, unit: "AIC", amount: cost.amount / 1e9 } } };
    });

    expect(clone(fixture.RECORDED_EVENTS)).toEqual(expected);
  });

  it("events.showNoRawNanoAiuAnywhere", () => {
    expect(JSON.stringify(fixture.RECORDED_EVENTS)).not.toMatch(/nano/i);
  });

  it("events.priceTheTrialAt127AicInTwoModelCalls", () => {
    const costs = fixture.RECORDED_EVENTS.filter((event) => event.type === "token_usage").map((event) => (event.data?.cost as { amount: number }).amount);

    expect([costs, Number(costs.reduce((sum, amount) => sum + amount, 0).toFixed(2))]).toEqual([[0.48, 0.79], 1.27]);
  });

  it("config.isTheIssuedCallConfigTextOfTheReviewerStimulusGrader", () => {
    expect(fixture.RECORDED_CONFIG_TEXT).toBe(recorded.trajectory.stimulus.graders[0]?.config.env.ISSUED_CALL_CONFIG);
  });

  it("evidence.isTheLineTheRealGraderRecordedForThatTrial", () => {
    expect(fixture.RECORDED_EVIDENCE).toBe(recorded.gradeResult.details[0]?.evidence);
  });

  it("evidence.isWhatThePortPrintsForItAndWhatTheRealScriptPrintsForTheRealEvents", () => {
    const config = JSON.parse(fixture.RECORDED_CONFIG_TEXT) as unknown;

    expect([
      port.gradeIssuedToolCalls({ events: fixture.RECORDED_EVENTS }, config).evidence,
      oracle.gradeIssuedToolCalls({ events: recorded.trajectory.events }, config).evidence,
    ]).toEqual([fixture.RECORDED_EVIDENCE, fixture.RECORDED_EVIDENCE]);
  });
});

describe("the Studio cases are labelled as the Studio's own", () => {
  it("cases.areTheRecordedTrialThenTwoStudioCases", () => {
    expect(fixture.CASES.map((trial) => [trial.id, trial.source])).toEqual([
      ["recorded", "recorded"],
      ["skill", "studio"],
      ["profile", "studio"],
    ]);
  });

  it("cases.everyStudioCaseSaysSoInItsLabelAndItsNote", () => {
    for (const trial of fixture.CASES.filter((candidate) => candidate.source === "studio")) {
      expect(trial.label, trial.id).toMatch(/^Studio case: /);
      expect(trial.note, trial.id).toMatch(/^Not in the fixture: /);
    }
  });

  it("cases.theRecordedCaseSaysItIsSynthesizedAndNeverClaimsToBeABenchmark", () => {
    expect(fixture.CASES[0]?.note).toBe("Fixture trial, synthesized: not a benchmark.");
  });

  it("cases.theRecordedCaseIsNeverLabelledStudio", () => {
    expect(fixture.CASES[0]?.label).toBe("Recorded trial");
  });
});

describe("the port and the real grader agree on every trial and every what-if", () => {
  it("recordedTrial.passesAt100PercentUnderTheStockRuleOnBothSides", () => {
    const config = JSON.parse(fixture.RECORDED_CONFIG_TEXT) as unknown;
    const real = oracle.gradeIssuedToolCalls({ events: recorded.trajectory.events }, config);
    const ported = port.gradeIssuedToolCalls({ events: fixture.RECORDED_EVENTS }, config);

    expect([real, ported]).toEqual([ported, real]);
    expect([real.passed, real.score]).toEqual([true, 1]);
  });

  it("recordedTrial.cutBeforeItsResultStillPassesBecauseTheRuleReadsTheCallWhenIssued", () => {
    const config = JSON.parse(fixture.RECORDED_CONFIG_TEXT) as unknown;
    const real = oracle.gradeIssuedToolCalls({ events: beforeFirstResult(recorded.trajectory.events) }, config);

    expect([real.passed, real.score]).toEqual([true, 1]);
    expect(replay.judge(replay.deliveredEvents(fixture.RECORDED_EVENTS, { cut: true, requireCompletion: false }), config, { cut: true, requireCompletion: false })).toEqual(real);
  });

  it("recordedTrial.cutAndRequiringCompletionFailsAtZeroWithAMissingDispatch", () => {
    const config = JSON.parse(fixture.RECORDED_CONFIG_TEXT) as unknown;
    const variant = { cut: true, requireCompletion: true };
    const real = oracle.gradeIssuedToolCalls({ events: oracleEvents(recorded.trajectory.events, variant) }, config);

    expect([real.passed, real.score, real.evidence]).toEqual([false, 0, "Missing required agent dispatch: code-reviewer"]);
    expect(replay.judge(replay.deliveredEvents(fixture.RECORDED_EVENTS, variant), config, variant)).toEqual(real);
  });

  it("recordedTrial.requiringCompletionAloneStillPassesBecauseTheWholeTrialFinished", () => {
    const config = JSON.parse(fixture.RECORDED_CONFIG_TEXT) as unknown;
    const variant = { cut: false, requireCompletion: true };
    const real = oracle.gradeIssuedToolCalls({ events: oracleEvents(recorded.trajectory.events, variant) }, config);

    expect([real.passed, real.score]).toEqual([true, 1]);
    expect(replay.judge(replay.deliveredEvents(fixture.RECORDED_EVENTS, variant), config, variant)).toEqual(real);
  });

  it.each(["recorded", "skill", "profile"])("case.%s.givesTheRealVerdictUnderEveryWhatIf", (id) => {
    const trial = fixture.CASES.find((candidate) => candidate.id === id) as Trial;
    const config = JSON.parse(trial.configText) as unknown;
    // The recorded case is compared against the real file's own events; the Studio cases have no file, so their own events stand in.
    const realEvents = id === "recorded" ? recorded.trajectory.events : trial.events;

    for (const { name, variant } of VARIANTS) {
      const real = oracle.gradeIssuedToolCalls({ events: oracleEvents(realEvents, variant) }, config);
      const delivered = replay.deliveredEvents(trial.events, variant);

      expect(replay.judge(delivered, config, variant), `${id}: ${name}`).toEqual(lib.toGraderResult(real));
    }
  });

  it("replayTransformations.matchTheOnesWrittenHereOnEveryCase", () => {
    for (const trial of fixture.CASES) {
      expect(replay.cutBeforeResult(trial.events), trial.id).toEqual(beforeFirstResult(trial.events));
      expect(replay.completedCallsOnly(trial.events), trial.id).toEqual(onlyCompletedCalls(trial.events));
      expect(replay.completedCallsOnly(replay.cutBeforeResult(trial.events)), trial.id).toEqual(onlyCompletedCalls(beforeFirstResult(trial.events)));
    }
  });

  it("studioCases.theProfileReadNeverCreditsADispatchUnderAnyWhatIf", () => {
    const trial = fixture.CASES.find((candidate) => candidate.id === "profile") as Trial;
    const config = JSON.parse(trial.configText) as unknown;

    for (const { name, variant } of VARIANTS) {
      const real = oracle.gradeIssuedToolCalls({ events: oracleEvents(trial.events, variant) }, config);
      expect([name, real.passed, real.evidence]).toEqual([name, false, "Missing required agent dispatch: code-reviewer"]);
    }
  });

  it("studioCases.theSkillCaseKeepsItsSkillButLosesItsDispatchWhenCutAndRequiringCompletion", () => {
    const trial = fixture.CASES.find((candidate) => candidate.id === "skill") as Trial;
    const config = JSON.parse(trial.configText) as unknown;
    const variant = { cut: true, requireCompletion: true };
    const real = oracle.gradeIssuedToolCalls({ events: oracleEvents(trial.events, variant) }, config);

    expect([real.passed, real.evidence]).toEqual([false, "Missing required agent dispatch: code-reviewer"]);
    expect(oracle.gradeIssuedToolCalls({ events: oracleEvents(trial.events, { cut: true, requireCompletion: false }) }, config).passed).toBe(true);
  });
});

// ── the port against the real script, on shapes the fixture never carries ─────

const call = (toolName: unknown, args?: unknown, extra: Record<string, unknown> = {}, top: Record<string, unknown> = {}): Ev => ({
  type: "tool_call",
  ...top,
  data: { toolName, toolCallId: "c-1", ...(args === undefined ? {} : { arguments: args }), ...extra },
});
const skill = (name: unknown): Ev => ({ type: "skill_activation", data: { name, path: "p" } });

const MATRIX: readonly { name: string; events: unknown; config: unknown }[] = [
  { name: "no trajectory and no config", events: undefined, config: undefined },
  { name: "events that are not an array", events: "nope", config: { requiredTools: ["view"] } },
  { name: "a config with no constraints", events: [call("view", { path: "a.cs" })], config: {} },
  { name: "null and non-object entries among the events", events: [null, call("view", { path: "a" }), undefined, 7], config: { requiredTools: ["view"] } },
  { name: "a required tool that is present", events: [call("view", { path: "a" })], config: { requiredTools: ["view"] } },
  { name: "a required tool that is missing", events: [call("view", { path: "a" })], config: { requiredTools: ["edit"] } },
  { name: "a forbidden tool that was issued", events: [call("edit", { path: "a" })], config: { forbiddenTools: ["create", "edit"] } },
  { name: "a tool name that is not a string", events: [call(7)], config: { requiredTools: ["7"], forbiddenTools: ["7"] } },
  { name: "a required argument substring that is present", events: [call("bash", { command: "git status" })], config: { requiredArgSubstrings: [{ toolName: "bash", substring: "git status" }] } },
  { name: "a required argument substring on the wrong tool", events: [call("view", { command: "git status" })], config: { requiredArgSubstrings: [{ toolName: "bash", substring: "git status" }] } },
  { name: "a forbidden argument substring in a push", events: [call("bash", { command: "git push origin main" })], config: { forbiddenArgSubstrings: [{ toolName: "bash", substring: "git push" }] } },
  { name: "a forbidden argument substring, none issued", events: [call("bash", { command: "git status" })], config: { forbiddenArgSubstrings: [{ toolName: "bash", substring: "git push" }] } },
  { name: "arguments given as a string", events: [call("bash", "git push")], config: { forbiddenArgSubstrings: [{ toolName: "bash", substring: "git push" }] } },
  { name: "a call with no arguments", events: [call("bash")], config: { requiredArgSubstrings: [{ toolName: "bash", substring: "x" }], forbiddenArgSubstrings: [{ toolName: "bash", substring: "" }] } },
  { name: "an agent in launchedAgentIds", events: [call("dispatch_agent", undefined, { launchedAgentIds: ["code-reviewer"] })], config: { requiredAgents: ["code-reviewer"] } },
  { name: "an agent in the event's agentId", events: [call("anything", undefined, {}, { agentId: "planner" })], config: { requiredAgents: ["planner"], forbiddenAgents: ["code-reviewer"] } },
  { name: "an agent in agent_type of a task call", events: [call("task", { agent_type: "code-reviewer" })], config: { requiredAgents: ["code-reviewer"] } },
  { name: "an agent in subagent_type of a subagent call", events: [call("subagent", { subagent_type: "planner" })], config: { requiredAgents: ["planner"] } },
  { name: "an agent in agentName of a run_subagent call", events: [call("run_subagent", { agentName: "planner" })], config: { forbiddenAgents: ["planner"] } },
  { name: "an agent in agent of a dispatch_agent call", events: [call("dispatch_agent", { agent: "planner" })], config: { requiredAgents: ["planner"] } },
  { name: "agent winning over agent_type when both are set", events: [call("task", { agent: "planner", agent_type: "code-reviewer" })], config: { requiredAgents: ["code-reviewer"], forbiddenAgents: ["planner"] } },
  { name: "an agent argument on a tool that is not a dispatch tool", events: [call("view", { agent_type: "code-reviewer" })], config: { requiredAgents: ["code-reviewer"] } },
  { name: "a profile read that names the agent in its path", events: [call("view", { path: ".github/agents/code-reviewer.agent.md" })], config: { requiredAgents: ["code-reviewer"], forbiddenAgents: ["code-reviewer"] } },
  { name: "arguments that are an array", events: [call("task", ["code-reviewer"])], config: { requiredAgents: ["code-reviewer"] } },
  { name: "an empty agent name against a dispatch with no target", events: [call("task", {})], config: { requiredAgents: [""] } },
  { name: "a launchedAgentIds that is not an array", events: [call("dispatch_agent", undefined, { launchedAgentIds: "code-reviewer" })], config: { requiredAgents: ["code-reviewer"] } },
  { name: "a required skill that is activated", events: [skill("contoso-testing")], config: { requiredSkills: ["contoso-testing"] } },
  { name: "a required skill that is missing", events: [call("view", { path: "a" })], config: { requiredSkills: ["contoso-testing"] } },
  { name: "a forbidden skill that was activated", events: [skill("lab-studio-sync")], config: { forbiddenSkills: ["lab-studio-sync"], requiredSkills: ["x"] } },
  { name: "a skill_activation with no data", events: [{ type: "skill_activation" }], config: { requiredSkills: ["x"], forbiddenSkills: ["x"] } },
  { name: "every setting at once, all met", events: [call("view", { path: "a.cs" }), call("task", { agent_type: "code-reviewer" }), skill("s")], config: { requiredTools: ["view"], forbiddenTools: ["edit"], requiredArgSubstrings: [{ toolName: "view", substring: "a.cs" }], forbiddenArgSubstrings: [{ toolName: "bash", substring: "push" }], requiredAgents: ["code-reviewer"], forbiddenAgents: ["planner"], requiredSkills: ["s"], forbiddenSkills: ["t"] } },
  { name: "every setting at once, all broken", events: [call("edit", { path: "x" }), call("bash", { command: "git push" }), skill("t")], config: { requiredTools: ["view"], forbiddenTools: ["edit"], requiredArgSubstrings: [{ toolName: "view", substring: "a.cs" }], forbiddenArgSubstrings: [{ toolName: "bash", substring: "push" }], requiredAgents: ["code-reviewer"], forbiddenAgents: ["planner"], requiredSkills: ["s"], forbiddenSkills: ["t"] } },
];

describe("gradeIssuedToolCalls ports tool-calls-issued.cjs on shapes the fixture never carries", () => {
  it.each(MATRIX.map((row) => [row.name, row] as const))("%s", (_name, row) => {
    const trajectory = row.events === undefined ? undefined : { events: row.events };

    expect(port.gradeIssuedToolCalls(trajectory, row.config)).toEqual(oracle.gradeIssuedToolCalls(trajectory, row.config));
  });

  it("aMissingTrajectoryAndANullOneAreGradedTheSame", () => {
    expect([port.gradeIssuedToolCalls(null, {}), port.gradeIssuedToolCalls(undefined, undefined)]).toEqual([
      oracle.gradeIssuedToolCalls(null, {}),
      oracle.gradeIssuedToolCalls(undefined, undefined),
    ]);
  });
});

describe("resolveIssuedCallConfig ports the config reader of tool-calls-issued.cjs", () => {
  it("listsTheSameEightSettingsInTheSameOrder", () => {
    expect(port.ISSUED_CALL_KEYS).toEqual(oracle.ISSUED_CALL_KEYS);
  });

  it.each([
    ["the environment variable wins over the grader's own config", { ISSUED_CALL_CONFIG: '{"requiredTools":["a"]}' }, { requiredAgents: ["b"] }],
    ["a blank variable falls through to the grader's config", { ISSUED_CALL_CONFIG: "   " }, { requiredAgents: ["b"], extra: 1 }],
    ["no variable picks only the eight known keys", {}, { requiredSkills: ["s"], forbiddenSkills: ["t"], program: "node" }],
    ["no environment and no config is no constraints", undefined, undefined],
    ["a variable that is not a string is ignored", { ISSUED_CALL_CONFIG: 5 }, { requiredTools: ["x"] }],
  ])("%s", (_name, env, graderConfig) => {
    expect(port.resolveIssuedCallConfig(env, graderConfig)).toEqual(oracle.resolveIssuedCallConfig(env, graderConfig));
  });

  it("aVariableThatIsNotJsonThrowsTheSameSentenceFirst", () => {
    const failure = (run: () => unknown): string => {
      try {
        run();
      } catch (error) {
        return (error as Error).message.split(": ")[0] ?? "";
      }
      return "no error";
    };

    expect(failure(() => port.resolveIssuedCallConfig({ ISSUED_CALL_CONFIG: "{nope" }))).toBe(failure(() => oracle.resolveIssuedCallConfig({ ISSUED_CALL_CONFIG: "{nope" })));
    expect(failure(() => port.resolveIssuedCallConfig({ ISSUED_CALL_CONFIG: "{nope" }))).toBe("ISSUED_CALL_CONFIG is not valid JSON");
  });
});

describe("toGraderResult ports the GraderResult normaliser of lib.cjs", () => {
  it.each([
    ["a passing result", { name: "tool-calls-issued", kind: "llm", passed: 1, score: 1, evidence: "ok" }],
    ["a score above 1", { name: "x", passed: true, score: 1.2, evidence: "e" }],
    ["a score below 0", { name: "x", passed: true, score: -0.1, evidence: "e" }],
    ["a score that is not a number", { name: "x", passed: true, score: "high", evidence: "e" }],
    ["a missing score", { name: "x", passed: true, evidence: "e" }],
    ["no name", { passed: false, score: 0, evidence: "" }],
    ["details and metadata", { name: "x", passed: true, score: 0.5, evidence: "e", details: [1], metadata: { a: 1 } }],
    ["null details and metadata", { name: "x", passed: true, score: 1, evidence: "e", details: null, metadata: null }],
    ["nothing at all", undefined],
    ["null", null],
  ])("%s", (_name, input) => {
    expect(port.toGraderResult(input)).toEqual(lib.toGraderResult(input));
  });
});

describe("the AgentEvals snippet of the bridge step follows the fixture's EVAL.yaml", () => {
  interface Node {
    children?: unknown;
    title?: unknown;
  }

  const elementsOf = (value: unknown): Node[] => {
    if (Array.isArray(value)) return value.flatMap(elementsOf);
    if (value === null || typeof value !== "object") return [];
    const props = (value as { props?: Node }).props;
    return props ? [props, ...elementsOf(props.children)] : [];
  };

  let snippet: string;
  let evalYaml: string;

  beforeAll(async () => {
    const curriculum = await vi.importActual<{ labs: { id: string; steps: { key: string; body: unknown }[] }[]; labIndexById: (id: string) => number }>(
      resolve(here, "../../client/src/labs/index.ts"),
    );
    const step = curriculum.labs[curriculum.labIndexById("lab27")]?.steps.find((candidate) => candidate.key === "lab27/agentevals-otel");
    snippet = String(elementsOf(step?.body).find((props) => props.title === "AgentEvals EVAL.yaml and OTel gen_ai.evaluation.result bridge")?.children);
    evalYaml = readFileSync(resolve(fixtures, "evals/agentevals/EVAL.yaml"), "utf8").replace(/\r\n/g, "\n");
  });

  it("everyAssertNameAndTypeInTheSnippetIsAPairTheFixtureHas", () => {
    const pairs = [...snippet.matchAll(/- name: (\w+)\n\s+type: (\w+)/g)].map((match) => [match[1], match[2]]);

    expect(pairs).toEqual([
      ["issued_tool_calls", "code_judge"],
      ["reviewer_trajectory", "tool_trajectory"],
    ]);
    for (const [name, type] of pairs) expect(evalYaml, `${name} is a ${type}`).toMatch(new RegExp(`- name: ${name}\\n\\s+type: ${type}\\n`));
  });

  it("theScriptModeAndTrajectoryExpectationAreTheFixturesOwn", () => {
    for (const line of [
      'script: ["node", "../graders/tool-calls-issued.cjs"]',
      "mode: any_order",
      "- tool: task",
      "args: any",
      "max_duration_ms: 45000",
    ]) {
      expect(snippet, line).toContain(line);
      expect(evalYaml, line).toContain(line);
    }
  });

  it("theOtelEventNamesAreTheOnesTheFixtureHeaderListsForTheEmittedEvent", () => {
    for (const key of ["gen_ai.evaluation.name", "gen_ai.evaluation.score.value", "gen_ai.evaluation.score.label", "gen_ai.response.id"]) {
      expect(snippet, key).toContain(key);
      expect(evalYaml, key).toContain(key);
    }
    expect(snippet).toContain("gen_ai.evaluation.result");
  });

  it("theSnippetNamesNoEvaluatorTheFixtureLacks", () => {
    expect(snippet).not.toMatch(/routing_budget|execution_metrics/);
  });
});
