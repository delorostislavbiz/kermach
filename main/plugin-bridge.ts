// The shared plugin bridge (t256): a plugin's own part in the main process, by the "main" field in plugin.json (main\plugins.js).
// The window calls it through one channel plugin:call (preload.cjs: plugin.call(id, cmd, ...args)), and events come back through the channel plugin:event (plugin.on).
// A new plugin with a main part does not touch preload.cjs and src\main: a folder in %APPDATA%\Kermach\plugins and a reopening of the project window are enough.
//
// The main.js contract: module.exports = (ctx) => ({ handle(cmd, ...args), stop() }).
//   The factory is called at the first call from the project window; every open project has its own instance, and its ctx.project is constant.
//   handle answers with a value or a promise; a thrown error goes to the window as { error }.
//   stop() stops timers and watchers. It is called when the project window has closed or the plugin was turned off in Settings.
//   Then at the next window opening main.js is read from disk again. Without stop() the instance lives until the program exits
//   and is not replaced by new code, otherwise its timers would be doubled.
// ctx: id, project { id, name, path }, dataDir (%APPDATA%\Kermach\plugins-data\<id>, created), log(text) writes a line to main.log,
//   settings.get() / settings.set(obj) is the plugin's own bag pluginSettings[id] (main\settings.js). set replaces the whole bag and does not merge:
//   to add a field, set({ ...settings.get(), field }), and null deletes the bag (t502). The answer of set is the bag as written; if it was rejected by a limit,
//   it is the previous bag with a non-enumerable field refused (the reason, t1989). send(event, payload) is an event to the project window,
//   readTab(sid, format) is the output of a project tab (the daemon's read command),
//   writeTab(sid, data) writes bytes to a project tab, Enter is '\r' (t276); terminals() gives the project's live tabs with state (t276)
//   and the conversation id: claudeSessionId for Claude, codexSessionId for a continued Codex (t768);
//   onState(cb) is a change of a project tab's state { sid, state, by, at }, and the answer is the unsubscribe function; when the instance stops, it unsubscribes by itself (t276),
//   openTab({ kind, args, cwd, env, title, prompt, focus }) opens and shows a tab (t253, terminals.js checkExtra);
//   focus: false opens it without switching the window to it (t706); agent is a Claude agent (t251);
//   resume is a Claude or Codex conversation id: the core checks that it exists on disk and sets claude --resume or codex resume (t768);
//   agents() answers a Promise: the found and enabled agents { id, title, prompt } for the kind claude, codex or agent:<id> (t576).
//   hidden: true in openTab is a hidden tab (t1059): it works as an ordinary one and the window does not draw it; logPath is a file in the project folder
//   where the daemon writes the tab's screen on exit. showTab(sid, { focus }) shows a hidden tab with its screen history; hideTab(sid) hides it back (d307).
//   followBypass: true in openTab makes a Claude tab follow the project's "no permission questions" setting (t852); only for the program's own plugins.
//
// Who may call: any code of the project window's page, with any id. The code of all plugins runs in one page and sees one bridge
// (main\sender.js), so the main process cannot check "only its own id", and such a restriction would be for show.
// What is checked is something else: the call comes from a project window, the plugin exists, is enabled and has a main part.
// For a user plugin (the user's folder) there is also the "main part" checkbox in Settings (settings.pluginMain, t1384): without it main.js is not loaded.
// The built-in code that had channels of its own moves behind the same channel as core parts (registerCore, docs/main-design.md §8.3), one plugin at a time:
// credits, history, dashboard, tasks, automations, markdown and browser. A core part may be called from any page of the program (the sender check by its
// old channel name), the Projects window too. The browser editor's and the guest's channels keep their own handlers. git and limits are on the bridge (t266).
import fs from 'node:fs';
import path from 'node:path';
import * as sender from './sender.ts';
import settings from './settings.js';
import * as plugins from './plugins.ts';
import type { PluginFull } from './plugins.ts';
import type { Project } from './projects.js';
/** t1811: the error text in the program's language; without the main process, Russian. */
const tr = (k: string, ru: string, v: any): string => {
  try {
    return (require('./i18n') as typeof import('./i18n.js')).t(k, ru, v);
  } catch {
    return ru.replace(/\{(\w+)\}/g, (m, n) => (v && n in v ? String(v[n]) : m));
  }
};

