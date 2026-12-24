// The program settings (t181): the window font (page zoom), the terminal font, the signal sound, the Markdown viewer font shift (t242). Shared by all windows.
// They live in settings.json of the data folder. If the file is missing or corrupted, the defaults are used, one line goes to main.log, and the program works.
// Every change is written to disk at once, sent to all windows (settings:changed) and applied to the windows' zoom.
// The page zoom is the window's setZoomFactor; the page divides the terminal font by the zoom, so the visible letter size does not change.
import fs from 'fs';
import path from 'path';
import * as pagesSetting from './pages.ts';
import * as sender from './sender.ts';
import * as uiThemes from './ui-themes.ts';
import type { Prefs as WindowPrefs } from './window-prefs.ts';

/** A page of a program window as the settings use it (Electron's WebContents). */
export interface Page {
  isDestroyed(): boolean;
  getType(): string;
  getURL(): string;
  setZoomFactor(factor: number): void;
  on(event: 'dom-ready', fn: () => void): unknown;
}
/** A program window as the theme dresses it, macOS (Electron's BrowserWindow). */
export interface Dressable {
  isDestroyed(): boolean;
  setVibrancy(type: 'sidebar' | null): void;
  setBackgroundColor(colour: string): void;
}
/** The folder picker's question (dialog.showOpenDialog). */
export interface FolderAsk {
  title: string;
  defaultPath: string | undefined;
  properties: readonly ('openDirectory' | 'createDirectory')[];
}
/**
 * What the settings take from Electron (Migration 04 part B, item 14): the system language, the pages and windows, the
 * system look and accent, and the folder picker. The live one is adapters/electron/settings.ts; a probe gives a fake.
 */
export interface SettingsHost {
  /** app.getLocale(): empty before ready. */
  getLocale(): string;
  /** app.getPreferredSystemLanguages(). */
  preferredLanguages(): string[];
  /** app.whenReady(). */
  whenReady(): Promise<unknown>;
  /** Run fn for each new page (app 'web-contents-created'). */
  onPageCreated(fn: (w: Page) => void): void;
  /** Every page of the program (webContents.getAllWebContents). */
  allPages(): Page[];
  /** Every program window (BrowserWindow.getAllWindows). */
  windows(): Dressable[];
  /** nativeTheme.shouldUseDarkColors. */
  systemDark(): boolean;
  /** nativeTheme.themeSource. */
  themeSource(): string;
  /** Set nativeTheme.themeSource. */
  setThemeSource(source: 'system' | 'light' | 'dark'): void;
  /** Run fn when the system look changes (nativeTheme 'updated'). */
  onSystemLook(fn: () => void): void;
  /** systemPreferences.getAccentColor(), macOS. */
  accentColor(): string;
  /** Run fn when the macOS accent changes (systemPreferences 'accent-color-changed'). */
  onAccent(fn: () => void): void;
  /** The system folder picker over the sender's window, or on its own when the sender has none. */
  pickFolder(from: Page, ask: FolderAsk): Promise<{ canceled: boolean; filePaths: string[] }>;
}
/** The live host, loaded at the first use, after the module (the probes that only read settings.json never load it). */
let live: SettingsHost | null = null;
const host = (): SettingsHost =>
  (live ??= (require('./adapters/electron/settings') as typeof import('./adapters/electron/settings.ts')).host);

/** The window font steps, %. */
const ZOOMS = [90, 100, 110, 125];
const TERM_MIN = 10;
const TERM_MAX = 28;
/** The Markdown viewer font shift from the "Terminal font", px: the A-/A+ buttons (t242). The window keeps the visible size within TERM_MIN…TERM_MAX. */
const MD_SHIFT = TERM_MAX - TERM_MIN;
/** The Claude tab sleep threshold (t1751, t1771), minutes: 0 means never put to sleep, and no more than a day. A fraction is for probes. */
const SLEEP_MAX = 1440;
const DEFAULTS = {
  uiZoom: 100,
  termFont: 17,
  mdShift: 0,
  sound: true,
  notify: true,
  copySelect: true,
  sleepMin: 60,
  theme: '',
  ui: uiThemes.DEFAULT_UI,
  appearance: 'system',
  lang: '',
  projectsBase: '',
  inboxDir: '',
  plugins: {},
  pluginMain: {},
  agents: {},
  pluginSettings: {},
  layoutPresets: [],
};
/** The limit of one plugin's settings bag in JSON, characters (t256): above it the write is rejected and the previous one stays. */
const BAG_MAX = 64 * 1024;
/**
 * The volatile keys of plugin bags (t1870): the working state, not the person's choice. The Roadmap plugin changes them on every card event
 * (a launch, "done", a reviewer, a status round, d829), while a write of settings.json means the whole file (95 KB for Rostislav),
 * a broadcast to all windows, the subscribers and a "settings:" line in main.log. They live in a file of their own in the plugin's data folder:
 * plugins-data\<plugin>\run-state.json { v: 1, <key>: … }. The plugin sees them in its bag as before (get/set), and they do not go to the windows.
 */
const VOLATILE: Record<string, string[]> = {
  roadmap: ['runs', 'past', 'solo', 'review', 'phaseReview', 'gradeCost', 'stalls'],
};
const VOL_FILE = 'run-state.json';
/**
 * The limit of one plugin's volatile keys, characters in JSON. It is separate from BAG_MAX: on 16.11 the Roadmap plugin's bag grew to 65527 characters of 65536,
 * and every write that enlarged it was silently dropped: the reviewer's mark was not saved, the board reconciliation went round in a circle without pauses,
 * and the main thread was 90 % busy (typing in a terminal lagged).
 */
