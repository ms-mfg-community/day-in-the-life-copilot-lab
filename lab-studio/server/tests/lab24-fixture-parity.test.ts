import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Upstream-only drift test for the Lab 24 funnel simulation. It reads the real fixtures and runs the real router script,
 * route.mjs, as the oracle, and fails when the TypeScript port (client/src/labs/sims/lab24/route.ts) or any projection of a
 * fixture (fixture-events.ts, fixture-roles.ts) disagrees with them. The simulation reproduces the lab; this keeps it so.
 *
 * The script runs in Node itself, in one child process per question: it opens with a `#!/usr/bin/env node` line, which Node
 * reads and the test runner's own module transform does not.
 */

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "../../..");
const fixtures = resolve(repo, "labs/fixtures/lab24");
const sims = resolve(here, "../../client/src/labs/sims/lab24");
const ROUTE_SCRIPT = pathToFileURL(resolve(fixtures, "scripts/route.mjs")).href;

const readText = (path: string): string => readFileSync(path, "utf8").replace(/\r\n/g, "\n");
/** What a value looks like after a trip through JSON, which is how the oracle's answers reach this test. */
const viaJson = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

interface Json {
  [key: string]: unknown;
}

interface Roles extends Json {
  stages: Record<string, { notify: string }>;
  rework: Record<string, { notify: string }>;
  gates: Record<string, string>;
}

interface Item {
  type: string;
  [key: string]: unknown;
}

interface Output {
  items?: Item[];
}

interface Call {
  fn: "latestEvent" | "codeownersFor" | "route" | "expectedTypes" | "check";
  args: unknown[];
}

type Answer = { value: unknown } | { error: string };

/** Ask route.mjs: each call is made in order, and an exception comes back as its message. */
function askOracle(calls: readonly Call[]): Answer[] {
  const program = [
    `import { readFileSync } from "node:fs";`,
    `import * as oracle from ${JSON.stringify(ROUTE_SCRIPT)};`,
    `const calls = JSON.parse(readFileSync(0, "utf8"));`,
    `const answer = ({ fn, args }) => { try { return { value: oracle[fn](...args) }; } catch (error) { return { error: error.message }; } };`,
    `process.stdout.write(JSON.stringify(calls.map(answer)));`,
  ].join(" ");
  const stdout = execFileSync(process.execPath, ["--input-type=module", "-e", program], {
    input: JSON.stringify(calls),
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  return JSON.parse(stdout) as Answer[];
}

const valueOf = (answer: Answer | undefined): unknown => {
  if (!answer || "error" in answer) throw new Error(`the oracle failed: ${JSON.stringify(answer)}`);
  return answer.value;
};

interface Surface {
  latestEvent: (events: Json[]) => Json;
  codeownersFor: (path: string, text: string) => string[];
  route: (event: Json, roles: unknown, codeowners: string) => Json;
  expectedTypes: (route: Json) => string[];
  check: (route: Json, output: Output) => string[];
}

interface Edits {
  assignee: boolean;
  status: boolean;
}

interface Proposals {
  computedProposal: (route: Json) => Output;
  applyEdits: (output: Output, route: Json, edits: Edits) => Output;
}

let port: Surface;
let proposals: Proposals;
let events: Json[];
let roles: Roles;
let codeowners: string;
let projections: {
  STAGE_EVENTS: Json[];
  ROLES: Roles;
  CODEOWNERS_TEXT: string;
  PEOPLE: Record<string, unknown>;
  FUNNEL_WORKFLOW: { staged: boolean; assignAllowed: string[] };
};

beforeAll(async () => {
  port = await vi.importActual<Surface>(resolve(sims, "route.ts"));
  proposals = await vi.importActual<Proposals>(resolve(sims, "proposal.ts"));
  const eventsProjection = await vi.importActual<{ STAGE_EVENTS: Json[] }>(resolve(sims, "fixture-events.ts"));
  const rolesProjection = await vi.importActual<{
    ROLES: Roles;
    CODEOWNERS_TEXT: string;
    PEOPLE: Record<string, unknown>;
    FUNNEL_WORKFLOW: { staged: boolean; assignAllowed: string[] };
  }>(resolve(sims, "fixture-roles.ts"));
  projections = { ...eventsProjection, ...rolesProjection };
  events = readText(resolve(fixtures, "stage-events/001-enrollment-cap.jsonl"))
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line) as Json);
  roles = JSON.parse(readText(resolve(fixtures, "roles.json"))) as Roles;
  codeowners = readText(resolve(fixtures, "CODEOWNERS"));
});

