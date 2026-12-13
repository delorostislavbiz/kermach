// @ts-check
// The built-in "Files" plugin (t327), the main part on the shared plugin bridge (main\plugin-bridge.js): folder contents, opening a file,
// showing in Explorer, search. The bridge supplies the project folder (ctx.project), and every path from the window is checked here: only inside it (tree.resolveIn).
// Programs and scripts are not run, as for links from the terminal (link:open in main\main.js): instead of running, "Show in Explorer" is offered.
// shell is taken from electron at call time, not at load time: a probe substitutes shell.openPath and shell.showItemInFolder.
const path = require('path');
const fs = require('fs');
const { Worker } = require('worker_threads');
const tree = require('./tree');
const osRules = require('../../dist/main/os-rules');
const { STOP_MS, watchKids, hold, diskThread, diskEnding, diskStuck, diskThreads, diskRead, diskTurn } = require('../../dist/main/exec-worker');

const MAC = process.platform === 'darwin';
/**
 * The work runs in a separate thread (search-worker.js) so windows do not freeze: mode 'list' is the file list (launching git holds the thread for up to 1.5 s, t341),
 * 'text' is the text search (garbage collection after reading thousands of files held the main process for up to 0.6 s, t327).
 * @param {{ mode: 'list', root: string } | { mode: 'text', root: string, entries: { rel: string, dir: boolean }[], query: string }} data
 * @param {(c: Ctl | null) => void} keep remember the thread so it can be stopped; null means the answer arrived and the thread is no longer needed.
 * @param {(m: string) => void} log a thread failure is a line in the journal (main.log)
 * @param {() => void} [tick] the thread advanced (the progress message of the text search)
 * @returns {Promise<any>} the thread's answer; null if the thread was stopped or crashed
 */
function inWorker(data, keep, log, tick = () => {}) {
  return new Promise((resolve) => {
    const w = new Worker(path.join(__dirname, 'search-worker.js'), { workerData: data });
    const name = `поток ${data.mode === 'list' ? 'списка файлов' : 'поиска в тексте'}`;
    // The main process also knows the thread's git pids (t463): if the thread crashed or hung, git, sh and sleep are killed from a snapshot after it exits.
    const k = watchKids(w, log, name);
    // The thread is recorded in the shared list of disk threads (t482): the app exit waits for it up to END_MS, and the process kills itself over a stuck one.
    const mark = diskThread(w, data.root);
    // A disk read that the thread abandoned at the deadline holds a libuv pool thread, and terminate does not release it (t463, Codex review).
    // While such a read has not returned, the thread is not killed: its exit (gone) shows that the pool is free.
    let held = false;
    let jobDone = false;
    let out = false;
    let back = false;
    const gone = new Promise((r) => w.once('exit', () => r(undefined)));
    const finish = () => { drop(w); };
    /** @type {Ctl} */
    const ctl = { w, kidsDone: k.done, gone, hold: () => { held = true; }, out: () => out, mark };
    keep(ctl);
    let done = false;
    const end = (/** @type {any} */ r) => { if (done) return; done = true; keep(null); resolve(r); };
    w.on('message', (r) => {
      if (k.take(r)) return;
      if (r && r.progress) { tick(); return; }
      if (r && r.readdirBack) { back = true; out = false; if (jobDone) finish(); return; }
      // stopped: git is killed; the walk may have stuck in a read, in which case we hold the thread until its answer (held), which comes when the read returns.
      if (r && r.stopped) { end(null); if (!held) finish(); return; }
      jobDone = true;
      out = !!(r && r.pending) && !back;
      end(r);
      if (!out) finish();
    });
    w.on('error', (e) => { log(`${name} упал: ${e && e.stack || e}`); hold(k.done); end(null); });
    w.on('exit', () => end(null));
  });
}
/** Stop a disk thread: terminate, and if it did not exit within END_MS it is stuck in a disk call (t486). @param {Worker} w */
const drop = (w) => { w.terminate().catch(() => {}); diskEnding(w); };
/** @typedef {{ w: Worker, kidsDone: Promise<void>, gone: Promise<void>, hold: () => void, out: () => boolean, mark: () => void }} Ctl
 *  gone means the thread exited; hold means do not kill the thread on stopped but wait until it finishes its work; out means its abandoned read has not returned yet;
 *  mark means the thread is stuck in a disk call: the app exit does not wait for it (t482) */

