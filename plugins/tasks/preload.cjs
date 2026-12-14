// @ts-check
// The bridge of the "Tasks" window (t1159). Its own preload, like automations: the window does not need terminals. app.js checks the sender (fromWindow).
// The window's calls are commands of the tasks core part behind plugin:call (docs/main-design.md §8.3): plugin:call('tasks', 'tasks:list', []) and so on;
// the language, the theme and the title buttons are pluginWin:dict, pluginWin:look and pluginWin:win, the channels of the plugins' own windows.
const { contextBridge, ipcRenderer } = require('electron');

/** @param {string} ch @param {(...a: any[]) => void} cb */
const on = (ch, cb) => { const f = (/** @type {any} */ _e, /** @type {any[]} */ ...a) => cb(...a); ipcRenderer.on(ch, f); return () => ipcRenderer.removeListener(ch, f); };
/** A command of the tasks main part. @param {string} cmd @param {unknown[]} args */
const call = (cmd, args) => ipcRenderer.invoke('plugin:call', 'tasks', cmd, args);

contextBridge.exposeInMainWorld('tasks', {
  list: () => call('tasks:list', []),
  /** @param {string} project @param {string} id @param {boolean} on */
  fold: (project, id, on) => call('tasks:fold', [project, id, on]),
  /** @param {string} project @param {string} id */
  done: (project, id) => call('tasks:done', [project, id]),
  /** @param {string} text @param {string} current */
  quick: (text, current, opts) => call('tasks:quick', [text, current, opts]),
  /** A list of tasks at once (t1184): indented lines are subtasks. @param {string[]} lines @param {string} current */
  quickMany: (lines, current) => call('tasks:quickMany', [lines, current]),
  /** View settings on this computer (t1184): sort, group, view, fav, hide. @param {any} patch */
  prefs: (patch) => call('tasks:prefs', [patch]),
  /** @param {string} text */
  parse: (text, opts) => call('tasks:parse', [text, opts]),
  attachPick: (project, id) => call('tasks:attachPick', [project, id]),
  detach: (project, id, name) => call('tasks:detach', [project, id, name]),
  openFile: (project, id, name) => call('tasks:openFile', [project, id, name]),
  openUrl: (url) => call('tasks:openUrl', [url]),
  /** A saved filter (t1161): an empty query means delete. @param {string} name @param {string} query */
  filter: (name, query) => call('tasks:filter', [name, query]),
  // The task window (t1160).
  /** @param {string} project @param {string} id */
  get: (project, id) => call('tasks:get', [project, id]),
  /** @param {string} project @param {string} id @param {Record<string, string>} set */
  edit: (project, id, set) => call('tasks:edit', [project, id, set]),
  /** @param {string} project @param {string} id @param {string} text */
  describe: (project, id, text) => call('tasks:describe', [project, id, text]),
  /** @param {string} project @param {string} id @param {string} text */
  comment: (project, id, text) => call('tasks:comment', [project, id, text]),
  /** @param {string} project @param {string} id */
  reopen: (project, id) => call('tasks:reopen', [project, id]),
  /** To the project roadmap (t1163). @param {string} project @param {string} id */
  card: (project, id) => call('tasks:card', [project, id]),
  /** "Solve in a new tab" (t2166): the found and enabled agents. */
  agents: () => call('tasks:agents', []),
  /** A new agent tab in the project window, with the task as the first message. @param {string} project @param {string} id @param {string} agent */
  solve: (project, id, agent) => call('tasks:solve', [project, id, agent]),
  /** Go to the task's agent tab. @param {string} project @param {string} id */
  agentGo: (project, id) => call('tasks:agentGo', [project, id]),
  /** @param {string} project @param {string} id @param {{ parent: string, after: string, section: string }} to */
  move: (project, id, to) => call('tasks:move', [project, id, to]),
  /** @param {string} project @param {string} parent @param {string} text */
  sub: (project, parent, text) => call('tasks:sub', [project, parent, text]),
  /** The journal of completed tasks for the month YYYY-MM (t1164). @param {string} project @param {string} [month] */
  log: (project, month) => call('tasks:log', [project, month]),
  /** @param {string} project @param {string} id */
  history: (project, id) => call('tasks:history', [project, id]),
  /** @param {string} project @param {string} id */
  remove: (project, id) => call('tasks:remove', [project, id]),
  /** @param {string} project @param {string[]} ids */
  restore: (project, ids) => call('tasks:restore', [project, ids]),
  /** "Undo" after "done": was is the previous due date of a recurring task. @param {string} project @param {string} id @param {string} [was] */
  undoDone: (project, id, was) => call('tasks:undoDone', [project, id, was]),
  /** @param {string} project @param {string} [id] */
  exportCsv: (project, id) => call('tasks:export', [project, id]),
  /** @param {string} project @param {string} text @param {string} [parent] */
  importCsv: (project, text, parent) => call('tasks:import', [project, text, parent]),
  /** Remove the "skipped" chip (t1162). */
  missedClear: () => call('tasks:missedClear', []),
  /** @param {'min' | 'max' | 'close'} what */
  win: (what) => ipcRenderer.send('pluginWin:win', what),
  /** @param {() => void} cb */
  onChanged: (cb) => on('tasks:changed', cb),
  /** The window is already open and was opened again from another project. @param {(project: string) => void} cb */
  onPick: (cb) => on('tasks:pick', cb),
});

contextBridge.exposeInMainWorld('kermach', {
  settings: {
    look: () => ipcRenderer.sendSync('pluginWin:look'),
    dict: () => ipcRenderer.sendSync('pluginWin:dict'),
    /** @param {(s: any) => void} cb */
    onChanged: (cb) => on('settings:changed', cb),
  },
});
