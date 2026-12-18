# Changelog

All notable changes to the **Day-in-the-Life Copilot Lab** are documented here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and
this project adheres to [Semantic Versioning](https://semver.org/) at the
content-release level (lab arc + tooling, not the underlying ContosoUniversity
demo app).

## [Unreleased]

### Added
- **Lab 27 — real Vally evals and value-add comparisons.** The lab now analyzes a frozen
  K = 5 recording at 0 AIC: models, agents and skills share pass rate, `pass@K`, `pass^K`,
  root-only AIC per trial and per passing trial, wall time and turns. Deterministic outcome
  graders reject empty activity; an opt-in prompt judge and pairwise comparison are documented
  separately from agent AIC. The standalone Tier 1 comparison route budgets 30 minutes; the
  free PR quality gate propagates failures and keeps mock verdicts separate from priced usage.
  The registry retains the Vally pin and records why the newer release was not adopted; the
  8/40 core pacing and M6b deck are unchanged.
- **Workshop diagrams, described once and drawn in the Teaching SPA and the Reveal.js deck.** The
  seven diagrams the module slides carried as box-drawing text (M1 memory
  layers and the `.github/` tree, M2 MCP configuration layers, M5b runtime
  modes, M5c hooks around an extension, M6 tmux meta-loop, M6b evaluation
  pipeline and tier boundary) are described in
  `workshop/spa/content/diagrams.json` and drawn by one shared kit
  (`workshop/spa/src/content/diagram-kit.mjs`, `diagram-kit.css`,
  `diagram-runtime.mjs`): routed wires, icons, a detail panel, and
  Prev/Next or arrow-key stepping.
  - The standalone Reveal.js deck (`npm run build:slides`) used to set
    every fenced block as code, so 75-column boxes wrapped mid-line. It now
    draws the flows and the tree at build time, carries no box-drawing
    text, marks every section `class="slide"` so the density gate can
    measure it, and runs at the 1920×1080 stage the theme was designed for.
  - The Teaching SPA draws the same six flows (it drew three) and still
    explores trees.
  - Lab 27 gains `docs/images/labs/vally-eval-pipeline.svg`, and Labs 21, 22,
    23, 24, and 26 gain five Track 5 execution SVGs (`lab21-managed-settings-lockdown.svg`,
    `lab22-speckit-org-catalog.svg`, `lab23-sdlc-gates-rework.svg`,
    `lab24-funnel-task-dispatch.svg`, `lab26-copilot-app-canvases.svg`), bringing
    `docs/images/labs/` to thirteen lab diagrams. In Lab Studio the Lab 25 span
    tree and the Lab 27 pipeline are interactive: pick a span or a stage with the
    mouse or the arrow keys.
  - New checks: `tests/workshop/diagram-kit.test.ts`,
    `tests/workshop/diagram-slides.test.ts`, and a browser check,
    `tests/workshop/diagrams-browser-check.mjs`. `npm run test:diagrams`
    builds both surfaces and runs all three.
  - The Reveal.js deck projects a slide's headings, drawings, code, tables
    and point leads while routing full prose to Reveal's `data-notes`
    speaker view so no slide exceeds the 90-word `deck-density` ceiling
    (see `workshop/README.md` and `tests/workshop/slide-fit.test.ts`).
  - Lab 25 embeds `docs/images/labs/otel-span-tree.svg` beside its span
    tree, and Lab 27's spec describes its pipeline picture on all three
    surfaces.
  - The Teaching SPA breaks long paths and flags in inline code and, on a
    narrow screen, in table cells, so no segment scrolls sideways at 320px.
- **Repository dashboard canvas** (`.github/extensions/repository-dashboard/`) —
  a project-scoped Copilot CLI extension showing issues, pull requests and
  GitHub Actions runs in one view, with failure breakouts, Copilot fix
  recommendations, and one-click handoff of an issue to a new Copilot session.
  Issue and CI text is fenced as untrusted data and shown verbatim for approval
  before it is sent; see the extension README for the limits and request
  security model.
- **Copilot Lab Studio** (`lab-studio/`) — a browser-based guided runner for
  **all 26 labs**. A React SPA walks the learner through each lab against a
  sandboxed mini-ContosoUniversity workspace, with a terminal "bench" that
  drives a **live Copilot session via `@github/copilot-sdk`** (agents, skills,
  instruction discovery, hooks, subagent delegation, and MCP tool calls are
  real) and a **simulated GitHub tab** (issues, PRs, Actions runs, rulesets)
  for everything that needs a remote — where the AI inside each simulated
  workflow (PRD generation, the coding agent, code review, @copilot
  iteration) is itself a real Copilot session. Governance labs (16, 17, 20)
  verify authored config shapes server-side and use knowledge-check quizzes.
  Each step has a Verify check against actual workspace/session/platform
  state. Sandbox containment: a write-scoping permission handler plus a
  per-workspace git repo. `cd lab-studio && npm install --include=dev &&
npm start`.
- **Lab Studio sync tooling** — deterministic drift detection between
  `labs/*.md` and the studio's adapted content (`npm run drift` /
  `npm run drift:accept` against a hash baseline in
  `lab-studio/lab-sources.json`), plus a `lab-studio-maintainer` custom
  agent and `lab-studio-sync` skill in `.github/` that encode the
  markdown-to-studio adaptation rules for agent-assisted repair.
