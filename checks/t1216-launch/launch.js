// Обёртка t1216 над main.js (по образцу t216-relaunch\launch.js): окна скрыты, остальное — main.js как есть.
// T1216_SRC — корень кода (src или копия старого кода). Файл T1216_CLOSE есть — программа после открытия окна «Проекты»
// удаляет файл, закрывает окно (выход: окон нет) и держит выход T1216_SLOW мс своим will-quit — как живое медленное чтение или опрос Codex.
// Каждый процесс дописывает строку в T1216_PIDS: время, номер, событие.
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
  w.on('closed', () => note('окно закрыто'));
});
setTimeout(() => { note('не уложилась в 60 с'); app.exit(1); }, 60000);

let mine = false;
let held = 0;
app.whenReady().then(async () => {
  for (let i = 0; i < 200; i++) {
    const w = BrowserWindow.getAllWindows().find((x) => !x.isDestroyed() && x.getTitle() === 'Kermach — Проекты');
    if (w && !w.webContents.isLoading()) {
      note('окно «Проекты» открыто');
      try { fs.unlinkSync(CLOSE); mine = true; } catch {}
      if (!mine) return;
      // Свой медленный выход ставим после main.js: его will-quit отработал раньше и знает, что выход идёт.
      // Держим по сроку, а не один раз (t1332): у main.js на выходе бывают свои ожидания (потоки exec-worker), он зовёт app.quit
      // повторно, и второй will-quit без задержки выпускал программу через миллисекунды — B не заставал выход A.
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

require(path.join(SRC, 'main', 'main.js'));
