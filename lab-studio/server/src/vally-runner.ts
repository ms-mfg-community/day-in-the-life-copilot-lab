import { execFile } from "node:child_process";
import {
  cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync,
  readdirSync, realpathSync, rmSync, statSync, writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { createHash, randomUUID } from "node:crypto";
import { homedir, tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import type { TermBlock } from "./sim-terminal.js";

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const cliPackage = require.resolve("@microsoft/vally-cli/package.json");
const cliRoot = dirname(cliPackage);
const coreRequire = createRequire(require.resolve("@microsoft/vally", { paths: [cliRoot] }));
const yaml = coreRequire("yaml") as typeof import("yaml");
const picomatch = coreRequire("picomatch") as { (pattern: string, options?: { dot?: boolean }): (value: string) => boolean; scan(pattern: string): { isGlob: boolean; base: string; glob: string; negated: boolean } };
export const SHIPPED_ROOT = resolve(here, "../../..", "labs/fixtures/lab27");
const ACTIVE = new Set<string>();
const FREE_TIMEOUT = 30_000;
const LIVE_TIMEOUT = 120_000;
const MAX_BUFFER = 512 * 1024;
// A grade emits every trajectory as JSONL: the frozen T4 variant alone is over 512 KiB.
// Keep the ordinary cap; grade gets a separate, still bounded 2 MiB stdout/stderr allowance.
const GRADE_MAX_BUFFER = 2 * 1024 * 1024;
// Re-grading a frozen variant runs two program graders per trajectory: 15 trajectories took
// about 20 s on a Windows host and over 30 s under load. Grade gets a bounded 2-minute allowance.
const GRADE_TIMEOUT = 120_000;
// A free mock eval also runs its program graders per trial (the learner's through a confined
// worker): about 7 s alone, over 30 s under load. Same bounded allowance.
const EVAL_TIMEOUT = 120_000;
// A live run's process cap scales with its trials (one minute each), from LIVE_TIMEOUT up to this ceiling.
const LIVE_TIMEOUT_MAX = 15 * 60_000;
const MAX_RUNS = 10;
const MAX_WORKERS = 16;
export const VALLY_LIMITS = { freeTimeout: FREE_TIMEOUT, liveTimeout: LIVE_TIMEOUT, maxBuffer: MAX_BUFFER, gradeTimeout: GRADE_TIMEOUT, gradeMaxBuffer: GRADE_MAX_BUFFER, evalTimeout: EVAL_TIMEOUT };
// Live runs mirror the approved recording (labs/fixtures/lab27/scripts/record-live.ps1): the operator's
// own login, an empty Copilot config home per trial, and a temp root with no configuration above it.
const CONFIG_MARKERS = [".github", ".agents", ".copilot", ".claude", "AGENTS.md", "CLAUDE.md", "GEMINI.md", ".mcp.json"];
const LIVE_CLEARED = ["COPILOT_HOME", "EVALUATE_USE_HOST_COPILOT_HOME", "COPILOT_CLI_PATH", "COPILOT_CLI_BINARY_VERSION", "COPILOT_CLI_RESOLVED_DIST_DIR"];
const LIVE_OVERRIDDEN = ["LOCALAPPDATA", "TEMP", "TMP", "TMPDIR", "VALLY_TELEMETRY_OPTOUT", "DO_NOT_TRACK"];
const REPO_ROOT = resolve(SHIPPED_ROOT, "../../..");
// The billable command each sandbox last previewed: one preview approves exactly that command, once.
const PREVIEWS = new Map<string, string>();
const NODE_SCRIPTS = new Set(["evals/guards/hooks/pre-tool-guard.cjs", "evals/graders/guarded-commands.cjs", "evals/graders/eval-cost.cjs", "evals/graders/self-check.cjs"]);
const COMPARISON_SPECS = new Set(["evals/comparisons/t4-models/eval.yaml", "evals/comparisons/t5-agent/eval.yaml", "evals/comparisons/t6-skill/eval.yaml"]);
const COMPARISON_GRADERS = ["lib.cjs", "outcome.cjs", "tool-calls-issued.cjs"];
const DOTNET_SOURCES = ["ContosoUniversity.Web/Controllers/StudentsController.cs", "ContosoUniversity.Tests/Controllers/StudentsControllerTests.cs", "ContosoUniversity.Core/Models/Department.cs", "ContosoUniversity.Core/Models/Student.cs", "ContosoUniversity.Core/Interfaces/IRepository.cs", "ContosoUniversity.Core/ContosoUniversity.Core.csproj", "ContosoUniversity.Infrastructure/Data/SchoolContext.cs"];
const DEFAULT_EVAL_FILENAMES = ["eval.yaml", "eval.yml"];
const DISCOVERY_EXCLUDED = new Set([".git", "dist", "node_modules"]);
const SUITE_EXCLUDED = new Set([".cache", ".git", ".gradle", ".nx", ".pnpm-store", ".tox", ".venv", ".yarn", "dist", "node_modules"]);
const denied = new Set(["--grader-plugin", "--executor-plugin", "--reporter-plugin", "--eval-plugin", "--backend", "--backend-args", "--otlp-endpoint", "--in-place", "--shard-strategy"]);
const flags: Record<string, Set<string>> = {
  lint: new Set(["-e", "--eval-spec", "--strict", "--verbose", "--param"]),
  grade: new Set(["-e", "--eval-spec", "--workspace", "--run-dir", "--artifact-dir", "--diff-file", "--assets-dir", "--output", "--run-id", "--require-pass", "--verbose", "--param", "--judge-model", "--judge-timeout", "--judge-reasoning-effort"]),
  eval: new Set(["-e", "--eval-spec", "--suite", "--tag", "--param", "--runs", "--timeout", "--workers", "--max-retries", "--threshold", "--require-pass", "--skip-grade", "--skip-validate", "--output", "--run-id", "--junit", "--verbose", "--executor", "--agent", "--model", "--output-dir", "--judge-model"]),
  compare: new Set(["--baseline", "--treatment", "--baseline-variant", "-e", "--eval-spec", "--judge-model", "--judge-timeout", "--judge-reasoning-effort", "--output", "--fail-on-regression", "--verbose", "--param"]),
  experiment: new Set(["--dry-run", "--variant", "--eval-filter", "--param", "--verbose", "--output-dir", "--model", "--executor", "--runs"]),
};
const paths = new Set(["-e", "--eval-spec", "--workspace", "--run-dir", "--artifact-dir", "--diff-file", "--assets-dir", "--output-dir", "--baseline", "--treatment", "--eval-filter"]);
const bools = new Set(["--strict", "--verbose", "--require-pass", "--skip-grade", "--skip-validate", "--junit", "--fail-on-regression", "--dry-run"]);
// Vally 0.21.0's built-in grader types that never call a model: BUILTIN_CONFIG_SCHEMAS minus
// BUILTIN_LLM_GRADER_TYPES (prompt, panel). Fail closed: any other type, including a
// `${PARAM}` placeholder or a plugin grader, counts as a judge. A test pins this list to the installed Vally.
export const FREE_GRADER_TYPES: ReadonlySet<string> = new Set([
  "assistant-contains-tool-output", "completed", "custom-metrics", "diff-contains", "diff-empty", "diff-not-contains",
  "error-count", "exit-success", "file-contains", "file-exists", "file-matches", "file-not-contains", "file-not-exists",
  "file-not-matches", "loop-outcome", "max-repeat", "output-contains", "output-matches", "output-not-contains",
  "output-not-matches", "program", "run-command", "skill-invocation", "step-count", "system-event", "token-budget",
  "tool-call-count", "tool-calls", "transcript-contains", "transcript-matches", "transcript-not-contains",
  "transcript-not-matches", "turn-count", "wall-time",
]);

export type StudioMode = "local" | "hosted";
export interface LiveOptIn { confirmLive: boolean; maxAic: number }
export interface VallyRequest { args: string[]; stdinFile?: string; liveOptIn?: LiveOptIn; mode?: StudioMode; root: string }
export interface VallyResult { blocks: TermBlock[]; exitCode: number; billable?: boolean; optIn?: boolean; estimate?: VallyEstimate; started: boolean; redEvidence?: "threshold" | "failed-trial" }
export interface VallyEstimate { stimuli: number; runs: number; models: number; trials: number; judgePasses: number; variants?: number }

export function studioMode(env: NodeJS.ProcessEnv = process.env): StudioMode {
  if (env.LAB_STUDIO_HOSTED === "1") return "hosted";
  if (env.LAB_STUDIO_MODE === "local") return "local";
  if (env.LAB_STUDIO_MODE === "hosted") return "hosted";
  if (env.LAB_STUDIO_MODE !== undefined) return "hosted";
  return "hosted";
}

export function canonicalPath(root: string, value: string): string {
  if (isAbsolute(value) && !value.startsWith(resolve(root) + sep) && value !== resolve(root)) {
    throw new Error(`Path escapes the sandbox: ${value}`);
  }
  const target = resolve(root, value);
  const base = resolve(root);
  const rel = relative(base, target);
  if (rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)) throw new Error(`Path escapes the sandbox: ${value}`);
  let ancestor = target;
  while (!existsSync(ancestor)) {
    const next = dirname(ancestor);
    if (next === ancestor) break;
    ancestor = next;
  }
  const canonical = realpathSync(ancestor);
  const resolved = resolve(canonical, relative(ancestor, target));
  const canonicalRoot = realpathSync(base);
  const canonicalRel = relative(canonicalRoot, resolved);
  if (canonicalRel === ".." || canonicalRel.startsWith(`..${sep}`) || isAbsolute(canonicalRel)) throw new Error(`Path escapes the sandbox via a symlink: ${value}`);
  if (existsSync(target) && lstatSync(target).isSymbolicLink()) return canonical;
  return resolved;
}

function readYaml(path: string): Record<string, unknown> {
  if (!existsSync(path)) return {};
  const value: unknown = yaml.parse(readFileSync(path, "utf8"));
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`Invalid YAML: ${path}`);
  return value as Record<string, unknown>;
}

