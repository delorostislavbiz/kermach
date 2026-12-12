// @ts-check
// The buttons of the custom title bar (minimize, maximize, close) for any program window without a system frame.
// The handlers are attached by the first window to open, once per process: when launched with --project, the Projects window is not opened at all.
const { BrowserWindow, ipcMain } = require('electron');
const sender = require('./sender');

let done = false;

function register() {
  if (done) return;
  done = true;
  ipcMain.on('win:min', (e) => {
    if (!sender.allowed(e, 'win:min')) return;
    BrowserWindow.fromWebContents(e.sender)?.minimize();
  });
  ipcMain.on('win:max', (e) => {
    if (!sender.allowed(e, 'win:max')) return;
    const w = BrowserWindow.fromWebContents(e.sender);
    if (w) w.isMaximized() ? w.unmaximize() : w.maximize();
  });
  ipcMain.on('win:close', (e) => {
    if (!sender.allowed(e, 'win:close')) return;
    BrowserWindow.fromWebContents(e.sender)?.close();
  });
}

module.exports = { register };
