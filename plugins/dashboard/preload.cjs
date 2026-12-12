// @ts-check
// The bridge of the "Dashboard" window (t1402, the agent tab is t1472). It has its own preload, like "Tasks": the window needs no terminals. The sender is checked by main\dashboard-window.js (fromWindow).
const { contextBridge, ipcRenderer } = require('electron');

/** @param {string} ch @param {(...a: any[]) => void} cb */
const on = (ch, cb) => { const f = (/** @type {any} */ _e, /** @type {any[]} */ ...a) => cb(...a); ipcRenderer.on(ch, f); return () => ipcRenderer.removeListener(ch, f); };

contextBridge.exposeInMainWorld('dashboard', {
  list: () => ipcRenderer.invoke('dashboard:list'),
  /** Open the project window. @param {string} id */
  project: (id) => ipcRenderer.invoke('dashboard:project', id),
  /** Open the project window on an agent tab (t1472). @param {string} id @param {string} sid */
  tab: (id, sid) => ipcRenderer.invoke('dashboard:tab', id, sid),
  /** @param {'min' | 'max' | 'close'} what */
  win: (what) => ipcRenderer.send('dashboard:win', what),
  /** @param {(all: any) => void} cb */
  onChanged: (cb) => on('dashboard:changed', cb),
});

contextBridge.exposeInMainWorld('kermach', {
  settings: {
    look: () => ipcRenderer.sendSync('dashboard:look'),
    dict: () => ipcRenderer.sendSync('dashboard:dict'),
    /** @param {(s: any) => void} cb */
    onChanged: (cb) => on('settings:changed', cb),
  },
});
