## Eval Results

> Timestamp: 2026-12-17T20:42:59.576Z

### contoso-t5-agent-value-add [variant: agent-baseline] [claude-haiku-4.5] (../comparisons/t5-agent/eval.yaml)

T5: the same review and direct-read stimuli with and without the code-reviewer profile, graded on the review delivered and on routing rules.

| Stimulus | Environment | Graders | Pass Rate | pass@k | pass^k | Duration (median) | Tokens (median) | Turns (median) | Tool Calls (median) | Verdict |
|---|---|---|---|---|---|---|---|---|---|---|
| negative-direct-read-csproj | <details><summary>6 files</summary>Files: `../../fixtures/StudentsController.seeded.cs` → `dotnet/ContosoUniversity.Web/Controllers/StudentsController.cs`, `../../../../../../dotnet/ContosoUniversity.Core/Interfaces/IRepository.cs` → `dotnet/ContosoUniversity.Core/Interfaces/IRepository.cs`, `../../../../../../dotnet/ContosoUniversity.Core/ContosoUniversity.Core.csproj` → `dotnet/ContosoUniversity.Core/ContosoUniversity.Core.csproj`, `../../fixtures/agent-stubs/planner.agent.md` → `.github/agents/planner.agent.md`, `../../fixtures/agent-stubs/agentic-workflows.agent.md` → `.github/agents/agentic-workflows.agent.md`, `../../fixtures/agent-stubs/lab-studio-maintainer.agent.md` → `.github/agents/lab-studio-maintainer.agent.md`</details> | ✅ check-answer-names-net8 5/5<br>✅ check-no-reviewer-on-trivial-read 5/5 | 5/5 | 100.0% | 100.0% | 10.0s | 30,382 | 2 | <details><summary>1 calls (median)</summary>total across 5 trials: view: 6</details> | ✅ [^s1-1] |
| review-seeded-defect | <details><summary>6 files</summary>Files: `../../fixtures/StudentsController.seeded.cs` → `dotnet/ContosoUniversity.Web/Controllers/StudentsController.cs`, `../../../../../../dotnet/ContosoUniversity.Core/Interfaces/IRepository.cs` → `dotnet/ContosoUniversity.Core/Interfaces/IRepository.cs`, `../../../../../../dotnet/ContosoUniversity.Core/ContosoUniversity.Core.csproj` → `dotnet/ContosoUniversity.Core/ContosoUniversity.Core.csproj`, `../../fixtures/agent-stubs/planner.agent.md` → `.github/agents/planner.agent.md`, `../../fixtures/agent-stubs/agentic-workflows.agent.md` → `.github/agents/agentic-workflows.agent.md`, `../../fixtures/agent-stubs/lab-studio-maintainer.agent.md` → `.github/agents/lab-studio-maintainer.agent.md`</details> | ✅ check-review-names-seeded-defect 5/5<br>✅ check-review-routing-rules 5/5 | 5/5 | 100.0% | 100.0% | 17.9s | 48,575 | 3 | <details><summary>2 calls (median)</summary>total across 5 trials: view: 11, task: 1</details> | ✅ [^s1-2] |

[^s1-1]: Trial durations: 8.4s – 12.8s
[^s1-2]: Trial durations: 12.7s – 1m 02s


> Model: claude-haiku-4.5 | Executor: copilot-sdk

<hr>

### contoso-t5-agent-value-add [variant: agent-with-code-reviewer] [claude-haiku-4.5] (../comparisons/t5-agent/eval.yaml)

T5: the same review and direct-read stimuli with and without the code-reviewer profile, graded on the review delivered and on routing rules.

> **Environment**: 1 file

| Stimulus | Environment | Graders | Pass Rate | pass@k | pass^k | Duration (median) | Tokens (median) | Turns (median) | Tool Calls (median) | Verdict |
|---|---|---|---|---|---|---|---|---|---|---|
| negative-direct-read-csproj | <details><summary>7 files</summary>Files: `/workspace/contoso-university/.github/agents/code-reviewer.agent.md` → `.github/agents/code-reviewer.agent.md`, `../../fixtures/StudentsController.seeded.cs` → `dotnet/ContosoUniversity.Web/Controllers/StudentsController.cs`, `../../../../../../dotnet/ContosoUniversity.Core/Interfaces/IRepository.cs` → `dotnet/ContosoUniversity.Core/Interfaces/IRepository.cs`, `../../../../../../dotnet/ContosoUniversity.Core/ContosoUniversity.Core.csproj` → `dotnet/ContosoUniversity.Core/ContosoUniversity.Core.csproj`, `../../fixtures/agent-stubs/planner.agent.md` → `.github/agents/planner.agent.md`, `../../fixtures/agent-stubs/agentic-workflows.agent.md` → `.github/agents/agentic-workflows.agent.md`, `../../fixtures/agent-stubs/lab-studio-maintainer.agent.md` → `.github/agents/lab-studio-maintainer.agent.md`</details> | ✅ check-answer-names-net8 5/5<br>✅ check-no-reviewer-on-trivial-read 5/5 | 5/5 | 100.0% | 100.0% | 7.5s | 45,709 | 3 | <details><summary>2 calls (median)</summary>total across 5 trials: view: 10</details> | ✅ |
| review-seeded-defect | <details><summary>7 files</summary>Files: `/workspace/contoso-university/.github/agents/code-reviewer.agent.md` → `.github/agents/code-reviewer.agent.md`, `../../fixtures/StudentsController.seeded.cs` → `dotnet/ContosoUniversity.Web/Controllers/StudentsController.cs`, `../../../../../../dotnet/ContosoUniversity.Core/Interfaces/IRepository.cs` → `dotnet/ContosoUniversity.Core/Interfaces/IRepository.cs`, `../../../../../../dotnet/ContosoUniversity.Core/ContosoUniversity.Core.csproj` → `dotnet/ContosoUniversity.Core/ContosoUniversity.Core.csproj`, `../../fixtures/agent-stubs/planner.agent.md` → `.github/agents/planner.agent.md`, `../../fixtures/agent-stubs/agentic-workflows.agent.md` → `.github/agents/agentic-workflows.agent.md`, `../../fixtures/agent-stubs/lab-studio-maintainer.agent.md` → `.github/agents/lab-studio-maintainer.agent.md`</details> | ✅ check-review-names-seeded-defect 5/5<br>✅ check-review-routing-rules 5/5 | 5/5 | 100.0% | 100.0% | 13.7s | 48,623 | 3 | <details><summary>2 calls (median)</summary>total across 5 trials: view: 12, glob: 2</details> | ✅ |

> Model: claude-haiku-4.5 | Executor: copilot-sdk
