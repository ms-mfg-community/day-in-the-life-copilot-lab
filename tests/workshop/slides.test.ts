import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve, relative, isAbsolute } from 'node:path';
import { pathToFileURL } from 'node:url';
import { execFileSync, spawnSync } from 'node:child_process';
import yaml from 'js-yaml';
import {
  loadSlideSources,
  readWorkshopTitle,
  renderSlideBody,
  stripFrontmatter,
} from '../../scripts/workshop/build-slides.mjs';

/**
 * Phase 2 — Slide framework outcome tests.
 *
 * These tests are deliberately OUTCOME-BASED, not structural. Per
 * `.orchestrator/plan.md` Phase 2 finding #4, we do NOT assert per-module
 * file existence parity — that would couple the slide layout to the test
 * and force lock-step edits in Phase 3. Instead we assert:
 *
 *   1. `make slides` builds `workshop/dist/index.html` successfully from
 *      a clean dist.
 *   2. The built HTML has `<html lang="...">` set (a11y smoke).
 *   3. Every `<img>` in the built HTML carries an `alt` attribute
 *      (a11y smoke).
 *   4. Every internal `<a href>` / `<link href>` / `<script src>` /
 *      `<img src>` in the built HTML resolves on disk — either inside
 *      `workshop/dist/` or at the repo root.
 *   5. Every file-path token referenced inside a code span in the slide
 *      source resolves on disk (so a live demo command like
 *      `cat labs/lab14.md` can't rot silently).
 *   6. Every `labNN` anchor-lab reference in the slide source resolves
 *      to a real lab id in `docs/_meta/registry.yaml`.
 *   7. A Windows checkout (`core.autocrlf=true` gives every slide file CRLF
 *      line endings) builds the same deck as an LF checkout: frontmatter is
 *      stripped, `---` splits screens, and importing the build script does
 *      not run a build.
 *   8. Every diagram of the Teaching SPA is drawn as an interactive
 *      `<figure class="diagram">`, and no box of text (`┌───`) is left.
 *   9. No slide shows more words than the density gate allows (90), but a
 *      reference slide that declares itself exempt; what a slide leaves out
 *      is in its speaker notes (`data-notes`), not in an `<aside>`, which the
 *      gate would count.
 *
 * Deeper a11y (contrast, keyboard nav) is Phase 5 per plan.md.
 */

const REPO_ROOT = resolve(__dirname, '..', '..');
const SLIDES_DIR = join(REPO_ROOT, 'workshop', 'slides');
const DIST_DIR = join(REPO_ROOT, 'workshop', 'dist');
const BUILT_INDEX = join(DIST_DIR, 'index.html');
const BUILD_SCRIPT = join(REPO_ROOT, 'scripts', 'workshop', 'build-slides.mjs');
const REGISTRY_PATH = join(REPO_ROOT, 'docs', '_meta', 'registry.yaml');

function readAllSlideSource(): string {
  if (!existsSync(SLIDES_DIR)) return '';
  const files = readdirSync(SLIDES_DIR)
    .filter((f) => f.endsWith('.md'))
    .sort();
  return files
    .map((f) => readFileSync(join(SLIDES_DIR, f), 'utf8'))
    .join('\n\n');
}

function loadRegistryLabIds(): Set<string> {
  const raw = readFileSync(REGISTRY_PATH, 'utf8');
  const doc = yaml.load(raw) as { labs?: Record<string, unknown> };
  return new Set(Object.keys(doc.labs ?? {}));
}

