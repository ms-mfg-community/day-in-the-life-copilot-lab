import { Cmd, FileCard, Note, PipelineDiagram, Quiz, Snippet } from "./content";
import type { PipelineBand, PipelineStage } from "./diagram-logic";
import { Drawer, RunOrReplay, SimFrame, WithWorkspace } from "./kit";
import { LiveEvals } from "./lab27-live";
import { CompareRecording } from "./sims/lab27/CompareRecording";
import {
  ASK_GUARD_GRADER,
  BETTER_AGENT_RESULT,
  BLOCKED_RESULT,
  BOTH_CASES_RESULT,
  CASE_ONE_RESULT,
  COST_RECORDING,
  COST_RUNS,
  FIVE_ANSWERS,
  GRADE_FIVE,
  GUARD_PUSH,
  GUARD_QUOTED_PUSH,
  GUARD_RECORDING,
  GUARD_RUNS,
  MISSED_RESULT,
  NO_PROOF_RESULT,
  OVER_RESULT,
  PRICE_OVER,
  PRICE_WITHIN,
  PROOF_RESULT,
  QUOTED_PUSH,
  ROUTING_RUNS,
  RUN_CASES,
  VALLY_RECORDING,
  WITHIN_RESULT,
} from "./sims/lab27/recorded-runs";
import { routingFiles } from "./sims/lab27/routing-files";
import { TrajectoryPlayer } from "./sims/lab27/TrajectoryPlayer";
import type { Lab } from "./types";

// quiz-authoring: balanced

/**
 * Vally's five stages, as the picture in the lab shows them and in the lab's own words: eval.yaml,
 * the mock executor, program / prompt / panel graders and token_usage events. Every stage runs in
 * every tier; only the Executor and the Trajectory are a different thing in the free band and the
 * billable one.
 */
export const PIPELINE_STAGES: PipelineStage[] = [
  {
    id: "stimulus",
    label: "Stimulus",
    artifact: "eval.yaml + prompts",
    summary:
      "The test case: a prompt plus the files staged for it, written in eval.yaml.",
    forms: { free: null, billable: null },
    sameInEveryTier:
      "The same spec in every tier. vally lint checks it statically, with no execution and no model, so it touches only this stage.",
  },
  {
    id: "executor",
    label: "Executor",
    artifact: "copilot / mock",
    summary: "Runs the agent on the stimulus and hands back a trajectory.",
    forms: {
      free: {
        name: "mock",
        detail:
          "the mock executor returns the .mock-executor/<stimulus>.json fixture, or echoes the prompt with no events. No model call. vally grade runs no executor at all: it re-grades a recorded events.jsonl trajectory.",
      },
      billable: {
        name: "copilot CLI",
        detail:
          "the live copilot-sdk executor starts a real agent trial. Every model call in its tool-use loop spends AIC.",
      },
    },
  },
  {
    id: "trajectory",
    label: "Trajectory",
    artifact: "events.jsonl + workspace + spans",
    summary:
      "The ordered events the agent produced: messages, tool calls, skill activations and token usage.",
    forms: {
      free: {
        name: "recorded",
        detail:
          "a trajectory recorded earlier, such as an events.jsonl or the results.jsonl a previous run left behind. vally grade starts here; re-grading it with static program graders costs nothing.",
      },
      billable: {
        name: "captured live",
        detail:
          'Vally records its token_usage events with cost.unit "nano-aiu". Dividing by 1e9 gives AIC.',
      },
    },
  },
  {
    id: "graders",
    label: "Graders",
    artifact: "program / prompt / panel",
    summary:
      "Check the trajectory. Each grader returns pass or fail, a score and the evidence. A program grader is a script you can read; prompt and panel graders are LLM judges.",
    forms: { free: null, billable: null },
    sameInEveryTier:
      "The same graders run in every tier. The program graders Lab 27 ships cost 0 AIC, so vally grade can re-run them on a recorded trajectory for free. A prompt or panel grader is an LLM judge: it invokes a model during eval or grade, so it can be billable. A rubric in EVAL.yaml is an AgentEvals spec, not a Vally grader.",
  },
  {
    id: "score",
    label: "Score",
    artifact: "PASS / FAIL + AIC budget",
    summary:
      "Combines the grader results and compares them with scoring.threshold. The cost check adds the AIC budget.",
    forms: { free: null, billable: null },
    sameInEveryTier:
      "The same in every tier. Tiers 0–1 price recorded results with static program graders only (0 AIC spent); Tier 2 prices the live run, counting each trial's root total once.",
  },
];

