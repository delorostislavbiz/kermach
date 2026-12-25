// The upgrade from 1.2.0 (docs/renderer-design.md §3.3, D-036): the four preferences that the legacy project page kept in
// localStorage come to window-prefs.json at the first start with the new pages. The page that wrote them is not needed, so
// this check outlives it (S10). Two phases of run-pages.cjs on one data folder, two programs one after another:
//   seed     not the app: a small program with the storage folder and the scheme of the app. An empty page of the origin
//            kermach-app://app writes what 1.2.0 leaves, so the store is made by Chromium itself.
//   upgrade  the app as a person starts it, with no --pages: the first start of this version on that data folder.
// Usage: electron test/smoke/upgrade-1.2.cjs     (env: SMOKE_DATA, SMOKE_PIPE, SMOKE_OUT, SMOKE_PROJECT, SMOKE_PHASE)
'use strict';
const electron = require('electron');
const fs = require('fs');
const path = require('path');
const { app, BrowserWindow, protocol } = electron;

const lines = [];
const OUT = String(process.env.SMOKE_OUT);
const DATA = String(process.env.SMOKE_DATA);
const PROJECT = String(process.env.SMOKE_PROJECT);
const PHASE = process.env.SMOKE_PHASE;
let ok = true;
const check = (name, cond, extra = '') => {
  lines.push(`${cond ? 'ok  ' : 'FAIL'} ${PHASE}: ${name}${extra ? ` — ${extra}` : ''}`);
  if (!cond) ok = false;
};
/**
 * Exit 3: red, and the program put the import off to the next start (#280). The page did not see the store that `seed` has
 * found in the files: the mark `kermach.legacy` is missing too, so the page asked for no import (prefs-import.ts), main.log has
 * no line of one, and window-prefs.json is not written. run-pages.cjs then starts the program again on the same data folder,
 * as a person would. Any other red is exit 1 and final: a page that saw the store, or an import that was made.
 */
let putOff = false;
const done = () => {
  lines.push(`RESULT: ${ok ? 'ok' : 'FAILED'}`);
  fs.writeFileSync(OUT, lines.join('\n') + '\n');
  app.exit(ok ? 0 : putOff ? 3 : 1);
};
const failed = (e) => {
  lines.push(`error: ${(e && e.stack) || e}`);
  ok = false;
  done();
};
process.on('uncaughtException', failed);
const errors = [];
electron.dialog.showErrorBox = (_t, m) => {
  errors.push(String(m));
};
for (const k of ['show', 'showInactive', 'focus', 'restore', 'maximize']) BrowserWindow.prototype[k] = function () {};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * All of the localStorage of the project page of 1.2.0, key by key as that page wrote it (25.12.2026) after a person had
 * dragged the edge of the right panel, hidden the left one, chosen "Pinned only" in the menu of the section «Projects»,
 * collapsed it and collapsed the group «Agents». The files that write these keys did not change from v1.2.0 to that day.
 */
const STORE = {
  'kermach.rightWidth': '433',
  'kermach.rail': '{"show":"pinned","height":"cap","px":0,"order":"wait","back":"half"}',
  'kermach.grpOff': '{"agents":true}',
  [`kermach.sideOff:${PROJECT}`]: '1',
  'kermach.legacy': '1',
  'kermach.moved': '1',
};
/** The same in window-prefs.json. */
const PREFS = {
  imported: true,
  rightWidth: 433,
  rail: { show: 'pinned', height: 'cap', px: 0, order: 'wait', back: 'half' },
  sideOff: { [PROJECT]: true },
  grpOff: { agents: true },
};
const sorted = (v) =>
  v && typeof v === 'object'
    ? Object.fromEntries(
        Object.keys(v)
          .sort()
          .map((k) => [k, sorted(v[k])]),
      )
    : v;
const same = (a, b) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));
const PREFS_FILE = path.join(DATA, 'window-prefs.json');
/** The localStorage of a window's page. */
const storeOf = (w) => w.webContents.executeJavaScript('Object.fromEntries(Object.entries(localStorage))');

const guard = require('../guard.cjs');
guard.assertIsolated({ pipe: process.env.SMOKE_PIPE, data: DATA }, 'upgrade-1.2');

