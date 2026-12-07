import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Upstream-only drift test for the Lab 24 rework simulation. What it shows that comes from a fixture or a script is checked against the
 * real thing: what QA reads (qa-review.md), what the lab says QA must not read, the rules the contoso-tasks fragment gives
 * `speckit.taskstoissues`, the route the rework event takes (route.mjs, run as the oracle) and how a second QA rejection is counted
 * (approvals.mjs, run as the oracle). Scripts run in Node itself in a child process: they open with a `#!/usr/bin/env node` line, which
 * Node reads and the test runner's own module transform does not.
 */

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "../../..");
const fixtures = resolve(repo, "labs/fixtures/lab24");
const sims = resolve(here, "../../client/src/labs/sims/lab24");
const ROUTE_SCRIPT = resolve(fixtures, "scripts/route.mjs");
const APPROVALS_SCRIPT = pathToFileURL(resolve(fixtures, "scripts/approvals.mjs")).href;
const ROUTE_MODULE = pathToFileURL(ROUTE_SCRIPT).href;

const readText = (path: string): string => readFileSync(path, "utf8").replace(/\r\n/g, "\n");
/** Markdown as a reader meets it: quote marks, bold marks and line wraps gone, so a sentence can be looked for whole. */
const plain = (text: string): string => text.replace(/^> ?/gm, "").replace(/\*\*/g, "").replace(/\s+/g, " ");
const viaJson = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

interface Json {
  [key: string]: unknown;
}

/** Ask a script's exports: `calls` are `[function, ...args]`, answered in order. */
function ask(moduleUrl: string, calls: readonly unknown[][]): unknown[] {
  const program = [
    `import { readFileSync } from "node:fs";`,
    `import * as oracle from ${JSON.stringify(moduleUrl)};`,
    `const calls = JSON.parse(readFileSync(0, "utf8"));`,
    `process.stdout.write(JSON.stringify(calls.map(([fn, ...args]) => oracle[fn](...args))));`,
  ].join(" ");
  const stdout = execFileSync(process.execPath, ["--input-type=module", "-e", program], {
    input: JSON.stringify(calls),
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  return JSON.parse(stdout) as unknown[];
}

interface Rework {
  QA_INPUTS: string[];
  QA_NOT_READ: string[];
  handoffFor: (classification: "implementation" | "spec-scope") => { route: Json };
  countWith: (posted: { duplicate: boolean; distinct: boolean }) => Json;
  postedReject: (kind: "duplicate" | "distinct") => Json & { body: string };
  titleOf: (task: { id: string; summary: string }) => string;
}

let rework: Rework;
let fixture: { PR_SNAPSHOT: { comments: Json[]; reviews: Json[] } };
let tasks: { T014: { id: string; summary: string }; T016: { id: string; summary: string } };
let roles: Json;
let events: Json[];
let codeowners: string;

beforeAll(async () => {
  rework = await vi.importActual<Rework>(resolve(sims, "rework-logic.ts"));
  fixture = await vi.importActual<typeof fixture>(resolve(sims, "fixture-approvals.ts"));
  tasks = await vi.importActual<typeof tasks>(resolve(sims, "fixture-task.ts"));
  roles = JSON.parse(readText(resolve(fixtures, "roles.json"))) as Json;
  codeowners = readText(resolve(fixtures, "CODEOWNERS"));
  events = readText(resolve(fixtures, "stage-events/001-enrollment-cap.jsonl"))
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line) as Json);
});

