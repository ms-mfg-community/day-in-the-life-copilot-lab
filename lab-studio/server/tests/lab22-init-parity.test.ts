import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  ADD_COMMAND,
  ARCHIVE_URL,
  ENTER_COMMAND,
  INIT_COMMAND,
  PROJECT_DIR,
  URL_WARNING,
} from "../../client/src/labs/sims/lab22/fixture-init.js";
import { PRESET_RULE } from "../../client/src/labs/sims/lab22/init.js";

/**
 * Parity: the green-exit drill's example, warning and repair, held to labs/lab22.md §22.5, the lab text it teaches. The lab's
 * prose is read with LF endings and its blockquote marks and line wrapping collapsed, so a sentence that wraps still matches.
 */

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../..");
const LAB_MD = readFileSync(resolve(root, "labs/lab22.md"), "utf8").replace(/\r\n/g, "\n");
const LAB_FLAT = LAB_MD.replace(/^> ?/gm, "").replace(/\s+/g, " ");
/** §22.5 alone, so a phrase that also appears elsewhere in the lab cannot satisfy a check about the trap. */
const TRAP = LAB_FLAT.slice(LAB_FLAT.indexOf("## 22.5"), LAB_FLAT.indexOf("## 22.6"));

describe("the lab's example and warning", () => {
  it("lab.theSection.isFound", () => {
    expect(TRAP.length).toBeGreaterThan(200);
  });

  it("lab.theExample.isTheLabsCommandWordForWord", () => {
    expect(TRAP).toContain(`specify init demo --integration copilot --preset ${ARCHIVE_URL}`);
    expect(INIT_COMMAND).toBe(`specify init demo --integration copilot --preset ${ARCHIVE_URL}`);
  });

  it("lab.theWarning.isTheLabsWarningWordForWord", () => {
    expect(TRAP).toContain("Warning: Preset 'https://example.com/preset.zip' not found in catalog. Skipping.");
    expect(URL_WARNING).toBe("Warning: Preset 'https://example.com/preset.zip' not found in catalog. Skipping.");
  });

  it("lab.theWarning.isNotAnErrorAndInitExitsZero", () => {
    expect(TRAP).toContain("That is a warning, not an error.");
    expect(TRAP).toContain("`init` continues and **exits 0**.");
  });

  it("lab.theGreenRun.leavesAProjectWithNoneOfTheTemplates", () => {
    expect(TRAP).toContain("You get a green run and a project with none of your templates.");
  });

  it("lab.theCheck.isPresetListAfterInit", () => {
    expect(TRAP).toContain("Check `specify preset list` after init");
  });
});

describe("the lab's repair", () => {
  it("lab.theRepair.isPresetAddFromTheArchiveUrlAfterInit", () => {
    expect(TRAP).toContain("To install from a URL, do it **after** init:");
    expect(TRAP).toContain(`specify preset add --from ${ARCHIVE_URL}`);
    expect(ADD_COMMAND).toBe(`specify preset add --from ${ARCHIVE_URL}`);
  });

  it("lab.theArchive.isAZipTarGzOrTgzUrl", () => {
    expect(TRAP).toContain("`--from` takes a `.zip`, `.tar.gz` or `.tgz` archive URL.");
    expect(ARCHIVE_URL).toMatch(/\.zip$/);
  });

  it("lab.initPreset.takesAnIdABundledNameOrADirectoryAndNeverAUrl", () => {
    expect(TRAP).toContain("`specify init --preset` accepts **an ID, a bundled preset name, or a local directory**. It does not accept a URL");
    expect(PRESET_RULE).toBe("init --preset never takes a URL.");
  });

  it("lab.theKeyTakeaway.saysInitPresetNeverTakesAUrlAndPresetAddFromIsTheForm", () => {
    expect(LAB_FLAT).toContain("**`init --preset` takes an ID, a bundled name, or a directory — never a URL**");
    expect(LAB_FLAT).toContain("Use `preset add --from <url>` after init.");
  });

  it("lab.theLab.neverTellsALearnerToEnterDemoSoTheDrillNamesItAsTheTarget", () => {
    expect(TRAP).not.toMatch(/\bcd demo\b/);
    expect(ENTER_COMMAND).toBe("cd demo");
    expect(PROJECT_DIR).toBe("demo");
  });

  it("lab.demo.isOneOfTheScratchProjectsTheLabSaysItCreates", () => {
    expect(LAB_FLAT).toContain("(`contoso-sdd-demo/`, `contoso-commands-demo/`, `demo/`)");
  });
});
