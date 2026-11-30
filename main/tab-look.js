// @ts-check
// Вид вкладки, её имя на ярлыке, цвет и значок (t645). Вынесено из terminals.js: то же имя нужно уведомлению (sound.js, notify.js).
// agents.js (с electron и настройками) — при первом вопросе о виде агента: sound.js грузят и проверки под Node с подменами (t338).

/** @returns {typeof import('./agents')} */
const agents = () => require('./agents');

/** Что ставится новой вкладке. Цвета — из палитры макета. */
const KINDS = /** @type {const} */ ({
  claude: { title: 'Claude', color: '#2091F6', icon: 'bot' },
  codex: { title: 'Codex', color: '#ECA855', icon: 'cpu' },
  shell: { title: 'Терминал', color: '#8D91A5', icon: 'terminal' },
  // Claude на кредитах API (t1357): имя без «Claude Code» — так требуют правила Anthropic для сторонних программ (ТЗ).
  credits: { title: 'Claude Agent · кредиты', color: '#20A98C', icon: 'bot' },
});

/**
 * Агент из системы (t183): вид 'agent:<id>', id — из каталога main\agents.js, кроме Claude и Codex. Нет такого — пусто.
 * @param {unknown} kind
 */
const agentOf = (kind) => (typeof kind === 'string' && kind.startsWith('agent:') ? agents().extra(kind.slice(6)) : null);

/** Имя, цвет и значок новой вкладки по виду: свои виды — из KINDS, агенты из системы — из каталога. @param {string} kind */
function lookOf(kind) {
  const a = agentOf(kind);
  if (a) return { title: a.title, ...agents().LOOK };
  return KINDS[/** @type {keyof typeof KINDS} */ (kind)] || KINDS.shell;
}

/** Вид вкладки по терминалу демона. Старые терминалы без цвета и значка получают их по виду. Агента нет в каталоге — «Терминал». @param {any} s */
function kindOf(s) {
  const k = s.meta && s.meta.kind;
  return k === 'claude' || k === 'codex' || k === 'credits' || agentOf(k) ? k : 'shell';
}

/** Заголовок, который Claude пишет до первого вопроса, — не тема: вкладки остаются «Claude», «Claude 2». */
const NO_TOPIC = new Set(['Claude Code']);

/**
 * Имя вкладки на экране. У Claude — тема разговора из заголовка терминала (autoTitle от демона), пока имя не дали вручную.
 * У Codex и «Терминала» — своё имя: их заголовки не проверялись, а PowerShell пишет туда своё.
 * Старый демон (этап 1) autoTitle не знает — тогда своё имя и у Claude.
 * @param {any} s
 */
function shownTitle(s) {
  const own = s.title || lookOf(kindOf(s)).title;
  return kindOf(s) === 'claude' && !s.titleManual && s.autoTitle && !NO_TOPIC.has(s.autoTitle) ? s.autoTitle : own;
}

// ——— Свои иконки вкладок (t2117) ———
// Файл <папка данных>\tab-icons.json: [{ id, name, vb, body }]. body — уже очищенная разметка (renderer\icons.js cleanSvg);
// при чтении файла и при добавлении разбор идёт заново: окно присылает сырой текст файла, главный процесс сам решает, что сохранить.
// Принятые иконки попадают в GRID этого процесса (setOwn) — по нему projects.checkLook пропускает значок вкладки и проекта.

/** @type {string} */
let iconsFile = '';
/** @type {(m: string) => void} */
let iconsLog = () => {};

/** @returns {{ id: string, name: string, vb: string, body: string }[]} */
function readIcons() {
  /** @type {any} */
  let raw = [];
  try { raw = JSON.parse(require('fs').readFileSync(iconsFile, 'utf8')); } catch (e) { if (/** @type {any} */ (e).code !== 'ENOENT') iconsLog(`свои иконки: файл не прочитан: ${e}`); }
  return listIcons(Array.isArray(raw) ? raw : []);
}

