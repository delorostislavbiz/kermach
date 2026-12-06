// A fault injector for test/golden/scenarios/start-fail.test.mts (docs/answers-03-r27.md §3): an entry started in
// place of the daemon, which makes the start of the daemon fail and then loads the real daemon (GOLDEN_REAL_ENTRY)
// into the same process.
//   GOLDEN_FAIL=throw   — an error nobody catches while the daemon starts: the receiver of hooks cannot be made;
//   GOLDEN_FAIL=module  — the module GOLDEN_FAIL_MODULE cannot be found;
//   GOLDEN_FAIL=late    — an error nobody catches, thrown from a callback while the receiver of hooks is being put
//                         on its port (divergence D-011).
'use strict';
const Module = require('module');

if (process.env.GOLDEN_FAIL === 'late') {
  // The receiver of hooks is the only server put on a number of a port. A tick queued before the real `listen` runs
  // before its «listening», so the error comes while the daemon waits for the port. The next daemon has taken the
  // pipe by then and serves nothing yet; legacy has swapped its handler of the start already and has not taken the
  // pipe. The text of the error says which: the server that was put on a name (the pipe) is remembered, and the
  // error carries whether it listens.
  const net = require('net');
  const listen = Reflect.get(net.Server.prototype, 'listen');
  let once = false;
  let pipe = null;
  net.Server.prototype.listen = function (...a) {
    if (typeof a[0] === 'string') pipe = this;
    if (!once && typeof a[0] === 'number') {
      once = true;
      process.nextTick(() => {
        const state = pipe
          ? pipe.listening
            ? 'the pipe is taken'
            : 'the pipe is asked for'
          : 'the pipe is not asked for';
        throw new Error(`GOLDEN-START-FAIL-LATE (${state})`);
      });
    }
    return listen.apply(this, a);
  };
}

if (process.env.GOLDEN_FAIL === 'throw') {
  // The receiver of hooks cannot be made: both daemons make it while they start, after the journal is open and
  // before the pipe is taken. (An error thrown from a timer would not do: legacy swaps its handler of the start for
  // the one that only writes a line at the end of its file, before it listens.)
  const http = require('http');
  http.createServer = () => {
    throw new Error('GOLDEN-START-FAIL');
  };
}
if (process.env.GOLDEN_FAIL === 'module') {
  const name = String(process.env.GOLDEN_FAIL_MODULE);
  const resolve = Module._resolveFilename;
  Module._resolveFilename = function (request, ...rest) {
    if (request === name) {
      const e = new Error(`Cannot find module '${name}'`);
      e.code = 'MODULE_NOT_FOUND';
      throw e;
    }
    return resolve.call(this, request, ...rest);
  };
}

const real = String(process.env.GOLDEN_REAL_ENTRY);
// The Effect daemon finds its scripts by the path of the file it was started with.
process.argv[1] = real;
require(real);