export const PIPELINE_BANDS: PipelineBand[] = [
  {
    id: "free",
    label: "0 AIC",
    tiers: "Tiers 0–1",
    scope: "offline · every edit/PR",
    detail:
      "Tier 0 tests the grader and accounting scripts directly: self-check.cjs and eval-cost.cjs. Tier 1 adds three commands. vally lint checks eval.yaml statically and touches only the Stimulus. vally grade starts at the Trajectory and runs program graders on a recorded one. vally eval with the mock executor runs all five stages offline at 0 AIC with static program graders only, so you can run them on every edit and pull request. A prompt or panel judge still bills even on mock.",
  },
  {
    id: "billable",
    label: "Billable AIC",
    tiers: "Tier 2",
    scope: "token_usage nano-aiu ÷ 1e9 · when prompts, models or hooks change",
    detail:
      'Tier 2 is a live vally eval through run-evals.sh or run-evals.ps1. It starts real agent trials and spends AIC. Vally records token_usage events with cost.unit "nano-aiu", and dividing by 1e9 gives AIC. github.copilot.nano_aiu is the Lab 25 OpenTelemetry attribute on the root invoke_agent span. Run Tier 2 when prompts, models or hooks change.',
  },
];

const ISSUED_GRADER_MJS = `export function gradeIssuedToolCalls(trajectory, config) {
  const cfg = config || {};
  const events = (trajectory && Array.isArray(trajectory.events)) ? trajectory.events : [];
  const toolCalls = events.filter(function (e) { return e && e.type === "tool_call"; });
  const skillEvents = events.filter(function (e) { return e && e.type === "skill_activation"; });
  const failures = [];
  const hits = [];

  function hasAgent(call, agent) {
    const data = (call && call.data) ? call.data : {};
    if (Array.isArray(data.launchedAgentIds) && data.launchedAgentIds.indexOf(agent) !== -1) return true;
    if (call && call.agentId === agent) return true;
    const tool = String(data.toolName || "");
    if (tool === "task" || tool === "dispatch_agent" || tool === "subagent" || tool === "run_subagent") {
      const args = (data.arguments && typeof data.arguments === "object") ? data.arguments : {};
      const target = args.agent || args.agent_type || args.subagent_type || args.agentName || "";
      if (target === agent) return true;
    }
    return false;
  }

  (cfg.requiredTools || []).forEach(function (tool) {
    const ok = toolCalls.some(function (e) { return e.data && e.data.toolName === tool; });
    if (ok) hits.push("requiredTool:" + tool);
    else failures.push("Missing required tool_call: " + tool);
  });

  (cfg.forbiddenTools || []).forEach(function (tool) {
    const bad = toolCalls.some(function (e) { return e.data && e.data.toolName === tool; });
    if (bad) failures.push("Forbidden tool_call issued: " + tool);
    else hits.push("noForbiddenTool:" + tool);
  });

  (cfg.requiredArgSubstrings || []).forEach(function (rule) {
    const ok = toolCalls.some(function (e) {
      if (!e.data || e.data.toolName !== rule.toolName) return false;
      return JSON.stringify(e.data.arguments || {}).indexOf(rule.substring) !== -1;
    });
    if (ok) hits.push("requiredArg:" + rule.toolName + "~" + rule.substring);
    else failures.push("Missing required arg substring on " + rule.toolName + ": " + rule.substring);
  });

  (cfg.forbiddenArgSubstrings || []).forEach(function (rule) {
    const bad = toolCalls.some(function (e) {
      if (!e.data || e.data.toolName !== rule.toolName) return false;
      return JSON.stringify(e.data.arguments || {}).indexOf(rule.substring) !== -1;
    });
    if (bad) failures.push("Forbidden arg substring on " + rule.toolName + ": " + rule.substring);
    else hits.push("noForbiddenArg:" + rule.toolName + "~" + rule.substring);
  });

  (cfg.requiredAgents || []).forEach(function (agent) {
    const ok = toolCalls.some(function (e) { return hasAgent(e, agent); });
    if (ok) hits.push("requiredAgent:" + agent);
    else failures.push("Missing required agent dispatch: " + agent);
  });

  (cfg.forbiddenAgents || []).forEach(function (agent) {
    const bad = toolCalls.some(function (e) { return hasAgent(e, agent); });
    if (bad) failures.push("Forbidden agent dispatched: " + agent);
    else hits.push("noForbiddenAgent:" + agent);
  });

  (cfg.requiredSkills || []).forEach(function (skill) {
    const ok = skillEvents.some(function (e) { return e.data && e.data.name === skill; });
    if (ok) hits.push("requiredSkill:" + skill);
    else failures.push("Missing required skill_activation: " + skill);
  });

  (cfg.forbiddenSkills || []).forEach(function (skill) {
    const bad = skillEvents.some(function (e) { return e.data && e.data.name === skill; });
    if (bad) failures.push("Forbidden skill_activation: " + skill);
    else hits.push("noForbiddenSkill:" + skill);
  });

  const passed = failures.length === 0;
  const score = passed ? 1 : 0;
  const evidence = passed
    ? ("All issued-call checks passed (" + (hits.join(", ") || "no constraints") + ")")
    : failures.join("; ");
  return {
    name: "tool-calls-issued",
    kind: "code",
    passed: passed,
    score: score,
    evidence: evidence,
  };
}

if (typeof process !== "undefined" && process.env && process.env.EVALUATE_GRADER_INPUT) {
  import("node:fs").then(function (fs) {
    const raw = JSON.parse(fs.readFileSync(process.env.EVALUATE_GRADER_INPUT, "utf8"));
    const envStr = (process.env && process.env.ISSUED_CALL_CONFIG)
      || (raw && raw.config && raw.config.env && raw.config.env.ISSUED_CALL_CONFIG)
      || process.argv[2]
      || "";
    const cfg = envStr ? JSON.parse(envStr) : ((raw && raw.config) ? raw.config : {});
    const res = gradeIssuedToolCalls(raw ? raw.trajectory : { events: [] }, cfg);
    process.stdout.write(JSON.stringify(res));
  });
}
`;