describe("the projections are the fixtures", () => {
  it("fixtureEvents.areTheSevenLinesOfTheJsonlFileInOrder", () => {
    expect(events).toHaveLength(7);
    expect(projections.STAGE_EVENTS).toEqual(events);
  });

  it("fixtureRoles.isRolesJsonWithNothingAddedOrDropped", () => {
    expect(projections.ROLES).toEqual(roles);
  });

  it("fixtureCodeowners.isTheCodeownersFileLineForLine", () => {
    expect(projections.CODEOWNERS_TEXT).toBe(codeowners);
  });

  it("people.areExactlyTheLoginsRolesJsonNamesAsOwnersAndGateOwners", () => {
    const logins = new Set([
      ...Object.values(roles.stages).map((entry) => entry.notify),
      ...Object.values(roles.rework).map((entry) => entry.notify),
      ...Object.values(roles.gates),
    ]);

    expect(Object.keys(projections.PEOPLE).sort()).toEqual([...logins].sort());
  });

  it("funnelWorkflow.isTheStagedSettingAndTheAssignAllowlistOfSdlcFunnelMd", () => {
    const workflow = readText(resolve(repo, ".github/workflows/sdlc-funnel.md"));
    const assign = /^ {2}assign-to-user:\n {4}allowed: \[([^\]]*)\]/m.exec(workflow)?.[1] ?? "";

    expect(/^ {2}staged: true$/m.test(workflow)).toBe(true);
    expect(projections.FUNNEL_WORKFLOW.staged).toBe(true);
    expect(projections.FUNNEL_WORKFLOW.assignAllowed).toEqual(assign.split(",").map((login) => login.trim()));
  });
});

describe("the port makes the same decisions as route.mjs", () => {
  it("latestEvent.everyPrefixOfTheFileAndAShuffledFile.isTheEventTheOracleChooses", () => {
    // Arrange
    const files: Json[][] = [
      ...events.map((_event, at) => events.slice(0, at + 1)),
      [events[3], events[6], events[0], events[5], events[2], events[4], events[1]] as Json[],
    ];

    // Act
    const answers = askOracle(files.map((file) => ({ fn: "latestEvent", args: [file] })));

    // Assert
    files.forEach((file, at) => {
      expect(port.latestEvent(file), `file ${at}`).toEqual(valueOf(answers[at]));
    });
    expect(port.latestEvent(files.at(-1) ?? [])).toEqual(events[6]);
  });

  it("codeownersFor.everyArtifactAndSomeThatAreNot.isWhatTheOracleSays", () => {
    const paths = [
      ...events.map((event) => event.artifact).filter((artifact): artifact is string => typeof artifact === "string"),
      "README.md",
      "dotnet/ContosoUniversity.Core/Services/EnrollmentCapPolicy.cs",
      "specs/002-other/tasks.md",
      "specs/001-enrollment-cap/qa-review.md",
    ];

    const answers = askOracle(paths.map((path) => ({ fn: "codeownersFor", args: [path, codeowners] })));

    paths.forEach((path, at) => {
      expect(port.codeownersFor(path, codeowners), path).toEqual(valueOf(answers[at]));
    });
  });

  const base = (): Json => events[6] as Json;
  const withoutPr = (): Json => {
    const { pr: _pr, ...rest } = events[2] as Json;
    return rest;
  };
  const teamOwners = "* @contoso-internal/copilot-platform\n/specs/ @blake-lead @contoso-internal/platform-team\n";

  it("route.everyFixtureEventAndEveryBranch.isTheOraclesRouteField_for_field", () => {
    // Arrange
    const cases: { event: Json; owners: string }[] = [
      ...events.map((event) => ({ event, owners: codeowners })),
      { event: { ...base(), classification: "spec-scope" }, owners: codeowners },
      { event: withoutPr(), owners: codeowners },
      { event: { ...(events[1] as Json), actor: "dana-dev" }, owners: codeowners },
      { event: { ...(events[3] as Json), actor: "someone-else" }, owners: codeowners },
      { event: { ...(events[0] as Json), issue: undefined, pr: 7 }, owners: codeowners },
      ...[...events, withoutPr()].map((event) => ({ event, owners: teamOwners })),
    ];

    // Act
    const answers = askOracle(cases.map(({ event, owners }) => ({ fn: "route", args: [event, roles, owners] })));

    // Assert
    cases.forEach(({ event, owners }, at) => {
      expect(viaJson(port.route(event, roles, owners)), JSON.stringify(event)).toEqual(valueOf(answers[at]));
    });
  });

  it("route.anEventNoRoleTableKnows.failsWithTheOraclesMessage", () => {
    const event = { ...(events[2] as Json), stage: "deploy" };

    const [answer] = askOracle([{ fn: "route", args: [event, roles, codeowners] }]);

    expect(answer).toEqual({ error: "no route for stage=deploy classification=undefined" });
    expect(() => port.route(event, roles, codeowners)).toThrow("no route for stage=deploy classification=undefined");
  });
});

