// @ts-check
// The main process's language (t258, the language hooks for the program-translation module t184). In part 2 the file is src\main\i18n.js.
// t('key', 'Russian text', { substitutions }) gives the text in the language from settings (the lang field), or Russian if there is no dictionary or key.
// A dictionary is a JSON file of an enabled plugin: plugin.json, the field "lang": { "uk": { "file": "uk.json", "name": "Ukrainian" } }
// (the short form of t258 is "uk": "uk.json", and then the language name is its code). It is read from disk when a text is shown
// (cached by the file's mtime and size): a new dictionary is visible from the next dialog, without restarting the program.
// With an empty lang the disk is not touched at all: without a language plugin the program works as before t258.
const fs = require('fs');
const path = require('path');

/**
 * Where to take the language and the plugins from. In the program a lazy require (the cycle plugins.js ↔ settings.js), in a probe its own.
 * @typedef {{ lang: () => string, gen?: () => number, plugins: () => { id: string, dir: string, defaultOn: boolean }[], pluginOn: (id: string, def: boolean) => boolean, log: (m: string) => void }} Deps
 */

/** Plural rules by language (t328): a code to Intl.PluralRules. @type {Map<string, Intl.PluralRules>} */
const rules = new Map();
/**
 * The word form for a number in language lang: the Intl category one gives [0], few gives [1], the rest gives [2].
 * Russian and Ukrainian: 1 gives [0], 2-4 gives [1], 5-20 and 0 give [2]; English and German: 1 gives [0], the rest gives [2].
 * An empty lang and a code Intl does not know use the Russian rule. @param {number} n @param {string} [lang]
 */
const form = (n, lang) => {
  const key = lang || 'ru';
  let r = rules.get(key);
  if (!r) {
    let known = false;
    try { known = Intl.PluralRules.supportedLocalesOf(key).length > 0; } catch {}
    r = new Intl.PluralRules(known ? key : 'ru');
    rules.set(key, r);
  }
  const c = r.select(Math.abs(n));
  return c === 'one' ? 0 : c === 'few' ? 1 : 2;
};

/** {name} becomes its value; an unknown name stays as it is. @param {string} s @param {Record<string, any>} [vars] */
const fill = (s, vars) => (vars ? s.replace(/\{(\w+)\}/g, (m, k) => (Object.prototype.hasOwnProperty.call(vars, k) ? String(vars[k]) : m)) : s);

/**
 * Languages from plugin.json: a code to { file, name }. A wrong entry is skipped; the dictionary file is not read here.
 * @param {any} conf the parsed plugin.json @returns {Record<string, { file: string, name: string }>}
 */
function langs(conf) {
  /** @type {Record<string, { file: string, name: string }>} */
  const out = {};
  const l = conf && conf.lang;
  if (!l || typeof l !== 'object' || Array.isArray(l)) return out;
  for (const [code, v] of Object.entries(l)) {
    if (!/^[\w-]{1,16}$/.test(code)) continue;
    if (typeof v === 'string') out[code] = { file: v, name: code };
    else if (v && typeof v === 'object' && typeof v.file === 'string') out[code] = { file: v.file, name: typeof v.name === 'string' && v.name.trim() ? v.name.trim() : code };
  }
  return out;
}

/** How long a found dictionary lives (t2055): after that, plugin.json and stat again. */
const DICT_MS = 2000;

