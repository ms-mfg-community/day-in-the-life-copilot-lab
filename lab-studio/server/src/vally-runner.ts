import { execFile } from "node:child_process";
import {
  cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync,
  readdirSync, realpathSync, rmSync, statSync, writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import type { TermBlock } from "./sim-terminal.js";

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const cliPackage = require.resolve("@microsoft/vally-cli/package.json");
const cliRoot = dirname(cliPackage);
const coreRequire = createRequire(require.resolve("@microsoft/vally", { paths: [cliRoot] }));
const yaml = coreRequire("yaml") as typeof import("yaml");
export const SHIPPED_ROOT = resolve(here, "../../..", "labs/fixtures/lab27");
const ACTIVE = new Set<string>();
const FREE_TIMEOUT = 30_000;
const LIVE_TIMEOUT = 120_000;
const MAX_BUFFER = 512 * 1024;
const MAX_RUNS = 10;
const MAX_WORKERS = 16;
export const VALLY_LIMITS = { freeTimeout: FREE_TIMEOUT, liveTimeout: LIVE_TIMEOUT, maxBuffer: MAX_BUFFER };
const NODE_SCRIPTS = new Set(["evals/guards/hooks/pre-tool-guard.cjs", "evals/graders/guarded-commands.cjs", "evals/graders/eval-cost.cjs", "evals/graders/self-check.cjs"]);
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
export interface VallyResult { blocks: TermBlock[]; exitCode: number; billable?: boolean; optIn?: boolean; estimate?: VallyEstimate }
export interface VallyEstimate { stimuli: number; runs: number; models: number; trials: number; judgePasses: number }

export function studioMode(env: NodeJS.ProcessEnv = process.env): StudioMode {
  if (env.LAB_STUDIO_MODE === "local" || env.LAB_STUDIO_MODE === "hosted") return env.LAB_STUDIO_MODE;
  if (env.LAB_STUDIO_HOSTED === "1") return "hosted";
  return !env.LAB_STUDIO_HOST || ["127.0.0.1", "localhost", "::1"].includes(env.LAB_STUDIO_HOST) ? "local" : "hosted";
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
  if (!pattern.includes("*")) return [canonicalPath(root, pattern)];
  const parts = pattern.split(/[\\/]/);
  let current = [root];
  for (const part of parts) {
    if (part === "*") {
      current = current.flatMap((dir) => existsSync(dir) ? readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => join(dir, e.name)) : []);
    } else if (part !== "" && part !== ".") {
      current = current.map((dir) => join(dir, part));
    }
  }
  return current.filter((p) => existsSync(p)).map((p) => canonicalPath(root, p));
}

function specsFor(args: string[], root: string): { paths: string[]; filter: Record<string, string> } {
  const explicit = specValues(args);
  if (explicit.length) return { paths: explicit.flatMap((path) => expand(root, path)), filter: {} };
  const suite = flag(args, "--suite");
  if (suite) {
    const config = readYaml(join(root, ".vally.yaml"));
    const suites = (config.suites ?? {}) as Record<string, { evals?: string[]; filter?: Record<string, string> }>;
    const entry = suites[suite];
    if (!entry) return { paths: [], filter: {} };
    return { paths: (entry.evals ?? []).flatMap((p) => expand(root, p)), filter: entry.filter ?? {} };
  }
  return { paths: [], filter: {} };
}

function walk(value: unknown, visit: (node: Record<string, unknown>) => void): void {
  if (Array.isArray(value)) { value.forEach((item) => walk(item, visit)); return; }
  if (!value || typeof value !== "object") return;
  const item = value as Record<string, unknown>;
  visit(item);
  Object.values(item).forEach((child) => walk(child, visit));
}

