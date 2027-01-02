// @ts-check
// The built-in "Limits" plugin (t44), the main part on the shared plugin bridge (main\plugin-bridge.js, t256, t266): the get command
// returns both limit files in one answer. It has stop(), so a reopened window gets main.js again from disk.
// Others write the files: claude-rate-limits.json is the wrapper of the Claude status line (daemon\claude-statusline.js, t42),
// codex-rate-limits.json is the Codex poll in main.js (main\codex-limits.js, t43). Here it is read-only, with no writing.
// What to show and what to treat as old is decided by the window row (window.js next to it): here the data is as it is.
const fs = require('fs');
const path = require('path');
const claudeLimits = require('../../dist/main/claude-limits');
const codexLimits = require('../../dist/main/codex-limits');
const agentLimits = require('../../dist/main/agent-limits');
/** The "API credits" key (t1358, main\api-key.js); under a check without the core there is no key. */
const apiKey = (() => { try { return require('../../dist/main/api-key'); } catch { return null; } })();
const creditsKey = () => { try { return !!(apiKey && apiKey.info().has); } catch { return false; } };

/** @param {any} w */
const windowOf = (w) => (w && typeof w.used_percentage === 'number'
  ? { used_percentage: w.used_percentage, resets_at: typeof w.resets_at === 'number' ? w.resets_at : null } : null);

/**
 * The Codex limits file, of the same shape that claude-limits.read returns. It does not throw: a missing or corrupted file gives status no_data.
 * An error of the last poll leaves the previous numbers and their ts in the file (codex-limits.save), and they are returned as they are.
 * Windows beyond 5 hours and a week (extra) are not returned.
 * @param {string} dataDir
 */
function readCodex(dataDir) {
  const none = (/** @type {string} */ reason, /** @type {string} */ message) =>
    ({ source: 'codex', status: 'no_data', reason, message, checked_ts: null, ts: null, rate_limits: null });
  let d;
  try { d = JSON.parse(fs.readFileSync(path.join(dataDir, codexLimits.FILE_NAME), 'utf8')); }
  catch (e) { return /** @type {any} */ (e).code === 'ENOENT' ? none('no_file', 'Codex ещё не опрошен: файла лимитов нет') : none('bad_file', 'файл лимитов Codex не читается'); }
  // JSON of another kind, null for one, is a file that says nothing; an error here would leave the whole line without limits.
  if (!d || typeof d !== 'object') return none('bad_file', 'файл лимитов Codex не читается');
  const five = windowOf(d && d.rate_limits && d.rate_limits.five_hour);
  const week = windowOf(d && d.rate_limits && d.rate_limits.seven_day);
  const month = windowOf(d && d.rate_limits && d.rate_limits.month);
  return { source: 'codex', status: d.status === 'ok' ? 'ok' : 'no_data', reason: d.reason || null, message: d.message || null,
    checked_ts: typeof d.checked_ts === 'number' ? d.checked_ts : null, ts: typeof d.ts === 'number' ? d.ts : null,
    rate_limits: five || week || month ? { ...(five && { five_hour: five }), ...(week && { seven_day: week }), ...(month && { month }) } : null };
}

/** The journal of tab spending on credits (t1358): one JSON line per turn, { at, session, model, cost }; written by the wrapper daemon\credits-tab.js. */
const CREDITS_JOURNAL = path.join('credits', 'journal.jsonl');
/** If the journal is larger, we read only the tail: a turn line is about 150 bytes, and the tail holds tens of thousands of turns. */
const CREDITS_TAIL = 4 * 1024 * 1024;

/**
 * Credit spending for the current month by the computer clock: the sum of cost of journal turns with at from the first of the month. It is a sum from Claude's answers
 * (total_cost_usd), not the Anthropic balance: the balance cannot be learned with an ordinary key (the spec, "Unknown"). It does not throw: no journal means 0 turns.
 * @param {string} dataDir @param {number} [now]
 * @returns {{ month: number, turns: number, from: number, bad: number }} from is the start of the month, ms; bad is the number of lines that cannot be parsed
 */
function readCredits(dataDir, now = Date.now()) {
  const d = new Date(now);
  const from = new Date(d.getFullYear(), d.getMonth(), 1).getTime();
  const out = { month: 0, turns: 0, from, bad: 0 };
  let text = '';
  try {
    const f = path.join(dataDir, CREDITS_JOURNAL);
    const size = fs.statSync(f).size;
    const fd = fs.openSync(f, 'r');
    try {
      const n = Math.min(size, CREDITS_TAIL);
      const buf = Buffer.alloc(n);
      fs.readSync(fd, buf, 0, n, size - n);
      text = buf.toString('utf8');
      // The tail started in the middle of a line, so we drop the first one.
      if (n < size) text = text.slice(text.indexOf('\n') + 1);
    } finally { fs.closeSync(fd); }
  } catch { return out; }
  for (const l of text.split('\n')) {
    if (!l.trim()) continue;
    /** @type {any} */
    let m;
    try { m = JSON.parse(l); } catch { out.bad++; continue; }
    const at = Number(m && m.at);
    const cost = Number(m && m.cost);
    if (!Number.isFinite(at) || !Number.isFinite(cost) || cost < 0) { out.bad++; continue; }
    if (at < from || at > now + 60000) continue;
    out.month += cost;
    out.turns++;
  }
  out.month = Math.round(out.month * 1e8) / 1e8;
  return out;
}

