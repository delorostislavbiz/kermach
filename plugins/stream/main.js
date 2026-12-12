// @ts-check
// The "Stream scene" plugin (t1589), the main part on the shared plugin bridge (main\plugin-bridge.js).
// It reads the project board (.kermach\roadmap, plugins\roadmap\board.js read and watch) and serves it on 127.0.0.1:
//   GET /board.json is a board snapshot; GET /events is a Server-Sent Events stream: board (the whole snapshot on connect
//   and after changes) and change (what changed: a card appeared, changed status, agent or phase, or vanished).
// Read-only: it writes nothing into the board and tabs. Outward it gives the number, title, status, agent and phase.
// There are no card texts, prompts, paths or fields like model and files here: snapshot takes only those fields.
// GET / is the scene itself (scene.html next to it, t1590): the Kermach language is substituted into the page, and it takes data only from /events.
// The port is settings.port (47821 by default); if it is taken, the next 9, then any free one. The address goes as a line in the journal.
// Project choice (t1596): GET /projects lists Kermach projects with a board (only the number and name); ?project=<number> on /, /board.json,
//   /events selects that project's board; a number not in the list gives 404. One server for all windows with the plugin (hub below).
const fs = require('fs');
const path = require('path');
const http = require('http');
const board = require('../roadmap/board');

const PORT = 47821;
const TRIES = 10;
const HOST = '127.0.0.1';
const LANGS = ['ru', 'uk', 'en', 'de'];
const SCENE = path.join(__dirname, 'scene.html');

/** The scene language: ru, uk, en, de; anything else is en, and empty is ru (as in Kermach: '' means Russian). @param {any} v */
const langOf = (v) => { const l = String(v || '').toLowerCase().slice(0, 2); return !l ? 'ru' : LANGS.includes(l) ? l : 'en'; };

/** The scene page in a language. It is read from disk on every request, so an edit is visible without a restart. @param {string} lang */
function scenePage(lang) {
  return fs.readFileSync(SCENE, 'utf8').replace('__KERMACH_LANG__', langOf(lang));
}

/** A string without line breaks and no longer than n characters. @param {any} v @param {number} [n] */
const clean = (v, n = 200) => scrub(String(v == null ? '' : v).replace(/[\r\n\t]+/g, ' ')).trim().slice(0, n);

/** The system user name: it must not appear on the scene. */
const USER = (() => { try { return String(require('os').userInfo().username || ''); } catch { return ''; } })();
const USER_RE = USER.length >= 3 ? new RegExp(`(?<![\\p{L}\\p{N}_])${USER.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}_])`, 'giu') : null;

