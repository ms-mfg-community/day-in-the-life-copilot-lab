import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { bashExe, HAS_BASH } from '../helpers/platform';

const ROOT = process.cwd();
const SCANNER = 'scripts/hooks/pre-tool-use-secret-scan.sh';
const skillPath = (name: string) => join(ROOT, '.github', 'skills', name, 'SKILL.md');
const readSkill = (name: string) => readFileSync(skillPath(name), 'utf8').replace(/\r\n/g, '\n');

function verifyLintSnippet(): string {
  const snippet = readSkill('verify')
    .match(/^3\. \*\*Lint Check\*\*\n([\s\S]*?)(?=^4\. )/m)?.[1]
    .match(/```bash\n([\s\S]*?)```/)?.[1];
  expect(snippet, 'verify must contain a runnable Bash block for changed-file .NET lint').toBeTruthy();
  return snippet!;
}

describe('skill commands follow the repository and tool contracts', () => {
  it('keeps create-test integration guidance portable to another ASP.NET Core project', () => {
    const integration = readSkill('create-test').split('## Integration Tests')[1];
    expect(integration).toContain('Microsoft.AspNetCore.Mvc.Testing');
    expect(integration).toMatch(/IClassFixture<WebApplicationFactory</);
    expect(integration).toContain('factory.CreateClient()');
    expect(integration).not.toMatch(/ContosoUniversity|BaseIntegrationTest|CustomWebApplicationFactory|CreateAuthenticatedClient/);
  });

  it('does not promise coverage in verify when its test step does not collect it', () => {
    const verify = readSkill('verify');
    const testStep = verify.match(/^4\. \*\*Test Suite\*\*\n([\s\S]*?)(?=^5\. )/m)?.[1];
    const testResult = verify.match(/^Tests:.*$/m)?.[0];
    expect(testStep).toContain('dotnet test');
    expect(testStep).toContain('pnpm -C node test');
    expect(testResult).toMatch(/passed/i);
    expect(testStep).not.toMatch(/coverage/i);
    expect(testResult).not.toMatch(/coverage/i);
  });

  it.skipIf(!HAS_BASH)('lints .NET C# changes since the merge base and propagates formatter failures', (ctx) => {
    const bash = bashExe()!;
    const shell = spawnSync(bash, ['-c', 'command -v git']);
    if (process.platform === 'win32' && shell.status !== 0) ctx.skip();
    expect(shell.status, 'the Linux CI job should provide bash and git').toBe(0);
    const snippet = verifyLintSnippet();

    const work = mkdtempSync(join(tmpdir(), 'verify-lint-'));
    const git = (...args: string[]) => {
      const result = spawnSync('git', args, { cwd: work, encoding: 'utf8' });
      expect(result.status, result.stderr).toBe(0);
      return result.stdout.trim();
    };
    const scan = (status = '0') => spawnSync(bash, ['-c', snippet], {
      cwd: work,
      encoding: 'utf8',
      env: { ...process.env, PATH: `${join(work, 'bin')}${process.platform === 'win32' ? ';' : ':'}${process.env.PATH}`, FORMAT_EXIT: status },
    });
    const put = (file: string, text = 'original\n') => writeFileSync(join(work, file), text);
    const baseline = [
      'dotnet/Web/Changed.cs', 'dotnet/Web/Staged.cs', 'dotnet/Web/Unchanged.cs', 'dotnet/Web/Deleted.cs',
    ];

    try {
      git('init', '--quiet');
      // The shell test fixture is a Git tree, not a .NET project: the formatter is a spy.
      mkdirSync(join(work, 'dotnet', 'Web'), { recursive: true });
      mkdirSync(join(work, 'bin'));
      baseline.forEach((file) => put(file));
      git('add', '--', ...baseline);
      git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '--quiet', '-m', 'baseline');
      put('bin/dotnet', '#!/usr/bin/env bash\nprintf "%s\\n" "$@" > lint.log\nexit "${FORMAT_EXIT:-0}"\n');
      const chmod = spawnSync(bash, ['-c', 'chmod +x bin/dotnet'], { cwd: work, encoding: 'utf8' });
      expect(chmod.status, chmod.stderr).toBe(0);

      const clean = scan();
      expect(clean.status, clean.stderr).toBe(0);
      expect(clean.stdout).toContain('No changed .NET C# files to lint.');
      expect(existsSync(join(work, 'lint.log'))).toBe(false);

      // Advance main without changing the branch's copy of this file.
      const commonAncestor = git('rev-parse', 'HEAD');
      put('dotnet/Web/Unchanged.cs', 'main-only change\n');
      git('add', '--', 'dotnet/Web/Unchanged.cs');
      git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '--quiet', '-m', 'advance main');
      git('update-ref', 'refs/remotes/origin/main', 'HEAD');
      git('checkout', '--quiet', '--detach', commonAncestor);
      put('dotnet/Web/Committed.cs', 'committed branch change\n');
      git('add', '--', 'dotnet/Web/Committed.cs');
      git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '--quiet', '-m', 'branch change');
      const committed = scan();
      expect(committed.status, committed.stderr).toBe(0);
      expect(existsSync(join(work, 'lint.log')), 'committed branch C# changes must be linted').toBe(true);
      expect(readFileSync(join(work, 'lint.log'), 'utf8').trim().split('\n').slice(5)).toEqual([
        'dotnet/Web/Committed.cs',
      ]);

      put('dotnet/Web/Changed.cs', 'unstaged\n');
      put('dotnet/Web/Staged.cs', 'staged\n');
      git('add', '--', 'dotnet/Web/Staged.cs');
      put('dotnet/Web/Staged.cs', 'also unstaged\n');
      put('dotnet/Web/New File.cs', 'untracked\n');
      put('dotnet/Web/notes.md', 'not C#\n');
      put('outside.cs', 'not in dotnet\n');
      git('rm', '--', 'dotnet/Web/Deleted.cs');

      const changed = scan();
      expect(changed.status, changed.stderr).toBe(0);
      const args = readFileSync(join(work, 'lint.log'), 'utf8').trim().split('\n');
      expect(args.slice(0, 5)).toEqual([
        'format', 'dotnet/ContosoUniversity.sln', '--verify-no-changes', '--no-restore', '--include',
      ]);
      expect(args.slice(5).sort()).toEqual([
        'dotnet/Web/Changed.cs', 'dotnet/Web/Committed.cs', 'dotnet/Web/New File.cs', 'dotnet/Web/Staged.cs',
      ]);
      expect(scan('2').status).toBe(2);
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  });

  it.skipIf(!HAS_BASH)('fails instead of reporting no C# changes when Git cannot read the index', (ctx) => {
    const bash = bashExe()!;
    const shell = spawnSync(bash, ['-c', 'command -v git']);
    if (process.platform === 'win32' && shell.status !== 0) ctx.skip();
    expect(shell.status, 'the Linux CI job should provide bash and git').toBe(0);
    const work = mkdtempSync(join(tmpdir(), 'verify-lint-index-'));
    try {
      const cloned = spawnSync('git', ['clone', '--quiet', '--shared', '--no-checkout', '--', ROOT, '.'], {
        cwd: work,
        encoding: 'utf8',
      });
      expect(cloned.status, cloned.stderr).toBe(0);
      const invalidIndex = join(work, 'not-an-index');
      mkdirSync(invalidIndex);
      const result = spawnSync(bash, ['-c', verifyLintSnippet()], {
        cwd: work,
        encoding: 'utf8',
        env: { ...process.env, GIT_INDEX_FILE: invalidIndex },
      });
      expect(result.status, result.stderr).toBe(1);
      expect(result.stderr).toMatch(/index file/i);
      expect(result.stdout).not.toContain('No changed .NET C# files to lint.');
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  });

  it('resolves the lesson-guidance links from the skill files that contain them', () => {
    for (const name of ['skill-create', 'consolidate-lessons']) {
      const links = [...readSkill(name).matchAll(/\]\((\.\.\/[^)]+)\)/g)].map((match) => match[1]);
      expect(links.length, name).toBeGreaterThan(0);
      for (const target of links) {
        expect(existsSync(resolve(dirname(skillPath(name)), target)), `${name}: ${target}`).toBe(true);
      }
    }
  });

  it.skipIf(!HAS_BASH)('runs the verify secret scan against both modified and untracked files without printing the match', (ctx) => {
    const bash = bashExe()!;
    const shell = spawnSync(bash, ['-c', 'command -v jq'], { encoding: 'utf8' });
    if (process.platform === 'win32' && shell.status !== 0) ctx.skip();
    expect(shell.status, 'the Linux CI job should provide bash and jq').toBe(0);
    const snippet = readSkill('verify')
      .match(/^5\. \*\*Secret Scan\*\*[\s\S]*?```bash\n([\s\S]*?)```/m)?.[1];
    expect(snippet, 'verify must contain a runnable Bash block for Secret Scan').toBeTruthy();

    const work = mkdtempSync(join(tmpdir(), 'verify-skill-'));
    const git = (...args: string[]) => {
      const result = spawnSync('git', args, { cwd: work, encoding: 'utf8' });
      expect(result.status, result.stderr).toBe(0);
    };
    const scan = () => spawnSync(bash, ['-c', snippet!], { cwd: work, encoding: 'utf8' });

    try {
      // Share read-only Git objects, but populate only the two files needed by the example.
      git('clone', '--quiet', '--shared', '--no-checkout', '--', ROOT, '.');
      git('read-tree', 'HEAD');
      git('checkout', 'HEAD', '--', 'README.md', SCANNER);
      writeFileSync(join(work, SCANNER), readFileSync(join(ROOT, SCANNER)));
      const added = 'new file.txt';
      const benign = 'A harmless documentation change.\n';
      const sentinel = '-----BEGIN PRIVATE KEY-----\n'; // Header only; no key material.

      writeFileSync(join(work, 'README.md'), benign);
      writeFileSync(join(work, added), benign);
      const clean = scan();
      expect(clean.status, clean.stderr).toBe(0);
      expect(clean.stdout).toBe('');

      for (const file of ['README.md', added]) {
        writeFileSync(join(work, file), sentinel);
        const rejected = scan();
        expect(rejected.status, rejected.stderr).toBe(1);
        expect(rejected.stdout.trim()).toBe(`Potential secret detected: ${file}`);
        writeFileSync(join(work, file), benign);
      }
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  });
});
