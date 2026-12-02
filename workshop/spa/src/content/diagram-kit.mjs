// The drawing kit shared by the two places the workshop slides are shown as diagrams: the Teaching SPA (content/diagrams.ts
// draws them live, in the browser) and the Reveal.js deck (scripts/workshop/build-slides.mjs writes them into the page at
// build time). Both read the same descriptions, workshop/spa/content/diagrams.json, and both get the same markup from here, so
// a diagram looks and behaves the same wherever it is shown, and the CSS (diagram-kit.css) and the behavior
// (diagram-runtime.mjs) are written once.
//
// Pure functions on plain data: no DOM, no Node API. Anything that needs a DOM (the behavior) lives in diagram-runtime.mjs.
//
//   layoutFlow(spec, options)  where each node sits, how each edge is routed, where its label goes (drawing units)
//   renderFlow(spec, options)  the <figure> for one flow: SVG wires and bands, nodes as buttons over them, the step controls
//   parseTree(text)            a directory tree drawn in box characters, as nested entries
//   renderTree(entries, opts)  the <figure> for one tree: folders that fold, rows that can be chosen
//
// The text of a node is written for the room as well as the reader: in the `lean` density a node shows its name and one line,
// and the rest of what the description says about it is shown in the detail panel when the node is chosen. `full` shows every line.

/**
 * @typedef {{ id: string, label: string[], col: number, row: number, kind?: 'box'|'actor'|'gate'|'model'|'note', icon?: string, detail?: string, warn?: string }} FlowNode
 * @typedef {{ from: string, to: string, label?: string, detail?: string, dashed?: boolean }} FlowEdge
 * @typedef {{ label: string, rows: number[], tone?: 'calm'|'hot' }} FlowBand
 * @typedef {{ id: string, segment: string, match: string, title: string, steps?: string[], bands?: FlowBand[], nodes: FlowNode[], edges: FlowEdge[] }} FlowSpec
 * @typedef {{ density?: 'lean'|'full', caption?: boolean, topExtra?: number }} FlowOptions
 */

/** The drawing's own units. The stage scales them to its width in CSS (container units), so they are never pixels. */
export const GEOMETRY = Object.freeze({
  nodeW: 284,
  padX: 16,
  padY: 14,
  icon: 28,
  iconGap: 10,
  nameFs: 17,
  nameLh: 22,
  lineFs: 14.5,
  lineLh: 19,
  warnFs: 13.5,
  warnLh: 18,
  nodeMinH: 62,
  gapX: 104,
  gapY: 64,
  gapYBand: 28,
  margin: 28,
  bandHead: 42,
  bandPad: 20,
  bandGap: 24,
  stepsH: 40,
  stepsGap: 34,
  pillFs: 15,
  pillLh: 19,
  arrow: 11,
  arrowHalf: 6.2,
});

const SIDES = /** @type {const} */ (['r', 'l', 'b', 't']);
const NORMAL = { r: { x: 1, y: 0 }, l: { x: -1, y: 0 }, b: { x: 0, y: 1 }, t: { x: 0, y: -1 } };

// -- text

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** @param {unknown} value */
export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ESCAPES[character]);
}

/** Lines of at most `width` characters, broken at spaces; a word longer than a line takes the lines it needs. */
export function wrapText(text, width) {
  /** @type {string[]} */
  const lines = [];
  let line = '';
  for (const word of String(text).split(/\s+/).filter(Boolean)) {
    if (line !== '' && line.length + 1 + word.length > width) {
      lines.push(line);
      line = word;
    } else line = line === '' ? word : `${line} ${word}`;
    while (line.length > width * 1.6) {
      lines.push(line.slice(0, width));
      line = line.slice(width);
    }
  }
  if (line !== '') lines.push(line);
  return lines.length === 0 ? [''] : lines;
}

const fixed = (/** @type {number} */ value) => Number(value.toFixed(2));

// -- what a node says

/** The words of a node, in reading order: its name, its lines, its caveat. */
export function nodeWords(/** @type {FlowNode} */ node) {
  return [...node.label, ...(node.warn ? [node.warn] : [])];
}

/** What the detail panel says about a node: its own `detail`, else the lines it carries and its caveat. */
export function nodeDetail(/** @type {FlowNode} */ node) {
  if (node.detail) return node.detail;
  const lines = node.label.slice(1);
  const text = lines.join(' · ');
  if (!node.warn) return text;
  return text === '' ? node.warn : `${text}. ${node.warn}`;
}

/**
 * An edge label as the start of a sentence: its first letter capitalized, unless the label is a name written in camelCase
 * (`preToolUse`) or carries a capital after its first letter (`OTel bridge`), where a different first letter would name something else.
 */
function sentenceStart(/** @type {string} */ label) {
  return /[A-Z]/.test(label.slice(1)) ? label : label.charAt(0).toUpperCase() + label.slice(1);
}

