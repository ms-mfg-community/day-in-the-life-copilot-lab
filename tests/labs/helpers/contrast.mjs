// WCAG 2.x colour contrast, for the acceptance checks that measure what the browser actually drew.
//
//   import { contrastOf } from './helpers/contrast.mjs';
//   const layers = ['rgba(184, 134, 15, 0.12)', 'rgba(0, 0, 0, 0)', 'rgb(242, 245, 248)']; // the element's own background first
//   contrastOf('rgb(122, 88, 6)', layers);                                                 // text colour against what is behind it
//
// Colours are the strings getComputedStyle returns (rgb(), rgba(), in comma or space syntax) and the hex and `transparent`
// forms a stylesheet uses. A colour this does not understand throws: a NaN would pass `ratio >= 4.5` for the wrong reason.
// Unit-tested by lab-studio/server/tests/kit-contrast.test.ts.

const CHANNEL_MAX = 255;
/** What the browser paints behind a page that sets no background of its own. */
const CANVAS = 'rgb(255, 255, 255)';

const unreadable = (css) => new Error(`contrast: cannot read the colour ${JSON.stringify(css)}`);

/** One 0-255 channel from its text, a number. */
function channel(text, css) {
  const value = Number(text);
  if (!Number.isFinite(value) || value < 0 || value > CHANNEL_MAX) throw unreadable(css);
  return value;
}

/** An alpha from its text: a number from 0 to 1, or a percentage. */
function alpha(text, css) {
  const value = text.endsWith('%') ? Number(text.slice(0, -1)) / 100 : Number(text);
  if (!Number.isFinite(value) || value < 0 || value > 1) throw unreadable(css);
  return value;
}

function fromHex(digits) {
  const full = digits.length <= 4 ? [...digits].map((digit) => digit + digit).join('') : digits;
  const [r, g, b, a = CHANNEL_MAX] = full.match(/../g).map((pair) => parseInt(pair, 16));
  return { r, g, b, a: a / CHANNEL_MAX };
}

function fromFunction(body, css) {
  const parts = body.trim().split(/[\s,/]+/).filter(Boolean);
  if (parts.length !== 3 && parts.length !== 4) throw unreadable(css);
  const [r, g, b] = parts.slice(0, 3).map((part) => channel(part, css));
  return { r, g, b, a: parts.length === 4 ? alpha(parts[3], css) : 1 };
}

/** `{ r, g, b, a }` (channels 0-255, a 0-1) from a CSS colour: rgb(), rgba(), #rgb, #rrggbb, #rrggbbaa or `transparent`. */
export function parseColor(css) {
  const text = String(css).trim().toLowerCase();
  if (text === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };
  const hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(text);
  if (hex) return fromHex(hex[1]);
  const fn = /^rgba?\(([^)]*)\)$/.exec(text);
  if (fn) return fromFunction(fn[1], css);
  throw unreadable(css);
}

const asColor = (value) => (typeof value === 'string' ? parseColor(value) : value);

/** `top` painted over `bottom`, by the usual "over" rule. A colour may be a string or a parsed one. */
export function compositeOver(top, bottom) {
  const [over, under] = [asColor(top), asColor(bottom)];
  const a = over.a + under.a * (1 - over.a);
  if (a === 0) return { r: 0, g: 0, b: 0, a: 0 };
  const mix = (key) => (over[key] * over.a + under[key] * under.a * (1 - over.a)) / a;
  return { r: mix('r'), g: mix('g'), b: mix('b'), a };
}

/** WCAG's relative luminance of an opaque colour, 0 (black) to 1 (white). */
export function relativeLuminance(color) {
  const { r, g, b } = asColor(color);
  const linear = (value) => {
    const unit = value / CHANNEL_MAX;
    return unit <= 0.03928 ? unit / 12.92 : ((unit + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

/**
 * What an element's background looks like once everything behind it shows through: `layers` are its computed
 * background colours, the element's own first and then each ancestor's outward. Whatever is still see-through at the
 * outermost layer is painted over `canvas`.
 */
export function effectiveBackground(layers, canvas = CANVAS) {
  return layers.reduceRight((behind, layer) => compositeOver(layer, behind), asColor(canvas));
}

/** Opacity is summed in floating point, so "fully opaque" has to allow for the last digit. */
const OPAQUE = 1 - 1e-9;

/** The WCAG contrast ratio, 1 to 21, of `foreground` over an opaque `background`. A see-through foreground is composited first. */
export function contrastRatio(foreground, background) {
  const behind = asColor(background);
  if (behind.a < OPAQUE) throw new Error('contrast: the background is not opaque; flatten it with effectiveBackground first');
  const [light, dark] = [relativeLuminance(compositeOver(foreground, behind)), relativeLuminance(behind)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

/** The contrast of text coloured `color` over the element backgrounds in `layers` (see effectiveBackground). */
export function contrastOf(color, layers) {
  return contrastRatio(color, effectiveBackground(layers));
}
