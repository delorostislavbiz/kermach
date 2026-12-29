// @ts-check
// t840: the code map executor is a separate process, one per program. In Electron utilityProcess.fork starts it, in checks child_process.fork (host.js).
// Parsing a file is synchronous (a 1 MB file takes about 200 ms), so it runs here and not in the main process: the windows do not freeze.
// The process priority is below normal (BELOW_NORMAL): parsing yields the CPU to windows, terminals and agents. git from the walk inherits it.
// Jobs from the host: watch { root, file } is the map of folder root in file file: if it exists and fits, it is read; if missing or stale, it is built; then polling.
// unwatch { root } forgets a folder (a running build is cancelled), stop exits. To the host: map { root, how, files, symbols, changed, ms }, error, log.
// Polling without fs.watch (it holds the folder, decisions t533): every round is a stat of folders (a folder mtime on NTFS changes on add, delete and rename
// inside, but not on a write to a file) and a stat of map files. If a folder changed, there is a new file list (entriesOf, git). If a file changed, only it is parsed.
// The round period is at least PERIOD_MS and at least 20 times the previous round time: on a big folder polling is rarer, the load is bounded.
// The parser stays open for the whole process life: Language in web-tree-sitter 0.27 has no delete(), the grammar memory is not freed.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const cm = require('./index');
const skips = require('./skip');
const { Slow } = require('./limit');
const { entriesOrHang, within, hungError, HUNG } = require('../../../dist/main/project-files');

const PERIOD_MS = Number(process.env.T840_PERIOD_MS) || 3000;
/** How many previous round times to wait before the next: a 100 ms round means the next one is not earlier than 2 s. Checks set it lower, like the period. */
const PERIOD_X = Number(process.env.T840_PERIOD_X) || 20;
// The first build lock (t877): one copy of the program builds the map of a folder, the others wait for its map. The lock is alive while its modification time is fresh:
// the holder touches the file every LOCK_BEAT_MS. If the copy was killed, the time stands still, and after LOCK_STALE_MS the lock counts as abandoned and is removed.
const LOCK_STALE_MS = Number(process.env.T877_LOCK_STALE_MS) || 15000;
const LOCK_BEAT_MS = Math.min(2000, LOCK_STALE_MS / 4);

// Transport: utilityProcess uses process.parentPort (the message is in e.data), child_process.fork uses process.send.
const port = /** @type {any} */ (process).parentPort;
/** @param {any} m */
const send = (m) => { try { if (port) port.postMessage(m); else if (process.send) process.send(m); } catch { /* the host is gone */ } };
/** @param {(m: any) => void} f */
const onMsg = (f) => { if (port) port.on('message', (/** @type {any} */ e) => f(e.data)); else process.on('message', f); };
const log = (/** @type {string} */ text) => send({ type: 'log', text });
/** How much CPU (ms) and memory (MB) the executor spent, for measures and the journal. */
const cost = () => { const c = process.cpuUsage(); return { cpu: Math.round((c.user + c.system) / 1000), rss: Math.round(process.memoryUsage().rss / 1048576) }; };

