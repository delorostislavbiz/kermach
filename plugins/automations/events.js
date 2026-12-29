// @ts-check
// Starting automations on an event (t1916, the automation functions spec, item 6). The open program (the main process) watches: when it is closed there are no events.
// The events: commit and merge are a new line in the project's .git/logs/HEAD (the file is read as a file and git is not run, because git executes programs
// from the project's .git/config, card t1981); tab-done and tab-waiting are the daemon event { ev: 'state' } (as in sound.js), the tab's project comes from list;
// after means another automation got a run result .json that ran to the end (done, error, budget, stopped, by time).
// Protections against loops (item 6, decided 14.11):
// 1. An automation's own commits are not an event: a journal line with the kermach-auto mark (the run's GIT_REFLOG_ACTION, run.js) or with a time
//    inside a run of any automation of this project or a shared one (plus OWN_GRACE_MS after its end) counts for no automation:
//    otherwise A's commit would start B, and B's commit would start A again.
// 2. At most perHour event starts per hour (6 by default): the file events-hour.json in the runs folder, which survives a program restart.
// 3. A chain loop is not saved (store.chainLoop); if a loop is still assembled outside the window, the chain trail applies: an automation that was already in the chain does not start.
// The start is the same run process as for the button and the Scheduler (--automation id) plus --event: all the run's checks (switched off, an agent's edit
// or a change outside the window, the script, the permissions, red commands, the monthly limit) stay in run.js.
// The first watching round only remembers: old journal lines and old results start nothing.
// The "Roadmap" events (t1917, item 7) exist only for a project that has a board folder and is listened to by at least one automation (of this project or a shared one):
// card-done, phase-cards-done, phase-accepted, board-note compare the board with the previous reading (board.watch, then prime and read, as the "Roadmap" window does);
// card-waiting is a card in "waiting for an answer" longer than events.waitHours (since when it has been waiting is kept in board-wait.json, which survives a restart);
// card-error is a new "one error in a loop" state (err:…) in the "Roadmap" bag, or a card launch tab that stopped with an error (the StopFailure hook); one event per card launch.
// Protection 1 applies to the board too: an edit of a card, a phase or a note during a run of an automation of this project or a shared one (by file time) is not an event.
// A run result written as a note (t1919, run.js boardNote) has the header agent: kermach-auto <number>: it is not a board-note event and has no file time.
// Watching a folder (t1918, item 8) is the folder event of an automation with events.folder: the folder's files (no nested folders) matching the mask, new or changed.
// As a batch (the default): once files stop appearing and changing for FOLDER_QUIET_MS, one run gets the list of all of them. One by one (each): a run per file,
// the next one when the previous ends. A file open for writing (EBUSY) and an unfinished one (.crdownload, .part…) wait. If a run is in progress or the hourly limit
// is used up, the files wait in a queue and are not lost. Own writes: a file whose time falls inside a run of an automation that may write
// to this folder (ownFile) is not an event. The file list goes as a file in the runs folder (--files); run.js passes it into the task, the result .json and the script.
const fs = require('fs');
const path = require('path');
const store = require('./store');
const dirAlive = require('../../dist/main/dir-alive');
/** The project is on a server that does not answer now. @param {string} p */
const silent = (p) => !!p && dirAlive.isNet(p) && !dirAlive.ok(p);

/** The quiet time after "finished" before a turn counts as finished: done arrives several times (the title, the Stop hook). */
const PAUSE_MS = 5000;
/** How often to look at the git journals and the run results. */
const POLL_MS = 2000;
/** A commit within this time after a run ends still belongs to the run (the journal write and the process end do not coincide). */
const OWN_GRACE_MS = 10000;
/** A start was handed over but the run lock does not exist yet: for this long we count the run as going, so a second event in a row does not start a second process. */
const START_MS = 20000;
const HOUR_MS = 3600000;
/** How much of the new HEAD journal to read at once: the rest is old lines, which we skip. */
const READ_MAX = 256 * 1024;
/** The results after which the chain goes on: the run ran to the end. A refusal, a skip and "stopped by you" do not count. */
const FINISHED = new Set(['done', 'error', 'budget', 'stopped']);
/** Where a tab state must come from to count (as in sound.js): the agent itself, not a guess from the title. */
const LOUD_BY = new Set(['hook', 'osc9']);
const HOUR_FILE = 'events-hour.json';
const MARK = 'kermach-auto';
/** Since when cards have been waiting for an answer and whom we have already started (t1917): a file in the shared automations folder. */
const WAIT_FILE = 'board-wait.json';
/** How often to re-check which boards the automations listen to: building the automation list reads files. */
const LISTEN_MS = 10000;
/** Polling the board folder: once a second the file list and 50 files in rotation (board.watch). On a board of 3000 cards an edit is seen within a minute. */
const BOARD_POLL = { poll: 1000, slice: 50, delay: 500, maxWait: 2000, fast: 300 };
const BOARD_EVENTS = new Set(store.BOARD_EVENTS);
/** card-error for a card whose launch is unknown fires at most once per this time (errOnce). */
const ERR_SAME_MS = 30 * 60000;
/** Folder watching (t1918, item 8, decided 14.11): a batch goes out when files have stopped appearing and changing for this long; in one-by-one mode, when a file has not changed for this long. */
const FOLDER_QUIET_MS = 30000;
/** How often to look at the folders: the name list and the signatures of some of the files (lookFolder). */
const FOLDER_POLL_MS = 5000;
/** We do not look at more names in a folder: a list and mask over 10,000 names take about 20 ms of the main thread. */
const FOLDER_FILES_MAX = 10000;
/** How many stat calls and how many trial opens per look, for each kind of work: 200 takes about 11 and 14 ms (measured in t1918). */
const FOLDER_SLICE = 200;
/** Unfinished files of browsers and programs: such a file is still being written and the real one will appear under it, so we wait for that. */
const PARTIAL_RE = /(\.(crdownload|part|partial|download|tmp|!ut)$)|(^~\$)|(^\.~lock\.)/i;

/**
 * The kind of a HEAD journal line: 'commit', 'merge' or '' (switching branches, a reset, a rebase are not events).
 * A run's mark gives 'own'. @param {string} msg the message after the tab
 */
function kindOf(msg) {
  const m = String(msg || '').trim();
  if (m.startsWith(MARK)) return 'own';
  if (/^commit \(merge\)/.test(m) || /^merge\b/.test(m) || /^pull\b.*\b(merge|fast-forward)/i.test(m)) return 'merge';
  if (/^commit(:| \(initial\)| \(amend\))/.test(m)) return 'commit';
  return '';
}

/**
 * A HEAD journal line: "old new name <mail> seconds zone<TAB>message". null if it is not a journal line.
 * @param {string} line @returns {{ from: string, to: string, at: number, msg: string } | null}
 */
function parseLine(line) {
  const tab = line.indexOf('\t');
  const head = tab >= 0 ? line.slice(0, tab) : line;
  const m = /^([0-9a-f]{40,64}) ([0-9a-f]{40,64}) .*> (\d+) [+-]\d{4}$/.exec(head);
  if (!m) return null;
  return { from: m[1], to: m[2], at: Number(m[3]) * 1000, msg: tab >= 0 ? line.slice(tab + 1) : '' };
}

/**
 * The HEAD journal file of a project. .git is a folder or a file "gitdir: path" (a project copy, a worktree). If there is none, ''.
 * @param {string} project
 */
function headLog(project) {
  const dot = path.join(project, '.git');
  let st;
  try { st = fs.statSync(dot); } catch { return ''; }
  if (st.isDirectory()) return path.join(dot, 'logs', 'HEAD');
  try {
    if (st.size > 4096) return '';
    const m = /^gitdir:\s*(.+?)\s*$/m.exec(fs.readFileSync(dot, 'utf8'));
    return m ? path.join(path.resolve(project, m[1]), 'logs', 'HEAD') : '';
  } catch { return ''; }
}

