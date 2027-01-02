// A slow system for test/golden/scenarios/stop-during-start.test.mts: an entry started in place of the daemon, which loads the
// real one (GOLDEN_REAL_ENTRY). The program of a tab runs, but the daemon learns the number of its process only when the file
// GOLDEN_NUMBER_FILE is there. Until then the number is 0, as node-pty gives it while the console is being connected.
'use strict';
const fs = require('fs');
const Module = require('module');

const load = Reflect.get(Module, '_load');
let pty = null;
Reflect.set(Module, '_load', function (name, ...rest) {
  const loaded = Reflect.apply(load, this, [name, ...rest]);
  if (name !== 'node-pty') return loaded;
  pty ??= {
    ...loaded,
    spawn(...a) {
      const terminal = loaded.spawn(...a);
      const real = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Object.getPrototypeOf(terminal)), 'pid');
      Object.defineProperty(terminal, 'pid', {
        get: () => (fs.existsSync(String(process.env.GOLDEN_NUMBER_FILE)) ? real?.get?.call(terminal) : 0),
      });
      return terminal;
    },
  };
  return pty;
});
const real = String(process.env.GOLDEN_REAL_ENTRY);
// The daemon finds its scripts by the path of the file it was started with.
process.argv[1] = real;
require(real);
