// @ts-check
// The built-in "Browser" plugin, main-process part. A site tab is a webview tag in the project window (the page is window.js next to this file).
// Guest protection (the site page inside the webview) is as in Orca (ref\orca-out\main\index.js, will-attach-webview): everything the
// window page sent is overwritten here; the guest has its own preload (guest-preload.cjs), and the site has no window.kermach bridge.
// The login store (cookie, localStorage) is separate for each project: the persistent partition persist:browser-<project id>.
// A project marked "Shared login with other projects" (t1995, shared.js) uses the shared store persist:browser-shared.
// A link in a new window (target=_blank, window.open) becomes a new site tab in the same window, as in Orca (openLinkInOrcaTab).
// From an "only for me" tab it is also "only for me" (t1975).
// Site tabs and their addresses are in tabs\<project id>.browser.json, next to the terminal tabs (main\tabs.js).
// A separate file, not entries in tabs\<id>.json: main\terminals.js would start an entry with no live terminal again as a terminal.
// The plugin is built in: there is no plugin.json, the general plugin list (main\plugins.js) does not see it; the window loads window.js itself.
// Downloading a file from a site (t132, t2096): first a "Save?" question in the site tab, the file waits in a temporary folder; after "Save" it goes
// to the user's Downloads folder with no save dialog; a taken name becomes "name (1).extension". The download progress is a line in the site tab.
const { app, BrowserWindow, dialog, nativeImage, screen, session, webContents } = require('electron');
const fs = require('fs');
const path = require('path');
const { fileURLToPath } = require('url');
const pasteFiles = require('../../dist/main/paste-files');
const settings = require('../../dist/main/settings');
const i18n = require('../../dist/main/i18n');
// browser:* calls from the window are accepted only from the main frame of an app page (t153, like the other window calls since t112). browser:picked is sent by the guest and has its own check.
// The window's calls are a core part behind plugin:call (docs/main-design.md §8.3; core and switchCore below, which main registers where these channels
// were registered): plugin.call('browser', 'browser:list') and so on; the bridge checks the sender by the old channel name, so a refusal reads as before.
// browser:save was a send: it is an invoke now whose answer the page does not wait for (D-018). The events of the shared pages are plugin:event
// { id: 'browser', event: 'open' | 'views' | 'marks' | 'perms' | 'shared', payload }. The editor's edit-* channels and the guest's browser:picked stay here.
const sender = require('../../dist/main/sender');
const grab = require('./grab');
const { tabKeyOf } = require('./keys');
// The kermach browser command (t381): the channel for the agent in the terminal, and the page console from the moment a page loads.
const cli = require('./cli');
const marks = require('./marks');
const perms = require('./perms');
const shared = require('./shared');

/**
 * @typedef {{ dataDir: string, log: (m: string) => void }} Ctx
 * pos is the place of the tab in the window's shared strip, terminals included (t133); without it the tab comes from a file written before t133 and goes after the terminals.
 * view is the tab view (t207): 'mobile', 'tablet' or a custom size 'c:<id>' (t1146); no field means "Desktop", as before t207.
 * @typedef {{ id: string, url: string, title: string, pos?: number, view?: string, agent?: true, human?: true, site?: string, any?: true, byAgent?: true }} BrowserTab
 * @typedef {{ width: number, height: number }} ViewSize
 * @typedef {{ id: string, name: string, width: number, height: number }} CustomView
 * @typedef {{ mobile: ViewSize, tablet: ViewSize, custom: CustomView[] }} Views
 * @typedef {{ v: 1, tabs: BrowserTab[] }} BrowserData
 * @typedef {(wc: import('electron').WebContents) => ({ id: string, name: string } | null)} ProjectOf
 */

const PRELOAD = path.join(__dirname, 'guest-preload.cjs');
/** How many site tabs are kept per project, and the field lengths: the window page writes the file, so we trust it no more than needed. */
const LIMIT = { tabs: 50, url: 4096, title: 300, pos: 999 };
/** A site may open new tabs at most 4 per 2 s, like Orca's budget (tryConsumePageInitiatedTab): a window.open loop cannot flood the window. */
const BUDGET = { count: 4, ms: 2000 };

/** @type {Ctx | null} */
let ctx = null;
/** @type {ProjectOf} */
let projectOf = () => null;
/**
 * The commands of the core part, by the old channel name: fn gets an event-like { sender } (the caller's page) and the arguments, as the handlers did.
 * registerSwitch sets three of them, register the rest. @type {Map<string, (e: { sender: Electron.WebContents }, ...a: any[]) => any>}
 */
const cmds = new Map();
/** The bridge's test for a page of the shared preload (main\plugin-bridge.js sharedPage), given when main registers the core part (attach). */
let sharedPage = (/** @type {Electron.WebContents} */ _wc) => false;
/** An event of the browser for a page of the shared preload (docs/main-design.md §8.3). @param {string} event @param {unknown} payload */
const eventOf = (event, payload) => ({ id: 'browser', event, payload });
/** Send it through the adapter's typed emit (main/ipc/adapter.ts, §1.4). @param {Electron.WebContents} wc @param {string} event @param {unknown} payload */
const tell = (wc, event, payload) => require('../../dist/main/ipc/adapter').emit(wc, 'plugin:event', eventOf(event, payload));
/** Files already read: project id to site tabs. @type {Map<string, BrowserData>} */
const cache = new Map();
/** Empty site tabs (no address) in open windows: window webContents id to how many (t196). They are not written to the file,
 *  but the "Are you sure?" question when the Browser is turned off counts them too. The window sends the number with every browser:save. @type {Map<number, number>} */
const blanks = new Map();
/** Sessions where permissions are already denied. @type {Set<string>} */
const guarded = new Set();
/** When a guest opened new tabs: guest id to times. @type {Map<number, number[]>} */
const opened = new Map();
/**
 * Element picking (t39) that waits for a click: guest id to the window that turned it on, and the answer to it.
 * A description from a guest is accepted only if the guest is here and in the same window: a page cannot start picking itself or reach another window.
 * @type {Map<number, { host: number, done: (r: { text?: string, cancelled?: true, error?: string }) => void }>}
 */
const picking = new Map();
/** A tab choice by Ctrl+Tab, started inside a site page (t131), is in progress: Ctrl is still held. There is one keyboard, so one flag for all guests. */
let walking = false;
/** Paths of downloads still in progress (lower case): the file is not on disk yet, and two downloads with one name must not get the same path. */
const reserved = new Set();
/** The download progress line goes at most once a second. */
const PROGRESS_MS = 1000;
/** The screenshot editor window (t201): its own page and its own preload with three calls. */
const EDITOR = path.join(__dirname, 'editor.html');
const EDITOR_PRELOAD = path.join(__dirname, 'editor-preload.cjs');
/** Height of the editor window's tool bar (editor.html, #bar): the window is taller than the screenshot by this much. */
const EDITOR_BAR = 48;
/**
 * Open editor windows: editor webContents id to the screenshot and the answer to browser:shot. One editor window per project window (host).
 * The raw screenshot lives only here, in memory: one finished PNG is written to disk after "Send".
 * @type {Map<number, { host: number, win: import('electron').BrowserWindow, image: string, width: number, height: number, scale: number, done: (png: Buffer | null) => void }>}
 */
const editing = new Map();

/**
 * Site tab views (t207): page sizes in screen dots, as in the Chrome developer panel. Changed in Settings, Plugins, Browser,
 * and stored in browser.json in the data folder: the plugin's own file, because the shared settings.json (main\settings.js) drops foreign fields.
 * @type {Views}
 */
