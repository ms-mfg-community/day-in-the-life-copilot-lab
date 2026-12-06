import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

const launcher = new URL("../../../scripts/spa/lib/playwright.mjs", import.meta.url).href;
const host = new URL("../../../tests/labs/helpers/kit-app-browser.ts", import.meta.url).href;
const { playwrightCandidates } = (await import(/* @vite-ignore */ launcher)) as {
  playwrightCandidates: () => string[];
};

describe.skipIf(playwrightCandidates().length === 0)("simulation completion in Chromium", () => {
  // The dynamic import keeps the browser-only host out of the server's typecheck.
  let harness: any;
  let page: any;

  beforeAll(async () => {
    const { kitAppBrowser } = await import(/* @vite-ignore */ host);
    harness = await kitAppBrowser();
  }, 90_000);
  afterEach(async () => { await page?.close(); });
  afterAll(async () => { await harness?.close(); });

  async function open(fixture: string): Promise<void> {
    page = await harness.browser.newPage();
    page.setDefaultTimeout(5_000);
    page.setDefaultNavigationTimeout(30_000);
    await page.goto(`${harness.base}?fixture=${fixture}`);
    await page.getByTestId("completed").waitFor();
  }

  const progress = (): Promise<Record<string, boolean> | null> =>
    page.evaluate("JSON.parse(localStorage.getItem('lab-studio-progress'))");

  it("an optional Verify failure leaves progress unset, and its own later pass persists the step", async () => {
    await open("manual");
    expect(await page.locator(".verify-card strong").allTextContents()).toEqual([
      "Finish the simulation above to complete this step.",
      "Optional — check your work on the signed-in bench",
    ]);
    const bodies: unknown[] = [];
    await page.route("**/api/verify", async (route: any) => {
      bodies.push(route.request().postDataJSON());
      if (bodies.length === 1) {
        await route.fulfill({ status: 403, json: { error: "Sign in to check your work." } });
      } else {
        await route.fulfill({ json: { pass: true, message: "Bench check passed." } });
      }
    });
    const verify = page.getByRole("button", { name: "Verify ▸", exact: true });

    await verify.click();
    await page.getByText("Sign in to check your work.", { exact: true }).waitFor();
    expect(await progress()).toBeNull();

    await verify.click();
    await page.getByRole("button", { name: "Verify again", exact: true }).waitFor();
    expect(bodies).toEqual([{ id: "lab21/bundle" }, { id: "lab21/bundle" }]);
    expect(await progress()).toEqual({ "lab21/bundle": true });

    await page.reload();
    await page.getByText("Step complete ✓", { exact: true }).waitFor();
    expect(await page.getByTestId("completed").textContent()).toBe("true");
    expect(await verify.isVisible(), "the optional card has no last result after reloading").toBe(true);
  });

  it("completes a frame without a step key in memory without creating any saved progress", async () => {
    await open("unbound");

    await page.getByRole("button", { name: "Finish twice", exact: true }).click();

    await page.getByText("✓ Step complete", { exact: true }).waitFor();
    expect(await page.getByTestId("completed").textContent()).toBe("true");
    expect(await progress()).toBeNull();
  });
});
