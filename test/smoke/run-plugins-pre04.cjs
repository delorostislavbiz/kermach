// Runner for test/smoke/plugins-pre04.cjs (docs/main-design.md §8.7): one start of the app on an isolated data
// folder with the two fixture plugins, then the cleanup by PID as in test/smoke/run.cjs.
// Usage: node test/smoke/run-plugins-pre04.cjs   (the app in channel stable; there is no run in channel next)
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync, execFileSync } = require('child_process');
// Before test/guard.cjs is loaded: everything of this run goes into one temporary folder, removed when this process ends.
require('../own-temp.cjs').ownTemp();

const ROOT = path.join(__dirname, '..', '..');
// guard.scrub below takes KERMACH_CHANNEL out of the app's environment: given so, the run would be stable without a word.
if (process.env.KERMACH_CHANNEL !== undefined) {
  console.error('PLUGINS-PRE04: FAILED — KERMACH_CHANNEL does not reach the app: this run is in channel stable only');
  process.exit(1);
}
if (process.argv.length > 2) throw new Error(`not understood: ${process.argv.slice(2).join(' ')}`);
const electron = String(require('electron'));
// The app runs from its build (dist/main/): a missing or old build fails here with one line, before Electron starts.
try {
  require('../app-entry.cjs').appEntry(ROOT);
} catch (e) {
  console.error(`PLUGINS-PRE04: FAILED — ${e.message}`);
  process.exit(1);
}
const base = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-smoke-'));
const data = path.join(base, 'data');
const project = path.join(base, 'project');
fs.mkdirSync(data);
fs.mkdirSync(project);
const guard = require('../guard.cjs');
const pipe = guard.mintPipe('smoke');
guard.assertIsolated({ pipe, data }, 'plugins-pre04');
const env = { ...guard.scrub(process.env), SMOKE_DATA: data, SMOKE_PIPE: pipe, SMOKE_PROJECT: project };
delete env.ELECTRON_RUN_AS_NODE;

const out = path.join(base, 'result.txt');
const r = spawnSync(electron, [path.join(__dirname, 'plugins-pre04.cjs')], {
  cwd: ROOT,
  env: { ...env, SMOKE_OUT: out },
  stdio: 'ignore',
  timeout: 120000,
  windowsHide: true,
});
let text = '';
try {
  text = fs.readFileSync(out, 'utf8');
} catch {
  // no result file: reported below
}
console.log(`--- plugins-pre04 (exit ${r.status ?? (r.error?.code || r.signal)})\n${text || 'no result file'}`);
const failed = r.status !== 0 || !/RESULT: ok/.test(text);

// Cleanup, step 1: the daemon the project window started, stopped on its own pipe.
{
  const s = spawnSync(process.execPath, [path.join(__dirname, 'stop-daemon.cjs')], {
    env: { ...env, KERMACH_DATA: data, KERMACH_PIPE: pipe, ELECTRON_RUN_AS_NODE: '1' },
    encoding: 'utf8',
    timeout: 30000,
    windowsHide: true,
  });
  console.log(`daemon of the run: ${String(s.stdout || '').trim() || `no answer (exit ${s.status})`}`);
}
// Step 2: what is found by the data folder on the command line, killed as a tree by PID. Never by name.
if (process.platform === 'win32') {
  try {
    const q = `Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*${base.replace(/'/g, "''")}*' } | ForEach-Object { $_.ProcessId }`;
    const pids = execFileSync('powershell', ['-NoProfile', '-Command', q], { encoding: 'utf8', windowsHide: true })
      .split(/\s+/)
      .filter(Boolean);
    for (const pid of pids) spawnSync('taskkill', ['/T', '/F', '/PID', pid], { stdio: 'ignore', windowsHide: true });
    console.log(`left after the run and killed: ${pids.length}`);
  } catch (e) {
    console.log(`cleanup query failed: ${e.message}`);
  }
}
try {
  fs.rmSync(base, { recursive: true, force: true });
} catch {
  // the temp folder is removed by the system later if a process still holds a file
}
console.log(failed ? 'PLUGINS-PRE04: FAILED' : 'PLUGINS-PRE04: ok');
process.exit(failed ? 1 : 0);
