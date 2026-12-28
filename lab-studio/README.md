# Copilot Lab Studio

Run **all 27 labs** of the _Everything GitHub Copilot_ workshop entirely in the
browser — a guided SPA with a **live GitHub Copilot session** on the right-hand
"bench", driven through the official [`@github/copilot-sdk`](https://www.npmjs.com/package/@github/copilot-sdk).

![layout](./docs/layout.png)

| Pane                | What it is                                                                                                                                            |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Rail** (left)     | Labs 01–27 grouped under five learning-track headers, with per-step punch-holes that fill green as steps verify                                       |
| **Manual** (center) | The teaching content — prose, concept tables, and action cards                                                                                        |
| **Bench** (right)   | A terminal that emulates the Copilot CLI against a sandboxed workspace, a Files editor, and the simulated GitHub tab (issues, PRs, Actions, settings) |

Everything **blue is real**: prompts, custom agents, skills (including
auto-activation via the `skill.invoked` event), instruction discovery, and MCP
tool calls round-trip through an actual Copilot session. Everything **amber is
simulated** — the plugin marketplace and anything that would need a GitHub
remote — so the labs work without a fork, a remote, or marketplace access.
Every step ends with a **Verify** check that inspects the real workspace state
server-side.

## Prerequisites

| Requirement                                     | Why                                                   | Check            |
| ----------------------------------------------- | ----------------------------------------------------- | ---------------- |
| **Node.js 22+**                                 | runs the server and the bundled Copilot SDK runtime   | `node --version` |
| **git**                                         | the sandbox workspace is its own git repository       | `git --version`  |
| **Copilot auth** (one of the two options below) | the live sessions bill against a real Copilot license | —                |

**Copilot auth, pick one:**

1. **Interactive machine (simplest):** sign in once with the Copilot CLI —
   `npm i -g @github/copilot && copilot login`. The studio reuses that login
   through the SDK forever after; it never asks for credentials itself.
2. **Headless server / container:** set `COPILOT_GITHUB_TOKEN` (or `GH_TOKEN`)
   to a [fine-grained PAT](https://github.com/settings/personal-access-tokens/new)
   with the **Copilot Requests** permission. No CLI install needed — the SDK
   ships its own runtime.

> Auth is only exercised when the first session starts (type `copilot` in the
> bench terminal, or run any blue "live" card). The app itself boots without it.

## Build & launch

There is no database and no external service — the whole deployment is: install
dependencies, build the static client, run one Node process. State lives in
`.sandbox/` (disposable) and the browser's localStorage (progress).

### On your computer

```bash
git clone <this repo> && cd day-in-the-life-copilot-lab/lab-studio
npm install --include=dev   # --include=dev matters only if your npm config sets omit=dev
LAB_STUDIO_MODE=local npm start  # builds the client, serves app + API at http://localhost:5180
```

```powershell
git clone https://github.com/ms-mfg-community/day-in-the-life-copilot-lab.git
Set-Location day-in-the-life-copilot-lab/lab-studio
npm install --include=dev
$env:LAB_STUDIO_MODE = 'local'
npm start
```

Open **http://localhost:5180** — that's it. First build takes ~1 minute
(mostly `npm install`); after that, `LAB_STUDIO_MODE=local npm start` is a few seconds of Vite build
plus server boot. In PowerShell, keep `$env:LAB_STUDIO_MODE = 'local'` set before `npm start`.

For development with hot reload:

```bash
LAB_STUDIO_MODE=local npm run dev  # server on :5180, Vite client with HMR on :5190
```

```powershell
$env:LAB_STUDIO_MODE = 'local'
npm run dev
```

Other commands: `npm test` (server unit tests) · `npm run typecheck`.

### On a server

Same two commands, plus auth and (optionally) a network bind:

```bash
cd lab-studio && npm install --include=dev
COPILOT_GITHUB_TOKEN=<fine-grained PAT> \
LAB_STUDIO_HOST=0.0.0.0 \
LAB_STUDIO_MODE=hosted \
LAB_STUDIO_PORT=5180 \
npm start
```

```powershell
Set-Location lab-studio
npm install --include=dev
$env:COPILOT_GITHUB_TOKEN = '<fine-grained PAT>'
$env:LAB_STUDIO_HOST = '0.0.0.0'
$env:LAB_STUDIO_MODE = 'hosted'
$env:LAB_STUDIO_PORT = '5180'
npm start
```

Run it under your process manager of choice (systemd, pm2, a tmux pane) — it's
one long-lived process. Two things to know before exposing it:

- **One instance = one learner.** There is a single sandbox workspace and a
  single Copilot session per server. For a workshop, run one instance per
  attendee (distinct ports or containers), not one shared URL.
- **It binds loopback by default on purpose.** The studio has no
  authentication, and its terminal drives a live Copilot session with tool
  access on the host. Setting `LAB_STUDIO_HOST=0.0.0.0` prints a warning —
  only do it on a trusted network or behind an authenticating reverse
  proxy/VPN.
- **Set the deployment mode explicitly.** Use `LAB_STUDIO_MODE=local` only for
  a single-user local or trusted Docker instance. Use `LAB_STUDIO_MODE=hosted`
  for any public or reverse-proxy deployment; omitted or invalid values fail
  closed to hosted mode.
- **Hosted mode does not run a grader a learner wrote,** because it cannot know
  who shares the server. Where every learner has a sandbox of their own, set
  `LAB_STUDIO_OWN_GRADERS=1`: Lab 27's practice then runs their graders,
  confined and with the mock executor only. Paid runs stay refused either way.
- **The Studio itself reads at most 256 KiB of eval files for one Vally
  command,** so that it cannot freeze. A file counts once for each combination
  of its parameters, and in an experiment plan once for each variant. What only
  Vally reads, such as the files of a local `vally lint`, is bound by the time
  limit of its own process.

### In a container

A `Dockerfile` ships in this directory (one container = one learner). Build it
from the **repository root** so the image can include the Lab 27 fixtures:

```bash
docker build -f lab-studio/Dockerfile -t lab-studio .

# auth via token:
docker run --rm -p 5180:5180 \
  -e LAB_STUDIO_MODE=local \
  -e COPILOT_GITHUB_TOKEN=<PAT> lab-studio

# or reuse an existing `copilot login` from the host:
docker run --rm -p 5180:5180 \
  -e LAB_STUDIO_MODE=local \
  -v ~/.copilot:/root/.copilot lab-studio
```

```powershell
docker build -f lab-studio/Dockerfile -t lab-studio .
docker run --rm -p 5180:5180 -e LAB_STUDIO_MODE=local -e COPILOT_GITHUB_TOKEN='<PAT>' lab-studio
docker run --rm -p 5180:5180 -e LAB_STUDIO_MODE=local -v "${HOME}/.copilot:/root/.copilot" lab-studio
```

The image defaults to `LAB_STUDIO_MODE=hosted`; the examples explicitly opt a
single-user container into local mode. For a public or reverse-proxy deployment,
keep hosted mode instead. Deployment mode is the billing boundary and must not
be inferred from `LAB_STUDIO_HOST` or the bind address.

The image installs git + bash (the sandbox and hook scripts need them), builds
the client, and starts the server bound to `0.0.0.0` inside the container —
publish the port only where you'd accept the network-bind caveat above. The
build steps mirror the npm path verified on macOS; the image itself hasn't
been through CI yet, so treat the first build on your engine as a smoke test.

### Environment variables

| Variable                            | Default     | Effect                                                                        |
| ----------------------------------- | ----------- | ----------------------------------------------------------------------------- |
| `LAB_STUDIO_PORT`                   | `5180`      | HTTP port for app + API                                                       |
| `LAB_STUDIO_HOST`                   | `127.0.0.1` | Bind address; set `0.0.0.0` to serve the network (see warning above)          |
| `LAB_STUDIO_MODE`                   | `hosted`    | Security boundary: `local` enables live opt-in runs; `hosted` refuses billable commands; invalid or omitted values fail closed |
| `LAB_STUDIO_HOSTED`                 | —           | Legacy hosted switch; `1` forces hosted mode |
| `LAB_STUDIO_OWN_GRADERS`            | —           | `1` lets hosted mode run a learner's own grader; only for a deployment that gives every learner a sandbox of their own. Never allows a paid run |
| `LAB_STUDIO_ORIGINS`                | —           | Comma-separated extra browser origins (e.g. `http://lab-host:5180`). Loopback origins on the API and Vite ports are always allowed; `/api` mutations from any other origin, and any other `Host`, get 403 |
| `LAB_STUDIO_SANDBOX`                | `.sandbox`  | Directory holding the learner workspace; `npm test` points it at a temp dir   |
| `COPILOT_GITHUB_TOKEN` / `GH_TOKEN` | —           | Fine-grained PAT with **Copilot Requests**; overrides the logged-in-user auth |

### Keeping content in sync with labs/\*.md

Studio lab content is an **adaptation** of the workshop's `labs/*.md`, not a
build artifact — each markdown lab has a hand-authored counterpart in
`client/src/labs/labNN.tsx`, coupled to verify checks (`server/src/verify.ts`)
and the sandbox template. Nothing regenerates automatically; instead the sync
is detected deterministically and repaired agentically:

```bash
npm run drift            # exit 1 + report when any labs/*.md changed since last sync
npm run drift:accept     # record the current sources as in-sync (after updating the studio)
```

When drift is reported, the repo ships maintainer tooling for the repair —
run it from the **repository root** with the real Copilot CLI:

```bash
copilot --agent lab-studio-maintainer \
  -p "Sync Lab Studio with the lab markdown changes" --allow-all-tools
```

The `lab-studio-maintainer` agent (`.github/agents/`) follows the
`lab-studio-sync` skill (`.github/skills/`), which encodes the file mapping,
the sandbox adaptation rules (dotnet → Node mini-workspace translations), the
live-vs-simulated boundary, step/verify conventions, and the prove-it steps
(typecheck + tests) before `drift:accept`.

### Updating / resetting

- Pull new code → Bash: `npm install --include=dev && LAB_STUDIO_MODE=local npm start`;
  PowerShell: `$env:LAB_STUDIO_MODE = 'local'; npm install --include=dev; if ($LASTEXITCODE -eq 0) { npm start }`
  (the client rebuild is part of `npm start`).
- The **reset workspace** button in the app's rail restores the sandbox to its
  template state; deleting `.sandbox/` by hand does the same on next boot.
- Existing sandboxes pick up newly shipped template files automatically on
  server start, without touching learner-edited files.

## How it works

```
Browser SPA (React + Vite)
   │  REST + Server-Sent Events
   ▼
Fastify server (lab-studio/server)
   ├─ sandbox.ts         copies server/template → .sandbox/workspace per run
   ├─ sim-terminal.ts    shell builtins + simulated `copilot plugin …` commands
   ├─ copilot-bridge.ts  one CopilotClient; sessions created per `copilot` /
   │                     `/new`, with the sandbox as workingDirectory
   └─ verify.ts          per-step checks against workspace + session state
   │
   ▼
@github/copilot-sdk  →  Copilot CLI runtime (JSON-RPC)
```

The learner's workspace is a disposable copy of `server/template/` — a
miniature TypeScript ContosoUniversity with the same `.github/` + `.copilot/`
configuration surfaces the real workshop repository uses. **Reset workspace**
in the rail restores it.

### SDK notes (hard-won, verified by probing)

The Copilot SDK harness is _not_ identical to the interactive CLI:

- `.github/copilot-instructions.md` and `AGENTS.md` **are** discovered from the
  session's `workingDirectory` automatically.
- `.github/agents/` and `.github/skills/` are **not** — an SDK host must pass
  `agentDirectories` / `skillDirectories` in the session config (full
  `enableConfigDiscovery` requires an extension SDK path). The bridge does this
  on every session start.
- `session.rpc.agent.list` skips the project scan unless you pass
  `agentDirectories` to the call itself.
- Discovery events (`session.skills_loaded`, `session.mcp_servers_loaded`)
  arrive lazily — often on the first turn — so `/skills`, `/mcp` and `/agent`
  answer from direct RPC pulls (`rpc.skills.list`, `rpc.mcp.list`).
- MCP servers from the sandbox's `.copilot/mcp-config.json` are passed per
  session; relative script paths are resolved against the sandbox so the
  shipped `lab-docs` stdio server (`template/.copilot/mcp/lab-docs.mjs`) works
  from any cwd.

### Session semantics the labs rely on

Configuration loads **once at session start** — exactly like the real CLI.
The studio keeps that behavior on purpose: labs 02–05 teach the
edit → restart (`/exit` + `copilot`, or `/new`) → verify loop, and the
`/instructions` command flags files created after the running session started.

## Learning tracks

The 27 labs are grouped into five learning tracks — the same grouping as the
repository README's _Lab Modules_ section (`client/src/labs/tracks.ts` is the
data; a test keeps the two in step). The rail, the home screen, and the
Back/Next buttons all follow the track order, so Track 2 runs Lab 10 → 12 → 15
and Lab 11 belongs to Track 3. Lab ids (`lab01`–`lab27`), step keys and the
order of the `labs` array never change: progress is keyed by step key and
survives step reordering, while the saved location is a lab and step index, so
reordering a lab's steps can reopen a returning learner on a neighbouring step.

| Track                                                    | Labs          |
| -------------------------------------------------------- | ------------- |
| 1 · Core Customizations & Guardrails                     | 01–07         |
| 2 · Cloud Agents, Memory & Context Engineering           | 08–10, 12, 15 |
| 3 · Multi-Agent Orchestration, A2A & Extensions          | 11, 13–14, 16 |
| 4 · Enterprise Governance, Spec-Driven Delivery & FinOps | 17–20         |
| 5 · Enterprise Agentic SDLC Harness                      | 21–27         |

## Lab map

| Lab                                 | Steps                                                                                                      | Live / simulated                                                     |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| 01 Exploring Copilot Configuration  | config map · hierarchy · ask the planner · marketplace (an optional extension)                             | marketplace simulated, planner live                                  |
| 02 Custom Instructions & AGENTS.md  | repo rules · path rule (+ bloated-instructions anti-pattern) · AGENTS.md operational notes (ADR as the anti-pattern) · restart + `/instructions` | all live                                                             |
| 03 Creating a Dev Agent             | anatomy · create `contoso-dev` · discover + select · analyze                                               | all live                                                             |
| 04 Skills & Prompts                 | anatomy · create `contoso-testing` · auto-activation · knowledge vs command skills (+ anti-patterns)       | activation live (`skill.invoked`), command skills explained          |
| 05 MCP Server Configuration         | inspect config · add `lab-docs` stdio server · live MCP tool call · markdown lessons (a Lab 10 preview)    | all live                                                             |
| 06 Hooks                            | config + all 15 lifecycle events · stdin IPC contract · hook types (command, http, prompt) · create + pipe-test a hook · live firing (incl. a pre-hook deny) · debugging & observability | hook scripts execute for real; firing is live; the hook-types and debugging steps are reading + a check |
| 07 Multi-Agent Orchestration        | design · workers (`contoso-qa`, before the orchestrator runs) · orchestrator · delegation run              | live — real `task` dispatches with subagent chips                    |
| 08 gh-aw: PRD Generation            | md+frontmatter format · compile to .lock.yml · issue backlog · branch-triggered run · PRD review           | GitHub plumbing simulated; the PRD agent is a live Copilot session   |
| 09 Coding Agent & Code Review       | ruleset · issue → draft PR · automated review · @copilot iteration                                         | platform simulated; coding agent + reviewer are live sessions        |
| 10 Agent Memory                     | layer 1 (todos) · Copilot Memory quiz · wiki + recall · schema rule firing · consolidation (+ Dreaming explained) · custom memory service quiz | layers 1–3 + consolidation live; Copilot Memory, Dreaming and SCNS taught + quizzed (never run — they touch your GitHub account or need an install) |
| 11 Building & Distributing a Plugin | scaffold + local install · registries/release pipeline · allowlist policy                                  | local install + policy evaluation real; registry simulated           |
| 12 Fabric MCP (offline path)        | why Fabric MCP · wire `fabric-sim` · enumerate + query the lakehouse                                       | real MCP wiring, fixture data (the lab's own offline path)           |
| 13 A2A Concepts                     | peers vs sub-agents · implementer/critic cycle · failure modes                                             | critic cycle live                                                    |
| 14 Orchestrator + tmux Pattern      | the cycle · handoff drill (write → clear → resume) · token discipline                                      | handoff drill live                                                   |
| 15 LSP & Code Intelligence          | what LSP gives · watch the text-search fallback · when it still falls back                                 | fallback observation live                                            |
| 16 Enterprise Managed Settings      | mechanism + key shapes · strictKnownMarketplaces · admin walkthrough                                       | shape verification server-side; quiz                                 |
| 17 GitHub Admin Controls            | AI Controls + default-on model policy · audit log scope                                                    | quizzes                                                              |
| 18 Spec-Driven Design & Stacked PRs | write a spec · spec→PRD check · 2-layer stack · review per layer                                           | spec + reviews live; stack simulated                                 |
| 19 Self-Improving Agents            | the bounded workflow · local drift-scan dry run (+ the three classic drift signals) · why the bounds matter | drift scan live                                                      |
| 20 Enterprise Token Optimization    | the right usage source · prompt/knowledge governance                                                       | quizzes                                                              |
| 21 Plugin & Marketplace Lockdown    | load walk, QA-boundary rehearsal & a bundle preflight that fails and recovers · managed-settings console, a refused install & the Spec Kit launch preview | browser simulations; optional bench file verification; quiz          |
| 22 Spec Kit Templates & Catalog     | resolve, break and repair a preset (explorer) · catch the green exit & govern discovery (catalog)          | browser simulations + quiz; optional bench + file verification       |
| 23 Custom SDLC Stages & Overlays    | declare the stages, then add + resolve the overlay (figure, six-to-ten map; optional bench replay) · reject, fix and resume the same gate (gate runner) + a broken-overlay drill at three stages | browser simulations; optional bench replay + file verification; quiz |
| 24 Notification Funnel & Tasks      | funnel step-through & guard · break and repair T014's task prompt; task-prompt bench optional · approvals timeline & the real QA decision · supersede T014 with T016 | funnel, task editor, approvals timeline and rework simulated in the browser; bench optional; quiz |
| 25 Telemetry, Log Analytics & KQL   | governed OTel capture settings + 2× AIC root-span rule · run KQL presets & prove a QA rejection            | browser simulation + quiz; file verification (step 1)                |
| 26 Copilot App Canvases             | SDLC board filters & escaped text (fixture board); filter bench optional · capability-token & dry-run trust boundary | board simulated in the browser; bench optional; quiz                 |
| 27 Evaluating Agents with Vally     | grade five saved answers · one case vs two, bad agent vs better · guard: proof, then its gap · a budget that passes and fails · choose a model per job · AgentEvals / OTel bridge | the real pinned Vally and the lab's own tools in the workspace; without one, the same steps play back their recorded output; one quiz; a learner's own grader runs confined, in local mode or where `LAB_STUDIO_OWN_GRADERS=1` |

The **GitHub tab** on the bench is the simulated platform surface (issues,
pull requests, Actions runs, repo settings) that labs 08, 09 and 18 drive.
Everything that would need a remote — branch triggers, workflow jobs, PR
plumbing, rulesets — is simulated there, while every AI inside it (the PRD
agent, the coding agent, code review, iteration) is a real Copilot session
whose tool calls stream into the run logs and PR timelines.

## Safety

Copilot runs with auto-approved tools (the labs' `--allow-all-tools`
equivalent) against the sandbox workspace in `.sandbox/` — the same trust
posture the workshop's own non-interactive examples use. The sandbox directory
is gitignored and disposable. Two containment measures keep sessions inside
it: the permission handler rejects file writes that resolve outside the
workspace, and the workspace is initialized as its own git repository so
`git rev-parse --show-toplevel` (an agent favorite) resolves to the sandbox,
not the enclosing checkout.

## Simulation kit

Track 5's simulations (Labs 21–27) are built from a small client-side kit in `client/src/labs/kit/`, imported as `from "./kit"`. Everything in it is deterministic, runs in the browser for a signed-out visitor, carries the amber _simulated_ badge (or the blue _recorded_ one, for real output that is played back) and never calls the studio's API. Lab files import the kit; the kit never imports a lab.

- **`SimFrame`** — props `title`, `completesStep?`, `intro?`, `recorded?`, `onReset?`. The container: badge, title, **Reset ↺** (remounts the children, keeps progress), a polite live region and a "Simulated in your browser…" footer. `useSim()` returns `{ announce, complete, completed }`; `complete()` marks `completesStep` done, once.
- **`FlowStepper`** — props `title`, `nodes`, `edges?`, `order?`, `toggles?`, `outcome?`, `onChange?`. A keyboard-walkable step-through (the nodes are one Tab stop, moved with the arrow keys; Prev, Next, a user-started Play, Enlarge, a text version) with what-if toggles; `outcome(values)` is a pure function the lab supplies.
- **`Figure`** — props `figure`, `caption`. One of the five SVG captures in `TRACK5_FIGURES` (`lab21`, `lab22`, `lab23`, `lab24`, `lab26`) with an **Enlarge ⤢** dialog and a text description. It always shows `stillSrc`, the committed `<name>-still.svg` copy (the SVG plus one line that switches its animation off), inline and enlarged. The captures' own motion (a few running dashes and faint pulses, under 1% of the picture) looked like nothing when played, so there is no motion control. The test `lab-studio/server/tests/kit-assets.test.ts` in the upstream lab repository (ms-mfg-community/day-in-the-life-copilot-lab) fails when a still copy is anything but its original plus that line.
- **`RunOrReplay`** — props `title`, `recorded`, `completesStep?`, `runs`, and the real thing as children. For a step with a real tool behind it (Lab 27). While a workspace runs, the learner gets the children: `FileCard`s and `Cmd`s. Without one they play back what the tool printed: each run asks for a prediction, then shows the output and what it means. The recording is real output, so it is blue and says _recorded_, never _simulated_, and a test runs every command again and compares (`server/tests/lab27-recorded.test.ts`). `useWorkspaceRunning()` is the signal it uses.
- **`Drawer` / `BenchDrawer`** — a closed `<details>`. `BenchDrawer` holds a step's signed-in `FileCard`s and `Cmd` under a fixed summary; allow one per step.

**Completing a step.** Set `simCompletes: true` on the `LabStep` and put `<SimFrame completesStep="<that step's key>">` in its body, so the step completes in the browser. A `verifyId` stays and becomes an optional, signed-in "check your work" card. `lab-content.test.ts` enforces the pairing: no `quiz`, and the step's own key. A step that leads with the real tool also sets `runsForReal: true`: with a running workspace it shows the normal Verify card, and without one its recording completes it, so nobody is stuck.

**Explaining a step.** A simulation shows something; the page around it explains it. It says what the thing is and why someone would want it, then what to do (_Try it_), and afterwards what the learner just saw and what that means at work. The picture of the whole lab, the note about admin rights and the reference drawers come after that. `server/tests/track5-explains.test.ts` holds Labs 21–26 to this order and to at most 700 words on screen; a simulation and its quiz keep to about 250 of them. `tests/labs/studio-track5-instructions.mjs` then does in a browser what each page says, in the page's own order: every control that the page names in bold has to be there, and what the page says happened has to be what happened. If you change an instruction or a conclusion, change it there too.

**Names and reserved words.** The completion prop is `completesStep`, never `stepKey`. Kit components never take the props `lines`, `path`, `content`, `options`, `correct` or `stepKey`, never use the button labels "Run it ▸", "Insert for me ▸", "Written ✓", "Verify ▸", "Verify again", "Check answer ▸", "Mark complete ▸" or "Send to Copilot ▸", and never use the classes `snippet`, `note`, `quiz`, `idg-*` or `verify-card` (the sim-done card aside), because the rendered-markup tests find `Cmd`, `FileCard` and `Quiz` by those names. No new file is named `labNN.tsx`, and kit files stay under 400 lines.

**Terminal guard.** A `Cmd` asks before it runs in the wrong terminal mode: inside a Copilot session it offers **Exit the session and run ▸** for shell commands, and at the shell prompt it offers **Start a session and run ▸** for `/slash` commands. If the switch does not take (the connection drops as it exits, say), the card sends nothing more and the notice stays for another try. Inside a session the simulator also refuses `specify`, `vally` and `node <script>.mjs` instead of sending them to live Copilot as a prompt.

**Quizzes.** A lab opts into the quiz lint by carrying the comment `// quiz-authoring: balanced` on a line of its own in its `labNN.tsx`; a comment that only mentions it enrols nothing. Each of its quizzes' correct option must then be at most 1.15× the longest wrong one, and three or more enrolled quizzes cannot all share one `correct` index. Never shuffle at run time. Lab 10 must not carry the marker.

**Acceptance tests.** A lab's tests live in `tests/labs/studio-sim-labNN.mjs` and use `tests/labs/helpers/studio-sim.mjs` (`startStudio`, `launchBrowser`, `openStep`, `watchBench`, `progress`, `shot`). They run signed out against a local studio and, unchanged, against a hosted one with `STUDIO_URL` set; checks that need the bench terminal skip themselves when `hosted`. `openStep` waits for the studio's own start-up read of its sandbox tree, so a `watchBench` made after it counts every later bench request, a refreshed Files panel included, against the simulation. `client/src/app/kit.spec.ts` drives the kit's components in a real browser through `kit-component.test.ts`.
