import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  insertFile,
  openWorkspaceFile,
  runRestartSequence,
  runSequence,
} from "../controller";
import { useStudio } from "../store";
import { CmdNotice, SWITCH_FAILED_TEXT, type CmdRefusal } from "./kit/CmdNotice";
import { planCmdRun, runAfterSwitch } from "./kit/cmd-plan";

/** Building blocks the lab manuals are written with. */

export function Note({
  children,
  tone,
}: {
  children: ReactNode;
  tone?: "sim" | "warn";
}): JSX.Element {
  return (
    <div
      className={`note${tone === "sim" ? " sim-note" : tone === "warn" ? " warn" : ""}`}
    >
      {children}
    </div>
  );
}

export function Badge({
  kind,
}: {
  kind: "live" | "sim" | "read" | "recorded";
}): JSX.Element {
  const label =
    kind === "live"
      ? "live · real Copilot"
      : kind === "sim"
        ? "simulated"
        : kind === "recorded"
          ? "recorded"
          : "reading";
  return <span className={`badge ${kind}`}>{label}</span>;
}

/**
 * A command card: shows the command, runs it in the bench terminal.
 * With `restart`, a leading `copilot` line becomes a session restart — the
 * studio types `/new` when a session is already running, `copilot` otherwise.
 * A card that would run in the wrong mode (shell lines inside a Copilot
 * session, or session lines in the shell) sends nothing and says how to get
 * there; see ./kit/cmd-plan.
 */
export function Cmd({
  lines,
  label,
  restart,
}: {
  lines: string[];
  label?: string;
  restart?: boolean;
}): JSX.Element {
  const busy = useStudio((s) => s.termBusy || s.copilotBusy);
  const mode = useStudio((s) => s.termMode);
  const setBenchTab = useStudio((s) => s.setBenchTab);
  const runBtnRef = useRef<HTMLButtonElement>(null);
  const confirmBtnRef = useRef<HTMLButtonElement>(null);
  const [refused, setRefused] = useState<CmdRefusal | null>(null);
  const [switchFailed, setSwitchFailed] = useState(false);
  const [statusMsg, setStatusMsg] = useState("");
  const plan = planCmdRun(lines, mode, Boolean(restart));
  // The notice belongs to the click that was refused: once the terminal is in a mode this card runs in, it goes.
  useEffect(() => {
    if (plan.kind === "run") {
      setRefused(null);
      setSwitchFailed(false);
    }
  }, [plan.kind]);
  // The notice's button switches the terminal's mode and runs the card, unless the switch did not take: see runAfterSwitch.
  const confirm = (kind: CmdRefusal): void => {
    if (busy) return;
    setBenchTab("terminal");
    setSwitchFailed(false);
    void runAfterSwitch(kind === "needs-shell" ? "/exit" : "copilot", lines, {
      run: runSequence,
      mode: () => useStudio.getState().termMode,
    }).then((ran) => {
      if (ran) {
        setSwitchFailed(false);
        setStatusMsg("Switched mode and ran the card.");
        requestAnimationFrame(() => runBtnRef.current?.focus());
      } else {
        setSwitchFailed(true);
        setStatusMsg(SWITCH_FAILED_TEXT);
        requestAnimationFrame(() => confirmBtnRef.current?.focus());
      }
    });
  };
  const run = (): void => {
    if (plan.kind !== "run") {
      setRefused(plan.kind);
      setSwitchFailed(false);
      setStatusMsg(
        plan.kind === "needs-shell"
          ? "Not sent: you're inside a Copilot session. Use Exit the session and run to switch first."
          : "Not sent: this card runs inside a Copilot session. Use Start a session and run to switch first.",
      );
      return;
    }
    setBenchTab("terminal");
    if (restart) {
      void runRestartSequence(lines.filter((l) => l !== "copilot"));
    } else {
      void runSequence(lines);
    }
  };
  return (
    <div className="snippet">
      <div className="snippet-head">
        <span>{label ?? "terminal"}</span>
        {restart ? (
          <span>restarts the session — /new if one is running</span>
        ) : null}
      </div>
      <pre>
        {lines
          .map((l) => (l.trimStart().startsWith("/") ? `copilot> ${l}` : `$ ${l}`))
          .join("\n")}
      </pre>
      <div className="card-actions">
        <button ref={runBtnRef} className="action run" disabled={busy} onClick={run}>
          Run it ▸
        </button>
      </div>
      {refused !== null && plan.kind === refused ? (
        <CmdNotice
          kind={refused}
          busy={busy}
          failed={switchFailed}
          confirmRef={confirmBtnRef}
          onConfirm={() => confirm(refused)}
        />
      ) : null}
      <div className="cmd-live" role="status" aria-live="polite" aria-atomic="true">
        {statusMsg}
      </div>
    </div>
  );
}

