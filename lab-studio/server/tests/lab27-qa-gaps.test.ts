import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { resetSandbox, writeWorkspaceFile } from "../src/sandbox.js";
import { commandHistory } from "../src/sim-terminal.js";
import { runVerify } from "../src/verify.js";

/**
 * Two Lab 27 behaviours that no other test would catch if they broke: the panel for paid runs stays off a hosted site, and
 * step 1's Verify names the right next action when the last grade printed no verdicts, or was another step's.
 */

const labs = resolve(dirname(fileURLToPath(import.meta.url)), "../../client/src/labs");

interface LivePanel {
  LiveEvals: ComponentType;
  liveEvalsVisible: (health: { hosted?: boolean; liveEvalsAvailable?: boolean }) => boolean;
}

let panel: LivePanel;

beforeAll(async () => {
  panel = await vi.importActual<LivePanel>(resolve(labs, "lab27-live.tsx"));
});

describe("Lab 27's panel for paid runs", () => {
  it.each([
    ["theLearnersOwnMachine", { hosted: false, liveEvalsAvailable: true }, true],
    ["theHostedSite", { hosted: true, liveEvalsAvailable: false }, false],
    ["aHostedAnswerThatClaimsLiveRuns", { hosted: true, liveEvalsAvailable: true }, false],
    ["anAnswerThatSaysNothing", {}, false],
  ])("isShownOnlyOn.%s", (_where, health, shown) => {
    expect(panel.liveEvalsVisible(health)).toBe(shown);
  });

  it("isNotRenderedBeforeTheStudioHasSaidWhereItRuns", () => {
    expect(renderToStaticMarkup(createElement(panel.LiveEvals))).toBe("");
  });
});

const FIVE = "vally grade -e evals/comparisons/t4-models/eval.yaml --require-pass < evals/fixtures/five-tries.jsonl";
const FIFTEEN = "vally grade -e evals/comparisons/t4-models/eval.yaml --workspace . --output jsonl < evals/fixtures/recorded-live/t4-models/model-haiku/results.jsonl";
const record = (line: string, exitCode: number): void => {
  commandHistory.push({ line, mode: "shell", at: Date.now(), exitCode, real: true });
};

describe("step 1 Verify says what to do next", () => {
  beforeEach(() => {
    resetSandbox();
    commandHistory.length = 0;
  });

  it("aGradeThatPrintedNoVerdicts.asksToReadWhyAndRunItAgain", async () => {
    record(FIVE, 124);
    writeWorkspaceFile("vally-results/last-grade.txt", "Vally timed out after 120 s; retry with a smaller run.");

    expect(await runVerify("lab27/graders", "local")).toMatchObject({
      pass: false,
      message: expect.stringMatching(/printed no verdicts.*run the command above again/),
    });
  });

  it("anotherStepsGradeRanLast.asksForThisStepsCommandAndNotForAnUndoneEdit", async () => {
    record(FIVE, 1);
    record(FIFTEEN, 0);
    writeWorkspaceFile("vally-results/last-grade.txt", Array(15).fill("Score: 100.0% | PASSED (threshold: 100.0%)").join("\n"));

    expect(await runVerify("lab27/graders", "local")).toMatchObject({
      pass: false,
      message: "Run the command above first, and wait for the exit code.",
    });
  });
});