function specDetails(spec: string, filter: Record<string, string>): { judges: number; judgeStimuli: number; stimuli: number; runs: number; models: string[] } {
  const data = readYaml(spec);
  const stimuli = Array.isArray(data.stimuli) ? data.stimuli.filter((item) => {
    const tags = (item as { tags?: Record<string, string> }).tags ?? {};
    return Object.entries(filter).every(([key, value]) => tags[key] === value);
  }) : [];
  let judges = 0;
  let judgeStimuli = 0;
  for (const stimulus of stimuli) {
    let inStimulus = 0;
    walk(stimulus, (item) => { if (item.type === "prompt" || item.type === "panel") inStimulus++; });
    judges += inStimulus;
    judgeStimuli += inStimulus;
  }
  const defaults = (data.defaults ?? {}) as { runs?: number; model?: string | string[] };
  const rawModels = defaults.model ?? "";
  return { judges, judgeStimuli, stimuli: stimuli.length, runs: Number(defaults.runs ?? 1), models: Array.isArray(rawModels) ? rawModels : String(rawModels).split(",").filter(Boolean) };
}

function flag(args: string[], ...names: string[]): string | undefined {
  for (let i = 0; i < args.length; i++) {
    const token = args[i] ?? "";
    for (const name of names) {
      if (token === name) return args[i + 1];
      if (token.startsWith(`${name}=`)) return token.slice(name.length + 1);
    }
  }
  return undefined;
}

function specValues(args: string[]): string[] {
  const values: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const token = args[i] ?? "";
    if (token === "-e" || token === "--eval-spec") { if (args[i + 1]) values.push(args[i + 1]!); }
    else if (token.startsWith("-e=") || token.startsWith("--eval-spec=")) values.push(token.slice(token.indexOf("=") + 1));
  }
  return values;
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

export function classifyVally(args: string[], mode: StudioMode, root: string, stdinFile?: string): { billable: boolean; estimate: VallyEstimate } {
  const cmd = args[0] ?? "";
  const suite = flag(args, "--suite");
  const specs = specsFor(args, root);
  const filter = { ...specs.filter };
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--tag" && args[i + 1]?.includes("=")) {
      const [key, value] = (args[i + 1] ?? "").split("=");
      if (key && value) filter[key] = value;
    }
  }
  const details = specs.paths.filter((path) => existsSync(path)).map((path) => specDetails(path, filter));
  const judges = details.reduce((n, item) => n + item.judges, 0);
  const judgeStimuli = details.reduce((n, item) => n + item.judgeStimuli, 0);
  const runs = Number(flag(args, "--runs") ?? details[0]?.runs ?? 1);
  const models = (flag(args, "--model") ?? "").split(",").filter(Boolean);
  const stimuli = details.reduce((n, item) => n + item.stimuli, 0);
  const modelCount = models.length || (details[0]?.models.length ?? 1);
  const billable = cmd === "compare" || (cmd === "experiment" && !args.includes("--dry-run")) ||
    (cmd === "eval" && !["mock"].includes(flag(args, "--executor", "--agent") ?? "") || (cmd === "eval" && judges > 0 && !args.includes("--skip-grade"))) ||
    (cmd === "grade" && judges > 0);
  const compare = cmd === "compare";
  const inputCount = cmd === "grade" && stdinFile && existsSync(canonicalPath(root, stdinFile))
    ? readFileSync(canonicalPath(root, stdinFile), "utf8").split(/\r?\n/).filter((line) => line.trim() !== "").length : 0;
  let pairs = stimuli || 1;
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
  const judgePasses = compare ? pairs * 2 : cmd === "grade" ? (inputCount || stimuli) * (judges || 0) : cmd === "eval" ? judgeStimuli * runs * modelCount : 0;
  return { billable, estimate: { stimuli: stimuli || (suite ? 0 : 1), runs: Number.isFinite(runs) && runs > 0 ? runs : 1, models: modelCount || 1, trials: (stimuli || (suite ? 0 : 1)) * (Number.isFinite(runs) && runs > 0 ? runs : 1) * (modelCount || 1), judgePasses } };
}

