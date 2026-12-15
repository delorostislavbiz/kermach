// Typecheck (plan 1.4; the ratchet of plan-migration-04 S0). A strict project must have 0 errors. A baseline project
// (none since Migration 04 converted main/) may not have more errors than its ceiling in scripts/typecheck-baseline.json:
// more fails; fewer is green and asks for the ceiling to be lowered (`--update` writes the new counts). A project whose
// ceiling reaches 0 is moved to strict by hand, so a folder at 0 stays at 0.
// tsc follows require() into other folders and reports their errors too, so results are counted by path:
// a project fails only on errors inside its own folder.
// Usage: node scripts/typecheck.cjs [--all] [--update]   (--all prints every error line)
'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
const tsc = path.join(root, 'node_modules', 'typescript', 'bin', 'tsc');
const BASELINE = path.join(__dirname, 'typecheck-baseline.json');
const ceilings = JSON.parse(fs.readFileSync(BASELINE, 'utf8'));
const PROJECTS = [
  { dir: 'daemon', strict: true },
  // The TypeScript of the shared helpers and the scripts other programs run (Migration 04 S9).
  { dir: 'daemon/src', strict: true },
  { dir: 'daemon/next', strict: true },
  { dir: 'test/domain', strict: true },
  // Main's TypeScript modules (Migration 04 S7): strict from the first file, with the Effect rules of daemon/next. Since
  // Migration 04 part B main/ has no JavaScript left, so it has no baseline project (docs/answers-04-s10.md §2 item 15).
  { dir: 'main', name: 'main (ts)', config: 'tsconfig.ts.json', strict: true, only: /\.ts\(/ },
  // The preload (Migration 04 S6, docs/main-design.md §1.7): a page script, so the DOM library, and no Effect rules (it
  // uses the contract for types only). Its members are typed from the contract (contract/bridge.ts).
  { dir: 'main', name: 'main (preload)', config: 'tsconfig.preload.json', strict: true, only: /^main\/preload\.ts\(/ },
  { dir: 'test/main-domain', strict: true },
  // The contract of the main-owned channels (Migration 04 S6, docs/main-design.md §1.7).
  { dir: 'contract', strict: true },
  // The CLI, bin/src/kermach.ts (Migration 04 S9): at 0, so strict.
  { dir: 'bin', strict: true },
  // The new pages (Migration 05 S4, docs/renderer-design.md §8.5): strict from the first file.
  { dir: 'renderer/next', strict: true },
];
const all = process.argv.includes('--all');
const update = process.argv.includes('--update');
let failed = false;
const counts = {};
// Plugins, bin/ and daemon/credits-tab.js require main's build in dist/main/ (Migration 04 S4), and tsc follows them:
// without the build the strict daemon project would count «Cannot find module» errors. One line says why instead.
{
  const stale = require(path.join(root, 'build', 'stale-build.cjs')).staleBuild(root);
  if (stale) {
    console.error(`typecheck: ${stale}`);
    process.exit(1);
  }
}
for (const p of PROJECTS) {
  const r = spawnSync(
    process.execPath,
    [tsc, '-p', path.join(p.dir, p.config || 'tsconfig.json'), '--pretty', 'false'],
    {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    },
  );
  const lines = (r.stdout || '').split(/\r?\n/).filter((l) => /error TS\d+/.test(l));
  const own = lines.filter((l) => l.replace(/\\/g, '/').startsWith(`${p.dir}/`) && (!p.only || p.only.test(l)));
  if (r.error || (r.status !== 0 && !lines.length)) {
    console.error(
      `${p.name || p.dir}: tsc did not run: ${r.error || (r.stderr || r.stdout || '').trim().slice(0, 300)}`,
    );
    failed = true;
    continue;
  }
  const pulled = `${lines.length - own.length} in files pulled in from other folders`;
  if (p.strict) {
    console.log(`${p.name || p.dir}: ${own.length} error(s); ${pulled}`);
    if (own.length) {
      failed = true;
      for (const l of own) console.error(`  ${l}`);
    }
    continue;
  }
  counts[p.dir] = own.length;
  const max = ceilings[p.dir];
  if (typeof max !== 'number') {
    console.error(`${p.dir}: no ceiling in ${path.basename(BASELINE)}`);
    failed = true;
    continue;
  }
  const note =
    own.length > max
      ? ` — MORE than the ceiling ${max}: the new errors must be fixed`
      : own.length < max
        ? ` — fewer than the ceiling ${max}: lower it (node scripts/typecheck.cjs --update)`
        : '';
  console.log(`${p.dir}: ${own.length} error(s) (baseline, ceiling ${max})${note}; ${pulled}`);
  if (own.length > max) failed = true;
  if (all || own.length > max) for (const l of own) console.log(`  ${l}`);
}
if (update && !failed) {
  const next = { ...ceilings };
  for (const [dir, n] of Object.entries(counts)) if (n < next[dir]) next[dir] = n;
  fs.writeFileSync(BASELINE, `${JSON.stringify(next, null, 2)}\n`);
  console.log(`ceilings written: ${JSON.stringify(next)}`);
}
process.exit(failed ? 1 : 0);
