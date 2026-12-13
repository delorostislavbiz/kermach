// @ts-check
// The "Files" plugin (t327), reading the project folder without Electron: the "path is inside the project" check, the contents of one folder, search by name and by text.
// The functions use async fs without Electron, and a check runs them under bare node (spikes\t327-files\unit.js). It writes nothing.
// Search works over the file list of the shared module main\project-files.js (the Roadmap code map uses it too): in a git folder, git ls-files without .gitignore-ignored files,
// otherwise a walk; node_modules, .git (SKIP) and folder links are skipped. Here are the text read limits and the message about an abandoned folder read (readdirBack).
const fs = require('fs');
const path = require('path');
const files = require('../../dist/main/project-files');

/** How long to wait for git, the folders not entered, and the walk limits live in project-files; LIMITS is the same object, and a probe changes limits through tree.LIMITS. */
const { SKIP, LIMITS, GIT_MS } = files;
/** How many rows go to the window when one folder is expanded; the rest are reported as a number. */
const MAX_LIST = 3000;
/** How many hits the search returns: the window needs no more, and the walk stops there. */
const MAX_HITS = 300;
/** A file larger than this is not searched for text: sources and notes are smaller, and large ones are journals and dumps whose reading slows the search. */
const TEXT_MAX = 1024 * 1024;
/**
 * How many files are read at once during a text search. The libuv pool has 4 threads for the whole process; a hung file holds a thread until it answers (t486).
 * With 3, one thread stays free even if all the files being read hang. A measurement on D:\TERMINALUS (5 thousand files, 43 MB): 8 and 4 take about 1.0 s,
 * 3 takes 1.4 s, 2 takes 2.5 s (spikes\t486-files\bench-pool.txt).
 */
const TEXT_POOL = 3;
/** A binary file has a zero byte in the first 8 KB (git decides the same way). */
const SNIFF = 8192;
/**
 * The text read limits (t454) are added to the walk limits of project-files (walkMax, walkMs, dirMs): the whole object is tree.LIMITS.
 * textBytes is the bytes per text search: all of D:\TERMINALUS text by git is 42 MB; 100 MB takes 1-2 s to read from an SSD and about 10 s on an HDD.
 * textIdleMs is how long the text search read no new file (t480 a, review 1011d): a file up to TEXT_MAX is read in fractions of a second
 *   and on a waking HDD or a network folder in seconds; 30 s without progress means the read did not return. A deadline for the whole search broke large slow folders.
 */
Object.assign(LIMITS, { textBytes: 100 * 1024 * 1024, textIdleMs: 30000 });
/** Extensions of obviously binary files: we do not open them for reading at all. */
const BINARY = /\.(?:png|jpe?g|gif|webp|ico|icns|bmp|tiff?|psd|pdf|zip|7z|rar|gz|tgz|bz2|xz|zst|tar|exe|dll|so|dylib|node|pdb|lib|obj|o|a|class|jar|wasm|woff2?|ttf|otf|eot|mp3|wav|ogg|flac|mp4|mov|avi|mkv|webm|sqlite3?|db|kdbx|asar|bin|dat|pak|iso|dmg|msi)$/i;

/** The path full is inside the folder root, or is root itself. @param {string} root @param {string} full */
function within(root, full) {
  const rel = path.relative(root, full);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
}

/**
 * A path from the window becomes a full path inside the project folder. It accepts a path relative to the project folder ('' is the folder itself) and a full path.
 * It checks both the string and the real path on disk (realpath): a link inside the project to a foreign folder is also refused.
 * @param {string} root the project folder
 * @param {unknown} p
 * @returns {Promise<{ full: string, rel: string } | { error: 'notPath' | 'outside' | 'noFile', path: string }>}
 */
async function resolveIn(root, p) {
  if (typeof p !== 'string' || p.length > 4096 || p.includes('\0')) return { error: 'notPath', path: String(p).slice(0, 200) };
  const full = path.resolve(root, p);
  if (!within(root, full)) return { error: 'outside', path: p };
  let real = '';
  let realRoot = '';
  // One after another, not Promise.all: with a hung root two realpath calls at once would occupy two libuv pool threads (review t490).
  try { real = await fs.promises.realpath(full); realRoot = await fs.promises.realpath(root); } catch { return { error: 'noFile', path: p }; }
  if (!within(realRoot, real)) return { error: 'outside', path: p };
  return { full, rel: path.relative(root, full) };
}

/**
 * The contents of one folder: folders first, then files, by name ignoring case. .git is not shown.
 * @param {string} dir the full path
 * @returns {Promise<{ items: { name: string, dir: boolean }[], more: number }>}
 */
