// Runner for the app smoke test: two starts of the app on one isolated data dir, then cleanup by PID.
// Usage: node test/smoke/run.cjs [--pages=projects:next,project:legacy]   (the same checks on the new pages: the twins of
// docs/renderer-design.md §7.4; the new project page is an empty frame until S7, so the project window stays legacy)
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync, execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const { pagesOf } = require('../transcripts/next-pages.cjs');
const given = process.argv.slice(2);
const pages = (given.find((a) => a.startsWith('--pages=')) || '').slice('--pages='.length);
// An argument that is not understood must not pass as a run on the legacy pages.
if (given.length !== (pages ? 1 : 0)) throw new Error(`not understood: ${given.join(' ')}`);
if (pages) pagesOf(pages);
console.log(`pages: ${pages || 'the default of the channel'}`);
const electron = String(require('electron'));
// The app runs from its build (dist/main/): a missing or old build fails here with one line, before Electron starts.
try {
  require('../app-entry.cjs').appEntry(ROOT);
} catch (e) {
  console.error(`SMOKE: FAILED — ${e.message}`);
  process.exit(1);
}
const base = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-smoke-'));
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
if (pages) env.SMOKE_PAGES = pages;
else delete env.SMOKE_PAGES;

let failed = false;
for (const phase of ['1', '2']) {
  const out = path.join(base, `phase${phase}.txt`);
  const r = spawnSync(electron, [path.join(__dirname, 'app-smoke.cjs')], {
    cwd: ROOT,
    env: { ...env, SMOKE_PHASE: phase, SMOKE_OUT: out },
    stdio: 'ignore',
    timeout: 120000,
    windowsHide: true,
  });
  let text = '';
  try {
    text = fs.readFileSync(out, 'utf8');
  } catch {}
  console.log(`--- start ${phase} (exit ${r.status})\n${text || 'no result file'}`);
  if (r.status !== 0 || !/RESULT: ok/.test(text)) failed = true;
}

// Cleanup, step 1: ask the daemon of this run to stop on its own pipe. Its data dir and pipe are in its environment,
// not on its command line, so step 2 cannot find it; a failed run with a live tab would leave it alive for good.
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
    const q = `Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*${base.replace(/'/g, "''")}*' -or $_.CommandLine -like '*kermach-smoke-${process.pid}*' } | ForEach-Object { $_.ProcessId }`;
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
// The close-and-reopen test of main's listeners (docs/main-design.md §1.8), its own start on its own data dir and pipe:
// here, so that it runs in both channels.
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'run-listeners.cjs')], {
    cwd: ROOT,
    env: { ...process.env, SMOKE_PAGES: pages },
    stdio: 'inherit',
    timeout: 600000,
    windowsHide: true,
  });
  if (r.status !== 0) failed = true;
}
console.log(failed ? 'SMOKE: FAILED' : 'SMOKE: ok');
process.exit(failed ? 1 : 0);
