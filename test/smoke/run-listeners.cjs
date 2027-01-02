// Runner of the close-and-reopen test of main's listeners (test/smoke/listeners.cjs, docs/main-design.md §1.8): one
// start of the app on an isolated data dir and pipe, then cleanup by PID. test/smoke/run.cjs runs it after its
// starts in channel stable; in channel next only by hand.
// Usage: node test/smoke/run-listeners.cjs [--channel=next|stable]   (env: LISTENERS_CYCLES, LISTENERS_OUT — a copy of the
// result)
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync, execFileSync } = require('child_process');
// Before test/guard.cjs is loaded: everything of this run goes into one temporary folder, removed when this process ends.
require('../own-temp.cjs').ownTemp();

const ROOT = path.join(__dirname, '..', '..');
const given = process.argv.slice(2);
const channel = (given.find((a) => a.startsWith('--channel=')) || '').slice('--channel='.length);
if (given.length !== (channel ? 1 : 0) || !['', 'next', 'stable'].includes(channel))
  throw new Error(`not understood: ${given.join(' ')}`);
const electron = String(require('electron'));
try {
  require('../app-entry.cjs').appEntry(ROOT);
} catch (e) {
  console.error(`LISTENERS: FAILED — ${e.message}`);
  process.exit(1);
}
const base = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-listen-'));
const data = path.join(base, 'data');
const project = path.join(base, 'project');
fs.mkdirSync(data);
fs.mkdirSync(project);
const guard = require('../guard.cjs');
const pipe = guard.mintPipe('smoke');
guard.assertIsolated({ pipe, data }, 'listeners');
// No tab starts in a folder the person has not answered for (D-106).
require('../trusted.cjs').trustFolders(data, project);
const env = { ...guard.scrub(process.env), SMOKE_DATA: data, SMOKE_PIPE: pipe, SMOKE_PROJECT: project };
delete env.ELECTRON_RUN_AS_NODE;
// The channel asked for, named on purpose after the scrub (test/smoke/run.cjs says why).
if (channel) env.KERMACH_CHANNEL = channel;

const out = path.join(base, 'result.txt');
const r = spawnSync(electron, [path.join(__dirname, 'listeners.cjs')], {
  cwd: ROOT,
  env: { ...env, SMOKE_OUT: out },
  stdio: 'ignore',
  timeout: 540000,
  windowsHide: true,
});
let text = '';
try {
  text = fs.readFileSync(out, 'utf8');
} catch {
  // no result file: said on the next line
}
console.log(`--- listeners (exit ${r.status ?? (r.error?.code || r.signal)})\n${text || 'no result file'}`);
const failed = r.status !== 0 || !/RESULT: ok/.test(text);
if (process.env.LISTENERS_OUT) {
  try {
    fs.writeFileSync(process.env.LISTENERS_OUT, text || 'no result file\n');
  } catch {
    // the copy is optional: the result is printed above
  }
}

// Cleanup, as test/smoke/run.cjs: the daemon of the run on its own pipe, then what is found by the folder, by PID.
{
  const s = spawnSync(process.execPath, [path.join(__dirname, 'stop-daemon.cjs')], {
    env: { ...env, KERMACH_DATA: data, KERMACH_PIPE: pipe, ELECTRON_RUN_AS_NODE: '1' },
    encoding: 'utf8',
    timeout: 30000,
    windowsHide: true,
  });
  console.log(`daemon of the run: ${String(s.stdout || '').trim() || `no answer (exit ${s.status})`}`);
}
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
  // a busy file stays in the temp folder
}
console.log(failed ? 'LISTENERS: FAILED' : 'LISTENERS: ok');
process.exit(failed ? 1 : 0);