const VIEWS = { mobile: { width: 390, height: 844 }, tablet: { width: 820, height: 1180 }, custom: [] };
/** Limits of a view size (t1146, the user's word): below 200 and above 4000 are not saved. */
const VIEW_MIN = 200;
const VIEW_MAX = 4000;
/** Custom sizes (t1146): no more than 8 in all together with Mobile and Tablet. A name is at most 40 characters. */
const CUSTOM_MAX = 6;
const NAME_MAX = 40;
/** The "custom size" tab view: 'c:' and the size id. */
const CUSTOM_RE = /^c:([0-9a-z]{1,16})$/i;
/**
 * The userAgent of a view: mobile is an iPhone, as in Orca (IOr in ref\orca-out\main\index.js), tablet is an iPad. The Chrome version is our own (CriOS).
 * "Desktop" uses the Electron userAgent unchanged.
 */
const UA = {
  mobile: (/** @type {string} */ v) => `Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/${v}.0.0.0 Mobile/15E148 Safari/604.1`,
  tablet: (/** @type {string} */ v) => `Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/${v}.0.0.0 Mobile/15E148 Safari/604.1`,
};
/** View sizes read from browser.json. @type {Views | null} */
let views = null;

/** The size of one view: whole numbers within the limits, otherwise the previous value. @param {any} raw @param {ViewSize} base @returns {ViewSize} */
function cleanSize(raw, base) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const one = (/** @type {any} */ v, /** @type {number} */ d) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= VIEW_MIN && n <= VIEW_MAX ? n : d; };
  return { width: one(r.width, base.width), height: one(r.height, base.height) };
}

/**
 * Custom sizes (t1146): the id is Latin letters and digits, without repeats; an empty name or a wrong number keeps the previous value of the same id,
 * and a new id with a wrong size does not get into the list. More than CUSTOM_MAX: the extras are dropped. Not an array: the previous list stays.
 * @param {any} raw @param {CustomView[]} base @returns {CustomView[]}
 */
function cleanCustom(raw, base) {
  if (!Array.isArray(raw)) return base;
  /** @type {CustomView[]} */
  const out = [];
  const seen = new Set();
  for (const r of raw) {
    if (out.length >= CUSTOM_MAX) break;
    if (!r || typeof r.id !== 'string' || !/^[0-9a-z]{1,16}$/i.test(r.id) || seen.has(r.id)) continue;
    const was = base.find((x) => x.id === r.id);
    const name = typeof r.name === 'string' ? r.name.trim().slice(0, NAME_MAX) : '';
    const size = cleanSize(r, was || { width: 0, height: 0 });
    if (!size.width || !size.height || !(name || was)) continue;
    seen.add(r.id);
    out.push({ id: r.id, name: name || /** @type {CustomView} */ (was).name, width: size.width, height: size.height });
  }
  return out;
}

/** @param {any} raw @param {Views} base @returns {Views} */
const cleanViews = (raw, base) => ({ mobile: cleanSize(raw && raw.mobile, base.mobile), tablet: cleanSize(raw && raw.tablet, base.tablet),
  custom: cleanCustom(raw && raw.custom, base.custom) });

/** The size of a tab view: 'mobile', 'tablet' or a custom 'c:<id>'; null if there is none. @param {unknown} kind @returns {ViewSize | null} */
function sizeOf(kind) {
  const v = getViews();
  if (kind === 'mobile' || kind === 'tablet') return v[kind];
  const m = typeof kind === 'string' ? CUSTOM_RE.exec(kind) : null;
  const c = m ? v.custom.find((x) => x.id === m[1]) : null;
  return c ? { width: c.width, height: c.height } : null;
}

/** The view sizes. No file means defaults; a corrupt file means defaults and a journal line. @returns {Views} */
function getViews() {
  if (views) return views;
  const c = /** @type {Ctx} */ (ctx);
  const file = path.join(c.dataDir, 'browser.json');
  views = cleanViews(null, VIEWS);
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    views = cleanViews(raw && raw.views, VIEWS);
  } catch (e) {
    if (/** @type {any} */ (e).code !== 'ENOENT') c.log(`браузер: ${file} не прочитан (${e}), размеры видов — по умолчанию`);
  }
  return views;
}

/**
 * New view sizes: written through a temporary file and broadcast to all windows, so tabs in that view resize at once.
 * custom in patch (t1146) is the whole list of custom sizes; longer than CUSTOM_MAX is refused as a whole, not cut.
 * @param {any} patch
 */
function setViews(patch) {
  const c = /** @type {Ctx} */ (ctx);
  const had = getViews();
  const p = patch && typeof patch === 'object' ? patch : {};
  if (Array.isArray(p.custom) && p.custom.length > CUSTOM_MAX) {
    c.log(`браузер: свои размеры не приняты — ${p.custom.length}, можно не больше ${CUSTOM_MAX}`);
    return had;
  }
  const next = cleanViews({ mobile: { ...had.mobile, ...(p.mobile || {}) }, tablet: { ...had.tablet, ...(p.tablet || {}) }, custom: p.custom }, had);
  if (JSON.stringify(next) === JSON.stringify(had)) return had;
  views = next;
  const file = path.join(c.dataDir, 'browser.json');
  try {
    fs.writeFileSync(file + '.tmp', JSON.stringify({ v: 1, views }, null, 2));
    fs.renameSync(file + '.tmp', file);
  } catch (e) { c.log(`браузер: размеры видов не записаны в ${file}: ${e}`); }
  c.log(`браузер: вид «Мобильный» ${views.mobile.width}×${views.mobile.height}, «Планшет» ${views.tablet.width}×${views.tablet.height}`
    + `, свои: ${views.custom.map((x) => `«${x.name}» ${x.width}×${x.height}`).join(', ') || 'нет'}`);
  // The pages of the shared preload get plugin:event; the other windows (the plugins' own windows, the editor) get browser:views as before.
  for (const w of webContents.getAllWebContents()) {
    if (w.isDestroyed() || w.getType() !== 'window') continue;
    if (sharedPage(w)) tell(w, 'views', views);
    else w.send('browser:views', views);
  }
  return views;
}

/**
 * The guest view (t207): the page size is set by the tag itself (window.js); here are the userAgent and the mobile screen emulation (screen.width, meta viewport).
 * The userAgent takes effect from the next load: if it changed, the answer says changed and the window page reloads the guest.
 * A custom size (t1146) is for checking layout breakpoints by width: a desktop userAgent and a screen of that size.
 * The emulation is as for Mobile: the page screen (screen.width) has the same size. The width of the page itself comes from the tab size in the window;
 * at a screen scale other than 100 % it is fractional and can differ from the set width by less than 1 px (measurement t1146: 1280.6 at 110 %).
 * @param {import('electron').WebContents} g @param {string} kind 'desktop', 'mobile', 'tablet' or 'c:<id>'
 * @param {ViewSize | null} size
 */
function applyView(g, kind, size) {
  const base = app.userAgentFallback;
  const ua = kind === 'mobile' || kind === 'tablet' ? UA[kind]((base.match(/Chrome\/(\d+)/) || [])[1] || '134') : base;
  const changed = (g.getUserAgent() || base) !== ua;
  if (changed) g.setUserAgent(ua);
  if (!size) g.disableDeviceEmulation();
  else {
    const screenPosition = kind === 'mobile' || kind === 'tablet' ? 'mobile' : 'desktop';
    g.enableDeviceEmulation({ screenPosition, screenSize: size, viewPosition: { x: 0, y: 0 }, deviceScaleFactor: 0, viewSize: size, scale: 1 });
  }
  return changed;
}

