// The main process's language (t258, the language hooks for the program-translation module t184). In part 2 the file is src\main\i18n.js.
// t('key', 'English text', { substitutions }) gives the text in the language from settings (the lang field), or the English text of the call if there is no dictionary or key.
// English is the source language since Migration 05 S3; the Russian texts are plugins/translate/ru.json.
// A dictionary is a JSON file of an enabled plugin: plugin.json, the field "lang": { "uk": { "file": "uk.json", "name": "Ukrainian" } }
// (the short form of t258 is "uk": "uk.json", and then the language name is its code). It is read from disk when a text is shown
// (cached by the file's mtime and size): a new dictionary is visible from the next dialog, without restarting the program.
// Russian (an empty lang, or 'ru') is the program's own language and does not depend on a plugin: its dictionary is
// ru.json of the translate plugin, read directly (Deps.ruFile) once. It is not in plugin.json "lang": the language list of
// the settings and the plugins answer stay as they were. dict(), the answer of settings:dict, is still null for Russian:
// the legacy pages carry their own Russian texts until S10. The new pages carry English ones, so their first read takes
// firstDict(), which is ru.json for Russian (Migration 05 S5, D-037).
import fs from 'fs';
import path from 'path';

/** Where to take the language and the plugins from. In the program a lazy require (the cycle plugins.js ↔ settings.js), in a probe its own. */
export type Deps = {
  lang: () => string;
  gen?: () => number;
  plugins: () => { id: string; dir: string; defaultOn: boolean }[];
  pluginOn: (id: string, def: boolean) => boolean;
  log: (m: string) => void;
  /** The Russian dictionary file (ru.json of the translate plugin). Without it Russian has no dictionary: the call's English text. */
  ruFile?: () => string;
};
/** A dictionary: a key to its text, or to its three forms. */
type Dict = Record<string, any>;

/** Plural rules by language (t328): a code to Intl.PluralRules. @type {Map<string, Intl.PluralRules>} */
const rules = new Map<string, Intl.PluralRules>();
/**
 * The word form for a number in language lang: the Intl category one gives [0], few gives [1], the rest gives [2].
 * Russian and Ukrainian: 1 gives [0], 2-4 gives [1], 5-20 and 0 give [2]; English and German: 1 gives [0], the rest gives [2].
 * An empty lang and a code Intl does not know use the Russian rule. @param {number} n @param {string} [lang]
 */
export const form = (n: number, lang?: string): 0 | 1 | 2 => {
  const key = lang || 'ru';
  let r = rules.get(key);
  if (!r) {
    let known = false;
    try {
      known = Intl.PluralRules.supportedLocalesOf(key).length > 0;
    } catch {
      // not a language tag: the Russian rule
    }
    r = new Intl.PluralRules(known ? key : 'ru');
    rules.set(key, r);
  }
  const c = r.select(Math.abs(n));
  return c === 'one' ? 0 : c === 'few' ? 1 : 2;
};

/** {name} becomes its value; an unknown name stays as it is. @param {string} s @param {Record<string, any>} [vars] */
export const fill = (s: string, vars?: Record<string, any>): string =>
  vars ? s.replace(/\{(\w+)\}/g, (m, k) => (Object.prototype.hasOwnProperty.call(vars, k) ? String(vars[k]) : m)) : s;

/**
 * Languages from plugin.json: a code to { file, name }. A wrong entry is skipped; the dictionary file is not read here.
 * @param {any} conf the parsed plugin.json @returns {Record<string, { file: string, name: string }>}
 */
export function langs(conf: any): Record<string, { file: string; name: string }> {
  const out: Record<string, { file: string; name: string }> = {};
  const l = conf && conf.lang;
  if (!l || typeof l !== 'object' || Array.isArray(l)) return out;
  for (const [code, v] of Object.entries(l)) {
    if (!/^[\w-]{1,16}$/.test(code)) continue;
    if (typeof v === 'string') out[code] = { file: v, name: code };
    else if (v && typeof v === 'object' && typeof (v as any).file === 'string')
      out[code] = {
        file: (v as any).file,
        name: typeof (v as any).name === 'string' && (v as any).name.trim() ? (v as any).name.trim() : code,
      };
  }
  return out;
}

/** How long a found dictionary lives (t2055): after that, plugin.json and stat again. */
const DICT_MS = 2000;

