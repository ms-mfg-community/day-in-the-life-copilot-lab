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
          <Note>
            <strong>Privilege and admin boundary.</strong> Resolving an overlay
            needs no admin rights. Here it runs in the bench, with simulated
            output tagged SIM. Two parts of the real flow need more.{" "}
            <code>specify workflow run</code> dispatches the epic and QA-review
            commands to an authenticated Copilot CLI coding agent. And a gate is
            a local pause that records a choice, not who made it, so a durable
            gate in production needs a repository admin to set branch protection
            and <code>CODEOWNERS</code> rules (Lab 24 builds those).
          </Note>
          <Figure
            figure={TRACK5_FIGURES.lab23}
            caption="The 10-step overlaid workflow, the gate pause in state.json, and the reject–fix–resume loop."
          />
          <SimFrame
            title="Declare the stages, then place them"
            completesStep="lab23/overlay"
            intro="Where would you stop to review an epic and the implementation? Declare two stages, place them, and watch six steps become ten."
          >
            <DeclareAndPlace />
          </SimFrame>
          <Drawer title="Reference: why declare, then place">
            <p>
              Spec Kit&apos;s base workflow runs{" "}
              <code>
                specify → review-spec → plan → review-plan → tasks → implement
              </code>{" "}
              and stops: no epic framing before <code>specify</code>, no QA gate
              after <code>implement</code>. Add them without forking core. An{" "}
              <strong>extension</strong> declares the commands, and each
              command&apos;s middle segment must equal <code>extension.id</code>.
              An <strong>overlay</strong> that <code>extends: speckit</code>{" "}
              places them: its anchors must name <strong>base</strong> steps, and
              edits that share an anchor apply in authoring order.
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
              file back. The next step&apos;s <strong>Try a broken overlay</strong>{" "}
              tab runs the same three stages in the browser.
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
          <SimFrame
            title="Run the workflow, then break the overlay"
            intro="Approve three gates, reject review-qa, fix the work outside the run, then resume the same gate."
          >
            <Rehearsal />
          </SimFrame>
          <Quiz
            stepKey="lab23/caveats"
            question="In the runner you reject review-qa, apply the sample fix, refresh QA and press Resume. What stays unchanged?"
            options={[
              "The QA verdict: the refreshed qa-review.md still shows the old unmet evidence until the gate is approved",
              "The earlier gates: resume sends the run back to review-epic, so review-spec and review-plan ask again",
              "The run ID, the step index and the gate: review-qa asks again on the same run, and nothing is approved for you",
            ]}
            correct={2}
            explain="Resume re-asks the same gate on the same run: 7996baf9, review-qa, step index 9. Only qa-review.md changed, and it changed outside the run. Nothing is approved until you answer the gate."
          />
        </>
      ),
    },
  ],
};
