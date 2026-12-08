import { Cmd, FileCard, Note, Quiz } from "./content";
import { BenchDrawer, Drawer, Figure, SimFrame, TRACK5_FIGURES } from "./kit";
import { DeclareAndPlace } from "./sims/lab23/DeclareAndPlace";
import { Rehearsal } from "./sims/lab23/Rehearsal";
import type { Lab } from "./types";

// quiz-authoring: balanced

const OVERLAY_YML = `id: contoso-stages
extends: speckit
priority: 10

edits:
  - insert_before: specify
    step:
      id: epic
      command: speckit.contoso-review.epic
      integration: "{{ inputs.integration }}"
      input:
        args: "{{ inputs.spec }}"

  - insert_before: specify
    step:
      id: review-epic
      type: gate
      message: "Approve the epic before any spec is written."
      options: [approve, reject]
      on_reject: retry

  - insert_after: implement
    step:
      id: qa-review
      command: speckit.contoso-review.qa-review
      integration: "{{ inputs.integration }}"

  - insert_after: implement
    step:
      id: review-qa
      type: gate
      message: "Approve the QA review before closing the run."
      options: [approve, reject]
      on_reject: retry
`;

export const lab23: Lab = {
  id: "lab23",
  number: "23",
  title: "Custom SDLC Stages, Gates & the Rework Loop",
  tagline:
    "Declare epic and QA-review stages in an extension, place them with a workflow overlay, and manage paused gate rework.",
  steps: [
    {
      key: "lab23/overlay",
      title: "Declare the stages and resolve the overlay",
      kind: "sim",
      verifyId: "lab23/overlay",
      simCompletes: true,
      body: (
        <>
          {/* The Lab 24 sentence is the one correction to this note: Lab 24 routes review requests with a CODEOWNERS fixture
              and records decisions in PR reviews or comments, and sets up neither branch protection nor required code-owner
              approval. Everything else in the note is as it shipped. */}
          <Note>
            <strong>Privilege and admin boundary.</strong> Resolving an overlay
            needs no admin rights. Here it runs in a browser simulation, and
            again on the optional bench, where the output is simulated and
            tagged SIM. Two parts of the real flow need more.{" "}
            <code>specify workflow run</code> dispatches the epic and QA-review
            commands to an authenticated Copilot CLI coding agent. And a gate is
            a local pause that records a choice, not who made it, so a durable
            gate in production needs a repository admin to set branch protection
            and <code>CODEOWNERS</code> rules. Lab 24 does not configure branch
            protection or enforce required code-owner approval: it uses a{" "}
            <code>CODEOWNERS</code> fixture to route review requests and records
            gate decisions in PR reviews or comments.
          </Note>
          <p>
            <strong>What:</strong> Register two commands and resolve where they
            and their review stops fit. <strong>Why:</strong> Review proposed
            scope before writing a spec and finished work before closing,
            without changing the base workflow.
          </p>
          <Figure
            figure={TRACK5_FIGURES.lab23}
            caption="The 10-step overlaid workflow, the gate pause in state.json, and the reject–fix–resume loop."
          />
          <SimFrame
            title="Declare the stages, then place them"
            completesStep="lab23/overlay"
          >
            <DeclareAndPlace />
          </SimFrame>
          <Drawer title="Why this matters">
            <p>
              Where would you stop to review an epic and the implementation?
              Declare two stages, place them, and watch six steps become ten.
            </p>
            <p>
              Two new commands, two new gates. Nothing in core changes. You
              never edit the base workflow.
            </p>
            <p>
              Declaring makes the commands available. Adding the overlay
              registers their placement. Resolve previews the result without
              running it. A command that doesn&apos;t exist can&apos;t be placed
              in a workflow.
            </p>
            <p>
              The command name must match <code>extension.id</code> at
              installation; a shortened epic name is refused at{" "}
              <code>specify extension add --dev</code>.
            </p>
            <p>
              Both front insertions use <code>specify</code> and both rear
              insertions use <code>implement</code>: sibling edits sharing an
              anchor apply in authoring order. <code>review-epic</code> anchors
              on <code>specify</code>, not on the newly inserted{" "}
              <code>epic</code>.
            </p>
            <p>
              Read the base/overlay tags to see which of the ten steps came from
              the base workflow and which from the overlay.
            </p>
            <p>
              The map tells you where the workflow stops; the runner lets you
              decide what happens there.
            </p>
          </Drawer>
          <BenchDrawer>
            <p>
              The same overlay on the signed-in bench, where every command
              prints SIM-tagged output. It lives under <code>speckit</code>, not
              its own id:
            </p>
            <FileCard
              path=".specify/workflows/overlays/speckit/contoso-stages.yml"
              content={OVERLAY_YML}
              label=".specify/workflows/overlays/speckit/contoso-stages.yml"
            />
            <p>
              Run it in the bench. <code>resolve</code> lists the 10 steps,{" "}
              <code>run</code> parks on <code>review-qa</code> and writes{" "}
              <code>.specify/workflows/runs/7996baf9/state.json</code>,{" "}
              <code>status</code> reads it back, and <code>resume</code> runs the
              gate again.
            </p>
            <Cmd
              label="Resolve the 10-step overlaid workflow, pause at review-qa, and resume"
              lines={[
                "specify workflow resolve speckit",
                'specify workflow run speckit --input spec="Cap course enrollment at the course capacity"',
                "specify workflow status 7996baf9 --json",
                "specify workflow resume 7996baf9",
              ]}
            />
            <p>
              This replay assumes the earlier gates were approved. With no
              interactive terminal, <code>resume</code> returns PAUSED instead
              of prompting: the browser runner in the next step is where gates
              are answered (using the repo fixture&apos;s full{" "}
              <code>review-qa</code> prompt). To see staged validation, change{" "}
              <code>on_reject: retry</code> to <code>rework</code> on a gate:{" "}
              <code>resolve</code> still passes, because it checks anchors only,
              and <code>run</code> refuses it. Insert the card again to put the
              file back.
            </p>
            <p>
              Two boundaries. The next step&apos;s{" "}
              <strong>Try a broken overlay</strong> tab runs the same three
              stages in the browser, including Add, which Insert for me skips:
              it places the finished file without checking it. And the browser
              runner is a separate rehearsal: it starts again at epic with the
              same run ID and does not continue the run parked here.
            </p>
          </BenchDrawer>
        </>
      ),
    },
    {
      key: "lab23/caveats",
      title: "Reject, fix and resume the same gate",
      kind: "sim",
      quiz: true,
      body: (
        <>
          <p>
            <strong>What:</strong> Approve three gates, reject review-qa, fix
            the work outside the run, Refresh QA, then resume.{" "}
            <strong>Why:</strong> Before your first click, compare QA evidence
            and run position; fresh evidence is not approval. Afterward, open
            the drill: can Resolve pass while Run refuses?
          </p>
          <SimFrame title="Run the workflow, then break the overlay">
            <Rehearsal />
          </SimFrame>
          <Drawer title="Why this matters">
            <p>Compare the run before and after each action:</p>
            <ul>
              <li>
                Reject changes the run&apos;s status and the recorded choice.
                The run is parked, not lost, at index 9 (review-qa). A gate
                cannot send work back to an earlier stage.
              </li>
              <li>
                The sample fix changes the work, and Refresh QA changes the QA
                report. Neither changes the run&apos;s position, and the
                virtual <code>state.json</code> does not change. Fix the
                artifact, then resume and answer again.
              </li>
              <li>
                Resume changes the status from paused to running and asks
                review-qa again at the same position. Only an explicit Approve
                completes the run.
              </li>
            </ul>
            <p>
              Numbers are <code>current_step_index</code>, from 0. The base
              gates list no policy, so this rehearsal uses the documented
              default, <code>abort</code>.
            </p>
            <p>
              A gate records a choice, not an approver. Get the changed spec or
              plan reviewed outside the run, for example on its PR, before you
              resume. <code>state.json</code> shows the choice, not who made it.
            </p>
            <p>
              Add, Resolve and Run validate different things. The first refusal
              comes at Add for a dotted ID, at Resolve for an anchor on an
              inserted step, and at Run for <code>on_reject: rework</code>. Run
              all three, in that order, before you believe an overlay works.
            </p>
          </Drawer>
          <Quiz
            stepKey="lab23/caveats"
            question="You reject review-qa, apply the sample fix, refresh QA and press Resume. What stays unchanged?"
            options={[
              "The old QA verdict and its unmet evidence",
              "The paused status of this run in state.json",
              "The run ID, step index and review-qa gate",
            ]}
            correct={2}
            explain="Fixing and refreshing QA update qa-review.md outside the run and leave state.json unchanged. Resume changes status from paused to running, keeps run 7996baf9, review-qa and step index 9, and asks you to answer the gate again."
          />
        </>
      ),
    },
  ],
};
