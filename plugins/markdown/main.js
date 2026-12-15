// @ts-check
// The "Markdown" plugin (t220), the main process part: the project's .md documents: read, write, watch a file, list, new, the picker window.
// The window gets a file only from this module (resolve, pick, create, tabs) and afterwards reads and writes only such files:
// each window has its own set of "allowed" paths. The extensions are .md and .markdown, and .txt too for a tab (t326). While the plugin is off (it is on by default,
// plugin.json, t348), calls answer { ok: false, error: <the Russian word for "off"> }; the exceptions are writing an empty tab list and saving an already open document on turning off.
// The calls are a core part behind plugin:call (docs/main-design.md §8.3; core below, which main registers after register in main\project-window.js):
// plugin.call('markdown', 'markdown:read', file) and so on; the bridge checks the sender by the old channel name. watch and save-tabs were sends: they are
// invokes now whose answer the page does not wait for (D-018). The event of a watched file is plugin:event { id: 'markdown', event: 'changed', payload: file }.
const { dialog, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const sender = require('../../dist/main/sender');
/** t1811: the error text in the program language; without the main process, Russian. */
const tr = (/** @type {string} */ k, /** @type {string} */ ru, /** @type {any} */ v) => { try { return require('../../dist/main/i18n').t(k, ru, v); } catch { return ru.replace(/\{(\w+)\}/g, (m, n) => (v && n in v ? String(v[n]) : m)); } };
const settings = require('../../dist/main/settings');
const { parseTarget } = require('./paths');

/** @typedef {{ dataDir: string, log: (m: string) => void }} Ctx */
/** @typedef {{ id: string, path: string }} Proj */

/** A document larger than this is not opened: parsing and editing in the window are not for gigabyte files. */
const MAX_BYTES = 8 * 1024 * 1024;
const MAX_IMAGE = 8 * 1024 * 1024;
const MAX_LIST = 3000;
const MAX_DEPTH = 8;
const DOC = /\.(?:md|markdown)$/i;
/** What opens as a document tab: .md and also .txt (t326), which the window shows without markup. The "Open .md..." list, a new document and the picker window are only .md (DOC). */
const TEXT = /\.(?:md|markdown|txt)$/i;
const IMAGES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.bmp': 'image/bmp' };
const OFF = { ok: false, error: 'плагин «Markdown» выключен' };

/** @type {Ctx | null} */
let ctx = null;
/**
 * The commands of the core part, by the old channel name: fn gets an event-like { sender } (the caller's page) and the arguments, as the handlers did.
 * raw is a former send (watch, save-tabs): no off answer and no catch, as before; what it returns is the answer of the invoke.
 * @type {Map<string, { fn: (e: { sender: Electron.WebContents }, ...a: any[]) => any, offOk: boolean, raw: boolean }>}
 */
const cmds = new Map();
/** @type {(wc: Electron.WebContents) => Proj | null} */
let projectOf = () => null;
/** Allowed documents per window: webContents.id maps to a set of paths. @type {Map<number, Set<string>>} */
const allowedBy = new Map();
/** Watching: the key "window|path" maps to a function for fs.watchFile. @type {Map<string, (cur: fs.Stats, prev: fs.Stats) => void>} */
const watching = new Map();

/** The default comes from plugin.json next to it, as in the window (main\plugins.js): otherwise the window counts the plugin as on while here it is off (t348). */
const DEFAULT_ON = (() => { try { return JSON.parse(fs.readFileSync(path.join(__dirname, 'plugin.json'), 'utf8')).enabled !== false; } catch { return false; } })();
const on = () => settings.pluginOn('markdown', DEFAULT_ON);
/** A path in one form for the set: Windows does not distinguish case. @param {string} p */
const keyOf = (p) => (process.platform === 'win32' ? p.toLowerCase() : p);
/** @param {Electron.WebContents} wc */
const setOf = (wc) => {
  let s = allowedBy.get(wc.id);
  if (!s) {
    s = new Set();
    allowedBy.set(wc.id, s);
    wc.once('destroyed', () => {
      allowedBy.delete(wc.id);
      for (const k of [...watching.keys()]) if (k.startsWith(`${wc.id}|`)) unwatch(k);
    });
  }
  return s;
};
/** @param {Electron.WebContents} wc @param {string} file */
const allow = (wc, file) => { setOf(wc).add(keyOf(file)); };
/** @param {Electron.WebContents} wc @param {unknown} file */
const isAllowed = (wc, file) => typeof file === 'string' && TEXT.test(file) && path.isAbsolute(file) && setOf(wc).has(keyOf(path.resolve(file)));
/** @param {string} key */
function unwatch(key) {
  const fn = watching.get(key);
  if (!fn) return;
  fs.unwatchFile(key.slice(key.indexOf('|') + 1), fn);
  watching.delete(key);
}
/** @param {unknown} e */
const msg = (e) => (e instanceof Error ? e.message : String(e));

/** A path inside the folder root. @param {string} root @param {string} full */
function inside(root, full) {
  const rel = path.relative(root, full);
  return !!rel && rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}

/**
 * The path is inside the window's project folder, but the real path on disk (realpath) is outside it: a symbolic link or junction pointing out (t1684, d163).
 * The same as resolveIn in files/tree.js. A path outside the project given as a string (a full path from the terminal) is not a project link, and we do not touch it.
 * If the file does not exist yet (a new document, or deleted outside before Ctrl+S), the nearest existing folder of the path is checked, since the write goes into it.
 * If the real path cannot be read, that is a refusal too. @param {Electron.WebContents} wc @param {string} file
 */
async function linkedOut(wc, file) {
  const p = projectOf(wc);
  if (!p) return false;
  let d = path.resolve(file);
  if (!inside(p.path, d)) return false;
  try {
    // One after another, not Promise.all: a hung root will not occupy two pool threads (as in files/tree.js).
    const realRoot = await fs.promises.realpath(p.path);
    for (;;) {
      let real;
      try { real = await fs.promises.realpath(d); } catch (e) {
        if (/** @type {any} */ (e).code !== 'ENOENT' || path.dirname(d) === d) return true;
        d = path.dirname(d); // it will reach the project root: it exists (its realpath passed above)
        continue;
      }
      return keyOf(real) !== keyOf(realRoot) && !inside(realRoot, real);
    }
  } catch { return true; }
}

/**
 * What was clicked in the terminal or in a document becomes a full path to .md. The rules are the same as link:open (main.js): the :line[:column] tail is dropped,
 * the path is full or from the window's project folder (not outside it), a ":" beyond the drive and a trailing dot or space are refusals. The file must exist.
 * @param {Electron.WebContents} wc @param {unknown} target
 * @returns {Promise<{ ok: true, path: string } | { ok: false, error: string }>}
 */
async function resolveTarget(wc, target) {
  if (typeof target !== 'string' || !target || target.length > 1024) return { ok: false, error: tr('markdown.err1', 'not a path') };
  let { t, full, bad } = parseTarget(target);
  if (bad) return { ok: false, error: tr('markdown.err2', 'not opening: {t}', { t }) };
  if (!TEXT.test(t)) return { ok: false, error: tr('markdown.err3', 'not an .md document: {t}', { t }) };
  if (full) t = path.resolve(t);
  else {
    const p = projectOf(wc);
    if (!p) return { ok: false, error: tr('markdown.err4', 'not opening: {t} — the window has no project', { t }) };
    const abs = path.resolve(p.path, t);
    if (!inside(p.path, abs)) return { ok: false, error: tr('markdown.err5', 'outside the project folder: {t}', { t }) };
    t = abs;
  }
  try {
    const st = await fs.promises.stat(t);
    if (!st.isFile()) return { ok: false, error: tr('markdown.err6', 'not a file: {t}', { t }) };
    if (st.size > MAX_BYTES) return { ok: false, error: tr('markdown.err7', 'file is larger than {v0} MB: {t}', { v0: MAX_BYTES / 1024 / 1024, t }) };
  } catch { return { ok: false, error: tr('markdown.err8', 'no such file: {t}', { t }) }; }
  if (await linkedOut(wc, t)) return { ok: false, error: tr('markdown.err9', 'the link leads outside the project folder: {t}', { t }) };
  allow(wc, t);
  return { ok: true, path: t };
}

/** The .md and .markdown files of the project folder, without node_modules, .git and hidden folders. @param {string} root */
async function listDocs(root) {
  /** @type {string[]} */
  const out = [];
  /** @type {{ dir: string, depth: number }[]} */
  const queue = [{ dir: root, depth: 0 }];
  while (queue.length && out.length < MAX_LIST) {
    const { dir, depth } = /** @type {{ dir: string, depth: number }} */ (queue.shift());
    /** @type {fs.Dirent[]} */
    let items = [];
    try { items = await fs.promises.readdir(dir, { withFileTypes: true }); } catch { continue; }
    for (const it of items) {
      if (it.isDirectory()) {
        if (it.name.startsWith('.') || it.name === 'node_modules' || depth + 1 > MAX_DEPTH) continue;
        queue.push({ dir: path.join(dir, it.name), depth: depth + 1 });
      } else if (it.isFile() && DOC.test(it.name) && !it.name.startsWith('.')) out.push(path.relative(root, path.join(dir, it.name)));
      if (out.length >= MAX_LIST) break;
    }
  }
  return out.sort((a, b) => a.localeCompare(b, 'ru'));
}

/** The new document name becomes a path inside the project; without an extension, .md. @param {string} root @param {unknown} name */
function newPath(root, name) {
  if (typeof name !== 'string') return { error: tr('markdown.err10', 'a name is needed') };
  let n = name.trim().replace(/\\/g, '/');
  if (!n || n.length > 200) return { error: tr('markdown.err11', 'a name of up to 200 characters is needed') };
  if (/^[a-zA-Z]:|^\//.test(n)) return { error: tr('markdown.err12', 'the name is relative to the project folder, without a drive or leading slash') };
  const parts = n.split('/').filter(Boolean);
  if (!parts.length || parts.some((x) => x === '.' || x === '..' || /[<>:"|?*\x00-\x1f]/.test(x) || /[.\s]$/.test(x) || x.startsWith('.'))) return { error: tr('markdown.err13', 'the name cannot contain “..”, hidden names or the characters < > : " | ? *') };
  if (!DOC.test(parts[parts.length - 1])) parts[parts.length - 1] += '.md';
  n = parts.join(path.sep);
  const abs = path.resolve(root, n);
  if (!inside(root, abs)) return { error: tr('markdown.err14', 'outside the project folder') };
  return { path: abs };
}

/** @param {Ctx} c @param {Proj} p */
const lookIcon = (v) => (typeof v === 'string' && /^[a-z0-9-]{1,40}$/i.test(v) ? v : undefined);
const lookColor = (v) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : undefined);
const tabsFile = (c, p) => path.join(c.dataDir, 'tabs', `${p.id}.markdown.json`);

/** The temporary file number: two saves in a row do not share one temporary file. */
let tmpNo = 0;
/**
 * The document is written to a temporary file next to it and replaces the old one by rename (t1573): a failure in the middle of writing
 * (out of space, a disconnected disk) leaves the old document intact. If the rename failed, another program holds the file
 * (Windows does not let an open file be replaced without shared delete access), so we write directly into the file:
 * the temporary one was fully written, which means there is enough space. The temporary file is deleted after any outcome.
 * @param {string} file @param {Buffer} data
 */
async function writeSafe(file, data) {
  const tmp = path.join(path.dirname(file), `.${path.basename(file)}.${process.pid}-${++tmpNo}.tmp`);
  try {
    await fs.promises.writeFile(tmp, data);
    try { await fs.promises.rename(tmp, file); } catch { await fs.promises.writeFile(file, data); }
  } finally { await fs.promises.unlink(tmp).catch(() => {}); }
}

/**
 * The handlers are registered once per process, from project-window.js.
 * @param {Ctx} c @param {(wc: Electron.WebContents) => Proj | null} projOf
 */
/** The document's image file: only inside the document folder (t1575). An absolute path, a network "\\server\share", "../" going out
 *  and a junction going out give null. A network path is cut off before touching the disk: otherwise Windows goes to a foreign server.
 *  @param {string} file the document @param {string} rel the path from the markup, already without ?# and decoded @returns {Promise<string | null>} */
async function imageFile(file, rel) {
  if (!rel || /^[\\/]/.test(rel) || /^[a-z]:/i.test(rel) || path.isAbsolute(rel)) return null;
  const dir = path.dirname(path.resolve(file));
  const abs = path.resolve(dir, rel);
  if (!inside(dir, abs) || abs.startsWith('\\\\')) return null;
  let realDir;
  let realAbs;
  try { realDir = await fs.promises.realpath(dir); realAbs = await fs.promises.realpath(abs); } catch { return null; }
  return inside(realDir, realAbs) ? realAbs : null;
}

function register(c, projOf) {
  if (ctx) return;
  ctx = c;
  projectOf = projOf;
  /** A command: the bridge checks the frame (by the name ch), core.handle the switch, then the work. offOk means it works even with the plugin off (only writing an already open document: the "Save?" question on turning off comes after the setting changes).
   * @param {string} ch @param {(e: { sender: Electron.WebContents }, ...a: any[]) => any} fn @param {boolean} [offOk] */
  const handle = (ch, fn, offOk) => { cmds.set(ch, { fn, offOk: !!offOk, raw: false }); };
  /** A former send: the check of the frame is the bridge's, the rest is the handler's own. @param {string} ch @param {(e: { sender: Electron.WebContents }, ...a: any[]) => any} fn */
  const raw = (ch, fn) => { cmds.set(ch, { fn, offOk: true, raw: true }); };

  handle('markdown:resolve', (e, target) => resolveTarget(e.sender, target));

  // A bare name from the terminal (such as a Russian-named REPORT.md): whether such a file exists in the project folder. It allows nothing, only yes or no.
  handle('markdown:has', async (e, name) => {
    const p = projectOf(e.sender);
    if (!p || typeof name !== 'string' || !/^[^\\/:*?"<>|\x00-\x1f]{1,200}\.(?:md|markdown|txt)$/i.test(name)) return { ok: true, has: false };
    const st = await fs.promises.stat(path.join(p.path, name)).catch(() => null);
    return { ok: true, has: !!st && st.isFile() };
  }, true); // also with the plugin off: a bare name is a link even then, and a click will ask in a dialog (t348)

  handle('markdown:read', async (e, file) => {
    if (!isAllowed(e.sender, file)) return { ok: false, error: tr('markdown.err15', 'the file was not opened from the window') };
    if (await linkedOut(e.sender, file)) return { ok: false, error: tr('markdown.err16', 'the link leads outside the project folder') };
    const buf = await fs.promises.readFile(file);
    if (buf.length > MAX_BYTES) return { ok: false, error: tr('markdown.err17', 'the file is too large') };
    const bom = buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf;
    let raw;
    try { raw = new TextDecoder('utf-8', { fatal: true }).decode(bom ? buf.subarray(3) : buf); } catch { return { ok: false, error: tr('markdown.err18', 'the file is not UTF-8') }; }
    const crlf = (raw.match(/\r\n/g) || []).length;
    const lf = (raw.match(/\n/g) || []).length - crlf;
    const st = await fs.promises.stat(file);
    return { ok: true, text: raw.replace(/\r\n/g, '\n'), eol: crlf > lf ? '\r\n' : '\n', mixed: crlf > 0 && lf > 0, bom, mtimeMs: st.mtimeMs, size: st.size };
  });

  handle('markdown:save', async (e, file, text, eol, bom) => {
    if (!isAllowed(e.sender, file)) return { ok: false, error: tr('markdown.err19', 'the file was not opened from the window') };
    if (await linkedOut(e.sender, file)) return { ok: false, error: tr('markdown.err20', 'the link leads outside the project folder') };
    if (typeof text !== 'string' || text.length > MAX_BYTES) return { ok: false, error: tr('markdown.err21', 'the text is wrong or too large') };
    const body = Buffer.from(eol === '\r\n' ? text.replace(/\n/g, '\r\n') : text, 'utf8');
    await writeSafe(file, bom ? Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), body]) : body);
    const st = await fs.promises.stat(file);
    c.log(`плагин markdown: сохранён ${file}`);
    return { ok: true, mtimeMs: st.mtimeMs, size: st.size };
  }, true);

  raw('markdown:watch', (e, file, onOff) => {
    if (!on() || !isAllowed(e.sender, file)) return;
    const key = `${e.sender.id}|${path.resolve(file)}`;
    unwatch(key);
    if (!onOff) return;
    const wc = e.sender;
    // Polling every half second is more reliable than fs.watch on Windows (file replacement through rename, double events).
    /** @type {(cur: fs.Stats, prev: fs.Stats) => void} */
    const fn = (cur, prev) => {
      if (cur.mtimeMs === prev.mtimeMs && cur.size === prev.size) return;
      if (!wc.isDestroyed()) require('../../dist/main/ipc/adapter').emit(wc, 'plugin:event', { id: 'markdown', event: 'changed', payload: file });
    };
    watching.set(key, fn);
    fs.watchFile(path.resolve(file), { interval: 500, persistent: false }, fn);
  });

  handle('markdown:list', async (e) => {
    const p = projectOf(e.sender);
    if (!p) return { ok: false, error: tr('markdown.err22', 'the window has no project') };
    return { ok: true, root: p.path, files: await listDocs(p.path) };
  });

  handle('markdown:create', async (e, name) => {
    const p = projectOf(e.sender);
    if (!p) return { ok: false, error: tr('markdown.err23', 'the window has no project') };
    const r = newPath(p.path, name);
    if (r.error || !r.path) return { ok: false, error: r.error || 'нет пути' };
    // The new document's folder is a link going outside: create neither folders nor a file in it (t1684).
    if (await linkedOut(e.sender, r.path)) return { ok: false, error: tr('markdown.err24', 'the link leads outside the project folder') };
    await fs.promises.mkdir(path.dirname(r.path), { recursive: true });
    // wx: an existing file is not overwritten but opened as it is.
    let existed = false;
    try { await fs.promises.writeFile(r.path, '', { flag: 'wx' }); } catch (err) {
      if (/** @type {any} */ (err).code !== 'EEXIST') throw err;
      existed = true;
    }
    allow(e.sender, r.path);
    c.log(`плагин markdown: ${existed ? 'открыт существующий' : 'создан'} ${r.path}`);
    return { ok: true, path: r.path, existed };
  });

  handle('markdown:pick', async (e) => {
    const p = projectOf(e.sender);
    const win = BrowserWindow.fromWebContents(e.sender);
    const opts = { defaultPath: p ? p.path : undefined, properties: /** @type {'openFile'[]} */ (['openFile']), filters: [{ name: 'Markdown', extensions: ['md', 'markdown'] }] };
    const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
    if (r.canceled || !r.filePaths.length) return { ok: false, canceled: true };
    return resolveTarget(e.sender, path.resolve(r.filePaths[0]));
  });

  // A document image goes as bytes in data: (the window does not work with file://: img-src 'self' data:). Only a relative path, only images.
  handle('markdown:image', async (e, file, src) => {
    if (!isAllowed(e.sender, file)) return { ok: false, error: tr('markdown.err25', 'the file was not opened from the window') };
    if (typeof src !== 'string' || !src || src.length > 1024 || /^[a-z][a-z0-9+.-]*:/i.test(src) || src.startsWith('//')) return { ok: false, error: tr('markdown.err26', 'not a relative path') };
    let rel = src.split(/[?#]/)[0];
    try { rel = decodeURIComponent(rel); } catch {}
    const mime = /** @type {Record<string, string>} */ (IMAGES)[path.extname(rel).toLowerCase()];
    if (!mime) return { ok: false, error: tr('markdown.err27', 'not an image') };
    const abs = await imageFile(file, rel);
    if (!abs) return { ok: false, error: tr('markdown.err28', 'the image is outside the document folder') };
    const st = await fs.promises.stat(abs);
    if (!st.isFile() || st.size > MAX_IMAGE) return { ok: false, error: tr('markdown.err29', 'no file, or it is too large') };
    return { ok: true, url: `data:${mime};base64,${(await fs.promises.readFile(abs)).toString('base64')}` };
  });

  // The window's open documents survive a restart: the list is in tabs\<project>.markdown.json, like the site tabs.
  handle('markdown:tabs', async (e) => {
    const p = projectOf(e.sender);
    if (!p) return { ok: true, tabs: [] };
    /** @type {{ path: string, pos?: number, view?: string }[]} */
    let list = [];
    try {
      const j = JSON.parse(await fs.promises.readFile(tabsFile(c, p), 'utf8'));
      if (j && Array.isArray(j.tabs)) list = j.tabs;
    } catch { return { ok: true, tabs: [] }; }
    const out = [];
    for (const x of list) {
      if (!x || typeof x.path !== 'string' || !TEXT.test(x.path) || !path.isAbsolute(x.path)) continue;
      const r = await resolveTarget(e.sender, x.path);
      if (r.ok) out.push({ path: r.path, pos: Number.isInteger(x.pos) ? x.pos : undefined, view: ['view', 'edit', 'split'].includes(x.view || '') ? x.view : undefined, icon: lookIcon(x.icon), color: lookColor(x.color) });
    }
    return { ok: true, tabs: out };
  });

  raw('markdown:save-tabs', (e, list) => {
    const p = projectOf(e.sender);
    if (!p || !Array.isArray(list) || list.length > 100) return;
    // A turned-off plugin writes only an empty list: tabs closed on turning off do not come back.
    if (!on() && list.length) return;
    const clean = list.filter((x) => x && isAllowed(e.sender, x.path))
      .map((x) => ({ path: path.resolve(x.path), pos: Number.isInteger(x.pos) && x.pos >= 0 ? x.pos : undefined, view: ['view', 'edit', 'split'].includes(x.view) ? x.view : undefined, icon: lookIcon(x.icon), color: lookColor(x.color) }));
    const file = tabsFile(c, p);
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(`${file}.tmp`, JSON.stringify({ v: 1, tabs: clean }, null, 2));
      fs.renameSync(`${file}.tmp`, file);
    } catch (err) { c.log(`плагин markdown: вкладки не записаны: ${msg(err)}`); }
  });
}

/** The core part (docs/main-design.md §8.3): main registers it after register. */
const core = {
  cmds: ['markdown:resolve', 'markdown:has', 'markdown:read', 'markdown:save', 'markdown:watch', 'markdown:list', 'markdown:create', 'markdown:pick', 'markdown:image', 'markdown:tabs', 'markdown:save-tabs'],
  /** @param {string} cmd @param {any[]} args @param {{ webContents: Electron.WebContents }} from */
  handle: (cmd, args, from) => {
    const c = cmds.get(cmd);
    if (!c) return { ok: false, error: `нет команды ${cmd}` };
    const e = { sender: from.webContents };
    if (c.raw) return c.fn(e, ...args);
    return (async () => {
      if (!on() && !c.offOk) return OFF;
      try { return await c.fn(e, ...args); } catch (err) { return { ok: false, error: msg(err) }; }
    })();
  },
};

module.exports = { register, core };
