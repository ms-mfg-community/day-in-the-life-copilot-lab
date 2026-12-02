/**
 * The gh-aw compiler this repository is pinned to, and the guard that keeps the tests which run it honest.
 *
 * `gh_aw_schema_version` in docs/_meta/registry.yaml names the one gh-aw release the committed `.lock.yml`
 * files were compiled with, and CI installs exactly that release before it runs the suite
 * (.github/workflows/tests.yml). A developer's own `gh aw` is whatever they installed last. gh-aw 1.2.2, for
 * one, refuses weekly-content-audit.md's `tools.web-fetch` ("offline BYOK mode disables web tools") where the
 * pinned 0.86.2 compiles it, so on such a host four compile tests failed with a message that read like a
 * broken workflow. They were reporting a toolchain mismatch, not a defect in the workflow.
 *
 * `skipOnGhAwPinMismatch` skips such a test, loudly, rather than let a compiler that is not the pin stand in
 * for it. On GitHub Actions, where tests.yml guarantees the pin, a mismatch fails instead, so the skip can
 * never hide a CI setup that has stopped installing it. A host with no gh-aw at all is the caller's to
 * handle, exactly as it was before this guard existed.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import yaml from 'js-yaml';

const REGISTRY = join(process.cwd(), 'docs', '_meta', 'registry.yaml');

/** One command run, reduced to what the pin check reads. */
export interface ProbeResult {
  status: number | null;
  stdout: string;
  stderr: string;
}

/** Runs a command. Injectable so the pin check can be exercised without a real `gh`. */
export type Probe = (command: string, args: readonly string[]) => ProbeResult;

export type GhAwPinStatus =
  /** The installed gh-aw is the registry pin. */
  | { status: 'pinned'; version: string }
  /** `gh`, or its `aw` extension, is not installed. */
  | { status: 'absent'; reason: string }
  /** A gh-aw is installed, and it is not the pin (or its version cannot be read). */
  | { status: 'mismatch'; installed: string | null; pinned: string; reason: string };

const spawnProbe: Probe = (command, args) => {
  const res = spawnSync(command, [...args], { encoding: 'utf8' });
  return { status: res.status, stdout: res.stdout ?? '', stderr: res.stderr ?? '' };
};

/** The gh-aw release this repository pins: `gh_aw_schema_version` in docs/_meta/registry.yaml. */
export function pinnedGhAwVersion(registryPath: string = REGISTRY): string {
  const value = (yaml.load(readFileSync(registryPath, 'utf8')) as { gh_aw_schema_version?: unknown } | null)
    ?.gh_aw_schema_version;
  if (typeof value !== 'string' || !/^\d+\.\d+\.\d+$/.test(value)) {
    throw new Error(`gh_aw_schema_version in ${registryPath} must be a quoted x.y.z string, got ${JSON.stringify(value)}`);
  }
  return value;
}

const SEMVER = String.raw`v?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)`;

/**
 * The version in `gh aw version` output ("gh aw version v1.2.2" gives "1.2.2"), or null when there is none.
 * The line that says "gh aw version" wins over any other version in the output, such as a newer release
 * named in an update notice.
 */
export function parseGhAwVersion(output: string): string | null {
  const labelled = new RegExp(String.raw`(?:^|\n)\s*gh aw version\s+${SEMVER}`, 'i');
  const anywhere = new RegExp(String.raw`\b${SEMVER}`);
  return (labelled.exec(output) ?? anywhere.exec(output))?.[1] ?? null;
}

/** Whether the gh-aw on PATH is the pin, a different release, or not there at all. */
export function inspectGhAwPin(probe: Probe = spawnProbe, pinned: string = pinnedGhAwVersion()): GhAwPinStatus {
  if (probe('gh', ['--version']).status !== 0) {
    return { status: 'absent', reason: '`gh` CLI is not on PATH' };
  }
  if (probe('gh', ['aw', '--help']).status !== 0) {
    return { status: 'absent', reason: '`gh aw` extension is not installed' };
  }
  // gh-aw 0.86.2 prints its version on stderr and 1.2.2 on stdout, so read both.
  const reported = probe('gh', ['aw', 'version']);
  const installed = reported.status === 0 ? parseGhAwVersion(`${reported.stdout}\n${reported.stderr}`) : null;
  if (installed === pinned) return { status: 'pinned', version: installed };
  const found = installed === null ? 'a gh-aw whose version `gh aw version` does not report' : `gh-aw v${installed}`;
  return {
    status: 'mismatch',
    installed,
    pinned,
    reason:
      `${found} is installed, but docs/_meta/registry.yaml pins v${pinned} (gh_aw_schema_version). ` +
      `The committed .lock.yml files come from that release, and a different compiler can reject workflow ` +
      `frontmatter the pin accepts, so its verdict says nothing about this repository. To run this test, ` +
      `switch to the pin: \`gh extension remove gh-aw\`, then \`gh extension install github/gh-aw --pin v${pinned}\`.`,
  };
}

let hostStatus: GhAwPinStatus | undefined;

/**
 * Call in any test that runs `gh aw compile`, before it does. Skips the test when the installed gh-aw is not
 * the pin; on GitHub Actions it throws instead. Does nothing when the pin is installed, and nothing when
 * gh-aw is absent, which the caller already handles. `ctx` is the Vitest test context; `skip()` throws, so
 * nothing after this call runs.
 */
export function skipOnGhAwPinMismatch(
  ctx: { skip: () => void },
  options: { status?: GhAwPinStatus; env?: NodeJS.ProcessEnv } = {},
): void {
  const status = options.status ?? (hostStatus ??= inspectGhAwPin());
  const env = options.env ?? process.env;
  if (status.status !== 'mismatch') return;
  if (env.GITHUB_ACTIONS === 'true') throw new Error(status.reason);
  console.warn(`[gh-aw pin] SKIPPING gh aw compile assertion: ${status.reason}`);
  ctx.skip();
}
