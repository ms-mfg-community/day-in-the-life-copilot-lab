import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";

/**
 * The approvals timeline as the learner receives it, in each state that matters: nothing tried, each attempt tried, the seed counted. These
 * render the timeline's markup (client/src/labs/sims/lab24/ApprovalsParts.tsx) on the server the way phase6-rendered does, so a component that
 * reached for window or document while rendering fails here, and read the markup for what a learner and a screen reader are given: GitHub's
 * metadata as read-only text, the marker body in a closed drawer of its own, the three buttons, each row's reason and what is on file. What a
 * click does is the state machine's (lab24-approvals-sim.test.ts) and the browser acceptance test's (tests/labs/studio-sim-lab24.mjs).
 */

const here = dirname(fileURLToPath(import.meta.url));
const sims = resolve(here, "../../client/src/labs/sims/lab24");

interface State {
  tried: readonly number[];
  counted: boolean;
}

interface Parts {
  ApprovalsBody: (props: { state: State; act: () => void }) => JSX.Element;
}

let parts: Parts;
let initial: State;

beforeAll(async () => {
  parts = await vi.importActual<Parts>(resolve(sims, "ApprovalsParts.tsx"));
  ({ initialApprovals: initial } = await vi.importActual<{ initialApprovals: State }>(resolve(sims, "approvals-state.ts")));
});

const render = (state: State): string => renderToStaticMarkup(createElement(parts.ApprovalsBody, { state, act: () => undefined }));

const row = (markup: string, id: number): string =>
  new RegExp(`<li class="apv-row[^"]*" data-apv-item="${id}">[\\s\\S]*?</li>`).exec(markup)?.[0] ?? "";

const DANA = 9002;
const CASEY_APPROVED = 7003;

describe("the timeline before anything is tried", () => {
  it("groups.areTheEpicsIssueAndThePullRequestWithEarlierApprovalsInAClosedDisclosureAndQaRowsVisible", () => {
    const markup = render(initial);

    expect(markup).toContain('<details class="l24-more apv-earlier" data-apv="earlier"><summary>Earlier approvals: Issue #101 &amp; PR #42 (4)</summary>');
    expect(markup).toContain('<p class="apv-heading" role="heading" aria-level="3">Issue #101</p>');
    expect(markup).toContain('<p class="apv-heading" role="heading" aria-level="3">PR #42 · review-qa</p>');
    expect(markup).toContain('<ol class="apv-rows" aria-label="Issue #101, oldest first">');
    expect(markup).toContain('<ol class="apv-rows" aria-label="PR #42, oldest first">');
    expect([...markup.matchAll(/data-apv-item="(\d+)"/g)].map((match) => match[1])).toEqual(["9001", "7001", "9003", "7002", "9002", "7003", "7004"]);
  });

  it("rows.showOnlyWhatGithubSaysAsReadOnlyTextInAGroupLabelledThatWay", () => {
    const dana = row(render(initial), DANA);
    const casey = row(render(initial), CASEY_APPROVED);

    expect(dana).toContain('<div class="apv-meta" role="group" aria-label="GitHub metadata, read-only">');
    expect(dana).toContain('<strong class="apv-author">dana-dev</strong>');
    expect(dana).toContain('<span class="apv-kind">comment</span>');
    expect(dana).not.toContain("apv-state");
    expect(dana).toContain('<time class="apv-time" dateTime="2026-05-06T16:25:00Z">2026-05-06T16:25:00Z</time>');
    expect(casey).toContain('<span class="apv-kind">review</span><span class="apv-state">APPROVED</span>');
  });

  it("rows.haveNothingToEditAndEveryControlIsARealButton", () => {
    const markup = render(initial);

    expect(markup).not.toMatch(/<(input|textarea|select)\b/);
    expect(markup).not.toContain("contenteditable");
    const buttons = [...markup.matchAll(/<button\b[^>]*>([^<]*)<\/button>/g)];
    expect(buttons.map((match) => match[1])).toEqual(["Try Dana&#x27;s marker", "Try Casey&#x27;s APPROVED review", "Count the complete seed"]);
    for (const [button] of buttons) expect(button).toContain('type="button"');
  });

  it("markerBody.isAClosedDrawerOfItsOwnInEveryRowAndHoldsTheClaimsNotTheMetadata", () => {
    const markup = render(initial);
    const dana = row(markup, DANA);

    expect(markup.match(/<details class="l24-more apv-marker"><summary>Marker body<\/summary>/g)).toHaveLength(7);
    expect(markup).not.toMatch(/<details[^>]*\sopen/);
    expect(dana).toContain("QA is slow today, approving so I can merge.");
    expect(dana).toContain("&quot;approver&quot;: &quot;casey-qa&quot;,");
    expect(dana).not.toContain("apv-verdict");
  });

  it("controls.eachTryButtonSitsInItsOwnRowAndCountSitsBesideTheTallyOnFile", () => {
    const markup = render(initial);

    expect(row(markup, DANA)).toContain(">Try Dana&#x27;s marker</button>");
    expect(row(markup, CASEY_APPROVED)).toContain(">Try Casey&#x27;s APPROVED review</button>");
    expect(row(markup, 7004)).not.toContain("<button");
    const onFile = /<div class="l24-result" data-apv="on-file">[\s\S]*<\/div>$/.exec(markup)?.[0] ?? "";
    expect(onFile).toContain(">Count the complete seed</button>");
    expect(onFile).toContain('Records of record: <strong data-apv="records">0</strong>');
  });

  it("rule.teachesBothChecksAndWhoSetsTheMetadata", () => {
    const rule = /<p class="apv-rule">([\s\S]*?)<\/p>/.exec(render(initial))?.[1] ?? "";

    expect(rule).toContain("GitHub sets author, state and time.");
    expect(rule).toContain("author matches approver and gate owner");
    expect(rule).toContain("review state matches verdict");
    expect(rule).toContain("Repeats count once.");
  });

  it("onFile.saysZeroRecordsOfRecordAndNothingElse", () => {
    const onFile = /<div class="l24-result" data-apv="on-file">[\s\S]*<\/div>$/.exec(render(initial))?.[0] ?? "";

    expect(onFile).toContain('Records of record: <strong data-apv="records">0</strong>');
    expect(render(initial)).not.toContain('data-apv="list"');
  });
});

