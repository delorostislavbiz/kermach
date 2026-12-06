// Builds a side for scripts/perf-abba.cjs (docs/answers-03-r26.md §6): the next daemon as it was at a commit, built
// with the dependencies installed now, into node_modules/.kermach-perf/<name>.cjs (outside git).
//
//   node scripts/perf-side.cjs <commit> <name>
//   node scripts/perf-abba.cjs a=next:node_modules/.kermach-perf/<name>.cjs b=legacy
//
// The commit is checked out into a worktree in the temp dir; the working tree of the repository is not touched, so
// it may be dirty. The worktree gets a link to the node_modules of the repository (a junction on Windows) and is
// packed there. The link is removed BEFORE the worktree is: a removal that followed it would empty the node_modules
// of the repository. When the link cannot be removed the script stops and names the folder.
// KERMACH_PERF_STOP=<file>: when that file exists nothing is built (a load flag).
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const [commit, name] = process.argv.slice(2);
if (!commit || !name || !/^[\w.-]+$/.test(name)) {
  console.error('usage: node scripts/perf-side.cjs <commit> <name>   (name: letters, digits, . _ -)');
  process.exit(2);
}
if (process.env.KERMACH_PERF_STOP && fs.existsSync(process.env.KERMACH_PERF_STOP)) {
  console.error(`perf-side: ${process.env.KERMACH_PERF_STOP} exists — nothing is built`);
  process.exit(3);
}
const run = (cmd, args, cwd) => {
  const r = spawnSync(cmd, args, { cwd, encoding: 'utf8', windowsHide: true });
  if (r.status !== 0)
    throw new Error(`${cmd} ${args.join(' ')}: ${(r.stderr || r.stdout || r.error || '').toString().trim()}`);
  return r.stdout.trim();
};

const sha = run('git', ['rev-parse', '--short', `${commit}^{commit}`], ROOT);
const outDir = path.join(ROOT, 'node_modules', '.kermach-perf');
const out = path.join(outDir, `${name}.cjs`);
const tree = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-perf-side-'));
const link = path.join(tree, 'node_modules');
let failed = null;
run('git', ['worktree', 'add', '--detach', '--force', tree, sha], ROOT);
try {
  fs.symlinkSync(path.join(ROOT, 'node_modules'), link, 'junction');
  // The bin of vp is a shell script and a .cmd; its entry is run by this Node, with no shell.
  const vp = path.join(ROOT, 'node_modules', 'vite-plus', 'bin', 'vp');
  run(process.execPath, [vp, 'pack'], tree);
  fs.mkdirSync(outDir, { recursive: true });
  fs.copyFileSync(path.join(tree, 'dist', 'daemon-next.cjs'), out);
} catch (e) {
  failed = e;
}
// The link first, and only the link: `unlinkSync` and `rmdirSync` do not follow a junction.
try {
  fs.rmdirSync(link);
} catch {
  try {
    fs.unlinkSync(link);
  } catch {
    // looked at below
  }
}
if (fs.existsSync(link)) {
  console.error(`perf-side: the link ${link} could not be removed; the worktree ${tree} is left as it is — remove the`);
  console.error('link by hand, then `git worktree remove --force` the folder. Nothing else was deleted.');
  process.exit(1);
}
run('git', ['worktree', 'remove', '--force', tree], ROOT);
if (failed) {
  console.error(`perf-side: ${failed.message}`);
  process.exit(1);
}
console.log(`perf-side: ${name} = ${sha}, ${fs.statSync(out).size} bytes → ${path.relative(ROOT, out)}`);
