// @ts-check
// The bridge of the "Dashboard" window (t1402, the agent tab is t1472). It has its own preload, like "Tasks": the window needs no terminals. The sender is checked by main\dashboard-window.js (fromWindow).
// The window's calls are commands of the dashboard's core part behind plugin:call (docs/main-design.md §8.3): plugin:call('dashboard', 'dashboard:list', [])
// and so on; the language, the theme and the title buttons are pluginWin:dict, pluginWin:look and pluginWin:win, the channels of the plugins' own windows;
// its event (the collected data) is plugin:event { id: 'dashboard', event: 'changed', payload }.
const { contextBridge, ipcRenderer } = require('electron');

/** @param {string} ch @param {(...a: any[]) => void} cb */
const on = (ch, cb) => { const f = (/** @type {any} */ _e, /** @type {any[]} */ ...a) => cb(...a); ipcRenderer.on(ch, f); return () => ipcRenderer.removeListener(ch, f); };
/** A command of the dashboard's main part. @param {string} cmd @param {unknown[]} args */
const call = (cmd, args) => ipcRenderer.invoke('plugin:call', 'dashboard', cmd, args);
/**
 * The dashboard's events come as plugin:event { id: 'dashboard', event, payload } (docs/main-design.md §8.3). One listener on the channel for all
 * subscriptions, as in main\preload.cjs: a listener per subscription would pass Node's 10 listeners of one channel.
 * @type {Set<{ event: string, cb: (payload: any) => void }>}
 */
const subs = new Set();
let listening = false;
/** @param {any} _e @param {{ id?: string, event?: string, payload?: unknown }} m */
const onEvent = (_e, m) => {
  if (!m || m.id !== 'dashboard') return;
  for (const s of [...subs]) if (s.event === m.event) s.cb(m.payload);
};
/** @param {string} event @param {(payload: any) => void} cb */
const onPlugin = (event, cb) => {
  const sub = { event, cb };
  subs.add(sub);
  if (!listening) { listening = true; ipcRenderer.on('plugin:event', onEvent); }
  return () => { subs.delete(sub); };
};

contextBridge.exposeInMainWorld('dashboard', {
  list: () => call('dashboard:list', []),
  /** Open the project window. @param {string} id */
  project: (id) => call('dashboard:project', [id]),
  /** Open the project window on an agent tab (t1472). @param {string} id @param {string} sid */
  tab: (id, sid) => call('dashboard:tab', [id, sid]),
  /** @param {'min' | 'max' | 'close'} what */
  win: (what) => ipcRenderer.send('pluginWin:win', what),
  /** @param {(all: any) => void} cb */
  onChanged: (cb) => onPlugin('changed', cb),
});

contextBridge.exposeInMainWorld('kermach', {
  settings: {
    look: () => ipcRenderer.sendSync('pluginWin:look'),
    dict: () => ipcRenderer.sendSync('pluginWin:dict'),
    /** @param {(s: any) => void} cb */
    onChanged: (cb) => on('settings:changed', cb),
  },
});
