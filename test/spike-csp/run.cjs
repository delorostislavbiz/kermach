// Runner of the spike's probe: two starts on isolated data folders and pipes, the new pages and the legacy ones.
// Cleanup by the daemon's own pipe, then by PID tree of what has the run's folder on its command line. Never by name.
// Usage: node test/spike-csp/run.cjs [out-dir]
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync, execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const electron = String(require('electron'));
require('../app-entry.cjs').appEntry(ROOT);
const guard = require('../guard.cjs');
const outDir = path.resolve(process.argv[2] || path.join(ROOT, 'test', 'spike-csp', 'results'));
fs.mkdirSync(outDir, { recursive: true });

let failed = false;
for (const mode of ['next', 'legacy']) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-smoke-spike-'));
  const data = path.join(base, 'data');
  const project = path.join(base, 'project');
  fs.mkdirSync(path.join(data, 'plugins', 'spike-own'), { recursive: true });
  fs.mkdirSync(project);
  // A user plugin, loaded by the new page in a Worker (renderer/plugin-worker.js) from kermach-app://app/own/.
  fs.writeFileSync(
    path.join(data, 'plugins', 'spike-own', 'plugin.js'),
    [
      'kermachPlugin((host) => {',
      "  host.log('setup ran');",
      "  try { (0, eval)('1'); host.log('eval ran'); } catch (e) { host.log('eval refused ' + e.name); }",
      "  import('https://example.invalid/y.js').then(() => host.log('import ran'), (e) => host.log('import refused ' + e.name));",
      '  return () => {};',
      '});',
      '',
    ].join('\n'),
  );
  const pipe = guard.mintPipe('smoke');
  guard.assertIsolated({ pipe, data }, 'spike-csp');
  const env = { ...guard.scrub(process.env), SPIKE_DATA: data, SPIKE_PIPE: pipe, SPIKE_PROJECT: project };
  delete env.ELECTRON_RUN_AS_NODE;
  const out = path.join(outDir, `${mode}.json`);
  try {
    fs.rmSync(out, { force: true });
  } catch {
    // nothing to remove or copy
  }
  const r = spawnSync(electron, [path.join(__dirname, 'probe.cjs')], {
    cwd: ROOT,
    env: { ...env, SPIKE_OUT: out, KERMACH_NEXT_PAGES: mode === 'next' ? '1' : '0' },
    stdio: 'ignore',
    timeout: 150000,
    windowsHide: true,
  });
  console.log(
    `--- ${mode}: exit ${r.status}${r.error ? ` (${r.error.message})` : ''}, ${fs.existsSync(out) ? out : 'no result file'}`,
  );
  if (r.status !== 0) failed = true;
  try {
    fs.copyFileSync(path.join(data, 'logs', 'main.log'), path.join(outDir, `${mode}-main.log`));
  } catch {
    // nothing to remove or copy
  }
  {
    const s = spawnSync(process.execPath, [path.join(ROOT, 'test', 'smoke', 'stop-daemon.cjs')], {
      env: { ...env, KERMACH_DATA: data, KERMACH_PIPE: pipe, ELECTRON_RUN_AS_NODE: '1' },
      encoding: 'utf8',
      timeout: 30000,
      windowsHide: true,
    });
    console.log(`daemon of the run: ${String(s.stdout || '').trim() || `no answer (exit ${s.status})`}`);
  }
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
  try {
    fs.rmSync(base, { recursive: true, force: true });
  } catch {
    // nothing to remove or copy
  }
}
process.exit(failed ? 1 : 0);
