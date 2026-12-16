// Divergence D-001 (plan 03 §4): the one-time copy of localStorage keys `terminalus.*` → `kermach.*` in
// renderer/theme.js must copy every key. The legacy loop called setItem while walking localStorage.key(i); an insert
// changes the order of the keys, so some were skipped (report 02 §7.1) and the check t1315-moved went red by chance.
// Run by Electron itself: a hidden window on its own data folder runs the block taken from renderer/theme.js as text
// on many random key sets. The new pages have the same copy in renderer/next/src/shared/moved.ts (Migration 05 S5): its
// text, without the types, runs on the same key sets in the same window. Usage: electron test/smoke/theme-moved.cjs   (exit 0 — every key copied in every set)
'use strict';
const { app, BrowserWindow, dialog } = require('electron');
process.on('uncaughtException', (e) => {
  console.error(`theme-moved: ${(e && e.stack) || e}`);
  app.exit(1);
});
dialog.showErrorBox = () => {};
const fs = require('fs');
const os = require('os');
const path = require('path');
const { stripTypeScriptTypes } = require('module');

const SETS = 300;
const src = fs.readFileSync(path.join(__dirname, '..', '..', 'renderer', 'theme.js'), 'utf8');
// The copy block: from the first `try {` to the `} catch {}` that closes it, before the module function starts.
const from = src.indexOf('try {');
const to = src.indexOf('} catch {}', from);
if (from < 0 || to < 0 || to > src.indexOf('(function () {')) {
  console.error('theme-moved: the copy block was not found in renderer/theme.js');
  process.exit(1);
}
/** What runs on each key set: the block of the legacy page, and the function of the new pages. */
const moved = fs.readFileSync(
  path.join(__dirname, '..', '..', 'renderer', 'next', 'src', 'shared', 'moved.ts'),
  'utf8',
);
const COPIES = {
  'renderer/theme.js': src.slice(from, to + '} catch {}'.length),
  'renderer/next/src/shared/moved.ts': `(() => { ${stripTypeScriptTypes(moved).replace(/^export /gm, '')}
    moveOldKeys(); })()`,
};

const data = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-theme-moved-'));
app.setPath('userData', data);
app.disableHardwareAcceleration();

// Runs inside the page: SETS random sets of old keys; returns the sets where a key was not copied.
const probe = (block) => `(() => {
  let seed = 20261203;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const word = () => Math.floor(rnd() * 1e9).toString(36);
  const bad = [];
  for (let n = 0; n < ${SETS}; n++) {
    localStorage.clear();
    const keys = [];
    const count = 2 + Math.floor(rnd() * 12);
    for (let i = 0; i < count; i++) {
      const k = 'terminalus.' + word() + (rnd() < 0.3 ? ':C:/tmp/' + word() : '');
      keys.push(k);
      localStorage.setItem(k, 'v' + i);
    }
    // A key of another program and a new key that is already there must stay as they are.
    localStorage.setItem('other.' + word(), 'x');
    localStorage.setItem('kermach.' + keys[0].slice(11), 'kept');
    (0, eval)(${JSON.stringify(block)});
    const lost = keys.filter((k, i) => localStorage.getItem('kermach.' + k.slice(11)) !== (i === 0 ? 'kept' : 'v' + i));
    const oldGone = keys.filter((k) => localStorage.getItem(k) === null);
    if (lost.length || oldGone.length || localStorage.getItem('kermach.moved') !== '1') bad.push({ n, count, lost: lost.length, oldGone: oldGone.length });
  }
  localStorage.clear();
  return bad;
})()`;

app.whenReady().then(async () => {
  const page = path.join(data, 'page.html');
  fs.writeFileSync(page, '<!doctype html><meta charset="utf-8"><title>theme-moved</title>');
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true } });
  await win.loadFile(page);
  let red = false;
  for (const [file, block] of Object.entries(COPIES)) {
    const bad = await win.webContents.executeJavaScript(probe(block));
    if (bad.length) {
      red = true;
      console.error(
        `theme-moved: RED — ${file}: in ${bad.length} of ${SETS} key sets a key was not copied; first: ${JSON.stringify(bad[0])}`,
      );
    } else console.log(`theme-moved: ok — ${file}: ${SETS} key sets, every old key copied, old keys kept`);
  }
  win.destroy();
  app.exit(red ? 1 : 0);
});
app.on('quit', () => {
  try {
    fs.rmSync(data, { recursive: true, force: true });
  } catch {
    // Chromium may still hold a file of the profile; the folder is in the temp dir
  }
});
