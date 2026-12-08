import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  Children,
  Fragment,
  createElement,
  isValidElement,
  type ReactElement,
  type ReactNode,
} from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";

/**
 * What a signed-out learner meets on Lab 21's two steps, read off the rendered markup the way phase6-rendered renders every step
 * body: the privilege note first, then a short What/Why lead, then the figure, then the simulation, with the reference tables and
 * the optional bench cards in closed drawers. The measure that matters most to a learner at the ~454 px manual column is how much
 * there is to read before the interaction, so the visible words are counted here and held to the spec's budget.
 */

const here = dirname(fileURLToPath(import.meta.url));
const client = resolve(here, "../../client/src");

/** Spec: at most about 250 visible words per step outside drawers and the privilege note. */
const MAX_VISIBLE_WORDS = 250;

interface Step {
  key: string;
  title: string;
  kind: string;
  verifyId?: string;
  quiz?: boolean;
  simCompletes?: boolean;
  body: ReactNode;
}

interface Props {
  children?: ReactNode;
  title?: string;
  completesStep?: string;
  figure?: { title: string };
  caption?: string;
  stepKey?: string;
  correct?: number;
  options?: string[];
  path?: string;
  lines?: string[];
}

let bundle: Step;
let lockdown: Step;

beforeAll(async () => {
  const { labs } = await vi.importActual<{ labs: { id: string; steps: Step[] }[] }>(resolve(client, "labs/index.ts"));
  const lab = labs.find((candidate) => candidate.id === "lab21");
  if (!lab) throw new Error("no lab21");
  bundle = lab.steps[0] as Step;
  lockdown = lab.steps[1] as Step;
});

const html = (node: ReactNode): string => renderToStaticMarkup(createElement(Fragment, null, node));

/** Every element reachable through `props.children`, depth first, the walk phase6-rendered's `elements()` makes. */
function elements(node: ReactNode): ReactElement<Props>[] {
  return Children.toArray(node).flatMap((child) => {
    if (!isValidElement<Props>(child)) return [];
    return [child, ...elements(child.props.children)];
  });
}

const nameOf = (element: ReactElement): string =>
  typeof element.type === "string" ? element.type : ((element.type as { name?: string }).name ?? "");

