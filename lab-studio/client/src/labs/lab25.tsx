import { FileCard, Note, Quiz, SpanTreeDiagram } from "./content";
import type { SpanSpec, UnitSpec } from "./diagram-logic";
import { Drawer, SimFrame } from "./kit";
import { QueryConsole } from "./sims/lab25/QueryConsole";
import { RecordSources } from "./sims/lab25/RecordSources";
import type { Lab } from "./types";

// quiz-authoring: balanced

/**
 * The schematic span tree of step 1: a root, one model call that repeats the root's AIC, and a tool that carries none. Its
 * figures are the fixture's baseline-window totals, rounded, so it is not a single trace; step 2 computes them from the rows.
 * Usage is stored the way the exporter writes it, in nano-AIU (1 AIC = 1e9 nano-AIU).
 */
export const SPAN_TREE: SpanSpec[] = [
  {
    id: "invoke_agent",
    spanName: "invoke_agent",
    parentSpanId: "",
    nanoAiu: 113_200_000_000,
    role: 'root · ParentSpanId == ""',
    summary:
      "The root span of the turn. It carries the turn's total github.copilot.nano_aiu, 113.2 AIC (sample fixture), and that total already includes every model call beneath it. Permission spans also have an empty ParentSpanId, so a cost query filters on the span name as well.",
  },
  {
    id: "chat",
    spanName: "chat claude-haiku-4.5",
    parentSpanId: "invoke_agent",
    nanoAiu: 113_200_000_000,
    role: "model call",
    summary:
      "One model call. It ALSO carries github.copilot.nano_aiu for that call, 113.2 AIC (sample fixture), the same usage the root already totals. Add it to the root and every AIC is counted twice: the 2× double count.",
  },
  {
    id: "execute_tool",
    spanName: "execute_tool bash",
    parentSpanId: "invoke_agent",
    nanoAiu: 0,
    role: "tool run",
    summary:
      "A tool execution, with error.type when it fails. It is not a model call, so it carries no model cost: 0 AIC.",
  },
];

export const AIC_UNIT: UnitSpec = {
  id: "github.copilot.nano_aiu",
  label: "github.copilot.nano_aiu → AIC",
  summary:
    "The attribute a span uses for usage, written in nano-AIU. 1 AIC = 1e9 nano-AIU, so the root's 113.2 AIC (sample fixture) is 113,200,000,000 nano-AIU. Lead with AIC (raw nano-AIU divided by 1e9); keep raw nano-AIU in parentheses or span attributes only.",
};

const TELEMETRY_SETTINGS = `{
  "telemetry": {
    "enabled": true,
    "endpoint": "https://otel.contoso.example",
    "protocol": "http/protobuf",
    "capture": {
      "identity": false,
      "prompts": false,
      "responses": false,
      "toolArguments": false,
      "toolOutput": false,
      "policyDetail": false
    },
    "captureContent": false,
    "lockCaptureContent": true,
    "serviceName": "copilot-enterprise",
    "resourceAttributes": {
      "deployment.environment": "production",
      "contoso.bundle.version": "1.3.0"
    },
    "headers": {}
  }
}
`;

