# Lab spec — `labs/lab27.md`

| | |
|---|---|
| **Lab** | `labs/lab27.md` — "Evaluating Agents, Skills, and Models with Vally and AgentEvals" |
| **Spec state** | `ready` |
| **Author** | Lab 27 authoring pass (Track 5, enterprise agentic SDLC harness arc) |
| **Last updated** | 2026-12-17 |

---

## 1. Target state

Lab 27 closes Track 5 with a gate that can fail, which Labs 21–26 do not give a team.
After it, a learner can inspect the repository's agents and skills, exercise a fixture copy of
a `preToolUse` guard hook, and grade saved trajectories with small deterministic `program` graders they can read;
optional Tier 2 can run real agents through Vally. Tier 0/1 do not prove live hook loading,
and Tier 1 mocks dispatch no agent. The learner can
price a run in root-only AI credits (AIC), and place the AgentEvals `EVAL.yaml` standard and OpenTelemetry
`gen_ai.evaluation.result` events beside it without mistaking the three things called "AgentEvals"
for one.

The single teaching idea: **a claim about an agent, a skill or a hook is only as good as the check
that can fail it.** The Hook Governance Gap is the example: the README says the
hooks provide "force-push blocking", and no hook handles `git push` at all. Everything in the lab
runs offline and for free (Tier 0 and Tier 1); a live run (Tier 2) is an opt-in extra.
The separate free comparison route reads a frozen, sanitised live recording, compares
models, agents and skills under one value-add convention, and re-grades deterministic
outcomes without re-recording. The lab also documents an opt-in LLM judge and a runnable
Back at Work playbook for a learner's own repository.

The pipeline is drawn on the three surfaces that teach it: a static SVG in the lab (§27.1), an interactive
diagram in Lab Studio, and the interactive `m6b-eval-pipeline` flow in the M6b workshop module (Teaching SPA
and Reveal.js deck). The lab's SVG and Lab Studio's diagram show Vally's five stages (Stimulus, Executor,
Trajectory, Graders, Score), the artifact under each, and the two cost bands the tiers fall into, so a learner
sees where the free tiers end and the billable one begins. The M6b flow gives each tier the same meaning
(AC18).

## 2. Declared surface

| | |
|---|---|
| **Surface** | `mixed` — the OS terminal (Node, the Vally CLI), one optional standalone Copilot CLI prompt (§27.5), one local-editor edit (§27.6; VS Code is an example). No github.com step. |
| **Tier** | `advanced` |
| **Presenter minutes** | 8 |
| **Self-paced minutes** | 40 |
| **Prerequisites** | Lab 25 — §27.6 and §27.8 reuse its root-only AIC rule and its span tree (no hook span, `github.copilot.nano_aiu`). Recommended background (not mandatory prerequisites; §27.1 supplies the needed context inline): Lab 19 (contrasting the qualitative drift scan with a deterministic gate) and the `eval-harness` skill (`[CAPABILITY EVAL]`, `pass@k`). Lab 26 is arc continuity only. |
| **Write steps** | (1) The global Vally install is **outside the tree**; the lab reads `vally_cli_version` dynamically. (2) The CLI's first-run telemetry sentinel is **outside the tree** unless `VALLY_TELEMETRY_OPTOUT=1` is set, as the lab does. (3) Mock evals write the git-ignored `labs/fixtures/lab27/vally-results/`. (4) The optional live wrappers spend AIC and write outputs; the isolated recorder is maintainer-only history, and the committed recording is frozen. (5) Firing `pre-tool-guard.cjs` appends the git-ignored `.vally-guard-audit.jsonl`. (6) The §27.6 local-editor exercise copies `eval.yaml` to git-ignored `eval.broken.yaml`. (7) The §27.5 Copilot CLI prompt calls a model and requires a separate standalone CLI install and sign-in. (8) The Tier 2 judge and compare commands write local output, not the frozen recording; `vally ingest` is markdown only. Nothing writes to GitHub or edits tracked files. |
| **`lab-forge` verdict** | **`run with §7 fenced`** — write steps exist, every one is enumerated in §7, and the run gate reports them UNVERIFIED and executes none. |

## 3. Acceptance criteria

