import { useId, type ReactNode } from "react";

/** The console's controls: a button that is on or off, and a labelled group of them. */

/**
 * The state is aria-pressed, a filled dot and a darker fill: never colour alone. `accessibleName` is for a button whose visible
 * label is a short form of what it stands for; it always contains the visible label, so the name is never a different word.
 */
export function Choice({
  pressed,
  onPress,
  accessibleName,
  children,
}: {
  pressed: boolean;
  onPress: () => void;
  accessibleName?: string;
  children: string;
}): JSX.Element {
  return (
    <button type="button" className="qc-choice" aria-pressed={pressed} aria-label={accessibleName} onClick={onPress}>
      {children}
    </button>
  );
}

/** A labelled group of choices, with an optional line of help under it. */
export function ChoiceSet({ label, hint, children }: { label: string; hint?: string; children: ReactNode }): JSX.Element {
  const labelId = useId();
  return (
    <div className="qc-set">
      <span className="qc-label" id={labelId}>
        {label}
      </span>
      <div className="qc-group" role="group" aria-labelledby={labelId}>
        {children}
      </div>
      {hint ? <span className="qc-hint">{hint}</span> : null}
    </div>
  );
}
