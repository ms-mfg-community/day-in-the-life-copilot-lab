import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.cwd();
const FIXTURE = join(ROOT, 'labs/fixtures/lab27');
const lab = readFileSync(join(ROOT, 'labs/lab27.md'), 'utf8').replace(/\r\n/g, '\n');

function fences(language: string): string[] {
  const pattern = new RegExp('^```' + language + '\\n([\\s\\S]*?)^```', 'gm');
  return [...lab.matchAll(pattern)].map((match) => match[1].trimEnd());
}

describe('lab27 execution evidence: the printed examples match the commands a learner runs', () => {
  it.each([
    {
      name: 'Demo A self-check',
      command: 'node evals/graders/self-check.cjs',
      marker: 'self-check: 5/5 checks passed',
      exitCode: 0,
      tail: 0,
    },
    {
      name: 'Demo C priced run',
      command: 'node evals/graders/eval-cost.cjs evals/fixtures/recorded-results.jsonl',
      marker: 'Vally run cost: evals/fixtures/recorded-results.jsonl',
      exitCode: 0,
      tail: 0,
    },
    {
      name: 'Demo C lower budget',
      command: 'node evals/graders/eval-cost.cjs evals/fixtures/recorded-results.jsonl --max-aic 2',
      marker: 'Budget ceiling: 2 AIC',
      exitCode: 1,
      tail: 2,
    },
  ])('$name has the documented stdout and exit code', ({ command, marker, exitCode, tail }) => {
    // Arrange: use the actual executable fence, and the complete console example (or its documented final two lines).
    expect(fences('bash')).toContain(command);
    const example = fences('console').find((block) => block.includes(marker));
    expect(example, `no console example contains ${marker}`).toBeDefined();
    const [executable, ...args] = command.split(' ');
    expect(executable).toBe('node');

    // Act: no mock of a grader or of Node; these are the real Tier 0 commands.
    const run = spawnSync(process.execPath, args, { cwd: FIXTURE, encoding: 'utf8', timeout: 30_000 });
    const output = run.stdout.replace(/\r\n/g, '\n').trimEnd();
    const shown = tail ? output.split('\n').slice(-tail).join('\n') : output;

    // Assert: all values and display units, not only a green summary, stay in sync with what a learner observes.
    expect(run.status, `${run.stderr}\n${run.error ?? ''}`).toBe(exitCode);
    expect(shown).toBe(example);
    expect(run.stderr).toBe('');
  });
});
