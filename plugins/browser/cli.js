// @ts-check
// Команда `kermach browser` (старое имя `terminalus browser` работает так же, t381, t396), сторона главного процесса: агент в терминале программы читает вкладки сайта своего проекта и действует в них.
// Чтение — любая вкладка: список вкладок, адрес и заголовок, текст страницы, консоль с загрузки страницы, снимок в PNG.
// Действия (t382: snapshot, click, fill, keypress, goto, back, reload, scroll, wait, eval) — только во вкладке, которую человек отдал агенту
// переключателем «Агенту» (window.js); иначе отказ с кодом 5. Нажатия и ввод — событиями DOM из изолированного мира, не мышью и клавиатурой системы:
// вкладка обычно не на виду, а фокус окна у человека в терминале.
// Как у Орки (ref\orca-out\cli\runtime\transport.js): команда — отдельный процесс (src\bin\lib\kermach.js), один запрос строкой JSON
// по локальному каналу, один ответ. Иначе, чем у Орки:
// - канал не пишется в файл в папке данных — его имя приходит в окружении терминала (KERMACH_BROWSER_PIPE);
// - доступ не по общему ключу программы, а по подписи проекта (KERMACH_BROWSER_AUTH = <номер проекта>.<HMAC>): команда из терминала
//   проекта А по умолчанию видит только окно проекта А. Это не стена между проектами: ключ подписи — browser-cli.key в папке данных,
//   агент может его прочитать и подписать чужой номер (как и daemon.key, который даёт больше; решение 09.10 — ключ оставлен).
//   Ключ в файле, как daemon.key у демона: терминалы живут в демоне дольше окна, после перезапуска программы их подпись должна остаться верной;
// - вкладка по умолчанию — последняя показанная вкладка сайта окна, а не папка (у Орки — worktree по cwd).
// Канал — именованный канал Windows или файл сокета: страница сайта до него не дотянется (fetch умеет только http, а не \\.\pipe\…).
// Имена переменных без KEY, TOKEN, SECRET: Codex такие из окружения команд может вычищать.
const { webContents, nativeImage } = require('electron');
const crypto = require('crypto');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const { PIPE, LEGACY_PIPE, DATA_DIR } = require('../../daemon/protocol');
const { SOCK_MAX } = require('../../daemon/platform');
const pasteFiles = require('../../main/paste-files');
const settings = require('../../main/settings');
const { CONTROL } = require('./grab');
const marks = require('./marks');
const perms = require('./perms');

/** Папка команды: kermach.cmd (Windows) и kermach (sh: Git Bash у Claude, Mac); сам скрипт — в lib\ под ней, вне PATH (t388). */
const BIN = path.join(__dirname, '..', '..', 'bin');
const KEY = path.join(DATA_DIR, 'browser-cli.key');
/** Канал команды: рядом с каналом демона — у проверок он свой (KERMACH_PIPE), две копии программы не спорят за имя. */
const SOCK = process.platform === 'win32' ? `${PIPE}-browser` : (() => {
  const p = path.join(DATA_DIR, 'browser.sock');
  return Buffer.byteLength(p) <= SOCK_MAX ? p : `/tmp/kermach-browser-${os.userInfo().username}.sock`;
})();
/**
 * Пределы: запрос, текст страницы (по умолчанию и наибольший), сообщения консоли на страницу и длина одного, ожидание окна;
 * соединения канала, срок на всю строку запроса и одновременные запросы к окну одного проекта (t388): лишним — «занято».
 */
const LIMIT = { req: 64 * 1024, text: 20000, textMax: 200000, logs: 500, logShow: 200, msg: 2000, wait: 8000, conns: 64, reqMs: 10000, busy: 4 };

/** @typedef {{ dataDir: string, log: (m: string) => void }} Ctx */
/** @typedef {{ level: string, text: string, src: string, at: number }} Entry */
/** @typedef {{ n: number, guest: number, url: string, title: string, active: boolean, agent: boolean, human: boolean, site: string, any: boolean, byAgent: boolean }} Tab */

/** @type {Ctx | null} */
let ctx = null;
/** @type {(wc: import('electron').WebContents) => ({ id: string, name: string } | null)} */
let projectOf = () => null;
/** Консоль страниц: номер гостя → сообщения с начала текущей страницы. @type {Map<number, { list: Entry[], dropped: number }>} */
const logs = new Map();
/** Гости вкладок «только для меня» (t885). Решает главный процесс по хранилищу гостя, а не страница окна. @type {Set<number>} */
const humanGuests = new Set();
/** @type {Buffer | null} */
let key = null;

/** Ключ из файла; нет файла или ключ короче 32 байт — null. @returns {Buffer | null} */
function readKey() {
  try {
    const k = Buffer.from(fs.readFileSync(KEY, 'utf8').trim(), 'hex');
    return k.length >= 32 ? k : null;
  } catch { return null; }
}

/**
 * Ключ подписи: прочитать, нет — создать (wx: две копии не перепишут друг другу).
 * Файл есть, но ключ пустой или короткий (t388) — заменить: подпись на таком ключе подделает кто угодно. Не вышло — null, команда откажет.
 * @returns {Buffer | null}
 */
function keyOf() {
  if (key) return key;
  key = readKey();
  if (key) return key;
  const k = crypto.randomBytes(32);
  try {
    fs.mkdirSync(path.dirname(KEY), { recursive: true });
    fs.writeFileSync(KEY, k.toString('hex'), { flag: 'wx', mode: 0o600 });
  } catch {
    // Файл появился у другой копии программы — её ключ; плохой — пишем свой поверх.
    if (!readKey()) { try { fs.writeFileSync(KEY, k.toString('hex'), { mode: 0o600 }); } catch {} }
  }
  key = readKey();
  if (!key && ctx) ctx.log(`браузер: ключ подписи команды kermach ${KEY} не записан — команда будет отказывать`);
  return key;
}

/** Подпись проекта; ключа нет — '' (такую подпись projectFromAuth не примет). @param {string} id номер проекта */
const sign = (id) => {
  const k = keyOf();
  return k ? crypto.createHmac('sha256', k).update(`browser:${id}`).digest('hex') : '';
};

/** Номер проекта из подписи терминала; подпись не та — ''. @param {unknown} auth */
function projectFromAuth(auth) {
  if (typeof auth !== 'string' || auth.length > 200) return '';
  const m = /^([0-9a-z_-]{1,64})\.([0-9a-f]{64})$/i.exec(auth);
  if (!m || !keyOf()) return '';
  const want = Buffer.from(sign(m[1]), 'hex');
  const got = Buffer.from(m[2], 'hex');
  return got.length === want.length && crypto.timingSafeEqual(got, want) ? m[1] : '';
}

/**
 * Окружение нового терminала проекта: канал, подпись, программа для запуска команды и папка команды первой в PATH.
 * Имя PATH — как у процесса (на Windows «Path»): два ключа разного регистра в окружении — неизвестно, какой возьмёт Windows.
 * @param {{ id: string }} p @param {Record<string, string> | undefined} extra окружение от плагина (t253)
 * @returns {Record<string, string>}
 */
function envFor(p, extra) {
  const pathKey = Object.keys(process.env).find((k) => k.toUpperCase() === 'PATH') || 'PATH';
  const base = (extra && Object.entries(extra).find(([k]) => k.toUpperCase() === 'PATH')) || null;
  const rest = Object.fromEntries(Object.entries(extra || {}).filter(([k]) => k.toUpperCase() !== 'PATH'));
  return {
    ...rest,
    KERMACH_BROWSER_PIPE: SOCK,
    KERMACH_BROWSER_AUTH: `${p.id}.${sign(p.id)}`,
    KERMACH_NODE: process.execPath,
    // Подсказка Codex (t1277): её печатает хук SessionStart (codex-hook.js). Вне Kermach переменной нет — нет и подсказки.
    KERMACH_AGENT_HINT: hintText(),
    [pathKey]: [BIN, base ? base[1] : process.env[pathKey] || ''].filter(Boolean).join(path.delimiter),
  };
}

/**
 * Подсказка агенту (t389, t1277): агент во вкладке знает, что он в Kermach, и какие команды у программы есть — только включённых плагинов.
 * Действия браузера (t382) — только во вкладках с «Агенту»: подсказка говорит, что отметку ставит человек, — агент попросит, а не будет искать обход.
 * Своя вкладка агента (open) сразу и на все сайты (t2036): это говорят --help и вывод open («Агенту» и «Все сайты»), не подсказка —
 * в ней 150 слов, предел t389-hint, места нет.
 * Идёт в каждый разговор — коротко, до 150 слов; подробности агент берёт из --help.
 * Только знаки из cmd-shim SAFE, без кавычек: у установки через npm без обёртки текст пошёл бы через cmd.exe.
 */
const HINT = 'kermach browser - built-in browser tabs, not Chrome: reads text, console, screenshot of any tab but only-for-me ones, '
  + 'click, fill, goto, eval only in tabs marked Agent. Need one: kermach browser open URL, if refused ask the user.';
/** Команды по плагинам: плагин выключен — строки нет. null — команда ядра, есть всегда. @type {[string | null, string][]} */
const COMMANDS = [
  ['browser', HINT],
  ['roadmap', 'kermach roadmap - project board: cards, notes, search notes by error text.'],
  ['roadmap', 'kermach code - code map: declarations, callers, search by words.'],
  ['tasks', 'kermach tasks - project to-do list.'],
  [null, 'kermach tab - tabs of this window.'],
  // t1760: повторное задание тому же агенту — в его открытую вкладку, а не в новую; агент не должен просить «новую вкладку» сам.
  [null, 'kermach agent - task for another agent: claude, codex, grok and others. A repeat task goes into its open tab, --new opens another. kermach agent list shows them.'],
  [null, 'kermach sessions - tabs of all projects.'],
  [null, 'kermach copy - git copy with own branch for risky edits.'],
  // t2107: автоматизацию человек просит создать прямо в чате — агент сначала читает инструкцию kermach auto guide.
  // Ради неё сокращены вступление и строка copy: подсказка упиралась в 150 слов (t389-hint).
  ['automations', 'kermach auto - automations, read kermach auto guide before creating one.'],
];

/** Текст подсказки по включённым плагинам. @returns {string} */
function hintText() {
  const lines = COMMANDS.filter(([id]) => !id || settings.pluginOn(id)).map(([, t]) => t);
  return ['You run in a Kermach terminal tab, the project is the current folder.',
    'Kermach commands:', ...lines, 'Details: kermach COMMAND --help.'].join(' ');
}

/**
 * Флаги подсказки для запуска агента (terminals.js, launch). Claude — --append-system-prompt (дополняет, а не заменяет).
 * Codex — через хук SessionStart: текст в окружении вкладки (envFor), codex-hook.js печатает его в stdout, Codex отдаёт его модели.
 * @param {string} kind @returns {string[]}
 */
function hintArgs(kind) {
  if (kind === 'claude') return ['--append-system-prompt', hintText()];
  return [];
}

/**
 * Знаки направления текста (U+200E–200F, U+202A–202E, U+2066–2069, U+061C) и нулевой ширины (U+200B–200D, U+2060–2064, U+FEFF) (t388):
 * страница переставила бы ими видимый порядок строк, которые читает агент, или спрятала в них текст.
 */
const BIDI = /[؜​-‏‪-‮⁠-⁤⁦-⁩﻿]/g;
/** Текст со страницы — без ESC, CR и C1 (как описание элемента t39) и без BIDI: он уходит в терминал агента. @param {unknown} s */
const clean = (s) => String(s == null ? '' : s).replace(CONTROL, '').replace(BIDI, '');

/**
 * Консоль гостя с самой загрузки страницы: подписка ставится, как только тег подключён (main.js, did-attach-webview).
 * Новая страница главного кадра — список с начала; якорь (#) и рамки внутри — нет.
 * @param {import('electron').WebContents} g
 */
function watch(g) {
  const id = g.id;
  const box = { list: /** @type {Entry[]} */ ([]), dropped: 0 };
  logs.set(id, box);
  g.on('console-message', (/** @type {any} */ e, /** @type {any} */ level, /** @type {any} */ message, /** @type {any} */ line, /** @type {any} */ source) => {
    // Electron 44 — поля в событии; старые — аргументами, уровень числом 0–3.
    const lvl = e && e.level !== undefined ? e.level : ['verbose', 'info', 'warning', 'error'][level] || String(level);
    const text = e && e.message !== undefined ? e.message : message;
    const src = e && e.sourceId !== undefined ? `${e.sourceId}:${e.lineNumber}` : `${source}:${line}`;
    // Предупреждение самого Electron (запуск не из сборки), а не страницы: агенту оно только мешает.
    if (/^%cElectron Security Warning/.test(String(text))) return;
    if (box.list.length >= LIMIT.logs) { box.list.shift(); box.dropped++; }
    box.list.push({ level: lvl === 'verbose' ? 'debug' : String(lvl), text: clean(text).slice(0, LIMIT.msg), src: clean(src).slice(0, 500), at: Date.now() });
  });
  g.on('did-start-navigation', (/** @type {any} */ ev) => { if (ev.isMainFrame && !ev.isSameDocument) { box.list = []; box.dropped = 0; } });
  g.once('destroyed', () => logs.delete(id));
}

/** Гость во вкладке «только для меня»: команды агента в нём — отказ. @param {import('electron').WebContents} g */
function markHuman(g) {
  humanGuests.add(g.id);
  g.once('destroyed', () => humanGuests.delete(g.id));
}

/** Отказ агенту во вкладке «только для меня» (t885) — с записью в журнал, чтобы пользователь видел попытку. @param {any} q @param {number} n */
const refuseHuman = (q, n) => {
  if (ctx) ctx.log(`браузер: команда kermach — ${clean(q && q.cmd).slice(0, 40)} отклонена, вкладка ${n} «только для меня»`);
  return fail(5, humanMsg(n));
};
const humanMsg = (n) => `вкладка ${n} открыта «только для меня» — агенту она недоступна; попросите открыть нужное в обычной вкладке`;

