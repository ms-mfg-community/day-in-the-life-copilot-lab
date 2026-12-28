import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";

/**
 * The completion cards under a step (client/src/components/Manual.tsx). A step whose core is a simulation completes
 * in the browser (`simCompletes`), so an anonymous visitor who cannot run Verify is never stuck: the sim-done card
 * says where they stand, and a verifyId becomes an optional signed-in bench check. A step without `simCompletes`
 * keeps today's cards, byte for byte.
 */

const here = dirname(fileURLToPath(import.meta.url));
const client = resolve(here, "../../client/src");

interface StepShape {
  verifyId?: string;
  quiz?: boolean;
  simCompletes?: boolean;
  runsForReal?: boolean;
}

interface VerifyResult {
  pass: boolean;
  message: string;
}

interface CardsModule {
  completionCards: (step: StepShape, workspaceRunning?: boolean) => string[];
  SimDoneCardView: ComponentType<{ done: boolean; recorded?: boolean }>;
  VerifyCardView: ComponentType<{
    done: boolean;
    optional?: boolean;
    recorded?: boolean;
    result: VerifyResult | null;
    checking: boolean;
    onCheck: () => void;
  }>;
}

let cards: CardsModule;

beforeAll(async () => {
  // The real component module, through Vite, as phase6-rendered does for the labs.
  cards = await vi.importActual<CardsModule>(resolve(client, "components/Manual.tsx"));
});

const never = (): void => undefined;

function verifyCard(props: {
  done?: boolean;
  optional?: boolean;
  result?: VerifyResult | null;
  checking?: boolean;
}): string {
  return renderToStaticMarkup(
    createElement(cards.VerifyCardView, {
      done: props.done ?? false,
      optional: props.optional,
      result: props.result ?? null,
      checking: props.checking ?? false,
      onCheck: never,
    }),
  );
}

const simDone = (done: boolean): string =>
  renderToStaticMarkup(createElement(cards.SimDoneCardView, { done }));

describe("completionCards: the cards a step shows, in order", () => {
  it.each<[string, StepShape, string[]]>([
    ["a simulation with an optional bench check", { simCompletes: true, verifyId: "lab99/x" }, ["sim-done", "verify-optional"]],
    ["a simulation alone", { simCompletes: true }, ["sim-done"]],
    ["a verified step", { verifyId: "lab99/x" }, ["verify"]],
    ["a quiz step, which completes by its quiz", { quiz: true }, []],
    ["a read-only step", {}, ["mark-read"]],
  ])("completionCards.%s", (_name, step, expected) => {
    expect(cards.completionCards(step)).toEqual(expected);
  });

  it("completionCards.aStepThatIsNotSimCompleted.ignoresSimCompletesFalse", () => {
    expect(cards.completionCards({ simCompletes: false, verifyId: "lab99/x" })).toEqual(["verify"]);
    expect(cards.completionCards({ simCompletes: false })).toEqual(["mark-read"]);
  });
});

describe("a step that leads with the real tool", () => {
  const step: StepShape = { simCompletes: true, runsForReal: true, verifyId: "lab99/x" };

  it("completionCards.withAWorkspace.asksToCheckTheRealRunAndNothingElse", () => {
    expect(cards.completionCards(step, true)).toEqual(["verify"]);
  });

  it("completionCards.withoutAWorkspace.completesByTheRecordingAndOffersNoVerifyThatWouldFail", () => {
    expect(cards.completionCards(step, false)).toEqual(["sim-done"]);
    expect(cards.completionCards(step)).toEqual(["sim-done"]);
  });

  it("simDone.forARecording.asksToPlayItAndNeverSaysSimulation", () => {
    const html = renderToStaticMarkup(createElement(cards.SimDoneCardView, { done: false, recorded: true }));

    expect(html).toContain("Play the recording to the end to complete this step.");
    expect(html).not.toMatch(/simulation/i);
  });

  it("verify.whenTheRecordingCompletedTheStep.saysCompleteAndDoesNotClaimItWasVerified", () => {
    const html = renderToStaticMarkup(createElement(cards.VerifyCardView, { done: true, recorded: true, result: null, checking: false, onCheck: never }));

    expect(html).toContain("Step complete ✓");
    expect(html).not.toContain("Step verified");
    expect(html).toContain(">Verify ▸</button>");
    expect(html).not.toContain("Verify again");
  });
});

