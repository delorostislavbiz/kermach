/* eslint-disable no-control-regex */
// The text for the program built from the paths of dropped files (docs/renderer-inventory.md X7, t62). Ported from renderer/terminal.js
// (`DROP_IMAGE`, `DROP_SHELL`, `dropText`). The event of the drop is another request of S6; this is the text only.

const DROP_IMAGE = /\.(png|jpe?g|gif|svg|webp|bmp|ico)$/i;
const DROP_SHELL = /["'`$;&|<>(){}[\]*?!#^%\x00-\x1f\x7f]/;

/**
 * As in Orca on Windows (t62): a path made only of [a-zA-Z0-9_./@:\-] goes as is, otherwise in double quotes; a space follows the path.
 * An image whose path has no shell characters goes without quotes, inside the paste brackets: that is how Claude Code attaches it instead of
 * writing the path as text. No Enter is added.
 */
export function dropText(paths: readonly string[]): string {
  const isImage = (p: string | undefined): boolean => p !== undefined && DROP_IMAGE.test(p) && !DROP_SHELL.test(p);
  return paths
    .map((p, i) => {
      if (!isImage(p)) return `${/^[a-zA-Z0-9_./@:\\-]+$/.test(p) ? p : `"${p}"`} `;
      const next = paths[i + 1];
      return `\x1b[200~${p}\x1b[201~${next !== undefined && !isImage(next) ? ' ' : ''}`;
    })
    .join('');
}
