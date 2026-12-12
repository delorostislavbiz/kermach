// @ts-check
// Window key shortcuts (t228): Cmd on macOS, like Mac programs; Ctrl on Windows, as before.
// Pure functions of the event and the system: spikes\t222-mac\unit\keys.js checks both branches on Windows.
// The window is sandboxed and has no process, so the system comes from navigator.platform, like MAC in terminal.js.
(() => {
  /** @typedef {{ key: string, code: string, ctrlKey: boolean, metaKey: boolean, altKey: boolean, shiftKey: boolean }} K */

  /** The main shortcut key is down, while Alt and the other main key are not. Mac: Cmd, Windows: Ctrl. @param {K} ev @param {boolean} mac */
  const mod = (ev, mac) => !ev.altKey && (mac ? ev.metaKey && !ev.ctrlKey : ev.ctrlKey && !ev.metaKey);

  /**
   * Font size: 1 is larger, -1 is smaller, 0 is reset, null is not this key.
   * By physical key (ev.code): works with a Russian layout and from the numeric keypad.
   * @param {K} ev @param {boolean} mac
   */
  function zoom(ev, mac) {
    if (!mod(ev, mac)) return null;
    const c = ev.code;
    return c === 'Equal' || c === 'NumpadAdd' ? 1 : c === 'Minus' || c === 'NumpadSubtract' ? -1 : c === 'Digit0' || c === 'Numpad0' ? 0 : null;
  }

  /**
   * Tabs: 'recent' goes to the recent tab, 'prev' and 'next' to a neighbour, '' is not this key.
   * Windows is as in Orca: Ctrl+Tab, Ctrl+PgUp / PgDn. Mac has Ctrl+Tab too (as in Safari and Terminal),
   * and Cmd+Shift+[ / ] for a neighbour, as in Safari and Terminal: a Mac keyboard has no PgUp and PgDn. Brackets are matched by ev.code.
   * @param {K} ev @param {boolean} mac
   */
  function tab(ev, mac) {
    if (ev.altKey) return '';
    if (mac && ev.metaKey && ev.shiftKey && !ev.ctrlKey) return ev.code === 'BracketLeft' ? 'prev' : ev.code === 'BracketRight' ? 'next' : '';
    if (!ev.ctrlKey || ev.metaKey) return '';
    return ev.key === 'Tab' ? 'recent' : !ev.shiftKey && ev.key === 'PageUp' ? 'prev' : !ev.shiftKey && ev.key === 'PageDown' ? 'next' : '';
  }

  /**
   * Clipboard in the terminal: 'copy', 'paste' or ''.
   * Windows: Ctrl+C copies if there is a selection (otherwise it goes to the program as ^C), Ctrl+Shift+C always copies; Ctrl+V and Shift+Insert paste.
   * Mac: Cmd+C and Cmd+V; Ctrl+C and Ctrl+V go to the program, as in Terminal (Ctrl+V pastes an image in Claude Code).
   * @param {K} ev @param {boolean} mac @param {boolean} hasSelection
   */
  function clip(ev, mac, hasSelection) {
    if (ev.altKey) return '';
    if (mac ? ev.ctrlKey : ev.metaKey) return '';
    const m = mac ? ev.metaKey : ev.ctrlKey;
    if (m && ev.code === 'KeyC' && (mac || ev.shiftKey || hasSelection)) return 'copy';
    if ((m && ev.code === 'KeyV') || (!m && ev.shiftKey && ev.code === 'Insert')) return 'paste';
    return '';
  }

  /**
   * Tab commands (t739): 'rename' is F2 without modifiers, 'close' is Ctrl+Shift+W (Mac: Cmd+Shift+W), '' is not this key.
   * Ctrl+W is not used: in bash, PowerShell and the Claude Code input it means "delete word". Closing works as in Windows Terminal. W is matched by ev.code.
   * F2 is not intercepted in the terminal (terminal.js decides that): programs need the key there.
   * @param {K} ev @param {boolean} mac
   */
  function tabCmd(ev, mac) {
    if (ev.key === 'F2' && !ev.ctrlKey && !ev.metaKey && !ev.altKey && !ev.shiftKey) return 'rename';
    if (mod(ev, mac) && ev.shiftKey && ev.code === 'KeyW') return 'close';
    return '';
  }

  /**
   * Project by number (t2073): Ctrl+1...Ctrl+9 (Mac: Cmd) pick row 1...9 of the "Projects" section in the left panel; 0 is not this key.
   * By physical key (ev.code), so it works with any layout; numeric keypad digits are not used. With Shift it is not this key.
   * @param {K} ev @param {boolean} mac
   */
  function project(ev, mac) {
    if (!mod(ev, mac) || ev.shiftKey) return 0;
    const m = /^Digit([1-9])$/.exec(ev.code);
    return m ? Number(m[1]) : 0;
  }

  /** @type {any} */ (globalThis).Keys = { mac: /Mac/.test(globalThis.navigator ? navigator.platform : ''), mod, zoom, tab, clip, tabCmd, project };
})();
