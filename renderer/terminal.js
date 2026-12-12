// @ts-nocheck
// One terminal on the project window page, one per tab. The terminal itself lives in the daemon; the page only shows it and passes the keys on.
// Settings are as in the Orca terminal "Termius" (orca-data.json), colours are from termius-dark.yaml. The look was approved on 03.10 (journal 16:50).
// Copy and paste keys are as in Orca (the analysis of its code is in journal 16:12).

// The background is --term of the Termius Dark layout (#11142A, ui-kermach.css), not the window --bg #141729 from termius-dark.yaml (t693).
const THEME = {
  background: '#11142A',
  foreground: '#21B568',
  cursor: '#21B568',
  black: '#1A1D2F',
  red: '#F24E50',
  green: '#21B568',
  yellow: '#ECA855',
  blue: '#2091F6',
  magenta: '#C13282',
  cyan: '#008463',
  white: '#8D91A5',
  brightBlack: '#5E6278',
  brightRed: '#F46E70',
  brightGreen: '#41D68A',
  brightYellow: '#F0BE75',
  brightBlue: '#62B0FA',
  brightMagenta: '#D45CA0',
  brightCyan: '#20A98C',
  brightWhite: '#C9D0DC',
};

const FONT = '100 17px "Kermach Mono"';

let fontReady = null;
/**
 * The font loads once, before the first terminal: xterm measures the letter width when it opens.
 * @returns {Promise<boolean>} the font from the folder loaded
 */
function loadTerminalFont() {
  if (!fontReady) fontReady = document.fonts.load(FONT).then(() => document.fonts.check(FONT), () => false);
  return fontReady;
}