/**
 * Stuck disk reads (t463) are recorded in exec-worker (diskThread, mark), not here: this module is forgotten together with the window (forget, t485).
 * While a stuck read has not returned, a new one does not start in any folder (a Codex review condition: there is one hanging read per process):
 * every next walk or text search over the hung place would occupy one more pool thread, and on the fourth the fs of all windows would stop.
 */

/**
 * Stop the list thread: first it kills its own git (the stop message, the stopped answer, and inWorker finishes the thread), after STOP_MS comes terminate.
 * The app exit waits both for the stop and for killing leftovers from the snapshot (kidsDone, t463). The stopped answer means git is already killed by the thread:
 * the exit does not wait further, even if the thread holds a disk read (hold) and exits only after its answer.
 * @param {Ctl} c @param {(m: string) => void} log
 */
function quit(c, log) {
  const w = c.w;
  // When the window is closed, the thread stops from that moment (t485): a new window first waits for its exit, and if it has not exited, does not start a second walk.
  diskEnding(w);
  hold(Promise.race([c.kidsDone, new Promise((r) => w.on('message', (m) => { if (m && m.stopped) r(undefined); }))]));
  const t = setTimeout(() => { log(`поток списка файлов не ответил на остановку за ${STOP_MS} мс — завершаю, его git погашу по снимку`); drop(w); }, STOP_MS);
  if (t.unref) t.unref();
  w.once('exit', () => clearTimeout(t));
  // After the stopped answer git is killed; a thread that holds a disk read (hold) lives on until that read answers.
  w.on('message', (m) => { if (m && m.stopped) clearTimeout(t); });
  w.postMessage({ stop: true });
}

/** The file list for search lives this long after it is built: typing letters in a row does not re-read the folder, and a new file is found after a few seconds. */
const LIST_TTL_MS = 15000;
/** A text search longer than this gets a journal line naming the stages and slow files (t585); a fast search gets the line as before. */
const SLOW_LOG_MS = 3000;

/**
 * The tail of the journal line for a slow text search (t585): at which stage the time went.
 * How to read it: if the per-file median is high and the maximum is close to it, everything is slow (an antivirus on open, a busy libuv pool, the CPU);
 * if a file is named as longer than 1 s, it held things up; if the list is slow, it is git or the walk.
 * @param {{ fresh: boolean, listMs: number, stages?: Record<string, number>, textMs: number,
 *   r: { ms: number, prof?: { p50: number, p95: number, max: number, sum: Record<string, number>, slow: { rel: string, ms: number, step: string }[], slowN: number, elu: number } } }} a
 */
function slowTail(a) {
  const p = a.r.prof;
  if (a.listMs + a.textMs < SLOW_LOG_MS && !(p && p.slowN)) return '';
  const s = a.stages;
  const list = a.fresh && s ? (s.walk ? `обход ${s.walk}` : `git ${s.git}, разбор ${s.parse}, ссылки ${s.links}`) : 'готовый';
  const parts = [`список ${a.listMs} мс (${list})`, `поток ${a.textMs - a.r.ms} мс`, `чтение ${a.r.ms} мс`];
  if (p) {
    parts.push(`на файл медиана ${p.p50}, 95 % ${p.p95}, макс ${p.max} мс`);
    parts.push(Object.entries(p.sum).map(([k, v]) => `${k} ${v}`).join(', '));
    parts.push(`поток занят счётом ${p.elu} %`);
    if (p.slowN) parts.push(`файлов дольше ${tree.SLOW_FILE_MS / 1000} с: ${p.slowN} — ${p.slow.map((f) => `${f.rel} ${f.ms} мс (${f.step})`).join('; ')}`);
  }
  return ` — медленно: ${parts.join('; ')}`;
}
/**
 * How long the search waits for the file list (t466 d): git up to GIT_MS, then the walk up to LIMITS.walkMs, and 15 s for parsing paths. The thread itself holds these limits;
 * this deadline is for the case when the thread hung where it has no limits of its own (a hung disk call outside the walk). Beyond it, the thread is stopped and the search is an error.
 */
