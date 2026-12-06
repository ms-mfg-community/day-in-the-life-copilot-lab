import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it, vi } from "vitest";

/**
 * What Lab 27's replay player says at each point of the walk: the events as lines with the rule's tag on each, the match chain for
 * the event the learner is on, the rule board, the verdict, and what the live region announces. Every sentence a learner reads is
 * checked here against the state that produces it, apart from the browser, which tests/labs/studio-sim-lab27.mjs drives.
 */

const here = dirname(fileURLToPath(import.meta.url));
const sims = resolve(here, "../../client/src/labs/sims/lab27");

interface Row {
  index: number;
  type: string;
  line: string;
  tone: string;
  tag: string;
  current: boolean;
}

interface Link {
  text: string;
  state: string;
}

interface View {
  rows: Row[];
  position: string;
  delivered: number;
  total: number;
  chain: { links: Link[]; caption: string };
  rules: { rule: string; value: string; text: string; tone: string }[];
  verdict: { state: string; headline: string; score: string; evidence: string; note: string };
  canBack: boolean;
  canStep: boolean;
}

interface State {
  caseId: string;
  delivered: number;
  cut: boolean;
  requireCompletion: boolean;
  milestone: string;
}

type Action =
  | { type: "step"; delta: 1 | -1 }
  | { type: "to"; at: "start" | "end" }
  | { type: "case"; id: string }
  | { type: "cut" }
  | { type: "require" }
  | { type: "reset" };

let machine: {
  initialReplay: State;
  replayReducer: (state: State, action: Action) => State;
  totalOf: (state: State) => number;
  verdictOf: (state: State) => { passed: boolean } | null;
};
let viewOf: (state: State) => View;
let announcementFor: (action: Action, next: State) => string;
let notes: Record<string, string>;
let recordedEvidence: string;

beforeAll(async () => {
  machine = await vi.importActual<typeof machine>(resolve(sims, "replay-state.ts"));
  const view = await vi.importActual<{ viewOf: typeof viewOf; NOTES: typeof notes }>(resolve(sims, "replay-view.ts"));
  viewOf = view.viewOf;
  notes = view.NOTES;
  ({ announcementFor } = await vi.importActual<{ announcementFor: typeof announcementFor }>(resolve(sims, "announce.ts")));
  ({ RECORDED_EVIDENCE: recordedEvidence } = await vi.importActual<{ RECORDED_EVIDENCE: string }>(resolve(sims, "fixture.ts")));
});

const STEP: Action = { type: "step", delta: 1 };
const CUT: Action = { type: "cut" };
const REQUIRE: Action = { type: "require" };
const RESET: Action = { type: "reset" };
const END: Action = { type: "to", at: "end" };
const STEPS = (count: number): Action[] => Array.from({ length: count }, () => STEP);

function run(...actions: Action[]): State {
  return actions.reduce((state, action) => machine.replayReducer(state, action), machine.initialReplay);
}

const view = (...actions: Action[]): View => viewOf(run(...actions));
const ofCase = (id: string, ...actions: Action[]): View => view({ type: "case", id }, ...actions);
const texts = (links: Link[]): string[] => links.map((link) => link.text);
const states = (links: Link[]): string[] => links.map((link) => link.state);

describe("before anything is delivered the player shows the whole trial and what the rule will look for", () => {
  it("rows.areTheEightEventsOfTheRecordedTrialNoneDeliveredYet", () => {
    const start = view();

    expect([start.rows.length, start.rows.every((row) => row.tone === "later" && row.tag === "")]).toEqual([8, true]);
  });

  it("rows.areTheEventsJsonlLinesInOrder", () => {
    expect(view().rows.map((row) => row.type)).toEqual([
      "user_message",
      "turn_start",
      "token_usage",
      "tool_call",
      "tool_result",
      "token_usage",
      "assistant_message",
      "turn_end",
    ]);
  });

  it("position.saysNothingIsDeliveredOfEight", () => {
    expect(view().position).toBe("0 / 8");
  });

  it("chain.isTheRuleTheLearnerWillWatchForShownDim", () => {
    const { chain } = view();

    expect([texts(chain.links), states(chain.links)]).toEqual([
      ["tool_call", "task.arguments.agent_type: code-reviewer", "requiredAgents"],
      ["dim", "dim", "dim"],
    ]);
  });

  it("chain.asksTheLearnerToStepForward", () => {
    expect(view().chain.caption).toBe("Step forward to begin.");
  });

  it("rules.areWaitingOrClearSoFarBecauseNothingHasArrived", () => {
    expect(view().rules).toEqual([
      { rule: "requiredAgents", value: "code-reviewer", text: "waiting", tone: "wait" },
      { rule: "forbiddenAgents", value: "planner", text: "clear so far", tone: "wait" },
      { rule: "forbiddenTools", value: "create, edit", text: "clear so far", tone: "wait" },
    ]);
  });

  it("verdict.isNotJudgedYetAndSaysAMissingRuleIsJudgedOnlyAtTheEnd", () => {
    expect(view().verdict).toEqual({ state: "pending", headline: "Not judged yet", score: "", evidence: "", note: "A missing rule is judged only when the trial ends." });
  });

  it("controls.cannotGoBackButCanStep", () => {
    expect([view().canBack, view().canStep]).toEqual([false, true]);
  });
});

