// The buttons of the custom title bar (minimize, maximize, close) for any program window without a system frame.
// The handlers are attached by the first window to open, once per process: when launched with --project, the Projects window is not opened at all.
import { BrowserWindow } from 'electron';
import { allowed } from './sender.ts';

let done = false;

export function register(): void {
  if (done) return;
  done = true;
  // The group windows (contract/ipc/windows.ts) goes through main's IPC adapter (Migration 04 S6).
  const serveWindows = (require('./ipc/adapter') as typeof import('./ipc/adapter.ts')).part('windows');
  serveWindows('win:min', (e) => {
    if (!allowed(e, 'win:min')) return;
    BrowserWindow.fromWebContents(e.sender)?.minimize();
  });
  serveWindows('win:max', (e) => {
    if (!allowed(e, 'win:max')) return;
    const w = BrowserWindow.fromWebContents(e.sender);
    if (!w) return;
    if (w.isMaximized()) w.unmaximize();
    else w.maximize();
  });
  serveWindows('win:close', (e) => {
    if (!allowed(e, 'win:close')) return;
    BrowserWindow.fromWebContents(e.sender)?.close();
  });
}
