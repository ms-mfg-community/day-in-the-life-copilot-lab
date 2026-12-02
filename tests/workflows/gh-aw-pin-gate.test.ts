import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import yaml from 'js-yaml';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  inspectGhAwPin,
  parseGhAwVersion,
  pinnedGhAwVersion,
  skipOnGhAwPinMismatch,
  type GhAwPinStatus,
  type Probe,
} from '../helpers/gh-aw';

// Regression for the red repository gate on a host whose `gh aw` is not the release the repository pins.
// gh-aw 1.2.2 refuses weekly-content-audit.md's `tools.web-fetch` ("offline BYOK mode disables web tools"),
// which the pinned 0.86.2 compiles, so four compile tests failed there. The workflow was fine: the tests were
// asking a compiler that is not the pin. They now skip, loudly, on any other compiler (tests/helpers/gh-aw.ts).
//
// The first three blocks pin the guard's logic against a fake `gh`. The last runs the four real compile
// suites in a child Vitest process with `gh` replaced by a stand-in, which proves each of them is guarded and
// that the guard cannot hide a real compile failure.

const ROOT = process.cwd();
const REGISTRY = join(ROOT, 'docs', '_meta', 'registry.yaml');
const PIN = pinnedGhAwVersion();

afterEach(() => {
  vi.restoreAllMocks();
});

/** A `gh` whose extension reports `version` the way a given gh-aw release does. */
function fakeGh(options: {
  gh?: boolean;
  aw?: boolean;
  version?: { status?: number; stdout?: string; stderr?: string };
}): Probe {
  const { gh = true, aw = true, version = {} } = options;
  return (command, args) => {
    expect(command).toBe('gh');
    if (!gh) return { status: null, stdout: '', stderr: '' };
    if (args.join(' ') === '--version') return { status: 0, stdout: 'gh version 2.106.0\n', stderr: '' };
    if (!aw) return { status: 1, stdout: '', stderr: 'unknown command "aw" for "gh"\n' };
    if (args.join(' ') === 'aw --help') return { status: 0, stdout: 'GitHub Agentic Workflows\n', stderr: '' };
    if (args.join(' ') === 'aw version') {
      return { status: version.status ?? 0, stdout: version.stdout ?? '', stderr: version.stderr ?? '' };
    }
    throw new Error(`unexpected call: gh ${args.join(' ')}`);
  };
}

const PRINTS_ON_STDOUT = { stdout: 'gh aw version v1.2.2\n' }; // how gh-aw 1.2.2 reports itself
const PINNED_PRINTS_ON_STDERR = { stderr: `gh aw version v${PIN}\n` }; // how gh-aw 0.86.2 reports itself

