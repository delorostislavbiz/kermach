// @ts-check
// The monthly money limit for runs with an API key (t1910, the automation functions spec, item 19).
// Money spent on the key is the rows of the "Credits" journal <data>\credits\journal.jsonl that have an automation field (written by run.js journalAdd, t1909).
// Rows of credit-paid tabs and of batches do not count toward the limit: the limit is per automation. The month is the local calendar month, from the 1st.
// Runs on a subscription have their own journal <data>\automations-spend\sub.jsonl: the run history keeps only the last 50 (store.prune).
// The limit and the marks "warning sent" are in the same place: limit.json and the files warn-<month>-<limit>-<kind>.flag (created once, wx).
// The reserve (t1947, review t1931, findings 1–3): before starting claude, a run on a key writes hold\<number>_<run>.json with a budget
// cut down to what is left of the limit. The sum and the reserve are under the hold.lock lock: two runs at once do not share one remainder. A reserve counts toward the limit until it is released.
// When a run ends, a row goes to the journal and the reserve is released. If no price came (stopped, cut off), the row has no price and an estimate, which is the run's budget
// (t1970: claude itself exited with an error before the model's first answer: a row without an estimate, 0 $):
// the estimate by budget counts toward the limit (decision of the main session 15.11 on question 2 of the review). In "Credits" such a row shows 0 $: there is no exact price.
// The reserve of a run that was killed from outside is closed with a row by the window (the backup "Stop"), by the next run on a key, or by month().
const fs = require('fs');
const path = require('path');

const DIR = 'automations-spend';
const LIMIT_DEFAULT = 10;
const LIMIT_MAX = 10000;
/** The share of the limit at which the warning is sent. */
const WARN_SHARE = 0.8;
const CHUNK = 256 * 1024;
const HOLD = 'hold';
/** A lock older than this is abandoned (it is held for milliseconds). */
const LOCK_STALE_MS = 10000;
const LOCK_WAIT_MS = 10000;
/** A reserve older than this means the run has surely ended (the limit is 30 minutes, plus the watchdog), even if another process took its process number. */
const HOLD_STALE_MS = 2 * 60 * 60 * 1000;
/** A remainder under one cent: a run on a key does not start. */
const MIN_BUDGET = 0.01;

const dirOf = (/** @type {string} */ dataDir) => path.join(dataDir, DIR);
const holdDir = (/** @type {string} */ dataDir) => path.join(dirOf(dataDir), HOLD);
const holdFile = (/** @type {string} */ dataDir, /** @type {string} */ id, /** @type {string} */ stamp) => path.join(holdDir(dataDir), `${id}_${stamp}.json`);
const journalOf = (/** @type {string} */ dataDir) => path.join(dataDir, 'credits', 'journal.jsonl');
const cents = (/** @type {number} */ n) => Math.round(n * 1e8) / 1e8;
/** A pause without the event loop: the lock is held for milliseconds. @param {number} ms */
const pause = (ms) => { try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); } catch {} };
/** The process is alive. EPERM means alive but not ours. @param {number} pid */
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return /** @type {any} */ (e).code === 'EPERM'; } };
/** The start of the month in local time. @param {number} now */
const monthStart = (now) => { const d = new Date(now); return new Date(d.getFullYear(), d.getMonth(), 1).getTime(); };
/** The start of the next month. @param {number} now */
const nextMonth = (now) => { const d = new Date(now); return new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime(); };
/** 2026-11. @param {number} now */
const monthKey = (now) => { const d = new Date(now); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };

/**
 * The monthly limit in dollars. No file or an invalid number gives 10.
 * @param {string} dataDir
 */
function limitOf(dataDir) {
  try {
    const v = Number(JSON.parse(fs.readFileSync(path.join(dirOf(dataDir), 'limit.json'), 'utf8')).limit);
    if (checkLimit(v) === '') return v;
  } catch {}
  return LIMIT_DEFAULT;
}

/**
 * The limit was set by the person (t2134): limit.json exists and its number is valid. limitOf quietly returns 10 even without a file,
 * so a "batch" automation without an explicit limit is neither saved nor sent. @param {string} dataDir
 */
