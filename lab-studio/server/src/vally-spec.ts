import { randomUUID } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import type { EnvironmentConfig, ProjectConfig, RawEvalSchema, RawStimulus, ResolvedExperiment, SuiteFilter } from "@microsoft/vally";

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
export const cliRoot = dirname(require.resolve("@microsoft/vally-cli/package.json"));
const coreRequire = createRequire(require.resolve("@microsoft/vally", { paths: [cliRoot] }));
export const yaml = coreRequire("yaml") as typeof import("yaml");
const picomatch = coreRequire("picomatch") as { (pattern: string, options?: { dot?: boolean }): (value: string) => boolean; scan(pattern: string): { isGlob: boolean; base: string; glob: string; negated: boolean } };
export const SHIPPED_ROOT = resolve(here, "../../..", "labs/fixtures/lab27");
const DEFAULT_EVAL_FILENAMES = ["eval.yaml", "eval.yml"];
const DISCOVERY_EXCLUDED = new Set([".git", "dist", "node_modules"]);
export const SUITE_EXCLUDED = new Set([".cache", ".git", ".gradle", ".nx", ".pnpm-store", ".tox", ".venv", ".yarn", "dist", "node_modules"]);
// Vally 0.21.0's built-in non-LLM grader types; any unknown or interpolated type is fail-closed in classification.
export const FREE_GRADER_TYPES: ReadonlySet<string> = new Set([
  "assistant-contains-tool-output", "completed", "custom-metrics", "diff-contains", "diff-empty", "diff-not-contains",
  "error-count", "exit-success", "file-contains", "file-exists", "file-matches", "file-not-contains", "file-not-exists",
  "file-not-matches", "loop-outcome", "max-repeat", "output-contains", "output-matches", "output-not-contains",
  "output-not-matches", "program", "run-command", "skill-invocation", "step-count", "system-event", "token-budget",
  "tool-call-count", "tool-calls", "transcript-contains", "transcript-matches", "transcript-not-contains",
  "transcript-not-matches", "turn-count", "wall-time",
]);
const PROGRAM_KEYS = new Set(["program", "args", "env", "timeout"]);
const PROGRAM_ENV = new Set(["ISSUED_CALL_CONFIG", "OUTCOME_CONFIG", "GUARD_CONFIG", "RUN_DIR"]);
const ENV_EXECUTION = ["commands", "git", "mcpServers"];
// Studio reads specs and matches patterns in its own process, where no time limit can stop it, so all of it is kept small.
const MAX_YAML_BYTES = 64 * 1024;
const MAX_COMMAND_YAML_BYTES = 256 * 1024;
const MAX_WILDCARDS = 3;

/** Already says what to do next, so nothing is added to it on the way to the learner. */
export class Refusal extends Error {}

let paramsApi: typeof import("@microsoft/vally/params") | undefined;
let configApi: typeof import("@microsoft/vally/config") | undefined;
let vallyApi: typeof import("@microsoft/vally") | undefined;
const params = (): typeof import("@microsoft/vally/params") => paramsApi ??= coreRequire("@microsoft/vally/params");
const config = (): typeof import("@microsoft/vally/config") => configApi ??= coreRequire("@microsoft/vally/config");
const vally = (): typeof import("@microsoft/vally") => vallyApi ??= coreRequire("@microsoft/vally");

