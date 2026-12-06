import type { ReactNode } from "react";

/**
 * A button for something that may not apply right now. When it does not it stays in the Tab order and says so with
 * aria-disabled, and pressing it does nothing, so a keyboard user is never dropped off it and a screen reader still finds it.
 * `hint` is the id of the line that says why it is not available yet.
 */
export function Action({
  label,
  enabled,
  primary = false,
  hint,
  onPress,
}: {
  label: ReactNode;
  enabled: boolean;
  primary?: boolean;
  hint?: string;
  onPress: () => void;
}): JSX.Element {
  return (
    <button
      type="button"
      className={primary ? "wfr-btn wfr-primary" : "wfr-btn"}
      aria-disabled={enabled ? undefined : true}
      aria-describedby={enabled ? undefined : hint}
      onClick={() => {
        if (enabled) onPress();
      }}
    >
      {label}
    </button>
  );
}
