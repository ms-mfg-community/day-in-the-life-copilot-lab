import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createElement, type ComponentType, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  ANNOUNCE_GAP_MS,
  createAnnouncer,
  type Scheduler,
} from "../../client/src/labs/kit/announcer.js";

/**
 * SimFrame and useSim (client/src/labs/kit). The announcer is pure and is driven here with a fake scheduler. The frame itself
 * is rendered to static markup, the way phase6-rendered renders every step body: in this Node environment there is no window
 * and no document, so a render that reached for either would throw. What needs a browser (complete(), Reset, the live region
 * speaking) is driven in kit.spec.ts.
 */

const here = dirname(fileURLToPath(import.meta.url));
const client = resolve(here, "../../client/src");

interface Task {
  run: () => void;
  delayMs: number;
  live: boolean;
}

/** A scheduler that runs nothing until told to, so a test controls exactly when the gap has passed. */
function fakeScheduler(): { scheduler: Scheduler; tasks: Task[]; advance: () => void } {
  const tasks: Task[] = [];
  return {
    tasks,
    scheduler: {
      set: (run, delayMs) => {
        const task = { run, delayMs, live: true };
        tasks.push(task);
        return task;
      },
      clear: (handle) => {
        (handle as Task).live = false;
      },
    },
    advance: () => {
      for (const task of tasks.filter((candidate) => candidate.live)) {
        task.live = false;
        task.run();
      }
    },
  };
}

function announcerWithLog(): ReturnType<typeof fakeScheduler> & {
  shown: string[];
  announcer: ReturnType<typeof createAnnouncer>;
} {
  const fake = fakeScheduler();
  const shown: string[] = [];
  return {
    ...fake,
    shown,
    announcer: createAnnouncer((text) => shown.push(text), fake.scheduler),
  };
}

describe("the announcer", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("announce.aMessage.clearsTheRegionThenSetsItAfterTheGap", () => {
    const { announcer, shown, tasks, advance } = announcerWithLog();

    announcer.announce("Counted.");
    expect(shown).toEqual([""]);
    expect(tasks.map((task) => task.delayMs)).toEqual([ANNOUNCE_GAP_MS]);
    advance();

    expect(shown).toEqual(["", "Counted."]);
  });

  it("announce.theSameMessageTwice.clearsTheRegionBetweenSoItIsReadAgain", () => {
    const { announcer, shown, advance } = announcerWithLog();

    announcer.announce("Counted.");
    advance();
    announcer.announce("Counted.");
    advance();

    expect(shown).toEqual(["", "Counted.", "", "Counted."]);
  });

  it("announce.messagesWhileOneIsPending.areJoinedInOrderIntoOneReading", () => {
    const { announcer, shown, tasks, advance } = announcerWithLog();

    announcer.announce("All done.");
    announcer.announce("Step complete.");
    expect(tasks).toHaveLength(1);
    advance();

    expect(shown).toEqual(["", "All done. Step complete."]);
  });

  it("announce.anEmptyMessage.isIgnored", () => {
    const { announcer, shown, tasks } = announcerWithLog();

    announcer.announce("");

    expect(shown).toEqual([]);
    expect(tasks).toEqual([]);
  });

  it("dispose.whileOneIsPending.dropsItAndLeavesTheAnnouncerUsable", () => {
    const { announcer, shown, advance } = announcerWithLog();

    announcer.announce("Lost.");
    announcer.dispose();
    advance();
    expect(shown).toEqual([""]);
    announcer.announce("Kept.");
    advance();

    expect(shown).toEqual(["", "", "Kept."]);
  });

  it("announce.withTheDefaultScheduler.usesRealTimers", () => {
    vi.useFakeTimers();
    const shown: string[] = [];
    const announcer = createAnnouncer((text) => shown.push(text));

    announcer.announce("Counted.");
    vi.advanceTimersByTime(ANNOUNCE_GAP_MS - 1);
    expect(shown).toEqual([""]);
    vi.advanceTimersByTime(1);

    expect(shown).toEqual(["", "Counted."]);
  });
});

