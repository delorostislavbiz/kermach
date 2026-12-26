// Runner for the app smoke test: two starts of the app on one isolated data dir, then cleanup by PID. Without --pages
// there is a third one, `back`: the setting that brings the legacy pages back (in channel stable both of them, in channel
// next the project page alone).
// Usage: node test/smoke/run.cjs [--pages=next|legacy|projects:<kind>,project:<kind>] [--channel=next|stable]   (the pages:
// the same checks on the new pages, the twins of docs/renderer-design.md §7.4. The channel: the app in that channel;
// without it, stable)
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync, execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const { checkPages } = require('./pages-of-run.cjs');
const given = process.argv.slice(2);
const pages = (given.find((a) => a.startsWith('--pages=')) || '').slice('--pages='.length);
const channel = (given.find((a) => a.startsWith('--channel=')) || '').slice('--channel='.length);
// An argument that is not understood must not pass as a run on the legacy pages or in channel stable.
if (given.length !== (pages ? 1 : 0) + (channel ? 1 : 0) || !['', 'next', 'stable'].includes(channel))
  throw new Error(`not understood: ${given.join(' ')}`);
// guard.scrub below takes KERMACH_CHANNEL out of the app's environment: given so, the run would be stable without a word.
if (process.env.KERMACH_CHANNEL !== undefined) {
  console.error(
    'SMOKE: FAILED — KERMACH_CHANNEL does not reach the app of the smoke: name the channel with --channel=next',
  );
  process.exit(1);
}
if (pages) checkPages(pages);
console.log(`pages: ${pages || 'the default of the channel'}; channel: ${channel || 'stable'}`);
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
// The channel asked for, named on purpose after the scrub: the scrub keeps a channel of the machine out of the run.
if (channel) env.KERMACH_CHANNEL = channel;
if (pages) env.SMOKE_PAGES = pages;
else delete env.SMOKE_PAGES;

// The key `pages` that the start `back` writes: one window in channel next, so that "the other one stays" is held too.
const BACK = channel === 'next' ? { project: 'legacy' } : { projects: 'legacy', project: 'legacy' };
let failed = false;
for (const phase of pages ? ['1', '2'] : ['1', '2', 'back']) {
  // The way back without the switch (main/pages.ts): the key goes into the settings.json of this data dir, as a person
  // writes it, while the app is closed. Start 1 has no such key: both windows are on the default of the channel.
  if (phase === 'back') {
    const file = path.join(data, 'settings.json');
    const had = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
    if ('pages' in had) throw new Error('settings.json of the run has the key pages before the start `back`');
    fs.writeFileSync(file, JSON.stringify({ ...had, pages: BACK }, null, 2));
  }
  const out = path.join(base, `phase${phase}.txt`);
  const r = spawnSync(electron, [path.join(__dirname, 'app-smoke.cjs')], {
    cwd: ROOT,
    env: {
      ...env,
      SMOKE_PHASE: phase,
      SMOKE_OUT: out,
      ...(phase === 'back' ? { SMOKE_BACK: Object.keys(BACK).join() } : {}),
    },
    stdio: 'ignore',
    timeout: 120000,
    windowsHide: true,
  });
  let text = '';
  try {
    text = fs.readFileSync(out, 'utf8');
  } catch {}
  console.log(`--- start ${phase} (exit ${r.status ?? (r.error?.code || r.signal)})\n${text || 'no result file'}`);
  if (r.status !== 0 || !/RESULT: ok/.test(text)) failed = true;
  // The app says which channel it was in: a run asked for in one channel and made in the other fails.
  const said =
    channel === 'next' ? 'ok   automation events not attached in channel next' : 'ok   automation events attached';
  if (!text.split(/\r?\n/).includes(said)) {
    console.log(`the app was not in channel ${channel || 'stable'}: no line "${said}"`);
    failed = true;
  }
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
  const r = spawnSync(
    process.execPath,
    [path.join(__dirname, 'run-listeners.cjs'), ...(channel ? [`--channel=${channel}`] : [])],
    {
      cwd: ROOT,
      env: { ...process.env, SMOKE_PAGES: pages },
      stdio: 'inherit',
      timeout: 600000,
      windowsHide: true,
    },
  );
  if (r.status !== 0) failed = true;
}
console.log(failed ? 'SMOKE: FAILED' : 'SMOKE: ok');
process.exit(failed ? 1 : 0);