export function canonicalPath(root: string, value: string): string {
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

/** Refuses a file that is not a plain file or is too large to read here. One that does not exist is Vally's to report. */
export function checkFileSize(path: string, bytes: number, kind: string): void {
  const file = statSync(path, { throwIfNoEntry: false });
  const name = `${basename(dirname(path))}/${basename(path)}`; // most of them are called eval.yaml
  if (file && (!file.isFile() || file.size > bytes)) throw new Refusal(`Lab Studio reads ${kind} of up to ${bytes / 1024} KiB: ${name} is larger, or is not a plain file.`);
}

/** Everything one command reads counts together, and a file counts once for each time that Vally will parse it. */
export function checkYamlFile(path: string, resolution?: VallyResolution, times = 1): void {
  checkFileSize(path, MAX_YAML_BYTES, "a YAML file");
  if (!resolution) return;
  resolution.yamlBytes += (statSync(path, { throwIfNoEntry: false })?.size ?? 0) * times;
  if (resolution.yamlBytes > MAX_COMMAND_YAML_BYTES) refusal(`a command that reads more than ${MAX_COMMAND_YAML_BYTES / 1024} KiB of eval files. A file counts once for each combination of its parameters, and in a plan once for each variant`);
}

/** A group becomes a regular expression, and each wildcard multiplies the work, so either can make a match take very long. */
function checkPattern(pattern: string): void {
  if (/[()[\]{}]/.test(pattern) || (pattern.match(/\*+/g)?.length ?? 0) > MAX_WILDCARDS) refusal(`a pattern with groups or more than ${MAX_WILDCARDS} wildcards (${pattern})`);
}

export function readYaml(path: string, resolution?: VallyResolution): Record<string, unknown> {
  if (!existsSync(path)) return {};
  checkYamlFile(path, resolution);
  const value: unknown = yaml.parse(readFileSync(path, "utf8"));
  if (value === null || value === undefined) return {};
  if (typeof value !== "object" || Array.isArray(value)) throw new Error(`Invalid YAML: ${path}`);
  return value as Record<string, unknown>;
}

export function walkFiles(root: string, base: string, matches: (path: string) => boolean, excluded: Set<string> = DISCOVERY_EXCLUDED, depth = 0): string[] {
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
  const files = dirs.flatMap((dir) => walkFiles(root, canonicalPath(root, dir), (path) => names.some((match) => match(basename(path)))));
  return [...new Set(files)].sort();
}

export function expand(root: string, pattern: string): string[] {
  // Vally opens a path as written, so a name that only looks like a glob ("!x", "[x]") has to be found here too.
  const target = canonicalPath(root, pattern);
  if (existsSync(target)) return statSync(target).isDirectory() ? discover(root, [target], DEFAULT_EVAL_FILENAMES) : [target];
  const scan = picomatch.scan(pattern.replace(/\\/g, "/"));
  if (scan.negated || !scan.isGlob) return [];
  checkPattern(scan.glob);
  const base = canonicalPath(root, scan.base || ".");
  const matcher = picomatch(scan.glob, { dot: true });
  return walkFiles(root, base, (path) => matcher(relative(base, path).replace(/\\/g, "/")), SUITE_EXCLUDED);
}

export interface VallyResolution {
  specs: Map<string, RawEvalSchema>;
  projects: Map<string, Promise<ProjectConfig>>;
  plans: Map<string, Promise<ResolvedExperiment>>;
  yamlBytes: number;
  /** Every file or folder that the confined specs stage, or give the agent as a skill. */
  sources: Set<string>;
}
export type SpecMapper = (path: string) => string | undefined;
export const newResolution = (): VallyResolution => ({ specs: new Map(), projects: new Map(), plans: new Map(), yamlBytes: 0, sources: new Set() });

export function flagValues(args: string[], ...names: string[]): string[] {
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

export function flag(args: string[], ...names: string[]): string | undefined { return flagValues(args, ...names).at(-1); }
export function specValues(args: string[]): string[] { return flagValues(args, "-e", "--eval-spec"); }

export interface Selection { paths: string[]; filter: SuiteFilter; project?: ProjectConfig }

/** What a command selects, found with the functions Vally's own `eval` command calls. A suite takes its params and named environments from `project`; `-e` takes them from the config nearest each spec. */
export async function selectSpecs(args: string[], root: string, resolution?: VallyResolution): Promise<Selection> {
  const tags = flagValues(args, "--tag");
  const filter = tags.length ? vally().parseSuiteFilter(tags) : vally().emptySuiteFilter();
  const explicit = specValues(args);
  if (explicit.length) return { paths: [...new Set(explicit.flatMap((path) => expand(root, path)))], filter };
  const suite = flag(args, "--suite");
  if (args[0] !== "eval" || (!suite && !tags.length)) return { paths: [], filter }; // with no selector Vally only prints how to select
  const project = await projectConfig(root, resolution);
  const entry = suite ? project.suites[suite] : undefined;
  if (suite && !entry) return { paths: [], filter };
  const patterns = entry?.evals?.length ? entry.evals : undefined;
  [...(patterns ?? []), ...(project.paths.evalFilenames ?? [])].forEach(checkPattern);
  const dirs = new (vally().ProjectContext)(project).resolveEvalDirs(root);
  // Vally searches wherever a config points. Studio stays in the project, so it checks where each search starts first.
  for (const start of patterns?.map((pattern) => resolve(project.dir, picomatch.scan(pattern.replace(/\\/g, "/")).base)) ?? dirs) canonicalPath(root, start);
  const found = patterns
    ? await vally().resolveSuiteEvals(patterns, project.dir)
    : (await vally().discoverEvals(dirs, { patterns: project.paths.evalFilenames })).evals.map((item) => item.filePath);
  return { paths: found.map((path) => canonicalPath(root, path)), filter: entry?.filter ? vally().includeOnlyFilter(vally().normalizeTags(entry.filter)) : filter, project };
}

export function getParamsFilePath(spec: string): string { return params().getParamsFilePath(spec); }

export function cliParams(args: string[]): Record<string, string> | undefined {
  const values = flagValues(args, "--param");
  if (!values.length) return undefined;
  const out: Record<string, string> = {};
  for (const entry of values) {
    const at = entry.indexOf("=");
    if (at < 1) throw new Error(`--param must be KEY=VALUE (got "${entry}")`);
    const key = entry.slice(0, at).trim();
    const value = entry.slice(at + 1);
    if (!key) throw new Error(`--param key cannot be empty (got "${entry}")`);
    if (!/^[A-Za-z_]\w*$/.test(key)) throw new Error(`--param key '${key}' is invalid. Keys must start with a letter or underscore and contain only [A-Za-z0-9_].`);
    if (params().UNSAFE_KEYS.has(key)) throw new Error(`--param key '${key}' is a reserved name and cannot be used.`);
    out[key] = value;
  }
  return out;
}

export async function projectConfig(start: string, resolution?: VallyResolution): Promise<ProjectConfig> {
  const key = resolve(start);
  if (resolution?.projects.has(key)) return resolution.projects.get(key)!;
  const loaded = config().loadProjectConfig(start);
  resolution?.projects.set(key, loaded);
  checkYamlFile(join((await loaded).dir, ".vally.yaml"), resolution);
  return loaded;
}

type SpecParams = NonNullable<Parameters<ReturnType<typeof params>["loadEvalWithParams"]>[1]>;

/** Vally parses a spec once for each combination of the parameters that it uses. */
async function checkSpec(spec: string, { suiteParams, cliParams }: SpecParams, resolution?: VallyResolution, variants = 1): Promise<void> {
  const file = getParamsFilePath(spec);
  checkYamlFile(file, resolution);
  checkYamlFile(spec);
  const { computeExpansion, findPlaceholders, hasParamPlaceholders, loadParamsFile, mergeParams } = params();
  const text = readFileSync(spec, "utf8");
  let combinations = 1;
  if (hasParamPlaceholders(text)) {
    const own = await loadParamsFile(file);
    const used = new Set([...findPlaceholders(text), ...findPlaceholders(own?.name_suffix ?? "")]);
    const values = Object.entries(mergeParams(suiteParams, own?.params, cliParams)).filter(([name]) => used.has(name));
    combinations = computeExpansion(Object.fromEntries(values)).combinations.length;
  }
  checkYamlFile(spec, resolution, combinations * variants);
}

export async function loadSpec(spec: string, args: string[], root: string, resolution?: VallyResolution, project?: ProjectConfig): Promise<RawEvalSchema> {
  const key = resolve(spec);
  if (resolution?.specs.has(key)) return resolution.specs.get(key)!;
  try {
    let suiteParams = (project ?? await projectConfig(dirname(spec), resolution)).params;
    if (args[0] === "eval") suiteParams ??= (await projectConfig(root, resolution)).params;
    const values = { suiteParams, cliParams: cliParams(args) };
    await checkSpec(spec, values, resolution);
    const data = (await params().loadEvalWithParams(spec, values)).spec;
    resolution?.specs.set(key, data);
    return data;
  } catch (error) {
    if (error instanceof Refusal) throw error;
    throw new Error(`Lab Studio cannot run this spec: ${error instanceof Error ? error.message : String(error)}. Run it with Vally in your own terminal.`);
  }
}

export interface SpecDetails { judges: number; judgeStimuli: number; stimuli: number; runs: number; models: string[]; byStimulus: Map<string, number> }

export function specDetails(data: RawEvalSchema, filter: SuiteFilter = vally().emptySuiteFilter()): SpecDetails {
  const stimuli = vally().filterStimuli(data.stimuli, data.tags, filter).matched;
  const byStimulus = new Map<string, number>();
  let judges = 0;
  for (const stimulus of stimuli) {
    const count = (stimulus.graders ?? []).filter((grader) => !FREE_GRADER_TYPES.has(grader.type)).length;
    byStimulus.set(stimulus.name, count);
    judges += count;
  }
  const model = data.defaults?.model;
  return { judges, judgeStimuli: judges, stimuli: stimuli.length, runs: data.defaults?.runs ?? 1, models: typeof model === "string" && model ? [model] : [], byStimulus };
}

/** Folders besides the workspace that a saved result can send a grader to, and the flag that replaces each. */
const RESULT_FOLDERS = [["artifactDir", "--artifact-dir"], ["assetsDir", "--assets-dir"], ["baselineGitDir", "--diff-file"]] as const;
type ResultFolders = { [folder in (typeof RESULT_FOLDERS)[number][0]]?: unknown };
export interface SavedResult { type?: unknown; stimulus?: unknown; sessionKind?: unknown; trajectory?: ({ stimulus?: { name?: unknown } } & ResultFolders) | null }

/**
 * What a grade reads: the learner's file, or the shipped recording it is about to copy. It holds one JSON document, or one per line, and
 * Vally skips a line it cannot parse. Vally also grades ATIF files and saved Copilot sessions. Neither names its case, so its judge
 * passes cannot be previewed, and a session can name a file outside the project.
 */
export function savedResults(root: string, stdinFile: string | undefined, input?: Buffer): SavedResult[] | undefined {
  if (!stdinFile) return undefined;
  const frozen = stdinFile.replace(/\\/g, "/").startsWith("evals/fixtures/recorded-live/");
  const parse = (text: string): SavedResult[] => {
    try {
      const value: unknown = JSON.parse(text.trim()); // Vally trims a line first, and that also drops a byte-order mark
      return value && typeof value === "object" ? [value] : [];
    } catch { return []; }
  };
  let text: string;
  if (input !== undefined) text = input.toString("utf8");
  else {
    const source = (frozen ? [SHIPPED_ROOT, root] : [root]).map((base) => canonicalPath(base, stdinFile)).find((path) => existsSync(path));
    if (!source) return undefined;
    text = readFileSync(source, "utf8");
  }
  const whole = parse(text);
  const results = whole.length ? whole : text.split("\n").flatMap(parse);
  if (results.some((result) => vally().isAtifTrajectory(result) || typeof result.sessionKind === "string")) {
    throw new Error("Lab Studio grades only Vally's own results. Grade an ATIF file or a saved session with Vally in your own terminal.");
  }
  return results;
}

/** The folders of a finished trial are gone, so a grade never reads them. One that still exists has to be in the project. */
export function checkResultFolders(results: SavedResult[], root: string, args: string[]): void {
  for (const { trajectory } of results) for (const [field, option] of RESULT_FOLDERS) {
    const folder = trajectory?.[field];
    if (typeof folder !== "string" || flag(args, option) !== undefined || (isAbsolute(folder) && !existsSync(folder))) continue;
    try { canonicalPath(root, folder); } catch { throw new Error(`A saved result's ${field} is outside the project. Pass ${option} with a path in the project.`); }
  }
}

function refusal(reason: string): never { throw new Refusal(`Lab Studio does not run ${reason}. Run it with Vally in your own terminal.`); }

/** Returns the environment itself, so that the copy names nothing Vally could look up in another config. */
function checkEnvironment(value: unknown, environments: Record<string, EnvironmentConfig>, context: string): EnvironmentConfig | undefined {
  if (value === undefined || value === null) return undefined;
  let environment: EnvironmentConfig;
  if (typeof value === "string") {
    try { environment = config().resolveEnvironment(value, environments)!; } catch (error) { refusal(`${context}: ${error instanceof Error ? error.message : String(error)}`); }
    if (!environment) refusal(`${context}: unknown environment ${value}`);
  } else if (typeof value === "object" && !Array.isArray(value)) environment = value as EnvironmentConfig;
  else refusal(`${context}: invalid agent environment`);
  for (const key of ENV_EXECUTION) if (Object.hasOwn(environment, key) && (environment as Record<string, unknown>)[key] !== undefined) refusal(`${context}.${key}`);
  return environment;
}

function checkDefaults(spec: RawEvalSchema): void {
  if (spec.defaults?.backend !== undefined) refusal("spec defaults.backend");
}

/** Vally does not check these: a list passes lint, and then the run fails. A flag replaces the value, and a grade runs no agent. */
function checkModels(spec: RawEvalSchema, args: string[]): void {
  for (const [key, option] of [["model", "--model"], ["judge_model", "--judge-model"]] as const) {
    const value: unknown = spec.defaults?.[key];
    if (value === undefined || value === null || typeof value === "string" || flag(args, option) !== undefined || (key === "model" && args[0] === "grade")) continue;
    throw new Error(`defaults.${key} must name one model. To compare models, pass --model a,b to vally eval.`);
  }
}

/** The guard grader looks for its evidence where these point, from the project or the graded workspace. It has to stay there, as for `--param RUN_DIR`. */
function checkEvidencePaths({ root, workspace }: Confinement, env: Record<string, unknown>): void {
  let guard: { runDir?: unknown; eventsPath?: unknown } | null = null;
  try { guard = JSON.parse(String(env.GUARD_CONFIG ?? "null")); } catch { /* the grader itself reports a config that is not JSON */ }
  for (const path of [env.RUN_DIR, guard?.runDir, guard?.eventsPath]) {
    if (typeof path !== "string") continue;
    let outside = isAbsolute(path) || path.split(/[\\/]/).includes("..");
    try { for (const base of [root, workspace]) canonicalPath(base, path); } catch { outside = true; }
    if (outside) refusal(`a grader that looks outside the project (${path})`);
  }
}

function programConfig(value: unknown, state: Confinement): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) refusal("a program grader without a config");
  const item = value as Record<string, unknown>;
  if (item.program !== "node") refusal("a program grader unless program is node");
  for (const key of Object.keys(item)) if (!PROGRAM_KEYS.has(key)) refusal(`program grader config.${key}`);
  if (!Array.isArray(item.args) || item.args.length !== 1 || typeof item.args[0] !== "string") refusal("a program grader without exactly one staged file argument");
  if (item.env !== undefined) {
    if (!item.env || typeof item.env !== "object" || Array.isArray(item.env)) refusal("invalid program grader env");
    for (const [key, value] of Object.entries(item.env)) {
      if (!PROGRAM_ENV.has(key)) refusal(`program grader env.${key}`);
      if (typeof value !== "string") refusal(`program grader env.${key} with a non-string value`);
    }
    checkEvidencePaths(state, item.env as Record<string, unknown>);
  }
  return item;
}

