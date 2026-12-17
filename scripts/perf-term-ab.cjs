// The A/B of the terminal measure (docs/migration-05-measure-desktop.md §10; Migration 05 S6, request 16a): the order of the
// blocks, the arguments, the quiet wait and the run of scripts/perf-term.cjs `--ab pages`. A measurement, not a check.
//
//   node scripts/perf-term.cjs --ab pages --dir <folder> --sitting <0|1|2> --app <app> [--rounds 3] [--kinds echo,pour1,pour3] [--from <block>]
//   node scripts/perf-term-sum.cjs --ab pages --dir <folder>
//
// The sides are one staged build: `legacy` is the old project page, `next` the new one. A block is one run of
// `perf-term.cjs --app <app> --ui <side> --rounds 3`, which makes one start of each kind a round. Sitting 1 is legacy, next,
// three times (A B A B A B); sitting 2 is the reverse; that is 18 starts a side and a kind, pooled. Sitting 0 is one block a side
// that is never counted. The method is the one of docs/answers-05-s2.md §3, and the quiet rule is that of scripts/perf-gate.cjs
// (the same numbers, copied: that script is not changed by this one). Nothing is stopped here: perf-term.cjs stops only the
// process trees it started, by pid.
//
// The new side is not made yet (request 16b: the window of the new page, the same size of the terminal): `run` refuses it
// before it creates a folder or waits for the machine.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const SIDES = ['legacy', 'next'];
const KINDS = ['echo', 'pour1', 'pour3'];
const BLOCKS = 3;
const ROUNDS = 3;
const QUIET = { everyS: 5, samples: 12, loadBelow: 15, availAbove: 9000, limitS: 900 };

/** The sides of a sitting in their order: A B A B A B, the reverse in sitting 2, one block a side in sitting 0. */
function order(sitting) {
  if (sitting === 0) return SIDES;
  const turn = sitting === 1 ? SIDES : [...SIDES].reverse();
  return Array.from({ length: BLOCKS }, () => turn).flat();
}
const blockName = (i, side) => `${String(i + 1).padStart(2, '0')}-${side}`;

/** The arguments of `--ab pages`; a wrong or a missing one throws with the name of the argument. */
function parseAb(args) {
  const get = (name) => {
    const i = args.indexOf(`--${name}`);
    return i < 0 ? undefined : args[i + 1];
  };
  if (get('ab') !== 'pages') throw new Error('--ab is pages: the two pages of one build');
  const dir = get('dir');
  if (!dir) throw new Error('--dir <folder> is needed');
  const sitting = get('sitting') === undefined ? NaN : Number(get('sitting'));
  if (![0, 1, 2].includes(sitting)) throw new Error('--sitting is 0 (throwaway), 1 or 2');
  const app = get('app');
  if (!app) throw new Error('--app <staged app folder> is needed');
  const rounds = get('rounds') === undefined ? ROUNDS : Number(get('rounds'));
  if (!Number.isInteger(rounds) || rounds < 1) throw new Error('--rounds is a whole number from 1');
  const kinds = String(get('kinds') === undefined ? KINDS.join(',') : get('kinds')).split(',');
  if (!kinds.length || kinds.some((k) => !KINDS.includes(k))) throw new Error(`--kinds are from ${KINDS.join(', ')}`);
  const from = get('from') === undefined ? 1 : Number(get('from'));
  if (!Number.isInteger(from) || from < 1) throw new Error('--from is the number of a block from 1');
  return { dir: path.resolve(dir), sitting, app: path.resolve(app), rounds, kinds, from };
}

/** The arguments of the block of one side for `perf-term.cjs`. The new side is refused until request 16b. */
function blockArgs(side, o) {
  if (side === 'next')
    throw new Error(
      'the new side of the terminal measure is not made yet (request 16b of S6): the window of the new page and the same size of the terminal',
    );
  return [
    '--app',
    o.app,
    '--ui',
    side,
    '--rounds',
    String(o.rounds),
    '--kinds',
    o.kinds.join(','),
    '--label',
    o.label,
    '--out',
    o.out,
  ];
}

const ps = (cmd) => {
  const r = spawnSync('powershell.exe', ['-NoProfile', '-Command', cmd], {
    encoding: 'utf8',
    windowsHide: true,
    maxBuffer: 1 << 26,
  });
  if (r.status !== 0) throw new Error(`PowerShell failed (${r.status}): ${r.stderr || r.error}`);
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

const fail = (m, code = 2) => {
  console.error(`perf-term: ${m}`);
  process.exit(code);
};

/**
 * The run of one sitting: every block after a quiet wait, in the order of the sitting. It does not return: it ends the process.
 * @param {string[]} args the whole command line @param {string} driver the path of scripts/perf-term.cjs
 */
function runAb(args, driver) {
  let a;
  try {
    a = parseAb(args);
    // All sides are looked at before the first folder is made or the first wait: a refused side is refused whole.
    for (const side of new Set(order(a.sitting))) blockArgs(side, { ...a, label: 'x', out: 'x' });
  } catch (e) {
    return fail(e.message);
  }
  if (process.platform !== 'win32') return fail('Windows only');
  if (!fs.existsSync(path.join(a.app, 'package.json'))) return fail('--app: no staged app');
  const out = path.join(a.dir, `s${a.sitting}`);
  const blocks = order(a.sitting);
  for (let i = a.from - 1; i < blocks.length; i++) {
    const file = path.join(out, `${blockName(i, blocks[i])}.jsonl`);
    if (fs.existsSync(file)) return fail(`${file} exists: a block is never overwritten`);
  }
  fs.mkdirSync(out, { recursive: true });
  console.log(`perf-term: sitting ${a.sitting}, ${blocks.length} blocks, Node ${process.version}`);
  console.log(`  ${ps('powercfg /getactivescheme')}`);
  for (let i = a.from - 1; i < blocks.length; i++) {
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
    const file = path.join(out, `${name}.jsonl`);
    const label = `${side}-s${a.sitting}-b${i + 1}`;
    const r = spawnSync(process.execPath, [driver, ...blockArgs(side, { ...a, label, out: file })], {
      encoding: 'utf8',
      windowsHide: true,
      maxBuffer: 1 << 26,
    });
    fs.writeFileSync(path.join(out, `${name}.log`), `${r.stdout}${r.stderr}`);
    const line = {
      block: name,
      side,
      at: new Date().toISOString(),
      wait_s: Number(waited),
      mean_load: Number(mean10) / 10,
      exit: r.status,
    };
    fs.appendFileSync(path.join(out, 'quiet.jsonl'), `${JSON.stringify(line)}\n`);
    console.log(`  ${JSON.stringify(line)}`);
    if (r.status !== 0) return fail(`block ${name} failed (exit ${r.status}): see ${name}.log`, 1);
  }
  console.log(`sitting ${a.sitting} done`);
  return process.exit(0);
}

module.exports = { SIDES, KINDS, BLOCKS, ROUNDS, QUIET, order, blockName, parseAb, blockArgs, runAb };
