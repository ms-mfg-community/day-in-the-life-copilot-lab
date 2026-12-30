# Self-improvement report

This report covers the 2026-12-30 run. The 2026-12-23 report is in the git history of this file.

## Summary

- **Scanned:** 4 agents, 26 skills, 0 prompt files (`.github/prompts/` has no files).
- **Drift signals found:**
  - Stale references: 2 skills
  - Contradicted by recent human corrections: 1 agent and 1 skill
  - Underused: could not be measured
  - Contradicts eval-harness conventions: 1 skill
  - Duplicated responsibility: 6 pairs, all known from the previous run
- **Direct improvements applied:** 1 agent and 4 skills. One of the five is a judgement call.
- **Consolidation candidates flagged:** 6 pairs. Nothing was deleted or merged.
- **Watched sources:** all 5 were fetched, with no gaps. The 7 new entries since the 2026-12-23 run were triaged and none needed a change here.
- **Limitations:**
  - The validator and test suite were not run in the agent sandbox. The workflow runs them after the agent exits.
  - No session or invocation telemetry is available, so signal 3 could not be measured.
  - One review comment on ms-mfg-community/day-in-the-life-copilot-lab#113 was withheld by the GitHub tool's integrity policy. Review comments were read only for that pull request and ms-mfg-community/day-in-the-life-copilot-lab#120; for the other recent ones, signal 2 rests on commit messages.
  - The hook event list in `hooks-check` matches the repository's own test, but was not confirmed against the Copilot CLI reference page.

## Findings

### 1. Stale references

| File | What was found | Evidence | Change applied |
|---|---|---|---|
| `.github/skills/consolidate-lessons/SKILL.md` | The scheduling note used `copilot /consolidate-lessons` and did not mention tool approvals | `labs/lab10.md` §10.5d uses `copilot -p` and says a non-interactive run denies any tool request that no allow rule approves. The [CLI command reference](https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-command-reference) documents `--assisted-approval` | Corrected the command, added the approval guidance and pointed to §10.5d |
| `.github/skills/mcp-index/SKILL.md` | The tool table listed `memory`, which the repository does not configure, and omitted `workiq`, which it does | `.mcp.json`, `.copilot/mcp-config.json`, the MCP table in `AGENTS.md` and `labs/lab05.md` §5.3 | Replaced the `memory` row with `workiq`, updated the description, and pointed cross-session knowledge to `.copilot/lessons/` |

### 2. Contradicted by recent human corrections

| File | What was found | Evidence | Change applied |
|---|---|---|---|
| `.github/agents/lab-studio-maintainer.agent.md` | Its boundaries offered only simulation or a quiz for content that the studio cannot run, and its rule list omitted "explain first" | Commit `4946fb5` (ms-mfg-community/day-in-the-life-copilot-lab#113) and rules 2 and 4 of `lab-studio-sync`: lead with the real tool where the workspace has it, and otherwise play back its recorded output | Added both rules |
| `.github/skills/lab-studio-sync/SKILL.md` | Rule 5 said that a lab becomes 2–5 steps | `lab06.tsx`, `lab10.tsx` and `lab27.tsx` each have six steps | Changed to 2–6 steps |

### 3. Underused

- **Finding:** no telemetry is available, so no skill can be called used or unused.
- **Change applied:** none.

### 4. Contradicts eval-harness conventions

- **File:** `.github/skills/eval-harness/SKILL.md`
- **Finding:** the skill did not mention the runner or the worked specs that the repository now has.
- **Evidence:** `labs/lab27.md` §27.1 says the skill "is guidance an agent reads, not a program a pipeline executes" and teaches Vally as the runner. The specs are in `labs/fixtures/lab27/evals/`.
- **Change applied:** added a short "Running Evals Automatically" section (judgement call). The frontmatter is unchanged, because a Lab 27 eval checks that the skill activates.

### 5. Duplicated responsibility

- **Finding:** the six pairs from the previous run still overlap. No new pair was found.
- **Change applied:** none. The boundaries stated in the previous run are still in place.

## Consolidation Candidates

A human decides on each pair. No file was deleted or merged.

| Pair | Overlap | Current boundary |
|---|---|---|
| `create-test` / `create-dotnet-test` | Both generate xUnit tests | `create-dotnet-test` is specific to ContosoUniversity; `create-test` is general |
| `tdd` / `tdd-workflow` | Both teach red-green-refactor | `tdd` is the command; `tdd-workflow` holds the detailed process |
| `tdd-workflow` / `dotnet-testing` | Both show .NET test samples | `tdd-workflow` covers the process; `dotnet-testing` covers the patterns |
| `verify` / `verification-loop` | Both run build, test and lint checks | `verify` is the command for both tracks; `verification-loop` covers .NET in depth |
| `eval` / `eval-harness` | Both describe eval-driven development | `eval` is the command; `eval-harness` explains graders and metrics |
| `code-review` skill / `code-reviewer` agent | Both review changes for quality and security | The skill is a user-invoked pre-commit check; the agent is a read-only reviewer for .NET and SQL |

## Metadata

- **Run date:** 2026-12-30 (UTC)
- **Branch:** `self-improve-2026-12-30`; the `sdlc/` prefix is added when the pull request is created.
- **Content registry `schema_version`:** 1