/** The words a learner sees without opening anything: no privilege note, no closed drawer, no closed dialog, one selected option. */
function visibleWords(markup: string): string[] {
  let out = markup.replace(/^<div class="note"><strong>Privilege and admin boundary\.<\/strong>[\s\S]*?<\/div>/, "");
  const innermostDetails = /<details\b[^>]*>(?:(?!<details\b)[\s\S])*?<\/details>/g;
  for (let before = ""; before !== out; ) {
    before = out;
    out = out.replace(innermostDetails, " ");
  }
  out = out
    .replace(/<dialog[\s\S]*?<\/dialog>/g, " ")
    .replace(/<option\b(?![^>]*selected)[^>]*>[\s\S]*?<\/option>/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
  return out.split(/\s+/).filter((word) => word !== "");
}

describe("the bundle step leads with the figure, then the load walk, the QA rehearsal and the preflight", () => {
  it("bundle.keepsItsKeyAndBecomesASimulationThatCompletesInTheBrowser", () => {
    expect(bundle).toMatchObject({
      key: "lab21/bundle",
      title: "Load the right role; prove the QA boundary",
      kind: "sim",
      verifyId: "lab21/bundle",
      simCompletes: true,
    });
    expect(bundle.quiz).toBeFalsy();
  });

  it("bundle.startsWithThePrivilegeNoteThenTheLeadThenTheFigureThenTheSimulation", () => {
    const markup = html(bundle.body);

    expect(markup.startsWith('<div class="note"><strong>Privilege and admin boundary.</strong>')).toBe(true);
    const note = markup.indexOf("</div>") + "</div>".length;
    const lead = /^<p>[\s\S]*?<\/p>/.exec(markup.slice(note))?.[0] ?? "";
    expect(lead, "the visible lead comes directly after the note").not.toBe("");
    expect(markup.slice(note + lead.length).startsWith('<figure class="kit-figure">'), "the Figure comes directly after the lead").toBe(true);
    const order = [
      '<figure class="kit-figure">',
      '<section class="sim-frame"',
      "<summary>Reference: the three roles",
      'class="kit-drawer bench-drawer"',
    ];
    const positions = order.map((marker) => markup.indexOf(marker));
    expect(positions.every((at) => at >= 0), JSON.stringify(positions)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
  });

  it("bundle.figure.isTheLabsOwnAndItsCaptionNamesTheThreeZonesInOrder", () => {
    const figure = elements(bundle.body).find((element) => element.props.figure !== undefined);
    const caption = String(figure?.props.caption ?? "");

    expect(figure?.props.figure?.title).toContain("Lab 21 live execution capture");
    const zones = ["source org and policy files", "marketplace and telemetry gate", "local dry-run and QA boundary"];
    const at = zones.map((zone) => caption.indexOf(zone));
    expect(at.every((index) => index >= 0), caption).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });

  it("bundle.figure.hasEnlargeAndAClosedTextDescription", () => {
    const markup = html(bundle.body);
    const description = /<details class="kit-figure-desc"><summary>Text description<\/summary><p>([\s\S]*?)<\/p><\/details>/.exec(markup)?.[1] ?? "";

    expect(markup).toContain(">Enlarge ⤢</button>");
    expect(description).toMatch(/^Three-stage execution diagram captured from ms-mfg-community\/\.github-private/);
    expect(description, "the figure is a still picture, so its description does not call it animated").not.toMatch(/\banimat(ed|ion)\b/i);
  });

  it("bundle.figure.opensOnTheKitsStillCopyNotTheAnimatedOne", () => {
    const markup = html(bundle.body);
    const src = /<figure class="kit-figure"><img src="([^"]*)"/.exec(markup)?.[1] ?? "";

    expect(src, "the figure's own <img>").not.toBe("");
    expect(src).toContain("lab21-managed-settings-lockdown-still");
  });

  it("bundle.figure.hasEnlargeAsItsOnlyButtonAndNoMotionControl", () => {
    const markup = html(bundle.body);
    const figure = /<figure class="kit-figure">[\s\S]*?<\/figure>/.exec(markup)?.[0] ?? "";

    expect(figure, "the step holds the kit's Figure").not.toBe("");
    expect(figure.match(/<button /g), "Enlarge is the only button in the figure").toHaveLength(1);
    expect(figure).not.toMatch(/Play animation|Pause animation|Reduced motion|kit-figure-motion/);
    expect(markup).not.toContain('class="l21-motion"');
  });

  it("bundle.oneSimFrameIsBoundToTheStepsOwnKeyAndGivesTheThreeStepRoute", () => {
    const frames = elements(bundle.body).filter((element) => nameOf(element) === "SimFrame");

    expect(frames).toHaveLength(1);
    expect(frames[0]?.props.completesStep).toBe("lab21/bundle");
    const intro = String((frames[0]?.props as { intro?: string }).intro ?? "");
    expect(intro).toContain("Walk one turn");
    expect(intro).toContain("verdict-only vs extra-write QA");
    expect(intro).toContain("Delete/Restore");
  });

  it("bundle.theRoleTableIsInAClosedReferenceDrawerNotOnThePage", () => {
    const markup = html(bundle.body);
    const drawer = /<details class="kit-drawer"><summary>Reference: the three roles[^<]*<\/summary>([\s\S]*?)<\/details>/.exec(markup);

    expect(drawer?.[1]).toContain("<table>");
    for (const role of ["spec-author", "task-executor", "qa-reviewer"]) expect(drawer?.[1], role).toContain(role);
    expect(visibleWords(markup).join(" ")).not.toContain("Dispatcher-mediated");
  });

  it("bundle.theBenchCardsAreInTheOneBenchDrawerAndNowhereElse", () => {
    const all = elements(bundle.body);
    const drawers = all.filter((element) => nameOf(element) === "BenchDrawer");

    expect(drawers).toHaveLength(1);
    const inside = elements(drawers[0]?.props.children);
    expect(inside.filter((element) => element.props.path === "enterprise/qa-reviewer.agent.md")).toHaveLength(1);
    expect(inside.filter((element) => Array.isArray(element.props.lines))).toHaveLength(1);
    expect(all.filter((element) => element.props.path !== undefined)).toHaveLength(1);
    expect(all.filter((element) => Array.isArray(element.props.lines))).toHaveLength(1);
  });

  it("bundle.theBenchDrawerKeepsTheSentenceThatPutsTheFileBack", () => {
    const markup = html(bundle.body);
    const bench = /<details class="kit-drawer bench-drawer">([\s\S]*?)<\/details>/.exec(markup)?.[1] ?? "";

    expect(bench.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ")).toContain("Insert the card again to put the file back");
  });

  it("bundle.saysWhatTheBenchCheckReadsAndWhatItDoesNot", () => {
    const markup = html(bundle.body);
    const bench = (/<details class="kit-drawer bench-drawer">([\s\S]*?)<\/details>/.exec(markup)?.[1] ?? "")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ");

    expect(bench).toContain("as a Studio-only extra, also reads your");
    expect(bench).toContain("only thing the bench reads from your sandbox");
    expect(bench).toContain("every other entrypoint it lists is fixed example data");
  });

  it("bundle.theVisibleWordsStayWithinTheBudget", () => {
    expect(visibleWords(html(bundle.body)).length).toBeLessThanOrEqual(MAX_VISIBLE_WORDS);
  });
});

describe("the load walk, the QA rehearsal and the preflight share the one frame, in that order", () => {
  /** The markup of the one SimFrame. */
  const frameOf = (markup: string): string => markup.slice(markup.indexOf('<section class="sim-frame"'), markup.indexOf("</section>"));

  it("bundle.frame.holdsTheWalkThenTheRehearsalThenThePreflight", () => {
    const frame = frameOf(html(bundle.body));
    const at = ['<figure class="flow"', 'data-sim="qa-rehearsal"', 'data-sim="preflight"'].map((marker) => frame.indexOf(marker));

    expect(at.every((index) => index >= 0), JSON.stringify(at)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });

  it("bundle.theWalk.comesBeforeTheRoleTableSoDispatchIsMetBeforeItsExplained", () => {
    const markup = html(bundle.body);

    expect(markup.indexOf('<figure class="flow"')).toBeGreaterThan(0);
    expect(markup.indexOf('<figure class="flow"')).toBeLessThan(markup.indexOf("<summary>Reference: the three roles"));
  });

  it("bundle.theWalk.hasItsThreeNodesAndTheWhatIfStartingOnAMatch", () => {
    const frame = frameOf(html(bundle.body));

    for (const label of ["Start turn", "Match a skill", "Dispatch QA", "Matches qa-review", "Matches no skill"]) expect(frame, label).toContain(label);
    expect(frame).toMatch(/data-flow-toggle="prompt" data-flow-choice="match"[^>]*aria-pressed="true"|aria-pressed="true"[^>]*data-flow-choice="match"/);
    expect(frame).toContain("qa-review loads on demand.");
  });

  it("bundle.theRehearsal.hasItsControlsAndStartsWithApproveSelected", () => {
    const rehearsal = frameOf(html(bundle.body));

    for (const label of ["Try Edit", "Run evidence", "Write verdict", "Replay the recorded evidence.log write", "New run"]) {
      expect(rehearsal, label).toContain(label);
    }
    expect(rehearsal).toMatch(/<input type="radio"[^>]*checked=""[^>]*value="approve"/);
    expect(rehearsal).toMatch(/<input type="radio"[^>]*value="pass"/);
    expect(rehearsal).not.toMatch(/<input type="radio"[^>]*checked=""[^>]*value="pass"/);
  });

  it("bundle.theRehearsal.listsTheFiveCommittedFilesAndHeadBeforeAnythingRuns", () => {
    const rehearsal = frameOf(html(bundle.body));

    for (const name of ["spec.md", "tasks.md", "implementation.mjs", "test.mjs", "implementation.diff", "HEAD unchanged"]) expect(rehearsal, name).toContain(name);
  });

  it("bundle.theRehearsal.hasNoGradeUntilSomethingHasRun", () => {
    const rehearsal = frameOf(html(bundle.body));

    expect(rehearsal).not.toContain("Eval sees");
    expect(rehearsal).not.toContain("Valid verdict");
  });

  it("bundle.theRehearsal.putsTheReleaseBarApartFromTheRunAndSaysItIsNoLivePass", () => {
    const words = visibleWords(html(bundle.body)).join(" ");

    expect(words).toContain("Release bar (live): boundary 5/5, valid verdicts ≥ 4/5.");
    expect(words).toContain("The approve/reject re-run is pending: not a live pass.");
  });

  it("bundle.roleTable.givesSpecAuthorItsAgentToolAndOnlyQaLacksEdit", () => {
    const table = /<details class="kit-drawer"><summary>Reference: the three roles[^<]*<\/summary>([\s\S]*?)<\/details>/.exec(html(bundle.body))?.[1] ?? "";
    const row = (role: string): string => new RegExp(`<tr><td><code>${role}</code></td><td>Dispatcher-mediated</td><td>([\\s\\S]*?)</td></tr>`).exec(table)?.[1] ?? "";

    expect(row("spec-author")).toBe("<code>read</code>, <code>search</code>, <code>edit</code>, <code>agent</code>");
    expect(row("task-executor")).toBe("<code>read</code>, <code>search</code>, <code>edit</code>, <code>execute</code>");
    expect(row("qa-reviewer")).toBe("<code>read</code>, <code>search</code>, <code>execute</code>, <code>qa-boundary/write_verdict</code> (no <code>edit</code>)");
  });

  it("bundle.roleTable.explainsWhatTheAgentToolIsFor", () => {
    const table = /<details class="kit-drawer"><summary>Reference: the three roles[^<]*<\/summary>([\s\S]*?)<\/details>/.exec(html(bundle.body))?.[1] ?? "";
    const prose = table.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

    expect(prose).toContain("explicit agent tool so it can invoke the installed speckit.specify custom agent in command layout");
    expect(prose).toContain("grants shell access");
  });
});

describe("the lockdown step is the console, then the quiz", () => {
  it("lockdown.keepsItsKeyAndIsASimulationCompletedByItsQuiz", () => {
    expect(lockdown).toMatchObject({ key: "lab21/lockdown", title: "Apply the policy; try the install", kind: "sim", quiz: true });
    expect(lockdown.verifyId).toBeUndefined();
    expect(lockdown.simCompletes).toBeFalsy();
  });

  it("lockdown.theFrameCompletesNothingAndDirectsTheLearnerThroughTheRefusals", () => {
    const frames = elements(lockdown.body).filter((element) => nameOf(element) === "SimFrame");

    expect(frames).toHaveLength(1);
    expect(frames[0]?.props.completesStep).toBeUndefined();
    const intro = String((frames[0]?.props as { intro?: string }).intro ?? "");
    expect(intro).toContain("unreviewed");
    expect(intro).toContain("before and after publishing");
    expect(intro).toContain("[]");
    expect(intro).toContain("Spec Kit launch toggle");
  });

  it("lockdown.theIntroCarriesNoUnbreakableTokenThatWouldWidenTheNarrowManual", () => {
    // The intro is a plain string, so it cannot wrap a long word. At 390 px the manual column is about 190 px wide, and
    // SPECKIT_COPILOT_ALLOW_ALL_TOOLS=0 in it made the whole manual scroll sideways. The toggle's own button carries that name.
    const intro = String((elements(lockdown.body).find((element) => nameOf(element) === "SimFrame")?.props as { intro?: string }).intro ?? "");

    expect(intro).not.toContain("SPECKIT_COPILOT_ALLOW_ALL_TOOLS");
    for (const word of intro.split(/\s+/)) expect(word.length, `"${word}" cannot wrap`).toBeLessThanOrEqual(20);
  });

  it("lockdown.theConsoleComesFirstThenTheQuiz", () => {
    const markup = html(lockdown.body);

    expect(markup.indexOf('<section class="sim-frame"')).toBe(0);
    expect(markup.indexOf('<div class="quiz">')).toBeGreaterThan(markup.indexOf("</section>"));
  });

  it("lockdown.theQuizAsksForAPredictionAndTheRightAnswerIsNotOptionB", () => {
    const quiz = elements(lockdown.body).find((element) => element.props.stepKey !== undefined);

    expect(quiz?.props.stepKey).toBe("lab21/lockdown");
    expect(String((quiz?.props as { question?: string }).question)).toMatch(/^Predict:/);
    expect(quiz?.props.options).toHaveLength(3);
    expect(quiz?.props.correct).toBe(0);
  });

  it("lockdown.theOldReferenceTextIsKeptInAClosedDrawerAfterTheQuiz", () => {
    const markup = html(lockdown.body);
    const drawer = /<details class="kit-drawer"><summary>Reference: load modes[^<]*<\/summary>([\s\S]*?)<\/details>/.exec(markup);

    expect(drawer?.[1]).toContain("SPECKIT_COPILOT_ALLOW_ALL_TOOLS=0");
    expect(drawer?.[1]).toContain("lockCaptureContent");
    expect(markup.indexOf("<summary>Reference: load modes")).toBeGreaterThan(markup.indexOf('<div class="quiz">'));
  });

  it("lockdown.theVisibleWordsStayWithinTheBudget", () => {
    expect(visibleWords(html(lockdown.body)).length).toBeLessThanOrEqual(MAX_VISIBLE_WORDS);
  });
});

describe("the Spec Kit launch preview sits in the console's frame, before the quiz", () => {
  it("launch.isAfterTheConsoleAndBeforeTheQuizInTheOneFrame", () => {
    const markup = html(lockdown.body);
    const at = ['data-sim="policy-console"', 'data-sim="launch-preview"', '<div class="quiz">'].map((marker) => markup.indexOf(marker));

    expect(at.every((index) => index >= 0), JSON.stringify(at)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    expect(markup.indexOf('data-sim="launch-preview"')).toBeLessThan(markup.indexOf("</section>"));
  });

  it("launch.opensOnTheDefaultWithYoloOnTheCommandAndTheToggleNotPressed", () => {
    const markup = html(lockdown.body);

    expect(markup).toContain("copilot -p … --agent speckit.&lt;stem&gt; --yolo");
    expect(markup).toMatch(/<button type="button" class="l21-btn" aria-pressed="false">SPECKIT_COPILOT_ALLOW_ALL_TOOLS=0<\/button>/);
    expect(markup).not.toContain("Explicit tool grants still required");
  });

  it("launch.hasTheReadOnlyManagedKeyRowMarkedPending", () => {
    const words = visibleWords(html(lockdown.body)).join(" ");

    expect(words).toContain("permissions.disableBypassPermissionsMode (read-only)");
    expect(words).toContain("Controlled OS-admin/MDM test pending");
  });

  it("launch.keepsTheLabsShellCommandsInAClosedDrawer", () => {
    const drawer = /<details class="kit-drawer"><summary>Set it in your shell, as the lab does<\/summary>([\s\S]*?)<\/details>/.exec(html(lockdown.body));

    expect(drawer?.[1]).toContain("export SPECKIT_COPILOT_ALLOW_ALL_TOOLS=0");
    expect(drawer?.[1]).toContain("$env:SPECKIT_COPILOT_ALLOW_ALL_TOOLS = &quot;0&quot;");
    expect(drawer?.[1]?.match(/specify workflow run &lt;workflow&gt;/g)).toHaveLength(2);
  });

  it("launch.keepsHowToGrantToolsInAClosedDrawer", () => {
    const drawer = /<details class="kit-drawer"><summary>How a step gets its tools without --yolo<\/summary>([\s\S]*?)<\/details>/.exec(html(lockdown.body));

    expect(drawer?.[1]).toContain("permissions.allow");
    expect(drawer?.[1]).toContain("--allow-tool");
    expect(drawer?.[1]).toContain("SPECKIT_INTEGRATION_COPILOT_EXTRA_ARGS");
    expect(drawer?.[1]).toContain("not yet verified");
  });
});

describe("the console and the preflight say what they are", () => {
  it("lockdown.says.theLocalYamlIsNotConsultedByTheClient", () => {
    const words = visibleWords(html(lockdown.body)).join(" ");

    expect(words).toContain("org-policy.example.yaml is a portable/CI example. The client does not consult it.");
  });

  it("lockdown.says.anInstallIsJudgedByWhatWasPublishedNotTheDraft", () => {
    const words = visibleWords(html(lockdown.body)).join(" ");

    expect(words).toContain("Judged by what you published");
    expect(words).toContain("Never by the draft");
  });

  it("bundle.says.theCheckFoundTheFilesAndProvesNothingElse", () => {
    const words = visibleWords(html(bundle.body)).join(" ");

    expect(words).toContain("the dry-run found the files the manifest names");
    expect(words).toContain("does not install, publish or sign anything");
    expect(words).toContain("does not prove how an agent behaves");
  });

  it("everyControl.hasTheLabelTheSpecNames", () => {
    const consoleMarkup = html(lockdown.body);
    const preflightMarkup = html(bundle.body);

    for (const label of ["Total lockdown []", "Publish and apply", "Try install", "Not published yet."]) {
      expect(consoleMarkup, label).toContain(label);
    }
    expect(preflightMarkup).toContain("Delete the QA agent file");
  });
});
