import { describe, it } from "vitest";

// Register the simulation kit's browser spec with Lab Studio's existing Vitest command, exactly as diagram-component.test.ts
// registers the live diagrams' spec.
//
// The spec drives a real browser through Playwright, which neither package installs: the repository's browser checks use whichever
// one the machine already has (scripts/spa/lib/playwright.mjs). Where there is none, as on the CI runners, the spec is skipped and
// not failed. The specifiers are not literals so that the client's spec, which shares the repository's test harness, stays out of
// this package's type-check.
const launcher = new URL("../../../scripts/spa/lib/playwright.mjs", import.meta.url).href;
const spec = new URL("../../client/src/app/kit.spec.ts", import.meta.url).href;
const { playwrightCandidates } = (await import(/* @vite-ignore */ launcher)) as {
  playwrightCandidates: () => string[];
};

if (playwrightCandidates().length > 0) {
  await import(/* @vite-ignore */ spec);
} else {
  describe.skip("Lab Studio simulation kit (no Playwright found: set SPA_QA_PLAYWRIGHT_MODULE)", () => {
    it("drives SimFrame, FlowStepper, Figure and BenchDrawer in a real browser", () => undefined);
  });
}