function wrapper(moduleDest: string): string {
  return `import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
const input = JSON.parse(fs.readFileSync(process.env.EVALUATE_GRADER_INPUT, "utf8"));
const source = fs.readFileSync(path.resolve(process.cwd(), ${JSON.stringify(moduleDest)}), "utf8");
const ctx = Object.create(null);
ctx.__INPUT__ = JSON.stringify({ trajectory: input.trajectory, config: input.config && input.config.env && input.config.env.ISSUED_CALL_CONFIG ? JSON.parse(input.config.env.ISSUED_CALL_CONFIG) : input.config || {} });
const names = [...source.matchAll(/\\bexport\\s+(?:default\\s+)?(?:function\\s+|(?:const|let|var)\\s+)([A-Za-z_$][\\w$]*)/g)].map((match) => match[1]);
const anonymous = /\\bexport\\s+default\\s+function\\s*\\(/.test(source);
const name = names.includes("gradeIssuedToolCalls") ? "gradeIssuedToolCalls" : names[0] || (anonymous ? "__studioGrader" : "gradeIssuedToolCalls");
const body = source.replace(/\\bexport\\s+default\\s+function\\s*\\(/g, "function __studioGrader(").replace(/\\bexport\\s+(?:default\\s+)?(?=(?:function|const|let|var|class)\\b)/g, "");
const script = "(function(){\\n" + body + "\\nconst i=JSON.parse(globalThis.__INPUT__); return JSON.stringify(" + name + "(i.trajectory,i.config));})()";
const value = vm.runInNewContext(script, ctx, { timeout: 2000, microtaskMode: "afterEvaluate" });
process.stdout.write(value);
`;
}