/** Окно проекта по номеру; закрыто — null. */
function hostOf(/** @type {string} */ id) {
  for (const w of webContents.getAllWebContents()) {
    if (w.isDestroyed() || w.getType() !== 'window') continue;
    const p = projectOf(w);
    if (p && p.id === id) return w;
  }
  return null;
}

/** Вкладки сайта окна по порядку в полосе — их знает страница окна (window.js, KermachBrowserTabs). @param {import('electron').WebContents} host @returns {Promise<Tab[] | null>} */
async function tabsOf(host) {
  const raw = await Promise.race([
    host.executeJavaScript('typeof window.KermachBrowserTabs === "function" ? window.KermachBrowserTabs() : null', false),
    new Promise((r) => setTimeout(() => r(null), LIMIT.wait)),
  ]);
  if (!Array.isArray(raw)) return null;
  return raw.slice(0, 50).map((t, i) => ({
    n: i + 1,
    // Гость — только живой тег этого окна: страница окна могла ошибиться номером, чужого гостя команда не тронет.
    guest: guestIn(host, t && t.guest) ? Number(t.guest) : 0,
    // Вкладка «только для меня» (t885): адрес и заголовок агенту не показываем, видно лишь что она есть.
    human: humanGuests.has(Number(t && t.guest)),
    url: humanGuests.has(Number(t && t.guest)) ? '' : clean(t && t.url).slice(0, 4096),
    title: humanGuests.has(Number(t && t.guest)) ? '' : clean(t && t.title).replace(/\s+/g, ' ').slice(0, 300),
    active: !!(t && t.active),
    agent: !!(t && t.agent === true),
    site: clean(t && t.site).toLowerCase().slice(0, 300),
    any: !!(t && t.any === true),
    // Открыл агент командой open (t1954) — только такую он может закрыть. Вкладка человека «только для меня» агентской не бывает.
    byAgent: !!(t && t.byAgent === true && t.agent === true) && !humanGuests.has(Number(t && t.guest)),
  }));
}

/** Сайт адреса: имя хоста без www. (как siteOf в window.js). @param {string} u */
const siteOf = (u) => { try { return new URL(u).hostname.toLowerCase().replace(/^www\./, ''); } catch { return ''; } };
/** Вкладка на чужом сайте для действия (решение пользователя 09.10): без «Все сайты» — только сайт, открытый при включении «Агенту». Пусто — можно. @param {Tab} t @param {string} url */
const offSite = (t, url) => t.any || siteOf(url) === t.site ? ''
  : `вкладка ушла с сайта ${t.site || '(пусто)'}; попросите включить «Агенту» заново или «Все сайты»`;

/** @param {import('electron').WebContents} host @param {unknown} id */
function guestIn(host, id) {
  const g = Number.isInteger(id) ? webContents.fromId(Number(id)) : null;
  return g && !g.isDestroyed() && g.getType() === 'webview' && g.hostWebContents && g.hostWebContents.id === host.id ? g : null;
}

/** @param {number} code @param {string} error */
const fail = (code, error) => ({ ok: false, code, error });

/**
 * Обещание со сроком: не успело — ошибка с текстом msg. Само обещание не отменяется — окно выполнит вызов, когда оживёт.
 * @template T @param {Promise<T>} p @param {number} ms @param {string} msg @returns {Promise<T>}
 */
function within(p, ms, msg) {
  /** @type {NodeJS.Timeout | undefined} */
  let t;
  return Promise.race([p, new Promise((_r, no) => { t = setTimeout(() => no(new Error(msg)), ms); })])
    .finally(() => clearTimeout(t));
}

/** Запросы, которые сейчас ждут окно или страницу (t388): номер проекта → сколько. Окно одно на проект, лишние получают «занято», а не очередь в окне. @type {Map<string, number>} */
const busy = new Map();
/**
 * Действия агента во вкладке (t382) — по образцу Орки (ref\orca-out\cli\bundled-skill-guides.js, «snapshot-interact-re-snapshot»):
 * snapshot даёт элементам страницы ссылки e1, e2…, click и fill берут элемент по ссылке. Иначе, чем у Орки:
 * - нажатие и ввод — DOM-событиями из изолированного мира (как text), а не мышью через протокол отладки: вкладка обычно скрыта
 *   (агент в своём терминале), а скрытую Chromium не рисует и мышь в неё не попадает. Нажатие — с признаком жеста пользователя;
 * - ссылки живут в изолированном мире страницы: страница их не видит и не подменит, новая страница сбрасывает их сама.
 */
const ACTS = new Set(['snapshot', 'click', 'fill', 'keypress', 'goto', 'back', 'reload', 'scroll', 'wait', 'eval', 'upload']);
/** Пределы действий: элементов в snapshot, длина значения и кода, ожидание загрузки и wait, ответ eval, размер файла upload (t1962). */
const ACT = { refs: 300, value: 10000, load: 15000, waitMax: 15000, evalOut: 20000, upload: 20 * 1024 * 1024 };
/** Тип файла по расширению для upload: страницы смотрят file.type (медиатека принимает только картинки). Нет в списке — пусто, как у браузера. */
const MIME = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', svg: 'image/svg+xml', ico: 'image/x-icon', bmp: 'image/bmp',
  pdf: 'application/pdf', txt: 'text/plain', csv: 'text/csv', json: 'application/json', xml: 'application/xml', zip: 'application/zip', html: 'text/html', css: 'text/css',
  mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg',
  doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};
/** Имя снимка kermach browser shot во временной папке (paste-files.js, newFile). */
const SHOT_NAME = /^kermach-paste-[\w-]{1,80}\.png$/i;

/**
 * Снимок всей страницы, kermach browser shot --full (t1963). Предел высоты — в точках картинки (CSS-высота × масштаб экрана):
 * PNG 1400×16000 — ~90 МБ несжатых точек в памяти главного процесса. Срок — на весь снимок, settle — пауза после прокрутки.
 */
const FULL = { maxPx: 16000, wait: 30000, settle: 80 };
/** Снимки всей страницы одной вкладки — по очереди: оба прокручивают одну страницу. Номер гостя → последний снимок. @type {Map<number, Promise<unknown>>} */
const fullQueue = new Map();

/**
 * Снимок всей страницы по высоте — склейкой. Вкладка сайта в Electron (webview) рисует только видимую часть: протокол отладки
 * с captureBeyondViewport отдаёт эту часть, повторённую плиткой на всю высоту (проба t1963). Поэтому страница прокручивается
 * на экран за шагом, каждый экран снимается capturePage (он рисует и скрытое окно), куски складываются в одну картинку;
 * прокрутка страницы потом возвращается. Закреплённое (position: fixed, sticky) — только в первом куске, дальше спрятано (HIDE_PINNED).
 * Ширина — как у обычного снимка. Страница выше предела — снимок её верха до предела, cut: true. Вкладка уже видна Chromium (reveal в shot).
 * @param {Electron.WebContents} g
 * @returns {Promise<{ png: Buffer, pageWidth: number, pageHeight: number, shotHeight: number, cut: boolean, dpr: number }>}
 */
function fullShot(g) {
  const run = (fullQueue.get(g.id) || Promise.resolve()).catch(() => {}).then(() => fullShotNow(g));
  fullQueue.set(g.id, run);
  run.catch(() => {}).finally(() => { if (fullQueue.get(g.id) === run) fullQueue.delete(g.id); });
  return run;
}

/**
 * Спрятать закреплённое (position: fixed и sticky) на время склейки: visibility hidden с !important, прежнее значение — в списке
 * изолированного мира (страница его не видит). Место в разметке остаётся, вёрстка не сдвигается. Возвращает, сколько спрятано.
 */
const HIDE_PINNED = `(() => {
  const list = [];
  for (const el of document.querySelectorAll("body *")) {
    const p = getComputedStyle(el).position;
    if (p !== "fixed" && p !== "sticky") continue;
    // sticky ниже первого экрана ещё не снят — его оставляем на своём месте.
    if (p === "sticky" && el.getBoundingClientRect().top >= innerHeight) continue;
    list.push([el, el.style.getPropertyValue("visibility"), el.style.getPropertyPriority("visibility")]);
    el.style.setProperty("visibility", "hidden", "important");
  }
  window.__t1963pinned = list;
  return list.length;
})()`;
/** Вернуть закреплённому прежний visibility. */
const SHOW_PINNED = `(() => {
  for (const [el, v, p] of window.__t1963pinned || []) { if (v) el.style.setProperty("visibility", v, p); else el.style.removeProperty("visibility"); }
  window.__t1963pinned = null;
})()`;

/** @param {Electron.WebContents} g */
async function fullShotNow(g) {
  if (g.isDestroyed()) throw new Error('вкладку закрыли');
  const deadline = Date.now() + FULL.wait;
  const left = () => {
    const ms = Math.min(LIMIT.wait, deadline - Date.now());
    if (ms <= 0) throw new Error(`страница не снялась за ${FULL.wait / 1000} с`);
    return ms;
  };
  // Свой изолированный мир: страница не подменит scrollTo и devicePixelRatio. DOM и прокрутка общие с ней.
  const inPage = (/** @type {string} */ code, ms = left()) => within(g.executeJavaScriptInIsolatedWorld(WORLD, [{ code }]), ms, 'страница не ответила за 8 с');
  /** @type {any} */
  const m = await inPage(`(() => {
    const d = document.documentElement, se = document.scrollingElement || d;
    return { h: Math.max(se.scrollHeight, d.scrollHeight, document.body ? document.body.scrollHeight : 0), vh: innerHeight, x: scrollX, y: scrollY, dpr: devicePixelRatio };
  })()`);
  const dpr = Number(m && m.dpr) > 0 ? Number(m.dpr) : 1;
  const vh = Math.max(1, Number(m && m.vh) || 0);
  const pageHeight = Math.max(1, Math.ceil(Number(m && m.h) || 0));
  const shotHeight = Math.min(pageHeight, Math.max(1, Math.floor(FULL.maxPx / dpr)));
  const H = Math.max(1, Math.round(shotHeight * dpr));
  const to = (/** @type {number} */ x, /** @type {number} */ y) => `(() => { scrollTo({ left: ${x}, top: ${y}, behavior: "instant" }); return scrollY; })()`;
  /** @type {Buffer | null} */
  let out = null;
  let W = 0;
  let hidden = 0;
  try {
    for (let y = 0; y < shotHeight;) {
      const sy = Number(await inPage(to(Number(m.x) || 0, y))) || 0;
      await new Promise((r) => setTimeout(r, FULL.settle));
      const img = await within(g.capturePage(), left(), 'страница не нарисовалась за 8 с');
      if (img.isEmpty()) throw new Error('кусок снимка пустой — страница ещё не нарисована');
      const sz = img.getSize();
      if (!out) { W = sz.width; out = Buffer.alloc(W * H * 4, 255); }
      if (sz.width !== W) throw new Error(`ширина страницы сменилась во время снимка: ${W} → ${sz.width}`);
      // Кусок [y, end) страницы в CSS-пикселях: в картинке он с позиции y, в кадре — с (y − прокрутка); последний шаг страница не докручивает.
      // Нижние 2 CSS-пикселя кадра не берём, если кадр не последний: при дробном масштабе экрана (1,104) нижняя строка кадра
      // дорисована наполовину — белая линия на стыке. Последний кадр (низ страницы или предел в нём) берём до конца.
      // Прокрутка бывает дробной (2170,9 при пределе 2171) — «последний кадр» с запасом в 2 px.
      const last = sy + vh >= shotHeight - 2;
      const end = last ? shotHeight : Math.min(sy + Math.max(1, vh - 2), shotHeight);
      const at = Math.round(y * dpr);
      const top = Math.max(0, Math.round((y - sy) * dpr));
      const rows = Math.min(Math.round(end * dpr) - at, sz.height - top, H - at);
      if (rows <= 0) throw new Error(`страница не прокрутилась: шаг ${Math.round(y)} px, прокрутка ${Math.round(sy)} px`);
      const bmp = img.toBitmap();
      bmp.copy(out, at * W * 4, top * W * 4, (top + rows) * W * 4);
      // Закреплённые шапки и кнопки (fixed, sticky) — только в первом кадре: в следующих они закрыли бы содержимое под собой.
      if (y === 0 && !last) hidden = Number(await inPage(HIDE_PINNED)) || 0;
      y = end;
    }
  } finally {
    // Страницу человека — как была, даже после ошибки или срока: закреплённое видно, прокрутка на месте.
    if (hidden && !g.isDestroyed()) await inPage(SHOW_PINNED, LIMIT.wait).catch(() => null);
    if (!g.isDestroyed()) await inPage(to(Number(m.x) || 0, Number(m.y) || 0), LIMIT.wait).catch(() => null);
  }
  if (!out) throw new Error('снимок пустой');
  const png = nativeImage.createFromBitmap(out, { width: W, height: H }).toPNG();
  return { png, pageWidth: W, pageHeight, shotHeight, cut: pageHeight > shotHeight, dpr };
}

/** Размер PNG из заголовка IHDR (байты 16–23); не PNG — null. @param {Buffer} b */
function pngSize(b) {
  if (b.length < 24 || b.readUInt32BE(0) !== 0x89504e47 || b.toString('latin1', 12, 16) !== 'IHDR') return null;
  return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
}

/**
 * Файл для kermach browser upload (t1962): только обычный файл из папки проекта или снимок kermach browser shot во временной папке.
 * Путь приходит полным — его делает полным команда от своей папки. Сверяем настоящие пути (realpath): связь или джанкшен в проекте,
 * ведущие наружу, и «..» в пути наружу не выпустят. Временная папка — не вся: только файлы снимков kermach-paste-*.png прямо в ней,
 * иначе агент отдал бы сайту чужие временные файлы других программ.
 * Читается файл по настоящему пути — тот, что проверен. Ответ — данные файла или { error, code }.
 * @param {unknown} file @param {string} root папка проекта
 * @returns {Promise<{ name: string, size: number, type: string, mtime: number, data: Buffer } | { error: string, code: number }>}
 */
