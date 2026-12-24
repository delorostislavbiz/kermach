// A measurement, not a check: the main-start gate of three staged builds on one machine
// (docs/migration-05-measure-desktop.md). It drives scripts/perf-baseline.cjs in blocks, waits for a quiet machine
// before every block, and compares the medians.
//
//   node scripts/perf-gate.cjs run --dir <folder> --sitting <0|1|2> --v111 <app> --v120 <app> --main <app>
//                                  [--baseline <perf-baseline.cjs>] [--from <block>]
//   node scripts/perf-gate.cjs sum --dir <folder>
//
// A block is `perf-baseline.cjs --app <side> --rounds 3 --out <file>`: one warm-up start, then cold, warm, tabs × 3. Main's
// side also gets `--pages legacy`: main of channel next opens the new pages by default (S5, S8), whose cost is the
// pages A/B's (docs/answers-05-fcp.md §3). No side gets --show: the windows stay hidden, as measured since 16.12.
// Sitting 1 is v111, v120, main three times; sitting 2 is the reverse order three times: nine rows of a kind a side a
// sitting, 18 pooled. Sitting 0 is one throwaway block a side, never counted by `sum`. There is no third sitting.
// --baseline names the perf-baseline.cjs to run (default: the one beside this file); the Electron is the one its
// node_modules hold, the same for every side.
// The quiet rule, before every block: LoadPercentage of Win32_Processor is sampled every 5 s, and the block starts when
// the mean of the last 60 s is under 15 % and AvailableMBytes is over 9000. A wait of 15 minutes ends the run (exit 4)
// with the processes that load the machine; `--from <block>` goes on from that block.
// The verdict of `sum` is printed first: main against 1.2.0, within +3 % on every gate row, the two sittings pooled, 18 values
// a side (docs/answers-05-gate.md §2). Exit 0 when the gate passes, 1 when it does not. The tables follow, then the comparison
// with 1.1.1 and with the laptop: a report, it changes neither the verdict nor the exit code.
// Into <folder>/s<sitting>/: NN-<side>.jsonl (the rows), NN-<side>.log (the output of the block), quiet.jsonl (one line
// a block), samples.jsonl (every sample of the waits). An existing block file is never overwritten.
// Nothing is stopped here; perf-baseline.cjs stops only the process trees it started, by pid.
//
// The second mode (Migration 05 S5, docs/migration-05-measure-desktop.md §8): the two sides are one build, started with
// `perf-baseline.cjs --pages legacy` and `--pages next`.
//   node scripts/perf-gate.cjs run --ab pages --dir <folder> --sitting <0|1|2> --app <app> [--next-pages <v>] [--baseline <file>] [--from <block>]
//   node scripts/perf-gate.cjs sum --ab pages --dir <folder> [--next-pages <v>] [--leave-out three-tabs]
// Sitting 1 is legacy, next, three times (A B A B A B); sitting 2 is the reverse; 18 values a side pooled; the same quiet
// rule. The legacy side is `--pages legacy`; the next side is `--pages <v>`, where --next-pages <v> is `next` (both windows
// new, S8) or `projects:K,project:K` (K is legacy or next), default `projects:next,project:legacy`. The key of a
// first-window row is the page that window loads on that side (cold and warm open the projects window, tabs the project
// window): on both sides, legacy too, the later of window_ms and fcp_ms in each start (the window is shown at
// ready-to-show, and the person sees its content at the page's first contentful paint, docs/answers-05-s7.md §5); the
// table prints window_ms, data_ms and fcp_ms beside it. A row stops only when the new page is more than 50 % worse than the
// legacy one; a row over +10 % and up to +50 % is named with both numbers and stops nothing (docs/answers-05-s9.md §3).
// The gap of the new page, fp_ms − window_ms of each start (the time the window is empty: to the page's first paint), is
// printed for the kinds whose first window is new; its pooled median over 100 ms stops the flip (the owners, 24.12.2026, in
// place of answers-05-s9 §3.4), and fewer than 18 values are not a pass. The time to the texts, fcp_ms − window_ms, is
// printed beside it and stops nothing. Both sides get --show, so each
// window is shown at its ready-to-show and paints (a window never shown has none, docs/answers-05-fcp.md §2). A start
// without fcp_ms is an error of the run (answers-05-fcp §2.3): `NO fcp_ms` names it, and the A/B does not pass; a run of
// e21189c, whose windows were hidden, is such a run. Fewer than 18 values of a row is not a pass either. `sum` ends with 0
// when the A/B passes and with 1 when it does not. `run` writes the value to <folder>/s<sitting>/pages.json; `sum` refuses a
// run whose value is not the one it is given (code 2, as every refusal).
// --leave-out names rows that stay out of the verdict (three-tabs: the two rows of the three-tab start; or first-tabs,
// third-tab); the output names every row it did not count. Without the key every row counts; S5 does not use it.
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

