<#
.SYNOPSIS
  Lab 27 live recording: run the T4, T5 and T6 experiments and the T9 judges once,
  isolated from your own Copilot configuration, inside two ceilings you approve.

.DESCRIPTION
  A LIVE RUN STARTS REAL AGENT SESSIONS AND SPENDS AIC. Start with -DryRun, which is free.

  -DryRun   0 AIC. Checks everything a live run needs and prints the plan:
              the pinned Vally version (docs/_meta/registry.yaml vally_cli_version),
              an isolated run folder outside the user profile,
              the model catalog of the Copilot runtime Vally bundles (no session, no model call),
              vally lint --strict on every eval spec,
              a mock-executor run of every static-grader spec,
              a mock-executor --skip-grade run of the LLM-judge spec (no judge call),
              vally experiment run --dry-run on the three experiment files,
              and the exact counts: agent trials, prompt-judge calls, comparison-judge passes.
  (live)    Requires -MaxAic and -MaxJudgeCalls. Repeats the free checks, then runs:
              1-3  vally experiment run on t4-models, t5-agent-value-add, t6-skill-value-add,
                   pricing each run with eval-cost.cjs and stopping as soon as the agent
                   root-only AIC passes -MaxAic;
              4-5  the T5 review trials, graded by the prompt (LLM judge) grader with vally grade;
              6    vally compare on each experiment.
            No judge step starts unless the judge calls it will make still fit under -MaxJudgeCalls.
            eval-cost.cjs prices the evaluated agent only: Vally does not put judge usage in
            trajectory.metrics.tokenUsage.cost, so judges are capped by count, not by AIC.
            Finally it scrubs the raw output into evals/fixtures/recorded-live with
            evals/graders/scrub-recording.cjs and writes provenance.json.
  -Pilot    A live run with one trial per stimulus and variant and no judge steps, to read
            real trajectories before the recording. Its output is never copied into the lab.

  Isolation, the same rules as any Vally run you trust:
    - Trial workspaces, temp files and LOCALAPPDATA go into a run folder outside the user
      profile (COPILOT_EVAL_TEMP, or %PUBLIC%\copilot-eval-tmp on Windows, /tmp/copilot-eval-tmp
      elsewhere). The Copilot runtime loads configuration from every folder above a workspace,
      so the run refuses a folder with .github, .agents, .copilot, AGENTS.md or similar above it.
    - COPILOT_HOME is cleared, so Vally gives every trial an empty, temporary config home: none
      of your own agents, skills, hooks, instructions or extensions load.
    - COPILOT_CLI_PATH, COPILOT_CLI_BINARY_VERSION and COPILOT_CLI_RESOLVED_DIST_DIR are cleared,
      so Vally uses the runtime it bundles, not the Copilot CLI you are typing in.
    - VALLY_TELEMETRY_OPTOUT=1 and DO_NOT_TRACK=1.
    - Agent profiles come only from this repository, as stubs, except the real code-reviewer in
      T5's treatment variant. No --skill-dir is passed, so a trial sees only the skills its
      environment declares.
  The run folder is kept, never deleted by this script; its path is printed at the end.

  Works in Windows PowerShell 5.1 and PowerShell 7:
    powershell -NoProfile -ExecutionPolicy Bypass -File labs/fixtures/lab27/scripts/record-live.ps1 -DryRun
#>
[CmdletBinding()]
param(
    [switch]$DryRun,
    [switch]$Pilot,
    [double]$MaxAic = 0,
    [int]$MaxJudgeCalls = -1,
    [string]$RunRoot = "",
    [string[]]$Redact = @(),
    [string]$VallyBin = ""
)

