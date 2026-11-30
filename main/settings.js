// @ts-check
// Настройки программы (t181): шрифт окон (масштаб страницы), шрифт терминала, звук сигнала, сдвиг шрифта просмотра Markdown (t242). Общие на все окна.
// Лежат в settings.json папки данных. Нет файла или он испорчен — умолчания, одна строка в main.log, программа работает.
// Любое изменение сразу пишется на диск, рассылается всем окнам (settings:changed) и применяется к масштабу окон.
// Масштаб страницы — setZoomFactor окна; шрифт терминала страница делит на масштаб, чтобы видимый размер букв не менялся.
const { ipcMain, webContents, app, nativeTheme, systemPreferences, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const sender = require('./sender');
const uiThemes = require('./ui-themes');

/** Шаги шрифта окон, %. */
const ZOOMS = [90, 100, 110, 125];
const TERM_MIN = 10;
const TERM_MAX = 28;
/** Сдвиг шрифта просмотра Markdown от «Шрифта терминала», px: кнопки A−/A+ (t242). Видимый размер окно держит в TERM_MIN…TERM_MAX. */
const MD_SHIFT = TERM_MAX - TERM_MIN;
/** Порог сна вкладки Claude (t1751, t1771), минуты: 0 — не усыплять, не больше суток. Дробь — для проб. */
const SLEEP_MAX = 1440;
const DEFAULTS = { uiZoom: 100, termFont: 17, mdShift: 0, sound: true, notify: true, copySelect: true, sleepMin: 60, theme: '', ui: uiThemes.DEFAULT_UI, appearance: 'system', lang: '', projectsBase: '', inboxDir: '', plugins: {}, pluginMain: {}, agents: {}, pluginSettings: {}, layoutPresets: [] };
/** Предел мешка настроек одного плагина в JSON, знаков (t256): больше — запись отклоняется, остаётся прежняя. */
const BAG_MAX = 64 * 1024;
/**
 * Изменчивые ключи мешков плагинов (t1870): состояние работы, а не выбор человека. «Роадмап» меняет их на каждом событии карты
 * (запуск, «готово», проверяющий, круг статусов — d829), а запись settings.json — файл целиком (у Ростислава 95 КБ),
 * рассылка всем окнам, подписчики и строка «настройки:» в main.log. Они лежат в своём файле папки данных плагина:
 * plugins-data\<плагин>\run-state.json { v: 1, <ключ>: … }. Плагин видит их в своём мешке как раньше (get/set), окнам они не уходят.
 * @type {Record<string, string[]>}
 */
const VOLATILE = { roadmap: ['runs', 'past', 'solo', 'review', 'phaseReview', 'gradeCost', 'stalls'] };
const VOL_FILE = 'run-state.json';
/**
 * Предел изменчивых ключей одного плагина, знаков в JSON. Свой, а не BAG_MAX: 16.11 мешок «Роадмапа» дорос до 65527 знаков из 65536,
 * и каждая запись, которая его увеличивала, молча отбрасывалась — отметка проверяющего не сохранялась, сверка доски шла по кругу без пауз,
 * главный поток был занят на 90 % (задержка набора в терминале).
 */
const VOL_MAX = 2 * 1024 * 1024;
/** Когда про отказ записи мешка писали в журнал: не чаще раза в минуту на плагин. @type {Record<string, number>} */
const bagTold = {};
/** Последний записанный текст файла плагина: тот же — не пишем. @type {Record<string, string>} */
const volSaved = {};
/** Файл изменчивых ключей плагина id. @param {string} id */
const volFile = (id) => path.join(dataDir(), 'plugins-data', id, VOL_FILE);
/** Изменчивые ключи мешка плагина: только то, что есть. @param {string} id @param {any} bag */
const volOf = (id, bag) => {
  /** @type {Record<string, any>} */
  const o = {};
  if (bag && typeof bag === 'object') for (const k of VOLATILE[id] || []) if (bag[k] !== undefined) o[k] = bag[k];
  return o;
};
/** Мешки без изменчивых ключей — для settings.json, окон и сравнения. @param {Record<string, any>} bags */
const stripVol = (bags) => {
  /** @type {Record<string, any>} */
  const out = { ...bags };
  for (const id of Object.keys(VOLATILE)) {
    if (!out[id] || typeof out[id] !== 'object') continue;
    const b = { ...out[id] };
    for (const k of VOLATILE[id]) delete b[k];
    out[id] = b;
  }
  return out;
};
/** Настройки без изменчивых ключей: settings.json, окна (settings:changed, ответы IPC). @param {Settings} s */
const plain = (s) => ({ ...s, pluginSettings: stripVol(s.pluginSettings) });
/**
 * Записать файлы изменчивых ключей, которые изменились: атомарно, временный файл и rename. Папку плагина создаём сами.
 * Файл не записался — строка в журнал и false: settings.json тогда не чистим, иначе записи пропадут.
 */
function saveVol() {
  let ok = true;
  for (const id of Object.keys(VOLATILE)) {
    const text = JSON.stringify({ v: 1, ...volOf(id, cur.pluginSettings[id]) });
    if (volSaved[id] === text) continue;
    const f = volFile(id);
    try {
      fs.mkdirSync(path.dirname(f), { recursive: true });
      fs.writeFileSync(f + '.tmp', text);
      fs.renameSync(f + '.tmp', f);
      volSaved[id] = text;
    } catch (e) { ok = false; try { fs.unlinkSync(f + '.tmp'); } catch {} log(`настройки: ${f} не записан: ${e}`); }
  }
  return ok;
}

/** Пресеты раскладок окна проекта (t397): не больше PRESETS_MAX, имя до 60 знаков. */
const PRESETS_MAX = 20;
const LAYOUTS = ['cols2', 'cols3', 'one2', 'grid4'];
/** Виды частей пресета: терминалы и вкладки-страницы (браузер и плагины, project-page.js kindOf). Нет в списке — часть пресета сохраняется пустой (t1103). */
const PART_KINDS = ['', 'claude', 'codex', 'terminal', 'browser', 'markdown', 'roadmap', 'history', 'prompts'];
/** Вид части пресета: из списка или агент из системы 'agent:<id>' (t183, t398). @param {any} k */
const partKind = (k) => (PART_KINDS.includes(k) || (typeof k === 'string' && /^agent:[\w.-]{1,40}$/.test(k)) ? k : '');

/**
 * plugins — выключатели плагинов по имени папки (t182): false — выключен; нет записи — включён.
 * pluginMain — галочка «главная часть» своего плагина (папка пользователя, t1384): true — его main.js загружается в главный процесс; нет записи — нет.
 * agents — выключатели агентов из системы по id (t183, main\agents.js): true — включён; нет записи — выключен.
 * pluginSettings — свои настройки плагинов по имени папки (t256): объект, который плагин хранит как хочет; программа его не разбирает.
 * theme — id схемы плагина «Темы» (t257): строка без проверки по списку. Пусто, termius-dark или такой схемы нет — схемы нет, Termius Dark в цветах макета (t723).
 * ui — тема интерфейса (main\ui-themes.js, t506, t651): kermach — Светлая и Тёмная макета; termius — Termius Dark, по умолчанию, со схемами плагина «Темы»;
 *   прежний вид (до t651) читается как termius — тема по умолчанию; studio и deck — темы Нагорняка; glass (только macOS) — в «Настройках» его нет, сохранённый работает.
 * appearance — светлый или тёмный вид: system (как в системе), light, dark. У Termius Dark вид задаёт схема, без схемы — тёмный.
 * Все поля выбирает один список «Тема» в «Настройках» (t723, renderer\dialogs.js): пункт пишет ui, appearance, theme и plugins.themes вместе;
 *   plugins.themes — признак «схема включена», своего выключателя у плагина «Темы» нет.
 * sleepMin — порог сна вкладки Claude в «готово» (t1771), минуты; 0 — не усыплять. Главный процесс шлёт его демону запросом sleep (terminals.js).
 * lang — язык надписей (t258): '' — русский; иначе ключ из поля "lang" plugin.json включённого плагина (main\i18n.js).
 * layoutPresets — пресеты раскладок окна проекта (t397), общие для всех проектов: { name, kind, fr, parts, files: { open, width } };
 *   parts — вид вкладки в каждой части ('' — часть пустая), files — панель «Файлы» (открыта ли, ширина в px).
 * @typedef {{ uiZoom: number, termFont: number, mdShift: number, sound: boolean, notify: boolean, copySelect: boolean, sleepMin: number, theme: string, ui: string, appearance: string, lang: string, plugins: Record<string, boolean>, pluginMain: Record<string, boolean>, agents: Record<string, boolean>,
 *   pluginSettings: Record<string, Record<string, any>>, layoutPresets: any[] }} Settings
 */

/** @type {Settings} */
let cur = { ...DEFAULTS, plugins: {}, pluginMain: {}, agents: {}, pluginSettings: {}, layoutPresets: [] };
let file = '';
/** Подписчики главного процесса на смену настроек (t256, main\plugin-bridge.js: выключили плагин — его главная часть останавливается). @type {((s: Settings) => void)[]} */
const listeners = [];
/** Сколько раз настройки записаны или загружены (t2082, genNow). */
let gen = 0;
/** Папка данных: в ней plugins\ пользователя (как main\plugins.js dirsOf). */
const dataDir = () => path.dirname(file);
/** @type {(m: string) => void} */
let log = () => {};

/** Выключатели плагинов и агентов: только булевы значения, имя — как имя папки или id агента. @param {any} raw @param {Record<string, boolean>} base */
function cleanFlags(raw, base) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ...base };
  /** @type {Record<string, boolean>} */
  const out = {};
  for (const [k, v] of Object.entries(raw)) if (/^[\w.-]{1,64}$/.test(k) && typeof v === 'boolean') out[k] = v;
  return out;
}

