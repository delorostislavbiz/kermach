// @ts-check
// Язык текстов прогона (t1932): сообщение Telegram и причины пропуска пишет прогон из Планировщика — отдельный процесс без main\i18n.js.
// Язык — поле lang файла settings.json папки данных; словарь — plugins\translate\<lang>.json рядом. Нет файла, поля или ключа — русский текст из кода.
const fs = require('fs');
const path = require('path');

const DICT_DIR = path.join(__dirname, '..', 'translate');

/** {имя} → значение; неизвестное имя остаётся как есть. @param {string} s @param {Record<string, any>} [vars] */
const fill = (s, vars) => (vars ? s.replace(/\{(\w+)\}/g, (m, k) => (Object.prototype.hasOwnProperty.call(vars, k) ? String(vars[k]) : m)) : s);

/** Код языка из settings.json папки данных; '' — русский. @param {string} dataDir */
function langOf(dataDir) {
  try {
    const l = JSON.parse(fs.readFileSync(path.join(dataDir, 'settings.json'), 'utf8')).lang;
    return typeof l === 'string' && /^[\w-]{1,16}$/.test(l) ? l : '';
  } catch { return ''; }
}

/**
 * t('ключ', 'русский текст', { подстановки }) на языке папки данных. lang можно дать прямо (проверка).
 * @param {string} dataDir @param {string} [lang]
 * @returns {(key: string, ru: string, vars?: Record<string, any>) => string}
 */
function sayer(dataDir, lang) {
  const l = lang === undefined ? langOf(dataDir) : lang;
  /** @type {Record<string, any>} */
  let dict = {};
  if (l) try {
    const d = JSON.parse(fs.readFileSync(path.join(DICT_DIR, `${l}.json`), 'utf8'));
    // Только объект (t1934, d872): JSON null, число или список — пустой словарь, тексты по-русски, прогон не падает.
    if (d && typeof d === 'object' && !Array.isArray(d)) dict = d;
  } catch {}
  return (key, ru, vars) => fill(Object.prototype.hasOwnProperty.call(dict, key) && typeof dict[key] === 'string' && dict[key] ? dict[key] : ru, vars);
}

module.exports = { langOf, sayer };
