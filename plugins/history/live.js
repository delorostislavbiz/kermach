// @ts-check
// The "History" plugin (t769): which conversations are running now.
//   In a project tab, ctx.terminals(): the tab carries the conversation number claudeSessionId or codexSessionId (core, t768). As in Orca: the number is matched with the tab
//   (ref\orca-out\renderer\assets\AiVaultPanel-BZQrwPrY.js, agentStatusByPaneKey), and the state is the tab's state.
//   Outside Kermach (Orca, Windows Terminal, another project's window): ~\.claude\sessions\<pid>.json: { pid, sessionId, cwd, status: busy | idle }.
//   claude itself writes it while it runs; the file stays after a crash, so the pid is checked to see if the process is alive. Orca does not use this folder (t767).
//   The <pid>.<...>.key files next to it are not read.
//   Codex outside Kermach (t775): ~\.codex\thread-writer-locks\<number>.lock. The file itself stays after a codex crash (spikes\t769-main\codex-locks.txt),
//   but while the conversation is open, codex holds a lock on it: a read gives EBUSY. After a crash, the system releases the lock. The probe is spikes\t775-live.
//   Orca makes no such mark: "running" for it comes only from its own panes (t767). The pid cannot be learned from the file, so the mark has no pid.
//   On macOS the flock lock does not block reading: there Codex outside Kermach is not marked, so there is no false mark.
//   Antigravity (agy, t1122): <agy>\presence\<number>.lock, also by lock (agyRunning). An agy tab in Kermach carries no conversation number:
//   its conversation is also marked by the lock, as "in another window".
//   Grok (t1118): <grok>\active_sessions.json, an entry with a live pid (grokRunning); a grok tab also has no conversation number.
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

/** Whether the process is alive: signal 0 sends nothing, it only checks. EPERM means the process exists but is foreign. @param {number} pid */
function alive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return /** @type {any} */ (e).code === 'EPERM'; }
}

/** PowerShell by its full path (t1191): a same-named program in the current folder or PATH will not be launched. */
const POWERSHELL = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');

const START_TTL_MS = 600000;
/** A live process's start time does not change: the entry is kept while the pid is alive, but no longer than a deadline (the pid may have gone to another process between polls). st 0 means no time (a foreign process). @type {Map<number, { st: number, at: number }>} */
const startCache = new Map();
/** @type {Promise<void> | null} */
let pending = null;

/**
 * The process start times (ms since 1970) from the cache, launching nothing. If it is not in the cache, it is not in the map (and then we trust alive).
 * refreshStartTimes fills the cache.
 * @param {number[]} pids
 * @returns {Map<number, number>}
 */
function startTimes(pids) {
  /** @type {Map<number, number>} */
  const out = new Map();
  for (const p of pids) { const c = startCache.get(p); if (c && c.st) out.set(p, c.st); }
  return out;
}

/**
 * Ask PowerShell for the start time of new pids (asynchronously, the main process does not stall), put them in the cache and remove dead pids from the cache.
 * Windows only; if it failed, the cache does not change. Simultaneous calls wait for each other instead of starting a second PowerShell.
 * @param {number[]} pids
 * @returns {Promise<void>}
 */
function refreshStartTimes(pids) {
  if (process.platform !== 'win32') return Promise.resolve();
  const now = Date.now();
  for (const [p, c] of [...startCache]) if (now - c.at > START_TTL_MS || !alive(p)) startCache.delete(p);
  const fresh = [...new Set(pids)].filter((p) => Number.isInteger(p) && p > 0 && !startCache.has(p));
  if (!fresh.length) return Promise.resolve();
  if (pending) return pending.then(() => refreshStartTimes(pids));
  const cmd = `Get-Process -Id ${fresh.join(',')} -ErrorAction SilentlyContinue | ForEach-Object { try { "$($_.Id) $([DateTimeOffset]$_.StartTime | ForEach-Object { $_.ToUnixTimeMilliseconds() })" } catch {} }`;
  pending = new Promise((resolve) => {
    execFile(POWERSHELL, ['-NoProfile', '-NonInteractive', '-Command', cmd], { encoding: 'utf8', timeout: 8000, windowsHide: true }, (err, stdout) => {
      for (const line of String(stdout || '').split(/\r?\n/)) {
        const m = /^(\d+) (\d+)$/.exec(line.trim());
        if (m) startCache.set(Number(m[1]), { st: Number(m[2]), at: now });
      }
      if (!err) for (const p of fresh) if (!startCache.has(p)) startCache.set(p, { st: 0, at: now }); // no time (a foreign process), so do not ask again until the deadline ends
      pending = null;
      resolve();
    });
  });
  return pending;
}

