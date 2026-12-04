// Typecheck (plan 1.4). daemon/ must be clean; main/ and bin/ are a recorded baseline for now.
// tsc follows require() into other folders and reports their errors too, so results are counted by path:
// a project fails only on errors inside its own folder.
// Usage: node scripts/typecheck.cjs [--all]   (--all prints every error line)
'use strict';
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
const tsc = path.join(root, 'node_modules', 'typescript', 'bin', 'tsc');
const PROJECTS = [
  { dir: 'daemon', strict: true },
  { dir: 'daemon/next', strict: true },
  { dir: 'test/domain', strict: true },
  { dir: 'main', strict: false },
  { dir: 'bin', strict: false },
];
const all = process.argv.includes('--all');
let failed = false;
for (const p of PROJECTS) {
  const r = spawnSync(process.execPath, [tsc, '-p', path.join(p.dir, 'tsconfig.json'), '--pretty', 'false'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  const lines = (r.stdout || '').split(/\r?\n/).filter((l) => /error TS\d+/.test(l));
  const own = lines.filter((l) => l.replace(/\\/g, '/').startsWith(`${p.dir}/`));
  if (r.error || (r.status !== 0 && !lines.length)) {
    console.error(`${p.dir}: tsc did not run: ${r.error || (r.stderr || r.stdout || '').trim().slice(0, 300)}`);
    failed = true;
    continue;
  }
  console.log(
    `${p.dir}: ${own.length} error(s)${p.strict ? '' : ' (baseline, not enforced)'}; ${lines.length - own.length} in files pulled in from other folders`,
  );
  if (p.strict && own.length) {
    failed = true;
    for (const l of own) console.error(`  ${l}`);
  } else if (all) {
    for (const l of own) console.log(`  ${l}`);
  }
}
process.exit(failed ? 1 : 0);