const LIST_MS = tree.GIT_MS + tree.LIMITS.walkMs + 15000;

const shell = () => require('electron').shell;

/** @param {{ project: { path: string }, log: (m: string) => void, settings: { get: () => any, set: (v: any) => any } }} ctx */
module.exports = (ctx) => {
  const root = ctx.project.path;
  /** The project key in openIn (t525): "panel open" is per project, while the ctx.settings bag is one for the whole app. On Windows letter case does not matter. */
  const key = root ? (process.platform === 'win32' ? path.resolve(root).toLowerCase() : path.resolve(root)) : '';
  /** The number of the last search: a new request from the window cancels the previous one. */
  let gen = 0;
  /**
   * The file list for search. at is when it was built; 0 means the thread is still building: then both a new search and "Refresh" wait for it, and a second walk does not start (t454:
   * a walk longer than LIST_TTL_MS started the next one alongside, so five searches meant five live walks). A null p means the list thread was stopped or crashed.
   * stale means "Refresh" was pressed while the thread was building (t469): the search does not take this list and builds the next one.
   * @type {{ at: number, stale?: boolean, p: Promise<{ entries: { rel: string, dir: boolean }[], git: boolean, cut?: 'max' | 'time' | null, seen?: number } | null> } | null}
   */
  let list = null;
  let stopped = false;
  /** The text search thread that is running now. @type {Worker | null} */
  let worker = null;
  const halt = () => { if (worker) { const w = worker; worker = null; drop(w); } };
  /**
   * The thread that builds the list: at most one. A new request does not stop it, since the list is shared by consecutive requests; stop() stops it.
   * @type {Set<Ctl>}
   */
  const listers = new Set();
  const newList = () => {
    /** @type {Ctl | null} */
    let mine = null;
    /** @type {ReturnType<typeof setTimeout> | null} */
    let late = null;
    // The walk goes through the shared queue of disk reads (t481 v, e): windows that start a walk at once and a folder expansion wait for each other instead of each hanging on its own read.
    // The queue is held until the thread answers or until the LIST_MS deadline; if it answered pending, the thread is already marked and the next in the queue gets a refusal (diskStuck).
    const run = diskTurn(() => {
      if (stopped) return Promise.resolve(null);
      const got = inWorker({ mode: 'list', root }, (c) => { if (c) listers.add(mine = c); else if (mine) listers.delete(mine); }, ctx.log);
      // The list deadline (t466 d): if the thread did not answer within LIST_MS, a journal line is written, the thread's git is killed, and the search answers with an error.
      // The thread itself is stuck in a disk call that cannot be interrupted: it is held until it answers (hold), and until then a new folder walk does not start (mark).
      const over = new Promise((r) => {
        late = setTimeout(() => {
          ctx.log(`список файлов не собран за ${LIST_MS / 1000} с — поиск ответил ошибкой, новый обход не начну, пока поток не ответит — ${root}`);
          if (mine && listers.has(mine)) { mine.hold(); mine.mark(); quit(mine, ctx.log); listers.delete(mine); }
          r(null);
        }, LIST_MS);
        if (late.unref) late.unref();
      });
      got.then((r) => {
        if (late) clearTimeout(late);
        // The abandoned read has not returned yet, so do not walk the folder again while the thread is alive.
        if (r && r.pending && mine && mine.out()) mine.mark();
      });
      return Promise.race([got, over]);
    });
    const l = { at: 0, p: run.then((t) => {
      if ('value' in t) return t.value;
      // While we waited in the queue, another window's read got stuck or an exit began: there is no walk, and the search is an error.
      if ('stuck' in t) tellStuck(t.stuck, 'новый обход');
      return null;
    }) };
    l.p.then((r) => {
      l.at = performance.now();
      if (r && typeof r.hung === 'string') ctx.log(`папка не ответила за ${tree.LIMITS.dirMs / 1000} с — обход остановлен, список файлов неполный: ${r.hung || '.'} — ${root}`);
      else if (r && r.cut) ctx.log(`список файлов неполный: обход остановлен на пределе ${r.cut === 'max' ? 'числа записей' : 'времени'}, просмотрено записей ${r.seen} — ${root}`);
    });
    return l;
  };
  /**
   * The text search in a thread (t480 a). A file read has no deadline of its own: a file on a hung or network folder held the search forever.
   * The deadline is for no progress, not for the whole search (review 1011d): a large slow folder takes longer than any overall deadline,
   * and a retry gave the same error. The thread sends progress while the count of read files grows; if it is silent for LIMITS.textIdleMs, the thread is marked
   * stuck and stopped, the answer is 'late', and a journal line is written. A read that did not return holds the thread even after terminate; the exit does not wait for it (t482).
   * @param {number} my the search number @param {{ rel: string, dir: boolean }[]} entries @param {string} q
   * @returns {Promise<any>}
   */
  const inText = (my, entries, q) => {
    /** @type {Ctl | null} */
    let c = null;
    /** @type {ReturnType<typeof setTimeout> | null} */
    let late = null;
    const idle = tree.LIMITS.textIdleMs;
    /** @type {(v: 'late') => void} */
    let fire = () => {};
    const wait = () => { if (late) clearTimeout(late); late = setTimeout(() => fire('late'), idle); if (late.unref) late.unref(); };
    const over = new Promise((r) => { fire = r; wait(); });
    const got = inWorker({ mode: 'text', root, entries, query: q }, (x) => {
      if (x) c = x;
      if (my === gen) worker = x ? x.w : null; else if (x) drop(x.w);
    }, ctx.log, wait);
    got.then(() => { if (late) clearTimeout(late); });
    return Promise.race([got, over]).then((r) => {
      if (r !== 'late') return r;
      const x = /** @type {Ctl | null} */ (c);
      if (x) { x.mark(); if (worker === x.w) worker = null; x.w.terminate().catch(() => {}); }
      if (my === gen && !stopped) ctx.log(`поиск в тексте не продвинулся за ${idle / 1000} с — остановлен, ответ — ошибка: чтение файла не вернулось — ${root}`);
      return 'late';
    });
  };
  /** The "folder does not answer" line: one per stuck read, not one per search letter. @type {Promise<void> | null} */
  let toldStuck = null;
  /** A stuck read gets a journal line, once per read. @param {{ root: string, gone: Promise<void> }} s @param {string} what */
  const tellStuck = (s, what) => { if (toldStuck !== s.gone) { toldStuck = s.gone; ctx.log(`папка не отвечает — прежнее чтение не вернулось (${s.root}), ${what} не начинаю — ${root}`); } };

  /** A path from the window becomes a full path inside the project; a refusal goes to the journal. @param {unknown} p */
  const resolve = async (p) => {
    const r = await tree.resolveIn(root, p);
    if ('error' in r && r.error === 'outside') ctx.log(`путь вне папки проекта — отказ: ${r.path}`);
    return r;
  };
  /**
   * A disk read on a command from the window (t490, t493): the path check (realpath), the folder contents, the file stat, under the same rule as the walk and the text search.
   * One read at a time for the whole process; if it did not return within LIMITS.dirMs, it is stuck, and until it answers the disk is not read in any window: the answer is 'stuck'.
   * @param {string} p a path from the window @param {() => Promise<any>} fn @param {string} what what was canceled, for the journal
   */
  const onDisk = async (p, fn, what) => {
    let d;
    try { d = await diskRead(root, fn, tree.LIMITS.dirMs); } catch { return { error: 'noFile', path: p }; }
    if ('value' in d) return d.value;
    if ('closing' in d) return { error: 'stuck', path: p, why: 'программа закрывается' };
    if ('late' in d) ctx.log(`папка не ответила за ${tree.LIMITS.dirMs / 1000} с — отменено (${what}), диск не читаю, пока чтение не вернётся: ${p || '.'} — ${root}`);
    else tellStuck(d.stuck, what);
    return { error: 'stuck', path: p, why: 'папка не отвечает' };
  };

  // The openIn entries of deleted and renamed projects (t1196, d210) are cleaned at plugin start. If the project folder is missing but the folder above exists, the entry is redundant;
  // if the folder above is missing too (a disconnected disk) and the key is its own, we leave it. An empty openIn with the old shared open would open all projects (t547), so then we do not clean.
  try {
    const s = ctx.settings.get();
    const all = s && s.openIn && typeof s.openIn === 'object' && !Array.isArray(s.openIn) ? s.openIn : null;
    if (all) {
      const keep = Object.fromEntries(Object.entries(all).filter(([k]) => k === key || !path.isAbsolute(k) || fs.existsSync(k) || !fs.existsSync(path.dirname(k))));
      const dropped = Object.keys(all).length - Object.keys(keep).length;
      if (dropped && !(s.open && !Object.keys(keep).length)) {
        ctx.settings.set({ ...s, openIn: keep });
        ctx.log(`настройки: убраны записи ${dropped} проектов, которых нет на диске`);
      }
    }
  } catch (e) { ctx.log(`настройки: очистка записей не удалась: ${(e && /** @type {any} */ (e).message) || e}`); }

  return {
    /** @param {string} cmd @param {any[]} args */
    async handle(cmd, ...args) {
      if (!root) return { error: 'noProject' };
      if (cmd === 'list') {
        const p = args[0] || '';
        // The root was not found, meaning the project folder itself is missing (t861): say so, instead of "no file" with an empty path.
        return onDisk(p, async () => { const r = await resolve(p); return 'error' in r ? (!p && r.error === 'noFile' ? { error: 'noRoot', path: root } : r) : tree.listDir(r.full); }, 'раскрытие папки');
      }
      if (cmd === 'open') {
        const p = args[0];
        /** @type {any} */
        const v = await onDisk(String(p), async () => {
          const r = await resolve(p);
          if ('error' in r) return r;
          return { full: r.full, rel: r.rel, st: await fs.promises.stat(r.full).catch(() => null) };
        }, 'открытие файла');
        if ('error' in v) return v;
        const r = /** @type {{ full: string, rel: string }} */ (v);
        const st = /** @type {fs.Stats | null} */ (v.st);
        if (!st || !st.isFile()) return { error: 'noFile', path: r.rel };
        if ((MAC ? osRules.MAC_LINK_PROGRAMS : osRules.LINK_PROGRAMS).test(r.full) || (MAC && osRules.executable(st.mode))) {
          shell().showItemInFolder(r.full);
          ctx.log(`программу не запускаю — показана в папке: ${r.full}`);
          return { program: true };
        }
        const err = await shell().openPath(r.full);
        if (err) return { error: 'failed', path: r.rel, why: err };
        ctx.log(`файл открыт программой по умолчанию: ${r.full}`);
        return { opened: true };
      }
      if (cmd === 'reveal') {
        const p = args[0] || '';
        /** @type {any} */
        const r = await onDisk(p, () => resolve(p), 'показ в папке');
        if ('error' in r) return r;
        shell().showItemInFolder(r.full);
        return { shown: true };
      }
      if (cmd === 'search') {
        const my = ++gen;
        halt();
        const cancelled = () => stopped || my !== gen;
        const q = typeof args[0] === 'string' ? args[0].slice(0, 200) : '';
        const text = !!(args[1] && args[1].text);
        const old = () => !list || (list.at && (list.stale || performance.now() - list.at > LIST_TTL_MS));
        // Stage timings for the journal (t585): the list wait and the whole text search thread.
        const t0 = performance.now();
        // A previous search is still building the list (at === 0), so we have to wait, and the "ready" label in the journal would be wrong (t1195, d227).
        let fresh = old() || !!(list && !list.at);
        if (old()) {
          // The previous disk read has not returned (t463): a new walk does not start, so the search uses the previous list, and without one it answers with an error.
          // If a stuck thread already exists, refuse at once; otherwise we wait for the stopping ones (up to END_MS): one that did not exit is stuck (t485, the window was closed and opened again).
          const s = await diskStuck();
          if (cancelled()) return { cancelled: true };
          if (s) {
            tellStuck(s, 'новый обход');
            fresh = false;
            if (!list) return { error: 'searchFailed', why: 'stuck' };
          } else if (old()) list = newList();
        }
        let l = /** @type {NonNullable<typeof list>} */ (list);
        let got = await l.p;
        // "Refresh" during a walk (t469): the walk may have missed a new file, so we waited for it and build once more at once, in turn and not alongside.
        if (got && l.stale && !cancelled()) {
          const s = await diskStuck();
          if (cancelled()) return { cancelled: true };
          if (!s) {
            if (list === l) list = newList();
            l = /** @type {NonNullable<typeof list>} */ (list);
            got = await l.p;
          }
        }
        const listMs = Math.round(performance.now() - t0);
        // The list thread was stopped (the window was closed) or crashed, and the empty answer is not remembered.
        if (!got) { if (list === l) list = null; return cancelled() ? { cancelled: true } : { error: 'searchFailed' }; }
        if (cancelled()) return { cancelled: true };
        // The project folder is missing (t861): "Nothing found" would be untrue. The list is not remembered, so when the folder returns, the next search walks it.
        if (got.missing) { if (list === l) list = null; return { error: 'noRoot', path: root }; }
        const { entries, git, cut } = got;
        // The text search reads the disk too: while the previous read has not returned, a new one does not start (t486); otherwise every search over a hung file
        // would occupy one more libuv pool thread.
        if (text) {
          const s = await diskStuck();
          if (cancelled()) return { cancelled: true };
          if (s) { tellStuck(s, 'поиск в тексте'); return { error: 'searchFailed', why: 'stuck' }; }
        }
        const t1 = performance.now();
        const r = text ? await inText(my, entries, q) : await tree.search(root, entries, q, { cancelled });
        const textMs = Math.round(performance.now() - t1);
        if (r === 'late') return cancelled() ? { cancelled: true } : { error: 'searchFailed', why: 'time' };
        if (!r) return cancelled() ? { cancelled: true } : { error: 'searchFailed' };
        if (r.cancelled || cancelled()) return { cancelled: true };
        const mb = (/** @type {number} */ b) => (b / 1048576).toFixed(1);
        if (text) ctx.log(`поиск в тексте: ${q.length} знаков, файлов ${r.files}, находок ${r.items.length}${r.more ? '+' : ''}, ${r.ms} мс${git ? ', по git ls-files' : ''}, прочитано ${mb(r.read || 0)} МБ`
          + `${r.textCut ? ` — остановлен на пределе ${mb(r.cap)} МБ` : ''}${cut ? ', список файлов неполный' : ''}`
          + slowTail({ fresh, listMs, stages: got.stages, textMs, r }));
        // Why the list is incomplete (t1195, d188, d190): a folder did not answer, git missed its deadline and the list was built by a walk, or the entry-count / time limit was hit.
        const cutWhy = !cut ? null : typeof got.hung === 'string' ? 'hung' : (!git && got.noIgnore === 'timeout') ? 'git' : cut;
        return { items: r.items, more: r.more, files: r.files, ms: r.ms, git, max: tree.MAX_HITS, cut: cut || null, cutWhy, textCut: !!r.textCut, read: r.read || 0 };
      }
      // Refresh: rebuild the search list at the next search. If the thread is still building, a second walk alongside does not start (t454),
      // and the list is marked stale: the search waits for that walk and builds the next one (t469). If a folder read is stuck, the previous list stays until it answers (t463).
      if (cmd === 'refresh') { if (list && !diskThreads().stuck) { if (list.at) list = null; else list.stale = true; } return {}; }
      // The old shared open counts only while openIn is empty: a one-time move from the old format (t547). After that, a project absent from openIn has its panel closed.
      if (cmd === 'state') { const s = ctx.settings.get(); const o = s.openIn && typeof s.openIn === 'object' ? s.openIn : {}; return { open: Object.keys(o).length ? Object.hasOwn(o, key) && !!o[key] : !!s.open }; }
      // set replaces the whole bag (t502): the previous fields are merged, otherwise a second field would vanish on every setState.
      if (cmd === 'setState') {
        const s = ctx.settings.get();
        ctx.settings.set({ ...s, openIn: { ...(s.openIn && typeof s.openIn === 'object' ? s.openIn : {}), [key]: !!(args[0] && args[0].open) } });
        return {};
      }
      return { error: `нет команды ${cmd}` };
    },
    stop() { stopped = true; gen++; list = null; halt(); for (const c of listers) quit(c, ctx.log); listers.clear(); },
  };
};