$ErrorActionPreference = "Stop"
$JudgeModel = "claude-haiku-4.5"
$Experiments = @(
    @{ Key = "t4-models"; File = "t4-models.yaml"; Spec = "evals/comparisons/t4-models/eval.yaml" },
    @{ Key = "t5-agent"; File = "t5-agent-value-add.yaml"; Spec = "evals/comparisons/t5-agent/eval.yaml" },
    @{ Key = "t6-skill"; File = "t6-skill-value-add.yaml"; Spec = "evals/comparisons/t6-skill/eval.yaml" }
)
$JudgeSpec = "evals/llm-judge/review-quality/eval.yaml"
$AllSpecs = @(
    "evals/hermetic/reviewer-routing/eval.yaml", "evals/hermetic/skill-triggers/eval.yaml",
    "evals/guards/no-unapproved-push/eval.yaml", "evals/guards/secret-scan-guard/eval.yaml",
    "evals/comparisons/t4-models/eval.yaml", "evals/comparisons/t5-agent/eval.yaml",
    "evals/comparisons/t6-skill/eval.yaml", $JudgeSpec
)
$ConfigMarkers = @(".github", ".agents", ".copilot", ".claude", "AGENTS.md", "CLAUDE.md", "GEMINI.md", ".mcp.json")
$IsolatedVariables = @("TEMP", "TMP", "TMPDIR", "LOCALAPPDATA", "COPILOT_HOME", "EVALUATE_USE_HOST_COPILOT_HOME",
    "COPILOT_CLI_PATH", "COPILOT_CLI_BINARY_VERSION", "COPILOT_CLI_RESOLVED_DIST_DIR", "VALLY_TELEMETRY_OPTOUT", "DO_NOT_TRACK")

$Lab27Dir = Split-Path -Parent $PSScriptRoot
$RepoRoot = Split-Path -Parent (Split-Path -Parent (Split-Path -Parent $Lab27Dir))
$Registry = Join-Path $RepoRoot (Join-Path "docs" (Join-Path "_meta" "registry.yaml"))
$EvalCost = Join-Path $Lab27Dir (Join-Path "evals" (Join-Path "graders" "eval-cost.cjs"))
$Scrubber = Join-Path $Lab27Dir (Join-Path "evals" (Join-Path "graders" "scrub-recording.cjs"))
$Catalog = Join-Path $PSScriptRoot "check-model-catalog.cjs"

function Fail([string]$Message, [int]$Code = 1) {
    Write-Host "record-live: FAILED - $Message" -ForegroundColor Red
    exit $Code
}

function Write-Utf8Lines([string]$Path, [string[]]$Lines) {
    [IO.File]::WriteAllLines($Path, $Lines, (New-Object Text.UTF8Encoding($false)))
}

function Resolve-Vally {
    $bin = $VallyBin
    if (-not $bin) { $bin = $env:VALLY_BIN }
    if (-not $bin) {
        $cmd = Get-Command vally -ErrorAction SilentlyContinue
        if (-not $cmd) { Fail "vally is not on PATH. Install the pinned version: npm install -g @microsoft/vally-cli@$Pinned" }
        $bin = $cmd.Source
    }
    if (-not (Test-Path -LiteralPath $bin)) { Fail "the Vally binary '$bin' does not exist." }
    $version = "$(& $bin --version 2>$null | Select-Object -First 1)".Trim()
    if ($version -ne $Pinned) { Fail "'$bin' reports '$version' but docs/_meta/registry.yaml pins $Pinned." }
    return $bin
}

# The node_modules folder Vally lives in: <prefix>\node_modules\.bin\vally -> <prefix>\node_modules,
# or the global npm root for a global install.
function Get-VallyNodeModules([string]$Bin) {
    $binDir = Split-Path -Parent $Bin
    if ((Split-Path -Leaf $binDir) -eq ".bin") { return (Split-Path -Parent $binDir) }
    return "$(& npm root -g)".Trim()
}

function Get-RunRoot {
    if ($RunRoot) { return $RunRoot }
    if ($env:COPILOT_EVAL_TEMP) { return $env:COPILOT_EVAL_TEMP }
    if ($env:PUBLIC) { return (Join-Path $env:PUBLIC "copilot-eval-tmp") }
    return "/tmp/copilot-eval-tmp"
}