const SIDES = ['v111', 'v120', 'main'];
const NAMES = { v111: '1.1.1', v120: '1.2.0', main: 'main' };
const PAGE_SIDES = ['legacy', 'next'];
const PAGE_WINDOWS = ['projects', 'project'];
const NEXT_PAGES_DEFAULT = 'projects:next,project:legacy';
// The window each kind of start opens first: cold and warm the projects window, tabs the project window.
const FIRST_WINDOW = { cold: 'projects', warm: 'projects', tabs: 'project' };
const ROUNDS = 3;
const BLOCKS = 3;
const QUIET = { everyS: 5, samples: 12, loadBelow: 15, availAbove: 9000, limitS: 900 };

/** The sides of a sitting in their order. */
function order(sitting) {
  if (sitting === 0) return SIDES;
  const turn = sitting === 1 ? SIDES : [...SIDES].reverse();
  return Array.from({ length: BLOCKS }, () => turn).flat();
}

/** The value of --next-pages as the window → page map: `next`, or `projects:K,project:K`. Anything else throws. */
function parseNextPages(value) {
  const bad = () => new Error(`--next-pages: "${value}" is not next or projects:legacy|next,project:legacy|next`);
  if (value === 'next') return { projects: 'next', project: 'next' };
  const out = {};
  for (const part of String(value).split(',')) {
    const [win, kind, ...rest] = part.split(':');
    if (rest.length || !PAGE_WINDOWS.includes(win) || !['legacy', 'next'].includes(kind) || win in out) throw bad();
    out[win] = kind;
  }
  if (!PAGE_WINDOWS.every((w) => w in out) || (out.projects === 'legacy' && out.project === 'legacy')) throw bad();
  return out;
}

/** The sides of a call: three builds (`--v111 --v120 --main`), or one build with two pages (`--app`, `--ab pages`). */
function parseSides(args) {
  const get = (name) => {
    const i = args.indexOf(`--${name}`);
    return i < 0 ? undefined : args[i + 1];
  };
  const builds = SIDES.some((s) => get(s) !== undefined);
  const pages = get('app') !== undefined || get('ab') === 'pages';
  if (builds && pages) throw new Error('either three builds (--v111 --v120 --main) or one build (--app), not both');
  if (pages) {
    const next = get('next-pages') === undefined ? NEXT_PAGES_DEFAULT : get('next-pages');
    parseNextPages(next);
    return { mode: 'pages', sides: PAGE_SIDES, pages: { legacy: 'legacy', next }, app: get('app') };
  }
  if (!builds && args[0] === 'run') throw new Error('name the builds: --app <app>, or --v111 --v120 --main');
  return { mode: 'builds', sides: SIDES };
}
/**
 * What perf-baseline.cjs gets on a side, besides --app, --rounds and --out (docs/answers-05-fcp.md §2.2, §3). The pages
 * A/B: the page of the side and --show on both sides, so each window is shown at its ready-to-show and paints. The three
 * builds: never --show, as measured since 16.12; main alone gets --pages legacy, since main of channel next opens the
 * new pages by default (S5, S8) and 1.1.1 and 1.2.0 know no --pages and show the legacy page anyway.
 */