type Staged = { src: string; dest: string };
interface Confinement { root: string; workspace: string; spec: string; cleanup: string[]; wrapped: WeakMap<Staged, string>; rootExtra: Staged[] }

function walk(value: unknown, visit: (node: Record<string, unknown>) => void): void {
  if (Array.isArray(value)) { value.forEach((item) => walk(item, visit)); return; }
  if (!value || typeof value !== "object") return;
  const item = value as Record<string, unknown>;
  visit(item);
  Object.values(item).forEach((child) => walk(child, visit));
}

/** Every file or folder that a spec has Vally copy into a run, or read. */
function specSources(spec: string, data: unknown): string[] {
  const sources: string[] = [];
  walk(data, (item) => {
    for (const key of ["src", "skills", "assets", "artifact_dir", "diff_file"]) {
      for (const value of [item[key]].flat()) if (typeof value === "string") sources.push(resolve(dirname(spec), value));
    }
  });
  return sources;
}

/** All of them have to be in the project, and so has the place a file is copied to. */
export function checkSpecPaths(root: string, spec: string, data: unknown): void {
  for (const source of specSources(spec, data)) canonicalPath(root, source);
  walk(data, ({ dest }) => {
    if (typeof dest !== "string") return;
    if (isAbsolute(dest) || dest.split(/[\\/]/).includes("..")) throw new Error(`Path escapes the sandbox: ${dest}`);
    canonicalPath(root, dest);
  });
}

