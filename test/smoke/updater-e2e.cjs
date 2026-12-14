// The updater end to end, the half that runs inside Electron (the other half: test/smoke/run-updater.mts).
// It starts the whole app from the tree's own build (dist/main/main.js), hidden, on its own data dir and daemon pipe, then drives
// the update path of main/update.js in the app's own process, case after case: check -> download -> install.
// The app is the one that loaded update.js, so the update network runs on MainRuntime, as for a user. The probe seams are set by code
// in this process: setProbeApi(<case address>) and check({ locations }); main/update.js reads no environment variable (t1634).
// Usage: electron test/smoke/updater-e2e.cjs     (env from the runner: KERMACH_DATA, KERMACH_PIPE, UPD_BASE, UPD_CASES, UPD_STEPS,
// UPD_PROJECT, KERMACH_STUB_OUT, SMOKE_OUT). The result is one JSON file at SMOKE_OUT.
'use strict';
const electron = require('electron');
electron.dialog.showErrorBox = () => {};
const fs = require('fs');
const path = require('path');

const OUT = process.env.SMOKE_OUT;
const result = { isPackaged: null, registered: false, dataDir: '', cases: [], errors: [] };
const write = (code) => {
  try {
    fs.writeFileSync(OUT, JSON.stringify(result, null, 2) + '\n');
  } catch {
    // the runner says that the file is missing
  }
  electron.app.exit(code);
};
process.on('uncaughtException', (e) => {
  result.errors.push(`uncaught: ${(e && e.stack) || e}`);
  write(1);
});

const ROOT = path.join(__dirname, '..', '..');
const DATA = process.env.KERMACH_DATA;
// The shared guard of every entry point (docs/answers-03-r30.md §2): this run talks only to the pipe its runner made.
const guard = require('../guard.cjs');
guard.assertIsolated({ pipe: process.env.KERMACH_PIPE, data: DATA }, 'updater-e2e');
guard.installNetGuard();
guard.adopt(String(process.env.KERMACH_PIPE));
process.env.KERMACH_CODEX_LIMITS = '0';
process.env.KERMACH_AGENT_LIMITS = '0';
for (const k of ['KERMACH_SOUND', 'KERMACH_AUTOSTART', 'KERMACH_CARD', 'TERMINALUS_CARD', 'ELECTRON_RUN_AS_NODE'])
  delete process.env[k];

const { app, BrowserWindow } = electron;
for (const k of ['show', 'showInactive', 'focus', 'restore', 'maximize']) BrowserWindow.prototype[k] = function () {};
electron.dialog.showErrorBox = (_t, m) => {
  result.errors.push(`error box: ${String(m)}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const wins = () => BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed());
const entry = require('../app-entry.cjs').appEntry(ROOT);
const LOG = path.join(DATA, 'logs', 'main.log');
const readLog = () => {
  try {
    return fs.readFileSync(LOG, 'utf8');
  } catch {
    return '';
  }
};
const STUB = process.env.KERMACH_STUB_OUT;
const BASE = process.env.UPD_BASE;
const CASES = String(process.env.UPD_CASES || '')
  .split(',')
  .filter(Boolean);
// What to do after a check, per case: the steps are named by the runner so that a case which must not download says so there.
const STEPS = JSON.parse(process.env.UPD_STEPS || '{}');

const sha256 = (file) => require('crypto').createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const listUpdates = () => {
  try {
    return fs.readdirSync(path.join(DATA, 'updates')).sort();
  } catch {
    return [];
  }
};
/** The stub's file: up to 10 s, then read and removed, so that the next case starts without it. */
async function takeStub(wait) {
  for (let i = 0; i < (wait ? 100 : 1); i++) {
    if (fs.existsSync(STUB)) {
      // The stub writes a temporary file and moves it, so a file that is there is whole. It may still be running: give it a moment to exit.
      await sleep(500);
      const o = JSON.parse(fs.readFileSync(STUB, 'utf8'));
      fs.rmSync(STUB, { force: true });
      return o;
    }
    await sleep(100);
  }
  return null;
}

void app.whenReady().then(async () => {
  try {
    let loaded = [];
    for (let i = 0; i < 120 && !loaded.length; i++) {
      await sleep(500);
      loaded = wins().filter(
        (w) =>
          !w.webContents.isLoading() && w.webContents.getURL() && !/legacy-storage\.html/.test(w.webContents.getURL()),
      );
    }
    result.windowLoaded = loaded.length > 0;
    result.visibleWindows = wins().filter((w) => w.isVisible()).length;
    result.isPackaged = app.isPackaged;
    result.dataDir = require(path.join(ROOT, 'daemon', 'protocol.js')).DATA_DIR;
    // settings.register has called update.register by now: it serves the update channels through the adapter.
    const ipcAdapter = require(path.join(entry.mainDir, 'ipc', 'adapter.js'));
    for (let i = 0; i < 60 && !result.registered; i++) {
      result.registered = ipcAdapter.registered().has('update:check');
      if (!result.registered) await sleep(500);
    }
    // The same module instance as the app's: the require cache is keyed by the file.
    const update = require(path.join(entry.mainDir, 'update.js'));
    const here = path.dirname(process.execPath);
    for (const name of CASES) {
      const c = { name, progress: [] };
      const logFrom = readLog().length;
      update.setProbeApi(`${name === 'refused' ? process.env.UPD_REFUSED_BASE : BASE}/${name}/releases`);
      const t0 = Date.now();
      c.check = await update.check({ locations: [here] });
      c.checkMs = Date.now() - t0;
      const steps = STEPS[name] || [];
      if (steps.includes('download')) {
        c.download = await update.download((pct) => c.progress.push(pct));
        c.afterDownload = listUpdates();
        const file = path.join(DATA, 'updates', 'Kermach-Setup.exe');
        if (fs.existsSync(file)) c.fileSha = sha256(file);
      }
      if (steps.includes('install')) {
        c.install = await update.install();
        c.stub = await takeStub(c.install && c.install.ok);
      } else c.stub = await takeStub(false);
      c.log = readLog().slice(logFrom).split(/\r?\n/).filter(Boolean);
      result.cases.push(c);
    }
    update.setProbeApi('');
    write(0);
  } catch (e) {
    result.errors.push(`error: ${(e && e.stack) || e}`);
    write(1);
  }
});

process.argv.push('--project', process.env.UPD_PROJECT);
// The tree's own entry: dist/main/main.js, the build of main/ (test/app-entry.cjs).
require(entry.entry);
