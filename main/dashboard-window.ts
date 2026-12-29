// The Dashboard window (t1402, lanes t1472, the dashboard-lanes spec): pinned projects grouped into state lanes. One window per program, like the Tasks window.
// It opens with the Dashboard button of the Projects window (plugin.call('dashboard', 'dashboard:open'), a core part behind plugin:call). A project node holds the phase, the percentage, what is being done now, the agents from the daemon,
// and the last work; where each comes from is in plugins\dashboard\collect.js. A click on a card opens the project window (ctx.openProject),
// a click on an agent opens the project window on its tab (dashboard:tab → project-window.showTab).
// While the window is open, data is collected every POLL_MS; project files are read only when their mtime changed (collect.js),
// and only asynchronously (t2038): the main thread is free while the board is read; a new collection waits for the previous one to end.
// Agents are the daemon's tab list from the same client as in the Projects window (link.onClient); its events only ask for an earlier rebuild.
// Nodes reach the window already grouped by lane (t1471, collect.order): the lane, how many are in it, a permission, a question, a command, the start of an answer, agents with the tab id.
import { BrowserWindow } from 'electron';
import fs from 'fs';
import path from 'path';
import { TARGETS } from './paths.ts';
import { fileURLToPath } from 'url';
import * as settings from './settings.ts';
import * as i18n from './i18n.ts';
import * as winIcon from './win-icon.ts';
import * as projects from './projects.ts';
import * as alive from './dir-alive.ts';
import { kindOf, shownTitle } from './tab-look.ts';
import * as catalog from './agents.ts';
import { isHushed, onHush } from './sound.ts';
import * as collect from '../plugins/dashboard/collect.js';
import { emit } from './ipc/adapter.ts';

const DIR = TARGETS.dashboard;
const PAGE = path.join(DIR, 'window.html');
const PRELOAD = path.join(DIR, 'preload.cjs');
const POLL_MS = 5000;
/** A daemon event rebuilds the data no sooner than this long after the previous collection. */
const MIN_MS = 3000;

type Ctx = {
  dataDir: string;
  log: (m: string) => void;
  daemon: Promise<import('./daemon-wire.ts').DaemonClient>;
  data?: import('./projects').ProjectsData;
  openProject?: (p: import('./projects').Project) => void;
  showTab?: (id: string, sid: string) => void;
  link?: { onClient: (fn: (d: import('./daemon-wire.ts').DaemonClient) => void) => void };
  isOpen?: (id: string) => boolean;
};
let ctx: Ctx | null = null;
let win: BrowserWindow | null = null;
let client: import('./daemon-wire.ts').DaemonClient | null = null;
let timer: NodeJS.Timeout | null = null;
let lastAt = 0;
let sig = '';

const log = (m: string) => {
  if (ctx) ctx.log(`дашборд: ${m}`);
};

/** The project list: shared across the process, or from disk. */
function dataOf() {
  const c = ctx as Ctx;
  return c.data || projects.load(c.dataDir, { log: c.log });
}

/** A tab's command or reply (t1469): { text, at } with the time in ms, or null. */
function talkOf(x: any): import('../plugins/dashboard/collect').Talk | null {
  if (!x || typeof x.text !== 'string' || !x.text) return null;
  const at = typeof x.at === 'number' ? x.at : Date.parse(x.at || '') || 0;
  return typeof x.ask === 'string' && x.ask ? { text: x.text, at, ask: x.ask } : { text: x.text, at };
}

