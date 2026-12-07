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
          <Figure
            figure={TRACK5_FIGURES.lab24}
            caption={
              <>
                Recorded capture: labels <code>implement/T016</code>; the
                fixtures use <code>rework/T016</code>.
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
                <>
                  <strong>The tasks are ready. Who knows to review them?</strong>{" "}
                  Push an event, then tamper.
                </>
              }
            >
              <Funnel />
            </SimFrame>
          </div>
          <SimFrame
            title="Break and repair T014's task prompt"
            intro={
              <>
                Simulated subset of <code>validate-tasks.mjs</code>. T014 writes{" "}
                <code>canEnroll</code> (course capacity): add a 4th owned file,
                try <code>course.ts</code> or a model name, then repair before
                Step 2.
              </>
            }
          >
            <TaskEditor />
          </SimFrame>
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
              Needs GitHub sign-in and the workspace shell, not a Copilot
              session. Insert the card first.
            </p>
            <FileCard
              path="specs/001-enrollment-cap/tasks.md"
              content={TASKS_MD}
              label="specs/001-enrollment-cap/tasks.md"
            />
            <p>
              Now run the three scripts the funnel leans on. The validator
              checks the task prompt you just wrote and dispatches{" "}
              <code>T014</code> to its tier. The router turns the rework stage
              event into one notification target. The approvals counter reads
              the PR comments and throws out the two forged markers. None of
              them calls a model.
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
          <SimFrame
            title="Approvals, then rework T014"
            intro={<strong>Whose rejection counts, and what happens to T014?</strong>}
          >
            <QaDecisionFlow />
          </SimFrame>
          <Quiz
            stepKey="lab24/funnel"
            question="Predict: casey-qa posts the same CHANGES_REQUESTED review again, marker unchanged. What does the count show?"
            options={[
              "Six records, round 2 of 2: each posted review is its own rejection",
              "Five records, round 2 of 2: the repeat is dropped but still uses a round",
              "Five records, round 1 of 2: the repeat counts once and uses no round",
            ]}
            correct={2}
            explain="approvals.mjs counts the same decision once: the same key, gate, verdict, approver and blob SHA make one record, the earliest. A repeat adds nothing, so round 2 stays unused. Only a distinct valid reject, such as a review of a rewritten qa-review.md, reaches the cap."
          />
          <Drawer title="Reference: funnel sandwich, rework branches, live setup">
            <p>
              Committed JSONL events in{" "}
              <code>stage-events/&lt;feature&gt;.jsonl</code> drive{" "}
              <code>.github/workflows/sdlc-funnel.md</code> because Spec Kit&apos;s
              local runs stay on disk:
            </p>
            <Snippet title="the deterministic funnel sandwich">{`1. Pre-agent (route.mjs) → computes route.json from roles.json + CODEOWNERS
2. Agent job             → drafts prose + copies route.json targets
3. Guard step            → runs route.mjs --check; aborts on any changed field`}</Snippet>
            <Note>
              <strong>Approvals of record:</strong> Spec Kit gates record no
              approver. Durable decision records live in PR reviews or comments
              carrying <code>&lt;!-- contoso-approval {"{...}"} --&gt;</code>,
              where GitHub metadata beats marker claims. Two checks must pass:
              the GitHub author matches both the named <code>approver</code>{" "}
              and the <code>roles.json</code> gate owner (<code>casey-qa</code>{" "}
              for <code>review-qa</code>), and a PR review&apos;s state matches{" "}
              <code>verdict</code> (<code>APPROVED</code> for{" "}
              <code>approve</code>, <code>CHANGES_REQUESTED</code> for{" "}
              <code>reject</code>).
            </Note>
            <p>
              When QA rejects <code>T014</code>, it classifies the rejection as{" "}
              <code>implementation</code> (routes to developer via a new task{" "}
              <code>T016</code> with <code>supersedes: T014</code>) or{" "}
              <code>spec-scope</code> (escalates to <code>review-spec</code> /{" "}
              <code>review-plan</code> owner before QA resumes). Always re-run{" "}
              <code>qa-review</code> in a fresh session before{" "}
              <code>specify workflow resume</code>, cap rework at 2 rounds, and
              on an optional live repository run install <code>contoso-sdlc</code>{" "}
              (with its extension and presets) at the repository root using
              root-relative <code>manifest</code> and <code>registry</code>{" "}
              inputs.
            </p>
          </Drawer>
        </>
      ),
    },
  ],
};