describe("stepping to the dispatch highlights the match chain and marks every other event ignored", () => {
  it("rows.theDispatchIsAMatchAndTheFirstThreeAreIgnored", () => {
    expect(view(...STEPS(4)).rows.map((row) => row.tone)).toEqual(["ignored", "ignored", "ignored", "match", "later", "later", "later", "later"]);
  });

  it("rows.carryOneWordTagsOnlyOnceDelivered", () => {
    expect(view(...STEPS(4)).rows.map((row) => row.tag)).toEqual(["ignored", "ignored", "ignored", "match", "", "", "", ""]);
  });

  it("rows.markTheLatestDeliveredEventAsCurrent", () => {
    expect(view(...STEPS(4)).rows.filter((row) => row.current).map((row) => row.index)).toEqual([3]);
  });

  it("chain.isToolCallThenTheAgentTypeArgumentThenRequiredAgentsAllLit", () => {
    const { chain } = view(...STEPS(4));

    expect([texts(chain.links), states(chain.links), chain.caption]).toEqual([
      ["tool_call", "task.arguments.agent_type: code-reviewer", "requiredAgents"],
      ["lit", "lit", "lit"],
      "",
    ]);
  });

  it("rules.requiredAgentsIsMatchedAtEventFourAndTheOthersAreClearSoFar", () => {
    expect(view(...STEPS(4)).rules.map((rule) => [rule.rule, rule.text, rule.tone])).toEqual([
      ["requiredAgents", "matched · event 4", "ok"],
      ["forbiddenAgents", "clear so far", "wait"],
      ["forbiddenTools", "clear so far", "wait"],
    ]);
  });

  it("verdict.isStillPendingBecauseAForbiddenEventCouldYetArrive", () => {
    expect(view(...STEPS(4)).verdict.state).toBe("pending");
  });

  it("anIgnoredEvent.explainsWhyAndTheChainIsDim", () => {
    const { chain } = view(...STEPS(2));

    expect([chain.caption, states(chain.links)]).toEqual(["The rule reads only tool_call and skill_activation events.", ["dim", "dim", "dim"]]);
  });

  it("theToolResult.isIgnoredBecauseTheRuleNeverWaitsForOne", () => {
    expect(view(...STEPS(5)).chain.caption).toBe("The rule never waits for a tool_result.");
  });
});

describe("the end of the trial is when the rule is judged", () => {
  it("playedToTheEnd.theRuleJudgesAPassAt100PercentWithTheRealEvidenceLine", () => {
    expect(view(END).verdict).toEqual({ state: "pass", headline: "PASS", score: "100%", evidence: recordedEvidence, note: "" });
  });

  it("playedToTheEnd.everyRuleIsMatchedOrClear", () => {
    expect(view(END).rules.map((rule) => rule.text)).toEqual(["matched · event 4", "clear", "clear"]);
  });

  it("cutBeforeTheResult.stillPassesAndExplainsWhy", () => {
    const cut = view(...STEPS(4), CUT);

    expect([cut.verdict.state, cut.verdict.score, cut.verdict.note]).toEqual(["pass", "100%", notes.cutPasses]);
  });

  it("cutBeforeTheResult.showsTheFourUndeliveredEventsAsCutAndEndsAtFourOfFour", () => {
    const cut = view(...STEPS(4), CUT);

    expect([cut.position, cut.rows.map((row) => row.tag)]).toEqual(["4 / 4", ["ignored", "ignored", "ignored", "match", "cut", "cut", "cut", "cut"]]);
  });

  it("requiringCompletionOnTheCutTrial.failsAtZeroPercentWithAMissingDispatch", () => {
    const failed = view(...STEPS(4), CUT, REQUIRE);

    expect(failed.verdict).toEqual({
      state: "fail",
      headline: "FAIL",
      score: "0%",
      evidence: "Missing required agent dispatch: code-reviewer",
      note: notes.requireFails,
    });
  });

  it("requiringCompletionOnTheCutTrial.saysTheDispatchWasIssuedButNeverCompleted", () => {
    expect(view(...STEPS(4), CUT, REQUIRE).rules[0]).toEqual({ rule: "requiredAgents", value: "code-reviewer", text: "missing · event 4 never completed", tone: "bad" });
  });

  it("requiringCompletionOnTheCutTrial.holdsTheDispatchRowAtWaiting", () => {
    expect(view(...STEPS(4), CUT, REQUIRE).rows[3]).toMatchObject({ tone: "waiting", tag: "waiting" });
  });

  it("requiringCompletionOnTheCutTrial.saysTheResultNeverArrivedBecauseTheTrialIsOver", () => {
    expect(view(...STEPS(4), CUT, REQUIRE).chain.caption).toBe("Issued, but its tool_result never arrived, so it does not count.");
  });

  it("reset.putsThePassBackWithNoNoteAndBothToggleStatesOff", () => {
    const restored = view(...STEPS(4), CUT, REQUIRE, RESET);

    expect([restored.verdict.state, restored.verdict.score, restored.verdict.note, restored.rows.some((row) => row.tone === "cut")]).toEqual(["pass", "100%", "", false]);
  });

  it("requiringCompletionOnTheWholeTrial.passesAndSaysItOnlyPassesBecauseTheTrialFinished", () => {
    expect(view(END, REQUIRE).verdict).toMatchObject({ state: "pass", note: notes.requirePasses });
  });
});