type Api = { handle?: (cmd: string, ...args: any[]) => any; stop?: (why?: string) => void };
type Inst = {
  id: string;
  dir: string;
  file: string;
  defaultOn: boolean;
  own: boolean;
  project: Project;
  api: Api | null;
  error: string;
  offs: (() => void)[];
  closing?: boolean;
};
/**
 * Inst: api is what the factory returned; error is why there is no main part (it did not load): it is remembered until the window closes and not repeated on every call.
 * offs are the ctx.onState unsubscribe functions: they are called when the instance stops, even if the plugin did not unsubscribe itself.
 * own is a user plugin (t855): its main part is loaded only with the settings.pluginMain checkbox (t1384).
 */

let ctx: { dataDir: string; log: (m: string) => void } | null = null;
type Wins = {
  projectOf: (wc: Electron.WebContents) => Project | null;
  windowFor: (id: string) => Electron.BrowserWindow | null;
};
let wins: Wins = { projectOf: () => null, windowFor: () => null };
/** The plugin:call handlers are set; ctx may appear earlier, from callOutside (t1127). */
let registered = false;
/** The main-part instances: `${id}\n${project id}` to the instance. */
const insts = new Map<string, Inst>();

const ID_RE = /^[\w.-]{1,64}$/;
const errText = (e: any): string => (e && e.message ? String(e.message) : String(e));

/** Stop an instance if the plugin can be stopped; if it can, remove the instance and forget the plugin's code. */
function stopInst(key: string, why: string): void {
  const inst = insts.get(key);
  if (!inst) return;
  const log = (ctx as any).log;
  if (inst.api && typeof inst.api.stop !== 'function') {
    log(
      `плагин ${inst.id}: ${why} — главная часть без stop(), остаётся работать до выхода программы (${inst.project.path})`,
    );
    return;
  }
  insts.delete(key);
  for (const off of inst.offs.splice(0)) off();
  if (inst.api && inst.api.stop) {
    // t1532: during stop() a notification can still be sent (the warning "watching will stop"), and after it, not.
    inst.closing = true;
    try {
      inst.api.stop(why);
    } catch (e) {
      log(`плагин ${inst.id}: ошибка в stop(): ${e instanceof Error ? e.stack : e}`);
    } finally {
      inst.closing = false;
    }
    log(`плагин ${inst.id}: главная часть остановлена — ${why} (${inst.project.path})`);
  }
  forget(inst.id, inst.dir);
}

/** Nobody holds the plugin's code any more, so remove it from the require cache: the next instance reads the files from disk. */
function forget(id: string, dir: string): void {
  for (const i of insts.values()) if (i.id === id && i.dir === dir) return;
  const pre = dir.endsWith(path.sep) ? dir : dir + path.sep;
  for (const k of Object.keys(require.cache)) if (k.startsWith(pre)) delete require.cache[k];
}

/**
 * A bundled plugin (t852): a folder inside src\plugins. By the folder, not by id: a user plugin with the same name replaces the bundled one (plugins.js full).
 */
function builtIn(dir: string): boolean {
  const c = ctx as { dataDir: string };
  const r = path.relative(plugins.dirsOf(c.dataDir)[0]!, dir);
  return !!r && !r.startsWith('..') && !path.isAbsolute(r);
}

/**
 * The project from the shared list (t852): the plugin instance holds the object from the first call, while the Projects window changes the bypass setting in the list.
 * If there is no list or no such project in it, the one we had.
 */
