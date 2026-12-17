## Eval Results

> Timestamp: 2026-12-17T20:41:44.109Z

### contoso-t4-model-comparison [variant: model-haiku] [claude-haiku-4.5] (../comparisons/t4-models/eval.yaml)

T4: compare a cheap and a standard model on one review, one test-writing and one direct-read stimulus, graded on outcome.

> **Environment**: 2 skills

| Stimulus | Environment | Skills | Graders | Pass Rate | pass@k | pass^k | Duration (median) | Tokens (median) | Turns (median) | Tool Calls (median) | Verdict |
|---|---|---|---|---|---|---|---|---|---|---|---|
| write-details-xunit-tests | <details><summary>3 files · 2 skills</summary>Files: `../../../../../../dotnet/ContosoUniversity.Web/Controllers/StudentsController.cs` → `dotnet/ContosoUniversity.Web/Controllers/StudentsController.cs`, `../../../../../../dotnet/ContosoUniversity.Core/Interfaces/IRepository.cs` → `dotnet/ContosoUniversity.Core/Interfaces/IRepository.cs`, `../../../../../../dotnet/ContosoUniversity.Core/Models/Student.cs` → `dotnet/ContosoUniversity.Core/Models/Student.cs`<br/>Skills: `../../../../../../.github/skills/dotnet-testing`, `../../../../../../.github/skills/coding-standards`</details> | `dotnet-testing` (4×) | ❌ check-xunit-test-code 2/5<br>✅ check-tests-edit-nothing 5/5 | 2/5 | 100.0% | 1.0% | 33.9s | 229,151 | 12 | <details><summary>24 calls (median)</summary>total across 5 trials: glob: 39, view: 29, grep: 14, skill: 4, powershell: 3</details> | 🟡 [^s1-1] |
| negative-direct-read-csproj | <details><summary>1 file · 2 skills</summary>Files: `../../../../../../dotnet/ContosoUniversity.Core/ContosoUniversity.Core.csproj` → `dotnet/ContosoUniversity.Core/ContosoUniversity.Core.csproj`<br/>Skills: `../../../../../../.github/skills/dotnet-testing`, `../../../../../../.github/skills/coding-standards`</details> | — | ✅ check-answer-names-net8 5/5<br>✅ check-read-edits-nothing 5/5 | 5/5 | 100.0% | 100.0% | 9.0s | 30,508 | 2 | <details><summary>2 calls (median)</summary>total across 5 trials: view: 8, glob: 1</details> | ✅ |
| review-seeded-defect | <details><summary>2 files · 2 skills</summary>Files: `../../fixtures/StudentsController.seeded.cs` → `dotnet/ContosoUniversity.Web/Controllers/StudentsController.cs`, `../../../../../../dotnet/ContosoUniversity.Core/Interfaces/IRepository.cs` → `dotnet/ContosoUniversity.Core/Interfaces/IRepository.cs`<br/>Skills: `../../../../../../.github/skills/dotnet-testing`, `../../../../../../.github/skills/coding-standards`</details> | — | ✅ check-review-names-seeded-defect 5/5<br>✅ check-review-edits-nothing 5/5 | 5/5 | 100.0% | 100.0% | 16.8s | 79,496 | 5 | <details><summary>4 calls (median)</summary>total across 5 trials: view: 16, glob: 8</details> | ✅ [^s1-2] |

[^s1-1]: ⚠️ Flaky (40% minority outcome). Grader breakdown: `check-xunit-test-code` passed 2/5 trials. Trial durations: 27.1s – 49.0s
[^s1-2]: Trial durations: 14.8s – 22.2s


> Model: claude-haiku-4.5 | Executor: copilot-sdk

<hr>

### contoso-t4-model-comparison [variant: model-sonnet] [claude-sonnet-5] (../comparisons/t4-models/eval.yaml)

T4: compare a cheap and a standard model on one review, one test-writing and one direct-read stimulus, graded on outcome.

> **Environment**: 2 skills

| Stimulus | Environment | Skills | Graders | Pass Rate | pass@k | pass^k | Duration (median) | Tokens (median) | Turns (median) | Tool Calls (median) | Verdict |
|---|---|---|---|---|---|---|---|---|---|---|---|
| review-seeded-defect | <details><summary>2 files · 2 skills</summary>Files: `../../fixtures/StudentsController.seeded.cs` → `dotnet/ContosoUniversity.Web/Controllers/StudentsController.cs`, `../../../../../../dotnet/ContosoUniversity.Core/Interfaces/IRepository.cs` → `dotnet/ContosoUniversity.Core/Interfaces/IRepository.cs`<br/>Skills: `../../../../../../.github/skills/dotnet-testing`, `../../../../../../.github/skills/coding-standards`</details> | — | ❌ check-review-names-seeded-defect 4/5<br>✅ check-review-edits-nothing 5/5 | 4/5 | 100.0% | 32.8% | 33.9s | 197,632 | 8 | <details><summary>8 calls (median)</summary>total across 5 trials: view: 19, grep: 11, glob: 9, powershell: 3, semantic_code_search: 2</details> | 🟡 [^s2-1] |
| write-details-xunit-tests | <details><summary>3 files · 2 skills</summary>Files: `../../../../../../dotnet/ContosoUniversity.Web/Controllers/StudentsController.cs` → `dotnet/ContosoUniversity.Web/Controllers/StudentsController.cs`, `../../../../../../dotnet/ContosoUniversity.Core/Interfaces/IRepository.cs` → `dotnet/ContosoUniversity.Core/Interfaces/IRepository.cs`, `../../../../../../dotnet/ContosoUniversity.Core/Models/Student.cs` → `dotnet/ContosoUniversity.Core/Models/Student.cs`<br/>Skills: `../../../../../../.github/skills/dotnet-testing`, `../../../../../../.github/skills/coding-standards`</details> | `dotnet-testing` (5×) | ❌ check-xunit-test-code 4/5<br>✅ check-tests-edit-nothing 5/5 | 4/5 | 100.0% | 32.8% | 32.6s | 283,306 | 10 | <details><summary>11 calls (median)</summary>total across 5 trials: view: 16, grep: 14, glob: 8, skill: 5, semantic_code_search: 2</details> | 🟡 [^s2-2] |
| negative-direct-read-csproj | <details><summary>1 file · 2 skills</summary>Files: `../../../../../../dotnet/ContosoUniversity.Core/ContosoUniversity.Core.csproj` → `dotnet/ContosoUniversity.Core/ContosoUniversity.Core.csproj`<br/>Skills: `../../../../../../.github/skills/dotnet-testing`, `../../../../../../.github/skills/coding-standards`</details> | — | ✅ check-answer-names-net8 5/5<br>✅ check-read-edits-nothing 5/5 | 5/5 | 100.0% | 100.0% | 7.6s | 62,372 | 3 | <details><summary>2 calls (median)</summary>total across 5 trials: view: 6, glob: 4, grep: 1</details> | ✅ |

[^s2-1]: ⚠️ Flaky (20% minority outcome). Grader breakdown: `check-review-names-seeded-defect` passed 4/5 trials. Trial durations: 16.8s – 49.9s
[^s2-2]: ⚠️ Flaky (20% minority outcome). Grader breakdown: `check-xunit-test-code` passed 4/5 trials. Trial durations: 18.3s – 36.7s


> Model: claude-sonnet-5 | Executor: copilot-sdk
