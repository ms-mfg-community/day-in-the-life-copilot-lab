#!/usr/bin/env node
// Phase 2 (wave 2) — Reveal.js workshop deck builder.
//
// Reads every workshop/slides/*.md (sorted), splits each file into slides
// on lines containing only `---`, renders a minimal markdown subset plus
// Shiki-highlighted code blocks, and emits a Reveal.js-scaffolded
// workshop/dist/index.html that self-hosts reveal.js under
// workshop/dist/reveal/. Links workshop/styles/theme.css for branding.
//
// A code block that draws a diagram in box characters, or a directory tree in
// branch characters, is not code to read: it is drawn. The drawings are the
// ones the Teaching SPA shows, described in workshop/spa/content/diagrams.json
// and written by the shared kit under workshop/spa/src/content/ (diagram-kit.mjs
// for the markup, diagram-kit.css for the look, diagram-runtime.mjs for what a
// click or a key does). The page carries that stylesheet and that one function,
// so the deck needs nothing it was not built with.
//
// A slide file is written for two readers: the Teaching SPA, which shows all of it, and this deck, which is projected. The deck
// shows a slide's headings, drawings, code and tables, and the lead of each point; the rest of the slide's prose is the presenter's,
// and goes whole to the slide's speaker notes (see "What a slide shows" below). The slide files themselves are never cut.
//
// Degrades gracefully: if reveal.js is not available under node_modules
// (offline harness) the build falls back to a CDN script tag and prints
// a warning to stderr so V.1 / V.2 don't fail. Shiki failures per-block
// fall back to an escaped <pre><code> so a rare language can't kill the
// build. The same goes for the diagram kit: where it is not there (this
// script copied on its own), the blocks stay as code.

import {
  readdirSync, readFileSync, mkdirSync, writeFileSync, rmSync, existsSync,
  copyFileSync, statSync, realpathSync,
} from 'node:fs';
import { join, dirname, resolve, basename } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, '..', '..');
const SLIDES_DIR = join(REPO_ROOT, 'workshop', 'slides');
const DIST_DIR = join(REPO_ROOT, 'workshop', 'dist');
const OUT_FILE = join(DIST_DIR, 'index.html');
const REVEAL_OUT = join(DIST_DIR, 'reveal');
const REVEAL_SRC = join(REPO_ROOT, 'node_modules', 'reveal.js', 'dist');
const CURRICULUM = join(REPO_ROOT, 'workshop', 'curriculum.md');
const DIAGRAM_KIT_DIR = join(REPO_ROOT, 'workshop', 'spa', 'src', 'content');
const DIAGRAM_SPECS = join(REPO_ROOT, 'workshop', 'spa', 'content', 'diagrams.json');
const DECK_SEGMENTS = join(REPO_ROOT, 'workshop', 'spa', 'content', 'deck.json');

const REVEAL_CDN = 'https://cdn.jsdelivr.net/npm/reveal.js@5';
const DEFAULT_TITLE = 'Day in the Life — GitHub Copilot Lab';
const SHIKI_THEME = 'github-light';
const SHIKI_LANGS = [
  'bash', 'javascript', 'typescript', 'json', 'yaml',
  'csharp', 'markdown', 'text', 'html', 'css', 'python',
];

// What a projected slide holds, counted as the density gate counts words. The gate fails a slide at 90; this sits a margin under it,
// so a slide that reads a few words longer to the gate than to this count still passes, and a source edited by a few words does not
// tip one over. A listing is held to the same number of words, as well as to its height (MAX_LISTING_LINES).
const SLIDE_WORD_LIMIT = 75;
const MAX_LISTING_WORDS = SLIDE_WORD_LIMIT;

function escapeHtml(s) {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// The inline marks a slide's markdown uses: `code`, [links](url), **bold** and *italic*. A code span is set aside before the others
// are read, so a mark inside it (`**/*.md`) stays text. An italic mark opens after a space or a punctuation mark and closes before
// one, and holds no space just inside it: `2 * 3 * 4` is arithmetic, `*and*` is emphasis. A link to a web address is a link; a link
// to a file of the repository (../../labs/lab27.md) is its text, because a deck that is shown on its own has nowhere to take it.
const ITALIC = /(^|[^*\w])\*([^*\s](?:[^*]*[^*\s])?)\*(?![*\w])/g;
const LINK = /\[([^\]]+)\]\(([^)\s]+)\)/g;
const AUTOLINK = /&lt;(https?:\/\/[^\s&]+)&gt;/g;
const ANCHOR = (href, text) => `<a href="${href}" target="_blank" rel="noopener noreferrer">${text}</a>`;

