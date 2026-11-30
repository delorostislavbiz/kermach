// @ts-check
// Общий вход на сайты для отмеченных проектов (t1995, вариант 1 Ростислава 18.11): вошёл в одном отмеченном проекте — вход есть во всех отмеченных.
// Хранилище одно, а не копия: сайт видит один вход, смена ключа входа сайтом его не ломает (проба spikes/t1995-cookies, probe-result.txt:14).
// Два общих хранилища, как у проекта: обычное и «только для меня» (t885). Вход из вкладок «только для меня» в обычные вкладки не попадает.
// Отметка — файл tabs\<проект>.shared.json в папке данных программы, как разрешения агенту (perms.js): не в .kermach проекта,
// куда агент пишет сам. Меняет её только окно проекта (main.js, browser:shared-set, меню «⋯» на панели вкладки); у команды kermach browser
// (cli.js) ни чтения, ни записи отметки и куки нет.
// Включили — куки своего хранилища проекта переносятся в общее разово (carry): вход, который уже был в проекте, не пропадает из вида.
// Сайт, который в общем хранилище уже есть, не переносится: иначе два входа смешались бы (probe-result.txt:16-17).
// Выключили — проект снова на своём хранилище; входы, сделанные в общем, в нём не появляются.

const fs = require('fs');
const path = require('path');

/** Номер проекта — 12 знаков sha1 (projects.js, projectId): со словом shared хранилище проекта не совпадёт. */
const SHARED = 'persist:browser-shared';
/** Окно строит хранилище «только для меня» суффиксом -human (window.js, attach): у общего тот же суффикс. */
const SHARED_HUMAN = `${SHARED}-human`;

/**
 * @typedef {{ dataDir: string, log: (m: string) => void }} Ctx
 */

/** @type {Ctx | null} */
let ctx = null;
/** Прочитанные файлы: номер проекта → отмечен. @type {Map<string, boolean>} */
const cache = new Map();

/** @param {Ctx} c */
function init(c) { if (!ctx) ctx = c; }

/** @param {string} id */
const fileOf = (id) => path.join(/** @type {Ctx} */ (ctx).dataDir, 'tabs', `${id}.shared.json`);

/** Проект отмечен. Файла нет или он испорчен — нет; испорченный откладывается рядом. @param {string} id @returns {boolean} */
function on(id) {
  const had = cache.get(id);
  if (had !== undefined) return had;
  const c = /** @type {Ctx} */ (ctx);
  const file = fileOf(id);
  let v = false;
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!raw || raw.v !== 1) throw new SyntaxError('не тот формат');
    v = raw.on === true;
  } catch (e) {
    if (e instanceof SyntaxError) {
      const aside = `${file}.broken-${Date.now()}`;
      try { fs.renameSync(file, aside); } catch {}
      c.log(`${path.basename(file)} не читается (${e.message}) — отложил в ${aside}, общий вход выключен`);
    } else if (/** @type {any} */ (e).code !== 'ENOENT') c.log(`${file} не прочитан: ${e}`);
  }
  cache.set(id, v);
  return v;
}

/** Записать отметку целиком через временный файл. @param {string} id @param {boolean} v @returns {boolean} */
function set(id, v) {
  const c = /** @type {Ctx} */ (ctx);
  const was = on(id);
  cache.set(id, v);
  const file = fileOf(id);
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file + '.tmp', JSON.stringify({ v: 1, on: v }, null, 2));
    fs.renameSync(file + '.tmp', file);
  } catch (e) { c.log(`общий вход не сохранён в ${file}: ${e}`); }
  if (was !== v) c.log(`браузер: общий вход с другими проектами в проекте ${id}: ${v ? 'да' : 'нет'}`);
  return v;
}

/** Обычное хранилище проекта: общее, если проект отмечен. @param {string} id */
const partitionOf = (id) => (on(id) ? SHARED : `persist:browser-${id}`);
/** Хранилище вкладок «только для меня» (t885): общее «только для меня», если проект отмечен. @param {string} id */
const humanPartitionOf = (id) => (on(id) ? SHARED_HUMAN : `persist:browser-${id}-human`);
/** Свои хранилища проекта — откуда переносится вход при включении. @param {string} id */
const ownOf = (id) => ({ part: `persist:browser-${id}`, human: `persist:browser-${id}-human` });

/**
 * Сайт куки для сравнения «есть ли сайт в общем хранилище»: два последних слова домена (accounts.google.com и .google.com — google.com),
 * адрес IP и имя из одного-двух слов — целиком. Для доменов вроде example.co.uk берётся co.uk — такие сайты не переносятся, если в общем
 * уже есть любой сайт на co.uk: лишний пропуск, а не смесь входов.
 * @param {string} domain
 */
function siteOf(domain) {
  const h = String(domain).replace(/^\./, '').toLowerCase();
  const p = h.split('.');
  return p.length <= 2 || /^\d+$/.test(p[p.length - 1]) || h.includes(':') ? h : p.slice(-2).join('.');
}

/**
 * Разово перенести куки из хранилища в хранилище (t1995). Отбор по сайту — своим кодом: cookies.get({ domain }) теряет куки поддоменов
 * «только для хоста» (probe-result.txt:18). Куки только своего хоста ставятся без domain, иначе станут куки всего домена (probe.js:59).
 * @param {import('electron').Session} from @param {import('electron').Session} to
 * @returns {Promise<{ cookies: number, sites: number, skipped: number, failed: number }>}
 */
async function carry(from, to) {
  const list = await from.cookies.get({});
  const have = new Set((await to.cookies.get({})).map((c) => siteOf(c.domain)));
  const sites = new Set();
  const skipped = new Set();
  let cookies = 0, failed = 0;
  for (const c of list) {
    const site = siteOf(c.domain);
    if (have.has(site)) { skipped.add(site); continue; }
    const host = c.domain.replace(/^\./, '');
    /** @type {import('electron').CookiesSetDetails} */
    const d = { url: `${c.secure ? 'https' : 'http'}://${host}${c.path || '/'}`, name: c.name, value: c.value, path: c.path, secure: c.secure, httpOnly: c.httpOnly, sameSite: c.sameSite };
    if (!c.hostOnly) d.domain = c.domain;
    if (!c.session && c.expirationDate) d.expirationDate = c.expirationDate;
    try { await to.cookies.set(d); cookies++; sites.add(site); } catch { failed++; }
  }
  await to.cookies.flushStore();
  return { cookies, sites: sites.size, skipped: skipped.size, failed };
}

module.exports = { init, on, set, partitionOf, humanPartitionOf, ownOf, carry, siteOf, SHARED, SHARED_HUMAN };