/** Через тот же разбор, что в окне: в ответе только то, что прошло. @param {any[]} raw */
function listIcons(raw) {
  const Icons = require('../renderer/icons');
  const ids = Icons.setOwn(raw);
  return ids.map((/** @type {string} */ id) => { const o = Icons.ownOf(id); return { id, name: o.name, vb: o.vb, body: o.body }; });
}

/** @param {{ id: string, name: string, vb: string, body: string }[]} list */
function writeIcons(list) {
  const fs = require('fs');
  const tmp = `${iconsFile}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(list, null, 1));
  fs.renameSync(tmp, iconsFile);
}

/**
 * Добавить иконку из текста файла .svg. Ответ { id, list } или { error: 'big' | 'bad' | 'empty' | 'many' }.
 * @param {unknown} text @param {unknown} name
 */
function addIcon(text, name) {
  const Icons = require('../renderer/icons');
  if (typeof text !== 'string') return { error: 'bad' };
  if (Buffer.byteLength(text, 'utf8') > Icons.MAX_OWN_FILE) return { error: 'big' };
  const c = Icons.cleanSvg(text);
  if ('error' in c) return { error: c.error };
  const id = `my-${require('crypto').createHash('sha256').update(`${c.vb}|${c.body}`).digest('hex').slice(0, 12)}`;
  const list = readIcons();
  if (!list.some((o) => o.id === id)) {
    if (list.length >= Icons.MAX_OWN) return { error: 'many' };
    list.push({ id, name: Icons.ownName(String(name || '').replace(/\.svg$/i, '')), vb: c.vb, body: c.body });
  }
  const out = listIcons(list);
  writeIcons(out);
  iconsLog(`свои иконки: добавлена ${id}, всего ${out.length}`);
  return { id, list: out };
}

/** @param {unknown} id */
function removeIcon(id) {
  const list = readIcons().filter((o) => o.id !== id);
  const out = listIcons(list);
  writeIcons(out);
  iconsLog(`свои иконки: удалена ${String(id).slice(0, 20)}, всего ${out.length}`);
  return { list: out };
}

/**
 * Каналы окна: tabIcons:list (синхронно), tabIcons:add, tabIcons:remove; после правки всем окнам — tabIcons:changed.
 * Electron — только здесь: модуль грузят и проверки под Node.
 * @param {{ dataDir: string, log: (m: string) => void }} o
 */
function initIcons(o) {
  // Один раз на процесс (t2124): зовут main.js и register окон «Проекты» и проекта. Окно с preload.cjs без обработчика
  // tabIcons:list зависает на sendSync после перезагрузки страницы — поэтому окно само ставит обработчик, а не надеется на main.js.
  if (iconsFile) return;
  const { ipcMain, BrowserWindow } = require('electron');
  const sender = require('./sender');
  iconsFile = require('path').join(o.dataDir, 'tab-icons.json');
  iconsLog = o.log;
  readIcons();
  const tell = (/** @type {unknown} */ list) => { for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send('tabIcons:changed', list); };
  ipcMain.on('tabIcons:list', (e) => { e.returnValue = sender.allowed(e, 'tabIcons:list') ? readIcons() : []; });
  ipcMain.handle('tabIcons:add', (e, text, name) => {
    if (!sender.allowed(e, 'tabIcons:add')) return sender.refused();
    try { const r = addIcon(text, name); if ('list' in r) tell(r.list); return r; } catch (err) { iconsLog(`свои иконки: не добавлена: ${err}`); return { error: 'bad' }; }
  });
  ipcMain.handle('tabIcons:remove', (e, id) => {
    if (!sender.allowed(e, 'tabIcons:remove')) return sender.refused();
    try { const r = removeIcon(id); tell(r.list); return r; } catch (err) { iconsLog(`свои иконки: не удалена: ${err}`); return { error: 'bad' }; }
  });
}

module.exports = { KINDS, agentOf, lookOf, kindOf, NO_TOPIC, shownTitle, initIcons, addIcon, removeIcon, readIcons };
