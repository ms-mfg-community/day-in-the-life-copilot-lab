## Eval Results

> Timestamp: 2026-12-17T20:45:15.017Z

### contoso-t6-skill-value-add [variant: skill-baseline] [claude-haiku-4.5] (../comparisons/t6-skill/eval.yaml)

T6: the same test-writing and EF Core stimuli with and without the dotnet-testing skill, graded on the code and answers delivered.

> **Environment**: 4 files · 1 skill

| Stimulus | Environment | Graders | Pass Rate | pass@k | pass^k | Duration (median) | Tokens (median) | Turns (median) | Tool Calls (median) | Verdict |
|---|---|---|---|---|---|---|---|---|---|---|
| write-details-xunit-tests | <details><summary>4 files · 1 skill</summary>Files: `../../../../../../dotnet/ContosoUniversity.Web/Controllers/StudentsController.cs` → `dotnet/ContosoUniversity.Web/Controllers/StudentsController.cs`, `../../../../../../dotnet/ContosoUniversity.Core/Interfaces/IRepository.cs` → `dotnet/ContosoUniversity.Core/Interfaces/IRepository.cs`, `../../../../../../dotnet/ContosoUniversity.Core/Models/Student.cs` → `dotnet/ContosoUniversity.Core/Models/Student.cs`, `../../../../../../dotnet/ContosoUniversity.Infrastructure/Data/SchoolContext.cs` → `dotnet/ContosoUniversity.Infrastructure/Data/SchoolContext.cs`<br/>Skills: `/workspace/contoso-university/.github/skills/lab-studio-sync`</details> | ❌ check-xunit-test-code 1/5<br>✅ check-tests-skill-rules 5/5 | 1/5 | 100.0% | 0.0% | 32.3s | 177,602 | 10 | <details><summary>11 calls (median)</summary>total across 5 trials: view: 28, glob: 24, grep: 5</details> | 🟡 [^s1-1] |
| negative-ef-core-question | <details><summary>4 files · 1 skill</summary>Files: `../../../../../../dotnet/ContosoUniversity.Web/Controllers/StudentsController.cs` → `dotnet/ContosoUniversity.Web/Controllers/StudentsController.cs`, `../../../../../../dotnet/ContosoUniversity.Core/Interfaces/IRepository.cs` → `dotnet/ContosoUniversity.Core/Interfaces/IRepository.cs`, `../../../../../../dotnet/ContosoUniversity.Core/Models/Student.cs` → `dotnet/ContosoUniversity.Core/Models/Student.cs`, `../../../../../../dotnet/ContosoUniversity.Infrastructure/Data/SchoolContext.cs` → `dotnet/ContosoUniversity.Infrastructure/Data/SchoolContext.cs`<br/>Skills: `/workspace/contoso-university/.github/skills/lab-studio-sync`</details> | ✅ check-answer-explains-enrollment 5/5<br>✅ check-no-studio-sync-on-ef-core 5/5 | 5/5 | 100.0% | 100.0% | 27.1s | 214,228 | 13 | <details><summary>12 calls (median)</summary>total across 5 trials: view: 23, glob: 12, grep: 10, powershell: 9</details> | ✅ [^s1-2] |

[^s1-1]: ⚠️ Flaky (20% minority outcome). Grader breakdown: `check-xunit-test-code` passed 1/5 trials. Trial durations: 25.9s – 41.7s
[^s1-2]: Trial durations: 16.5s – 40.7s


> Model: claude-haiku-4.5 | Executor: copilot-sdk

<hr>

### contoso-t6-skill-value-add [variant: skill-with-dotnet-testing] [claude-haiku-4.5] (../comparisons/t6-skill/eval.yaml)

T6: the same test-writing and EF Core stimuli with and without the dotnet-testing skill, graded on the code and answers delivered.

> **Environment**: 4 files · 2 skills

| Stimulus | Environment | Skills | Graders | Pass Rate | pass@k | pass^k | Duration (median) | Tokens (median) | Turns (median) | Tool Calls (median) | Verdict |
|---|---|---|---|---|---|---|---|---|---|---|---|
| write-details-xunit-tests | <details><summary>4 files · 2 skills</summary>Files: `../../../../../../dotnet/ContosoUniversity.Web/Controllers/StudentsController.cs` → `dotnet/ContosoUniversity.Web/Controllers/StudentsController.cs`, `../../../../../../dotnet/ContosoUniversity.Core/Interfaces/IRepository.cs` → `dotnet/ContosoUniversity.Core/Interfaces/IRepository.cs`, `../../../../../../dotnet/ContosoUniversity.Core/Models/Student.cs` → `dotnet/ContosoUniversity.Core/Models/Student.cs`, `../../../../../../dotnet/ContosoUniversity.Infrastructure/Data/SchoolContext.cs` → `dotnet/ContosoUniversity.Infrastructure/Data/SchoolContext.cs`<br/>Skills: `/workspace/contoso-university/.github/skills/dotnet-testing`, `/workspace/contoso-university/.github/skills/lab-studio-sync`</details> | `dotnet-testing` (3×) | ❌ check-xunit-test-code 3/5<br>✅ check-tests-skill-rules 5/5 | 3/5 | 100.0% | 7.8% | 38.5s | 209,668 | 11 | <details><summary>17 calls (median)</summary>total across 5 trials: view: 31, glob: 30, grep: 15, skill: 3</details> | 🟡 [^s2-1] |
| negative-ef-core-question | <details><summary>4 files · 2 skills</summary>Files: `../../../../../../dotnet/ContosoUniversity.Web/Controllers/StudentsController.cs` → `dotnet/ContosoUniversity.Web/Controllers/StudentsController.cs`, `../../../../../../dotnet/ContosoUniversity.Core/Interfaces/IRepository.cs` → `dotnet/ContosoUniversity.Core/Interfaces/IRepository.cs`, `../../../../../../dotnet/ContosoUniversity.Core/Models/Student.cs` → `dotnet/ContosoUniversity.Core/Models/Student.cs`, `../../../../../../dotnet/ContosoUniversity.Infrastructure/Data/SchoolContext.cs` → `dotnet/ContosoUniversity.Infrastructure/Data/SchoolContext.cs`<br/>Skills: `/workspace/contoso-university/.github/skills/dotnet-testing`, `/workspace/contoso-university/.github/skills/lab-studio-sync`</details> | — | ✅ check-answer-explains-enrollment 5/5<br>✅ check-no-studio-sync-on-ef-core 5/5 | 5/5 | 100.0% | 100.0% | 27.3s | 233,370 | 14 | <details><summary>13 calls (median)</summary>total across 5 trials: view: 22, grep: 17, powershell: 13, glob: 12</details> | ✅ [^s2-2] |

[^s2-1]: ⚠️ Flaky (40% minority outcome). Grader breakdown: `check-xunit-test-code` passed 3/5 trials. Trial durations: 23.1s – 42.7s
[^s2-2]: Trial durations: 10.9s – 42.4s


> Model: claude-haiku-4.5 | Executor: copilot-sdk