export function projectNow(p: Project): Project {
  const d = (ctx as any).data;
  return (d && d.projects.find((x: Project) => x.id === p.id)) || p;
}

/** The plugin instance for a project: the existing one, or a new one (at the first call). */
function instOf(pl: PluginFull, p: Project): Inst {
  const key = `${pl.id}\n${p.id}`;
  const had = insts.get(key);
  if (had) return had;
  const c = ctx as { dataDir: string; log: (m: string) => void };
  const inst: Inst = {
    id: pl.id,
    dir: pl.dir,
    file: pl.main,
    defaultOn: pl.defaultOn,
    own: !!pl.own,
    project: p,
    api: null,
    error: '',
    offs: [],
  };
  insts.set(key, inst);
  const dataDir = path.join(c.dataDir, 'plugins-data', pl.id);
  const log = (m: string) => c.log(`плагин ${pl.id}: ${m}`);
  const pc = Object.freeze({
    id: pl.id,
    project: Object.freeze({ id: p.id, name: p.name, path: p.path }),
    dataDir,
    log,
    settings: Object.freeze({
      get: () => {
        const s = settings.pluginSettingsOf(pl.id);
        return s ? s : {};
      },
      /**
       * The answer is what was written (the bag). If the write was rejected by a limit (settings.js cleanBags, t1989), the answer is the previous bag
       * and a refused field with the reason; it is non-enumerable, so it does not go into JSON and to the window, and does not return into the bag through set({ ...answer }).
       */
      set: (v: any) => {
        const bag = settings.set({ pluginSettings: { [pl.id]: v } }).pluginSettings[pl.id] || {};
        const why = settings.refusalOf(pl.id);
        if (why) Object.defineProperty(bag, 'refused', { value: why });
        return bag;
      },
    }),
    send: (event: string, payload?: any) => {
      if (insts.get(key) !== inst) return false;
      const out = outsideHooks.get(key);
      if (out) {
        out.send(String(event), payload);
        return true;
      }
      const w = wins.windowFor(p.id);
      if (!w || w.webContents.isDestroyed()) return false;
      (require('./ipc/adapter') as typeof import('./ipc/adapter.ts')).emit(w.webContents, 'plugin:event', {
        id: pl.id,
        event: String(event),
        payload,
      });
      return true;
    },
    readTab: (sid: string, format?: 'text' | 'ansi') =>
      (require('./terminals') as typeof import('./terminals.js')).readTab(p.id, String(sid), format),
    /** Write bytes to a project tab (t276). The journal gets the id and the length, not the text. */
    writeTab: async (sid: string, data: string) => {
      if (insts.get(key) !== inst) return { error: 'плагин остановлен' };
      const r = await (require('./terminals') as typeof import('./terminals.js')).writeTab(p.id, String(sid), data);
      log(
        `запись во вкладку ${sid}: ${typeof data === 'string' ? data.length : 0} знаков${'error' in r ? ` — отказ: ${r.error}` : ''}`,
      );
      return r;
    },
    /**
     * Agents that can be opened in a tab (t576): found on the system and enabled (claude and codex always, if found).
     * The tab kind is claude, codex or agent:<id>; prompt says whether the agent takes a first message at launch.
     * Asynchronous (t1190): the program search on PATH goes through listAsync, and the main process does not stand still on it for 130-180 ms.
     * An old call without await gets the list and a hint in the journal (t1275, agents.pluginAgents).
     */
    agents: (): Promise<{ id: string; title: string; prompt: boolean }[]> =>
      (require('./agents') as typeof import('./agents.js')).pluginAgents(log),
    /** The project's live tabs with state (t276): { tabs } or { error }. */
    terminals: async () => {
      if (insts.get(key) !== inst) return { error: 'плагин остановлен' };
      const out = outsideHooks.get(key);
      return out ? out.terminals() : (require('./terminals') as typeof import('./terminals.js')).projectTabs(p.id);
    },
    /** A change of a project tab's state (t276); the answer is the unsubscribe function. */
    onState: (cb: (m: any) => void) => {
      if (typeof cb !== 'function' || insts.get(key) !== inst || inst.error) return () => {};
      const off = (require('./terminals') as typeof import('./terminals.js')).onState(p.id, (m: any) => {
        if (insts.get(key) === inst && !inst.error) cb(m);
      });
      inst.offs.push(off);
      return () => {
        off();
        const i = inst.offs.indexOf(off);
        if (i >= 0) inst.offs.splice(i, 1);
      };
    },
    /**
     * A project tab (t253): { kind, args, cwd, env, title, prompt, focus }: the kind from KINDS or agent:<id>, a folder inside the project,
     * and prompt is the first message as an argument. The window shows it at once; focus: false means not, and the selected tab stays (t706). The answer is { session } or { error }.
     */
    openTab: async (opts: any) =>
      insts.get(key) !== inst
        ? { error: 'плагин остановлен' }
        : (require('./terminals') as typeof import('./terminals.js')).openFromPlugin(projectNow(p), opts, {
            core: builtIn(pl.dir),
          }),
    /** Show a project's hidden tab (t1059): clear meta.hidden; focus: false means the window does not switch to it. */
    showTab: async (sid: string, o?: { focus?: boolean }) =>
      insts.get(key) !== inst
        ? { error: 'плагин остановлен' }
        : (require('./terminals') as typeof import('./terminals.js')).showFromPlugin(projectNow(p), String(sid), o),
    /** Hide a shown tab back (d307): the terminal keeps working, and the window removes it from the strip. */
    hideTab: async (sid: string) =>
      insts.get(key) !== inst
        ? { error: 'плагин остановлен' }
        : (require('./terminals') as typeof import('./terminals.js')).hideFromPlugin(projectNow(p), String(sid)),
    /**
     * A Windows notification about a project tab (t1126): state is waiting or done, text is a line instead of the tab name in the title.
     * It has the same sid as the state notification (sound.js): a new one replaces the old one, and a click opens the tab, a hidden one too (t1061).
     */
    notify: (o: { sid: string; state: string; text: string }) => {
      if ((insts.get(key) !== inst && !inst.closing) || !o || typeof o.sid !== 'string') return;
      const pn = projectNow(p);
      (require('./notify') as typeof import('./notify.js')).show(
        {
          sid: o.sid,
          state: String(o.state),
          project: pn.path,
          name: pn.name,
          tab: String(o.text || '').slice(0, 200),
          hidden: true,
          on: settings.get().notify !== false,
        },
        `${o.sid} ${pl.id}`,
        log,
      );
    },
  });
  try {
    fs.mkdirSync(dataDir, { recursive: true });
    const mod = require(pl.main);
    const make = typeof mod === 'function' ? mod : mod && typeof mod.default === 'function' ? mod.default : null;
    if (!make) throw new Error('main.js должен отдавать функцию (ctx) => ({ handle, stop })');
    const api = make(pc);
    if (!api || typeof api.handle !== 'function') throw new Error('фабрика не вернула { handle }');
    inst.api = api;
    c.log(
      `плагин ${pl.id}: главная часть подключена для ${p.path} (${pl.main})${typeof api.stop === 'function' ? '' : ', без stop()'}`,
    );
  } catch (e) {
    inst.error = `главная часть не подключилась: ${errText(e)}`;
    c.log(`плагин ${pl.id}: ${inst.error}${e instanceof Error && e.stack ? `\n${e.stack}` : ''}`);
    // The factory managed to subscribe to onState and then failed (t1583): we remove the subscriptions, so events do not go to the failed plugin.
    for (const off of inst.offs.splice(0)) {
      try {
        off();
      } catch {
        /* an unsubscribe must not get in the way */
      }
    }
    forget(pl.id, pl.dir);
  }
  return inst;
}

