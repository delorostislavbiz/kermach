// The keys of the project window (docs/renderer-inventory.md K1-K6, P36), from renderer/project-page.js:983-1086 and :410-418,
// renderer/keys.js and renderer/terminal.js:696-708: one module for what the window does with a key outside a terminal.
// - Ctrl+Tab and Shift+Ctrl+Tab walk the recent tabs with a list; Ctrl+PgUp and Ctrl+PgDn step to the neighbour (K1, K2);
//   the Mac keys are the ones of `tab` in shared/keys.ts. In a terminal the island tells the page, which does the same.
// - The walk ends when Ctrl (or Tab without Ctrl) is released; Esc and a blur of the window cancel it. Esc during a walk
//   stops there and does not reach the program of the tab, or it would interrupt Claude (K3).
//   With the focus in a site page the page's `blur` does not say whether the person left the window, and the site gets
//   the release of Ctrl: main says it with `win:blur` (project-page.js:1038-1043, t154).
// - F2 renames the tab on the screen, Ctrl+Shift+W closes it (K4, K5). Not in a terminal (the program needs F2, the island
//   catches Ctrl+Shift+W), not while a dialog or a menu is open, and F2 is not a rename in an input field.
// - F2 with the focus on a row of the list renames the tab of that row. Ctrl+Shift+L gives the focus to the list (K14), in a
//   terminal the island tells it.
// - Ctrl+1...9 pick the row of "Projects" in the left panel (K6): caught before the terminal, in it too, and not while a
//   dialog is open. The row is rail.ts (`railRows`); here the key is stopped and told to the page.
// A listener of its own, like shared/zoom-keys.ts: HtmlSubscription cannot stop an event, and xterm would send the key
// to the program. The state it needs is in the page: the open dialog is `.dlg-back, .dlg-menu-back`, the walk is `#tabSwitcher`.
import { Effect, Queue, Stream, type Cause } from 'effect';
import type { Html } from 'effect/ui/html';
import { EventHub } from '../adapter/events.ts';
import { iconView, type Own, safeColor } from '../shared/icons.ts';
import { isMac, project, tab, tabCmd, toList, type KeyLetter } from '../shared/keys.ts';
import type { Pane, Walk } from './tabs.ts';

/** What a key of the window means. */
export type Press =
  | { readonly what: 'walk'; readonly dir: 1 | -1 }
  | { readonly what: 'step'; readonly dir: 1 | -1 }
  | { readonly what: 'commit' }
  | { readonly what: 'cancel' }
  /** `row`: the row of the list that has the focus, '' none: then it is the tab on the screen. */
  | { readonly what: 'rename'; readonly row: string }
  | { readonly what: 'list' }
  | { readonly what: 'shut' }
  | { readonly what: 'project'; readonly n: number };

/** Where the key was pressed and what is open: what the decision needs besides the key. */
export type Where = {
  readonly mac: boolean;
  /** The focus is in a terminal (`.pane:not(.page)`). */
  readonly terminal: boolean;
  /** A dialog or a menu is open. */
  readonly dialog: boolean;
  /** The Ctrl+Tab list is on the screen. */
  readonly walking: boolean;
  /** The focus is in a field of input. */
  readonly field: boolean;
  /** The row of the list of tabs with the focus, '' none. */
  readonly row: string;
};

/** The key as the event gives it, with the repeat. */
export type Down = KeyLetter & { readonly repeat: boolean };

/**
 * A press of a key: what it means and whether the page stops it (`stop`: the program and the other listeners do not get it).
 * null: it is not a key of the window, or it is not the window's now.
 */
export const decided = (ev: Down, at: Where): { readonly press: Press; readonly stop: boolean } | null => {
  // Esc during the walk is the walk's only.
  if (at.walking && ev.key === 'Escape') return { press: { what: 'cancel' }, stop: true };
  const n = project(ev, at.mac);
  // Ctrl+1...9 are the window's in a terminal too, but not while a dialog is open; a repeat is stopped, and does nothing.
  if (n && !at.dialog) return { press: { what: 'project', n }, stop: true };
  if (ev.repeat) return null;
  const kind = tab(ev, at.mac);
  if (kind) {
    if (at.terminal) return null;
    return {
      press:
        kind === 'recent' ? { what: 'walk', dir: ev.shift ? -1 : 1 } : { what: 'step', dir: kind === 'next' ? 1 : -1 },
      stop: true,
    };
  }
  if (at.dialog || at.terminal) return null;
  if (toList(ev, at.mac)) return { press: { what: 'list' }, stop: true };
  const cmd = tabCmd(ev, at.mac);
  if (!cmd) return null;
  if (cmd === 'rename' && at.field) return null;
  return { press: cmd === 'rename' ? { what: 'rename', row: at.row } : { what: 'shut' }, stop: true };
};

