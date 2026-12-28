import { Cmd, FileCard, Note, Quiz, Snippet } from "./content";
import { BenchDrawer, Drawer, Figure, SimFrame, TRACK5_FIGURES } from "./kit";
// `.jsx`, not `.js` or nothing: board.ts and Board.tsx differ only in case, so on a case-insensitive checkout (Windows, macOS) the
// other two would resolve to board.ts. TypeScript and Vite both map `.jsx` to the `.tsx` file only.
import { Board } from "./sims/lab26/Board.jsx";
import type { Lab } from "./types";

// quiz-authoring: balanced

const BOARD_FILTER_MJS = `export function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function filterByState(issues, state) {
  const normalized = String(state ?? "").trim().toLowerCase();
  if (normalized !== "open" && normalized !== "closed") {
    throw new Error('state must be "open" or "closed"');
  }
  return (Array.isArray(issues) ? issues : []).filter(
    (issue) => String(issue?.state ?? "").toLowerCase() === normalized,
  );
}
`;

export const lab26: Lab = {
  id: "lab26",
  number: "26",
  title: "Copilot App Canvases for Applied SDLC Operations",
  tagline:
    "Project-scoped canvas extensions, capability-token gates, HTML escaping, and dry-run-first SDLC operations.",
  steps: [
    {
      key: "lab26/canvas",
      title: "A board that stays open next to the chat",
      kind: "sim",
      verifyId: "lab26/canvas",
      simCompletes: true,
      body: (
        <>
          <div className="in-dev-banner">
            <strong>In Dev</strong>
          </div>
          <p>
            You read a chat reply once, and then it scrolls away. A{" "}
            <strong>canvas</strong> is a panel beside the chat in the
            GitHub Copilot app. It stays open, and it changes when things
            change.
          </p>
          <p>
            This one shows the issues of a project, the one that built
            these labs. It works out which of them are{" "}
            <strong>ready</strong>: still open, with everything they
            depend on closed. That&apos;s what someone can start next.
          </p>
          <p>
            A canvas is a small web page, and it shows text that other
            people wrote. Anyone can open an issue and put code in its
            title. So the page has to show every title as text, and never
            run it.
          </p>
          <h2>Try it</h2>
          <ol>
            <li>
              Select <strong>Open</strong>. Which issues are ready, and
              what is #59 waiting for?
            </li>
            <li>
              Select <strong>Closed</strong>.
            </li>
            <li>
              Select <strong>Adversarial board</strong>, and inspect #999.
              That completes the step.
            </li>
          </ol>
          <SimFrame title="The sdlc-board canvas" completesStep="lab26/canvas">
            <Board />
          </SimFrame>
          <h2>What you just saw</h2>
          <p>
            #53 was ready, although the issue that it depends on
            wasn&apos;t on the screen. The filter only hides issues, and
            the board still knows that #52 is closed.
          </p>
          <p>
            The title of #999 is a script. You could read it, and it
            didn&apos;t run. Before the page shows a title, it replaces
            the characters that mean something to a browser:{" "}
            <code>&lt;</code> becomes <code>&amp;lt;</code>. That&apos;s
            called <strong>escaping</strong>.
          </p>
          <Note>
            <strong>At work:</strong> do the same with all text that comes
            from outside, such as issue titles, branch names and commit
            messages.
          </Note>
          <Figure
            figure={TRACK5_FIGURES.lab26}
            caption="How a canvas and its extension work together, in one picture. The next step explains it. Select Enlarge to read it."
          />
          <Note>
            <strong>Privilege and admin boundary.</strong> This browser board
            needs no sign-in, admin rights or <code>gh</code> calls; the
            optional filter in your workspace also reads only frozen fixtures.
            Loading the extension in a real session needs org or enterprise
            policy allowing project-scoped extensions, and live mode (
            <code>dryRun: false</code> or <code>publish</code>) needs repository
            write permission and an authenticated <code>gh</code>.
          </Note>
          <Drawer title="Reference: canvases, modes and policy">
            <p>
              Lab 26 brings the enterprise harness onto an operator surface via
              the project-scoped extension at{" "}
              <code>.github/extensions/enterprise-sdlc-workbench/</code>, which
              registers three canvases:
            </p>
            <table>
              <thead>
                <tr>
                  <th>Canvas ID</th>
                  <th>Purpose</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>
                    <code>sdlc-board</code>
                  </td>
                  <td>
                    EPIC-001 issue readiness (open + all dependencies closed),
                    label/state filters, and dry-run dispatch with correlation
                    keys
                  </td>
                </tr>
                <tr>
                  <td>
                    <code>code-map</code>
                  </td>
                  <td>
                    Live <code>dotnet/ContosoUniversity.sln</code> project map +
                    bounded prerequisite probes (<code>dotnet</code>,{" "}
                    <code>docker</code>, <code>gh</code>)
                  </td>
                </tr>
                <tr>
                  <td>
                    <code>release-composer</code>
                  </td>
                  <td>
                    Drafts release handoff docs from completed issues —
                    separates local <code>save_draft</code> from external{" "}
                    <code>publish</code>
                  </td>
                </tr>
              </tbody>
            </table>
            <p>
              <strong>Modes.</strong> <code>sdlc-board</code> opens on a frozen
              fixture and needs no <code>gh</code> call. In Lab Studio there is
              no Live control; switching to live mode is real-lab only, where
              live <code>dispatch</code> and <code>publish</code> are explicit
              opt-ins (<code>dryRun: false</code>) that post to GitHub.{" "}
              <strong>Policy.</strong> The extension loads only where
              organization or enterprise policy allows project-scoped
              extensions; an administrator resolves a denial.
            </p>
          </Drawer>
          <BenchDrawer>
            <p>
              Needs GitHub sign-in and the workspace shell, not a Copilot
              session. Optional helper verification: author the state filter and
              HTML escaper module in the workspace, then use the Verify card to
              run both functions against open and closed issues and hostile HTML
              strings. Insert the card first:
            </p>
            <FileCard
              path=".github/extensions/sdlc-filter/filter.mjs"
              content={BOARD_FILTER_MJS}
              label=".github/extensions/sdlc-filter/filter.mjs"
            />
            <p>
              The workspace cannot render a canvas. From the shell,{" "}
              <code>copilot extensions</code> prints a simulated listing of the
              workbench and its three canvases, and no Copilot session starts.
              The listing does not prove an extension loaded in a real session;
              there you would type <code>/extensions</code>.
            </p>
            <Cmd
              label="Inspect the workbench extension and canvas registration"
              lines={["copilot extensions"]}
            />
          </BenchDrawer>
        </>
      ),
    },
    {
      key: "lab26/trust",
      title: "What a canvas is allowed to do",
      kind: "read",
      quiz: true,
      body: (
        <>
          <div className="in-dev-banner">
            <strong>In Dev</strong>
          </div>
          <p>
            The canvases in this lab have no buttons that change anything.
            You ask the agent, for example to post a comment or to save a
            draft. It passes that on to the <strong>extension</strong>,
            the program on your machine that made the page. The extension
            does the work. The page only shows things, and it never holds
            your GitHub sign-in.
          </p>
          <p>
            Three rules keep this safe:
          </p>
          <ul>
            <li>
              <strong>Every open panel has a key.</strong> It&apos;s
              called a capability token, and it&apos;s shown below the
              title. The agent has to send it along with every change, and
              the extension refuses a change without it. When you close
              the panel, its key stops working.
            </li>
            <li>
              <strong>First show, then do.</strong> An action tells you
              what it would post. It posts only when you turn this dry run
              off.
            </li>
            <li>
              <strong>Saving isn&apos;t publishing.</strong> A draft is a
              file on your machine, and you can change it as often as you
              like. Publishing puts it on GitHub, where others see it. So
              they&apos;re two actions, like <code>git commit</code> and{" "}
              <code>git push</code>.
            </li>
          </ul>
          <p>
            The question is about <code>release-composer</code>, a canvas
            that writes a handoff from finished issues. Its two actions
            are called <code>save_draft</code> and <code>publish</code>.
          </p>
          <Quiz
            stepKey="lab26/trust"
            question="Why does the release-composer canvas expose save_draft and publish as two separate actions, and require a capability token on both?"
            options={[
              "Saving a draft is a reversible local write, while publishing is an irreversible external GitHub action, and requiring the per-instance capability token stops an agent with stale or unapproved context from mutating or publishing a canvas it did not open",
              "Because the Copilot SDK only allows one filesystem call per action, so a draft save and a publish can never share a handler, and the capability token is how the host orders the two calls so they never overlap on one canvas instance",
              "Capability tokens encrypt the release notes in transit between the sandboxed iframe and the extension host, so both actions need one, while saving and publishing are the same kind of write to the same place and could safely be one action",
            ]}
            correct={0}
            explain="Separating save_draft from publish keeps local iteration safe (just like git commit vs git push), and the per-instance capability token binds mutating actions to the open canvas instance. Lab 26 complete! Continue to Lab 27 — Evaluating Agents, Skills, and Models with Vally and AgentEvals — to close the Track 5 (Labs 21–27) enterprise agentic SDLC harness with deterministic Vally program graders, hook guard evaluations, AgentEvals specs, and OpenTelemetry evaluation events."
          />
          <Note>
            <strong>At work:</strong> before you install an extension, ask
            what it can change, who can tell it to, and whether it shows
            you first.
          </Note>
          <Drawer title="Why this matters">
            <p>
              Just like #999 in the Step 1 board, the canvas iframe is read-only
              HTML: the display shows escaped text, while the extension host
              controls every real effect.
            </p>
            <p>
              In <code>release-composer</code>, <code>save_draft</code> writes
              only to the safe, reversible local filesystem so you can revise a
              draft freely — a draft save never implies a publish. Dry-run
              returns the issue comment it would post without calling{" "}
              <code>gh</code>; publishing is a separate decision to post an
              issue comment outside the workspace.
            </p>
            <p>
              The host ties each capability token to the open canvas instance
              and ends it as soon as the panel closes, rejecting any call that
              does not present a valid token. That stops a stale or closed panel
              from authorizing writes. The token is not transport encryption,
              call scheduling, or blanket consent to publish.
            </p>
          </Drawer>
          <Drawer title="Reference: five workbench security invariants">
            <Snippet title="five canvas security invariants">{`1. Read-only iframe: all gh / dotnet calls run in the extension host, never in the page
2. Capability token: mutating actions (dispatch, save_draft, publish) require window.CAPABILITY_TOKEN
3. Escape untrusted text: issue titles and labels pass through escapeHtml() before rendering
4. Dry-run by default: dispatch defaults to dryRun: true and uses an idempotent marker comment
5. Explicit mode badge: Fixture vs. Live mode is visibly labeled with capturedAt provenance`}</Snippet>
          </Drawer>
        </>
      ),
    },
  ],
};