/** The project's persistent site store; the shared one if "Shared login" (t1995) is marked. Computed on every call, because the mark changes on the fly. @param {string} id project id */
const partitionOf = (id) => shared.partitionOf(id);
/** The store of "only for me" tabs (t885): separate from the normal one; its cookies and logins are not available to the agent. @param {string} id */
const humanPartitionOf = (id) => shared.humanPartitionOf(id);

/** An address we let into a tab: http and https only. @param {unknown} u */
function webUrl(u) {
  if (typeof u !== 'string' || u.length > LIMIT.url) return '';
  try { const x = new URL(u); return x.protocol === 'http:' || x.protocol === 'https:' ? x.href : ''; } catch { return ''; }
}

/** @param {string} id */
const fileOf = (id) => path.join(/** @type {Ctx} */ (ctx).dataDir, 'tabs', `${id}.browser.json`);

/** Entries in one shape; foreign and extra data are dropped. @param {unknown} list @returns {BrowserTab[]} */
function clean(list) {
  if (!Array.isArray(list)) return [];
  /** @type {BrowserTab[]} */
  const out = [];
  const seen = new Set();
  for (const t of list) {
    if (out.length >= LIMIT.tabs) break;
    if (!t || typeof t.id !== 'string' || !/^b:[0-9a-z-]{1,64}$/i.test(t.id) || seen.has(t.id)) continue;
    const url = webUrl(t.url);
    if (!url) continue;
    seen.add(t.id);
    /** @type {BrowserTab} */
    const x = { id: t.id, url, title: typeof t.title === 'string' ? t.title.slice(0, LIMIT.title) : '' };
    if (Number.isInteger(t.pos) && t.pos >= 0 && t.pos <= LIMIT.pos) x.pos = t.pos;
    // A custom size (t1146) counts only while it is in the list; if it was deleted, the tab goes back to Desktop.
    if (t.view === 'mobile' || t.view === 'tablet' || (typeof t.view === 'string' && CUSTOM_RE.test(t.view) && sizeOf(t.view))) x.view = t.view;
    // The "For the agent" mark (t382): the user gave the tab to the agent, and it stays given after the window restarts.
    // "Only for me" (t885): the tab uses its own store; it is not given to the agent, and the "For the agent" mark is removed from it.
    if (t.human === true) x.human = true;
    if (t.agent === true && !x.human) x.agent = true;
    // The site the mark is bound to, and "All sites" (user decision 09.10): without "All sites" the agent acts only on this site.
    if (x.agent && typeof t.site === 'string' && /^[0-9a-z.:\[\]-]{1,253}$/i.test(t.site)) x.site = t.site.toLowerCase();
    if (x.agent && t.any === true) x.any = true;
    // The agent opened the tab (t1954, kermach browser open): after the window restarts it can still close it. Only on a tab given to the agent.
    if (x.agent && t.byAgent === true) x.byAgent = true;
    out.push(x);
  }
  return out;
}

/** The project's site tabs. As in main\tabs.js: no file means empty, a corrupt file is moved aside. @param {string} id */
function load(id) {
  const had = cache.get(id);
  if (had) return had;
  const c = /** @type {Ctx} */ (ctx);
  const file = fileOf(id);
  /** @type {BrowserData} */
  let data = { v: 1, tabs: [] };
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!raw || raw.v !== 1 || !Array.isArray(raw.tabs)) throw new SyntaxError('не тот формат');
    data = { v: 1, tabs: clean(raw.tabs) };
  } catch (e) {
    if (e instanceof SyntaxError) {
      const aside = `${file}.broken-${Date.now()}`;
      try { fs.renameSync(file, aside); } catch {}
      c.log(`${path.basename(file)} не читается (${e.message}) — отложил в ${aside}, вкладки сайта начинаю заново`);
    } else if (/** @type {any} */ (e).code !== 'ENOENT') c.log(`${file} не прочитан: ${e}`);
  }
  cache.set(id, data);
  return data;
}

