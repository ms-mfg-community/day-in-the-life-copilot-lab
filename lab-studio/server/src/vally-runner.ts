import { execFile } from "node:child_process";
import {
  cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync,
  readdirSync, realpathSync, rmSync, statSync, writeFileSync,
} from "node:fs";
import { createHash } from "node:crypto";
import { homedir, tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import type { TermBlock } from "./sim-terminal.js";
import {
  canonicalPath, checkFileSize, checkResultFolders, checkSpecPaths, checkYamlFile, cliRoot, expand, flag, flagValues, getParamsFilePath, loadSpec, newResolution,
  prepareExperiment, prepareSpecs, readYaml, Refusal, resolvePlan, savedResults, selectSpecs, SHIPPED_ROOT, specDetails, specValues, walkFiles, yaml,
  type SavedResult, type SpecDetails, type SpecMapper, type VallyResolution,
} from "./vally-spec.js";
export { canonicalPath, FREE_GRADER_TYPES, SHIPPED_ROOT } from "./vally-spec.js";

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
// The time limit asks Vally to stop, and a paid run needs that to end its agent. A Vally that is busy cannot answer, so it is then ended.
const KILL_GRACE = 5_000;
const MAX_RUNS = 10;
const MAX_WORKERS = 16;
// ghcp-was-here: synchronous preview caps staged entries and bytes; upgrade to an interruptible asynchronous walk for larger trees.
const MAX_FINGERPRINT_ENTRIES = 10_000;
const MAX_FINGERPRINT_BYTES = 64 * 1024 * 1024;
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
const DISCOVERY_EXCLUDED = new Set([".git", "dist", "node_modules"]);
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

export type StudioMode = "local" | "hosted";
export interface LiveOptIn { confirmLive: boolean; maxAic: number }
export interface VallyRequest { args: string[]; stdinFile?: string; liveOptIn?: LiveOptIn; mode?: StudioMode; root: string }
export interface VallyResult { blocks: TermBlock[]; exitCode: number; billable?: boolean; optIn?: boolean; estimate?: VallyEstimate; started: boolean; redEvidence?: "threshold" | "failed-trial" }
export interface VallyEstimate { stimuli: number; runs: number; models: number; trials: number; judgePasses: number; variants?: number }

/**
 * May a learner's own grader run here? In local mode it is the learner's machine. In hosted mode only where every learner has a sandbox of
 * their own, and the deployment says so. This never allows a paid run: `mode` alone decides that.
 */
export function runsOwnGraders(mode: StudioMode, env: NodeJS.ProcessEnv = process.env): boolean {
  return mode === "local" || env.LAB_STUDIO_OWN_GRADERS === "1";
}

/** A command that is still running reads and writes the workspace, so it must not be replaced under it. */
export function isVallyBusy(): boolean {
  return ACTIVE.size > 0;
}

export function studioMode(env: NodeJS.ProcessEnv = process.env): StudioMode {
  return env.LAB_STUDIO_HOSTED !== "1" && env.LAB_STUDIO_MODE === "local" ? "local" : "hosted";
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

/** Vally grades a saved result by the case its trajectory names. */
function gradeJudgePasses(results: SavedResult[], details: SpecDetails[]): number {
  return results.reduce((sum, { stimulus, trajectory }) => {
    const name = trajectory?.stimulus?.name ?? stimulus;
    return sum + (typeof name === "string" ? details.reduce((count, detail) => count + (detail.byStimulus.get(name) ?? 0), 0) : 0);
  }, 0);
}

/** Each Vally plan is one eval × variant; sum its resolved stimuli and effective runs. */
async function experimentEstimate(args: string[], root: string, resolution: VallyResolution, mapSpec?: SpecMapper): Promise<VallyEstimate | undefined> {
  const value = args[2];
  if (!value || value.startsWith("-")) return undefined;
  const file = canonicalPath(root, value);
  if (!existsSync(file)) return undefined;
  const plan = await resolvePlan(file, args, root, resolution, mapSpec);
  const only = flag(args, "--variant");
  if (only && !plan.variantNames.includes(only)) throw new Error(`Lab Studio does not run an unknown variant (${only}). Run it with Vally in your own terminal.`);
  const selected = only ? plan.plans.filter((entry) => entry.variant === only) : plan.plans;
  if (!selected.length) return undefined;
  const variants = new Set(selected.map((entry) => entry.variant));
  const firstVariant = selected[0]!.variant;
  const stimuli = selected.filter((entry) => entry.variant === firstVariant).reduce((sum, entry) => sum + entry.effectiveSpec.stimuli.length, 0);
  const cliRuns = Number(flag(args, "--runs") ?? 0);
  const modelCount = variants.size;
  let trials = 0;
  let judgePasses = 0;
  let runs = 1;
  for (const entry of selected) {
    const detail = specDetails(entry.effectiveSpec);
    const count = cliRuns || detail.runs;
    trials += detail.stimuli * count;
    judgePasses += detail.judgeStimuli * count;
    runs = Math.max(runs, count);
  }
  return { stimuli, runs, models: modelCount, trials, judgePasses, variants: variants.size };
}

function comparisonMapper(root: string): SpecMapper {
  return (path) => {
    const normalized = relative(root, path).replace(/\\/g, "/");
    return COMPARISON_SPECS.has(normalized) ? resolve(root) === resolve(SHIPPED_ROOT) ? path : prepareComparisonSpec(root, normalized) : undefined;
  };
}

function localComparisonArgs(args: string[], root: string): string[] {
  if (args[0] !== "eval" && args[0] !== "grade") return args;
  const map = new Map<string, string>();
  for (const spec of specValues(args)) {
    if (resolve(root) === resolve(SHIPPED_ROOT)) continue;
    const comparison = prepareComparisonSpec(root, spec);
    if (comparison) map.set(spec, comparison);
  }
  return replaceSpecArgs(args, map);
}

export async function classifyVally(args: string[], mode: StudioMode, root: string, stdinFile?: string, resolution = newResolution(), stdin?: Buffer): Promise<{ billable: boolean; estimate: VallyEstimate }> {
  const cmd = args[0] ?? "";
  const mapSpec = mode === "local" ? comparisonMapper(root) : undefined;
  if (cmd === "experiment") {
    const plan = await experimentEstimate(args, root, resolution, mapSpec);
    if (plan) return { billable: !args.includes("--dry-run"), estimate: plan };
  }
  const selected = mode === "local" ? localComparisonArgs(args, root) : args;
  const specs = cmd === "eval" || cmd === "grade" ? await selectSpecs(selected, root, resolution) : undefined;
  if (cmd === "grade" && specs && specs.paths.length > 1) throw new Error("Lab Studio does not run a grade selector that matches more than one spec. Run it with Vally in your own terminal.");
  const paths = (specs?.paths ?? []).filter((path) => existsSync(path));
  const details = await Promise.all(paths.map(async (path) => specDetails(await loadSpec(path, selected, root, resolution, specs?.project), specs?.filter)));
  const judges = details.reduce((n, item) => n + item.judges, 0);
  const cliRuns = flag(args, "--runs");
  const cliModels = new Set((flag(args, "--model") ?? "").split(",").map((value) => value.trim()).filter(Boolean)).size;
  const runsFor = (detail?: { runs: number }): number => {
    const value = Number(cliRuns ?? detail?.runs ?? 1);
    return Number.isFinite(value) && value > 0 ? value : 1;
  };
  const modelsFor = (detail?: { models: string[] }): number => cliModels || detail?.models.length || 1;
  const stimuli = details.reduce((n, item) => n + item.stimuli, 0);
  const knownStimuli = paths.length > 0;
  const trialStimuli = knownStimuli ? stimuli : cmd === "eval" && !specValues(args).length ? 0 : 1;
  // Each spec runs its own stimuli with its own runs and models: sum them, never borrow the first spec's.
  const trials = knownStimuli ? details.reduce((n, item) => n + item.stimuli * runsFor(item) * modelsFor(item), 0) : trialStimuli * runsFor() * modelsFor();
  const evalJudgePasses = details.reduce((n, item) => n + item.judgeStimuli * runsFor(item) * modelsFor(item), 0);
  const runs = Math.max(runsFor(), ...details.map((item) => runsFor(item)));
  const modelCount = Math.max(modelsFor(), ...details.map((item) => modelsFor(item)));
  const missingOnly = specValues(args).length > 0 && !knownStimuli;
  const billable = cmd === "compare" || (cmd === "experiment" && !args.includes("--dry-run")) ||
    (cmd === "eval" && !missingOnly && (flag(args, "--executor", "--agent") !== "mock" || (judges > 0 && !args.includes("--skip-grade")))) ||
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
  const results = cmd === "grade" ? savedResults(root, stdinFile, stdin) : undefined;
  const judgePasses = compare ? pairs * 2 : cmd === "grade" ? (results ? gradeJudgePasses(results, details) : judges) : cmd === "eval" && !args.includes("--skip-grade") ? evalJudgePasses : 0;
  const gradeTrials = results?.filter((saved) => saved.type === "trial-result" || saved.trajectory).length;
  return { billable, estimate: { stimuli: trialStimuli, runs, models: modelCount, trials: gradeTrials ?? trials, judgePasses } };
}

const result = (exitCode: number, text: string, optIn = false): VallyResult => ({
  exitCode, optIn, started: false, blocks: [{ text, tone: exitCode ? "error" : "normal", sim: false }],
});

function describeEstimate(estimate: VallyEstimate): string {
  const size = estimate.variants
    ? estimate.stimuli * estimate.runs * estimate.variants === estimate.trials
      ? `${estimate.stimuli} stimuli × ${estimate.runs} runs × ${estimate.variants} ${estimate.variants === 1 ? "variant" : "variants"}`
      : `${estimate.stimuli} stimuli across specs with their own runs and models (${estimate.variants} ${estimate.variants === 1 ? "variant" : "variants"})`
    : estimate.stimuli * estimate.runs * estimate.models === estimate.trials
      ? `${estimate.stimuli} stimuli × ${estimate.runs} runs × ${estimate.models} models`
      : `${estimate.stimuli} stimuli across specs with their own runs and models`;
  return `${size} = ${estimate.trials} trials; judge passes: ${estimate.judgePasses}`;
}

type CleanupPath = { path: string; real?: string };

function isWithin(base: string, target: string): boolean {
  const rel = relative(base, target);
  return rel === "" || (!rel.startsWith(`..${sep}`) && rel !== ".." && !isAbsolute(rel));
}

function cleanupContains(path: string, cleanup: CleanupPath[]): boolean {
  const absolute = resolve(path);
  if (cleanup.some((clean) => isWithin(clean.path, absolute))) return true;
  if (!cleanup.length || !existsSync(path)) return false;
  const real = realpathSync(path);
  return cleanup.some((clean) => clean.real !== undefined && isWithin(clean.real, real));
}

/** A file, or every file in a folder. Links keep their logical paths; real paths detect directory cycles. */
function filesUnder(path: string, seen = new Set<string>(), cleanup: CleanupPath[] = [], budget = { entries: 0 }): string[] {
  const entry = lstatSync(path, { throwIfNoEntry: false });
  if (!entry) return [];
  if (cleanupContains(path, cleanup)) return [];
  if (++budget.entries > MAX_FINGERPRINT_ENTRIES) throw new Refusal(`Lab Studio cannot preview more than ${MAX_FINGERPRINT_ENTRIES} staged file entries.`);
  const link = entry.isSymbolicLink() ? [resolve(path)] : [];
  if (!existsSync(path)) return link;
  const real = realpathSync(path);
  if (statSync(real).isDirectory()) {
    if (seen.has(real)) return link;
    seen.add(real);
    try {
      return [...link, ...readdirSync(path).flatMap((name) => filesUnder(join(path, name), seen, cleanup, budget))];
    } finally {
      seen.delete(real);
    }
  }
  return [resolve(path)];
}

/** Every file that decides what a billable command will do: consent covers the work, not just the command text. */
async function workFiles(cmd: string, args: string[], root: string, resolution: VallyResolution, stdinFile?: string, cleanup: string[] = []): Promise<string[]> {
  const files = new Set<string>();
  const exclusions = cleanup.map((path) => ({ path: resolve(path), real: existsSync(path) ? realpathSync(path) : undefined }));
  const add = (path: string | undefined): void => {
    if (!path || cleanupContains(path, exclusions)) return;
    const entry = lstatSync(path, { throwIfNoEntry: false });
    if (entry?.isSymbolicLink() || entry?.isFile()) files.add(resolve(path));
  };
  const addConfig = (dir: string): void => {
    let current = resolve(dir);
    for (;;) {
      add(join(current, ".vally.yaml"));
      if (current === resolve(root) || !current.startsWith(resolve(root) + sep)) break;
      const parent = dirname(current);
      if (parent === current) break;
      current = parent;
    }
  };
  const addSpec = (spec: string): void => {
    add(spec);
    add(getParamsFilePath(spec));
    addConfig(dirname(spec));
    const normalized = relative(root, spec).replace(/\\/g, "/");
    if (COMPARISON_SPECS.has(normalized)) {
      const mapped = join(root, "labs/fixtures/lab27", normalized);
      if (existsSync(mapped)) { add(mapped); add(getParamsFilePath(mapped)); addConfig(dirname(mapped)); }
    }
  };
  add(join(root, ".vally.yaml"));
  if (cmd === "eval" || cmd === "grade") (await selectSpecs(args, root, resolution)).paths.forEach(addSpec);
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
  const budget = { entries: 0 };
  for (const source of resolution.sources) filesUnder(source, new Set<string>(), exclusions, budget).forEach((path) => files.add(path));
  if (stdinFile) {
    const input = canonicalPath(root, stdinFile);
    add(existsSync(input) || !stdinFile.replace(/\\/g, "/").startsWith("evals/fixtures/recorded-live/") ? input : canonicalPath(SHIPPED_ROOT, stdinFile));
  }
  return [...files].sort();
}

function previewKey(args: string[], stdinFile: string | undefined, estimate: VallyEstimate, files: string[], stdin?: Buffer): string {
  const hash = createHash("sha256").update(JSON.stringify([args, stdinFile ?? null, estimate]));
  const contents = new Map<string, string>();
  let bytes = 0;
  for (const file of files) {
    const link = lstatSync(file).isSymbolicLink() ? readlinkSync(file) : null;
    let content: string | null = null;
    if (existsSync(file) && statSync(file).isFile()) {
      const real = realpathSync(file);
      content = contents.get(real) ?? null;
      if (content === null) {
        const size = statSync(real).size;
        if (bytes + size > MAX_FINGERPRINT_BYTES) throw new Refusal(`Lab Studio cannot preview more than ${MAX_FINGERPRINT_BYTES / 1024 / 1024} MiB of staged files.`);
        const data = readFileSync(real);
        bytes += data.length;
        if (bytes > MAX_FINGERPRINT_BYTES) throw new Refusal(`Lab Studio cannot preview more than ${MAX_FINGERPRINT_BYTES / 1024 / 1024} MiB of staged files.`);
        content = createHash("sha256").update(data).digest("hex");
        contents.set(real, content);
      }
    }
    hash.update(JSON.stringify([file, link, content]));
  }
  if (stdin) hash.update("\0stdin\0").update(stdin);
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

/** What a `.vally.yaml` asks for that Studio does not run. */
function configIssue(root: string, path: string, resolution: VallyResolution): string | undefined {
  const label = relative(root, path).replace(/\\/g, "/");
  if (lstatSync(path).isSymbolicLink()) return `Lab Studio does not follow a linked config. Replace ${label} with a regular file and run again.`;
  let config: Record<string, unknown>;
  try { config = readYaml(path, resolution); } catch (error) {
    if (error instanceof Refusal) throw error;
    return `Lab Studio cannot read ${label}: ${error instanceof Error ? error.message : String(error)}.`;
  }
  if (Object.hasOwn(config, "plugins")) return `Lab Studio never loads Vally plugins. Remove \`plugins\` from ${label} and run again.`;
  const defaults = config.defaults;
  if (defaults && typeof defaults === "object" && !Array.isArray(defaults)) {
    for (const key of ["backend", "eval_provider"]) {
      if (Object.hasOwn(defaults, key)) return `Lab Studio does not run Vally defaults.${key} from ${label}. Remove it and run again.`;
    }
  }
  return undefined;
}

/** Vally loads the nearest config, even for lint: one in the learner's tree, or one in a folder above it. Links to folders are not followed. */
function workspaceConfigIssue(root: string, resolution: VallyResolution): string | undefined {
  const visit = (dir: string): string | undefined => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      const issue = entry.isDirectory() ? visit(path) : entry.name.toLowerCase() === ".vally.yaml" ? configIssue(root, path, resolution) : undefined;
      if (issue) return issue;
    }
    return undefined;
  };
  for (let dir = dirname(root); ; dir = dirname(dir)) {
    const path = join(dir, ".vally.yaml");
    const issue = existsSync(path) ? configIssue(root, path, resolution) : undefined;
    if (issue) return issue;
    if (dirname(dir) === dir) return visit(root);
  }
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

const LONG_LINE = 1_000;
const LONG_LINE_SHOWN = 120;

/** A result as JSON is one line of tens of thousands of characters, which would bury the verdicts printed after it. */
function shortened(text: string, file: string): string {
  if (text.length <= LONG_LINE) return text;
  return `${text.slice(0, LONG_LINE_SHOWN)}… (${(text.length - LONG_LINE_SHOWN).toLocaleString("en-US")} more characters: see ${file})`;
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
  const file = cmd === "experiment" ? 2 : 1;
  if (cmd === "eval" && flag(args, "--suite") && flag(args, "-e", "--eval-spec")) return "--suite cannot be combined with --eval-spec.";
  if (cmd === "eval" && flag(args, "--suite") && flagValues(args, "--tag").length) return "--tag cannot be combined with --suite. Use one or the other.";
  for (let i = 1; i < args.length; i++) {
    const token = args[i] ?? "";
    if (token === "run" && cmd === "experiment" && i === 1) continue;
    if (!token.startsWith("-")) {
      // The preview, the confinement and the sandbox path check all read the file from this position.
      if (i !== file) return `Put the file right after \`vally ${args.slice(0, file).join(" ")}\`, before any flag.`;
      continue;
    }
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
    if (key === "--param" && /^\s*(RUN_DIR|EVALS_DIR|AGENTS_DIR)\s*=/.test(value)) { // Vally trims the name
      const path = value.slice(value.indexOf("=") + 1).trim();
      if (isAbsolute(path) || path.split(/[\\/]/).some((part) => part === "..")) return "Vally path parameters must stay inside the sandbox.";
    }
  }
  return undefined;
}

function validateSpecPaths(root: string, spec: string, resolution: VallyResolution): void {
  checkYamlFile(spec, resolution);
  let data: Record<string, unknown>;
  try { data = readYaml(spec); }
  catch {
    const lines = readFileSync(spec, "utf8").split(/\r?\n/).filter((line) => line.trim());
    for (const [index, line] of lines.entries()) {
      const match = /^[ \t]*(?:-[ \t]*)?(src|dest|skills|assets|artifact_dir|diff_file):(.*)$/.exec(line);
      if (!match) continue;
      const key = match[1] ?? "";
      const value = /[^"'\s#]+/.exec(match[2]?.trim() ? match[2] : lines[index + 1] ?? "")?.[0] ?? "";
      if (key === "src" || key === "skills" || key === "assets" || key === "artifact_dir" || key === "diff_file") canonicalPath(root, resolve(dirname(spec), value));
      else if (isAbsolute(value) || value.split(/[\\/]/).includes("..")) throw new Error("Path escapes the sandbox.");
      else canonicalPath(root, value);
    }
    return;
  }
  checkSpecPaths(root, spec, data);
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
      if (key !== "--workspace" && (value === "." || value === "stdin")) continue;
      if (key === "--eval-filter" && cmd === "experiment") continue;
      if ((key === "-e" || key === "--eval-spec") && !existsSync(canonicalPath(root, value))) continue;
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
    const shipped = join(SHIPPED_ROOT, path);
    const mirrored = canonicalPath(root, join("labs/fixtures/lab27", path));
    if (existsSync(target) && existsSync(mirrored) && !readFileSync(target).equals(readFileSync(shipped)) &&
      !readFileSync(target).equals(readFileSync(mirrored))) cpSync(target, mirrored, { force: true });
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

function envFor(root: string): NodeJS.ProcessEnv {
  const home = join(root, ".vally-home");
  mkdirSync(home, { recursive: true });
  return { PATH: dirname(process.execPath), HOME: home, USERPROFILE: home, NODE_ENV: "production", VALLY_TELEMETRY_OPTOUT: "1", DO_NOT_TRACK: "1" };
}

/** Best effort: a folder that a closing process still holds, or that the learner made read-only, must not fail a finished run or keep its lock. */
function discard(path: string): void {
  try { rmSync(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* it holds only disposable copies */ }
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

/** The file a command reads from standard input. Vally repeats saved results in its answer, so one over the output limit could never be shown. */
function stdinPath(root: string, path: string): string {
  const input = canonicalPath(root, path);
  checkFileSize(input, GRADE_MAX_BUFFER, "an input file");
  return input;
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
  const ownGraders = runsOwnGraders(mode);
  const root = resolve(request.root);
  const args = [...request.args];
  const cmd = args[0] ?? "";
  const resolution = newResolution();
  const issue = validate(args);
  if (issue) return Promise.resolve(result(403, issue));
  if (ACTIVE.has(root)) return Promise.resolve(result(409, "A Vally run is already active in this sandbox. Wait for it to finish."));
  ACTIVE.add(root);
  let runRoot = root;
  let temp: string | undefined;
  const confined: string[] = [];
  let liveDir: string | undefined;
  try {
    if (cmd !== "--version" && cmd !== "-V") {
      const issue = workspaceConfigIssue(root, resolution);
      if (issue) return result(403, issue);
    }
    if (cmd === "node") {
      const tool = args[1] ?? "";
      if (!ownGraders) ({ cwd: runRoot, copy: temp } = copyHostedFixture());
      if (!ownGraders && tool.endsWith("self-check.cjs")) copyRecording(runRoot, "evals/fixtures/recorded-live");
      const script = join(ownGraders ? SHIPPED_ROOT : runRoot, tool);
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
      return await execute([script, ...args.slice(2)], runRoot, root, request, { tool });
    }
    let stdin: Buffer | undefined;
    if (cmd === "grade" && request.stdinFile) {
      copyRecording(root, request.stdinFile);
      const input = stdinPath(root, request.stdinFile);
      if (!existsSync(input)) return result(1, `Input not found: ${request.stdinFile}. Run vally eval first or choose a committed recording.`);
      stdin = readFileSync(input);
      checkResultFolders(savedResults(root, request.stdinFile, stdin) ?? [], root, args);
    }
    if (!ownGraders) ({ cwd: runRoot, copy: temp } = copyHostedFixture());
    const specs = specValues(args);
    const localComparisons = new Map<string, string>();
    for (const spec of specs) {
      const own = existsSync(canonicalPath(root, spec));
      if (ownGraders && (cmd === "grade" || cmd === "eval") && resolve(root) !== resolve(SHIPPED_ROOT)) {
        const comparison = prepareComparisonSpec(root, spec);
        if (comparison) localComparisons.set(spec, comparison);
      }
      if (mode === "hosted" && cmd === "lint" && own) for (const path of expand(root, spec)) validateSpecPaths(root, path, resolution); // lint also takes a folder
      if (!ownGraders && cmd !== "lint" && own && !existsSync(join(runRoot, spec))) return Promise.resolve(result(403, "This Studio runs in hosted mode, which does not run an eval file or a grader you wrote. Start it with LAB_STUDIO_MODE=local to use your own."));
      if (!ownGraders && cmd !== "lint" && !existsSync(join(runRoot, spec))) return Promise.resolve(result(403, "Hosted mode runs only shipped static-grader specs."));
    }
    const localArgs = ownGraders ? replaceSpecArgs(args, localComparisons) : args;
    const prepared = ownGraders ? await prepareExperiment(await prepareSpecs(localArgs, root, confined, resolution), root, confined, resolution, comparisonMapper(root)) : args;
    if (!ownGraders && ["eval", "grade"].includes(cmd)) {
      const selected = (await selectSpecs(args, runRoot, resolution)).paths;
      if (cmd === "eval" && !flag(args, "--suite") && !specs.length) return Promise.resolve(result(403, "Hosted mode requires a shipped spec or suite."));
      if (cmd === "grade" && !specs.length) return Promise.resolve(result(403, "Hosted mode requires a shipped static-grader spec."));
      if (selected.some((p) => !p.startsWith(runRoot + sep) || !existsSync(p))) return Promise.resolve(result(403, "Hosted mode runs only shipped static-grader specs."));
    }
    const classification = await classifyVally(localArgs, ownGraders ? "local" : "hosted", runRoot, request.stdinFile, resolution, stdin);
    if (classification.billable && mode === "hosted") return Promise.resolve(result(403, "Billable Vally commands are disabled in hosted Studio. Read the committed recording or run local Studio."));
    if (classification.billable) {
      const key = previewKey(args, request.stdinFile, classification.estimate, await workFiles(cmd, args, root, resolution, cmd === "grade" ? undefined : request.stdinFile, confined), stdin);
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
    let mapped = pathArgs(prepared, root);
    if (!ownGraders) {
      const positional = cmd === "experiment" ? 2 : cmd === "lint" ? 1 : -1;
      const value = positional >= 0 ? args[positional] : undefined;
      if (value && !value.startsWith("-") && !existsSync(canonicalPath(root, value)) && existsSync(join(runRoot, value))) mapped[positional] = join(runRoot, value);
      if (cmd === "experiment" && value && existsSync(canonicalPath(root, value)) && !existsSync(join(runRoot, value))) return result(403, "Hosted mode runs only shipped experiment plans. Use local Studio for learner plans.");
    }
    if (!ownGraders) {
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
    if (request.stdinFile && cmd !== "grade") copyRecording(root, request.stdinFile);
    if (request.stdinFile && cmd !== "grade" && !existsSync(canonicalPath(root, request.stdinFile))) return Promise.resolve(result(1, `Input not found: ${request.stdinFile}. Run vally eval first or choose a committed recording.`));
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
    if (cmd === "grade" && !flag(args, "--workspace")) mapped.push("--workspace", canonicalPath(root, "."));
    return await execute(mapped, runRoot, root, request, { billable: classification.billable, opt: request.liveOptIn, liveDir, trials: classification.estimate.trials, stdin });
  } catch (error) {
    return Promise.resolve(result(403, error instanceof Error ? error.message : String(error)));
  } finally {
    for (const path of [temp, liveDir, ...confined]) if (path) discard(path);
    ACTIVE.delete(root);
  }
}

/** A learner can put a link where an output file goes: replace it, and never write to what it links to. */
function writeOutput(path: string, text: string): void {
  rmSync(path, { force: true });
  writeFileSync(path, text, "utf8");
}

interface ExecuteOptions { billable?: boolean; opt?: LiveOptIn; tool?: string; liveDir?: string; trials?: number; stdin?: Buffer }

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

/** Every process under this one. Vally gives each grader a process group of its own, so ending Vally alone would leave a busy grader running. */
function processesUnder(pid: number | undefined): number[] {
  // ghcp-was-here: only Linux, where the hosted Studio runs, lists processes in /proc. Elsewhere such a grader runs until it is done; `taskkill /t` or `pgrep -P` would find it.
  if (!pid || process.platform !== "linux") return [];
  return readdirSync("/proc").filter((name) => /^\d+$/.test(name)).flatMap((name) => {
    try {
      const parent = /.*\) \S (\d+)/s.exec(readFileSync(`/proc/${name}/stat`, "utf8"))?.[1]; // from the last ")", because a process may have one in its name
      return Number(parent) === pid ? [...processesUnder(Number(name)), Number(name)] : [];
    } catch { return []; } // it has just ended
  });
}

async function execute(args: string[], cwd: string, root: string, request: VallyRequest, options: ExecuteOptions = {}): Promise<VallyResult> {
  const { billable = false, opt, tool, liveDir, trials = 1, stdin } = options;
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
  // Read before anything starts, so that an input that is refused leaves no process behind.
  const input = request.stdinFile && !tool?.endsWith("guarded-commands.cjs") ? stdin ?? readFileSync(stdinPath(root, request.stdinFile)) : undefined;
  const temporary = mkdtempSync(join(tmpdir(), "lab27-vally-run-")); // a run that is stopped cannot tidy up after itself
  if (!liveDir) Object.assign(env, { TMPDIR: temporary, TEMP: temporary, TMP: temporary }); // a live run already has its own
  const out = await new Promise<{ code: number; stdout: string; stderr: string; started: boolean }>((resolveRun) => {
    let started = false;
    let stdinError: NodeJS.ErrnoException | undefined;
    const child = execFile(process.execPath, [entry, ...command], {
      cwd, env, timeout, maxBuffer: cap,
    }, (error, stdout, stderr) => {
      clearTimeout(ended);
      const e = error as (Error & { code?: number | string; killed?: boolean }) | null;
      if (e?.killed || e?.code === "ETIMEDOUT") return resolveRun({ code: 124, stdout, stderr: `Vally timed out after ${timeout / 1000} s; retry with a smaller run.`, started });
      if (e?.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER") return resolveRun({ code: 125, stdout, stderr: `Vally output exceeded the ${cap / 1024} KiB cap.`, started });
      if (!e && stdinError) return resolveRun({ code: 1, stdout, stderr: `Could not send Vally stdin: ${stdinError.code ?? stdinError.message}.`, started });
      resolveRun({ code: e ? (typeof e.code === "number" ? e.code : 1) : 0, stdout, stderr, started });
    });
    // Set only now: with an argument that the system refuses, execFile throws, and there is no process to end.
    const ended = setTimeout(() => {
      for (const pid of processesUnder(child.pid)) try { process.kill(pid, "SIGKILL"); } catch { /* it has just ended */ }
      child.kill("SIGKILL");
    }, timeout + KILL_GRACE);
    child.on("spawn", () => { started = true; });
    // Vally may exit on a bad spec before reading stdin. The pipe can then fail
    // with EOF/EPIPE; preserve Vally's real exit and diagnostics, not a server crash.
    child.stdin?.on("error", (error: NodeJS.ErrnoException) => { stdinError = error; });
    child.stdin?.end(input);
  }).finally(() => discard(temporary));
  const folders: [string | undefined, string][] = [[root, "<workspace>"], [cwd === root ? undefined : cwd, "<fixture>"], [SHIPPED_ROOT, "<fixture>"], [REPO_ROOT, "<repo>"], [liveDir, "<live-run>"], [temporary, "<tmp>"], [tmpdir(), "<tmp>"], [homedir(), "~"]];
  const shown = (text: string): string => displayText(text, folders);
  const stdout = shown(out.stdout);
  const stderr = shown(out.stderr);
  const label = tool?.split("/").at(-1)?.replace(".cjs", "") ?? args[0] ?? "command";
  const blocks = `${stdout}${stderr ? `${stdout && !stdout.endsWith("\n") ? "\n" : ""}${stderr}` : ""}`
    .split(/\r?\n/).filter((line) => line !== "").map((text): TermBlock => ({ text: shortened(text, `vally-results/last-${label}.txt`), sim: false, tone: out.code && /error|fail|timed out|exceeded/i.test(text) ? "error" : undefined }));
  const fresh = readdirSync(output).filter((name) => !before.has(name)).map((name) => join(output, name)).filter((path) => statSync(path).isDirectory()).sort();
  const ownResults = fresh.map((dir) => join(dir, "results.jsonl")).find((file) => existsSync(file));
  writeOutput(join(output, `last-${label}.txt`), `${stdout}${stderr}`);
  if (args[0] === "eval" && ownResults) cpSync(ownResults, join(output, "results.jsonl"));
  if (args[0] === "grade" && stdout.trim()) writeOutput(join(output, "grade-results.jsonl"), stdout);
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