const VOL_MAX = 2 * 1024 * 1024;
/** When a bag write refusal was last written to the journal: no more than once a minute per plugin. */
const bagTold: Record<string, number> = {};
/** The last written text of a plugin's file: if it is the same, we do not write. */
const volSaved: Record<string, string> = {};
/** The volatile keys file of the plugin id. */
const volFile = (id: string) => path.join(dataDir(), 'plugins-data', id, VOL_FILE);
/** The volatile keys of a plugin's bag: only what is there. */
const volOf = (id: string, bag: any) => {
  const o: Record<string, any> = {};
  if (bag && typeof bag === 'object') for (const k of VOLATILE[id] || []) if (bag[k] !== undefined) o[k] = bag[k];
  return o;
};
/** Bags without volatile keys, for settings.json, windows and comparison. */
const stripVol = (bags: Record<string, any>) => {
  const out: Record<string, any> = { ...bags };
  for (const id of Object.keys(VOLATILE)) {
    if (!out[id] || typeof out[id] !== 'object') continue;
    const b = { ...out[id] };
    for (const k of VOLATILE[id] as string[]) delete b[k];
    out[id] = b;
  }
  return out;
};
/** Settings without volatile keys: settings.json and the windows (settings:changed, IPC answers). */
const plain = (s: Settings) => ({ ...s, pluginSettings: stripVol(s.pluginSettings) });
/**
 * Write the volatile-key files that changed: atomically, with a temporary file and a rename. We create the plugin's folder ourselves.
 * If a file was not written, a journal line and false: then we do not clean settings.json, otherwise the records would vanish.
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
    } catch (e) {
      ok = false;
      try {
        fs.unlinkSync(f + '.tmp');
      } catch {
        // nothing to do, as before
      }
      log(`настройки: ${f} не записан: ${String(e)}`);
    }
  }
  return ok;
}

/** The project window's layout presets (t397): no more than PRESETS_MAX, and a name up to 60 characters. */
const PRESETS_MAX = 20;
const LAYOUTS = ['cols2', 'cols3', 'one2', 'grid4'];
/** The preset part kinds: terminals and page tabs (the browser and plugins, project-page.js kindOf). If a kind is not in the list, the preset part is saved empty (t1103). */
const PART_KINDS = ['', 'claude', 'codex', 'terminal', 'browser', 'markdown', 'roadmap', 'history', 'prompts'];
/** A preset part's kind: from the list, or a system agent 'agent:<id>' (t183, t398). */
const partKind = (k: any) =>
  PART_KINDS.includes(k) || (typeof k === 'string' && /^agent:[\w.-]{1,40}$/.test(k)) ? k : '';

/**
 * plugins are the plugin switches by folder name (t182): false means off; no entry means on.
 * pluginMain is the "main part" checkbox of a user plugin (the user's folder, t1384): true means its main.js is loaded into the main process; no entry means no.
 * agents are the switches of system agents by id (t183, main\agents.js): true means on; no entry means off.
 * pluginSettings are the plugins' own settings by folder name (t256): an object the plugin stores as it likes; the program does not parse it.
 * theme is the id of a Themes plugin scheme (t257): a string not checked against the list. Empty, termius-dark, or a scheme that does not exist means no scheme, and Termius Dark in the layout's colours (t723).
 * ui is the interface theme (main\ui-themes.js, t506, t651): kermach is the layout's Light and Dark; termius is Termius Dark, the default, with the Themes plugin's schemes;
 * the old look (before t651) is read as termius, the default theme; studio and deck are Nahorniak's themes; glass (macOS only) is absent from Settings, but a saved one works.
 * appearance is the light or dark look: system (as in the system), light, dark. For Termius Dark the scheme sets the look, and without a scheme it is dark.
 * All the fields are chosen by one Theme list in Settings (t723, renderer\dialogs.js): an item writes ui, appearance, theme and plugins.themes together;
 * plugins.themes is the "scheme enabled" flag, and the Themes plugin has no switch of its own.
 * sleepMin is the sleep threshold of a Claude tab in "done" (t1771), minutes; 0 means never put to sleep. The main process sends it to the daemon with a sleep request (terminals.js).
 * lang is the label language (t258): '' means Russian; otherwise a key from the "lang" field of an enabled plugin's plugin.json (main\i18n.js).
 * layoutPresets are the project window's layout presets (t397), shared by all projects: { name, kind, fr, parts, files: { open, width } };
 * parts is the tab kind in each part ('' means the part is empty), and files is the Files panel (whether open, the width in px).
 */
type Settings = {
  uiZoom: number;
  termFont: number;
  mdShift: number;
  sound: boolean;
  notify: boolean;
  copySelect: boolean;
  sleepMin: number;
  theme: string;
  ui: string;
  appearance: string;
  lang: string;
  projectsBase: string;
  inboxDir: string;
  plugins: Record<string, boolean>;
  pluginMain: Record<string, boolean>;
  agents: Record<string, boolean>;
  pluginSettings: Record<string, Record<string, any>>;
  layoutPresets: any[];
  /**
   * Which page each window loads (Migration 05, main/pages.ts): absent by default, so a fresh settings.json and the
   * answers of settings:get stay as they were. Read from the file only: settings:set drops it from a patch (set).
   */
  pages?: Partial<Record<pagesSetting.PageWindow, pagesSetting.PageKind>>;
};

let cur: Settings = { ...DEFAULTS, plugins: {}, pluginMain: {}, agents: {}, pluginSettings: {}, layoutPresets: [] };
let file = '';
/** The main process's subscribers to a settings change (t256, main\plugin-bridge.js: when a plugin is turned off, its main part stops). */
const listeners: ((s: Settings) => void)[] = [];
/** How many times the settings were written or loaded (t2082, genNow). */
let gen = 0;
/** The data folder: the user's plugins\ is in it (as in main\plugins.js dirsOf). */
const dataDir = () => path.dirname(file);
let log: (m: string) => void = () => {};

/** The plugin and agent switches: only boolean values, and the name is the folder name or the agent id. */
function cleanFlags(raw: any, base: Record<string, boolean>) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ...base };
  const out: Record<string, boolean> = {};
  for (const [k, v] of Object.entries(raw)) if (/^[\w.-]{1,64}$/.test(k) && typeof v === 'boolean') out[k] = v;
  return out;
}

/**
 * The plugin settings bags: the name is the folder name, and the value is an object of no more than BAG_MAX characters in JSON; a non-object (null) means no bag.
 * refused (t1989) receives the refusal reason by plugin name: set gives it to the plugin (refusalOf), otherwise the plugin does not know that nothing was written.
 */