process.on('uncaughtException', (e) => { send({ type: 'error', root: '', message: `исполнитель упал: ${e && e.stack}` }); process.exit(1); });
try { os.setPriority(0, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch (e) { log(`приоритет не снижен: ${e}`); }
// The host vanished (the main process crashed): the channel is closed, we exit ourselves instead of living as an orphan.
if (!port) process.on('disconnect', () => process.exit(0));

/** @type {any} */
let ps = null;
const parser = async () => { if (!ps) ps = await cm.openParser(); return ps; };

/**
 * @typedef {{ file: string, map: { head: any, files: any[] } | null, dirs: Map<string, number>, timer: ReturnType<typeof setTimeout> | null, gone: boolean, last: number, dirty: boolean, saveMs: number, missing?: boolean, noBase?: boolean, saveErr?: string, startErr?: string, hangErr?: string, listErr?: string, lock?: string, beat?: ReturnType<typeof setInterval> | null, outside?: boolean }} Root
 * dirs are the list folders (and the root '') → mtime: if it changed, a new list is needed. last is how many ms the previous round took.
 */
/** @type {Map<string, Root>} */
const roots = new Map();
/** Languages whose grammar was already reported as "did not load" (t893): one line per language, once it loads, forget. @type {Set<string>} */
const gramFailed = new Set();
/** The grammar of lang did not load: say it once per language, from both the build and the polling round (t893, t894). @param {string} root @param {string} lang @param {unknown} e */
function gramFail(root, lang, e) {
  if (!gramFailed.has(lang)) send({ type: 'error', root, message: `грамматика ${lang} не загрузилась — файлы ${lang} в карту не попадают: ${String(e && /** @type {any} */ (e).message || e)}` });
  gramFailed.add(lang);
}
/** Jobs go one at a time: two big builds at once would double both memory and load. */
let chain = Promise.resolve();
/** @param {() => Promise<void>} job */
const queue = (job) => { chain = chain.then(job, job).catch((e) => send({ type: 'error', root: '', message: String(e && e.stack) })); return chain; };

/** The map fits: the same root and the same parser and grammar versions (readMap already checked the format, the extraction rules and the cancel). @param {any} map */
function fits(map, root) {
  if (!map || map.head.root !== root) return false;
  return map.head.parser === ps.name && JSON.stringify(map.head.grammars) === JSON.stringify(ps.grammars)
    && map.head.rules && map.head.rules.maxBytes === cm.MAX_BYTES;
}

/**
 * Map code among the list entries: the language by extension; foreign code and the folders of the list are not taken (minified builds are dropped by recordOf).
 * @param {{ rel: string, dir: boolean }[]} entries @param {string[]} skip folders left out of the map (skip.js)
 */
function codeOf(entries, skip) {
  const sift = cm.sieve(skip);
  /** @type {Set<string>} */
  const files = new Set();
  /** @type {Set<string>} */
  const dirs = new Set(['']);
  for (const e of entries) {
    const rel = e.rel.split(path.sep).join('/');
    // Foreign code (t924) is not in the map; its folders are not watched: the time of hundreds of vendor\ folders would only lengthen the round.
    // The same for the folders of the list: how many files they hold is counted anew only when the rest of the project gets a new list.
    // A folder that had none is counted by the answer itself (cli.js sorted), so it is named at once when files appear there.
    if (!sift.takes(rel, e.dir)) continue;
    if (e.dir) dirs.add(e.rel); else files.add(rel);
  }
  return { files, dirs, leftOut: sift.leftOut(), other: sift.other() };
}

/** The folders of the list the map was built by. @param {{ head: any }} map */
const listOf = (map) => skips.leftOf(map.head).list.map(([dir]) => dir);
/**
 * The list as it is on disk now. A spoiled file changes nothing: the list of the map stays, or an edit saved halfway would bring all the probes back. It is said once.
 * @param {string} root @param {Root} r @returns {Promise<string[]>}
 */
async function skipNow(root, r) {
  const got = await skips.load(root);
  const was = listOf(/** @type {{ head: any }} */ (r.map));
  const still = !got.broken ? '' : was.length ? ' — список пропущенных папок оставил прежним' : ' — пока файл не исправлен, в карте кода все папки';
  if (got.error && r.listErr !== got.error) send({ type: 'error', root, message: `${got.error}${still}` });
  r.listErr = got.error;
  return got.broken ? was : got.skip;
}

/**
 * The map record for one file, as in build (codemap/index.js): lstat, a link and a big file are skipped, the same sha1 keeps the old record.
 * In src this is a shared function of index.js (build calls the same one). @param {string} root @param {string} rel @param {any} prev
 * @param {number[]} [slow] size and time of the file when it took too long: it is not tried again until it changes
 * @returns {Promise<{ rec?: any, skip?: 'big' | 'minified' | 'links' | 'failed' | 'slow', at?: number[] }>}
 */
async function recordOf(root, rel, prev, slow) {
  if (cm.MINIFIED.test(rel)) return { skip: 'minified' };
  const full = path.join(root, rel);
  let st;
  // A read deadline (t870): if it hangs, the round is cut off with an error marked hung (refresh → plan), instead of holding the shared queue of all folders.
  const lp = fs.promises.lstat(full);
  try { st = await within(lp); } catch { return { skip: 'failed' }; }
  if (st === HUNG) throw hungError(`файл ${full}`, lp);
  if (st.isSymbolicLink()) return { skip: 'links' };
  if (!st.isFile()) return { skip: 'failed' };
  if (st.size > cm.MAX_BYTES) return { skip: 'big' };
  const mtime = Math.round(st.mtimeMs);
  if (prev && prev.mtime === mtime && prev.size === st.size) return { rec: prev };
  const at = [st.size, mtime];
  if (Array.isArray(slow) && slow[0] === at[0] && slow[1] === at[1]) return { skip: 'slow', at };
  let buf;
  const rp = fs.promises.readFile(full);
  try { buf = await within(rp); } catch { return { skip: 'failed' }; }
  if (buf === HUNG) throw hungError(`файл ${full}`, rp);
  const sha1 = crypto.createHash('sha1').update(buf).digest('hex');
  // The time was touched but the content is the same (a branch was switched and switched back): no need to parse.
  if (prev && prev.sha1 === sha1) return { rec: { ...prev, mtime, size: st.size } };
  const lang = cm.LANG_OF[path.extname(rel).toLowerCase()];
  // The grammar did not load (the file is damaged, removed by an antivirus): the file goes to failed, and it is looked at every round (t891). An exception used to cut the whole round.
  // Say it once per language (t893): otherwise the files of the language silently vanished from the map and the cause could not be found out.
  try { await ps.ready(lang); gramFailed.delete(lang); } catch (e) { gramFail(root, lang, e); return { skip: 'failed' }; }
  let x;
  try { x = cm.extract(ps, lang, buf.toString('utf8')); } catch (e) { return e instanceof Slow ? { skip: 'slow', at } : { skip: 'failed' }; }
  return { rec: cm.fill({ file: rel, lang, size: st.size, mtime, sha1, symbols: x.symbols }, x) };
}

/** mtime of the list folders. @param {string} root @param {Iterable<string>} dirs */
async function dirTimes(root, dirs) {
  /** @type {Map<string, number>} */
  const out = new Map();
  for (const d of dirs) {
    const sp = fs.promises.stat(path.join(root, d));
    let st;
    try { st = await within(sp); } catch { out.set(d, -1); continue; }
    if (st === HUNG) throw hungError(`папка ${path.join(root, d)}`, sp);
    out.set(d, Math.round(st.mtimeMs));
  }
  return out;
}

/** A folder time that no folder has: the next look takes a new list. */
const LOOK_AGAIN = -2;
/** A folder changed this shortly before a list was begun may have changed after it too: file systems write the time with a step of up to 2 s. */
const STEP_MS = 2000;
/**
 * Times of the folders of a list, as they were before the list was taken. A change made while it was being taken may be not in it, and by the time after it
 * nobody would know: the wrong count, or a file missing from the map, would stay until some other folder changes.
 * @param {string} root @param {Iterable<string>} dirs @param {number} begun when the list was begun @param {Map<string, number>} [before] times looked at before it
 */
async function timesFor(root, dirs, begun, before = new Map()) {
  const out = await dirTimes(root, dirs);
  for (const [d, t] of out) out.set(d, before.get(d) ?? (t < begun - STEP_MS ? t : LOOK_AGAIN));
  return out;
}

/**
 * The map folder leads outside the project (t873): .kermach or .kermach\codemap is a link or junction outward. Returns the real path outside or ''.
 * Like board.ownRoot: real paths are compared. A map in the program data folder (the 'data' policy) is not checked; if the folder does not exist yet, it is not outside.
 * @param {string} root @param {string} file
 */
function outsideOf(root, file) {
  const dir = path.dirname(file);
  const base = path.dirname(dir);
  if (path.basename(base) !== '.kermach') return '';
  let top;
  try { top = fs.realpathSync(root); } catch { return ''; }
  for (const d of [base, dir]) {
    let real;
    try { real = fs.realpathSync(d); } catch { continue; }
    const rel = path.relative(top, real);
    if (rel.startsWith('..') || path.isAbsolute(rel)) return real;
  }
  return '';
}

/**
 * The map folder with its own .gitignore "*": the map and the lock do not get into the project git. It does not create the project .kermach above it (t880): if it is missing, null.
 * If the folder leads outside the project (t873), it is an error: write neither the map, nor .gitignore, nor the lock there.
 * @param {string} file @param {string} root
 */
function mapDir(file, root) {
  const dir = path.dirname(file);
  const base = path.dirname(dir);
  if (path.basename(base) === '.kermach' && !fs.statSync(base, { throwIfNoEntry: false })?.isDirectory()) return null;
  const out = outsideOf(root, file);
  if (out) throw new Error(`папка карты ведёт за пределы проекта: ${out}`);
  fs.mkdirSync(dir, { recursive: true });
  // .gitignore is only a regular file (t903): a link in its place (existsSync is false for a dangling one) would send the write where it points, or fail.
  // Remove the name itself (the linked file stays whole) and write a new one only as new (wx). Two program copies do this at once (t877):
  // if the other already removed the name or wrote the file, it is not an error, otherwise mapDir threw, the lock was not taken and both built the map.
  const gi = path.join(dir, '.gitignore');
  const st = fs.lstatSync(gi, { throwIfNoEntry: false });
  if (!st || !st.isFile()) {
    // A folder in place of the name (t911): unlinkSync on it throws EPERM/EISDIR. An empty one is removed, a non-empty one is moved aside; a foreign thing is not deleted.
    if (st) {
      try {
        if (st.isDirectory()) {
          try { fs.rmdirSync(gi); } catch (e) {
            if (!['ENOTEMPTY', 'EEXIST'].includes(/** @type {any} */ (e).code)) throw e;
            fs.renameSync(gi, `${gi}.dir-${Date.now()}`);
          }
        } else fs.unlinkSync(gi);
      } catch (e) { if (/** @type {any} */ (e).code !== 'ENOENT') throw e; }
    }
    try { fs.writeFileSync(gi, '*\n', { flag: 'wx' }); } catch (e) { if (/** @type {any} */ (e).code !== 'EEXIST') throw e; }
  }
  return dir;
}

/**
 * Write the map into the map folder (mapDir).
 * It does not throw: a failure is an error message and dirty, the next round writes again (t856). Otherwise memory would run ahead and the disk stay old until the next edit,
 * and a failure on the first build cut start() before plan(), so folder polling never began.
 * @param {Root} r @param {string} root
 */
function save(r, root) {
  r.dirty = true;
  const t0 = performance.now();
  try {
    const dir = path.dirname(r.file);
    // Do not create the project .kermach above the map (t880): it was deleted, so we do not write into a foreign folder. Say it once; dirty stays,
    // if the folder is created again, the next round writes the map. The program data folder (the 'data' policy) may be created, as before.
    const base = path.dirname(dir);
    if (!mapDir(r.file, root)) {
      if (!r.noBase) send({ type: 'error', root, message: `нет папки ${base} — карту запишу, когда папка появится` });
      r.noBase = true;
    } else {
      r.noBase = false;
      cm.writeMap(r.file, /** @type {any} */ (r.map));
      r.dirty = false;
      r.saveErr = '';
    }
  } catch (e) {
    // The same error as on the previous round: stay silent (t888): the round repeats the write every few seconds and the journal was filled with one line.
    const message = `карта не записана: ${String(e && /** @type {any} */ (e).message || e)}`;
    if (r.saveErr !== message) send({ type: 'error', root, message });
    r.saveErr = message;
  }
  r.saveMs += performance.now() - t0;
}

/**
 * Take the first build lock (t877). mine means taken, held until dropLock; busy means another copy holds the build; none means there will be no lock
 * (no .kermach, the map folder is unavailable), build as before. Taking it is one openSync 'wx': two copies cannot take it at once.
 * Remainder: two waiting copies at once removed an abandoned lock, so the second may remove the first one's fresh lock; the price is the old double build, not a damaged map.
 * @param {Root} r @param {string} root @returns {'mine' | 'busy' | 'none'}
 */
function takeLock(r, root) {
  let dir;
  try { dir = mapDir(r.file, root); } catch { return 'none'; }
  if (!dir) return 'none';
  const lock = path.join(dir, 'build.lock');
  for (let i = 0; i < 2; i++) {
    try {
      const fd = fs.openSync(lock, 'wx');
      try { fs.writeSync(fd, JSON.stringify({ pid: process.pid, t: new Date().toISOString() })); } finally { fs.closeSync(fd); }
      r.lock = lock;
      // Touch only your own regular file (t871): if it was replaced by a link, utimesSync would follow it and change the time of a foreign file.
      r.beat = setInterval(() => {
        try {
          const s = fs.lstatSync(lock);
          if (s.isFile() && s.nlink <= 1) { const now = new Date(); fs.utimesSync(lock, now, now); }
        } catch { /* removed, dropLock was already called */ }
      }, LOCK_BEAT_MS);
      return 'mine';
    } catch (e) {
      if (/** @type {any} */ (e).code !== 'EEXIST') return 'none';
      // The lock is only a regular file with one name (t906). A hard link (the file has a second name) or a junction on this name shows the time
      // of an external file or folder: they get touched, so the lock is always "fresh" and the map is not built. Such a lock is foreign: remove the name itself, the external thing stays whole.
      const st = fs.lstatSync(lock, { throwIfNoEntry: false });
      if (st && st.isFile() && st.nlink <= 1 && Date.now() - st.mtimeMs <= LOCK_STALE_MS) return 'busy';
      try { fs.rmSync(lock, { force: true }); } catch { return 'none'; }
    }
  }
  return 'none';
}

/** Release your own first build lock. @param {Root} r */
function dropLock(r) {
  if (r.beat) clearInterval(r.beat);
  r.beat = null;
  if (r.lock) { try { fs.rmSync(r.lock, { force: true }); } catch { /* not released: it will go stale by itself */ } }
  r.lock = '';
}

/** The first job of a folder: read a fitting map or build, then compare with the disk and start polling. @param {string} root */
async function start(root) {
  const r = roots.get(root);
  if (!r || r.gone) return;
  const t0 = performance.now();
  await parser();
  // The map folder is a link outward (t873): do not read, build or write the map. Say it once; if the link is removed, the next check builds the map.
  const out = outsideOf(root, r.file);
  if (out) {
    if (!r.outside) send({ type: 'error', root, message: `папка карты ведёт за пределы проекта (${out}) — карту не строю, пока там ссылка наружу` });
    r.outside = true;
    r.timer = setTimeout(() => begin(root), PERIOD_MS);
    return;
  }
  r.outside = false;
  // Read the map without stopping the thread (t1200, d267): if the disk of one folder hangs, the other folders keep updating.
  const old = await cm.readMapAsync(r.file);
  if (fits(old, root)) {
    r.map = old;
    // While the program was not running, files could change: a full round with a list.
    const ch = await refresh(root, r, true);
    send({ type: 'map', root, how: 'read', files: r.map.files.length, symbols: r.map.head.symbols, changed: ch, ms: Math.round(performance.now() - t0), ...cost() });
  } else {
    const had = await within(fs.promises.access(r.file).then(() => true, () => false)) === true;
    // The project folder is missing (t876): say it once and look again after PERIOD_MS; when it returns, the map is built without reopening the window.
    // Without this build threw "no folder", start broke off before plan(), and the folder was no longer watched. Other failures are as before, an error without a repeat.
    if (!fs.statSync(root, { throwIfNoEntry: false })?.isDirectory()) {
      if (!r.missing) send({ type: 'error', root, message: `нет папки ${root} — карту построю, когда папка появится` });
      r.missing = true;
      r.timer = setTimeout(() => begin(root), PERIOD_MS);
      return;
    }
    r.missing = false;
    // Another program copy builds the map (t877): look again after PERIOD_MS, its ready map will pass fits and be read.
    const lk = takeLock(r, root);
    if (lk === 'busy') { r.timer = setTimeout(() => begin(root), PERIOD_MS); return; }
    let map;
    const begun = Date.now();
    try {
      // Another copy could have finished writing the map and released the lock while we read: take its map, do not build a second one.
      if (lk === 'mine' && fits(await cm.readMapAsync(r.file), root)) { dropLock(r); begin(root); return; }
      map = await cm.build(root, { cancelled: () => r.gone, gramFail: (lang, e) => gramFail(root, lang, e), was: old ? listOf(old) : [] });
      if (r.gone) return;
      r.map = map;
      save(r, root);
    } finally { dropLock(r); }
    r.dirs = await timesFor(root, codeOf((await entriesOrHang(root, () => r.gone)).entries, listOf(map)).dirs, begun);
    send({ type: 'map', root, how: had ? 'rebuild' : 'build', files: map.files.length, symbols: map.head.symbols, changed: map.files.length, ms: Math.round(performance.now() - t0), ...cost() });
  }
  // The polling period comes from the round without parsing (stat of folders and files), not from the first build: otherwise the first round would be 20 builds late.
  // An edit made right after the build reply is caught by this round and reported too, otherwise the host would not see it.
  const t1 = performance.now();
  r.saveMs = 0;
  const n = await refresh(root, r, false);
  r.last = performance.now() - t1 - r.saveMs;
  if (n && r.map && !r.gone) send({ type: 'map', root, how: 'update', files: r.map.files.length, symbols: r.map.head.symbols, changed: n, ms: Math.round(r.last), ...cost() });
  r.startErr = '';
  plan(root);
}

/**
 * A polling round: what changed on disk goes into the map. full is a new file list without checking folders.
 * @param {string} root @param {Root} r @param {boolean} full @returns {Promise<number>} how many map files changed; 1 when only the counts of the header did
 */
async function refresh(root, r, full) {
  const map = /** @type {{ head: any, files: any[] }} */ (r.map);
  const byFile = new Map(map.files.map((f) => [f.file, f]));
  const skip = await skipNow(root, r);
  let relist = full || JSON.stringify([...skip].sort()) !== JSON.stringify(listOf(map).sort());
  const begun = Date.now();
  /** @type {Map<string, number> | undefined} */
  let now;
  if (!relist) {
    now = await dirTimes(root, r.dirs.keys());
    for (const [d, t] of now) if (r.dirs.get(d) !== t) { relist = true; break; }
    if (!relist) r.missing = false;
  }
  // Without a new list we look at the map files and the skipped ones (a big file could have shrunk); minified ones are skipped by name.
  const sk = map.head.skipped || {};
  /** @type {Set<string>} */
  // Foreign code (t924) is filtered out here too: a map of old rules already holds vendor\, and a round without a new list will clear it.
  let want = new Set([...byFile.keys(), ...(sk.big || []), ...(sk.links || []), ...(sk.failed || []), ...(sk.slow || [])].filter((rel) => !cm.VENDOR.test(rel)));
  let listed = null;
  /** @type {Map<string, number> | null} */
  let dirs = null;
  const was = skips.leftOf(map.head);
  let leftOut = was;
  // Files without a parser are counted by a new list only: a file comes or goes with a change of its folder. The list is of the files on the disk
  // (projectFiles): a deletion that git is not told about yet is counted right now, and git add and commit change no folder.
  let other = map.head.other;
  if (relist) {
    // The folder did not answer (t870): an error marked hung: the map would take an incomplete list for a full one, and files would vanish from the map.
    listed = await cm.projectFiles(root, () => r.gone);
    if (r.gone) return 0;
    // The project folder is missing (deleted, renamed, the disk disconnected): an empty list with missing (t861). Without this line the map would become empty,
    // and the write would create the project folder again for the sake of .kermach\codemap. The map stays as it is, the error comes once; when the folder returns, the next round finds it.
    if (listed.missing) {
      if (!r.missing) send({ type: 'error', root, message: `нет папки ${root} — карта не обновляется, пока папка не вернётся` });
      r.missing = true;
      return 0;
    }
    r.missing = false;
    const c = codeOf(listed.entries, skip);
    want = c.files;
    leftOut = skips.leftOf(c);
    other = c.other;
    // Into r.dirs only after a successful round (t891): if the round failed, the next one takes the list again and does not lose new files.
    dirs = await timesFor(root, c.dirs, begun, now);
  }
  const skipped = { big: /** @type {string[]} */ ([]), minified: /** @type {string[]} */ ([]), links: /** @type {string[]} */ ([]), failed: /** @type {string[]} */ ([]), slow: /** @type {string[]} */ ([]) };
  /** @type {Record<string, number[]>} */
  const slowAt = {};
  if (!relist) skipped.minified.push(...(sk.minified || []));
  let changed = 0;
  const files = [];
  for (const rel of want) {
    if (r.gone) return 0;
    const prev = byFile.get(rel);
    const x = await recordOf(root, rel, prev, map.head.slowAt?.[rel]);
    if (x.at) slowAt[rel] = x.at;
    if (x.skip) { skipped[x.skip].push(rel); if (prev) changed++; continue; }
    if (x.rec !== prev) changed++;
    files.push(x.rec);
  }
  for (const rel of byFile.keys()) if (!want.has(rel)) changed++;
  // Answers name the style sheets that are not taken, so one that comes or goes alone is written down too.
  const names = (/** @type {any} */ s) => JSON.stringify(['big', 'minified', 'links', 'failed', 'slow'].map((k) => [...(s[k] || [])].sort()));
  if (!changed && names(skipped) !== names(sk)) changed = 1;
  // A slow file that changed and is slow again: without its new time it would be tried in every round.
  if (!changed && skipped.slow.some((rel) => String(slowAt[rel]) !== String(map.head.slowAt?.[rel]))) changed = 1;
  // The folders left out and the files without a parser are counted in the header: they changed, so the map is written even when its files are the same.
  // A map of an older version has no such notes at all: it gets them even if there is nothing to count, or answers would go on saying that it is not known.
  if (!changed && (!map.head.leftOut || JSON.stringify(leftOut) !== JSON.stringify(was) || JSON.stringify(other) !== JSON.stringify(map.head.other))) changed = 1;
  // The previous write failed: repeat it even if nothing changed on disk.
  if (!changed && !relist) { if (r.dirty) save(r, root); return 0; }
  const head = { ...map.head, rules: { ...map.head.rules, vendor: cm.VENDOR.source }, files: files.length, symbols: files.reduce((n, f) => n + f.symbols.length, 0), skipped, slowAt, leftOut, other, updated: new Date().toISOString() };
  if (listed) Object.assign(head, { git: listed.git, gitignore: listed.gitignore });
  r.map = { head, files };
  if (changed || r.dirty) save(r, root);
  if (dirs) r.dirs = dirs;
  return changed;
}

/** The next round of a folder. @param {string} root */
function plan(root) {
  const r = roots.get(root);
  if (!r || r.gone) return;
  const wait = Math.max(PERIOD_MS, PERIOD_X * r.last);
  r.timer = setTimeout(() => queue(async () => {
    if (r.gone) return;
    const t0 = performance.now();
    r.saveMs = 0;
    /** @type {Promise<void> | null} */
    let hung = null;
    try {
      const n = await refresh(root, r, false);
      if (n) send({ type: 'map', root, how: 'update', files: r.map ? r.map.files.length : 0, symbols: r.map ? r.map.head.symbols : 0, changed: n, ms: Math.round(performance.now() - t0), ...cost() });
      r.hangErr = '';
    } catch (e) {
      hung = (e && /** @type {any} */ (e).hung) || null;
      const message = String(e && /** @type {any} */ (e).message || e);
      if (!hung || r.hangErr !== message) send({ type: 'error', root, message: hung ? `${message} — карту не обновляю, пока чтение не вернётся` : message });
      if (hung) r.hangErr = message;
    }
    // The read hung (t870): the next round is when it returns, not after PERIOD_MS. Otherwise every round would start one more read
    // and take one more libuv pool thread. The round time including the deadline wait does not go into r.last: the next one would wait 20 deadlines.
    if (hung) { hung.then(() => { if (roots.get(root) === r && !r.gone) plan(root); }); return; }
    r.last = performance.now() - t0 - r.saveMs;
    plan(root);
  }), wait);
}

/**
 * Put the first job of a folder into the queue: if start fails, an error message goes to the host and a repeat after PERIOD_MS (t871).
 * Without the repeat, a first build that failed (the folder vanished between the check and the walk, a read failure) left the map without polling until the window was reopened.
 * The same error in a row is one line, like the map write (t888).
 * @param {string} root
 */
function begin(root) {
  queue(() => start(root).catch((e) => {
    const message = String(e && e.message || e);
    const r = roots.get(root);
    if (!r || r.gone) { send({ type: 'error', root, message }); return; }
    const hung = /** @type {Promise<void> | undefined} */ (e && e.hung);
    if (r.startErr !== message) send({ type: 'error', root, message: hung ? `${message} — карту не строю, пока чтение не вернётся` : message });
    r.startErr = message;
    // The read hung (t870): repeat when it returns, not every PERIOD_MS: every repeat would start one more read.
    if (hung) { hung.then(() => { if (roots.get(root) === r && !r.gone) r.timer = setTimeout(() => begin(root), PERIOD_MS); }); return; }
    r.timer = setTimeout(() => begin(root), PERIOD_MS);
  }));
}

onMsg((m) => {
  if (!m || typeof m !== 'object') return;
  if (m.type === 'watch' && typeof m.root === 'string' && typeof m.file === 'string') {
    const had = roots.get(m.root);
    if (had && !had.gone) return;
    roots.set(m.root, { file: m.file, map: null, dirs: new Map(), timer: null, gone: false, last: 0, dirty: false, saveMs: 0 });
    begin(m.root);
  } else if (m.type === 'unwatch' && typeof m.root === 'string') {
    const r = roots.get(m.root);
    if (r) { r.gone = true; if (r.timer) clearTimeout(r.timer); roots.delete(m.root); }
  } else if (m.type === 'stop') {
    for (const r of roots.values()) { r.gone = true; if (r.timer) clearTimeout(r.timer); }
    roots.clear();
    // A running job sees gone and exits; the map write goes through tmp and rename, so there will be no half file.
    queue(async () => { try { if (ps) ps.close(); } catch { /* already closed */ } process.exit(0); });
  }
});
send({ type: 'ready', pid: process.pid });
