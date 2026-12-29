# Weekly Content Staleness Audit

> Audit of 2026-12-27, compared with the baseline of 2026-12-20.

## Summary

| Check | Findings | Safe to apply | Needs review |
|-------|---------:|--------------:|-------------:|
| 1. Copilot CLI version | 1 | 0 | 1 |
| 2. gh-aw schema/features | 1 | 0 | 1 |
| 3. MCP server versions | 2 | 0 | 2 |
| 4. Documentation URLs | 3 | 2 | 1 |
| 5. Package versions | 0 | 0 | 0 |
| 6. Model names & pricing | 0 | 0 | 0 |
| 7. Lab pacing | 0 | 0 | 0 |
| 8. Spec Kit release | 1 | 0 | 1 |
| 9. Azure Monitor API versions | 0 | 0 | 0 |
| **Total** | **8** | **2** | **6** |

The three documentation findings are applied. No registry value changed.

## Checks

What the registry says about itself:

- **Freshness threshold:** could not be determined; the registry states none.
- **Verification dates:** recorded in comments and in `last_verified` / `*_last_verified` keys. The latest is 2026-12-23, in the `models:` comment. The latest structured key is `vally_cli_version_last_verified: 2026-12-17`.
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

- `context7` is pinned at 2.2.1; the latest is [4.9.20](https://github.com/upstash/context7/releases) (2026-12-25), two major versions ahead. Not bumped: compatibility could not be tested here.
- `modelcontextprotocol/servers` released [v2.10.0](https://github.com/modelcontextprotocol/servers/releases) on 2026-12-25. The per-package versions of `memory`, `sequential-thinking` and `filesystem` were not mapped to it, so nothing was bumped.
- The WorkIQ and Fabric server releases were not checked.

### 4. Documentation URLs

Four cited pages changed. Only the Dreaming page needed an edit; nothing in the plans, "About Copilot CLI" and Copilot Memory administration pages was found to contradict this repository. The managed-settings findings come from a separate check prompted by the JetBrains changelog entry.

- **Applied:** [Copilot Dreaming](https://docs.github.com/en/copilot/concepts/prompting-and-context/copilot-dreaming). Lab 10, its Studio counterpart and `docs/memory-decision-tree.md` now cover default session sync, default repository coverage, what drives cost, and what turning Dreaming off does not stop.
- **Applied:** [Enterprise managed settings](https://docs.github.com/en/enterprise-cloud@latest/copilot/reference/enterprise-administrators/enterprise-managed-settings). The Lab 21 matrix and figure now show `sandbox` in VS Code and `telemetry` in the Copilot app, and the matrix splits cloud sessions into sandbox and Actions rows. It also notes the JetBrains sandbox side effect from the [2026-12-24 changelog](https://github.blog/changelog/2026-12-24-automations-cron-trigger-and-more-in-copilot-for-jetbrains).
- **Applied, needs review:** Labs 24 and 25 and `docs/enterprise-harness-blueprint.md` no longer say that the Copilot app emits no client telemetry. The managed key covers the app; whether it emits the CLI's span tree is unconfirmed.

### 5. Package versions

_No findings._ Limitation: the package versions were not compared with their registries in this run.

### 6. Model names & pricing

_No findings._ Every id in `models:` is still listed as generally available, and Claude Opus 5.6 and Sonnet 5.6 (2026-12-21) are already covered.

### 7. Lab pacing

_No findings._ No pacing value changed.

### 8. Spec Kit release

- The pin is 1.0.12 (verified 2026-09-28); the latest is [v1.5.1](https://github.com/github/spec-kit/releases) (2026-12-15). Not bumped: Labs 21-24 depend on its generated files and commands, which could not be run here.

### 9. Azure Monitor API versions

_No findings._ The workspaces and tables version `2026-03-01` matches Microsoft Learn. Limitation: the other API versions were not fully checked.

## Suggestions for Additions

- When CLI 1.0.130 is stable, add the `permissionRequest` matcher change to Lab 06 and `docs/copilot-config-reference.md`, and `COPILOT_GITHUB_MCP_TOKEN` to the reference and Lab 05.
- When CLI 1.0.130 is stable, consider `--service-tier flex` for `docs/token-and-model-guide.md`.
- Find a source for the 2026-09-01 enterprise model policy date in `docs/token-and-model-guide.md`, Lab 14 and Lab 20, or remove the date.

## Metadata

- run_date_utc: `2026-12-27T16:03:45Z`
- branch: `sdlc/weekly-audit-2026-12-27`
- registry_schema_version: `1`
- workflow: `.github/workflows/weekly-content-audit.md`