describe('workshop slides — build pipeline', () => {
  beforeAll(() => {
    // Build from a clean dist so we prove the target is reproducible.
    // `rm -rf … && make slides` needed a POSIX shell and GNU make, which the
    // suite does not otherwise require; the `slides` target is only an echo
    // plus this exact node invocation.
    rmSync(join(REPO_ROOT, 'workshop', 'dist'), { recursive: true, force: true });
    execFileSync(process.execPath, ['scripts/workshop/build-slides.mjs'], {
      cwd: REPO_ROOT,
      stdio: 'pipe',
    });
  }, 180_000);

  it('produces workshop/dist/index.html', () => {
    expect(existsSync(BUILT_INDEX)).toBe(true);
    expect(statSync(BUILT_INDEX).size).toBeGreaterThan(0);
  });

  it('does not render a slide file’s YAML frontmatter as slide text', () => {
    // On a CRLF checkout the frontmatter used to survive as a paragraph at the top of each module.
    const html = readFileSync(BUILT_INDEX, 'utf8');

    expect(html).not.toContain('anchor_labs:');
    expect(html).not.toContain('module: M6b');
    expect(html).not.toMatch(/\bmodule: M\d/);
  });

  it('splits the M6b slide file into its five screens', () => {
    // The advanced problem, the comparison of Vally, AgentEvals and OTel, the pipeline and tier boundary, the four rules and the takeaway.
    const html = readFileSync(BUILT_INDEX, 'utf8');

    const screens = html.match(/<section\b[^>]*data-source="65-module-6b-agent-evals-vally\.md"/g) ?? [];

    expect(screens).toHaveLength(5);
  });

  it('sets <html lang="..."> for a11y', () => {
    const html = readFileSync(BUILT_INDEX, 'utf8');
    expect(html).toMatch(/<html[^>]*\blang=(["'])[a-zA-Z][a-zA-Z0-9-]*\1/);
  });

  it('gives every <img> an alt attribute', () => {
    const html = readFileSync(BUILT_INDEX, 'utf8');
    const imgs = html.match(/<img\b[^>]*>/gi) ?? [];
    for (const tag of imgs) {
      expect(
        /\balt\s*=/.test(tag),
        `<img> without alt: ${tag}`,
      ).toBe(true);
    }
  });

  it('draws every diagram of the Teaching SPA as an interactive figure', () => {
    const html = readFileSync(BUILT_INDEX, 'utf8');
    const described = JSON.parse(readFileSync(join(REPO_ROOT, 'workshop', 'spa', 'content', 'diagrams.json'), 'utf8')).diagrams as unknown[];

    const figures = html.match(/<figure class="diagram"/g) ?? [];

    expect(described.length).toBeGreaterThan(0);
    expect(figures).toHaveLength(described.length);
  });

  it('leaves no raw box of text: no ┌─── drawing and no box-drawing or branch character anywhere', () => {
    const html = readFileSync(BUILT_INDEX, 'utf8');

    expect(html).not.toContain('┌───');
    expect(html.match(/[┌┐└┘├┤┬┴┼│─▲▼▶◀]/g) ?? []).toEqual([]);
  });

  it('shows no slide with more words than the density gate allows, but those it declares exempt with a reason', () => {
    const html = readFileSync(BUILT_INDEX, 'utf8');
    // What the gate counts: every text node of a section, but a script's, a style's and an svg's, entities read as characters.
    const words = (markup: string): number =>
      (
        markup
          .replace(/<(?:script|style|svg|noscript)\b[\s\S]*?<\/(?:script|style|svg|noscript)>/g, ' ')
          .replace(/<[^>]*>/g, ' ')
          .replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>')
          .replace(/&quot;/g, '"')
          .replace(/&#39;/g, "'")
          .replace(/&amp;/g, '&')
          .match(/[A-Za-z0-9][A-Za-z0-9\-\u2019'.]*/g) ?? []
      ).length;
    const sections = [...html.matchAll(/<section\b([^>]*)>([\s\S]*?)<\/section>/g)].map((match) => ({
      reason: match[1].match(/data-density-exempt="([^"]*)"/)?.[1] ?? '',
      source: match[1].match(/data-source="([^"]*)"/)?.[1] ?? '',
      slide: match[1].match(/data-slide="(\d+)"/)?.[1] ?? '',
      words: words(match[2]),
    }));

    const over = sections.filter((section) => section.reason === '' && section.words > 90).map((section) => `slide ${section.slide} of ${section.source}: ${section.words} words`);

    expect(sections.length).toBeGreaterThan(50);
    expect(over).toEqual([]);
    expect(sections.filter((section) => section.reason !== '').every((section) => section.words > 90)).toBe(true);
  });

  it('hands the presenter, in the notes Reveal shows in its speaker view, what a slide leaves out', () => {
    const html = readFileSync(BUILT_INDEX, 'utf8');
    const takeaway = [...html.matchAll(/<section\b([^>]*)>([\s\S]*?)<\/section>/g)].find((match) => match[2].includes('One surface, one job.'));

    expect(takeaway, 'the takeaway of M1 is not in the deck').toBeDefined();
    expect(takeaway?.[2]).not.toContain('Compose the five surfaces deliberately');
    expect(takeaway?.[1]).toMatch(/data-notes="[^"]*Compose the five surfaces deliberately/);
  });

  it('keeps the speaker notes out of the text of the slide: an aside would count as visible words', () => {
    const html = readFileSync(BUILT_INDEX, 'utf8');

    expect(html).not.toContain('<aside');
  });

  it('resolves every internal href/src to a file on disk', () => {
    const html = readFileSync(BUILT_INDEX, 'utf8');
    const refs: string[] = [];
    const attrRe = /\b(?:href|src)\s*=\s*(["'])([^"']+)\1/gi;
    let m: RegExpExecArray | null;
    while ((m = attrRe.exec(html)) !== null) {
      refs.push(m[2]);
    }

    const unresolved: string[] = [];
    for (const ref of refs) {
      if (
        ref.startsWith('http://') ||
        ref.startsWith('https://') ||
        ref.startsWith('//') ||
        ref.startsWith('data:') ||
        ref.startsWith('mailto:') ||
        ref.startsWith('#') ||
        ref === ''
      ) {
        continue;
      }
      // Strip query + fragment.
      const cleaned = ref.split('#')[0].split('?')[0];
      if (cleaned === '') continue;
      const candidates = isAbsolute(cleaned)
        ? [join(REPO_ROOT, cleaned.replace(/^\/+/, ''))]
        : [join(DIST_DIR, cleaned), join(REPO_ROOT, cleaned)];
      const ok = candidates.some((p) => existsSync(p));
      if (!ok) unresolved.push(ref);
    }
    expect(unresolved, `unresolved internal refs: ${unresolved.join(', ')}`).toEqual([]);
  });
});

describe('workshop slides — a CRLF checkout builds the same deck as an LF one', () => {
  // core.autocrlf=true gives a Windows checkout CRLF in every slide file. The build used to look for LF only, so the
  // frontmatter stayed in the deck and a file's `---` lines never split it into screens.
  const FRONTMATTER = '---\nmodule: M9\ntitle: "Frontmatter title"\nanchor_labs: ["lab27"]\n---\n';
  const SCREENS = ['# One\n\nfirst screen', '## Two\n\n- a\n- b', '## Three\n\n```bash\necho hi\n```'];
  const BODY = SCREENS.join('\n\n---\n\n') + '\n';
  const crlf = (text: string): string => text.replace(/\n/g, '\r\n');

  const directories: string[] = [];
  afterAll(() => {
    for (const directory of directories) rmSync(directory, { recursive: true, force: true });
  });
  /** A temporary directory holding `files`, written byte for byte. */
  const directoryWith = (files: Record<string, string>): string => {
    const directory = mkdtempSync(join(tmpdir(), 'slides-eol-'));
    directories.push(directory);
    for (const [name, text] of Object.entries(files)) writeFileSync(join(directory, name), text);
    return directory;
  };

  it('strips the frontmatter of an LF file', () => {
    expect(stripFrontmatter(FRONTMATTER + BODY)).toBe(BODY);
  });

  it('strips the frontmatter of a CRLF file exactly as it does an LF file', () => {
    expect(stripFrontmatter(crlf(FRONTMATTER + BODY))).toBe(stripFrontmatter(FRONTMATTER + BODY));
  });

  it.each([
    ['text with no frontmatter', BODY],
    ['frontmatter that is never closed', '---\nmodule: M9\n\n# One\n'],
  ])('leaves %s as it is, whatever its line endings', (_what, text) => {
    expect(stripFrontmatter(text)).toBe(text);
    expect(stripFrontmatter(crlf(text))).toBe(text);
  });

  it('splits a CRLF slide file into the same screens as the LF file, frontmatter removed', () => {
    const lf = loadSlideSources(directoryWith({ '10-a.md': FRONTMATTER + BODY, '20-b.md': BODY }));
    const withCrlf = loadSlideSources(directoryWith({ '10-a.md': crlf(FRONTMATTER + BODY), '20-b.md': crlf(BODY) }));

    expect(withCrlf).toEqual(lf);
    expect(lf.map((slide: { body: string }) => slide.body)).toEqual([...SCREENS, ...SCREENS]);
    expect(lf.map((slide: { source: string }) => slide.source)).toEqual(['10-a.md', '10-a.md', '10-a.md', '20-b.md', '20-b.md', '20-b.md']);
    for (const slide of withCrlf) expect(slide.body).not.toMatch(/\r|module:/);
  });

  it('reads the workshop title from CRLF frontmatter as it does from LF frontmatter', () => {
    const curriculum = '---\ntitle: "Frontmatter title"\n---\n\n# Curriculum\n';
    const lf = join(directoryWith({ 'curriculum.md': curriculum }), 'curriculum.md');
    const withCrlf = join(directoryWith({ 'curriculum.md': crlf(curriculum) }), 'curriculum.md');

    expect(readWorkshopTitle(lf)).toBe('Frontmatter title');
    expect(readWorkshopTitle(withCrlf)).toBe('Frontmatter title');
  });

  it('renders a CRLF slide body exactly as it does an LF one', async () => {
    // A stand-in for Shiki: the point is which lines reach the highlighter, not how it colors them.
    const highlighter = { codeToHtml: (code: string) => `<pre>${code}</pre>` };
    const body = `${SCREENS[2]}\n\n- first\n- second\n\n> quoted\n\nplain text\n`;

    const rendered = await renderSlideBody(highlighter, crlf(body));

    expect(rendered).toBe(await renderSlideBody(highlighter, body));
    expect(rendered).toContain('<h2>Three</h2>');
    expect(rendered).toContain('<pre data-lang="bash">echo hi</pre>');
    expect(rendered).toContain('<li>first</li>');
  });

  it('builds nothing when another module imports the build script', () => {
    const run = spawnSync(
      process.execPath,
      ['--input-type=module', '-e', `await import(${JSON.stringify(pathToFileURL(BUILD_SCRIPT).href)}); console.log('imported');`],
      { encoding: 'utf8', cwd: tmpdir(), timeout: 60_000 },
    );

    expect(run.status, run.stderr).toBe(0);
    expect(run.stdout.trim()).toBe('imported');
  });

  it.each([
    ['directly', false],
    ['through a symlink to its folder', true],
  ])('still runs when node starts it %s', (_how, viaLink) => {
    // The script is copied into a folder with no slides beside it. A run that reaches main() stops at "no slide source
    // directory" and exits 1; one that wrongly decides it was only imported exits 0 in silence. Started through a link,
    // argv[1] keeps the link's path while import.meta.url carries the real one, so the two are compared by real path.
    const root = directoryWith({});
    const folder = join(root, 'scripts', 'workshop');
    mkdirSync(folder, { recursive: true });
    copyFileSync(BUILD_SCRIPT, join(folder, 'build-slides.mjs'));
    const entry = viaLink ? join(root, 'link', 'build-slides.mjs') : join(folder, 'build-slides.mjs');
    if (viaLink) symlinkSync(folder, join(root, 'link'), 'junction');

    const run = spawnSync(process.execPath, [entry], { encoding: 'utf8', cwd: root, timeout: 60_000 });

    expect(run.status).toBe(1);
    expect(run.stderr).toMatch(/no slide source directory/);
  });

  it('writes identical five-screen M6b decks from LF directly and CRLF through a junction', () => {
    const source = readFileSync(join(SLIDES_DIR, '65-module-6b-agent-evals-vally.md'), 'utf8').replace(/\r\n/g, '\n');
    const curriculum = '---\ntitle: "Evaluation & AIC"\n---\n\n# Workshop\n';
    const decks: string[] = [];

    for (const windowsCheckout of [false, true]) {
      const root = directoryWith({});
      const folder = join(root, 'scripts', 'workshop');
      const slides = join(root, 'workshop', 'slides');
      mkdirSync(folder, { recursive: true });
      mkdirSync(slides, { recursive: true });
      copyFileSync(BUILD_SCRIPT, join(folder, 'build-slides.mjs'));
      writeFileSync(join(slides, '65-module-6b-agent-evals-vally.md'), windowsCheckout ? crlf(source) : source);
      writeFileSync(join(root, 'workshop', 'curriculum.md'), windowsCheckout ? crlf(curriculum) : curriculum);
      const entry = windowsCheckout ? join(root, 'link', 'build-slides.mjs') : join(folder, 'build-slides.mjs');
      if (windowsCheckout) symlinkSync(folder, join(root, 'link'), 'junction');

      const run = spawnSync(process.execPath, [entry], { encoding: 'utf8', cwd: root, timeout: 60_000 });

      expect(run.status, run.stderr).toBe(0);
      const html = readFileSync(join(root, 'workshop', 'dist', 'index.html'), 'utf8');
      expect(html.match(/<section\b[^>]*data-source="65-module-6b-agent-evals-vally\.md"/g)).toHaveLength(5);
      expect(html).toContain('<title>Evaluation &amp; AIC</title>');
      expect(html).not.toMatch(/anchor_labs:|module: M6b|\r/);
      decks.push(html);
    }
    expect(decks[1]).toBe(decks[0]);
  });
});

describe('workshop slides — source cross-references', () => {
  it('references only file paths that exist on disk', () => {
    const src = readAllSlideSource();
    expect(src.length, 'no slide source found under workshop/slides/').toBeGreaterThan(0);

    // Extract code-span tokens (`...`) that look like repo-relative paths.
    // We intentionally only check tokens ending in a file extension we
    // care about for live demos / hand-off artifacts.
    const pathRe = /`([A-Za-z0-9_./-]+\.(?:md|ts|js|sh|ps1|ya?ml|json|cs|csproj))`/g;
    const tokens = new Set<string>();
    let m: RegExpExecArray | null;
    while ((m = pathRe.exec(src)) !== null) {
      tokens.add(m[1]);
    }

    const missing: string[] = [];
    for (const token of tokens) {
      // Ignore bare filenames with no directory component (e.g., AGENTS.md
      // mentioned generically) — those aren't path references.
      if (!token.includes('/')) continue;
      const p = join(REPO_ROOT, token);
      if (!existsSync(p)) missing.push(token);
    }
    expect(missing, `slide source references missing paths: ${missing.join(', ')}`).toEqual([]);
  });

  it('every labNN reference resolves to a registry lab id', () => {
    const src = readAllSlideSource();
    const labIds = loadRegistryLabIds();
    const refs = new Set<string>();
    const labRe = /\blab\d{2}\b/g;
    let m: RegExpExecArray | null;
    while ((m = labRe.exec(src)) !== null) {
      refs.add(m[0]);
    }
    const unknown = [...refs].filter((r) => !labIds.has(r));
    expect(unknown, `slide source references unknown lab ids: ${unknown.join(', ')}`).toEqual([]);
  });

  it('passes a file to --additional-mcp-config with an @ prefix, because the flag reads a bare path as a JSON string', () => {
    // The flag takes a JSON string or @path. A demo that names a file must say `@`; a JSON string, an `@path` and a flag that is only
    // named in a sentence are all left alone.
    const bare = readAllSlideSource()
      .replace(/\r\n/g, '\n')
      .split('\n')
      .flatMap((line, index) => [...line.matchAll(/--additional-mcp-config\s+([^\s'"{@`\\][^\s`]*)/g)].map((m) => `line ${index + 1}: ${m[1]}`));

    expect(bare, `a file path without the @ prefix:\n${bare.join('\n')}`).toEqual([]);
  });
});

describe('workshop slides — claims about the shipped .github surface stay true', () => {
  const SCRIPTS_DIR = join(REPO_ROOT, 'workshop', 'speaker-scripts');
  const read = (rel: string): string => readFileSync(join(REPO_ROOT, rel), 'utf8').replace(/\r\n/g, '\n');
  const m1Slide = (): string => read('workshop/slides/10-module-1.md');
  const m1Script = (): string => read('workshop/speaker-scripts/module-01-extensibility-architecture.md');
  const m4Slide = (): string => read('workshop/slides/40-module-4.md');

  /** Repo-relative paths that `ls`, `head`, `cat` or `tail` name at the start of a line in `dir`'s Markdown files. */
  function demoPathsThatDoNotExist(dir: string): string[] {
    const missing: string[] = [];
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.md'))) {
      readFileSync(join(dir, file), 'utf8')
        .replace(/\r\n/g, '\n')
        .split('\n')
        .forEach((line, i) => {
          const m = line.match(/^\s*(?:ls|head|cat|tail)\s+(.+?)\s*(?:[|#].*)?$/);
          if (!m) return;
          for (const arg of m[1].split(/\s+/)) {
            if (!arg.includes('/') || /^-|[<>$*~]/.test(arg)) continue;
            // `.git/` is the repository's own metadata: a demo can create files there (for example a
            // pre-commit hook), so a path under it is not a tracked file this check can resolve.
            if (arg.startsWith('.git/')) continue;
            if (!existsSync(join(REPO_ROOT, arg))) missing.push(`${file}:${i + 1} ${arg}`);
          }
        });
    }
    return missing;
  }

  it('every path a slide demo passes to ls/head/cat exists on disk', () => {
    expect(demoPathsThatDoNotExist(SLIDES_DIR)).toEqual([]);
  });

  it('every path a speaker-script demo passes to ls/head/cat exists on disk', () => {
    expect(demoPathsThatDoNotExist(SCRIPTS_DIR)).toEqual([]);
  });

  it('M1 teaches command skills, not a .github/prompts directory that was migrated to skills', () => {
    for (const [name, text] of [['slide', m1Slide()], ['speaker script', m1Script()]] as const) {
      expect(text, `M1 ${name} still names .github/prompts`).not.toContain('.github/prompts');
      expect(text, `M1 ${name} still names prompts/*.prompt.md`).not.toContain('prompts/*.prompt.md');
    }
    expect(m1Slide()).toContain('disable-model-invocation: true');
    expect(m1Slide()).toContain('.github/skills/<name>/SKILL.md');
    expect(m1Slide()).toMatch(/command skills?/i);
  });

  it('M1 live demo lists the surfaces that exist: agents, skills, instructions and hooks', () => {
    expect(m1Slide()).toContain('ls .github/agents .github/skills .github/instructions .github/hooks');
  });

  it('M1 says a skill can be run as /skill-name — it does not say "you do not invoke them"', () => {
    expect(m1Slide()).not.toMatch(/you do not invoke them/i);
    expect(m1Slide()).toMatch(/\/skill-name/);
  });

  it('M1 says instruction files are combined with no precedence — not that a narrower applyTo overrides a broader one', () => {
    expect(m1Slide()).not.toMatch(/narrower\s+`?applyTo`?\s+overrides\s+broader/i);
    expect(m1Slide()).toMatch(/no precedence/i);
  });

  it('M1 hooks bullet names only events that .github/hooks/default.json configures', () => {
    const bullet = m1Slide().split('\n').filter((line) => line.startsWith('- **Hooks**')).join('\n');
    const named = [...bullet.matchAll(/`([A-Za-z]+)`/g)].map((m) => m[1]);
    const configured = Object.keys(JSON.parse(read('.github/hooks/default.json')).hooks);
    expect(named.length, 'M1 hooks bullet names no events').toBeGreaterThan(0);
    expect(named.filter((event) => !configured.includes(event))).toEqual([]);
  });

  it('M4 does not call weekly-content-audit the only gh-aw workflow, and its count matches the workflows on disk', () => {
    const onDisk = readdirSync(join(REPO_ROOT, '.github', 'workflows')).filter((f) => f.endsWith('.md'));
    expect(onDisk.length, 'the claim would be vacuous with fewer than two workflows').toBeGreaterThan(1);
    expect(m4Slide()).not.toMatch(/only gh-aw workflow/i);

    const words: Record<string, number> = { two: 2, three: 3, four: 4, five: 5, six: 6 };
    const claimed = m4Slide().match(/one of the (\w+) committed gh-aw workflows/i)?.[1]?.toLowerCase();
    expect(claimed, 'M4 does not say "one of the N committed gh-aw workflows"').toBeDefined();
    expect(words[claimed as string]).toBe(onDisk.length);
    for (const f of onDisk) expect(m4Slide(), `M4 never names ${f}`).toContain(f);
  });
});