describe('gh-aw pin gate: the registry pin', () => {
  it('is the gh_aw_schema_version in docs/_meta/registry.yaml, as an x.y.z string', () => {
    const registry = yaml.load(readFileSync(REGISTRY, 'utf8')) as { gh_aw_schema_version: unknown };
    expect(PIN).toBe(registry.gh_aw_schema_version);
    expect(PIN).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it.each([
    ['an unquoted number', 'gh_aw_schema_version: 0.86\n'],
    ['a missing key', 'copilot_cli_version_floor: "1.0.82"\n'],
    ['a version with a v prefix', 'gh_aw_schema_version: "v0.86.2"\n'],
  ])('refuses %s rather than guessing a pin', (_name, content) => {
    const dir = mkdtempSync(join(tmpdir(), 'gh-aw-registry-'));
    try {
      const registry = join(dir, 'registry.yaml');
      writeFileSync(registry, content);
      expect(() => pinnedGhAwVersion(registry)).toThrow(/gh_aw_schema_version .* must be a quoted x\.y\.z string/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('gh-aw pin gate: reading the installed version', () => {
  it.each([
    ['gh aw version v1.2.2\n', '1.2.2'],
    ['gh aw version v0.86.2\n', '0.86.2'],
    ['gh aw version 0.86.2', '0.86.2'],
    ['gh aw version v1.4.5-rc.1 (abc123)\n', '1.4.5-rc.1'],
    ['A newer gh-aw, v1.4.5, is available.\ngh aw version v0.86.2\n', '0.86.2'],
    ['gh-aw v1.2.2\n', '1.2.2'],
    ['', null],
    ['gh aw version dev\n', null],
  ])('parses %j as %j', (output, expected) => {
    expect(parseGhAwVersion(output)).toBe(expected);
  });

  it('is absent when gh is not on PATH', () => {
    expect(inspectGhAwPin(fakeGh({ gh: false }), PIN)).toMatchObject({ status: 'absent', reason: expect.stringContaining('`gh` CLI') });
  });

  it('is absent when the aw extension is not installed', () => {
    expect(inspectGhAwPin(fakeGh({ aw: false }), PIN)).toMatchObject({ status: 'absent', reason: expect.stringContaining('`gh aw` extension') });
  });

  it('counts the pin as installed whichever stream it reports its version on', () => {
    // gh-aw 0.86.2, the pin, prints on stderr. Reading stdout alone reports it as an unknown version and,
    // on GitHub Actions, fails the very compile tests that are meant to run there.
    expect(inspectGhAwPin(fakeGh({ version: PINNED_PRINTS_ON_STDERR }), PIN)).toEqual({ status: 'pinned', version: PIN });
    expect(inspectGhAwPin(fakeGh({ version: { stdout: `gh aw version v${PIN}\n` } }), PIN)).toEqual({ status: 'pinned', version: PIN });
  });

  it('names both versions and the command that installs the pin when gh-aw 1.2.2 is installed', () => {
    const status = inspectGhAwPin(fakeGh({ version: PRINTS_ON_STDOUT }), '0.86.2');
    expect(status).toMatchObject({ status: 'mismatch', installed: '1.2.2', pinned: '0.86.2' });
    const reason = (status as Extract<GhAwPinStatus, { status: 'mismatch' }>).reason;
    expect(reason).toContain('gh-aw v1.2.2 is installed');
    expect(reason).toContain('pins v0.86.2');
    expect(reason).toContain('gh extension install github/gh-aw --pin v0.86.2');
  });

  it.each([
    ['a later patch', 'gh aw version v0.86.3\n'],
    ['a longer patch number that merely starts like the pin', 'gh aw version v0.86.20\n'],
    ['an earlier release', 'gh aw version v0.50.1\n'],
    ['a pre-release of the pin', 'gh aw version v0.86.2-rc.1\n'],
  ])('only the exact pin passes: %s is a mismatch', (_name, stdout) => {
    expect(inspectGhAwPin(fakeGh({ version: { stdout } }), '0.86.2').status).toBe('mismatch');
  });

  it.each([
    ['prints no version', { stdout: 'ok\n' }],
    ['fails', { status: 1, stderr: 'boom\n' }],
  ])('treats a gh-aw whose `version` command %s as not the pin', (_name, version) => {
    expect(inspectGhAwPin(fakeGh({ version }), PIN)).toMatchObject({
      status: 'mismatch',
      installed: null,
      reason: expect.stringContaining('does not report'),
    });
  });
});

describe('gh-aw pin gate: skipOnGhAwPinMismatch', () => {
  const mismatch = (): GhAwPinStatus => inspectGhAwPin(fakeGh({ version: PRINTS_ON_STDOUT }), PIN);
  const reasonOf = (status: GhAwPinStatus): string => (status as { reason: string }).reason;

  it('skips the test, loudly, on a gh-aw that is not the pin', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const ctx = { skip: vi.fn() };
    const status = mismatch();
    skipOnGhAwPinMismatch(ctx, { status, env: {} });
    expect(ctx.skip).toHaveBeenCalledOnce();
    expect(warn).toHaveBeenCalledOnce();
    expect(String(warn.mock.calls[0][0])).toContain(reasonOf(status));
  });

  it('fails instead of skipping on GitHub Actions, where the workflow installs the pin', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const ctx = { skip: vi.fn() };
    const status = mismatch();
    expect(() => skipOnGhAwPinMismatch(ctx, { status, env: { GITHUB_ACTIONS: 'true' } })).toThrow(reasonOf(status));
    expect(ctx.skip).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });

  it.each([
    ['the pin is installed', { status: 'pinned', version: PIN } as GhAwPinStatus],
    ['gh-aw is absent, which each test handles for itself', { status: 'absent', reason: 'gh aw extension is not installed' } as GhAwPinStatus],
  ])('does nothing when %s', (_name, status) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const ctx = { skip: vi.fn() };
    skipOnGhAwPinMismatch(ctx, { status, env: {} });
    skipOnGhAwPinMismatch(ctx, { status, env: { GITHUB_ACTIONS: 'true' } });
    expect(ctx.skip).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });
});

describe('gh-aw pin gate: the four compile suites, run against a stand-in gh', () => {
  const STAND_IN_CONFIG = 'tests/workflows/helpers/gh-aw-stand-in.config.ts';

  interface Outcome {
    exitCode: number | null;
    passed: number;
    failed: number;
    skipped: number;
    failures: string;
    compileAttempts: number;
  }

  /** Runs the real compile suites in a child Vitest whose `gh aw` reports `version` and refuses every compile. */
  function runCompileSuites(scenario: { version: string; versionOn: 'stdout' | 'stderr'; githubActions?: boolean }): Outcome {
    const dir = mkdtempSync(join(tmpdir(), 'gh-aw-stand-in-'));
    try {
      const log = join(dir, 'compile-attempts.log');
      const results = join(dir, 'results.json');
      writeFileSync(log, '');
      const inherited = Object.entries(process.env).filter(([key]) => !/^VITEST/i.test(key) && key !== 'GITHUB_ACTIONS');
      const res = spawnSync(
        process.execPath,
        [join(ROOT, 'node_modules', 'vitest', 'vitest.mjs'), 'run', '--config', STAND_IN_CONFIG, '--reporter=json', `--outputFile=${results}`],
        {
          cwd: ROOT,
          encoding: 'utf8',
          timeout: 110_000,
          env: {
            ...Object.fromEntries(inherited),
            GH_AW_STAND_IN_VERSION: scenario.version,
            GH_AW_STAND_IN_VERSION_ON: scenario.versionOn,
            GH_AW_STAND_IN_LOG: log,
            ...(scenario.githubActions ? { GITHUB_ACTIONS: 'true' } : {}),
          },
        },
      );
      let report: { testResults: { assertionResults: { status: string; failureMessages: string[] }[] }[] };
      try {
        report = JSON.parse(readFileSync(results, 'utf8'));
      } catch {
        throw new Error(`the child Vitest run wrote no report (exit ${res.status}).\nstdout:\n${res.stdout}\nstderr:\n${res.stderr}`);
      }
      const tests = report.testResults.flatMap((file) => file.assertionResults);
      const count = (status: string): number => tests.filter((t) => t.status === status).length;
      return {
        exitCode: res.status,
        passed: count('passed'),
        failed: count('failed'),
        skipped: count('skipped') + count('pending'),
        failures: tests.flatMap((t) => t.failureMessages).join('\n'),
        compileAttempts: readFileSync(log, 'utf8').split('\n').filter(Boolean).length,
      };
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  it(
    'skips every test that would run the compiler on a gh-aw that is not the pin, and fails nothing',
    () => {
      const outcome = runCompileSuites({ version: '1.2.2', versionOn: 'stdout' });
      expect(outcome.failures).toBe('');
      expect(outcome.exitCode).toBe(0);
      expect(outcome.compileAttempts, 'a skipped test must not run the compiler').toBe(0);
      expect(outcome.skipped, 'all four suites have a compile test to skip').toBeGreaterThanOrEqual(4);
      expect(outcome.passed, 'the checks that need no compiler still run').toBeGreaterThan(0);
    },
    120_000,
  );

  it(
    'still runs them on the pin, so a genuine compile failure is not hidden by the guard',
    () => {
      const outcome = runCompileSuites({ version: PIN, versionOn: 'stderr' });
      expect(outcome.skipped).toBe(0);
      expect(outcome.compileAttempts).toBeGreaterThanOrEqual(4);
      expect(outcome.failed).toBeGreaterThanOrEqual(4);
      expect(outcome.exitCode).not.toBe(0);
    },
    120_000,
  );

  it(
    'fails them on GitHub Actions when the gh-aw is not the pin, rather than skipping',
    () => {
      const outcome = runCompileSuites({ version: '1.2.2', versionOn: 'stdout', githubActions: true });
      expect(outcome.skipped).toBe(0);
      expect(outcome.compileAttempts).toBe(0);
      expect(outcome.failed).toBeGreaterThanOrEqual(4);
      expect(outcome.failures).toContain(`pins v${PIN}`);
      expect(outcome.exitCode).not.toBe(0);
    },
    120_000,
  );
});