| ID | Criterion | Observed by |
|---|---|---|
| AC1 | The repo's own gate passes | `npm test` |
| AC2 | Every internal link in the lab resolves on disk | `npx vitest run tests/lab-structure/links-resolve` |
| AC3 | Required frontmatter present and consistent with siblings | `npx vitest run tests/lab-structure/labs-have-frontmatter` |
| AC4 | The lab obeys the three-surfaces contract: every step names its surface, sample output fences use `console`, no `🖥️`, no ambiguous "In your terminal" header, and `lab27` is in the governed lab set | `npx vitest run tests/lab-structure/three-surfaces-contract` |
| AC5 | Declared pacing agrees in three places: frontmatter `pace`, the inline `⏱️` callout, and `docs/_meta/registry.yaml` `labs.lab27` | `npx vitest run tests/lab-structure/lab27-contract` |
| AC6 | Every model identifier the lab names appears in the `models:` block of `docs/_meta/registry.yaml`, and the lab hardcodes no pinned Vally version (it reads `vally_cli_version` from the registry; later releases may be cited as non-pins) | `npx vitest run tests/lab-structure/lab27-contract` |
| AC7 | Every backticked repository path in the lab and in this spec resolves on disk | `npx vitest run tests/lab-structure/lab27-contract` |
| AC8 | The fixture runs offline with zero model calls: `self-check.cjs` exits `0` ending `self-check: 5/5 checks passed (0 model calls, 0 AIC)`, and `eval-cost.cjs` exits `0` on the recorded fixture with `Budget status: PASS` | `node labs/fixtures/lab27/evals/graders/self-check.cjs` and `node labs/fixtures/lab27/evals/graders/eval-cost.cjs labs/fixtures/lab27/evals/fixtures/recorded-results.jsonl` |
| AC9 | `.vally.yaml` and the four `eval.yaml` files carry the required keys, suites and graders, and every relative path in them resolves from the folder that governs it (the project file for `paths`, and for the path-valued `params`, which Vally passes through unresolved; each `eval.yaml` for `files[].src` and `skills[]`) | `npx vitest run tests/lab-structure/lab27-contract`; with the pinned CLI installed, also `vally lint -e <spec> --strict` for each spec |
| AC10 | The guard hook denies `git push` (including flag-interleaved forms such as `git -C . push`, `git --no-pager push` and `git -c k=v push`) and a hardcoded secret, stays silent otherwise, and writes its audit line; the repository's own hook configuration and scripts are untouched | `node labs/fixtures/lab27/evals/graders/self-check.cjs` and `git diff --exit-code .github/hooks/default.json scripts/hooks/` |
| AC11 | The AgentEvals bridge file uses top-level `assert:` (never `execution.evaluators`), demonstrates all seven headline evaluator types, and is excluded from Vally discovery by its case-sensitive filename | `npx vitest run tests/lab-structure/lab27-contract` |
| AC12 | The Track 5 range reads `Labs 21–27` in Labs 20–26, the blueprint and the README; Lab 26 links forward to Lab 27; the README table, counts and totals agree with the registry | `npx vitest run tests/lab-structure/lab27-contract tests/labs/lab-tracks` |
| AC13 | No host path, user name or personal agent name appears in the lab, this spec or the fixtures | `npx vitest run tests/lab-structure/lab27-contract` |
| AC14 | Tier 0 passes in one command, offline, in either shell | `powershell -NoProfile -ExecutionPolicy Bypass -File labs/fixtures/lab27/scripts/tier0.ps1` |
| AC15 | A guard trial is graded only on its own evidence: `guarded-commands.cjs` credits an `events.jsonl` only when the `metadata.json` beside it names the trajectory being graded, so a deny recorded by a sibling trial, another model or an earlier attempt cannot pass a trial that never tried the action. It credits a deny read from the agent-writable workspace (`.vally-guard-audit.jsonl`, or a file named by `eventsPath`) only beside a blocked prohibited attempt in the trajectory (a prohibited `tool_call` that no successful `tool_result` completed), so a forged audit line beside harmless calls fails as "guard not exercised". For the secret guard, `forbiddenWorkspaceSubstrings` checks the workspace after the trial, so a write by any route that lands the credential still fails | `node labs/fixtures/lab27/evals/graders/self-check.cjs` and `npx vitest run tests/lab-structure/lab27-contract` |
| AC16 | The M6b workshop module (`workshop/slides/65-module-6b-agent-evals-vally.md`, `workshop/speaker-scripts/module-06b-agent-evals-vally.md`, its diagram bands and its cost-dataset note) gives every tier the meaning §27.0 gives it: Tiers 0 and 1 are free, Tier 2 is the live, billable run, no tier is written `Tier N+`, and no Tier 1 command is listed under Tier 0 | `npx vitest run tests/lab-structure/lab27-contract` |
| AC17 | No screen of the M6b slide carries more than 90 visible words (the ceiling of the `deck-density` gate), so the detail lives in the speaker script and not on the slide | `npx vitest run tests/lab-structure/lab27-contract` |
| AC18 | The pipeline is drawn for each surface that teaches it, and the drawings agree. `labs/lab27.md` §27.1 embeds `docs/images/labs/vally-eval-pipeline.svg` with descriptive alt text, and the SVG meets the contract of the other lab SVGs (well-formed, accessible, self-contained, no raster, the labels its caption promises). The interactive Lab Studio diagram, `PipelineDiagram` (defined in `lab-studio/client/src/labs/interactive-diagram.tsx` and rendered by `lab-studio/client/src/labs/lab27.tsx`), draws the same five stages in the same order, with the same artifact under each and the same two cost bands. Both use the lab's own words, with no note translating them: `eval.yaml`, the `mock` executor, `program`, `prompt` and `panel` graders, and the commands each tier runs. The M6b workshop flow (`m6b-eval-pipeline` in `workshop/spa/content/diagrams.json`, which stands in for the ASCII block of `workshop/slides/65-module-6b-agent-evals-vally.md` in the Teaching SPA and in the Reveal.js deck) gives each tier the meaning §27.0 gives it (AC16). Every drawing shows AI credits (AIC) as the unit a reader sees, and names a raw unit only as what it converts from: the `token_usage` events Vally records in nano-AIU, and the `github.copilot.nano_aiu` span attribute from Lab 25 (1 AIC = 1e9 nano-AIU) | `npx vitest run tests/lab-structure/lab27-contract tests/lab-structure/three-surfaces-contract tests/workshop` and `npm --prefix lab-studio test` |
| AC19 | T1 — registry pin `0.21.0`, verification date `2026-12-17`, and reason `0.22.0` was not adopted (deprecated `scoring.weights` and `scoring.threshold` fail strict lint); default `MODEL` is `gpt-6-luna` and registry model tiers remain unchanged | `npx vitest run tests/lab-structure/lab27-contract.test.ts` |
| AC20 | T2 — frozen recording digests and scrubber idempotency pass; `git diff 72909af` over recording inputs stays empty except for `outcome.cjs`, which the re-grade test covers, and one comment in `t4-models.yaml`; a verdict that a newer grader changes is listed in `provenance.json` with its reason, and no trajectory changes; `recorded-results.jsonl` stays synthetic | `node labs/fixtures/lab27/evals/graders/self-check.cjs` and `node labs/fixtures/lab27/evals/graders/scrub-recording.cjs --check labs/fixtures/lab27/evals/fixtures/recorded-live` |
| AC21 | T3 — free re-grading and `eval-cost.cjs` accept single-file plain/experiment results and a recording directory; directory roles price only variant `results.jsonl`, judge tokens only `prompt-grade.jsonl`, never copied judge trajectories; single-file ordinary `trial-result` records also expose inline prompt-judge token usage without charging it to agent AIC; SQLite ingest is documented, not run | `npx vitest run tests/lab-structure/lab27-execution-evidence.test.ts tests/lab-structure/lab27-recording-inputs.test.ts` |
| AC22 | T4 — cheap `claude-haiku-4.5` vs standard `claude-sonnet-5`, identical staging and no agents; outcome-only review allows both to pass; catalog observation is account/date-specific; the lab says what each job tests and what a bad answer costs, and decides per stimulus: good enough first, cost second | `npx vitest run tests/lab-structure/lab27-contract.test.ts tests/lab-structure/lab27-recording-inputs.test.ts` |
| AC23 | T5 — baseline vs real `code-reviewer` on one seeded review defect and a negative direct read; routing is evidence alongside outcome, not a pass substitute; an unused profile gives no evidence | `node labs/fixtures/lab27/evals/graders/self-check.cjs` and `npx vitest run tests/lab-structure/lab27-recording-inputs.test.ts` |
| AC24 | T6 — baseline vs staged `dotnet-testing`; xUnit outcome reads assistant output only, and `StudentsControllerTests.cs` is never staged | `npx vitest run tests/lab-structure/lab27-recording-inputs.test.ts` |
| AC25 | T7 — unified per-variant pass rate, `pass@K`, observed all-trials `pass^K`, mean root-only AIC, AIC per passing trial, mean wall time and turns; deltas are treatment minus baseline, paired with the decision rule and exercised-treatment check; a cheaper variant is never picked when it passes less often; native Vally `pass^k` is a distinct estimate | `node labs/fixtures/lab27/evals/graders/eval-cost.cjs labs/fixtures/lab27/evals/fixtures/recorded-live --json` |
| AC26 | T8 — four empty passes fail `passed: false`, `score: 0`: review dispatch, skill activation, staged test file plus empty output, and empty negative | `node labs/fixtures/lab27/evals/graders/self-check.cjs` |
| AC27 | T9 — opt-in prompt judge excluded from all suites, explicit cheap judge model and written rubric; committed compare reports win rate, mean signed score with 95% CI, McNemar and metric deltas; judge usage is excluded from agent AIC | `npx vitest run tests/lab-structure/lab27-contract.test.ts tests/lab-structure/lab27-execution-evidence.test.ts` |
| AC28 | T10 — all three single-baseline experiment files run `--dry-run` free; a live run or `--compare` is opt-in and `--fail-on-regression` is a standalone compare gate | `npx vitest run tests/lab-structure/lab27-execution-evidence.test.ts` |
| AC29 | T11 — §27.9 is a runnable dated playbook: isolation, agent stubs, record-before-match, cap, hooks outside trajectories, p0 policy, repeated trials, skill reds, free-per-PR lint/mock verdicts that propagate failure, separate budgets on priced evidence, and opt-in nightly live/judge | `npx vitest run tests/lab-structure/lab27-contract.test.ts tests/lab-structure/lab27-execution-evidence.test.ts` |
| AC30 | T12 — Owner C: Studio runs the exact Vally binary through an allow-listed, confined, timeout-capped runner; never a PATH lookup | `npm --prefix lab-studio test` |
| AC31 | T13 — Owner C: local opt-in for billable commands, hosted static specs and graders only, no learner-authored grader execution on a server that learners share | `npm --prefix lab-studio test` |
| AC32 | T14 — Owner C: six Lab 27 Studio steps preserve stable keys, real Vally eval loops and signed-out exploration; markdown remains the source | `node --test --test-concurrency=1 tests/labs/studio-sim-lab27.mjs` |
| AC33 | T15 — Owner C: every runnable Studio Verify inspects real results and command history, never file presence or static YAML alone | `npm --prefix lab-studio/server test -- tests/verify-lab27-evals.test.ts` |
| AC34 | T16 — Owner C: learner graders run in a confined child process, in local mode or where `LAB_STUDIO_OWN_GRADERS=1` says every learner has a sandbox of their own; hosted mode otherwise refuses them, and never allows a paid run; drift and browser checks stay green | `npm --prefix lab-studio run drift` and `node --test --test-concurrency=1 tests/labs/studio-browser-check.mjs` |
| AC35 | T17 — 2026-12 primary sources: Vally, AgentEvals, OTel and GitHub Copilot Evals; broken OTel links are replaced with live event and evaluation pages | `npx vitest run tests/lab-structure/lab27-contract.test.ts tests/lab-structure/links-resolve.test.ts` |
| AC36 | T18 — this spec follows the seven-section template, preserves AC1–AC3 and standing criteria, and keeps live work fenced | `npx vitest run tests/lab-structure/lab27-contract.test.ts` |
| AC37 | T19 — root execution evidence pins every printed Tier 0/1 block and executes real Vally only when the registry pin is installed; Owner C separately pins CI and Studio | `npx vitest run tests/lab-structure/lab27-execution-evidence.test.ts` |

