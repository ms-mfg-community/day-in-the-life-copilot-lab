import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createElement, type ComponentType, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";

/**
 * The FlowStepper's node list is one stop in the Tab order (client/src/labs/kit/flow-logic.ts `tabStopId`, drawn by flow-parts.tsx).
 * The arrow keys, Home and End move focus inside the list, so Tab only has to get into it and out again; without that, a learner
 * who had arrowed to a node pressed Tab and landed on the next node instead of leaving a flow. The decision is a pure function,
 * tested here; the markup it produces is rendered without a browser, so the guarantee holds where Playwright is absent. Moving focus
 * with the keys, and Tab leaving the list, are driven in a browser in kit.spec.ts.
 */

const here = dirname(fileURLToPath(import.meta.url));
const client = resolve(here, "../../client/src");

interface Node {
  id: string;
  label: string;
  detail: ReactNode;
}

const NODES: Node[] = [
  { id: "a", label: "Start turn", detail: "Eager rules load." },
  { id: "b", label: "Match a skill", detail: "A skill is revealed." },
  { id: "c", label: "Dispatch QA", detail: "The agent runs." },
  { id: "d", label: "Finish", detail: "Done." },
];

describe("tabStopId", () => {
  let tabStopId: (nodes: readonly Node[], focused: string | null, selected: string | null) => string | undefined;

  beforeAll(async () => {
    ({ tabStopId } = await vi.importActual<{ tabStopId: typeof tabStopId }>(resolve(client, "labs/kit/flow-logic.ts")));
  });

  it.each([
    ["nothing focused or selected", null, null, "a"],
    ["a selected node nobody has focused", null, "c", "c"],
    ["a node that had focus, over the selected one", "b", "c", "b"],
    ["a focused id that is no longer a node", "gone", "c", "c"],
    ["a focused and a selected id that are no longer nodes", "gone", "also-gone", "a"],
  ])("tabStopId.%s.isTheNodeNamedHere", (_case, focused, selected, stop) => {
    expect(tabStopId(NODES, focused, selected)).toBe(stop);
  });

  it("tabStopId.noNodes.hasNoStop", () => {
    expect(tabStopId([], null, null)).toBeUndefined();
  });
});

describe("FlowStepper's node list, rendered without a browser", () => {
  let FlowStepper: ComponentType<{ title: string; nodes: readonly Node[] }>;

  beforeAll(async () => {
    ({ FlowStepper } = await vi.importActual<{ FlowStepper: typeof FlowStepper }>(resolve(client, "labs/kit/index.ts")));
  });

  const nodeButtons = (html: string): string[] => html.match(/<button[^>]*class="flow-node[^"]*"[^>]*>/g) ?? [];
  const tabIndexes = (html: string): (string | undefined)[] =>
    nodeButtons(html).map((tag) => /tabindex="(-?\d+)"/.exec(tag)?.[1]);

  it("render.beforeAnythingIsSelected.putsOnlyTheFirstNodeInTheTabOrder", () => {
    const html = renderToStaticMarkup(createElement(FlowStepper, { title: "One turn", nodes: NODES }));

    expect(nodeButtons(html)).toHaveLength(NODES.length);
    expect(tabIndexes(html)).toEqual(["0", "-1", "-1", "-1"]);
  });
});