function cleanBags(raw: any, base: Record<string, any>, refused?: Record<string, string>) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ...base };
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (!/^[\w.-]{1,64}$/.test(k)) continue;
    // null deletes the bag, as before.
    if (v === null || v === undefined) continue;
    let text = '';
    let reason: string = '';
    // t2059 (d981): a non-object, an array, a cycle or a BigInt used to go to continue, and the previous bag was erased silently. Now it is a refusal: the previous bag stays, and there is a reason.
    if (typeof v !== 'object' || Array.isArray(v)) reason = `не объект (${Array.isArray(v) ? 'массив' : typeof v})`;
    else
      try {
        text = JSON.stringify(v);
      } catch (e) {
        reason = `не записывается в JSON (${String(e instanceof Error ? e.message : e)
          .replace(/\s+/g, ' ')
          .slice(0, 200)})`;
      }
    if (!reason) {
      // The volatile keys (run-state.json) are counted separately: only the person's choice counts toward BAG_MAX.
      const vol = VOLATILE[k] ? JSON.stringify(volOf(k, v)).length : 0;
      const own = VOLATILE[k] ? JSON.stringify(stripVol({ [k]: v })[k]).length : text.length;
      // t2059 (d943): the state is already larger than VOL_MAX (that is how the file lay before launch), and a write that does not enlarge it passes.
      // Otherwise even deleting writes (prune, one at a time) were rejected, and the state never went below the limit. The comparison is only in this branch.
      const shrink = own <= BAG_MAX && vol > VOL_MAX && base[k] && vol <= JSON.stringify(volOf(k, base[k])).length;
      if ((own <= BAG_MAX && vol <= VOL_MAX) || shrink) {
        out[k] = JSON.parse(text);
        continue;
      }
      reason =
        own > BAG_MAX ? `настройки ${own} знаков, предел ${BAG_MAX}` : `состояние ${vol} знаков, предел ${VOL_MAX}`;
    }
    if (base[k]) out[k] = base[k];
    // A refusal is made aloud: the plugin thinks it wrote, and a silent refusal sends it round in a circle.
    if (refused) refused[k] = reason;
    const now = Date.now();
    if (!(now - (bagTold[k] || 0) < 60000)) {
      bagTold[k] = now;
      log(`настройки: запись плагина ${k} отклонена — ${reason}; осталось прежнее`);
    }
  }
  return out;
}

/** The layout presets (t397): an invalid preset is skipped, and a non-array leaves the previous ones. */
function cleanPresets(raw: any, base: any[]) {
  if (!Array.isArray(raw)) return base.map((x) => ({ ...x }));
  const out = [];
  for (const x of raw.slice(0, PRESETS_MAX)) {
    if (
      !x ||
      typeof x !== 'object' ||
      typeof x.name !== 'string' ||
      !x.name.trim() ||
      x.name.length > 60 ||
      !LAYOUTS.includes(x.kind)
    )
      continue;
    const fr = Array.isArray(x.fr)
      ? x.fr.filter((v: any) => typeof v === 'number' && v >= 0.15 && v <= 0.85).slice(0, 2)
      : [];
    const parts = Array.isArray(x.parts) ? x.parts.slice(0, 4).map(partKind) : [];
    const f = x.files && typeof x.files === 'object' ? x.files : {};
    // Only a number: Number() of an object without valueOf and toString throws, and the whole settings.json would fall back to the defaults (t398).
    const width = typeof f.width === 'number' ? Math.round(f.width) : NaN;
    out.push({
      name: x.name.trim(),
      kind: x.kind,
      fr,
      parts,
      files: { open: f.open === true, width: Number.isFinite(width) && width >= 100 && width <= 4000 ? width : 350 },
    });
  }
  return out;
}

/** A plugin is on by an entry in the settings; with no entry, by default (plugin.json, "enabled": false means off, t220; no flag means on). */
const pluginOn = (id: string, def: boolean = true) => (typeof cur.plugins[id] === 'boolean' ? cur.plugins[id] : def);
/** The "main part" checkbox of a user plugin (t1384): only an explicit true. */
const pluginMainOn = (id: string) => cur.pluginMain[id] === true;
/** A system agent is on only if it was turned on. */
const agentOn = (id: string) => cur.agents[id] === true;

/**
 * Brings the values to valid ones; a foreign or invalid value is replaced by the current one.
 * refused: the refusals of plugin bag writes (cleanBags, t1989)
 */
function clean(raw: any, base: Settings, refused?: Record<string, string>): Settings {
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
    sleepMin:
      typeof r.sleepMin === 'number' && Number.isFinite(r.sleepMin) && r.sleepMin >= 0 && r.sleepMin <= SLEEP_MAX
        ? r.sleepMin
        : base.sleepMin,
    // A string not checked against the scheme list (t257): the schemes are a plugin's file, changed without restarting the program.
    theme: typeof r.theme === 'string' && r.theme.length <= 64 ? r.theme : base.theme,
    // A theme not of this system ("Sklo" in a file carried over from a Mac) leaves the previous one or the default (t506). The "Developer theme" is now Termius Dark (t651).
    ui: uiThemes.uisFor(process.platform).includes(r.ui) ? r.ui : base.ui,
    appearance: uiThemes.APPEARANCES.includes(r.appearance) ? r.appearance : base.appearance,
    lang: typeof r.lang === 'string' && r.lang.length <= 16 ? r.lang : base.lang,
    // The folder of new projects and the Tasks plugin's Inbox folder (t1265): empty means the home folder; only a full path.
    projectsBase:
      typeof r.projectsBase === 'string' &&
      r.projectsBase.length <= 500 &&
      (r.projectsBase === '' || path.isAbsolute(r.projectsBase))
        ? r.projectsBase
        : base.projectsBase,
    inboxDir:
      typeof r.inboxDir === 'string' && r.inboxDir.length <= 500 && (r.inboxDir === '' || path.isAbsolute(r.inboxDir))
        ? r.inboxDir
        : base.inboxDir,
    plugins: cleanFlags(r.plugins, base.plugins),
    pluginMain: cleanFlags(r.pluginMain, base.pluginMain || {}),
    agents: cleanFlags(r.agents, base.agents),
    pluginSettings: cleanBags(r.pluginSettings, base.pluginSettings, refused),
    layoutPresets: cleanPresets(r.layoutPresets, base.layoutPresets || []),
    ...pagesOf(r.pages),
  };
}

/** The key `pages` of a cleaned value: only when the raw value has a valid one (main/pages.ts cleanSetting). */
function pagesOf(raw: unknown): { pages?: Partial<Record<pagesSetting.PageWindow, pagesSetting.PageKind>> } {
  const pages = pagesSetting.cleanSetting(raw);
  return pages ? { pages } : {};
}

