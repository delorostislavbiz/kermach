// One start of the app for a probe on the new pages, on its own data dir and pipe: run-first-picture.cjs, run-fallback-font.cjs.
// SMOKE_KEEP=<file>: the result and the pictures of the probe stay there.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
// Before test/guard.cjs is loaded: everything of this run goes into one temporary folder, removed when this process ends.
require('../own-temp.cjs').ownTemp();

const ROOT = path.join(__dirname, '..', '..');
const electron = String(require('electron'));
const guard = require('../guard.cjs');
/**
 * One start of a probe. Whether every check of it passed.
 * @param {string} probe the name of the file of the probe, without .cjs
 * @param {string} look kermach, termius, or the name of an older theme; light or dark; off
 * @param {'project' | 'projects'} [window] the window of the probe, SMOKE_WINDOW; `projects` has one project in its list
 * @param {(project: string) => void} [fill] puts files into the folder of the project before the start
 */
function start(probe, look, window = 'project', fill) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-smoke-'));
  const data = path.join(base, 'data');
  const project = path.join(base, 'project');
  fs.mkdirSync(data);
  fs.mkdirSync(project);
  if (fill) fill(project);
  const pipe = guard.mintPipe('smoke');
  guard.assertIsolated({ pipe, data }, probe);
  // The theme, light or dark, and whether the panel is hidden.
  const [ui, appearance, off] = look.split('-');
  fs.writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ ui, appearance }));
  if (off) {
    const prefs = { v: 1, imported: true, sideOff: { [project]: true }, grpOff: {} };
    fs.writeFileSync(path.join(data, 'window-prefs.json'), JSON.stringify(prefs));
  }
  if (window === 'projects') {
    const one = { id: 'p1', name: 'project', path: project, color: '#21B568', icon: 'folder' };
    fs.writeFileSync(
      path.join(data, 'projects.json'),
      JSON.stringify({ v: 2, groups: [], projects: [one], importedFromOrca: { at: '', count: 0 } }),
    );
  }
  const kept = `${process.env.SMOKE_KEEP}-${window === 'project' ? '' : `${window}-`}${look}.txt`;
  const out = process.env.SMOKE_KEEP ? kept : path.join(base, 'out.txt');
  const env = {
    ...guard.scrub(process.env),
    SMOKE_DATA: data,
    SMOKE_PIPE: pipe,
    SMOKE_PROJECT: project,
    SMOKE_OUT: out,
    SMOKE_LOOK: look,
    SMOKE_WINDOW: window,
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
  console.log(
    `${probe}, ${window}, ${look} (exit ${r.status ?? (r.error?.code || r.signal)})\n${text || 'no result file'}`,
  );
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
