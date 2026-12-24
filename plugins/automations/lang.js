// @ts-check
// Language of the run's texts (t1932): the Telegram message and the skip reasons are written by a run started from the Task Scheduler, a separate process without main\i18n.js.
// The language is the lang field of settings.json in the data folder; the dictionary is plugins\translate\<lang>.json next to it. No file or key: the English text from the code.
// An empty lang is Russian (the program's own language): its dictionary is ru.json, read like any other (Migration 05 S3; English is the source of the code).
const fs = require('fs');
const path = require('path');

const DICT_DIR = path.join(__dirname, '..', 'translate');

/** {name} becomes its value; an unknown name stays as it is. @param {string} s @param {Record<string, any>} [vars] */
const fill = (s, vars) => (vars ? s.replace(/\{(\w+)\}/g, (m, k) => (Object.prototype.hasOwnProperty.call(vars, k) ? String(vars[k]) : m)) : s);

/** Language code from settings.json in the data folder; '' means Russian. @param {string} dataDir */
function langOf(dataDir) {
  try {
    // A person may save the file with a byte order mark: it is skipped, as main/settings.ts does (D-067).
    const l = JSON.parse(fs.readFileSync(path.join(dataDir, 'settings.json'), 'utf8').replace(/^\uFEFF/, '')).lang;
    return typeof l === 'string' && /^[\w-]{1,16}$/.test(l) ? l : '';
  } catch { return ''; }
}

/**
 * t('key', 'English text', { substitutions }) in the language of the data folder. lang can be passed directly (checks); '' is Russian.
 * @param {string} dataDir @param {string} [lang]
 * @returns {(key: string, en: string, vars?: Record<string, any>) => string}
 */
function sayer(dataDir, lang) {
  const l = (lang === undefined ? langOf(dataDir) : lang) || 'ru';
  /** @type {Record<string, any>} */
  let dict = {};
  if (l) try {
    const d = JSON.parse(fs.readFileSync(path.join(DICT_DIR, `${l}.json`), 'utf8'));
    // Only an object (t1934, d872): JSON null, a number or a list gives an empty dictionary, texts stay Russian, the run does not crash.
    if (d && typeof d === 'object' && !Array.isArray(d)) dict = d;
  } catch {}
  return (key, ru, vars) => fill(Object.prototype.hasOwnProperty.call(dict, key) && typeof dict[key] === 'string' && dict[key] ? dict[key] : ru, vars);
}

module.exports = { langOf, sayer };