function confineProgram(grader: { type: string; config?: Record<string, unknown> }, stimulus: RawStimulus, rootFiles: Staged[], state: Confinement): void {
  if (grader.type === "run-command") refusal("run-command graders");
  if (grader.type !== "program") return;
  const item = programConfig(grader.config, state);
  const argument = (item.args as string[])[0]!;
  if (argument.startsWith("-") || isAbsolute(argument) || argument.split(/[\\/]/).includes("..")) refusal(`a program grader argument that is not a staged workspace file (${argument})`);
  const files = [...rootFiles, ...(stimulus.grading_environment?.files ?? [])].filter((file) => file.dest === argument);
  if (files.length !== 1) refusal(`a program grader argument that is not exactly one staged grading_environment file (${argument})`);
  const file = files[0]!;
  const source = canonicalPath(state.root, resolve(dirname(state.spec), file.src));
  if (!existsSync(source) || !statSync(source).isFile()) refusal(`a staged program grader source that is missing (${file.src})`);
  if (file.src.endsWith(".mjs")) {
    if (!state.wrapped.has(file)) {
      const work = mkdtempSync(join(state.root, ".vally-worker-"));
      state.cleanup.push(work);
      const moduleDest = `.vally-grading/learner/${randomUUID()}.mjs`;
      const target = argument.endsWith(".mjs") ? argument : `.vally-grading/runner/${randomUUID()}.mjs`;
      const worker = join(work, "wrapper.mjs");
      writeFileSync(worker, wrapper(moduleDest), "utf8");
      const workerSource = relative(dirname(state.spec), worker).replace(/\\/g, "/");
      if (target === argument) file.src = workerSource;
      const env = (rootFiles.includes(file) ? undefined : stimulus.grading_environment)!;
      const extras = [
        ...(target === argument ? [] : [{ src: workerSource, dest: target }]),
        { src: relative(dirname(state.spec), source).replace(/\\/g, "/"), dest: moduleDest },
      ];
      if (env) env.files = [...(env.files ?? []), ...extras];
      else state.rootExtra.push(...extras);
      state.wrapped.set(file, target);
    }
    item.program = process.execPath;
    item.args = ["--permission", "--allow-fs-read=*", state.wrapped.get(file)!];
    return;
  }
  const shipped = join(SHIPPED_ROOT, "evals/graders", basename(source));
  if (!file.src.endsWith(".cjs") || !existsSync(shipped) || !statSync(shipped).isFile() || !readFileSync(source).equals(readFileSync(shipped))) {
    refusal(`an edited or unsupported grader (${file.src}); only an unchanged shipped grader or a learner .mjs module is supported`);
  }
  item.program = process.execPath;
  item.args = [shipped];
}

