import { beforeEach, describe, expect, it } from "vitest";
import { fileExists, readWorkspaceFile, resetSandbox, writeWorkspaceFile } from "../src/sandbox.js";
import { runTerminalLine, type TermBlock } from "../src/sim-terminal.js";
import { runVerify } from "../src/verify.js";

/**
 * Lab 23's bench handlers after Loop A (the spec's A3). The bench replays the lab's `specify workflow` commands in the
 * workspace shell, and it used to get two things wrong: it rejected `on_reject: rework` at `resolve`, where real Spec Kit
 * passes it and fails only at `run`, and it manufactured the approval on `resume`. It has no interactive terminal, so per
 * labs/lab23.md section 23.7 a gate it asks again returns PAUSED instead of prompting, and the browser runner is where a gate
 * is answered. The assertions that pinned the old behaviour in sim-terminal.test.ts and the Track 5 tables are updated beside
 * this; this file is the behaviour itself.
 */

const OVERLAY_PATH = ".specify/workflows/overlays/speckit/contoso-stages.yml";
const RUN_STATE_PATH = ".specify/workflows/runs/7996baf9/state.json";

const OVERLAY_YML = `id: contoso-stages
extends: speckit
priority: 10

edits:
  - insert_before: specify
    step:
      id: epic
      command: speckit.contoso-review.epic

  - insert_before: specify
    step:
      id: review-epic
      type: gate
      options: [approve, reject]
      on_reject: retry

  - insert_after: implement
    step:
      id: qa-review
      command: speckit.contoso-review.qa-review

  - insert_after: implement
    step:
      id: review-qa
      type: gate
      options: [approve, reject]
      on_reject: retry
`;

const withRework = (yml: string): string => yml.replaceAll("on_reject: retry", "on_reject: rework");

beforeEach(() => {
  resetSandbox();
});

const run = (line: string): TermBlock[] => runTerminalLine(line, "shell").blocks;
const textOf = (blocks: readonly TermBlock[]): string => blocks.map((block) => block.text).join("\n");
const hasError = (blocks: readonly TermBlock[]): boolean => blocks.some((block) => block.tone === "error");
const writeOverlay = (yml: string = OVERLAY_YML): void => writeWorkspaceFile(OVERLAY_PATH, yml);

const ATTRIBUTION = [
  "Step attribution:",
  "  • epic: project:contoso-stages",
  "  • review-epic: project:contoso-stages",
  "  • specify: base",
  "  • review-spec: base",
  "  • plan: base",
  "  • review-plan: base",
  "  • tasks: base",
  "  • implement: base",
  "  • qa-review: project:contoso-stages",
  "  • review-qa: project:contoso-stages",
];
const RESOLVED_TICK = "✓ Resolved speckit: 10 steps, 4 from project:contoso-stages.";

