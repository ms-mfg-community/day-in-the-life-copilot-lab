import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Upstream-only parity for Lab 21's simulations (client/src/labs/sims/lab21): they reproduce the real lab, so they are held to it.
 *
 *  - The managed-settings console's JSON is the lab's own block (labs/lab21.md section 21.3), byte for byte, and its key shapes,
 *    install sources and blocked source are the lab's and the lab's figure's.
 *  - The preflight's rows are the real manifest's entrypoints, and everything it prints is what the real
 *    enterprise-harness-bundle/scripts/install.mjs prints. That script is run here as the oracle, over copies of the real bundle with
 *    files taken away. Only its YAML reader (js-yaml, which lab-studio does not install) is replaced, by a shim that hands it the
 *    manifest this file parsed; the script's own checks and its output format are the real ones.
 */

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../..");
const client = resolve(here, "../../client/src");
const BUNDLE = join(root, "enterprise-harness-bundle");

/** A file as text with LF endings, so a checkout with CRLF compares the same. */
const text = (...parts: string[]): string => readFileSync(join(root, ...parts), "utf8").replace(/\r\n/g, "\n");
/** Prose with its line wrapping collapsed, so a sentence that wraps still matches. */
const flat = (value: string): string => value.replace(/\s+/g, " ");

interface Source {
  source: string;
  repo: string;
}
interface Settings {
  strictKnownMarketplaces: Source[];
}
interface PolicyFixture {
  EXAMPLE_MANAGED_SETTINGS: Settings;
  KEY_SHAPES: Record<string, string>;
  INSTALL_SOURCES: { repo: string; blurb: string }[];
  SOURCE_ORGS: string[];
  POLICY_FILE: string;
  POLICY_REPO: string;
}
interface PolicyLogic {
  initialConsole: () => unknown;
  previewJson: (state: unknown) => string;
  publishPath: (org: string) => string;
}
interface BundleFixture {
  BUNDLE_MANIFEST: { name: string; version: string; entrypoints: Record<string, string[]> };
  ENTRYPOINT_KINDS: string[];
  QA_ENTRYPOINT: string;
  INSTALL_COMMAND: string;
  SUMMARY_PREFIX: string;
}
interface PreflightLogic {
  dryRun: (missing: readonly string[]) => unknown;
  outputLines: (result: never) => string[];
}

let policyFixture: PolicyFixture;
let policy: PolicyLogic;
let bundle: BundleFixture;
let preflight: PreflightLogic;

beforeAll(async () => {
  const sims = resolve(client, "labs/sims/lab21");
  policyFixture = await vi.importActual<PolicyFixture>(resolve(sims, "fixture-policy.ts"));
  policy = await vi.importActual<PolicyLogic>(resolve(sims, "policy.ts"));
  bundle = await vi.importActual<BundleFixture>(resolve(sims, "fixture-bundle.ts"));
  preflight = await vi.importActual<PreflightLogic>(resolve(sims, "preflight.ts"));
});

// ── the managed-settings console ─────────────────────────────────────────────

/** The first ```json fence under the lab's "21.3 Deny Unapproved Marketplace Sources" heading: the combined example. */
function labExampleBlock(): string {
  const lab = text("labs", "lab21.md");
  const heading = lab.indexOf("## 21.3 Deny Unapproved Marketplace Sources");
  const open = lab.indexOf("```json\n", heading);
  const close = lab.indexOf("\n```", open);
  if (heading < 0 || open < 0 || close < 0) throw new Error("labs/lab21.md no longer has its 21.3 JSON example where the console expects it");
  return lab.slice(open + "```json\n".length, close);
}

/** The lab's figure as the words a reader sees: its style sheet and tags dropped, entities decoded. */
const figureWords = (): string =>
  flat(
    text("docs", "images", "labs", "lab21-managed-settings-lockdown.svg")
      .replace(/<style[\s\S]*?<\/style>/g, " ")
      .replace(/<[^>]*>/g, " ")
      .replace(/&amp;/g, "&"),
  );