export function confineSpec(input: RawEvalSchema, path: string, root: string, cleanup: string[], environments: Record<string, EnvironmentConfig> = {}, sources?: Set<string>, workspace = root): RawEvalSchema {
  const spec = JSON.parse(JSON.stringify(input)) as RawEvalSchema; // not structuredClone: a YAML anchor makes two cases share one grader
  checkDefaults(spec);
  spec.environment = checkEnvironment(spec.environment, environments, "agent_environment");
  const rootFiles = spec.grading_environment?.files ?? [];
  const state: Confinement = { root, workspace, spec: path, cleanup, wrapped: new WeakMap(), rootExtra: [] };
  for (const stimulus of spec.stimuli) {
    stimulus.environment = checkEnvironment(stimulus.environment, environments, `stimulus ${stimulus.name} agent_environment`);
    for (const grader of stimulus.graders ?? []) confineProgram(grader, stimulus, rootFiles, state);
  }
  if (state.rootExtra.length) spec.grading_environment = { files: [...rootFiles, ...state.rootExtra] };
  checkSpecPaths(root, path, spec);
  // Not the wrappers that Studio itself has just written: they are new for every run.
  for (const source of specSources(path, spec)) if (!cleanup.some((own) => source.startsWith(own))) sources?.add(source);
  return spec;
}

function escapeLiterals(value: unknown): unknown {
  if (typeof value === "string") return value.replace(/\$\{/g, "$$${");
  if (Array.isArray(value)) return value.map(escapeLiterals);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key.replace(/\$\{/g, "$$${"), escapeLiterals(entry)]));
}

function serialized(spec: RawEvalSchema): string {
  const plain = JSON.parse(JSON.stringify(spec)) as RawEvalSchema;
  const normalize = (item: RawEvalSchema | RawStimulus): void => {
    if (item.environment !== undefined && item.agent_environment === undefined) {
      item.agent_environment = item.environment;
      delete item.environment;
    }
  };
  normalize(plain);
  plain.stimuli.forEach(normalize);
  return yaml.stringify(escapeLiterals(plain));
}

function copySpec(spec: RawEvalSchema, path: string, cleanup: string[]): string {
  const copy = join(dirname(path), `.vally-confined-${randomUUID()}.yaml`);
  writeFileSync(copy, serialized(spec), "utf8");
  cleanup.push(copy);
  return copy;
}