/**
 * The remainder of the nearest grant (t1521) by the "Credits" plugin's calculation: { nearest: { left, amount, expires, days } } or empty.
 * @param {string} dataDir @param {number} [now]
 */
function grantLeft(dataDir, now = Date.now()) {
  try {
    const n = require('../credits/main').balanceNow(dataDir, now).nearest;
    return n ? { nearest: { left: n.left, amount: n.amount, expires: n.expires, days: n.days } } : {};
  } catch { return {}; }
}

/**
 * The limits of agents with a live tab in the project (t1734): { grok: { label, status, reason, message, ts, rate_limits } }.
 * If there is no file (not polled yet), it is not installed, or there is no login, the agent is absent from the answer. It does not throw: if the tab list was not obtained, the result is empty.
 * @param {any} c the bridge ctx @param {string} dataDir
 */
async function agentsOf(c, dataDir) {
  /** @type {Record<string, any>} */
  const out = {};
  /** @type {any[]} */
  let tabs = [];
  try { const r = await c.terminals(); tabs = (r && r.tabs) || []; } catch { return out; }
  const kinds = new Set(tabs.filter((t) => t && t.alive !== false).map((t) => t.kind));
  if (!kinds.size) return out;
  for (const p of agentLimits.providers()) {
    if (!p.kinds.some((k) => kinds.has(k))) continue;
    const d = agentLimits.readFile(dataDir, p.id);
    if (!d || (d.status !== 'ok' && agentLimits.HIDDEN.has(String(d.reason)))) continue;
    out[p.id] = { label: p.title, ...d };
  }
  return out;
}

/**
 * The bridge factory: one instance per project window. ctx.dataDir is <data>\plugins-data\limits (plugin-bridge.js), while the limit files
 * are in the data folder itself, two levels up.
 * @param {{ dataDir: string }} ctx
 */
function make(ctx) {
  const dataDir = path.resolve(ctx.dataDir, '..', '..');
  // t1727: "continue" after a limit reset. The checks call the factory with only a data folder: without tabs and settings the module is not needed.
  const c = /** @type {any} */ (ctx);
  const cont = c.settings && c.terminals && c.project ? require('./continue')(c) : null;
  // credits (t1358) appear only with a saved "API credits" key: without a key there is no spending row.
  // t1521: the remainder of the nearest grant is the same calculation as the "Credits" panel's (credits\main.js, balanceNow); the require is lazy, since the plugin may be absent.
  const base = () => ({ claude: claudeLimits.read(dataDir), codex: readCodex(dataDir), now: Date.now(), ...(creditsKey() ? { credits: { ...readCredits(dataDir), ...grantLeft(dataDir) } } : {}), ...(cont ? { continue: cont.view() } : {}), ...(lineAll() ? { all: true } : {}) });
  /** The choice of the person: the limits of all agents in the bottom line, not only those of the open tab (plan 1.5.0 §4.4). */
  const bag = () => (c.settings && c.settings.get()) || {};
  const lineAll = () => bag().lineAll === true;
  return {
    /** @param {string} cmd @param {any[]} args */
    handle(cmd, ...args) {
      // t1734: the limits of other agents (main\agent-limits) only for those whose live tab is in the project. Without ctx.terminals
      // (checks with only a data folder) there is no agents field: the answer is the previous, synchronous one.
      // t1880: the tab list for the own settings is fresh on every window request, and a pass refreshes it only with the setting on.
      if (cmd === 'get' && typeof c.terminals === 'function') return Promise.all([agentsOf(c, dataDir), cont ? cont.refresh() : null]).then(([agents]) => ({ ...base(), agents }));
      if (cmd === 'get') return base();
      if (c.settings && cmd === 'lineSet') {
        c.settings.set({ ...bag(), lineAll: !!(args[0] && args[0].all) });
        return { all: lineAll() };
      }
      if (cont && cmd === 'continueSet') return cont.set(args[0]);
      if (cont && cmd === 'continueTabSet') return cont.tabSet(args[0]);
      if (cont && cmd === 'timerSet') return cont.timerSet(args[0]);
      if (cont && cmd === 'continueCancel') return cont.cancel(args[0]);
      return { error: `нет команды ${cmd}` };
    },
    stop() { if (cont) cont.stop(); },
  };
}

module.exports = Object.assign(make, { readCodex, readCredits, grantLeft, agentsOf, CREDITS_JOURNAL });
