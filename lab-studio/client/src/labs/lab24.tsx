import { Cmd, FileCard, Note, Quiz, Snippet } from "./content";
import { BenchDrawer, Drawer, Figure, SimFrame, TRACK5_FIGURES } from "./kit";
import { Funnel } from "./sims/lab24/Funnel";
import { QaDecisionFlow } from "./sims/lab24/QaDecisionFlow";
import { TaskEditor } from "./sims/lab24/TaskEditor";
import type { Lab } from "./types";

// quiz-authoring: balanced

const TASKS_MD = `# Tasks: 001-enrollment-cap

- [ ] T014 [US1] Create the capacity rule in \`src/services/enrollment-cap.ts\`

  \`\`\`yaml task-prompt
  objective: Decide whether one more enrollment fits in a course.
  deliverable: canEnroll(course, currentEnrollments) returning boolean.
  sizing:
    self_sufficient: true
  context:
    - README.md
    - AGENTS.md
  fresh_session: true
  constraints:
    - Pure function. No database, no HTTP state.
  do_not_modify:
    - src/entities/course.ts
  owned_files:
    - src/services/enrollment-cap.ts
  agent: task-executor
  tier: standard
  fallback_tier: premium
  acceptance:
    command: npm test
    expect: exit 0
  execution: agent
  escalation:
    ladder: [self-heal, redispatch, stage-owner, scope-change]
    retry_budget: 2
    stop_rule: Stop when the acceptance command fails twice or the spec looks wrong.
  correlation_key: 001-enrollment-cap/implement/T014/3f9a2c1e
  \`\`\`
`;

