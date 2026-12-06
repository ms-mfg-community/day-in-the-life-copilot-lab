import { mkdtemp, rm } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createServer, type Plugin } from 'vite';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const CLIENT = join(ROOT, 'lab-studio/client');
const forward = (path: string): string => path.replace(/\\/g, '/');

/** The app's own layout, so a kit component is judged in the columns it will sit in. */
const PAGE =
  '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
  '<title>Simulation kit test page</title></head><body><div class="app"><aside class="rail"></aside><main class="manual">' +
  '<div class="manual-inner" id="qa-root"></div></main><aside class="bench"></aside></div>' +
  '<script type="module" src="/__qa_kit__.jsx"></script></body></html>';

/** Serves the fixtures as a virtual entry module and the host page at /__qa_kit__. */
function kitTestPagePlugin(virtualEntry: string, fixtures: string): Plugin {
  return {
    name: 'kit-test-page',
    resolveId(id) {
      if (id === '/__qa_kit__.jsx') return virtualEntry;
    },
    load(id) {
      if (id === virtualEntry) return fixtures;
    },
    configureServer(vite) {
      vite.middlewares.use((request, response, next) => {
        if (request.url?.split('?')[0] !== '/__qa_kit__') return next();
        response.setHeader('content-type', 'text/html; charset=utf-8');
        response.end(PAGE);
      });
    },
  };
}

/**
 * An isolated test page for the simulation kit (lab-studio/client/src/labs/kit), in the pattern of
 * tests/workshop/helpers/diagram-app-browser.ts, which this copies rather than imports or edits. Vite loads the
 * real kit components, their stylesheet and the studio's own stylesheet, and mounts the fixtures in
 * tests/labs/helpers/kit-fixtures.jsx as a virtual entry inside lab-studio/client so react and zustand resolve
 * to the app's copies. No studio server or Copilot session is started. The repository's existing browser
 * launcher supplies Playwright; this adds no dependency.
 */
export async function kitAppBrowser() {
  const launcherPath = join(ROOT, 'scripts/spa/lib/playwright.mjs');
  const { launchBrowser } = await import(pathToFileURL(launcherPath).href);
  const cacheDir = await mkdtemp(join(process.env.LAB_STUDIO_QA_SCRATCH ?? tmpdir(), 'kit-app-test-'));
  const virtualEntry = forward(join(CLIENT, '__qa_kit__.jsx'));
  const fixtures = readFileSync(join(ROOT, 'tests/labs/helpers/kit-fixtures.jsx'), 'utf8');
  const server = await createServer({
    configFile: false,
    root: CLIENT,
    cacheDir,
    logLevel: 'error',
    esbuild: { jsx: 'automatic' },
    optimizeDeps: { include: ['react', 'react-dom/client', 'react/jsx-runtime', 'zustand'] },
    server: { host: '127.0.0.1', port: 0, hmr: false, watch: null, fs: { allow: [ROOT] } },
    plugins: [kitTestPagePlugin(virtualEntry, fixtures)],
  });
  let browser: Awaited<ReturnType<typeof launchBrowser>>['browser'];
  try {
    await server.listen();
    browser = (await launchBrowser()).browser;
    const address = server.httpServer?.address();
    if (!address || typeof address === 'string') throw new Error('Vite did not open a TCP port');
    return {
      browser,
      base: `http://127.0.0.1:${address.port}/__qa_kit__`,
      async close() {
        await browser.close();
        await server.close();
        await rm(cacheDir, { recursive: true, force: true });
      },
    };
  } catch (error) {
    await browser?.close();
    await server.close();
    await rm(cacheDir, { recursive: true, force: true });
    throw error;
  }
}
