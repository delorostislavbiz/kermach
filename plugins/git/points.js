// @ts-check
// The "Git" plugin, restore points (t1167, the Russian-named git design .md, section (b)). A snapshot of the working folder through its own temporary index and its own ref
// refs/kermach/points/<number>: the branch, the real index .git\index and the working files do not change, and the points are not visible in git log or the branch list.
// A point is a commit without a parent: with -p <previous point> the whole chain would stay reachable, and pruning (update-ref -d, gc) would free nothing.
// The previous tree and the file count are written into the point text (Kermach-Prev, Kermach-Stat): the list is one for-each-ref, and "what changed" is a diff of two trees.
// Retention: the last 200 and all from the last 14 days (the user, 20.10, answer 4a).
const { execFile } = require('child_process');
// git by its full path (t1280): Windows looks for a short name in the current folder first. Only in a folder that the person has trusted.
const { fullGit, gitNear, isUntrusted } = require('../../dist/main/find-program');
const { gitFolder } = require('../../dist/main/exec-worker');
const worktree = require('../../dist/main/worktree');
const fs = require('fs');
const os = require('os');
const path = require('path');

const PREFIX = 'refs/kermach/points/';
const KEEP = 200;
const DAYS = 14;
const TIMEOUT_MS = 60000;

/** @typedef {(file: string, args: string[], opts: object) => Promise<{ err: any, stdout: string, stderr?: string }>} Run */

/** A run in this same thread, used when no launch thread is passed (bare node, checks). @type {Run} */
const here = async (file, args, opts) => {
  /** @type {[string, string[]]} */
  let full;
  try {
    const dir = gitFolder(args, /** @type {{ cwd?: string }} */ (opts).cwd);
    await gitNear(dir);
    full = fullGit(file, args, dir);
  } catch (err) {
    if (!isUntrusted(err)) throw err;
    return { err, stdout: '', stderr: '' };
  }
  return new Promise((resolve) => {
    execFile(...full, { ...opts, encoding: 'utf8' }, (err, stdout, stderr) => resolve({ err, stdout: String(stdout || ''), stderr: String(stderr || '') }));
  });
};

/**
 * Why git has given nothing, to be thrown. In a folder that is not trusted it was not started: that error keeps its code (isUntrusted) and has the words for the person.
 * @param {string} what the command @param {{ err: any, stderr?: string }} r
 */
function failed(what, r) {
  if (isUntrusted(r.err)) return Object.assign(new Error(worktree.inWords(r.err).message), { code: r.err.code, trust: r.err.trust });
  return new Error(`git ${what}: ${String(r.stderr || '').trim() || r.err.message || r.err}`);
}

/** Snapshots of one folder go in turn: two done events in a row must not take the same number. @type {Map<string, Promise<any>>} */
const queue = new Map();
/** @template T @param {string} dir @param {() => Promise<T>} f @returns {Promise<T>} */
function serial(dir, f) {
  const key = path.resolve(dir).toLowerCase();
  const p = (queue.get(key) || Promise.resolve()).then(f, f);
  const tail = p.catch(() => {});
  queue.set(key, tail);
  tail.then(() => { if (queue.get(key) === tail) queue.delete(key); });
  return p;
}

/** @param {string} dir @param {Run} run @param {object} [env] */
function git(dir, run, env) {
  /** @param {string[]} args */
  return async (...args) => {
    const r = await run('git', ['--no-optional-locks', '-C', dir, ...args], {
      timeout: TIMEOUT_MS, windowsHide: true, maxBuffer: 32 * 1024 * 1024,
      env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0', ...env },
    });
    if (r.err) throw failed(args[0], r);
    return r.stdout;
  };
}

/** @param {number} n */
const refOf = (n) => PREFIX + String(n).padStart(8, '0');

/**
 * Parse for-each-ref. A pure function.
 * @param {string} out lines of "ref\0commit\0tree\0time\0body\x01"
 * @returns {{ n: number, ref: string, commit: string, tree: string, prev: string, time: number, label: string, agent: string, card: string, files: number, add: number, del: number }[]} newest first
 */
function parseList(out) {
  const all = [];
  for (const rec of out.split('\x01')) {
    const f = rec.replace(/^\s+/, '').split('\0');
    if (f.length < 5 || !f[0].startsWith(PREFIX)) continue;
    const body = f.slice(4).join('\0');
    const stat = /^Kermach-Stat: (\d+) (\d+) (\d+)$/m.exec(body);
    const prev = /^Kermach-Prev: ([0-9a-f]+)$/m.exec(body);
    const agent = /^Kermach-Agent: (.+)$/m.exec(body);
    const card = /^Kermach-Card: (t\d+)$/m.exec(body);
    all.push({
      n: Number(f[0].slice(PREFIX.length)), ref: f[0], commit: f[1], tree: f[2], prev: prev ? prev[1] : '',
      time: Number(f[3]) * 1000, label: body.split('\n')[0], agent: agent ? agent[1] : '', card: card ? card[1] : '',
      files: stat ? Number(stat[1]) : 0, add: stat ? Number(stat[2]) : 0, del: stat ? Number(stat[3]) : 0,
    });
  }
  return all.sort((a, b) => b.n - a.n);
}

/** The folder's points, newest first. @param {string} dir @param {Run} [run] */
async function list(dir, run = here) {
  const out = await git(dir, run)('for-each-ref', '--format=%(refname)%00%(objectname)%00%(tree)%00%(committerdate:unix)%00%(contents)%01', PREFIX);
  return parseList(out);
}

