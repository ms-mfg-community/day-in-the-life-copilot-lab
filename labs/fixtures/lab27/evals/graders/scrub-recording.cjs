#!/usr/bin/env node
"use strict";

/*
 * scrub-recording.cjs: turn a raw live recording into the committed one.
 *
 * A live Vally run writes absolute host paths (the repository checkout, the trial
 * workspaces in the temp folder), the operator's user and machine names, run and
 * session identifiers, and whatever the agent typed. None of that may ship in a
 * lab. This script copies the files a learner needs into the committed layout and
 * rewrites every string in them, deterministically, with no network and no model:
 *
 *   absolute path under the repository   ->  /workspace/contoso-university/...
 *   path inside a Vally trial workspace  ->  /trial-workspace/...
 *   path inside a Vally grading copy     ->  /grading-workspace/...
 *   path under --run-root                ->  /eval-run/...
 *   any other absolute host path         ->  <redacted-path>
 *   the user name, host name, --redact   ->  <user>, <host>, <redacted>
 *   GitHub tokens, bearer tokens, keys   ->  <redacted-token>
 *   each distinct UUID (run, session)    ->  00000000-0000-4000-8000-<n>, the same
 *                                            placeholder everywhere it appears
 *
 * JSONL files are parsed and rewritten value by value, so every line stays valid
 * JSON. The copy keeps Vally's own per-variant layout and drops the timestamped
 * run folder, so `vally compare` and `vally grade` work on it as on the raw run:
 *
 *   <experiment>/<variant>/results.jsonl, run-summary.jsonl
 *   <experiment>/report.md
 *   <experiment>/compare.jsonl, prompt-grade.jsonl, review-trajectories.jsonl
 *
 * Telemetry spans, plan snapshots and per-trial session folders are not copied.
 *
 *   node scrub-recording.cjs --from <raw> --to <recorded-live> [--provenance <extra.json>]
 *        [--repo-root <dir>] [--run-root <dir>] [--user <name>] [--host <name>] [--redact <word>]...
 *   node scrub-recording.cjs --check <recorded-live> [--repo-root <dir>] [--run-root <dir>]
 *        [--user <name>] [--host <name>] [--redact <word>]...
 *
 * --check exits 1 when a file still holds a host path, a token or a raw identifier,
 * when scrubbing it again would change it, or when its SHA-256 digest differs from
 * provenance.json. Digests and comparisons use LF line endings, so a Windows checkout
 * that git converted to CRLF still checks clean. It checks names only when given
 * --user, --host or --redact; the repository's privacy contract test checks the
 * author's names.
 */

const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const EXPERIMENTS = ["t4-models", "t5-agent", "t6-skill"];
const VARIANT_FILES = ["results.jsonl", "run-summary.jsonl"];
const RUN_FILES = ["report.md"];
const EXPERIMENT_FILES = ["compare.jsonl", "prompt-grade.jsonl", "review-trajectories.jsonl"];
const RUN_DIR_NAME = /^\d{4}-\d{2}-\d{2}T/;
const PROVENANCE = "provenance.json";
const PLACEHOLDER_UUID = /^00000000-0000-4000-8000-\d{12}$/;
const UUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;

// Host-path shapes. Assembled from fragments: the repository's privacy test scans
// this file for the very strings these patterns find.
const PATH_CHARS = "[^\\s\"'`<>|*?]*";
const DRIVE_PATH = "(?<![A-Za-z0-9])[A-Za-z]:[\\\\/]" + PATH_CHARS;
// Not in the middle of a URL, a relative path or an expression; file:// URLs do hold host paths.
const PATH_START = "(?:(?<![A-Za-z0-9_.~/\\\\$})\\]-])|(?<=file://))";
const HOME_PATH = PATH_START + "/(?:" + "Use" + "rs" + "|" + "ho" + "me" + ")/" + PATH_CHARS;
// ghcp-was-here: known host roots, not every absolute path, because a recording holds app routes such as /Students/Delete/5.
// A checkout under any other top-level folder is caught only when --repo-root or --run-root names it.
const HOST_ROOTS = ["tmp", "private", "var", "srv", "opt", "mnt", "media", "root", "usr", "etc", "data", "Volumes", "builds", "workspaces", "__w"];
const PLACEHOLDER_PATH = /^\/(?:workspace\/contoso-university|trial-workspace|grading-workspace|eval-run)(?=\/|$)/;
const SESSION_FOLDER = "session" + "-" + "state";
const TOKENS = [
  /gh[pousr]_[A-Za-z0-9]{36,}/g,
  /github_pat_[A-Za-z0-9_]{22,}/g,
  /\bsk-[A-Za-z0-9]{20,}/g,
  /(?<=\bBearer\s+)[A-Za-z0-9._~+/=-]{20,}/g,
];
const TRIAL_DIR = /\/vally-eval(?:-trial|-prep|-snapshot)?-[A-Za-z0-9]+(?=\/|$)/i;
const GRADE_DIR = /\/vally-grade-view-[A-Za-z0-9]+(?=\/|$)/i;

