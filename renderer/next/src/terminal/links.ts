// Links and pictures in the rows of the terminal screen on the new project page (docs/renderer-inventory.md X8, and the number of a picture of X11).
// Ported from renderer/terminal.js (`LINK_RE`, `LINKS`, `findLinks`, `findImages`, `rowsOf`, the arrow `oscAt` of the terminal, `docExists`, `pathExists`):
// the logic is verbatim. What differs: the system is a parameter (`mac`, `MAC` of terminal.js read `navigator.platform`); the questions to main
// (does this path exist, does this document exist) come in as functions, the old ones read `window.kermach.linkHas` and `window.KermachMarkdownHas`;
// the cache is made for each question, not one for the module. Unit tests: test/unit/renderer-terminal-links.test.mts, the old functions against these.
// A question about a path goes through the adapter (`linkHas` of contract/bridge.ts), never from here to `window.kermach`.

/** A cell of the screen as xterm's `range` says it: 1-based. */
export type Cell = { x: number; y: number };
export type Range = { start: Cell; end: Cell };
export type Link = { text: string; bare?: true; maybe?: true; range: Range };
export type Picture = { text: string; n: number; range: Range };
/** The xterm terminal, as far as the rows are read: its objects are used through private fields (`_core`), so they are not typed here. */
type Term = any;

