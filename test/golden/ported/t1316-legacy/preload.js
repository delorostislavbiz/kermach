// A faked user name for the daemon of probe t1316: the channels kermach-<name> and terminalus-<name> are its own, not the owner's.
// Loaded with -r before daemon.js; the name comes from argv after the --t1316-user flag, no variable is added to the program.
const os = require('os');
const i = process.argv.indexOf('--t1316-user');
const name = i > 0 ? process.argv[i + 1] : '';
if (!name) { console.error('preload: нет --t1316-user'); process.exit(3); }
const real = os.userInfo;
os.userInfo = (o) => ({ ...real.call(os, o), username: name });
// The "before the fix" run: a file with different text but with the path of the legacy daemon.js (test/fixtures/legacy-daemon), so that ./protocol and node_modules are found.
const j = process.argv.indexOf('--t1316-old');
if (j > 0) {
  const Module = require('module');
  const fs = require('fs');
  const path = require('path');
  const target = path.resolve(__dirname, '..', '..', '..', 'fixtures', 'legacy-daemon', 'daemon', 'daemon.js');
  const m = new Module(target, null);
  m.filename = target;
  m.paths = Module._nodeModulePaths(path.dirname(target));
  m._compile(fs.readFileSync(process.argv[j + 1], 'utf8'), target);
  // Otherwise node would go on to run the real daemon.js - we prevent that: the old one is already running.
  require.cache[target] = m;
}