/**
 * Мешки настроек плагинов: имя — как имя папки, значение — объект не больше BAG_MAX знаков в JSON; не объект (null) — мешка нет.
 * refused (t1989) — сюда причина отказа по имени плагина: set отдаёт её плагину (refusalOf), иначе он не знает, что записи нет.
 * @param {any} raw @param {Record<string, any>} base @param {Record<string, string>} [refused]
 */
function cleanBags(raw, base, refused) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ...base };
  /** @type {Record<string, any>} */
  const out = {};
  for (const [k, v] of Object.entries(raw)) {
    if (!/^[\w.-]{1,64}$/.test(k)) continue;
    // null — мешок удалить, как раньше.
    if (v === null || v === undefined) continue;
    let text = '';
    /** @type {string} */
    let reason = '';
    // t2059 (d981): не объект, массив, цикл или BigInt раньше уходили в continue — прежний мешок стирался молча. Теперь отказ: прежний мешок и причина.
    if (typeof v !== 'object' || Array.isArray(v)) reason = `не объект (${Array.isArray(v) ? 'массив' : typeof v})`;
    else try { text = JSON.stringify(v); } catch (e) { reason = `не записывается в JSON (${String(e instanceof Error ? e.message : e).replace(/\s+/g, ' ').slice(0, 200)})`; }
    if (!reason) {
      // Изменчивые ключи (run-state.json) считаем отдельно: в BAG_MAX идёт только выбор человека.
      const vol = VOLATILE[k] ? JSON.stringify(volOf(k, v)).length : 0;
      const own = VOLATILE[k] ? JSON.stringify(stripVol({ [k]: v })[k]).length : text.length;
      // t2059 (d943): состояние уже больше VOL_MAX (так лёг файл до запуска) — запись, которая его не увеличивает, проходит.
      // Иначе отклонялись и удаляющие записи (prune — по одной) и состояние не уходило ниже предела никогда. Сравнение — только в этой ветке.
      const shrink = own <= BAG_MAX && vol > VOL_MAX && base[k] && vol <= JSON.stringify(volOf(k, base[k])).length;
      if ((own <= BAG_MAX && vol <= VOL_MAX) || shrink) { out[k] = JSON.parse(text); continue; }
      reason = own > BAG_MAX ? `настройки ${own} знаков, предел ${BAG_MAX}` : `состояние ${vol} знаков, предел ${VOL_MAX}`;
    }
    if (base[k]) out[k] = base[k];
    // Отказ — вслух: плагин считает, что записал, и молчаливый отказ заводит его в круг.
    if (refused) refused[k] = reason;
    const now = Date.now();
    if (!(now - (bagTold[k] || 0) < 60000)) {
      bagTold[k] = now;
      log(`настройки: запись плагина ${k} отклонена — ${reason}; осталось прежнее`);
    }
  }
  return out;
}

