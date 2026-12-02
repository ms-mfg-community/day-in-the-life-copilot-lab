import { defineConfig } from 'vitest/config';

// Not a test and not collected by the root vitest.config.ts. tests/workflows/gh-aw-pin-gate.test.ts runs this
// config in a child Vitest process: the four real gh-aw compile suites, with `gh` replaced by the stand-in
// in gh-aw-stand-in.setup.ts.
export default defineConfig({
  test: {
    include: [
      'tests/workflows/all-workflows-compile.test.ts',
      'tests/workflows/weekly-audit-compiles.test.ts',
      'tests/workflows/weekly-audit-dry-run.test.ts',
      'tests/workflows/weekly-audit-schema.test.ts',
    ],
    setupFiles: ['tests/workflows/helpers/gh-aw-stand-in.setup.ts'],
    testTimeout: 30000,
    hookTimeout: 30000,
  },
});
