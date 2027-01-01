// @ts-check
// The `kermach browser` command (the old name `terminalus browser` works the same, t381, t396), main-process side: an agent in the app terminal reads the site tabs of its project and acts in them.
// Reading works on any tab: the tab list, address and title, page text, the console from page load, a PNG screenshot.
// Actions (t382: snapshot, click, fill, keypress, goto, back, reload, scroll, wait, eval) work only in a tab the person gave to the agent
// with the "For the agent" switch (window.js); otherwise they are refused with code 5. Clicks and typing are DOM events from the isolated world, not the system mouse and keyboard:
// the tab is usually not in view, and the window focus is with the person in the terminal.
// As in Orca (ref\orca-out\cli\runtime\transport.js): the command is a separate process (src\bin\lib\kermach.js), one request as a JSON line
// over a local channel, one answer. Differences from Orca:
// - the channel is not written to a file in the data folder; its name arrives in the terminal environment (KERMACH_BROWSER_PIPE);
// - access is not by a shared app key but by a project signature (KERMACH_BROWSER_AUTH = <project id>.<HMAC>): a command from the terminal
//   of project A by default sees only the window of project A. This is not a wall between projects: the signing key is browser-cli.key in the data folder,
//   and an agent can read it and sign another project id (like daemon.key, which gives more; decision 09.10: the key was left as it is).
//   The key is in a file, like daemon.key for the daemon: terminals live in the daemon longer than the window, and after an app restart their signature must stay valid;
// - the default tab is the last site tab shown in the window, not a folder (in Orca it is the worktree by cwd).
// The channel is a Windows named pipe or a socket file: a site page cannot reach it (fetch handles only http, not \\.\pipe\...).
// The variable names contain no KEY, TOKEN or SECRET: Codex may strip such names from the command environment.
const { webContents, nativeImage } = require('electron');
const crypto = require('crypto');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const { PIPE, LEGACY_PIPE, DATA_DIR } = require('../../daemon/protocol');
const { SOCK_MAX } = require('../../daemon/platform');
const pasteFiles = require('../../dist/main/paste-files');
const settings = require('../../dist/main/settings');
const { CONTROL } = require('./grab');
const marks = require('./marks');
const perms = require('./perms');

/** The command folder: kermach.cmd (Windows) and kermach (sh: Git Bash for Claude, Mac); the script itself is in lib\ below it, outside PATH (t388). */
const BIN = path.join(__dirname, '..', '..', 'bin');
const KEY = path.join(DATA_DIR, 'browser-cli.key');
/** The command channel: next to the daemon channel; checks have their own (KERMACH_PIPE), so two copies of the app do not fight over the name. */
const SOCK = process.platform === 'win32' ? `${PIPE}-browser` : (() => {
  const p = path.join(DATA_DIR, 'browser.sock');
  return Buffer.byteLength(p) <= SOCK_MAX ? p : `/tmp/kermach-browser-${os.userInfo().username}.sock`;
})();
/**
 * Limits: the request, the page text (default and maximum), console messages per page and the length of one, the window wait;
 * channel connections, the deadline for the whole request line, and simultaneous requests to one project's window (t388): extra ones get "busy".
 */
const LIMIT = { req: 64 * 1024, text: 20000, textMax: 200000, logs: 500, logShow: 200, msg: 2000, wait: 8000, conns: 64, reqMs: 10000, busy: 4 };

/** @typedef {{ dataDir: string, log: (m: string) => void }} Ctx */
/** @typedef {{ level: string, text: string, src: string, at: number }} Entry */
/** @typedef {{ n: number, guest: number, url: string, title: string, active: boolean, agent: boolean, human: boolean, site: string, any: boolean, byAgent: boolean }} Tab */

/** @type {Ctx | null} */
let ctx = null;
/** @type {(wc: import('electron').WebContents) => ({ id: string, name: string } | null)} */
let projectOf = () => null;
/** The page console: guest id to messages since the start of the current page. @type {Map<number, { list: Entry[], dropped: number }>} */
const logs = new Map();
/** Guests of "only for me" tabs (t885). The main process decides by the guest's store, not the window page. @type {Set<number>} */
const humanGuests = new Set();
/** @type {Buffer | null} */
let key = null;

/** The key from the file; null if there is no file or the key is shorter than 32 bytes. @returns {Buffer | null} */
function readKey() {
  try {
    const k = Buffer.from(fs.readFileSync(KEY, 'utf8').trim(), 'hex');
    return k.length >= 32 ? k : null;
  } catch { return null; }
}

/**
 * The signing key: read it, or create it if missing (wx: two copies do not overwrite each other).
 * If the file exists but the key is empty or short (t388), replace it: anyone could forge a signature made with such a key. If that fails, null, and the command refuses.
 * @returns {Buffer | null}
 */
function keyOf() {
  if (key) return key;
  key = readKey();
  if (key) return key;
  const k = crypto.randomBytes(32);
  try {
    fs.mkdirSync(path.dirname(KEY), { recursive: true });
    fs.writeFileSync(KEY, k.toString('hex'), { flag: 'wx', mode: 0o600 });
  } catch {
    // The file appeared from another copy of the app: take its key; if it is bad, write our own over it.
    if (!readKey()) { try { fs.writeFileSync(KEY, k.toString('hex'), { mode: 0o600 }); } catch {} }
  }
  key = readKey();
  if (!key && ctx) ctx.log(`браузер: ключ подписи команды kermach ${KEY} не записан — команда будет отказывать`);
  return key;
}

/** The project signature; '' if there is no key (projectFromAuth does not accept such a signature). @param {string} id project id */
const sign = (id) => {
  const k = keyOf();
  return k ? crypto.createHmac('sha256', k).update(`browser:${id}`).digest('hex') : '';
};

/** The project id from a terminal signature; '' if the signature is wrong. @param {unknown} auth */
function projectFromAuth(auth) {
  if (typeof auth !== 'string' || auth.length > 200) return '';
  const m = /^([0-9a-z_-]{1,64})\.([0-9a-f]{64})$/i.exec(auth);
  if (!m || !keyOf()) return '';
  const want = Buffer.from(sign(m[1]), 'hex');
  const got = Buffer.from(m[2], 'hex');
  return got.length === want.length && crypto.timingSafeEqual(got, want) ? m[1] : '';
}

/**
 * The environment of a new project terminal: the channel, the signature, the program that runs the command, and the command folder first in PATH.
 * The PATH name is the one the process has (on Windows "Path"): with two keys differing in case in the environment, it is unknown which one Windows takes.
 * @param {{ id: string }} p @param {Record<string, string> | undefined} extra environment from a plugin (t253)
 * @returns {Record<string, string>}
 */
function envFor(p, extra) {
  const pathKey = Object.keys(process.env).find((k) => k.toUpperCase() === 'PATH') || 'PATH';
  const base = (extra && Object.entries(extra).find(([k]) => k.toUpperCase() === 'PATH')) || null;
  const rest = Object.fromEntries(Object.entries(extra || {}).filter(([k]) => k.toUpperCase() !== 'PATH'));
  return {
    ...rest,
    KERMACH_BROWSER_PIPE: SOCK,
    KERMACH_BROWSER_AUTH: `${p.id}.${sign(p.id)}`,
    KERMACH_NODE: process.execPath,
    // The Codex hint (t1277): the SessionStart hook prints it (codex-hook.js). Outside Kermach the variable does not exist, so there is no hint.
    KERMACH_AGENT_HINT: hintText(),
    [pathKey]: [BIN, base ? base[1] : process.env[pathKey] || ''].filter(Boolean).join(path.delimiter),
  };
}

/**
 * The hint to the agent (t389, t1277): an agent in a tab learns that it is inside Kermach and which commands the app has, for enabled plugins only.
 * Browser actions (t382) work only in tabs marked "For the agent": the hint says the person sets the mark, so the agent asks instead of looking for a workaround.
 * The agent's own tab (open) is at once for all sites (t2036): --help and the open output say this ("For the agent" and "All sites"), not the hint,
 * because the hint holds 150 words, the t389-hint limit, and there is no room.
 * It goes into every conversation, so it is short, up to 150 words; the agent takes details from --help.
 * Only characters from the cmd-shim SAFE set, without quotes: for an npm install without a wrapper the text would go through cmd.exe.
 */
const HINT = 'kermach browser - built-in browser tabs, not Chrome: reads text, console, screenshot of any tab but only-for-me ones, '
  + 'click, fill, goto, eval only in tabs marked Agent. Need one: kermach browser open URL, if refused ask the user.';
/** Commands by plugin: if the plugin is off, the line is absent. null means a core command, always present. @type {[string | null, string][]} */
const COMMANDS = [
  ['browser', HINT],
  ['roadmap', 'kermach roadmap - project board: cards, notes, search notes by error text.'],
  ['roadmap', 'kermach code - code map: declarations, callers, search by words.'],
  ['tasks', 'kermach tasks - project to-do list.'],
  [null, 'kermach tab - tabs of this window.'],
  // t1760: a repeated task for the same agent goes into its open tab, not a new one; the agent must not ask for a "new tab" itself.
  [null, 'kermach agent - task for another agent: claude, codex, grok and others. A repeat task goes into its open tab, --new opens another. kermach agent list shows them.'],
  [null, 'kermach sessions - tabs of all projects.'],
  [null, 'kermach copy - git copy with own branch for risky edits.'],
  // t2107: a person asks for an automation right in the chat, so the agent first reads the kermach auto guide instruction.
  // For its sake the introduction and the copy line were shortened: the hint hit the 150-word limit (t389-hint).
  ['automations', 'kermach auto - automations, read kermach auto guide before creating one.'],
];

/** The hint text for enabled plugins. @returns {string} */
function hintText() {
  const lines = COMMANDS.filter(([id]) => !id || settings.pluginOn(id)).map(([, t]) => t);
  return ['You run in a Kermach terminal tab, the project is the current folder.',
    'Kermach commands:', ...lines, 'Details: kermach COMMAND --help.'].join(' ');
}

/**
 * Hint flags for launching an agent (terminals.js, launch). Claude uses --append-system-prompt (it adds to the prompt instead of replacing it).
 * Codex goes through the SessionStart hook: the text is in the tab environment (envFor), codex-hook.js prints it to stdout, and Codex passes it to the model.
 * @param {string} kind @returns {string[]}
 */
function hintArgs(kind) {
  if (kind === 'claude') return ['--append-system-prompt', hintText()];
  return [];
}

/**
 * Text direction marks (U+200E-200F, U+202A-202E, U+2066-2069, U+061C) and zero-width characters (U+200B-200D, U+2060-2064, U+FEFF) (t388):
 * a page could use them to reorder the visible order of the lines the agent reads, or to hide text in them.
 */
const BIDI = /[؜​-‏‪-‮⁠-⁤⁦-⁩﻿]/g;
/** Text from a page without ESC, CR and C1 (like the t39 element description) and without BIDI: it goes into the agent's terminal. @param {unknown} s */
const clean = (s) => String(s == null ? '' : s).replace(CONTROL, '').replace(BIDI, '');

/**
 * The guest console from the very start of page load: the subscription is set as soon as the tag attaches (main.js, did-attach-webview).
 * A new main-frame page starts the list over; an anchor (#) change and inner frames do not.
 * @param {import('electron').WebContents} g
 */
function watch(g) {
  const id = g.id;
  const box = { list: /** @type {Entry[]} */ ([]), dropped: 0 };
  logs.set(id, box);
  g.on('console-message', (/** @type {any} */ e, /** @type {any} */ level, /** @type {any} */ message, /** @type {any} */ line, /** @type {any} */ source) => {
    // Electron 44 puts the fields in the event; older versions pass arguments, with the level as a number 0-3.
    const lvl = e && e.level !== undefined ? e.level : ['verbose', 'info', 'warning', 'error'][level] || String(level);
    const text = e && e.message !== undefined ? e.message : message;
    const src = e && e.sourceId !== undefined ? `${e.sourceId}:${e.lineNumber}` : `${source}:${line}`;
    // A warning from Electron itself (running not from a build), not from the page: it only gets in the agent's way.
    if (/^%cElectron Security Warning/.test(String(text))) return;
    if (box.list.length >= LIMIT.logs) { box.list.shift(); box.dropped++; }
    box.list.push({ level: lvl === 'verbose' ? 'debug' : String(lvl), text: clean(text).slice(0, LIMIT.msg), src: clean(src).slice(0, 500), at: Date.now() });
  });
  g.on('did-start-navigation', (/** @type {any} */ ev) => { if (ev.isMainFrame && !ev.isSameDocument) { box.list = []; box.dropped = 0; } });
  g.once('destroyed', () => logs.delete(id));
}

/** A guest in an "only for me" tab: agent commands in it are refused. @param {import('electron').WebContents} g */
function markHuman(g) {
  humanGuests.add(g.id);
  g.once('destroyed', () => humanGuests.delete(g.id));
}

/** A refusal to the agent in an "only for me" tab (t885), with a journal entry so the user sees the attempt. @param {any} q @param {number} n */
const refuseHuman = (q, n) => {
  if (ctx) ctx.log(`браузер: команда kermach — ${clean(q && q.cmd).slice(0, 40)} отклонена, вкладка ${n} «только для меня»`);
  return fail(5, humanMsg(n));
};
const humanMsg = (n) => `вкладка ${n} открыта «только для меня» — агенту она недоступна; попросите открыть нужное в обычной вкладке`;

/** The project window by id; null if it is closed. */
function hostOf(/** @type {string} */ id) {
  for (const w of webContents.getAllWebContents()) {
    if (w.isDestroyed() || w.getType() !== 'window') continue;
    const p = projectOf(w);
    if (p && p.id === id) return w;
  }
  return null;
}