function sideArgs(S, side) {
  if (S.mode === 'pages') return ['--pages', S.pages[side], '--show'];
  return side === 'main' ? ['--pages', 'legacy'] : [];
}

/** The blocks of a sitting in the pages mode: A B A B A B, the reverse in sitting 2; sitting 0 is one block a side. */
function pagesOrder(sitting) {
  if (sitting === 0) return PAGE_SIDES;
  const turn = sitting === 1 ? PAGE_SIDES : [...PAGE_SIDES].reverse();
  return Array.from({ length: BLOCKS }, () => turn).flat();
}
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
  let S;
  try {
    S = parseSides(argv);
  } catch (e) {
    fail(e.message);
  }
  const apps = {};
  if (S.mode === 'pages') {
    if (!S.app || !fs.existsSync(path.join(path.resolve(S.app), 'package.json'))) fail('--app: no staged app');
    for (const s of S.sides) apps[s] = path.resolve(S.app);
  } else
    for (const s of SIDES) {
      apps[s] = path.resolve(opt(s, ''));
      if (!opt(s, '') || !fs.existsSync(path.join(apps[s], 'package.json'))) fail(`--${s}: no staged app`);
    }
  const from = Number(opt('from', '1'));
  const out = path.join(DIR, `s${sitting}`);
  fs.mkdirSync(out, { recursive: true });
  if (S.mode === 'pages') {
    // The value of this run is kept beside its blocks; a sitting goes on only with the value it began with.
    const record = path.join(out, 'pages.json');
    if (fs.existsSync(record) && JSON.parse(fs.readFileSync(record, 'utf8')).next !== S.pages.next)
      fail(`${record} holds another --next-pages: a sitting is not run with two values`);
  }
  const blocks = S.mode === 'pages' ? pagesOrder(sitting) : order(sitting);
  // All names are looked at before the first wait: a sitting is not found half done in its middle.
  for (let i = from - 1; i < blocks.length; i++) {
    const file = path.join(out, `${blockName(i, blocks[i])}.jsonl`);
    if (fs.existsSync(file)) fail(`${file} exists: a block is never overwritten`);
  }
  if (S.mode === 'pages') fs.writeFileSync(path.join(out, 'pages.json'), JSON.stringify({ next: S.pages.next }));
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
      [baseline, '--app', apps[side], '--rounds', String(ROUNDS), '--out', file, ...sideArgs(S, side)],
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
// The report of 1.1.1, the rule of the gate until 16.12.2026: 1.2.0 against 1.1.1 on the laptop (docs/migration-04-measure.md,
// «The quiet re-measure before v1.2.0»), in percent. The machine counted when none of its three rows was more than 3 points
// below, and the limit was +10 %.
const LAPTOP = { cold: 8.8, warm: 9.8, tabs: 8.7 };
const POINTS = 3;
const REPORT_LIMIT = 10;
// The pages mode (docs/answers-05-s9.md §3): over STOP a row stops the flip, over NAMED it is only written down.
const PAGES_STOP = 50;
const PAGES_NAMED = 10;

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