function expand(root: string, pattern: string): string[] {
  const normalized = pattern.replace(/\\/g, "/");
  const scan = picomatch.scan(normalized);
  if (scan.negated) return [];
  if (!scan.isGlob) {
    const target = canonicalPath(root, pattern);
    if (!existsSync(target)) return [];
    return statSync(target).isDirectory() ? discover(root, [target], DEFAULT_EVAL_FILENAMES) : [target];
  }
  const base = canonicalPath(root, scan.base || ".");
  const matcher = picomatch(scan.glob, { dot: true });
  return walkFiles(root, base, (path) => matcher(relative(base, path).replace(/\\/g, "/")), SUITE_EXCLUDED);
}

function walkFiles(root: string, base: string, matches: (path: string) => boolean, excluded: Set<string>, depth = 0): string[] {
  if (depth >= 10 || !existsSync(base) || !statSync(base).isDirectory()) return [];
  return readdirSync(base, { withFileTypes: true }).flatMap((entry) => {
    if (entry.isSymbolicLink() || excluded.has(entry.name)) return [];
    const path = join(base, entry.name);
    if (entry.isFile()) return matches(path) ? [canonicalPath(root, path)] : [];
    if (entry.isDirectory() && (excluded === SUITE_EXCLUDED || !entry.name.startsWith("."))) return walkFiles(root, path, matches, excluded, depth + 1);
    return [];
  });
}

function discover(root: string, dirs: string[], patterns: string[]): string[] {
  const names = patterns.map((pattern) => picomatch(pattern, { dot: true }));
  const files = dirs.flatMap((dir) => walkFiles(root, canonicalPath(root, dir), (path) => names.some((match) => match(path.split(/[\\/]/).at(-1) ?? "")), DISCOVERY_EXCLUDED));
  return [...new Set(files)].sort();
}

type TagMap = Record<string, string[]>;
interface TagFilter { include: TagMap; exclude: TagMap }
const emptyFilter = (): TagFilter => ({ include: Object.create(null), exclude: Object.create(null) });

function tagMap(value: unknown): TagMap {
  const out: TagMap = Object.create(null);
  if (!value || typeof value !== "object" || Array.isArray(value)) return out;
  for (const [key, raw] of Object.entries(value)) {
    const values = Array.isArray(raw) ? raw : [raw];
    out[key] = values.filter((item): item is string => typeof item === "string");
  }
  return out;
}

function suiteFilter(value: unknown): TagFilter {
  const object = value as { include?: unknown; exclude?: unknown } | undefined;
  if (object?.include && typeof object.include === "object" && !Array.isArray(object.include)) return { include: tagMap(object.include), exclude: tagMap(object.exclude) };
  return { include: tagMap(value), exclude: Object.create(null) };
}

function flagValues(args: string[], ...names: string[]): string[] {
  const values: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const token = args[i] ?? "";
    for (const name of names) {
      if (token === name && args[i + 1] !== undefined) values.push(args[i + 1]!);
      else if (token.startsWith(`${name}=`)) values.push(token.slice(name.length + 1));
    }
  }
  return values;
}

function parseTags(entries: string[]): TagFilter {
  const filter = emptyFilter();
  for (const entry of entries) {
    const at = entry.indexOf("=");
    if (at < 0) throw new Error(`Invalid --tag format: ${entry}. Expected key=value[,value...] or key!=value[,value...].`);
    const negated = at > 0 && entry[at - 1] === "!";
    const key = entry.slice(0, negated ? at - 1 : at).trim();
    const values = entry.slice(at + 1).split(",").map((value) => value.trim()).filter(Boolean);
    if (!key || key.endsWith("!") || !values.length) throw new Error(`Invalid --tag format: ${entry}. Expected key=value[,value...] or key!=value[,value...].`);
    const target = negated ? filter.exclude : filter.include;
    target[key] = [...(target[key] ?? []), ...values];
  }
  return filter;
}

function matchesTags(evalTags: unknown, stimulusTags: unknown, filter: TagFilter): boolean {
  const tags = { ...tagMap(evalTags), ...tagMap(stimulusTags) };
  if (Object.entries(filter.exclude).some(([key, values]) => Object.hasOwn(tags, key) && values.some((value) => tags[key]?.includes(value)))) return false;
  return Object.entries(filter.include).every(([key, values]) => Object.hasOwn(tags, key) && values.some((value) => tags[key]?.includes(value)));
}

function specsFor(args: string[], root: string): { paths: string[]; filter: TagFilter } {
  const explicit = specValues(args);
  if (explicit.length) return { paths: explicit.flatMap((path) => expand(root, path)), filter: emptyFilter() };
  const suite = flag(args, "--suite");
  const config = readYaml(join(root, ".vally.yaml"));
  if (suite) {
    const suites = (config.suites ?? {}) as Record<string, { evals?: string[]; filter?: unknown }>;
    const entry = suites[suite];
    if (!entry) return { paths: [], filter: emptyFilter() };
    const paths = entry.evals?.length ? entry.evals.flatMap((p) => expand(root, p)) : discoverProject(root, config);
    return { paths, filter: suiteFilter(entry.filter) };
  }
  return { paths: args[0] === "eval" ? discoverProject(root, config) : [], filter: emptyFilter() };
}

function discoverProject(root: string, config: Record<string, unknown>): string[] {
  const paths = (config.paths ?? {}) as { evals?: string | string[]; evalFilenames?: string[] };
  const dirs = Array.isArray(paths.evals) ? paths.evals : paths.evals ? [paths.evals] : ["evals"];
  return discover(root, dirs, paths.evalFilenames ?? DEFAULT_EVAL_FILENAMES);
}

function walk(value: unknown, visit: (node: Record<string, unknown>) => void): void {
  if (Array.isArray(value)) { value.forEach((item) => walk(item, visit)); return; }
  if (!value || typeof value !== "object") return;
  const item = value as Record<string, unknown>;
  visit(item);
  Object.values(item).forEach((child) => walk(child, visit));
}

function isFreeGrader(grader: unknown): boolean {
  const type = grader && typeof grader === "object" ? (grader as { type?: unknown }).type : undefined;
  return typeof type === "string" && FREE_GRADER_TYPES.has(type);
}

/** Graders that may call a model, wherever a `graders` list appears under `value`. */
function judgesIn(value: unknown): number {
  let count = 0;
  walk(value, (node) => {
    if (Array.isArray(node.graders)) count += node.graders.filter((grader) => !isFreeGrader(grader)).length;
  });
  return count;
}