/** The window's site tabs in strip order; the window page knows them (window.js, KermachBrowserTabs). @param {import('electron').WebContents} host @returns {Promise<Tab[] | null>} */
async function tabsOf(host) {
  const raw = await Promise.race([
    host.executeJavaScript('typeof window.KermachBrowserTabs === "function" ? window.KermachBrowserTabs() : null', false),
    new Promise((r) => setTimeout(() => r(null), LIMIT.wait)),
  ]);
  if (!Array.isArray(raw)) return null;
  return raw.slice(0, 50).map((t, i) => ({
    n: i + 1,
    // The guest must be a live tag of this window: the window page may have got an id wrong, and the command will not touch a foreign guest.
    guest: guestIn(host, t && t.guest) ? Number(t.guest) : 0,
    // An "only for me" tab (t885): its address and title are not shown to the agent; only its existence is visible.
    human: humanGuests.has(Number(t && t.guest)),
    url: humanGuests.has(Number(t && t.guest)) ? '' : clean(t && t.url).slice(0, 4096),
    title: humanGuests.has(Number(t && t.guest)) ? '' : clean(t && t.title).replace(/\s+/g, ' ').slice(0, 300),
    active: !!(t && t.active),
    agent: !!(t && t.agent === true),
    site: clean(t && t.site).toLowerCase().slice(0, 300),
    any: !!(t && t.any === true),
    // Opened by the agent with the open command (t1954): only such a tab can it close. A person's "only for me" tab is never the agent's.
    byAgent: !!(t && t.byAgent === true && t.agent === true) && !humanGuests.has(Number(t && t.guest)),
  }));
}

/** The site of an address: the host name without www. (like siteOf in window.js). @param {string} u */
const siteOf = (u) => { try { return new URL(u).hostname.toLowerCase().replace(/^www\./, ''); } catch { return ''; } };
/** A tab on a foreign site for an action (user decision 09.10): without "All sites" only the site open when "For the agent" was turned on is allowed. Empty means allowed. @param {Tab} t @param {string} url */
const offSite = (t, url) => t.any || siteOf(url) === t.site ? ''
  : `вкладка ушла с сайта ${t.site || '(пусто)'}; попросите включить «Агенту» заново или «Все сайты»`;

/** @param {import('electron').WebContents} host @param {unknown} id */
function guestIn(host, id) {
  const g = Number.isInteger(id) ? webContents.fromId(Number(id)) : null;
  return g && !g.isDestroyed() && g.getType() === 'webview' && g.hostWebContents && g.hostWebContents.id === host.id ? g : null;
}

/** @param {number} code @param {string} error */
const fail = (code, error) => ({ ok: false, code, error });

/**
 * A promise with a deadline: if it is late, an error with the text msg. The promise itself is not cancelled: the window will run the call when it comes alive.
 * @template T @param {Promise<T>} p @param {number} ms @param {string} msg @returns {Promise<T>}
 */
function within(p, ms, msg) {
  /** @type {NodeJS.Timeout | undefined} */
  let t;
  return Promise.race([p, new Promise((_r, no) => { t = setTimeout(() => no(new Error(msg)), ms); })])
    .finally(() => clearTimeout(t));
}

/** Requests now waiting for a window or a page (t388): project id to count. There is one window per project; extra requests get "busy" instead of a queue in the window. @type {Map<string, number>} */
const busy = new Map();
/**
 * Agent actions in a tab (t382), modelled on Orca (ref\orca-out\cli\bundled-skill-guides.js, "snapshot-interact-re-snapshot"):
 * snapshot gives page elements references e1, e2..., and click and fill take an element by reference. Differences from Orca:
 * - clicks and typing are DOM events from the isolated world (like text), not the mouse through the debug protocol: the tab is usually hidden
 *   (the agent is in its terminal), Chromium does not paint a hidden tab, and the mouse cannot hit it. A click carries the user gesture flag;
 * - references live in the isolated world of the page: the page cannot see or fake them, and a new page drops them by itself.
 */
const ACTS = new Set(['snapshot', 'click', 'fill', 'keypress', 'goto', 'back', 'reload', 'scroll', 'wait', 'eval', 'upload']);
/** Action limits: elements in a snapshot, the length of a value and of code, the load wait and wait, the eval answer, the upload file size (t1962). */
const ACT = { refs: 300, value: 10000, load: 15000, waitMax: 15000, evalOut: 20000, upload: 20 * 1024 * 1024 };
/** The file type by extension for upload: pages check file.type (a media library accepts only images). Not in the list means empty, as in a browser. */
const MIME = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', svg: 'image/svg+xml', ico: 'image/x-icon', bmp: 'image/bmp',
  pdf: 'application/pdf', txt: 'text/plain', csv: 'text/csv', json: 'application/json', xml: 'application/xml', zip: 'application/zip', html: 'text/html', css: 'text/css',
  mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg',
  doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};
/** The name of a kermach browser shot screenshot in the temporary folder (paste-files.js, newFile). */
const SHOT_NAME = /^kermach-paste-[\w-]{1,80}\.png$/i;

/**
 * A whole-page screenshot, kermach browser shot --full (t1963). The height limit is in image dots (CSS height × screen scale):
 * a 1400×16000 PNG is about 90 MB of uncompressed dots in main-process memory. The deadline covers the whole screenshot; settle is the pause after scrolling.
 */
const FULL = { maxPx: 16000, wait: 30000, settle: 80 };
/** Whole-page screenshots of one tab go one after another: both scroll the same page. Guest id to the last screenshot. @type {Map<number, Promise<unknown>>} */
const fullQueue = new Map();

/**
 * A full-height page screenshot made by stitching. A site tab in Electron (a webview) paints only the visible part: the debug protocol
 * with captureBeyondViewport returns that part tiled over the whole height (probe t1963). So the page is scrolled
 * one screen at a time, each screen is captured with capturePage (which paints a hidden window too), and the pieces are put into one image;
 * the page scroll is restored afterwards. Pinned elements (position: fixed, sticky) appear only in the first piece and are hidden after that (HIDE_PINNED).
 * The width is as in an ordinary screenshot. A page taller than the limit gives a shot of its top up to the limit, cut: true. The tab is already visible to Chromium (reveal in shot).
 * @param {Electron.WebContents} g
 * @returns {Promise<{ png: Buffer, pageWidth: number, pageHeight: number, shotHeight: number, cut: boolean, dpr: number }>}
 */
function fullShot(g) {
  const run = (fullQueue.get(g.id) || Promise.resolve()).catch(() => {}).then(() => fullShotNow(g));
  fullQueue.set(g.id, run);
  run.catch(() => {}).finally(() => { if (fullQueue.get(g.id) === run) fullQueue.delete(g.id); });
  return run;
}

/**
 * Hide pinned elements (position: fixed and sticky) during stitching: visibility hidden with !important, the previous value kept in a list
 * of the isolated world (the page cannot see it). The place in the layout stays, so the layout does not shift. Returns how many were hidden.
 */
const HIDE_PINNED = `(() => {
  const list = [];
  for (const el of document.querySelectorAll("body *")) {
    const p = getComputedStyle(el).position;
    if (p !== "fixed" && p !== "sticky") continue;
    // sticky ниже первого экрана ещё не снят — его оставляем на своём месте.
    if (p === "sticky" && el.getBoundingClientRect().top >= innerHeight) continue;
    list.push([el, el.style.getPropertyValue("visibility"), el.style.getPropertyPriority("visibility")]);
    el.style.setProperty("visibility", "hidden", "important");
  }
  window.__t1963pinned = list;
  return list.length;
})()`;
/** Give pinned elements their previous visibility back. */
const SHOW_PINNED = `(() => {
  for (const [el, v, p] of window.__t1963pinned || []) { if (v) el.style.setProperty("visibility", v, p); else el.style.removeProperty("visibility"); }
  window.__t1963pinned = null;
})()`;

/** @param {Electron.WebContents} g */
async function fullShotNow(g) {
  if (g.isDestroyed()) throw new Error('вкладку закрыли');
  const deadline = Date.now() + FULL.wait;
  const left = () => {
    const ms = Math.min(LIMIT.wait, deadline - Date.now());
    if (ms <= 0) throw new Error(`страница не снялась за ${FULL.wait / 1000} с`);
    return ms;
  };
  // Its own isolated world: the page cannot fake scrollTo and devicePixelRatio. The DOM and the scroll are shared with the page.
  const inPage = (/** @type {string} */ code, ms = left()) => within(g.executeJavaScriptInIsolatedWorld(WORLD, [{ code }]), ms, 'страница не ответила за 8 с');
  /** @type {any} */
  const m = await inPage(`(() => {
    const d = document.documentElement, se = document.scrollingElement || d;
    return { h: Math.max(se.scrollHeight, d.scrollHeight, document.body ? document.body.scrollHeight : 0), vh: innerHeight, x: scrollX, y: scrollY, dpr: devicePixelRatio };
  })()`);
  const dpr = Number(m && m.dpr) > 0 ? Number(m.dpr) : 1;
  const vh = Math.max(1, Number(m && m.vh) || 0);
  const pageHeight = Math.max(1, Math.ceil(Number(m && m.h) || 0));
  const shotHeight = Math.min(pageHeight, Math.max(1, Math.floor(FULL.maxPx / dpr)));
  const H = Math.max(1, Math.round(shotHeight * dpr));
  const to = (/** @type {number} */ x, /** @type {number} */ y) => `(() => { scrollTo({ left: ${x}, top: ${y}, behavior: "instant" }); return scrollY; })()`;
  /** @type {Buffer | null} */
  let out = null;
  let W = 0;
  let hidden = 0;
  try {
    for (let y = 0; y < shotHeight;) {
      const sy = Number(await inPage(to(Number(m.x) || 0, y))) || 0;
      await new Promise((r) => setTimeout(r, FULL.settle));
      const img = await within(g.capturePage(), left(), 'страница не нарисовалась за 8 с');
      if (img.isEmpty()) throw new Error('кусок снимка пустой — страница ещё не нарисована');
      const sz = img.getSize();
      if (!out) { W = sz.width; out = Buffer.alloc(W * H * 4, 255); }
      if (sz.width !== W) throw new Error(`ширина страницы сменилась во время снимка: ${W} → ${sz.width}`);
      // The piece [y, end) of the page in CSS pixels: in the image it starts at position y, in the frame at (y - scroll); the page does not scroll all the way on the last step.
      // We skip the bottom 2 CSS pixels of a frame if it is not the last: at a fractional screen scale (1.104) the bottom row of the frame
      // is half drawn, giving a white line at the seam. The last frame (the page bottom or the limit within it) is taken to the end.
      // The scroll can be fractional (2170.9 at a limit of 2171), so "the last frame" is decided with a 2 px margin.
      const last = sy + vh >= shotHeight - 2;
      const end = last ? shotHeight : Math.min(sy + Math.max(1, vh - 2), shotHeight);
      const at = Math.round(y * dpr);
      const top = Math.max(0, Math.round((y - sy) * dpr));
      const rows = Math.min(Math.round(end * dpr) - at, sz.height - top, H - at);
      if (rows <= 0) throw new Error(`страница не прокрутилась: шаг ${Math.round(y)} px, прокрутка ${Math.round(sy)} px`);
      const bmp = img.toBitmap();
      bmp.copy(out, at * W * 4, top * W * 4, (top + rows) * W * 4);
      // Pinned headers and buttons (fixed, sticky) appear only in the first frame: in later frames they would cover the content below them.
      if (y === 0 && !last) hidden = Number(await inPage(HIDE_PINNED)) || 0;
      y = end;
    }
  } finally {
    // The person's page is left as it was, even after an error or a timeout: pinned elements visible, scroll in place.
    if (hidden && !g.isDestroyed()) await inPage(SHOW_PINNED, LIMIT.wait).catch(() => null);
    if (!g.isDestroyed()) await inPage(to(Number(m.x) || 0, Number(m.y) || 0), LIMIT.wait).catch(() => null);
  }
  if (!out) throw new Error('снимок пустой');
  const png = nativeImage.createFromBitmap(out, { width: W, height: H }).toPNG();
  return { png, pageWidth: W, pageHeight, shotHeight, cut: pageHeight > shotHeight, dpr };
}

/** The PNG size from the IHDR header (bytes 16-23); null if it is not a PNG. @param {Buffer} b */
function pngSize(b) {
  if (b.length < 24 || b.readUInt32BE(0) !== 0x89504e47 || b.toString('latin1', 12, 16) !== 'IHDR') return null;
  return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
}

/**
 * The file for kermach browser upload (t1962): only a regular file from the project folder or a kermach browser shot screenshot in the temporary folder.
 * The path arrives complete: the command makes it complete from its own folder. We compare real paths (realpath): a link or junction in the project
 * leading outside, and ".." in the path, will not let anything out. The temporary folder is not allowed whole: only screenshot files kermach-paste-*.png directly in it,
 * otherwise the agent would hand a site other programs' temporary files.
 * The file is read by the real path, the one that was checked. The answer is the file data or { error, code }.
 * @param {unknown} file @param {string} root the project folder
 * @returns {Promise<{ name: string, size: number, type: string, mtime: number, data: Buffer } | { error: string, code: number }>}
 */
