import { Cmd, FileCard, Note, Quiz, Snippet } from "./content";
import { BenchDrawer, Drawer, Figure, SimFrame, TRACK5_FIGURES } from "./kit";
import { PolicyConsole } from "./sims/lab21/PolicyConsole";
import { PreflightPanel } from "./sims/lab21/PreflightPanel";
import type { Lab } from "./types";

// quiz-authoring: balanced

/** Lets a long identifier inside a drawer break, so a narrow manual column never scrolls sideways. */
const WRAP = { overflowWrap: "anywhere" } as const;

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
            needs special rights: the preflight runs in your browser, and the
            optional bench practice runs a simulated dry-run (its output is
            tagged SIM). In production, the lockdown on the next step needs a
            GitHub Enterprise or organization admin, because managed settings
            live in the source org&apos;s <code>.github-private</code>{" "}
            repository. Testing{" "}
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
          <Figure
            figure={TRACK5_FIGURES.lab21}
            caption="Recorded from the real lab: source org and policy files → marketplace and telemetry gate → local dry-run and QA boundary."
          />
          <SimFrame
            title="Bundle preflight"
            completesStep="lab21/bundle"
            intro="Run the installer's dry-run over the bundle manifest. Remove the QA entrypoint, watch it fail, then restore it."
          >
            <PreflightPanel />
          </SimFrame>
          <Drawer title="Reference: the three roles, their tools and the QA boundary">
            <div style={WRAP}>
              <p>
                Track 5 scales Copilot from single-repo customization to an{" "}
                <strong>enterprise agentic SDLC harness</strong>. Lab 21 starts
                with the tech lead&apos;s plugin bundle (
                <code>enterprise-harness-bundle/</code>), which separates three
                roles so the implementer never grades its own work:
              </p>
              <div style={{ overflowX: "auto", overflowWrap: "normal" }}>
                <table>
                  <thead>
                    <tr>
                      <th>Role agent</th>
                      <th>Load mode</th>
                      <th>Allowed tools</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td>
                        <code>spec-author</code>
                      </td>
                      <td>Dispatcher-mediated</td>
                      <td>
                        <code>read</code>, <code>search</code>,{" "}
                        <code>edit</code>
                      </td>
                    </tr>
                    <tr>
                      <td>
                        <code>task-executor</code>
                      </td>
                      <td>Dispatcher-mediated</td>
                      <td>
                        <code>read</code>, <code>search</code>,{" "}
                        <code>edit</code>, <code>execute</code>
                      </td>
                    </tr>
                    <tr>
                      <td>
                        <code>qa-reviewer</code>
                      </td>
                      <td>Dispatcher-mediated</td>
                      <td>
                        <code>read</code>, <code>search</code>,{" "}
                        <code>execute</code>,{" "}
                        <code>qa-boundary/write_verdict</code> (no{" "}
                        <code>edit</code>)
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <p>
                Notice how <code>qa-reviewer</code> holds its write boundary: it
                has{" "}
                <strong>
                  no <code>edit</code> tool
                </strong>
                , and its only sanctioned write is{" "}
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
                bench version does that and also reads your{" "}
                <code>enterprise/qa-reviewer.agent.md</code>, so it fails if{" "}
                <code>qa-boundary/write_verdict</code> goes missing or{" "}
                <code>edit</code> comes back into the tool list. Add{" "}
                <code>edit</code> to the file, run it again, and watch it fail.
                Insert the card again to put the file back. That one file is
                the only thing the bench reads from your sandbox; every other
                entrypoint it lists is fixed example data, and Verify checks the
                same file.
              </p>
              <Cmd
                label="Run the bundle installer dry-run in the bench terminal"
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
            intro="Publish the example policy, edit its draft, then try installs."
          >
            <PolicyConsole />
          </SimFrame>
          <Quiz
            stepKey="lab21/lockdown"
            question="Predict it: you publish the example, click Total lockdown [], then publish again. What does Try install say for contoso-internal/enterprise-copilot-harness?"
            options={[
              "Allowed: it is registered and its plugin is enabled, so the empty array does not matter",
              "Refused, and the registration and enablement panes empty out too, because [] clears every key",
              "Refused: [] admits no source, while the registration and enablement panes stay as they were",
            ]}
            correct={2}
            explain="strictKnownMarketplaces alone decides which sources may be used, and [] admits none. Registering a marketplace (extraKnownMarketplaces) and enabling its plugin (enabledPlugins) is not permission, so those two panes never changed."
          />
          <Drawer title="Reference: load modes, telemetry and the Spec Kit --yolo guard">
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
                  <strong>No first-party marketplace exemption:</strong>{" "}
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
