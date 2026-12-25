import { afterAll, describe, expect, it } from 'vitest';
import { execFile, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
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
  't4-models | negative-direct-read-csproj',
  'Saved unit tests, compiled and run',
  'the defect is finding 2 in the list',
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
if (!v) {
  process.stderr.write(`SKIP: Tier 1 requires @microsoft/vally-cli ${pin}; set VALLY_BIN or put its .bin on PATH.\n`);
}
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
  it('requires the registry-pinned Vally CLI in CI', () => {
    if (process.env.CI) {
      expect(v, `CI requires @microsoft/vally-cli ${pin}`).not.toBeNull();
    }
  });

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
    const bash = process.platform === 'win32' && existsSync('C:/Program Files/Git/bin/bash.exe') ? 'C:/Program Files/Git/bin/bash.exe' : 'bash';
    const shell = (cwd: string, language: string) => {
      const block = fences(language).find((item) => item.includes('grep -rniwE') || item.includes('Select-String'))!;
      expect(block, `no ${language} hook scan`).toBeDefined();
      return language === 'bash'
        ? spawnSync(bash, ['-c', block], { cwd, encoding: 'utf8' })
        : spawnSync('powershell.exe', ['-NoProfile', '-Command', block], { cwd, encoding: 'utf8' });
    };
    const shells = process.platform === 'win32' ? ['bash', 'powershell'] : ['bash'];
    const missing = join(scratch(), 'labs', 'fixtures', 'lab27');
    mkdirSync(missing, { recursive: true });
    for (const language of shells) {
      const grep = shell(FIXTURE, language);
      expect(grep.status, grep.stderr).toBe(0);
      expect(normalize(grep.stdout).trimEnd()).toBe(example(markers[1]));
      const failed = shell(missing, language);
      expect(failed.status, failed.stderr).not.toBe(0);
      expect(normalize(failed.stdout)).not.toContain(example(markers[1]));
    }
    // A failed scan must not close the learner's interactive shell: the status stays visible to the next command.
    const bashScan = fences('bash').find((item) => item.includes('grep -rniwE'))!;
    const survived = spawnSync(bash, ['-c', `${bashScan}\necho "survived:$?"`], { cwd: missing, encoding: 'utf8' });
    expect(survived.status, survived.stderr).toBe(0);
    expect(survived.stdout).toMatch(/survived:[1-9]/);
    expect(fences('powershell').find((item) => item.includes('Select-String'))).not.toMatch(/(^|[;{]\s*)exit\b/m);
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
    for (const marker of [markers[9], markers[10], markers[11], markers[12], markers[14], markers[15]]) contains(actual, example(marker));
    const json = runNode([...command.split(' ').slice(1), '--json']);
    expect(json.status, json.stderr).toBe(0);
    const data = JSON.parse(json.stdout);
    expect(data).toMatchObject({ trialCount: 70, pricedTrials: 70, status: 'PASS', judgeTokenUsage: { calls: 10 } });
    expect(data.variants).toHaveLength(6);
    expect(data.comparisons).toHaveLength(3);
  });

  it.skipIf(!v)('re-grades the saved reviews with the better question that the lab has the reader ask', () => {
    const original = join(FIXTURE, 'evals/comparisons/t4-models/eval.yaml');
    const edit = lab.match(/from `("window":\d+\})` to `([^`]+)`/)!;
    const text = readFileSync(original, 'utf8').replace(/src:\s*"([^"]+)"/g, (_all, rel: string) =>
      `src: "${resolve(dirname(original), rel).replace(/\\/g, '/')}"`);
    expect(text.split(edit[1]), 'the edit in the lab names one place in the spec').toHaveLength(2);
    const copy = join(scratch(), 'eval.yaml');
    writeFileSync(copy, text.replace(edit[1], edit[2]));
    const regrade = (variant: string, spec: string) => {
      const saved = readFileSync(join(LIVE, 't4-models', variant, 'results.jsonl'), 'utf8').split(/\r?\n/).filter((line) => line.includes('"stimulus":"review-seeded-defect"'));
      expect(saved).toHaveLength(5);
      const run = runVally(['grade', '-e', spec, '--param', 'MODEL=unused'], saved.join('\n'));
      expect(run.status, run.stderr).toBe(0);
      return output(run);
    };
    const passes = (text: string) => (text.match(/✅ review-seeded-defect/g) ?? []).length;
    expect([passes(regrade('model-haiku', original)), passes(regrade('model-sonnet', original))], 'the first question calls it a tie').toEqual([5, 5]);
    const haiku = regrade('model-haiku', copy);
    contains(haiku, example(markers[16]));
    expect([...haiku.matchAll(/the defect is finding (\d+) in the list/g)].map((match) => match[1]).join(', ')).toBe('2, 2, 3, 2, 4');
    expect([passes(haiku), passes(regrade('model-sonnet', copy))]).toEqual([0, 5]);
  });

  it('pins the final Tier 0 wrapper line in either shell', async () => {
    const script = process.platform === 'win32' ? 'powershell.exe' : 'bash';
    const args = process.platform === 'win32'
      ? ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'scripts/tier0.ps1']
      : ['scripts/tier0.sh'];
    // Async, so a slow wrapper under full-suite load never blocks the Vitest worker; about 30 s alone.
    const run = await new Promise<{ status: number | null; stdout: string; stderr: string }>((resolveRun) => {
      execFile(script, args, { cwd: FIXTURE, env: env(), encoding: 'utf8', timeout: 300_000, maxBuffer: 16 * 1024 * 1024 }, (error, stdout, stderr) => {
        const code = (error as { code?: unknown } | null)?.code;
        resolveRun({ status: error ? (typeof code === 'number' ? code : null) : 0, stdout, stderr });
      });
    });
    expect(run.status, run.stderr).toBe(0);
    expect(normalize(run.stdout).trimEnd().split('\n').pop()).toBe(example(markers[13]));
  }, 320_000);

  it('separates the CI quality gate from priced artifacts and explicitly propagates failures', () => {
    const playbook = lab.split('## 27.9 Back at Work')[1].split('## 27.10')[0];
    const block = playbook.match(/```bash\n([\s\S]*?)\n```/)?.[1] ?? '';
    const lines = block.split('\n').map((line) => line.trim());
    const lint = lines.find((line) => line.startsWith('vally lint'));
    const mock = lines.find((line) => line.startsWith('vally eval'));
    expect(lint).toMatch(/^vally lint -e evals --strict \|\| exit \$\?$/);
    expect(mock).toMatch(/^vally eval --suite pr-gate --executor mock --require-pass --junit \|\| exit \$\?$/);
    expect(lines.some((line) => line.includes('eval-cost.cjs'))).toBe(false);
    expect(playbook).toMatch(/separate[\s\S]*?eval-cost\.cjs[\s\S]*?usage/);
    expect(playbook).toContain('node evals/graders/eval-cost.cjs evals/fixtures/recorded-live');
    const bash = process.platform === 'win32' && existsSync('C:/Program Files/Git/bin/bash.exe') ? 'C:/Program Files/Git/bin/bash.exe' : 'bash';
    for (const [failed, code] of [['lint', 7], ['eval', 9]] as const) {
      const stub = `vally() { if [ "$1" = "${failed}" ]; then return ${code}; fi; return 0; }`;
      const run = spawnSync(bash, ['-c', `${stub}; ${block}`], { cwd: FIXTURE, encoding: 'utf8' });
      expect(run.status, run.stderr).toBe(code);
      const failFast = spawnSync(bash, ['-ec', `${stub}; ${block}\necho after`], { cwd: FIXTURE, encoding: 'utf8' });
      expect(failFast.status, failFast.stderr).toBe(code);
      expect(failFast.stdout).not.toContain('after');
      // Pasted into an interactive terminal, a failed gate must not close the shell; the next command sees its status.
      const survived = spawnSync(bash, ['-c', `${stub}; ${block}\necho "survived:$?"`], { cwd: FIXTURE, encoding: 'utf8' });
      expect(survived.status, survived.stderr).toBe(0);
      expect(survived.stdout).toContain(`survived:${code}`);
    }
    const ps = playbook.match(/```powershell\n([\s\S]*?)\n```/)?.[1] ?? '';
    expect(ps).toContain('vally eval --suite pr-gate --executor mock --require-pass --junit');
    expect(ps, 'exit would close an interactive PowerShell window').not.toMatch(/(^|[;{]\s*)exit\b/m);
    if (process.platform === 'win32') {
      for (const [failed, code, calls] of [['lint', 7, 'lint'], ['eval', 9, 'lint,eval']] as const) {
        const stub = `$script:calls = @(); function vally { $script:calls += $args[0]; if ($args[0] -eq '${failed}') { $global:LASTEXITCODE = ${code} } else { $global:LASTEXITCODE = 0 } }`;
        const run = spawnSync('powershell.exe', ['-NoProfile', '-Command', `${stub}\n${ps}\n'calls:' + ($script:calls -join ',')\n'survived'`], { cwd: FIXTURE, encoding: 'utf8' });
        expect(run.status, run.stderr).toBe(0);
        const out = normalize(run.stdout);
        expect(out).toContain(`PR gate exit code: ${code}`);
        expect(out).toContain(`calls:${calls}`);
        expect(out).toContain('survived');
      }
    }
  });

  it('keeps the frozen replay loop from closing an interactive shell and names the failed variant', () => {
    const loop = fences('bash').find((block) => block.includes('for pair in'))!;
    expect(loop).toBeDefined();
    const bash = process.platform === 'win32' && existsSync('C:/Program Files/Git/bin/bash.exe') ? 'C:/Program Files/Git/bin/bash.exe' : 'bash';
    const pass = spawnSync(bash, ['-c', `vally() { cat >/dev/null; echo "graded $3"; }; ${loop}`], { cwd: FIXTURE, encoding: 'utf8' });
    expect(pass.status, pass.stderr).toBe(0);
    expect(pass.stdout.trim().split('\n')).toEqual([
      'graded evals/comparisons/t4-models/eval.yaml', 'graded evals/comparisons/t4-models/eval.yaml',
      'graded evals/comparisons/t5-agent/eval.yaml', 'graded evals/comparisons/t5-agent/eval.yaml',
      'graded evals/comparisons/t6-skill/eval.yaml', 'graded evals/comparisons/t6-skill/eval.yaml',
    ]);
    const stub = 'n=0; vally() { cat >/dev/null; n=$((n+1)); if [ "$n" -eq 3 ]; then return 5; fi; }';
    const failed = spawnSync(bash, ['-c', `${stub}; ${loop}\necho "survived:$?"`], { cwd: FIXTURE, encoding: 'utf8' });
    expect(failed.status, failed.stderr).toBe(0);
    expect(failed.stdout).toContain('survived:5');
    expect(failed.stderr).toContain('t5-agent/agent-baseline');
  });

  it('keeps the comparison route free and pins its named pass/fail and T4 dry-run finish check', () => {
    const route = lab.split('### The free real-recording comparison route')[1].split('**Optional Tier 2 reference')[0];
    expect(route).toContain('[§27.0 setup](#270-prerequisites-and-currency)');
    expect(route).toContain('Node must be `>=22.15.0`');
    expect(route).toContain('vally --version');
    for (const fenced of ['check-model-catalog.cjs', 'vally compare', 'vally grade -e evals/llm-judge']) expect(route).not.toContain(fenced);
    expect(lab).toContain('**30-minute Tier 1 free real-recording comparison route');
    const command = fences('bash').find((block) => block.includes("rows.filter(r=>r.stimulus===name)"))!;
    expect(command).toBeDefined();
    expect(command.startsWith('node -e ')).toBe(true);
    const script = command.slice(command.indexOf('"') + 1, command.lastIndexOf('"'));
    const run = runNode(['-e', script]);
    expect(run.status, run.stderr).toBe(0);
    expect(run.stdout.trim().split('\n')).toEqual([
      'negative-direct-read-csproj true,true,true,true,true',
      'write-details-xunit-tests true,false,false,false,true',
    ]);
    expect(route).toContain('`model-haiku` is baseline, `model-sonnet` is treatment');
    expect(route).toContain('`/defaults/model` differs');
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
    const junitArgs = '--require-pass --junit';
    const ci = fences('bash').flatMap((block) => block.split('\n')).map((line) => line.trim()).find((line) => line.startsWith('vally eval') && line.includes(junitArgs));
    expect(ci).toBe(`vally eval --suite pr-gate --executor mock ${junitArgs} || exit $?`);
    const resultsDir = scratch();
    const gated = runVally([...base, resultsDir, ...junitArgs.split(' ')]);
    expect(gated.status, gated.stderr).toBe(1);
    contains(output(gated), example(markers[7]));
    const runs = readdirSync(resultsDir);
    expect(runs).toHaveLength(1);
    const junit = readFileSync(join(resultsDir, runs[0], 'eval-results.junit.xml'), 'utf8');
    expect(junit.match(/<failure\b/g)).toHaveLength(4);
    expect(junit).toContain('negative-direct-read-no-reviewer-on-trivial-question');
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