/** The daemon's live tabs by project id. */
async function tabsByProject(): Promise<Map<string, import('../plugins/dashboard/collect').Tab[]>> {
  const out: Map<string, import('../plugins/dashboard/collect').Tab[]> = new Map();
  if (!client) return out;
  try {
    for (const s of (await client.request('list')).sessions) {
      if (!s.project) continue;
      const id = projects.projectId(s.project);
      let kind = kindOf(s);
      const agent = kind === 'claude' || kind === 'codex' || kind.startsWith('agent:');
      // An agent started by hand in a plain terminal (t406) counts as an agent while it runs.
      if (!agent) kind = catalog.runningIn(s.sid) || 'shell';
      const at = Date.parse(s.stateAt || '') || Date.parse(s.createdAt || '') || 0;
      const list = out.get(id) || [];
      // AskUserQuestion arrives as a PermissionRequest (t1483): it is a question, not a permission, and the question text is in question.
      const req =
        s.hook && s.hook.event === 'PermissionRequest' && s.hook.tool
          ? { tool: String(s.hook.tool), what: String(s.hook.what || '') }
          : null;
      const perm = req && req.tool !== 'AskUserQuestion' ? req : null;
      const question = req && !perm ? req.what : '';
      list.push({
        sid: String(s.sid || ''),
        kind,
        title: shownTitle(s),
        state: String(s.state || ''),
        at,
        hidden: !!(s.meta && s.meta.hidden),
        unseen: !!s.unseen,
        hushed: isHushed(s.sid),
        perm,
        question,
        prompt: talkOf(s.prompt),
        reply: talkOf(s.reply),
      });
      out.set(id, list);
    }
  } catch (e) {
    log(`список вкладок не получен: ${String(e)}`);
  }
  return out;
}

/**
 * t2055 (d1001): whether the project folder exists, without a synchronous existsSync in the main thread: a local one through fs.promises.access,
 * a network one as before, the dir-alive answer from the cache (rechecked in the background).
 */
async function aliveAsync(p: string) {
  if (!p) return false;
  if (alive.isNet(p) && process.versions.electron) return alive.ok(p);
  try {
    await fs.promises.access(p);
    return true;
  } catch {
    return false;
  }
}

/** The nodes of pinned projects in the order of the Projects window. */
async function listAll() {
  lastAt = Date.now();
  const d = dataOf();
  const tabs = await tabsByProject();
  // Whether the project window is open (t1507): the same list of windows as for sounds and notifications (project-window.windowFor); probes substitute isOpen.
  const c = ctx as Ctx;
  const isOpen =
    c.isOpen ||
    ((id: string) => {
      const w = require('./project-window').windowFor(id);
      return !!w && !w.isDestroyed();
    });
  // Project files are read asynchronously (t2038): reading the board synchronously held the main thread for up to 24 s.
  const nodes = collect.order(
    await Promise.all(
      d.projects
        .filter((p) => p.pinned)
        .map(async (p) => collect.nodeOf(p, tabs.get(p.id) || [], await aliveAsync(p.path), isOpen(p.id))),
    ),
  );
  return { nodes, daemon: !!client, at: lastAt };
}

/** Collect and give to the window if something changed. If a newer collection has started (gen), this one's result is not delivered. */
async function push(my: number = gen) {
  if (!win || win.isDestroyed()) return;
  const all = await listAll();
  if (my !== gen) return;
  const s = JSON.stringify(all.nodes) + all.daemon;
  if (s === sig || !win || win.isDestroyed()) return;
  sig = s;
  // The window's own preload gives it to the page's onChanged (docs/main-design.md §8.3: an event of the plugin behind plugin:event).
  emit(win.webContents, 'plugin:event', { id: 'dashboard', event: 'changed', payload: all });
}

/** A collection is running (t2038): on a slow disk it takes seconds, so we do not start a second at once; we remember and collect afterwards.
 * busyAt - when it started (0 means none is running); gen - the collection number: an old one's result does not reach the window. */
let busyAt = 0;
let again = false;
let gen = 0;
/** A collection longer than this counts as stuck (the daemon's list has no reply timeout): the next one starts without it.
 * The timeout is checked by a timer armed when a collection was requested during the previous one (a daemon event, a new window); without such requests
 * a stuck collection holds the window, as before t2038. */
const STUCK_MS = 60000;

