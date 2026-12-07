// The simulation kit's test page, served by tests/labs/helpers/kit-app-browser.ts as a virtual entry inside
// lab-studio/client, so that react, zustand and the kit resolve to the app's own copies. Pick a fixture with
// ?fixture=sim|unbound|manual|flow|figure|bench. Nothing here is shipped: no lab uses the kit yet, so this is where its
// components are mounted for a real browser. Fixtures hold only what a test needs to drive; the components'
// behaviour is the kit's own.
import { createRoot } from 'react-dom/client';
import { useState } from 'react';
import { BenchDrawer, Drawer, Figure, FlowStepper, SimFrame, TRACK5_FIGURES, useSim } from '/src/labs/kit/index.ts';
import { Cmd, FileCard } from '/src/labs/content.tsx';
import { labs } from '/src/labs/index.ts';
import { useStudio } from '/src/store.ts';
import { Manual, SimDoneCard, VerifyCard } from '/src/components/Manual.tsx';
import '/src/styles.css';

/** A child with state of its own and one button for each thing useSim offers. */
function Counter() {
  const { announce, complete, completed } = useSim();
  const [count, setCount] = useState(0);
  return (
    <div>
      <p>
        Count: <output data-testid="count">{count}</output>
      </p>
      <button type="button" onClick={() => setCount(count + 1)}>Add one</button>{' '}
      <button type="button" onClick={() => announce('Counted.')}>Announce</button>{' '}
      <button type="button" onClick={() => { complete(); complete(); }}>Finish twice</button>{' '}
      <button type="button" onClick={() => { announce('All done.'); complete(); }}>Announce, then finish</button>
      <p>
        Completed: <output data-testid="completed">{String(completed)}</output>
      </p>
    </div>
  );
}

function SimFixture() {
  const [resets, setResets] = useState(0);
  return (
    <>
      <SimFrame title="Counter fixture" completesStep="lab99/sim" intro="Add to the count, then finish." onReset={() => setResets((n) => n + 1)}>
        <Counter />
      </SimFrame>
      <p>
        Resets seen by the page: <output data-testid="resets">{resets}</output>
      </p>
      <SimDoneCard stepKey="lab99/sim" />
      <VerifyCard verifyId="lab99/sim" stepKey="lab99/sim" optional />
    </>
  );
}

/** Give the real Manual a simulated version of an existing Verify step, in this test page only. */
function seedManualFixture() {
  const labIdx = 20;
  const lab = labs[labIdx];
  const [step, ...later] = lab.steps;
  labs[labIdx] = {
    ...lab,
    steps: [{
      ...step,
      simCompletes: true,
      body: <SimFrame title="Manual fixture" completesStep={step.key}><Counter /></SimFrame>,
    }, ...later],
  };
  useStudio.getState().navigate({ labIdx, stepIdx: 0 });
}

/** A step's practice cards tucked into the bench drawer, and a plain drawer holding a reference table. */
function BenchFixture() {
  return (
    <>
      <p>The bench cards sit in a drawer, closed until the learner opens it.</p>
      <BenchDrawer>
        <FileCard path="enterprise/qa-reviewer.agent.md" content={'---\nname: qa-reviewer\n---\nCheck the work against its requirements.'} />
        <Cmd lines={['node enterprise-harness-bundle/scripts/install.mjs']} label="Run the bundle installer dry-run" />
      </BenchDrawer>
      <Drawer title="Reference: the settings keys">
        <table>
          <thead><tr><th>Key</th><th>Meaning</th></tr></thead>
          <tbody>
            <tr><td><code>strictKnownMarketplaces</code></td><td>Only the listed repositories may be added.</td></tr>
          </tbody>
        </table>
      </Drawer>
    </>
  );
}

/** One of the real Track 5 captures in the manual column, with its caption, Enlarge and text description. */
function FigureFixture() {
  return (
    <>
      <p>A figure sits in the manual column. Enlarge opens it in a dialog.</p>
      <Figure
        figure={TRACK5_FIGURES.lab21}
        caption="Three zones: source org and policy files, then the marketplace and telemetry gate, then the local dry-run and QA boundary."
      />
      <p>Text after the figure.</p>
    </>
  );
}

const FLOW_TITLE = 'How one turn loads its instructions';

const FLOW_NODES = [
  { id: 'start', label: 'Start turn', tag: 'eager', detail: 'Mandatory instructions load now, before anything is matched.' },
  { id: 'match', label: 'Match a skill', tag: 'on demand', title: 'Match a skill to the prompt', detail: 'qa-review is revealed only when the prompt matches its description.' },
  { id: 'dispatch', label: 'Dispatch QA', tag: 'on demand', detail: 'The QA agent gets only its listed tools.' },
  { id: 'verdict', label: 'Write the verdict', detail: 'write_verdict validates approve or reject before it writes.' },
  { id: 'done', label: 'Finish', detail: 'The turn ends and the verdict file is the only change.' },
];

const FLOW_EDGES = [
  { from: 'start', to: 'match' },
  { from: 'match', to: 'dispatch', label: 'if a skill matches' },
  { from: 'dispatch', to: 'verdict' },
];

const FLOW_TOGGLES = [
  { id: 'prompt', label: 'The prompt', choices: [{ value: 'match', label: 'Matches the skill' }, { value: 'miss', label: 'Misses the skill' }] },
  { id: 'policy', label: 'Marketplace policy', choices: [{ value: 'list', label: 'Explicit list' }, { value: 'empty', label: 'Empty list []' }], initial: 'list' },
];

/** Pure: the toggles' values in; the sentence and each node's word and tone out. */
function flowOutcome(values) {
  const matched = values.prompt === 'match';
  const listed = values.policy === 'list';
  if (!matched) {
    return { text: 'No skill matches, so only the eager rules apply.', nodes: { match: { tone: 'refused', tag: 'not matched' }, dispatch: { tone: 'caution', tag: 'skipped' } } };
  }
  return {
    text: listed ? 'qa-review loads and the QA agent runs.' : 'The marketplace is empty, so qa-review never installs.',
    nodes: { match: { tone: 'allowed', tag: 'matched' }, dispatch: listed ? { tone: 'allowed', tag: 'allowed' } : { tone: 'refused', tag: 'refused' } },
  };
}

/** The stepper with every feature on, and a line that shows what its onChange last reported. */
function FlowFixture() {
  const [last, setLast] = useState('none');
  return (
    <>
      <p>Walk the flow, or change what happens.</p>
      <FlowStepper
        title={FLOW_TITLE}
        nodes={FLOW_NODES}
        edges={FLOW_EDGES}
        order={['start', 'match', 'dispatch', 'verdict', 'done']}
        toggles={FLOW_TOGGLES}
        outcome={flowOutcome}
        onChange={(snapshot) => setLast(`${snapshot.selected ?? 'nothing'} | ${snapshot.values.prompt} | ${snapshot.values.policy}`)}
      />
      <p>
        Last change: <output data-testid="change">{last}</output>
      </p>
    </>
  );
}

const FIXTURES = {
  sim: SimFixture,
  unbound: () => <SimFrame title="Unbound fixture"><Counter /></SimFrame>,
  manual: Manual,
  bench: BenchFixture,
  figure: FigureFixture,
  flow: FlowFixture,
};

const name = new URL(location.href).searchParams.get('fixture') ?? 'sim';
const Fixture = FIXTURES[name];
if (!Fixture) throw new Error(`No kit fixture named ${name}`);
if (name === 'manual') seedManualFixture();
createRoot(document.getElementById('qa-root')).render(<Fixture />);
