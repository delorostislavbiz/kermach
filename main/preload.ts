// The window's bridge to the terminal: the page can use only these calls, and Node and files are not available to it.
// Built to dist/main/preload.cjs (build/pack-main.mjs). It runs sandboxed before the first paint, so it requires nothing
// but `electron`: the contract is used for types only (docs/main-design.md §1.7). Every member's arguments and answer
// come from the contract: the object ends with `satisfies KermachBridge` (contract/bridge.ts).
import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type { AnswerOf, KermachBridge, PayloadOf, Tag } from '../contract/bridge.ts';
import type { EventArgs, EventName } from '../contract/events.ts';
import type { PluginEvent } from '../contract/plugin.ts';

// t1409: a window on the kermach-app scheme is a new origin, with an empty localStorage. Once, we carry over a snapshot from file:// (main\legacy-storage.js).
// The kermach.legacy mark means "already carried over": a key that the window removed itself will not come back. Existing keys are not overwritten.
try {
  if (location.protocol === 'kermach-app:' && localStorage.getItem('kermach.legacy') === null) {
    const old = ipcRenderer.sendSync('storage:legacy') as AnswerOf<'storage:legacy'>;
    // null means there is no snapshot (not taken, or already carried over earlier): we do not set the mark and will ask again next time.
    if (old) {
      for (const k of Object.keys(old)) if (localStorage.getItem(k) === null) localStorage.setItem(k, String(old[k]));
      localStorage.setItem('kermach.legacy', '1');
      ipcRenderer.send('storage:legacy-done');
    }
  }
} catch {
  // no localStorage on this page (not kermach-app:, or the storage is refused): nothing to carry over
}

/** The calls of the channels, typed by the contract: the channel's arguments and its answer. */
type Args<T extends Tag> = [PayloadOf<T>] extends [void]
  ? []
  : PayloadOf<T> extends ReadonlyArray<unknown>
    ? PayloadOf<T>
    : [PayloadOf<T>];
const invoke = <T extends Tag>(ch: T, ...a: Args<T>): Promise<AnswerOf<T>> =>
  ipcRenderer.invoke(ch, ...(a as ReadonlyArray<unknown>));
const send = <T extends Tag>(ch: T, ...a: Args<T>): void => ipcRenderer.send(ch, ...(a as ReadonlyArray<unknown>));
const sendSync = <T extends Tag>(ch: T): AnswerOf<T> => ipcRenderer.sendSync(ch);

/** The subscriptions of plugin.on: { id, event, cb }. The channel plugin:event has one listener, pluginEvent, set at the first subscription. */
type PluginSub = { readonly id: string; readonly event: string; readonly cb: (payload: unknown) => void };
const pluginSubs = new Set<PluginSub>();
let pluginListening = false;
const pluginEvent = (_e: unknown, m: PluginEvent | undefined): void => {
  if (!m) return;
  // A copy: a callback may unsubscribe itself or subscribe another one.
  for (const s of Array.from(pluginSubs)) {
    if (s.id !== m.id || s.event !== m.event) continue;
    try {
      s.cb(m.payload);
    } catch (err) {
      console.error(err);
    }
  }
};

/**
 * A page's subscription to an event main pushes (contract/events.ts): `on*` returns the function that removes it
 * (Migration 04 S6). The listener gets the event's arguments as main's emit sent them.
 */
const listen = <N extends EventName>(name: N, f: (e: unknown, ...a: EventArgs<N>) => void): (() => void) => {
  const g = f as (e: unknown, ...a: unknown[]) => void;
  ipcRenderer.on(name, g);
  return () => {
    ipcRenderer.removeListener(name, g);
  };
};