/** What the detail panel says about an edge. */
export function edgeDetail(/** @type {FlowEdge} */ edge, /** @type {Map<string, FlowNode>} */ byId) {
  const to = byId.get(edge.to);
  const own = edge.detail ?? (edge.label ? sentenceStart(edge.label) : '');
  const arrives = to ? `Arrives at ${to.label[0]}.` : '';
  return [own === '' || /[.!?]$/.test(own) ? own : `${own}.`, arrives].filter(Boolean).join(' ');
}

// -- measuring (estimates, made generously: a node that is a little taller than its text is better than clipped text)

function measureNode(/** @type {FlowNode} */ node, /** @type {'lean'|'full'} */ density) {
  // The widths are for a face a little wider than the common ones (a fallback sans can be 10% wider than Segoe UI), so that a
  // node is a little taller than its text, never shorter: text that overflows its node is worse than room above and below it.
  const g = GEOMETRY;
  const inner = g.nodeW - g.padX * 2;
  const nameChars = Math.floor((inner - g.icon - g.iconGap) / (g.nameFs * 0.63));
  const lineChars = Math.floor(inner / (g.lineFs * 0.58));
  const warnChars = Math.floor(inner / (g.warnFs * 0.58));
  const name = wrapText(node.label[0], nameChars);
  const subs = (density === 'lean' ? node.label.slice(1, 2) : node.label.slice(1)).flatMap((line) => wrapText(line, lineChars));
  const warns = density === 'full' && node.warn ? wrapText(node.warn, warnChars) : [];
  const head = Math.max(g.icon, name.length * g.nameLh);
  const height = g.padY * 2 + head + subs.length * g.lineLh + (warns.length > 0 ? 8 + warns.length * g.warnLh : 0);
  return { height: Math.max(g.nodeMinH, Math.ceil(height)), subs, warns };
}

/** The box an edge's label sits in: wrapped, so that it is never wider than a node's half. */
function measurePill(/** @type {string} */ label) {
  const g = GEOMETRY;
  const lines = wrapText(label, 22);
  const longest = Math.max(...lines.map((line) => line.length));
  return { lines, w: Math.ceil(longest * g.pillFs * 0.56 + 20), h: lines.length * g.pillLh + 10 };
}

// -- geometry

const anchorOf = (/** @type {{x:number,y:number,w:number,h:number}} */ rect, /** @type {'r'|'l'|'b'|'t'} */ side, fraction = 0.5) => {
  switch (side) {
    case 'r':
      return { x: rect.x + rect.w, y: rect.y + rect.h * fraction };
    case 'l':
      return { x: rect.x, y: rect.y + rect.h * fraction };
    case 'b':
      return { x: rect.x + rect.w * fraction, y: rect.y + rect.h };
    default:
      return { x: rect.x + rect.w * fraction, y: rect.y };
  }
};

/** @param {{x:number,y:number}} p0 @param {{x:number,y:number}} p1 */
function curveThrough(p0, out0, p1, out1) {
  const distance = Math.hypot(p1.x - p0.x, p1.y - p0.y);
  const arc = out0.x === out1.x && out0.y === out1.y; // both ends face the same way: the line goes round
  const reach = arc ? 58 : Math.min(150, Math.max(26, distance * 0.42));
  return {
    p0,
    c0: { x: p0.x + out0.x * reach, y: p0.y + out0.y * reach },
    c1: { x: p1.x + out1.x * reach, y: p1.y + out1.y * reach },
    p1,
  };
}

const bezier = (/** @type {ReturnType<typeof curveThrough>} */ c, /** @type {number} */ t) => {
  const u = 1 - t;
  return {
    x: u * u * u * c.p0.x + 3 * u * u * t * c.c0.x + 3 * u * t * t * c.c1.x + t * t * t * c.p1.x,
    y: u * u * u * c.p0.y + 3 * u * u * t * c.c0.y + 3 * u * t * t * c.c1.y + t * t * t * c.p1.y,
  };
};

const inside = (/** @type {{x:number,y:number}} */ point, /** @type {{x:number,y:number,w:number,h:number}} */ rect, grow = 0) =>
  point.x > rect.x - grow && point.x < rect.x + rect.w + grow && point.y > rect.y - grow && point.y < rect.y + rect.h + grow;

const overlaps = (/** @type {{x:number,y:number,w:number,h:number}} */ a, /** @type {{x:number,y:number,w:number,h:number}} */ b, grow = 0) =>
  a.x < b.x + b.w + grow && a.x + a.w > b.x - grow && a.y < b.y + b.h + grow && a.y + a.h > b.y - grow;

/**
 * Picks, for one edge, the side it leaves and the side it enters by: the pair whose curve is the shortest that does not run
 * through another node. A back edge between two nodes with a third in between goes round it, instead of through it, and on the
 * side that has nothing on it. A side where another edge arrives is not left by this one (and the other way round): two arrows
 * pointing opposite ways at one spot read as one.
 */