/** Paths to personal folders and the user name become an ellipsis (t1593). It does not touch project file names (main.js). @param {string} s */
function scrub(s) {
  let r = s
    .replace(/(?<![\p{L}\p{N}])[A-Za-z]:[\\/][^\s"'<>|*?]*/gu, '…')
    .replace(/\\\\[^\s\\/"'<>|]+[\\/][^\s"'<>|]*/g, '…')
    .replace(/%[A-Za-z_][A-Za-z0-9_]*%(?:[\\/][^\s"'<>|]*)?/g, '…')
    .replace(/\/(?:Users|home)\/[^\s"'<>|]*/g, '…')
    .replace(/(^|[\s("'])~[\\/][^\s"'<>|]*/g, '$1…');
  if (USER_RE) r = r.replace(USER_RE, '…');
  return r.replace(/…(?:\s*…)+/g, '…');
}

/**
 * @typedef {{ id: string, title: string, status: string, agent: string, phase: string }} StreamCard
 * @typedef {{ id: string, title: string, status: string }} StreamPhase
 * @typedef {{ phases: StreamPhase[], cards: StreamCard[], at: number }} StreamBoard
 */

/**
 * The card files to watch on every round (pin in board.watch): watch checks mtime in batches of 50 files per 500 ms,
 * and on a board of 1600 files an edit of a "cold" card would be noticed after ~16 s (t1589, round 1). This includes all cards of unclosed phases
 * (and "done" ones, since the reviewer returns them to work) and all not-"done" cards outside phases. These are dozens of files, not the whole board.
 * @param {ReturnType<typeof board.read>} b
 */
function pinOf(b) {
  const open = new Set(b.phases.filter((p) => p.status !== 'готова').map((p) => p.id));
  return b.cards.filter((c) => c.status !== 'готово' || open.has(c.phase)).map((c) => c.file);
}

/** The last pin list: updated by every snapshot. @type {Map<string, string[]>} */
const pins = new Map();

/** A board snapshot for the scene: only allowed fields. @param {string} project @returns {StreamBoard} */
function snapshot(project) {
  const b = board.read(project);
  pins.set(project, pinOf(b));
  return {
    phases: b.phases.map((p) => ({ id: clean(p.id, 16), title: clean(p.title), status: clean(p.status, 40) })),
    cards: b.cards.map((c) => ({ id: clean(c.id, 16), title: clean(c.title), status: clean(c.status, 40), agent: clean(c.agent, 40), phase: clean(c.phase, 16) })),
    at: Date.now(),
  };
}

/** The changes between two snapshots. @param {StreamBoard} a @param {StreamBoard} b */
function diff(a, b) {
  /** @type {any[]} */
  const out = [];
  const was = new Map(a.cards.map((c) => [c.id, c]));
  for (const c of b.cards) {
    const o = was.get(c.id);
    was.delete(c.id);
    if (!o) { out.push({ kind: 'card-added', ...c }); continue; }
    for (const k of /** @type {const} */ (['status', 'agent', 'phase', 'title'])) {
      if (o[k] !== c[k]) out.push({ kind: `card-${k}`, id: c.id, title: c.title, from: o[k], to: c[k] });
    }
  }
  for (const o of was.values()) out.push({ kind: 'card-removed', id: o.id, title: o.title });
  const ph = new Map(a.phases.map((p) => [p.id, p]));
  for (const p of b.phases) {
    const o = ph.get(p.id);
    ph.delete(p.id);
    if (!o) out.push({ kind: 'phase-added', ...p });
    else if (o.status !== p.status || o.title !== p.title) out.push({ kind: 'phase-changed', id: p.id, title: p.title, from: o.status, to: p.status });
  }
  for (const o of ph.values()) out.push({ kind: 'phase-removed', id: o.id, title: o.title });
  return out;
}

/** The project number from a path, like projectId in main\projects.js: the sha1 of the lowercase path, 12 characters. @param {string} dir */
const idOf = (dir) => require('crypto').createHash('sha1').update(path.resolve(dir).toLowerCase()).digest('hex').slice(0, 12);

/** @typedef {{ id: string, name: string, path: string }} StreamProject */

/**
 * Kermach projects with a board (.kermach\roadmap), by only reading projects.json from the Kermach data folder (t1596).
 * We do not call projects.load here: it may rewrite the file (migrate the version, set aside a corrupted one). If the file cannot be read, the list is empty.
 * Version 1 (only path) takes the number and name from the path, like fromV1 in projects.js.
 * @param {string} kermachDir @returns {StreamProject[]}
 */
function readProjects(kermachDir) {
  /** @type {any} */
  let raw;
  try { raw = JSON.parse(fs.readFileSync(path.join(kermachDir, 'projects.json'), 'utf8')); } catch { return []; }
  /** @type {StreamProject[]} */
  const out = [];
  for (const p of (raw && Array.isArray(raw.projects) ? raw.projects : [])) {
    if (!p || typeof p.path !== 'string' || !p.path) continue;
    const id = raw.v === 2 && typeof p.id === 'string' && p.id ? p.id : idOf(p.path);
    if (out.some((x) => x.id === id)) continue;
    let has = false;
    try { has = fs.statSync(path.join(p.path, '.kermach', 'roadmap')).isDirectory(); } catch { /* no board */ }
    if (has) out.push({ id, name: typeof p.name === 'string' && p.name ? p.name : path.basename(p.path) || id, path: p.path });
  }
  return out;
}

/**
 * The scene server. A probe without Electron starts it too.
 * project is the folder of "its own" project (the old call t1589, t1590): without ?project in the address, its board and scene are served.
 * list is all projects that can be chosen (t1596); without list, the choice is only from its own project.
 * home is the project number for an address without ?project, when it has none or it is closed (the main part: the project of the first live window).
 * An address without ?project: if the list has one project, its scene at once (an old OBS address does not break); if more than one, the choice page.
 * ?project=<number> serves only the board of a project from the list; a number not in the list gives 404 (a path from the request is never taken).
 * lang is the scene language (the lang field of Kermach settings) or a function that returns it; setLang changes it on the fly.
 * @param {{ project?: string, id?: string, name?: string, list?: () => StreamProject[], home?: () => string, port?: number, lang?: string | (() => string), log?: (m: string) => void }} o
 * @returns {Promise<{ port: number, url: string, close: () => void, setLang: (l: string) => void }>}
 */
async function serve(o) {
  const log = o.log || (() => {});
  /** @type {StreamProject | null} */
  const own = o.project ? { id: o.id || idOf(o.project), name: o.name || path.basename(path.resolve(o.project)), path: o.project } : null;
  let lang = typeof o.lang === 'string' ? o.lang : '';
  const langNow = () => (typeof o.lang === 'function' ? o.lang() : lang);
  let cache = { at: 0, /** @type {StreamProject[]} */ list: [] };
  /** The project list: its own and from list, without repeats. It is read no more often than once per 2 s. */
  const projects = () => {
    if (Date.now() - cache.at < 2000) return cache.list;
    /** @type {StreamProject[]} */
    let more = [];
    try { more = o.list ? o.list() : []; } catch (e) { log(`список проектов не прочитан: ${e instanceof Error ? e.message : e}`); }
    const list = own ? [own, ...more.filter((p) => p.id !== own.id)] : more.slice();
    cache = { at: Date.now(), list };
    return list;
  };
  /** A project by the number from the request: only an exact match with the list. @param {string} id */
  const find = (id) => projects().find((p) => p.id === id) || null;
  /** The project for an address without ?project: if the list has one, that one; otherwise its own or home; null means show the choice. @param {boolean} page */
  const fallback = (page) => {
    const list = projects();
    if (list.length === 1) return list[0];
    if (page && list.length > 1) return null;
    if (own) return own;
    const h = o.home ? o.home() : '';
    return (h && find(h)) || list[0] || null;
  };

  /** Boards by project number: the snapshot, the watching and the /events subscribers. @type {Map<string, { p: StreamProject, snap: StreamBoard, clients: Set<http.ServerResponse>, w: { close: () => void } }>} */
  const boards = new Map();
  const send = (/** @type {http.ServerResponse} */ res, /** @type {string} */ ev, /** @type {any} */ data) => {
    try { res.write(`event: ${ev}\ndata: ${JSON.stringify(data)}\n\n`); } catch { /* closed: close will remove it */ }
  };
  /** @param {StreamProject} p */
  const boardOf = (p) => {
    const had = boards.get(p.id);
    if (had) return had;
    const b = { p, snap: snapshot(p.path), clients: /** @type {Set<http.ServerResponse>} */ (new Set()), w: { close() {} } };
    b.w = board.watch(p.path, () => {
      let next;
      try { next = snapshot(p.path); } catch (e) { log(`доска не прочитана: ${e instanceof Error ? e.message : e}`); return; }
      const ch = diff(b.snap, next);
      b.snap = next;
      if (!ch.length) return;
      for (const c of b.clients) { send(c, 'change', { at: next.at, changes: ch }); send(c, 'board', next); }
    }, { log, pin: () => pins.get(p.path) || [] });
    boards.set(p.id, b);
    return b;
  };
  /** We no longer keep a foreign board without subscribers: watching costs resources. @param {string} id */
  const release = (id) => {
    const b = boards.get(id);
    if (!b || b.clients.size || (own && own.id === id)) return;
    b.w.close();
    boards.delete(id);
    pins.delete(b.p.path);
  };
  if (own) boardOf(own);

  const server = http.createServer((req, res) => {
    const u = new URL(String(req.url || '/'), 'http://x');
    const url = u.pathname;
    const want = u.searchParams.has('project') ? String(u.searchParams.get('project') || '') : null;
    const head = { 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' };
    const json = (/** @type {any} */ v) => { res.writeHead(200, { ...head, 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(v)); };
    if (req.method !== 'GET') { res.writeHead(405, head); res.end(); return; }
    if (url === '/projects') { json(projects().map((p) => ({ id: clean(p.id, 16), name: clean(p.name, 80) }))); return; }
    /** The request's project: with ?project, only from the list; without it, the fallback. */
    const pr = want !== null ? find(want) : fallback(url === '/' || url === '/index.html');
    if (url === '/' || url === '/index.html') {
      // Only a project number from the list goes into the page: '' means the choice, '!' means project not found.
      const mode = want !== null ? (pr ? pr.id : '!') : pr ? pr.id : '';
      let page;
      try { page = scenePage(langNow()).replace('__KERMACH_PROJECT__', mode.replace(/[^0-9a-z!]/gi, '')); } catch (e) { log(`сцена не прочитана: ${e instanceof Error ? e.message : e}`); res.writeHead(500, head); res.end(); return; }
      res.writeHead(200, { ...head, 'Content-Type': 'text/html; charset=utf-8' });
      res.end(page);
      return;
    }
    if (url !== '/board.json' && url !== '/events') { res.writeHead(404, head); res.end(); return; }
    if (!pr) { res.writeHead(404, head); res.end(); return; }
    let b;
    try { b = boardOf(pr); } catch (e) { log(`доска не прочитана: ${e instanceof Error ? e.message : e}`); res.writeHead(500, head); res.end(); return; }
    if (url === '/board.json') {
      const snap = b.snap;
      release(pr.id);
      json(snap);
      return;
    }
    res.writeHead(200, { ...head, 'Content-Type': 'text/event-stream; charset=utf-8', Connection: 'keep-alive' });
    res.write('retry: 2000\n\n');
    b.clients.add(res);
    send(res, 'board', b.snap);
    const bb = b;
    req.on('close', () => { bb.clients.delete(res); release(pr.id); });
  });
  const wantPort = typeof o.port === 'number' && Number.isInteger(o.port) && o.port > 0 && o.port < 65536 ? o.port : PORT;
  const listen = (/** @type {number} */ p) => new Promise((ok, no) => {
    const onErr = (/** @type {any} */ e) => { server.off('listening', onOk); no(e); };
    const onOk = () => { server.off('error', onErr); ok(undefined); };
    server.once('error', onErr);
    server.once('listening', onOk);
    server.listen(p, HOST);
  });
  let port = 0;
  try {
    for (let i = 0; i <= TRIES && !port; i++) {
      const p = i < TRIES ? wantPort + i : 0;
      if (p > 65535) continue;
      try { await listen(p); port = /** @type {any} */ (server.address()).port; } catch (e) {
        const code = /** @type {any} */ (e).code;
        if (code !== 'EADDRINUSE' && code !== 'EACCES') throw e;
        if (i === 0) log(`порт ${wantPort} занят — беру запасной`);
      }
    }
  } catch (e) {
    for (const b of boards.values()) b.w.close();
    throw e;
  }
  const ping = setInterval(() => { for (const b of boards.values()) for (const c of b.clients) { try { c.write(': ping\n\n'); } catch { b.clients.delete(c); } } }, 15000);
  const url = `http://${HOST}:${port}/`;
  return {
    port, url,
    setLang(l) { lang = String(l || ''); },
    close() {
      clearInterval(ping);
      for (const b of boards.values()) {
        b.w.close();
        for (const c of b.clients) { try { c.end(); } catch { /* already closed */ } }
        b.clients.clear();
        pins.delete(b.p.path);
      }
      boards.clear();
      server.close();
    },
  };
}

/**
 * One server for all windows (t1596). Each window's main part is its own instance, but they share the main.js module (the require cache
 * in the main process), so the server is shared too: the first window with the plugin starts it, and the second and later ones only register
 * in users and get the same address. An address without ?project is the project of the first live window; the choice is all Kermach projects with a board.
 * When a window closes, it leaves users; when the last one leaves, the server closes.
 * @type {{ run: Promise<{ port: number, url: string, close: () => void, setLang: (l: string) => void }>, users: any[] } | null}
 */
let hub = null;

/** @param {any} ctx */
module.exports = (ctx) => {
  let on = false;
  const me = { ctx, lang: '' };
  // The plugin data folder is <Kermach data>\plugins-data\stream (plugin-bridge.js), so the Kermach data is two levels up.
  const kermachDir = path.dirname(path.dirname(String(ctx.dataDir || '')));
  return {
    /** start(lang) starts the server or registers in the shared one; lang is the Kermach window language, and the scene speaks the language of the last window. @param {string} cmd @param {any} [l] */
    handle(cmd, l) {
      if (cmd !== 'start') throw new Error(`нет команды ${cmd}`);
      me.lang = String(l || '');
      if (!hub) {
        const s = ctx.settings.get();
        /** @type {any[]} */
        const users = [];
        const h = {
          users,
          run: serve({
            list: () => readProjects(kermachDir),
            home: () => (users[0] ? users[0].ctx.project.id : ''),
            port: s && s.port,
            lang: me.lang,
            log: ctx.log,
          }),
        };
        hub = h;
        h.run.catch((e) => { ctx.log(`сцена стрима не запущена: ${e instanceof Error ? e.message : e}`); if (hub === h) hub = null; });
      }
      const h = hub;
      // The panel calls start on every opening (t1601): the journal line appears only for the first.
      const first = !on;
      if (!on) { on = true; h.users.push(me); }
      return h.run.then((r) => {
        r.setLang(me.lang);
        // board tells whether this project has a ?project address: the server list has only projects with a board, otherwise the scene answers "project not found".
        const reply = { url: r.url, port: r.port, board: readProjects(kermachDir).some((p) => p.id === ctx.project.id) };
        if (!on) return reply;
        if (first) ctx.log(`сцена стрима: проект ${ctx.project.name} — ${r.url}?project=${ctx.project.id}, выбор проекта — ${r.url} (порт ${r.port}, окон с плагином: ${h.users.length})`);
        return reply;
      }, (e) => { if (on) { on = false; h.users.splice(h.users.indexOf(me), 1); } throw e; });
    },
    stop() {
      if (!on || !hub) { on = false; return; }
      on = false;
      const h = hub;
      const i = h.users.indexOf(me);
      if (i >= 0) h.users.splice(i, 1);
      if (h.users.length) return;
      hub = null;
      h.run.then((r) => r.close(), () => {});
    },
  };
};
module.exports.serve = serve;
module.exports.snapshot = snapshot;
module.exports.diff = diff;
module.exports.langOf = langOf;
module.exports.readProjects = readProjects;
module.exports.idOf = idOf;
