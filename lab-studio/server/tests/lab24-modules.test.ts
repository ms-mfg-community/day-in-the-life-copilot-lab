import { readdirSync } from "node:fs";
import { dirname, parse, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Lab 24's simulation modules must resolve to one file on every file system. The spec names two components `Approvals.tsx` and
 * `Rework.tsx`; the logic ported from approvals.mjs sat next to the first as `approvals.ts`. On Linux that is two different modules. On
 * Windows and macOS an extensionless `import "./Approvals"` finds `approvals.ts` first, and `tsc` fails with TS1149 and TS1261. CI runs on
 * Linux, so only a developer's machine ever saw it. This test holds the invariant on any machine: no two modules in the folder share a
 * name once case and extension are set aside.
 */

const here = dirname(fileURLToPath(import.meta.url));
const sims = resolve(here, "../../client/src/labs/sims/lab24");

/** The module names that more than one file in `files` would answer to on a case-insensitive file system. */
function ambiguousModules(files: string[]): string[] {
  const byName = new Map<string, string[]>();
  for (const file of files) {
    const { name, ext } = parse(file);
    if (ext !== ".ts" && ext !== ".tsx") continue;
    const key = name.toLowerCase();
    byName.set(key, [...(byName.get(key) ?? []), file]);
  }
  return [...byName.values()].filter((group) => group.length > 1).map((group) => group.sort().join(" + "));
}

describe("lab24 simulation modules resolve to one file on any file system", () => {
  it("flags two modules that differ only by case or by .ts / .tsx", () => {
    expect(ambiguousModules(["Approvals.tsx", "approvals.ts"])).toEqual(["Approvals.tsx + approvals.ts"]);
    expect(ambiguousModules(["route.ts", "route.tsx"])).toEqual(["route.ts + route.tsx"]);
    expect(ambiguousModules(["Rework.tsx", "REWORK.ts", "rework.css"])).toEqual(["REWORK.ts + Rework.tsx"]);
  });

  it("does not flag modules whose names are different, or styles that share a module's name", () => {
    expect(ambiguousModules(["Approvals.tsx", "approvals-logic.ts", "approvals.css", "ApprovalsParts.tsx"])).toEqual([]);
  });

  it("finds the folder it is checking, so an empty answer is not an empty folder", () => {
    const files = readdirSync(sims);
    expect(files).toContain("Approvals.tsx");
    expect(files).toContain("Rework.tsx");
    expect(files).toContain("TaskEditor.tsx");
  });

  it("holds for every module in client/src/labs/sims/lab24", () => {
    expect(ambiguousModules(readdirSync(sims))).toEqual([]);
  });
});
