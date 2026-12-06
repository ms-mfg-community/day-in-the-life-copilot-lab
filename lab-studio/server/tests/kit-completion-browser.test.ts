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

  it("completes a frame without a step key in memory without claiming step credit or saving progress", async () => {
    await open("unbound");

    await page.getByRole("button", { name: "Finish twice", exact: true }).click();

    await page.getByText("✓ Simulation complete", { exact: true }).waitFor();
    expect(await page.getByText("✓ Step complete", { exact: true }).count()).toBe(0);
    expect(await page.getByTestId("completed").textContent()).toBe("true");
    expect(await progress()).toBeNull();
  });

  it("keeps optional Verify inside 390px with AA contrast, retains keyboard focus on failure, and announces via polite status", async () => {
    await open("manual");
    await page.setViewportSize({ width: 390, height: 844 });
    const verify = page.getByRole("button", { name: "Verify ▸", exact: true });

    const box = await verify.boundingBox();
    expect(box && box.x + box.width <= 390, "optional Verify button fits inside 390px viewport").toBe(true);
    const colors = (await verify.evaluate((el: unknown) => {
      const cs = (globalThis as any).getComputedStyle(el);
      return [cs.color, cs.backgroundColor] as [string, string];
    })) as [string, string];
    const parse = (rgb: string): [number, number, number] => {
      const [r = 0, g = 0, b = 0] = (rgb.match(/\d+/g) ?? []).map(Number);
      return [r, g, b];
    };
    const lum = ([r, g, b]: [number, number, number]): number => {
      const ch = [r, g, b].map((v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * (ch[0] ?? 0) + 0.7152 * (ch[1] ?? 0) + 0.0722 * (ch[2] ?? 0);
    };
    const l1 = lum(parse(colors[0]));
    const l2 = lum(parse(colors[1]));
    const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    expect(ratio).toBeGreaterThanOrEqual(4.5);

    let calls = 0;
    await page.route("**/api/verify", async (route: any) => {
      calls += 1;
      await new Promise((resolve) => setTimeout(resolve, 120));
      await route.fulfill({ status: 403, json: { error: "Sign in to check your work." } });
    });

    await verify.focus();
    await page.keyboard.press("Enter");
    // Repeat press while checking is ignored and focus stays on the button.
    await page.keyboard.press("Enter");
    const status = page.locator('.verify-card [role="status"][aria-live="polite"]');
    await status.getByText("Sign in to check your work.", { exact: true }).waitFor();
    const stillFocused = await verify.evaluate((el: unknown) => (globalThis as any).document.activeElement === el);
    expect(stillFocused, "keyboard focus stays on optional Verify after activation").toBe(true);
    expect(calls, "repeat Enter while checking did not double-submit").toBe(1);
  });
});
