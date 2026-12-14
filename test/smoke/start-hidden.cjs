// The app as `pnpm start` starts it, with no window ever shown (tests only; scripts/start.cjs, KERMACH_START_HIDDEN=1).
// It runs the tree's own entry (package.json `main`) in the environment start.cjs made: the sandbox of channel next.
// With KERMACH_START_PROBE=<file> it writes, once a window has loaded, what this process found:
// the channel, the data folder and the pipe; whether a window is visible; whether the automations of tab events are
// loaded; what an update check answers; what a call of the Task Scheduler answers. It never exits by itself: the test
// that started it closes it by its process tree.
'use strict';
const electron = require('electron');
electron.dialog.showErrorBox = () => {};
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const OUT = process.env.KERMACH_START_PROBE || '';
const write = (o) => {
  if (!OUT) return;
  try {
    fs.writeFileSync(OUT, JSON.stringify(o, null, 2) + '\n');
  } catch {
    // the test that reads the file says that it is missing
  }
};
process.on('uncaughtException', (e) => {
  write({ uncaught: String((e && e.stack) || e) });
  electron.app.exit(1);
});
// The app and the daemon it starts never see the switches of this file.
delete process.env.KERMACH_START_HIDDEN;
delete process.env.KERMACH_START_PROBE;

const { app, BrowserWindow } = electron;
for (const k of ['show', 'showInactive', 'focus', 'restore', 'maximize']) BrowserWindow.prototype[k] = function () {};
const errors = [];
electron.dialog.showErrorBox = (_t, m) => {
  errors.push(String(m));
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const wins = () => BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed());

const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const entry = path.join(ROOT, pkg.main || 'main/main.js');

if (OUT)
  void app.whenReady().then(async () => {
    let loaded = [];
    for (let i = 0; i < 60 && !loaded.length; i++) {
      await sleep(500);
      loaded = wins().filter(
        (w) =>
          !w.webContents.isLoading() && w.webContents.getURL() && !/legacy-storage\.html/.test(w.webContents.getURL()),
      );
    }
    const protocol = require(path.join(ROOT, 'daemon', 'protocol.js'));
    const mainDir = path.dirname(entry);
    let update;
    try {
      update = await require(path.join(mainDir, 'update.js')).check();
    } catch (e) {
      update = { threw: String((e && e.message) || e) };
    }
    let schtasks;
    try {
      schtasks = await require(path.join(ROOT, 'plugins', 'automations', 'schedule.js')).schtasks([
        '/Query',
        '/TN',
        '\\Kermach\\',
      ]);
    } catch (e) {
      schtasks = { threw: String((e && e.message) || e) };
    }
    write({
      pid: process.pid,
      channel: protocol.CHANNEL,
      dataDir: protocol.DATA_DIR,
      pipe: protocol.PIPE,
      windows: wins().map((w) => path.basename(w.webContents.getURL().split('?')[0])),
      loaded: loaded.length,
      visible: wins().filter((w) => w.isVisible()).length,
      errors,
      automationEventsLoaded: Object.keys(require.cache).some((k) => /automations[\\/]events\.js$/.test(k)),
      update,
      schtasks,
    });
  });

require(entry);