/** @param {string} out the diff-tree --numstat output */
function sumNumstat(out) {
  let files = 0, add = 0, del = 0;
  for (const l of out.split('\n')) {
    const m = /^(-|\d+)\t(-|\d+)\t/.exec(l);
    if (!m) continue;
    files++;
    if (m[1] !== '-') add += Number(m[1]);
    if (m[2] !== '-') del += Number(m[2]);
  }
  return { files, add, del };
}

/**
 * A snapshot of the working folder. If the tree did not change since the previous point, there is no point.
 * @param {string} dir the repository folder
 * @param {{ label?: string, agent?: string, card?: string, run?: Run, now?: number }} [o] agent is who (Claude, Codex, Kermach), card is the Roadmap card;
 *   now is the point time (ms), for pruning checks
 * @returns {Promise<{ made: boolean, n?: number, commit?: string, tree: string, files?: number, add?: number, del?: number }>}
 */
function snapshot(dir, o = {}) {
  return serial(dir, async () => {
    const run = o.run || here;
    const now = o.now || Date.now();
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-pt-'));
    try {
      const idx = git(dir, run, { GIT_INDEX_FILE: path.join(tmp, 'idx') });
      const last = (await list(dir, run))[0];
      let prev = last ? last.tree : '';
      if (prev) await idx('read-tree', prev);
      else { await idx('read-tree', '--empty'); prev = (await idx('write-tree')).trim(); }
      await idx('add', '-A');
      const tree = (await idx('write-tree')).trim();
      if (last && tree === last.tree) return { made: false, tree };
      const s = sumNumstat(await idx('diff-tree', '-r', '--numstat', '-M', prev, tree));
      const when = `${Math.floor(now / 1000)} +0000`;
      const who = { GIT_AUTHOR_NAME: 'Kermach', GIT_AUTHOR_EMAIL: 'points@kermach.local', GIT_COMMITTER_NAME: 'Kermach',
        GIT_COMMITTER_EMAIL: 'points@kermach.local', GIT_AUTHOR_DATE: when, GIT_COMMITTER_DATE: when };
      // A line in the point text is a single one: a line break in the tab name would break the parsing.
      const one = (/** @type {string | undefined} */ v) => String(v || '').replace(/\s+/g, ' ').trim();
      const extra = (one(o.agent) ? `Kermach-Agent: ${one(o.agent)}\n` : '') + (/^t\d+$/.test(one(o.card)) ? `Kermach-Card: ${one(o.card)}\n` : '');
      const msg = `${one(o.label) || 'Точка'}\n\nKermach-Prev: ${prev}\nKermach-Stat: ${s.files} ${s.add} ${s.del}\n${extra}`;
      const commit = (await git(dir, run, who)('-c', 'commit.gpgsign=false', 'commit-tree', tree, '-m', msg)).trim();
      const n = (last ? last.n : 0) + 1;
      await idx('update-ref', refOf(n), commit, '');
      return { made: true, n, commit, tree, ...s };
    } finally {
      try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* the temporary folder does not matter */ }
    }
  });
}

/**
 * Which points to delete: everything that is not among the last KEEP and is older than DAYS days. A pure function.
 * @param {{ n: number, time: number }[]} pts newest first @param {number} now @param {{ keep?: number, days?: number }} [o]
 */
function toDrop(pts, now, o = {}) {
  const keep = o.keep || KEEP;
  const from = now - (o.days || DAYS) * 86400000;
  return pts.filter((p, i) => i >= keep && p.time < from);
}

/**
 * Pruning old points: update-ref -d, then gc --auto, so objects without references go away.
 * @param {string} dir @param {{ run?: Run, now?: number, keep?: number, days?: number }} [o]
 * @returns {Promise<{ dropped: number, left: number }>}
 */
function prune(dir, o = {}) {
  return serial(dir, async () => {
    const run = o.run || here;
    const g = git(dir, run);
    const pts = await list(dir, run);
    const drop = toDrop(pts, o.now || Date.now(), o);
    for (const p of drop) await g('update-ref', '-d', p.ref, p.commit);
    // autoDetach=false: otherwise gc goes to the background as a separate git.exe, which outlives the launch thread. The TIMEOUT_MS deadline applies to gc too: git tolerates a killed gc.
    if (drop.length) await g('-c', 'gc.autoDetach=false', 'gc', '--auto', '--quiet');
    return { dropped: drop.length, left: pts.length - drop.length };
  });
}

/**
 * The point's files against the previous one: "what changed in this point". The previous tree is text in the point, not a reference: for the oldest point
 * pruning (gc) may have removed it, and then the result is prevMissing and an empty list, not "all files are new".
 * @param {string} dir @param {{ tree: string, prev: string }} p @param {Run} [run]
 */
async function filesOf(dir, p, run = here) {
  const g = git(dir, run);
  try { await g('cat-file', '-e', `${p.prev}^{tree}`); } catch (e) { if (isUntrusted(e)) throw e; return { prevMissing: true, files: [] }; }
  const out = await g('diff-tree', '-r', '--numstat', '-z', '-M', p.prev, p.tree);
  /** @type {{ path: string, from: string, add: number, del: number, binary: boolean }[]} */
  const res = [];
  const recs = out.split('\0');
  for (let i = 0; i < recs.length; i++) {
    const m = /^(-|\d+)\t(-|\d+)\t(.*)$/.exec(recs[i]);
    if (!m) continue;
    let from = '', to = m[3];
    if (to === '') { from = recs[++i] || ''; to = recs[++i] || ''; }
    res.push({ path: to, from, add: m[1] === '-' ? 0 : Number(m[1]), del: m[2] === '-' ? 0 : Number(m[2]), binary: m[1] === '-' });
  }
  return { prevMissing: false, files: res };
}

module.exports = { here, git, failed, snapshot, list, prune, filesOf, parseList, toDrop, sumNumstat, PREFIX, KEEP, DAYS };