/** The end of a walk: Ctrl is released, or Tab without Ctrl (as in Orca). */
export const released = (ev: { readonly key: string; readonly ctrlKey: boolean }): boolean =>
  ev.key === 'Control' || (ev.key === 'Tab' && !ev.ctrlKey);

/** The keys and the `blur` of the page itself. */
const pageKeys: Stream.Stream<Press> = Stream.callback<Press>((queue: Queue.Queue<Press, Cause.Done>) =>
  Effect.gen(function* () {
    const signal = yield* Effect.abortSignal;
    const mac = isMac();
    const tell = (press: Press): void => void Queue.offerUnsafe(queue, press);
    window.addEventListener(
      'keydown',
      (ev) => {
        const el = ev.target as Partial<HTMLElement> | null;
        const key = {
          code: ev.code,
          key: ev.key,
          ctrl: ev.ctrlKey,
          meta: ev.metaKey,
          alt: ev.altKey,
          shift: ev.shiftKey,
        };
        // Only a key of the window gets to look at the page; any other is not asked about it.
        const walking = ev.key === 'Escape' && !!document.querySelector('#tabSwitcher');
        const own = project(key, mac) > 0 || tab(key, mac) !== '' || tabCmd(key, mac) !== '' || toList(key, mac);
        if (!walking && !own) return;
        const on = el?.closest ? el : document.activeElement;
        const row = on?.closest?.<HTMLElement>('#list > .term')?.dataset;
        const at: Where = {
          mac,
          terminal: !!on?.closest?.('.pane:not(.page)'),
          dialog: !!document.querySelector('.dlg-back, .dlg-menu-back'),
          walking,
          field: !!el && (!!el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName ?? '')),
          row: row?.['sid'] ?? row?.['bgsid'] ?? '',
        };
        const got = decided({ ...key, repeat: ev.repeat }, at);
        if (!got) return;
        ev.preventDefault();
        if (got.stop) ev.stopPropagation();
        // A repeat of Ctrl+1...9 is stopped and does nothing.
        if (!(got.press.what === 'project' && ev.repeat)) tell(got.press);
      },
      { capture: true, signal },
    );
    // The Ctrl release is the window's: during the walk the focus moves into the terminal of another tab.
    window.addEventListener(
      'keyup',
      (ev) => {
        if (released(ev) && document.querySelector('#tabSwitcher')) tell({ what: 'commit' });
      },
      { capture: true, signal },
    );
    // The window lost the focus: the person went away with Ctrl held.
    window.addEventListener(
      'blur',
      () => {
        if (document.activeElement?.tagName !== 'WEBVIEW' && document.querySelector('#tabSwitcher'))
          tell({ what: 'cancel' });
      },
      { signal },
    );
  }),
);

/** Main says that the person left the window, wherever the focus was in it. Without a walk the page does nothing with it. */
const leaves = Stream.unwrap(EventHub.useSync((hub) => hub.stream('win:blur'))).pipe(
  Stream.map((): Press => ({ what: 'cancel' })),
);

/** What the page gets from the keys of the window, for as long as it runs. */
export const projectKeys = Stream.merge(pageKeys, leaves);

/**
 * The list "where I will switch" over the window while Ctrl is held (d115, like the Orca RecentTabSwitcher): the tabs in the
 * order of the walk, the chosen one marked. Without a walk there is nothing.
 */
export const switcher = <M>(h: Html.H<M>, own: Own, walk: Walk | null, panes: readonly Pane[]) =>
  walk &&
  h.div
    .id('tabSwitcher')
    .style({
      position: 'fixed',
      left: '50%',
      top: '30%',
      transform: 'translateX(-50%)',
      zIndex: '1500',
      minWidth: '260px',
      maxWidth: 'min(480px,80vw)',
      padding: '4px',
      background: 'var(--menu,#1E2030)',
      color: 'var(--text,#E6E8F0)',
      border: '1px solid var(--line,#33364A)',
      borderRadius: 'var(--corner, 8px)',
      boxShadow: '0 8px 28px rgba(0,0,0,.35)',
      pointerEvents: 'none',
    })
    .children(
      ...walk.list.flatMap((sid, i) => {
        const p = panes.find((x) => x.sid === sid);
        if (!p) return [];
        const on = i === walk.i;
        return [
          h.div
            .key(sid)
            .class('item', on && 'sel')
            .attrs({ 'data-sid': sid })
            .style({
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              height: '28px',
              padding: '0 10px',
              borderRadius: 'var(--corner, 5px)',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              ...(on && { background: 'var(--accent,#2091F6)', color: 'var(--on-accent,#fff)' }),
            })
            .children(
              iconView(h, own, p.icon, { color: on ? '#fff' : safeColor(p.color), size: 14 }),
              h.span.style({ overflow: 'hidden', textOverflow: 'ellipsis' }).children(p.title),
            ),
        ];
      }),
    );