function poll() {
  if (timer) clearTimeout(timer);
  timer = null;
  if (!win || win.isDestroyed()) return;
  if (busyAt && Date.now() - busyAt < STUCK_MS) {
    again = true;
    timer = setTimeout(poll, STUCK_MS - (Date.now() - busyAt));
    return;
  }
  if (busyAt) log(`сборка идёт дольше ${STUCK_MS / 1000} с — начинаю новую`);
  const my = ++gen;
  busyAt = Date.now();
  void push(my)
    .catch((e) => log(`сборка: ${String(e)}`))
    .then(() => {
      if (my !== gen) return;
      busyAt = 0;
      if (!win || win.isDestroyed()) return;
      if (again) {
        again = false;
        soon();
        return;
      }
      timer = setTimeout(poll, POLL_MS);
    });
}

/** A daemon event: rebuild ahead of schedule, but no more often than MIN_MS. */
function soon() {
  if (!win || win.isDestroyed()) return;
  const wait = Math.max(0, MIN_MS - (Date.now() - lastAt));
  if (timer) clearTimeout(timer);
  timer = setTimeout(poll, wait);
}

/** A call from the Dashboard window: the main frame of our page. */
function fromWindow(e: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent, channel: string) {
  const frame = e.senderFrame;
  const url = frame ? String(frame.url) : '';
  let file = '';
  try {
    file = fileURLToPath(new URL(url));
  } catch {
    // nothing to do, as before
  }
  if (
    win &&
    !win.isDestroyed() &&
    e.sender === win.webContents &&
    frame === e.sender.mainFrame &&
    file &&
    path.relative(PAGE, file) === ''
  )
    return true;
  log(`вызов ${channel} отклонён (не окно «Дашборд», ${e.sender.getType()} ${e.sender.id}): ${url.slice(0, 300)}`);
  return false;
}

