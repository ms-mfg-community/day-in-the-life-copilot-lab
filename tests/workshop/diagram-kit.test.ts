import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  ICON_NAMES,
  edgeDetail,
  escapeHtml,
  iconFor,
  isTreeText,
  layoutFlow,
  layoutFlowFitted,
  nodeDetail,
  parseTree,
  renderFlow,
  renderTree,
  wrapText,
  type FlowSpec,
  type Rect,
} from '../../workshop/spa/src/content/diagram-kit.mjs';

/**
 * The drawing kit the Teaching SPA and the Reveal.js deck share (workshop/spa/src/content/diagram-kit.mjs). It is pure: what it
 * lays out and writes is decided by the description alone, so what a picture promises (no node on top of another, no wire
 * through a node, no label over a box, nothing past the canvas) is checked here for every real description, in both densities.
 */

const ROOT = process.cwd();
const SPECS = (JSON.parse(readFileSync(join(ROOT, 'workshop/spa/content/diagrams.json'), 'utf8')) as { diagrams: FlowSpec[] }).diagrams;
const SCHEMA = JSON.parse(readFileSync(join(ROOT, 'workshop/spa/schema/diagrams.schema.json'), 'utf8'));

const DENSITIES = ['lean', 'full'] as const;
const CASES = SPECS.flatMap((spec) => DENSITIES.map((density) => [spec.id, density, spec] as const));

const overlap = (a: Rect, b: Rect): boolean => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
const inside = (p: { x: number; y: number }, r: Rect): boolean => p.x > r.x && p.x < r.x + r.w && p.y > r.y && p.y < r.y + r.h;
const onBoundary = (p: { x: number; y: number }, r: Rect, slack = 0.6): boolean => {
  const withinX = p.x >= r.x - slack && p.x <= r.x + r.w + slack;
  const withinY = p.y >= r.y - slack && p.y <= r.y + r.h + slack;
  const onVertical = Math.abs(p.x - r.x) <= slack || Math.abs(p.x - (r.x + r.w)) <= slack;
  const onHorizontal = Math.abs(p.y - r.y) <= slack || Math.abs(p.y - (r.y + r.h)) <= slack;
  return (onVertical && withinY) || (onHorizontal && withinX);
};

function along(c: { p0: { x: number; y: number }; c0: { x: number; y: number }; c1: { x: number; y: number }; p1: { x: number; y: number } }, t: number) {
  const u = 1 - t;
  return {
    x: u * u * u * c.p0.x + 3 * u * u * t * c.c0.x + 3 * u * t * t * c.c1.x + t * t * t * c.p1.x,
    y: u * u * u * c.p0.y + 3 * u * u * t * c.c0.y + 3 * u * t * t * c.c1.y + t * t * t * c.p1.y,
  };
}