/** Пресеты раскладок (t397): неверный пресет пропускается, не массив — прежние. @param {any} raw @param {any[]} base */
function cleanPresets(raw, base) {
  if (!Array.isArray(raw)) return base.map((x) => ({ ...x }));
  const out = [];
  for (const x of raw.slice(0, PRESETS_MAX)) {
    if (!x || typeof x !== 'object' || typeof x.name !== 'string' || !x.name.trim() || x.name.length > 60 || !LAYOUTS.includes(x.kind)) continue;
    const fr = Array.isArray(x.fr) ? x.fr.filter((/** @type {any} */ v) => typeof v === 'number' && v >= 0.15 && v <= 0.85).slice(0, 2) : [];
    const parts = Array.isArray(x.parts) ? x.parts.slice(0, 4).map(partKind) : [];
    const f = x.files && typeof x.files === 'object' ? x.files : {};
    // Только число: Number() объекта без valueOf и toString бросает, и весь settings.json ушёл бы в умолчания (t398).
    const width = typeof f.width === 'number' ? Math.round(f.width) : NaN;
    out.push({ name: x.name.trim(), kind: x.kind, fr, parts, files: { open: f.open === true, width: Number.isFinite(width) && width >= 100 && width <= 4000 ? width : 350 } });
  }
  return out;
}

/** Плагин включён по записи в настройках; записи нет — по умолчанию (plugin.json, "enabled": false — выключен, t220; нет признака — включён). @param {string} id @param {boolean} [def] */
const pluginOn = (id, def = true) => (typeof cur.plugins[id] === 'boolean' ? cur.plugins[id] : def);
/** Галочка «главная часть» своего плагина (t1384): только явное true. @param {string} id */
const pluginMainOn = (id) => cur.pluginMain[id] === true;
/** Агент из системы включён, только если его включили. @param {string} id */
const agentOn = (id) => cur.agents[id] === true;

/**
 * Приводит значения к допустимым; чужое и неверное заменяется текущим.
 * @param {any} raw @param {Settings} base @param {Record<string, string>} [refused] — отказы записи мешков плагинов (cleanBags, t1989)
 * @returns {Settings}
 */
function clean(raw, base, refused) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const font = Math.round(Number(r.termFont));
  const shift = typeof r.mdShift === 'number' ? Math.round(r.mdShift) : NaN;
  return {
    uiZoom: ZOOMS.includes(Number(r.uiZoom)) ? Number(r.uiZoom) : base.uiZoom,
    termFont: Number.isFinite(font) && font >= TERM_MIN && font <= TERM_MAX ? font : base.termFont,
    mdShift: Number.isFinite(shift) && Math.abs(shift) <= MD_SHIFT ? shift : base.mdShift,
    sound: typeof r.sound === 'boolean' ? r.sound : base.sound,
    notify: typeof r.notify === 'boolean' ? r.notify : base.notify,
    copySelect: typeof r.copySelect === 'boolean' ? r.copySelect : base.copySelect,
    sleepMin: typeof r.sleepMin === 'number' && Number.isFinite(r.sleepMin) && r.sleepMin >= 0 && r.sleepMin <= SLEEP_MAX ? r.sleepMin : base.sleepMin,
    // Строка без проверки по списку схем (t257): схемы — файл плагина, его меняют без перезапуска программы.
    theme: typeof r.theme === 'string' && r.theme.length <= 64 ? r.theme : base.theme,
    // Тема не этой системы («Скло» в файле, перенесённом с Mac) — прежняя или умолчание (t506). «Тема разработчика» теперь Termius Dark (t651).
    ui: uiThemes.uisFor(process.platform).includes(r.ui) ? r.ui : base.ui,
    appearance: uiThemes.APPEARANCES.includes(r.appearance) ? r.appearance : base.appearance,
    lang: typeof r.lang === 'string' && r.lang.length <= 16 ? r.lang : base.lang,
    // Папка новых проектов и папка «Входящих» «Дел» (t1265): пусто — домашняя папка; только полный путь.
    projectsBase: typeof r.projectsBase === 'string' && r.projectsBase.length <= 500 && (r.projectsBase === '' || path.isAbsolute(r.projectsBase)) ? r.projectsBase : base.projectsBase,
    inboxDir: typeof r.inboxDir === 'string' && r.inboxDir.length <= 500 && (r.inboxDir === '' || path.isAbsolute(r.inboxDir)) ? r.inboxDir : base.inboxDir,
    plugins: cleanFlags(r.plugins, base.plugins),
    pluginMain: cleanFlags(r.pluginMain, base.pluginMain || {}),
    agents: cleanFlags(r.agents, base.agents),
    pluginSettings: cleanBags(r.pluginSettings, base.pluginSettings, refused),
    layoutPresets: cleanPresets(r.layoutPresets, base.layoutPresets || []),
  };
}