async function uploadFile(file, root) {
  if (typeof file !== 'string' || !file || file.length > 4096 || file.includes('\0')) return { error: 'upload: нужен путь к файлу', code: 1 };
  if (!path.isAbsolute(file)) return { error: 'upload: путь не полный — команда kermach делает его полным сама; откройте новый терминал Kermach', code: 1 };
  const show = clean(file).slice(0, 300);
  let real = '';
  try { real = await fs.promises.realpath(file); } catch { return { error: `upload: файла ${show} нет`, code: 4 }; }
  const realRoot = root ? await fs.promises.realpath(root).catch(() => '') : '';
  const tmp = await fs.promises.realpath(os.tmpdir()).catch(() => '');
  const inRoot = !!realRoot && inFolder(real, realRoot) && !samePath(real, realRoot);
  const shot = !!tmp && samePath(path.dirname(real), tmp) && SHOT_NAME.test(path.basename(real));
  if (!inRoot && !shot) {
    return { error: `upload: файл ${show} не в папке проекта ${clean(root).slice(0, 300) || '(неизвестна)'} и не снимок kermach browser shot — такой файл агент на сайт не загружает. Нужный файл положите в папку проекта`, code: 5 };
  }
  let st;
  try { st = await fs.promises.stat(real); } catch { return { error: `upload: файл ${show} не читается`, code: 4 }; }
  if (!st.isFile()) return { error: `upload: ${show} — не файл, а папка или устройство`, code: 1 };
  if (st.size > ACT.upload) return { error: `upload: файл ${show} — ${st.size} байт, больше предела ${ACT.upload / 1048576} МБ (${ACT.upload} байт)`, code: 1 };
  let data;
  try { data = await fs.promises.readFile(real); } catch (e) { return { error: `upload: файл ${show} не прочитан: ${clean(/** @type {any} */ (e).code || e)}`, code: 4 }; }
  const name = path.basename(real);
  const ext = path.extname(name).slice(1).toLowerCase();
  return { name, size: data.length, type: /** @type {Record<string, string>} */ (MIME)[ext] || '', mtime: Math.round(st.mtimeMs), data };
}
/** The world where snapshot references live: the same as for text (its own name window.__t382 in it). */
const WORLD = 1381;
/** The keypress keys. Letters and digits stand for themselves. */
const KEYS = new Set(['Enter', 'Tab', 'Escape', 'Backspace', 'Delete', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown']);

/**
 * Page code for the isolated world: shared functions (the element description, reference to element) and the action itself.
 * The description is the role, the name, the name field and the value; a password is not shown.
 * @param {string} body the function body, which returns the answer
 */
const inPage = (body) => `(() => {
  const st = window.__t382 || (window.__t382 = { refs: [] });
  const txt = (s, n) => String(s == null ? "" : s).replace(/\\s+/g, " ").trim().slice(0, n || 80);
  const role = (el) => {
    const r = el.getAttribute("role"); if (r) return r;
    const t = el.tagName.toLowerCase(), ty = (el.getAttribute("type") || "").toLowerCase();
    if (t === "a") return "link";
    if (t === "button" || t === "summary" || (t === "input" && ["submit", "button", "reset", "image"].includes(ty))) return "button";
    if (t === "input" && (ty === "checkbox" || ty === "radio")) return ty;
    // Поле выбора файла (t1962) — своя роль: в него не fill, а kermach browser upload.
    if (t === "input" && ty === "file") return "file";
    if (t === "select") return "select";
    if (t === "input" || t === "textarea" || el.isContentEditable) return "textbox";
    return t;
  };
  // Значение поля с паролем, скрытого поля (там бывают ключи сессии), кода из СМС и карты в ответ не идёт: ни как имя, ни как значение.
  const secret = (el) => { const ty = (el.getAttribute("type") || "").toLowerCase(); return el.tagName === "INPUT" && (ty === "password" || ty === "hidden" || /password|one-time-code|cc-/i.test(el.getAttribute("autocomplete") || "")); };
  const name = (el) => {
    const lab = el.labels && el.labels.length ? el.labels[0].innerText : "";
    const by = el.getAttribute("aria-labelledby");
    const root = el.getRootNode();
    const ref = by ? by.split(/\\s+/).map((i) => { const e = root.getElementById ? root.getElementById(i) : null; return e ? e.innerText : ""; }).join(" ") : "";
    const img = el.querySelector && el.querySelector("img[alt]");
    // Значение как имя — только у кнопок-input (submit, button, reset): у них надпись и есть значение.
    return txt(el.getAttribute("aria-label") || ref || lab || (["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName) ? "" : el.innerText)
      || el.getAttribute("placeholder") || el.getAttribute("title") || (img && img.alt) || (el.tagName === "INPUT" && ["submit", "button", "reset"].includes((el.getAttribute("type") || "").toLowerCase()) ? el.value : ""));
  };
  const describe = (el) => {
    const r = role(el), out = { role: r, name: name(el) };
    if (el.getAttribute("name")) out.field = txt(el.getAttribute("name"), 60);
    if (el.id) out.id = txt(el.id, 60);
    if (r === "textbox" || r === "select") out.value = secret(el) ? (el.value ? "***" : "") : txt(el.isContentEditable ? el.innerText : el.value, 80);
    if (el.getAttribute("placeholder") && out.name !== txt(el.getAttribute("placeholder"))) out.placeholder = txt(el.getAttribute("placeholder"), 60);
    if (r === "checkbox" || r === "radio") out.checked = !!el.checked;
    if (el.disabled) out.disabled = true;
    if (r === "link" && el.getAttribute("href")) out.href = txt(el.href, 200);
    return out;
  };
  const shown = (el) => {
    const b = el.getBoundingClientRect();
    if (b.width < 1 && b.height < 1) return false;
    const cs = (el.ownerDocument.defaultView || window).getComputedStyle(el);
    return cs.visibility !== "hidden" && cs.display !== "none" && !el.closest("[aria-hidden=true],[hidden]");
  };
  // Обход страницы вглубь (t395): открытые shadow root и фреймы того же адреса (contentDocument есть только у них).
  // Фрейм с другого адреса и закрытый shadow root отсюда не видны. visit(el, where) — по порядку документа; where — «iframe#id» или «shadow».
  const frameName = (f) => f.tagName.toLowerCase() + (f.id ? "#" + f.id : f.getAttribute("name") ? "[name=" + f.getAttribute("name") + "]" : "");
  const walk = (root, visit, where, depth) => {
    if (depth > 8) return;
    for (const el of root.querySelectorAll("*")) {
      if (visit(el, where) === false) return;
      if (el.shadowRoot) walk(el.shadowRoot, visit, where || "shadow", depth + 1);
      if ((el.tagName === "IFRAME" || el.tagName === "FRAME") && shown(el)) {
        let d = null;
        try { d = el.contentDocument; } catch {}
        if (d && d.documentElement) walk(d, visit, frameName(el), depth + 1);
      }
    }
  };
  // Элемент с фокусом вглубь: внутри shadow root и фрейма того же адреса.
  const focused = () => {
    let el = document.activeElement;
    for (let i = 0; el && i < 8; i++) {
      let next = null;
      if (el.shadowRoot && el.shadowRoot.activeElement) next = el.shadowRoot.activeElement;
      else if (el.tagName === "IFRAME" || el.tagName === "FRAME") { try { const d = el.contentDocument; if (d && d.activeElement && d.activeElement !== d.body) next = d.activeElement; } catch {} }
      if (!next) break;
      el = next;
    }
    return el;
  };
  const query = (css) => {
    let found = document.querySelector(css);
    if (!found) walk(document, (el) => { if (found) return false; if (el.shadowRoot || el.tagName === "IFRAME" || el.tagName === "FRAME") {
      let r = null;
      if (el.shadowRoot) r = el.shadowRoot.querySelector(css);
      else { try { r = el.contentDocument && el.contentDocument.querySelector(css); } catch {} }
      if (r) { found = r; return false; }
    } }, "", 0);
    return found;
  };
  const pick = (ref, css) => {
    if (css) { let el = null; try { el = query(css); } catch (e) { return { error: "--css: не CSS-селектор: " + e.message, code: 1 }; } return el ? { el } : { error: "по селектору " + css + " на странице ничего нет", code: 4 }; }
    const el = st.refs[ref - 1];
    if (!el || !el.isConnected) return { error: "ссылки e" + ref + " нет на странице — она от старого snapshot или страница сменилась; сделайте kermach browser snapshot заново", code: 4 };
    return { el };
  };
  ${body}
})()`;

/** Wait for the guest to finish loading; if it is not loading, return at once. @param {import('electron').WebContents} g @param {number} ms */
function settled(g, ms) {
  return new Promise((resolve) => {
    if (!g.isLoading()) { resolve(true); return; }
    const t = setTimeout(() => { g.removeListener('did-stop-loading', done); resolve(false); }, ms);
    function done() { clearTimeout(t); resolve(true); }
    g.once('did-stop-loading', done);
  });
}

/**
 * The page text together with frames (t1198, d299): the main document, same-origin frames (inside the page, through contentDocument) and frames from another origin
 * (through the page's webFrameMain: their document is not visible from the main one). Each frame comes after the main text, with a "[frame: name]" heading.
 * @param {import('electron').WebContents} g @param {number} max @returns {Promise<{ text: string, total: number }>}
 */
async function pageText(g, max) {
  /** @type {any} */
  const r = await g.executeJavaScriptInIsolatedWorld(WORLD, [{ code: `(() => {
    const all = [];
    // innerText не заходит в shadow root: его текст добавляем отдельно (открытые корни, один уровень).
    const shadows = (d) => { const o = []; for (const el of d.querySelectorAll("*")) if (el.shadowRoot) { const s = [...el.shadowRoot.children].map((c) => c.innerText || "").join("\\n").trim(); if (s) o.push(s); } return o.join("\\n"); };
    const own = (d) => String(d.body ? d.body.innerText : (d.documentElement ? d.documentElement.textContent : "")) + (d.body ? "\\n" + shadows(d) : "");
    const rec = (d, depth) => {
      for (const f of d.querySelectorAll("iframe,frame")) {
        let dd = null;
        try { dd = f.contentDocument; } catch {}
        if (!dd || !dd.documentElement || (!f.offsetWidth && !f.offsetHeight)) continue; // скрытый фрейм человек не видит
        const t = own(dd);
        if (t.trim()) all.push({ name: String(f.name || f.title || f.getAttribute("src") || "").slice(0, 80), text: t.slice(0, ${max}), total: t.length });
        if (depth < 4) rec(dd, depth + 1);
      }
    };
    const t = own(document);
    rec(document, 0);
    return { text: t.slice(0, ${max}), total: t.length, frames: all };
  })()` }]);
  const parts = [{ text: String(r && r.text || ''), total: Number(r && r.total) || 0 }];
  const frames = Array.isArray(r && r.frames) ? r.frames : [];
  for (const f of frames) parts.push({ text: `\n\n[фрейм: ${f.name}]\n${f.text}`, total: Number(f.total) || 0 });
  // Frames from another origin: the main document does not read them. The chain of same-origin ancestors was read inside the page above.
  const top = g.mainFrame;
  const reach = (/** @type {any} */ f) => f === top || (f.origin === top.origin && f.parent && reach(f.parent));
  // All at once with a short deadline each, at most 20: a hung ad frame must not take time from the main text.
  const alien = (top.framesInSubtree || []).filter((/** @type {any} */ f) => !reach(f) && !f.detached).slice(0, 20);
  const got = await Promise.allSettled(alien.map((/** @type {any} */ f) => within(f.executeJavaScript('String(document.body ? document.body.innerText : "")'), 1500, '')));
  alien.forEach((/** @type {any} */ f, /** @type {number} */ k) => {
    const res = got[k];
    const t = res.status === 'fulfilled' ? String(res.value || '') : '';
    if (t.trim()) parts.push({ text: `\n\n[фрейм: ${String(f.name || f.url || '').slice(0, 80)}]\n${t.slice(0, max)}`, total: t.length });
  });
  const text = parts.map((p) => p.text).join('');
  return { text: text.slice(0, max), total: parts.reduce((s, p) => s + p.total, 0) };
}

/** A new page after an action: wait for the navigation to start (up to 600 ms) and to end. @param {import('electron').WebContents} g @param {string} before */
async function after(g, before) {
  for (let i = 0; i < 6 && !g.isLoading() && g.getURL() === before; i++) await new Promise((r) => setTimeout(r, 100));
  await settled(g, ACT.load);
  return g.getURL() !== before;
}

/**
 * One action in a given tab. The answer is the fields for the command, and say is a line for the tab ("Agent: ..."); an error is { error, code }.
 * @param {any} q @param {import('electron').WebContents} g @param {() => Promise<string>} still empty if the "For the agent" mark is set and the tab is on its own site, otherwise the reason for refusal @param {Tab} tab @param {string} root the project folder (upload, t1962) @returns {Promise<any>}
 */
async function act(q, g, still, tab, root) {
  // Code in the page must run at once. On a loading page Electron postpones executeJavaScript until the load ends,
  // and neither the deadline nor a "For the agent" mark removed meanwhile can cancel it. So: wait for the load, ask for the mark again,
  // and run only if the page is not loading (otherwise refuse with a "try again" message). Between the check and the call there is one request to the window.
  const ready = async () => {
    const busy = () => !g.getURL() || g.isLoadingMainFrame();
    if (busy()) await settled(g, ACT.load);
    const why = await still();
    if (why) throw Object.assign(new Error(why), { code: 5 });
    if (busy()) throw Object.assign(new Error('страница ещё загружается — повторите команду через несколько секунд'), { code: 3 });
  };
  const iso = async (/** @type {string} */ body, gesture = false) => {
    await ready();
    return within(g.executeJavaScriptInIsolatedWorld(WORLD, [{ code: inPage(body) }], gesture), LIMIT.wait, 'страница не ответила за 8 с');
  };
  const ref = Number.isInteger(q.ref) && q.ref > 0 ? q.ref : 0;
  const css = typeof q.css === 'string' && q.css.length <= 1000 ? q.css : '';
  const what = ref ? `e${ref}` : css ? `«${clean(css).slice(0, 60)}»` : '';
  const before = g.getURL();
  if (q.cmd === 'snapshot') {
    const r = await iso(`
      const list = [];
      st.refs = [];
      const SEL = "a[href],button,input:not([type=hidden]),select,textarea,summary,[contenteditable=''],[contenteditable=true],[role=button],[role=link],[role=checkbox],[role=radio],[role=tab],[role=menuitem],[role=option],[role=switch],[role=textbox],[role=combobox],[onclick]";
      let total = 0;
      walk(document, (el, where) => {
        if (!el.matches(SEL) || !shown(el)) return;
        total++;
        if (st.refs.length >= ${ACT.refs}) return;
        st.refs.push(el);
        list.push({ ref: st.refs.length, ...describe(el), ...(where ? { in: where } : {}) });
      }, "", 0);
      return { list, total };`);
    const list = (Array.isArray(r && r.list) ? r.list : []).slice(0, ACT.refs).map((/** @type {any} */ x) => {
      /** @type {Record<string, any>} */
      const o = {};
      for (const [k, v] of Object.entries(x || {})) o[k] = typeof v === 'string' ? clean(v).slice(0, 200) : v;
      return o;
    });
    return { list, total: Number(r && r.total) || list.length, say: `snapshot, элементов ${list.length}` };
  }
  if (q.cmd === 'click') {
    if (!what) return { error: 'click: какой элемент — ссылка из snapshot (e3) или --css СЕЛЕКТОР', code: 1 };
    const r = await iso(`
      const p = pick(${ref}, ${JSON.stringify(css)});
      if (p.error) return p;
      const el = p.el;
      if (el.disabled) return { error: "элемент выключен (disabled) — нажать нельзя", code: 4 };
      el.scrollIntoView({ block: "center", inline: "center" });
      const d = describe(el);
      const b = el.getBoundingClientRect(), at = { bubbles: true, cancelable: true, composed: true, view: el.ownerDocument.defaultView || window, clientX: b.x + b.width / 2, clientY: b.y + b.height / 2, button: 0 };
      el.dispatchEvent(new PointerEvent("pointerdown", { ...at, pointerId: 1, isPrimary: true }));
      el.dispatchEvent(new MouseEvent("mousedown", at));
      if (typeof el.focus === "function") el.focus();
      el.dispatchEvent(new PointerEvent("pointerup", { ...at, pointerId: 1, isPrimary: true }));
      el.dispatchEvent(new MouseEvent("mouseup", at));
      el.click();
      return { el: d };`, true);
    if (r && r.error) return { error: clean(r.error), code: r.code };
    const moved = await after(g, before);
    const el = r && r.el ? r.el : {};
    return { el: { role: clean(el.role), name: clean(el.name).slice(0, 80) }, navigated: moved, say: `нажал ${what} ${clean(el.role)} «${clean(el.name).slice(0, 60)}»` };
  }
  if (q.cmd === 'fill') {
    if (!what) return { error: 'fill: какое поле — ссылка из snapshot (e3) или --css СЕЛЕКТОР', code: 1 };
    const value = String(q.value == null ? '' : q.value);
    if (value.length > ACT.value) return { error: `fill: значение длиннее ${ACT.value} знаков`, code: 1 };
    const r = await iso(`
      const p = pick(${ref}, ${JSON.stringify(css)});
      if (p.error) return p;
      const el = p.el, v = ${JSON.stringify(value)};
      if (el.disabled || el.readOnly) return { error: "поле выключено или только для чтения — заполнить нельзя", code: 4 };
      el.scrollIntoView({ block: "center", inline: "center" });
      if (typeof el.focus === "function") el.focus();
      const fire = () => { el.dispatchEvent(new Event("input", { bubbles: true, composed: true })); el.dispatchEvent(new Event("change", { bubbles: true })); };
      if (el.tagName === "SELECT") {
        const o = [...el.options].find((x) => x.value === v) || [...el.options].find((x) => txt(x.text) === txt(v));
        if (!o) return { error: "в списке нет варианта " + v + "; есть: " + [...el.options].map((x) => txt(x.text, 40)).slice(0, 30).join(", "), code: 4 };
        el.value = o.value; fire();
      } else if (el.tagName === "INPUT" && el.type === "file") {
        return { error: "это поле выбора файла — для него kermach browser upload ссылка ПУТЬ", code: 1 };
      } else if (el.tagName === "INPUT" && ["checkbox", "radio"].includes(el.type)) {
        return { error: "это флажок или переключатель — для него click", code: 1 };
      } else if (el.tagName === "INPUT" || el.tagName === "TEXTAREA") {
        // Значение — через свойство прототипа: обёртки полей у React и похожих тогда видят перемену по событию input.
        const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(proto, "value").set.call(el, v);
        fire();
      } else if (el.isContentEditable) {
        el.textContent = v; fire();
      } else return { error: "это не поле ввода (" + role(el) + ") — заполнить нельзя", code: 4 };
      return { el: describe(el) };`, true);
    if (r && r.error) return { error: clean(r.error), code: r.code };
    const el = r && r.el ? r.el : {};
    return { el: { role: clean(el.role), name: clean(el.name).slice(0, 80), value: clean(el.value).slice(0, 80) }, say: `заполнил ${what} ${clean(el.role)} «${clean(el.name).slice(0, 60)}»` };
  }
  if (q.cmd === 'keypress') {
    const key = String(q.key || '');
    if (!KEYS.has(key) && !/^[\p{L}\p{N}]$/u.test(key)) return { error: `keypress: клавиша ${clean(key).slice(0, 20)} не знакома; есть ${[...KEYS].join(', ')} и одна буква или цифра`, code: 1 };
    // A key is sent as DOM events to the focused element with the default action done by hand (Enter in a form field submits, Tab moves to the next element...).
    // Real input does not work: neither sendInputEvent nor the debugger's Input.dispatchKeyEvent reaches a tab when the window has no focus (probe t382),
    // and focus must not be moved into the tab, because the person is typing in the terminal meanwhile. So for the page isTrusted of these events is false.
    const r = await iso(`
      const key = ${JSON.stringify(key)}, ch = key.length === 1 ? key : key === "Space" ? " " : "";
      const fe = focused();
      const el = fe && fe !== document.body ? fe : document.body;
      const ev = (type) => el.dispatchEvent(new KeyboardEvent(type, { key: ch || key, code: ch === " " ? "Space" : key.length === 1 ? "" : key, bubbles: true, cancelable: true, composed: true, view: window }));
      const go = ev("keydown");
      if (ch || key === "Enter") ev("keypress");
      const field = (el.tagName === "INPUT" && !["checkbox", "radio", "button", "submit", "reset", "file", "image", "range", "color"].includes(el.type)) || el.tagName === "TEXTAREA";
      let did = "";
      if (go) {
        const setv = (v, at) => {
          const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
          Object.getOwnPropertyDescriptor(proto, "value").set.call(el, v);
          try { el.setSelectionRange(at, at); } catch {}
          el.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
        };
        let a = 0, b = 0;
        try { a = el.selectionStart; b = el.selectionEnd; } catch {}
        const sel = field && typeof a === "number" && a !== null;
        if (key === "Enter" && el.tagName === "TEXTAREA") { setv(el.value.slice(0, a) + "\\n" + el.value.slice(b), a + 1); did = "новая строка"; }
        else if (key === "Enter" && field && el.form) { el.dispatchEvent(new Event("change", { bubbles: true })); el.form.requestSubmit(); did = "отправил форму"; }
        else if ((key === "Enter" || key === "Space") && !field && el !== document.body && typeof el.click === "function") { el.click(); did = "нажал элемент с фокусом"; }
        else if (ch && field && sel) { setv(el.value.slice(0, a) + ch + el.value.slice(b), a + 1); did = "ввёл в поле"; }
        else if (key === "Backspace" && field && sel) { const s0 = a === b ? Math.max(0, a - 1) : a; setv(el.value.slice(0, s0) + el.value.slice(b), s0); did = "стёр знак"; }
        else if (key === "Delete" && field && sel) { setv(el.value.slice(0, a) + el.value.slice(a === b ? b + 1 : b), a); did = "стёр знак"; }
        else if (key === "Tab") {
          const all = [...document.querySelectorAll("a[href],button,input:not([type=hidden]),select,textarea,[tabindex]")].filter((x) => !x.disabled && x.tabIndex >= 0 && x.getClientRects().length);
          const next = all[(all.indexOf(el) + 1) % (all.length || 1)];
          if (next) { next.focus(); did = "фокус на следующий элемент"; }
        } else if (!field && ["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", "Space"].includes(key)) {
          const h = innerHeight * 0.9;
          const dy = { ArrowUp: -40, ArrowDown: 40, PageUp: -h, PageDown: h, Space: h }[key];
          if (key === "Home") scrollTo(scrollX, 0); else if (key === "End") scrollTo(scrollX, document.documentElement.scrollHeight); else scrollBy(0, dy);
          did = "прокрутил страницу";
        }
      } else did = "страница сама обработала клавишу";
      ev("keyup");
      return { did, el: describe(el) };`, true);
    const moved = await after(g, before);
    const el = r && r.el ? r.el : {};
    return { key, navigated: moved, say: `клавиша ${key} в ${clean(el.role) || 'страницу'}${r && r.did ? ` — ${clean(r.did)}` : ''}` };
  }
  if (q.cmd === 'goto') {
    let url = '';
    try { const u = new URL(String(q.url || '')); if (u.protocol === 'http:' || u.protocol === 'https:') url = u.href; } catch {}
    if (!url || url.length > 4096) return { error: 'goto: нужен полный адрес http:// или https://, до 4096 знаков', code: 1 };
    if (!tab.any && siteOf(url) !== tab.site) return { error: `goto: ${clean(siteOf(url)).slice(0, 200)} — другой сайт, вкладка отдана агенту только для ${tab.site || '(пусто)'}; попросите включить «Все сайты»`, code: 5 };
    const t0 = Date.now();
    try { await within(g.loadURL(url), ACT.load, 'страница не загрузилась за 15 с'); } catch (err) {
      // ERR_ABORTED (-3) means a new navigation (a page redirect) interrupted the load: not an error.
      if (!/ERR_ABORTED|\(-3\)/.test(String(/** @type {any} */ (err).message))) return { error: `страница не открылась: ${clean(/** @type {any} */ (err).message || err).slice(0, 300)}`, code: 4 };
      // The deadline is 15 s for the whole navigation including the redirect: the channel closes the connection after 60 s of silence.
      await settled(g, Math.max(1000, ACT.load - (Date.now() - t0)));
    }
    return { say: `открыл ${clean(url).slice(0, 120)}` };
  }
  if (q.cmd === 'back' || q.cmd === 'reload') {
    const h = g.navigationHistory;
    if (q.cmd === 'back') { if (!h.canGoBack()) return { error: 'назад некуда: это первая страница вкладки', code: 4 }; h.goBack(); } else g.reload();
    await after(g, q.cmd === 'reload' ? '' : before);
    return { say: q.cmd === 'back' ? 'назад' : 'обновил страницу' };
  }
  if (q.cmd === 'scroll') {
    const px = Math.min(Math.max(Number(q.px) || 600, 1), 100000) * (q.dir === 'up' ? -1 : 1);
    const r = await iso(what ? `
      const p = pick(${ref}, ${JSON.stringify(css)});
      if (p.error) return p;
      p.el.scrollIntoView({ block: "center" });
      return { y: Math.round(scrollY), h: document.documentElement.scrollHeight };` : `
      scrollBy(0, ${px});
      return { y: Math.round(scrollY), h: document.documentElement.scrollHeight };`);
    if (r && r.error) return { error: clean(r.error), code: r.code };
    return { y: Number(r && r.y) || 0, height: Number(r && r.h) || 0, say: what ? `прокрутил до ${what}` : `прокрутил ${px > 0 ? 'вниз' : 'вверх'}` };
  }
  if (q.cmd === 'wait') {
    const ms = Math.min(Math.max(Number(q.ms) || 0, 0), ACT.waitMax);
    const text = typeof q.text === 'string' ? q.text.slice(0, 1000) : '';
    if (!text && !css) { await new Promise((r) => setTimeout(r, ms || 1000)); return { say: `подождал ${ms || 1000} мс` }; }
    const end = Date.now() + (ms || 10000);
    for (;;) {
      if (!g.isLoading()) {
        // Frames and shadow roots work as for click (t1198, d299): --css through query, the text is pageText together with frames.
        const r = await (css ? iso(`try { return !!query(${JSON.stringify(css)}); } catch (e) { return { error: "--css: не CSS-селектор: " + e.message, code: 1 }; }`)
          : ready().then(() => within(pageText(g, 100000), LIMIT.wait, "страница не ответила за 8 с")).then((p) => p.text.includes(text))).catch((/** @type {any} */ e) => { if (e && e.code === 5) throw e; return false; });
        if (r && r.error) return { error: clean(r.error), code: r.code };
        if (r === true) return { say: `дождался ${css ? clean(css).slice(0, 60) : `«${clean(text).slice(0, 60)}»`}` };
      }
      if (Date.now() > end) return { error: `не дождался за ${Math.round((ms || 10000) / 1000)} с: ${css ? `элемента ${clean(css).slice(0, 60)}` : `текста «${clean(text).slice(0, 60)}»`} на странице нет`, code: 4 };
      await new Promise((r) => setTimeout(r, 250));
    }
  }
  if (q.cmd === 'upload') {
    // t1962: a file into a file input. The file dialog does not open: the main process reads the file (uploadFile checks the folder),
    // in the isolated world a File is made from it and put into input.files through DataTransfer, then the input and change events fire, as for fill.
    // The page script sees an ordinary chosen file: name, size, type, content.
    if (!what) return { error: 'upload: какое поле — ссылка из snapshot (e3) или --css СЕЛЕКТОР; скрытое поле файла — --css "input[type=file]"', code: 1 };
    const f = await uploadFile(q.file, root);
    if ('error' in f) return f;
    await ready();
    /** @type {any} */
    const r = await within(g.executeJavaScriptInIsolatedWorld(WORLD, [{ code: inPage(`
      const p = pick(${ref}, ${JSON.stringify(css)});
      if (p.error) return p;
      const el = p.el;
      if (el.tagName !== "INPUT" || String(el.type).toLowerCase() !== "file") return { error: "это не поле выбора файла (" + role(el) + ") — upload только в input type=file; скрытое поле — --css \\"input[type=file]\\"", code: 4 };
      if (el.disabled) return { error: "поле выбора файла выключено (disabled) — загрузить нельзя", code: 4 };
      const bin = atob(${JSON.stringify(f.data.toString('base64'))});
      const u = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
      const dt = new DataTransfer();
      dt.items.add(new File([u], ${JSON.stringify(f.name)}, { type: ${JSON.stringify(f.type)}, lastModified: ${f.mtime} }));
      el.scrollIntoView({ block: "center", inline: "center" });
      el.files = dt.files;
      el.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
      const got = el.files && el.files[0];
      return { el: describe(el), name: got ? got.name : "", size: got ? got.size : -1, accept: el.getAttribute("accept") || "" };`) }]), ACT.load, 'страница не ответила за 15 с');
    if (r && r.error) return { error: clean(r.error), code: r.code };
    if (!r || r.size !== f.size) return { error: `файл не встал в поле: страница видит ${r ? `«${clean(r.name).slice(0, 100)}», ${r.size} байт` : 'пусто'} вместо ${f.size} байт`, code: 4 };
    const moved = await after(g, before);
    const el = r.el || {};
    return { file: { name: clean(f.name).slice(0, 300), size: f.size, type: f.type }, accept: clean(r.accept).slice(0, 200), navigated: moved,
      say: `загрузил «${clean(f.name).slice(0, 80)}» (${f.size} байт) в ${what} ${clean(el.name).slice(0, 60) ? `«${clean(el.name).slice(0, 60)}»` : 'поле файла'}` };
  }
  if (q.cmd === 'eval') {
    const code = String(q.code || '');
    if (!code.trim() || code.length > 50000) return { error: 'eval: нужен код JavaScript, до 50000 знаков', code: 1 };
    // Page code runs in the page's own world: the point of eval is the site's variables and functions. The result is a string, serialized by the page itself.
    // Either an expression or statements (then the result comes through return): parsed here without running, because an Electron failure does not tell a syntax error from an exception.
    const parses = (/** @type {string} */ src) => { try { new Function(src); return true; } catch { return false; } };
    const expr = `return (async () => (\n${code}\n))`;
    const body = expr && parses(expr) ? `(async () => (\n${code}\n))()` : `(async () => {\n${code}\n})()`;
    if (!parses(`return ${body}`)) return { error: 'eval: в коде синтаксическая ошибка', code: 1 };
    // The page itself cuts the result: no more than ACT.evalOut characters go to the main process, not the whole answer (as for text, t388).
    const ser = `(v) => { let s; try { s = v === undefined ? "undefined" : typeof v === "string" ? v : JSON.stringify(v); } catch (e) { try { s = String(v); } catch (e2) { s = "?"; } }
      s = String(s); return { v: s.slice(0, ${ACT.evalOut}), total: s.length }; }`;
    const err = '(e) => { let s; try { s = String(e && e.stack || e); } catch (e2) { s = "?"; } return { err: s.slice(0, 1000) }; }';
    await ready();
    /** @type {any} */
    const out = await within(g.executeJavaScript(`${body}.then(${ser}, ${err})`, true), ACT.load, 'код не закончился за 15 с');
    if (out && out.err !== undefined) return { error: `код бросил исключение: ${clean(out.err).slice(0, 1000)}`, code: 4 };
    const s = clean(out && out.v).slice(0, ACT.evalOut);
    return { result: s, total: Number(out && out.total) || s.length, say: 'выполнил код' };
  }
  return { error: `нет такой команды: ${clean(q.cmd).slice(0, 40)}`, code: 1 };
}


/** A command request becomes an answer. @param {any} q */
async function handle(q) {
  if (!q || typeof q !== 'object' || q.v !== 1) return fail(1, 'запрос не той формы — команда и программа разных версий?');
  const id = projectFromAuth(q.auth);
  if (!id) return fail(2, 'нет доступа: команду можно вызвать только из терминала Kermach, открытого в этом проекте');
  // kermach roadmap run (t1050) goes through the same channel with the same signature: a channel of its own would repeat the key, the signature and the terminal environment. It does not need the Browser.
  if (q.cmd === 'roadmap-run') return roadmapRun(q, id);
  // kermach roadmap answer (t1393): the answer is already in the card, and the window hands it to the agent's tab.
  if (q.cmd === 'roadmap-answer') return roadmapAnswer(q, id);
  // kermach roadmap start and wave (t1423): the main session tab and a phase wave, through the same channel.
  if (q.cmd === 'roadmap-start' || q.cmd === 'roadmap-wave') return roadmapOrch(q, id);
  // kermach companion and kermach main (t1486-t1488): subcommands of the Roadmap plugin, the same channel and the same board check.
  if (q.cmd === 'roadmap-cli') return roadmapCli(q, id);
  // kermach tab list / close (t1052): the window's terminal tabs, also without the Browser.
  if (q.cmd === 'tab-list' || q.cmd === 'tab-close') return termTab(q, id);
  // kermach agent list / open (t1611): the app's agents and an agent tab with a task, without the Browser and without the Roadmap.
  if (q.cmd === 'agent-list' || q.cmd === 'agent-open') return agentCmd(q, id);
  // kermach tab buffer (t1231): the tab screen in the window against the daemon text.
  if (q.cmd === 'tab-buffer') return termBuffer(q, id);
  // kermach diag cpu (t1431): the CPU profile of the main process.
  if (q.cmd === 'diag-cpu') return require('../../dist/main/diag-cpu').cpuProfile(Number(q.sec), DATA_DIR);
  if (!settings.pluginOn('browser')) return fail(3, '«Браузер» выключен: «Настройки» → «Плагины» → «Браузер»');
  const n = busy.get(id) || 0;
  if (n >= LIMIT.busy) return fail(3, `занято: окно проекта уже выполняет ${n} команды kermach browser — повторите через несколько секунд`);
  busy.set(id, n + 1);
  try { return await work(q, id); } finally {
    const left = (busy.get(id) || 1) - 1;
    if (left) busy.set(id, left); else busy.delete(id);
  }
}

/** The same folder: on Windows letter case and slash direction do not matter. @param {string} a @param {string} b */
const samePath = (a, b) => {
  const n = (/** @type {string} */ s) => { const r = path.resolve(s).replace(/[\\/]+$/, ''); return process.platform === 'win32' ? r.toLowerCase() : r; };
  return n(a) === n(b);
};

/** Folder a is folder b or lies inside it (t1619). @param {string} a @param {string} b */
const inFolder = (a, b) => {
  const r = path.relative(path.resolve(b), path.resolve(a));
  return !r || (r !== '..' && !r.startsWith(`..${path.sep}`) && !path.isAbsolute(r));
};

/** The command's folder is in the terminal's project or in its copies (the folder "<project>-copies" in the project's language). @param {unknown} cwd @param {string} root */
const inProject = (cwd, root) => typeof cwd === 'string' && !!cwd && (inFolder(cwd, root) || inFolder(cwd, `${root}-копии`));

/**
 * A command that opens a tab with an agent, in a project that is not trusted: code 5, null if it may go on. The core asks at the start itself, but the Roadmap has
 * written the files of the launch by then.
 * @param {any} p the project
 */
async function untrusted(p) {
  const no = await require('../../dist/main/run-trust').refused(p.path);
  return no ? fail(5, clean(no.message).slice(0, 1000)) : null;
}

/** Refusal of a command from a folder outside the terminal's project: the task would go to the wrong project (t1611, t1621). @param {unknown} cwd @param {any} p the project */
const outsideProject = (cwd, p) => ({ ...fail(2, `нет доступа: папка ${clean(cwd).slice(0, 300)} не в проекте этого терминала «${clean(p.name).slice(0, 200)}» (${clean(p.path).slice(0, 300)})`), signed: true });

/**
 * kermach roadmap run tN (t1050): the same run of the Roadmap plugin as the Run button (card checks, t554, tier, served, "in progress").
 * The board the command found from its folder must be the board of the signature's project: a terminal of project B does not run cards of project A, code 2.
 * A run refusal is code 4 with its text.
 * @param {any} q @param {string} id project id
 */
async function roadmapRun(q, id) {
  // t703: a batch by one agent is refs (ids in order) or phase; ref is the first id or the phase, for the journal.
  const one = q.one === true;
  const refs = one && Array.isArray(q.refs) ? q.refs.filter((/** @type {unknown} */ x) => typeof x === 'string' && /^t\d{1,6}$/.test(x)).slice(0, 50) : [];
  const phase = one && typeof q.phase === 'string' && /^f\d{1,6}$/.test(q.phase) ? q.phase : '';
  const ref = one ? refs[0] || phase : typeof q.ref === 'string' && /^t\d{1,6}$/.test(q.ref) ? q.ref : '';
  if (!ref) return fail(1, one ? 'нужны номера карт или --phase fN' : 'нужен номер карты, например t12');
  const host = hostOf(id);
  const p = host ? /** @type {any} */ (projectOf(host)) : null;
  if (!p) return fail(3, 'окно проекта закрыто — откройте проект в Kermach и повторите');
  if (typeof q.board !== 'string' || !q.board || !p.path || !samePath(q.board, p.path)) {
    /** @type {Ctx} */ (ctx).log(`roadmap run ${ref}: отказ — доска не в проекте терминала (${clean(p.path).slice(0, 300)})`);
    return { ...fail(2, `нет доступа: доска ${clean(q.board).slice(0, 300)} не в проекте этого терминала «${clean(p.name).slice(0, 200)}» (${clean(p.path).slice(0, 300)})`), signed: true };
  }
  const no = await untrusted(p);
  if (no) return no;
  // t1060: --bg means a hidden tab; without the flag run takes the panel's "in background" setting.
  // from (t1126) is the source tab: only a live tab of this project, otherwise we do not pass it and the card messages go as a notification.
  let from = '';
  if (typeof q.from === 'string' && /^[\w.:-]{1,80}$/.test(q.from)) {
    const tl = await Promise.resolve(require('../../dist/main/terminals').projectTabs(id)).catch(() => null);
    if (tl && Array.isArray(tl.tabs) && tl.tabs.some((/** @type {any} */ t) => t && t.sid === q.from)) from = q.from;
    else /** @type {Ctx} */ (ctx).log(`roadmap run ${ref}: вкладка-источник ${q.from} не из проекта — сообщения карты пойдут уведомлением`);
  }
  // t1358: --credits means a tab on API credits; the Roadmap checks the key and the agent itself.
  const opt = { ...(q.bg === true ? { bg: true } : {}), ...(from ? { from } : {}), ...(q.credits === true && !one ? { credits: true } : {}) };
  const bridge = require('../../dist/main/plugin-bridge');
  const r = one ? await bridge.callFor(id, 'roadmap', 'runOne', [refs, phase, opt])
    : await bridge.callFor(id, 'roadmap', 'run', [ref, opt]);
  const str = (/** @type {unknown} */ v) => clean(v).slice(0, 300);
  const skip = (/** @type {any} */ s) => Array.isArray(s) ? s.map((x) => `${x.id} — ${x.why}${x.st ? ` (${x.st})` : ''}`).join(', ') : s;
  if (!r || 'error' in r) return fail(r && r.closed ? 3 : 4, r ? `${String(r.error)}${r.skipped && r.skipped.length ? `; пропущены: ${skip(r.skipped)}` : ''}` : 'нет ответа');
  const l = r.launch || {};
  if (one) {
    return { ok: true, project: clean(p.name).slice(0, 200), ref: str((r.ids || []).join(', ')), sid: str(r.session && r.session.sid), agent: str(l.agent), model: str(l.model), effort: str(l.effort),
      skipped: str(skip(r.skipped)), warn: str(r.warn),hidden: !!r.hidden, log: str(r.log) };
  }
  return { ok: true, project: clean(p.name).slice(0, 200), ref, sid: str(r.session && r.session.sid), agent: str(l.agent), model: str(l.model), effort: str(l.effort),
    skipped: str(r.skipped), warn: str(r.warn), hidden: !!r.hidden, log: str(r.log) };
}

/**
 * kermach roadmap answer tN (t1393): the command itself wrote the answer; here it is delivered to the agent's tab with the answer command of the Roadmap plugin.
 * The board is the project's of the terminal signature, as for roadmapRun. The result is sent and sid, or sent: false and why.
 * @param {any} q @param {string} id project id
 */
async function roadmapAnswer(q, id) {
  const ref = typeof q.ref === 'string' && /^t\d{1,6}$/.test(q.ref) ? q.ref : '';
  if (!ref || typeof q.text !== 'string' || typeof q.head !== 'string') return fail(1, 'нужны номер карты, текст и раздел ответа');
  const host = hostOf(id);
  const p = host ? /** @type {any} */ (projectOf(host)) : null;
  if (!p) return fail(3, 'окно проекта закрыто');
  if (typeof q.board !== 'string' || !q.board || !p.path || !samePath(q.board, p.path)) return { ...fail(2, `нет доступа: доска ${clean(q.board).slice(0, 300)} не в проекте этого терминала`), signed: true };
  const r = await require('../../dist/main/plugin-bridge').callFor(id, 'roadmap', 'answer', [ref, q.text.slice(0, 20000), { head: q.head.slice(0, 200), sha1: String(q.sha1 || '').slice(0, 40), from: q.from === 'session' ? 'session' : '' }]);
  if (!r || 'error' in r) return fail(r && r.closed ? 3 : 4, r ? String(r.error) : 'нет ответа');
  const a = r.agent || {};
  // t2021: unsure means the daemon did not answer the write in time, and whether the answer arrived is unknown: the command will not say that nothing was sent to the agent.
  return { ok: true, sent: !!a.sent, wasAsk: !!a.wasAsk, waiting: !!a.waiting, ...(a.unsure ? { unsure: true } : {}), sid: clean(a.sid || '').slice(0, 80), why: clean(a.why || '').slice(0, 300) };
}

/** The reasons a wave skipped a card, in words (t1423), like WHY in the Roadmap window. */
const WAVE_WHY = { human: 'нужен человек', draft: 'черновик', inbox: 'во «Входящих»', running: 'уже запущена', wave: 'уже в другой волне', phase: 'не в этой фазе', status: 'статус' };
/**
 * kermach roadmap start and wave fN (t1423): start of the Roadmap plugin is the main session tab (A2, D8), wave is a phase wave in the "all" mode (E, 2.1).
 * The board is the project's of the terminal signature, as for roadmapRun. "Already open" for start is not a refusal: already and the tab id. A plugin refusal is code 4 with its text.
 * @param {any} q @param {string} id project id
 */
async function roadmapOrch(q, id) {
  const start = q.cmd === 'roadmap-start';
  const phase = !start && typeof q.phase === 'string' && /^f\d{1,6}$/.test(q.phase) ? q.phase : '';
  if (!start && !phase) return fail(1, 'нужен номер фазы, например f2');
  const what = start ? 'roadmap start' : `roadmap wave ${phase}`;
  const host = hostOf(id);
  const p = host ? /** @type {any} */ (projectOf(host)) : null;
  if (!p) return fail(3, 'окно проекта закрыто — откройте проект в Kermach и повторите');
  if (typeof q.board !== 'string' || !q.board || !p.path || !samePath(q.board, p.path)) {
    /** @type {Ctx} */ (ctx).log(`${what}: отказ — доска не в проекте терминала (${clean(p.path).slice(0, 300)})`);
    return { ...fail(2, `нет доступа: доска ${clean(q.board).slice(0, 300)} не в проекте этого терминала «${clean(p.name).slice(0, 200)}» (${clean(p.path).slice(0, 300)})`), signed: true };
  }
  const no = await untrusted(p);
  if (no) return no;
  const bridge = require('../../dist/main/plugin-bridge');
  const str = (/** @type {unknown} */ v) => clean(v).slice(0, 300);
  const skip = (/** @type {any} */ s) => Array.isArray(s) ? s.map((x) => `${x.id} — ${/** @type {any} */ (WAVE_WHY)[x.why] || x.why}${x.st ? ` «${x.st}»` : ''}`).join(', ') : '';
  const project = clean(p.name).slice(0, 200);
  if (start) {
    const r = await bridge.callFor(id, 'roadmap', 'start', ['', { summary: typeof q.summary === 'string' ? q.summary.slice(0, 20000) : '' }]);
    if (r && 'error' in r && typeof r.sid === 'string' && r.sid) return { ok: true, project, already: true, sid: str(r.sid) };
    if (!r || 'error' in r) return fail(r && r.closed ? 3 : 4, r ? String(r.error) : 'нет ответа');
    const l = r.launch || {};
    return { ok: true, project, sid: str(r.session && r.session.sid), title: str(r.session && r.session.ownTitle), agent: str(l.agent), model: str(l.model), effort: str(l.effort) };
  }
  const r = await bridge.callFor(id, 'roadmap', 'wave', [phase, 'all']);
  if (!r || 'error' in r) return fail(r && r.closed ? 3 : 4, r ? `${String(r.error)}${r.skipped && r.skipped.length ? `; пропущены: ${skip(r.skipped)}` : ''}` : 'нет ответа');
  const w = r.wave || {};
  return { ok: true, project, letter: str(w.letter), ids: str((w.items || []).map((/** @type {any} */ it) => it.id).join(', ')), skipped: str(skip(w.skipped)), cut: str((r.cut || []).join(', ')) };
}

/**
 * kermach companion "topic" and kermach main (t1486-t1488): a cli command of the Roadmap plugin with the subcommand sub and arguments a.
 * The board is the project's of the terminal signature, as for roadmapRun. from is the tab it was called from: only a live tab of this project, otherwise empty.
 * The plugin answer is the output fields as they are (strings up to 2000 characters); a refusal is its code and text.
 * @param {any} q @param {string} id project id
 */
async function roadmapCli(q, id) {
  const sub = typeof q.sub === 'string' && /^[a-z-]{1,20}$/.test(q.sub) ? q.sub : '';
  if (!sub) return fail(1, 'нужна подкоманда');
  const host = hostOf(id);
  const p = host ? /** @type {any} */ (projectOf(host)) : null;
  if (!p) return fail(3, 'окно проекта закрыто — откройте проект в Kermach и повторите');
  // t1619: a companion session needs no board, and the project is taken from the terminal signature. A foreign board that is found is still a refusal.
  // A board above the project folder while the command runs inside the project is not a foreign project: the project itself has no board.
  const companion = sub === 'companion' || sub === 'companion-list' || sub === 'companion-ask';
  // t1621: no board and a folder outside the project means the terminal went into a foreign folder: the same refusal as for kermach agent open.
  if (companion && !q.board && p.path && !inProject(q.cwd, p.path)) return outsideProject(q.cwd, p);
  const free = companion && !!p.path
    && (!q.board || (typeof q.board === 'string' && typeof q.cwd === 'string' && !!q.cwd && inFolder(q.cwd, p.path) && inFolder(p.path, q.board) &&!samePath(p.path, q.board)));
  if (!free && (typeof q.board !== 'string' || !q.board || !p.path || !samePath(q.board, p.path))) {
    /** @type {Ctx} */ (ctx).log(`kermach ${sub}: отказ — доска не в проекте терминала (${clean(p.path).slice(0, 300)})`);
    return { ...fail(2, `нет доступа: доска ${clean(q.board).slice(0, 300)} не в проекте этого терминала «${clean(p.name).slice(0, 200)}» (${clean(p.path).slice(0, 300)})`), signed: true };
  }
  const no = sub === 'companion' ? await untrusted(p) : null;
  if (no) return no;
  let from = '';
  if (typeof q.from === 'string' && /^[\w.:-]{1,80}$/.test(q.from)) {
    const tl = await Promise.resolve(require('../../dist/main/terminals').projectTabs(id)).catch(() => null);
    if (tl && Array.isArray(tl.tabs) && tl.tabs.some((/** @type {any} */ t) => t && t.sid === q.from)) from = q.from;
  }
  /** @type {Record<string, string>} */
  const a = {};
  if (q.a && typeof q.a === 'object') for (const [k, v] of Object.entries(q.a)) if (/^[a-z]{1,20}$/.test(k) && (typeof v === 'string' || typeof v === 'boolean')) a[k] = typeof v === 'string' ? v.slice(0, 20000) : v ? '1' : '';
  const r = await require('../../dist/main/plugin-bridge').callFor(id, 'roadmap', 'cli', [sub, a, from]);
  if (!r || 'error' in r) return fail(r && r.closed ? 3 : r && Number.isInteger(r.code) ? r.code : 4, r ? String(r.error) : 'нет ответа');
  /** An answer string without control characters. @param {unknown} v */
  const str = (v) => clean(v).slice(0, 2000);
  /** @type {Record<string, any>} */
  const out = { ok: true, project: clean(p.name).slice(0, 200) };
  for (const [k, v] of Object.entries(r)) {
    if (!/^[a-zA-Z]{1,20}$/.test(k) || k === 'ok') continue;
    out[k] = Array.isArray(v) ? v.slice(0, 200).map((x) => (x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).map(([kk, vv]) => [kk, str(vv)])) : str(x)))
      : typeof v === 'boolean' || typeof v === 'number' ? v : str(v);
  }
  return out;
}

