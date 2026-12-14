// Run by test/unit/main-build.test.mts in a node process of its own (a clean require cache):
//   node main-build-load.cjs <out dir, e.g. <repo>/dist/main>
// Loads leaf modules of main's build without Electron and prints one JSON line: one instance per module, every cached
// module of the repository is under the build, the lazy requires did not run. A guard refuses electron, the daemon's
// modules (protocol.js moves the old data folder at import) and hang-watch.
'use strict';
const path = require('path');
const Module = require('module');

const out = path.resolve(process.argv[2]);
const root = path.resolve(out, '..', '..');
const src = path.join(root, 'main');
const refused = [];
const load = Module._load;
Module._load = function (req, parent, isMain) {
  let f = req;
  if (req !== 'electron') {
    try {
      f = Module._resolveFilename(req, parent, isMain);
    } catch {
      // not resolvable: the module's own load reports it
    }
  }
  if (f === 'electron' || f.startsWith(path.join(root, 'daemon') + path.sep) || f.endsWith('hang-watch.js')) {
    refused.push(f);
    throw new Error(`guard: ${f} must not load`);
  }
  return load.apply(this, arguments);
};
// The modules of the repository in the cache, without this script itself.
const ours = () => Object.keys(require.cache).filter((k) => k.startsWith(root + path.sep) && k !== __filename);
const rel = (k) => path.relative(root, k).split(path.sep).join('/');

const amp = require(path.join(out, 'agent-limits', 'amp.js'));
const viaSibling = require(path.join(out, 'agent-limits', '..', 'find-program'));
const direct = require(path.join(out, 'find-program.js'));
for (const m of ['os-rules.js', 'dir-alive.js', 'proc-table.js', 'cmd-shim.js', 'i18n.js', 'paths.js']) {
  require(path.join(out, m));
}
const fpKeys = ours().filter((k) => k.endsWith('find-program.js'));
/**
 * The export keys of a source .js of main/. A sibling it requires may be TypeScript (S8): Node cannot require it
 * without an extension, so it resolves to its built twin in the output folder; only the keys of the source are read.
 * @param {string} file
 */
function sourceKeys(file) {
  const resolve = Module._resolveFilename;
  Module._resolveFilename = function (req, parent, ...rest) {
    try {
      return resolve.call(this, req, parent, ...rest);
    } catch (e) {
      const from = parent && parent.filename ? path.dirname(parent.filename) : '';
      const ts = from && req.startsWith('.') ? path.resolve(from, `${req}.ts`) : '';
      if (ts.startsWith(src + path.sep) && require('fs').existsSync(ts)) {
        return path.join(out, path.relative(src, ts).replace(/\.ts$/, '.js'));
      }
      throw e;
    }
  };
  try {
    return Object.keys(require(file));
  } finally {
    Module._resolveFilename = resolve;
  }
}
const result = {
  ampExports: Object.keys(amp),
  findProgramKeys: fpKeys.map(rel),
  sameInstance: viaSibling === direct && require.cache[fpKeys[0]]?.exports === direct,
  exportKeys: Object.keys(direct),
  cached: ours().map(rel),
  outsideBuild: ours()
    .filter((k) => !k.startsWith(out + path.sep))
    .map(rel),
  lazyRan: ours().some((k) => /[\\/](settings|plugins)\.js$/.test(k)),
  refused,
  sourceKeys: sourceKeys(path.join(src, 'find-program.js')),
};
process.stdout.write(`${JSON.stringify(result)}\n`);
