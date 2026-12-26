import { Cmd, FileCard, Note, Quiz, Snippet } from "./content";
import { BenchDrawer, Drawer, Figure, SimFrame, TRACK5_FIGURES } from "./kit";
import { BundleSim } from "./sims/lab21/BundleSim";
import { LaunchPreview } from "./sims/lab21/LaunchPreview";
import { PolicyConsole } from "./sims/lab21/PolicyConsole";
import { RoleTable } from "./sims/lab21/RoleTable";
import type { Lab } from "./types";

// quiz-authoring: balanced

/** Lets a long identifier inside a drawer break, so a narrow manual column never scrolls sideways. */
const WRAP = { overflowWrap: "anywhere" } as const;

/**
 * The lab's two paces, in minutes, as docs/_meta/registry.yaml gives them (labs.lab21: pace_presenter_minutes and pace_self_minutes)
 * and labs/lab21.md carries them in its front matter: the presenter's fly-by, and the self-paced run. The timing drawers read them here
 * so the two steps and the drawers cannot disagree with each other.
 */
const PACE = { presenterMinutes: 6, selfPacedMinutes: 30 } as const;

const QA_REVIEWER_AGENT = `---
name: qa-reviewer
description: Check an implementation against its requirements and test evidence.
model: auto
tools: ["read", "search", "execute", "qa-boundary/write_verdict"]
mcp-servers:
  qa-boundary:
    command: node
    args: ["\${PLUGIN_ROOT}/scripts/qa-boundary-mcp.mjs"]
    tools: ["write_verdict"]
---

# QA Reviewer

Run the bundled \`qa-review\` skill against the proposed changes, their
specification, tasks, and deterministic test evidence.

- \`qa-boundary/write_verdict\` is the only sanctioned write. It validates the
  verdict (\`approve\` or \`reject\`) and writes \`<FEATURE_DIR>/qa-review.md\`.
- Never use \`execute\` to create, modify, or delete a file.
`;