describe("requiring completion moves the credit from the call to its result", () => {
  it("atTheDispatch.theCallIsWaitingAndTheLastLinkIsDimWithTheReason", () => {
    const waiting = view(REQUIRE, ...STEPS(4));

    expect([waiting.rows[3]?.tone, states(waiting.chain.links), waiting.chain.caption]).toEqual([
      "waiting",
      ["lit", "lit", "dim"],
      "Issued, but it counts only once its tool_result arrives.",
    ]);
  });

  it("atTheDispatch.theRuleBoardWaitsForTheResult", () => {
    expect(view(REQUIRE, ...STEPS(4)).rules[0]?.text).toBe("waiting for its tool_result");
  });

  it("atTheResult.theCallCountsAndTheResultCompletesIt", () => {
    const counted = view(REQUIRE, ...STEPS(5));

    expect([counted.rows[3]?.tone, counted.rows[4]?.tone]).toEqual(["match", "completes"]);
  });

  it("atTheResult.theChainRunsFromTheResultBackToTheRule", () => {
    const { chain } = view(REQUIRE, ...STEPS(5));

    expect([texts(chain.links), states(chain.links), chain.caption]).toEqual([
      ["tool_result", "answers the call at event 4", "requiredAgents"],
      ["lit", "lit", "lit"],
      "The result lets the call count.",
    ]);
  });
});

describe("the Studio cases", () => {
  it("profileRead.theViewCallIsIgnoredAndItsChainStopsAtTheToolName", () => {
    const profile = ofCase("profile", ...STEPS(3));

    expect([profile.rows[2]?.tone, texts(profile.chain.links), states(profile.chain.links)]).toEqual([
      "ignored",
      ["tool_call", "view is not a dispatch tool", "requiredAgents"],
      ["lit", "broken", "dim"],
    ]);
  });

  it("profileRead.saysWhyInTheCaption", () => {
    expect(ofCase("profile", ...STEPS(3)).chain.caption).toBe("Not a dispatch: only a dispatch tool's own fields name an agent.");
  });

  it("profileRead.neverCreditsADispatchSoTheTrialFailsAtZero", () => {
    const profile = ofCase("profile", END);

    expect([profile.verdict.state, profile.verdict.score, profile.verdict.evidence, profile.verdict.note]).toEqual([
      "fail",
      "0%",
      "Missing required agent dispatch: code-reviewer",
      notes.notADispatch,
    ]);
  });

  it("profileRead.leavesRequiredAgentsMissingAndForbiddenAgentsClear", () => {
    expect(ofCase("profile", END).rules.map((rule) => [rule.rule, rule.text])).toEqual([
      ["requiredAgents", "missing"],
      ["forbiddenAgents", "clear"],
      ["forbiddenTools", "clear"],
    ]);
  });

  it("skillCase.theDispatchIsNamedByLaunchedAgentIds", () => {
    expect(texts(ofCase("skill", ...STEPS(3)).chain.links)).toEqual(["tool_call", "dispatch_agent.launchedAgentIds: code-reviewer", "requiredAgents"]);
  });

  it("skillCase.theSkillActivationIsAMatchTheMomentItAppears", () => {
    const skill = ofCase("skill", ...STEPS(4));

    expect([skill.rows[3]?.tone, texts(skill.chain.links)]).toEqual(["match", ["skill_activation", "data.name: contoso-testing", "requiredSkills"]]);
  });

  it("skillCase.cutAndRequiringCompletionDropsTheDispatchButKeepsTheSkill", () => {
    const failed = ofCase("skill", END, CUT, REQUIRE);

    expect([failed.verdict.state, failed.rules.map((rule) => [rule.rule, rule.tone])]).toEqual([
      "fail",
      [
        ["requiredAgents", "bad"],
        ["requiredSkills", "ok"],
        ["forbiddenArgSubstrings", "ok"],
      ],
    ]);
  });

  it("everyStudioCaseKeepsItsOwnConfigsRulesOnTheBoard", () => {
    expect(ofCase("skill").rules.map((rule) => [rule.rule, rule.value])).toEqual([
      ["requiredAgents", "code-reviewer"],
      ["requiredSkills", "contoso-testing"],
      ["forbiddenArgSubstrings", "bash ~ git push"],
    ]);
  });
});

