// The file a test starts as the app, and the folder of main's modules, for a tree (Migration 04 S4).
// A tree's own package.json says: `main` is main/main.js up to v1.1.1 (the tree the transcript baselines were recorded
// on) and dist/main/main.js from S4, the build of main/ (build/pack-main.mjs). For a built tree the build must be there
// and not older than main/, or the test would run old code: it fails with one line that says what to run.
'use strict';
const fs = require('fs');
const path = require('path');

/**
 * @param {string} root the app tree
 * @returns {{ entry: string, mainDir: string, built: boolean }}
 */
function appEntry(root) {
  // A copy of old code without its package.json (a ported check's `old` folder) runs main/main.js, as it always did.
  const file = path.join(root, 'package.json');
  const pkg = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  const entry = path.join(root, pkg.main || 'main/main.js');
  const built = path.relative(root, entry).split(path.sep)[0] === 'dist';
  if (built) {
    // The tree's own check: build/stale-build.cjs, plain JavaScript (main/paths.js held it up to Migration 04 part B).
    const own = path.join(root, 'build', 'stale-build.cjs');
    const check = require(fs.existsSync(own) ? own : path.join(root, 'main', 'paths.js'));
    // The renderer build (Migration 05 S4): a tree before it has no staleRenderer.
    const why = check.staleBuild(root) || (check.staleRenderer ? check.staleRenderer(root) : '');
    if (why) throw new Error(`${root}: ${why}`);
  }
  if (!fs.existsSync(entry)) throw new Error(`no ${path.relative(root, entry)} in ${root}`);
  return { entry, mainDir: path.dirname(entry), built };
}

module.exports = { appEntry };