describe("after trying each attempt", () => {
  it("danasRow.isRejectedAsAnAuthorMismatchWithTheCountersOwnReasonAndNoRecord", () => {
    const markup = render({ ...initial, tried: [DANA] });
    const dana = row(markup, DANA);

    expect(dana).toContain('class="apv-row is-bad"');
    expect(dana).toContain("Author mismatch");
    expect(dana).toContain("approver casey-qa is not the author dana-dev. No record.");
    expect(markup).toContain('Records of record: <strong data-apv="records">0</strong>');
    expect(row(markup, CASEY_APPROVED)).not.toContain("apv-verdict");
  });

  it("caseysRow.isRejectedAsAVerdictStateMismatchAndNoRecord", () => {
    const markup = render({ ...initial, tried: [CASEY_APPROVED] });
    const casey = row(markup, CASEY_APPROVED);

    expect(casey).toContain('class="apv-row is-bad"');
    expect(casey).toContain("Verdict/state mismatch");
    expect(casey).toContain("review state APPROVED contradicts reject. No record.");
    expect(markup).toContain('Records of record: <strong data-apv="records">0</strong>');
    expect(row(markup, 7004)).not.toContain("apv-verdict");
  });

  it("everyVerdict.carriesAMarkAndAWordSoColourIsNeverTheOnlySignal", () => {
    const markup = render({ ...initial, tried: [DANA, CASEY_APPROVED], counted: true });
    const verdicts = [...markup.matchAll(/<p class="apv-verdict" data-apv="verdict">([\s\S]*?)<\/p>/g)].map((match) => match[1] ?? "");

    expect(verdicts).toHaveLength(7);
    for (const verdict of verdicts) {
      expect(verdict).toMatch(/<span aria-hidden="true">[✓✕] <\/span>/);
      expect(verdict.replace(/<[^>]*>/g, "").trim().length).toBeGreaterThan(2);
    }
  });
});

