// A measurement, not a check (plan 03 S9): how long a daemon takes from the start of its process to the line
// the "listening" line in its journal. Several daemon files are run in turn; the order is reversed every round, so that no file
// is always first. The first round warms the disk cache and is dropped.
//
//   node scripts/perf-start.cjs [--runtime node|electron] [--rounds 12] label=file [label=file ...]
//   e.g.  node scripts/perf-start.cjs --runtime electron legacy=test/fixtures/legacy-daemon/daemon/daemon.js next=dist/daemon-next.cjs
//
// KERMACH_PERF_STOP=<file>: when that file exists the run stops before the next round (a load flag of the machine).
// Every daemon gets its own data folder and its own pipe; it is stopped as a tree by the number of a live process.
'use strict';
const fs = require('node:fs');
const os = require('node:os');
// Before test/guard.cjs is loaded: everything of this run goes into one temporary folder, removed when this process ends.
require('../test/own-temp.cjs').ownTemp();
// The shared guard of every entry point that starts a daemon (docs/answers-03-r30.md §2).
const guard = require('../test/guard.cjs');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const argv = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i < 0 ? fallback : argv.splice(i, 2)[1];
};
const runtime = opt('runtime', 'node');
const rounds = Number(opt('rounds', '12'));
const sides = argv.map((a) => {
  const i = a.indexOf('=');
  return { label: a.slice(0, i), file: path.resolve(ROOT, a.slice(i + 1)), ms: [] };
});
if (sides.length < 1 || sides.some((s) => !s.label || !fs.existsSync(s.file)) || !(rounds >= 2)) {
  console.error('usage: node scripts/perf-start.cjs [--runtime node|electron] [--rounds N>=2] label=file ...');
  process.exit(2);
}
const exe = runtime === 'electron' ? String(require('electron')) : process.execPath;
const STOP = process.env.KERMACH_PERF_STOP || '';
const BASE = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-perf-start-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const freeMb = () => Math.round(os.freemem() / 1048576);

const env = (data, pipe) => {
  const e = { ...process.env, KERMACH_DATA: data, KERMACH_PIPE: pipe, KERMACH_IDLE_MS: '120000' };
  for (const k of Object.keys(e))
    if (/^(KERMACH|TERMINALUS)_(CARD|CHANNEL|AUTOSTART|SOUND|HOOK_TOKEN|HOOK_PORT|TAB_KEY)$/.test(k)) delete e[k];
  if (runtime === 'electron') e.ELECTRON_RUN_AS_NODE = '1';
  else delete e.ELECTRON_RUN_AS_NODE;
  return e;
};

let n = 0;
async function once(side) {
  const id = ++n;
  const data = path.join(BASE, String(id));
  fs.mkdirSync(data, { recursive: true });
  const pipe = guard.mintPipe('perf');
  guard.assertIsolated({ pipe, data }, 'perf-start');
  const log = path.join(data, 'logs', 'daemon.log');
  let exited = false;
  const t0 = process.hrtime.bigint();
  const p = spawn(exe, [side.file], { env: env(data, pipe), stdio: 'ignore', windowsHide: true, cwd: os.homedir() });
  p.on('exit', () => (exited = true));
  let ms = NaN;
  // The journal is looked at every 2 ms: the difference between two builds is tens of milliseconds.
  for (;;) {
    let text = '';
    try {
      text = fs.readFileSync(log, 'utf8');
    } catch {
      text = '';
    }
    const now = Number(process.hrtime.bigint() - t0) / 1e6;
    if (text.includes('слушаю ')) {
      ms = now;
      break;
    }
    if (exited || now > 20000) break;
    await sleep(2);
  }
  if (!exited && p.pid)
    spawnSync('taskkill', ['/T', '/F', '/PID', String(p.pid)], { stdio: 'ignore', windowsHide: true });
  for (let i = 0; i < 200 && !exited; i++) await sleep(10);
  return ms;
}

const median = (a) => {
  const s = [...a].sort((x, y) => x - y);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

(async () => {
  console.log(
    `start time, runtime ${runtime} (${exe}), ${rounds} rounds (the first is dropped); free memory ${freeMb()} MB`,
  );
  let stopped = false;
  for (let r = 0; r < rounds; r++) {
    if (STOP && fs.existsSync(STOP)) {
      stopped = true;
      console.log(`stopped before round ${r + 1}: ${STOP} exists`);
      break;
    }
    const order = r % 2 ? [...sides].reverse() : sides;
    for (const s of order) {
      const ms = await once(s);
      if (r > 0) s.ms.push(ms);
      await sleep(150);
    }
  }
  const base = median(sides[0].ms.filter(Number.isFinite));
  for (const s of sides) {
    const ok = s.ms.filter(Number.isFinite);
    const m = median(ok);
    const d =
      s === sides[0] ? '' : `  ${m - base >= 0 ? '+' : ''}${(m - base).toFixed(1)} ms against ${sides[0].label}`;
    console.log(
      `${s.label}: median ${m.toFixed(1)} ms [${Math.min(...ok).toFixed(0)}..${Math.max(...ok).toFixed(0)}] (${ok.length} of ${s.ms.length}), ${fs.statSync(s.file).size} bytes${d}`,
    );
    console.log(`  ${s.ms.map((x) => (Number.isFinite(x) ? x.toFixed(0) : 'none')).join(' ')}`);
  }
  console.log(`free memory at the end ${freeMb()} MB`);
  try {
    fs.rmSync(BASE, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  } catch {
    // a journal may still be open for a moment; the folder is in TEMP
  }
  process.exit(stopped ? 3 : sides.some((s) => s.ms.some((x) => !Number.isFinite(x))) ? 1 : 0);
})();
