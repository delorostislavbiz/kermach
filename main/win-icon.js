// @ts-check
// Свой значок и своя кнопка на панели задач у отдельных окон программы (t2116): «Дашборд», «Дела», «Автоматизации»,
// окно входа на сайт у автоматизаций. Раньше у них был значок программы, и Windows собирала их в одну кнопку с окнами проектов.
// «Проекты» — без своего значка (t2129): оно под значком программы, щелчок по закреплённому Kermach открывает его, как до t2116.
// Как у окна проекта (project-window.js): свой appId — своя кнопка, значок окна — на кнопке, в Alt+Tab и в миниатюре.
// Значки — src\icons\win-<имя>.ico, нарисованы из win-<имя>.svg (spikes\t2116-tray\make-icons.js).
// Заголовок этих окон рисует страница (frame: false) — значок там не меняется. macOS значков окон не показывает.

const fs = require('fs');
const path = require('path');

/** @typedef {'dashboard' | 'tasks' | 'automations' | 'login'} WinName */

/** @param {WinName} name */
const file = (name) => path.join(__dirname, '..', 'icons', `win-${name}.ico`);

/**
 * Поле icon для new BrowserWindow: значок стоит с первого кадра. Нет файла или не Windows — пусто.
 * @param {WinName} name
 * @returns {{ icon?: string }}
 */
function option(name) {
  if (process.platform !== 'win32') return {};
  const f = file(name);
  return fs.existsSync(f) ? { icon: f } : {};
}

/**
 * Своя кнопка на панели задач: appId Kermach.w.<имя>. Звать сразу после new BrowserWindow, до показа.
 * @param {Electron.BrowserWindow} win @param {WinName} name
 */
function dress(win, name) {
  if (process.platform !== 'win32') return;
  win.setAppDetails({ appId: `Kermach.w.${name}` });
}

module.exports = { option, dress, file };
