// The chosen tab in view in the list (docs/renderer-inventory.md P14, t2108).

/** The place of `el` in `box`; the first row of a group keeps its head in view. */
export const revealIn = (box: HTMLElement, el: HTMLElement): void => {
  const b = box.getBoundingClientRect();
  const r = el.getBoundingClientRect();
  const before = el.previousElementSibling;
  const head = before && before.classList.contains('grp') ? before.getBoundingClientRect() : null;
  const lo = (head ? head.top - 6 : r.top) - b.top;
  const hi = r.bottom - b.bottom;
  if (lo < 0) box.scrollTop += lo;
  else if (hi > 0) box.scrollTop += Math.min(hi, lo);
};
/**
 * The chosen one into view, at once: a mount hears its args after the host has committed the redraw, so the chosen tab is
 * there. As the legacy `revealActive` inside `render`: a reveal a frame later would undo a wheel that came in between.
 */
export const reveal = (box: HTMLElement): void => {
  const el = box.querySelector<HTMLElement>('.on[data-sid]');
  if (el) revealIn(box, el);
};
