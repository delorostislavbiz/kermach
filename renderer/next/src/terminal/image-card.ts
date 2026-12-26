// The card of a picture, "[Image #N]" of Claude Code (docs/renderer-inventory.md X11, t1148), ported from renderer/terminal.js.
// On hover (after 250 ms) or on a click a small card with the picture appears right in the terminal, under the row with the number,
// or above it if there is no room; it never goes past the edge of the pane. It is not a window or a tab, as a user asked on 20.10.
// main finds the picture by number in the conversation journal of the tab (`term:image`). The card does not catch the mouse
// (pointer-events: none), so selection and input go to the terminal as usual. It goes away when the mouse leaves the number or the
// pane, on scrolling, the wheel, a new size, or any key. On a card opened by a click, Esc only closes it: in Claude Code Esc
// interrupts the agent. Which text is a picture: links.ts `findImages`. The click is set in open-link.ts, with the other presses.
import type { ITerminalOptions, Terminal } from '@xterm/xterm';
import { findImages, type Cell, type Picture } from './links.ts';
import { THEME } from './options.ts';

export type CardTerm = Pick<
  Terminal,
  'cols' | 'rows' | 'buffer' | 'options' | 'registerLinkProvider' | 'onScroll' | 'onResize'
>;
export type CardDeps = {
  /** The two words of the card, in the language of the page. */
  readonly text: (of: 'imageLoading' | 'imageMissing') => string;
  /** The picture of a tab by its number in the text: `term:image`. */
  readonly image: (sid: string, n: number) => unknown;
  /** The tab of the pane, read when the picture is asked for. */
  readonly sid: () => string;
};
/** What opened the card. */
export type By = 'hover' | 'click';

const field = (answer: unknown, name: string): unknown =>
  typeof answer === 'object' && answer !== null ? Reflect.get(answer, name) : undefined;

/** The card of the pane. `at` finds the picture under the mouse, `show` opens its card, `close` takes everything off. */
export const openImageCard = (
  pane: HTMLElement,
  term: CardTerm,
  deps: CardDeps,
): {
  readonly at: (ev: MouseEvent) => Picture | null;
  readonly show: (img: Picture, by: By) => void;
  readonly close: () => void;
} => {
  const { text: word, image, sid } = deps;
  const listeners = new AbortController();
  const { signal } = listeners;
  let card: { readonly el: HTMLElement; readonly key: string; by: By } | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const hide = (): void => {
    clearTimeout(timer);
    if (card) {
      card.el.remove();
      card = null;
    }
  };

  const show = (img: Picture, by: By): void => {
    clearTimeout(timer);
    const key = `${img.n}:${img.range.start.x}:${img.range.start.y}`;
    if (card && card.key === key) {
      if (by === 'click') card.by = by;
      return;
    }
    hide();
    const th: ITerminalOptions['theme'] = term.options.theme || THEME;
    const el = document.createElement('div');
    el.className = 'img-card';
    el.style.cssText = `position:absolute;z-index:20;pointer-events:none;padding:4px;border-radius:var(--corner, 6px);box-shadow:0 4px 16px rgba(0,0,0,.45);background:${th?.background};border:1px solid ${th?.brightBlack};color:${th?.foreground};font:12px system-ui,sans-serif;white-space:nowrap`;
    const me = { el, key, by };
    card = me;
    /** Place the card under the number row or above it, inside the pane. The card size is known only after it is in the page. */
    const place = (): void => {
      const box = pane.querySelector('.xterm-screen')?.getBoundingClientRect();
      const pb = pane.getBoundingClientRect();
      if (!box || !box.width) return;
      const cw = box.width / term.cols;
      const ch = box.height / term.rows;
      const row = img.range.start.y - 1 - term.buffer.active.viewportY;
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      const top = box.top - pb.top;
      const below = top + (row + 1) * ch + 2;
      const above = top + row * ch - h - 2;
      el.style.top = `${below + h <= pb.height || above < 0 ? Math.max(0, Math.min(below, pb.height - h)) : above}px`;
      el.style.left = `${Math.max(0, Math.min(box.left - pb.left + (img.range.start.x - 1) * cw, pb.width - w))}px`;
    };
    const say = (text: string): void => {
      if (card !== me) return;
      el.textContent = text;
      place();
    };
    say(word('imageLoading'));
    pane.appendChild(el);
    place();
    const missing = (): void => say(word('imageMissing'));
    // A call that is rejected is the same as no picture.
    Promise.resolve(image(sid(), img.n)).then((r) => {
      if (card !== me) return;
      const url = field(r, 'url');
      if (typeof url !== 'string' || !url) return missing();
      const pic = new Image();
      // At most a third of the pane in width and half in height, and no more than 360x240: this is a hint, not a viewer.
      const pb = pane.getBoundingClientRect();
      pic.style.cssText = `display:block;max-width:${Math.max(80, Math.min(360, pb.width / 3))}px;max-height:${Math.max(60, Math.min(240, pb.height / 2))}px;border-radius:var(--corner, 3px)`;
      pic.onload = () => {
        if (card !== me) return;
        el.replaceChildren(pic);
        place();
      };
      pic.onerror = missing;
      pic.src = url;
    }, missing);
  };

  const provided = term.registerLinkProvider({
    provideLinks: (y, done) => {
      const list = findImages(term, y).map((img) => ({
        text: img.text,
        range: img.range,
        decorations: { pointerCursor: true, underline: true },
        hover: () => {
          clearTimeout(timer);
          timer = setTimeout(() => show(img, 'hover'), 250);
        },
        leave: hide,
        activate: () => {},
      }));
      done(list.length ? list : undefined);
    },
  });
  const scrolled = term.onScroll(hide);
  const resized = term.onResize(hide);
  pane.addEventListener('wheel', hide, { capture: true, passive: true, signal });
  pane.addEventListener('mouseleave', hide, { signal });
  pane.addEventListener(
    'keydown',
    (ev) => {
      if (!card) return;
      const swallow = ev.key === 'Escape' && card.by === 'click';
      hide();
      if (swallow) {
        ev.preventDefault();
        ev.stopPropagation();
      }
    },
    { capture: true, signal },
  );

  /** The cell of the buffer under the mouse, 1-based. */
  const cellAt = (ev: MouseEvent): Cell | null => {
    const box = pane.querySelector('.xterm-screen')?.getBoundingClientRect();
    if (!box?.width || !box.height) return null;
    return {
      x: Math.floor(((ev.clientX - box.left) / box.width) * term.cols) + 1,
      y: Math.floor(((ev.clientY - box.top) / box.height) * term.rows) + 1 + term.buffer.active.viewportY,
    };
  };
  const at = (ev: MouseEvent): Picture | null => {
    const c = cellAt(ev);
    if (!c) return null;
    const under = ({ range: { start: s, end: e } }: Picture): boolean =>
      (c.y > s.y || (c.y === s.y && c.x >= s.x)) && (c.y < e.y || (c.y === e.y && c.x <= e.x));
    return findImages(term, c.y).find(under) ?? null;
  };

  return {
    at,
    show,
    close: () => {
      hide();
      listeners.abort();
      provided.dispose();
      scrolled.dispose();
      resized.dispose();
    },
  };
};

export type ImageCard = ReturnType<typeof openImageCard>;