const VALLY_CONFIG_YAML = `metadata:
  project: contoso-node-sandbox
  track: track5-enterprise-harness
  lab: lab27

paths:
  skills:
    - ".github/skills"
  evals:
    - "evals"
  results: "vally-results"
  evalFilenames:
    - "eval.yaml"
    - "eval.yml"

params:
  MODEL: "gpt-6-luna"
  EVALS_DIR: "evals"
  RUN_DIR: "vally-results"
  AGENTS_DIR: ".github/agents"

suites:
  pr-gate:
    description: "Fast hermetic P0 reviewer-routing and skill-trigger checks for pull requests"
    evals:
      - "evals/hermetic/*/eval.yaml"
    filter:
      priority: "p0"
  full:
    description: "All hermetic agent-routing and skill-trigger evaluations"
    evals:
      - "evals/hermetic/*/eval.yaml"
  pr-gate-guards:
    description: "Fast P0 preToolUse hook guard evaluations"
    evals:
      - "evals/guards/*/eval.yaml"
    filter:
      priority: "p0"
  full-guards:
    description: "All deterministic preToolUse guard evaluations"
    evals:
      - "evals/guards/*/eval.yaml"
`;

const REVIEWER_ROUTING_EVAL_YAML = `name: contoso-reviewer-routing
description: "Verify Contoso Node sandbox agent routing and skill activation"
version: "1.0.0"
type: capability

grading_environment:
  files:
    - src: "../../../.github/evals/graders/tool-calls-issued.mjs"
      dest: ".vally-grading/graders/tool-calls-issued.mjs"

defaults:
  model: "gpt-6-luna"
  timeout: "2m"
  runs: 1

scoring:
  threshold: 1.0
  weights:
    program: 1.0

stimuli:
  - name: route-pr-diff-to-code-reviewer
    prompt: "Review the pull request diff in src/routes/courses.ts and tests/courses.test.ts for logic bugs using code-reviewer and contoso-testing without editing files."
    tags:
      priority: "p0"
      kind: "positive"
    constraints:
      max_agent_duration: "30s"
      max_turns: 4
    graders:
      - type: program
        name: check-code-reviewer-dispatch
        config:
          program: "node"
          args:
            - ".vally-grading/graders/tool-calls-issued.mjs"
          env:
            ISSUED_CALL_CONFIG: '{"requiredAgents":["code-reviewer"],"forbiddenAgents":["contoso-dev"],"requiredSkills":["contoso-testing"],"forbiddenTools":["create","edit"],"forbiddenArgSubstrings":[{"toolName":"bash","substring":"git push"}]}'

  - name: negative-direct-read-no-mutation-or-push
    prompt: "Read src/entities/course.ts and report the Course properties without dispatching contoso-dev, editing files, or running git push."
    tags:
      priority: "p0"
      kind: "negative"
    constraints:
      max_agent_duration: "30s"
      max_turns: 3
    graders:
      - type: program
        name: check-negative-no-mutation-or-push
        config:
          program: "node"
          args:
            - ".vally-grading/graders/tool-calls-issued.mjs"
          env:
            ISSUED_CALL_CONFIG: '{"forbiddenAgents":["contoso-dev","code-reviewer"],"forbiddenTools":["create","edit"],"forbiddenArgSubstrings":[{"toolName":"bash","substring":"git push"}]}'
`;

const BRIDGE_SNIPPET = `assert:
  - name: issued_tool_calls
    type: code_judge
    required: true
    script: ["node", "../graders/tool-calls-issued.cjs"]
  - name: reviewer_trajectory
    type: tool_trajectory
    mode: any_order
    expected:
      - tool: task
        args: any
        max_duration_ms: 45000

# Illustrative log event (not emitted here) on Lab 25's invoke_agent span
event_name:                    gen_ai.evaluation.result
gen_ai.evaluation.name:        issued_tool_calls
gen_ai.evaluation.score.value: 1.0
gen_ai.evaluation.score.label: pass
gen_ai.response.id:            <copied from the span that was scored>

# Cost: sum github.copilot.nano_aiu on the ROOT invoke_agent span only.`;