/** The projects from the program's list (like app.js projectsOf). @param {string} dataDir @returns {string[]} */
function projectsOf(dataDir) {
  try {
    const file = path.join(dataDir, 'projects.json');
    if (fs.statSync(file).size > 8 * 1024 * 1024) return [];
    const d = JSON.parse(fs.readFileSync(file, 'utf8'));
    return Array.isArray(d.projects) ? d.projects.map((/** @type {any} */ p) => String(p.path)).filter(Boolean) : [];
  } catch { return []; }
}

const same = (/** @type {string} */ a, /** @type {string} */ b) => !!a && !!b && path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();

/** Whether the process is alive. @param {number} pid */
function alive(pid) {
  try { process.kill(pid, 0); return true; } catch (e) { return /** @type {any} */ (e).code === 'EPERM'; }
}

/** The run lock without checking the process start time (that check costs a PowerShell call): { start, stamp } or null. @param {string} dataDir @param {string} id */
function lockOf(dataDir, id) {
  try {
    const r = store.readJson(path.join(store.runsOf(dataDir, id), 'running.json'));
    return r && Number.isInteger(r.pid) && alive(r.pid) ? { start: Date.parse(String(r.start || '')) || 0, stamp: String(r.stamp || '') } : null;
  } catch { return null; }
}

/**
 * The hourly limit (protection 2): the event starts of the last hour, from the file in the runs folder. Returns whether one more is allowed; if it is, the time is recorded.
 * @param {string} dataDir @param {string} id @param {number} perHour @param {number} now
 */
function takeHour(dataDir, id, perHour, now) {
  const file = path.join(store.runsOf(dataDir, id), HOUR_FILE);
  /** @type {number[]} */
  let at = [];
  try { const d = store.readJson(file); if (d && Array.isArray(d.at)) at = d.at.map((/** @type {any} */ x) => Date.parse(String(x))).filter((/** @type {number} */ t) => t > now - HOUR_MS && t <= now + 60000); } catch {}
  if (at.length >= perHour) return { ok: false, count: at.length };
  at.push(now);
  store.writeAtomic(file, JSON.stringify({ at: at.map((t) => new Date(t).toISOString()) }, null, 2));
  return { ok: true, count: at.length };
}

/**
 * Starts a run on an event: the same process as the "Run" button (app.js command), plus --event, --chain and --detail.
 * @param {string} id @param {import('./run').Trigger} tr @param {(m: string) => void} log
 */
function spawnRun(id, tr, log) {
  const { exe, args } = require('./app').command();
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const extra = require('./run').eventArgs(tr);
  const p = require('child_process').spawn(exe, [...args, '--automation', id, ...extra], { detached: true, windowsHide: true, stdio: 'ignore', env });
  p.on('error', (e) => log(`прогон ${id} не запущен: ${e.message}`));
  p.unref();
  return p.pid;
}

/**
 * The event hub: one per process. c.launch, c.now, c.projects, c.pollMs, c.pauseMs, c.board, c.bag, c.boardPoll, c.folderQuietMs, c.folderPollMs are for probes.
 * @param {{ dataDir: string, log: (m: string) => void, launch?: (id: string, tr: import('./run').Trigger) => void, now?: () => number,
 *   projects?: () => string[], pollMs?: number, pauseMs?: number, pluginOn?: () => boolean, board?: any, bag?: () => any, boardPoll?: Record<string, number>,
 *   folderQuietMs?: number, folderPollMs?: number }} c
 */
