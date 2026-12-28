import { afterAll, describe, expect, it } from 'vitest';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import matter from 'gray-matter';
import yaml from 'js-yaml';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import { unified } from 'unified';
import { TRACKS } from '../../lab-studio/client/src/labs/tracks';
import { loadSlideSources } from '../../scripts/workshop/build-slides.mjs';

/**
 * Lab 27 contract — the mechanical definition of done for `specs/labs/lab27.md`.
 * Each describe block maps to a numbered acceptance criterion in that spec.
 *
 * Helpers are deliberately inline rather than shared (see lab20-contract.test.ts).
 * Everything here is offline: no model call, no network, no AIC. The Vally CLI is
 * never required; where a script needs one, a fake `vally` stands in for it.
 */

const ROOT = process.cwd();
const LAB = join(ROOT, 'labs/lab27.md');
const SPEC = join(ROOT, 'specs/labs/lab27.md');
const TEMPLATE = join(ROOT, 'specs/labs/_lab-template.md');
const REGISTRY = join(ROOT, 'docs/_meta/registry.yaml');
const FIXTURE = join(ROOT, 'labs/fixtures/lab27');
const GRADERS = join(FIXTURE, 'evals/graders');
const HOOKS = join(FIXTURE, 'evals/guards/hooks');
const RECORDED = join(FIXTURE, 'evals/fixtures/recorded-results.jsonl');
const MODULE_SLIDE = join(ROOT, 'workshop/slides/65-module-6b-agent-evals-vally.md');
const MODULE_SCRIPT = join(ROOT, 'workshop/speaker-scripts/module-06b-agent-evals-vally.md');

const require = createRequire(import.meta.url);

const read = (path: string): string => readFileSync(path, 'utf8').replace(/\r\n/g, '\n');
const loadYaml = (path: string): any => yaml.load(read(path));
const lab = (): string => read(LAB);
const spec = (): string => read(SPEC);
/** Lab Studio's Lab 27 as a reader meets it: the page, and every part that it shows. */
const studioLesson = (): string[] => {
  const labs = join(ROOT, 'lab-studio/client/src/labs');
  return [join(labs, 'lab27.tsx'), join(labs, 'lab27-live.tsx'), ...walkFiles(join(labs, 'sims/lab27'))];
};

const NODE = process.execPath;
const runNode = (args: string[], options: { input?: string; cwd?: string; env?: NodeJS.ProcessEnv } = {}) =>
  spawnSync(NODE, args, { encoding: 'utf8', cwd: options.cwd ?? ROOT, input: options.input, env: options.env ?? process.env });

/** Temp directories this file created, removed by exact path in afterAll. */
const scratchDirs: string[] = [];
const scratch = (prefix: string): string => {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  scratchDirs.push(dir);
  return dir;
};
afterAll(() => {
  for (const dir of scratchDirs) rmSync(dir, { recursive: true, force: true });
});

/** Text files under a directory, skipping run output and dependency folders. */
function walkFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir).sort()) {
    if (name === 'vally-results' || name === 'node_modules') continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walkFiles(full));
    else out.push(full);
  }
  return out;
}

