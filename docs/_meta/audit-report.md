# Weekly Content Staleness Audit

> Generated for drift report #109 (copilot-lab, 2026-12-27). Structure follows `docs/_meta/audit-report.template.md`.

## Summary

| Check | Findings | Safe to apply | Needs review |
|-------|---------:|--------------:|-------------:|
| 1. Copilot CLI version | 4 | 0 | 4 |
| 2. gh-aw schema/features | 1 | 0 | 1 |
| 3. MCP server versions | 2 | 0 | 2 |
| 4. Documentation URLs | 1 | 1 | 0 |
| 5. Package versions | 0 | 0 | 0 |
| 6. Model names & pricing | 0 | 0 | 0 |
| 7. Lab pacing | 0 | 0 | 0 |
| 8. Spec Kit release | 1 | 0 | 1 |
| 9. Azure Monitor API versions | 0 | 0 | 0 |
| **Total** | **9** | **1** | **8** |

## Checks

Registry self-description, read at run time from `docs/_meta/registry.yaml`:

- Freshness threshold: could not be determined; the registry states none, so none was applied.
- Verification dates: recorded in block comments and in `last_verified` fields. The latest was 2026-12-23, in the `models:` comment; this change adds 2026-12-27 entries.
- Claim-to-file mapping: could not be determined; the registry has no structured mapping, so consumers were found by searching the repository.
- Consumers named in comments: among others, the lab10 contract test, `tests/lab25/lab25-azure.test.ts`, the Lab 25 Bicep and the Lab 27 tier0 scripts.

Limitations: this run started from the drift report, so it had no source snapshots or `manifest.json`. It could not say which watched sources failed or which manifest patterns matched nothing; the drift report says that every source was fetched and every pattern matched. Tests were not run in the agent sandbox.

### 1. Copilot CLI version

The latest stable release is 1.0.129. The floor stays as it is. Four features are confirmed only in 1.0.130 pre-releases, so no lab was changed for them:

- MCP `permissionRequest` matchers expect `server-tool` instead of `server/tool` ([1.0.130-0](https://github.com/github/copilot-cli/releases/tag/v1.0.130-0)).
- `COPILOT_GITHUB_MCP_TOKEN` authenticates the built-in GitHub MCP server separately ([1.0.130-10](https://github.com/github/copilot-cli/releases/tag/v1.0.130-10)).
- `--service-tier flex` for prompt-mode requests ([1.0.130-0](https://github.com/github/copilot-cli/releases/tag/v1.0.130-0)).
- Connector skills such as `/workiqmcp` ([1.0.130-0](https://github.com/github/copilot-cli/releases/tag/v1.0.130-0)).

### 2. gh-aw schema/features

- Report-only: the drift report lists v1.5.2, v1.5.4, v1.5.5 and v1.5.6 as new, with breaking changes in v1.5.4 and v1.5.5. `gh_aw_schema_version` was not changed.

### 3. MCP server versions

- **context7 2.2.1 → 4.9.20, applied.** The [release notes](https://github.com/upstash/context7/releases) limit the 3.0.0 change to HTTP sessions; 4.0.0 adopts the 2026-07-28 protocol revision. The stdio command and both tool names are unchanged. It needs Node.js 20.18.1 or later. The server was not run here. Files: `docs/_meta/registry.yaml`, `labs/lab05.md`.
- **filesystem, memory and sequential-thinking: pins not moved.** [v2.10.0](https://github.com/modelcontextprotocol/servers/releases) contains 2.6.0, 2.2.4 and 2.2.2. These are newer than the date-versioned pins although they sort lower. [GHSA-rppc-7pwm-qf4p](https://github.com/modelcontextprotocol/servers/security/advisories/GHSA-rppc-7pwm-qf4p) (filesystem) is fixed in 2.5.0. The packaging build needs the registry, `packaging/core/tools/package.json` and its lockfile to agree, and the npm registry was unreachable: `curl` failed with a certificate mismatch. A dated registry comment records this.

### 4. Documentation URLs

- **Copilot app telemetry, applied.** The [managed-settings reference](https://docs.github.com/en/enterprise-cloud@latest/copilot/reference/enterprise-administrators/enterprise-managed-settings) marks `telemetry` as supported for the app. The [OpenTelemetry reference](https://docs.github.com/en/copilot/reference/enterprise-administrators/opentelemetry-reference) describes one shared runtime and span tree for the CLI, the app and VS Code Agent Host sessions. Labs 21, 24 and 25, the enterprise blueprint and the Lab 21 diagram said that the app emits nothing or that this was unconfirmed.

### 5. Package versions

_No findings._ Not compared with the package registries.

### 6. Model names & pricing

_No findings._

### 7. Lab pacing

_No findings._

### 8. Spec Kit release

- **1.0.12 → 1.5.1: pin not moved.** [v1.3.0](https://github.com/github/spec-kit/releases) removed the core `/speckit.taskstoissues` command, which Lab 24's workflow, preset, tests and simulator use. A dated registry comment records this.

### 9. Azure Monitor API versions

_No findings._ Not checked in this run.

## Suggestions for Additions

- Document the four 1.0.130 features under check 1 once a stable release includes them.
- Move the three `modelcontextprotocol/servers` pins together with the packaging manifest and lockfile, filesystem first because of its advisory.
- Replace `/speckit.taskstoissues` in Lab 24, then run Labs 21-24 on the current Spec Kit release.

## Metadata

- run_date_utc: `2026-12-27T16:17:40Z`
- branch: `implement-report-109`
- registry_schema_version: `1`
- workflow: `.github/workflows/weekly-content-audit.md`
