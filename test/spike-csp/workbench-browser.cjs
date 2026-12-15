// The workbench's browser: a hidden Electron window that opens the `vp dev` page, as a plain browser would. It is not
// Kermach's window: no preload, no kermach-app scheme, no app code. It stays until the runner kills it by PID.
// Env: WB_URL, WB_OUT (the console lines), WB_DATA (its own user data folder).
'use strict';
const electron = require('electron');
electron.dialog.showErrorBox = () => {};
const fs = require('fs');
const OUT = process.env.WB_OUT;
const say = (m) => {
  try {
    fs.appendFileSync(OUT, `${m}\n`);
  } catch {
    // the runner says that the file is missing
  }
};
process.on('uncaughtException', (e) => {
  say(`uncaught: ${(e && e.stack) || e}`);
  electron.app.exit(1);
});
const { app, BrowserWindow } = electron;
app.setPath('userData', String(process.env.WB_DATA));
for (const k of ['show', 'showInactive', 'focus', 'restore', 'maximize']) BrowserWindow.prototype[k] = function () {};
void app.whenReady().then(() => {
  const w = new BrowserWindow({ show: false, width: 1200, height: 800, webPreferences: { sandbox: true } });
  w.webContents.on('console-message', (e) => say(`console ${e.level}: ${String(e.message).slice(0, 400)}`));
  w.webContents.on('did-finish-load', () => say(`loaded ${w.webContents.getURL()} visible=${w.isVisible()}`));
  w.webContents.on('did-fail-load', (_e, code, desc) => say(`failed ${code} ${desc}`));
  void w.loadURL(String(process.env.WB_URL));
});
