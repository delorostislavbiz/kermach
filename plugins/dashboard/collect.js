// @ts-check
// The "Dashboard" (t1402, the dashboard idea notes): what to show about a pinned project: the phase, the percent, what is being done now, when work last happened.
// Each field has its own order of sources, and the first one present in the project is taken; a label next to it says where it came from:
//   the phase comes from the Roadmap (the phase in progress), then PLAN.md (the first unfinished step);
//   the percent comes from the Roadmap (finished cards / all), then Tasks (done / all), then PLAN.md (checked steps / all); if none, there is no percent;
//   "now" comes from the Roadmap (a card in progress), then the title of a working agent's tab, then SESSION-now.md (the line after the "now" heading);
//   the last work is whichever is latest: an agent tab state, a git commit (.git\logs\HEAD), an edit of SESSION-now.md, opening the project.
// The lane and conversation fields (t1471, the dashboard lanes spec) come only from the daemon tabs: laneOf, talkFields; the lane order and the order inside lanes is order.
// "Waiting for you" (t1483) covers both a question of a hidden tab (a card agent) and an answer that ends with a question in text (the daemon's reply.ask).
// Reading is gentle (a rule after the freeze of 11.10): only the named files and two folders without nested ones (.kermach\roadmap, .kermach\tasks).
// A folder is re-read when its modification time changed or a minute passed; a file is re-read when its time changed. Everything else comes from the cache.
// All reading is asynchronous (t2038): the build runs in the main process, and a synchronous read of a 2000-card board held it for up to 24 s on the night of 17.11.
// Card files are read at most PARALLEL at a time so as not to occupy all libuv threads; the card order is the readdir order, as before.
const fs = require('fs');
const path = require('path');
// Who needs the person: one rule for the whole program (plan 1.5.0 §4.3), so a lane here says what the counts of the windows say.
const { needOf, asksNow } = require('../../dist/main/tab-need');

/** Re-read a folder at least once a minute: editing a card in place does not change the folder time. */
const DIR_MAX_MS = 60000;
/** We do not read PLAN.md and SESSION-now.md files larger than this. */
const MAX_FILE = 512 * 1024;
/** How much to read from the start of a card: the header and the title. */
const HEAD_BYTES = 2048;
/** How many files of a folder to read at once. */
const PARALLEL = 8;

/** The cache: key to { mtime, at, value }. @type {Map<string, { mtime: number, at: number, value: any }>} */
const cache = new Map();
/** A read in progress: a second request for the same key waits for it instead of reading the folder again. @type {Map<string, Promise<any>>} */
const pending = new Map();

/** The modification time, or 0 if there is no file. fs.promises is taken at call time: a probe substitutes it. @param {string} f @returns {Promise<number>} */
async function mtimeOf(f) {
  try { return (await fs.promises.stat(f)).mtimeMs; } catch { return 0; }
}

/**
 * The value from the cache while f has the same modification time (and, if maxAge is set, not longer than maxAge). If there is no f, null.
 * @template T @param {string} key @param {string} f @param {number} maxAge @param {(mtime: number) => Promise<T>} fn @returns {Promise<T | null>}
 */
async function cached(key, f, maxAge, fn) {
  const m = await mtimeOf(f);
  if (!m) { cache.delete(key); return null; }
  const had = cache.get(key);
  const now = Date.now();
  if (had && had.mtime === m && (!maxAge || now - had.at < maxAge)) return had.value;
  const run = pending.get(key);
  if (run) return run;
  // The cache time is the end of the read: on a slow disk a read takes longer than maxAge, and with the start time the board would be re-read without a break.
  const p = fn(m).then((value) => { cache.set(key, { mtime: m, at: Date.now(), value }); return value; });
  pending.set(key, p);
  try { return await p; } finally { if (pending.get(key) === p) pending.delete(key); }
}

/** The first n bytes of a file as a string. @param {string} f @param {number} n @returns {Promise<string>} */
async function headOf(f, n) {
  const fh = await fs.promises.open(f, 'r');
  try {
    const buf = Buffer.alloc(n);
    const { bytesRead } = await fh.read(buf, 0, n, 0);
    return buf.subarray(0, bytesRead).toString('utf8');
  } finally { await fh.close(); }
}