export const lab24: Lab = {
  id: "lab24",
  number: "24",
  title: "The Notification Funnel & Executable Tasks",
  tagline:
    "Deterministic stage routing, task-as-prompt validation, authentic approvals of record, and superseded rework tasks.",
  steps: [
    {
      key: "lab24/task-prompt",
      title: "Push a signal, guard the hand-off, repair T014",
      kind: "sim",
      verifyId: "lab24/task-prompt",
      simCompletes: true,
      body: (
        <>
          <Note>
            <strong>Privilege and admin boundary.</strong> The validator, the
            router and the approvals counter are plain Node scripts. They need
            no admin rights and no model, and in the bench their output is
            simulated and tagged SIM. Going live is different. Switching the
            funnel from staged to real writes needs an organization Projects
            admin token plus repository write access, and{" "}
            <code>speckit.taskstoissues</code> needs an authenticated GitHub
            remote and the GitHub MCP server.
          </Note>
          <p>
            <strong>What you&apos;ll do:</strong> Push a signal, test a wrong
            assignment, then repair T014. <strong>Why it matters:</strong>{" "}
            Checks prevent misrouting and unworkable tasks.
          </p>
          <Figure
            figure={TRACK5_FIGURES.lab24}
            caption={
              <>
                Capture: <code>implement/T016</code>; the fixtures:{" "}
                <code>rework/T016</code>.
              </>
            }
          />
          {/* ghcp-was-here: kit bug. SimFrame's completion chip is white-space: nowrap, so on a 390 px phone "✓ Step complete" is
              wider than the frame's head and the frame scrolls sideways once the step is complete. fun-frame only scopes the fix
              in sims/lab24/funnel.css; drop it and that rule when the kit's chip wraps by itself. */}
          <div className="fun-frame">
            <SimFrame
              title="Push a stage event, guard the hand-off"
              completesStep="lab24/task-prompt"
              intro={
                <strong>The tasks are ready. Who knows to review them?</strong>
              }
            >
              <Funnel />
            </SimFrame>
          </div>
          <SimFrame
            title="Break and repair T014's task prompt"
            intro={
              <>
                Simulated subset of <code>validate-tasks.mjs</code>.{" "}
                <code>canEnroll</code>: add a 4th owned file; repair before
                Step 2.
              </>
            }
          >
            <TaskEditor />
          </SimFrame>
          <Drawer title="Why this matters">
            <ul>
              <li>
                <strong>What you need.</strong> The core runs in your browser
                alone, and the signed-in bench is optional. The lab assumes you know
                what a push and a pull request are, and Lab 23&apos;s stages and
                gates.
              </li>
              <li>
                <strong>A stage hands off, a gate pauses.</strong> A finished
                stage has to reach the next owner, and the run pauses at each
                gate until that owner answers. &ldquo;A gate that nobody knows
                about is just a queue&rdquo;, so the funnel tells them.
              </li>
              <li>
                <strong>The push is the signal.</strong> A stage event is one
                committed JSON line, and a push that changes it starts the
                funnel workflow: &ldquo;Pushing it is what notifies the next
                person.&rdquo; Save locally stays on your laptop, so no
                workflow runs and nobody is told.
              </li>
              <li>
                <strong>Code chooses the destination.</strong> &ldquo;The agent
                copies the route and writes one comment.&rdquo; A guard
                re-computes the route and rejects a write that disagrees with
                it, so a tampered proposal gets no preview.
              </li>
              <li>
                <strong>Allowed can still be wrong.</strong> The assignee you
                change to passes the allowlist, but it is not the route&apos;s
                assignee. Only the guard knows the route.
              </li>
              <li>
                <strong>Staged means preview only.</strong> gh-aw
                &ldquo;previews every safe output in the run summary and applies
                none of them&rdquo;, so the restored proposal shows its writes
                and applies nothing.
              </li>
              <li>
                <strong>What you are breaking.</strong> T014 writes{" "}
                <code>canEnroll</code>, the course capacity rule. In the editor,
                take the three files that are not protected. With the locked
                one, that makes four owned files. Or take <code>course.ts</code>,
                or type a model name in <code>tier</code>. Each blocks the
                preview until you Repair or Reset.
              </li>
              <li>
                <strong>Why each fault is refused.</strong> A task&apos;s{" "}
                <code>owned_files</code> are &ldquo;the only files it may
                change&rdquo;, at most three, and the file on the task line is
                locked in as the first, so the 4th is one too many.{" "}
                <code>do_not_modify</code> lists the protected paths it
                mustn&apos;t touch, so owning <code>course.ts</code> is a
                conflict. A tier names a registry tier, &ldquo;never a model
                name&rdquo;: the registry picks the model.
              </li>
              <li>
                <strong>Green means ready to dispatch.</strong> The preview
                shows the dispatch the registry resolves. It does not mean the
                task ran or that its acceptance command (<code>npm test</code>)
                passed: the real local check &ldquo;stops right here with the
                printed <code>--dispatch</code> JSON.&rdquo;
              </li>
              <li>
                <strong>How you know it is repaired.</strong> The editor starts green,
                so break the prompt until Preview is blocked, then Repair (or
                Reset) until the preview returns. The ✓ Step complete badge
                records the funnel above only, not this editor.
              </li>
            </ul>
          </Drawer>
          <Drawer title="Reference: the task-as-prompt contract">
            <p>
              To dispatch implementation tasks to agents without mid-session
              hand-holding, Contoso extends <code>tasks.md</code> via the{" "}
              <code>contoso-tasks</code> preset so each <code>T</code> task
              carries a deterministic <code>yaml task-prompt</code> block. Every
              task is validated in CI by <code>validate-tasks.mjs</code> before
              it is projected to GitHub Issues:
            </p>
            <ul>
              <li>
                <strong>Sizing rule:</strong> one fresh session can finish the
                task from its <code>context</code> links alone, touching at most{" "}
                <strong>3</strong> <code>owned_files</code>, with zero overlap
                against <code>do_not_modify</code>.
              </li>
              <li>
                <strong>Registry tiers, never model literals:</strong>{" "}
                <code>tier</code> and <code>fallback_tier</code> name{" "}
                <code>cheap</code>, <code>standard</code>, or{" "}
                <code>premium</code> from <code>docs/_meta/registry.yaml</code>.
              </li>
              <li>
                <strong>Correlation key:</strong>{" "}
                <code>&lt;feature&gt;/&lt;stage&gt;/&lt;task&gt;/&lt;run&gt;</code>{" "}
                (e.g. <code>001-enrollment-cap/implement/T014/3f9a2c1e</code>)
                links the task prompt, stage event, approval of record, and OTel
                spans.
              </li>
            </ul>
          </Drawer>
          <BenchDrawer>
            <p>
              The commands themselves need no GitHub authentication: they run
              in the bench&apos;s simulated workspace shell, and no Copilot
              session starts. Insert the card first.
            </p>
            <FileCard
              path="specs/001-enrollment-cap/tasks.md"
              content={TASKS_MD}
              label="specs/001-enrollment-cap/tasks.md"
            />
            <p>
              Now run the three scripts the funnel leans on. The validator
              checks the task prompt in the card, then prints{" "}
              <code>T014</code>&apos;s dispatch plan as JSON: it launches no
              session and runs nothing. The router turns the rework stage event
              into one notification target. The approvals counter reads the PR
              comments and throws out the two forged markers. None of them calls
              a model.
            </p>
            <Cmd
              label="Validate the task prompt, compute the route, and audit PR approvals"
              lines={[
                "node labs/fixtures/lab24/contoso-sdlc/scripts/validate-tasks.mjs specs/001-enrollment-cap/tasks.md --dispatch T014",
                "node labs/fixtures/lab24/scripts/route.mjs --events labs/fixtures/lab24/stage-events",
                "node labs/fixtures/lab24/scripts/approvals.mjs --count labs/fixtures/lab24/approvals/pr-comments.json",
              ]}
            />
          </BenchDrawer>
        </>
      ),
    },
    {
      key: "lab24/funnel",
      title: "Count the real QA decision, then supersede T014",
      kind: "sim",
      quiz: true,
      body: (
        <>
          <p>
            <strong>What you&apos;ll do:</strong> Compare each marker&apos;s
            claim with the platform record, count the valid rejection, then
            create T016. <strong>Why it matters:</strong> Verified evidence
            justifies rework; a new task keeps T014&apos;s failure visible.
          </p>
          <SimFrame
            title="Approvals, then rework T014"
            intro={<strong>Whose rejection counts, and what happens to T014?</strong>}
          >
            <QaDecisionFlow />
          </SimFrame>
          <p>
            <strong>Order:</strong> try mismatches, Count, compare tasks, then
            Resume vs fresh QA. Quiz checks repeats.
          </p>
          <Quiz
            stepKey="lab24/funnel"
            question="Predict: casey-qa posts the same CHANGES_REQUESTED review again, marker unchanged. What does the count show?"
            options={[
              "Six records, round 2 of 2",
              "Five records, round 2 of 2",
              "Five records, round 1 of 2",
            ]}
            correct={2}
            explain="The counter counts the same decision once, so round 2 stays unused. A distinct valid reject reaches the cap."
          />
          <Drawer title="Why this matters">
            <ul>
              <li>
                <strong>A marker is a claim.</strong> &ldquo;A Spec Kit gate
                records a choice, not an approver&rdquo;, so an approval of
                record is a structured claim in JSON, posted in a PR review or
                comment. GitHub supplies the author, review state and time, and
                its metadata beats the marker&apos;s claims.
              </li>
              <li>
                <strong>Two mismatches, one owner.</strong>{" "}
                <code>casey-qa</code> owns the QA gate,{" "}
                <code>review-qa</code>. Dana&apos;s marker names{" "}
                <code>casey-qa</code>, but Dana posted it: an author
                mismatch, because the author must be the named approver and
                &ldquo;the gate&apos;s owner in the role table&rdquo;.
                Casey&apos;s APPROVED review is a verdict/state mismatch: on a
                PR review, &ldquo;the review state agrees with the
                verdict&rdquo;, and hers contradicts her reject marker. A
                comment has no review state, so only reviews get that check.
              </li>
              <li>
                <strong>Record 5 and the seed.</strong> The &ldquo;seed&rdquo;
                is the supplied timeline: the reviews and comments{" "}
                <code>--count</code> reads &ldquo;as the GitHub API returns
                them.&rdquo; Record 5 is the one valid QA rejection, and rework
                starts from it: &ldquo;at capacity, the course still accepted
                one more student.&rdquo; That is a verdict on the code T014
                produced, not on its prompt, which the validator had passed.
              </li>
              <li>
                <strong>A new task, not a re-run.</strong> Projecting a task
                creates its GitHub issue, titled{" "}
                <code>T014: &lt;description&gt;</code>. The projection
                deduplicates by task ID in the title, &ldquo;against open{" "}
                <em>and</em> closed issues&rdquo;, so projecting T014 again
                creates nothing. &ldquo;Write a new task. Don&apos;t reopen the
                old one.&rdquo; T016 says <code>supersedes: T014</code>, and a
                superseding task &ldquo;links the old issue and closes
                it.&rdquo; The new ID preserves T014&apos;s failure: reusing
                T014 would mean &ldquo;the history would show one task that
                passed and then failed.&rdquo; Projecting is not validating:
                the validator checks the prompt, and projection then creates
                the issues.
              </li>
              <li>
                <strong>Fresh QA before resume.</strong> &ldquo;
                <code>resume</code> asks the paused gate again; it doesn&apos;t
                re-run the <code>qa-review</code> step before it.&rdquo; So
                start QA yourself, as a new process: &ldquo;QA&apos;s inputs are
                the spec, the diff and <code>tasks.md</code>.&rdquo; The order:
                Record 5, a new task ID, fresh QA, then resume.
              </li>
              <li>
                <strong>Repeat or distinct.</strong> The same correlation key,
                gate, verdict, approver and blob SHA make one record, the
                earliest, so a repeat leaves round 2 unused. A distinct valid
                reject, such as a review of a rewritten{" "}
                <code>qa-review.md</code>, is a second rejection. &ldquo;Rounds
                are capped at two&rdquo;, so it reaches the cap. Predict the
                quiz from the original seed (five records, round 1 of 2) before
                you post either one in Alternatives, and press a post again to
                take it back.
              </li>
              <li>
                <strong>Optional: a scope change.</strong> A{" "}
                <code>spec-scope</code> rejection goes to the spec&apos;s
                reviewer, not the developer. Open Alternatives in the simulation
                to compare it with <code>implementation</code>.
              </li>
            </ul>
            <p>
              <strong>Reference.</strong> Committed JSONL events in{" "}
              <code>stage-events/&lt;feature&gt;.jsonl</code> drive{" "}
              <code>.github/workflows/sdlc-funnel.md</code> because Spec Kit&apos;s
              local runs stay on disk:
            </p>
            <Snippet title="the deterministic funnel sandwich">{`1. Pre-agent (route.mjs) → computes route.json from roles.json + CODEOWNERS
2. Agent job             → drafts prose + copies route.json targets
3. Guard step            → runs route.mjs --check; aborts if a write is missing
                           or extra, or a checked routing field differs`}</Snippet>
            <Note>
              <strong>Approvals of record:</strong> Spec Kit gates record no
              approver. Durable decision records live in PR reviews or comments
              carrying <code>&lt;!-- contoso-approval {"{...}"} --&gt;</code>,
              where GitHub metadata beats marker claims.{" "}
              <code>approvals.mjs</code> counts a marker only if it parses as
              JSON and passes ten rejection checks, some of them conditional.
              Three of the ten compare it with GitHub: the GitHub author is the
              named <code>approver</code>, that author owns the gate in{" "}
              <code>roles.json</code> (<code>casey-qa</code> for{" "}
              <code>review-qa</code>), and, on a PR review only, the review
              state matches <code>verdict</code> (<code>APPROVED</code> for{" "}
              <code>approve</code>, <code>CHANGES_REQUESTED</code> for{" "}
              <code>reject</code>). The other seven check the marker itself: its
              correlation key (two checks), gate, run ID, verdict, artifact SHA
              and, when present, <code>escalated_to</code>.
            </Note>
            <p>
              When QA rejects <code>T014</code>, it classifies the rejection as{" "}
              <code>implementation</code> (routes to developer via a new task{" "}
              <code>T016</code> with <code>supersedes: T014</code>) or{" "}
              <code>spec-scope</code> (escalates to <code>review-spec</code> /{" "}
              <code>review-plan</code> owner before QA resumes). Always re-run{" "}
              <code>qa-review</code> in a fresh session before{" "}
              <code>specify workflow resume</code>, and cap rework at 2 rounds.
              On an optional live repository run install <code>contoso-sdlc</code>{" "}
              (with its extension and presets) at the repository root, then run it with
              root-relative <code>manifest</code> and <code>registry</code>{" "}
              inputs.
            </p>
          </Drawer>
        </>
      ),
    },
  ],
};