/** Writes everything through a temporary file, as main\tabs.js does. @param {string} id */
function save(id) {
  const c = /** @type {Ctx} */ (ctx);
  const file = fileOf(id);
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    // The temporary file name has a random part (t2096, alongside the Antigravity review): a known .tmp name could be substituted.
    const tmp = `${file}.${process.pid}-${require('crypto').randomBytes(6).toString('hex')}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(cache.get(id), null, 2), { flag: 'wx' });
    fs.renameSync(tmp, file);
  } catch (e) { c.log(`вкладки сайта не сохранены в ${file}: ${e}`); }
}

/** Sites in the project store get no permissions: camera, microphone, notifications, clipboard, external programs. @param {string} part */
function guardSession(part) {
  if (guarded.has(part)) return;
  guarded.add(part);
  const s = session.fromPartition(part);
  // The journal line matches the general handler of t111 (main\main.js); this handler replaces it for the site store (t148).
  s.setPermissionRequestHandler((wc, perm, cb) => {
    if (ctx) ctx.log(`разрешение запрещено (${perm}, ${wc.getType()} ${wc.id}): ${String(wc.getURL()).slice(0, 300)}`);
    cb(false);
  });
  s.setPermissionCheckHandler(() => false);
  s.on('will-download', (_e, item, wc) => download(item, wc));
}

/**
 * A file name from the site made valid for Windows, as j_n in Orca does: the last path segment; the characters <>:"|?* and control characters become "_";
 * trailing dots and spaces are removed; an empty name becomes download; a reserved name (CON, NUL, COM1..., including CON.txt) gets "_" in front.
 * @param {string} name
 */
function safeName(name) {
  let n = String(name || '').split(/[\\/]/).pop() || '';
  n = n.replace(/[<>:"|?*\x00-\x1f]/g, '_').replace(/[. ]+$/, '');
  if (!n) n = 'download';
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(n.split('.')[0])) n = `_${n}`;
  return n;
}

/** A free path in the folder: the name, otherwise "name (1).extension" and on, up to 1000 tries, as in Orca. '' if none is found. @param {string} dir @param {string} name */
function freePath(dir, name) {
  const ext = path.extname(name);
  const stem = name.slice(0, name.length - ext.length);
  for (let i = 0; i < 1000; i++) {
    const p = path.join(dir, i ? `${stem} (${i})${ext}` : name);
    if (!reserved.has(p.toLowerCase()) && !fs.existsSync(p)) return p;
  }
  return '';
}

/** How long to wait for the person's answer to the download question; after that the download is cancelled. */
const ASK_MS = 5 * 60 * 1000;
/**
 * Downloads that wait for the person's answer or are already allowed and running (t2096): id to the download, temporary folder, guest and deadline.
 * @typedef {{ item: import('electron').DownloadItem, dir: string, name: string, wc: import('electron').WebContents, yes: boolean, timer: NodeJS.Timeout | null, done?: boolean, finish?: () => void, drop?: () => void }} Asked
 * @type {Map<string, Asked>}
 */
const asking = new Map();

/**
 * A download from a site (t132, t2096). Electron wants a path at once, in the same call, otherwise it opens a save dialog. So the file is downloaded
 * into a temporary folder with a random name (fs.mkdtemp) and paused at once. The site tab shows a "Save?" question with buttons (window.js).
 * "Save": the download continues and the finished file moves to Downloads under a free name. "Do not save", 5 minutes without an answer,
 * or a closed tab: the download is cancelled and the temporary folder removed. The answer is accepted only from the window that holds this tab (browser:download-answer).
 * Before (t132, as in Orca) the file silently went to Downloads: a site could drop a .chm there, an agent could print the path, a person could click it (Antigravity review, S6).
 * @param {import('electron').DownloadItem} item @param {import('electron').WebContents} wc the guest that started the download
 */
function download(item, wc) {
  const c = /** @type {Ctx} */ (ctx);
  /** @param {{ state: string, name: string, id?: string, received?: number, total?: number, from?: string }} m */
  const tell = (m) => { if (wc && !wc.isDestroyed()) wc.send('browser:download', m); };
  const name = safeName(item.getFilename());
  let dir = '';
  // Another program (an antivirus) can hold the file for a moment: the removal is retried, and a folder that stayed is named in the log.
  const drop = () => {
    if (!dir) return;
    const gone = dir;
    fs.rm(gone, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }, (e) => {
      if (e) c.log(`браузер: временная папка загрузки не удалена (${e.code}): ${gone}`);
    });
  };
  try {
    dir = fs.mkdtempSync(path.join(app.getPath('temp'), 'kermach-dl-'));
    item.setSavePath(path.join(dir, name));
  } catch (e) {
    c.log(`браузер: загрузка отменена — путь не задан: ${e}`);
    drop();
    dir = '';
  }
  if (!dir || !wc || wc.isDestroyed() || !wc.hostWebContents) {
    item.cancel();
    drop();
    tell({ state: 'failed', name });
    return;
  }
  item.pause();
  const id = require('crypto').randomBytes(9).toString('hex');
  /** @type {Asked} */
  const rec = { item, dir, name, wc, yes: false, timer: null };
  asking.set(id, rec);
  let from = '';
  try { from = new URL(item.getURL()).host; } catch {}
  c.log(`браузер: сайт начал загрузку ${String(item.getURL()).slice(0, 200)} — ${name}, жду ответа человека`);
  tell({ state: 'ask', id, name, total: item.getTotalBytes(), from: from.slice(0, 200) });
  rec.timer = setTimeout(() => answer(id, false, 'нет ответа 5 минут'), ASK_MS);
  wc.once('destroyed', () => { if (asking.has(id) && !rec.yes) answer(id, false, 'вкладка закрыта'); });
  let last = Date.now();
  let got = 0;
  let broken = false;
  let ended = false;
  item.on('updated', (_e, state) => {
    if (!rec.yes) return;
    // The connection broke and Chromium will not resume by itself (it has already made its own retries): done does not arrive for such a download.
    // Cancelling removes the partial file and ends the download (done with cancelled); the line tells about the failure.
    if (state === 'interrupted') {
      if (broken) return;
      broken = true;
      c.log(`браузер: загрузка прервалась: ${name}`);
      tell({ state: 'interrupted', name });
      // Not from inside the event: Chromium walks the observers of the item and reports it when they are walked again
      // (#363). By then the download may have ended: its item is not to be called then.
      setImmediate(() => { if (!ended) item.cancel(); });
      return;
    }
    const n = item.getReceivedBytes();
    if (Date.now() - last < PROGRESS_MS || n === got) return;
    last = Date.now();
    got = n;
    tell({ state: 'progress', name, received: n, total: item.getTotalBytes() });
  });
  // Chromium finishes a small file even while paused (probe t2096): then it waits for the answer in the temporary folder and goes to Downloads only after "Save".
  rec.finish = () => {
    let file = '';
    try {
      file = freePath(app.getPath('downloads'), name);
      if (file) moveFile(path.join(dir, name), file, item.getURL());
    } catch (e) {
      c.log(`браузер: загруженный файл не перенесён в «Загрузки»: ${e}`);
      file = '';
    }
    drop();
    if (!file) { tell({ state: 'failed', name }); return; }
    c.log(`браузер: загрузка ${String(item.getURL()).slice(0, 200)} → ${file}`);
    tell({ state: 'completed', name: path.basename(file) });
  };
  rec.drop = drop;
  item.once('done', (_e, state) => {
    ended = true;
    if (state === 'completed') {
      rec.done = true;
      if (!rec.yes) return;
      asking.delete(id);
      if (rec.timer) clearTimeout(rec.timer);
      rec.finish();
      return;
    }
    asking.delete(id);
    if (rec.timer) clearTimeout(rec.timer);
    drop();
    if (broken) return;
    if (rec.yes) c.log(`браузер: загрузка не закончилась (${state}): ${name}`);
    tell({ state, name });
  });
}

/**
 * The finished file moves from the temporary folder to Downloads. On another drive it is copied. Chromium sets the "from the internet" mark itself (the Zone.Identifier stream,
 * probe t2096); a copy between drives may lose it, and then the mark is written again so that Windows asks before launching.
 * @param {string} from @param {string} to @param {string} url
 */
function moveFile(from, to, url) {
  try { fs.renameSync(from, to); } catch (e) {
    if (/** @type {any} */ (e).code !== 'EXDEV') throw e;
    fs.copyFileSync(from, to, fs.constants.COPYFILE_EXCL);
  }
  if (process.platform !== 'win32') return;
  let has = false;
  try { has = /ZoneId\s*=\s*[34]/i.test(fs.readFileSync(`${to}:Zone.Identifier`, 'utf8')); } catch {}
  if (has) return;
  let host = '';
  try { const u = new URL(url); host = /^https?:$/.test(u.protocol) ? u.href.slice(0, 2000) : ''; } catch {}
  try { fs.writeFileSync(`${to}:Zone.Identifier`, `[ZoneTransfer]\r\nZoneId=3\r\n${host ? `HostUrl=${host}\r\n` : ''}`); } catch (e) {
    /** @type {Ctx} */ (ctx).log(`браузер: метка «из интернета» не записана: ${to} — ${e}`);
  }
}

/**
 * The answer to the download question (t2096). yes means continue and save to Downloads, otherwise cancel. A repeated answer returns false.
 * @param {string} id @param {boolean} yes @param {string} why for the journal
 */
function answer(id, yes, why) {
  const rec = asking.get(id);
  if (!rec || rec.yes) return false;
  if (rec.timer) { clearTimeout(rec.timer); rec.timer = null; }
  const c = /** @type {Ctx} */ (ctx);
  if (yes) {
    rec.yes = true;
    c.log(`браузер: загрузку ${rec.name} разрешил человек`);
    if (rec.wc && !rec.wc.isDestroyed()) rec.wc.send('browser:download', { state: 'start', name: rec.name, received: 0, total: rec.item.getTotalBytes() });
    if (rec.done && rec.finish) { asking.delete(id); rec.finish(); } else rec.item.resume();
    return true;
  }
  asking.delete(id);
  c.log(`браузер: загрузка ${rec.name} отменена — ${why}`);
  if (!rec.done) { rec.item.cancel(); return true; }
  // The file is already fully downloaded into the temporary folder: it is deleted and the tab line says the download was cancelled.
  if (rec.drop) rec.drop();
  if (rec.wc && !rec.wc.isDestroyed()) rec.wc.send('browser:download', { state: 'cancelled', name: rec.name });
  return true;
}

/** Ids of projects that have a site tabs file. */
function savedIds() {
  const c = /** @type {Ctx} */ (ctx);
  try {
    return fs.readdirSync(path.join(c.dataDir, 'tabs')).filter((n) => n.endsWith('.browser.json')).map((n) => n.slice(0, -'.browser.json'.length));
  } catch { return []; }
}

/** How many site tabs in all projects: those with an address come from the files (a closed window keeps them there until the next opening),
 *  empty ones from the numbers sent by open windows (t196). */
const countTabs = () => savedIds().reduce((n, id) => n + load(id).tabs.length, 0) + [...blanks.values()].reduce((n, k) => n + k, 0);

/** The word "tab" with a number: 1 tab, 2-4 tabs, 5 tabs (stale: no function follows; kept because the typed tag cannot be dropped). @param {number} n */

/**
 * The "Browser" switch (t188). Turning it off with site tabs open asks a question, like "Stop everything" (t147): a main-process dialog.
 * "Yes": the setting is written first (after that browser:save from windows is ignored), then the site tabs of all projects are erased from the files.
 * Site logins (the persist:browser-* store) are not touched. Answer: { ok: true } turned off; { ok: false } refused; { error }.
 * The handler is registered by both Projects and the project window: settings open from Projects, while checks start windows separately.
 * @param {Ctx} c
 */
function registerSwitch(c) {
  if (switchReady) return;
  switchReady = true;
  if (!ctx) ctx = c;
  cmds.set('browser:disable', async (/** @type {{ sender: Electron.WebContents }} */ e) => {
    if (!settings.pluginOn('browser')) return { ok: true };
    const n = countTabs();
    if (n > 0) {
      const opts = {
        type: /** @type {const} */ ('warning'),
        title: 'Kermach',
        message: i18n.t('browser.off.ask', 'Are you sure?'),
        detail: i18n.n('browser.off.detail', n, ['{n} website tab will close in all windows. It can’t be brought back after “Browser” is turned on again.\nWebsite logins will be kept.', '{n} website tabs will close in all windows. They can’t be brought back after “Browser” is turned on again.\nWebsite logins will be kept.', '{n} website tabs will close in all windows. They can’t be brought back after “Browser” is turned on again.\nWebsite logins will be kept.']),
        buttons: [i18n.t('browser.off.yes', 'Turn off “Browser”'), i18n.t('common.cancel', 'Cancel')],
        defaultId: 1,
        cancelId: 1,
        noLink: true,
      };
      const win = BrowserWindow.fromWebContents(e.sender);
      const { response } = win && !win.isDestroyed() ? await dialog.showMessageBox(win, opts) : await dialog.showMessageBox(opts);
      if (response !== 0) { c.log(`браузер: выключение отменено (вкладок сайта ${n})`); return { ok: false }; }
    }
    settings.set({ plugins: { browser: false } });
    for (const id of savedIds()) { cache.set(id, { v: 1, tabs: [] }); save(id); }
    blanks.clear();
    c.log(`браузер: выключен, закрыто вкладок сайта ${n}`);
    return { ok: true };
  });
  // The sizes of the Mobile and Tablet views (t207): the Settings window also opens from Projects, so this is here and not in register.
  cmds.set('browser:views', () => getViews());
  cmds.set('browser:views-set', (/** @type {unknown} */ _e, /** @type {any} */ patch) => setViews(patch));
}

let switchReady = false;
let ready = false;

/** Handlers, once per process. @param {Ctx} c @param {ProjectOf} of the window's project by its webContents */
function register(c, of) {
  if (ready) return;
  ready = true;
  ctx = c;
  projectOf = of;
  registerSwitch(c);
  /** A command of the core part: the bridge has checked the frame by the name ch. @param {string} ch @param {(e: { sender: Electron.WebContents }, ...a: any[]) => any} fn */
  const cmd = (ch, fn) => { cmds.set(ch, fn); };
  cli.start(c, of);
  marks.init(c);
  // Project bookmarks (t881, marks.js): the project window reads them; only it writes the whole list, and after a write the list goes to all windows of that project.
  // With folders (t1959) the window receives and sends { marks, folders } whole; marks.set also accepts the old shape, a plain list of bookmarks.
  // The broadcast comes from marks.set (t1960): the agent also changes bookmarks with kermach browser marks add | edit | move, and then all windows get them,
  // otherwise a window would keep the old list and its next write would erase the agent's bookmark.
  marks.onChange((pid, out, from) => {
    for (const win of BrowserWindow.getAllWindows()) {
      if (win.isDestroyed()) continue;
      const wc = win.webContents;
      if (wc.isDestroyed() || wc === from) continue;
      const q = projectOf(wc);
      if (q && q.id === pid) tell(wc, 'marks', out);
    }
  });
  cmd('browser:marks', (e) => {
    const p = projectOf(e.sender);
    return p ? marks.state(p.id) : { error: 'окно без проекта' };
  });
  cmd('browser:marks-set', (e, list) => {
    const p = projectOf(e.sender);
    if (!p) return { error: 'окно без проекта' };
    return marks.set(p.id, list, e.sender);
  });
  // Agent permissions per project (t1953, perms.js): only the project window reads and changes them (the "⋯" menu on the tab panel);
  // after a write they go to all windows of that project, so a menu in another window does not show stale values.
  perms.init(c);
  cmd('browser:perms', (e) => {
    const p = projectOf(e.sender);
    return p ? perms.get(p.id) : { error: 'окно без проекта' };
  });
  cmd('browser:perms-set', (e, patch) => {
    const p = projectOf(e.sender);
    if (!p) return { error: 'окно без проекта' };
    const out = perms.set(p.id, patch);
    for (const win of BrowserWindow.getAllWindows()) {
      if (win.isDestroyed()) continue;
      const wc = win.webContents;
      if (wc.isDestroyed() || wc === e.sender) continue;
      const q = projectOf(wc);
      if (q && q.id === p.id) tell(wc, 'perms', out);
    }
    return out;
  });
  // Shared login with other projects (t1995, shared.js): only the project window reads and changes it (the "⋯" menu). The kermach browser command has no access.
  // When turned on, first a one-time copy of the project's own cookies into the shared store (normal to normal, "only for me" to "only for me"),
  // then the mark. The answer is the new store; other windows of the project get it by broadcast and recreate their site tab tags.
  shared.init(c);
  /** Projects where a copy is running now: a repeated click waits for the end instead of starting a second one. @type {Set<string>} */
  const switching = new Set();
  const sharedState = (/** @type {string} */ id) => ({ on: shared.on(id), partition: partitionOf(id) });
  cmd('browser:shared', (e) => {
    const p = projectOf(e.sender);
    return p ? sharedState(p.id) : { error: 'окно без проекта' };
  });
  cmd('browser:shared-set', async (e, want) => {
    const p = projectOf(e.sender);
    if (!p) return { error: 'окно без проекта' };
    if (typeof want !== 'boolean') return { error: 'не то значение' };
    if (switching.has(p.id)) return { error: 'перенос входов ещё идёт' };
    if (want === shared.on(p.id)) return sharedState(p.id);
    switching.add(p.id);
    /** @type {any} */
    let moved = null;
    try {
      if (want) {
        const own = shared.ownOf(p.id);
        const a = await shared.carry(session.fromPartition(own.part), session.fromPartition(shared.SHARED));
        const h = await shared.carry(session.fromPartition(own.human), session.fromPartition(shared.SHARED_HUMAN));
        moved = { cookies: a.cookies + h.cookies, sites: a.sites + h.sites, skipped: a.skipped + h.skipped, failed: a.failed + h.failed };
        c.log(`браузер: входы проекта ${p.id} перенесены в общее хранилище — куки ${a.cookies}, сайтов ${a.sites}; «только для меня» — куки ${h.cookies}, сайтов ${h.sites}; `
          + `пропущено сайтов, которые в общем уже есть: ${moved.skipped}${moved.failed ? `; не перенесено куки: ${moved.failed}` : ''}`);
      }
    } catch (err) {
      c.log(`браузер: перенос входов проекта ${p.id} в общее хранилище оборвался: ${err}`);
    } finally { switching.delete(p.id); }
    shared.set(p.id, want);
    const out = sharedState(p.id);
    for (const win of BrowserWindow.getAllWindows()) {
      if (win.isDestroyed()) continue;
      const wc = win.webContents;
      if (wc.isDestroyed() || wc === e.sender) continue;
      const q = projectOf(wc);
      if (q && q.id === p.id) tell(wc, 'shared', out);
    }
    return { ...out, moved };
  });
  cmd('browser:list', (e) => {
    const p = projectOf(e.sender);
    if (!p) return { error: 'окно без проекта' };
    return { partition: partitionOf(p.id), tabs: settings.pluginOn('browser') ? load(p.id).tabs : [] };
  });
  // The page sends the whole list of site tabs in order: after a tab was opened, closed, or a site moved to another address.
  // With the Browser off, the list is not written: windows close the site tabs and the file stays empty.
  // A former send (D-018): an invoke whose answer, undefined, the page does not wait for.
  cmd('browser:save', (e, list, blank) => {
    if (!settings.pluginOn('browser')) return;
    const p = projectOf(e.sender);
    if (!p) return;
    // The window's empty tabs (t196): recorded before comparing with the file, because an empty tab does not change the file. When the window closes, the record goes away.
    const wc = e.sender;
    if (!blanks.has(wc.id)) { const id = wc.id; wc.once('destroyed', () => blanks.delete(id)); }
    blanks.set(wc.id, Number.isInteger(blank) && blank > 0 ? Math.min(blank, LIMIT.tabs) : 0);
    const tabs = clean(list);
    const had = load(p.id);
    if (JSON.stringify(had.tabs) === JSON.stringify(tabs)) return;
    cache.set(p.id, { v: 1, tabs });
    save(p.id);
  });
  // "Screenshot" (t38): the visible part of the page in the tab goes to the editor window (t201), then to a PNG in a temporary folder named by the cleanup rule
  // for clipboard images (main\paste-files.js). The guest captures it itself: a window screenshot does not show the page area (t37).
  // The answer is the same as before the editor window existed: { path }, which the window page pastes into the agent's terminal; a cancel is an { error } with the "cancelled" text.
  cmd('browser:shot', async (e, id) => {
    const g = guestOf(e.sender, id);
    if (!g) return { error: i18n.t('browser.err1', 'site tab not found') };
    for (const w of editing.values()) {
      if (w.host === e.sender.id) { if (!w.win.isDestroyed()) w.win.focus(); return { error: i18n.t('browser.err2', 'the screenshot editor is already open') }; }
    }
    try {
      const img = await g.capturePage();
      if (img.isEmpty()) return { error: i18n.t('browser.err3', 'the page screenshot is empty — the page is not shown yet') };
      const shot = img.getSize();
      const png = await edit(e.sender, img);
      if (!png) { c.log(`браузер: снимок страницы ${shot.width}×${shot.height} — правка отменена`); return { error: 'отменено' }; }
      const file = pasteFiles.newFile();
      await fs.promises.writeFile(file, png);
      const width = png.readUInt32BE(16), height = png.readUInt32BE(20);
      const part = width !== shot.width || height !== shot.height ? ` (область снимка ${shot.width}×${shot.height})` : '';
      c.log(`браузер: снимок страницы ${width}×${height} → ${file}${part}`);
      // The window lives for weeks, so old screenshots and images are cleaned up after every screenshot, as after pasting an image.
      pasteFiles.sweep({ log: c.log });
      return { path: file };
    } catch (err) {
      c.log(`браузер: снимок страницы не сохранён: ${err}`);
      return { error: i18n.t('browser.err4', 'screenshot not saved: {err}', { err }) };
    }
  });
  // The screenshot editor window (t201) takes the screenshot, hands back the finished PNG or cancels. The sender must be a live editor window (editorOf).
  // They are commands of the core part whose sender check is this editorOf, not the bridge's (EDITOR_CMDS below): the editor window's own preload
  // calls plugin:call('browser', 'browser:edit-open') and so on (editor-preload.cjs), and the bridge hands over the IPC event itself.
  cmd('browser:edit-open', (/** @type {any} */ e) => {
    const w = editorOf(e, 'browser:edit-open');
    if (!w) return sender.refused();
    // The scheme of the Themes plugin (t264): editor.js applies its colours as variables; null means the plugin is missing or off, and the window uses its own colours.
    return { image: w.image, width: w.width, height: w.height, scale: w.scale, look: settings.look() };
  });
  cmd('browser:edit-done', (/** @type {any} */ e, bytes) => {
    const w = editorOf(e, 'browser:edit-done');
    if (!w) return sender.refused();
    const png = pngOf(bytes, w.width, w.height);
    if (!png) { c.log('браузер: окно правки прислало не PNG или PNG больше снимка — не принято'); return { error: i18n.t('browser.err5', 'the image could not be read') }; }
    w.done(png);
    return { ok: true };
  });
  // A former send (D-018): an invoke whose answer, undefined, the editor does not wait for.
  cmd('browser:edit-cancel', (/** @type {any} */ e) => {
    const w = editorOf(e, 'browser:edit-cancel');
    if (w) w.done(null);
  });
  // The language dictionary for the editor window (t299), like settings:dict for the app windows. The answer is always set: without it sendSync would hang the window.
  // pluginWin:dict (docs/main-design.md §8.3) replaces browser:edit-dict: the sync channel of the plugins' own windows (main\plugin-windows.js), which
  // stays outside plugin:call because the first paint needs it at once. The editor has only the dictionary there; its check is editorOf, with the line
  // under the old name, as in 1.1.1.
  require('../../dist/main/plugin-windows').add('browser', {
    kind: 'editor',
    owns: (/** @type {Electron.WebContents} */ wc) => editing.has(wc.id),
    check: editorOf,
    names: { dict: 'browser:edit-dict' },
  });
  // The site tab view (t207): the userAgent and the mobile screen emulation of the guest. The answer is the page size in screen dots, the window scale
  // (the tag is in window CSS pixels: dots = pixels × scale) and changed, meaning the userAgent changed and a reload is needed.
  cmd('browser:view', (e, id, kind) => {
    const g = guestOf(e.sender, id);
    if (!g) return { error: i18n.t('browser.err6', 'site tab not found') };
    const size = kind === 'desktop' ? null : sizeOf(kind);
    if (kind !== 'desktop' && !size) return { error: 'нет такого вида' };
    try {
      const changed = applyView(g, kind, size);
      return { kind, size, zoom: e.sender.getZoomFactor(), changed };
    } catch (err) {
      c.log(`браузер: вид ${kind} не применён: ${err}`);
      return { error: i18n.t('browser.err7', 'view not applied: {err}', { err }) };
    }
  });
  // The person's answer to the "Save the file?" question (t2096): only from the app window page that holds the site tab with this download.
  // The guest (the site page) has no such call; an answer from another window or for an unknown id is refused.
  cmd('browser:download-answer', (e, id, yes) => {
    const rec = typeof id === 'string' ? asking.get(id) : undefined;
    if (!rec || rec.wc.isDestroyed() || rec.wc.hostWebContents !== e.sender) return { error: i18n.t('browser.dlNoAsk', 'no such download') };
    return answer(/** @type {string} */ (id), yes === true, 'человек отказался') ? {} : { error: i18n.t('browser.dlNoAsk', 'no such download') };
  });
  // "Pick an element" (t39): on turns the highlight on in the guest and waits for a click; the answer { text } is the description for the agent,
  // { cancelled } means Esc, a second press of the button or a new page; or { error }. on=false turns it off, and a waiting call gets cancelled.
  cmd('browser:pick', (e, id, on) => {
    const g = guestOf(e.sender, id);
    if (!g) return { error: i18n.t('browser.err8', 'site tab not found') };
    const was = picking.get(g.id);
    if (was) { picking.delete(g.id); was.done({ cancelled: true }); }
    if (!on) { g.send('browser:pick-off'); return { cancelled: true }; }
    return new Promise((resolve) => {
      // The guest closed or the main frame moved to another page, so the highlight is gone. An anchor (#) change or inner frames do not count as leaving.
      const stop = () => { const w = picking.get(g.id); if (w && w.done === done) { picking.delete(g.id); done({ cancelled: true }); } };
      /** @param {any} ev */
      const nav = (ev) => { if (ev.isMainFrame && !ev.isSameDocument) stop(); };
      /** @param {{ text?: string, short?: string, selector?: string, rect?: any, cancelled?: true, error?: string }} r */
      const done = (r) => { g.removeListener('destroyed', stop); g.removeListener('did-start-navigation', nav); resolve(r); };
      picking.set(g.id, { host: e.sender.id, done });
      g.on('destroyed', stop);
      g.on('did-start-navigation', nav);
      g.send('browser:pick-arm');
    });
  });
  // The guest entry of §8.3, served by main's IPC adapter (Migration 04 S6); the check that it is the guest waited on is this handler's.
  require('../../dist/main/ipc/adapter').part('plugins')('browser:picked', (e, raw) => {
    const g = e.sender;
    const w = picking.get(g.id);
    if (!w || g.getType() !== 'webview' || !g.hostWebContents || g.hostWebContents.id !== w.host) return;
    picking.delete(g.id);
    if (raw === null) { w.done({ cancelled: true }); return; }
    const d = grab.sanitize(raw);
    if (!d) { c.log('браузер: описание элемента не той формы или больше 64 КБ — не вставлено'); w.done({ error: i18n.t('browser.err9', 'the element description could not be read') }); return; }
    c.log(`браузер: выбран элемент ${d.target.tagName} ${d.target.selector.slice(0, 120)}`);
    // The "screen" line (t166): the Windows scale and resolution of the display where the project window sits. We do not take them from the page:
    // devicePixelRatio grows with Ctrl+plus, and the page's screen.width is in page pixels, not monitor pixels.
    let disp = null;
    try {
      const win = BrowserWindow.fromWebContents(g.hostWebContents);
      if (win && !win.isDestroyed()) {
        const s = screen.getDisplayMatching(win.getBounds());
        disp = grab.monitorOf(s.scaleFactor, s.size);
      }
    } catch { /* no display: the "screen" line has only the page */ }
    // Marks (t1474): the element's place is the "What to change" field next to it; short and selector are the list row and the number on the page.
    w.done({ text: grab.format(d, disp), short: grab.short(d), selector: d.target.selector, rect: d.target.rectViewport });
  });
}

/**
 * The project window: the webview tag, its protection and the site's new windows. Called for every new window.
 * @param {import('electron').BrowserWindow} win @param {{ id: string, name: string }} p
 */
function attach(win, p) {
  const c = /** @type {Ctx} */ (ctx);
  const host = win.webContents;
  host.on('will-attach-webview', (e, prefs, params) => {
    // Stores are computed for every tag, not once per window: "Shared login" (t1995) changes them while the window is open.
    const part = partitionOf(p.id);
    const humanPart = humanPartitionOf(p.id);
    const src = webUrl(params.src);
    const human = params.partition === humanPart;
    if (!src || (params.partition !== part && !human)) {
      e.preventDefault();
      c.log(`браузер: тег не подключён в окне ${p.name} — адрес ${String(params.src).slice(0, 200)}, хранилище ${params.partition}`);
      return;
    }
    guardSession(human ? humanPart : part);
    delete prefs.preloadURL;
    delete /** @type {any} */ (params).preload;
    delete /** @type {any} */ (prefs).additionalArguments;
    prefs.preload = PRELOAD;
    prefs.nodeIntegration = false;
    prefs.nodeIntegrationInSubFrames = false;
    prefs.contextIsolation = true;
    prefs.sandbox = true;
    prefs.webSecurity = true;
    prefs.allowRunningInsecureContent = false;
    prefs.enableBlinkFeatures = '';
    prefs.disableBlinkFeatures = '';
    prefs.partition = human ? humanPart : part;
  });
  host.on('did-attach-webview', (_e, guest) => {
    const gid = guest.id;
    guest.once('destroyed', () => opened.delete(gid));
    // The page console for kermach browser console (t381) is collected from the moment the tag attaches, before the first load.
    // A guest "only for me" (t885): the console is not collected, and agent commands on it are refused (cli.js, humanGuests).
    // Any "only for me" store counts, the project's own or the shared one (t1995): a guest attached before the "Shared login" switch is also closed to the agent.
    const humanGuest = guest.session === session.fromPartition(shared.ownOf(p.id).human) || guest.session === session.fromPartition(shared.SHARED_HUMAN);
    if (humanGuest) cli.markHuman(guest);
    else cli.watch(guest);
    // Tab keys (t131): when focus is inside a page the guest receives the keys and the window does not see them. As in Orca (oDr in ref\orca-out\main\index.js),
    // we catch them here, before the page. They reach the window through the guest preload (sendToHost, then the webview tag, then window.js).
    // Ctrl+Tab and Ctrl+PgUp / PgDn are not swallowed here: after a swallowed press Chromium does not give the guest the key releases until the next press,
    // and releasing Ctrl in that page would then not finish the choice (probe t131). The page does not get them because of the preload (guest-preload.cjs).
    // The Ctrl release (the end of a Ctrl+Tab choice) and Esc with Ctrl held (cancel) always go to the window: the choice may have started in a terminal or in another
    // site tab while focus is already here. With no choice in progress the window ignores them (walkCommit, walkCancel in project-page.js). The page does not receive them
    // only while a choice started in a guest is in progress (walking is shared: the choice passes from guest to guest).
    guest.on('before-input-event', (e, i) => {
      if (i.type === 'keyDown' && i.key === 'Control' && !i.isAutoRepeat) walking = false;
      const kind = tabKeyOf(i, process.platform === 'darwin');
      if (kind) {
        if (kind === 'recent') walking = true;
        if (!i.isAutoRepeat) guest.send('browser:tab-key', kind, !!i.shift);
        return;
      }
      const end = i.type === 'keyUp' && i.key === 'Control' ? 'up' : i.type === 'keyDown' && i.key === 'Escape' && (walking || i.control) ? 'cancel' : '';
      if (!end) return;
      if (walking) e.preventDefault();
      walking = false;
      guest.send('browser:tab-key', end, false);
    });
    // A new site window becomes a new site tab in the same window; an Electron window itself is never opened.
    guest.setWindowOpenHandler(({ url, disposition }) => {
      const u = webUrl(url);
      if (!u) { c.log(`браузер: новое окно не открыто — не http(s): ${String(url).slice(0, 200)}`); return { action: 'deny' }; }
      const now = Date.now();
      const times = (opened.get(gid) || []).filter((t) => now - t < BUDGET.ms);
      if (times.length >= BUDGET.count) {
        c.log(`браузер: новое окно не открыто — сайт открывает больше ${BUDGET.count} за ${BUDGET.ms / 1000} с: ${u.slice(0, 200)}`);
        return { action: 'deny' };
      }
      times.push(now);
      opened.set(gid, times);
      // human (t1975): a window from an "only for me" tab is also "only for me". We take it from the guest's store here, not only in the window:
      // a link with a one-time key (password reset, login by link) must not land in a normal tab that the agent sees.
      // The rest of the inheritance (the agent opened the tab) is decided by the window itself from the parent guest id (window.js, onOpen).
      if (!host.isDestroyed()) tell(host, 'open', { guest: gid, url: u, activate: disposition !== 'background-tab', human: humanGuest });
      return { action: 'deny' };
    });
  });
}

/**
 * The screenshot editor window (t201): modal to the project window, sized to the screenshot in screen dots but no larger than the screen work area;
 * editor.js shrinks a large screenshot for display. The result is the finished PNG after "Send", or null for Cancel, Esc or a closed window.
 * It is shown on ready-to-show: the window does not flash white and does not appear on screen before its page.
 * @param {import('electron').WebContents} host the project window @param {import('electron').NativeImage} img the guest's screenshot
 * @returns {Promise<Buffer | null>}
 */
function edit(host, img) {
  const c = /** @type {Ctx} */ (ctx);
  const parent = BrowserWindow.fromWebContents(host) || undefined;
  const { width, height } = img.getSize();
  let scale = 1;
  let area = { width: 1280, height: 800 };
  try {
    const d = parent ? screen.getDisplayMatching(parent.getBounds()) : screen.getPrimaryDisplay();
    scale = d.scaleFactor;
    area = d.workAreaSize;
  } catch { /* no display: a 1280×800 window */ }
  const w = Math.max(640, Math.min(Math.round(width / scale), area.width - 40));
  const h = Math.max(360, Math.min(Math.round(height / scale) + EDITOR_BAR, area.height - 40));
  return new Promise((resolve) => {
    const win = new BrowserWindow({
      parent, modal: !!parent, show: false, useContentSize: true, width: w, height: h, minWidth: 640, minHeight: 360,
      title: i18n.t('browser.shotTitle', 'Page snapshot — Kermach'), backgroundColor: settings.background(), autoHideMenuBar: true,
      webPreferences: { preload: EDITOR_PRELOAD, contextIsolation: true, sandbox: true, nodeIntegration: false },
    });
    // macOS (t222-B): the window has no menu of its own; there is one menu for the whole app (main\main.js).
    if (process.platform !== 'darwin') win.setMenu(null);
    const id = win.webContents.id;
    let settled = false;
    /** @param {Buffer | null} png */
    const done = (png) => {
      if (settled) return;
      settled = true;
      editing.delete(id);
      resolve(png);
      if (!win.isDestroyed()) win.close();
    };
    editing.set(id, { host: host.id, win, image: img.toDataURL(), width, height, scale, done });
    win.once('ready-to-show', () => { if (!win.isDestroyed()) win.show(); });
    win.on('closed', () => done(null));
    win.loadFile(EDITOR).catch((err) => { c.log(`браузер: окно правки снимка не открылось: ${err}`); done(null); });
  });
}

/**
 * A call from the editor window: a live editor window from the list, its main frame, the address exactly editor.html. Otherwise a line in main.log and null.
 * The general sender.allowed check does not fit here: it lets in only pages from renderer\, while editor.html sits next to the plugin.
 * @param {Electron.IpcMainEvent | Electron.IpcMainInvokeEvent} e @param {string} channel
 */
function editorOf(e, channel) {
  const w = editing.get(e.sender.id);
  const frame = e.senderFrame;
  const url = frame ? String(frame.url) : '';
  let file = '';
  try { file = fileURLToPath(new URL(url)); } catch {}
  if (w && frame && frame === e.sender.mainFrame && file && path.relative(EDITOR, file) === '') return w;
  // The refusal line is as in sender.allowed: per channel and address, at most once a second, so a foreign page cannot flood the journal.
  const key = `${channel} ${url}`;
  const now = Date.now();
  if (ctx && now - (refusedAt.get(key) || 0) >= 1000) {
    refusedAt.set(key, now);
    ctx.log(`вызов ${channel} отклонён (не окно правки снимка, ${e.sender.getType()} ${e.sender.id}): ${url.slice(0, 300)}`);
  }
  return null;
}
/** The time of the last editorOf refusal line per channel and address. @type {Map<string, number>} */
const refusedAt = new Map();

/**
 * A PNG from the editor window is treated as foreign input: the PNG signature, a header size no larger than the screenshot, a readable image whose size matches.
 * @param {unknown} bytes @param {number} maxW @param {number} maxH @returns {Buffer | null}
 */
function pngOf(bytes, maxW, maxH) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 33 || bytes.length > maxW * maxH * 4 + 1048576) return null;
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.length);
  if (!buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) || buf.toString('latin1', 12, 16) !== 'IHDR') return null;
  const width = buf.readUInt32BE(16), height = buf.readUInt32BE(20);
  if (width < 1 || height < 1 || width > maxW || height > maxH) return null;
  const im = nativeImage.createFromBuffer(buf);
  const s = im.getSize();
  return !im.isEmpty() && s.width === width && s.height === height ? buf : null;
}

/**
 * The site tab guest by its id, only if it is in the window the call came from (for the t38 screenshot and the t39 element pick).
 * The page takes the id from the tag: webview.getWebContentsId().
 * @param {import('electron').WebContents} sender the project window @param {number} id the guest id
 */
function guestOf(sender, id) {
  const g = webContents.fromId(Number(id));
  return g && !g.isDestroyed() && g.getType() === 'webview' && g.hostWebContents && g.hostWebContents.id === sender.id ? g : null;
}

/** The commands of the switch: registerSwitch sets them, from the Projects window too (its Settings). */
const SWITCH_CMDS = ['browser:disable', 'browser:views', 'browser:views-set'];
/** The commands that register sets, with a project window. */
const WINDOW_CMDS = ['browser:list', 'browser:save', 'browser:shot', 'browser:pick', 'browser:download-answer', 'browser:view',
  'browser:marks', 'browser:marks-set', 'browser:perms', 'browser:perms-set', 'browser:shared', 'browser:shared-set'];
/** The commands of the snapshot editor window: their sender check is editorOf, so the bridge passes the IPC event (main\plugin-bridge.js own). */
const EDITOR_CMDS = ['browser:edit-open', 'browser:edit-done', 'browser:edit-cancel'];
/** @param {string} cmd @param {any[]} args @param {{ webContents: Electron.WebContents, event?: Electron.IpcMainInvokeEvent }} from */
const handle = (cmd, args, from) => {
  const fn = cmds.get(cmd);
  if (!fn) return { error: `нет команды ${cmd}` };
  return fn(from.event || { sender: from.webContents }, ...args);
};
/** @param {{ sharedPage: (wc: Electron.WebContents) => boolean }} host */
const attachCore = (host) => { sharedPage = host.sharedPage; };
/**
 * The core part (docs/main-design.md §8.3) in two registrations, as the channels were: switchCore after registerSwitch (main\projects-window.js),
 * core after register (main\project-window.js). The bridge adds the commands of the second to the first.
 */
const switchCore = { cmds: SWITCH_CMDS, handle, attach: attachCore };
const core = { cmds: [...SWITCH_CMDS, ...WINDOW_CMDS, ...EDITOR_CMDS], own: EDITOR_CMDS, handle, attach: attachCore };

module.exports = { register, registerSwitch, attach, guestOf, partitionOf, core, switchCore };