function createHub(c) {
  const now = c.now || (() => Date.now());
  const board = c.board || require('../roadmap/board');
  /**
   * The "Roadmap" bag in the program settings: stalled cards (stalls) and card launches (runs). pluginSettingsOf, not get():
   * get() copies all the settings (the "Roadmap" bag is up to 2 MB), and here it is read on every watching round.
   */
  const bag = c.bag || (() => { try { return require('../../dist/main/settings').pluginSettingsOf('roadmap') || {}; } catch { return {}; } });
  const projects = c.projects || (() => projectsOf(c.dataDir));
  const log = (/** @type {string} */ m) => c.log(`события автоматизаций: ${m}`);
  const launch = c.launch || ((/** @type {string} */ id, /** @type {import('./run').Trigger} */ tr) => { const pid = spawnRun(id, tr, log); log(`${id}: прогон по событию ${tr.kind} запущен, pid ${pid}`); });
  /** The HEAD journal per project: the file and how many bytes are already read. @type {Map<string, { file: string, size: number }>} */
  const heads = new Map();
  /** The last counted run of an automation. @type {Map<string, string>} */
  const lasts = new Map();
  /** When an event start was handed over, until the lock appears. @type {Map<string, number>} */
  const started = new Map();

  // A full read (realpath and the files of each description) happens only when the cheap fingerprint changed (t2095): otherwise the watching round
  // once per 10 s held the main thread for 110–130 ms with 49 descriptions. The objects are shared between calls: do not change them.
  let cache = { stamp: '', all: /** @type {import('./store').Item[]} */ ([]) };
  /** Our own automations that listen to events. */
  const items = () => {
    const ps = projects();
    const stamp = store.listStamp(c.dataDir, ps);
    if (stamp !== cache.stamp) cache = { stamp, all: store.list(c.dataDir, ps).filter((i) => !i.foreign && !i.error && i.cfg) };
    return cache.all;
  };

  /**
   * A time inside a run of an automation of this project or a shared one (protection 1): whose run it is, or ''. For commits and board edits.
   * early is the allowance before the run starts, in ms: a git journal line has a time to the second (2000), a board file has an exact one, and the run's agent
   * edits the board only after the run starts (0, t1917): otherwise a person's edit a moment before another run started would be lost.
   * @param {string} project @param {number} at @param {import('./store').Item[]} all @param {number} [early]
   */
  const ownAt = (project, at, all, early = 2000) => {
    for (const i of all) {
      if (i.project && !same(i.project, project)) continue;
      const lk = lockOf(c.dataDir, i.id);
      if (lk && at >= lk.start - early) return `идёт прогон ${i.id}`;
      for (const r of store.runs(c.dataDir, i.id, 3)) {
        const a = Date.parse(String(r.start || ''));
        const b = Date.parse(String(r.end || ''));
        if (a && b && at >= a - early && at <= b + OWN_GRACE_MS) return `во время прогона ${i.id} ${r.stamp}`;
      }
    }
    return '';
  };

  /**
   * A run's commit (protection 1): the mark in the message, or a line time inside a run of an automation of this project or a shared one.
   * @param {string} project @param {{ at: number, msg: string }} e @param {import('./store').Item[]} all
   */
  const ownCommit = (project, e, all) => (kindOf(e.msg) === 'own' ? 'метка kermach-auto' : ownAt(project, e.at, all));

  const nameOf = (/** @type {import('./store').Item} */ i) => `${i.id} «${(i.cfg && i.cfg.name) || i.id}»`;

  /**
   * Whether an automation may be started on an event now: it is enabled, no run is going, the hourly limit is not used up (then the start time is recorded).
   * Returns { ok, count, per } or { ok: false, why: off | busy | limit | error, text }; text is for the journal.
   * @param {import('./store').Item} i @param {string} kind
   */
  const gate = (i, kind) => {
    const e = /** @type {any} */ (i.cfg).events || {};
    // One that is switched off, edited by an agent or changed outside the window is not started (the run would refuse itself too: run.js).
    if (!i.on) return { ok: false, why: 'off', text: `${kind} — выключена${i.agent ? ` (${i.agent === 'outside' ? 'изменена мимо окна' : 'правка агента'})` : ''}, не запускаю`, count: 0, per: 0 };
    const t = now();
    const st = started.get(i.id) || 0;
    if (lockOf(c.dataDir, i.id) || t - st < START_MS) return { ok: false, why: 'busy', text: `${kind} — прогон уже идёт, событие пропущено`, count: 0, per: 0 };
    const per = Number.isInteger(e.perHour) ? e.perHour : store.PER_HOUR;
    let h;
    try { h = takeHour(c.dataDir, i.id, per, t); } catch (err) { return { ok: false, why: 'error', text: `счёт запусков в час не записан (${err instanceof Error ? err.message : err}) — не запускаю`, count: 0, per }; }
    if (!h.ok) return { ok: false, why: 'limit', text: `${kind} — уже ${h.count} запусков по событию за час, предел ${per}: не запускаю`, count: h.count, per };
    started.set(i.id, t);
    return { ok: true, why: '', text: '', count: h.count, per };
  };

  /**
   * An event: who it is for and whether to start. ev.project is the event's project (git, a tab); ev.from and ev.chain belong to a chain.
   * Returns what happened for each matching automation: why '' means started, otherwise off | busy | limit | error | loop | launch.
   * opts.quiet(id, why) returning true means do not write the gate refusal to the journal (a repeat of the same refusal on the next round, pollWait).
   * @param {{ kind: string, project?: string, from?: string, chain?: string[], detail: string }} ev
   * @param {import('./store').Item[]} [all]
   * @param {{ quiet?: (id: string, why: string) => boolean }} [opts]
   * @returns {{ id: string, why: string }[]}
   */
  const dispatch = (ev, all = items(), opts = {}) => {
    /** @type {{ id: string, why: string }[]} */
    const res = [];
    const chain = ev.chain || [];
    for (const i of all) {
      const e = /** @type {any} */ (i.cfg).events;
      if (!e) continue;
      const hit = ev.kind === 'after'
        ? Array.isArray(e.after) && e.after.includes(ev.from)
        : Array.isArray(e.on) && e.on.includes(ev.kind) && (!i.project || same(i.project, ev.project || ''));
      if (!hit) continue;
      const name = nameOf(i);
      // Protection 3 at run time: this automation was already in the chain, so it is a loop.
      if (i.on && ev.kind === 'after' && (chain.includes(i.id) || ev.from === i.id)) { log(`${name}: после ${ev.from} — уже была в цепочке ${chain.join(' → ')}, круг, не запускаю`); res.push({ id: i.id, why: 'loop' }); continue; }
      const g = gate(i, ev.kind);
      if (!g.ok) { if (!(opts.quiet && opts.quiet(i.id, g.why))) log(`${name}: ${g.text}`); res.push({ id: i.id, why: g.why }); continue; }
      log(`${name}: запуск по событию ${ev.kind}${ev.project ? ` в ${ev.project}` : ''}${ev.from ? ` после ${ev.from}` : ''} (${g.count}-й за час из ${g.per})`);
      try { launch(i.id, { kind: ev.kind, chain: ev.kind === 'after' ? [...chain, /** @type {string} */ (ev.from)] : [], detail: String(ev.detail || '').slice(0, 300) }); res.push({ id: i.id, why: '' }); }
      catch (err) { log(`${name}: прогон не запущен: ${err instanceof Error ? err.message : err}`); res.push({ id: i.id, why: 'launch' }); }
    }
    return res;
  };

  /** The new lines of the projects' HEAD journals. The first look at a file only remembers its size. */
  const pollGit = () => {
    /** @type {{ kind: string, project: string, detail: string, at: number, msg: string }[]} */
    const evs = [];
    const seen = new Set();
    for (const p of projects()) {
      const key = path.resolve(p).toLowerCase();
      seen.add(key);
      const file = silent(p) ? '' : headLog(p); // when the server answers again, the journal is remembered anew
      let size = -1;
      try { size = file ? fs.statSync(file).size : -1; } catch {}
      const was = heads.get(key);
      if (!was || was.file !== file || size < 0) { heads.set(key, { file, size: Math.max(size, 0) }); continue; }
      if (size < was.size) { heads.set(key, { file, size }); continue; } // the file got shorter, so it was rewritten: remember it anew
      if (size === was.size) continue;
      const from = Math.max(was.size, size - READ_MAX);
      const buf = Buffer.alloc(size - from);
      let fd = -1;
      try { fd = fs.openSync(file, 'r'); fs.readSync(fd, buf, 0, buf.length, from); } catch { continue; } finally { if (fd >= 0) try { fs.closeSync(fd); } catch {} }
      const text = buf.toString('utf8');
      // The last line may be incomplete: take text up to the last line break and leave the rest for next time.
      const end = text.lastIndexOf('\n');
      if (end < 0) continue;
      heads.set(key, { file, size: from + Buffer.byteLength(text.slice(0, end + 1)) });
      for (const line of text.slice(0, end).split('\n')) {
        const e = parseLine(line.replace(/\r$/, ''));
        if (!e) continue;
        const k = kindOf(e.msg);
        if (k) evs.push({ kind: k, project: p, detail: e.msg.slice(0, 200), at: e.at, msg: e.msg });
      }
    }
    for (const k of [...heads.keys()]) if (!seen.has(k)) heads.delete(k);
    if (!evs.length) return;
    const all = items();
    for (const e of evs) {
      const own = ownCommit(e.project, e, all);
      if (own) { log(`${e.kind} в ${e.project} — коммит автоматизации (${own}), не событие: «${e.detail}»`); continue; }
      dispatch({ kind: e.kind, project: e.project, detail: e.detail }, all);
    }
  };

  /** New run results: the chain. The first look only remembers the last run. */
  const pollChain = () => {
    const ids = new Set();
    const reg = store.registry(c.dataDir);
    for (const id of Object.keys(reg)) if (store.ID_RE.test(id)) ids.add(id);
    try { for (const d of fs.readdirSync(store.commonRoot(c.dataDir))) if (store.ID_RE.test(d)) ids.add(d); } catch {}
    /** @type {{ kind: string, from: string, chain: string[], detail: string }[]} */
    const evs = [];
    for (const id of ids) {
      // The server of the project is silent: its runs are unknown. Counted as "none", the old ones would look new when it answers.
      if (silent((reg[id] || {}).project || '')) continue;
      const newest = store.runDirs(c.dataDir, id)[0] || '';
      if (!lasts.has(id)) { lasts.set(id, newest); continue; }
      if (!newest || newest === lasts.get(id)) continue;
      const res = store.readResult(path.join(store.runsOf(c.dataDir, id), newest));
      // No result yet means the run is going, so wait; no lock means the run was cut off and there will be no result.
      if (!res.status) { const lk = lockOf(c.dataDir, id); if (lk && lk.stamp === newest) continue; }
      lasts.set(id, newest);
      if (!FINISHED.has(res.status)) continue;
      const chain = res.trigger && Array.isArray(res.trigger.chain) ? res.trigger.chain.filter((/** @type {any} */ x) => typeof x === 'string' && store.ID_RE.test(x)) : [];
      evs.push({ kind: 'after', from: id, chain, detail: `${id} ${newest}: ${res.status}` });
    }
    if (!evs.length) return;
    const all = items();
    for (const e of evs) dispatch(e, all);
  };

  // ——— "Roadmap" events (t1917) ———
  const active = c.pluginOn || (() => true);
  /** The project key, as in the "Roadmap" bag (roadmap/main.js key). @param {string} p */
  const bagKey = (p) => (process.platform === 'win32' ? path.resolve(p).toLowerCase() : path.resolve(p));
  /** The board events that an automation listens to. @param {import('./store').Item} i @returns {string[]} */
  const boardKinds = (i) => { const e = i.cfg && /** @type {any} */ (i.cfg).events; return e && Array.isArray(e.on) ? e.on.filter((/** @type {string} */ k) => BOARD_EVENTS.has(k)) : []; };
  /** Whether an automation listens to this board event of this project. @param {import('./store').Item} i @param {string} kind @param {string} project */
  const hears = (i, kind, project) => boardKinds(i).includes(kind) && (!i.project || same(i.project, project));
  /**
   * The boards being watched: project key to state. snap is the previous reading (null means not read yet: the first reading only remembers).
   * @type {Map<string, { project: string, snap: any, busy: Promise<void> | null, again: boolean, closed: boolean, close: () => void }>}
   */
  const boards = new Map();
  /** The automations that listen to a board, as of the last listen() review (for checking the waiting period; a start takes the list anew). */
  let hearers = /** @type {import('./store').Item[]} */ ([]);
  let listenAt = 0;
  /** Cards that stalled with an error and were already seen: project key to "card|state|time". @type {Map<string, Set<string>>} */
  const errSeen = new Map();
  /**
   * The cards for which card-error was already delivered: project key to card to the card launch (started from the bag) and the time. One failure gives two signals:
   * first "one error in a loop" while the tab still works, then the tab stops with an error. The event fires once per card launch;
   * when the launch is unknown (0), once per ERR_SAME_MS.
   * @type {Map<string, Map<string, { run: number, at: number }>>}
   */
  const errFired = new Map();
  /** Delivers card-error for card id, if it was not yet delivered for this launch of the card. @param {string} k @param {string} id @param {number} run */
  const errOnce = (k, id, run) => {
    const m = errFired.get(k) || new Map();
    errFired.set(k, m);
    const was = m.get(id);
    const t = now();
    if (was && ((run && was.run === run) || (!run && t - was.at < ERR_SAME_MS))) return false;
    m.set(id, { run, at: t });
    return true;
  };
  const waitFile = path.join(store.commonRoot(c.dataDir), WAIT_FILE);
  /**
   * Since when a card has been waiting for an answer and which automations were already started for that wait: project key to card to record.
   * @type {Record<string, Record<string, { since: number, fired: string[], title: string }>>}
   */
  let waits = {};
  try {
    const d = store.readJson(waitFile);
    if (d && typeof d === 'object') for (const [k, cards] of Object.entries(d)) {
      if (!cards || typeof cards !== 'object') continue;
      for (const [id, r] of Object.entries(/** @type {any} */ (cards))) {
        const since = Date.parse(String(r && r.since));
        if (/^t\d{1,6}$/.test(id) && since) (waits[k] = waits[k] || {})[id] = { since, fired: Array.isArray(r.fired) ? r.fired.filter((/** @type {any} */ x) => typeof x === 'string' && store.ID_RE.test(x)) : [], title: String(r.title || '').slice(0, 200) };
      }
    }
  } catch { waits = {}; }
  const saveWaits = () => {
    /** @type {Record<string, any>} */
    const out = {};
    for (const [k, cards] of Object.entries(waits)) if (Object.keys(cards).length) out[k] = Object.fromEntries(Object.entries(cards).map(([id, r]) => [id, { since: new Date(r.since).toISOString(), fired: r.fired, title: r.title }]));
    try { store.writeAtomic(waitFile, JSON.stringify(out, null, 2)); } catch (e) { log(`ожидание ответа карт не записано: ${e instanceof Error ? e.message : e}`); }
  };

  /** The file's edit time is the event time (like the time of a git journal line): an edit during a run belongs to that run. @param {string} f */
  const mtime = (f) => { try { return fs.statSync(f).mtimeMs; } catch { return now(); } };
  /** @param {any} d @param {string} f */
  const fileOf = (d, f) => (path.isAbsolute(f) ? f : path.join(d.root, f));
  const draft = (/** @type {any} */ t) => String((t.extra && t.extra.draft) || '').trim().toLowerCase() === 'да';

  /**
   * Compares a new board reading with the previous one and sends the events. A card, phase or note whose file cannot be read right now (it is being written)
   * stays as it was last time: otherwise its closing after the read would look like a new card and not a status change.
   * @param {string} k @param {{ project: string, snap: any }} b @param {any} d the board that was read (board.read)
   */
  const diff = (k, b, d) => {
    if (!d.exists) return;
    const prev = b.snap;
    const bad = new Set(d.errors.map((/** @type {any} */ e) => e.file));
    /** @type {Map<string, { status: string, phase: string, draft: boolean, title: string, file: string }>} */
    const cards = new Map();
    if (prev) for (const [id, v] of prev.cards) if (bad.has(`${id}.md`)) cards.set(id, v);
    for (const t of d.cards) cards.set(t.id, { status: t.status, phase: t.phase, draft: draft(t), title: String(t.title || ''), file: fileOf(d, t.file) });
    /** The cards of a phase without drafts: phase to cards. @type {Map<string, { status: string, file: string }[]>} */
    const byPhase = new Map();
    for (const t of cards.values()) if (t.phase && !t.draft) { const l = byPhase.get(t.phase); if (l) l.push(t); else byPhase.set(t.phase, [t]); }
    /** @type {Map<string, { status: string, all: boolean, title: string, file: string }>} */
    const phases = new Map();
    if (prev) for (const [id, v] of prev.phases) if (bad.has(`${id}.md`)) phases.set(id, v);
    for (const f of d.phases) {
      const list = byPhase.get(f.id) || [];
      phases.set(f.id, { status: f.status, all: list.length > 0 && list.every((t) => t.status === 'готово'), title: String(f.title || ''), file: fileOf(d, f.file) });
    }
    /** @type {Set<string>} */
    const notes = new Set(prev ? [...prev.notes].filter((id) => bad.has(`${id}.md`)) : []);
    for (const x of d.decisions) notes.add(x.id);
    b.snap = { cards, phases, notes };
    // Waiting for an answer: counted from the first look at a card in the "waiting for an answer" status; when it leaves that status we forget it (a new wait is a new count and a new start).
    const w = waits[k] = waits[k] || {};
    let wch = false;
    for (const [id, t] of cards) if (t.status === 'ждёт ответа' && !t.draft && !w[id]) { w[id] = { since: now(), fired: [], title: t.title.slice(0, 200) }; wch = true; }
    for (const id of Object.keys(w)) { const t = cards.get(id); if (!t || t.status !== 'ждёт ответа' || t.draft) { delete w[id]; wch = true; } }
    if (wch) saveWaits();
    if (!prev) return; // the first reading only remembers
    /** @type {{ kind: string, at: number, detail: string }[]} */
    const evs = [];
    for (const [id, t] of cards) {
      const was = prev.cards.get(id);
      if (was && was.status !== 'готово' && t.status === 'готово') evs.push({ kind: 'card-done', at: mtime(t.file), detail: `${id} ${t.title}` });
    }
    for (const [id, f] of phases) {
      const was = prev.phases.get(id);
      if (!was) continue;
      // The event time is the last edit of the phase's cards: stat is called only here, on the transition, and not on every board reading.
      if (!was.all && f.all) evs.push({ kind: 'phase-cards-done', at: Math.max(0, ...(byPhase.get(id) || []).map((t) => mtime(t.file))), detail: `${id} ${f.title}` });
      if (was.status !== 'готова' && f.status === 'готова') evs.push({ kind: 'phase-accepted', at: mtime(f.file), detail: `${id} ${f.title}` });
    }
    for (const x of d.decisions) {
      if (prev.notes.has(x.id) || x.type !== 'заметка' || x.cancelled) continue;
      // A run result written as a note (t1919, item 11): the header agent: kermach-auto <number> is not an event for any automation, like a commit with the mark.
      // The file time does not help here if the run was cut off before the result .json (a lock failure): the mark catches this case too.
      if (kindOf(String(x.agent || '')) === 'own') { log(`board-note в ${b.project} — итог прогона автоматизации (${String(x.agent).slice(0, 40)}), не событие: «${x.id} ${String(x.title || '').slice(0, 200)}»`); continue; }
      evs.push({ kind: 'board-note', at: mtime(fileOf(d, x.file)), detail: `${x.id} ${x.title}` });
    }
    if (!evs.length || !active()) return;
    const all = items();
    for (const e of evs) {
      // Protection 1: the board edit was made by an automation run (a card closed, a note created), so it is not an event for any automation.
      const own = ownAt(b.project, e.at, all, 0);
      if (own) { log(`${e.kind} в ${b.project} — правка доски во время прогона (${own}), не событие: «${e.detail.slice(0, 200)}»`); continue; }
      dispatch({ kind: e.kind, project: b.project, detail: e.detail.slice(0, 200) }, all);
    }
  };

  /** Reads the board (a warm-up, then a read on top of it, like the "Roadmap" window) and compares. One read at a time; an edit during a read means one more round. @param {string} k */
  const scan = (k) => {
    const b = boards.get(k);
    if (!b || b.closed) return Promise.resolve();
    if (b.busy) { b.again = true; return b.busy; }
    const run = (async () => {
      do {
        b.again = false;
        try { await board.prime(b.project, { fresh: true }); } catch { /* read() will read it itself */ }
        if (b.closed) return;
        try { diff(k, b, board.read(b.project, { primed: true })); } catch (e) { log(`доска ${b.project}: ${e instanceof Error ? e.message : e}`); }
      } while (b.again && !b.closed);
    })().finally(() => { b.busy = null; });
    b.busy = run;
    return run;
  };

  /**
   * Which boards to listen to: a project from the program's list that has a board folder and has an automation with a board event (its own or a shared one).
   * A new board gets watching and a first reading (only remember); a board nobody listens to any more is released.
   * @param {import('./store').Item[]} [all]
   */
  const listen = (all = items()) => {
    listenAt = Date.now();
    hearers = all.filter((i) => boardKinds(i).length);
    /** @type {Map<string, string>} */
    const want = new Map();
    if (hearers.length) for (const p of projects()) {
      if (!hearers.some((i) => !i.project || same(i.project, p))) continue;
      // We do not poll a dead network project (dir-alive, t1300): a stat on it holds the main thread.
      try { if (!require('../../dist/main/dir-alive').ok(p) || !fs.statSync(board.root(p)).isDirectory()) continue; } catch { continue; }
      want.set(bagKey(p), p);
    }
    for (const [k, b] of boards) if (!want.has(k)) { b.closed = true; b.close(); boards.delete(k); errSeen.delete(k); errFired.delete(k); }
    for (const [k, p] of want) {
      if (boards.has(k)) continue;
      const b = { project: p, snap: null, busy: /** @type {Promise<void> | null} */ (null), again: false, closed: false, close: () => {} };
      boards.set(k, b);
      const w = board.watch(p, () => { scan(k); }, { ...BOARD_POLL, ...(c.boardPoll || {}), log: (/** @type {string} */ s) => log(s) });
      b.close = () => w.close();
      scan(k);
    }
  };

  /** Cards waiting for an answer longer than waitHours: one start per wait for each automation. */
  const pollWait = () => {
    if (!boards.size) return;
    /** @param {import('./store').Item[]} list */
    const due = (list) => {
      /** @type {{ k: string, id: string, i: import('./store').Item, h: number }[]} */
      const out = [];
      for (const [k, b] of boards) for (const [id, r] of Object.entries(waits[k] || {})) for (const i of list) {
        if (!hears(i, 'card-waiting', b.project) || r.fired.includes(i.id)) continue;
        const e = /** @type {any} */ (i.cfg).events;
        const h = Number.isInteger(e.waitHours) ? e.waitHours : store.WAIT_HOURS;
        if (now() - r.since >= h * HOUR_MS) out.push({ k, id, i, h });
      }
      return out;
    };
    if (!due(hearers).length) return;
    // The time is up, so take the automation list anew: one switched off a minute ago must not start from the old list.
    const list = due(items());
    // The cards of one automation in one project go as one run with all of them (t2089): otherwise the second card of the same round
    // would be lost for good to the "a run is already going" refusal.
    /** @type {Map<string, { k: string, i: import('./store').Item, h: number, ids: string[] }>} */
    const groups = new Map();
    for (const x of list) {
      const g = groups.get(`${x.k}\n${x.i.id}`);
      if (g) g.ids.push(x.id); else groups.set(`${x.k}\n${x.i.id}`, { k: x.k, i: x.i, h: x.h, ids: [x.id] });
    }
    let ch = false;
    for (const [key, g] of groups) {
      const b = /** @type {any} */ (boards.get(g.k));
      const w = waits[g.k];
      const what = g.ids.map((id) => `${id} ${w[id].title}`).join('; ');
      const detail = g.ids.length > 1 ? `ждут ответа дольше ${g.h} ч: ${what}` : `${what} — ждёт ответа дольше ${g.h} ч`;
      const res = dispatch({ kind: 'card-waiting', project: b.project, detail }, [g.i], { quiet: (_id, why) => waitSkip.get(key) === why });
      const r = res.find((x) => x.id === g.i.id);
      // fired is set only after the start (t2089). Busy, the hourly limit hit, or the count not written: retry on the next round;
      // switched off or the start failed: the event counts as delivered, as before (otherwise it would repeat every round).
      if (r && (r.why === 'busy' || r.why === 'limit' || r.why === 'error')) { waitSkip.set(key, r.why); continue; }
      waitSkip.delete(key);
      for (const id of g.ids) w[id].fired.push(g.i.id);
      ch = true;
    }
    if (ch) saveWaits();
  };
  /** The last pollWait refusal for a board and automation pair: the same refusal on the next round is not written to the journal. @type {Map<string, string>} */
  const waitSkip = new Map();

  /** A new "one error in a loop" state in the "Roadmap" bag (stallNote, err:…). The first look at a project only remembers. */
  const pollStalls = () => {
    if (!boards.size) return;
    const st = (bag() || {}).stalls || {};
    /** @type {{ kind: string, project: string, detail: string }[]} */
    const evs = [];
    for (const [k, b] of boards) {
      const mine = st[k] && typeof st[k] === 'object' ? st[k] : {};
      /** @type {Set<string>} */
      const ids = new Set();
      for (const [id, r] of Object.entries(mine)) if (r && typeof r.key === 'string' && r.key.startsWith('err:')) ids.add(`${id}|${r.key}|${r.at}`);
      const was = errSeen.get(k);
      errSeen.set(k, ids);
      if (!was) continue;
      for (const x of ids) {
        if (was.has(x)) continue;
        const id = x.split('|')[0];
        if (!errOnce(k, id, Number(mine[id].run) || 0)) { log(`${id} в ${b.project}: card-error по этому запуску карты уже был — не повторяю`); continue; }
        evs.push({ kind: 'card-error', project: b.project, detail: `${id}: ${String(mine[id].why || '').slice(0, 200)}` });
      }
    }
    if (!evs.length) return;
    const all = items();
    for (const e of evs) dispatch(e, all);
  };

  /** The card of tab sid from the project's "Roadmap" launches: '' means the tab is not a card launch. @param {string} project @param {string} sid */
  const cardOfTab = (project, sid) => {
    const runs = (bag() || {}).runs || {};
    const mine = runs[bagKey(project)] || {};
    for (const [id, r] of Object.entries(mine)) if (r && /** @type {any} */ (r).sid === sid) return id;
    return '';
  };

  /**
   * A tab stopped with an error (the StopFailure hook): if the tab is a "Roadmap" card launch, the card-error event fires, once per card launch (errOnce).
   * Returns the card for which the event was delivered, or ''. @param {string} project @param {string} sid
   */
  const tabError = (project, sid) => {
    const k = bagKey(project);
    const runs = ((bag() || {}).runs || {})[k] || {};
    const id = cardOfTab(project, sid);
    if (!id) return '';
    if (!errOnce(k, id, Number(runs[id] && runs[id].started) || 0)) { log(`${id} в ${project}: card-error по этому запуску карты уже был — не повторяю`); return ''; }
    tab({ kind: 'card-error', project, detail: `${id}: вкладка ${sid} встала с ошибкой` });
    return id;
  };

  /** Stops watching the boards (the program exits, probes). */
  let closed = false;
  const close = () => { closed = true; for (const b of boards.values()) { b.closed = true; b.close(); } boards.clear(); for (const s of folders.values()) unwatch(s); folders.clear(); };

  // ——— Watching a folder (t1918, item 8) ———
  const quietMs = c.folderQuietMs || FOLDER_QUIET_MS;
  const folderPollMs = c.folderPollMs === undefined ? FOLDER_POLL_MS : c.folderPollMs;
  /**
   * The folders being watched: automation number to state. key is the path, mask and mode: if they change, look anew (the first look only remembers).
   * seen is the signature of each file (size and edit time; '' means the name is known from the first look and the signature is not taken yet), pending is the files
   * changed since the last run: when is when the watcher saw the last change (the now clock), t is the file time for the "own writes" protection,
   * ok means checked as "not open for writing"; queue is the paths ready for a run. watch is the fs.watch of the folder: which names changed (dirty), and their stat goes
   * first; ring is the place from which to take the signatures of the rest in rotation (the fallback if fs.watch is missing or missed something).
   * @typedef {{ key: string, dir: string, mask: string, each: boolean, seen: Map<string, string> | null, pending: Map<string, { sig: string, when: number, t: number, ok: boolean }>,
   *   last: number, queue: { file: string, t: number }[], said: string, retry: number, over: boolean, dead: boolean, watch: fs.FSWatcher | null, dirty: Set<string>, ring: number }} FolderState
   * @type {Map<string, FolderState>}
   */
  const folders = new Map();
  /** Windows watching of the folder's names (ReadDirectoryChangesW): what changed gets a stat in the same look. If it fails, only the rotation remains. @param {FolderState} s */
  const watchDir = (s) => {
    try {
      const w = fs.watch(s.dir, { persistent: false }, (_ev, name) => { if (name) s.dirty.add(String(name)); });
      w.on('error', () => { try { w.close(); } catch {} if (s.watch === w) s.watch = null; });
      s.watch = w;
    } catch { s.watch = null; }
  };
  /** @param {FolderState} s */
  const unwatch = (s) => { if (s.watch) try { s.watch.close(); } catch {} s.watch = null; };
  let folderListAt = 0;
  let folderPollAt = 0;
  /** Folder child is inside folder parent, or is the same one. @param {string} parent @param {string} child */
  const inside = (parent, child) => {
    const r = path.relative(path.resolve(parent).toLowerCase(), path.resolve(child).toLowerCase());
    return r === '' || (!r.startsWith('..') && !path.isAbsolute(r));
  };

  /** Which automations watch a folder: create the state of a new one (the first look only remembers), forget one that went away or changed. */
  const watchFolders = (all = items()) => {
    folderListAt = Date.now();
    const want = new Set();
    for (const i of all) {
      const f = /** @type {any} */ (i.cfg).events && /** @type {any} */ (i.cfg).events.folder;
      if (!f || typeof f.path !== 'string') continue;
      // An unapproved description (t2087): created or edited by an agent, or changed outside the window, so we do not watch the folder until the person says "yes". One the person switched off is still watched (t1918).
      if (i.agent) continue;
      // A network folder only after a separate red "yes" (t2087): a look at \\server gives the server the Windows sign-in data.
      const nf = store.netFolderState(c.dataDir, i);
      if (nf && nf.code !== 'ok') continue;
      const each = f.each === true;
      const mask = typeof f.mask === 'string' ? f.mask : '';
      const key = `${path.resolve(f.path).toLowerCase()}\n${mask}\n${each}`;
      want.add(i.id);
      const was = folders.get(i.id);
      if (was && was.key === key) continue;
      if (was) { log(`${nameOf(i)}: папка, маска или режим изменились — смотрю папку ${f.path} заново`); unwatch(was); }
      folders.set(i.id, { key, dir: path.resolve(f.path), mask, each, seen: null, pending: new Map(), last: 0, queue: [], said: '', retry: 0, over: false, dead: false, watch: null, dirty: new Set(), ring: 0 });
    }
    for (const [id, s] of [...folders]) if (!want.has(id)) { unwatch(s); folders.delete(id); }
  };

  /**
   * The file edit was made by a run (the protection "own writes do not count"): the file time falls inside a run of an automation that may write to this folder:
   * the automation itself, an automation with a script (a script writes anywhere), one whose work folder or runs folder surrounds this folder,
   * one with the "write to the project" permission if the folder is inside its project; any automation of the project, in the folder of its board: a run result lands there as a note (t1919).
   * The run windows are read once; the result is a check by file time: whose run it is, or ''.
   * @param {string} id @param {string} dir @param {import('./store').Item[]} all @returns {(t: number) => string}
   */
  const ownFile = (id, dir, all) => {
    /** @type {{ a: number, b: number, who: string }[]} */
    const spans = [];
    /** The project's board folder, or '' (an incomplete path is refused by board.root). @param {string} p */
    const boardDir = (p) => { try { return p ? board.root(p) : ''; } catch { return ''; } };
    for (const i of all) {
      const cfg = /** @type {any} */ (i.cfg);
      const bd = boardDir(i.project);
      const may = i.id === id || !!cfg.script || inside(store.workOf(c.dataDir, i.id), dir) || inside(store.runsOf(c.dataDir, i.id), dir) || (!!i.project && !!cfg.writeProject && inside(i.project, dir))
        || (!!bd && inside(bd, dir));
      if (!may) continue;
      const lk = lockOf(c.dataDir, i.id);
      if (lk) spans.push({ a: lk.start, b: Infinity, who: `идёт прогон ${i.id}` });
      for (const r of store.runs(c.dataDir, i.id, 3)) {
        const a = Date.parse(String(r.start || ''));
        const b = Date.parse(String(r.end || ''));
        if (a && b) spans.push({ a, b: b + OWN_GRACE_MS, who: `во время прогона ${i.id} ${r.stamp}` });
      }
    }
    return (t) => { const x = spans.find((s) => t >= s.a && t <= s.b); return x ? x.who : ''; };
  };

  /** The file is still open for writing by another program: it cannot be opened for writing (EBUSY). Opening changes nothing in the file. @param {string} f */
  const writing = (f) => {
    let fd = -1;
    try { fd = fs.openSync(f, 'r+'); return false; } catch (e) { return /** @type {any} */ (e).code === 'EBUSY'; } finally { if (fd >= 0) try { fs.closeSync(fd); } catch {} }
  };

  /**
   * One look at a folder: new and changed files go to pending; those quiet for longer than quietMs and not busy being written go to the run queue.
   * The main thread: the whole name list (5000 names take about 10 ms), stat and a trial open in portions of FOLDER_SLICE (about 55 and 70 µs per file,
   * measured in t1918): new names, names from fs.watch, the waiting ones, and a rotation over the rest. A batch of thousands of new files is processed over several looks.
   * @param {string} id @param {FolderState} s
   */
  const lookFolder = (id, s) => {
    // We do not touch a dead network path (dir-alive, t1300): a stat on it holds the main thread.
    let ents;
    try {
      if (!require('../../dist/main/dir-alive').ok(s.dir)) throw new Error('папка недоступна');
      ents = fs.readdirSync(s.dir, { withFileTypes: true });
    } catch (e) {
      if (!s.dead) log(`${id}: папка ${s.dir} не читается (${e instanceof Error ? e.message : e}) — жду, пока появится`);
      s.dead = true;
      return;
    }
    if (s.dead) log(`${id}: папка ${s.dir} снова читается`);
    s.dead = false;
    const names = ents.filter((d) => d.isFile() && !PARTIAL_RE.test(d.name) && store.maskHit(d.name, s.mask)).map((d) => d.name);
    if (names.length > FOLDER_FILES_MAX && !s.over) log(`${id}: в папке ${s.dir} файлов ${names.length} — смотрю первые ${FOLDER_FILES_MAX}`);
    s.over = names.length > FOLDER_FILES_MAX;
    const list = names.slice(0, FOLDER_FILES_MAX);
    // The first look only remembers the names; the rotation takes the signatures and this does not count as a change.
    if (!s.seen) { s.seen = new Map(list.map((n) => [n, ''])); s.dirty.clear(); watchDir(s); return; }
    if (!s.watch) watchDir(s);
    const present = new Set(list);
    for (const n of [...s.seen.keys()]) if (!present.has(n)) { s.seen.delete(n); s.pending.delete(n); } // deleted before the run, so it is not in the list
    const dirty = new Set([...s.dirty].filter((n) => present.has(n)));
    s.dirty.clear();
    /** Whose signatures to take in this look: new names (up to FOLDER_SLICE, the rest in the next look), those from fs.watch, the waiting ones, and a rotation over the rest. */
    const want = new Set();
    let fresh = 0;
    for (const n of list) if (!s.seen.has(n) && fresh < FOLDER_SLICE) { want.add(n); fresh++; }
    for (const n of dirty) want.add(n);
    let k = 0;
    for (const n of s.pending.keys()) { if (k++ >= FOLDER_SLICE) break; want.add(n); }
    for (let j = 0; j < Math.min(FOLDER_SLICE, list.length); j++) want.add(list[(s.ring + j) % list.length]);
    s.ring = list.length ? (s.ring + FOLDER_SLICE) % list.length : 0;
    const t = now();
    for (const n of want) {
      let st;
      try { st = fs.statSync(path.join(s.dir, n)); } catch { continue; } // deleted between the listing and stat
      const sig = `${st.size}|${st.mtimeMs}`;
      const was = s.seen.get(n);
      s.seen.set(n, sig);
      if (was === sig) continue;
      // A name known from the first look whose signature is taken for the first time is not a change, unless fs.watch reported it.
      if (was === '' && !dirty.has(n)) continue;
      // The time for "own writes": creation, edit, or a change of the file's record (ctime: a rename or a move within the disk), whichever is later.
      // A file renamed by a run keeps its old edit and creation times while ctime moves (checked on NTFS, on C: and D:, t1918).
      s.pending.set(n, { sig, when: t, t: Math.max(st.mtimeMs, st.birthtimeMs || 0, st.ctimeMs || 0), ok: false });
      s.last = t;
    }
    if (!s.pending.size) return;
    // A batch is ready when files have stopped appearing and changing for quietMs; in one-by-one mode, when this file has not changed for quietMs.
    const ready = [...s.pending].filter(([, p]) => t - (s.each ? p.when : s.last) >= quietMs);
    if (!ready.length) return;
    // Whether it is open for writing: checked in a portion per look; a busy file keeps waiting (for a batch, the whole batch).
    let busy = false;
    let checked = 0;
    for (const [n, p] of ready) {
      if (p.ok) continue;
      if (checked++ >= FOLDER_SLICE) break;
      if (writing(path.join(s.dir, n))) { p.when = t; if (!s.each) s.last = t; busy = true; log(`${id}: ${n} ещё открыт на запись — жду`); } else p.ok = true;
    }
    const go = ready.filter(([, p]) => p.ok);
    if (!s.each && (busy || go.length < ready.length)) return; // a batch goes out whole, once all its files are checked
    if (!go.length) return;
    // Own writes are filtered out here, once per file: the automation list and their run windows are read once per look.
    const all = items();
    const own = ownFile(id, s.dir, all);
    const it = all.find((x) => x.id === id);
    // A file already in the queue that changed again goes to its end (the paths come from one readdir: compare strings, no resolve for every pair).
    const queued = new Set(s.queue.map((q) => q.file));
    for (const [n, p] of go) {
      s.pending.delete(n);
      const file = path.join(s.dir, n);
      if (queued.has(file)) s.queue = s.queue.filter((q) => q.file !== file);
      const who = own(p.t);
      if (who) { log(`${it ? nameOf(it) : id}: ${file} записан прогоном (${who}) — не событие`); continue; }
      s.queue.push({ file, t: p.t });
    }
  };

  /**
   * Starts a run from a folder's queue: a batch is all files in one run, one by one is the first file. If a run is going or the hourly limit applies, the queue waits
   * (files are not lost); if the automation is switched off, the queue is dropped. While a run is going or the limit has not released (retry), the automation list is not read.
   * @param {string} id @param {any} s
   */
  const fireFolder = (id, s) => {
    if (!s.queue.length) return;
    const t = now();
    if (t < s.retry || lockOf(c.dataDir, id) || t - (started.get(id) || 0) < START_MS) return;
    const all = items();
    const i = all.find((x) => x.id === id);
    if (!i) { unwatch(s); folders.delete(id); return; }
    const keep = s.queue;
    const g = gate(i, 'folder');
    if (!g.ok) {
      if (g.why === 'off') { log(`${nameOf(i)}: ${g.text}; файлов в очереди ${keep.length} — сбросил`); s.queue = []; s.said = ''; return; }
      // The hourly limit: the next attempt in a minute, not every round.
      if (g.why === 'limit') s.retry = t + 60000;
      // A run is going or the limit applies: wait; write a journal line once per reason, not every round.
      const said = `${g.why}|${g.count}`;
      if (s.said !== said) log(`${nameOf(i)}: ${g.text}; файлов ждут в очереди ${keep.length}`);
      s.said = said;
      return;
    }
    s.said = '';
    const take = s.each ? keep.slice(0, 1) : keep;
    const list = take.map((q) => q.file);
    const runs = store.runsOf(c.dataDir, id);
    const lf = path.join(runs, `folder-${now().toString(36)}-${Math.random().toString(36).slice(2, 8)}.json`);
    try {
      fs.mkdirSync(runs, { recursive: true });
      // Delete the lists of earlier starts that a run never picked up (it was cut off before reading) when they are older than a day.
      for (const f of fs.readdirSync(runs)) if (/^folder-.*\.json$/.test(f)) try { if (Date.now() - fs.statSync(path.join(runs, f)).mtimeMs > 86400000) fs.unlinkSync(path.join(runs, f)); } catch {}
      store.writeAtomic(lf, JSON.stringify({ folder: s.dir, files: list }, null, 1));
    } catch (e) { log(`${nameOf(i)}: список файлов не записан (${e instanceof Error ? e.message : e}) — прогона нет`); return; }
    s.queue = keep.slice(take.length);
    const detail = list.length === 1 ? `${path.basename(list[0])} в ${s.dir}` : `${list.length} файлов в ${s.dir}`;
    log(`${nameOf(i)}: запуск по событию folder — ${detail}${s.queue.length ? `, в очереди ещё ${s.queue.length}` : ''} (${g.count}-й за час из ${g.per})`);
    try { launch(i.id, { kind: 'folder', chain: [], detail: detail.slice(0, 300), list: lf }); }
    catch (err) { log(`${nameOf(i)}: прогон не запущен: ${err instanceof Error ? err.message : err}`); }
  };

  /** A round over the folders: the list of watchers once per LISTEN_MS, a look once per folderPollMs. */
  const pollFolders = () => {
    if (Date.now() - folderListAt >= LISTEN_MS) watchFolders();
    if (!folders.size || Date.now() - folderPollAt < folderPollMs) return;
    folderPollAt = Date.now();
    if (!active()) return;
    for (const [id, s] of [...folders]) {
      try { lookFolder(id, s); fireFolder(id, s); } catch (e) { log(`${id}: папка ${s.dir}: ${e instanceof Error ? e.message : e}`); }
    }
  };

  /** One watching round: git, the chain, the "Roadmap" boards and the folders. An error becomes a journal line and the watching goes on. */
  const round = () => {
    try { pollGit(); } catch (e) { log(`журналы git: ${e instanceof Error ? e.message : e}`); }
    try { pollChain(); } catch (e) { log(`итоги прогонов: ${e instanceof Error ? e.message : e}`); }
    // Building the automation list reads files: the boards and the folders are reviewed from a single read.
    if (Date.now() - listenAt >= LISTEN_MS) {
      let all = /** @type {import('./store').Item[] | null} */ (null);
      try { all = items(); listen(all); } catch (e) { log(`доски «Роадмапа»: ${e instanceof Error ? e.message : e}`); }
      try { if (all) watchFolders(all); } catch (e) { log(`папки: ${e instanceof Error ? e.message : e}`); }
    }
    try { pollWait(); } catch (e) { log(`ожидание ответа карт: ${e instanceof Error ? e.message : e}`); }
    try { pollStalls(); } catch (e) { log(`вставшие карты: ${e instanceof Error ? e.message : e}`); }
    try { pollFolders(); } catch (e) { log(`папки: ${e instanceof Error ? e.message : e}`); }
  };

  /** The question to the servers that has no answer yet. @type {Promise<void> | null} */
  let asking = null;
  /**
   * A round reads the project folders and the watched folders in the main process, so the network ones are asked first, with a limit of time.
   * Without a network folder the round goes at once, as before.
   */
  const tick = () => {
    if (asking) return asking;
    /** @type {string[]} */
    let net = [];
    try {
      const reg = Object.values(store.registry(c.dataDir)).map((r) => String((r && r.project) || ''));
      net = [...projects(), ...reg, ...[...folders.values()].map((s) => s.dir)].filter((p) => dirAlive.isNet(p));
    } catch (e) { log(`папки проектов: ${e instanceof Error ? e.message : e}`); }
    if (!net.length) return round();
    asking = dirAlive.refresh(net).then(() => { if (!closed) round(); }).finally(() => { asking = null; });
    return asking;
  };

  /** A tab: the turn is finished or waiting for an answer. @param {{ kind: string, project: string, detail: string }} ev */
  const tab = (ev) => { try { dispatch(ev); } catch (e) { log(`вкладка: ${e instanceof Error ? e.message : e}`); } };

  return { tick, tab, tabError, dispatch, ownCommit, ownAt, heads, lasts, listen, scan, boards, waits: () => waits, cardOfTab, close, folders, watchFolders, pollFolders, ownFile };
}

