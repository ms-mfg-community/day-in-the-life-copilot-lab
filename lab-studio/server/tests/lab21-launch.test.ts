import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Lab 21's Spec Kit launch preview (client/src/labs/sims/lab21): what Spec Kit's Copilot integration launches for each workflow step, and
 * what setting SPECKIT_COPILOT_ALLOW_ALL_TOOLS=0 changes. By default it appends --yolo; with =0 it does not, and the tools the step
 * needs have to be granted explicitly. The preview never settles whether permissions.disableBypassPermissionsMode holds against
 * `-p --yolo` (github/copilot-cli#4528, EPIC-001 Q8): that test needs an OS administrator or MDM, so its row is read-only and pending in
 * both modes. The decisions live in launch.ts as pure functions, tested here; lab21-load-parity.test.ts holds the words to the lab and
 * the epic.
 */

const here = dirname(fileURLToPath(import.meta.url));
const client = resolve(here, "../../client/src");

interface View {
  mode: "default" | "zero";
  env: string;
  command: string;
  yolo: boolean;
  grantsRequired: boolean;
  status: string;
  announcement: string;
}
interface Row {
  key: string;
  value: string;
  status: string;
}
interface Logic {
  launchView: (mode: "default" | "zero") => View;
  toggleMode: (mode: "default" | "zero") => "default" | "zero";
  bypassRow: () => Row;
  INITIAL_MODE: "default" | "zero";
}

let logic: Logic;

beforeAll(async () => {
  logic = await vi.importActual<Logic>(resolve(client, "labs/sims/lab21/launch.ts"));
});

describe("the default launch", () => {
  it("launchView.default.appendsYoloAndSaysTheVariableIsNotSet", () => {
    const view = logic.launchView("default");

    expect(view.yolo).toBe(true);
    expect(view.command).toMatch(/ --yolo$/);
    expect(view.env).toContain("SPECKIT_COPILOT_ALLOW_ALL_TOOLS");
    expect(view.env).toMatch(/not set/i);
  });

  it("launchView.default.isTheNonInteractiveStepInvocationTheEpicDescribes", () => {
    expect(logic.launchView("default").command).toBe("copilot -p … --agent speckit.<stem> --yolo");
  });

  it("launchView.default.needsNoGrantsBecauseYoloIsABlanketApproval", () => {
    const view = logic.launchView("default");

    expect(view.grantsRequired).toBe(false);
    expect(view.status).toMatch(/--yolo/);
    expect(view.status).not.toMatch(/Explicit tool grants still required/);
  });

  it("initialMode.isTheDefault", () => {
    expect(logic.INITIAL_MODE).toBe("default");
  });
});

describe("with SPECKIT_COPILOT_ALLOW_ALL_TOOLS=0", () => {
  it("launchView.zero.dropsYoloFromTheCommand", () => {
    const view = logic.launchView("zero");

    expect(view.yolo).toBe(false);
    expect(view.command).not.toContain("--yolo");
    expect(view.command).toBe("copilot -p … --agent speckit.<stem>");
  });

  it("launchView.zero.isTheDefaultCommandMinusTheFlagAndNothingElse", () => {
    expect(`${logic.launchView("zero").command} --yolo`).toBe(logic.launchView("default").command);
  });

  it("launchView.zero.saysExplicitToolGrantsAreStillRequired", () => {
    const view = logic.launchView("zero");

    expect(view.grantsRequired).toBe(true);
    expect(view.status).toContain("Explicit tool grants still required");
  });

  it("launchView.zero.showsTheVariableAsSetToZero", () => {
    expect(logic.launchView("zero").env).toBe("SPECKIT_COPILOT_ALLOW_ALL_TOOLS=0");
  });

  it("launchView.zero.announcesTheChangeAndThatTheAdminTestIsStillPending", () => {
    const said = logic.launchView("zero").announcement;

    expect(said).toContain("--yolo is gone");
    expect(said).toContain("Explicit tool grants still required");
    expect(said).toContain("Controlled OS-admin/MDM test pending");
  });
});

describe("the read-only managed-key row", () => {
  it("bypassRow.namesTheKeyAndSaysTheControlledTestIsPending", () => {
    expect(logic.bypassRow()).toMatchObject({
      key: "permissions.disableBypassPermissionsMode",
      status: "Controlled OS-admin/MDM test pending",
    });
  });

  it("bypassRow.saysTheBaselineLeavesTheKeyUnset", () => {
    expect(logic.bypassRow().value).toMatch(/not set/i);
  });

  it("bypassRow.neverReadsAsAPass", () => {
    const row = logic.bypassRow();

    expect(`${row.value} ${row.status}`).not.toMatch(/✓|passed|verified|resolved|works|holds|enforced/i);
  });

  it("bypassRow.isTheSameWhateverTheToggleSays", () => {
    expect(logic.bypassRow()).toEqual(logic.bypassRow());
    for (const mode of ["default", "zero"] as const) {
      expect(logic.launchView(mode).announcement).not.toMatch(/✓|passed|verified|resolved/i);
      expect(logic.launchView(mode).status).not.toMatch(/✓|passed|verified|resolved/i);
    }
  });
});

describe("the toggle", () => {
  it("toggleMode.flipsBetweenTheTwoModes", () => {
    expect(logic.toggleMode("default")).toBe("zero");
    expect(logic.toggleMode("zero")).toBe("default");
  });

  it("launchView.isPure", () => {
    expect(logic.launchView("zero")).toEqual(logic.launchView("zero"));
    expect(logic.launchView("zero")).not.toEqual(logic.launchView("default"));
  });
});