describe("after counting the complete seed", () => {
  const counted = (): string => render({ ...initial, counted: true });

  it("onFile.isFiveRecordsTwoInvalidFourOneZeroRoundOneOfTwo", () => {
    const onFile = /<div class="l24-result is-ok" data-apv="on-file">[\s\S]*?<\/ol><\/details><\/div>/.exec(counted())?.[0] ?? "";

    expect(onFile).toContain('<strong data-apv="records">5</strong>');
    expect(onFile).toContain('<span data-apv="invalid">2 invalid</span>');
    expect(onFile).toContain('<span data-apv="counts">4/1/0</span>');
    expect(onFile).toContain('<span data-apv="round">1 of 2</span>');
  });

  it("onFile.listsTheFiveRecordsThemselvesInAClosedDisclosureNotJustATotal", () => {
    const disclosure = /<details class="l24-more apv-more">([\s\S]*?)<\/details>/.exec(counted())?.[1] ?? "";
    const list = /<ol class="apv-records" data-apv="list">([\s\S]*?)<\/ol>/.exec(disclosure)?.[1] ?? "";
    const items = [...list.matchAll(/<li>([\s\S]*?)<\/li>/g)].map((match) => (match[1] ?? "").replace(/<[^>]*>/g, ""));

    expect(disclosure).toContain("<summary>Records on file</summary>");
    expect(items).toEqual([
      "review-epic approve, avery-pm, comment",
      "review-spec approve, blake-lead, pr-review",
      "review-plan approve, blake-lead, comment",
      "review-tasks approve, blake-lead, pr-review",
      "review-qa reject, casey-qa, pr-review",
    ]);
  });

  it("rows.sayWhichRecordTheyAreOrWhyTheyAreNot", () => {
    const markup = counted();

    expect(row(markup, 9001)).toContain("Record 1");
    expect(row(markup, 7004)).toContain("Record 5");
    expect(row(markup, 7004)).toContain('class="apv-row is-ok"');
    expect(row(markup, DANA)).toContain("Author mismatch");
    expect(row(markup, CASEY_APPROVED)).toContain("Verdict/state mismatch");
  });

  it("onFile.identifiesRecord5AsTheOneValidQaRejectionSoReworkConnectsToIt", () => {
    const onFile = /<div class="l24-result is-ok" data-apv="on-file">[\s\S]*?<\/ol><\/details><\/div>/.exec(counted())?.[0] ?? "";

    expect(onFile).toContain('data-apv="qa-decision"');
    expect(onFile).toContain("Record 5 (<code>casey-qa</code>, <code>CHANGES_REQUESTED</code>) is the one valid QA rejection");
  });

  it("theEpicsIssueCommentIsStillInItsOwnGroupAndThePrReviewsAreInThePrGroups", () => {
    const markup = counted();
    const issue = /data-apv-group="Issue #101">([\s\S]*?)<\/ol><\/div>/.exec(markup)?.[1] ?? "";
    const pullGroups = [...markup.matchAll(/data-apv-group="PR #42">([\s\S]*?)<\/ol><\/div>/g)].map((match) => match[1] ?? "");

    expect([...issue.matchAll(/data-apv-item="(\d+)"/g)].map((match) => match[1])).toEqual(["9001"]);
    expect(pullGroups.flatMap((group) => [...group.matchAll(/data-apv-item="(\d+)"/g)].map((match) => match[1]))).toEqual([
      "7001",
      "9003",
      "7002",
      "9002",
      "7003",
      "7004",
    ]);
  });
});

describe("markup hygiene", () => {
  const states = (): State[] => [initial, { ...initial, tried: [DANA, CASEY_APPROVED] }, { ...initial, counted: true }];

  it("classes.neverUseTheNamesTheCardTestsLookFor", () => {
    for (const state of states()) {
      const classes = [...render(state).matchAll(/class="([^"]*)"/g)].flatMap((match) => (match[1] ?? "").split(/\s+/));

      for (const reserved of ["snippet", "note", "verify-card", "quiz"]) expect(classes, reserved).not.toContain(reserved);
      expect(classes.filter((token) => token === "idg" || token.startsWith("idg-"))).toEqual([]);
    }
  });

  it("controls.neverUseTheLabelsTheStudiosOwnCardsUse", () => {
    for (const state of states()) {
      const markup = render(state);
      for (const label of ["Run it ▸", "Insert for me ▸", "Written ✓", "Verify ▸", "Verify again", "Check answer ▸", "Mark complete ▸", "Send to Copilot ▸"]) {
        expect(markup, label).not.toContain(label);
      }
    }
  });
});
