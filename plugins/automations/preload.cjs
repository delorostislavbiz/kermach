// @ts-check
// The bridge of the automations window (t252). Its own preload, not the shared main\preload.cjs: the window needs no terminals or projects.
// The sender is checked by plugins\automations\app.js (fromWindow). kermach.settings is exactly what renderer\theme.js and i18n.js take.
// The window's calls are commands of the automations core part behind plugin:call (docs/main-design.md §8.3): plugin:call('automations', 'auto:list', [])
// and so on; the language, the theme and the title buttons are pluginWin:dict, pluginWin:look and pluginWin:win, the channels of the plugins' own windows;
// its events are plugin:event { id: 'automations', event: 'changed' } and { id: 'automations', event: 'filter', payload: project }.
const { contextBridge, ipcRenderer } = require('electron');

/** @param {string} ch @param {(...a: any[]) => void} cb */
const on = (ch, cb) => { const f = (/** @type {any} */ _e, /** @type {any[]} */ ...a) => cb(...a); ipcRenderer.on(ch, f); return () => ipcRenderer.removeListener(ch, f); };
/** A command of the automations main part. @param {string} cmd @param {unknown[]} args */
const call = (cmd, args) => ipcRenderer.invoke('plugin:call', 'automations', cmd, args);
/**
 * The window's events come as plugin:event { id: 'automations', event, payload } (docs/main-design.md §8.3). One listener on the channel for
 * all subscriptions, as in main\preload.cjs: a listener per subscription would pass Node's 10 listeners of one channel.
 * @type {Set<{ event: string, cb: (payload: any) => void }>}
 */
const subs = new Set();
let listening = false;
/** @param {any} _e @param {{ id?: string, event?: string, payload?: unknown }} m */
const onEvent = (_e, m) => {
  if (!m || m.id !== 'automations') return;
  for (const s of [...subs]) if (s.event === m.event) s.cb(m.payload);
};
/** @param {string} event @param {(payload: any) => void} cb */
const onPlugin = (event, cb) => {
  const sub = { event, cb };
  subs.add(sub);
  if (!listening) { listening = true; ipcRenderer.on('plugin:event', onEvent); }
  return () => { subs.delete(sub); };
};

contextBridge.exposeInMainWorld('auto', {
  list: () => call('auto:list', []),
  /** @param {string} dir */
  runs: (dir) => call('auto:runs', [dir]),
  /** @param {string} dir @param {string} stamp */
  run: (dir, stamp) => call('auto:run', [dir, stamp]),
  /** @param {any} form */
  save: (form) => call('auto:save', [form]),
  /** @param {string} dir @param {boolean} on */
  toggle: (dir, on) => call('auto:toggle', [dir, on]),
  /** The answer to "Do you trust this folder?" by the number of the question. @param {string} ask @param {boolean} yes */
  trust: (ask, yes) => call('auto:trust', [ask, yes]),
  /** @param {string} dir */
  remove: (dir) => call('auto:delete', [dir]),
  /** @param {string} dir */
  runNow: (dir) => call('auto:run-now', [dir]),
  /** "Sign in to sites" (t1922): the sign-in window for the automations storage. @param {string} project @param {string} url */
  login: (project, url) => call('auto:login', [project || '', url]),
  /** "Stop" for a running run (t1903). @param {string} dir */
  stop: (dir) => call('auto:stop', [dir]),
  /** "Continue" a run as a conversation in a project tab (t1904). @param {string} dir @param {string} stamp */
  resume: (dir, stamp) => call('auto:continue', [dir, stamp]),
  /** "Open the result" of a batch (t2139). @param {string} dir @param {string} stamp */
  batchOpen: (dir, stamp) => call('auto:batch-open', [dir, stamp]),
  /** @param {string} dir @param {string} [stamp] */
  folder: (dir, stamp) => call('auto:folder', [dir, stamp || '']),
  /** Handling of a run's changes in the copy (t1920): what is diff, merge or drop. @param {string} dir @param {string} stamp @param {string} what */
  copy: (dir, stamp, what) => call('auto:copy', [dir, stamp, what]),
  /** The unmerged copies of an automation (t1920). @param {string} dir */
  copies: (dir) => call('auto:copies', [dir]),
  /** The monthly money limit for runs with an API key (t1910). @param {number | string} v */
  spendLimit: (v) => call('auto:spend-limit', [v]),
  /** The automation script: the text and the hash for viewing (t1911). @param {string} dir */
  script: (dir) => call('auto:script', [dir]),
  /** "Yes, enable" for a script: the hash of what the person saw (t1911); net is the network commands from the red screen (t2034). @param {string} dir @param {string} hash @param {string[]} [net] */
  scriptOk: (dir, hash, net) => call('auto:script-ok', [dir, hash, Array.isArray(net) ? net : []]),
  /** A skill or a command that reaches outside the computer: what to allow (t1912). @param {string} dir @param {'skill' | 'ext'} kind @param {string} name */
  perm: (dir, kind, name) => call('auto:perm', [dir, kind, name]),
  /** "Yes, allow" for a skill (by hash) or a command (by text) (t1912). @param {string} dir @param {'skill' | 'ext'} kind @param {string} name @param {string} [hash] */
  permOk: (dir, kind, name, hash) => call('auto:perm-ok', [dir, kind, name, hash || '']),
  /** An agent's edit: "was and now" and the hash of the current state (t1915). @param {string} dir */
  review: (dir) => call('auto:review', [dir]),
  /** "Review and enable" an agent's edit: the hash of what the person saw (t1915). @param {string} dir @param {string} hash */
  reviewOk: (dir, hash) => call('auto:review-ok', [dir, hash]),
  /** Ready-made templates in the window language (t1913). */
  templates: () => call('auto:templates', []),
  /** Creates an automation from a template, switched off (t1913). @param {string} id @param {string} project */
  fromTemplate: (id, project) => call('auto:from-template', [id, project || '']),
  /** "Create with an agent" (t2115): the person's text goes to a claude tab with the instruction kermach auto guide. @param {string} text @param {string} project '' means the shared one */
  compose: (text, project) => call('auto:compose', [String(text || ''), project || '']),
  /** @param {'min' | 'max' | 'close'} what */
  win: (what) => ipcRenderer.send('pluginWin:win', what),
  /** @param {() => void} cb */
  onChanged: (cb) => onPlugin('changed', () => cb()),
  /** The window is already open and was opened again with a different filter. @param {(project: string) => void} cb */
  onFilter: (cb) => onPlugin('filter', cb),
});

contextBridge.exposeInMainWorld('kermach', {
  settings: {
    look: () => ipcRenderer.sendSync('pluginWin:look'),
    dict: () => ipcRenderer.sendSync('pluginWin:dict'),
    /** @param {(s: any) => void} cb */
    onChanged: (cb) => on('settings:changed', cb),
  },
});