/**
 * Язык надписей по языку системы (t1303): первый пуск, поля lang в файле ещё нет. uk, de — свои словари; ru — ''; остальное — en.
 * Источник — app.getLocale() (язык надписей Windows, слушает ключ --lang), запасной — getPreferredSystemLanguages()[0].
 * getLocale() до app ready пустой — зовётся только после ready (register).
 * @param {string} [loc] — например 'uk' или 'en-US'
 */
function sysLang(loc) {
  let first = loc || '';
  try { if (!first) first = app.getLocale() || String(app.getPreferredSystemLanguages()[0] || ''); } catch {}
  const code = first.toLowerCase().split(/[-_]/)[0];
  if (code === 'ru') return '';
  return ['uk', 'de'].includes(code) ? code : 'en';
}

/** Поля lang в файле нет (t1303): язык ставит register после app ready. */
let langUnset = false;
/** loadMain дописал папки в старый settings.json (t1265) — load запишет файл после loadVol (t2079). */
let mainDirty = false;

/** Читает settings.json и файлы изменчивых ключей плагинов (t1870). @param {string} dataDir */
function load(dataDir) {
  loadMain(dataDir);
  loadVol();
  // Запись после loadVol (t2079): раньше save() из loadMain писал run-state.json пустым поверх файла — изменчивые ключи ещё не прочитаны.
  if (mainDirty) { mainDirty = false; save(); }
  return cur;
}

/**
 * Изменчивые ключи плагинов из run-state.json (t1870). Ключ есть и в settings.json — он главнее: после переноса он появляется там,
 * только если его записала программа до t1870 или проба. Такие ключи переносим один раз: сначала файл плагина, потом settings.json без них.
 * Файл испорчен — строка в журнал, файл откладываем в .bad-<время>, пустым поверх не пишем.
 */
function loadVol() {
  /** @type {string[]} */
  const moved = [];
  for (const id of Object.keys(VOLATILE)) {
    delete volSaved[id];
    const had = volOf(id, cur.pluginSettings[id]);
    /** @type {any} */
    let j = {};
    const f = volFile(id);
    try {
      const text = fs.readFileSync(f, 'utf8');
      j = JSON.parse(text);
      if (!j || typeof j !== 'object' || Array.isArray(j)) throw new Error('не объект');
      volSaved[id] = text;
    } catch (e) {
      j = {};
      if (!e || /** @type {any} */ (e).code !== 'ENOENT') {
        const bad = `${f}.bad-${Date.now()}`;
        try { fs.renameSync(f, bad); } catch { /* файла уже нет */ }
        log(`настройки: ${f} не прочитан (${e instanceof Error ? e.message : e}), отложен в ${bad}`);
      }
    }
    const merged = { ...volOf(id, j), ...had };
    if (Object.keys(merged).length) cur.pluginSettings[id] = { ...(cur.pluginSettings[id] || {}), ...merged };
    if (Object.keys(had).length) moved.push(`${id}: ${Object.keys(had).join(', ')}`);
  }
  if (moved.length && saveVol()) {
    save();
    log(`настройки: изменчивые ключи перенесены из settings.json в ${VOL_FILE} папки данных плагина (${moved.join('; ')})`);
  }
}

/** Читает settings.json. Нет — молча умолчания; испорчен — умолчания и строка в журнал. @param {string} dataDir */
function loadMain(dataDir) {
  file = path.join(dataDir, 'settings.json');
  gen++;
  cur = { ...DEFAULTS, plugins: {}, pluginMain: {}, agents: {}, pluginSettings: {}, layoutPresets: [] };
  langUnset = false;
  mainDirty = false;
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch { langUnset = true; return cur; }
  try {
    const raw = JSON.parse(text);
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('не объект');
    cur = clean(raw, DEFAULTS);
    if (raw.lang === undefined) langUnset = true;
    // Переезд без потерь (t1265): ключей папок нет вовсе (файл до этой версии) — берём прежнее из projects.json: проект «_дела» и его папка-родитель.
    if (raw.inboxDir === undefined && raw.projectsBase === undefined) {
      try {
        const ps = JSON.parse(fs.readFileSync(path.join(dataDir, 'projects.json'), 'utf8')).projects;
        const all = (Array.isArray(ps) ? ps : []).map((p) => (p && typeof p.path === 'string' ? p.path : '')).filter((p) => path.isAbsolute(p));
        const inbox = all.find((p) => path.basename(p) === '_дела') || '';
        // Папка новых проектов — родитель, в котором лежит больше всего проектов (без «Входящих»).
        /** @type {Record<string, number>} */
        const cnt = {};
        for (const p of all) if (p !== inbox) cnt[path.dirname(p)] = (cnt[path.dirname(p)] || 0) + 1;
        const base = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a])[0] || (inbox ? path.dirname(inbox) : '');
        cur = { ...cur, inboxDir: inbox, projectsBase: base };
      } catch { cur = { ...cur, inboxDir: '', projectsBase: '' }; }
      mainDirty = true;
    }
  } catch (e) {
    cur = { ...DEFAULTS, plugins: {}, pluginMain: {}, agents: {}, pluginSettings: {}, layoutPresets: [] };
    log(`настройки: settings.json не прочитан (${e instanceof Error ? e.message : e}), взяты умолчания`);
  }
  return cur;
}

