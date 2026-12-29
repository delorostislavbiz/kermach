// `host.pages` of the built-in plugins on the new project page (docs/renderer-design.md §6.1), from
// renderer/project-page.js `addPageTab` and `pageApi`: the page tabs of the plugins and their items of the menu "+".
// - `addTab` makes the element `.pane.page[data-sid]` itself, puts it in #panes and gives the tab at once: the plugin writes
//   into its `pane` right away and keeps its own classes on it. The view of the page does not draw it; the model of the
//   tabs has the tab as data (tabs.ts `pageAdded`), and the closures of the plugin (`focus`, `close`, `look`) stay here.
// - The returned tab is the one the plugin keeps: its `pos` follows the place the page gives it (a move, a close on its
//   left), as the legacy tab object does; Infinity is "always at the end".
// - `seen` is what the page told after a change: the places of the page tabs, the tab on the screen, and in a layout
//   (P34) which pages are in a part, the focused one, and the place of each in its part. A page on the screen has the
//   class `on` and gets the focus after the plugin's own work (`setTimeout`, t408); a page the page closed another way
//   loses its element.
// - A press in a page in view in another part of a layout, or the focus that comes into it (a site takes the press itself,
//   and only the focus is seen), is told: the focus of the layout goes to its part (P34, project-page.js:723). The
//   listeners stand on the pane in the capture phase, so the plugin cannot stop the event before them. The page's own
//   `focus` is not called then: what was pressed in it has the focus.
// - The items of "+" are data in the page; their actions stay here, and the page tells which one was pressed.
// - `close` is the cross of a page tab or "Close tab": the plugin's own close may keep it, by false or a promise of
//   false (t220, project-page.js:1100); a page without its own close closes at once.
// - `look` of the plugin (P17): the page tab has "Colour and icon" in its menu. The choice goes on the tab the plugin
//   keeps, then the watchers are told, then `look` is called, in the order of the legacy `tabMenu` (project-page.js:1218).
import { Schema } from 'effect';
import { PAGE_END } from '../project/tabs.ts';
import { safeColor } from '../shared/icons.ts';
import { Lucide } from '../shared/menu.ts';

/** What the work of the pages tells the page. */
export type PageTold =
  | {
      readonly what: 'page';
      readonly sid: string;
      readonly kind: string;
      readonly title: string;
      readonly color: string;
      readonly icon: string;
      readonly pos: number;
      /** Its plugin takes a colour and an icon. */
      readonly look?: true;
    }
  | {
      readonly what: 'pageSet';
      readonly sid: string;
      readonly title?: string;
      readonly url?: string;
      readonly color?: string;
      readonly icon?: string;
      readonly busy?: boolean;
    }
  | { readonly what: 'dropped'; readonly sid: string }
  | { readonly what: 'show'; readonly sid: string }
  /** The page was pressed, or the focus came into it, while another tab is the one on the screen. */
  | { readonly what: 'focused'; readonly sid: string }
  | {
      readonly what: 'button';
      readonly id: string;
      readonly label: string;
      readonly icon: string;
      readonly color: string;
      readonly note?: string;
      readonly sign?: typeof Lucide.Type;
    }
  | { readonly what: 'unbutton'; readonly id: string };

/** What a plugin gives `addTab`. */
export type PageAsk = {
  readonly sid: string;
  readonly kind: string;
  readonly title: string;
  readonly icon: string;
  readonly color: string;
  readonly pos?: number;
  readonly focus?: () => void;
  readonly close?: () => unknown;
  readonly look?: (look: { color: string; icon: string }) => void;
};
type PaneEl = {
  className: string;
  dataset: Record<string, string | undefined>;
  classList: { toggle: (name: string, on: boolean) => unknown; contains: (name: string) => boolean };
  style?: { setProperty: (name: string, value: string) => void; removeProperty: (name: string) => unknown };
  addEventListener?: (type: 'mousedown' | 'focusin', on: () => void, capture: true) => void;
  remove: () => void;
};
/** A page tab as the page tells it: its place in the strip; in a layout whether it is in a part, the focused one, and where. */
export type PageSeen = {
  readonly sid: string;
  readonly pos: number;
  readonly on?: boolean;
  readonly focus?: boolean;
  readonly style?: Readonly<Record<string, string>>;
};
/** The tab a plugin gets and keeps. */
export type PageTab = {
  readonly sid: string;
  readonly kind: string;
  title: string;
  color: string;
  icon: string;
  readonly alive: true;
  readonly state: '';
  readonly pane: PaneEl;
  pos: number;
  url?: string;
  busy?: boolean;
};
type DocLike = {
  readonly createElement: (tag: 'div') => PaneEl;
  readonly getElementById: (id: string) => { appendChild: (el: PaneEl) => unknown } | null;
};
type Held = { readonly tab: PageTab; readonly ask: PageAsk; seen: boolean; style: readonly string[] };

