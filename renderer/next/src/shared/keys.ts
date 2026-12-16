// The keys of the program's windows (docs/renderer-inventory.md S6, t228), ported from renderer/keys.js: Cmd on macOS, Ctrl on
// Windows. Pure functions of the event and the system. Here are `mod` and `zoom`, which both windows use; the keys of the
// tabs, of the clipboard and of the project by number come with the project window (S6–S7).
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
