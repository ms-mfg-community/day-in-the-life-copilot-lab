# Self-improvement report

## Summary

This run implements drift report #101. It worked through that report's six open
items and did not repeat the full scan, so the scan counts and signal totals
below are the ones the drift run recorded on the same day.

- **Scanned (by the drift run):** 4 agents, 26 skills, 0 prompt files
  (`.github/prompts/` does not exist).
- **Drift signals found (by the drift run):**
  - Stale references: 15 files
  - Contradicted by recent human corrections: 3 skills
  - Underused: could not be measured
  - Contradicts eval-harness conventions: could not be checked
  - Duplicated responsibility: 6 pairs
- **Direct improvements applied by this run:** 3 of the 6 items.
  - Claude Opus 5.6 and Claude Sonnet 5.6 added to the model registry and guide,
    with the Opus 5.6 availability exception also taught in Lab 17.
  - A note on GitHub Apps workload federation added to Lab 08.
  - The Codecov step in the `tdd-workflow` skill updated.
- **Not applied:** 3 of the 6 items (retired models, Gemini Helium, gh-aw
  upgrade). The reasons are under Findings.
- **Consolidation candidates flagged:** 6 pairs. Nothing was deleted or merged.
- **Limitations:**
  - The validator and test suite were not run in the agent sandbox. They run
    after the agent exits.
  - `github.github.io`, which hosts the gh-aw documentation, could not be
    fetched: `SSL: certificate subject name 'awf-sni-guard.invalid' does not
    match target hostname 'github.github.io'`. The gh-aw statement in Lab 08
    rests on the gh-aw repository's documentation as served by Context7.

## Findings

### 1. Stale references

| File | Finding | Evidence | Change |
| --- | --- | --- | --- |
| `.github/skills/tdd-workflow/SKILL.md` | The CI sample used `codecov/codecov-action@v3` with no token | The [action's README](https://github.com/codecov/codecov-action) says v4 ended tokenless uploads except for pull requests from forks of public repositories; the [latest release](https://github.com/codecov/codecov-action/releases) is v7.1.1 | Now `@v7` with `token: ${{ secrets.CODECOV_TOKEN }}` |
| `docs/_meta/registry.yaml`, `docs/token-and-model-guide.md` | Two generally available models were missing | [Changelog, 2026-12-21](https://github.blog/changelog/2026-12-21-claude-opus-5-6-and-claude-sonnet-5-6-in-github-copilot); both ids are in the `task` tool's model enum of Copilot CLI 1.0.103 | `claude-sonnet-5.6` appended to `standard`, `claude-opus-5.6` to `premium` |
| `labs/lab17.md`, `lab-studio/client/src/labs/lab17.tsx` | The default-on policy section did not cover a generally available model that is off by default | Same changelog, "Enabling access" | Opus 5.6 exception added |
| `labs/lab08.md`, `lab-studio/client/src/labs/lab08.tsx` | Keyless GitHub App authentication from Actions was not covered | [Changelog, 2026-12-18](https://github.blog/changelog/2026-12-18-github-apps-now-trust-actions-workflows-as-credentials/) and [documentation](https://docs.github.com/en/actions/how-tos/secure-your-work/security-harden-deployments/workload-federation-in-github-apps) | Public preview note added to section 8.4 and to the Studio run step |

Not applied:

- **Retired models.** The [supported models page](https://docs.github.com/en/copilot/reference/ai-models/supported-models)
  confirms the retirement dates of `gpt-5-mini`, `gpt-5.4-mini`, `gpt-5.4`,
  `claude-opus-5`, `claude-haiku-4.5` and `grok-4.6`. #97 and #99 already
  propose different replacements, and a human has to choose between them.
- **Gemini Helium.** It is generally available, but no source that was read gives
  its exact Copilot CLI id, and adding a first Gemini model is a curation choice.
- **gh-aw upgrade from 0.86.2.** It changes `gh_aw_schema_version` and
  `.github/workflows/`, which this automation must not touch.

The drift run's other stale references are corrected in #100.

### 2. Contradicted by recent human corrections

No new change. The three skills that the drift run found (`commit`, `tdd` and
`consolidate-lessons`) are corrected in #100.

### 3. Underused

No session or invocation telemetry is available, so no skill can be called used
or unused.

### 4. Contradicts eval-harness conventions

The repository has no eval-harness directory, so there is no rubric to
cross-check.

### 5. Duplicated responsibility

No new change. The drift run found the six pairs listed below.

## Consolidation Candidates

These pairs come from the drift run. A human decides on each one.

| Pair | Overlap |
| --- | --- |
| `create-test` / `create-dotnet-test` | Both generate xUnit tests |
| `tdd` / `tdd-workflow` | Both teach red-green-refactor |
| `tdd-workflow` / `dotnet-testing` | Both show .NET test samples |
| `verify` / `verification-loop` | Both run build, test and lint checks |
| `eval` / `eval-harness` | Both describe eval-driven development |
| `code-review` skill / `code-reviewer` agent | Both review changes for quality and security |

## Metadata

- **Run date:** 2026-12-23 (UTC)
- **Branch:** `implement-report-101` (the `sdlc/` prefix is added when the pull request is created)
- **Content registry `schema_version`:** 1
