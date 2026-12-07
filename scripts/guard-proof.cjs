// The shared guard against the real defect of 06.12.2026 (docs/answers-03-r30-2.md §3.3, report §30.5).
//
// That day a one-off script lost the two lines of test/golden/harness.ts that aim a scenario at its own data folder
// and pipe, and the scenarios stopped the daemon the developer worked in. This script makes the same loss on purpose
// and shows that a scenario now stops at the guard, before any daemon is started and before any pipe is opened.
//
// Only on a runner of GitHub Actions: there is no live daemon there. It edits a tracked file of its checkout — the
// one thing docs CONTRIBUTING.md forbids on a developer's machine — and puts it back.
//
//   1. control: one scenario file runs as it is and is green; a pipe kermach-golden-* is seen while it runs
//      (so the watch of step 2 can see a pipe);
//   2. the two lines are removed (exactly one of each must be found, else this script fails);
//   3. the same file runs again: red, every test, with «golden: not isolated, refusing to start (the environment of
//      the test process does not name its own folder and pipe)»; no pipe kermach-* was seen while it ran; no daemon
//      process was started;
//   4. harness.ts is put back, byte for byte.
'use strict';
const fs = require('fs');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

if (process.env.GITHUB_ACTIONS !== 'true') {
  console.error('guard-proof: only on a runner of GitHub Actions (it removes two lines of a tracked test file)');
  process.exit(2);
}

const ROOT = path.join(__dirname, '..');
const HARNESS = path.join(ROOT, 'test', 'golden', 'harness.ts');
const SCENARIO = 'test/golden/scenarios/basics.test.mts';
const LINES = ['process.env.KERMACH_DATA = DATA;', 'process.env.KERMACH_PIPE = PIPE;'];
const REFUSAL =
  'golden: not isolated, refusing to start (the environment of the test process does not name its own folder and pipe)';
const vp = path.join(ROOT, 'node_modules', 'vite-plus', 'bin', 'vp');

let bad = 0;
const ok = (cond, msg) => {
  console.log(`${cond ? 'ok  ' : 'FAIL'} ${msg}`);
  if (!cond) bad++;
  return !!cond;
};
const pipes = () => {
  try {
    return fs.readdirSync('\\\\.\\pipe\\').filter((n) => /^kermach-/i.test(n));
  } catch {
    return [];
  }
};
/** The daemons alive now: processes whose command line names a daemon file of this tree. */
const daemons = () => {
  const r = spawnSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-Command',
      "Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -match 'daemon[\\\\/]daemon\\.js|daemon-next\\.cjs' } | ForEach-Object { $_.ProcessId }",
    ],
    { encoding: 'utf8', windowsHide: true },
  );
  return String(r.stdout).split(/\s+/).filter(Boolean);
};
/** Runs the scenario file; while it runs, remembers every pipe kermach-* and every daemon process seen. */
function runScenario() {
  return new Promise((resolve) => {
    const seenPipes = new Set();
    const seenDaemons = new Set();
    let out = '';
    const child = spawn(process.execPath, [vp, 'test', 'run', SCENARIO, '--maxWorkers=1'], {
      cwd: ROOT,
      env: { ...process.env, GOLDEN_IMPL: 'legacy' },
      windowsHide: true,
    });
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (out += d));
    const watch = setInterval(() => {
      for (const p of pipes()) seenPipes.add(p);
    }, 50);
    const watchDaemons = setInterval(() => {
      for (const p of daemons()) seenDaemons.add(p);
    }, 1000);
    child.on('exit', (code) => {
      clearInterval(watch);
      clearInterval(watchDaemons);
      // eslint-disable-next-line no-control-regex -- the colours of the test runner
      resolve({ code, out: out.replace(/\x1b\[[0-9;]*m/g, ''), pipes: [...seenPipes], daemons: [...seenDaemons] });
    });
  });
}

async function main() {
  const original = fs.readFileSync(HARNESS, 'utf8');
  ok(pipes().length === 0 && daemons().length === 0, 'before: no pipe kermach-* and no daemon on the runner');

  // 1. Control.
  const control = await runScenario();
  ok(control.code === 0, `control: ${SCENARIO} as it is — exit ${control.code}`);
  ok(
    control.pipes.some((p) => /^kermach-golden-/i.test(p)),
    `control: the watch saw the pipe of the scenario — ${control.pipes.join(', ') || 'none'}`,
  );
  ok(control.daemons.length > 0, `control: the watch saw its daemon — ${control.daemons.length} process(es)`);

  // 2. The loss of 06.12.
  let broken = original;
  for (const line of LINES) {
    const n = original.split(line).length - 1;
    ok(n === 1, `harness.ts has the line «${line}» exactly once — ${n}`);
    // The checkout may have CRLF: the end of the line goes with the line.
    broken = broken.replace(new RegExp(`${line.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\r?\\n`), '');
  }
  if (bad) {
    console.log('guard-proof: FAILED before the proof; harness.ts is untouched');
    process.exit(1);
  }
  const gone = original.length - broken.length - LINES.join('').length;
  ok(
    (gone === 2 || gone === 4) && LINES.every((l) => !broken.includes(l)),
    'only the two lines and their line ends are removed',
  );
  try {
    fs.writeFileSync(HARNESS, broken);
    // 3. The same file, without the two lines.
    const proof = await runScenario();
    ok(proof.code !== 0, `without the two lines: the run is red — exit ${proof.code}`);
    const refusals = proof.out.split(REFUSAL).length - 1;
    ok(refusals > 0, `without the two lines: the refusal of the guard is in the output — ${refusals} time(s)`);
    const passed = /Tests\s+.*\b(\d+) passed/.exec(proof.out);
    const failed = /Tests\s+(\d+) failed/.exec(proof.out);
    ok(!!failed, `without the two lines: tests failed — ${failed ? failed[1] : 'no line'}`);
    console.log(`     the line of the runner: ${(/^\s*Tests .*$/m.exec(proof.out) || ['none'])[0].trim()}`);
    if (passed) console.log(`     passed there: ${passed[1]} (tests that start no daemon and connect to nothing)`);
    ok(
      proof.pipes.length === 0,
      `without the two lines: no pipe kermach-* was opened — ${proof.pipes.join(', ') || 'none'}`,
    );
    ok(proof.daemons.length === 0, `without the two lines: no daemon was started — ${proof.daemons.length}`);
    ok(
      !/may not (connect to|listen on) the real pipe/.test(proof.out),
      'the run stopped at assertIsolated, not later at the net refusal',
    );
  } finally {
    // 4. Back.
    fs.writeFileSync(HARNESS, original);
  }
  ok(fs.readFileSync(HARNESS, 'utf8') === original, 'harness.ts is put back, byte for byte');
  const diff = spawnSync('git', ['status', '--porcelain', '--', 'test/golden/harness.ts'], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  ok(String(diff.stdout).trim() === '', 'git sees no change of harness.ts');
  console.log(bad ? `guard-proof: FAILED (${bad})` : 'guard-proof: ok');
  process.exit(bad ? 1 : 0);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