const bridge = {
  // The buttons of the custom title bar.
  win: {
    minimize: () => send('win:min'),
    maximize: () => send('win:max'),
    close: () => send('win:close'),
    // The window lost focus, as told by the main process and not by the page's blur (t154): the same blur happens when focus moves into a site page.
    onBlur: (cb: () => void) => listen('win:blur', () => cb()),
    // The window is in focus again, as told by the main process (t484): the page's focus does not arrive when a click went straight into a site tab.
    onFocus: (cb: () => void) => listen('win:focus', () => cb()),
  },
  // A full stop (t147): the daemon with all tabs, and the program. If an agent is working or waits for an answer, a question comes first.
  // The answer: true means the stop is running, false means the person refused.
  app: {
    stopAll: () => invoke('app:stop-all'),
    // What an empty project window opens by itself (t360): '' means nothing, with the choice buttons; otherwise claude, codex or shell (KERMACH_AUTOSTART).
    autostart: () => invoke('app:autostart'),
  },
  // The Projects window.
  projects: {
    list: () => invoke('projects:list'),
    pickFolder: (kind?: Args<'projects:pick'>[0]) => invoke('projects:pick', kind),
    presets: () => invoke('projects:presets'),
    create: (o: PayloadOf<'projects:create'>) => invoke('projects:create', o),
    add: (dir: string) => invoke('projects:add', dir),
    orcaHas: () => invoke('projects:orcaHas'),
    orcaImport: () => invoke('projects:orcaImport'),
    open: (id: string) => send('projects:open', id),
    // The Projects window is a section in the project window header (t2108, main.js).
    window: () => invoke('projects:window'),
    update: (id: string, look: Args<'projects:update'>[1]) => invoke('projects:update', id, look),
    remove: (id: string) => invoke('projects:remove', id),
    canCopy: (id: string) => invoke('projects:canCopy', id),
    copy: (id: string) => invoke('projects:copy', id),
    isCopy: (id: string) => invoke('projects:isCopy', id),
    removeCopy: (id: string, force?: unknown) => invoke('projects:removeCopy', id, !!force),
    canHistory: (id: string) => invoke('projects:canHistory', id),
    enableHistory: (id: string) => invoke('projects:enableHistory', id),
    collapse: (keys: Args<'projects:collapse'>[0], shut: boolean) => invoke('projects:collapse', keys, shut),
    setMode: (mode: string) => invoke('projects:mode', mode),
    setSection: (section: string) => invoke('projects:section', section),
    groupPlace: (id: string, index: number) => invoke('projects:groupPlace', id, index),
    groupAdd: (name: string, projectId?: Args<'projects:groupAdd'>[1]) => invoke('projects:groupAdd', name, projectId),
    groupRename: (id: string, name: string) => invoke('projects:groupRename', id, name),
    groupMove: (id: string, step: number) => invoke('projects:groupMove', id, step),
    groupRemove: (id: string) => invoke('projects:groupRemove', id),
    setGroup: (id: string, groupId: string | null) => invoke('projects:setGroup', id, groupId),
    onChanged: (cb: () => void) => listen('projects:changed', () => cb()),
  },
  // The project window: which project it has and its taskbar icon. onChanged means the project's colour or icon changed.
  project: {
    info: () => invoke('project:info'),
    setIcon: (dataUrl: string) => send('win:icon', dataUrl),
    onChanged: (cb: () => void) => listen('project:changed', () => cb()),
  },
  // The Projects section in the project window's left panel (t2073, main.js rail): all projects with a state dot; open brings the window forward or opens it.
  rail: {
    list: () => invoke('projects:rail'),
    open: (id: string) => send('projects:railOpen', id),
    onChanged: (cb: () => void) => listen('projects:railChanged', () => cb()),
  },
  // The project window's layout (t397, main\layout.js): get when the window opens, set after a change. The project is taken from the window.
  layout: {
    get: () => invoke('layout:get'),
    set: (data: Args<'layout:set'>[0]) => invoke('layout:set', data),
  },
  // The project window's terminals (main\terminals.js). Each one goes by its own sid.
  term: {
    // open, when the window opens: tabs without a live terminal are started again (main\terminals.js).
    list: (open?: PayloadOf<'term:list'>) => invoke('term:list', open || {}),
    // The daemon did not accept the sleep threshold from Settings (t1836): { refused }.
    sleepState: () => invoke('term:sleepState'),
    // opts is a tab from a plugin (t253): { args, cwd, env, title, prompt }, checked by the main process (terminals.js, checkExtra).
    create: (kind: string, cols: number, rows: number, opts?: PayloadOf<'term:create'>['opts']) =>
      invoke('term:create', { kind, cols, rows, opts }),
    attach: (sid: string, cols: number, rows: number) => invoke('term:attach', { sid, cols, rows }),
    write: (sid: string, data: string) => send('term:write', { sid, data }),
    // A snapshot and a description from the page go into the agent's terminal (t38, t39); the main process checks the agent and cleans the text. The answer says whether it was inserted.
    paste: (sid: string, text: string, mode?: string) => invoke('term:paste', { sid, text, mode }),
    // The "[Image #N]" picture of this tab's Claude conversation (t1148): { url } or { missing: true }.
    image: (sid: string, n: number) => invoke('term:image', { sid, n }),
    resize: (sid: string, cols: number, rows: number) => send('term:resize', { sid, cols, rows }),
    update: (sid: string, fields: PayloadOf<'term:update'>['fields']) => invoke('term:update', { sid, fields }),
    close: (sid: string) => invoke('term:close', { sid }),
    reorder: (sids: ReadonlyArray<string>) => invoke('term:reorder', { sids }),
    // A hidden tab (t1059) goes onto the strip: the "in background" button (t1061).
    unhide: (sid: string) => invoke('term:unhide', { sid }),
    // A tab was opened on screen (t1470): the daemon clears "not looked at".
    seen: (sid: string) => send('term:seen', { sid }),
    // And back: "Hide in background" in the tab menu (d307); onHide means the tab was hidden (by the menu or a plugin): the window removes it from the strip.
    hide: (sid: string) => invoke('term:hide', { sid }),
    warm: (sid: string, on?: unknown) => invoke('term:warm', { sid, on: !!on }),
    // The context window of a Claude tab (t2081): value is a token count as a string or '' ("as for everyone"); ctxDefault is the shared value from the Claude settings;
    // restart restarts the tab with the same conversation, so that the new window takes effect.
    ctxWin: (sid: string, value: string | number) => invoke('term:ctxWin', { sid, value }),
    ctxDefault: () => invoke('term:ctxDefault'),
    restart: (sid: string, cols: number, rows: number) => invoke('term:restart', { sid, cols, rows }),
    onHide: (cb: (sid: string) => void) => listen('term:hide', (_e, m) => cb(m.sid)),
    onData: (cb: (sid: string, data: string) => void) => listen('term:data', (_e, m) => cb(m.sid, m.data)),
    // The attach mark (Migration 05, D-047): the tab's output before it is old, the snapshot after it holds it all. Only a new page gets it.
    onAttached: (cb: (sid: string) => void) => listen('term:attached', (_e, m) => cb(m.sid)),
    onExit: (cb: (sid: string, code: number | null, state: 'error' | 'exited') => void) =>
      listen('term:exit', (_e, m) => cb(m.sid, m.code, m.state)),
    onChanged: (cb: () => void) => listen('term:changed', () => cb()),
    onLost: (cb: () => void) => listen('term:lost', () => cb()),
    // A plugin's main part opened a tab (ctx.openTab, t253): the window shows it.
    onShow: (cb: (sid: string) => void) => listen('term:show', (_e, m) => cb(m.sid)),
  },
  // The project window's plugins (main\plugins.js): { id, name, url } for each.
  plugins: {
    list: () => invoke('plugins:list'),
  },
  // A plugin's main part (main\plugin-bridge.js, t256): one channel for all plugins, so a new plugin does not edit this file.
  // call is the answer of the plugin's handle(cmd, ...args) or { error }; on is an event ctx.send(event, payload), and it returns the unsubscribe function.
  plugin: {
    call: (id: string, cmd: string, ...args: ReadonlyArray<unknown>) => invoke('plugin:call', id, cmd, args),
    // One listener on the channel for all subscriptions: the core parts (markdown's open documents, history, automations) and the plugins
    // together pass Node's 10 listeners of one channel, and that printed MaxListenersExceededWarning into the window console (t1315-moved).
    on: (id: string, event: string, cb: (payload: unknown) => void) => {
      const sub: PluginSub = { id, event, cb };
      pluginSubs.add(sub);
      if (!pluginListening) {
        pluginListening = true;
        ipcRenderer.on('plugin:event', pluginEvent as (e: unknown, ...a: unknown[]) => void);
      }
      return () => {
        pluginSubs.delete(sub);
      };
    },
  },
  // The Automations plugin (plugins\automations\app.js, t252) is a core part: plugin.call('automations', 'auto:summary', project) and
  // plugin.call('automations', 'auto:open', { project }); plugin.on('automations', 'changed').
  // The Tasks plugin for the Projects window header (plugins\tasks\app.js, t2153) is a core part: plugin.call('tasks', 'tasks:summary') is { n } for today
  // and overdue across all projects, or { off: true }; plugin.call('tasks', 'tasks:open') opens the window.
  // The Dashboard window (main\dashboard-window.js, t1402) is a core part: plugin.call('dashboard', 'dashboard:open').
  // The History plugin for the Projects window (plugins\history\app.js, t1127) is a core part: plugin.call('history', 'history:waits', fresh), plugin.on('history', 'changed').
  // The Markdown plugin (plugins\markdown\main.js, t220) is a core part: plugin.call('markdown', 'markdown:read', file) and so on (the plugin's window.js).
  // The Browser (plugins\browser\main.js) is a core part: plugin.call('browser', 'browser:list') and so on (plugins\browser\window.js, the Settings
  // dialog); its events are plugin.on('browser', 'open' | 'views' | 'marks' | 'perms' | 'shared'). browser:save does not wait for its answer (D-018).
  // The program settings (main\settings.js, t181): { uiZoom, termFont, sound, lang }. set accepts some of the fields and answers with all of them.
  settings: {
    get: () => invoke('settings:get'),
    set: (patch: Args<'settings:set'>[0]) => invoke('settings:set', patch),
    // The folder of new projects and of Inbox (t1286): pickDir is the system picker, with '' meaning cancel; dir writes it, and the answer is the settings or { error }.
    pickDir: (key: string) => invoke('settings:pickDir', key),
    dir: (key: string, value?: Args<'settings:dir'>[1]) => invoke('settings:dir', key, value),
    // The window theme (t257): { id, kind, window, terminal } or null, meaning no scheme is chosen or the Themes plugin is absent. Synchronous: renderer\theme.js sets the colours before drawing.
    look: () => sendSync('settings:look'),
    // The Themes plugin's schemes for the Theme list in Settings (t723): [{ id, name, kind }], synchronous.
    schemes: () => sendSync('settings:schemes'),
    // The language dictionary for the window (t258): { lang, dict } or null, synchronous, before drawing. renderer\i18n.js reads it.
    dict: () => sendSync('settings:dict'),
    // The version number from package.json (t1264), synchronous: Settings shows it at the bottom.
    version: () => sendSync('settings:version'),
    // It returns the unsubscribe function (t218): the Browser subscribes at every turning on and unsubscribes at turning off.
    onChanged: (cb: (s: EventArgs<'settings:changed'>[0]) => void) => listen('settings:changed', (_e, s) => cb(s)),
    // Migration 05: the first read of a new page, one call before its first paint (docs/renderer-design.md §2). The
    // legacy pages never call it.
    first: (ask?: Args<'settings:first'>[0]) => invoke('settings:first', ask),
  },
  // Migration 05: the four preferences main keeps (main/window-prefs.ts). The legacy pages never call them.
  prefs: {
    get: () => invoke('prefs:get'),
    set: (patch: Args<'prefs:set'>[0]) => invoke('prefs:set', patch),
    import: (found: Args<'prefs:import'>[0]) => invoke('prefs:import', found),
    onChanged: (cb: (p: EventArgs<'prefs:changed'>[0]) => void) => listen('prefs:changed', (_e, p) => cb(p)),
  },
  // The update check on a click (main\update.js, t1623): the window passes no addresses or paths. onProgress returns the unsubscribe function.
  update: {
    check: () => invoke('update:check'),
    download: () => invoke('update:download'),
    cancel: () => invoke('update:cancel'),
    install: () => invoke('update:install'),
    open: () => invoke('update:open'),
    onProgress: (cb: (v: number) => void) => listen('update:progress', (_e, v) => cb(v)),
  },
  // The Anthropic API key for a credits tab (main\api-key.js, t1356): get is { mode, has, masked, cmd, budget, model }, without the key;
  // save is { key } | { cmd } | { budget, model } | { clear: true }, and the answer is the same or { error }; check is { ok, error?, cost? }.
  apiKey: {
    get: () => invoke('apikey:get'),
    save: (patch: Args<'apikey:save'>[0]) => invoke('apikey:save', patch),
    check: () => invoke('apikey:check'),
    // Credit grants (t1521) are the credits core part: plugin.call('credits', 'credits:grants', op, arg) (docs/main-design.md §8.3).
  },
  // System agents (main\agents.js, t183): [{ id, title, found, enabled, builtin }], the whole catalog, searched on every call.
  // The "+" menu shows found && enabled && !builtin; the launch is term.create('agent:<id>'). A turning on or off goes through settings.onChanged (the agents field).
  // Named Claude agents (t251): [{ name, description, mode, source }] from ~/.claude/agents and the window project's .claude\agents;
  // the launch is term.create('claude', cols, rows, { agent: name }).
  agents: {
    list: () => invoke('agents:list'),
    named: () => invoke('agents:named'),
  },
  // The Codex hook (main\terminals.js, t797): the result of the check on Codex itself, { args, state: 'ok' | 'fixed' | 'off', version, why, at }, or null until
  // it was checked (the check runs at the first Codex tab); recheck checks again, and the answer is the same or { error }.
  codexHook: {
    status: () => invoke('codexHook:status'),
    recheck: () => invoke('codexHook:recheck'),
  },
  // Custom svg tab icons (main\tab-look.js, t2117): list is synchronous [{ id, name, vb, body }]; add(file text, name) gives { id, list } or { error };
  // remove(id) gives { list }; onChanged is the list after a change in any window.
  tabIcons: {
    list: () => sendSync('tabIcons:list'),
    add: (text: string, name?: Args<'tabIcons:add'>[1]) => invoke('tabIcons:add', text, name),
    remove: (id: string) => invoke('tabIcons:remove', id),
    onChanged: (cb: (v: EventArgs<'tabIcons:changed'>[0]) => void) => listen('tabIcons:changed', (_e, v) => cb(v)),
  },
  log: (msg: string) => send('term:log', msg),
  // The path of a dropped file (t62): Electron's File has no path field, and only webUtils gives the path, and only here.
  filePath: (file: object) => webUtils.getPathForFile(file as File),
  // A link from a terminal (t58): an http(s) address or a full file path. The answer is {} or { error }.
  // from is who opened it, for the journal only (t895): 'browser' is the site tab's button, 'agents' is the Agents window, 'markdown' is the markdown viewer (t902); without it, a terminal.
  openLink: (target: string, from?: Args<'link:open'>[1]) => invoke('link:open', target, from),
  linkHas: (target?: Args<'link:has'>[0]) => invoke('link:has', target),
  linkProject: (target: string) => invoke('link:project', target),
  linkTerminal: (target: string) => invoke('link:terminal', target),
  clipRead: () => invoke('clip:read'),
  clipWrite: (text: string) => send('clip:write', text),
} satisfies KermachBridge;
contextBridge.exposeInMainWorld('kermach', bridge);
// The bridge's old name from before t1307: a person's plugins (%APPDATA%\Kermach\plugins, t855) may call window.terminalus. Until 1.0.
contextBridge.exposeInMainWorld('terminalus', bridge);