const GREY = '#8D91A5';
const isLucide = Schema.is(Lucide);
const ownPos = (pos: unknown): number | null =>
  pos === Infinity ? PAGE_END : typeof pos === 'number' && Number.isInteger(pos) && pos >= 0 ? pos : null;

/**
 * The pages of the plugins of one page. `tell` goes to the page; `isActive` and `strip` (how many tabs the strip has) are
 * what the page told last.
 */
export const makePages = (
  doc: DocLike,
  tell: (told: PageTold) => void,
  page: { readonly isActive: (sid: string) => boolean; readonly strip: () => number },
) => {
  const held = new Map<string, Held>();
  const clicks = new Map<string, () => void>();
  let shown = '';
  let focused = 0;
  /** The page pressed last, until the page of the window shows it: it has the focus already. '' none. */
  let pressedIn = '';
  const focusOf = (sid: string): void => {
    const h = held.get(sid);
    // Another tab may be on the screen by then: it keeps the focus (project-page.js:859).
    if (h?.ask.focus) setTimeout(() => shown === sid && held.get(sid) === h && h.ask.focus?.(), 0);
  };
  const drop = (sid: string): void => {
    const h = held.get(sid);
    if (!h) return;
    held.delete(sid);
    h.tab.pane.remove();
  };
  const api = {
    addTab: (o: PageAsk): PageTab => {
      const had = held.get(o.sid);
      if (had) return had.tab;
      const pane = doc.createElement('div');
      pane.className = 'pane page';
      pane.dataset['sid'] = o.sid;
      doc.getElementById('panes')?.appendChild(pane);
      // A tab without a place goes to the end, after the ones added before the page told the strip again.
      const unseen = [...held.values()].filter((h) => !h.seen).length;
      const pos = ownPos(o.pos) ?? page.strip() + unseen;
      const tab: PageTab = {
        sid: o.sid,
        kind: o.kind,
        title: o.title,
        color: safeColor(o.color),
        icon: o.icon,
        alive: true,
        state: '',
        pane,
        pos: pos === PAGE_END ? Infinity : pos,
      };
      held.set(o.sid, { tab, ask: o, seen: false, style: [] });
      const pressed = (): void => {
        if (o.sid === shown || !pane.classList.contains('on')) return;
        pressedIn = o.sid;
        tell({ what: 'focused', sid: o.sid });
      };
      pane.addEventListener?.('mousedown', pressed, true);
      pane.addEventListener?.('focusin', pressed, true);
      tell({
        what: 'page',
        sid: o.sid,
        kind: o.kind,
        title: o.title,
        color: o.color,
        icon: o.icon,
        pos,
        ...(o.look && { look: true }),
      });
      return tab;
    },
    /** A plugin closes its page when it stops: no question, and the daemon is not asked. */
    removeTab: (sid: string): void => {
      const h = held.get(sid);
      if (!h) return;
      h.ask.close?.();
      drop(sid);
      tell({ what: 'dropped', sid });
    },
    setTab: (
      sid: string,
      f: { title?: string; url?: string; color?: string; icon?: string; busy?: boolean } | null | undefined,
    ): void => {
      const tab = held.get(sid)?.tab;
      if (!tab || !f || typeof f !== 'object') return;
      const pick = {
        ...(typeof f.title === 'string' && { title: f.title }),
        ...(typeof f.url === 'string' && { url: f.url }),
        ...(typeof f.color === 'string' && { color: f.color }),
        ...(typeof f.icon === 'string' && { icon: f.icon }),
        ...(typeof f.busy === 'boolean' && { busy: f.busy }),
      };
      // The tab the plugin keeps has them at once (project-page.js:2375); empty words change nothing.
      if (pick.title) tab.title = pick.title;
      if (pick.url !== undefined) tab.url = pick.url;
      if (pick.color) tab.color = safeColor(pick.color);
      if (pick.icon) tab.icon = pick.icon;
      if (pick.busy !== undefined) tab.busy = pick.busy;
      tell({ what: 'pageSet', sid, ...pick });
    },
    /** A plugin shows a tab, its page or an agent's after a snapshot (t398). */
    show: (sid: string): void => {
      if (typeof sid === 'string' && sid) tell({ what: 'show', sid });
    },
    isActive: (sid: string): boolean => page.isActive(sid),
    /**
     * An item of "New tab"; the same id again takes the new words and action at the same place (t304). `note` says in a short
     * line what it does; `sign` is its drawing of Lucide, one the pages have (icons-data.ts), and comes before `icon`.
     */
    addButton: (
      id: string,
      label: string,
      onClick: () => void,
      look?: { icon?: string; color?: string; note?: string; sign?: string },
    ): void => {
      if (typeof id !== 'string' || !id) return;
      clicks.set(id, onClick);
      tell({
        what: 'button',
        id,
        label: String(label ?? '').replace(/^\+\s*/, ''),
        icon: look?.icon || 'plus',
        color: look?.color || GREY,
        ...(look?.note && { note: String(look.note) }),
        ...(isLucide(look?.sign) && { sign: look.sign }),
      });
    },
    removeButton: (id: string): void => {
      clicks.delete(id);
      tell({ what: 'unbutton', id });
    },
  };
  return {
    api,
    has: (sid: string): boolean => held.has(sid),
    /** The page asks to close a page tab; false when the plugin threw. */
    close: async (sid: string): Promise<boolean> => {
      const h = held.get(sid);
      if (!h) return true;
      let ok: unknown;
      try {
        ok = await h.ask.close?.();
      } catch {
        return false;
      }
      if (ok === false || held.get(sid) !== h) return true;
      drop(sid);
      tell({ what: 'dropped', sid });
      return true;
    },
    /** The page told its page tabs with their places, the tab on the screen, and its count of asks for the focus. */
    seen: (pages: readonly PageSeen[], active: string, focus: number): void => {
      const now = new Map(pages.map((p) => [p.sid, p]));
      for (const [sid, h] of held) if (h.seen && !now.has(sid)) drop(sid);
      for (const [sid, h] of held) {
        const p = now.get(sid);
        const pane = h.tab.pane;
        if (p) {
          h.seen = true;
          h.tab.pos = p.pos === PAGE_END ? Infinity : p.pos;
        }
        pane.classList.toggle('on', p?.on ?? sid === active);
        pane.classList.toggle('focus', !!p?.focus);
        // The place in a part is written on the element; out of a layout it is taken off.
        const style = p?.style ?? {};
        for (const k of h.style) if (!(k in style)) pane.style?.removeProperty(k);
        for (const [k, v] of Object.entries(style)) pane.style?.setProperty(k, v);
        h.style = Object.keys(style);
      }
      const again = focus !== focused && active === shown;
      focused = focus;
      if (active !== shown || again) {
        const has = !again && active === pressedIn;
        shown = active;
        pressedIn = '';
        if (!has) focusOf(active);
      }
    },
    /** "Colour and icon" chosen for a page tab; `redraw` tells the watchers, before the plugin takes the choice. */
    look: (sid: string, chosen: { readonly color: string; readonly icon: string }, redraw: () => void): void => {
      const h = held.get(sid);
      if (h && chosen.color) h.tab.color = safeColor(chosen.color);
      if (h && chosen.icon) h.tab.icon = chosen.icon;
      redraw();
      // As in the legacy async `tabMenu`: a `look` that throws is an unhandled rejection, and the page goes on.
      void (async () => h?.ask.look?.({ color: h.tab.color, icon: h.tab.icon }))();
    },
    /** An item of a plugin was pressed in "+". */
    pressed: (id: string): void => {
      const click = clicks.get(id);
      if (click) click();
    },
    /** The plugins stop with the page: their pages go. */
    dispose: (): void => {
      for (const sid of held.keys()) drop(sid);
      clicks.clear();
    },
  };
};