/**
 * kermach tab list / tab close sid [--force] (t1052): the window's terminals are known to its page (project-page.js, KermachTermTabs and KermachTermClose).
 * Closing is like the "Close terminal" button without a question; a live Claude or Codex is refused with code 4, and with force it is closed.
 * @param {any} q @param {string} id project id
 */
async function termTab(q, id) {
  const host = hostOf(id);
  const p = host ? /** @type {any} */ (projectOf(host)) : null;
  if (!host || !p) return fail(3, 'окно проекта закрыто — откройте проект в Kermach и повторите');
  const project = clean(p.name).slice(0, 200);
  if (q.cmd === 'tab-list') {
    const raw = await within(host.executeJavaScript('typeof window.KermachTermTabs === "function" ? window.KermachTermTabs() : null', false), LIMIT.wait, 'окно не ответило').catch(() => null);
    if (!Array.isArray(raw)) return fail(3, 'окно проекта ещё не готово или не отвечает — повторите через несколько секунд');
    const str = (/** @type {unknown} */ v, n = 300) => clean(v).replace(/\s+/g, ' ').slice(0, n);
    return { ok: true, project, tabs: raw.slice(0, 200).map((t) => ({ sid: str(t && t.sid, 80), kind: str(t && t.kind, 80), title: str(t && t.title), alive: !!(t && t.alive), page: !!(t && t.page), agent: !!(t && t.agent), hidden: !!(t && t.hidden) })) };
  }
  const sid = typeof q.sid === 'string' && /^[\w.:-]{1,80}$/.test(q.sid) ? q.sid : '';
  if (!sid) return fail(1, 'нужен номер вкладки из kermach tab list');
  const r = await within(host.executeJavaScript(`typeof window.KermachTermClose === "function" ? window.KermachTermClose(${JSON.stringify(sid)}, ${q.force === true}) : null`, true), ACT.load, 'окно не закрыло вкладку за 15 с').catch((e) => ({ error: String(e && e.message || e), code: 3 }));
  if (!r || typeof r !== 'object') return fail(3, 'окно проекта ещё не готово или не отвечает — повторите через несколько секунд');
  if (!r.ok) return fail([3, 4].includes(r.code) ? r.code : 4, clean(r.error).slice(0, 500));
  /** @type {Ctx} */ (ctx).log(`tab close ${sid}${q.force === true ? ' --force' : ''}: закрыта`);
  return { ok: true, project, sid, title: clean(r.title).slice(0, 300) };
}