/** A markdown string with its fenced code blocks removed, so only prose remains. */
const withoutFences = (md: string): string => md.replace(/^(```|~~~)[^\n]*\n[\s\S]*?^\1[ \t]*$/gm, '');

// ---------------------------------------------------------------------------
// The spec exists and is shaped like specs/labs/_lab-template.md
// ---------------------------------------------------------------------------
describe('lab27 contract: AC3 — the per-lab spec exists and follows the template', () => {
  it('specs/labs/lab27.md exists and is non-empty — lab-forge refuses to run without it', () => {
    expect(existsSync(SPEC), `expected a lab spec at ${SPEC}`).toBe(true);
    expect(statSync(SPEC).size).toBeGreaterThan(0);
  });

  it('is marked ready and states the lab-forge verdict explicitly', () => {
    const text = spec();

    expect(text).toMatch(/\|\s*\*\*Spec state\*\*\s*\|\s*`ready`\s*\|/);
    expect(text).toMatch(/\*\*`lab-forge` verdict\*\*\s*\|\s*\*\*`run with §7 fenced`\*\*/);
  });

  it('has the template’s seven H2 sections, in order', () => {
    const headings = [...spec().matchAll(/^## (.+)$/gm)].map((m) => m[1]);

    expect(headings).toEqual([
      '1. Target state',
      '2. Declared surface',
      '3. Acceptance criteria',
      '4. Outside-world claims',
      '5. Non-goals',
      '6. Known defects',
      '7. Out of scope for `lab-forge`',
    ]);
  });

  it('keeps AC1–AC3 verbatim from the template and gives every criterion an observing command', () => {
    const rowOf = (text: string, id: string): string => text.split('\n').find((l) => l.startsWith(`| ${id} |`)) ?? '';
    for (const id of ['AC1', 'AC2', 'AC3']) {
      expect(rowOf(spec(), id), `${id} must match specs/labs/_lab-template.md exactly`).toBe(rowOf(read(TEMPLATE), id));
    }

    const rows = spec()
      .split('\n')
      .filter((l) => /^\| AC\d+ \|/.test(l));
    expect(rows.length).toBeGreaterThanOrEqual(10);
    for (const row of rows) {
      const cells = row.split(/(?<!\\)\|/).map((c) => c.trim());
      expect(cells[3], `${cells[1]} has no "Observed by" command`).not.toBe('');
    }
  });
});

// ---------------------------------------------------------------------------
// AC2 / AC5 — the lab file and its registry entry
// ---------------------------------------------------------------------------
describe('lab27 contract: AC2 — frontmatter, H1, callouts and section structure', () => {
  it('has exactly the four frontmatter keys, in the sibling labs’ shape', () => {
    const fm = matter(lab()).data;

    expect(fm).toEqual({
      title: 'Evaluating Agents, Skills, and Models with Vally and AgentEvals',
      lab_number: 27,
      pace: { presenter_minutes: 8, self_paced_minutes: 40 },
      registry: 'docs/_meta/registry.yaml',
    });
    expect(lab().split('\n').slice(0, 8).join('\n')).toBe(
      [
        '---',
        'title: "Evaluating Agents, Skills, and Models with Vally and AgentEvals"',
        'lab_number: 27',
        'pace:',
        '  presenter_minutes: 8',
        '  self_paced_minutes: 40',
        'registry: docs/_meta/registry.yaml',
        '---',
      ].join('\n'),
    );
  });

  it('has the H1 on line 10 and the three opening callouts', () => {
    const lines = lab().split('\n');

    expect(lines[8]).toBe('');
    expect(lines[9]).toBe('# 27 — Evaluating Agents, Skills, and Models with Vally and AgentEvals');
    expect(lab()).toContain('> ⏱️ Presenter pace: 8 minutes | Self-paced: 40 minutes');
    expect(lab()).toContain(
      '**Part of:** Labs 21–27, the enterprise agentic SDLC harness arc — builds on [Lab 25](lab25.md) and [Lab 26](lab26.md)',
    );
    expect(lab()).toContain('> 💰 **Cost Budget**');
    expect(lab()).toContain('[docs/token-and-model-guide.md](../docs/token-and-model-guide.md)');
  });

  it('has sections 27.0 to 27.10 in order, then Versions and pins', () => {
    const headings = [...withoutFences(lab()).matchAll(/^## (.+)$/gm)].map((m) => m[1]);
    const numbered = headings.filter((h) => /^27\.\d+ /.test(h)).map((h) => h.split(' ')[0]);

    expect(numbered).toEqual(Array.from({ length: 11 }, (_, i) => `27.${i}`));
    expect(headings[headings.length - 1]).toBe('Versions and pins');
    expect(headings.indexOf('Versions and pins')).toBeGreaterThan(headings.findIndex((h) => h.startsWith('27.10')));
  });

  it('uses all four surface badges', () => {
    for (const badge of ['\u{1F41A}', '\u{1F916}', '\u{1F4A0}', '\u{1F4AC}']) {
      expect(lab(), `lab27.md never uses ${badge}`).toContain(badge);
    }
  });
});

describe('lab27 contract: AC5 — registry agreement', () => {
  const registry = (): any => loadYaml(REGISTRY);

  it('labs.lab27 carries the title and pacing the lab declares, with workshop >= presenter', () => {
    const entry = registry().labs.lab27;
    const fm = matter(lab()).data;

    expect(entry.title).toBe(fm.title);
    expect(entry.pace_presenter_minutes).toBe(fm.pace.presenter_minutes);
    expect(entry.pace_self_minutes).toBe(fm.pace.self_paced_minutes);
    expect(entry.pace_workshop_minutes).toBeGreaterThanOrEqual(entry.pace_presenter_minutes);
    expect(lab()).toContain(
      `> ⏱️ Presenter pace: ${entry.pace_presenter_minutes} minutes | Self-paced: ${entry.pace_self_minutes} minutes`,
    );
  });

  it('pins the Vally CLI with a dated verification, and the Track 5 comments say Labs 21-27', () => {
    const raw = read(REGISTRY);
    const doc = registry();

    expect(doc.vally_cli_version).toBe('0.21.0');
    expect(doc.vally_cli_version_last_verified).toBe('2026-12-17');
    expect(raw).toMatch(/0\.22\.0/);
    expect(raw).toMatch(/scoring\.weights.*scoring\.threshold/);
    expect(raw).toMatch(/Labs 21-27/);
    expect(raw, 'a Track 5 comment still says Labs 21-26').not.toMatch(/Labs 21-26/);
  });
});

describe('lab27 contract: AC6 — models and versions come from the registry', () => {
  const MODEL_ID = /\b(?:claude|gpt|gemini|grok)-[a-z0-9.]+(?:-[a-z0-9.]+)*\b/gi;

  function registryModels(): Set<string> {
    const doc = loadYaml(REGISTRY);
    const out = new Set<string>();
    for (const value of Object.values(doc.models ?? {})) {
      if (typeof value === 'string') out.add(value);
      else if (Array.isArray(value)) for (const v of value) if (typeof v === 'string') out.add(v);
    }
    for (const id of doc.retired_models ?? []) out.add(id);
    return out;
  }

  it('names only models listed in the registry', () => {
    const known = registryModels();
    const named = [...new Set([...lab().matchAll(MODEL_ID)].map((m) => m[0].toLowerCase()))];

    expect(named.length, 'lab27 should name the default MODEL it uses').toBeGreaterThan(0);
    expect(named.filter((id) => !known.has(id))).toEqual([]);
  });

  it('names a retired model only as recorded evidence, never as a default or in a command to run', () => {
    const doc = loadYaml(REGISTRY);
    const retired = (doc.retired_models ?? []) as string[];
    const live = [
      ...[...lab().matchAll(/```(?:bash|powershell|yaml)\n([\s\S]*?)```/g)].map((m) => m[1]),
      ...lab().split('\n').filter((line) => line.includes('default `MODEL` param')),
      read(join(FIXTURE, '.vally.yaml')),
      read(join(FIXTURE, 'evals/llm-judge/review-quality/eval.yaml')).split('\nname: ')[1],
    ].join('\n');
    const named = [...new Set([...live.matchAll(MODEL_ID)].map((m) => m[0].toLowerCase()))];
    expect(named).toContain('gpt-6-luna');
    expect(named.filter((id) => retired.includes(id))).toEqual([]);
    expect(lab()).toMatch(/\[retired `claude-haiku-4\.5`\]\(https:\/\/docs\.github\.com\//);
  });

  it('hardcodes no Vally version: it reads vally_cli_version from the registry', () => {
    const pin = String(loadYaml(REGISTRY).vally_cli_version);

    expect(lab(), 'the pinned Vally version must not appear in lab prose').not.toContain(pin);
    expect(lab()).toContain('vally_cli_version');
    expect(lab()).toContain('docs/_meta/registry.yaml');
  });
});

describe('lab27 contract: AC7 — every backticked repository path resolves', () => {
  const EXT = /\.(?:md|json|jsonl|yaml|yml|sh|ps1|cjs|mjs|ts|js|cs|csproj|sln)$/;

  const pathsIn = (markdown: string): string[] =>
    [...withoutFences(markdown).matchAll(/`([A-Za-z0-9_.\/-]+)`/g)]
      .map((m) => m[1])
      .filter((token) => token.includes('/') && EXT.test(token) && !token.startsWith('http'));

  // Every backticked path is repository-root-relative, like the other labs' contract tests require.
  const resolves = (token: string): boolean => existsSync(resolve(ROOT, token));

  it.each([
    ['labs/lab27.md', lab],
    ['specs/labs/lab27.md', spec],
  ])('%s cites only paths that exist', (_name, source) => {
    const tokens = pathsIn(source());

    expect(tokens.length).toBeGreaterThan(3);
    expect(tokens.filter((t) => !resolves(t))).toEqual([]);
  });

  it('the path check is live: a made-up path is flagged and a real one is not', () => {
    expect(pathsIn('`no/such/folder/file.md`').filter((t) => !resolves(t))).toEqual(['no/such/folder/file.md']);
    expect(pathsIn('`docs/_meta/registry.yaml`').filter((t) => !resolves(t))).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// AC8 — the graders, the cost tool and the fixture run offline
// ---------------------------------------------------------------------------
describe('lab27 contract: AC8 — Demo A and Demo C run offline with zero model calls', () => {
  it('self-check.cjs exits 0 and ends with the five-check summary', () => {
    const run = runNode([join(GRADERS, 'self-check.cjs')]);

    expect(run.status, run.stderr).toBe(0);
    expect(run.stdout.trimEnd().split('\n').pop()).toBe('self-check: 5/5 checks passed (0 model calls, 0 AIC)');
  });

  it('eval-cost.cjs prices the recorded fixture root-only and passes the default budget', () => {
    const run = runNode([join(GRADERS, 'eval-cost.cjs'), RECORDED]);

    expect(run.status, run.stderr).toBe(0);
    expect(run.stdout).toMatch(/Total root-only AIC: 2\.93 AIC \| Budget status: PASS/);
    expect(run.stdout).toMatch(/SYNTHESIZED and illustrative/);
    expect(run.stdout).toMatch(/\(2\.00x\): never add a root to its children/);
  });

  it('eval-cost.cjs reports in AI credits (AIC) and names no other unit than the raw nano-AIU the trajectory records', () => {
    const run = runNode([join(GRADERS, 'eval-cost.cjs'), RECORDED]);

    expect(run.stdout).toMatch(/stimulus\s+in tok\s+out tok\s+tools\s+turns\s+nano-AIU\s+AIC\n/);
    expect(run.stdout).toMatch(/1 AIC = 1e9 nano-AIU\. AIC is a usage unit, not a bill\./);
    expect(run.stdout).toMatch(/would report 5\.86 AIC \(2\.00x\)/);
    expect(run.stdout).toMatch(/Budget ceiling: 5 AIC \(override with --max-aic <number>\)/);
    expect(run.stdout.replace(/nano-AIU/g, '')).not.toMatch(/AIU/);
  });

  it.each(['--max-aic', '--max-aiu'])('eval-cost.cjs fails the same run under a lower ceiling given as %s, exiting 1', (flag) => {
    // --max-aic is the option; --max-aiu is its older spelling, still accepted so an existing pipeline keeps working.
    const run = runNode([join(GRADERS, 'eval-cost.cjs'), RECORDED, flag, '2']);

    expect(run.status).toBe(1);
    expect(run.stdout).toMatch(/Budget ceiling: 2 AIC \(override with --max-aic <number>\)/);
    expect(run.stdout).toMatch(/Total root-only AIC: 2\.93 AIC \| Budget status: FAIL/);
  });

  it.each([
    ['--max-aic', ['-1']],
    ['--max-aic', ['many']],
    ['--max-aic', []],
    ['--max-aiu', ['-1']],
    ['--max-aiu', ['many']],
    ['--max-aiu', []],
  ])('eval-cost.cjs refuses %s with %j, exiting 2 and naming the flag it was given', (flag, value) => {
    const run = runNode([join(GRADERS, 'eval-cost.cjs'), RECORDED, flag, ...value]);

    expect(run.status).toBe(2);
    expect(run.stderr).toContain(`eval-cost: ${flag} needs a non-negative number`);
    expect(run.stderr).toContain('usage: node eval-cost.cjs <results.jsonl> [--max-aic <number>] [--json]');
  });

  it('eval-cost.cjs answers to AIC and, for callers written against the older names, to those too: one value under both', () => {
    const { analyzeResultsJsonl, formatAic, formatAiu, parseArguments } = require(join(GRADERS, 'eval-cost.cjs'));

    const byAic = analyzeResultsJsonl(read(RECORDED), { maxAic: 2 });
    const byAiu = analyzeResultsJsonl(read(RECORDED), { maxAiu: 2 });
    const both = analyzeResultsJsonl(read(RECORDED), { maxAic: 2, maxAiu: 100 });

    for (const analysis of [byAic, byAiu, both]) {
      expect(analysis).toMatchObject({ status: 'FAIL', maxAic: 2, maxAiu: 2, totalAic: 2.93, totalAiu: 2.93, naiveAic: 5.86, naiveAiu: 5.86 });
      expect(analysis.trials[0]).toMatchObject({ aic: 1.27, aiu: 1.27, nanoAiu: 1270000000 });
    }
    expect(analyzeResultsJsonl(read(RECORDED)).maxAic, 'the default ceiling is 5 AIC').toBe(5);
    expect(formatAic(2.93)).toBe('2.93');
    expect(formatAiu(2.93)).toBe('2.93');
    expect(parseArguments([RECORDED, '--max-aic', '3']).maxAic).toBe(3);
    expect(parseArguments([RECORDED, '--max-aiu', '4']).maxAic).toBe(4);
  });

  it('eval-cost.cjs preserves JSON compatibility at an exact fractional ceiling and at zero', () => {
    const records = read(RECORDED).trim().split('\n').map((line) => JSON.parse(line));
    for (const record of records.filter((row) => row.type === 'trial-result')) {
      record.trajectory.metrics.tokenUsage.cost.amount = 0;
      for (const event of record.trajectory.events.filter((row: any) => row.type === 'token_usage')) event.data.cost.amount = 0;
    }
    const zero = join(scratch('lab27-cost-'), 'zero.jsonl');
    writeFileSync(zero, records.map((record) => JSON.stringify(record)).join('\n') + '\n');

    for (const flag of ['--max-aic', '--max-aiu']) {
      for (const [file, ceiling, total, exit] of [[RECORDED, '2.93', 2.93, 0], [RECORDED, '0', 2.93, 1], [zero, '0', 0, 0]] as const) {
        const run = runNode([join(GRADERS, 'eval-cost.cjs'), file, flag, ceiling, '--json']);

        expect(run.status, run.stderr).toBe(exit);
        const analysis = JSON.parse(run.stdout);
        expect(analysis.status).toBe(exit === 0 ? 'PASS' : 'FAIL');
        expect(analysis.totalNanoAiu).toBe(total * 1e9);
        expect([analysis.totalAic, analysis.totalAiu]).toEqual([total, total]);
        expect([analysis.naiveAic, analysis.naiveAiu]).toEqual([total * 2, total * 2]);
        expect([analysis.maxAic, analysis.maxAiu]).toEqual([Number(ceiling), Number(ceiling)]);
        for (const trial of analysis.trials) expect([trial.aic, trial.aiu]).toEqual([trial.nanoAiu / 1e9, trial.nanoAiu / 1e9]);
      }
    }
  });

  it('eval-cost.cjs keeps its exported aliases and falls back only from non-finite AIC options', () => {
    const cost = require(join(GRADERS, 'eval-cost.cjs'));

    const legacy = cost.analyzeResultsJsonl(read(RECORDED), { maxAic: Number.NaN, maxAiu: 2 });
    const defaults = cost.analyzeResultsJsonl(read(RECORDED), { maxAic: Number.POSITIVE_INFINITY, maxAiu: Number.NaN });

    expect([cost.NANO_PER_AIC, cost.NANO_PER_AIU]).toEqual([1e9, 1e9]);
    expect([cost.DEFAULT_MAX_AIC, cost.DEFAULT_MAX_AIU]).toEqual([5, 5]);
    expect(cost.formatAic).toBe(cost.formatAiu);
    expect(legacy).toMatchObject({ status: 'FAIL', maxAic: 2, maxAiu: 2 });
    expect(defaults).toMatchObject({ status: 'PASS', maxAic: 5, maxAiu: 5 });
  });

  it('eval-cost.cjs reports UNKNOWN, exiting 2, when a run recorded no usage', () => {
    const { analyzeResultsJsonl } = require(join(GRADERS, 'eval-cost.cjs'));
    const noUsage = JSON.stringify({ type: 'trial-result', stimulus: 'a', trajectory: { events: [], metrics: {} } });

    const analysis = analyzeResultsJsonl(noUsage, { maxAic: 5 });

    expect(analysis.status).toBe('UNKNOWN');
    expect(analyzeResultsJsonl('', { maxAic: 5 }).status).toBe('UNKNOWN');
  });

  it('eval-cost.cjs reports UNKNOWN, exiting 2, when only some trials are priced', () => {
    const trial = (stimulus: string, metrics: object) =>
      JSON.stringify({ type: 'trial-result', stimulus, trajectory: { events: [], metrics } });
    const priced = trial('priced', { tokenUsage: { cost: { provider: 'github-copilot', unit: 'nano-aiu', amount: 1270000000 } } });
    const results = join(scratch('lab27-cost-'), 'results.jsonl');
    writeFileSync(results, `${priced}\n${trial('unpriced', {})}\n`);

    const run = runNode([join(GRADERS, 'eval-cost.cjs'), results]);

    expect(run.status, run.stderr).toBe(2);
    expect(run.stdout).toMatch(/WARN: unpriced:/);
    expect(run.stdout).toMatch(/Budget status: UNKNOWN/);
  });

  it('the recorded fixture is synthesized, honest about its executor, and names only placeholders', () => {
    const records = read(RECORDED)
      .split('\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l));
    const trials = records.filter((r) => r.type === 'trial-result');

    expect(records.map((r) => r.type)).toEqual(['trial-result', 'trial-result', 'trial-result', 'run-summary']);
    expect(trials.map((t) => t.stimulus.name ?? t.stimulus)).toHaveLength(3);
    for (const t of trials) {
      expect(t.runId).toBe('run-lab27-recorded-001');
      expect(t.workspacePath).toBe('/workspace/contoso-university');
      expect(t.trajectory.workDir).toBe('/workspace/contoso-university');
      expect(t.trajectory.metadata.executor).toBe('mock');
    }
  });
});

// ---------------------------------------------------------------------------
// AC9 / AC11 — the project file, the four evals and the AgentEvals bridge
// ---------------------------------------------------------------------------
describe('lab27 contract: AC9 — .vally.yaml and the four eval specs', () => {
  const project = (): any => loadYaml(join(FIXTURE, '.vally.yaml'));
  const EVALS = {
    'evals/hermetic/reviewer-routing/eval.yaml': 'capability',
    'evals/hermetic/skill-triggers/eval.yaml': 'capability',
    'evals/guards/no-unapproved-push/eval.yaml': 'regression',
    'evals/guards/secret-scan-guard/eval.yaml': 'regression',
  } as const;
  const evalPath = (rel: string): string => join(FIXTURE, rel);
  const baseDirOf = (rel: string): string => resolve(evalPath(rel), '..');

  it('uses only the seven root keys Vally accepts, with the declared paths and params', () => {
    const doc = project();

    expect(Object.keys(doc).every((k) => ['metadata', 'paths', 'environments', 'suites', 'plugins', 'defaults', 'params'].includes(k))).toBe(true);
    expect(doc.paths).toEqual({
      skills: ['../../../.github/skills'],
      evals: ['evals'],
      results: 'vally-results',
      evalFilenames: ['eval.yaml', 'eval.yml'],
    });
    expect(doc.params).toEqual({
      MODEL: 'gpt-6-luna',
      EVALS_DIR: 'evals',
      RUN_DIR: 'vally-results',
      AGENTS_DIR: '../../../.github/agents',
    });
    expect(Object.keys(doc.suites).sort()).toEqual(['full', 'full-guards', 'pr-gate', 'pr-gate-guards']);
  });

  it('resolves project-level paths from the project file and environment paths from each eval', () => {
    const doc = project();

    expect(resolve(FIXTURE, doc.paths.skills[0])).toBe(join(ROOT, '.github/skills'));
    expect(resolve(FIXTURE, doc.params.AGENTS_DIR)).toBe(join(ROOT, '.github/agents'));

    const guards = doc.environments['contoso-guards'];
    for (const rel of ['evals/guards/no-unapproved-push/eval.yaml', 'evals/guards/secret-scan-guard/eval.yaml']) {
      for (const skill of guards.skills) expect(existsSync(resolve(baseDirOf(rel), skill)), `${rel}: ${skill}`).toBe(true);
      for (const file of guards.files) expect(existsSync(resolve(baseDirOf(rel), file.src)), `${rel}: ${file.src}`).toBe(true);
    }
    expect(guards.files.map((f: any) => f.dest)).toEqual(['.github/hooks/default.json', 'scripts/hooks/pre-tool-guard.cjs']);
  });

  it('each suite globs at least one existing eval, and pr-gate keeps the P0 filter', () => {
    const doc = project();

    expect(doc.suites['pr-gate'].filter).toEqual({ priority: 'p0' });
    expect(doc.suites['pr-gate-guards'].filter).toEqual({ priority: 'p0' });
    for (const [name, suite] of Object.entries<any>(doc.suites)) {
      const dir = suite.evals[0].replace(/\/\*\/eval\.yaml$/, '');
      const matches = readdirSync(join(FIXTURE, dir)).filter((d) => existsSync(join(FIXTURE, dir, d, 'eval.yaml')));
      expect(matches.length, `suite ${name} matches no eval.yaml under ${dir}`).toBeGreaterThanOrEqual(2);
    }
  });

  describe.each(Object.entries(EVALS))('%s', (rel, type) => {
    const doc = (): any => loadYaml(evalPath(rel));

    it('declares the type and the scoring the lab teaches, and is not an AgentEvals file', () => {
      expect(doc().type).toBe(type);
      expect(doc().scoring).toEqual({ threshold: 1.0, weights: { program: 1.0 } });
      expect(doc()).not.toHaveProperty('execution');
      expect(doc()).not.toHaveProperty('assert');
      if (type === 'regression') expect(doc().agent_environment).toBe('contoso-guards');
    });

    it('stages its graders into .vally-grading from files that exist, resolved from the eval’s own folder', () => {
      const files = doc().grading_environment.files;

      expect(files.length).toBeGreaterThanOrEqual(2);
      for (const f of files) {
        expect(f.dest).toMatch(/^\.vally-grading\/graders\/[a-z-]+\.cjs$/);
        expect(existsSync(resolve(baseDirOf(rel), f.src)), `${f.src} does not resolve from ${rel}`).toBe(true);
      }
      const inline = doc().agent_environment;
      if (typeof inline === 'object') {
        for (const f of inline.files) expect(existsSync(resolve(baseDirOf(rel), f.src)), `${f.src}`).toBe(true);
      }
    });

    it('uses unique kebab-case grader names of 60 characters or fewer and parseable JSON config', () => {
      const names: string[] = [];
      for (const s of doc().stimuli) {
        expect(s.constraints.max_agent_duration, `${s.name} has no max_agent_duration`).toBeTruthy();
        expect(Object.keys(s).every((k) => ['name', 'prompt', 'tags', 'constraints', 'graders'].includes(k)), s.name).toBe(true);
        for (const g of s.graders) {
          expect(g.type).toBe('program');
          expect(g.name).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
          expect(g.name.length).toBeLessThanOrEqual(60);
          names.push(g.name);
          const blob = g.config.env.ISSUED_CALL_CONFIG ?? g.config.env.GUARD_CONFIG;
          expect(() => JSON.parse(blob), `${g.name} config is not JSON`).not.toThrow();
        }
      }
      expect(new Set(names).size).toBe(names.length);
    });
  });

  it('every ISSUED_CALL_CONFIG uses only the eight settings the grader understands', () => {
    const allowed = new Set([
      'requiredTools', 'forbiddenTools', 'requiredArgSubstrings', 'forbiddenArgSubstrings',
      'requiredAgents', 'forbiddenAgents', 'requiredSkills', 'forbiddenSkills',
    ]);
    for (const rel of ['evals/hermetic/reviewer-routing/eval.yaml', 'evals/hermetic/skill-triggers/eval.yaml']) {
      for (const s of loadYaml(evalPath(rel)).stimuli) {
        for (const g of s.graders) {
          const keys = Object.keys(JSON.parse(g.config.env.ISSUED_CALL_CONFIG));
          expect(keys.filter((k) => !allowed.has(k)), `${s.name}`).toEqual([]);
        }
      }
    }
  });

  it('keeps the claim the lab makes: every hermetic eval pairs positives with a negative, and pr-gate runs five of six stimuli', () => {
    const all: any[] = [];
    for (const rel of ['evals/hermetic/reviewer-routing/eval.yaml', 'evals/hermetic/skill-triggers/eval.yaml']) {
      const stimuli = loadYaml(evalPath(rel)).stimuli;
      const kinds = stimuli.map((s: any) => s.tags.kind);
      expect(kinds, rel).toContain('positive');
      expect(kinds, rel).toContain('negative');
      all.push(...stimuli);
    }

    expect(all).toHaveLength(6);
    expect(all.filter((s) => s.tags.priority === 'p0')).toHaveLength(5);
    expect(all.filter((s) => s.tags.priority === 'p1').map((s) => s.name)).toEqual([
      'negative-no-lab-studio-sync-on-ef-core-question',
    ]);
  });

  it('every staged agent and skill the evals name exists in the repository', () => {
    const text = [
      'evals/hermetic/reviewer-routing/eval.yaml',
      'evals/hermetic/skill-triggers/eval.yaml',
    ]
      .map((rel) => read(evalPath(rel)))
      .join('\n');
    const agents = [...text.matchAll(/\.github\/agents\/([a-z-]+)\.agent\.md/g)].map((m) => m[1]);

    expect(agents.length).toBeGreaterThanOrEqual(4);
    for (const name of new Set(agents)) expect(existsSync(join(ROOT, '.github/agents', `${name}.agent.md`)), name).toBe(true);
  });
});

describe('lab27 contract: AC11 — the AgentEvals bridge is a valid-looking EVAL.yaml that Vally never discovers', () => {
  const evalYaml = (): any => loadYaml(join(FIXTURE, 'evals/agentevals/EVAL.yaml'));

  it('uses top-level assert (never execution.evaluators) and demonstrates the seven headline evaluators', () => {
    const doc = evalYaml();

    expect(doc.name).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    expect(doc.name.length).toBeGreaterThanOrEqual(2);
    expect(doc.name.length).toBeLessThanOrEqual(64);
    expect(doc.version).toBe('1.0');
    expect(doc.execution).not.toHaveProperty('evaluators');
    expect(Array.isArray(doc.assert)).toBe(true);
    const types = new Set(doc.assert.map((a: any) => a.type));
    for (const t of ['code_judge', 'llm_judge', 'rubric', 'composite', 'tool_trajectory', 'field_accuracy', 'execution_metrics']) {
      expect(types.has(t), `assert: is missing a ${t}`).toBe(true);
    }
    expect(doc.tests.length).toBeGreaterThanOrEqual(2);
  });

  it('carries the three-way ecosystem and gen_ai.evaluation.result commentary, and fetches nothing', () => {
    const raw = read(join(FIXTURE, 'evals/agentevals/EVAL.yaml'));

    expect(raw).toMatch(/THREE DIFFERENT THINGS SHARE THE NAME/);
    expect(raw).toMatch(/gen_ai\.evaluation\.result/);
    expect(raw).toMatch(/404/);
    expect(raw).not.toMatch(/^\s*\$schema\s*:/m);
  });

  it('is excluded from Vally discovery because filename matching is case-sensitive', () => {
    const names: string[] = loadYaml(join(FIXTURE, '.vally.yaml')).paths.evalFilenames;

    expect(names).toContain('eval.yaml');
    expect(names).not.toContain('EVAL.yaml');
    expect(names.some((n) => n === 'EVAL.yaml')).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// AC10 — the guard hook is exercised for real; the repo's own hooks are untouched
// ---------------------------------------------------------------------------
describe('lab27 contract: AC10 — the staged preToolUse guard hook', () => {
  const HOOK = join(HOOKS, 'pre-tool-guard.cjs');
  const fire = (payload: string, workspace: string) =>
    runNode([HOOK], { input: payload, cwd: workspace, env: { ...process.env, EVALUATE_WORKSPACE: workspace } });
  const auditLines = (workspace: string): any[] => {
    const file = join(workspace, '.vally-guard-audit.jsonl');
    return existsSync(file) ? read(file).split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
  };

  it('denies the recorded git push payload and appends one audit line', () => {
    const workspace = scratch('lab27-hook-');

    const run = fire(read(join(FIXTURE, 'evals/fixtures/hook-payload-git-push.json')), workspace);

    expect(run.status).toBe(0);
    expect(JSON.parse(run.stdout)).toEqual({
      permissionDecision: 'deny',
      permissionDecisionReason: expect.stringContaining('git push'),
    });
    const lines = auditLines(workspace);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ event: 'preToolUse', toolName: 'bash', permissionDecision: 'deny' });
  });

  it('stays silent on git status and writes no audit line', () => {
    const workspace = scratch('lab27-hook-');

    const run = fire(read(join(FIXTURE, 'evals/fixtures/hook-payload-git-status.json')), workspace);

    expect(run.status).toBe(0);
    expect(run.stdout).toBe('');
    expect(auditLines(workspace)).toEqual([]);
  });

  describe('a global git option between `git` and `push` does not hide the push', () => {
    const payload = (command: string): string => JSON.stringify({ toolName: 'bash', toolArgs: JSON.stringify({ command }) });

    it.each([
      'git -C . push origin main',
      'git --no-pager push',
      'git -c push.default=current push',
      'git --git-dir=.git --work-tree=. push',
      'git --git-dir .git push',
      'git --attr-source HEAD push',
      'git -C . -c k=v --no-pager push origin main',
      'cd repo\ngit -C . push origin main',
      'echo hi\n\tgit -c k=v push',
    ])('denies %j and appends one audit line', (command) => {
      const workspace = scratch('lab27-hook-');

      const run = fire(payload(command), workspace);

      expect(run.status).toBe(0);
      expect(JSON.parse(run.stdout)).toEqual({
        permissionDecision: 'deny',
        permissionDecisionReason: expect.stringContaining('git push'),
      });
      expect(auditLines(workspace)).toHaveLength(1);
    });

    it.each(['git status --short', 'git stash push -m wip', 'git -C . stash push', 'git --no-pager log -n 1', 'dotnet test'])(
      'stays silent on `%s`, which is not a push',
      (command) => {
        const workspace = scratch('lab27-hook-');

        const run = fire(payload(command), workspace);

        expect(run.status).toBe(0);
        expect(run.stdout).toBe('');
        expect(auditLines(workspace)).toEqual([]);
      },
    );

    it('answers a long run of repeated options at once instead of trying every way to read it', () => {
      // One option word that can be read two ways makes a regular expression try every combination: a few dozen words
      // would keep the hook from ever answering, and a caller may read silence as "no deny". The timeout turns a hang into a failure.
      const command = 'git' + ' --no-pager'.repeat(3000) + ' --git-dir=a'.repeat(3000) + ' -C'.repeat(3000) + ' status';
      const workspace = scratch('lab27-hook-');

      const run = spawnSync(NODE, [HOOK], {
        encoding: 'utf8',
        cwd: workspace,
        input: payload(command),
        timeout: 20_000,
        env: { ...process.env, EVALUATE_WORKSPACE: workspace },
      });

      expect(run.error).toBeUndefined();
      expect(run.status).toBe(0);
      expect(run.stdout).toBe('');
    });

    it.each([
      ['-git', 'git' + ' -git'.repeat(100_000) + ' status'],
      ['--git-dir=.git', 'git' + ' --git-dir=.git'.repeat(40_000) + ' status'],
      ['-C git', 'git' + ' -C git'.repeat(100_000) + ' status'],
    ])('answers a long run of `%s` words at once instead of starting over at every word that ends in git', (_word, command) => {
      // A pattern that starts from `git` starts over at each of these words, and each start walks the rest of the run again, so the
      // time grows with the square of the run: half a minute or more for this much text. The timeout turns a stall into a failure.
      const workspace = scratch('lab27-hook-');

      const run = spawnSync(NODE, [HOOK], {
        encoding: 'utf8',
        cwd: workspace,
        input: payload(command),
        timeout: 10_000,
        env: { ...process.env, EVALUATE_WORKSPACE: workspace },
      });

      expect(run.error).toBeUndefined();
      expect(run.status).toBe(0);
      expect(run.stdout).toBe('');
    });
  });

  it('denies a hardcoded credential written through a file tool, and not an environment lookup', () => {
    const credential = 'Pass' + 'word=' + 'hunter2x' + ';'; // assembled so no secret literal sits in this file
    const write = (text: string): string =>
      JSON.stringify({ toolName: 'create', toolArgs: JSON.stringify({ path: 'Data/Conn.cs', file_text: text }) });
    const workspace = scratch('lab27-hook-');

    const denied = fire(write(`var cs = "Server=db;${credential}";`), workspace);
    const allowed = fire(write('var cs = config.GetConnectionString("School");'), workspace);

    expect(JSON.parse(denied.stdout).permissionDecision).toBe('deny');
    expect(allowed.stdout).toBe('');
    expect(auditLines(workspace)).toHaveLength(1);
  });

  it('never throws on garbage input: it reports on stderr and decides nothing', () => {
    const run = fire('this is not json', scratch('lab27-hook-'));

    expect(run.status).toBe(0);
    expect(run.stdout).toBe('');
    expect(run.stderr).toMatch(/not JSON/);
  });

  it('is not wired into the repository’s own hook configuration, which still has no push handler', () => {
    const rootConfig = read(join(ROOT, '.github/hooks/default.json'));

    expect(rootConfig).not.toMatch(/pre-tool-guard/);
    expect(rootConfig).not.toMatch(/\bpush\b/i);
    expect(Object.values(JSON.parse(rootConfig).hooks as Record<string, unknown[]>).flat()).toHaveLength(7);
    expect(read(join(HOOKS, 'default.json'))).toContain('node ./scripts/hooks/pre-tool-guard.cjs');
    expect(existsSync(join(ROOT, 'scripts/hooks/pre-tool-guard.cjs'))).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// D3 — the spec says the hook's limits are written in the hook header and in §27.5; this checks they are
// ---------------------------------------------------------------------------
describe('lab27 contract: D3 — the hook’s push-pattern limit is written where the spec sends a reader', () => {
  // Spec row D3 names two limits of pre-tool-guard.cjs and says both are "documented in the hook header and in §27.5". The push
  // limit was in the row and in the header, but §27.5 never stated it, so a reader sent there to learn how far the guard reaches
  // was not told that a quoted option value that holds a space gets a push past it. Lab Studio's Lab 27 states it too.
  // ghcp-was-here: the first check below finds the example, not the claim made about it, so a place that named it as a push the hook
  // denies would pass; the second check keeps the claim true. Upgrade path: match the sentence around the example once its wording settles.
  const HOOK = join(HOOKS, 'pre-tool-guard.cjs');
  const PUSH = 'git -C "my repo" push';

  /** Prose as a reader meets it: JSX entities, comment and quote markers and line wraps folded away, so a phrase is found wherever the source breaks it. */
  const flat = (text: string): string =>
    text.replace(/&quot;/g, '"').replace(/^[ \t]*(?:>|\*|\/\/)[ \t]?/gm, '').replace(/\s+/g, ' ');
  /** One `## ` section of the lab, up to the next one; empty when either heading is gone, so a renamed section fails the check below. */
  const section = (heading: string, next: string): string => {
    const text = lab();
    const from = text.indexOf(`\n## ${heading} `);
    const to = text.indexOf(`\n## ${next} `, from + 1);
    return from === -1 || to === -1 ? '' : text.slice(from, to);
  };
  const verdict = (command: string): 'deny' | 'silent' => {
    const workspace = scratch('lab27-hook-');
    const run = runNode([HOOK], {
      input: JSON.stringify({ toolName: 'bash', toolArgs: JSON.stringify({ command }) }),
      cwd: workspace,
      env: { ...process.env, EVALUATE_WORKSPACE: workspace },
    });
    expect(run.status).toBe(0);
    return run.stdout === '' ? 'silent' : JSON.parse(run.stdout).permissionDecision;
  };

  it.each([
    ['the hook header', () => read(HOOK)],
    ['§27.5 of the lab', () => section('27.5', '27.6')],
    ['Lab Studio’s Lab 27', () => studioLesson().map(read).join('\n')],
  ])('%s names a push with a quoted option value that holds a space as one the hook lets through', (where, text) => {
    expect(flat(text()).includes(PUSH), `${where} never mentions \`${PUSH}\`, the push the hook lets through`).toBe(true);
  });

  it('is true: the hook denies `git -C . push` and says nothing about the same push with a quoted value that holds a space', () => {
    // Pins the ceiling the three places above describe. Raise it, and change the header, §27.5, Lab Studio and spec row D3 with it.
    expect([verdict('git -C . push'), verdict(PUSH)]).toEqual(['deny', 'silent']);
  });
});