/** A Copilot prompt card: ensures a session, optionally selects an agent, sends the prompt. */
export function PromptCard({
  prompt,
  agent,
  label,
}: {
  prompt: string;
  agent?: string;
  label?: string;
}): JSX.Element {
  const busy = useStudio((s) => s.termBusy || s.copilotBusy);
  const mode = useStudio((s) => s.termMode);
  const meta = useStudio((s) => s.sessionMeta);
  const setBenchTab = useStudio((s) => s.setBenchTab);

  const run = (): void => {
    setBenchTab("terminal");
    const lines: string[] = [];
    if (mode === "shell") lines.push("copilot");
    if (agent && meta?.selectedAgent !== agent) lines.push(`/agent ${agent}`);
    lines.push(prompt);
    void runSequence(lines);
  };

  return (
    <div className="snippet">
      <div className="snippet-head">
        <span>
          {label ??
            (agent ? `copilot session · agent: ${agent}` : "copilot session")}
        </span>
        <span style={{ color: "#6aa5f5" }}>live</span>
      </div>
      <pre>{prompt}</pre>
      <div className="card-actions">
        <button className="action run" disabled={busy} onClick={run}>
          Send to Copilot ▸
        </button>
      </div>
    </div>
  );
}

/** A file-creation/edit card: open in the Files tab, or write it in one click. */
export function FileCard({
  path,
  content,
  label,
  mode = "create",
  folded,
}: {
  path: string;
  content: string;
  label?: string;
  mode?: "create" | "replace";
  /** Show the path and keep the file's text folded, for a step that uses the file more than it teaches it. */
  folded?: boolean;
}): JSX.Element {
  const [inserted, setInserted] = useState(false);
  const [problem, setProblem] = useState("");
  const insert = (): void => {
    setProblem("");
    insertFile(path, content.endsWith("\n") ? content : content + "\n")
      .then(() => setInserted(true))
      .catch((error: unknown) =>
        setProblem(error instanceof Error ? error.message : String(error)),
      );
  };
  return (
    <div className="snippet">
      <div className="snippet-head">
        <span>{label ?? path}</span>
        <span>{mode === "create" ? "new file" : "full file contents"}</span>
      </div>
      {folded ? (
        <details className="file-fold">
          <summary>{path}</summary>
          <pre>{content}</pre>
        </details>
      ) : (
        <pre>{content}</pre>
      )}
      <div className="card-actions">
        <button className="action run" onClick={insert}>
          {inserted ? "Written ✓" : "Insert for me ▸"}
        </button>
        <button
          className="action ghost"
          onClick={() => void openWorkspaceFile(path, content)}
        >
          Open in Files
        </button>
      </div>
      {problem ? (
        <p className="write-problem" role="alert">
          {problem}
        </p>
      ) : null}
    </div>
  );
}

/** Static code/snippet display without actions. */
export function Snippet({
  title,
  children,
}: {
  title?: string;
  children: string;
}): JSX.Element {
  return (
    <div className="snippet">
      {title ? (
        <div className="snippet-head">
          <span>{title}</span>
        </div>
      ) : null}
      <pre>{children}</pre>
    </div>
  );
}

export function OpenFileButton({
  path,
  children,
}: {
  path: string;
  children?: ReactNode;
}): JSX.Element {
  return (
    <button
      className="action paper"
      style={{ margin: "4px 0" }}
      onClick={() => void openWorkspaceFile(path)}
    >
      {children ?? `Open ${path}`}
    </button>
  );
}

/**
 * A knowledge check. For read-only steps the quiz IS the verification:
 * answering correctly marks the step complete.
 */
export function Quiz({
  stepKey,
  question,
  options,
  correct,
  explain,
}: {
  stepKey?: string;
  question: string;
  options: string[];
  correct: number;
  explain: string;
}): JSX.Element {
  const [picked, setPicked] = useState<number | null>(null);
  const [checked, setChecked] = useState(false);
  const markDone = useStudio((s) => s.markDone);
  const isRight = picked === correct;
  return (
    <div className="quiz">
      <div className="quiz-q">{question}</div>
      {options.map((option, i) => (
        <label key={i}>
          <input
            type="radio"
            name={stepKey ?? question}
            checked={picked === i}
            onChange={() => {
              setPicked(i);
              setChecked(false);
            }}
          />
          <span>{option}</span>
        </label>
      ))}
      <div className="card-actions" style={{ background: "none", borderTop: "none", padding: "8px 0 0" }}>
        <button
          className="action verify"
          disabled={picked === null}
          onClick={() => {
            setChecked(true);
            if (picked === correct && stepKey) markDone(stepKey);
          }}
        >
          Check answer ▸
        </button>
      </div>
      {checked ? (
        <div className={`quiz-result ${isRight ? "ok" : "no"}`}>
          {isRight ? `✓ Right. ${explain}` : "✕ Not quite — think it through and try again."}
        </div>
      ) : null}
    </div>
  );
}

/** Opens the bench's GitHub tab. */
export function GitHubTabButton({ children }: { children?: ReactNode }): JSX.Element {
  const setBenchTab = useStudio((s) => s.setBenchTab);
  return (
    <button className="action paper" style={{ margin: "4px 0" }} onClick={() => setBenchTab("github")}>
      {children ?? "Open the GitHub tab"}
    </button>
  );
}

/** Interactive diagrams: click or arrow-key through the nodes of a span tree or a pipeline. */
export { PipelineDiagram, SpanTreeDiagram } from "./interactive-diagram";