describe("the console's JSON is the lab's own example", () => {
  it("exampleManagedSettings.parsesToTheLabsBlock", () => {
    expect(policyFixture.EXAMPLE_MANAGED_SETTINGS).toEqual(JSON.parse(labExampleBlock()));
  });

  it("exampleManagedSettings.serialisesToTheLabsBlockByteForByte", () => {
    expect(JSON.stringify(policyFixture.EXAMPLE_MANAGED_SETTINGS, null, 2)).toBe(labExampleBlock());
  });

  it("previewJson.ofTheUntouchedConsole.isTheLabsBlock", () => {
    expect(policy.previewJson(policy.initialConsole())).toBe(labExampleBlock());
  });

  it("theBlock.isStillTheCombinedExampleTheConsoleExpects", () => {
    const block = JSON.parse(labExampleBlock()) as Record<string, unknown>;

    expect(Object.keys(block)).toEqual(["extraKnownMarketplaces", "enabledPlugins", "strictKnownMarketplaces", "telemetry"]);
  });
});

describe("the three keys and their shapes are the lab's", () => {
  it.each([
    ["extraKnownMarketplaces", "is a **named-object map**"],
    ["enabledPlugins", "is a **boolean map**"],
    ["strictKnownMarketplaces", "is an **array of marketplace objects**"],
  ])("keyShapes.%s.isNamedInTheLabsOwnWords", (key, phrase) => {
    const shape = policyFixture.KEY_SHAPES[key] ?? "";

    expect(phrase).toContain(shape);
    expect(flat(text("labs", "lab21.md"))).toContain(`\`${key}\` ${phrase}`);
  });

  it("theLab.saysAnEmptyArrayIsCompleteMarketplaceLockdown", () => {
    expect(flat(text("labs", "lab21.md"))).toContain("an empty array (`[]`) means complete marketplace lockdown");
  });

  it("theLab.saysThereIsNoFirstPartyExemption", () => {
    expect(flat(text("labs", "lab21.md"))).toContain("There is no documented first-party-marketplace exemption");
  });

  it("theLab.putsTheFileInTheSelectedSourceOrgsGithubPrivateRepo", () => {
    expect(flat(text("labs", "lab21.md"))).toContain(
      `\`${policyFixture.POLICY_FILE}\` in the selected source organization's \`${policyFixture.POLICY_REPO}\` repository`,
    );
  });

  it("publishPath.isTheLabsFileInTheSourceOrgsRepo", () => {
    expect(policy.publishPath("contoso-internal")).toBe("contoso-internal/.github-private/copilot/managed-settings.json");
  });
});

