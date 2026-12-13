// @ts-check
// The "Git" plugin, the folder size check before "Enable history" (t1171, the Russian-named git design .md, section (b), stage 7).
// The walk goes by names and sizes only, and file contents are not read. It skips node_modules, .git, build folders and files
// that will not get into history (video, archives, dumps, the same patterns as in the .gitignore template). Links and junctions are not walked, because of loops.
// Two passes: first only names, with a count and an early exit at MAX_FILES, so on a folder of 60,000 files stat is never called;
// then stat for MAX_BYTES. The file itself is the thread entry (worker_threads): the walk is synchronous, and the main process does not freeze meanwhile.
const fs = require('fs');
const path = require('path');

const MAX_FILES = 50000;
const MAX_BYTES = 2 * 1024 * 1024 * 1024;
/** The walk deadline, for a network or hung disk. */
const SCAN_MS = 30000;
/** Folders that will not get into history. */
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', '.cache']);
/** File extensions that will not get into history: video, archives, database dumps, design sources. */
const SKIP_EXT = /\.(mp4|mov|mkv|avi|webm|zip|7z|rar|tar|gz|iso|sql|dump|bak|sqlite|db|psd|ai)$/i;

/**
 * A folder walk. A pure function except for reading names and sizes.
 * @param {string} root @param {{ maxFiles?: number, maxBytes?: number }} [o]
 * @returns {{ ok: boolean, files: number, bytes: number, over: '' | 'files' | 'bytes' }} files and bytes are how much was counted before stopping
 */
function scan(root, o = {}) {
  const maxFiles = o.maxFiles || MAX_FILES;
  const maxBytes = o.maxBytes || MAX_BYTES;
  /** @type {string[]} */
  const files = [];
  const dirs = [root];
  while (dirs.length) {
    const d = /** @type {string} */ (dirs.pop());
    /** @type {fs.Dirent[]} */
    let ents;
    try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { continue; }
    for (const e of ents) {
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name.toLowerCase())) dirs.push(path.join(d, e.name)); continue; }
      if (!e.isFile() || SKIP_EXT.test(e.name) || e.name === '.env' || e.name.startsWith('.env.')) continue;
      files.push(path.join(d, e.name));
      if (files.length > maxFiles) return { ok: false, files: files.length, bytes: 0, over: 'files' };
    }
  }
  let bytes = 0;
  for (const f of files) {
    try { bytes += fs.statSync(f).size; } catch { continue; }
    if (bytes > maxBytes) return { ok: false, files: files.length, bytes, over: 'bytes' };
  }
  return { ok: true, files: files.length, bytes, over: '' };
}

/**
 * A walk in its own thread: the main process does not wait for the disk.
 * @param {string} root @param {{ maxFiles?: number, maxBytes?: number }} [o]
 * @returns {Promise<ReturnType<typeof scan>>}
 */
function scanThread(root, o = {}) {
  const { Worker } = require('worker_threads');
  return new Promise((resolve, reject) => {
    const w = new Worker(__filename, { workerData: { root, o } });
    // The thread reads the disk, so record it like the walk threads of "Files" (exec-worker.js). If it did not answer within SCAN_MS, mark it stuck:
    // the app exit does not wait for it (diskSettle), and the enabling gets a refusal.
    let stuck = () => {};
    try { stuck = require('../../dist/main/exec-worker').diskThread(w, root); } catch { /* bare node, does not matter */ }
    const t = setTimeout(() => { stuck(); reject(new Error('папка не отвечает')); w.terminate(); }, SCAN_MS);
    w.once('message', (r) => { clearTimeout(t); resolve(r); w.terminate(); });
    w.once('error', (e) => { clearTimeout(t); reject(e); });
    w.once('exit', (c) => { clearTimeout(t); if (c) reject(new Error(`обход папки: поток вышел с кодом ${c}`)); });
  });
}

const wt = require('worker_threads');
if (!wt.isMainThread && wt.workerData && wt.workerData.root) wt.parentPort?.postMessage(scan(wt.workerData.root, wt.workerData.o));

module.exports = { scan, scanThread, MAX_FILES, MAX_BYTES, SKIP_DIRS, SKIP_EXT };