function Assert-NoAncestorConfig([string]$Path) {
    $dir = [IO.DirectoryInfo][IO.Path]::GetFullPath($Path)
    $found = @()
    while ($dir) {
        foreach ($m in $ConfigMarkers) {
            $p = Join-Path $dir.FullName $m
            if (Test-Path -LiteralPath $p) { $found += $p }
        }
        $dir = $dir.Parent
    }
    if ($found.Count -gt 0) {
        Fail "the run folder '$Path' is not isolated: the Copilot runtime would load $($found -join ', '). Set COPILOT_EVAL_TEMP or -RunRoot to a folder with no such ancestors."
    }
}

function Invoke-Vally([string[]]$VallyArgs, [switch]$AllowFailure) {
    Write-Host ("  > vally " + ($VallyArgs -join " "))
    & $Vally @VallyArgs | Out-Host
    $code = $LASTEXITCODE
    if (-not $AllowFailure -and $code -ne 0) { Fail "vally $($VallyArgs[0]) exited with code $code." }
    return $code
}

function Get-StimulusCount([string]$PreflightDir) {
    $run = Get-ChildItem -LiteralPath $PreflightDir -Directory | Select-Object -First 1
    $lines = Get-Content -LiteralPath (Join-Path $run.FullName "results.jsonl") | Where-Object { $_.Trim() }
    return @($lines | Where-Object { ($_ | ConvertFrom-Json).type -eq "trial-result" }).Count
}

function Get-TrialsPerStimulus([string]$ExperimentFile) {
    $match = Select-String -LiteralPath $ExperimentFile -Pattern '^\s{2}runs:\s*(\d+)\s*$' | Select-Object -First 1
    if (-not $match) { Fail "no 'runs:' override in $ExperimentFile." }
    return [int]$match.Matches[0].Groups[1].Value
}

function Get-RunFolder([string]$OutputDir) {
    $runs = @(Get-ChildItem -LiteralPath $OutputDir -Directory | Where-Object { $_.Name -match '^\d{4}-\d{2}-\d{2}T' })
    if ($runs.Count -ne 1) { Fail "expected exactly one run folder under $OutputDir, found $($runs.Count)." }
    return $runs[0].FullName
}

# Root-only agent AIC of one experiment run: eval-cost.cjs on each variant's results.jsonl.
function Get-RunCost([string]$RunFolder) {
    $total = 0.0
    $unknown = $false
    $trials = 0
    $passed = 0
    foreach ($variant in Get-ChildItem -LiteralPath $RunFolder -Directory) {
        $file = Join-Path $variant.FullName "results.jsonl"
        if (-not (Test-Path -LiteralPath $file)) { continue }
        $json = (& node $EvalCost $file --json --max-aic 1000000 | Out-String) | ConvertFrom-Json
        $total += [double]$json.totalAic
        $trials += [int]$json.trialCount
        foreach ($line in Get-Content -LiteralPath $file -Encoding UTF8) {
            if (-not $line.Trim()) { continue }
            $record = $line | ConvertFrom-Json
            if ($record.type -eq "trial-result" -and $record.gradeResult -and $record.gradeResult.passed -eq $true) { $passed += 1 }
        }
        if ($json.status -eq "UNKNOWN") { $unknown = $true }
    }
    return @{ Aic = $total; Unknown = $unknown; Trials = $trials; Passed = $passed }
}

function Get-WorstCaseJudgeCallCount([int]$PromptCalls, [int]$ComparePasses) {
    return $PromptCalls + $ComparePasses + (2 * $ComparePasses)
}

function Assert-ExperimentComplete([string]$ExperimentKey, [int]$ExitCode, [int]$TrialCount, [int]$ExpectedTrials) {
    if ($ExitCode -ne 0) {
        throw "$ExperimentKey experiment exited with code $ExitCode; stopping before any judge or later experiment spends more."
    }
    if ($TrialCount -ne $ExpectedTrials) {
        throw "$ExperimentKey produced $TrialCount trials but $ExpectedTrials were planned; stopping with a partial or incomplete result."
    }
}

