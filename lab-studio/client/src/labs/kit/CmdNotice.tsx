import type { RefObject } from "react";
import "./kit.css";

/**
 * The amber notice a Cmd card shows when it refuses to run in the terminal's current mode (see ./cmd-plan), with the one
 * button that fixes it. Nothing has been sent to the terminal when this appears. It says what is wrong in words; the amber
 * is only its colour.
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

export const SWITCH_FAILED_TEXT =
  "Could not switch modes — nothing from this card ran. Check the terminal and try again.";

export function CmdNotice({
  kind,
  busy,
  failed,
  confirmRef,
  onConfirm,
}: {
  kind: CmdRefusal;
  /** The terminal is working, so the fix has to wait. */
  busy: boolean;
  /** The previous switch attempt failed, so nothing from the card ran. */
  failed?: boolean;
  confirmRef?: RefObject<HTMLButtonElement>;
  onConfirm: () => void;
}): JSX.Element {
  const copy = COPY[kind];
  const handleClick = (): void => {
    if (!busy) onConfirm();
  };
  return (
    <div className="cmd-notice" role="status" aria-live="polite">
      <span className="cmd-notice-text">{failed ? SWITCH_FAILED_TEXT : copy.text}</span>
      <button
        ref={confirmRef}
        type="button"
        className="action run"
        aria-disabled={busy ? true : undefined}
        onClick={handleClick}
      >
        {copy.button}
      </button>
    </div>
  );
}
