// The mutation runner (docs/answers-03-r23.md §4). It breaks the code in one place, runs the unit and domain tests,
// puts the code back, and says what the tests did:
//   red     — a test failed: the mutation is caught;
//   GREEN   — every test passed and as many tests ran as without the mutation: the mutation is not caught;
//   BROKEN  — fewer (or more) tests ran than without the mutation, or a test file did not load: the mutation is not
//             valid code (a syntax error, a wrong import). It is never counted as green.
//
//   node scripts/mutate.cjs <list.cjs> [find | <regexp of names>]
//
// The list is a module that exports rows `[file, name, was, becomes]`; `was` must be in the file exactly once.
// `find` only checks that. The ratchet of the life edges is switched off for the runs (a mutation must be caught by
// a test, not by it). `KERMACH_MUTATE_WORKERS` — the number of workers (default 6); `KERMACH_MUTATE_STOP` — a file
// whose presence stops the runner before the next run (the load flag of a machine). Exit code: 0 — every mutation
// is red, 1 — some are not, 2 — the list or the baseline is wrong.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.join(__dirname, '..');
const listFile = process.argv[2];
const mode = process.argv[3] || '';
if (!listFile) {
  console.error('usage: node scripts/mutate.cjs <list.cjs> [find | <regexp of names>]');
  process.exit(2);
}
const muts = require(path.resolve(listFile));
const stopFile = process.env.KERMACH_MUTATE_STOP || '';
const stopped = () => Boolean(stopFile) && fs.existsSync(stopFile);
const count = (text, part) => text.split(part).length - 1;

if (mode === 'find') {
  let bad = 0;
  for (const [rel, name, was] of muts) {
    const n = count(fs.readFileSync(path.join(root, rel), 'utf8'), was);
    if (n !== 1) {
      bad++;
      console.log(`${n} × ${name}`);
    }
  }
  console.log(`${muts.length} mutations, ${bad} not found exactly once`);
  process.exit(bad ? 2 : 0);
}

/** One run of the unit and domain tests: how many tests ran, how many failed, which files failed. */
function run() {
  const workers = process.env.KERMACH_MUTATE_WORKERS || '6';
  const r = spawnSync(
    process.execPath,
    ['node_modules/vite-plus/bin/vp', 'test', 'run', 'test/unit', 'test/domain', `--maxWorkers=${workers}`],
    {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 256 * 1024 * 1024,
      // The shared guard (docs/answers-03-r30.md §2): the suites get an environment that aims at no daemon.
      env: { ...require('../test/guard.cjs').scrub(process.env), KERMACH_NO_LIFE_EDGES: '1' },
    },
  );
  // eslint-disable-next-line no-control-regex
  const text = (r.stdout + r.stderr).replace(/\x1b\[[0-9;]*m/g, '');
  const tests = /^\s+Tests\s+(.*)$/m.exec(text);
  const files = /^\s+Test Files\s+(.*)$/m.exec(text);
  const sum = tests ? tests[1].trim() : 'no summary';
  const total = /\((\d+)\)/.exec(sum);
  const failed = /(\d+) failed/.exec(sum);
  return {
    sum,
    total: total ? Number(total[1]) : 0,
    failed: failed ? Number(failed[1]) : 0,
    filesFailed: /(\d+) failed/.test(files ? files[1] : ''),
    where: [...new Set([...text.matchAll(/^ FAIL {2}(test\/[\w/.-]+)/gm)].map((x) => x[1]))],
  };
}

/** What a run with a mutation means, against the run without it. Exported for the test of this rule. */
function verdict(base, r) {
  if (r.total !== base.total) return `BROKEN — ${r.total} tests ran instead of ${base.total} (${r.sum})`;
  if (r.failed) return `red (${r.failed}: ${r.where.join(', ')})`;
  if (r.filesFailed) return `BROKEN — a test file did not load (${r.sum})`;
  return `GREEN — not caught (${r.sum})`;
}
module.exports = { verdict };

if (require.main === module) {
  if (stopped()) {
    console.log(`stopped: ${stopFile} is there`);
    process.exit(2);
  }
  const base = run();
  if (base.failed || base.filesFailed || !base.total) {
    console.log(`the baseline is not green: ${base.sum}`);
    process.exit(2);
  }
  const only = mode ? new RegExp(mode) : null;
  const lines = [`baseline: ${base.sum}`];
  let notRed = 0;
  for (const [rel, name, was, becomes] of muts.filter((m) => !only || only.test(m[1]))) {
    const file = path.join(root, rel);
    const orig = fs.readFileSync(file, 'utf8');
    let line;
    if (stopped()) line = `${name}: NOT RUN — ${stopFile} is there`;
    else if (count(orig, was) !== 1) line = `${name}: NOT RUN — the place is in the file ${count(orig, was)} times`;
    else {
      try {
        fs.writeFileSync(
          file,
          orig.replace(was, () => becomes),
        );
        line = `${name}: ${verdict(base, run())}`;
      } finally {
        fs.writeFileSync(file, orig);
      }
    }
    if (!/: red /.test(line)) notRed++;
    lines.push(line);
    console.log(line);
  }
  console.log(`\n${lines.length - 1} mutations, ${notRed} not red; ${lines[0]}`);
  process.exit(notRed ? 1 : 0);
}