/** settings.json без изменчивых ключей (t1870); их файл не записался — пишем их и в settings.json, чтобы не пропали. */
function save() {
  const vol = saveVol();
  try {
    fs.writeFileSync(file + '.tmp', JSON.stringify({ v: 1, ...(vol ? plain(cur) : cur) }, null, 2));
    fs.renameSync(file + '.tmp', file);
  } catch (e) { log(`настройки: settings.json не записан: ${e}`); }
}

/** Окна программы: страницы «Проекты» и проектов. Гость вкладки сайта (webview) — не окно, его масштаб не трогаем. */
const pages = () => webContents.getAllWebContents().filter((w) => !w.isDestroyed() && w.getType() === 'window');

/** @param {Electron.WebContents} w */
function apply(w) {
  if (w.isDestroyed()) return;
  w.setZoomFactor(cur.uiZoom / 100);
  w.send('settings:changed', plain(cur));
}

/**
 * Цвета действующей темы: Светлая, Тёмная и темы Нагорняка — свои (main\ui-themes.js); Termius Dark — схема плагина «Темы»
 * с переменными макета (uiThemes.termius, t651), без схемы — null, окно в цветах theme.css и renderer\ui-kermach.css.
 */
function look() {
  const ui = uiThemes.look({ ui: cur.ui, appearance: cur.appearance, systemDark: nativeTheme.shouldUseDarkColors, sysAccent: sysAccent() });
  if (ui) return ui;
  return cur.ui === 'termius' ? uiThemes.termius(scheme()) : scheme();
}

/**
 * Схемы плагина «Темы» из themes.json (t257): { dir, conf, all } или null — плагина нет или файл не прочитан.
 * Файл читается с диска при каждом вызове: новая схема видна, как только окно переоткрыли, без перезапуска программы.
 * Схемы из <данные>\plugins\themes — только когда «Темы» включены записью plugins.themes: true (t866), как свой плагин (t855);
 * иначе — встроенные, даже если своя папка лежит.
 */
function schemeFile() {
  // require здесь, а не в начале файла: main\plugins.js сам требует settings.js — кольцо.
  const { dirsOf } = require('./plugins');
  const dirs = dirsOf(dataDir()).map((d) => path.join(d, 'themes'));
  const dir = (cur.plugins.themes === true ? dirs.reverse() : dirs.slice(0, 1)).find((d) => fs.existsSync(path.join(d, 'plugin.json')));
  if (!dir) return null;
  try {
    const conf = JSON.parse(fs.readFileSync(path.join(dir, 'plugin.json'), 'utf8'));
    const data = JSON.parse(fs.readFileSync(path.join(dir, 'themes.json'), 'utf8'));
    return { dir, conf, all: Array.isArray(data.themes) ? data.themes : [] };
  } catch (e) {
    log(`темы: ${path.join(dir, 'themes.json')} не прочитан (${e instanceof Error ? e.message : e}), окна в своих цветах`);
    return null;
  }
}

/** Схема termius-dark — прежние цвета Termius Dark (#141729); вместо неё Termius Dark без схемы, в цветах макета (t723). */
const OLD_TERMIUS = 'termius-dark';

/**
 * Действующая схема плагина «Темы» (t257): { id, kind, window, terminal } или null — плагина нет, схема не включена или не выбрана.
 * Отката на схему default из themes.json нет (t723): пусто, termius-dark и неизвестный id — null, то есть Termius Dark в цветах макета.
 */
function scheme() {
  if (!cur.theme || cur.theme === OLD_TERMIUS) return null;
  const f = schemeFile();
  if (!f || !pluginOn('themes', f.conf.enabled !== false)) return null;
  const t = f.all.find((x) => x && x.id === cur.theme);
  if (!t || !t.window || !t.terminal) return null;
  return { id: t.id, kind: t.kind === 'light' ? 'light' : 'dark', window: t.window, terminal: t.terminal };
}

/** Схемы для списка «Тема» в «Настройках» (t723): [{ id, name, kind }] — все из themes.json, кроме termius-dark; выключатель плагина не важен, кроме выбора папки (schemeFile, t866). */
function schemes() {
  const f = schemeFile();
  if (!f) return [];
  return f.all.filter((x) => x && typeof x.id === 'string' && x.id !== OLD_TERMIUS && x.window && x.terminal)
    .map((x) => ({ id: x.id, name: String(x.name || x.id), kind: x.kind === 'light' ? 'light' : 'dark' }));
}

/** Фон окна до загрузки страницы (BrowserWindow backgroundColor): без него светлая схема мигала бы тёмным при открытии. */
const background = () => { const l = look(); return l && l.ui === 'glass' ? '#00000000' : (l && l.window && l.window.bg) || '#141729'; };

/** Акцент macOS (Системные настройки → Оформление) для «Скла»; не macOS или не прочитан — ''. */
function sysAccent() {
  try { return process.platform === 'darwin' ? uiThemes.accentOf(systemPreferences.getAccentColor()) : ''; } catch { return ''; }
}

