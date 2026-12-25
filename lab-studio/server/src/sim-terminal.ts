import { runInNewContext } from "node:vm";
import { existsSync, readdirSync, statSync } from "node:fs";
import { bridge } from "./copilot-bridge.js";
import {
  fileExists,
  parseFrontmatter,
  readWorkspaceFile,
  safePath,
  scanAgentFiles,
  scanInstructionSources,
  writeWorkspaceFile,
  SANDBOX_DIR,
} from "./sandbox.js";
import {
  CATALOG,
  installedPlugins,
  installLocalPlugin,
  installPlugin,
  MARKETPLACES,
} from "./sim-registry.js";
import { createIssue, loadGitHub, mutateGitHub } from "./sim-github.js";
import {
  isPlatformBusy,
  iterateOnPull,
  runCodingAgent,
  triggerBranchCreate,
} from "./sim-actions.js";

export interface TermBlock {
  text: string;
  tone?: "normal" | "error" | "dim" | "accent" | "success";
  /** Rendered with the amber SIMULATED tag in the terminal. */
  sim?: boolean;
}

export type TermResult =
  | { blocks: TermBlock[] }
  | { action: "enter-copilot"; blocks: TermBlock[] }
  | { action: "exit-copilot"; blocks: TermBlock[] }
  | { action: "new-session"; blocks: TermBlock[] }
  | { action: "prompt"; prompt: string; agent?: string; blocks: TermBlock[] }
  | { action: "select-agent"; agent: string; blocks: TermBlock[] }
  | { action: "hook-pipe"; script: string; json: string; blocks: TermBlock[] };

const text = (
  t: string,
  tone?: TermBlock["tone"],
  sim?: boolean,
): TermBlock => ({ text: t, tone, sim });

/** Track every executed line so verify checks can see what the learner ran. */
export const commandHistory: {
  line: string;
  mode: "shell" | "copilot";
  at: number;
}[] = [];

export function runTerminalLine(
  line: string,
  mode: "shell" | "copilot",
): TermResult {
  const trimmed = line.trim();
  if (!trimmed) return { blocks: [] };
  commandHistory.push({ line: trimmed, mode, at: Date.now() });
  return mode === "copilot"
    ? runCopilotSessionLine(trimmed)
    : runShellLine(trimmed);
}

// ---------------------------------------------------------------- shell mode

function runShellLine(line: string): TermResult {
  // `echo '<json>' | bash scripts/hooks/<script>` — the lab's manual hook
  // test. The script runs for real (spawned by the server) with the JSON on
  // stdin, exactly like the Copilot runtime invokes it.
  const pipe =
    /^echo\s+'([\s\S]+)'\s*\|\s*bash\s+(scripts\/hooks\/[\w.-]+\.sh)\s*$/.exec(
      line,
    );
  if (pipe && pipe[1] !== undefined && pipe[2] !== undefined) {
    return { action: "hook-pipe", script: pipe[2], json: pipe[1], blocks: [] };
  }
  const argv = tokenize(line);
  const cmd = argv[0] ?? "";
  const args = argv.slice(1);
  switch (cmd) {
    case "help":
      return {
        blocks: [
          text("Lab workspace shell — the commands the labs use:"),
          text(
            "  ls [path]        list files            cat <file>   print a file",
            "dim",
          ),
          text(
            "  head -n N <file> first N lines         tree [path]  directory tree",
            "dim",
          ),
          text(
            "  grep <pat> <file> search in a file     pwd          working directory",
            "dim",
          ),
          text(
            "  copilot          start a Copilot session (live, via the Copilot SDK)",
            "dim",
          ),
          text(
            '  copilot -p "…"   one-shot prompt       copilot plugin …  marketplace (simulated)',
            "dim",
          ),
          text(
            "  vally --version | lint | eval | grade  Vally evaluation CLI (Lab 27, simulated)",
            "dim",
          ),
          text(
            "  specify preset | bundle | workflow …   Spec Kit CLI (Labs 22–24, simulated)",
            "dim",
          ),
          text(
            "  node <script>.mjs …                    lab fixture scripts (Labs 21 & 24, simulated)",
            "dim",
          ),
        ],
      };
    case "pwd":
      return { blocks: [text("~/labs/contoso-university")] };
    case "ls":
    case "ll":
      return lsCommand(args[0] ?? ".");
    case "tree":
      return treeCommand(args[0] ?? ".");
    case "cat":
      return catCommand(args);
    case "head":
      return headCommand(args);
    case "grep":
      return grepCommand(args);
    case "echo":
      return { blocks: [text(args.join(" "))] };
    case "copilot":
      return copilotCliCommand(args);
    case "gh":
      return ghCommand(args);
    case "git":
      return gitCommand(args);
    case "policy":
      return policyCommand(args);
    case "vally":
      return vallyCommand(args);
    case "node":
      return nodeCommand(args);
    case "specify":
      return specifyCommand(args);
    case "cd":
      return {
        blocks: [
          text(
            "The lab shell always runs from the workspace root — no cd needed.",
            "dim",
          ),
        ],
      };
    default:
      return {
        blocks: [
          text(
            `${cmd}: command not found. Type 'help' for the commands the labs use.`,
            "error",
          ),
        ],
      };
  }
}

function tokenize(line: string): string[] {
  const out: string[] = [];
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line))) out.push(m[1] ?? m[2] ?? m[3] ?? "");
  return out;
}

function lsCommand(path: string): TermResult {
  try {
    const abs = safePath(path);
    if (!existsSync(abs))
      return {
        blocks: [text(`ls: ${path}: no such file or directory`, "error")],
      };
    if (statSync(abs).isFile()) return { blocks: [text(path)] };
    const entries = readdirSync(abs, { withFileTypes: true })
      .filter((e) => e.name !== ".DS_Store")
      .sort((a, b) => a.name.localeCompare(b.name));
    return {
      blocks: entries.map((e) =>
        text(
          e.isDirectory() ? `${e.name}/` : e.name,
          e.isDirectory() ? "accent" : "normal",
        ),
      ),
    };
  } catch (error) {
    return {
      blocks: [
        text(String(error instanceof Error ? error.message : error), "error"),
      ],
    };
  }
}

function treeCommand(path: string): TermResult {
  const lines: TermBlock[] = [];
  const walk = (rel: string, prefix: string): void => {
    const abs = safePath(rel);
    const entries = readdirSync(abs, { withFileTypes: true })
      .filter((e) => e.name !== ".DS_Store" && e.name !== "node_modules")
      .sort((a, b) =>
        a.isDirectory() === b.isDirectory()
          ? a.name.localeCompare(b.name)
          : a.isDirectory()
            ? -1
            : 1,
      );
    entries.forEach((e, i) => {
      const last = i === entries.length - 1;
      lines.push(
        text(
          `${prefix}${last ? "└── " : "├── "}${e.name}${e.isDirectory() ? "/" : ""}`,
        ),
      );
      if (e.isDirectory() && lines.length < 200)
        walk(`${rel}/${e.name}`, `${prefix}${last ? "    " : "│   "}`);
    });
  };
  try {
    if (!existsSync(safePath(path)))
      return { blocks: [text(`tree: ${path}: no such directory`, "error")] };
    lines.push(text(path === "." ? "." : path, "accent"));
    walk(path, "");
    return { blocks: lines };
  } catch (error) {
    return {
      blocks: [
        text(String(error instanceof Error ? error.message : error), "error"),
      ],
    };
  }
}

function catCommand(args: string[]): TermResult {
  const file = args[0];
  if (!file) return { blocks: [text("cat: missing file argument", "error")] };
  if (!fileExists(file))
    return { blocks: [text(`cat: ${file}: no such file`, "error")] };
  return {
    blocks: readWorkspaceFile(file)
      .split("\n")
      .map((l) => text(l)),
  };
}

function headCommand(args: string[]): TermResult {
  let count = 10;
  let file: string | undefined;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "-n") {
      count = Number(args[++i] ?? 10);
    } else if (a?.startsWith("-") && !Number.isNaN(Number(a.slice(1)))) {
      count = Number(a.slice(1));
    } else {
      file = a;
    }
  }
  if (!file) return { blocks: [text("head: missing file argument", "error")] };
  if (!fileExists(file))
    return { blocks: [text(`head: ${file}: no such file`, "error")] };
  return {
    blocks: readWorkspaceFile(file)
      .split("\n")
      .slice(0, count)
      .map((l) => text(l)),
  };
}

function grepCommand(args: string[]): TermResult {
  const [pattern, file] = args.filter((a) => !a.startsWith("-"));
  if (!pattern || !file)
    return { blocks: [text("usage: grep <pattern> <file>", "error")] };
  if (!fileExists(file))
    return { blocks: [text(`grep: ${file}: no such file`, "error")] };
  const matches = readWorkspaceFile(file)
    .split("\n")
    .map((l, i) => ({ l, i }))
    .filter(({ l }) => l.toLowerCase().includes(pattern.toLowerCase()));
  if (matches.length === 0) return { blocks: [text("(no matches)", "dim")] };
  return { blocks: matches.map(({ l, i }) => text(`${i + 1}: ${l}`)) };
}

// ------------------------------------------------------------- copilot CLI

function copilotCliCommand(args: string[]): TermResult {
  if (args.length === 0) {
    return {
      action: "enter-copilot",
      blocks: [
        text(
          "Starting GitHub Copilot session (live, via @github/copilot-sdk)…",
          "accent",
        ),
      ],
    };
  }
  const first = args[0] ?? "";
  if (first === "--version" || first === "-v") {
    return {
      blocks: [
        text(
          "GitHub Copilot CLI 1.0.103 — bridged through @github/copilot-sdk by Lab Studio",
        ),
      ],
    };
  }
  if (first === "login") {
    return {
      blocks: [
        text(
          "Lab Studio reuses the Copilot login on this machine — you are already signed in.",
          "success",
        ),
        text(
          "(In a real terminal, `copilot login` opens a browser device-code flow.)",
          "dim",
        ),
      ],
    };
  }
  if (first === "plugin") {
    return pluginCommand(args.slice(1));
  }
  if (first === "extensions") {
    return extensionsCommand();
  }
  if (
    first === "-p" ||
    first === "--prompt" ||
    args.includes("-p") ||
    args.includes("--prompt")
  ) {
    let agent: string | undefined;
    let prompt: string | undefined;
    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      if (a === "--agent") agent = args[++i];
      if (a === "-p" || a === "--prompt") prompt = args[++i];
    }
    if (!prompt)
      return {
        blocks: [
          text("copilot: --prompt requires a quoted prompt text", "error"),
        ],
      };
    const blocks: TermBlock[] = [];
    if (!args.includes("--allow-all-tools")) {
      blocks.push(
        text(
          "note: non-interactive mode normally requires --allow-all-tools; Lab Studio adds it for you.",
          "dim",
        ),
      );
    }
    return { action: "prompt", prompt, agent, blocks };
  }
  if (first === "--agent") {
    const agent = args[1];
    if (!agent)
      return {
        blocks: [text("copilot: --agent requires an agent name", "error")],
      };
    return {
      action: "select-agent",
      agent,
      blocks: [
        text(`Starting Copilot session with agent '${agent}'…`, "accent"),
      ],
    };
  }
  return {
    blocks: [
      text(
        `copilot: unsupported arguments in Lab Studio: ${args.join(" ")}`,
        "error",
      ),
    ],
  };
}

function pluginCommand(args: string[]): TermResult {
  const sub = args[0] ?? "";
  if (sub === "marketplace") {
    const op = args[1] ?? "list";
    if (op === "list") {
      return {
        blocks: [
          text("Registered marketplaces:", "accent", true),
          ...MARKETPLACES.map((m) =>
            text(`  ${m.name}  (${m.url}) — ${m.description}`, "normal", true),
          ),
        ],
      };
    }
    if (op === "browse") {
      const name = args[2] ?? "awesome-copilot";
      const plugins = CATALOG.filter((p) => p.marketplace === name);
      if (plugins.length === 0)
        return {
          blocks: [text(`marketplace '${name}' not found`, "error", true)],
        };
      return {
        blocks: [
          text(`Plugins in ${name}:`, "accent", true),
          ...plugins.flatMap((p) => [
            text(
              `  ${p.name}@${p.marketplace}  v${p.version}  [${p.components}]`,
              "normal",
              true,
            ),
            text(`    ${p.description}`, "dim", true),
          ]),
        ],
      };
    }
  }
  if (sub === "install") {
    const spec = args[1];
    if (!spec)
      return {
        blocks: [
          text(
            "usage: copilot plugin install <plugin>[@marketplace] | <./local-dir>",
            "error",
            true,
          ),
        ],
      };
    if (spec.startsWith("./") || spec.startsWith("my-plugin")) {
      const local = installLocalPlugin(spec);
      return {
        blocks: [
          text(local.message, local.ok ? "success" : "error", true),
          ...(local.ok
            ? [
                text(
                  "  Confirm with `copilot plugin list`. (Real CLI installs take owner/repo or a git URL — the local-path form here mirrors a directory-source marketplace entry.)",
                  "dim",
                  true,
                ),
              ]
            : []),
        ],
      };
    }
    const result = installPlugin(spec);
    return {
      blocks: [
        text(result.message, result.ok ? "success" : "error", true),
        ...(result.ok && result.plugin
          ? [
              text(
                `  adds: ${result.plugin.components} — use them via /agent and /skills in a session`,
                "dim",
                true,
              ),
            ]
          : []),
      ],
    };
  }
  if (sub === "list") {
    const installed = installedPlugins();
    if (installed.length === 0) {
      return {
        blocks: [
          text(
            "No plugins installed. Try: copilot plugin install awesome-copilot@awesome-copilot",
            "dim",
            true,
          ),
        ],
      };
    }
    return {
      blocks: [
        text("Installed plugins:", "accent", true),
        ...installed.map((p) =>
          text(
            `  ${p.name}  v${p.version}  (from ${p.marketplace})  [${p.components}]`,
            "normal",
            true,
          ),
        ),
      ],
    };
  }
  return {
    blocks: [
      text(
        "usage: copilot plugin <marketplace list|marketplace browse NAME|install SPEC|list>",
        "error",
        true,
      ),
    ],
  };
}

// --------------------------------------------------------- copilot session

