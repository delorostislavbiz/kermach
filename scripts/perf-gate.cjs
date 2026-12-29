// A measurement, not a check: the main-start gate of three staged builds on one machine
// (docs/migration-05-measure-desktop.md). It drives scripts/perf-baseline.cjs in blocks, waits for a quiet machine
// before every block, and compares the medians.
//
//   node scripts/perf-gate.cjs run --dir <folder> --sitting <0|1|2> --v111 <app> --v120 <app> --main <app>
//                                  [--baseline <perf-baseline.cjs>] [--from <block>]
//   node scripts/perf-gate.cjs sum --dir <folder>
//
// A block is `perf-baseline.cjs --app <side> --rounds 3 --out <file> --show`: one warm-up start, then cold, warm, tabs × 3.
// Since S10 each build is measured on its own pages and shows its windows: a window that is not shown has no first paint
// (docs/answers-05-s10.md §2.2, §3.2). The next start is to be compared with 1.3.0, and its limit belongs to the plan after
// 05: until that plan names them, the sides and the +3 % below are those of the gate of 1.2.0.
// Sitting 1 is v111, v120, main three times; sitting 2 is the reverse order three times: nine rows of a kind a side a
// sitting, 18 pooled. Sitting 0 is one throwaway block a side, never counted by `sum`. There is no third sitting.
// --baseline names the perf-baseline.cjs to run (default: the one beside this file); the Electron is the one its
// node_modules hold, the same for every side.
// The quiet rule, before every block: LoadPercentage of Win32_Processor is sampled every 5 s, and the block starts when
// the mean of the last 60 s is under 15 % and AvailableMBytes is over 9000. A wait of 15 minutes ends the run (exit 4)
// with the processes that load the machine; `--from <block>` goes on from that block.
// The verdict of `sum` is printed first: main against 1.2.0, within +3 % on every gate row, the two sittings pooled, 18 values
// a side (docs/answers-05-gate.md §2); and main's window empty for no more than 100 ms (fp_ms − window_ms, the median of each
// kind of start, docs/answers-05-s10.md §3.2). Exit 0 when the gate passes, 1 when it does not. The tables follow, then the comparison
// with 1.1.1 and with the laptop: a report, it changes neither the verdict nor the exit code.
// Into <folder>/s<sitting>/: NN-<side>.jsonl (the rows), NN-<side>.log (the output of the block), quiet.jsonl (one line
// a block), samples.jsonl (every sample of the waits). An existing block file is never overwritten.
// Nothing is stopped here; perf-baseline.cjs stops only the process trees it started, by pid.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const argv = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i < 0 ? fallback : argv[i + 1];
};
const fail = (m, code = 2) => {
  console.error(`perf-gate: ${m}`);
  process.exit(code);
};
const MODE = argv[0];
const DIR = opt('dir', '') && path.resolve(opt('dir', ''));
const MAIN = require.main === module;
if (MAIN && (!['run', 'sum'].includes(MODE) || !DIR))
  fail('usage: node scripts/perf-gate.cjs <run|sum> --dir <folder> ...');
if (MAIN && ['ab', 'app', 'next-pages', 'leave-out'].some((k) => argv.includes(`--${k}`)))
  fail('the A/B of the pages went with the legacy pages (S10): name three builds, --v111 --v120 --main');

const SIDES = ['v111', 'v120', 'main'];
const NAMES = { v111: '1.1.1', v120: '1.2.0', main: 'main' };
const ROUNDS = 3;
const BLOCKS = 3;
const QUIET = { everyS: 5, samples: 12, loadBelow: 15, availAbove: 9000, limitS: 900 };

/** The sides of a sitting in their order. */
function order(sitting) {
  if (sitting === 0) return SIDES;
  const turn = sitting === 1 ? SIDES : [...SIDES].reverse();
  return Array.from({ length: BLOCKS }, () => turn).flat();
}

/** What perf-baseline.cjs gets on a side, besides --app, --rounds and --out: every side shows its windows. */
const sideArgs = (_side) => ['--show'];

const blockName = (i, side) => `${String(i + 1).padStart(2, '0')}-${side}`;