async function listDir(dir) {
  const ents = await fs.promises.readdir(dir, { withFileTypes: true });
  const items = [];
  for (const e of ents) {
    if (e.name === '.git') continue;
    let isDir = e.isDirectory();
    // A link (symlink, junction): we show what it will be when opened; resolveIn will not let it expand if it leads outside.
    if (e.isSymbolicLink()) { try { isDir = (await fs.promises.stat(path.join(dir, e.name))).isDirectory(); } catch {} }
    items.push({ name: e.name, dir: isDir });
  }
  items.sort((a, b) => (a.dir !== b.dir ? (a.dir ? -1 : 1) : a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true })));
  return { items: items.slice(0, MAX_LIST), more: Math.max(0, items.length - MAX_LIST) };
}

/** A folder read abandoned at its deadline has returned: a message to the main process if the walk ran in a thread (search-worker.js). */
function readdirBack() {
  const { isMainThread, parentPort } = require('worker_threads');
  if (!isMainThread && parentPort) parentPort.postMessage({ readdirBack: true });
}

/** A file that took longer than this to read is named by the search in the journal (t585). */
const SLOW_FILE_MS = 1000;
/** The disk calls for one file during a text search, in execution order. */
const STEPS = /** @type {const} */ (['lstat', 'open', 'stat', 'read', 'scan', 'close']);
/**
 * A text search measurement (t585): how much time went to each kind of call and how long each file took.
 * A call time includes waiting for a free libuv pool thread: the pool is shared with the main process.
 * @typedef {{ sum: Record<string, number>, per: number[], slow: { rel: string, ms: number, step: string }[] }} Prof
 * @returns {Prof}
 */
function newProf() { return { sum: Object.fromEntries(STEPS.map((s) => [s, 0])), per: [], slow: [] }; }

/**
 * A line in a file's text: the line number and a piece around the first hit; null if there is none, or the file is large or binary.
 * @param {string} full @param {string} low the search term in lower case
 * @param {{ left: number, cut: boolean }} budget how many more bytes this search may read; if the file does not fit, cut is set and the file is not read
 * @param {Prof} [prof] the measurement (t585): the call time of this file is added here
 * @param {string} [rel] the file name for prof.slow
 * @returns {Promise<{ line: number, text: string } | null>}
 */
async function grepFile(full, low, budget, prof, rel = full) {
  /** @type {fs.promises.FileHandle | null} */
  let fh = null;
  const t0 = performance.now();
  let t = t0;
  /** The longest call of this file. */
  let worst = { step: '', ms: 0 };
  const lap = (/** @type {string} */ step) => {
    const n = performance.now();
    if (prof) { prof.sum[step] += n - t; if (n - t > worst.ms) worst = { step, ms: n - t }; }
    t = n;
  };
  try {
    // A link file may lead outside the project, so we do not read it (the walk does not see them, while git lists them).
    const ls = await fs.promises.lstat(full);
    lap('lstat');
    if (ls.isSymbolicLink()) return null;
    fh = await fs.promises.open(full, 'r');
    lap('open');
    const st = await fh.stat();
    lap('stat');
    if (!st.isFile() || st.size === 0 || st.size > TEXT_MAX) return null;
    // The check and the charge have no await between them: files are read TEXT_POOL at a time, but the limit is shared and is not exceeded.
    if (st.size > budget.left) { budget.cut = true; return null; }
    budget.left -= st.size;
    const buf = Buffer.alloc(st.size);
    const { bytesRead } = await fh.read(buf, 0, st.size, 0);
    lap('read');
    const b = buf.subarray(0, bytesRead);
    if (b.subarray(0, SNIFF).includes(0)) return null;
    const text = b.toString('utf8');
    const at = text.toLowerCase().indexOf(low);
    lap('scan');
    if (at < 0) return null;
    const line = text.slice(0, at).split('\n').length;
    const from = text.lastIndexOf('\n', at) + 1;
    let to = text.indexOf('\n', at);
    if (to < 0) to = text.length;
    let s = text.slice(from, to).replace(/\r$/, '');
    const col = at - from;
    // A long line becomes a piece around the hit, so it is visible in a narrow panel.
    if (s.length > 160) { const a = Math.max(0, col - 50); s = (a ? '…' : '') + s.slice(a, a + 150) + (a + 150 < s.length ? '…' : ''); }
    return { line, text: s.trim() };
  } catch { return null; } finally {
    if (fh) { await fh.close().catch(() => {}); lap('close'); }
    if (prof) {
      const ms = performance.now() - t0;
      prof.per.push(ms);
      if (ms >= SLOW_FILE_MS) prof.slow.push({ rel, ms: Math.round(ms), step: worst.step });
    }
  }
}

