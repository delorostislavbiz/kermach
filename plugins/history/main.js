// @ts-check
// The "History" plugin (t769), the main part: conversations of Claude, Codex, Antigravity (agy, t1122) and Grok (t1118) from the journals on disk: a list, text search, details, the Trash.
// Like AI Vault in Orca (the analysis and decisions are in the Russian-named history plan, spikes\t767-vault). The contract with the window is section 3 of the plan: the conversation record and commands.
// The scan.js thread reads and indexes the journals; the database is <ctx.dataDir>\index.sqlite (%APPDATA%\Kermach\plugins-data\history), on this computer only.
// There is one thread per app: the windows of all projects look at the same journals. The instances (one per project window, plugin-bridge.js) share it;
// the last stop() kills the thread. The bridge forgets the module only when there are no instances, and by then the thread is already stopped.
// Where the journals are: ~\.claude (CLAUDE_CONFIG_DIR) and ~\.codex (CODEX_HOME). KERMACH_HISTORY_ROOTS=claude=<folder>;codex=<folder> gives other folders,
// a switch for checks on fake journals: the real ones are gigabytes and hold secrets. A person may set it too.
// Commands (the window calls plugin.call('history', cmd, args)):
//   list({ scope: 'project' | 'all', agent: 'all' | 'claude' | 'codex' | 'agy' | 'grok', offset }) and search({ q, ... }) return { items, total, offset, more, agents }, 200 per page;
//   agents is the number of conversations per agent in scope, without selection by agent (t1149); for waiting it is the same for the "Waiting for me" view.
//   details({ agent, id }) → { first, turns, subagents, command, cwd }; status(), refresh() → { phase, done, total, error? };
//   trash({ agent, id }) moves the journal file and the <id>\ folder (subagents, tool-results) to the Trash, after a question in the window. A running conversation is refused.
//   The path is checked with realpath inside the roots, as in Orca (ref\orca-out\main\index.js, aiVault:deleteSession).
//   clearIndex() rebuilds the database from the journals; reveal / openCwd show the journal in Explorer and the working folder.
// Events to the window: progress (status), changed (re-read the list).
// The conversation state (t1115) is the record fields state and stateWhy, without AI, from the journal end (scan.js, turn) and the "running" mark (live.js), stateOf below.
//   A conversation of a Roadmap card agent (t1142, the card field from scan.js) uses the card status and the launch source tab: cardStateOf below.
//   The "abandoned" threshold is staleDays in the plugin's settings bag, 3 days by default; staleDays({ days? }) reads or sets it.
// The "Waiting for me" view (t1116): waiting({ agent, offset, q? }) returns the conversations of all projects in the wait state, without marked ones (t1130: next and stale are excluded);
//   a record has last, the first line of the agent's last answer. mark({ agent, id, done | until: 'YYYY-MM-DD' | clear }) means "done", "postpone until",
//   or clear. The marks are in <ctx.dataDir>\marks.json, and the agents' journals are not touched. A mark remembers the conversation's updatedAt: if the journal is appended, the mark no longer applies.
// "Hand over to another agent" (t1475, handoff.js): handoffOf({ sid, kind?, runs?, claudeSessionId?, codexSessionId? }) returns { agent, id, guessed }, the tab's conversation;
//   handoffInfo({ agent, id }) returns { title, text, live, targets, to, cwd, excerpt }, a draft of the first message and agents with models;
//   handoff({ agent, id, to, model, text }) writes the excerpt to <working folder>\.kermach\handoff\ and opens a new tab of agent to with the first message text. The previous conversation is not touched.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Worker } = require('worker_threads');
/** t1811: the error text in the program language; without the main process it is Russian. */
const tr = (/** @type {string} */ k, /** @type {string} */ ru, /** @type {any} */ v) => { try { return require('../../dist/main/i18n').t(k, ru, v); } catch { return ru.replace(/\{(\w+)\}/g, (m, n) => (v && n in v ? String(v[n]) : m)); } };
const live = require('./live');
const handoff = require('./handoff');
/** A program variable: KERMACH_<name>, and if absent, TERMINALUS_<name> from before t1307 (platform.envOf). @param {string} n */
const ENV = (n) => require('../../daemon/platform').envOf(process.env, n);

/** A conversation number is a uuid. */
const ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The agents whose conversations "History" reads. */
const AGENTS = ['claude', 'codex', 'agy', 'grok'];
/** The answer to an invalid { agent, id }. */
const BAD_KEY = 'неверный разговор: нужны agent (claude | codex | agy | grok) и номер';
/** The deadline for the thread's answer to a request. */
const CALL_MS = 30000;
/** How long to keep the "what is running now" answer: the window asks for the list often. */
const LIVE_MS = 2000;
/** The default "abandoned" threshold: days without activity (t1115). */
const STALE_DAYS = 3;

/**
 * The conversation state as the user will see it (t1115): 'live' is "running now", 'wait' is "waiting for you", 'next' is "can continue", 'stale' is "abandoned";
 * null means the journal has not been read yet. The why of "waiting for you": 'question' is a question at the end of the answer, 'options' is choices, 'plan' is a plan for approval,
 * 'permission' means the tab waits for an answer (a permission or a question; they cannot be told apart by the journal, since a tool call is written before the "allow?" question).
 * A running conversation is "waiting for you" if the agent is not working and asked last, or if the Kermach tab is in the "waiting" state.
 * @param {{ turn?: string | null, turnWhy?: string | null, updatedAt?: string }} it
 * @param {any} l the live.liveOf mark or null @param {number} days the "abandoned" threshold @param {number} now
 * @returns {{ state: string | null, why: string | null }}
 */