function renderInline(line) {
  const spans = [];
  let out = escapeHtml(line).replace(/`([^`]+)`/g, (_, code) => {
    spans.push(`<code>${code}</code>`);
    return `\u0000${spans.length - 1}\u0000`;
  });
  out = out.replace(LINK, (_, text, target) => (/^https?:\/\//.test(target) ? ANCHOR(target, text) : text));
  out = out.replace(AUTOLINK, (_, address) => ANCHOR(address, address));
  out = out.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  out = out.replace(ITALIC, '$1<em>$2</em>');
  return out.replace(/\u0000(\d+)\u0000/g, (_, index) => spans[Number(index)]);
}

async function renderCodeBlock(highlighter, lang, code) {
  const resolved = lang && SHIKI_LANGS.includes(lang) ? lang : 'text';
  try {
    const html = highlighter.codeToHtml(code, {
      lang: resolved,
      theme: SHIKI_THEME,
    });
    // Shiki emits <pre class="shiki ..."><code>...</code></pre>. Tag the
    // original language on the wrapper so the theme's language-label CSS
    // rule can pick it up.
    const langAttr = lang ? ` data-lang="${escapeHtml(lang)}"` : '';
    return html.replace(/^<pre([^>]*)>/, `<pre$1${langAttr}>`);
  } catch (err) {
    process.stderr.write(
      `shiki: falling back to plain <pre> for lang="${lang}" (${err.message})\n`,
    );
    const cls = lang ? ` class="language-${escapeHtml(lang)}"` : '';
    return `<pre${cls}><code>${escapeHtml(code)}</code></pre>`;
  }
}

/**
 * The plain words of a markdown line, for a speaker's notes: the emphasis and code marks go, the words stay.
 */
function plainWords(line) {
  const spans = [];
  return line
    .replace(/`([^`]+)`/g, (_, code) => {
      spans.push(code);
      return `\u0000${spans.length - 1}\u0000`;
    })
    .replace(LINK, '$1')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(ITALIC, '$1$2')
    .replace(/\u0000(\d+)\u0000/g, (_, index) => spans[Number(index)])
    .replace(/\s+/g, ' ')
    .trim();
}

// A table of the markdown a slide is written in: a row of cells between pipes, then a row of dashes under it.
const TABLE_ROW = /^\s*\|.*\|\s*$/;
const TABLE_RULE = /^\s*\|(?:\s*:?-{2,}:?\s*\|)+\s*$/;
const startsTable = (lines, at) => TABLE_ROW.test(lines[at]) && at + 1 < lines.length && TABLE_RULE.test(lines[at + 1]);

/** The cells of a table row. A pipe inside a code span, or written \|, is text, not the end of a cell. */
function splitCells(row) {
  const cells = [];
  const inner = row.trim().replace(/^\|/, '').replace(/\|$/, '');
  let cell = '';
  let code = false;
  for (let at = 0; at < inner.length; at += 1) {
    const ch = inner[at];
    if (ch === '`') code = !code;
    if (ch === '|' && !code && inner[at - 1] !== '\\') {
      cells.push(cell.trim());
      cell = '';
    } else {
      cell += ch;
    }
  }
  cells.push(cell.trim());
  return cells.map((text) => text.replace(/\\\|/g, '|'));
}

// A numbered line. The slides write their numbered lists one item to a line, with no indented continuation.
const ORDERED_ITEM = /^(\d+)\.\s+/;

/**
 * One item of a list, read from line `at`: its first line without the marker, and the indented lines right under it that go on
 * with it (the markdown of a slide wraps a long item at its margin). `next` is the line after the item.
 */
function readItem(lines, at, marker) {
  let text = lines[at].replace(marker, '');
  let next = at + 1;
  while (next < lines.length && /^\s+\S/.test(lines[next]) && !/^\s*(?:-|\d+\.)\s+/.test(lines[next])) {
    text += ` ${lines[next].trim()}`;
    next += 1;
  }
  return { text, next };
}

// ---------------------------------------------------------------------------------------------------------------------------------
// What a slide shows, and what the presenter keeps
//
// A projected slide carries its headings, its drawings, its code and its tables, and the lead of each point: a paragraph's first
// sentence (or the sentence the author set in bold as the point), an item's first sentence. What it leaves out is the presenter's,
// and goes whole to the slide's speaker notes, which are Reveal's `data-notes` and not an `<aside class="notes">`: the density gate
// counts every text node of a section, an aside's included, and an attribute is not one. A slide that is still over SLIDE_WORD_LIMIT
// lets go of more, a level at a time (see showBlock). Nothing is dropped: whatever the slide does not show, its notes hold.
// ---------------------------------------------------------------------------------------------------------------------------------

const WORD = /[A-Za-z0-9][A-Za-z0-9\-\u2019'.]*/g;
const countWords = (text) => (text.match(WORD) ?? []).length;

/**
 * The words of a rendered slide that the density gate counts: every text node, an svg's and a style's apart, with an entity read as
 * the character it stands for.
 */
function visibleWords(html) {
  return countWords(
    html
      .replace(/<(svg|style)\b[\s\S]*?<\/\1>/g, ' ')
      .replace(/<[^>]*>/g, ' ')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&amp;/g, '&'),
  );
}

