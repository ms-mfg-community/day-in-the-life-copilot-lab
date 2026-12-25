import { randomUUID } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import type { EnvironmentConfig, ProjectConfig, RawEvalSchema, RawStimulus, ResolvedExperiment } from "@microsoft/vally";

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
export const cliRoot = dirname(require.resolve("@microsoft/vally-cli/package.json"));
const coreRequire = createRequire(require.resolve("@microsoft/vally", { paths: [cliRoot] }));
export const yaml = coreRequire("yaml") as typeof import("yaml");
const picomatch = coreRequire("picomatch") as { (pattern: string, options?: { dot?: boolean }): (value: string) => boolean; scan(pattern: string): { isGlob: boolean; base: string; glob: string; negated: boolean } };
export const SHIPPED_ROOT = resolve(here, "../../..", "labs/fixtures/lab27");
const DEFAULT_EVAL_FILENAMES = ["eval.yaml", "eval.yml"];
const DISCOVERY_EXCLUDED = new Set([".git", "dist", "node_modules"]);
const SUITE_EXCLUDED = new Set([".cache", ".git", ".gradle", ".nx", ".pnpm-store", ".tox", ".venv", ".yarn", "dist", "node_modules"]);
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

let paramsApi: typeof import("@microsoft/vally/params") | undefined;
let configApi: typeof import("@microsoft/vally/config") | undefined;
let experimentApi: typeof import("@microsoft/vally") | undefined;
const params = (): typeof import("@microsoft/vally/params") => paramsApi ??= coreRequire("@microsoft/vally/params");
const config = (): typeof import("@microsoft/vally/config") => configApi ??= coreRequire("@microsoft/vally/config");
const experiment = (): typeof import("@microsoft/vally") => experimentApi ??= coreRequire("@microsoft/vally");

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