/**
 * Окно под тему, только macOS: «Скло» — полупрозрачность (vibrancy) и прозрачный фон, остальные — сплошной фон темы.
 * Зовут места, где создаются окна, и смена темы — для всех открытых окон. На Windows «Скла» нет (uisFor), окну ничего не нужно.
 * @param {Electron.BrowserWindow} w
 */
function dress(w) {
  if (!w || w.isDestroyed() || process.platform !== 'darwin') return;
  const l = look();
  const glass = !!(l && l.ui === 'glass');
  try {
    w.setVibrancy(glass ? 'sidebar' : null);
    w.setBackgroundColor(glass ? '#00000000' : background());
  } catch (e) { log(`тема: окно не перекрашено: ${e}`); }
}
/**
 * Вид системных частей окна (полосы прокрутки, системные диалоги, prefers-color-scheme сайтов во вкладке браузера) — по «Оформлению».
 * Termius Dark — тёмный, со светлой схемой плагина — светлый. Не 'system' (t710): «Оформления» у Termius Dark нет, и вид держит схема,
 * как «Тёмная» держит 'dark' — сайт во вкладке в тон окну, а не системе.
 */
function syncNative() {
  try {
    const want = cur.ui === 'termius' ? ((look() || {}).kind === 'light' ? 'light' : 'dark') : /** @type {'system' | 'light' | 'dark'} */ (cur.appearance);
    if (nativeTheme.themeSource !== want) nativeTheme.themeSource = want;
  } catch (e) { log(`тема: вид системных частей окна не задан: ${e}`); }
}
const dressAll = () => { for (const w of BrowserWindow.getAllWindows()) dress(w); };

/** @returns {Settings} */
const get = () => ({ ...cur, plugins: { ...cur.plugins }, pluginMain: { ...cur.pluginMain }, agents: { ...cur.agents }, pluginSettings: JSON.parse(JSON.stringify(cur.pluginSettings)), layoutPresets: JSON.parse(JSON.stringify(cur.layoutPresets)) });

/** Глубокая заморозка: объект и всё внутри только для чтения. @param {any} v */
const deepFreeze = (v) => {
  if (v && typeof v === 'object' && !Object.isFrozen(v)) { Object.freeze(v); for (const k of Object.keys(v)) deepFreeze(v[k]); }
  return v;
};
/**
 * Замороженные копии мешков плагинов (t1991): мешок в cur → его копия. Ключ — сам объект мешка: set и load кладут в cur новые
 * объекты (cleanBags — JSON.parse, loadVol — новый мешок), на месте мешок не меняется. Новый мешок — новая копия; старая уходит со сборкой мусора.
 * @type {WeakMap<object, any>}
 */
const frozenBags = new WeakMap();
/**
 * Настройки одного плагина: только его часть. get() копирует все настройки программы — плагин, который читает свои
 * настройки на каждую карту доски, занимал этим 45 % главного потока (замер kermach diag cpu, 16.11).
 * t1991: копия одна до следующей записи и заморожена целиком. Раньше JSON-копия делалась на каждый вызов: 1,4 мс,
 * при мешке 1,9 МБ — 36 мс, а «Роадмап» зовёт get десятки раз на круг (в круге 16.11 — 4718 мс из 10,4 с).
 * Ответ общий для всех читателей, поэтому только для чтения: менять — в своей копии ({ ...s, поле }) и ctx.settings.set.
 * @param {string} id @returns {any}
 */
const pluginSettingsOf = (id) => {
  const s = cur.pluginSettings[id];
  if (!s) return undefined;
  let f = frozenBags.get(s);
  if (!f) { f = deepFreeze(JSON.parse(JSON.stringify(s))); frozenBags.set(s, f); }
  return f;
};

/** Отказы записи мешков в последнем вызове set (t1989): плагин → причина. @type {Record<string, string>} */
let lastRefused = {};
/**
 * Причина, по которой последний set не записал мешок плагина id (предел BAG_MAX или VOL_MAX); записал — ''.
 * Мост плагинов (plugin-bridge.js) читает её сразу после своего set: set синхронный, чужой вызов между ними не встанет.
 * @param {string} id
 */
const refusalOf = (id) => lastRefused[id] || '';