export async function prepareSpecs(args: string[], root: string, cleanup: string[], resolution?: VallyResolution): Promise<string[]> {
  const cmd = args[0] ?? "";
  if (cmd !== "eval" && cmd !== "grade") return args;
  const explicit = specValues(args);
  const selected = await selectSpecs(args, root, resolution);
  if (cmd === "grade" && selected.paths.length > 1) refusal("a grade selector that matches more than one spec");
  const suite = flag(args, "--suite");
  const replacements = new Map<string, string>();
  const workspace = canonicalPath(root, flag(args, "--workspace") ?? ".");
  for (const path of selected.paths) {
    const spec = await loadSpec(path, args, root, resolution, selected.project);
    checkModels(spec, args);
    const project = selected.project ?? await projectConfig(dirname(path), resolution);
    // A suite's copy holds only the cases the suite selects, so the filter does not have to travel with it.
    const stimuli = suite ? vally().filterStimuli(spec.stimuli, spec.tags, selected.filter).matched : spec.stimuli;
    if (stimuli.length) replacements.set(path, copySpec(confineSpec({ ...spec, stimuli }, path, root, cleanup, project.environments, resolution?.sources, workspace), path, cleanup));
  }
  if (!replacements.size) return args;
  if (explicit.length) {
    const out: string[] = [];
    const seen = new Set<string>();
    for (let index = 0; index < args.length; index++) {
      const token = args[index] ?? "";
      const inline = token.startsWith("-e=") || token.startsWith("--eval-spec=");
      if (!inline && token !== "-e" && token !== "--eval-spec") { out.push(token); continue; }
      const value = inline ? token.slice(token.indexOf("=") + 1) : args[++index] ?? "";
      const matches = expand(root, value);
      if (!matches.length) {
        out.push(...(inline ? [token] : [token, value]));
        continue;
      }
      for (const path of matches) {
        const copy = replacements.get(path);
        if (!copy || seen.has(copy)) continue;
        seen.add(copy);
        out.push("-e", copy);
      }
    }
    return out;
  }
  const out = [...args];
  if (suite) {
    for (let index = out.length - 1; index >= 0; index--) {
      const token = out[index] ?? "";
      if (token === "--suite") out.splice(index, 2);
      else if (token.startsWith("--suite=")) out.splice(index, 1);
    }
  }
  for (const copy of replacements.values()) out.push("-e", copy);
  return out;
}

function mappedPlan(path: string, root: string, mapSpec?: SpecMapper): { data: Record<string, unknown>; mapped: Map<string, string> } {
  const data = readYaml(path);
  const mapped = new Map<string, string>();
  if (!mapSpec || !Array.isArray(data.evals)) return { data, mapped };
  const evals: string[] = [];
  for (const entry of data.evals) {
    if (typeof entry !== "string") continue;
    const target = resolve(dirname(path), entry);
    const matches = expand(root, target);
    if (!matches.length && !picomatch.scan(entry.replace(/\\/g, "/")).isGlob) {
      const replacement = mapSpec(target);
      if (replacement) { mapped.set(target, replacement); evals.push(relative(dirname(path), replacement).replace(/\\/g, "/")); }
      else evals.push(entry);
      continue;
    }
    if (!matches.length) { evals.push(entry); continue; }
    for (const match of matches) {
      const replacement = mapSpec(match);
      if (replacement) mapped.set(match, replacement);
      evals.push(relative(dirname(path), replacement ?? match).replace(/\\/g, "/"));
    }
  }
  if (mapped.size) data.evals = [...new Set(evals)];
  return { data, mapped };
}

/** Vally reads a plan, and each spec it names, in this process. Returns those specs, and how many variants use each of them. */
function checkPlan(path: string, args: string[], root: string, resolution?: VallyResolution): { specs: Set<string>; variants: number } {
  checkYamlFile(path, resolution);
  flagValues(args, "--eval-filter").forEach(checkPattern);
  const specs = new Set<string>();
  let plan: Record<string, unknown>;
  try { plan = readYaml(path); } catch { return { specs, variants: 1 }; } // Vally says what is wrong with it
  for (const entry of Array.isArray(plan.evals) ? plan.evals : []) {
    if (typeof entry !== "string") continue;
    checkPattern(entry); // to Vally it is a pattern even when a file has exactly this name
    for (const spec of expand(root, resolve(dirname(path), entry))) specs.add(spec);
  }
  const cells = Object.values(plan.matrix ?? {}).reduce<number>((product, axis) => product * ((axis as { values?: unknown[] } | null)?.values?.length ?? 1), 1);
  return { specs, variants: Math.max(1, cells, Object.keys(plan.variants ?? {}).length) };
}

