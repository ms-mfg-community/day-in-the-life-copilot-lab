---
title: "Advanced Copilot CLI Workshop — materials root"
arc: workshop-materials
phase: 2
---

# Advanced Copilot CLI Workshop — materials

This directory carries the live-delivery surface for the four-hour
Advanced Copilot CLI workshop. Labs under `labs/` remain authoritative
for self-paced study; materials here are curated slices that reference
the labs, not duplicates of them.

## Live delivery surface

The Teaching SPA under `workshop/spa/` is the surface for delivering
or rehearsing the workshop ([spec 005](../specs/005-teaching-spa.md)).
It is built over the slide and speaker-script Markdown in this
directory, so it cannot drift from the labs it teaches.

- `npm run spa:build` — the multi-file build in `workshop/spa/dist/`;
  serve it over `http://localhost` or open `npm run spa:dev`.
- `npm run spa:build:single` — the portable
  `workshop/spa/dist/standalone/teaching-spa.html`, one file to open
  from disk with no server.
- Press **Present** for fullscreen on the audience monitor and open
  the speaker script window for your own screen; **Keyboard
  shortcuts** on the page lists the keys. The rehearsal checklist and
  `workshop/spa/docs/` hold the capability matrix, the accessibility
  record and the rehearsal records.
- `docs/workshop/presenter-script.md` — narrative walkthrough written
  for the Reveal.js hackathon deck; still useful for
  rehearsal narration. `workshop/site/agenda.json` is the schedule
  data it describes.

The Reveal.js hackathon deck remains at `workshop/site/hackathon.html`
until the live presenter rehearsal is complete and recorded.

## Layout

- `curriculum.md` — source of truth for the module list, per-module
  advanced outcomes, anchor-lab mapping, and the 4-hour time budget.
  Phase 1 froze this file; slides, speaker scripts, and the
  facilitator guide derive from it.
- `slides/*.md` — slide source, one markdown file per module plus a
  cover. Phase 2 ships the skeleton; Phase 3 drops per-module content
  into the existing file shape. Each file carries YAML front-matter
  with `module`, `anchor_labs`, and `minutes` so tooling can
  cross-check against `curriculum.md` without re-parsing prose.
- `dist/` — built deck output (HTML). Generated, not checked in.
  Regenerate with `make slides`.

## Build

```
make slides
```

Produces `workshop/dist/index.html` — one self-contained HTML file
with embedded CSS, scroll-snap linear navigation, and printable slides
(use the browser's print dialog for PDF export; no separate toolchain
required for Phase 2).

### What the deck shows, and what the presenter keeps

`slides/*.md` is also what the Teaching SPA reads, and the SPA shows all of
it. The Reveal.js deck is projected, so the build writes each slide as the
room should see it and hands the rest to the speaker notes (Reveal's
`data-notes`, shown in its speaker view; not an `<aside class="notes">`,
which the `deck-density` gate would count as visible words). The source files
are never cut, and no text is dropped: a block that is cut is in the notes
whole.

- Headings, drawings, code and tables stay. A blockquote goes to the notes.
- A paragraph is shown by its first sentence and the short sentences (eight
  words or fewer) that follow it. A sentence the author set in bold, eight
  words or more, is the point of the paragraph and is shown in its place. On
  a slide that is only prose, a short first sentence takes the next one too.
- A list item is shown by its first sentence. `**Label.** Detail.` shows the
  label.
- A slide still over 75 words (the builder's margin under the density
  gate's 90-word ceiling) lets go of more, a level at a time: its
  paragraphs, then each item's text after a dash, a colon or a semicolon.
- A listing is paged by its words (75) as well as its lines (20). A slide
  that is a reference table can be declared exempt in `REFERENCE_SLIDES` in
  `scripts/workshop/build-slides.mjs`; the gate then reports it as exempt.
- The cover is shown as written.

To change what a slide shows, edit the order or the emphasis of its source:
put the point first, or set it in bold.

## Slide framework decision

**Chosen: static HTML + zero-devDep Node build script**
(`scripts/workshop/build-slides.mjs`).

### Rationale

Lowest maintenance for the actual content shape — "talking-head slides
+ code blocks + screenshots + occasional diagrams, no animations, no
custom interactivity." The build script is ~180 lines of plain Node
(no runtime dependencies), renders a small markdown subset
(headings, fenced code, bullet lists, inline code, images), and emits
one self-contained HTML file. Authors still write markdown, so the
authoring ergonomic for Phase 3's code-heavy content matches what
reveal-md would have given us.

Lowest-maintenance criteria this choice meets:

1. **Zero new runtime dependencies** — nothing to pin, upgrade, or
   audit. `npm audit` deltas from this phase: 0 added advisories.
2. **No transitive CVE churn** — reveal-md pulls in mermaid →
   dompurify → ~10 open DOMPurify advisories plus an advisory on
   reveal-md itself via mermaid. We carry none of that.
3. **No build server, no watcher, no browser install** — a single
   Node script runs in under a second. CI runs it without extra
   setup.
4. **Self-contained output** — one HTML file, no asset graph. Print
   to PDF in a browser without a separate `--pdf` codepath.
5. **Scales to Phase 3 unchanged** — the markdown subset covers
   headings, code blocks, lists, inline code, and images, which is
   exactly the content shape `curriculum.md` calls for. Phase 3
   never needs to edit the builder.

### Rejected alternative: reveal-md

Rejected because its dependency tree (reveal.js + mermaid + dompurify
+ highlight.js + express + livereload) introduced 21 npm advisories
— 6 high, 14 moderate — on install, without delivering any feature
this deck needs (no animations, no live-reload requirement for a
once-a-quarter workshop, no mermaid diagrams in the curriculum).
"Lowest maintenance" does not survive a transitive CVE inbox.

### Rejected alternative: raw reveal.js

Rejected per plan default — no concrete requirement forces it.
Animations and fragment-based reveal are explicitly out of scope for
this deck.

### DevDep footprint

**Zero new devDependencies.** `package.json` is unchanged by Phase 2.

## Test surface

Phase 2 ships `tests/workshop/slides.test.ts` with **outcome-based
assertions only** (per `.orchestrator/plan.md` Phase 2 finding #4):

- `make slides` builds `workshop/dist/index.html` from a clean dist.
- Built HTML sets `<html lang>` and every `<img>` carries `alt`.
- Every internal `href`/`src` in the built HTML resolves on disk.
- Every repo-relative path referenced inside a slide code span
  resolves on disk (so a live-demo `cat labs/lab14.md` can't rot
  silently).
- Every `labNN` reference in slide source resolves to a real lab id
  in `docs/_meta/registry.yaml`.
- Every diagram is drawn as a figure and no box of text is left, no
  slide shows more than 90 words, except a declared reference slide, and what
  a slide leaves out is in its speaker notes
  (`tests/workshop/slides.test.ts`; the rules themselves are in
  `tests/workshop/slide-fit.test.ts`).

Deeper a11y (contrast ratios, keyboard-only navigation) is Phase 5.
Per-module file-existence parity tests are explicitly **not** written,
so Phase 3 can evolve the slide layout without test churn.
