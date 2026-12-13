// kermach-transcript: the test preload of session 7 `crooked-ipc` (docs/main-design.md §7.3). Test code only: it gives a
// page `invoke`, `send` and `sendSync` of ipcRenderer as they are, so the page can send what main/preload.cjs never
// builds (an undefined payload, a wrong count of arguments). Loaded only by the windows the session makes itself, and
// by the session's own `session.registerPreloadScript` for a project window; never by the program.
'use strict';
const { contextBridge, ipcRenderer } = require('electron');

/** A value as structured clone sends it; an answer that cannot be cloned comes back as its error text. */
const wrap = (p) =>
  p.then(
    (v) => ({ answer: v === undefined ? '<undefined>' : v }),
    (e) => ({ threw: String((e && e.message) || e).replace(/^Error invoking remote method '[^']*': /, '') }),
  );

contextBridge.exposeInMainWorld('rawIpc', {
  /** @param {string} ch @param {any[]} args */
  invoke: (ch, args) => wrap(Promise.resolve().then(() => ipcRenderer.invoke(ch, ...(args || [])))),
  /** @param {string} ch @param {any[]} args */
  send: (ch, args) => {
    try {
      ipcRenderer.send(ch, ...(args || []));
      return { sent: true };
    } catch (e) {
      return { threw: String((e && e.message) || e) };
    }
  },
  /** @param {string} ch @param {any[]} args */
  sendSync: (ch, args) => {
    try {
      const v = ipcRenderer.sendSync(ch, ...(args || []));
      return { answer: v === undefined ? '<undefined>' : v };
    } catch (e) {
      return { threw: String((e && e.message) || e) };
    }
  },
});