describe("fresh QA reads what the fixture says it read", () => {
  it("qaInputs.areTheInputsListedInQaReviewMd", () => {
    const review = readText(resolve(fixtures, "specs/001-enrollment-cap/qa-review.md"));
    const section = /## Inputs\n\n([\s\S]*?)\n\n## /.exec(review)?.[1] ?? "";
    const bullets = [...section.matchAll(/^- (.*)$/gm)].map((match) => (match[1] ?? "").replace(/`/g, ""));

    expect(bullets).toEqual(rework.QA_INPUTS);
    expect(plain(section)).toContain("QA read only the spec, the diff and `tasks.md`. It did not read the implementer's summary.");
  });

  it("qaNotRead.isWhatTheLabsQaCommandExplicitlyExcludes", () => {
    const lab = plain(readText(resolve(repo, "labs/lab24.md")));

    expect(lab).toContain("explicitly excludes the implementer's summary, the chat transcript and the PR description");
    expect(rework.QA_NOT_READ).toEqual(["the implementer's summary", "the chat transcript", "the PR description"]);
  });

  it("qaReview.putsTheRejectionInTheImplementationClassAndRoutesItToTheImplementerAsANewTask", () => {
    const review = readText(resolve(fixtures, "specs/001-enrollment-cap/qa-review.md"));

    expect(review).toContain("**Classification:** implementation");
    expect(review).toContain("Rework goes to the implementer as a new task (T016, superseding T014)");
    expect(review).toContain("No spec or scope change, so no review-spec re-review.");
  });
});

describe("what taskstoissues does is what the lab and the fragment say", () => {
  const fragment = (): string => plain(readText(resolve(fixtures, "contoso-tasks/commands/speckit.taskstoissues.md")));
  const lab = (): string => plain(readText(resolve(repo, "labs/lab24.md")));

  it("theDedupe.isByTheTaskIdInTheTitleAgainstOpenAndClosedIssues", () => {
    expect(lab()).toContain("It deduplicates by task ID in the title, against open _and_ closed issues.");
    expect(lab()).toContain("looks for `T014` in the title of every issue, closed ones included, and skips it if it finds one");
    expect(lab()).toContain("So you can't re-run a task by reopening its ID.");
  });

  it("theTitleRule.isTheIdAColonAndTheDescriptionAndTheDedupeDependsOnIt", () => {
    expect(fragment()).toContain("Keep the title rule above (`T001: <description>`) unchanged; the deduplication depends on it.");
    expect(lab()).toContain("Issues are titled `T014: <description>`.");
  });

  it("aSupersedingTask.linksTheOldIssueAndClosesItWithoutEditingItsTitle", () => {
    expect(fragment()).toContain("If a task has `supersedes: T###`, find that task's issue, add `Supersedes #<number>` to the new issue's body");
    expect(fragment()).toContain("close the old issue with `issue_write` (`state: closed`)");
    expect(fragment()).toContain("Do not edit the old issue's title.");
    expect(lab()).toContain("A task with `supersedes:` links the old issue and closes it.");
  });

  it("theTitlesTheSimulationUses.areTheDescriptionsOnTheFixturesRealTaskLines", () => {
    const real = readText(resolve(fixtures, "specs/001-enrollment-cap/tasks.md"));

    for (const task of [tasks.T014, tasks.T016]) {
      expect(real, task.id).toMatch(new RegExp(`^- \\[[ x]\\] ${task.id} (?:\\[P\\] )?\\[US1\\] ${task.summary} in \``, "m"));
    }
    expect(rework.titleOf(tasks.T014)).toBe("T014: Create the capacity rule");
  });

  it("reworkTaskNeedsANewIdBecauseTheFixtureSaysSo", () => {
    expect(readText(resolve(fixtures, "specs/001-enrollment-cap/tasks.md"))).toContain(
      "T016 rewrites T014 under a new ID because `taskstoissues` skips any ID\nalready used in an issue title, open or closed.",
    );
  });
});

describe("the rework event lands where route.mjs sends it", () => {
  it("handoffFor.implementation.isTheRouteTheRealScriptPrintsForTheSeededEvents", () => {
    // Arrange: `route.mjs --events stage-events` routes the newest event, the seeded rework.
    const printed = JSON.parse(execFileSync(process.execPath, [ROUTE_SCRIPT, "--events", resolve(fixtures, "stage-events")], { encoding: "utf8" })) as Json;

    // Act
    const handoff = rework.handoffFor("implementation");

    // Assert
    expect(viaJson(handoff.route)).toEqual(printed);
    expect(printed).toMatchObject({ notify: "dana-dev", surface: "Copilot CLI", project_status: "Rework", reviewers: ["blake-lead", "dana-dev"] });
  });

  it("handoffFor.specScope.isTheRouteTheRealScriptComputesForTheSameEventClassifiedSpecScope", () => {
    const reworkEvent = events.find((event) => event.stage === "rework") as Json;
    const [oracle] = ask(ROUTE_MODULE, [["route", { ...reworkEvent, classification: "spec-scope" }, roles, codeowners]]);

    expect(viaJson(rework.handoffFor("spec-scope").route)).toEqual(oracle);
    expect(oracle).toMatchObject({ notify: "blake-lead", surface: "Pull request", project_status: "Spec re-review", escalated_to: "@blake-lead" });
  });
});

describe("a second QA rejection is counted the way approvals.mjs counts it", () => {
  const withExtras = (extra: Json[]): Json => ({ comments: fixture.PR_SNAPSHOT.comments, reviews: [...fixture.PR_SNAPSHOT.reviews, ...extra] });

  it("countWith.everyCombinationOfTheTwoPostedReviews.isTheOraclesWholeResult", () => {
    // Arrange
    const combos = [
      { duplicate: false, distinct: false },
      { duplicate: true, distinct: false },
      { duplicate: false, distinct: true },
      { duplicate: true, distinct: true },
    ];
    const snapshots = combos.map((posted) =>
      withExtras([...(posted.duplicate ? [rework.postedReject("duplicate")] : []), ...(posted.distinct ? [rework.postedReject("distinct")] : [])]),
    );

    // Act
    const answers = ask(APPROVALS_SCRIPT, snapshots.map((snapshot) => ["count", snapshot, roles]));

    // Assert
    combos.forEach((posted, at) => {
      expect(viaJson(rework.countWith(posted)), JSON.stringify(posted)).toEqual(answers[at]);
    });
    expect(answers.map((answer) => (answer as Json).rework_rounds)).toEqual([1, 1, 2, 2]);
    expect(answers.map((answer) => (answer as Json).round_cap_reached)).toEqual([false, false, true, true]);
  });

  it("theRepeat.isTheSeededRejectsBodyWordForWord", () => {
    const seeded = fixture.PR_SNAPSHOT.reviews.find((review) => review.id === 7004) as Json;

    expect(rework.postedReject("duplicate").body).toBe(seeded.body);
  });
});