function limitSet(dataDir) {
  try { return checkLimit(Number(JSON.parse(fs.readFileSync(path.join(dirOf(dataDir), 'limit.json'), 'utf8')).limit)) === ''; } catch { return false; }
}

/**
 * Checks the limit number: '' means it is valid. say is the language of the error (t1950); without it the error is Russian.
 * @param {any} v @param {(key: string, ru: string, vars?: Record<string, any>) => string} [say]
 */
function checkLimit(v, say = require('./lang').sayer('', '')) {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= LIMIT_MAX ? '' : say('auto.lim.bad', 'monthly limit — a number greater than 0 and no more than {max} $', { max: LIMIT_MAX });
}

/**
 * Writes the limit. The number is rounded to cents. Returns { limit } or { error }; the error is in the language of the data folder (t1950): the window shows it.
 * @param {string} dataDir @param {any} v
 */
function setLimit(dataDir, v) {
  const n = Math.round(Number(v) * 100) / 100;
  const why = checkLimit(typeof v === 'string' && v.trim() === '' ? NaN : n, (k, ru, vars) => require('./lang').sayer(dataDir)(k, ru, vars));
  if (why) return { error: why };
  fs.mkdirSync(dirOf(dataDir), { recursive: true });
  const f = path.join(dirOf(dataDir), 'limit.json');
  const tmp = `${f}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify({ limit: n })}\n`);
  fs.renameSync(tmp, f);
  return { limit: n };
}

/**
 * The rows of a JSON Lines file with at not earlier than from: reads from the end in chunks and stops at the first row older than from.
 * The file grows for years and only the current month is needed, so it is not read whole. Broken rows are skipped.
 * @param {string} file @param {number} from @returns {any[]}
 */
function rowsSince(file, from) {
  /** @type {any[]} */
  const rows = [];
  let fd;
  try { fd = fs.openSync(file, 'r'); } catch { return rows; }
  try {
    let pos = fs.fstatSync(fd).size;
    let rest = '';
    while (pos > 0) {
      const n = Math.min(CHUNK, pos);
      pos -= n;
      const buf = Buffer.alloc(n);
      fs.readSync(fd, buf, 0, n, pos);
      // A chunk may cut a UTF-8 character in half, so we join as bytes and split on \n (in UTF-8 it never appears inside a character).
      const text = buf.toString('latin1') + rest;
      const lines = text.split('\n');
      rest = pos > 0 ? /** @type {string} */ (lines.shift()) : '';
      let old = false;
      for (let i = lines.length - 1; i >= 0; i--) {
        const l = Buffer.from(lines[i], 'latin1').toString('utf8').trim();
        if (!l) continue;
        let m; try { m = JSON.parse(l); } catch { continue; }
        const at = Number(m && m.at);
        if (!Number.isFinite(at)) continue;
        if (at < from) { old = true; break; }
        rows.push(m);
      }
      if (old) break;
    }
  } finally { fs.closeSync(fd); }
  return rows;
}

/**
 * The lock of the sum and the reserves (t1947): the file hold.lock, created with wx. An abandoned one (older than LOCK_STALE_MS) is removed.
 * Returns { value } or { busy: true } if the lock was not taken within wait ms.
 * @template T @param {string} dataDir @param {() => T} fn @param {number} [wait] @returns {{ value: T, busy?: undefined } | { busy: true, value?: undefined }}
 */
function locked(dataDir, fn, wait = LOCK_WAIT_MS) {
  fs.mkdirSync(dirOf(dataDir), { recursive: true });
  const f = path.join(dirOf(dataDir), 'hold.lock');
  const until = Date.now() + wait;
  let fd = -1;
  for (;;) {
    try { fd = fs.openSync(f, 'wx'); break; } catch (e) {
      // EPERM, EACCES: on Windows this is how a file answers while another process is deleting it, so it also means "busy".
      if (!['EEXIST', 'EPERM', 'EACCES'].includes(/** @type {any} */ (e).code)) throw e;
      try { if (Date.now() - fs.statSync(f).mtimeMs > LOCK_STALE_MS) fs.unlinkSync(f); } catch {}
      if (Date.now() >= until) return { busy: true };
      pause(20);
    }
  }
  try { return { value: fn() }; } finally {
    try { fs.closeSync(fd); } catch {}
    try { fs.unlinkSync(f); } catch {}
  }
}