describe.each(CASES)('layout of %s (%s)', (_id, density, spec) => {
  const layout = layoutFlowFitted(spec, { density });
  const rects = Object.entries(layout.rects);

  it('puts every node inside the canvas', () => {
    for (const [id, r] of rects) {
      expect(r.x, `${id} left`).toBeGreaterThanOrEqual(0);
      expect(r.y, `${id} top`).toBeGreaterThanOrEqual(0);
      expect(r.x + r.w, `${id} right`).toBeLessThanOrEqual(layout.width);
      expect(r.y + r.h, `${id} bottom`).toBeLessThanOrEqual(layout.height);
    }
  });

  it('keeps every node clear of every other node', () => {
    const clashes = rects.flatMap(([a, ra], i) => rects.slice(i + 1).filter(([, rb]) => overlap(ra, rb)).map(([b]) => `${a} / ${b}`));

    expect(clashes).toEqual([]);
  });

  it('starts and ends every edge on the boundary of the nodes it joins', () => {
    for (const edge of layout.edges) {
      expect(onBoundary(edge.curve.p0, layout.rects[edge.from]), `edge ${edge.index} leaves ${edge.from} from its edge`).toBe(true);
      expect(onBoundary(edge.curve.p1, layout.rects[edge.to]), `edge ${edge.index} arrives at ${edge.to} on its edge`).toBe(true);
    }
  });

  it('draws no edge through a node it does not join', () => {
    const through: string[] = [];
    for (const edge of layout.edges) {
      for (let step = 3; step <= 57; step += 1) {
        const point = along(edge.curve, step / 60);
        for (const [id, r] of rects) if (id !== edge.from && id !== edge.to && inside(point, r)) through.push(`edge ${edge.index} through ${id}`);
      }
    }

    expect([...new Set(through)]).toEqual([]);
  });

  it('keeps every edge label off every node', () => {
    const covered = layout.edges.flatMap((edge) => (edge.label ? rects.filter(([, r]) => overlap(edge.label as Rect, r)).map(([id]) => `edge ${edge.index} label over ${id}`) : []));

    expect(covered).toEqual([]);
  });

  it('keeps every band label off every node', () => {
    const covered = layout.bands.flatMap((band) => rects.filter(([, r]) => overlap({ x: band.tagX, y: band.tagY, w: band.tagW, h: 26 }, r)).map(([id]) => `${band.label} over ${id}`));

    expect(covered).toEqual([]);
  });

  it('keeps every band label off every wire and every edge label', () => {
    const crossing: string[] = [];
    for (const band of layout.bands) {
      const tag = { x: band.tagX - 2, y: band.tagY - 2, w: band.tagW + 4, h: 30 };
      for (const edge of layout.edges) {
        for (let step = 0; step <= 60; step += 1) if (inside(along(edge.curve, step / 60), tag)) crossing.push(`${band.label} under edge ${edge.index}`);
        if (edge.label && overlap(edge.label as Rect, tag)) crossing.push(`${band.label} under the label of edge ${edge.index}`);
      }
    }

    expect([...new Set(crossing)]).toEqual([]);
  });

  it('keeps the drawn edges inside the canvas', () => {
    for (const edge of layout.edges) {
      for (let step = 0; step <= 40; step += 1) {
        const point = along(edge.curve, step / 40);
        expect(point.x, `edge ${edge.index} x`).toBeGreaterThanOrEqual(0);
        expect(point.y, `edge ${edge.index} y`).toBeGreaterThanOrEqual(0);
        expect(point.x, `edge ${edge.index} x`).toBeLessThanOrEqual(layout.width);
        expect(point.y, `edge ${edge.index} y`).toBeLessThanOrEqual(layout.height);
      }
    }
  });

  it('keeps every edge and every edge label clear of the strip of steps', () => {
    const strip = layout.chips.map((chip) => ({ x: chip.x, y: chip.y - 4, w: chip.w, h: chip.h + 8 }));
    const crossing: string[] = [];
    for (const edge of layout.edges) {
      for (let step = 0; step <= 40; step += 1) if (strip.some((chip) => inside(along(edge.curve, step / 40), chip))) crossing.push(`edge ${edge.index} crosses the strip`);
      if (edge.label && strip.some((chip) => overlap(edge.label as Rect, chip))) crossing.push(`edge ${edge.index} label is over the strip`);
    }

    expect([...new Set(crossing)]).toEqual([]);
  });

  it('holds every band around the rows it names', () => {
    for (const band of spec.bands ?? []) {
      const laid = layout.bands.find((candidate) => candidate.label === band.label);
      const members = spec.nodes.filter((node) => band.rows.includes(node.row));
      for (const node of members) {
        const r = layout.rects[node.id];
        expect(r.y, `${node.id} top in ${band.label}`).toBeGreaterThanOrEqual((laid as { y: number }).y);
        expect(r.y + r.h, `${node.id} bottom in ${band.label}`).toBeLessThanOrEqual((laid as { y: number; h: number }).y + (laid as { h: number }).h);
      }
    }
  });
});

