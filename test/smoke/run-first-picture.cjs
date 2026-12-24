// Runner of first-picture.cjs: starts of the app on the new pages, each on its own data dir and pipe. The theme is light
// on purpose: a page that does not know its theme yet is dark, and would pass on a dark one. In the second start the left
// panel of the project is hidden.
// Usage: node test/smoke/run-first-picture.cjs   (SMOKE_LOOK=<ui>-<light|dark>[-off]: that one start;
// SMOKE_KEEP=<file>: the result and the pictures stay there)
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const electron = String(require('electron'));
const guard = require('../guard.cjs');
/** One start. Whether every check of it passed. @param {string} look kermach, termius, studio or deck; light or dark; off */
function start(look) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-first-picture-'));
  const data = path.join(base, 'data');
  const project = path.join(base, 'project');
  fs.mkdirSync(data);
  fs.mkdirSync(project);
  const pipe = guard.mintPipe('smoke');
  guard.assertIsolated({ pipe, data }, 'first-picture');
  // kermach, termius, studio or deck, in light or dark.
  const [ui, appearance, off] = look.split('-');
  fs.writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ ui, appearance }));
  if (off) {
    const prefs = { v: 1, imported: true, sideOff: { [project]: true }, grpOff: {} };
    fs.writeFileSync(path.join(data, 'window-prefs.json'), JSON.stringify(prefs));
  }
  const out = process.env.SMOKE_KEEP ? `${process.env.SMOKE_KEEP}-${look}.txt` : path.join(base, 'out.txt');
  const env = {
    ...guard.scrub(process.env),
    SMOKE_DATA: data,
    SMOKE_PIPE: pipe,
    SMOKE_PROJECT: project,
    SMOKE_OUT: out,
    SMOKE_LOOK: look,
  };
  delete env.ELECTRON_RUN_AS_NODE;
  const r = spawnSync(electron, [path.join(__dirname, 'first-picture.cjs')], {
    cwd: ROOT,
    env,
    stdio: 'ignore',
    timeout: 60000,
    windowsHide: true,
  });
  let text = '';
  try {
    text = fs.readFileSync(out, 'utf8');
  } catch {}
  console.log(`first-picture, ${look} (exit ${r.status ?? (r.error?.code || r.signal)})\n${text || 'no result file'}`);
  spawnSync(process.execPath, [path.join(__dirname, 'stop-daemon.cjs')], {
    env: { ...env, KERMACH_DATA: data, KERMACH_PIPE: pipe, ELECTRON_RUN_AS_NODE: '1' },
    timeout: 30000,
    windowsHide: true,
  });
  try {
    fs.rmSync(base, { recursive: true, force: true });
  } catch {
    // Chromium may still hold a file of the profile; the folder is in the temp dir
  }
  return r.status === 0 && /RESULT: ok/.test(text);
}

const looks = process.env.SMOKE_LOOK ? [process.env.SMOKE_LOOK] : ['kermach-light', 'kermach-light-off'];
const red = looks.filter((look) => !start(look));
console.log(red.length ? `FIRST PICTURE: FAILED — ${red.join(', ')}` : 'FIRST PICTURE: ok');
process.exit(red.length ? 1 : 0);