async function uploadFile(file, root) {
  if (typeof file !== 'string' || !file || file.length > 4096 || file.includes('\0')) return { error: 'upload: нужен путь к файлу', code: 1 };
  if (!path.isAbsolute(file)) return { error: 'upload: путь не полный — команда kermach делает его полным сама; откройте новый терминал Kermach', code: 1 };
  const show = clean(file).slice(0, 300);
  let real = '';
  try { real = await fs.promises.realpath(file); } catch { return { error: `upload: файла ${show} нет`, code: 4 }; }
  const realRoot = root ? await fs.promises.realpath(root).catch(() => '') : '';
  const tmp = await fs.promises.realpath(os.tmpdir()).catch(() => '');
  const inRoot = !!realRoot && inFolder(real, realRoot) && !samePath(real, realRoot);
  const shot = !!tmp && samePath(path.dirname(real), tmp) && SHOT_NAME.test(path.basename(real));
  if (!inRoot && !shot) {
    return { error: `upload: файл ${show} не в папке проекта ${clean(root).slice(0, 300) || '(неизвестна)'} и не снимок kermach browser shot — такой файл агент на сайт не загружает. Нужный файл положите в папку проекта`, code: 5 };
  }
  let st;
  try { st = await fs.promises.stat(real); } catch { return { error: `upload: файл ${show} не читается`, code: 4 }; }
  if (!st.isFile()) return { error: `upload: ${show} — не файл, а папка или устройство`, code: 1 };
  if (st.size > ACT.upload) return { error: `upload: файл ${show} — ${st.size} байт, больше предела ${ACT.upload / 1048576} МБ (${ACT.upload} байт)`, code: 1 };
  let data;
  try { data = await fs.promises.readFile(real); } catch (e) { return { error: `upload: файл ${show} не прочитан: ${clean(/** @type {any} */ (e).code || e)}`, code: 4 }; }
  const name = path.basename(real);
  const ext = path.extname(name).slice(1).toLowerCase();
  return { name, size: data.length, type: /** @type {Record<string, string>} */ (MIME)[ext] || '', mtime: Math.round(st.mtimeMs), data };
}
/** Мир, где живут ссылки snapshot: тот же, что у text (своё имя window.__t382 в нём). */
const WORLD = 1381;
/** Клавиши keypress. Буквы и цифры — сами собой. */
const KEYS = new Set(['Enter', 'Tab', 'Escape', 'Backspace', 'Delete', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown']);

/**
 * Код страницы для изолированного мира: общие функции (описание элемента, ссылка → элемент) и само действие.
 * Описание — роль, имя, поле name, значение; пароль не показывается.
 * @param {string} body тело функции, возвращает ответ
 */
const inPage = (body) => `(() => {
  const st = window.__t382 || (window.__t382 = { refs: [] });
  const txt = (s, n) => String(s == null ? "" : s).replace(/\\s+/g, " ").trim().slice(0, n || 80);
  const role = (el) => {
    const r = el.getAttribute("role"); if (r) return r;
    const t = el.tagName.toLowerCase(), ty = (el.getAttribute("type") || "").toLowerCase();
    if (t === "a") return "link";
    if (t === "button" || t === "summary" || (t === "input" && ["submit", "button", "reset", "image"].includes(ty))) return "button";
    if (t === "input" && (ty === "checkbox" || ty === "radio")) return ty;
    // Поле выбора файла (t1962) — своя роль: в него не fill, а kermach browser upload.
    if (t === "input" && ty === "file") return "file";
    if (t === "select") return "select";
    if (t === "input" || t === "textarea" || el.isContentEditable) return "textbox";
    return t;
  };
  // Значение поля с паролем, скрытого поля (там бывают ключи сессии), кода из СМС и карты в ответ не идёт: ни как имя, ни как значение.
  const secret = (el) => { const ty = (el.getAttribute("type") || "").toLowerCase(); return el.tagName === "INPUT" && (ty === "password" || ty === "hidden" || /password|one-time-code|cc-/i.test(el.getAttribute("autocomplete") || "")); };
  const name = (el) => {
    const lab = el.labels && el.labels.length ? el.labels[0].innerText : "";
    const by = el.getAttribute("aria-labelledby");
    const root = el.getRootNode();
    const ref = by ? by.split(/\\s+/).map((i) => { const e = root.getElementById ? root.getElementById(i) : null; return e ? e.innerText : ""; }).join(" ") : "";
    const img = el.querySelector && el.querySelector("img[alt]");
    // Значение как имя — только у кнопок-input (submit, button, reset): у них надпись и есть значение.
    return txt(el.getAttribute("aria-label") || ref || lab || (["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName) ? "" : el.innerText)
      || el.getAttribute("placeholder") || el.getAttribute("title") || (img && img.alt) || (el.tagName === "INPUT" && ["submit", "button", "reset"].includes((el.getAttribute("type") || "").toLowerCase()) ? el.value : ""));
  };
  const describe = (el) => {
    const r = role(el), out = { role: r, name: name(el) };
    if (el.getAttribute("name")) out.field = txt(el.getAttribute("name"), 60);
    if (el.id) out.id = txt(el.id, 60);
    if (r === "textbox" || r === "select") out.value = secret(el) ? (el.value ? "***" : "") : txt(el.isContentEditable ? el.innerText : el.value, 80);
    if (el.getAttribute("placeholder") && out.name !== txt(el.getAttribute("placeholder"))) out.placeholder = txt(el.getAttribute("placeholder"), 60);
    if (r === "checkbox" || r === "radio") out.checked = !!el.checked;
    if (el.disabled) out.disabled = true;
    if (r === "link" && el.getAttribute("href")) out.href = txt(el.href, 200);
    return out;
  };
  const shown = (el) => {
    const b = el.getBoundingClientRect();
    if (b.width < 1 && b.height < 1) return false;
    const cs = (el.ownerDocument.defaultView || window).getComputedStyle(el);
    return cs.visibility !== "hidden" && cs.display !== "none" && !el.closest("[aria-hidden=true],[hidden]");
  };
  // Обход страницы вглубь (t395): открытые shadow root и фреймы того же адреса (contentDocument есть только у них).
  // Фрейм с другого адреса и закрытый shadow root отсюда не видны. visit(el, where) — по порядку документа; where — «iframe#id» или «shadow».
  const frameName = (f) => f.tagName.toLowerCase() + (f.id ? "#" + f.id : f.getAttribute("name") ? "[name=" + f.getAttribute("name") + "]" : "");
  const walk = (root, visit, where, depth) => {
    if (depth > 8) return;
    for (const el of root.querySelectorAll("*")) {
      if (visit(el, where) === false) return;
      if (el.shadowRoot) walk(el.shadowRoot, visit, where || "shadow", depth + 1);
      if ((el.tagName === "IFRAME" || el.tagName === "FRAME") && shown(el)) {
        let d = null;
        try { d = el.contentDocument; } catch {}
        if (d && d.documentElement) walk(d, visit, frameName(el), depth + 1);
      }
    }
  };
  // Элемент с фокусом вглубь: внутри shadow root и фрейма того же адреса.
  const focused = () => {
    let el = document.activeElement;
    for (let i = 0; el && i < 8; i++) {
      let next = null;
      if (el.shadowRoot && el.shadowRoot.activeElement) next = el.shadowRoot.activeElement;
      else if (el.tagName === "IFRAME" || el.tagName === "FRAME") { try { const d = el.contentDocument; if (d && d.activeElement && d.activeElement !== d.body) next = d.activeElement; } catch {} }
      if (!next) break;
      el = next;
    }
    return el;
  };
  const query = (css) => {
    let found = document.querySelector(css);
    if (!found) walk(document, (el) => { if (found) return false; if (el.shadowRoot || el.tagName === "IFRAME" || el.tagName === "FRAME") {
      let r = null;
      if (el.shadowRoot) r = el.shadowRoot.querySelector(css);
      else { try { r = el.contentDocument && el.contentDocument.querySelector(css); } catch {} }
      if (r) { found = r; return false; }
    } }, "", 0);
    return found;
  };
  const pick = (ref, css) => {
    if (css) { let el = null; try { el = query(css); } catch (e) { return { error: "--css: не CSS-селектор: " + e.message, code: 1 }; } return el ? { el } : { error: "по селектору " + css + " на странице ничего нет", code: 4 }; }
    const el = st.refs[ref - 1];
    if (!el || !el.isConnected) return { error: "ссылки e" + ref + " нет на странице — она от старого snapshot или страница сменилась; сделайте kermach browser snapshot заново", code: 4 };
    return { el };
  };
  ${body}
})()`;

/** Ждать конца загрузки гостя: не грузится — сразу. @param {import('electron').WebContents} g @param {number} ms */
function settled(g, ms) {
  return new Promise((resolve) => {
    if (!g.isLoading()) { resolve(true); return; }
    const t = setTimeout(() => { g.removeListener('did-stop-loading', done); resolve(false); }, ms);
    function done() { clearTimeout(t); resolve(true); }
    g.once('did-stop-loading', done);
  });
}

/**
 * Текст страницы вместе с фреймами (t1198, d299): главный документ, фреймы того же адреса (в странице, через contentDocument) и фреймы с другого адреса
 * (через webFrameMain страницы: их документ из главного не виден). Каждый фрейм — после основного текста, с заголовком «[фрейм: имя]».
 * @param {import('electron').WebContents} g @param {number} max @returns {Promise<{ text: string, total: number }>}
 */
async function pageText(g, max) {
  /** @type {any} */
  const r = await g.executeJavaScriptInIsolatedWorld(WORLD, [{ code: `(() => {
    const all = [];
    // innerText не заходит в shadow root: его текст добавляем отдельно (открытые корни, один уровень).
    const shadows = (d) => { const o = []; for (const el of d.querySelectorAll("*")) if (el.shadowRoot) { const s = [...el.shadowRoot.children].map((c) => c.innerText || "").join("\\n").trim(); if (s) o.push(s); } return o.join("\\n"); };
    const own = (d) => String(d.body ? d.body.innerText : (d.documentElement ? d.documentElement.textContent : "")) + (d.body ? "\\n" + shadows(d) : "");
    const rec = (d, depth) => {
      for (const f of d.querySelectorAll("iframe,frame")) {
        let dd = null;
        try { dd = f.contentDocument; } catch {}
        if (!dd || !dd.documentElement || (!f.offsetWidth && !f.offsetHeight)) continue; // скрытый фрейм человек не видит
        const t = own(dd);
        if (t.trim()) all.push({ name: String(f.name || f.title || f.getAttribute("src") || "").slice(0, 80), text: t.slice(0, ${max}), total: t.length });
        if (depth < 4) rec(dd, depth + 1);
      }
    };
    const t = own(document);
    rec(document, 0);
    return { text: t.slice(0, ${max}), total: t.length, frames: all };
  })()` }]);
  const parts = [{ text: String(r && r.text || ''), total: Number(r && r.total) || 0 }];
  const frames = Array.isArray(r && r.frames) ? r.frames : [];
  for (const f of frames) parts.push({ text: `\n\n[фрейм: ${f.name}]\n${f.text}`, total: Number(f.total) || 0 });
  // Фреймы с другого адреса: главный документ их не читает. Цепочка предков того же адреса — читалась в странице выше.
  const top = g.mainFrame;
  const reach = (/** @type {any} */ f) => f === top || (f.origin === top.origin && f.parent && reach(f.parent));
  // Все разом и с коротким сроком на каждый, не больше 20: зависший рекламный фрейм не должен отнимать время у основного текста.
  const alien = (top.framesInSubtree || []).filter((/** @type {any} */ f) => !reach(f) && !f.detached).slice(0, 20);
  const got = await Promise.allSettled(alien.map((/** @type {any} */ f) => within(f.executeJavaScript('String(document.body ? document.body.innerText : "")'), 1500, '')));
  alien.forEach((/** @type {any} */ f, /** @type {number} */ k) => {
    const res = got[k];
    const t = res.status === 'fulfilled' ? String(res.value || '') : '';
    if (t.trim()) parts.push({ text: `\n\n[фрейм: ${String(f.name || f.url || '').slice(0, 80)}]\n${t.slice(0, max)}`, total: t.length });
  });
  const text = parts.map((p) => p.text).join('');
  return { text: text.slice(0, max), total: parts.reduce((s, p) => s + p.total, 0) };
}

/** Новая страница после действия: подождать начала перехода (до 600 мс) и его конца. @param {import('electron').WebContents} g @param {string} before */
async function after(g, before) {
  for (let i = 0; i < 6 && !g.isLoading() && g.getURL() === before; i++) await new Promise((r) => setTimeout(r, 100));
  await settled(g, ACT.load);
  return g.getURL() !== before;
}

/**
 * Одно действие в отданной вкладке. Ответ — поля для команды и say — строка для вкладки («Агент: …»); ошибка — { error, code }.
 * @param {any} q @param {import('electron').WebContents} g @param {() => Promise<string>} still пусто — отметка «Агенту» стоит и вкладка на своём сайте, иначе причина отказа @param {Tab} tab @param {string} root папка проекта (upload, t1962) @returns {Promise<any>}
 */
async function act(q, g, still, tab, root) {
  // Код в странице — только сразу. На загружающейся странице Electron откладывает executeJavaScript до конца загрузки,
  // и ни срок, ни снятая за это время отметка «Агенту» его уже не отменят. Поэтому: дождаться загрузки, снова спросить отметку
  // и выполнять, только если страница не грузится (иначе отказ «повторите»). Между проверкой и вызовом — один запрос к окну.
  const ready = async () => {
    const busy = () => !g.getURL() || g.isLoadingMainFrame();
    if (busy()) await settled(g, ACT.load);
    const why = await still();
    if (why) throw Object.assign(new Error(why), { code: 5 });
    if (busy()) throw Object.assign(new Error('страница ещё загружается — повторите команду через несколько секунд'), { code: 3 });
  };
  const iso = async (/** @type {string} */ body, gesture = false) => {
    await ready();
    return within(g.executeJavaScriptInIsolatedWorld(WORLD, [{ code: inPage(body) }], gesture), LIMIT.wait, 'страница не ответила за 8 с');
  };
  const ref = Number.isInteger(q.ref) && q.ref > 0 ? q.ref : 0;
  const css = typeof q.css === 'string' && q.css.length <= 1000 ? q.css : '';
  const what = ref ? `e${ref}` : css ? `«${clean(css).slice(0, 60)}»` : '';
  const before = g.getURL();
  if (q.cmd === 'snapshot') {
    const r = await iso(`
      const list = [];
      st.refs = [];
      const SEL = "a[href],button,input:not([type=hidden]),select,textarea,summary,[contenteditable=''],[contenteditable=true],[role=button],[role=link],[role=checkbox],[role=radio],[role=tab],[role=menuitem],[role=option],[role=switch],[role=textbox],[role=combobox],[onclick]";
      let total = 0;
      walk(document, (el, where) => {
        if (!el.matches(SEL) || !shown(el)) return;
        total++;
        if (st.refs.length >= ${ACT.refs}) return;
        st.refs.push(el);
        list.push({ ref: st.refs.length, ...describe(el), ...(where ? { in: where } : {}) });
      }, "", 0);
      return { list, total };`);
    const list = (Array.isArray(r && r.list) ? r.list : []).slice(0, ACT.refs).map((/** @type {any} */ x) => {
      /** @type {Record<string, any>} */
      const o = {};
      for (const [k, v] of Object.entries(x || {})) o[k] = typeof v === 'string' ? clean(v).slice(0, 200) : v;
      return o;
    });
    return { list, total: Number(r && r.total) || list.length, say: `snapshot, элементов ${list.length}` };
  }
  if (q.cmd === 'click') {
    if (!what) return { error: 'click: какой элемент — ссылка из snapshot (e3) или --css СЕЛЕКТОР', code: 1 };
    const r = await iso(`
      const p = pick(${ref}, ${JSON.stringify(css)});
      if (p.error) return p;
      const el = p.el;
      if (el.disabled) return { error: "элемент выключен (disabled) — нажать нельзя", code: 4 };
      el.scrollIntoView({ block: "center", inline: "center" });
      const d = describe(el);
      const b = el.getBoundingClientRect(), at = { bubbles: true, cancelable: true, composed: true, view: el.ownerDocument.defaultView || window, clientX: b.x + b.width / 2, clientY: b.y + b.height / 2, button: 0 };
      el.dispatchEvent(new PointerEvent("pointerdown", { ...at, pointerId: 1, isPrimary: true }));
      el.dispatchEvent(new MouseEvent("mousedown", at));
      if (typeof el.focus === "function") el.focus();
      el.dispatchEvent(new PointerEvent("pointerup", { ...at, pointerId: 1, isPrimary: true }));
      el.dispatchEvent(new MouseEvent("mouseup", at));
      el.click();
      return { el: d };`, true);
    if (r && r.error) return { error: clean(r.error), code: r.code };
    const moved = await after(g, before);
    const el = r && r.el ? r.el : {};
    return { el: { role: clean(el.role), name: clean(el.name).slice(0, 80) }, navigated: moved, say: `нажал ${what} ${clean(el.role)} «${clean(el.name).slice(0, 60)}»` };
  }
  if (q.cmd === 'fill') {
    if (!what) return { error: 'fill: какое поле — ссылка из snapshot (e3) или --css СЕЛЕКТОР', code: 1 };
    const value = String(q.value == null ? '' : q.value);
    if (value.length > ACT.value) return { error: `fill: значение длиннее ${ACT.value} знаков`, code: 1 };
    const r = await iso(`
      const p = pick(${ref}, ${JSON.stringify(css)});
      if (p.error) return p;
      const el = p.el, v = ${JSON.stringify(value)};
      if (el.disabled || el.readOnly) return { error: "поле выключено или только для чтения — заполнить нельзя", code: 4 };
      el.scrollIntoView({ block: "center", inline: "center" });
      if (typeof el.focus === "function") el.focus();
      const fire = () => { el.dispatchEvent(new Event("input", { bubbles: true, composed: true })); el.dispatchEvent(new Event("change", { bubbles: true })); };
      if (el.tagName === "SELECT") {
        const o = [...el.options].find((x) => x.value === v) || [...el.options].find((x) => txt(x.text) === txt(v));
        if (!o) return { error: "в списке нет варианта " + v + "; есть: " + [...el.options].map((x) => txt(x.text, 40)).slice(0, 30).join(", "), code: 4 };
        el.value = o.value; fire();
      } else if (el.tagName === "INPUT" && el.type === "file") {
        return { error: "это поле выбора файла — для него kermach browser upload ссылка ПУТЬ", code: 1 };
      } else if (el.tagName === "INPUT" && ["checkbox", "radio"].includes(el.type)) {
        return { error: "это флажок или переключатель — для него click", code: 1 };
      } else if (el.tagName === "INPUT" || el.tagName === "TEXTAREA") {
        // Значение — через свойство прототипа: обёртки полей у React и похожих тогда видят перемену по событию input.
        const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(proto, "value").set.call(el, v);
        fire();
      } else if (el.isContentEditable) {
        el.textContent = v; fire();
      } else return { error: "это не поле ввода (" + role(el) + ") — заполнить нельзя", code: 4 };
      return { el: describe(el) };`, true);
    if (r && r.error) return { error: clean(r.error), code: r.code };
    const el = r && r.el ? r.el : {};
    return { el: { role: clean(el.role), name: clean(el.name).slice(0, 80), value: clean(el.value).slice(0, 80) }, say: `заполнил ${what} ${clean(el.role)} «${clean(el.name).slice(0, 60)}»` };
  }
  if (q.cmd === 'keypress') {
    const key = String(q.key || '');
    if (!KEYS.has(key) && !/^[\p{L}\p{N}]$/u.test(key)) return { error: `keypress: клавиша ${clean(key).slice(0, 20)} не знакома; есть ${[...KEYS].join(', ')} и одна буква или цифра`, code: 1 };
    // Клавиша — событиями DOM в элемент с фокусом и действием по умолчанию вручную (Enter в поле формы — отправка, Tab — следующий элемент…).
    // Настоящий ввод не годится: ни sendInputEvent, ни Input.dispatchKeyEvent отладчика до вкладки без фокуса окна не доходят (проба t382),
    // а переводить фокус в неё нельзя — человек в это время печатает в терминале. Поэтому у страницы isTrusted у этих событий — false.
    const r = await iso(`
      const key = ${JSON.stringify(key)}, ch = key.length === 1 ? key : key === "Space" ? " " : "";
      const fe = focused();
      const el = fe && fe !== document.body ? fe : document.body;
      const ev = (type) => el.dispatchEvent(new KeyboardEvent(type, { key: ch || key, code: ch === " " ? "Space" : key.length === 1 ? "" : key, bubbles: true, cancelable: true, composed: true, view: window }));
      const go = ev("keydown");
      if (ch || key === "Enter") ev("keypress");
      const field = (el.tagName === "INPUT" && !["checkbox", "radio", "button", "submit", "reset", "file", "image", "range", "color"].includes(el.type)) || el.tagName === "TEXTAREA";
      let did = "";
      if (go) {
        const setv = (v, at) => {
          const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
          Object.getOwnPropertyDescriptor(proto, "value").set.call(el, v);
          try { el.setSelectionRange(at, at); } catch {}
          el.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
        };
        let a = 0, b = 0;
        try { a = el.selectionStart; b = el.selectionEnd; } catch {}
        const sel = field && typeof a === "number" && a !== null;
        if (key === "Enter" && el.tagName === "TEXTAREA") { setv(el.value.slice(0, a) + "\\n" + el.value.slice(b), a + 1); did = "новая строка"; }
        else if (key === "Enter" && field && el.form) { el.dispatchEvent(new Event("change", { bubbles: true })); el.form.requestSubmit(); did = "отправил форму"; }
        else if ((key === "Enter" || key === "Space") && !field && el !== document.body && typeof el.click === "function") { el.click(); did = "нажал элемент с фокусом"; }
        else if (ch && field && sel) { setv(el.value.slice(0, a) + ch + el.value.slice(b), a + 1); did = "ввёл в поле"; }
        else if (key === "Backspace" && field && sel) { const s0 = a === b ? Math.max(0, a - 1) : a; setv(el.value.slice(0, s0) + el.value.slice(b), s0); did = "стёр знак"; }
        else if (key === "Delete" && field && sel) { setv(el.value.slice(0, a) + el.value.slice(a === b ? b + 1 : b), a); did = "стёр знак"; }
        else if (key === "Tab") {
          const all = [...document.querySelectorAll("a[href],button,input:not([type=hidden]),select,textarea,[tabindex]")].filter((x) => !x.disabled && x.tabIndex >= 0 && x.getClientRects().length);
          const next = all[(all.indexOf(el) + 1) % (all.length || 1)];
          if (next) { next.focus(); did = "фокус на следующий элемент"; }
        } else if (!field && ["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", "Space"].includes(key)) {
          const h = innerHeight * 0.9;
          const dy = { ArrowUp: -40, ArrowDown: 40, PageUp: -h, PageDown: h, Space: h }[key];
          if (key === "Home") scrollTo(scrollX, 0); else if (key === "End") scrollTo(scrollX, document.documentElement.scrollHeight); else scrollBy(0, dy);
          did = "прокрутил страницу";
        }
      } else did = "страница сама обработала клавишу";
      ev("keyup");
      return { did, el: describe(el) };`, true);
    const moved = await after(g, before);
    const el = r && r.el ? r.el : {};
    return { key, navigated: moved, say: `клавиша ${key} в ${clean(el.role) || 'страницу'}${r && r.did ? ` — ${clean(r.did)}` : ''}` };
  }
  if (q.cmd === 'goto') {
    let url = '';
    try { const u = new URL(String(q.url || '')); if (u.protocol === 'http:' || u.protocol === 'https:') url = u.href; } catch {}
    if (!url || url.length > 4096) return { error: 'goto: нужен полный адрес http:// или https://, до 4096 знаков', code: 1 };
    if (!tab.any && siteOf(url) !== tab.site) return { error: `goto: ${clean(siteOf(url)).slice(0, 200)} — другой сайт, вкладка отдана агенту только для ${tab.site || '(пусто)'}; попросите включить «Все сайты»`, code: 5 };
    const t0 = Date.now();
    try { await within(g.loadURL(url), ACT.load, 'страница не загрузилась за 15 с'); } catch (err) {
      // ERR_ABORTED (-3) — загрузку прервал новый переход (перенаправление страницы): не ошибка.
      if (!/ERR_ABORTED|\(-3\)/.test(String(/** @type {any} */ (err).message))) return { error: `страница не открылась: ${clean(/** @type {any} */ (err).message || err).slice(0, 300)}`, code: 4 };
      // Срок — 15 с на весь переход вместе с перенаправлением: канал закрывает соединение после 60 с тишины.
      await settled(g, Math.max(1000, ACT.load - (Date.now() - t0)));
    }
    return { say: `открыл ${clean(url).slice(0, 120)}` };
  }
  if (q.cmd === 'back' || q.cmd === 'reload') {
    const h = g.navigationHistory;
    if (q.cmd === 'back') { if (!h.canGoBack()) return { error: 'назад некуда: это первая страница вкладки', code: 4 }; h.goBack(); } else g.reload();
    await after(g, q.cmd === 'reload' ? '' : before);
    return { say: q.cmd === 'back' ? 'назад' : 'обновил страницу' };
  }
  if (q.cmd === 'scroll') {
    const px = Math.min(Math.max(Number(q.px) || 600, 1), 100000) * (q.dir === 'up' ? -1 : 1);
    const r = await iso(what ? `
      const p = pick(${ref}, ${JSON.stringify(css)});
      if (p.error) return p;
      p.el.scrollIntoView({ block: "center" });
      return { y: Math.round(scrollY), h: document.documentElement.scrollHeight };` : `
      scrollBy(0, ${px});
      return { y: Math.round(scrollY), h: document.documentElement.scrollHeight };`);
    if (r && r.error) return { error: clean(r.error), code: r.code };
    return { y: Number(r && r.y) || 0, height: Number(r && r.h) || 0, say: what ? `прокрутил до ${what}` : `прокрутил ${px > 0 ? 'вниз' : 'вверх'}` };
  }
  if (q.cmd === 'wait') {
    const ms = Math.min(Math.max(Number(q.ms) || 0, 0), ACT.waitMax);
    const text = typeof q.text === 'string' ? q.text.slice(0, 1000) : '';
    if (!text && !css) { await new Promise((r) => setTimeout(r, ms || 1000)); return { say: `подождал ${ms || 1000} мс` }; }
    const end = Date.now() + (ms || 10000);
    for (;;) {
      if (!g.isLoading()) {
        // Фреймы и shadow root — как у click (t1198, d299): --css через query, текст — pageText вместе с фреймами.
        const r = await (css ? iso(`try { return !!query(${JSON.stringify(css)}); } catch (e) { return { error: "--css: не CSS-селектор: " + e.message, code: 1 }; }`)
          : ready().then(() => within(pageText(g, 100000), LIMIT.wait, "страница не ответила за 8 с")).then((p) => p.text.includes(text))).catch((/** @type {any} */ e) => { if (e && e.code === 5) throw e; return false; });
        if (r && r.error) return { error: clean(r.error), code: r.code };
        if (r === true) return { say: `дождался ${css ? clean(css).slice(0, 60) : `«${clean(text).slice(0, 60)}»`}` };
      }
      if (Date.now() > end) return { error: `не дождался за ${Math.round((ms || 10000) / 1000)} с: ${css ? `элемента ${clean(css).slice(0, 60)}` : `текста «${clean(text).slice(0, 60)}»`} на странице нет`, code: 4 };
      await new Promise((r) => setTimeout(r, 250));
    }
  }
  if (q.cmd === 'upload') {
    // t1962: файл в поле выбора файла. Окно выбора файла не открывается: файл читает главный процесс (uploadFile — проверка папки),
    // в изолированном мире из него делается File и кладётся в input.files через DataTransfer, затем события input и change — как у fill.
    // Скрипт страницы видит обычный выбранный файл: имя, размер, тип, содержимое.
    if (!what) return { error: 'upload: какое поле — ссылка из snapshot (e3) или --css СЕЛЕКТОР; скрытое поле файла — --css "input[type=file]"', code: 1 };
    const f = await uploadFile(q.file, root);
    if ('error' in f) return f;
    await ready();
    /** @type {any} */
    const r = await within(g.executeJavaScriptInIsolatedWorld(WORLD, [{ code: inPage(`
      const p = pick(${ref}, ${JSON.stringify(css)});
      if (p.error) return p;
      const el = p.el;
      if (el.tagName !== "INPUT" || String(el.type).toLowerCase() !== "file") return { error: "это не поле выбора файла (" + role(el) + ") — upload только в input type=file; скрытое поле — --css \\"input[type=file]\\"", code: 4 };
      if (el.disabled) return { error: "поле выбора файла выключено (disabled) — загрузить нельзя", code: 4 };
      const bin = atob(${JSON.stringify(f.data.toString('base64'))});
      const u = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
      const dt = new DataTransfer();
      dt.items.add(new File([u], ${JSON.stringify(f.name)}, { type: ${JSON.stringify(f.type)}, lastModified: ${f.mtime} }));
      el.scrollIntoView({ block: "center", inline: "center" });
      el.files = dt.files;
      el.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
      const got = el.files && el.files[0];
      return { el: describe(el), name: got ? got.name : "", size: got ? got.size : -1, accept: el.getAttribute("accept") || "" };`) }]), ACT.load, 'страница не ответила за 15 с');
    if (r && r.error) return { error: clean(r.error), code: r.code };
    if (!r || r.size !== f.size) return { error: `файл не встал в поле: страница видит ${r ? `«${clean(r.name).slice(0, 100)}», ${r.size} байт` : 'пусто'} вместо ${f.size} байт`, code: 4 };
    const moved = await after(g, before);
    const el = r.el || {};
    return { file: { name: clean(f.name).slice(0, 300), size: f.size, type: f.type }, accept: clean(r.accept).slice(0, 200), navigated: moved,
      say: `загрузил «${clean(f.name).slice(0, 80)}» (${f.size} байт) в ${what} ${clean(el.name).slice(0, 60) ? `«${clean(el.name).slice(0, 60)}»` : 'поле файла'}` };
  }
  if (q.cmd === 'eval') {
    const code = String(q.code || '');
    if (!code.trim() || code.length > 50000) return { error: 'eval: нужен код JavaScript, до 50000 знаков', code: 1 };
    // Код страницы — в её собственном мире: суть eval — переменные и функции сайта. Результат — строкой, сериализует сама страница.
    // Выражение или инструкции (тогда результат — через return): разбор здесь, не выполняя, — отказ Electron синтаксис от исключения не отличает.
    const parses = (/** @type {string} */ src) => { try { new Function(src); return true; } catch { return false; } };
    const expr = `return (async () => (\n${code}\n))`;
    const body = expr && parses(expr) ? `(async () => (\n${code}\n))()` : `(async () => {\n${code}\n})()`;
    if (!parses(`return ${body}`)) return { error: 'eval: в коде синтаксическая ошибка', code: 1 };
    // Результат режет сама страница: в главный процесс идёт не больше ACT.evalOut знаков, а не весь ответ (как у text, t388).
    const ser = `(v) => { let s; try { s = v === undefined ? "undefined" : typeof v === "string" ? v : JSON.stringify(v); } catch (e) { try { s = String(v); } catch (e2) { s = "?"; } }
      s = String(s); return { v: s.slice(0, ${ACT.evalOut}), total: s.length }; }`;
    const err = '(e) => { let s; try { s = String(e && e.stack || e); } catch (e2) { s = "?"; } return { err: s.slice(0, 1000) }; }';
    await ready();
    /** @type {any} */
    const out = await within(g.executeJavaScript(`${body}.then(${ser}, ${err})`, true), ACT.load, 'код не закончился за 15 с');
    if (out && out.err !== undefined) return { error: `код бросил исключение: ${clean(out.err).slice(0, 1000)}`, code: 4 };
    const s = clean(out && out.v).slice(0, ACT.evalOut);
    return { result: s, total: Number(out && out.total) || s.length, say: 'выполнил код' };
  }
  return { error: `нет такой команды: ${clean(q.cmd).slice(0, 40)}`, code: 1 };
}


/** Запрос команды → ответ. @param {any} q */
async function handle(q) {
  if (!q || typeof q !== 'object' || q.v !== 1) return fail(1, 'запрос не той формы — команда и программа разных версий?');
  const id = projectFromAuth(q.auth);
  if (!id) return fail(2, 'нет доступа: команду можно вызвать только из терминала Kermach, открытого в этом проекте');
  // kermach roadmap run (t1050) идёт тем же каналом и той же подписью — свой канал повторил бы ключ, подпись и окружение терминала. «Браузер» ему не нужен.
  if (q.cmd === 'roadmap-run') return roadmapRun(q, id);
  // kermach roadmap answer (t1393) — ответ уже в карте, окно отдаёт его во вкладку агента.
  if (q.cmd === 'roadmap-answer') return roadmapAnswer(q, id);
  // kermach roadmap start и wave (t1423) — вкладка главной сессии и волна фазы, тем же каналом.
  if (q.cmd === 'roadmap-start' || q.cmd === 'roadmap-wave') return roadmapOrch(q, id);
  // kermach companion и kermach main (t1486–t1488) — подкоманды плагина «Роадмап», тот же канал и та же сверка доски.
  if (q.cmd === 'roadmap-cli') return roadmapCli(q, id);
  // kermach tab list / close (t1052) — вкладки терминалов окна, тоже без «Браузера».
  if (q.cmd === 'tab-list' || q.cmd === 'tab-close') return termTab(q, id);
  // kermach agent list / open (t1611) — агенты программы и вкладка агента с заданием, без «Браузера» и без «Роадмапа».
  if (q.cmd === 'agent-list' || q.cmd === 'agent-open') return agentCmd(q, id);
  // kermach tab buffer (t1231) — экран вкладки в окне против текста демона.
  if (q.cmd === 'tab-buffer') return termBuffer(q, id);
  // kermach diag cpu (t1431) — профиль процессора главного процесса.
  if (q.cmd === 'diag-cpu') return require('../../main/diag-cpu').cpuProfile(Number(q.sec), DATA_DIR);
  if (!settings.pluginOn('browser')) return fail(3, '«Браузер» выключен: «Настройки» → «Плагины» → «Браузер»');
  const n = busy.get(id) || 0;
  if (n >= LIMIT.busy) return fail(3, `занято: окно проекта уже выполняет ${n} команды kermach browser — повторите через несколько секунд`);
  busy.set(id, n + 1);
  try { return await work(q, id); } finally {
    const left = (busy.get(id) || 1) - 1;
    if (left) busy.set(id, left); else busy.delete(id);
  }
}

/** Одна папка: регистр букв и косые на Windows не различаются. @param {string} a @param {string} b */
const samePath = (a, b) => {
  const n = (/** @type {string} */ s) => { const r = path.resolve(s).replace(/[\\/]+$/, ''); return process.platform === 'win32' ? r.toLowerCase() : r; };
  return n(a) === n(b);
};

/** Папка a — это папка b или лежит внутри неё (t1619). @param {string} a @param {string} b */
const inFolder = (a, b) => {
  const r = path.relative(path.resolve(b), path.resolve(a));
  return !r || (r !== '..' && !r.startsWith(`..${path.sep}`) && !path.isAbsolute(r));
};

/** Папка команды — в проекте терминала или в его копиях (папка «<проект>-копии»). @param {unknown} cwd @param {string} root */
const inProject = (cwd, root) => typeof cwd === 'string' && !!cwd && (inFolder(cwd, root) || inFolder(cwd, `${root}-копии`));

/** Отказ команде из папки вне проекта терминала: задание ушло бы не в тот проект (t1611, t1621). @param {unknown} cwd @param {any} p проект */
const outsideProject = (cwd, p) => ({ ...fail(2, `нет доступа: папка ${clean(cwd).slice(0, 300)} не в проекте этого терминала «${clean(p.name).slice(0, 200)}» (${clean(p.path).slice(0, 300)})`), signed: true });

/**
 * kermach roadmap run tN (t1050): тот же run плагина «Роадмап», что у кнопки «Запустить» (проверки карты, t554, ярус, served, «в работе»).
 * Доска, которую нашла команда от своей папки, должна быть доской проекта подписи: терминал проекта Б не запускает карты проекта А — код 2.
 * Отказ run — код 4 с его текстом.
 * @param {any} q @param {string} id номер проекта
 */
async function roadmapRun(q, id) {
  // t703: пачка одним агентом — refs (номера по порядку) или phase; ref — первый номер или фаза, для журнала.
  const one = q.one === true;
  const refs = one && Array.isArray(q.refs) ? q.refs.filter((/** @type {unknown} */ x) => typeof x === 'string' && /^t\d{1,6}$/.test(x)).slice(0, 50) : [];
  const phase = one && typeof q.phase === 'string' && /^f\d{1,6}$/.test(q.phase) ? q.phase : '';
  const ref = one ? refs[0] || phase : typeof q.ref === 'string' && /^t\d{1,6}$/.test(q.ref) ? q.ref : '';
  if (!ref) return fail(1, one ? 'нужны номера карт или --phase fN' : 'нужен номер карты, например t12');
  const host = hostOf(id);
  const p = host ? /** @type {any} */ (projectOf(host)) : null;
  if (!p) return fail(3, 'окно проекта закрыто — откройте проект в Kermach и повторите');
  if (typeof q.board !== 'string' || !q.board || !p.path || !samePath(q.board, p.path)) {
    /** @type {Ctx} */ (ctx).log(`roadmap run ${ref}: отказ — доска не в проекте терминала (${clean(p.path).slice(0, 300)})`);
    return { ...fail(2, `нет доступа: доска ${clean(q.board).slice(0, 300)} не в проекте этого терминала «${clean(p.name).slice(0, 200)}» (${clean(p.path).slice(0, 300)})`), signed: true };
  }
  // t1060: --bg — скрытая вкладка; без флага run берёт настройку «в фоне» панели.
  // from (t1126) — вкладка-источник: только живая вкладка этого проекта, иначе не передаём — сообщения карты пойдут уведомлением.
  let from = '';
  if (typeof q.from === 'string' && /^[\w.:-]{1,80}$/.test(q.from)) {
    const tl = await Promise.resolve(require('../../main/terminals').projectTabs(id)).catch(() => null);
    if (tl && Array.isArray(tl.tabs) && tl.tabs.some((/** @type {any} */ t) => t && t.sid === q.from)) from = q.from;
    else /** @type {Ctx} */ (ctx).log(`roadmap run ${ref}: вкладка-источник ${q.from} не из проекта — сообщения карты пойдут уведомлением`);
  }
  // t1358: --credits — вкладка на API-кредитах; «Роадмап» сам проверит ключ и агента.
  const opt = { ...(q.bg === true ? { bg: true } : {}), ...(from ? { from } : {}), ...(q.credits === true && !one ? { credits: true } : {}) };
  const bridge = require('../../main/plugin-bridge');
  const r = one ? await bridge.callFor(id, 'roadmap', 'runOne', [refs, phase, opt])
    : await bridge.callFor(id, 'roadmap', 'run', [ref, opt]);
  const str = (/** @type {unknown} */ v) => clean(v).slice(0, 300);
  const skip = (/** @type {any} */ s) => Array.isArray(s) ? s.map((x) => `${x.id} — ${x.why}${x.st ? ` (${x.st})` : ''}`).join(', ') : s;
  if (!r || 'error' in r) return fail(r && r.closed ? 3 : 4, r ? `${String(r.error)}${r.skipped && r.skipped.length ? `; пропущены: ${skip(r.skipped)}` : ''}` : 'нет ответа');
  const l = r.launch || {};
  if (one) {
    return { ok: true, project: clean(p.name).slice(0, 200), ref: str((r.ids || []).join(', ')), sid: str(r.session && r.session.sid), agent: str(l.agent), model: str(l.model), effort: str(l.effort),
      skipped: str(skip(r.skipped)), warn: str(r.warn),hidden: !!r.hidden, log: str(r.log) };
  }
  return { ok: true, project: clean(p.name).slice(0, 200), ref, sid: str(r.session && r.session.sid), agent: str(l.agent), model: str(l.model), effort: str(l.effort),
    skipped: str(r.skipped), warn: str(r.warn), hidden: !!r.hidden, log: str(r.log) };
}

/**
 * kermach roadmap answer tN (t1393): ответ записала сама команда, здесь — доставка во вкладку агента командой answer плагина «Роадмап».
 * Доска — проекта подписи терминала, как у roadmapRun. Ответ — sent и sid или sent: false и why.
 * @param {any} q @param {string} id номер проекта
 */
async function roadmapAnswer(q, id) {
  const ref = typeof q.ref === 'string' && /^t\d{1,6}$/.test(q.ref) ? q.ref : '';
  if (!ref || typeof q.text !== 'string' || typeof q.head !== 'string') return fail(1, 'нужны номер карты, текст и раздел ответа');
  const host = hostOf(id);
  const p = host ? /** @type {any} */ (projectOf(host)) : null;
  if (!p) return fail(3, 'окно проекта закрыто');
  if (typeof q.board !== 'string' || !q.board || !p.path || !samePath(q.board, p.path)) return { ...fail(2, `нет доступа: доска ${clean(q.board).slice(0, 300)} не в проекте этого терминала`), signed: true };
  const r = await require('../../main/plugin-bridge').callFor(id, 'roadmap', 'answer', [ref, q.text.slice(0, 20000), { head: q.head.slice(0, 200), sha1: String(q.sha1 || '').slice(0, 40), from: q.from === 'session' ? 'session' : '' }]);
  if (!r || 'error' in r) return fail(r && r.closed ? 3 : 4, r ? String(r.error) : 'нет ответа');
  const a = r.agent || {};
  // t2021: unsure — демон не ответил на запись в срок, дошёл ли ответ, неизвестно: команда не скажет «агенту не отправлено».
  return { ok: true, sent: !!a.sent, wasAsk: !!a.wasAsk, waiting: !!a.waiting, ...(a.unsure ? { unsure: true } : {}), sid: clean(a.sid || '').slice(0, 80), why: clean(a.why || '').slice(0, 300) };
}

/** Причины пропуска карты волной словами (t1423) — как WHY окна «Роадмапа». */
const WAVE_WHY = { human: 'нужен человек', draft: 'черновик', inbox: 'во «Входящих»', running: 'уже запущена', wave: 'уже в другой волне', phase: 'не в этой фазе', status: 'статус' };
/**
 * kermach roadmap start и wave fN (t1423): start плагина «Роадмап» — вкладка главной сессии (А2, Д8), wave — волна фазы в режиме «все» (Е, 2.1).
 * Доска — проекта подписи терминала, как у roadmapRun. «Уже открыта» у start — не отказ: already и номер вкладки. Отказ плагина — код 4 с его текстом.
 * @param {any} q @param {string} id номер проекта
 */
async function roadmapOrch(q, id) {
  const start = q.cmd === 'roadmap-start';
  const phase = !start && typeof q.phase === 'string' && /^f\d{1,6}$/.test(q.phase) ? q.phase : '';
  if (!start && !phase) return fail(1, 'нужен номер фазы, например f2');
  const what = start ? 'roadmap start' : `roadmap wave ${phase}`;
  const host = hostOf(id);
  const p = host ? /** @type {any} */ (projectOf(host)) : null;
  if (!p) return fail(3, 'окно проекта закрыто — откройте проект в Kermach и повторите');
  if (typeof q.board !== 'string' || !q.board || !p.path || !samePath(q.board, p.path)) {
    /** @type {Ctx} */ (ctx).log(`${what}: отказ — доска не в проекте терминала (${clean(p.path).slice(0, 300)})`);
    return { ...fail(2, `нет доступа: доска ${clean(q.board).slice(0, 300)} не в проекте этого терминала «${clean(p.name).slice(0, 200)}» (${clean(p.path).slice(0, 300)})`), signed: true };
  }
  const bridge = require('../../main/plugin-bridge');
  const str = (/** @type {unknown} */ v) => clean(v).slice(0, 300);
  const skip = (/** @type {any} */ s) => Array.isArray(s) ? s.map((x) => `${x.id} — ${/** @type {any} */ (WAVE_WHY)[x.why] || x.why}${x.st ? ` «${x.st}»` : ''}`).join(', ') : '';
  const project = clean(p.name).slice(0, 200);
  if (start) {
    const r = await bridge.callFor(id, 'roadmap', 'start', ['', { summary: typeof q.summary === 'string' ? q.summary.slice(0, 20000) : '' }]);
    if (r && 'error' in r && typeof r.sid === 'string' && r.sid) return { ok: true, project, already: true, sid: str(r.sid) };
    if (!r || 'error' in r) return fail(r && r.closed ? 3 : 4, r ? String(r.error) : 'нет ответа');
    const l = r.launch || {};
    return { ok: true, project, sid: str(r.session && r.session.sid), title: str(r.session && r.session.ownTitle), agent: str(l.agent), model: str(l.model), effort: str(l.effort) };
  }
  const r = await bridge.callFor(id, 'roadmap', 'wave', [phase, 'all']);
  if (!r || 'error' in r) return fail(r && r.closed ? 3 : 4, r ? `${String(r.error)}${r.skipped && r.skipped.length ? `; пропущены: ${skip(r.skipped)}` : ''}` : 'нет ответа');
  const w = r.wave || {};
  return { ok: true, project, letter: str(w.letter), ids: str((w.items || []).map((/** @type {any} */ it) => it.id).join(', ')), skipped: str(skip(w.skipped)), cut: str((r.cut || []).join(', ')) };
}

/**
 * kermach companion «тема» и kermach main (t1486–t1488): команда cli плагина «Роадмап» с подкомандой sub и аргументами a.
 * Доска — проекта подписи терминала, как у roadmapRun. from — вкладка, откуда позвали: только живая вкладка этого проекта, иначе пусто.
 * Ответ плагина — поля вывода как есть (строки до 2000 знаков); отказ — его код и текст.
 * @param {any} q @param {string} id номер проекта
 */
async function roadmapCli(q, id) {
  const sub = typeof q.sub === 'string' && /^[a-z-]{1,20}$/.test(q.sub) ? q.sub : '';
  if (!sub) return fail(1, 'нужна подкоманда');
  const host = hostOf(id);
  const p = host ? /** @type {any} */ (projectOf(host)) : null;
  if (!p) return fail(3, 'окно проекта закрыто — откройте проект в Kermach и повторите');
  // t1619: сопутствующей сессии доска не нужна — проект берётся из подписи терминала. Найденная чужая доска по-прежнему отказ.
  // Доска выше папки проекта, а команда запущена внутри проекта, — это не чужой проект: у него самого доски нет.
  const companion = sub === 'companion' || sub === 'companion-list' || sub === 'companion-ask';
  // t1621: доски нет и папка вне проекта — терминал ушёл в чужую папку: тот же отказ, что у kermach agent open.
  if (companion && !q.board && p.path && !inProject(q.cwd, p.path)) return outsideProject(q.cwd, p);
  const free = companion && !!p.path
    && (!q.board || (typeof q.board === 'string' && typeof q.cwd === 'string' && !!q.cwd && inFolder(q.cwd, p.path) && inFolder(p.path, q.board) &&!samePath(p.path, q.board)));
  if (!free && (typeof q.board !== 'string' || !q.board || !p.path || !samePath(q.board, p.path))) {
    /** @type {Ctx} */ (ctx).log(`kermach ${sub}: отказ — доска не в проекте терминала (${clean(p.path).slice(0, 300)})`);
    return { ...fail(2, `нет доступа: доска ${clean(q.board).slice(0, 300)} не в проекте этого терминала «${clean(p.name).slice(0, 200)}» (${clean(p.path).slice(0, 300)})`), signed: true };
  }
  let from = '';
  if (typeof q.from === 'string' && /^[\w.:-]{1,80}$/.test(q.from)) {
    const tl = await Promise.resolve(require('../../main/terminals').projectTabs(id)).catch(() => null);
    if (tl && Array.isArray(tl.tabs) && tl.tabs.some((/** @type {any} */ t) => t && t.sid === q.from)) from = q.from;
  }
  /** @type {Record<string, string>} */
  const a = {};
  if (q.a && typeof q.a === 'object') for (const [k, v] of Object.entries(q.a)) if (/^[a-z]{1,20}$/.test(k) && (typeof v === 'string' || typeof v === 'boolean')) a[k] = typeof v === 'string' ? v.slice(0, 20000) : v ? '1' : '';
  const r = await require('../../main/plugin-bridge').callFor(id, 'roadmap', 'cli', [sub, a, from]);
  if (!r || 'error' in r) return fail(r && r.closed ? 3 : r && Number.isInteger(r.code) ? r.code : 4, r ? String(r.error) : 'нет ответа');
  /** Строка ответа без управляющих знаков. @param {unknown} v */
  const str = (v) => clean(v).slice(0, 2000);
  /** @type {Record<string, any>} */
  const out = { ok: true, project: clean(p.name).slice(0, 200) };
  for (const [k, v] of Object.entries(r)) {
    if (!/^[a-zA-Z]{1,20}$/.test(k) || k === 'ok') continue;
    out[k] = Array.isArray(v) ? v.slice(0, 200).map((x) => (x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).map(([kk, vv]) => [kk, str(vv)])) : str(x)))
      : typeof v === 'boolean' || typeof v === 'number' ? v : str(v);
  }
  return out;
}

