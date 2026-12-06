// A fault injector for test/golden/scenarios/start-fail.test.mts (docs/answers-03-r27.md §3): an entry started in
// place of the daemon, which makes the start of the daemon fail and then loads the real daemon (GOLDEN_REAL_ENTRY)
// into the same process.
//   GOLDEN_FAIL=throw   — an error nobody catches while the daemon starts: the receiver of hooks cannot be made;
//   GOLDEN_FAIL=module  — the module GOLDEN_FAIL_MODULE cannot be found.
'use strict';
const Module = require('module');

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
