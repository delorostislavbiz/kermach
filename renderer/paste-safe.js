// @ts-nocheck
// Foreign text before it is pasted into the terminal (t75). Text from a website can carry invisible control characters.
// ESC[201~ closes the bracketed paste, and a newline after it would be taken by the program as Enter, so the command would run by itself.
// Orca replaces ESC with a visible ␛ (terminal-pty-input-transaction-*.js, function u); same here, so it shows that the character was there.
// Other C0 controls (except tab and newline), DEL and C1 0x80-0x9F are removed: outside the brackets ^C would interrupt
// the program, ^H would erase what was typed, 0x9B is CSI in one character. Normal text has none of them. Orca leaves them alone.
// All line breaks become LF: xterm does not change a lone CR, and it would reach the program as Enter.
// The same cleanup is used when pasting text from the embedded browser page (t39), through the tab terminal's pasteText.

/**
 * @param {string} text
 * @returns {string} text without control characters except tab and LF; ESC as a visible ␛
 */
function cleanPasteText(text) {
  return String(text)
    .replace(/\r\n?/g, '\n')
    .replace(/\x1b/g, '␛')
    .replace(/[\x00-\x08\x0B-\x1F\x7F-\x9F]/g, '');
}

if (typeof module !== 'undefined') module.exports = { cleanPasteText };