const ps = (cmd) => {
  const r = spawnSync('powershell.exe', ['-NoProfile', '-Command', cmd], {
    encoding: 'utf8',
    windowsHide: true,
    maxBuffer: 1 << 26,
  });
  if (r.status !== 0) fail(`PowerShell failed (${r.status}): ${r.stderr || r.error}`);
  return r.stdout.trim();
};

// One PowerShell holds the whole wait: starting one for each sample would itself load the machine.
const WAIT = `
$ErrorActionPreference = 'Stop'
$t0 = Get-Date
$loads = New-Object System.Collections.ArrayList
while ($true) {
  $cpu = (Get-CimInstance Win32_Processor | Measure-Object LoadPercentage -Average).Average
  $mem = (Get-CimInstance Win32_PerfFormattedData_PerfOS_Memory).AvailableMBytes
  [void]$loads.Add([double]$cpu)
  $s = [int]((Get-Date) - $t0).TotalSeconds
  "S $s $([int]$cpu) $mem"
  if ($loads.Count -ge ${QUIET.samples}) {
    $mean = ($loads | Select-Object -Last ${QUIET.samples} | Measure-Object -Average).Average
    if ($mean -lt ${QUIET.loadBelow} -and $mem -gt ${QUIET.availAbove}) { "Q quiet $s $([int]($mean * 10))"; break }
  }
  if ($s -ge ${QUIET.limitS}) { "Q loaded $s 0"; break }
  Start-Sleep -Seconds ${QUIET.everyS}
}`;
// The processor time of each process over 10 s, in percent of the whole machine, and the memory it holds.
const LOADERS = `
$a = @{}; Get-Process | ForEach-Object { if ($_.CPU -ne $null) { $a[$_.Id] = $_.CPU } }
Start-Sleep -Seconds 10
Get-Process | Where-Object { $a.ContainsKey($_.Id) } | ForEach-Object {
  [pscustomobject]@{ Cpu = [math]::Round(($_.CPU - $a[$_.Id]) * 10 / [Environment]::ProcessorCount, 1); MB = [int]($_.WorkingSet64 / 1MB); Pid = $_.Id; Name = $_.ProcessName }
} | Sort-Object Cpu -Descending | Select-Object -First 12 | Format-Table -AutoSize | Out-String`;
// What the log holds about the moment before the first start: processor, available memory, running Kermach processes.
const NOW = `
$cpu = [int](Get-CimInstance Win32_Processor | Measure-Object LoadPercentage -Average).Average
$mem = (Get-CimInstance Win32_PerfFormattedData_PerfOS_Memory).AvailableMBytes
"$cpu $mem $(@(Get-Process | Where-Object { $_.ProcessName -like 'Kermach*' }).Count)"`;

const readRows = (file) =>
  fs
    .readFileSync(file, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l));