// The regular expression for links; the rules are described at findLinks below.
const LINK_RE =
  /https?:\/\/[^\s"'<>`]+|"((?:[a-zA-Z]:)?[^"\s][^"\r\n]*[\\/][^"\r\n]*)"|[a-zA-Z]:[\\/][^\s"'<>|*?]+|(?:\.{1,2}[\\/]|[\p{L}\p{N}_.-]+[\\/])[^\s"'<>|*?]+|[\p{L}\p{N}_.-]+\.(?:md|MD|markdown|txt|TXT)(?::\d+){0,2}/gu;
/**
 * macOS (t222-B): a full path starts at the root (/Users/...): without this first alternative /Users/x would become the link Users/x relative to the project folder.
 * To the left of / there is no letter and no ~ (~/x is not a project folder, like ~\ on Windows). A link opens with Cmd+click, not Ctrl+click:
 * Ctrl+click on macOS is the right button.
 */
const linksOf = (mac: boolean): RegExp =>
  mac ? new RegExp(String.raw`(?<![~\p{L}\p{N}_.-])\/[^\s"'<>|*?]+|` + LINK_RE.source, 'gu') : LINK_RE;
/** At most this many screen rows in one join: paths and addresses are never longer, and the provider is called on every mouse move. */
const LINK_ROWS = 20;

/**
 * Links in a screen row (t58, t162): an http(s) address; a full Windows path (X:\... or X:/...); a path from the project folder (src\a.js, ./a.js, src/a.js);
 * a path with spaces only in double quotes. The :line[:column] tail stays in the link text; the main process strips it.
 * A bare document name (REPORT.md, note.txt, t326; no slash) is a link only when the "Markdown" plugin is on (t220, bareOk): the rest of the window knows nothing of such names.
 * Trailing punctuation (dot, comma, bracket...) is not part of the link. Rows wrapped by the terminal (isWrapped) are joined,
 * as in Orca: a long path or address on two screen rows is one link.
 * A "word/word" path without an extension (src/main) is "maybe": a link only if it exists on disk (dirOk, t1209); "and/or" and "10/21" are not such paths.
 * The system (`mac`) is given once; the finder is called with a terminal and the row `y` (1-based).
 */
export const linkFinder = (mac: boolean) => {
  const LINKS = linksOf(mac);
  return (term: Term, y: number, bareOk = false, dirOk = false): Link[] => {
    const { text, from, to } = rowsOf(term, y);
    const links: Link[] = [];
    for (const m of text.matchAll(LINKS)) {
      let start = m.index;
      let link = m[0];
      if (m[1]) {
        start += 1;
        link = m[1];
      } else link = link.replace(/[.,;:!?)\]}>]+$/, '');
      // The tail of another address (ftp://host/a, file:///...) and the middle of a word (ftp: is not drive p:) are not a path.
      if (!link || (!m[1] && /(?:[a-z][a-z0-9+.-]*:\/*|[\p{L}\p{N}])$/iu.test(text.slice(0, start)))) continue;
      // A path from the project folder without ./ and without a drive (word/word) is a link only if its last part has an extension, it ends with a slash,
      // or it contains a backslash (docs\inner is a Windows folder): "and/or", "read/write", "10/21" are not links (t1203, d128).
      // A folder without an extension, with a forward slash and no trailing slash (src/main) is a "candidate" (t1209, d387): it becomes a link if such a path exists on disk
      // (the main process is asked, as for a bare name). Without dirOk (the hover search, where a click is decided at once) it is not a link.
      const maybe =
        !m[1] &&
        !/^(?:https?:|[a-zA-Z]:|\.{1,2}[\\/])/i.test(link) &&
        !(mac && link[0] === '/') &&
        /[\\/]/.test(link.replace(/(?::\d+){1,2}$/, '')) &&
        !link.includes('\\') &&
        !/(?:\/|[^/]\.[\p{L}\p{N}]+(?::\d+){0,2})$/u.test(link);
      if (maybe && !dirOk) continue;
      // A bare document name: no slash, no drive, not an address. Without the "Markdown" plugin it is not a link.
      const bare = !m[1] && !/[\\/:]/.test(link.replace(/(?::\d+){1,2}$/, ''));
      if (bare && !bareOk) continue;
      const [first, last] = [from[start], to[start + link.length - 1]];
      if (!first || !last) continue; // every letter of the join has its cells; this is for the compiler only
      const range = { start: first, end: last };
      if (range.start.y <= y && range.end.y >= y)
        links.push(
          bare ? { text: link, bare: true, range } : maybe ? { text: link, maybe: true, range } : { text: link, range },
        );
    }
    return links;
  };
};

/** Claude Code "[Image #N]" pictures in a screen row (t1148), found over the same row join as links. */
const IMAGE_RE = /\[Image #(\d{1,5})\]/g;
export function findImages(term: Term, y: number): Picture[] {
  const { text, from, to } = rowsOf(term, y);
  const out: Picture[] = [];
  for (const m of text.matchAll(IMAGE_RE)) {
    const [first, last] = [from[m.index], to[m.index + m[0].length - 1]];
    if (!first || !last) continue; // every letter of the join has its cells; this is for the compiler only
    const range = { start: first, end: last };
    if (range.start.y <= y && range.end.y >= y) out.push({ text: m[0], n: Number(m[1]), range });
  }
  return out;
}

/** The text of the join of wrapped rows around row y, and the cell of each of its letters (from, to are 1-based, like range in xterm). */
export function rowsOf(term: Term, y: number): { text: string; from: Cell[]; to: Cell[] } {
  const buf = term.buffer.active;
  let top = y - 1;
  while (top > 0 && y - top < LINK_ROWS && buf.getLine(top)?.isWrapped) top--;
  let bottom = y - 1;
  while (bottom - top + 1 < LINK_ROWS && buf.getLine(bottom + 1)?.isWrapped) bottom++;
  // The joined text and the cell of each of its letters: a wide character takes two cells, so the letter index is not the cell index.
  let text = '';
  const from: Cell[] = [];
  const to: Cell[] = [];
  for (let r = top; r <= bottom; r++) {
    const line = buf.getLine(r);
    if (!line) break;
    for (let x = 0; x < term.cols; x++) {
      const cell = line.getCell(x);
      if (!cell || cell.getWidth() === 0) continue;
      // A wide character did not fit at the end of the row: the terminal left an empty cell there and moved the character on. That cell is not a space.
      if (
        r < bottom &&
        x === term.cols - 1 &&
        !cell.getChars() &&
        buf
          .getLine(r + 1)
          ?.getCell(0)
          ?.getWidth() === 2
      )
        continue;
      const ch = cell.getChars() || ' ';
      // By UTF-16 units, not by characters: m.index above counts the same way (an emoji has two).
      for (let k = 0; k < ch.length; k++) {
        from.push({ x: x + 1, y: r + 1 });
        to.push({ x: x + cell.getWidth(), y: r + 1 });
      }
      text += ch;
    }
  }
  return { text, from, to };
}

/**
 * The OSC 8 address in a cell (t1203): xterm does not repeat the hover in the same cell either, so we read the cell markup ourselves (xterm internals, like keepBottom).
 * The cell `c` is 1-based. An empty string: no address, not http(s), outside the screen or any failure.
 */
export function oscAt(term: Term, c: Cell): string {
  try {
    const core = term._core;
    const line = core._bufferService.buffer.lines.get(c.y - 1);
    if (!line || c.x < 1 || c.x > term.cols) return '';
    // Our own cell, not buffer.getNullCell(): that returns the shared empty cell with which xterm fills erased cells and new rows.
    // A loadCell into it turned all empty places of the window into a character under the mouse: "!", a box-drawing line, "3" (t1232).
    const cell = new (core._bufferService.buffer.getNullCell().constructor)();
    line.loadCell(c.x - 1, cell);
    const uri =
      cell.hasExtendedAttrs() && cell.extended.urlId ? core._oscLinkService.getLinkData(cell.extended.urlId)?.uri : '';
    return uri && /^https?:\/\//i.test(uri) ? uri : '';
  } catch {
    return '';
  }
}

/** How long an answer about a path or a document is kept, and how many are kept (the cache is cleared whole above that). */
const DOC_TTL = 3000;
const SEEN_MAX = 200;
/** A question to main: its answer may be anything, a failure is "no". */
type Ask = (name: string) => unknown;

/**
 * Whether a document with this bare name exists in the project folder (t220): the answer of the "Markdown" plugin, cached for 3 s.
 * `ask` is read at each question, as the old code read `window.KermachMarkdownHas`; none or a failure is "no".
 */
export function docExists(
  ask: () => Ask | undefined,
  now: () => number = Date.now,
): (name: string) => Promise<boolean> {
  const seen = new Map<string, { at: number; ok: Promise<boolean> }>();
  return (name) => {
    const t = now();
    const had = seen.get(name);
    if (had && t - had.at < DOC_TTL) return had.ok;
    const has = ask();
    const ok = typeof has === 'function' ? Promise.resolve(has(name)).catch(() => false) : Promise.resolve(false);
    if (seen.size > SEEN_MAX) seen.clear();
    seen.set(name, { at: t, ok: ok as Promise<boolean> });
    return ok as Promise<boolean>;
  };
}

/**
 * Whether a "word/word" path from the project folder exists on disk (t1209): the main process answer (`linkHas`, `{ has }`), cached for 3 s, as for docExists.
 */
export function pathExists(
  ask: () => Ask | undefined,
  now: () => number = Date.now,
): (target: string) => Promise<boolean> {
  const seen = new Map<string, { at: number; ok: Promise<boolean> }>();
  return (target) => {
    const t = now();
    const had = seen.get(target);
    if (had && t - had.at < DOC_TTL) return had.ok;
    const has = ask();
    const ok =
      typeof has === 'function'
        ? Promise.resolve(has(target)).then(
            (r) => !!(r && (r as { has?: unknown }).has),
            () => false,
          )
        : Promise.resolve(false);
    if (seen.size > SEEN_MAX) seen.clear();
    seen.set(target, { at: t, ok });
    return ok;
  };
}