/** The pids from ~\.claude\sessions\<pid>.json with a live process: claudeRunning needs their start time. @param {string} claudeHome */
function claudePids(claudeHome) {
  /** @type {number[]} */
  const pids = [];
  try {
    for (const n of fs.readdirSync(path.join(claudeHome, 'sessions'))) {
      const m = /^(\d+)\.json$/.exec(n);
      if (m && alive(Number(m[1]))) pids.push(Number(m[1]));
    }
  } catch { /* no folder */ }
  return pids;
}

/**
 * Claude conversations running anywhere on this machine: the number maps to { pid, status }.
 * @param {string} claudeHome the ~\.claude folder
 * @param {(pids: number[]) => Map<number, number>} [getStartTimes] process start times; a substitution for probes
 * @returns {Map<string, { pid: number, status: string }>}
 */
function claudeRunning(claudeHome, getStartTimes = startTimes) {
  /** @type {Map<string, { pid: number, status: string }>} */
  const out = new Map();
  const dir = path.join(claudeHome, 'sessions');
  /** @type {string[]} */
  let names = [];
  try { names = fs.readdirSync(dir); } catch { return out; }
  /** @type {{ sid: string, pid: number, status: string, mtime: number }[]} */
  const cand = [];
  for (const n of names) {
    if (!/^\d+\.json$/.test(n)) continue;
    try {
      const f = path.join(dir, n);
      const j = JSON.parse(fs.readFileSync(f, 'utf8'));
      const pid = Number(j && j.pid);
      if (!j || typeof j.sessionId !== 'string' || !alive(pid)) continue;
      cand.push({ sid: j.sessionId.toLowerCase(), pid, status: j.status === 'busy' ? 'busy' : 'idle', mtime: fs.statSync(f).mtimeMs });
    } catch { /* the file is being written right now, so next time */ }
  }
  // The pid may have gone to another process: claude writes the file itself, so the real process started no later than the file's last write (t1058)
  const started = cand.length ? getStartTimes(cand.map((c) => c.pid)) : new Map();
  for (const c of cand) {
    const st = started.get(c.pid);
    if (st !== undefined && st > c.mtime + 2000) continue;
    out.set(c.sid, { pid: c.pid, status: c.status });
  }
  return out;
}

/**
 * Codex conversations running anywhere on this machine: the number maps to { pid: 0, status: '' }. The file is opened read-only, with all the
 * sharing flags (libuv): codex may write and delete it while we read.
 * @param {string} codexHome the ~\.codex folder
 * @returns {Map<string, { pid: number, status: string }>}
 */
function codexRunning(codexHome) {
  /** @type {Map<string, { pid: number, status: string }>} */
  const out = new Map();
  const dir = path.join(codexHome, 'thread-writer-locks');
  /** @type {string[]} */
  let names = [];
  try { names = fs.readdirSync(dir); } catch { return out; }
  const buf = Buffer.alloc(1);
  for (const n of names) {
    const m = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.lock$/i.exec(n);
    if (!m) continue;
    /** @type {number | undefined} */
    let fd;
    try { fd = fs.openSync(path.join(dir, n), 'r'); fs.readSync(fd, buf, 0, 1, 0); }
    catch (e) { if (/** @type {any} */ (e).code === 'EBUSY') out.set(m[1].toLowerCase(), { pid: 0, status: '' }); }
    finally { if (fd !== undefined) try { fs.closeSync(fd); } catch { /* already closed */ } }
  }
  return out;
}

/**
 * Antigravity (agy, t1122) conversations running anywhere on this machine: the number maps to { pid: 0, status: '' }. The mark is <agy>\presence\<number>.lock:
 * an empty file, a live agy holds a lock on it, and a read gives EBUSY (probe spikes\t1119-agy\locktest.js: 6 busy with 6 agy processes).
 * As in reader.py t1119: if it did not open at all (except "no file"), it is busy too. The file itself stays after agy exits, so the lock matters, not the file.
 * @param {string} agyHome the ~\.gemini\antigravity-cli folder
 * @returns {Map<string, { pid: number, status: string }>}
 */
