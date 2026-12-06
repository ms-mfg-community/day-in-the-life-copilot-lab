import "./kit.css";

/**
 * The amber notice a Cmd card shows when it refuses to run in the terminal's current mode (see ./cmd-plan), with the one
 * button that fixes it. Nothing has been sent to the terminal when this appears. It is a polite status region, and it says what
 * is wrong in words; the amber is only its colour.
 */

export type CmdRefusal = "needs-shell" | "needs-session";

const COPY: Readonly<Record<CmdRefusal, { text: string; button: string }>> = {
  "needs-shell": {
    text: "You're inside a Copilot session, and this card runs shell commands.",
    button: "Exit the session and run ▸",
  },
  "needs-session": {
    text: "This card runs inside a Copilot session.",
    button: "Start a session and run ▸",
  },
};

export function CmdNotice({
  kind,
  busy,
  onConfirm,
}: {
  kind: CmdRefusal;
  /** The terminal is working, so the fix has to wait. */
  busy: boolean;
  onConfirm: () => void;
}): JSX.Element {
  const copy = COPY[kind];
  return (
    <div className="cmd-notice" role="status" aria-live="polite">
      <span className="cmd-notice-text">{copy.text}</span>
      <button type="button" className="action run" disabled={busy} onClick={onConfirm}>
        {copy.button}
      </button>
    </div>
  );
}
