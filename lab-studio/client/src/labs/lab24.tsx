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
      title: "Hand over work that's ready",
      kind: "sim",
      verifyId: "lab24/task-prompt",
      simCompletes: true,
      body: (
        <>
          <p>
            A gate that nobody knows about is just a queue. The spec is
            done, and the person who has to approve it hasn&apos;t heard.
            So whenever a stage ends, someone has to tell the next person.
          </p>
          <p>
            Who that is, is written in a table, and a small program looks
            it up. That&apos;s not a job for a model. The agent only
            writes the message. Before anything is sent, a{" "}
            <strong>guard</strong> looks up the answer again, and stops
            whatever doesn&apos;t match it.
          </p>
          <p>
            It starts with a push. The stage that&apos;s finished adds a
            line to a file in the repository, and pushing that file is the
            signal. A file on your laptop can&apos;t tell anyone anything.
          </p>
          <h2>Try it</h2>
          <ol>
            <li>
              Choose a stage, for example <strong>feature-spec</strong>.
              Select <strong>Save locally</strong>, and then <strong>Push
              signal</strong>.
            </li>
            <li>
              Select <strong>Change the assignee</strong>, and then{" "}
              <strong>Run the guard</strong>.
            </li>
            <li>
              Select <strong>Restore the computed proposal</strong>. The
              guard accepts it, and shows what it would send. That
              completes the step, but there&apos;s one more exercise
              below.
            </li>
          </ol>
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
          <p>
            The guard stopped a name that&apos;s on the list of allowed
            people. Allowed isn&apos;t the same as right: only the table
            knows whose turn it is.
          </p>
          <h2>Is the work ready, too?</h2>
          <p>
            When an agent does the next task, the task has to say
            everything: the goal, the files the agent may change, how to
            check the result, and when to stop and ask. The one below is
            T014, which builds the limit for course enrollments. A{" "}
            <strong>validator</strong> refuses a task that breaks a rule,
            before any agent starts. Try to get past it, and select{" "}
            <strong>Repair</strong> after each try:
          </p>
          <ul>
            <li>
              Add the three files that aren&apos;t protected. With the
              locked one, that makes four, and three is the limit.
            </li>
            <li>
              Add <code>src/entities/course.ts</code>, which is on the
              list of files not to touch.
            </li>
            <li>
              Under <code>tier</code>, replace <code>standard</code> with
              the name of a model from the green box. A task names a level
              (<code>cheap</code>, <code>standard</code> or{" "}
              <code>premium</code>), and a central list says which model
              that is today.
            </li>
          </ul>
          <SimFrame title="Break and repair T014's task prompt">
            <TaskEditor />
          </SimFrame>
          <h2>What you just saw</h2>
          <p>
            Each time, the task was refused, and nothing started. No model
            was asked to repair it. A green preview means that the task
            passed these checks; the real validator has more of them. It
            doesn&apos;t mean that the work is done, or that its test
            passed.
          </p>
          <Note>
            <strong>At work:</strong> if you have to steer an agent
            halfway through, first ask whether the task was too big or too
            vague. Improve the task, not the conversation.
          </Note>
          <Figure
            figure={TRACK5_FIGURES.lab24}
            caption={
              <>
                The whole lab in one picture: the signal, the task and the
                approvals. It says <code>implement/T016</code> where the lab
                has <code>rework/T016</code>. Select Enlarge to read it.
              </>
            }
          />
          <Note>
            <strong>Privilege and admin boundary.</strong> The validator, the
            router and the approvals counter are plain Node scripts. They need
            no admin rights and no model, and in the workspace their output is
            simulated and tagged SIM. Going live is different. Switching the
            funnel from staged to real writes needs an organization Projects
            admin token plus repository write access, and{" "}
            <code>speckit.taskstoissues</code> needs an authenticated GitHub
            remote and the GitHub MCP server.
          </Note>
          <Drawer title="Why this matters">
            <ul>
              <li>
                <strong>What you need.</strong> The core runs in your browser
                alone, and the workspace practice is optional. The lab assumes you know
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
              in a simulated workspace shell, and no Copilot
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
      title: "Count only the approvals that are real",
      kind: "sim",
      quiz: true,
      body: (
        <>
          <p>
            In Lab 23, the gate kept the answer, but not who gave it. When
            it matters who approved, you need a record that others can
            check. GitHub has one: a review on the pull request. GitHub
            itself records who wrote it and when, and whether it approves.
          </p>
          <p>
            The reviewer adds a <strong>marker</strong> to a review or a
            comment: a bit of text that says which gate it&apos;s for and
            what the answer is. But anyone can type text. So a program
            counts a marker only if the right person posted it: the one it
            names, who also owns that gate. If it&apos;s in a review, the
            review has to say the same as the marker, too.
          </p>
          <h2>Try it</h2>
          <ol>
            <li>
              Select <strong>Try Dana&apos;s marker</strong>, which says
              that it&apos;s from Casey. Then select <strong>Try
              Casey&apos;s APPROVED review</strong>, whose marker says
              reject.
            </li>
            <li>
              Select <strong>Count the complete seed</strong>. That checks
              every marker on the issue and the pull request, and counts
              the real ones.
            </li>
            <li>
              Casey rejected the work on T014: its code lets one student
              too many into a full course. Select <strong>Project T014
              again</strong>, which tries to create a GitHub issue for the
              same task once more. Then select <strong>Add and validate
              T016</strong>, a new task for the fix.
            </li>
            <li>
              Compare <strong>Resume only</strong> with <strong>Start
              fresh QA</strong>.
            </li>
          </ol>
          <SimFrame title="Approvals, then rework T014">
            <QaDecisionFlow />
          </SimFrame>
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
          <h2>What you just saw</h2>
          <p>
            Two of the seven markers didn&apos;t count. That left four
            approvals and one rejection.
          </p>
          <p>
            T014 already had an issue, so projecting it again created
            nothing. The fix is a new task, T016, which says that it
            replaces T014 and closes its issue. So the history still shows
            that the first try failed. And resuming only asks the gate
            again. It doesn&apos;t look at the new code, so QA has to
            start afresh first.
          </p>
          <Note>
            <strong>At work:</strong> this team stops after two
            rejections. Then the problem is probably in the spec or the
            task, and a person decides what has to change.
          </Note>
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