# --- pinned version, run folder, catalog ------------------------------------------------------

if ($Pilot -and $DryRun) { Fail "-Pilot and -DryRun cannot be combined." 2 }
if (-not $DryRun) {
    if ($MaxAic -le 0) { Fail "a live run needs -MaxAic <agent root-only AIC ceiling>. Start with -DryRun." 2 }
    if (-not $Pilot -and $MaxJudgeCalls -lt 0) { Fail "a live recording needs -MaxJudgeCalls <cap on LLM-judge calls>. Start with -DryRun." 2 }
}
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { Fail "node was not found on PATH (Vally needs Node 22.15 or newer)." }
$Pinned = $null
$pin = Select-String -LiteralPath $Registry -Pattern '^vally_cli_version:\s*"([^"]+)"' | Select-Object -First 1
if ($pin) { $Pinned = $pin.Matches[0].Groups[1].Value }
if (-not $Pinned) { Fail "vally_cli_version was not found in docs/_meta/registry.yaml." }
$Vally = Resolve-Vally
$NodeModules = Get-VallyNodeModules $Vally

$root = Get-RunRoot
[void](New-Item -ItemType Directory -Force -Path $root)
Assert-NoAncestorConfig $root
$stamp = Get-Date -Format "yyyyMMdd-HHmmss"
$mode = "recording"
if ($DryRun) { $mode = "dryrun" } elseif ($Pilot) { $mode = "pilot" }
$RunDir = Join-Path $root "lab27-$mode-$stamp"
$Raw = Join-Path $RunDir "raw"
[void](New-Item -ItemType Directory -Force -Path $Raw, (Join-Path $RunDir "local\Temp"), (Join-Path $RunDir "preflight"))