describe('layout', () => {
  it('is the same every time it is asked', () => {
    const spec = SPECS[0];

    expect(JSON.stringify(layoutFlowFitted(spec, { density: 'lean' }))).toBe(JSON.stringify(layoutFlowFitted(spec, { density: 'lean' })));
  });

  it('is shorter in the lean density than in the full one, for a node that carries more than one line', () => {
    const spec = SPECS.find((candidate) => candidate.id === 'm6b-eval-pipeline') as FlowSpec;

    expect(layoutFlowFitted(spec, { density: 'lean' }).height).toBeLessThan(layoutFlowFitted(spec, { density: 'full' }).height);
  });

  it('rejects an edge that names a node that is not there', () => {
    const spec: FlowSpec = { id: 'broken', segment: 's', match: 'x'.repeat(4), title: 'Broken', nodes: [{ id: 'a', label: ['A'], col: 0, row: 0 }], edges: [{ from: 'a', to: 'ghost' }] };

    expect(() => layoutFlow(spec)).toThrow(/edge 0 names a node that is not there/);
  });

  // The Maps the layout keeps by id would let the second node silently stand in for the first, and a click would then press both.
  it.each([
    ['layoutFlow', layoutFlow],
    ['renderFlow', renderFlow],
  ] as const)('%s rejects two nodes that share an id', (_name, draw) => {
    const nodes = [
      { id: 'a', label: ['A'], col: 0, row: 0 },
      { id: 'a', label: ['A again'], col: 1, row: 0 },
    ];
    const spec: FlowSpec = { id: 'twice', segment: 's', match: 'x'.repeat(4), title: 'Twice', nodes, edges: [{ from: 'a', to: 'a' }] };

    expect(() => draw(spec)).toThrow(/diagram twice: node 1 reuses the id "a"/);
  });

  it('routes a back edge round the node that stands between its ends, not through it', () => {
    const spec: FlowSpec = {
      id: 'loop',
      segment: 's',
      match: 'loop-x',
      title: 'Loop',
      nodes: [
        { id: 'a', label: ['A'], col: 0, row: 0 },
        { id: 'b', label: ['B'], col: 1, row: 0 },
        { id: 'c', label: ['C'], col: 2, row: 0 },
      ],
      edges: [{ from: 'c', to: 'a', dashed: true }],
    };
    const layout = layoutFlowFitted(spec);

    const through = Array.from({ length: 50 }, (_, i) => along(layout.edges[0].curve, (i + 3) / 56)).filter((p) => inside(p, layout.rects.b));
    expect(through).toEqual([]);
  });

  it('makes a column gap wide enough for the label that sits in it', () => {
    const spec: FlowSpec = {
      id: 'wide',
      segment: 's',
      match: 'wide-x',
      title: 'Wide',
      nodes: [
        { id: 'a', label: ['A'], col: 0, row: 0 },
        { id: 'b', label: ['B'], col: 1, row: 0 },
      ],
      edges: [{ from: 'a', to: 'b', label: 'a label that is long' }],
    };
    const layout = layoutFlowFitted(spec);
    const gap = layout.rects.b.x - (layout.rects.a.x + layout.rects.a.w);

    expect((layout.edges[0].label as Rect).w).toBeLessThan(gap);
  });
});

