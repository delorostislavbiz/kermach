// The app of the Kermach main process (docs/main-design.md §3.5): what main.js ran after its branches. The entry,
// main/main.ts, loads this module only after the channel check, the stale-build check and the branches --automation,
// --automation-batch and --tray; the modules it loaded before them come from the cache here, in the same order.
// The Projects window and the project windows all live in one process; a project window has Claude, Codex and Terminal tabs.
// The link between windows and terminals is main\terminals.js; the link to the daemon is main\daemon-link.ts.
import { app, dialog, clipboard, session, shell, Menu } from 'electron';
import * as sender from './sender.ts';
import * as ipc from './ipc/adapter.ts';
import * as pageLog from './ipc/page-log.ts';
import * as appScheme from './app-scheme.ts';
import fs from 'fs';
import path from 'path';
import { DATA_DIR, MOVE_NOTE } from '../daemon/protocol.js';
import * as daemonLink from './daemon-link.ts';
import * as projects from './projects.ts';
import * as projectsWindow from './projects-window.ts';
import * as dashboardWindow from './dashboard-window.ts';
import * as projectWindow from './project-window.ts';
import * as terminals from './terminals.ts';
import * as plugins from './plugins.ts';
import * as pasteFiles from './paste-files.ts';
import * as codexLimits from './codex-limits.ts';
import * as sound from './sound.ts';
import * as notify from './notify.ts';
import * as settings from './settings.ts';
import * as agents from './agents.ts';
import * as tabs from './tabs.ts';
import * as stop from './stop-all.ts';
import * as osRules from './os-rules.ts';
import * as i18n from './i18n.ts';
import * as singleInstance from './single-instance.ts';
import * as trayIcon from './tray.ts';
import { raise, testDefect } from './main-clock.ts';

const serveProjects = ipc.part('projects');
const serveWindows = ipc.part('windows');
const serveApp = ipc.part('app');
/** A program variable: KERMACH_<name>, or if absent TERMINALUS_<name> from before t1307 (platform.envOf). */
const ENV = (n: string) => require('../daemon/platform').envOf(process.env, n);

// macOS (t222-B): PATH from the login shell, the program menu, links to paths /…. The Windows branch is not affected.
const MAC = process.platform === 'darwin';

// Otherwise Chromium would put its cache and settings right in the data folder, next to sessions.json.
app.setPath('userData', path.join(DATA_DIR, 'chromium'));
// The project window's own scheme (t1404): its privileges are set before the program is ready, and the handler after (start).
appScheme.privileged();

const LOG_FILE = path.join(DATA_DIR, 'logs', 'main.log');

fs.mkdirSync(path.dirname(LOG_FILE), { recursive: true });
try {
  if (fs.statSync(LOG_FILE).size > 1024 * 1024) fs.renameSync(LOG_FILE, LOG_FILE.replace(/\.log$/, '.old.log'));
} catch {
  // nothing to do, as before
}

const log = (msg: string) => {
  try {
    fs.appendFileSync(LOG_FILE, `${new Date().toISOString()} [${process.pid}] ${msg}\n`);
  } catch {
    // nothing to do, as before
  }
};
if (MOVE_NOTE) log(MOVE_NOTE);

function argProject(argv: string[]) {
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--project') return argv[i + 1] || '';
    if ((argv[i] as string).startsWith('--project=')) return (argv[i] as string).slice('--project='.length);
  }
  return '';
}

// The folder from --project goes to the first launch in full: the second launch has its own working folder.
// It goes in a separate field and not in its command line, where Chromium may reorder keys and values.
const asked = argProject(process.argv);
/** The probe of a start that breaks: only in a working tree (not packaged), never in the installed app. */
const DEFECT = testDefect(app.isPackaged, ENV('TEST_DEFECT'));
/**
 * A step of the start that runs in a promise: start() and the first window. A throw there (a run of MainRuntime that
 * died, a missing function of dist/effect-main.cjs) was an unhandled rejection: no window, no line, no error box (1.1.1
 * the same). Now one line, and the error goes to Electron's uncaught handler: its error box, as for an uncaught error of
 * 1.1.1.
 */
const startStep = (failed: string, f: () => void) => (): void => {
  try {
    f();
  } catch (e) {
    log(`${failed}: ${String((e as { stack?: unknown } | null)?.stack || e)}`);
    raise(e);
  }
};
// A channel of our own and not app.requestSingleInstanceLock: Chromium kills the first program if its main thread stands for more than ~20 s (t1261, d427, d428).
void singleInstance.acquire({ dataDir: DATA_DIR, project: asked ? path.resolve(asked) : '', log }).then((first) => {
  // The program is already open: it opens the window (onSecond), and this launch exits.
  if (first) startStep('запуск не удался', () => start(asked))();
  else app.quit();
});

