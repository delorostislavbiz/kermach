// kermach-transcript session 7 `crooked-ipc` (docs/main-design.md §7.3), in two parts.
// Through the bridge: every main-owned `window.kermach` member of the Projects window and of a project window, called
// from the page with wrong types (a number, undefined, an object, a 100 kB string), as plugin code can.
// Raw IPC: test/transcripts/raw-preload.cjs gives a page `invoke`, `send` and `sendSync` of ipcRenderer. A `data:`
// page (main/sender.js:43 «чужая страница») sends every channel main listens to: the refusal sweep. A project window,
// with the raw preload added to its session by `session.registerPreloadScript` and the page reloaded, sends every
// channel with sloppy payloads (none, a number): the answers, the `{error}`s and the throws of inventory §8.
// The calls that end the app or its window (app:stop-all, update:install, win:close) come last (§7.3 "Order").
'use strict';
const path = require('path');
const { movedObject } = require('../moved-members.cjs');

/** The wrong values of the bridge part; the 100 kB string is normalized to `<x × 100000>` (§7.5). */
const BAD = `[7, undefined, { crooked: true }, 'x'.repeat(100000)]`;
/** Members that end the app or the window, or would show a window (minimize shows a hidden one): last, or not at all. */
const END_MEMBERS = ['app.stopAll', 'update.install', 'win.close'];
const END_CHANNELS = ['app:stop-all', 'update:install', 'win:close'];
/** The synchronous channels (`e.returnValue`): every one answers a refusal too (main/settings.js:616-621, …). */
const SYNC = new Set([
  'auto:dict',
  'auto:look',
  'browser:edit-dict',
  'dashboard:dict',
  'dashboard:look',
  // The *:dict and *:look channels since S5 (main/plugin-windows.js): the sync channels of the plugins' own windows (docs/main-design.md §8.3).
  'pluginWin:dict',
  'pluginWin:look',
  'settings:dict',
  'settings:look',
  'settings:schemes',
  'settings:version',
  'storage:legacy',
  'tabIcons:list',
  'tasks:dict',
  'tasks:look',
]);

/**
 * The page calls every member of window.kermach but the subscriptions (`on…`) and `skip`, one after another, each
 * value in turn; a call that does not settle in 5 s is left behind. Returns how many calls were made.
 * The members S5 removed from the preload are called too, as test/transcripts/moved-members.cjs gives them: the call
 * that reaches main is the one the baseline has under its old name (test/transcripts/moved.json).
 */
const bridgeSweep = (skip) => `(async () => {
  const skip = new Set(${JSON.stringify(skip)});
  const paths = [];
  const walk = (o, at) => {
    for (const k of Object.keys(o).sort()) {
      const v = o[k], p = at ? at + '.' + k : k;
      if (typeof v === 'function') { if (!/^on[A-Z]/.test(k) && !skip.has(p)) paths.push(p); }
      else if (v && typeof v === 'object') walk(v, p);
    }
  };
  walk(window.kermach, '');
  const moved = ${movedObject()};
  for (const p of Object.keys(moved)) if (!skip.has(p) && !paths.includes(p)) paths.push(p);
  // In the walk's own order (sorted keys, depth first): a member's call comes where it came when it was in the preload,
  // so it finds main as it was then (a handler that another member's call registers, projects.window, comes later).
  const bySegments = (a, b) => {
    const x = a.split('.'), y = b.split('.');
    for (let i = 0; i < Math.min(x.length, y.length); i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
    return x.length - y.length;
  };
  paths.sort(bySegments);
  let n = 0;
  for (const p of paths) {
    const at = p.split('.'); const name = at.pop();
    const owner = at.reduce((o, k) => (o ? o[k] : o), window.kermach);
    const f = moved[p] && !(owner && typeof owner[name] === 'function') ? moved[p] : (x) => owner[name](x);
    for (const bad of ${BAD}) {
      n++;
      try { await Promise.race([Promise.resolve(f(bad)), new Promise((r) => setTimeout(r, 5000))]); } catch {}
    }
  }
  return n;
})()`;

