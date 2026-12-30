// A measurement, not a check (docs/main-design.md §10, plan 04 S10): the start of the app right after a reboot, with
// its files not in the disk cache. The owner runs it by hand once after each of six reboots; nothing goes into
// autostart or the Task Scheduler. One build per reboot, alternating: 1.1.1, 1.2.0, 1.1.1, 1.2.0, 1.1.1, 1.2.0 — both
// use the same Electron binary, so only the first build started after a reboot finds Electron cold.
//
//   node scripts/perf-reboot.cjs --dir <folder> [--any-boot]
//
// <folder> has to be named. It holds apps/v111 and apps/main (two staged apps of channel next, copies of out/stage/app)
// and gets one sample-N.json per run. Each run:
//   1. refuses when a sample of this boot is there already (a second run after one reboot would be warm; --any-boot
//      turns that off, for a test of the script) or when six samples are there;
//   2. waits until the machine has been up 120 s and its processor is idle (≤ 25 % twice, 5 s apart; at most 3 min);
//   3. runs scripts/perf-baseline.cjs --first-only on the build of this turn: one cold start, its own data folder,
//      pipe and APPDATA in TEMP, windows hidden, the tray a stub (scripts/perf-baseline-main.cjs) — the installed
//      Kermach and its data are never touched;
//   4. writes sample-N.json; at the sixth prints the medians and the limit (1.2.0 ≤ 1.1.1 × 1.10) and writes
//      summary.txt.
// KERMACH_PERF_STOP=<file>: when that file exists nothing is run (a load flag).
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
// Everything of this run goes into one temporary folder, removed when this process ends.
require('../test/own-temp.cjs').ownTemp();

const argv = process.argv.slice(2);
const fail = (m) => {
  console.error(`perf-reboot: ${m}`);
  process.exit(2);
};
const at = argv.indexOf('--dir');
const dir = at < 0 ? '' : argv[at + 1];
if (!dir || dir.startsWith('--'))
  fail(
    'name the folder of the samples: node scripts/perf-reboot.cjs --dir <folder> [--any-boot]\n' +
      '  <folder> holds the two staged apps, apps/v111 and apps/main, and gets a sample-N.json per run.\n' +
      '  KERMACH_PERF_STOP=<file>: when that file exists nothing is run (not set: no such file is looked for).',
  );
const DIR = path.resolve(dir);
const ANY_BOOT = argv.includes('--any-boot');
const STOP = process.env.KERMACH_PERF_STOP || '';
const TURNS = ['v111', 'main', 'v111', 'main', 'v111', 'main'];
const LIMIT = 1.1;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const ps = (cmd) =>
  spawnSync('powershell.exe', ['-NoProfile', '-Command', cmd], { encoding: 'utf8', windowsHide: true }).stdout.trim();
