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
      title: "Filter the board and inspect escaped text",
      kind: "sim",
      verifyId: "lab26/canvas",
      simCompletes: true,
      body: (
        <>
          <Note>
            <strong>Privilege and admin boundary.</strong> This browser board
            needs no sign-in, admin rights or <code>gh</code> calls; the
            optional filter in your workspace also reads only frozen fixtures.
            Loading the extension in a real session needs org or enterprise
            policy allowing project-scoped extensions, and live mode (
            <code>dryRun: false</code> or <code>publish</code>) needs repository
            write permission and an authenticated <code>gh</code>.
          </Note>
          <div className="in-dev-banner">
            <strong>In Dev</strong>
          </div>
          <p>
            <strong>What you&apos;ll do:</strong> Choose Open, Closed,
            Adversarial; inspect #999. <strong>Why it matters:</strong> Spot
            ready work; titles stay text, not code.
          </p>
          <Figure
            figure={TRACK5_FIGURES.lab26}
            caption={
              <>
                Display → action request → host → updated display. Host
                boundary: capability token.
              </>
            }
          />
          <SimFrame
            title="The sdlc-board canvas"
            completesStep="lab26/canvas"
            intro={
              <>
                <strong>Filter the board, then feed it a hostile title.</strong>
              </>
            }
          >
            <Board />
          </SimFrame>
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
      title: "The canvas trust boundary: capability tokens and dry-run by default",
      kind: "read",
      quiz: true,
      body: (
        <>
          <div className="in-dev-banner">
            <strong>In Dev</strong>
          </div>
          <p>
            <strong>What you&apos;ll do:</strong> Decide why{" "}
            <code>enterprise-sdlc-workbench</code> splits{" "}
            <code>save_draft</code> (a reversible local draft) from{" "}
            <code>publish</code> (a separate external GitHub write) and checks a
            per-instance capability token. <strong>Why it matters:</strong>{" "}
            Local edits stay reversible and closed panels cannot trigger writes.
          </p>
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
        </>
      ),
    },
  ],
};
