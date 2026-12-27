// The Kermach main process: the Projects window and the project windows all live in one process; a project window has Claude, Codex and Terminal tabs.
// The terminals are held by the daemon (daemon\next\Daemon.ts, bundled into dist\daemon-next.cjs): when a window closes, claude keeps working; when a window opens, it connects to the same daemon.
// The link between windows and terminals is main\terminals.js.
// The project: --project <folder> gives a project window (main\project-window.ts); without it, the Projects window (main\projects-window.ts).
// A second launch of the program creates no windows: it passes the folder to the first one and exits.
// When the last window is closed, the program exits (t176); the daemon and the tabs in it live on, and the next launch connects to them.
// The user's data is in %APPDATA%\Kermach (the old TERMINALUS folder moves by itself, t1304) or in a data folder next to the exe (portable mode).
// The project window's plugins are main\plugins.js. The sound for when an agent finished or waits is main\sound.js.
// The link to the daemon and the reconnection after a break are main\daemon-link.ts.
//
// This file is the entry (docs/main-design.md §3.5): the order of start-up and the branches. The app itself is main/app.ts,
// required only after the branches. The one import is the first module: the source maps and the wrappers over
// synchronous calls (t1993) come before any other module. Everything else is loaded with require() in its place, not with
// import: an import would be hoisted above the channel check and above the branches (test/unit/main-entry.test.mts).
import './hang-watch-first.ts';

const { app, dialog } = require('electron') as typeof import('electron');
// The modules of the start, in the order of 1.1.1; the app (main/app.ts) takes them from the cache.
require('./sender');
require('./ipc/adapter');
require('./ipc/page-log');
require('./app-scheme');
const fs = require('fs') as typeof import('fs');
const path = require('path') as typeof import('path');

/** The start before the app: the channel, the build, the branches. True: this process has done its work here. */
function branched(): boolean {
  // [kermach-next] D-012: the own package.json cannot be read — the channel is unknown, so neither the data folder nor
  // the pipe is. The app says so and quits; it does not fall to the stable ones (docs/answers-03-r30.md §4).
  let protocolOfApp: typeof import('../daemon/protocol.js');
  try {
    protocolOfApp = require('../daemon/protocol');
  } catch (e) {
    if ((e as any).code !== 'channel') throw e;
    // A working tree that nobody told its channel (D-012, docs/answers-03-r30-2.md §2): the line goes to stderr too —
    // a dev run is started from a terminal — and there is nothing to reinstall.
    const unnamed = (e as any).message === require('../daemon/platform').UNNAMED;
    if (unnamed) process.stderr.write(`${(e as any).message}\n`);
    dialog.showErrorBox(
      'Kermach',
      `Kermach cannot start: ${(e as any).message}${unnamed ? '' : '. Reinstall the app'}.`,
    );
    app.exit(1);
    return true;
  }
  const { DATA_DIR } = protocolOfApp;
  // A working tree runs dist/main/, the build of main/ (docs/main-design.md §3.6). A build older than the sources would run
  // old code without a word, so the app says why in main.log and on stderr and quits; the branches below run the same
  // code, so the check comes before them. The check is build/stale-build.cjs, plain JavaScript, because its other
  // loaders require it before any build. The installed app has neither main/ nor build/: there this is one existsSync.
  const { APP_ROOT, appPath } = require('./paths') as typeof import('./paths.ts');
  const tree = fs.existsSync(appPath('main'))
    ? (require(appPath('build', 'stale-build.cjs')) as typeof import('../build/stale-build.cjs'))
    : null;
  const staleMain = tree ? tree.staleBuild(APP_ROOT) : '';
  if (staleMain) {
    try {
      fs.mkdirSync(path.join(DATA_DIR, 'logs'), { recursive: true });
      fs.appendFileSync(
        path.join(DATA_DIR, 'logs', 'main.log'),
        `${new Date().toISOString()} [${process.pid}] сборка main устарела: ${staleMain}\n`,
      );
    } catch {
      // no journal: stderr below still says it
    }
    process.stderr.write(`Kermach: ${staleMain}\n`);
    // Synchronous: nothing below runs.
    process.exit(1);
  }
  // Automation (t252): the Scheduler launches the program with --automation <number>, one claude run without windows.
  // The branch comes before app.setPath and requestSingleInstanceLock: the run does not disturb an open program, and the rest of the core is not loaded.
  if (process.argv.includes('--automation')) {
    require('../plugins/automations/run').cli(process.argv, DATA_DIR);
    return true;
  }
  // Collecting the results of automation batches (t2137): the Scheduler's second task, also a short process without windows.
  if (process.argv.includes('--automation-batch')) {
    require('../plugins/automations/run').batchCli(DATA_DIR);
    return true;
  }
  // The tray icon holder (t2116): the program is closed, while the daemon with its tabs is alive. Also before the single instance and before the program's Chromium folder.
  if (process.argv.includes('--tray')) {
    (require('./tray') as typeof import('./tray.ts')).holder(DATA_DIR);
    return true;
  }
  // The windows of a tree without the built pages would open empty (docs/answers-05-s10.md §3.3). The branches above have
  // no windows; the installed app has no such check.
  const noPage = tree ? tree.missingPages(APP_ROOT) : '';
  if (noPage) {
    process.stderr.write(`Kermach: ${noPage}\n`);
    process.exit(1);
  }
  return false;
}

if (!branched()) {
  try {
    require('./app');
  } catch (e) {
    // A throw while the app's modules load (a missing function of dist/effect-main.cjs at a module's top): the app has
    // no journal yet, so the line is written here, as the stale-build line above. The throw goes on to Electron's
    // uncaught handler (its error box), as a throw at this point did in 1.1.1.
    try {
      const logs = path.join(require('../daemon/protocol').DATA_DIR, 'logs');
      fs.mkdirSync(logs, { recursive: true });
      fs.appendFileSync(
        path.join(logs, 'main.log'),
        `${new Date().toISOString()} [${process.pid}] запуск не удался: ${String((e as { stack?: unknown } | null)?.stack || e)}\n`,
      );
    } catch {
      // no journal: the error box still says it
    }
    throw e;
  }
}
