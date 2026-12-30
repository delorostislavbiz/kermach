// How the bottom line works for a person (plan 1.5.0 §4.4, points 5 and 6): the hints, the keys, and what goes when there is
// less room. The parts are drawn by the plugins Git and Limits, by hand, and the kit draws only its own elements: so its
// `Toolbar` and `Tooltip` cannot hold them, and their rules are kept here.
// - A part is a button, a link, a line of a person's own plugin, or an element with `data-part`. One of them is in the order
//   of Tab; ← → Home End go to the others as they stand on the screen, whatever their order in the document is.
// - The hint is the `data-tip` of the element under the pointer, or of the part with the focus of the keyboard. Esc closes it;
//   the next Esc leaves the line.
// - `data-room` of the line: 0 all of it, 1 without the bars, 2 with icons in the place of the names, 3 with the words of git
//   cut, 4 with a second row. It is measured: the width of the words depends on the language, the font and what stands there.

const PARTS = 'button, a[href], [data-part], [data-plugin]';
/** The order of the keys: the part to go to from `at`, or -1 when the key is not one of the line. */
export const goTo = (key: string, at: number, count: number): number => {
  if (!count) return -1;
  if (key === 'ArrowRight') return (at + 1) % count;
  if (key === 'ArrowLeft') return (at - 1 + count) % count;
  if (key === 'Home') return 0;
  return key === 'End' ? count - 1 : -1;
};
/** The first step of less room at which the line fits; the last one when none does. */
export const roomOf = (fits: (step: number) => boolean): number => {
  for (let step = 0; step < LAST_ROOM; step++) if (fits(step)) return step;
  fits(LAST_ROOM);
  return LAST_ROOM;
};
const LAST_ROOM = 4;
/** How long the pointer stays on a part before its hint comes, in ms. */
export const HINT_AFTER_MS = 400;

const seen = (el: Element) => el.getClientRects().length > 0;
const partsOf = (line: HTMLElement): HTMLElement[] =>
  [...line.querySelectorAll<HTMLElement>(PARTS)]
    .filter(seen)
    .map((el) => ({ el, x: el.getBoundingClientRect().left }))
    .sort((a, b) => a.x - b.x)
    .map(({ el }) => el);