/**
 * kermach tab list / tab close sid [--force] (t1052): терминалы окна знает его страница (project-page.js, KermachTermTabs и KermachTermClose).
 * Закрытие — как кнопка «Закрыть терминал» без вопроса; живой Claude или Codex — отказ код 4, с force — закрыть.
 * @param {any} q @param {string} id номер проекта
 */
async function termTab(q, id) {
  const host = hostOf(id);
  const p = host ? /** @type {any} */ (projectOf(host)) : null;
  if (!host || !p) return fail(3, 'окно проекта закрыто — откройте проект в Kermach и повторите');
  const project = clean(p.name).slice(0, 200);
  if (q.cmd === 'tab-list') {
    const raw = await within(host.executeJavaScript('typeof window.KermachTermTabs === "function" ? window.KermachTermTabs() : null', false), LIMIT.wait, 'окно не ответило').catch(() => null);
    if (!Array.isArray(raw)) return fail(3, 'окно проекта ещё не готово или не отвечает — повторите через несколько секунд');
    const str = (/** @type {unknown} */ v, n = 300) => clean(v).replace(/\s+/g, ' ').slice(0, n);
    return { ok: true, project, tabs: raw.slice(0, 200).map((t) => ({ sid: str(t && t.sid, 80), kind: str(t && t.kind, 80), title: str(t && t.title), alive: !!(t && t.alive), page: !!(t && t.page), agent: !!(t && t.agent), hidden: !!(t && t.hidden) })) };
  }
  const sid = typeof q.sid === 'string' && /^[\w.:-]{1,80}$/.test(q.sid) ? q.sid : '';
  if (!sid) return fail(1, 'нужен номер вкладки из kermach tab list');
  const r = await within(host.executeJavaScript(`typeof window.KermachTermClose === "function" ? window.KermachTermClose(${JSON.stringify(sid)}, ${q.force === true}) : null`, true), ACT.load, 'окно не закрыло вкладку за 15 с').catch((e) => ({ error: String(e && e.message || e), code: 3 }));
  if (!r || typeof r !== 'object') return fail(3, 'окно проекта ещё не готово или не отвечает — повторите через несколько секунд');
  if (!r.ok) return fail([3, 4].includes(r.code) ? r.code : 4, clean(r.error).slice(0, 500));
  /** @type {Ctx} */ (ctx).log(`tab close ${sid}${q.force === true ? ' --force' : ''}: закрыта`);
  return { ok: true, project, sid, title: clean(r.title).slice(0, 300) };
}

