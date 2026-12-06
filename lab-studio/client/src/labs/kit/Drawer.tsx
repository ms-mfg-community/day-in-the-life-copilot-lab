import type { ReactNode } from "react";
import "./kit.css";

/**
 * Collapsed-by-default containers for what a step needs to have and a learner does not need to read first:
 * full file listings, reference tables, the optional signed-in bench cards. They are native <details>, so the
 * keyboard (Enter and Space on the summary), the disclosure triangle and find-in-page work with no script, and
 * the content stays in the DOM, where the tests that look for a FileCard or a Cmd by prop still find it.
 */

function DrawerShell({
  className,
  summary,
  children,
}: {
  className: string;
  summary: ReactNode;
  children: ReactNode;
}): JSX.Element {
  return (
    <details className={className}>
      <summary>{summary}</summary>
      {children}
    </details>
  );
}

/** A closed drawer: the summary is always visible, what is inside opens on demand. */
export function Drawer({
  title,
  children,
}: {
  title: ReactNode;
  children: ReactNode;
}): JSX.Element {
  return (
    <DrawerShell className="kit-drawer" summary={title}>
      {children}
    </DrawerShell>
  );
}

/** What every step's bench drawer says, so a learner meets the same words in every lab. */
export const BENCH_DRAWER_SUMMARY =
  "Optional · practice on the signed-in bench (Insert, Run it, Verify)";

/**
 * A Drawer for the step's existing FileCards and Cmd, which keep working exactly as before once it is open.
 * A step holds at most one.
 */
export function BenchDrawer({ children }: { children: ReactNode }): JSX.Element {
  return (
    <DrawerShell className="kit-drawer bench-drawer" summary={BENCH_DRAWER_SUMMARY}>
      <p className="bench-drawer-hint">
        Use Insert and Run it here; the optional Verify card sits below this step when offered.
      </p>
      {children}
    </DrawerShell>
  );
}
