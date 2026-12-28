import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { resetSandbox, SANDBOX_DIR } from "../src/sandbox.js";
import { runVallyCommand } from "../src/vally-runner.js";
import { SHIPPED_ROOT, yaml } from "../src/vally-spec.js";

/** The extra in step 5 of Lab 27 that spends the learner's own credits: who sees it, and whether what it runs can pass at all. */

const labs = resolve(dirname(fileURLToPath(import.meta.url)), "../../client/src/labs");

interface LivePanel {
  LiveEvals: ComponentType;
  liveCommand: (runs: number, model: string) => string;
  liveEvalsVisible: (health: { hosted?: boolean; liveEvalsAvailable?: boolean }) => boolean;
}

interface Staged {
  agent_environment?: { files?: { dest: string }[] };
}

let panel: LivePanel;

beforeAll(async () => {
  panel = await vi.importActual<LivePanel>(resolve(labs, "lab27-live.tsx"));
});

describe("Lab 27's panel for live runs", () => {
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

  it("runsAnEvalThatBringsEveryFileItsRequestsName_soThatARealTryCanPass", () => {
    const path = /-e (\S+)/.exec(panel.liveCommand(1, "claude-haiku-5.5"))?.[1] ?? "no eval file";
    const spec = yaml.parse(readFileSync(resolve(SHIPPED_ROOT, path), "utf8")) as Staged & { stimuli: (Staged & { name: string; prompt: string })[] };

    expect(spec.stimuli).toHaveLength(3);
    for (const { name, prompt, agent_environment } of spec.stimuli) {
      const staged = [...(spec.agent_environment?.files ?? []), ...(agent_environment?.files ?? [])].map((file) => file.dest);
      const named = prompt.match(/[\w.-]+(?:\/[\w.-]+)+\.\w+/g) ?? [];

      expect(named, name).not.toEqual([]);
      expect(staged, name).toEqual(expect.arrayContaining(named));
      expect(staged.filter((file) => file.includes(".mock-executor")), name).toEqual([]);
    }
  });

  it("asksForConsentBeforeThreeTries_andStartsNothing", async () => {
    resetSandbox();
    const [, ...args] = panel.liveCommand(1, "claude-haiku-5.5").split(" ");

    expect(await runVallyCommand({ args, mode: "local", root: SANDBOX_DIR })).toMatchObject({
      exitCode: 403,
      started: false,
      optIn: true,
      estimate: { stimuli: 3, runs: 1, models: 1, trials: 3, judgePasses: 0 },
    });
  });
});