/**
 * kermach agent list and kermach agent open name "task" (t1611): the project comes from the terminal signature, and the core opens the tab.
 * A working folder outside the project and its copies (the folder "<project>-copies" in the project's language) is refused: the task would go to the wrong project.
 * @param {any} q @param {string} id project id
 */
async function agentCmd(q, id) {
  const agents = require('../../dist/main/agents');
  const list = await agents.listAsync();
  // t1760: from is the tab the call came from (KERMACH_TAB_KEY): the task will not go into it. The client declares the id, and it only excludes the tab from the choice.
  const from = typeof q.from === 'string' && /^[\w.:-]{1,80}$/.test(q.from) ? q.from : '';
  /** @type {Record<string, string>} */
  const opened = q.cmd === 'agent-list' ? await require('../../dist/main/terminals').taskTabsOf(id, from).catch(() => ({})) : {};
  const out = (/** @type {any} */ a) => {
    const tab = opened[agents.kindOfAgent(a)];
    return { id: clean(a.id).slice(0, 80), title: clean(a.title).slice(0, 200), found: !!a.found, enabled: !!a.enabled, prompt: agents.promptFlag(a.id) !== false, ...(tab ? { tab: clean(tab).slice(0, 80) } : {}) };
  };
  if (q.cmd === 'agent-list') return { ok: true, agents: list.map(out) };
  const name = typeof q.name === 'string' ? q.name.trim() : '';
  const text = typeof q.text === 'string' ? q.text : '';
  if (!text.trim()) return fail(1, 'нужно задание: kermach agent open <имя> "задание"; вкладка не открыта');
  if (text.includes('\0')) return fail(1, 'в задании нулевой знак: такой текст агенту не передать; вкладка не открыта');
  const ready = list.filter((a) => a.found && a.enabled).map((a) => a.id).join(', ');
  const a = list.find((x) => x.id === name);
  if (!a) return fail(1, `агента «${clean(name).slice(0, 80)}» нет. Сейчас можно: ${ready}. Весь список — kermach agent list`);
  if (!a.found) return fail(1, `${a.id} не установлен. Сейчас можно: ${ready}`);
  if (!a.enabled) return fail(1, `${a.id} выключен: включите его в «Настройках» → «Агенты». Сейчас можно: ${ready}`);
  const host = hostOf(id);
  const own = host ? /** @type {any} */ (projectOf(host)) : null;
  if (!own) return fail(3, 'окно проекта закрыто — откройте проект в Kermach и повторите');
  const bridge = require('../../dist/main/plugin-bridge');
  const p = bridge.projectNow(own);
  if (!inProject(q.cwd, p.path)) return outsideProject(q.cwd, p);
  const no = await untrusted(p);
  if (no) return no;
  const r = await require('../../dist/main/terminals').openAgentTask(p, a.id, text, { cli: true, fresh: q.fresh === true, from });
  if (!r || 'error' in r) return fail(r && 'code' in r && r.code === 5 ? 5 : 4, r ? clean(r.error).slice(0, 1000) : 'нет ответа');
  // kermach tab list asks the window page, which learns about the tab later than the core answers: the id is printed when the list already sees it.
  const inList = `typeof window.KermachTermTabs === "function" && window.KermachTermTabs().some((t) => t && t.sid === ${JSON.stringify(String(r.session.sid))})`;
  let listed = false;
  for (const end = Date.now() + 10000; !listed && Date.now() < end;) {
    listed = await within(/** @type {any} */ (host).executeJavaScript(inList, false), LIMIT.wait, 'окно не ответило').catch(() => false) === true;
    if (!listed) await new Promise((ok) => setTimeout(ok, 200));
  }
  /** @type {Ctx} */ (ctx).log(`kermach agent open ${a.id}: вкладка ${r.session.sid}, задание ${text.length} знаков, ${r.how}`);
  return { ok: true, project: clean(p.name).slice(0, 200), sid: clean(r.session.sid).slice(0, 80), title: clean(r.session.ownTitle || r.session.title).slice(0, 300), agent: a.id, how: clean(r.how).slice(0, 300), ...(r.reused ? { reused: true } : {}), ...(r.seen === false ? { unseen: true } : {}), ...(listed ? {} : { unlisted: true }) };
}

