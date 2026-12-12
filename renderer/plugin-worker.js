// The code of a user's own plugin (user folder, t855) runs here, in a Web Worker, not through a <script> tag in the project window (t1289).
// A Worker has no window: no window.kermach, no document, no require. Network and file reading are taken away before the plugin code runs
// (fetch, XMLHttpRequest, WebSocket, nested Workers, importScripts). import() cannot be removed by code because it is syntax:
// the window creates the Worker from a blob: (project-page.js, loadOwn), and the window CSP (index.html) forbids import() over the network, .json as data
// (connect-src 'none') and eval (t1400). The window is opened from its own scheme kermach-app (t1404, main\app-scheme.js): 'self' covers only that scheme's files,
// so import(file://...) from disk is refused too; the scheme serves only the program code and the folders of its own plugins. The plugin talks to the window only by messages,
// and the window (project-page.js, ownWorker) answers only a short list of its own commands. There is nothing to write into terminals with.
//
// Window messages: { t: 'load', url, id, project } connects the code; { t: 'start' } / { t: 'stop' }; { t: 'terms', list };
// { t: 'reply', n, value } is the answer to host.call; { t: 'event', event, payload } is an event of the main part; { t: 'click', key }.
// Plugin messages: { t: 'ready' }, { t: 'started', ok } (setup finished or failed), { t: 'log', m }, { t: 'call', n, cmd, args }, { t: 'on', event }, { t: 'show', place, key, text, button }.
'use strict';
(() => {
  const load = self.importScripts.bind(self);
  const post = self.postMessage.bind(self);
  const listen = self.addEventListener.bind(self);
  /** The plugin code is already connected: a second load is not run (t1400). */
  let loaded = false;
  for (const name of ['fetch', 'XMLHttpRequest', 'WebSocket', 'WebSocketStream', 'EventSource', 'WebTransport', 'Worker', 'SharedWorker', 'importScripts', 'caches']) {
    for (let o = self; o; o = Object.getPrototypeOf(o)) { try { delete /** @type {any} */ (o)[name]; } catch {} }
    try { Object.defineProperty(self, name, { value: undefined, writable: false, configurable: false }); } catch {}
  }

  /** @type {((host: any) => any) | null} */
  let setup = null;
  /** @type {(() => void) | null} */
  let stop = null;
  let on = false;
  let project = {};
  /** @type {any[]} */
  let terms = [];
  /** @type {(() => void)[]} */
  let termCbs = [];
  /** An error in onTerminals is already in the journal: there are many redraws, so only one line is written, as for the built-in plugins. */
  let termFailed = false;
  /** @type {Map<string, ((payload: any) => void)[]>} */
  let events = new Map();
  /** @type {Map<number, (v: any) => void>} */
  const waits = new Map();
  /** @type {Map<string, () => void>} */
  let clicks = new Map();
  let n = 0;
  const log = (/** @type {unknown} */ m) => post({ t: 'log', m: String(m) });

  const host = () => ({
    project,
    log,
    terminals: () => terms.map((x) => ({ ...x })),
    onTerminals: (/** @type {() => void} */ cb) => { if (typeof cb === 'function') termCbs.push(cb); },
    call: (/** @type {string} */ cmd, /** @type {any[]} */ ...args) => new Promise((done) => { n++; waits.set(n, done); post({ t: 'call', n, cmd: String(cmd), args }); }),
    on: (/** @type {string} */ event, /** @type {(payload: any) => void} */ cb) => {
      const e = String(event);
      const list = events.get(e) || [];
      if (!list.length) post({ t: 'on', event: e });
      list.push(cb);
      events.set(e, list);
      return () => { const l = events.get(e) || []; const i = l.indexOf(cb); if (i >= 0) l.splice(i, 1); };
    },
    /** A line in a window place: place is bottom, side or right; empty text means no line. With onClick the line becomes a button. Text only, no HTML. */
    show: (/** @type {string} */ place, /** @type {string} */ key, /** @type {string} */ text, /** @type {(() => void)=} */ onClick) => {
      const k = String(key);
      if (typeof onClick === 'function') clicks.set(k, onClick); else clicks.delete(k);
      post({ t: 'show', place: String(place), key: k, text: text == null ? '' : String(text), button: typeof onClick === 'function' });
    },
  });

  const start = () => {
    if (!setup || on) return;
    on = true;
    try { const s = setup(host()); stop = typeof s === 'function' ? s : null; } catch (e) {
      on = false;
      log(`ошибка при запуске: ${/** @type {any} */ (e).stack || e}`);
      // A failed setup may have subscribed already (t1583): drop the callbacks, so it gets no events and a restart does not double them.
      stop = null;
      termCbs = [];
      events = new Map();
      clicks = new Map();
    }
    post({ t: 'started', ok: on });
  };
  const halt = () => {
    if (!on) return;
    on = false;
    try { if (stop) stop(); } catch (e) { log(`ошибка при остановке: ${/** @type {any} */ (e).stack || e}`); }
    stop = null;
    termCbs = [];
    events = new Map();
    clicks = new Map();
  };
  const register = (/** @type {any} */ fn) => { if (typeof fn === 'function' && !setup) setup = fn; };
  Object.defineProperty(self, 'kermachPlugin', { value: register });
  // The old name, used before t1307.
  Object.defineProperty(self, 'terminalusPlugin', { value: register });
  // Before t1289 the help taught to write window.kermachPlugin(...): here window is the Worker itself, with no bridge and no page.
  Object.defineProperty(self, 'window', { value: self });

  // The window policy refused something (import() over the network, eval): the journal line comes from the Worker itself, not from what the plugin says (t1400).
  listen('securitypolicyviolation', (/** @type {any} */ ev) => log(`отказ: политика окна запретила ${ev.blockedURI || '—'} (${ev.violatedDirective || ev.effectiveDirective || '—'})`));

  // The handler lives in a closure, not in self.onmessage (t1400): otherwise the plugin code would call it with { t: 'load', url } and load any address.
  // An event made by the plugin's dispatchEvent is not from the window (isTrusted is false) and is not handled.
  listen('message', (/** @type {MessageEvent} */ ev) => {
    const d = ev.data || {};
    if (!ev.isTrusted) { log(`отказ: сообщение ${JSON.stringify(String(d.t))} не от окна`); return; }
    if (d.t === 'load') {
      if (loaded) { log('отказ: код плагина уже подключён, второй load не выполняется'); return; }
      loaded = true;
      project = d.project || {};
      try { load(d.url); } catch (e) { log(`ошибка в коде: ${/** @type {any} */ (e).stack || e}`); post({ t: 'failed' }); return; }
      post({ t: 'ready', setup: !!setup });
    } else if (d.t === 'start') start();
    else if (d.t === 'stop') halt();
    else if (d.t === 'terms') {
      terms = Array.isArray(d.list) ? d.list : [];
      for (const cb of termCbs) { try { cb(); } catch (e) { if (!termFailed) { termFailed = true; log(`ошибка в onTerminals: ${e} (дальше в журнал не пишется)`); } } }
    } else if (d.t === 'reply') {
      const done = waits.get(d.n);
      waits.delete(d.n);
      if (done) done(d.value);
    } else if (d.t === 'event') {
      for (const cb of events.get(d.event) || []) { try { cb(d.payload); } catch (e) { log(`ошибка в on(${d.event}): ${e}`); } }
    } else if (d.t === 'click') {
      const cb = clicks.get(String(d.key));
      if (cb) { try { cb(); } catch (e) { log(`ошибка в щелчке: ${e}`); } }
    }
  });
})();