- **Lab 23 — Custom SDLC Stages, Gates & the Rework Loop** (EPIC-001, #52).
  The second content lab of the enterprise-harness arc: how an org adds its
  own stages to the Spec Kit SDLC, gates them, and handles rework — without
  forking anything.
  - `labs/lab23.md` — declaring stages in an extension, placing them with a
    workflow overlay, gate semantics, the rework loop, and
    `specify workflow run` / `status --json` / `resume` with the run state at
    `.specify/workflows/runs/<run-id>/`.
  - `labs/fixtures/lab23/contoso-review/` — the extension Lab 22's
    `bundle.yml` already pinned, providing `speckit.contoso-review.epic` and
    `speckit.contoso-review.qa-review` with their templates and a
    Bash/PowerShell script pair. Installing it resolves the
    `extension:contoso-review@1.0.0` reference Lab 22 left open; the
    `workflow:contoso-sdlc@1.0.0` reference stays open until Lab 24.
  - `labs/fixtures/lab23/overlays/contoso-stages.yml` — inserts
    `epic → review-epic` before `specify` and `qa-review → review-qa` after
    `implement`, composing above the base workflow rather than editing it.
  - Traps the lab teaches explicitly, each verified by running the pinned
    release rather than assumed: a command's middle segment **must** equal
    `extension.id` (enforced at *install*, not at parse); `strategy` is
    **preset-only** and is rejected on an extension's templates; overlay
    anchors resolve against the **base** step list, so an overlay cannot
    anchor on a step it inserted itself; sibling edits sharing an anchor
    apply in **authoring order**; and an overlay lands under the **extended**
    workflow's id, not its own.
  - Five honest caveats, none softened: invoking a command directly is not
    blocked (and the direct invocation is `--agent speckit.plan` on the
    `--commands` layout, `/speckit-plan` on skills — the dotted slash form
    exists on neither); hook events are a fixed list of twenty over ten core
    commands and an **unknown event name installs clean and silently never
    fires**; `.specify/feature.json` is gitignored and `git checkout` alone
    does not switch features; **a gate cannot rewind** — `on_reject` is
    `abort` | `skip` | `retry`, so rework is `retry` + `resume` rather than a
    backward jump; and **validation is staged**, so a ✓ from `overlay add`
    does not mean `resolve` or `run` will pass.
  - `docs/_meta/registry.yaml` re-verified 2026-09-28: `spec_kit_version`
    unchanged at `1.0.12`, `last_verified` advanced. No version literal
    appears in the lab.

- **Lab 22 — Centralized Spec Kit Templates & the Org Catalog** (EPIC-001,
  #51). The first content lab of the enterprise-harness arc: how an org
  distributes customized spec, plan and tasks templates without forking
  Spec Kit.
  - `labs/lab22.md` — the resolution stack (overrides → presets →
    extensions → core, each file resolving independently), the Copilot
    integration layout choice presented **by surface** (skills at
    `.github/skills/speckit-<command>/SKILL.md` are VS Code chat slash
    commands, but in **Copilot CLI** they are model-invoked and there is no
    `/speckit-specify`; `--integration-options="--commands"` writes
    `.github/agents/speckit.<command>.agent.md`, which **is** Copilot CLI's
    custom-agent format), and the org catalog framed as a supply-chain
    control.
  - `labs/fixtures/lab22/` — an installable org preset demonstrating
    three composition strategies (`replace`, `wrap` with
    `{CORE_TEMPLATE}`, `append`), a `bundle.yml` pinning preset +
    extension + workflow as one versioned install, and a
    `preset-catalogs.yml` + `catalog.json` pair showing `install_allowed`
    against a discovery-only community catalog.
  - Three traps the lab teaches explicitly, each verified against the
    pinned release rather than assumed: `specify init --preset` **warns
    and exits 0** on a URL instead of rejecting it, leaving the project
    silently unconfigured; a project `preset-catalogs.yml` **replaces**
    the built-in catalog stack rather than merging with it; and
    `specify preset resolve` takes a *template* name, not a preset id.
  - `docs/_meta/registry.yaml` re-pins `spec_kit_version` to `1.0.12`
    (verified 2026-09-25). Spec Kit shipped thirteen releases in the five
    weeks to that date — two of them while this lab was being written —
    so the pin moved twice during the work. No version literal appears in
    the lab body.

  The acceptance gate stays at **13 files / 213 tests**: the lab's
  artifacts live under `labs/fixtures/lab22/`, which the suites do not
  enumerate, so no count moved and no test was weakened.

- **Registry and scaffolding for the enterprise-harness arc** (EPIC-001,
  #48 — merged via #60). Groundwork so Labs 21–26 satisfy every existing
  CI gate from their first commit, before any lab content is written.
  - `docs/_meta/registry.yaml` gains `spec_kit_version` (`1.0.10`,
    verified 2026-09-23) with `spec_kit_version_last_verified` and a
    standing re-verification obligation, plus an `azure_monitor` block
    carrying the Data Collection Rule and Endpoint (`2024-03-11`),
    workspace tables (`2026-03-01`, keeping `2025-07-01` as
    `*_previous`) and Logs Ingestion data-plane (`2023-01-01`) API
    versions. Labs read these keys instead of hardcoding a version.
  - Six `labs:` entries and six `labs/lab21.md`–`labs/lab26.md` stubs,
    each carrying frontmatter that matches the registry exactly and no
    version literal in the body.
  - `README.md` and `labs/setup.md` gain the enumeration rows
    `enumeration-parity` requires, so the gate stays green from the
    first commit rather than being allowlisted around.
  - The weekly content audit grows from seven checks to **nine**:
    report-only check 8 (Spec Kit release) and check 9 (Azure Monitor
    API versions). Both flag drift as needs-review and never edit a pin.

  The acceptance gate grows from 183 to **213** tests as the
  `it.each`-parameterised suites pick up six more labs. No test was
  weakened to accommodate a stub.

### Changed

- Retired `tests/meta/phase-a-findings-schema.test.ts` — modernize-arc
  Phase A audit instrumentation. The one-time findings report has
  been moved to `docs/archive/phase-A-findings.md` for historical
  reference; no test asserts against it.
- Retired `tests/meta/all-phases-have-tests.test.ts` — modernize-arc
  phase 0–8 directory-mapping guard. Arc is shipped; guard is no
  longer needed.

### Corrections

- The v2.1.0-workshop release notes listed "19 pre-existing vitest
  failures in tests/meta/phase-a-findings-schema.test.ts" as a known
  issue. That was inaccurate: canonical HEAD at tag time passed
  393/393. The failures only manifested when a local orchestrator
  loop rotated `.orchestrator/` to a `.bak-*/` dir, orphaning the
  still-tracked `.orchestrator/phase-A-findings.md` file from the
  working tree. This chore permanently removes the path coupling.

---

## [2.1.0-workshop] — 2026 advanced Copilot CLI workshop arc (Phases 0–6)

Builds a delivery layer on top of the `[2.0.0-modernize]` lab content so the
repo can be run as a live **4-hour advanced Copilot CLI workshop**. The labs
remain authoritative for self-paced study; this release adds the presenter
surface (slides + speaker scripts), attendee surface (preread + handout), and
facilitator surface (guide + timing + rehearsal + a11y + fallbacks) needed to
deliver the session end-to-end.

### Highlights

- **6 workshop modules** authored end-to-end in `workshop/slides/` and
  `workshop/speaker-scripts/` (M1 extensibility architecture, M2 multi-server
  MCP, M3 multi-agent orchestration, M4 gh-aw CI agent, M5 enterprise plugin
  marketplace, M6 A2A/ACP + tmux orchestrator meta-loop).
- **Three-artifact attendee/presenter split** — `workshop/facilitator-guide.md`,
  `workshop/attendee-preread.md`, `workshop/attendee-handout.md` with a
  minute-by-minute `workshop/timing-plan.md` (machine-readable YAML sums to 240).
- **Delivery safety net** — `workshop/rehearsal-checklist.md` (Tech + Room +
  Slides + Demos + Backup sections, 40+ checks), `workshop/a11y-notes.md`
  (WCAG 2.1 AA — 4.5:1 body / 3:1 large, alt-text, captions, keyboard nav),
  `workshop/fallback-screenshots/` index + 6 tracked placeholder stubs (M1–M6).
- **Workshop test suite** grew **36 → 75** vitest tests across
  `tests/workshop/` (5 files), including a regression that asserts slide
  minutes match `curriculum.md` and an a11y smoke that fails on empty alt
  text.
- **Handout PDF path** — opt-in `make handout-pdf` Makefile target (pandoc +
  wkhtmltopdf) produces `workshop/dist/attendee-handout.pdf`.
- **Readiness slice (Phase 0, ships independently)** — `scripts/preflight.sh`
  - `scripts/preflight.ps1` with fail/warn/pass classification, `README.md`
    top-of-file **Pre-Workshop Setup Checklist** with 1-week-ahead share
    callout, and a **Lab 14 WSL compatibility matrix** in `labs/lab14.md`
    (supported / recommended / degraded / unsupported / not-tested).

### Phase summary

|   Phase | Theme                                            | Outcome                                                                                                |
| ------: | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| Phase 0 | Attendee readiness release (ships first)         | `scripts/preflight.{sh,ps1}`, README prework section, Lab 14 compatibility matrix.                     |
| Phase 1 | Curriculum finalization + pacing audit           | `workshop/curriculum.md` 6-module plan, time-budget test (≤ 240 min, ≥ 15% contingency).               |
| Phase 2 | Slide framework (lowest maintenance)             | Plain HTML+CSS build pipeline, outcome-based tests (build, asset resolution, demo-command resolution). |
| Phase 3 | Module authoring (3 sub-phases × 2 modules)      | All 6 slide decks + speaker scripts, demo-density + cue-ladder tests.                                  |
| Phase 4 | Three-artifact split + timing plan + handout-pdf | Facilitator / preread / handout split, timing-plan YAML, opt-in PDF target.                            |
| Phase 5 | Rehearsal + accessibility + fallback screenshots | Rehearsal checklist, a11y notes, fallback-screenshot index with M1–M6 stubs.                           |
| Phase 6 | Release prep                                     | Final test sweep, rubber-duck review, this changelog, annotated tag.                                   |

### Added

- `workshop/curriculum.md`, `workshop/timing-plan.md`,
  `workshop/facilitator-guide.md`, `workshop/attendee-preread.md`,
  `workshop/attendee-handout.md`, `workshop/rehearsal-checklist.md`,
  `workshop/a11y-notes.md`, `workshop/fallback-screenshots/README.md` + 6
  `.placeholder` stubs (M1–M6).
- `workshop/slides/module-0{1..6}/` — built HTML + markdown source for all 6
  modules.
- `workshop/speaker-scripts/module-0{1..6}-*.md` — matching presenter scripts
  with explicit demo commands, cue ladders, and time-drift triggers.
- `scripts/workshop/build-slides.mjs` — slide build tool.
- `scripts/preflight.sh`, `scripts/preflight.ps1` — prereq checker with
  fail-vs-warn classification and Lab 14 compatibility-matrix awareness.
- `Makefile` — `slides`, `handout-pdf` targets.
- `tests/workshop/` (5 files, **75 tests total**, up from 36):
  `time-budget.test.ts` (18), `slides.test.ts` (6), `speaker-scripts.test.ts` (20),
  `phase-4-artifacts.test.ts` (21), `phase-5-rehearsal.test.ts` (10).
- `tests/scripts/preflight.test.ts` — preflight fail/warn classification.
- README.md **Pre-Workshop Setup Checklist** top section.
- `labs/lab14.md` WSL compatibility matrix.

### Changed

- `docs/_meta/registry.yaml` — presenter-pace numbers audited against the
  finalized curriculum.

### Known issues

- **19 pre-existing vitest failures** in `tests/meta/phase-a-findings-schema.test.ts`
  inherited from the earlier cleanup arc — **explicitly out of scope** for
  this release. Full vitest sweep at tag time: **374 passed, 19 failed (1
  file)**. Workshop suite: **75/75 green**. `dotnet test`: **56/56 green**.
  The failing meta suite is tracked against the cleanup arc, not the
  workshop arc, and does not block workshop delivery.

### Guarded surfaces (untouched in this arc)

- `scripts/preflight.sh` / `scripts/preflight.ps1` (once Phase 0 landed),
  `workshop/curriculum.md` (once Phase 1 finalized), `docs/_meta/registry.yaml`,
  `workshop/slides/` built output, `workshop/speaker-scripts/`,
  `scripts/workshop/build-slides.mjs`, `package.json`, `package-lock.json` —
  zero devDependency additions across the arc.

---

## [2.0.0-modernize] — 2026 modernization arc (Phases 0–8)

This release modernizes the lab from a 10-lab .NET-only demo into a 14-lab,
two-track (`.NET` + `Node`) hands-on experience covering the full GitHub
Copilot agentic surface circa 2026 — plugin marketplaces, Fabric MCP, A2A/ACP
orchestration, tmux-driven multi-pane workflows, weekly content auditing,
token-conscious model selection, and a complete TDD/meta-test discipline.

### Phase summary

|   Phase | Theme                                     | Outcome                                                                             |
| ------: | ----------------------------------------- | ----------------------------------------------------------------------------------- |
| Phase 0 | Foundations & guardrails                  | Registry (`docs/_meta/registry.yaml`), devcontainer hardening, lab-structure tests. |
| Phase 1 | Currency refresh + plugin marketplace lab | New Lab 11 + `plugin-template/`.                                                    |
| Phase 2 | Memory & learning for local environments  | Memory MCP wiring, instinct lifecycle, hooks.                                       |
| Phase 3 | .NET consolidation + Node parity track    | Move .NET under `dotnet/`, add `node/` Fastify+Drizzle stack, `make test-all`.      |
| Phase 4 | Weekly staleness audit                    | gh-aw `weekly-content-audit` workflow + audit-report template.                      |
| Phase 5 | Fabric MCP + Fabric notebooks             | New Lab 12 with offline Parquet simulator fallback.                                 |
| Phase 6 | A2A/ACP orchestration + tmux pattern      | New Labs 13 & 14, `scripts/orchestrator/` scripts, orchestrator-rubric prompt.      |
| Phase 7 | Token optimization & model selection      | `docs/token-and-model-guide.md`, `/cost-check` prompt, Cost Budget sidebars.        |
| Phase 8 | Integration, polish, release              | README/TROUBLESHOOTING/CHANGELOG, registry CLI bump, meta-tests, release tag.       |

### Added

- **Labs 11–14.**
  - Lab 11 — _Building & Distributing a Copilot Plugin_ (Phase 1): enterprise
    marketplace, private registry, SBOM, allowlist policy. Ships
    `plugin-template/` scaffold with manifest schema + tests.
  - Lab 12 — _Fabric MCP with Copilot CLI & VS Code_ (Phase 5): lakehouse
    enumeration, inline-chat & agent-mode notebook editing, **offline Parquet
    simulator fallback** for Codespaces learners without Fabric auth, notebook
    hygiene hook (`strip-notebook-outputs`).
  - Lab 13 — _A2A Concepts with Copilot CLI ACP_ (Phase 6a): two-agent
    (implementer + critic) walkthrough on the Node app, `task` /
    `write_agent` / `read_agent` primitives, three failure modes with
    mitigations.
  - Lab 14 — _Orchestrator + tmux Pattern (Deep-Dive)_ (Phase 6b): long-lived
    orchestrator pane + short-lived worker panes, prescribed
    `plan → implement → handoff → clear → qa → clear` cycle,
    `scripts/orchestrator/{tmux-start,handoff,clear-context}.sh`,
    `orchestrator-rubric` prompt, worked example on Node `/api/courses`.
- **Node track (Phase 3):** complete `node/` workspace (Fastify 5 + Drizzle ORM
  - Vitest + Playwright) with parity domain (Student / Course / Instructor),
    in-memory SQLite via `better-sqlite3`, SSR pages, and integration tests
    reaching ≥80% line coverage (validated by `tests/meta/coverage-threshold.test.ts`).
- **Per-track appendices** under `labs/appendices/dotnet/` and
  `labs/appendices/node/` — labs themselves stay language-agnostic.
- **Top-level `Makefile`** with `test-all`, `test-dotnet`, `test-node`,
  `lint-labs`, plus E2E variants.
- **Fabric MCP config** at `mcp-configs/copilot-cli/individual/fabric.json` and
  `mcp-configs/vscode/individual/fabric.json` with offline-fixture fallback
  (no MCP-side env-var toggle — the offline path skips the MCP entirely and
  reads a local Parquet fixture; see Lab 12 §12.2).
- **Plugin registry tooling**: `plugin-template/` scaffold, manifest JSON
  schema, dry-run install test, allowlist-policy test (Phase 1).
- **`docs/_meta/registry.yaml`** as the single source of truth for CLI floor,
  gh-aw schema, MCP pins, model tiers, and lab pacing — consumed by ≥3 labs
  (`tests/content-currency/registry-consumed.test.ts`).
- **Weekly content audit** (Phase 4): `.github/workflows/weekly-content-audit.md`
  gh-aw workflow runs Sundays 05:00 UTC + manual dispatch, opens one PR with
  generated `docs/_meta/audit-report.md`, auto-labeled and reviewer-assigned
  via CODEOWNERS, drafted when changes exceed
  `audit.draft_pr_if_changes_exceed`.
- **Memory & learning surface (Phase 2):** continuous-learning instinct
  roundtrip tests, skills consolidation tests, decision-tree coverage
  test, `strip-notebook-outputs` hook.
- **Orchestrator scripts** (`scripts/orchestrator/`) — Bash entrypoints used
  by Lab 14 and the orchestrator pattern itself.
- **Token-and-model guide** (`docs/token-and-model-guide.md`) covering all
  registered model IDs with cost/quality/latency guidance (Phase 7).
- **`/cost-check` prompt** (`.github/prompts/cost-check.prompt.md`) — on-demand
  session-footprint advisor (Phase 7).
- **Cost Budget sidebars** added to Labs 07, 10, 13, 14 with order-of-magnitude
  token estimates per pattern.
- **Meta tests** (`tests/meta/`):
  - `all-phases-have-tests.test.ts` — every plan phase 0–8 has at least one
    test file in its canonical directory; `CHANGELOG.md` references each
    phase by name.
  - `coverage-threshold.test.ts` — Node line coverage ≥ 80%; root vitest
    suite ≥ 25 test files.
- **CHANGELOG.md** (this file) at the repo root.

### Changed

- **.NET solution consolidation:** `ContosoUniversity.sln` and all five
  projects moved under `dotnet/` (Phase 3). Solution-path test
  (`tests/build/solution-paths.test.ts`) enforces the new layout.
- **README.md:** Lab Modules table grew from 10 → 14 entries; Repository
  Structure now reflects `dotnet/`, `node/`, `plugin-template/`,
  `scripts/orchestrator/`, `docs/_meta/`, `docs/token-and-model-guide.md`,
  `tests/`, `Makefile`, and `CHANGELOG.md`; Useful Commands now leads with
  `make test-all` and per-track targets.
- **TROUBLESHOOTING.md:** added per-lab/per-track sections for the Node path,
  Lab 11 plugin registry auth, Lab 12 Fabric MCP auth (incl. offline
  fallback), Lab 14 tmux pitfalls, and the `/cost-check` "session store
  empty" carry-forward; surfaced a Known Limitations table for cross-phase
  carry-forwards rather than silently fixing them in Phase 8.
- **AGENTS.md:** added a Token discipline block (Phase 7) summarizing default
  model selection, batched tool calls, and pointers to
  `docs/token-and-model-guide.md` + `/cost-check`.
- **`docs/_meta/registry.yaml`:** `copilot_cli_version_floor` bumped to
  `1.0.35-4` (latest npm prerelease as of release).
- **Vitest config:** `node/vitest.config.ts` now wires `@vitest/coverage-v8`
  with app-only `include`/`exclude` (Phase 8).

### Deprecated

- **Older `continuous-learning` skill** — superseded by the
  `continuous-learning-v2` instinct-based system in Phase 2. The legacy skill
  remains in-repo for back-compat with existing forks but should not be used
  for new instinct authoring.

### Removed

- Nothing user-facing. The Phase 3 .NET move was a relocation, not a deletion;
  legacy paths under the repo root no longer exist after consolidation.

### Fixed

- No load-bearing fixes in this release. Several non-blocking carry-forward
  items (workflow typo, CODEOWNERS placeholder, unpinned `nbdime`) are
  documented under TROUBLESHOOTING § Known Limitations and slated for the
  Phase 4 weekly audit to surface.

### TDD discipline

Every phase landed via a separate **RED commit** containing only failing
test files, followed by GREEN implementation commits one concern at a time.
Per-file `git add` only; conventional commit prefixes throughout
(`test:`, `feat:`, `chore:`, `docs:`, `fix:`); every commit carries the
`Co-authored-by: Copilot` trailer. Final test surface entering release:

- Root vitest: ≥ 203 tests across ≥ 31 files.
- .NET (`dotnet test`): 56 / 56.
- Node (`pnpm -C node test`): 28 / 5 (10 baseline tests in 2 files, plus 18
  new tests in 3 new integration files added in Phase 8 to lift line coverage
  to 92.94%).
- Node line coverage: ≥ 80% (Phase 8 floor).

### Cleanup (post-tag)

Post-release validation + deferred-findings sweep landed on
`feature/modernize` after the `v2.0.0-modernize` tag was cut. No
caller-visible behavior changes; the release contract is unchanged.
Test surface grew from **290 tests across 37 files** to **302 tests
across 40 files** as deferred-test debt and enumeration gaps were
closed. Annotated tag was re-pointed at the cleanup HEAD; see the
`v2.0.0-modernize` tag message for the force-move details.

- **Phase B — enumeration parity.** `docs/_meta/registry.yaml` `labs:`
  block previously enumerated only 4 of 14 labs (01, 05, 10, 11),
  leaving labs 02–04, 06–09, and 12–14 invisible to the weekly-audit
  pacing check. Added the 10 missing entries with `title` +
  `pace_presenter_minutes` / `pace_self_minutes` pulled from each
  lab's frontmatter. `tests/meta/enumeration-parity.test.ts` (RED in
  Phase A) flipped GREEN; a narrow allowlist codifies that
  `labs/setup.md` is a grouped narrative redirect stub and not a
  per-lab manifest (the authoritative index is the README Lab Modules
  table).

- **Phase C — shipped-but-unwired machinery validated end-to-end.**
  Four pieces of code that landed in the modernize arc but were never
  exercised in CI got install paths, fixtures, and proof tests:
  - **Lab 12 offline Parquet fallback** — generated and committed
    `labs/fixtures/lab12/sales.parquet` plus
    `scripts/generate-lab12-fixture.py`. Lab 12's offline-simulator
    story had been advertised in 3+ places but the fixture directory
    did not exist on disk.
  - **Notebook `strip-outputs` hook** — wired into a repo-managed
    `.githooks/pre-commit` installed by the devcontainer
    `postCreateCommand` via `git config core.hooksPath`. Previously
    documented only inside Lab 12 as an optional manual step.
  - **`plugin-template/` install path** — gave `install.mjs` a real
    CLI entry point. Fixed a real defect: the script previously
    exited 0 even on a broken manifest, so the `# expect ok=true`
    assertion in the template README was false-advertising. Now
    validates name, version, minimum_cli_version, and entrypoints
    with 0 / 1 / 2 exit-code discipline.
  - **Weekly-audit gh-aw workflow** —
    `tests/workflows/weekly-audit-compiles.test.ts` shells out to
    `gh aw compile` against a sandboxed copy of `.github/` and
    asserts exit-0; a `make lint-workflows` target was added for
    local validation.

- **Phase D — deferred findings #6/#8/#9 + gh-aw schema migration.**
  - **Finding #6 (lab14 parity):** added
    `tests/lab-structure/lab14-exists-and-linked.test.ts` for symmetry
    with labs 11–13 and upgraded the `labs/lab13.md` § Next steps
    forward bridge to a live `[Lab 14](lab14.md)` hyperlink.
  - **Finding #8 (cross-lab connective tissue):** Lab 11's "What's
    next" now hyperlinks Labs 12/13/14; Lab 12 carries a "Builds on
    Lab 11" prereq callout; Lab 13 has a background callout linking
    Labs 11 & 12; Lab 14's cross-references include Labs 11 & 12; the
    README Lab Modules table carries a one-line learning-path note
    (`01–10 core sequence / 11 standalone / 12 standalone (Fabric) /
13 → 14 sequential`).
  - **Finding #9 (coverage-threshold refactor):**
    `tests/meta/coverage-threshold.test.ts` now reads
    `node/coverage/coverage-summary.json` directly and skips with a
    warning if the summary is absent, instead of spawning a nested
    vitest invocation. Points developers at `make test-node`.
  - **gh-aw schema migration:** `make lint-workflows` was broadened
    to bare `gh aw compile` (all workflows, not just weekly-audit).
    `.github/workflows/code-review.md` was migrated to the gh-aw
    v0.50.1 schema: the deprecated `add-pr-comment` sub-key was split
    into `add-comment` + a separate `add-labels: allowed: [ai-review]`
    safe-output, and frontmatter `pull-requests: write` was dropped to
    `read` (write-level frontmatter perms are rejected by v0.50.1 —
    writes must route through safe-outputs). The workflow's
    `code-review.lock.yml` was compiled for the first time (the file
    did not previously exist), functionally enabling the code-review
    workflow to run in GitHub Actions. `gh aw compile` also
    deterministically drops an auto-generated dispatcher descriptor
    at `.github/agents/agentic-workflows.agent.md`; it is committed so
    subsequent `make lint-workflows` runs do not dirty the tree.
  - **Agent prompt preservation:** the code-review workflow prompt
    was updated to explicitly instruct the agent to invoke
    `add-labels` after commenting, preserving the old single-output
    auto-labeling behavior under the new split safe-output schema.

Final test surface entering the re-annotated `v2.0.0-modernize` tag:

- Root vitest: **302 / 302** across **40 files** (was 290 / 37).
- `make test-all`: 56 .NET + 28 node + 302 root, all GREEN.
- Node line coverage: **92.94%** (floor 80%, unchanged).
- `gh aw compile`: **3 workflows** compile cleanly (was 1 —
  `weekly-content-audit.md` only); 1 non-blocking fuzzy-schedule
  warning on `weekly-content-audit.md` preserved.

Cleanup arc: 22 commits `44d38d4..d815281`, all conventional-prefixed
with per-file `git add` and the `Co-authored-by: Copilot` trailer.

### Migration notes for existing forks

- The .NET solution moved from the repo root to `dotnet/`. Update CI scripts
  and IDE recent-projects lists to point at `dotnet/ContosoUniversity.sln`.
- `make test-all` is the new canonical entry point. `dotnet test` against the
  old root-level paths will fail; use `make test-dotnet` instead.
- The `node/` workspace requires Node 18+ and pnpm. `corepack enable` is the
  shortest path to a working pnpm.

[Unreleased]: https://github.com/ms-mfg-community/day-in-the-life-copilot-lab/compare/v2.0.0-modernize...HEAD
[2.0.0-modernize]: https://github.com/ms-mfg-community/day-in-the-life-copilot-lab/releases/tag/v2.0.0-modernize