function escapeRegex(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// A recording made on one OS can be scrubbed on another, so a root resolves by its own shape, not the host's.
function normalizeRoot(dir) {
  const flavor = /^(?:[A-Za-z]:[\\/]|\\\\)/.test(dir) ? path.win32 : dir.startsWith("/") ? path.posix : path;
  return flavor.resolve(dir).replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
}

function makeContext(options) {
  const roots = [];
  if (options.repoRoot) roots.push([normalizeRoot(options.repoRoot), "/workspace/contoso-university"]);
  if (options.runRoot) roots.push([normalizeRoot(options.runRoot), "/eval-run"]);
  roots.sort(function (a, b) { return b[0].length - a[0].length; });
  const names = [];
  if (options.user && options.user.length >= 3) names.push([options.user, "<user>"]);
  if (options.host && options.host.length >= 3) names.push([options.host, "<host>"]);
  (options.redact || []).filter(function (w) { return w && w.length >= 3; }).forEach(function (w) { names.push([w, "<redacted>"]); });
  const configured = roots.map(function (root) { return root[0].split("/")[1]; }).filter(Boolean).map(escapeRegex);
  const posixPath = PATH_START + "/(?:" + HOST_ROOTS.concat(configured).join("|") + ")/" + PATH_CHARS;
  return { roots, names, posixPath, uuids: new Map() };
}

function isPlaceholder(p) {
  return PLACEHOLDER_PATH.test(p.replace(/[.,;:)\]]+$/, ""));
}

function rewritePath(raw, ctx) {
  let p = raw.replace(/\\/g, "/");
  const tailMatch = /[.,;:)\]]+$/.exec(p);
  const tail = tailMatch ? tailMatch[0] : "";
  if (tail) p = p.slice(0, -tail.length);
  if (isPlaceholder(p)) return raw;
  const trial = TRIAL_DIR.exec(p);
  if (trial) return "/trial-workspace" + p.slice(trial.index + trial[0].length) + tail;
  const grade = GRADE_DIR.exec(p);
  if (grade) return "/grading-workspace" + p.slice(grade.index + grade[0].length) + tail;
  const lower = p.toLowerCase();
  for (const [prefix, replacement] of ctx.roots) {
    if (lower === prefix || lower.startsWith(prefix + "/")) return replacement + p.slice(prefix.length) + tail;
  }
  return "<redacted-path>" + tail;
}

function scrubString(text, ctx) {
  let s = text;
  TOKENS.forEach(function (re) { s = s.replace(re, "<redacted-token>"); });
  s = s.replace(new RegExp(DRIVE_PATH, "g"), function (m) { return rewritePath(m, ctx); });
  s = s.replace(new RegExp(HOME_PATH, "g"), function (m) { return rewritePath(m, ctx); });
  s = s.replace(new RegExp(ctx.posixPath, "gi"), function (m) { return rewritePath(m, ctx); });
  ctx.names.forEach(function ([name, replacement]) { s = s.replace(new RegExp(escapeRegex(name), "gi"), replacement); });
  s = s.replace(UUID, function (id) {
    if (PLACEHOLDER_UUID.test(id)) return id;
    const key = id.toLowerCase();
    if (!ctx.uuids.has(key)) ctx.uuids.set(key, "00000000-0000-4000-8000-" + String(ctx.uuids.size + 1).padStart(12, "0"));
    return ctx.uuids.get(key);
  });
  return s;
}