describe("resolve checks the anchors and nothing else (labs/lab23.md section 23.8, caveat 5)", () => {
  it("resolve.reworkOnEveryGate.passesWithTheUsualTenRowsAndATick", () => {
    writeOverlay(withRework(OVERLAY_YML));

    const blocks = run("specify workflow resolve speckit");

    expect(hasError(blocks)).toBe(false);
    expect(blocks.map((block) => block.text)).toEqual([...ATTRIBUTION, RESOLVED_TICK]);
    expect(blocks.at(-1)?.tone).toBe("success");
    expect(blocks.every((block) => block.sim)).toBe(true);
  });

  it("resolve.reworkOnTheReviewQaGateOnly.passesToo", () => {
    const retry = "on_reject: retry";
    const last = OVERLAY_YML.lastIndexOf(retry);
    writeOverlay(`${OVERLAY_YML.slice(0, last)}on_reject: rework${OVERLAY_YML.slice(last + retry.length)}`);

    expect(hasError(run("specify workflow resolve speckit"))).toBe(false);
  });

  it("resolve.reworkOnReject.noLongerSaysTheBenchChecksItAtBothStages", () => {
    writeOverlay(withRework(OVERLAY_YML));

    const text = textOf(run("specify workflow resolve speckit"));

    expect(text).not.toContain("Heads-up");
    expect(text).not.toContain("Lab Studio checks it at both");
    expect(text).not.toContain("on_reject");
  });

  it("resolve.theCardOverlay.endsWithTheSameTickAfterTheSameTenRows", () => {
    writeOverlay();

    expect(run("specify workflow resolve speckit").map((block) => block.text)).toEqual([...ATTRIBUTION, RESOLVED_TICK]);
  });

  it.each([
    ["a gate with no on_reject", OVERLAY_YML.replaceAll("      on_reject: retry\n", "")],
    ["abort on every gate", OVERLAY_YML.replaceAll("on_reject: retry", "on_reject: abort")],
    ["skip on every gate", OVERLAY_YML.replaceAll("on_reject: retry", "on_reject: skip")],
  ])("resolve.%s.passesBecauseOnRejectIsNotItsBusiness", (_name, yml) => {
    writeOverlay(yml);

    const blocks = run("specify workflow resolve speckit");

    expect(hasError(blocks)).toBe(false);
    expect(blocks.map((block) => block.text)).toContain(RESOLVED_TICK);
  });

  it.each([
    [
      "an extends that is not speckit",
      OVERLAY_YML.replace("extends: speckit", "extends: contoso-sdlc"),
      "must declare 'extends: speckit'",
    ],
    [
      "an anchor on a step the overlay inserted",
      OVERLAY_YML.replace(
        "insert_before: specify\n    step:\n      id: review-epic",
        "insert_after: epic\n    step:\n      id: review-epic",
      ),
      "Edit 1: anchor 'epic' does not match any base step id.",
    ],
    [
      "no insert_after: implement",
      OVERLAY_YML.replaceAll("insert_after: implement", "insert_after: tasks"),
      "must anchor its stages on base steps",
    ],
  ])("resolve.%s.stillFails", (_name, yml, message) => {
    writeOverlay(yml);

    const blocks = run("specify workflow resolve speckit");

    expect(blocks[0]?.tone).toBe("error");
    expect(textOf(blocks)).toContain(message);
    expect(textOf(blocks)).not.toContain(RESOLVED_TICK);
  });

  it("resolve.noOverlayYet.stillNamesTheExtendedWorkflowsPath", () => {
    const blocks = run("specify workflow resolve speckit");

    expect(blocks[0]?.tone).toBe("error");
    expect(textOf(blocks)).toContain(OVERLAY_PATH);
  });
});

describe("run keeps the full check, so rework is refused there and only there", () => {
  it("run.reworkOnReject.failsWithTheAllowedValuesAndWritesNoRunState", () => {
    writeOverlay(withRework(OVERLAY_YML));

    const blocks = run("specify workflow run speckit");

    expect(blocks[0]?.tone).toBe("error");
    expect(textOf(blocks)).toContain("'on_reject' must be 'abort', 'skip', or 'retry' (found 'rework')");
    expect(textOf(blocks)).not.toContain("Heads-up");
    expect(fileExists(RUN_STATE_PATH)).toBe(false);
  });

  it("run.rejectedRerun.preservesTheExistingPausedStateFile", () => {
    writeOverlay();
    run("specify workflow run speckit");
    run("specify workflow resume 7996baf9");
    const paused = readWorkspaceFile(RUN_STATE_PATH);
    writeOverlay(withRework(OVERLAY_YML));

    const refused = run("specify workflow run speckit");

    expect(textOf(refused)).toContain("(found 'rework')");
    expect(readWorkspaceFile(RUN_STATE_PATH)).toBe(paused);
  });

  it("verify.reworkOnReject.stillFailsTheStepsOwnCheck", () => {
    writeOverlay(withRework(OVERLAY_YML));

    const verified = runVerify("lab23/overlay");

    expect(verified.pass).toBe(false);
    expect(verified.message).toContain("(found 'rework')");
  });

  it("run.theStagesOfTheLabsMatrix.resolvePassesThenRunFailsForTheSameFile", () => {
    writeOverlay(withRework(OVERLAY_YML));

    const resolved = run("specify workflow resolve speckit");
    const ran = run("specify workflow run speckit");

    expect([hasError(resolved), hasError(ran)]).toEqual([false, true]);
  });

  it.each([
    ["no on_reject at all", OVERLAY_YML.replaceAll("      on_reject: retry\n", "")],
    ["abort on every gate", OVERLAY_YML.replaceAll("on_reject: retry", "on_reject: abort")],
  ])("run.%s.stillAsksForRetryBecauseTheBenchParksOnAGate", (_name, yml) => {
    writeOverlay(yml);

    const blocks = run("specify workflow run speckit");

    expect(hasError(blocks)).toBe(true);
    expect(textOf(blocks)).toContain("set 'on_reject: retry'");
    expect(fileExists(RUN_STATE_PATH)).toBe(false);
  });
});