/**
 * The reserves of running runs: { id, stamp, budget, pid, at, project, model, file }. A broken file is skipped.
 * @param {string} dataDir @returns {{ id: string, stamp: string, budget: number, pid: number, at: number, project: string, model: string, file: string }[]}
 */
function holds(dataDir) {
  /** @type {any[]} */
  const out = [];
  let names = [];
  try { names = fs.readdirSync(holdDir(dataDir)); } catch { return out; }
  for (const n of names) {
    if (!n.endsWith('.json')) continue;
    const file = path.join(holdDir(dataDir), n);
    try {
      const h = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (h && typeof h.id === 'string' && typeof h.stamp === 'string' && Number(h.budget) > 0) out.push({ ...h, budget: Number(h.budget), file });
    } catch {}
  }
  return out;
}

/** The reserve is abandoned: the run process is gone or the reserve is older than HOLD_STALE_MS. @param {{ pid: number, at: number }} h @param {number} now */
const dead = (h, now) => !(Number.isInteger(h.pid) && h.pid > 0 && alive(h.pid)) || !(now - Number(h.at) < HOLD_STALE_MS);

/**
 * Turns a reserve into a journal row without a price but with an estimate by budget, and releases the reserve. Only under the lock. Returns the estimate, or null if the reserve is already gone.
 * @param {string} dataDir @param {{ id: string, stamp: string, budget: number, project: string, model: string, file: string }} h @param {string} kind
 */
function settleOne(dataDir, h, kind) {
  if (!fs.existsSync(h.file)) return null;
  const estimate = cents(h.budget);
  const row = { at: Date.now(), project: h.project || '', session: '', model: h.model || '', cost: 0, kind, automation: h.id, stamp: h.stamp, unpriced: true, estimate };
  fs.mkdirSync(path.dirname(journalOf(dataDir)), { recursive: true });
  fs.appendFileSync(journalOf(dataDir), `${JSON.stringify(row)}\n`);
  try { fs.unlinkSync(h.file); } catch {}
  return estimate;
}

/** Closes abandoned reserves with rows without a price. Only under the lock. Returns how many were closed. @param {string} dataDir @param {number} now */
function settleDeadLocked(dataDir, now) {
  let n = 0;
  for (const h of holds(dataDir)) if (dead(h, now) && settleOne(dataDir, h, 'interrupted') !== null) n++;
  return n;
}

/**
 * The month sum without closing abandoned reserves (month and reserve close them). Rows of one run (automation and stamp) are counted once:
 * a row with a price wins over a row without one, so the window and the run itself, which both wrote a row, do not double the sum.
 * @param {string} dataDir @param {number} now
 */
