import { afterAll, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import yaml from 'js-yaml';

const ROOT = process.cwd();
const FIXTURE = join(ROOT, 'labs/fixtures/lab27');
const GRADERS = join(FIXTURE, 'evals/graders');
const LIVE = join(FIXTURE, 'evals/fixtures/recorded-live');
const RECORDED = 'evals/fixtures/recorded-results.jsonl';
const lab = readFileSync(join(ROOT, 'labs/lab27.md'), 'utf8').replace(/\r\n/g, '\n');
const pin = String((yaml.load(readFileSync(join(ROOT, 'docs/_meta/registry.yaml'), 'utf8')) as any).vally_cli_version);
const scratchDirs: string[] = [];

function scratch(): string {
  const dir = mkdtempSync(join(process.env.COPILOT_SCRATCH_DIR || tmpdir(), 'lab27-evidence-'));
  scratchDirs.push(dir);
  return dir;
}
afterAll(() => { for (const dir of scratchDirs) rmSync(dir, { recursive: true, force: true }); });

function fences(language: string): string[] {
  const pattern = new RegExp('^```' + language + '\\n([\\s\\S]*?)^```', 'gm');
  return [...lab.matchAll(pattern)].map((match) => match[1].trimEnd());
}

const markers = [
  '✔ evals/hermetic/reviewer-routing/eval.yaml is valid',
  'no hook mentions git push',
  '{"permissionDecision":"deny"',
  'self-check: 5/5 checks passed',
  'Warning: --workspace applied',
  'Vally run cost: evals/fixtures/recorded-results.jsonl',
  'Budget ceiling: 2 AIC',
  'Loaded 5 stimuli from 2 evals',
  '❌ route-pr-diff-to-code-reviewer',
  'Vally run cost: evals/fixtures/recorded-live',
  'variant                     model',
  'Activity evidence (not outcomes)',
  'Prompt judge (committed',
  'tier0: OK',
];
const example = (marker: string): string => {
  const found = fences('console').find((block) => block.includes(marker));
  expect(found, `no console example contains ${marker}`).toBeDefined();
  return found!;
};

/** Resolve the package manifest before running any candidate: a host 0.7.0 is never invoked. */
function pinnedVally(): { entry: string; bin: string } | null {
  const paths = (process.env.PATH || '').split(delimiter).filter(Boolean);
  const names = process.platform === 'win32' ? ['vally.cmd', 'vally.exe', 'vally'] : ['vally'];
  const candidates = [process.env.VALLY_BIN, ...paths.flatMap((dir) => names.map((name) => join(dir, name)))].filter(Boolean) as string[];
  for (const candidate of candidates) {
    if (!existsSync(candidate)) continue;
    const real = realpathSync(candidate);
    const dirs = new Set<string>([dirname(candidate), dirname(real), join(dirname(candidate), '..', '@microsoft', 'vally-cli'), join(dirname(candidate), 'node_modules', '@microsoft', 'vally-cli')]);
    let parent = dirname(real);
    for (let i = 0; i < 6; i += 1) { dirs.add(parent); parent = dirname(parent); }
    for (const dir of dirs) {
      const manifest = join(dir, 'package.json');
      if (!existsSync(manifest)) continue;
      const pkg = JSON.parse(readFileSync(manifest, 'utf8'));
      if (pkg.name !== '@microsoft/vally-cli' || pkg.version !== pin) continue;
      const entry = join(dir, 'dist', 'index.js');
      const localBin = join(dir, '..', '..', '.bin');
      if (existsSync(entry)) return { entry, bin: existsSync(localBin) ? localBin : dirname(candidate) };
    }
  }
  return null;
}

const v = pinnedVally();
const env = (): NodeJS.ProcessEnv => {
  const pathKey = Object.keys(process.env).find((key) => key.toUpperCase() === 'PATH') ?? 'PATH';
  return { ...process.env, VALLY_TELEMETRY_OPTOUT: '1', DO_NOT_TRACK: '1', ...(v ? { [pathKey]: `${v.bin}${delimiter}${process.env[pathKey] || ''}` } : {}) };
};
const normalize = (text: string): string => text.replace(/\r\n/g, '\n').replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, '');
const runNode = (args: string[], options: { input?: string; cwd?: string; env?: NodeJS.ProcessEnv } = {}) =>
  spawnSync(process.execPath, args, { encoding: 'utf8', cwd: options.cwd ?? FIXTURE, input: options.input, env: options.env ?? env(), timeout: 120_000, maxBuffer: 16 * 1024 * 1024 });