function stateOf(it, l, days, now) {
  if (l) {
    if (l.where === 'tab' && l.state === 'waiting') return { state: 'wait', why: it.turn === 'ask' ? it.turnWhy || 'question' : 'permission' };
    const busy = l.where === 'tab' ? l.state === 'working' : l.status === 'busy';
    if (!busy && it.turn === 'ask') return { state: 'wait', why: it.turnWhy || 'question' };
    return { state: 'live', why: null };
  }
  if (!it.turn) return { state: null, why: null };
  const t = Date.parse(it.updatedAt || '');
  if (t && now - t > days * 86400000) return { state: 'stale', why: null };
  if (it.turn === 'ask') return { state: 'wait', why: it.turnWhy || 'question' };
  return { state: 'next', why: null };
}

/**
 * A conversation of a Roadmap card agent (t1142): its question is addressed to the orchestrator, not to the user. It stays "waiting for you" only if
 * the card is now "awaiting an answer" and nobody could receive the notice (t1126), meaning the last launch has no live source tab.
 * If the card is "done" or "canceled", or a newer conversation of the same card exists, the result is 'gone' (not in "Waiting for me"); if the card is not closed, it is "can continue".
 * It changes only 'wait': running, abandoned and the rest are as in stateOf.
 * @param {{ state: string | null, why: string | null }} st from stateOf @param {string} status the card status from its file
 * @param {boolean} newer a newer conversation of the same card exists @param {boolean} source the launch source tab is alive
 * @returns {{ state: string | null, why: string | null }}
 */
function cardStateOf(st, status, newer, source) {
  if (st.state !== 'wait') return st;
  if (newer || status === 'готово' || status === 'отменено') return { state: 'gone', why: null };
  if (status === 'ждёт ответа' && !source) return st;
  return { state: 'next', why: null };
}
/** The card status from its file header: the path maps to { t: mtimeMs, status } (t1142), shared by windows. @type {Map<string, { t: number, status: string }>} */
const cardFiles = new Map();
/**
 * The status of card tN of project root, or null if there is no file. Asynchronous (t1670, d600): a synchronous stat for every "waiting" record with a card
 * held the main process ~0.04 ms per record, and dress runs over the whole "Waiting for me" list too. @param {string} root @param {string} card @returns {Promise<string | null>}
 */
async function cardStatus(root, card) {
  const file = path.join(root, '.kermach', 'roadmap', `${card}.md`);
  let t;
  try { t = (await fs.promises.stat(file)).mtimeMs; } catch { cardFiles.delete(file); return null; }
  const c = cardFiles.get(file);
  if (c && c.t === t) return c.status;
  let status = '';
  try {
    const head = (await fs.promises.readFile(file, 'utf8')).split(/\r?\n---/)[0];
    const m = /^status:[ \t]*(.*)$/m.exec(head);
    status = m ? m[1].trim() : '';
  } catch { return null; }
  // t1888: a board-language word (awaiting answer, wartet auf Antwort) becomes the Russian word by parsing the card in board.js; if the card did not parse, the word stays as it is.
  if (status) try { const c = require('../roadmap/board').oneCard(root, card); if (c && c.status) status = c.status; } catch { /* the word as it is */ }
  cardFiles.set(file, { t, status });
  return status;
}

/** The journal folders; agy is ~/.gemini/antigravity-cli (t1122), grok is ~/.grok (t1118); in KERMACH_HISTORY_ROOTS the keys are agy and grok.
 *  @returns {{ claude: string, codex: string, agy: string, grok: string }} */
function rootsOf() {
  const env = ENV('HISTORY_ROOTS');
  /** @type {Record<string, string>} */
  const set = {};
  if (env) for (const part of env.split(';')) { const i = part.indexOf('='); if (i > 0) set[part.slice(0, i).trim()] = part.slice(i + 1).trim(); }
  return {
    claude: set.claude || process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'),
    codex: set.codex || process.env.CODEX_HOME || path.join(os.homedir(), '.codex'),
    // If the roots are given explicitly (probes, t1122) without agy, Antigravity is not read: otherwise a probe would index the real agy conversations
    agy: env ? set.agy || '' : path.join(os.homedir(), '.gemini', 'antigravity-cli'),
    // The same for Grok (t1118): in probes without the grok key the real conversations are not read
    grok: env ? set.grok || '' : path.join(os.homedir(), '.grok'),
  };
}

/**
 * The conversation tab was muted by the Roadmap (t2125): the card's question is now only with the main session, so the badge and the "Projects" window do not count it.
 * The "Waiting for me" list shows it as it is. @param {any} it the record after dress
 */
function hushedLive(it) {
  const l = it && it.live;
  if (!l || l.where !== 'tab' || !l.sid) return false;
  try { return require('../../dist/main/sound').isHushed(String(l.sid)); } catch { return false; }
}

/** The state order in "Waiting for me" (t1116): first those awaiting an answer, then those that can continue, with abandoned ones last. */
const WAIT_ORDER = { wait: 0, next: 1, stale: 2 };
/** A "Waiting for me" page. */
const WAIT_PAGE = 200;

/** The "Waiting for me" marks, shared by windows of all projects: a file maps to { 'agent:number': { seen, until? } }. @type {{ file: string, m: Record<string, any> } | null} */
let marks = null;
/** @param {any} ctx */
function marksOf(ctx) {
  const file = path.join(ctx.dataDir, 'marks.json');
  if (marks && marks.file === file) return marks.m;
  /** @type {Record<string, any>} */
  let m = {};
  try { const j = JSON.parse(fs.readFileSync(file, 'utf8')); if (j && typeof j === 'object' && !Array.isArray(j)) m = j; } catch { /* no file or corrupted, so no marks */ }
  marks = { file, m };
  return m;
}
/** Write the marks: a temporary file and a rename, so an interrupted write does not spoil the old one. @param {any} ctx */
function saveMarks(ctx) {
  if (!marks) return;
  const tmp = `${marks.file}.tmp`;
  try { fs.writeFileSync(tmp, JSON.stringify(marks.m, null, 1)); fs.renameSync(tmp, marks.file); } catch (e) { ctx.log(`отметки «Ждут меня» не записаны: ${why(e)}`); }
}
/**
 * The names of tabs renamed by hand (t1506): a conversation number (lower case) maps to a name. The source is the tab files of all projects
 * (<data>\tabs\*.json: titleManual '1' and claudeSessionId / codexSessionId / resumeId from extra). When a tab is closed, the entry leaves the file,
 * but the name stays in the plugin's tab-names.json: "History" shows it for a closed conversation too. If renamed again, the new name replaces the old.
 * @type {{ file: string, m: Record<string, string>, at: string } | null}
 */