function chooseSides(/** @type {Record<string, any>} */ rects, /** @type {FlowEdge} */ edge, /** @type {Map<string, Set<string>>} */ used) {
  const a = rects[edge.from];
  const b = rects[edge.to];
  const ca = { x: a.x + a.w / 2, y: a.y + a.h / 2 };
  const cb = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
  const length = Math.hypot(cb.x - ca.x, cb.y - ca.y) || 1;
  const dir = { x: (cb.x - ca.x) / length, y: (cb.y - ca.y) / length };
  const others = Object.entries(rects).filter(([id]) => id !== edge.from && id !== edge.to).map(([, rect]) => rect);
  /** How many nodes an arc between the two would have beside it, on the side it bulges to. */
  const crowd = (/** @type {'r'|'l'|'b'|'t'} */ side) => {
    const left = Math.min(a.x, b.x);
    const right = Math.max(a.x + a.w, b.x + b.w);
    if (side === 'b') return others.filter((rect) => rect.y >= Math.max(a.y + a.h, b.y + b.h) - 2 && rect.x < right && rect.x + rect.w > left).length;
    if (side === 't') return others.filter((rect) => rect.y + rect.h <= Math.min(a.y, b.y) + 2 && rect.x < right && rect.x + rect.w > left).length;
    return 0;
  };
  let best = { score: Infinity, from: /** @type {'r'|'l'|'b'|'t'} */ ('r'), to: /** @type {'r'|'l'|'b'|'t'} */ ('l') };
  for (const sideFrom of SIDES) {
    for (const sideTo of SIDES) {
      const leaves = NORMAL[sideFrom].x * dir.x + NORMAL[sideFrom].y * dir.y;
      const enters = -(NORMAL[sideTo].x * dir.x + NORMAL[sideTo].y * dir.y);
      if (leaves < -0.25 && sideFrom !== sideTo) continue; // leaving away from the target: only as an arc round it
      if (enters < -0.25 && sideFrom !== sideTo) continue;
      const curve = curveThrough(anchorOf(a, sideFrom), NORMAL[sideFrom], anchorOf(b, sideTo), NORMAL[sideTo]);
      let path = 0;
      let hits = 0;
      let last = curve.p0;
      for (let step = 1; step <= 28; step += 1) {
        const point = bezier(curve, step / 28);
        path += Math.hypot(point.x - last.x, point.y - last.y);
        last = point;
        if (step > 1 && step < 28 && others.some((rect) => inside(point, rect, 9))) hits += 1;
      }
      const arc = sideFrom === sideTo ? 60 + crowd(sideFrom) * 160 : 0;
      const clash = (used.get(`${edge.from}:${sideFrom}`)?.has('to') ? 240 : 0) + (used.get(`${edge.to}:${sideTo}`)?.has('from') ? 240 : 0);
      const score = path + hits * 1600 + (leaves < 0.5 ? 90 : 0) + (enters < 0.5 ? 90 : 0) + arc + clash;
      if (score < best.score) best = { score, from: sideFrom, to: sideTo };
    }
  }
  for (const [key, role] of /** @type {const} */ ([[`${edge.from}:${best.from}`, 'from'], [`${edge.to}:${best.to}`, 'to']])) {
    if (!used.has(key)) used.set(key, new Set());
    used.get(key).add(role);
  }
  return best;
}

// -- the layout

/**
 * Where everything of a flow sits, in drawing units: the canvas, the node boxes, the bands, the step chips, and each edge as a
 * cubic curve with its arrowhead and the box its label sits in.
 *
 * @param {FlowSpec} spec
 * @param {FlowOptions} [options]
 */
