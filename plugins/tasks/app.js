// @ts-check
// "Tasks" (t1159, stage 3): the main part of the "Tasks" window, one window per app for all Kermach projects. The core registers it from "Projects"
// (main\projects-window.js), like automations. The "Tasks" row of a project window (side.js) calls its own main part (main.js) through the plugin bridge,
// and that one is this window. When the last project window closes, the bridge erases the plugin folder from require.cache (d337): main.js would take a new module
// without the window and open a second one. So the entry lives in globalThis under Symbol.for('kermach.tasks'), which register sets.
// Tasks are read from each project's .kermach\tasks; edits by people and agents are seen by polling every 2 s. Folded branches are in folded.json
// in the plugin data folder (plugins-data\tasks), not in task files: folding for yourself is not a task edit.
const { BrowserWindow, dialog, shell } = require('electron');
const fs = require('fs');
const path = require('path');
const { fileURLToPath } = require('url');
const settings = require('../../dist/main/settings');
const sender = require('../../dist/main/sender');
const i18n = require('../../dist/main/i18n');
const winIcon = require('../../dist/main/win-icon');
const store = require('./store');
const openRules = require('./open');
const when = require('./when');
const filter = require('./filter');
const notify = require('../../dist/main/notify');
const alive = require('../../dist/main/dir-alive');

const PAGE = path.join(__dirname, 'window.html');
const PRELOAD = path.join(__dirname, 'preload.cjs');
const KEY = Symbol.for('kermach.tasks');
/** The "Inbox" folder: the Kermach project with this folder (the user's decision of 20.10). */
const inboxDir = () => settings.get().inboxDir || path.join(settings.get().projectsBase || require('os').homedir(), '_дела');
const POLL_MS = 2000;

/** @typedef {{ dataDir: string, log: (m: string) => void }} Ctx */
/** @type {Ctx | null} */
let ctx = null;
/** @type {BrowserWindow | null} */
let win = null;
/**
 * An event to the window, as plugin:event { id: 'tasks', event, payload } (docs/main-design.md §8.3); its own preload gives it to the page's
 * onChanged and onPick, through the adapter's emit (main/ipc/adapter.ts). "changed" has no payload: undefined, so the page's callback gets no value, as the old tasks:changed had no argument. @param {'changed' | 'pick'} event @param {unknown[]} [payload]
 */
function tell(event, payload) {
  if (!win || win.isDestroyed()) return;
  require('../../dist/main/ipc/adapter').emit(win.webContents, 'plugin:event', { id: 'tasks', event, payload });
}
/** The project the window was last opened with (the folder). */
let pick = '';
/** The task the window should open at once (a click on a reminder), one time. */
let pickTask = '';
/** The view the window will show on load (a click on "missed"), one time. */
let pickView = '';

