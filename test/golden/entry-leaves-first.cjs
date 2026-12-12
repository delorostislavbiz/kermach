// A daemon entry for the scenario of D-002 (test/golden/scenarios/restart-race.test.mts). The first GOLDEN_LEAVE_FIRST
// starts leave with code 0 and never listen — as a daemon does that found the pipe still taken by a daemon that has
// just been killed. Every later start is the real daemon (GOLDEN_REAL_ENTRY). The starts are counted in a file of the
// data folder of the test. The test copies this file into its data folder, so that the daemon is found by its
// command line when the test cleans up.
const fs = require('fs');
const path = require('path');

const file = path.join(String(process.env.KERMACH_DATA), 'entry-starts.txt');
fs.appendFileSync(file, `${Date.now()}\n`);
const starts = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).length;
if (starts <= Number(process.env.GOLDEN_LEAVE_FIRST || 0)) process.exit(0);
const real = String(process.env.GOLDEN_REAL_ENTRY);
// GOLDEN_HOLD_MS: every start waits until that long after the FIRST start, before the daemon code runs — the hold of run
// 49008248603, attempt 1, where three starts reached the pipe in the same 8 ms, 11.6 s after the first one.
const first = Number(fs.readFileSync(file, 'utf8').split('\n')[0]);
const hold = Math.max(0, first + Number(process.env.GOLDEN_HOLD_MS || 0) - Date.now());
setTimeout(() => {
  // The Effect daemon finds its scripts by the path of the file it was started with.
  process.argv[1] = real;
  require(real);
}, hold);