/**
 * kermach tab buffer [sid] (t1231): the visible xterm rows of the tab in the window (KermachTermBuffer in project-page.js) and the daemon's read text right after.
 * Row numbers differ between the window and the daemon: on attach the window takes a snapshot, so its history is shorter, and the daemon trims empty lines at the end.
 * So the window rows are laid against the tail of the daemon text with the shift at which most rows match; trailing spaces do not count.
 * Only diverging rows are returned, with the window's cells (character, code, width); the daemon has only text.
 * @param {any} q @param {string} id project id
 */
async function termBuffer(q, id) {
  const host = hostOf(id);
  if (!host || !projectOf(host)) return fail(3, 'окно проекта закрыто — откройте проект в Kermach и повторите');
  const sid = typeof q.sid === 'string' && /^[\w.:-]{1,80}$/.test(q.sid) ? q.sid : '';
  if (!sid) return fail(1, 'нужен номер вкладки из kermach tab list');
  /** @type {any} */
  const win = await within(host.executeJavaScript(`typeof window.KermachTermBuffer === "function" ? window.KermachTermBuffer(${JSON.stringify(sid)}) : null`, false), LIMIT.wait, 'окно не ответило').catch(() => null);
  if (!win || typeof win !== 'object') return fail(3, 'окно проекта ещё не готово или не отвечает — повторите через несколько секунд');
  if (!win.ok) return fail([3, 4].includes(win.code) ? win.code : 4, clean(win.error).slice(0, 500));
  const d = await require('../../dist/main/terminals').readTab(id, sid, 'text');
  if (!d || 'error' in d) return fail(4, `демон не отдал текст вкладки: ${clean(d && d.error).slice(0, 300)}`);
  const trim = (/** @type {unknown} */ s) => String(s == null ? '' : s).replace(/\s+$/, '');
  const dl = d.text.split('\n');
  const wl = (Array.isArray(win.lines) ? win.lines : []).map((/** @type {any} */ l) => ({ ...l, t: trim(l.text) }));
  const rows = wl.length;
  // The shift: window row y corresponds to daemon line off + y. The search goes from "the screen entirely below the daemon text" to a hundred lines above the tail.
  let best = -1;
  let off = Math.max(0, dl.length - rows);
  for (let o = Math.max(0, dl.length - rows - 100); o <= dl.length; o++) {
    let same = 0;
    for (let y = 0; y < rows; y++) if (wl[y].t === trim(dl[o + y])) same++;
    if (same > best || (same === best && o > off)) { best = same; off = o; }
  }
  const diff = [];
  for (let y = 0; y < rows && diff.length < 200; y++) {
    const dt = trim(dl[off + y]);
    if (wl[y].t === dt) continue;
    // Cells only where the text diverges and for non-ASCII characters: the rest is visible from the text.
    const cells = (wl[y].cells || []).filter((/** @type {any[]} */ c) => (c[1] || ' ') !== (dt[c[0]] || ' ') || !/^[ -~]?$/.test(c[1]) || c[3] !== 1).slice(0, 300);
    diff.push({ y, win: clean(wl[y].text).slice(0, 2000), daemon: clean(dt).slice(0, 2000), cells: cells.map((c) => [c[0], clean(c[1]), c[2], c[3]]) });
  }
  return { ok: true, sid, kind: clean(win.kind).slice(0, 80), title: clean(win.title).slice(0, 300), state: clean(win.state).slice(0, 40), cols: win.cols, rows: win.rows, type: clean(win.type),
    baseY: win.baseY, viewportY: win.viewportY, length: win.length, cursor: win.cursor, daemonLines: dl.length, offset: off, same: best, diff,
    screen: wl.map((/** @type {any} */ l) => clean(l.text).slice(0, 2000)) };
}