function agyRunning(agyHome) {
  /** @type {Map<string, { pid: number, status: string, agy?: boolean, born?: number }>} */
  const out = new Map();
  if (!agyHome) return out;
  const dir = path.join(agyHome, 'presence');
  /** @type {string[]} */
  let names = [];
  try { names = fs.readdirSync(dir); } catch { return out; }
  const buf = Buffer.alloc(1);
  for (const n of names) {
    const m = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.lock$/i.exec(n);
    if (!m) continue;
    /** @type {number | undefined} */
    let fd;
    try { fd = fs.openSync(path.join(dir, n), 'r'); fs.readSync(fd, buf, 0, 1, 0); }
    catch (e) {
      if (/** @type {any} */ (e).code === 'ENOENT') continue;
      // born is when the lock was created (t1673, d398): a fresh agy tab uses it to find its conversation, since the tab has no number.
      let born = 0;
      try { born = fs.statSync(path.join(dir, n)).birthtimeMs || 0; } catch { /* no time, so no pairing with a tab */ }
      out.set(m[1].toLowerCase(), { pid: 0, status: '', agy: true, born });
    }
    finally { if (fd !== undefined) try { fs.closeSync(fd); } catch { /* already closed */ } }
  }
  return out;
}

/** The lock is created slightly before the tab: the file system and daemon clocks differ. */
const AGY_SLACK_MS = 2000;

/** A folder for comparison: case-insensitive, backslashes, without a trailing one. @param {any} p */
const normDir = (p) => String(p || '').replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase();

/**
 * A fresh agy tab without a conversation number (t1673, d398): its conversation is the agy lock created after the tab started
 * in the window's project folder. A pair exists only when exactly one such lock appeared after the tab started. Locks of conversations
 * from other folders do not count, and a conversation from another folder gets no pair.
 * An inaccuracy: the conversation folder is known from the "History" records. Until agy has written it to its database (or the record is not on this
 * page of the list), a lock without a folder counts as its own: two such at once mean "in another window".
 * @param {string} id the conversation number @param {Map<string, any>} tabs @param {Map<string, any>} outside
 * @param {{ root?: string, cwdOf?: Map<string, string> }} [where] the window's project folder and the agy conversation folders (number to folder)
 * @returns {{ sid: string, state: string } | null}
 */
function agyTabOf(id, tabs, outside, where = {}) {
  const o = outside.get(id);
  if (!o || !o.agy || !o.born) return null;
  const root = normDir(where.root), cwdOf = where.cwdOf || new Map();
  /** The conversation folder is known and is not the window folder, so the lock is foreign. @param {string} k */
  const other = (k) => !!root && !!cwdOf.get(k) && normDir(cwdOf.get(k)) !== root;
  if (other(id)) return null;
  const locks = [...outside].filter(([k, x]) => x && x.agy && x.born && !other(k)).map(([, x]) => x);
  /** @type {{ sid: string, state: string }[]} */
  const hit = [];
  for (const [k, t] of tabs) {
    if (!k.startsWith('agytab:') || !t.at || o.born < t.at - AGY_SLACK_MS) continue;
    if (locks.filter((x) => x.born >= t.at - AGY_SLACK_MS).length === 1) hit.push({ sid: t.sid, state: t.state });
  }
  return hit.length === 1 ? hit[0] : null;
}

/** The entries of <grok>\active_sessions.json: [{ session_id, pid, cwd, opened_at }] (t1118). If the file is missing or being written, the result is empty. @param {string} grokHome */
function grokActive(grokHome) {
  if (!grokHome) return [];
  try {
    const j = JSON.parse(fs.readFileSync(path.join(grokHome, 'active_sessions.json'), 'utf8'));
    return Array.isArray(j) ? j.filter((e) => e && typeof e.session_id === 'string' && alive(Number(e.pid))) : [];
  } catch { return []; }
}

