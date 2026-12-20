<!--
  Audit report template — consumed by .github/workflows/weekly-content-audit.md.
  The agent must populate this file at docs/_meta/audit-report.md preserving the
  section order and headings below. Tests in tests/workflows/audit-report-format.test.ts
  pin this schema; do not rename sections without updating the tests.
-->

# Weekly Content Staleness Audit

> Generated automatically by `.github/workflows/weekly-content-audit.md`.

## Summary

Baseline: watch index of run 44095580412 (2026-11-17). Since then the watched sources list 1061 new entries (GitHub changelog, its two feeds, `github/gh-aw` releases and `github/copilot-cli` releases), all of them triaged, and 43 cited docs.github.com pages whose text changed. No watched source failed to fetch. This run updates the `models:` catalogue in `docs/_meta/registry.yaml` and `docs/token-and-model-guide.md` to match upstream retirements and GA announcements. It flags the remaining consumers of retired model ids for review.

| Check | Findings | Safe to apply | Needs review |
|-------|---------:|--------------:|-------------:|
| 1. Copilot CLI version | 1 | 0 | 0 |
| 2. gh-aw schema/features | 2 | 0 | 2 |
| 3. MCP server versions | 0 | 0 | 0 |
| 4. Documentation URLs | 1 | 0 | 1 |
| 5. Package versions | 0 | 0 | 0 |
| 6. Model names & pricing | 4 | 2 | 2 |
| 7. Lab pacing | 0 | 0 | 0 |
| 8. Spec Kit release | 0 | 0 | 0 |
| 9. Azure Monitor API versions | 0 | 0 | 0 |
| **Total** | **8** | **2** | **5** |

## Checks

Registry read-outs (determined from `docs/_meta/registry.yaml` itself):

1. **Freshness threshold:** none stated. The `audit:` block sets only `draft_pr_if_changes_exceed: 25` and `broken_link_retries: 2`. No maximum age for a verification date could be determined.
2. **Verification dates:** recorded per key in `*_last_verified` / `last_verified` fields and in dated comments. Before this run the latest was 2026-11-24 (the vally entry). This run adds a 2026-12-20 note to the `models:` comment.
3. **Claim-to-file mapping:** no structured mapping exists. Consumers are named only in comments, so the consumers of the model catalogue were found by searching the repository.
4. **Consumers named in comments:** `scripts/preflight.{sh,ps1}`; Labs 05, 10, 12, 14, 17, 20 and 21–27; `labs/fixtures/lab25`, `labs/fixtures/lab27`; `workshop/curriculum.md`; `tests/lab-structure/lab10-contract.test.ts`; `tests/workshop/time-budget.test.ts`; `tests/content-currency/registry-consumed.test.ts`.

Limitations:

- Both changelog feeds list only their 10 newest entries, none of which the baseline knew. The gap they leave (2026-11-17 to 2026-12-17) is covered by the HTML changelog snapshot, which reaches back past the baseline; the entries of that period were triaged from it.
- The 43 changed cited pages were snapshotted without the baseline text, so this run could not diff them line by line. Pages tied to the model catalogue were re-read; the rest are listed under check 4 for review.
- No package-manifest pattern failed to match. `package.json`, `node/package.json` and five `.csproj` files were snapshotted.

### 1. Copilot CLI version

- `github/copilot-cli` released 1.0.113 through 1.0.129 since the baseline. `copilot_cli_version_floor` (1.0.82) is a **minimum**, and none of these releases raises the version a lab needs, so the floor stays. Notable for future lab steps: saved folder access with `/add-dir <dir> --save`, `/list-dirs` and `/remove-dir` (1.0.129); Agent Plugins 1.1 with MCP profiles (1.0.128); `copilot sessions list --json`; and programmatic tool calling opt-in in `/settings`. See Suggestions.

### 2. gh-aw schema/features

- `github/gh-aw` released v1.3.1 through v1.5.0 (2026-12-18). `gh_aw_schema_version` is report-only and stays at `0.86.2`.
- v1.4.13 turns provider-hosted web access off by default, and ships with firewall v0.29.30. Labs that rely on agent web access in gh-aw workflows should be checked when the pin is next raised.

### 3. MCP server versions

_No findings._ No release in the work list changes an MCP server that the registry pins. Not re-verified beyond the work list this run.

### 4. Documentation URLs