/**
 * The label language by the system language (t1303): the first launch, with no lang field in the file yet. uk and de have their own dictionaries; ru gives ''; anything else gives en.
 * The source is app.getLocale() (the Windows UI language, it honours the --lang switch), and the fallback is getPreferredSystemLanguages()[0].
 * getLocale() is empty before app ready, so it is called only after ready (register).
 * loc: for example 'uk' or 'en-US'
 */
function sysLang(loc?: string) {
  let first = loc || '';
  try {
    if (!first) first = host().getLocale() || String(host().preferredLanguages()[0] || '');
  } catch {
    // nothing to do, as before
  }
  // split gives at least one part.
  const code = first.toLowerCase().split(/[-_]/)[0] as string;
  if (code === 'ru') return '';
  return ['uk', 'de'].includes(code) ? code : 'en';
}

/** There is no lang field in the file (t1303): register sets the language after app ready. */
let langUnset = false;
/** loadMain added the folders to an old settings.json (t1265), and load will write the file after loadVol (t2079). */
let mainDirty = false;

/** Reads settings.json and the plugins' volatile-key files (t1870). */
function load(dataDir: string) {
  loadMain(dataDir);
  loadVol();
  // The write comes after loadVol (t2079): before, save() from loadMain wrote run-state.json empty over the file, since the volatile keys had not been read yet.
  if (mainDirty) {
    mainDirty = false;
    save();
  }
  return cur;
}

/**
 * The plugins' volatile keys from run-state.json (t1870). If the key is also in settings.json, that one wins: after the move it appears there
 * only if the program wrote it before t1870 or a probe did. Such keys are moved once: first the plugin's file, then settings.json without them.
 * If the file is corrupted, a journal line goes out, the file is set aside as .bad-<time>, and we do not write an empty one over it.
 */
function loadVol() {
  const moved: string[] = [];
  for (const id of Object.keys(VOLATILE)) {
    delete volSaved[id];
    const had = volOf(id, cur.pluginSettings[id]);
    let j: any = {};
    const f = volFile(id);
    try {
      const text = fs.readFileSync(f, 'utf8');
      j = JSON.parse(text);
      if (!j || typeof j !== 'object' || Array.isArray(j)) throw new Error('не объект');
      volSaved[id] = text;
    } catch (e) {
      j = {};
      if (!e || (e as any).code !== 'ENOENT') {
        const bad = `${f}.bad-${Date.now()}`;
        try {
          fs.renameSync(f, bad);
        } catch {
          /* the file is already gone */
        }
        log(`настройки: ${f} не прочитан (${e instanceof Error ? e.message : String(e)}), отложен в ${bad}`);
      }
    }
    const merged = { ...volOf(id, j), ...had };
    if (Object.keys(merged).length) cur.pluginSettings[id] = { ...cur.pluginSettings[id], ...merged };
    if (Object.keys(had).length) moved.push(`${id}: ${Object.keys(had).join(', ')}`);
  }
  if (moved.length && saveVol()) {
    save();
    log(
      `настройки: изменчивые ключи перенесены из settings.json в ${VOL_FILE} папки данных плагина (${moved.join('; ')})`,
    );
  }
}

/** Reads settings.json. If it is missing, silently the defaults; if corrupted, the defaults and a journal line. */
function loadMain(dataDir: string) {
  file = path.join(dataDir, 'settings.json');
  gen++;
  cur = { ...DEFAULTS, plugins: {}, pluginMain: {}, agents: {}, pluginSettings: {}, layoutPresets: [] };
  langUnset = false;
  mainDirty = false;
  let text;
  try {
    // A person may edit the file by hand, and an editor may save it with a byte order mark: JSON.parse does not take it (D-067).
    text = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
  } catch {
    langUnset = true;
    return cur;
  }
  try {
    const raw = JSON.parse(text);
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('не объект');
    cur = clean(raw, DEFAULTS);
    if (raw.lang === undefined) langUnset = true;
    // A move without losses (t1265): there are no folder keys at all (a file from before this version), so we take the old values from projects.json: the project whose folder name is the Russian word for tasks with an underscore in front, and its parent folder.
    if (raw.inboxDir === undefined && raw.projectsBase === undefined) {
      try {
        const ps = JSON.parse(fs.readFileSync(path.join(dataDir, 'projects.json'), 'utf8')).projects;
        const all = (Array.isArray(ps) ? ps : [])
          .map((p) => (p && typeof p.path === 'string' ? p.path : ''))
          .filter((p) => path.isAbsolute(p));
        const inbox = all.find((p) => path.basename(p) === '_дела') || '';
        // The folder of new projects is the parent that holds the most projects (not counting Inbox).
        const cnt: Record<string, number> = {};
        for (const p of all) if (p !== inbox) cnt[path.dirname(p)] = (cnt[path.dirname(p)] || 0) + 1;
        const base =
          Object.keys(cnt).sort((a, b) => (cnt[b] as number) - (cnt[a] as number))[0] ||
          (inbox ? path.dirname(inbox) : '');
        cur = { ...cur, inboxDir: inbox, projectsBase: base };
      } catch {
        cur = { ...cur, inboxDir: '', projectsBase: '' };
      }
      mainDirty = true;
    }
  } catch (e) {
    cur = { ...DEFAULTS, plugins: {}, pluginMain: {}, agents: {}, pluginSettings: {}, layoutPresets: [] };
    log(`настройки: settings.json не прочитан (${e instanceof Error ? e.message : String(e)}), взяты умолчания`);
  }
  return cur;
}

/** settings.json without the volatile keys (t1870); if their file was not written, we write them into settings.json too, so that they do not vanish. */
function save() {
  const vol = saveVol();
  try {
    fs.writeFileSync(file + '.tmp', JSON.stringify({ v: 1, ...(vol ? plain(cur) : cur) }, null, 2));
    fs.renameSync(file + '.tmp', file);
  } catch (e) {
    log(`настройки: settings.json не записан: ${String(e)}`);
  }
}

/** The program's windows: the Projects and project pages. A site tab's guest (webview) is not a window, and we do not touch its zoom. */
const pages = () =>
  host()
    .allPages()
    .filter((w) => !w.isDestroyed() && w.getType() === 'window');

function apply(w: Page) {
  if (w.isDestroyed()) return;
  w.setZoomFactor(cur.uiZoom / 100);
  // `cur` always has every key of DEFAULTS (inboxDir and projectsBase too), its inferred type misses two of them.
  require('./ipc/adapter').emit(w, 'settings:changed', plain(cur) as any);
}

