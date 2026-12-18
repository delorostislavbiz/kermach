// A fault injector for test/golden/scenarios/key-read.test.mts (issue #291): an entry started in place of the daemon.
// It holds the rename of the channel key over daemon.key for GOLDEN_KEY_HOLD_MS, synchronously, as a slow disk or a
// busy runner does. The pipe is taken already then, so a client that connects in that moment reads the key file while
// the daemon is replacing it. Then it loads the real daemon (GOLDEN_REAL_ENTRY) into the same process.
'use strict';
const fs = require('fs');
const path = require('path');

const hold = Number(process.env.GOLDEN_KEY_HOLD_MS || 600);
const rename = fs.renameSync;
fs.renameSync = function renameSync(from, to) {
  if (path.basename(String(to)) === 'daemon.key') Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, hold);
  return rename.call(this, from, to);
};

const real = String(process.env.GOLDEN_REAL_ENTRY);
// The Effect daemon finds its scripts by the path of the file it was started with.
process.argv[1] = real;
require(real);
