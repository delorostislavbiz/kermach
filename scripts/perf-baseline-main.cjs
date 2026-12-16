// The Electron entry of scripts/perf-baseline.cjs: a staged app (out/stage/app of build/stage.mts) is run as it is,
// with nothing of it on the screen. Windows are not shown (show, focus and the like do nothing; a hidden window still
// loads and attaches its tabs), the tray icon is a stub, a dialog is a line in the notes. Every event the measurement
// needs is one line in PB_NOTES: `<ms since epoch> <pid> <event>`.
//
//   PB_APP    the staged app folder (its package.json `main` is run: main/main.js up to 1.1.1, dist/main/main.js from S4)
//   PB_NOTES  the notes file
//   PB_HOLD   ms after the first window is ready before the app quits by itself (the sample of memory falls in it)
//   PB_PAGES  optional, from Migration 05 S4: the app is started with --pages=<value> (main/pages.ts), and the moment
//             each window's page sets `data-ready` on <html> (a new page, docs/renderer-design.md §2.6) is a note
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');

const NOTES = String(process.env.PB_NOTES);
const note = (m) => {
  try {
    fs.appendFileSync(NOTES, `${Date.now()} ${process.pid} ${m}\n`);
  } catch {
    // the notes are best effort: a lost line shows as a missing value
  }
};
process.on('uncaughtException', (e) => {
  note(`uncaughtException ${String((e && e.stack) || e).split('\n')[0]}`);
  require('electron').app.exit(1);
});
const electron = require('electron');
const { app, BrowserWindow, dialog } = electron;
dialog.showErrorBox = (_t, m) => note(`showErrorBox ${String(m).split('\n')[0]}`);
dialog.showMessageBox = async () => {
  note('showMessageBox refused');
  return { response: 1, checkboxChecked: false };
};
for (const k of ['show', 'showInactive', 'focus', 'restore', 'maximize', 'moveTop', 'flashFrame'])
  BrowserWindow.prototype[k] = function () {};
// The tray icon would appear beside the clock of the owner: every call of it does nothing.
function FakeTray() {
  const self = new Proxy(
    {},
    { get: (_t, k) => (k === 'isDestroyed' ? () => false : k === 'then' ? undefined : () => self) },
  );
  return self;
}
const wrapped = new Proxy(electron, { get: (t, k) => (k === 'Tray' ? FakeTray : t[k]) });
const load = Module._load;
Module._load = function (request, ...rest) {
  return request === 'electron' ? wrapped : load.call(this, request, ...rest);
};

// Process creation as Node sees it: the start of the program, less what happened before the first JS line.
note(`born ${Date.now() - Math.round(process.uptime() * 1000)}`);
app.on('browser-window-created', (_e, w) => {
  w.once('ready-to-show', () => note(`ready-to-show ${w.getTitle()}`));
});
let first = false;
app.on('browser-window-created', (_e, w) => {
  if (first) return;
  first = true;
  w.once('ready-to-show', () => {
    setTimeout(
      () => {
        note('hold over, quit');
        app.quit();
      },
      Number(process.env.PB_HOLD || 10000),
    );
  });
});
// The new pages show their frame when `data-ready` is set (docs/renderer-design.md §2.6): the page reports the moment
// itself, in epoch ms, so the note does not carry the IPC of the answer. A legacy page never sets it: no note.
const DATA_READY = `new Promise((done) => {
  const at = () => document.documentElement.hasAttribute('data-ready');
  if (at()) return done(Date.now());
  new MutationObserver((_m, o) => { if (at()) { o.disconnect(); done(Date.now()); } })
    .observe(document.documentElement, { attributes: true, attributeFilter: ['data-ready'] });
})`;
if (process.env.PB_PAGES) {
  process.argv.push(`--pages=${process.env.PB_PAGES}`);
  app.on('browser-window-created', (_e, w) => {
    w.webContents.once('dom-ready', () => {
      w.webContents
        .executeJavaScript(DATA_READY)
        .then((ms) => note(`data-ready ${ms} ${w.getTitle()}`))
        .catch(() => {});
    });
  });
}
app.on('quit', () => note('quit'));
setTimeout(() => {
  note('not done in 60 s');
  app.exit(1);
}, 60000).unref();
{
  const appDir = String(process.env.PB_APP);
  const entry = JSON.parse(fs.readFileSync(path.join(appDir, 'package.json'), 'utf8')).main || 'main/main.js';
  require(path.join(appDir, entry));
}