const log = (/** @type {string} */ m) => { if (ctx) ctx.log(`дела: ${m}`); };
const same = (/** @type {string} */ a, /** @type {string} */ b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
const plugDir = () => path.join(/** @type {Ctx} */ (ctx).dataDir, 'plugins-data', 'tasks');

/** Kermach projects from projects.json, read-only; image is the project picture (t1678, d681). @returns {{ path: string, name: string, color: string, icon: string, image?: string }[]} */
function projectsOf() {
  try {
    const d = JSON.parse(fs.readFileSync(path.join(/** @type {Ctx} */ (ctx).dataDir, 'projects.json'), 'utf8'));
    return Array.isArray(d.projects) ? d.projects.filter((/** @type {any} */ p) => p && p.path).map((/** @type {any} */ p) => ({
      path: String(p.path), name: String(p.name || path.basename(String(p.path))), color: String(p.color || ''), icon: String(p.icon || ''), ...(typeof p.image === 'string' && p.image ? { image: p.image } : {}) })) : [];
  } catch { return []; }
}

/** The "Inbox" project: the folder named _tasks (in Russian) if it is in the list, otherwise ''. @param {{ path: string }[]} ps */
const inboxOf = (ps) => (ps.find((p) => same(p.path, inboxDir())) || { path: '' }).path;

/** folded.json: a project folder maps to the numbers of folded tasks. */
function foldedRead() {
  try { const d = JSON.parse(fs.readFileSync(path.join(plugDir(), 'folded.json'), 'utf8')); return d && typeof d === 'object' && !Array.isArray(d) ? d : {}; } catch { return {}; }
}
/** @param {string} project @param {string} id @param {boolean} on */
function foldSet(project, id, on) {
  if (!/^k\d{1,6}$/.test(id)) throw new Error('неверный номер дела');
  const all = foldedRead();
  const key = Object.keys(all).find((k) => same(k, project)) || project;
  const set = new Set(Array.isArray(all[key]) ? all[key] : []);
  if (on) set.add(id); else set.delete(id);
  if (set.size) all[key] = [...set].sort(); else delete all[key];
  fs.mkdirSync(plugDir(), { recursive: true });
  const f = path.join(plugDir(), 'folded.json');
  fs.writeFileSync(f + '.tmp', JSON.stringify(all, null, 1) + '\n');
  fs.renameSync(f + '.tmp', f);
}

/** filters.json (t1161): saved filters [{ name, query }], a view on this computer like folded.json, not a task. */
function filtersRead() {
  try {
    const d = JSON.parse(fs.readFileSync(path.join(plugDir(), 'filters.json'), 'utf8'));
    return Array.isArray(d) ? d.filter((x) => x && typeof x.name === 'string' && typeof x.query === 'string').map((x) => ({ name: x.name, query: x.query })) : [];
  } catch { return []; }
}
/** Save a filter (the same name replaces it) or delete it (an empty query). The query is checked by parsing. @param {string} name @param {string} query */
function filterSet(name, query) {
  const n = String(name || '').replace(/\s+/g, ' ').trim();
  const q = String(query || '').replace(/\s+/g, ' ').trim();
  if (!n || n.length > 60) throw new Error('имя фильтра — от 1 до 60 знаков');
  if (q.length > 300) throw new Error('запрос длиннее 300 знаков');
  if (q) filter.parse(q);
  const all = filtersRead().filter((x) => x.name.toLowerCase() !== n.toLowerCase());
  if (q) { if (all.length >= 150) throw new Error('фильтров уже 150'); all.push({ name: n, query: q }); }
  fs.mkdirSync(plugDir(), { recursive: true });
  const f = path.join(plugDir(), 'filters.json');
  fs.writeFileSync(f + '.tmp', JSON.stringify(all, null, 1) + '\n');
  fs.renameSync(f + '.tmp', f);
  return { ok: true };
}

/**
 * prefs.json (t1184): this computer's view, like folded.json and filters.json: sorting and grouping (default and per view), favorites, hidden panel items.
 * { sort, group, views: { <view key>: { sort, group } }, fav: [view keys], hide: [item keys] }. The window sends parts; everything is checked here.
 */
const SORTS = ['manual', 'due', 'priority', 'name', 'project', 'created'];
const GROUPS = ['', 'none', 'day', 'priority', 'project'];
const HIDEABLE = ['search', 'inbox', 'today', 'upcoming', 'all', 'filters', 'done', 'projects', 'labels', 'filtersList', 'counts'];
const VIEWKEY = /^(?:(?:project|label|filter):.{1,300}|search|today|upcoming|all|filters|done)$/;
function prefsRead() {
  /** @type {{ sort: string, group: string, views: Record<string, { sort: string, group: string }>, fav: string[], hide: string[], nodate: boolean, badge: boolean }} */
  const out = { sort: '', group: '', views: {}, fav: [], hide: [], nodate: false, badge: false };
  try {
    const d = JSON.parse(fs.readFileSync(path.join(plugDir(), 'prefs.json'), 'utf8'));
    if (!d || typeof d !== 'object') return out;
    if (d.nodate === true) out.nodate = true;
    if (d.badge === true) out.badge = true; // t1223: the task count on the app icon, off by default
    if (SORTS.includes(d.sort)) out.sort = d.sort;
    if (GROUPS.includes(d.group)) out.group = d.group;
    if (d.views && typeof d.views === 'object') for (const [k, v] of Object.entries(d.views)) if (VIEWKEY.test(k) && v && SORTS.includes(/** @type {any} */ (v).sort) && GROUPS.includes(/** @type {any} */ (v).group)) out.views[k] = { sort: /** @type {any} */ (v).sort, group: /** @type {any} */ (v).group };
    if (Array.isArray(d.fav)) out.fav = d.fav.filter((/** @type {unknown} */ k) => typeof k === 'string' && VIEWKEY.test(k)).slice(0, 200);
    if (Array.isArray(d.hide)) out.hide = d.hide.filter((/** @type {unknown} */ k) => HIDEABLE.includes(/** @type {string} */ (k)));
  } catch { /* no file or it is corrupted, so defaults */ }
  return out;
}
/** Write parts of prefs; an unknown field or a wrong value is an error, not a quiet corruption of the file. @param {any} patch */
function prefsSet(patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new Error('настройки вида — объект');
  const cur = prefsRead();
  for (const [k, v] of Object.entries(patch)) {
    if (k === 'sort') { if (!SORTS.includes(/** @type {any} */ (v))) throw new Error('неверная сортировка'); cur.sort = /** @type {string} */ (v); }
    else if (k === 'group') { if (!GROUPS.includes(/** @type {any} */ (v))) throw new Error('неверная группировка'); cur.group = /** @type {string} */ (v); }
    else if (k === 'view') {
      // { key, sort, group } is one view's own order; an empty sort restores the default.
      const x = /** @type {any} */ (v);
      if (!x || !VIEWKEY.test(String(x.key))) throw new Error('неверный вид');
      if (!x.sort) delete cur.views[x.key];
      else { if (!SORTS.includes(x.sort) || !GROUPS.includes(x.group || '')) throw new Error('неверная сортировка вида'); cur.views[x.key] = { sort: x.sort, group: x.group || '' }; }
    }
    else if (k === 'nodate') { if (typeof v !== 'boolean') throw new Error('распознавание даты: да или нет'); cur.nodate = v; }
    else if (k === 'badge') { if (typeof v !== 'boolean') throw new Error('число дел на значке: да или нет'); cur.badge = v; }
    else if (k === 'fav') { if (!Array.isArray(v) || v.length > 200 || v.some((x) => typeof x !== 'string' || !VIEWKEY.test(x))) throw new Error('неверное избранное'); cur.fav = [...new Set(/** @type {string[]} */ (v))]; }
    else if (k === 'hide') { if (!Array.isArray(v) || v.some((x) => !HIDEABLE.includes(x))) throw new Error('неверный пункт панели'); cur.hide = [...new Set(/** @type {string[]} */ (v))]; }
    else throw new Error(`нет такой настройки: ${k}`);
  }
  fs.mkdirSync(plugDir(), { recursive: true });
  const f = path.join(plugDir(), 'prefs.json');
  fs.writeFileSync(f + '.tmp', JSON.stringify(cur, null, 1) + '\n');
  fs.renameSync(f + '.tmp', f);
  // t1223: redraw the icon at once, not after the 30 s poll.
  if ('badge' in patch) try { /** @type {any} */ (globalThis)[Symbol.for('kermach.tasksBadge')]?.(); } catch { /* no icon is no problem */ }
  return { ok: true };
}

/** The project's sections: .kermach\tasks\sections.md, lines like "- s1 Title". @param {string} project */
function sectionsOf(project) {
  try {
    return fs.readFileSync(path.join(store.root(project), 'sections.md'), 'utf8').split(/\r?\n/)
      .map((l) => /^\s*-\s+(s\d+)\s+(.+?)\s*$/.exec(l)).filter(Boolean).map((m) => ({ id: /** @type {RegExpExecArray} */ (m)[1], name: /** @type {RegExpExecArray} */ (m)[2] }));
  } catch { return []; }
}

/** The "Roadmap" card files that open tasks refer to (t1163): lap polls them too. @type {Set<string>} */
const cardFiles = new Set();

/** When the project was last checked for moving to the journal (t1164). @type {Map<string, number>} */
const archived = new Map();

/** Everything for the window: projects, their tasks as tree rows, sections, folded ones. */
function listAll() {
  const ps = projectsOf();
  const folded = foldedRead();
  cardFiles.clear();
  const out = ps.map((p) => {
    // A dead network path does not hold the window (t1300): the answer comes from the cache, and the check runs in the background.
    const ok = alive.ok(p.path);
    // t1163: a card was closed bypassing board.update (a hand file edit, another process), so the task is done on the next read.
    if (ok) try { const n = store.syncCards(p.path); if (n.length) log(`${p.name}: по закрытым картам сделано ${n.join(', ')}`); } catch (e) { log(`${p.name}: сверка с картами — ${e instanceof Error ? e.message : e}`); }
    // t1164: what was done more than 30 days ago goes to the journal done\YYYY-MM.md; we check no more often than once per 10 minutes per project.
    if (ok && Date.now() - (archived.get(p.path) || 0) > 6e5) {
      archived.set(p.path, Date.now());
      try { const n = store.archive(p.path); if (n.length) log(`${p.name}: в журнал выполненных перенесены ${n.join(', ')}`); } catch (e) { log(`${p.name}: перенос в журнал — ${e instanceof Error ? e.message : e}`); }
      try { store.backup(p.path); } catch (e) { log(`${p.name}: бэкап дел — ${e instanceof Error ? e.message : e}`); }
    }
    const all = ok ? store.read(p.path) : [];
    const rows = store.tree(all).map(({ t, level, loop, orphan }) => {
      const c = store.counts(all, t.id);
      const cardStatus = t.head && t.head.card ? store.cardStatus(p.path, t.head.card) : '';
      if (cardStatus && t.head.status !== 'сделано') cardFiles.add(path.join(p.path, '.kermach', 'roadmap', `${t.head.card}.md`));
      const ag = agentLive.get(agentKey(p.path, t.id));
      return { id: t.id, level, loop: !!loop, orphan: !!orphan, error: t.error || '', head: t.head, body: t.body.slice(0, 2000), done: c.done, total: c.total, cardStatus, ...(ag ? { agent: ag } : {}) };
    });
    const fk = Object.keys(folded).find((k) => same(k, p.path));
    return { ...p, ok, inbox: same(p.path, inboxDir()), sections: ok ? sectionsOf(p.path) : [], folded: fk ? folded[fk] : [], rows };
  });
  const task = pickTask, view = pickView;
  pickTask = pickView = '';
  return { projects: out, pick, task, view, today: when.parse('сегодня').due, inbox: inboxOf(ps), missed, filters: filtersRead(), prefs: prefsRead() };
}

/** The count of open tasks for today and overdue ones, for the "Tasks" row. @param {string} project '' means all projects */
function summary(project) {
  const today = /** @type {string} */ (when.parse('сегодня').due);
  let n = 0;
  for (const p of projectsOf()) {
    if (project && !same(project, p.path)) continue;
    if (!alive.ok(p.path)) continue;
    try { for (const t of store.read(p.path)) if (t.head.status !== 'сделано' && t.head.due && t.head.due.slice(0, 10) <= today) n++; } catch {}
  }
  return { n };
}

/**
 * The deadline in the quick-add line: the first "{...}" holding one date, without other words and without a repeat (Russian "{tomorrow}", "{2026-11-01}"). Other braces are text.
 * @param {string} s @returns {{ rest: string, deadline: string }}
 */
function deadlineOut(s) {
  let deadline = '';
  const rest = String(s).replace(/(^|\s)\{([^{}]{1,60})\}(?=\s|$)/u, (m, pre, d) => {
    if (deadline) return m;
    const x = when.parse(String(d).trim());
    if (!x.due || String(x.rest || '').trim() || x.repeat) return m;
    deadline = x.due;
    return pre;
  });
  return { rest, deadline };
}

/**
 * Quick add: Russian "tomorrow p1 #Site @calls Buy flour". #Project matches the Kermach project name ignoring case (spaces are not
 * written in a tag, so we also search with spaces: a name with a space cannot be caught by the tag, and people write it with an underscore). Without a #project, the "Inbox"; if there is none, the selected one.
 * t1185: "{tomorrow}" in braces is a deadline (separate from the due date). Date recognition is turned off by the nodate setting (prefs.json)
 * or by opts.nodate for one time: then the date words and braces stay in the title. #project, pN and @labels are always parsed.
 * @param {string} text @param {string} current the folder of the project open in the window @param {string} [parent] the number of the parent task in the project current: a subtask (t1184)
 * @param {{ nodate?: boolean }} [opts]
 */
function quick(text, current, parent, opts) {
  const plain = !!(opts && opts.nodate) || prefsRead().nodate;
  const ps = projectsOf();
  let rest = ` ${String(text || '')} `;
  /** @type {Record<string, string>} */
  const data = {};
  let project = '';
  rest = rest.replace(/\s#([^\s#@]+)(?=\s)/u, (m, name) => {
    const n = String(name).replace(/_/g, ' ').toLowerCase();
    const p = ps.find((x) => x.name.toLowerCase() === n) || ps.find((x) => x.name.toLowerCase().startsWith(n));
    if (!p) return m;
    project = p.path;
    return ' ';
  });
  rest = rest.replace(/\s[pр]([1-4])(?=\s)/iu, (_m, d) => { data.priority = d; return ' '; });
  /** @type {string[]} */
  const labels = [];
  rest = rest.replace(/\s@([^\s#@]+)(?=\s)/gu, (_m, l) => { labels.push(l); return ' '; });
  if (labels.length) data.labels = labels.join(',');
  if (!plain) { const d = deadlineOut(rest); rest = d.rest; if (d.deadline) data.deadline = d.deadline; }
  const w = plain ? { rest: rest.trim() } : when.parse(rest.trim());
  if (w.due) data.due = w.time ? `${w.due} ${w.time}` : w.due;
  if (w.repeat) data.repeat = w.repeat;
  data.title = String(w.rest || '').replace(/\s+/g, ' ').trim();
  if (!data.title) throw new Error('нет названия дела');
  if (parent) { project = current; data.parent = parent; }
  project = project || inboxOf(ps) || current || (ps[0] && ps[0].path) || '';
  if (!project || !ps.some((p) => same(p.path, project))) throw new Error('нет проекта Kermach для дела');
  return { project, id: store.add(project, data) };
}

/**
 * A list of tasks at once (t1184): a line is a task, and an indent (a tab or 2+ spaces) is a subtask of the nearest line above with a smaller indent.
 * The markers "- ", "• ", "1. ", "[ ] " at the line start are removed; "* " is a task heading and stays. A line's error does not stop the others.
 * @param {unknown} lines @param {string} current @returns {{ added: { project: string, id: string, line: number }[], errors: { line: number, text: string, error: string }[] }}
 */
function quickMany(lines, current) {
  if (!Array.isArray(lines) || lines.length > 500) throw new Error('список дел — до 500 строк');
  /** @type {{ indent: number, project: string, id: string }[]} */
  const stack = [];
  const added = [];
  const errors = [];
  for (let i = 0; i < lines.length; i++) {
    const raw = String(lines[i]).replace(/\r$/, '');
    if (!raw.trim()) continue;
    const indent = (/^[ \t]*/.exec(raw) || [''])[0].replace(/\t/g, '  ').length;
    const text = raw.trim().replace(/^(?:[-–—•·]\s+|\d{1,3}[.)]\s+|\[[ xX]?\]\s*)/u, '').trim();
    if (!text) continue;
    while (stack.length && stack[stack.length - 1].indent >= indent) stack.pop();
    const up = stack[stack.length - 1];
    try {
      const r = up ? quick(text, up.project, up.id) : quick(text, current);
      added.push({ project: r.project, id: r.id, line: i });
      stack.push({ indent, project: r.project, id: r.id });
    } catch (e) { errors.push({ line: i, text: text.slice(0, 120), error: e instanceof Error ? e.message : String(e) }); }
  }
  return { added, errors };
}

/** Fields from the window are only strings by name: an object from another world carries nothing but key-string pairs. @param {unknown} o */
function fields(o) {
  /** @type {Record<string, string>} */
  const out = {};
  if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) if (/^[a-z]{1,20}$/.test(k) && (typeof v === 'string' || typeof v === 'number')) out[k] = String(v);
  return out;
}

// ---- "Solve in a new tab" (t2166): the task goes to an agent in a new tab of its own project's window. The launch is the core's shared path terminals.openAgentTask
// without cli: always a new tab, with the assignment as the first message (a long one goes as a file .kermach\prompts\agent-*.md). The trace is agent-tabs.json in the plugin
// data folder, not in the task file: the tab lives on this computer. The record "folder|number" maps to { pid, sid, agent, conv }; lap() checks liveness against the daemon
// only for projects with records (projectTabs), and the window gets it from the cache. If the daemon did not answer, the record stays and the chip stays as it was.
// revive after a restart changes the sid but not the claude conversation number, and the record finds the new tab by it.

/** @typedef {{ project: string, id: string, pid: string, sid: string, agent: string, conv: string, at: string }} AgentTab */
const agentTabsFile = () => path.join(plugDir(), 'agent-tabs.json');
/** @returns {Record<string, AgentTab>} */
function agentTabsRead() {
  try { const d = JSON.parse(fs.readFileSync(agentTabsFile(), 'utf8')); return d && typeof d === 'object' && !Array.isArray(d) ? d : {}; } catch { return {}; }
}
/** @param {Record<string, AgentTab>} d */
function agentTabsWrite(d) {
  fs.mkdirSync(plugDir(), { recursive: true });
  const f = agentTabsFile();
  fs.writeFileSync(f + '.tmp', JSON.stringify(d, null, 1) + '\n');
  fs.renameSync(f + '.tmp', f);
}
const agentKey = (/** @type {string} */ project, /** @type {string} */ id) => `${path.resolve(project).toLowerCase()}|${id}`;
/** Live task tabs by the last check: a key maps to { sid, agent }. @type {Map<string, { sid: string, agent: string }>} */
const agentLive = new Map();
/** Tasks whose launch is in progress now: a second click will not open a second tab. @type {Set<string>} */
const solving = new Set();

/** Matching records with the daemon's tabs; the answer is a signature for lap(). */
async function agentTabsCheck() {
  const all = agentTabsRead();
  const keys = Object.keys(all);
  if (!keys.length) { agentLive.clear(); agentSig = ''; return ''; }
  const terms = require('../../dist/main/terminals');
  let changed = false;
  for (const pid of new Set(keys.map((k) => all[k].pid))) {
    const r = await terms.projectTabs(pid).catch((/** @type {any} */ e) => ({ error: String(e) }));
    if (!r || 'error' in r) continue; // the daemon is silent: the tab is not "closed", and the chip stays as it was
    const sids = new Set([...r.tabs.map((/** @type {any} */ s) => String(s.sid)), ...(r.waiting || []).map(String)]);
    for (const k of keys) {
      const a = all[k];
      if (a.pid !== pid) continue;
      if (!sids.has(a.sid)) {
        const moved = a.conv ? r.tabs.find((/** @type {any} */ s) => s.claudeSessionId === a.conv || s.codexSessionId === a.conv) : null;
        if (moved) { a.sid = String(moved.sid); changed = true; } else { delete all[k]; agentLive.delete(k); changed = true; log(`вкладка дела ${a.id} (${a.sid}) закрыта — плашка убрана`); continue; }
      }
      agentLive.set(k, { sid: a.sid, agent: a.agent });
    }
  }
  for (const k of [...agentLive.keys()]) if (!all[k]) agentLive.delete(k);
  if (changed) { try { agentTabsWrite(all); } catch (e) { log(`agent-tabs.json не записан: ${e instanceof Error ? e.message : e}`); } }
  const now = [...agentLive].map(([k, v]) => `${k} ${v.sid}`).sort().join('\n');
  // The first check after the window opens: lap() does not send "changed" on the first round, and the list might have gone out without chips.
  if (now !== agentSig) tell('changed');
  agentSig = now;
  return now;
}
let agentSig = '';

/** Enabled and found agents for the menu; Claude is first, and it is the default. */
async function agentsReady() {
  const list = await require('../../dist/main/agents').listAsync();
  return list.filter((a) => a.found && a.enabled).map((a) => ({ id: a.id, title: a.title }));
}

/** The first message to the agent: the whole task, without paths outside the project. The template is in the t2166 report. @param {string} name the project name @param {any} t the task from store.read */
function solveText(name, t) {
  const h = t.head || {};
  const no = i18n.t('tasks.agentTask.none', 'none');
  const desc = store.bodyOf(t.body).desc;
  const labels = String(h.labels || '').replace(/^\[|\]$/g, '').split(',').map((x) => x.trim()).filter(Boolean);
  return [
    i18n.t('tasks.agentTask.head', 'A task from Kermach «Tasks»: {id} in the «{project}» project. Solve it here, in the project folder.', { id: t.id, project: name }),
    '',
    `${i18n.t('tasks.agentTask.title', 'Title')}: ${String(h.title || t.id)}`,
    `${i18n.t('tasks.agentTask.desc', 'Description')}:${desc ? `\n${desc}` : ` ${no}`}`,
    `${i18n.t('tasks.agentTask.due', 'Due')}: ${h.due ? String(h.due) : no}${h.deadline ? `; ${i18n.t('tasks.agentTask.deadline', 'deadline')} ${h.deadline}` : ''}`,
    `${i18n.t('tasks.agentTask.prio', 'Priority')}: P${String(h.priority || '4')}`,
    `${i18n.t('tasks.agentTask.labels', 'Labels')}: ${labels.length ? labels.join(', ') : no}`,
    '',
    i18n.t('tasks.agentTask.self', 'Do the work yourself, do not start subagents: neither background nor regular ones. Do not end your turn with «waiting»: end it with a question to the person or with finished work.'),
    i18n.t('tasks.agentTask.done', 'When you finish, write briefly what was done.'),
  ].join('\n');
}

/** A Kermach project by folder with the window number (projects.json, without writing "last opened"). @param {string} dir */
function projectFull(dir) {
  const projects = require('../../dist/main/projects');
  return projects.findByPath(projects.load(/** @type {Ctx} */ (ctx).dataDir, { log }), dir) || null;
}
/** The project window: open or bring to the front, like a jump from the "Dashboard". @param {any} p */
function windowOf(p) {
  /** @type {any} */
  const cc = ctx;
  if (typeof cc.openProject === 'function') cc.openProject(p); else require('../../dist/main/project-window').open(cc, p);
}

/**
 * Launch: all refusals come before the project window, so the focus does not leave "Tasks" while an error is in them. @param {string} dir @param {string} id @param {string} agentId
 * @returns {Promise<{ ok: true, sid: string, agent: string, how: string } | { error: string }>}
 */
async function solve(dir, id, agentId) {
  const fail = (/** @type {string} */ k, /** @type {string} */ ru, /** @type {any} */ v) => ({ error: i18n.t(`tasks.agentTask.${k}`, ru, v) });
  if (same(dir, inboxDir())) return fail('noProject', 'The task has no project: the agent has nowhere to take it. Move the task to a project');
  if (!alive.ok(dir) || !fs.existsSync(dir)) return fail('noFolder', 'The project folder does not exist: {path}', { path: dir });
  const t = store.read(dir).find((x) => x.id === id);
  if (!t) return fail('gone', '{id}: the task no longer exists', { id });
  if (t.error) return fail('broken', '{id}: the task file has an error — {e}', { id, e: t.error });
  const key = agentKey(dir, id);
  if (solving.has(key)) return fail('busy', '{id}: a tab for this task is already opening', { id });
  solving.add(key);
  try {
    const a = (await require('../../dist/main/agents').listAsync()).find((x) => x.id === agentId);
    if (!a) return fail('noAgent', 'There is no agent {a} in the program', { a: agentId });
    if (!a.found) return fail('notFound', '{a} is not installed on this computer', { a: a.title });
    if (!a.enabled) return fail('off', '{a} is turned off: turn it on in «Settings» → «Agents»', { a: a.title });
    const p = projectFull(dir);
    if (!p) return fail('noKermach', 'This project is not in the program\'s list');
    const terms = require('../../dist/main/terminals');
    const ping = await terms.projectTabs(p.id).catch((/** @type {any} */ e) => ({ error: String(e) }));
    if (!ping || 'error' in ping) return fail('daemon', 'Terminals do not respond: {e}. The tab was not opened', { e: ping ? ping.error : '' });
    windowOf(p);
    const r = await terms.openAgentTask(p, a.id, solveText(p.name, t));
    if (!r || 'error' in r) { log(`${id}: вкладка ${a.id} в ${p.path} не открыта — ${r ? r.error : 'нет ответа'}`); return fail('failed', 'The agent tab did not open: {e}', { e: r ? r.error : '' }); }
    const sid = String(r.session.sid);
    require('../../dist/main/project-window').showTab(p.id, sid);
    const all = agentTabsRead();
    all[key] = { project: dir, id, pid: p.id, sid, agent: a.id, conv: String(r.session.claudeSessionId || r.session.codexSessionId || ''), at: new Date().toISOString() };
    agentTabsWrite(all);
    agentLive.set(key, { sid, agent: a.id });
    log(`${id} → вкладка ${sid} (${a.id}) окна проекта ${p.path}, ${r.how}`);
    tell('changed');
    return { ok: true, sid, agent: a.title, how: r.how };
  } finally { solving.delete(key); }
}

/** A jump to the task's tab: the sid is from its own record, and we do not trust the window. @param {string} dir @param {string} id */
async function agentGo(dir, id) {
  const rec = agentTabsRead()[agentKey(dir, id)];
  const gone = { error: i18n.t('tasks.agentTask.tabGone', 'The agent tab is already gone') };
  if (!rec) return gone;
  const p = projectFull(dir);
  if (!p) return gone;
  windowOf(p);
  require('../../dist/main/project-window').showTab(p.id, rec.sid);
  return { ok: true };
}

/** A call from the "Tasks" window: a live window, the main frame, and the address exactly window.html. @param {any} e @param {string} channel */
function fromWindow(e, channel) {
  const frame = e.senderFrame;
  const url = frame ? String(frame.url) : '';
  let file = '';
  try { file = fileURLToPath(new URL(url)); } catch {}
  if (win && !win.isDestroyed() && e.sender === win.webContents && frame === e.sender.mainFrame && file && path.relative(PAGE, file) === '') return true;
  log(`вызов ${channel} отклонён (не окно «Дела», ${e.sender.getType()} ${e.sender.id}): ${url.slice(0, 300)}`);
  return false;
}

/** The signature of all projects' task folders: name, mtime, size. If it changed, the window gets an event. */
let sig = '';
/** @type {NodeJS.Timeout | null} */
let timer = null;
async function lap() {
  /** @type {string[]} */
  const out = [];
  for (const p of projectsOf()) {
    const dir = store.root(p.path);
    let names = /** @type {string[]} */ ([]);
    try { names = await fs.promises.readdir(dir); } catch { out.push(`${dir} -`); continue; }
    for (const n of names) { const s = await fs.promises.stat(path.join(dir, n)).catch(() => null); if (s) out.push(`${dir}\\${n} ${s.mtimeMs} ${s.size}`); }
  }
  // t1163: the cards of open tasks: when their status changes, the window re-reads the "tN · in progress" chip and closes the task by the card.
  for (const f of cardFiles) { const s = await fs.promises.stat(f).catch(() => null); out.push(`${f} ${s ? `${s.mtimeMs} ${s.size}` : '-'}`); }
  // t2166: the task's agent tab closed or appeared, so redraw the chip.
  out.push(await agentTabsCheck().catch((e) => { log(`сверка вкладок дел: ${e instanceof Error ? e.message : e}`); return ''; }));
  const now = out.sort().join('\n');
  if (sig && now !== sig) tell('changed');
  sig = now;
}
function poll() {
  if (timer) return;
  const next = () => { timer = win && !win.isDestroyed() ? setTimeout(() => lap().catch(() => {}).then(next), POLL_MS) : null; };
  lap().catch(() => {}).then(next);
}

/**
 * Open the window or raise the open one; project is the folder of the project to select, task is the task to open, and view is 'today' instead of a project.
 * @param {string} project @param {string} [task] @param {string} [view]
 */
function open(project, task, view) {
  pick = String(project || '');
  pickTask = /^k\d{1,6}$/.test(String(task || '')) ? String(task) : '';
  pickView = view === 'today' ? 'today' : '';
  if (win && !win.isDestroyed()) {
    tell('pick', [pick, pickTask, pickView]);
    pickTask = pickView = '';
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
    return { ok: true, again: true };
  }
  win = new BrowserWindow({
    width: 1100, height: 740, minWidth: 330, minHeight: 360, show: false, frame: false, backgroundColor: settings.background(),
    title: i18n.t('tasks.title', 'Kermach — Tasks'),
    ...winIcon.option('tasks'),
    webPreferences: { preload: PRELOAD, contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  const w = win;
  // Its own icon and its own button on the taskbar (t2116).
  winIcon.dress(w, 'tasks');
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  w.webContents.on('will-navigate', (ev) => ev.preventDefault());
  w.once('ready-to-show', () => w.show());
  w.on('closed', () => { if (win === w) win = null; });
  w.webContents.setZoomFactor(settings.get().uiZoom / 100);
  w.loadFile(PAGE);
  sig = '';
  poll();
  return { ok: true, again: false };
}

// ---- Reminders (t1162, the Russian-named tasks design .md, section e). A reminder time is each reminders line and a due date with a time
// ("due: 2026-10-21 10:00": in Todoist such a task reminds at its due time). Only open tasks without a file error.
// One timer for the nearest time of all projects, but no longer than REM_MAX: a task added by an agent or by hand is learned by the timer through recomputation.
// The "shown" mark is reminded.json in the plugin data folder (the key "folder|number|time"), not in the task file: showing is not a task edit.
// The first recomputation after launch finds the ones missed while Kermach was closed: one notification for all and a chip in "Today".
const REM_MAX = 10000;
/** Missed since launch: the window draws them as a chip in "Today", and "Got it" removes it. @type {{ p: string, id: string, at: string }[]} */
let missed = [];
let remFirst = true;

/** "YYYY-MM-DD HH:MM" in local time becomes ms; anything else is NaN. @param {string} s */
function msOf(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/.exec(String(s).trim());
  return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]).getTime() : NaN;
}

/** All reminders of open tasks of all projects. */
function remindersAll() {
  /** @type {{ p: string, name: string, id: string, title: string, at: string, ms: number }[]} */
  const out = [];
  for (const p of projectsOf()) {
    let all = /** @type {any[]} */ ([]);
    try { all = alive.ok(p.path) ? store.read(p.path) : []; } catch { continue; }
    for (const t of all) {
      if (t.error || t.head.status === 'сделано') continue;
      const ats = String(t.head.reminders || '').replace(/^\[|\]$/g, '').split(',').map((x) => x.trim()).filter(Boolean);
      if (/ \d{2}:\d{2}$/.test(String(t.head.due || ''))) ats.push(String(t.head.due).trim());
      for (const at of new Set(ats)) { const ms = msOf(at); if (!Number.isNaN(ms)) out.push({ p: p.path, name: p.name, id: t.id, title: String(t.head.title || t.id), at, ms }); }
    }
  }
  return out;
}

function marksRead() {
  try { const d = JSON.parse(fs.readFileSync(path.join(plugDir(), 'reminded.json'), 'utf8')); return d && typeof d === 'object' && !Array.isArray(d) ? d : {}; } catch { return {}; }
}
/** Marks older than 60 days are dropped. @param {Record<string, number>} d */
function marksWrite(d) {
  const old = Date.now() - 60 * 86400000;
  for (const k of Object.keys(d)) if (!(d[k] > old)) delete d[k];
  fs.mkdirSync(plugDir(), { recursive: true });
  const f = path.join(plugDir(), 'reminded.json');
  fs.writeFileSync(f + '.tmp', JSON.stringify(d, null, 1) + '\n');
  fs.renameSync(f + '.tmp', f);
}

/** Recomputation: the arrived ones get a notification and a "shown" mark, then the timer is set for the nearest one. */
function remCheck() {
  const first = remFirst;
  remFirst = false;
  const now = Date.now();
  let next = Infinity;
  try {
    const marks = marksRead();
    const due = [];
    for (const r of remindersAll()) {
      const key = `${r.p.toLowerCase()}|${r.id}|${r.at}`;
      if (marks[key]) continue;
      if (r.ms <= now) { due.push(r); marks[key] = now; } else next = Math.min(next, r.ms);
    }
    const on = settings.get().notify !== false;
    if (due.length) {
      marksWrite(marks);
      if (first) {
        missed = due.map((r) => ({ p: r.p, id: r.id, at: r.at }));
        const one = due.length === 1 ? due[0] : null;
        notify.remind({ key: 'tasks:missed', title: i18n.t('tasks.missedTitle', 'Tasks: missed reminders: {n}', { n: due.length }),
          body: one ? `${one.title} — ${one.at.slice(11)}, ${i18n.t('tasks.remProject', 'project {name}', { name: one.name })}` : i18n.t('tasks.missedBody', 'Kermach was closed. See the list in Today'),
          on, click: () => open(one ? one.p : '', one ? one.id : '', 'today') }, log);
        log(`напоминания: пропущено ${due.length}`);
      } else for (const r of due) {
        notify.remind({ key: `tasks:${r.p}|${r.id}`, title: i18n.t('tasks.remTitle', 'Tasks: {title} — {time}', { title: r.title, time: r.at.slice(11) }),
          body: i18n.t('tasks.remProject', 'project {name}', { name: r.name }), on, click: () => open(r.p, r.id) }, log);
        log(`напоминание: ${r.id} ${r.at}`);
      }
      tell('changed');
    }
  } catch (e) { log(`напоминания: ${e instanceof Error ? e.message : e}`); }
  setTimeout(remCheck, Math.max(500, Math.min(next - Date.now() + 50, REM_MAX))).unref();
}

/** The handlers are registered once per process. @param {Ctx} c */
function register(c) {
  if (ctx) return;
  ctx = c;
  /** @type {any} */ (globalThis)[KEY] = { open, summary, badgeOn: () => prefsRead().badge, window: () => win };
  remCheck();
  // The project's network folder answered differently (t1300): the project's tasks appeared or vanished, so the window gets "changed".
  alive.onChange(() => { tell('changed'); });
  // The language, the theme and the title buttons: pluginWin:look, pluginWin:dict, pluginWin:win (dist\main\plugin-windows.js, docs/main-design.md §8.3),
  // checked by fromWindow under the old channel names.
  require('../../dist/main/plugin-windows').add('tasks', {
    kind: 'pluginWindow',
    owns: (/** @type {Electron.WebContents} */ wc) => !!win && !win.isDestroyed() && wc === win.webContents,
    check: fromWindow,
    names: { look: 'tasks:look', dict: 'tasks:dict', win: 'tasks:win' },
    act: (/** @type {unknown} */ what) => {
      if (!win) return;
      if (what === 'min') win.minimize();
      else if (what === 'max') win.isMaximized() ? win.unmaximize() : win.maximize();
      else if (what === 'close') win.close();
    },
  });
  /**
   * The window's own calls: commands of the core part whose sender check is fromWindow (core.own below), called by the window's preload as
   * plugin:call('tasks', 'tasks:list', []) and so on; the bridge hands over the IPC event. The answers, the refusal and the catch are as before.
   * @param {string} ch @param {(...a: any[]) => any} fn
   */
  const handle = (ch, fn) => windowCmds.set(ch, async (/** @type {any} */ e, /** @type {any[]} */ ...a) => {
    if (!fromWindow(e, ch)) return { error: 'вызов не из окна «Дела»' };
    try { return await fn(...a); } catch (err) { log(`${ch}: ${err instanceof Error ? err.message : err}`); return { error: err instanceof Error ? err.message : String(err) }; }
  });
  /** A folder from the window must be a project from the list: the window does not write into foreign folders. @param {unknown} p */
  const known = (p) => { const x = projectsOf().find((q) => same(q.path, String(p || ''))); if (!x) throw new Error('нет такого проекта Kermach'); return x.path; };
  handle('tasks:list', () => listAll());
  handle('tasks:missedClear', () => { missed = []; return { ok: true }; });
  handle('tasks:fold', (p, id, on) => { foldSet(known(p), String(id), !!on); return { ok: true }; });
  handle('tasks:done', (p, id) => store.done(known(p), String(id)));
  handle('tasks:quick', (text, current, opts) => quick(String(text || ''), current ? known(current) : '', '', { nodate: !!(opts && opts.nodate) }));
  handle('tasks:quickMany', (lines, current) => quickMany(lines, current ? known(current) : ''));
  handle('tasks:prefs', (patch) => prefsSet(patch));
  // t1185: opts.quick is the quick-add line (it respects turning off recognition and {deadline}); without quick it is the "Due" field in the task window, which is always parsed.
  handle('tasks:parse', (text, opts) => {
    const t = String(text || '');
    if (!opts || !opts.quick) return when.parse(t);
    if (opts.nodate || prefsRead().nodate) return { rest: t.trim(), plain: true, deadline: '' };
    const d = deadlineOut(` ${t} `);
    return { ...when.parse(d.rest.trim()), deadline: d.deadline };
  });
  handle('tasks:filter', (name, query) => filterSet(String(name || ''), String(query || '')));
  // The task window (t1160): everything goes through store, with field and loop checks in the same place as in kermach tasks.
  handle('tasks:get', (p, id) => {
    const t = store.read(known(p)).find((x) => x.id === String(id));
    if (!t) return { gone: true };
    return { id: t.id, error: t.error || '', head: t.head, ...store.bodyOf(t.body) };
  });
  handle('tasks:edit', (p, id, set) => ({ changed: store.edit(known(p), String(id), fields(set)) }));
  handle('tasks:describe', (p, id, text) => ({ changed: store.describe(known(p), String(id), String(text || '')) }));
  handle('tasks:comment', (p, id, text) => ({ line: store.comment(known(p), String(id), String(text || '')) }));
  handle('tasks:reopen', (p, id) => ({ changed: store.reopen(known(p), String(id)) }));
  handle('tasks:card', (p, id) => ({ card: store.toCard(known(p), String(id)) }));
  // t2166: "Solve in a new tab": the agents for the menu, the launch, and a jump to the task's tab.
  handle('tasks:agents', () => agentsReady());
  handle('tasks:solve', (p, id, agent) => solve(known(p), String(id), String(agent || '')));
  handle('tasks:agentGo', (p, id) => agentGo(known(p), String(id)));
  handle('tasks:move', (p, id, to) => ({ changed: store.move(known(p), String(id), fields(to)) }));
  handle('tasks:sub', (p, parent, text) => {
    const w = prefsRead().nodate ? { rest: String(text || '').trim() } : when.parse(String(text || '').trim());
    const title = String(w.rest || '').replace(/\s+/g, ' ').trim();
    if (!title) throw new Error('нет названия подзадачи');
    /** @type {Record<string, string>} */
    const data = { title, parent: String(parent) };
    if (w.due) data.due = w.time ? `${w.due} ${w.time}` : w.due;
    if (w.repeat) data.repeat = w.repeat;
    return { id: store.add(known(p), data) };
  });
  // t1185: files for a task. The file is chosen by the main process's system window: we do not accept a path from the window, and open only what is recorded in the task header.
  handle('tasks:attachPick', async (p, id) => {
    const dir = known(p);
    if (!win || win.isDestroyed()) throw new Error('нет окна «Дела»');
    const r = await dialog.showOpenDialog(win, { title: 'Файл к делу', properties: ['openFile', 'multiSelections'] });
    if (r.canceled) return { names: [], errors: [] };
    /** @type {string[]} */
    const names = [];
    /** @type {string[]} */
    const errors = [];
    for (const f of r.filePaths) { try { names.push(store.attach(dir, String(id), f)); } catch (e) { errors.push(e instanceof Error ? e.message : String(e)); } }
    return { names, errors };
  });
  handle('tasks:detach', (p, id, name) => ({ ok: store.detach(known(p), String(id), String(name || '')) }));
  handle('tasks:openFile', async (p, id, name) => {
    const f = store.filePath(known(p), String(id), String(name || ''));
    if (!fs.existsSync(f)) throw new Error('копии файла нет на диске');
    // t1219: like a terminal link, we do not launch a program, and open a script as text in Notepad (TextEdit); the task window will show a refusal.
    const mac = process.platform === 'darwin';
    const kind = openRules.how(f, fs.statSync(f), mac);
    if (kind === 'program') { log(`вложение-программа не запущено: ${f}`); return { error: i18n.t('link.program', 'not launching a program: {t}', { t: path.basename(f) }) }; }
    if (kind === 'text') {
      // Notepad by its full path, with the path as one argument and no shell: the file name will not become a command.
      const cp = require('child_process');
      const child = mac ? cp.spawn('open', ['-t', f], { stdio: 'ignore' }) : cp.spawn(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'notepad.exe'), [f], { stdio: 'ignore' });
      child.on('error', (err) => log(`текстовый редактор не запустился: ${err}`));
      child.unref();
      return { ok: true, text: true };
    }
    const err = await shell.openPath(f);
    return err ? { error: err } : { ok: true };
  });
  handle('tasks:openUrl', async (url) => {
    const u = String(url || '');
    if (!/^(?:https?:\/\/|mailto:)[^\s<>"']+$/i.test(u)) throw new Error('открываю только http, https и mailto');
    await shell.openExternal(u);
    return { ok: true };
  });
  // t1164: completed tasks, history, deletion with a trash, "Undo", CSV and templates.
  handle('tasks:log', (p, month) => {
    const dir = known(p);
    const m = /^\d{4}-\d{2}$/.test(String(month || '')) ? String(month) : store.month();
    return { month: m, months: store.months(dir), events: store.journalOf(dir, m) };
  });
  handle('tasks:history', (p, id) => store.historyOf(known(p), String(id)));
  handle('tasks:remove', (p, id) => ({ removed: store.remove(known(p), String(id)) }));
  handle('tasks:restore', (p, ids) => ({ restored: store.restore(known(p), Array.isArray(ids) ? ids.map(String) : []) }));
  handle('tasks:undoDone', (p, id, was) => {
    const dir = known(p);
    if (was) return { changed: store.edit(dir, String(id), { due: String(was) }) };
    return { changed: store.reopen(dir, String(id)) };
  });
  handle('tasks:export', (p, id) => ({ csv: store.exportCsv(known(p), id ? String(id) : undefined) }));
  handle('tasks:import', (p, text, parent) => ({ ids: store.importCsv(known(p), String(text || ''), { parent: parent ? String(parent) : undefined }) }));
}

/**
 * The "Tasks" window's own commands (tasks:list, tasks:quick, …), filled by register: their sender check is fromWindow, not the bridge's
 * (main\plugin-bridge.js own), so the bridge passes the IPC event. @type {Map<string, (e: any, ...a: any[]) => any>}
 */
const windowCmds = new Map();
/**
 * The header of the "Projects" window (t2153): the count and the window, for all projects. A core part behind plugin:call (docs/main-design.md §8.3),
 * which main registers after register (main\projects-window.js): plugin.call('tasks', 'tasks:summary') and plugin.call('tasks', 'tasks:open').
 * The app page calls it, not the "Tasks" window, so the bridge checks the sender as sender.allowed does, by the old channel name.
 * The plugin's bridge part (main.js) keeps its own summary and open for one project.
 * The window's own commands are the part's too (own): the "Tasks" window calls them, checked by fromWindow.
 */
const core = {
  // Read by main\plugin-bridge.js registerCore, which main calls after register: the window's commands are there by then, as their channels were.
  get cmds() { return ['tasks:summary', 'tasks:open', ...windowCmds.keys()]; },
  get own() { return [...windowCmds.keys()]; },
  /** @param {string} cmd @param {any[]} args @param {{ event?: any }} from */
  handle: (cmd, args, from) => {
    const fn = windowCmds.get(cmd);
    if (fn) return fn(from.event, ...args);
    return cmd === 'tasks:summary' ? (settings.pluginOn('tasks', true) ? summary('') : { off: true }) : open('');
  },
};

module.exports = { register, core, open, summary, quick, quickMany, INBOX: inboxDir };