describe('renderFlow', () => {
  const spec = SPECS.find((candidate) => candidate.id === 'm5c-synergy') as FlowSpec;

  it('draws one button for each node, none of them pressed', () => {
    const html = renderFlow(spec);

    const buttons = html.match(/<button type="button" class="diagram__node [^>]*aria-pressed="false"/g) ?? [];
    expect(buttons).toHaveLength(spec.nodes.length);
  });

  it('draws one wire for each edge, each saying where it goes', () => {
    const html = renderFlow(spec);

    for (const edge of spec.edges) expect(html).toContain(`data-from="${edge.from}" data-to="${edge.to}"`);
    expect(html.match(/class="diagram__wire[ "]/g) ?? []).toHaveLength(spec.edges.length);
  });

  it('names the figure by the description title, whether or not it is drawn as a caption', () => {
    const named = renderFlow(spec, { caption: false });

    expect(named).toContain(`aria-label="${escapeHtml(spec.title)}"`);
    expect(named).not.toContain('<figcaption');
    expect(renderFlow(spec, { caption: true })).toContain('<figcaption class="diagram__title">');
  });

  it('carries the figure id twice, under the name the SPA dialog reads and the name the deck contract gives', () => {
    const html = renderFlow(spec);

    expect(html).toContain(`data-diagram="${spec.id}" data-diagram-id="${spec.id}"`);
  });

  it('starts every step button past the edge as disabled without removing it from the tab order', () => {
    const html = renderFlow(spec);

    expect(html).toMatch(/<button type="button" class="diagram__step-btn" data-diagram-prev aria-disabled="true">/);
    expect(html).toMatch(/<button type="button" class="diagram__step-btn" data-diagram-next>/);
    expect(html).not.toMatch(/\bdisabled(?!=)[ >]/);
  });

  it('announces what the figure shows in a polite live region', () => {
    expect(renderFlow(spec)).toMatch(/<p class="diagram__detail" data-diagram-detail aria-live="polite">/);
  });

  it('escapes every value that came from a description', () => {
    const hostile: FlowSpec = {
      id: 'hostile',
      segment: 's',
      match: 'hostile',
      title: '"><script>alert(1)</script>',
      bands: [{ label: '<b>band</b>', rows: [0] }],
      steps: ['<i>one</i>', 'two'],
      nodes: [
        { id: 'a', label: ['<img src=x onerror=alert(1)>', '&amp;'], col: 0, row: 0, warn: '<u>w</u>', detail: '"><svg onload=alert(1)>' },
        { id: 'b', label: ['B'], col: 1, row: 0 },
      ],
      edges: [{ from: 'a', to: 'b', label: '<em>x</em>', detail: "'><x>" }],
    };

    const html = renderFlow(hostile);

    expect(html).not.toMatch(/<script|<img |<svg onload|<b>band|<i>one|<em>x|<u>w/);
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
  });

  it('shows a node its name and one line in the lean density, and says the rest in its label for assistive technology', () => {
    const node = spec.nodes.find((candidate) => candidate.id === 'tool-hook') as FlowSpec['nodes'][number];

    const html = renderFlow(spec, { density: 'lean' });

    expect(html.match(/class="diagram__node-sub"/g) ?? []).toHaveLength(spec.nodes.filter((n) => n.label.length > 1).length);
    expect(html).toContain(`aria-label="${escapeHtml([...node.label, node.warn].join('. '))}"`);
    expect(html).not.toContain('class="diagram__node-warn"');
  });

  it('shows every line and the caveat of a node in the full density, with no label that would hide them', () => {
    const html = renderFlow(spec, { density: 'full' });

    expect(html.match(/class="diagram__node-sub"/g) ?? []).toHaveLength(spec.nodes.reduce((sum, node) => sum + node.label.length - 1, 0));
    expect(html.match(/class="diagram__node-warn"/g) ?? []).toHaveLength(spec.nodes.filter((node) => node.warn).length);
    expect(html).not.toContain('aria-label="userPromptSubmitted hook.');
  });

  it('says what a node says when it is chosen: its own detail, else its lines and its caveat', () => {
    const own = { id: 'a', label: ['A', 'a line'], col: 0, row: 0, detail: 'The detail.' };
    const derived = { id: 'b', label: ['B', 'one', 'two'], col: 0, row: 0, warn: 'Careful' };

    expect(nodeDetail(own)).toBe('The detail.');
    expect(nodeDetail(derived)).toBe('one · two. Careful');
  });

  it('gives every node an icon the kit draws', () => {
    for (const node of SPECS.flatMap((candidate) => candidate.nodes)) expect(ICON_NAMES).toContain(iconFor(node));
  });
});

describe('edgeDetail', () => {
  const target = { id: 'b', label: ['The target', 'a line'], col: 1, row: 0 };
  const byId = new Map([['b', target]]);

  it('says the edge’s own detail, then where the edge arrives', () => {
    expect(edgeDetail({ from: 'a', to: 'b', label: 'falls back', detail: 'Tried first.' }, byId)).toBe('Tried first. Arrives at The target.');
  });

  it('closes a detail that has no full stop of its own', () => {
    expect(edgeDetail({ from: 'a', to: 'b', detail: 'Tried first' }, byId)).toBe('Tried first. Arrives at The target.');
  });

  it('starts a sentence with a plain label, capitalized, when the edge has no detail of its own', () => {
    expect(edgeDetail({ from: 'a', to: 'b', label: 'falls back' }, byId)).toBe('Falls back. Arrives at The target.');
  });

  it('keeps a camelCase label as it is written: preToolUse is never PreToolUse', () => {
    expect(edgeDetail({ from: 'a', to: 'b', label: 'preToolUse' }, byId)).toBe('preToolUse. Arrives at The target.');
  });

  it('keeps any label that has a capital after its first letter, so a name stays the name it is', () => {
    expect(edgeDetail({ from: 'a', to: 'b', label: 'OTel bridge' }, byId)).toBe('OTel bridge. Arrives at The target.');
    expect(edgeDetail({ from: 'a', to: 'b', label: 'userPromptSubmitted' }, byId)).toBe('userPromptSubmitted. Arrives at The target.');
  });

  it('says only where it arrives when an edge has neither a detail nor a label', () => {
    expect(edgeDetail({ from: 'a', to: 'b' }, byId)).toBe('Arrives at The target.');
  });

  it('is said by the wire the figure draws, so the detail panel never shows the capitalized form of a camelCase label', () => {
    const spec: FlowSpec = {
      id: 'camel',
      segment: 's',
      match: 'camel',
      title: 'Camel',
      nodes: [
        { id: 'a', label: ['A'], col: 0, row: 0 },
        { id: 'b', label: ['B'], col: 1, row: 0 },
      ],
      edges: [{ from: 'a', to: 'b', label: 'preToolUse' }],
    };

    const html = renderFlow(spec);

    expect(html).toContain('data-detail="preToolUse. Arrives at B."');
    expect(html).not.toContain('PreToolUse');
  });

  it('is given a detail of its own by every edge of every description, so stepping through never falls back to the label', () => {
    const bare = SPECS.flatMap((spec) => spec.edges.filter((edge) => !edge.detail).map((edge) => `${spec.id}: ${edge.from} → ${edge.to}`));

    expect(bare).toEqual([]);
  });
});