/** A line with its code spans set aside, so a stop or a dash inside one (`labs/lab19.md`, `1.0`) ends nothing; `restore` puts them back. */
function withoutCode(text) {
  const spans = [];
  const masked = text.replace(/`[^`]*`/g, (span) => {
    spans.push(span);
    return `\u0000${spans.length - 1}\u0000`;
  });
  return { masked, restore: (part) => part.replace(/\u0000(\d+)\u0000/g, (_, index) => spans[Number(index)]) };
}

// A sentence ends at a stop, with the mark that closes a span or a bracket after it, when a space follows and the next word opens with a
// capital letter, a code span, a bold or italic mark or a bracket; or at a period, when a lower-case word follows (`drive. tmux-orchestrator
// is`): a stop before a lower-case word after `!` or `?` is a quotation or a continuation, and is not an end. "e.g." and "i.e." in the
// middle of a clause end nothing.
const SENTENCE_STOP = /(?:[.!?](?:\*{1,2}|["')\]\u201D]+)?(?=\s+[A-Z`\u0000*[(\u201C"])|\.(?:\*{1,2}|\))?(?=\s+[a-z]))/g;
const ABBREVIATION = /(?:^|[\s(])(?:e\.g|i\.e|vs|etc|cf)\.$/i;

/** The sentences of a line of slide markdown. A bold label that ends in a stop (`**Cost.** Hooks pay on every turn.`) is one of its own. */
function sentencesOf(text) {
  const { masked, restore } = withoutCode(text);
  const sentences = [];
  let from = 0;
  for (const stop of masked.matchAll(SENTENCE_STOP)) {
    const end = stop.index + stop[0].length;
    if (ABBREVIATION.test(masked.slice(from, stop.index + 1))) continue;
    sentences.push(masked.slice(from, end));
    from = end;
  }
  sentences.push(masked.slice(from));
  return sentences.map((sentence) => restore(sentence).trim()).filter((sentence) => sentence !== '');
}

// A bold span of this many words is not a term but a sentence the author set in bold: the point of the paragraph.
const POINT_BOLD_WORDS = 8;
const boldWords = (sentence) => Math.max(0, ...[...withoutCode(sentence).masked.matchAll(/\*\*(.+?)\*\*/g)].map((span) => countWords(span[1])));
// A sentence of this many words or fewer is a line of a slide, a fragment; a longer one is narration, which the presenter says.
const FRAGMENT_WORDS = 8;

/**
 * What a slide shows of a paragraph: the sentence that carries the point the author set in bold, else its first sentence, and the
 * fragments that follow it. On a slide with nothing else to show (`bare`) a fragment also leads into the sentence after it: a slogan
 * such as `One server is easy.` is a poor slide without what it promises.
 */
function paragraphLead(text, bare) {
  const sentences = sentencesOf(text);
  const from = Math.max(0, sentences.findIndex((sentence) => boldWords(sentence) >= POINT_BOLD_WORDS));
  let to = from + 1;
  if (bare && countWords(sentences[from] ?? '') <= FRAGMENT_WORDS) to += 1;
  while (to < sentences.length && countWords(sentences[to]) <= FRAGMENT_WORDS) to += 1;
  return sentences.slice(from, to).join(' ');
}

/** What a slide shows of a list item: its first sentence. */
const itemLead = (text) => sentencesOf(text)[0] ?? '';

/** The head of a list item: its lead, cut where it turns to explain, at a dash, a colon or a semicolon. A bold span cut open is closed. */
function itemHead(text) {
  const lead = itemLead(text);
  const { masked, restore } = withoutCode(lead);
  const turn = masked.search(/\s\u2014\s|[:;]\**\s/);
  if (turn <= 0) return lead;
  const head = restore(masked.slice(0, turn)).trim();
  return (head.match(/\*\*/g) ?? []).length % 2 === 1 ? `${head}**` : head;
}

// The blocks that are what a slide has to show, once its paragraphs are gone.
const BODY_KINDS = new Set(['ul', 'ol', 'table', 'code', 'figure', 'img']);

/**
 * A block of a slide at a level, as its markup and the lines it hands to the speaker notes (a whole paragraph, quote or item,
 * whatever of it the slide still shows, so the presenter has it as written). Level 0 is the slide as written, 1 the lead of each
 * point and no quotes, 2 no paragraphs either (but `keep`, the one a slide with nothing else to show cannot do without), 3 each
 * item cut to its head.
 */
function showBlock(block, level, keep) {
  switch (block.kind) {
    case 'note':
      return { html: '', moved: [plainWords(block.text)] };
    case 'p': {
      const text = level === 0 ? block.text : level >= 2 && block !== keep ? '' : paragraphLead(block.text, block === keep);
      return { html: text ? `<p>${renderInline(text)}</p>` : '', moved: text === block.text ? [] : [plainWords(block.text)] };
    }
    case 'quote':
      return level === 0
        ? { html: `<blockquote>${block.lines.map(renderInline).join('<br>')}</blockquote>`, moved: [] }
        : { html: '', moved: [plainWords(block.lines.join(' '))] };
    case 'ul':
    case 'ol': {
      const ordered = block.kind === 'ol';
      const moved = [];
      const shown = [];
      for (const item of block.items) {
        const text = item.absorbed ? '' : level === 0 ? item.text : level >= 3 ? itemHead(item.text) : itemLead(item.text);
        if (text !== item.text) moved.push(ordered ? `${item.number}. ${plainWords(item.text)}` : plainWords(item.text));
        if (text !== '') shown.push({ number: item.number, text });
      }
      if (shown.length === 0) return { html: '', moved };
      if (!ordered) return { html: `<ul>${shown.map((item) => `<li>${renderInline(item.text)}</li>`).join('')}</ul>`, moved };
      // A numbered list keeps its numbers, whichever of its items went to the notes: the list starts at the first number left, and an
      // item whose number is not the next one says so.
      let next = null;
      const items = shown.map((item) => {
        const value = next !== null && item.number !== next ? ` value="${item.number}"` : '';
        next = item.number + 1;
        return `<li${value}>${renderInline(item.text)}</li>`;
      });
      return { html: `<ol${shown[0].number !== 1 ? ` start="${shown[0].number}"` : ''}>${items.join('')}</ol>`, moved };
    }
    default:
      return { html: block.html, moved: [] };
  }
}

/** The blocks of a slide as markup, and their notes appended to `notes`: at the lowest level at which the slide fits, if it is projected. */
function composeBlocks(blocks, { notes, project }) {
  // A slide with a list, a table, code or a drawing to show can do without its paragraphs; one with nothing else keeps the first.
  const hasBody = blocks.some((block) => BODY_KINDS.has(block.kind) && showBlock(block, 1, null).html !== '');
  const keep = hasBody ? null : (blocks.find((block) => block.kind === 'p') ?? null);
  let level = 0;
  if (project && notes) {
    level = [1, 2, 3].find((candidate) => visibleWords(blocks.map((block) => showBlock(block, candidate, keep).html).join('\n')) <= SLIDE_WORD_LIMIT) ?? 3;
  }
  const out = [];
  for (const block of blocks) {
    const { html, moved } = showBlock(block, level, keep);
    if (html) out.push(html);
    if (notes) notes.push(...moved);
  }
  return out.join('\n');
}

// A slide that is a reference and not an argument: its table is the slide, and cut in pieces it would compare nothing. It stays whole and
// says so, in the section's `data-density-exempt`, which the density gate reads: the slide is reported as exempt, with this reason, and
// its words are not counted. The slides are named here, by file and by the opening of the heading, so that a slide which is merely too
// wordy fails the gate and is not excused by this one.
const REFERENCE_SLIDES = [
  { source: '60-module-6.md', heading: 'WSL caveat', reason: 'reference matrix: the Lab 14 compatibility table is the slide' },
];

/** Why a slide is a reference slide, or '' when it is not. */
function referenceReason(source, body) {
  const heading = (body.match(/^#{1,4}\s+(.*)$/m) ?? [])[1] ?? '';
  return REFERENCE_SLIDES.find((slide) => slide.source === source && heading.startsWith(slide.heading))?.reason ?? '';
}

async function renderSlideBody(highlighter, body, options = {}) {
  // `options.diagrams` draws the blocks the shared diagram kit knows (see loadDiagramKit); `options.source` is the slide file
  // the body came from, which says which diagrams may match it. Without them every fenced block is code.
  //
  // A drawing may say that what follows it says what its nodes already say (`absorbs`, in diagrams.json: the opening words of a
  // bullet, a numbered item or a paragraph). On a projected slide the room is not asked to read a picture and its caption both:
  // those blocks are not drawn, and are handed to `options.notes` (an array) for the slide's speaker notes, where the presenter
  // has them. Nothing is dropped.
  //
  // `options.project` writes the slide as the room is shown it (see "What a slide shows"): the lead of each point, the rest of its
  // prose handed whole to `options.notes`. Without `notes` nothing collects what is left out, so nothing is left out.
  const { diagrams = null, source = '', notes = null, project = false } = options;
  const lines = body.replace(/\r\n/g, '\n').split('\n');
  const blocks = [];
  let heading = '';
  let absorbing = new Set();
  // Does a block the drawing has already said begin with `text`? Only when something collects the notes, so that no text is
  // ever dropped.
  const absorbed = (text) => {
    if (!notes || absorbing.size === 0) return false;
    const plain = plainWords(text).toLowerCase();
    return [...absorbing].some((lead) => plain.startsWith(lead));
  };
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];

    const fence = line.match(/^```(\S*)\s*$/);
    if (fence) {
      const lang = fence[1] || '';
      const buf = [];
      i += 1;
      while (i < lines.length && !/^```\s*$/.test(lines[i])) {
        buf.push(lines[i]);
        i += 1;
      }
      i += 1;
      const code = buf.join('\n');
      const drawn = diagrams ? diagrams.render(code, source, heading) : null;
      absorbing = new Set(((drawn && drawn.absorbs) || []).map((lead) => plainWords(lead).toLowerCase()));
      blocks.push(drawn ? { kind: 'figure', html: drawn.html } : { kind: 'code', html: await renderCodeBlock(highlighter, lang, code) });
      continue;
    }

    const h = line.match(/^(#{1,4})\s+(.*)$/);
    if (h) {
      heading = h[2].replace(/[`*]/g, '').trim();
      absorbing = new Set();
      blocks.push({ kind: 'heading', html: `<h${h[1].length}>${renderInline(h[2])}</h${h[1].length}>` });
      i += 1;
      continue;
    }

    if (/^-\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^-\s+/.test(lines[i])) {
        const { text: item, next } = readItem(lines, i, /^-\s+/);
        items.push({ text: item, absorbed: absorbed(item) });
        i = next;
      }
      blocks.push({ kind: 'ul', items });
      continue;
    }

    if (ORDERED_ITEM.test(line)) {
      const items = [];
      while (i < lines.length && ORDERED_ITEM.test(lines[i])) {
        const number = Number(lines[i].match(ORDERED_ITEM)[1]);
        const { text: item, next: after } = readItem(lines, i, ORDERED_ITEM);
        items.push({ text: item, number, absorbed: absorbed(item) });
        i = after;
      }
      blocks.push({ kind: 'ol', items });
      continue;
    }

    if (startsTable(lines, i)) {
      const head = splitCells(lines[i]);
      i += 2;
      const rows = [];
      while (i < lines.length && TABLE_ROW.test(lines[i])) {
        rows.push(splitCells(lines[i]));
        i += 1;
      }
      const cells = (tag, row) => `<tr>${row.map((cell) => `<${tag}>${renderInline(cell)}</${tag}>`).join('')}</tr>`;
      blocks.push({ kind: 'table', html: `<table><thead>${cells('th', head)}</thead><tbody>${rows.map((row) => cells('td', row)).join('')}</tbody></table>` });
      continue;
    }

    const img = line.match(/^!\[([^\]]*)\]\(([^)]+)\)\s*$/);
    if (img) {
      blocks.push({ kind: 'img', html: `<img src="${escapeHtml(img[2])}" alt="${escapeHtml(img[1])}">` });
      i += 1;
      continue;
    }

    if (line.trim() === '') { i += 1; continue; }

    // Blockquote.
    if (/^>\s?/.test(line)) {
      const quoted = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) {
        quoted.push(lines[i].replace(/^>\s?/, ''));
        i += 1;
      }
      blocks.push({ kind: 'quote', lines: quoted });
      continue;
    }

    const para = [line];
    i += 1;
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !/^#{1,4}\s+/.test(lines[i]) &&
      !/^```/.test(lines[i]) &&
      !/^-\s+/.test(lines[i]) &&
      !/^1\.\s+/.test(lines[i]) &&
      !startsTable(lines, i) &&
      !/^>\s?/.test(lines[i])
    ) {
      para.push(lines[i]);
      i += 1;
    }
    blocks.push({ kind: absorbed(para.join(' ')) ? 'note' : 'p', text: para.join(' ') });
  }
  return composeBlocks(blocks, { notes, project });
}

// A Windows checkout with core.autocrlf=true gives every slide file CRLF line
// endings. The frontmatter fence and the `---` slide separators are matched as
// LF text, so every read below normalizes CRLF to LF first.
function stripFrontmatter(raw) {
  const text = raw.replace(/\r\n/g, '\n');
  if (!text.startsWith('---\n')) return text;
  const end = text.indexOf('\n---\n', 4);
  if (end === -1) return text;
  return text.slice(end + 5);
}

function classifySlide(sourceFile, body) {
  if (sourceFile === '00-cover.md') return 'cover';
  // Divider heuristic: a single `#` heading and ≤ 8 non-blank lines,
  // with no body content beyond headings / blank lines.
  const nonBlank = body.split('\n').filter((l) => l.trim() !== '');
  if (nonBlank.length > 8) return '';
  const headings = nonBlank.filter((l) => /^#{1,4}\s+/.test(l));
  if (headings.length === 1 && headings.length === nonBlank.length) {
    return 'divider';
  }
  return '';
}

/**
 * The screens of a slide file's body: it is cut at each line that is only `---`, except inside a fenced code block, where such a
 * line is part of the code (the front matter of an agent or a workflow file, shown as an example) and cutting there would split
 * the listing across three slides.
 */
function splitScreens(body) {
  const screens = [];
  let current = [];
  let fenced = false;
  for (const line of body.split('\n')) {
    if (/^```/.test(line)) fenced = !fenced;
    if (!fenced && line === '---') {
      screens.push(current.join('\n'));
      current = [];
    } else {
      current.push(line);
    }
  }
  screens.push(current.join('\n'));
  return screens;
}

// What a 1080px stage holds of a listing, set at the theme's code size, under its heading and a short intro. A listing that is
// taller than this does not fit its slide; it continues on the next. A listing of few lines and many words is as much to read, so
// it is held to MAX_LISTING_WORDS as well.
const MAX_LISTING_LINES = 20;

/**
 * The slides a screen of markdown becomes. Nearly always one. A listing taller or wordier than a slide continues on the next: its
 * code is cut at its blank lines into pages of at most MAX_LISTING_LINES lines and MAX_LISTING_WORDS words (a run with no blank line
 * in it is cut where it must be, by its lines), the heading is repeated on the pages after the first, marked as a continuation, and
 * what followed the listing goes with the last page. No line of code is dropped.
 */
function paginateListing(body) {
  const lines = body.split('\n');
  const open = lines.findIndex((line) => /^```\S*\s*$/.test(line));
  const close = open < 0 ? -1 : lines.findIndex((line, at) => at > open && /^```\s*$/.test(line));
  if (open < 0 || close < 0) return [body];
  const code = lines.slice(open + 1, close).join('\n');
  if (close - open - 1 <= MAX_LISTING_LINES && countWords(code) <= MAX_LISTING_WORDS) return [body];
  // A block of box-drawing text is a diagram or a tree, which is drawn whole, not a listing to continue.
  if (/[┌┐└┘├┤┬┴┼│─▲▼▶◀]/.test(code)) return [body];

  // The runs of code between blank lines, then packed into pages a run at a time.
  const runs = [];
  let run = [];
  for (const line of lines.slice(open + 1, close)) {
    if (line.trim() === '') {
      if (run.length > 0) runs.push(run);
      run = [];
    } else {
      run.push(line);
    }
  }
  if (run.length > 0) runs.push(run);

  const pages = [];
  let page = [];
  let used = 0;
  let spoken = 0;
  for (const whole of runs) {
    for (let at = 0; at < whole.length; at += MAX_LISTING_LINES) {
      const part = whole.slice(at, at + MAX_LISTING_LINES);
      const needed = used + (page.length > 0 ? 1 : 0) + part.length;
      const words = countWords(part.join('\n'));
      if (page.length > 0 && (needed > MAX_LISTING_LINES || spoken + words > MAX_LISTING_WORDS)) {
        pages.push(page);
        page = [];
        used = 0;
        spoken = 0;
      }
      used += (page.length > 0 ? 1 : 0) + part.length;
      spoken += words;
      page.push(part);
    }
  }
  if (page.length > 0) pages.push(page);

  const head = lines.slice(0, open);
  const heading = head.find((line) => /^#{1,4}\s+/.test(line));
  const tail = lines.slice(close + 1);
  return pages.map((runsOfPage, index) => {
    const listing = [lines[open], ...runsOfPage.map((part) => part.join('\n')).join('\n\n').split('\n'), '```'];
    const before = index === 0 ? head : heading ? [`${heading} (continued)`, ''] : [];
    return [...before, ...listing, ...(index === pages.length - 1 ? tail : [])].join('\n');
  });
}

function loadSlideSources(slidesDir = SLIDES_DIR) {
  const files = readdirSync(slidesDir)
    .filter((f) => f.endsWith('.md'))
    .sort();
  const slides = [];
  for (const f of files) {
    const raw = readFileSync(join(slidesDir, f), 'utf8').replace(/\r\n/g, '\n');
    const body = stripFrontmatter(raw);
    const chunks = splitScreens(body);
    for (const chunk of chunks) {
      const trimmed = chunk.trim();
      if (!trimmed) continue;
      for (const page of paginateListing(trimmed)) {
        const text = page.trim();
        slides.push({ source: f, body: text, cls: classifySlide(f, text) });
      }
    }
  }
  return slides;
}

function readWorkshopTitle(curriculumPath = CURRICULUM) {
  if (!existsSync(curriculumPath)) return DEFAULT_TITLE;
  const raw = readFileSync(curriculumPath, 'utf8').replace(/\r\n/g, '\n');
  if (!raw.startsWith('---\n')) return DEFAULT_TITLE;
  const end = raw.indexOf('\n---\n', 4);
  if (end === -1) return DEFAULT_TITLE;
  const fm = raw.slice(4, end);
  const m = fm.match(/^title:\s*(.+)$/m);
  if (!m) return DEFAULT_TITLE;
  return m[1].trim().replace(/^["']|["']$/g, '');
}

function copyRevealAssets() {
  if (!existsSync(REVEAL_SRC)) return false;
  mkdirSync(REVEAL_OUT, { recursive: true });
  const files = [
    ['reveal.js', 'reveal.js'],
    ['reveal.css', 'reveal.css'],
    ['reset.css', 'reset.css'],
    ['plugin/notes.js', 'notes.js'],
  ];
  let copied = 0;
  for (const [src, dst] of files) {
    const s = join(REVEAL_SRC, src);
    if (!existsSync(s)) continue;
    try {
      if (!statSync(s).isFile()) continue;
      copyFileSync(s, join(REVEAL_OUT, dst));
      copied += 1;
    } catch (err) {
      process.stderr.write(`reveal: could not copy ${src}: ${err.message}\n`);
    }
  }
  return copied >= 2; // need at least reveal.js + reveal.css
}

/**
 * The shared diagram kit and the descriptions it draws, as the slides use them; null, with a warning, where they are not there.
 * A block of a slide is drawn when a description names the slide's module and the block holds its phrase, or when it is a
 * directory tree drawn in branch characters: the rules the Teaching SPA draws by (workshop/spa/src/content/diagrams.ts).
 */
async function loadDiagramKit({ kitDir = DIAGRAM_KIT_DIR, specsPath = DIAGRAM_SPECS, deckPath = DECK_SEGMENTS } = {}) {
  try {
    const kit = await import(pathToFileURL(join(kitDir, 'diagram-kit.mjs')).href);
    const runtime = await import(pathToFileURL(join(kitDir, 'diagram-runtime.mjs')).href);
    const specs = JSON.parse(readFileSync(specsPath, 'utf8')).diagrams;
    const deck = JSON.parse(readFileSync(deckPath, 'utf8'));
    // The page carries the stylesheet and the one function of behavior, both with LF line endings whatever the checkout has.
    const css = readFileSync(join(kitDir, 'diagram-kit.css'), 'utf8').replace(/\r\n/g, '\n');
    const behavior = runtime.bindFigure.toString().replace(/\r\n/g, '\n');
    if (/<\/script/i.test(behavior)) throw new Error('the diagram runtime holds a script end tag');
    const moduleOf = new Map(deck.segments.map((segment) => [basename(segment.slideSource), segment.id]));
    let trees = 0;
    const drawn = { flows: 0, trees: 0 };
    return {
      css,
      behavior,
      drawn,
      /** The drawing of a fenced block's text (`{ html, absorbs }`), or null when the block is code. */
      render(code, source, heading = '') {
        const segment = moduleOf.get(source);
        const spec = specs.find((candidate) => candidate.segment === segment && code.includes(candidate.match));
        if (spec) {
          drawn.flows += 1;
          // A slide is looked at from across a room: a node shows its name and one line, and says the rest when it is chosen.
          return { html: kit.renderFlow(spec, { density: 'lean', caption: false }), absorbs: spec.absorbs ?? [] };
        }
        if (kit.isTreeText(code)) {
          trees += 1;
          drawn.trees += 1;
          const label = heading ? `File tree: ${heading}` : 'File tree';
          return { html: kit.renderTree(kit.parseTree(code), { idPrefix: `tree-${trees}`, label }), absorbs: [] };
        }
        return null;
      },
    };
  } catch (err) {
    process.stderr.write(`diagrams: kit unavailable (${err.message}); box-drawing blocks will stay as code\n`);
    return null;
  }
}

function renderDeck({ slides, title, selfHosted, diagrams = null }) {
  // Every section carries the `slide` class, with `cover` / `divider` beside it where the slide is one. The deck-density
  // gate measures `<section class="slide">` only: a deck on another selector is reported as unmeasured, not as clean.
  const sections = slides
    .map((s, idx) => {
      const cls = s.cls ? `slide ${s.cls}` : 'slide';
      // What a drawing already says (see renderSlideBody) is the presenter's: Reveal's speaker view shows `data-notes`. Reveal hands
      // the attribute's value to the view as HTML (it sets `innerHTML`), so each line of it is escaped once as text and the lines
      // are joined with <br>, then the whole is escaped again as the attribute value it is: a `<name>` or an `&` in a line shows as
      // typed, and the lines of the notes stay lines.
      const notes = s.notes && s.notes.length > 0 ? ` data-notes="${escapeHtml(s.notes.map(escapeHtml).join('<br>'))}"` : '';
      // A reference slide says so (see REFERENCE_SLIDES): the density gate reads the attribute and reports the slide as exempt.
      const exempt = s.exempt ? ` data-density-exempt="${escapeHtml(s.exempt)}"` : '';
      return `<section class="${cls}" data-source="${escapeHtml(s.source)}" data-slide="${idx + 1}"${exempt}${notes}>\n${s.html}\n</section>`;
    })
    .join('\n');

  const headTags = selfHosted
    ? `<link rel="stylesheet" href="reveal/reset.css">
<link rel="stylesheet" href="reveal/reveal.css">`
    : `<link rel="stylesheet" href="${REVEAL_CDN}/dist/reset.css">
<link rel="stylesheet" href="${REVEAL_CDN}/dist/reveal.css">`;

  const revealScript = selfHosted
    ? `<script src="reveal/reveal.js"></script>
<script src="reveal/notes.js"></script>`
    : `<script src="${REVEAL_CDN}/dist/reveal.js"></script>
<script src="${REVEAL_CDN}/plugin/notes/notes.js"></script>`;

  // The drawings' own stylesheet comes before the theme's, so the theme's mapping of its palette onto the drawings' tokens wins.
  const diagramStyle = diagrams ? `<style id="diagram-kit">\n${diagrams.css}</style>\n` : '';
  // Binds every drawn figure: a node or a step button is pressed with a click, Enter or Space, and ArrowLeft / ArrowRight step
  // through the edges, then go on to move the deck once there is no step left. Written once, here, ahead of Reveal's own keys.
  const diagramScript = diagrams
    ? `<script id="diagram-runtime">
(function () {
  var bindFigure = ${diagrams.behavior};
  Array.prototype.forEach.call(document.querySelectorAll('figure.diagram, figure.tree'), function (figure) { bindFigure(figure); });
})();
</script>
`
    : '';

  const escTitle = escapeHtml(title);

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escTitle}</title>
${headTags}
${diagramStyle}<link rel="stylesheet" href="../styles/theme.css">
</head>
<body>
<div class="workshop-header" aria-hidden="true">${escTitle}</div>
<div class="reveal">
<div class="slides">
${sections}
</div>
</div>
${revealScript}
${diagramScript}<script>
  // The theme hides the header and the slide counter on the cover and on a divider (workshop/styles/theme.css, section 11), and
  // reads which kind of slide is showing from a class on <body>: this is what sets it.
  function mirrorKind() {
    var slide = Reveal.getCurrentSlide();
    document.body.classList.toggle('slide-cover', !!slide && slide.classList.contains('cover'));
    document.body.classList.toggle('slide-divider', !!slide && slide.classList.contains('divider'));
  }
  Reveal.on('slidechanged', mirrorKind);
  // Reveal.js hides the slide it leaves (hidden and aria-hidden="true") and keeps focus where it was, so a node the presenter chose
  // would go on holding the keyboard inside a slide nobody can see. Focus inside the slide just left is let go of; focus anywhere
  // else is not touched.
  Reveal.on('slidechanged', function (event) {
    var held = document.activeElement;
    if (held && event.previousSlide && event.previousSlide.contains(held) && typeof held.blur === 'function') held.blur();
  });
  Reveal.initialize({
    // The stage the theme is drawn for (workshop/styles/theme.css sizes type for 1920x1080). Reveal's default 960x700
    // stage scaled the 28px body type to twice its intended size and pushed every dense slide off the bottom.
    width: 1920,
    height: 1080,
    margin: 0.04,
    minScale: 0.14,
    hash: true,
    slideNumber: 'c/t',
    transition: 'fade',
    controls: true,
    progress: true,
    keyboard: true,
    overview: true,
    plugins: typeof RevealNotes !== 'undefined' ? [RevealNotes] : [],
  }).then(mirrorKind);
</script>
</body>
</html>
`;
}

async function main() {
  if (!existsSync(SLIDES_DIR)) {
    process.stderr.write(`no slide source directory: ${SLIDES_DIR}\n`);
    process.exit(1);
  }

  const sources = loadSlideSources();
  if (sources.length === 0) {
    process.stderr.write('no slides found\n');
    process.exit(1);
  }

  let highlighter;
  try {
    const shiki = await import('shiki');
    highlighter = await shiki.createHighlighter({
      themes: [SHIKI_THEME],
      langs: SHIKI_LANGS,
    });
  } catch (err) {
    process.stderr.write(
      `shiki unavailable (${err.message}); code blocks will use plain <pre>\n`,
    );
    highlighter = {
      codeToHtml(code, { lang }) {
        const cls = lang ? ` class="language-${escapeHtml(lang)}"` : '';
        return `<pre${cls}><code>${escapeHtml(code)}</code></pre>`;
      },
    };
  }

  const diagrams = await loadDiagramKit();

  const slides = [];
  for (const s of sources) {
    const notes = [];
    // The cover is the one slide the author composes by hand for the room: it is shown as written.
    const html = await renderSlideBody(highlighter, s.body, { diagrams, source: s.source, notes, project: s.cls !== 'cover' });
    slides.push({ ...s, html, notes, exempt: referenceReason(s.source, s.body) });
  }

  rmSync(DIST_DIR, { recursive: true, force: true });
  mkdirSync(DIST_DIR, { recursive: true });

  const selfHosted = copyRevealAssets();
  if (!selfHosted) {
    process.stderr.write(
      'reveal.js not found under node_modules — falling back to CDN script tags\n',
    );
  }

  const title = readWorkshopTitle();
  writeFileSync(
    OUT_FILE,
    renderDeck({ slides, title, selfHosted, diagrams }),
    'utf8',
  );

  if (highlighter && typeof highlighter.dispose === 'function') {
    highlighter.dispose();
  }

  console.log(
    `built ${slides.length} slide(s) → ${OUT_FILE} ` +
    `(reveal: ${selfHosted ? 'self-hosted' : 'cdn-fallback'}` +
    `${diagrams ? `; drew ${diagrams.drawn.flows} diagram(s) and ${diagrams.drawn.trees} tree(s)` : '; no diagrams'})`,
  );
}

/**
 * True when Node was started on this file (`node scripts/workshop/build-slides.mjs`), false when another module
 * imports it for its helpers: a test must be able to import the helpers without running a build. The two paths are
 * compared by real path. Started through a symlink or a Windows junction, `process.argv[1]` keeps the link's path
 * while `import.meta.url` carries the real one, and a plain comparison would then skip the build and exit 0.
 */
function isCliEntryPoint() {
  const entry = process.argv[1];
  if (!entry) return false;
  const self = fileURLToPath(import.meta.url);
  try {
    return realpathSync(resolve(entry)) === realpathSync(self);
  } catch {
    return resolve(entry) === self;
  }
}

export {
  stripFrontmatter, splitScreens, paginateListing, MAX_LISTING_LINES, MAX_LISTING_WORDS, SLIDE_WORD_LIMIT, loadSlideSources, readWorkshopTitle,
  renderSlideBody, sentencesOf, referenceReason, loadDiagramKit, renderDeck,
};

if (isCliEntryPoint()) {
  main().catch((err) => {
    process.stderr.write(`build-slides: ${err.stack || err.message}\n`);
    process.exit(1);
  });
}