const bootTime = () => ps("(Get-CimInstance Win32_OperatingSystem).LastBootUpTime.ToString('o')");
const availMb = () => Number(ps('(Get-CimInstance Win32_PerfFormattedData_PerfOS_Memory).AvailableMBytes'));
const cpuLoad = () => Number(ps('(Get-CimInstance Win32_Processor | Measure-Object LoadPercentage -Average).Average'));
const kermachProcs = () => Number(ps('@(Get-Process Kermach,Kermach-Next -ErrorAction SilentlyContinue).Count'));
const median = (a) => {
  const s = [...a].sort((x, y) => x - y);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

const samples = () =>
  fs
    .readdirSync(DIR)
    .filter((f) => /^sample-\d+\.json$/.test(f))
    .map((f) => JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8')))
    .sort((a, b) => a.n - b.n);

function summary(all) {
  const lines = [`perf-reboot: ${all.length} samples in ${DIR}`];
  for (const s of all)
    lines.push(
      `  ${s.n} ${s.build.padEnd(4)} boot ${s.boot}  up ${s.uptime_s} s  avail ${s.avail_mb} MB  cpu ${s.cpu_load} %  ` +
        `window ${s.window_ms} ms  connected ${s.connected_ms} ms  first JS ${s.before_js_ms} ms`,
    );
  const verdicts = [];
  for (const k of ['window_ms', 'connected_ms']) {
    const v = (b) => all.filter((s) => s.build === b && Number.isFinite(s[k])).map((s) => s[k]);
    const a = v('v111');
    const b = v('main');
    if (!a.length || !b.length) continue;
    const ma = median(a);
    const mb = median(b);
    const ok = mb <= ma * LIMIT;
    verdicts.push(ok);
    lines.push(
      `${k}: 1.1.1 median ${ma} [${a.join(' ')}]  1.2.0 median ${mb} [${b.join(' ')}]  ` +
        `${mb >= ma ? '+' : ''}${((mb / ma - 1) * 100).toFixed(1)} %  limit ${Math.round(ma * LIMIT)} ms: ${ok ? 'within' : 'OVER'}`,
    );
  }
  return { text: lines.join('\n'), ok: verdicts.length === 2 && verdicts.every(Boolean) };
}

void (async () => {
  if (process.platform !== 'win32') fail('Windows only');
  for (const b of ['v111', 'main'])
    if (!fs.existsSync(path.join(DIR, 'apps', b, 'package.json')))
      fail(`no staged app in ${path.join(DIR, 'apps', b)}`);
  if (fs.existsSync(STOP)) fail(`${STOP} exists (the load flag) — nothing is run; run again when it is gone`);
  const done = samples();
  if (done.length >= TURNS.length) {
    console.log(summary(done).text);
    console.log('All six samples are there; nothing is run.');
    process.exit(0);
  }
  const boot = bootTime();
  const same = done.find((s) => s.boot === boot);
  if (same && !ANY_BOOT)
    fail(
      `sample ${same.n} is of this boot (${boot}) already: reboot first (Restart, not shut down and power on: with ` +
        'Fast Startup a power-on is not a new boot) — a second start after one boot is warm',
    );
  // A failed start read the files into the cache as well: a retry in the same boot would be warm.
  const tried = fs.readdirSync(DIR).filter((f) => /^failed-\d+-\d+\.txt$/.test(f));
  if (!ANY_BOOT && tried.some((f) => fs.readFileSync(path.join(DIR, f), 'utf8').startsWith(`boot ${boot}\n`)))
    fail(`a start of this boot (${boot}) failed already: reboot first (use Restart, not shut down and power on)`);
  const n = done.length + 1;
  const build = TURNS[n - 1];
  console.log(
    `perf-reboot: sample ${n} of ${TURNS.length}, build ${build === 'v111' ? '1.1.1' : '1.2.0'}, boot ${boot}`,
  );

  // The machine after logon: up at least 120 s, then the processor idle.
  while (os.uptime() < 120) {
    console.log(`  the machine has been up ${Math.round(os.uptime())} s; waiting until 120 s`);
    await sleep(Math.min(15000, (120 - os.uptime()) * 1000 + 500));
  }
  let quiet = 0;
  let load = cpuLoad();
  for (let i = 0; i < 36 && quiet < 2; i++) {
    quiet = load <= 25 ? quiet + 1 : 0;
    if (quiet < 2) {
      if (load > 25) console.log(`  processor ${load} %; waiting for ≤ 25 % twice, 5 s apart`);
      await sleep(5000);
      load = cpuLoad();
    }
  }
  if (fs.existsSync(STOP)) fail(`${STOP} appeared — nothing is run`);

  const out = path.join(os.tmpdir(), `kermach-perf-reboot-${process.pid}.jsonl`);
  const machine = {
    n,
    build,
    boot,
    at: new Date().toISOString(),
    uptime_s: Math.round(os.uptime()),
    avail_mb: availMb(),
    cpu_load: load,
    kermach_processes: kermachProcs(),
  };
  const r = spawnSync(
    process.execPath,
    [path.join(__dirname, 'perf-baseline.cjs'), '--app', path.join(DIR, 'apps', build), '--first-only', '--out', out],
    { encoding: 'utf8', windowsHide: true, env: { ...process.env, KERMACH_PERF_STOP: STOP } },
  );
  let row = null;
  try {
    row = JSON.parse(fs.readFileSync(out, 'utf8').split('\n').filter(Boolean)[0]);
  } catch {
    row = null;
  }
  fs.rmSync(out, { force: true });
  if (r.status !== 0 || !row || !Number.isFinite(row.window_ms)) {
    fs.writeFileSync(path.join(DIR, `failed-${n}-${Date.now()}.txt`), `boot ${boot}\n${r.stdout}\n${r.stderr}\n`);
    fail(`the start failed (exit ${r.status}); its output is in ${DIR}; no sample is written, the turn stays ${n}`);
  }
  const sample = { ...machine, ...row, n, build };
  fs.writeFileSync(path.join(DIR, `sample-${n}.json`), `${JSON.stringify(sample, null, 2)}\n`);
  console.log(
    `  sample ${n}: window ${row.window_ms} ms, connected ${row.connected_ms} ms, first JS ${row.before_js_ms} ms ` +
      `(up ${machine.uptime_s} s, ${machine.avail_mb} MB available, processor ${load} %)`,
  );
  if (n < TURNS.length) {
    console.log(`  written: ${path.join(DIR, `sample-${n}.json`)}. Next: reboot, log on, run the same command.`);
    process.exit(0);
  }
  const s = summary(samples());
  fs.writeFileSync(path.join(DIR, 'summary.txt'), `${s.text}\n`);
  console.log(s.text);
  console.log(`  written: ${path.join(DIR, 'summary.txt')}`);
  process.exit(s.ok ? 0 : 1);
})();