/** Open the window or raise the open one. */
function open(o: { show?: boolean } = {}) {
  if (win && !win.isDestroyed()) {
    if (win.isMinimized()) win.restore();
    if (o.show !== false) {
      win.show();
      win.focus();
    }
    return win;
  }
  win = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 420,
    minHeight: 360,
    show: false,
    frame: false,
    backgroundColor: settings.background(),
    title: i18n.t('dashboard.title', 'Kermach — Dashboard'),
    ...winIcon.option('dashboard'),
    webPreferences: { preload: PRELOAD, contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  const w = win;
  // Its own icon and its own taskbar button (t2116).
  winIcon.dress(w, 'dashboard');
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  w.webContents.on('will-navigate', (ev) => ev.preventDefault());
  if (o.show !== false) w.once('ready-to-show', () => w.show());
  w.on('closed', () => {
    if (win === w) {
      win = null;
      sig = '';
      if (timer) clearTimeout(timer);
      timer = null;
    }
  });
  w.webContents.setZoomFactor(settings.get().uiZoom / 100);
  void w.loadFile(PAGE);
  log('окно открыто');
  sig = '';
  poll();
  return w;
}

/** Handlers, once per process. */
function register(c: Ctx) {
  if (ctx) return;
  ctx = c;

  const wire = (d: import('./daemon-wire.ts').DaemonClient) => {
    client = d;
    // hook is a new command, a reply or a permission request (t1469), seen means the tab was opened (t1470): the card changes even without a state change.
    for (const ev of ['created', 'exit', 'updated', 'state', 'hook', 'seen']) d.on(ev, soon);
    d.on('close', () => {
      if (client === d) client = null;
      soon();
    });
    soon();
  };
  onHush(soon);
  if (c.link) c.link.onClient(wire);
  else c.daemon.then(wire, () => {});
  // The window's language, theme and title buttons: pluginWin:look, pluginWin:dict, pluginWin:win (main\plugin-windows.js, docs/main-design.md §8.3),
  // checked by fromWindow under the old channel names, as the window's own channels were.
  (require('./plugin-windows') as typeof import('./plugin-windows.ts')).add('dashboard', {
    kind: 'pluginWindow',
    owns: (wc) => !!win && !win.isDestroyed() && wc === win.webContents,
    check: fromWindow,
    names: { look: 'dashboard:look', dict: 'dashboard:dict', win: 'dashboard:win' },
    act: (what) => {
      if (!win) return;
      if (what === 'min') win.minimize();
      else if (what === 'max') {
        if (win.isMaximized()) win.unmaximize();
        else win.maximize();
      } else if (what === 'close') win.close();
    },
  });
  /**
   * The window's own calls: commands of the core part whose sender check is fromWindow, not the bridge's (own): the window's preload calls
   * plugin:call('dashboard', 'dashboard:list') and so on (plugins\dashboard\preload.cjs), and the bridge hands over the IPC event itself.
   */
  const mine: Map<string, (e: any, ...a: any[]) => any> = new Map();
  mine.set('dashboard:list', async (e) =>
    fromWindow(e, 'dashboard:list') ? listAll() : { error: 'вызов не из окна «Дашборд»' },
  );
  // A click on a node opens the project window. The id must be that of a pinned project from the list.
  mine.set('dashboard:project', (e, id) => {
    if (!fromWindow(e, 'dashboard:project')) return { error: 'вызов не из окна «Дашборд»' };
    const d = dataOf();
    const p = d.projects.find((x) => x.id === id && x.pinned);
    if (!p) {
      log(`щелчок по проекту ${String(id).slice(0, 80)}: такого закреплённого нет`);
      return { error: i18n.t('dashboard.err1', 'no such project') };
    }
    if (!fs.existsSync(p.path)) {
      log(`щелчок по проекту ${p.path}: нет папки`);
      return { error: i18n.t('dashboard.err2', 'the project folder is missing') };
    }
    projects.remember(c.dataDir, d, p.path);
    log(`открываю проект ${p.path}`);
    if (c.openProject) c.openProject(p);
    return { ok: true };
  });
  // A click on an agent (t1472) opens the project window and its tab. The tab must be a live visible agent tab of this project at the daemon.
  mine.set('dashboard:tab', async (e, id, sid) => {
    if (!fromWindow(e, 'dashboard:tab')) return { error: 'вызов не из окна «Дашборд»' };
    const d = dataOf();
    const p = d.projects.find((x) => x.id === id && x.pinned);
    if (!p) {
      log(`щелчок по агенту ${String(id).slice(0, 80)}: такого закреплённого проекта нет`);
      return { error: i18n.t('dashboard.err3', 'no such project') };
    }
    const tab =
      typeof sid === 'string'
        ? ((await tabsByProject()).get(p.id) || []).find((t) => t.sid === sid && !t.hidden)
        : null;
    if (!tab) {
      log(`щелчок по агенту ${String(sid).slice(0, 80)} в ${p.path}: такой вкладки нет`);
      return { error: i18n.t('dashboard.err4', 'no such tab') };
    }
    if (!fs.existsSync(p.path)) {
      log(`щелчок по агенту в ${p.path}: нет папки`);
      return { error: i18n.t('dashboard.err5', 'the project folder is missing') };
    }
    projects.remember(c.dataDir, d, p.path);
    log(`открываю вкладку ${sid} проекта ${p.path}`);
    if (c.openProject) c.openProject(p);
    (c.showTab || require('./project-window').showTab)(p.id, sid);
    return { ok: true };
  });
  // The button of the Projects window (renderer/next/src/projects/) and of the project window's header: a core part behind plugin:call
  // (docs/main-design.md §8.3); for dashboard:open the bridge checks that the call comes from a program page, by the old channel name.
  // The window's own three commands (own) are checked by fromWindow above.
  (require('./plugin-bridge') as typeof import('./plugin-bridge.ts')).registerCore('dashboard', {
    cmds: ['dashboard:open', ...mine.keys()],
    own: [...mine.keys()],
    handle: (cmd, args, from) => {
      const fn = mine.get(cmd);
      if (fn) return fn(from.event, ...args);
      open();
      return { ok: true };
    },
  });
}

/** The window, for probes. */
const window = () => win;

export { register, open, window, listAll };