/**
 * The raw page sends `channels` (invoke / send / sendSync by kind) with each of `payloads`; returns the count. A core
 * part's command (kind `core`, docs/main-design.md §8.3) is sent as plugin:call(id, cmd, payload), the call its old
 * channel became.
 */
const rawSweep = (channels, payloads) => `(async () => {
  let n = 0;
  for (const [ch, kind, id, cmd] of ${JSON.stringify(channels)}) {
    for (const args of ${payloads}) {
      n++;
      if (kind === 'core') await Promise.race([window.rawIpc.invoke(ch, [id, cmd, args]), new Promise((r) => setTimeout(r, 5000))]);
      else if (kind === 'invoke') await Promise.race([window.rawIpc.invoke(ch, args), new Promise((r) => setTimeout(r, 5000))]);
      else if (kind === 'sync') window.rawIpc.sendSync(ch, args);
      else window.rawIpc.send(ch, args);
    }
  }
  await new Promise((r) => setTimeout(r, 500));
  return n;
})()`;

/** Every channel main listens to, by name, with its kind: what main registered, not a list of this file. */
function channels() {
  const { ipcMain } = require('electron');
  const out = [];
  const inv = ipcMain._invokeHandlers;
  if (!inv || typeof inv.keys !== 'function') throw new Error('ipcMain has no _invokeHandlers map in this Electron');
  for (const ch of inv.keys()) out.push([String(ch), 'invoke']);
  for (const ch of ipcMain.eventNames()) out.push([String(ch), SYNC.has(String(ch)) ? 'sync' : 'send']);
  // The core parts behind plugin:call (main/plugin-bridge.js coreCommands): their commands are the old channels.
  const bridgeFile = Object.keys(require.cache).find((f) => /[\\/]main[\\/]plugin-bridge\.js$/.test(f));
  const bridge = bridgeFile ? require.cache[bridgeFile].exports : null;
  if (bridge && typeof bridge.coreCommands === 'function')
    for (const [id, cmd] of bridge.coreCommands()) out.push(['plugin:call', 'core', id, cmd]);
  // A command sorts by its old channel name: it is sent where its channel was, so it finds main as it was then (the
  // tasks window that tasks:open opens is not there yet when tabIcons:add tells every window).
  const key = (x) => (x[1] === 'core' ? x[3] : x[0]);
  return out.sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : a[1] < b[1] ? -1 : 1));
}

/** A hidden window of the session itself, with the raw preload, on `url`. */
async function rawWindow(h, url) {
  const { BrowserWindow } = require('electron');
  const w = new BrowserWindow({
    show: false,
    webPreferences: { preload: path.join(__dirname, '..', 'raw-preload.cjs'), contextIsolation: true, sandbox: true },
  });
  await w.loadURL(url);
  return w;
}

const projectsWin = async (h) => {
  const w = await h.win(/^projects$/);
  await h.until(w, "!!document.getElementById('close')");
  return w;
};
const projectWin = async (h) => {
  const w = await h.win(/^project:/);
  await h.until(w, "!!document.getElementById('close')");
  return w;
};

/** The raw preload on the app's default session (both of its windows use it), once per launch. */
function rawPreload() {
  const { session } = require('electron');
  if (typeof session.defaultSession.registerPreloadScript !== 'function')
    throw new Error('session.registerPreloadScript is not in this Electron');
  session.defaultSession.registerPreloadScript({
    type: 'frame',
    id: 'kermach-transcript-raw',
    filePath: path.join(__dirname, '..', 'raw-preload.cjs'),
  });
}

/**
 * The windows the sweep opened (auto.open, tasks.open, dashboard.open): each closed by its own page's close button,
 * so the app quits with its last window as it does for a person.
 */
async function closePluginWindows(h) {
  // All three are opened by every sweep (the members and the channels auto:open, tasks:open, dashboard:open); under
  // load a window gets its name only when its page has loaded, so each one is waited for by name.
  for (const name of ['plugin:automations', 'plugin:dashboard', 'plugin:tasks']) {
    const w = await h.win(new RegExp(`^${name}$`), 30000);
    // The three windows draw their own title bar with a close button; under load it comes after the page loaded.
    await h.until(w, "!!document.getElementById('close')", 30000);
    await h.click(w, '#close');
    await h.waitFor(() => !h.windows().includes(name), 10000, `${name} closed`);
  }
}

