"use strict";

/*
 * eval-cost.cjs: what did a Vally run cost, in AI credits (AIC), without counting it twice?
 *
 * Usage:  node eval-cost.cjs <results.jsonl|recorded-live-directory> [--max-aic <number>] [--json]
 *         (--max-aiu is still accepted, as the older spelling of --max-aic)
 *
 * It reads plain vally eval results (trial-result, then run-summary), experiment
 * per-variant results, or a recorded-live directory. Directory mode prices only
 * results.jsonl, reads judge tokens only from prompt-grade.jsonl, and never prices
 * the copied review-trajectories.jsonl or judge trajectories. Single-file mode
 * also reads prompt usage on ordinary trial-result records without charging it to
 * agent AIC. No model, no network and no install: Tier 0.
 *
 * It compares variants job by job, because one average can hide both a good swap and a bad one. A cheaper variant is
 * picked for a stimulus only when it passes as often. A recorded-live directory may also hold ran-tests.json (see
 * scripts/run-recorded-tests.cjs): what happened when the saved unit tests were compiled and run.
 *
 * Where the numbers live in a Vally trajectory:
 *   trajectory.metrics.tokenUsage          inputTokens, outputTokens, totalTokens,
 *                                          cacheReadTokens, cacheWriteTokens, callCount, cost
 *   token_usage events (one per model call) data.cost = { provider: "github-copilot", unit: "nano-aiu", amount }
 * 1 AIC = 1e9 nano-AIU. Vally records the raw nano-AIU amounts and does not convert them to AI credits,
 * so this tool does. It does not include the LLM judge's own usage: this is the cost of the agent's trial only.
 *
 * A run is approved only when every trial is fully priced. A trial is priced from its
 * total, tokenUsage.cost, which Vally sets only when every token_usage event carries a
 * nano-AIU amount. Without a total, the token_usage events stand in for it only when
 * there is at least one, every one is priced and no cost_unavailable event was recorded.
 * Anything else is an unpriced trial: its partial subtotal is never reported as its cost.
 * The verdict, in this order:
 *   no trials                                UNKNOWN  exit 2
 *   priced total already above the ceiling   FAIL     exit 1 (a partial sum over budget is a definite fail)
 *   any trial not fully priced               UNKNOWN  exit 2 (a run you cannot price is not one you can approve)
 *   otherwise                                PASS     exit 0
 *
 * Root-only accounting. The per-trial total (tokenUsage.cost) is the root: it is
 * the sum of the per-call token_usage amounts, the same way an invoke_agent span
 * in a Copilot OpenTelemetry trace totals the chat spans beneath it (Lab 25,
 * 25.2 "The cost trap"). Adding the root AND its children reports twice the real
 * figure, so this tool sums the roots only and prints what the naive sum would
 * have said so the difference is visible.
 *
 * AIC is a usage unit, not a bill.
 *
 * Names. A figure is reported under both of its names, `aic` and `aiu`, `totalAic` and `totalAiu`, `naiveAic` and
 * `naiveAiu`, `maxAic` and `maxAiu`, and the ceiling is read from `options.maxAic` or `options.maxAiu` (the first wins), so
 * a caller written against the older names keeps working. The raw wire unit keeps its name: nanoAiu, totalNanoAiu.
 */

const fs = require("node:fs");
const path = require("node:path");

const NANO_PER_AIC = 1e9;
const NANO_PER_AIU = NANO_PER_AIC;
const DEFAULT_MAX_AIC = 5;
const DEFAULT_MAX_AIU = DEFAULT_MAX_AIC;
const SYNTHESIZED_RUN_PREFIX = "run-lab27-recorded";
const JUDGE_EXCLUSION = "LLM-judge usage is excluded from agent root-only AIC (agent trial cost only).";
const ADOPTION_RULE = "good enough first, cost second: for each stimulus take the cheapest variant that passes every trial; if none does, take the one that passes more and fix the gap";
const METRICS = ["passRate", "passAtK", "passPowK", "meanRootOnlyAicPerTrial", "aicPerPassingTrial", "meanWallTimeMs", "meanTurns"];

function isNanoAiuCost(cost) {
  return Boolean(cost) && cost.provider === "github-copilot" && cost.unit === "nano-aiu" && Number.isFinite(cost.amount);
}

function numberOrZero(value) {
  return Number.isFinite(value) ? value : 0;
}

function stimulusName(value) {
  return typeof value === "string" ? value : value && value.name || "";
}

function experimentKey(value) {
  return String(value || "").replace(/^lab27-/, "").replace(/-value-add$/, "");
}

/**
 * Skills the agent read by opening SKILL.md like any other file. Vally records skill_activation only for the skill tool,
 * so counting activations alone would say that such a trial never saw the skill. A file viewer that succeeded showed the
 * file it names. Any other tool only names it (a listing does too), so its output has to hold the file's front matter.
 */