/** A plugin by id from the plugin folders; null means there is none. */
function find(id: string): PluginFull | null {
  const c = ctx as { dataDir: string; log: (m: string) => void };
  return plugins.full(plugins.dirsOf(c.dataDir), c.log).find((x) => x.id === id) || null;
}

/**
 * Core parts (docs/main-design.md §8.3): the built-in code that had channels of its own (credits:grants, history:waits, …) answers behind plugin:call.
 * The interface is internal, not the published v1: handle(cmd, args, from) with the caller, and cmds are the commands the part takes.
 * A command is the full old channel name (plugin:call('credits', 'credits:grants', args)): it collides with no command of a bridge part of the same plugin
 * (tasks has summary and open, credits has grants), and the sender check takes it as it is, so a refusal line reads as before, «вызов credits:grants отклонён».
 * For a core part the bridge adds neither its «плагин выключен» check nor its catch: the part answers off and errors itself, as its channel did.
 * own are the commands whose sender check is the part's own, not sender.allowed: the browser's snapshot editor (editor.html next to the plugin, not a page
 * of renderer\) is checked by its editorOf, the plugins' own windows (automations, tasks, dashboard) by their fromWindow, so the caller carries the
 * IPC event itself (event). Such a window reaches only its own plugin's commands: another plugin's own commands refuse it by their own check, and
 * every other command by sender.allowed (its page is not in renderer\).
 * The kind pluginWindow is a plugin's own window main opened, editor the snapshot editor (main/plugin-windows.js kindOf); page is any other page.
 */
