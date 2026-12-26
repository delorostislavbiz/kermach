// kermach-transcript: the size of a terminal is the layout's (divergence D-094). An entry of divergences.json
//   { "id": "D-0xx", "session", "size": ["term:list", "term:create", …] }
// names the calls of a project window whose `cols` and `rows` are not compared with the baseline: a page of another look has
// another place for the terminal. `term:log` in it is the journal line of an opened terminal, which ends with its size. Every
// other argument of these calls, their answers, their number and their order are compared as before. Whether the size is right
// is held by test/smoke/project-next.cjs, on the live page.
// What main does with the size stays compared: in its connection to the daemon, and in a journal line, a size is left out only
// when a project window of the same run gave it, so one that main makes itself, or changes on the way, is red.
'use strict';
const { MAIN_CONN } = require('./meaning.cjs');

const COLS = '<cols of the layout>';
const ROWS = '<rows of the layout>';
const LOG = 'term:log';
/** The end of the journal line of an opened terminal (renderer/next/src/project/frame.ts). */
const LOGGED = /(; размер )(\d+)×(\d+)$/;
const whole = (/** @type {unknown} */ n) => Number.isInteger(n) && Number(n) > 1;
/** Whether an object has a size that a terminal can have. @param {any} o */
const hasSize = (o) => !!o && typeof o === 'object' && !Array.isArray(o) && whole(o.cols) && whole(o.rows);
/** The object without its size, which leaves a mark in its place. @param {any} o */
const without = (o) => ({ ...o, cols: COLS, rows: ROWS });

/** Is this entry one of a size; a wrong one is refused. @param {any} d */
function isSize(d) {
  if (!('size' in d)) return false;
  const known = Object.keys(d).every((k) => ['id', 'session', 'size', 'about'].includes(k));
  const calls = Array.isArray(d.size) && d.size.length > 0;
  if (!known || !calls || !d.size.every((/** @type {unknown} */ c) => /^term:[a-z]+$/.test(String(c))))
    throw new Error(`divergences.json: a size without its calls, or with more: ${JSON.stringify(d).slice(0, 200)}`);
  return true;
}

/**
 * One side without the sizes of the pages.
 * @param {any[]} records normalized ones @param {string[]} channels the calls the entries name
 * @returns {{ records: any[], found: Set<string> }} `found`: the channels that had a size
 */
function sized(records, channels) {
  /** @type {Set<string>} */
  const found = new Set();
  /** The sizes that the project windows of the run gave. @type {Set<string>} */
  const given = new Set();
  const ofPage = (/** @type {any} */ r) =>
    r.k === 'ipc' && String(r.win).startsWith('project:') && channels.includes(r.ch) && Array.isArray(r.args);
  for (const r of records)
    if (ofPage(r) && hasSize(r.args[0])) {
      given.add(`${r.args[0].cols}×${r.args[0].rows}`);
      found.add(r.ch);
    }
  const left = (/** @type {any} */ o) => (hasSize(o) && given.has(`${o.cols}×${o.rows}`) ? without(o) : o);
  const line = (/** @type {unknown} */ s) =>
    String(s).replace(LOGGED, (all, at, cols, rows) => {
      if (!given.has(`${cols}×${rows}`)) return all;
      found.add(LOG);
      return `${at}${COLS}×${ROWS}`;
    });
  const out = records.map((r) => {
    if (ofPage(r)) {
      const [first, ...rest] = r.args;
      if (hasSize(first)) return { ...r, args: [without(first), ...rest] };
      return r.ch === LOG && typeof first === 'string' ? { ...r, args: [line(first), ...rest] } : r;
    }
    if (r.k === 'log' && channels.includes(LOG)) return { ...r, lines: r.lines.map(line) };
    if (r.k !== 'daemon' || r.conn !== MAIN_CONN || !r.msg || typeof r.msg !== 'object') return r;
    const msg = { ...left(r.msg) };
    if (msg.session) msg.session = left(msg.session);
    if (Array.isArray(msg.sessions)) msg.sessions = msg.sessions.map(left);
    return { ...r, msg };
  });
  return { records: out, found };
}

/**
 * Both sides of a session without the sizes its entries name; as they are when it has none.
 * @param {string} session @param {any[]} base the baseline's records after `adjusted` @param {any[]} now the run's
 * @param {any[]} all test/transcripts/divergences.json
 */
function withoutSizes(session, base, now, all) {
  const channels = all.filter((d) => isSize(d) && d.session === session).flatMap((d) => d.size);
  if (!channels.length) return { base, now };
  const b = sized(base, channels);
  const none = channels.filter((c) => !b.found.has(c));
  if (none.length)
    throw new Error(
      `divergences.json: a size of calls that have none in the baseline of ${session}: ${none.join(', ')}`,
    );
  return { base: b.records, now: sized(now, channels).records };
}

module.exports = { withoutSizes, isSize };