function run() {
  if (process.platform !== 'win32') fail('Windows only');
  if (process.versions.node.split('.')[0] !== '24') fail(`Node 24 is needed, this is ${process.version}`);
  const sitting = Number(opt('sitting', ''));
  if (opt('sitting', '') === '' || ![0, 1, 2].includes(sitting)) fail('--sitting is 0 (throwaway), 1 or 2');
  const baseline = path.resolve(opt('baseline', path.join(__dirname, 'perf-baseline.cjs')));
  if (!fs.existsSync(baseline)) fail(`no ${baseline}`);
  const apps = {};
  for (const s of SIDES) {
    apps[s] = path.resolve(opt(s, ''));
    if (!opt(s, '') || !fs.existsSync(path.join(apps[s], 'package.json'))) fail(`--${s}: no staged app`);
  }
  const from = Number(opt('from', '1'));
  const out = path.join(DIR, `s${sitting}`);
  fs.mkdirSync(out, { recursive: true });
  const blocks = order(sitting);
  // All names are looked at before the first wait: a sitting is not found half done in its middle.
  for (let i = from - 1; i < blocks.length; i++) {
    const file = path.join(out, `${blockName(i, blocks[i])}.jsonl`);
    if (fs.existsSync(file)) fail(`${file} exists: a block is never overwritten`);
  }
  console.log(`perf-gate: sitting ${sitting}, ${blocks.length} blocks, Node ${process.version}, ${baseline}`);
  console.log(`  ${ps('powercfg /getactivescheme')}`);
  for (let i = from - 1; i < blocks.length; i++) {
    const side = blocks[i];
    const name = blockName(i, side);
    const lines = ps(WAIT).split(/\r?\n/);
    const samples = lines.filter((l) => l.startsWith('S ')).map((l) => l.split(' ').slice(1).map(Number));
    fs.appendFileSync(path.join(out, 'samples.jsonl'), `${JSON.stringify({ block: name, samples })}\n`);
    const [, state, waited, mean10] = lines[lines.length - 1].split(' ');
    if (state !== 'quiet') {
      console.log(
        `  ${name}: not quiet after ${waited} s; the last samples (s, %, MB): ${JSON.stringify(samples.slice(-12))}`,
      );
      console.log(ps(LOADERS));
      process.exit(4);
    }
    const [cpu, avail, kermach] = ps(NOW).split(' ').map(Number);
    const quiet = {
      block: name,
      side,
      at: new Date().toISOString(),
      wait_s: Number(waited),
      mean_load: Number(mean10) / 10,
      cpu_at_start: cpu,
      avail_mb: avail,
      kermach_processes: kermach,
    };
    const file = path.join(out, `${name}.jsonl`);
    const r = spawnSync(
      process.execPath,
      [baseline, '--app', apps[side], '--rounds', String(ROUNDS), '--out', file, ...sideArgs(side)],
      {
        encoding: 'utf8',
        windowsHide: true,
        maxBuffer: 1 << 26,
      },
    );
    fs.writeFileSync(path.join(out, `${name}.log`), `${r.stdout}${r.stderr}`);
    const rows = fs.existsSync(file) ? readRows(file) : [];
    const line = { ...quiet, ended: new Date().toISOString(), exit: r.status, rows: rows.length };
    fs.appendFileSync(path.join(out, 'quiet.jsonl'), `${JSON.stringify(line)}\n`);
    console.log(`  ${JSON.stringify(line)}`);
    if (r.status !== 0 || rows.length !== ROUNDS * 3) fail(`block ${name} failed: see ${name}.log`, 1);
  }
  console.log(`sitting ${sitting} done`);
}