function specDetails(spec: string, filter: TagFilter): { judges: number; judgeStimuli: number; stimuli: number; runs: number; models: string[]; byStimulus: Map<string, number> } {
  const data = readYaml(spec);
  const stimuli = Array.isArray(data.stimuli) ? data.stimuli.filter((item) => matchesTags(data.tags, (item as { tags?: unknown }).tags, filter)) : [];
  // Graders declared outside the stimuli list apply to every selected stimulus.
  const shared = judgesIn({ ...data, stimuli: undefined });
  let judges = 0;
  let judgeStimuli = 0;
  const byStimulus = new Map<string, number>();
  for (const stimulus of stimuli) {
    const item = stimulus as { name?: string };
    const inStimulus = judgesIn(stimulus) + shared;
    if (item.name) byStimulus.set(item.name, inStimulus);
    judges += inStimulus;
    if (inStimulus) judgeStimuli += inStimulus;
  }
  const defaults = (data.defaults ?? {}) as { runs?: number; model?: string | string[] };
  const rawModels = defaults.model ?? "";
  return { judges, judgeStimuli, stimuli: stimuli.length, runs: Number(defaults.runs ?? 1), models: Array.isArray(rawModels) ? rawModels : String(rawModels).split(",").filter(Boolean), byStimulus };
}

function flag(args: string[], ...names: string[]): string | undefined {
  return flagValues(args, ...names).at(-1);
}

function specValues(args: string[]): string[] {
  const values = flagValues(args, "-e", "--eval-spec");
  return args[0] === "grade" ? values.slice(-1) : values;
}

function trialCount(root: string, value: string): number {
  const target = canonicalPath(root, value);
  if (!existsSync(target)) return 0;
  if (statSync(target).isFile()) return readFileSync(target, "utf8").split(/\r?\n/).filter((line) => {
    try { return (JSON.parse(line) as { type?: string }).type === "trial-result"; } catch { return false; }
  }).length;
  const files = readdirSync(target, { withFileTypes: true }).flatMap((entry) => {
    const path = join(target, entry.name);
    return entry.isDirectory() && existsSync(join(path, "results.jsonl")) ? [join(path, "results.jsonl")] : entry.name === "results.jsonl" ? [path] : [];
  });
  return files.reduce((sum, file) => sum + trialCount(root, file), 0);
}

function gradeJudgePasses(root: string, stdinFile: string | undefined, details: ReturnType<typeof specDetails>[]): number {
  if (!stdinFile) return details.reduce((sum, detail) => sum + detail.judges, 0);
  let input = canonicalPath(root, stdinFile);
  if (!existsSync(input) && stdinFile.replace(/\\/g, "/").startsWith("evals/fixtures/recorded-live/")) {
    input = canonicalPath(SHIPPED_ROOT, stdinFile);
  }
  if (!existsSync(input)) return details.reduce((sum, detail) => sum + detail.judges, 0);
  return readFileSync(input, "utf8").split(/\r?\n/).filter((line) => line.trim()).reduce((sum, line) => {
    try {
      const row = JSON.parse(line) as { stimulus?: string; trajectory?: { stimulus?: { name?: string } } };
      const name = row.stimulus ?? row.trajectory?.stimulus?.name;
      return sum + (name ? details.reduce((count, detail) => count + (detail.byStimulus.get(name) ?? 0), 0) : 0);
    } catch { return sum; }
  }, 0);
}

/** A live experiment runs every selected variant: stimuli × runs × models for each one. */
function experimentEstimate(args: string[], root: string): VallyEstimate | undefined {
  const value = args[2];
  if (!value || value.startsWith("-")) return undefined;
  const file = canonicalPath(root, value);
  if (!existsSync(file)) return undefined;
  type Overrides = { overrides?: { runs?: unknown; model?: unknown } };
  const plan = readYaml(file) as { evals?: unknown; variants?: Record<string, Overrides> } & Overrides;
  const only = flag(args, "--variant");
  const variants = Object.entries(plan.variants ?? {}).filter(([name]) => !only || name === only);
  const evals = (Array.isArray(plan.evals) ? plan.evals : []).filter((entry): entry is string => typeof entry === "string");
  const details = evals.flatMap((entry) => expand(root, resolve(dirname(file), entry))).filter((path) => existsSync(path)).map((path) => specDetails(path, emptyFilter()));
  const stimuli = details.reduce((n, item) => n + item.stimuli, 0);
  const cliRuns = Number(flag(args, "--runs") ?? 0);
  const cliModels = (flag(args, "--model") ?? "").split(",").filter(Boolean).length;
  let trials = 0;
  let judgePasses = 0;
  let runs = 1;
  let models = 0;
  const entries: [string, Overrides][] = variants.length ? variants : [["plan", {}]];
  for (const [, variant] of entries) {
    // Parameter and matrix expansion are not resolved here. Use one conservative upper bound:
    // the largest raw selected-eval run count applied to every selected stimulus.
    const model = variant.overrides?.model ?? plan.overrides?.model;
    const variantModels = Math.max(1, cliModels, Array.isArray(model) ? model.length : 1);
    const largestEvalRuns = Math.max(1, ...details.map((detail) => detail.runs));
    const variantRuns = Math.max(1, cliRuns, Number(variant.overrides?.runs ?? 0), Number(plan.overrides?.runs ?? 0), largestEvalRuns);
    trials += stimuli * variantRuns * variantModels;
    judgePasses += details.reduce((n, item) => n + item.judgeStimuli, 0) * variantRuns * variantModels;
    runs = Math.max(runs, variantRuns);
    models += variantModels;
  }
  return { stimuli, runs, models, trials, judgePasses, variants: Math.max(1, variants.length) };
}

export function classifyVally(args: string[], mode: StudioMode, root: string, stdinFile?: string): { billable: boolean; estimate: VallyEstimate } {
  const cmd = args[0] ?? "";
  if (cmd === "experiment") {
    const plan = experimentEstimate(args, root);
    if (plan) return { billable: !args.includes("--dry-run"), estimate: plan };
  }
  const suite = flag(args, "--suite");
  const tags = flagValues(args, "--tag");
  const specs = cmd === "eval" || cmd === "grade" ? specsFor(args, root) : { paths: [], filter: emptyFilter() };
  const filter = tags.length ? parseTags(tags) : specs.filter;
  const details = specs.paths.filter((path) => existsSync(path)).map((path) => specDetails(path, filter));
  const judges = details.reduce((n, item) => n + item.judges, 0);
  const cliRuns = flag(args, "--runs");
  const cliModels = (flag(args, "--model") ?? "").split(",").filter(Boolean).length;
  const runsFor = (detail?: { runs: number }): number => {
    const value = Number(cliRuns ?? detail?.runs ?? 1);
    return Number.isFinite(value) && value > 0 ? value : 1;
  };
  const modelsFor = (detail?: { models: string[] }): number => cliModels || detail?.models.length || 1;
  const stimuli = details.reduce((n, item) => n + item.stimuli, 0);
  const knownStimuli = specs.paths.some((path) => existsSync(path));
  const trialStimuli = knownStimuli ? stimuli : suite ? 0 : 1;
  // Each spec runs its own stimuli with its own runs and models: sum them, never borrow the first spec's.
  const trials = knownStimuli ? details.reduce((n, item) => n + item.stimuli * runsFor(item) * modelsFor(item), 0) : trialStimuli * runsFor() * modelsFor();
  const evalJudgePasses = details.reduce((n, item) => n + item.judgeStimuli * runsFor(item) * modelsFor(item), 0);
  const runs = Math.max(runsFor(), ...details.map((item) => runsFor(item)));
  const modelCount = Math.max(modelsFor(), ...details.map((item) => modelsFor(item)));
  const billable = cmd === "compare" || (cmd === "experiment" && !args.includes("--dry-run")) ||
    (cmd === "eval" && (flag(args, "--executor", "--agent") !== "mock" || (judges > 0 && !args.includes("--skip-grade")))) ||
    (cmd === "grade" && judges > 0);
  const compare = cmd === "compare";
  let pairs = trialStimuli || 1;
  if (compare) {
    const baseline = flag(args, "--baseline");
    const treatment = flag(args, "--treatment");
    if (baseline && treatment) pairs = Math.min(trialCount(root, baseline), trialCount(root, treatment)) || pairs;
    else if (args[1] && !args[1].startsWith("-")) {
      const directory = canonicalPath(root, args[1]);
      if (existsSync(directory) && statSync(directory).isDirectory()) {
        const counts = readdirSync(directory, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => trialCount(root, join(directory, entry.name)));
        if (counts.length >= 2) pairs = Math.min(...counts.filter((count) => count > 0)) || pairs;
      }
    }
  }
  const judgePasses = compare ? pairs * 2 : cmd === "grade" ? gradeJudgePasses(root, stdinFile, details) : cmd === "eval" && !args.includes("--skip-grade") ? evalJudgePasses : 0;
  return { billable, estimate: { stimuli: trialStimuli, runs, models: modelCount, trials, judgePasses } };
}

