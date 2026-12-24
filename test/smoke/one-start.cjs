// One start of the app for a probe on the new pages, on its own data dir and pipe: run-first-picture.cjs, run-fallback-font.cjs.
// SMOKE_KEEP=<file>: the result and the pictures of the probe stay there.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const electron = String(require('electron'));
const guard = require('../guard.cjs');
/**
 * One start of a probe. Whether every check of it passed.
 * @param {string} probe the name of the file of the probe, without .cjs
 * @param {string} look kermach, termius, studio or deck; light or dark; off
 */
function start(probe, look) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), `kermach-${probe}-`));
  const data = path.join(base, 'data');
  const project = path.join(base, 'project');
  fs.mkdirSync(data);
  fs.mkdirSync(project);
  const pipe = guard.mintPipe('smoke');
  guard.assertIsolated({ pipe, data }, probe);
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
  const r = spawnSync(electron, [path.join(__dirname, `${probe}.cjs`)], {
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
  console.log(`${probe}, ${look} (exit ${r.status ?? (r.error?.code || r.signal)})\n${text || 'no result file'}`);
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

module.exports = { start };
