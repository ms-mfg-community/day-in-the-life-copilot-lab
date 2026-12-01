"use strict";

/*
 * eval-cost.cjs: what did a Vally run cost, in AI credits (AIC), without counting it twice?
 *
 * Usage:  node eval-cost.cjs <results.jsonl> [--max-aic <number>] [--json]
 *         (--max-aiu is still accepted, as the older spelling of --max-aic)
 *
 * It reads the results.jsonl that `vally eval` writes (one `trial-result`
 * record per trial, then one `run-summary`) and needs no model, no network and
 * no install: Tier 0.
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

const NANO_PER_AIC = 1e9;
const NANO_PER_AIU = NANO_PER_AIC;
const DEFAULT_MAX_AIC = 5;
const DEFAULT_MAX_AIU = DEFAULT_MAX_AIC;
const SYNTHESIZED_RUN_PREFIX = "run-lab27-recorded";

function isNanoAiuCost(cost) {
  return Boolean(cost) && cost.provider === "github-copilot" && cost.unit === "nano-aiu" && Number.isFinite(cost.amount);
}

function numberOrZero(value) {
  return Number.isFinite(value) ? value : 0;
}

/** Fold one trial-result record into a plain summary row. */
function summarizeTrial(record) {
  const trajectory = record.trajectory || {};
  const metrics = trajectory.metrics || {};
  const usage = metrics.tokenUsage || {};
  const events = Array.isArray(trajectory.events) ? trajectory.events : [];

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
    stimulus: record.stimulus || (trajectory.stimulus && trajectory.stimulus.name) || "",
    model: record.model || (trajectory.metadata && trajectory.metadata.model) || "",
    status: record.status || "",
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

/**
 * Parse results.jsonl text. Returns the rows, the run id, the totals and a
 * budget verdict. `options.maxAic` is the ceiling (default 5 AIC); `options.maxAiu` is its older name.
 */
function analyzeResultsJsonl(text, options) {
  const opts = options || {};
  const requested = Number.isFinite(opts.maxAic) ? opts.maxAic : opts.maxAiu;
  const maxAic = Number.isFinite(requested) ? requested : DEFAULT_MAX_AIC;
  const trials = [];
  let runSummary = null;
  const warnings = [];

  String(text)
    .split(/\r?\n/)
    .forEach(function (line, index) {
      if (line.trim() === "") return;
      let record;
      try {
        record = JSON.parse(line);
      } catch {
        warnings.push("line " + (index + 1) + " is not JSON and was skipped");
        return;
      }
      if (record && record.type === "trial-result") trials.push(summarizeTrial(record));
      else if (record && record.type === "run-summary") runSummary = record;
    });

  const runId = (runSummary && runSummary.runId) || "";
  const totalNano = trials.reduce(function (sum, row) {
    return sum + row.nanoAiu;
  }, 0);
  // Only a priced trial has a root to add its children to: a partial subtotal is not part of the naive sum either.
  const eventNano = trials.reduce(function (sum, row) {
    return sum + (row.priced ? row.eventNanoAiu : 0);
  }, 0);
  const priced = trials.filter(function (row) {
    return row.priced;
  }).length;

  trials.forEach(function (row) {
    if (!row.priced) {
      warnings.push(
        row.stimulus + ": " +
          (row.costSource === "incomplete"
            ? "not every model call carries a nano-AIU cost, or a cost_unavailable event was recorded"
            : "no nano-AIU cost was recorded") +
          ", so this trial is not priced and is left out of the total",
      );
    }
    if (row.eventCount > 0 && row.costSource === "metrics.tokenUsage.cost" && row.eventNanoAiu !== row.nanoAiu) {
      warnings.push(
        row.stimulus + ": per-call token_usage amounts (" + row.eventNanoAiu + " nano-AIU) do not add up to the trial total (" + row.nanoAiu + ")",
      );
    }
  });

  let status = "PASS";
  if (trials.length === 0) status = "UNKNOWN";
  else if (totalNano / NANO_PER_AIC > maxAic) status = "FAIL";
  else if (priced < trials.length) status = "UNKNOWN";

  return {
    runId: runId,
    trials: trials,
    trialCount: trials.length,
    pricedTrials: priced,
    totalNanoAiu: totalNano,
    totalAic: totalNano / NANO_PER_AIC,
    totalAiu: totalNano / NANO_PER_AIC,
    naiveAic: (totalNano + eventNano) / NANO_PER_AIC,
    naiveAiu: (totalNano + eventNano) / NANO_PER_AIC,
    maxAic: maxAic,
    maxAiu: maxAic,
    status: status,
    synthesized: runId.indexOf(SYNTHESIZED_RUN_PREFIX) === 0,
    warnings: warnings,
  };
}

function formatAic(value) {
  return String(Number(value.toFixed(6)));
}

const formatAiu = formatAic;

function pad(value, width, right) {
  const text = String(value);
  return right ? text.padStart(width) : text.padEnd(width);
}

/** The human-readable report. Its last line is the budget verdict. */
function renderReport(analysis, source) {
  const lines = [];
  lines.push("Vally run cost: " + source + (analysis.runId ? " (run " + analysis.runId + ")" : ""));
  if (analysis.synthesized) {
    lines.push("NOTE: this fixture is SYNTHESIZED and illustrative. Its token and nano-AIU figures are not a live measurement.");
  }
  lines.push("");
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

  let text;
  try {
    text = fs.readFileSync(parsed.file, "utf8");
  } catch (error) {
    stderr.write("eval-cost: cannot read " + parsed.file + " (" + (error.code || error.message) + ")\n");
    return 2;
  }

  const analysis = analyzeResultsJsonl(text, { maxAic: parsed.maxAic });
  stdout.write(parsed.json ? JSON.stringify(analysis, null, 2) + "\n" : renderReport(analysis, parsed.file));
  if (analysis.status === "PASS") return 0;
  return analysis.status === "FAIL" ? 1 : 2;
}

module.exports = {
  DEFAULT_MAX_AIC,
  DEFAULT_MAX_AIU,
  NANO_PER_AIC,
  NANO_PER_AIU,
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