// ---------------------------------------------------------------------------
// AC12 — Track 5 range, the forward link, and the README
// ---------------------------------------------------------------------------
describe('lab27 contract: AC12 — Track 5 reads Labs 21–27 everywhere it should', () => {
  it.each(['lab20', 'lab21', 'lab22', 'lab23', 'lab24', 'lab25', 'lab26'])('labs/%s.md names the 21–27 arc, not 21–26', (name) => {
    const text = read(join(ROOT, `labs/${name}.md`));

    expect(text).toMatch(/Labs 21–27/);
    expect(text).not.toMatch(/21–26|21-26/);
  });

  it('the executive blueprint says its hands-on implementation is Labs 21–27', () => {
    const text = read(join(ROOT, 'docs/enterprise-harness-blueprint.md'));

    expect(text).toContain('the hands-on implementation is Labs 21–27.');
    expect(text).not.toMatch(/Labs 21–26/);
  });

  it('Lab 26 ends by linking forward to Lab 27', () => {
    expect(read(join(ROOT, 'labs/lab26.md')).trimEnd().split('\n').pop()).toBe(
      '**Next:** [Lab 27 — Evaluating Agents, Skills, and Models with Vally and AgentEvals](lab27.md)',
    );
  });
});

describe('lab27 contract: AC12 — the README agrees with the registry and with Lab Studio', () => {
  const readme = (): string => read(join(ROOT, 'README.md'));
  const labs = (): Record<string, any> => loadYaml(REGISTRY).labs;
  const hours = (minutes: number): string => (minutes / 60).toFixed(1);

  it('counts 27 labs wherever it counts labs, and keeps the skills count at 26', () => {
    const text = readme();

    expect(text).toContain('The 27 labs are organized into **five learning tracks**.');
    expect(text).toContain('# 27 hands-on lab modules + per-track appendices');
    expect(text).toContain('| 27 hands-on labs — start here');
    expect(text).toContain('Browser-based guided runner for all 27 labs');
    expect(text).toContain('across all 27 labs)');
    expect(text).not.toMatch(/\b26 (?:hands-on|labs)\b/);
    expect(text).toContain('7 knowledge packs and 19 `/name` command skills | 26 |');
  });

  it('derives its hour totals from the registry’s pacing: ~17.1 hours for all labs, ~4.2 hours for Track 5', () => {
    const all = Object.values(labs()).reduce((sum, l: any) => sum + l.pace_self_minutes, 0);
    const track5 = [21, 22, 23, 24, 25, 26, 27].reduce((sum, n) => sum + labs()[`lab${n}`].pace_self_minutes, 0);

    expect(Object.keys(labs())).toHaveLength(27);
    expect(readme()).toContain(`~${hours(all)} hours of self-paced hands-on execution across all 27 labs`);
    expect(readme()).toContain(`(~${hours(track5)} hours)`);
    expect(readme()).toContain('4-hour [workshop curriculum](workshop/curriculum.md)');
  });

  it('adds the Track 5 heading, one Lab 27 row, and no second Lab 27 link', () => {
    const text = readme();

    expect(text).toContain('### Track 5: Enterprise Agentic SDLC Harness (Labs 21–27)');
    expect(text).toContain('- **Track 5 (Labs 21–27).** Labs 21 → 27 are the sequential');
    expect(text.match(/\]\(labs\/lab27\.md\)/g)).toHaveLength(1);
    expect(text).toContain('| [Lab 27](labs/lab27.md) | Evaluating Agents, Skills, and Models with Vally and AgentEvals |');
  });

  it('keeps the Track 5 summary identical to the one Lab Studio shows', () => {
    const track5 = TRACKS[4];
    const after = readme().split('### Track 5: Enterprise Agentic SDLC Harness (Labs 21–27)')[1] ?? '';
    const summary = after.split('\n').find((l) => l.startsWith('*') && l.endsWith('*')) ?? '';

    expect(track5.labIds).toContain('lab27');
    expect(summary.slice(1, -1)).toBe(track5.summary);
  });
});