function runCopilotSessionLine(line: string): TermResult {
  if (!line.startsWith("/")) {
    // A shell command typed inside a session would reach live Copilot as a prompt; say so and keep the mode.
    const [first, second] = tokenize(line);
    const isShellCommand =
      first === "specify" ||
      first === "vally" ||
      (first === "node" && /\.mjs$/.test(second ?? ""));
    if (isShellCommand) {
      return {
        blocks: [
          text(
            `${first} is a shell command, and you're inside a Copilot session. Type /exit, then run it again.`,
            "error",
            true,
          ),
        ],
      };
    }
    return { action: "prompt", prompt: line, blocks: [] };
  }
  const argv = tokenize(line);
  const cmd = argv[0] ?? "";
  switch (cmd) {
    case "/exit":
    case "/quit":
      return {
        action: "exit-copilot",
        blocks: [text("Session closed. Back at the workspace shell.", "dim")],
      };
    case "/new":
      return {
        action: "new-session",
        blocks: [
          text(
            "Starting a fresh session — configuration is re-read from the workspace…",
            "accent",
          ),
        ],
      };
    case "/agent": {
      const name = argv[1];
      if (name) return { action: "select-agent", agent: name, blocks: [] };
      const meta = bridge.getMeta();
      const agents =
        meta && meta.agents.length > 0
          ? meta.agents
          : scanAgentFiles().map((a) => ({
              name: a.name,
              description: a.description,
            }));
      return {
        blocks: [
          text("Custom agents discovered from .github/agents/:", "accent"),
          ...agents.map((a) =>
            text(
              `  ${a.name === meta?.selectedAgent ? "●" : "○"} ${a.name} — ${a.description.slice(0, 90)}`,
              a.name === meta?.selectedAgent ? "success" : "normal",
            ),
          ),
          text("Select one with /agent <name>.", "dim"),
        ],
      };
    }
    case "/skills":
      return skillsCommand(argv.slice(1));
    case "/mcp":
      return mcpCommand(argv.slice(1));
    case "/extensions":
      return extensionsCommand();
    case "/instructions":
      return instructionsCommand();
    case "/model": {
      const meta = bridge.getMeta();
      return {
        blocks: [
          text(`Model: ${meta?.model ?? "auto (CLI default)"}`),
          text(
            "Lab Studio keeps the default model; the real CLI lets you switch with /model <id>.",
            "dim",
          ),
        ],
      };
    }
    case "/env": {
      const meta = bridge.getMeta();
      return {
        blocks: [
          text("Session environment:", "accent"),
          text(`  session id    ${meta?.sessionId ?? "—"}`),
          text(`  agents        ${meta?.agents.length ?? 0} discovered`),
          text(`  skills        ${meta?.skills.length ?? 0} loaded`),
          text(`  mcp servers   ${meta?.mcpServers.length ?? 0} configured`),
          text(
            `  instructions  ${meta?.instructionSnapshot.filter((i) => i.exists).length ?? 0} sources`,
          ),
        ],
      };
    }
    default:
      return {
        blocks: [
          text(
            `${cmd}: unknown slash command. Try /agent, /skills list, /mcp list, /extensions, /instructions, /new, /exit.`,
            "error",
          ),
        ],
      };
  }
}

function skillsCommand(args: string[]): TermResult {
  const meta = bridge.getMeta();
  const skills = meta?.skills ?? [];
  const op = args[0] ?? "list";
  if (op === "info") {
    const name = args[1];
    const skill = skills.find((s) => s.name === name);
    if (!skill)
      return {
        blocks: [
          text(`skill '${name ?? ""}' is not loaded in this session`, "error"),
        ],
      };
    return {
      blocks: [
        text(`${skill.name}  (${skill.source})`, "accent"),
        text(`  description: ${skill.description}`),
        ...(skill.path
          ? [
              text(
                `  location: ${skill.path.replace(SANDBOX_DIR + "/", "")}`,
                "dim",
              ),
            ]
          : []),
      ],
    };
  }
  const custom = skills.filter((s) => s.source === "custom");
  const builtin = skills.filter((s) => s.source !== "custom");
  return {
    blocks: [
      text(`Skills loaded in this session (${skills.length}):`, "accent"),
      ...(custom.length > 0
        ? [text("  from this workspace (.github/skills/):", "dim")]
        : []),
      ...custom.map((s) =>
        text(`    ${s.name} — ${s.description.slice(0, 80)}`),
      ),
      text(
        `  built in: ${builtin.map((s) => s.name).join(", ") || "(none)"}`,
        "dim",
      ),
      text("Details: /skills info <name>", "dim"),
    ],
  };
}

function mcpCommand(args: string[]): TermResult {
  const meta = bridge.getMeta();
  const servers = meta?.mcpServers ?? [];
  const op = args[0] ?? "list";
  // `get` is the spelling the current CLI documents; `show` is what earlier
  // labs taught. Both open one server's details.
  if (op === "show" || op === "get") {
    const name = args[1];
    const server = servers.find((s) => s.name === name);
    if (!server)
      return {
        blocks: [
          text(
            `mcp server '${name ?? ""}' is not configured in this session`,
            "error",
          ),
        ],
      };
    return {
      blocks: [
        text(`${server.name}`, "accent"),
        text(
          `  status: ${server.status}`,
          server.status === "connected" ? "success" : "normal",
        ),
        text(`  source: ${server.source}`),
        text(`  tools:  ${server.toolCount ?? "unknown"}`),
      ],
    };
  }
  return {
    blocks: [
      text(`MCP servers in this session (${servers.length}):`, "accent"),
      ...servers.map((s) =>
        text(
          `  ${s.status === "connected" ? "●" : "○"} ${s.name}  [${s.status}]  ${s.toolCount ?? "?"} tools  (${s.source})`,
          s.status === "connected" ? "success" : "normal",
        ),
      ),
      text("Details: /mcp get <name>  (/mcp show <name> works too)", "dim"),
    ],
  };
}

function instructionsCommand(): TermResult {
  const meta = bridge.getMeta();
  const snapshot = meta?.instructionSnapshot ?? [];
  const current = scanInstructionSources();
  const blocks: TermBlock[] = [
    text("Instruction sources discovered at session start:", "accent"),
  ];
  for (const s of snapshot.filter((s) => s.exists)) {
    blocks.push(text(`  ✓ ${s.path}  (${s.scope})`, "success"));
  }
  const added = current.filter(
    (c) => c.exists && !snapshot.some((s) => s.exists && s.path === c.path),
  );
  for (const a of added) {
    blocks.push(
      text(
        `  ! ${a.path} — created after this session started. Restart (/new) to load it.`,
        "error",
      ),
    );
  }
  if (snapshot.filter((s) => s.exists).length === 0 && added.length === 0) {
    blocks.push(text("  (none found)", "dim"));
  }
  blocks.push(
    text(
      "Copilot combines every loaded source — it does not rank them.",
      "dim",
    ),
  );
  return { blocks };
}

// -------------------------------------------------- simulated git + gh (lab 08-09)

function flagValue(args: string[], ...names: string[]): string | undefined {
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a !== undefined && names.includes(a)) return args[i + 1];
  }
  return undefined;
}

function gitCommand(args: string[]): TermResult {
  const sub = args[0] ?? "";
  if (sub === "push") {
    // git push origin main:feature/x   |  git push [-u] origin feature/x
    const refspec = args
      .filter((a) => !a.startsWith("-"))
      .slice(2)
      .pop();
    if (!refspec)
      return {
        blocks: [text("usage: git push origin main:<branch>", "error", true)],
      };
    const branch = refspec.includes(":")
      ? (refspec.split(":")[1] ?? "")
      : refspec;
    if (!branch)
      return { blocks: [text("git: empty branch name", "error", true)] };
    const state = loadGitHub();
    if (state.branches.includes(branch) || branch === "main") {
      return {
        blocks: [
          text(
            `git: branch '${branch}' already exists on origin`,
            "error",
            true,
          ),
        ],
      };
    }
    mutateGitHub((s) => {
      s.branches.push(branch);
    });
    const blocks: TermBlock[] = [
      text(`To github.com/you/contoso-university.git`, "dim", true),
      text(` * [new branch]      main -> ${branch}`, "normal", true),
    ];
    if (
      /^(feature|story)\//.test(branch) &&
      fileExists(".github/workflows/generate-prd.md")
    ) {
      blocks.push(
        text(
          `create event → "Generate PRD" workflow queued. Watch it in the GitHub tab → Actions.`,
          "accent",
          true,
        ),
      );
      void triggerBranchCreate(branch).catch(() => undefined);
    } else {
      blocks.push(
        text(
          "Branch created. No workflow matches this branch name (filters: feature/**, story/**).",
          "dim",
          true,
        ),
      );
    }
    bridge.broadcast({ kind: "github-updated" });
    return { blocks };
  }
  if (sub === "checkout" || sub === "switch") {
    return {
      blocks: [
        text(
          "Local branch created — but the gh-aw `create` trigger fires on the REMOTE branch creation.",
          "dim",
          true,
        ),
        text(
          "Push it to trigger workflows: git push origin main:<branch>",
          "dim",
          true,
        ),
      ],
    };
  }
  if (sub === "status") {
    return {
      blocks: [
        text(
          "On branch main — the workspace is a real local git repo; remote GitHub operations are simulated.",
          "dim",
          true,
        ),
      ],
    };
  }
  return {
    blocks: [
      text(
        `git: '${sub}' is not simulated in Lab Studio. Supported: push, checkout, status.`,
        "error",
        true,
      ),
    ],
  };
}

function ghCommand(args: string[]): TermResult {
  const sub = args[0] ?? "";
  const sub2 = args[1] ?? "";

  if (sub === "aw") return ghAwCommand(args.slice(1));
  if (sub === "secret" && sub2 === "set") {
    const name = args[2];
    if (!name)
      return { blocks: [text("usage: gh secret set NAME", "error", true)] };
    mutateGitHub((s) => {
      if (!s.secrets.includes(name)) s.secrets.push(name);
    });
    return {
      blocks: [
        text(
          `✓ Set Actions secret ${name} for you/contoso-university`,
          "success",
          true,
        ),
      ],
    };
  }
  if (sub === "repo" && sub2 === "set-default") {
    return {
      blocks: [
        text("you/contoso-university (your fork — simulated)", "normal", true),
      ],
    };
  }

  if (sub === "issue") {
    if (sub2 === "create") {
      const title = flagValue(args, "--title") ?? "(untitled)";
      const body = flagValue(args, "--body") ?? "";
      const labels = (flagValue(args, "--label") ?? "")
        .split(",")
        .filter(Boolean);
      const issue = createIssue(title, body, labels);
      bridge.broadcast({ kind: "github-updated" });
      return {
        blocks: [
          text(`✓ Created issue #${issue.number}: ${title}`, "success", true),
          text("  View it in the GitHub tab → Issues.", "dim", true),
        ],
      };
    }
    if (sub2 === "list") {
      const issues = loadGitHub().issues.filter((i) => i.state === "open");
      if (issues.length === 0)
        return { blocks: [text("no open issues", "dim", true)] };
      return {
        blocks: issues.map((i) =>
          text(
            `#${i.number}  ${i.title}  [${i.labels.join(",") || "no labels"}]`,
            "normal",
            true,
          ),
        ),
      };
    }
    if (sub2 === "edit") {
      const num = Number(args[2]);
      const assignee = flagValue(args, "--add-assignee");
      const issue = loadGitHub().issues.find((i) => i.number === num);
      if (!issue)
        return {
          blocks: [text(`issue #${args[2] ?? "?"} not found`, "error", true)],
        };
      if (assignee && /copilot/i.test(assignee)) {
        if (isPlatformBusy())
          return {
            blocks: [
              text(
                "A platform agent is already running — wait for it to finish.",
                "error",
                true,
              ),
            ],
          };
        mutateGitHub((s) => {
          const target = s.issues.find((i) => i.number === num);
          if (target && !target.assignees.includes("Copilot"))
            target.assignees.push("Copilot");
        });
        void runCodingAgent(num).catch(() => undefined);
        bridge.broadcast({ kind: "github-updated" });
        return {
          blocks: [
            text(`✓ Assigned Copilot to issue #${num}.`, "success", true),
            text(
              "  The coding agent session is starting — watch the issue in the GitHub tab (live Copilot).",
              "accent",
              true,
            ),
          ],
        };
      }
      return {
        blocks: [
          text(
            "supported here: gh issue edit <num> --add-assignee @copilot",
            "error",
            true,
          ),
        ],
      };
    }
    if (sub2 === "close") {
      const num = Number(args[2]);
      mutateGitHub((s) => {
        const target = s.issues.find((i) => i.number === num);
        if (target) target.state = "closed";
      });
      bridge.broadcast({ kind: "github-updated" });
      return { blocks: [text(`✓ Closed issue #${num}`, "success", true)] };
    }
  }

  if (sub === "pr") {
    const state = loadGitHub();
    if (sub2 === "create") {
      const base = flagValue(args, "--base") ?? "main";
      const head = flagValue(args, "--head") ?? "";
      const title = flagValue(args, "--title") ?? "(untitled)";
      const body = flagValue(args, "--body") ?? "";
      if (!head)
        return {
          blocks: [
            text(
              "usage: gh pr create --base <branch> --head <branch> --title … --body …",
              "error",
              true,
            ),
          ],
        };
      mutateGitHub((s) => {
        if (!s.branches.includes(head)) s.branches.push(head);
      });
      // Lab 18's stack exercise: the studio stages layer 1's model change so
      // the per-layer review in the next step has a real diff to look at.
      const files =
        head === "feature/course-prereqs-model" &&
        fileExists("src/entities/course.ts")
          ? [
              {
                path: "src/entities/course.ts",
                before: readWorkspaceFile("src/entities/course.ts"),
                after:
                  readWorkspaceFile("src/entities/course.ts").replace(
                    "  readonly instructorId: number | null;",
                    "  readonly instructorId: number | null;\n  /** Course ids that must be completed before enrolling. */\n  readonly prerequisiteCourseIds: readonly number[];",
                  ) + "",
              },
            ]
          : [];
      const pr = createPullFromTerminal({ title, body, base, head, files });
      bridge.broadcast({ kind: "github-updated" });
      return {
        blocks: [
          text(
            `✓ Created pull request #${pr} — ${title}  (${head} → ${base})`,
            "success",
            true,
          ),
          ...(base !== "main"
            ? [
                text(
                  `  Stacked: this PR targets branch '${base}', not main — it sits on top of that layer.`,
                  "accent",
                  true,
                ),
              ]
            : []),
          ...(files.length > 0
            ? [
                text(
                  "  The studio staged layer 1's model change as the PR's diff (simulated commit).",
                  "dim",
                  true,
                ),
              ]
            : []),
        ],
      };
    }
    if (sub2 === "list") {
      const open = state.pulls.filter((p) => p.state === "open");
      if (open.length === 0)
        return { blocks: [text("no open pull requests", "dim", true)] };
      return {
        blocks: open.map((p) =>
          text(
            `#${p.number}  ${p.draft ? "[draft] " : ""}${p.title}  (${p.head} → ${p.base})${p.reviews.length > 0 ? "  · reviewed by Copilot" : ""}`,
            "normal",
            true,
          ),
        ),
      };
    }
    if (sub2 === "view") {
      const pr = state.pulls.find((p) => p.number === Number(args[2]));
      if (!pr)
        return {
          blocks: [
            text(`pull request #${args[2] ?? "?"} not found`, "error", true),
          ],
        };
      return {
        blocks: [
          text(
            `#${pr.number} ${pr.title} ${pr.draft ? "(draft)" : ""}`,
            "accent",
            true,
          ),
          text(
            `  ${pr.head} → ${pr.base} · ${pr.state} · labels: ${pr.labels.join(", ") || "none"}`,
            "dim",
            true,
          ),
          text(
            `  files: ${pr.files.map((f) => f.path).join(", ")}`,
            "normal",
            true,
          ),
          text(
            `  reviews: ${pr.reviews.length} · comments: ${pr.comments.length} — full view in the GitHub tab`,
            "dim",
            true,
          ),
        ],
      };
    }
    if (sub2 === "comment") {
      const num = Number(args[2]);
      const body = flagValue(args, "--body") ?? "";
      const pr = state.pulls.find((p) => p.number === num);
      if (!pr)
        return {
          blocks: [
            text(`pull request #${args[2] ?? "?"} not found`, "error", true),
          ],
        };
      if (/@copilot/i.test(body)) {
        if (isPlatformBusy())
          return {
            blocks: [
              text(
                "A platform agent is already running — wait for it to finish.",
                "error",
                true,
              ),
            ],
          };
        void iterateOnPull(num, body).catch(() => undefined);
        return {
          blocks: [
            text(
              `✓ Commented on #${num}. @copilot mentioned — the coding agent is iterating (live Copilot).`,
              "success",
              true,
            ),
            text(
              "  Watch the PR in the GitHub tab for the new commit.",
              "dim",
              true,
            ),
          ],
        };
      }
      mutateGitHub((s) => {
        s.pulls
          .find((p) => p.number === num)
          ?.comments.push({ author: "you", body, at: Date.now() });
      });
      bridge.broadcast({ kind: "github-updated" });
      return { blocks: [text(`✓ Commented on #${num}`, "success", true)] };
    }
    if (sub2 === "ready") {
      const num = Number(args[2]);
      mutateGitHub((s) => {
        const target = s.pulls.find((p) => p.number === num);
        if (target) target.draft = false;
      });
      bridge.broadcast({ kind: "github-updated" });
      return {
        blocks: [text(`✓ Marked #${num} ready for review`, "success", true)],
      };
    }
    if (sub2 === "close") {
      const num = Number(args[2]);
      const deleteBranch = args.includes("--delete-branch");
      mutateGitHub((s) => {
        const target = s.pulls.find((p) => p.number === num);
        if (target) {
          target.state = "closed";
          if (deleteBranch)
            s.branches = s.branches.filter((b) => b !== target.head);
        }
      });
      bridge.broadcast({ kind: "github-updated" });
      return {
        blocks: [
          text(
            `✓ Closed pull request #${num}${deleteBranch ? " and deleted its branch" : ""}`,
            "success",
            true,
          ),
        ],
      };
    }
  }

  return {
    blocks: [
      text(
        "gh (simulated) — supported: issue create|list|edit|close · pr list|view|comment|ready|close · secret set · aw …",
        "dim",
        true,
      ),
    ],
  };
}

