import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { dirname } from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";

/**
 * The pure logic behind Lab 27's replay player: how an event is drawn as a line, what the two what-ifs do to a trial, which rule
 * values an event satisfies or trips, and the reducer that moves the learner from the first event to a restored pass. These read
 * the real modules through the same graph the studio builds. lab27-fixture-parity.test.ts holds them to the real grader scripts.
 */

const here = dirname(fileURLToPath(import.meta.url));
const sims = resolve(here, "../../client/src/labs/sims/lab27");

interface Ev {
  type: string;
  agentId?: string;
  data?: Record<string, unknown>;
}

interface Variant {
  cut: boolean;
  requireCompletion: boolean;
}

interface Hit {
  kind: string;
  rule: string;
  value: string;
  via?: unknown;
}

interface Judgement {
  state: string;
  hits: Hit[];
  reason: string;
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

interface Trial {
  id: string;
  events: Ev[];
  configText: string;
}

interface Config {
  [key: string]: unknown;
}

let eventLine: (event: Ev) => string;
let replay: {
  cutIndex: (events: readonly Ev[]) => number;
  cutBeforeResult: (events: readonly Ev[]) => Ev[];
  completedCallsOnly: (events: readonly Ev[]) => Ev[];
  completedWithin: (events: readonly Ev[], at: number) => boolean;
  hitsOf: (event: Ev, config: Config) => Hit[];
  judgeEvents: (delivered: readonly Ev[], config: Config, variant: Variant) => Judgement[];
  isBroken: (variant: Variant) => boolean;
  REASON_NOT_A_DISPATCH: string;
};
let machine: {
  initialReplay: State;
  replayReducer: (state: State, action: Action) => State;
  totalOf: (state: State) => number;
  hasEnded: (state: State) => boolean;
  verdictOf: (state: State) => { passed: boolean; score: number; evidence: string } | null;
};
let fixture: { CASES: Trial[]; configOf: (trial: Trial) => Config; caseById: (id: string) => Trial };

beforeAll(async () => {
  ({ eventLine } = await vi.importActual<{ eventLine: typeof eventLine }>(resolve(sims, "event-line.ts")));
  replay = await vi.importActual<typeof replay>(resolve(sims, "replay.ts"));
  machine = await vi.importActual<typeof machine>(resolve(sims, "replay-state.ts"));
  fixture = await vi.importActual<typeof fixture>(resolve(sims, "fixture.ts"));
});

const trial = (id: string): Trial => fixture.CASES.find((candidate) => candidate.id === id) as Trial;
const eventsOf = (id: string): Ev[] => trial(id).events;
const configOf = (id: string): Config => fixture.configOf(trial(id));
const STOCK: Variant = { cut: false, requireCompletion: false };
const REQUIRE: Variant = { cut: false, requireCompletion: true };

/** Fold actions into the state the learner would be in after performing them, starting from the first screen. */
function run(...actions: Action[]): State {
  return actions.reduce((state, action) => machine.replayReducer(state, action), machine.initialReplay);
}

const STEP: Action = { type: "step", delta: 1 };
const BACK: Action = { type: "step", delta: -1 };
const CUT: Action = { type: "cut" };
const REQUIRE_COMPLETION: Action = { type: "require" };
const RESET: Action = { type: "reset" };
const TO_THE_DISPATCH: Action[] = [STEP, STEP, STEP, STEP];

describe("eventLine draws an event as the JSON line a rule can read", () => {
  it("userMessage.showsOnlyItsType", () => {
    expect(eventLine(eventsOf("recorded")[0] as Ev)).toBe('{"type":"user_message"}');
  });

  it("dispatch.showsToolNameAndAgentTypeAndLeavesTheLongPromptOut", () => {
    expect(eventLine(eventsOf("recorded")[3] as Ev)).toBe('{"type":"tool_call","data":{"toolName":"task","arguments":{"agent_type":"code-reviewer"}}}');
  });

  it("toolResult.showsWhichToolAnswered", () => {
    expect(eventLine(eventsOf("recorded")[4] as Ev)).toBe('{"type":"tool_result","data":{"toolName":"task"}}');
  });

  it("profileRead.showsThePathItRead", () => {
    expect(eventLine(eventsOf("profile")[2] as Ev)).toBe('{"type":"tool_call","data":{"toolName":"view","arguments":{"path":".github/agents/code-reviewer.agent.md"}}}');
  });

  it("launchedAgents.areShownAsTheyAre", () => {
    expect(eventLine(eventsOf("skill")[2] as Ev)).toBe('{"type":"tool_call","data":{"toolName":"dispatch_agent","launchedAgentIds":["code-reviewer"]}}');
  });

  it("skillActivation.showsItsName", () => {
    expect(eventLine(eventsOf("skill")[3] as Ev)).toBe('{"type":"skill_activation","data":{"name":"contoso-testing"}}');
  });

  it("agentId.isKeptBecauseTheRuleReadsIt", () => {
    expect(eventLine({ type: "tool_call", agentId: "planner", data: { toolName: "x" } })).toBe('{"type":"tool_call","agentId":"planner","data":{"toolName":"x"}}');
  });

  it("everyLineOfEveryCase.carriesNoTimestampCostPromptOrRawUnit", () => {
    const lines = fixture.CASES.flatMap((one) => one.events.map(eventLine)).join("\n");

    expect(lines).not.toMatch(/timestamp|turnId|"turn"|cost|prompt|content|nano|inputTokens/);
  });
});

describe("the two what-ifs change the trial or the grader's view of it", () => {
  it("cutIndex.isWhereTheFirstToolResultWouldArrive", () => {
    expect(replay.cutIndex(eventsOf("recorded"))).toBe(4);
  });

  it("cutIndex.isMinusOneWhenThereIsNothingToCut", () => {
    expect(replay.cutIndex([{ type: "user_message" }])).toBe(-1);
  });

  it("cutBeforeResult.endsTheRecordedTrialAtItsDispatch", () => {
    expect(replay.cutBeforeResult(eventsOf("recorded")).map((event) => event.type)).toEqual(["user_message", "turn_start", "token_usage", "tool_call"]);
  });

  it("cutBeforeResult.leavesATrialWithNoResultAsItIs", () => {
    const events: Ev[] = [{ type: "user_message" }, { type: "tool_call", data: { toolName: "task" } }];

    expect(replay.cutBeforeResult(events)).toEqual(events);
  });

  it("completedCallsOnly.keepsTheDispatchOfAFinishedTrial", () => {
    expect(replay.completedCallsOnly(eventsOf("recorded")).map((event) => event.type)).toContain("tool_call");
  });

  it("completedCallsOnly.dropsADispatchWhoseResultNeverArrived", () => {
    expect(replay.completedCallsOnly(replay.cutBeforeResult(eventsOf("recorded"))).map((event) => event.type)).toEqual(["user_message", "turn_start", "token_usage"]);
  });

  it("completedCallsOnly.doesNotCreditATaskWithAnotherTasksResult", () => {
    const reviewer = eventsOf("recorded")[3] as Ev;
    const result = eventsOf("recorded")[4] as Ev;
    const other: Ev = {
      ...reviewer,
      data: { ...reviewer.data, toolCallId: "call-002", arguments: { agent_type: "contoso-qa" } },
    };
    const otherResult: Ev = { ...result, data: { ...result.data, toolCallId: "call-002" } };

    const credited = replay.completedCallsOnly([reviewer, other, otherResult]);

    expect(credited).toEqual([other, otherResult]);
  });

  it("completedCallsOnly.dropsACallWithNoIdBecauseNoResultCanBeMatchedToIt", () => {
    const events: Ev[] = [{ type: "tool_call", data: { toolName: "task" } }, { type: "tool_result", data: { toolName: "task" } }];

    expect(replay.completedCallsOnly(events)).toEqual([events[1]]);
  });

  it("completedCallsOnly.neverTouchesASkillActivationBecauseItHasNoResultToWaitFor", () => {
    expect(replay.completedCallsOnly(replay.cutBeforeResult(eventsOf("skill"))).map((event) => event.type)).toContain("skill_activation");
  });

  it("completedWithin.looksOnlyForwardFromTheCall", () => {
    const events: Ev[] = [
      { type: "tool_result", data: { toolCallId: "a" } },
      { type: "tool_call", data: { toolCallId: "a" } },
    ];

    expect(replay.completedWithin(events, 1)).toBe(false);
  });

  it("isBroken.isTrueForEitherWhatIfAndFalseForNeither", () => {
    expect([replay.isBroken(STOCK), replay.isBroken({ cut: true, requireCompletion: false }), replay.isBroken(REQUIRE)]).toEqual([false, true, true]);
  });
});

describe("hitsOf names the rule value an event satisfies or trips", () => {
  it("dispatchByAgentType.satisfiesRequiredAgentsAndSaysWhichArgumentNamedIt", () => {
    expect(replay.hitsOf(eventsOf("recorded")[3] as Ev, configOf("recorded"))).toEqual([
      { kind: "required", rule: "requiredAgents", value: "code-reviewer", via: { how: "argument", key: "agent_type" } },
    ]);
  });

  it("dispatchByLaunchedAgentIds.saysItWasLaunchedAgentIds", () => {
    expect(replay.hitsOf(eventsOf("skill")[2] as Ev, configOf("skill"))[0]?.via).toEqual({ how: "launchedAgentIds" });
  });

  it("skillActivation.satisfiesRequiredSkills", () => {
    expect(replay.hitsOf(eventsOf("skill")[3] as Ev, configOf("skill"))).toEqual([{ kind: "required", rule: "requiredSkills", value: "contoso-testing" }]);
  });

  it("aForbiddenTool.isATripNotAMatch", () => {
    const edit: Ev = { type: "tool_call", data: { toolName: "edit", toolCallId: "x", arguments: { path: "a.cs" } } };

    expect(replay.hitsOf(edit, configOf("recorded"))).toEqual([{ kind: "forbidden", rule: "forbiddenTools", value: "edit" }]);
  });

  it("aForbiddenArgumentSubstring.isNamedWithItsToolAndText", () => {
    const push: Ev = { type: "tool_call", data: { toolName: "bash", toolCallId: "x", arguments: { command: "git push origin main" } } };

    expect(replay.hitsOf(push, configOf("skill"))).toEqual([{ kind: "forbidden", rule: "forbiddenArgSubstrings", value: "bash ~ git push" }]);
  });

  it("aProfileRead.satisfiesNothingEvenThoughItsPathNamesTheAgent", () => {
    expect(replay.hitsOf(eventsOf("profile")[2] as Ev, configOf("profile"))).toEqual([]);
  });

  it.each(["user_message", "turn_start", "token_usage", "tool_result", "assistant_message", "turn_end"])("%s.isNeverReadByTheRule", (type) => {
    expect(replay.hitsOf({ type, data: { toolName: "task", arguments: { agent_type: "code-reviewer" } } }, configOf("recorded"))).toEqual([]);
  });
});

describe("judgeEvents says what the grader made of each delivered event", () => {
  const states = (id: string, delivered: number, variant: Variant): string[] =>
    replay.judgeEvents(eventsOf(id).slice(0, delivered), configOf(id), variant).map((judgement) => judgement.state);

  it("stockRule.matchesOnlyTheDispatchAndIgnoresEveryOtherEventOfTheRecordedTrial", () => {
    expect(states("recorded", 8, STOCK)).toEqual(["ignored", "ignored", "ignored", "match", "ignored", "ignored", "ignored", "ignored"]);
  });

  it("stockRule.ignoresAToolResultBecauseItNeverWaitsForOne", () => {
    expect(replay.judgeEvents(eventsOf("recorded"), configOf("recorded"), STOCK)[4]?.reason).toBe("The rule never waits for a tool_result.");
  });

  it("stockRule.saysWhyAUserMessageIsIgnored", () => {
    expect(replay.judgeEvents(eventsOf("recorded"), configOf("recorded"), STOCK)[0]?.reason).toBe("The rule reads only tool_call and skill_activation events.");
  });

  it("requireCompletion.holdsTheDispatchBackUntilItsResultHasBeenDelivered", () => {
    expect(states("recorded", 4, REQUIRE)).toEqual(["ignored", "ignored", "ignored", "waiting"]);
  });

  it("requireCompletion.countsTheDispatchAndMarksTheResultThatCompletedIt", () => {
    expect(states("recorded", 5, REQUIRE)).toEqual(["ignored", "ignored", "ignored", "match", "completes"]);
  });

  it("aProfileRead.isIgnoredAsNotADispatch", () => {
    expect(replay.judgeEvents(eventsOf("profile"), configOf("profile"), STOCK)[2]).toMatchObject({ state: "ignored", reason: replay.REASON_NOT_A_DISPATCH });
  });

  it("aCallNoRuleNames.isIgnoredWithTheShortReason", () => {
    const view: Ev = { type: "tool_call", data: { toolName: "view", toolCallId: "c", arguments: { path: "README.md" } } };

    expect(replay.judgeEvents([view], configOf("recorded"), STOCK)[0]).toMatchObject({ state: "ignored", reason: "No rule names it." });
  });

  it("aForbiddenCall.isATripRatherThanAMatch", () => {
    const edit: Ev = { type: "tool_call", data: { toolName: "edit", toolCallId: "c", arguments: { path: "a.cs" } } };

    expect(replay.judgeEvents([edit], configOf("recorded"), STOCK)[0]?.state).toBe("trip");
  });
});

describe("the reducer takes the learner from the first event to a restored pass", () => {
  it("initial.hasDeliveredNothingAndHasNoVerdict", () => {
    expect([machine.initialReplay.delivered, machine.hasEnded(machine.initialReplay), machine.verdictOf(machine.initialReplay)]).toEqual([0, false, null]);
  });

  it("step.fourTimesLandsOnTheDispatchOfTheRecordedTrial", () => {
    expect(run(...TO_THE_DISPATCH).delivered).toBe(4);
  });

  it("step.pastTheLastEventChangesNothingAndReturnsTheSameState", () => {
    const end = run({ type: "to", at: "end" });

    expect(machine.replayReducer(end, STEP)).toBe(end);
  });

  it("back.beforeTheFirstEventChangesNothingAndReturnsTheSameState", () => {
    expect(machine.replayReducer(machine.initialReplay, BACK)).toBe(machine.initialReplay);
  });

  it("back.goesOneEventBackAndTheTrialIsNoLongerOver", () => {
    expect(machine.hasEnded(run({ type: "to", at: "end" }, BACK))).toBe(false);
  });

  it("to.endDeliversEveryEventAndTheRuleJudgesThemAPassAtFullScore", () => {
    expect(machine.verdictOf(run({ type: "to", at: "end" }))).toMatchObject({ passed: true, score: 1 });
  });

  it("to.startDeliversNothing", () => {
    expect(run(STEP, STEP, { type: "to", at: "start" }).delivered).toBe(0);
  });

  it("cut.endsTheTrialAtTheDispatchWithoutMoreSteps", () => {
    const cut = run(...TO_THE_DISPATCH, CUT);

    expect([cut.cut, cut.delivered, machine.totalOf(cut), machine.hasEnded(cut)]).toEqual([true, 4, 4, true]);
  });

  it("cut.beforeAnyStepAlsoJumpsToTheEndOfTheCutTrial", () => {
    expect(run(CUT).delivered).toBe(4);
  });

  it("cut.stillPassesBecauseTheRuleReadsTheCallWhenItIsIssued", () => {
    expect(machine.verdictOf(run(...TO_THE_DISPATCH, CUT))).toMatchObject({ passed: true, score: 1 });
  });

  it("cut.pressedAgainRestoresTheWholeTrialWithoutMovingTheLearner", () => {
    const whole = run(...TO_THE_DISPATCH, CUT, CUT);

    expect([whole.cut, whole.delivered, machine.totalOf(whole), machine.hasEnded(whole)]).toEqual([false, 4, 8, false]);
  });

  it("require.onACutTrialFailsAtZeroWithAMissingDispatch", () => {
    expect(machine.verdictOf(run(...TO_THE_DISPATCH, CUT, REQUIRE_COMPLETION))).toEqual({
      name: "tool-calls-issued",
      kind: "code",
      passed: false,
      score: 0,
      evidence: "Missing required agent dispatch: code-reviewer",
    });
  });

  it("require.onAWholeTrialStillPassesBecauseItsResultArrived", () => {
    expect(machine.verdictOf(run({ type: "to", at: "end" }, REQUIRE_COMPLETION))).toMatchObject({ passed: true, score: 1 });
  });

  it("reset.undoesBothWhatIfsAndPlaysTheWholeTrialToItsPass", () => {
    const back = run(...TO_THE_DISPATCH, CUT, REQUIRE_COMPLETION, RESET);

    expect([back.cut, back.requireCompletion, back.delivered, machine.verdictOf(back)?.passed]).toEqual([false, false, 8, true]);
  });

  it("case.switchingStartsTheNewTrialOverWithBothWhatIfsOff", () => {
    const next = run(...TO_THE_DISPATCH, CUT, REQUIRE_COMPLETION, { type: "case", id: "profile" });

    expect([next.caseId, next.delivered, next.cut, next.requireCompletion]).toEqual(["profile", 0, false, false]);
  });

  it("case.choosingTheCaseAlreadyChosenChangesNothing", () => {
    expect(machine.replayReducer(machine.initialReplay, { type: "case", id: "recorded" })).toBe(machine.initialReplay);
  });
});

describe("the milestone moves along: seen the pass, caused a fail, restored the pass", () => {
  it("seeingThePassIsTheFirstMilestone", () => {
    expect(run(...TO_THE_DISPATCH, CUT).milestone).toBe("saw-pass");
  });

  it("causingAFailAfterThePassIsTheSecond", () => {
    expect(run(...TO_THE_DISPATCH, CUT, REQUIRE_COMPLETION).milestone).toBe("saw-fail");
  });

  it("resetRestoringThePassAfterTheFailIsTheThirdAndFinishesTheStep", () => {
    expect(run(...TO_THE_DISPATCH, CUT, REQUIRE_COMPLETION, RESET).milestone).toBe("restored");
  });

  it("aTrialStillRunningHasNoVerdictSoNothingMovesWhileTheLearnerSteps", () => {
    expect(run(...TO_THE_DISPATCH).milestone).toBe("start");
  });

  it("aFailBeforeAnyPassWasSeenDoesNotCount", () => {
    expect(run(REQUIRE_COMPLETION, CUT).milestone).toBe("start");
  });

  it("andThePassThatResetThenShowsIsOnlyTheFirstOne", () => {
    expect(run(REQUIRE_COMPLETION, CUT, RESET).milestone).toBe("saw-pass");
  });

  it("turningTheBreaksOffAndPlayingOnToTheEndAlsoRestoresThePass", () => {
    const fixed = run(...TO_THE_DISPATCH, CUT, REQUIRE_COMPLETION, REQUIRE_COMPLETION, CUT, { type: "to", at: "end" });

    expect([fixed.cut, fixed.requireCompletion, fixed.milestone]).toEqual([false, false, "restored"]);
  });

  it("aPassWhileAWhatIfIsStillOnDoesNotRestoreIt", () => {
    expect(run(...TO_THE_DISPATCH, CUT, REQUIRE_COMPLETION, REQUIRE_COMPLETION).milestone).toBe("saw-fail");
  });

  it("restoredIsFinalSoBreakingTheGraderAgainTakesNothingBack", () => {
    expect(run(...TO_THE_DISPATCH, CUT, REQUIRE_COMPLETION, RESET, CUT, REQUIRE_COMPLETION).milestone).toBe("restored");
  });

  it("theProfileReadNeverAdvancesItBecauseItNeverPassesAndSoNothingWasBroken", () => {
    expect(run({ type: "case", id: "profile" }, { type: "to", at: "end" }, REQUIRE_COMPLETION, CUT, RESET).milestone).toBe("start");
  });

  it("aFailThatTheLearnerDidNotCauseIsNotCountedEvenAfterAPassOnAnotherTrial", () => {
    const profile = run({ type: "to", at: "end" }, { type: "case", id: "profile" }, { type: "to", at: "end" });

    expect([machine.verdictOf(profile)?.passed, profile.milestone]).toEqual([false, "start"]);
  });

  it("theSkillCaseCanBeBrokenAndRestoredToo", () => {
    expect(run({ type: "case", id: "skill" }, { type: "to", at: "end" }, CUT, REQUIRE_COMPLETION, RESET).milestone).toBe("restored");
  });
});

describe("the path to restored is walked on one trial", () => {
  // Choosing another trial drops both what-ifs, so a break made on the last trial is gone without the learner having put it right.
  // The pass seen, the fail caused and the pass put back are three things that happen to the same trial, or the step is not done.
  const END: Action = { type: "to", at: "end" };
  const TO_RECORDED: Action = { type: "case", id: "recorded" };
  const TO_SKILL: Action = { type: "case", id: "skill" };
  const TO_PROFILE: Action = { type: "case", id: "profile" };
  const BROKEN_RECORDED_TRIAL: Action[] = [END, CUT, REQUIRE_COMPLETION];

  it("aBrokenTrialLeftForAnotherOneIsNotRestoredByThatOnesPass", () => {
    const skill = run(...BROKEN_RECORDED_TRIAL, TO_SKILL, END);

    expect([machine.verdictOf(skill)?.passed, skill.milestone]).toEqual([true, "saw-pass"]);
  });

  it("leavingATrialStartsThePathOverAtOnceNotWhenThePassComes", () => {
    expect(run(...BROKEN_RECORDED_TRIAL, TO_SKILL).milestone).toBe("start");
  });

  it("comingBackToTheTrialThatWasBrokenDoesNotRestoreItEither", () => {
    const back = run(...BROKEN_RECORDED_TRIAL, TO_SKILL, TO_RECORDED, END);

    expect([machine.verdictOf(back)?.passed, back.milestone]).toEqual([true, "saw-pass"]);
  });

  it("theProfileReadAfterABrokenTrialStartsThePathOverAndNeverAdvancesIt", () => {
    expect(run(...BROKEN_RECORDED_TRIAL, TO_PROFILE, END, RESET).milestone).toBe("start");
  });

  it("aPassSeenOnAnotherTrialIsNotThisTrialsPass", () => {
    // Without ever seeing the skill trial pass, break it and put it back: only the recorded trial's pass was seen.
    const skill = run(END, TO_SKILL, REQUIRE_COMPLETION, CUT, RESET);

    expect([machine.verdictOf(skill)?.passed, skill.milestone]).toEqual([true, "saw-pass"]);
  });

  it("theWholePathWalkedOnTheSecondTrialStillFinishesTheStep", () => {
    expect(run(...BROKEN_RECORDED_TRIAL, TO_SKILL, END, CUT, REQUIRE_COMPLETION, RESET).milestone).toBe("restored");
  });

  it("theWholePathWalkedAfterComingBackToTheRecordedTrialStillFinishesTheStep", () => {
    expect(run(...BROKEN_RECORDED_TRIAL, TO_SKILL, TO_RECORDED, END, CUT, REQUIRE_COMPLETION, RESET).milestone).toBe("restored");
  });

  it("aFinishedPathStaysFinishedWhicheverTrialIsChosenNext", () => {
    expect(run(...TO_THE_DISPATCH, CUT, REQUIRE_COMPLETION, RESET, TO_SKILL).milestone).toBe("restored");
  });

  it("choosingTheTrialAlreadyOnTheScreenKeepsThePath", () => {
    const broken = run(...BROKEN_RECORDED_TRIAL);

    expect(machine.replayReducer(broken, TO_RECORDED)).toBe(broken);
  });
});