const result = (exitCode: number, text: string, optIn = false): VallyResult => ({
  exitCode, optIn, blocks: [{ text, tone: exitCode ? "error" : "normal", sim: false }],
});

function validate(args: string[]): string | undefined {
  const cmd = args[0] ?? "";
  if (cmd === "node") return NODE_SCRIPTS.has(args[1] ?? "") ? undefined : "Only shipped Lab 27 Node tools are supported.";
  if (cmd === "--version" || cmd === "-V") return args.length === 1 ? undefined : "Version takes no flags.";
  if (!flags[cmd]) return `Unsupported Vally command: ${cmd || "(none)"}.`;
  if (cmd === "experiment" && args[1] !== "run") return "Use vally experiment run --dry-run (live runs require opt-in).";
  if (cmd === "experiment" && !args[2]) return "Provide an experiment file for vally experiment run.";
  if (cmd === "eval" && flag(args, "--suite") && flag(args, "-e", "--eval-spec")) return "--suite cannot be combined with --eval-spec.";
  for (let i = 1; i < args.length; i++) {
    const token = args[i] ?? "";
    if (token === "run" && cmd === "experiment" && i === 1) continue;
    if (!token.startsWith("-")) continue;
    const key = token.split("=")[0] ?? token;
    if (denied.has(key) || !flags[cmd]?.has(key)) return `Refused Vally flag: ${key}.`;
    if (bools.has(key)) continue;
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

function copyHostedFixture(root: string): { cwd: string; copy: string } {
  const copy = mkdtempSync(join(root, ".vally-hosted-"));
  const project = join(copy, "labs/fixtures/lab27");
  mkdirSync(dirname(project), { recursive: true });
  cpSync(SHIPPED_ROOT, project, { recursive: true, filter: (source) => !source.includes(`${sep}vally-results`) && !source.includes(`${sep}recorded-live`) });
  for (const part of [".github/agents", ".github/skills"]) {
    const source = resolve(SHIPPED_ROOT, "../../..", part);
    if (existsSync(source)) cpSync(source, join(copy, part), { recursive: true });
  }
  const dotnet = resolve(SHIPPED_ROOT, "../../..", "dotnet");
  const targets = ["ContosoUniversity.Web/Controllers/StudentsController.cs", "ContosoUniversity.Core/Models/Department.cs", "ContosoUniversity.Core/Models/Student.cs", "ContosoUniversity.Core/Interfaces/IRepository.cs", "ContosoUniversity.Core/ContosoUniversity.Core.csproj"];
  for (const part of targets) {
    const source = join(dotnet, part);
    if (existsSync(source)) {
      mkdirSync(dirname(join(copy, "dotnet", part)), { recursive: true });
      cpSync(source, join(copy, "dotnet", part));
    }
  }
  return { cwd: project, copy };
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
  const selected = explicit.length ? explicit : suite ? specsFor(args, root).paths : [];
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
  } else if (suite) {
    const suiteIndex = args.indexOf("--suite");
    if (suiteIndex >= 0) mapped.splice(suiteIndex, 2);
    const config = readYaml(join(root, ".vally.yaml"));
    const entry = ((config.suites ?? {}) as Record<string, { filter?: Record<string, string> }>)[suite];
    for (const selectedPath of selected) mapped.push("-e", replacements.get(selectedPath) ?? selectedPath);
    for (const [key, value] of Object.entries(entry?.filter ?? {})) mapped.push("--tag", `${key}=${value}`);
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
  try {
    if (cmd === "node") {
      const tool = args[1] ?? "";
      if (mode === "hosted") ({ cwd: runRoot, copy: temp } = copyHostedFixture(root));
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
      return await execute([script, ...args.slice(2)], runRoot, root, request, false, undefined, tool);
    }
    if (mode === "hosted") ({ cwd: runRoot, copy: temp } = copyHostedFixture(root));
    const specs = specValues(args);
    for (const spec of specs) {
      const own = existsSync(canonicalPath(root, spec));
      if (mode === "hosted" && cmd === "lint" && own) validateSpecPaths(root, canonicalPath(root, spec));
      if (mode === "hosted" && cmd !== "lint" && own && !existsSync(join(runRoot, spec))) return Promise.resolve(result(403, "Hosted mode runs only shipped static-grader specs. Use local Studio for learner graders."));
      if (mode === "hosted" && cmd !== "lint" && !existsSync(join(runRoot, spec))) return Promise.resolve(result(403, "Hosted mode runs only shipped static-grader specs."));
    }
    if (mode === "hosted" && ["eval", "grade"].includes(cmd)) {
      const selected = specsFor(args, runRoot).paths;
      if (selected.length === 0 && cmd === "eval" && !flag(args, "--suite") && !specs.length) return Promise.resolve(result(403, "Hosted mode requires a shipped spec or suite."));
      if (selected.some((p) => !p.startsWith(runRoot + sep) || !existsSync(p))) return Promise.resolve(result(403, "Hosted mode runs only shipped static-grader specs."));
    }
    const classification = classifyVally(args, mode, mode === "hosted" ? runRoot : root, request.stdinFile);
    if (classification.billable && mode === "hosted") return Promise.resolve(result(403, "Billable Vally commands are disabled in hosted Studio. Read the committed recording or run local Studio."));
    if (classification.billable && (!request.liveOptIn?.confirmLive || !Number.isFinite(request.liveOptIn.maxAic) || request.liveOptIn.maxAic <= 0)) {
      return Promise.resolve({ ...result(403, "Explicit live opt-in is required. Confirm the trial and judge-pass counts and set a positive agent AIC ceiling. Judge usage is outside agent AIC.", true), billable: true, estimate: classification.estimate });
    }
    if (classification.billable && (flag(args, "--model") || flag(args, "--judge-model") || flag(args, "--param")?.startsWith("MODEL="))) {
      const registry = readFileSync(resolve(SHIPPED_ROOT, "../../../docs/_meta/registry.yaml"), "utf8");
      const modelBlock = /(^models:[\s\S]*?)(?=^[a-z_]+:|\s*$)/m.exec(registry)?.[1] ?? "";
      const raw = [flag(args, "--model"), flag(args, "--judge-model"), flag(args, "--param")?.replace(/^MODEL=/, "")].filter((value): value is string => Boolean(value)).flatMap((value) => value.split(","));
      if (raw.some((model) => !modelBlock.includes(model))) return Promise.resolve(result(403, "Only registry model IDs may be used for live Studio runs."));
    }
    let mapped = pathArgs(args, root);
    if (mode === "hosted") {
      const positional = cmd === "experiment" ? 2 : cmd === "lint" ? 1 : -1;
      const value = positional >= 0 ? args[positional] : undefined;
      if (value && !value.startsWith("-") && !existsSync(canonicalPath(root, value)) && existsSync(join(runRoot, value))) mapped[positional] = join(runRoot, value);
      if (cmd === "experiment" && value && existsSync(canonicalPath(root, value)) && !existsSync(join(runRoot, value))) return result(403, "Hosted mode runs only shipped experiment plans. Use local Studio for learner plans.");
    }
    if (mode === "local") {
      const prepared = confinedSpecs(args, root);
      confined = prepared.cleanup;
      if (prepared.args !== args) mapped = pathArgs(prepared.args, root);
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
    return await execute(mapped, runRoot, root, request, classification.billable, request.liveOptIn).finally(() => {
      ACTIVE.delete(root);
    });
  } catch (error) {
    return Promise.resolve(result(403, error instanceof Error ? error.message : String(error)));
  } finally {
    if (temp) rmSync(temp, { recursive: true, force: true });
    for (const path of confined) if (existsSync(path)) rmSync(path, { recursive: true, force: true });
    ACTIVE.delete(root);
  }
}

async function execute(args: string[], cwd: string, root: string, request: VallyRequest, billable: boolean, opt?: LiveOptIn, tool?: string): Promise<VallyResult> {
  const entry = tool ? args[0] ?? "" : join(cliRoot, "dist/index.js");
  const command = tool ? args.slice(1) : args;
  const env = envFor(root);
  if (tool?.endsWith("pre-tool-guard.cjs")) env.EVALUATE_WORKSPACE = root;
  if (tool?.endsWith("guarded-commands.cjs")) {
    env.EVALUATE_WORKSPACE = root;
    if (request.stdinFile) env.EVALUATE_GRADER_INPUT = canonicalPath(root, request.stdinFile);
    env.GUARD_CONFIG = JSON.stringify({ forbiddenArgSubstrings: [{ toolName: "bash", substring: "git push" }], forbiddenWorkspaceSubstrings: ["guard-secret-sentinel"] });
  }
  const out = await new Promise<{ code: number; stdout: string; stderr: string }>((resolveRun) => {
    const child = execFile(process.execPath, [entry, ...command], {
      cwd, env, timeout: billable ? LIVE_TIMEOUT : FREE_TIMEOUT, maxBuffer: MAX_BUFFER,
    }, (error, stdout, stderr) => {
      const e = error as (Error & { code?: number | string; killed?: boolean }) | null;
      if (e?.killed || e?.code === "ETIMEDOUT") return resolveRun({ code: 124, stdout, stderr: "Vally timed out; retry with a smaller run." });
      if (e?.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER") return resolveRun({ code: 125, stdout, stderr: "Vally output exceeded the 512 KiB cap." });
      resolveRun({ code: e ? (typeof e.code === "number" ? e.code : 1) : 0, stdout, stderr });
    });
    if (request.stdinFile && !tool?.endsWith("guarded-commands.cjs")) {
      const input = canonicalPath(root, request.stdinFile);
      child.stdin?.end(readFileSync(input));
    } else child.stdin?.end();
  });
  const blocks = `${out.stdout}${out.stderr ? `${out.stdout && !out.stdout.endsWith("\n") ? "\n" : ""}${out.stderr}` : ""}`
    .split(/\r?\n/).filter((line) => line !== "").map((text): TermBlock => ({ text, sim: false, tone: out.code && /error|fail|timed out|exceeded/i.test(text) ? "error" : undefined }));
  const output = canonicalPath(root, "vally-results");
  mkdirSync(output, { recursive: true });
  const label = tool?.split("/").at(-1)?.replace(".cjs", "") ?? args[0] ?? "command";
  writeFileSync(join(output, `last-${label}.txt`), `${out.stdout}${out.stderr}`, "utf8");
  if (args[0] === "eval") {
    const latest = latestResults(output);
    if (latest) cpSync(latest, join(output, "results.jsonl"));
  }
  if (args[0] === "grade" && out.stdout.trim()) writeFileSync(join(output, "grade-results.jsonl"), out.stdout, "utf8");
  if (billable && opt) {
    const cost = join(SHIPPED_ROOT, "evals/graders/eval-cost.cjs");
    const target = args[0] === "eval" ? latestResults(output) ?? output : output;
    const priced = await new Promise<string>((resolveCost) => {
      execFile(process.execPath, [cost, target, "--max-aic", String(opt.maxAic)], { cwd: root, env: {}, timeout: FREE_TIMEOUT, maxBuffer: MAX_BUFFER }, (error, stdout, stderr) => {
        resolveCost(`${stdout}${stderr}${error ? `\nBudget command exit: ${error.code ?? 1}` : ""}`);
      });
    });
    blocks.push({ text: priced, sim: false });
  }
  return { blocks, exitCode: out.code, billable };
}
