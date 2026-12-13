// kermach-transcript probe (not a baseline session of §7.3; run by test/transcripts/probe-editor.cjs): the browser's
// snapshot editor window end to end through its own preload, after S5 moved it behind plugin:call (docs/main-design.md
// §8.3): a site tab of a page this probe serves on 127.0.0.1, a screenshot (browser:shot opens the editor, hidden like
// every window of the harness), then in the editor page the dictionary (pluginWin:dict), the screenshot
// (browser:edit-open), cancel (browser:edit-cancel: the shot answers «отменено») and, on a second screenshot, done with
// the screenshot's own PNG (browser:edit-done: { ok: true }, the shot answers { path }).
'use strict';
const path = require('path');
const http = require('http');

/** The editor window of the snapshot: the page is plugins/browser/editor.html. */
const editorWin = (h) =>
  h.waitFor(
    () => {
      const { BrowserWindow } = require('electron');
      return BrowserWindow.getAllWindows().find(
        (w) => !w.isDestroyed() && w.webContents.getURL().endsWith('editor.html') && !w.webContents.isLoading(),
      );
    },
    20000,
    'the snapshot editor window',
  );

/** A screenshot from the project window's page, as the tab's button asks for it; resolves with the shot's answer. */
const shot = `(async () => {
  const v = document.querySelector('webview');
  return window.kermach.plugin.call('browser', 'browser:shot', v.getWebContentsId());
})()`;

let server = null;
const results = {};

module.exports = {
  name: 'probe-editor',
  results,
  fixture: (base) => ({ projects: [path.join(base, 'projects', 'probe')] }),
  launches: [
    {
      args: ({ projects: [dir] }) => ['--project', dir],
      steps: [
        {
          name: 'site',
          max: 60000,
          run: async (h) => {
            server = http.createServer((_q, s) => {
              s.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
              s.end(
                '<!doctype html><title>probe</title><body style="background:#3a6;height:2000px"><h1>kermach probe</h1></body>',
              );
            });
            await new Promise((r) => server.listen(0, '127.0.0.1', r));
            const url = `http://127.0.0.1:${server.address().port}/`;
            const w = await h.win(/^project:/);
            await h.until(w, "typeof window.KermachBrowserOpen === 'function'", 30000);
            await h.js(w, `window.KermachBrowserOpen(${JSON.stringify(url)}, { select: true })`);
            await h.until(
              w,
              `(() => { const v = document.querySelector('webview'); try { return !!v && !v.isLoading() && /probe/.test(v.getTitle()); } catch { return false; } })()`,
              30000,
            );
          },
        },
        {
          name: 'cancel',
          max: 60000,
          run: async (h) => {
            const w = await h.win(/^project:/);
            const answer = h.js(w, shot);
            const ed = await editorWin(h);
            results.dict = await h.js(ed, 'window.kermach.settings.dict()');
            results.open = await h.js(
              ed,
              'window.shotEditor.open().then((d) => ({ width: d.width, height: d.height, png: String(d.image).startsWith("data:image/png") }))',
            );
            results.cancelReturns = await h.js(ed, 'typeof window.shotEditor.cancel()');
            results.cancelShot = await answer;
          },
        },
        {
          name: 'done',
          max: 60000,
          run: async (h) => {
            const w = await h.win(/^project:/);
            const answer = h.js(w, shot);
            const ed = await editorWin(h);
            // The screenshot's own PNG, decoded in the page (the editor's page may not fetch a data: address). Not awaited in the page:
            // a done main accepts closes the window, before executeJavaScript could answer; its answer is in the records.
            await h.js(
              ed,
              `void window.shotEditor.open().then((d) => window.shotEditor.done(Uint8Array.from(atob(String(d.image).split(',')[1]), (c) => c.charCodeAt(0)))), true`,
            );
            results.doneShot = await answer;
            server.close();
          },
        },
        {
          name: 'quit',
          ends: true,
          run: async (h) => {
            const w = await h.win(/^project:/);
            await h.click(w, '#close');
          },
        },
      ],
    },
  ],
};
