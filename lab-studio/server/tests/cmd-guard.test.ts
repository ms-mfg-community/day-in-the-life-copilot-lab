import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";

/**
 * The Cmd card (client/src/labs/content.tsx) and its guard notice, rendered without a browser. The card renders exactly as it
 * did before the guard until a click is refused, and a click needs a browser, so the notice and its two buttons are driven in
 * tests/labs/studio-sim-foundation.mjs. What can be pinned here is the markup that must not change, and the notice's own words.
 */

const here = dirname(fileURLToPath(import.meta.url));
const client = resolve(here, "../../client/src");

interface CmdProps {
  lines: string[];
  label?: string;
  restart?: boolean;
}

interface NoticeProps {
  kind: "needs-shell" | "needs-session";
  busy: boolean;
  failed?: boolean;
  onConfirm: () => void;
}

describe("the Cmd card and its notice", () => {
  let Cmd: ComponentType<CmdProps>;
  let CmdNotice: ComponentType<NoticeProps>;

  beforeAll(async () => {
    ({ Cmd } = await vi.importActual<{ Cmd: ComponentType<CmdProps> }>(resolve(client, "labs/content.tsx")));
    ({ CmdNotice } = await vi.importActual<{ CmdNotice: ComponentType<NoticeProps> }>(
      resolve(client, "labs/kit/CmdNotice.tsx"),
    ));
  });

  const card = (props: CmdProps): string => renderToStaticMarkup(createElement(Cmd, props));
  const notice = (kind: NoticeProps["kind"], busy = false, failed = false): string =>
    renderToStaticMarkup(createElement(CmdNotice, { kind, busy, failed, onConfirm: () => undefined }));

  it("cmd.beforeAnyClick.rendersExactlyAsItDidBeforeTheGuardWithPersistentStatusRegion", () => {
    expect(card({ lines: ["node enterprise-harness-bundle/scripts/install.mjs"] })).toBe(
      '<div class="snippet"><div class="snippet-head"><span>terminal</span></div><pre>$ node enterprise-harness-bundle/scripts/install.mjs</pre><div class="card-actions"><button class="action run">Run it ▸</button></div><div class="cmd-live" role="status" aria-live="polite" aria-atomic="true"></div></div>',
    );
  });

  it("cmd.aLabelAndARestart.renderTheSameHeadAsBefore", () => {
    expect(card({ lines: ["copilot", "/extensions", "/exit"], label: "Inspect it", restart: true })).toBe(
      '<div class="snippet"><div class="snippet-head"><span>Inspect it</span><span>restarts the session — /new if one is running</span></div><pre>$ copilot\ncopilot&gt; /extensions\ncopilot&gt; /exit</pre><div class="card-actions"><button class="action run">Run it ▸</button></div><div class="cmd-live" role="status" aria-live="polite" aria-atomic="true"></div></div>',
    );
  });

  it("cmd.inTheShell.showsNoNotice", () => {
    expect(card({ lines: ["/extensions"] })).not.toContain("cmd-notice");
  });

  it("notice.needsShell.saysSoAndOffersToExitTheSession", () => {
    expect(notice("needs-shell")).toBe(
      '<div class="cmd-notice" role="status" aria-live="polite"><span class="cmd-notice-text">You&#x27;re inside a Copilot session, and this card runs shell commands.</span><button type="button" class="action run">Exit the session and run ▸</button></div>',
    );
  });

  it("notice.needsSession.saysSoAndOffersToStartOne", () => {
    expect(notice("needs-session")).toBe(
      '<div class="cmd-notice" role="status" aria-live="polite"><span class="cmd-notice-text">This card runs inside a Copilot session.</span><button type="button" class="action run">Start a session and run ▸</button></div>',
    );
  });

  it("notice.afterAFailedSwitch.explainsThatNothingRanAndKeepsTheRetryButton", () => {
    const html = notice("needs-shell", false, true);

    expect(html).toContain("Could not switch modes — nothing from this card ran. Check the terminal and try again.");
    expect(html).toContain(">Exit the session and run ▸</button>");
  });

  it("notice.whileTheTerminalIsBusy.usesAriaDisabledSoKeyboardFocusIsKept", () => {
    const html = notice("needs-shell", true);

    expect(html).toContain('class="action run" aria-disabled="true"');
    expect(html).not.toContain(' disabled=""');
  });

  it("notice.theButtons.neverUseAnExactLabelOfCmdItself", () => {
    // Tests find the card's own button by the exact name "Run it ▸"; the notice's must not be mistaken for it.
    for (const kind of ["needs-shell", "needs-session"] as const) {
      expect(notice(kind)).not.toContain(">Run it ▸<");
    }
  });
});