const median = (a) => {
  const s = [...a].sort((x, y) => x - y);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

// Every row of the report: [title, kind, key, whether it gates].
const KIND = { cold: 'cold', warm: 'warm', tabs: 'three tabs' };
const ROWS = [
  ...Object.keys(KIND).map((k) => [`first window ready, ${KIND[k]}, ms`, k, 'window_ms', true]),
  ['third tab attached, ms', 'tabs', 'three_tabs_ms', true],
  ...Object.keys(KIND).flatMap((k) => [
    [`app memory, ${KIND[k]}, working set, MB`, k, 'app_ws_mb', true],
    [`app memory, ${KIND[k]}, private, MB`, k, 'app_private_mb', true],
  ]),
  ...Object.keys(KIND).map((k) => [`connected to the daemon, ${KIND[k]}, ms`, k, 'connected_ms', false]),
  ...Object.keys(KIND).map((k) => [`first line of JavaScript, ${KIND[k]}, ms`, k, 'before_js_ms', false]),
];
const PAIRS = [
  ['main', 'v111'],
  ['v120', 'v111'],
  ['main', 'v120'],
];
// The gate (docs/answers-05-gate.md §2): main against the release users run, in percent, on every gate row, pooled.
const GATE_PAIR = 'main/v120';
const GATE_LIMIT = 3;
const PER_SIDE = 18;
const EPS = 1e-9;
// How long the window of the new build may stand empty, ms: a person saw such a window (docs/answers-05-s10.md §3.2).
const EMPTY_LIMIT = 100;
// The report of 1.1.1, the rule of the gate until 16.12.2026: 1.2.0 against 1.1.1 on the laptop (docs/migration-04-measure.md,
// «The quiet re-measure before v1.2.0»), in percent. The machine counted when none of its three rows was more than 3 points
// below, and the limit was +10 %.
const LAPTOP = { cold: 8.8, warm: 9.8, tabs: 8.7 };
const POINTS = 3;
const REPORT_LIMIT = 10;

const pct = (x) => `${x >= 0 ? '+' : '−'}${Math.abs(x).toFixed(1)} %`;
const num = (x) => String(Math.round(x * 10) / 10);

/** Every row of the report over the rows of the blocks: the values, the medians and the changes. Pure. */
function compared(rows) {
  const at = (side, kind, key) =>
    rows.filter((r) => r.side === side && r.kind === kind && Number.isFinite(r[key])).map((r) => r[key]);
  return ROWS.map(([title, kind, key, gate]) => {
    const v = Object.fromEntries(SIDES.map((s) => [s, at(s, kind, key)]));
    const m = Object.fromEntries(SIDES.map((s) => [s, v[s].length ? median(v[s]) : NaN]));
    const change = Object.fromEntries(PAIRS.map(([a, b]) => [`${a}/${b}`, (m[a] / m[b] - 1) * 100]));
    return { title, kind, key, gate, v, m, change };
  });
}

/** For each kind of start, how long the window of a side stood empty: from the window to its first paint, ms. Pure. */
const emptyTimes = (rows, side) =>
  Object.keys(KIND).map((kind) => {
    const v = rows
      .filter((r) => r.side === side && r.kind === kind && Number.isFinite(r.fp_ms) && Number.isFinite(r.window_ms))
      .map((r) => r.fp_ms - r.window_ms);
    return { title: KIND[kind], v, m: v.length ? median(v) : NaN };
  });

/** The verdict of the three builds on their pooled rows ({side, kind, ...}). Pure: it prints nothing. */
function buildsVerdict(rows) {
  const gate = compared(rows).filter((r) => r.gate);
  const enough = (r) =>
    r.v.main.length >= PER_SIDE && r.v.v120.length >= PER_SIDE && Number.isFinite(r.change[GATE_PAIR]);
  const short = gate.filter((r) => !enough(r));
  const over = gate.filter((r) => enough(r) && !(r.change[GATE_PAIR] <= GATE_LIMIT + EPS));
  const empty = emptyTimes(rows, 'main');
  const unpainted = empty.filter((g) => g.v.length < PER_SIDE);
  const long = empty.filter((g) => g.v.length >= PER_SIDE && !(g.m <= EMPTY_LIMIT + EPS));
  const passes = !short.length && !over.length && !unpainted.length && !long.length;
  const lines = ['## Verdict: main vs 1.2.0, pooled', ''];
  for (const r of gate)
    lines.push(
      `${short.includes(r) ? '??  ' : over.includes(r) ? 'OVER' : 'ok  '} ${r.title}: ${pct(r.change[GATE_PAIR])}`,
    );
  for (const g of empty)
    lines.push(
      `${unpainted.includes(g) ? '??  ' : long.includes(g) ? 'OVER' : 'ok  '} the window of main is empty, ${g.title}: ${g.v.length ? num(g.m) : '?'} ms, limit ${EMPTY_LIMIT}`,
    );
  lines.push('');
  if (passes) lines.push(`the gate PASSES: main is within +${GATE_LIMIT} % of 1.2.0 on every gate row`);
  else {
    const why = [];
    if (over.length)
      why.push(
        `main is OVER +${GATE_LIMIT} % of 1.2.0: ${over.map((r) => `${r.title} ${pct(r.change[GATE_PAIR])}`).join('; ')}`,
      );
    if (short.length)
      why.push(
        `NOT ENOUGH values (${PER_SIDE} a side): ${short.map((r) => `${r.title} ${r.v.v120.length}/${r.v.main.length}`).join('; ')}`,
      );
    if (long.length)
      why.push(
        `the window of main is EMPTY for over ${EMPTY_LIMIT} ms: ${long.map((g) => `${g.title} ${num(g.m)}`).join('; ')}`,
      );
    if (unpainted.length)
      why.push(
        `NOT ENOUGH first paints of main (${PER_SIDE}): ${unpainted.map((g) => `${g.title} ${g.v.length}`).join('; ')}`,
      );
    lines.push(`the gate does NOT pass: ${why.join('. ')}`);
  }
  return { text: lines.join('\n'), passes };
}

function table(rows) {
  const result = compared(rows);
  console.log(
    `| Row | Gates | ${SIDES.map((s) => NAMES[s]).join(' | ')} | ${PAIRS.map(([a, b]) => `${NAMES[a]} vs ${NAMES[b]}`).join(' | ')} |`,
  );
  console.log(`|---|---|${'---|'.repeat(SIDES.length + PAIRS.length)}`);
  for (const r of result) {
    const cells = SIDES.map((s) =>
      r.v[s].length ? `${num(r.m[s])} [${num(Math.min(...r.v[s]))}..${num(Math.max(...r.v[s]))}]` : 'none',
    );
    const changes = PAIRS.map(([a, b]) => pct(r.change[`${a}/${b}`]));
    console.log(`| ${r.title} | ${r.gate ? 'yes' : 'no'} | ${cells.join(' | ')} | ${changes.join(' | ')} |`);
  }
  const counts = result.flatMap((r) => SIDES.map((s) => r.v[s].length));
  console.log(`\nvalues a median: ${Math.min(...counts)}..${Math.max(...counts)}\n`);
  return result;
}

function sum() {
  const all = [];
  for (const sitting of [1, 2]) {
    const folder = path.join(DIR, `s${sitting}`);
    order(sitting).forEach((side, i) => {
      const file = path.join(folder, `${blockName(i, side)}.jsonl`);
      if (!fs.existsSync(file)) fail(`no ${file}: the verdict needs both whole sittings`);
      const rows = readRows(file);
      if (rows.length !== ROUNDS * 3) fail(`${file} has ${rows.length} rows, not ${ROUNDS * 3}`);
      for (const r of rows) all.push({ ...r, side, sitting, block: blockName(i, side) });
    });
  }
  const verdict = buildsVerdict(all);
  console.log(`${verdict.text}\n`);
  for (const r of all)
    if (r.errors || (r.kind === 'tabs' && r.tabs_attached !== 3))
      console.log(`look at sitting ${r.sitting} ${r.block} round ${r.round} ${r.kind}: ${JSON.stringify(r)}`);
  console.log('## Pooled\n');
  const pooled = table(all);
  // Only main is held to the limit: the older builds are printed beside it.
  console.log(`| From the window to its first paint | ${SIDES.map((s) => NAMES[s]).join(' | ')} |`);
  console.log(`|---|${'---|'.repeat(SIDES.length)}`);
  const empty = SIDES.map((s) => emptyTimes(all, s));
  Object.values(KIND).forEach((title, i) => {
    const cells = empty.map(({ [i]: g }) =>
      g.v.length ? `${num(g.m)} [${num(Math.min(...g.v))}..${num(Math.max(...g.v))}]` : 'none',
    );
    console.log(`| the window is empty, ${title}, ms | ${cells.join(' | ')} |`);
  });
  console.log('');
  for (const sitting of [1, 2]) {
    console.log(`## Sitting ${sitting}\n`);
    table(all.filter((r) => r.sitting === sitting));
  }
  console.log('## Report, not the gate: 1.1.1\n');
  const windows = pooled.filter((r) => r.key === 'window_ms');
  let counts = true;
  for (const r of windows) {
    const floor = LAPTOP[r.kind] - POINTS;
    const ok = r.change['v120/v111'] >= floor;
    counts = counts && ok;
    console.log(
      `1.2.0 vs 1.1.1, ${r.title}: ${pct(r.change['v120/v111'])} here, ${pct(LAPTOP[r.kind])} on the laptop, floor ${pct(floor)}: ${ok ? 'ok' : 'MORE LENIENT'}`,
    );
  }
  const gate = pooled.filter((r) => r.gate);
  const over = (pair) => gate.filter((r) => !(r.change[pair] <= REPORT_LIMIT));
  const list = (rows, pair) => rows.map((r) => `${r.title} ${pct(r.change[pair])}`).join('; ');
  const over120 = over('v120/v111');
  const overMain = over('main/v111');
  console.log(
    over120.length
      ? `1.2.0 itself is over +${REPORT_LIMIT} % here (${list(over120, 'v120/v111')})`
      : `1.2.0 itself is within +${REPORT_LIMIT} % on every gate row`,
  );
  console.log(
    overMain.length
      ? `main vs 1.1.1 is OVER +${REPORT_LIMIT} %: ${list(overMain, 'main/v111')}`
      : `main vs 1.1.1 is within +${REPORT_LIMIT} % on every gate row`,
  );
  console.log(
    counts
      ? 'against the laptop: this machine is not more lenient by more than 3 points'
      : 'against the laptop: this machine is MORE LENIENT by more than 3 points',
  );
  process.exitCode = verdict.passes ? 0 : 1;
}

if (MAIN) {
  if (MODE === 'run') run();
  else sum();
}
module.exports = { order, sideArgs };