/**
 * What settings:look answers (contract/shapes.ts Look): a theme's look, or Termius Dark with a scheme (no `list`).
 * look()'s last branch, the bare scheme without `ui` and `vars`, is not reached: `cur.ui` is always one of
 * uiThemes.UIS (clean(), on load and on set), and uiThemes.look answers every one of them but termius.
 */
export type LookAnswer = NonNullable<ReturnType<typeof uiThemes.look>> | uiThemes.TermiusLook;

/**
 * The colours of the current theme: Light, Dark and Nahorniak's themes have their own (main\ui-themes.js); Termius Dark is a Themes plugin scheme
 * with the layout's variables (uiThemes.termius, t651), and without a scheme it is null, and the window uses the colours of theme.css and renderer\ui-kermach.css.
 */
function look(): LookAnswer | null {
  const ui = uiThemes.look({
    ui: cur.ui,
    appearance: cur.appearance,
    systemDark: host().systemDark(),
    sysAccent: sysAccent(),
  });
  if (ui) return ui;
  return cur.ui === 'termius' ? uiThemes.termius(scheme()) : (scheme() as LookAnswer | null);
}

/**
 * The Themes plugin's schemes from themes.json (t257): { dir, conf, all } or null when the plugin is absent or the file was not read.
 * The file is read from disk on every call: a new scheme is visible as soon as the window is reopened, without restarting the program.
 * Schemes from <data>\plugins\themes are used only when Themes is enabled by the entry plugins.themes: true (t866), like a user plugin (t855);
 * otherwise the bundled ones are used, even if a folder of our own exists.
 */
function schemeFile() {
  // require is here and not at the top of the file: main\plugins.js itself requires settings.js, which makes a cycle.
  const { dirsOf } = require('./plugins') as { dirsOf: (dataDir: string) => string[] };
  const dirs = dirsOf(dataDir()).map((d) => path.join(d, 'themes'));
  const dir = (cur.plugins.themes === true ? dirs.reverse() : dirs.slice(0, 1)).find((d) =>
    fs.existsSync(path.join(d, 'plugin.json')),
  );
  if (!dir) return null;
  try {
    const conf = JSON.parse(fs.readFileSync(path.join(dir, 'plugin.json'), 'utf8'));
    const data = JSON.parse(fs.readFileSync(path.join(dir, 'themes.json'), 'utf8'));
    return { dir, conf, all: Array.isArray(data.themes) ? data.themes : [] };
  } catch (e) {
    log(
      `темы: ${path.join(dir, 'themes.json')} не прочитан (${e instanceof Error ? e.message : String(e)}), окна в своих цветах`,
    );
    return null;
  }
}

/** The termius-dark scheme holds the old Termius Dark colours (#141729); instead of it there is Termius Dark without a scheme, in the layout's colours (t723). */
const OLD_TERMIUS = 'termius-dark';

/**
 * The current Themes plugin scheme (t257): { id, kind, window, terminal } or null when the plugin is absent, or the scheme is not enabled or not chosen.
 * There is no fallback to the default scheme of themes.json (t723): empty, termius-dark and an unknown id all give null, that is, Termius Dark in the layout's colours.
 */
function scheme() {
  if (!cur.theme || cur.theme === OLD_TERMIUS) return null;
  const f = schemeFile();
  if (!f || !pluginOn('themes', f.conf.enabled !== false)) return null;
  const t = f.all.find((x: any) => x && x.id === cur.theme);
  if (!t || !t.window || !t.terminal) return null;
  return { id: t.id, kind: t.kind === 'light' ? 'light' : 'dark', window: t.window, terminal: t.terminal };
}

/** The schemes for the Theme list in Settings (t723): [{ id, name, kind }], all from themes.json except termius-dark; the plugin's switch does not matter except for choosing the folder (schemeFile, t866). */
function schemes(): { id: string; name: string; kind: 'light' | 'dark' }[] {
  const f = schemeFile();
  if (!f) return [];
  return f.all
    .filter((x: any) => x && typeof x.id === 'string' && x.id !== OLD_TERMIUS && x.window && x.terminal)
    .map((x: any) => ({ id: x.id, name: String(x.name || x.id), kind: x.kind === 'light' ? 'light' : 'dark' }));
}

/** The window background before the page loads (BrowserWindow backgroundColor): without it a light scheme would flash dark at opening. */
const background = () => {
  const l = look();
  return l && l.ui === 'glass' ? '#00000000' : (l && l.window && l.window.bg) || '#141729';
};

/** The macOS accent (System Settings, Appearance) for "Sklo"; if not macOS or not read, ''. */
function sysAccent() {
  try {
    return process.platform === 'darwin' ? uiThemes.accentOf(host().accentColor()) : '';
  } catch {
    return '';
  }
}

/**
 * A window dressed for the theme, macOS only: "Sklo" gets translucency (vibrancy) and a transparent background, and the others get the theme's solid background.
 * It is called by the places where windows are created, and by a theme change for all open windows. On Windows there is no "Sklo" (uisFor), and the window needs nothing.
 */
function dress(w: Dressable) {
  if (!w || w.isDestroyed() || process.platform !== 'darwin') return;
  const l = look();
  const glass = !!(l && l.ui === 'glass');
  try {
    w.setVibrancy(glass ? 'sidebar' : null);
    w.setBackgroundColor(glass ? '#00000000' : background());
  } catch (e) {
    log(`тема: окно не перекрашено: ${String(e)}`);
  }
}
/**
 * The look of the window's system parts (scrollbars, system dialogs, the prefers-color-scheme of sites in a browser tab) follows the "Appearance" setting.
 * Termius Dark is dark, and with a light Themes plugin scheme it is light. Not 'system' (t710): Termius Dark has no "Appearance", and the scheme holds the look,
 * as "Dark" holds 'dark', so that a site in a tab matches the window and not the system.
 */
function syncNative() {
  try {
    const want =
      cur.ui === 'termius'
        ? (look() || {}).kind === 'light'
          ? 'light'
          : 'dark'
        : (cur.appearance as 'system' | 'light' | 'dark');
    if (host().themeSource() !== want) host().setThemeSource(want);
  } catch (e) {
    log(`тема: вид системных частей окна не задан: ${String(e)}`);
  }
}
const dressAll = () => {
  for (const w of host().windows()) dress(w);
};