- The text changed on 43 cited docs.github.com pages, for example `hooks-reference` (49 citations), `custom-agents-configuration` (28), `add-mcp-servers` (13), `cli-command-reference` (12) and `add-skills` (10). None of them redirected or failed. Their changes were not diffed against the baseline (see Limitations), so each needs a review against the labs that cite it.

### 5. Package versions

_No findings._ Not re-verified beyond the snapshotted manifests this run.

### 6. Model names & pricing

Sources:

- The "Model retirement history" table of <https://docs.github.com/en/copilot/reference/ai-models/supported-models>, fetched 2026-12-20.
- The changelog deprecation post of 2026-12-18.
- The changelog GA posts: Claude Haiku 5.5 (2026-10-07), Claude Sonnet 5.5 (2026-09-28), Claude Opus 5.5 (2026-09-22), GPT-6 Sol / Luna (2026-09-22), GPT-6.2 Sol / Astra (2026-11-17) and Grok 4.7 (2026-09-21).

Findings:

- **Retired upstream:**
  - `gpt-5-mini`, `gpt-5.4` and `gpt-5.4-mini` on 2026-10-19.
  - `claude-opus-5` on 2026-11-16.
  - `claude-haiku-4.5` and `grok-4.6` on 2026-12-14. Haiku 4.5 remains available only on annual Copilot Pro / Pro+ plans.

  **Applied:** dropped `gpt-5.4-mini` and `grok-4.6` from `models:` and moved them to the guide's Retired table. Kept the other four, annotated as retired, because `.github/` files name `gpt-5.4` and `gpt-5-mini`, and the Lab 24 fixtures and lab-studio parity tests resolve `models.cheap[0]` and `models.premium[0]` to `claude-haiku-4.5` and `claude-opus-5`.
- **Successors GA:** **Applied:** added `claude-haiku-5.5` and `gpt-6-luna` to cheap, `claude-sonnet-5.5` and `gpt-6.2-sol` to standard, and `claude-opus-5.5` and `grok-4.7` to premium. Updated `docs/token-and-model-guide.md` to match.
- **Needs review — labs and workshop still pin retired ids:**
  - `labs/lab13.md` pins `claude-haiku-4.5` and `gpt-5-mini`; `labs/lab27.md` pins `gpt-5-mini`.
  - `workshop/slides/30-module-3.md` names `claude-opus-4.7`, `claude-haiku-4.5` and `gpt-5-mini`; `workshop/slides/60-module-6.md` names retired ids too.
  - `workshop/speaker-scripts/module-06-a2a-tmux.md` names `claude-opus-4.7`.
  - `docs/workshop/presenter-script.md` lists Claude Haiku 4.5 under the Free tier.
- **Needs review — tier[0] swap:** making `claude-haiku-5.5` and `claude-opus-5.5` the first ids of their tiers needs coordinated changes to `lab-studio/client/src/labs/sims/lab24/fixture-task.ts`, `lab-studio/server/src/sim-terminal.ts`, `tests/labs/studio-sim-lab24.mjs`, the Lab 24 SVGs and tests. Workflow files under `.github/` that name `gpt-5.4` and `gpt-5-mini` must be updated before those ids can leave the registry; this upkeep may not edit `.github/`.

### 7. Lab pacing

_No findings._ No source in the work list bears on lab timings.

### 8. Spec Kit release

_No findings._ Spec Kit is not a watched source this run, so it was not re-verified.

### 9. Azure Monitor API versions

_No findings._ Azure Monitor is not a watched source this run, so it was not re-verified.

## Suggestions for Additions

- Lab 10 or Lab 15 could add a step on saving folder access across sessions with `/add-dir <dir> --save`, `/list-dirs` and `/remove-dir` (Copilot CLI 1.0.129, 2026-12-18).
- Lab 11 or Lab 21 could add a note on Agent Plugins 1.1 (portable hooks and skills, MCP profiles and extensions, Copilot CLI 1.0.128).
- `docs/token-and-model-guide.md` could cover GPT-6.3 Astra (GA 2026-12-11) and MAI Code 2 (GA 2026-11-17) once a tier is chosen for them.
- A Lab 17 governance note could cover GitHub Apps trusting Actions workflows as federated (OIDC) credentials (public preview, 2026-12-18).

## Metadata

- run_date_utc: `2026-12-20T11:14:00Z`
- branch: `weekly-audit-2026-12-20` (opened as `sdlc/weekly-audit-2026-12-20`)
- registry_schema_version: `1`
- workflow: `.github/workflows/weekly-content-audit.md`