/**
 * kermach agent list и kermach agent open имя «задание» (t1611): проект — из подписи терминала, вкладку открывает ядро.
 * Рабочая папка вне проекта и его копий (папка «<проект>-копии») — отказ: задание ушло бы не в тот проект.
 * @param {any} q @param {string} id номер проекта
 */
async function agentCmd(q, id) {
  const agents = require('../../main/agents');
  const list = await agents.listAsync();
  // t1760: from — вкладка, из которой позвали (KERMACH_TAB_KEY): задание в неё саму не пойдёт. Номер объявляет клиент, он только исключает вкладку из выбора.
  const from = typeof q.from === 'string' && /^[\w.:-]{1,80}$/.test(q.from) ? q.from : '';
  /** @type {Record<string, string>} */
  const opened = q.cmd === 'agent-list' ? await require('../../main/terminals').taskTabsOf(id, from).catch(() => ({})) : {};
  const out = (/** @type {any} */ a) => {
    const tab = opened[agents.kindOfAgent(a)];
    return { id: clean(a.id).slice(0, 80), title: clean(a.title).slice(0, 200), found: !!a.found, enabled: !!a.enabled, prompt: agents.promptFlag(a.id) !== false, ...(tab ? { tab: clean(tab).slice(0, 80) } : {}) };
  };
  if (q.cmd === 'agent-list') return { ok: true, agents: list.map(out) };
  const name = typeof q.name === 'string' ? q.name.trim() : '';
  const text = typeof q.text === 'string' ? q.text : '';
  if (!text.trim()) return fail(1, 'нужно задание: kermach agent open <имя> "задание"; вкладка не открыта');
  if (text.includes('\0')) return fail(1, 'в задании нулевой знак: такой текст агенту не передать; вкладка не открыта');
  const ready = list.filter((a) => a.found && a.enabled).map((a) => a.id).join(', ');
  const a = list.find((x) => x.id === name);
  if (!a) return fail(1, `агента «${clean(name).slice(0, 80)}» нет. Сейчас можно: ${ready}. Весь список — kermach agent list`);
  if (!a.found) return fail(1, `${a.id} не установлен. Сейчас можно: ${ready}`);
  if (!a.enabled) return fail(1, `${a.id} выключен: включите его в «Настройках» → «Агенты». Сейчас можно: ${ready}`);
  const host = hostOf(id);
  const own = host ? /** @type {any} */ (projectOf(host)) : null;
  if (!own) return fail(3, 'окно проекта закрыто — откройте проект в Kermach и повторите');
  const bridge = require('../../main/plugin-bridge');
  const p = bridge.projectNow(own);
  if (!inProject(q.cwd, p.path)) return outsideProject(q.cwd, p);
  const r = await require('../../main/terminals').openAgentTask(p, a.id, text, { cli: true, fresh: q.fresh === true, from });
  if (!r || 'error' in r) return fail(r && 'code' in r && r.code === 5 ? 5 : 4, r ? clean(r.error).slice(0, 1000) : 'нет ответа');
  // kermach tab list спрашивает страницу окна, а она узнаёт о вкладке позже ответа ядра: номер печатаем, когда список его уже видит.
  const inList = `typeof window.KermachTermTabs === "function" && window.KermachTermTabs().some((t) => t && t.sid === ${JSON.stringify(String(r.session.sid))})`;
  let listed = false;
  for (const end = Date.now() + 10000; !listed && Date.now() < end;) {
    listed = await within(/** @type {any} */ (host).executeJavaScript(inList, false), LIMIT.wait, 'окно не ответило').catch(() => false) === true;
    if (!listed) await new Promise((ok) => setTimeout(ok, 200));
  }
  /** @type {Ctx} */ (ctx).log(`kermach agent open ${a.id}: вкладка ${r.session.sid}, задание ${text.length} знаков, ${r.how}`);
  return { ok: true, project: clean(p.name).slice(0, 200), sid: clean(r.session.sid).slice(0, 80), title: clean(r.session.ownTitle || r.session.title).slice(0, 300), agent: a.id, how: clean(r.how).slice(0, 300), ...(r.reused ? { reused: true } : {}), ...(r.seen === false ? { unseen: true } : {}), ...(listed ? {} : { unlisted: true }) };
}