const get = (): Settings => ({
  ...cur,
  plugins: { ...cur.plugins },
  pluginMain: { ...cur.pluginMain },
  agents: { ...cur.agents },
  pluginSettings: JSON.parse(JSON.stringify(cur.pluginSettings)),
  layoutPresets: JSON.parse(JSON.stringify(cur.layoutPresets)),
});

/** Deep freeze: the object and everything inside it is read-only. */
const deepFreeze = (v: any) => {
  if (v && typeof v === 'object' && !Object.isFrozen(v)) {
    Object.freeze(v);
    for (const k of Object.keys(v)) deepFreeze(v[k]);
  }
  return v;
};
/**
 * Frozen copies of plugin bags (t1991): a bag in cur maps to its copy. The key is the bag object itself: set and load put new objects
 * into cur (cleanBags is JSON.parse, loadVol makes a new bag), and a bag is not changed in place. A new bag gets a new copy; the old one goes away with garbage collection.
 */
const frozenBags: WeakMap<object, any> = new WeakMap();
/**
 * One plugin's settings: only its part. get() copies all the program settings, and a plugin that reads its settings
 * for every board card used 45 % of the main thread this way (a kermach diag cpu measurement, 16.11).
 * t1991: there is one copy until the next write, and it is frozen entirely. Before, a JSON copy was made on every call: 1.4 ms,
 * and for a 1.9 MB bag 36 ms, while the Roadmap plugin calls get dozens of times per round (in the round of 16.11, 4718 ms of 10.4 s).
 * The answer is shared by all readers, so it is read-only: to change it, work in your own copy ({ ...s, field }) and call ctx.settings.set.
 */
const pluginSettingsOf = (id: string): any => {
  const s = cur.pluginSettings[id];
  if (!s) return undefined;
  let f = frozenBags.get(s);
  if (!f) {
    f = deepFreeze(JSON.parse(JSON.stringify(s)));
    frozenBags.set(s, f);
  }
  return f;
};

/** The bag write refusals in the last set call (t1989): plugin to reason. */
let lastRefused: Record<string, string> = {};
/**
 * The reason the last set did not write the bag of the plugin id (the BAG_MAX or VOL_MAX limit); '' if it was written.
 * The plugin bridge (plugin-bridge.js) reads it right after its own set: set is synchronous, and another call cannot come between them.
 */
const refusalOf = (id: string) => lastRefused[id] || '';

function set(patch: any): Settings {
  // `pages` is not set from a patch (Migration 05, docs/renderer-design.md §4.1): there is no control for it, built-in
  // plugins can call set, and a page must not flip itself. The person edits settings.json or uses the switch --pages.
  const { pages: _pages, ...pt } = patch && typeof patch === 'object' ? patch : ({} as Record<string, unknown>);
  // The plugin and agent switches extend the previous ones and do not replace them: the window sends only what it changed.
  const part = (x: any) => (x && typeof x === 'object' ? x : {});
  // A plugin's bag is replaced entirely (t256): the plugin sends its whole object; null deletes the bag.
  const bags = { ...cur.pluginSettings, ...part(pt.pluginSettings) };
  // t1870: a bag without volatile keys (sent by a window, to which they do not go, or an old snapshot) does not erase them: we take them from cur.
  for (const id of Object.keys(VOLATILE)) {
    const nb = part(pt.pluginSettings)[id];
    if (!nb || typeof nb !== 'object' || Array.isArray(nb)) continue;
    const keep = Object.fromEntries(
      Object.entries(volOf(id, cur.pluginSettings[id])).filter(([k]) => nb[k] === undefined),
    );
    if (Object.keys(keep).length) bags[id] = { ...nb, ...keep };
  }
  const merged = {
    ...cur,
    ...pt,
    plugins: { ...cur.plugins, ...part(pt.plugins) },
    pluginMain: { ...cur.pluginMain, ...part(pt.pluginMain) },
    agents: { ...cur.agents, ...part(pt.agents) },
    pluginSettings: bags,
  };
  // t1989: a refusal is seen by the collector and not by a comparison: if a bag is rejected, next equals cur, and set exits with the same early answer as for a write of the same value.
  lastRefused = {};
  const next = clean(merged, cur, lastRefused);
  if (
    next.uiZoom === cur.uiZoom &&
    next.termFont === cur.termFont &&
    next.mdShift === cur.mdShift &&
    next.sound === cur.sound &&
    next.notify === cur.notify &&
    next.copySelect === cur.copySelect &&
    next.sleepMin === cur.sleepMin &&
    next.theme === cur.theme &&
    next.lang === cur.lang &&
    next.projectsBase === cur.projectsBase &&
    next.inboxDir === cur.inboxDir &&
    next.ui === cur.ui &&
    next.appearance === cur.appearance &&
    JSON.stringify(next.plugins) === JSON.stringify(cur.plugins) &&
    JSON.stringify(next.pluginMain) === JSON.stringify(cur.pluginMain) &&
    JSON.stringify(next.agents) === JSON.stringify(cur.agents) &&
    JSON.stringify(next.pluginSettings) === JSON.stringify(cur.pluginSettings) &&
    JSON.stringify(next.layoutPresets) === JSON.stringify(cur.layoutPresets)
  )
    return get();
  // t1870: only the volatile keys changed (card launches and the like), so we write only their file: no settings.json, no "settings:" line, no broadcast to windows and subscribers.
  if (JSON.stringify(plain(next)) === JSON.stringify(plain(cur))) {
    cur = next;
    // If the file was not written, save() puts them into settings.json, otherwise they would be gone after a restart.
    if (!saveVol()) save();
    return get();
  }
  // The Themes plugin's scheme and its switch also change the look: for Termius Dark a light scheme means light system parts of the window (t710).
  gen++;
  const restyle =
    next.ui !== cur.ui ||
    next.appearance !== cur.appearance ||
    next.theme !== cur.theme ||
    next.plugins.themes !== cur.plugins.themes;
  cur = next;
  save();
  log(
    `настройки: шрифт окон ${cur.uiZoom} %, шрифт терминала ${cur.termFont}, сдвиг Markdown ${cur.mdShift}, звук ${cur.sound ? 'вкл' : 'выкл'}, уведомления ${cur.notify ? 'вкл' : 'выкл'}, копирование выделенного ${cur.copySelect ? 'вкл' : 'выкл'}, сон Claude ${cur.sleepMin ? `${cur.sleepMin} мин` : 'выкл'}, тема ${cur.theme || 'по умолчанию'}${cur.ui === 'termius' ? '' : `, интерфейс ${cur.ui} (${cur.appearance})`}, язык ${cur.lang || 'ru'}, выключены плагины: ${
      Object.keys(cur.plugins)
        .filter((k) => !cur.plugins[k])
        .join(', ') || 'нет'
    }, включены агенты: ${
      Object.keys(cur.agents)
        .filter((k) => cur.agents[k])
        .join(', ') || 'нет'
    }${
      Object.values(cur.pluginMain).some(Boolean)
        ? `, главная часть своих плагинов: ${Object.keys(cur.pluginMain)
            .filter((k) => cur.pluginMain[k])
            .join(', ')}`
        : ''
    }`,
  );
  if (restyle) syncNative();
  for (const w of pages()) apply(w);
  if (restyle) dressAll();
  for (const fn of listeners) {
    try {
      fn(get());
    } catch (e) {
      log(`настройки: ошибка подписчика: ${e instanceof Error ? e.stack : String(e)}`);
    }
  }
  return get();
}

