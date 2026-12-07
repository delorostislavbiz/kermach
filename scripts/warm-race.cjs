// A diagnosis, not a check (docs/answers-03-r28.md §4, report §29.3): is a warm line that comes after the window
// cleared its mark a race of the test or a warm the daemon decided after the mark was gone? Runs
// test/golden/scenarios/warm-race.test.mts some times and prints the count of each outcome.
//
//   node scripts/warm-race.cjs <label> <legacy|next> <file|-> <runs> [busy cores] [delays]
//   e.g.  node scripts/warm-race.cjs head next - 10 16
//         node scripts/warm-race.cjs race next - 2 0 race
//         node scripts/warm-race.cjs sweep legacy - 10 8 1700,1750,1800,1850,1900,1950,2000,2050,2100,2150
//
// file: another build of the next daemon inside the repository (as scripts/perf-abba.cjs takes it), `-` for the default.
// busy cores: that many processes of node that only spin, beside the runs; they are stopped by their numbers.
// delays: `race` — the mark is cleared right after the daemon has decided the second warm; numbers — that many ms more
// before the mark is cleared, one per run in turn (a starved machine gives the same stretch).
// KERMACH_PERF_STOP=<file>: when that file exists the run stops before the next measurement (a load flag).
// The rows go to <temp dir>/kermach-warm-race-<label>.jsonl (WARM_RACE_OUT names another file).
'use strict';
const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const [label, impl, file, runsArg, burnArg, delayArg] = process.argv.slice(2);
if (!label || (impl !== 'legacy' && impl !== 'next')) {
  console.error('usage: node scripts/warm-race.cjs <label> <legacy|next> <file|-> <runs> [busy cores] [delays]');
  process.exit(2);
}
const runs = Number(runsArg || 5);
const busy = Number(burnArg || 0);
const delays = (delayArg || '').split(',').filter(Boolean);
const out = process.env.WARM_RACE_OUT || path.join(os.tmpdir(), `kermach-warm-race-${label}.jsonl`);
const stopFile = process.env.KERMACH_PERF_STOP || '';

const burners = [];
for (let i = 0; i < busy; i++)
  burners.push(spawn(process.execPath, ['-e', 'for(;;){}'], { stdio: 'ignore', windowsHide: true }));
const stop = () => {
  for (const b of burners.splice(0)) {
    if (process.platform === 'win32') spawnSync('taskkill', ['/T', '/F', '/PID', String(b.pid)], { stdio: 'ignore' });
    else b.kill('SIGKILL');
  }
};
process.on('exit', stop);

// The shared guard (docs/answers-03-r30.md §2): the scenario gets an environment that aims at no daemon.
const env = {
  ...require('../test/guard.cjs').scrub(process.env),
  GOLDEN_IMPL: impl,
  GOLDEN_RUNTIME: 'node',
  WARM_RACE_OUT: out,
};
if (file && file !== '-') env.GOLDEN_DAEMON_FILE = file;
else delete env.GOLDEN_DAEMON_FILE;
for (let i = 0; i < runs; i++) {
  if (stopFile && fs.existsSync(stopFile)) {
    console.log(`the stop file is there: stopped after ${i} run(s)`);
    break;
  }
  if (delays.length) env.WARM_RACE_DELAY = delays[i % delays.length];
  else delete env.WARM_RACE_DELAY;
  const r = spawnSync(
    process.execPath,
    [
      path.join(ROOT, 'node_modules', 'vite-plus', 'bin', 'vp'),
      'test',
      'run',
      'test/golden/scenarios/warm-race.test.mts',
    ],
    { cwd: ROOT, env, encoding: 'utf8', windowsHide: true },
  );
  console.log(`run ${i + 1}: exit ${r.status}`);
}
stop();

const rows = fs.existsSync(out)
  ? fs
      .readFileSync(out, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l))
  : [];
const end = rows.filter((r) => r.stage === 'end');
const extra = end.filter((r) => r.extra > 0);
console.log(
  [
    `${label}: ${rows.length} row(s) in ${out}, ${end.length} complete`,
    `  an extra warm line after the count was read: ${extra.length}`,
    `  a warm decided after the daemon answered runs '': ${end.filter((r) => r.late > 0).length}`,
    `  one decision only (the mark was cleared before the second look): ${end.filter((r) => r.decided.length === 1).length}`,
    `  ms from the decision of the extra warm to the clearing of the mark: ${extra
      .map((r) => new Date(r.sent) - new Date(r.decided[r.decided.length - 1]))
      .join(' ')}`,
  ].join('\n'),
);