/** The verdict of the three builds on their pooled rows ({side, kind, ...}). Pure: it prints nothing. */
function buildsVerdict(rows) {
  const gate = compared(rows).filter((r) => r.gate);
  const enough = (r) =>
    r.v.main.length >= PER_SIDE && r.v.v120.length >= PER_SIDE && Number.isFinite(r.change[GATE_PAIR]);
  const short = gate.filter((r) => !enough(r));
  const over = gate.filter((r) => enough(r) && !(r.change[GATE_PAIR] <= GATE_LIMIT + EPS));
  const passes = !short.length && !over.length;
  const lines = ['## Verdict: main vs 1.2.0, pooled', ''];
  for (const r of gate)
    lines.push(
      `${short.includes(r) ? '??  ' : over.includes(r) ? 'OVER' : 'ok  '} ${r.title}: ${pct(r.change[GATE_PAIR])}`,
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
  let S;
  let leaveOut;
  try {
    S = parseSides(argv);
    leaveOut = parseLeaveOut(opt('leave-out', ''));
  } catch (e) {
    fail(e.message);
  }
  if (S.mode === 'pages') return sumPages(leaveOut, S.pages.next);
  if (leaveOut.length) fail('--leave-out is for --ab pages');
  if (opt('next-pages', '')) fail('--next-pages is for --ab pages');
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

// ---- The pages mode: one build, `--pages legacy` against `--pages next`.

// Every row of the pages report: [id, title, kind, key of legacy, key of next]. A first window is LATER on both sides,
// whichever page it loads; the rest is the same key on both sides.
// LATER is not a field of a row: it is the later of window_ms and fcp_ms of each start. Main shows the window at
// ready-to-show, and its content is on the screen at the page's first contentful paint: a new page's body is hidden
// until data-ready, and the frame after it may come later still (answers-05-s7 §5, the trace of #251). A start without
// both values has no LATER.
const LATER = 'later of window_ms and fcp_ms';
const PAGE_ROWS = [
  ...Object.keys(KIND).map((k) => [`first-${k}`, `first window ready, ${KIND[k]}, ms`, k, LATER, LATER]),
  ['third-tab', 'third tab attached, ms', 'tabs', 'three_tabs_ms', 'three_tabs_ms'],
  ...Object.keys(KIND).flatMap((k) => [
    [`ws-${k}`, `app memory, ${KIND[k]}, working set, MB`, k, 'app_ws_mb', 'app_ws_mb'],
    [`private-${k}`, `app memory, ${KIND[k]}, private, MB`, k, 'app_private_mb', 'app_private_mb'],
  ]),
];
/** Whether the first window of a kind loads the new page on the next side. */
const firstIsNew = (kind, windows) => windows[FIRST_WINDOW[kind]] === 'next';
const LEAVE_OUT = { 'three-tabs': ['first-tabs', 'third-tab'] };
/** The gap of a start, the time its window is empty: fp_ms − window_ms, not a field of a row. */
const GAP = 'fp_ms - window_ms';
/** The time of a start until its window has texts: printed beside the gap, it stops nothing. */
const TEXTS = 'fcp_ms - window_ms';
/** The gap stops the stable flip when its pooled median is over this, in ms (the owners, 24.12.2026). */
const GAP_STOP = 100;

/** The value of --leave-out: row ids, or the name of a group of them. */
function parseLeaveOut(text) {
  const out = [];
  for (const name of String(text || '')
    .split(',')
    .filter(Boolean)) {
    const ids = LEAVE_OUT[name] || (PAGE_ROWS.some((r) => r[0] === name) ? [name] : null);
    if (!ids) throw new Error(`--leave-out: no row or group named "${name}"`);
    for (const id of ids) if (!out.includes(id)) out.push(id);
  }
  return out;
}

/** The verdict of the pages mode on pooled rows ({side, kind, ...}). Pure: it prints nothing. */
function pagesVerdict(rows, { leaveOut = [], next = 'next' } = {}) {
  const windows = parseNextPages(next);
  // A start without one of the two marks gives NaN, and `at` leaves it out.
  const both = (a, b, f) => (Number.isFinite(a) && Number.isFinite(b) ? f(a, b) : NaN);
  const value = (r, key) => {
    if (key === LATER) return both(r.window_ms, r.fcp_ms, Math.max);
    if (key === GAP) return both(r.fp_ms, r.window_ms, (paint, window) => paint - window);
    if (key === TEXTS) return both(r.fcp_ms, r.window_ms, (paint, window) => paint - window);
    return r[key];
  };
  const at = (side, kind, key) =>
    rows
      .filter((r) => r.side === side && r.kind === kind)
      .map((r) => value(r, key))
      .filter(Number.isFinite);
  const med = (v) => (v.length ? median(v) : NaN);
  const marks = (side, kind) => ({
    window: med(at(side, kind, 'window_ms')),
    data: med(at(side, kind, 'data_ms')),
    fcp: med(at(side, kind, 'fcp_ms')),
  });
  const result = PAGE_ROWS.map(([id, title, kind, lk, keyNext]) => {
    const a = at('legacy', kind, lk);
    const b = at('next', kind, keyNext);
    const change = (med(b) / med(a) - 1) * 100;
    // The marks beside LATER, each the median of its own values (answers-05-s2 §4, answers-05-s7 §5: all three printed).
    const parts = keyNext === LATER ? { marksLegacy: marks('legacy', kind), marksNext: marks('next', kind) } : {};
    const counted = !leaveOut.includes(id);
    const enough = a.length >= PER_SIDE && b.length >= PER_SIDE && Number.isFinite(change);
    return {
      id,
      title,
      kind,
      keyLegacy: lk,
      keyNext,
      counted,
      enough,
      nLegacy: a.length,
      nNext: b.length,
      mLegacy: med(a),
      mNext: med(b),
      change,
      over: !(change <= PAGES_STOP + EPS),
      named: change > PAGES_NAMED + EPS && change <= PAGES_STOP + EPS,
      ...parts,
    };
  });
  // The gap is the new page's only, per kind; a kind whose first-window row is left out leaves its gap out too.
  const gaps = Object.keys(KIND).map((kind) => {
    const v = at('next', kind, GAP);
    return {
      kind,
      applies: firstIsNew(kind, windows),
      counted: !leaveOut.includes(`first-${kind}`),
      n: v.length,
      m: med(v),
      texts: med(at('next', kind, TEXTS)),
    };
  });
  const lines = [];
  lines.push(`next side: --pages ${next}`, '');
  lines.push('| Row | Counts | legacy | next | next vs legacy |');
  lines.push('|---|---|---|---|---|');
  const three = (m) => (m ? `; window_ms ${num(m.window)}, data_ms ${num(m.data)}, fcp_ms ${num(m.fcp)}` : '');
  for (const r of result)
    lines.push(
      `| ${r.title} | ${r.counted ? 'yes' : 'NOT COUNTED'} | ${num(r.mLegacy)} (${r.nLegacy}, ${r.keyLegacy}${three(r.marksLegacy)}) | ${num(r.mNext)} (${r.nNext}, ${r.keyNext}${three(r.marksNext)}) | ${pct(r.change)} |`,
    );
  lines.push(
    '',
    '| Gap, fp_ms − window_ms, next page (the window is empty) | Counts | median ms (limit 100) | values | to its texts, fcp_ms − window_ms, median ms (no limit) |',
    '|---|---|---|---|---|',
  );
  for (const g of gaps)
    lines.push(
      g.applies
        ? `| ${KIND[g.kind]} | ${g.counted ? 'yes' : 'NOT COUNTED'} | ${num(g.m)} | ${g.n} | ${num(g.texts)} |`
        : `| ${KIND[g.kind]} | not applicable: the first window is the legacy page | - | - | - |`,
    );
  lines.push('', '## Verdict', '');
  const left = result.filter((r) => !r.counted);
  if (left.length)
    lines.push(`NOT COUNTED (left out by --leave-out, not in the verdict): ${left.map((r) => r.title).join('; ')}`);
  const counted = result.filter((r) => r.counted);
  const short = counted.filter((r) => !r.enough);
  const over = counted.filter((r) => r.enough && r.over);
  const missing = short.map((r) => `${r.title} ${r.nLegacy}/${r.nNext}`);
  // A start without fcp_ms is an error of the run, whatever its row (answers-05-fcp §2.3): the window was not shown, or
  // was hidden by the screen. Every such start is named, a left-out one too.
  const noFcp = rows.filter((r) => !Number.isFinite(r.fcp_ms));
  if (noFcp.length)
    lines.push(
      `NO fcp_ms (a start without it is an error, answers-05-fcp §2.3): ${noFcp.map((r) => `sitting ${r.sitting} ${r.block} round ${r.round} ${r.kind}`).join('; ')}`,
    );
  if (missing.length) lines.push(`NOT ENOUGH values (need ${PER_SIDE} a side): ${missing.join('; ')}`);
  const numbers = (rows) =>
    rows.map((r) => `${r.title} ${pct(r.change)} (legacy ${num(r.mLegacy)}, next ${num(r.mNext)})`).join('; ');
  lines.push(
    over.length
      ? `next vs legacy is OVER +${PAGES_STOP} %: ${numbers(over)}`
      : `next vs legacy is within +${PAGES_STOP} % on every counted row`,
  );
  const named = counted.filter((r) => r.enough && r.named);
  if (named.length)
    lines.push(
      `over +${PAGES_NAMED} % and up to +${PAGES_STOP} %, written down and not a stop (answers-05-s9 §3.3): ${numbers(named)}`,
    );
  const gapsCounted = gaps.filter((g) => g.applies && g.counted);
  const gapShort = gapsCounted.filter((g) => g.n < PER_SIDE);
  const gapOver = gapsCounted.filter((g) => g.n >= PER_SIDE && !(g.m <= GAP_STOP + EPS));
  if (gapShort.length)
    lines.push(`NOT ENOUGH gaps (need ${PER_SIDE}): ${gapShort.map((g) => `${KIND[g.kind]} ${g.n}`).join('; ')}`);
  if (gapsCounted.length)
    lines.push(
      gapOver.length
        ? `the gap is OVER ${GAP_STOP} ms: ${gapOver.map((g) => `${KIND[g.kind]} ${num(g.m)}`).join('; ')}`
        : `the gap is within ${GAP_STOP} ms on every counted kind`,
    );
  const passes = !noFcp.length && !missing.length && !over.length && !gapShort.length && !gapOver.length;
  lines.push(passes ? 'the A/B PASSES' : 'the A/B does NOT pass');
  return { text: lines.join('\n'), rows: result, gaps, passes };
}

function sumPages(leaveOut, next) {
  for (const sitting of [1, 2]) {
    const record = path.join(DIR, `s${sitting}`, 'pages.json');
    if (!fs.existsSync(record)) fail(`no ${record}: the pages of the run are not known, it is not summed`);
    const had = JSON.parse(fs.readFileSync(record, 'utf8')).next;
    if (had !== next)
      fail(`sitting ${sitting} was run with --pages ${had}, the sum is asked for ${next} (--next-pages)`);
  }
  const all = [];
  for (const sitting of [1, 2]) {
    const folder = path.join(DIR, `s${sitting}`);
    pagesOrder(sitting).forEach((side, i) => {
      const file = path.join(folder, `${blockName(i, side)}.jsonl`);
      if (!fs.existsSync(file)) fail(`no ${file}: the verdict needs both whole sittings`);
      const rows = readRows(file);
      if (rows.length !== ROUNDS * 3) fail(`${file} has ${rows.length} rows, not ${ROUNDS * 3}`);
      for (const r of rows) all.push({ ...r, side, sitting, block: blockName(i, side) });
    });
  }
  for (const r of all)
    if (r.errors || (r.kind === 'tabs' && r.tabs_attached !== 3))
      console.log(`look at sitting ${r.sitting} ${r.block} round ${r.round} ${r.kind}: ${JSON.stringify(r)}`);
  console.log('## Pooled\n');
  const verdict = pagesVerdict(all, { leaveOut, next });
  console.log(verdict.text);
  process.exitCode = verdict.passes ? 0 : 1;
}

if (MAIN) {
  if (MODE === 'run') run();
  else sum();
}
module.exports = { order, parseSides, parseNextPages, pagesOrder, pagesVerdict, parseLeaveOut, sideArgs };