function monthOf(dataDir, now) {
  const from = monthStart(now);
  const to = nextMonth(now);
  const limit = limitOf(dataDir);
  /** @type {Map<string, number>} */
  const seen = new Map();
  /** @type {any[]} */
  const rows = [];
  for (const r of rowsSince(journalOf(dataDir), from)) {
    if (typeof r.automation !== 'string' || !r.automation || Number(r.at) >= to) continue;
    const k = typeof r.stamp === 'string' && r.stamp ? `${r.automation}|${r.stamp}` : '';
    if (k) {
      const j = seen.get(k);
      // Both without a price (t1970): the window's estimate by budget wins over the run's row without an estimate, so a run killed from outside is not counted as zero.
      if (j !== undefined) { if (rows[j].unpriced && (!r.unpriced || (Number(r.estimate) || 0) > (Number(rows[j].estimate) || 0))) rows[j] = r; continue; }
      seen.set(k, rows.length);
    }
    rows.push(r);
  }
  let priced = 0, estimated = 0, keyRuns = 0, unpriced = 0;
  for (const r of rows) {
    const c = Number(r.cost);
    keyRuns++;
    if (Number.isFinite(c) && c > 0) priced += c;
    if (r.unpriced) {
      unpriced++;
      // The estimate by budget (t1947). Old rows without estimate (from before t1947) count as 0, as before: they hold no budget.
      const e = Number(r.estimate);
      if (Number.isFinite(e) && e > 0) estimated += e;
    }
  }
  let held = 0, running = 0;
  for (const h of holds(dataDir)) {
    if (seen.has(`${h.id}|${h.stamp}`)) continue; // the row already exists, the reserve is about to be released
    held += h.budget;
    running++;
  }
  priced = cents(priced);
  estimated = cents(estimated);
  held = cents(held);
  const spent = cents(priced + estimated);
  const left = Math.max(0, Math.floor((limit - spent - held) * 100 + 1e-6) / 100);
  const subRuns = rowsSince(path.join(dirOf(dataDir), 'sub.jsonl'), from).filter((r) => Number(r.at) < to).length;
  const share = spent / limit;
  return { key: monthKey(now), from, to, limit, spent, priced, estimated, held, holds: running, left, keyRuns, unpriced, subRuns, share, warn: share >= WARN_SHARE, over: share >= 1 };
}

/**
 * The spending for the month. spent is the sum of automation runs on a key: priced is the rows with a price, estimated is the estimate by budget for rows without one (t1947).
 * keyRuns is the number of runs, unpriced is how many of them have no price (stopped before the result). held is the reserve of running runs, holds is their count,
 * left is how much can still be given to a new run. subRuns is the runs on a subscription. share is spent / limit.
 * Abandoned reserves (the run process was killed from outside) are closed on the way with rows without a price, if the lock is free.
 * @param {string} dataDir @param {number} [now]
 */
function month(dataDir, now = Date.now()) {
  try { locked(dataDir, () => settleDeadLocked(dataDir, now), 0); } catch {}
  return monthOf(dataDir, now);
}

/**
 * The reserve for a run (t1947): under the lock, close abandoned reserves, compute the remainder and write a reserve with a budget no larger than the remainder.
 * Returns { ok: true, budget, cut, m }: budget goes to --max-budget-usd, cut means it was reduced; { ok: false, m } means nothing is left (under a cent).
 * m is the sum before this reserve. If the lock is not taken within 10 s or the file is not written, it throws: a run on a key does not go without a reserve.
 * @param {string} dataDir @param {{ id: string, stamp: string, budget: number, pid: number, project: string, model: string }} o @param {number} [now]
 * @returns {{ ok: true, budget: number, cut: boolean, m: ReturnType<typeof monthOf> } | { ok: false, m: ReturnType<typeof monthOf> }}
 */
function reserve(dataDir, o, now = Date.now()) {
  const r = locked(dataDir, () => {
    settleDeadLocked(dataDir, now);
    const m = monthOf(dataDir, now);
    if (m.over || m.left < MIN_BUDGET) return /** @type {const} */ ({ ok: false, m });
    const want = Number(o.budget);
    const budget = Math.min(want, m.left);
    fs.mkdirSync(holdDir(dataDir), { recursive: true });
    const f = holdFile(dataDir, o.id, o.stamp);
    const tmp = `${f}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ at: now, id: o.id, stamp: o.stamp, budget, pid: o.pid, project: o.project, model: o.model }));
    fs.renameSync(tmp, f);
    return /** @type {const} */ ({ ok: true, budget, cut: budget < want, m });
  });
  if (r.busy) throw new Error(`замок ${path.join(dirOf(dataDir), 'hold.lock')} занят дольше ${LOCK_WAIT_MS / 1000} с`);
  return /** @type {any} */ (r.value);
}

/**
 * The reserve for a batch (t2134): the "worst case" sum in full, or a refusal: it cannot be reduced, a batch is not limited by a budget along the way.
 * Returns { ok: true, m } when the reserve is in place; { ok: false, m } when the remainder is less than the sum. If the lock is not taken it throws, as reserve does.
 * @param {string} dataDir @param {{ id: string, stamp: string, amount: number, pid: number, project: string, model: string }} o @param {number} [now]
 * @returns {{ ok: boolean, m: ReturnType<typeof monthOf> }}
 */
function reserveExact(dataDir, o, now = Date.now()) {
  const r = locked(dataDir, () => {
    settleDeadLocked(dataDir, now);
    const m = monthOf(dataDir, now);
    const amount = cents(Math.max(Number(o.amount) || 0, MIN_BUDGET));
    if (m.over || m.left < amount) return { ok: false, m };
    fs.mkdirSync(holdDir(dataDir), { recursive: true });
    const f = holdFile(dataDir, o.id, o.stamp);
    const tmp = `${f}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ at: now, id: o.id, stamp: o.stamp, budget: amount, pid: o.pid, project: o.project, model: o.model, kind: 'batch' }));
    fs.renameSync(tmp, f);
    return { ok: true, m };
  });
  if (r.busy) throw new Error(`замок ${path.join(dirOf(dataDir), 'hold.lock')} занят дольше ${LOCK_WAIT_MS / 1000} с`);
  return /** @type {any} */ (r.value);
}

