import { beforeAll, describe, expect, it } from 'vitest';
import { loadDiagramKit, loadSlideSources, MAX_LISTING_WORDS, paginateListing, referenceReason, renderSlideBody, sentencesOf, SLIDE_WORD_LIMIT } from '../../scripts/workshop/build-slides.mjs';

/**
 * The Reveal.js deck is a presented deck: it shows a slide's headings, its drawings, its code and its tables, and the lead of
 * each point, and it keeps the rest of the slide's prose for the presenter, in the speaker notes (Reveal's `data-notes`).
 * `workshop/slides/*.md` is also what the Teaching SPA reads, so it is never cut: only what the build writes is.
 *
 * The notes are an attribute and not an `<aside class="notes">`: the density gate counts every text node of a section, an aside
 * included, and an attribute is not one.
 */

// The highlighter is not what is under test: a stand-in keeps the build offline and quick.
const HIGHLIGHTER = { codeToHtml: (code: string) => `<pre class="shiki"><code>${code.replace(/</g, '&lt;')}</code></pre>` };

const WORD = /[A-Za-z0-9][A-Za-z0-9\-\u2019'.]*/g;

/** The text of markup: no tag, an svg's or a style's apart, and each entity as the character it stands for. */
const textOf = (html: string): string =>
  html
    .replace(/<(?:script|style|svg|noscript)\b[\s\S]*?<\/(?:script|style|svg|noscript)>/g, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');

/** What the density gate counts of a slide: its words, in any container. */
const gateWords = (html: string): number => (textOf(html).match(WORD) ?? []).length;

/**
 * The lowercase words of a text, as a count per word. A stop at the end of a word is not part of it: `memory.` in a note and `memory`
 * in front of the stop that follows its `</strong>` are the same word.
 */
const tally = (text: string): Map<string, number> => {
  const counts = new Map<string, number>();
  for (const token of text.match(WORD) ?? []) {
    const word = token.replace(/\.+$/, '').toLowerCase();
    counts.set(word, (counts.get(word) ?? 0) + 1);
  }
  return counts;
};

const project = async (body: string): Promise<{ html: string; notes: string[] }> => {
  const notes: string[] = [];
  const html = await renderSlideBody(HIGHLIGHTER, body, { notes, project: true });
  return { html, notes };
};

/** A sentence that goes on at some length, as narration does: nine words or more, so not a fragment. */
const LONG = (stem: string): string => `${stem} goes on at some length, as narration does.`;
/** A first sentence of ten words, which is a point and not a slogan. */
const LEAD = 'This first sentence is long enough to be a point.';

describe('sentencesOf', () => {
  it('cuts a line at a stop that a space and a capital letter follow', () => {
    const sentences = sentencesOf('One is first. Two is second! Three is third? Four.');

    expect(sentences).toEqual(['One is first.', 'Two is second!', 'Three is third?', 'Four.']);
  });

  it('keeps a stop inside a code span: a file name does not end a sentence', () => {
    const sentences = sentencesOf('Read `labs/lab19.md` first. Then `scripts/x.sh` runs.');

    expect(sentences).toEqual(['Read `labs/lab19.md` first.', 'Then `scripts/x.sh` runs.']);
  });

  it('ends a bold label at its own closing mark, so the label is a sentence of its own', () => {
    const sentences = sentencesOf('**Cost.** Hooks pay on every turn. Skills pay when used.');

    expect(sentences).toEqual(['**Cost.**', 'Hooks pay on every turn.', 'Skills pay when used.']);
  });

  it('does not end a sentence at e.g., i.e. or vs.', () => {
    const sentences = sentencesOf('Pick one, e.g. skills or agents. Then go; i.e. move on.');

    expect(sentences).toEqual(['Pick one, e.g. skills or agents.', 'Then go; i.e. move on.']);
  });

  it('ends a sentence at a period before a lower-case word, as an identifier begins one', () => {
    const sentences = sentencesOf('A2A is the story: `--acp` turns it into a peer. tmux-orchestrator is the other story: panes.');

    expect(sentences).toEqual(['A2A is the story: `--acp` turns it into a peer.', 'tmux-orchestrator is the other story: panes.']);
  });

  it('does not end a sentence at a quoted ! or ? before a lower-case word: it goes on', () => {
    const sentences = sentencesOf('Most "I need multi-agent!" intuitions are wrong. Next.');

    expect(sentences).toEqual(['Most "I need multi-agent!" intuitions are wrong.', 'Next.']);
  });

  it('keeps a stop that closes a bracket or a quotation with its sentence', () => {
    const sentences = sentencesOf('It is (mostly) done (see below). "Quoted." Next.');

    expect(sentences).toEqual(['It is (mostly) done (see below).', '"Quoted."', 'Next.']);
  });

  it('returns the whole line as one sentence when it holds no stop', () => {
    expect(sentencesOf('A fragment with no stop')).toEqual(['A fragment with no stop']);
  });
});

describe('renderSlideBody, projected: paragraphs', () => {
  it('shows the first sentence of a paragraph and hands the whole paragraph to the notes', async () => {
    const paragraph = `${LEAD} ${LONG('Second point')} ${LONG('Third point')}`;

    const { html, notes } = await project(`## A slide\n\n${paragraph}\n`);

    expect(html).toContain(`<p>${LEAD}</p>`);
    expect(notes).toEqual([paragraph]);
  });

  it('leaves a paragraph of one sentence whole, and out of the notes', async () => {
    const { html, notes } = await project('## A slide\n\nJust the one sentence.\n');

    expect(html).toContain('<p>Just the one sentence.</p>');
    expect(notes).toEqual([]);
  });

  it('shows the fragments that follow the first sentence: a short sentence is a line of a slide, not narration', async () => {
    const paragraph = `The first point is made at some length, as narration does. Node is the shape. It is the mechanism. ${LONG('The contract')}`;

    const { html, notes } = await project(`## Takeaway\n\n${paragraph}\n`);

    expect(html).toContain('<p>The first point is made at some length, as narration does. Node is the shape. It is the mechanism.</p>');
    expect(notes).toEqual([paragraph]);
  });

  it('lets a slogan lead into the sentence after it, however long, on a slide with nothing else: a slogan alone is a poor slide', async () => {
    const paragraph = `One server is easy. ${LONG('Five is where it gets interesting and it')} ${LONG('A third point')}`;

    const { html, notes } = await project(`## The advanced problem\n\n${paragraph}\n`);

    expect(html).toContain('<p>One server is easy. Five is where it gets interesting and it goes on at some length, as narration does.</p>');
    expect(notes).toEqual([paragraph]);
  });

  it('keeps a slogan alone on a slide that has a list to show: the paragraph is a line among others', async () => {
    const { html } = await project(`## A slide\n\nOne server is easy. ${LONG('Five is where it gets interesting and it')}\n\n- One.\n- Two.\n`);

    expect(html).toContain('<p>One server is easy.</p>');
  });

  it('shows the sentence that carries a long bold span in place of the first: it is the point the author marked', async () => {
    const body = `## The advanced problem\n\nYou already know the basics, and you use them every day. The advanced question is: **which one do you reach for, and when do they compose into one profile?** ${LONG('The wrong shape')}\n`;

    const { html, notes } = await project(body);

    expect(html).toContain('<p>The advanced question is: <strong>which one do you reach for, and when do they compose into one profile?</strong></p>');
    expect(html).not.toContain('You already know the basics');
    expect(notes[0]).toContain('You already know the basics');
    expect(notes[0]).toContain('The wrong shape goes on');
  });

  it('does not take a short bold term for the point of a paragraph', async () => {
    const { html } = await project(`## A slide\n\n${LEAD} A **short term** sits in a second sentence that runs on past a fragment.\n`);

    expect(html).toContain(`<p>${LEAD}</p>`);
  });

  it('writes the notes without the marks of the markdown', async () => {
    const { notes } = await project(`## A slide\n\nThis **bold** first sentence is long enough to be a point. ${LONG('Second `code` point')}\n`);

    expect(notes).toEqual(['This bold first sentence is long enough to be a point. Second code point goes on at some length, as narration does.']);
  });
});

describe('renderSlideBody, projected: quotes', () => {
  it('moves a blockquote to the notes whole', async () => {
    const { html, notes } = await project('## A slide\n\n> ⚠️ **Note:** the second line\n> follows the first.\n');

    expect(html).not.toContain('blockquote');
    expect(notes).toEqual(['⚠️ Note: the second line follows the first.']);
  });
});

describe('renderSlideBody, projected: lists', () => {
  it('shows the first sentence of each item, keeps the list, and hands each whole item to the notes', async () => {
    const body = '## Points\n\n- **Alpha.** Explains alpha at length.\n- **Beta** — beta is short. And has a tail.\n- Gamma is whole.\n';

    const { html, notes } = await project(body);

    expect(html).toContain('<ul><li><strong>Alpha.</strong></li><li><strong>Beta</strong> — beta is short.</li><li>Gamma is whole.</li></ul>');
    expect(notes).toEqual(['Alpha. Explains alpha at length.', 'Beta — beta is short. And has a tail.']);
  });

  it('numbers the items it hands to the notes, and keeps the numbers of the list it draws', async () => {
    const body = '## Rules\n\n1. **One.** First detail.\n2. **Two.** Second detail.\n3. Three is whole.\n';

    const { html, notes } = await project(body);

    expect(html).toBe('<h2>Rules</h2>\n<ol><li><strong>One.</strong></li><li><strong>Two.</strong></li><li>Three is whole.</li></ol>');
    expect(notes).toEqual(['1. One. First detail.', '2. Two. Second detail.']);
  });
});

describe('renderSlideBody, projected: fitting a slide to its word limit', () => {
  const filler = (count: number, stem: string): string => Array.from({ length: count }, (_, at) => `${stem}${at}`).join(' ');
  const item = (label: string, extra: number): string => `- **${label}** — ${filler(extra, label.toLowerCase())}. A tail follows it.`;

  it('keeps the paragraphs of a slide that fits, cut to their leads', async () => {
    const { html } = await project(`## A slide\n\n${LEAD} A tail follows it and runs on past a fragment.\n\n- One.\n- Two.\n`);

    expect(html).toContain(`<p>${LEAD}</p>`);
  });

  it('hands the paragraphs of a slide that is still too wordy to the notes, and keeps its list', async () => {
    const body = ['## Wordy', '', `${filler(30, 'lead')}. A tail.`, '', ...[1, 2, 3, 4].map((n) => item(`Item${n}`, 14))].join('\n');

    const { html, notes } = await project(body);

    expect(html).not.toContain('<p>');
    expect(html).toContain('<li><strong>Item1</strong>');
    expect(notes[0]).toContain('lead0');
    expect(gateWords(html)).toBeLessThanOrEqual(SLIDE_WORD_LIMIT);
  });

  it('keeps the lead of the only paragraph of a slide, however wordy: a slide with nothing else has nothing to fall back on', async () => {
    const body = `## Only a paragraph\n\n${filler(90, 'only')}. A tail follows it and runs on past a fragment.\n`;

    const { html } = await project(body);

    expect(html).toContain('<p>only0 ');
    expect(html).not.toContain('A tail follows');
  });

  it('keeps the first paragraph, and only it, of a slide that is all paragraphs and still too wordy', async () => {
    const body = `## Prose\n\n${filler(40, 'first')}.\n\n${filler(40, 'second')}.\n\n${filler(40, 'third')}.\n`;

    const { html, notes } = await project(body);

    expect(html).toContain('<p>first0 ');
    expect(html).not.toContain('second0');
    expect(html).not.toContain('third0');
    expect(notes).toHaveLength(2);
    expect(notes[0]).toContain('second0');
    expect(notes[1]).toContain('third0');
  });

  it('cuts the items of a slide that is still too wordy to their heads: what comes before the dash, the colon or the semicolon', async () => {
    const body = ['## Menu', '', ...[1, 2, 3, 4, 5, 6].map((n) => `- \`/cmd${n}\` — ${filler(14, `explains${n}x`)}.`)].join('\n');

    const { html, notes } = await project(body);

    expect(html).toContain('<li><code>/cmd1</code></li>');
    expect(html).not.toContain('explains1x0');
    expect(notes).toHaveLength(6);
    expect(notes[0]).toContain('explains1x0');
  });

  it('closes the bold span of a head it cut inside one, so no mark is left open', async () => {
    const body = ['## Menu', '', ...[1, 2, 3, 4, 5, 6].map((n) => `- **Good work ${n}:** ${filler(16, `detail${n}x`)}.`)].join('\n');

    const { html } = await project(body);

    expect(html).toContain('<li><strong>Good work 1</strong></li>');
    expect(html).not.toContain('**');
  });

  it('leaves tables, code and headings as they are, whatever the limit', async () => {
    const body = '## Table\n\n| A | B |\n|---|---|\n| one | two |\n\n```bash\necho one two three\n```\n';

    const { html, notes } = await project(body);

    expect(html).toContain('<table>');
    expect(html).toContain('echo one two three');
    expect(notes).toEqual([]);
  });

  it('does nothing when no notes are collected, so no text is ever dropped', async () => {
    const body = '## A slide\n\nFirst point. Second point.\n\n> A quote.\n\n- **Alpha.** Detail.\n';

    const html = await renderSlideBody(HIGHLIGHTER, body, { project: true });

    expect(html).toContain('<p>First point. Second point.</p>');
    expect(html).toContain('<blockquote>A quote.</blockquote>');
    expect(html).toContain('<li><strong>Alpha.</strong> Detail.</li>');
  });

  it('keeps what a drawing already said in the notes, in the order of the slide, among what it moved itself', async () => {
    const diagrams = { render: (code: string) => (code.includes('BOX') ? { html: '<figure class="diagram"></figure>', absorbs: ['Absorbed lead'] } : null) };
    const closing = `${LEAD} And more follows it and runs on past a fragment.`;
    const body = `## Drawn\n\n\`\`\`\nBOX\n\`\`\`\n\n- Absorbed lead is said by the drawing.\n- **Kept.** Its tail goes.\n\n${closing}\n`;
    const notes: string[] = [];

    const html = await renderSlideBody(HIGHLIGHTER, body, { diagrams, source: 'x.md', notes, project: true });

    expect(notes).toEqual(['Absorbed lead is said by the drawing.', 'Kept. Its tail goes.', closing]);
    expect(html).toContain('<li><strong>Kept.</strong></li>');
    expect(html).toContain(`<p>${LEAD}</p>`);
  });
});

describe('paginateListing: a listing is held to the words of a slide as well as to its height', () => {
  const run = (stem: string, lines: number, perLine: number): string =>
    Array.from({ length: lines }, (_, line) => Array.from({ length: perLine }, (_, at) => `${stem}${line}w${at}`).join(' ')).join('\n');
  const slide = (code: string): string => `## A listing\n\nIntro.\n\n\`\`\`bash\n${code}\n\`\`\`\n\nOutro.`;

  it('cuts a listing of few lines and many words at its blank lines', () => {
    const body = slide(`${run('a', 2, 25)}\n\n${run('b', 2, 25)}`);

    const pages = paginateListing(body);

    expect(pages).toHaveLength(2);
    expect(pages[1]).toContain('## A listing (continued)');
  });

  it('keeps every line of the code, in order', () => {
    const code = `${run('a', 2, 25)}\n\n${run('b', 2, 25)}\n\n${run('c', 2, 25)}`;

    const pages = paginateListing(slide(code));

    const kept = pages.flatMap((page) => (page.match(/```bash\n([\s\S]*?)\n```/)?.[1] ?? '').split('\n').filter((line) => line.trim() !== ''));
    expect(kept).toEqual(code.split('\n').filter((line) => line.trim() !== ''));
  });

  it('leaves a listing of few words as it is', () => {
    const body = slide(run('a', 6, 4));

    expect(paginateListing(body)).toEqual([body]);
  });

  it('holds a page to the slide limit', () => {
    const pages = paginateListing(slide(`${run('a', 2, 25)}\n\n${run('b', 2, 25)}\n\n${run('c', 2, 25)}`));

    for (const page of pages) expect(gateWords(page.match(/```bash\n([\s\S]*?)\n```/)?.[1] ?? '')).toBeLessThanOrEqual(MAX_LISTING_WORDS);
  });
});

describe('the declared reference slides', () => {
  it('names the compatibility matrix of M6 as a reference slide, with a reason', () => {
    const reason = referenceReason('60-module-6.md', '## WSL caveat — this is the Lab 14 compatibility matrix\n\n| a | b |\n|---|---|\n| c | d |');

    expect(reason).toMatch(/reference matrix/);
  });

  it('names no other slide', () => {
    expect(referenceReason('60-module-6.md', '## The cycle in commands\n\n- x')).toBe('');
    expect(referenceReason('10-module-1.md', '## WSL caveat — this is the Lab 14 compatibility matrix')).toBe('');
  });
});

describe('the deck the build writes: every slide fits its word limit', () => {
  interface Drawn { source: string; body: string; cls: string; html: string; notes: string[]; full: string; fullNotes: string[] }
  let drawn: Drawn[];

  beforeAll(async () => {
    const kit = await loadDiagramKit();
    if (kit === null) throw new Error('the diagram kit did not load');
    drawn = [];
    for (const slide of loadSlideSources() as Array<{ source: string; body: string; cls: string }>) {
      const notes: string[] = [];
      const fullNotes: string[] = [];
      const html = await renderSlideBody(HIGHLIGHTER, slide.body, { diagrams: kit, source: slide.source, notes, project: slide.cls !== 'cover' });
      const full = await renderSlideBody(HIGHLIGHTER, slide.body, { diagrams: kit, source: slide.source, notes: fullNotes });
      drawn.push({ ...slide, html, notes, full, fullNotes });
    }
  }, 60_000);

  it('shows no slide with more words than the density gate allows, but those declared reference slides', () => {
    const over = drawn
      .filter((slide) => referenceReason(slide.source, slide.body) === '' && gateWords(slide.html) > 90)
      .map((slide) => `${slide.source}: ${slide.body.split('\n')[0]} (${gateWords(slide.html)} words)`);

    expect(over).toEqual([]);
  });

  it('holds every slide that is not a reference to the limit it is cut to, but where only a table, a listing or a drawing is left to cut', () => {
    const over = drawn
      .filter((slide) => slide.cls !== 'cover' && referenceReason(slide.source, slide.body) === '' && gateWords(slide.html) > SLIDE_WORD_LIMIT)
      .filter((slide) => !/<(?:pre|table|figure)\b/.test(slide.html))
      .map((slide) => `${slide.source}: ${slide.body.split('\n')[0]} (${gateWords(slide.html)} words)`);

    expect(over).toEqual([]);
  });

  it('declares a reference slide only where the slide is over the limit without it', () => {
    const declared = drawn.filter((slide) => referenceReason(slide.source, slide.body) !== '');

    expect(declared.length).toBeGreaterThan(0);
    expect(declared.length).toBeLessThanOrEqual(2);
    for (const slide of declared) expect(gateWords(slide.html), slide.body.split('\n')[0]).toBeGreaterThan(90);
  });

  it('loses nothing: every word of a slide as the source writes it is on the slide or in its notes', () => {
    const lost: string[] = [];
    for (const slide of drawn) {
      const before = tally(`${textOf(slide.full)} ${slide.fullNotes.join(' ')}`);
      const after = tally(`${textOf(slide.html)} ${slide.notes.join(' ')}`);
      for (const [word, count] of before) {
        if ((after.get(word) ?? 0) < count) lost.push(`${slide.source} "${slide.body.split('\n')[0].slice(0, 40)}": ${word} (${count} before, ${after.get(word) ?? 0} after)`);
      }
    }

    expect(lost).toEqual([]);
  });

  it('gives the cover to the room as written', () => {
    const cover = drawn.find((slide) => slide.cls === 'cover');

    expect(cover?.html).toBe(cover?.full);
    expect(cover?.notes).toEqual([]);
  });

  it('keeps the advanced question of M1, M3 and M4 on the slide that poses it', () => {
    const opener = (source: string) => drawn.find((slide) => slide.source === source && slide.body.includes('## The advanced problem'));

    expect(opener('10-module-1.md')?.html).toContain('which one do you reach for when');
    expect(opener('30-module-3.md')?.html).toContain('when you need five roles on one task');
    expect(opener('40-module-4.md')?.html).toContain('when does it earn its slot');
  });
});
