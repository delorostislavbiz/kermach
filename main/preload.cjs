// The window's bridge to the terminal: the page can use only these calls, and Node and files are not available to it.
const { contextBridge, ipcRenderer, webUtils } = require('electron');

// t1409: a window on the kermach-app scheme is a new origin, with an empty localStorage. Once, we carry over a snapshot from file:// (main\legacy-storage.js).
// The kermach.legacy mark means "already carried over": a key that the window removed itself will not come back. Existing keys are not overwritten.
try {
  if (location.protocol === 'kermach-app:' && localStorage.getItem('kermach.legacy') === null) {
    const old = ipcRenderer.sendSync('storage:legacy');
    // null means there is no snapshot (not taken, or already carried over earlier): we do not set the mark and will ask again next time.
    if (old) {
      for (const k of Object.keys(old)) if (localStorage.getItem(k) === null) localStorage.setItem(k, String(old[k]));
      localStorage.setItem('kermach.legacy', '1');
      ipcRenderer.send('storage:legacy-done');
    }
  }
} catch {}

const bridge = {
  // The buttons of the custom title bar.
  win: {
    minimize: () => ipcRenderer.send('win:min'),
    maximize: () => ipcRenderer.send('win:max'),
    close: () => ipcRenderer.send('win:close'),
    // The window lost focus, as told by the main process and not by the page's blur (t154): the same blur happens when focus moves into a site page.
    onBlur: (cb) => ipcRenderer.on('win:blur', () => cb()),
    // The window is in focus again, as told by the main process (t484): the page's focus does not arrive when a click went straight into a site tab.
    onFocus: (cb) => ipcRenderer.on('win:focus', () => cb()),
  },
  // A full stop (t147): the daemon with all tabs, and the program. If an agent is working or waits for an answer, a question comes first.
  // The answer: true means the stop is running, false means the person refused.
  app: {
    stopAll: () => ipcRenderer.invoke('app:stop-all'),
    // What an empty project window opens by itself (t360): '' means nothing, with the choice buttons; otherwise claude, codex or shell (KERMACH_AUTOSTART).
    autostart: () => ipcRenderer.invoke('app:autostart'),
  },
  // The Projects window.
  projects: {
    list: () => ipcRenderer.invoke('projects:list'),
    pickFolder: (kind) => ipcRenderer.invoke('projects:pick', kind),
    presets: () => ipcRenderer.invoke('projects:presets'),
    create: (o) => ipcRenderer.invoke('projects:create', o),
    add: (dir) => ipcRenderer.invoke('projects:add', dir),
    orcaHas: () => ipcRenderer.invoke('projects:orcaHas'),
    orcaImport: () => ipcRenderer.invoke('projects:orcaImport'),
    open: (id) => ipcRenderer.send('projects:open', id),
    // The Projects window is a section in the project window header (t2108, main.js).
    window: () => ipcRenderer.invoke('projects:window'),
    update: (id, look) => ipcRenderer.invoke('projects:update', id, look),
    remove: (id) => ipcRenderer.invoke('projects:remove', id),
    canCopy: (id) => ipcRenderer.invoke('projects:canCopy', id),
    copy: (id) => ipcRenderer.invoke('projects:copy', id),
    isCopy: (id) => ipcRenderer.invoke('projects:isCopy', id),
    removeCopy: (id, force) => ipcRenderer.invoke('projects:removeCopy', id, !!force),
    canHistory: (id) => ipcRenderer.invoke('projects:canHistory', id),
    enableHistory: (id) => ipcRenderer.invoke('projects:enableHistory', id),
    collapse: (keys, shut) => ipcRenderer.invoke('projects:collapse', keys, shut),
    setMode: (mode) => ipcRenderer.invoke('projects:mode', mode),
    setSection: (section) => ipcRenderer.invoke('projects:section', section),
    groupPlace: (id, index) => ipcRenderer.invoke('projects:groupPlace', id, index),
    groupAdd: (name, projectId) => ipcRenderer.invoke('projects:groupAdd', name, projectId),
    groupRename: (id, name) => ipcRenderer.invoke('projects:groupRename', id, name),
    groupMove: (id, step) => ipcRenderer.invoke('projects:groupMove', id, step),
    groupRemove: (id) => ipcRenderer.invoke('projects:groupRemove', id),
    setGroup: (id, groupId) => ipcRenderer.invoke('projects:setGroup', id, groupId),
    onChanged: (cb) => ipcRenderer.on('projects:changed', () => cb()),
  },
  // The project window: which project it has and its taskbar icon. onChanged means the project's colour or icon changed.
  project: {
    info: () => ipcRenderer.invoke('project:info'),
    setIcon: (dataUrl) => ipcRenderer.send('win:icon', dataUrl),
    onChanged: (cb) => ipcRenderer.on('project:changed', () => cb()),
  },
  // The Projects section in the project window's left panel (t2073, main.js rail): all projects with a state dot; open brings the window forward or opens it.
  rail: {
    list: () => ipcRenderer.invoke('projects:rail'),
    open: (id) => ipcRenderer.send('projects:railOpen', id),
    onChanged: (cb) => ipcRenderer.on('projects:railChanged', () => cb()),
  },
  // The project window's layout (t397, main\layout.js): get when the window opens, set after a change. The project is taken from the window.
  layout: {
    get: () => ipcRenderer.invoke('layout:get'),
    set: (data) => ipcRenderer.invoke('layout:set', data),
  },
  // The project window's terminals (main\terminals.js). Each one goes by its own sid.
  term: {
    // open, when the window opens: tabs without a live terminal are started again (main\terminals.js).
    list: (open) => ipcRenderer.invoke('term:list', open || {}),
    // The daemon did not accept the sleep threshold from Settings (t1836): { refused }.
    sleepState: () => ipcRenderer.invoke('term:sleepState'),
    // opts is a tab from a plugin (t253): { args, cwd, env, title, prompt }, checked by the main process (terminals.js, checkExtra).
    create: (kind, cols, rows, opts) => ipcRenderer.invoke('term:create', { kind, cols, rows, opts }),
    attach: (sid, cols, rows) => ipcRenderer.invoke('term:attach', { sid, cols, rows }),
    write: (sid, data) => ipcRenderer.send('term:write', { sid, data }),
    // A snapshot and a description from the page go into the agent's terminal (t38, t39); the main process checks the agent and cleans the text. The answer says whether it was inserted.
    paste: (sid, text, mode) => ipcRenderer.invoke('term:paste', { sid, text, mode }),
    // The "[Image #N]" picture of this tab's Claude conversation (t1148): { url } or { missing: true }.
    image: (sid, n) => ipcRenderer.invoke('term:image', { sid, n }),
    resize: (sid, cols, rows) => ipcRenderer.send('term:resize', { sid, cols, rows }),
    update: (sid, fields) => ipcRenderer.invoke('term:update', { sid, fields }),
    close: (sid) => ipcRenderer.invoke('term:close', { sid }),
    reorder: (sids) => ipcRenderer.invoke('term:reorder', { sids }),
    // A hidden tab (t1059) goes onto the strip: the "in background" button (t1061).
    unhide: (sid) => ipcRenderer.invoke('term:unhide', { sid }),
    // A tab was opened on screen (t1470): the daemon clears "not looked at".
    seen: (sid) => ipcRenderer.send('term:seen', { sid }),
    // And back: "Hide in background" in the tab menu (d307); onHide means the tab was hidden (by the menu or a plugin): the window removes it from the strip.
    hide: (sid) => ipcRenderer.invoke('term:hide', { sid }),
    warm: (sid, on) => ipcRenderer.invoke('term:warm', { sid, on: !!on }),
    // The context window of a Claude tab (t2081): value is a token count as a string or '' ("as for everyone"); ctxDefault is the shared value from the Claude settings;
    // restart restarts the tab with the same conversation, so that the new window takes effect.
    ctxWin: (sid, value) => ipcRenderer.invoke('term:ctxWin', { sid, value }),
    ctxDefault: () => ipcRenderer.invoke('term:ctxDefault'),
    restart: (sid, cols, rows) => ipcRenderer.invoke('term:restart', { sid, cols, rows }),
    onHide: (cb) => ipcRenderer.on('term:hide', (_e, m) => cb(m.sid)),
    onData: (cb) => ipcRenderer.on('term:data', (_e, m) => cb(m.sid, m.data)),
    onExit: (cb) => ipcRenderer.on('term:exit', (_e, m) => cb(m.sid, m.code, m.state)),
    onChanged: (cb) => ipcRenderer.on('term:changed', () => cb()),
    onLost: (cb) => ipcRenderer.on('term:lost', () => cb()),
    // A plugin's main part opened a tab (ctx.openTab, t253): the window shows it.
    onShow: (cb) => ipcRenderer.on('term:show', (_e, m) => cb(m.sid)),
  },
  // The project window's plugins (main\plugins.js): { id, name, url } for each.
  plugins: {
    list: () => ipcRenderer.invoke('plugins:list'),
  },
  // A plugin's main part (main\plugin-bridge.js, t256): one channel for all plugins, so a new plugin does not edit this file.
  // call is the answer of the plugin's handle(cmd, ...args) or { error }; on is an event ctx.send(event, payload), and it returns the unsubscribe function.
  plugin: {
    call: (id, cmd, ...args) => ipcRenderer.invoke('plugin:call', id, cmd, args),
    on: (id, event, cb) => {
      const f = (_e, m) => { if (m && m.id === id && m.event === event) cb(m.payload); };
      ipcRenderer.on('plugin:event', f);
      return () => ipcRenderer.removeListener('plugin:event', f);
    },
  },
  // The Automations plugin (plugins\automations\app.js, t252): the count and the dot of a new result for the Projects button and the project window's row;
  // open is the automations window, and { project } opens it filtered by project. onChanged returns the unsubscribe function.
  auto: {
    summary: (project) => ipcRenderer.invoke('auto:summary', project || ''),
    open: (o) => ipcRenderer.invoke('auto:open', o || {}),
    onChanged: (cb) => { const f = () => cb(); ipcRenderer.on('auto:changed', f); return () => ipcRenderer.removeListener('auto:changed', f); },
  },
  // The Tasks plugin for the Projects window header (plugins\tasks\app.js, t2153): summary is { n } for today and overdue across all projects, and { off: true } means the plugin is off.
  tasks: { summary: () => ipcRenderer.invoke('tasks:summary'), open: () => ipcRenderer.invoke('tasks:open') },
  // The Dashboard window (main\dashboard-window.js, t1402): a button of the Projects window.
  dashboard: { open: () => ipcRenderer.invoke('dashboard:open') },
  // The History plugin for the Projects window (plugins\history\app.js, t1127): waits is { counts: { project id: N } } of conversations "waiting for you",
  // and { off: true } means the plugin is off. fresh rereads the "in progress" marks. onChanged returns the unsubscribe function.
  history: {
    waits: (fresh) => ipcRenderer.invoke('history:waits', !!fresh),
    onChanged: (cb) => { const f = () => cb(); ipcRenderer.on('history:changed', f); return () => ipcRenderer.removeListener('history:changed', f); },
  },
  // The Markdown plugin (plugins\markdown\main.js, t220): the project's .md documents. The main process answers only while the plugin is on, and only about files
  // that the window got from it (resolve, pick, list, create, tabs): reading and writing anything by a path is not allowed.
  markdown: {
    resolve: (target) => ipcRenderer.invoke('markdown:resolve', target),
    has: (name) => ipcRenderer.invoke('markdown:has', name),
    read: (file) => ipcRenderer.invoke('markdown:read', file),
    save: (file, text, eol, bom) => ipcRenderer.invoke('markdown:save', file, text, eol, bom),
    watch: (file, on) => ipcRenderer.send('markdown:watch', file, !!on),
    list: () => ipcRenderer.invoke('markdown:list'),
    create: (name) => ipcRenderer.invoke('markdown:create', name),
    pick: () => ipcRenderer.invoke('markdown:pick'),
    image: (file, src) => ipcRenderer.invoke('markdown:image', file, src),
    tabs: () => ipcRenderer.invoke('markdown:tabs'),
    saveTabs: (list) => ipcRenderer.send('markdown:save-tabs', list),
    onChanged: (cb) => { const f = (_e, file) => cb(file); ipcRenderer.on('markdown:changed', f); return () => ipcRenderer.removeListener('markdown:changed', f); },
  },
  // Site tabs (plugins\browser\main.js): the project's storage and the saved tabs; the whole list comes after every change.
  // onOpen means a site opened a link in a new window: { guest, url, activate }.
  // onOpen and onViews return the unsubscribe function: turning the Browser off removes them (t195), otherwise every turning on would add one more.
  browser: {
    list: () => ipcRenderer.invoke('browser:list'),
    // blank is how many empty site tabs (with no address) the window has: they are not written to the file, but the question at turning off counts them (t196).
    save: (tabs, blank) => ipcRenderer.send('browser:save', tabs, blank),
    onOpen: (cb) => { const f = (_e, m) => cb(m); ipcRenderer.on('browser:open', f); return () => ipcRenderer.removeListener('browser:open', f); },
    // A snapshot of the visible part of the page (t38): the guest id is webview.getWebContentsId(); the answer is { path } or { error }.
    shot: (guest) => ipcRenderer.invoke('browser:shot', guest),
    // Element picking (t39): on turns on the highlight and waits for a click, and the answer is { text } | { cancelled } | { error }; false turns it off.
    pick: (guest, on) => ipcRenderer.invoke('browser:pick', guest, on),
    // The person's answer to the "Save the file?" question (t2096): id is the download id from the tab's row, yes means save; the answer is {} or { error }.
    downloadAnswer: (id, yes) => ipcRenderer.invoke('browser:download-answer', id, yes),
    // Turn the Browser off (t188): with site tabs open, the main process asks first; { ok: true } means turned off, { ok: false } means refused.
    disable: () => ipcRenderer.invoke('browser:disable'),
    // A tab's view (t207): kind is 'desktop' | 'mobile' | 'tablet'; the answer is { kind, size, zoom, changed } or { error }.
    view: (guest, kind) => ipcRenderer.invoke('browser:view', guest, kind),
    // The view sizes (t207): { mobile: { width, height }, tablet: { width, height } }; setViews accepts a part and answers with all of them.
    views: () => ipcRenderer.invoke('browser:views'),
    setViews: (patch) => ipcRenderer.invoke('browser:views-set', patch),
    onViews: (cb) => { const f = (_e, v) => cb(v); ipcRenderer.on('browser:views', f); return () => ipcRenderer.removeListener('browser:views', f); },
    // The project's bookmarks (t881): [{ url, title }] in order; setMarks writes the whole list and answers with what was written, and onMarks is a list from another window of the project.
    marks: () => ipcRenderer.invoke('browser:marks'),
    setMarks: (list) => ipcRenderer.invoke('browser:marks-set', list),
    onMarks: (cb) => { const f = (_e, v) => cb(v); ipcRenderer.on('browser:marks', f); return () => ipcRenderer.removeListener('browser:marks', f); },
    // The agent's permissions on the project (t1953): { open, any }; setPerms accepts a part and answers with all of them, and onPerms is a change from another window of the project.
    perms: () => ipcRenderer.invoke('browser:perms'),
    setPerms: (patch) => ipcRenderer.invoke('browser:perms-set', patch),
    onPerms: (cb) => { const f = (_e, v) => cb(v); ipcRenderer.on('browser:perms', f); return () => ipcRenderer.removeListener('browser:perms', f); },
    // A sign-in shared with other projects (t1995): { on, partition }; setShared(true | false) answers with the new storage, and onShared is a change from another window of the project.
    shared: () => ipcRenderer.invoke('browser:shared'),
    setShared: (on) => ipcRenderer.invoke('browser:shared-set', on),
    onShared: (cb) => { const f = (_e, v) => cb(v); ipcRenderer.on('browser:shared', f); return () => ipcRenderer.removeListener('browser:shared', f); },
  },
  // The program settings (main\settings.js, t181): { uiZoom, termFont, sound, lang }. set accepts some of the fields and answers with all of them.
  settings: {
    get: () => ipcRenderer.invoke('settings:get'),
    set: (patch) => ipcRenderer.invoke('settings:set', patch),
    // The folder of new projects and of Inbox (t1286): pickDir is the system picker, with '' meaning cancel; dir writes it, and the answer is the settings or { error }.
    pickDir: (key) => ipcRenderer.invoke('settings:pickDir', key),
    dir: (key, value) => ipcRenderer.invoke('settings:dir', key, value),
    // The window theme (t257): { id, kind, window, terminal } or null, meaning no scheme is chosen or the Themes plugin is absent. Synchronous: renderer\theme.js sets the colours before drawing.
    look: () => ipcRenderer.sendSync('settings:look'),
    // The Themes plugin's schemes for the Theme list in Settings (t723): [{ id, name, kind }], synchronous.
    schemes: () => ipcRenderer.sendSync('settings:schemes'),
    // The language dictionary for the window (t258): { lang, dict } or null, synchronous, before drawing. renderer\i18n.js reads it.
    dict: () => ipcRenderer.sendSync('settings:dict'),
    // The version number from package.json (t1264), synchronous: Settings shows it at the bottom.
    version: () => ipcRenderer.sendSync('settings:version'),
    // It returns the unsubscribe function (t218): the Browser subscribes at every turning on and unsubscribes at turning off.
    onChanged: (cb) => { const f = (_e, s) => cb(s); ipcRenderer.on('settings:changed', f); return () => ipcRenderer.removeListener('settings:changed', f); },
  },
  // The update check on a click (main\update.js, t1623): the window passes no addresses or paths. onProgress returns the unsubscribe function.
  update: {
    check: () => ipcRenderer.invoke('update:check'),
    download: () => ipcRenderer.invoke('update:download'),
    cancel: () => ipcRenderer.invoke('update:cancel'),
    install: () => ipcRenderer.invoke('update:install'),
    open: () => ipcRenderer.invoke('update:open'),
    onProgress: (cb) => { const f = (_e, v) => cb(v); ipcRenderer.on('update:progress', f); return () => ipcRenderer.removeListener('update:progress', f); },
  },
  // The Anthropic API key for a credits tab (main\api-key.js, t1356): get is { mode, has, masked, cmd, budget, model }, without the key;
  // save is { key } | { cmd } | { budget, model } | { clear: true }, and the answer is the same or { error }; check is { ok, error?, cost? }.
  apiKey: {
    get: () => ipcRenderer.invoke('apikey:get'),
    save: (patch) => ipcRenderer.invoke('apikey:save', patch),
    check: () => ipcRenderer.invoke('apikey:check'),
    // Credit grants (t1521): op is list | add | remove; the answer is { grants, nearest, suggest } or { error }.
    grants: (op, arg) => ipcRenderer.invoke('credits:grants', op, arg),
  },
  // System agents (main\agents.js, t183): [{ id, title, found, enabled, builtin }], the whole catalog, searched on every call.
  // The "+" menu shows found && enabled && !builtin; the launch is term.create('agent:<id>'). A turning on or off goes through settings.onChanged (the agents field).
  // Named Claude agents (t251): [{ name, description, mode, source }] from ~/.claude/agents and the window project's .claude\agents;
  // the launch is term.create('claude', cols, rows, { agent: name }).
  agents: {
    list: () => ipcRenderer.invoke('agents:list'),
    named: () => ipcRenderer.invoke('agents:named'),
  },
  // The Codex hook (main\terminals.js, t797): the result of the check on Codex itself, { state: 'ok' | 'fixed' | 'off', version, why, at }, or null until
  // it was checked (the check runs at the first Codex tab); recheck checks again, and the answer is the same or { error }.
  codexHook: {
    status: () => ipcRenderer.invoke('codexHook:status'),
    recheck: () => ipcRenderer.invoke('codexHook:recheck'),
  },
  // Custom svg tab icons (main\tab-look.js, t2117): list is synchronous [{ id, name, vb, body }]; add(file text, name) gives { id, list } or { error };
  // remove(id) gives { list }; onChanged is the list after a change in any window.
  tabIcons: {
    list: () => ipcRenderer.sendSync('tabIcons:list'),
    add: (text, name) => ipcRenderer.invoke('tabIcons:add', text, name),
    remove: (id) => ipcRenderer.invoke('tabIcons:remove', id),
    onChanged: (cb) => { const f = (_e, v) => cb(v); ipcRenderer.on('tabIcons:changed', f); return () => ipcRenderer.removeListener('tabIcons:changed', f); },
  },
  log: (msg) => ipcRenderer.send('term:log', msg),
  // The path of a dropped file (t62): Electron's File has no path field, and only webUtils gives the path, and only here.
  filePath: (file) => webUtils.getPathForFile(file),
  // A link from a terminal (t58): an http(s) address or a full file path. The answer is {} or { error }.
  // from is who opened it, for the journal only (t895): 'browser' is the site tab's button, 'agents' is the Agents window, 'markdown' is the markdown viewer (t902); without it, a terminal.
  openLink: (target, from) => ipcRenderer.invoke('link:open', target, from),
  linkHas: (target) => ipcRenderer.invoke('link:has', target),
  linkProject: (target) => ipcRenderer.invoke('link:project', target),
  linkTerminal: (target) => ipcRenderer.invoke('link:terminal', target),
  clipRead: () => ipcRenderer.invoke('clip:read'),
  clipWrite: (text) => ipcRenderer.send('clip:write', text),
};
contextBridge.exposeInMainWorld('kermach', bridge);
// The bridge's old name from before t1307: a person's plugins (%APPDATA%\Kermach\plugins, t855) may call window.terminalus. Until 1.0.
contextBridge.exposeInMainWorld('terminalus', bridge);