export function layoutFlow(spec, options = {}) {
  const g = GEOMETRY;
  const density = options.density === 'lean' ? 'lean' : 'full';
  const rowCount = Math.max(...spec.nodes.map((node) => node.row)) + 1;
  const colCount = Math.max(...spec.nodes.map((node) => node.col)) + 1;
  const seen = new Set();
  for (const [index, node] of spec.nodes.entries()) {
    if (seen.has(node.id)) throw new Error(`diagram ${spec.id}: node ${index} reuses the id "${node.id}"`);
    seen.add(node.id);
  }
  const byId = new Map(spec.nodes.map((node) => [node.id, node]));
  const metrics = new Map(spec.nodes.map((node) => [node.id, measureNode(node, density)]));
  for (const [index, edge] of spec.edges.entries()) {
    if (!byId.has(edge.from) || !byId.has(edge.to)) throw new Error(`diagram ${spec.id}: edge ${index} names a node that is not there`);
  }
  const pills = spec.edges.map((edge) => (edge.label ? measurePill(edge.label) : null));

  // Columns: a gap is as wide as the widest label that has to sit in it.
  const gapX = Array.from({ length: Math.max(0, colCount - 1) }, (_, c) => {
    let widest = 0;
    spec.edges.forEach((edge, index) => {
      const a = byId.get(edge.from);
      const b = byId.get(edge.to);
      const low = Math.min(a.col, b.col);
      const high = Math.max(a.col, b.col);
      if (a.row === b.row && low <= c && c < high && pills[index]) widest = Math.max(widest, pills[index].w + 40);
    });
    return Math.max(g.gapX, widest);
  });
  const colX = Array.from({ length: colCount }, (_, c) => g.margin + c * g.nodeW + gapX.slice(0, c).reduce((sum, gap) => sum + gap, 0));
  const width = Math.ceil(colX[colCount - 1] + g.nodeW + g.margin);

  // Rows: the tallest node sets a row; a band's label has a strip of its own above its first row, and a band closes after its last.
  const bands = spec.bands ?? [];
  const startsBand = Array.from({ length: rowCount }, (_, r) => bands.some((band) => Math.min(...band.rows) === r));
  const endsBand = Array.from({ length: rowCount }, (_, r) => bands.some((band) => Math.max(...band.rows) === r));
  const rowHeight = Array.from({ length: rowCount }, (_, r) => Math.max(0, ...spec.nodes.filter((node) => node.row === r).map((node) => metrics.get(node.id).height)));
  const steps = spec.steps ?? [];
  let y = g.margin + (steps.length > 0 ? g.stepsH + g.stepsGap : 0) + (options.topExtra ?? 0);
  const rowY = [];
  for (let r = 0; r < rowCount; r += 1) {
    if (startsBand[r]) y += g.bandHead;
    rowY.push(y);
    y += rowHeight[r];
    if (endsBand[r]) y += g.bandPad;
    if (r < rowCount - 1) y += (endsBand[r] || startsBand[r + 1]) && bands.length > 0 ? g.gapYBand + (endsBand[r] ? g.bandGap : 0) : g.gapY;
  }
  const height = Math.ceil(y + g.margin);

  /** @type {Record<string, {x:number,y:number,w:number,h:number}>} */
  const rects = {};
  for (const node of spec.nodes) {
    const h = metrics.get(node.id).height;
    rects[node.id] = { x: colX[node.col], y: fixed(rowY[node.row] + (rowHeight[node.row] - h) / 2), w: g.nodeW, h };
  }

  // Edges: the sides first, then the anchors spread along a side that more than one edge uses, then the curves.
  /** @type {Map<string, Set<string>>} */
  const used = new Map();
  const sides = spec.edges.map((edge) => chooseSides(rects, edge, used));
  /** @type {Map<string, Array<{ index: number, end: 'from'|'to', other: {x:number,y:number} }>>} */
  const groups = new Map();
  spec.edges.forEach((edge, index) => {
    for (const end of /** @type {const} */ (['from', 'to'])) {
      const id = end === 'from' ? edge.from : edge.to;
      const otherId = end === 'from' ? edge.to : edge.from;
      const other = rects[otherId];
      const key = `${id}:${sides[index][end]}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push({ index, end, other: { x: other.x + other.w / 2, y: other.y + other.h / 2 } });
    }
  });
  /** @type {Array<{ from: number, to: number }>} */
  const fraction = spec.edges.map(() => ({ from: 0.5, to: 0.5 }));
  for (const [key, group] of groups) {
    if (group.length < 2) continue;
    const side = key.split(':')[1];
    group.sort((one, two) => (side === 'l' || side === 'r' ? one.other.y - two.other.y : one.other.x - two.other.x));
    group.forEach((member, at) => {
      fraction[member.index][member.end] = 0.2 + (0.6 * (at + 0.5)) / group.length;
    });
  }

  const edges = spec.edges.map((edge, index) => {
    const a = rects[edge.from];
    const b = rects[edge.to];
    const curve = curveThrough(anchorOf(a, sides[index].from, fraction[index].from), NORMAL[sides[index].from], anchorOf(b, sides[index].to, fraction[index].to), NORMAL[sides[index].to]);
    const into = { x: curve.p1.x - curve.c1.x, y: curve.p1.y - curve.c1.y };
    const norm = Math.hypot(into.x, into.y) || 1;
    const dir = { x: into.x / norm, y: into.y / norm };
    const base = { x: curve.p1.x - dir.x * g.arrow, y: curve.p1.y - dir.y * g.arrow };
    const head = [
      curve.p1,
      { x: base.x - dir.y * g.arrowHalf, y: base.y + dir.x * g.arrowHalf },
      { x: base.x + dir.y * g.arrowHalf, y: base.y - dir.x * g.arrowHalf },
    ];
    // The label sits at the middle of the curve, or the nearest point to it that no node covers.
    const pill = pills[index];
    let label = null;
    if (pill) {
      const others = Object.entries(rects).map(([, rect]) => rect);
      for (const t of [0.5, 0.42, 0.58, 0.35, 0.65, 0.28, 0.72]) {
        const at = bezier(curve, t);
        const box = { x: at.x - pill.w / 2, y: at.y - pill.h / 2, w: pill.w, h: pill.h };
        label = { ...box, lines: pill.lines, cx: at.x, cy: at.y };
        if (!others.some((rect) => overlaps(box, rect, 3))) break;
      }
    }
    return { index, from: edge.from, to: edge.to, dashed: edge.dashed === true, curve, head, label };
  });

  // A band's label goes where the fewest wires, edge labels and nodes are: the top left of the band if nothing is there, else the
  // top right, the top middle, then along the bottom.
  const crossings = (/** @type {{x:number,y:number,w:number,h:number}} */ box) => {
    let count = 0;
    for (const edge of edges) {
      if (edge.label && overlaps(box, edge.label, 6)) count += 6;
      for (let step = 0; step <= 36; step += 1) if (inside(bezier(edge.curve, step / 36), box, 7)) count += 1;
    }
    for (const rect of Object.values(rects)) if (overlaps(box, rect, 4)) count += 60;
    return count;
  };
  const layoutBands = bands.map((band) => {
    const first = Math.min(...band.rows);
    const last = Math.max(...band.rows);
    const top = rowY[first] - g.bandHead;
    const bottom = rowY[last] + rowHeight[last] + g.bandPad;
    const tagW = Math.ceil(band.label.length * 9.4 + 36);
    const x = 10;
    const w = width - 20;
    const spots = [];
    for (const at of [top + 10, bottom - 36]) for (const left of [x + 16, x + w - 16 - tagW, x + (w - tagW) / 2]) spots.push({ x: left, y: at });
    let pick = spots[0];
    let least = Infinity;
    for (const spot of spots) {
      const score = crossings({ x: spot.x, y: spot.y, w: tagW, h: 26 }) + (spot.y > top + 10 ? 2 : 0); // the top is where a label is read first
      if (score < least) {
        least = score;
        pick = spot;
      }
    }
    return { label: band.label, tone: band.tone ?? 'calm', x, y: top, w, h: bottom - top, tagW, tagX: pick.x, tagY: pick.y };
  });

  const chips = [];
  if (steps.length > 0) {
    const gap = 26;
    const w = (width - g.margin * 2 - gap * (steps.length - 1)) / steps.length;
    steps.forEach((label, index) => chips.push({ label, index, x: g.margin + index * (w + gap), y: g.margin, w, h: g.stepsH }));
  }

  return { width, height, rects, edges, bands: layoutBands, chips, density, byId };
}

/**
 * The layout, grown once if a curve or a label reaches past the canvas or into the strip of steps: the canvas is made to hold
 * what was drawn, never the other way round.
 *
 * @param {FlowSpec} spec
 * @param {FlowOptions} [options]
 */
export function layoutFlowFitted(spec, options = {}) {
  const first = layoutFlow(spec, options);
  let top = Infinity;
  let bottom = -Infinity;
  for (const edge of first.edges) {
    for (let step = 0; step <= 24; step += 1) {
      const point = bezier(edge.curve, step / 24);
      top = Math.min(top, point.y);
      bottom = Math.max(bottom, point.y);
    }
    if (edge.label) {
      top = Math.min(top, edge.label.y);
      bottom = Math.max(bottom, edge.label.y + edge.label.h);
    }
  }
  const floor = first.chips.length > 0 ? first.chips[0].y + first.chips[0].h + 20 : GEOMETRY.margin - 10;
  const needTop = Math.max(0, Math.ceil(floor - top));
  const needBottom = Math.max(0, Math.ceil(bottom + 14 - first.height));
  if (needTop === 0 && needBottom === 0) return first;
  const grown = layoutFlow(spec, { ...options, topExtra: (options.topExtra ?? 0) + needTop });
  return needBottom > 0 ? { ...grown, height: grown.height + needBottom } : grown;
}

// -- icons: a 24 x 24 grid, a 1.8 line, no fill

const ICONS = {
  user: '<circle cx="12" cy="8" r="3.6"/><path d="M5 20c0-3.9 3.1-6.2 7-6.2s7 2.3 7 6.2"/>',
  shield: '<path d="M12 3.2l7 2.8v5.6c0 4.4-2.9 7.5-7 9.4-4.1-1.9-7-5-7-9.4V6z"/><path d="M8.8 12l2.2 2.2 4.2-4.4"/>',
  spark: '<path d="M11 3.5l1.9 5.4 5.4 1.9-5.4 1.9L11 18.1 9.1 12.7 3.7 10.8l5.4-1.9z"/><path d="M18.5 15.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z"/>',
  doc: '<path d="M7 3.5h7l4 4v13H7z"/><path d="M14 3.5v4h4"/><path d="M9.8 12.2h4.6M9.8 15.6h4.6"/>',
  layers: '<path d="M12 4l8 4-8 4-8-4z"/><path d="M4 12l8 4 8-4"/><path d="M4 16l8 4 8-4"/>',
  terminal: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 10l3 2.4L7 14.8M12.6 15h4.4"/>',
  check: '<circle cx="12" cy="12" r="8.6"/><path d="M8.4 12.2l2.5 2.5 4.8-5.1"/>',
  disk: '<ellipse cx="12" cy="6.5" rx="7" ry="3"/><path d="M5 6.5v11c0 1.7 3.1 3 7 3s7-1.3 7-3v-11"/><path d="M5 12c0 1.7 3.1 3 7 3s7-1.3 7-3"/>',
  loop: '<path d="M4.5 11.5a7.5 7.5 0 0113-4.6l2 2"/><path d="M19.5 4.5v4.8h-4.8"/><path d="M19.5 12.5a7.5 7.5 0 01-13 4.6l-2-2"/><path d="M4.5 19.5v-4.8h4.8"/>',
  gear: '<circle cx="12" cy="12" r="3.2"/><path d="M12 3.5v3M12 17.5v3M3.5 12h3M17.5 12h3M6 6l2.1 2.1M15.9 15.9L18 18M18 6l-2.1 2.1M8.1 15.9L6 18"/>',
  server: '<rect x="4" y="4" width="16" height="6.5" rx="1.6"/><rect x="4" y="13.5" width="16" height="6.5" rx="1.6"/><path d="M8 7.2h.01M8 16.8h.01"/>',
  branch: '<circle cx="6.5" cy="6" r="2.4"/><circle cx="6.5" cy="18" r="2.4"/><circle cx="17.5" cy="9" r="2.4"/><path d="M6.5 8.4v7.2M8.9 7c3.8.5 6.4 1 8.6 1.7"/>',
  flag: '<path d="M6 21V4"/><path d="M6 5h11.5l-2.2 4 2.2 4H6"/>',
  signal: '<path d="M3.5 12h3.2l2.2-6.5 4.2 13 2.4-6.5h4.5"/>',
  folder: '<path d="M3.5 7.5a2 2 0 012-2h4l2 2.2h7a2 2 0 012 2v7.8a2 2 0 01-2 2h-13a2 2 0 01-2-2z"/>',
  file: '<path d="M7 3.5h7l4 4v13H7z"/><path d="M14 3.5v4h4"/>',
  key: '<circle cx="8.2" cy="15.8" r="3.6"/><path d="M10.8 13.2L19 5M15.8 8.2l2.4 2.4M13.4 10.6l1.8 1.8"/>',
  mask: '<path d="M4 6.5c2.6 1.2 5.2 1.8 8 1.8s5.4-.6 8-1.8v6c0 4-3.6 7-8 8-4.4-1-8-4-8-8z"/><path d="M8.5 12.3h.01M15.5 12.3h.01"/>',
  clock: '<circle cx="12" cy="12" r="8.6"/><path d="M12 7.2V12l3.2 2"/>',
  chat: '<path d="M4 5.5h16v10.5H10.5L6.5 19.5V16H4z"/>',
  stack: '<rect x="4" y="4" width="16" height="4.4" rx="1.2"/><rect x="4" y="9.8" width="16" height="4.4" rx="1.2"/><rect x="4" y="15.6" width="16" height="4.4" rx="1.2"/>',
};

const KIND_ICON = { actor: 'user', gate: 'shield', model: 'spark', note: 'doc', box: 'layers' };

/** The icon of a node: the one its description names, else the one its kind has. */
export function iconFor(/** @type {FlowNode} */ node) {
  return node.icon && node.icon in ICONS ? node.icon : KIND_ICON[node.kind ?? 'box'];
}

export const ICON_NAMES = Object.freeze(Object.keys(ICONS));

const iconSvg = (/** @type {string} */ name, /** @type {string} */ extra = '') => `<svg viewBox="0 0 24 24" focusable="false" aria-hidden="true"${extra}>${ICONS[name] ?? ICONS.layers}</svg>`;

// -- the markup of a flow

const pointString = (/** @type {{x:number,y:number}} */ point) => `${fixed(point.x)} ${fixed(point.y)}`;
const pct = (/** @type {number} */ value, /** @type {number} */ of) => `${((value / of) * 100).toFixed(3)}%`;

/**
 * The figure of one flow, as a string of HTML. Every value that came from a description is escaped here, and nowhere else.
 *
 * @param {FlowSpec} spec
 * @param {FlowOptions} [options]
 */
export function renderFlow(spec, options = {}) {
  const g = GEOMETRY;
  const layout = layoutFlowFitted(spec, options);
  const { width, height, rects } = layout;
  const lean = layout.density === 'lean';
  const byId = layout.byId;

  const bandSvg = layout.bands
    .map(
      (band) =>
        `<g class="diagram__band diagram__band--${band.tone}"><rect class="diagram__band-fill" x="${band.x}" y="${fixed(band.y)}" width="${band.w}" height="${fixed(band.h)}" rx="16"/>` +
        `<rect class="diagram__band-tag" x="${fixed(band.tagX)}" y="${fixed(band.tagY)}" width="${band.tagW}" height="26" rx="13"/>` +
        `<text class="diagram__band-label" x="${fixed(band.tagX + band.tagW / 2)}" y="${fixed(band.tagY + 18)}" text-anchor="middle">${escapeHtml(band.label)}</text></g>`,
    )
    .join('');

  const chipSvg = layout.chips
    .map((chip) => {
      const arrow = chip.index < layout.chips.length - 1 ? `<path class="diagram__chip-arrow" d="M ${fixed(chip.x + chip.w + 6)} ${fixed(chip.y + chip.h / 2 - 5)} l 8 5 l -8 5"/>` : '';
      return (
        `<g class="diagram__chip"><rect x="${fixed(chip.x)}" y="${chip.y}" width="${fixed(chip.w)}" height="${chip.h}" rx="${chip.h / 2}"/>` +
        `<text x="${fixed(chip.x + chip.w / 2)}" y="${fixed(chip.y + chip.h / 2 + 5.2)}" text-anchor="middle">${escapeHtml(chip.label)}</text>${arrow}</g>`
      );
    })
    .join('');

  const wireSvg = layout.edges
    .map((edge) => {
      const c = edge.curve;
      const d = `M ${pointString(c.p0)} C ${pointString(c.c0)}, ${pointString(c.c1)}, ${pointString(c.p1)}`;
      const head = `M ${edge.head.map(pointString).join(' L ')} Z`;
      const spec_edge = spec.edges[edge.index];
      const from = byId.get(edge.from);
      const to = byId.get(edge.to);
      const label = edge.label
        ? `<g class="diagram__wire-label"><rect x="${fixed(edge.label.x)}" y="${fixed(edge.label.y)}" width="${edge.label.w}" height="${edge.label.h}" rx="9"/>` +
          edge.label.lines.map((line, at) => `<text x="${fixed(edge.label.cx)}" y="${fixed(edge.label.y + 5 + (at + 1) * g.pillLh - 4.5)}" text-anchor="middle">${escapeHtml(line)}</text>`).join('') +
          '</g>'
        : '';
      return (
        `<g class="diagram__wire${edge.dashed ? ' diagram__wire--dashed' : ''}" data-index="${edge.index}" data-from="${escapeHtml(edge.from)}" data-to="${escapeHtml(edge.to)}" ` +
        `data-title="${escapeHtml(`${from.label[0]} → ${to.label[0]}`)}" data-detail="${escapeHtml(edgeDetail(spec_edge, byId))}">` +
        `<path class="diagram__wire-glow" d="${d}"/><path class="diagram__wire-line" d="${d}"/><path class="diagram__wire-head" d="${head}"/>${label}</g>`
      );
    })
    .join('');

  const nodeHtml = spec.nodes
    .map((node) => {
      const r = rects[node.id];
      const hidden = nodeWords(node).length > 1 + (lean ? Math.min(1, node.label.length - 1) : node.label.length - 1) + (!lean && node.warn ? 1 : 0);
      const name = `<span class="diagram__node-head"><span class="diagram__node-icon" aria-hidden="true">${iconSvg(iconFor(node))}</span><span class="diagram__node-label">${escapeHtml(node.label[0])}</span></span>`;
      const subs = (lean ? node.label.slice(1, 2) : node.label.slice(1)).map((line) => `<span class="diagram__node-sub">${escapeHtml(line)}</span>`).join('');
      const warn = !lean && node.warn ? `<span class="diagram__node-warn">${escapeHtml(node.warn)}</span>` : '';
      return (
        `<button type="button" class="diagram__node diagram__node--${node.kind ?? 'box'}" data-node-id="${escapeHtml(node.id)}" aria-pressed="false" ` +
        `data-title="${escapeHtml(node.label[0])}" data-detail="${escapeHtml(nodeDetail(node))}"` +
        (hidden ? ` aria-label="${escapeHtml(nodeWords(node).join('. '))}"` : '') +
        ` style="left:${pct(r.x, width)};top:${pct(r.y, height)};width:${pct(r.w, width)};height:${pct(r.h, height)}">${name}${subs}${warn}</button>`
      );
    })
    .join('');

  const caption = options.caption === false ? '' : `<figcaption class="diagram__title">${escapeHtml(spec.title)}</figcaption>`;
  const steps = spec.edges.length;
  return (
    `<figure class="diagram" data-diagram="${escapeHtml(spec.id)}" data-diagram-id="${escapeHtml(spec.id)}" data-steps="${steps}" role="group" aria-label="${escapeHtml(spec.title)}" style="--dg-w:${width};--dg-h:${height}">` +
    `<div class="diagram__stage" style="aspect-ratio:${width} / ${height}">` +
    `<svg class="diagram__svg" viewBox="0 0 ${width} ${height}" aria-hidden="true" focusable="false"><g class="diagram__bands">${bandSvg}</g><g class="diagram__chips">${chipSvg}</g><g class="diagram__wires">${wireSvg}</g></svg>` +
    `<div class="diagram__nodes">${nodeHtml}</div></div>` +
    `<div class="diagram__tools"><button type="button" class="diagram__step-btn" data-diagram-prev aria-disabled="true"><span aria-hidden="true">‹</span> Prev</button>` +
    `<span class="diagram__badge" data-diagram-badge>Overview</span>` +
    `<button type="button" class="diagram__step-btn" data-diagram-next>Next <span aria-hidden="true">›</span></button></div>` +
    `<p class="diagram__detail" data-diagram-detail aria-live="polite"><strong class="diagram__detail-title">Overview</strong> <span class="diagram__detail-body">Select a node, or step through the flow.</span></p>` +
    `${caption}</figure>`
  );
}

// -- the tree

/** @typedef {{ name: string, note: string, depth: number, children: TreeEntry[] }} TreeEntry */

const TREE_LINE = /^((?:(?:│|\s)\s{3})*)(?:(?:├──|└──)\s)?(.*)$/u;

/**
 * A directory tree drawn in box characters, as nested entries: `name  # note`, one per line, the depth from the indent and the
 * branch characters.
 *
 * @param {string} text
 * @returns {TreeEntry[]}
 */
export function parseTree(text) {
  /** @type {TreeEntry[]} */
  const roots = [];
  /** @type {TreeEntry[]} */
  const stack = [];
  for (const raw of String(text).replace(/\r\n/g, '\n').split('\n')) {
    if (raw.trim() === '') continue;
    const match = TREE_LINE.exec(raw);
    if (!match) continue;
    const prefix = match[1];
    const connected = /(?:├──|└──)\s/.test(raw.slice(prefix.length));
    const depth = Math.round(prefix.length / 4) + (connected ? 1 : 0);
    const hash = match[2].indexOf('#');
    const name = (hash >= 0 ? match[2].slice(0, hash) : match[2]).trim();
    const note = hash >= 0 ? match[2].slice(hash + 1).trim() : '';
    /** @type {TreeEntry} */
    const entry = { name, note, depth, children: [] };
    while (stack.length > 0 && stack[stack.length - 1].depth >= depth) stack.pop();
    if (stack.length === 0) roots.push(entry);
    else stack[stack.length - 1].children.push(entry);
    stack.push(entry);
  }
  return roots;
}

/** Whether a block of text is a tree drawn in box characters, and not a box-and-arrow diagram that happens to have branches. */
export function isTreeText(/** @type {string} */ text) {
  return /├──|└──/.test(text) && !/[┌┐]/.test(text);
}

/**
 * The figure of one tree. A folder is a button that folds it; every row can be chosen, and the detail panel then says the path
 * and the note. `idPrefix` keeps the ids of two trees on one page apart.
 *
 * @param {TreeEntry[]} entries
 * @param {{ idPrefix?: string, label?: string }} [options]
 */
export function renderTree(entries, options = {}) {
  const prefix = options.idPrefix ?? 'tree';
  let counter = 0;
  /** @param {TreeEntry[]} list @param {string} parent @param {string} id */
  const list = (list_, parent, id) =>
    `<ul class="tree__list"${id ? ` id="${escapeHtml(id)}"` : ''}>${list_
      .map((entry) => {
        const folder = entry.children.length > 0 || entry.name.endsWith('/');
        const path = `${parent}${entry.name}`;
        const open = folder ? 'folder' : 'file';
        const icon = `<span class="tree__icon tree__icon--${open}" aria-hidden="true">${iconSvg(open)}</span>`;
        const note = entry.note ? `<span class="tree__note">${escapeHtml(entry.note)}</span>` : '';
        const choose = `data-path="${escapeHtml(path)}" data-note="${escapeHtml(entry.note)}"`;
        if (entry.children.length > 0) {
          counter += 1;
          const childId = `${prefix}-${counter}`;
          return (
            `<li class="tree__item tree__item--dir"><div class="tree__row"><button type="button" class="tree__toggle" aria-expanded="true" aria-controls="${childId}" ${choose}>` +
            `<span class="tree__chevron" aria-hidden="true"></span>${icon}<span class="tree__name">${escapeHtml(entry.name)}</span></button>${note}</div>` +
            `${list(entry.children, path.endsWith('/') ? path : `${path}/`, childId)}</li>`
          );
        }
        return (
          `<li class="tree__item tree__item--${open}"><div class="tree__row"><button type="button" class="tree__leaf" aria-pressed="false" ${choose}>` +
          `<span class="tree__chevron tree__chevron--none" aria-hidden="true"></span>${icon}<span class="tree__name">${escapeHtml(entry.name)}</span></button>${note}</div></li>`
        );
      })
      .join('')}</ul>`;
  return (
    `<figure class="tree" data-tree role="group" aria-label="${escapeHtml(options.label ?? 'File tree')}">${list(entries, '', '')}` +
    `<p class="diagram__detail" data-diagram-detail aria-live="polite"><strong class="diagram__detail-title">Path</strong> <span class="diagram__detail-body">Choose a row for its path.</span></p></figure>`
  );
}