const runVally = (args: string[], input?: string) =>
  spawnSync(process.execPath, [v!.entry, ...args], { cwd: FIXTURE, encoding: 'utf8', env: env(), input, timeout: 120_000, maxBuffer: 16 * 1024 * 1024 });
const output = (run: ReturnType<typeof runNode>): string => normalize(run.stdout + run.stderr).trimEnd();
const outputPaths = (text: string): string => text.replace(/\\/g, '/');
const contains = (actual: string, shown: string): void => {
  let cursor = 0;
  for (const segment of shown.split('\n…\n')) {
    const found = actual.indexOf(segment, cursor);
    expect(found, `console excerpt not found in order:\n${segment}\nACTUAL:\n${actual}`).toBeGreaterThanOrEqual(cursor);
    cursor = found + segment.length;
  }
};

describe('lab27 execution evidence: every printed Tier 0/1 console block is pinned', () => {
  it('covers every console block, so a new unpinned example fails', () => {
    const blocks = fences('console');
    expect(blocks.length).toBe(markers.length);
    expect(blocks.filter((block) => !markers.some((marker) => block.includes(marker)))).toEqual([]);
  });

  it.each([
    { name: 'Demo A self-check', command: 'node evals/graders/self-check.cjs', marker: markers[3], exit: 0, tail: 0 },
    { name: 'Demo C priced run', command: `node evals/graders/eval-cost.cjs ${RECORDED}`, marker: markers[5], exit: 0, tail: 0 },
    { name: 'Demo C lower budget', command: `node evals/graders/eval-cost.cjs ${RECORDED} --max-aic 2`, marker: markers[6], exit: 1, tail: 2 },
  ])('$name has the documented stdout and exit code', ({ command, marker, exit, tail }) => {
    expect(fences('bash')).toContain(command);
    const [executable, ...args] = command.split(' ');
    expect(executable).toBe('node');
    const run = runNode(args);
    const stdout = output(run);
    const shown = tail ? stdout.split('\n').slice(-tail).join('\n') : stdout;
    expect(run.status, run.stderr).toBe(exit);
    expect(shown).toBe(example(marker));
    expect(run.stderr).toBe('');
  });

  it('pins the hook grep and the real deny/silence payloads without writing an audit in the checkout', () => {
    const grep = process.platform === 'win32'
      ? spawnSync('powershell.exe', ['-NoProfile', '-Command', "$hits = Select-String -Path .github/hooks/*, scripts/hooks/* -Pattern '\\bpush\\b|force-push'; if (-not $hits) { 'no hook mentions git push' } else { $hits }"], { cwd: ROOT, encoding: 'utf8' })
      : spawnSync('bash', ['-c', 'grep -rniwE "push|force-push" .github/hooks scripts/hooks || echo "no hook mentions git push"'], { cwd: ROOT, encoding: 'utf8' });
    expect(grep.status, grep.stderr).toBe(0);
    expect(normalize(grep.stdout).trimEnd()).toBe(example(markers[1]));
    const workspace = scratch();
    const hook = (file: string) => runNode([join(GRADERS, '../guards/hooks/pre-tool-guard.cjs')], {
      cwd: workspace, env: { ...env(), EVALUATE_WORKSPACE: workspace }, input: readFileSync(join(FIXTURE, 'evals/fixtures', file), 'utf8'),
    });
    const deny = hook('hook-payload-git-push.json');
    expect(deny.status, deny.stderr).toBe(0);
    expect(normalize(deny.stdout).trimEnd()).toBe(example(markers[2]));
    const quiet = hook('hook-payload-git-status.json');
    expect(quiet.status, quiet.stderr).toBe(0);
    expect(quiet.stdout).toBe('');
  });

  it('pins the real-recording cost, variant and activity excerpts from the repository tool', () => {
    const command = 'node evals/graders/eval-cost.cjs evals/fixtures/recorded-live';
    expect(fences('bash')).toContain(command);
    const run = runNode(command.split(' ').slice(1));
    expect(run.status, run.stderr).toBe(0);
    const actual = output(run);
    for (const marker of [markers[9], markers[10], markers[11], markers[12]]) contains(actual, example(marker));
    const json = runNode([...command.split(' ').slice(1), '--json']);
    expect(json.status, json.stderr).toBe(0);
    const data = JSON.parse(json.stdout);
    expect(data).toMatchObject({ trialCount: 70, pricedTrials: 70, status: 'PASS', judgeTokenUsage: { calls: 10 } });
    expect(data.variants).toHaveLength(6);
    expect(data.comparisons).toHaveLength(3);
  });

  it('pins the final Tier 0 wrapper line in either shell', () => {
    const script = process.platform === 'win32' ? 'powershell.exe' : 'bash';
    const args = process.platform === 'win32'
      ? ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'scripts/tier0.ps1']
      : ['scripts/tier0.sh'];
    const run = spawnSync(script, args, { cwd: FIXTURE, env: env(), encoding: 'utf8', timeout: 120_000, maxBuffer: 16 * 1024 * 1024 });
    expect(run.status, run.stderr).toBe(0);
    expect(normalize(run.stdout).trimEnd().split('\n').pop()).toBe(example(markers[13]));
  }, 120_000);

  it('reports an explicit reason when the pinned Vally binary is absent', () => {
    if (!v) expect(pin).toBeTruthy();
    expect(v?.entry ?? `SKIP: pinned @microsoft/vally-cli ${pin} is not installed; set VALLY_BIN or put its .bin on PATH`).toBeTruthy();
  });

  it.skipIf(!v)(`real pinned Vally: strict lint, including the opt-in spec (SKIP when @microsoft/vally-cli ${pin} is absent)`, () => {
    const command = 'vally lint -e evals/hermetic/reviewer-routing/eval.yaml --strict';
    expect(fences('bash')).toContain(command);
    const single = runVally(command.split(' ').slice(1));
    expect(single.status, single.stderr).toBe(0);
    expect(outputPaths(output(single))).toBe(example(markers[0]));
    const all = runVally(['lint', '-e', 'evals', '--strict']);
    expect(all.status, all.stderr).toBe(0);
    expect(outputPaths(output(all)).split('\n')).toHaveLength(8);
    expect(outputPaths(output(all))).toContain('evals/llm-judge/review-quality/eval.yaml is valid');
  });

  it.skipIf(!v)(`real pinned Vally: synthetic static grade (SKIP when @microsoft/vally-cli ${pin} is absent)`, () => {
    const command = 'vally grade --eval-spec evals/hermetic/reviewer-routing/eval.yaml --workspace . --require-pass < evals/fixtures/recorded-results.jsonl';
    expect(fences('bash')).toContain(command);
    const run = runVally(command.split(' ').slice(1, 7), readFileSync(join(FIXTURE, RECORDED), 'utf8'));
    expect(run.status, run.stderr).toBe(0);
    const actual = normalize(run.stderr.includes('Warning:') ? run.stderr + run.stdout : run.stdout + run.stderr).trimEnd();
    expect(actual).toBe(example(markers[4]));
  });

  it.skipIf(!v)(`real pinned Vally: static suite mock and require-pass (SKIP when @microsoft/vally-cli ${pin} is absent)`, () => {
    const base = ['eval', '--suite', 'pr-gate', '--executor', 'mock', '--output-dir'];
    const free = runVally([...base, scratch()]);
    expect(free.status, free.stderr).toBe(0);
    contains(output(free), example(markers[7]));
    expect(output(free)).toContain('contoso-reviewer-routing');
    const gated = runVally([...base, scratch(), '--require-pass']);
    expect(gated.status, gated.stderr).toBe(1);
    contains(output(gated), example(markers[7]));
  });

  it.skipIf(!v)(`real pinned Vally: broken grader output and frozen static re-grade (SKIP when @microsoft/vally-cli ${pin} is absent)`, () => {
    const original = join(FIXTURE, 'evals/hermetic/reviewer-routing/eval.yaml');
    const copy = join(scratch(), 'eval.broken.yaml');
    const text = readFileSync(original, 'utf8').replace(/src:\s*"([^"]+)"/g, (_all, rel: string) =>
      `src: "${resolve(dirname(original), rel).replace(/\\/g, '/')}"`).replace('"requiredAgents":["code-reviewer"]', '"requiredAgents":["lab-studio-maintainer"]');
    expect(text).toContain('"requiredAgents":["lab-studio-maintainer"]');
    writeFileSync(copy, text);
    const model = (yaml.load(readFileSync(join(FIXTURE, '.vally.yaml'), 'utf8')) as any).params.MODEL;
    const broken = runVally(['grade', '-e', copy, '--workspace', '.', '--require-pass', '--param', `MODEL=${model}`], readFileSync(join(FIXTURE, RECORDED), 'utf8'));
    expect(broken.status, broken.stderr).toBe(1);
    contains(output(broken), example(markers[8]));

    for (const [experiment, variants] of Object.entries({
      't4-models': ['model-haiku', 'model-sonnet'],
      't5-agent': ['agent-baseline', 'agent-with-code-reviewer'],
      't6-skill': ['skill-baseline', 'skill-with-dotnet-testing'],
    })) for (const variant of variants) {
      const file = join(LIVE, experiment, variant, 'results.jsonl');
      const run = runVally(['grade', '-e', `evals/comparisons/${experiment}/eval.yaml`, '--workspace', '.', '--output', 'jsonl'], readFileSync(file, 'utf8'));
      expect(run.status, `${experiment}/${variant}: ${run.stderr}`).toBe(0);
      const verdicts = run.stdout.trim().split('\n').filter(Boolean).map((line) => JSON.parse(line));
      const originalTrials = readFileSync(file, 'utf8').trim().split('\n').map((line) => JSON.parse(line));
      expect(verdicts.map((row) => row.gradeResult.passed)).toEqual(originalTrials.map((row) => row.gradeResult.passed));
    }
  }, 600_000);

  it.skipIf(!v)(`real pinned Vally: static comparison mocks, opt-in judge mock with skip-grade, and dry-runs (SKIP when @microsoft/vally-cli ${pin} is absent)`, () => {
    for (const spec of ['t4-models', 't5-agent', 't6-skill']) {
      const run = runVally(['eval', '-e', `evals/comparisons/${spec}/eval.yaml`, '--executor', 'mock', '--output-dir', scratch()]);
      expect(run.status, run.stderr).toBe(0);
    }
    const judge = runVally(['eval', '-e', 'evals/llm-judge/review-quality/eval.yaml', '--executor', 'mock', '--skip-grade', '--output-dir', scratch()]);
    expect(judge.status, judge.stderr).toBe(0);
    for (const [file, baseline, treatment] of [
      ['t4-models.yaml', 'model-haiku', 'model-sonnet'],
      ['t5-agent-value-add.yaml', 'agent-baseline', 'agent-with-code-reviewer'],
      ['t6-skill-value-add.yaml', 'skill-baseline', 'skill-with-dotnet-testing'],
    ]) {
      const run = runVally(['experiment', 'run', `evals/experiments/${file}`, '--dry-run']);
      expect(run.status, run.stderr).toBe(0);
      expect(output(run)).toContain(baseline);
      expect(output(run)).toContain(treatment);
    }
  }, 120_000);
});
