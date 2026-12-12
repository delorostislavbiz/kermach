// @ts-check
// The bridge of the automations window (t252). Its own preload, not the shared main\preload.cjs: the window needs no terminals or projects.
// The sender is checked by plugins\automations\app.js (fromWindow). kermach.settings is exactly what renderer\theme.js and i18n.js take.
const { contextBridge, ipcRenderer } = require('electron');

/** @param {string} ch @param {(...a: any[]) => void} cb */
const on = (ch, cb) => { const f = (/** @type {any} */ _e, /** @type {any[]} */ ...a) => cb(...a); ipcRenderer.on(ch, f); return () => ipcRenderer.removeListener(ch, f); };

contextBridge.exposeInMainWorld('auto', {
  list: () => ipcRenderer.invoke('auto:list'),
  /** @param {string} dir */
  runs: (dir) => ipcRenderer.invoke('auto:runs', dir),
  /** @param {string} dir @param {string} stamp */
  run: (dir, stamp) => ipcRenderer.invoke('auto:run', dir, stamp),
  /** @param {any} form */
  save: (form) => ipcRenderer.invoke('auto:save', form),
  /** @param {string} dir @param {boolean} on */
  toggle: (dir, on) => ipcRenderer.invoke('auto:toggle', dir, on),
  /** @param {string} dir */
  remove: (dir) => ipcRenderer.invoke('auto:delete', dir),
  /** @param {string} dir */
  runNow: (dir) => ipcRenderer.invoke('auto:run-now', dir),
  /** "Sign in to sites" (t1922): the sign-in window for the automations storage. @param {string} project @param {string} url */
  login: (project, url) => ipcRenderer.invoke('auto:login', project || '', url),
  /** "Stop" for a running run (t1903). @param {string} dir */
  stop: (dir) => ipcRenderer.invoke('auto:stop', dir),
  /** "Continue" a run as a conversation in a project tab (t1904). @param {string} dir @param {string} stamp */
  resume: (dir, stamp) => ipcRenderer.invoke('auto:continue', dir, stamp),
  /** "Open the result" of a batch (t2139). @param {string} dir @param {string} stamp */
  batchOpen: (dir, stamp) => ipcRenderer.invoke('auto:batch-open', dir, stamp),
  /** @param {string} dir @param {string} [stamp] */
  folder: (dir, stamp) => ipcRenderer.invoke('auto:folder', dir, stamp || ''),
  /** Handling of a run's changes in the copy (t1920): what is diff, merge or drop. @param {string} dir @param {string} stamp @param {string} what */
  copy: (dir, stamp, what) => ipcRenderer.invoke('auto:copy', dir, stamp, what),
  /** The unmerged copies of an automation (t1920). @param {string} dir */
  copies: (dir) => ipcRenderer.invoke('auto:copies', dir),
  /** The monthly money limit for runs with an API key (t1910). @param {number | string} v */
  spendLimit: (v) => ipcRenderer.invoke('auto:spend-limit', v),
  /** The automation script: the text and the hash for viewing (t1911). @param {string} dir */
  script: (dir) => ipcRenderer.invoke('auto:script', dir),
  /** "Yes, enable" for a script: the hash of what the person saw (t1911); net is the network commands from the red screen (t2034). @param {string} dir @param {string} hash @param {string[]} [net] */
  scriptOk: (dir, hash, net) => ipcRenderer.invoke('auto:script-ok', dir, hash, Array.isArray(net) ? net : []),
  /** A skill or a command that reaches outside the computer: what to allow (t1912). @param {string} dir @param {'skill' | 'ext'} kind @param {string} name */
  perm: (dir, kind, name) => ipcRenderer.invoke('auto:perm', dir, kind, name),
  /** "Yes, allow" for a skill (by hash) or a command (by text) (t1912). @param {string} dir @param {'skill' | 'ext'} kind @param {string} name @param {string} [hash] */
  permOk: (dir, kind, name, hash) => ipcRenderer.invoke('auto:perm-ok', dir, kind, name, hash || ''),
  /** An agent's edit: "was and now" and the hash of the current state (t1915). @param {string} dir */
  review: (dir) => ipcRenderer.invoke('auto:review', dir),
  /** "Review and enable" an agent's edit: the hash of what the person saw (t1915). @param {string} dir @param {string} hash */
  reviewOk: (dir, hash) => ipcRenderer.invoke('auto:review-ok', dir, hash),
  /** Ready-made templates in the window language (t1913). */
  templates: () => ipcRenderer.invoke('auto:templates'),
  /** Creates an automation from a template, switched off (t1913). @param {string} id @param {string} project */
  fromTemplate: (id, project) => ipcRenderer.invoke('auto:from-template', id, project || ''),
  /** "Create with an agent" (t2115): the person's text goes to a claude tab with the instruction kermach auto guide. @param {string} text @param {string} project '' means the shared one */
  compose: (text, project) => ipcRenderer.invoke('auto:compose', String(text || ''), project || ''),
  /** @param {'min' | 'max' | 'close'} what */
  win: (what) => ipcRenderer.send('auto:win', what),
  /** @param {() => void} cb */
  onChanged: (cb) => on('auto:changed', cb),
  /** The window is already open and was opened again with a different filter. @param {(project: string) => void} cb */
  onFilter: (cb) => on('auto:filter', cb),
});

contextBridge.exposeInMainWorld('kermach', {
  settings: {
    look: () => ipcRenderer.sendSync('auto:look'),
    dict: () => ipcRenderer.sendSync('auto:dict'),
    /** @param {(s: any) => void} cb */
    onChanged: (cb) => on('settings:changed', cb),
  },
});
