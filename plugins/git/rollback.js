// @ts-check
// The "Git" plugin, rollback to a restore point (t1170, the Russian-named git design .md, section (b), stage 6). The order from the spec:
// 1) a "Before rollback" snapshot (points.snapshot) makes undoing the rollback a single button; if the tree did not change since the previous point there is no snapshot,
//    and the last point is the current state;
// 2) the working files go through its own temporary index: read-tree <point>, checkout-index -a -f; then delete the files that are not in the point
//    but are in the last snapshot. Files outside history (.gitignore: .env, node_modules) get into no tree and are not touched.
// The real index .git\index, the branch and the commits do not change: we do not use `git checkout <point> -- .`, since it writes to the real index.
const { execFile } = require('child_process');
// git by its full path (t1280): Windows looks for a short name in the current folder first.
const { fullGit } = require('../../dist/main/find-program');
const fs = require('fs');
const os = require('os');
const path = require('path');
const points = require('./points');
/** The name of a point in the language of the program; without the main process it is English. */
const tr = (/** @type {string} */ k, /** @type {string} */ text) => { try { return require('../../dist/main/i18n').t(k, text); } catch { return text; } };

const TIMEOUT_MS = 60000;

/** @type {import('./points').Run} */
const here = (file, args, opts) => new Promise((resolve) => {
  execFile(...fullGit(file, args), { ...opts, encoding: 'utf8' }, (err, stdout, stderr) => resolve({ err, stdout: String(stdout || ''), stderr: String(stderr || '') }));
});

/** @param {string} dir @param {import('./points').Run} run @param {object} [env] */
function git(dir, run, env) {
  /** @param {string[]} args */
  return async (...args) => {
    const r = await run('git', ['--no-optional-locks', '-C', dir, ...args], {
      timeout: TIMEOUT_MS, windowsHide: true, maxBuffer: 32 * 1024 * 1024,
      env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0', ...env },
    });
    if (r.err) throw new Error(`git ${args[0]}: ${String(r.stderr || '').trim() || r.err.message || r.err}`);
    return r.stdout;
  };
}

/** A temporary index for the duration of f. @template T @param {string} dir @param {import('./points').Run} run @param {(idx: (...a: string[]) => Promise<string>) => Promise<T>} f */
async function withIndex(dir, run, f) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-rb-'));
  try { return await f(git(dir, run, { GIT_INDEX_FILE: path.join(tmp, 'idx') })); }
  finally { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* the temporary folder does not matter */ } }
}

/** The working folder tree right now, without a point. @param {string} dir @param {import('./points').Run} run */
const treeNow = (dir, run) => withIndex(dir, run, async (idx) => {
  await idx('read-tree', '--empty');
  await idx('add', '-A');
  return (await idx('write-tree')).trim();
});

/**
 * Parse diff-tree --name-status -z without -M: a rename is a deleted and a new file, and the new name is deleted too. A pure function.
 * @param {string} out @returns {{ path: string, how: 'back' | 'gone' | 'restore' }[]} back means it returns to the point's version,
 *   gone means it will be deleted (it appeared later), restore means it comes back (deleted after the point)
 */
function parseChanges(out) {
  /** @type {{ path: string, how: 'back' | 'gone' | 'restore' }[]} */
  const res = [];
  const f = out.split('\0');
  for (let i = 0; i + 1 < f.length; i += 2) {
    const s = f[i].trim();
    if (!s) continue;
    res.push({ path: f[i + 1], how: s === 'A' ? 'restore' : s === 'D' ? 'gone' : 'back' });
  }
  return res.sort((a, b) => a.path.localeCompare(b.path));
}

/** A point by number, only from our own list: an arbitrary commit from the window is not accepted. @param {string} dir @param {any} n @param {import('./points').Run} run */
async function pointOf(dir, n, run) {
  if (!Number.isInteger(n) || n <= 0) throw new Error('нет такой точки');
  const p = (await points.list(dir, run)).find((x) => x.n === n);
  if (!p) throw new Error('нет такой точки');
  return p;
}

/**
 * What will change on rollback: the files of the current state against the point.
 * @param {string} dir @param {number} n the point number @param {import('./points').Run} [run]
 */
async function plan(dir, n, run = here) {
  const p = await pointOf(dir, n, run);
  const now = await treeNow(dir, run);
  const out = now === p.tree ? '' : await git(dir, run)('diff-tree', '-r', '--name-status', '-z', '--no-renames', now, p.tree);
  return { point: p, files: parseChanges(out) };
}

/**
 * Roll the working folder back to point n.
 * @param {string} dir @param {number} n @param {{ run?: Run, label?: string }} [o] label is the label of the pre-rollback snapshot
 * @returns {Promise<{ before: { made: boolean, n?: number }, written: number, removed: string[], tree: string }>}
 * @typedef {import('./points').Run} Run
 */
async function restore(dir, n, o = {}) {
  const run = o.run || here;
  const p = await pointOf(dir, n, run);
  // The snapshot goes before our own queue: snapshot itself goes through the folder queue, and inside it would wait for itself.
  const before = await points.snapshot(dir, { label: o.label || tr('git.pointBefore', 'Before rollback'), agent: 'Kermach', run });
  // The last snapshot is taken from the list again: a snapshot on done (t1169) could have slipped in between calls, and it is the current state too.
  const last = (await points.list(dir, run))[0];
  const root = path.resolve(dir);
  let rootReal = root;
  try { rootReal = fs.realpathSync(root); } catch { /* no folder, so there is nothing to delete below */ }
  const gone = last && last.tree !== p.tree
    ? (await git(dir, run)('diff-tree', '-r', '--name-only', '-z', '--no-renames', '--diff-filter=A', p.tree, last.tree)).split('\0').filter(Boolean)
    : [];
  const written = await withIndex(dir, run, async (idx) => {
    await idx('read-tree', p.tree);
    await idx('checkout-index', '-a', '-f');
    return (await idx('ls-files', '-z')).split('\0').filter(Boolean).length;
  });
  /** @type {string[]} */
  const removed = [];
  for (const rel of gone) {
    const full = path.resolve(root, rel);
    if (!full.toLowerCase().startsWith(root.toLowerCase() + path.sep)) continue;
    // The file's folder is a link or junction outward: by string the path is inside the project, but rmSync would delete a file outside it.
    let parent = '';
    try { parent = fs.realpathSync(path.dirname(full)); } catch { continue; }
    if (!(parent.toLowerCase() + path.sep).startsWith(rootReal.toLowerCase() + path.sep)) continue;
    try { fs.rmSync(full, { force: true }); removed.push(rel); } catch { continue; }
    // Empty folders left after the deletion go too: they were not in the point.
    for (let d = path.dirname(full); d.toLowerCase() !== root.toLowerCase() && d.toLowerCase().startsWith(root.toLowerCase()); d = path.dirname(d)) {
      try { fs.rmdirSync(d); } catch { break; }
    }
  }
  return { before, written, removed, tree: p.tree };
}

module.exports = { plan, restore, treeNow, parseChanges };
