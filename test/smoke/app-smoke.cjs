// App smoke test (plan Phase 1 acceptance): the app starts from the source tree and works as before.
// Runs the real main/main.js inside Electron with its own data dir and daemon pipe; no window is ever shown.
// Usage: electron test/smoke/app-smoke.cjs --project <dir>     (env: SMOKE_DATA, SMOKE_PIPE, SMOKE_OUT, SMOKE_PHASE=1|2|back,
// SMOKE_PAGES: the value of the app's switch --pages, for the new pages; without it the app gets no switch)
// Phase 1: windows load, daemon starts, a shell tab is created and answers. Phase 2 (second start, same data dir):
// the tab created in phase 1 is still alive in the daemon; then the daemon is shut down. Phase back: settings.json
// has the key `pages` with "legacy" and the app has the switch --pages=legacy, the way back of 1.3.0. Both do nothing
// (D-069): the windows are on their new pages, one line in main.log says so, no message opens, the key stays in the file.
'use strict';
const electron = require('electron');
electron.dialog.showErrorBox = () => {};
const fs = require('fs');
const os = require('os');
const path = require('path');
const OUT = process.env.SMOKE_OUT;
const lines = [];
const done = (ok) => {
  lines.push(`RESULT: ${ok ? 'ok' : 'FAILED'}`);
  try {
    fs.writeFileSync(OUT, lines.join('\n') + '\n');
  } catch {}
  electron.app.exit(ok ? 0 : 1);
};
process.on('uncaughtException', (e) => {
  lines.push(`uncaught: ${(e && e.stack) || e}`);
  done(false);
});

const ROOT = path.join(__dirname, '..', '..');
const PHASE = process.env.SMOKE_PHASE || '1';
const PAGES = process.env.SMOKE_PAGES || '';
// Whether each window of this run is on its new page: the switch, or else the default of the channel (pages-of-run.cjs).
const NEW = require('./pages-of-run.cjs').nextPages(PAGES, process.env.KERMACH_CHANNEL);
process.env.KERMACH_DATA = process.env.SMOKE_DATA;
process.env.KERMACH_PIPE = process.env.SMOKE_PIPE;
// The shared guard of every entry point (docs/answers-03-r30.md §2): this run talks only to the pipe its runner made,
// and stops only that one. Before anything of daemon/ is required.
const guard = require('../guard.cjs');
const { shellAnswer, pageSize } = require('./shell-answer.cjs');
guard.assertIsolated({ pipe: process.env.KERMACH_PIPE, data: process.env.KERMACH_DATA }, 'app-smoke');
guard.installNetGuard();
guard.adopt(String(process.env.KERMACH_PIPE));
process.env.KERMACH_CODEX_LIMITS = '0';
process.env.KERMACH_AGENT_LIMITS = '0';
for (const k of ['KERMACH_SOUND', 'KERMACH_AUTOSTART', 'KERMACH_CARD', 'TERMINALUS_CARD', 'ELECTRON_RUN_AS_NODE'])
  delete process.env[k];

const { app, BrowserWindow } = electron;
for (const k of ['show', 'showInactive', 'focus', 'restore', 'maximize']) BrowserWindow.prototype[k] = function () {};
const errors = [];
electron.dialog.showErrorBox = (_t, m) => {
  errors.push(String(m));
};
if (PHASE === 'back')
  electron.dialog.showMessageBox = async (...a) => {
    errors.push(`showMessageBox: ${JSON.stringify(a[a.length - 1])}`);
    return { response: 0, checkboxChecked: false };
  };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const wins = () => BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed());