/** A request with a verified signature becomes an answer. @param {any} q @param {string} id project id */
async function work(q, id) {
  const c = /** @type {Ctx} */ (ctx);
  const host = hostOf(id);
  const p = host ? projectOf(host) : null;
  const project = p ? clean(p.name).slice(0, 200) : '';
  // Project bookmarks (t881) need no "For the agent" mark: the agent needs the admin address. The project window is not needed: the list lives in the main process.
  // A bookmark in a folder (t1959): the name "Folder / bookmark" and a folder field, so the agent sees how the person arranged the bookmarks; without a folder the answer is as before.
  // The folders as a list (t1960), empty ones too: the agent puts bookmarks into them by name.
  const marksOut = () => ({
    marks: marks.list(id).map((m) => {
      const folder = clean(marks.folderName(id, m.folder)).slice(0, 100);
      const title = clean(m.title).slice(0, 300);
      // Previous addresses (t1974): when the agent changes an address, the old one is visible in the list and the person can restore it.
      const old = (m.old || []).map((o) => ({ url: clean(o.url).slice(0, 4096), at: clean(o.at).slice(0, 30) }));
      const base = folder ? { title: `${folder} / ${title}`, url: clean(m.url).slice(0, 4096), folder } : { title, url: clean(m.url).slice(0, 4096) };
      return old.length ? { ...base, old } : base;
    }),
    folders: marks.state(id).folders.map((f) => ({ name: clean(f.name).slice(0, 100), count: marks.list(id).filter((m) => m.folder === f.id).length })),
  });
  if (q.cmd === 'marks') return { ok: true, project, ...marksOut() };
  // The agent changes bookmarks (t1960, marks.agentChange): add, edit, move, one change at a time. Deleting is not allowed: there is no command,
  // and kermach.js answers delete with a refusal. The project window is not needed: open windows get the new list by broadcast from marks.set.
  if (q.cmd === 'marks-add' || q.cmd === 'marks-edit' || q.cmd === 'marks-move') {
    const str = (/** @type {unknown} */ v) => (typeof v === 'string' ? v : undefined);
    const r = marks.agentChange(id, { op: q.cmd.slice(6), target: str(q.target), name: str(q.name), url: str(q.url), folder: str(q.folder), before: str(q.before), root: q.root === true });
    if (!r.ok) return fail(r.code, r.error);
    // The journal gets no address: admin addresses are not needed in the journal (marks.js keeps them out of the project folder for the same reason).
    c.log(`браузер: команда kermach — ${q.cmd} в закладках проекта ${id}`);
    return { ok: true, project, say: clean(r.say).slice(0, 2000), ...marksOut() };
  }
  // kermach browser open (t1953) is handled before the tab list: the project's first tab is the main case. The permission is checked before the window: without it the answer is always a refusal.
  if (q.cmd === 'open') return openTab(q, id, host, project);
  if (!host) return fail(3, 'окно проекта закрыто — откройте проект в Kermach, и вкладки браузера снова будут видны');
  const tabs = await tabsOf(host);
  if (!tabs) return fail(3, 'окно проекта ещё не готово или не отвечает — повторите через несколько секунд');
  // With no tabs the code is non-zero for the list too: the agent sees from the code that there is nothing to look at (brief t381).
  if (!tabs.length) return fail(3, `во встроенном браузере проекта${project ? ` «${project}»` : ''} нет вкладок — откройте сайт: «+» → «Браузер»`);
  if (q.cmd === 'tabs') return { ok: true, project, tabs };
  if (q.cmd === 'close') return closeTab(q, host, project, tabs);
  const want = q.tab === undefined || q.tab === null ? 0 : Number(q.tab);
  const acts = ACTS.has(q.cmd);
  // shot --full (t1963) scrolls the page and hides headers: the site receives events, so this is an action. The tab is chosen as for actions,
  // only with "For the agent" (decision of the main session 16.11). To allow --full on all tabs again, use this line: const agentOnly = acts;
  const agentOnly = acts || (q.cmd === 'shot' && q.full === true);
  /** @type {Tab | undefined} */
  let tab;
  if (agentOnly) {
    // An action (t382) works only in a tab the user gave to the agent ("For the agent" on the tab). Without --tab it is the only given tab.
    const given = tabs.filter((t) => t.agent);
    if (want) {
      tab = tabs.find((t) => t.n === want);
      if (tab && tab.human) return refuseHuman(q, tab.n);
      if (tab && !tab.agent) return fail(5, `вкладка ${want} не отдана агенту — попросите включить «Агенту» на этой вкладке браузера`);
    } else if (!given.length) return fail(5, 'ни одна вкладка не отдана агенту — попросите включить «Агенту» на вкладке браузера, в которой действовать');
    else if (given.length > 1) return fail(1, `агенту отданы вкладки ${given.map((t) => t.n).join(', ')} — укажите, в какой действовать: --tab N`);
    else tab = given[0];
  } else tab = want ? tabs.find((t) => t.n === want) : tabs.find((t) => t.active && t.guest) || tabs.find((t) => t.guest);
  if (!tab) return fail(1, want ? `нет вкладки ${want}: вкладок ${tabs.length}, список — kermach browser tabs` : 'во всех вкладках браузера пусто — откройте адрес');
  if (tab.human) return refuseHuman(q, tab.n);
  const g = guestIn(host, tab.guest);
  if (!g) return fail(3, `во вкладке ${tab.n} нет страницы — в ней не открыт адрес`);
  // The tab icon blinks while a command runs (t1961, window.js KermachBrowserBusy): the start is here, the end comes after the answer or a refusal.
  // The window runs calls in order, so the end cannot overtake the start. The window counts the turn-off delay from the end: a long action does not turn the icon off.
  const mark = (/** @type {boolean} */ on) => host.executeJavaScript(`typeof window.KermachBrowserBusy === "function" && window.KermachBrowserBusy(${g.id}, ${on})`, false).catch(() => {});
  mark(true);
  try {
    return await inTab(q, c, host, project, tabs, tab, g, acts, p && typeof /** @type {any} */ (p).path === 'string' ? /** @type {any} */ (p).path : '');
  } finally {
    mark(false);
  }
}

/**
 * A command in a site tab (part of work: the tab is chosen and the guest exists). Separate, so the end of the blinking (t1961) comes after any outcome.
 * @param {any} q @param {Ctx} c @param {import('electron').WebContents} host @param {string} project @param {Tab[]} tabs @param {Tab} tab
 * @param {import('electron').WebContents} g @param {boolean} acts @param {string} root the project folder
 */
