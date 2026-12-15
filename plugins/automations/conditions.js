// @ts-check
// Run conditions and catching up a skipped run (t1907, the automation functions spec, item 9, decided 14.11).
// The conditions are chosen in the description of each automation (the conditions key), not hard-coded:
//   load  — the computer is overloaded: the load flag file (LOAD_FLAG) exists in the project folder or in the program data folder;
//   gate  — the gate (the set of checks before a release) is running: <project>\spikes\gate\gate.lock exists (for TERMINALUS);
//   cards — card agents are working: the project board (.kermach\roadmap) has a card with the status "in progress";
//   busy  — another run of the same automation is going.
// A condition fired, so the run does not start: pending.json is written to the runs folder (the reason, when it was skipped, until when to catch up).
// Several skips merge into one file. The open program catches up (app.js, once a minute, catchUp): when no condition holds,
// one run starts and the file is deleted. A skip older than the next scheduled run is not caught up: the file is deleted and the scheduled run goes.
const fs = require('fs');
const path = require('path');
const store = require('./store');

const NAMES = ['load', 'gate', 'cards', 'busy'];
const LOAD_FLAG = 'СТОП-НАГРУЗКА.txt';
const PENDING = 'pending.json';
/** How many bytes from the start of a card file to read when looking for status: the card header is shorter. */
const HEAD = 600;

/** @typedef {{ load?: boolean, gate?: boolean, cards?: boolean, busy?: boolean }} Conditions */
/** @typedef {{ first: string, last: string, count: number, until: string, reasons: string[] }} Pending */

/** Checks the conditions key in automation.json. Returns the error text or ''. @param {any} c */
function check(c) {
  if (c === undefined) return '';
  if (!c || typeof c !== 'object' || Array.isArray(c)) return 'conditions — объект, например {"load": true}';
  for (const k of Object.keys(c)) {
    if (!NAMES.includes(k)) return `conditions: неизвестное условие «${k}», допустимы ${NAMES.join(', ')}`;
    if (typeof c[k] !== 'boolean') return `conditions.${k} — true или false`;
  }
  return '';
}

/** Whether the project board has a card "in progress". Only the start of each card file is read. @param {string} project */
function cardsWorking(project) {
  const dir = path.join(project, '.kermach', 'roadmap');
  let names;
  try { names = fs.readdirSync(dir).filter((n) => /^t\d+\.md$/.test(n)); } catch { return ''; }
  const buf = Buffer.alloc(HEAD);
  for (const n of names) {
    let fd;
    try { fd = fs.openSync(path.join(dir, n), 'r'); } catch { continue; }
    try {
      const head = buf.subarray(0, fs.readSync(fd, buf, 0, HEAD, 0)).toString('utf8');
      if (/^status:\s*в работе\s*$/m.test(head)) return n.replace(/\.md$/, '');
    } catch {} finally { fs.closeSync(fd); }
  }
  return '';
}

/**
 * Which of the enabled conditions block a start right now. Returns the reasons as text; empty means the run may start.
 * busy is not checked here: the run lock catches it (run.js lock), and the catch-up uses store.running.
 * @param {string} dataDir @param {{ project: string, cfg: any }} item
 */
function blockers(dataDir, item) {
  const c = /** @type {Conditions} */ ((item.cfg && item.cfg.conditions) || {});
  /** @type {string[]} */
  const why = [];
  const say = require('./lang').sayer(dataDir); // language of the skip reasons (t1932)
  if (c.load) {
    const flag = [item.project, dataDir].filter(Boolean).map((d) => path.join(d, LOAD_FLAG)).find((f) => fs.existsSync(f));
    if (flag) why.push(say('auto.why.load', 'load flag {file}', { file: flag }));
  }
  if (c.gate && item.project && fs.existsSync(path.join(item.project, 'spikes', 'gate', 'gate.lock'))) why.push(say('auto.why.gate', 'the gate is running'));
  if (c.cards && item.project) { const t = cardsWorking(item.project); if (t) why.push(say('auto.why.cards', 'card agents are working ({card} in progress)', { card: t })); }
  return why;
}

const pendingFile = (/** @type {string} */ dataDir, /** @type {string} */ id) => path.join(store.runsOf(dataDir, id), PENDING);

/** The skip waiting to be caught up; null if none. @param {string} dataDir @param {string} id @returns {Pending | null} */
function pending(dataDir, id) {
  let p = null;
  try { p = store.readJson(pendingFile(dataDir, id)); } catch {}
  return p && typeof p === 'object' && typeof p.until === 'string' ? p : null;
}

/**
 * Writes a skip. A skip of the same scheduled window (same until) already exists: they merge, count + 1, first stays.
 * No next scheduled run (a one-off): until is empty and the skip is caught up once the conditions clear.
 * @param {string} dataDir @param {string} id @param {any} cfg @param {string[]} reasons @param {Date} [now]
 */
function markSkipped(dataDir, id, cfg, reasons, now = new Date()) {
  const next = cfg && cfg.repeat ? store.nextRun(cfg.repeat, now) : null;
  const until = next ? next.toISOString() : '';
  const was = pending(dataDir, id);
  const same = was && was.until === until;
  /** @type {Pending} */
  const p = { first: same ? was.first : now.toISOString(), last: now.toISOString(), count: same ? (Number(was.count) || 1) + 1 : 1, until, reasons };
  store.writeAtomic(pendingFile(dataDir, id), JSON.stringify(p, null, 2));
  return p;
}

const clearPending = (/** @type {string} */ dataDir, /** @type {string} */ id) => { try { fs.unlinkSync(pendingFile(dataDir, id)); } catch {} };

/**
 * Catch-up: for each own enabled automation that has a skip. A skip older than the next scheduled run is deleted without a run.
 * Conditions still block or a run is going: wait. Otherwise delete the skip and start one run (start).
 * Returns what was done, for the journal and for checks.
 * @param {string} dataDir @param {store.Item[]} items @param {(id: string) => void} start @param {Date} [now]
 * @returns {{ id: string, did: 'run' | 'expired' | 'wait', why?: string }[]}
 */
function catchUp(dataDir, items, start, now = new Date()) {
  /** @type {{ id: string, did: 'run' | 'expired' | 'wait', why?: string }[]} */
  const out = [];
  for (const i of items) {
    if (i.foreign || i.error || !i.cfg || !i.on) continue;
    const p = pending(dataDir, i.id);
    if (!p) continue;
    if (p.until && now.getTime() >= Date.parse(p.until)) { clearPending(dataDir, i.id); out.push({ id: i.id, did: 'expired', why: `плановый ${p.until}` }); continue; }
    const why = blockers(dataDir, i);
    if (store.running(dataDir, i.id)) why.push('идёт другой прогон');
    if (why.length) { out.push({ id: i.id, did: 'wait', why: why.join('; ') }); continue; }
    clearPending(dataDir, i.id);
    start(i.id);
    out.push({ id: i.id, did: 'run', why: `пропусков слито: ${p.count}` });
  }
  return out;
}

module.exports = { NAMES, LOAD_FLAG, PENDING, check, blockers, cardsWorking, pending, markSkipped, clearPending, catchUp };