interface SimModule {
  SimFrame: ComponentType<{
    title: string;
    completesStep?: string;
    intro?: ReactNode;
    onReset?: () => void;
    children: ReactNode;
  }>;
  useSim: () => {
    announce: (message: string) => void;
    complete: () => void;
    completed: boolean;
  };
}

describe("SimFrame, rendered without a browser", () => {
  let sim: SimModule;
  let Probe: ComponentType;

  beforeAll(async () => {
    sim = await vi.importActual<SimModule>(resolve(client, "labs/kit/SimFrame.tsx"));
    Probe = function ProbeChild() {
      const { completed } = sim.useSim();
      return createElement("output", null, `completed:${String(completed)}`);
    };
  });

  const frame = (props: { completesStep?: string; intro?: ReactNode } = {}): string =>
    renderToStaticMarkup(
      createElement(sim.SimFrame, {
        title: "Try the lockdown",
        ...props,
        children: createElement(Probe),
      }),
    );

  it("render.inANodeEnvironment.touchesNeitherWindowNorDocument", () => {
    // If the render reached for either, it would throw here, so this is what makes the next tests a proof.
    const globals = globalThis as Record<string, unknown>;
    expect(globals.window).toBeUndefined();
    expect(globals.document).toBeUndefined();
    expect(() => frame({ completesStep: "lab99/x" })).not.toThrow();
  });

  it("render.theFrame.isASectionLabelledByItsTitle", () => {
    const html = frame();
    const labelledBy = /<section class="sim-frame" aria-labelledby="([^"]+)">/.exec(html)?.[1];

    expect(labelledBy).toBeDefined();
    expect(html).toContain(`<h2 class="sim-title" id="${labelledBy}">Try the lockdown</h2>`);
  });

  it("render.theHeader.carriesTheSimulatedBadgeAndAReset", () => {
    const html = frame();

    expect(html).toContain('<span class="badge sim">simulated</span>');
    expect(html).toContain('<button type="button" class="sim-reset">Reset ↺</button>');
  });

  it("render.theLiveRegion.isPoliteAndAlwaysPresent", () => {
    expect(frame()).toContain('<div class="sim-live" role="status" aria-live="polite" aria-atomic="true"></div>');
  });

  it("render.theFooter.makesTheOneLinePromiseForUnboundAndBoundFrames", () => {
    expect(frame()).toContain(
      '<p class="sim-foot">Simulated in your browser — nothing is installed, sent to GitHub or saved.</p>',
    );
    expect(frame({ completesStep: "lab99/x" })).toContain(
      '<p class="sim-foot">Simulated in your browser — nothing is installed or sent to GitHub; only step progress is saved in this browser.</p>',
    );
  });

  it("render.beforeCompletion.showsNoChipAndGivesChildrenCompletedFalse", () => {
    const html = frame({ completesStep: "lab99/x" });

    expect(html).not.toContain("Step complete");
    expect(html).toContain("<output>completed:false</output>");
  });

  it("render.anIntro.appearsUnderTheHeaderAndAboveTheSimulation", () => {
    const html = frame({ intro: "Try an unapproved marketplace." });

    expect(html.indexOf("Try an unapproved marketplace.")).toBeGreaterThan(html.indexOf("sim-head"));
    expect(html.indexOf("Try an unapproved marketplace.")).toBeLessThan(html.indexOf("completed:false"));
  });

  it("useSim.outsideAFrame.isInertSoASimulationRendersAlone", () => {
    const Alone = function AloneChild() {
      const api = sim.useSim();
      api.announce("Nobody is listening.");
      api.complete();
      return createElement("output", null, `completed:${String(api.completed)}`);
    };

    expect(renderToStaticMarkup(createElement(Alone))).toBe("<output>completed:false</output>");
    expect(renderToStaticMarkup(createElement(Probe))).toBe("<output>completed:false</output>");
  });
});
