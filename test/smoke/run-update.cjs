// Runner for the updater channel check: channel "next" answers "none" offline, the stable channel still tries the network.
// Usage: node test/smoke/run-update.cjs
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
// Before test/guard.cjs is loaded: everything of this run goes into one temporary folder, removed when this process ends.
require('../own-temp.cjs').ownTemp();

// SMOKE_ELECTRON: another electron.exe, to compare versions of Electron without touching package.json.
const electron = process.env.SMOKE_ELECTRON || String(require('electron'));
const base = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-upd-'));
// The shared guard of every entry point (docs/answers-03-r30.md §2).
const guard = require('../guard.cjs');
const pipe = guard.mintPipe('upd');
guard.assertIsolated({ pipe, data: path.join(base, 'data') }, 'run-update');
const want = { next: 'none', '': 'error' };
let failed = false;
for (const channel of ['next', '']) {
  const out = path.join(base, `out-${channel || 'stable'}.txt`);
  const env = {
    ...process.env,
    KERMACH_CHANNEL: channel,
    KERMACH_DATA: path.join(base, 'data'),
    KERMACH_PIPE: pipe,
    SMOKE_OUT: out,
  };
  delete env.ELECTRON_RUN_AS_NODE;
  const r = spawnSync(electron, [path.join(__dirname, 'update-channel.cjs')], {
    env,
    stdio: ['ignore', 'ignore', 'pipe'],
    timeout: 60000,
    windowsHide: true,
  });
  let state = '';
  try {
    state = JSON.parse(fs.readFileSync(out, 'utf8')).state;
  } catch {
    // no result file: reported below as a failure
  }
  const ok = r.status === 0 && state === want[channel];
  console.log(
    `${ok ? 'ok  ' : 'FAIL'} channel '${channel || 'stable'}': update check state '${state}' (expected '${want[channel]}')`,
  );
  // The state may be right and the run still fail: Electron did not end with 0. Say how it ended.
  if (!ok)
    console.log(
      `     Electron ended with status ${r.status}, signal ${r.signal}${r.error ? `, error ${r.error.message}` : ''}`,
    );
  if (!ok) console.log(`     stderr, the tail: ${String(r.stderr || '').slice(-1500) || '(empty)'}`);
  if (!ok) failed = true;
}
fs.rmSync(base, { recursive: true, force: true });
console.log(failed ? 'UPDATE CHANNEL: FAILED' : 'UPDATE CHANNEL: ok');
process.exit(failed ? 1 : 0);
