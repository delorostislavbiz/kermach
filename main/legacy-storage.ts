// Moving a window's localStorage from file:// to kermach-app:// (t1409). Since t1404 the window is a different origin and its localStorage is empty:
// the right panel's width, the collapsed panel, the plugin tab and the filters were reset. The old values sit in the storage of the file:// origin
// of the same session. Once per installation the main process opens a hidden window on file://, takes the localStorage snapshot and hands it to the project window.
// The window applies the snapshot in preload.cjs before the page's first script, sets the mark kermach.legacy and sends storage:legacy-done;
// then the main process writes the file legacy-storage.done into the data folder and never opens that window again.
// If the snapshot was not taken (3 s without an answer, an error), the window receives null: nothing is copied, there is no mark, and the next opening tries again.
import { BrowserWindow } from 'electron';
import fs from 'fs';
import path from 'path';
import { TARGETS } from './paths.js';
import { allowed } from './sender.js';

let ctx: { dataDir: string; log: (m: string) => void } | null = null;
/** A snapshot {key: value}; null means it was not taken. */
let ready: Record<string, string> | null = null;
/** A snapshot is being taken. */
let pending: Promise<void> | null = null;

const doneFile = (): string => (ctx ? path.join(ctx.dataDir, 'legacy-storage.done') : '');
const isDone = (): boolean => {
  try {
    return !!ctx && fs.existsSync(doneFile());
  } catch {
    return false;
  }
};
const say = (m: string): void => {
  if (ctx) ctx.log(m);
};

/** Takes the file:// localStorage with a hidden window. An error or 3 s without an answer leaves ready null. */
function snapshot(): Promise<void> {
  return new Promise((resolve) => {
    let done = false;
    let w: BrowserWindow | null = null;
    const finish = (v: Record<string, string> | null, why: string): void => {
      if (done) return;
      done = true;
      ready = v;
      say(v ? `перенос localStorage: снято ключей ${Object.keys(v).length}` : `перенос localStorage: не снят (${why})`);
      try {
        if (w && !w.isDestroyed()) w.destroy();
      } catch {
        // the window is gone already
      }
      resolve();
    };
    setTimeout(() => finish(null, 'нет ответа за 3 с'), 3000);
    try {
      w = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true } });
      w.webContents.once('did-finish-load', () => {
        if (!w || w.isDestroyed()) return finish(null, 'окно закрыто');
        w.webContents.executeJavaScript('JSON.stringify(Object.fromEntries(Object.entries(localStorage)))').then(
          (s) => finish(JSON.parse(s) || {}, ''),
          (err) => finish(null, String(err)),
        );
      });
      w.webContents.once('did-fail-load', (_e, code, desc) => finish(null, `загрузка: ${code} ${desc}`));
      void w.loadFile(TARGETS.legacyStoragePage);
    } catch (err) {
      finish(null, String(err));
    }
  });
}

/** Whether the snapshot is ready for the window: if already moved, at once; otherwise after taking it (never more than one snapshot at a time). */
export function take(): Promise<void> {
  if (isDone() || ready) return Promise.resolve();
  if (!pending)
    pending = snapshot().finally(() => {
      pending = null;
    });
  return pending;
}

export function register(c: { dataDir: string; log: (m: string) => void }): void {
  if (ctx) return;
  ctx = c;
  // The group windows (contract/ipc/windows.ts) goes through main's IPC adapter (Migration 04 S6). storage:legacy keeps its own
  // check (OWN_CHECK): once the carry-over is done it answers null without one, as before.
  const serveWindows = (require('./ipc/adapter') as typeof import('./ipc/adapter.ts')).part('windows');
  serveWindows('storage:legacy', (e) => (!isDone() && allowed(e, 'storage:legacy') ? ready : null));
  serveWindows('storage:legacy-done', (e) => {
    if (!allowed(e, 'storage:legacy-done')) return;
    try {
      fs.writeFileSync(doneFile(), new Date().toISOString());
      say('перенос localStorage: применён, метка записана');
    } catch (err) {
      say(`метка переноса не записана: ${String(err)}`);
    }
  });
}