describe('the descriptions keep what the source review corrected', () => {
  const spec = (id: string): FlowSpec => SPECS.find((candidate) => candidate.id === id) as FlowSpec;
  const node = (id: string, nodeId: string): FlowSpec['nodes'][number] => spec(id).nodes.find((candidate) => candidate.id === nodeId) as FlowSpec['nodes'][number];
  const edge = (id: string, from: string, to: string): FlowSpec['edges'][number] =>
    spec(id).edges.find((candidate) => candidate.from === from && candidate.to === to) as FlowSpec['edges'][number];

  it('does not call the band that holds the agent free: the outer turn uses model tokens and only the hooks cost nothing', () => {
    const [upper] = spec('m5c-synergy').bands ?? [];

    expect(upper?.label).toBe('Outer turn & deterministic hook guardrails — hooks cost 0 AIC');
    expect(upper?.label).not.toMatch(/\bfree\b/i);
  });

  it('says on the agent that the outer turn uses model tokens, the hooks add no AIC, and a deny saves the inner call', () => {
    const agent = node('m5c-synergy', 'agent');

    expect(agent.label[1]).toBe('outer turn · uses model tokens');
    expect(agent.detail).toMatch(/outer turn itself uses model tokens/);
    expect(agent.detail).toMatch(/preToolUse and userPromptSubmitted hook scripts[^.]*deterministic and cost 0 extra AIC/);
    expect(agent.detail).toMatch(/denying a bad tool call saves the inner session\.sendAndWait\(\) model call inside the extension/);
  });

  it('says that only an SDK programmatic hook can change the prompt, and that a command or HTTP hook’s output is dropped', () => {
    expect(node('m5c-synergy', 'prompt-hook').detail).toBe(
      'A deterministic detector that emits audit and telemetry. A command or HTTP hook on userPromptSubmitted has its output dropped, including modifiedPrompt; only an SDK programmatic hook can change the prompt.',
    );
  });

  it('says that gh models is tried only when github/gh-models is installed, and that GitHub Models is retired', () => {
    expect(node('m5b-runtime-modes', 'models').detail).toBe(
      'Tried first when github/gh-models is installed: the script shells out to gh models run. GitHub Models was retired on 2026-07-30, so the call fails and the script falls back to mock.',
    );
  });

  it('draws the edge out of gh models as "not installed", and sends an installed one that fails straight to mock', () => {
    const next = edge('m5b-runtime-modes', 'models', 'fetch');

    expect(next.label).toBe('not installed');
    expect(next.detail).toBe(
      'If github/gh-models is not installed, the script checks OPENAI_API_KEY and calls fetch(), otherwise mock. If github/gh-models is installed and fails at runtime, the script falls directly to mock.',
    );
  });

  it('says that mock is the fallback when OPENAI_API_KEY is unset or a runtime call fails', () => {
    expect(edge('m5b-runtime-modes', 'fetch', 'mock').detail).toBe(
      'When OPENAI_API_KEY is unset or a runtime call fails, the script falls back to the deterministic local mock response.',
    );
  });

  it('says what the orchestrator pane owns and holds, and no more', () => {
    expect(node('m6-meta-loop', 'orchestrator').detail).toBe(
      'The only pane that is never cleared. It owns .copilot/session-state/* and holds the end-to-end plan.',
    );
  });

  it('names eval.yaml as what a trial starts from, and EVAL.yaml as a reference spec that nothing in the lab runs', () => {
    const stimulus = node('m6b-eval-pipeline', 'stimulus');

    expect(stimulus.label[1]).toBe('eval.yaml + EVAL.yaml (spec)');
    expect(stimulus.detail).toBe(
      'A trial starts from eval.yaml; EVAL.yaml is the portable AgentEvals form of the same checks (reference spec only — nothing in this lab runs it). Positive cases must dispatch; negative cases must not.',
    );
  });

  it('says that whether the live executor loads the staged guard is unverified, and where the lab says so', () => {
    expect(node('m6b-eval-pipeline', 'guard-events').detail).toBe(
      'The guard staged into the trial workspace; whether the live executor loads it is unverified (Lab 27 §27.5). A Copilot trace has no execute_hook span, so prove the guard by grading its audit log, not the README.',
    );
  });

  it('calls the OTel bridge a design that nothing in the repository emits, not a step that runs', () => {
    expect(node('m6b-eval-pipeline', 'otel-emit').detail).toBe(
      'A design bridge, not a runnable step: an OpenTelemetry-native evaluator could attach gen_ai.evaluation.result to the Lab 25 span, and nothing in this repository emits it. Count AIC on the root invoke_agent span only; adding its chat children counts every AIC twice.',
    );
  });

  it('keeps the explanation on the issued-call grader and drops the line that only praised it', () => {
    const detail = node('m6b-eval-pipeline', 'grade-issued').detail ?? '';

    expect(detail).not.toContain('A program you can read.');
    expect(detail).toContain('tool_call');
    expect(detail).toContain('the moment they are issued');
  });
});

