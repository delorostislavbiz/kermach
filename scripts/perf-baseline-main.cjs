// The Electron entry of scripts/perf-baseline.cjs: a staged app (out/stage/app of build/stage.mts) is run as it is,
// with nothing of it on the screen. Windows are not shown (show, focus and the like do nothing; a hidden window still
// loads and attaches its tabs), the tray icon is a stub, a dialog is a line in the notes. Every event the measurement
// needs is one line in PB_NOTES: `<ms since epoch> <pid> <event>`.
//
//   PB_APP    the staged app folder (its package.json `main` is run: main/main.js up to 1.1.1, dist/main/main.js from S4)
//   PB_NOTES  the notes file
//   PB_HOLD   ms after the first window is ready before the app quits by itself (the sample of memory falls in it)
//   PB_PAGES  optional, from Migration 05 S4: the app is started with --pages=<value> (main/pages.ts)
// Every page's first contentful paint is a note (`fcp <ms> <title>`), and a new page's mark `data-ready` (set where
// renderer/next/src/mount.ts sets the attribute, docs/renderer-design.md §2.6) is a note too (`data-ready <ms> <title>`).
// Both are read from the page's own performance buffer, so the time of the injection does not matter
// (docs/answers-05-s7.md §5).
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
// The first entry of a kind in the page's performance buffer, in epoch ms (performance.timeOrigin + startTime). The
// observer is `buffered`, so an entry made before the injection is read with its own time, not the time of the injection.
// The page reports the moment itself, so the note does not carry the IPC of the answer.
const FIRST_ENTRY = (type, name) => `new Promise((done) => {
  new PerformanceObserver((list, o) => {
    const e = list.getEntries().find((x) => x.name === ${JSON.stringify(name)});
    if (e) { o.disconnect(); done(performance.timeOrigin + e.startTime); }
  }).observe({ type: ${JSON.stringify(type)}, buffered: true });
})`;
// A body with visibility: hidden paints no content, so on a new page the first contentful paint is the first frame
// with content. A legacy page never makes the mark data-ready: no note of it.
const ENTRIES = [
  ['fcp', FIRST_ENTRY('paint', 'first-contentful-paint')],
  ['data-ready', FIRST_ENTRY('mark', 'data-ready')],
];
if (process.env.PB_PAGES) process.argv.push(`--pages=${process.env.PB_PAGES}`);
app.on('browser-window-created', (_e, w) => {
  w.webContents.once('dom-ready', () => {
    for (const [name, script] of ENTRIES)
      w.webContents
        .executeJavaScript(script)
        .then((ms) => note(`${name} ${Math.round(ms)} ${w.getTitle()}`))
        .catch(() => {});
  });
});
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
