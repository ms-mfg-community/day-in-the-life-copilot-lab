import {
  useEffect,
  useId,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from "react";
import "./kit.css";

/**
 * "Enlarge ⤢": a button that opens its content in a native modal <dialog>, which Figure and FlowStepper both use.
 *
 * The browser does the hard parts: showModal() makes the rest of the page inert, traps Tab, closes on Esc and puts the dialog
 * in the top layer. What it does not promise in every engine is giving focus back to the button that opened it (Safari does
 * not focus a button on click), so the close event hands focus back explicitly. The content is mounted only while the dialog
 * is open, so every opening starts fresh and a closed dialog costs the page nothing. Nothing here reads the window or the
 * document while rendering: the dialog is reached through a ref, in an effect.
 */

export interface EnlargeProps {
  /** The dialog's accessible name and visible heading. */
  title: string;
  /** What to show, enlarged. */
  children: ReactNode;
}

/** The dialog's heading, its Close button, and the room for the enlarged content. */
function Frame({
  titleId,
  title,
  onClose,
  children,
}: {
  titleId: string;
  title: string;
  onClose: () => void;
  children: ReactNode;
}): JSX.Element {
  return (
    <div className="kit-dialog-frame">
      <div className="kit-dialog-head">
        <h2 className="kit-dialog-title" id={titleId}>
          {title}
        </h2>
        <button type="button" className="kit-dialog-close" onClick={onClose}>
          Close
        </button>
      </div>
      <div className="kit-dialog-body">{children}</div>
    </div>
  );
}

export function Enlarge({ title, children }: EnlargeProps): JSX.Element {
  const [open, setOpen] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();

  // After the content has rendered, so the browser finds a control to focus inside it.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (open && dialog && !dialog.open) dialog.showModal();
  }, [open]);

  const onClosed = (): void => {
    setOpen(false);
    triggerRef.current?.focus();
  };

  // The dialog has no padding of its own, so a click whose target is the dialog itself landed on the backdrop.
  const onBackdropClick = (event: MouseEvent<HTMLDialogElement>): void => {
    if (event.target === event.currentTarget) event.currentTarget.close();
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="kit-enlarge"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        Enlarge ⤢
      </button>
      <dialog
        ref={dialogRef}
        className="kit-dialog"
        aria-labelledby={titleId}
        onClose={onClosed}
        onClick={onBackdropClick}
      >
        {open ? (
          <Frame titleId={titleId} title={title} onClose={() => dialogRef.current?.close()}>
            {children}
          </Frame>
        ) : null}
      </dialog>
    </>
  );
}
