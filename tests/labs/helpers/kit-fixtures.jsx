// The simulation kit's test page, served by tests/labs/helpers/kit-app-browser.ts as a virtual entry inside
// lab-studio/client, so that react, zustand and the kit resolve to the app's own copies. Pick a fixture with
// ?fixture=sim|flow|figure|bench. Nothing here is shipped: no lab uses the kit yet, so this is where its
// components are mounted for a real browser. Fixtures hold only what a test needs to drive; the components'
// behaviour is the kit's own.
import { createRoot } from 'react-dom/client';
import { useState } from 'react';
import { BenchDrawer, Drawer, Figure, SimFrame, TRACK5_FIGURES, useSim } from '/src/labs/kit/index.ts';
import { Cmd, FileCard } from '/src/labs/content.tsx';
import { SimDoneCard, VerifyCard } from '/src/components/Manual.tsx';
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

const FIXTURES = {
  sim: SimFixture,
  bench: BenchFixture,
  figure: FigureFixture,
};

const name = new URL(location.href).searchParams.get('fixture') ?? 'sim';
const Fixture = FIXTURES[name];
if (!Fixture) throw new Error(`No kit fixture named ${name}`);
createRoot(document.getElementById('qa-root')).render(<Fixture />);