/**
 * kermach tab buffer [sid] (t1231): видимые ряды xterm вкладки в окне (KermachTermBuffer в project-page.js) и read text демона сразу следом.
 * Номера рядов у окна и демона разные: окно при attach берёт снимок, история короче, а демон срезает пустые строки в конце.
 * Поэтому ряды окна прикладываются к хвосту текста демона со сдвигом, при котором совпало больше всего рядов; пробелы в конце не считаются.
 * Отдаются только расходящиеся ряды, с клетками окна (знак, код, ширина) — у демона только текст.
 * @param {any} q @param {string} id номер проекта
 */
async function termBuffer(q, id) {
  const host = hostOf(id);
  if (!host || !projectOf(host)) return fail(3, 'окно проекта закрыто — откройте проект в Kermach и повторите');
  const sid = typeof q.sid === 'string' && /^[\w.:-]{1,80}$/.test(q.sid) ? q.sid : '';
  if (!sid) return fail(1, 'нужен номер вкладки из kermach tab list');
  /** @type {any} */
  const win = await within(host.executeJavaScript(`typeof window.KermachTermBuffer === "function" ? window.KermachTermBuffer(${JSON.stringify(sid)}) : null`, false), LIMIT.wait, 'окно не ответило').catch(() => null);
  if (!win || typeof win !== 'object') return fail(3, 'окно проекта ещё не готово или не отвечает — повторите через несколько секунд');
  if (!win.ok) return fail([3, 4].includes(win.code) ? win.code : 4, clean(win.error).slice(0, 500));
  const d = await require('../../main/terminals').readTab(id, sid, 'text');
  if (!d || 'error' in d) return fail(4, `демон не отдал текст вкладки: ${clean(d && d.error).slice(0, 300)}`);
  const trim = (/** @type {unknown} */ s) => String(s == null ? '' : s).replace(/\s+$/, '');
  const dl = d.text.split('\n');
  const wl = (Array.isArray(win.lines) ? win.lines : []).map((/** @type {any} */ l) => ({ ...l, t: trim(l.text) }));
  const rows = wl.length;
  // Сдвиг: ряд окна y ↔ строка демона off + y. Перебор — от «экран целиком ниже текста демона» до ста строк выше хвоста.
  let best = -1;
  let off = Math.max(0, dl.length - rows);
  for (let o = Math.max(0, dl.length - rows - 100); o <= dl.length; o++) {
    let same = 0;
    for (let y = 0; y < rows; y++) if (wl[y].t === trim(dl[o + y])) same++;
    if (same > best || (same === best && o > off)) { best = same; off = o; }
  }
  const diff = [];
  for (let y = 0; y < rows && diff.length < 200; y++) {
    const dt = trim(dl[off + y]);
    if (wl[y].t === dt) continue;
    // Клетки — только там, где текст расходится, и знаки не ASCII: остальное видно по тексту.
    const cells = (wl[y].cells || []).filter((/** @type {any[]} */ c) => (c[1] || ' ') !== (dt[c[0]] || ' ') || !/^[ -~]?$/.test(c[1]) || c[3] !== 1).slice(0, 300);
    diff.push({ y, win: clean(wl[y].text).slice(0, 2000), daemon: clean(dt).slice(0, 2000), cells: cells.map((c) => [c[0], clean(c[1]), c[2], c[3]]) });
  }
  return { ok: true, sid, kind: clean(win.kind).slice(0, 80), title: clean(win.title).slice(0, 300), state: clean(win.state).slice(0, 40), cols: win.cols, rows: win.rows, type: clean(win.type),
    baseY: win.baseY, viewportY: win.viewportY, length: win.length, cursor: win.cursor, daemonLines: dl.length, offset: off, same: best, diff,
    screen: wl.map((/** @type {any} */ l) => clean(l.text).slice(0, 2000)) };
}