/** The pids of live Grok conversations: grokRunning needs their start time. @param {string} grokHome */
const grokPids = (grokHome) => grokActive(grokHome).map((e) => Number(e.pid));

/**
 * Grok conversations running anywhere on this machine: the number maps to { pid, status: '' } (t1118). The mark is an entry in <grok>\active_sessions.json
 * with a live pid; the entry stays after a grok crash, so the pid is checked and its start time must be no later than opened_at (the pid may have gone to another process).
 * A grok tab in Kermach carries no conversation number: its conversation is marked here as "in another window", the same as for agy.
 * @param {string} grokHome the ~\.grok folder
 * @param {(pids: number[]) => Map<number, number>} [getStartTimes] process start times; a substitution for probes
 * @returns {Map<string, { pid: number, status: string }>}
 */
function grokRunning(grokHome, getStartTimes = startTimes) {
  /** @type {Map<string, { pid: number, status: string }>} */
  const out = new Map();
  const list = grokActive(grokHome);
  const started = list.length ? getStartTimes(list.map((e) => Number(e.pid))) : new Map();
  for (const e of list) {
    const st = started.get(Number(e.pid));
    const at = Date.parse(String(e.opened_at || ''));
    if (st !== undefined && at && st > at + 2000) continue;
    out.set(e.session_id.toLowerCase(), { pid: Number(e.pid), status: '' });
  }
  return out;
}

/**
 * The project's tabs with a conversation number: the number maps to { sid, state }.
 * @param {any} r the ctx.terminals() answer: { tabs } or { error }
 * @returns {Map<string, { sid: string, state: string, pid: number }>}
 */
function tabsRunning(r) {
  /** @type {Map<string, { sid: string, state: string, pid: number, at?: number }>} */
  const out = new Map();
  for (const t of (r && Array.isArray(r.tabs) ? r.tabs : [])) {
    const sid = t && (t.claudeSessionId || t.codexSessionId || t.resumeId); // resumeId is for grok and agy (t1194), app.js resumeIdOf
    const id = typeof sid === 'string' ? sid.toLowerCase() : '';
    const pid = Number(t && t.pid) > 0 ? Number(t.pid) : 0;
    if (id) out.set(id, { sid: String(t.sid), state: String(t.state || ''), pid });
    else if (pid && t && t.sid) out.set(`pid:${pid}`, { sid: String(t.sid), state: String(t.state || ''), pid }); // a tab without a conversation number is matched by pid
    // A fresh agy tab without a number (t1673, d398): agyTabOf looks for the pair by the tab start time and the lock creation.
    if (!id && t && t.sid && /^(agent:)?(antigravity|agy)$/.test(String(t.kind || ''))) {
      const at = Date.parse(String(t.createdAt || ''));
      if (at) out.set(`agytab:${t.sid}`, { sid: String(t.sid), state: String(t.state || ''), pid, at });
    }
  }
  return out;
}

/**
 * The "running" mark for a conversation record: a project tab outranks a process outside Kermach (the same claude is visible in both).
 * @param {{ agent: string, id: string }} rec
 * @param {Map<string, { sid: string, state: string, pid: number }>} tabs
 * @param {Map<string, { pid: number, status: string }>} outside Claude and Codex together: the numbers are uuids and do not overlap
 * @param {{ root?: string, cwdOf?: Map<string, string> }} [where] for a fresh agy tab: the window folder and the conversation folders (t1673)
 */
function liveOf(rec, tabs, outside, where) {
  const t = tabs.get(rec.id);
  if (t) return { where: 'tab', sid: t.sid, state: t.state };
  const o = outside.get(rec.id);
  // t1194: a grok tab without a number in its arguments is the same process as in active_sessions.json. For agy there is no pid in the lock.
  if (o && o.pid > 0) { const p = tabs.get(`pid:${o.pid}`); if (p) return { where: 'tab', sid: p.sid, state: p.state }; }
  const a = agyTabOf(rec.id, tabs, outside, where);
  if (a) return { where: 'tab', sid: a.sid, state: a.state };
  if (o) return { where: 'outside', pid: o.pid, status: o.status };
  return null;
}

module.exports = { alive, startTimes, refreshStartTimes, claudePids, claudeRunning, codexRunning, agyRunning, agyTabOf, grokPids, grokRunning, tabsRunning, liveOf };
