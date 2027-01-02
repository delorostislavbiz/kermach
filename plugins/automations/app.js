// @ts-check
// Automations (t252): the main part is the automations window (one per program), the auto:* channels, the Scheduler tasks, and watching the runs.
// The core is registered from "Projects" (main\projects-window.js), like the browser's registerSwitch: the project window and "Projects" ask for the summary,
// and the window opens from both. The design is in spikes\t252-auto\DESIGN.md items 1, 3, 7.
// The calls of the program windows (auto:summary, auto:open) are the core part behind plugin:call (core below); the bridge checks them as sender.allowed. The automations window sits next to the plugin, not in renderer\,
// so its calls are checked by its own windowOf function, like editorOf for the snapshot edit window (the decisions log, t201).
const { app, BrowserWindow, shell, webContents } = require('electron');
const fs = require('fs');
const path = require('path');
const { spawn, execFile } = require('child_process');
const { fileURLToPath } = require('url');
const sender = require('../../dist/main/sender');
const settings = require('../../dist/main/settings');
const i18n = require('../../dist/main/i18n');
const winIcon = require('../../dist/main/win-icon');
const templates = require('./templates');
const store = require('./store');
const spend = require('./spend');
const schedule = require('./schedule');
const conditions = require('./conditions');
const { notifyDir, STOP_FILE, LIVE_FILE, jobName, killJob, BATCH_CAP, batchCap, batchEstimate, pricedModels } = require('./run');
/** How long to wait for a run to exit by itself after "Stop" (t1903): after that the window kills its process tree. */
const STOP_WAIT_MS = 15000;
const notify = require('../../dist/main/notify');
const dirAlive = require('../../dist/main/dir-alive');
const { isUntrusted } = require('../../dist/main/find-program');
const { execWorker } = require('../../dist/main/exec-worker');

const PAGE = path.join(__dirname, 'window.html');
const PRELOAD = path.join(__dirname, 'preload.cjs');

/** @typedef {{ dataDir: string, log: (m: string) => void }} Ctx */
/** @type {Ctx | null} */
let ctx = null;
/** @type {BrowserWindow | null} */
let win = null;
/** The filter the window was last opened with: '' means all, otherwise a project folder. */
let filter = '';

/** The projects from the program's list: projects.json is written by the "Projects" window, here it is only read. An icon that is not there is the folder. @param {string} dataDir */
function projectsOf(dataDir) {
  try {
    const file = path.join(dataDir, 'projects.json');
    // A size limit (t1684): a file of hundreds of MB would hang the main process, so the list is empty then.
    if (fs.statSync(file).size > 8 * 1024 * 1024) return [];
    const d = JSON.parse(fs.readFileSync(file, 'utf8'));
    return Array.isArray(d.projects) ? d.projects.map((/** @type {any} */ p) => ({ path: String(p.path), name: String(p.name || path.basename(p.path)), color: String(p.color || ''),
      ...(p.icon && p.icon !== 'folder' ? { icon: String(p.icon) } : {}), ...(typeof p.image === 'string' && p.image ? { image: p.image } : {}) })) : [];
  } catch { return []; }
}

/**
 * What to launch a run with: the built program is Kermach.exe --automation id; in development it is electron.exe <main file> --automation id.
 * The same set is written into the Scheduler task.
 */
function command() {
  const entry = process.argv[1] && !process.argv[1].startsWith('-') ? path.resolve(process.argv[1]) : '';
  return { exe: process.execPath, args: app.isPackaged || !entry ? [] : [entry] };
}

/**
 * schtasks runs from the launch thread (main\exec-worker.js, t450): from the main process the windows froze for the whole time it ran.
 * The calls go in a queue: the reconciliation at window open reads the descriptions after the /Query answer, so its write does not land on top of a save from the window.
 * @type {ReturnType<typeof execWorker> | null}
 */
let ex = null;
/** @type {Promise<unknown>} */
let queue = Promise.resolve();
/** @template T @param {() => Promise<T>} fn @returns {Promise<T>} */
function inQueue(fn) {
  const p = queue.then(fn, fn);
  queue = p.catch(() => {});
  return p;
}
const run = /** @type {import('./schedule').Run} */ ((file, args, opts) => /** @type {ReturnType<typeof execWorker>} */ (ex).run(file, args, opts));

/**
 * The Scheduler task for a description. Returns the error text or ''. With no repeat, event-only (t1916), there must be no task:
 * if the repeat was removed from an existing one, its task is deleted, otherwise the Scheduler would keep starting runs. @param {store.Item} item @returns {Promise<string>}
 */
async function schedulePut(item) {
  if (item.cfg && !item.cfg.repeat && store.hasEvents(item.cfg)) {
    if (!(await schedule.exists(item.id, run))) return '';
    const r = await schedule.drop(item.id, run);
    if (r.code !== 0) { log(`задача ${item.id} (без повтора, по событию) не удалена из Планировщика: код ${r.code}, ${r.out}`); return r.out || `schtasks: код ${r.code}`; }
    log(`задача ${item.id} удалена из Планировщика: повтора нет, запуск только по событию`);
    return '';
  }
  if (!item.cfg || !item.cfg.repeat) return 'нет повтора';
  const r = await schedule.put({ id: item.id, ...command(), repeat: item.cfg.repeat, catchUp: item.cfg.catchUp !== false, enabled: item.on }, run);
  if (r.code !== 0) { log(`задача ${item.id} не записана в Планировщик: код ${r.code}, ${r.out}`); return r.out || `schtasks: код ${r.code}`; }
  return '';
}

const log = (/** @type {string} */ m) => { if (ctx) ctx.log(`автоматизации: ${m}`); };

/** Look up everything by the description folder: the window names an automation by its folder, since a project copy may have the same number as its original. @param {string} dir */
function itemOf(dir) {
  const c = /** @type {Ctx} */ (ctx);
  return store.list(c.dataDir, projectsOf(c.dataDir).map((p) => p.path)).find((i) => path.resolve(i.dir).toLowerCase() === path.resolve(String(dir)).toLowerCase()) || null;
}

/** A list row: the description and the state; a foreign one has no state, because its runs (if any) belong to another folder. @param {store.Item} i */
function row(i) {
  const c = /** @type {Ctx} */ (ctx);
  const st = i.foreign ? { running: null, last: null, unseen: false } : store.state(c.dataDir, i.id);
  const next = i.on && i.cfg && i.cfg.repeat ? store.nextRun(i.cfg.repeat, new Date()) : null;
  return { id: i.id, dir: i.dir, project: i.project, cfg: i.cfg, raw: i.raw, task: i.task, error: i.error, on: i.on, foreign: i.foreign,
    running: st.running, last: st.last, unseen: st.unseen, next: next ? next.toISOString() : '', script: scriptRow(i), perms: permsRow(i), agent: i.agent || '', batch: batchRow(i),
    // Switched itself off after consecutive failures (t2035): the count and the reason stay until the person enables it.
    selfOff: i.foreign || i.on ? null : store.fails(c.dataDir, i.id).stopped || null };
}

/**
 * The script in a list row (t1911): the kind, the file or command, whether it is allowed. The file text does not go here; auto:script gives it on a button press.
 * code: ok means there is a "yes"; none means there was no "yes"; changed means the file changed after the "yes"; bad means the file could not be read. @param {store.Item} i
 */
function scriptRow(i) {
  if (!i.cfg || !i.cfg.script) return null;
  try {
    const s = store.scriptState(/** @type {Ctx} */ (ctx).dataDir, i);
    return s ? { code: s.code, kind: s.kind, runner: s.runner, path: s.path, command: s.kind === 'command' ? s.text : '', agent: !!(i.cfg.script.agent), error: s.error, at: s.at, net: s.net } : null;
  } catch (e) { return { code: 'bad', kind: '', runner: '', path: '', command: '', agent: false, error: e instanceof Error ? e.message : String(e), at: '', net: [] }; }
}

/** How many files match, at most once per 15 s per batch: auto:list is called on every change, and the mask walks folders. @type {Map<string, { at: number, row: any }>} */
const batchRows = new Map();

/** A built-in "Batches" recipe in language lang; there are no own recipes for scheduled runs. @param {string} proj @param {string} id @param {string} lang */
const recipeOf = (proj, id, lang) => (id ? require('../credits/main').recipes(proj, lang).find((/** @type {any} */ r) => r.id === id && !r.own) || null : null);

/**
 * The "batch" kind in a list row (t2139): the recipe name, web search, how many files match the masks right now. null means it is not a batch.
 * files is a number; null means there is no mask or it cannot be counted (error says why). @param {store.Item} i
 */
function batchRow(i) {
  const cfg = /** @type {any} */ (i.cfg);
  if (!cfg || !cfg.batch) return null;
  const b = cfg.batch;
  const key = `${i.dir}|${settings.langNow()}|${JSON.stringify(b)}`;
  const was = batchRows.get(key);
  if (was && Date.now() - was.at < 15000) return was.row;
  /** @type {any} */
  const row = { recipeName: '', web: !!b.web, lines: Array.isArray(b.lines) ? b.lines.length : 0, files: null, error: '' };
  try {
    if (!i.project) row.error = i18n.t('auto.why.batchNoProject', 'the batch has no project folder: files for the requests are taken from the project');
    else if (!require('../../dist/main/dir-alive').ok(i.project)) row.error = i18n.t('auto.bt.away', 'the project folder is not available right now');
    else {
      const rec = recipeOf(i.project, b.recipe, settings.langNow());
      if (rec) { row.recipeName = rec.name; if (b.web === undefined) row.web = !!rec.web; }
      if (Array.isArray(b.files) && b.files.length) row.files = require('../credits/batch').expand(i.project, b.files).length;
    }
  } catch (e) { row.error = e instanceof Error ? e.message : String(e); }
  if (batchRows.size > 200) batchRows.clear();
  batchRows.set(key, { at: Date.now(), row });
  return row;
}

/**
 * What the person pays for (t2139), for the confirmation screen: the whole instruction, the source, the "typical" and "worst case" estimates, the cap, the limit.
 * It does not contact the server. The cap, the input and the numbers come from run.batchEstimate, the same function the run and kermach auto use (t2141).
 * @param {store.Item} i
 */