export const lab25: Lab = {
  id: "lab25",
  number: "25",
  title: "Telemetry, Log Analytics & the Improvement Loop",
  tagline:
    "Copilot OpenTelemetry spans, the 2× AIC double-count trap, KQL outcome joins, and evidence-backed harness reviews.",
  steps: [
    {
      key: "lab25/telemetry",
      title: "See what a turn did, and what it used",
      kind: "mixed",
      verifyId: "lab25/telemetry",
      simCompletes: true,
      body: (
        <>
          <p>
            You&apos;ve set up agents, gates and approvals. Do they help?
            Does QA reject less since your last change? How much does a
            task use? Only records can answer that.
          </p>
          <p>
            Copilot CLI can write them, in a common format called
            OpenTelemetry. For every turn (a request, and everything that
            Copilot does to answer it) there&apos;s a{" "}
            <strong>trace</strong>, a small tree of what happened. Each
            entry in it is a <strong>span</strong>. The one at the top
            stands for the whole turn. Below it, there&apos;s one for each
            model call and one for each tool. The records go to a server
            that your company runs, not to GitHub.
          </p>
          <p>
            A model call says how many AI credits (AIC) it used. The span
            at the top says how many all of them used together.
          </p>
          <h2>Try it</h2>
          <p>
            This exercise needs no workspace. Select a span to see what it
            is. Then switch the sum from <strong>Root only</strong> to{" "}
            <strong>All spans</strong>, and watch the total. The tree has
            the shape of one turn. Its numbers are sums over many turns,
            from sample data.
          </p>
          <SimFrame title="Explore the span tree" completesStep="lab25/telemetry">
            <SpanTreeDiagram
              id="lab25-span-tree"
              title="span tree and the 2× AIC double-count trap"
              spans={SPAN_TREE}
              unit={AIC_UNIT}
              rule={
                <>
                  <strong>CRITICAL:</strong> Always filter{" "}
                  <code>
                    SpanName == &quot;invoke_agent&quot; and
                    isempty(ParentSpanId)
                  </code>{" "}
                  when summing AIC. Summing all spans double-counts every chat
                  span (2×).
                </>
              }
            />
          </SimFrame>
          <h2>What you just saw</h2>
          <p>
            The total doubled, although nothing more was used. Every model
            call was counted twice: once on its own, and once in the total
            at the top. So add up only the spans at the top, the ones
            called <code>invoke_agent</code>. The result tells you what
            was used, not what it costs. For that, look at your bill.
          </p>
          <h2>What may be recorded?</h2>
          <p>
            Prompts and answers can hold source code and customer data.
            The settings below keep all of that off, and lock it, so that
            users can&apos;t turn it back on. You still see which model
            ran, for how long, and how many credits it used.
          </p>
          <p>
            <code>contoso.bundle.version</code> puts the version of your
            plugin on every span. So you can compare what happened before
            and after a new version.
          </p>
          {/* The path is where Lab Studio creates the file in the learner's sandbox, and where Verify reads it. It is a creation
              destination, not a file in the checkout: the tracked template is labs/fixtures/lab25/managed-settings.telemetry.json.
              The drawer below says so in the learner's words. */}
          <FileCard
            path="enterprise/managed-settings.telemetry.json"
            content={TELEMETRY_SETTINGS}
            label="enterprise/managed-settings.telemetry.json"
          />
          <Note>
            Select a span and switch the sum to complete this step without
            a workspace. With a workspace, select <strong>Insert for me</strong>{" "}
            and then <strong>Verify</strong> to check the settings. To get
            one on the hosted site, sign in with a GitHub account that has
            Copilot, and select <strong>Start workspace</strong>.
          </Note>
          <Note>
            <strong>At work:</strong> recording prompts isn&apos;t a
            setting to try out. Someone who&apos;s responsible for privacy
            or security decides it, in writing.
          </Note>
          <Drawer title="Why this matters">
            <p>
              Copilot CLI exports OpenTelemetry traces when{" "}
              <code>COPILOT_OTEL_ENABLED=true</code>,{" "}
              <code>OTEL_EXPORTER_OTLP_ENDPOINT</code>, or{" "}
              <code>COPILOT_OTEL_FILE_EXPORTER_PATH</code> is set. Each turn
              emits a root <code>invoke_agent</code> span with child{" "}
              <code>chat &lt;model&gt;</code> and{" "}
              <code>execute_tool &lt;tool&gt;</code> spans:
            </p>
            <ul>
              <li>
                <code>invoke_agent</code>: the root, with an empty parent.
                &ldquo;Carries the turn&apos;s total AIC.&rdquo;
              </li>
              <li>
                <code>chat &lt;model&gt;</code>: one per model call. A child
                &ldquo;carries AIC that its root already totals.&rdquo;
              </li>
              <li>
                <code>execute_tool &lt;tool&gt;</code>: one per tool call.
                Errors land here.
              </li>
            </ul>
            <p>
              <strong>The root filter has two parts.</strong> A root passes both
              tests: its name is <code>invoke_agent</code> and its parent is
              empty. <code>permission</code> spans have an empty parent too, so
              an empty <code>ParentSpanId</code> alone is not enough.
            </p>
            <p>
              <strong>The picture is a window, not one billable turn.</strong>{" "}
              Its figures are the fixture&apos;s baseline-window totals,
              rounded, so it is not a single trace. &ldquo;AIC is a usage unit,
              not a bill.&rdquo;
            </p>
            <p>
              Author the governed <code>telemetry</code> managed-settings block
              with all six fine-grained <code>capture</code> classes off, legacy{" "}
              <code>captureContent: false</code> for VS Code compatibility,{" "}
              <code>lockCaptureContent: true</code>, and the bundle version
              stamped in <code>resourceAttributes</code>:
            </p>
            <ul>
              <li>
                <strong>Capture off.</strong> All six <code>capture</code>{" "}
                classes stay <code>false</code>. Prompts and responses contain
                source code and customer data; identity is personal data.
              </li>
              <li>
                <strong>Legacy switch off.</strong>{" "}
                <code>captureContent: false</code> stays beside them for VS Code
                compatibility. It was the single switch for prompts and
                responses before the six classes.
              </li>
              <li>
                <strong>Lock on.</strong> <code>lockCaptureContent: true</code>{" "}
                &ldquo;stops users turning capture back on&rdquo;.
              </li>
              <li>
                <strong>A named approver before any change.</strong>{" "}
                &ldquo;Capture is a governance decision, not a tuning
                knob.&rdquo; Every class stays <code>false</code> until a named
                privacy or security approver signs off, in writing, and the
                decision goes in the bundle&apos;s change log.
              </li>
            </ul>
            <p>
              <strong>Two stamps, two jobs.</strong> The bundle version in{" "}
              <code>resourceAttributes</code> says which bundle produced the
              data, and it comes from managed settings. The correlation key,{" "}
              <code>&lt;feature&gt;/&lt;stage&gt;/&lt;task&gt;/&lt;run&gt;</code>,
              says which feature, stage and task a session belongs to, and it
              is set per session. Step 2 groups every record by it.
            </p>
            <p>
              <strong>Where the file comes from.</strong> Insert for me creates{" "}
              <code>enterprise/managed-settings.telemetry.json</code> in your
              sandbox. That path is where the file is created; it is not a file
              that already exists in the repository. The repository tracks this
              delta at{" "}
              <code>labs/fixtures/lab25/managed-settings.telemetry.json</code>.
            </p>
          </Drawer>
        </>
      ),
    },
    {
      key: "lab25/kql",
      title: "Ask the records a question",
      kind: "sim",
      quiz: true,
      body: (
        <>
          <p>
            In Azure, you ask with <strong>KQL</strong>, a query language:
            you choose a table, filter it and add things up. You
            don&apos;t have to write any here. Each preset is a finished
            query, and you see what it returns.
          </p>
          <p>
            Some questions need more than spans. A span says that an agent
            worked, and what it used. It doesn&apos;t say whether QA
            accepted the result. That&apos;s in the approvals from Lab 24.
            To bring the two together, they carry the same key: the
            feature, the stage, the task and the run.
          </p>
          <h2>Try it</h2>
          <ol>
            <li>
              Select <strong>provenance</strong> and then <strong>Run
              preset</strong>. This is the history of one feature, from
              all the records.
            </li>
            <li>
              Under <strong>Highlight a key</strong>, select{" "}
              <strong>qa-review</strong>. Find the rejection, and the
              approval that came later. The code beside each of them, the
              SHA, is a fingerprint of the report it&apos;s about.
            </li>
            <li>
              Select <strong>Hide the span key</strong>. What can you
              still prove?
            </li>
          </ol>
          <SimFrame title="KQL preset console">
            <QueryConsole />
          </SimFrame>
          <Quiz
            stepKey="lab25/kql"
            question="With the span key hidden, which record still proves Casey rejected QA?"
            options={[
              "A sessions row: 2 sessions and 3.595 AIC",
              "The run log: review-qa finished with status paused",
              "An approval row: review-qa reject on a recorded SHA",
            ]}
            correct={2}
            explain="The approval of record proves it: verdict plus revision."
          />
          <h2>What you just saw</h2>
          <p>
            Without the key, you can&apos;t tell which feature a session
            belongs to. The rejection is still there, because it comes
            from the approvals. So the spans tell you what was used, and
            the approvals tell you what was decided.
          </p>
          <Note>
            <strong>At work:</strong> choose one finding, change one thing
            in your plugin, and look at the same number again after the
            next version. With fewer than five cases, don&apos;t call it
            better yet. Even with more, a better number is a clue, not
            proof.
          </Note>
          <Drawer title="Why this matters">
            <p>
              <strong>Provenance</strong> traces one feature end to end from the
              durable records: each stage advancing, who approved it, and the
              sessions that ran.
            </p>
            <p>
              <strong>The key</strong> is{" "}
              <code>&lt;feature&gt;/&lt;stage&gt;/&lt;task&gt;/&lt;run&gt;</code>
              {", for example "}
              <code>001-enrollment-cap/qa-review/-/3f9a2c1e</code>
              {", where "}
              <code>-</code> means stage-level work. &ldquo;Spans alone
              can&apos;t tell you which feature, stage or task they belong
              to,&rdquo; so every record carries it. Hide it and each sessions
              row reads &ldquo;unjoined session telemetry&rdquo;; the verdicts
              and revisions stay, because they come from the durable records.
            </p>
            <p>
              <strong>The SHA</strong> is the git blob SHA of that round&apos;s{" "}
              <code>qa-review.md</code>. The first SHA reports &ldquo;earlier
              revision&rdquo;: the artifact changed after the reject, which is
              what a durable record should show.
            </p>
            <p>
              <strong>Why the approval proves it.</strong>{" "}
              <code>qa-review.md</code> &ldquo;isn&apos;t an approval
              source&rdquo;; it is the artifact the verdict is about.
              &ldquo;Rejects come from the approval of record, not run
              state.&rdquo; The approval of record proves it: review-qa, reject,
              on the SHA of a recorded <code>qa-review.md</code>. A sessions row
              is usage and holds no verdict (&ldquo;Activity isn&apos;t
              outcome.&rdquo;), and <code>paused</code> is logged for a reject
              and for a plain pause.
            </p>
            <p>
              <strong>Next version.</strong> Close the loop with one finding, one
              owned change and a named re-measure on the next bundle version:
              for example the <code>reject-rate</code> query, with a target
              below 0.20. &ldquo;The owner decides.&rdquo; A recommendation
              &ldquo;closes only when that re-measurement says it worked.&rdquo;
            </p>
          </Drawer>
          <Drawer title="Reference: record sources and guards">
            <RecordSources>
              <Note tone="warn">
                <strong>Three statistical &amp; operational guards:</strong> (1)
                any window with fewer than 5 observations is flagged{" "}
                <code>insufficient-sample</code> rather than declared an
                improvement; (2) Azure Monitor rewrites{" "}
                <code>TimeGenerated</code> older than 2 days on ingestion, so
                replay historical fixtures with <code>--restamp</code>; (3)
                telemetry strings (tool names, paths) are untrusted input and
                must be redacted against a safe identifier pattern before
                reaching the improvement workflow prompt.
              </Note>
            </RecordSources>
          </Drawer>
        </>
      ),
    },
  ],
};
