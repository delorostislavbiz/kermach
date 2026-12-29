// The chosen tab in view: in the list and in the strip (docs/renderer-inventory.md P14, t2108).

/** The place of `el` in `box` across (the strip) or down (the list); the first row of a group keeps its head in view. */
export const revealIn = (box: HTMLElement, el: HTMLElement, across: boolean): void => {
  const b = box.getBoundingClientRect();
  const r = el.getBoundingClientRect();
  const before = el.previousElementSibling;
  const head = !across && before && before.classList.contains('grp') ? before.getBoundingClientRect() : null;
  const lo = across ? r.left - b.left : (head ? head.top - 6 : r.top) - b.top;
  const hi = across ? r.right - b.right : r.bottom - b.bottom;
  if (lo < 0) box[across ? 'scrollLeft' : 'scrollTop'] += lo;
  else if (hi > 0) box[across ? 'scrollLeft' : 'scrollTop'] += Math.min(hi, lo);
};
/**
 * The chosen one into view, at once: a mount hears its args after the host has committed the redraw, so the chosen tab is
 * there. As the legacy `revealActive` inside `render`: a reveal a frame later would undo a wheel that came in between.
 */
export const reveal = (box: HTMLElement, across: boolean): void => {
  const el = box.querySelector<HTMLElement>('.on[data-sid]');
  if (el) revealIn(box, el, across);
};
