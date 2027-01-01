// @ts-check
// The log of "by meaning" queries (t842, I13): .kermach\codemap\asked.jsonl of the project (t945: also when the map is elsewhere).
// Search by meaning is postponed (decision 14.10, the decisions record "Search by meaning in the index is postponed, the place is kept"): `kermach code meaning`
// searches by words and writes here what was asked and whether it was found. The Roadmap window shows a counter "asked by meaning N, not found M":
// when "not found" grows, it is time to return to meaning and test it on these queries.
// A line is { at, q, hits, top }: hits is how many places were shown, 0 means "not found"; top is the first places of the answer.
// The log does not grow forever: above MAX_BYTES the old lines are folded into one { carry: { asked, missed } }, so the counter is not lost.
'use strict';
const fs = require('fs');
const path = require('path');

const FILE = 'asked.jsonl';
/** Above this, fold the old part. A line is about 200 bytes: that is 2-3 thousand queries. */
const MAX_BYTES = 512 * 1024;
/** How many last lines to keep when folding. */
const KEEP = 1000;
/** A longer query is cut: the log is for a person, not for a sheet from a buffer. */
const Q_MAX = 300;
/** Control characters and text direction characters do not go into the log (like UNSAFE in cli.js). */
// eslint-disable-next-line no-control-regex
const UNSAFE = /[\u0000-\u001f\u007f-\u009f‎‏‪-‮⁦-⁩]/g;

/** The log file for a card file. @param {string} mapFile */
const fileOf = (mapFile) => path.join(path.dirname(mapFile), FILE);

/**
 * Where to write the log (t945). The window reads it in .kermach\codemap of the project (main.js, snapshot), but the map may lie elsewhere:
 * KERMACH_CODEMAP points to a file in the data folder. A project with .kermach keeps the log in the project; otherwise it is next to the map, as before.
 * @param {string} mapFile @param {string} [root] the project folder of the map
 */
function writeFileOf(mapFile, root) {
  const own = !!root && fs.existsSync(path.join(root, '.kermach'));
  const dir = own ? path.join(root, '.kermach', 'codemap') : path.dirname(mapFile);
  // .kermach or .kermach\codemap is a link or junction outward (t978): do not write the log, as with the map (worker.js outsideOf, t873).
  // The check is by the folder above .kermach: with KERMACH_CODEMAP a map in the .kermach of a foreign folder does not write the log outside it either.
  const base = path.dirname(dir);
  if (path.basename(base) === '.kermach') {
    const top = fs.realpathSync(path.dirname(base));
    for (const d of [base, dir]) {
      if (d === dir && !fs.existsSync(dir)) fs.mkdirSync(dir);
      const rel = path.relative(top, fs.realpathSync(d));
      if (rel.startsWith('..') || path.isAbsolute(rel)) throw new Error(`папка журнала ведёт за пределы проекта: ${fs.realpathSync(d)}`);
    }
  }
  return path.join(dir, FILE);
}

/**
 * The log name is taken by a link (t978): a hard link to a foreign file or a symbolic one would make us append to a foreign file.
 * Remove the name itself (the foreign file stays whole), the log starts anew. Like the map .gitignore (worker.js mapDir, t903). @param {string} file
 */
function ownFile(file) {
  const st = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!st || (st.isFile() && st.nlink <= 1)) return;
  try {
    // A folder in place of the name (t1677, d293): unlinkSync on it gives EPERM, record swallowed the error, and the log was never written.
    // Like the map .gitignore (worker.js mapDir, t911): remove an empty one, move a non-empty one aside; a foreign thing is not deleted.
    if (st.isDirectory()) {
      try { fs.rmdirSync(file); } catch (e) {
        if (!['ENOTEMPTY', 'EEXIST'].includes(/** @type {any} */ (e).code)) throw e;
        fs.renameSync(file, `${file}.dir-${Date.now()}`);
      }
    } else fs.unlinkSync(file);
  } catch (e) { if (/** @type {any} */ (e).code !== 'ENOENT') throw e; }
}

/** @param {string} text */
function parse(text) {
  /** @type {any[]} */
  const out = [];
  for (const l of text.split('\n')) {
    if (!l.trim()) continue;
    try { out.push(JSON.parse(l)); } catch { /* a broken line (the write was cut off): skip it, the others are whole */ }
  }
  return out;
}

/** The count over the log lines: the folded part comes from carry. @param {any[]} rows */
function tally(rows) {
  let asked = 0; let missed = 0;
  for (const r of rows) {
    if (r && r.carry) { asked += Number(r.carry.asked) || 0; missed += Number(r.carry.missed) || 0; continue; }
    if (!r || typeof r.q !== 'string') continue;
    asked++;
    if (!r.hits || r.weak) missed++;
  }
  return { asked, missed };
}

/**
 * Write a query. A write error does not break the answer to the agent: the log is a hint for a person, not part of the search.
 * @param {string} mapFile @param {string} q @param {number} hits @param {string[]} top
 * @param {boolean} [weak] a weak answer (t952): there are places, but most likely not the right ones; it counts as "not found". hits is still "how many places were shown"
 * @param {string} [root] the project folder of the map (t945): the log goes into its .kermach\codemap, where the window reads it
 * @returns {string} '' or the error text
 */
function record(mapFile, q, hits, top, weak = false, root = '') {
  /** @type {Record<string, any>} */
  const row = { at: new Date().toISOString(), q: q.replace(UNSAFE, ' ').slice(0, Q_MAX), hits, top: top.slice(0, 3) };
  if (weak) row.weak = true;
  try {
    const file = writeFileOf(mapFile, root);
    ownFile(file);
    // Appending and folding go under one lock (t948): otherwise a line appended by another agent between the read
    // and the rename in fold vanished together with the old file.
    locked(file, () => {
      // One line per write call with O_APPEND: two agents at once do not mix the lines.
      fs.appendFileSync(file, `${JSON.stringify(row)}\n`);
      if (fs.statSync(file).size > MAX_BYTES) fold(file);
    });
    return '';
  } catch (e) { return String((e && /** @type {any} */ (e).message) || e); }
}