const DROP_IMAGE = /\.(png|jpe?g|gif|svg|webp|bmp|ico)$/i;
/** Drag data type with full paths (a JSON array of strings): rows of the "Files" panel (t1147). */
const DRAG_PATHS = 'application/x-kermach-paths';
const DROP_SHELL = /["'`$;&|<>(){}[\]*?!#^%\x00-\x1f\x7f]/;
/**
 * The text for the program built from the paths of dropped files, as in Orca on Windows (t62, ref\orca-out: pane-helpers, Yg in the terminal):
 * a path made only of [a-zA-Z0-9_./@:\-] goes as is, otherwise in double quotes; a space follows the path. An image whose path has no shell characters
 * goes without quotes, inside the paste brackets: that is how Claude Code attaches it instead of writing the path as text. No Enter is added.
 * @param {string[]} paths
 */
function dropText(paths) {
  const isImage = (p) => p !== undefined && DROP_IMAGE.test(p) && !DROP_SHELL.test(p);
  return paths.map((p, i) => {
    if (!isImage(p)) return `${/^[a-zA-Z0-9_./@:\\-]+$/.test(p) ? p : `"${p}"`} `;
    const next = paths[i + 1];
    return `\x1b[200~${p}\x1b[201~${next !== undefined && !isImage(next) ? ' ' : ''}`;
  }).join('');
}

// The regular expression for links; the rules are described at findLinks below.
const LINK_RE = /https?:\/\/[^\s"'<>`]+|"((?:[a-zA-Z]:)?[^"\s][^"\r\n]*[\\/][^"\r\n]*)"|[a-zA-Z]:[\\/][^\s"'<>|*?]+|(?:\.{1,2}[\\/]|[\p{L}\p{N}_.-]+[\\/])[^\s"'<>|*?]+|[\p{L}\p{N}_.-]+\.(?:md|MD|markdown|txt|TXT)(?::\d+){0,2}/gu;
/**
 * macOS (t222-B): a full path starts at the root (/Users/...): without this first alternative /Users/x would become the link Users/x relative to the project folder.
 * To the left of / there is no letter and no ~ (~/x is not a project folder, like ~\ on Windows). A link opens with Cmd+click, not Ctrl+click:
 * Ctrl+click on macOS is the right button. The window is sandboxed and has no process, so the system comes from navigator.platform.
 */
const MAC = /Mac/.test(navigator.platform);
const WIN = /Win/.test(navigator.platform);
const LINKS = MAC ? new RegExp(String.raw`(?<![~\p{L}\p{N}_.-])\/[^\s"'<>|*?]+|` + LINK_RE.source, 'gu') : LINK_RE;
/** At most this many screen rows in one join: paths and addresses are never longer, and the provider is called on every mouse move. */
const LINK_ROWS = 20;
// A mouse report for a program in mouse mode: X10 (ESC [ M and three bytes) or SGR (ESC [ < button;x;y M/m), as HK in Orca.
const MOUSE_REPORT = /^\x1b\[M[\s\S]{3}$|^\x1b\[<\d+;\d+;\d+[Mm]$/;
/**
 * Links in a screen row (t58, t162): an http(s) address; a full Windows path (X:\... or X:/...); a path from the project folder (src\a.js, ./a.js, src/a.js);
 * a path with spaces only in double quotes. The :line[:column] tail stays in the link text; the main process strips it.
 * A bare document name (REPORT.md, note.txt, t326; no slash) is a link only when the "Markdown" plugin is on (t220, bareOk): the rest of the window knows nothing of such names.
 * Trailing punctuation (dot, comma, bracket...) is not part of the link. Rows wrapped by the terminal (isWrapped) are joined,
 * as in Orca: a long path or address on two screen rows is one link.
 * A "word/word" path without an extension (src/main) is "maybe": a link only if it exists on disk (dirOk, t1209); "and/or" and "10/21" are not such paths.
 * @param {any} term @param {number} y @param {boolean} [bareOk] @param {boolean} [dirOk]
 * @returns {{ text: string, bare?: boolean, maybe?: boolean, range: { start: { x: number, y: number }, end: { x: number, y: number } } }[]}
 */
function findLinks(term, y, bareOk = false, dirOk = false) {
  const { text, from, to } = rowsOf(term, y);
  const links = [];
  for (const m of text.matchAll(LINKS)) {
    let start = m.index;
    let link = m[0];
    if (m[1]) { start += 1; link = m[1]; } else link = link.replace(/[.,;:!?)\]}>]+$/, '');
    // The tail of another address (ftp://host/a, file:///...) and the middle of a word (ftp: is not drive p:) are not a path.
    if (!link || (!m[1] && /(?:[a-z][a-z0-9+.-]*:\/*|[\p{L}\p{N}])$/iu.test(text.slice(0, start)))) continue;
    // A path from the project folder without ./ and without a drive (word/word) is a link only if its last part has an extension, it ends with a slash,
    // or it contains a backslash (docs\inner is a Windows folder): "and/or", "read/write", "10/21" are not links (t1203, d128).
    // A folder without an extension, with a forward slash and no trailing slash (src/main) is a "candidate" (t1209, d387): it becomes a link if such a path exists on disk
    // (the main process is asked, as for a bare name). Without dirOk (the hover search, where a click is decided at once) it is not a link.
    const maybe = !m[1] && !/^(?:https?:|[a-zA-Z]:|\.{1,2}[\\/])/i.test(link) && !(MAC && link[0] === '/') && /[\\/]/.test(link.replace(/(?::\d+){1,2}$/, '')) && !link.includes('\\') && !/(?:\/|[^/]\.[\p{L}\p{N}]+(?::\d+){0,2})$/u.test(link);
    if (maybe && !dirOk) continue;
    // A bare document name: no slash, no drive, not an address. Without the "Markdown" plugin it is not a link.
    const bare = !m[1] && !/[\\/:]/.test(link.replace(/(?::\d+){1,2}$/, ''));
    if (bare && !bareOk) continue;
    const range = { start: from[start], end: to[start + link.length - 1] };
    if (range.start.y <= y && range.end.y >= y) links.push(bare ? { text: link, bare: true, range } : maybe ? { text: link, maybe: true, range } : { text: link, range });
  }
  return links;
}

/**
 * Claude Code "[Image #N]" pictures in a screen row (t1148), found over the same row join as links.
 * @param {any} term @param {number} y
 * @returns {{ text: string, n: number, range: { start: { x: number, y: number }, end: { x: number, y: number } } }[]}
 */
const IMAGE_RE = /\[Image #(\d{1,5})\]/g;
function findImages(term, y) {
  const { text, from, to } = rowsOf(term, y);
  const out = [];
  for (const m of text.matchAll(IMAGE_RE)) {
    const range = { start: from[m.index], end: to[m.index + m[0].length - 1] };
    if (range.start.y <= y && range.end.y >= y) out.push({ text: m[0], n: Number(m[1]), range });
  }
  return out;
}

/** The text of the join of wrapped rows around row y, and the cell of each of its letters (from, to are 1-based, like range in xterm). @param {any} term @param {number} y */
function rowsOf(term, y) {
  const buf = term.buffer.active;
  let top = y - 1;
  while (top > 0 && y - top < LINK_ROWS && buf.getLine(top)?.isWrapped) top--;
  let bottom = y - 1;
  while (bottom - top + 1 < LINK_ROWS && buf.getLine(bottom + 1)?.isWrapped) bottom++;
  // The joined text and the cell of each of its letters: a wide character takes two cells, so the letter index is not the cell index.
  let text = '';
  const from = [];
  const to = [];
  for (let r = top; r <= bottom; r++) {
    const line = buf.getLine(r);
    if (!line) break;
    for (let x = 0; x < term.cols; x++) {
      const cell = line.getCell(x);
      if (!cell || cell.getWidth() === 0) continue;
      // A wide character did not fit at the end of the row: the terminal left an empty cell there and moved the character on. That cell is not a space.
      if (r < bottom && x === term.cols - 1 && !cell.getChars() && buf.getLine(r + 1)?.getCell(0)?.getWidth() === 2) continue;
      const ch = cell.getChars() || ' ';
      // By UTF-16 units, not by characters: m.index below counts the same way (an emoji has two).
      for (let k = 0; k < ch.length; k++) { from.push({ x: x + 1, y: r + 1 }); to.push({ x: x + cell.getWidth(), y: r + 1 }); }
      text += ch;
    }
  }
  return { text, from, to };
}

/** Whether a document with this bare name exists in the project folder (t220): the main process answer, cached for 3 s. @type {Map<string, { at: number, ok: Promise<boolean> }>} */
const docSeen = new Map();
const DOC_TTL = 3000;
/** @param {string} name @returns {Promise<boolean>} */
function docExists(name) {
  const now = Date.now();
  const had = docSeen.get(name);
  if (had && now - had.at < DOC_TTL) return had.ok;
  const has = /** @type {any} */ (window).KermachMarkdownHas;
  const ok = typeof has === 'function' ? Promise.resolve(has(name)).catch(() => false) : Promise.resolve(false);
  if (docSeen.size > 200) docSeen.clear();
  docSeen.set(name, { at: now, ok });
  return ok;
}

/** Whether a "word/word" path from the project folder exists on disk (t1209): the main process answer, cached for 3 s, as for docExists. @type {Map<string, { at: number, ok: Promise<boolean> }>} */
const pathSeen = new Map();
/** @param {string} target @returns {Promise<boolean>} */
function pathExists(target) {
  const now = Date.now();
  const had = pathSeen.get(target);
  if (had && now - had.at < DOC_TTL) return had.ok;
  const has = window.kermach && window.kermach.linkHas;
  const ok = typeof has === 'function' ? Promise.resolve(has(target)).then((r) => !!(r && r.has), () => false) : Promise.resolve(false);
  if (pathSeen.size > 200) pathSeen.clear();
  pathSeen.set(target, { at: now, ok });
  return ok;
}

/** The window's xterm options, the same for a tab and for measuring the area (t277). @param {number} fontSize */
const termOptions = (fontSize) => ({
  fontFamily: '"Kermach Mono"',
  fontSize,
  fontWeight: 100,
  fontWeightBold: 900,
  lineHeight: 1.3,
  cursorStyle: 'bar',
  cursorBlink: true,
  scrollback: 5000,
  allowProposedApi: true,
  // Reflow the cursor row too when the width changes (t448): conpty reflows its own screen and redraws nothing.
  // Without this xterm cut the PowerShell prompt at the edge, and what was typed landed over the cut-off part (spikes\t448-reflow\probe.js).
  reflowCursorLine: true,
  // The scheme of the "Themes" plugin (t257, renderer\theme.js); with no plugin, THEME, Termius dark.
  theme: (window.Theme && window.Theme.terminal()) || THEME,
  minimumContrastRatio: contrastOf((window.Theme && window.Theme.terminal()) || THEME),
});

/**
 * The minimum contrast of text against the cell background (t1145): 4.5 for a light terminal background, 1 (xterm leaves colours alone) for a dark one.
 * Claude Code with the dark-ansi theme draws the person's message bar with a brightBlack background and brightWhite text (spikes\t1145-contrast\pty-raw.txt);
 * in a light palette that is grey on grey (GitHub Light: 2.1). Lightness comes from the palette background, as in Orca (closer to white than to black),
 * not from kind: a scheme from the user's folder may have no kind. Dark schemes are unchanged (in Orca they get 3).
 * @param {{ background?: string }} theme @returns {number}
 */
function contrastOf(theme) {
  const m = /^#([0-9a-f]{6})$/i.exec((theme && theme.background) || '');
  if (!m) return 1;
  const [r, g, b] = [0, 2, 4].map((i) => {
    const v = parseInt(m[1].slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return (l + 0.05) / 0.05 >= 1.05 / (l + 0.05) ? 4.5 : 1;
}

/**
 * The terminal size for the area host (#panes) while the window has no terminal tab yet (t277): the daemon creates the terminal at this size,
 * not at 80x24. xterm itself counts it: a temporary terminal with the same options and renderer as a tab (webgl, if it loaded),
 * in the same .pane; the size is fitAddon.proposeDimensions(), as when fitting. If the area is still 0x0, null (then 80x24, as before).
 * @param {HTMLElement} host @param {number} fontSize @returns {{ cols: number, rows: number } | null}
 */
function measureTerminal(host, fontSize) {
  const pane = document.createElement('div');
  pane.className = 'pane';
  host.appendChild(pane);
  if (!pane.clientWidth || !pane.clientHeight) { pane.remove(); return null; }
  const term = new Terminal(termOptions(fontSize));
  /** @type {WebGL2RenderingContext | null} */
  let ctx = null;
  try {
    const fitAddon = new FitAddon.FitAddon();
    term.loadAddon(fitAddon);
    term.open(pane);
    try { const gl = new WebglAddon.WebglAddon(); term.loadAddon(gl); ctx = glContext(gl); } catch (e) { /* as for a tab: the DOM renderer stays */ }
    const d = fitAddon.proposeDimensions();
    return d && Number.isFinite(d.cols) && Number.isFinite(d.rows) ? { cols: d.cols, rows: d.rows } : null;
  } catch (e) {
    return null;
  } finally {
    term.dispose();
    glLose(ctx);
    pane.remove();
  }
}

/**
 * How many cells of row y are used before the wrap: the full width, except when a wide character did not fit and went to the next row (as in Orca).
 * @param {any} b xterm buffer @param {number} y @param {number} cols
 */
function rowCells(b, y, cols) {
  const last = b.getLine(y) && b.getLine(y).getCell(cols - 1);
  const next = b.getLine(y + 1) && b.getLine(y + 1).getCell(0);
  return last && next && b.getLine(y + 1).isWrapped && last.getCode() === 0 && last.getWidth() === 1 && next.getWidth() === 2 ? cols - 1 : cols;
}

/**
 * Resize and put the cursor back at its old place in a long line (t451). Before reflowing, xterm presses the cursor to the new width,
 * and after narrowing it stood at the right edge instead of after the ">". conpty reflows the line together with the cursor and knows the right place.
 * The cursor is set by ESC[row;columnH inside xterm; nothing goes to the program. The alternate screen is not reflowed, and in DECOM mode the row is counted
 * from the scroll region, so it is left alone there. Probe: spikes\t451-cursor\probe.js. The same function exists in the daemon screen (daemon/next/infra/keep-cursor.ts).
 * All of it runs in the callback of an empty write (t465): xterm parses a write not at once, and a cursor read before the incoming output was parsed
 * was put where it stood before that output. Probe: spikes\t465-cursor\probe-race.js.
 * A height change on Windows goes through keepBottom (t1181). A width change, alone or together with height (a window corner, t1851): ConPTY does not reflow the visible rows
 * to the new width and redraws the screen at once, while xterm reflowed the long rows (lines, the status line); the extra rows
 * pushed the top of the screen into history, and after the redraw the rows of the Claude Code answer stood twice. So the visible rows
 * are cut to the new width and lose the wrapped flag (they are redrawn anyway), history is reflowed as usual, and the height goes through keepBottom.
 * Only when there are drawn rows under the cursor, as in keepBottom; otherwise the old path. Probe: spikes\t1851-both.
 * @param {any} term @param {() => void} resize @param {() => ({ cols: number, rows: number } | null)} [to] new size
 */
function keepCursor(term, resize, to) {
  term.write('', () => keepCursorNow(term, resize, to));
}

/** @param {any} term @param {() => void} resize @param {() => ({ cols: number, rows: number } | null)} [to] */
function keepCursorNow(term, resize, to) {
  const before = term.buffer.active;
  if (before.type !== 'normal' || term.modes.originMode) return resize();
  const t = WIN && to ? to() : null;
  if (t && t.cols !== term.cols) {
    const buf = term._core._bufferService.buffer;
    let low = term.rows - 1;
    while (low > buf.y && !buf.lines.get(buf.ybase + low).translateToString(true)) low--;
    if (low > buf.y) {
      const fill = buf.getNullCell();
      for (let y = 0; y < term.rows; y++) {
        const ln = buf.lines.get(buf.ybase + y);
        if (!ln) continue;
        ln.isWrapped = false;
        if (t.cols < term.cols) ln.replaceCells(t.cols, term.cols, fill);
      }
      keepBottom(term, resize);
      // After a width change ConPTY presses the text to the bottom: one empty row at the bottom, rows from history above (t1851, the step from 100 to 120 columns).
      let empty = 0;
      while (empty < term.rows - 1 && !buf.lines.get(buf.ybase + term.rows - 1 - empty).translateToString(true)) empty++;
      const k = Math.min(empty - 1, buf.ybase, term.rows - 2 - buf.y);
      if (k > 0) { buf.lines.splice(buf.ybase + term.rows - k, k); buf.ybase -= k; buf.ydisp = buf.ybase; buf.y += k; }
      return;
    }
  }
  if (t && t.rows !== term.rows && t.cols === term.cols) return keepBottom(term, resize);
  const cols0 = term.cols;
  let y = before.baseY + before.cursorY;
  let offset = before.cursorX;
  while (y > 0 && before.getLine(y) && before.getLine(y).isWrapped) { y--; offset += rowCells(before, y, cols0); }
  resize();
  if (term.cols === cols0) return;
  const b = term.buffer.active;
  let row = b.baseY + b.cursorY;
  while (row > 0 && b.getLine(row) && b.getLine(row).isWrapped) row--;
  let col = offset;
  while (col >= term.cols && b.getLine(row + 1) && b.getLine(row + 1).isWrapped) { col -= rowCells(b, row, term.cols); row++; }
  // A cursor past the end of the line (after a tail of spaces) is left where xterm put it.
  if (col >= term.cols) return;
  const vy = row - b.baseY;
  if (vy < 0 || vy >= term.rows || (vy === b.cursorY && col === b.cursorX)) return;
  term.write(`\x1b[${vy + 1};${col + 1}H`);
}

/**
 * A height change on Windows (t1181). ConPTY holds the bottom of the screen: on shrinking the top rows go into its history, on growing they come back,
 * then it erases the screen and draws it again from the first row. xterm does the same only when the cursor is on the bottom row; in Claude Code the cursor is
 * above the status line, and xterm cut the rows under the cursor and added empty ones at the bottom, so the redraw landed shifted and history
 * rows vanished and repeated. So for the duration of the change the cursor goes to the bottom row, and afterwards back to its old buffer line.
 * The program itself (Claude Code) redraws; ConPTY only takes the terminal cursor (ESC[6n). If it is empty under the cursor, it is a plain
 * shell that nobody will redraw: the change is left as it was, otherwise short cmd output would go into history (spikes\t1181-resize\cmd-probe.js).
 * The cursor is set directly in the buffer, not by writing ESC: the ConPTY redraw can arrive before the write is parsed. Probe: spikes\t1181-resize.
 * The same function exists in the daemon screen (daemon/next/infra/keep-cursor.ts).
 * @param {any} term @param {() => void} resize
 */
function keepBottom(term, resize) {
  const buf = term._core._bufferService.buffer;
  const line = buf.ybase + buf.y;
  let low = term.rows - 1;
  while (low > buf.y && !buf.lines.get(buf.ybase + low).translateToString(true)) low--;
  buf.y = low > buf.y ? term.rows - 1 : buf.y;
  resize();
  buf.y = Math.max(0, Math.min(term.rows - 1, line - buf.ybase));
}

/**
 * Step-by-step timing of a tab switch (t1687). Longer than SLOW ms writes a journal line: that is the only way to see real numbers in a person's window.
 * The steps before the frame are timed around their own code; "draw" runs from the start of the frame to the end of xterm drawing (the letter texture is built in it),
 * "frame" runs from the end of drawing to the next frame. A minimised window draws no frames, so such a switch is not counted.
 */
const KermachSwitch = (() => {
  const SLOW = 300;
  /** @type {{ t0: number, steps: Record<string, number>, frame: number, drawn: number } | null} */
  let cur = null;
  /** @type {(line: string) => void} */
  let log = () => {};
  const api = {
    /** The last finished timing: ms and steps. Read by the probe. @type {{ ms: number, drawnMs: number, steps: Record<string, number> } | null} */
    last: null,
    /** @param {(line: string) => void} fn */
    setLog(fn) { log = fn; },
    begin() {
      if (document.visibilityState === 'hidden') { cur = null; return; }
      const c = { t0: performance.now(), steps: {}, frame: 0, drawn: 0 };
      cur = c;
      requestAnimationFrame(() => {
        if (cur !== c) return;
        c.frame = performance.now();
        requestAnimationFrame(() => { if (cur === c) api.end(c); });
      });
    },
    /** A timed step; with no timing running, just run it. @template T @param {string} name @param {() => T} fn @returns {T} */
    step(name, fn) {
      const c = cur;
      if (!c || c.frame) return fn();
      const t = performance.now();
      try { return fn(); } finally { c.steps[name] = (c.steps[name] || 0) + performance.now() - t; }
    },
    /** xterm finished drawing the visible rows. */
    drawn() { if (cur && cur.frame) cur.drawn = performance.now(); },
    /** @param {{ t0: number, steps: Record<string, number>, frame: number, drawn: number }} c */
    end(c) {
      cur = null;
      const now = performance.now();
      if (document.visibilityState === 'hidden') return;
      const known = Object.values(c.steps).reduce((a, b) => a + b, 0);
      const steps = { ...c.steps, 'до кадра': c.frame - c.t0 - known };
      const drawnAt = c.drawn || c.frame;
      steps['отрисовка'] = drawnAt - c.frame;
      steps['кадр'] = now - drawnAt;
      const ms = now - c.t0;
      api.last = { ms, drawnMs: drawnAt - c.t0, steps };
      if (ms > SLOW) log(`переключение вкладки: ${Math.round(ms)} мс (${Object.entries(steps).map(([k, v]) => `${k} ${Math.round(v)}`).join(', ')})`);
    },
  };
  return api;
})();
/** @type {any} */ (window).KermachSwitch = KermachSwitch;

/** Panes that currently hold their own WebGL context (t1074); closed tabs are cleared out at the next createTerminal. @type {Set<HTMLElement>} */
const glLive = new Set();
/** How many new tabs without the on class get WebGL at once: a margin below the Chromium limit of 16 contexts. */
const GL_START = 8;
/** After how many ms a tab that went to the background gives up WebGL (t1687). The limit of 16 contexts cannot be reached this way: it would take more than 50 switches a second. */
const GL_RELEASE_MS = 300;
/** WebGL cell by font size: { [px]: { width, height } }. A tab on the DOM renderer counts its size from it too (t1074). */
const glCell = {};
/**
 * Reset of the WebGL letter texture in all live terminals of the window (t1225). addon-webgl has one texture for all terminals with the same
 * options, and clearTextureAtlas clears the screen model only in the terminal that called it: a reset in one would leave its neighbours
 * with letter coordinates in an already erased texture. So it is always done for all. The key is a pane, the value is the reset of its terminal.
 * @type {Map<HTMLElement, () => void>}
 */
const glClears = new Map();
/**
 * The addon WebGL context (addon-webgl 0.19: _renderer._gl). It is needed before dispose: afterwards the renderer is gone.
 * @param {any} gl @returns {WebGL2RenderingContext | null}
 */
function glContext(gl) {
  try { return (gl && gl._renderer && gl._renderer._gl) || null; } catch (e) { return null; }
}
/**
 * Hand the context back to the browser at once (t1732). The addon's dispose removes the canvas, but the context lives until garbage collection: while switching
 * two dozen tabs more than 16 pile up, and Chromium takes the context away from visible ones (the "Too many active WebGL contexts" warning).
 * @param {WebGL2RenderingContext | null} ctx
 */
function glLose(ctx) {
  try { const ext = ctx && !ctx.isContextLost() && ctx.getExtension('WEBGL_lose_context'); if (ext) ext.loseContext(); } catch (e) { /* already lost */ }
}
/**
 * Letter widths of the DOM renderer, shared by all terminals of the window (t2132). After giving up WebGL, a tab gets a new xterm DOM renderer with an empty
 * table of its own (WidthCache), and it measures every letter on screen through offsetWidth: font matching and text layout take about 100 ms
 * of the main thread after each switch. The key is the font and size (WidthCache fields _font and _fontSize: xterm sets them on the measuring
 * container, not on the element), DPR, the weight and slant of the measuring element, and the text; zero is not remembered, as in xterm.
 * A DPI change and late font loading clear the table. @type {Map<string, number>}
 */
const widthMemo = new Map();
let widthShared = false;
/**
 * The shared width table: WidthCache._measure is replaced on the prototype (xterm 6, DomRenderer._widthCache). The prototype is taken from the first
 * DOM renderer of the window; if there is no such field, xterm measures by itself, as before. @param {any} term
 */
function shareWidths(term) {
  if (widthShared) return;
  try {
    const r = term._core._renderService._renderer.value;
    const proto = r && r._widthCache && Object.getPrototypeOf(r._widthCache);
    if (!proto || typeof proto._measure !== 'function') return;
    const own = proto._measure;
    proto._measure = function (/** @type {string} */ text, /** @type {number} */ variant) {
      const el = this._measureElements && this._measureElements[variant];
      // xterm sets the font and size on the shared measuring container (WidthCache.setFont -> _container.style), not on the element: they are taken from
      // its fields _font and _fontSize; without them there is no shared table (reviewer of t2132, round 1).
      if (!el || typeof this._font !== 'string' || !this._font || !this._fontSize) return own.call(this, text, variant);
      const s = el.style;
      const key = `${this._font}|${this._fontSize}|${window.devicePixelRatio}|${s.fontWeight}|${s.fontStyle}|${text}`;
      const hit = widthMemo.get(key);
      if (hit !== undefined) return hit;
      const w = own.call(this, text, variant);
      if (w > 0) { if (widthMemo.size > 20000) widthMemo.clear(); widthMemo.set(key, w); }
      return w;
    };
    widthShared = true;
  } catch (e) { /* another xterm version: no shared table */ }
}
if (document.fonts) document.fonts.addEventListener('loadingdone', () => widthMemo.clear());
let glClearQueued = false;
/**
 * One reset per tick: all tabs of the window get the theme and font in turn and each calls the reset, so the texture is redrawn once.
 * @param {string} why for readers of the code: where the reset comes from
 */
const glClearAll = (why) => {
  if (glClearQueued) return;
  glClearQueued = true;
  queueMicrotask(() => {
    glClearQueued = false;
    KermachSwitch.step('текстура', () => {
      for (const [p, clear] of glClears) { if (!p.isConnected) { glClears.delete(p); continue; } try { clear(); } catch (e) { /* context lost: DOM */ } }
    });
  });
};
/** @type {ReturnType<typeof setTimeout> | null} */
let glShowTimer = null;
let glShowCleared = -Infinity;
/** A reset on showing a tab happens at most once a minute (t1687): a reset throws away the letters of all tabs, and the next one draws its own again. */
const GL_SHOW_CLEAR_MS = 60000;
/**
 * A reset after showing a tab (t1687): on a large screen each reset adds 130-270 ms of drawing to the next switch.
 * Corruption after sleep and a DPI change is cleared by the resets on focus, visibility and DPI, which have no limit; so does Ctrl+Shift+R.
 */
const glClearAfterShow = () => {
  if (glShowTimer || performance.now() - glShowCleared < GL_SHOW_CLEAR_MS) return;
  glShowTimer = setTimeout(() => { glShowTimer = null; glShowCleared = performance.now(); glClearAll('show'); }, GL_RELEASE_MS + 50);
};
// After sleep, a graphics card change or a DPI change the texture could be corrupted without a "context loss": the space cell drew a box-drawing line in all
// windows (t1225; xterm added clearTextureAtlas exactly for corruption after sleep). As in Orca: reset when the window comes back and on a DPI change.
window.addEventListener('focus', () => glClearAll('focus'));
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') glClearAll('visible'); });
const watchDpr = () => {
  const mq = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
  mq.addEventListener('change', () => { widthMemo.clear(); glClearAll('dpr'); watchDpr(); }, { once: true });
};
watchDpr();

/**
 * A terminal in the pane element.
 * io.write(data) sends keys to the program; io.resize(cols, rows) is the new size; io.clipRead(), io.clipWrite(text) are the clipboard;
 * io.copySelect() tells whether to copy a mouse selection at once, without Ctrl+C (a setting, t1097);
 * io.reattach() rebuilds the screen from the daemon snapshot (Ctrl+Shift+R, t1230); io.log(text) writes a line to the program journal; io.tabKey(kind, shift) is a tab key: 'recent' (Ctrl+Tab), 'prev', 'next' (Ctrl+PgUp / PgDn), 'close' (Ctrl+Shift+W, t739).
 * fontSize is the font size in page px (the setting is divided by the window scale, t181); it is changed later through setFont.
 * The page fits the size (fit()): all tabs share one area, so one ResizeObserver serves all of them.
 */
function createTerminal(pane, io, fontSize = 17) {
  const term = new Terminal(termOptions(fontSize));
  // Character widths by Unicode 11, as in Orca: emoji icons take two cells, not one.
  term.loadAddon(new Unicode11Addon.Unicode11Addon());
  term.unicode.activeVersion = '11';
  // Mouse reports for the program held back during a plain click on a link (t326, see the links below): null means nothing is held.
  /** @type {string[] | null} */
  let held = null;
  term.onData((d) => { if (held && MOUSE_REPORT.test(d) && held.length < 64) held.push(d); else io.write(d); });
  // Subscribed before the first size fit: the daemon creates a new terminal at 80x24, and the first fit must reach it.
  term.onResize(({ cols, rows }) => io.resize(cols, rows));
  term.open(pane);
  // Before the first WebGL the renderer is DOM: the width table prototype is taken from it (t2132).
  shareWidths(term);
  // The scheme changed: a new palette; the tab was closed (pane removed from the page): the subscription removes itself.
  const offTheme = window.Theme ? window.Theme.onChange(() => {
    if (!pane.isConnected) return offTheme();
    term.options.theme = window.Theme.terminal() || THEME;
    term.options.minimumContrastRatio = contrastOf(term.options.theme);
    glClearAll('theme');
  }) : null;

  // WebGL only for visible tabs (t1074): Chromium allows at most 16 contexts per window, and at the 17th the old ones lose theirs
  // (the "Too many active WebGL contexts" warning) and fall back to the DOM renderer. A visible tab is a pane with the on class (one tab or a part of a layout, t397).
  // When a tab goes to the background the context is given back; when it is shown the context is taken again, also after a context loss.
  /** @type {any} */
  let webgl = null;
  let renderer = 'dom';
  let glFailed = false;
  /** The tab has been shown already: a new tab without on gives up its starting WebGL at once, as before. */
  let shown = pane.classList.contains('on');
  const glOn = () => {
    if (webgl) return;
    try {
      const gl = new WebglAddon.WebglAddon();
      // Context loss: a journal line and a redraw of the whole screen with the DOM renderer; without it the tab stayed black (t1214, d271).
      gl.onContextLoss(() => { if (webgl === gl) { io.log('webgl потерян, перешёл на DOM'); glOff(); refit(); term.refresh(0, term.rows - 1); } });
      term.loadAddon(gl);
      webgl = gl;
      renderer = 'webgl';
      glLive.add(pane);
      glClears.set(pane, () => { if (webgl) webgl.clearTextureAtlas(); });
    } catch (e) {
      if (!glFailed) io.log('webgl не загрузился: ' + e);
      glFailed = true;
    }
  };
  const glOff = () => {
    const gl = webgl;
    if (!gl) return;
    webgl = null;
    renderer = 'dom';
    glLive.delete(pane);
    glClears.delete(pane);
    const ctx = glContext(gl);
    try { gl.dispose(); } catch (e) { /* the context is already lost */ }
    glLose(ctx);
  };
  /**
   * Fitting as in FitAddon (fit, proposeDimensions), but the cell is the WebGL cell of the same font, even if the tab is now on the DOM renderer.
   * The DOM cell is narrower: the same area gets 3 more columns (120 and 123, step3-8), and a renderer change on every tab switch
   * would send the program a resize. If nobody has had WebGL yet, the cell is its own, as in FitAddon.
   */
  /** @returns {{ cols: number, rows: number } | null} */
  const proposed = () => {
    const core = /** @type {any} */ (term)._core;
    // A fit from the keepCursor callback may arrive after the tab was closed: xterm is already taken apart and there is no renderer (t207-views).
    // In xterm 6 dimensions is a getter of this._renderer.value.dimensions: after dispose value is empty, and the read itself throws (t1586).
    if (term.element === undefined || !core._renderService || !core._renderService._renderer || !core._renderService._renderer.value) return null;
    const dims = core._renderService.dimensions;
    if (!dims) return null;
    const own = dims.css.cell;
    const px = term.options.fontSize;
    if (webgl && own.width && own.height) glCell[px] = { width: own.width, height: own.height };
    const cell = glCell[px] || own;
    const parent = term.element && term.element.parentElement;
    if (!parent || !cell.width || !cell.height) return null;
    const ps = getComputedStyle(parent);
    const es = getComputedStyle(term.element);
    const pad = (k) => parseInt(es.getPropertyValue(k)) || 0;
    const bar = term.options.scrollback === 0 ? 0 : ((term.options.overviewRuler && term.options.overviewRuler.width) || 14);
    const cols = Math.max(2, Math.floor((Math.max(0, parseInt(ps.getPropertyValue('width'))) - pad('padding-left') - pad('padding-right') - bar) / cell.width));
    const rows = Math.max(1, Math.floor((parseInt(ps.getPropertyValue('height')) - pad('padding-top') - pad('padding-bottom')) / cell.height));
    if (Number.isNaN(cols) || Number.isNaN(rows) || (cols === term.cols && rows === term.rows)) return null;
    return { cols, rows };
  };
  const fit = () => {
    const d = proposed();
    if (!d) return;
    /** @type {any} */ (term)._core._renderService.clear();
    term.resize(d.cols, d.rows);
  };
  const rowsTo = () => proposed();
  const refit = () => { if (!pane.isConnected) return; keepCursor(term, fit, rowsTo); term.refresh(0, term.rows - 1); };
  /** The delayed WebGL release of a tab that went to the background (t1687). @type {ReturnType<typeof setTimeout> | null} */
  let glRelease = null;
  /** The renderer follows pane visibility; on a change, a fit (usually the size stays the same, the cell is the same) and a redraw (t465, t1070). */
  const glSync = () => {
    const want = pane.isConnected && pane.classList.contains('on');
    // Came back before the context was released: the tab was hardly in the background, the context is intact, so there is nothing to create or reset.
    if (want && glRelease) { clearTimeout(glRelease); glRelease = null; }
    if (want === !!webgl) return;
    if (!want) {
      // A closed tab and a new one that has no on yet are released at once. One shown before is released after the new tab's frame: releasing on a large screen takes
      // 150-290 ms (t1687, longer than any other step), and the person waits only for the new tab.
      if (!pane.isConnected || !shown) { glOff(); refit(); return; }
      if (glRelease) return;
      glRelease = setTimeout(() => {
        glRelease = null;
        if (!pane.isConnected || pane.classList.contains('on')) { if (!pane.isConnected) glOff(); return; }
        KermachSwitch.step('webgl отдать', glOff);
        refit();
      }, GL_RELEASE_MS);
      return;
    }
    shown = true;
    KermachSwitch.step('webgl создать', glOn);
    // The tab was shown: the shared texture may have been corrupted while it was in the background (t1225). The reset comes after the show and rarely: the new tab
    // is drawn at once from the live texture (the tab that left still holds it), while a reset before the frame took 150 ms or more on every show (t1687).
    if (webgl) glClearAfterShow();
    KermachSwitch.step('подгонка', refit);
  };
  term.onRender(() => KermachSwitch.drawn());
  /**
   * "Redraw terminal" (Ctrl+Shift+R, t1225, t1230): WebGL of this tab is recreated, the letter texture is reset in all tabs, and the screen is rebuilt
   * from the daemon snapshot (io.reattach): a window that drifted from the daemon (lines instead of spaces, seen by a user on 21.10) matches it again.
   * Resizing back and forth does not help: conpty sends only its own difference, so the window corruption stays (t1230).
   */
  const redraw = () => {
    if (webgl) { glOff(); glOn(); }
    glClearAll('redraw');
    if (io.reattach) io.reattach();
    else term.refresh(0, term.rows - 1);
  };
  // A new tab without on yet (it will be shown next): WebGL at once while there are few live contexts, so the first journal line
  // says the rendering is webgl (step3-8). Restoring 25 tabs at once does not go over this margin; glSync removes any extra.
  for (const p of glLive) if (!p.isConnected) glLive.delete(p);
  if (glLive.size < GL_START) glOn();
  new MutationObserver(glSync).observe(pane, { attributes: true, attributeFilter: ['class'] });
  queueMicrotask(glSync);
  // The first fit is immediate: the buffer is empty, so there is no t465 race, and the journal line about the size (project-page.js) is written after it (t1070).
  fit();

  /** A program message in the terminal, on its own line, in grey #8D91A5. Not colour 90: in the Termius theme it is almost the background colour. */
  const notice = (text) => term.write(`\r\n\x1b[38;2;141;145;165m[${text}]\x1b[0m\r\n`);

  /** Put the selection on the clipboard. Returns false if nothing is selected. */
  const copySelection = () => {
    const text = term.getSelection();
    if (!text) return false;
    io.clipWrite(text);
    return true;
  };
  /** Foreign text goes to the program cleaned (paste-safe.js). xterm adds the paste brackets itself if the program turned them on. */
  const pasteText = (text) => term.paste(cleanPasteText(text));
  /**
   * A paste by the person (clipboard, menu). With several lines and a program that has not turned on paste brackets, every line would run
   * at once, so a question comes first, as in Windows Terminal (t104). Claude and Codex turn the brackets on themselves, so they get no question.
   * One line with a trailing newline (copied whole from a website) would run at once without paste brackets, so
   * the trailing newline is removed and the person presses Enter (t2098). Inside brackets it does not run the command, so the text goes as is.
   */
  const userPaste = async (text) => {
    const body = text.replace(/[\r\n]+$/, '');
    if (!term.modes.bracketedPasteMode && body !== text && !/[\r\n]/.test(body)) text = body;
    if (/[\r\n]/.test(body) && !term.modes.bracketedPasteMode) {
      const n = text.replace(/[\r\n]+$/, '').split(/\r\n|\r|\n/).length;
      const yes = await window.Dialogs.confirm({
        title: I18n.t('paste.multiTitle', 'Вставить несколько строк?'),
        text: I18n.t('paste.multiText', 'В тексте {n} строк. Программа в терминале не ждёт вставки — каждая строка может исполниться как команда.', { n }),
        ok: I18n.t('paste.multiOk', 'Вставить'),
      });
      term.focus();
      if (!yes) return;
    }
    pasteText(text);
  };
  /** Text from the clipboard; with no text, the path of an image, always in paste brackets so that Claude Code attaches it. */
  const paste = async () => {
    const c = await io.clipRead();
    if (c.text) userPaste(c.text);
    else if (c.imagePath) io.write(`\x1b[200~${c.imagePath}\x1b[201~`);
    else if (c.error) notice(c.error);
  };

  // Letters are matched by physical key (ev.code): with a Russian layout ev.key of Ctrl+V is a Cyrillic letter, not "v".
  // preventDefault is required: otherwise the browser pastes the text a second time, and an Enter follows Shift+Enter.
  term.attachCustomKeyEventHandler((ev) => {
    // Cmd on Windows is not our key. On macOS Cmd is the main shortcut key (t228, keys.js).
    if (ev.type !== 'keydown' || ev.altKey || (ev.metaKey && !MAC)) return true;
    const K = /** @type {any} */ (window).Keys;
    // Tabs as in Orca: Ctrl+Tab goes to the recent tab (Shift goes back), Ctrl+PgUp / PgDn go to a neighbour. They do not reach the program:
    // Ctrl+Shift+Tab would arrive in Claude Code as Shift+Tab and switch the permission mode. These keys do not depend on the layout, they are matched by ev.key.
    // Holding a tab key does not repeat the switch: the same as in Orca.
    const tabKey = K.tab(ev, MAC);
    if (tabKey) {
      ev.preventDefault();
      if (!ev.repeat) io.tabKey(tabKey, ev.shiftKey);
      return false;
    }
    // Ctrl+Shift+W closes this tab (t739); Ctrl+W goes to the program as "delete word". F2 goes to the program too.
    if (K.tabCmd(ev, MAC) === 'close') {
      ev.preventDefault();
      if (!ev.repeat) io.tabKey('close', false);
      return false;
    }
    // Ctrl+C copies if there is a selection; otherwise it goes to the program as ^C (interrupt). Ctrl+Shift+C only copies.
    // On macOS it is Cmd+C and Cmd+V, while Ctrl+C and Ctrl+V go to the program, as in Terminal.
    const clip = K.clip(ev, MAC, term.hasSelection());
    if (clip === 'copy') {
      ev.preventDefault();
      copySelection();
      return false;
    }
    if (clip === 'paste') {
      ev.preventDefault();
      paste();
      return false;
    }
    // Ctrl+Shift+R (Cmd+Shift+R on macOS) is "Redraw terminal" (t1225): it resets the letter texture in all terminals of the window
    // and redraws, if the letters on screen got corrupted. It does not reach the program.
    if ((MAC ? ev.metaKey : ev.ctrlKey) && ev.shiftKey && ev.code === 'KeyR') {
      ev.preventDefault();
      if (!ev.repeat) redraw();
      return false;
    }
    // Shift+Enter is a new line in the Claude Code input, not a send.
    if (!ev.ctrlKey && !ev.metaKey && ev.shiftKey && ev.key === 'Enter') {
      ev.preventDefault();
      io.write('\x1b\r');
      return false;
    }
    return true;
  });
  // The right button works as in Orca on Windows: with a selection it copies and clears it, without one it pastes.
  // xterm does not get the right button press itself. Otherwise, in mouse mode (Claude Code turns it on), xterm would pass the press
  // to the program, that would clear the selection, and Claude Code would paste the text a second time.
  for (const type of ['mousedown', 'mouseup']) {
    pane.addEventListener(type, (ev) => { if (ev.button === 2) ev.stopPropagation(); }, true);
  }
  // For the same reason, while there is a selection, xterm gets no mouse moves without pressed buttons: each such move
  // would go to Claude Code and clear the selection, and then Ctrl+C would interrupt Claude instead of copying.
  pane.addEventListener('mousemove', (ev) => { if (ev.buttons === 0 && term.hasSelection()) ev.stopPropagation(); }, true);
  // A mouse selection goes to the clipboard at once (t1097): a drag, a double or a triple click; in mouse mode (Claude Code) with Shift.
  // Once, on releasing the left button, and only after a selection gesture: a selection made by the program (term.select) and one cleared by a click
  // do not touch the clipboard. onSelectionChange cannot be used: xterm does not send it for a Shift selection in mouse mode (probe t1097).
  // The selection is not cleared, as in Windows Terminal. Orca does the same but has it off by default (terminalClipboardOnSelect).
  pane.addEventListener('mousedown', (down) => {
    if (down.button !== 0 || !io.copySelect || !io.copySelect()) return;
    if (term.modes.mouseTrackingMode !== 'none' && !down.shiftKey) return;
    // The button may be released outside the terminal; xterm ends the selection in its own mouseup, so the copy comes right after.
    window.addEventListener('mouseup', (up) => {
      const dragged = Math.abs(up.clientX - down.clientX) + Math.abs(up.clientY - down.clientY) > 3;
      // Shift+click extends the selection, so the clipboard must hold what is visibly selected (t1239). With no selection copySelection returns false.
      if (up.button === 0 && (dragged || down.detail >= 2 || down.shiftKey)) setTimeout(copySelection);
    }, { once: true, capture: true });
  }, true);
  pane.addEventListener('contextmenu', (ev) => {
    ev.preventDefault();
    if (copySelection()) term.clearSelection();
    else paste();
    term.focus();
  }, true);
  // xterm would paste the page paste event (a paste from the browser menu) as is, bypassing the cleanup. Nothing triggers it now:
  // Ctrl+V and Shift+Insert are intercepted above, and the window has no menu. On macOS the menu item Edit -> Paste triggers it (t222-B).
  pane.addEventListener('paste', (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    const text = ev.clipboardData && ev.clipboardData.getData('text/plain');
    if (text) userPaste(text);
  }, true);
  // A file dropped on the terminal (t62): its path goes to the program, as in Orca (dropText). Without this the window would navigate to the file (t61 forbids navigation).
  // A row of the "Files" panel (t1147) carries full paths in DRAG_PATHS, and the paste is the same. Paths go through the paste cleanup (paste-safe.js),
  // and a newline in a name becomes a space: otherwise the program would take it for Enter.
  const hasFiles = (ev) => !!ev.dataTransfer && [...ev.dataTransfer.types].some((t) => t === 'Files' || t === DRAG_PATHS);
  pane.addEventListener('dragover', (ev) => {
    if (!hasFiles(ev)) return;
    ev.preventDefault();
    ev.dataTransfer.dropEffect = 'copy';
  }, true);
  pane.addEventListener('drop', (ev) => {
    if (!hasFiles(ev)) return;
    ev.preventDefault();
    ev.stopPropagation();
    let paths = [...ev.dataTransfer.files].map((f) => window.kermach.filePath(f));
    if (!paths.length) try { paths = JSON.parse(ev.dataTransfer.getData(DRAG_PATHS) || '[]'); } catch { paths = []; }
    paths = paths.filter((p) => typeof p === 'string' && p).map((p) => cleanPasteText(p).replace(/\n/g, ' '));
    if (paths.length) io.write(dropText(paths));
    term.focus();
  }, true);
  // Links (t58, t326): Ctrl+click on an address opens a menu at the cursor, "embedded browser / system browser" (like the Orca actions dialog,
  // terminalLinkClickBehavior 'actions', but with two items and no setting); with no "Browser" plugin it goes straight to the system browser; Shift+Ctrl also goes straight there.
  // A file path opens in the default program. A folder path opens a menu (t2167, see below); when the path is not a folder it opens in Explorer. The system browser, files and folders
  // are opened by the main process (link:open): the window never navigates anywhere itself (t61). If it did not open, a message appears in the terminal.
  const say = (r) => { if (r && r.error) notice(r.error); };
  const openLink = async (target, shift, x, y) => {
    // The contract with the plugin is in spikes\t58-links\browser-api.md. Its refusal means "the address is wrong", and such an address does not go to the system browser.
    const toTab = window.KermachBrowserOpen;
    // An .md or .txt document (t220, t326): with the "Markdown" plugin on it opens a document tab; with it off, the plugin's dialog with a choice opens (KermachMarkdownOff, t348);
    // if it refused, or a program was chosen, it works as before: the default program.
    const toDoc = /** @type {any} */ (window).KermachMarkdownOpen || /** @type {any} */ (window).KermachMarkdownOff;
    if (!shift && !/^https?:\/\//i.test(target) && /\.(?:md|markdown|txt)(?::\d+){0,2}$/i.test(target) && typeof toDoc === 'function') {
      const plain = () => window.kermach.openLink(target).then(say);
      toDoc(target).then((r) => { if (!r || !r.ok) plain(); }, plain);
    } else if (/^https?:\/\//i.test(target) && !shift && typeof toTab === 'function') {
      const where = await window.Dialogs.menu(x, y, [
        { id: 'tab', label: I18n.t('link.openInApp', 'Открыть во встроенном браузере'), icon: 'globe' },
        { id: 'sys', label: I18n.t('link.openInSystem', 'Открыть в браузере системы'), icon: 'link' },
      ]);
      term.focus();
      // The plugin may have been turned off while the menu was open: then "embedded" also means the system browser.
      if (where === 'tab' && typeof window.KermachBrowserOpen === 'function') say(window.KermachBrowserOpen(target));
      else if (where) window.kermach.openLink(target).then(say);
    } else if (!shift && !/^https?:\/\//i.test(target) && typeof window.kermach.linkProject === 'function') {
      // A folder path (t2167): a menu at the cursor with "Open as project", "Open folder" (as a click did before: Explorer), "Copy path".
      // Whether the folder exists is asked here, on the click, not for every output row. If it is not a folder, it works as before.
      const r = await Promise.resolve(window.kermach.linkHas(target)).catch(() => null);
      if (!r || !r.has || !r.dir) { window.kermach.openLink(target).then(say); return; }
      const what = await window.Dialogs.menu(x, y, [
        { id: 'project', label: I18n.t('link.openAsProject', 'Открыть как проект'), icon: 'layers' },
        // t2188: a new "Terminal" tab in this window with the working folder set to this folder.
        ...(typeof window.kermach.linkTerminal === 'function' ? [{ id: 'terminal', label: I18n.t('link.openInTerminal', 'Открыть в терминале'), icon: 'terminal' }] : []),
        { id: 'folder', label: I18n.t('link.openFolder', 'Открыть папку'), icon: 'folder' },
        { id: 'copy', label: I18n.t('link.copyPath', 'Скопировать путь'), icon: 'clipboard' },
      ]);
      term.focus();
      if (what === 'project') Promise.resolve(window.kermach.linkProject(target)).then(say, (err) => notice(String(err)));
      else if (what === 'terminal') Promise.resolve(window.kermach.linkTerminal(target)).then(say, (err) => notice(String(err)));
      else if (what === 'folder') window.kermach.openLink(target).then(say);
      else if (what === 'copy') io.clipWrite(target.replace(/(?::\d+){1,2}$/, ''));
    } else window.kermach.openLink(target).then(say);
  };
  // OSC 8 links (ESC ] 8 ;; address ST): the program marks them up itself; by default xterm asked confirm() and opened a new window,
  // while the project window forbids new windows (t61), so nothing opened. Now it takes the same path as ordinary links: an "open where" menu
  // for http(s), and Shift goes straight to the system browser. Other schemes (file:, javascript:) are not let through by xterm without allowNonHttpProtocols (t1203, d147).
  // It is not activate that opens them but the click handlers below, through hovered, as for ordinary links: this is how Ctrl+click, Shift and mouse mode (held) work.
  term.options.linkHandler = {
    activate: () => {},
    hover: (_ev, text) => { if (/^https?:\/\//i.test(text)) { hovered = text; hint(text); } },
    leave: () => { hovered = ''; hint(''); },
  };
  // A hover hint on a link (t1209, d126): the ordinary window tooltip on the terminal screen, as in Orca.
  // An address can also be opened in the system browser (Shift), a path only in the default program.
  const hint = (/** @type {string} */ text) => {
    const screen = /** @type {HTMLElement | null} */ (pane.querySelector('.xterm-screen'));
    if (!screen) return;
    const key = MAC ? '⌘' : 'Ctrl';
    if (!text) screen.removeAttribute('title');
    else if (/^https?:\/\//i.test(text)) screen.title = I18n.t('term.linkHintUrl', '{key}+щелчок — открыть, Shift+{key} — в обычном браузере', { key });
    else screen.title = I18n.t('term.linkHint', '{key}+щелчок — открыть', { key });
  };
  // The click is caught here, before xterm, not in activate: in mouse mode (Claude Code turns it on) xterm would also pass the Ctrl+click
  // to the program (ESC[<16;...M). Orca does not pass it either (ptyMouseSuppression).
  let hovered = '';
  term.registerLinkProvider({
    provideLinks: (y, cb) => {
      const found = findLinks(term, y, typeof (/** @type {any} */ (window).KermachMarkdownHas) === 'function', true);
      const finish = (/** @type {typeof found} */ list) => {
        const links = list.map((l) => ({
          ...l,
          hover: () => { hovered = l.text; hint(l.text); },
          leave: () => { hovered = ''; hint(''); },
          activate: () => {},
        }));
        cb(links.length ? links : undefined);
      };
      // A bare name and a "word/word" path are a link only if such a file or folder exists in the project folder (the main process is asked;
      // the answer is cached for 3 s: the provider is called on every mouse move).
      const ask = found.filter((l) => l.bare || l.maybe);
      if (!ask.length) { finish(found); return; }
      Promise.all(ask.map((l) => (l.bare ? docExists(l.text.replace(/(?::\d+){1,2}$/, '')) : pathExists(l.text)))).then((oks) => finish(found.filter((l) => !(l.bare || l.maybe) || oks[ask.indexOf(l)])), () => finish(found.filter((l) => !l.bare && !l.maybe)));
    },
  });
  // A link under the mouse when xterm did not report a hover (t326): it remembers the last cell under the mouse and does not repeat the hover in the same cell,
  // while the "open where" menu over the terminal cleared the hover (mouseleave). Without this, Esc and a second Ctrl+click in the same place opened nothing.
  // A bare name is not searched for here: it has to be asked from the main process, and a click is decided at once.
  /** The buffer cell under the mouse (1-based), or null. @param {MouseEvent} ev */
  const cellAt = (ev) => {
    const box = pane.querySelector('.xterm-screen')?.getBoundingClientRect();
    if (!box || !box.width || !box.height) return null;
    return { x: Math.floor((ev.clientX - box.left) / box.width * term.cols) + 1, y: Math.floor((ev.clientY - box.top) / box.height * term.rows) + 1 + term.buffer.active.viewportY };
  };
  const inside = (/** @type {{ x: number, y: number }} */ { x, y }) => ({ range: { start: s, end: e } }) => (y > s.y || (y === s.y && x >= s.x)) && (y < e.y || (y === e.y && x <= e.x));
  const linkAt = (/** @type {MouseEvent} */ ev) => {
    const c = cellAt(ev);
    const l = c && findLinks(term, c.y).find(inside(c));
    return l ? l.text : (c && oscAt(c)) || '';
  };
  // The OSC 8 address in a cell (t1203): xterm does not repeat the hover in the same cell either, so we read the cell markup ourselves (xterm internals, like keepBottom).
  const oscAt = (/** @type {{ x: number, y: number }} */ c) => {
    try {
      const core = term._core;
      const line = core._bufferService.buffer.lines.get(c.y - 1);
      if (!line || c.x < 1 || c.x > term.cols) return '';
      // Our own cell, not buffer.getNullCell(): that returns the shared empty cell with which xterm fills erased cells and new rows.
      // A loadCell into it turned all empty places of the window into a character under the mouse: "!", a box-drawing line, "3" (t1232).
      const cell = new (core._bufferService.buffer.getNullCell().constructor)();
      line.loadCell(c.x - 1, cell);
      const uri = cell.hasExtendedAttrs() && cell.extended.urlId ? core._oscLinkService.getLinkData(cell.extended.urlId)?.uri : '';
      return uri && /^https?:\/\//i.test(uri) ? uri : '';
    } catch { return ''; }
  };
  const imageAt = (/** @type {MouseEvent} */ ev) => {
    const c = cellAt(ev);
    return (c && findImages(term, c.y).find(inside(c))) || null;
  };

  // The Claude Code "[Image #N]" picture (t1148): on hover (after 250 ms) or click a small card with the picture appears right in the terminal,
  // under the row with the number, or above it if there is no room; it never goes past the terminal edge. It is not a window or a tab, as a user asked on 20.10.
  // The main process finds the picture by number in the tab's conversation journal (main\claude-images.js). The card does not catch the mouse
  // (pointer-events: none), so selection and input go to the terminal as usual. It goes away when the mouse leaves the number or the terminal,
  // on scrolling, the wheel, or any key. On a card opened by a click, Esc only closes it: in Claude Code Esc interrupts the agent.
  /** @type {{ el: HTMLElement, key: string, by: string } | null} */
  let card = null;
  let cardTimer = 0;
  const hideCard = () => { clearTimeout(cardTimer); if (card) { card.el.remove(); card = null; } };
  /** @param {{ n: number, range: { start: { x: number, y: number }, end: { x: number, y: number } } }} img @param {'hover' | 'click'} by */
  const showCard = (img, by) => {
    clearTimeout(cardTimer);
    const key = `${img.n}:${img.range.start.x}:${img.range.start.y}`;
    if (card && card.key === key) { if (by === 'click') card.by = by; return; }
    hideCard();
    const th = term.options.theme || THEME;
    const el = document.createElement('div');
    el.className = 'img-card';
    el.style.cssText = `position:absolute;z-index:20;pointer-events:none;padding:4px;border-radius:6px;box-shadow:0 4px 16px rgba(0,0,0,.45);background:${th.background};border:1px solid ${th.brightBlack};color:${th.foreground};font:12px system-ui,sans-serif;white-space:nowrap`;
    const me = { el, key, by };
    card = me;
    /** Place the card under the number row or above it, inside the pane. The card size is known only after it is in the page. */
    const place = () => {
      const box = pane.querySelector('.xterm-screen')?.getBoundingClientRect();
      const pb = pane.getBoundingClientRect();
      if (!box || !box.width) return;
      const cw = box.width / term.cols;
      const ch = box.height / term.rows;
      const row = img.range.start.y - 1 - term.buffer.active.viewportY;
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      const top = box.top - pb.top;
      const below = top + (row + 1) * ch + 2;
      const above = top + row * ch - h - 2;
      el.style.top = `${below + h <= pb.height || above < 0 ? Math.max(0, Math.min(below, pb.height - h)) : above}px`;
      el.style.left = `${Math.max(0, Math.min(box.left - pb.left + (img.range.start.x - 1) * cw, pb.width - w))}px`;
    };
    const say = (/** @type {string} */ text) => { if (card !== me) return; el.textContent = text; place(); };
    say(I18n.t('term.imageLoading', 'картинка…'));
    pane.appendChild(el);
    place();
    const missing = () => say(I18n.t('term.imageMissing', 'картинка не найдена'));
    Promise.resolve(window.kermach.term.image(pane.dataset.sid, img.n)).then((r) => {
      if (card !== me) return;
      if (!r || !r.url) { missing(); return; }
      const pic = new Image();
      // At most a third of the pane in width and half in height, and no more than 360x240: this is a hint, not a viewer.
      const pb = pane.getBoundingClientRect();
      pic.style.cssText = `display:block;max-width:${Math.max(80, Math.min(360, pb.width / 3))}px;max-height:${Math.max(60, Math.min(240, pb.height / 2))}px;border-radius:3px`;
      pic.onload = () => { if (card !== me) return; el.replaceChildren(pic); place(); };
      pic.onerror = missing;
      pic.src = r.url;
    }, missing);
  };
  term.registerLinkProvider({
    provideLinks: (y, cb) => {
      const list = findImages(term, y).map((img) => ({
        text: img.text,
        range: img.range,
        decorations: { pointerCursor: true, underline: true },
        hover: () => { clearTimeout(cardTimer); cardTimer = setTimeout(() => showCard(img, 'hover'), 250); },
        leave: () => hideCard(),
        activate: () => {},
      }));
      cb(list.length ? list : undefined);
    },
  });
  term.onScroll(hideCard);
  term.onResize(hideCard);
  pane.addEventListener('wheel', hideCard, { capture: true, passive: true });
  pane.addEventListener('mouseleave', () => { hideCard(); hint(''); });
  pane.addEventListener('keydown', (ev) => {
    if (!card) return;
    const swallow = ev.key === 'Escape' && card.by === 'click';
    hideCard();
    if (swallow) { ev.preventDefault(); ev.stopPropagation(); }
  }, true);
  for (const type of ['mousedown', 'mouseup']) {
    pane.addEventListener(type, (ev) => {
      if (ev.button !== 0 || !(MAC ? ev.metaKey : ev.ctrlKey)) return;
      const target = hovered || linkAt(ev);
      if (!target) return;
      ev.stopPropagation();
      ev.preventDefault();
      if (type === 'mouseup') openLink(target, ev.shiftKey, ev.clientX, ev.clientY);
    }, true);
  }
  // A plain click (t326), as in Orca: a link opens without Ctrl too. The press goes to xterm as usual: a drag selects text.
  // It counts as a click if the mouse did not move between press and release and there is no selection. In mouse mode (Claude Code) the press reports
  // are held back (held), as in Orca (ptyMouseSuppression): if a link opened they are thrown away, otherwise they go to the program.
  /** @type {{ x: number, y: number, target: string, img?: any } | null} */
  let press = null;
  const release = () => { const h = held; held = null; if (h) for (const d of h) io.write(d); };
  const moved = (/** @type {MouseEvent} */ ev) => !!press && Math.hypot(ev.clientX - press.x, ev.clientY - press.y) > 3;
  pane.addEventListener('mousedown', (ev) => {
    press = null;
    release();
    if (ev.button !== 0 || ev.ctrlKey || ev.metaKey || ev.altKey || ev.shiftKey) return;
    const target = hovered || linkAt(ev);
    // "[Image #N]" (t1148): a click shows the picture card; in Claude Code the press is held back, as for a link.
    const img = target ? null : imageAt(ev);
    if (!target && !img) return;
    press = img ? { x: ev.clientX, y: ev.clientY, target: '', img } : { x: ev.clientX, y: ev.clientY, target };
    if (term.modes.mouseTrackingMode !== 'none') held = [];
  }, true);
  pane.addEventListener('mousemove', (ev) => { if (moved(ev)) { press = null; release(); } }, true);
  // The mouse left the terminal: there will be no click, and what was held goes to the program (in Orca, mouseleave).
  // If press is already gone, the click opened a link and the held reports wait to be thrown away (the setTimeout below). A dialog or menu opened by the click
  // lands under the pointer and fires mouseleave before the timer, so then the held reports are not handed over (t892).
  pane.addEventListener('mouseleave', () => { const p = press; press = null; if (p) release(); });
  pane.addEventListener('mouseup', (ev) => {
    const p = press;
    press = null;
    if (!p || ev.button !== 0 || Math.hypot(ev.clientX - p.x, ev.clientY - p.y) > 3 || term.hasSelection()) { release(); return; }
    // The release goes on to xterm: it has already seen the press, and without the release a started selection drag would be left hanging.
    // Its report to the program goes into held and is thrown away together with the press report.
    setTimeout(() => { held = null; }, 0);
    if (p.img) showCard(p.img, 'click');
    else openLink(p.target, false, ev.clientX, ev.clientY);
  }, true);

  return {
    term,
    get renderer() { return renderer; },
    notice,
    pasteText,
    write: (d) => term.write(d),
    fit: () => keepCursor(term, fit, rowsTo),
    /** A new font: rows and columns are recalculated, onResize tells the program the new size. @param {number} px */
    setFont: (px) => { if (term.options.fontSize === px) return; term.options.fontSize = px; keepCursor(term, fit, rowsTo); glClearAll('font'); },
    /** Redraw the terminal: reset the letter texture in all terminals of the window (t1225). */
    redraw,
    focus: () => term.focus(),
  };
}