export type Caller = {
  kind: 'project' | 'projects' | 'pluginWindow' | 'editor' | 'page';
  project: Project | null;
  webContents: Electron.WebContents;
  event?: Electron.IpcMainInvokeEvent;
};
export type CorePart = { cmds: Set<string>; own: Set<string>; handle: (cmd: string, args: any[], from: Caller) => any };
/** What a core part gets at registration (attach). */
export type CoreHost = { sharedPage: (wc: Electron.WebContents) => boolean };
const cores = new Map<string, CorePart>();

/**
 * Main registers a core part where its channel was registered. attach, if the part has it, gets the bridge's helpers once.
 * A part registered again under the same id adds its commands and keeps its first handle: the browser registers the three
 * commands of its switch with the Projects window (registerSwitch) and the rest with the project window (register), as its
 * channels were, so a launch with only the Projects window has only those three.
 */
export function registerCore(
  id: string,
  part: { cmds: string[]; own?: string[]; handle: CorePart['handle']; attach?: (host: CoreHost) => void },
): void {
  const had = cores.get(id);
  if (had) {
    for (const cmd of part.cmds) had.cmds.add(cmd);
    for (const cmd of part.own || []) had.own.add(cmd);
    return;
  }
  cores.set(id, { cmds: new Set(part.cmds), own: new Set(part.own || []), handle: part.handle });
  if (typeof part.attach === 'function') part.attach({ sharedPage });
}

/**
 * A page of the shared preload (main/preload.cjs): a project window or the Projects window. A core part's event goes there as plugin:event;
 * a plugin's own window keeps its own channel until its preload moves.
 */
function sharedPage(wc: Electron.WebContents): boolean {
  const k = callerOf(wc).kind;
  return k === 'project' || k === 'projects';
}

/** The commands of the core parts as [id, cmd], for probes and the transcripts' sweep of every channel. */
export const coreCommands = (): string[][] =>
  [...cores].flatMap(([id, part]) => [...part.cmds].map((cmd) => [id, cmd]));

/** The core part that takes (id, cmd), or null; a crooked id or cmd is not a core call. */
const coreOf = (id: unknown, cmd: unknown): CorePart | null => {
  if (typeof id !== 'string' || typeof cmd !== 'string') return null;
  const part = cores.get(id);
  return part && part.cmds.has(cmd) ? part : null;
};