/** Proposals a learner or an agent could make for a route: right, tampered, incomplete, padded, mis-addressed. */
function proposalsFor(route: Json): Output[] {
  const computed = proposals.computedProposal(route);
  const items = computed.items ?? [];
  const patch = (type: string, change: Record<string, unknown>): Output => ({
    items: items.map((item) => (item.type === type ? { ...item, ...change } : item)),
  });
  return [
    computed,
    proposals.applyEdits(computed, route, { assignee: true, status: false }),
    proposals.applyEdits(computed, route, { assignee: false, status: true }),
    proposals.applyEdits(computed, route, { assignee: true, status: true }),
    {},
    { items: [] },
    ...items.map((dropped) => ({ items: items.filter((item) => item !== dropped) })),
    ...items.map((doubled) => ({ items: [...items, doubled] })),
    { items: [...items, { type: "noop" }] },
    { items: [...items, { type: "create-issue" }] },
    { items: [{ type: "noop" }] },
    patch("assign_to_user", { issue_number: 43 }),
    patch("assign_to_user", { assignees: [] }),
    patch("assign_to_user", { assignee: "dana-dev", assignees: undefined }),
    patch("add_reviewer", { pull_request_number: 43 }),
    patch("add_reviewer", { reviewers: ["casey-qa"] }),
    patch("add_reviewer", { team_reviewers: ["copilot-platform"] }),
    patch("update_project", { content_number: 43 }),
    patch("update_project", { fields: { status: "Rework" } }),
    patch("add_comment", { item_number: 43 }),
    patch("add_comment", { item_number: undefined, pr_number: 42 }),
    patch("add_comment", { body: "no key here" }),
    patch("add_comment", { body: "@casey-qa @contoso-internal/copilot-platform correlation_key: x" }),
  ];
}

describe("the guard makes the same decisions as route.mjs --check", () => {
  /** The oracle's own route for each fixture event, which is what the real guard would compare a proposal to. */
  const oracleRoutes = (): Json[] =>
    askOracle(events.map((event) => ({ fn: "route", args: [event, roles, codeowners] }))).map(
      (answer) => valueOf(answer) as Json,
    );

  it("expectedTypes.everyFixtureRoute.isTheOraclesList", () => {
    const routes = oracleRoutes();

    const answers = askOracle(routes.map((route) => ({ fn: "expectedTypes", args: [route] })));

    routes.forEach((route, at) => {
      expect(port.expectedTypes(route), String(route.stage)).toEqual(valueOf(answers[at]));
    });
  });

  it("check.everyFixtureRouteAndEveryProposalAboutIt.isTheOraclesVerdictLineForLine", () => {
    // Arrange
    const asked = oracleRoutes().flatMap((route) => proposalsFor(route).map((output) => ({ route, output })));

    // Act
    const answers = askOracle(asked.map(({ route, output }) => ({ fn: "check", args: [route, output] })));

    // Assert
    asked.forEach(({ route, output }, at) => {
      expect(port.check(route, output), `${String(route.stage)} ${JSON.stringify(output)}`).toEqual(valueOf(answers[at]));
    });
    expect(asked.length).toBeGreaterThan(150);
  });

  it("check.theComputedProposalPassesTheRealGuardAndATamperedOneIsRejectedByIt", () => {
    // Arrange
    const routes = oracleRoutes();
    const asked = routes.flatMap((route) => {
      const computed = proposals.computedProposal(route);
      return [
        computed,
        proposals.applyEdits(computed, route, { assignee: true, status: false }),
        proposals.applyEdits(computed, route, { assignee: false, status: true }),
      ].map((output) => ({ route, output }));
    });

    // Act
    const answers = askOracle(asked.map(({ route, output }) => ({ fn: "check", args: [route, output] })));

    // Assert
    asked.forEach(({ route }, at) => {
      const lines = valueOf(answers[at]) as string[];
      const kind = ["computed", "assignee", "status"][at % 3];
      expect(lines.length, `${String(route.stage)} ${String(kind)}`).toBe(kind === "computed" ? 0 : 1);
    });
  });
});
