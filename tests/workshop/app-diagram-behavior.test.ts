import { describe, it } from 'vitest';

// The repository's Vitest include is tests/**/*.test.ts. Keep the requested application
// specs beside the applications and register them with the existing gate through this entry.
//
// The specs drive a real browser through Playwright, which the repository does not install: the SPA's browser checks use whichever
// one the machine already has (scripts/spa/lib/playwright.mjs). Where there is none, as on the CI runners, the specs are skipped and
// not failed, the way the tests that need `jq` or `tmux` are. `npm run test:diagrams` runs the browser checks wherever one is found.
const launcher = new URL('../../scripts/spa/lib/playwright.mjs', import.meta.url).href;
const { playwrightCandidates } = (await import(/* @vite-ignore */ launcher)) as { playwrightCandidates: () => string[] };

if (playwrightCandidates().length > 0) {
  await import('../../workshop/spa/src/app/diagram-runtime.spec');
} else {
  describe.skip('shared diagram application lifecycle (no Playwright found: set SPA_QA_PLAYWRIGHT_MODULE)', () => {
    it('drives the shared diagram runtime in a real browser', () => undefined);
  });
}