/** Releases a reserve: the run's spending row is already in the journal. @param {string} dataDir @param {string} id @param {string} stamp */
function release(dataDir, id, stamp) {
  try { fs.unlinkSync(holdFile(dataDir, id, stamp)); } catch {}
}

/**
 * A run ended without its own spending row (cut off, killed by the window): the reserve becomes a row without a price but with an estimate by budget.
 * Returns the estimate in dollars, or null if there is no reserve (the run wrote its row itself, or had no reserve). If the lock is busy it returns null and the reserve stays in the sum.
 * The window (the main process) passes a short wait: if the lock is busy the reserve stays and the next count closes it (the run process is dead).
 * @param {string} dataDir @param {string} id @param {string} stamp @param {string} [kind] @param {number} [wait]
 */
function settle(dataDir, id, stamp, kind = 'interrupted', wait = LOCK_WAIT_MS) {
  const f = holdFile(dataDir, id, stamp);
  const r = locked(dataDir, () => {
    let h = null;
    try { h = JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; }
    if (!h || !(Number(h.budget) > 0)) { try { fs.unlinkSync(f); } catch {} return null; }
    return settleOne(dataDir, { ...h, id, stamp, budget: Number(h.budget), file: f }, kind);
  }, wait);
  return r.busy ? null : r.value;
}

/**
 * A run on a subscription is a row in sub.jsonl (for the line "N runs on a subscription"). Returns '' or the reason the write failed.
 * @param {string} dataDir @param {{ id: string, agent: string, status: string }} o
 */
function subAdd(dataDir, o) {
  try {
    fs.mkdirSync(dirOf(dataDir), { recursive: true });
    fs.appendFileSync(path.join(dirOf(dataDir), 'sub.jsonl'), `${JSON.stringify({ at: Date.now(), automation: o.id, agent: o.agent, status: o.status })}\n`);
    return '';
  } catch (e) { return e instanceof Error ? e.message : String(e); }
}

/**
 * Once per month and limit value: the first call creates the mark and returns true, later calls return false.
 * If the limit changes, the mark is different and the warning may be sent again. The file is created with wx: two runs at once do not send two messages.
 * @param {string} dataDir @param {{ key: string, limit: number }} m @param {'warn' | 'over'} kind
 */
function once(dataDir, m, kind) {
  try {
    fs.mkdirSync(dirOf(dataDir), { recursive: true });
    fs.closeSync(fs.openSync(path.join(dirOf(dataDir), `${kind}-${m.key}-${m.limit}.flag`), 'wx'));
    return true;
  } catch { return false; }
}

module.exports = { DIR, LIMIT_DEFAULT, LIMIT_MAX, WARN_SHARE, MIN_BUDGET, limitOf, limitSet, checkLimit, setLimit, rowsSince, month, reserve, reserveExact, release, settle, holds, subAdd, once, monthStart, monthKey };