export function make(deps: Deps) {
  /** The dictionaries read: a file to { stamp, data }. @type {Map<string, { stamp: string, data: Record<string, any> }>} */
  const cache = new Map<string, { stamp: string; data: Dict }>();
  /** A file already reported in the journal as unreadable: do not repeat it for every dialog. */
  const told = new Set<string>();

  /** The dictionary file for language lang among the enabled plugins; a plugin from the user's folder comes later and replaces a built-in one. @param {string} lang */
  function fileOf(lang: string): string {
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
      } catch {
        /* plugin.json is unreadable: plugins.js has already written that to the journal */
      }
    }
    return found;
  }

  /**
   * t2055 (d996): a found dictionary lives for DICT_MS: before, every translation reread plugin.json of all plugins and the dictionary's stat, 6.6 ms.
   * The language is checked on every call: if it changed, the dictionary is looked up at once. Enabling a plugin or fixing a dictionary is seen at once (t2082: the settings write counter and fs.watch on the dictionary's folder); an edit of plugin.json takes effect after DICT_MS.
   */
  let memo: { lang: string; at: number; d: { lang: string; dict: Dict } | null } | null = null;
  let memoGen: number | undefined = undefined;
  /** Dictionary folders under watch (t2082): an event about a dictionary file resets memo, so no stat is needed on every translation. @type {Map<string, any>} */
  const watched = new Map<string, fs.FSWatcher | null>();
  function watchFile(file: string): void {
    const dir = path.dirname(file);
    if (watched.has(dir)) return;
    try {
      const w = fs.watch(dir, () => {
        memo = null;
      });
      w.on('error', () => {
        memo = null;
        try {
          w.close();
        } catch {
          // closed already
        }
        watched.delete(dir);
      });
      if (w.unref) w.unref();
      watched.set(dir, w);
    } catch {
      watched.set(dir, null);
    }
  }
  /** The current language's dictionary, or null. @returns {{ lang: string, dict: Record<string, any> } | null} */
  function dict(): { lang: string; dict: Dict } | null {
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
  function dictRead(lang: string): { lang: string; dict: Dict } | null {
    const file = fileOf(lang);
    if (!file) return null;
    watchFile(file);
    return readDict(file, lang);
  }
  /** The dictionary of one file (cached by its mtime and size), or null with one journal line if it cannot be read. */
  function readDict(file: string, lang: string): { lang: string; dict: Dict } | null {
    try {
      const st = fs.statSync(file);
      // The mtime and the size: two writes of a file in a row can land in the same millisecond.
      const stamp = `${st.mtimeMs}:${st.size}`;
      const had = cache.get(file);
      if (had && had.stamp === stamp) return { lang, dict: had.data };
      const text = fs.readFileSync(file, 'utf8').replace(/^﻿/, '');
      const raw = JSON.parse(text);
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('не объект');
      const data: Dict = {};
      for (const [k, v] of Object.entries(raw)) {
        if (typeof v === 'string' || (Array.isArray(v) && v.length === 3 && v.every((x) => typeof x === 'string')))
          data[k] = v;
      }
      cache.set(file, { stamp, data });
      told.delete(file);
      return { lang, dict: data };
    } catch (e) {
      if (!told.has(file)) {
        told.add(file);
        deps.log(`язык: словарь ${file} не прочитан (${e instanceof Error ? e.message : String(e)}), тексты из кода`);
      }
      return null;
    }
  }

  /** Russian is the empty language or 'ru': the program's own language, whatever the plugins are. */
  const isRu = (lang: string): boolean => !lang || lang === 'ru';
  /** ru.json is shipped with the app and does not change while it runs: read once. A failed read is not retried. */
  let ruMemo: { lang: string; dict: Dict } | null | undefined;
  function ruDict(): { lang: string; dict: Dict } | null {
    if (ruMemo !== undefined) return ruMemo;
    let file = '';
    try {
      file = deps.ruFile ? deps.ruFile() : '';
    } catch {
      // no app root (a probe outside the app): no Russian dictionary
    }
    ruMemo = file ? readDict(file, 'ru') : null;
    return ruMemo;
  }
  /**
   * The dictionary t and n read: Russian from ru.json, any other language as dict() gives it. It is also the part `dict`
   * of settings:first (firstDict).
   */
  function dictOf(): { lang: string; dict: Dict } | null {
    return isRu(deps.lang()) ? ruDict() : dict();
  }

  /**
   * The text by key. With no dictionary or key, the English text from the call.
   */
  function t(key: string, en: string, vars?: Record<string, any>): string {
    const d = dictOf();
    const v = d ? d.dict[key] : undefined;
    return fill(typeof v === 'string' ? v : en, vars);
  }

  /**
   * A text with a number: three forms [1, 2-4, 5+], chosen by the language's rule (form). {n} is substituted automatically.
   */
  function n(key: string, n: number, en: [string, string, string], vars?: Record<string, any>): string {
    const d = dictOf();
    const v = d ? d.dict[key] : undefined;
    // Forms from the dictionary follow its language's rule; the English ones from the call follow the English rule.
    const forms: string[] = Array.isArray(v) ? v : en;
    return fill(forms[form(n, Array.isArray(v) && d ? d.lang : 'en')] as string, { n, ...vars });
  }

  return { t, n, dict, firstDict: dictOf };
}

// At the end of src\main\i18n.js is the program's instance. The data folder and the journal are passed by settings.register(c) with the line init(c):
// main.js does not change. settings and plugins are required inside functions: plugins.js itself requires settings.js (a cycle).
let c: { dataDir: string; log: (m: string) => void } = { dataDir: '', log: (_m) => {} };
export const init = (ctx: { dataDir: string; log: (m: string) => void }): void => {
  c = ctx;
};
/** settings.js, looked up once (t2082): a require on every translation is a needless module-cache lookup. */
let setMod: any = null;
const prog = make({
  // t2055 (d996): the language without a full copy of settings (get copies all plugin bags on every translation).
  lang: () => require('./settings').langNow() as string,
  // t2082: the settings write counter: if a plugin was switched off or the language changed, the dictionary is looked up again at once.
  gen: () => (setMod || (setMod = require('./settings'))).genNow() as number,
  // log is empty: plugins.full itself writes the "plugin skipped" line at plugins:list, and a second time is not needed here.
  plugins: () =>
    c.dataDir
      ? (require('./plugins').full(require('./plugins').dirsOf(c.dataDir), () => {}) as ReturnType<Deps['plugins']>)
      : [],
  pluginOn: (id, def) => require('./settings').pluginOn(id, def) as boolean,
  log: (m) => c.log(m),
  // The Russian texts (S3): the app's own file, found from the app root; paths is required here, as settings and plugins are.
  ruFile: () => require('./paths').appPath('plugins', 'translate', 'ru.json') as string,
});
export const { t, n, dict, firstDict } = prog;
