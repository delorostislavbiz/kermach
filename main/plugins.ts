// The project window's plugins. A plugin is a folder with plugin.json and the window code:
//   { "name": "Sample", "window": "window.js" }   - window defaults to window.js.
// "enabled": false means the plugin is off by default (t220): it is turned on by a switch in Settings; if there is no entry in the settings, this flag is used.
// "apiVersion": 1 is the plugin interface it is written for (docs/plugins-api.md, contract/plugin.ts); missing means 1. Any other value: the plugin is skipped with a journal line.
// "lang": { "uk": { "file": "uk.json", "name": "Ukrainian" } } is the plugin's languages (t184, main\i18n.js): the settings window builds the "Program language" list from them.
// Where to look: plugins\ next to the program code (resources\app\plugins) and %APPDATA%\Kermach\plugins.
// A user plugin (%APPDATA%\Kermach\plugins, t855) is off until the person turns it on in Settings; "enabled" in its plugin.json is not read.
// Its window code runs in a Web Worker without the bridge (renderer\plugin-worker.js, t1289), and the main part only with a separate checkbox (t1384, below).
// Until the person turns it on, the code runs neither in the window nor in the main process.
// A folder name equal to a bundled plugin's is skipped for a user plugin with a journal line: it does not replace the bundled one (t855).
// The folders are read on every window opening: if a plugin was added or removed, a new window already sees it.
// The code of a bundled plugin is attached by the window page with a <script> tag (renderer/next/src/plugins/loader.ts). It runs in the page itself,
// with the same window.kermach bridge as the page: it can write to any terminal of the project. For the program's own plugins this is by design.
// "main": "main.js" is a part of its own in the main process (t256, main\plugin-bridge.js): it is attached at the first plugin.call
// and only for an enabled plugin. This is a require in the main process: the main part has all of Node (child_process, fs), and the bridge checks do not limit it (t855).
// So for a user plugin (%APPDATA%\Kermach\plugins) it is loaded only with the "main part" checkbox in Settings (settings.pluginMain, t1384).
import * as sender from './sender.ts';
import * as settings from './settings.ts';
import fs from 'node:fs';
import path from 'node:path';
import { TARGETS } from './paths.ts';
import * as appScheme from './app-scheme.ts';
import { langs } from './i18n.ts';
/**
 * The folder of the plugin "Themes", which went with its schemes (D-090). A person may have one of their own, with schemes: it stays on
 * the disk and is not read. Nor is it a plugin: the switch that turned the schemes on would run its code.
 */
const GONE = 'themes';
/** The plugin folder name, which is the switch key in settings.js and ID_RE in plugin-bridge.js. */
const PLUGIN_ID = /^[\w.-]{1,64}$/;

/**
 * id is the folder name, url is the address of the window code under the program's own scheme (kermach-app://app/plugins/… or /own/…, main\app-scheme.js, t1404), defaultOn means on while the settings have no entry (plugin.json, "enabled": false gives no;
 * for a user plugin it is always no). own is a user plugin (t855): the settings window writes under the switch that it has the program's rights.
 * hasMain means a user plugin has a main part: the settings window puts a "main part" checkbox under it (t1384); bundled plugins have no such field.
 * langs is the plugin's languages: code to the language's name in itself; there is no field if there are no languages. The dictionary paths are not given to the window.
 */
export type Plugin = {
  id: string;
  name: string;
  url: string;
  defaultOn: boolean;
  own?: boolean;
  hasMain?: boolean;
  langs?: Record<string, string>;
};
/**
 * dir is the plugin folder, main is the full path to the main part or '' (no main field), langs is the languages with dictionary files; they are not given to the window.
 */
export type PluginFull = Omit<Plugin, 'langs'> & {
  dir: string;
  main: string;
  langs: Record<string, { file: string; name: string }>;
};

/** The file rel inside the folder dir; outside the folder it is an error. */
function inside(dir: string, rel: string, what: string): string {
  const file = path.resolve(dir, rel);
  const r = path.relative(dir, file);
  if (!r || r.startsWith('..') || path.isAbsolute(r)) throw new Error(`${what} вне папки плагина: ${rel}`);
  if (!fs.existsSync(file)) throw new Error(`нет файла ${rel}`);
  return file;
}

/**
 * The plugins from the folders dirs in order: the first is the program's, the following are the user's (t855: off by default, a bundled name is skipped).
 */