export function readYaml(path: string): Record<string, unknown> {
  if (!existsSync(path)) return {};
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

export function discover(root: string, dirs: string[], patterns: string[]): string[] {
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
  const base = canonicalPath(root, scan.base || ".");
  const matcher = picomatch(scan.glob, { dot: true });
  return walkFiles(root, base, (path) => matcher(relative(base, path).replace(/\\/g, "/")), SUITE_EXCLUDED);
}

export type TagMap = Record<string, string[]>;
export interface TagFilter { include: TagMap; exclude: TagMap }
export const emptyFilter = (): TagFilter => ({ include: Object.create(null), exclude: Object.create(null) });
export interface VallyResolution {
  specs: Map<string, RawEvalSchema>;
  projects: Map<string, Promise<ProjectConfig>>;
  plans: Map<string, Promise<ResolvedExperiment>>;
}
export type SpecMapper = (path: string) => string | undefined;
export const newResolution = (): VallyResolution => ({ specs: new Map(), projects: new Map(), plans: new Map() });

function tagMap(value: unknown): TagMap {
  const out: TagMap = Object.create(null);
  if (!value || typeof value !== "object" || Array.isArray(value)) return out;
  for (const [key, raw] of Object.entries(value)) {
    const values = Array.isArray(raw) ? raw : [raw];
    out[key] = values.filter((item): item is string => typeof item === "string");
  }
  return out;
}

export function suiteFilter(value: unknown): TagFilter {
  const object = value as { include?: unknown; exclude?: unknown } | undefined;
  if (object?.include && typeof object.include === "object" && !Array.isArray(object.include)) return { include: tagMap(object.include), exclude: tagMap(object.exclude) };
  return { include: tagMap(value), exclude: Object.create(null) };
}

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

export function parseTags(entries: string[]): TagFilter {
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

export function matchesTags(evalTags: unknown, stimulusTags: unknown, filter: TagFilter): boolean {
  const tags = { ...tagMap(evalTags), ...tagMap(stimulusTags) };
  if (Object.entries(filter.exclude).some(([key, values]) => Object.hasOwn(tags, key) && values.some((value) => tags[key]?.includes(value)))) return false;
  return Object.entries(filter.include).every(([key, values]) => Object.hasOwn(tags, key) && values.some((value) => tags[key]?.includes(value)));
}

export function discoverProject(root: string, project: Record<string, unknown>): string[] {
  const paths = (project.paths ?? {}) as { evals?: string | string[]; evalFilenames?: string | string[] };
  const dirs = Array.isArray(paths.evals) ? paths.evals : paths.evals ? [paths.evals] : ["evals"];
  const filenames = Array.isArray(paths.evalFilenames) ? paths.evalFilenames : paths.evalFilenames ? [paths.evalFilenames] : DEFAULT_EVAL_FILENAMES;
  return discover(root, dirs, filenames);
}

export function specsFor(args: string[], root: string): { paths: string[]; filter: TagFilter } {
  const explicit = specValues(args);
  if (explicit.length) return { paths: explicit.flatMap((path) => expand(root, path)), filter: emptyFilter() };
  const suite = flag(args, "--suite");
  const project = readYaml(join(root, ".vally.yaml"));
  if (suite) {
    const suites = (project.suites ?? {}) as Record<string, { evals?: string | string[]; filter?: unknown }>;
    const entry = suites[suite];
    if (!entry) return { paths: [], filter: emptyFilter() };
    const patterns = Array.isArray(entry.evals) ? entry.evals : entry.evals ? [entry.evals] : [];
    const paths = patterns.length ? patterns.flatMap((path) => expand(root, path)) : discoverProject(root, project);
    return { paths, filter: suiteFilter(entry.filter) };
  }
  return { paths: args[0] === "eval" ? discoverProject(root, project) : [], filter: emptyFilter() };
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
  return loaded;
}

export async function loadSpec(spec: string, args: string[], resolution?: VallyResolution, project?: ProjectConfig): Promise<RawEvalSchema> {
  const key = resolve(spec);
  if (resolution?.specs.has(key)) return resolution.specs.get(key)!;
  try {
    const suite = project ?? await projectConfig(dirname(spec), resolution);
    const data = (await params().loadEvalWithParams(spec, { suiteParams: suite.params, cliParams: cliParams(args) })).spec;
    resolution?.specs.set(key, data);
    return data;
  } catch (error) { throw new Error(`Lab Studio cannot run this spec: ${error instanceof Error ? error.message : String(error)}. Run it with Vally in your own terminal.`); }
}

export interface SpecDetails { judges: number; judgeStimuli: number; stimuli: number; runs: number; models: string[]; byStimulus: Map<string, number> }

export function specDetails(data: RawEvalSchema, filter: TagFilter): SpecDetails {
  const stimuli = data.stimuli.filter((item) => matchesTags(data.tags, item.tags, filter));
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

function refusal(reason: string): never { throw new Error(`Lab Studio does not run ${reason}. Run it with Vally in your own terminal.`); }

function checkEnvironment(value: unknown, environments: Record<string, EnvironmentConfig>, context: string): void {
  if (value === undefined || value === null) return;
  let environment: EnvironmentConfig;
  if (typeof value === "string") {
    try { environment = config().resolveEnvironment(value, environments)!; } catch (error) { refusal(`${context}: ${error instanceof Error ? error.message : String(error)}`); }
    if (!environment) refusal(`${context}: unknown environment ${value}`);
  } else if (typeof value === "object" && !Array.isArray(value)) environment = value as EnvironmentConfig;
  else refusal(`${context}: invalid agent environment`);
  for (const key of ENV_EXECUTION) if (Object.hasOwn(environment, key) && (environment as Record<string, unknown>)[key] !== undefined) refusal(`${context}.${key}`);
}

function checkDefaults(spec: RawEvalSchema): void {
  if (spec.defaults?.backend !== undefined) refusal("spec defaults.backend");
}

function programConfig(value: unknown): Record<string, unknown> {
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
interface Confinement { root: string; spec: string; cleanup: string[]; wrapped: WeakMap<Staged, string>; rootExtra: Staged[] }

function confineProgram(grader: { type: string; config?: Record<string, unknown> }, stimulus: RawStimulus, rootFiles: Staged[], state: Confinement): void {
  if (grader.type === "run-command") refusal("run-command graders");
  if (grader.type !== "program") return;
  const item = programConfig(grader.config);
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

export function confineSpec(input: RawEvalSchema, path: string, root: string, cleanup: string[], environments: Record<string, EnvironmentConfig> = {}): RawEvalSchema {
  const spec = JSON.parse(JSON.stringify(input)) as RawEvalSchema; // not structuredClone: a YAML anchor makes two cases share one grader
  checkDefaults(spec);
  checkEnvironment(spec.environment, environments, "agent_environment");
  const rootFiles = spec.grading_environment?.files ?? [];
  const state: Confinement = { root, spec: path, cleanup, wrapped: new WeakMap(), rootExtra: [] };
  for (const stimulus of spec.stimuli) {
    checkEnvironment(stimulus.environment, environments, `stimulus ${stimulus.name} agent_environment`);
    for (const grader of stimulus.graders ?? []) confineProgram(grader, stimulus, rootFiles, state);
  }
  if (state.rootExtra.length) spec.grading_environment = { files: [...rootFiles, ...state.rootExtra] };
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
  const selected = specsFor(args, root);
  const paths = [...new Set(selected.paths)];
  if (cmd === "grade" && paths.length > 1) refusal("a grade selector that matches more than one spec");
  if (!paths.length) return args;
  const suite = flag(args, "--suite");
  const suiteTag = `studio-suite-${randomUUID()}`; // no learner tag can match it
  const replacements = new Map<string, string>();
  for (const path of paths) {
    const spec = await loadSpec(path, args, resolution);
    const project = await projectConfig(dirname(path), resolution);
    const confined = confineSpec(spec, path, root, cleanup, project.environments);
    // Copies are handed over one by one, so the suite's filter has to travel with them. One tag of our own does that; `--tag` would split a value that holds a comma.
    if (suite) for (const item of confined.stimuli) if (matchesTags(confined.tags, item.tags, selected.filter)) item.tags = { ...item.tags, [suiteTag]: "yes" };
    replacements.set(path, copySpec(confined, path, cleanup));
  }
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
    out.push("--tag", `${suiteTag}=yes`);
  }
  for (const path of paths) out.push("-e", replacements.get(path)!);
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

export async function resolvePlan(path: string, args: string[], root: string, resolution?: VallyResolution, mapSpec?: SpecMapper): Promise<ResolvedExperiment> {
  const key = resolve(path);
  if (resolution?.plans.has(key)) return resolution.plans.get(key)!;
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
      return await experiment().resolveExperiment(input, { environments: project.environments, suiteParams, cliParams: cliParams(args), evalFilters: filters });
    } catch (error) { throw new Error(`Lab Studio cannot run this experiment: ${error instanceof Error ? error.message : String(error)}. Run it with Vally in your own terminal.`); }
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
    checkEnvironment(entry.effectiveSpec.environment, project.environments, `variant ${entry.variant} environment`);
    if (copies.has(source)) continue;
    const spec = confineSpec(entry.originalEvalSpec, source, root, cleanup, project.environments);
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