/** Makes the parts of the line one stop of Tab with hints, and fits them into its width. Answers how to stop. */
export const workLine = (line: HTMLElement, leave: () => void): (() => void) => {
  const doc = line.ownerDocument;
  const win = doc.defaultView as Window & typeof globalThis;
  const tip = doc.createElement('div');
  tip.id = 'bottomTip';
  // The words are the name of the part already: a reader of the screen must not say them twice.
  tip.setAttribute('aria-hidden', 'true');
  tip.hidden = true;
  doc.body.append(tip);
  let of: HTMLElement | null = null;
  let later = 0;
  const hide = () => {
    win.clearTimeout(later);
    of = null;
    tip.hidden = true;
  };
  const show = (el: HTMLElement) => {
    win.clearTimeout(later);
    const words = el.dataset['tip'];
    if (!words) return hide();
    of = el;
    if (tip.textContent !== words) tip.textContent = words;
    tip.hidden = false;
    const at = el.getBoundingClientRect();
    const box = line.getBoundingClientRect();
    const left = at.left + (at.width - tip.offsetWidth) / 2;
    tip.style.left = `${Math.max(box.left + 4, Math.min(left, box.right - tip.offsetWidth - 4))}px`;
    tip.style.top = `${box.top - tip.offsetHeight - 6}px`;
  };

  /** The part the keyboard was on last, and whether the focus is in the line now. */
  let stop: HTMLElement | null = null;
  let inside = false;
  const stops = () => {
    const parts = partsOf(line);
    if (!stop || !parts.includes(stop)) {
      const was = stop;
      stop = parts[0] ?? null;
      // The part with the focus is gone ("Cancel" was pressed): the focus goes to the first one, not to nothing.
      if (was && inside && (doc.activeElement === doc.body || !doc.activeElement)) stop?.focus();
      if (!stop) inside = false;
    }
    for (const el of parts) {
      const at = el === stop ? 0 : -1;
      if (el.tabIndex !== at || !el.hasAttribute('tabindex')) el.tabIndex = at;
      // A line of a person's own plugin is a plain element with a click.
      if (el.dataset['plugin'] !== undefined) {
        if (el.onclick) el.setAttribute('role', 'button');
        else el.removeAttribute('role');
      }
    }
  };
  const fit = () => {
    const edge = parseFloat(win.getComputedStyle(line).paddingRight) || 0;
    const kids = [...line.children];
    const step = roomOf((n) => {
      line.dataset['room'] = String(n);
      const end = line.getBoundingClientRect().right - edge + 1;
      return kids.every((el) => !seen(el) || el.getBoundingClientRect().right <= end);
    });
    line.dataset['room'] = String(step);
  };
  const settle = () => {
    stops();
    if (of) of.isConnected && seen(of) ? show(of) : hide();
  };
  const again = () => {
    fit();
    settle();
  };
  // The browser tells of the sizes: the height of the line may not change now. A second row makes the work above lower, whose
  // size has been told already, and the browser reports a "ResizeObserver loop". So a step with another height waits for a
  // timer, and not for a frame: a hidden window has none. The other steps are taken at once.
  let higher = 0;
  const resized = () => {
    const room = line.dataset['room'] ?? '';
    const height = line.offsetHeight;
    fit();
    if (line.offsetHeight !== height) {
      line.dataset['room'] = room;
      win.clearTimeout(higher);
      higher = win.setTimeout(again, 0);
    }
    settle();
  };

  const tipped = (e: Event) => (e.target as Element | null)?.closest<HTMLElement>('[data-tip]') ?? null;
  const on = <K extends keyof HTMLElementEventMap>(what: K, act: (e: HTMLElementEventMap[K]) => void) => {
    line.addEventListener(what, act);
    return () => line.removeEventListener(what, act);
  };
  const offs = [
    on('pointerover', (e) => {
      const el = tipped(e);
      if (el === of) return;
      const open = !tip.hidden;
      hide();
      if (!el) return;
      // From part to part the next hint comes at once.
      if (open) show(el);
      else later = win.setTimeout(() => el.isConnected && show(el), HINT_AFTER_MS);
    }),
    on('pointerleave', hide),
    // A press opens something of its own.
    on('pointerdown', hide),
    on('focusin', (e) => {
      const el = (e.target as HTMLElement).closest<HTMLElement>(PARTS);
      if (!el) return;
      inside = true;
      stop = el;
      stops();
      if (el.matches(':focus-visible')) show(el);
    }),
    on('focusout', (e) => {
      const el = e.target as HTMLElement;
      hide();
      queueMicrotask(() => {
        if (el.isConnected && !line.contains(doc.activeElement)) inside = false;
      });
    }),
    on('keydown', (e) => {
      if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
      const el = (e.target as HTMLElement).closest<HTMLElement>(PARTS);
      if (!el) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (tip.hidden) leave();
        else hide();
        return;
      }
      if ((e.key === 'Enter' || e.key === ' ') && el.getAttribute('role') === 'button') {
        e.preventDefault();
        el.click();
        return;
      }
      const parts = partsOf(line);
      const to = parts[goTo(e.key, parts.indexOf(el), parts.length)];
      if (!to) return;
      e.preventDefault();
      to.focus();
    }),
  ];
  const changed = new win.MutationObserver(again);
  changed.observe(line, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: ['hidden', 'data-tip'],
  });
  const sized = new win.ResizeObserver(resized);
  sized.observe(line);
  // The window tells of its size before the sizes on the page are told: a second row comes in the same picture.
  win.addEventListener('resize', again);
  again();
  return () => {
    changed.disconnect();
    sized.disconnect();
    win.removeEventListener('resize', again);
    win.clearTimeout(higher);
    for (const off of offs) off();
    hide();
    tip.remove();
  };
};