describe("the install sources are the lab's and its figure's", () => {
  it("installSources.firstThreeAreTheLabsAllowlistInOrder", () => {
    const allowlist = policyFixture.EXAMPLE_MANAGED_SETTINGS.strictKnownMarketplaces.map((entry) => entry.repo);

    expect(policyFixture.INSTALL_SOURCES.slice(0, 3).map((source) => source.repo)).toEqual(allowlist);
  });

  it("installSources.theBlockedSource.isTheFiguresUnapprovedExternalMarketplace", () => {
    const words = figureWords();
    const blocked = policyFixture.INSTALL_SOURCES[3];

    expect(blocked?.repo).toBe("random-org/unreviewed-plugins");
    expect(words).toContain("Unapproved External Marketplace random-org/unreviewed-plugins Blocked by client policy: not in strictKnownMarketplaces");
  });

  it("installSources.everyBlurb.isWhatTheFigureSaysAboutThatSource", () => {
    const words = figureWords().toLowerCase();

    for (const source of policyFixture.INSTALL_SOURCES) {
      expect(words, source.repo).toContain(source.blurb.toLowerCase());
    }
  });

  it("theFigure.listsTheSameThreeAllowedSourcesInOrder", () => {
    const words = figureWords();
    const positions = policyFixture.INSTALL_SOURCES.slice(0, 3).map((source) => words.indexOf(source.repo));

    expect(positions.every((at) => at >= 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
  });

  it("sourceOrgs.areNamedByTheLabAndItsFigure", () => {
    const lab = text("labs", "lab21.md");

    expect(policyFixture.SOURCE_ORGS).toEqual(["contoso-internal", "ms-mfg-community"]);
    expect(lab).toContain("contoso-internal/enterprise-copilot-harness");
    expect(figureWords()).toContain("ms-mfg-community/.github-private");
  });
});

describe("the portable example is not what the client reads", () => {
  it("theLab.saysOrgPolicyExampleYamlIsNotTheCentrallyEnforcedSetting", () => {
    expect(flat(text("labs", "lab21.md"))).toContain(
      "The portable `org-policy.example.yaml` is only a local policy example. It isn't the centrally enforced marketplace setting.",
    );
  });

  it("theFigureAndTheFile.sayItIsCiOnlyAndNotASubstituteForManagedSettings", () => {
    expect(figureWords()).toContain("Local org-policy.example.yaml is CI-only, not client lockdown");
    expect(text("enterprise-harness-bundle", "org-policy.example.yaml")).toContain("This is not a substitute for managed settings.");
  });
});

// ── the preflight ────────────────────────────────────────────────────────────

interface ParsedManifest {
  name: string;
  version: string;
  minimum_cli_version: string;
  entrypoints: Record<string, string[]>;
}

const unquote = (value: string): string => value.replace(/^"(.*)"$/, "$1");

/**
 * Reads the part of a bundle manifest the installer uses: three top-level scalars and the two-level `entrypoints:` lists. Every
 * other block (a folded description, the codeowners list) is skipped, and an unexpected line inside `entrypoints:` is an error, so a
 * manifest this cannot read fails the test loudly rather than reading as empty.
 */
function parseManifest(source: string): ParsedManifest {
  const scalars: Record<string, string> = {};
  const entrypoints: Record<string, string[]> = {};
  let section = "";
  let kind = "";
  for (const line of source.split("\n")) {
    if (line.trim() === "" || line.trimStart().startsWith("#")) continue;
    const top = /^([a-z_]+):\s*(.*)$/.exec(line);
    if (top) {
      section = top[1] ?? "";
      kind = "";
      if ((top[2] ?? "") !== "" && !/^[>|]/.test(top[2] ?? "")) scalars[section] = unquote(top[2] ?? "");
      continue;
    }
    if (section !== "entrypoints") continue;
    const group = /^ {2}([a-z]+):\s*$/.exec(line);
    if (group) {
      kind = group[1] ?? "";
      entrypoints[kind] = [];
      continue;
    }
    const item = /^ {4}- (\S+)\s*$/.exec(line);
    if (item && kind) {
      entrypoints[kind]?.push(item[1] ?? "");
      continue;
    }
    throw new Error(`manifest.yaml line the parity test cannot read: ${line}`);
  }
  return {
    name: scalars.name ?? "",
    version: scalars.version ?? "",
    minimum_cli_version: scalars.minimum_cli_version ?? "",
    entrypoints,
  };
}

describe("the manifest reader this file uses", () => {
  const sample = [
    "# a comment",
    "name: demo",
    "version: 1.2.3",
    "description: >-",
    "  folded text",
    "  that continues",
    'minimum_cli_version: "9.9.9"',
    "codeowners:",
    '  - "@someone"',
    "entrypoints:",
    "  agents:",
    "    - agents/a.md",
    "    - agents/b.md",
    "  skills:",
    "    - skills/s/SKILL.md",
    "",
  ].join("\n");

  it("parseManifest.readsScalarsAndEntrypointListsAndSkipsOtherBlocks", () => {
    expect(parseManifest(sample)).toEqual({
      name: "demo",
      version: "1.2.3",
      minimum_cli_version: "9.9.9",
      entrypoints: { agents: ["agents/a.md", "agents/b.md"], skills: ["skills/s/SKILL.md"] },
    });
  });

  it("parseManifest.aLineItCannotReadInsideEntrypoints.isAnErrorNotSilence", () => {
    expect(() => parseManifest(`${sample}    - stray/entry.md\n  hooks: [a, b]\n`)).toThrow(/cannot read/);
  });
});

describe("the preflight rows are the real manifest's", () => {
  it("bundleManifest.matchesManifestYaml", () => {
    const real = parseManifest(text("enterprise-harness-bundle", "manifest.yaml"));

    expect(bundle.BUNDLE_MANIFEST.name).toBe(real.name);
    expect(bundle.BUNDLE_MANIFEST.version).toBe(real.version);
    for (const kind of bundle.ENTRYPOINT_KINDS) {
      expect(bundle.BUNDLE_MANIFEST.entrypoints[kind], kind).toEqual(real.entrypoints[kind] ?? []);
    }
    expect(Object.keys(real.entrypoints).sort()).toEqual(["agents", "skills"]);
  });

  it("qaEntrypoint.isTheThirdAgentTheManifestDeclares", () => {
    const real = parseManifest(text("enterprise-harness-bundle", "manifest.yaml"));

    expect(real.entrypoints.agents?.[2]).toBe(bundle.QA_ENTRYPOINT);
  });

  it("installerKinds.areTheOnesTheScriptResolvesInItsOrder", () => {
    const script = text("enterprise-harness-bundle", "scripts", "install.mjs");

    expect(script).toContain(`const ENTRYPOINT_KINDS = ${JSON.stringify(bundle.ENTRYPOINT_KINDS).replace(/,/g, ", ")};`);
    expect(bundle.INSTALL_COMMAND).toBe("node enterprise-harness-bundle/scripts/install.mjs");
    expect(script).toContain("enterprise-harness-bundle/scripts/install.mjs");
  });
});

describe("everything the preflight prints is what the real installer prints", () => {
  const staged: string[] = [];
  const manifest = (): ParsedManifest => parseManifest(text("enterprise-harness-bundle", "manifest.yaml"));

  /** A copy of the real bundle without `removed`, with a stand-in for js-yaml that returns the manifest parsed above. */
  function stageBundle(removed: readonly string[]): string {
    const dir = mkdtempSync(join(tmpdir(), "lab21-parity-"));
    staged.push(dir);
    cpSync(BUNDLE, dir, { recursive: true });
    for (const path of removed) rmSync(join(dir, path));
    const shim = join(dir, "node_modules", "js-yaml");
    mkdirSync(shim, { recursive: true });
    writeFileSync(join(shim, "package.json"), JSON.stringify({ name: "js-yaml", version: "0.0.0-parity-shim", main: "index.cjs" }));
    writeFileSync(join(shim, "index.cjs"), "module.exports = { load: () => JSON.parse(process.env.LAB21_PARITY_MANIFEST) };\n");
    return dir;
  }

  /** Run the real installer over a staged bundle, as `node enterprise-harness-bundle/scripts/install.mjs` would. */
  function runInstaller(removed: readonly string[]): { status: number | null; lines: string[]; stderr: string } {
    const dir = stageBundle(removed);
    const run = spawnSync(process.execPath, [join(dir, "scripts", "install.mjs")], {
      encoding: "utf8",
      env: { ...process.env, LAB21_PARITY_MANIFEST: JSON.stringify(manifest()) },
    });
    return { status: run.status, lines: run.stdout.replace(/\n$/, "").split("\n"), stderr: run.stderr };
  }

  afterAll(() => {
    for (const dir of staged) rmSync(dir, { recursive: true, force: true });
  });

  const printed = (missing: readonly string[]): string[] => preflight.outputLines(preflight.dryRun(missing) as never);

  it.each([
    ["every entrypoint present", [], 0],
    ["the QA entrypoint removed", ["agents/qa-reviewer.md"], 1],
    ["one skill removed", ["skills/qa-review/SKILL.md"], 1],
    ["a spec author and a skill removed", ["agents/spec-author.md", "skills/spec-authoring/SKILL.md"], 1],
  ])("realInstaller.%s.printsExactlyWhatThePreflightPrints", (_name, removed, status) => {
    const real = runInstaller(removed);

    expect(real.stderr).toBe("");
    expect(real.status).toBe(status);
    expect(real.lines).toEqual(printed(removed));
  });

  it("realInstaller.theQaEntrypointRemoved.isTheErrorTheLabAndTheSpecNameAgentsSlashQaReviewerMd", () => {
    const real = runInstaller(["agents/qa-reviewer.md"]);

    expect(real.lines[0]).toBe("enterprise-harness-bundle dry-run: enterprise-harness@0.1.0 ok=false");
    expect(real.lines[1]).toBe("  - missing agents entrypoint: agents/qa-reviewer.md");
  });

  it("realInstaller.everyEntrypointPresent.isTheSummaryLineTheLabExpects", () => {
    const real = runInstaller([]);

    expect(real.lines[0]).toBe("enterprise-harness-bundle dry-run: enterprise-harness@0.1.0 ok=true");
    expect(flat(text("labs", "lab21.md"))).toContain("The command must report `ok=true`.");
  });
});
