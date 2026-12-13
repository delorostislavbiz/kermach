// @ts-check
// Bridge of the screenshot editor window (t201): only three calls: get the screenshot, hand over the finished PNG, cancel.
// Its own preload, not the shared main\preload.cjs: the editor window needs no terminals or projects. The sender is checked by plugins\browser\main.js (editorOf).
// The three calls are commands of the browser's core part behind plugin:call (docs/main-design.md §8.3): plugin:call('browser', 'browser:edit-open', []) and so on;
// cancel was a send and is an invoke the window does not wait for (D-018).
// Language (t299): kermach.settings is exactly what renderer\i18n.js takes: the dictionary synchronously (pluginWin:dict, the sync channel of the plugins' own
// windows; the shared settings:dict would not let the editor window through) and settings:changed, fired when the Ukrainian UI is switched on or off while the window is open.
const { contextBridge, ipcRenderer } = require('electron');

/** A command of the browser's main part. @param {string} cmd @param {unknown[]} args */
const call = (cmd, args) => ipcRenderer.invoke('plugin:call', 'browser', cmd, args);

contextBridge.exposeInMainWorld('shotEditor', {
  /** The screenshot as a data: URL, its size in pixels and the screen scale. */
  open: () => call('browser:edit-open', []),
  /** The finished PNG. Answer { ok }: the main process closes the window; { error }: the image was not accepted. @param {Uint8Array} png */
  done: (png) => call('browser:edit-done', [png]),
  cancel: () => { call('browser:edit-cancel', []).catch(() => {}); },
});

contextBridge.exposeInMainWorld('kermach', {
  settings: {
    /** The language dictionary { lang, dict } or null, synchronously, before rendering. */
    dict: () => ipcRenderer.sendSync('pluginWin:dict'),
    /** @param {(s: any) => void} cb */
    onChanged: (cb) => { const f = (/** @type {any} */ _e, /** @type {any} */ s) => cb(s); ipcRenderer.on('settings:changed', f); return () => ipcRenderer.removeListener('settings:changed', f); },
  },
});