const result = (exitCode: number, text: string, optIn = false): VallyResult => ({
  exitCode, optIn, started: false, blocks: [{ text, tone: exitCode ? "error" : "normal", sim: false }],
});

function describeEstimate(estimate: VallyEstimate): string {
  const size = estimate.variants
    ? `estimate from raw specs (parameter expansions not included): ${estimate.stimuli} stimuli, ${estimate.variants} ${estimate.variants === 1 ? "variant" : "variants"}${estimate.models !== estimate.variants ? ` (${estimate.models} model runs)` : ""}`
    : estimate.stimuli * estimate.runs * estimate.models === estimate.trials
      ? `${estimate.stimuli} stimuli × ${estimate.runs} runs × ${estimate.models} models`
      : `${estimate.stimuli} stimuli across specs with their own runs and models`;
  return `${size} = ${estimate.trials} trials; judge passes: ${estimate.judgePasses}`;
}

/** Every file that decides what a billable command will do: consent covers the work, not just the command text. */
function workFiles(cmd: string, args: string[], root: string, stdinFile?: string): string[] {
  const files = new Set<string>();
  const add = (path: string | undefined): void => { if (path && existsSync(path) && statSync(path).isFile()) files.add(path); };
  const addSpec = (spec: string): void => { add(spec); add(join(dirname(spec), "eval.params.yaml")); };
  add(join(root, ".vally.yaml"));
  if (cmd === "eval" || cmd === "grade") specsFor(args, root).paths.forEach(addSpec);
  const plan = cmd === "experiment" && args[2] && !args[2].startsWith("-") ? canonicalPath(root, args[2]) : undefined;
  if (plan && existsSync(plan)) {
    add(plan);
    const evals = (readYaml(plan) as { evals?: unknown }).evals;
    for (const entry of Array.isArray(evals) ? evals : []) if (typeof entry === "string") expand(root, resolve(dirname(plan), entry)).forEach(addSpec);
  }
  if (cmd === "compare") {
    for (const value of [flag(args, "--baseline"), flag(args, "--treatment"), args[1]?.startsWith("-") ? undefined : args[1], ...flagValues(args, "-e", "--eval-spec")]) {
      if (!value) continue;
      const target = canonicalPath(root, value);
      if (existsSync(target) && statSync(target).isDirectory()) walkFiles(root, target, () => true, DISCOVERY_EXCLUDED).forEach(add);
      else add(target);
    }
  }
  if (stdinFile) {
    const input = canonicalPath(root, stdinFile);
    add(existsSync(input) || !stdinFile.replace(/\\/g, "/").startsWith("evals/fixtures/recorded-live/") ? input : canonicalPath(SHIPPED_ROOT, stdinFile));
  }
  return [...files].sort();
}

function previewKey(args: string[], stdinFile: string | undefined, estimate: VallyEstimate, files: string[]): string {
  const hash = createHash("sha256").update(JSON.stringify([args, stdinFile ?? null, estimate]));
  for (const file of files) hash.update("\0").update(file).update("\0").update(readFileSync(file));
  return hash.digest("hex");
}

/** Model ids listed under the registry's `models:` tiers; `default: auto` is not a model id. */
function registryModels(): Set<string> {
  const registry = yaml.parse(readFileSync(resolve(SHIPPED_ROOT, "../../../docs/_meta/registry.yaml"), "utf8")) as { models?: Record<string, unknown> } | null;
  const ids = new Set<string>();
  for (const tier of Object.values(registry?.models ?? {})) {
    if (Array.isArray(tier)) for (const id of tier) if (typeof id === "string") ids.add(id);
  }
  return ids;
}

/** Any `plugins` entry in the learner's project config: Studio never loads Vally plugins. */
function declaresPlugins(root: string): boolean {
  let plugins: unknown;
  try { plugins = readYaml(join(root, ".vally.yaml")).plugins; } catch { return false; }
  if (plugins === undefined || plugins === null) return false;
  return !(typeof plugins === "object" && Object.keys(plugins).length === 0);
}

function liveRunRoot(): string {
  if (process.env.COPILOT_EVAL_TEMP) return resolve(process.env.COPILOT_EVAL_TEMP);
  if (process.env.PUBLIC) return join(process.env.PUBLIC, "copilot-eval-tmp");
  return "/tmp/copilot-eval-tmp";
}

/** Configuration the Copilot runtime would load from any folder above `path`. */
function configAbove(path: string): string[] {
  const found: string[] = [];
  let dir = resolve(path);
  for (;;) {
    for (const marker of CONFIG_MARKERS) if (existsSync(join(dir, marker))) found.push(join(dir, marker));
    const parent = dirname(dir);
    if (parent === dir) return found;
    dir = parent;
  }
}

function liveEnv(runDir: string): NodeJS.ProcessEnv {
  const drop = new Set([...LIVE_CLEARED, ...LIVE_OVERRIDDEN]);
  // Windows variable names are case-insensitive: drop every spelling before setting the canonical one.
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !drop.has(name.toUpperCase())));
  const local = join(runDir, "local");
  const temp = join(local, "Temp");
  mkdirSync(temp, { recursive: true });
  return { ...env, LOCALAPPDATA: local, TEMP: temp, TMP: temp, TMPDIR: temp, VALLY_TELEMETRY_OPTOUT: "1", DO_NOT_TRACK: "1" };
}

