// @ts-check
// Tab keys from a site page (t131, t237): a pure function of the key press and the platform; both branches are checked on
// Windows by spikes\t222-mac\unit\browser-keys.js. The set matches Keys.tab in src\renderer\keys.js: Windows has Ctrl+Tab,
// Ctrl+PgUp / PgDn; Mac has the same plus Cmd+Shift+[ / ] to the neighbouring tab, as in Safari. Brackets are matched by code, so the layout does not matter.

/**
 * @param {Pick<import('electron').Input, 'type' | 'key' | 'code' | 'control' | 'meta' | 'alt' | 'shift'>} i
 * @param {boolean} mac
 * @returns {'' | 'recent' | 'prev' | 'next' | 'close'}
 */
function tabKeyOf(i, mac) {
  if (i.type !== 'keyDown' || i.alt) return '';
  // Ctrl+Shift+W (Mac: Cmd+Shift+W) closes the tab (t739, t1198), as in the terminal; matched by code, so the layout does not matter.
  if (i.shift && i.code === 'KeyW' && (mac ? i.meta && !i.control : i.control && !i.meta)) return 'close';
  if (mac && i.meta && i.shift && !i.control) return i.code === 'BracketLeft' ? 'prev' : i.code === 'BracketRight' ? 'next' : '';
  if (!i.control || i.meta) return '';
  if (i.key === 'Tab') return 'recent';
  if (i.shift) return '';
  return i.key === 'PageUp' ? 'prev' : i.key === 'PageDown' ? 'next' : '';
}

module.exports = { tabKeyOf };