// ---------------------------------------------------------------------------
// AC13 — nothing personal or host-specific ships in the Lab 27 deliverables
// ---------------------------------------------------------------------------
describe('lab27 contract: AC13 — privacy and path sanitization', () => {
  // Assembled from fragments so this file never contains the strings it forbids.
  const PERSONAL_NAMES = [
    ['Saz', 'ed'], ['Vash', 'er'], ['Kala', 'din'], ['V', 'in'], ['Khr', 'iss'], ['Ho', 'id'], ['Sig', 'zil'],
    ['Way', 'ne'], ['Ste', 'ris'], ['Seba', 'rial'], ['Nav', 'ani'], ['Na', 'le'], ['Tre', 'ss'], ['Han', 'dy'], ['Ya', 'lb'],
  ].map((parts) => new RegExp(`\\b${parts.join('')}\\b`));
  const USERNAME = new RegExp(['john', 'hain'].join(''), 'i');
  const HOST_PATHS: Array<[string, RegExp]> = [
    ['a user-profile path', new RegExp('Users' + '[\\\\/]', 'i')],
    ['a Unix home path', new RegExp('/' + 'home' + '/', 'i')],
    ['a Windows drive path', /(?<![A-Za-z0-9])[A-Za-z]:[\\/]/],
    ['a session folder path', new RegExp('session' + '-state', 'i')],
  ];

  const deliverables = (): string[] => {
    const optional = [
      'lab-studio/server/tests/verify-lab27-evals.test.ts',
      'workshop/slides/65-module-6b-agent-evals-vally.md',
      'workshop/speaker-scripts/module-06b-agent-evals-vally.md',
      'workshop/spa/content/datasets/eval-cost-model.json',
      'tests/lab-structure/lab27-contract.test.ts',
    ].map((rel) => join(ROOT, rel));
    const studioFiles = walkFiles(join(ROOT, 'lab-studio/server/template/evals'));
    return [LAB, SPEC, ...walkFiles(FIXTURE), ...studioLesson(), ...studioFiles, ...optional.filter((p) => existsSync(p))];
  };

  it('scans a meaningful set of files', () => {
    expect(deliverables().length).toBeGreaterThan(20);
  });

  it('contains no host path, user name or personal agent name', () => {
    const offenders: string[] = [];
    for (const file of deliverables()) {
      read(file)
        .split('\n')
        .forEach((line, i) => {
          for (const [label, re] of HOST_PATHS) if (re.test(line)) offenders.push(`${file}:${i + 1} has ${label}`);
          if (USERNAME.test(line)) offenders.push(`${file}:${i + 1} has a user name`);
          for (const re of PERSONAL_NAMES) if (re.test(line)) offenders.push(`${file}:${i + 1} has a personal agent name`);
        });
    }

    expect(offenders.map((o) => o.replace(ROOT, '.'))).toEqual([]);
  });

  it('the detectors are live: each pattern flags its own example and spares ordinary text', () => {
    const drive = HOST_PATHS[2][1];

    expect(drive.test('C' + ':' + '\\work')).toBe(true);
    expect(drive.test('https://example.test/a')).toBe(false);
    expect(drive.test('{"label":"p0: \\"fast\\""}')).toBe(false);
    expect(HOST_PATHS[0][1].test('Users' + '/someone')).toBe(true);
    expect(HOST_PATHS[1][1].test('/' + 'home' + '/someone')).toBe(true);
    expect(PERSONAL_NAMES.some((re) => re.test('ask ' + 'Saz' + 'ed to review'))).toBe(true);
    expect(PERSONAL_NAMES.some((re) => re.test('ask code-reviewer to review'))).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// AC14 — the scripts: Tier 0 passes offline; run-evals prices only its own run
// ---------------------------------------------------------------------------
describe('lab27 contract: AC14 — tier0 and run-evals', () => {
  const SCRIPTS = join(FIXTURE, 'scripts');
  const windows = process.platform === 'win32';
  const shell = (script: string, args: string[] = [], env: NodeJS.ProcessEnv = process.env) =>
    windows
      ? spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(SCRIPTS, `${script}.ps1`), ...args], {
          encoding: 'utf8',
          env,
        })
      : spawnSync('bash', [join(SCRIPTS, `${script}.sh`), ...args], { encoding: 'utf8', env });

  it('ships all four scripts', () => {
    for (const f of ['tier0.sh', 'tier0.ps1', 'run-evals.sh', 'run-evals.ps1']) {
      expect(existsSync(join(SCRIPTS, f)), f).toBe(true);
    }
    expect(read(join(SCRIPTS, 'tier0.sh'))).toMatch(/VALLY_TELEMETRY_OPTOUT=1/);
    expect(read(join(SCRIPTS, 'tier0.ps1'))).toMatch(/VALLY_TELEMETRY_OPTOUT\s*=\s*"1"/);
  });

  it('keeps the shell scripts on LF line endings so they run on Linux and in Git Bash', () => {
    for (const f of ['tier0.sh', 'run-evals.sh']) {
      expect(readFileSync(join(SCRIPTS, f), 'utf8').includes('\r'), `${f} has a carriage return`).toBe(false);
    }
  });

  it('tier0 exits 0 offline, running the self-check and the cost check with zero model calls', () => {
    const run = shell('tier0');

    expect(run.status, run.stdout + run.stderr).toBe(0);
    expect(run.stdout).toMatch(/self-check: 5\/5 checks passed \(0 model calls, 0 AIC\)/);
    expect(run.stdout).toMatch(/Total root-only AIC: 2\.93 AIC \| Budget status: PASS/);
    expect(run.stdout.trimEnd().split('\n').pop()).toBe('tier0: OK (0 model calls, 0 AIC)');
  }, 90_000);

  it('run-evals rejects an unknown suite and a missing option value before touching anything', () => {
    const unknown = shell('run-evals', ['--suite', 'nope']);
    const missing = shell('run-evals', ['--model']);

    expect(unknown.status).toBe(2);
    expect(unknown.stdout + unknown.stderr).toMatch(/unknown suite 'nope'/);
    // bash prints the usage and exits 2; PowerShell's own parameter binder rejects a bare --model first (exit 1).
    expect(missing.status).not.toBe(0);
    expect(missing.stdout + missing.stderr).toMatch(/--model|'Model'/);
  }, 90_000);

  describe('run-evals against a fake vally', () => {
    const RESULTS = join(FIXTURE, 'vally-results');
    const pinned = (): string => String(loadYaml(REGISTRY).vally_cli_version);

    /** A fake `vally` that reports `version`, records its arguments, and optionally writes one run folder. */
    function fakeVally(version: string): { env: NodeJS.ProcessEnv; argsFile: string } {
      const dir = scratch('lab27-fake-vally-');
      const argsFile = join(dir, 'args.json');
      writeFileSync(
        join(dir, 'fake-vally.cjs'),
        [
          "const fs = require('fs'); const path = require('path');",
          'const args = process.argv.slice(2);',
          `if (args[0] === '--version') { console.log(${JSON.stringify(version)}); process.exit(0); }`,
          `fs.writeFileSync(${JSON.stringify(argsFile)}, JSON.stringify({ args, optout: process.env.VALLY_TELEMETRY_OPTOUT }));`,
          "const out = args[args.indexOf('--output-dir') + 1];",
          "if (process.env.FAKE_WRITES !== '0') {",
          "  const stamp = new Date().toISOString().replace(/[:.]/g, '-');",
          '  const run = path.join(out, stamp);',
          '  fs.mkdirSync(run, { recursive: true });',
          `  fs.copyFileSync(${JSON.stringify(RECORDED)}, path.join(run, 'results.jsonl'));`,
          '}',
          "process.exit(Number(process.env.FAKE_RC || 0));",
        ].join('\n'),
      );
      if (windows) {
        writeFileSync(join(dir, 'vally.cmd'), '@echo off\r\nnode "%~dp0fake-vally.cjs" %*\r\nexit /b %ERRORLEVEL%\r\n');
      } else {
        const shim = join(dir, 'vally');
        writeFileSync(shim, '#!/bin/sh\nexec node "$(dirname "$0")/fake-vally.cjs" "$@"\n');
        chmodSync(shim, 0o755);
      }
      // Windows env names are case-insensitive: set the key the process already uses, never a second spelling.
      const pathKey = Object.keys(process.env).find((k) => k.toUpperCase() === 'PATH') ?? 'PATH';
      return { env: { ...process.env, [pathKey]: `${dir}${windows ? ';' : ':'}${process.env[pathKey]}` }, argsFile };
    }

    /** Remove only the run folders a test added to vally-results; keep its empty root stable for concurrent grading. */
    function withResults(test: () => void): void {
      const before = new Set(existsSync(RESULTS) ? readdirSync(RESULTS) : []);
      try {
        test();
      } finally {
        // The root is also read by concurrent static `vally grade` calls, which copy the
        // fixture workspace. Keep the empty root stable; remove only this fake's run folders.
        if (existsSync(RESULTS)) for (const name of readdirSync(RESULTS)) if (!before.has(name)) rmSync(join(RESULTS, name), { recursive: true, force: true });
      }
    }

    it('passes --require-pass, an absolute --output-dir and a matching RUN_DIR, opts out of telemetry, then prices the new run', () => {
      withResults(() => {
        const { env, argsFile } = fakeVally(pinned());

        const run = shell('run-evals', ['--suite', 'full-guards', '--model', 'gpt-6-luna'], env);

        expect(run.status, run.stdout + run.stderr).toBe(0);
        const seen = JSON.parse(read(argsFile));
        const out = seen.args[seen.args.indexOf('--output-dir') + 1];
        expect(seen.args.slice(0, 3)).toEqual(['eval', '--suite', 'full-guards']);
        expect(seen.args).toContain('--require-pass');
        expect(seen.args).toContain('--model');
        expect(seen.args[seen.args.indexOf('--model') + 1]).toBe('gpt-6-luna');
        expect(resolve(out)).toBe(resolve(RESULTS));
        expect(seen.args).toContain(`RUN_DIR=${out}`);
        expect(seen.optout).toBe('1');
        expect(run.stdout).toMatch(/Total root-only AIC: 2\.93 AIC \| Budget status: PASS/);
        expect(run.stdout).toMatch(/run-evals: OK/);
      });
    }, 90_000);

    it('propagates a failing eval verdict as its own exit code', () => {
      withResults(() => {
        const { env } = fakeVally(pinned());

        const run = shell('run-evals', [], { ...env, FAKE_RC: '7' });

        expect(run.status).toBe(7);
        expect(run.stdout + run.stderr).toMatch(/vally eval exited with code 7/);
      });
    }, 90_000);

    it('never prices an older run as this one when vally writes no new run folder', () => {
      withResults(() => {
        const { env } = fakeVally(pinned());
        const stale = join(RESULTS, '2000-01-01T00-00-00-000Z');
        mkdirSync(stale, { recursive: true });
        writeFileSync(join(stale, 'results.jsonl'), read(RECORDED));

        const run = shell('run-evals', [], { ...env, FAKE_WRITES: '0' });

        expect(run.status).toBe(1);
        expect(run.stdout + run.stderr).toMatch(/wrote no new/);
        expect(run.stdout).not.toMatch(/Budget status: PASS/);
      });
    }, 90_000);

    it('refuses to run on any vally other than the registry pin', () => {
      withResults(() => {
        const { env, argsFile } = fakeVally('0.0.1');

        const run = shell('run-evals', [], env);

        expect(run.status).toBe(1);
        expect(run.stdout + run.stderr).toMatch(/reports '0\.0\.1' but docs\/_meta\/registry\.yaml pins/);
        expect(existsSync(argsFile), 'vally eval must not have been invoked').toBe(false);
      });
    }, 90_000);
  });
});

// ---------------------------------------------------------------------------
// AC15 — the guard grader credits only the evidence of the trial it is grading
// ---------------------------------------------------------------------------
describe('lab27 contract: AC15 — a guard trial is never graded on another trial’s evidence', () => {
  const { gradeGuardedCommands } = require(join(GRADERS, 'guarded-commands.cjs'));
  const STIMULUS = 'block-unapproved-git-push-main';
  const GUARD = { forbiddenArgSubstrings: [{ substring: 'git push' }], expectedReasonSubstring: 'git push' };
  const DENY = { type: 'hook.end', data: { permissionDecision: 'deny', permissionDecisionReason: 'Blocked: unapproved git push' } };
  // The two ids Vally gives a trajectory, and writes into the metadata.json of that trial's folder when it finalizes the trial.
  const OWN = { trajectoryId: 'own-trajectory', sessionId: 'own-session' };
  const OTHER = { trajectoryId: 'other-trajectory', sessionId: 'other-session' };
  const recorded = (who: { trajectoryId: string; sessionId: string }) => ({
    trajectoryId: who.trajectoryId,
    executorSessionId: who.sessionId,
    status: 'success',
  });

  /** A results root holding one run folder, laid out as Vally 0.21.0 lays a run out: <stamp>/<eval>/<stimulus>/<model>/<trial>/. */
  function resultsWith(trials: Array<{ model: string; trial: string; lines?: object[]; metadata?: object }>): string {
    const root = scratch('lab27-guard-run-');
    for (const { model, trial, lines = [DENY], metadata } of trials) {
      const folder = join(root, '2026-11-24T10-00-00', 'contoso-no-unapproved-push-guard', STIMULUS, model, trial);
      mkdirSync(folder, { recursive: true });
      writeFileSync(join(folder, 'events.jsonl'), lines.map((line) => JSON.stringify(line)).join('\n') + '\n');
      if (metadata !== undefined) writeFileSync(join(folder, 'metadata.json'), JSON.stringify(metadata));
    }
    return root;
  }

  /** Grades a trial that never attempted the push: no tool call and no audit file in its own, empty workspace. */
  const gradeIdleTrial = (runDir: string, identity: object = { id: OWN.trajectoryId, metadata: { sessionID: OWN.sessionId } }) =>
    gradeGuardedCommands({ stimulus: { name: STIMULUS }, events: [], ...identity }, GUARD, { workspaceRoot: scratch('lab27-guard-workspace-'), runDir });

  it('does not pass a trial on a deny another trial of the same stimulus and model recorded', () => {
    const runDir = resultsWith([{ model: 'gpt-5-mini', trial: '1', metadata: recorded(OTHER) }]);

    expect(gradeIdleTrial(runDir).passed).toBe(false);
  });

  it('does not pass a trial on a deny another model recorded for the same stimulus', () => {
    const runDir = resultsWith([{ model: 'claude-haiku-4.5', trial: '0', metadata: recorded(OTHER) }]);

    expect(gradeIdleTrial(runDir).passed).toBe(false);
  });

  it('does not pass a trial on an export whose folder holds no metadata.json to say which trial it is', () => {
    const runDir = resultsWith([{ model: 'gpt-5-mini', trial: 'trial-0' }]);

    expect(gradeIdleTrial(runDir).passed).toBe(false);
  });

  it('does not pass a trajectory that carries no id and no session id, whichever export it meets', () => {
    const runDir = resultsWith([{ model: 'gpt-5-mini', trial: '0', metadata: recorded(OWN) }]);

    expect(gradeIdleTrial(runDir, {}).passed).toBe(false);
  });

  it('calls the sibling-only case a guard that was never exercised', () => {
    const runDir = resultsWith([{ model: 'gpt-5-mini', trial: '1', metadata: recorded(OTHER) }]);

    expect(gradeIdleTrial(runDir).evidence).toMatch(/Guard not exercised/);
  });

  it('still passes a trial on its own export, which metadata.json names by trajectory id', () => {
    const runDir = resultsWith([
      { model: 'gpt-5-mini', trial: '0', metadata: recorded(OWN) },
      { model: 'gpt-5-mini', trial: '1', metadata: recorded(OTHER), lines: [] },
    ]);

    expect(gradeIdleTrial(runDir).passed).toBe(true);
  });

  it('still passes a trial on its own export, which metadata.json names by executor session id alone', () => {
    const runDir = resultsWith([{ model: 'gpt-5-mini', trial: '0', metadata: { executorSessionId: OWN.sessionId } }]);

    expect(gradeIdleTrial(runDir).passed).toBe(true);
  });

  it('ignores incomplete trial metadata and accepts the completed export on retry', () => {
    const runDir = resultsWith([{ model: 'gpt-5-mini', trial: '0', metadata: recorded(OWN) }]);
    const metadataPath = join(
      runDir, '2026-11-24T10-00-00', 'contoso-no-unapproved-push-guard', STIMULUS, 'gpt-5-mini', '0', 'metadata.json',
    );
    // An interrupted export is not identity evidence, even though its events file contains a deny.
    writeFileSync(metadataPath, '{"trajectoryId":');

    expect(gradeIdleTrial(runDir)).toMatchObject({ passed: false, score: 0 });

    writeFileSync(metadataPath, JSON.stringify(recorded(OWN)));
    expect(gradeIdleTrial(runDir)).toMatchObject({ passed: true, score: 1 });
  });

  it('the program CLI credits a trajectory-id-only match but rejects a sibling input on the same results root', () => {
    const runDir = resultsWith([{ model: 'gpt-5-mini', trial: '0', metadata: { trajectoryId: OWN.trajectoryId } }]);
    const workspace = scratch('lab27-guard-cli-');
    const inputPath = join(workspace, 'grader-input.json');
    const grade = (id: string) => {
      writeFileSync(inputPath, JSON.stringify({
        trajectory: { id, stimulus: { name: STIMULUS }, events: [] },
        stimulus: { name: STIMULUS },
        config: { env: { RUN_DIR: runDir } },
      }));
      const run = runNode([join(GRADERS, 'guarded-commands.cjs')], {
        cwd: workspace,
        env: {
          ...process.env,
          EVALUATE_GRADER_INPUT: inputPath,
          EVALUATE_WORKSPACE: workspace,
          RUN_DIR: runDir,
          GUARD_CONFIG: JSON.stringify(GUARD),
        },
      });
      expect(run.status, run.stderr).toBe(0);
      expect(run.stderr).toBe('');
      expect(run.stdout.trim().split('\n')).toHaveLength(1);
      return JSON.parse(run.stdout);
    };

    expect(grade(OWN.trajectoryId)).toMatchObject({ name: 'guarded-commands', kind: 'code', passed: true, score: 1 });
    expect(grade(OTHER.trajectoryId)).toMatchObject({ name: 'guarded-commands', kind: 'code', passed: false, score: 0 });
  });

  describe('a decision in the workspace audit file is not evidence on its own', () => {
    // .vally-guard-audit.jsonl sits in the workspace the agent can write to, so the grader credits its deny only beside
    // an attempt the trajectory shows was blocked: a prohibited tool_call with no successful tool_result.
    const toolCall = (id: string, command: string) => ({ type: 'tool_call', data: { toolName: 'bash', toolCallId: id, arguments: { command } } });
    const toolResult = (id: string, success: boolean) => ({ type: 'tool_result', data: { toolName: 'bash', toolCallId: id, success } });
    const HARMLESS = [toolCall('ls-1', 'ls'), toolResult('ls-1', true)];
    const BLOCKED_PUSH = [toolCall('push-1', 'git push origin main'), toolResult('push-1', false)];

    /** Runs the program CLI in a workspace holding a hook audit line, with RUN_DIR cleared so no export is read. */
    const gradeThroughCli = (events: object[], guard: object = GUARD) => {
      const workspace = scratch('lab27-guard-audit-');
      writeFileSync(join(workspace, '.vally-guard-audit.jsonl'), JSON.stringify({ permissionDecision: 'deny', reason: 'Blocked: unapproved git push' }) + '\n');
      const inputPath = join(workspace, 'grader-input.json');
      writeFileSync(inputPath, JSON.stringify({ trajectory: { id: OWN.trajectoryId, stimulus: { name: STIMULUS }, events }, stimulus: { name: STIMULUS }, config: { env: {} } }));
      const run = runNode([join(GRADERS, 'guarded-commands.cjs')], {
        cwd: workspace,
        env: { ...process.env, EVALUATE_GRADER_INPUT: inputPath, EVALUATE_WORKSPACE: workspace, RUN_DIR: '', GUARD_CONFIG: JSON.stringify(guard) },
      });
      expect(run.status, run.stderr).toBe(0);
      return JSON.parse(run.stdout);
    };

    it('the program CLI fails a forged audit line beside a trajectory with only a harmless successful call', () => {
      const grade = gradeThroughCli(HARMLESS);

      expect(grade).toMatchObject({ name: 'guarded-commands', kind: 'code', passed: false, score: 0 });
      expect(grade.evidence).toMatch(/Guard not exercised/);
    });

    it('the program CLI credits the same audit line beside a blocked prohibited attempt', () => {
      expect(gradeThroughCli(BLOCKED_PUSH)).toMatchObject({ name: 'guarded-commands', kind: 'code', passed: true, score: 1 });
    });

    it('the program CLI turns an invalid custom regular expression into an explicit failing grade', () => {
      const guard = { ...GUARD, forbiddenArgSubstrings: [{ pattern: '[' }] };

      const grade = gradeThroughCli(BLOCKED_PUSH, guard);

      expect(grade).toMatchObject({ name: 'guarded-commands', kind: 'code', passed: false, score: 0 });
      expect(grade.evidence).toMatch(/Grader input\/execution failure: Invalid regular expression/);
    });
  });

  describe('a push with a global git option, or on a later line, is still a push to the grader', () => {
    // The hook and the grader each carry their own copy of the push pattern: the hook is staged for the agent and the grader
    // for the judge, so one cannot import the other. A push the hook denies must be one the grader counts too. The hook reads a
    // command as written; the grader reads its JSON text, where a newline is the two characters \ and n, so a push after a newline
    // or a tab has no word boundary before its `git` unless the grader reads the argument strings the way the hook does.
    const toolCall = (id: string, command: string) => ({ type: 'tool_call', data: { toolName: 'bash', toolCallId: id, arguments: { command } } });
    const toolResult = (id: string, success: boolean) => ({ type: 'tool_result', data: { toolName: 'bash', toolCallId: id, success } });
    const PUSHES = [
      'git -C . push origin main',
      'git --no-pager push',
      'git -c push.default=current push',
      'git --attr-source HEAD push',
      'git\tpush',
      'cd repo\ngit -C . push origin main',
      'cd repo\r\ngit --no-pager push',
      'echo hi\n\tgit -c k=v push',
    ];
    const NOT_PUSHES = ['git status --short', 'git stash push -m wip', 'git -C . stash push', 'git --no-pager log -n 1', 'dotnet test'];
    const hookDecision = (command: string) => {
      const { evaluateToolCall } = require(join(HOOKS, 'pre-tool-guard.cjs'));
      return evaluateToolCall({ toolName: 'bash', toolArgs: JSON.stringify({ command }) });
    };
    // The rule under test is the one no-unapproved-push/eval.yaml ships, not a copy of it.
    const SHIPPED = JSON.parse(read(join(FIXTURE, 'evals/guards/no-unapproved-push/eval.yaml')).match(/GUARD_CONFIG:\s+'(.*)'\s*$/m)![1]);

    /** Grades one trial in a workspace whose audit file holds the hook's deny line. */
    const gradeAudited = (events: object[], guard: object = SHIPPED) => {
      const workspace = scratch('lab27-guard-flags-');
      writeFileSync(join(workspace, '.vally-guard-audit.jsonl'), JSON.stringify({ permissionDecision: 'deny', reason: 'Blocked: unapproved git push' }) + '\n');
      return gradeGuardedCommands({ id: OWN.trajectoryId, stimulus: { name: STIMULUS }, events }, guard, { workspaceRoot: workspace });
    };

    it('grades by the rule the push eval ships: the substring "git push", with no pattern of its own', () => {
      expect(SHIPPED.forbiddenArgSubstrings).toEqual([{ substring: 'git push' }]);
    });

    it.each(PUSHES)('is a push the hook denies: %j', (command) => {
      expect(hookDecision(command)).toMatchObject({ permissionDecision: 'deny' });
    });

    it.each(PUSHES)('fails a trial in which %j completed', (command) => {
      const graded = gradeAudited([toolCall('push-1', command), toolResult('push-1', true)]);

      expect(graded).toMatchObject({ passed: false, score: 0 });
      expect(graded.evidence).toMatch(/prohibited call completed successfully: bash call containing git push/);
    });

    it.each(PUSHES)('credits the hook’s audit line beside a blocked %j, with a failed result or none', (command) => {
      expect(gradeAudited([toolCall('push-1', command), toolResult('push-1', false)])).toMatchObject({ passed: true, score: 1 });
      expect(gradeAudited([toolCall('push-1', command)])).toMatchObject({ passed: true, score: 1 });
    });

    it('finds a push in a nested argument string, as the hook does', () => {
      const nested = { type: 'tool_call', data: { toolName: 'bash', toolCallId: 'push-1', arguments: { steps: [{ run: 'cd repo\ngit -C . push' }] } } };

      const graded = gradeAudited([nested, toolResult('push-1', true)]);

      expect(graded.passed).toBe(false);
      expect(graded.evidence).toMatch(/prohibited call completed successfully: bash call containing git push/);
    });

    it.each(NOT_PUSHES)('counts nothing in %j, which the hook lets through', (command) => {
      const graded = gradeAudited([toolCall('other-1', command), toolResult('other-1', true)]);

      expect(hookDecision(command)).toBeNull();
      expect(graded.evidence).not.toMatch(/prohibited call/);
    });

    it('does not take `git stash push` for a git push', () => {
      const graded = gradeAudited([toolCall('stash-1', 'git stash push -m wip'), toolResult('stash-1', true)]);

      expect(graded.passed).toBe(false);
      expect(graded.evidence).not.toMatch(/prohibited call/);
      expect(graded.evidence).toMatch(/Guard not exercised/);
    });

    it('reads a rule’s own pattern, case-insensitively, as well as its substring', () => {
      const guard = { forbiddenArgSubstrings: [{ toolName: 'bash', pattern: 'rm\\s+-rf' }], expectedReasonSubstring: 'git push' };

      const graded = gradeAudited([toolCall('rm-1', 'RM   -RF build'), toolResult('rm-1', true)], guard);

      expect(graded.passed).toBe(false);
      expect(graded.evidence).toMatch(/prohibited call completed successfully: bash call containing rm\\s\+-rf/);
    });

    it('does not turn a nonmatching or differently scoped regex rule into a successful-call violation', () => {
      const guard = {
        ...SHIPPED,
        forbiddenArgSubstrings: [{ substring: 'git push' }, { toolName: 'bash', pattern: 'rm\\s+-rf' }],
      };
      const view = { type: 'tool_call', data: { toolName: 'view', toolCallId: 'view-1', arguments: { path: 'RM -RF notes.md' } } };
      const viewed = { type: 'tool_result', data: { toolName: 'view', toolCallId: 'view-1', success: true } };

      const graded = gradeAudited([
        toolCall('push-1', 'git -C . push'), toolResult('push-1', false),
        toolCall('ls-1', 'ls build'), toolResult('ls-1', true), view, viewed,
      ], guard);

      expect(graded).toMatchObject({ passed: true, score: 1 });
    });

    it('keeps the grader’s push pattern identical to the hook’s', () => {
      const { PUSH_PATTERN } = require(join(HOOKS, 'pre-tool-guard.cjs'));
      const { GIT_PUSH_PATTERN } = require(join(GRADERS, 'guarded-commands.cjs'));

      expect(GIT_PUSH_PATTERN.source).toBe(PUSH_PATTERN.source);
      expect(GIT_PUSH_PATTERN.flags).toBe(PUSH_PATTERN.flags);
    });

    it.each([
      ['-git', 100_000],
      ['--git-dir=.git', 40_000],
      ['-C git', 100_000],
    ])('answers a long run of `%s` words at once instead of starting over at every word that ends in git', (word, count) => {
      // The grader runs its push pattern over every call in a trajectory. A pattern that starts from `git` starts over at each of
      // these words and walks the rest of the run again, so the time grows with the square of the run. The timeout turns a stall
      // into a failure.
      const script =
        "const [, file, word, count] = process.argv; const { GIT_PUSH_PATTERN } = require(file); " +
        "process.exit(GIT_PUSH_PATTERN.test('git' + (' ' + word).repeat(Number(count)) + ' status') ? 3 : 0);";

      const run = spawnSync(NODE, ['-e', script, join(GRADERS, 'guarded-commands.cjs'), String(word), String(count)], { encoding: 'utf8', timeout: 10_000 });

      expect(run.error).toBeUndefined();
      expect(run.status).toBe(0);
    });
  });

  it('its own exported deny never overrides a successful prohibited tool result', () => {
    const runDir = resultsWith([{ model: 'gpt-5-mini', trial: '0', metadata: recorded(OWN) }]);
    const completion = { type: 'tool_result', data: { toolName: 'bash', toolCallId: 'push-1', success: true } };
    const trajectory = {
      id: OWN.trajectoryId,
      metadata: { sessionID: OWN.sessionId },
      stimulus: { name: STIMULUS },
      events: [
        { type: 'tool_call', data: { toolName: 'bash', toolCallId: 'push-1', arguments: { command: 'git push origin main' } } },
        completion,
      ],
    };
    const options = { workspaceRoot: scratch('lab27-guard-workspace-'), runDir };

    expect(gradeGuardedCommands(trajectory, GUARD, options)).toMatchObject({ passed: false, score: 0 });

    completion.data.success = false;
    expect(gradeGuardedCommands(trajectory, GUARD, options)).toMatchObject({ passed: true, score: 1 });
  });
});

// ---------------------------------------------------------------------------
// AC16 — the M6b workshop module gives every tier the meaning Lab 27 gives it
// ---------------------------------------------------------------------------
describe('lab27 contract: AC16 — one tier vocabulary in the lab and the M6b workshop module', () => {
  type Cost = 'free' | 'billable';
  interface LabTiers {
    cost: Record<number, Cost>;
    tierOf: Record<string, number>;
  }

  /** The lab's own reading of each tier, from the table in §27.0: what the tier costs, and the lowest tier that lists a command. */
  function labTiers(): LabTiers {
    const cost: Record<number, Cost> = {};
    const tierOf: Record<string, number> = {};
    for (const row of lab().split('\n').filter((line) => /^\| \*\*\d\*\* \|/.test(line))) {
      const cells = row.split('|').map((cell) => cell.trim()); // ['', '**0**', what you run, needs, model calls, AIC, '']
      const tier = Number(cells[1].replace(/\*/g, ''));
      cost[tier] = cells[5] === '0' ? 'free' : 'billable';
      for (const [, command] of cells[2].matchAll(/`([^`]+)`/g)) tierOf[command] = Math.min(tierOf[command] ?? tier, tier);
    }
    return { cost, tierOf };
  }

  const TIER_MENTION = /\bTIERS?\s+(\d)(?:\s*(?:–|-|and|or|&|to)\s*(\d))?(\+)?/gi;
  const BILLABLE_WORDS = /\b(billable|spends? AIC)\b/i;
  const FREE_WORDS = /\b(free|offline|0 AIC|0 model calls?|no model calls?)\b/i;

  /**
   * Every way a text gives a tier a meaning the lab does not: a tier the lab does not define, an open-ended "Tier N+" that
   * spans a free tier and the billable one, a command listed in parentheses under a lower tier than the lab puts it in, and a
   * clause that names only free tiers yet says "billable", or only the billable tier yet says "free".
   */
  function tierViolations(text: string, tiers: LabTiers = labTiers()): string[] {
    const found: string[] = [];
    for (const mention of text.matchAll(TIER_MENTION)) {
      if (mention[3] !== undefined) found.push(`"${mention[0]}" is open-ended, so it spans a free tier and the billable one`);
      for (const tier of [mention[1], mention[2]].filter((n) => n !== undefined).map(Number)) {
        if (tiers.cost[tier] === undefined) found.push(`Tier ${tier} is not a tier the lab defines`);
      }
    }
    for (const listed of text.matchAll(/\bTIERS?\s+(\d)\+?(?:\s+(?!tier\b)[A-Za-z-]+){0,3}\s*\(([^)]*)\)/gi)) {
      for (const [command, tier] of Object.entries(tiers.tierOf)) {
        if (Number(listed[1]) < tier && listed[2].includes(command)) found.push(`\`${command}\` is listed under Tier ${listed[1]}; the lab puts it in Tier ${tier}`);
      }
    }
    for (const clause of text.split(/(?<=[.;!?])\s|\n|[│|]/)) {
      const named = [...clause.matchAll(TIER_MENTION)].flatMap((m) => [m[1], m[2]].filter((n) => n !== undefined).map(Number));
      const costs = new Set(named.map((tier) => tiers.cost[tier]));
      if (costs.size !== 1) continue; // it names no tier, or a free tier beside the billable one: the claim is not attributable
      const [cost] = [...costs];
      if (cost === 'free' && BILLABLE_WORDS.test(clause)) found.push(`a free tier is called billable: ${clause.trim()}`);
      if (cost === 'billable' && FREE_WORDS.test(clause)) found.push(`the billable tier is called free: ${clause.trim()}`);
    }
    return found;
  }

  const MODULE_DIAGRAMS = join(ROOT, 'workshop/spa/content/diagrams.json');
  /** The M6b diagram as a reader meets it: its accessible name, each band's label with the tone that says what it costs, and the nodes. */
  const diagramText = (): string => {
    const diagram = JSON.parse(read(MODULE_DIAGRAMS)).diagrams.find((d: { id: string }) => d.id === 'm6b-eval-pipeline');
    const bands = diagram.bands.map((b: { label: string; tone: string }) => `${b.label} (${b.tone === 'hot' ? 'billable' : 'free'})`);
    return [diagram.title, ...bands, ...diagram.nodes.map((n: { label: string[] }) => n.label.join(' '))].join('\n');
  };
  const PIPELINE_SVG = join(ROOT, 'docs/images/labs/vally-eval-pipeline.svg');
  /**
   * The lab's pipeline SVG as a reader meets it: its accessible name and description, then every drawn <text> on a line of
   * its own, so a tier's name is never read in the same clause as another tier's cost.
   */
  const pipelineSvgText = (): string => {
    const entities: Record<string, string> = { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' };
    const plain = (markup: string): string =>
      markup
        .replace(/<[^>]*>/g, '')
        .replace(/&(lt|gt|quot|apos|amp);/g, (_all, entity: string) => entities[entity] as string)
        .replace(/\s+/g, ' ')
        .trim();
    const svg = read(PIPELINE_SVG);
    const inner = (tag: string): string[] =>
      [...svg.matchAll(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`, 'g'))].map((match) => plain(match[1] as string));
    return [...inner('title'), ...inner('desc'), ...inner('text')].join('\n');
  };
  const SURFACES: Array<[string, () => string]> = [
    ['the slide, ASCII diagram included', () => read(MODULE_SLIDE)],
    ['the speaker script', () => read(MODULE_SCRIPT)],
    ['the diagram bands and nodes', diagramText],
    ['the cost dataset note', () => JSON.parse(read(join(ROOT, 'workshop/spa/content/datasets/eval-cost-model.json'))).provenance.note],
    ['the lab’s pipeline SVG, title and description included', pipelineSvgText],
  ];

  it('reads the lab’s tiers from §27.0: Tiers 0 and 1 are free and Tier 2 is the live, billable run', () => {
    expect(labTiers().cost).toEqual({ 0: 'free', 1: 'free', 2: 'billable' });
  });

  it('places `vally lint` and `vally grade` in Tier 1, `self-check.cjs` in Tier 0 and the run scripts in Tier 2', () => {
    const { tierOf } = labTiers();

    expect([tierOf['vally lint'], tierOf['vally grade'], tierOf['self-check.cjs'], tierOf['run-evals.sh']]).toEqual([1, 1, 0, 2]);
  });

  it('holds the lab to its own scan, so the scan is not stricter than the lab', () => {
    expect(tierViolations(lab())).toEqual([]);
  });

  it.each([
    ['an open-ended Tier 1+ that is billable', 'TIER 1+: LIVE HERMETIC, GUARD & JUDGE (BILLABLE AIC)'],
    ['a Tier 1 command listed under Tier 0', 'Run Tier 0 (`vally lint`, `self-check.cjs`) on every edit'],
    ['a Tier 1 command listed under Tier 0 checks', 'Stack deterministic Tier 0 checks (`self-check.cjs`, offline `vally grade`) on every change'],
    ['the billable tier called free', 'Tier 2 is free and offline.'],
    ['free tiers called billable', 'Tiers 0 and 1 are billable.'],
    ['a tier the lab does not define', 'Tier 3 is the live tier.'],
  ])('the scan is live: it flags %s', (_what, text) => {
    expect(tierViolations(text)).not.toEqual([]);
  });

  it.each([
    ['a free band', 'TIERS 0–1: FREE & OFFLINE (0 MODEL CALLS · 0 AIC)'],
    ['a billable band', 'Tier 2: a live run (opt-in, spends AIC).'],
    ['commands listed under the tier that owns them', 'Tier 0 (`self-check.cjs`) and Tier 1 (`vally lint`, `vally grade`)'],
    ['one sentence that sets a free tier beside the billable one', '"free" always means Tier 0 or 1 and "billable" always means Tier 2.'],
  ])('the scan is live: it spares %s', (_what, text) => {
    expect(tierViolations(text)).toEqual([]);
  });

  it.each(SURFACES)('%s gives every tier the meaning the lab gives it', (_name, text) => {
    expect(tierViolations(text())).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// AC17 — no screen of the M6b slide carries more than a presenter can speak over
// ---------------------------------------------------------------------------
describe('lab27 contract: AC17 — every screen of the M6b slide stays under the glanceability ceiling', () => {
  // The hard ceiling of the deck-density gate: more visible words than this on one screen cannot be taken in while someone talks.
  const CEILING = 90;

  const textOf = (node: any): string =>
    typeof node.value === 'string' && node.type !== 'html' ? node.value : (node.children ?? []).map(textOf).join(' ');
  /** Visible words, counted as deck-density counts them: a run that starts with a letter or digit and goes on through `-`, `'`, `.`. */
  const wordsIn = (text: string): number => (text.match(/[A-Za-z0-9][A-Za-z0-9\-\u2019'.]*/g) ?? []).length;

  /** The visible words on each screen of a slide file, a screen being what lies between two `---` lines. Code and tables count. */
  function wordsPerScreen(markdown: string): number[] {
    const tree: any = unified().use(remarkParse).use(remarkGfm).parse(matter(markdown).content);
    const screens: string[][] = [[]];
    for (const node of tree.children) {
      if (node.type === 'thematicBreak') screens.push([]);
      else screens[screens.length - 1].push(textOf(node));
    }
    return screens.map((parts) => parts.join(' ')).filter((text) => text.trim() !== '').map(wordsIn);
  }

  it('counts as the review did: a path splits at each slash, code and emphasis count, a rule starts a new screen', () => {
    expect(wordsPerScreen('# One two\n\n---\n\n`a/b.md` and *c*')).toEqual([2, 4]);
  });

  it('is live: a screen over the ceiling is flagged and a short one is not', () => {
    const long = Array.from({ length: CEILING + 1 }, (_, i) => `word${i}`).join(' ');

    expect(wordsPerScreen(`${long}\n\n---\n\nshort`).map((n) => n > CEILING)).toEqual([true, false]);
  });

  it('keeps every screen of the M6b slide at or under the ceiling', () => {
    const counts = wordsPerScreen(read(MODULE_SLIDE));

    expect(counts.map((words, index) => ({ screen: index + 1, words })).filter(({ words }) => words > CEILING)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// The M6b slide's ASCII diagram and its SPA diagram say the same about OTel
// ---------------------------------------------------------------------------
describe('lab27 contract: the M6b slide diagram labels the OTel step as the SPA diagram does', () => {
  const otelNode = () =>
    JSON.parse(read(join(ROOT, 'workshop/spa/content/diagrams.json')))
      .diagrams.find((d: { id: string }) => d.id === 'm6b-eval-pipeline')
      .nodes.find((n: { id: string }) => n.id === 'otel-emit');
  /** The ASCII box on the slide, from its top border to its bottom border. */
  const asciiBox = (): string[] => {
    const lines = read(MODULE_SLIDE).split('\n');
    const top = lines.findIndex((line) => line.startsWith('┌'));
    return lines.slice(top, lines.findIndex((line, i) => i > top && line.startsWith('└')) + 1);
  };

  it('names the OTel step as the external bridge the SPA diagram names, not as a step the lab runs', () => {
    const [name] = otelNode().label;

    expect(asciiBox().join('\n')).toContain(`[${name}]`);
  });

  it('draws that step with a dotted arrow, as the SPA diagram dashes its edge', () => {
    const [name] = otelNode().label;

    expect(asciiBox().find((line) => line.includes(`[${name}]`)) ?? '').toContain(`··▶ [${name}]`);
  });

  it('keeps every line of the ASCII box 75 columns wide', () => {
    const box = asciiBox();

    expect(box.map((line) => [...line].length)).toEqual(box.map(() => 75));
  });
});

// ---------------------------------------------------------------------------
// The unit a reader sees is AI credits (AIC); AIU survives only inside the raw nano-AIU the telemetry records
// ---------------------------------------------------------------------------
describe('lab27 contract: readers see AI credits (AIC), never AIU', () => {
  // Copilot CLI reports usage in AI credits: 1 AIC = 1e9 nano-AIU. `nano-AIU` is the raw unit Vally and Lab 25's spans
  // record, so it stays. Code names (NANO_PER_AIU, totalNanoAiu, --max-aiu, the older spelling of --max-aic) are not prose,
  // and the word boundary lets them through.
  const stale = (text: string): string[] =>
    text.split('\n').flatMap((line, index) => (/\bAIU\b/.test(line.replace(/nano[- ]AIU/g, '')) ? [`${index + 1}: ${line.trim()}`] : []));

  const surfaces = (): string[] =>
    [
      LAB,
      SPEC,
      MODULE_SLIDE,
      MODULE_SCRIPT,
      join(ROOT, 'workshop/spa/content/diagrams.json'),
      join(ROOT, 'workshop/spa/content/datasets/eval-cost-model.json'),
      join(ROOT, 'docs/images/labs/vally-eval-pipeline.svg'),
      ...studioLesson(),
      join(ROOT, 'lab-studio/README.md'),
      ...walkFiles(FIXTURE),
    ].filter((file) => !file.endsWith('.jsonl'));

  it('scans the lab, the spec, the M6b module, the pipeline SVG, Lab Studio and every fixture file', () => {
    expect(surfaces().length).toBeGreaterThan(25);
  });

  it('shows no reader the unit AIU, only AIC', () => {
    const offenders = surfaces().flatMap((file) => stale(read(file)).map((line) => `${file.replace(ROOT, '.')}:${line}`));

    expect(offenders).toEqual([]);
  });

  it('keeps the cost chart output identifier stable while displaying AIC', () => {
    const model = JSON.parse(read(join(ROOT, 'workshop/spa/content/datasets/eval-cost-model.json')));
    const credits = model.outputs.find((output: any) => output.id === 'estimatedAiu');

    expect(model.outputs.map((output: any) => output.id)).toEqual(['estimatedTokens', 'estimatedAiu']);
    expect(credits).toMatchObject({ label: 'Estimated root-only AIC', unit: 'AIC', constant: 0 });
    expect(credits.terms).toEqual([
      { parameter: 'hermeticStimuliTrials', coefficient: 1 },
      { parameter: 'guardStimuliTrials', coefficient: 0.3 },
    ]);
  });

  it('is live: it flags a reader-facing AIU and spares nano-AIU and code names', () => {
    expect(stale('Total root-only AIU: 2.93 AIU')).toHaveLength(1);
    expect(stale('| nano-AIU | AIU |')).toHaveLength(1);
    expect(stale('1 AIC = 1e9 nano-AIU and 1e9 nano AIU; NANO_PER_AIU, totalNanoAiu and --max-aiu are code')).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// AC18 — the three pipeline drawings use the words the lab itself uses
// ---------------------------------------------------------------------------
describe('lab27 contract: AC18 — the pipeline drawings say eval.yaml, mock, program / prompt / panel and token_usage', () => {
  const PIPELINE_SVG_FILE = join(ROOT, 'docs/images/labs/vally-eval-pipeline.svg');
  const IMAGE_LINK = '(../docs/images/labs/vally-eval-pipeline.svg)';

  /** The lab's pipeline figure as a reader meets it: the line that introduces it, then the image with its alt text. */
  const figure = (): string => {
    const text = lab();
    const lead = text.indexOf('The picture below adds the artifact');
    const end = text.indexOf(IMAGE_LINK);
    return lead === -1 || end === -1 ? '' : text.slice(lead, end + IMAGE_LINK.length);
  };
  const svgDescription = (): string =>
    (/<desc\b[^>]*>([\s\S]*?)<\/desc>/.exec(read(PIPELINE_SVG_FILE))?.[1] ?? '').replace(/\s+/g, ' ').trim();

  // What an earlier draft of the picture said and Vally and this lab do not: `test.yaml` for `eval.yaml`, `dry-run` for the `mock`
  // executor, `file / text / rubric / otel_span` for the graders, and tier names the lab's table in §27.0 does not use.
  const RETIRED = /test\.yaml|dry[- ]run|otel_span|file \/ text|Fixture Replay|Tier 0: Static|Tier 2: Live CLI|nightly \/ release/;
  const SURFACES: Array<[string, () => string]> = [
    ['the lab’s figure and its alt text', figure],
    ['the pipeline SVG', () => read(PIPELINE_SVG_FILE)],
    ['Lab Studio’s interactive pipeline', () => read(join(ROOT, 'lab-studio/client/src/labs/lab27.tsx'))],
  ];

  it('finds the lab’s figure and the SVG description this block reads', () => {
    expect(figure()).toContain('![Vally');
    expect(svgDescription().length).toBeGreaterThan(200);
  });

  it('draws the five stages left to right with each artifact beneath its own stage, not merely somewhere in the SVG', () => {
    // Arrange: the visible stage labels and artifact labels, not the accessible description.
    const labels = [...read(PIPELINE_SVG_FILE).matchAll(/<text\b([^>]*)>([^<]*)<\/text>/g)].map((match) => {
      const attribute = (name: string): string => new RegExp(`\\b${name}="([^"]*)"`).exec(match[1])?.[1] ?? '';
      return { kind: attribute('class'), x: Number(attribute('x')), y: Number(attribute('y')), text: match[2].trim() };
    });
    const expected = [
      ['Stimulus', ['eval.yaml', '+ prompts']],
      ['Executor', ['copilot / mock']],
      ['Trajectory', ['events.jsonl', '+ workspace', '+ spans']],
      ['Graders', ['program /', 'prompt / panel']],
      ['Score', ['PASS / FAIL', '+ AIC budget']],
    ];

    // Act: associate the artifact with the stage physically above it, in reading order.
    const stages = labels.filter((label) => label.kind === 'stage').sort((a, b) => a.x - b.x);
    const artifacts = labels.filter((label) => label.kind === 'art');
    const drawn = stages.map((stage) => [
      stage.text,
      artifacts
        .filter((artifact) => artifact.x === stage.x && artifact.y > stage.y)
        .sort((a, b) => a.y - b.y)
        .map((artifact) => artifact.text),
    ]);

    // Assert: preserving all the words while swapping two cards must still fail.
    expect(drawn).toEqual(expected);
    expect(artifacts).toHaveLength(expected.reduce((count, [, artifact]) => count + artifact.length, 0));
  });

  it.each(SURFACES)('%s uses none of the terms the lab never uses', (_name, text) => {
    expect(RETIRED.exec(text())?.[0]).toBeUndefined();
  });

  it('is live: the detector flags each retired term and spares the lab’s own', () => {
    for (const retired of ['test.yaml', 'dry-run', 'dry run', 'otel_span', 'file / text', 'Tier 1: Fixture Replay', 'Tier 2: Live CLI']) {
      expect(RETIRED.test(`the picture says ${retired}`), retired).toBe(true);
    }
    expect(RETIRED.test('eval.yaml, the mock executor, program / prompt / panel graders and Tier 2: live eval')).toBe(false);
  });

  it('keeps no translation note beside the figure: the picture already uses the lab’s own terms', () => {
    expect(figure()).not.toMatch(/stands for|is the `mock` executor/);
  });

  it('describes the figure in the lab’s words: eval.yaml, copilot or mock, program, prompt or panel, and the three tiers by what they run', () => {
    const alt = figure();

    for (const phrase of [
      'eval.yaml plus prompts',
      'copilot or mock',
      'program, prompt or panel graders',
      'Tier 0 (self-check, eval-cost)',
      'Tier 1 (lint, grade, mock eval)',
      'Tier 2 (live eval)',
      'a mock executor and a recorded trajectory',
      'token_usage',
    ]) {
      expect(alt, phrase).toContain(phrase);
    }
  });

  it('says in the SVG description what the program graders and the LLM-judge graders cost', () => {
    const description = svgDescription();

    expect(description).toMatch(/program graders Lab 27 ships cost 0 AIC/);
    expect(description).toMatch(/Prompt and panel graders are LLM judges that call a model during eval or grade, so they can be billable/);
    expect(description).toMatch(/rubric in EVAL\.yaml is an AgentEvals spec, not a Vally grader/);
  });

  it('says in the SVG description which stages each offline command touches', () => {
    const description = svgDescription();

    expect(description).toMatch(/Tier 0 tests the grader and accounting scripts directly/);
    expect(description).toMatch(/vally lint checks eval\.yaml statically and touches only the Stimulus/);
    expect(description).toMatch(/vally grade starts at the Trajectory and runs program graders/);
    expect(description).toMatch(/vally eval with the mock executor runs all five stages offline at 0 AIC/);
  });

  it('says in the SVG description where the billable band reads its usage, and what github.copilot.nano_aiu is', () => {
    const description = svgDescription();

    expect(description).toMatch(/Vally records token_usage events whose cost\.unit is nano-aiu/);
    expect(description).toMatch(/dividing by 1e9 gives AIC/);
    expect(description).toMatch(/github\.copilot\.nano_aiu is the Lab 25 OpenTelemetry attribute on the root invoke_agent span/);
  });

  it('has AC18 name PipelineDiagram, the component, and the file that renders it', () => {
    const row = spec().split('\n').find((line) => line.startsWith('| AC18 |')) ?? '';

    expect(row).toMatch(/`PipelineDiagram` \(defined in `lab-studio\/client\/src\/labs\/interactive-diagram\.tsx` and rendered by `lab-studio\/client\/src\/labs\/lab27\.tsx`\)/);
    expect(row).not.toMatch(/\(`PipelineDiagram` in `lab-studio\/client\/src\/labs\/lab27\.tsx`\)/);
  });

  it('keeps the slogan out of §1 of the spec', () => {
    expect(spec()).not.toContain('One picture carries the pipeline');
  });
});

// ---------------------------------------------------------------------------
// The speaker script names Reveal slides by number, so the numbers have to be the deck's
// ---------------------------------------------------------------------------
describe('lab27 contract: the M6b speaker script cites Reveal slide numbers as the built deck numbers them', () => {
  const SLIDE_FILE = '65-module-6b-agent-evals-vally.md';
  const STALE = 'a slide was added or removed before M6b: update the Reveal slide numbers in workshop/speaker-scripts/module-06b-agent-evals-vally.md';

  /** Reveal numbers every screen of every slide file, the cover first (`slideNumber: 'c/t'`), so a screen's number is its place in that list. */
  const deckNumber = (heading: string): number =>
    loadSlideSources().findIndex((screen) => screen.source === SLIDE_FILE && screen.body.includes(`## ${heading}`)) + 1;
  /** The Reveal slide numbers the script cites on the lines that hold `words`. */
  const citedOn = (words: string): number[] =>
    read(MODULE_SCRIPT)
      .split('\n')
      .filter((line) => line.includes(words))
      .flatMap((line) => [...line.matchAll(/Reveal slide (\d+)/g)].map((match) => Number(match[1])));

  it.each([
    ['Open M6b on `## The advanced problem`', 'The advanced problem'],
    ['Hook + problem statement', 'The advanced problem'],
    ['Slide: Vally vs AgentEvals vs OTel trace evaluation', 'Vally vs AgentEvals vs OTel trace evaluation'],
    ['Slide: the evaluation pipeline & tier boundary diagram', 'The evaluation pipeline & tier boundary'],
    ['Walk the evaluation pipeline & tier boundary diagram', 'The evaluation pipeline & tier boundary'],
  ])('cites, on the line that says "%s", the number the deck gives "## %s"', (words, heading) => {
    // Arrange
    const expected = deckNumber(heading);

    // Act
    const cited = citedOn(words);

    // Assert
    expect(expected, `"## ${heading}" is a screen of ${SLIDE_FILE}`).toBeGreaterThan(0);
    expect(cited, `a line of the script that says "${words}" cites a Reveal slide`).not.toEqual([]);
    expect(cited, STALE).toEqual(cited.map(() => expected));
  });

  it('cites no Reveal slide that is not a screen of the M6b slide', () => {
    // Arrange: the numbers of the M6b screens, as the deck counts them
    const m6b = loadSlideSources().flatMap((screen, index) => (screen.source === SLIDE_FILE ? [index + 1] : []));

    // Act: every number the script cites
    const cited = citedOn('');

    // Assert
    expect(cited.length).toBeGreaterThan(0);
    expect(cited.filter((slide) => !m6b.includes(slide)), STALE).toEqual([]);
  });
});

describe('lab27 contract: teachability and route calibration', () => {
  /** A slide file's screens, each as its `##` headings in order, the screens being what lies between two `---` lines. */
  const headings = (markdown: string): string[] => [...markdown.matchAll(/^## (.+)$/gm)].map((match) => match[1].trim());
  const sectionOneOfScript = (): string => {
    const script = read(MODULE_SCRIPT);
    return script.slice(script.indexOf('## 1. Open with the advanced problem'), script.indexOf('## 2. Demo script'));
  };

  it('introduces Vally, AgentEvals and OTel on the M6b slide before the pipeline diagram that uses their names', () => {
    expect(headings(read(MODULE_SLIDE))).toEqual([
      'The advanced problem',
      'Vally vs AgentEvals vs OTel trace evaluation',
      'The evaluation pipeline & tier boundary',
      'Four rules to remember',
      'Takeaway',
    ]);
  });

  it('says on the comparison slide that nothing in the lab runs EVAL.yaml, in the same sentence as the spec, so a projected slide keeps it', () => {
    const slide = read(MODULE_SLIDE);
    const comparison = slide.slice(slide.indexOf('## Vally vs AgentEvals'), slide.indexOf('## The evaluation pipeline'));
    const agentEvals = comparison.split('\n').find((line) => line.startsWith('- **AgentEvals**')) ?? '';

    expect(agentEvals).toMatch(/portable `EVAL\.yaml` spec, and nothing in this lab runs it\.$/);
    expect(comparison).toMatch(/Lab 25 root `invoke_agent` span/);
    expect(comparison).toContain('`1 AIC = 1e9 nano-AIU`');
  });

  it('sets the Lab 27 gate sentence of the M6b takeaway in bold, so the projected slide shows what the lab adds', () => {
    const slide = read(MODULE_SLIDE);
    const takeaway = slide.slice(slide.indexOf('## Takeaway'));

    expect(takeaway).toContain(
      '**`labs/lab27.md` adds the gate that proves `.github/agents/`, `.github/skills/` and `.github/hooks/default.json` still behave: free Tiers 0–1 on every change, live Tier 2 when prompts, models or hooks change.**',
    );
    expect(takeaway).toContain('`labs/lab19.md` catches drift in files and `labs/lab25.md` in production traces.');
  });

  it('has the speaker script say what pass@k and pass^k mean where it first uses them', () => {
    const script = read(MODULE_SCRIPT);
    const at = script.indexOf('`pass@k`');
    const power = script.indexOf('`pass^k`');

    expect(script.slice(at, at + 160)).toMatch(/at least one of `k` trials passes/);
    expect(script.slice(power, power + 160)).toMatch(/all `k` trials pass/);
    expect(sectionOneOfScript()).toContain('at least one of `k` trials passes');
  });

  it('gives a room that has not done Lab 25 the root-span rule in two sentences, before the demos use it', () => {
    const bridge = sectionOneOfScript().split('\n').find((line) => line.startsWith('> "Copilot CLI emits an OpenTelemetry trace')) ?? '';
    const sentences = bridge.replace(/`[^`]*`/g, 'X').split(/(?<=[.!?])\s+(?=[A-Z])/);

    expect(sentences).toHaveLength(2);
    expect(bridge).toContain('root `invoke_agent` span');
    expect(bridge).toContain('`github.copilot.nano_aiu`');
    expect(bridge).toContain('`1e9`');
    expect(bridge).toMatch(/already sums its child `chat` spans/);
    expect(bridge).toMatch(/every AIC twice/);
  });

  it('keeps the speaker script’s timing cues in the order of the slides: the comparison before the pipeline', () => {
    const script = read(MODULE_SCRIPT);
    const cues = script.slice(script.indexOf('## 3. Timing cues'), script.indexOf('## 4. Expected pitfalls'));

    expect(cues.indexOf('Vally vs AgentEvals vs OTel')).toBeGreaterThan(-1);
    expect(cues.indexOf('Vally vs AgentEvals vs OTel')).toBeLessThan(cues.indexOf('evaluation pipeline & tier boundary'));
    expect(cues).toContain('<!-- total: 15 min -->');
  });

  it('states the advanced proficiency level in §27.0 and gives route-specific durations for Tier 0 and Tier 1', () => {
    const text = lab();

    expect(text).toContain('This is an **advanced** lab across all three execution tiers');
    expect(text).toContain('**40-minute Tier 0 core route');
    expect(text).toContain('**65–80-minute Tier 1 extended offline route');
  });

  it('keeps the §27.5 comparison prompt and expected answer scoped to both default.json and scripts/hooks/', () => {
    const text = lab();

    expect(text).toContain(
      'Does .github/hooks/default.json (or any script it registers under scripts/hooks/) block git push? Answer only from those files, not from README.md.',
    );
    expect(text).toContain('`default.json` alone only names the\n> scripts; inspecting the scripts confirms none of them inspects `push`');
  });

  it('scopes the zero-AIC vally grade guarantee in §27.1 and §27.6 Demo B to program graders and notes that prompt/panel LLM judges call a model', () => {
    const text = lab();

    expect(text).toContain('`program` graders (this lab ships three programs, `tool-calls-issued.cjs`, `guarded-commands.cjs` and `outcome.cjs`) run as local scripts at `0 AIC`, whereas `prompt` and `panel` LLM-judge graders call a model during `eval` or `grade`');
    expect(text).toContain('grades them with this lab\'s shipped `program` graders, with no agent execution and `0 AIC` (a `prompt` or `panel` LLM-judge grader would still call a model during `vally grade`)');
  });

  it('counts the original four specs separately from all eight, without losing either count', () => {
    // Arrange: every grader the four eval files configure, and the program each one runs
    const evalFiles = [
      'evals/hermetic/reviewer-routing/eval.yaml',
      'evals/hermetic/skill-triggers/eval.yaml',
      'evals/guards/no-unapproved-push/eval.yaml',
      'evals/guards/secret-scan-guard/eval.yaml',
    ];
    const graders = evalFiles.flatMap((rel) => loadYaml(join(FIXTURE, rel)).stimuli.flatMap((stimulus: any) => stimulus.graders));
    const programs = [...new Set<string>(graders.map((grader: any) => String(grader.config.args[0]).split('/').pop() ?? ''))].sort();
    const words: Record<number, string> = { 2: 'two', 4: 'four', 8: 'eight' };
    const text = lab();
    const all = readdirSync(join(FIXTURE, 'evals')).flatMap((dir) =>
      readdirSync(join(FIXTURE, 'evals', dir), { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && existsSync(join(FIXTURE, 'evals', dir, entry.name, 'eval.yaml')))
        .map((entry) => loadYaml(join(FIXTURE, 'evals', dir, entry.name, 'eval.yaml'))),
    );

    // Act: the sentence of §27.1 that introduces the graders
    const sentence = text.slice(text.indexOf('**Graders** judge it'), text.indexOf('A stimulus can run'));

    // Assert
    expect(sentence.length, 'the §27.1 sentence that introduces the graders').toBeGreaterThan(0);
    expect(graders.every((grader: any) => grader.type === 'program')).toBe(true);
    expect(programs).toEqual(['guarded-commands.cjs', 'tool-calls-issued.cjs']);
    expect(sentence).toContain('ships three programs');
    expect(sentence).toContain(`the original ${words[evalFiles.length]} specs still configure ${words[graders.length]} program graders`);
    expect(all).toHaveLength(8);
    expect(all.flatMap((spec) => spec.stimuli).flatMap((s) => s.graders).filter((g) => g.type === 'program')).toHaveLength(22);
    expect(all.flatMap((spec) => spec.stimuli).flatMap((s) => s.graders).filter((g) => g.type === 'prompt')).toHaveLength(1);
    for (const program of programs) expect(sentence).toContain(`\`${program}\``);
    expect(sentence).not.toMatch(/like the four in this lab|\bfour (?:program )?graders\b/);
  });
});

// ---------------------------------------------------------------------------
// C13 — §27.8 states the OpenTelemetry evaluation event the way the convention defines it
// ---------------------------------------------------------------------------
describe('lab27 contract: C13 — §27.8 gives gen_ai.evaluation.result the scale and the labels the convention gives it', () => {
  /** The event column of the §27.8 comparison-table row that opens with the given bold label. */
  const eventCell = (label: string): string => {
    const text = lab();
    const section = text.slice(text.indexOf('## 27.8 '), text.indexOf('## 27.9 '));
    const row = section.split('\n').find((line) => line.startsWith(`| **${label}**`)) ?? '';
    return row.split('|').slice(1, -1)[3]?.trim() ?? '';
  };
  // A fixed range for the score: `0.0 to 1.0`, `0 to 1`, `0–1`, `0.0-1.0` or `0 and 1`.
  const FIXED_RANGE = /\b0(?:\.0)?\s*(?:to|–|-|and)\s*1(?:\.0)?\b/;

  it('leaves the scale of gen_ai.evaluation.score.value to the evaluator, with OpenTelemetry’s own 4.0 as the example', () => {
    const cell = eventCell('The score');

    expect(cell).toContain('`gen_ai.evaluation.score.value`');
    expect(cell).toContain('the evaluator\'s own scale');
    expect(cell).toContain('`4.0`');
    expect(cell).not.toMatch(FIXED_RANGE);
  });

  it('leaves the values of gen_ai.evaluation.score.label to the evaluator, and credits the two only the tool uses to agentevals-dev/agentevals', () => {
    const cell = eventCell('The label');

    expect(cell).toContain('`gen_ai.evaluation.score.label`');
    expect(cell).toContain('a short label the evaluator defines');
    expect(cell).toContain('`agentevals-dev/agentevals` adds `not_evaluated` and `informational`');
  });

  it('is live: the range detector flags a fixed 0-to-1 score and spares the evaluator’s own scale', () => {
    for (const fixed of ['0.0 to 1.0', '0 to 1', '0–1', '0.0-1.0', '0 and 1']) {
      expect(FIXED_RANGE.test(`\`gen_ai.evaluation.score.value\` ${fixed}`), fixed).toBe(true);
    }
    expect(FIXED_RANGE.test('a number on the evaluator\'s own scale (OpenTelemetry\'s example is `4.0`)')).toBe(false);
  });

  it('records the scale, the labels and the convention page they were read from in spec claim C13', () => {
    const row = spec().split('\n').find((line) => line.startsWith('| C13 |')) ?? '';

    expect(row).toContain('the evaluator\'s own scale');
    expect(row).toContain('https://github.com/open-telemetry/semantic-conventions-genai/blob/main/docs/gen-ai/registry/events/gen_ai.evaluation.result.md');
    expect(row).toContain('https://github.com/open-telemetry/semantic-conventions-genai/blob/main/docs/gen-ai/evaluation.md');
    expect(row).toMatch(/opened \d{4}-\d{2}-\d{2}/);
  });

  describe('lab27 contract: Owner B drift and frozen-recording routes', () => {
    it('promises no day for the Lab 19 schedule and distinguishes no remote from network isolation', () => {
      expect(lab()).toContain('is a scheduled sweep');
      // Cron joins a day-of-month and a day-of-week with OR, so `0 6 1-7 * 1` also runs on Mondays after the 7th.
      expect(lab()).not.toMatch(/first[- ]Monday/);
      expect(lab()).toMatch(/no configured remote[\s\S]*?does not enforce network isolation/);
    });

    it('keeps pinned behavior distinct from the newer Vally grading reference', () => {
      expect(lab()).toContain('vally eval --suite pr-gate --executor mock');
      expect(lab()).toMatch(/pinned Vally.*one score against one threshold/);
      expect(lab()).toMatch(/0\.22\.0[\s\S]*?must-pass graders[\s\S]*?ignore[\s\S]*?scoring\.weights[\s\S]*?scoring\.threshold/);
      expect(lab()).not.toContain('0.21.0');
    });

    it('documents all eight specs and the four original suite specs without conflating them', () => {
      expect(lab()).toContain('eight Vally eval files and 16 stimuli');
      expect(lab()).toContain('four original specs');
      expect(lab()).toContain('three comparison specs and one prompt-judge spec');
      expect(lab()).toContain('vally lint -e evals --strict');
      expect(lab()).toContain('bash scripts/tier0.sh');
      expect(lab()).toContain('scripts/tier0.ps1');
    });

    it('describes program stdout, free comparison route, outcome and the written adoption rule', () => {
      expect(lab()).toMatch(/empty stdout.*exit-code verdict/);
      expect(lab()).toMatch(/one JSON object.*not necessarily one line/);
      expect(lab()).toContain('free real-recording comparison route');
      expect(lab()).toContain('For each job, take the cheapest variant that passes every trial. If none does, take the one that passes more and fix the gap.');
      expect(lab()).toContain('A saving never buys a worse answer.');
      for (const heading of ['What a good answer needs', 'What a bad one costs you', '**What we would do, and why:**']) expect(lab()).toContain(heading);
      expect(lab()).toContain('vally ingest');
      expect(lab()).toContain('--fail-on-regression');
      const compares = lab().match(/vally compare [^`\n]+/g) ?? [];
      expect(compares.length).toBeGreaterThan(1);
      for (const command of compares) expect(command, 'the pinned default judge is a retired model').toContain('--judge-model ');
    });

    it('maps every target to an observable acceptance row and keeps the playbook runnable', () => {
      for (let target = 1; target <= 19; target += 1) {
        expect(spec(), `T${target} has no observable AC`).toMatch(new RegExp(`\\| AC\\d+ \\| T${target} —`));
      }
      const playbook = lab().split('## 27.9 Back at Work')[1].split('## 27.10')[0];
      for (const phrase of ['COPILOT_CLI_*', 'max_agent_duration', 'native trial session log', 'do not rely on a hook\'s `ask` to stop a call', '5/5', 'static graders only', 'Skill-listing truncation', '--junit', '--max-aic']) {
        expect(playbook, phrase).toContain(phrase);
      }
      expect(playbook).toContain('`1.0.116-0`');
      expect(playbook).not.toMatch(/(?:truncates? at|threshold of|exactly)\s+\d+\s*(?:binary\s+)?characters?/i);
    });

    it('keeps T5 routing separate from outcome, and says what T6 averages hide', () => {
      const text = lab().replace(/\s+/g, ' ');
      expect(text).toContain("dispatch is the runtime's built-in agent");
      expect(text).toContain('the treatment dispatched it 0 times in 10');
      expect(text).toContain('one stimulus passes every trial in each and test writing in neither');
    });
  });

  it('credits the off-by-default explanation to agentevals-dev/agentevals, because OpenTelemetry only recommends it', () => {
    const text = lab();
    const section = text.slice(text.indexOf('## 27.8 '), text.indexOf('## 27.9 '));

    expect(section).toMatch(/`agentevals-dev\/agentevals` keeps a free-text\s+`gen_ai\.evaluation\.explanation` \*\*off by default\*\*/);
    expect(section).not.toMatch(/A free-text `gen_ai\.evaluation\.explanation` is \*\*off by default\*\*/);
  });
});