/** @param {Deps} deps */
function make(deps) {
  /** The dictionaries read: a file to { stamp, data }. @type {Map<string, { stamp: string, data: Record<string, any> }>} */
  const cache = new Map();
  /** A file already reported in the journal as unreadable: do not repeat it for every dialog. */
  const told = new Set();

  /** The dictionary file for language lang among the enabled plugins; a plugin from the user's folder comes later and replaces a built-in one. @param {string} lang */
  function fileOf(lang) {
    let found = '';
    for (const p of deps.plugins()) {
      if (!deps.pluginOn(p.id, p.defaultOn)) continue;
      try {
        const conf = JSON.parse(fs.readFileSync(path.join(p.dir, 'plugin.json'), 'utf8'));
        const one = langs(conf)[lang];
        if (!one) continue;
        const rel = one.file;
        const file = path.resolve(p.dir, rel);
        const r = path.relative(p.dir, file);
        if (!r || r.startsWith('..') || path.isAbsolute(r)) continue;
        found = file;
      } catch { /* plugin.json is unreadable: plugins.js has already written that to the journal */ }
    }
    return found;
  }

  /**
   * t2055 (d996): a found dictionary lives for DICT_MS: before, every translation reread plugin.json of all plugins and the dictionary's stat, 6.6 ms.
   * The language is checked on every call: if it changed, the dictionary is looked up at once. Enabling a plugin or fixing a dictionary is seen at once (t2082: the settings write counter and fs.watch on the dictionary's folder); an edit of plugin.json takes effect after DICT_MS.
   * @type {{ lang: string, at: number, d: { lang: string, dict: Record<string, any> } | null } | null}
   */
  let memo = null;
  let memoGen = /** @type {any} */ (undefined);
  /** Dictionary folders under watch (t2082): an event about a dictionary file resets memo, so no stat is needed on every translation. @type {Map<string, any>} */
  const watched = new Map();
  /** @param {string} file */
  function watchFile(file) {
    const dir = path.dirname(file);
    if (watched.has(dir)) return;
    try {
      const w = fs.watch(dir, () => { memo = null; });
      w.on('error', () => { memo = null; try { w.close(); } catch {} watched.delete(dir); });
      if (w.unref) w.unref();
      watched.set(dir, w);
    } catch { watched.set(dir, null); }
  }
  /** The current language's dictionary, or null. @returns {{ lang: string, dict: Record<string, any> } | null} */
  function dict() {
    const lang = deps.lang();
    if (!lang) return null;
    const now = Date.now();
    // t2082: memo is reset at once if settings were written (a plugin switch, the language) or a dictionary file was rewritten:
    // otherwise for 2 s the window showed the old dictionary (t258-lang). The file is watched through fs.watch on its folder (watchFile), so a translation makes no disk access.
    const gen = deps.gen ? deps.gen() : 0;
    if (memo && gen !== memoGen) memo = null;
    if (memo && memo.lang === lang && now - memo.at < DICT_MS) return memo.d;
    memoGen = gen;
    const d = dictRead(lang);
    memo = { lang, at: now, d };
    return d;
  }
  /** @param {string} lang @returns {{ lang: string, dict: Record<string, any> } | null} */
  function dictRead(lang) {
    const file = fileOf(lang);
    if (!file) return null;
    watchFile(file);
    try {
      const st = fs.statSync(file);
      // The mtime and the size: two writes of a file in a row can land in the same millisecond.
      const stamp = `${st.mtimeMs}:${st.size}`;
      const had = cache.get(file);
      if (had && had.stamp === stamp) return { lang, dict: had.data };
      const text = fs.readFileSync(file, 'utf8').replace(/^﻿/, '');
      const raw = JSON.parse(text);
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('не объект');
      /** @type {Record<string, any>} */
      const data = {};
      for (const [k, v] of Object.entries(raw)) {
        if (typeof v === 'string' || (Array.isArray(v) && v.length === 3 && v.every((x) => typeof x === 'string'))) data[k] = v;
      }
      cache.set(file, { stamp, data });
      told.delete(file);
      return { lang, dict: data };
    } catch (e) {
      if (!told.has(file)) { told.add(file); deps.log(`язык: словарь ${file} не прочитан (${e instanceof Error ? e.message : e}), тексты по-русски`); }
      return null;
    }
  }

  /**
   * The text by key. With no dictionary or key, the Russian text from the call.
   * @param {string} key @param {string} ru @param {Record<string, any>} [vars]
   */
  function t(key, ru, vars) {
    const d = dict();
    const v = d ? d.dict[key] : undefined;
    return fill(typeof v === 'string' ? v : ru, vars);
  }

  /**
   * A text with a number: three forms [1, 2-4, 5+], chosen by the language's rule (form). {n} is substituted automatically.
   * @param {string} key @param {number} n @param {[string, string, string]} ru @param {Record<string, any>} [vars]
   */
  function n(key, n, ru, vars) {
    const d = dict();
    const v = d ? d.dict[key] : undefined;
    // Forms from the dictionary follow its language's rule; the Russian ones from the call follow the Russian rule.
    const forms = Array.isArray(v) ? v : ru;
    return fill(forms[form(n, Array.isArray(v) && d ? d.lang : '')], { n, ...vars });
  }

  return { t, n, dict };
}

// At the end of src\main\i18n.js is the program's instance. The data folder and the journal are passed by settings.register(c) with the line init(c):
// main.js does not change. settings and plugins are required inside functions: plugins.js itself requires settings.js (a cycle).
let c = { dataDir: '', log: (m) => {} };
const init = (ctx) => { c = ctx; };
/** settings.js, looked up once (t2082): a require on every translation is a needless module-cache lookup. @type {any} */
let setMod = null;
const prog = make({
  // t2055 (d996): the language without a full copy of settings (get copies all plugin bags on every translation).
  lang: () => require('./settings').langNow(),
  // t2082: the settings write counter: if a plugin was switched off or the language changed, the dictionary is looked up again at once.
  gen: () => (setMod || (setMod = require('./settings'))).genNow(),
  // log is empty: plugins.full itself writes the "plugin skipped" line at plugins:list, and a second time is not needed here.
  plugins: () => (c.dataDir ? require('./plugins').full(require('./plugins').dirsOf(c.dataDir), () => {}) : []),
  pluginOn: (id, def) => require('./settings').pluginOn(id, def),
  log: (m) => c.log(m),
});
module.exports = { ...prog, init, make, form, fill, langs };
