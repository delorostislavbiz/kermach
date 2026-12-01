// node-pty ABI proof (plan 1.2): the Node-API prebuild must load and spawn a process
// under plain Node and under Electron-as-Node, without @electron/rebuild.
// Usage: node scripts/verify-pty.cjs            runs both runtimes
//        <runtime> scripts/verify-pty.cjs child  one runtime, prints "pty ok <versions>"
'use strict';
const { spawnSync } = require('child_process');

if (process.argv[2] === 'child') {
  const pty = require('node-pty');
  const win = process.platform === 'win32';
  const p = pty.spawn(win ? 'cmd.exe' : 'sh', win ? ['/c', 'echo ok'] : ['-c', 'echo ok'], { cols: 80, rows: 24 });
  let out = '';
  p.onData((d) => {
    out += d;
  });
  const timer = setTimeout(() => {
    console.error('pty: timeout');
    process.exit(2);
  }, 15000);
  // conpty may deliver the last data after the exit event: give it a moment before judging.
  p.onExit(() =>
    setTimeout(() => {
      clearTimeout(timer);
      // Not \bok\b: conpty prints "\x1b[Hok", and "H" is a word character.
      if (!/ok\r?\n/.test(out)) {
        console.error(`pty: no output (${out.length} chars)`);
        process.exit(3);
      }
      console.log(
        `pty ok node=${process.versions.node} electron=${process.versions.electron || '-'} napi=${process.versions.napi}`,
      );
      process.exit(0);
    }, 500),
  );
} else {
  const electron = require('electron'); // path to electron.exe when required from Node
  const runs = [
    ['node', process.execPath, {}],
    ['electron-as-node', String(electron), { ELECTRON_RUN_AS_NODE: '1' }],
  ];
  let failed = 0;
  for (const [name, exe, extra] of runs) {
    const r = spawnSync(exe, [__filename, 'child'], {
      env: { ...process.env, ...extra },
      encoding: 'utf8',
      timeout: 30000,
      windowsHide: true,
    });
    const line =
      (r.stdout || '').trim().split('\n').pop() || (r.stderr || '').trim().split('\n').pop() || `exit ${r.status}`;
    console.log(`${name}: ${line}`);
    if (r.status !== 0) failed++;
  }
  process.exit(failed ? 1 : 0);
}
