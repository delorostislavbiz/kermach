// The keys inside a terminal (docs/renderer-inventory.md X4), ported from renderer/terminal.js: which of them the program does not
// get. Letters are matched by the physical key: with a Russian layout the `key` of Ctrl+V is a Cyrillic letter.
import { Schema } from 'effect';
import { clip, tab, tabCmd, toList } from '../shared/keys.ts';
import { isRedraw } from './redraw.ts';

/** A key of the tabs: the recent one, the neighbours, the close of this one, the way to the list. The page does the rest. */
export const TabKey = Schema.Literals(['recent', 'prev', 'next', 'close', 'list']);
export type TabKey = typeof TabKey.Type;

export type KeyDeps = {
  readonly mac: boolean;
  readonly hasSelection: () => boolean;
  readonly copySelection: () => boolean;
  /** The clipboard goes to the program. */
  readonly paste: () => void;
  /** To the program, as typed. */
  readonly write: (data: string) => void;
  readonly tabKey: (key: TabKey, shift: boolean) => void;
  readonly redraw: () => void;
};

/**
 * The handler for `term.attachCustomKeyEventHandler`; false keeps the key from the program. What is kept is also kept from
 * the browser: it would paste the text a second time, and an Enter would follow Shift+Enter.
 */
export const terminalKeys =
  ({ mac, hasSelection, copySelection, paste, write, tabKey, redraw }: KeyDeps) =>
  (ev: KeyboardEvent): boolean => {
    // The key Windows is not ours; on macOS it is Cmd, the main key of the shortcuts (t228).
    if (ev.type !== 'keydown' || ev.altKey || (ev.metaKey && !mac)) return true;
    const key = { key: ev.key, code: ev.code, ctrl: ev.ctrlKey, meta: ev.metaKey, alt: ev.altKey, shift: ev.shiftKey };
    const kept = (act: () => void): false => {
      ev.preventDefault();
      act();
      return false;
    };
    /** A key that is held down acts once. */
    const once = (act: () => void) =>
      kept(() => {
        if (!ev.repeat) act();
      });

    // Ctrl+Shift+Tab would come to Claude Code as Shift+Tab and switch its permission mode.
    const to = tab(key, mac);
    if (to) return once(() => tabKey(to, ev.shiftKey));
    // Ctrl+W goes to the program, «delete word»; F2 too (t739).
    if (tabCmd(key, mac) === 'close') return once(() => tabKey('close', false));
    if (toList(key, mac)) return once(() => tabKey('list', false));
    // Without a selection Ctrl+C goes to the program as ^C.
    const what = clip(key, mac, hasSelection());
    if (what === 'copy') return kept(copySelection);
    if (what === 'paste') return kept(paste);
    // «Redraw terminal» (t1225).
    if (isRedraw(ev, mac)) return once(redraw);
    // A new line in the input of Claude Code, not a send.
    if (!ev.ctrlKey && !ev.metaKey && ev.shiftKey && ev.key === 'Enter') return kept(() => write('\x1b\r'));
    return true;
  };