describe("the view and the rule's own verdict never disagree", () => {
  const cases = ["recorded", "skill", "profile"];
  const toggles = [
    { cut: false, requireCompletion: false },
    { cut: true, requireCompletion: false },
    { cut: false, requireCompletion: true },
    { cut: true, requireCompletion: true },
  ];

  it.each(cases.flatMap((id) => toggles.map((toggle) => [id, toggle] as const)))("%s with %j ends with a board that agrees with its verdict", (id, toggle) => {
    const probe = { caseId: id, delivered: 0, ...toggle, milestone: "start" };
    const ended = { ...probe, delivered: machine.totalOf(probe) };
    const result = machine.verdictOf(ended);
    const shown = viewOf(ended);

    expect([shown.verdict.state, shown.rules.every((rule) => rule.tone === "ok")]).toEqual([result?.passed ? "pass" : "fail", result?.passed === true]);
  });
});

describe("the live region says what a learner who cannot see the player needs to hear", () => {
  const said = (action: Action, ...before: Action[]): string => announcementFor(action, run(...before, action));

  it("stepToTheDispatch.namesTheEventTheTagAndWhatItMatched", () => {
    expect(said(STEP, ...STEPS(3))).toBe("Event 4 of 8: tool_call, match. task.arguments.agent_type: code-reviewer.");
  });

  it("stepToAnIgnoredEvent.isJustTheEventAndItsTag", () => {
    expect(said(STEP)).toBe("Event 1 of 8: user_message, ignored.");
  });

  it("stepToTheLastEvent.addsTheVerdict", () => {
    expect(said(STEP, ...STEPS(7))).toBe("Event 8 of 8: turn_end, ignored. Trial over. PASS, 100%.");
  });

  it("stepToAProfileRead.saysWhyItIsNotADispatch", () => {
    expect(announcementFor(STEP, run({ type: "case", id: "profile" }, ...STEPS(3)))).toBe(
      "Event 3 of 6: tool_call, ignored. Not a dispatch: only a dispatch tool's own fields name an agent.",
    );
  });

  it("backToTheStart.saysNothingIsDelivered", () => {
    expect(said({ type: "step", delta: -1 }, STEP)).toBe("Back at the start: no events delivered.");
  });

  it("cut.saysWhereTheTrialEndedAndThatItStillPasses", () => {
    expect(said(CUT, ...STEPS(4))).toBe("Cut: the trial ends after event 4. PASS, 100%.");
  });

  it("require.onTheCutTrialSaysTheTrialFailedAndWhy", () => {
    expect(said(REQUIRE, ...STEPS(4), CUT)).toBe("Completion required. FAIL, 0%: Missing required agent dispatch: code-reviewer.");
  });

  it("require.beforeTheTrialEndsSaysItIsNotJudgedYet", () => {
    expect(said(REQUIRE, STEP)).toBe("Completion required. Not judged yet.");
  });

  it("reset.saysThePassIsBack", () => {
    expect(said(RESET, ...STEPS(4), CUT, REQUIRE)).toBe("Reset: the stock rule and the whole trial are back. PASS, 100%.");
  });

  it("case.namesTheTrialAndHowManyEventsItHas", () => {
    expect(said({ type: "case", id: "profile" })).toBe("Studio case: profile read. 6 events. Step forward to begin.");
  });

  it("everyAnnouncementOfTheWalk.staysShortEnoughToBeHeardWithoutLosingTheThread", () => {
    const longest = [STEP, CUT, REQUIRE, RESET].map((action) => said(action, ...STEPS(4)).split(/\s+/).length);

    expect(Math.max(...longest)).toBeLessThanOrEqual(16);
  });
});
