// One copy of the app for run-start-during-exit.cjs, which starts two; the app starts the third by itself with the same command
// line, so that one is this file too. Nothing is shown. What a copy does is a line in SMOKE_NOTES: the number of its process and
// one word, `window` (the Projects window has its page), `exit` (the last window is closed, the exit has begun) or `error`.
// The first copy closes its window and ends only when the file SMOKE_GO is there; the others end when SMOKE_END is there.
'use strict';
const electron = require('electron');
const fs = require('fs');
const path = require('path');
const note = (word) => {
  try {
    fs.appendFileSync(String(process.env.SMOKE_NOTES), `${process.pid} ${word}\n`);
  } catch {}
};
const failed = (e) => {
  note(`error ${String((e && e.stack) || e).replace(/\s+/g, ' ')}`);
  electron.app.exit(1);
};
process.on('uncaughtException', failed);
process.on('unhandledRejection', failed);
electron.dialog.showErrorBox = (_title, text) => note(`error ${String(text).replace(/\s+/g, ' ')}`);

process.env.KERMACH_DATA = process.env.SMOKE_DATA;
process.env.KERMACH_PIPE = process.env.SMOKE_PIPE;
const guard = require('../guard.cjs');
guard.assertIsolated({ pipe: process.env.KERMACH_PIPE, data: process.env.KERMACH_DATA }, 'start-during-exit');
guard.installNetGuard();
guard.adopt(String(process.env.KERMACH_PIPE));
process.env.KERMACH_CODEX_LIMITS = '0';
process.env.KERMACH_AGENT_LIMITS = '0';
for (const k of ['KERMACH_AUTOSTART', 'ELECTRON_RUN_AS_NODE']) delete process.env[k];

const { app, BrowserWindow } = electron;
for (const k of ['show', 'showInactive', 'focus', 'restore', 'maximize']) BrowserWindow.prototype[k] = function () {};
const there = (file) => fs.existsSync(String(file));
const when = (ready, then) => {
  const timer = setInterval(() => {
    if (!ready()) return;
    clearInterval(timer);
    then();
  }, 50);
};
// The runner waits less: no copy is left behind, whatever happens.
setTimeout(() => app.exit(1), 120000);

/** The copy that was started first: it makes the file of the notes. */
const first = !there(process.env.SMOKE_NOTES);
note('start');
app.on('web-contents-created', (_e, wc) => {
  wc.on('did-finish-load', () => {
    if (!wc.getURL().includes('/dist/projects.html')) return;
    note('window');
    if (!first || there(process.env.SMOKE_GO)) return;
    // The exit takes long, as with a slow disk. The handler is put after the one of the app, which has seen the exit by then.
    app.on('will-quit', (e) => {
      if (there(process.env.SMOKE_GO)) return;
      e.preventDefault();
      when(
        () => there(process.env.SMOKE_GO),
        () => app.quit(),
      );
      note('exit');
    });
    setImmediate(() => BrowserWindow.fromWebContents(wc).close());
  });
});
if (!first)
  when(
    () => there(process.env.SMOKE_END),
    () => app.exit(0),
  );

// The tree's own entry: dist/main/main.js, the build of main/ (test/app-entry.cjs).
require(require('../app-entry.cjs').appEntry(path.join(__dirname, '..', '..')).entry);
