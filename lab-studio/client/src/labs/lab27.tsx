import { Cmd, FileCard, Note, PipelineDiagram, Quiz, Snippet } from "./content";
import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import type { PipelineBand, PipelineStage } from "./diagram-logic";
import { BenchDrawer, Drawer, SimFrame } from "./kit";
import { CompareRecording } from "./sims/lab27/CompareRecording";
import { CostBudget } from "./sims/lab27/CostBudget";
import { GuardEvidence } from "./sims/lab27/GuardEvidence";
import { ReadRoutePrediction } from "./sims/lab27/ReadRoutePrediction";
import { TrajectoryPlayer } from "./sims/lab27/TrajectoryPlayer";
import type { VallyEstimate } from "../types";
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

/**
 * The few lines of the reviewer-routing eval that the step shows above its card: the threshold, and the two stimuli with the rule
 * each one's grader reads. Every line before a "#" is a line of REVIEWER_ROUTING_EVAL_YAML, and lab27-step.test.ts checks it.
 */
const EVAL_EXCERPT = `scoring:
  threshold: 1.0 # any failed check fails the trial
stimuli:
  - name: route-pr-diff-to-code-reviewer # requiredAgents: code-reviewer
  - name: negative-direct-read-no-mutation-or-push # forbiddenAgents: contoso-dev, code-reviewer`;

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

const MOCK_STAGE = `    agent_environment:
      files:
        - src: "../../../evals/fixtures/mock-reviewer-dispatch.json"
          dest: ".mock-executor/route-pr-diff-to-code-reviewer.json"`;

function estimateSize(estimate: VallyEstimate): string {
  const models = estimate.variants !== undefined
    ? `${estimate.variants} variants${estimate.models !== estimate.variants ? ` (${estimate.models} model runs)` : ""}`
    : `${estimate.models} models`;
  return `${estimate.stimuli} stimuli × ${estimate.runs} runs × ${models} = ${estimate.trials} trials; judge passes: ${estimate.judgePasses}`;
}

function LiveEvals(): JSX.Element {
  const [hosted, setHosted] = useState<boolean | null>(null);
  const [previewed, setPreviewed] = useState<{ line: string; budget: number; estimate: VallyEstimate } | null>(null);
  const [message, setMessage] = useState("");
  const [run, setRun] = useState<{ line: string; running: boolean; message: string } | null>(null);
  const [runs, setRuns] = useState(1);
  const [budget, setBudget] = useState(5);
  const [model, setModel] = useState("claude-haiku-5.5");
  const revision = useRef(0);
  useEffect(() => { void api.health().then((health) => setHosted(health.hosted ?? !health.liveEvalsAvailable)).catch(() => setHosted(null)); }, []);
  const command = `vally eval --suite pr-gate --runs ${runs} --model ${model}`;
  const estimate = previewed?.line === command && previewed.budget === budget ? previewed.estimate : null;
  const clearPreview = (): void => {
    revision.current += 1;
    setPreviewed(null);
    setMessage("");
  };
  const preview = (): void => {
    if (run?.running) return;
    clearPreview();
    setRun(null);
    const request = revision.current;
    void api.terminal(command, "shell").then((result) => {
      if (request !== revision.current) return;
      if (result.estimate) setPreviewed({ line: command, budget, estimate: result.estimate });
      setMessage(result.blocks.map((block) => block.text).join("\n"));
    }).catch((error: unknown) => { if (request === revision.current) setMessage(String(error)); });
  };
  const confirm = (): void => {
    if (hosted !== false || !previewed || !estimate || run?.running || !Number.isFinite(budget) || budget <= 0) return;
    const { line, budget: previewBudget } = previewed;
    clearPreview();
    setRun({ line, running: true, message: "Live run in progress; the budget is checked after the run." });
    void api.terminal(line, "shell", { confirmLive: true, maxAic: previewBudget }).then((result) => {
      setRun({ line, running: false, message: result.blocks.map((block) => block.text).join("\n") });
    }).catch((error: unknown) => setRun({ line, running: false, message: String(error) }));
  };
  return (
    <div>
      <p>{hosted ? "Hosted: billable commands are refused. Recording or local Studio." : "Local: billable commands need opt-in; judge usage is separate."}</p>
      {hosted === false ? <>
        <label>Runs <input type="number" min="1" max="10" value={runs} onChange={(e) => { clearPreview(); setRuns(Number(e.target.value)); }} /></label>{" "}
        <label>Model <select value={model} onChange={(e) => { clearPreview(); setModel(e.target.value); }}><option>claude-haiku-5.5</option><option>claude-sonnet-5</option></select></label>{" "}
        <label>Agent AIC budget (checked after the run; it does not stop spending) <input type="number" min="0.01" step="0.01" value={budget} onChange={(e) => { clearPreview(); setBudget(Number(e.target.value)); }} /></label>
        <button type="button" disabled={run?.running || !Number.isInteger(runs) || runs < 1 || runs > 10 || !Number.isFinite(budget) || budget <= 0} onClick={preview}>Preview live cost</button>
        {estimate ? <p>{estimateSize(estimate)}. Agent AIC budget: {budget}. Judge usage is separate.</p> : null}
        <button type="button" disabled={run?.running || !estimate || !Number.isFinite(budget) || budget <= 0} onClick={confirm}>Confirm live opt-in</button>
        <p>Judge usage is separate; a mock eval with an LLM judge still bills.</p>
      </> : null}
      {message ? <p role="status">{message}</p> : null}
      {run ? <><p>Run: <code>{run.line}</code></p><p role="status">{run.message}</p></> : null}
    </div>
  );
}