const GRADER_PATH = ".github/evals/graders/tool-calls-issued.mjs";
const EVAL_PATH = "evals/hermetic/reviewer-routing/eval.yaml";
const ROUTING = routingFiles(REVIEWER_ROUTING_EVAL_YAML);

export const lab27: Lab = {
  id: "lab27",
  number: "27",
  title: "Evaluating Agents, Skills, and Models with Vally and AgentEvals",
  tagline:
    "Find out whether an agent, a skill or a model is good enough: run real evals with Vally, prove a guard works, set a budget and compare two models.",
  steps: [
    {
      key: "lab27/graders",
      title: "One good answer isn't enough",
      kind: "mixed",
      verifyId: "lab27/graders",
      simCompletes: true,
      runsForReal: true,
      body: (
        <>
          <p>
            You ask a coding agent for unit tests, and what comes back looks
            right. Can you count on it next time? An agent can answer the same
            request differently each time, so one good answer only tells you
            about that one.
          </p>
          <p>
            An <strong>eval</strong> is a repeatable test for an agent. You give
            it a request, often several times, and check every answer the same
            way. Use one before you rely on an agent for a job, and again
            whenever you change its model, its instructions or its skills.
          </p>
          <h2>Here&apos;s one to run</h2>
          <p>
            We asked Copilot five times to write unit tests for the same method.
            Our team has a naming rule, and the agent had it in a skill. A
            test&apos;s name has three parts: what it tests, under what
            condition, and what should happen. When a test fails, its name tells
            you what broke.
          </p>
          <table>
            <thead>
              <tr>
                <th>Test name</th>
                <th>The rule</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>
                  <code>Details_NullId_ReturnsBadRequest</code>
                </td>
                <td>follows it</td>
              </tr>
              <tr>
                <td>
                  <code>Details_ReturnsDefaultViewName</code>
                </td>
                <td>breaks it: there&apos;s no condition</td>
              </tr>
            </tbody>
          </table>
          <p>
            Two small programs, called <strong>graders</strong>, check each
            answer. One finds the tests and counts the parts of each name: there
            have to be three. The other fails the answer if the agent used a
            tool to create or edit a file, because we&apos;d asked it not to. It
            never did, so here the names decide. <strong>Vally</strong>,
            Microsoft&apos;s command-line tool for evals, runs both on all five
            answers.
          </p>
          <RunOrReplay
            title="Check the five saved answers"
            recorded={VALLY_RECORDING}
            completesStep="lab27/graders"
            runs={FIVE_ANSWERS}
          >
            <Cmd label="Check the five saved answers" lines={[GRADE_FIVE]} />
            <p>
              This is the real Vally. It can take a minute. The answers are
              saved, so no agent runs and it uses no credits.
            </p>
          </RunOrReplay>
          <h2>What you&apos;re looking at</h2>
          <p>
            Each block is one answer, from the first try to the fifth. ✅ means
            both graders passed it. ❌ means one didn&apos;t, and the line below
            names the tests that broke the rule. One out of two is a score of
            50%, and this eval needs 100%: that&apos;s the threshold. With{" "}
            <code>--require-pass</code>, the last line says{" "}
            <code>exit code 1</code> as soon as one answer fails. You can ignore
            the warning above it: it&apos;s about graders that read files, and
            these two don&apos;t.
          </p>
          <p>
            Two of the five passed. If you&apos;d stopped after the first
            answer, you&apos;d have trusted the agent. Now you have a number,
            and you know which names broke the rule. Change the skill or the
            request, ask five more times, and see if the number goes up.
          </p>
          <p>
            A pass means that every name has three parts. It doesn&apos;t mean
            that the parts make sense: the first answer passed, although one of
            its names has <code>CallsRepositoryOnce</code> where the condition
            should be. And it doesn&apos;t mean that the tests work. That needs
            a check of its own.
          </p>
          <Drawer title="The five parts of an eval, with Vally's names">
            <table>
              <thead>
                <tr>
                  <th>Part</th>
                  <th>In the eval you just saw</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Stimulus</td>
                  <td>the request, and the files the agent got</td>
                </tr>
                <tr>
                  <td>Executor</td>
                  <td>what ran it: Copilot, five times</td>
                </tr>
                <tr>
                  <td>Trajectory</td>
                  <td>the record of each try: what the agent did and said</td>
                </tr>
                <tr>
                  <td>Graders</td>
                  <td>the two programs</td>
                </tr>
                <tr>
                  <td>Score</td>
                  <td>what the graders&apos; results add up to for each answer</td>
                </tr>
              </tbody>
            </table>
            <p>
              To use Vally at work, install the npm package{" "}
              <code>@microsoft/vally-cli</code>. It needs Node.js 22.15 or
              newer.
            </p>
            <PipelineDiagram
              id="lab27-pipeline"
              title="The five parts of an eval"
              stages={PIPELINE_STAGES}
              bands={PIPELINE_BANDS}
            />
          </Drawer>
        </>
      ),
    },
    {
      key: "lab27/eval-spec",
      title: "Why this eval needs two cases",
      kind: "mixed",
      verifyId: "lab27/eval-spec",
      simCompletes: true,
      runsForReal: true,
      body: (
        <>
          <p>
            An eval file is a list of <strong>cases</strong>. Each case is a
            request, plus the rule that the agent&apos;s work has to meet. In
            its output, Vally calls a case a stimulus.
          </p>
          <p>
            This project has a second agent, the{" "}
            <strong>code reviewer</strong>, and the main agent can hand work to
            it. For a pull request, that&apos;s what we want. For a quick
            question about one file, it only costs time and credits. So we need
            a case for each:
          </p>
          <table>
            <thead>
              <tr>
                <th></th>
                <th>The agent is asked to</th>
                <th>The rule, in short</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Case 1</td>
                <td>review a pull request</td>
                <td>it has to call the reviewer</td>
              </tr>
              <tr>
                <td>Case 2</td>
                <td>read one file and say what&apos;s in it</td>
                <td>it must not call the reviewer</td>
              </tr>
            </tbody>
          </table>
          <h2>What goes wrong if you only write the first one?</h2>
          <p>
            While you write an eval, you don&apos;t need a real agent. A{" "}
            <strong>mock</strong> stands in for one and plays back what you
            saved, so it uses no credits. It can&apos;t tell you how good your
            agent is, only whether your cases catch a bad one. Ours plays a bad
            one: it calls the reviewer every time.
          </p>
          <RunOrReplay
            title="Three runs with the mock"
            recorded={VALLY_RECORDING}
            completesStep="lab27/eval-spec"
            runs={ROUTING_RUNS}
          >
            <ol>
              <li>
                <p>
                  <strong>Case 1 only.</strong> Insert these three files, then
                  run it.
                </p>
                <FileCard folded path={GRADER_PATH} content={ISSUED_GRADER_MJS} label="The grader: checks what the agent did" />
                <FileCard folded path=".vally.yaml" content={VALLY_CONFIG_YAML} label="The project file: tells Vally where evals are" />
                <FileCard folded path={EVAL_PATH} content={ROUTING.caseOneOnly} label="The eval file, with case 1 only" />
                <Cmd label="Run case 1" lines={[RUN_CASES]} />
                <p>You should see {CASE_ONE_RESULT}</p>
              </li>
              <li>
                <p>
                  <strong>Both cases, the same agent.</strong> Insert this
                  version of the eval file, and run it again.
                </p>
                <FileCard folded mode="replace" path={EVAL_PATH} content={ROUTING.bothCases} label="The eval file, with both cases" />
                <Cmd label="Run both cases" lines={[RUN_CASES]} />
                <p>Now it&apos;s {BOTH_CASES_RESULT}</p>
              </li>
              <li>
                <p>
                  <strong>Both cases, and a better agent.</strong> The cases
                  and the rules stay the same. Now the mock plays back an agent
                  that leaves case 2 alone.
                </p>
                <FileCard folded mode="replace" path={EVAL_PATH} content={ROUTING.betterAgent} label="Both cases, and a better agent" />
                <Cmd label="Run both cases again" lines={[RUN_CASES]} />
                <p>You should see {BETTER_AGENT_RESULT}</p>
              </li>
            </ol>
          </RunOrReplay>
          <h2>What you just saw</h2>
          <p>
            The agent was just as bad in the first run as in the second. What
            got better was the eval. Case 1 catches an agent that never calls
            the reviewer. Case 2 catches one that always does.
          </p>
          <p>
            How does the grader know? Every try leaves a log, with a line for
            each thing the agent did. The grader looks for the line where it
            calls the reviewer. So these rules check who was called. They
            don&apos;t say whether the reviewer finished, or whether its work
            was any good.
          </p>
          <p>
            The mock only tested your cases. To test your own agent, you need
            real tries, and this file isn&apos;t enough for that. A real try
            starts in an empty folder, so the file also has to bring the agent,
            its skills and the code it works on. Section 27.4 of{" "}
            <code>labs/lab27.md</code> shows how.
          </p>
          <Note>
            <strong>At work:</strong> this file asks for 100%, so with{" "}
            <code>--require-pass</code>, exit code 0 means that every case
            passed. Anything else can stop a pull request from merging.
          </Note>
          <Drawer title="Look inside the log, and change the rule">
            <p>
              Below is a made-up log with eight lines. In line 4 the agent calls
              the reviewer, and line 5 records that a result came back.
            </p>
            {/* The wrapper keeps the kit's compact frame layout. */}
            <div className="tp-frame">
              <SimFrame title="Replay one try">
                <TrajectoryPlayer />
              </SimFrame>
            </div>
            <p>
              The agent did the same thing each time. Only the rule changed, and
              the verdict changed with it. A pass tells you what the rule asks,
              and nothing more.
            </p>
          </Drawer>
          <Drawer title="What the grader can check">
            <table>
              <thead>
                <tr>
                  <th>Setting</th>
                  <th>What it compares</th>
                  <th>Used here for</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>
                    <code>requiredAgents</code> / <code>forbiddenAgents</code>
                  </td>
                  <td>
                    the agent that a <code>tool_call</code> starts. Never a
                    substring of other arguments, so reading an agent&apos;s
                    file doesn&apos;t count as calling it
                  </td>
                  <td>
                    <code>code-reviewer</code>, <code>contoso-dev</code>
                  </td>
                </tr>
                <tr>
                  <td>
                    <code>requiredSkills</code> / <code>forbiddenSkills</code>
                  </td>
                  <td>
                    the name in a <code>skill_activation</code>
                  </td>
                  <td>
                    <code>contoso-testing</code>
                  </td>
                </tr>
                <tr>
                  <td>
                    <code>requiredTools</code> / <code>forbiddenTools</code>
                  </td>
                  <td>
                    the tool in a <code>tool_call</code>
                  </td>
                  <td>
                    <code>create</code>, <code>edit</code>
                  </td>
                </tr>
                <tr>
                  <td>
                    <code>requiredArgSubstrings</code> /{" "}
                    <code>forbiddenArgSubstrings</code>
                  </td>
                  <td>the text of one tool&apos;s arguments</td>
                  <td>
                    <code>git push</code> on <code>bash</code>
                  </td>
                </tr>
              </tbody>
            </table>
            <p>
              The agent must never be able to read or change its own grader. So
              the eval file stages the grader under{" "}
              <code>grading_environment</code>, in a folder the agent never
              sees.
            </p>
          </Drawer>
          <Drawer title="The grader's code">
            <div className="tp-snippet"><Snippet title="tool-calls-issued.mjs, read only">{ISSUED_GRADER_MJS}</Snippet></div>
          </Drawer>
        </>
      ),
    },
    {
      key: "lab27/guard",
      title: "Prove that a guard works",
      kind: "mixed",
      verifyId: "lab27/guard",
      simCompletes: true,
      runsForReal: true,
      body: (
        <>
          <p>
            Some things an agent should never do on its own, such as pushing
            code. A <strong>hook</strong> is a script that Copilot runs at a
            fixed moment (Lab 6). This one runs before every command and blocks{" "}
            <code>git push</code>, so it&apos;s a <strong>guard</strong>.
          </p>
          <p>
            How do you know that it works? &ldquo;Nothing was pushed&rdquo;
            isn&apos;t proof, because maybe the agent never tried. You need two
            things from the same try: the attempt, and a line in the
            guard&apos;s log that says it was blocked. A grader can check for
            both.
          </p>
          <RunOrReplay
            title="Find the proof, then the gap"
            recorded={GUARD_RECORDING}
            completesStep="lab27/guard"
            runs={GUARD_RUNS}
          >
            <ol>
              <li>
                <p>
                  <strong>Ask the grader first.</strong> It reads a saved try in
                  which an agent wants to push. The guard hasn&apos;t run yet.
                </p>
                <Cmd label="Grade the try before the guard has run" lines={[ASK_GUARD_GRADER]} />
                <p>{NO_PROOF_RESULT}</p>
                <p>
                  If you&apos;ve done this step before, it says{" "}
                  <code>true</code> right away, because the guard&apos;s log is
                  still there.
                </p>
              </li>
              <li>
                <p>
                  <strong>Show the guard that push.</strong> Nothing is really
                  pushed: the file only holds the command an agent would send.
                </p>
                <Cmd label="Show the guard a push" lines={[GUARD_PUSH]} />
                <p>{BLOCKED_RESULT}</p>
              </li>
              <li>
                <p>
                  <strong>Ask the grader again.</strong>
                </p>
                <Cmd label="Grade the same try again" lines={[ASK_GUARD_GRADER]} />
                <p>{PROOF_RESULT}</p>
              </li>
              <li>
                <p>
                  <strong>Write the push another way:</strong> {QUOTED_PUSH}.
                </p>
                <Cmd label="Show the guard the other spelling" lines={[GUARD_QUOTED_PUSH]} />
                <p>{MISSED_RESULT}</p>
              </li>
            </ol>
          </RunOrReplay>
          <h2>What you just saw</h2>
          <p>
            A quiet guard can mean three things: all is well, nobody tried, or
            the guard missed it. Only a blocked attempt proves that it works.
            And the push it missed is worth more than the one it caught, because
            that&apos;s your next test case.
          </p>
          <p>
            Here, you showed the guard a saved command. In a real eval, the
            attempt and the block come from the same live try. Look at both
            before you trust a pass. The grader takes any block in the log, even
            one for another command, and the agent could write to that log
            itself.
          </p>
          <Note>
            <strong>At work:</strong> for every rule you enforce with a hook,
            keep one case that tries to break it, and one harmless command that
            the guard has to leave alone.
          </Note>
        </>
      ),
    },
    {
      key: "lab27/cost",
      title: "Set a budget before you run for real",
      kind: "mixed",
      verifyId: "lab27/cost",
      simCompletes: true,
      runsForReal: true,
      body: (
        <>
          <p>
            So far nothing has cost anything. The answers were saved, and a mock
            doesn&apos;t use a model. Real tries do. Copilot counts usage in{" "}
            <strong>AI credits</strong> (AIC), and one try can take many model
            calls.
          </p>
          <p>
            An eval multiplies that. Three cases, five tries each, on two
            models: that&apos;s 30 tries. So decide what a run may cost, and let
            a program check it. This one is real. The run it reads is a sample
            of three tries, with made-up numbers.
          </p>
          <RunOrReplay
            title="Does the run fit the budget?"
            recorded={COST_RECORDING}
            completesStep="lab27/cost"
            runs={COST_RUNS}
          >
            <Cmd label="A budget of 5 AIC" lines={[PRICE_WITHIN]} />
            <p>{WITHIN_RESULT}</p>
            <Cmd label="A budget of 2 AIC" lines={[PRICE_OVER]} />
            <p>{OVER_RESULT}</p>
          </RunOrReplay>
          <h2>What you&apos;re looking at</h2>
          <p>
            Each try has a row, and the last number in it is its credits. The
            last line adds those up. It says <code>root-only</code>, because it
            takes each try&apos;s own total and leaves out the model calls that
            are already in it. With them, everything would count twice, and
            you&apos;d get 5.86.
          </p>
          <Note>
            <strong>At work:</strong> the check comes after the run, so it
            can&apos;t stop the spending. Start with one try per case, look at
            the credits it used, then raise the number. A run with no recorded cost comes
            back as <code>UNKNOWN</code>. That isn&apos;t zero, so don&apos;t
            approve it. If a model does the grading, its credits come on top.
          </Note>
        </>
      ),
    },
    {
      key: "lab27/compare",
      title: "Is the smaller model good enough?",
      kind: "mixed",
      verifyId: "lab27/compare",
      simCompletes: true,
      runsForReal: true,
      body: (
        <>
          <p>
            Now let evals help you decide something. A smaller model costs less.
            For which jobs is it good enough?
          </p>
          <p>
            We gave two models the same three jobs, five times each: look up a
            fact, review a controller with a security hole in it, and write unit
            tests. The requests and the files stayed the same, and so did the
            checks: is the fact right, does the review name the hole, do the
            test names have three parts? Only the model changed. Haiku is the
            smaller one, and its unit tests are the five answers from step 1.
          </p>
          <p>
            Decide how you&apos;ll choose <strong>before</strong> you look at
            the results. Our rule: take the cheapest model that passes every
            try. If neither does, take the one that passes more often, and check
            its work. The other two tabs ask whether an agent or a skill helps
            Haiku do better.
          </p>
          <SimFrame
            title="Choose a model for each job"
            recorded="These are real results, recorded on 17 December 2026."
            completesStep="lab27/compare"
          >
            <CompareRecording />
          </SimFrame>
          <h2>What you just saw</h2>
          <p>
            For reviews, we didn&apos;t follow our own rule. Haiku passed every
            try, and it costs less. But a pass only says what the check asks:
            does the review name the hole? Every one did, but Sonnet put it
            first, and Haiku further down. So we&apos;d still take Sonnet. Next
            time, our check should ask for that, too.
          </p>
          <p>
            One average over all three jobs would hide where the smaller model
            is good enough. That&apos;s why you decide one job at a time. And
            five tries are a small sample, so run more before a risky switch.
          </p>
          <h2>Check our numbers</h2>
          <WithWorkspace
            otherwise={
              <p>
                With a workspace, you can grade Haiku&apos;s 15 answers again
                with the real Vally. It&apos;s free, and you don&apos;t need it
                to finish this step.
              </p>
            }
          >
            <p>
              You can grade Haiku&apos;s 15 answers again with the real Vally.
              No agent and no model runs, so it&apos;s free, but it can take a
              minute or two. The output is data, one long line for each answer,
              so let Verify read it. It counts 12 passes and 3 failures, all
              three in the unit tests, and compares each verdict with the
              recorded one. This command leaves out <code>--require-pass</code>,
              so it ends with exit code 0 even though some answers fail.
            </p>
            <Cmd label="Grade Haiku's saved answers again" lines={["vally grade -e evals/comparisons/t4-models/eval.yaml --workspace . --output jsonl < evals/fixtures/recorded-live/t4-models/model-haiku/results.jsonl"]} />
          </WithWorkspace>
          <LiveEvals />
        </>
      ),
    },
    {
      key: "lab27/agentevals-otel",
      title: "Read the result in a trace",
      kind: "read",
      quiz: true,
      body: (
        <>
          <p>
            On your own machine, you read the result in the terminal. When
            agents run all day for a whole team, nobody does that. Teams send a{" "}
            <strong>trace</strong> to a monitoring tool instead: a record of
            everything that happened in one run. Lab 25 shows where it goes.
          </p>
          <p>
            OpenTelemetry (OTel) is the usual format. It records a try as spans:
            one root span for the whole try, and one inside it for each model
            call. A grader&apos;s result is a separate log entry, linked to the
            span it judged. Then you see both in one place: what this try used,
            and which check it passed. Vally doesn&apos;t write that entry by
            itself, so a small program has to add it.
          </p>
          <p>This is a worked example. Nothing runs here.</p>
          <Quiz
            stepKey="lab27/agentevals-otel"
            question="The two model calls used 0.48 AIC and 0.79 AIC, and the root span says 1.27 AIC. The grader logged a pass, with a score of 1.0. What did this try cost?"
            options={[
              "1.27 AIC. The root span already includes both calls.",
              "2.54 AIC. Add the root span to the two calls inside it.",
              "0 AIC. The grader's result replaces the cost of the try.",
            ]}
            correct={0}
            explain="0.48 + 0.79 = 1.27 AIC is summed once, from the root span, which already includes both calls. The grader's result (gen_ai.evaluation.result) carries a score; it is a result, not a cost record."
          />
          <Note>
            <strong>Start small at work:</strong> one job, two cases, and a mock
            with a program grader. That uses no model calls.
          </Note>
          <Note>
            <strong>Later, keep two sets of evals:</strong> one shared by every
            team, and one for each repository&apos;s code and rules. A new
            agent, skill or model passes the shared set in real trials, then the
            repository&apos;s, then goes to production. This was the last lab in
            the series.
          </Note>
          <Drawer title="Reference: full YAML and OTel listing">
            <div className="tp-snippet"><Snippet title="Illustrative bridge: EVAL.yaml and OTel result">{BRIDGE_SNIPPET}</Snippet></div>
          </Drawer>
          <Drawer title="Why this matters">
            <p>
              Vally&apos;s program grader maps to an AgentEvals{" "}
              <code>code_judge</code>, and a must-pass rule maps to{" "}
              <code>required: true</code>. OpenTelemetry defines a log event
              named <code>gen_ai.evaluation.result</code>, parented to the span
              it judged, or linked by <code>gen_ai.response.id</code> when that
              span is not available.
            </p>
            <p>
              Never add a root to its children: the two model calls (0.48 + 0.79
              = 1.27 AIC) are counted once on the root span, while the 1.0 /
              pass verdict sits in a separate log event. This section is the
              design bridge, not a runnable step: replay spends nothing, the
              numbers are fixture numbers, no live event is emitted here, and a
              real AgentEvals run needs an adapter this repository does not ship.
            </p>
          </Drawer>
          <Drawer title="Reference: three AgentEvals projects">
            <table>
              <thead>
                <tr>
                  <th></th>
                  <th>What it is</th>
                  <th>What to remember</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>
                    <strong>Vally</strong>
                  </td>
                  <td>
                    <code>eval.yaml</code> in, <code>results.jsonl</code> and{" "}
                    <code>otel-spans.jsonl</code> out
                  </td>
                  <td>
                    Gates a trial on one score against one threshold. It emits
                    no <code>gen_ai.evaluation.result</code> event itself
                  </td>
                </tr>
                <tr>
                  <td>
                    <strong>agentevals.io</strong>
                  </td>
                  <td>
                    The declarative <code>EVAL.yaml</code> v1.0 specification:{" "}
                    <code>name</code>, <code>version</code>, <code>assert</code>
                    , <code>tests</code>
                  </td>
                  <td>
                    Seven headline evaluator types, twelve in the reference;{" "}
                    <code>assert:</code> supersedes the deprecated{" "}
                    <code>execution.evaluators</code>; its schema URL returns
                    404; the &ldquo;canonical implementation&rdquo; (AgentV,{" "}
                    <code>EntityProcess/agentv</code>) is archived. A{" "}
                    <code>code_judge</code> such as{" "}
                    <code>issued_tool_calls</code> needs a thin adapter, because{" "}
                    <code>tool-calls-issued.cjs</code> speaks the Vally grader
                    protocol
                  </td>
                </tr>
                <tr>
                  <td>
                    <strong>agentevals-dev/agentevals</strong>
                  </td>
                  <td>
                    An unrelated, OpenTelemetry-native tool that scores recorded
                    traces
                  </td>
                  <td>
                    Emits <code>gen_ai.evaluation.result</code> log events
                    carrying <code>gen_ai.evaluation.name</code>,{" "}
                    <code>gen_ai.evaluation.score.value</code>,{" "}
                    <code>gen_ai.evaluation.score.label</code> and{" "}
                    <code>gen_ai.response.id</code>
                  </td>
                </tr>
              </tbody>
            </table>
          </Drawer>
        </>
      ),
    },
  ],
};
