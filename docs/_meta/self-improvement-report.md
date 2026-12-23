# Self-improvement report

## Summary

- **Scanned:** 4 agents, 26 skills, 0 prompt files (`.github/prompts/` does not exist; the prompts were migrated to skills).
- **Drift signals found:**
  - Stale references: 15 files (14 skills and `README.md`)
  - Contradicted by recent human corrections: 3 skills (wording only)
  - Underused: could not be measured
  - Contradicts eval-harness conventions: could not be checked, no eval-harness directory exists
  - Duplicated responsibility: 6 pairs
- **Direct improvements applied:** 18 skills and one `README.md` row. No agent file was changed.
- **Consolidation candidates flagged:** 6 pairs. Nothing was deleted or merged.
- **Baseline:** none. This run records the first watch index, so it triaged the latest entries of each source, 35 in total.
- **Triage:** 22 of the 35 entries are not relevant, or are navigation links or duplicates of another entry.
- **Watched sources:** all 5 were fetched. No possible gaps were reported.
- **Not run:** the edited C# samples and commands were checked by reading the code. None was compiled or executed.

## Findings

### 1. Stale references

Evidence is the current repository tree unless a link is given.

| File | What was found | Change applied |
|---|---|---|
| `.github/skills/consolidate-lessons/SKILL.md` | Three relative links resolved to the wrong directory | Corrected the depth of the links |
| `.github/skills/skill-create/SKILL.md` | Two relative links resolved to the wrong directory | Corrected the depth of the links |
| `.github/skills/cost-check/SKILL.md`, `.github/skills/orchestrator-rubric/SKILL.md` | Both named a `strategic-compact` skill that does not exist | Named the built-in [`/compact`](https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-command-reference) command |
| `.github/skills/handoff/SKILL.md`, `.github/skills/create-epic/SKILL.md` | Both named `docs/SESSION_HANDOFFS/`, which does not exist | Changed to the existing `docs/handoffs/` |
| `.github/skills/coding-standards/SKILL.md` | `IStudentRepository`, `Entities/` and `Repositories/` do not exist. Entity keys are `ID`, not `Id`. A sample ran parallel queries over repositories that share one `SchoolContext`, which [EF Core does not support](https://learn.microsoft.com/ef/core/dbcontext-configuration/#avoiding-dbcontext-threading-issues) | Used the real types and folders, replaced the parallel sample with sequential awaits, and added a note that separates real types from illustrative ones |
| `.github/skills/dotnet-testing/SKILL.md` | Samples used a one-argument controller constructor, the EF in-memory provider, service methods that do not exist and an incorrect expected result for a null id | Rewrote the samples against `StudentsController`, `CustomWebApplicationFactory`, `BaseIntegrationTest`, the service interfaces and the NUnit Playwright project |
| `.github/skills/tdd-workflow/SKILL.md` | Samples used types and a test tree that do not exist; commands did not name a project | Rewrote the samples and the test tree, and qualified the commands |
| `.github/skills/eval-harness/SKILL.md` | A grader checked `StudentService.cs`, which does not exist; the regression command did not name a project | Pointed the grader at `StudentsController.cs` and qualified the command |
| `.github/skills/create-dotnet-test/SKILL.md` | The template passed one constructor argument, which matches no entity controller (`StudentsController` takes three), and expected `NotFound` for a null id where the code returns `BadRequest` | Corrected the template, the expected result and the test folders |
| `.github/skills/create-test/SKILL.md` | The integration sample bypassed the shared test factory | Used `BaseIntegrationTest` and an authenticated client |
| `.github/skills/test-coverage/SKILL.md` | Listed only generic npm commands and a report path at the repository root | Added the .NET and Node commands and their report paths |
| `.github/skills/verify/SKILL.md` | Steps named no commands. The description and output promised a secret scan that had no step | Added commands for both tracks and a Secret Scan step |
| `README.md` | The skills row named `security-review` and `frontend-patterns`, which do not exist | Named `dotnet-testing` and `eval-harness` instead |

### 2. Contradicted by recent human corrections

- **Finding:** `commit`, `tdd` and `consolidate-lessons` still called themselves prompts.
- **Evidence:** commit `4d1f53b` states that migrated prompts are skills run as `/name`.
- **Change applied:** the three files now say "skill".
- **Limit:** review comments on ms-mfg-community/day-in-the-life-copilot-lab#65, ms-mfg-community/day-in-the-life-copilot-lab#87 and ms-mfg-community/day-in-the-life-copilot-lab#90 were withheld by the GitHub tool's integrity policy. This signal rests on commit messages only.

### 3. Underused

- **Finding:** no session or invocation telemetry is available, so no skill can be called used or unused.
- **Proxy checked:** which labs name the four main .NET and evaluation skills. `dotnet-testing` appears in Labs 4 and 27, `eval-harness` in Labs 19 and 27, and `coding-standards` in Lab 4. `tdd-workflow` appears in no lab text, only in a Lab 27 eval fixture and the README skills table.
- **Change applied:** `tdd` and `dotnet-testing` now point to `tdd-workflow`.

### 4. Contradicts eval-harness conventions

- **Finding:** the repository has no eval-harness directory, so there is no rubric to cross-check.
- **Change applied:** none under this signal. The stale grader in the `eval-harness` skill is listed under signal 1.

### 5. Duplicated responsibility

- **Finding:** six pairs cover closely related scope. They are listed under Consolidation Candidates.
- **Change applied:** at least one file in each pair now states how it differs from the other.

## Consolidation Candidates

A human decides on each pair. No file was deleted or merged.

| Pair | Overlap | Boundary now stated |
|---|---|---|
| `create-test` / `create-dotnet-test` | Both generate xUnit tests | `create-dotnet-test` is specific to ContosoUniversity; `create-test` is general |
| `tdd` / `tdd-workflow` | Both teach red-green-refactor | `tdd` is the command; `tdd-workflow` holds the detailed process |
| `tdd-workflow` / `dotnet-testing` | Both show .NET test samples | `tdd-workflow` covers the process; `dotnet-testing` covers the patterns |
| `verify` / `verification-loop` | Both run build, test and lint checks | `verify` is the command for both tracks; `verification-loop` covers .NET in depth |
| `eval` / `eval-harness` | Both describe eval-driven development | `eval` is the command; `eval-harness` explains graders and metrics |
| `code-review` skill / `code-reviewer` agent | Both review changes for quality and security | The skill is a user-invoked pre-commit check; the agent is a read-only reviewer for .NET and SQL |

## Metadata

- **Run date:** 2026-12-23 (UTC)
- **Branch:** `self-improve-2026-12-23` (the `sdlc/` prefix is added when the pull request is created)
- **Content registry `schema_version`:** 1
