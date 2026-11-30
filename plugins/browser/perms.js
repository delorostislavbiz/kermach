// @ts-check
// Разрешение агенту на проект (t1953, вариант А Ростислава 15.11): «Агент может сам открывать вкладки» (open).
// Один выключатель с t2036 (Ростислав 17.11): вкладка, которую агент открыл сам, сразу с «Агенту» и «Все сайты».
// Второй выключатель «Агенту можно все сайты» (поле any) убран: в старом файле поле any читается и пропускается.
// Выключено по умолчанию: файла нет или он испорчен — выключено. Файл — tabs\<проект>.agent.json в папке данных программы,
// отдельно от .browser.json: тот окно переписывает целиком после каждой перемены вкладок и затёрло бы разрешения.
// Не в .kermach проекта: агент пишет в папку проекта сам и включил бы себе разрешение.
// Меняет только окно проекта (main.js, browser:perms-set, меню «⋯» на панели вкладки). Канал команды kermach (cli.js) только читает.

const fs = require('fs');
const path = require('path');

/**
 * @typedef {{ open: boolean }} Perms
 * @typedef {{ dataDir: string, log: (m: string) => void }} Ctx
 */

/** @type {Ctx | null} */
let ctx = null;
/** Прочитанные файлы: номер проекта → разрешения. @type {Map<string, Perms>} */
const cache = new Map();

/** @param {Ctx} c */
function init(c) { if (!ctx) ctx = c; }

/** @param {string} id */
const fileOf = (id) => path.join(/** @type {Ctx} */ (ctx).dataDir, 'tabs', `${id}.agent.json`);

/** Только true включает: всё другое — выключено. Другие поля (any до t2036) пропускаются. @param {any} raw @returns {Perms} */
const clean = (raw) => ({ open: !!raw && raw.open === true });

/** Разрешение проекта. Файла нет — выключено; испорченный откладывается рядом. @param {string} id @returns {Perms} */
function get(id) {
  const had = cache.get(id);
  if (had) return had;
  const c = /** @type {Ctx} */ (ctx);
  const file = fileOf(id);
  let perms = clean(null);
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!raw || raw.v !== 1) throw new SyntaxError('не тот формат');
    perms = clean(raw);
  } catch (e) {
    if (e instanceof SyntaxError) {
      const aside = `${file}.broken-${Date.now()}`;
      try { fs.renameSync(file, aside); } catch {}
      c.log(`${path.basename(file)} не читается (${e.message}) — отложил в ${aside}, разрешения агенту выключены`);
    } else if (/** @type {any} */ (e).code !== 'ENOENT') c.log(`${file} не прочитан: ${e}`);
  }
  cache.set(id, perms);
  return perms;
}

/** { open? } → разрешение, записанное целиком через временный файл; другие поля пропускаются. @param {string} id @param {any} patch @returns {Perms} */
function set(id, patch) {
  const c = /** @type {Ctx} */ (ctx);
  const was = get(id);
  const p = patch && typeof patch === 'object' ? patch : {};
  const perms = { open: typeof p.open === 'boolean' ? p.open : was.open };
  cache.set(id, perms);
  const file = fileOf(id);
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file + '.tmp', JSON.stringify({ v: 1, ...perms }, null, 2));
    fs.renameSync(file + '.tmp', file);
  } catch (e) { c.log(`разрешения агенту не сохранены в ${file}: ${e}`); }
  if (was.open !== perms.open) c.log(`браузер: разрешения агенту в проекте ${id} — сам открывает вкладки: ${perms.open ? 'да' : 'нет'}`);
  return perms;
}

module.exports = { init, get, set, clean };
