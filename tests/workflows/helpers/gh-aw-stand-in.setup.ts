import { appendFileSync } from 'node:fs';
import { vi } from 'vitest';

/**
 * Replaces `gh` with a stand-in for one child Vitest run (gh-aw-stand-in.config.ts), so
 * gh-aw-pin-gate.test.ts can run the real gh-aw compile suites against any compiler version without
 * installing it. Everything except `gh` reaches the real `spawnSync`.
 *
 * The stand-in answers like the real extension where the suites can tell the difference:
 *   - `gh aw version` prints `gh aw version v<GH_AW_STAND_IN_VERSION>` on the stream named by
 *     GH_AW_STAND_IN_VERSION_ON, because gh-aw 0.86.2 prints it on stderr and 1.2.2 on stdout.
 *   - `gh aw compile` logs the attempt to GH_AW_STAND_IN_LOG and fails with the message gh-aw 1.2.2 gives
 *     weekly-content-audit.md's `tools.web-fetch`. A suite that ran the compiler therefore fails here, and a
 *     suite that skipped it leaves the log empty.
 */
vi.mock('node:child_process', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:child_process')>();
  const answer = (status: number, stdout = '', stderr = '') => ({
    status,
    stdout,
    stderr,
    signal: null,
    pid: 0,
    output: [null, stdout, stderr],
    error: undefined,
  });

  const spawnSync = ((command: string, args: readonly string[] = [], options?: unknown) => {
    if (command !== 'gh') return real.spawnSync(command, [...args], options as never);
    const [first, second] = args;
    if (first === '--version') return answer(0, 'gh version stand-in\n');
    if (first === 'aw' && second === '--help') return answer(0, 'gh aw stand-in help\n');
    if (first === 'aw' && second === 'version') {
      const line = `gh aw version v${process.env.GH_AW_STAND_IN_VERSION}\n`;
      return process.env.GH_AW_STAND_IN_VERSION_ON === 'stderr' ? answer(0, '', line) : answer(0, line);
    }
    if (first === 'aw' && second === 'compile') {
      appendFileSync(process.env.GH_AW_STAND_IN_LOG as string, `${args.join(' ')}\n`);
      return answer(
        1,
        '',
        "Reason: Copilot's native 'web-fetch' tool is unavailable because offline BYOK mode disables web tools (COPILOT_OFFLINE=true)\n",
      );
    }
    throw new Error(`gh-aw stand-in: unexpected call: gh ${args.join(' ')}`);
  }) as typeof real.spawnSync;

  return { ...real, spawnSync };
});
