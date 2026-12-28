import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createElement, type ComponentType, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * The kit's RunOrReplay: with a running workspace the learner runs the real tool; without one they play back what it printed.
 * The rendering is tested here, state by state. The clicks and the focus are in tests/labs/studio-sim-lab27.mjs.
 */

const client = resolve(dirname(fileURLToPath(import.meta.url)), "../../client/src");

interface Run {
  id: string;
  show?: ReactNode;
  ask: string;
  choices: readonly [string, string];
  right: 0 | 1;
  output: string;
  explain: ReactNode;
}

interface Kit {
  RunOrReplay: ComponentType<{ title: string; recorded: string; completesStep?: string; runs: readonly Run[]; children?: ReactNode }>;
  ReplayView: ComponentType<{ runs: readonly Run[]; answers: readonly number[]; seen: number; onAnswer: () => void; onNext: () => void }>;
}

const RUNS: readonly Run[] = [
  { id: "one", show: createElement("p", null, "First exhibit"), ask: "Will it pass?", choices: ["It passes", "It fails"], right: 0, output: "$ tool one\nPASSED", explain: "All parts are there." },
  { id: "two", ask: "And this one?", choices: ["It passes", "It fails"], right: 1, output: "$ tool two\nFAILED", explain: "A part is missing." },
];

let kit: Kit;
let store: { getState: () => unknown; setState: (state: Record<string, unknown>) => void };

beforeAll(async () => {
  kit = await vi.importActual<Kit>(resolve(client, "labs/kit/RunOrReplay.tsx"));
  ({ useStudio: store } = await vi.importActual<{ useStudio: typeof store }>(resolve(client, "store.ts")));
});

afterEach(() => store.setState({ sessionMeta: null }));

/** A static render reads the store's initial state, so the workspace is switched on there. */
function render(running: boolean): string {
  const initial = (store as unknown as { getInitialState: () => Record<string, unknown> }).getInitialState();
  const before = initial.sessionMeta;
  initial.sessionMeta = running ? { active: false } : null;
  try {
    return renderToStaticMarkup(
      createElement(kit.RunOrReplay, { title: "Two runs", recorded: "This is what the tool printed.", completesStep: "lab99/x", runs: RUNS }, createElement("p", null, "Run the real tool")),
    );
  } finally {
    initial.sessionMeta = before;
  }
}

const view = (answers: readonly number[], seen: number): string =>
  renderToStaticMarkup(createElement(kit.ReplayView, { runs: RUNS, answers, seen, onAnswer: () => undefined, onNext: () => undefined }));

describe("RunOrReplay picks the real tool or its recording", () => {
  it("withoutAWorkspace.playsTheRecordingAndNeverCallsItSimulated", () => {
    const html = render(false);

    expect(html).toContain('<span class="badge recorded">recorded</span>');
    expect(html).not.toMatch(/simulated/i);
    expect(html).toContain("This is what the tool printed.");
    expect(html).not.toContain("Run the real tool");
  });

  it("withoutAWorkspace.saysWhatItTakesToRunItAndOffersNoSwitchThatWouldFail", () => {
    const html = render(false);

    expect(html).toContain("sign in with a GitHub account that has Copilot");
    expect(html).not.toContain("Run it yourself</button>");
  });

  it("withAWorkspace.leadsWithTheRealToolAndKeepsTheRecordingOneClickAway", () => {
    const html = render(true);

    expect(html).toContain("Run the real tool");
    expect(html).not.toContain("badge recorded");
    expect(html).toMatch(/aria-pressed="true"[^>]*>Run it yourself</);
    expect(html).toMatch(/aria-pressed="false"[^>]*>Play back a recording</);
  });
});

describe("ReplayView asks before it shows", () => {
  it("start.showsTheExhibitAndTheQuestionButNotTheOutputOrItsMeaning", () => {
    const html = view([], 0);

    expect(html).toContain("1 of 2");
    expect(html).toContain("First exhibit");
    expect(html).toContain("Will it pass?");
    expect(html).not.toContain("PASSED");
    expect(html).not.toContain("All parts are there.");
  });

  it.each([
    ["aRightAnswer", 0, "Right."],
    ["aWrongAnswer", 1, "Not quite."],
  ])("afterAnAnswer.%s.showsWhatWasPrintedAndWhy", (_name, answer, verdict) => {
    const html = view([answer], 0);

    expect(html).toContain(verdict);
    expect(html).toContain("$ tool one\nPASSED");
    expect(html).toContain("All parts are there.");
    expect(html).toContain("Next ▸");
    expect(html, "the next question waits for Next").not.toContain("And this one?");
  });

  it("next.asksTheSecondQuestionWithoutTheFirstOutput", () => {
    const html = view([0], 1);

    expect(html).toContain("2 of 2");
    expect(html).toContain("And this one?");
    expect(html).not.toContain("PASSED");
  });

  it("end.showsTheWholeRecordingInOrderWithEveryExplanation", () => {
    const html = view([0, 0], 2);

    expect(html).toContain("$ tool one\nPASSED\n$ tool two\nFAILED");
    expect(html).toContain("All parts are there.");
    expect(html).toContain("A part is missing.");
    expect(html).not.toContain("<button");
  });

  it("output.isAScrollableRegionTheKeyboardCanReach", () => {
    expect(view([0], 0)).toMatch(/<pre class="replay-term" role="region" aria-label="[^"]+" tabindex="0">/);
  });
});
