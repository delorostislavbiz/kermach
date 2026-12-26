// The driver of test/unit/main-entry.test.mts, in its own process: it loads the built entry dist/main/main.js with a
// stand-in for electron and a require hook, and prints one JSON line of what it saw (docs/main-design.md §3.5).
//   node main-entry-driver.cjs <repo root> [flags of the app...]
// The branch modules (plugins/automations/run, main/tray) and the app (main/app) are stand-ins too: a branch is seen,
// never run.
'use strict';
const path = require('path');
const Module = require('module');
const fs = require('fs');

const root = process.argv[2];
process.argv.splice(2, 1);
const DIST = path.join(root, 'dist', 'main') + path.sep;
const readFileSync = fs.readFileSync;
const seen = { order: [], wrappedAtProtocol: null, branch: null, quit: null };
const stub = new Proxy(function () {}, {
  get: (_t, k) => (k === 'then' ? undefined : stub),
  apply: () => stub,
  construct: () => stub,
});
const electron = {
  app: new Proxy({}, { get: (_t, k) => (k === 'exit' ? (c) => (seen.quit = c) : stub) }),
  dialog: { showErrorBox: () => {} },
};
// ENTRY_HIDE: paths of the tree, comma between, that are "not there" for this start.
const hidden = (process.env.ENTRY_HIDE || '').split(',').filter(Boolean);
const existsSync = fs.existsSync;
if (hidden.length)
  fs.existsSync = (p) => !hidden.includes(path.relative(root, String(p)).split(path.sep).join('/')) && existsSync(p);
const load = Module._load;
Module._load = function (req, parent, ...rest) {
  if (req === 'electron') return electron;
  const file = (() => {
    try {
      return Module._resolveFilename(req, parent, ...rest);
    } catch {
      return req;
    }
  })();
  const rel = path.relative(root, file).split(path.sep).join('/');
  if (file.startsWith(DIST) || rel.startsWith('daemon/') || rel.startsWith('plugins/')) seen.order.push(rel);
  if (rel === 'daemon/protocol.js' && seen.wrappedAtProtocol === null)
    seen.wrappedAtProtocol = fs.readFileSync !== readFileSync;
  if (rel === 'plugins/automations/run.js')
    return { cli: () => (seen.branch = 'automation'), batchCli: () => (seen.branch = 'automation-batch') };
  if (rel === 'dist/main/tray.js') return { holder: () => (seen.branch = 'tray') };
  // Without a branch the entry requires the app: it is seen there, not started.
  if (rel === 'dist/main/app.js') return ((seen.branch = 'app'), {});
  return load.call(this, req, parent, ...rest);
};
require(path.join(DIST, 'main.js'));
seen.cached = Object.keys(require.cache)
  .filter((f) => f.startsWith(DIST))
  .map((f) => path.relative(DIST, f).split(path.sep).join('/'));
process.stdout.write(`${JSON.stringify(seen)}\n`);
