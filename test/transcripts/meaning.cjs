// kermach-transcript: what a normalized transcript means (docs/main-design.md §7.5, the rows on comparing):
//   - the order within one window (per channel) and within one daemon connection is compared; across them it is not;
//   - the coarse void events between two steps are compared as "at least one", not by count;
//   - repeated identical daemon polls (`list`) between two steps are collapsed to one;
//   - `term:data` and daemon `data` frames are not compared chunk by chunk: the joined output per sid is compared by
//     its marker lines (test/golden/transcript.ts markerLines);
//   - main.log per step as a set of lines, with the journal lines pages send by term:log;
//   - the calls of a page timer (timerCall below) per launch and window as a set.
'use strict';

const VOID_EVENTS = new Set(['term:changed', 'projects:changed', 'project:changed', 'projects:railChanged']);
const POLLS = new Set(['list']);
/** The order of a set: by the text, the same on every machine. @param {string} a @param {string} b */
const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const MARK = 'kermach-transcript-mark-';
// The escapes of a terminal's output: CSI, OSC, and the two-byte ones.
// oxlint-disable-next-line no-control-regex -- the escape character is what the pattern is about
const ANSI = /\x1b\[[0-9;?<=>!]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(\x07|\x1b\\)|\x1b[@-Z\\-_]/g;

/** Lines with a marker, the shell prompt in front of a command cut (transcript.ts markerLines). @param {string} s */
const markerLines = (s) =>
  String(s)
    .replace(ANSI, '')
    .split(/\r?\n|\r/)
    .map((l) => l.trimEnd())
    .filter((l) => l.includes(MARK))
    .map((l) => l.replace(/^.*>(?=\S)/, '<prompt>'));

/**
 * Calls a page makes on its own timer. When the timer fires falls into one step or the next by wall-clock time, so
 * these are compared per launch and window as a set of distinct calls with their answers, not by step, count or order.
 *   plugin:call git status     plugins/git/window.js:1241 (GIT_TICK_MS 2 s; loads by its own age)
 *   plugin:call limits get     plugins/limits/window.js:514 (LIMITS_POLL_MS 30 s)
 *   plugin:call tasks summary  plugins/tasks/side.js:29 (30 s)
 *   tasks:summary (projects)   renderer/projects-page.js:712 (30 s)
 */
const timerCall = (r) =>
  r.k === 'ipc' &&
  ((r.ch === 'plugin:call' &&
    Array.isArray(r.args) &&
    ['git status', 'limits get', 'tasks summary'].includes(`${r.args[0]} ${r.args[1]}`)) ||
    (r.ch === 'tasks:summary' && r.win === 'projects'));

/** The channel of a record; a plugin's method behind `plugin:call` counts as its own channel. */
const channelOf = (r) =>
  r.ch === 'plugin:call' && Array.isArray(r.args) ? `plugin:call ${r.args[0]}.${r.args[1]}` : r.ch;

/**
 * Calls a page makes to ask again after a void event (the events of §7.5 that mean "ask again"). Their count follows
 * the count of those events, which is timing; repeated identical ones (same arguments, same answer) in a step and
 * window count once.
 *   projects:rail             after projects:railChanged   renderer/project-page.js:419
 *   term:list                 after term:changed (sync)    renderer/project-page.js:2340, 2212
 *   project:info              after project:changed        renderer/project-page.js:43
 *   projects:list             after projects:changed       renderer/projects-page.js:1348 (refreshSoon)
 *   history:waits             after projects:changed       renderer/projects-page.js:1348 (waitsSoon)
 *   plugin:call history waitCount   on tab changes          plugins/history/window.js:1011
 *   plugin:call roadmap sync        on tab changes          plugins/roadmap/window.js:3782
 */
const ASK_AGAIN = new Set([
  'projects:rail',
  'term:list',
  'project:info',
  'projects:list',
  'history:waits',
  'plugin:call history.waitCount',
  'plugin:call roadmap.sync',
]);
const askAgain = (r) => r.k === 'ipc' && ASK_AGAIN.has(channelOf(r));

/**
 * @param {any[]} records the normalized records of one session
 * @returns {{ steps: any[], counts: Record<string, number> }}
 */
function meaning(records) {
  const steps = [];
  const counts = {};
  /** @type {any} */
  let cur = null;
  let launch = 0;
  const output = {};
  /** @type {Record<string, Set<string>>} the calls of a page's timer, per launch and window */
  const timers = {};
  const open = (name) => {
    cur = { name: `${launch}:${name}`, windows: {}, voids: {}, conns: {}, edges: [], files: {}, log: [], errors: [] };
    steps.push(cur);
  };
  open('(before the first step)');
  /** @type {Map<string, any>} calls of a connection waiting for their reply, by `conn id` */
  const pending = new Map();
  for (const r of records) {
    counts[r.k] = (counts[r.k] || 0) + 1;
    if (r.k === 'launch') {
      launch = r.index;
      open('(launch)');
      cur.windows['(exit)'] = [{ code: r.code }];
      continue;
    }
    if (r.k === 'step') {
      open(r.name);
      continue;
    }
    if (r.k === 'error') {
      cur.errors.push(r);
      continue;
    }
    if (r.k === 'ipc' || r.k === 'event') {
      if (r.k === 'event' && r.ch === 'term:data') {
        const sid = r.payload && r.payload.sid;
        output[`window ${sid}`] = (output[`window ${sid}`] || '') + String((r.payload && r.payload.data) || '');
        continue;
      }
      if (r.k === 'event' && VOID_EVENTS.has(r.ch)) {
        (cur.voids[r.win] ??= new Set()).add(r.ch);
        continue;
      }
      // A page's journal line goes to main.log: compared with it, per step as a set.
      if (r.k === 'ipc' && r.ch === 'term:log') {
        cur.log.push(`(term:log ${r.win}) ${JSON.stringify(r.args)}${r.threw ? ` threw ${r.threw}` : ''}`);
        continue;
      }
      if (timerCall(r)) {
        (timers[`${launch} ${r.win}`] ??= new Set()).add(JSON.stringify(r));
        continue;
      }
      // Within a window the order is compared per channel: a page runs independent chains at once (the terminal's
      // own input, a handler of an event of main, a timer), and how their calls interleave is the page's scheduling.
      // `plugin:call` carries the channels of the plugins: each plugin's method is a channel of its own.
      const { k, win, ...rest } = r;
      const key = `${win} ${channelOf(r)}`;
      const list = (cur.windows[key] ??= []);
      // A call that asks again after a void event: its repeats follow the count of the events.
      if (askAgain(r) && list.some((x) => JSON.stringify(x) === JSON.stringify({ k, ...rest }))) continue;
      list.push({ k, ...rest });
      continue;
    }
    if (r.k === 'daemon') {
      const m = r.msg || {};
      if (r.dir === 'd2c' && m.ev === 'data') {
        output[`daemon ${m.sid}`] = (output[`daemon ${m.sid}`] || '') + String(m.data || '');
        continue;
      }
      // Within a connection the order is compared per terminal (calls and events that name no terminal together):
      // main sends the calls of all its windows over one connection, and how those interleave is concurrency.
      const sid = m.sid || (m.session && m.session.sid) || '-';
      const list = (cur.conns[`${r.conn} ${sid}`] ??= []);
      if (r.dir === 'c2d') {
        const { id, ...request } = m;
        const call = { cmd: request.cmd, request, reply: null };
        pending.set(`${r.conn} ${id}`, call);
        list.push(call);
      } else if (m.id !== undefined) {
        const call = pending.get(`${r.conn} ${m.id}`);
        const { id: _id, ...reply } = m;
        if (call) {
          call.reply = reply;
          pending.delete(`${r.conn} ${m.id}`);
        } else list.push({ reply });
      } else list.push({ event: m });
      continue;
    }
    if (r.k === 'edge') {
      cur.edges.push(r);
      continue;
    }
    if (r.k === 'files') {
      cur.files[r.root] = r.files;
      continue;
    }
    if (r.k === 'log') {
      cur.log.push(...r.lines);
      continue;
    }
  }
  for (const s of steps) {
    // Repeated identical polls: one of each in a step. A poll comes on a timer, so where it falls between the other
    // calls of the connection is timing too: the polls of a step are kept apart, as a set.
    s.polls = {};
    for (const [conn, list] of Object.entries(s.conns)) {
      const seen = new Set();
      s.conns[conn] = list.filter((c) => {
        if (!c.cmd || !POLLS.has(c.cmd)) return true;
        seen.add(JSON.stringify([c.request, c.reply]));
        return false;
      });
      if (seen.size) s.polls[conn] = [...seen].sort(byText);
    }
    for (const w of Object.keys(s.voids)) s.voids[w] = [...s.voids[w]].sort(byText);
    s.log = [...new Set(s.log)].sort(byText);
  }
  const out = Object.fromEntries(Object.entries(output).map(([sid, s]) => [sid, markerLines(s)]));
  const timed = Object.fromEntries(Object.entries(timers).map(([k, v]) => [k, [...v].sort(byText)]));
  return { steps, output: out, timers: timed, counts };
}

module.exports = { meaning, markerLines, VOID_EVENTS };
