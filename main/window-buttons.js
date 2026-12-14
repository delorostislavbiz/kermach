// @ts-check
// The buttons of the custom title bar (minimize, maximize, close) for any program window without a system frame.
// The handlers are attached by the first window to open, once per process: when launched with --project, the Projects window is not opened at all.
const { BrowserWindow } = require('electron');
const sender = require('./sender');

let done = false;

function register() {
  if (done) return;
  done = true;
  // The group windows (contract/ipc/windows.ts) goes through main's IPC adapter (Migration 04 S6).
  const serveWindows = require('./ipc/adapter').part('windows');
  serveWindows('win:min', (e) => {
    if (!sender.allowed(e, 'win:min')) return;
    BrowserWindow.fromWebContents(e.sender)?.minimize();
  });
  serveWindows('win:max', (e) => {
    if (!sender.allowed(e, 'win:max')) return;
    const w = BrowserWindow.fromWebContents(e.sender);
    if (w) w.isMaximized() ? w.unmaximize() : w.maximize();
  });
  serveWindows('win:close', (e) => {
    if (!sender.allowed(e, 'win:close')) return;
    BrowserWindow.fromWebContents(e.sender)?.close();
  });
}

module.exports = { register };