export async function resolvePlan(path: string, args: string[], root: string, resolution?: VallyResolution, mapSpec?: SpecMapper): Promise<ResolvedExperiment> {
  const key = resolve(path);
  if (resolution?.plans.has(key)) return resolution.plans.get(key)!;
  const { specs, variants } = checkPlan(path, args, root, resolution);
  const loaded = (async (): Promise<ResolvedExperiment> => {
    let input = path;
    let temporary: string | undefined;
    try {
      const project = await projectConfig(dirname(path), resolution);
      let mapping: ReturnType<typeof mappedPlan>;
      try { mapping = mappedPlan(path, root, mapSpec); } catch { mapping = { data: {}, mapped: new Map() }; }
      let suiteParams = project.params;
      if (mapping.mapped.size) {
        for (const mapped of mapping.mapped.values()) {
          const fallback = (await projectConfig(dirname(mapped), resolution)).params;
          if (fallback) suiteParams = { ...fallback, ...suiteParams };
        }
        temporary = join(dirname(path), `.vally-plan-${randomUUID()}.yaml`);
        writeFileSync(temporary, yaml.stringify(mapping.data), "utf8");
        input = temporary;
      }
      const filters = mapping.mapped.size ? flagValues(args, "--eval-filter").flatMap((filter) => {
        const matches = expand(root, resolve(dirname(path), filter));
        if (!matches.length) return [filter];
        const mapped = matches.map((match) => mapping.mapped.get(match) ?? match);
        return mapped.map((match) => relative(dirname(path), match).replace(/\\/g, "/"));
      }) : flagValues(args, "--eval-filter");
      if (mapping.mapped.size) [...filters, ...(mapping.data.evals as string[])].forEach(checkPattern); // now the names of files, which Vally reads as patterns again
      const values = { suiteParams, cliParams: cliParams(args) };
      for (const spec of new Set([...specs, ...mapping.mapped.keys()])) await checkSpec(mapping.mapped.get(spec) ?? spec, values, resolution, variants);
      return await vally().resolveExperiment(input, { environments: project.environments, ...values, evalFilters: filters });
    } catch (error) {
      if (error instanceof Refusal) throw error;
      throw new Error(`Lab Studio cannot run this experiment: ${error instanceof Error ? error.message : String(error)}. Run it with Vally in your own terminal.`);
    }
    finally { if (temporary && existsSync(temporary)) rmSync(temporary, { force: true }); }
  })();
  resolution?.plans.set(key, loaded);
  return loaded;
}

export async function prepareExperiment(args: string[], root: string, cleanup: string[], resolution?: VallyResolution, mapSpec?: SpecMapper): Promise<string[]> {
  if (args[0] !== "experiment" || args.includes("--dry-run") || !args[2] || args[2].startsWith("-")) return args;
  const path = canonicalPath(root, args[2]);
  if (!existsSync(path)) return args;
  const plan = await resolvePlan(path, args, root, resolution, mapSpec);
  const variant = flag(args, "--variant");
  if (variant && !plan.variantNames.includes(variant)) throw new Error(`Lab Studio does not run an unknown variant (${variant}). Run it with Vally in your own terminal.`);
  const selected = variant ? plan.plans.filter((entry) => entry.variant === variant) : plan.plans;
  const project = await projectConfig(dirname(path), resolution);
  const copies = new Map<string, string>();
  for (const entry of selected) {
    const source = canonicalPath(root, entry.evalFile);
    checkDefaults(entry.effectiveSpec);
    checkModels(entry.effectiveSpec, args);
    // No path check here: the lesson's own plans take a variant's files from the repository around the workspace, and a live experiment never runs hosted.
    const environment = checkEnvironment(entry.effectiveSpec.environment, project.environments, `variant ${entry.variant} environment`);
    specSources(source, environment).forEach((path) => resolution?.sources.add(path));
    if (copies.has(source)) continue;
    const spec = confineSpec(entry.originalEvalSpec, source, root, cleanup, project.environments, resolution?.sources);
    copies.set(source, copySpec(spec, source, cleanup));
  }
  if (!copies.size) return args;
  const data = readYaml(path);
  data.evals = [...copies.values()].map((copy) => relative(dirname(path), copy).replace(/\\/g, "/"));
  const cliRuns = flag(args, "--runs");
  if (cliRuns && data.variants && typeof data.variants === "object") {
    for (const [name, value] of Object.entries(data.variants)) {
      if (value && typeof value === "object" && !Array.isArray(value)) {
        const item = value as { overrides?: Record<string, unknown> };
        item.overrides = { ...item.overrides, runs: Number(cliRuns) };
      }
    }
  }
  const copy = join(dirname(path), `.vally-plan-${randomUUID()}.yaml`);
  writeFileSync(copy, yaml.stringify(data), "utf8");
  cleanup.push(copy);
  const out = [...args];
  out[2] = copy;
  for (let index = out.length - 1; index >= 0; index--) {
    if (out[index] === "--runs") out.splice(index, 2);
    else if (out[index]?.startsWith("--runs=")) out.splice(index, 1);
  }
  if (flagValues(args, "--eval-filter").length) for (let index = 0; index < out.length; index++) {
    const token = out[index] ?? "";
    const inline = token.startsWith("--eval-filter=");
    if (!inline && token !== "--eval-filter") continue;
    const value = inline ? token.slice("--eval-filter=".length) : out[index + 1] ?? "";
    const matched = expand(root, resolve(dirname(path), value)).flatMap((source) => {
      const mapped = mapSpec?.(source) ?? source;
      return copies.has(mapped) ? [relative(dirname(path), copies.get(mapped)!).replace(/\\/g, "/")] : [];
    });
    if (matched.length === 1) {
      if (inline) out[index] = `--eval-filter=${matched[0]}`;
      else out[index + 1] = matched[0]!;
    } else if (matched.length > 1) {
      const replacement = matched.flatMap((entry) => ["--eval-filter", entry]);
      out.splice(index, inline ? 1 : 2, ...replacement);
      index += replacement.length - 1;
    }
  }
  return out;
}
