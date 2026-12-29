// The keys of the program's windows (docs/renderer-inventory.md S6, t228), ported from renderer/keys.js: Cmd on macOS, Ctrl on
// Windows. Pure functions of the event and the system. Here are `mod` and `zoom`, which both windows use, and `tab`, `clip` and
// `tabCmd` of the terminal (S6), and the key of the project by number (`project`) of the project window (S7, request 10).
// The event is the payload a component gets from effect/ui (`HtmlSubscription.onWindow('keydown', …)`).

export type Key = {
  /** The physical key: the same in any keyboard layout. */
  readonly code: string;
  readonly ctrl: boolean;
  readonly meta: boolean;
  readonly alt: boolean;
};

/** The system of the page: macOS or not. */
export const isMac = (platform: string = navigator.platform): boolean => /Mac/.test(platform);

/** The main key of shortcuts is down (Mac: Cmd, Windows: Ctrl), Alt and the other main key are not. */
export const mod = (ev: Omit<Key, 'code'>, mac: boolean): boolean =>
  !ev.alt && (mac ? ev.meta && !ev.ctrl : ev.ctrl && !ev.meta);

/** The size: 1 larger, -1 smaller, 0 back to normal, null is another key. By the physical key, the numeric keypad too. */
export const zoom = (ev: Key, mac: boolean): 1 | -1 | 0 | null => {
  if (!mod(ev, mac)) return null;
  const c = ev.code;
  if (c === 'Equal' || c === 'NumpadAdd') return 1;
  if (c === 'Minus' || c === 'NumpadSubtract') return -1;
  return c === 'Digit0' || c === 'Numpad0' ? 0 : null;
};

/** A key with the letter it gives (`key`, by the layout) and Shift: what the keys of the tabs and of the clipboard read. */
export type KeyLetter = Key & {
  readonly key: string;
  readonly shift: boolean;
};

/**
 * Tabs: 'recent' goes to the recent tab, 'prev' and 'next' to a neighbour, '' is not this key.
 * Windows is as in Orca: Ctrl+Tab, Ctrl+PgUp / PgDn. Mac has Ctrl+Tab too (as in Safari and Terminal), and Cmd+Shift+[ / ] for a neighbour:
 * a Mac keyboard has no PgUp and PgDn. Brackets are matched by `code`.
 */
export const tab = (ev: KeyLetter, mac: boolean): 'recent' | 'prev' | 'next' | '' => {
  if (ev.alt) return '';
  if (mac && ev.meta && ev.shift && !ev.ctrl)
    return ev.code === 'BracketLeft' ? 'prev' : ev.code === 'BracketRight' ? 'next' : '';
  if (!ev.ctrl || ev.meta) return '';
  return ev.key === 'Tab'
    ? 'recent'
    : !ev.shift && ev.key === 'PageUp'
      ? 'prev'
      : !ev.shift && ev.key === 'PageDown'
        ? 'next'
        : '';
};

/**
 * Clipboard in the terminal: 'copy', 'paste' or ''.
 * Windows: Ctrl+C copies if there is a selection (otherwise it goes to the program as ^C), Ctrl+Shift+C always copies; Ctrl+V and Shift+Insert paste.
 * Mac: Cmd+C and Cmd+V; Ctrl+C and Ctrl+V go to the program, as in Terminal (Ctrl+V pastes an image in Claude Code).
 */
export const clip = (ev: KeyLetter, mac: boolean, hasSelection: boolean): 'copy' | 'paste' | '' => {
  if (ev.alt) return '';
  if (mac ? ev.ctrl : ev.meta) return '';
  const m = mac ? ev.meta : ev.ctrl;
  if (m && ev.code === 'KeyC' && (mac || ev.shift || hasSelection)) return 'copy';
  if ((m && ev.code === 'KeyV') || (!m && ev.shift && ev.code === 'Insert')) return 'paste';
  return '';
};

/**
 * Tab commands (t739): 'rename' is F2 without modifiers, 'close' is Ctrl+Shift+W (Mac: Cmd+Shift+W), '' is not this key.
 * Ctrl+W is not used: in bash, PowerShell and the Claude Code input it means "delete word". W is matched by `code`.
 */
export const tabCmd = (ev: KeyLetter, mac: boolean): 'rename' | 'close' | '' => {
  if (ev.key === 'F2' && !ev.ctrl && !ev.meta && !ev.alt && !ev.shift) return 'rename';
  if (mod(ev, mac) && ev.shift && ev.code === 'KeyW') return 'close';
  return '';
};

/**
 * Ctrl+Shift+L (Mac: Cmd+Shift+L): from a terminal to the list of tabs. No program in a terminal can miss it: xterm.js 6 sends
 * nothing for Ctrl+Shift with a letter (`evaluateKeyboardEvent`), and Claude Code, Codex, vim, less and the shells do not get it.
 * By the physical key, so it works with any layout.
 */
export const toList = (ev: KeyLetter, mac: boolean): boolean => mod(ev, mac) && ev.shift && ev.code === 'KeyL';

/**
 * Project by number (t2073): Ctrl+1...Ctrl+9 (Mac: Cmd) pick row 1...9 of the "Projects" section in the left panel; 0 is not this key.
 * By the physical key, so it works with any layout; the digits of the numeric keypad are not used. With Shift it is not this key.
 */
export const project = (ev: Key & { readonly shift: boolean }, mac: boolean): number => {
  if (!mod(ev, mac) || ev.shift) return 0;
  const m = /^Digit([1-9])$/.exec(ev.code);
  return m ? Number(m[1]) : 0;
};