/** @param {any} patch @returns {Settings} */
function set(patch) {
  const pt = patch && typeof patch === 'object' ? patch : {};
  // Выключатели плагинов и агентов дополняют прежние, а не заменяют: окно присылает только то, что изменил.
  const part = (/** @type {any} */ x) => (x && typeof x === 'object' ? x : {});
  // Мешок плагина заменяется целиком (t256): плагин присылает свой объект полностью; null — мешок удалить.
  const bags = { ...cur.pluginSettings, ...part(pt.pluginSettings) };
  // t1870: мешок без изменчивых ключей (его прислало окно — окнам они не уходят, — или старый снимок) их не стирает: берём из cur.
  for (const id of Object.keys(VOLATILE)) {
    const nb = part(pt.pluginSettings)[id];
    if (!nb || typeof nb !== 'object' || Array.isArray(nb)) continue;
    const keep = Object.fromEntries(Object.entries(volOf(id, cur.pluginSettings[id])).filter(([k]) => nb[k] === undefined));
    if (Object.keys(keep).length) bags[id] = { ...nb, ...keep };
  }
  const merged = { ...cur, ...pt, plugins: { ...cur.plugins, ...part(pt.plugins) }, pluginMain: { ...cur.pluginMain, ...part(pt.pluginMain) }, agents: { ...cur.agents, ...part(pt.agents) }, pluginSettings: bags };
  // t1989: отказ виден по сборщику, а не по сравнению: мешок отклонён — next равен cur, и set выходит тем же ранним ответом, что и запись того же самого.
  lastRefused = {};
  const next = clean(merged, cur, lastRefused);
  if (next.uiZoom === cur.uiZoom && next.termFont === cur.termFont && next.mdShift === cur.mdShift && next.sound === cur.sound && next.notify === cur.notify && next.copySelect === cur.copySelect && next.sleepMin === cur.sleepMin && next.theme === cur.theme && next.lang === cur.lang && next.projectsBase === cur.projectsBase && next.inboxDir === cur.inboxDir
    && next.ui === cur.ui && next.appearance === cur.appearance
    && JSON.stringify(next.plugins) === JSON.stringify(cur.plugins) && JSON.stringify(next.pluginMain) === JSON.stringify(cur.pluginMain) && JSON.stringify(next.agents) === JSON.stringify(cur.agents)
    && JSON.stringify(next.pluginSettings) === JSON.stringify(cur.pluginSettings) && JSON.stringify(next.layoutPresets) === JSON.stringify(cur.layoutPresets)) return get();
  // t1870: изменились только изменчивые ключи (запуски карт и т. п.) — пишем лишь их файл: без settings.json, строки «настройки:», рассылки окнам и подписчиков.
  if (JSON.stringify(plain(next)) === JSON.stringify(plain(cur))) {
    cur = next;
    // Файл не записался — save() кладёт их в settings.json, иначе после перезапуска их не будет.
    if (!saveVol()) save();
    return get();
  }
  // Схема плагина «Темы» и его выключатель тоже меняют вид: у Termius Dark светлая схема — светлые системные части окна (t710).
  gen++;
  const restyle = next.ui !== cur.ui || next.appearance !== cur.appearance || next.theme !== cur.theme || next.plugins.themes !== cur.plugins.themes;
  cur = next;
  save();
  log(`настройки: шрифт окон ${cur.uiZoom} %, шрифт терминала ${cur.termFont}, сдвиг Markdown ${cur.mdShift}, звук ${cur.sound ? 'вкл' : 'выкл'}, уведомления ${cur.notify ? 'вкл' : 'выкл'}, копирование выделенного ${cur.copySelect ? 'вкл' : 'выкл'}, сон Claude ${cur.sleepMin ? `${cur.sleepMin} мин` : 'выкл'}, тема ${cur.theme || 'по умолчанию'}${cur.ui === 'termius' ? '' : `, интерфейс ${cur.ui} (${cur.appearance})`}, язык ${cur.lang || 'ru'}, выключены плагины: ${Object.keys(cur.plugins).filter((k) => !cur.plugins[k]).join(', ') || 'нет'}, включены агенты: ${Object.keys(cur.agents).filter((k) => cur.agents[k]).join(', ') || 'нет'}${Object.values(cur.pluginMain).some(Boolean) ? `, главная часть своих плагинов: ${Object.keys(cur.pluginMain).filter((k) => cur.pluginMain[k]).join(', ')}` : ''}`);
  if (restyle) syncNative();
  for (const w of pages()) apply(w);
  if (restyle) dressAll();
  for (const fn of listeners) { try { fn(get()); } catch (e) { log(`настройки: ошибка подписчика: ${e instanceof Error ? e.stack : e}`); } }
  return get();
}

/**
 * Папка новых проектов или «Входящих» из поля «Настроек» (t1286). Ответ — настройки или { error } понятным текстом; при ошибке ничего не пишется.
 * Неверный ключ или вид пути — ответ сразу; проверка папки на диске — обещание (t1287): сетевой путь \\сервер\папка
 * при недоступном компьютере ждёт сеть до ~20 с, statSync держал бы все окна. Не ответила за DIR_WAIT — «Папка не отвечает».
 * @param {any} key 'projectsBase' | 'inboxDir' @param {any} value
 */
function setDir(key, value) {
  const i18n = require('./i18n');
  if (key !== 'projectsBase' && key !== 'inboxDir') return { error: `нет такой настройки: ${key}` };
  const v = typeof value === 'string' ? value.trim() : '';
  if (v && !path.isAbsolute(v)) return { error: i18n.t('dialogs.dirNotAbs', 'Нужен полный путь, например D:\\Проекты: «{p}» не подходит', { p: v }) };
  if (v.length > 500) return { error: i18n.t('dialogs.dirLong', 'Путь длиннее 500 знаков') };
  if (!v) return set({ [key]: '' });
  /** @type {NodeJS.Timeout | undefined} */
  let timer;
  const slow = new Promise((res) => { timer = setTimeout(() => res('slow'), DIR_WAIT); });
  const stat = fs.promises.stat(v).catch(() => null);
  return Promise.race([stat, slow]).then((st) => {
    clearTimeout(timer);
    if (st === 'slow') return { error: i18n.t('dialogs.dirSlow', 'Папка не отвечает: {p}', { p: v }) };
    if (!st) return { error: i18n.t('dialogs.dirMissing', 'Нет такой папки: {p}', { p: v }) };
    if (!st.isDirectory()) return { error: i18n.t('dialogs.dirFile', 'Это файл, а не папка: {p}', { p: v }) };
    return set({ [key]: path.normalize(v) });
  });
}
/** Сколько ждать ответа папки в setDir, мс (t1287). */
const DIR_WAIT = 3000;

/** Подписка главного процесса на смену настроек (t256). @param {(s: Settings) => void} fn */
const onChange = (fn) => { listeners.push(fn); };

let registered = false;

