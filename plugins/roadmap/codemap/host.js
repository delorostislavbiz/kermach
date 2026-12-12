// @ts-check
// t840: the host of the code map executor (worker.js) in the main process. One executor per program, not per project.
// watch(root, file, cb) follows the map of a folder; the answer is an unsubscribe. The last unsubscribe stops the executor:
// plugin-bridge.js (forget) resets the require cache of the plugin folder when no instances are left, so a live executor would stay without an owner,
// and after the window is reopened there would be two of them.
// In Electron it is utilityProcess.fork (a separate Node process without a window), in plain node (checks) it is child_process.fork. The executor code is the same.
// Where the map lies is mapFile: 'project' is .kermach\codemap\map.jsonl, only if the project already has .kermach (we do not write into foreign folders);
// 'data' is the program data folder, the project is not touched. Roadmap takes 'project' (the decision from the t840 report).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const WORKER = path.join(__dirname, 'worker.js');
/** How long to wait for the executor to exit after stop before killing it with kill(). */
const STOP_MS = 3000;

/** @type {any} */
let child = null;
let pid = 0;
/** root → { file, cbs } */
/** @type {Map<string, { file: string, cbs: Set<(m: any) => void> }>} */
const roots = new Map();
/** @type {(m: string) => void} */
let log = () => {};

/** Electron with utilityProcess exists only in the Electron main process; otherwise null. */
function utility() {
  if (!(/** @type {any} */ (process).type === 'browser')) return null;
  try { return require('electron').utilityProcess || null; } catch { return null; }
}

/** @param {any} m */
function onMessage(m) {
  if (!m || typeof m !== 'object') return;
  if (m.type === 'ready') { pid = m.pid; return; }
  if (m.type === 'log') { log(`карта кода: ${m.text}`); return; }
  if (m.type === 'error') log(`карта кода: ошибка${m.root ? ` (${m.root})` : ''}: ${m.message}`);
  const r = m.root ? roots.get(m.root) : null;
  for (const cb of r ? r.cbs : []) { try { cb(m); } catch (e) { log(`карта кода: ошибка в обработчике: ${e}`); } }
}

/** A message to the executor: postMessage for utilityProcess, send for child_process. @param {any} c @param {any} m */
// t1031: send without a callback on a crashed executor threw EPIPE as an error event with no listener, and the main process crashed. With a callback the error comes here, as one line.
function postTo(c, m) {
  if (typeof c.postMessage === 'function') { c.postMessage(m); return; }
  c.send(m, (/** @type {any} */ e) => { if (e) log(`карта кода: исполнитель не принял «${m && m.type}»: ${e.code || e.message}`); });
}
/** @param {any} m */
const post = (m) => { if (child) postTo(child, m); };
/** Crashes in a row: more than RESPAWN_MAX per minute, do not restart, only say it in the journal. */
const RESPAWN_MAX = 3;
/** @type {number[]} */
let falls = [];
/** The program is exiting: do not start the executor. */
let quitting = false;
let quitHooked = false;
// There is one will-quit listener per program (t871). When the last window closed, plugin-bridge.js (forget) reset the require cache, and a new host.js
// put its own listener next to the old one: one per every reopen. The new module removes the previous listener by a shared key.
const QUIT_KEY = Symbol.for('kermach.codemap.willQuit');

function spawn() {
  const up = utility();
  const env = { ...process.env };
  if (up) {
    if (!quitHooked) {
      quitHooked = true;
      const app = require('electron').app;
      const g = /** @type {any} */ (globalThis);
      if (g[QUIT_KEY]) app.removeListener('will-quit', g[QUIT_KEY]);
      g[QUIT_KEY] = () => { quitting = true; stop(); };
      app.once('will-quit', g[QUIT_KEY]);
    }
    child = up.fork(WORKER, [], { serviceName: 'Kermach — карта кода', stdio: 'ignore', env });
    child.on('message', onMessage);
  } else {
    child = require('child_process').fork(WORKER, [], { stdio: ['ignore', 'ignore', 'ignore', 'ipc'], env, windowsHide: true });
    child.on('message', onMessage);
  }
  const me = child;
  me.on('exit', (/** @type {number} */ code) => {
    if (child !== me) return;
    child = null; pid = 0;
    falls = falls.filter((x) => Date.now() - x < 60000).concat(Date.now());
    // Code 0 means the executor left by itself on request or lost the link (the program exits: Electron stops utility processes); no need to restart.
    // Probe t840 (electron-probe): without this line on app.exit the host started a new executor, which lived several seconds without an owner.
    if (code === 0 || quitting) return;
    if (roots.size && falls.length > RESPAWN_MAX) { log(`карта кода: исполнитель падает (${falls.length} раза за минуту), не поднимаю до следующего открытия окна`); return; }
    if (roots.size) {
      // It crashed while folders are still watched: restart once per crash; the map on disk is whole (written through tmp and rename).
      log(`карта кода: исполнитель вышел с кодом ${code}, запускаю заново`);
      spawn();
      for (const [root, r] of roots) post({ type: 'watch', root, file: r.file });
    }
  });
}

/**
 * Follow the map of folder root in file file. cb gets { type: 'map', how, files, symbols, changed, ms } and { type: 'error', message }.
 * @param {string} root @param {string} file @param {(m: any) => void} cb @returns {() => void} the unsubscribe
 */
function watch(root, file, cb) {
  root = path.resolve(root);
  let r = roots.get(root);
  if (!r) { r = { file, cbs: new Set() }; roots.set(root, r); }
  r.cbs.add(cb);
  if (!child) spawn();
  post({ type: 'watch', root, file: r.file });
  let off = false;
  return () => {
    if (off) return;
    off = true;
    const x = roots.get(root);
    if (!x) return;
    x.cbs.delete(cb);
    if (x.cbs.size) return;
    roots.delete(root);
    if (child) post({ type: 'unwatch', root });
    if (!roots.size) stop();
  };
}

/** Stop the executor: first a request, after STOP_MS a kill. @returns {Promise<void>} */
function stop() {
  const me = child;
  if (!me) return Promise.resolve();
  child = null; pid = 0;
  return new Promise((res) => {
    const t = setTimeout(() => { try { me.kill(); } catch { /* already exited */ } res(); }, STOP_MS);
    me.once('exit', () => { clearTimeout(t); res(); });
    try { postTo(me, { type: 'stop' }); } catch { clearTimeout(t); try { me.kill(); } catch { /* already exited */ } res(); }
  });
}

/**
 * Where the map of a folder lies. null means do not build the map (the 'project' policy and the folder has no .kermach).
 * @param {string} root @param {{ where: 'project' | 'data', dataDir?: string }} o
 */
function mapFile(root, o) {
  root = path.resolve(root);
  if (o.where === 'data') {
    const key = process.platform === 'win32' ? root.toLowerCase() : root;
    return path.join(/** @type {string} */ (o.dataDir), 'codemap', `${crypto.createHash('sha1').update(key).digest('hex').slice(0, 16)}.jsonl`);
  }
  return fs.existsSync(path.join(root, '.kermach')) ? path.join(root, '.kermach', 'codemap', 'map.jsonl') : null;
}

module.exports = {
  watch, stop, mapFile,
  /** @param {(m: string) => void} f */ setLog(f) { log = f; },
  pid: () => pid,
  running: () => !!child,
};
