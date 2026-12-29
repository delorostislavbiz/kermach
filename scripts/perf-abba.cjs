// A measurement, not a check (plan 03 S9): two daemons, A and B, measured in the order A B B A, so that a drift of
// the machine during the run falls on both sides equally. Each run is test/golden/scenarios/perf.test.mts in its own
// process. A side is `label=impl[:file]`: impl is `legacy` or `next`, file is a build of the next daemon inside the
// repository (default dist/daemon-next.cjs).
//
//   node scripts/perf-abba.cjs [--runtime node|electron] [--rounds 1] [--out file.jsonl] a=next:path b=legacy
//
// A control is the same build on both sides: `x=next:path y=next:path`. A difference smaller than the spread of the
// control is no difference.
// KERMACH_PERF_STOP=<file>: when that file exists the run stops before the next measurement (a load flag).
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
// Before test/guard.cjs is loaded: everything of this run goes into one temporary folder, removed when this process ends.
require('../test/own-temp.cjs').ownTemp();
// The shared guard (docs/answers-03-r30.md §2): the scenario gets an environment that aims at no daemon; its own
// folder and pipe are set and checked by test/golden/harness.ts.
const guard = require('../test/guard.cjs');

const ROOT = path.resolve(__dirname, '..');
const argv = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i < 0 ? fallback : argv.splice(i, 2)[1];
};
const runtime = opt('runtime', 'electron');
const rounds = Number(opt('rounds', '1'));
const out = opt('out', '');
const sides = argv.map((a) => {
  const i = a.indexOf('=');
  const [impl, file = ''] = a.slice(i + 1).split(':');
  return { label: a.slice(0, i), impl, file, rows: [] };
});
if (
  sides.length !== 2 ||
  sides.some((s) => !s.label || !['legacy', 'next'].includes(s.impl)) ||
  sides.some((s) => s.file && !fs.existsSync(path.resolve(ROOT, s.file))) ||
  !(rounds >= 1)
) {
  console.error(
    'usage: node scripts/perf-abba.cjs [--runtime node|electron] [--rounds N] [--out f] a=impl[:file] b=impl[:file]',
  );
  process.exit(2);
}
const STOP = process.env.KERMACH_PERF_STOP || '';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-perf-abba-'));
const vp = path.join(ROOT, 'node_modules', 'vite-plus', 'bin', 'vp');

let n = 0;
function once(side) {
  const file = path.join(TMP, `${++n}.jsonl`);
  const env = {
    ...guard.scrub(process.env),
    GOLDEN_PERF: '1',
    GOLDEN_PERF_OUT: file,
    GOLDEN_IMPL: side.impl,
    GOLDEN_RUNTIME: runtime,
  };
  if (side.file) env.GOLDEN_DAEMON_FILE = side.file;
  else delete env.GOLDEN_DAEMON_FILE;
  const r = spawnSync(process.execPath, [vp, 'test', 'run', 'test/golden/scenarios/perf.test.mts', '--maxWorkers=1'], {
    cwd: ROOT,
    env,
    encoding: 'utf8',
    windowsHide: true,
  });
  let rows = [];
  try {
    rows = fs
      .readFileSync(file, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l));
  } catch {
    rows = [];
  }
  for (const row of rows) {
    row.side = side.label;
    row.run = n;
    side.rows.push(row);
    if (out) fs.appendFileSync(out, JSON.stringify(row) + '\n');
  }
  console.log(
    `  run ${n} ${side.label}: exit ${r.status}, ${rows.length} rows, free ${Math.round(os.freemem() / 1048576)} MB`,
  );
  return r.status === 0 && rows.length > 0;
}

const median = (a) => {
  const s = [...a].sort((x, y) => x - y);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};
const SKIP = new Set(['impl', 'runtime', 'name', 'side', 'run', 'freeMb', 'rounds', 'mb', 'pouring', 'tabs']);

(() => {
  const [a, b] = sides;
  console.log(
    `ABBA, runtime ${runtime}, ${rounds} round(s) of A B B A: A = ${a.label} (${a.impl} ${a.file}), B = ${b.label} (${b.impl} ${b.file})`,
  );
  let ok = true;
  let stopped = false;
  outer: for (let r = 0; r < rounds; r++) {
    for (const s of [a, b, b, a]) {
      if (STOP && fs.existsSync(STOP)) {
        stopped = true;
        console.log(`stopped before run ${n + 1}: ${STOP} exists`);
        break outer;
      }
      ok = once(s) && ok;
    }
  }
  const names = [...new Set(a.rows.map((x) => x.name))];
  for (const name of names) {
    const ra = a.rows.filter((x) => x.name === name);
    const rb = b.rows.filter((x) => x.name === name);
    for (const key of Object.keys(ra[0]).filter((k) => !SKIP.has(k) && typeof ra[0][k] === 'number')) {
      const va = ra.map((x) => x[key]);
      const vb = rb.map((x) => x[key]).filter((x) => typeof x === 'number');
      if (!vb.length) continue;
      const ma = Math.round(median(va) * 1000) / 1000;
      const mb = Math.round(median(vb) * 1000) / 1000;
      const pct = ma ? `${mb - ma >= 0 ? '+' : ''}${(((mb - ma) / ma) * 100).toFixed(1)} %` : 'n/a';
      console.log(`${name}.${key}: ${a.label} ${ma} [${va.join(' ')}]  ${b.label} ${mb} [${vb.join(' ')}]  ${pct}`);
    }
  }
  try {
    fs.rmSync(TMP, { recursive: true, force: true });
  } catch {
    // the folder is in TEMP
  }
  process.exit(stopped ? 3 : ok ? 0 : 1);
})();