/**
 * The measurement summary for the journal: the median and 95th percentile of time per file, the slowest file, the sums by call kind, and files longer than SLOW_FILE_MS (up to 5).
 * @param {Prof} prof @param {number} elu the share of time the search thread computed by itself instead of waiting for the disk (0-1)
 */
function profSummary(prof, elu) {
  const per = [...prof.per].sort((a, b) => a - b);
  const q = (/** @type {number} */ p) => (per.length ? Math.round(per[Math.min(per.length - 1, Math.floor(per.length * p))] * 10) / 10 : 0);
  return {
    p50: q(0.5), p95: q(0.95), max: per.length ? Math.round(per[per.length - 1]) : 0,
    sum: Object.fromEntries(STEPS.map((s) => [s, Math.round(prof.sum[s])])),
    slow: prof.slow.sort((a, b) => b.ms - a.ms).slice(0, 5), slowN: prof.slow.length,
    elu: Math.round(elu * 100),
  };
}

/**
 * What the search looks through: the project's files and folders (project-files.entriesOf). When an abandoned folder read returns, a readdirBack message goes to the main process.
 * @param {string} root
 * @param {() => boolean} [cancelled] the thread was stopped (the window is closed), so the walk ends
 */
const entriesOf = (root, cancelled) => files.entriesOf(root, cancelled, { onLate: readdirBack });

/**
 * Search over the entries list (entriesOf). By name it matches part of a file or folder name ignoring case; text is a string inside text files.
 * @param {string} root
 * @param {{ rel: string, dir: boolean }[]} entries
 * @param {string} query
 * @param {{ text?: boolean, cancelled?: () => boolean, progress?: () => void }} [o] progress is called in text mode when one more file was read
 * @returns {Promise<{ items: { rel: string, dir: boolean, line?: number, text?: string }[], more: boolean, files: number, ms: number, cancelled: boolean,
 *   read?: number, textCut?: boolean, cap?: number }>} in text mode: read is the bytes read; textCut means stopped at the cap limit (LIMITS.textBytes)
 */
async function search(root, entries, query, o = {}) {
  const t0 = performance.now();
  const ms = () => Math.round(performance.now() - t0);
  const low = String(query).toLowerCase();
  const cancelled = o.cancelled || (() => false);
  const progress = o.progress || (() => {});
  /** @type {{ rel: string, dir: boolean, line?: number, text?: string }[]} */
  const items = [];
  let more = false;
  let files = 0;
  const add = (/** @type {{ rel: string, dir: boolean, line?: number, text?: string }} */ it) => { if (items.length >= MAX_HITS) more = true; else items.push(it); };
  if (!low) return { items, more, files, ms: 0, cancelled: false };
  if (!o.text) {
    for (const e of entries) {
      if (more) break;
      if (path.basename(e.rel).toLowerCase().includes(low)) add(e);
    }
    items.sort(byPath);
    return { items, more, files, ms: ms(), cancelled: cancelled() };
  }
  // In text mode: files are read TEXT_POOL at a time; the loop waits for a free slot and checks for cancellation before each file.
  // In total a search reads at most LIMITS.textBytes (t454): after that the search stops, and the window says that not everything was read.
  const budget = { left: LIMITS.textBytes, cut: false };
  const prof = newProf();
  const elu0 = performance.eventLoopUtilization();
  /** @type {Set<Promise<void>>} */
  const busy = new Set();
  for (const e of entries) {
    if (cancelled() || more || budget.cut) break;
    if (e.dir || BINARY.test(e.rel)) continue;
    files++;
    const p = grepFile(path.join(root, e.rel), low, budget, prof, e.rel).then((m) => { if (m && !more && !cancelled()) add({ rel: e.rel, dir: false, line: m.line, text: m.text }); })
      .finally(() => { busy.delete(p); progress(); });
    busy.add(p);
    if (busy.size >= TEXT_POOL) await Promise.race(busy);
  }
  await Promise.all(busy);
  // Files are read in a mixed order, and the hits are ordered by path, as in the tree.
  items.sort(byPath);
  return { items, more, files, ms: ms(), cancelled: cancelled(), read: LIMITS.textBytes - budget.left, textCut: budget.cut, cap: LIMITS.textBytes,
    prof: profSummary(prof, performance.eventLoopUtilization(elu0).utilization) };
}

const byPath = (/** @type {{ rel: string }} */ a, /** @type {{ rel: string }} */ b) => a.rel.localeCompare(b.rel, undefined, { sensitivity: 'base', numeric: true });

module.exports = { within, resolveIn, listDir, entriesOf, search, SKIP, MAX_LIST, MAX_HITS, TEXT_MAX, LIMITS, GIT_MS, SLOW_FILE_MS };