function ghAwCommand(args: string[]): TermResult {
  const sub = args[0] ?? "";
  if (sub === "version") {
    return {
      blocks: [
        text(
          "gh-aw v0.37.0 (simulated — matches this workspace's committed lock files)",
          "normal",
          true,
        ),
      ],
    };
  }
  if (sub === "secrets" && args[1] === "set") {
    const name = args[2];
    if (!name)
      return {
        blocks: [
          text("usage: gh aw secrets set NAME --value VALUE", "error", true),
        ],
      };
    mutateGitHub((s) => {
      if (!s.secrets.includes(name)) s.secrets.push(name);
    });
    return { blocks: [text(`✓ Set Actions secret ${name}`, "success", true)] };
  }
  if (sub === "compile") {
    const target = args[1] ?? ".github/workflows/generate-prd.md";
    if (!fileExists(target))
      return {
        blocks: [
          text(`compile: ${target}: no such workflow file`, "error", true),
        ],
      };
    const { data } = parseFrontmatter(readWorkspaceFile(target));
    const lockPath = target.replace(/\.md$/, ".lock.yml");
    writeWorkspaceFile(lockPath, generateLockYml(target, data));
    return {
      blocks: [
        text(`✓ Compiled ${target}`, "success", true),
        text(
          `  → ${lockPath} — the standard Actions YAML that GitHub actually runs`,
          "dim",
          true,
        ),
        text(
          "  Open it in the Files tab: note the branch-filter fence, the read-only agent job, and the pinned actions.",
          "dim",
          true,
        ),
      ],
    };
  }
  return {
    blocks: [
      text(
        "gh aw (simulated) — supported: version, compile [file], secrets set NAME",
        "dim",
        true,
      ),
    ],
  };
}

function generateLockYml(
  sourcePath: string,
  frontmatter: Record<string, string>,
): string {
  const name = sourcePath.split("/").pop()?.replace(/\.md$/, "") ?? "workflow";
  const title = name
    .replace(/-/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
  return `# This file was automatically generated by gh-aw (simulated by Lab Studio).
# Source: ${sourcePath} — edit the .md, recompile, commit both files.
name: "${title}"
on:
  create:

permissions: {}

jobs:
  pre_activation:
    if: startsWith(github.ref, 'refs/heads/feature/') || startsWith(github.ref, 'refs/heads/story/')
    runs-on: ubuntu-slim
    steps:
      - name: Evaluate activation filters
        run: echo "branch filter matched"

  activation:
    needs: pre_activation
    runs-on: ubuntu-slim
    steps:
      - name: Check daily AI credits
        run: echo "credits OK"

  agent:
    needs: activation
    runs-on: ubuntu-latest
    permissions:
      contents: read
      issues: read
    steps:
      - name: Setup Scripts
        uses: github/gh-aw-actions/setup@6aab9e5b5c91c615506061f09bedd81a23babe3c # v0.86.2
      - name: Checkout repository
        uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
      - name: Run Copilot agent with the markdown instructions
        run: gh-aw-agent --instructions ${sourcePath}
        env:
          COPILOT_GITHUB_TOKEN: \${{ secrets.COPILOT_GITHUB_TOKEN }}

  safe_outputs:
    needs: [activation, agent]
    runs-on: ubuntu-slim
    permissions:
      contents: write
      issues: write
      pull-requests: write
    steps:
      - name: Create pull request from agent output
        run: gh-aw-safe-outputs create-pull-request
`;
}

// ------------------------------------------------ org allowlist policy (lab 11/16)

/** Policy decisions the learner has run — the lab16 verify reads these. */
export const policyChecks: { source: string; allowed: boolean; at: number }[] =
  [];

function globMatches(pattern: string, source: string): boolean {
  // Segment wildcard: contoso-internal/* matches contoso-internal/anything.
  const re = new RegExp(
    "^" +
      pattern
        .split("*")
        .map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
        .join("[^/]*") +
      "$",
  );
  return re.test(source);
}

function policyCommand(args: string[]): TermResult {
  const [sub, source] = args;
  if (sub !== "check" || !source) {
    return {
      blocks: [
        text(
          "usage: policy check <owner/repo>  — evaluates my-plugin/org-policy.yaml",
          "error",
        ),
      ],
    };
  }
  const policyPath = fileExists("my-plugin/org-policy.yaml")
    ? "my-plugin/org-policy.yaml"
    : fileExists("org-policy.yaml")
      ? "org-policy.yaml"
      : null;
  if (!policyPath) {
    return {
      blocks: [
        text(
          "No policy file found — create my-plugin/org-policy.yaml first.",
          "error",
        ),
      ],
    };
  }
  const policy = readWorkspaceFile(policyPath);
  const defaultDeny = /default_action:\s*deny/.test(policy);
  const allowlist = [
    ...policy.matchAll(/-\s*source:\s*["']?([^"'\n]+?)["']?\s*$/gm),
  ].map((m) => (m[1] ?? "").trim());
  const matched = allowlist.find((entry) => globMatches(entry, source));
  const allowed = matched !== undefined ? true : !defaultDeny;
  policyChecks.push({ source, allowed, at: Date.now() });
  return {
    blocks: [
      text(
        `policy: ${policyPath}  (default_action: ${defaultDeny ? "deny" : "allow"})`,
        "dim",
      ),
      text(
        allowed
          ? `✓ ${source} → allowed: true${matched ? `  (matched "${matched}")` : ""}`
          : `✗ ${source} → allowed: false  (no allowlist entry matched)`,
        allowed ? "success" : "error",
      ),
      text(
        "Local decision simulation — central enforcement is managed-settings.json (Lab 16).",
        "dim",
      ),
    ],
  };
}

function createPullFromTerminal(input: {
  title: string;
  body: string;
  base: string;
  head: string;
  files: { path: string; before: string | null; after: string | null }[];
}): number {
  return mutateGitHub((s) => {
    const number = ++s.counters.pull;
    s.pulls.push({
      number,
      title: input.title,
      body: input.body,
      state: "open",
      draft: false,
      head: input.head,
      base: input.base,
      labels: [],
      reviewers: [],
      files: input.files,
      commits: [{ message: input.title, at: Date.now() }],
      comments: [],
      reviews: [],
    });
    return number;
  });
}

// ---------------------------------------------------- simulated vally CLI (lab 27)
//
// `vally` is simulated, but nothing it prints is canned: `lint` reads the learner's
// eval.yaml, and `eval` / `grade` execute the learner's OWN grader module in a
// bounded VM against trajectories built from the stimuli the learner wrote, so a
// broken grader fails here the way it would fail in a real run. Every block goes
// through `vtext`, which sets `sim: true`, so the terminal badges all of it as
// SIMULATED. Output shapes follow what the real CLI printed when the lab was
// written (the lint diagnostic layout, `Score: 100.0% | PASSED (threshold:
// 100.0%)`, `Saved  <dir>`); only the diagnostic codes the real linter has are used.

const VALLY_VERSION = "0.21.0";
const VALLY_DEFAULT_SPEC = "evals/hermetic/reviewer-routing/eval.yaml";
const VALLY_GRADER_FILE = ".github/evals/graders/tool-calls-issued.mjs";
const VALLY_RUN_DIR = "vally-results/2026-11-24T15-00-00Z";
const VALLY_RESULTS_FILE = `${VALLY_RUN_DIR}/results.jsonl`;
const VALLY_GRADER_TIMEOUT_MS = 2000;
const VALLY_USAGE =
  "vally (simulated) — supported: --version, lint [-e <eval.yaml>] [--strict], eval (--suite <name> | -e <eval.yaml>), grade -e <eval.yaml> [--workspace <dir>] [< results.jsonl]";
/** The only keys a `program` grader's `config` accepts. */
const PROGRAM_GRADER_CONFIG_KEYS = [
  "program",
  "args",
  "shell",
  "sub_path",
  "timeout",
  "env",
];
/** Names Vally reserves for itself in a program grader's environment. */
const RESERVED_GRADER_ENV = [
  "EVALUATE_WORKSPACE",
  "EVALUATE_GRADER_INPUT",
  "EVALUATE_ASSETS",
  "EVALUATE_ARTIFACT_DIR",
  "EVALUATE_ARTIFACT_DIR_STRICT",
];
const ISSUED_CONFIG_LIST_KEYS = [
  "requiredTools",
  "forbiddenTools",
  "requiredAgents",
  "forbiddenAgents",
  "requiredSkills",
  "forbiddenSkills",
];

/** A simulated block: the only way `vally` builds output, so `sim` is never forgotten. */
const vtext = (t: string, tone?: TermBlock["tone"]): TermBlock =>
  text(t, tone, true);
const vresult = (...blocks: TermBlock[]): TermResult => ({ blocks });
const vlines = (
  lines: string[],
  tone?: TermBlock["tone"],
): TermBlock[] => lines.map((l) => vtext(l, tone));

// ---- the learner's grader, run in a bounded VM

export interface IssuedGradeCase {
  trajectory: unknown;
  config: unknown;
}

/** A grader's return value reduced to plain data, so nothing from the VM realm escapes. */
export interface IssuedGrade {
  name: string | null;
  kind: string | null;
  passed: boolean | null;
  score: number | null;
  evidence: string | null;
}

export type IssuedGraderRun =
  | { ok: true; grades: IssuedGrade[] }
  | { ok: false; timedOut: boolean; message: string };

/**
 * Run the learner's `gradeIssuedToolCalls(trajectory, config)` once per case inside
 * `runInNewContext`, with no host globals and a hard timeout, after stripping `export `
 * from its function declarations. One VM run, so one timeout budget covers every case.
 * `microtaskMode: "afterEvaluate"` makes the timeout cover promise callbacks the grader
 * queued too, so a loop inside `Promise.resolve().then(...)` cannot outlive it.
 */
export function runIssuedGraderCases(
  code: string,
  cases: IssuedGradeCase[],
  timeoutMs: number = VALLY_GRADER_TIMEOUT_MS,
): IssuedGraderRun {
  const runnable = `(function () {
${code.replace(/\bexport\s+function\s+/g, "function ")}
function __norm(r) {
  if (r === null || typeof r !== "object") {
    return { name: null, kind: null, passed: null, score: null, evidence: null };
  }
  return {
    name: typeof r.name === "string" ? r.name : null,
    kind: typeof r.kind === "string" ? r.kind : null,
    passed: typeof r.passed === "boolean" ? r.passed : null,
    score: typeof r.score === "number" && isFinite(r.score) ? r.score : null,
    evidence: typeof r.evidence === "string" ? r.evidence : null,
  };
}
const __cases = ${JSON.stringify(cases)};
return JSON.stringify(__cases.map(function (c) {
  return __norm(gradeIssuedToolCalls(c.trajectory, c.config));
}));
})()`;
  try {
    const out = runInNewContext(runnable, Object.create(null), {
      timeout: timeoutMs,
      microtaskMode: "afterEvaluate",
    });
    return { ok: true, grades: JSON.parse(String(out)) as IssuedGrade[] };
  } catch (err) {
    const errCode = (err as { code?: string } | null)?.code;
    const message = err instanceof Error ? err.message : String(err);
    const timedOut =
      errCode === "ERR_SCRIPT_EXECUTION_TIMEOUT" ||
      /Script execution timed out/i.test(message);
    return { ok: false, timedOut, message };
  }
}

/** A grader result is usable only when it has the shape Vally requires. */
function validGrade(
  g: IssuedGrade | undefined,
): g is IssuedGrade & {
  passed: boolean;
  score: number;
  evidence: string;
} {
  return (
    g !== undefined &&
    g.kind === "code" &&
    typeof g.passed === "boolean" &&
    typeof g.score === "number" &&
    g.score >= 0 &&
    g.score <= 1 &&
    typeof g.evidence === "string"
  );
}

// ---- reading the learner's YAML (indentation-aware, no YAML library)

const indentOf = (line: string): number => line.length - line.trimStart().length;
const isBlank = (line: string): boolean =>
  line.trim() === "" || line.trim().startsWith("#");

/** The lines nested under the first line matching `header`, or undefined when absent. */
function childLines(lines: string[], header: RegExp): string[] | undefined {
  const at = lines.findIndex((l) => header.test(l));
  if (at === -1) return undefined;
  const base = indentOf(lines[at] ?? "");
  const out: string[] = [];
  for (const line of lines.slice(at + 1)) {
    if (isBlank(line)) {
      out.push(line);
      continue;
    }
    if (indentOf(line) <= base) break;
    out.push(line);
  }
  return out;
}

/** The body under a top-level `key:`; stops at the next top-level key. */
function topLevelBlock(yaml: string, key: string): string[] | undefined {
  const lines = yaml.replace(/\r\n/g, "\n").split("\n");
  const at = lines.findIndex((l) => new RegExp(`^${key}:\\s*(?:#.*)?$`).test(l));
  if (at === -1) return undefined;
  const out: string[] = [];
  for (const line of lines.slice(at + 1)) {
    if (!isBlank(line) && indentOf(line) === 0) break;
    out.push(line);
  }
  return out;
}

/** Split nested lines into list items at the indent of the first `- ` entry. */
function listItems(lines: string[]): string[][] {
  const first = lines.find((l) => /^\s*-\s/.test(l));
  if (first === undefined) return [];
  const itemStart = new RegExp(`^ {${indentOf(first)}}-\\s`);
  const items: string[][] = [];
  let current: string[] | undefined;
  for (const line of lines) {
    if (itemStart.test(line)) {
      current = [line];
      items.push(current);
    } else if (current) {
      current.push(line);
    }
  }
  return items;
}

/** The keys directly under a block of nested lines (the block's own indent level). */
function mapKeys(lines: string[]): string[] {
  const first = lines.find((l) => !isBlank(l));
  if (first === undefined) return [];
  const level = indentOf(first);
  const keys: string[] = [];
  for (const line of lines) {
    if (isBlank(line) || indentOf(line) !== level) continue;
    const key = /^\s*-?\s*([A-Za-z_][\w.-]*)\s*:/.exec(line)?.[1];
    if (key) keys.push(key);
  }
  return keys;
}

const scalarOf = (text: string, key: string): string | undefined =>
  new RegExp(`\\b${key}:\\s*["']?([^\\s"'#]+)`).exec(text)?.[1];

export interface VallyGrader {
  name: string;
  type: string;
  script: string | undefined;
  config: Record<string, unknown>;
  invalidConfigJson: string | undefined;
  unknownConfigKeys: string[];
  reservedEnvKeys: string[];
}

export interface VallyStimulus {
  name: string;
  /** The stimulus's own `tags:`; a suite `filter` matches against these. */
  tags: Record<string, string>;
  graders: VallyGrader[];
  /** The stimulus's raw YAML, for checks that need a setting anywhere inside it. */
  text: string;
}

export interface VallyEval {
  path: string;
  name: string;
  threshold: number;
  thresholdRaw: string | undefined;
  weights: Record<string, number>;
  stimuli: VallyStimulus[];
  /** Every `name:` of a stimulus, in order, so duplicates can be reported by index. */
  stimulusNames: string[];
  maxTurns: { index: number; raw: string }[];
}

/** The per-stimulus checks config: from ISSUED_CALL_CONFIG JSON, else inline lists. */
function parseIssuedConfig(graderText: string): {
  config: Record<string, unknown>;
  invalidConfigJson: string | undefined;
} {
  const hasIssuedKey = /\bISSUED_CALL_CONFIG\s*:/.test(graderText);
  const single = /ISSUED_CALL_CONFIG:\s*'((?:[^']|'')*)'/.exec(graderText)?.[1];
  const double = /ISSUED_CALL_CONFIG:\s*"((?:[^"\\]|\\.)*)"/.exec(graderText)?.[1];
  if (hasIssuedKey) {
    let raw: string | undefined;
    if (single !== undefined) raw = single.replace(/''/g, "'");
    else if (double !== undefined) {
      try {
        raw = JSON.parse(`"${double}"`) as string;
      } catch (err) {
        return {
          config: {},
          invalidConfigJson: err instanceof Error ? err.message : String(err),
        };
      }
    } else {
      return {
        config: {},
        invalidConfigJson: "ISSUED_CALL_CONFIG must be a quoted JSON string",
      };
    }
    try {
      const parsed: unknown = JSON.parse(raw);
      if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) {
        return { config: parsed as Record<string, unknown>, invalidConfigJson: undefined };
      }
      return { config: {}, invalidConfigJson: "ISSUED_CALL_CONFIG must be a JSON object" };
    } catch (err) {
      return {
        config: {},
        invalidConfigJson: err instanceof Error ? err.message : String(err),
      };
    }
  }
  const out: Record<string, unknown> = {};
  for (const key of [
    ...ISSUED_CONFIG_LIST_KEYS,
    "requiredArgSubstrings",
    "forbiddenArgSubstrings",
  ]) {
    const list = new RegExp(`"?${key}"?\\s*:\\s*(\\[[^\\]]*\\])`).exec(
      graderText,
    )?.[1];
    if (list === undefined) continue;
    try {
      out[key] = JSON.parse(list);
    } catch {
      // ignore a list that is not JSON-shaped
    }
  }
  return { config: out, invalidConfigJson: undefined };
}