describe("the sim-done card", () => {
  it("simDone.beforeTheSimulationFinishes.asksForIt", () => {
    const html = simDone(false);

    expect(html).toContain("Finish the simulation above to complete this step.");
    expect(html).not.toContain("Step complete");
    expect(html).toContain('class="verify-card"');
  });

  it("simDone.afterTheSimulationFinishes.saysTheStepIsComplete", () => {
    const html = simDone(true);

    expect(html).toContain("Step complete ✓");
    expect(html).not.toContain("Finish the simulation");
    expect(html).toContain('class="verify-card pass"');
  });

  it("simDone.inEitherState.hasNoButton", () => {
    expect(simDone(false)).not.toContain("<button");
    expect(simDone(true)).not.toContain("<button");
  });
});

describe("the optional Verify card", () => {
  const PASS: VerifyResult = { pass: true, message: "Workflow overlay verified." };
  const FAIL: VerifyResult = { pass: false, message: "Insert the card first." };
  const HEADER = "Optional: check your work in the workspace";

  it("optionalVerify.beforeItIsRun.readsVerifyAndNamesItselfOptional", () => {
    const html = verifyCard({ optional: true });

    expect(html).toContain(HEADER);
    expect(html).toContain(">Verify ▸</button>");
    expect(html).not.toContain("Verify again");
  });

  it("optionalVerify.whenTheSimulationAlreadyCompletedTheStep.stillReadsVerifyBecauseItNeverRan", () => {
    // `done` is the step's progress. The simulation set it; this card has not run, so it must not say "again".
    const html = verifyCard({ optional: true, done: true });

    expect(html).toContain(">Verify ▸</button>");
    expect(html).not.toContain("Verify again");
    expect(html).not.toContain("Step verified");
    expect(html).not.toContain("verify-card pass");
  });

  it("optionalVerify.afterItsOwnPass.readsVerifyAgainAndShowsTheServerMessage", () => {
    const html = verifyCard({ optional: true, result: PASS });

    expect(html).toContain(HEADER);
    expect(html).toContain(">Verify again</button>");
    expect(html).toContain('<div class="verify-msg pass">Workflow overlay verified.</div>');
    expect(html).toContain('class="verify-card pass"');
  });

  it("optionalVerify.afterItsOwnFailure.keepsVerifyAndShowsTheServerMessage", () => {
    // A failed check completes nothing, so the button still invites the first successful run.
    const html = verifyCard({ optional: true, result: FAIL });

    expect(html).toContain(">Verify ▸</button>");
    expect(html).toContain('<div class="verify-msg fail">Insert the card first.</div>');
    expect(html).not.toContain("verify-card pass");
  });

  it("optionalVerify.whileChecking.usesAriaDisabledSoFocusStaysOnTheButton", () => {
    const html = verifyCard({ optional: true, checking: true });

    expect(html).toContain("Checking…");
    expect(html).toContain('aria-disabled="true"');
    expect(html).not.toContain(' disabled=""');
  });

  it("optionalVerify.alwaysMountsAPoliteStatusRegionAndWrapsAtNarrowWidths", () => {
    const html = verifyCard({ optional: true });

    expect(html).toContain('role="status" aria-live="polite" aria-atomic="true"');
    expect(html).toContain("flex-wrap:wrap");
    expect(html).toContain("background-color:#17692e");
  });
});

describe("a step without simCompletes renders its Verify card exactly as before", () => {
  it("verify.notDone.isTheOriginalMarkup", () => {
    expect(verifyCard({ done: false })).toBe(
      '<div class="verify-card"><div class="verify-row"><strong style="font-size:14px">Check your work</strong><button class="action verify">Verify ▸</button></div></div>',
    );
  });

  it("verify.done.isTheOriginalMarkupWithStepVerified", () => {
    expect(verifyCard({ done: true })).toBe(
      '<div class="verify-card pass"><div class="verify-row"><strong style="font-size:14px">Step verified ✓</strong><button class="action verify">Verify again</button></div></div>',
    );
  });

  it("verify.withAServerMessage.appendsItBelow", () => {
    expect(verifyCard({ done: false, result: { pass: false, message: "Add the file." } })).toBe(
      '<div class="verify-card"><div class="verify-row"><strong style="font-size:14px">Check your work</strong><button class="action verify">Verify ▸</button></div><div class="verify-msg fail">Add the file.</div></div>',
    );
  });

  it("verify.checking.disablesTheButton", () => {
    expect(verifyCard({ done: false, checking: true })).toBe(
      '<div class="verify-card"><div class="verify-row"><strong style="font-size:14px">Check your work</strong><button class="action verify" disabled="">Checking…</button></div></div>',
    );
  });
});