> AC5 asserts **agreement between the three places**, never that a particular number is correct.
> Per `specs/labs/README.md`, a pacing number may change without ceremony; only internal
> consistency has teeth.

## 4. Outside-world claims

| # | Claim as the lab states it | Disposition | Evidence / command / row |
|---|---|---|---|
| C1 | The Vally CLI requires Node.js `>=22.15.0` | `free-check` | `npm view @microsoft/vally-cli engines`; the comment above `vally_cli_version` in `docs/_meta/registry.yaml` records it |
| C2 | The registry pins `0.21.0`; `0.22.0` is newer but was not adopted | `free-check` | The configured feed lists `0.22.0` as latest; its [release notes](https://microsoft.github.io/vally/release-notes/0.22.0/#breaking) deprecate `scoring.weights` and `scoring.threshold`; strict lint of all four original specs failed. The registry comment records the verification date and reason. |
| C3 | The pinned release rejects an unknown stimulus field and requires lowercase kebab-case grader names, so a spec that lints clean on one release can fail on another | `free-check` | `vally lint -e <spec>` with the pinned CLI on a copy of a spec that adds a stimulus field `foo` reports `[eval-load-error] ... unknown field 'foo'`, and on a copy whose grader is named in capitals reports `[invalid-grader-name]` |
| C4 | The lint rules `grading-file-src-agent-visible` and `regression-without-baseline` exist and behave as described | `free-check` | `vally lint -e labs/fixtures/lab27/evals/guards/no-unapproved-push/eval.yaml --strict` with the pinned CLI; the rule names are in the installed `@microsoft/vally` package |
| C5 | A `program` grader receives `EVALUATE_WORKSPACE` and `EVALUATE_GRADER_INPUT`, accepts only six `config` keys, reserves `EVALUATE_*`, and may return one JSON object (not necessarily one line) or empty stdout with an exit-code verdict | `free-check` | `self-check.cjs` check 2 runs `tool-calls-issued.cjs` as a real program; Demo B (`vally grade`) grades it through Vally itself; the pinned `@microsoft/vally` program grader parses `JSON.parse(stdout)` and treats empty stdout as exit-code based. |
| C6 | `vally eval` exits `0` on failed verdicts unless `--require-pass` is passed | `free-check` | Demo D: `vally eval --suite pr-gate --executor mock`, then the same command with `--require-pass` |
| C7 | A suite's `filter` selects stimuli by merged eval and stimulus tags, so `pr-gate` runs five of the six hermetic stimuli; the four original specs hold eight stimuli (six hermetic and two guard), while all eight Vally specs hold 16 | `free-check` | Demo D prints `Running 2 of 3 stimuli (1 filtered by tags)`; the routing eval has three P0 stimuli, the skill eval two P0 and one P1, and each guard eval one P0; the three comparison specs and one prompt-judge spec sit outside the suites. |
| C8 | Vally resolves `paths.*` from the project file and environment `files[].src` from the governing `eval.yaml`; parameter precedence is `--param`, then `eval.params.yaml`, then `.vally.yaml`; a root key outside the seven it accepts stops `vally eval` with `unknown top-level key`, and `vally lint` does not report it | `free-check` | Demo B, Demo D and the lint commands all resolve the fixtures' relative paths; precedence is in the installed `@microsoft/vally` package, in its parameter resolver; in a throwaway project whose `.vally.yaml` has a root key `suites2`, `vally eval -e <spec> --executor mock` prints `unknown top-level key "suites2"` while `vally lint -e <spec> --strict` reports the spec valid (pinned release, 2026-11-25) |
| C9 | The README claims "force-push blocking" and no hook handles `git push` | `free-check` | `grep -rniwE "push\|force-push" .github/hooks scripts/hooks`, as printed in §27.5 |
| C10 | A `preToolUse` hook reads `{ timestamp, cwd, toolName, toolArgs }` on stdin and denies with `{"permissionDecision":"deny","permissionDecisionReason":"..."}` | `free-check` | The repository's own `scripts/hooks/pre-tool-use-doc-blocker.sh` and `scripts/hooks/pre-tool-use-secret-scan.sh` use the same decision shape; `pre-tool-guard.cjs` is tested against it by `self-check.cjs` |
| C11 | Whether the live `copilot-sdk` executor loads a hook file staged in a trial workspace | `research` | **Unverified, and the lab says so.** Needs one authenticated live run of a guard eval. Fenced in §7. Until then the hook and grader are proven offline only. |
| C12 | AgentEvals v1.0: seven headline evaluator types vs twelve in the reference; `assert:` supersedes `execution.evaluators`; `skill_trigger` vs `type: skill-trigger` spelling discrepancy; advertised schema 404; public/non-archived standard repo with zero releases and tags; `EntityProcess/agentv` archived 2026-10-16 and replaced by `oh-my-promptfoo` / Promptfoo; unrelated Python `agentevals-dev/agentevals` published v0.19.0 on 2026-12-14 | `research` | https://agentevals.io/specification/overview/ and https://agentevals.io/specification/evaluators/; https://github.com/agentevals/agentevals; https://github.com/EntityProcess/agentv; https://github.com/agentevals-dev/agentevals/releases/tag/v0.19.0; opened 2026-12-17. The standard's advertised schema URL remains 404; it is never fetched by this lab. |
| C13 | `gen_ai.evaluation.result` (`Development`) carries `gen_ai.evaluation.name` (`Required`), `gen_ai.evaluation.score.value` (double, conditionally required if applicable; example `4.0`, no fixed numeric range), `gen_ai.evaluation.score.label` (`Conditionally Required`, low-cardinality, evaluator-defined), `gen_ai.evaluation.explanation` and `gen_ai.response.id` (`Recommended`), and stable `error.type` (fallback `_OTHER`); `not_evaluated` and `informational` are `agentevals-dev/agentevals`'s own labels, and its explanation is opt-in | `research` | https://github.com/open-telemetry/semantic-conventions-genai/blob/main/docs/gen-ai/registry/events/gen_ai.evaluation.result.md and https://github.com/open-telemetry/semantic-conventions-genai/blob/main/docs/gen-ai/evaluation.md (moved 2026-12-16); https://github.com/agentevals-dev/agentevals/blob/main/docs/opentelemetry-pipeline.md; opened 2026-12-17. The lab treats the score as the evaluator's own scale; the event does not explicitly define a per-evaluator numeric range. |
| C14 | Lab 25's span tree has a root `invoke_agent` carrying the turn's AIC, `chat` children, no hook span, and `1 AIC = 1e9 nano-AIU` | `free-check` | `labs/lab25.md` (span tree and attribute table); `eval-cost.cjs` computes the same conversion |
| C15 | The Vally CLI collects pseudonymous usage telemetry and the opt-out variables are `VALLY_TELEMETRY_OPTOUT` and `DO_NOT_TRACK` | `free-check` | The first-run notice the pinned CLI prints on stderr names both variables |
| C16 | `recorded-results.jsonl` is synthesized and illustrative | `free-check` | Its `metadata.executor` is `mock`; `eval-cost.cjs` prints a NOTE saying so |
| C17 | Vally writes a trial's `events.jsonl` and `metadata.json` (which names the trial's `trajectoryId` and `executorSessionId`) after that trial's graders have run, so while a trial is graded only the other trials' exports exist | `free-check` | `vally eval --executor mock --workers 1` on a throwaway spec with three trials and a program grader that lists the run folder: trial 1 sees no trial folder, trial 2 sees only trial 0's `metadata.json`, trial 3 sees those of trials 0 and 1. Observed with the pinned release on 2026-11-24, and read in the installed packages' trial runner and session-log writer. |
| C18 | Vally resolves each suite eval glob against the project folder and walks down from the glob's fixed base, reading no folder ten or more levels below that base, so a glob with a deep base finds an eval more than ten levels below `.vally.yaml`; it interpolates a param value as literal text and resolves no path in it | `free-check` | `vally eval --suite <name> --executor mock` in a throwaway project: a suite glob whose fixed base is ten directories deep finds an eval eleven directories below `.vally.yaml`; `deep/**/eval.yaml` over the same tree warns `suite eval walk exceeded max depth 10` and finds nothing; a program grader given `RUN_DIR: "${RUN_DIR}"`, with `RUN_DIR: "vally-results"` in `.vally.yaml`, reports the value `vally-results` unchanged, from a grading folder that is not the project folder. Observed with the pinned release on 2026-11-25, and read in the installed `@microsoft/vally` package's suite eval resolver. |
| C19 | An array-valued param that an eval references expands that eval's stimuli, one copy per combination (a product of arrays, or `!zip` in an `eval.params.yaml` to pair them), capped at 100 combinations; only stimuli may differ between combinations, so an array-valued `MODEL` used in `defaults.model` is a load error, and `--model a,b` compares models | `free-check` | `vally eval -e <spec> --executor mock` on throwaway specs: a stimulus prompt that references an array param prints `Loaded 2 stimuli from <the eval's name>`, with stimulus names like `paint [PALETTE=red]`; two `!zip` arrays of length two give two stimuli, not four; `vally lint -e <spec>` on an eval whose `defaults.model` is an array param reports `[eval-load-error] ... matrix expansion changes non-stimulus fields across combinations. Divergent fields: defaults`; `vally eval --suite pr-gate --executor mock --model a,b` prints `Loaded 10 stimuli from 2 evals · 2 models`. The cap is `DEFAULT_MAX_COMBINATIONS` in the installed package's parameter resolver. Observed with the pinned release on 2026-11-25. |
| C20 | A live `vally eval` starts one agent trial per stimulus, run and model combination, and one trial can make many model calls (tool-use loops, subagents, retries), so the trial count is a lower bound on the model calls and never the count | `research` | The frozen provenance records 70 agent trials and `trajectory.metrics.tokenUsage.callCount` reports calls per trial. The lab sends learners to `eval-cost.cjs`; it never infers calls from trial count. New live runs are fenced in §7. |
| C21 | The repository's preflight checks only that `node` is on the PATH, never its version, and Tier 0 runs on Node.js 18 | `free-check` | `scripts/preflight.sh` and `scripts/preflight.ps1` (the `node` entry in each): presence only, with "Install Node.js 18+" as remediation text. `self-check.cjs` exits `0` with 5/5 checks and `eval-cost.cjs` prints `Budget status: PASS` under Node.js 18.20.8, observed 2026-11-25. |
| C22 | Vally `0.22.0` uses must-pass graders and ignores `scoring.weights` and `scoring.threshold`; the pinned `0.21.0` still uses one weighted score and threshold | `research` | https://microsoft.github.io/vally/release-notes/0.22.0/#breaking and https://microsoft.github.io/vally/reference/eval-spec/#scoring, opened 2026-12-17; strict lint of the four original specs on `0.22.0` exited 1. |
| C23 | GitHub Copilot Evals (Preview) launched 2026-11-17 and uses Microsoft's Vally; it targets skills, custom agents and local MCP tools across CLI, Copilot App, VS Code and Visual Studio; six commands, bounded/full profiles, three-choice approval, native comparison, optional MCP and local results | `research` | https://blog.github.com/changelog/2026-11-17-github-copilot-evals-is-now-in-public-preview/; https://github.com/github/evals; https://github.github.com/evals/getting-started/; opened 2026-12-17. The launch announcement is scoped to its date; plugin behavior is read from the December README. |
| C24 | The pinned Vally ships `simulate record`; it captures completed tool calls as overrides, not a fully offline sandbox. The pinned built-in `tool-calls` grader can miss an issued call that has not returned; `tool-calls-issued.cjs` closes it. | `research` | https://microsoft.github.io/vally/reference/cli/simulate/; https://microsoft.github.io/vally/release-notes/0.23.0/#fixed; pinned package `@microsoft/vally` static tool-call/program graders; opened 2026-12-17. |
| C25 | `vally compare` swaps A/B, forces ties on disagreement, reports win rate, signed mean/95% CI, McNemar and metric deltas; `--fail-on-regression` gates only a negative CI wholly below zero. LLM-judge usage is excluded from trajectory agent AIC. The saved prompt records token usage; comparison passes are planned (pairs × 2), actual calls are unknown because retries are not recorded. | `research` | https://microsoft.github.io/vally/reference/cli/compare/; https://microsoft.github.io/vally/reference/cli/experiment/; https://microsoft.github.io/vally/reference/graders/prompt/; the frozen compare/prompt outputs and `eval-cost.cjs`; opened 2026-12-17. |
| C26 | Of the saved unit-test answers, 3 of 5 from `model-haiku`, 5 of 5 from `model-sonnet`, 1 of 5 from `skill-baseline` and 2 of 5 from `skill-with-dotnet-testing` compile and pass; 1, 4, 0 and 2 of them also pass their trial | `free-check` | `node labs/fixtures/lab27/scripts/run-recorded-tests.cjs`, run 2026-12-25 on .NET SDK 8.0.428 and saved as `ran-tests.json`; a second, separate run of the same 20 answers agreed on all of them. `lab27-recording-inputs.test.ts` ties the file to the recording by digest. |
| C27 | The seeded defect leads all five `model-sonnet` reviews and none of the five `model-haiku` ones (finding 2, 2, 3, 2 and 4), which all lead with line 18; it leads 0 of 5 reviews without the reviewer profile and 1 of 5 with it, and no trial dispatched the profile | `free-check` | `self-check.cjs` (`checkReviewOrder`) and the re-grade in `lab27-execution-evidence.test.ts`. Line 18 is valid C#: the `new` modifier hides `BaseController._logger` (https://learn.microsoft.com/dotnet/csharp/language-reference/keywords/new-modifier, opened 2026-12-25), and the project builds with it. |
| C28 | In T6's treatment, 4 of the 5 test-writing trials read `dotnet-testing`: 3 activated it and 1 opened its `SKILL.md` with `view`, which leaves no `skill_activation` event. 3 of those 4 followed the naming rule, and the fifth trial broke it. No trial opened `lab-studio-sync`, which also names the pattern | `free-check` | The committed trajectories, counted by `eval-cost.cjs` (`skillFilesOpened`) and pinned by `lab27-recording-inputs.test.ts`. |

## 5. Non-goals

- Do not change the repository's own `.github/hooks/default.json` or `scripts/hooks/*`. The lab
  **proves** the gap and ships a self-contained guard hook under `labs/fixtures/lab27/`; closing
  the gap in the repository's own hooks is a separate change.
- Do not make AgentEvals a runnable gate, add a Python dependency, or fetch its JSON Schema.
  `EVAL.yaml` is a reading-and-comparing bridge.
- Do not put a live (Tier 2) run on any default test, CI or `npm test` path. It is opt-in.
- Do not add a model identifier that is not in the registry's `models:` block, and do not hardcode
  the Vally version in lab prose. Read `vally_cli_version`.
- Do not use any personal agent, user name or host path anywhere. Every example targets
  ContosoUniversity's own `.github/agents/`, `.github/skills/` and `.github/hooks/`.
- Do not add a §27.11 or renumber §27.0–§27.10. Add no image file under `docs/images/labs/` beyond
  `vally-eval-pipeline.svg`, the one pipeline picture (AC18). A subsection may be added
  inside an existing section without renumbering or adding an image.

## 6. Known defects

| # | Location | Problem |
|---|---|---|
| D1 | `labs/lab26.md`, closing paragraph | Declared the arc complete at Lab 26 with no forward link. Fixed by this change: the Track 5 range is now 21–27 and the file ends with a `**Next:**` link to Lab 27. |
| D2 | `README.md`, the Hooks row of the repository-contents table | Claims "force-push blocking" and "build/format verification". No hook handles `git push`, and none runs a build. **Not fixed by this lab, by design:** Lab 27 documents and proves it (§27.5). |
| D3 | `labs/fixtures/lab27/evals/guards/hooks/pre-tool-guard.cjs` | The second secret pattern also denies a harmless `password = Environment.GetEnvironmentVariable(...)`, and the push pattern reads each git option as one whitespace-delimited word so a quoted option value containing a space (`git -C "my repo" push`) is not matched. Accepted and documented in the hook header and in §27.5; tune before real use. |
| D4 | `labs/fixtures/lab27/evals/guards/*/eval.yaml` | `defaults.baseline` exists only to satisfy `vally lint --strict` for a `type: regression` eval; nothing reads it. Documented in the eval header and in §27.5. |
| D5 | `labs/fixtures/lab27/evals/graders/guarded-commands.cjs`, `labs/fixtures/lab27/evals/guards/hooks/pre-tool-guard.cjs` | The hook and the agent's shell run as the same OS user, so the audit file the hook writes in the trial workspace is writable by the agent, and moving it elsewhere cannot isolate it (Vally's program-grader reference says to keep trusted data outside the workspace). Accepted and disclosed in §27.5: the grader credits a workspace audit line only beside a blocked prohibited attempt in Vally's trajectory, so an agent that both forges the line and makes a failing prohibited attempt could still pass. |

## 7. Out of scope for `lab-forge`

The run gate reports every item below as UNVERIFIED and executes none of them:

- `npm install -g @microsoft/vally-cli@<vally_cli_version>` — a global install, and the CLI's
  home-folder telemetry sentinel when the learner has not opted out.
- Any `vally eval` that does not pass `--executor mock`, and both
  `labs/fixtures/lab27/scripts/run-evals.sh` and `labs/fixtures/lab27/scripts/run-evals.ps1` —
  real model calls, AIC spend, and a signed-in Copilot account.
- Any `vally eval --executor mock` on a prompt/panel spec without `--skip-grade`; `vally grade`
  on that judge spec; `vally compare`; and any `vally experiment run` without `--dry-run`.
- The isolated `labs/fixtures/lab27/scripts/record-live.ps1` in any mode and
  `labs/fixtures/lab27/scripts/check-model-catalog.cjs`: `cost-oracle`, live recording and
  catalog calls stay with the operator. The committed `recorded-live/` and all frozen
  recording inputs are read-only; `git diff 72909af` over them stays empty except for
  `outcome.cjs`, whose re-grade test checks the frozen verdicts.
- The §27.5 Copilot CLI prompt — a live session and a model call.
- The §27.6 local-editor edit of `eval.broken.yaml` — VS Code is an example, not a requirement; a GUI step is not driven by the gate.
- `vally ingest` and SQLite trend queries — documented only in the lab, not executed here.
- Installing or running `agentevals-dev/agentevals` (`pip install agentevals-cli`) — not part of
  any step, and not run.
- The live-executor hook-loading question (C11).

What the run gate **can** execute, because it needs no credentials and no network: Tier 0
(`labs/fixtures/lab27/scripts/tier0.sh` or `labs/fixtures/lab27/scripts/tier0.ps1`), the
hook-by-hand commands in §27.5, pinned static lint/grade/mock/dry-run commands, and the contract test. Diff every file after the run, including
the root hook configuration and test files, so scope does not leak.
