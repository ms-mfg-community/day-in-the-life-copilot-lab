import { mkdtemp, rm } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createServer } from 'vite';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const CLIENT = join(ROOT, 'lab-studio/client');
const forward = (path: string): string => path.replace(/\\/g, '/');

/**
 * An isolated test page, not a copy of either application's implementation. Vite loads the
 * real components, descriptions, styles and diagram renderer. No SDK/server session is started.
 * The existing browser launcher supplies Playwright; this adds no dependency to either app.
 */
export async function diagramAppBrowser() {
  const launcherPath = join(ROOT, 'scripts/spa/lib/playwright.mjs');
  const { launchBrowser } = await import(pathToFileURL(launcherPath).href);
  const cacheDir = await mkdtemp(join(tmpdir(), 'diagram-app-test-'));
  const virtualEntry = forward(join(CLIENT, '__qa_diagrams__.js'));
  const descriptions = JSON.parse(readFileSync(join(ROOT, 'workshop/spa/content/diagrams.json'), 'utf8'));
  const deck = JSON.parse(readFileSync(join(ROOT, 'workshop/spa/content/deck.json'), 'utf8'));
  const sources: Record<string, string> = {};
  for (const spec of descriptions.diagrams) {
    const segment = deck.segments.find((candidate: { id: string }) => candidate.id === spec.segment);
    const source = readFileSync(join(ROOT, segment.slideSource), 'utf8').replace(/\r\n/g, '\n');
    const blocks = [...source.matchAll(/^```[^\n]*\n([\s\S]*?)^```/gm)].map((match) => match[1] ?? '');
    const block = blocks.find((candidate) => candidate.includes(spec.match));
    if (!block) throw new Error(`No source block for ${spec.id}`);
    sources[spec.id] = block;
  }
  const profile = readFileSync(join(ROOT, 'workshop/slides/10-module-1.md'), 'utf8').replace(/\r\n/g, '\n');
  const tree = [...profile.matchAll(/^```[^\n]*\n([\s\S]*?)^```/gm)]
    .map((match) => match[1] ?? '')
    .find((block) => /├──|└──/.test(block) && !/[┌┐]/.test(block));
  if (!tree) throw new Error('No project profile tree in the M1 source');

  const host = `
    import { createRoot } from 'react-dom/client';
    import { lab25 } from '/src/labs/lab25.tsx';
    import { lab27 } from '/src/labs/lab27.tsx';
    import '/src/styles.css';
    import '/@fs/${forward(join(ROOT, 'workshop/spa/src/content/diagram-kit.css'))}';
    import { renderDiagrams, redraw } from '/@fs/${forward(join(ROOT, 'workshop/spa/src/content/diagrams.ts'))}';
    import { bindFigure } from '/@fs/${forward(join(ROOT, 'workshop/spa/src/content/diagram-runtime.mjs'))}';
    import { renderTree, parseTree } from '/@fs/${forward(join(ROOT, 'workshop/spa/src/content/diagram-kit.mjs'))}';
    const root = document.getElementById('qa-root');
    const specs = ${JSON.stringify(descriptions.diagrams)};
    const sources = ${JSON.stringify(sources)};
    let dispose = () => {};
    window.qa = {
      specs, renderDiagrams, redraw, bindFigure, renderTree, parseTree,
      tree: ${JSON.stringify(tree)},
      dispose: () => dispose(),
      mountShared(id) {
        dispose();
        const spec = specs.find(candidate => candidate.id === id);
        const pre = document.createElement('pre');
        const code = document.createElement('code');
        code.textContent = sources[id];
        pre.append(code);
        root.replaceChildren(pre);
        dispose = renderDiagrams(document, root, spec.segment);
      }
    };
    const lab = new URL(location.href).searchParams.get('lab');
    if (lab) {
      const step = lab === 'span'
        ? lab25.steps.find(step => step.key === 'lab25/telemetry')
        : lab27.steps.find(step => step.key === 'lab27/graders');
      createRoot(root).render(step.body);
    }
  `;
  const server = await createServer({
    configFile: false,
    root: CLIENT,
    cacheDir,
    logLevel: 'error',
    esbuild: { jsx: 'automatic' },
    optimizeDeps: { include: ['react', 'react-dom/client', 'react/jsx-runtime', 'zustand'] },
    server: { host: '127.0.0.1', port: 0, hmr: false, watch: null, fs: { allow: [ROOT] } },
    plugins: [{
      name: 'diagram-test-page',
      resolveId(id) {
        if (id === '/__qa_diagrams__.js') return virtualEntry;
      },
      load(id) {
        if (id === virtualEntry) return host;
      },
      configureServer(vite) {
        vite.middlewares.use((request, response, next) => {
          if (request.url?.split('?')[0] !== '/__qa_diagrams__') return next();
          response.setHeader('content-type', 'text/html; charset=utf-8');
          response.end('<!doctype html><html lang="en"><title>Diagram component test</title><body><div class="app"><aside class="rail"></aside><main class="manual"><div class="manual-inner" id="qa-root"></div></main><aside class="bench"></aside></div><script type="module" src="/__qa_diagrams__.js"></script></body></html>');
        });
      },
    }],
  });
  let browser: Awaited<ReturnType<typeof launchBrowser>>['browser'];
  try {
    await server.listen();
    browser = (await launchBrowser()).browser;
    const address = server.httpServer?.address();
    if (!address || typeof address === 'string') throw new Error('Vite did not open a TCP port');
    return {
      browser,
      base: `http://127.0.0.1:${address.port}/__qa_diagrams__`,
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