/** Who called: a project window, the Projects window, or another page of the program. */
function callerOf(wc: Electron.WebContents): Caller {
  const project = wins.projectOf(wc);
  if (project) return { kind: 'project', project, webContents: wc };
  const pw = (require('./projects-window') as typeof import('./projects-window.js')).current();
  return {
    kind:
      pw && pw.webContents === wc
        ? 'projects'
        : (require('./plugin-windows') as typeof import('./plugin-windows.ts')).kindOf(wc) || 'page',
    project: null,
    webContents: wc,
  };
}

/**
 * The channel plugin:call, once per process, from the start of the app (main.js): the Projects window calls core parts before any project window opens.
 * A call that needs a project from a window without one answers { error: 'окно без проекта' } (D-025).
 */
export function serve(c: { dataDir: string; log: (m: string) => void }): void {
  ctx = ctx || c;
  if (registered) return;
  registered = true;
  // Through main's IPC adapter (Migration 04 S6): its sender check is this handler's own (OWN_CHECK of main/ipc/adapter.ts).
  (require('./ipc/adapter') as typeof import('./ipc/adapter.ts')).part('plugins')(
    'plugin:call',
    async (e, id, cmd, args) => {
      const core = coreOf(id, cmd);
      if (core) {
        const c = cmd as string;
        const own = core.own.has(c);
        if (!own && !sender.allowed(e, c)) return sender.refused();
        return core.handle(
          c,
          Array.isArray(args) ? args : [],
          own ? { ...callerOf(e.sender), event: e } : callerOf(e.sender),
        );
      }
      if (!sender.allowed(e, 'plugin:call')) return sender.refused();
      const p = wins.projectOf(e.sender);
      if (!p) return { error: 'окно без проекта' };
      return callIn(p, id, cmd, args);
    },
  );
  watchOff();
}

/**
 * The project windows; project-window.js calls it.
 */
export function register(c: { dataDir: string; log: (m: string) => void }, w: Wins): void {
  wins = w;
  serve(c);
}

/** If a plugin is turned off in Settings, its main parts stop; if it is turned on again, they are attached at the first call anew. One subscription per process. */
let watching = false;
function watchOff(): void {
  if (watching) return;
  watching = true;
  settings.onChange((s: any) => {
    mainRefused.clear();
    for (const [key, inst] of [...insts]) {
      const on = typeof s.plugins[inst.id] === 'boolean' ? s.plugins[inst.id] : null;
      if (on === false) stopInst(key, 'плагин выключен');
      else if (inst.own && !settings.pluginMainOn(inst.id)) stopInst(key, 'снята галочка «главная часть»');
    }
  });
}

/** Refusals for a missing checkbox that are already in the journal: id and project id, so one line per window and not one per call. */
const mainRefused = new Set<string>();

/**
 * A user plugin without the "main part" checkbox (t1384): main.js is a require in the main process with all the program's rights,
 * so without the person's separate consent it is not loaded. The user plugin's window works, and call answers { error }.
 */
function mainOff(id: string, p: Project) {
  const key = `${id}\n${p.id}`;
  if (!mainRefused.has(key)) {
    mainRefused.add(key);
    (ctx as any).log(
      `плагин ${id}: главная часть не загружена — свой плагин, галочки «главная часть» в «Настройках» нет (${p.path || 'вне окна проекта'})`,
    );
  }
  return {
    error: tr('bridge.err1', 'главная часть плагина {id} не включена: галочка «главная часть» в «Настройках»', { id }),
    mainOff: true,
  };
}