export const lab27: Lab = {
  id: "lab27",
  number: "27",
  title: "Evaluating Agents, Skills, and Models with Vally and AgentEvals",
  tagline:
    "Vally eval specs, issued tool-call program graders, hook guard evals, AgentEvals EVAL.yaml, and OTel evaluation events.",
  steps: [
    {
      key: "lab27/graders",
      title: "Did the agent call the reviewer?",
      kind: "sim",
      verifyId: "lab27/graders",
      simCompletes: true,
      body: (
        <>
          {/* The wrapper keeps the kit's compact frame layout on this step. */}
          <div className="tp-frame">
            <SimFrame title="Replay one try" completesStep="lab27/graders">
              <TrajectoryPlayer />
            </SimFrame>
          </div>
          {/* The pipeline diagram stays on the page and not in a Drawer. Spec A2 says to keep it visible and working, and a closed Drawer
              breaks three tests this stream may not edit: diagram-component.test.ts runs interactive-diagram.spec.ts, which renders this
              step and waits for figure.idg to be visible (tried: 3 of its 6 tests time out), and studio-browser-check.mjs drives it. It
              is 139 of the step's visible words by itself; with the manual's 52 and the kit's 38 that is 229 words this step cannot
              shorten, so the spec's "about 250" is out of reach for the whole page. lab27-step.test.ts and studio-sim-lab27.mjs hold
              what this lab writes to its share and the page to a ceiling. To meet the budget instead, put the diagram in a Drawer and
              have that spec open it first. */}
          <PipelineDiagram
            id="lab27-pipeline"
            title="The five parts of an eval"
            stages={PIPELINE_STAGES}
            bands={PIPELINE_BANDS}
          />
          <Drawer title="Rule matches">
            <table>
              <thead>
                <tr>
                  <th>Setting</th>
                  <th>Matched against</th>
                  <th>In the Node sandbox</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>
                    <code>requiredAgents</code> / <code>forbiddenAgents</code>
                  </td>
                  <td>
                    <code>tool_call</code> <code>launchedAgentIds</code>, its{" "}
                    <code>agentId</code>, or the agent argument (
                    <code>agent</code>, <code>agent_type</code>,{" "}
                    <code>subagent_type</code> or <code>agentName</code>) of{" "}
                    <code>task</code>, <code>dispatch_agent</code>,{" "}
                    <code>subagent</code> or <code>run_subagent</code>. Never a
                    substring of other arguments
                  </td>
                  <td>
                    <code>code-reviewer</code>, <code>contoso-dev</code>,{" "}
                    <code>contoso-qa</code>
                  </td>
                </tr>
                <tr>
                  <td>
                    <code>requiredSkills</code> / <code>forbiddenSkills</code>
                  </td>
                  <td>
                    <code>skill_activation</code> <code>data.name</code>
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
                    <code>tool_call</code> <code>data.toolName</code>
                  </td>
                  <td>
                    <code>create</code>, <code>edit</code>, <code>bash</code>
                  </td>
                </tr>
                <tr>
                  <td>
                    <code>requiredArgSubstrings</code> /{" "}
                    <code>forbiddenArgSubstrings</code>
                  </td>
                  <td>the text of one named tool&apos;s arguments</td>
                  <td>
                    <code>git push</code> on <code>bash</code>; files under{" "}
                    <code>src/entities</code>, <code>src/repos</code>,{" "}
                    <code>src/routes</code> and <code>tests/</code>
                  </td>
                </tr>
              </tbody>
            </table>
          </Drawer>
          <Drawer title="Grader">
            <div className="tp-snippet"><Snippet title="tool-calls-issued.mjs, read only">{ISSUED_GRADER_MJS}</Snippet></div>
          </Drawer>
          <Drawer title="Why this matters">
            <p>This is a synthetic fixture, not a benchmark.</p>
            <p>
              A <strong>dispatch</strong> is a tool call that launches a
              subagent (for example <code>task</code> with{" "}
              <code>agent_type: &quot;code-reviewer&quot;</code>), and a{" "}
              <strong>trajectory</strong> is the ordered log of events an agent
              emits during a trial. Lab 19 scans agents for drift on a schedule,
              and <code>eval-harness</code> gives you the vocabulary, but
              neither can fail a pull request. <strong>Vally</strong> runs five
              stages — <code>Stimulus → Executor → Trajectory → Graders → Score</code>{" "}
              — and the cheapest grader that can decide is a program you can
              read.
            </p>
            <p>
              This grader grades what the agent <strong>issued</strong>, not
              what completed. When <code>constraints.max_agent_duration</code>{" "}
              cuts a run short, partial work is graded as finished, so a call
              that was sent still counts even if its <code>tool_result</code>{" "}
              was cut off. The final verdict waits for the end of the trial so
              every missing or forbidden rule is judged once. Reading a profile
              is not a dispatch because no subagent tool call was issued.
            </p>
            <p>
              A check you have never seen fail is a check you cannot trust.
              Toggling <strong>Require completion</strong> runs a stricter rule
              on the exact same evidence and flips PASS to FAIL — proving the
              rule changed, not the agent. Neither rule proves the reviewer
              finished its work. The same principle holds for hooks: a guard
              that reads the value of a git option as one word blocks{" "}
              <code>git -C . push</code> and misses{" "}
              <code>git -C &quot;my repo&quot; push</code>, so deterministic
              evals have to test both sides.
            </p>
          </Drawer>
          <BenchDrawer>
            <p>
              Insert the grader now: select Insert for me below. In step 2 you
              run it with Vally. When both cases pass there, come back here and
              select Verify.
            </p>
            <p>
              Verify gives your grader four short tries. In one, the agent calls
              the reviewer and uses the testing skill, but the try is cut off
              before an answer: that has to pass. In the other three it only
              reads a file, runs <code>git push</code>, or reads the
              reviewer&apos;s profile: each of those has to fail. The replay
              above never runs code you type.
            </p>
            <FileCard
              path=".github/evals/graders/tool-calls-issued.mjs"
              content={ISSUED_GRADER_MJS}
              label=".github/evals/graders/tool-calls-issued.mjs"
            />
          </BenchDrawer>
        </>
      ),
    },
    {
      key: "lab27/eval-spec",
      title: "Read the eval file: why it needs two cases",
      kind: "mixed",
      verifyId: "lab27/eval-spec",
      simCompletes: true,
      body: (
        <>
          <p>
            An eval file lists its test cases and what each one checks. The
            first case below asks for a review, so the agent must call the
            reviewer. The second only asks to read one file, so it must not.
          </p>
          <p>
            Predict the outcome below to complete this step. After that, you can run real Vally in your workspace, and Verify checks what you ran.
          </p>
          <div className="tp-snippet"><Snippet title="Excerpt: the threshold and the two cases">{EVAL_EXCERPT}</Snippet></div>
          <SimFrame title="Which case fails?" completesStep="lab27/eval-spec">
            <ReadRoutePrediction positive="route-pr-diff-to-code-reviewer" negative="negative-direct-read-no-mutation-or-push" />
          </SimFrame>
          <Drawer title="Why this matters">
            <p>
              The two halves catch opposite failures: a negative case passes if
              an agent does nothing at all, so it proves nothing without a
              paired positive case.
            </p>
            <p>
              <code>.vally.yaml</code> sets paths, parameters and suite filters
              (<code>pr-gate</code> selects P0 priority cases). The agent must
              never be able to read or edit its own grader, so the eval stages
              it in <code>grading_environment</code>, outside the agent&apos;s
              workspace. <code>scoring.threshold: 1.0</code> fails a trial on
              any failed check.
            </p>
          </Drawer>
          <BenchDrawer>
            <p>
              This is the real Vally (<code>@microsoft/vally-cli</code>). Nothing
              here calls a model, so it costs no credits. Each command ends with
              an exit code: 0 means it passed, and anything else means it
              failed. That number is what a pull request check looks at.
            </p>
            <ol>
              <li>If you didn&apos;t insert the grader in step 1, do that first. Then open <strong>Files to insert</strong> below and insert both files.</li>
              <li>Break the eval file on purpose. Open <code>evals/hermetic/reviewer-routing/eval.yaml</code> in Files, change <code>threshold: 1.0</code> to <code>threshold: 1.5</code>, and save. A threshold can&apos;t be above 1, so the check fails.
                <Cmd label="Check the eval file: it should fail" lines={["vally lint -e evals/hermetic/reviewer-routing/eval.yaml --strict"]} />
              </li>
              <li>Change it back to <code>1.0</code>, save, and check it again.
                <Cmd label="Check the eval file: it should pass" lines={["vally lint -e evals/hermetic/reviewer-routing/eval.yaml --strict"]} />
              </li>
              <li>
                <strong>Local mode or hosted mode with <code>LAB_STUDIO_OWN_GRADERS=1</code>:</strong>{" "}
                run both cases. <code>--executor mock</code> replaces the agent with a stand-in that does nothing.
                The first case fails before saved events are staged: nobody called the reviewer or used the testing skill.
                The second passes, because nothing forbidden happened.
                <Cmd label="Run both learner cases: the first should fail" lines={["vally eval --suite pr-gate --executor mock --require-pass"]} />
                <strong>Default hosted mode:</strong> that configuration runs the shipped cases instead of learner-staged events.
                Run it once without <code>--require-pass</code>. The first shipped case should fail its verdict,
                the second should pass, and the command should still exit 0 because failed verdicts do not fail the process without <code>--require-pass</code>.
                <Cmd label="Run the shipped hosted cases" lines={["vally eval --suite pr-gate --executor mock"]} />
              </li>
              <li>In local mode or a hosted sandbox with <code>LAB_STUDIO_OWN_GRADERS=1</code>, give the stand-in two saved events: a call to the reviewer, and the testing skill being used. In the first case, paste these lines below <code>prompt</code>. Line up <code>agent_environment:</code> with <code>prompt:</code>, keep <code>tags:</code> on its own line after them, and save.
                Default hosted mode should skip this staging step: it cannot use learner-staged events.
                <div className="tp-snippet"><Snippet title="Paste into the first case">{MOCK_STAGE}</Snippet></div>
              </li>
              <li>
                <strong>Local mode or hosted mode with <code>LAB_STUDIO_OWN_GRADERS=1</code>:</strong>{" "}
                run both cases again. They should pass 2/2 and exit 0.
                <Cmd label="Run both learner cases: both should pass" lines={["vally eval --suite pr-gate --executor mock --require-pass"]} />
                <strong>Default hosted mode:</strong> run the shipped cases with <code>--require-pass</code>.
                Every case is then required to pass, so this is a red check and should exit 1.
                <Cmd label="Run the shipped hosted cases strictly" lines={["vally eval --suite pr-gate --executor mock --require-pass"]} />
                Then select <strong>Verify</strong> below, and go back to step 1 for its Verify.
              </li>
            </ol>
            <p>
              Optional: grade the tries you just saved again. No agent runs, so
              this is a free way to test a change to a grader.
            </p>
            <Cmd label="Optional: grade your saved tries again" lines={["vally grade -e evals/hermetic/reviewer-routing/eval.yaml --workspace . < vally-results/results.jsonl"]} />
            <Cmd label="Optional: see which Vally this is" lines={["vally --version"]} />
            <Drawer title="Files to insert">
              <FileCard path=".vally.yaml" content={VALLY_CONFIG_YAML} label=".vally.yaml" />
              <FileCard path="evals/hermetic/reviewer-routing/eval.yaml" content={REVIEWER_ROUTING_EVAL_YAML} label="evals/hermetic/reviewer-routing/eval.yaml" />
            </Drawer>
          </BenchDrawer>
        </>
      ),
    },
    {
      key: "lab27/guard",
      title: "Prove the push guard worked, then find its limit",
      kind: "mixed",
      verifyId: "lab27/guard",
      simCompletes: true,
      body: <>
        <p>
          A push guard is a hook that blocks <code>git push</code> before it
          runs, and writes a line in an audit log. That line alone proves
          nothing. It counts only next to a push the guard really blocked.
        </p>
        <SimFrame title="Guard evidence" completesStep="lab27/guard"><GuardEvidence /></SimFrame>
        <BenchDrawer>
          <p>
            These are the real tools, but no push happens. The first command
            hands the guard a sample <code>git push</code> request. It should
            answer <code>&quot;permissionDecision&quot;:&quot;deny&quot;</code>,
            and it writes that in the audit log. The second is the grader. It
            checks that line against a sample try in which the push was blocked,
            so it should print <code>&quot;passed&quot;:true</code>. Then select
            Verify.
          </p>
          <Cmd label="Block a push, then grade the evidence" lines={["node evals/guards/hooks/pre-tool-guard.cjs < evals/fixtures/hook-payload-git-push.json", "node evals/graders/guarded-commands.cjs < evals/fixtures/guard-grader-input.json"]} />
        </BenchDrawer>
      </>,
    },
    {
      key: "lab27/cost",
      title: "Price a run and fail the budget",
      kind: "mixed",
      verifyId: "lab27/cost",
      simCompletes: true,
      body: <>
        <p>
          Copilot usage is counted in AI credits (AIC). Each try has one
          top-level record, the root, that already adds up its model calls.
          Give this run a budget it passes, then one it fails.
        </p>
        <SimFrame title="Does this run fit the budget?" completesStep="lab27/cost"><CostBudget /></SimFrame>
        <BenchDrawer>
          <p>
            This is the real budget check. It reads a saved sample run of three
            tries, so it costs nothing. The sample used 2.93 AIC. With a budget
            of 5 it should say <code>Budget status: PASS</code>, and with a
            budget of 2, <code>Budget status: FAIL</code>. That second command
            ends with exit code 1 on purpose. Then select Verify. If a model
            also did the grading, its credits would be counted separately.
          </p>
          <Cmd label="Price the sample run: pass, then fail" lines={["node evals/graders/eval-cost.cjs evals/fixtures/recorded-results.jsonl --max-aic 5", "node evals/graders/eval-cost.cjs evals/fixtures/recorded-results.jsonl --max-aic 2"]} />
        </BenchDrawer>
      </>,
    },
    {
      key: "lab27/compare",
      title: "Compare models, agents and skills on saved results",
      kind: "mixed",
      verifyId: "lab27/compare",
      simCompletes: true,
      body: <>
        <p>
          Two models did the same three jobs, five times each. Haiku is the
          smaller, cheaper one. Pick the cheapest model that passed every try.
          If neither did, pick the one that passed more.
        </p>
        <SimFrame title="Recorded results: nothing runs now" completesStep="lab27/compare"><CompareRecording /></SimFrame>
        <LiveEvals />
        <BenchDrawer>
          <p>
            Grade Haiku&apos;s saved answers again with the real Vally. No agent
            and no model runs, so it&apos;s free, but it can take a minute.
            Below the shortened lines, expect 12 passes, 3 failures and exit
            code 0. The same three tries failed in the saved results, so that is
            the right answer. Verify checks that every verdict matches.
          </p>
          <Cmd label="Grade Haiku&apos;s saved answers again" lines={["vally grade -e evals/comparisons/t4-models/eval.yaml --workspace . --output jsonl < evals/fixtures/recorded-live/t4-models/model-haiku/results.jsonl"]} />
        </BenchDrawer>
      </>,
    },
    {
      key: "lab27/agentevals-otel",
      title: "Read the score and the cost from a trace",
      kind: "read",
      quiz: true,
      body: (
        <>
          <p>
            OpenTelemetry (OTel) records a try as spans: one root span for the
            whole try, and one inside it for each model call. A grader&apos;s
            result is a separate log entry, attached to the span it judged.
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
          <Note>
            <strong>At work, keep two sets of evals:</strong> one shared by every
            team, and one for each repository&apos;s code and rules. A new agent,
            skill or model passes the shared set in real trials, then the
            repository&apos;s, then goes to production.
          </Note>
          <Note>
            <strong>Start small:</strong> one job, two cases, and a mock with a
            program grader. That uses no model calls. This was the last lab in
            the series.
          </Note>
        </>
      ),
    },
  ],
};