function batchFull(i) {
  const c = /** @type {Ctx} */ (ctx);
  const cfg = /** @type {any} */ (i.cfg);
  const b = cfg.batch;
  const m = spend.month(c.dataDir);
  const limitSet = spend.limitSet(c.dataDir);
  /** @type {any} */
  const x = { files: Array.isArray(b.files) ? b.files : [], lines: Array.isArray(b.lines) ? b.lines : [], web: !!b.web, model: String(cfg.model || ''), instruction: '', recipeName: '',
    cap: BATCH_CAP, limitSet, limit: limitSet ? m.limit : null, busy: Math.round((m.spent + m.held) * 1e8) / 1e8, keySet: keySet(), once: cfg.repeat && cfg.repeat.kind === 'once', perMonth: cfg.repeat ? require('./cli').perMonth(cfg.repeat) : 0, pricedModels: pricedModels(), error: '' };
  try {
    if (!i.project) throw new Error(i18n.t('auto.why.batchNoProject', 'the batch has no project folder: files for the requests are taken from the project'));
    if (!require('../../dist/main/dir-alive').ok(i.project)) throw new Error(i18n.t('auto.bt.away', 'the project folder is not available right now'));
    const batch = require('../credits/batch');
    const rec = recipeOf(i.project, b.recipe, 'ru'); // the run sends the Russian text of the recipe
    const recHere = recipeOf(i.project, b.recipe, settings.langNow());
    x.recipeName = recHere ? recHere.name : '';
    x.instruction = String((typeof b.prompt === 'string' && b.prompt.trim()) || (rec && rec.instruction) || '').trim();
    if (b.web === undefined) x.web = !!(rec && rec.web);
    x.cap = batchCap(i.project, c.dataDir);
    const est = batchEstimate(i.project, c.dataDir, cfg, i18n.t);
    const input = est.input;
    x.instruction = input.instruction;
    x.web = input.web;
    const got = batch.collect(i.project, input);
    const inFiles = got.pieces.filter((/** @type {any} */ p) => p.file);
    Object.assign(x, { count: est.count, fileCount: inFiles.length, fileTotal: inFiles.length + (est.skipped || []).length, chars: got.pieces.reduce((/** @type {number} */ n, /** @type {any} */ p) => n + p.text.length, 0), typical: est.typical, worst: est.worst, priced: est.priced,
      modelId: est.model, maxTokens: est.maxTokens, skipped: (est.skipped || []).slice(0, 20).map((/** @type {any} */ s) => ({ file: s.file, why: batch.skipWhy(s.why, i18n.t) })), skippedMore: Math.max(0, (est.skipped || []).length - 20), searchUsd: batch.SEARCH_USD });
  } catch (e) { x.error = e instanceof Error ? e.message : String(e); }
  return x;
}

/** A batch without a monthly limit written by the person is not enabled (t2139): the button in the window is locked, and here it is a refusal. @param {store.Item} i */
function batchNoLimit(i) {
  const cfg = /** @type {any} */ (i.cfg);
  return cfg && cfg.batch && !spend.limitSet(/** @type {Ctx} */ (ctx).dataDir) ? i18n.t('auto.bt.needLimit', 'First set a monthly money limit for the API key: without it the batch cannot be turned on') : '';
}

/**
 * The permissions in a list row (t1912, item 18): skills by name and commands that reach outside the computer, with the "yes" state. The skill text does not go here;
 * auto:perm gives it on a button press. null means there is nothing to allow. @param {store.Item} i
 */
function permsRow(i) {
  try {
    const p = store.permsState(/** @type {Ctx} */ (ctx).dataDir, i);
    return p ? { ok: p.ok, skills: p.skills.map((s) => ({ name: s.name, path: s.path, code: s.code, error: s.error, at: s.at })), external: p.external } : null;
  } catch (e) { return { ok: false, skills: [], external: [], error: e instanceof Error ? e.message : String(e) }; }
}

/**
 * A starter for a new script file (t1911): what the exit codes mean. Only for a file in the description folder that does not exist yet.
 * The comment and the output line are in the program language (t1950). The translation goes into a single-quoted string: a quote and a backslash
 * in it are escaped by the script language's rules, and a line break in the comment becomes a space. '' means a kind without a starter.
 * @param {string} runner node, powershell or bash (store.SCRIPT_EXT)
 */
function scriptTemplate(runner) {
  const head = i18n.t('auto.tpl.head', 'Kermach automation script. Exit code: 0 — nothing to report, 1 — something to report (the output goes to the result), other — failure.').replace(/[\r\n]+/g, ' ');
  const ok = i18n.t('auto.tpl.ok', 'check passed').replace(/[\r\n]+/g, ' ');
  if (runner === 'node') return `// ${head}\nconsole.log('${ok.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}');\nprocess.exit(0);\n`;
  if (runner === 'powershell') return `# ${head}\nWrite-Output '${ok.replace(/'/g, "''")}'\nexit 0\n`;
  if (runner === 'bash') return `# ${head}\necho '${ok.replace(/'/g, "'\\''")}'\nexit 0\n`;
  return '';
}

/** The codex models, if its model cache cannot be read (t1908: ~\.codex\models_cache.json of codex 0.169.0, the visible ones have visibility list). */
const CODEX_FALLBACK = ['gpt-6-luna', 'gpt-5.6-terra', 'gpt-5.6-luna'];
/** The agent list for the form, at most once per 15 s: the window asks auto:list on every change. @type {{ at: number, list: { id: string, title: string }[] } | null} */
let agentsCache = null;

/**
 * The agents for the form (t1908, the automation functions spec, item 1): those found on the system and enabled in "Settings" (main\agents.js, like ctx.agents for plugins),
 * and only those whose unattended start and permissions have been verified: claude and codex (store.AGENTS). If the search fails the list is empty and the form shows the saved agent.
 */
async function agentsNow() {
  if (agentsCache && Date.now() - agentsCache.at < 15000) return agentsCache.list;
  /** @type {{ id: string, title: string }[]} */
  let list = [];
  try {
    const all = await require('../../dist/main/agents').listAsync();
    list = all.filter((a) => a.found && a.enabled && store.AGENTS.includes(a.id)).map((a) => ({ id: a.id, title: a.title }));
  } catch (e) { log(`список агентов не получен: ${e instanceof Error ? e.message : e}`); }
  agentsCache = { at: Date.now(), list };
  return list;
}

/** Whether the "Credits" API key is set (t1909): only the flag, the key is not read. A failure gives false. */
function keySet() {
  try { const ak = require('../../dist/main/api-key'); if (ctx) ak.init(ctx.dataDir); return !!ak.info().has; } catch (e) { log(`ключ API не проверен: ${e instanceof Error ? e.message : e}`); return false; }
}

/** The codex models: the visible ones from its model cache (the server changes the list), or CODEX_FALLBACK without a cache. The form puts "as in the codex settings" first. */
function codexModels() {
  try {
    const home = process.env.CODEX_HOME || path.join(require('os').homedir(), '.codex');
    const file = path.join(home, 'models_cache.json');
    if (fs.statSync(file).size > 4 * 1024 * 1024) return CODEX_FALLBACK;
    const d = JSON.parse(fs.readFileSync(file, 'utf8'));
    const list = (Array.isArray(d.models) ? d.models : []).filter((/** @type {any} */ m) => m && m.visibility === 'list' && typeof m.slug === 'string' && store.CODEX_MODEL_RE.test(m.slug))
      .map((/** @type {any} */ m) => m.slug);
    return list.length ? list : CODEX_FALLBACK;
  } catch { return CODEX_FALLBACK; }
}

/**
 * Whether the project has a "Roadmap" board (t1917): only then does the window show board events. The folder is the same as board.DIR.
 * We do not poll a dead network project (dir-alive, t1300). @param {string} p
 */
function hasBoard(p) {
  try { return require('../../dist/main/dir-alive').ok(p) && fs.statSync(path.join(p, '.kermach', 'roadmap')).isDirectory(); } catch { return false; }
}

function listAll() {
  const c = /** @type {Ctx} */ (ctx);
  const projects = projectsOf(c.dataDir).map((p) => ({ ...p, board: hasBoard(p.path) }));
  // warn means the registry is too big (t527): the window says why project automations became "foreign".
  // trashed (t2109): what the agent deleted in the last 7 days with the kermach auto delete command; the window writes a line above the list on how to restore it.
  const mine = (/** @type {string} */ p) => !p || projects.some((x) => path.resolve(x.path).toLowerCase() === path.resolve(p).toLowerCase());
  let trashed = /** @type {store.TrashMeta[]} */ ([]);
  try { trashed = store.trashList(c.dataDir, null).filter((m) => m.by === 'agent' && Date.now() - Date.parse(m.at) < 7 * 86400000 && mine(m.project)); } catch (e) { log(`корзина не прочитана: ${e instanceof Error ? e.message : e}`); }
  return { projects, filter, items: store.list(c.dataDir, projects.map((p) => p.path)).map(row), warn: store.regWarn(c.dataDir), trashed };
}

/**
 * The count and the dot for the "Projects" button (project '') and for the project window row. Foreign ones are not counted.
 * foreign means the project folder holds some that are not enabled here: a shared one with no registry entry (t2033) is foreign too but does not belong to the project.
 * @param {string} project
 */
function summary(project) {
  const c = /** @type {Ctx} */ (ctx);
  const own = (/** @type {store.Item} */ i) => i.project.toLowerCase() === project.toLowerCase();
  const all = store.list(c.dataDir, project ? [project] : projectsOf(c.dataDir).map((p) => p.path))
    .filter((i) => !i.foreign && (!project || own(i)));
  return { n: all.length, unseen: all.some((i) => store.state(c.dataDir, i.id).unseen), foreign: project ? store.list(c.dataDir, [project]).some((i) => i.foreign && own(i)) : false };
}