/** A call of a plugin's main part for a project: the same path for the window (plugin:call) and for a terminal (callFor). */
async function callIn(p: Project, id: unknown, cmd: unknown, args: unknown): Promise<any> {
  const c = ctx as { dataDir: string; log: (m: string) => void };
  if (typeof id !== 'string' || !ID_RE.test(id)) return { error: 'неверное имя плагина' };
  if (typeof cmd !== 'string' || !cmd || cmd.length > 200) return { error: 'неверная команда плагина' };
  const key = `${id}\n${p.id}`;
  let inst = insts.get(key);
  if (!inst) {
    const pl = find(id);
    if (!pl) return { error: `нет плагина ${id}` };
    if (!pl.main) return { error: `у плагина ${id} нет главной части (поле main в plugin.json)` };
    if (!settings.pluginOn(id, pl.defaultOn)) return { error: `плагин ${id} выключен` };
    if (pl.own && !settings.pluginMainOn(id)) return mainOff(id, p);
    inst = instOf(pl, p);
  } else if (!settings.pluginOn(id, inst.defaultOn)) return { error: `плагин ${id} выключен` };
  else if (inst.own && !settings.pluginMainOn(id)) return mainOff(id, p);
  if (!inst.api || !inst.api.handle) return { error: inst.error || 'главная часть не подключилась' };
  try {
    return await inst.api.handle(cmd, ...(Array.isArray(args) ? args : []));
  } catch (err) {
    c.log(`плагин ${id}: ошибка в handle(${cmd}): ${err instanceof Error ? err.stack : err}`);
    return { error: errText(err) };
  }
}

/**
 * A call from the main process on behalf of a project window (t1050: kermach roadmap run from a terminal, the channel plugins\browser\cli.js).
 * The window must be open: the agent's tab opens in it, and the plugin instance lives while the window lives. With no window the answer is { error, closed: true }.
 */
export async function callFor(projectId: string, id: string, cmd: string, args: any[]): Promise<any> {
  const w = wins.windowFor(projectId);
  const p = w && !w.isDestroyed() && !w.webContents.isDestroyed() ? wins.projectOf(w.webContents) : null;
  if (!p) return { error: 'окно проекта закрыто — откройте проект в Kermach', closed: true };
  return callIn(p, id, cmd, args);
}

/** A marker project for an instance outside a project window (t1127): no project has this id, so closeProject never receives it. */
const OUTSIDE = Object.freeze({ id: '*', name: '', path: '' }) as Project;

/**
 * A call of a plugin's main part not from a project window (t1127: the Projects window asks the History plugin about all projects).
 * There is one instance per plugin and it lies in insts: forget does not erase the plugin's code while it is alive, otherwise the next project window
 * would load a second module, and with it a second index thread on the same database. send and terminals come from the caller's hooks, not from a project window.
 */
export async function callOutside(
  id: string,
  cmd: string,
  args: any[],
  hooks: Hooks,
  c: { dataDir: string; log: (m: string) => void },
): Promise<any> {
  // The Projects window asks before the first project window has opened (register), so we take the caller's dataDir and log.
  ctx = ctx || c;
  watchOff();
  const key = `${id}\n${OUTSIDE.id}`;
  if (!insts.has(key)) {
    const pl = find(id);
    if (!pl || !pl.main) return { error: `нет главной части плагина ${id}` };
    if (!settings.pluginOn(id, pl.defaultOn)) return { error: `плагин ${id} выключен`, off: true };
    if (pl.own && !settings.pluginMainOn(id)) return mainOff(id, OUTSIDE);
    outsideHooks.set(key, hooks);
  }
  return callIn(OUTSIDE, id, cmd, args);
}
type Hooks = { send: (event: string, payload: any) => void; terminals: () => Promise<any> };
const outsideHooks = new Map<string, Hooks>();

/** The project window closed: its instances stop, and failed attempts are forgotten. */
export function closeProject(projectId: string): void {
  for (const [key, inst] of [...insts]) if (inst.project.id === projectId) stopInst(key, 'окно проекта закрыто');
}

/** How many instances are alive, for probes and the journal. */
export const count = (): number => insts.size;