/**
 * The folder of new projects or of Inbox from a Settings field (t1286). The answer is the settings, or { error } in plain text; on an error nothing is written.
 * A wrong key or a wrong kind of path gets an answer at once; the folder check on disk is a promise (t1287): a network path \\server\folder
 * waits for the network up to ~20 s when the computer is unreachable, and statSync would hold all windows. If it did not answer within DIR_WAIT, the result is "The folder does not respond".
 * key: 'projectsBase' | 'inboxDir'
 */
function setDir(key: any, value: any) {
  const i18n = require('./i18n');
  if (key !== 'projectsBase' && key !== 'inboxDir') return { error: `нет такой настройки: ${key}` };
  const v = typeof value === 'string' ? value.trim() : '';
  if (v && !path.isAbsolute(v))
    return {
      error: i18n.t('dialogs.dirNotAbs', 'A full path is needed, for example D:\\Projects: “{p}” won’t do', { p: v }),
    };
  if (v.length > 500) return { error: i18n.t('dialogs.dirLong', 'The path is longer than 500 characters') };
  if (!v) return set({ [key]: '' });
  let timer: NodeJS.Timeout | undefined;
  const slow = new Promise<'slow'>((res) => {
    timer = setTimeout(() => res('slow'), DIR_WAIT);
  });
  const stat = fs.promises.stat(v).catch(() => null);
  return Promise.race([stat, slow]).then((st) => {
    clearTimeout(timer);
    if (st === 'slow') return { error: i18n.t('dialogs.dirSlow', 'Folder is not responding: {p}', { p: v }) };
    if (!st) return { error: i18n.t('dialogs.dirMissing', 'No such folder: {p}', { p: v }) };
    if (!st.isDirectory()) return { error: i18n.t('dialogs.dirFile', 'This is a file, not a folder: {p}', { p: v }) };
    return set({ [key]: path.normalize(v) });
  });
}
/** How long to wait for a folder's answer in setDir, ms (t1287). */
const DIR_WAIT = 3000;

/** The main process's subscription to a settings change (t256). */
const onChange = (fn: (s: Settings) => void) => {
  listeners.push(fn);
};

let registered = false;

