// A fault injector for test/golden/scenarios/rejection.test.mts (docs/answers-03-r27.md §2): an entry started in place
// of the daemon. When the file GOLDEN_REJECT_FILE appears it rejects a promise that nobody handles, once — what a
// bug in a `.then` of the daemon would do. Then it loads the real daemon (GOLDEN_REAL_ENTRY) into the same process.
// It is an entry and not NODE_OPTIONS=--require: the daemon hands its environment to the shells of its tabs.
'use strict';
const fs = require('fs');

const file = String(process.env.GOLDEN_REJECT_FILE);
const timer = setInterval(() => {
  if (!fs.existsSync(file)) return;
  clearInterval(timer);
  void Promise.reject(new Error('GOLDEN-INJECTED-REJECTION'));
}, 50);
timer.unref();

const real = String(process.env.GOLDEN_REAL_ENTRY);
// The Effect daemon finds its scripts by the path of the file it was started with.
process.argv[1] = real;
require(real);
