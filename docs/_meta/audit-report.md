# Weekly Content Staleness Audit

> Audit of 2026-12-27, compared with the baseline of 2026-12-20, with the follow-up to drift report #109.

## Summary

| Check | Findings | Safe to apply | Needs review |
|-------|---------:|--------------:|-------------:|
| 1. Copilot CLI version | 1 | 0 | 1 |
| 2. gh-aw schema/features | 1 | 0 | 1 |
| 3. MCP server versions | 2 | 1 | 1 |
| 4. Documentation URLs | 3 | 3 | 0 |
| 5. Package versions | 0 | 0 | 0 |
| 6. Model names & pricing | 0 | 0 | 0 |
| 7. Lab pacing | 0 | 0 | 0 |
| 8. Spec Kit release | 1 | 0 | 1 |
| 9. Azure Monitor API versions | 0 | 0 | 0 |
| **Total** | **8** | **4** | **4** |

The three documentation findings and the `context7` pin are applied. No other registry value changed.

## Checks

What the registry says about itself:

- **Freshness threshold:** could not be determined; the registry states none.
- **Verification dates:** recorded in comments and in `last_verified` / `*_last_verified` keys. The latest was 2026-12-23, in the `models:` comment; this change adds 2026-12-27 for `context7`. The latest structured key is `vally_cli_version_last_verified: 2026-12-17`.
- **Structured claim-to-file mapping:** could not be determined; none exists, only comments.
- **Consumers named in comments:** they include `scripts/preflight.sh` and `scripts/preflight.ps1`, Labs 05, 10, 12, 14, 17, 20 and 21-27, the Lab 25 and Lab 27 fixtures, `workshop/curriculum.md`, and tests under `tests/lab25/`, `tests/lab-structure/`, `tests/content-currency/` and `tests/workshop/`.

Source coverage: every watched source was fetched and all three package manifest patterns matched files. The possible changelog gap (2026-12-20 to 2026-12-21) is closed: the next older feed page starts at 2026-12-18 and has nothing in between.

### 1. Copilot CLI version

