/**
 * The polite live region's message queue, as a pure scheduler.
 *
 * A live region is only read when its text changes, so saying the same thing twice ("Simulation reset." after a
 * second Reset) needs the region cleared first and set again a moment later. Messages that arrive while that
 * moment is pending are joined and read together, so a simulation that announces its outcome and then completes
 * its step is heard saying both, not just the last.
 *
 * Nothing here touches React or the DOM, so the manual's step bodies stay server-renderable and the server's
 * tests can drive it with a fake scheduler.
 */

/** How long the region stays empty between the clear and the new text. */
export const ANNOUNCE_GAP_MS = 60;

export interface Scheduler {
  set: (run: () => void, delayMs: number) => unknown;
  clear: (handle: unknown) => void;
}

export interface Announcer {
  /** Say `message` through the region. An empty message is ignored. */
  announce: (message: string) => void;
  /** Drop anything still waiting. The announcer stays usable. */
  dispose: () => void;
}

const timers: Scheduler = {
  set: (run, delayMs) => setTimeout(run, delayMs),
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

/** `show` receives the region's whole text each time it changes: "" to clear it, then the joined messages. */
export function createAnnouncer(
  show: (text: string) => void,
  scheduler: Scheduler = timers,
): Announcer {
  let pending: readonly string[] = [];
  let handle: unknown;
  let waiting = false;

  const flush = (): void => {
    const text = pending.join(" ");
    pending = [];
    waiting = false;
    show(text);
  };

  return {
    announce(message: string): void {
      if (message === "") return;
      pending = [...pending, message];
      if (waiting) return;
      waiting = true;
      show("");
      handle = scheduler.set(flush, ANNOUNCE_GAP_MS);
    },
    dispose(): void {
      if (waiting) scheduler.clear(handle);
      pending = [];
      waiting = false;
    },
  };
}