/**
 * The headers of the folder files matching re, with at most PARALLEL reads at once. The answer follows the order of names; an unread file is null.
 * @param {string} dir @param {string[]} names @param {RegExp} re
 * @returns {Promise<({ m: RegExpExecArray, p: { head: Record<string, string>, title: string } } | null)[]>}
 */
async function headsOf(dir, names, re) {
  /** @type {{ m: RegExpExecArray, name: string }[]} */
  const todo = [];
  for (const name of names) { const m = re.exec(name); if (m) todo.push({ m, name }); }
  /** @type {({ m: RegExpExecArray, p: { head: Record<string, string>, title: string } } | null)[]} */
  const out = new Array(todo.length).fill(null);
  let next = 0;
  const lane = async () => {
    while (next < todo.length) {
      const i = next++;
      try { out[i] = { m: todo[i].m, p: parseHead(await headOf(path.join(dir, todo[i].name), HEAD_BYTES)) }; } catch {}
    }
  };
  await Promise.all(Array.from({ length: Math.min(PARALLEL, todo.length) }, lane));
  return out;
}

/** A card or phase header: the fields between --- and the "# ..." heading. @param {string} text */
function parseHead(text) {
  /** @type {Record<string, string>} */
  const head = {};
  const lines = text.replace(/^﻿/, '').split(/\r?\n/);
  if (lines[0] !== '---') return { head, title: '' };
  let i = 1;
  for (; i < lines.length && lines[i] !== '---'; i++) {
    const m = /^([\w-]+):\s*(.*)$/.exec(lines[i]);
    if (m) head[m[1]] = m[2].trim();
  }
  const t = lines.slice(i + 1).find((l) => /^#\s/.test(l));
  return { head, title: t ? t.replace(/^#\s+/, '').trim() : '' };
}

/**
 * The project's Roadmap: the phase in progress, finished cards out of all, cards in progress. If there is no folder, null.
 * @param {string} dir the project folder
 * cards are the cards in progress with an id, asking are the cards waiting for an answer (t1507: a card agent's question is "Waiting for you"), by id.
 * @returns {Promise<{ phase: { id: string, title: string } | null, done: number, total: number, working: string[], cards: Road[], asking: Road[] } | null>}
 */
function roadmapOf(dir) {
  const rd = path.join(dir, '.kermach', 'roadmap');
  return cached(`roadmap\n${rd}`, rd, DIR_MAX_MS, async () => {
    /** @type {{ id: string, num: number, title: string }[]} */
    const going = [];
    /** @type {string[]} */
    const working = [];
    /** @type {(Road & { num: number })[]} */
    const cards = [];
    /** @type {(Road & { num: number })[]} */
    const asking = [];
    let done = 0, total = 0;
    let names = /** @type {string[]} */ ([]);
    try { names = await fs.promises.readdir(rd); } catch { return null; }
    for (const x of await headsOf(rd, names, /^([tf])(\d{1,6})\.md$/)) {
      if (!x) continue;
      const { m, p } = x;
      const st = p.head.status || '';
      if (m[1] === 'f') { if (st === 'идёт') going.push({ id: `f${+m[2]}`, num: +m[2], title: p.title }); continue; }
      total++;
      if (st === 'готово') done++;
      else if (st === 'в работе') { working.push(p.title || `t${+m[2]}`); cards.push({ id: `t${+m[2]}`, num: +m[2], title: p.title }); }
      else if (st === 'ждёт ответа') asking.push({ id: `t${+m[2]}`, num: +m[2], title: p.title });
    }
    going.sort((a, b) => a.num - b.num);
    const plain = (/** @type {(Road & { num: number })[]} */ xs) => xs.sort((a, b) => a.num - b.num).map((x) => ({ id: x.id, title: x.title }));
    return { phase: going[0] ? { id: going[0].id, title: going[0].title } : null, done, total, working, cards: plain(cards), asking: plain(asking) };
  });
}

/** The project's Tasks: done out of all. If there is no folder, null. @param {string} dir @returns {Promise<{ done: number, total: number } | null>} */
function tasksOf(dir) {
  const td = path.join(dir, '.kermach', 'tasks');
  return cached(`tasks\n${td}`, td, DIR_MAX_MS, async () => {
    let names = /** @type {string[]} */ ([]);
    try { names = await fs.promises.readdir(td); } catch { return null; }
    let done = 0, total = 0;
    for (const x of await headsOf(td, names, /^k\d{1,6}\.md$/)) {
      if (!x) continue;
      total++;
      if (x.p.head.status === 'сделано') done++;
    }
    return { done, total };
  });
}

/** File text up to MAX_FILE; '' if larger or missing. @param {string} f @returns {Promise<string>} */
async function smallText(f) {
  try { return (await fs.promises.stat(f)).size > MAX_FILE ? '' : await fs.promises.readFile(f, 'utf8'); } catch { return ''; }
}

/** PLAN.md: the steps "- [ ]" and "- [x]", and the first unfinished one. If there is no file, null. @param {string} dir */
function planOf(dir) {
  const f = path.join(dir, 'PLAN.md');
  return cached(`plan\n${f}`, f, 0, async () => {
    let done = 0, total = 0, step = '';
    for (const l of (await smallText(f)).split(/\r?\n/)) {
      const m = /^\s*[-*+]\s+\[([ xX])\]\s+(.*)$/.exec(l);
      if (!m) continue;
      total++;
      if (m[1] !== ' ') done++;
      else if (!step) step = m[2].replace(/[*_`]/g, '').trim();
    }
    return { done, total, step };
  });
}

/** SESSION-now.md: the first non-empty line after the "now" heading (a Russian heading) and the modification time. If there is no file, null. @param {string} dir */
function sessionNowOf(dir) {
  const f = path.join(dir, 'SESSION-now.md');
  return cached(`now\n${f}`, f, 0, async (mtime) => {
    const lines = (await smallText(f)).split(/\r?\n/);
    const i = lines.findIndex((l) => /^#{1,3}\s*Сейчас\b/i.test(l));
    const line = i < 0 ? '' : (lines.slice(i + 1).find((l) => l.trim() && !/^#/.test(l)) || '');
    return { line: line.replace(/^\s*[-*]\s+/, '').replace(/[*_`]/g, '').trim(), mtime };
  });
}

/** The last git commit: the modification time of .git\logs\HEAD; 0 if none. @param {string} dir @returns {Promise<number>} */
const gitAt = (dir) => mtimeOf(path.join(dir, '.git', 'logs', 'HEAD'));

/** @param {string} s @param {number} n */
const cut = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/**
 * @typedef {{ id: string, title: string }} Road a Roadmap card: the id and the title
 * @typedef {{ text: string, at: number, ask?: string }} Talk
 * @typedef {{ sid?: string, kind: string, title: string, state: string, at: number, hidden: boolean, unseen?: boolean, hushed?: boolean,
 *   perm?: { tool: string, what: string } | null, question?: string, prompt?: Talk | null, reply?: Talk | null }} Tab
 * kind is claude, codex, agent:<id> or shell; at is when the agent last reported its state (ms) or when the tab was opened;
 * unseen means "finished" and the tab has not been opened since (t1470); perm is what PermissionRequest asks for (the daemon's permOf); prompt, reply are t1469;
 * question is the text of an AskUserQuestion question (t1483); reply.ask is a question in text at the end of the answer.
 * @typedef {{ text: string, src: string }} Field
 * @typedef {'wait' | 'work' | 'done' | 'quiet'} Lane
 * @typedef {{ id: string, name: string, path: string, color: string, icon: string, ok: boolean, gray: boolean,
 *   phase: Field | null, now: Field | null, pct: { value: number, done: number, total: number, src: string } | null,
 *   last: { at: number, src: string } | null, agents: { sid: string, kind: string, title: string, state: string, at: number }[], bg: number,
 *   lane: Lane, since: number, perm: { tool: string, what: string } | null, ask: boolean, question: string, prompt: Talk | null, reply: Talk | null,
 *   open: boolean, road: { working: Road[], asking: Road[] } | null }} Node
 * open means the project has an open window (t1507); road is the Roadmap cards in progress and waiting for an answer, or null if there are none.
 */

/** The lane order from top to bottom (spec "Lanes"). */
const LANES = /** @type {Lane[]} */ (['wait', 'work', 'done', 'quiet']);

/** A tab as the rule reads it (main/tab-need.ts). @param {Tab} t */
const facts = (t) => ({ state: t.state, unseen: t.unseen, hushed: t.hushed, asks: !!(t.reply && t.reply.ask) });

/** Finished with a question in text (t1483): the turn ended, the answer ends with "?", there was no new command, and the tab was not opened since. @param {Tab} t */
const asked = (t) => asksNow(facts(t));

/** A tab fits a lane. A hidden tab fits only "Waiting for you" (t1483): its work and end are shown by "+N in the background". @param {Tab} t @param {Lane} lane */
function fits(t, lane) {
  const need = needOf(facts(t));
  if (lane === 'wait') return need === 'you';
  if (t.hidden) return false;
  if (lane === 'work') return need === 'work';
  if (lane === 'done') return need === 'quiet' && t.state === 'done' && !!t.unseen;
  return false;
}

/**
 * The project's lane from the agent tabs (hidden ones count only for wait): the first fitting one of wait, work, done, otherwise quiet.
 * t1507: a Roadmap card "waiting for an answer" (o.ask) is also wait; an open project window (o.open) is work if no tab holds
 * wait, work or done: "finished, not looked at" matters more, and the person should see it. since of such a work is o.openAt or 0.
 * since is the time since the project has been in this lane: the earliest state change among the fitting tabs (the longest one first); 0 for quiet.
 * @param {Tab[]} agents agent tabs, hidden ones included @param {{ open?: boolean, openAt?: number, ask?: boolean }} [o]
 * @returns {{ lane: Lane, since: number, tabs: Tab[] }}
 */
function laneOf(agents, o = {}) {
  for (const lane of LANES) {
    if (lane === 'quiet') break;
    const tabs = agents.filter((t) => fits(t, lane));
    if (!tabs.length) { if (lane === 'wait' && o.ask) return { lane, since: 0, tabs }; continue; }
    const ats = tabs.map((t) => t.at).filter((x) => x > 0);
    return { lane, since: ats.length ? Math.min(...ats) : 0, tabs };
  }
  if (o.open) return { lane: 'work', since: o.openAt || 0, tabs: [] };
  return { lane: 'quiet', since: 0, tabs: [] };
}

/** The freshest by at. @param {(Talk | null | undefined)[]} xs @returns {Talk | null} */
const latest = (xs) => /** @type {Talk[]} */ (xs.filter(Boolean)).sort((a, b) => (b.at || 0) - (a.at || 0))[0] || null;

/**
 * The conversation fields of a card (spec "Card"): a permission or question belongs to the wait lane; the last command comes from any visible agent tab;
 * the start of the answer exists only for wait and done, from the tabs that hold the lane. question is the question text: AskUserQuestion or a question at the end of the answer (t1483).
 * @param {Lane} lane @param {Tab[]} tabs the lane's tabs @param {Tab[]} agents all visible agent tabs
 */
function talkFields(lane, tabs, agents) {
  const waiting = lane === 'wait' ? tabs.filter((t) => t.state === 'waiting' || asked(t)) : [];
  const asking = waiting.find((t) => t.perm && t.perm.tool);
  const perm = asking && asking.perm ? { tool: asking.perm.tool, what: asking.perm.what || '' } : null;
  const q = waiting.find((t) => t.question) || waiting.find(asked);
  const question = perm || !q ? '' : q.question || (q.reply && q.reply.ask) || '';
  const prompt = latest(agents.map((t) => t.prompt));
  const reply = lane === 'wait' || lane === 'done' ? latest(tabs.map((t) => t.reply)) : null;
  return { perm, ask: !perm && waiting.length > 0, question, prompt, reply };
}

/**
 * Nodes in window order: by lanes wait, work, done, quiet; in the first three, the one longest in its state goes first (without a time, last),
 * in quiet, from fresh last work to old, and without data last. Equal ones keep the order of the "Projects" list.
 * @param {Node[]} nodes @returns {Node[]}
 */
function order(nodes) {
  const key = (/** @type {Node} */ n) => (n.lane === 'quiet' ? -(n.last ? n.last.at : -Infinity) : n.since || Infinity);
  return nodes.map((n, i) => ({ n, i })).sort((a, b) => {
    const d = LANES.indexOf(a.n.lane) - LANES.indexOf(b.n.lane);
    if (d) return d;
    const ka = key(a.n), kb = key(b.n);
    return ka === kb ? a.i - b.i : ka < kb ? -1 : 1;
  }).map((x) => x.n);
}

/**
 * A map node for a project. ok false means there is no folder or a network folder did not answer, files are not read, and only agents remain.
 * @param {{ id: string, name: string, path: string, color: string, icon: string, openedAt?: string }} p
 * @param {Tab[]} tabs the project's live tabs in the daemon
 * @param {boolean} ok
 * @param {boolean} [open] the project window is open (project-window.windowFor, t1507)
 * @returns {Promise<Node>}
 */
async function nodeOf(p, tabs, ok, open = false) {
  const [rm, tk, pl, sn, g] = ok
    ? await Promise.all([roadmapOf(p.path), tasksOf(p.path), planOf(p.path), sessionNowOf(p.path), gitAt(p.path)])
    : [null, null, null, null, 0];
  const shown = tabs.filter((t) => !t.hidden && t.kind !== 'shell');
  const agents = shown.map((t) => ({ sid: t.sid || '', kind: t.kind, title: cut(t.title, 80), state: t.state, at: t.at }));
  const road = rm && (rm.cards.length || rm.asking.length) ? { working: rm.cards, asking: rm.asking } : null;
  const ln = laneOf(tabs.filter((t) => t.kind !== 'shell'), { open, ask: !!(road && road.asking.length) });
  const talk = talkFields(ln.lane, ln.tabs, shown);
  const bg = tabs.filter((t) => t.hidden).length;

  /** @type {Field | null} */
  let phase = null;
  if (rm && rm.phase) phase = { text: cut(`${rm.phase.id}${rm.phase.title ? ` · ${rm.phase.title}` : ''}`, 90), src: 'Роадмап' };
  else if (pl && pl.step) phase = { text: cut(pl.step, 90), src: 'PLAN.md' };

  /** @type {Node['pct']} */
  let pct = null;
  if (rm && rm.total) pct = { value: Math.round((rm.done / rm.total) * 100), done: rm.done, total: rm.total, src: 'Роадмап' };
  else if (tk && tk.total) pct = { value: Math.round((tk.done / tk.total) * 100), done: tk.done, total: tk.total, src: 'Дела' };
  else if (pl && pl.total) pct = { value: Math.round((pl.done / pl.total) * 100), done: pl.done, total: pl.total, src: 'PLAN.md' };

  /** @type {Field | null} */
  let now = null;
  const busy = tabs.find((t) => !t.hidden && t.kind !== 'shell' && t.state === 'working' && t.title);
  if (rm && rm.working.length) now = { text: cut(rm.working[0] + (rm.working.length > 1 ? ` (+${rm.working.length - 1})` : ''), 100), src: 'Роадмап' };
  else if (busy) now = { text: cut(busy.title, 100), src: 'вкладка' };
  else if (sn && sn.line) now = { text: cut(sn.line, 100), src: 'SESSION-now.md' };

  /** @type {{ at: number, src: string }[]} */
  const when = [];
  for (const t of tabs) if (t.at) when.push({ at: t.at, src: 'вкладка' });
  if (g) when.push({ at: g, src: 'git' });
  if (sn && sn.mtime) when.push({ at: sn.mtime, src: 'SESSION-now.md' });
  const opened = p.openedAt ? Date.parse(p.openedAt) : NaN;
  if (!Number.isNaN(opened)) when.push({ at: opened, src: 'открыт в Kermach' });
  const last = when.sort((a, b) => b.at - a.at)[0] || null;

  // Gray means there is no data besides the agents: no Roadmap, no Tasks, no PLAN.md, no SESSION-now.md (decision 28.10).
  const gray = !rm && !tk && !pl && !sn;
  return { id: p.id, name: p.name, path: p.path, color: p.color, icon: p.icon, ok, gray, phase, now, pct, last, agents, bg,
    lane: ln.lane, since: ln.since, ...talk, open, road };
}

/** Forget the cache, for checks. */
const reset = () => { cache.clear(); pending.clear(); };

module.exports = { nodeOf, order, laneOf, LANES, roadmapOf, tasksOf, planOf, sessionNowOf, parseHead, reset };