- The latest stable release is 1.0.129 (2026-12-18). The floor `1.0.82` is the lowest version the labs need, so it stays.
- [1.0.130-0 to 1.0.130-12](https://github.com/github/copilot-cli/releases) are pre-releases. Four of their changes would affect lab content once stable:
  - MCP `permissionRequest` matchers must expect `server-tool` instead of `server/tool` ([1.0.130-0](https://github.com/github/copilot-cli/releases/tag/v1.0.130-0)).
  - `--service-tier flex` offers lower-cost requests in prompt mode, and connector skills such as `/workiqmcp` are bundled (same release).
  - `COPILOT_GITHUB_MCP_TOKEN` authenticates the built-in GitHub MCP server separately ([1.0.130-10](https://github.com/github/copilot-cli/releases/tag/v1.0.130-10)).
  - `copilot --resume-all` reopens a folder's local sessions ([1.0.130-4](https://github.com/github/copilot-cli/releases/tag/v1.0.130-4)).

### 2. gh-aw schema/features

Report-only: `gh_aw_schema_version` stays `0.86.2`. New releases:

- [v1.5.2](https://github.com/github/gh-aw/releases/tag/v1.5.2): a prerelease about work queue hardening.
- [v1.5.4](https://github.com/github/gh-aw/releases/tag/v1.5.4): **breaking**, removes several `gh aw work-queue` subcommands.
- [v1.5.5](https://github.com/github/gh-aw/releases/tag/v1.5.5): **breaking**. Settings that cannot be decoded fail compilation, `tools.github.repos` becomes `allowed-repos`, schedule intervals must divide evenly, `pull_request_target` admits same-repository pull requests only, and `merge-pull-request` blocks protected files.
- [v1.5.6](https://github.com/github/gh-aw/releases/tag/v1.5.6): a prerelease that adds keyless Claude through Azure Entra OIDC.

### 3. MCP server versions

- **`context7` 2.2.1 → 4.9.15, applied.** The [release notes](https://github.com/upstash/context7/releases) limit the 3.0.0 change to HTTP sessions; 4.0.0 adopts the 2026-07-28 protocol revision. The stdio command and both tool names are unchanged. It needs Node.js 20.18.1 or later. Tested: started through npx, and one lookup from Copilot CLI. The latest is 4.9.20 (2026-12-25), which not every package feed has yet. Files: `docs/_meta/registry.yaml`, `labs/lab05.md`.
- **`filesystem`, `memory` and `sequential-thinking`: pins not moved.** [v2.10.0](https://github.com/modelcontextprotocol/servers/releases) contains 2.6.0, 2.2.4 and 2.2.2. These are newer than the date-versioned pins although they sort lower. [GHSA-rppc-7pwm-qf4p](https://github.com/modelcontextprotocol/servers/security/advisories/GHSA-rppc-7pwm-qf4p) (filesystem, low severity) is fixed in 2.5.0. The packaging build needs the registry, `packaging/core/tools/package.json` and its lockfile to agree. A dated registry comment records this.
- The WorkIQ and Fabric server releases were not checked.

### 4. Documentation URLs

Four cited pages changed. Only the Dreaming page needed an edit; nothing in the plans, "About Copilot CLI" and Copilot Memory administration pages was found to contradict this repository. The managed-settings findings come from a separate check prompted by the JetBrains changelog entry.

- **Applied:** [Copilot Dreaming](https://docs.github.com/en/copilot/concepts/prompting-and-context/copilot-dreaming). Lab 10, its Studio counterpart and `docs/memory-decision-tree.md` now cover default session sync, default repository coverage, what drives cost, and what turning Dreaming off does not stop.
- **Applied:** [Enterprise managed settings](https://docs.github.com/en/enterprise-cloud@latest/copilot/reference/enterprise-administrators/enterprise-managed-settings). The Lab 21 matrix and figure now show `sandbox` in VS Code and `telemetry` in the Copilot app, and the matrix splits cloud sessions into sandbox and Actions rows. It also notes the JetBrains sandbox side effect from the [2026-12-24 changelog](https://github.blog/changelog/2026-12-24-automations-cron-trigger-and-more-in-copilot-for-jetbrains).
- **Applied:** Copilot app telemetry. The [managed-settings reference](https://docs.github.com/en/enterprise-cloud@latest/copilot/reference/enterprise-administrators/enterprise-managed-settings) marks `telemetry` as supported for the app. The [OpenTelemetry reference](https://docs.github.com/en/copilot/reference/enterprise-administrators/opentelemetry-reference) describes one shared runtime and span tree for the CLI, the app and VS Code Agent Host sessions. Labs 21, 24 and 25, the enterprise blueprint and the Lab 21 diagram said that the app emits nothing or that this was unconfirmed.

### 5. Package versions

_No findings._ Limitation: the package versions were not compared with their registries in this run.

### 6. Model names & pricing

_No findings._ Every id in `models:` is still listed as generally available, and Claude Opus 5.6 and Sonnet 5.6 (2026-12-21) are already covered.

### 7. Lab pacing

_No findings._ No pacing value changed.

### 8. Spec Kit release

- **1.0.12 → 1.5.1: pin not moved.** [v1.3.0](https://github.com/github/spec-kit/releases) removed the core `/speckit.taskstoissues` command, which Lab 24's workflow, preset, tests and simulator use. A dated registry comment records this.

### 9. Azure Monitor API versions

_No findings._ The workspaces and tables version `2026-03-01` matches Microsoft Learn. Limitation: the other API versions were not fully checked.

## Suggestions for Additions

- When CLI 1.0.130 is stable, add the `permissionRequest` matcher change to Lab 06 and `docs/copilot-config-reference.md`, and `COPILOT_GITHUB_MCP_TOKEN` to the reference and Lab 05.
- When CLI 1.0.130 is stable, consider `--service-tier flex` for `docs/token-and-model-guide.md`, and mention connector skills such as `/workiqmcp` in Lab 05.
- Find a source for the 2026-09-01 enterprise model policy date in `docs/token-and-model-guide.md`, Lab 14 and Lab 20, or remove the date.
- Move the three `modelcontextprotocol/servers` pins together with the packaging manifest and lockfile, filesystem first because of its advisory.
- Replace `/speckit.taskstoissues` in Lab 24, then run Labs 21-24 on the current Spec Kit release.

## Metadata

- run_date_utc: `2026-12-27T16:03:45Z`
- branch: `sdlc/weekly-audit-2026-12-27`
- registry_schema_version: `1`
- workflow: `.github/workflows/weekly-content-audit.md`
