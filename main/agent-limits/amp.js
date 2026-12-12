// @ts-check
// Amp limits (t1739): the output of the CLI's own `amp usage` command (CodexBar docs/amp.md, the summary file of spikes\f50-limits-agents, the Amp row).
// We never open the login files: amp itself talks to the network. We have no exact output format (CodexBar does not give it,
// amp is not installed), so parsing is tolerant: an "Amp Free" line with a percentage ("40% used", "60% remaining") or an amount ("$6.00/$10.00 remaining").
// Amp Free is a daily amount that resets at 20:00 New York time (CodexBar): window 'one_day' (a day, t1735). The paid credit balance has no window,
// so it gives "no data" with reason credits_only. The first real output must be checked against the parser (board note t1739).
'use strict';

const { findProgram } = require('../find-program');

/** The next 20:00 America/New_York after now, Unix seconds. @param {number} now ms */
function nextReset(now) {
  const part = (/** @type {number} */ t) => {
    const f = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
    /** @type {Record<string, number>} */
    const o = {};
    for (const p of f.formatToParts(new Date(t))) if (p.type !== 'literal') o[p.type] = Number(p.value);
    return o;
  };
  const p = part(now);
  // New York's offset from UTC at this minute.
  const off = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(now / 1000) * 1000;
  let t = Date.UTC(p.year, p.month - 1, p.day, 20, 0, 0) - off;
  if (t <= now) t += 24 * 3600 * 1000;
  return Math.round(t / 1000);
}

/** A number from "1,234.50". @param {string} s */
const money = (s) => Number(String(s).replace(/,/g, ''));

/**
 * Parses the output of `amp usage`. A pure function, run by the probe.
 * @param {string} text @param {number} [now] ms
 * @returns {{ windows: { name: string, used_percentage: number, resets_at: number | null }[], credits: boolean, loggedOut: boolean }}
 */
function parse(text, now = Date.now()) {
  const t = String(text || '').replace(/\x1b\[[0-9;]*[A-Za-z]/g, '');
  const loggedOut = /not (logged|signed) in|amp login|please log ?in|unauthori[sz]ed/i.test(t);
  const credits = /credits?[^\n]*\$\s*[\d.,]+/i.test(t);
  const windows = [];
  const line = (t.split(/\r?\n/).find((l) => /amp free/i.test(l)) || '');
  let used = null;
  const pct = line.match(/(\d+(?:\.\d+)?)\s*%\s*(used|remaining|left)?/i);
  const usd = line.match(/\$\s*([\d.,]+)\s*\/\s*\$\s*([\d.,]+)\s*(remaining|left|used)?/i);
  if (usd && money(usd[2]) > 0) {
    const a = money(usd[1]), b = money(usd[2]);
    used = /used/i.test(usd[3] || '') ? (a / b) * 100 : ((b - a) / b) * 100;
  } else if (pct) {
    const n = Number(pct[1]);
    used = /remaining|left/i.test(pct[2] || '') ? 100 - n : n;
  }
  if (used !== null && Number.isFinite(used)) windows.push({ name: 'one_day', used_percentage: Math.max(0, Math.min(100, Math.round(used * 10) / 10)), resets_at: nextReset(now) });
  return { windows, credits, loggedOut };
}

module.exports = {
  id: 'amp',
  title: 'Amp',
  kinds: ['agent:amp'],
  parse,
  nextReset,
  /** @param {{ env: NodeJS.ProcessEnv, run: (prog: { file: string, pre?: string[] }, args: string[]) => Promise<import('./index').RunResult> }} o */
  async read({ env, run }) {
    const none = (/** @type {string} */ reason, /** @type {string} */ message) => ({ status: /** @type {'no_data'} */ ('no_data'), windows: [], reason, message });
    const prog = findProgram('amp', env);
    if (!prog) return none('not_installed', 'Amp не установлен');
    const r = await run(prog, ['usage']);
    if (r.stopped) return none('stopped', 'чтение прервано');
    if (r.timedOut) return none('timeout', 'amp usage не ответил за 30 с');
    if (r.error) return none('bad_response', `amp не запустился: ${r.error}`);
    const p = parse(`${r.stdout}\n${r.stderr}`);
    if (p.loggedOut) return none('not_logged_in', 'в Amp не выполнен вход');
    if (p.windows.length) return { status: 'ok', windows: p.windows, reason: null, message: null };
    if (r.code === 0 && p.credits) return none('credits_only', 'у Amp только платный баланс кредитов, окна лимита нет');
    return none('bad_response', r.code === 0 ? 'в выводе amp usage нет строки Amp Free' : `amp usage вышел с кодом ${r.code}`);
  },
};