const seed = async () => {
  protocol.handle('kermach-app', () => new Response('<p>', { headers: { 'content-type': 'text/html' } }));
  const w = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true } });
  await w.loadURL('kermach-app://app/renderer/index.html');
  await w.webContents.executeJavaScript(
    `for (const [k, v] of Object.entries(${JSON.stringify(STORE)})) localStorage.setItem(k, v); 0`,
  );
  const written = await storeOf(w);
  check('the page has the localStorage of 1.2.0', same(written, STORE), JSON.stringify(written));
  // Chromium keeps it in memory first (`stored` of pages-next.cjs): the last key is in the files before the program ends.
  const dir = path.join(DATA, 'chromium', 'Local Storage', 'leveldb');
  const onDisk = () =>
    fs
      .readdirSync(dir)
      .some((f) => /\.(log|ldb)$/.test(f) && fs.readFileSync(path.join(dir, f)).includes('kermach.moved'));
  for (let i = 0; i < 75 && !onDisk(); i++) {
    w.webContents.session.flushStorageData();
    await sleep(200);
  }
  check('it is in the files of the store', onDisk());
  // What else 1.2.0 leaves: the carry-over of t1409 is over, and a list of projects (v: 2, so nothing is read from Orca).
  fs.writeFileSync(path.join(DATA, 'legacy-storage.done'), '2026-12-01T09:00:00.000Z');
  const list = {
    v: 2,
    last: '',
    groups: [],
    projects: [],
    importedFromOrca: { at: '2026-12-01T09:00:00.000Z', count: 0 },
  };
  fs.writeFileSync(path.join(DATA, 'projects.json'), JSON.stringify(list));
  check('no window-prefs.json: 1.2.0 has none', !fs.existsSync(PREFS_FILE));
  done();
};

const PAGE = 'kermach-app://app/renderer/dist/project.html';
const upgrade = async () => {
  let page = null;
  for (let i = 0; i < 120 && !page; i++) {
    await sleep(250);
    const w = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().split(/[?#]/)[0] === PAGE);
    const ready = "document.documentElement.hasAttribute('data-ready')";
    if (w && (await w.webContents.executeJavaScript(ready).catch(() => false))) page = w;
  }
  const urls = BrowserWindow.getAllWindows().map((w) => w.webContents.getURL());
  check('the project window opens on the new page, with no switch', !!page, urls.join(', '));
  if (!page) return done();
  await sleep(1000);
  const log = fs.readFileSync(path.join(DATA, 'logs', 'main.log'), 'utf8').split(/\r?\n/);
  const said = log.filter((l) => /настройки окна:/.test(l));
  const store = await storeOf(page);
  putOff = !('kermach.legacy' in store) && said.length === 0 && !fs.existsSync(PREFS_FILE);
  check('the page has the localStorage of 1.2.0, and leaves it there', same(store, STORE), JSON.stringify(store));
  let file = null;
  try {
    file = JSON.parse(fs.readFileSync(PREFS_FILE, 'utf8'));
  } catch {}
  check(
    'window-prefs.json has the four preferences and the mark',
    same(file, { v: 1, ...PREFS }),
    JSON.stringify(file),
  );
  const prefs = await page.webContents.executeJavaScript('window.kermach.prefs.get()');
  check('main answers them to the page', same(prefs, PREFS), JSON.stringify(prefs));
  check(
    'main.log: imported once, four keys',
    said.length === 1 && said[0].endsWith('настройки окна: перенесены из localStorage (4 ключей)'),
    said.join(' | '),
  );
  const snapshot = log.filter((l) => /перенос localStorage: снято/.test(l));
  check('main.log: the carry-over of t1409 is not made again', snapshot.length === 0, snapshot.join(' | '));
  const visible = BrowserWindow.getAllWindows().filter((w) => w.isVisible());
  check('no window is visible', visible.length === 0);
  check('no error dialogs', errors.length === 0, errors.join(' | ').slice(0, 300));
  done();
};

if (PHASE === 'seed') {
  // As main/app.ts and main/app-scheme.ts do it.
  app.setPath('userData', path.join(DATA, 'chromium'));
  protocol.registerSchemesAsPrivileged([{ scheme: 'kermach-app', privileges: { standard: true, secure: true } }]);
  app.whenReady().then(seed).catch(failed);
} else {
  process.env.KERMACH_DATA = DATA;
  process.env.KERMACH_PIPE = process.env.SMOKE_PIPE;
  process.env.KERMACH_CODEX_LIMITS = '0';
  process.env.KERMACH_AGENT_LIMITS = '0';
  for (const k of ['KERMACH_SOUND', 'KERMACH_AUTOSTART', 'KERMACH_CARD', 'TERMINALUS_CARD', 'ELECTRON_RUN_AS_NODE'])
    delete process.env[k];
  guard.installNetGuard();
  guard.adopt(String(process.env.KERMACH_PIPE));
  app.whenReady().then(upgrade).catch(failed);
  process.argv.push('--project', PROJECT);
  require(require('../app-entry.cjs').appEntry(path.join(__dirname, '..', '..')).entry);
}