/** Один раз на процесс: зовёт main.js, а на случай окон без него (проверки) — и сами окна. @param {{ dataDir: string, log: (m: string) => void }} c */
function register(c) {
  if (registered) return;
  registered = true;
  log = c.log;
  load(c.dataDir);
  // Язык по системе (t1303) — до первого окна: этот whenReady зарегистрирован раньше обработчиков main.js.
  app.whenReady().then(() => {
    if (!langUnset) return;
    langUnset = false;
    cur = { ...cur, lang: sysLang() };
    log(`язык надписей по системе: ${cur.lang || 'ru'} (getLocale ${app.getLocale()})`);
  });
  require('./i18n').init(c);
  // Раскладка окна проекта (t397): tabs\<id>.layout.json.
  require('./layout').register(c);
  // Telegram (t1496): токен и группа — в telegram.json, не в settings.json. Окно «Настройки» зовёт его через settings:set с полем telegramOp.
  require('./telegram').init(c.dataDir, c.log);
  // «Проверить обновления» (t1623): каналы update:*, запросов при запуске нет.
  require('./update').register(c);
  // Новое окно берёт масштаб, как только страница загрузилась: настройка уже есть, окно её ещё не знает.
  app.on('web-contents-created', (_e, w) => {
    w.on('dom-ready', () => { if (w.getType() === 'window') w.setZoomFactor(cur.uiZoom / 100); });
  });
  // Окно просит настройки при открытии: масштаб ставится до ответа, чтобы страница считала шрифт терминала по уже действующему.
  ipcMain.handle('settings:get', (e) => {
    if (!sender.allowed(e, 'settings:get')) return sender.refused();
    if (e.sender.getType() === 'window') e.sender.setZoomFactor(cur.uiZoom / 100);
    return plain(get());
  });
  // telegramOp (t1496) — действие раздела «Telegram»: токен уходит в telegram.js и шифруется, в set() и settings.json не попадает.
  ipcMain.handle('settings:set', (e, patch) => {
    if (!sender.allowed(e, 'settings:set')) return sender.refused();
    if (patch && typeof patch === 'object' && patch.telegramOp) return require('./telegram').op(patch.telegramOp);
    return plain(set(patch));
  });
  // Поля «Папка новых проектов» и «Папка Входящих» (t1286): системный выбор папки, отмена — ''.
  ipcMain.handle('settings:pickDir', async (e, key) => {
    if (!sender.allowed(e, 'settings:pickDir')) return sender.refused();
    const { dialog } = require('electron');
    const i18n = require('./i18n');
    const opt = { title: key === 'inboxDir' ? i18n.t('dialogs.inboxDir', 'Папка Входящих') : i18n.t('dialogs.projectsBase', 'Папка новых проектов'),
      defaultPath: (key === 'inboxDir' ? cur.inboxDir : cur.projectsBase) || undefined, properties: /** @type {const} */ (['openDirectory', 'createDirectory']) };
    const parent = BrowserWindow.fromWebContents(e.sender);
    const r = parent ? await dialog.showOpenDialog(parent, opt) : await dialog.showOpenDialog(opt);
    return r.canceled || !r.filePaths[0] ? '' : r.filePaths[0];
  });
  // Записать папку (t1286): пусто — умолчание; относительный путь, нет папки или это файл — { error }, settings.json не меняется.
  ipcMain.handle('settings:dir', async (e, key, value) => {
    if (!sender.allowed(e, 'settings:dir')) return sender.refused();
    const r = await setDir(key, value);
    return r && typeof r === 'object' && 'pluginSettings' in r ? plain(/** @type {Settings} */ (r)) : r;
  });
  // Система сменила светлый/тёмный вид (на macOS и акцент) — новые темы в режиме «как в системе» перекрашиваются сразу (t506).
  syncNative();
  const sysChanged = () => { if (cur.ui !== 'termius') { for (const w of pages()) apply(w); dressAll(); } };
  nativeTheme.on('updated', sysChanged);
  if (process.platform === 'darwin') { try { systemPreferences.on('accent-color-changed', sysChanged); } catch {} }
  // Тема до первой отрисовки (t257): preload спрашивает синхронно, renderer\theme.js ставит цвета в <head> — без тёмной вспышки.
  // Номер версии для «Настроек» (t1264): version из src\package.json, читается напрямую — app.getVersion() в пробах отдаёт номер Electron.
  ipcMain.on('settings:version', (e) => { e.returnValue = sender.allowed(e, 'settings:version') ? require('../package.json').version : null; });
  ipcMain.on('settings:look', (e) => { e.returnValue = sender.allowed(e, 'settings:look') ? look() : null; });
  // Схемы для списка «Тема» (t723): синхронно, «Настройки» строят список при открытии.
  ipcMain.on('settings:schemes', (e) => { e.returnValue = sender.allowed(e, 'settings:schemes') ? schemes() : []; });
  // Словарь языка для окна (t258): синхронно, окно спрашивает в <head> до отрисовки. Нет языка — null, диск не трогается.
  ipcMain.on('settings:dict', (e) => { e.returnValue = sender.allowed(e, 'settings:dict') ? require('./i18n').dict() : null; });
}

/** Язык программы без копии всех настроек (t2055, d996): i18n зовёт его на каждый перевод строки. */
const langNow = () => cur.lang;
/** Номер записи настроек (t2082): растёт при каждой записи settings.json и при load — i18n по нему сбрасывает запомненный словарь. */
const genNow = () => gen;

module.exports = { langNow, genNow, register, load, get, pluginSettingsOf, refusalOf, set, setDir, look, schemes, background, dress, onChange, pluginOn, pluginMainOn, agentOn, sysLang, ZOOMS, TERM_MIN, TERM_MAX, SLEEP_MAX, DEFAULTS, BAG_MAX, VOL_MAX };