export function list(dirs: string[], log: (m: string) => void): Plugin[] {
  return full(dirs, log).map(({ id, name, url, defaultOn, own, main, langs: l }) => {
    const names = Object.fromEntries(Object.entries(l).map(([code, v]) => [code, v.name]));
    const pl = own
      ? { id, name, url, defaultOn, own, ...(main ? { hasMain: true } : {}) }
      : { id, name, url, defaultOn };
    return Object.keys(names).length ? { ...pl, langs: names } : pl;
  });
}

/**
 * The same as list, with the folder and the main part of each plugin.
 */
export function full(dirs: string[], log: (m: string) => void): PluginFull[] {
  const found = new Map<string, PluginFull>();
  /** The folder names under the program (the first folder), with or without plugin.json: a user plugin with such a name is skipped (t855). */
  const core = new Set<string>();
  for (const [i, root] of dirs.entries()) {
    const own = i > 0;
    let items: fs.Dirent[];
    // A missing plugins folder is normal and is not written to the journal.
    try {
      items = fs.readdirSync(root, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const it of items) {
      if (!it.isDirectory() || it.name === GONE) continue;
      const dir = path.join(root, it.name);
      // The name is reserved for the program by the folder, not by plugin.json: the page attaches the Browser (plugins\browser) itself and it has no plugin.json,
      // while the plugins.browser switch is shared, so a user's own browser would be turned on by the bundled one's switch.
      if (!own) core.add(it.name);
      else if (core.has(it.name)) {
        log(`плагин ${it.name} из ${dir} пропущен: так зовут плагин при программе, его он не заменяет`);
        continue;
      }
      // The folder name is the switch key and the bridge name: settings.js cleanFlags and plugin-bridge.js ID_RE accept only [\w.-]{1,64} (t1140).
      // With Cyrillic letters or a space the switch would silently not be saved, and the plugin would be visible but could not be turned on.
      if (!PLUGIN_ID.test(it.name)) {
        log(`плагин ${it.name} пропущен: имя папки — только латиница, цифры, _ . - и до 64 знаков (${dir})`);
        continue;
      }
      const conf = path.join(dir, 'plugin.json');
      if (!fs.existsSync(conf)) continue;
      try {
        const j = JSON.parse(fs.readFileSync(conf, 'utf8'));
        if (!j || typeof j.name !== 'string' || !j.name.trim()) throw new Error('нет поля name');
        // The plugin interface the plugin is written for (docs/main-design.md §8.5, D-026): missing or the number 1 is v1, today's interface.
        // Anything else ("1" as a string, null, 2) is a plugin for an interface this app does not have: skipped with its line, like the other faults of plugin.json.
        if (j.apiVersion !== undefined && j.apiVersion !== 1)
          throw new Error(
            `apiVersion ${String(JSON.stringify(j.apiVersion)).slice(0, 40)} не поддерживается (нужна 1)`,
          );
        const rel = j.window === undefined ? 'window.js' : j.window;
        if (typeof rel !== 'string') throw new Error('поле window — не строка');
        const file = inside(dir, rel, 'код окна');
        if (j.main !== undefined && typeof j.main !== 'string') throw new Error('поле main — не строка');
        const main = j.main ? inside(dir, j.main, 'главная часть') : '';
        found.set(it.name, {
          id: it.name,
          name: j.name.trim(),
          url: appScheme.pluginUrl(it.name, path.relative(dir, file), own),
          defaultOn: own ? false : j.enabled !== false,
          ...(own ? { own } : {}),
          dir,
          main,
          langs: langs(j),
        });
      } catch (e) {
        log(`плагин ${it.name} пропущен: ${e instanceof Error ? e.message : e} (${conf})`);
      }
    }
  }
  return [...found.values()];
}

/** The plugin folders: the program's and the user's. */
export const dirsOf = (dataDir: string): string[] => [TARGETS.plugins, path.join(dataDir, 'plugins')];

/** The handler for the window, once per process. */
export function register(c: { dataDir: string; log: (m: string) => void }): void {
  // plugins:list (group plugins, contract/ipc/plugins.ts) goes through main's IPC adapter (Migration 04 S6); required here,
  // since the unit tests load plugins.js from its source.
  (require('./ipc/adapter') as typeof import('./ipc/adapter.ts')).part('plugins')('plugins:list', (e) => {
    if (!sender.allowed(e, 'plugins:list')) return sender.refused();
    // The list of all plugins with the enabled flag (t182): the window attaches the enabled ones and turns them on and off on the fly by settings:changed.
    const all = list(dirsOf(c.dataDir), c.log).map((p) => ({ ...p, enabled: settings.pluginOn(p.id, p.defaultOn) }));
    if (all.length) c.log(`плагины: ${all.map((p) => p.id + (p.enabled ? '' : ' (выключен)')).join(', ')}`);
    return all;
  });
}