let tick = /** @type {NodeJS.Timeout | null} */ (null);
/** The bridge's test for a page of the shared preload (main\plugin-bridge.js sharedPage), given when main registers the core part (core.attach). */
let sharedPage = (/** @type {Electron.WebContents} */ _wc) => false;
/**
 * Sends an event to all program windows: "Projects", the project windows, the automations window. At most once per 300 ms.
 * The pages of the shared preload and the automations window (its own preload) get it as plugin:event { id: 'automations', event: 'changed' }
 * (docs/main-design.md §8.3); the other windows, which do not listen to it, as auto:changed, as before.
 */
function changed() {
  if (tick) return;
  tick = setTimeout(() => {
    tick = null;
    for (const w of webContents.getAllWebContents()) {
      if (w.isDestroyed() || w.getType() !== 'window') continue;
      if (sharedPage(w) || (win && !win.isDestroyed() && w === win.webContents)) require('../../dist/main/ipc/adapter').emit(w, 'plugin:event', { id: 'automations', event: 'changed', payload: undefined });
      else w.send('auto:changed');
    }
  }, 300);
}

/** The live folder watchers; one that failed is removed and started again when the window opens. @type {Map<string, { close: () => void }>} */
const watchers = new Map();

/** How often the project's automations folder (.kermach\automations) is polled. */
const POLL_MS = 2000;

/**
 * Watches the project's automations folder by polling, not fs.watch (t535): on Windows fs.watch holds the folder and all folders above it,
 * and the project cannot be renamed while the window is open (EPERM). We look at <dir>/<id>/* and <dir>/automation-runs/<id>/<run time>/*:
 * the signature is "name mtime size"; when it changes, an event fires. Rounds do not overlap: the next one is scheduled after the previous ends.
 * A server is asked before each round: while it is silent nothing is read, and the silence is no change.
 * @param {string} dir @param {() => void} onChange
 */
function pollDir(dir, onChange) {
  let closed = false, sig = /** @type {string | null} */ (null), timer = /** @type {NodeJS.Timeout | null} */ (null);
  const names = async (/** @type {string} */ d) => { try { return await fs.promises.readdir(d, { withFileTypes: true }); } catch { return []; } };
  const lap = async () => {
    if (dirAlive.isNet(dir)) {
      await dirAlive.refresh([dir]);
      if (await dirAlive.state(dir) === 'slow') return;
    }
    /** @type {string[]} */
    const out = [];
    const files = async (/** @type {string} */ d) => {
      for (const e of await names(d)) {
        const f = path.join(d, e.name);
        if (e.isFile()) { const s = await fs.promises.stat(f).catch(() => null); if (s) out.push(`${f} ${s.mtimeMs} ${s.size}`); }
        else if (e.isDirectory()) out.push(`${f}/`);
      }
    };
    for (const e of await names(dir)) {
      if (!e.isDirectory()) continue;
      if (e.name === store.RUNS) {
        // <id>/<run time>/the result .json; <id>/work (a folder with a Russian name) is the project copy for the run and is not watched (the old watching fired on each of its files)
        for (const r of await names(path.join(dir, e.name))) {
          if (!r.isDirectory()) continue;
          for (const st of await names(path.join(dir, e.name, r.name))) if (st.isDirectory() && st.name !== 'работа') await files(path.join(dir, e.name, r.name, st.name));
        }
      }
      // The descriptions live in automations\<id>\ (store.projectRoot): we watch their files, otherwise the window would miss a direct write to the task .md file (t1973).
      else if (e.name === 'automations') {
        await files(path.join(dir, e.name));
        for (const a of await names(path.join(dir, e.name))) if (a.isDirectory()) await files(path.join(dir, e.name, a.name));
      }
      else await files(path.join(dir, e.name));
    }
    const now = out.sort().join('\n');
    if (sig !== null && now !== sig && !closed) onChange();
    sig = now;
  };
  const next = () => { if (!closed) timer = setTimeout(() => lap().catch(() => {}).then(next), POLL_MS); };
  lap().catch(() => {}).then(next);
  return { close() { closed = true; if (timer) clearTimeout(timer); } };
}

/**
 * Runs and descriptions are also changed by the run process, without the program, so we watch the data folders. If a folder is missing we create it, otherwise watch would throw.
 * Project automations enabled on this computer write their runs to <project>\.kermach\automations, so we watch it for every project in the registry;
 * we do not create it (the description already lives there). A new project in the registry gets watching from a watch() call on save and on window open.
 */
function watch() {
  const c = /** @type {Ctx} */ (ctx);
  const own = [path.join(c.dataDir, store.RUNS), store.commonRoot(c.dataDir)];
  const projects = Object.values(store.registry(c.dataDir)).map((r) => r.project).filter((p) => p && dirAlive.ok(p)).map((p) => store.home(p)); // home migrates the old .terminalus folder (t1305); a silent server: again from onChange
  for (const dir of [...own, ...new Set(projects)]) {
    if (watchers.has(dir)) continue;
    try {
      if (own.includes(dir)) fs.mkdirSync(dir, { recursive: true });
      else if (!fs.existsSync(dir)) continue;
      if (own.includes(dir)) {
        const w = fs.watch(dir, { recursive: true }, () => { changed(); toastsSoon(); });
        w.on('error', (e) => { log(`слежение за ${dir} остановлено: ${e.message}`); w.close(); watchers.delete(dir); });
        watchers.set(dir, w);
      } else watchers.set(dir, pollDir(dir, changed));
    } catch (e) { log(`слежение за ${dir} не включено: ${e instanceof Error ? e.message : e}`); }
  }
}

/** A request older than this means the run already showed the toast itself or failed: it is deleted without showing (for example, it was left from a previous program start). */
const TOAST_STALE_MS = 30000;

/**
 * Toast requests from runs (t1233, run.js handoff): take the file, delete it, and show the toast in the program's name.
 * If the delete failed (ENOENT), the run already took it and shows it through PowerShell. The decision whether to show is made here (the "notifications" setting):
 * the file is deleted even when the setting is off, otherwise the run would show the toast around it. A click opens the automations window filtered by project.
 */
function toasts() {
  const c = /** @type {Ctx} */ (ctx);
  const dir = notifyDir(c.dataDir);
  let names;
  try { names = fs.readdirSync(dir).filter((n) => n.endsWith('.json')); } catch { return; }
  for (const n of names) {
    const f = path.join(dir, n);
    let q = null;
    try { if (fs.statSync(f).size < 65536) q = JSON.parse(fs.readFileSync(f, 'utf8')); } catch {}
    try { fs.unlinkSync(f); } catch { continue; }
    if (!q || typeof q.title !== 'string' || !(Date.now() - Number(q.at) < TOAST_STALE_MS)) { log(`запрос уведомления ${n} ${q ? 'устарел' : 'не прочитан'} — удалён без показа`); continue; }
    const project = String(q.project || '');
    notify.remind({ key: `auto:${q.id}`, title: q.title, body: String(q.text || ''), on: settings.get().notify !== false, click: () => open(project) }, log);
  }
}

/** fs.watch events come in a burst for each run write: we look at the requests once per burst. */
let toastTick = /** @type {NodeJS.Timeout | null} */ (null);
function toastsSoon() {
  if (toastTick) return;
  toastTick = setTimeout(() => { toastTick = null; try { toasts(); } catch (e) { log(`уведомление прогона: ${e instanceof Error ? e.message : e}`); } }, 50);
}

/**
 * A call from the automations window: a live window, its main frame, and the address exactly window.html. Otherwise a journal line and false.
 * @param {Electron.IpcMainEvent | Electron.IpcMainInvokeEvent} e @param {string} channel
 */
function fromWindow(e, channel) {
  const frame = e.senderFrame;
  const url = frame ? String(frame.url) : '';
  let file = '';
  try { file = fileURLToPath(new URL(url)); } catch {}
  if (win && !win.isDestroyed() && e.sender === win.webContents && frame === e.sender.mainFrame && file && path.relative(PAGE, file) === '') return true;
  log(`вызов ${channel} отклонён (не окно автоматизаций, ${e.sender.getType()} ${e.sender.id}): ${url.slice(0, 300)}`);
  return false;
}