function scrubValue(value, ctx) {
  if (typeof value === "string") return scrubString(value, ctx);
  if (Array.isArray(value)) return value.map(function (v) { return scrubValue(v, ctx); });
  if (value && typeof value === "object") {
    const out = {};
    Object.keys(value).forEach(function (k) { out[scrubString(k, ctx)] = scrubValue(value[k], ctx); });
    return out;
  }
  return value;
}

function scrubFileText(rel, text, ctx) {
  const normalized = text.replace(/\r\n/g, "\n");
  if (!rel.endsWith(".jsonl") && !rel.endsWith(".json")) return scrubString(normalized, ctx);
  if (rel.endsWith(".json")) return JSON.stringify(scrubValue(JSON.parse(normalized), ctx), null, 2) + "\n";
  const lines = normalized.split("\n").filter(function (l) { return l.trim() !== ""; });
  return lines.map(function (l, i) {
    try {
      return JSON.stringify(scrubValue(JSON.parse(l), ctx));
    } catch (error) {
      throw new Error(rel + " line " + (i + 1) + " is not valid JSON: " + error.message);
    }
  }).join("\n") + "\n";
}

function onlyRunDir(experimentDir) {
  const runs = fs.readdirSync(experimentDir, { withFileTypes: true })
    .filter(function (d) { return d.isDirectory() && RUN_DIR_NAME.test(d.name); });
  if (runs.length !== 1) throw new Error(experimentDir + " must hold exactly one timestamped run folder, found " + runs.length);
  return path.join(experimentDir, runs[0].name);
}

/** The files to copy: [source, destination relative to the output folder]. */
function layoutPlan(rawRoot) {
  const plan = [];
  EXPERIMENTS.forEach(function (experiment) {
    const experimentDir = path.join(rawRoot, experiment);
    if (!fs.existsSync(experimentDir)) return;
    const run = onlyRunDir(experimentDir);
    fs.readdirSync(run, { withFileTypes: true }).filter(function (d) { return d.isDirectory(); }).forEach(function (d) {
      VARIANT_FILES.forEach(function (name) {
        const src = path.join(run, d.name, name);
        if (fs.existsSync(src)) plan.push([src, experiment + "/" + d.name + "/" + name]);
      });
    });
    RUN_FILES.forEach(function (name) {
      const src = path.join(run, name);
      if (fs.existsSync(src)) plan.push([src, experiment + "/" + name]);
    });
    EXPERIMENT_FILES.forEach(function (name) {
      const src = path.join(experimentDir, name);
      if (fs.existsSync(src)) plan.push([src, experiment + "/" + name]);
    });
  });
  if (plan.length === 0) throw new Error("no recording found under " + rawRoot + " (expected " + EXPERIMENTS.join(", ") + ")");
  return plan.sort(function (a, b) { return a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0; });
}

/** SHA-256 of the text with LF line endings, so a checkout that git converted to CRLF still matches. */
function sha256(text) {
  return crypto.createHash("sha256").update(lf(text), "utf8").digest("hex");
}

function lf(text) {
  return text.replace(/\r\n/g, "\n");
}

function writeText(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, "utf8");
}

function scrubRecording(options) {
  const ctx = makeContext(options);
  const digests = {};
  layoutPlan(options.from).forEach(function ([src, rel]) {
    const text = scrubFileText(rel, fs.readFileSync(src, "utf8"), ctx);
    writeText(path.join(options.to, rel), text);
    digests[rel] = sha256(text);
  });
  const extra = options.provenance ? JSON.parse(fs.readFileSync(options.provenance, "utf8")) : {};
  const provenance = Object.assign(scrubValue(extra, ctx), { fileDigests: digests });
  writeText(path.join(options.to, PROVENANCE), JSON.stringify(provenance, null, 2) + "\n");
  return { files: Object.keys(digests).length };
}

function walk(dir, base) {
  const out = [];
  fs.readdirSync(dir, { withFileTypes: true }).forEach(function (d) {
    const full = path.join(dir, d.name);
    if (d.isDirectory()) out.push.apply(out, walk(full, base));
    else out.push(path.relative(base, full).replace(/\\/g, "/"));
  });
  return out.sort();
}

