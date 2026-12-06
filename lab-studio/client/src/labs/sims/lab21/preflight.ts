import {
  BUNDLE_MANIFEST,
  ENTRYPOINT_KINDS,
  QA_ENTRYPOINT,
  SUMMARY_PREFIX,
  type EntrypointKind,
} from "./fixture-bundle";

/**
 * The browser preflight's decisions, as pure functions. They mirror what enterprise-harness-bundle/scripts/install.mjs does with the
 * manifest's entrypoints and how it prints the result: a file that is not there is the error `missing <kind> entrypoint: <path>`,
 * every other entrypoint is resolved, and `ok` means no errors. That is all the dry-run proves: the files the manifest names were
 * found. It does not install, publish or sign the bundle, and it does not show how an agent behaves.
 */

export interface EntrypointRow {
  readonly path: string;
  readonly found: boolean;
}

/** One named row of the result: a kind, how many of its entrypoints were found, and each of them. */
export interface KindRow {
  readonly kind: EntrypointKind;
  readonly declared: number;
  readonly found: number;
  readonly entries: readonly EntrypointRow[];
}

export interface DryRunResult {
  readonly ok: boolean;
  readonly errors: readonly string[];
  readonly resolved: Readonly<Record<EntrypointKind, readonly string[]>>;
  readonly rows: readonly KindRow[];
}

/** Resolve every declared entrypoint against the files that are missing. A path the manifest does not declare changes nothing. */
export function dryRun(missing: readonly string[]): DryRunResult {
  const errors: string[] = [];
  const rows = ENTRYPOINT_KINDS.map((kind): KindRow => {
    const entries = BUNDLE_MANIFEST.entrypoints[kind].map((path): EntrypointRow => {
      const found = !missing.includes(path);
      if (!found) errors.push(`missing ${kind} entrypoint: ${path}`);
      return { path, found };
    });
    const present = entries.filter((entry) => entry.found);
    return { kind, declared: entries.length, found: present.length, entries };
  });
  const found = (kind: EntrypointKind): readonly string[] =>
    (rows.find((row) => row.kind === kind)?.entries ?? []).filter((entry) => entry.found).map((entry) => entry.path);
  // Written out, not built from ENTRYPOINT_KINDS, so the key order of the JSON line is plain to see: it is the script's.
  const resolved = { agents: found("agents"), skills: found("skills"), hooks: found("hooks"), prompts: found("prompts") };
  return { ok: errors.length === 0, errors, resolved, rows };
}

/** `enterprise-harness-bundle dry-run: enterprise-harness@0.1.0 ok=true`: the first line the script prints. */
export function summaryLine(result: DryRunResult): string {
  return `${SUMMARY_PREFIX} ${BUNDLE_MANIFEST.name}@${BUNDLE_MANIFEST.version} ok=${result.ok}`;
}

/** One indented line per error, as the script prints them under the summary. */
export function errorLines(result: DryRunResult): string[] {
  return result.errors.map((error) => `  - ${error}`);
}

/** The compact JSON line the script prints last: `ok`, `errors`, then `resolved` in the manifest's kind order. */
export function jsonLine(result: DryRunResult): string {
  return JSON.stringify({ ok: result.ok, errors: result.errors, resolved: result.resolved });
}

/** Everything the script prints, in order: the summary, the errors, the JSON. */
export function outputLines(result: DryRunResult): string[] {
  return [summaryLine(result), ...errorLines(result), jsonLine(result)];
}

export interface PreflightState {
  /** The QA entrypoint is removed from the bundle. */
  readonly qaRemoved: boolean;
  /** `ok=false` has been shown at least once, so a later `ok=true` is a recovery. Once seen, always seen. */
  readonly sawFailure: boolean;
}

export function initialPreflight(): PreflightState {
  return { qaRemoved: false, sawFailure: false };
}

/** Remove the QA entrypoint, or restore it. Removing it is what makes the dry-run fail. */
export function toggleQa(state: PreflightState): PreflightState {
  const qaRemoved = !state.qaRemoved;
  return { qaRemoved, sawFailure: state.sawFailure || qaRemoved };
}

/** The paths the dry-run is run against as missing. */
export function missingFor(state: PreflightState): string[] {
  return state.qaRemoved ? [QA_ENTRYPOINT] : [];
}

/** `ok=true` again after `ok=false` was seen: the learner has watched the check fail and recover. This is what completes the step. */
export function recovered(state: PreflightState): boolean {
  return state.sawFailure && !state.qaRemoved;
}
