# Everything GitHub Copilot — Hands-On Lab

A comprehensive, hands-on lab teaching the **full GitHub Copilot agentic development experience** — agents, skills, instructions, prompts, hooks, MCP servers, orchestration, and GitHub Agentic Workflows — all while working on a real .NET application.

> ⏱️ **Pre-work** — complete setup before the session begins.

---

## 🚨 Pre-Workshop Setup Checklist

> **Facilitators: share this section with attendees before the session.**
> Setup takes 15–30 minutes on a good network and can fail on restricted laptops. Attendees arriving with a failing preflight may need to switch to Codespaces to keep up.

**Attendees — run this checklist end-to-end and arrive with a green preflight:**

1. **Read the [Prerequisites](#prerequisites) section below** and install anything you are missing.
2. **Authenticate the CLIs once** so the session does not start on a login prompt:
   - `gh auth login` — GitHub CLI
   - `copilot` (launch it once and complete the sign-in flow)
3. **Clone the repo to a fast local filesystem.** On Windows/WSL2 this means a path **under your Linux home directory** (e.g. `~/repos/day-in-the-life-copilot-lab`), _not_ `/mnt/c/…`. See the [Lab 14 compatibility matrix](labs/lab14.md#compatibility-matrix) for why.
4. **Run the preflight script** and resolve any `FAIL` items. `WARN` items are acceptable but review them:
   ```bash
   # macOS, Linux, WSL2
   scripts/preflight.sh --lab14

   # Windows PowerShell (non-Lab-14 paths only; see matrix)
   pwsh scripts/preflight.ps1 -Lab14
   ```
   Expected green result:
   ```
   Summary: 0 FAIL, 0 WARN
   Result: READY ✅
   ```
   `--lab14` / `-Lab14` enables the strict Lab 14 checks (tmux required, WSL1 and Windows-PS-only become FAIL). Drop that flag if you are certain you will skip Lab 14.
5. **Optional but recommended:** open the devcontainer once (Codespaces or local Docker/Podman) so its image is pre-pulled. See [Choose Your Path](#choose-your-path).

**If preflight FAILs:**

| FAIL                               | Fix                                                                                                                                                                                  |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `copilot not found`                | `npm install -g @github/copilot` (Node 22+ required)                                                                                                                                 |
| `gh not found`                     | [Install GitHub CLI](https://cli.github.com/) then `gh auth login`                                                                                                                   |
| `git not found`                    | [Install git](https://git-scm.com/downloads)                                                                                                                                         |
| `node not found`                   | Install Node.js 22+ from [nodejs.org](https://nodejs.org/)                                                                                                                           |
| `tmux not found` (with `--lab14`)  | Linux: `sudo apt-get install -y tmux` · macOS: `brew install tmux` · Windows: run the workshop inside WSL2                                                                           |
| `os` is `wsl1`                     | Upgrade: `wsl --set-version <distro> 2`                                                                                                                                              |
| `os` is `windows` (with `--lab14`) | Switch to WSL2 or GitHub Codespaces — Lab 14's tmux-orchestrator pattern is not supported on Windows PowerShell. See the [compatibility matrix](labs/lab14.md#compatibility-matrix). |

**Warnings to review:**

| WARN                            | What it means                                                                                                                              |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Repo on `/mnt/c/…`              | WSL2 file I/O is ~10× slower across the Windows↔Linux boundary; file-watchers are flaky. Move the clone to `~/repos/…` before the session. |
| `gh-aw extension not installed` | Only needed for Labs 08–09. Install with `gh extension install github/gh-aw`.                                                              |
| No container runtime            | Only needed if you intend to use the local devcontainer path. Codespaces works without it.                                                 |

---

## Prerequisites

### Must-Have Now

| Requirement        | Details                                                                                                            |
| ------------------ | ------------------------------------------------------------------------------------------------------------------ |
| **GitHub account** | With Copilot license (Individual, Business, or Enterprise)                                                         |
| **VS Code**        | Latest version with [GitHub Copilot](https://marketplace.visualstudio.com/items?itemName=GitHub.copilot) extension |
| **Git**            | [Install](https://git-scm.com/downloads) — configured with your GitHub credentials                                 |

### Additional Tools by Path or Lab

| Applies to                                                                    | Requirement                                                                                                                                                                                          |
| ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| All labs                                                                      | **GitHub CLI** (`gh`) — [Install](https://cli.github.com/) — verify with `gh --version`                                                                                                              |
| All labs                                                                      | **Copilot CLI** — [Install guide](https://docs.github.com/en/copilot/how-tos/copilot-cli/set-up-copilot-cli/install-copilot-cli): `npm install -g @github/copilot` — verify with `copilot --version` |
| Manual Setup only                                                             | **.NET 8 SDK** — [Download](https://dotnet.microsoft.com/download/dotnet/8.0) — verify with `dotnet --version` — **devcontainer users: already included in the container**                           |
| Labs 08–09                                                                    | **gh-aw extension** — `gh extension install github/gh-aw` — verify with `gh aw version`                                                                                                              |
| Manual Setup only (all labs for Copilot CLI install; also used in Labs 08–09) | **Node.js** (v22+) — [Download](https://nodejs.org/) — verify with `node --version`                                                                                                                  |

### Permissions & Licensing

Most labs (01–07, 10) work with **any Copilot license**. A few labs require specific plans or permissions:

| Lab            | Feature                                                          | Required License                      | GitHub Permissions                                                                                                   |
| -------------- | ---------------------------------------------------------------- | ------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| **Lab 08**     | GitHub Agentic Workflows (`gh-aw`)                               | Copilot Business or Enterprise        | Actions enabled, `COPILOT_GITHUB_TOKEN` secret ([setup](labs/lab08.md#84-configure-the-copilot_github_token-secret)) |
| **Lab 09**     | Copilot Coding Agent + Code Review                               | Copilot Pro+, Business, or Enterprise | Repo admin (to configure rulesets + enable coding agent)                                                             |
| All other labs | Agents, Skills, Instructions, Prompts, Hooks, MCP, Orchestration | Any Copilot license (Individual+)     | Repo write access                                                                                                    |

> **Note:** If your organization restricts Copilot features via policy, check with your admin that agent mode, MCP servers, and Copilot CLI are enabled.

---

## Choose Your Path

**Maintainer-only packaging work:** the [prepared-core Phase 1 recipe](docs/workshop-packaging.md)
is staged separately. It is not a published or exercised browser entry point;
the attendee setup paths below are unchanged.

| Path                                                     | Time     | For                                   | Recommendation    |
| -------------------------------------------------------- | -------- | ------------------------------------- | ----------------- |
| [**Codespaces**](#option-a--github-codespaces)           | 5–10 min | In-person workshops, no local install | ⭐ **Start here** |
| [**Docker Desktop**](#option-b--vs-code--docker-desktop) | ~15 min  | Already using Docker                  | ✅ Popular        |
| [**Podman**](#option-c--vs-code--podman)                 | ~15 min  | Enterprise (Docker restricted)        | ✅ Supported      |
| [**Manual**](#option-d--manual-setup)                    | ~20 min  | Prefer direct install                 | Advanced          |

### Pick a stack: .NET track or Node track

The lab ships with **two parallel implementations** of Contoso University so you can practice the
Copilot agentic surface against the stack you actually work in:

| Track                                                    | Code lives in        | Install deps (manual setup)                   | Run tests                                                            | When to pick                                                     |
| -------------------------------------------------------- | -------------------- | --------------------------------------------- | -------------------------------------------------------------------- | ---------------------------------------------------------------- |
| **.NET** (ASP.NET Core 8 + EF Core + xUnit)              | [`dotnet/`](dotnet/) | _(none — `dotnet` restores on build)_         | `make test-dotnet` _(or `dotnet test dotnet/ContosoUniversity.sln`)_ | C# / ASP.NET shops, Azure App Service / Functions, Bicep deploys |
| **Node** (Fastify 5 + Drizzle ORM + Vitest + Playwright) | [`node/`](node/)     | `npm install -g pnpm && pnpm -C node install` | `make test-node` _(or `pnpm -C node test`)_                          | TypeScript / Node shops, Container Apps, edge / serverless TS    |

> **Dev-container / Codespaces users can skip the install step** — the `post-create.sh` script runs `pnpm -C node install` automatically. Manual-setup users on the Node track must install pnpm first (`npm i -g pnpm`) because the Node workspace ships a `pnpm-lock.yaml` and is only supported via pnpm; use `pnpm -C node install`, not `npm install`, inside `node/`.

Both tracks share the same domain (Student / Course / Instructor / Enrollment), the same lab
narrative, and the same `.github/` Copilot configuration. Lab bodies are language-agnostic;
Labs 03–06 link per-track appendices under [`labs/appendices/dotnet/`](labs/appendices/dotnet/)
and [`labs/appendices/node/`](labs/appendices/node/) for stack-specific commands (Lab 07 walks
through a 3-worker `.NET` orchestration pipeline with a Node-track adaptation note, and Labs
13–14 walk through multi-agent A2A and tmux orchestration on the `Node` track).

Run **both** tracks with a single command:

```bash
make test-all
```

---

### Option A — GitHub Codespaces

**5–10 min | Zero local install**

1. Fork this repository (see [Fork & Clone](#fork--clone) below)
2. On your fork: click **Code** → **Codespaces** → **Create codespace on main**
3. Wait for the codespace to build (first time takes a few minutes — the post-create script installs all tools and builds the solution)
4. Once the terminal is ready, authenticate:
   ```shell
   copilot login
   gh auth login
   ```
5. ➜ **[Jump to Verify Copilot CLI](#verify-copilot-cli)**

> **Tip:** If _"Codespaces"_ does not appear under the **Code** button, your organization may not have Codespaces enabled. Ask your admin, or use Option B or C below.

---

### Option B — VS Code + Docker Desktop

**~15 min | Has Docker**

1. Install the [Dev Containers](https://marketplace.visualstudio.com/items?itemName=ms-vscode-remote.remote-containers) VS Code extension
2. Ensure [Docker Desktop](https://www.docker.com/products/docker-desktop/) is running
3. Fork and clone this repository (see [Fork & Clone](#fork--clone) below)
4. Open the repo folder in VS Code
5. When prompted _"Reopen in Container"_, click **Yes** — or run **Dev Containers: Reopen in Container** from the Command Palette (`Ctrl+Shift+P` / `Cmd+Shift+P`)
6. Wait for the container to build (first time takes a few minutes)
7. Once the terminal is ready, authenticate:
   ```shell
   copilot login
   gh auth login
   ```
8. ➜ **[Jump to Verify Copilot CLI](#verify-copilot-cli)**

The container includes: .NET 8 + 9 SDKs, Node.js, GitHub CLI, Copilot CLI, gh-aw, jq, and all recommended VS Code extensions.

---

### Option C — VS Code + Podman

**~15 min | Enterprise/Docker restricted**

1. Install [Podman](https://podman.io/docs/installation) and the [Dev Containers](https://marketplace.visualstudio.com/items?itemName=ms-vscode-remote.remote-containers) VS Code extension
2. Configure VS Code to use Podman as the container engine. Open **Settings** (`Ctrl+,` / `Cmd+,`) and set:
   ```json
   "dev.containers.dockerPath": "podman"
   ```
3. Start the Podman machine (if not already running):

   **macOS / Windows:**

   ```shell
   podman machine init
   podman machine start
   ```

   **Linux:** Podman runs natively — no machine needed. Ensure the Podman socket is active:

   ```bash
   systemctl --user enable --now podman.socket
   ```

4. Fork and clone this repository (see [Fork & Clone](#fork--clone) below)
5. Open the repo folder in VS Code
6. Run **Dev Containers: Reopen in Container** from the Command Palette (`Ctrl+Shift+P` / `Cmd+Shift+P`)
7. Wait for the container to build (first time takes a few minutes)
8. Once the terminal is ready, authenticate:
   ```shell
   copilot login
   gh auth login
   ```
9. ➜ **[Jump to Verify Copilot CLI](#verify-copilot-cli)**

> **Podman troubleshooting:** If the container fails to start, verify the Podman socket path matches what VS Code expects. On Linux, set `"dev.containers.dockerSocketPath": "/run/user/1000/podman/podman.sock"` (adjust the UID if yours differs). On macOS/Windows, `podman machine start` handles this automatically. Your organization may require you to download a CA certificate into the Podman Virtual Machine, please visit: https://github.com/containers/podman/blob/main/docs/tutorials/podman-install-certificate-authority.md

---

### Option D — Manual Setup

**~20 min | Prefer direct install**

Before starting, ensure you have all [prerequisites](#prerequisites) installed.

1. Fork and clone this repository (see [Fork & Clone](#fork--clone) below)
2. Build the solution:
   ```shell
   dotnet build dotnet/ContosoUniversity.sln
   ```
3. _(Optional)_ Run the application:
   ```shell
   dotnet run --project dotnet/ContosoUniversity.Web
   ```
   The app starts at **https://localhost:52379** (or http://localhost:52380). Press `Ctrl+C` to stop.
4. Open in VS Code:
   ```shell
   code .
   ```
5. ➜ **[Jump to Verify Copilot CLI](#verify-copilot-cli)**

<details>
<summary><strong>🐧 Linux — platform-specific install notes</strong></summary>

- **.NET 8 SDK**: Follow the [Install .NET on Linux](https://learn.microsoft.com/dotnet/core/install/linux) guide for your distribution.
- **GitHub CLI**: Install via package manager — see [Installing gh on Linux](https://github.com/cli/cli/blob/trunk/docs/install_linux.md).
- **Node.js**: Install via your package manager or [NodeSource](https://github.com/nodesource/distributions), or use [nvm](https://github.com/nvm-sh/nvm).
- **VS Code**: Download from [code.visualstudio.com](https://code.visualstudio.com/), or install via Snap: `sudo snap install code --classic`.

</details>

<details>
<summary><strong>🍎 macOS — platform-specific install notes</strong></summary>

- **.NET 8 SDK**: Download from [dotnet.microsoft.com](https://dotnet.microsoft.com/download/dotnet/8.0) or: `brew install dotnet-sdk`.
- **GitHub CLI**: `brew install gh`.
- **Node.js**: `brew install node`, or use [nvm](https://github.com/nvm-sh/nvm).
- **VS Code**: Download from [code.visualstudio.com](https://code.visualstudio.com/) or: `brew install --cask visual-studio-code`.

</details>

<details>
<summary><strong>🪟 Windows — platform-specific install notes</strong></summary>

- **.NET 8 SDK**: Download from [dotnet.microsoft.com](https://dotnet.microsoft.com/download/dotnet/8.0) or: `winget install Microsoft.DotNet.SDK.8`.
- **GitHub CLI**: `winget install GitHub.cli` or the [MSI installer](https://cli.github.com/).
- **Node.js**: Download from [nodejs.org](https://nodejs.org/) or: `winget install OpenJS.NodeJS.LTS`.
- **VS Code**: Download from [code.visualstudio.com](https://code.visualstudio.com/) or: `winget install Microsoft.VisualStudioCode`.

</details>

---

## Fork & Clone

> **GitHub EMU users:** If your organization uses [GitHub Enterprise Managed Users (EMU)](https://docs.github.com/en/enterprise-cloud@latest/admin/identity-and-access-management/understanding-iam-for-enterprises/about-enterprise-managed-users) and **cannot fork** external repositories, skip to [Clone into Your Own Namespace](#clone-into-your-own-namespace-github-emu-users) below.

🌐 **On GitHub:**

1. Fork this repository: click **Fork** at the top of this page
2. Go to your fork's **Settings** → **Actions** → **General** and ensure Actions are enabled
3. Go to the **Actions** tab and click _"I understand my workflows, go ahead and enable them"_ if prompted

🖥️ **On your machine:**

4. Clone your fork:

**WSL/Bash:**

```bash
git clone https://github.com/YOUR-USERNAME/day-in-the-life-copilot-lab.git
cd day-in-the-life-copilot-lab
git checkout feature/modernize
```

**PowerShell:**

```powershell
git clone https://github.com/YOUR-USERNAME/day-in-the-life-copilot-lab.git
Set-Location day-in-the-life-copilot-lab
git checkout feature/modernize
```

5. Verify the .NET project builds:

```shell
dotnet build dotnet/ContosoUniversity.sln
```

You should see `Build succeeded.` with `0 Error(s)`. A handful of nullable-reference warnings may appear in some Razor views; they do not block the labs. If you see any `Error(s)`, re-run `scripts/preflight.sh` and consult [TROUBLESHOOTING.md](TROUBLESHOOTING.md).

6. _(Optional)_ Run the application:

```shell
dotnet run --project dotnet/ContosoUniversity.Web
```

The app starts at **https://localhost:52379** (or http://localhost:52380). On first run, the database is automatically created and seeded with sample data.

> **Note:** The Development configuration uses SQLite, which works on all platforms (Windows, macOS, Linux). The database file (`ContosoUniversity.db`) is created automatically. Production uses SQL Server.

Press `Ctrl+C` to stop.

---

### Clone into Your Own Namespace (GitHub EMU Users)

> **Who is this for?** If your organization uses [GitHub Enterprise Managed Users (EMU)](https://docs.github.com/en/enterprise-cloud@latest/admin/identity-and-access-management/understanding-iam-for-enterprises/about-enterprise-managed-users), you **cannot fork** repositories that live outside your enterprise. Follow these steps to create a copy in your own GitHub namespace.

🌐 **On GitHub:**

1. Navigate to [github.com/new](https://github.com/new) to create a new repository
2. Set the **Owner** to your EMU account (e.g., `YOUR-USERNAME_ENTERPRISE`)
3. Name the repository `day-in-the-life-copilot-lab`
4. Set visibility to **Private** (or Internal, per your organization's policy)
5. **Do not** initialize the repository with a README, `.gitignore`, or license
6. Click **Create repository**
7. After pushing the lab content (see steps below), go to **Settings** → **Actions** → **General** and ensure Actions are enabled

🖥️ **On your machine:**

1. Clone the source repository:

**WSL/Bash:**

```bash
git clone https://github.com/ms-mfg-community/day-in-the-life-copilot-lab.git
cd day-in-the-life-copilot-lab
git checkout feature/modernize
```

**PowerShell:**

```powershell
git clone https://github.com/ms-mfg-community/day-in-the-life-copilot-lab.git
Set-Location day-in-the-life-copilot-lab
git checkout feature/modernize
```

2. Change the remote `origin` to point to **your** new repository:

**WSL/Bash:**

```bash
git remote set-url origin https://github.com/YOUR-USERNAME_ENTERPRISE/day-in-the-life-copilot-lab.git
```

**PowerShell:**

```powershell
git remote set-url origin https://github.com/YOUR-USERNAME_ENTERPRISE/day-in-the-life-copilot-lab.git
```

3. Push all branches and tags to your new repository:

```shell
git push --all origin
git push --tags origin
```

4. Verify the .NET project builds:

```shell
dotnet build dotnet/ContosoUniversity.sln
```

5. _(Optional)_ Run the application:

```shell
dotnet run --project dotnet/ContosoUniversity.Web
```

> **Tip:** To keep your copy in sync with the source, add it as an `upstream` remote:
>
> ```shell
> git remote add upstream https://github.com/ms-mfg-community/day-in-the-life-copilot-lab.git
> git fetch upstream
> git merge upstream/main
> ```

Once complete, continue with [Verify Copilot CLI](#verify-copilot-cli) below.

---

## Verify Copilot CLI

🖥️ **On your machine:**

1. Verify Copilot CLI is installed:

```shell
copilot --version
```

2. Authenticate the Copilot CLI:

```shell
copilot login
```

> **Note:** The Copilot CLI has its own authentication — it does **not** use `gh auth`. Running `copilot login` opens a browser-based device code flow. Alternatively, set a `GH_TOKEN` environment variable with a fine-grained PAT that has the **Copilot Requests** permission.

3. Verify Copilot CLI is authenticated by sending a test prompt:

```shell
copilot -p "hello"
```

If authenticated, you'll receive a response. If not, the CLI will prompt you to log in.

4. Verify the Agentic Workflows CLI is installed:

```shell
gh aw version
```

> **Note:** The `gh aw` extension relies on `gh auth` for GitHub API access. Run `gh auth status` to verify your GitHub CLI authentication separately.

---

## Explore the Repository

🖥️ **On your machine:**

1. Open the repository in VS Code:

```shell
code .
```

2. Explore the key directories:

| Directory | Contents | Count |
|-----------|----------|-------|
| `.github/skills/` | Agent skills (`SKILL.md`): 7 knowledge packs and 19 `/name` command skills | 26 |
| `.github/hooks/` | Hook configuration | 1 |
| `.github/instructions/` | Path-specific instructions (`.instructions.md`) | 4 |
| `.copilot/` | MCP server configuration (`mcp-config.json`, the template Lab 05 copies to `~/.copilot/`; the root `.mcp.json` carries the same four servers at workspace scope for Copilot CLI and VS Code) | 2 |
| `scripts/hooks/` | Hook shell scripts | 17 |
| `ContosoUniversity.*` | .NET project files | 5 projects |

3. Read the repository context document:

**WSL/Bash:**

```bash
cat AGENTS.md
```

**PowerShell:**

```powershell
Get-Content AGENTS.md
```

4. _(Optional)_ Create a tracking issue in your fork:

🌐 **On GitHub** — create an issue with:

- Title: `Lab Progress — Everything GitHub Copilot`
- Body:

```markdown
### Lab Progress

- [x] Setup
- [ ] Lab 01: Exploring Copilot Configuration
- [ ] Lab 02: Custom Instructions & AGENTS.md
- [ ] Lab 03: Creating a .NET Agent
- [ ] Lab 04: Skills & Prompts
- [ ] Lab 05: MCP Server Configuration
- [ ] Lab 06: Hooks
- [ ] Lab 07: Multi-Agent Orchestration
- [ ] Lab 08: gh-aw: PRD Generation
- [ ] Lab 09: Copilot Coding Agent & Code Review
- [ ] Lab 10: Agent memory — Copilot Memory, lessons, and custom memory services
```

---

## ✅ Setup Complete

You now have:

- A forked repository with all Copilot configurations
- A building .NET project (ContosoUniversity) — optionally verified running at https://localhost:52379
- Copilot CLI authenticated and gh-aw CLI installed
- An understanding of the repository structure

**Next:** [Lab 01 — Exploring Copilot Configuration](labs/lab01.md)

---

## The Application

**ContosoUniversity** is a brownfield .NET 8 web application with clean architecture. You'll use it throughout every lab to build, test, and orchestrate AI-powered development workflows.

```
ASP.NET MVC (Web)  →  EF Core (Infrastructure)  →  SQL Server / SQLite
```

```mermaid
erDiagram
    Department ||--o{ Course : offers
    Department ||--o| Instructor : "administered by"
    Course ||--o{ Enrollment : has
    Student ||--o{ Enrollment : "enrolled in"
    Instructor }o--o{ Course : teaches
    Instructor ||--o| OfficeAssignment : has
    Enrollment }o--o| Grade : receives
```

| Project                                           | Layer        | Purpose                            |
| ------------------------------------------------- | ------------ | ---------------------------------- |
| **ContosoUniversity.Core** (`dotnet/`)            | Domain       | Models, interfaces, business rules |
| **ContosoUniversity.Infrastructure** (`dotnet/`)  | Data         | EF Core, repositories, services    |
| **ContosoUniversity.Web** (`dotnet/`)             | Presentation | MVC controllers, views, DI         |
| **ContosoUniversity.Tests** (`dotnet/`)           | Testing      | xUnit + WebApplicationFactory      |
| **ContosoUniversity.PlaywrightTests** (`dotnet/`) | E2E          | Browser-based Playwright tests     |

---

## What You'll Learn

| Feature | What It Does | Lab |
|---------|-------------|-----|
| **Plugin Marketplace** | Browse and install community agents from the CLI marketplace | 01 |
| **Agents** | Custom `.agent.md` profiles with specialized AI roles | 01, 03 |
| **Skills** | `SKILL.md` auto-activating knowledge packs | 01, 04 |
| **Instructions** | `copilot-instructions.md` + path-scoped `.instructions.md` | 02 |
| **AGENTS.md** | Repository-level context — always loaded | 02 |
| **Command skills** | `SKILL.md` with `disable-model-invocation: true` — reusable `/name` commands | 04 |
| **MCP Servers** | External tool integrations (Context7, Microsoft Learn, WorkIQ) | 05 |
| **Hooks** | Pre/post tool-use lifecycle automation | 06 |
| **Orchestration** | Multi-agent coordination workflows | 07 |
| **Agentic Workflows** | `gh-aw` CI/CD automation with AI agents | 08, 09 |
| **Coding Agent** | Platform-level issue → PR implementation | 09 |
| **Code Review** | AI-powered pull request reviews | 09 |
| **Reindex** | Automatic semantic understanding of your codebase | 10 |
| **Session Management** | Agent memory via markdown lessons — decisions, handoffs, project wiki | 10 |

---

## Lab Modules

> 💡 **Multi-Platform Support:** All lab command lines provide both **PowerShell** and **WSL/Bash** alternatives. Choose the commands that work best for your environment.

The 27 labs are organized into **five learning tracks**. Lab numbers and file names never change, so every `labs/labNN.md` link keeps working — a track is a reading order, not a renumbering. **Start with [Setup](#choose-your-path)** (fork the repo, enable Actions, install tools): every track assumes it.

### Track 1: Core Customizations & Guardrails (Labs 01–07)

*Learn what each Copilot configuration file is, how Copilot combines them, and how to guard and coordinate agents. This is the core sequence, and every later track builds on it.*

| Lab | Module | Focus |
|-----|--------|-------|
| [Lab 01](labs/lab01.md) | Exploring Copilot Configuration | Configuration ecosystem, instruction hierarchy, code search, and marketplace plugins |
| [Lab 02](labs/lab02.md) | Custom Instructions & AGENTS.md | Instruction hierarchy, modify, extend |
| [Lab 03](labs/lab03.md) | Creating a .NET Agent | Build `dotnet-dev.agent.md` |
| [Lab 04](labs/lab04.md) | Skills & Prompts | Create a skill, write a `/name` command skill |
| [Lab 05](labs/lab05.md) | MCP Server Configuration | Configure Context7, Memory, Sequential Thinking |
| [Lab 06](labs/lab06.md) | Hooks | Pre/post tool hooks, build checks, all 15 lifecycle events, hooks in any language, HTTP hooks, and [debugging and observability](docs/debugging-and-observability.md) |
| [Lab 07](labs/lab07.md) | Multi-Agent Orchestration | Orchestrator → dev → QA → review |

### Track 2: Cloud Agents, Memory & Context Engineering (Labs 08–10, 12, 15)

*Run Copilot in the cloud with agentic workflows and the coding agent, then control what it knows: memory, MCP data sources and code intelligence.*

| Lab | Module | Focus |
|-----|--------|-------|
| [Lab 08](labs/lab08.md) | gh-aw: PRD Generation | Branch creation triggers PM agent |
| [Lab 09](labs/lab09.md) | Copilot Coding Agent & Code Review | Issue → Coding Agent → PR → AI review |
| [Lab 10](labs/lab10.md) | Agent memory: Copilot Memory, lessons, and custom memory services | Three memory layers (Raw sources → Recall → Schema); GitHub Copilot Memory (repository-level facts, user-level preferences) and Copilot Dreaming; the `.copilot/lessons/` wiki and `/consolidate-lessons`; when a custom memory service such as SCNS pays off |
| [Lab 12](labs/lab12.md) | Fabric MCP with Copilot CLI & VS Code | Fabric MCP wiring, lakehouse enumeration, inline-chat & agent-mode notebook editing, **offline Parquet simulator fallback**, notebook hygiene |
| [Lab 15](labs/lab15.md) | LSP & Code Intelligence in Copilot CLI | Configure a language server, use go-to-definition/find-references/rename/call-hierarchy, know when Copilot still falls back to text search |

### Track 3: Multi-Agent Orchestration, A2A & Extensions (Labs 11, 13–14, 16)

*Package and share plugins, then scale from one agent to many: agent-to-agent patterns, the tmux orchestrator, and a governed marketplace.*

| Lab | Module | Focus |
|-----|--------|-------|
| [Lab 11](labs/lab11.md) | Building & Distributing a Copilot Plugin | Enterprise marketplace, private registry, SBOM, allowlist policy |
| [Lab 13](labs/lab13.md) | A2A Concepts with Copilot CLI ACP | Agent-to-agent fundamentals, two-agent (implementer + critic) walkthrough on the Node app, `task`/`write_agent`/`read_agent` primitives, three failure modes (looping, context drift, hand-off ambiguity) with mitigations |
| [Lab 14](labs/lab14.md) | Orchestrator + tmux Pattern (Deep-Dive) | Long-lived orchestrator pane + short-lived worker panes, prescribed `plan → implement → handoff → clear → qa → clear` cycle, `scripts/orchestrator/` (tmux-start, handoff, clear-context), `orchestrator-rubric` prompt, worked example adding `?department=…` to the Node `/api/courses` endpoint, tmux primer + cheatsheet |
| [Lab 16](labs/lab16.md) | Enterprise Marketplace & Plugin Governance | GA `managed-settings.json` schema, `strictKnownMarketplaces` deny-by-default, AI Controls admin walkthrough |

### Track 4: Enterprise Governance, Spec-Driven Delivery & FinOps (Labs 17–20)

*Run Copilot across an organization: admin controls, spec-driven delivery with stacked PRs, self-improving agents, and token reporting.*

| Lab | Module | Focus |
|-----|--------|-------|
| [Lab 17](labs/lab17.md) | GitHub Admin Controls for Copilot/AI | AI Controls nav, default-on model availability policy, Copilot audit log scope |
| [Lab 18](labs/lab18.md) | Spec-Driven Design, Stacked PRs & Code Review in the Loop | Spec Kit-style spec → PRD pipeline, stacked pull requests, Copilot Code Review on every stack layer |
| [Lab 19](labs/lab19.md) | Self-Improving Agents & Skills (gh-aw Template) | Portable `self-improving-agents.md` gh-aw workflow, eval-harness-driven drift detection, bounded/draft-only PRs |
| [Lab 20](labs/lab20.md) | Enterprise Token Optimization & Reporting | Org-level usage monitoring, prompt-management governance, cross-team knowledge-base consistency |

### Track 5: Enterprise Agentic SDLC Harness (Labs 21–27)

*Operate a centrally governed, end-to-end agentic SDLC across an enterprise: role-scoped plugin bundles, Spec Kit presets and stage overlays, notification routing and executable tasks, OpenTelemetry + Log Analytics observability, GitHub Copilot App canvases, and Vally + AgentEvals evaluation gates.*

| Lab | Module | Focus |
|-----|--------|-------|
| [Lab 21](labs/lab21.md) | The Tech Lead's Plugin & Marketplace Lockdown | Role-based SDLC agents and centrally enforced marketplace controls |
| [Lab 22](labs/lab22.md) | Centralized Spec Kit Templates & the Org Catalog | Org preset for spec/plan/tasks templates, `bundle.yml`, discovery-vs-install catalog control |
| [Lab 23](labs/lab23.md) | Custom SDLC Stages, Gates & the Rework Loop | Custom epic and QA-review phases, workflow overlays with approval gates, first-class rework |
| [Lab 24](labs/lab24.md) | The Notification Funnel & Executable Tasks | Stage-transition notification routing, tasks projected to issues, task-as-prompt format |
| [Lab 25](labs/lab25.md) | Telemetry, Log Analytics & the Improvement Loop | Copilot OpenTelemetry export, offline file-exporter path, Logs Ingestion API, KQL pack and Workbook |
| [Lab 26](labs/lab26.md) | Copilot App Canvases for Applied SDLC Operations | Project-scoped canvas extension, SDLC board, code-aware workbench, dry-run release composer |
| [Lab 27](labs/lab27.md) | Evaluating Agents, Skills, and Models with Vally and AgentEvals | Pinned Vally, frozen model/agent/skill comparisons, outcome graders, opt-in judges, root-only AIC, hook guards, AgentEvals and OTel |

**Total: ~7 hours** for a 1-day workshop (Track 1 Labs 01–07 + selected modules from Tracks 2–4; ~2 hours for presenter demonstrations across the 20 live workshop modules, or ~17.1 hours of self-paced hands-on execution across all 27 labs). Lab 27's optional 30-minute Tier 1 free recording comparison is separate.

> 🧭 **Learning path.** Take the tracks in order: each one assumes the one before it. Because a track is a reading order, Track 2 runs Lab 10 → 12 → 15 and Lab 11 sits in Track 3.
>
> - **Track 1 (Labs 01–07)** is the core sequence. Lab 03's `dotnet-dev` agent feeds Lab 07's orchestrator, and Lab 06 closes with the debugging and observability toolkit that every later lab leans on: VS Code Agent Debug Logs, Copilot CLI session data and `/diagnose`, and OpenTelemetry. Each of Labs 01–07 also carries a short 🔍 **Debug It** callout; the full reference is [`docs/debugging-and-observability.md`](docs/debugging-and-observability.md).
> - **Track 2 (Labs 08–10, 12, 15).** Labs 08 → 09 are sequential: the gh-aw workflow first, then the coding agent and code review. Lab 10 (memory) follows the `.copilot/lessons/` preview in Lab 05. Lab 12 (Fabric MCP) and Lab 15 (LSP) are standalone.
> - **Track 3 (Labs 11, 13–14, 16).** Lab 11 is standalone (plugin distribution). Labs 13 → 14 are sequential — Lab 13 introduces A2A concepts and Lab 14 operationalises them with tmux. Lab 16 → Lab 11 are companions (marketplace governance).
> - **Track 4 (Labs 17–20).** Lab 17 (admin controls) is standalone. Lab 18 builds on Labs 08-09 (spec-driven PRD + stacked-PR code review); Lab 19 builds on Lab 08's gh-aw fundamentals; Lab 20 extends [`docs/token-and-model-guide.md`](docs/token-and-model-guide.md) to enterprise scale and should be read after Lab 17.
> - **Track 5 (Labs 21–27).** Labs 21 → 27 are the sequential **enterprise agentic SDLC harness** arc (~4.2 hours), framed by the [executive blueprint](docs/enterprise-harness-blueprint.md). The arc is **self-paced only** — it is not part of the 4-hour [workshop curriculum](workshop/curriculum.md).

---

## Pre-Configured Copilot Features

This repo ships with a rich set of configurations for you to explore and extend:

| Category | Count | Examples |
|----------|-------|---------|
| **Agents** | 4 (+ more you build!) | `planner`, `code-reviewer`, `agentic-workflows`, `lab-studio-maintainer` — learners create more in Labs 03, 07 |
| **Skills** | 7 | `coding-standards`, `tdd-workflow`, `security-review`, `verification-loop`, `frontend-patterns` |
| **Command skills** | 19 | `/commit`, `/code-review`, `/tdd`, `/create-test`, `/handoff`, `/cost-check` |
| **Hooks** | 7 handlers across 4 events | `userPromptSubmitted`, `preToolUse`, `postToolUse`, `errorOccurred` — prompt logging, secret/doc/force-push blocking, build/format verification, error logging |
| **MCP Servers** | 4 | Context7 (library docs), Sequential Thinking, WorkIQ, Microsoft Learn |
| **Instructions** | 3 | Path-specific rules for `.cs`, test files, and more |

### Current Copilot CLI surface (2026 refresh)

Version floors, model tiers, and MCP pins live in
[`docs/_meta/registry.yaml`](docs/_meta/registry.yaml) so labs stay in sync.

| Command / surface                         | What it does                                                                                      |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `/plugin install owner/repo`              | Install a plugin from a marketplace or private `COPILOT_PLUGIN_REGISTRIES` registry (see Lab 11). |
| `/fleet`                                  | Launch parallel subagents for independent work streams.                                           |
| `Shift+Tab` (plan mode) vs autopilot mode | Review each step vs. batch-execute well-understood tasks.                                         |
| `/model <tier-or-id>`                     | Switch models mid-session — use `models.cheap`/`standard`/`premium` tiers from the registry.      |
| `extensions_manage`                       | Tool discovery: list/inspect/guide/scaffold — the in-repo analogue of a marketplace.              |

---

## Useful Commands

The [Tests workflow](.github/workflows/tests.yml) runs on every pull request and push to
`main`, and can also be dispatched manually. Four independent Ubuntu checks run the
complete root Vitest suite (including Bash, tmux and registry-pinned gh-aw checks), Node
unit/integration and Chromium E2E tests, .NET unit/integration and Chromium E2E tests,
and the Lab Studio drift, typecheck and server test suite.
Results appear in the PR **Checks** tab; JUnit/TRX reports, browser traces and the .NET
application log are uploaded as artifacts even when tests fail. Unit tests run even if
browser installation fails, and browser tests still run after a unit-test failure. No path
filters or failure suppression hide failing suites.
The heavyweight, offline prepared-image verification remains a separate manual workflow.

| Task                                                               | Command                                                              |
| ------------------------------------------------------------------ | -------------------------------------------------------------------- |
| Run **both tracks** + lab/structure tests                          | `make test-all`                                                      |
| .NET unit/integration tests                                        | `make test-dotnet` _(or `dotnet test dotnet/ContosoUniversity.sln`)_ |
| Node unit/integration tests                                        | `make test-node` _(or `pnpm -C node test`)_                          |
| Root vitest (lab structure, build, devcontainer)                   | `make lint-labs` _(or `npm test`)_                                   |
| Activate repo-managed git hooks (strip notebook outputs)           | `make setup-hooks`                                                   |
| Compile every gh-aw workflow (authoritative agentic-workflow lint) | `make lint-workflows` _(or `gh aw compile`)_                         |
| Build .NET solution                                                | `dotnet build dotnet/ContosoUniversity.sln`                          |
| Run .NET web app                                                   | `dotnet run --project dotnet/ContosoUniversity.Web`                  |
| Run Node web app                                                   | `pnpm -C node dev`                                                   |
| Compile gh-aw workflows locally                                    | `gh aw compile`                                                      |
| Check Copilot CLI                                                  | `copilot --version`                                                  |
| Install gh-aw extension                                            | `gh extension install github/gh-aw`                                  |

---

## Repository Structure

```
day-in-the-life-copilot-lab/
├── .github/
│   ├── agents/                    # Agent profiles (more created during labs)
│   ├── skills/                    # Agent skills (SKILL.md), incl. /cost-check and the other /name commands
│   ├── hooks/                     # Hook configuration (default.json)
│   ├── instructions/              # Path-specific instructions (.instructions.md)
│   ├── copilot-instructions.md    # Repository-wide instructions
│   └── workflows/                 # GitHub Agentic Workflows (.md + .lock.yml)
├── .copilot/
│   └── mcp-config.json            # MCP server configuration (4 servers; root .mcp.json mirrors it)
├── dotnet/                        # .NET track — ContosoUniversity solution
│   ├── ContosoUniversity.sln
│   ├── ContosoUniversity.Core/        # Domain models and interfaces
│   ├── ContosoUniversity.Infrastructure/  # Data access and services
│   ├── ContosoUniversity.Web/         # ASP.NET MVC web application
│   ├── ContosoUniversity.Tests/       # xUnit unit and integration tests
│   └── ContosoUniversity.PlaywrightTests/ # Playwright E2E tests
├── node/                          # Node track — Fastify + Drizzle + Vitest
│   ├── core/                          # Domain entities + repo interfaces
│   ├── infra/                         # Drizzle schema, repos, in-memory db, seed
│   ├── web/                           # Fastify app, routes, SSR views
│   └── tests/                         # Unit + integration tests (Vitest)
├── plugin-template/               # Lab 11 — private Copilot plugin scaffold
├── modernization-bundle/          # Lab 19 — packaged self-improving-agents plugin
├── labs/                          # 27 hands-on lab modules + per-track appendices
├── solutions/                     # Reference solutions
├── docs/                          # Reference docs + token & model guide
│   ├── _meta/                         # registry.yaml — single source of truth for versions
│   └── token-and-model-guide.md       # Phase 7 cost / model-selection mental model
├── scripts/
│   ├── hooks/                         # Hook shell scripts (Bash + PowerShell)
│   └── orchestrator/                  # Lab 14 — tmux-start, handoff, clear-context
├── mcp-configs/                   # MCP server reference configurations
├── tests/                         # Root vitest suite (lab structure, build, meta)
├── Makefile                       # `make test-all` orchestrates both tracks
├── AGENTS.md                      # Repository-level agent context
├── CHANGELOG.md                   # Keep-a-Changelog release notes
└── TROUBLESHOOTING.md             # Common issues and fixes
```

---

## GitHub Agentic Workflows

This lab uses [GitHub Agentic Workflows](https://github.com/github/gh-aw) (gh-aw) — author GitHub Actions using Markdown with YAML frontmatter. Three workflows are included:

| Workflow                 | Trigger                                                | What It Does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------------ | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **PRD Generation**       | Feature branch created                                 | PM agent generates a Product Requirements Document                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| **Code Review**          | Pull request opened                                    | Code review agent provides automated feedback                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| **Weekly Content Audit** | `cron: 0 5 * * 0` (Sunday 05:00 UTC) + manual dispatch | Audits the nine freshness checks in [`docs/_meta/registry.yaml`](docs/_meta/registry.yaml) (CLI, gh-aw, MCP, doc URLs, packages, models, lab pacing, Spec Kit release, Azure Monitor API versions) and opens **one** PR on `automation/weekly-audit-YYYY-MM-DD` with a generated [`docs/_meta/audit-report.md`](docs/_meta/audit-report.template.md), labeled `automated`, `content-audit`, `needs-review`. Drafted automatically when changes exceed `audit.draft_pr_if_changes_exceed`. Reviewers come from [`.github/CODEOWNERS`](.github/CODEOWNERS). |

---

## Workshop Content

| Resource                              | Description                                                                                                                                                                              |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Setup](#choose-your-path)            | Fork, prerequisites, environment setup                                                                                                                                                   |
| [Lab Modules](labs/)                  | 27 hands-on labs — start here                                                                                                                                                            |
| [Lab Studio](lab-studio/)             | Browser-based guided runner for all 27 labs — live Copilot sessions via the Copilot SDK, a simulated GitHub surface (Actions/PRs/rulesets) with real AI inside it, per-step verification |
| [Reference Solutions](solutions/)     | Completed solutions for each lab                                                                                                                                                         |
| [Troubleshooting](TROUBLESHOOTING.md) | Common issues and fixes                                                                                                                                                                  |
| [AGENTS.md](AGENTS.md)                | Full project context document                                                                                                                                                            |

---

## Troubleshooting

| Problem                       | Fix                                                                                                  |
| ----------------------------- | ---------------------------------------------------------------------------------------------------- |
| Copilot CLI not authenticated | Run `copilot login` and follow prompts                                                               |
| MCP servers not loading       | Copy `.copilot/mcp-config.json` to `~/.copilot/`, restart VS Code                                    |
| `dotnet build` fails          | Verify .NET 8 SDK: `dotnet --version` — [download](https://dotnet.microsoft.com/download/dotnet/8.0) |
| Skills not activating         | Reference the skill explicitly in your prompt, or check `SKILL.md` frontmatter                       |
| Copilot not responding        | Verify the extension is signed in and enabled in VS Code                                             |

For the full troubleshooting guide, see [TROUBLESHOOTING.md](TROUBLESHOOTING.md).

---

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for guidelines on adding agents, skills, prompts, and other configurations.

## License

[MIT](LICENSE)

---

_Built with GitHub Copilot._