const ANSI = /\u001b\[[0-?]*[ -/]*[@-~]/g;

/** Learner-facing text: no terminal escapes, and host folders replaced by short labels. */
function displayText(text: string, folders: [string | undefined, string][]): string {
  const forms: [string, string][] = [];
  for (const [folder, label] of folders) {
    if (!folder) continue;
    const variants = new Set([folder, resolve(folder)]);
    try { variants.add(realpathSync(folder)); } catch { /* a folder that no longer exists keeps its given spellings */ }
    for (const variant of [...variants]) {
      for (const form of [variant, variant.replace(/\\/g, "/"), variant.replace(/\\/g, "\\\\")]) if (form.length > 3) forms.push([form, label]);
    }
  }
  forms.sort((a, b) => b[0].length - a[0].length);
  let out = text.replace(ANSI, "");
  for (const [form, label] of forms) out = out.split(form).join(label);
  return out;
}

function validate(args: string[]): string | undefined {
  const cmd = args[0] ?? "";
  if (cmd === "node") return NODE_SCRIPTS.has(args[1] ?? "") ? undefined : "Only shipped Lab 27 Node tools are supported.";
  if (cmd === "--version" || cmd === "-V") return args.length === 1 ? undefined : "Version takes no flags.";
  if (!flags[cmd]) return `Unsupported Vally command: ${cmd || "(none)"}.`;
  if (cmd === "experiment" && args[1] !== "run") return "Use vally experiment run --dry-run (live runs require opt-in).";
  if (cmd === "experiment" && !args[2]) return "Provide an experiment file for vally experiment run.";
  if (cmd === "eval" && flag(args, "--suite") && flag(args, "-e", "--eval-spec")) return "--suite cannot be combined with --eval-spec.";
  if (cmd === "eval" && flag(args, "--suite") && flagValues(args, "--tag").length) return "--tag cannot be combined with --suite. Use one or the other.";
  for (let i = 1; i < args.length; i++) {
    const token = args[i] ?? "";
    if (token === "run" && cmd === "experiment" && i === 1) continue;
    if (!token.startsWith("-")) continue;
    const key = token.split("=")[0] ?? token;
    if (denied.has(key) || !flags[cmd]?.has(key)) return `Refused Vally flag: ${key}.`;
    if (bools.has(key)) {
      if (token.includes("=")) return `Vally flag ${key} takes no value.`;
      continue;
    }
    const value = token.includes("=") ? token.slice(key.length + 1) : args[++i];
    if (!value || value.startsWith("--")) return `Vally flag ${key} needs a value.`;
    if (key === "--runs" && (!/^\d+$/.test(value) || Number(value) < 1 || Number(value) > MAX_RUNS)) return `--runs must be between 1 and ${MAX_RUNS}.`;
    if (key === "--workers" && (!/^\d+$/.test(value) || Number(value) < 1 || Number(value) > MAX_WORKERS)) return `--workers must be between 1 and ${MAX_WORKERS}.`;
    if (key === "--max-retries" && (!/^\d+$/.test(value) || Number(value) > 2)) return "--max-retries must be between 0 and 2.";
    if (key === "--threshold" && (!Number.isFinite(Number(value)) || Number(value) < 0 || Number(value) > 1)) return "--threshold must be between 0 and 1.";
    if (key === "--output" && !["jsonl"].includes(value) && cmd !== "compare") return "Only --output jsonl is supported.";
    if (key === "--executor" || key === "--agent") {
      if (!["mock", "copilot-sdk", "copilot"].includes(value)) return "Unsupported Vally executor; use mock or copilot-sdk.";
    }
    if (key === "--param" && /^(RUN_DIR|EVALS_DIR|AGENTS_DIR)=/.test(value)) {
      const path = value.slice(value.indexOf("=") + 1);
      if (isAbsolute(path) || path.split(/[\\/]/).some((part) => part === "..")) return "Vally path parameters must stay inside the sandbox.";
    }
  }
  return undefined;
}

function validateSpecPaths(root: string, spec: string): void {
  let data: Record<string, unknown>;
  try { data = readYaml(spec); }
  catch {
    const raw = readFileSync(spec, "utf8");
    for (const match of raw.matchAll(/(?:^|\n)\s*(?:-\s*)?(src|dest|skills|assets|artifact_dir|diff_file):\s*["']?([^"'\s#]+)/g)) {
      const key = match[1] ?? "";
      const value = match[2] ?? "";
      if (key === "src" || key === "skills" || key === "assets" || key === "artifact_dir" || key === "diff_file") canonicalPath(root, resolve(dirname(spec), value));
      else if (isAbsolute(value) || value.split(/[\\/]/).includes("..")) throw new Error("Path escapes the sandbox.");
      else canonicalPath(root, value);
    }
    return;
  }
  walk(data, (item) => {
    for (const key of ["src", "dest", "skills", "assets", "artifact_dir", "diff_file"]) {
      const value = item[key];
      if (key === "src" && typeof value === "string") canonicalPath(root, resolve(dirname(spec), value));
      if (key === "dest" && typeof value === "string") {
        if (isAbsolute(value) || value.split(/[\\/]/).includes("..")) throw new Error(`Path escapes the sandbox: ${value}`);
        canonicalPath(root, value);
      }
      if (key === "skills" && Array.isArray(value)) for (const entry of value) if (typeof entry === "string") canonicalPath(root, resolve(dirname(spec), entry));
      if (key === "assets" || key === "artifact_dir" || key === "diff_file") {
        for (const entry of Array.isArray(value) ? value : [value]) if (typeof entry === "string") canonicalPath(root, resolve(dirname(spec), entry));
      }
    }
  });
}

function pathArgs(args: string[], root: string): string[] {
  const out = [...args];
  const cmd = args[0] ?? "";
  const positional = cmd === "experiment" ? 2 : cmd === "compare" || cmd === "lint" ? 1 : -1;
  const value = positional >= 0 ? args[positional] : undefined;
  if (value && !value.startsWith("-")) out[positional] = canonicalPath(root, value);
  for (let i = 0; i < args.length; i++) {
    const token = args[i] ?? "";
    const [key, inline] = token.split("=");
    if (paths.has(key ?? "") && (inline !== undefined || args[i + 1] !== undefined)) {
      const value = inline ?? args[i + 1] ?? "";
      if (key === "--output-dir") { canonicalPath(root, value); continue; }
      if (value === "." || value === "stdin") continue;
      if (key === "--eval-filter" && !value.includes("/")) continue;
      const confined = canonicalPath(root, value);
      if (inline !== undefined) out[i] = `${key}=${confined}`;
      else { out[i + 1] = confined; i++; }
    }
  }
  return out;
}

function copyMissing(boundary: string, source: string, target: string, filter: (path: string) => boolean = () => true): void {
  if (!filter(source)) return;
  canonicalPath(boundary, target);
  if (statSync(source).isDirectory()) {
    mkdirSync(target, { recursive: true });
    for (const entry of readdirSync(source, { withFileTypes: true })) {
      if (entry.isSymbolicLink()) continue;
      copyMissing(boundary, join(source, entry.name), join(target, entry.name), filter);
    }
  } else if (!existsSync(target)) {
    mkdirSync(dirname(target), { recursive: true });
    cpSync(source, target);
  }
}

function copyStaticProject(copy: string): string {
  const project = join(copy, "labs/fixtures/lab27");
  mkdirSync(dirname(project), { recursive: true });
  copyMissing(copy, SHIPPED_ROOT, project, (source) => !source.includes(`${sep}vally-results`) && !source.includes(`${sep}recorded-live`) && !source.includes(`${sep}node_modules`));
  for (const part of [".github/agents", ".github/skills"]) {
    const source = resolve(SHIPPED_ROOT, "../../..", part);
    if (existsSync(source)) copyMissing(copy, source, join(copy, part));
  }
  const dotnet = resolve(SHIPPED_ROOT, "../../..", "dotnet");
  for (const part of DOTNET_SOURCES) {
    const source = join(dotnet, part);
    if (existsSync(source)) {
      copyMissing(copy, source, join(copy, "dotnet", part));
    }
  }
  return project;
}

function copyComparisonProject(root: string): void {
  const project = canonicalPath(root, "labs/fixtures/lab27");
  const parts = [".vally.yaml", "evals/comparisons", "evals/fixtures/StudentsController.seeded.cs", "evals/fixtures/agent-stubs", ...COMPARISON_GRADERS.map((name) => `evals/graders/${name}`)];
  for (const part of parts) copyMissing(root, join(SHIPPED_ROOT, part), join(project, part));
  for (const name of ["dotnet-testing", "coding-standards"]) {
    const part = `.github/skills/${name}`;
    copyMissing(root, resolve(SHIPPED_ROOT, "../../..", part), join(root, part));
  }
  for (const part of DOTNET_SOURCES) {
    const source = resolve(SHIPPED_ROOT, "../../..", "dotnet", part);
    if (existsSync(source)) copyMissing(root, source, join(root, "dotnet", part));
  }
}

function copyHostedFixture(): { cwd: string; copy: string } {
  // Outside the learner sandbox: the sandbox file APIs must never reach the shipped graders mid-run.
  const copy = mkdtempSync(join(tmpdir(), "lab27-vally-hosted-"));
  const project = copyStaticProject(copy);
  return { cwd: project, copy };
}

function prepareComparisonSpec(root: string, value: string): string | undefined {
  const normalized = value.replace(/\\/g, "/");
  if (!COMPARISON_SPECS.has(normalized)) return undefined;
  const top = canonicalPath(root, normalized);
  const mirror = canonicalPath(root, "labs/fixtures/lab27");
  if (!existsSync(join(mirror, ".vally.yaml"))) copyComparisonProject(root);
  if (!existsSync(top)) {
    mkdirSync(dirname(top), { recursive: true });
    cpSync(join(SHIPPED_ROOT, normalized), top);
  }
  for (const name of COMPARISON_GRADERS) {
    const path = `evals/graders/${name}`;
    const target = canonicalPath(root, path);
    if (!existsSync(target)) {
      mkdirSync(dirname(target), { recursive: true });
      cpSync(join(SHIPPED_ROOT, path), target);
    }
  }
  // The command's visible path is the learner sandbox copy; Vally needs the shipped
  // repository-relative layout for its six-level sources. Keep that layout inside
  // the sandbox too, and let edits to the visible spec be the authoritative input.
  const mapped = canonicalPath(root, join("labs/fixtures/lab27", normalized));
  mkdirSync(dirname(mapped), { recursive: true });
  if (top !== mapped) cpSync(top, mapped, { force: true });
  return mapped;
}

function replaceSpecArgs(args: string[], replacements: Map<string, string>): string[] {
  const mapped = [...args];
  for (let index = 0; index < args.length; index++) {
    const token = args[index] ?? "";
    const inline = token.startsWith("-e=") || token.startsWith("--eval-spec=");
    if (!inline && token !== "-e" && token !== "--eval-spec") continue;
    const value = inline ? token.slice(token.indexOf("=") + 1) : args[index + 1] ?? "";
    const replacement = replacements.get(value);
    if (!replacement) continue;
    if (inline) mapped[index] = `${token.split("=")[0]}=${replacement}`;
    else mapped[index + 1] = replacement;
  }
  return mapped;
}

const WRAPPER = `import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
const input = JSON.parse(fs.readFileSync(process.env.EVALUATE_GRADER_INPUT, "utf8"));
const source = fs.readFileSync(path.resolve(process.cwd(), ".vally-grading/learner/tool-calls-issued.mjs"), "utf8");
const ctx = Object.create(null);
ctx.__INPUT__ = JSON.stringify({ trajectory: input.trajectory, config: input.config && input.config.env && input.config.env.ISSUED_CALL_CONFIG ? JSON.parse(input.config.env.ISSUED_CALL_CONFIG) : input.config || {} });
const script = "(function(){\\n" + source.replace(/\\bexport\\s+function\\s+/g, "function ") + "\\nconst i=JSON.parse(globalThis.__INPUT__); return JSON.stringify(gradeIssuedToolCalls(i.trajectory,i.config));})()";
const value = vm.runInNewContext(script, ctx, { timeout: 2000, microtaskMode: "afterEvaluate" });
process.stdout.write(value);
`;

function confinedSpecs(args: string[], root: string): { args: string[]; cleanup: string[] } {
  const cmd = args[0] ?? "";
  if (cmd !== "eval" && cmd !== "grade") return { args, cleanup: [] };
  const explicit = specValues(args);
  const suite = flag(args, "--suite");
  const selected = explicit.length ? explicit : cmd === "eval" ? specsFor(args, root).paths : [];
  const cleanup: string[] = [];
  const replacements = new Map<string, string>();
  for (const selectedPath of selected) {
    const spec = canonicalPath(root, selectedPath);
    if (!existsSync(spec)) continue;
    const data = readYaml(spec);
    let wrapped = false;
    walk(data, (item) => {
      const env = item.grading_environment as { files?: { src?: string; dest?: string }[] } | undefined;
      if (!Array.isArray(env?.files)) return;
      for (const file of env.files) {
        if (!file.src?.endsWith("tool-calls-issued.mjs") || !file.dest?.endsWith(".mjs")) continue;
        const source = canonicalPath(root, resolve(dirname(spec), file.src));
        if (!existsSync(source)) continue;
        const work = mkdtempSync(join(root, ".vally-worker-"));
        cleanup.push(work);
        const wrapper = join(work, "wrapper.mjs");
        writeFileSync(wrapper, WRAPPER, "utf8");
        file.src = relative(dirname(spec), wrapper).replace(/\\/g, "/");
        env.files?.push({ src: relative(dirname(spec), source).replace(/\\/g, "/"), dest: ".vally-grading/learner/tool-calls-issued.mjs" });
        wrapped = true;
        break;
      }
    });
    if (!wrapped) continue;
    walk(data, (item) => {
      if (item.type !== "program") return;
      const config = item.config as { program?: string; args?: string[] } | undefined;
      if (config?.args?.some((arg) => arg.endsWith("tool-calls-issued.mjs"))) {
        config.program = process.execPath;
        config.args = ["--permission", "--allow-fs-read=*", ...(config.args ?? [])];
      }
    });
    const temp = join(dirname(spec), `.vally-confined-${randomUUID()}.yaml`);
    writeFileSync(temp, yaml.stringify(data), "utf8");
    cleanup.push(temp);
    replacements.set(selectedPath, temp);
  }
  if (replacements.size === 0) return { args, cleanup };
  const mapped = [...args];
  if (explicit.length) {
    for (let index = 0; index < args.length; index++) {
      const token = args[index] ?? "";
      const name = token === "-e" || token === "--eval-spec" ? args[index + 1] : token.startsWith("-e=") || token.startsWith("--eval-spec=") ? token.slice(token.indexOf("=") + 1) : undefined;
      const replacement = name ? replacements.get(name) : undefined;
      if (!replacement) continue;
      if (token.includes("=")) mapped[index] = `${token.split("=")[0]}=${replacement}`;
      else mapped[index + 1] = replacement;
    }
  } else {
    // --suite, --tag or project discovery: hand Vally the same specs explicitly, so each
    // confined copy replaces its original instead of Vally discovering the unconfined one.
    for (let index = mapped.length - 1; index >= 0; index--) {
      const token = mapped[index] ?? "";
      if (token === "--suite") mapped.splice(index, 2);
      else if (token.startsWith("--suite=")) mapped.splice(index, 1);
    }
    for (const selectedPath of selected) mapped.push("-e", replacements.get(selectedPath) ?? selectedPath);
    if (suite) {
      const config = readYaml(join(root, ".vally.yaml"));
      const filter = suiteFilter(((config.suites ?? {}) as Record<string, { filter?: unknown }>)[suite]?.filter);
      for (const [key, values] of Object.entries(filter.include)) mapped.push("--tag", `${key}=${values.join(",")}`);
      for (const [key, values] of Object.entries(filter.exclude)) mapped.push("--tag", `${key}!=${values.join(",")}`);
    }
  }
  return { args: mapped, cleanup };
}

function envFor(root: string): NodeJS.ProcessEnv {
  const home = join(root, ".vally-home");
  mkdirSync(home, { recursive: true });
  return { PATH: dirname(process.execPath), HOME: home, USERPROFILE: home, NODE_ENV: "production", VALLY_TELEMETRY_OPTOUT: "1", DO_NOT_TRACK: "1" };
}

function latestResults(dir: string): string | undefined {
  if (!existsSync(dir)) return undefined;
  const found: string[] = [];
  const visit = (folder: string): void => {
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      const p = join(folder, entry.name);
      if (entry.isDirectory()) visit(p);
      else if (entry.name === "results.jsonl" && p !== join(dir, "results.jsonl")) found.push(p);
    }
  };
  visit(dir);
  return found.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];
}

function copyRecording(root: string, path: string): string | undefined {
  const marker = "evals/fixtures/recorded-live/";
  const normalized = path.replace(/\\/g, "/");
  const frozen = normalized.includes(marker) || normalized === "evals/fixtures/recorded-live";
  const known = /^evals\/fixtures\/(?:recorded-results\.jsonl|hook-payload-[\w-]+\.json)$/.test(normalized);
  if (!frozen && !known) return undefined;
  const source = canonicalPath(SHIPPED_ROOT, normalized);
  const destination = canonicalPath(root, normalized);
  if (existsSync(source) && (!existsSync(destination) || frozen)) {
    mkdirSync(dirname(destination), { recursive: true });
    cpSync(source, destination, { recursive: true, force: true });
  }
  return destination;
}

export async function runVallyCommand(request: VallyRequest): Promise<VallyResult> {
  const mode = request.mode ?? studioMode();
  const root = resolve(request.root);
  const args = [...request.args];
  const cmd = args[0] ?? "";
  const issue = validate(args);
  if (issue) return Promise.resolve(result(403, issue));
  if (ACTIVE.has(root)) return Promise.resolve(result(409, "A Vally run is already active in this sandbox. Wait for it to finish."));
  let runRoot = root;
  let temp: string | undefined;
  let confined: string[] = [];
  let liveDir: string | undefined;
  try {
    if (cmd === "node") {
      const tool = args[1] ?? "";
      if (mode === "hosted") ({ cwd: runRoot, copy: temp } = copyHostedFixture());
      if (mode === "hosted" && tool.endsWith("self-check.cjs")) copyRecording(runRoot, "evals/fixtures/recorded-live");
      const script = join(mode === "hosted" ? runRoot : SHIPPED_ROOT, tool);
      if (tool.endsWith("eval-cost.cjs")) {
        const input = args[2] ?? "";
        if (input) copyRecording(root, input);
        if (input && !existsSync(canonicalPath(root, input))) return result(1, `Input not found: ${input}.`);
        if (input) args[2] = canonicalPath(root, input);
        const max = args.indexOf("--max-aic");
        if (max >= 0 && (!Number.isFinite(Number(args[max + 1])) || Number(args[max + 1]) <= 0)) return result(403, "A cost ceiling must be a positive number.");
      }
      if (request.stdinFile) {
        copyRecording(root, request.stdinFile);
        if (!existsSync(canonicalPath(root, request.stdinFile))) return result(1, `Input not found: ${request.stdinFile}.`);
      }
      ACTIVE.add(root);
      return await execute([script, ...args.slice(2)], runRoot, root, request, { tool });
    }
    if (mode === "local" && cmd !== "--version" && cmd !== "-V" && declaresPlugins(root)) {
      return result(403, "Lab Studio never loads Vally plugins. Remove `plugins` from .vally.yaml and run again.");
    }
    if (mode === "hosted") ({ cwd: runRoot, copy: temp } = copyHostedFixture());
    const specs = specValues(args);
    const localComparisons = new Map<string, string>();
    for (const spec of specs) {
      const own = existsSync(canonicalPath(root, spec));
      if (mode === "local" && cmd === "grade") {
        const comparison = prepareComparisonSpec(root, spec);
        if (comparison) localComparisons.set(spec, comparison);
      }
      if (mode === "hosted" && cmd === "lint" && own) validateSpecPaths(root, canonicalPath(root, spec));
      if (mode === "hosted" && cmd !== "lint" && own && !existsSync(join(runRoot, spec))) return Promise.resolve(result(403, "Hosted mode runs only shipped static-grader specs. Use local Studio for learner graders."));
      if (mode === "hosted" && cmd !== "lint" && !existsSync(join(runRoot, spec))) return Promise.resolve(result(403, "Hosted mode runs only shipped static-grader specs."));
    }
    if (mode === "hosted" && ["eval", "grade"].includes(cmd)) {
      const selected = specsFor(args, runRoot).paths;
      if (cmd === "eval" && !flag(args, "--suite") && !specs.length) return Promise.resolve(result(403, "Hosted mode requires a shipped spec or suite."));
      if (cmd === "grade" && !specs.length) return Promise.resolve(result(403, "Hosted mode requires a shipped static-grader spec."));
      if (selected.some((p) => !p.startsWith(runRoot + sep) || !existsSync(p))) return Promise.resolve(result(403, "Hosted mode runs only shipped static-grader specs."));
    }
    const classification = classifyVally(args, mode, mode === "hosted" ? runRoot : root, request.stdinFile);
    if (classification.billable && mode === "hosted") return Promise.resolve(result(403, "Billable Vally commands are disabled in hosted Studio. Read the committed recording or run local Studio."));
    if (classification.billable) {
      const key = previewKey(args, request.stdinFile, classification.estimate, workFiles(cmd, args, root, request.stdinFile));
      const opted = request.liveOptIn?.confirmLive === true && Number.isFinite(request.liveOptIn.maxAic) && request.liveOptIn.maxAic > 0;
      if (!opted || PREVIEWS.get(root) !== key) {
        PREVIEWS.set(root, key);
        return Promise.resolve({ ...result(403, `Explicit live opt-in is required: ${describeEstimate(classification.estimate)}. To run exactly this command, confirm it again with a positive agent AIC budget; the budget is checked after the run and does not stop spending. Judge usage is outside agent AIC.`, true), billable: true, estimate: classification.estimate });
      }
      PREVIEWS.delete(root);
    }
    const requested = [flag(args, "--model"), flag(args, "--judge-model"), ...flagValues(args, "--param").filter((value) => value.startsWith("MODEL=")).map((value) => value.slice("MODEL=".length))]
      .filter((value): value is string => Boolean(value)).flatMap((value) => value.split(",")).map((value) => value.trim());
    if (classification.billable && requested.length) {
      const models = registryModels();
      if (requested.some((model) => !models.has(model))) return Promise.resolve(result(403, "Only registry model IDs may be used for live Studio runs."));
    }
    if (classification.billable) {
      const liveRoot = liveRunRoot();
      mkdirSync(liveRoot, { recursive: true });
      const above = configAbove(liveRoot);
      if (above.length) {
        const shown = (path: string) => displayText(path, [[homedir(), "~"]]);
        return Promise.resolve(result(403, `The live run folder ${shown(liveRoot)} is not isolated: the Copilot runtime would load ${above.map(shown).join(", ")}. Set COPILOT_EVAL_TEMP to a folder with no such configuration above it.`));
      }
      liveDir = mkdtempSync(join(liveRoot, "studio-"));
    }
    let mapped = pathArgs(args, root);
    if (localComparisons.size) mapped = replaceSpecArgs(mapped, new Map([...localComparisons].map(([spec, target]) => [canonicalPath(root, spec), target])));
    if (mode === "hosted") {
      const positional = cmd === "experiment" ? 2 : cmd === "lint" ? 1 : -1;
      const value = positional >= 0 ? args[positional] : undefined;
      if (value && !value.startsWith("-") && !existsSync(canonicalPath(root, value)) && existsSync(join(runRoot, value))) mapped[positional] = join(runRoot, value);
      if (cmd === "experiment" && value && existsSync(canonicalPath(root, value)) && !existsSync(join(runRoot, value))) return result(403, "Hosted mode runs only shipped experiment plans. Use local Studio for learner plans.");
    }
    if (mode === "local") {
      const prepared = confinedSpecs(mapped, root);
      confined = prepared.cleanup;
      if (prepared.args !== mapped) mapped = pathArgs(prepared.args, root);
    }
    if (mode === "hosted") {
      for (let index = 0; index < args.length; index++) {
        const token = args[index] ?? "";
        const inline = token.startsWith("-e=") || token.startsWith("--eval-spec=");
        if (!inline && token !== "-e" && token !== "--eval-spec") continue;
        const spec = inline ? token.slice(token.indexOf("=") + 1) : args[index + 1] ?? "";
        if (cmd !== "lint" || !existsSync(canonicalPath(root, spec))) {
          const target = join(runRoot, spec);
          if (inline) mapped[index] = `${token.split("=")[0]}=${target}`;
          else mapped[index + 1] = target;
        }
      }
    }
    if (request.stdinFile) copyRecording(root, request.stdinFile);
    if (request.stdinFile && !existsSync(canonicalPath(root, request.stdinFile))) return Promise.resolve(result(1, `Input not found: ${request.stdinFile}. Run vally eval first or choose a committed recording.`));
    if (cmd === "eval" || cmd === "experiment") {
      for (let i = 0; i < mapped.length; i++) {
        if (mapped[i] === "--output-dir") { mapped.splice(i, 2); i--; }
        else if (mapped[i]?.startsWith("--output-dir=")) { mapped.splice(i, 1); i--; }
      }
      const out = canonicalPath(root, "vally-results");
      mkdirSync(out, { recursive: true });
      mapped.push("--output-dir", out);
    }
    if (cmd === "compare" && flag(args, "--output")) {
      const index = args.findIndex((a) => a === "--output" || a.startsWith("--output="));
      if (index >= 0 && flag(args, "--output") !== "jsonl") {
        const value = flag(args, "--output") ?? "";
        if (args[index]?.includes("=")) mapped[index] = `--output=${canonicalPath(root, value)}`;
        else mapped[index + 1] = canonicalPath(root, value);
      }
    }
    if (cmd === "eval" && mode === "hosted" && !flag(args, "--executor", "--agent")) mapped.push("--executor", "mock");
    if (cmd === "eval" && mode === "hosted" && flag(args, "--executor", "--agent") !== "mock") return Promise.resolve(result(403, "Hosted Vally runs only the mock executor."));
    if (cmd === "eval" && mode === "local" && flag(args, "--executor", "--agent") !== "mock" && !classification.billable) return Promise.resolve(result(403, "Live Vally evals require opt-in."));
    if (cmd === "grade" && !request.stdinFile && !flag(args, "--run-id")) return Promise.resolve(result(1, "Provide a results file on stdin, for example: vally grade -e <spec> < vally-results/results.jsonl."));
    ACTIVE.add(root);
    return await execute(mapped, runRoot, root, request, { billable: classification.billable, opt: request.liveOptIn, liveDir, trials: classification.estimate.trials }).finally(() => {
      ACTIVE.delete(root);
    });
  } catch (error) {
    return Promise.resolve(result(403, error instanceof Error ? error.message : String(error)));
  } finally {
    if (temp) rmSync(temp, { recursive: true, force: true });
    for (const path of confined) if (existsSync(path)) rmSync(path, { recursive: true, force: true });
    // Trial workspaces live under the isolated live folder; a still-closing runtime may hold a file briefly.
    if (liveDir) {
      try { rmSync(liveDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* best effort: the folder holds only disposable trial copies */ }
    }
    ACTIVE.delete(root);
  }
}

interface ExecuteOptions { billable?: boolean; opt?: LiveOptIn; tool?: string; liveDir?: string; trials?: number }

function hasFailedTrial(file: string | undefined): boolean {
  if (!file) return false;
  try {
    return readFileSync(file, "utf8").split(/\r?\n/).some((line) => {
      try {
        const row = JSON.parse(line) as { type?: string; status?: string; gradeResult?: { passed?: boolean } };
        return row.type === "trial-result" && row.status === "success" && row.gradeResult?.passed === false;
      } catch { return false; }
    });
  } catch { return false; }
}

async function execute(args: string[], cwd: string, root: string, request: VallyRequest, options: ExecuteOptions = {}): Promise<VallyResult> {
  const { billable = false, opt, tool, liveDir, trials = 1 } = options;
  const entry = tool ? args[0] ?? "" : join(cliRoot, "dist/index.js");
  const command = tool ? args.slice(1) : args;
  const env = billable && liveDir ? liveEnv(liveDir) : envFor(root);
  const cap = args[0] === "grade" ? GRADE_MAX_BUFFER : MAX_BUFFER;
  const timeout = billable ? Math.min(LIVE_TIMEOUT_MAX, Math.max(LIVE_TIMEOUT, trials * 60_000)) : args[0] === "grade" ? GRADE_TIMEOUT : args[0] === "eval" ? EVAL_TIMEOUT : FREE_TIMEOUT;
  if (tool?.endsWith("pre-tool-guard.cjs")) env.EVALUATE_WORKSPACE = root;
  if (tool?.endsWith("guarded-commands.cjs")) {
    env.EVALUATE_WORKSPACE = root;
    if (request.stdinFile) env.EVALUATE_GRADER_INPUT = canonicalPath(root, request.stdinFile);
    env.GUARD_CONFIG = JSON.stringify({ forbiddenArgSubstrings: [{ toolName: "bash", substring: "git push" }], forbiddenWorkspaceSubstrings: ["guard-secret-sentinel"] });
  }
  const output = canonicalPath(root, "vally-results");
  mkdirSync(output, { recursive: true });
  // Folders this run creates are its own results; anything already here belongs to earlier runs.
  const before = new Set(readdirSync(output));
  const out = await new Promise<{ code: number; stdout: string; stderr: string; started: boolean }>((resolveRun) => {
    let started = false;
    let stdinError: NodeJS.ErrnoException | undefined;
    const child = execFile(process.execPath, [entry, ...command], {
      cwd, env, timeout, maxBuffer: cap,
    }, (error, stdout, stderr) => {
      const e = error as (Error & { code?: number | string; killed?: boolean }) | null;
      if (e?.killed || e?.code === "ETIMEDOUT") return resolveRun({ code: 124, stdout, stderr: `Vally timed out after ${timeout / 1000} s; retry with a smaller run.`, started });
      if (e?.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER") return resolveRun({ code: 125, stdout, stderr: `Vally output exceeded the ${cap / 1024} KiB cap.`, started });
      if (!e && stdinError) return resolveRun({ code: 1, stdout, stderr: `Could not send Vally stdin: ${stdinError.code ?? stdinError.message}.`, started });
      resolveRun({ code: e ? (typeof e.code === "number" ? e.code : 1) : 0, stdout, stderr, started });
    });
    child.on("spawn", () => { started = true; });
    // Vally may exit on a bad spec before reading stdin. The pipe can then fail
    // with EOF/EPIPE; preserve Vally's real exit and diagnostics, not a server crash.
    child.stdin?.on("error", (error: NodeJS.ErrnoException) => { stdinError = error; });
    if (request.stdinFile && !tool?.endsWith("guarded-commands.cjs")) {
      const input = canonicalPath(root, request.stdinFile);
      child.stdin?.end(readFileSync(input));
    } else child.stdin?.end();
  });
  const folders: [string | undefined, string][] = [[root, "<workspace>"], [cwd === root ? undefined : cwd, "<fixture>"], [SHIPPED_ROOT, "<fixture>"], [REPO_ROOT, "<repo>"], [liveDir, "<live-run>"], [tmpdir(), "<tmp>"], [homedir(), "~"]];
  const shown = (text: string): string => displayText(text, folders);
  const stdout = shown(out.stdout);
  const stderr = shown(out.stderr);
  const blocks = `${stdout}${stderr ? `${stdout && !stdout.endsWith("\n") ? "\n" : ""}${stderr}` : ""}`
    .split(/\r?\n/).filter((line) => line !== "").map((text): TermBlock => ({ text, sim: false, tone: out.code && /error|fail|timed out|exceeded/i.test(text) ? "error" : undefined }));
  const fresh = readdirSync(output).filter((name) => !before.has(name)).map((name) => join(output, name)).filter((path) => statSync(path).isDirectory()).sort();
  const ownResults = fresh.map((dir) => join(dir, "results.jsonl")).find((file) => existsSync(file));
  const label = tool?.split("/").at(-1)?.replace(".cjs", "") ?? args[0] ?? "command";
  writeFileSync(join(output, `last-${label}.txt`), `${stdout}${stderr}`, "utf8");
  if (args[0] === "eval" && ownResults) cpSync(ownResults, join(output, "results.jsonl"));
  if (args[0] === "grade" && stdout.trim()) writeFileSync(join(output, "grade-results.jsonl"), stdout, "utf8");
  let exitCode = out.code;
  if (billable && opt) {
    // The agent AIC budget prices agent trials only: a live eval or a live experiment. Mock evals with
    // a judge, judge re-grades and compare spend judge tokens, which Vally reports outside agent AIC.
    const agentRun = (args[0] === "eval" && flag(args, "--executor", "--agent") !== "mock") || args[0] === "experiment";
    const target = !agentRun ? undefined : args[0] === "eval" ? ownResults : fresh.find((dir) => latestResults(dir) !== undefined);
    if (!agentRun) {
      blocks.push({ text: "Agent AIC budget not applied: this command spends judge tokens only, which Vally reports outside agent AIC. The judge-pass count you confirmed is its size.", sim: false, tone: "dim" });
    } else if (!target) {
      blocks.push({ text: "Budget status: UNKNOWN. This run wrote no results folder of its own, so it was not priced from an earlier run.", sim: false, tone: "error" });
      if (out.code === 0) exitCode = 2;
    } else {
      const cost = join(SHIPPED_ROOT, "evals/graders/eval-cost.cjs");
      const priced = await new Promise<{ text: string; code: number }>((resolveCost) => {
        execFile(process.execPath, [cost, target, "--max-aic", String(opt.maxAic)], { cwd: root, env: {}, timeout: FREE_TIMEOUT, maxBuffer: MAX_BUFFER }, (error, stdout, stderr) => {
          const failure = error as (Error & { code?: number | string }) | null;
          const code = failure ? (typeof failure.code === "number" ? failure.code : 1) : 0;
          resolveCost({ text: `${stdout}${stderr}${failure ? `\nBudget command exit: ${code}` : ""}`, code });
        });
      });
      blocks.push({ text: shown(priced.text), sim: false, ...(priced.code ? { tone: "error" as const } : {}) });
      // A run over the approved budget (FAIL) or one that cannot be priced (UNKNOWN) is not a success.
      if (out.code === 0 && priced.code !== 0) exitCode = priced.code;
    }
  }
  blocks.push({ text: `exit code ${exitCode}`, sim: false, tone: exitCode ? "error" : "dim" });
  const redEvidence = out.started && out.code === 1 && args[0] === "lint" && /\bscoring-threshold-range\b/.test(`${stdout}\n${stderr}`)
    ? "threshold" as const
    : out.started && out.code === 1 && args[0] === "eval" && flag(args, "--executor", "--agent") === "mock" &&
        args.includes("--require-pass") && hasFailedTrial(ownResults)
      ? "failed-trial" as const
      : undefined;
  return { blocks, exitCode, billable, started: out.started, redEvidence };
}
