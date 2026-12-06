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
            <strong>Privilege and admin boundary.</strong> The board below is a
            simulation in your browser, so it needs no sign-in, no admin rights
            and no <code>gh</code> calls. The optional filter you can write and
            check on the bench also runs locally with no admin rights, against
            frozen fixtures. Loading the extension in a real Copilot CLI or App
            session needs an enterprise or organization admin to allow
            project-scoped extensions. Live mode (<code>dryRun: false</code> on
            dispatch, or <code>publish</code>) needs repository write permission
            and an authenticated <code>gh</code>.
          </Note>
          <Figure
            figure={TRACK5_FIGURES.lab26}
            caption={
              <>
                Display → action request → host → updated display. The host
                checks the capability token at that boundary.
              </>
            }
          />
          {/* ghcp-was-here: kit bug. SimFrame's completion chip is white-space: nowrap, so on a 390 px phone "✓ Step complete" is
              wider than the frame's head and the frame scrolls sideways once the step is complete. brd-frame only scopes the fix in
              sims/lab26/board.css; drop it and that rule when the kit's chip wraps by itself. */}
          <div className="brd-frame">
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
          </div>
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
              fixture and needs no <code>gh</code> call. Live{" "}
              <code>dispatch</code> and <code>publish</code> are explicit
              opt-ins (<code>dryRun: false</code>) that post to GitHub.{" "}
              <strong>Policy.</strong> The extension loads only where
              organization or enterprise policy allows project-scoped
              extensions; an administrator resolves a denial.
            </p>
          </Drawer>
          <BenchDrawer>
            <p>
              Needs GitHub sign-in and the workspace shell, not a Copilot
              session. Complete the Lab 26 hands-on exercise by authoring the
              state filter and HTML escaper module in the workspace; the Verify
              card runs both functions against open and closed issues and
              hostile HTML strings. Insert the card first:
            </p>
            <FileCard
              path=".github/extensions/sdlc-filter/filter.mjs"
              content={BOARD_FILTER_MJS}
              label=".github/extensions/sdlc-filter/filter.mjs"
            />
            <p>
              The bench cannot render a canvas. From the shell,{" "}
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
          <p>
            Every canvas extension in this repository enforces five security
            invariants between the rendered HTML iframe and the extension host:
          </p>
          <Snippet title="five canvas security invariants">{`1. Read-only iframe: all gh / dotnet calls run in the extension host, never in the page
2. Capability token: mutating actions (dispatch, save_draft, publish) require window.CAPABILITY_TOKEN
3. Escape untrusted text: issue titles and labels pass through escapeHtml() before rendering
4. Dry-run by default: dispatch defaults to dryRun: true and uses an idempotent marker comment
5. Explicit mode badge: Fixture vs. Live mode is visibly labeled with capturedAt provenance`}</Snippet>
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
