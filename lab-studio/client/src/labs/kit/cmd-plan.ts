/**
 * Whether a Cmd card can run in the terminal's current mode, as a pure function.
 *
 * A Cmd runs its lines in whatever mode the terminal is in. In the Copilot session's `copilot>` mode a shell line such as
 * `specify preset list`, `node install.mjs` or `vally lint` is not a command at all: it is sent to live Copilot as a prompt.
 * So the card asks first. A slash line (after trimming) is a session line; any other line, `copilot` included, is a shell
 * line. Only the first line matters, because the lines after it change the mode themselves (`copilot` starts a session,
 * `/exit` leaves it). A card marked `restart` is always allowed: the studio types `/new` when a session is open and
 * `copilot` when it is not, so it handles both modes. When the card asks first, its notice's button switches the mode and then
 * runs the card (`runAfterSwitch`), and runs nothing if the switch did not take.
 *
 * Nothing here touches React, the DOM or an import, so the manual's step bodies stay server-renderable and the server's tests
 * call it directly.
 */

export type CmdPlan =
  | { kind: "run" }
  | { kind: "needs-shell" }
  | { kind: "needs-session" };

/** A line the Copilot session answers itself: a slash command. */
export const isSessionLine = (line: string): boolean => line.trim().startsWith("/");

export function planCmdRun(
  lines: readonly string[],
  mode: "shell" | "copilot",
  restart: boolean,
): CmdPlan {
  const first = lines[0];
  if (restart || first === undefined) return { kind: "run" };
  if (mode === "copilot" && !isSessionLine(first)) return { kind: "needs-shell" };
  if (mode === "shell" && isSessionLine(first)) return { kind: "needs-session" };
  return { kind: "run" };
}

/** What the notice's button needs of the terminal: to run lines one after another, and to say which mode it is in now. */
export interface CmdTerminal {
  run: (lines: string[]) => Promise<void>;
  mode: () => "shell" | "copilot";
}

/**
 * The notice's button: run `switchLine` (`/exit` or `copilot`), then the card's own lines, but only if the switch took. A line
 * that fails is reported in the terminal and the terminal carries on without changing its mode, so lines sent regardless would
 * run in the mode the card just refused: shell lines typed to live Copilot as prompts. So the mode is read once the switch has
 * finished, and nothing more is sent unless the card can run in it. Resolves to whether the card's lines were sent.
 */
export async function runAfterSwitch(
  switchLine: string,
  lines: readonly string[],
  terminal: CmdTerminal,
): Promise<boolean> {
  await terminal.run([switchLine]);
  if (planCmdRun(lines, terminal.mode(), false).kind !== "run") return false;
  await terminal.run([...lines]);
  return true;
}
