import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { openStep } from './studio-sim.mjs';

/** Drive the built app with a slow, failed or stalled response to its actual startup GET. */
export async function checkStartupTree(context, base, outcome) {
  const settled = [];
  const stalled = outcome === 'stalled';
  const failed = outcome === 'failed';
  context.on(failed ? 'requestfailed' : 'requestfinished', (request) => {
    if (new URL(request.url()).pathname === '/api/sandbox/tree') settled.push(request.method());
  });

  let release;
  const held = new Promise((resolve) => { release = resolve; });
  await context.route('**/api/sandbox/tree', async (route) => {
    await route.request().frame().page().locator('.manual h1').waitFor();
    await (stalled ? held : delay(250));
    if (failed || stalled) await route.abort('connectionreset');
    else await route.continue();
  });

  const open = () => openStep(context, base, { lab: 22, stepIdx: 0, timeout: 5_000 });
  try {
    if (stalled) {
      await assert.rejects(open, /rendered, but the studio did not finish reading its sandbox tree/);
    } else {
      await open();
      assert.deepEqual(settled, ['GET'], `openStep must wait for a ${outcome} startup read`);
    }
  } finally {
    release();
    await context.unrouteAll({ behavior: 'wait' });
  }
}
