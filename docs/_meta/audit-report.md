# Weekly Content Staleness Audit

> Generated for drift report #98 (copilot-lab, 2026-12-20). Structure follows `docs/_meta/audit-report.template.md`.

## Summary

| Check | Findings | Safe to apply | Needs review |
|-------|---------:|--------------:|-------------:|
| 1. Copilot CLI version | 0 | 0 | 0 |
| 2. gh-aw schema/features | 2 | 0 | 2 |
| 3. MCP server versions | 0 | 0 | 0 |
| 4. Documentation URLs | 1 | 1 | 0 |
| 5. Package versions | 0 | 0 | 0 |
| 6. Model names & pricing | 6 | 5 | 1 |
| 7. Lab pacing | 0 | 0 | 0 |
| 8. Spec Kit release | 0 | 0 | 0 |
| 9. Azure Monitor API versions | 0 | 0 | 0 |
| **Total** | **9** | **6** | **3** |

## Checks

Registry self-description, read at run time from `docs/_meta/registry.yaml`:

- Freshness threshold: no explicit threshold is stated in the registry, so none was applied.
- Verification dates: recorded in the comments above each block. The latest is now 2026-12-20, in the `models:` block.
- Claim-to-file mapping: the registry has no structured mapping, so consumers were found by searching the repository.
- Consumers named in comments: the lab10 contract test and `model_default_availability_policy`. Other consumers found by search are listed in the findings below.

### 1. Copilot CLI version

_No findings._ The drift report raised nothing for the CLI version floor.

### 2. gh-aw schema/features

- `github/gh-aw` v1.5.0 and v1.4.13 are released. `gh_aw_schema_version` is report-only, so it stays at its current value. The weekly audit's own lock was refreshed with that existing pin after its contract changed; the compiler upgrade remains **needs review** by a maintainer.

### 3. MCP server versions

_No findings._

### 4. Documentation URLs

- The drift report lists 43 changed pages. I could not diff them because no baseline snapshot is available in this run, so I spot-checked the one a lab depends on most.
  - Page: <https://docs.github.com/en/copilot/reference/hooks-reference>.
  - It still documents `permissionDecision` `allow`/`deny`/`ask`, `permissionDecisionReason` and `modifiedArgs`, which matches `labs/lab-copilot-cli-extensions.md`.
  - It also states that command-hook timeouts always fail open, `preToolUse` included. The lab did not say this, so I added a note to §4.2 of `labs/lab-copilot-cli-extensions.md`.

### 5. Package versions

_No findings._

### 6. Model names & pricing

Source: <https://docs.github.com/en/copilot/reference/ai-models/supported-models>, checked 2026-12-20.

- Retired upstream:
  - `gpt-5-mini`, `gpt-5.4-mini` and `gpt-5.4` on 2026-10-19.
  - `claude-opus-5` on 2026-11-16.
  - `claude-haiku-4.5` and `grok-4.6` on 2026-12-14.
- `models:` tier heads moved to current models:
  - cheap: `claude-haiku-5.5` / `gpt-6-luna`
  - premium: `claude-opus-5.5`
  - `grok-4.7` added to premium
  - `claude-sonnet-5.5`, `gpt-6-sol` and `gpt-6.2-sol` added to standard; [GPT-6.2 Sol's GA announcement](https://github.blog/changelog/2026-11-17-openais-gpt-6-2-astra-and-gpt-6-2-sol-now-available/) confirms the latter.
- Consumers aligned:
  - Lab 13 and Lab 27, including the default `MODEL` in the Lab 27 fixture, its studio counterpart and the simulator.
  - Lab 24 fixtures, simulator, tests and diagrams.
  - Workshop slides, the speaker script and the presenter script.
  - `docs/token-and-model-guide.md`, including the Retired table.
- **Applied after #97 review:** the six retired ids are recorded in `retired_models`, never in selectable tiers. `gpt-5-mini` remains only in recorded Lab 27 Studio/evaluation fixtures, not live defaults; `gpt-5.4` appears only in explanatory workflow comments, not `model:` fields. The weekly audit contract now permits source-verified model retirement/GA updates and requires tier-based dispatch consumers to stay in sync.
- **Needs review (historical exception):** `workshop/site/hackathon.html` is pinned by a SHA-256 guard (`tests/spa/hackathon-untouched.test.ts`) and still names retired models; it is not a live dispatch default.

### 7. Lab pacing

_No findings._

### 8. Spec Kit release

_No findings._

### 9. Azure Monitor API versions

_No findings._

## Suggestions for Additions

- Retire or refresh `workshop/site/hackathon.html` through its retirement record, so that it stops naming retired models.

## Metadata

- run_date_utc: `2026-12-20T11:38:32Z`
- branch: `implement-report-98`
- registry_schema_version: `1`
- workflow: `.github/workflows/weekly-content-audit.md`

### #97 integration decisions

- **Ported:** `.github/workflows/weekly-content-audit.md` and its compiled
  `.lock.yml`, plus `tests/workflows/weekly-audit-dry-run.test.ts`. The #97
  audit actually applied source-verified registry/guide model updates, so its
  contract must describe that upkeep rather than claim it is report-only.
- **Ported:** `tests/docs/token-guide-covers-all-models.test.ts`,
  `tests/lab-structure/lab13-contract.test.ts`,
  `tests/lab-structure/lab27-contract.test.ts` and
  `tests/prompts/github-config-hygiene.test.ts`. Retired ids are separate
  from selectable tiers; live Lab 13/27 examples are guarded, and workflow
  comments are distinguished from model fields.
- **Ported:** `lab-studio/server/tests/lab27-step.test.ts`'s updated card
  hashes and a guard for the real fixture; the `gpt-6-luna` source change
  was intentional, not fixture drift. The registry and guide also retain
  #97's retired compatibility rationale, `gpt-6.2-sol` and historical
  retirement rows, while preserving #99's `gpt-6-sol` and `gpt-5.6-luna`.
- **Already present, not re-applied:** the shared Lab 24 fixtures, simulator,
  tests and diagrams; the Lab 13/27 live successors; and the correct Vally
  capitalization in #99.
- **Not copied wholesale:** #97's `docs/_meta/audit-report.md` describes a
  different weekly-audit baseline and suggestions. This report remains the
  #98 implementation report; the applicable #97 reviewed corrections are
  incorporated above.
- **Not ported:** #97's older versions of `docs/workshop/presenter-script.md`,
  `labs/lab-copilot-cli-extensions.md`, `workshop/slides/30-module-3.md`,
  `workshop/slides/60-module-6.md` and
  `workshop/speaker-scripts/module-06-a2a-tmux.md`. Those improvements were
  already present only in #99 and are preserved here.