describe('the description schema', () => {
  it('names exactly the icons the kit draws', () => {
    expect([...SCHEMA.$defs.diagram.properties.nodes.items.properties.icon.enum].sort()).toEqual([...ICON_NAMES].sort());
  });
});

describe('wrapText', () => {
  it('breaks at spaces and loses no word', () => {
    const lines = wrapText('one two three four five six', 9);

    expect(lines.every((line) => line.length <= 9)).toBe(true);
    expect(lines.join(' ')).toBe('one two three four five six');
  });

  it('gives an empty text one empty line', () => {
    expect(wrapText('', 10)).toEqual(['']);
  });
});

describe('parseTree', () => {
  const TEXT = [
    '~/.copilot/mcp-config.json          # user-scope MCP',
    'AGENTS.md                           # agent guidance',
    '.github/',
    '├── agents/                         # personas',
    '├── skills/',
    '│   └── SKILL.md                    # a skill',
    '└── hooks/default.json              # side effects',
  ].join('\n');

  it('reads roots, children, depth and the note after a hash', () => {
    const roots = parseTree(TEXT);

    expect(roots.map((entry) => entry.name)).toEqual(['~/.copilot/mcp-config.json', 'AGENTS.md', '.github/']);
    expect(roots[0].note).toBe('user-scope MCP');
    expect(roots[2].children.map((entry) => entry.name)).toEqual(['agents/', 'skills/', 'hooks/default.json']);
    expect(roots[2].children[1].children[0]).toMatchObject({ name: 'SKILL.md', note: 'a skill', depth: 2 });
  });

  it('reads the same tree from a checkout with CRLF line endings', () => {
    expect(parseTree(TEXT.replace(/\n/g, '\r\n'))).toEqual(parseTree(TEXT));
  });

  it('knows a tree from a box-and-arrow diagram that happens to have branches', () => {
    expect(isTreeText(TEXT)).toBe(true);
    expect(isTreeText('┌──┐\n│ a │\n├──┤\n└──┘')).toBe(false);
    expect(isTreeText('plain text')).toBe(false);
  });
});

describe('renderTree', () => {
  const entries = parseTree('.github/\n├── agents/  # personas\n└── hooks/default.json  # side effects');

  it('draws a folder as a button that folds the list it controls', () => {
    const html = renderTree(entries, { idPrefix: 'tree-9' });

    expect(html).toContain('class="tree__toggle" aria-expanded="true" aria-controls="tree-9-1"');
    expect(html).toContain('<ul class="tree__list" id="tree-9-1">');
  });

  it('draws a file as a button that can be chosen', () => {
    expect(renderTree(entries)).toContain('class="tree__leaf" aria-pressed="false"');
  });

  it('keeps the note of a row beside it and the path of a row for the detail panel', () => {
    const html = renderTree(entries);

    expect(html).toContain('<span class="tree__note">side effects</span>');
    expect(html).toContain('data-path=".github/hooks/default.json"');
  });

  it('names the figure for assistive technology', () => {
    expect(renderTree(entries, { label: 'File tree: one project profile' })).toContain('aria-label="File tree: one project profile"');
  });

  it('escapes the names and notes of a tree', () => {
    const html = renderTree(parseTree('<script>x</script>/  # <b>note</b>'));

    expect(html).not.toMatch(/<script|<b>note/);
  });
});