describe("a quoted or spaced on_reject is the same gate policy as a bare one", () => {
  // YAML reads rework, "rework" and 'rework' as one value, so the bench must too. The lab asks the learner to try
  // `on_reject: rework` on the gate the run parks on, review-qa, and ordinary quotes are as likely as none. The first
  // gate still says retry, which is all the old check needed: it could not see the quoted value, so it never judged it.
  const reviewQaOnly = (line: string): string => {
    const retry = "on_reject: retry";
    const last = OVERLAY_YML.lastIndexOf(retry);
    return `${OVERLAY_YML.slice(0, last)}${line}${OVERLAY_YML.slice(last + retry.length)}`;
  };
  const everyGate = (line: string): string => OVERLAY_YML.replaceAll("on_reject: retry", line);
  const crlf = (yml: string): string => yml.replaceAll("\n", "\r\n");

  const REFUSED: ReadonlyArray<readonly [name: string, yml: string, found: string]> = [
    ["double quotes", reviewQaOnly('on_reject: "rework"'), "rework"],
    ["single quotes", reviewQaOnly("on_reject: 'rework'"), "rework"],
    ["double quotes and a trailing comment", reviewQaOnly('on_reject: "rework" # sent back'), "rework"],
    ["whitespace inside a quoted retry", reviewQaOnly('on_reject: " retry "'), " retry "],
    ["a quoted key", reviewQaOnly('"on_reject": rework'), "rework"],
    ["a space before the colon", reviewQaOnly("on_reject : rework"), "rework"],
    ["double quotes and Windows line endings", crlf(reviewQaOnly('on_reject: "rework"')), "rework"],
    ["a list instead of one word", reviewQaOnly("on_reject: [retry]"), "[retry]"],
    ["a wrapped indented rework on the next line", reviewQaOnly("on_reject:\n        rework"), "rework"],
    ["a wrapped quoted rework on the next line", reviewQaOnly('on_reject:\n        "rework"'), "rework"],
    ["an empty on_reject followed by a sibling key", reviewQaOnly("on_reject:"), ""],
  ];

  it.each(REFUSED)("refused.%s.resolvePassesRunRefusesAndWritesNoRunStateAndVerifyFails", (_name, yml, found) => {
    writeOverlay(yml);

    const resolved = run("specify workflow resolve speckit");
    const ran = run("specify workflow run speckit");
    const verified = runVerify("lab23/overlay");

    expect(hasError(resolved)).toBe(false);
    expect(textOf(resolved)).toContain(RESOLVED_TICK);
    expect(ran[0]?.tone).toBe("error");
    expect(textOf(ran)).toContain(`'on_reject' must be 'abort', 'skip', or 'retry' (found '${found}')`);
    expect(fileExists(RUN_STATE_PATH)).toBe(false);
    expect(verified.pass).toBe(false);
    expect(verified.message).toContain(`(found '${found}')`);
  });

  const ACCEPTED: ReadonlyArray<readonly [name: string, yml: string]> = [
    ["double quotes", everyGate('on_reject: "retry"')],
    ["single quotes", everyGate("on_reject: 'retry'")],
    ["double quotes and a trailing comment", everyGate('on_reject: "retry" # parks the run')],
    ["a quoted key", everyGate('"on_reject": retry')],
    ["a space before the colon", everyGate("on_reject : retry")],
    ["double quotes and Windows line endings", crlf(everyGate('on_reject: "retry"'))],
    ["bare words and Windows line endings", crlf(OVERLAY_YML)],
    ["a wrapped indented retry on the next line", reviewQaOnly("on_reject:\n        retry")],
    ["a wrapped quoted retry with comments", reviewQaOnly('on_reject: # policy\n        # wrapped\n        "retry" # parks')],
  ];

  it.each(ACCEPTED)("accepted.%s.runParksTheRunAndVerifyPasses", (_name, yml) => {
    writeOverlay(yml);

    const ran = run("specify workflow run speckit");
    const verified = runVerify("lab23/overlay");

    expect(hasError(ran)).toBe(false);
    expect(JSON.parse(readWorkspaceFile(RUN_STATE_PATH)).status).toBe("paused");
    expect(verified.pass).toBe(true);
  });

  it("run.abortInQuotesOnEveryGate.stillAsksForRetryAndDoesNotCallAbortInvalid", () => {
    writeOverlay(everyGate('on_reject: "abort"'));

    const ran = run("specify workflow run speckit");

    expect(hasError(ran)).toBe(true);
    expect(textOf(ran)).toContain("set 'on_reject: retry'");
    expect(textOf(ran)).not.toContain("found");
    expect(fileExists(RUN_STATE_PATH)).toBe(false);
  });

  it("run.aCommentedOutQuotedRework.isNotAValue", () => {
    writeOverlay(`${OVERLAY_YML}# on_reject: "rework" is refused\n`);

    expect(hasError(run("specify workflow run speckit"))).toBe(false);
    expect(runVerify("lab23/overlay").pass).toBe(true);
  });
});