app.whenReady().then(async () => {
  let ok = true;
  const check = (name, cond, extra = '') => {
    lines.push(`${cond ? 'ok  ' : 'FAIL'} ${name}${extra ? ` — ${extra}` : ''}`);
    if (!cond) ok = false;
  };
  /**
   * Which page each window is on: a run on the new pages that opened a legacy one would check nothing.
   * @param {Electron.BrowserWindow | undefined} projectPage the project window of this run
   */
  const checkPagesOf = (projectPage) => {
    const url = wins()
      .map((w) => w.webContents.getURL())
      .find((u) => /projects\.html/.test(u));
    const isNew = /\/dist\/projects\.html/.test(String(url));
    check(
      `the Projects window is on its ${NEW.projects ? 'new' : 'legacy'} page`,
      !!url && isNew === NEW.projects,
      String(url).split('/').slice(-3).join('/'),
    );
    const own = String(projectPage && projectPage.webContents.getURL()).split('?')[0];
    check(
      `the project window is on its ${NEW.project ? 'new' : 'legacy'} page`,
      (NEW.project ? /\/dist\/project\.html$/ : /renderer\/index\.html$/).test(own),
      own.split('/').slice(-3).join('/'),
    );
  };
  /** The project window opens the Projects window, as its header button does. @param {Electron.BrowserWindow[]} loaded */
  const openProjects = async (loaded) => {
    const projectPage = loaded.find((w) => /kermach-app:|index\.html/.test(w.webContents.getURL()));
    if (projectPage)
      await projectPage.webContents.executeJavaScript('window.kermach.projects.window()').catch(() => {});
    return projectPage;
  };
  try {
    // Windows: wait until at least one window has finished loading.
    let loaded = [];
    // The helper window legacy-storage.html (a one-time read of old localStorage) opens first and does not count:
    // the app starts the daemon for its real windows.
    for (let i = 0; i < 60 && !loaded.length; i++) {
      await sleep(500);
      loaded = wins().filter(
        (w) =>
          !w.webContents.isLoading() && w.webContents.getURL() && !/legacy-storage\.html/.test(w.webContents.getURL()),
      );
    }
    check(
      'a window loaded',
      loaded.length > 0,
      wins()
        .map((w) => path.basename(w.webContents.getURL().split('?')[0]))
        .join(', '),
    );
    check(
      'no window is visible',
      wins().every((w) => !w.isVisible()),
    );
    check('no error dialogs', errors.length === 0, errors.join(' | ').slice(0, 300));
    // divergence: D-064 (main/page-priority.ts). Chromium starts a page process with the idle priority class until the
    // document has come: on a busy computer a window came up to a minute late (#408). In a start that is a moment only; a
    // window with paintWhenInitiallyHidden off keeps the class it was opened with, so it is read without a race.
    // Windows only: the class is Chromium's way there.
    if (process.platform === 'win32') {
      const held = () => app.commandLine.hasSwitch('disable-renderer-backgrounding');
      const free = async () => {
        for (let i = 0; i < 100 && held(); i++) await sleep(100);
        return !held();
      };
      check('no window opens: the priority of the pages is left to Chromium', await free());
      const opening = new BrowserWindow({ show: false, paintWhenInitiallyHidden: false });
      check('a window opens: the priority is held', held());
      await opening.loadURL('data:text/html,<p>opening');
      check('its document has come: the priority is left to Chromium again', await free());
      const priority = os.getPriority(opening.webContents.getOSProcessId());
      check('its page process was opened with the normal priority', priority === 0, `${priority} (0 normal, 19 idle)`);
      opening.destroy();
    }

    // Daemon: connect with the real client on the isolated pipe.
    const client = require(path.join(ROOT, 'daemon', 'client.js'));
    // The app starts the daemon itself; a loaded window does not mean the pipe is already there (seen in CI: null).
    const { c, refused } = await require('./connect-daemon.cjs').connectDaemon(client);
    if (c) guard.guardClient(c, process.env.KERMACH_PIPE);
    check('daemon pipe is there within 30 s', !!c, refused);
    if (!c) return done(false);
    const list0 = await c.request('list', {});
    check('daemon answers on the isolated pipe', Array.isArray(list0.sessions), `terminals: ${list0.sessions.length}`);
    // Event-triggered automations (plan 5.3): attached in the stable channel, never loaded in channel next.
    const isNext = process.env.KERMACH_CHANNEL === 'next';
    let eventsLoaded = false;
    for (let i = 0; i < 20 && !eventsLoaded && !isNext; i++) {
      await sleep(500);
      eventsLoaded = Object.keys(require.cache).some((k) => /automations[\\/]events\.js$/.test(k));
    }
    if (isNext) eventsLoaded = Object.keys(require.cache).some((k) => /automations[\\/]events\.js$/.test(k));
    check(`automation events ${isNext ? 'not attached in channel next' : 'attached'}`, eventsLoaded === !isNext);
    if (PHASE === '1') {
      // Tray icon: a child process of this app started with --tray.
      const q = `Get-CimInstance Win32_Process -Filter "ParentProcessId=${process.pid}" | Where-Object { $_.CommandLine -like '*--tray*' } | Measure-Object | ForEach-Object { $_.Count }`;
      let tray = 0;
      for (let i = 0; i < 10 && !tray; i++) {
        await sleep(1000);
        try {
          tray =
            Number(
              require('child_process')
                .execFileSync('powershell', ['-NoProfile', '-Command', q], { encoding: 'utf8', windowsHide: true })
                .trim(),
            ) || 0;
        } catch {}
      }
      check('tray process started', tray > 0, `processes: ${tray}`);
      const made = await c.request('create', {
        kind: 'shell',
        file: process.env.ComSpec || 'cmd.exe',
        args: [],
        cwd: process.env.SMOKE_PROJECT,
        project: process.env.SMOKE_PROJECT,
        cols: 100,
        rows: 30,
        title: 'smoke',
      });
      const sid = made.session && made.session.sid;
      check('shell tab created', !!sid, `pid ${made.session && made.session.pid}`);
      // The page attaches with its own size; typing before that cuts the typed line on the screen (#172).
      const size = await pageSize(async () => (await c.request('list', {})).sessions.find((s) => s.sid === sid), sleep);
      check('the page gave the shell tab its size', size.ok, size.extra);
      if (size.ok) {
        await c.request('write', { sid, data: 'echo smoke-marker\r' });
        const answer = await shellAnswer(async () => String((await c.request('read', { sid })).text || ''), sleep);
        check('shell tab answers', answer.ok, answer.extra);
      } else check('shell tab answers', false, 'not typed: there is no size from the page');
      // The run-time half of the channel-set test (docs/main-design.md §1.8, Migration 04 S6): main registers its
      // channels lazily per kind of window, so the Projects window is opened too (from the project page, as its header
      // button does); then every channel of the contract is registered through the adapter, with the contract's kind.
      const projectPage = await openProjects(loaded);
      let missing = null;
      // The table of main's channels (main/ipc/channels.ts), which a unit test holds equal to the contract.
      const channelCount = Object.keys(
        require(path.join(require('../app-entry.cjs').appEntry(ROOT).mainDir, 'ipc', 'channels.js')).CHANNELS,
      ).length;
      const ipcAdapter = require(path.join(require('../app-entry.cjs').appEntry(ROOT).mainDir, 'ipc', 'adapter.js'));
      for (let i = 0; i < 20; i++) {
        await sleep(500);
        missing = Object.values(ipcAdapter.missing()).flat();
        if (!missing.length) break;
      }
      check(
        'every channel of the contract is registered through the adapter',
        !!missing && !missing.length && ipcAdapter.registered().size === channelCount,
        `registered ${ipcAdapter.registered().size} of ${channelCount}${missing && missing.length ? `, missing ${missing.join(' ')}` : ''}`,
      );
      // The project window gave the shell tab its size above, so it is the page that was checked.
      checkPagesOf(projectPage);
      fs.writeFileSync(path.join(process.env.SMOKE_DATA, 'smoke-sid.txt'), `${sid} ${made.session.pid}`);
    } else if (PHASE === 'back') {
      const projectPage = await openProjects(loaded);
      for (let i = 0; i < 20 && !wins().some((w) => /projects\.html/.test(w.webContents.getURL())); i++)
        await sleep(500);
      // divergence: D-069
      checkPagesOf(projectPage);
      const data = String(process.env.SMOKE_DATA);
      const said = fs
        .readFileSync(path.join(data, 'logs', 'main.log'), 'utf8')
        .split(/\r?\n/)
        .filter((l) => l.includes('страницы окон:'));
      check(
        'one line in main.log says that the way back is gone',
        said.length === 1 && /старых страниц больше нет/.test(said[0]),
        said.join(' | '),
      );
      check('no message opened', errors.length === 0, errors.join(' | ').slice(0, 300));
      // A write of the settings by the program keeps the key of the person.
      if (projectPage)
        await projectPage.webContents
          .executeJavaScript('window.kermach.settings.set({ termFont: 17 })')
          .catch(() => {});
      const file = JSON.parse(fs.readFileSync(path.join(data, 'settings.json'), 'utf8'));
      check(
        'the key pages is still in settings.json after a write',
        file.termFont === 17 && JSON.stringify(file.pages) === '{"projects":"legacy","project":"legacy"}',
        JSON.stringify({ termFont: file.termFont, pages: file.pages }),
      );
    } else {
      const [sid, oldPid] = fs.readFileSync(path.join(process.env.SMOKE_DATA, 'smoke-sid.txt'), 'utf8').split(' ');
      check(
        'tab survived closing the app',
        list0.sessions.some((s) => s.sid === sid),
        sid,
      );
      await c.request('shutdown', {}).catch(() => {});
      await sleep(3000);
      // The app starts a new daemon when the old one is gone, so "nobody answers" is not expected here:
      // the old daemon must have dropped its terminals, and the runner kills whatever is left by PID.
      const c2 = await client.connect({}).catch(() => null);
      const after = c2 ? (await c2.request('list', {})).sessions : [];
      if (c2) c2.close();
      // The daemon kills process trees while it shuts down; on a loaded machine this takes longer than the 3 s above.
      let oldAlive = true;
      for (let i = 0; i < 30 && oldAlive; i++) {
        try {
          process.kill(Number(oldPid), 0);
          await sleep(500);
        } catch {
          oldAlive = false;
        }
      }
      check('daemon shutdown killed the terminal process', !oldAlive, `old pid ${oldPid}`);
      lines.push(
        `info terminals in the daemon after shutdown: ${after.map((x) => `${x.sid === sid ? 'same tab' : 'other'} pid ${x.pid}`).join(', ') || 'none'}`,
      );
    }
  } catch (e) {
    lines.push(`error: ${(e && e.stack) || e}`);
    ok = false;
  }
  done(ok);
});

process.argv.push('--project', process.env.SMOKE_PROJECT);
if (PAGES) process.argv.push(`--pages=${PAGES}`);
if (PHASE === 'back') process.argv.push('--pages=legacy');
// The tree's own entry: dist/main/main.js, the build of main/ (test/app-entry.cjs).
require(require('../app-entry.cjs').appEntry(ROOT).entry);
