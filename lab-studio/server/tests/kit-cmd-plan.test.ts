import { describe, expect, it } from "vitest";
import {
  isSessionLine,
  planCmdRun,
  type CmdPlan,
} from "../../client/src/labs/kit/cmd-plan.js";

/**
 * planCmdRun decides whether a Cmd card may run in the terminal's current mode (client/src/labs/content.tsx asks it on
 * "Run it ▸"). A Cmd runs its lines in whatever mode the terminal is in, so a shell line sent in `copilot>` mode would reach
 * live Copilot as a prompt (audit section 2.4). The pure function is tested here, every branch of it; the card's notice and
 * the buttons that act on it are driven in tests/labs/studio-sim-foundation.mjs.
 */

const RUN: CmdPlan = { kind: "run" };
const NEEDS_SHELL: CmdPlan = { kind: "needs-shell" };
const NEEDS_SESSION: CmdPlan = { kind: "needs-session" };

describe("isSessionLine", () => {
  it.each([
    ["/extensions", true],
    ["/exit", true],
    ["  /agent contoso-dev", true],
    ["\t/new", true],
    ["node install.mjs", false],
    ["copilot", false],
    ["echo /not-a-session-line", false],
    ["", false],
  ])("isSessionLine.%j.is%j", (line, expected) => {
    expect(isSessionLine(line)).toBe(expected);
  });
});

describe("planCmdRun in shell mode", () => {
  it("shellMode.aShellFirstLine.runs", () => {
    expect(planCmdRun(["node enterprise-harness-bundle/scripts/install.mjs"], "shell", false)).toEqual(RUN);
  });

  it("shellMode.aSessionFirstLine.needsASession", () => {
    expect(planCmdRun(["/extensions"], "shell", false)).toEqual(NEEDS_SESSION);
    expect(planCmdRun(["  /agent contoso-dev", "write a plan"], "shell", false)).toEqual(NEEDS_SESSION);
  });

  it("shellMode.copilotAsTheFirstLine.runsBecauseItIsAShellLine", () => {
    expect(planCmdRun(["copilot", "/extensions", "/exit"], "shell", false)).toEqual(RUN);
  });
});

describe("planCmdRun in copilot mode", () => {
  it.each([
    ["a node script", "node enterprise-harness-bundle/scripts/install.mjs"],
    ["the specify CLI", "specify preset list"],
    ["the vally CLI", "vally lint"],
    ["copilot itself", "copilot"],
    ["a plain shell command", "ls .github"],
  ])("copilotMode.%s.needsTheShell", (_name, line) => {
    expect(planCmdRun([line], "copilot", false)).toEqual(NEEDS_SHELL);
  });

  it("copilotMode.aSessionFirstLine.runs", () => {
    expect(planCmdRun(["/extensions", "/exit"], "copilot", false)).toEqual(RUN);
  });
});

describe("planCmdRun: only the first line matters", () => {
  it("firstLine.laterLinesThatChangeTheMode.areNotConsulted", () => {
    // The card's own lines move the mode: `/exit` leaves the session, so a shell line after it is fine.
    expect(planCmdRun(["/exit", "node install.mjs"], "copilot", false)).toEqual(RUN);
    // And `copilot` starts one, so a session line after it is fine.
    expect(planCmdRun(["copilot", "/extensions"], "shell", false)).toEqual(RUN);
  });

  it("firstLine.aBadFirstLineWithGoodLaterLines.stillNeedsTheOtherMode", () => {
    expect(planCmdRun(["node install.mjs", "/exit"], "copilot", false)).toEqual(NEEDS_SHELL);
    expect(planCmdRun(["/extensions", "node install.mjs"], "shell", false)).toEqual(NEEDS_SESSION);
  });

  it("firstLine.noLines.runsBecauseThereIsNothingToGuard", () => {
    expect(planCmdRun([], "copilot", false)).toEqual(RUN);
    expect(planCmdRun([], "shell", false)).toEqual(RUN);
  });
});

describe("planCmdRun: a restart card", () => {
  it("restart.inEitherModeWhateverTheFirstLine.alwaysRuns", () => {
    // runRestartSequence types /new inside a session and `copilot` outside one, so it handles both modes.
    for (const mode of ["shell", "copilot"] as const) {
      expect(planCmdRun(["copilot", "/extensions", "/exit"], mode, true)).toEqual(RUN);
      expect(planCmdRun(["node install.mjs"], mode, true)).toEqual(RUN);
      expect(planCmdRun(["/extensions"], mode, true)).toEqual(RUN);
    }
  });
});

describe("planCmdRun does not change what it is given", () => {
  it("planCmdRun.theLines.areNotMutated", () => {
    const lines = Object.freeze(["node install.mjs", "/exit"]);

    expect(planCmdRun(lines, "copilot", false)).toEqual(NEEDS_SHELL);
    expect(lines).toEqual(["node install.mjs", "/exit"]);
  });
});