function skillFilesOpened(events) {
  const calls = new Map(events.filter(function (e) { return e && e.type === "tool_call" && e.data; })
    .map(function (e) { return [e.data.toolCallId, e.data]; }));
  return events.filter(function (e) { return e && e.type === "tool_result" && e.data && calls.has(e.data.toolCallId); }).flatMap(function (e) {
    const call = calls.get(e.data.toolCallId);
    const args = JSON.stringify(call.arguments || {});
    if (!/SKILL\.md\b/i.test(args)) return [];
    if (/^(?:view|read)/i.test(call.toolName)) {
      return e.data.success ? Array.from(args.matchAll(/([\w.-]+)[\\/]+SKILL\.md\b/gi), function (m) { return m[1].toLowerCase(); }) : [];
    }
    const text = String(e.data.result && e.data.result.content || "").replace(/^[ \t]*\d+[.:|]?[ \t]+/gm, "");
    return Array.from(text.matchAll(/^---[ \t\r]*\n(?:(?!---)[^\n]*\n)*?name:[ \t]*["']?([\w.-]+)/gm), function (m) { return m[1]; });
  });
}

function activity(trajectory, record) {
  const dispatch = new Set();
  const skills = new Set();
  const details = (record.gradeResult && record.gradeResult.details) || [];
  details.forEach(function (detail) {
    const metadata = detail.metadata || {};
    (metadata.dispatchedAgents || []).forEach(function (name) { dispatch.add(name); });
    (metadata.activatedSkills || []).forEach(function (name) { skills.add(name); });
  });
  const events = trajectory.events || [];
  events.forEach(function (event) {
    if (!event || !event.data) return;
    if (event.type === "skill_activation" && event.data.name) skills.add(event.data.name);
    if (event.type !== "tool_call") return;
    const data = event.data;
    (data.launchedAgentIds || []).forEach(function (name) { dispatch.add(name); });
    if (["task", "dispatch_agent", "subagent", "run_subagent"].indexOf(data.toolName) === -1) return;
    const args = data.arguments || {};
    const target = args.agent || args.agent_type || args.subagent_type || args.agentName;
    if (target) dispatch.add(target);
  });
  const opened = new Set(skillFilesOpened(events).filter(function (name) { return !skills.has(name); }));
  return { routing: Array.from(dispatch), activatedSkills: Array.from(skills), skillFilesOpened: Array.from(opened) };
}

/** Fold one trial-result record into a plain summary row. */
function summarizeTrial(record) {
  const trajectory = record.trajectory || {};
  const metrics = trajectory.metrics || {};
  const usage = metrics.tokenUsage || {};
  const events = Array.isArray(trajectory.events) ? trajectory.events : [];
  const experiment = record.experiment || {};
  const stimulus = trajectory.stimulus || {};

  let eventNano = 0;
  let eventCount = 0;
  let usageEvents = 0;
  let costUnavailable = false;
  events.forEach(function (event) {
    if (!event) return;
    if (event.type === "cost_unavailable") costUnavailable = true;
    if (event.type !== "token_usage") return;
    usageEvents += 1;
    if (event.data && isNanoAiuCost(event.data.cost)) {
      eventNano += event.data.cost.amount;
      eventCount += 1;
    }
  });

  // Vally withholds tokenUsage.cost when any call is unpriced, so a sum of the remaining events is a subtotal,
  // not the trial's cost: the events price a trial without a total only when every one of them is priced.
  let nano = 0;
  let source = "none";
  if (isNanoAiuCost(usage.cost)) {
    nano = usage.cost.amount;
    source = "metrics.tokenUsage.cost";
  } else if (eventCount > 0 && eventCount === usageEvents && !costUnavailable) {
    nano = eventNano;
    source = "token_usage events";
  } else if (eventCount > 0 || costUnavailable) {
    source = "incomplete";
  }

  return {
    evalName: record.evalName || "",
    stimulus: stimulusName(record.stimulus) || stimulusName(stimulus),
    runId: record.runId || "",
    model: record.model || (trajectory.metadata && trajectory.metadata.model) || "",
    variant: record.variant || experiment.variant || "",
    experiment: experimentKey(experiment.name),
    baseline: experiment.baseline || "",
    priority: stimulus.tags && stimulus.tags.priority || "",
    passed: Boolean(record.gradeResult && record.gradeResult.passed),
    trialIndex: record.trialIndex,
    status: record.status || "",
    ...activity(trajectory, record),
    inputTokens: numberOrZero(usage.inputTokens),
    outputTokens: numberOrZero(usage.outputTokens),
    totalTokens: numberOrZero(usage.totalTokens),
    cacheReadTokens: numberOrZero(usage.cacheReadTokens),
    cacheWriteTokens: numberOrZero(usage.cacheWriteTokens),
    toolCalls: numberOrZero(metrics.toolCallCount),
    skillActivations: numberOrZero(metrics.skillActivationCount),
    turns: numberOrZero(metrics.turnCount),
    wallTimeMs: numberOrZero(metrics.wallTimeMs),
    errors: numberOrZero(metrics.errorCount),
    nanoAiu: nano,
    aic: nano / NANO_PER_AIC,
    aiu: nano / NANO_PER_AIC,
    eventNanoAiu: eventNano,
    eventCount: eventCount,
    costSource: source,
    priced: source === "metrics.tokenUsage.cost" || source === "token_usage events",
  };
}

function isJudgeDetail(detail) {
  return detail && (detail.graderType === "prompt" || detail.kind === "llm");
}

function judgeUsage(records) {
  const usage = { calls: 0, models: {} };
  records.forEach(function (record) {
    const details = record.gradeResult && record.gradeResult.details || [];
    details.forEach(function (detail) {
      if (!isJudgeDetail(detail)) return;
      const metadata = detail.metadata || {};
      const tokens = metadata.token_usage;
      if (!tokens || !Number.isFinite(tokens.inputTokens) || !Number.isFinite(tokens.outputTokens)) return;
      const model = metadata.model || tokens.model || "";
      if (!model) return;
      const current = usage.models[model] || { inputTokens: 0, outputTokens: 0 };
      current.inputTokens += tokens.inputTokens;
      current.outputTokens += tokens.outputTokens;
      usage.models[model] = current;
      usage.calls += 1;
    });
  });
  return usage.calls ? usage : null;
}

function judgeScores(records, variants) {
  const groups = new Map();
  records.forEach(function (record) {
    const variant = record.variant || (record.experiment && record.experiment.variant) ||
      variants.get(record.trajectory && record.trajectory.id) || "(unlabelled)";
    const detail = (record.gradeResult.details || []).find(isJudgeDetail);
    if (!detail) return;
    if (!groups.has(variant)) groups.set(variant, { variant, scores: [], passed: 0, threshold: detail.metadata && detail.metadata.threshold });
    const group = groups.get(variant);
    group.scores.push(detail.score);
    if (detail.passed) group.passed += 1;
  });
  return Array.from(groups.values()).map(function (group) {
    return { ...group, calls: group.scores.length, meanScore: average(group.scores.map(function (score) { return { score }; }), "score") };
  });
}

function stimulusMetrics(trials) {
  const grouped = new Map();
  trials.forEach(function (trial) {
    if (!grouped.has(trial.stimulus)) grouped.set(trial.stimulus, []);
    grouped.get(trial.stimulus).push(trial);
  });
  return Array.from(grouped, function ([stimulus, rows]) {
    const passed = rows.filter(function (row) { return row.passed; }).length;
    const nano = rows.reduce(function (sum, row) { return sum + row.nanoAiu; }, 0);
    return {
      stimulus, priority: rows[0].priority, trialCount: rows.length, passedTrials: passed,
      meanRootOnlyAicPerTrial: rows.every(function (row) { return row.priced; }) ? nano / NANO_PER_AIC / rows.length : null,
      failedTrials: rows.length - passed, passRate: passed / rows.length,
      passAtK: passed > 0 ? 1 : 0, passPowK: passed === rows.length ? 1 : 0,
      flaky: passed > 0 && passed < rows.length,
    };
  });
}

function average(rows, key) {
  return rows.length ? rows.reduce(function (sum, row) { return sum + row[key]; }, 0) / rows.length : null;
}

function addActivity(counts, names) {
  names.forEach(function (name) { counts[name] = (counts[name] || 0) + 1; });
}

function variantMetrics(variant, rows) {
  const passed = rows.filter(function (row) { return row.passed; }).length;
  const priced = rows.filter(function (row) { return row.priced; }).length;
  const totalNano = rows.reduce(function (sum, row) { return sum + row.nanoAiu; }, 0);
  const stimuli = stimulusMetrics(rows);
  const p0 = stimuli.filter(function (row) { return row.priority === "p0"; });
  const routing = {};
  const skills = {};
  const opened = {};
  rows.forEach(function (row) {
    addActivity(routing, row.routing);
    addActivity(skills, row.activatedSkills);
    addActivity(opened, row.skillFilesOpened);
  });
  const costKnown = priced === rows.length;
  return {
    variant, experiment: rows[0].experiment, baseline: rows[0].baseline,
    model: rows[0].model, trialCount: rows.length, passedTrials: passed, failedTrials: rows.length - passed,
    passRate: passed / rows.length, passAtK: average(stimuli, "passAtK"), passPowK: average(stimuli, "passPowK"),
    passPowKP0: average(p0, "passPowK"), p0Stimuli: p0.length,
    flakyStimuli: stimuli.filter(function (row) { return row.flaky; }).length,
    flakyTrials: stimuli.filter(function (row) { return row.flaky; }).reduce(function (sum, row) { return sum + row.trialCount; }, 0),
    flakyFailedTrials: stimuli.filter(function (row) { return row.flaky; }).reduce(function (sum, row) { return sum + row.failedTrials; }, 0),
    totalAic: totalNano / NANO_PER_AIC, pricedTrials: priced,
    meanRootOnlyAicPerTrial: costKnown ? totalNano / NANO_PER_AIC / rows.length : null,
    aicPerPassingTrial: costKnown && passed ? totalNano / NANO_PER_AIC / passed : null,
    meanWallTimeMs: average(rows, "wallTimeMs"), meanTurns: average(rows, "turns"),
    routing, skillActivations: skills, skillFilesOpened: opened, stimuli,
  };
}

/** Quality first, cost second: which of two variants to use for one stimulus, and why. */
function pickFor(sides) {
  const costs = sides.map(function (side) { return side.aic; });
  const [best, other] = sides.slice().sort(function (a, b) { return b.passed / b.trials - a.passed / a.trials || a.aic - b.aic; });
  const always = best.passed === best.trials;
  if (best.passed / best.trials !== other.passed / other.trials) {
    return { pick: best.variant, reason: always ? "only it passes every trial" : "neither passes every trial, and it passes more" };
  }
  if (costs.includes(null)) return { pick: null, reason: "passes as often; cost unknown" };
  if (best.aic === other.aic) return { pick: null, reason: "no difference in passes or cost" };
  return { pick: best.variant, reason: always ? "both pass every trial, and it costs less" : "neither passes every trial; it passes as often and costs less" };
}

function perStimulus(baseline, treatment) {
  const names = new Set(baseline.stimuli.concat(treatment.stimuli).map(function (s) { return s.stimulus; }));
  return Array.from(names, function (stimulus) {
    const [base, change] = [baseline, treatment].map(function (variant) {
      const s = variant.stimuli.find(function (row) { return row.stimulus === stimulus; });
      return s ? { variant: variant.variant, passed: s.passedTrials, trials: s.trialCount, aic: s.meanRootOnlyAicPerTrial } : null;
    });
    const verdict = base && change ? pickFor([base, change]) : { pick: null, reason: "only " + (base || change).variant + " ran it" };
    return Object.assign({ stimulus, baseline: base, treatment: change }, verdict);
  });
}

/** An agent or a skill is on for every job, so it stays only when some job gets better and none gets worse. */
function setupVerdict(stimuli, costDelta) {
  const names = function (test) { return stimuli.filter(test).map(function (s) { return s.stimulus; }).join(", "); };
  const oneSided = names(function (s) { return !s.baseline || !s.treatment; });
  const gain = function (s) { return s.baseline && s.treatment ? s.treatment.passed / s.treatment.trials - s.baseline.passed / s.baseline.trials : 0; };
  const less = names(function (s) { return gain(s) < 0; });
  const more = names(function (s) { return gain(s) > 0; });
  if (less) return "do not keep: passes less on " + less;
  if (oneSided) return "undecided: only one variant ran " + oneSided;
  if (more) return "keep: passes more on " + more + ", and less on none";
  if (costDelta === null) return "undecided: passes as often; cost unknown";
  return costDelta < 0 ? "keep: passes as often and costs less" : "do not keep: passes as often and costs no less";
}

function comparisons(variants, comparisonRecords) {
  const groups = new Map();
  variants.forEach(function (variant) {
    if (!variant.experiment) return;
    if (!groups.has(variant.experiment)) groups.set(variant.experiment, []);
    groups.get(variant.experiment).push(variant);
  });
  return Array.from(groups, function ([experiment, rows]) {
    const baseline = rows.find(function (row) { return row.variant === row.baseline; }) || rows[0];
    const treatment = rows.find(function (row) { return row.variant !== baseline.variant; });
    const deltas = {};
    if (treatment) METRICS.forEach(function (key) {
      deltas[key] = baseline[key] === null || treatment[key] === null ? null : treatment[key] - baseline[key];
    });
    const comparison = comparisonRecords.find(function (record) {
      return record.baseline === baseline.variant && (!treatment || record.treatment === treatment.variant);
    });
    const agent = treatment && /^agent-with-(.+)$/.exec(treatment.variant);
    const skill = treatment && /^skill-with-(.+)$/.exec(treatment.variant);
    const unexercisedAgent = agent && !treatment.routing[agent[1]];
    const unexercisedSkill = skill && !treatment.skillActivations[skill[1]] && !treatment.skillFilesOpened[skill[1]];
    const stimuli = treatment ? perStimulus(baseline, treatment) : [];
    return {
      experiment, baseline: baseline.variant, treatment: treatment ? treatment.variant : null, deltas,
      p0Delta: treatment && baseline.passPowKP0 !== null && treatment.passPowKP0 !== null ? treatment.passPowKP0 - baseline.passPowKP0 : null,
      adoption: treatment ? (unexercisedAgent ? "no evidence of value-add (profile not dispatched)" :
        unexercisedSkill ? "no evidence of value-add (skill not activated)" :
        baseline.model !== treatment.model ? "decide per stimulus" : setupVerdict(stimuli, deltas.meanRootOnlyAicPerTrial)) : null,
      stimuli,
      comparison: comparison ? comparison.summary : null,
    };
  });
}

/** ran-tests.json, folded per variant. An answer is usable when its own tests pass and its trial passed the graders. */
function ranTestMetrics(ran, trials) {
  if (!ran) return [];
  return Array.from(new Set(ran.answers.map(function (a) { return a.variant; })), function (variant) {
    const rows = trials.filter(function (t) { return t.variant === variant && t.stimulus === ran.stimulus; });
    const works = ran.answers.filter(function (a) { return a.variant === variant && a.compiles && a.failed === 0; });
    const usable = works.filter(function (a) { return rows.some(function (t) { return t.trialIndex === a.trial - 1 && t.passed; }); }).length;
    const aic = rows.reduce(function (sum, t) { return sum + t.aic; }, 0);
    return { variant, trials: rows.length, working: works.length, usable, aicPerUsable: usable && rows.every(function (t) { return t.priced; }) ? aic / usable : null };
  });
}

function analyzeRecords(records, options) {
  const opts = options || {};
  const requested = Number.isFinite(opts.maxAic) ? opts.maxAic : opts.maxAiu;
  const maxAic = Number.isFinite(requested) ? requested : DEFAULT_MAX_AIC;
  const trials = [];
  const judgeRecords = [];
  const comparisonRecords = [];
  const judgeVariants = new Map();
  let runSummary = null;
  const warnings = [];
  records.forEach(function (entry) {
    const record = entry.record;
    if (entry.warning) warnings.push(entry.warning);
    if (!record || typeof record !== "object") return;
    if (entry.role === "review-trajectories.jsonl") {
      if (record.trajectory && record.trajectory.id) judgeVariants.set(record.trajectory.id, record.variant);
      return;
    }
    if (record.type === "trial-result" && (!opts.directory || entry.role === "results.jsonl")) trials.push(summarizeTrial(record));
    if (record.type === "run-summary" || record.type === "experiment-run-summary") {
      if (record.type === "run-summary" || !runSummary) runSummary = record;
    } else if (record.type === "comparison" && (!opts.directory || entry.role === "compare.jsonl")) comparisonRecords.push(record);
    if ((!opts.directory || entry.role === "prompt-grade.jsonl") &&
      record.gradeResult && Array.isArray(record.gradeResult.details) && record.gradeResult.details.some(isJudgeDetail)) {
      judgeRecords.push(record);
    }
  });

  const grouped = new Map();
  trials.forEach(function (row) {
    const key = (row.experiment || "") + "\0" + (row.variant || "");
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key).push(row);
  });
  const variants = Array.from(grouped, function ([key, rows]) { return variantMetrics(key.slice(key.indexOf("\0") + 1), rows); })
    .filter(function (row) { return row.variant !== "" && (row.experiment || row.variant !== "main"); });
  const runId = opts.directory ? "" : (runSummary && runSummary.runId) || (trials[0] && trials[0].runId) || "";
  const totalNano = trials.reduce(function (sum, row) { return sum + row.nanoAiu; }, 0);
  const eventNano = trials.reduce(function (sum, row) { return sum + (row.priced ? row.eventNanoAiu : 0); }, 0);
  const priced = trials.filter(function (row) { return row.priced; }).length;
  trials.forEach(function (row) {
    if (!row.priced) warnings.push(row.stimulus + ": " +
      (row.costSource === "incomplete" ? "not every model call carries a nano-AIU cost, or a cost_unavailable event was recorded" : "no nano-AIU cost was recorded") +
      ", so this trial is not priced and is left out of the total");
    if (row.eventCount > 0 && row.costSource === "metrics.tokenUsage.cost" && row.eventNanoAiu !== row.nanoAiu) {
      warnings.push(row.stimulus + ": per-call token_usage amounts (" + row.eventNanoAiu + " nano-AIU) do not add up to the trial total (" + row.nanoAiu + ")");
    }
  });
  let status = "PASS";
  if (trials.length === 0) status = "UNKNOWN";
  else if (totalNano / NANO_PER_AIC > maxAic) status = "FAIL";
  else if (priced < trials.length) status = "UNKNOWN";
  const pairs = comparisonRecords.reduce(function (sum, record) { return sum + (record.summary && record.summary.trialCount || 0); }, 0);
  return {
    runId, trials, trialCount: trials.length, pricedTrials: priced, totalNanoAiu: totalNano,
    totalAic: totalNano / NANO_PER_AIC, totalAiu: totalNano / NANO_PER_AIC,
    naiveAic: (totalNano + eventNano) / NANO_PER_AIC, naiveAiu: (totalNano + eventNano) / NANO_PER_AIC,
    maxAic, maxAiu: maxAic, status, synthesized: runId.indexOf(SYNTHESIZED_RUN_PREFIX) === 0, warnings,
    variants, comparisons: comparisons(variants, comparisonRecords), comparisonRecords,
    judgeTokenUsage: judgeUsage(judgeRecords),
    promptJudgeScores: judgeScores(judgeRecords, judgeVariants),
    judgeCalls: { promptGradeRecords: judgeRecords.length, comparisonPairs: pairs, plannedComparePasses: pairs * 2, total: judgeRecords.length + pairs * 2 },
    approvedJudgePassCap: opts.approvedJudgePassCap === undefined ? null : opts.approvedJudgePassCap,
    ranTests: ranTestMetrics(opts.ranTests, trials),
    adoptionRule: ADOPTION_RULE, judgeAicExcluded: true,
  };
}

function parseJsonl(text, role) {
  return String(text).split(/\r?\n/).flatMap(function (line, index) {
    if (line.trim() === "") return [];
    try { return [{ record: JSON.parse(line), role }]; }
    catch { return [{ record: null, role, warning: "line " + (index + 1) + " is not JSON and was skipped" }]; }
  });
}

/**
 * Parse results.jsonl text. Returns the rows, the run id, the totals and a
 * budget verdict. `options.maxAic` is the ceiling (default 5 AIC); `options.maxAiu` is its older name.
 */
function analyzeResultsJsonl(text, options) {
  return analyzeRecords(parseJsonl(text), options);
}

function analyzeDirectory(directory, options) {
  const roles = new Set(["results.jsonl", "run-summary.jsonl", "prompt-grade.jsonl", "compare.jsonl", "review-trajectories.jsonl"]);
  const files = [];
  function walk(dir) {
    fs.readdirSync(dir, { withFileTypes: true }).sort(function (a, b) { return a.name.localeCompare(b.name); }).forEach(function (entry) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(file);
      else if (entry.isFile() && roles.has(entry.name)) files.push(file);
    });
  }
  walk(directory);
  const opts = Object.assign({ directory: true }, options);
  const provenance = path.join(directory, "provenance.json");
  if (fs.existsSync(provenance)) {
    const data = JSON.parse(fs.readFileSync(provenance, "utf8"));
    if (!Number.isFinite(opts.maxAic) && !Number.isFinite(opts.maxAiu) && Number.isFinite(data.approvedAgentAicCeiling)) {
      opts.maxAic = data.approvedAgentAicCeiling;
    }
    opts.approvedJudgePassCap = data.approvedJudgePassCap;
  }
  const ran = path.join(directory, "ran-tests.json");
  if (fs.existsSync(ran)) opts.ranTests = JSON.parse(fs.readFileSync(ran, "utf8"));
  const records = files.flatMap(function (file) {
    const role = path.basename(file);
    return parseJsonl(fs.readFileSync(file, "utf8"), role);
  });
  return analyzeRecords(records, opts);
}

function formatAic(value) {
  return String(Number(value.toFixed(6)));
}

const formatAiu = formatAic;

function pad(value, width, right) {
  const text = String(value);
  return right ? text.padStart(width) : text.padEnd(width);
}

function fixed(value, digits) {
  return value === null || value === undefined ? "n/a" : value.toFixed(digits);
}

function signed(value, digits) {
  return value === null || value === undefined ? "n/a" : (value > 0 ? "+" : "") + fixed(value, digits);
}

function variantReport(analysis) {
  const lines = [];
  if (analysis.variants.length) {
    lines.push("Per-variant metrics (pass@K and pass^K: fractions across stimuli; K = trials per stimulus)");
    lines.push(pad("variant", 28) + pad("model", 21) + pad("trials", 8, true) + pad("pass", 8, true) +
      pad("pass@K", 9, true) + pad("pass^K", 9, true) + pad("AIC/trial", 12, true) + pad("AIC/pass", 11, true) +
      pad("wall ms", 11, true) + pad("turns", 8, true));
    analysis.variants.forEach(function (row) {
      lines.push(pad(row.variant, 28) + pad(row.model, 21) + pad(row.trialCount, 8, true) +
        pad(fixed(row.passRate, 2), 8, true) + pad(fixed(row.passAtK, 2), 9, true) + pad(fixed(row.passPowK, 2), 9, true) +
        pad(fixed(row.meanRootOnlyAicPerTrial, 2), 12, true) + pad(fixed(row.aicPerPassingTrial, 2), 11, true) +
        pad(fixed(row.meanWallTimeMs, 1), 11, true) + pad(fixed(row.meanTurns, 2), 8, true));
    });
    lines.push("");
    lines.push("Stimuli (flaky = mixed pass/fail; counts are trials in mixed stimuli)");
    analysis.variants.forEach(function (row) {
      row.stimuli.forEach(function (s) {
        lines.push(row.variant + " | " + s.stimulus + " | " + s.priority + " | " + s.passedTrials + "/" + s.trialCount +
          " | pass@K " + fixed(s.passAtK, 2) + " | pass^K " + fixed(s.passPowK, 2) + (s.flaky ? " | flaky" : ""));
      });
      if (row.flakyTrials) lines.push(row.variant + " | flaky trials " + row.flakyTrials + " (" + row.flakyFailedTrials + " failed)");
    });
    lines.push("");
    lines.push("Value-add deltas (treatment - baseline)");
    analysis.comparisons.forEach(function (comparison) {
      if (!comparison.treatment) return;
      const d = comparison.deltas;
      lines.push(comparison.experiment + " | " + comparison.baseline + " -> " + comparison.treatment +
        " | pass " + signed(d.passRate, 2) + " | pass@K " + signed(d.passAtK, 2) + " | pass^K " + signed(d.passPowK, 2) +
        " | AIC/trial " + signed(d.meanRootOnlyAicPerTrial, 2) + " | AIC/pass " + signed(d.aicPerPassingTrial, 2) +
        " | wall ms " + signed(d.meanWallTimeMs, 1) + " | turns " + signed(d.meanTurns, 2) +
        " | p0 pass^K " + signed(comparison.p0Delta, 2) + " | " + comparison.adoption);
    });
    lines.push("");
    lines.push("Decision rule: " + ADOPTION_RULE);
    const side = function (s, variant) { return variant + (s ? " " + s.passed + "/" + s.trials + " at " + fixed(s.aic, 2) + " AIC" : " not run"); };
    analysis.comparisons.filter(function (c) { return c.adoption === "decide per stimulus"; }).forEach(function (c) {
      c.stimuli.forEach(function (s) {
        lines.push(c.experiment + " | " + s.stimulus + " | " + side(s.baseline, c.baseline) + " | " + side(s.treatment, c.treatment) + " | " + (s.pick ? s.pick + ": " : "") + s.reason);
      });
    });
    lines.push("");
    if (analysis.ranTests.length) {
      lines.push("Saved unit tests, compiled and run (usable = its tests pass and its trial passes)");
      analysis.ranTests.forEach(function (r) {
        lines.push(r.variant + " | tests pass " + r.working + "/" + r.trials + " | usable " + r.usable + "/" + r.trials + " | AIC per usable answer " + fixed(r.aicPerUsable, 2));
      });
      lines.push("");
    }
    lines.push("Activity evidence (not outcomes)");
    analysis.variants.forEach(function (row) {
      const names = function (counts) { return Object.keys(counts).map(function (key) { return key + ":" + counts[key]; }).join(", ") || "none"; };
      const opened = names(row.skillFilesOpened);
      lines.push(row.variant + " | routing " + names(row.routing) + " | skills " + names(row.skillActivations) + (opened === "none" ? "" : " | opened as a file " + opened));
    });
    if (analysis.comparisonRecords.length) {
      lines.push("");
      lines.push("Pairwise judge (committed compare.jsonl; no new calls)");
      analysis.comparisonRecords.forEach(function (record) {
        const s = record.summary;
        const m = s.mcnemar;
        lines.push(record.baseline + " -> " + record.treatment + " | pairs " + s.trialCount +
          " | mean " + fixed(s.meanScore, 3) + " (95% CI " + fixed(s.ciLow, 3) + " to " + fixed(s.ciHigh, 3) +
          ") | wins/ties/losses " + s.wins + "/" + s.ties + "/" + s.losses + " | win rate " + fixed(s.winRate, 3) +
          " | McNemar " + m.baselineOnly + "/" + m.treatmentOnly + " p=" + (m.pValue === null ? "null" : m.pValue));
        lines.push("metric deltas: " + s.metricDeltas.map(function (d) { return d.metric + " " + signed(d.mean, 2); }).join(" | "));
      });
    }
    if (analysis.promptJudgeScores.length) {
      lines.push("");
      lines.push("Prompt judge (committed prompt-grade.jsonl; no new calls)");
      analysis.promptJudgeScores.forEach(function (group) {
        lines.push(group.variant + " | scores " + group.scores.map(function (score) { return fixed(score, 2); }).join(", ") +
          " | mean " + fixed(group.meanScore, 2) + " | threshold " + fixed(group.threshold, 2));
      });
    }
  }
  return lines;
}

/** The human-readable report. Its last line is the budget verdict. */
function renderReport(analysis, source) {
  const lines = [];
  lines.push("Vally run cost: " + source + (analysis.runId ? " (run " + analysis.runId + ")" : ""));
  if (analysis.synthesized) {
    lines.push("NOTE: this fixture is SYNTHESIZED and illustrative. Its token and nano-AIU figures are not a live measurement.");
  }
  lines.push(JUDGE_EXCLUSION);
  if (analysis.judgeTokenUsage) {
    lines.push("Judge token usage (not priced in agent AIC)");
    Object.keys(analysis.judgeTokenUsage.models).forEach(function (model) {
      const usage = analysis.judgeTokenUsage.models[model];
      lines.push(model + " | " + usage.inputTokens + " input tokens | " + usage.outputTokens + " output tokens");
    });
  } else lines.push("Judge token usage: not recorded in artifact");
  if (analysis.judgeCalls && analysis.judgeCalls.total) {
    const promptLabel = analysis.judgeCalls.promptGradeRecords === 1 ? " prompt record + " : " prompt records + ";
    lines.push("Judge calls: " + analysis.judgeCalls.total + " (" + analysis.judgeCalls.promptGradeRecords + promptLabel +
      analysis.judgeCalls.plannedComparePasses + " planned comparison passes)" +
      (analysis.approvedJudgePassCap === null ? "" : " | cap " + analysis.approvedJudgePassCap));
    if (analysis.judgeCalls.plannedComparePasses) lines.push("Actual judge calls: unknown (comparison retries are not recorded)");
  }
  lines.push("");
  if (analysis.variants.length) {
    lines.push(...variantReport(analysis));
    lines.push("");
  } else {
    lines.push(
      pad("stimulus", 56) + pad("in tok", 8, true) + pad("out tok", 9, true) + pad("tools", 7, true) + pad("turns", 7, true) +
        pad("nano-AIU", 14, true) + pad("AIC", 9, true),
    );
    analysis.trials.forEach(function (row) {
      lines.push(
        pad(row.stimulus, 56) + pad(row.inputTokens, 8, true) + pad(row.outputTokens, 9, true) + pad(row.toolCalls, 7, true) +
          pad(row.turns, 7, true) + pad(row.nanoAiu, 14, true) + pad(formatAic(row.aic), 9, true),
      );
    });
  }
  lines.push("");
  lines.push("1 AIC = 1e9 nano-AIU. AIC is a usage unit, not a bill.");
  if (analysis.pricedTrials > 0) {
    const ratio = analysis.totalAic > 0 ? analysis.naiveAic / analysis.totalAic : 1;
    lines.push(
      "Counting each trial total AND its per-call token_usage amounts would report " + formatAic(analysis.naiveAic) +
        " AIC (" + ratio.toFixed(2) + "x): never add a root to its children.",
    );
  }
  analysis.warnings.forEach(function (warning) {
    lines.push("WARN: " + warning);
  });
  lines.push("Budget ceiling: " + formatAic(analysis.maxAic) + " AIC (override with --max-aic <number>)");
  lines.push("Total root-only AIC: " + formatAic(analysis.totalAic) + " AIC | Budget status: " + analysis.status);
  return lines.join("\n") + "\n";
}

function usage() {
  return "usage: node eval-cost.cjs <results.jsonl> [--max-aic <number>] [--json]\n";
}

/** --max-aic sets the ceiling; --max-aiu is its older spelling and sets the same value. */
function parseArguments(argv) {
  const parsed = { file: "", maxAic: undefined, json: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--json") parsed.json = true;
    else if (arg === "--max-aic" || arg === "--max-aiu") {
      i += 1;
      parsed.maxAic = Number(argv[i]);
      if (!Number.isFinite(parsed.maxAic) || parsed.maxAic < 0) throw new Error(arg + " needs a non-negative number");
    } else if (arg.indexOf("--") === 0) throw new Error("unknown option " + arg);
    else if (parsed.file === "") parsed.file = arg;
    else throw new Error("unexpected argument " + arg);
  }
  if (parsed.file === "") throw new Error("a results.jsonl path is required");
  return parsed;
}

function main(argv, io) {
  const stdout = (io && io.stdout) || process.stdout;
  const stderr = (io && io.stderr) || process.stderr;
  let parsed;
  try {
    parsed = parseArguments(argv);
  } catch (error) {
    stderr.write("eval-cost: " + error.message + "\n" + usage());
    return 2;
  }

  let analysis;
  try {
    if (fs.statSync(parsed.file).isDirectory()) analysis = analyzeDirectory(parsed.file, { maxAic: parsed.maxAic });
    else {
      const role = path.basename(parsed.file);
      analysis = analyzeRecords(parseJsonl(fs.readFileSync(parsed.file, "utf8"), role), { maxAic: parsed.maxAic });
    }
  } catch (error) {
    stderr.write("eval-cost: cannot read " + parsed.file + " (" + (error.code || error.message) + ")\n");
    return 2;
  }

  stdout.write(parsed.json ? JSON.stringify(analysis, null, 2) + "\n" : renderReport(analysis, parsed.file));
  if (analysis.status === "PASS") return 0;
  return analysis.status === "FAIL" ? 1 : 2;
}

module.exports = {
  DEFAULT_MAX_AIC,
  DEFAULT_MAX_AIU,
  NANO_PER_AIC,
  NANO_PER_AIU,
  analyzeDirectory,
  analyzeResultsJsonl,
  formatAic,
  formatAiu,
  main,
  parseArguments,
  renderReport,
  summarizeTrial,
};

if (require.main === module) {
  process.exitCode = main(process.argv.slice(2));
}
