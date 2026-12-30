// A t1216 wrapper over main.js (modelled on t216-relaunch\launch.js): the windows are hidden, the rest is main.js as it is.
// T1216_SRC is the code root (src or a copy of the old code). If the T1216_CLOSE file exists, after opening the Projects window the program
// deletes the file, closes the window (exit: no windows) and holds the exit for T1216_SLOW ms with its own will-quit - like a live slow read or a Codex poll.
// Every process appends a line to T1216_PIDS: time, pid, event.
process.on('uncaughtException', (e) => { note(`uncaughtException: ${e && e.stack || e}`); require('electron').app.exit(1); });
const fs = require('fs');
const path = require('path');
const { app, BrowserWindow, dialog } = require('electron');

const SRC = process.env.T1216_SRC;
const CLOSE = process.env.T1216_CLOSE;
const PIDS = process.env.T1216_PIDS;
const SLOW = Number(process.env.T1216_SLOW || 3000);
function note(m) { try { fs.appendFileSync(PIDS, `${Date.now()} ${process.pid} ${m}\n`); } catch {} }

dialog.showErrorBox = (_t, m) => note(`showErrorBox: ${String(m).split('\n')[0]}`);
dialog.showMessageBox = async () => { note('вопрос showMessageBox — отказ'); return { response: 1, checkboxChecked: false }; };
for (const k of ['show', 'focus', 'restore', 'maximize']) BrowserWindow.prototype[k] = function () {};
note('запуск');
app.on('quit', () => note('quit'));
app.on('browser-window-created', (_e, w) => {
  w.webContents.once('did-finish-load', () => note(`окно: ${w.getTitle()}`));
  // [kermach-next] The new page sets its Russian title after it has loaded.
  w.on('page-title-updated', (_e2, title) => note(`окно: ${title}`));
  w.on('closed', () => note('окно закрыто'));
});
setTimeout(() => { note('не уложилась в 60 с'); app.exit(1); }, 60000);

let mine = false;
let held = 0;
app.whenReady().then(async () => {
  for (let i = 0; i < 200; i++) {
    const w = BrowserWindow.getAllWindows().find((x) => !x.isDestroyed() && x.getTitle() === 'Kermach — Проекты');
    // [kermach-next] The window of the new page has its title before its page: main first takes the snapshot of the old
    // localStorage in a hidden window (t1409). Closed then, it would leave that window to open after it.
    if (w && w.webContents.getURL() && !w.webContents.isLoading()) {
      note('окно «Проекты» открыто');
      try { fs.unlinkSync(CLOSE); mine = true; } catch {}
      if (!mine) return;
      // Our slow exit is installed after main.js: its will-quit has run earlier and knows that the exit is under way.
      // We hold it for a time span, not once (t1332): main.js has its own waits on exit (the exec-worker threads), it calls app.quit
      // again, and the second will-quit without a delay let the program out in milliseconds - B did not find A's exit in progress.
      app.on('will-quit', (e) => {
        if (!held) { held = Date.now() + SLOW; note(`выход держится ${SLOW} мс`); }
        const left = held - Date.now();
        if (left <= 0) return;
        e.preventDefault();
        setTimeout(() => app.quit(), left);
      });
      note('закрываю окно «Проекты»');
      w.close();
      return;
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  note('окна «Проекты» нет за 20 с');
});

// The tree's entry (Migration 04 S4): dist/main/main.js when the tree is built, main/main.js for old code.
require(require(path.join(__dirname, '..', '..', '..', 'app-entry.cjs')).appEntry(SRC).entry);