/** Opens the window or raises the open one. project filters by project folder. @param {string} project */
function open(project) {
  filter = project || '';
  if (win && !win.isDestroyed()) {
    // The window's own preload gives it to the page's onFilter (plugin:event, docs/main-design.md §8.3); an empty filter is sent as it is.
    require('../../dist/main/ipc/adapter').emit(win.webContents, 'plugin:event', { id: 'automations', event: 'filter', payload: filter });
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
    return;
  }
  win = new BrowserWindow({
    width: 1100, height: 720, minWidth: 760, minHeight: 480, show: false, frame: false, backgroundColor: settings.background(),
    title: i18n.t('auto.title', 'Kermach — Automations'),
    ...winIcon.option('automations'),
    webPreferences: { preload: PRELOAD, contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  const w = win;
  // Its own icon and its own taskbar button (t2116).
  winIcon.dress(w, 'automations');
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  w.webContents.on('will-navigate', (ev) => ev.preventDefault());
  w.once('ready-to-show', () => w.show());
  w.on('closed', () => { if (win === w) win = null; });
  w.webContents.setZoomFactor(settings.get().uiZoom / 100);
  w.loadFile(PAGE);
  setImmediate(() => { watch(); inQueue(syncTasks).catch((e) => log(`сверка с Планировщиком: ${e instanceof Error ? e.message : e}`)); });
}

/**
 * Reconciles the Scheduler tasks with the descriptions in one /Query (Codex review, item 5): if the program was moved or updated, the task has the old exe path;
 * if the task was deleted by hand, there are no runs. In both cases the task is written anew. Foreign and broken descriptions are not touched.
 */
async function syncTasks() {
  const c = /** @type {Ctx} */ (ctx);
  const have = await schedule.tasks(run);
  if (!have) { log('Планировщик не ответил — задачи не сверены'); return; }
  const { exe, args } = command();
  let n = 0;
  for (const i of store.list(c.dataDir, projectsOf(c.dataDir).map((p) => p.path))) {
    // Event-only (t1916): a task from the earlier repeat is left over, so delete it.
    if (!i.foreign && !i.error && i.cfg && !i.cfg.repeat && store.hasEvents(i.cfg) && have[i.id] !== undefined) { await schedulePut(i); n++; continue; }
    if (i.foreign || i.error || !i.cfg || !i.cfg.repeat) continue;
    const cur = have[i.id];
    if (cur !== undefined && schedule.sameCommand(cur, { id: i.id, exe, args })) continue;
    const bad = await schedulePut(i);
    log(`задача ${i.id}: ${cur === undefined ? 'нет в Планировщике' : `команда «${cur}» устарела`} — ${bad ? 'не записана' : 'записана заново'}`);
    n++;
  }
  if (n) changed();
}

/**
 * Moves the tasks of the old Scheduler folder TERMINALUS into Kermach (t1305). The new task comes first and the old one is deleted only after it:
 * a failure in the middle leaves two tasks (the second will not start, because of IgnoreNew and the run lock) but never none.
 * If the description is visible, the task is written from it, as on save; if not, it is a copy of the old one (the same trigger). If that fails, the old one stays until the next start.
 */
async function moveTasks() {
  const c = /** @type {Ctx} */ (ctx);
  const old = await schedule.tasks(run, schedule.OLD_FOLDER);
  if (!old || !Object.keys(old).length) return;
  const have = (await schedule.tasks(run)) || {};
  const items = new Map(store.list(c.dataDir, projectsOf(c.dataDir).map((p) => p.path))
    .filter((i) => !i.foreign && !i.error && i.cfg && i.cfg.repeat).map((i) => [i.id, i]));
  for (const id of Object.keys(old)) {
    const i = items.get(id);
    let bad = '';
    if (have[id] === undefined) {
      if (i) bad = await schedulePut(i);
      else { const r = await schedule.copyOld(id, run); bad = r.code === 0 ? '' : r.out || `schtasks: код ${r.code}`; }
    }
    if (bad) { log(`задача ${id} не перенесена в папку ${schedule.FOLDER}: ${bad}`); continue; }
    const r = await schedule.drop(id, run, schedule.OLD_FOLDER);
    log(`задача ${id} перенесена в папку ${schedule.FOLDER}${r.code === 0 ? '' : `, старая не удалена: ${r.out}`}`);
  }
}

/** Starts a run as a separate process, without a window; the program does not wait for it. @param {string} id */
function runNow(id) {
  const { exe, args } = command();
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const p = spawn(exe, [...args, '--automation', id], { detached: true, windowsHide: true, stdio: 'ignore', env });
  p.on('error', (e) => log(`прогон ${id} не запущен: ${e.message}`));
  p.unref();
  log(`прогон ${id} запущен вручную, pid ${p.pid}`);
}

/** How often the open program looks at skips waiting to be caught up (t1907). */
const CATCH_MS = 60000;

/**
 * Catching up skipped runs (t1907, item 9): when the conditions clear, one run; a skip older than the next scheduled run goes without a run.
 * The locks of those waiting to be caught up are first checked in the background (t2043): the synchronous store.running in conditions.catchUp takes the ready answer and does not wait for the shell.
 */
async function catchUpNow() {
  const c = /** @type {Ctx} */ (ctx);
  const paths = projectsOf(c.dataDir).map((p) => p.path);
  await dirAlive.refresh([...paths, ...Object.values(store.registry(c.dataDir)).map((r) => String(r.project || ''))]); // the lines below read the folders
  const items = store.list(c.dataDir, paths);
  await Promise.all(items.filter((i) => !i.foreign && !i.error && i.cfg && i.on && conditions.pending(c.dataDir, i.id)).map((i) => store.lockStateAsync(c.dataDir, i.id)));
  const done = conditions.catchUp(c.dataDir, items, runNow);
  for (const d of done) if (d.did !== 'wait') log(`догон ${d.id}: ${d.did === 'run' ? 'условия сняты — один прогон' : 'пропуск старше следующего планового — не догоняю'} (${d.why})`);
  if (done.some((d) => d.did !== 'wait')) changed();
}

/** A description from the window form: only the known fields, store.check rejects the rest. @param {any} f */
function cfgOf(f) {
  /** @type {any} */
  // The agent (t1908): an unknown value is written as is, so store.check refuses it instead of quietly replacing it with claude.
  const agent = f.agent === undefined || f.agent === '' ? 'claude' : String(f.agent);
  const cfg = { name: String(f.name || '').trim(), agent, model: f.model, budget: Number(f.budget), repeat: f.repeat, catchUp: !!f.catchUp, notify: !!f.notify, internet: agent === 'codex' ? false : !!f.internet };
  // Event-only (t1916): there is no repeat, so the key is not written.
  if (!f.repeat) delete cfg.repeat;
  // Starting on an event (t1916, item 6): the events, "start after" and the hourly limit; if nothing is chosen the key is not written. store.check validates the values.
  const ev = f.events && typeof f.events === 'object' ? f.events : {};
  const evOn = Array.isArray(ev.on) ? ev.on.map(String) : [];
  const evAfter = Array.isArray(ev.after) ? ev.after.map(String).filter(Boolean) : [];
  // Folder watching (t1918, item 8): the folder, the mask (empty means no key), "one by one" (if not, it is a batch and there is no key).
  const fo = ev.folder && typeof ev.folder === 'object' ? ev.folder : null;
  const folder = fo ? { path: String(fo.path || '').trim(), ...(String(fo.mask || '').trim() ? { mask: String(fo.mask).trim() } : {}), ...(fo.each === true ? { each: true } : {}) } : null;
  if (evOn.length || evAfter.length || folder) {
    cfg.events = { ...(evOn.length ? { on: evOn } : {}), ...(evAfter.length ? { after: evAfter } : {}), ...(folder ? { folder } : {}) };
    const per = Number(ev.perHour);
    if (ev.perHour !== undefined && ev.perHour !== '' && per !== store.PER_HOUR) cfg.events.perHour = per;
    // The hours of waiting for an answer (t1917): only when "card waits for an answer" is chosen and the value is not the default (2).
    const wh = Number(ev.waitHours);
    if (evOn.includes('card-waiting') && ev.waitHours !== undefined && ev.waitHours !== '' && wh !== store.WAIT_HOURS) cfg.events.waitHours = wh;
  }
  // Memory between runs (t1905): 0–5, 1 by default.
  const mem = Number(f.memory);
  cfg.memory = Number.isInteger(mem) && mem >= 0 && mem <= 5 ? mem : 1;
  // Telegram (t1906): with the result text (the default), status only, or do not send.
  cfg.telegram = ['text', 'status', 'off'].includes(f.telegram) ? f.telegram : 'text';
  // Payment (t1909, item 2): a subscription by default; the "Credits" API key only for claude, codex always uses the subscription.
  cfg.pay = f.pay === 'key' && agent !== 'codex' ? 'key' : 'sub';
  if (f.project) cfg.writeProject = !!f.writeProject;
  const cmds = Array.isArray(f.commands) ? f.commands.map((/** @type {any} */ s) => String(s).trim()).filter(Boolean) : [];
  // The command list has no effect for codex (its commands run in a sandbox, run.js codexFlags), so it is not written.
  if (cmds.length && agent !== 'codex') cfg.commands = cmds;
  // Skills by name (t1912, item 18): only for claude; an empty list is not written. store.check validates the names.
  const skills = Array.isArray(f.skills) ? f.skills.map((/** @type {any} */ s) => String(s).trim()).filter(Boolean) : [];
  if (skills.length && agent !== 'codex') cfg.skills = skills;
  // The run conditions (t1907): only the enabled ones; the key is not written when there are none.
  const cond = f.conditions && typeof f.conditions === 'object' ? conditions.NAMES.filter((k) => f.conditions[k] === true) : [];
  if (cond.length) cfg.conditions = Object.fromEntries(cond.map((k) => [k, true]));
  // The script (t1911, item 4): mode agent means no script; script means only a script; both means a script, and the agent on exit code 1. A file or a command.
  if (f.mode === 'script' || f.mode === 'both') {
    const file = String(f.scriptFile || '').trim();
    const command = String(f.scriptCommand || '').trim();
    cfg.script = f.scriptKind === 'command' ? { command } : { file: file || 'run.js' };
    if (f.mode === 'both') cfg.script.agent = true;
  }
  // The built-in browser (t1922, item 22): page addresses; empty means no key. store.check validates the addresses.
  const pages = Array.isArray(f.browser) ? f.browser.map((/** @type {any} */ s) => String(s).trim()).filter(Boolean) : [];
  if (pages.length) cfg.browser = { pages };
  // Site addresses for the script (t2102): if the form has the field, the key is written even when empty (so the field does not vanish); an address without a scheme gets https://.
  // store.check rejects garbage with a clear message.
  if (Array.isArray(f.sites)) cfg.sites = f.sites.map((/** @type {any} */ s) => store.normSite(s)).filter(Boolean);
  return cfg;
}

/**
 * Saving a batch's "Settings" (t2139): the person changes the name, the schedule, the notifications and the conditions; what to send and how to pay come from disk.
 * cfgOf does not fit here: it builds an agent description and would lose the batch field. @param {any} f @param {any} was
 */
function batchCfgOf(f, was) {
  const full = cfgOf(f);
  const cfg = { ...was, name: full.name, repeat: f.repeat, catchUp: full.catchUp, notify: full.notify, telegram: full.telegram };
  if (full.conditions) cfg.conditions = full.conditions; else delete cfg.conditions;
  return cfg;
}

/**
 * "Sign in to sites" (t1922): a separate process with the automations storage (chromium-auto), not a program window, because the program's own storage is different.
 * If the browser is busy with a run, the process exits with code 3 and a line in the automations journal.
 * @param {string} project @param {string} url
 */
function loginNow(project, url) {
  const { exe, args } = command();
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  // When the program exits, the sign-in window closes with it and the sign-in is saved (t2104): otherwise the sign-in process blocks the move to a new version.
  env.KERMACH_LOGIN_OWNER = String(process.pid);
  const p = spawn(exe, [...args, '--automation', 'login', '--browser-login', project, url], { detached: true, windowsHide: true, stdio: 'ignore', env });
  p.on('error', (e) => log(`окно входа не запущено: ${e.message}`));
  p.unref();
  log(`окно входа на сайты запущено, pid ${p.pid}`);
}

/** The handlers, once per process. @param {Ctx} c */
function register(c) {
  if (ctx) return;
  ctx = c;
  ex = execWorker(log);
  // Checking a run's start time (t2043, d940) without the main thread waiting for PowerShell: when the answer arrives in the background, the windows re-read the list.
  store.mainProcess(changed);
  // The first description hash for records enabled before t1973: the version on disk now is approved (the card's decision, store.adopt).
  try { const got = store.adopt(c.dataDir); if (got.length) log(`первый хэш описания (записи до t1973): ${got.join(', ')}`); } catch (e) { log(`первый хэш описания не записан: ${e instanceof Error ? e.message : e}`); }
  // A project's network folder answered differently (t1300): store.list skipped its automations, so tell the windows "changed", and watch() skipped its runs.
  dirAlive.onChange(() => { watch(); changed(); });
  watch();
  toastsSoon(); // requests left from the previous start are deleted without showing
  inQueue(moveTasks).catch((e) => log(`перенос задач Планировщика: ${e instanceof Error ? e.message : e}`));
  // Automation batches in flight (t2137): the polling task may have vanished or point to an old program, so write it again.
  inQueue(() => require('./run').ensureBatchTask(c.dataDir, log, command(), run)).catch((e) => log(`задача опроса пачек: ${e instanceof Error ? e.message : e}`));
  setInterval(() => { catchUpNow().catch((e) => log(`догон: ${e instanceof Error ? e.message : e}`)); }, CATCH_MS).unref();

  // The automations window: the language, the theme and the title buttons are pluginWin:look, pluginWin:dict, pluginWin:win (dist\main\plugin-windows.js,
  // docs/main-design.md §8.3), checked by fromWindow under the old channel names; the shared settings:* and win:* channels do not let it through.
  require('../../dist/main/plugin-windows').add('automations', {
    kind: 'pluginWindow',
    owns: (/** @type {Electron.WebContents} */ wc) => !!win && !win.isDestroyed() && wc === win.webContents,
    check: fromWindow,
    names: { look: 'auto:look', dict: 'auto:dict', win: 'auto:win' },
    act: (/** @type {unknown} */ what) => {
      if (!win) return;
      if (what === 'min') win.minimize();
      else if (what === 'max') win.isMaximized() ? win.unmaximize() : win.maximize();
      else if (what === 'close') win.close();
    },
  });
  const trustAsk = () => require('../../dist/main/trust-ask');
  /**
   * Before an automation is turned on or run: its folder has to be trusted (a shared one has none), and then the folder of its script, by
   * the rule of a run (scriptRefused): where the script goes on without an answer, there is no question. A script that is not there is not asked about.
   * @param {{ id: string, dir: string, project: string, cfg: any }} i
   */
  const trusted = async (i) => {
    const runTrust = require('../../dist/main/run-trust');
    if (i.project) await runTrust.need(i.project);
    const file = store.scriptAt(/** @type {any} */ (i));
    const no = file ? await runTrust.scriptRefused(i.id, path.dirname(file)) : null;
    // Of a server that does not answer (why) the file is not looked for: that would hang the main thread.
    if (no && (no.trust.why || fs.existsSync(file))) throw Object.assign(no, { script: true });
  };
  /**
   * The window's own calls: commands of the core part whose sender check is fromWindow (core.own below), called by the window's preload as
   * plugin:call('automations', 'auto:list', []) and so on; the bridge hands over the IPC event. The answers, the refusal and the catch are as before.
   * @param {string} ch @param {(...a: any[]) => any} fn
   */
  const handle = (ch, fn) => windowCmds.set(ch, async (/** @type {any} */ e, /** @type {any[]} */ ...a) => {
    if (!fromWindow(e, ch)) return { error: 'вызов не из окна автоматизаций' };
    try { return await fn(...a); } catch (err) {
      log(`${ch}: ${err instanceof Error ? err.message : err}`);
      const error = err instanceof Error ? err.message : String(err);
      // A folder that is not trusted, in the form of a refused tab (main/terminals/tab-trust.ts): the window asks the person and calls again.
      return isUntrusted(err) ? trustAsk().withQuestion(e.sender, { error, code: err.code, trust: err.trust, ...(/** @type {any} */ (err).script ? { script: true } : {}) }) : { error };
    }
  });
  // The answer to "Do you trust this folder?" by the number of the question (main/trust-ask.ts): no folder comes from the window.
  windowCmds.set('auto:trust', async (/** @type {any} */ e, /** @type {unknown} */ ask, /** @type {unknown} */ yes) =>
    (fromWindow(e, 'auto:trust') ? trustAsk().answer(e.sender, ask, yes) : { error: 'вызов не из окна автоматизаций' }));
  // The agents and codex models for the form (t1908): the installed agents, the codex models, the model from the codex settings.
  // keySet (t1909): whether the API key is set under "Settings", "API credits"; the form warns about paying by key. The key itself never goes to the window.
  // spend (t1910, item 19): the spending for the month: on the key from the "Credits" journal, the subscription runs, and the monthly limit.
  handle('auto:list', async () => ({ ...listAll(), agents: await agentsNow(), codexModels: codexModels(), codexDefault: require('./run').codexConfigModel(), keySet: keySet(), spend: spend.month(c.dataDir) }));
  // The monthly money limit for runs with a key (t1910): spend.setLimit validates the number, the window is only an input field.
  handle('auto:spend-limit', (v) => {
    const r = spend.setLimit(c.dataDir, typeof v === 'number' || typeof v === 'string' ? v : NaN);
    if (r.error) return r;
    log(`лимит в месяц на ключе: $${r.limit}`);
    changed();
    return { ok: true, spend: spend.month(c.dataDir) };
  });
  // The automation script (t1911): the text and the hash for the "Review and allow" screen. The text is at most store.MAX_SIZE, and the window outputs it through esc().
  handle('auto:script', (dir) => {
    const i = itemOf(dir);
    if (!i) return { error: i18n.t('auto.err.noItem', 'automation description not found') };
    const s = store.scriptState(c.dataDir, i);
    if (!s) return { error: i18n.t('auto.scr.none', 'the automation has no script') };
    return { kind: s.kind, runner: s.runner, path: s.path, outside: !!s.outside, text: s.text, hash: s.hash, code: s.code, error: s.error, at: s.at, net: s.net, agent: !!(i.cfg && i.cfg.script && i.cfg.script.agent), foreign: i.foreign };
  });
  // "Yes, enable" (t1911): the window sends the hash of what the person saw; store.approveScript recomputes it and refuses if the file changed in the meantime.
  // The model does not call this channel: only the automations window has it (fromWindow), and automation.json does not store the "yes".
  // net (t2034) is the network commands shown on the red screen; store finds them in the text itself and gives a network script no "yes" without them.
  // The "yes" is to the text and is kept first; then the folders are asked about, as they stand with this "yes": a script that goes on by scriptTrust needs no question.
  handle('auto:script-ok', async (dir, hash, net) => {
    const i = itemOf(dir);
    if (!i) return { error: i18n.t('auto.err.noItem', 'automation description not found') };
    const seen = Array.isArray(net) ? net.map(String) : [];
    store.approveScript(c.dataDir, i, String(hash || ''), seen);
    log(`${i.id}: скрипт разрешён человеком, хэш ${String(hash).slice(0, 12)}${seen.length ? `; красное «да» на сетевые команды: ${seen.join(', ')}` : ''}`);
    changed();
    await trusted(i);
    return { ok: true };
  });
  // Permissions with the person's "yes" (t1912, item 18): a skill gives the path, the text and the hash for the "Review and allow" screen; a command gives its exact text and which of the five kinds it is.
  handle('auto:perm', (dir, kind, name) => {
    const i = itemOf(dir);
    if (!i) return { error: i18n.t('auto.err.noItem', 'automation description not found') };
    const p = store.permsState(c.dataDir, i);
    if (kind === 'skill') {
      const s = p && p.skills.find((x) => x.name === name);
      if (!s) return { error: i18n.t('auto.skill.notListed', 'skill "{name}" is not in the automation settings', { name: String(name) }) };
      return { kind: 'skill', name: s.name, path: s.path, text: s.text, hash: s.hash, code: s.code, error: s.error, at: s.at, foreign: i.foreign };
    }
    const x = p && p.external.find((y) => y.cmd === name);
    if (!x) return { error: i18n.t('auto.ext.notListed', 'command "{cmd}" is not among the automation commands that act outside the computer', { cmd: String(name) }) };
    return { kind: 'ext', cmd: x.cmd, what: x.kind, code: x.code, at: x.at, foreign: i.foreign };
  });
  // "Yes, allow" (t1912): a skill by the hash the person saw (store recomputes it and refuses if the file changed in the meantime); a command by its exact text.
  // Like auto:script-ok: only the automations window has this channel (fromWindow), the model does not call it, and the "yes" lives in the computer registry, not in automation.json.
  handle('auto:perm-ok', (dir, kind, name, hash) => {
    const i = itemOf(dir);
    if (!i) return { error: i18n.t('auto.err.noItem', 'automation description not found') };
    if (kind === 'skill') {
      store.approveSkill(c.dataDir, i, String(name || ''), String(hash || ''));
      log(`${i.id}: скилл «${name}» разрешён человеком, хэш ${String(hash).slice(0, 12)}`);
    } else {
      store.approveExternal(c.dataDir, i, String(name || ''));
      log(`${i.id}: команда за пределами компьютера разрешена человеком: ${name}`);
    }
    changed();
    return { ok: true };
  });
  handle('auto:runs', (dir) => {
    const i = itemOf(dir);
    return i && !i.foreign ? store.runs(c.dataDir, i.id) : [];
  });
  handle('auto:run', async (dir, stamp) => {
    const i = itemOf(dir);
    if (!i || i.foreign || !/^[\d_-]+$/.test(String(stamp))) return { error: 'нет прогона' };
    // The result, the answer and the files are read with size limits (t527): a result .json of hundreds of MB would hang the main process.
    const { result, md, files, more } = store.readRun(path.join(store.runsOf(c.dataDir, i.id), String(stamp)));
    // If the mark did not change, do not tell the windows (t1903): otherwise the run screen re-reads on auto:changed and goes in circles.
    if (store.markSeen(c.dataDir, i.id, String(stamp))) changed();
    // The changes in the copy (t1920): whether the copy awaits a decision is judged by git, not by the result, because it could also be merged with the kermach copy command.
    let copyState = '';
    if (result && result.copy && result.copy.files && i.project) {
      const f = await require('./copy').find(i.project, i.id, String(stamp));
      copyState = 'copy' in f ? 'pending' : 'gone' in f ? 'gone' : '';
    }
    return { result: { stamp, ...result }, md, files, more, work: store.workOf(c.dataDir, i.id), copyState };
  });
  // The unmerged copies of an automation (t1920): the list for its screen, taken from git.
  handle('auto:copies', async (dir) => {
    const i = itemOf(dir);
    if (!i || i.foreign || !i.project) return { list: [] };
    return require('./copy').pendingList(i.project, i.id);
  });
  // "View changes", "Merge", "Discard" (t1920, item 20): the main process finds the copy by the number and the run; a path from the window is not accepted.
  handle('auto:copy', async (dir, stamp, what) => {
    const i = itemOf(dir);
    if (!i || i.foreign || !i.project || !/^[\d_-]+$/.test(String(stamp))) return { error: i18n.t('auto.err.noCopy', 'this run has no copy') };
    const cp = require('./copy');
    const f = await cp.find(i.project, i.id, String(stamp));
    if ('error' in f) return { error: f.error };
    if (!f.copy) return { error: i18n.t('auto.err.copyGone', 'the copy is gone: it was merged or discarded') };
    const one = f.copy;
    if (what === 'diff') return cp.diff(i.project, one);
    if (what !== 'merge' && what !== 'drop') return { error: 'не то действие' };
    const r = what === 'merge' ? await cp.merge(i.project, one) : await cp.drop(i.project, one);
    log(`копия ${one.name}: ${what === 'merge' ? 'влить' : 'выбросить'} — ${'error' in r ? `отказ: ${r.error}` : 'готово'}`);
    changed();
    return r;
  });
  handle('auto:save', async (f) => {
    let item = f.dir ? itemOf(f.dir) : null;
    if (f.dir && !item) return { error: i18n.t('auto.err.noItem', 'automation description not found') };
    const was = item ? /** @type {any} */ (item.cfg || item.raw) : null;
    const pack = !!(was && typeof was === 'object' && was.batch !== undefined);
    // A batch and an agent form are not mixed (t2139): if the description changed kind while the form was open, it is refused instead of losing the batch field.
    if (pack !== !!f.batch) return { error: i18n.t('auto.rev.changedWhile', 'the automation changed while you were reviewing it — review it again') };
    const cfg = pack ? batchCfgOf(f, was) : cfgOf(f);
    const task = pack && item ? item.task || '' : String(f.task || '');
    if (pack && item && f.on && !item.on) { const no = batchNoLimit(item); if (no) return { error: no }; }
    // Before anything is written: the form stays open as it is, and nothing is changed.
    if (f.on && !(item && item.on)) await trusted(item ? { ...item, cfg } : { id: '', dir: c.dataDir, project: String(f.project || ''), cfg });
    // An edit by the person (t1973): the hash of the approved description is updated if the files were not edited outside the window.
    if (item) store.update(item, cfg, task, i18n.t, c.dataDir);
    else { const id = store.create(c.dataDir, { project: f.project ? String(f.project) : '', cfg, task, on: !!f.on }); item = store.find(c.dataDir, id); }
    const saved = itemOf(/** @type {store.Item} */ (item).dir);
    if (!saved) return { error: i18n.t('auto.err.noItem', 'automation description not found') };
    item = saved;
    // The script file is not yet created in the description folder (t1911): write a starter with the exit codes. It will run only after the person's "yes".
    const sf = cfg.script && cfg.script.file;
    if (sf && !/[\\/]/.test(sf)) {
      const sp = store.scriptPath(item, sf);
      const tpl = scriptTemplate(/** @type {Record<string, string>} */ (store.SCRIPT_EXT)[path.extname(sp).toLowerCase()] || '');
      if (tpl) try { store.createOnce(sp, tpl); } catch (e) { log(`заготовка скрипта не записана: ${e instanceof Error ? e.message : e}`); }
    }
    // An agent's edit (t1915) or one made outside the window (t1973): only "Enable" on the "was and now" screen enables it; saving the form leaves it switched off.
    // A batch that was not confirmed here (t2141) is the same: the screen with the price enables it.
    const alien = pack && (item.foreign || item.agent === 'foreign');
    const held = (!!item.agent || alien) && !!f.on;
    // The number is taken by an own one (a project copy): setOn moves the folder to a new number, so look up by number and not by the old folder.
    if (!held && !!f.on !== item.on) {
      const moved = store.find(c.dataDir, store.setOn(c.dataDir, item, !!f.on));
      // The folder was removed in the middle of saving: there is nothing to look for.
      if (!moved) return { error: i18n.t('auto.err.noItem', 'automation description not found') };
      item = moved;
    }
    item = /** @type {store.Item} */ (itemOf(item.dir) || item);
    // One that came with the project folder and is not enabled here has no Scheduler task, and its number may belong to an own one, so schedulePut would switch that one off (t472).
    const put = item.foreign ? '' : await inQueue(() => schedulePut(item));
    const warn = [put, held ? (alien ? i18n.t('auto.rev.needLookForeign', 'the batch came with the project folder — first review what it will send and what it costs') : item.agent === 'outside' ? i18n.t('auto.rev.needLookOutside', 'the description was changed outside the window — review "before — after" first') : i18n.t('auto.rev.needLook', 'an agent changed this automation — review "before — after" first')) : ''].filter(Boolean).join('; ');
    watch();
    changed();
    return { ok: true, dir: item.dir, warn };
  });
  /**
   * Is the script a ready script of a built-in template (t2111)? A file with the same name as the template's and byte-for-byte the same text gives the template name in the person's language, otherwise ''.
   * The comparison is here, in the main process: the window gets only the result. The bytes are read from disk again and compared with the text the screen will show.
   * @param {any} s the answer of store.scriptState
   */
  function tplOf(s) {
    if (!s || s.kind !== 'file' || !s.path) return '';
    let buf;
    try { buf = fs.readFileSync(s.path); } catch { return ''; }
    if (buf.toString('utf8') !== s.text) return '';
    const name = path.basename(s.path).toLowerCase();
    const t = templates.ALL.find((x) => x.script && x.script.file.toLowerCase() === name && buf.equals(Buffer.from(x.script.text, 'utf8')));
    return t ? i18n.t(`auto.tmpl.${t.id}.name`, t.name) : '';
  }
  // An agent's edit (t1915, item 16): "was and now" and "Review and enable". The hash is that of what the person saw; if the agent edited it again, it is refused.
  handle('auto:review', (dir) => {
    const i = itemOf(dir);
    if (!i) return { error: i18n.t('auto.err.noItem', 'automation description not found') };
    const rv = store.review(c.dataDir, i);
    if (!rv) return { error: i18n.t('auto.rev.none', 'no agent changed this automation — nothing to review') };
    // The four-line retelling (t2110) comes from the same function as kermach auto (cli.summaryLines): one source of text.
    // The language is i18n.t on every request: the person may have changed the language while the window was open.
    const cfg = i.cfg;
    const sum = cfg ? require('./cli').summaryLines(i18n.t, cfg, i.task || '', { project: i.project, on: false, id: i.id }) : [];
    // Paid (t2110): not a script without a model and not codex; the price per run and per month is shown by the button.
    const paid = !!cfg && !(cfg.script && !cfg.script.agent) && cfg.agent !== 'codex';
    // The script at the moment of showing (t2110): "Allow and enable" sends this hash to auto:script-ok; if the file changed while the person was reading, it is refused.
    const s = cfg && cfg.script ? store.scriptState(c.dataDir, i) : null;
    const script = s ? { kind: s.kind, runner: s.runner, path: s.path, outside: !!s.outside, text: s.text, hash: s.hash, code: s.code, error: s.error, net: s.net, tpl: s.error ? '' : tplOf(s) } : null;
    // A batch (t2139): what the person pays for, in full, before the "yes".
    return { ...rv, sum, paid, script, batch: cfg && /** @type {any} */ (cfg).batch ? batchFull(i) : null };
  });
  handle('auto:review-ok', async (dir, hash) => {
    const i = itemOf(dir);
    if (!i) return { error: i18n.t('auto.err.noItem', 'automation description not found') };
    { const no = batchNoLimit(i); if (no) return { error: no }; }
    await trusted(i);
    const nid = store.approveReview(c.dataDir, i, String(hash || ''));
    log(`${i.id}: правка агента просмотрена человеком и включена, хэш ${String(hash).slice(0, 12)}`);
    // The number was taken by an own one (a project copy, t2141), so the folder moved to a new number.
    const moved = store.find(c.dataDir, nid);
    const now = (moved && itemOf(moved.dir)) || itemOf(i.dir) || i;
    const warn = await inQueue(() => schedulePut(now));
    watch();
    changed();
    return { ok: true, dir: now.dir, warn };
  });
  // Ready-made templates (t1913, item 17): the list in the person's language and creation with one button. An automation from a template is created switched off:
  // the person enables it after reading the task and the permissions. It has no Scheduler task until it is enabled (auto:toggle creates it).
  // All groups (t1914): the six "for everyone" and WordPress; a switch on the templates screen chooses the group.
  handle('auto:templates', () => templates.list(i18n.t, '*'));
  handle('auto:from-template', (id, project) => {
    const x = templates.byId(String(id || ''));
    if (!x) return { error: i18n.t('auto.tmpl.unknown', 'template not found') };
    const proj = project ? String(project) : '';
    if (x.project && !proj) return { error: i18n.t('auto.tmpl.needProject', 'this template needs a project folder: choose a project') };
    if (proj && !projectsOf(c.dataDir).some((p) => path.resolve(p.path).toLowerCase() === path.resolve(proj).toLowerCase())) return { error: i18n.t('auto.tmpl.noProject', 'project not found in the project list') };
    const one = templates.list(i18n.t).find((t) => t.id === x.id);
    /** @type {any} */
    const cfg = JSON.parse(JSON.stringify(x.cfg));
    cfg.name = one ? one.name : x.name;
    // A repeat with a start date (every N hours, once) starts from today.
    if (cfg.repeat && (cfg.repeat.kind === 'hours' || cfg.repeat.kind === 'once') && !cfg.repeat.date) { const d = new Date(); cfg.repeat.date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
    const nid = store.create(c.dataDir, { project: proj, cfg, task: one ? one.task : x.task, on: false });
    const item = store.find(c.dataDir, nid);
    if (!item) return { error: i18n.t('auto.err.noItem', 'automation description not found') };
    if (x.script) store.createOnce(store.scriptPath(item, x.script.file), x.script.text);
    watch();
    changed();
    return { ok: true, dir: item.dir };
  });
  handle('auto:toggle', async (dir, on) => {
    const i = itemOf(dir);
    if (!i) return { error: i18n.t('auto.err.noItem', 'automation description not found') };
    if (on) { const no = batchNoLimit(i); if (no) return { error: no }; }
    if (on) await trusted(i);
    const id = store.setOn(c.dataDir, i, !!on);
    const now = store.find(c.dataDir, id);
    // The description was removed between the lookup and the write (t1202): without this check the window would get a TypeError about null.
    if (!now) return { error: i18n.t('auto.err.noItem', 'automation description not found') };
    const warn = await inQueue(() => schedulePut(/** @type {store.Item} */ (itemOf(now.dir)) || now));
    watch();
    changed();
    return { ok: true, dir: now.dir, warn };
  });
  handle('auto:delete', async (dir) => {
    const i = itemOf(dir);
    if (!i) return { error: i18n.t('auto.err.noItem', 'automation description not found') };
    if (!i.foreign) {
      let r = await inQueue(() => schedule.drop(i.id, run));
      if (r.code !== 0) { const o = await inQueue(() => schedule.drop(i.id, run, schedule.OLD_FOLDER)); if (o.code === 0) r = o; } // a task that has not been moved yet (t1305)
      if (r.code !== 0) log(`задача ${i.id} не удалена из Планировщика: код ${r.code}, ${r.out}`);
    }
    store.remove(c.dataDir, i);
    changed();
    return { ok: true };
  });
  handle('auto:login', (project, url) => {
    const b = require('./browser');
    const proj = String(project || '');
    if (proj && !projectsOf(c.dataDir).some((p) => path.resolve(p.path).toLowerCase() === path.resolve(proj).toLowerCase())) return { error: i18n.t('auto.err.loginProject', 'project not found in the project list') };
    if (!b.goodUrl(url)) return { error: i18n.t('auto.err.loginUrl', 'a full http:// or https:// address without spaces is needed') };
    const h = b.holder(c.dataDir);
    if (h) return { error: i18n.t('auto.err.loginBusy', 'the automations browser is busy right now ({what}) — try again when it is free', { what: String(h.what || '') }) };
    loginNow(proj, String(url));
    return { ok: true };
  });
  handle('auto:run-now', async (dir) => {
    const i = itemOf(dir);
    if (!i || i.foreign) return { error: i18n.t('auto.err.noItem', 'automation description not found') };
    if (i.error) return { error: i.error };
    await trusted(i);
    if (await store.runningAsync(c.dataDir, i.id)) return { error: 'прогон уже идёт' };
    runNow(i.id);
    return { ok: true };
  });
  // "Stop" (t1903, item 14): a request to the run is a stop file in the run folder; the run kills claude as a tree and writes "stopped by you".
  // If the run did not exit by itself within STOP_WAIT_MS (it hung), we kill its process tree and write the result for it.
  handle('auto:stop', async (dir) => {
    const i = itemOf(dir);
    if (!i || i.foreign) return { error: i18n.t('auto.err.noItem', 'automation description not found') };
    // Checking the process number without a cache (t1940, d636): the run may have died without releasing the lock, and Windows may have given its number to another program.
    // PowerShell runs in the background (t2043): the main thread does not wait for it.
    const ls = await store.lockStateAsync(c.dataDir, i.id, true);
    const now = ls && ls.run;
    if (!ls || !now || !/^[\d_-]+$/.test(now.stamp)) return { error: 'прогон не идёт' };
    const out = path.join(store.runsOf(c.dataDir, i.id), now.stamp);
    // A run on a key was killed by the window (t1947, finding 2 of review t1931): its money reserve becomes a row without a price in the "Credits" journal and counts toward the limit by budget.
    // If the run managed to write its own row, the reserve is already gone and settle writes nothing. Returns the costEstimate result field, or {}.
    const settleHold = (/** @type {string} */ kind) => {
      try {
        const e = spend.settle(c.dataDir, i.id, now.stamp, kind, 300);
        if (e === null) return {};
        log(`прогон ${i.id} ${now.stamp}: резерв $${e} записан в журнал расхода строкой без цены`);
        return { costEstimate: e };
      } catch (err) { log(`прогон ${i.id} ${now.stamp}: резерв денег не закрыт: ${err instanceof Error ? err.message : err}`); return {}; }
    };
    /** The process number is not ours or not recognised: we do not kill the process, the run is dead; we kill the job by name as before, write a "failure" result with the reason and release the lock. @param {'no'|'unknown'} st */
    const orphan = (st) => {
      const say = require('./lang').sayer(c.dataDir);
      const error = st === 'no'
        ? say('auto.why.pidReused', 'the run broke off without releasing its lock: its process number {pid} now belongs to another program — not killing it', { pid: now.pid })
        : say('auto.why.pidUnknown', 'treating the run as broken off: Windows did not tell when process {pid} started — not killing it, it may be another program', { pid: now.pid });
      log(`прогон ${i.id} ${now.stamp}: «Стоп» — процесс ${now.pid} не опознан как прогон (${st}), не гашу; замок снят, итог «сбой»`);
      killJob(jobName(i.id, now.stamp), (why) => {
        if (why) log(`прогон ${i.id} ${now.stamp}: задание процессов не погашено (${why})`);
        const res = path.join(out, 'итог.json');
        try { store.folder(out); } catch {}
        const est = settleHold('error');
        if (!fs.existsSync(res)) try { store.writeAtomic(res, JSON.stringify({ stamp: now.stamp, start: now.start, end: new Date().toISOString(), exit: 1, status: 'error', error, costUnknown: true, ...est }, null, 2)); } catch {}
        try { fs.unlinkSync(path.join(store.runsOf(c.dataDir, i.id), 'running.json')); } catch {}
        changed();
      });
    };
    if (ls.state !== 'yes') { orphan(ls.state); return { ok: true }; }
    store.writeAtomic(path.join(out, STOP_FILE), new Date().toISOString());
    log(`прогон ${i.id} ${now.stamp}: «Стоп», pid ${now.pid}`);
    setTimeout(async () => {
      const still = await store.runningAsync(c.dataDir, i.id);
      if (!still || still.pid !== now.pid || still.stamp !== now.stamp) return;
      log(`прогон ${i.id} ${now.stamp} не вышел за ${STOP_WAIT_MS / 1000} с после «Стоп» — гашу деревом, pid ${now.pid}`);
      // First the run's process job (t1935, d873): it also holds a detached grandchild whose parent has already exited, which taskkill /T does not see.
      // If there is no job (the run could not create it), the old way: kill the tree by the run's pid.
      const written = () => {
        const res = path.join(out, 'итог.json');
        // The answer is like that of an ordinary "Stop" (d874): what was done along the way, and the line "stopped by you".
        const ans = path.join(out, 'ответ.md');
        if (!fs.existsSync(ans)) try {
          let live = ''; try { live = fs.readFileSync(path.join(out, LIVE_FILE), 'utf8'); } catch {}
          store.writeAtomic(ans, `${live}\n\n— ${require('./lang').sayer(c.dataDir)('auto.ans.cancelled', 'stopped by you')}\n`);
        } catch (e) { log(`прогон ${i.id} ${now.stamp}: ответ.md не записан: ${e instanceof Error ? e.message : e}`); }
        const est = settleHold('interrupted');
        if (!fs.existsSync(res)) try { store.writeAtomic(res, JSON.stringify({ stamp: now.stamp, start: now.start, end: new Date().toISOString(), exit: 1, status: 'cancelled', costUnknown: true, ...est }, null, 2)); } catch {}
        try { fs.unlinkSync(path.join(store.runsOf(c.dataDir, i.id), 'running.json')); } catch {}
        changed();
      };
      killJob(jobName(i.id, now.stamp), async (why) => {
        if (!why) { log(`прогон ${i.id} ${now.stamp}: задание процессов погашено`); written(); return; }
        // Before killing by number, check again without a cache (t1940): in 15 s the run may have died and given up its number.
        const again = await store.lockStateAsync(c.dataDir, i.id, true);
        if (!again || again.run.pid !== now.pid || again.run.stamp !== now.stamp) { log(`прогон ${i.id} ${now.stamp}: задание процессов не погашено (${why}), процесс уже вышел`); written(); return; }
        if (again.state !== 'yes') { log(`прогон ${i.id} ${now.stamp}: задание процессов не погашено (${why})`); orphan(again.state); return; }
        log(`прогон ${i.id} ${now.stamp}: задание процессов не погашено (${why}) — гашу деревом, pid ${now.pid}`);
        execFile(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe'), ['/pid', String(now.pid), '/T', '/F'], { windowsHide: true, timeout: 10000 }, written);
      });
    }, STOP_WAIT_MS);
    return { ok: true };
  });
  // "Continue" (t1904, the automation functions spec, item 13): the run's conversation continues in a Claude tab in the project window, with the rights of an ordinary tab
  // but always with confirmations (ask): the conversation may hold text from foreign sites with planted commands.
  // A shared automation (t1937, d867): the window is the project from which the automations window was opened (filter), and the tab folder is the run's work folder in the program data
  // (openAutoContinue is the only exception to checkExtra, with a check of the real path). If the window was opened from "Projects" there is no project: it is refused with a hint.
  handle('auto:continue', async (dir, stamp) => {
    const i = itemOf(dir);
    if (!i || i.foreign || !/^[\d_-]+$/.test(String(stamp))) return { error: 'нет прогона' };
    // The window folder goes through dir-alive (t1300): a dead network path does not hold the main process. A project automation goes as before, without this check.
    const at = i.project || filter;
    if (!i.project && (!filter || !require('../../dist/main/dir-alive').ok(filter))) return { error: i18n.t('auto.resumeNoWindow', 'Open Automations from a project window: the shared automation\'s conversation will continue in a tab of that window') };
    if ((await store.runningAsync(c.dataDir, i.id))?.stamp === String(stamp)) return { error: 'прогон ещё идёт' };
    const { result } = store.readRun(path.join(store.runsOf(c.dataDir, i.id), String(stamp)));
    const session = result && typeof result.session === 'string' ? result.session : '';
    if (!session) return { error: 'у прогона нет разговора claude' };
    const projects = require('../../dist/main/projects');
    const data = projects.load(c.dataDir, { log });
    const p = projects.remember(c.dataDir, data, at);
    /** @type {any} */
    const cc = c;
    if (typeof cc.openProject === 'function') cc.openProject(p); else require('../../dist/main/project-window').open(cc, p);
    const title = `${String(i.cfg && i.cfg.name || i.id).slice(0, 40)} · ${String(stamp)}`.slice(0, 64); // the whole run number (d877): 40 + 3 + 20 characters fit into 64
    const terms = require('../../dist/main/terminals');
    const work = i.project ? '' : store.workOf(c.dataDir, i.id);
    const r = i.project ? await terms.openFromPlugin(p, { kind: 'claude', resume: session, ask: true, title, focus: false }, { core: true })
      : await terms.openAutoContinue(p, { dir: work, resume: session, title });
    if ('error' in r) { log(`«Продолжить» ${i.id} ${stamp}: ${r.error}`); return { error: r.error }; }
    require('../../dist/main/project-window').showTab(p.id, r.session.sid);
    log(`«Продолжить» ${i.id} ${stamp}: разговор ${session} во вкладке ${r.session.sid} ${i.project ? `проекта ${p.path}` : `окна проекта ${p.path}, папка ${work}`}, с подтверждениями`);
    return { ok: true };
  });
  // "New" is a single field (t2115, the owner's words of 22.11: the window for creating a new automation is just an input field for a prompt to the model).
  // The person's text goes to a claude tab together with the instruction kermach auto guide, the same text the command prints (cli.GUIDE and the key auto.cli.guide).
  // The path is like "Continue" (t1904, t1937): a project automation uses the window of that project; a shared one uses the window of the project from which "Automations" was opened (filter), otherwise a refusal line.
  // The tab is terminals.openAgentTask, like the copy agents (git/multi): a long task will be written as the file .kermach\prompts\agent-*.md.
  handle('auto:compose', async (text, project) => {
    const words = String(text || '').trim();
    if (!words) return { error: i18n.t('auto.compose.empty', 'Write what the automation should do and when') };
    if (words.length > 4000) return { error: i18n.t('auto.compose.long', 'Too long: up to 4000 characters. The agent will ask for details itself') };
    const want = String(project || '');
    const key = (/** @type {string} */ x) => path.resolve(x).toLowerCase();
    const hit = want ? projectsOf(c.dataDir).find((p) => key(p.path) === key(want)) : null;
    if (want && !hit) return { error: i18n.t('auto.compose.noProject', 'This project is not in the app’s list') };
    const own = hit ? hit.path : '';
    const at = own || filter;
    if (!own && (!filter || !dirAlive.ok(filter))) return { error: i18n.t('auto.compose.noWindow', 'The agent creates a shared automation in a tab of a project window. Open Automations from any project window, or pick a project in the “Where it works” field') };
    const say = store.sayOf(c.dataDir);
    const where = own
      ? i18n.t('auto.compose.taskProject', 'The automation is for this project: {path}.', { path: own })
      : i18n.t('auto.compose.taskShared', 'The automation is shared, not for a project: create it with the --shared flag. The exception is a batch (--batch): it cannot be shared because it reads the files of one project. If a batch fits, do not create it: explain this to the person in plain words and suggest they choose a project.');
    const task = [
      i18n.t('auto.compose.taskHead', 'The person asks you to create a Kermach automation. Their words:'),
      `«${words}»`,
      '',
      where,
      i18n.t('auto.compose.taskHow', 'Follow the instructions below — this is the text of the kermach auto guide command: ask the person questions, sum up what you will create, and create it with kermach auto new.'),
      i18n.t('auto.compose.taskSelf', 'Do the work yourself, do not start subagents: neither background nor regular ones. Do not end your turn with “waiting”: end it with a question to the person or with the created automation.'),
      '',
      '---',
      say('auto.cli.guide', require('./cli').GUIDE),
    ].join('\n');
    const projects = require('../../dist/main/projects');
    const data = projects.load(c.dataDir, { log });
    const p = projects.remember(c.dataDir, data, at);
    /** @type {any} */
    const cc = c;
    if (typeof cc.openProject === 'function') cc.openProject(p); else require('../../dist/main/project-window').open(cc, p);
    const r = await require('../../dist/main/terminals').openAgentTask(p, 'claude', task);
    if ('error' in r) { log(`«Создать с агентом»: ${r.error}`); return { error: r.error }; }
    require('../../dist/main/project-window').showTab(p.id, r.session.sid);
    log(`«Создать с агентом»: задание ${task.length} знаков во вкладке ${r.session.sid} окна проекта ${p.path}${own ? '' : ', автоматизация общая'} (${r.how})`);
    return { ok: true, project: p.path };
  });
  // "Open the result" of a batch (t2139): the main process builds the path from the run record; the file must lie in the project's .kermach\batch (a link pointing outside is refused).
  handle('auto:batch-open', async (dir, stamp) => {
    const i = itemOf(dir);
    const none = { error: i18n.t('auto.bt.noFile', 'There is no result file: the batch folder was deleted or moved') };
    if (!i || i.foreign || !i.project || !/^[\d_-]+$/.test(String(stamp))) return none;
    if (!require('../../dist/main/dir-alive').ok(i.project)) return none;
    const { result } = store.readRun(path.join(store.runsOf(c.dataDir, i.id), String(stamp)));
    const pack = result && result.batch && typeof result.batch.pack === 'string' ? result.batch.pack : '';
    if (!pack || /[\\/:]|^\.+$/.test(pack)) return none;
    const base = path.join(i.project, require('../credits/batch').DIR);
    const file = path.join(base, pack, 'итог.md');
    try {
      if (!fs.statSync(file).isFile()) return none;
      const rel = path.relative(fs.realpathSync(i.project), fs.realpathSync(file));
      if (path.isAbsolute(rel) || rel !== path.relative(i.project, file)) return none;
    } catch { return none; }
    const bad = await shell.openPath(file);
    // If there is no program for .md, the batch folder is opened.
    if (bad) await shell.openPath(path.dirname(file));
    return { ok: true, path: file };
  });
  handle('auto:folder', (dir, stamp) => {
    const i = itemOf(dir);
    if (!i || i.foreign) return { error: i18n.t('auto.err.noItem', 'automation description not found') };
    const d = stamp && /^[\d_-]+$/.test(String(stamp)) ? path.join(store.runsOf(c.dataDir, i.id), String(stamp)) : store.workOf(c.dataDir, i.id);
    store.folder(d);
    shell.openPath(d);
    return { ok: true, path: d };
  });
}

/**
 * The automations window's own commands (auto:list, auto:save, …), filled by register: their sender check is fromWindow, not the bridge's
 * (main\plugin-bridge.js own), so the bridge passes the IPC event. @type {Map<string, (e: any, ...a: any[]) => any>}
 */
const windowCmds = new Map();

/**
 * The program exits (t475): stop the schtasks launch thread, which kills schtasks and its descendants as a tree, and the exit waits for that through settle().
 * will-quit in main\main.js calls it before settle(): an own will-quit handler here would come after it, and nobody would wait for its stop.
 */
function stop() { if (ex) ex.stop(); require('./events').stop(); }

/**
 * The count and the window for "Projects" and the project window's row (side.js): a core part behind plugin:call (docs/main-design.md §8.3), which main
 * registers after register (main\project-window.js, main\projects-window.js): plugin.call('automations', 'auto:summary', project) and
 * plugin.call('automations', 'auto:open', { project }). The bridge checks the sender by the old channel name, as sender.allowed did here.
 * The window's own commands are the part's too (own): the automations window calls them, checked by fromWindow.
 */
const core = {
  // Read by main\plugin-bridge.js registerCore, which main calls after register: the window's commands are there by then, as their channels were.
  get cmds() { return ['auto:summary', 'auto:open', ...windowCmds.keys()]; },
  get own() { return [...windowCmds.keys()]; },
  /** @param {string} cmd @param {any[]} args @param {{ event?: any }} from */
  handle: (cmd, args, from) => {
    const fn = windowCmds.get(cmd);
    if (fn) return fn(from.event, ...args);
    const [x] = args;
    // If the plugin is switched off in "Settings" there is no button in "Projects"; the Scheduler tasks stay.
    if (cmd === 'auto:summary') return settings.pluginOn('automations', true) ? summary(String(x || '')) : { off: true };
    open(String((x && x.project) || ''));
    return { ok: true };
  },
  /** @param {{ sharedPage: (wc: Electron.WebContents) => boolean }} host */
  attach: (host) => { sharedPage = host.sharedPage; },
};

module.exports = { register, core, open, summary, command, stop, pollDir };
