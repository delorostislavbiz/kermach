// @ts-check
// Мост окна автоматизаций (t252). Свой preload, не общий main\preload.cjs: окну не нужны терминалы и проекты.
// Отправителя проверяет plugins\automations\app.js (fromWindow). kermach.settings — ровно то, что берут renderer\theme.js и i18n.js.
const { contextBridge, ipcRenderer } = require('electron');

/** @param {string} ch @param {(...a: any[]) => void} cb */
const on = (ch, cb) => { const f = (/** @type {any} */ _e, /** @type {any[]} */ ...a) => cb(...a); ipcRenderer.on(ch, f); return () => ipcRenderer.removeListener(ch, f); };

contextBridge.exposeInMainWorld('auto', {
  list: () => ipcRenderer.invoke('auto:list'),
  /** @param {string} dir */
  runs: (dir) => ipcRenderer.invoke('auto:runs', dir),
  /** @param {string} dir @param {string} stamp */
  run: (dir, stamp) => ipcRenderer.invoke('auto:run', dir, stamp),
  /** @param {any} form */
  save: (form) => ipcRenderer.invoke('auto:save', form),
  /** @param {string} dir @param {boolean} on */
  toggle: (dir, on) => ipcRenderer.invoke('auto:toggle', dir, on),
  /** @param {string} dir */
  remove: (dir) => ipcRenderer.invoke('auto:delete', dir),
  /** @param {string} dir */
  runNow: (dir) => ipcRenderer.invoke('auto:run-now', dir),
  /** «Войти на сайты» (t1922): окно входа в хранилище автоматизаций. @param {string} project @param {string} url */
  login: (project, url) => ipcRenderer.invoke('auto:login', project || '', url),
  /** «Стоп» идущего прогона (t1903). @param {string} dir */
  stop: (dir) => ipcRenderer.invoke('auto:stop', dir),
  /** «Продолжить» прогон разговором во вкладке проекта (t1904). @param {string} dir @param {string} stamp */
  resume: (dir, stamp) => ipcRenderer.invoke('auto:continue', dir, stamp),
  /** «Открыть итог» пачки (t2139). @param {string} dir @param {string} stamp */
  batchOpen: (dir, stamp) => ipcRenderer.invoke('auto:batch-open', dir, stamp),
  /** @param {string} dir @param {string} [stamp] */
  folder: (dir, stamp) => ipcRenderer.invoke('auto:folder', dir, stamp || ''),
  /** Правка прогона в копии (t1920): what — diff, merge или drop. @param {string} dir @param {string} stamp @param {string} what */
  copy: (dir, stamp, what) => ipcRenderer.invoke('auto:copy', dir, stamp, what),
  /** Невлитые копии автоматизации (t1920). @param {string} dir */
  copies: (dir) => ipcRenderer.invoke('auto:copies', dir),
  /** Лимит денег в месяц на прогоны с API-ключом (t1910). @param {number | string} v */
  spendLimit: (v) => ipcRenderer.invoke('auto:spend-limit', v),
  /** Скрипт автоматизации: текст и хэш для просмотра (t1911). @param {string} dir */
  script: (dir) => ipcRenderer.invoke('auto:script', dir),
  /** «Да, включить» скрипт: хэш того, что человек видел (t1911); net — сетевые команды с красного экрана (t2034). @param {string} dir @param {string} hash @param {string[]} [net] */
  scriptOk: (dir, hash, net) => ipcRenderer.invoke('auto:script-ok', dir, hash, Array.isArray(net) ? net : []),
  /** Скилл или команда за пределами компьютера: что разрешать (t1912). @param {string} dir @param {'skill' | 'ext'} kind @param {string} name */
  perm: (dir, kind, name) => ipcRenderer.invoke('auto:perm', dir, kind, name),
  /** «Да, разрешить» скилл (по хэшу) или команду (по тексту) (t1912). @param {string} dir @param {'skill' | 'ext'} kind @param {string} name @param {string} [hash] */
  permOk: (dir, kind, name, hash) => ipcRenderer.invoke('auto:perm-ok', dir, kind, name, hash || ''),
  /** Правка агентом: «было — стало» и хэш того, что сейчас (t1915). @param {string} dir */
  review: (dir) => ipcRenderer.invoke('auto:review', dir),
  /** «Посмотреть и включить» правку агента: хэш того, что человек видел (t1915). @param {string} dir @param {string} hash */
  reviewOk: (dir, hash) => ipcRenderer.invoke('auto:review-ok', dir, hash),
  /** Готовые шаблоны на языке окна (t1913). */
  templates: () => ipcRenderer.invoke('auto:templates'),
  /** Создать автоматизацию из шаблона — выключенной (t1913). @param {string} id @param {string} project */
  fromTemplate: (id, project) => ipcRenderer.invoke('auto:from-template', id, project || ''),
  /** «Создать с агентом» (t2115): текст человека — вкладке claude с инструкцией kermach auto guide. @param {string} text @param {string} project '' — общая */
  compose: (text, project) => ipcRenderer.invoke('auto:compose', String(text || ''), project || ''),
  /** @param {'min' | 'max' | 'close'} what */
  win: (what) => ipcRenderer.send('auto:win', what),
  /** @param {() => void} cb */
  onChanged: (cb) => on('auto:changed', cb),
  /** Окно уже открыто, его открыли снова с другим отбором. @param {(project: string) => void} cb */
  onFilter: (cb) => on('auto:filter', cb),
});

contextBridge.exposeInMainWorld('kermach', {
  settings: {
    look: () => ipcRenderer.sendSync('auto:look'),
    dict: () => ipcRenderer.sendSync('auto:dict'),
    /** @param {(s: any) => void} cb */
    onChanged: (cb) => on('settings:changed', cb),
  },
});