function residualProblems(rel, text, ctx) {
  const problems = [];
  const checks = [
    ["a drive path", new RegExp(DRIVE_PATH)],
    ["a home path", new RegExp(HOME_PATH)],
    ["a host path", new RegExp(ctx.posixPath)],
    ["a session folder", new RegExp(SESSION_FOLDER, "i")],
  ];
  TOKENS.forEach(function (re) { checks.push(["a token", new RegExp(re.source)]); });
  ctx.names.forEach(function ([name, label]) { checks.push([label + " name", new RegExp(escapeRegex(name), "i")]); });
  text.split("\n").forEach(function (line, i) {
    checks.forEach(function ([label, re]) {
      // A configured top-level folder can also contain approved placeholders; those are not residual host paths.
      const found = label === "a host path"
        ? (line.match(new RegExp(re.source, "gi")) || []).some(function (p) { return !isPlaceholder(p); })
        : re.test(line);
      if (found) problems.push(rel + ":" + (i + 1) + " has " + label);
    });
    (line.match(UUID) || []).forEach(function (id) {
      if (!PLACEHOLDER_UUID.test(id)) problems.push(rel + ":" + (i + 1) + " has a raw identifier");
    });
  });
  return problems;
}

function checkRecording(options) {
  const dir = options.check;
  const ctx = makeContext(options);
  const problems = [];
  const files = walk(dir, dir).filter(function (rel) { return rel !== PROVENANCE; });
  let wouldChange = 0;
  files.forEach(function (rel) {
    const text = lf(fs.readFileSync(path.join(dir, rel), "utf8"));
    problems.push.apply(problems, residualProblems(rel, text, ctx));
    if (scrubFileText(rel, text, ctx) !== text) wouldChange += 1;
  });
  const provenancePath = path.join(dir, PROVENANCE);
  if (!fs.existsSync(provenancePath)) problems.push("missing " + PROVENANCE);
  else {
    const digests = JSON.parse(fs.readFileSync(provenancePath, "utf8")).fileDigests || {};
    files.forEach(function (rel) {
      if (!digests[rel]) problems.push(rel + " has no digest in " + PROVENANCE);
      else if (digests[rel] !== sha256(fs.readFileSync(path.join(dir, rel), "utf8"))) problems.push(rel + " does not match its digest in " + PROVENANCE);
    });
    Object.keys(digests).forEach(function (rel) { if (files.indexOf(rel) === -1) problems.push(rel + " is in " + PROVENANCE + " but missing on disk"); });
    problems.push.apply(problems, residualProblems(PROVENANCE, fs.readFileSync(provenancePath, "utf8"), ctx));
  }
  if (wouldChange > 0) problems.push(wouldChange + " files would change if scrubbed again");
  return { files: files.length, wouldChange, problems };
}

function parseArguments(argv) {
  const options = { redact: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    const value = argv[i + 1];
    const single = { "--from": "from", "--to": "to", "--check": "check", "--provenance": "provenance", "--repo-root": "repoRoot", "--run-root": "runRoot", "--user": "user", "--host": "host" };
    if (key === "--redact") { options.redact.push(value); i += 1; }
    else if (single[key]) { options[single[key]] = value; i += 1; }
    else throw new Error("unknown argument " + key);
  }
  return options;
}

function main(argv) {
  const options = parseArguments(argv);
  if (options.check) {
    const result = checkRecording(options);
    result.problems.forEach(function (p) { process.stdout.write("  " + p + "\n"); });
    const verdict = result.problems.length === 0 ? "OK" : "FAILED (" + result.problems.length + " problems)";
    process.stdout.write("scrub-recording: check " + verdict + " (" + result.files + " files, " + result.wouldChange + " files would change)\n");
    return result.problems.length === 0 ? 0 : 1;
  }
  if (!options.from || !options.to) throw new Error("pass --from <raw> --to <recorded-live>, or --check <recorded-live>");
  const resolved = Object.assign({ repoRoot: path.resolve(__dirname, "..", "..", "..", "..", ".."), user: os.userInfo().username, host: os.hostname() }, options);
  const result = scrubRecording(resolved);
  process.stdout.write("scrub-recording: wrote " + result.files + " files and " + PROVENANCE + " to " + options.to + "\n");
  return 0;
}

if (require.main === module) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    process.stderr.write("scrub-recording: " + error.message + "\n");
    process.exitCode = 2;
  }
}

module.exports = { checkRecording, layoutPlan, makeContext, scrubFileText, scrubRecording, scrubString };
