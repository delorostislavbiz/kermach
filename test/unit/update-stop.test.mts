// build/update-stop.js, the stop of the old version before an update (divergence: D-023): a process is killed only while it
// is still the one that was found — the same pid, start time and exe — and PowerShell and taskkill are called by full path.
// The script runs as it does in the installer, a separate process with `stop <install folder>`, with a temp install folder
// and a temp data folder. A preload answers its first process lists with a stand-in: a sleeping node child of this test,
// listed as a program of the install folder. Later lists are the real ones, and nothing real runs from the temp folder.
// So the only process the script can ever kill is the test's own child.
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
/** The file under test; KERMACH_UPDATE_STOP points at another copy (the red-first proof runs the old file). */
const FILE = process.env.KERMACH_UPDATE_STOP || path.join(ROOT, 'build', 'update-stop.js');
const WIN = process.platform === 'win32';

/** The preload: the first lists from the test's views, the rest real; every program the script starts is written down. */
const PRELOAD = `'use strict';
const cp = require('child_process');
const fs = require('fs');
const o = JSON.parse(process.env.KERMACH_TEST_VIEWS);
let n = 0;
const note = (k, file) => fs.appendFileSync(o.calls, JSON.stringify({ k, file }) + '\\n');
const real = cp.execFileSync;
cp.execFileSync = function (file, args, opt) {
  note('exec', file);
  const script = (args || []).join(' ');
  if (!/Win32_Process/.test(script) || n >= o.views.length) return real.apply(this, arguments);
  const v = o.views[n++];
  return /CreationDate/.test(script)
    ? v.pid + '\\t1\\t' + v.started + '\\t' + v.exe + '\\t"' + v.exe + '"\\r\\n'
    : v.pid + '\\t1\\t' + v.exe + '\\t"' + v.exe + '"\\r\\n';
};
const realSpawn = cp.spawnSync;
cp.spawnSync = function (file) { note('spawn', file); return realSpawn.apply(this, arguments); };
`;

const kids: ChildProcess[] = [];
const dirs: string[] = [];
afterEach(() => {
  for (const k of kids.splice(0)) if (k.exitCode === null && k.signalCode === null) k.kill();
  // The link of node may be held for a moment after its process is killed.
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

/**
 * Runs `update-stop.js stop` with the stand-in listed twice: first with start time `found`, then with `now`.
 * real: no views — the child runs from a link of node in the install folder, and the script sees it only in the real lists.
 */
function run(found: number, now: number, real = false) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-test-upd-'));
  dirs.push(tmp);
  const inst = path.join(tmp, 'inst');
  const data = path.join(tmp, 'data');
  fs.mkdirSync(inst);
  const preload = path.join(tmp, 'preload.cjs');
  fs.writeFileSync(preload, PRELOAD);
  const calls = path.join(tmp, 'calls.jsonl');
  fs.writeFileSync(calls, '');
  const exe = path.join(inst, 'Kermach.exe');
  if (real) {
    try {
      fs.linkSync(process.execPath, exe);
    } catch {
      fs.copyFileSync(process.execPath, exe);
    }
  }
  const kid = spawn(real ? exe : process.execPath, ['-e', 'setTimeout(() => {}, 120000)'], {
    stdio: 'ignore',
    windowsHide: true,
  });
  kids.push(kid);
  const pid = kid.pid as number;
  const views = real
    ? []
    : [
        { pid, started: found, exe },
        { pid, started: now, exe },
      ];
  const r = spawnSync(process.execPath, ['--require', preload, FILE, 'stop', inst, 'test'], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 90000,
    env: { ...process.env, TERMINALUS_DATA: data, KERMACH_TEST_VIEWS: JSON.stringify({ views, calls }) },
  });
  const logFile = path.join(data, 'update.log');
  return {
    pid,
    code: r.status,
    log: fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8') : '',
    calls: fs
      .readFileSync(calls, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l) as { k: string; file: string }),
  };
}

const settle = async (pid: number) => {
  for (let i = 0; i < 20 && alive(pid); i++) await new Promise((r) => setTimeout(r, 100));
};

describe.skipIf(!WIN)('update-stop: never a bare pid (D-023)', () => {
  // divergence: D-023 — red on the file of origin/main: it killed the stand-in by the pid of the first list.
  it('a pid whose start time is not the one that was found is not killed', async () => {
    const r = run(1_000_000, 2_000_000);
    await settle(r.pid);
    expect(alive(r.pid), r.log).toBe(true);
    expect(r.log).toContain(`гашу программа ${r.pid}: не гашу: под этим номером уже другой процесс`);
    expect(r.code, r.log).toBe(0);
  }, 120000);

  it('the same process (pid, start time, exe) is killed, by taskkill and powershell from System32', async () => {
    const r = run(1_000_000, 1_000_000);
    await settle(r.pid);
    expect(alive(r.pid), r.log).toBe(false);
    expect(r.log).toContain(`гашу программа ${r.pid}: да`);
    const sys = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32').toLowerCase();
    const files = r.calls.map((c) => c.file.toLowerCase());
    expect(files).toContain(path.join(sys, 'windowspowershell', 'v1.0', 'powershell.exe'));
    expect(files).toContain(path.join(sys, 'taskkill.exe'));
    expect(
      files.every((f) => f.startsWith(sys + '\\')),
      files.join(', '),
    ).toBe(true);
  }, 120000);

  it('a real process of the install folder, seen only by the real lists, matches itself and is killed', async () => {
    const r = run(0, 0, true);
    await settle(r.pid);
    expect(alive(r.pid), r.log).toBe(false);
    expect(r.log).toContain(`процессов из неё 1: ${r.pid} программа`);
    expect(r.log).toContain(`гашу программа ${r.pid}: да`);
    expect(r.log).toContain('из папки установки ничего не работает');
    expect(r.code, r.log).toBe(0);
  }, 120000);
});