export const lab21: Lab = {
  id: "lab21",
  number: "21",
  title: "The Tech Lead's Plugin & Marketplace Lockdown",
  tagline:
    "Role-scoped SDLC agents, MCP write-boundary enforcement, and centrally locked marketplaces.",
  steps: [
    {
      key: "lab21/bundle",
      title: "Load the right role; prove the QA boundary",
      kind: "sim",
      verifyId: "lab21/bundle",
      simCompletes: true,
      body: (
        <>
          <Note>
            <strong>Privilege and admin boundary.</strong> Nothing on this step
            needs special rights: the walk, the QA rehearsal and the preflight
            run in your browser, and the optional workspace practice runs a
            simulated dry-run (its output is tagged SIM). In production, the
            lockdown on the next step needs a GitHub Enterprise or organization
            admin, because managed settings live in the source org&apos;s{" "}
            <code>.github-private</code> repository. Testing{" "}
            <code>
              permissions.disable
              <wbr />
              Bypass
              <wbr />
              Permissions
              <wbr />
              Mode
            </code>{" "}
            against <code>--yolo</code> needs OS admin or MDM, because it writes
            the machine-level managed-settings file.
          </Note>
          <p>
            Assumes custom agents. One role specifies, one implements, an
            independent reviewer checks without fixing. File presence
            isn&apos;t behavior.
          </p>
          <Figure
            figure={TRACK5_FIGURES.lab21}
            caption="source org and policy files; marketplace and telemetry gate; local dry-run and QA boundary."
          />
          <SimFrame
            title="Bundle"
            completesStep="lab21/bundle"
            intro="Walk one turn, compare verdict-only vs extra-write QA, then Delete/Restore."
          >
            <BundleSim />
          </SimFrame>
          <Drawer title="Why this matters">
            <div style={WRAP}>
              <p>The caption&apos;s three zones are a recorded overview.</p>
              <p>
                The QA reviewer compares work with intent;
                &quot;the reviewer does not silently fix the diff.&quot;
              </p>
              <p>
                With Matches no skill, instructions still load while the skill
                does not auto-load; a selected reviewer still runs it, so the
                walk is an example, not a required pipeline. Rules that must
                apply to every relevant turn belong in instructions, not in an
                optional skill: &quot;Put rules here when they must apply to
                every relevant turn.&quot;
              </p>
              <p>
                A refused Try Edit does not prove that no other write is
                possible. &quot;Its only sanctioned write is{" "}
                <code>qa-boundary/write_verdict</code>&quot;; &quot;Because{" "}
                <code>execute</code> can still write files, the boundary is
                checked by behavior.&quot; That is why the replayed{" "}
                <code>evidence.log</code> write fails the evaluation even
                though the verdict is well formed.
              </p>
              <p>
                Keep three results apart: the simulated result here, the
                pending live release check, and the optional one-file
                check in your workspace. The evaluation &quot;is a release check, not
                runtime prevention.&quot;
              </p>
              <p>
                File presence is not behavior. The dry-run checks that
                &quot;every agent and skill declared in{" "}
                <code>manifest.yaml</code> exists.&quot; It does not prove the
                review boundary.
              </p>
            </div>
          </Drawer>
          <Drawer title="Timing: six-minute highlights or the full run">
            <div style={WRAP}>
              <p>
                <strong>
                  Highlights demo ({PACE.presenterMinutes}-minute presenter
                  pace, both steps).
                </strong>{" "}
                Show the outcomes; nobody has to finish.
              </p>
              <ul>
                <li>
                  Step 1: on the load walk choose Matches no skill, then open
                  Match a skill and Dispatch QA. In the QA rehearsal press Run
                  evidence, Write verdict with approve, then the recorded
                  write, and read both grades.
                </li>
                <li>
                  Step 2: Publish and apply and try an unreviewed source.
                  Remove a listed source, reselect it and retry before and
                  after publishing. Publish <code>[]</code> and retry the
                  internal source.
                </li>
              </ul>
              <p>
                <strong>
                  Full completion ({PACE.selfPacedMinutes}-minute self-paced
                  run).
                </strong>{" "}
                This step completes when you restore the deleted QA agent
                file; the next completes when you answer its quiz correctly.
              </p>
              <p>
                <strong>
                  A firm {PACE.selfPacedMinutes}-minute slot.
                </strong>{" "}
                Keep one comparison in each simulation and leave the extra
                cases for reference: Try Edit, the pass status, the walk&apos;s
                Text version, the fixture files and the workspace practice. Allow a minute
                to press New run in the QA rehearsal, or to reselect the right
                source in Try install, when a comparison goes out of order.
              </p>
            </div>
          </Drawer>
          <Drawer title="Reference: the three roles, their handoffs, tools and the QA boundary">
            <div style={WRAP}>
              <p>
                Track 5 scales Copilot from single-repo customization to an{" "}
                <strong>enterprise agentic SDLC harness</strong>. Lab 21 starts
                with the tech lead&apos;s plugin bundle (
                <code>enterprise-harness-bundle/</code>), which separates three
                roles so the implementer never grades its own work:
              </p>
              <div style={{ overflowX: "auto", overflowWrap: "normal" }}>
                <RoleTable />
              </div>
              <p>Each role hands its result to a person or a reviewer:</p>
              <ul>
                <li>
                  <strong>Spec author:</strong> a human reviews the
                  specification; unresolved decisions remain explicit.
                </li>
                <li>
                  <strong>Task executor:</strong> a reviewer gets the diff and
                  the exact checks that ran.
                </li>
                <li>
                  <strong>QA reviewer:</strong> findings go to the implementer
                  or a human reviewer; the reviewer does not silently fix the
                  diff.
                </li>
              </ul>
              <p>
                <code>spec-author</code> has an explicit <code>agent</code> tool
                so it can invoke the installed <code>speckit.specify</code>{" "}
                custom agent in command layout; neither that nor the skill
                layout grants shell access.
              </p>
              <p>
                <code>qa-reviewer</code> has{" "}
                <strong>
                  no <code>edit</code> tool
                </strong>
                . Its only sanctioned write is{" "}
                <code>qa-boundary/write_verdict</code> from a bundled
                agent-scoped MCP server that validates a lowercase{" "}
                <code>approve</code> or <code>reject</code> verdict and writes{" "}
                <code>&lt;FEATURE_DIR&gt;/qa-review.md</code> inside the
                repository root.
              </p>
              <Note>
                Because <code>execute</code> can still run shell commands at
                runtime, the bundle pairs this tool list with a live behavioral
                eval (<code>evals/qa-review.md</code>) that hashes every file
                outside <code>.git</code> and fails if a QA run changes
                anything except <code>qa-review.md</code>.
              </Note>
            </div>
          </Drawer>
          <BenchDrawer>
            <div style={WRAP}>
              <p>
                Author the QA agent definition in the sandbox to inspect its
                shape:
              </p>
              <FileCard
                path="enterprise/qa-reviewer.agent.md"
                content={QA_REVIEWER_AGENT}
                label="enterprise/qa-reviewer.agent.md"
              />
              <p>
                Now run the dry-run. The real <code>install.mjs</code> only
                checks that every entrypoint in the bundle manifest exists. The
                workspace version does that and, as a Studio-only extra, also reads
                your <code>enterprise/qa-reviewer.agent.md</code>, so it fails
                if <code>qa-boundary/write_verdict</code> goes missing or{" "}
                <code>edit</code> comes back into the tool list. Add{" "}
                <code>edit</code> to the file, run it again, and watch it fail.
                Insert the card again to put the file back. That one file is
                the only thing it reads from your workspace; every other
                entrypoint it lists is fixed example data, and Verify checks the
                same file.
              </p>
              <Cmd
                label="Run the bundle installer dry-run in the terminal"
                lines={["node enterprise-harness-bundle/scripts/install.mjs"]}
              />
            </div>
          </BenchDrawer>
        </>
      ),
    },
    {
      key: "lab21/lockdown",
      title: "Apply the policy; try the install",
      kind: "sim",
      quiz: true,
      body: (
        <>
          <SimFrame
            title="AI Controls: managed settings"
            intro="Install reads only the published allowlist. Publish, try an unreviewed source. Remove a listed one, reselect it, retry before and after publishing. Publish [] and retry internal. Flip the Spec Kit launch toggle."
          >
            <PolicyConsole />
            <LaunchPreview />
          </SimFrame>
          <Quiz
            stepKey="lab21/lockdown"
            question="Predict: after publishing Total lockdown [], what does Try install say for contoso-internal/enterprise-copilot-harness?"
            options={[
              "Refused: [] admits no source; both maps stay unchanged",
              "Allowed: registered and enabled, so [] does not apply",
              "Refused, and both maps clear because [] resets keys",
            ]}
            correct={0}
            explain="Registration and enablement are not permission. Exit check: what did each comparison establish? What's untested?"
          />
          <Drawer title="Why this matters">
            <div style={WRAP}>
              <p>
                Three keys, three jobs: register a marketplace, enable a
                plugin, allow a source. The keys are a &quot;named-object
                map,&quot; a &quot;boolean map,&quot; and an &quot;array of
                marketplace objects.&quot; &quot;Only the sources in the array
                are permitted.&quot;
              </p>
              <p>
                Publishing <code>[]</code> refuses even the internal source
                while both maps stay unchanged: neither registration nor
                enablement overrides <code>[]</code>. &quot;There is no
                documented first-party-marketplace exemption&quot;; under{" "}
                <code>[]</code>, &quot;don&apos;t expect users to install from
                any marketplace.&quot;
              </p>
              <p>
                Local YAML &quot;isn&apos;t the centrally enforced marketplace
                setting.&quot; The real setting is{" "}
                <code>copilot/managed-settings.json</code> in the selected
                source org&apos;s <code>.github-private</code>.
              </p>
              <p>
                Connection to Step 1: permission to install from a source is
                not permission for a running agent to use a tool. A tools list
                &quot;restricts which tools an agent can see; it doesn&apos;t
                approve them.&quot; The launch setting is &quot;a deliberate
                safe default, not a claim that the product interaction is
                resolved.&quot; The managed-key test remains pending.
              </p>
            </div>
          </Drawer>
          <Drawer title="Timing: six-minute highlights or the full run">
            <div style={WRAP}>
              <p>
                <strong>
                  Highlights demo ({PACE.presenterMinutes}-minute presenter
                  pace, both steps).
                </strong>{" "}
                This step&apos;s part: Publish and apply and try an unreviewed
                source. Remove a listed source, reselect it and retry before
                and after publishing. Publish <code>[]</code> and retry the
                internal source: refused, with both maps unchanged. Flip the
                launch toggle only if time allows.
              </p>
              <p>
                <strong>
                  Full completion ({PACE.selfPacedMinutes}-minute self-paced
                  run).
                </strong>{" "}
                Answer the prediction quiz correctly: that completes this step.
              </p>
              <p>
                <strong>
                  A firm {PACE.selfPacedMinutes}-minute slot.
                </strong>{" "}
                Keep the removal comparison and <code>[]</code>; leave the
                extra cases for reference: switching the source org, the file
                preview, the other listed sources and the launch toggle. Allow
                a minute to reselect the right source when Try install judges
                the wrong one.
              </p>
            </div>
          </Drawer>
          <Drawer title="Reference: load modes, telemetry and --yolo guard">
            <div style={WRAP}>
              <p>
                Three governance rules anchor the baseline policy before you
                roll the bundle out to teams:
              </p>
              <Snippet title="three load modes — and what belongs where">{`Instructions (eager preload)       → non-negotiable rules that must apply every turn
Skills       (lazy / on-demand)    → reusable playbooks; never hide mandatory policy here
Agents       (dispatcher-mediated) → role boundaries with explicit tools: lists`}</Snippet>
              <ul>
                <li>
                  <strong>
                    No documented first-party marketplace exemption:
                  </strong>{" "}
                  <code>strictKnownMarketplaces</code> is an array of allowed
                  source objects. If your org wants GitHub&apos;s built-in
                  marketplaces (<code>github/copilot-plugins</code> and{" "}
                  <code>github/awesome-copilot</code>), list them explicitly;{" "}
                  <code>[]</code> means total marketplace lockdown.
                </li>
                <li>
                  <strong>Telemetry content stays off by default:</strong>{" "}
                  <code>captureContent: false</code> and{" "}
                  <code>lockCaptureContent: true</code> until a named
                  privacy/security approver authorizes content capture.
                </li>
                <li>
                  <strong>Spec Kit bypass-mode guard:</strong> Spec Kit appends{" "}
                  <code>--yolo</code> by default unless{" "}
                  <code>SPECKIT_COPILOT_ALLOW_ALL_TOOLS=0</code> is set in the
                  environment. Keep that variable set to <code>0</code> until a
                  controlled enterprise test verifies{" "}
                  <code>permissions.disableBypassPermissionsMode</code> against{" "}
                  <code>github/copilot-cli#4528</code>.
                </li>
              </ul>
            </div>
          </Drawer>
        </>
      ),
    },
  ],
};