/** A lock older than this is abandoned (the process died mid-write): folding 512 KB takes milliseconds. */
const LOCK_STALE_MS = 2000;
/** Do not wait for the lock longer (t1068): EPERM without a lock file (a folder without write rights) otherwise spun the loop forever. */
const LOCK_WAIT_MS = 3000;
/**
 * The pause between attempts to take the lock (t2012), like the step of the kermach command at the notes lock (board.js LOCK_STEP_MS, t1992).
 * A round with an undeletable lock (open wx, lstat, unlink) costs ~1-1.5 ms of CPU after the pause. Atomics.wait on Windows waits in multiples of
 * the timer step ~15.6 ms: 5 ms is really ~15, 25 is ~31. Over 3 s that is ~97 rounds, ~100-200 ms of CPU (spikes/t2012-asked-lock/probe-result.txt).
 */
const LOCK_STEP_MS = 25;

/**
 * Run fn under the lock <file>.lock. The lock is a file made with wx: a link on its name cannot be opened, only a new file is created.
 * @param {string} file @param {() => void} fn @param {string} [what] the start of the error when the lock is not taken
 */
function locked(file, fn, what = 'журнал не записан') {
  const lock = `${file}.lock`;
  const nap = new Int32Array(new SharedArrayBuffer(4));
  const until = Date.now() + LOCK_WAIT_MS;
  let code = '';
  for (let round = 0; ; round++) {
    // t2012: the limit and the pause are at the start of every round except the first (like noteLockSteps in board.js, t2004). An abandoned lock
    // that cannot be deleted (a folder in its place, a file held open without delete rights) went to a new round through continue
    // past the pause: up to LOCK_WAIT_MS the loop spun without rest and took a core (spikes/t2012-asked-lock).
    if (round > 0) {
      if (Date.now() > until) throw new Error(`${what}: замок ${lock} не взять за ${LOCK_WAIT_MS / 1000} с (${code}) — нет права записи в папку или замок держит другой процесс`);
      Atomics.wait(nap, 0, 0, LOCK_STEP_MS);
    }
    try { fs.closeSync(fs.openSync(lock, 'wx')); break; } catch (e) {
      code = /** @type {any} */ (e).code;
      if (code !== 'EEXIST' && code !== 'EPERM') throw e;
      // A lock that another process is just deleting gives EPERM on Windows even on lstat (t1382): it is going away, wait and repeat.
      let st;
      try { st = fs.lstatSync(lock, { throwIfNoEntry: false }); } catch (le) { if (/** @type {any} */ (le).code !== 'EPERM') throw le; }
      if (st && Date.now() - st.mtimeMs > LOCK_STALE_MS) { try { fs.unlinkSync(lock); } catch { /* another process removed it, or it cannot be deleted */ } }
    }
  }
  try { fn(); } finally { try { fs.unlinkSync(lock); } catch { /* already removed as abandoned */ } }
}

/** Fold the old part: the first lines go into carry, the last KEEP stay as they are. Through a temp file and rename. @param {string} file */
function fold(file) {
  const rows = parse(fs.readFileSync(file, 'utf8'));
  const old = rows.slice(0, Math.max(0, rows.length - KEEP));
  const tmp = `${file}.${process.pid}.tmp`;
  const text = [{ carry: tally(old) }, ...rows.slice(old.length)].map((r) => JSON.stringify(r)).join('\n') + '\n';
  // The temp file is only a new one (wx), like in writeMap (t903): a link on its name would lead the write outside. If the name is taken, remove the name.
  try { fs.writeFileSync(tmp, text, { flag: 'wx' }); } catch (e) {
    if (/** @type {any} */ (e).code !== 'EEXIST') throw e;
    fs.unlinkSync(tmp);
    fs.writeFileSync(tmp, text, { flag: 'wx' });
  }
  try { fs.renameSync(tmp, file); } catch (e) { fs.rmSync(tmp, { force: true }); throw e; }
}

/** The previous total for a log file: { key: mtime and size, c: the count }. @type {Map<string, { key: string, c: { asked: number, missed: number } }>} */
const seen = new Map();

/**
 * The counter for the Roadmap window. An empty mapFile (the project has no .kermach) means no map and no log.
 * @param {string | null} mapFile
 * @returns {{ asked: number, missed: number, file: string, error?: string }}
 */
function counts(mapFile) {
  if (!mapFile) return { asked: 0, missed: 0, file: '' };
  const file = fileOf(mapFile);
  let st;
  try { st = fs.statSync(file); } catch (e) {
    if (/** @type {any} */ (e).code === 'ENOENT') return { asked: 0, missed: 0, file };
    return { asked: 0, missed: 0, file, error: String(/** @type {any} */ (e).message || e) };
  }
  // The board snapshot() calls the counter at every refresh, many times in a row: if the file did not change, return the previous total without reading.
  const key = `${st.mtimeMs}:${st.size}`;
  const was = seen.get(file);
  if (was && was.key === key) return { ...was.c, file };
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) {
    if (/** @type {any} */ (e).code === 'ENOENT') return { asked: 0, missed: 0, file };
    return { asked: 0, missed: 0, file, error: String(/** @type {any} */ (e).message || e) };
  }
  const c = tally(parse(text));
  seen.set(file, { key, c });
  return { ...c, file };
}

module.exports = { record, counts, locked, fileOf, writeFileOf, FILE, MAX_BYTES, KEEP };