async function inTab(q, c, host, project, tabs, tab, g, acts, root) {
  const head = { ok: true, project, tab: { ...tab, url: clean(g.getURL()).slice(0, 4096), title: clean(g.getTitle()).replace(/\s+/g, ' ').slice(0, 300) }, count: tabs.length };
  if (acts) {
    // We ask the window for the mark again before every code run in the page: the user could have removed it while the command was running.
    const still = async () => {
      const now = await tabsOf(host);
      const t = now && now.find((x) => x.guest === tab.guest);
      return !t || !t.agent ? 'вкладку забрали у агента — «Агенту» на ней выключен; попросите включить снова' : offSite(t, g.getURL());
    };
    const off = offSite(tab, g.getURL());
    if (off) return fail(5, off);
    const r = await act(q, g, still, tab, root).catch((/** @type {any} */ err) => ({ error: `${clean(err.message || err)}`.slice(0, 500), code: Number.isInteger(err.code) ? err.code : 4 }));
    if ('error' in r) return fail(r.code || 4, r.error);
    // A line next to the tab address: the user sees what the agent is doing.
    host.executeJavaScript(`typeof window.KermachBrowserAct === "function" && window.KermachBrowserAct(${g.id}, ${JSON.stringify(r.say)})`, false).catch(() => {});
    c.log(`браузер: команда kermach — ${q.cmd} во вкладке ${tab.n}`);
    return { ...head, tab: { ...head.tab, url: clean(g.getURL()).slice(0, 4096), title: clean(g.getTitle()).replace(/\s+/g, ' ').slice(0, 300) }, ...r };
  }
  if (q.cmd === 'info') return { ...head, loading: g.isLoading() };
  if (q.cmd === 'console') {
    const box = logs.get(g.id) || { list: [], dropped: 0 };
    return { ...head, list: box.list, dropped: box.dropped };
  }
  if (q.cmd === 'text') {
    const max = Math.min(Math.max(Number(q.max) || LIMIT.text, 100), LIMIT.textMax);
    /** @type {any} */
    let r = null;
    try {
      // Its own isolated world: the page cannot fake the functions that read the text. The DOM is shared, so we read what the person sees.
      // We cut inside the page (t388): no more than max characters reach the main process, not the whole 5 MB page text.
      r = await within(pageText(g, max), LIMIT.wait, 'страница не ответила за 8 с');
    } catch (err) { return fail(4, `текст страницы не прочитан: ${clean(/** @type {any} */ (err).message || err)}`); }
    const text = clean(r && r.text).slice(0, max);
    // If not cut, the length is after cleaning (otherwise the command would report "cut" because of removed characters); if cut, the length is the one in the page.
    const total = Number(r && r.total) > max ? Number(r.total) : text.length;
    return { ...head, text, total, max };
  }
  if (q.cmd === 'shot') {
    // A site tab is usually not in view (the agent is in its terminal), and Chromium does not paint a hidden tab: for the duration of the shot the window
    // makes it visible to Chromium but transparent (window.js, KermachBrowserReveal).
    // The window counts reveals (t387): with two screenshots of one tab, the last one hides the tab. Every reveal(true) gets its own reveal(false),
    // even if the window did not answer in time: the window runs calls in order, and when it comes alive the count will settle.
    const reveal = (/** @type {boolean} */ on) => host.executeJavaScript(`typeof window.KermachBrowserReveal === "function" && window.KermachBrowserReveal(${g.id}, ${on})`, false);
    if (q.full === true) {
      // The full page height (t1963): a separate branch; the ordinary screenshot below is unchanged.
      // A tab with "For the agent" (chosen in work) but given only for its own site: scrolling on a foreign site is not allowed, as for actions.
      const off = offSite(tab, g.getURL());
      if (off) return fail(5, off);
      /** @type {Awaited<ReturnType<typeof fullShot>> | null} */
      let fx = null;
      try {
        await within(reveal(true), LIMIT.wait, 'окно программы не ответило за 8 с');
        await new Promise((r) => setTimeout(r, 300));
        fx = await fullShot(g);
      } catch (err) {
        return fail(4, `снимок всей страницы не сохранён: ${clean(/** @type {any} */ (err).message || err)}`);
      } finally {
        await within(reveal(false), 2000, '').catch(() => false);
      }
      try {
        if (!fx) return fail(4, 'снимок всей страницы не сохранён');
        const size = pngSize(fx.png);
        if (!size || !size.width || !size.height) return fail(4, 'снимок всей страницы пустой — страница ещё не нарисована, повторите через секунду');
        const file = pasteFiles.newFile();
        await fs.promises.writeFile(file, fx.png);
        c.log(`браузер: команда kermach — снимок всей страницы вкладки ${tab.n} ${size.width}×${size.height}${fx.cut ? ` (обрезано: страница ${fx.pageHeight} px)` : ''} → ${file}`);
        pasteFiles.sweep({ log: c.log });
        return { ...head, path: file, width: size.width, height: size.height, full: true, pageHeight: fx.pageHeight, shotHeight: fx.shotHeight, cut: fx.cut, maxPx: FULL.maxPx };
      } catch (err) {
        return fail(4, `снимок всей страницы не сохранён: ${clean(/** @type {any} */ (err).message || err)}`);
      }
    }
    /** @type {Electron.NativeImage} */
    let img;
    try {
      await within(reveal(true), LIMIT.wait, 'окно программы не ответило за 8 с');
      await new Promise((r) => setTimeout(r, 300));
      img = await within(g.capturePage(), LIMIT.wait, 'страница не нарисовалась за 8 с');
    } catch (err) {
      return fail(4, `снимок не сохранён: ${clean(/** @type {any} */ (err).message || err)}`);
    } finally {
      await within(reveal(false), 2000, '').catch(() => false);
    }
    try {
      if (img.isEmpty()) return fail(4, 'снимок пустой — страница ещё не нарисована, повторите через секунду');
      const file = pasteFiles.newFile();
      await fs.promises.writeFile(file, img.toPNG());
      const size = img.getSize();
      c.log(`браузер: команда kermach — снимок вкладки ${tab.n} ${size.width}×${size.height} → ${file}`);
      pasteFiles.sweep({ log: c.log });
      return { ...head, path: file, width: size.width, height: size.height };
    } catch (err) {
      return fail(4, `снимок не сохранён: ${clean(/** @type {any} */ (err).message || err)}`);
    }
  }
  return fail(1, `нет такой команды: ${clean(q.cmd).slice(0, 40)}`);
}

/** Where the person should look to turn the permission on (t1953): the "⋯" menu on the panel of any browser tab. @param {string} what */
const permWhere = (what) => `попросите человека включить: любая вкладка браузера проекта («+» → «Браузер»), меню «⋯» на её панели → «${what}»`;

/**
 * kermach browser open ADDRESS (t1953, option A of Rostislav 15.11): a new site tab at once with "For the agent" and "All sites" (t2036, Rostislav 17.11:
 * "it opens it already with all permissions"). Only if the person allowed this in the project (perms.js); the command does not change permissions.
 * --any is accepted from old hints and changes nothing. The address's site is written into the tab: if the person removes "All sites", the agent stays on that site.
 * An "only for me" tab is not opened this way: the window sets human on a person's click or on a new site window from an "only for me" tab (t1975).
 * @param {any} q @param {string} id @param {import('electron').WebContents | null} host @param {string} project
 */
async function openTab(q, id, host, project) {
  const c = /** @type {Ctx} */ (ctx);
  const pm = perms.get(id);
  const deny = (/** @type {string} */ msg) => { c.log(`браузер: команда kermach — open отклонена: ${msg}`); return fail(5, msg); };
  let href = '';
  if (typeof q.url === 'string' && q.url.length <= 4096) {
    try { const u = new URL(q.url); if (u.protocol === 'http:' || u.protocol === 'https:') href = u.href; } catch {}
  }
  if (!href) return fail(1, 'open: нужен адрес http:// или https://, до 4096 знаков');
  if (!pm.open) {
    // t2112: the project window shows the person a question with the address and an "Allow" button (window.js, KermachBrowserAskOpen).
    // Only the person's click in the window turns the permission on; from here we only show the line, passing the address as a JSON string.
    /** @type {any} */
    let a = null;
    if (host) {
      try {
        a = await within(host.executeJavaScript(`typeof window.KermachBrowserAskOpen === "function" ? window.KermachBrowserAskOpen(${JSON.stringify(href)}) : null`, false), 5000, '');
      } catch {}
    }
    if (a && a.shown) return deny(`агенту нельзя самому открывать вкладки в этом проекте — человеку показан вопрос в окне Kermach («Разрешить» включает «Агент может сам открывать вкладки», как в меню «⋯» вкладки браузера); после его «Разрешить» повторите команду`);
    return deny(`агенту нельзя самому открывать вкладки в этом проекте — ${permWhere('Агент может сам открывать вкладки')}. Или попросите открыть сайт и включить «Агенту» на вкладке`);
  }
  if (!host) return fail(3, 'окно проекта закрыто — откройте проект в Kermach и повторите');
  const before = await tabsOf(host);
  if (!before) return fail(3, 'окно проекта ещё не готово или не отвечает — повторите через несколько секунд');
  if (before.length >= 50) return fail(3, `во вкладках браузера проекта уже ${before.length} вкладок — закройте лишние`);
  /** @type {any} */
  let r = null;
  try {
    r = await within(host.executeJavaScript(`typeof window.KermachBrowserAgentOpen === "function" ? window.KermachBrowserAgentOpen(${JSON.stringify(href)}, true) : null`, false),
      15000, 'окно программы не ответило за 15 с');
  } catch (err) { return fail(4, `вкладка не открыта: ${clean(/** @type {any} */ (err).message || err)}`); }
  if (!r) return fail(3, '«Браузер» в окне проекта ещё не готов — повторите через несколько секунд');
  if (!r.ok) return fail(1, r.error === 'bad-url' ? 'open: нужен адрес http:// или https://, до 4096 знаков' : `open: ${clean(r.error).slice(0, 300)}`);
  const tabs = await tabsOf(host);
  const tab = tabs && Number(r.guest) ? tabs.find((t) => t.guest === Number(r.guest)) : null;
  if (!tab) return fail(4, 'вкладка открыта, но её номер не найден — посмотрите kermach browser tabs');
  c.log(`браузер: команда kermach — open: вкладка ${tab.n} «Агенту»${tab.any ? ', все сайты' : ''}, сайт ${tab.site}`);
  return { ok: true, project, tab: { ...tab, url: tab.url || href }, count: tabs ? tabs.length : 0 };
}

/**
 * kermach browser close [--tab N] (t1954): close a tab the agent opened itself with the open command. A person's tab is refused, code 5.
 * Without --tab it is the agent's only tab. The "opens tabs itself" permission is not needed: closing its own tab is always allowed.
 * The window checks the mark again before closing (window.js, KermachBrowserAgentClose): the person could have taken the tab back while the command was running.
 * @param {any} q @param {import('electron').WebContents} host @param {string} project @param {Tab[]} tabs
 */
async function closeTab(q, host, project, tabs) {
  const c = /** @type {Ctx} */ (ctx);
  const deny = (/** @type {number} */ n, /** @type {string} */ msg) => { c.log(`браузер: команда kermach — close отклонена, вкладка ${n}: ${msg}`); return fail(5, msg); };
  const want = q.tab === undefined || q.tab === null ? 0 : Number(q.tab);
  /** @type {Tab | undefined} */
  let tab;
  if (want) {
    tab = tabs.find((t) => t.n === want);
    if (!tab) return fail(1, `нет вкладки ${want}: вкладок ${tabs.length}, список — kermach browser tabs`);
  } else {
    const mine = tabs.filter((t) => t.byAgent);
    if (!mine.length) return fail(5, 'нет вкладок, которые открыл агент командой kermach browser open — закрыть можно только такие');
    if (mine.length > 1) return fail(1, `агент открыл вкладки ${mine.map((t) => t.n).join(', ')} — укажите, какую закрыть: --tab N`);
    tab = mine[0];
  }
  if (tab.human) return deny(tab.n, `вкладка ${tab.n} открыта «только для меня» — её закрывает только человек`);
  if (!tab.byAgent) return deny(tab.n, `вкладку ${tab.n} открыл не агент или человек забрал её себе — закрыть её может только человек. Агент закрывает только вкладки, которые открыл сам командой kermach browser open`);
  if (!tab.guest) return fail(4, `во вкладке ${tab.n} нет страницы — закрыть не удалось`);
  /** @type {any} */
  let r = null;
  try {
    r = await within(host.executeJavaScript(`typeof window.KermachBrowserAgentClose === "function" ? window.KermachBrowserAgentClose(${tab.guest}) : null`, false),
      LIMIT.wait, 'окно программы не ответило за 8 с');
  } catch (err) { return fail(4, `вкладка не закрыта: ${clean(/** @type {any} */ (err).message || err)}`); }
  if (!r) return fail(3, '«Браузер» в окне проекта ещё не готов — повторите через несколько секунд');
  if (!r.ok && r.error === 'not-agent') return deny(tab.n, `вкладку ${tab.n} человек забрал себе — закрыть её может только он`);
  if (!r.ok) return fail(4, `вкладки ${tab.n} уже нет — посмотрите kermach browser tabs`);
  const url = clean(r.url).slice(0, 4096) || tab.url;
  c.log(`браузер: команда kermach — close: закрыта вкладка ${tab.n}, которую открыл агент`);
  const left = await tabsOf(host);
  return { ok: true, project, tab: { ...tab, url }, count: left ? left.length : tabs.length - 1 };
}

/** The command channel. One per process; if it is taken, a journal line is written and the command answers that the app does not respond. @param {Ctx} c @param {typeof projectOf} of */
function start(c, of) {
  if (ctx) return;
  ctx = c;
  projectOf = of;
  if (process.platform !== 'win32') { try { fs.unlinkSync(SOCK); } catch {} }
  listen(SOCK, onConn);
  // The channel from before t1307 (Windows): tabs opened before the rename remember it in TERMINALUS_BROWSER_PIPE. The signature is the same, since the key is in the data folder.
  if (LEGACY_SOCK) listen(LEGACY_SOCK, onConn);
}

/** The channel from before t1307, next to the old daemon channel; empty if there is none (not Windows, a check's own channel, a portable copy). */
const LEGACY_SOCK = process.platform === 'win32' && LEGACY_PIPE ? `${LEGACY_PIPE}-browser` : '';

/** @param {string} sock @param {(s: net.Socket) => void} onConn */
function listen(sock, onConn) {
  const c = /** @type {Ctx} */ (ctx);
  const server = net.createServer(onConn);
  // No more than LIMIT.conns connections at once: the server closes extra ones, and the command reports that there is no connection.
  server.maxConnections = LIMIT.conns;
  server.on('error', (err) => c.log(`браузер: канал команды kermach ${sock} не открыт: ${err}`));
  server.listen(sock, () => {
    if (process.platform !== 'win32') { try { fs.chmodSync(sock, 0o600); } catch {} }
    c.log(`браузер: команда kermach слушает ${sock}`);
  });
}

/** One command connection. @param {net.Socket} sock */
function onConn(sock) {
    const c = /** @type {Ctx} */ (ctx);
    let buf = '';
    let done = false;
    sock.setEncoding('utf8');
    // Idle time of 60 s: longer than the worst action (about 55 s: window 8 s + load wait 15 s + mark 8 s + page 8 s + navigation 15.6 s).
    sock.setTimeout(60000, () => sock.destroy());
    // A deadline for the whole request line (t388): byte-by-byte pieces do not extend the idle time. The command writes the line right after connecting.
    const slow = setTimeout(() => { if (!done) sock.destroy(); }, LIMIT.reqMs);
    sock.on('close', () => clearTimeout(slow));
    sock.on('error', () => {});
    sock.on('data', (d) => {
      if (done) return;
      buf += d;
      if (buf.length > LIMIT.req) { done = true; sock.end(`${JSON.stringify(fail(1, 'запрос слишком большой'))}\n`); return; }
      const nl = buf.indexOf('\n');
      if (nl < 0) return;
      done = true;
      clearTimeout(slow);
      let q = null;
      try { q = JSON.parse(buf.slice(0, nl)); } catch {}
      handle(q).catch((err) => fail(4, `ошибка программы: ${err}`)).then((r) => {
        if (!r.ok && r.code === 2 && !r.signed) c.log(`браузер: команда kermach — отказ (${q && typeof q.auth === 'string' ? 'подпись не та' : 'без подписи'})`);
        if (!sock.destroyed) sock.end(`${JSON.stringify(r)}\n`);
      });
    });
}

module.exports = { start, watch, markHuman, envFor, hintArgs, hintText, HINT, SOCK, BIN };