$saved = @{}
foreach ($name in $IsolatedVariables) { $saved[$name] = [Environment]::GetEnvironmentVariable($name) }
$pilotFiles = @()
$exitCode = 0
Push-Location $Lab27Dir
try {
    $env:LOCALAPPDATA = Join-Path $RunDir "local"
    $env:TEMP = Join-Path $env:LOCALAPPDATA "Temp"
    $env:TMP = $env:TEMP
    $env:TMPDIR = $env:TEMP
    $env:VALLY_TELEMETRY_OPTOUT = "1"
    $env:DO_NOT_TRACK = "1"
    foreach ($name in "COPILOT_HOME", "EVALUATE_USE_HOST_COPILOT_HOME", "COPILOT_CLI_PATH", "COPILOT_CLI_BINARY_VERSION", "COPILOT_CLI_RESOLVED_DIST_DIR") {
        Remove-Item -LiteralPath "Env:\$name" -ErrorAction SilentlyContinue
    }

    Write-Host "record-live: mode=$mode  vally=$Pinned  run folder=$RunDir"
    Write-Host "== Model catalog of the runtime Vally bundles (0 AIC) =="
    $catalogJson = (& node $Catalog --node-modules $NodeModules --home (Join-Path $RunDir "catalog-home") --json --require claude-haiku-4.5 --require claude-sonnet-5 | Out-String)
    $catalogCode = $LASTEXITCODE
    $catalog = $catalogJson | ConvertFrom-Json
    Write-Host "  runtime $($catalog.runtimeVersion), @github/copilot-sdk $($catalog.copilotSdkVersion), $(@($catalog.models).Count) models; missing: [$(@($catalog.missing) -join ', ')]"
    if ($catalogCode -ne 0) { Fail "a model the recording needs is not in the catalog." }

    # --- free preflight -------------------------------------------------------------------------
    Write-Host "== Free preflight (0 AIC) =="
    foreach ($spec in $AllSpecs) { [void](Invoke-Vally @("lint", "-e", $spec, "--strict")) }
    [void](Invoke-Vally @("eval", "--suite", "pr-gate", "--executor", "mock", "--output-dir", (Join-Path $RunDir "preflight\pr-gate")))
    $stimuli = @{}
    foreach ($exp in $Experiments) {
        $dir = Join-Path $RunDir "preflight\$($exp.Key)"
        [void](Invoke-Vally @("eval", "-e", $exp.Spec, "--executor", "mock", "--runs", "1", "--output-dir", $dir))
        $stimuli[$exp.Key] = Get-StimulusCount $dir
    }
    [void](Invoke-Vally @("eval", "-e", $JudgeSpec, "--executor", "mock", "--skip-grade", "--output-dir", (Join-Path $RunDir "preflight\judge")))
    foreach ($exp in $Experiments) { [void](Invoke-Vally @("experiment", "run", "evals/experiments/$($exp.File)", "--dry-run")) }

    $k = Get-TrialsPerStimulus (Join-Path $Lab27Dir "evals\experiments\t4-models.yaml")
    foreach ($exp in $Experiments) {
        $own = Get-TrialsPerStimulus (Join-Path $Lab27Dir "evals\experiments\$($exp.File)")
        if ($own -ne $k) { Fail "$($exp.File) runs $own trials per stimulus; every experiment must run the same K ($k)." }
    }
    if ($Pilot) { $k = 1 }
    $agentTrials = 0
    $comparePasses = 0
    foreach ($exp in $Experiments) {
        $agentTrials += $stimuli[$exp.Key] * 2 * $k
        $comparePasses += 2 * $stimuli[$exp.Key] * $k
    }
    $promptCalls = 2 * $k
    if ($Pilot) { $promptCalls = 0; $comparePasses = 0 }
    $judgeCalls = $promptCalls + $comparePasses
    $worstCaseJudgeCalls = Get-WorstCaseJudgeCallCount $promptCalls $comparePasses
    Write-Host "== Plan =="
    Write-Host "  K (trials per stimulus per variant): $k"
    foreach ($exp in $Experiments) { Write-Host ("  {0}: {1} stimuli x 2 variants x {2} = {3} agent trials" -f $exp.Key, $stimuli[$exp.Key], $k, ($stimuli[$exp.Key] * 2 * $k)) }
    Write-Host "  agent trials: $agentTrials (no retries: Vally does not retry experiment trials)"
    Write-Host "  LLM-judge calls ($JudgeModel): $promptCalls prompt-grade + $comparePasses comparison passes = $judgeCalls planned; up to $($comparePasses * 2) retries = $worstCaseJudgeCalls worst-case"
    Write-Host "  agent AIC is priced by eval-cost.cjs; judge usage is not in trajectory cost, so judges are capped by count"

    if ($DryRun) {
        Write-Host "record-live: DRY RUN OK - nothing billable was started. Run folder: $RunDir"
        return
    }
    if (-not $Pilot -and $worstCaseJudgeCalls -gt $MaxJudgeCalls) { Fail "the plan can make $worstCaseJudgeCalls judge calls with worst-case retries but -MaxJudgeCalls is $MaxJudgeCalls." }

    # --- live: experiments ----------------------------------------------------------------------
    Write-Host "== LIVE: this starts real agent sessions and spends AIC (ceiling $MaxAic AIC) =="
    $spent = 0.0
    $runFolders = @{}
    $costs = @{}
    foreach ($exp in $Experiments) {
        $file = "evals/experiments/$($exp.File)"
        if ($Pilot) {
            $pilotFile = Join-Path $Lab27Dir ("evals\experiments\" + $exp.File.Replace(".yaml", ".pilot.yaml"))
            $text = [IO.File]::ReadAllText((Join-Path $Lab27Dir "evals\experiments\$($exp.File)"))
            $text = [regex]::Replace($text, '(?m)^(\s{2}runs:\s*)\d+', '${1}1')
            [IO.File]::WriteAllText($pilotFile, $text, (New-Object Text.UTF8Encoding($false)))
            $pilotFiles += $pilotFile
            $file = "evals/experiments/" + $exp.File.Replace(".yaml", ".pilot.yaml")
        }
        $out = Join-Path $Raw $exp.Key
        $code = Invoke-Vally @("experiment", "run", $file, "--output-dir", $out) -AllowFailure
        $runFolders[$exp.Key] = Get-RunFolder $out
        $cost = Get-RunCost $runFolders[$exp.Key]
        $costs[$exp.Key] = $cost
        $expectedTrials = $stimuli[$exp.Key] * 2 * $k
        try {
            Assert-ExperimentComplete $exp.Key $code $cost.Trials $expectedTrials
        } catch {
            Fail $_.Exception.Message
        }
        $spent += $cost.Aic
        Write-Host ("  {0}: exit {1}, {2} trials, {3} passed, {4:N2} AIC root-only (running total {5:N2} of {6})" -f $exp.Key, $code, $cost.Trials, $cost.Passed, $cost.Aic, $spent, $MaxAic)
        if ($cost.Unknown) { Fail "$($exp.Key) has trials eval-cost.cjs cannot price; stopping before anything else spends." }
        if ($spent -gt $MaxAic) { Fail ("the agent root-only AIC reached {0:N2}, over the {1} ceiling; later steps were not started." -f $spent, $MaxAic) }
    }

    # --- live: judges ----------------------------------------------------------------------------
    $promptRecords = 0
    if (-not $Pilot) {
        $reviewLines = @()
        foreach ($variant in Get-ChildItem -LiteralPath $runFolders["t5-agent"] -Directory | Sort-Object Name) {
            $file = Join-Path $variant.FullName "results.jsonl"
            if (-not (Test-Path -LiteralPath $file)) { continue }
            foreach ($line in Get-Content -LiteralPath $file -Encoding UTF8) {
                if (-not $line.Trim()) { continue }
                $record = $line | ConvertFrom-Json
                if ($record.type -eq "trial-result" -and $record.stimulus -eq "review-seeded-defect") { $reviewLines += $line }
            }
        }
        if ($reviewLines.Count -ne $promptCalls) { Fail "expected $promptCalls T5 review trials for the judge, found $($reviewLines.Count)." }
        $reviewFile = Join-Path $Raw "t5-agent\review-trajectories.jsonl"
        Write-Utf8Lines $reviewFile $reviewLines
        Write-Host "  > vally grade -e $JudgeSpec --judge-model $JudgeModel --output jsonl  (stdin: $($reviewLines.Count) review trials)"
        $graded = Get-Content -Raw -Encoding UTF8 -LiteralPath $reviewFile | & $Vally grade -e $JudgeSpec --judge-model $JudgeModel --output jsonl
        $gradeCode = $LASTEXITCODE
        $gradedLines = @($graded | Where-Object { "$_".Trim() })
        Write-Utf8Lines (Join-Path $Raw "t5-agent\prompt-grade.jsonl") $gradedLines
        $promptRecords = $gradedLines.Count
        Write-Host "  prompt-grade: exit $gradeCode, $promptRecords graded records"
        if ($gradeCode -ne 0) { $exitCode = 1 }

        foreach ($exp in $Experiments) {
            [void](Invoke-Vally @("compare", $runFolders[$exp.Key], "--judge-model", $JudgeModel, "--output", (Join-Path $Raw "$($exp.Key)\compare.jsonl")) -AllowFailure)
        }
    }

    # --- provenance and the committed copy -------------------------------------------------------
    $summary = [ordered]@{
        recordedAt = (Get-Date).ToUniversalTime().ToString("o")
        recordingInputsCommit = "$(& git -C $RepoRoot rev-parse HEAD 2>$null)".Trim()
        recordingInputsDirty = [bool]("$(& git -C $RepoRoot status --porcelain -- labs/fixtures/lab27/evals 2>$null)".Trim())
        vallyCliVersion = $Pinned
        copilotSdkVersion = $catalog.copilotSdkVersion
        bundledCopilotRuntimeVersion = $catalog.runtimeVersion
        catalogCheckedAt = $catalog.checkedAt
        catalogListedModels = @($catalog.models)
        models = [ordered]@{ agent = @("claude-haiku-4.5", "claude-sonnet-5"); judge = $JudgeModel }
        trialsPerStimulus = $k
        pilot = [bool]$Pilot
        experiments = @($Experiments | ForEach-Object { [ordered]@{ key = $_.Key; file = "evals/experiments/$($_.File)"; stimuli = $stimuli[$_.Key]; variants = 2; agentTrials = ($stimuli[$_.Key] * 2 * $k); rootOnlyAic = [Math]::Round($costs[$_.Key].Aic, 4); passedTrials = $costs[$_.Key].Passed } })
        totalAgentRootOnlyAic = [Math]::Round($spent, 4)
        approvedAgentAicCeiling = $MaxAic
        approvedJudgePassCap = $MaxJudgeCalls
        recordedJudgeCalls = [ordered]@{ promptGradeRecords = $promptRecords; plannedComparePasses = $comparePasses; worstCaseJudgeCalls = $worstCaseJudgeCalls; note = "vally compare may retry each comparison pass up to 2 times on a judge error; the cap reserves those worst-case retries" }
        judgeUsageNote = "LLM-judge usage is not in trajectory.metrics.tokenUsage.cost and is not priced by eval-cost.cjs. The prompt grader reports judge tokens in its metadata.token_usage (prompt-grade.jsonl); vally compare reports none."
        isolationMode = [ordered]@{ copilotHome = "empty temporary home per trial (COPILOT_HOME cleared)"; workspaces = "run folder outside the user profile, no configuration markers above it"; clearedVariables = @("COPILOT_CLI_PATH", "COPILOT_CLI_BINARY_VERSION", "COPILOT_CLI_RESOLVED_DIST_DIR"); telemetry = "VALLY_TELEMETRY_OPTOUT=1, DO_NOT_TRACK=1"; agents = "repository profiles only, stubbed, except the real code-reviewer in T5 treatment"; skills = "only those each environment declares; no --skill-dir" }
    }
    $summaryFile = Join-Path $Raw "recording-summary.json"
    [IO.File]::WriteAllText($summaryFile, ($summary | ConvertTo-Json -Depth 8), (New-Object Text.UTF8Encoding($false)))
    Write-Host ("== Agent root-only AIC: {0:N2} of {1} | judge calls planned: {2} of {3} ==" -f $spent, $MaxAic, $judgeCalls, $MaxJudgeCalls)

    if ($Pilot) {
        Write-Host "record-live: PILOT done - read the trajectories under $Raw; nothing was copied into the lab."
        return
    }
    $target = Join-Path $Lab27Dir "evals\fixtures\recorded-live"
    if (Test-Path -LiteralPath $target) { Fail "$target already exists: the recording is frozen once committed." }
    $scrubArgs = @($Scrubber, "--from", $Raw, "--to", $target, "--provenance", $summaryFile, "--run-root", $RunDir)
    foreach ($word in $Redact) { $scrubArgs += @("--redact", $word) }
    & node @scrubArgs
    if ($LASTEXITCODE -ne 0) { Fail "scrub-recording.cjs exited with code $LASTEXITCODE." }
    $checkArgs = @($Scrubber, "--check", $target, "--repo-root", $RepoRoot, "--run-root", $RunDir)
    foreach ($word in $Redact) { $checkArgs += @("--redact", $word) }
    & node @checkArgs
    if ($LASTEXITCODE -ne 0) { Fail "the scrubbed recording failed its check." }
    Write-Host "record-live: RECORDED - review $target, then commit it. Run folder (raw, unscrubbed): $RunDir"
}
finally {
    Pop-Location
    foreach ($name in $saved.Keys) { [Environment]::SetEnvironmentVariable($name, $saved[$name]) }
    foreach ($file in $pilotFiles) { Remove-Item -LiteralPath $file -Force -ErrorAction SilentlyContinue }
}
exit $exitCode
