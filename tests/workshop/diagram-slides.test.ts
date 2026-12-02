import { beforeAll, describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { loadDiagramKit, loadSlideSources, MAX_LISTING_LINES, paginateListing, renderDeck, renderSlideBody, splitScreens } from '../../scripts/workshop/build-slides.mjs';

/**
 * The Reveal.js deck draws, where the slides carry them as blocks of box-drawing text, the diagrams and trees the Teaching SPA
 * draws (workshop/spa/content/diagrams.json), and carries their stylesheet and their one function of behavior. The deck is
 * assembled here in memory from the same functions the build runs, so this file never touches workshop/dist, which another test
 * file builds and reads at the same time.
 */

const ROOT = process.cwd();
const read = (relative: string): string => readFileSync(join(ROOT, relative), 'utf8').replace(/\r\n/g, '\n');
const SPECS = (JSON.parse(read('workshop/spa/content/diagrams.json')) as { diagrams: Array<{ id: string; segment: string; match: string; absorbs?: string[] }> }).diagrams;
const DECK = JSON.parse(read('workshop/spa/content/deck.json')) as { segments: Array<{ id: string; slideSource: string }> };

// The highlighter is not what is under test: a stand-in keeps the build offline and quick.
const HIGHLIGHTER = { codeToHtml: (code: string) => `<pre class="shiki"><code>${code.replace(/</g, '&lt;')}</code></pre>` };

interface Built {
  deck: string;
  slides: Array<{ source: string; html: string; notes: string[]; cls: string; body: string }>;
  kit: NonNullable<Awaited<ReturnType<typeof loadDiagramKit>>>;
}

let built: Built;

beforeAll(async () => {
  const kit = await loadDiagramKit();
  if (kit === null) throw new Error('the diagram kit did not load');
  const slides = [];
  for (const source of loadSlideSources()) {
    const notes: string[] = [];
    slides.push({ ...source, html: await renderSlideBody(HIGHLIGHTER, source.body, { diagrams: kit, source: source.source, notes }), notes });
  }
  built = { deck: renderDeck({ slides, title: 'Workshop', selfHosted: true, diagrams: kit }), slides, kit };
}, 60_000);

const sectionOf = (source: string, needle: string): string => {
  const sections = built.deck.split(/(?=<section\b)/).filter((chunk) => chunk.includes(`data-source="${source}"`));
  const found = sections.find((chunk) => chunk.includes(needle));
  if (!found) throw new Error(`no section of ${source} holds ${needle}`);
  return found;
};

describe('paginateListing', () => {
  const listing = (groups: number[]): string => groups.map((size, group) => Array.from({ length: size }, (_, line) => `g${group}l${line}: x`).join('\n')).join('\n\n');
  const slide = (code: string, tail = 'Notice this.'): string => `## An example — \`file.md\`\n\nIntro line.\n\n\`\`\`yaml\n${code}\n\`\`\`\n\n${tail}`;
  const codeOf = (page: string): string[] => (page.match(/```yaml\n([\s\S]*?)\n```/)?.[1] ?? '').split('\n');

  it('leaves a screen whose listing fits as it is', () => {
    const body = slide(listing([MAX_LISTING_LINES]));

    expect(paginateListing(body)).toEqual([body]);
  });

  it('leaves a screen with no listing, and one whose fence is never closed, as it is', () => {
    expect(paginateListing('## Plain\n\nJust prose.')).toEqual(['## Plain\n\nJust prose.']);
    expect(paginateListing('## Open\n\n```yaml\na\nb')).toEqual(['## Open\n\n```yaml\na\nb']);
  });

  it('cuts a listing that is too tall at its blank lines, into pages that each fit', () => {
    const pages = paginateListing(slide(listing([5, 4, 16, 5, 1])));

    expect(pages).toHaveLength(3);
    for (const page of pages) expect(codeOf(page).length).toBeLessThanOrEqual(MAX_LISTING_LINES);
    expect(codeOf(pages[0])).toEqual([...listing([5, 4]).split('\n')]);
    expect(codeOf(pages[1]).filter((line) => line !== '')).toHaveLength(16);
  });

  it('keeps every line of the code, in order', () => {
    const code = listing([7, 9, 3, 12, 6]);
    const pages = paginateListing(slide(code));

    expect(pages.flatMap(codeOf).filter((line) => line !== '')).toEqual(code.split('\n').filter((line) => line !== ''));
  });

  it('keeps the heading and the intro on the first page, repeats the heading, marked, on the others, and puts what followed the listing on the last', () => {
    const pages = paginateListing(slide(listing([12, 12])));

    expect(pages[0]).toContain('## An example — `file.md`\n\nIntro line.');
    expect(pages[0]).not.toContain('Notice this.');
    expect(pages[1]).toMatch(/^## An example — `file\.md` \(continued\)\n/);
    expect(pages[1]).not.toContain('Intro line.');
    expect(pages[1]).toContain('Notice this.');
  });

  it('cuts a run with no blank line in it where it must be, and loses nothing', () => {
    const pages = paginateListing(slide(listing([MAX_LISTING_LINES * 2 + 5])));

    expect(pages).toHaveLength(3);
    expect(pages.flatMap(codeOf)).toHaveLength(MAX_LISTING_LINES * 2 + 5);
  });

  it('does not cut a block of box-drawing text: it is a drawing, drawn whole', () => {
    const body = `## A diagram\n\n\`\`\`text\n${Array.from({ length: 30 }, () => '│ a box │').join('\n')}\n\`\`\`\n`;

    expect(paginateListing(body)).toEqual([body]);
  });

  it('leaves no listing of the deck taller than a slide, and the drawings it still draws whole', () => {
    for (const slide of built.slides) {
      for (const match of slide.body.matchAll(/^```(\S*)\n([\s\S]*?)\n```$/gm)) {
        if (/[┌┐└┘├┤│─]/.test(match[2])) continue;
        expect(match[2].split('\n').length, `${slide.source}: ${slide.body.slice(0, 50)}`).toBeLessThanOrEqual(MAX_LISTING_LINES);
      }
    }
  });
});

describe('splitScreens', () => {
  it('cuts a body at each line that is only ---', () => {
    expect(splitScreens('# One\n\nfirst\n\n---\n\n## Two\n\n- a\n\n---\n\n## Three')).toEqual(['# One\n\nfirst\n', '\n## Two\n\n- a\n', '\n## Three']);
  });

  it('keeps a --- line inside a fenced block as part of the code, and cuts again once the fence is closed', () => {
    const body = '## Agent\n\n```yaml\n---\nname: "x"\n---\n```\n\nafter\n\n---\n\n## Next';

    expect(splitScreens(body)).toEqual(['## Agent\n\n```yaml\n---\nname: "x"\n---\n```\n\nafter\n', '\n## Next']);
  });

  it('does not cut at a line that only starts with ---', () => {
    expect(splitScreens('a\n--- b\n----\nc')).toEqual(['a\n--- b\n----\nc']);
  });

  it('leaves no fenced block of the slides split across two screens, and none of their front matter shown as text', () => {
    for (const slide of built.slides) expect((slide.body.match(/^```/gm) ?? []).length % 2, `${slide.source}: ${slide.body.slice(0, 50)}`).toBe(0);
    expect(built.slides.filter((slide) => /^name: /m.test(slide.body) && !slide.body.includes('```'))).toEqual([]);
  });
});

describe('the deck the build writes: the sections', () => {
  it('gives every section the slide class the density gate measures, with cover and divider beside it where they apply', () => {
    const tags = built.deck.match(/<section\b[^>]*>/g) ?? [];

    expect(tags.length).toBeGreaterThan(50);
    expect(tags.filter((tag) => !/\bclass="slide(?: [^"]*)?"/.test(tag))).toEqual([]);
    expect(tags[0]).toMatch(/class="slide cover"/);
  });

  it('keeps data-source and data-slide on every section, as the build has always written them', () => {
    const tags = built.deck.match(/<section\b[^>]*>/g) ?? [];

    expect(tags.filter((tag) => !/data-source="[^"]+" data-slide="\d+"/.test(tag))).toEqual([]);
  });

  it('writes no carriage return, so a Windows checkout builds the deck an LF checkout does', () => {
    expect(built.deck).not.toContain('\r');
  });

  it('mirrors the kind of the slide that is showing onto the body, which is where the theme hides the header and the counter on a cover', () => {
    expect(built.deck).toContain("document.body.classList.toggle('slide-cover'");
    expect(built.deck.indexOf("Reveal.on('slidechanged', mirrorKind)")).toBeGreaterThan(-1);
    expect(built.deck).toMatch(/Reveal\.initialize\(\{[\s\S]*?\}\)\.then\(mirrorKind\)/);
  });
});

describe('the deck the build writes: no diagram is left as text', () => {
  it('leaves no box-drawing character, no branch character and no arrow of a drawn box anywhere', () => {
    expect(built.deck.match(/[┌┐└┘├┤┬┴┼│─▲▼▶◀]/g) ?? []).toEqual([]);
  });

  it('draws the six flows of the descriptions, each in the slide of its own module', () => {
    for (const spec of SPECS) {
      const source = basename(DECK.segments.find((segment) => segment.id === spec.segment)?.slideSource ?? '');
      expect(sectionOf(source, `data-diagram="${spec.id}"`), `${spec.id} in ${source}`).toContain(`data-diagram-id="${spec.id}"`);
    }
    expect(built.deck.match(/<figure class="diagram"/g)).toHaveLength(SPECS.length);
  });

  it('draws the project profile tree of M1, with its folders as buttons that fold', () => {
    const slide = sectionOf('10-module-1.md', '<figure class="tree"');

    expect(slide).toContain('class="tree__toggle" aria-expanded="true"');
    expect(slide).toContain('data-path=".github/hooks/default.json"');
    expect(slide).toContain('aria-label="File tree: How they compose — one project profile"');
  });

  it('draws every flow lean, with no caption: the slide has its own heading, and a node says the rest when it is chosen', () => {
    expect(built.deck).not.toContain('class="diagram__title"');
    expect(built.deck).not.toContain('class="diagram__node-warn"');
  });

  it('gives every drawn figure a name and every node a state, so a screen reader meets a labeled group of buttons', () => {
    const figures = built.deck.match(/<figure class="(?:diagram|tree)"[^>]*>/g) ?? [];

    expect(figures).toHaveLength(SPECS.length + 1);
    expect(figures.filter((figure) => !/role="group" aria-label="[^"]+"/.test(figure))).toEqual([]);
    expect((built.deck.match(/class="diagram__node /g) ?? []).length).toBe((built.deck.match(/class="diagram__node [^>]*aria-pressed="false"/g) ?? []).length);
  });

  it('keeps every id on the page unique, so two trees or two flows never share a control', () => {
    const ids = [...built.deck.matchAll(/\sid="([^"]+)"/g)].map((match) => match[1]);

    expect(ids.filter((id, index) => ids.indexOf(id) !== index)).toEqual([]);
  });

  it('points every folder at a list that is on the page', () => {
    const ids = new Set([...built.deck.matchAll(/\sid="([^"]+)"/g)].map((match) => match[1]));
    const controls = [...built.deck.matchAll(/aria-controls="([^"]+)"/g)].map((match) => match[1]);

    expect(controls.length).toBeGreaterThan(0);
    expect(controls.filter((id) => !ids.has(id))).toEqual([]);
  });
});

describe('the deck the build writes: what a drawing needs to work', () => {
  it('carries the stylesheet of the drawings ahead of the theme, so the theme maps its palette onto the drawings tokens last', () => {
    const style = built.deck.indexOf('<style id="diagram-kit">');
    const theme = built.deck.indexOf('<link rel="stylesheet" href="../styles/theme.css">');

    expect(style).toBeGreaterThan(-1);
    expect(theme).toBeGreaterThan(style);
  });

  it('carries the one function of behavior and binds every figure with it, ahead of Reveal.initialize', () => {
    const script = built.deck.slice(built.deck.indexOf('<script id="diagram-runtime">'), built.deck.indexOf('</script>', built.deck.indexOf('<script id="diagram-runtime">')));

    expect(script).toMatch(/function bindFigure\(figure(, options)?\)/);
    expect(script).toContain("querySelectorAll('figure.diagram, figure.tree')");
    expect(built.deck.indexOf('<script id="diagram-runtime">')).toBeLessThan(built.deck.indexOf('Reveal.initialize'));
  });

  it('writes a script that cannot end early: no script end tag inside the runtime', () => {
    expect(built.kit.behavior).not.toMatch(/<\/script/i);
  });

  it('lets go of focus held inside the slide the deck leaves when the slide changes', () => {
    const script = built.deck.slice(built.deck.lastIndexOf('<script>'), built.deck.lastIndexOf('</script>'));
    const handler = script.match(/Reveal\.on\('slidechanged', function \(event\) \{([\s\S]*?)\n  \}\);/)?.[1] ?? '';

    expect(handler).toContain('event.previousSlide.contains(held)');
    expect(handler).toContain('held.blur()');
  });

  it('writes nothing for the drawings when the kit is not there', () => {
    const deck = renderDeck({ slides: [{ source: 'a.md', html: '<h1>A</h1>', cls: '' }], title: 'T', selfHosted: true, diagrams: null });

    expect(deck).not.toContain('diagram-kit');
    expect(deck).not.toContain('diagram-runtime');
    expect(deck).toContain('<section class="slide" data-source="a.md" data-slide="1">');
  });
});

describe('the deck the build writes: what a drawing already says is the presenter’s', () => {
  it('moves the three bullets the memory diagram says to the speaker notes of its slide, and keeps the one it does not', () => {
    const slide = sectionOf('10-module-1.md', 'data-diagram="m1-memory-layers"');
    const notes = slide.match(/data-notes="([^"]*)"/)?.[1] ?? '';

    expect(notes).toContain('Native — no setup.');
    expect(notes).toContain('DIY — memory you can cat, diff and revert, in git.');
    expect(notes).toContain('Custom — for semantic retrieval');
    expect(slide).not.toContain('<strong>Native</strong>');
    expect(slide).toContain('<li>Every flavour is <strong>advisory</strong>.');
  });

  it('leaves the slide source alone: the SPA, which reads it, still has the bullets', () => {
    expect(read('workshop/slides/10-module-1.md')).toContain('- **Native** — no setup.');
  });

  it('gives a slide that absorbed nothing no notes attribute', () => {
    expect(sectionOf('65-module-6b-agent-evals-vally.md', 'data-diagram="m6b-eval-pipeline"')).not.toContain('data-notes');
  });

  it('writes the notes as the HTML the speaker view sets them as: each line escaped once as text, the lines joined with <br>', () => {
    const deck = renderDeck({
      slides: [{ source: 'a.md', html: '<h1>A</h1>', cls: '', notes: ['Use <name> & "quote"', 'Second line'] }],
      title: 'T',
      selfHosted: true,
      diagrams: null,
    });

    expect(deck).toContain('data-notes="Use &amp;lt;name&amp;gt; &amp;amp; &amp;quot;quote&amp;quot;&lt;br&gt;Second line"');
  });

  it('keeps the lines of a slide’s notes apart: the three rules of M6 are three lines, not one', () => {
    const slide = sectionOf('60-module-6.md', 'data-diagram="m6-meta-loop"');
    const attribute = slide.match(/data-notes="([^"]*)"/)?.[1] ?? '';

    expect((attribute.match(/&lt;br&gt;/g) ?? []).length).toBeGreaterThanOrEqual(3);
  });

  it('moves the paragraph of M5b that says how the modes are chosen to the notes, and keeps the one that says why there are three', () => {
    const slide = sectionOf('55-module-5b-gh-extensions.md', 'data-diagram="m5b-runtime-modes"');
    const notes = slide.match(/data-notes="([^"]*)"/)?.[1] ?? '';
    const visible = slide.replace(/data-notes="[^"]*"/, '');

    expect(notes).toContain('The selection logic is ≤ 30 lines');
    expect(notes).toContain('with zero secrets');
    expect(visible).not.toContain('selection logic');
    expect(visible).toContain('GitHub Models availability is unknown per attendee.');
  });

  it('moves the paragraph of M5c that restates the two bands to the notes, and keeps the sentence that is the point of the slide', () => {
    const slide = sectionOf('56-module-5c-copilot-cli-extensions.md', 'data-diagram="m5c-synergy"');
    const notes = slide.match(/data-notes="([^"]*)"/)?.[1] ?? '';
    const visible = slide.replace(/data-notes="[^"]*"/, '');

    expect(notes).toContain('The dashed line is the deterministic ↔ probabilistic boundary.');
    expect(notes).toContain('seconds-slow, approximate, and billable.');
    expect(visible).not.toContain('microseconds-fast');
    expect(visible).toContain('<strong>The whole point of the synergy is that the boundary is at a place you control.</strong>');
  });

  it('moves the three rules of M6, and the line that introduces them, to the notes with their numbers, and keeps the closing line', () => {
    const slide = sectionOf('60-module-6.md', 'data-diagram="m6-meta-loop"');
    const notes = slide.match(/data-notes="([^"]*)"/)?.[1] ?? '';
    const visible = slide.replace(/data-notes="[^"]*"/, '');

    expect(notes).toContain('Three rules — break any one and the loop collapses:');
    expect(notes).toContain('1. The orchestrator pane is never cleared. It is the only place the end-to-end plan lives.');
    expect(notes).toContain('2. The worker pane is cleared between every phase.');
    expect(notes).toContain('3. Hand-off state lives on disk, not in chat.');
    expect(visible).not.toContain('<ol');
    expect(visible).not.toContain('Three rules');
    expect(visible).not.toContain('The orchestrator pane is never cleared');
    expect(visible).toContain('There is no IPC magic.');
  });
});

describe('the deck the build writes: the M6b module, in teaching order', () => {
  const screens = (): string[] => built.deck.split(/(?=<section\b)/).filter((chunk) => chunk.includes('data-source="65-module-6b-agent-evals-vally.md"'));
  /** One screen of the M6b slide as the room is shown it: the build's own projection, with what it leaves out handed to the notes. */
  const projected = async (needle: string): Promise<{ html: string; notes: string[] }> => {
    const screen = loadSlideSources().find((candidate) => candidate.source === '65-module-6b-agent-evals-vally.md' && candidate.body.includes(needle));
    if (!screen) throw new Error(`no screen of the M6b slide holds ${needle}`);
    const notes: string[] = [];
    const html = await renderSlideBody(HIGHLIGHTER, screen.body, { diagrams: built.kit, source: screen.source, notes, project: true });
    return { html, notes };
  };

  it('shows what Vally, AgentEvals and OTel are before the pipeline diagram that uses their names', () => {
    const at = (needle: string): number => screens().findIndex((screen) => screen.includes(needle));

    expect(screens()).toHaveLength(5);
    expect(at('Vally vs AgentEvals vs OTel')).toBeGreaterThan(-1);
    expect(at('Vally vs AgentEvals vs OTel')).toBeLessThan(at('data-diagram="m6b-eval-pipeline"'));
  });

  it('keeps on the projected comparison slide that nothing in the lab runs EVAL.yaml, and the root span that carries the AIC', async () => {
    const { html, notes } = await projected('## Vally vs AgentEvals');

    expect(html).toContain('nothing in this lab runs it');
    expect(html).toContain('<code>invoke_agent</code> span');
    expect(html).toContain('<code>1 AIC = 1e9 nano-AIU</code>');
    expect(notes).toEqual([]);
  });

  it('shows the Lab 27 gate sentence of the takeaway on the projected slide, and keeps the whole paragraph in its notes', async () => {
    const { html, notes } = await projected('## Takeaway');

    expect(html).toContain('<strong><code>labs/lab27.md</code> adds the gate that proves');
    expect(html).not.toContain('catches drift');
    expect(notes.join(' ')).toContain('labs/lab19.md catches drift in files and labs/lab25.md in production traces.');
    expect(notes.join(' ')).toContain('labs/lab27.md adds the gate that proves');
  });
});

describe('the deck the build writes: numbered lists', () => {
  it('draws the four rules that close M6b as an ordered list of four, not as one run-on paragraph', () => {
    const slide = sectionOf('65-module-6b-agent-evals-vally.md', 'Four rules to remember');

    expect(slide).toContain('<ol><li><strong>Grade at issuance.</strong>');
    expect(slide.match(/<li>/g)).toHaveLength(4);
  });

  it('leaves no numbered line run into a paragraph anywhere in the deck', () => {
    expect(built.deck).not.toMatch(/<p>\d+\. /);
  });
});

describe('renderSlideBody: inline marks', () => {
  const para = async (text: string): Promise<string> => renderSlideBody(HIGHLIGHTER, `## A slide\n\n${text}\n`, {});

  it('draws *italic* as emphasis, not as asterisks', async () => {
    expect(await para('Pay twice — in tokens *and* in review.')).toContain('<p>Pay twice — in tokens <em>and</em> in review.</p>');
  });

  it('draws italic inside bold, which a bold span of its own words used to leave as literal asterisks', async () => {
    expect(await para('**Playbook the *human* wants to invoke?** → Command skill.')).toContain('<p><strong>Playbook the <em>human</em> wants to invoke?</strong> → Command skill.</p>');
  });

  it('draws an italic quotation, quotation marks and all', async () => {
    expect(await para('Ask: *"Is this worth it?"* If no, move it.')).toContain('Ask: <em>&quot;Is this worth it?&quot;</em> If no, move it.');
  });

  it('leaves the marks inside a code span as the text they are', async () => {
    const html = await para('Matches `**/*.instructions.md` and `*.md` files.');

    expect(html).toContain('<code>**/*.instructions.md</code>');
    expect(html).toContain('<code>*.md</code>');
    expect(html).not.toContain('<em>');
    expect(html).not.toContain('<strong>');
  });

  it('reads an asterisk with a space just inside it as arithmetic, not emphasis', async () => {
    expect(await para('Three * four * five.')).toContain('<p>Three * four * five.</p>');
  });

  it('draws no emphasis out of a lone asterisk', async () => {
    expect(await para('Footnote* and nothing else.')).toContain('<p>Footnote* and nothing else.</p>');
  });

  it('writes the notes of a slide without its marks, italic ones included, and keeps what a code span says', async () => {
    const notes: string[] = [];
    const diagrams = { render: (code: string) => (code.includes('BOX') ? { html: '<figure>DRAWN</figure>', absorbs: ['Alpha'] } : null) };

    await renderSlideBody(HIGHLIGHTER, '## A slide\n\n```text\nBOX\n```\n\n- **Alpha** — *said* by `**/*.md` already.\n', { diagrams, source: 's.md', notes });

    expect(notes).toEqual(['Alpha — said by **/*.md already.']);
  });

  it('draws a bold span that runs over a line break of its paragraph as bold', async () => {
    expect(await para('Ask: **how do you ship\nyour own command?** Then go.')).toContain('<p>Ask: <strong>how do you ship your own command?</strong> Then go.</p>');
  });

  it('leaves no asterisk of emphasis in what the deck shows, outside its code and its drawings', () => {
    const shown = built.deck.replace(/<(script|style|pre|code|svg|figure)\b[\s\S]*?<\/\1>/g, ' ').replace(/<[^>]+>/g, ' ');

    expect(shown.match(/\*[^\s*]/g) ?? []).toEqual([]);
  });
});

describe('renderSlideBody: links and tables', () => {
  const para = async (text: string): Promise<string> => renderSlideBody(HIGHLIGHTER, `## A slide\n\n${text}\n`, {});

  it('draws a link to a web address as a link that opens on its own, and says its text', async () => {
    expect(await para('See [the docs](https://docs.example.com/a?x=1&y=2).')).toContain('See <a href="https://docs.example.com/a?x=1&amp;y=2" target="_blank" rel="noopener noreferrer">the docs</a>.');
  });

  it('draws a link to a file of the repository as its text, which a deck shown on its own cannot take anyone to', async () => {
    const html = await para('Anchor lab: [`labs/lab27.md`](../../labs/lab27.md).');

    expect(html).toContain('<p>Anchor lab: <code>labs/lab27.md</code>.</p>');
    expect(html).not.toContain('<a ');
  });

  it('draws no link to an address that is not a web address', async () => {
    const html = await para('[click](javascript:alert) and [there](mailto:a@b.c)');

    expect(html).not.toContain('<a ');
    expect(html).toContain('click and there');
  });

  it('draws an address in angle brackets as a link to it', async () => {
    expect(await para('Full spec: <https://github.github.io/gh-aw/x/>.')).toContain('Full spec: <a href="https://github.github.io/gh-aw/x/" target="_blank" rel="noopener noreferrer">https://github.github.io/gh-aw/x/</a>.');
  });

  it('writes the notes without the address of a link', async () => {
    const notes: string[] = [];
    const diagrams = { render: (code: string) => (code.includes('BOX') ? { html: '<figure>DRAWN</figure>', absorbs: ['See'] } : null) };

    await renderSlideBody(HIGHLIGHTER, '## A slide\n\n```text\nBOX\n```\n\nSee [the docs](https://docs.example.com) now.\n', { diagrams, source: 's.md', notes });

    expect(notes).toEqual(['See the docs now.']);
  });

  it('draws a table of markdown as a table, with its marks in its cells', async () => {
    const html = await para('| Type | Flag |\n|------|------|\n| **One** | `--a` |\n| *Two* | [x](https://e.test) |');

    expect(html).toContain('<table><thead><tr><th>Type</th><th>Flag</th></tr></thead><tbody>');
    expect(html).toContain('<tr><td><strong>One</strong></td><td><code>--a</code></td></tr>');
    expect(html).toContain('<tr><td><em>Two</em></td><td><a href="https://e.test"');
    expect(html).not.toContain('|');
  });

  it('keeps a pipe inside a code span, or written \\|, in its cell', async () => {
    const html = await para('| Flag | Values |\n|---|---|\n| `--effort` | `low|high` |\n| x | a \\| b |');

    expect(html).toContain('<td><code>low|high</code></td>');
    expect(html).toContain('<td>a | b</td>');
  });

  it('starts a table at once under a line of text, and keeps the text a paragraph of its own', async () => {
    const html = await para('Three kinds follow.\n| A | B |\n|---|---|\n| 1 | 2 |');

    expect(html).toContain('<p>Three kinds follow.</p>');
    expect(html).toContain('<table>');
  });

  it('reads a line of pipes with no row of dashes under it as the text it is', async () => {
    const html = await para('| not | a table |');

    expect(html).not.toContain('<table');
    expect(html).toContain('<p>| not | a table |</p>');
  });

  it('leaves no pipe table and no link in markdown syntax in what the deck shows, outside its code and its drawings', () => {
    const shown = built.deck.replace(/<(script|style|pre|code|svg|figure)\b[\s\S]*?<\/\1>/g, ' ').replace(/<[^>]+>/g, ' ');

    expect(shown).not.toMatch(/\|\s*-{3,}/);
    expect(shown).not.toMatch(/\]\([^)\s]+\)/);
    expect(shown).not.toMatch(/&lt;https?:\/\//);
  });
});

describe('renderSlideBody: wrapped list items', () => {
  const body = (text: string): string => `## A slide\n\n${text}\n`;

  it('keeps a bullet whole when its markdown wraps it at the margin, and its bold span with it', async () => {
    const html = await renderSlideBody(HIGHLIGHTER, body('- **Wiring it in (or\n  vice versa).** They differ.\n- **Next.** Fine.'), {});

    expect(html).toBe('<h2>A slide</h2>\n<ul><li><strong>Wiring it in (or vice versa).</strong> They differ.</li><li><strong>Next.</strong> Fine.</li></ul>');
  });

  it('keeps a numbered item whole when its markdown wraps it', async () => {
    const html = await renderSlideBody(HIGHLIGHTER, body('1. **One** wraps\n   onto a second line.\n2. **Two.**'), {});

    expect(html).toContain('<ol><li><strong>One</strong> wraps onto a second line.</li><li><strong>Two.</strong></li></ol>');
  });

  it('hands a wrapped item that a drawing says to the notes whole', async () => {
    const notes: string[] = [];
    const diagrams = { render: (code: string) => (code.includes('BOX') ? { html: '<figure>DRAWN</figure>', absorbs: ['Alpha'] } : null) };

    await renderSlideBody(HIGHLIGHTER, '## A slide\n\n```text\nBOX\n```\n\n- **Alpha** — said by the\n  drawing, and more.\n- **Beta** — mine.\n', { diagrams, source: 's.md', notes });

    expect(notes).toEqual(['Alpha — said by the drawing, and more.']);
  });

  it('draws the long bullets of M5b whole, not split into a bullet and a stray paragraph', () => {
    const slide = sectionOf('55-module-5b-gh-extensions.md', 'Wiring');

    expect(slide).toContain('<li><strong>Wiring <code>gh clab</code> into a Copilot CLI hook and calling it a git hook (or vice versa).</strong> They are different surfaces.');
  });
});

describe('renderSlideBody: numbered lists', () => {
  const body = (text: string): string => `## A slide\n\n${text}\n`;

  it('draws consecutive numbered lines as one ordered list', async () => {
    const html = await renderSlideBody(HIGHLIGHTER, body('1. **One** — a.\n2. **Two** — b.'), {});

    expect(html).toContain('<ol><li><strong>One</strong> — a.</li><li><strong>Two</strong> — b.</li></ol>');
    expect(html).not.toContain('<p>');
  });

  it('lets a numbered line end a paragraph only when it opens a list at 1, as markdown does', async () => {
    const opens = await renderSlideBody(HIGHLIGHTER, body('Two parts:\n1. one\n2. two'), {});
    const wraps = await renderSlideBody(HIGHLIGHTER, body('It was released in\n2024. A good year.'), {});

    expect(opens).toContain('<p>Two parts:</p>');
    expect(opens).toContain('<ol><li>one</li><li>two</li></ol>');
    expect(wraps).toContain('<p>It was released in 2024. A good year.</p>');
    expect(wraps).not.toContain('<ol');
  });
});

describe('renderSlideBody with a drawing: paragraphs and numbered items', () => {
  const SLIDE = ['## A slide', '', '```text', 'BOX', '```', '', 'The lead-in the drawing says:', '', '1. **Alpha** — said by the drawing.', '2. **Beta** — mine.', '3. **Gamma** — also said.', '', 'A closing line.', ''].join('\n');
  const drawingOf = (absorbs: string[]) => ({ render: (code: string) => (code.includes('BOX') ? { html: '<figure>DRAWN</figure>', absorbs } : null) });

  it('hands a paragraph that opens with a lead-in the drawing says to the notes, and draws the others', async () => {
    const notes: string[] = [];

    const html = await renderSlideBody(HIGHLIGHTER, SLIDE, { diagrams: drawingOf(['The lead-in']), source: 's.md', notes });

    expect(notes).toEqual(['The lead-in the drawing says:']);
    expect(html).not.toContain('The lead-in');
    expect(html).toContain('<p>A closing line.</p>');
    expect(html).toContain('<ol><li><strong>Alpha</strong>');
  });

  it('matches the opening words without regard to case, emphasis or code marks', async () => {
    const notes: string[] = [];

    await renderSlideBody(HIGHLIGHTER, SLIDE, { diagrams: drawingOf(['alpha — SAID']), source: 's.md', notes });

    expect(notes).toEqual(['1. Alpha — said by the drawing.']);
  });

  it('hands numbered items to the notes with their numbers', async () => {
    const notes: string[] = [];

    await renderSlideBody(HIGHLIGHTER, SLIDE, { diagrams: drawingOf(['Alpha', 'Gamma']), source: 's.md', notes });

    expect(notes).toEqual(['1. Alpha — said by the drawing.', '3. Gamma — also said.']);
  });

  it('starts the list that is left at the number of its first item', async () => {
    const html = await renderSlideBody(HIGHLIGHTER, SLIDE, { diagrams: drawingOf(['Alpha']), source: 's.md', notes: [] });

    expect(html).toContain('<ol start="2"><li><strong>Beta</strong> — mine.</li><li><strong>Gamma</strong> — also said.</li></ol>');
  });

  it('keeps the number of an item that is no longer the next one, so the others are not renumbered', async () => {
    const html = await renderSlideBody(HIGHLIGHTER, SLIDE, { diagrams: drawingOf(['Beta']), source: 's.md', notes: [] });

    expect(html).toContain('<ol><li><strong>Alpha</strong> — said by the drawing.</li><li value="3"><strong>Gamma</strong> — also said.</li></ol>');
  });

  it('draws no empty list when every numbered item of it was absorbed', async () => {
    const html = await renderSlideBody(HIGHLIGHTER, SLIDE, { diagrams: drawingOf(['Alpha', 'Beta', 'Gamma']), source: 's.md', notes: [] });

    expect(html).not.toContain('<ol');
  });

  it('keeps every paragraph and numbered item when nothing collects the notes, so no text is ever dropped', async () => {
    const html = await renderSlideBody(HIGHLIGHTER, SLIDE, { diagrams: drawingOf(['The lead-in', 'Alpha', 'Beta', 'Gamma']), source: 's.md' });

    expect(html).toContain('The lead-in the drawing says:');
    expect(html.match(/<li>/g)).toHaveLength(3);
  });

  it('stops at the next heading: a paragraph there that opens the same way is the slide’s own', async () => {
    const notes: string[] = [];

    const html = await renderSlideBody(HIGHLIGHTER, `${SLIDE}\n## Another\n\nThe lead-in again, this time mine.\n`, { diagrams: drawingOf(['The lead-in']), source: 's.md', notes });

    expect(notes).toHaveLength(1);
    expect(html).toContain('<p>The lead-in again, this time mine.</p>');
  });
});

describe('renderSlideBody with a drawing', () => {
  const drawing = { html: '<figure>DRAWN</figure>', absorbs: ['Alpha', 'Beta'] };
  const diagrams = { render: (code: string) => (code.includes('BOX') ? drawing : null) };
  const BODY = ['## A slide', '', '```text', 'BOX', '```', '', '- **Alpha** — said by the drawing.', '- **Beta** — also said.', '- **Gamma** — not said.', ''].join('\n');

  it('draws the block in place of its code', async () => {
    const html = await renderSlideBody(HIGHLIGHTER, BODY, { diagrams, source: 's.md', notes: [] });

    expect(html).toContain('<figure>DRAWN</figure>');
    expect(html).not.toContain('class="shiki"');
  });

  it('keeps as code a block the drawing does not know', async () => {
    const html = await renderSlideBody(HIGHLIGHTER, BODY.replace('BOX', 'echo hi'), { diagrams, source: 's.md', notes: [] });

    expect(html).toContain('class="shiki"');
  });

  it('hands the bullets the drawing says to the notes, and draws the others', async () => {
    const notes: string[] = [];

    const html = await renderSlideBody(HIGHLIGHTER, BODY, { diagrams, source: 's.md', notes });

    expect(notes).toEqual(['Alpha — said by the drawing.', 'Beta — also said.']);
    expect(html).toContain('<li><strong>Gamma</strong> — not said.</li>');
    expect(html).not.toContain('Alpha');
  });

  it('draws no empty list when every bullet of it was absorbed', async () => {
    const html = await renderSlideBody(HIGHLIGHTER, BODY.replace('- **Gamma** — not said.\n', ''), { diagrams, source: 's.md', notes: [] });

    expect(html).not.toContain('<ul>');
  });

  it('stops absorbing at the next heading: a later bullet with the same lead-in is the slide’s own', async () => {
    const notes: string[] = [];

    const html = await renderSlideBody(HIGHLIGHTER, `${BODY}\n## Another\n\n- **Alpha** — a different point.\n`, { diagrams, source: 's.md', notes });

    expect(notes).toHaveLength(2);
    expect(html).toContain('<li><strong>Alpha</strong> — a different point.</li>');
  });

  it('keeps every bullet when nothing collects the notes, so no text is ever dropped', async () => {
    const html = await renderSlideBody(HIGHLIGHTER, BODY, { diagrams, source: 's.md' });

    expect(html).toContain('<strong>Alpha</strong>');
    expect(html).toContain('<strong>Beta</strong>');
  });

  it('writes no notes for a slide that no drawing claims bullets of', async () => {
    const notes: string[] = [];

    await renderSlideBody(HIGHLIGHTER, '## Plain\n\n- **Alpha** — mine.\n', { diagrams, source: 's.md', notes });

    expect(notes).toEqual([]);
  });
});

describe('the descriptions against the slides they draw', () => {
  const slideOf = (segment: string): string => {
    const entry = DECK.segments.find((candidate) => candidate.id === segment);
    if (!entry) throw new Error(`no segment ${segment} in the deck`);
    return read(entry.slideSource);
  };
  const fences = (markdown: string): string[] => [...markdown.matchAll(/^```[^\n]*\n([\s\S]*?)^```/gm)].map((match) => match[1]);

  it.each(SPECS.map((spec) => [spec.id, spec] as const))('%s names a segment of the deck whose slide exists', (_id, spec) => {
    const entry = DECK.segments.find((candidate) => candidate.id === spec.segment);

    expect(entry, `segment ${spec.segment}`).toBeDefined();
    expect(existsSync(join(ROOT, (entry as { slideSource: string }).slideSource))).toBe(true);
  });

  it.each(SPECS.map((spec) => [spec.id, spec] as const))('%s matches exactly one block of its slide, so it cannot draw the wrong one', (_id, spec) => {
    const matching = fences(slideOf(spec.segment)).filter((block) => block.includes(spec.match));

    expect(matching).toHaveLength(1);
  });

  it.each(SPECS.filter((spec) => spec.absorbs).map((spec) => [spec.id, spec] as const))('%s absorbs only blocks that are in its slide, after its block', (_id, spec) => {
    const slide = slideOf(spec.segment);
    const after = slide.slice(slide.indexOf(spec.match));
    // The plain words of each line after the drawing, as the build reads them: no list marker, no emphasis, no code marks.
    const plain = after.split('\n').map((line) => line.replace(/^(-|\d+\.)\s+/, '').replace(/`([^`]+)`/g, '$1').replace(/\*\*([^*]+)\*\*/g, '$1').trim().toLowerCase());

    for (const lead of spec.absorbs as string[]) expect(plain.some((line) => line.startsWith(lead.toLowerCase())), `a block that opens "${lead}"`).toBe(true);
  });

  it('draws a different block for each description: no block is claimed by two', () => {
    for (const spec of SPECS) {
      const claimed = SPECS.filter((other) => other.segment === spec.segment && fences(slideOf(spec.segment)).some((block) => block.includes(spec.match) && block.includes(other.match)));

      expect(claimed.map((other) => other.id), spec.id).toEqual([spec.id]);
    }
  });
});
