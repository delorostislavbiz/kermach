/* eslint-disable no-control-regex */
// A file dropped on the terminal (docs/renderer-inventory.md X7, t62): its path goes to the program. Ported from renderer/terminal.js.
import type { Terminal } from '@xterm/xterm';
import type { SystemShape } from '../adapter/system.ts';
import { cleanPasteText } from './paste.ts';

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

/** The data of a drag of rows of the panel "Files": a JSON list of full paths (t1147). */
const DRAG_PATHS = 'application/x-kermach-paths';
const hasFiles = (data: DataTransfer | null): data is DataTransfer =>
  !!data && data.types.some((t) => t === 'Files' || t === DRAG_PATHS);
const rowsOf = (data: DataTransfer): readonly unknown[] => {
  try {
    return JSON.parse(data.getData(DRAG_PATHS) || '[]');
  } catch {
    return [];
  }
};

/** Takes a drop of files on the pane. Without it the window would go to the file, which t61 forbids. */
export const watchDrop = (
  pane: HTMLElement,
  term: Pick<Terminal, 'focus'>,
  { filePath, write }: Pick<SystemShape, 'filePath'> & { readonly write: (data: string) => void },
  signal: AbortSignal,
): void => {
  const early = { capture: true, signal };
  pane.addEventListener(
    'dragover',
    (ev) => {
      const { dataTransfer: data } = ev;
      if (!hasFiles(data)) return;
      ev.preventDefault();
      data.dropEffect = 'copy';
    },
    early,
  );
  pane.addEventListener(
    'drop',
    (ev) => {
      const { dataTransfer: data } = ev;
      if (!hasFiles(data)) return;
      ev.preventDefault();
      ev.stopPropagation();
      const given: readonly unknown[] = data.files.length ? Array.from(data.files, (f) => filePath(f)) : rowsOf(data);
      const paths = given
        .filter((p): p is string => typeof p === 'string' && p !== '')
        // The program would take a line break in a name for Enter.
        .map((p) => cleanPasteText(p).replaceAll('\n', ' '));
      if (paths.length) write(dropText(paths));
      term.focus();
    },
    early,
  );
};