/** Запрос с проверенной подписью → ответ. @param {any} q @param {string} id номер проекта */
async function work(q, id) {
  const c = /** @type {Ctx} */ (ctx);
  const host = hostOf(id);
  const p = host ? projectOf(host) : null;
  const project = p ? clean(p.name).slice(0, 200) : '';
  // Закладки проекта (t881) — без отметки «Агенту»: агенту нужен адрес админки. Окно проекта не нужно: список лежит в главном процессе.
  // Закладка в папке (t1959): имя «Папка / закладка» и поле folder — агент видит, как человек разложил закладки; без папки ответ прежний.
  // Папки списком (t1960) — и пустые: в них агент кладёт закладки по имени.
  const marksOut = () => ({
    marks: marks.list(id).map((m) => {
      const folder = clean(marks.folderName(id, m.folder)).slice(0, 100);
      const title = clean(m.title).slice(0, 300);
      // Прежние адреса (t1974): агент сменил адрес — прежний виден в списке, человек может его вернуть.
      const old = (m.old || []).map((o) => ({ url: clean(o.url).slice(0, 4096), at: clean(o.at).slice(0, 30) }));
      const base = folder ? { title: `${folder} / ${title}`, url: clean(m.url).slice(0, 4096), folder } : { title, url: clean(m.url).slice(0, 4096) };
      return old.length ? { ...base, old } : base;
    }),
    folders: marks.state(id).folders.map((f) => ({ name: clean(f.name).slice(0, 100), count: marks.list(id).filter((m) => m.folder === f.id).length })),
  });
  if (q.cmd === 'marks') return { ok: true, project, ...marksOut() };
  // Агент меняет закладки (t1960, marks.agentChange): добавить, изменить, переложить — по одной перемене. Удалять нельзя: команды нет,
  // kermach.js на delete отвечает отказом. Окно проекта не нужно: открытые окна получат новый список рассылкой из marks.set.
  if (q.cmd === 'marks-add' || q.cmd === 'marks-edit' || q.cmd === 'marks-move') {
    const str = (/** @type {unknown} */ v) => (typeof v === 'string' ? v : undefined);
    const r = marks.agentChange(id, { op: q.cmd.slice(6), target: str(q.target), name: str(q.name), url: str(q.url), folder: str(q.folder), before: str(q.before), root: q.root === true });
    if (!r.ok) return fail(r.code, r.error);
    // В журнал — без адреса: адреса админок в журнале не нужны (marks.js держит их вне папки проекта по той же причине).
    c.log(`браузер: команда kermach — ${q.cmd} в закладках проекта ${id}`);
    return { ok: true, project, say: clean(r.say).slice(0, 2000), ...marksOut() };
  }
  // kermach browser open (t1953) — до списка вкладок: первая вкладка проекта — главный случай. Разрешение — до окна: без него отказ всегда.
  if (q.cmd === 'open') return openTab(q, id, host, project);
  if (!host) return fail(3, 'окно проекта закрыто — откройте проект в Kermach, и вкладки браузера снова будут видны');
  const tabs = await tabsOf(host);
  if (!tabs) return fail(3, 'окно проекта ещё не готово или не отвечает — повторите через несколько секунд');
  // Вкладок нет — код не 0 и у списка тоже: агент по коду видит, что смотреть нечего (бриф t381).
  if (!tabs.length) return fail(3, `во встроенном браузере проекта${project ? ` «${project}»` : ''} нет вкладок — откройте сайт: «+» → «Браузер»`);
  if (q.cmd === 'tabs') return { ok: true, project, tabs };
  if (q.cmd === 'close') return closeTab(q, host, project, tabs);
  const want = q.tab === undefined || q.tab === null ? 0 : Number(q.tab);
  const acts = ACTS.has(q.cmd);
  // shot --full (t1963) прокручивает страницу и прячет шапки — сайт получает события, это действие: вкладку выбираем как для действий,
  // только с «Агенту» (решение главной сессии 16.11). Вернуть --full во все вкладки — эта строка: const agentOnly = acts;
  const agentOnly = acts || (q.cmd === 'shot' && q.full === true);
  /** @type {Tab | undefined} */
  let tab;
  if (agentOnly) {
    // Действие (t382) — только во вкладке, которую пользователь отдал агенту («Агенту» на вкладке). Без --tab — единственная отданная.
    const given = tabs.filter((t) => t.agent);
    if (want) {
      tab = tabs.find((t) => t.n === want);
      if (tab && tab.human) return refuseHuman(q, tab.n);
      if (tab && !tab.agent) return fail(5, `вкладка ${want} не отдана агенту — попросите включить «Агенту» на этой вкладке браузера`);
    } else if (!given.length) return fail(5, 'ни одна вкладка не отдана агенту — попросите включить «Агенту» на вкладке браузера, в которой действовать');
    else if (given.length > 1) return fail(1, `агенту отданы вкладки ${given.map((t) => t.n).join(', ')} — укажите, в какой действовать: --tab N`);
    else tab = given[0];
  } else tab = want ? tabs.find((t) => t.n === want) : tabs.find((t) => t.active && t.guest) || tabs.find((t) => t.guest);
  if (!tab) return fail(1, want ? `нет вкладки ${want}: вкладок ${tabs.length}, список — kermach browser tabs` : 'во всех вкладках браузера пусто — откройте адрес');
  if (tab.human) return refuseHuman(q, tab.n);
  const g = guestIn(host, tab.guest);
  if (!g) return fail(3, `во вкладке ${tab.n} нет страницы — в ней не открыт адрес`);
  // Значок вкладки мигает, пока идёт команда (t1961, window.js KermachBrowserBusy): начало — здесь, конец — после ответа или отказа.
  // Окно выполняет вызовы по порядку, поэтому конец не обгонит начало. Отсчёт гашения окно ведёт от конца: долгое действие значок не гасит.
  const mark = (/** @type {boolean} */ on) => host.executeJavaScript(`typeof window.KermachBrowserBusy === "function" && window.KermachBrowserBusy(${g.id}, ${on})`, false).catch(() => {});
  mark(true);
  try {
    return await inTab(q, c, host, project, tabs, tab, g, acts, p && typeof /** @type {any} */ (p).path === 'string' ? /** @type {any} */ (p).path : '');
  } finally {
    mark(false);
  }
}

/**
 * Команда во вкладке сайта (часть work: вкладка выбрана, гость есть). Отдельно, чтобы конец мигания (t1961) шёл после любого исхода.
 * @param {any} q @param {Ctx} c @param {import('electron').WebContents} host @param {string} project @param {Tab[]} tabs @param {Tab} tab
 * @param {import('electron').WebContents} g @param {boolean} acts @param {string} root папка проекта
 */
