// The behavior of a drawn figure: a flow whose nodes can be chosen and whose edges can be stepped through, or a tree whose
// folders fold and whose rows can be chosen. It works on the markup diagram-kit.mjs writes and on nothing else, reading what it
// needs from data attributes, so it needs no description and no state from outside the figure.
//
// `bindFigure` is ONE self-contained function on purpose: the Reveal.js deck has no bundler, so scripts/workshop/build-slides.mjs
// writes this function's source into the page (`bindFigure.toString()`), and the Teaching SPA imports it. Nothing in it may refer
// to anything outside it.
//
// Keys, while focus is inside a figure: ArrowRight steps forward and ArrowLeft steps back, and when there is no step left in
// that direction the key is not taken, so it goes on to move the deck. Enter and Space press the focused button, and are kept
// from the deck (Reveal.js moves to the next slide on Space). The figure announces what it shows in its detail panel
// (aria-live polite). It starts nothing on its own and animates only what the stylesheet animates.
//
// Focus outlives the slide: a presenter chooses a node, the deck moves on, and the node still holds the keyboard. A figure that is
// not on show therefore takes none of these keys: the arrows go on to the deck whatever steps are left, Enter and Space are not
// kept from it, and the figure lets go of the keyboard (its focus goes back to the page) when an arrow reaches it, or when the
// arrow it handed to the deck has moved the deck on. A figure is not on show inside an element the page hides (`hidden`, or
// aria-hidden="true", which Reveal.js gives every slide but the one in view), or when none of it is in the part of the window the
// reader sees: above or below the window, or under the bar a page that scrolls from screen to screen keeps over its top, which its
// stylesheet says in scroll-padding (the Teaching SPA's does).
//
// A deck that does not look at a key which starts inside a widget (the Teaching SPA's does not: its widgets keep their own
// keys) never sees the arrow a figure has no step for. With `relayKeys` the figure hands that arrow to the document itself, as a
// key press of its own, so the presenter is not left on a figure that cannot be left from the keyboard. Reveal.js needs no relay:
// it hears every key that reaches the document. A figure in a dialog does not relay either: the deck behind it must not move.

/**
 * @param {HTMLElement} figure
 * @param {{ relayKeys?: boolean }} [options]
 * @returns {() => void} undoes every listener it added
 */