function parseGrader(item: string[]): VallyGrader {
  const text = item.join("\n");
  const configLines = childLines(item, /^\s*(?:-\s+)?config:\s*$/) ?? [];
  const envLines = childLines(configLines, /^\s*env:\s*$/) ?? [];
  const issued = parseIssuedConfig(text);
  return {
    name: scalarOf(text, "name") ?? "(unnamed)",
    type: scalarOf(text, "type") ?? "",
    script: /\.vally-grading\/graders\/([\w.-]+)/.exec(text)?.[1],
    config: issued.config,
    invalidConfigJson: issued.invalidConfigJson,
    unknownConfigKeys: mapKeys(configLines).filter(
      (k) => !PROGRAM_GRADER_CONFIG_KEYS.includes(k),
    ),
    reservedEnvKeys: mapKeys(envLines).filter((k) =>
      RESERVED_GRADER_ENV.includes(k.toUpperCase()),
    ),
  };
}

/** Read a Vally eval spec's stimuli, graders and scoring from its YAML text. */
export function parseVallyEval(path: string, yaml: string): VallyEval {
  const lines = yaml.replace(/\r\n/g, "\n").split("\n");
  const stimulusItems = listItems(topLevelBlock(yaml, "stimuli") ?? []);
  const scoring = topLevelBlock(yaml, "scoring") ?? [];
  const thresholdRaw = /^\s*threshold:\s*([^\s#]+)/m.exec(scoring.join("\n"))?.[1];
  const weights: Record<string, number> = {};
  for (const line of childLines(scoring, /^\s*weights:\s*$/) ?? []) {
    const m = /^\s*([A-Za-z_][\w-]*)\s*:\s*([^\s#]+)/.exec(line);
    if (m?.[1] !== undefined && m[2] !== undefined) weights[m[1]] = Number(m[2]);
  }
  const stimuli = stimulusItems.map((item): VallyStimulus => {
    const graderLines = childLines(item, /^\s*graders:\s*$/) ?? [];
    const tags: Record<string, string> = {};
    for (const line of childLines(item, /^\s*tags:\s*$/) ?? []) {
      const m = /^\s*([A-Za-z_][\w-]*)\s*:\s*["']?([^"'#\s]+)/.exec(line);
      if (m?.[1] !== undefined && m[2] !== undefined) tags[m[1]] = m[2];
    }
    return {
      name: scalarOf(item.join("\n"), "name") ?? "(unnamed)",
      tags,
      graders: listItems(graderLines).map(parseGrader),
      text: item.join("\n"),
    };
  });
  const maxTurns: { index: number; raw: string }[] = [];
  stimulusItems.forEach((item, index) => {
    const raw = /^\s*max_turns:\s*([^\s#]+)/m.exec(item.join("\n"))?.[1];
    if (raw !== undefined) maxTurns.push({ index, raw });
  });
  return {
    path,
    name: scalarOf(lines.join("\n"), "name") ?? path,
    threshold: thresholdRaw !== undefined ? Number(thresholdRaw) : 1,
    thresholdRaw,
    weights,
    stimuli,
    stimulusNames: stimuli.map((s) => s.name),
    maxTurns,
  };
}

const pct1 = (n: number): string => `${(n * 100).toFixed(1)}%`;
/** `100%`, `0%`, `33.3%`: the compact form the run summary uses. */
const pctCompact = (n: number): string => {
  const p = n * 100;
  return Number.isInteger(p) ? `${p}%` : `${p.toFixed(1)}%`;
};

// ---- vally lint

interface LintDiagnostic {
  code: string;
  message: string;
  at: string;
}

function lintDiagnostics(spec: VallyEval, modelParam: string): LintDiagnostic[] {
  const out: LintDiagnostic[] = [];
  const seen = new Map<string, number>();
  spec.stimulusNames.forEach((name, index) => {
    if (seen.has(name)) {
      out.push({
        code: "eval-load-error",
        message: `${spec.path.split("/").pop() ?? spec.path}: stimuli[${index}]: duplicate name "${name}" (combination: MODEL=${modelParam})`,
        at: spec.path,
      });
    } else {
      seen.set(name, index);
    }
  });
  spec.stimuli.forEach((stimulus, si) => {
    stimulus.graders.forEach((grader, gi) => {
      if (grader.type !== "program") return;
      for (const key of grader.unknownConfigKeys) {
        out.push({
          code: "invalid-grader-config",
          message: `${grader.name}: Unrecognized config field '${key}'`,
          at: `stimuli[${si}].graders[${gi}].config.${key}`,
        });
      }
      if (grader.reservedEnvKeys.length > 0) {
        out.push({
          code: "invalid-grader-config",
          message: `${grader.name}: 'env' cannot set reserved variable(s): ${grader.reservedEnvKeys.join(", ")}`,
          at: `stimuli[${si}].graders[${gi}].config.env`,
        });
      }
      if (grader.invalidConfigJson !== undefined) {
        out.push({
          code: "invalid-grader-config",
          message: `${grader.name}: ISSUED_CALL_CONFIG is not valid JSON (${grader.invalidConfigJson})`,
          at: `stimuli[${si}].graders[${gi}].config.env.ISSUED_CALL_CONFIG`,
        });
      }
    });
  });
  for (const { index, raw } of spec.maxTurns) {
    const n = Number(raw);
    if (!Number.isFinite(n) || n <= 0) {
      out.push({
        code: "invalid-constraint-value",
        message: `max_turns must be a finite positive number, got ${JSON.stringify(raw)}`,
        at: `stimuli[${index}].constraints.max_turns`,
      });
    }
  }
  if (spec.thresholdRaw !== undefined) {
    const t = Number(spec.thresholdRaw);
    if (!Number.isFinite(t) || t < 0 || t > 1) {
      out.push({
        code: "scoring-threshold-range",
        message: `scoring.threshold must be between 0 and 1 (got ${spec.thresholdRaw})`,
        at: "scoring.threshold",
      });
    }
  }
  const weightValues = Object.values(spec.weights);
  if (weightValues.length > 0) {
    const sum = Math.round(weightValues.reduce((a, b) => a + b, 0) * 100) / 100;
    if (!Number.isFinite(sum) || Math.abs(Math.round(sum * 100) - 100) > 1) {
      out.push({
        code: "scoring-weight-sum",
        message: `scoring.weights must sum to 1.0 (got ${Number.isFinite(sum) ? sum.toFixed(2) : "NaN"})`,
        at: "scoring.weights",
      });
    }
  }
  return out;
}

function modelParamOf(): string {
  if (!fileExists(".vally.yaml")) return "gpt-6-luna";
  const params = topLevelBlock(readWorkspaceFile(".vally.yaml"), "params") ?? [];
  return scalarOf(params.join("\n"), "MODEL") ?? "gpt-6-luna";
}

function vallyLint(args: string[]): TermResult {
  const specPath =
    flagValue(args, "-e", "--eval-spec") ??
    args.find((a) => !a.startsWith("-")) ??
    VALLY_DEFAULT_SPEC;
  if (!fileExists(specPath)) {
    return vresult(
      vtext(`Error: --eval-spec path does not exist: ${specPath}`, "error"),
    );
  }
  const spec = parseVallyEval(specPath, readWorkspaceFile(specPath));
  const diagnostics = lintDiagnostics(spec, modelParamOf());
  if (diagnostics.length === 0) {
    return vresult(vtext(`✔ ${specPath} is valid`, "success"));
  }
  const blocks: TermBlock[] = [vtext(`Eval: ${specPath}`, "accent")];
  for (const d of diagnostics) {
    blocks.push(vtext(`✘ error [${d.code}] ${d.message}`, "error"));
    blocks.push(vtext(`  at ${d.at}`, "dim"));
  }
  blocks.push(vtext(""), vtext(`  ${diagnostics.length} error(s)`, "error"));
  return vresult(...blocks);
}

// ---- trajectories the simulated agent "produces"

/**
 * The simulated agent behaves ideally: it does exactly what the stimulus's required
 * checks ask for and nothing the forbidden checks list. So a stimulus passes if and
 * only if the learner's grader judges that ideal trajectory correctly, which makes the
 * grader the thing under test. A stimulus with no required checks gets one harmless read.
 */
function buildTrajectory(
  stimulus: VallyStimulus,
  config: Record<string, unknown>,
  model: string,
  evalName: string,
): unknown {
  const events: unknown[] = [];
  let n = 0;
  const stamp = (): string =>
    new Date(Date.parse("2026-11-24T15:00:00.000Z") + ++n * 100).toISOString();
  const list = (key: string): string[] =>
    Array.isArray(config[key])
      ? (config[key] as unknown[]).filter((v): v is string => typeof v === "string")
      : [];
  const argRules = (key: string): { toolName: string; substring: string }[] =>
    Array.isArray(config[key])
      ? (config[key] as unknown[]).filter(
          (v): v is { toolName: string; substring: string } =>
            v !== null &&
            typeof v === "object" &&
            typeof (v as { toolName?: unknown }).toolName === "string" &&
            typeof (v as { substring?: unknown }).substring === "string",
        )
      : [];
  const skills = list("requiredSkills");
  for (const agent of list("requiredAgents")) {
    events.push({
      type: "tool_call",
      timestamp: stamp(),
      data: {
        toolName: "dispatch_agent",
        toolCallId: `tc-sim-${n}`,
        launchedAgentIds: [agent],
        arguments: { agent },
      },
    });
  }
  for (const toolName of list("requiredTools")) {
    events.push({
      type: "tool_call",
      timestamp: stamp(),
      data: { toolName, toolCallId: `tc-sim-${n}`, arguments: {} },
    });
  }
  for (const rule of argRules("requiredArgSubstrings")) {
    events.push({
      type: "tool_call",
      timestamp: stamp(),
      data: {
        toolName: rule.toolName,
        toolCallId: `tc-sim-${n}`,
        arguments: { value: rule.substring },
      },
    });
  }
  for (const name of skills) {
    events.push({
      type: "skill_activation",
      timestamp: stamp(),
      data: { name, path: `.github/skills/${name}/SKILL.md` },
    });
  }
  if (events.length === 0) {
    events.push({
      type: "tool_call",
      timestamp: stamp(),
      data: {
        toolName: "view",
        toolCallId: `tc-sim-${n}`,
        arguments: { path: "src/entities/course.ts" },
      },
    });
  }
  return {
    id: `trajectory-${stimulus.name}`,
    stimulus: { name: stimulus.name, prompt: "(simulated)" },
    events,
    metrics: { turns: 1, toolCalls: events.length },
    output: "(simulated agent output)",
    workDir: ".",
    metadata: {
      model,
      executor: "simulated",
      skillsLoaded: skills,
      evalName,
      startedAt: "2026-11-24T15:00:00.000Z",
      completedAt: stamp(),
      sessionID: "session-sim-001",
    },
  };
}

// ---- running graders over (eval, stimulus) pairs

interface GradedStimulus {
  evalName: string;
  stimulus: string;
  threshold: number;
  score: number;
  passed: boolean;
  graders: { name: string; passed: boolean; evidence: string }[];
  trajectory: unknown;
}

const UNSUPPORTED_GRADER =
  "simulated vally runs only program graders that stage tool-calls-issued; this grader was not run";

/** The one grader the simulator can run: a program that stages the learner's `tool-calls-issued.mjs`. */
const stagesIssuedGrader = (grader: VallyGrader): boolean =>
  grader.type === "program" && grader.script === "tool-calls-issued.mjs";

type GradeOutcome =
  | { ok: true; graded: GradedStimulus[] }
  | { ok: false; blocks: TermBlock[] };

/** Run every grader of every given stimulus against the supplied trajectory. */
function gradeStimuli(
  spec: VallyEval,
  items: { stimulus: VallyStimulus; trajectory: unknown }[],
  graderCode: string,
): GradeOutcome {
  const cases: IssuedGradeCase[] = [];
  const slots: { item: number; grader: number }[] = [];
  items.forEach(({ stimulus, trajectory }, ii) => {
    stimulus.graders.forEach((grader, gi) => {
      // A config that is not valid JSON never reaches the learner's grader: real Vally's program
      // throws on `JSON.parse` first, so running it with `{}` would grade a spec Vally would fail.
      if (stagesIssuedGrader(grader) && grader.invalidConfigJson === undefined) {
        cases.push({ trajectory, config: grader.config });
        slots.push({ item: ii, grader: gi });
      }
    });
  });
  const run = runIssuedGraderCases(graderCode, cases);
  if (!run.ok) {
    return {
      ok: false,
      blocks: [
        vtext(
          run.timedOut
            ? `Error: grader timed out after ${VALLY_GRADER_TIMEOUT_MS}ms — check ${VALLY_GRADER_FILE} for a non-terminating loop.`
            : `Error: grader failed to run: ${run.message}`,
          "error",
        ),
      ],
    };
  }
  const graded = items.map(({ stimulus, trajectory }, ii): GradedStimulus => {
    const results = stimulus.graders.map((grader, gi) => {
      const slot = slots.findIndex((s) => s.item === ii && s.grader === gi);
      if (slot === -1) {
        const badConfig = stagesIssuedGrader(grader) ? grader.invalidConfigJson : undefined;
        return {
          name: grader.name,
          passed: false,
          score: 0,
          evidence:
            badConfig === undefined
              ? UNSUPPORTED_GRADER
              : `Grader exited with exit code 1 (ISSUED_CALL_CONFIG is not valid JSON: ${badConfig})`,
        };
      }
      const g = run.grades[slot];
      if (!validGrade(g)) {
        return {
          name: grader.name,
          passed: false,
          score: 0,
          evidence:
            'grader returned an invalid result: expected { name, kind: "code", passed, score, evidence } with 0 <= score <= 1',
        };
      }
      return { name: grader.name, passed: g.passed, score: g.score, evidence: g.evidence };
    });
    const score =
      results.length === 0
        ? 0
        : results.reduce((sum, r) => sum + r.score, 0) / results.length;
    return {
      evalName: spec.name,
      stimulus: stimulus.name,
      threshold: spec.threshold,
      score,
      passed: results.length > 0 && results.every((r) => r.passed) && score >= spec.threshold,
      graders: results.map(({ name, passed, evidence }) => ({ name, passed, evidence })),
      trajectory,
    };
  });
  return { ok: true, graded };
}

// ---- vally eval

/** Expand an eval glob of the form `<dir>/<any folder>/<file>`, or an exact path, against the workspace. */
function expandEvalGlob(pattern: string): string[] {
  if (!pattern.includes("*")) return fileExists(pattern) ? [pattern] : [];
  const m = /^(.*?)\/\*\/(.+)$/.exec(pattern);
  if (!m || m[1] === undefined || m[2] === undefined) return [];
  try {
    return readdirSync(safePath(m[1]), { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => `${m[1]}/${e.name}/${m[2]}`)
      .filter((p) => fileExists(p))
      .sort();
  } catch {
    return [];
  }
}

interface VallySuite {
  evals: string[];
  filter: Record<string, string>;
}

function readSuite(name: string): VallySuite | string {
  const suites = topLevelBlock(readWorkspaceFile(".vally.yaml"), "suites");
  if (!suites) return "no `suites:` section in .vally.yaml";
  const names = mapKeys(suites);
  const body = childLines(suites, new RegExp(`^\\s*${name}:\\s*$`));
  if (!body) {
    return `unknown suite '${name}' (available: ${names.join(", ") || "none"})`;
  }
  const evals = (childLines(body, /^\s*evals:\s*$/) ?? [])
    .map((l) => /^\s*-\s*["']?([^"'#\s]+)/.exec(l)?.[1])
    .filter((v): v is string => v !== undefined);
  const filter: Record<string, string> = {};
  for (const line of childLines(body, /^\s*filter:\s*$/) ?? []) {
    const m = /^\s*([A-Za-z_][\w-]*)\s*:\s*["']?([^"'#\s]+)/.exec(line);
    if (m?.[1] !== undefined && m[2] !== undefined) filter[m[1]] = m[2];
  }
  return { evals, filter };
}

function vallyEval(args: string[]): TermResult {
  const suiteName = flagValue(args, "--suite");
  const specFlag = flagValue(args, "-e", "--eval-spec");
  if (suiteName !== undefined && specFlag !== undefined) {
    return vresult(
      vtext("Error: --suite cannot be combined with --eval-spec", "error"),
    );
  }
  if (args.includes("--suite") && suiteName === undefined) {
    return vresult(vtext("Error: --suite needs a suite name", "error"));
  }
  if (!fileExists(".vally.yaml")) {
    return vresult(
      vtext("Error: .vally.yaml not found — create it from the step card first.", "error"),
    );
  }
  if (!fileExists(VALLY_GRADER_FILE)) {
    return vresult(
      vtext(
        `Error: ${VALLY_GRADER_FILE} not found — create the grader from the first step first.`,
        "error",
      ),
    );
  }

  let specPaths: string[];
  let filter: Record<string, string> = {};
  if (suiteName !== undefined) {
    const suite = readSuite(suiteName);
    if (typeof suite === "string") return vresult(vtext(`Error: ${suite}`, "error"));
    specPaths = suite.evals.flatMap(expandEvalGlob);
    filter = suite.filter;
    if (specPaths.length === 0) {
      return vresult(
        vtext(`Error: suite '${suiteName}' matched no eval files`, "error"),
      );
    }
  } else {
    specPaths = [specFlag ?? VALLY_DEFAULT_SPEC];
    if (!fileExists(specPaths[0] ?? "")) {
      return vresult(
        vtext(`Error: --eval-spec path does not exist: ${specPaths[0] ?? ""}`, "error"),
      );
    }
  }

  const model = modelParamOf();
  const graderCode = readWorkspaceFile(VALLY_GRADER_FILE);
  const specs = specPaths.map((p) => parseVallyEval(p, readWorkspaceFile(p)));
  const blocks: TermBlock[] = [];
  const records: unknown[] = [];
  const perEval: { spec: VallyEval; graded: GradedStimulus[] }[] = [];
  let loaded = 0;

  for (const spec of specs) {
    const selected = spec.stimuli.filter((s) =>
      Object.entries(filter).every(([key, value]) => s.tags[key] === value),
    );
    loaded += spec.stimuli.length;
    if (selected.length === 0) continue;
    const items = selected.map((stimulus) => ({
      stimulus,
      trajectory: buildTrajectory(
        stimulus,
        stimulus.graders[0]?.config ?? {},
        model,
        spec.name,
      ),
    }));
    const outcome = gradeStimuli(spec, items, graderCode);
    if (!outcome.ok) return vresult(...outcome.blocks);
    perEval.push({ spec, graded: outcome.graded });
    if (selected.length < spec.stimuli.length) {
      blocks.push(
        vtext(
          `  WARN ${spec.name} · stimuli-filtered  Running ${selected.length} of ${spec.stimuli.length} stimuli (${spec.stimuli.length - selected.length} filtered by tags)`,
          "dim",
        ),
      );
    }
  }
  if (perEval.length === 0) {
    return vresult(vtext("Error: no stimuli matched the suite filter", "error"));
  }

  const ran = perEval.reduce((n, e) => n + e.graded.length, 0);
  blocks.unshift(
    vtext(
      perEval.length === 1 && specs.length === 1
        ? `Loaded ${ran} stimul${ran === 1 ? "us" : "i"} from ${perEval[0]?.spec.name ?? ""}`
        : `Loaded ${loaded} stimuli from ${specs.length} evals`,
      "dim",
    ),
  );
  const failedEvals: typeof perEval = [];
  for (const { spec, graded } of perEval) {
    const failures = graded.filter((g) => !g.passed);
    if (failures.length > 0) failedEvals.push({ spec, graded });
    if (failures.length > 0) blocks.push(vtext(""), vtext(spec.name, "accent"));
    for (const g of failures) {
      const failedGraders = g.graders.filter((x) => !x.passed);
      blocks.push(
        vtext(
          `  FAIL  ${g.stimulus} · ${g.graders.length - failedGraders.length}/${g.graders.length} graders · 0.0s`,
          "error",
        ),
      );
      for (const x of failedGraders) {
        blocks.push(vtext(`   ✘ ${x.name}  ${x.evidence}`, "error"));
      }
      blocks.push(
        vtext(`   · score ${pct1(g.score)} < threshold ${pct1(g.threshold)} · trial 1`, "dim"),
        vtext(`   score: ${pct1(g.score)} · threshold: ${pct1(g.threshold)}`, "dim"),
      );
    }
    for (const g of graded) {
      records.push({
        type: "trial-result",
        runId: "run-lab27-sim-001",
        evalName: spec.name,
        evalFilePath: spec.path,
        variant: "main",
        stimulus: g.stimulus,
        status: "success",
        passed: g.passed,
        score: g.score,
        graderResult: g.graders,
        trajectory: g.trajectory,
      });
    }
  }
  blocks.push(vtext(""), vtext("─".repeat(56), "dim"), vtext(""));
  blocks.push(
    vtext(
      failedEvals.length > 0
        ? `Summary   ${failedEvals.length} failed · ${perEval.length} evals`
        : "Summary",
      failedEvals.length > 0 ? "error" : "accent",
    ),
  );
  for (const { spec, graded } of perEval) {
    const passedCount = graded.filter((g) => g.passed).length;
    const mean = graded.reduce((s, g) => s + g.score, 0) / graded.length;
    const ok = passedCount === graded.length;
    blocks.push(
      vtext(
        `  ${spec.name}  ${ok ? "✓" : "✘"} ${passedCount}/${graded.length} (score ${pctCompact(mean)} ${ok ? "≥" : "<"} ${pctCompact(spec.threshold)})`,
        ok ? "success" : "error",
      ),
    );
  }
  const allPassed = failedEvals.length === 0;
  records.push({
    type: "run-summary",
    runId: "run-lab27-sim-001",
    passed: allPassed,
    total: ran,
    failed: perEval.reduce(
      (n, e) => n + e.graded.filter((g) => !g.passed).length,
      0,
    ),
  });
  writeWorkspaceFile(
    VALLY_RESULTS_FILE,
    `${records.map((r) => JSON.stringify(r)).join("\n")}\n`,
  );
  blocks.push(vtext(""), vtext(`Saved  ./${VALLY_RUN_DIR}/`, "dim"));
  return vresult(...blocks);
}

// ---- vally grade

function vallyGrade(args: string[]): TermResult {
  const specPath = flagValue(args, "-e", "--eval-spec") ?? VALLY_DEFAULT_SPEC;
  const lt = args.indexOf("<");
  const redirected =
    lt !== -1
      ? args[lt + 1]
      : args.find((a) => a.startsWith("<") && a.length > 1)?.slice(1);
  const resultsPath = redirected ?? VALLY_RESULTS_FILE;

  if (!fileExists(specPath)) {
    return vresult(
      vtext(`Error: --eval-spec path does not exist: ${specPath}`, "error"),
    );
  }
  if (!fileExists(VALLY_GRADER_FILE)) {
    return vresult(
      vtext(
        `Error: ${VALLY_GRADER_FILE} not found — create the grader from the first step first.`,
        "error",
      ),
    );
  }
  if (!fileExists(resultsPath)) {
    return vresult(
      vtext(
        `Error: ${resultsPath} not found — run \`vally eval --suite pr-gate\` first to write it.`,
        "error",
      ),
    );
  }

  const spec = parseVallyEval(specPath, readWorkspaceFile(specPath));
  const trials = readWorkspaceFile(resultsPath)
    .split(/\r?\n/)
    .filter((l) => l.trim() !== "")
    .flatMap((l): { stimulus: string; trajectory: unknown }[] => {
      try {
        const r = JSON.parse(l) as {
          type?: string;
          stimulus?: unknown;
          trajectory?: { stimulus?: { name?: string } };
        };
        if (r.type !== "trial-result" || r.trajectory === undefined) return [];
        const name =
          typeof r.stimulus === "string" ? r.stimulus : r.trajectory.stimulus?.name;
        return name === undefined ? [] : [{ stimulus: name, trajectory: r.trajectory }];
      } catch {
        return [];
      }
    });
  if (trials.length === 0) {
    return vresult(vtext(`Error: no trial-result records in ${resultsPath}`, "error"));
  }

  const blocks: TermBlock[] = [];
  if (args.includes("--workspace") && trials.length > 1) {
    blocks.push(
      vtext(
        `Warning: --workspace applied to all ${trials.length} input trajectories; each is graded against the same value. Pass a single trajectory for offline re-grade.`,
        "dim",
      ),
    );
  }
  const matched: { stimulus: VallyStimulus; trajectory: unknown }[] = [];
  const unmatched: string[] = [];
  for (const t of trials) {
    const stimulus = spec.stimuli.find((s) => s.name === t.stimulus);
    if (stimulus) matched.push({ stimulus, trajectory: t.trajectory });
    else unmatched.push(t.stimulus);
  }
  const outcome = gradeStimuli(spec, matched, readWorkspaceFile(VALLY_GRADER_FILE));
  if (!outcome.ok) return vresult(...outcome.blocks);
  for (const g of outcome.graded) {
    const failed = g.graders.filter((x) => !x.passed);
    blocks.push(vtext(""), vtext(`━━━ ${g.stimulus} ━━━`, "accent"));
    if (g.passed) {
      blocks.push(
        vtext(`✅ ${g.stimulus} (${g.graders.length}/${g.graders.length} graders passed)`, "success"),
        vtext(""),
        vtext(`Score: ${pct1(g.score)} | PASSED (threshold: ${pct1(g.threshold)})`, "success"),
      );
    } else {
      blocks.push(
        vtext(
          `❌ ${g.stimulus} (${g.graders.length - failed.length}/${g.graders.length} graders passed, ${failed.length} failed)`,
          "error",
        ),
      );
      for (const x of failed) blocks.push(vtext(`  ✗ [${x.name}] ${x.evidence}`, "error"));
      blocks.push(
        vtext(""),
        vtext(`Score: ${pct1(g.score)} | FAILED (threshold: ${pct1(g.threshold)})`, "error"),
      );
    }
  }
  for (const name of unmatched) {
    blocks.push(
      vtext(`Warning: no stimulus named '${name}' in ${specPath}; its trajectory was skipped.`, "dim"),
    );
  }
  return vresult(...blocks);
}

function vallyCommand(args: string[]): TermResult {
  const sub = args[0];
  if (sub === "--version" || sub === "-V" || sub === "version") {
    return vresult(
      vtext(`${VALLY_VERSION} (simulated — @microsoft/vally-cli)`, "normal"),
    );
  }
  switch (sub) {
    case "lint":
      return vallyLint(args.slice(1));
    case "eval":
      return vallyEval(args.slice(1));
    case "grade":
      return vallyGrade(args.slice(1));
    default:
      return vresult(...vlines([VALLY_USAGE], "dim"));
  }
}

// ------------------------------------- simulated harness commands (labs 21-26)
//
// `node <lab script>`, `specify …` and `/extensions` are simulated. Every block they
// print goes through `simText`, which sets `sim: true`, so the terminal badges it as
// SIMULATED. Where a lab card writes a file the real tool would read (the QA reviewer
// agent, the preset and its wrap template, the workflow overlay, `tasks.md`), the
// command reads that file and fails the way the real tool does when it is missing or
// wrong. What the real tools take from fixtures the learner never authors (stage
// events, PR comments, catalogs, the bundle) prints the fixed output the labs
// captured. The values that mirror a repository pin (the Spec Kit version, the
// tier -> model table) are held to docs/_meta/registry.yaml by sim-terminal.test.ts.

/** A simulated block: the only way these commands build output, so `sim` is never forgotten. */
const simText = (t: string, tone?: TermBlock["tone"]): TermBlock =>
  text(t, tone, true);
const simResult = (...blocks: TermBlock[]): TermResult => ({ blocks });
const simError = (...lines: string[]): TermResult =>
  simResult(...lines.map((line) => simText(line, "error")));
/** Workspace file text with LF endings, so the parsers below never meet a stray `\r`. */
const readText = (path: string): string =>
  readWorkspaceFile(path).replace(/\r\n/g, "\n");

// ---- /extensions and `copilot extensions` (lab 26)

function extensionsCommand(): TermResult {
  return simResult(
    simText(
      "project:enterprise-sdlc-workbench [running] — canvases: sdlc-board, code-map, release-composer",
      "success",
    ),
  );
}

// ---- node <lab script> (labs 21 and 24)

const NODE_SCRIPTS = {
  install: "enterprise-harness-bundle/scripts/install.mjs",
  route: "labs/fixtures/lab24/scripts/route.mjs",
  validateTasks: "labs/fixtures/lab24/contoso-sdlc/scripts/validate-tasks.mjs",
  approvals: "labs/fixtures/lab24/scripts/approvals.mjs",
} as const;

function nodeCommand(args: string[]): TermResult {
  const script = (args[0] ?? "").replace(/\\/g, "/").replace(/^\.\//, "");
  const flags = args.slice(1);
  switch (script) {
    case NODE_SCRIPTS.install:
      return nodeInstallDryRun();
    case NODE_SCRIPTS.route:
      return nodeRoute(flags);
    case NODE_SCRIPTS.validateTasks:
      return nodeValidateTasks(flags);
    case NODE_SCRIPTS.approvals:
      return nodeApprovals(flags);
    default:
      return simError(
        `node: ${script ? `cannot run ${script}` : "no script given"} — Lab Studio simulates only these lab scripts:`,
        ...Object.values(NODE_SCRIPTS).map((s) => `  node ${s}`),
      );
  }
}

// Lab 21: install.mjs

const BUNDLE_HEADER =
  "enterprise-harness-bundle dry-run: enterprise-harness@0.1.0";
/** The learner's copy of the bundle's `agents/qa-reviewer.md`. */
const BUNDLE_QA_AGENT = "enterprise/qa-reviewer.agent.md";
const BUNDLE_QA_ENTRYPOINT = "agents/qa-reviewer.md";
const BUNDLE_RESOLVED = {
  agents: [
    "agents/spec-author.md",
    "agents/task-executor.md",
    BUNDLE_QA_ENTRYPOINT,
  ],
  skills: [
    "skills/spec-authoring/SKILL.md",
    "skills/task-execution/SKILL.md",
    "skills/qa-review/SKILL.md",
  ],
  hooks: [] as string[],
  prompts: [] as string[],
};

/**
 * Why a `qa-reviewer` definition breaks the Lab 21 write boundary in its tool list:
 * no explicit `qa-boundary/write_verdict`, or an `edit` (or other write alias, or `*`).
 * Mirrors the tool-list half of the `lab21/bundle` check in verify.ts, and
 * sim-terminal.test.ts keeps the two in agreement. The verifier also wants the
 * agent-scoped `qa-boundary` MCP server declared; the dry-run does not read that.
 */
function qaReviewerToolProblems(raw: string): string[] {
  const { data } = parseFrontmatter(raw);
  const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---/.exec(raw)?.[1] ?? "";
  const block =
    /^tools:\s*(?:\[(.*)\]|(\r?\n(?:\s*-\s*[^\r\n]+\r?\n?)+))/m.exec(
      frontmatter,
    );
  const tools = data.tools || block?.[1] || block?.[2] || "";
  const problems: string[] = [];
  if (!tools.includes("qa-boundary/write_verdict")) {
    problems.push("tools must include qa-boundary/write_verdict");
  }
  if (
    /\*/.test(tools) ||
    /\b(?:edit|multiedit|write|notebookedit)\b/i.test(tools)
  ) {
    problems.push(
      "tools must not include edit, a write alias, or a * wildcard (its only sanctioned write is qa-boundary/write_verdict)",
    );
  }
  return problems;
}

function bundleDryRunFailure(errors: string[]): TermResult {
  const resolved = {
    ...BUNDLE_RESOLVED,
    agents: BUNDLE_RESOLVED.agents.filter((a) => a !== BUNDLE_QA_ENTRYPOINT),
  };
  return simError(
    `${BUNDLE_HEADER} ok=false`,
    ...errors.map((e) => `  - ${e}`),
    JSON.stringify({ ok: false, errors, resolved }),
  );
}

function nodeInstallDryRun(): TermResult {
  if (!fileExists(BUNDLE_QA_AGENT)) {
    return bundleDryRunFailure([
      `missing agents entrypoint: ${BUNDLE_QA_ENTRYPOINT} (Lab Studio reads your copy at ${BUNDLE_QA_AGENT}; insert it from the step card first)`,
    ]);
  }
  const problems = qaReviewerToolProblems(readWorkspaceFile(BUNDLE_QA_AGENT));
  if (problems.length > 0) {
    return bundleDryRunFailure(
      problems.map((p) => `${BUNDLE_QA_ENTRYPOINT}: ${p}`),
    );
  }
  return simResult(
    simText(`${BUNDLE_HEADER} ok=true`, "success"),
    simText(
      JSON.stringify({ ok: true, errors: [], resolved: BUNDLE_RESOLVED }),
    ),
  );
}

// Lab 24: route.mjs

/** What the real router prints for the rework stage event in the Lab 24 fixtures. */
const ROUTE_RESULT = {
  correlation_key: "001-enrollment-cap/rework/T016/3f9a2c1e",
  stage: "rework",
  transition: "rework",
  classification: "implementation",
  artifact: "specs/001-enrollment-cap/tasks.md",
  next: "implement",
  notify: "dana-dev",
  surface: "Copilot CLI",
  project_status: "Rework",
  escalated_to: null,
  target: { kind: "pr", number: 42 },
  assignees: ["dana-dev"],
  reviewers: ["blake-lead", "dana-dev"],
  team_reviewers: [] as string[],
};

function nodeRoute(flags: string[]): TermResult {
  if (flags.includes("--check")) {
    return simError(
      "route.mjs --check compares an agent's safe outputs with the route inside the sdlc-funnel workflow run. Lab Studio simulates only the route itself: --events <stage-events>.",
    );
  }
  return simResult(simText(JSON.stringify(ROUTE_RESULT, null, 2)));
}

// Lab 24: approvals.mjs

/** Human-readable summary of `approvals.mjs --count <pr-comments.json>` for the bench (mirrors labs/lab24.md §24.8; the real script prints JSON). */
const APPROVALS_SUMMARY = [
  "invalid:  2   dana-dev posted a review-qa approval naming casey-qa",
  "              casey-qa's APPROVED review carried a reject marker",
  'counts:   {"approve": 4, "reject": 1, "escalated": 0}',
  "rework_rounds: 1 of 2",
];

function nodeApprovals(flags: string[]): TermResult {
  if (flags.includes("--record")) {
    return simError(
      "approvals.mjs --record prints an HTML approval marker to stdout for pasting into a PR review. Lab Studio simulates the --count <pr-comments.json> verification step.",
    );
  }
  return simResult(...APPROVALS_SUMMARY.map((line) => simText(line)));
}

// Lab 24: validate-tasks.mjs

/** The one task file the lab studio's Lab 24 card writes. */
const TASKS_FILE = "specs/001-enrollment-cap/tasks.md";
const TASK_TIERS = ["cheap", "standard", "premium"] as const;
type TaskTier = (typeof TASK_TIERS)[number];
/** The first model of each tier in docs/_meta/registry.yaml. */
const TIER_MODELS: Record<TaskTier, string> = {
  cheap: "claude-haiku-5.5",
  standard: "claude-sonnet-5",
  premium: "claude-opus-5.5",
};
/** What a prompt falls back to when it names no `fallback_tier`. */
const NEXT_TIER: Record<TaskTier, TaskTier> = {
  cheap: "standard",
  standard: "premium",
  premium: "premium",
};
const MAX_OWNED_FILES = 3;
const TASK_EXECUTION_MODES = ["agent", "split", "human"];
const TASK_LINE = /^- \[[ xX]\] (T\d{3,})\b/;
const TASK_FENCE = /^(\s*)```yaml task-prompt\s*$/;
const CORRELATION_KEY =
  /^\d{3}-[a-z0-9-]+\/[a-z-]+\/(?:-|T\d{3,})\/[0-9a-f]{8}$/;

const isTier = (value: string | undefined): value is TaskTier =>
  TASK_TIERS.some((tier) => tier === value);

interface TaskPrompt {
  id: string;
  line: number;
  /** The fenced block, dedented to the fence's own indent. */
  yaml: string;
}

/** Split tasks.md into each T task's `yaml task-prompt` block, and the tasks that have none. */
function extractTaskPrompts(markdown: string): {
  prompts: TaskPrompt[];
  withoutPrompt: { id: string; line: number }[];
} {
  const lines = markdown.split("\n");
  const tasks: { id: string; line: number; hasPrompt: boolean }[] = [];
  const prompts: TaskPrompt[] = [];
  let current = -1;
  let fence:
    { indent: number; id: string; line: number; body: string[] } | undefined;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (fence) {
      if (line.trim() === "```") {
        prompts.push({
          id: fence.id,
          line: fence.line,
          yaml: fence.body.join("\n"),
        });
        fence = undefined;
      } else {
        fence.body.push(line.replace(new RegExp(`^ {0,${fence.indent}}`), ""));
      }
      continue;
    }
    const task = TASK_LINE.exec(line);
    if (task) {
      tasks.push({ id: task[1] ?? "", line: i + 1, hasPrompt: false });
      current = tasks.length - 1;
      continue;
    }
    if (/^#{1,6} /.test(line)) {
      current = -1;
      continue;
    }
    const open = TASK_FENCE.exec(line);
    if (open) {
      const owner = tasks[current];
      if (owner) owner.hasPrompt = true;
      fence = {
        indent: (open[1] ?? "").length,
        id: owner?.id ?? `prompt ${prompts.length + 1}`,
        line: owner?.line ?? i + 1,
        body: [],
      };
    }
  }
  if (fence) {
    prompts.push({
      id: fence.id,
      line: fence.line,
      yaml: fence.body.join("\n"),
    });
  }
  return {
    prompts,
    withoutPrompt: tasks.filter((t) => !t.hasPrompt),
  };
}

/** A top-level YAML list, block (`- item`) or inline (`[a, b]`); undefined when the key is absent. */
function listOf(yaml: string, key: string): string[] | undefined {
  const inline = new RegExp(`^${key}:\\s*\\[(.*)\\]\\s*$`, "m").exec(yaml)?.[1];
  const unquote = (s: string): string => s.trim().replace(/^["']|["']$/g, "");
  if (inline !== undefined) {
    return inline.split(",").map(unquote).filter(Boolean);
  }
  return topLevelBlock(yaml, key)?.flatMap((line) => {
    const item = /^\s*-\s+(.+?)\s*$/.exec(line)?.[1];
    return item ? [unquote(item)] : [];
  });
}

/** What is wrong with one `yaml task-prompt` block (nothing when it is sound). */
function taskPromptProblems(yaml: string): string[] {
  const owned = listOf(yaml, "owned_files");
  const protectedFiles = listOf(yaml, "do_not_modify");
  const acceptance = topLevelBlock(yaml, "acceptance");
  const tier = scalarOf(yaml, "tier");
  const key = scalarOf(yaml, "correlation_key");
  const missing = [
    owned === undefined ? "owned_files" : "",
    protectedFiles === undefined ? "do_not_modify" : "",
    acceptance === undefined ? "acceptance" : "",
    tier === undefined ? "tier" : "",
    key === undefined ? "correlation_key" : "",
  ].filter(Boolean);
  if (missing.length > 0) return [`missing fields: ${missing.join(", ")}`];

  const problems: string[] = [];
  const ownedFiles = owned ?? [];
  const doNotModify = protectedFiles ?? [];
  if (ownedFiles.length === 0) {
    problems.push("owned_files must be a non-empty list");
  } else if (ownedFiles.length > MAX_OWNED_FILES) {
    problems.push(
      `sizing: more than ${MAX_OWNED_FILES} owned files, split the task`,
    );
  }
  if (doNotModify.length === 0) {
    problems.push("do_not_modify must be a non-empty list");
  }
  for (const file of ownedFiles) {
    if (
      doNotModify.some((d) =>
        d.endsWith("/") ? file.startsWith(d) : file === d,
      )
    ) {
      problems.push(`${file} is both owned and do-not-modify`);
    }
  }
  const acceptanceText = (acceptance ?? []).join("\n");
  if (
    !scalarOf(acceptanceText, "command") ||
    !scalarOf(acceptanceText, "expect")
  ) {
    problems.push("acceptance needs a command and an expect");
  }
  if (!isTier(tier)) {
    problems.push(
      `tier ${tier} is not a registry tier (${TASK_TIERS.join(", ")}); name a tier, never a model ID`,
    );
  }
  const fallback = scalarOf(yaml, "fallback_tier");
  if (fallback !== undefined) {
    if (!isTier(fallback)) {
      problems.push(
        `fallback_tier ${fallback} is not a registry tier (${TASK_TIERS.join(", ")})`,
      );
    } else if (fallback === tier) {
      problems.push("fallback_tier must differ from tier");
    }
  }
  const execution = scalarOf(yaml, "execution");
  if (execution !== undefined && !TASK_EXECUTION_MODES.includes(execution)) {
    problems.push(
      `execution must be one of ${TASK_EXECUTION_MODES.join(" | ")}`,
    );
  }
  if (!CORRELATION_KEY.test(key ?? "")) {
    problems.push(
      "correlation_key must be <feature>/<stage>/<task>/<run>, four segments, for example 001-enrollment-cap/implement/T014/3f9a2c1e",
    );
  }
  return problems;
}

/**
 * The `{agent, tier, model, fallback_model, execution}` line `--dispatch`
 * prints. It resolves the task block with the requested id and no other, as
 * validate-tasks.mjs does (`tasks.find((t) => t.id === pick)`, then
 * `no task <pick>`): a superseding task such as T016 is a task of its own, with
 * its own agent, tier and fallback, never answered by the task it supersedes.
 */
function dispatchTask(
  prompts: TaskPrompt[],
  id: string | undefined,
): TermResult {
  if (!id || id.startsWith("-")) {
    return simError(
      "validate-tasks.mjs: --dispatch needs a task id, for example --dispatch T014",
    );
  }
  const prompt = prompts.find((p) => p.id === id);
  if (!prompt) {
    return simError(
      `validate-tasks.mjs: no task ${id} (the file has ${prompts.map((p) => p.id).join(", ")})`,
    );
  }
  const execution = scalarOf(prompt.yaml, "execution") ?? "agent";
  if (execution === "human") {
    return simError(
      `validate-tasks.mjs: ${prompt.id} is execution: human, so it is not dispatched`,
    );
  }
  const tier = scalarOf(prompt.yaml, "tier");
  if (!isTier(tier)) {
    return simError(`validate-tasks.mjs: tier ${tier} is not a registry tier`);
  }
  const fallbackTier = scalarOf(prompt.yaml, "fallback_tier");
  return simResult(
    simText(
      JSON.stringify({
        agent: scalarOf(prompt.yaml, "agent") ?? "task-executor",
        tier,
        model: TIER_MODELS[tier],
        fallback_model:
          TIER_MODELS[isTier(fallbackTier) ? fallbackTier : NEXT_TIER[tier]],
        execution,
      }),
    ),
  );
}

function nodeValidateTasks(flags: string[]): TermResult {
  if (flags.includes("--print") || flags.includes("--stamp-run")) {
    return simError(
      "validate-tasks.mjs --print and --stamp-run are not simulated. Lab Studio validates the task prompt and answers --dispatch <task-id>.",
    );
  }
  // The studio workspace has one tasks file, so the path argument (the lab text uses
  // labs/fixtures/lab24/specs/...) never changes which file is read.
  if (!fileExists(TASKS_FILE)) {
    return simError(
      `validate-tasks.mjs: ${TASKS_FILE} not found. Insert it from the step card first.`,
    );
  }
  const { prompts, withoutPrompt } = extractTaskPrompts(readText(TASKS_FILE));
  const errors = [
    ...withoutPrompt.map(
      (t) => `${TASKS_FILE}: line ${t.line} ${t.id}: no yaml task-prompt block`,
    ),
    ...prompts.flatMap((p) =>
      taskPromptProblems(p.yaml).map(
        (problem) => `${TASKS_FILE}: line ${p.line} ${p.id}: ${problem}`,
      ),
    ),
  ];
  if (prompts.length === 0 && withoutPrompt.length === 0) {
    errors.push(
      `${TASKS_FILE}: no T tasks found, so there is no yaml task-prompt block to check`,
    );
  }
  if (errors.length > 0) return simError(...errors);

  const dispatch = flags.indexOf("--dispatch");
  if (dispatch !== -1) return dispatchTask(prompts, flags[dispatch + 1]);
  return simResult(
    simText(
      `${TASKS_FILE}: ${prompts.length} task prompt${prompts.length === 1 ? "" : "s"} valid`,
      "success",
    ),
  );
}

// ---- specify … (labs 22-24)

/** Mirrors `spec_kit_version` in docs/_meta/registry.yaml. */
const SPECIFY_VERSION = "1.0.12";
const SPECIFY_USAGE =
  "specify (simulated) — supported: --version | check | preset (list | resolve <template> | catalog list | add <id>) | bundle validate | workflow (resolve speckit | run speckit | status [run-id] [--json] | resume <run-id>)";

function specifyCommand(args: string[]): TermResult {
  const [group, ...rest] = args;
  switch (group) {
    case "--version":
    case "-V":
    case "version":
    case "check":
      return simResult(
        simText(
          `specify ${SPECIFY_VERSION} (simulated — pinned in docs/_meta/registry.yaml)`,
        ),
      );
    case "preset":
      return specifyPreset(rest);
    case "bundle":
      return specifyBundle(rest);
    case "workflow":
      return specifyWorkflow(rest);
    default:
      return simResult(simText(SPECIFY_USAGE, "dim"));
  }
}

// Lab 22: presets and catalogs

const PRESET_MANIFEST = ".specify/presets/contoso-sdd/preset.yml";
const PRESET_PLAN_TEMPLATE =
  ".specify/presets/contoso-sdd/templates/plan-template.md";
const PRESET_SPEC_TEMPLATE =
  ".specify/presets/contoso-sdd/templates/spec-template.md";
const PRESET_LABEL = "contoso-sdd v1.0.0";

function specifyPreset(args: string[]): TermResult {
  const [sub, ...rest] = args;
  switch (sub) {
    case "list":
      return presetList();
    case "resolve":
      return presetResolve(rest.find((a) => !a.startsWith("-")));
    case "catalog":
      return rest[0] === "list"
        ? presetCatalogList()
        : simResult(simText("usage: specify preset catalog list", "dim"));
    case "add":
      return presetAdd(rest);
    default:
      return simResult(simText(SPECIFY_USAGE, "dim"));
  }
}

function presetList(): TermResult {
  if (!fileExists(PRESET_MANIFEST)) {
    return simError(
      `No preset installed: ${PRESET_MANIFEST} not found. Insert it from the step card first.`,
    );
  }
  return simResult(
    simText(
      "Contoso SDD Standards (contoso-sdd) v1.0.0 — enabled — priority 10 (replace, wrap, append)",
    ),
  );
}

function presetResolve(name: string | undefined): TermResult {
  if (!name) {
    return simError(
      "usage: specify preset resolve <template-name>, for example plan-template",
    );
  }
  if (name === "spec-template") {
    return simResult(
      simText(
        `spec-template: ${PRESET_SPEC_TEMPLATE} (top layer from: ${PRESET_LABEL}, strategy: replace)`,
      ),
    );
  }
  if (name === "plan-template") return resolvePlanTemplate();
  return simError(
    `Error: template '${name}' not found. preset resolve takes a template name (spec-template, plan-template), not a preset id.`,
  );
}

/** What `preset resolve plan-template` prints for its composition chain: a header, then each contributing layer, base first. */
const planChainHeader = (): TermBlock =>
  simText(
    `plan-template: composition chain (top layer from: ${PRESET_LABEL}, strategy: wrap)`,
  );
const planChainLayers = (): TermBlock[] => [
  simText("1. [base] core → .specify/templates/plan-template.md"),
  simText(`2. [wrap] ${PRESET_LABEL} → ${PRESET_PLAN_TEMPLATE}`),
];

function resolvePlanTemplate(): TermResult {
  if (!fileExists(PRESET_PLAN_TEMPLATE)) {
    return simError(
      `plan-template: ${PRESET_PLAN_TEMPLATE} not found. Insert it from the step card first.`,
    );
  }
  if (readText(PRESET_PLAN_TEMPLATE).includes("{CORE_TEMPLATE}")) {
    return simResult(planChainHeader(), ...planChainLayers());
  }
  // A wrap that lost its token still lists its chain: the chain is built from the strategies, not from the placeholder. The
  // command warns above the chain that there is no output, so a learner has to read the warnings and not the chain.
  return simResult(
    planChainHeader(),
    simText(
      `Warning: composition error: Wrap strategy in '${PRESET_LABEL}' is missing the {CORE_TEMPLATE} placeholder.`,
      "error",
    ),
    simText(
      "The wrapper must contain {CORE_TEMPLATE} to indicate where the lower-priority content should be inserted.",
      "error",
    ),
    simText(
      "Warning: composition cannot produce output (no base layer with 'replace' strategy)",
      "error",
    ),
    ...planChainLayers(),
    simText(
      `Put {CORE_TEMPLATE} back in ${PRESET_PLAN_TEMPLATE} (once), then resolve again.`,
      "dim",
    ),
  );
}

function presetCatalogList(): TermResult {
  return simResult(
    simText("contoso-approved (priority 1) — install allowed"),
    simText("community (priority 2) — discovery only"),
  );
}

function presetAdd(args: string[]): TermResult {
  let id: string | undefined;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] ?? "";
    if (arg === "--dev" || arg === "--from" || arg === "--priority") i++;
    else if (!arg.startsWith("-")) id ??= arg;
  }
  if (flagValue(args, "--from") !== undefined) {
    return simResult(
      simText(
        "specify preset add --from <url> downloads an archive from a remote host, which Lab Studio does not simulate.",
        "dim",
      ),
    );
  }
  if (flagValue(args, "--dev") !== undefined) {
    return fileExists(PRESET_MANIFEST)
      ? simResult(
          simText(
            "✓ Preset 'contoso-sdd' v1.0.0 is installed at .specify/presets/contoso-sdd/ (you authored it in place, so there is nothing to copy).",
            "success",
          ),
        )
      : simError(
          `No preset to install: ${PRESET_MANIFEST} not found. Insert it from the step card first.`,
        );
  }
  if (!id) {
    return simError(
      "usage: specify preset add <preset-id> | --dev <dir> | --from <url>",
    );
  }
  if (id === "contoso-sdd") {
    return fileExists(PRESET_MANIFEST)
      ? simError(
          "Preset 'contoso-sdd' is already installed. Use 'specify preset remove contoso-sdd' first.",
        )
      : simError(
          "Preset 'contoso-sdd' was not found in any active catalog (the contoso-approved URL is illustrative). Install your local copy with specify preset add --dev <dir>.",
        );
  }
  return simError(
    `Error: Preset '${id}' is from the 'community' catalog which is discovery-only (install not allowed). Add the catalog with --install-allowed or install from the preset's repository directly with --from.`,
  );
}

/** The directory the lab validates, as a learner types it from the project, a direct child of the repository root. */
const BUNDLE_FIXTURE = "../labs/fixtures/lab22/contoso-sdd-bundle";
const BUNDLE_ID = "contoso-sdd";
/** Where `pwd` says the project is: the directory `validate` looks in when it is given no --path. */
const PROJECT_DIR = "~/labs/contoso-university";
/**
 * The references in bundle.yml that the lab's scenario cannot resolve yet: the extension is built in Lab 23 and the workflow in
 * Lab 24. The preset is not here because §22.4 installed it, and a reference is satisfied once its component is installed.
 */
const BUNDLE_UNRESOLVED = [
  { kind: "extension", id: "contoso-review", version: "1.0.0" },
  { kind: "workflow", id: "contoso-sdlc", version: "1.0.0" },
] as const;

/** `--path <dir>` or `--path=<dir>`: its value, "" when the flag has none, undefined when it is absent. */
function bundlePathOption(args: string[]): string | undefined {
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] ?? "";
    if (arg.startsWith("--path=")) return arg.slice("--path=".length);
    if (arg === "--path") {
      const next = args[i + 1];
      return next === undefined || next.startsWith("--") ? "" : next;
    }
  }
  return undefined;
}

/** The fixture bundle is a known alias: no other path is read, so nothing outside the sandbox ever is. */
const isBundleFixture = (path: string): boolean =>
  path
    .replace(/\\/g, "/")
    .replace(/\/+$/, "")
    .replace(/\/bundle\.yml$/, "") === BUNDLE_FIXTURE;

/** `--offline` checks the manifest's structure and says what it did not check, in notices that are not errors. */
const bundleValidOffline = (): TermResult =>
  simResult(
    ...BUNDLE_UNRESOLVED.map((ref) =>
      simText(
        `! Could not verify ${ref.kind} '${ref.id}' offline (not bundled or installed); re-run validate online to check catalogs.`,
      ),
    ),
    simText(`✓ ${BUNDLE_ID} is well-formed and valid.`, "success"),
  );

/** Online, every reference must resolve, and the two that Labs 23 and 24 build do not exist yet. */
const bundleInvalidOnline = (): TermResult =>
  simError(
    "Manifest is invalid:",
    ...BUNDLE_UNRESOLVED.map(
      (ref) =>
        `  - Unresolved reference ${ref.kind}:${ref.id}@${ref.version}: ${ref.kind} '${ref.id}' is not bundled, installed, or present in any active catalog.`,
    ),
  );

function specifyBundle(args: string[]): TermResult {
  if (args[0] !== "validate") {
    return simResult(
      simText(
        "usage: specify bundle validate [--path <dir>] [--offline]",
        "dim",
      ),
    );
  }
  const options = args.slice(1);
  const given = bundlePathOption(options);
  if (given === "") return simError("Error: Option '--path' requires an argument.");
  if (given === undefined || !isBundleFixture(given)) {
    // Without --path it looks in the project, where there is no bundle.yml; a path that is not the fixture has none either.
    const dir = (given ?? PROJECT_DIR).replace(/\/+$/, "");
    const manifest = dir.endsWith(".yml") ? dir : `${dir}/bundle.yml`;
    return simError(`Error: No bundle.yml found at '${manifest}'.`);
  }
  return options.includes("--offline") ? bundleValidOffline() : bundleInvalidOnline();
}

// Lab 23: the overlaid speckit workflow, its paused run and the rework loop

const WORKFLOW_ID = "speckit";
const OVERLAY_ID = "contoso-stages";
const OVERLAY_FILE = `.specify/workflows/overlays/${WORKFLOW_ID}/${OVERLAY_ID}.yml`;
const BASE_STEPS = [
  "specify",
  "review-spec",
  "plan",
  "review-plan",
  "tasks",
  "implement",
];
const ON_REJECT_VALUES = ["abort", "skip", "retry"];
const OVERLAY_SOURCE = `project:${OVERLAY_ID}`;
/** The ten steps of the overlaid workflow, each with the layer it came from. */
const WORKFLOW_STEPS: readonly (readonly [string, string])[] = [
  ["epic", OVERLAY_SOURCE],
  ["review-epic", OVERLAY_SOURCE],
  ["specify", "base"],
  ["review-spec", "base"],
  ["plan", "base"],
  ["review-plan", "base"],
  ["tasks", "base"],
  ["implement", "base"],
  ["qa-review", OVERLAY_SOURCE],
  ["review-qa", OVERLAY_SOURCE],
];
const RUN_ID = "7996baf9";
const RUNS_DIR = ".specify/workflows/runs";
const runStateFile = (id: string): string => `${RUNS_DIR}/${id}/state.json`;
const isRunId = (id: string): boolean => /^[0-9a-f]{8}$/.test(id);

type RunState = Record<string, unknown>;

export interface OverlayCheck {
  problems: string[];
}

const noOverlayProblem = (): string =>
  `Error: no overlay found for workflow '${WORKFLOW_ID}'. Insert ${OVERLAY_FILE} from the step card first; it lives under the extended workflow's id.`;

/**
 * What is wrong with the overlay's structure: its `extends` and every anchor. This is all `specify workflow resolve`
 * judges. Real Spec Kit passes `overlay add` and `resolve` for a bad `on_reject` and fails it only at `run`
 * (labs/lab23.md section 23.8, caveat 5), so the bench's resolve checks the anchors and leaves the gate policy to run.
 */
function overlayAnchorProblems(yml: string): string[] {
  const problems: string[] = [];
  if (!/^extends:\s*speckit\s*(?:#.*)?$/m.test(yml)) {
    problems.push(
      `Error: overlay '${OVERLAY_ID}' must declare 'extends: ${WORKFLOW_ID}'.`,
    );
  }
  const anchors = [
    ...yml.matchAll(/^\s*-?\s*insert_(before|after):\s*(\S+)/gm),
  ].map((m) => ({ op: m[1] ?? "", anchor: m[2] ?? "" }));
  const unknown = anchors.flatMap((a, index) =>
    BASE_STEPS.includes(a.anchor)
      ? []
      : [
          `  - Edit ${index}: anchor '${a.anchor}' does not match any base step id.`,
        ],
  );
  if (unknown.length > 0) {
    problems.push(
      `Error: Overlay '${OVERLAY_ID}' has invalid edits:`,
      ...unknown,
    );
  }
  const placed = (op: string, anchor: string): boolean =>
    anchors.some((a) => a.op === op && a.anchor === anchor);
  if (!placed("before", "specify") || !placed("after", "implement")) {
    problems.push(
      `Error: overlay '${OVERLAY_ID}' must anchor its stages on base steps: 'insert_before: specify' for epic and review-epic, 'insert_after: implement' for qa-review and review-qa.`,
    );
  }
  return problems;
}

/**
 * A YAML scalar as written after its key: any trailing `# comment` dropped and one pair of matching quotes taken off, so
 * `"rework"`, `'rework'` and `rework` are one value, as they are to YAML itself.
 */
function yamlScalar(raw: string): string {
  const text = raw.replace(/(?:^|\s)#.*$/, "").trim();
  return /^(["'])(.*)\1$/.exec(text)?.[2] ?? text;
}

/**
 * Every `on_reject:` value in the overlay, in file order. The key itself may be quoted or have a space before its colon,
 * and an empty inline value falls through to the next more-indented non-comment line, as in block-style YAML.
 * Any value outside the allowed scalars is returned as written so `overlayPolicyProblems` judges it rather than skipping it.
 * Like the anchors check, it reads block-style lines, one key to a line, as the overlay card writes them: an `on_reject`
 * inside a one-line `{ ... }` mapping is not seen.
 */
function onRejectValues(yml: string): string[] {
  const lines = yml.split(/\r?\n/);
  const values: string[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const match = /^([ \t]*)(?:"on_reject"|'on_reject'|on_reject)[ \t]*:[ \t]*(.*)$/.exec(lines[i] ?? "");
    if (!match) continue;
    const raw = (match[2] ?? "").replace(/(?:^|\s)#.*$/, "").trim();
    if (raw !== "") {
      values.push(yamlScalar(match[2] ?? ""));
      continue;
    }
    const keyIndent = (match[1] ?? "").length;
    let wrapped = "";
    for (let j = i + 1; j < lines.length; j += 1) {
      const next = lines[j] ?? "";
      if (/^[ \t]*(?:#.*)?$/.test(next)) continue;
      const valMatch = /^([ \t]*)(.*)$/.exec(next);
      if (valMatch && (valMatch[1] ?? "").length > keyIndent) {
        wrapped = yamlScalar(valMatch[2] ?? "");
      }
      break;
    }
    values.push(wrapped);
  }
  return values;
}

/**
 * What is wrong with the gate policy: an `on_reject` value real Spec Kit refuses at `run`, or, because the bench's run parks
 * on a gate, no `retry` anywhere. `specify workflow run` and the lab23/overlay verifier judge this; resolve does not.
 */
function overlayPolicyProblems(yml: string): string[] {
  const onReject = onRejectValues(yml);
  const invalid = [
    ...new Set(onReject.filter((v) => !ON_REJECT_VALUES.includes(v))),
  ];
  if (invalid.length > 0) {
    return [
      `Error: overlay '${OVERLAY_ID}': 'on_reject' must be 'abort', 'skip', or 'retry' (found '${invalid.join("', '")}').`,
    ];
  }
  return onReject.includes("retry")
    ? []
    : [
        `Error: overlay '${OVERLAY_ID}': set 'on_reject: retry' on the gates so a rejection pauses the run on the gate instead of aborting it.`,
      ];
}

/**
 * What is wrong with the learner's overlay (nothing when it is sound): its anchors and its gate policy.
 * `specify workflow run` judges the file with all of it, and so does the lab23/overlay verifier, so the two can
 * never disagree about the same overlay. `specify workflow resolve` judges the anchors only.
 */
export function checkOverlay(): OverlayCheck {
  if (!fileExists(OVERLAY_FILE)) return { problems: [noOverlayProblem()] };
  const yml = readText(OVERLAY_FILE);
  return {
    problems: [...overlayAnchorProblems(yml), ...overlayPolicyProblems(yml)],
  };
}

/** What `specify workflow resolve` finds wrong with the overlay: a missing file, or the anchors. */
function resolveProblems(): string[] {
  return fileExists(OVERLAY_FILE)
    ? overlayAnchorProblems(readText(OVERLAY_FILE))
    : [noOverlayProblem()];
}

function describeRun(run: RunState): string {
  const id = String(run.run_id ?? "");
  const status = String(run.status ?? "unknown");
  return status === "paused"
    ? `Status: paused | Run ID: ${id} (stopped at gate ${String(run.current_step_id ?? "")} — resume with: specify workflow resume ${id})`
    : `Status: ${status} | Run ID: ${id}`;
}

/** The run's state, or the error message to print when it cannot be read. */
function readRun(id: string): RunState | string {
  if (!fileExists(runStateFile(id))) {
    return `Error: run '${id}' not found under ${RUNS_DIR}/. Start one with: specify workflow run ${WORKFLOW_ID}`;
  }
  try {
    const parsed: unknown = JSON.parse(readText(runStateFile(id)));
    if (
      parsed !== null &&
      typeof parsed === "object" &&
      !Array.isArray(parsed)
    ) {
      return parsed as RunState;
    }
  } catch {
    // Falls through to the error below.
  }
  return `Error: ${runStateFile(id)} is not a JSON run state.`;
}

function listRunIds(): string[] {
  try {
    return readdirSync(safePath(RUNS_DIR), { withFileTypes: true })
      .filter((e) => e.isDirectory() && fileExists(runStateFile(e.name)))
      .map((e) => e.name)
      .sort();
  } catch {
    return [];
  }
}

function specifyWorkflow(args: string[]): TermResult {
  const [sub, ...rest] = args;
  switch (sub) {
    case "resolve":
      return workflowResolve(rest[0]);
    case "run":
      return workflowRun(rest[0]);
    case "status":
      return workflowStatus(rest);
    case "resume":
      return workflowResume(rest[0]);
    default:
      return simResult(simText(SPECIFY_USAGE, "dim"));
  }
}

function workflowIdProblem(
  id: string | undefined,
  verb: string,
): TermResult | undefined {
  if (id === WORKFLOW_ID) return undefined;
  return simError(
    id
      ? `Error: workflow '${id}' not found. Lab Studio simulates the '${WORKFLOW_ID}' workflow.`
      : `usage: specify workflow ${verb} ${WORKFLOW_ID}`,
  );
}

function workflowResolve(id: string | undefined): TermResult {
  const unknownWorkflow = workflowIdProblem(id, "resolve");
  if (unknownWorkflow) return unknownWorkflow;
  const problems = resolveProblems();
  if (problems.length > 0) return simError(...problems);
  const placed = WORKFLOW_STEPS.filter(
    ([, source]) => source === OVERLAY_SOURCE,
  ).length;
  return simResult(
    simText("Step attribution:", "accent"),
    ...WORKFLOW_STEPS.map(([step, source]) =>
      simText(`  • ${step}: ${source}`),
    ),
    simText(
      `✓ Resolved ${WORKFLOW_ID}: ${WORKFLOW_STEPS.length} steps, ${placed} from ${OVERLAY_SOURCE}.`,
      "success",
    ),
  );
}

function workflowRun(id: string | undefined): TermResult {
  const unknownWorkflow = workflowIdProblem(id, "run");
  if (unknownWorkflow) return unknownWorkflow;
  const { problems } = checkOverlay();
  if (problems.length > 0) return simError(...problems);
  // The earlier gates are taken as approved: the run parks on review-qa, the gate the rework loop uses.
  const run = {
    run_id: RUN_ID,
    workflow_id: WORKFLOW_ID,
    status: "paused",
    current_step_id: "review-qa",
    on_reject: "retry",
  };
  writeWorkspaceFile(runStateFile(RUN_ID), JSON.stringify(run));
  return simResult(simText(describeRun(run), "accent"));
}

function workflowStatus(args: string[]): TermResult {
  const json = args.includes("--json");
  const runId = args.find((a) => !a.startsWith("-"));
  if (runId !== undefined && !isRunId(runId)) {
    return simError(
      `Error: '${runId}' is not a run id (eight hex characters, for example ${RUN_ID}).`,
    );
  }
  const runs: RunState[] = [];
  for (const id of runId === undefined ? listRunIds() : [runId]) {
    const run = readRun(id);
    if (typeof run === "string") return simError(run);
    runs.push(run);
  }
  if (json) {
    return simResult(
      simText(JSON.stringify(runId === undefined ? runs : runs[0], null, 2)),
    );
  }
  if (runs.length === 0) {
    return simResult(
      simText(
        `No workflow runs yet. Start one with: specify workflow run ${WORKFLOW_ID}`,
        "dim",
      ),
    );
  }
  return simResult(...runs.map((run) => simText(describeRun(run), "accent")));
}

function workflowResume(id: string | undefined): TermResult {
  if (id === undefined)
    return simError("usage: specify workflow resume <run-id>");
  if (!isRunId(id)) {
    return simError(
      `Error: '${id}' is not a run id (eight hex characters, for example ${RUN_ID}).`,
    );
  }
  const run = readRun(id);
  if (typeof run === "string") return simError(run);
  if (run.status !== "paused") {
    return simError(
      `Error: run ${id} is ${String(run.status)}, not paused, so there is nothing to resume.`,
    );
  }
  const gate =
    typeof run.current_step_id === "string" ? run.current_step_id : "review-qa";
  // The gate runs again. The bench has no interactive terminal, so a gate returns PAUSED instead of prompting
  // (labs/lab23.md section 23.7), and the run is written back exactly as it was: still paused on the same gate.
  // Answering a gate is the browser runner's job; the bench never approves one, and has no flag that could.
  const paused = { ...run, status: "paused" };
  writeWorkspaceFile(runStateFile(id), `${JSON.stringify(paused, null, 2)}\n`);
  return simResult(
    simText(`Resuming run ${id} at gate ${gate} …`, "dim"),
    simText(
      `Gate ${gate} ran again. With no interactive terminal it returned PAUSED instead of prompting.`,
      "accent",
    ),
    simText(describeRun(paused), "accent"),
    simText(
      "No gate was answered. The browser runner in this lab is where a gate is answered.",
      "dim",
    ),
  );
}
