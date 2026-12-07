// Stops the daemon of a smoke run by asking it on its pipe (env: KERMACH_DATA, KERMACH_PIPE of the run).
// Why: the daemon gets its data dir and pipe from the environment, so the cleanup of the runner cannot find it by the
// command line; a run that failed with a live tab would leave it (and its terminal) alive for good.
// Prints one line: `stopped`, `not running`, or `failed: <why>`.
'use strict';
const path = require('path');
const guard = require('../guard.cjs');
// A test stops only what it started (docs/answers-03-r30.md §2): the pipe is a test pipe the runner made and handed
// over. Checked before daemon/protocol.js reads the environment.
guard.assertIsolated({ pipe: process.env.KERMACH_PIPE, data: process.env.KERMACH_DATA }, 'stop-daemon');
guard.installNetGuard();
const PIPE = guard.adopt(String(process.env.KERMACH_PIPE));
const client = require(path.join(__dirname, '..', '..', 'daemon', 'client.js'));

const end = (line) => {
  console.log(line);
  process.exit(0);
};
setTimeout(() => end('failed: no answer in 15 s'), 15000).unref();
client
  .connect({ log: () => {} })
  .then(async (c) => {
    if (!c) return end('not running');
    guard.guardClient(c, PIPE);
    const left = (await c.request('list', {})).sessions.length;
    await c.request('shutdown', {}).catch(() => {});
    end(`stopped (terminals it still had: ${left})`);
  })
  .catch((e) => end(`failed: ${(e && e.message) || e}`));