module.exports = {
  name: 'crooked-ipc',
  fixture: (base) => ({ projects: [path.join(base, 'projects', 'crooked')] }),
  launches: [
    {
      args: () => [],
      steps: [
        {
          name: 'open',
          run: async (h) => {
            await projectsWin(h);
          },
        },
        {
          name: 'bridge-projects',
          max: 600000,
          run: async (h) => {
            const w = await projectsWin(h);
            await h.js(w, bridgeSweep([...END_MEMBERS, 'win.min', 'win.max']));
            // The windows the sweep opened (the dashboard polls the daemon every 5 s while it is open): closed in this step.
            await closePluginWindows(h);
          },
        },
        {
          name: 'refusal-sweep',
          max: 600000,
          run: async (h) => {
            const rw = await rawWindow(h, 'data:text/html,<title>foreign</title>');
            const all = channels().filter(([ch]) => !END_CHANNELS.includes(ch));
            await h.js(rw, rawSweep(all, '[[]]'));
            // The calls that end something, refused too: a foreign page cannot close or stop anything.
            await h.js(
              rw,
              rawSweep(
                channels().filter(([ch]) => END_CHANNELS.includes(ch)),
                '[[]]',
              ),
            );
            rw.destroy();
          },
        },
        {
          // The SA channels from renderer/projects.html, which sender.allowed accepts: the raw preload is added to the
          // Projects window's session and its page reloaded, as for the project window in launch 1.
          name: 'raw-projects',
          max: 600000,
          run: async (h) => {
            const w = await projectsWin(h);
            rawPreload();
            w.reload();
            await h.until(w, "!!window.rawIpc && !!document.getElementById('close')", 30000);
            await h.settle(2000, 20000);
            const all = channels().filter(([ch]) => !END_CHANNELS.includes(ch));
            await h.js(w, rawSweep(all, '[[], [7]]'));
            await closePluginWindows(h);
          },
        },
        {
          // The crooked win:close from a page sender.allowed accepts (the foreign one was refused in the sweep): the
          // window closes, and with it the app.
          name: 'win-close',
          ends: true,
          run: async (h) => {
            const w = await projectsWin(h);
            await h.js(w, `window.rawIpc.send('win:close', [7]), true`);
          },
        },
      ],
    },
    {
      args: ({ projects: [dir] }) => ['--project', dir],
      steps: [
        {
          name: 'open',
          run: async (h) => {
            await projectWin(h);
            await h.settle(2000, 20000);
          },
        },
        {
          name: 'bridge-project',
          max: 600000,
          run: async (h) => {
            const w = await projectWin(h);
            await h.js(w, bridgeSweep([...END_MEMBERS, 'win.min', 'win.max']));
            // The windows the sweep opened (the dashboard polls the daemon every 5 s while it is open): closed in this step.
            await closePluginWindows(h);
          },
        },
        {
          name: 'raw-project',
          max: 600000,
          run: async (h) => {
            const w = await projectWin(h);
            rawPreload();
            // The preload of a session applies to a page loaded after it: the project page is loaded again.
            w.reload();
            await h.until(w, "!!window.rawIpc && !!document.getElementById('close')", 30000);
            await h.settle(2000, 20000);
            const all = channels().filter(([ch]) => !END_CHANNELS.includes(ch));
            await h.js(w, rawSweep(all, '[[], [7]]'));
            // "Install the update" with nothing downloaded, after the sweep (it may end the app when there is one).
            await h.js(
              w,
              `Promise.race([window.rawIpc.invoke('update:install', [7]), new Promise((r) => setTimeout(r, 10000))])`,
            );
            await closePluginWindows(h);
          },
        },
        {
          // "Stop all" ends the app (main/stop-all.js:237): the last call of the session; win:close went in the refusal sweep.
          name: 'stop-all',
          ends: true,
          run: async (h) => {
            const w = await projectWin(h);
            await h.js(w, `void window.rawIpc.invoke('app:stop-all', [7]), true`);
          },
        },
      ],
    },
  ],
};