describe("resume re-asks the gate, and with no interactive terminal it returns PAUSED", () => {
  const parkTheRun = (): void => {
    writeOverlay();
    run("specify workflow run speckit");
  };

  it("resume.pausedRun.saysTheGateRanAgainAndReturnedPausedInsteadOfPrompting", () => {
    parkTheRun();

    const blocks = run("specify workflow resume 7996baf9");
    const text = textOf(blocks);

    expect(hasError(blocks)).toBe(false);
    expect(blocks.every((block) => block.sim)).toBe(true);
    expect(text).toContain("Gate review-qa ran again");
    expect(text).toContain("no interactive terminal");
    expect(text).toContain("PAUSED instead of prompting");
    expect(text).toContain(
      "Status: paused | Run ID: 7996baf9 (stopped at gate review-qa — resume with: specify workflow resume 7996baf9)",
    );
  });

  it("resume.pausedRun.sendsTheLearnerToTheBrowserRunnerAndInventsNoFlag", () => {
    parkTheRun();

    const text = textOf(run("specify workflow resume 7996baf9"));

    expect(text).toContain("The browser runner in this lab is where a gate is answered.");
    expect(text).not.toMatch(/\s--[a-z]/);
    expect(text).not.toMatch(/approve|approved|completed/i);
  });

  it("resume.pausedRun.endsWithTheLineTheTrackFiveTablesWaitFor", () => {
    parkTheRun();

    const blocks = run("specify workflow resume 7996baf9");

    expect(blocks.at(-1)?.text).toContain("is where a gate is answered.");
  });

  it("resume.pausedRun.leavesStateJsonPausedAtReviewQaAndNeverCompletesIt", () => {
    parkTheRun();

    run("specify workflow resume 7996baf9");

    const saved = readWorkspaceFile(RUN_STATE_PATH);
    expect(saved).toContain('"status": "paused"');
    expect(JSON.parse(saved)).toEqual({
      run_id: "7996baf9",
      workflow_id: "speckit",
      status: "paused",
      current_step_id: "review-qa",
      on_reject: "retry",
    });
    expect(saved).not.toContain("completed");
  });

  it("resume.calledAgain.isRepeatableAndStillPaused", () => {
    parkTheRun();

    const first = textOf(run("specify workflow resume 7996baf9"));
    const second = textOf(run("specify workflow resume 7996baf9"));

    expect(second).toBe(first);
    expect(JSON.parse(readWorkspaceFile(RUN_STATE_PATH)).status).toBe("paused");
  });

  it("resume.afterTheOverlayChanges.reasksFromTheSavedRunInsteadOfValidatingTheCurrentOverlay", () => {
    parkTheRun();
    const saved = JSON.parse(readWorkspaceFile(RUN_STATE_PATH));
    writeOverlay(withRework(OVERLAY_YML));

    const resumed = run("specify workflow resume 7996baf9");

    expect(hasError(resumed)).toBe(false);
    expect(textOf(resumed)).toContain("Gate review-qa ran again.");
    expect(JSON.parse(readWorkspaceFile(RUN_STATE_PATH))).toEqual(saved);
  });

  it("status.afterResume.stillReadsPausedInTextAndJson", () => {
    parkTheRun();
    run("specify workflow resume 7996baf9");

    expect(textOf(run("specify workflow status 7996baf9"))).toBe(
      "Status: paused | Run ID: 7996baf9 (stopped at gate review-qa — resume with: specify workflow resume 7996baf9)",
    );
    expect(JSON.parse(textOf(run("specify workflow status 7996baf9 --json"))).status).toBe("paused");
  });

  it("resume.noRunYet.stillErrorsAsBefore", () => {
    const blocks = run("specify workflow resume 7996baf9");

    expect(blocks[0]?.tone).toBe("error");
    expect(textOf(blocks)).toContain("run '7996baf9' not found");
  });

  it("resume.aRunThatIsNotPaused.stillCannotBeResumed", () => {
    writeWorkspaceFile(RUN_STATE_PATH, JSON.stringify({ run_id: "7996baf9", status: "completed" }));

    const blocks = run("specify workflow resume 7996baf9");

    expect(blocks[0]?.tone).toBe("error");
    expect(textOf(blocks)).toContain("is completed, not paused");
  });
});