/** Once per process: main.js calls it, and the windows themselves too in case of windows without it (probes). */
function register(c: { dataDir: string; log: (m: string) => void }) {
  if (registered) return;
  registered = true;
  // The channels of the group settings (contract/ipc/settings.ts) go through main's IPC adapter (Migration 04 S6). Required
  // here: the unit tests load settings.js from its source, where the adapter is TypeScript.
  const serveSettings = (require('./ipc/adapter') as typeof import('./ipc/adapter.ts')).part('settings');
  log = c.log;
  load(c.dataDir);
  // The language by the system (t1303) is set before the first window: this whenReady is registered before main.js's handlers.
  void host()
    .whenReady()
    .then(() => {
      if (!langUnset) return;
      langUnset = false;
      cur = { ...cur, lang: sysLang() };
      log(`язык надписей по системе: ${cur.lang || 'ru'} (getLocale ${host().getLocale()})`);
    });
  require('./i18n').init(c);
  // The project window's layout (t397): tabs\<id>.layout.json.
  require('./layout').register(c);
  // Telegram (t1496): the token and the group are in telegram.json, not in settings.json. The Settings window calls it through settings:set with the field telegramOp.
  require('./telegram').init(c.dataDir, c.log);
  // "Check for updates" (t1623): the update:* channels, and there are no requests at launch.
  require('./update').register(c);
  // A new window takes the zoom as soon as the page has loaded: the setting already exists, and the window does not know it yet.
  host().onPageCreated((w) => {
    w.on('dom-ready', () => {
      if (w.getType() === 'window') w.setZoomFactor(cur.uiZoom / 100);
    });
  });
  // The window asks for the settings at opening: the zoom is set before the answer, so that the page computes the terminal font from the zoom already in effect.
  serveSettings('settings:get', (e) => {
    if (!sender.allowed(e, 'settings:get')) return sender.refused();
    if (e.sender.getType() === 'window') e.sender.setZoomFactor(cur.uiZoom / 100);
    return plain(get());
  });
  // telegramOp (t1496) is an action of the Telegram section: the token goes to telegram.js and is encrypted, and it does not reach set() or settings.json.
  serveSettings('settings:set', (e, patch) => {
    if (!sender.allowed(e, 'settings:set')) return sender.refused();
    if (patch && typeof patch === 'object' && patch.telegramOp)
      return (require('./telegram') as typeof import('./telegram.ts')).op(patch.telegramOp);
    return plain(set(patch));
  });
  // The "New projects folder" and "Inbox folder" fields (t1286): the system folder picker, with a cancel giving ''.
  serveSettings('settings:pickDir', async (e, key) => {
    if (!sender.allowed(e, 'settings:pickDir')) return sender.refused();
    const i18n = require('./i18n');
    const opt = {
      title:
        key === 'inboxDir'
          ? i18n.t('dialogs.inboxDir', 'Inbox folder')
          : i18n.t('dialogs.projectsBase', 'New projects folder'),
      defaultPath: (key === 'inboxDir' ? cur.inboxDir : cur.projectsBase) || undefined,
      properties: ['openDirectory', 'createDirectory'] as const,
    };
    const r = await host().pickFolder(e.sender, opt);
    return r.canceled || !r.filePaths[0] ? '' : r.filePaths[0];
  });
  // Write a folder (t1286): empty means the default; a relative path, a missing folder or a file gives { error }, and settings.json does not change.
  serveSettings('settings:dir', async (e, key, value) => {
    if (!sender.allowed(e, 'settings:dir')) return sender.refused();
    const r = await setDir(key, value);
    return r && typeof r === 'object' && 'pluginSettings' in r ? plain(r as Settings) : r;
  });
  // The system changed its light/dark look (and on macOS the accent): the new themes in the "as in the system" mode are recoloured at once (t506).
  syncNative();
  const sysChanged = () => {
    if (cur.ui !== 'termius') {
      for (const w of pages()) apply(w);
      dressAll();
    }
  };
  host().onSystemLook(sysChanged);
  if (process.platform === 'darwin') {
    try {
      host().onAccent(sysChanged);
    } catch {
      // nothing to do, as before
    }
  }
  // The theme before the first drawing (t257): preload asks synchronously, and renderer\theme.js sets the colours in <head>, so there is no dark flash.
  // The version number for Settings (t1264): version from src\package.json, read directly, since app.getVersion() in probes gives the Electron number.
  // A sync read answers by its value; the adapter checks the sender first and answers null (or []) to a refused one.
  serveSettings('settings:version', () => (require('../package.json') as { version: string }).version);
  serveSettings('settings:look', () => look());
  // The schemes for the Theme list (t723): synchronous, and Settings builds the list at opening.
  serveSettings('settings:schemes', () => schemes());
  // The language dictionary for the window (t258): synchronous, and the window asks in <head> before drawing. If there is no language, null, and the disk is not touched.
  serveSettings('settings:dict', () => (require('./i18n') as typeof import('./i18n.ts')).dict());
  // Migration 05 (docs/renderer-design.md §2, §3): the first read of a new page and the four preferences. The legacy
  // pages never call them, and a call from one is refused by the adapter before its payload is read (access `next`,
  // main/ipc/channels.ts, sender.allowedNext; D-036). window-prefs.ts is loaded and window-prefs.json read at the first of these calls, not here.
  prefsOf = c;
  prefsModule?.init(c);
  const tellPrefs = (prefs: WindowPrefs) => {
    // As apply() sends settings:changed (a Page is the window's webContents), but only to the windows on a new page
    // (D-036, as term:attached by answer Q2): a legacy page and a plugin's own window get no new event.
    for (const w of pages()) if (sender.nextPage(w.getURL())) require('./ipc/adapter').emit(w, 'prefs:changed', prefs);
  };
  serveSettings('settings:first', (_e, ask) => {
    const want = new Set<string>(ask && Array.isArray(ask.parts) ? ask.parts : FIRST_PARTS);
    // The same functions the sync reads call (settings:look, settings:schemes, settings:version, tabIcons:list), so both
    // pages get the same values. Only the dictionary differs, and only under Russian: ru.json here, null in settings:dict
    // (D-037), since the new pages have English texts in their code and the legacy ones Russian.
    return {
      ...(want.has('look') ? { look: look() } : {}),
      ...(want.has('dict') ? { dict: (require('./i18n') as typeof import('./i18n.ts')).firstDict() } : {}),
      ...(want.has('schemes') ? { schemes: schemes() } : {}),
      ...(want.has('version') ? { version: (require('../package.json') as { version: string }).version } : {}),
      ...(want.has('tabIcons')
        ? { tabIcons: (require('./tab-look') as typeof import('./tab-look.ts')).readIcons() }
        : {}),
      ...(want.has('prefs') ? { prefs: windowPrefs().get() } : {}),
      ...(want.has('pages') ? { pages: pagesSetting.chosen() } : {}),
    };
  });
  serveSettings('prefs:get', () => windowPrefs().get());
  // After a write only the windows on a new page (D-036) hear it (prefs:changed), the writing one too: the rail follows
  // in the others.
  serveSettings('prefs:set', (_e, patch) => {
    // A patch that changes nothing: the current values, no write and no prefs:changed (report item 2, (a)).
    const { prefs, changed } = windowPrefs().change(patch);
    if (changed) tellPrefs(prefs);
    return prefs;
  });
  serveSettings('prefs:import', (_e, found) => {
    const r = windowPrefs().importFound(found);
    if (r.imported) tellPrefs(r.prefs);
    return r;
  });
}

/** Every part of the first read (contract/ipc/settings.ts FirstPart). */
const FIRST_PARTS = ['look', 'dict', 'schemes', 'version', 'tabIcons', 'prefs', 'pages'];

/**
 * main/window-prefs.ts at the first call of settings:first or prefs:* (the owners' word of 16.12): not on main's path
 * to the first window. register() keeps its data folder and journal for the module's init.
 */
let prefsOf: { dataDir: string; log: (m: string) => void } | null = null;
let prefsModule: typeof import('./window-prefs.ts') | null = null;
const windowPrefs = (): typeof import('./window-prefs.ts') => {
  if (!prefsModule) {
    prefsModule = require('./window-prefs') as typeof import('./window-prefs.ts');
    if (prefsOf) prefsModule.init(prefsOf);
  }
  return prefsModule;
};

/** Whether the left panel of the project in this folder is hidden (the first picture of its new page, D-065). */
const sideOff = (dir: string): boolean => windowPrefs().get().sideOff[dir] === true;

/** The program language without a copy of all the settings (t2055, d996): i18n calls it on every string translation. */
const langNow = () => cur.lang;
/** The settings write number (t2082): it grows on every write of settings.json and on load, and i18n uses it to drop its remembered dictionary. */
const genNow = () => gen;

export {
  langNow,
  genNow,
  register,
  load,
  get,
  pluginSettingsOf,
  refusalOf,
  set,
  setDir,
  look,
  schemes,
  background,
  sideOff,
  dress,
  onChange,
  pluginOn,
  pluginMainOn,
  agentOn,
  sysLang,
  ZOOMS,
  TERM_MIN,
  TERM_MAX,
  SLEEP_MAX,
  DEFAULTS,
  BAG_MAX,
  VOL_MAX,
};