export function bindFigure(figure, options) {
  const relay = typeof options === 'object' && options !== null && options.relayKeys === true;
  const removers = [];
  const on = (target, type, handler) => {
    target.addEventListener(type, handler);
    removers.push(() => target.removeEventListener(type, handler));
  };
  const panel = figure.querySelector('[data-diagram-detail]');
  const titleOf = panel ? panel.querySelector('.diagram__detail-title') : null;
  const bodyOf = panel ? panel.querySelector('.diagram__detail-body') : null;
  const say = (title, body) => {
    if (titleOf) titleOf.textContent = title;
    if (bodyOf) bodyOf.textContent = body;
  };
  const initialTitle = titleOf ? titleOf.textContent : '';
  const initialBody = bodyOf ? bodyOf.textContent : '';

  // Whether the figure is on show: the slide or screen it is on is the one in front of the room. Reveal.js marks every other slide
  // `hidden` and aria-hidden="true" at once, and a page that scrolls (the Teaching SPA's) leaves a screen it moved off above or
  // below the window, its last lines under the bar it keeps over its top: the stylesheet gives that bar's height as scroll-padding.
  function onShow() {
    if (figure.closest('[hidden], [aria-hidden="true"]') !== null) return false;
    const view = figure.ownerDocument.defaultView;
    if (view === null) return true;
    const margins = view.getComputedStyle(figure.ownerDocument.documentElement);
    const box = figure.getBoundingClientRect();
    return box.bottom > (parseFloat(margins.scrollPaddingTop) || 0) && box.top < view.innerHeight - (parseFloat(margins.scrollPaddingBottom) || 0);
  }

  // Lets go of the keyboard: what holds focus inside the figure gives it back to the page, so the next key is the deck's.
  function release() {
    const held = figure.ownerDocument.activeElement;
    if (held && figure.contains(held) && typeof held.blur === 'function') held.blur();
  }

  // -- a tree: folders fold, rows are chosen
  if (figure.classList.contains('tree')) {
    const rows = Array.from(figure.querySelectorAll('.tree__toggle, .tree__leaf'));
    on(figure, 'click', (event) => {
      const row = event.target && event.target.closest ? event.target.closest('.tree__toggle, .tree__leaf') : null;
      if (!row || !figure.contains(row)) return;
      if (row.classList.contains('tree__toggle')) {
        const open = row.getAttribute('aria-expanded') !== 'true';
        const children = figure.ownerDocument.getElementById(row.getAttribute('aria-controls'));
        row.setAttribute('aria-expanded', String(open));
        if (children) children.hidden = !open;
        say(row.getAttribute('data-path') || '', (open ? 'Open. ' : 'Folded. ') + (row.getAttribute('data-note') || ''));
        return;
      }
      const chosen = row.getAttribute('aria-pressed') !== 'true';
      rows.forEach((other) => {
        if (other.classList.contains('tree__leaf')) other.setAttribute('aria-pressed', String(chosen && other === row));
      });
      if (chosen) say(row.getAttribute('data-path') || '', row.getAttribute('data-note') || 'No note.');
      else say(initialTitle, initialBody);
    });
    on(figure, 'keydown', (event) => {
      if ((event.key === ' ' || event.key === 'Enter') && event.target && event.target.closest && event.target.closest('button') && onShow()) event.stopPropagation();
    });
    return () => removers.forEach((remove) => remove());
  }

  // -- a flow: a node is chosen, or the edges are stepped through; the two do not mix
  const nodes = Array.from(figure.querySelectorAll('[data-node-id]'));
  const wires = Array.from(figure.querySelectorAll('.diagram__wire'));
  const back = figure.querySelector('[data-diagram-prev]');
  const forward = figure.querySelector('[data-diagram-next]');
  const badge = figure.querySelector('[data-diagram-badge]');
  const total = wires.length;
  let step = -1; // the edge the step-through is on; -1 before the first
  let chosen = null; // the id of the node chosen

  const canForward = () => step < total - 1;
  const canBack = () => step >= 0;

  function paint() {
    const wire = step >= 0 ? wires[step] : null;
    wires.forEach((one, index) => {
      const touches = chosen !== null && (one.getAttribute('data-from') === chosen || one.getAttribute('data-to') === chosen);
      one.classList.toggle('is-current', index === step);
      one.classList.toggle('is-active', index === step || touches);
    });
    nodes.forEach((one) => {
      const id = one.getAttribute('data-node-id');
      const pressed = id === chosen;
      const lit = pressed || (wire !== null && (wire.getAttribute('data-from') === id || wire.getAttribute('data-to') === id));
      one.setAttribute('aria-pressed', String(pressed));
      one.classList.toggle('is-lit', lit);
    });
    if (back) back.setAttribute('aria-disabled', String(!canBack()));
    if (forward) forward.setAttribute('aria-disabled', String(!canForward()));
    if (wire !== null) {
      if (badge) badge.textContent = 'Step ' + (step + 1) + ' of ' + total;
      say(wire.getAttribute('data-title') || '', wire.getAttribute('data-detail') || '');
    } else if (chosen !== null) {
      const node = nodes.find((one) => one.getAttribute('data-node-id') === chosen);
      if (badge) badge.textContent = 'Inspecting';
      say(node ? node.getAttribute('data-title') || '' : '', node ? node.getAttribute('data-detail') || '' : '');
    } else {
      if (badge) badge.textContent = 'Overview';
      say(initialTitle, initialBody);
    }
  }

  function goForward() {
    if (!canForward()) return false;
    chosen = null;
    step += 1;
    paint();
    return true;
  }

  function goBack() {
    if (!canBack()) return false;
    chosen = null;
    step -= 1;
    paint();
    return true;
  }

  on(figure, 'click', (event) => {
    const target = event.target && event.target.closest ? event.target : null;
    if (!target) return;
    const node = target.closest('[data-node-id]');
    if (node && figure.contains(node)) {
      const id = node.getAttribute('data-node-id');
      chosen = chosen === id ? null : id;
      step = -1;
      paint();
      return;
    }
    if (back && back.contains(target)) goBack();
    else if (forward && forward.contains(target)) goForward();
  });

  on(figure, 'keydown', (event) => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const arrow = event.key === 'ArrowRight' || event.key === 'ArrowLeft';
    const press = (event.key === ' ' || event.key === 'Enter') && Boolean(event.target && event.target.closest && event.target.closest('button'));
    if (!arrow && !press) return;
    const taking = onShow(); // out of sight, the figure takes nothing: with no step in either direction, an arrow goes on to the deck
    if (taking && event.key === 'ArrowRight' && canForward()) {
      event.preventDefault();
      event.stopPropagation();
      goForward();
    } else if (taking && event.key === 'ArrowLeft' && canBack()) {
      event.preventDefault();
      event.stopPropagation();
      goBack();
    } else if (taking && press) {
      event.stopPropagation(); // the button is pressed by the browser; the deck must not also take the key
    } else if (arrow) {
      if (!taking) release(); // out of sight, the figure lets go of the keyboard, so that the deck has it when it comes back to the figure
      if (relay) {
        const view = figure.ownerDocument.defaultView;
        event.preventDefault();
        event.stopPropagation();
        figure.ownerDocument.dispatchEvent(new view.KeyboardEvent('keydown', { key: event.key, code: event.code, bubbles: true, cancelable: true }));
        if (!onShow()) release(); // the deck moved on from the figure, and the keyboard goes with it
      }
    }
  });

  paint();
  return () => removers.forEach((remove) => remove());
}