/** asked: the folder from --project; empty means the Projects window */
function start(asked: string) {
  const t0 = Date.now();
  // MainRuntime (main/runtime.ts, Migration 04 S7): made before app.whenReady, as the hang trap and the daemon link need
  // it, and nothing in it calls Electron. It is closed in two phases: the pollers' scope in will-quit, the rest last in quit.
  const mainRuntime = require('./runtime').makeMainRuntime({ log, dataDir: DATA_DIR });
  // The plain facades (the launch threads, the busy-folder retry, the Telegram poll, the updater) take their services from it (main/main-clock.ts).
  require('./main-clock').useHost(mainRuntime);
  void app.whenReady().then(() => mainRuntime.markReady());
  // The hang trap (t1585, permanent since t1862): a line in main.log on a stall from 300 ms, and a profile in diag from 2 s.
  // Its tick and thread are a service in the app's scope of MainRuntime (main/hang-watcher.ts).
  require('./hang-watch').start({ dataDir: DATA_DIR, log, runtime: mainRuntime });
  if (DEFECT === 'start') throw new Error('проба: запуск упал');
  // macOS: from the Dock or Finder the program gets a short PATH, without Homebrew and ~/.local/bin, so claude would not be found.
  // Before the daemon: it and the tabs inherit the program's environment.
  if (MAC) {
    const r = osRules.loginPath({
      shell: process.env.SHELL || '/bin/zsh',
      env: process.env,
      home: require('os').homedir(),
      run: (file, args, ms) =>
        require('child_process').execFileSync(file, args, {
          encoding: 'utf8',
          timeout: ms,
          stdio: ['ignore', 'pipe', 'ignore'],
        }),
    });
    process.env.PATH = r.path;
    log(
      `PATH ${r.from === 'shell' ? 'из оболочки входа' : 'не прочитан из оболочки — как был плюс Homebrew и ~/.local/bin'}; от запуска ${Date.now() - t0} мс`,
    );
  }
  // The project list is one per process: both the Projects window and a launch with --project change it.
  let data: import('./projects').ProjectsData | null = null;
  try {
    data = projects.load(DATA_DIR, { log });
  } catch (e) {
    log(`список проектов не прочитан: ${String(e)}`);
  }
  // Network projects are checked in the background at once (t1300): otherwise the tasks, automations and agents of a live network project stay hidden until the first answer.
  if (data) require('./dir-alive').warm(data.projects.map((p) => p.path));

  // The settings (fonts, sound; t181): before the windows and the sound, so that the first window takes the zoom at once.
  settings.register({ dataDir: DATA_DIR, log });
  // The tabs' own svg icons (t2117): before the windows, since the first window takes the list synchronously.
  require('./tab-look').initIcons({ dataDir: DATA_DIR, log });
  // The API key for a tab on credits (t1356): the "API credits" section in Settings.
  require('./api-key').register({ dataDir: DATA_DIR, log });
  // The API credit grants (t1521): the same "API credits" section; the storage and the balance calculation are in plugins\credits\main.js.
  // op: list gives { grants, nearest, uncovered, suggest }; add takes { amount, expires, from? }; remove takes the date it expires. An error is { error }.
  // A core part behind plugin:call (docs/main-design.md §8.3): plugin.call('credits', 'credits:grants', op, arg); the bridge checks the sender by that name.
  // plugin:call is served from here, before the windows: the Projects window calls core parts without a project window (D-025).
  const pluginBridge = require('./plugin-bridge');
  pluginBridge.serve({ dataDir: DATA_DIR, log });
  pluginBridge.registerCore('credits', {
    cmds: ['credits:grants'],
    handle: (_cmd: string, [op, arg]: any[]) => {
      try {
        const cr = require('../plugins/credits/main');
        if (op === 'add') cr.addGrant(DATA_DIR, arg || {});
        else if (op === 'remove') cr.removeGrant(DATA_DIR, String(arg || ''));
        else if (op !== 'list') return { error: `нет действия ${op}` };
        return { ...cr.balanceNow(DATA_DIR), suggest: cr.suggestGrant(DATA_DIR) };
      } catch (err) {
        return { error: err instanceof Error ? err.message : String(err) };
      }
    },
  });
  // Windows: the notification ID in the registry and a permanent CLSID (t712), before the first notification. The process and window ID does not change.
  notify.register({ log });
  // The system agents (t183): the list for the settings and the "+" menu; whether they are on follows the settings.
  agents.register({ log });

  // The daemon is looked for at once while the window loads, so the window is ready sooner.
  // If the link broke, link reconnects by itself when the daemon appears and gives the new client to the subscribers (t125).
  // MainRuntime is made at the top of start(), before the hang trap.
  const link = daemonLink.create({
    log,
    name: `main ${process.pid}`,
    runtime: mainRuntime,
    ...(DEFECT === 'link-start' ? { defectAtStart: true } : {}),
  });
  const daemonReady = link.ready;
  /** A second launch that came during "Stop all" (t216) or an ordinary exit (t1216): the program opens again after the exit. */
  let relaunch: { project: string; why: 'stop' | 'quit' } | null = null;
  /** The exit has begun (will-quit): the windows are closed and the process waits for the Codex poll and the threads up to 8 s, and a second launch's window would close with it (d129, d194). */
  let quitting = false;
  // Under load the daemon answers in more than 10 s and then connects (t1220): this is not an error but a wait.
  // Since D-014 a start that is slow is waited for inside ensureDaemon (up to 30 s after the first start), for the start
  // of the program and for a window alike, so "the start did not answer" is no longer retried here: a retry would only
  // start three more daemons. Still retried, twice: a daemon that took the connection and did not answer hello within
  // ANSWER_MS (code 'timeout', daemon/client.js) — a busy daemon that may answer the next hello; ensureDaemon does not wait for that.
  // The second launch (below) waits for the same connection: one ensure gives one journal line.
  // Since Migration 04 S7 the retry (HELLO_RETRIES) and its journal lines are link.start() (main/daemon-link-core.ts).
  const ensureLogged = () => link.start();
  void ensureLogged();
  daemonReady.catch(() => {}); // ensureLogged writes it to the journal
  // The sound for "finished", "asks for permission", "error" (t15). It is attached to every new client.
  link.onClient((c) => sound.attach(c, { log }));
  // A restore point when an agent finished its work (t1169): done and 5 s of silence, only where history is on.
  link.onClient((c) => require('../plugins/git/auto-points').attach(c, { log }));
  // Launching automations by an event (t1916): a tab finished or waits for an answer; the watcher checks a commit, a merge and a chain by itself once in 2 s.
  // Channel "next" (plan 5.3): no event-triggered runs. Project automations live in <project>\.kermach, which both builds see,
  // so the same event would start the same automation twice.
  if (require('../daemon/protocol').CHANNEL !== 'next')
    link.onClient((c) => require('../plugins/automations/events').attach(c, { dataDir: DATA_DIR, log }));
  terminals.register({ dataDir: DATA_DIR, log, daemon: daemonReady, link, t0 });
  plugins.register({ dataDir: DATA_DIR, log });
  // The scheme handler comes before the windows open: this then stands before the opening one below.
  void app.whenReady().then(() => appScheme.register({ dataDir: DATA_DIR, log }));
  // The number of today's tasks on the taskbar icon (t1186).
  require('./tasks-badge').start(log);
  // The Codex limits go to codex-rate-limits.json once in 5 minutes. The first read comes after 5 s: app-server (node and codex.exe)
  // does not take time from the window, the daemon and the terminals while they come up. A read takes ~2.5 s.
  // The only switch is KERMACH_CODEX_LIMITS=0 (t92): the checks set it (spikes\gate\run.js sets it for all), otherwise they would launch
  // their own fake codex or the real one (t72). A channel of its own (KERMACH_PIPE) does not turn the poll off: a second copy of the program sees the limits too.
  const codexOn = ENV('CODEX_LIMITS') !== '0';
  // Since Migration 04 S7 each poll is a fiber of MainRuntime's pollers' scope (main/limits-pollers.ts): its delay, its
  // start, and its stop within 6 s (CODEX_STOP_MS, t480 b) with the journal lines of 1.1.1, in will-quit by closePollers().
  const limitsPollers = require('./limits-pollers');
  /** How many polls have started: a poll still in its delay needs no wait at the exit. */
  let pollsStarted = 0;
  if (codexOn)
    mainRuntime.forkPoller(
      limitsPollers.limitsPoller({
        delayMs: 5000,
        what: 'лимиты Codex',
        log,
        start: () => {
          pollsStarted++;
          return codexLimits.start({ dataDir: DATA_DIR, log });
        },
      }),
      'лимиты Codex',
    );
  // The limits of other agents (t1734, main\agent-limits): Grok and the following providers go to <data>\agent-limits\<agent>.json once in 5 minutes.
  // They are turned off by the same KERMACH_CODEX_LIMITS=0 that the gate sets for all checks, otherwise every check would launch the real grok;
  // separately there is KERMACH_AGENT_LIMITS=0. KERMACH_AGENT_LIMITS=1 turns them on even with Codex off (probe spikes\t1734-agent-limits).
  const agentsOn = ENV('AGENT_LIMITS') === '1' || (codexOn && ENV('AGENT_LIMITS') !== '0');
  if (agentsOn)
    mainRuntime.forkPoller(
      limitsPollers.limitsPoller({
        delayMs: 7000,
        what: 'лимиты агентов',
        log,
        start: () => {
          pollsStarted++;
          return require('./agent-limits').start({ dataDir: DATA_DIR, log });
        },
      }),
      'лимиты агентов',
    );
  // The exit waits for the read to stop: the taskkill of the codex tree is a child of Electron, and the program's exit kills it earlier
  // than it kills node and codex.exe (t72). Without a read, stop() finishes at once.
  // app.quit goes on the next pass: inside will-quit Electron still thinks it is exiting and skips a repeated call.
  // The exit also waits for the launch threads of "Git" and "Files" (t463): the windows are closed, the plugins' stop() was called, and a thread still kills git, sh and sleep
  // or the main process kills them by a snapshot. Without the wait, a clean exit depended on the thread finishing before Electron.
  // Stopping a limits poll takes no longer than 6 s (STOP_MS of limits-pollers.ts, t480 b): its tree kill and process snapshot have no common time limit of their own.
  // Less than 8 s: the exit waits that long for the threads too (SETTLE_MS in exec-worker.js), and the exit must not become longer.
  let kidsWaited = false;
  app.on('will-quit', (e) => {
    quitting = true;
    const waits: Promise<unknown>[] = [];
    // MainRuntime, phase 1: the pollers' scope — a poll in its delay never starts, a started one stops (both at once).
    // Only a started poll is waited for: otherwise the exit takes the path of 1.1.1 (no second will-quit).
    const pollers = mainRuntime.closePollers();
    if (pollers && pollsStarted) waits.push(pollers);
    if (!kidsWaited) {
      kidsWaited = true;
      // The schtasks launch thread of Automations (t475): the stop kills schtasks with its descendants, and the settle below waits for it.
      require('../plugins/automations/app').stop();
      const ew = require('./exec-worker');
      const kids = ew.settle();
      if (kids) waits.push(kids);
      // The Files threads that read the disk (t482): each either exits or is counted as stuck after END_MS, and then on quit the process kills itself.
      // A live slow read (a network folder, a waking HDD, up to 5 s) manages to return, and the exit is ordinary (review 1011d).
      const disk = ew.diskSettle();
      if (disk) waits.push(disk);
    }
    if (!waits.length) return;
    e.preventDefault();
    void Promise.all(waits).finally(() => setImmediate(() => app.quit()));
  });
  // Paste images older than a week are removed in the background, and the window does not wait.
  void pasteFiles.sweep({ log });

  const ctx: Parameters<typeof projectsWindow.open>[0] = {
    dataDir: DATA_DIR,
    log,
    daemon: daemonReady,
    link,
    data: data || undefined,
    openProject: (p) => projectWindow.open(ctx, p),
  };
  // The Dashboard (t1402): one window for all pinned projects, with its button in the Projects window.
  dashboardWindow.register(ctx);
  rail(ctx);
  // The Projects section in the project window header (t2108): bring the Projects window forward or open it.
  serveWindows('projects:window', (e) => {
    if (!sender.allowed(e, 'projects:window')) return sender.refused();
    projectsWindow.open(ctx);
    return { ok: true };
  });

  /**
   * The Projects section in the project window's left panel (t2073): all projects, each with whether it has a window and how many of its tabs wait for an answer and work.
   * The source is the same as for the Projects window (projects-window.js counts): the project list in memory (data) and the daemon's list, with no disk read.
   * A channel of our own and not projects:list: that one is set only with the Projects window, while the program can be launched at once with --project.
   * To the project windows goes projects:railChanged on daemon events and on opening and closing windows; no more than once per RAIL_MS, and the page asks for the list itself.
   */
  function rail(c: typeof ctx) {
    const RAIL_MS = 400;
    let timer: NodeJS.Timeout | null = null;
    const poke = () => {
      if (timer) return;
      timer = setTimeout(() => {
        timer = null;
        for (const w of require('electron').BrowserWindow.getAllWindows()) {
          if (!w.isDestroyed() && projectWindow.projectOf(w.webContents))
            ipc.emit(w.webContents, 'projects:railChanged');
        }
      }, RAIL_MS);
    };
    link.onClient((d) => {
      for (const ev of ['created', 'exit', 'state']) d.on(ev, poke);
      d.on('close', poke);
      poke();
    });
    app.on('browser-window-created', (_e, w) => {
      poke();
      w.once('closed', poke);
    });
    sound.onHush(poke);
    serveProjects('projects:rail', async (e) => {
      if (!sender.allowed(e, 'projects:rail')) return sender.refused();
      const d = data;
      if (!d) return { projects: [] };
      const me = projectWindow.projectOf(e.sender);
      // tabs are the project's tabs in the daemon (hidden ones do not count), for the number at the right of the row (t2084).
      const st: Record<string, { waiting: number; working: number; tabs: number }> = {};
      const cl = link.current();
      if (cl) {
        try {
          for (const s of (await cl.request('list', {}, undefined, 5000)).sessions) {
            if (!s.project || (s.meta && s.meta.hidden)) continue;
            const id = projects.projectId(s.project);
            const m = st[id] || (st[id] = { waiting: 0, working: 0, tabs: 0 });
            m.tabs++;
            // The card's question is now with the main session (t2125, hush from the Roadmap plugin), so it is not "waiting for an answer" for the person.
            if (s.state === 'waiting') {
              if (!sound.isHushed(s.sid)) m.waiting++;
            } else if (s.state === 'working') m.working++;
          }
        } catch (err) {
          log(`проекты слева: список терминалов не получен: ${String(err)}`);
        }
      }
      return {
        current: me ? me.id : '',
        // pinned and place are for the section's settings (t2084): "Pinned only" and the order "as in the Projects window" (the place in the project list).
        projects: d.projects.map((p, place) => ({
          id: p.id,
          name: p.name,
          color: p.color,
          icon: p.icon,
          image: p.image,
          openedAt: p.openedAt || '',
          open: !!projectWindow.windowFor(p.id),
          waiting: (st[p.id] || {}).waiting || 0,
          working: (st[p.id] || {}).working || 0,
          tabs: (st[p.id] || {}).tabs || 0,
          pinned: !!p.pinned,
          place,
        })),
      };
    });
    // A click on a row: if the project window exists, bring it forward; if not, open it, like a click in the Projects window (where the project also becomes recent).
    serveProjects('projects:railOpen', (e, id) => {
      if (!sender.allowed(e, 'projects:railOpen')) return;
      const p = data && data.projects.find((x) => x.id === id);
      if (!p || !data) return log(`проекты слева: щелчок по ${id} — такого нет в списке`);
      const had = !!projectWindow.windowFor(p.id);
      projects.remember(DATA_DIR, data, p.path);
      projectsWindow.changed();
      projectWindow.open(c, p);
      log(`проекты слева: ${had ? 'окно вперёд' : 'окно открыто'} — ${p.path}`);
      poke();
    });
  }

  /** The project window by the folder from --project: if it is not in the list, the project is added to the end and the Projects window will show it. */
  function openAsked(dir: string) {
    const d = data as import('./projects').ProjectsData;
    const full = projects.normPath(dir);
    if (!fs.existsSync(full)) {
      log(`нет папки проекта: ${full}`);
      dialog.showErrorBox('Kermach', i18n.t('main.noProjectDir', 'No project folder:\n{path}', { path: full }));
      return null;
    }
    const p = projects.remember(DATA_DIR, d, full);
    projectsWindow.changed();
    return projectWindow.open(ctx, p);
  }

  singleInstance.onSecond(({ project: want }) => {
    log(`второй запуск${want ? `: проект ${want}` : ''}`);
    // "Stop all" is in progress (t216): a window would open now and close with the program. The launch is after the exit, app.relaunch in quit.
    if (stop.stopping()) {
      relaunch = { project: want, why: 'stop' };
      log(
        'второй запуск во время полной остановки: отложен до конца остановки, программа откроется заново после выхода',
      );
      return;
    }
    // The program is already exiting (the last window was closed, t1216): the same, a launch after the exit.
    if (quitting) {
      relaunch = { project: want, why: 'quit' };
      log('второй запуск во время выхода: отложен, программа откроется заново после выхода');
      return;
    }
    void app.whenReady().then(() => {
      if (!data) return;
      // The daemon fell while the windows remained, and the second launch raises it again (before, the "Projects" item of the tray icon did this, t125, t176).
      if (!link.current()) void ensureLogged();
      if (want) openAsked(want);
      else projectsWindow.open(ctx);
    });
  });

  // The program's windows do not leave their page: a link, location.href, a file dropped on the window and window.open are rejected.
  // Otherwise a foreign page in the window would get the whole window.kermach bridge: the project is identified by the webContents number,
  // and it stays the same after navigation (t35, spikes\t35-browser\diag-nav.txt). As in Orca: only the same file is allowed.
  // The project window is opened from its own kermach-app scheme (t1404), the other windows from file:; the scheme is the same as the opened one.
  // The webview guests (the browser in a project window) visit sites, and we do not touch them.
  /** The same file as the one open now (the hash and parameters do not matter). */
  const samePage = (from: string, to: string) => {
    try {
      const a = new URL(from),
        b = new URL(to);
      return (
        (a.protocol === 'file:' || a.protocol === `${appScheme.SCHEME}:`) &&
        a.protocol === b.protocol &&
        a.host === b.host &&
        a.pathname === b.pathname
      );
    } catch {
      return false;
    }
  };
  app.on('web-contents-created', (_e, wc) => {
    if (wc.getType() === 'webview') return;

    const guard = (ev: import('electron').Event, url: string) => {
      if (samePage(wc.getURL(), url)) return;
      ev.preventDefault();
      log(`переход запрещён (${wc.getType()} ${wc.id}): ${String(url).slice(0, 300)}`);
    };
    wc.on('will-navigate', (ev) => guard(ev, ev.url));
    wc.on('will-redirect', (ev) => guard(ev, ev.url));
    // The program's pages do not need subframes (t112): an iframe with file:// reaches the parent's bridge (parent.kermach),
    // and such calls come from the main frame, so the sender check (sender.js) cannot tell them apart. The webview guests are separate webContents.
    wc.on('will-frame-navigate', (ev) => {
      if (ev.isMainFrame) return;
      ev.preventDefault();
      log(`кадр запрещён (${wc.getType()} ${wc.id}): ${String(ev.url).slice(0, 300)}`);
    });
    wc.setWindowOpenHandler(({ url }) => {
      log(`новое окно запрещено (${wc.getType()} ${wc.id}): ${String(url).slice(0, 300)}`);
      return { action: 'deny' };
    });
  });

  // The camera, microphone, notifications, geolocation and other permissions are refused without a question, in all sessions (t111).
  // Without a handler Electron allows everything: a foreign page in a window or in a site tab would get the microphone.
  // As in Orca (cb(false)). For the site tabs' storages the browser plugin sets its own identical ban, without a journal line.

  const denyPermissions = (s: import('electron').Session) => {
    s.setPermissionRequestHandler((wc, perm, cb) => {
      log(`разрешение запрещено (${perm}, ${wc.getType()} ${wc.id}): ${String(wc.getURL()).slice(0, 300)}`);
      cb(false);
    });
    s.setPermissionCheckHandler(() => false);
    s.setDevicePermissionHandler(() => false);
  };
  app.on('session-created', denyPermissions);
  void app.whenReady().then(() => denyPermissions(session.defaultSession));

  sender.init(log);
  // The IPC adapter's report lines (main/ipc/adapter.ts): a call whose payload does not fit the contract (D-017).
  ipc.init(log);
  serveApp('term:log', (e, msg) => {
    if (!sender.allowed(e, 'term:log')) return;
    // A cap per line and a limit per window (D-022, main/ipc/page-log.ts): a page cannot flood the journal.
    for (const l of pageLog.take(e.sender.id, msg, Date.now())) log(`[окно] ${l}`);
  });

  // The clipboard is here and not in the window: the window runs in a sandbox and has no access to the clipboard or to files.
  // In Electron 44 the clipboard works as in a browser: all calls return a Promise, and readImage is gone.
  serveApp('clip:write', (e, text) => {
    if (!sender.allowed(e, 'clip:write')) return;
    clipboard.writeText(String(text)).catch((err) => log(`не записал в буфер: ${String(err)}`));
  });
  // Paste as in Orca: text first; if there is no text, the picture goes into a temporary PNG, and the window inserts the path to it (Claude Code attaches it).
  serveApp('clip:read', async (e) => {
    if (!sender.allowed(e, 'clip:read')) return sender.refused();
    try {
      const text = await clipboard.readText();
      if (text) return { text };
      const item = (await clipboard.read()).find((it) => it.types.includes('image/png'));
      if (!item) return {};
      const png = Buffer.from(await (await item.getType('image/png')).arrayBuffer());
      // The width and height come from the PNG header (the IHDR block), so the picture does not need decoding.
      const width = png.readUInt32BE(16),
        height = png.readUInt32BE(20);
      if (width * height > 32 * 1024 * 1024)
        return { error: i18n.t('main.imageTooBig', 'image too large: {w}×{h}', { w: width, h: height }) };
      const file = pasteFiles.newFile();
      await fs.promises.writeFile(file, png);
      log(`картинка из буфера ${width}×${height} → ${file}`);
      // A window can live for weeks, so old pictures are removed after every paste too, not only at launch.
      void pasteFiles.sweep({ log });
      return { imagePath: file };
    } catch (err) {
      log(`буфер обмена не прочитан: ${String(err)}`);
      return { error: i18n.t('main.clipboardFail', 'clipboard not read: {err}', { err }) };
    }
  });
  // A link from a terminal (t58, t162), as in Orca on Ctrl+click: an http(s) address opens in an ordinary browser, a path with the default program.
  // Nothing else: any program prints text in a terminal, so a foreign scheme (javascript:, file:) and a program (.exe, .cmd…)
  // are not opened, since openPath would launch the program. A path is a full one or from the window's project folder (not beyond it), and only if the file or folder exists.
  // The tail :line[:column] (src\a.js:120:5) is dropped: there is no editor, and nobody to pass the line to.
  // Who opened it (t895) is for the journal: the window's word, which the main process does not check; if it is not in the list or empty, it is the terminal (Ctrl+click as before).
  const LINK_FROM = {
    terminal: 'из терминала',
    browser: 'из браузера',
    agents: 'из окна «Агенты»',
    markdown: 'из просмотра markdown',
  };
  /**
   * A path from a link to a full path (t58, t162, t1209): the tail :line[:column] is dropped; the path is a full one or from the window's project folder (not beyond it);
   * a dot and a space at the end of a name, a ":" beyond the drive, a path from the drive root or from ~ are refused. Shared by link:open and link:has.
   */
  const linkPath = (
    wc: Electron.WebContents,
    target: string,
  ): { path: string; error?: undefined } | { path?: undefined; error: string } => {
    const t = target.replace(/(?::\d+){1,2}$/, '');
    const full = MAC ? t.startsWith('/') : /^[a-zA-Z]:[\\/]/.test(t);
    // Windows drops a dot and a space at the end of a name ("run.cmd." is run.cmd), and a ":" beyond the drive is an NTFS stream: such paths are not opened.
    // A path from the drive root (\Windows) and from the home folder (~\) is not opened either: it is not the project folder.
    if (/[.\s]$/.test(t) || t.includes(':', full && !MAC ? 2 : 0) || (!full && /^[\\/~]/.test(t)))
      return { error: i18n.t('link.refuse', 'not opening: {t}', { t }) };
    if (full) return { path: path.resolve(t) };
    const p = projectWindow.projectOf(wc);
    if (!p) return { error: i18n.t('link.noProject', 'not opening: {t} — the window has no project', { t }) };
    const rel = path.relative(p.path, path.resolve(p.path, t));
    if (!rel || rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel))
      return { error: i18n.t('link.outside', 'outside the project folder: {t}', { t }) };
    return { path: path.resolve(p.path, t) };
  };
  /**
   * The file was downloaded from the internet (t2096): it lies in the Downloads folder or carries a Zone.Identifier mark with ZoneId 3 (internet) or 4 (dangerous sites).
   * On macOS there is no Zone.Identifier mark, only the Downloads folder.
   * file: a full path
   */
  const downloaded = async (file: string): Promise<boolean> => {
    let dl = '';
    try {
      dl = app.getPath('downloads');
    } catch {
      // nothing to do, as before
    }
    if (dl) {
      const rel = path.relative(path.resolve(dl), file);
      if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) return true;
    }
    if (MAC) return false;
    const mark = await fs.promises.readFile(`${file}:Zone.Identifier`, 'utf8').catch(() => '');
    return /^\s*ZoneId\s*=\s*[34]\s*$/im.test(mark);
  };
  // Whether a file or folder exists for a link (t1209, d128, d161): the window asks, so as not to underline "and/or" and not to offer opening a file that does not exist.
  // It opens nothing; a refusal by the link:open rules is also "no".
  serveApp('link:has', async (e, target) => {
    if (!sender.allowed(e, 'link:has')) return sender.refused();
    if (typeof target !== 'string' || !target || target.length > 1024) return { has: false };
    const r = linkPath(e.sender, target);
    if (r.error) return { has: false, error: r.error };
    const st = await fs.promises.stat(r.path as string).catch(() => null);
    return { has: !!st, dir: !!st && st.isDirectory() };
  });
  serveApp('link:open', async (e, target, from) => {
    if (!sender.allowed(e, 'link:open')) return sender.refused();
    let t = String(target);
    const by =
      typeof from === 'string' && Object.hasOwn(LINK_FROM, from) ? LINK_FROM[from as 'terminal'] : LINK_FROM.terminal;
    try {
      if (/^https?:\/\//i.test(t)) {
        const u = new URL(t);
        if (!u.hostname) return { error: i18n.t('link.notUrl', 'not an address: {t}', { t }) };
        await shell.openExternal(u.href);
        log(`ссылка ${by}: ${u.href}`);
        return {};
      }
      const r = linkPath(e.sender, t);
      if (r.error) return { error: r.error };
      t = r.path as string;
      const isProgram = (MAC ? osRules.MAC_LINK_PROGRAMS : osRules.LINK_PROGRAMS).test(t);
      // A script (.js, .ps1, .cmd…) is text: it opens for reading in Notepad (TextEdit) and not in the default program, which would run it (t1209, d127).
      const asText = isProgram && osRules.LINK_TEXT.test(t);
      if (isProgram && !asText) return { error: i18n.t('link.program', 'not launching a program: {t}', { t }) };
      const st = await fs.promises.stat(t).catch(() => {
        throw new Error(i18n.t('link.noFile', 'no such file: {t}', { t }));
      });
      if (asText) {
        if (!st.isFile()) return { error: i18n.t('link.program', 'not launching a program: {t}', { t }) };
        // Notepad is launched by name, with the path as one argument without a shell: a file name cannot become a command.
        const cp = require('child_process');
        const child = MAC
          ? cp.spawn('open', ['-t', t], { stdio: 'ignore' })
          : cp.spawn('notepad.exe', [t], { stdio: 'ignore' });
        child.on('error', (err: Error) => log(`текстовый редактор не запустился: ${String(err)}`));
        child.unref();
        log(`скрипт на чтение ${by}: ${t}`);
        return {};
      }
      if (MAC && st.isFile() && osRules.executable(st.mode))
        return { error: i18n.t('link.program', 'not launching a program: {t}', { t }) };
      // A downloaded file (t2096, the Antigravity review S6+M7): a site could have put it into Downloads, and an agent could have printed its path. On Ctrl+click we do not open:
      // a file in the Downloads folder or with the Windows "from the internet" mark (the Zone.Identifier stream, ZoneId 3 or 4, set by our browser and by an ordinary one).
      if (st.isFile() && (await downloaded(t))) {
        log(`ссылка ${by}: скачанный файл не открываю: ${t}`);
        return {
          error: i18n.t(
            'link.downloaded',
            'file was downloaded from the internet — not opening it from a link: {t}. If you trust it, open it in Explorer.',
            { t },
          ),
        };
      }
      const err = await shell.openPath(t);
      if (err) return { error: i18n.t('link.failed', 'did not open: {t} — {err}', { t, err }) };
      log(`файл ${by}: ${t}`);
      return {};
    } catch (err) {
      return { error: err instanceof Error ? err.message : String(err) };
    }
  });

  // "Open as a project" (t2167): a folder path from a terminal goes into the project list the same way as "Add folder", and then the project window opens.
  // The path goes through the same rules as link:open (linkPath); if it is not a folder, a refusal, and nothing is added.
  serveApp('link:project', async (e, target) => {
    if (!sender.allowed(e, 'link:project')) return sender.refused();
    if (typeof target !== 'string' || !target || target.length > 1024)
      return { error: i18n.t('link.refuse', 'not opening: {t}', { t: String(target).slice(0, 200) }) };
    const r = linkPath(e.sender, target);
    if (r.error) return { error: r.error };
    const st = await fs.promises.stat(r.path as string).catch(() => null);
    if (!st || !st.isDirectory())
      return { error: i18n.t('projects.noDir', 'no such folder: {p}', { p: r.path as string }) };
    const o = await projectsWindow.openFolder(ctx, r.path as string);
    if (o.error === undefined)
      log(`папка из терминала открыта как проект${o.added ? ' (добавлена в список)' : ''}: ${r.path as string}`);
    return o;
  });
  // "Open in terminal" (t2188): a folder path from a terminal becomes a new Terminal tab in this window, with that folder as the working folder and the folder name as the title.
  // The tab is opened by openTab with the core mark LINK_DIR (terminals.openLinkTerminal, checkExtra, linkCwd): only a Terminal, and the folder may be outside the project.
  serveApp('link:terminal', async (e, target) => {
    if (!sender.allowed(e, 'link:terminal')) return sender.refused();
    if (typeof target !== 'string' || !target || target.length > 1024)
      return { error: i18n.t('link.refuse', 'not opening: {t}', { t: String(target).slice(0, 200) }) };
    const r = linkPath(e.sender, target);
    if (r.error) return { error: r.error };
    const st = await fs.promises.stat(r.path as string).catch(() => null);
    if (!st || !st.isDirectory())
      return { error: i18n.t('projects.noDir', 'no such folder: {p}', { p: r.path as string }) };
    const p = projectWindow.projectOf(e.sender);
    if (!p) return { error: i18n.t('link.noProject', 'not opening: {t} — the window has no project', { t: target }) };
    const o = await terminals.openLinkTerminal(
      require('./plugin-bridge').projectNow(p),
      r.path as string,
      (path.basename(r.path as string) || (r.path as string)).slice(0, 64),
    );
    if ('error' in o) return { error: o.error };
    log(`папка из терминала открыта во вкладке «Терминал»: ${r.path as string}`);
    return {};
  });

  void app.whenReady().then(
    startStep('первое окно не открылось', () => {
      // macOS: without a program menu with Edit, Cmd+C, Cmd+V and Cmd+A do not work. We do not take the standard Electron menu:
      // in it Cmd+R reloads the window and Cmd+Alt+I opens the developer tools.
      if (MAC)
        Menu.setApplicationMenu(
          Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]),
        );
      if (!data) {
        dialog.showErrorBox(
          'Kermach',
          i18n.t('main.projectsUnread', 'Project list not read: {file}\nDetails in {log}', {
            file: path.join(DATA_DIR, 'projects.json'),
            log: LOG_FILE,
          }),
        );
        app.quit();
        return;
      }
      if (!asked) {
        projectsWindow.open(ctx);
        log(`окно «Проекты»; от запуска ${Date.now() - t0} мс`);
        return;
      }
      if (!openAsked(asked)) {
        app.quit();
        return;
      }
      log(`окно проекта открыто; от запуска ${Date.now() - t0} мс`);
    }),
  );

  // When all windows are closed, the program exits (t176, the user's decision; before, a tray icon stayed, t34).
  // There is deliberately no window-all-closed handler: without one Electron itself calls app.quit, and the exit goes through will-quit and quit below:
  // stopping the Codex poll, the deferred write of the Claude theme, closing the link. The daemon with its tabs lives on: it is a separate process.
  // A handler set anywhere in the program would cancel this exit. The checks that close windows and live on
  // set their own window-all-closed stub themselves.
  // The full stop (t147): the daemon with all its tabs, and the program. By a button of the Projects window.
  const stopAll = () =>
    stop.stopAll({ log, link }).catch((e) => {
      log(`полная остановка не удалась: ${e.stack || e}`);
      return false;
    });
  // The tray icon (t2116): while windows are open it is here, and on exit it belongs to the holder (tray.js). Shutting the daemon down is the same stop, and the question is always asked.
  let tray: ReturnType<typeof trayIcon.startMain> | null = null;
  if (trayIcon.enabled()) {
    void app.whenReady().then(() => {
      tray = trayIcon.startMain({
        dataDir: DATA_DIR,
        log,
        link,
        open: () => projectsWindow.open(ctx),
        noHandOff: () => stop.stopping() || !!relaunch,
        stopAll: () =>
          stop.stopAll({ log, link, tray: { windows: true } }).catch((e) => {
            log(`выключение демона не удалось: ${e.stack || e}`);
            return false;
          }),
      });
    });
  }
  serveApp('app:stop-all', (e) => {
    if (!sender.allowed(e, 'app:stop-all')) return sender.refused();
    log('полная остановка из окна');
    return stopAll();
  });
  // An empty project window (t360): it starts nothing by itself, but offers a choice. KERMACH_AUTOSTART=claude (codex, shell) is
  // a switch for the checks and for whoever wants it as before: an empty window opens this terminal itself. The gate sets it for all checks.
  const autostart = /^(claude|codex|shell)$/.test(ENV('AUTOSTART') || '') ? String(ENV('AUTOSTART')) : '';
  if (autostart) log(`KERMACH_AUTOSTART=${autostart}: пустые окна проектов сами открывают ${autostart}`);
  serveApp('app:autostart', (e) => {
    if (!sender.allowed(e, 'app:autostart')) return sender.refused();
    return autostart;
  });
  app.on('will-quit', () => log('will-quit'));
  app.on('quit', () => {
    log('quit');
    if (tray) tray.handOff();
    // The Claude theme is written to the tabs file no more than once a second (t106), so the deferred write must be finished before exit.
    tabs.flush();
    link.stop();
    // The deferred second launch (t216): the new process starts when this one exits (app.relaunch). We release the single-instance lock
    // ourselves, otherwise the new launch may find it held by the exiting process and exit. The daemon is stopped by this time.
    if (relaunch) {
      const args = [];
      const argv = process.argv.slice(1);
      for (let i = 0; i < argv.length; i++) {
        if (argv[i] === '--project') {
          i++;
          continue;
        }
        if (!(argv[i] as string).startsWith('--project=')) args.push(argv[i] as string);
      }
      if (relaunch.project) args.push('--project', relaunch.project);
      app.releaseSingleInstanceLock();
      app.relaunch({ args });
      log(
        `запускаю программу заново после ${relaunch.why === 'stop' ? 'полной остановки' : 'выхода'}${relaunch.project ? `: проект ${relaunch.project}` : ''}`,
      );
    }
    // Self-kill (t482) comes last, after the tabs write, the daemon link and app.relaunch. A Files thread whose disk call did not return
    // (a hung or network folder) is not killed by terminate, and Node waits for it forever on exit, so the program would not close.
    // We get here after will-quit: the Codex poll and the launch threads are already stopped, and their children are killed. The daemon is a separate process and lives on.
    // It kills itself only with a stuck thread (review 1011d): a thread that exited but whose exit has not arrived yet (terminate, setImmediate) is waited for by Node itself.
    const d = require('./exec-worker').diskThreads();
    if (d.stuck) {
      // A stuck one can be a Files thread (the END_MS limit) or a disk read in the main process (diskRead, each with its own limit, t490).
      const why = [];
      if (d.stuck > d.stuckReads)
        why.push(`поток «Файлов» застрял — вызов диска не вернулся за ${require('./exec-worker').END_MS / 1000} с`);
      if (d.stuckReads) why.push(`чтение диска «Файлов» в главном процессе не вернулось за ${d.readMs / 1000} с`);
      log(`выход: ${why.join('; ')} (застрявших ${d.stuck}, всего ${d.alive}); процесс гасит себя сам`);
      process.kill(process.pid);
    } else if (d.alive)
      log(`выход: поток или чтение диска «Файлов» ещё не закончились, не застряли (всего ${d.alive}) — обычный выход`);
    // MainRuntime, phase 2: the last call, not awaited (main/runtime.ts). The link was stopped above, synchronously.
    mainRuntime.dispose();
  });
  process.on('exit', (code) => log(`process exit ${code}`));
}