/** @type {ReturnType<typeof createHub> | null} */
let hub = null;
/** @type {ReturnType<typeof setInterval> | null} */
let timer = null;
/** The clients that are already connected. @type {WeakSet<object>} */
const attached = new WeakSet();

/**
 * Starts the watching (once per process) and connects the daemon tab events of this client. Call it for every new client (t125).
 * If the "Automations" plugin is switched off in "Settings" there are no events: this is checked on every event.
 * @param {{ on: (ev: string, cb: (m: any) => void) => void, request: (cmd: string, a?: any) => Promise<any> } | null} client
 * @param {{ dataDir: string, log: (m: string) => void, launch?: (id: string, tr: import('./run').Trigger) => void, now?: () => number,
 *   projects?: () => string[], pollMs?: number, pauseMs?: number, pluginOn?: () => boolean }} c
 */
function attach(client, c) {
  const on = c.pluginOn || (() => { try { return require('../../dist/main/settings').pluginOn('automations', true); } catch { return true; } });
  if (!hub) {
    hub = createHub({ ...c, pluginOn: on });
    const h = hub;
    h.tick(); // the first round only remembers
    timer = setInterval(() => { if (on()) h.tick(); }, c.pollMs || POLL_MS);
    if (timer.unref) timer.unref();
  }
  if (!client || attached.has(client)) return hub;
  attached.add(client);
  const h = hub;
  const pause = c.pauseMs || PAUSE_MS;
  /** The pending "finished" timers per tab. @type {Map<string, ReturnType<typeof setTimeout>>} */
  const timers = new Map();
  /** Tabs for which this turn's event was already delivered: a new "working" clears the mark. @type {Set<string>} */
  const fired = new Set();
  /** Card launch tabs whose error was already delivered as a card-error event (t1917): a new "working" clears the mark. @type {Set<string>} */
  const failed = new Set();
  const cancel = (/** @type {string} */ sid) => { const t = timers.get(sid); if (t) { clearTimeout(t); timers.delete(sid); } };
  /** @param {string} sid @param {'done' | 'waiting'} st */
  const fire = async (sid, st) => {
    timers.delete(sid);
    if (fired.has(sid) || !on()) return;
    let s = null;
    try { const r = await client.request('list'); s = (r.sessions || []).find((/** @type {any} */ x) => x.sid === sid); } catch { return; }
    // A cache warm-up (t1795) is not the agent's work; without a project there is nobody to tell.
    if (!s || !s.project || (s.meta && s.meta.warm === '1')) return;
    fired.add(sid);
    const kind = st === 'waiting' || (s.reply && s.reply.ask) ? 'tab-waiting' : 'tab-done';
    h.tab({ kind, project: String(s.project), detail: `${sid} ${String(s.title || '').slice(0, 100)}` });
  };
  /** A tab stopped with an error (the StopFailure hook): if it is a "Roadmap" card launch, the card-error event (t1917). @param {string} sid */
  const fail = async (sid) => {
    if (failed.has(sid) || !on()) return;
    let s = null;
    try { const r = await client.request('list'); s = (r.sessions || []).find((/** @type {any} */ x) => x.sid === sid); } catch { return; }
    if (!s || !s.project) return;
    if (failed.has(sid)) return;
    if (h.tabError(String(s.project), sid)) failed.add(sid);
  };
  client.on('state', (/** @type {any} */ m) => {
    if (!m || typeof m.sid !== 'string') return;
    if (m.state === 'working') { cancel(m.sid); fired.delete(m.sid); failed.delete(m.sid); return; }
    if (!(LOUD_BY.has(m.by) || m.loud)) return;
    if (m.state === 'done') { cancel(m.sid); timers.set(m.sid, setTimeout(() => { fire(m.sid, 'done'); }, pause)); }
    else if (m.state === 'waiting') { cancel(m.sid); fire(m.sid, 'waiting'); }
    else if (m.state === 'error') { cancel(m.sid); fail(m.sid); }
  });
  client.on('exit', (/** @type {any} */ m) => { if (m && m.sid) { cancel(m.sid); fired.delete(m.sid); failed.delete(m.sid); } });
  return hub;
}

/** Stops the watching (the program exits, probes). */
function stop() {
  if (timer) clearInterval(timer);
  if (hub) hub.close();
  timer = null;
  hub = null;
}

module.exports = { attach, stop, createHub, kindOf, parseLine, headLog, takeHour, HOUR_FILE, WAIT_FILE, MARK, FINISHED, PAUSE_MS, POLL_MS, OWN_GRACE_MS, FOLDER_QUIET_MS, FOLDER_POLL_MS, FOLDER_FILES_MAX, FOLDER_SLICE, PARTIAL_RE };