let names = null;
/** @param {any} ctx @returns {Record<string, string>} */
function tabNamesOf(ctx) {
  const file = path.join(ctx.dataDir, 'tab-names.json');
  if (!names || names.file !== file) {
    /** @type {Record<string, string>} */
    let m = {};
    try { const j = JSON.parse(fs.readFileSync(file, 'utf8')); if (j && typeof j === 'object' && !Array.isArray(j)) m = j; } catch { /* no file, so empty */ }
    names = { file, m, at: '' };
  }
  const dir = path.join(ctx.dataDir, '..', '..', 'tabs');
  /** @type {string[]} */
  let list = [];
  try { list = fs.readdirSync(dir).filter((f) => f.endsWith('.json')); } catch { return names.m; }
  // The folder fingerprint: file names and times. If it did not change, the files are not re-read.
  const stamp = list.map((f) => { try { return `${f}:${fs.statSync(path.join(dir, f)).mtimeMs}`; } catch { return f; } }).join('|');
  if (stamp === names.at) return names.m;
  names.at = stamp;
  let changed = false;
  for (const f of list) {
    /** @type {any} */
    let j = null;
    try { j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch { continue; }
    for (const t of (j && Array.isArray(j.tabs) ? j.tabs : [])) {
      if (!t || t.titleManual !== '1' || typeof t.title !== 'string' || !t.title.trim()) continue;
      let id = t.claudeSessionId || t.codexSessionId || '';
      if (!id && t.extra) {
        try {
          const args = (JSON.parse(t.extra).args || []).map(String);
          const i = args.findIndex((/** @type {string} */ a) => a === '--resume' || a === '--conversation');
          if (i >= 0) id = args[i + 1] || '';
        } catch { /* no number */ }
      }
      if (typeof id !== 'string' || !id) continue;
      const k = id.toLowerCase();
      const v = t.title.trim();
      if (names.m[k] !== v) { names.m[k] = v; changed = true; }
    }
  }
  if (changed) {
    const tmp = `${file}.tmp`;
    try { fs.writeFileSync(tmp, JSON.stringify(names.m, null, 1)); fs.renameSync(tmp, file); } catch (e) { ctx.log(`имена вкладок не записаны: ${why(e)}`); }
  }
  return names.m;
}

/** The local date YYYY-MM-DD. @param {number} t */
const dayOf = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
/** A mark hides a conversation: the journal was not appended after it, and it is either "done" or the "postpone" date has not come. @param {any} mk @param {any} it @param {string} today */
const hides = (mk, it, today) => !!mk && String(it.updatedAt || '') <= String(mk.seen || '') && (!mk.until || mk.until > today);

/** An error as a string. @param {unknown} e */
const why = (e) => String((e && /** @type {any} */ (e).message) || e);

/**
 * The index thread, shared by the windows of all projects.
 * @typedef {{ w: Worker, roots: { claude: string, codex: string, agy: string, grok: string }, seq: number, wait: Map<number, { ok: (v: any) => void, timer: NodeJS.Timeout }>, exited: Promise<unknown> }} Engine
 */
/** @type {Engine | null} */
let engine = null;
/** The last started thread: a new one waits for its exit. Otherwise a window that is closed and at once reopened puts a second thread on the same database,
 *  which cannot open it (database is locked) and builds the index from zero (spikes\t769-main\halt-result.txt). @type {Engine | null} */
let last = null;
/** The index version number: it grows on each "changed" of the thread; the main part uses it to know the remembered list is stale (t1131). */
let listGen = 0;
/** The list of all projects (without marks) until the next "changed" or "Refresh": one for all windows, with an empty scopePath (t1131). @type {{ agent: string, gen: number, p: Promise<any> } | null} */
let allMemo = null;
/** The instances (project windows): the ctx of each. @type {Set<any>} */
const users = new Set();
/** The unsubscribe from the hush mark change (t2125), one for all windows. @type {(() => void) | null} */
let hushOff = null;

/** The thread: the existing one, or a new one if there is none. @param {any} ctx @returns {Engine} */
function engineOf(ctx) {
  if (engine) return engine;
  const roots = rootsOf();
  const w = new Worker(path.join(__dirname, 'scan.js'), { workerData: { history: { roots, db: path.join(ctx.dataDir, 'index.sqlite') } } });
  /** @type {Engine} */
  const e = { w, roots, seq: 0, wait: new Map(), exited: new Promise((r) => w.once('exit', r)) };
  engine = e;
  last = e;
  const log = (/** @type {string} */ m) => { const u = users.values().next().value || ctx; u.log(m); };
  log(`поток индекса запущен: Claude ${roots.claude}, Codex ${roots.codex}, Antigravity ${roots.agy}, Grok ${roots.grok}, база ${path.join(ctx.dataDir, 'index.sqlite')}`);
  w.on('message', (m) => {
    if (!m) return;
    if (m.log) log(m.log);
    else if (m.event) { if (m.event === 'changed') listGen++; for (const u of users) u.send(m.event, m.payload); }
    else if (typeof m.req === 'number') {
      const c = e.wait.get(m.req);
      if (!c) return;
      e.wait.delete(m.req);
      clearTimeout(c.timer);
      c.ok(m.error ? { error: m.error } : m.result);
    }
  });
  const gone = (/** @type {string} */ text) => {
    if (engine === e) engine = null;
    for (const c of e.wait.values()) { clearTimeout(c.timer); c.ok({ error: text }); }
    e.wait.clear();
  };
  w.on('error', (err) => { log(`поток индекса упал: ${err instanceof Error ? err.stack : err}`); gone(`поток индекса упал: ${why(err)}`); });
  w.on('exit', (code) => gone(`поток индекса вышел (код ${code})`));
  return e;
}

/** A request to the thread. @param {any} ctx @param {string} cmd @param {any} [args] @returns {Promise<any>} */
async function call(ctx, cmd, args) {
  if (!engine && last) await last.exited;
  const e = engineOf(ctx);
  const req = ++e.seq;
  return new Promise((ok) => {
    const timer = setTimeout(() => { e.wait.delete(req); ok({ error: `поток индекса не ответил за ${CALL_MS / 1000} с (${cmd})` }); }, CALL_MS);
    e.wait.set(req, { ok, timer });
    e.w.postMessage({ req, cmd, args });
  });
}

/** Stop the thread: ask it to close the database, and if it did not exit within 3 s, terminate. */
function halt() {
  const e = engine;
  if (!e) return;
  engine = null;
  const kill = setTimeout(() => { e.w.terminate().catch(() => {}); }, 3000);
  e.w.on('message', (m) => { if (m && m.stopped) { clearTimeout(kill); e.w.terminate().catch(() => {}); } });
  e.w.postMessage({ stop: true });
}

/** The path file is inside the folder root after resolving links. @param {string} file @param {string} root */
function insideReal(file, root) {
  try {
    const f = fs.realpathSync(file).toLowerCase();
    const r = fs.realpathSync(root).toLowerCase();
    return f.startsWith(r + path.sep);
  } catch { return false; }
}

/** The project number by a conversation's working folder: the deepest project that contains it (list is sorted by descending path length).
 *  With no disk access; identical folders are counted once (t1468). @param {{ id: string, root: string }[]} list @returns {(cwd: string) => string | null} */
function projectOwner(list) {
  /** @type {Map<string, string | null>} */
  const seen = new Map();
  return (cwd) => {
    if (!cwd) return null;
    const had = seen.get(cwd);
    if (had !== undefined) return had;
    const c = path.resolve(cwd).toLowerCase();
    let id = null;
    for (const p of list) if (c === p.root || c.startsWith(p.root + path.sep)) { id = p.id; break; }
    seen.set(cwd, id);
    return id;
  };
}

/** @param {any} ctx */
module.exports = (ctx) => {
  users.add(ctx);
  // The "question is with the main session" mark changed (t2125), so recompute the badge: windows ask waitCount on changed.
  if (!hushOff) try { hushOff = require('../../dist/main/sound').onHush(() => { for (const u of users) u.send('changed', null); }); } catch { /* without sound, no subscription */ }
  let liveAt = 0;
  /** @type {{ tabs: Map<string, any>, outside: Map<string, any> }} */
  let liveNow = { tabs: new Map(), outside: new Map() };
  /** Projects from the "Projects" list: a path maps to a number; the file is re-read when it changes. */
  let projAt = -1;
  /** @type {{ id: string, path: string, root: string }[]} */
  let projs = [];
  /** The first line of the agent's last answer: "agent:number" maps to { u: updatedAt, text } (t1116). @type {Map<string, { u: string, text: string }>} */
  const lastCache = new Map();

  async function running() {
    if (Date.now() - liveAt < LIVE_MS) return liveNow;
    const r = await ctx.terminals().catch(() => null);
    const roots = rootsOf();
    // t1066: PowerShell runs asynchronously, and claudeRunning and grokRunning (t1118) read the cache
    await live.refreshStartTimes([...live.claudePids(roots.claude), ...live.grokPids(roots.grok)]);
    liveNow = { tabs: live.tabsRunning(r), outside: new Map([...live.claudeRunning(roots.claude), ...live.codexRunning(roots.codex), ...live.agyRunning(roots.agy),
      ...live.grokRunning(roots.grok)]) };
    liveAt = Date.now();
    return liveNow;
  }

  function projects() {
    const file = path.join(ctx.dataDir, '..', '..', 'projects.json');
    try {
      const t = fs.statSync(file).mtimeMs;
      if (t !== projAt) {
        projAt = t;
        const j = JSON.parse(fs.readFileSync(file, 'utf8'));
        projs = (Array.isArray(j.projects) ? j.projects : []).filter((/** @type {any} */ p) => p && p.id && p.path)
          .map((/** @type {any} */ p) => ({ id: String(p.id), path: String(p.path), root: path.resolve(String(p.path)).toLowerCase().replace(/[\\/]+$/, '') }))
          .sort((/** @type {any} */ a, /** @type {any} */ b) => b.path.length - a.path.length);
      }
    } catch { projs = []; }
    return projs;
  }

  /** The "abandoned" threshold from the plugin settings, in days. */
  function staleDays() {
    const v = Number(ctx.settings && ctx.settings.get().staleDays);
    return Number.isFinite(v) && v > 0 ? v : STALE_DAYS;
  }

  /** Complete the thread's records: the project, "running now" and the state (t1115). @param {any} r */
  async function dress(r) {
    if (!r || r.error || !Array.isArray(r.items)) return r;
    const now = await running();
    const days = staleDays();
    const at = Date.now();
    // The project list is read once per pass (t1468): a stat of projects.json for every record slowed input in the main process.
    const projectOf = projectOwner(projects());
    const tabName = tabNamesOf(ctx);
    // A fresh agy tab looks for a lock only in its own window's folder (t1673, d398): the conversation folders come from these records.
    const agyWhere = { root: ctx.project && ctx.project.path, cwdOf: new Map(r.items.filter((/** @type {any} */ i) => i.agent === 'agy' && i.cwd)
      .map((/** @type {any} */ i) => [String(i.id).toLowerCase(), String(i.cwd)])) };
    for (const it of r.items) {
      // If a tab was renamed by hand, its name outranks the title from the journal (t1506).
      const tn = tabName[String(it.id || '').toLowerCase()];
      if (tn) { it.title = tn; it.titleFrom = 'tab'; }
      it.projectId = projectOf(it.cwd);
      it.live = live.liveOf(it, now.tabs, now.outside, agyWhere);
      const st = stateOf(it, it.live, days, at);
      it.state = st.state;
      it.stateWhy = st.why;
    }
    await cardsOf(r.items);
    return r;
  }

  /** The numbers of the project's tabs that are alive now: a project id maps to Set(sid); kept for LIVE_MS, like running(). @type {{ at: number, m: Map<string, Promise<Set<string>>> }} */
  let srcTabs = { at: 0, m: new Map() };
  /** The project's live tabs. If the daemon did not answer, the result is empty: the notice to the source cannot be checked, and the conversation stays "waiting for you". @param {string} projectId */
  function tabsOf(projectId) {
    if (Date.now() - srcTabs.at >= LIVE_MS) srcTabs = { at: Date.now(), m: new Map() };
    let p = srcTabs.m.get(projectId);
    if (!p) {
      // All projects, not only its own: ctx.terminals() gives only this project window's tabs, while "Waiting for me" covers all.
      p = require('../../dist/main/terminals').projectTabs(projectId).then((/** @type {any} */ r) => new Set((r && Array.isArray(r.tabs) ? r.tabs : []).map((/** @type {any} */ t) => String(t.sid))))
        .catch(() => new Set());
      srcTabs.m.set(projectId, p);
    }
    return p;
  }

  /** The card launch source tab (t1126, the from field of the Roadmap launch record) is alive. @param {string} root @param {string} projectId @param {string} card */
  async function sourceAlive(root, projectId, card) {
    let from = '';
    try {
      const runs = require('../../dist/main/settings').get().pluginSettings.roadmap.runs;
      const key = process.platform === 'win32' ? path.resolve(root).toLowerCase() : path.resolve(root);
      const run = runs && runs[key] && runs[key][card];
      from = run && typeof run.from === 'string' ? run.from : '';
    } catch { /* there is no Roadmap or no launches, so no source */ }
    return !!from && (await tabsOf(projectId)).has(from);
  }

  /** Conversations of card agents (t1142): the state follows the card, via cardStateOf. If the card file is missing, the conversation is treated as an ordinary one. @param {any[]} items */
  async function cardsOf(items) {
    const roots = new Map(projects().map((p) => [p.id, p.path]));
    /** The newest conversation of a card: "project card" maps to createdAt. @type {Map<string, string>} */
    const newest = new Map();
    // A newer conversation is looked up among all the thread's records: a "This project" request carries only its own project, and card conversations are in it too.
    for (const it of items) {
      if (!it.card || !it.projectId) continue;
      const k = `${it.projectId} ${it.card}`;
      const at = String(it.createdAt || '');
      if (!newest.has(k) || at > String(newest.get(k))) newest.set(k, at);
    }
    // The statuses are read once per "project card" pair and all at once (t1670, d600): stat is asynchronous, and the main process does not wait for the disk.
    /** @type {Map<string, Promise<string | null>>} */
    const statusOf = new Map();
    for (const it of items) {
      if (!it.card || !it.projectId || it.state !== 'wait') continue;
      const root = roots.get(it.projectId);
      const k = `${it.projectId} ${it.card}`;
      if (root && !statusOf.has(k)) statusOf.set(k, cardStatus(root, it.card));
    }
    await Promise.all(statusOf.values());
    for (const it of items) {
      if (!it.card || !it.projectId || it.state !== 'wait') continue;
      const root = roots.get(it.projectId);
      const status = root ? await (statusOf.get(`${it.projectId} ${it.card}`) || null) : null;
      if (status === null) continue;
      const newer = String(it.createdAt || '') < String(newest.get(`${it.projectId} ${it.card}`));
      const source = status === 'ждёт ответа' && !newer ? await sourceAlive(String(root), it.projectId, it.card) : false;
      const st = cardStateOf({ state: it.state, why: it.stateWhy }, status, newer, source);
      it.state = st.state;
      it.stateWhy = st.why;
    }
  }

  /** An { agent, id } argument becomes a thread key or an error. @param {any} a */
  function keyOf(a) {
    const agent = a && a.agent;
    const id = a && typeof a.id === 'string' ? a.id.toLowerCase() : '';
    if (!AGENTS.includes(agent) || !ID_RE.test(id)) return null;
    return { agent, id, key: `${agent}:${id}` };
  }

  /** A conversation record from the database and its "running" mark. @param {any} a */
  async function one(a) {
    const k = keyOf(a);
    if (!k) return { error: BAD_KEY };
    const row = await call(ctx, 'get', { key: k.key });
    if (!row || row.error) return { error: row && row.error ? row.error : 'разговор не найден' };
    const now = await running();
    return { k, row, live: live.liveOf({ agent: k.agent, id: k.id }, now.tabs, now.outside) };
  }

  /** The first line of the agent's last answer, from the journal tail (the thread's details), cached until the journal is next edited (t1116). @param {any} it */
  async function lastOf(it) {
    const key = `${it.agent}:${it.id}`;
    const c = lastCache.get(key);
    if (c && c.u === it.updatedAt) return c.text;
    const d = await call(ctx, 'details', { key });
    const turns = d && Array.isArray(d.turns) ? d.turns : [];
    const t = [...turns].reverse().find((x) => x && x.role === 'assistant');
    const text = t ? (String(t.text).split(/\r?\n/).find((l) => l.trim()) || '').trim().slice(0, 200) : '';
    if (!d || !d.error) lastCache.set(key, { u: it.updatedAt, text });
    return text;
  }

  /** All conversations of all projects, without marks; a thread error is { error }. @param {string} agent @returns {Promise<any>} */
  async function allOf(agent) {
    const r = await call(ctx, 'listAll', { scopePath: '', agent: agent || undefined });
    if (!r || r.error || !Array.isArray(r.items)) return r || { error: '—' };
    return r.items;
  }
  /** The "running" marks are stale (fresh, t825): recompute. */
  const stale = () => { liveAt = 0; };

  /** The conversations of the "Waiting for me" view in its order, without marked ones (t1116); a thread error is { error }. @param {any} a */
  async function waitAll(a) {
    // One pass over all projects until "changed": the "This project" list (pin, t1130) and the badge (waitCount) ask for it one after another (t1131).
    // The "running" marks and the state are recomputed on every call (dress), and the list itself only after "changed": otherwise every window redraw is a needless request.
    // An empty agent and 'all' are understood the same by the thread (scan.js list): the badge and the list share one key.
    const agent = a.agent && a.agent !== 'all' ? String(a.agent) : '';
    if (!allMemo || allMemo.agent !== agent || allMemo.gen !== listGen) allMemo = { agent, gen: listGen, p: allOf(agent) };
    const memo = allMemo;
    const raw = await memo.p;
    if (!Array.isArray(raw)) { if (allMemo === memo) allMemo = null; return raw; }
    /** @type {any[]} */
    const all = (await dress({ items: raw.map((it) => ({ ...it, pin: undefined, last: undefined })) })).items;
    const m = marksOf(ctx);
    const today = dayOf(Date.now());
    const words = String(a.q || '').toLowerCase().split(/\s+/).filter(Boolean);
    return all.filter((it) => it.state === 'wait' && !hides(m[`${it.agent}:${it.id}`], it, today)
      && words.every((w) => [it.title, it.cwd, it.id].join(' ').toLowerCase().includes(w)))
      .sort((x, y) => String(y.updatedAt).localeCompare(String(x.updatedAt)));
  }

  /** The journal is inside this agent's roots. @param {any} row */
  function rootOf(row) {
    const roots = rootsOf();
    return row.agent === 'claude' ? path.join(roots.claude, 'projects') : row.agent === 'agy' ? path.join(roots.agy, 'brain')
      : row.agent === 'grok' ? path.join(roots.grok, 'sessions') : path.join(roots.codex, 'sessions');
  }

  // ---- "Hand over to another agent" (t1475) ----
  const T = require('../../dist/main/i18n').t;
  /** The working folder of the new tab: the conversation folder if it exists and is inside the window's project; otherwise the project folder. @param {string} cwd */
  function workdir(cwd) {
    const root = ctx.project.path;
    if (!cwd) return root;
    const c = path.resolve(cwd).toLowerCase();
    const r = path.resolve(root).toLowerCase().replace(/[\\/]+$/, '');
    let dir = false;
    try { dir = fs.statSync(cwd).isDirectory(); } catch { /* no folder */ }
    return dir && (c === r || c.startsWith(r + path.sep)) ? cwd : root;
  }

  /** The agents that can receive the handoff: found and enabled (ctx.agents), with the Roadmap models (roadmap\agents.js MODELS), as for "Several agents". */
  async function targets() {
    const tune = require('../roadmap/agents');
    /** @type {any[]} */
    const known = await ctx.agents();
    return known.map((e) => {
      const canModel = e.prompt !== false && Object.hasOwn(tune.TUNE, e.id);
      return { id: e.id, title: e.id === 'claude' ? 'Claude Code' : e.title, prompt: e.prompt !== false, canModel,
        models: canModel && Object.hasOwn(tune.MODELS, e.id) ? /** @type {any} */ (tune.MODELS)[e.id] : [] };
    });
  }

  /** A tab's conversation: the number from the tab data, a process outside Kermach with its pid, or a conversation started in its folder after it opened (handoff.guessOf). @param {any} a */
  async function handoffOf(a) {
    const sid = String(a.sid || '');
    const r = await ctx.terminals().catch(() => null);
    /** @type {any[]} */
    const all = r && Array.isArray(r.tabs) ? r.tabs : [];
    // The tab exited (Codex ran out of limit, the agent closed), so the daemon does not have it: the kind and number come from the window.
    const tab = all.find((t) => String(t.sid) === sid) || { sid, kind: String(a.kind || ''), runs: String(a.runs || ''), claudeSessionId: a.claudeSessionId, codexSessionId: a.codexSessionId };
    const agent = handoff.OF_KIND[String(tab.runs || '') || String(tab.kind || '')];
    if (!agent) return { error: T('history.handoffNotAgent', 'This tab has no conversation that “History” reads: you can hand off a Claude Code, Codex, Grok or Antigravity conversation') };
    const own = (/** @type {any} */ t) => String((t && (t.claudeSessionId || t.codexSessionId || t.resumeId)) || '').toLowerCase();
    let id = own(tab);
    if (id) return { agent, id, guessed: false };
    const now = await running();
    if (Number(tab.pid) > 0) for (const [k, v] of now.outside) if (v && v.pid === Number(tab.pid)) return { agent, id: k, guessed: false };
    const list = await call(ctx, 'listAll', { scopePath: ctx.project.path, agent });
    /** @type {any[]} */
    const items = list && Array.isArray(list.items) ? list.items : [];
    const taken = new Set(all.filter((t) => String(t.sid) !== sid).map(own).filter(Boolean));
    const opened = Number(tab.createdAt) || Date.parse(String(tab.createdAt || '')) || 0;
    const g = opened ? handoff.guessOf(items, opened, taken) : items.find((it) => !taken.has(String(it.id).toLowerCase())) || null;
    if (!g) return { error: T('history.handoffNoTalk', 'This tab’s conversation is not found in “History”. Wait until the agent replies at least once, or pick the conversation in “History”') };
    id = String(g.id).toLowerCase();
    return { agent, id, guessed: true };
  }

  /** A conversation excerpt from the index thread. @param {{ key: string }} k */
  const excerptOf = (k) => call(ctx, 'excerpt', { key: k.key, n: handoff.TURNS, max: handoff.TURN_MAX });

  /** The "Hand over to another agent..." window: a draft of the first message, agents with models, and whether the previous agent is running. @param {any} a */
  async function handoffInfo(a) {
    stale();
    const o = await one(a);
    if ('error' in o) return o;
    const x = await excerptOf(o.k);
    if (!x || x.error) return { error: (x && x.error) || 'нет выжимки' };
    const list = await targets();
    const from = handoff.catalogOf(o.k.agent);
    const to = (list.find((t) => t.id !== from && (t.id === 'claude' || t.id === 'codex')) || list.find((t) => t.id !== from) || { id: '' }).id;
    const cwd = workdir(x.cwd);
    return { agent: o.k.agent, id: o.k.id, from, fromName: handoff.nameOf(o.k.agent), title: x.title || '', updatedAt: x.updatedAt, text: handoff.draft(x), live: o.live,
      targets: list, to, cwd, excerpt: handoff.relOf(o.k.agent, o.k.id), file: x.file };
  }

  /** "Hand over": the excerpt file and a new tab of agent to with the first message. The previous conversation and its tab are not touched. @param {any} a */
  async function handoffRun(a) {
    const o = await one(a);
    if ('error' in o) return o;
    const to = String(a.to || '');
    const list = await targets();
    const entry = list.find((t) => t.id === to);
    if (!entry) return { error: T('history.handoffBadTarget', 'Agent {id} is missing or turned off', { id: to }) };
    const x = await excerptOf(o.k);
    if (!x || x.error) return { error: (x && x.error) || 'нет выжимки' };
    const text = String(a.text || '').trim() || handoff.draft(x);
    const cwd = workdir(x.cwd);
    /** @type {string} */
    let file;
    try { file = handoff.writeExcerpt(cwd, x, to, Date.now()); } catch (e) { return { error: T('history.handoffNoFile', 'Summary not saved: {why}', { why: why(e) }) }; }
    const tune = require('../roadmap/agents');
    const terminals = require('../../dist/main/terminals');
    const p = require('../../dist/main/plugin-bridge').projectNow(ctx.project);
    const model = entry.canModel ? String(a.model || '').trim() : '';
    if (model && !entry.models.includes(model)) return { error: T('history.handoffBadModel', '{agent} has no model {model}', { model, agent: entry.title }) };
    /** @type {any} */
    let r;
    let how = 'arg';
    if (!entry.prompt) {
      // The agent takes the task only as typed input into the tab: the core openAgentTask path (the project folder, no model).
      r = await terminals.openAgentTask(p, to, text);
      how = 'typed';
    } else {
      const kind = tune.kindOf(to);
      const base = { kind, args: tune.launchArgs(to, model, '').args, cwd, ...(kind === 'claude' ? { followBypass: true } : {}) };
      // A long text, a text starting with "-" (the core would take it for a flag) or a .cmd wrapper without multi-line arguments goes as a file, with a reference as the first message.
      r = text.length > 16000 || text.startsWith('-') ? null : await ctx.openTab({ ...base, prompt: text });
      if (!r || r.code === 'cmd-unsafe') {
        how = 'file';
        let first;
        try { first = handoff.writePrompt(cwd, o.k.agent, o.k.id, text); } catch (e) { return { error: T('history.handoffNoFile', 'Summary not saved: {why}', { why: why(e) }) }; }
        r = await ctx.openTab({ ...base, prompt: first });
      }
    }
    if (!r || r.error) return { error: (r && r.error) || 'нет ответа' };
    ctx.log(`передан разговор ${o.k.agent} ${o.k.id} → ${to}${model ? ` (${model})` : ''}: вкладка ${r.session && r.session.sid}, папка ${cwd}, выжимка ${file}, первое сообщение — ${how}`);
    stale();
    return { ok: true, sid: r.session && r.session.sid, cwd, excerpt: file, how };
  }

  /** @type {Record<string, (a: any) => any>} */
  const cmds = {
    status: () => call(ctx, 'status'),
    refresh: () => { stale(); allMemo = null; return call(ctx, 'refresh'); },
    // fresh means the window sees that a tab closed or claude exited: the remembered marks are stale (t825). The main part itself does not learn about a close:
    // ctx.onState does not deliver an exit or a tab close (terminals.js sends exit only to windows).
    list: async (a) => {
      if (a.fresh) stale();
      const r = await dress(await call(ctx, 'list', { scopePath: a.scope === 'all' ? '' : ctx.project.path, agent: a.agent, offset: a.offset }));
      if (a.scope === 'all' || !r || r.error || !Array.isArray(r.items)) return r;
      // "This project" (t1130): this project's "waiting for you" go first, with the pin mark, and are not on later pages. next is the thread offset for "Show more".
      const w = await waitAll({ agent: a.agent });
      if (!Array.isArray(w)) return r;
      const pins = w.filter((it) => it.projectId === ctx.project.id);
      const keys = new Set(pins.map((it) => `${it.agent}:${it.id}`));
      const rest = r.items.filter((it) => !keys.has(`${it.agent}:${it.id}`));
      const off = Math.max(0, Number(a.offset) || 0);
      for (const it of pins) it.pin = true;
      return { ...r, items: off ? rest : pins.concat(rest), next: off + r.items.length };
    },
    search: async (a) => { if (a.fresh) stale(); return dress(await call(ctx, 'search', { q: String(a.q || '').slice(0, 300), scopePath: a.scope === 'all' ? '' : ctx.project.path, agent: a.agent, offset: a.offset, names: tabNamesOf(ctx) })); },
    async details(a) {
      const k = keyOf(a);
      if (!k) return { error: BAD_KEY };
      return call(ctx, 'details', { key: k.key });
    },
    handoffOf: (a) => handoffOf(a),
    handoffInfo: (a) => handoffInfo(a),
    handoff: (a) => handoffRun(a),
    async trash(a) {
      const o = await one(a);
      if ('error' in o) return o;
      if (o.live) return { error: tr('history.err1', 'a running conversation cannot be deleted') };
      // agy (t1122): the journal is only part of the conversation, and the summary and step database stay with agy; "History" only reads its files.
      if (o.k.agent === 'agy') return { error: tr('history.err2', 'an Antigravity conversation cannot go to the Recycle Bin: “History” only reads its files') };
      // Grok (t1118): the journal is one file of about ten in the conversation folder, and the project's prompt_history.jsonl refers to the number; "History" only reads Grok files.
      if (o.k.agent === 'grok') return { error: tr('history.err3', 'a Grok conversation cannot go to the Recycle Bin: “History” only reads its files') };
      const root = rootOf(o.row);
      if (!insideReal(o.row.file, root)) return { error: tr('history.err4', 'the log is outside the log folder {root} — not deleting', { root }) };
      const { shell } = require('electron');
      const items = [o.row.file];
      const own = path.join(path.dirname(o.row.file), o.k.id);
      if (o.k.agent === 'claude' && fs.existsSync(own) && insideReal(own, root)) items.push(own);
      for (const it of items) {
        try { await shell.trashItem(it); } catch (e) { ctx.log(`в Корзину не ушёл ${it}: ${why(e)}`); return { error: tr('history.err5', 'did not go to the Recycle Bin: {v0}', { v0: why(e) }) }; }
      }
      ctx.log(`в Корзину: разговор ${o.k.agent} ${o.k.id} (${items.length === 2 ? 'журнал и папка' : 'журнал'})`);
      await call(ctx, 'forget', { key: o.k.key });
      return { ok: true };
    },
    clearIndex: async () => { const r = await call(ctx, 'clear'); ctx.log('индекс поиска очищен — строю заново'); return r; },
    async reveal(a) {
      const o = await one(a);
      if ('error' in o) return o;
      if (!insideReal(o.row.file, rootOf(o.row))) return { error: tr('history.err6', 'the log is outside the log folder') };
      require('electron').shell.showItemInFolder(o.row.file);
      return { ok: true };
    },
    async openCwd(a) {
      const o = await one(a);
      if ('error' in o) return o;
      const cwd = o.row.cwd;
      // Only a folder: shell.openPath would launch a path to an .exe, .cmd or .lnk taken from a journal (t793).
      let dir = false;
      try { dir = !!cwd && fs.statSync(cwd).isDirectory(); } catch { /* missing or no access, treated as "no folder" */ }
      if (!dir) return { error: tr('history.err7', 'folder missing: {v0}', { v0: cwd || '(не записана)' }) };
      const err = await require('electron').shell.openPath(cwd);
      return err ? { error: err } : { ok: true };
    },
    stats: () => call(ctx, 'stats'),
    async waiting(a) {
      if (a.fresh) stale();
      // The window's agent filter (t1149): the per-agent numbers come from the view without selection by agent, the same pass as the badge.
      const every = await waitAll({ ...a, agent: '' });
      if (!Array.isArray(every)) return every;
      /** @type {Record<string, number>} */
      const agents = {};
      for (const it of every) agents[it.agent] = (agents[it.agent] || 0) + 1;
      const out = a.agent && a.agent !== 'all' ? every.filter((it) => it.agent === a.agent) : every;
      const o = Math.max(0, Number(a.offset) || 0);
      const items = out.slice(o, o + WAIT_PAGE);
      await Promise.all(items.map(async (it) => { it.last = await lastOf(it); }));
      return { items, total: out.length, offset: o, more: out.length > o + WAIT_PAGE, agents };
    },
    // The badge on the "History" row (t1117): how many of this project's conversations "Waiting for me" shows as "waiting for you"; postponed and done ones do not count.
    async waitCount(a) {
      if (a.fresh) stale();
      const out = await waitAll({});
      if (!Array.isArray(out)) return out;
      return { n: out.filter((it) => it.state === 'wait' && it.projectId === ctx.project.id && !hushedLive(it)).length };
    },
    // The badges of the "Projects" window (t1127, history\app.js): the same selection over all projects at once, a project number maps to a count, and zero is not written.
    async waitCounts(a) {
      if (a.fresh) stale();
      const out = await waitAll({});
      if (!Array.isArray(out)) return out;
      /** @type {Record<string, number>} */
      const counts = {};
      for (const it of out) if (it.state === 'wait' && it.projectId && !hushedLive(it)) counts[it.projectId] = (counts[it.projectId] || 0) + 1;
      return { counts };
    },
    mark(a) {
      const k = keyOf(a);
      if (!k) return { error: BAD_KEY };
      const m = marksOf(ctx);
      if (a.clear) delete m[k.key];
      else {
        const seen = String(a.seen || '');
        if (!seen) return { error: 'нет seen — время разговора, которое видел человек' };
        if (a.done) m[k.key] = { seen };
        else if (typeof a.until === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(a.until) && a.until > dayOf(Date.now())) m[k.key] = { seen, until: a.until };
        else return { error: tr('history.err8', 'you can postpone only to a date after today (YYYY-MM-DD)') };
      }
      saveMarks(ctx);
      for (const u of users) u.send('changed', null);
      return { ok: true };
    },
    staleDays(a) {
      if (a.days !== undefined) {
        const d = Number(a.days);
        if (!Number.isFinite(d) || d <= 0 || d > 3650) return { error: tr('history.err9', 'the threshold is a number of days from 1 to 3650') };
        if (!ctx.settings) return { error: 'настроек нет' };
        ctx.settings.set({ ...ctx.settings.get(), staleDays: d });
      }
      return { days: staleDays() };
    },
  };

  return {
    /** @param {string} cmd @param {any} [a] */
    handle(cmd, a) {
      const fn = Object.hasOwn(cmds, cmd) ? cmds[cmd] : null;
      if (!fn) return { error: `нет команды ${cmd}` };
      return fn(a && typeof a === 'object' ? a : {});
    },
    stop() {
      users.delete(ctx);
      if (!users.size) halt();
    },
  };
};
module.exports.stateOf = stateOf;
module.exports.cardStateOf = cardStateOf;
module.exports.cardStatus = cardStatus;
module.exports.hides = hides;
module.exports.projectOwner = projectOwner;
module.exports.hushedLive = hushedLive;