async function inTab(q, c, host, project, tabs, tab, g, acts, root) {
  const head = { ok: true, project, tab: { ...tab, url: clean(g.getURL()).slice(0, 4096), title: clean(g.getTitle()).replace(/\s+/g, ' ').slice(0, 300) }, count: tabs.length };
  if (acts) {
    // Отметку спрашиваем у окна заново перед каждым выполнением кода в странице: пользователь мог снять её, пока шла команда.
    const still = async () => {
      const now = await tabsOf(host);
      const t = now && now.find((x) => x.guest === tab.guest);
      return !t || !t.agent ? 'вкладку забрали у агента — «Агенту» на ней выключен; попросите включить снова' : offSite(t, g.getURL());
    };
    const off = offSite(tab, g.getURL());
    if (off) return fail(5, off);
    const r = await act(q, g, still, tab, root).catch((/** @type {any} */ err) => ({ error: `${clean(err.message || err)}`.slice(0, 500), code: Number.isInteger(err.code) ? err.code : 4 }));
    if ('error' in r) return fail(r.code || 4, r.error);
    // Строка рядом с адресом вкладки: пользователь видит, что делает агент.
    host.executeJavaScript(`typeof window.KermachBrowserAct === "function" && window.KermachBrowserAct(${g.id}, ${JSON.stringify(r.say)})`, false).catch(() => {});
    c.log(`браузер: команда kermach — ${q.cmd} во вкладке ${tab.n}`);
    return { ...head, tab: { ...head.tab, url: clean(g.getURL()).slice(0, 4096), title: clean(g.getTitle()).replace(/\s+/g, ' ').slice(0, 300) }, ...r };
  }
  if (q.cmd === 'info') return { ...head, loading: g.isLoading() };
  if (q.cmd === 'console') {
    const box = logs.get(g.id) || { list: [], dropped: 0 };
    return { ...head, list: box.list, dropped: box.dropped };
  }
  if (q.cmd === 'text') {
    const max = Math.min(Math.max(Number(q.max) || LIMIT.text, 100), LIMIT.textMax);
    /** @type {any} */
    let r = null;
    try {
      // Свой изолированный мир: страница не подменит функции, которыми читается текст. DOM общий — читаем то, что видит человек.
      // Режем в странице (t388): в главный процесс приходит не больше max знаков, а не весь текст страницы в 5 МБ.
      r = await within(pageText(g, max), LIMIT.wait, 'страница не ответила за 8 с');
    } catch (err) { return fail(4, `текст страницы не прочитан: ${clean(/** @type {any} */ (err).message || err)}`); }
    const text = clean(r && r.text).slice(0, max);
    // Не обрезано — длина после чистки (иначе команда напишет «обрезано» из-за вычищенных знаков); обрезано — длина в странице.
    const total = Number(r && r.total) > max ? Number(r.total) : text.length;
    return { ...head, text, total, max };
  }
  if (q.cmd === 'shot') {
    // Вкладка сайта обычно не на виду (агент в своём терминале), а скрытую Chromium не рисует: окно на время снимка
    // делает её видимой для Chromium, но прозрачной (window.js, KermachBrowserReveal).
    // Окно считает показы (t387): два снимка одной вкладки — вкладку прячет последний. Каждому reveal(true) — свой reveal(false),
    // даже если окно не ответило в срок: вызовы окно выполняет по порядку, и когда оживёт, счёт сойдётся.
    const reveal = (/** @type {boolean} */ on) => host.executeJavaScript(`typeof window.KermachBrowserReveal === "function" && window.KermachBrowserReveal(${g.id}, ${on})`, false);
    if (q.full === true) {
      // Вся страница по высоте (t1963): отдельная ветка, обычный снимок ниже не меняется.
      // Вкладка с «Агенту» (выбрана в work), но отдана только для своего сайта — на чужом прокручивать нельзя, как у действий.
      const off = offSite(tab, g.getURL());
      if (off) return fail(5, off);
      /** @type {Awaited<ReturnType<typeof fullShot>> | null} */
      let fx = null;
      try {
        await within(reveal(true), LIMIT.wait, 'окно программы не ответило за 8 с');
        await new Promise((r) => setTimeout(r, 300));
        fx = await fullShot(g);
      } catch (err) {
        return fail(4, `снимок всей страницы не сохранён: ${clean(/** @type {any} */ (err).message || err)}`);
      } finally {
        await within(reveal(false), 2000, '').catch(() => false);
      }
      try {
        if (!fx) return fail(4, 'снимок всей страницы не сохранён');
        const size = pngSize(fx.png);
        if (!size || !size.width || !size.height) return fail(4, 'снимок всей страницы пустой — страница ещё не нарисована, повторите через секунду');
        const file = pasteFiles.newFile();
        await fs.promises.writeFile(file, fx.png);
        c.log(`браузер: команда kermach — снимок всей страницы вкладки ${tab.n} ${size.width}×${size.height}${fx.cut ? ` (обрезано: страница ${fx.pageHeight} px)` : ''} → ${file}`);
        pasteFiles.sweep({ log: c.log });
        return { ...head, path: file, width: size.width, height: size.height, full: true, pageHeight: fx.pageHeight, shotHeight: fx.shotHeight, cut: fx.cut, maxPx: FULL.maxPx };
      } catch (err) {
        return fail(4, `снимок всей страницы не сохранён: ${clean(/** @type {any} */ (err).message || err)}`);
      }
    }
    /** @type {Electron.NativeImage} */
    let img;
    try {
      await within(reveal(true), LIMIT.wait, 'окно программы не ответило за 8 с');
      await new Promise((r) => setTimeout(r, 300));
      img = await within(g.capturePage(), LIMIT.wait, 'страница не нарисовалась за 8 с');
    } catch (err) {
      return fail(4, `снимок не сохранён: ${clean(/** @type {any} */ (err).message || err)}`);
    } finally {
      await within(reveal(false), 2000, '').catch(() => false);
    }
    try {
      if (img.isEmpty()) return fail(4, 'снимок пустой — страница ещё не нарисована, повторите через секунду');
      const file = pasteFiles.newFile();
      await fs.promises.writeFile(file, img.toPNG());
      const size = img.getSize();
      c.log(`браузер: команда kermach — снимок вкладки ${tab.n} ${size.width}×${size.height} → ${file}`);
      pasteFiles.sweep({ log: c.log });
      return { ...head, path: file, width: size.width, height: size.height };
    } catch (err) {
      return fail(4, `снимок не сохранён: ${clean(/** @type {any} */ (err).message || err)}`);
    }
  }
  return fail(1, `нет такой команды: ${clean(q.cmd).slice(0, 40)}`);
}

/** Куда смотреть человеку, чтобы включить разрешение (t1953): меню «⋯» на панели любой вкладки браузера. @param {string} what */
const permWhere = (what) => `попросите человека включить: любая вкладка браузера проекта («+» → «Браузер»), меню «⋯» на её панели → «${what}»`;

/**
 * kermach browser open АДРЕС (t1953, вариант А Ростислава 15.11): новая вкладка сайта сразу с «Агенту» и «Все сайты» (t2036, Ростислав 17.11:
 * «открывает ее уже сразу со всеми разрешениями»). Только если человек разрешил это в проекте (perms.js); разрешения команда не меняет.
 * --any принимается от старых подсказок и ничего не меняет. Сайт адреса записывается во вкладку: снимет человек «Все сайты» — агент останется на нём.
 * Вкладка «только для меня» так не открывается: окно ставит human по щелчку человека или новому окну сайта из вкладки «только для меня» (t1975).
 * @param {any} q @param {string} id @param {import('electron').WebContents | null} host @param {string} project
 */
async function openTab(q, id, host, project) {
  const c = /** @type {Ctx} */ (ctx);
  const pm = perms.get(id);
  const deny = (/** @type {string} */ msg) => { c.log(`браузер: команда kermach — open отклонена: ${msg}`); return fail(5, msg); };
  let href = '';
  if (typeof q.url === 'string' && q.url.length <= 4096) {
    try { const u = new URL(q.url); if (u.protocol === 'http:' || u.protocol === 'https:') href = u.href; } catch {}
  }
  if (!href) return fail(1, 'open: нужен адрес http:// или https://, до 4096 знаков');
  if (!pm.open) {
    // t2112: окно проекта показывает человеку вопрос с адресом и кнопкой «Разрешить» (window.js, KermachBrowserAskOpen).
    // Разрешение включает только щелчок человека в окне; отсюда — лишь показ строки, адрес — строкой JSON.
    /** @type {any} */
    let a = null;
    if (host) {
      try {
        a = await within(host.executeJavaScript(`typeof window.KermachBrowserAskOpen === "function" ? window.KermachBrowserAskOpen(${JSON.stringify(href)}) : null`, false), 5000, '');
      } catch {}
    }
    if (a && a.shown) return deny(`агенту нельзя самому открывать вкладки в этом проекте — человеку показан вопрос в окне Kermach («Разрешить» включает «Агент может сам открывать вкладки», как в меню «⋯» вкладки браузера); после его «Разрешить» повторите команду`);
    return deny(`агенту нельзя самому открывать вкладки в этом проекте — ${permWhere('Агент может сам открывать вкладки')}. Или попросите открыть сайт и включить «Агенту» на вкладке`);
  }
  if (!host) return fail(3, 'окно проекта закрыто — откройте проект в Kermach и повторите');
  const before = await tabsOf(host);
  if (!before) return fail(3, 'окно проекта ещё не готово или не отвечает — повторите через несколько секунд');
  if (before.length >= 50) return fail(3, `во вкладках браузера проекта уже ${before.length} вкладок — закройте лишние`);
  /** @type {any} */
  let r = null;
  try {
    r = await within(host.executeJavaScript(`typeof window.KermachBrowserAgentOpen === "function" ? window.KermachBrowserAgentOpen(${JSON.stringify(href)}, true) : null`, false),
      15000, 'окно программы не ответило за 15 с');
  } catch (err) { return fail(4, `вкладка не открыта: ${clean(/** @type {any} */ (err).message || err)}`); }
  if (!r) return fail(3, '«Браузер» в окне проекта ещё не готов — повторите через несколько секунд');
  if (!r.ok) return fail(1, r.error === 'bad-url' ? 'open: нужен адрес http:// или https://, до 4096 знаков' : `open: ${clean(r.error).slice(0, 300)}`);
  const tabs = await tabsOf(host);
  const tab = tabs && Number(r.guest) ? tabs.find((t) => t.guest === Number(r.guest)) : null;
  if (!tab) return fail(4, 'вкладка открыта, но её номер не найден — посмотрите kermach browser tabs');
  c.log(`браузер: команда kermach — open: вкладка ${tab.n} «Агенту»${tab.any ? ', все сайты' : ''}, сайт ${tab.site}`);
  return { ok: true, project, tab: { ...tab, url: tab.url || href }, count: tabs ? tabs.length : 0 };
}

/**
 * kermach browser close [--tab N] (t1954): закрыть вкладку, которую агент открыл сам командой open. Вкладку человека — отказ, код 5.
 * Без --tab — единственная вкладка агента. Разрешение «сам открывает вкладки» не нужно: закрыть своё можно всегда.
 * Окно проверяет отметку ещё раз перед закрытием (window.js, KermachBrowserAgentClose): человек мог забрать вкладку, пока шла команда.
 * @param {any} q @param {import('electron').WebContents} host @param {string} project @param {Tab[]} tabs
 */
async function closeTab(q, host, project, tabs) {
  const c = /** @type {Ctx} */ (ctx);
  const deny = (/** @type {number} */ n, /** @type {string} */ msg) => { c.log(`браузер: команда kermach — close отклонена, вкладка ${n}: ${msg}`); return fail(5, msg); };
  const want = q.tab === undefined || q.tab === null ? 0 : Number(q.tab);
  /** @type {Tab | undefined} */
  let tab;
  if (want) {
    tab = tabs.find((t) => t.n === want);
    if (!tab) return fail(1, `нет вкладки ${want}: вкладок ${tabs.length}, список — kermach browser tabs`);
  } else {
    const mine = tabs.filter((t) => t.byAgent);
    if (!mine.length) return fail(5, 'нет вкладок, которые открыл агент командой kermach browser open — закрыть можно только такие');
    if (mine.length > 1) return fail(1, `агент открыл вкладки ${mine.map((t) => t.n).join(', ')} — укажите, какую закрыть: --tab N`);
    tab = mine[0];
  }
  if (tab.human) return deny(tab.n, `вкладка ${tab.n} открыта «только для меня» — её закрывает только человек`);
  if (!tab.byAgent) return deny(tab.n, `вкладку ${tab.n} открыл не агент или человек забрал её себе — закрыть её может только человек. Агент закрывает только вкладки, которые открыл сам командой kermach browser open`);
  if (!tab.guest) return fail(4, `во вкладке ${tab.n} нет страницы — закрыть не удалось`);
  /** @type {any} */
  let r = null;
  try {
    r = await within(host.executeJavaScript(`typeof window.KermachBrowserAgentClose === "function" ? window.KermachBrowserAgentClose(${tab.guest}) : null`, false),
      LIMIT.wait, 'окно программы не ответило за 8 с');
  } catch (err) { return fail(4, `вкладка не закрыта: ${clean(/** @type {any} */ (err).message || err)}`); }
  if (!r) return fail(3, '«Браузер» в окне проекта ещё не готов — повторите через несколько секунд');
  if (!r.ok && r.error === 'not-agent') return deny(tab.n, `вкладку ${tab.n} человек забрал себе — закрыть её может только он`);
  if (!r.ok) return fail(4, `вкладки ${tab.n} уже нет — посмотрите kermach browser tabs`);
  const url = clean(r.url).slice(0, 4096) || tab.url;
  c.log(`браузер: команда kermach — close: закрыта вкладка ${tab.n}, которую открыл агент`);
  const left = await tabsOf(host);
  return { ok: true, project, tab: { ...tab, url }, count: left ? left.length : tabs.length - 1 };
}

/** Канал команды. Один на процесс; занят — строка в журнал, команда ответит «программа не отвечает». @param {Ctx} c @param {typeof projectOf} of */
function start(c, of) {
  if (ctx) return;
  ctx = c;
  projectOf = of;
  if (process.platform !== 'win32') { try { fs.unlinkSync(SOCK); } catch {} }
  listen(SOCK, onConn);
  // Канал до t1307 (Windows): вкладки, открытые до переименования, помнят его в TERMINALUS_BROWSER_PIPE. Подпись та же — ключ в папке данных.
  if (LEGACY_SOCK) listen(LEGACY_SOCK, onConn);
}

/** Канал до t1307 рядом со старым каналом демона; пусто — его нет (не Windows, свой канал проверки, портативная копия). */
const LEGACY_SOCK = process.platform === 'win32' && LEGACY_PIPE ? `${LEGACY_PIPE}-browser` : '';

/** @param {string} sock @param {(s: net.Socket) => void} onConn */
function listen(sock, onConn) {
  const c = /** @type {Ctx} */ (ctx);
  const server = net.createServer(onConn);
  // Соединений сразу не больше LIMIT.conns: лишние сервер закрывает, команда ответит «нет связи».
  server.maxConnections = LIMIT.conns;
  server.on('error', (err) => c.log(`браузер: канал команды kermach ${sock} не открыт: ${err}`));
  server.listen(sock, () => {
    if (process.platform !== 'win32') { try { fs.chmodSync(sock, 0o600); } catch {} }
    c.log(`браузер: команда kermach слушает ${sock}`);
  });
}

/** Одно соединение команды. @param {net.Socket} sock */
function onConn(sock) {
    const c = /** @type {Ctx} */ (ctx);
    let buf = '';
    let done = false;
    sock.setEncoding('utf8');
    // Простой 60 с: дольше худшего действия (~55 с: окно 8 с + ожидание загрузки 15 с + отметка 8 с + страница 8 с + переход 15,6 с).
    sock.setTimeout(60000, () => sock.destroy());
    // Срок на всю строку запроса (t388): порции по байту простой не продлевают. Команда пишет строку сразу после соединения.
    const slow = setTimeout(() => { if (!done) sock.destroy(); }, LIMIT.reqMs);
    sock.on('close', () => clearTimeout(slow));
    sock.on('error', () => {});
    sock.on('data', (d) => {
      if (done) return;
      buf += d;
      if (buf.length > LIMIT.req) { done = true; sock.end(`${JSON.stringify(fail(1, 'запрос слишком большой'))}\n`); return; }
      const nl = buf.indexOf('\n');
      if (nl < 0) return;
      done = true;
      clearTimeout(slow);
      let q = null;
      try { q = JSON.parse(buf.slice(0, nl)); } catch {}
      handle(q).catch((err) => fail(4, `ошибка программы: ${err}`)).then((r) => {
        if (!r.ok && r.code === 2 && !r.signed) c.log(`браузер: команда kermach — отказ (${q && typeof q.auth === 'string' ? 'подпись не та' : 'без подписи'})`);
        if (!sock.destroyed) sock.end(`${JSON.stringify(r)}\n`);
      });
    });
}

module.exports = { start, watch, markHuman, envFor, hintArgs, hintText, HINT, SOCK, BIN };
