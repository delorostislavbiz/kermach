// Runner for test/smoke/pages-next.cjs (Migration 05 S4): one start of the app with --pages=next on an isolated data
// dir, then cleanup by PID, as test/smoke/run.cjs does.
// Usage: node test/smoke/run-pages.cjs
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync, execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const electron = String(require('electron'));
// The app runs from its build (dist/main/), the pages from theirs (renderer/dist/): a missing or old build fails here
// with one line, before Electron starts.
try {
  require('../app-entry.cjs').appEntry(ROOT);
} catch (e) {
  console.error(`PAGES: FAILED — ${e.message}`);
  process.exit(1);
}
const base = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-smoke-pages-'));
const data = path.join(base, 'data');
const project = path.join(base, 'project');
fs.mkdirSync(data);
fs.mkdirSync(project);
// The shared guard of every entry point (docs/answers-03-r30.md §2): the pipe is made there, the folder is checked.
const guard = require('../guard.cjs');
const pipe = guard.mintPipe('smoke');
guard.assertIsolated({ pipe, data }, 'smoke');
const env = { ...guard.scrub(process.env), SMOKE_DATA: data, SMOKE_PIPE: pipe, SMOKE_PROJECT: project };
delete env.ELECTRON_RUN_AS_NODE;

let failed = false;
{
  const out = path.join(base, 'result.txt');
  const r = spawnSync(electron, [path.join(__dirname, 'pages-next.cjs')], {
    cwd: ROOT,
    env: { ...env, SMOKE_OUT: out },
    stdio: 'ignore',
    timeout: 120000,
    windowsHide: true,
  });
  let text = '';
  try {
    text = fs.readFileSync(out, 'utf8');
  } catch {}
  console.log(`--- the new pages (exit ${r.status})\n${text || 'no result file'}`);
  if (r.status !== 0 || !/RESULT: ok/.test(text)) failed = true;
}

// Cleanup, step 1: ask the daemon of this run to stop on its own pipe (test/smoke/run.cjs says why).
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'stop-daemon.cjs')], {
    env: { ...env, KERMACH_DATA: data, KERMACH_PIPE: pipe, ELECTRON_RUN_AS_NODE: '1' },
    encoding: 'utf8',
    timeout: 30000,
    windowsHide: true,
  });
  console.log(`daemon of the run: ${String(r.stdout || '').trim() || `no answer (exit ${r.status})`}`);
}
// Step 2: what is found by the data dir on the command line, killed as a tree by PID. Never by name.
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
} catch {}
console.log(failed ? 'PAGES: FAILED' : 'PAGES: ok');
process.exit(failed ? 1 : 0);
