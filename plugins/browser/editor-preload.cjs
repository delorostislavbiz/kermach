// @ts-check
// Bridge of the screenshot editor window (t201): only three calls: get the screenshot, hand over the finished PNG, cancel.
// Its own preload, not the shared main\preload.cjs: the editor window needs no terminals or projects. The sender is checked by plugins\browser\main.js.
// Language (t299): kermach.settings is exactly what renderer\i18n.js takes: the dictionary synchronously (its own channel browser:edit-dict,
// the shared settings:dict would not let the editor window through) and settings:changed, fired when the Ukrainian UI is switched on or off while the window is open.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('shotEditor', {
  /** The screenshot as a data: URL, its size in pixels and the screen scale. */
  open: () => ipcRenderer.invoke('browser:edit-open'),
  /** The finished PNG. Answer { ok }: the main process closes the window; { error }: the image was not accepted. @param {Uint8Array} png */
  done: (png) => ipcRenderer.invoke('browser:edit-done', png),
  cancel: () => ipcRenderer.send('browser:edit-cancel'),
});

contextBridge.exposeInMainWorld('kermach', {
  settings: {
    /** The language dictionary { lang, dict } or null, synchronously, before rendering. */
    dict: () => ipcRenderer.sendSync('browser:edit-dict'),
    /** @param {(s: any) => void} cb */
    onChanged: (cb) => { const f = (/** @type {any} */ _e, /** @type {any} */ s) => cb(s); ipcRenderer.on('settings:changed', f); return () => ipcRenderer.removeListener('settings:changed', f); },
  },
});
