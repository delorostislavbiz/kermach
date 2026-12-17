/* eslint-disable no-control-regex */
// Foreign text before it is pasted into the terminal (docs/renderer-inventory.md S26, t75). Ported from renderer/paste-safe.js.
// Text from a website can carry invisible control characters. ESC[201~ closes the bracketed paste, and a newline after it would be
// taken by the program as Enter, so the command would run by itself. ESC is replaced with a visible ␛, as in Orca, so it shows that
// the character was there. Other C0 controls (except tab and newline), DEL and C1 0x80-0x9F are removed: outside the brackets ^C would
// interrupt the program, ^H would erase what was typed, 0x9B is CSI in one character. Normal text has none of them.
// All line breaks become LF: xterm does not change a lone CR, and it would reach the program as Enter.
// The same cleanup is used for the paste of a page text from the embedded browser (t39).

/**
 * Text without control characters except tab and LF; ESC as a visible ␛. A value that is no string is made one first, as the old function did.
 */
export function cleanPasteText(text: unknown): string {
  return String(text)
    .replace(/\r\n?/g, '\n')
    .replace(/\x1b/g, '␛')
    .replace(/[\x00-\x08\x0B-\x1F\x7F-\x9F]/g, '');
}
