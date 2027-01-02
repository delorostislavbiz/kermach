// @ts-check
// The "Git" plugin (t182), reading the repository state. It only looks: git status, writes nothing, holds no locks.
// One command: git --no-optional-locks status --porcelain=v1 -z -b -uall (the branch and files together; -uall lists the files of a new folder one by one, t1242). If the folder is not a git folder or there is no git, the result is { repo: false }.
// t2148: if -uall hit the time or output limit, retry with -unormal (a new folder as one line, folded); if that did not fit either, the result is unread with the branch. That is not "no git".
const { execTree } = require('../../dist/main/exec-worker');
const { isUntrusted } = require('../../dist/main/find-program');
const points = require('./points');

/** KERMACH_GIT_STATUS_MS is for probes and slow disks, like KERMACH_GIT_ADD_MS in main/worktree.ts. */
const TIMEOUT_MS = Number(process.env.KERMACH_GIT_STATUS_MS) > 0 ? Number(process.env.KERMACH_GIT_STATUS_MS) : 5000;
/** How many files go to the window; the rest are reported as a number. */
const MAX_FILES = 200;
const MAX_OUT = 8 * 1024 * 1024;
/** t2148: how long we remember that -uall does not fit the limit in this folder, so as not to spend 5 s on every poll. */
const BIG_MS = 10 * 60 * 1000;
/** A folder maps to when -uall did not fit. @type {Map<string, number>} */
const BIG = new Map();

/** Why git was stopped by our limit: time or output; '' means another error. @param {any} err @returns {'' | 'slow' | 'big'} */
const cut = (err) => (!err ? '' : err.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' ? 'big' : err.killed ? 'slow' : '');

/**
 * Parse the output of `status --porcelain=v1 -z -b`. A pure function, and a check runs it too.
 * @param {string} out
 * @param {string} [prefix] the project folder from the repository root ("sub/dir/", t1673): only its files, with paths relative to it
 * @returns {{ branch: string, detached: boolean, upstream: string, ahead: number, behind: number, files: { x: string, y: string, path: string }[], total: number }}
 */
function parse(out, prefix = '') {
  const recs = out.split('\0');
  if (recs.length && recs[recs.length - 1] === '') recs.pop();
  let branch = '';
  let detached = false;
  let upstream = '';
  let ahead = 0;
  let behind = 0;
  /** @type {{ x: string, y: string, path: string }[]} */
  const all = [];
  for (let i = 0; i < recs.length; i++) {
    const r = recs[i];
    if (i === 0 && r.startsWith('## ')) {
      const h = r.slice(3);
      let m;
      if ((m = /^No commits yet on (.+)$/.exec(h))) branch = m[1];
      else if (/^HEAD \(no branch\)/.test(h)) { detached = true; branch = 'HEAD'; }
      else {
        m = /^(.+?)(?:\.\.\.(\S+))?(?: \[(.+)\])?$/.exec(h);
        branch = m ? m[1] : h;
        upstream = (m && m[2]) || '';
        const a = m && m[3] && /ahead (\d+)/.exec(m[3]);
        const b = m && m[3] && /behind (\d+)/.exec(m[3]);
        ahead = a ? Number(a[1]) : 0;
        behind = b ? Number(b[1]) : 0;
      }
      continue;
    }
    if (r.length < 4) continue;
    const x = r[0];
    const y = r[1];
    const p = r.slice(3);
    // t2148: -unormal names a new folder as a whole; the project may lie inside it or be it, and then everything is new, with the line "./".
    if (prefix && x === '?' && p.endsWith('/') && prefix.startsWith(p)) all.push({ x, y, path: './' });
    else if (!prefix) all.push({ x, y, path: p });
    else if (p.startsWith(prefix) && p.length > prefix.length) all.push({ x, y, path: p.slice(prefix.length) });
    if (x === 'R' || x === 'C') i++; // the next record is the previous name
  }
  return { branch, detached, upstream, ahead, behind, files: all.slice(0, MAX_FILES), total: all.length };
}

/** A run in this same thread, used when no launch thread is passed (bare node, checks). @type {Run} */
const here = (file, args, opts) => new Promise((resolve) => {
  // execTree, not execFile (t1195, d36, d191): the timeout kills the git process tree, not only git itself.
  execTree(file, args, opts, (err, stdout, stderr) => resolve({ err, stdout: String(stdout || ''), stderr: String(stderr || '') }));
});

/** t2055 (d823): the rev-parse answer for a folder maps to { at, pre }; PRE_MS is how long we remember it. @type {Map<string, { at: number, pre: { err: any, stdout: string } }>} */
const PRE = new Map();
const PRE_MS = 60 * 1000;

/**
 * @typedef {(file: string, args: string[], opts: object) => Promise<{ err: any, stdout: string, stderr?: string }>} Run
 * @param {string} dir the project folder
 * @param {Run} [run] how to launch git; main.js gives the launch thread (main\exec-worker.js, t449), so windows do not freeze
 * @param {{ force?: boolean }} [o] force is "Refresh": try the full list even if it recently did not fit
 * @returns {Promise<{ repo: false, untrusted?: true } | ({ repo: true, folded?: boolean, unread?: 'slow' | 'big' | 'git', why?: string, inside?: string, outer?: string } & ReturnType<typeof parse>)>}
 *   folded means new folders as one line; unread means the state was not read (slow and big are a limit, git is an error with its text in why), there are no files, and the branch is present;
 *   untrusted means git was not started, since the person has not trusted the folder: that is not "no git"
 */
async function readStatus(dir, run = here, o = {}) {
  try {
    return await statusOf(dir, (f, a, x) => run(f, a, x).then(asked(a)), o);
  } catch (e) {
    if (isUntrusted(e)) return { repo: false, untrusted: true };
    throw e;
  }
}

/** The answer of a run; throws when git was not started in a folder that is not trusted, so that no reader takes it for an empty answer. @param {string[]} args */
const asked = (args) => (/** @type {{ err: any, stdout: string, stderr?: string }} */ r) => {
  if (isUntrusted(r.err)) throw points.failed(args[0], r);
  return r;
};

/** See readStatus. @param {string} dir @param {Run} run @param {{ force?: boolean }} o @returns {Promise<any>} */
async function statusOf(dir, run, o) {
  const k = require('path').resolve(dir).toLowerCase();
  const st = (/** @type {string} */ u) => run('git', ['--no-optional-locks', '-C', dir, 'status', '--porcelain=v1', '-z', '-b', u],
    { timeout: TIMEOUT_MS, windowsHide: true, maxBuffer: MAX_OUT, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' } });
  let folded = !o.force && Date.now() - (BIG.get(k) || 0) < BIG_MS;
  let got = await st(folded ? '-unormal' : '-uall');
  if (!folded) {
    if (cut(got.err)) { folded = true; if (BIG.size > 64) BIG.clear(); BIG.set(k, Date.now()); got = await st('-unormal'); } else BIG.delete(k);
  }
  const { err, stdout } = got;
  if (err) return readFail(dir, run, err, String(got.stderr || ''));
  const more = folded ? { folded } : {};
  // t1673 (d131): the project folder is inside a foreign repository. porcelain gives paths from the repository root and the files of the whole repository:
  // the panel showed foreign files, and a click on its own file opened "no changes" (a path from the root is not found under -C of the project folder).
  // We keep the files of our own folder, with paths relative to it. The branch is that of the repository the folder lies in, which is accurate.
  // t2055 (d823): the rev-parse answer for a folder does not change until the repository changes: we remember it for PRE_MS, and a second git on every poll (every 4 s) is not needed.
  const had = PRE.get(k);
  /** @type {{ err: any, stdout: string }} */
  let pre;
  if (had && Date.now() - had.at < PRE_MS) pre = had.pre;
  else {
    pre = await run('git', ['--no-optional-locks', '-C', dir, 'rev-parse', '--show-prefix', '--show-toplevel'],
      { timeout: TIMEOUT_MS, windowsHide: true, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' } });
    if (!pre.err) { if (PRE.size > 64) PRE.clear(); PRE.set(k, { at: Date.now(), pre }); }
  }
  // The output: the first line is the folder from the root ("sub/" or empty), the second is the repository root.
  const rows = pre.err ? [] : pre.stdout.split(/\r?\n/);
  const prefix = (rows[0] || '').trim();
  if (!prefix) return { repo: true, ...parse(stdout), ...more };
  // outer is the folder name of the outer repository: the window writes "folder inside repository <name>" next to the branch.
  const top = (rows[1] || '').trim().replace(/[\\/]+$/, '');
  return { repo: true, ...parse(stdout, prefix), ...more, inside: prefix.replace(/\/$/, ''), outer: top.slice(Math.max(top.lastIndexOf('/'), top.lastIndexOf('\\')) + 1) };
}

/**
 * t2148: status was not read. A time or output limit means the repository exists and we name the branch; for another error, "no git" is reported only when git itself said so.
 * @param {string} dir @param {Run} run @param {any} err @param {string} stderr
 * @returns {Promise<{ repo: false } | any>}
 */
async function readFail(dir, run, err, stderr) {
  // git not found or the thread stopped: as before.
  if (err.code === 'ENOENT' || err.code === 'STOPPED') return { repo: false };
  let unread = /** @type {'slow' | 'big' | 'git'} */ (cut(err) || 'git');
  const q = (/** @type {string[]} */ a) => git(dir, a, run, 64 * 1024, { LC_ALL: 'C' });
  const top = await q(['rev-parse', '--show-toplevel']);
  if (top.err && !cut(top.err)) {
    // The folder owner is foreign and the like: git exists but refused to read, so its words go to the page. "Not a repository" or a missing folder means no git.
    const said = String(top.stderr || '').trim();
    if (!said || /not a git repository|cannot change to|must be run in a work tree/i.test(said)) return { repo: false };
    unread = 'git';
    stderr = said;
  }
  let branch = '';
  let detached = false;
  const b = await q(['symbolic-ref', '-q', '--short', 'HEAD']);
  if (!b.err) branch = b.stdout.trim();
  else if (b.err.code === 1) { branch = 'HEAD'; detached = true; }
  const why = unread === 'git' ? { why: (stderr.trim() || String(err.message || err)).split(/\r?\n/)[0] } : {};
  return { repo: true, branch, detached, upstream: '', ahead: 0, behind: 0, files: [], total: 0, unread, ...why };
}

// File changes (t1166, the Russian-named git design .md, section (a)): the working folder against the last commit, in consecutive chunks.
// Binary is detected by `--numstat` (`-\t-`), CRLF/LF is not a change (`--ignore-cr-at-eol`), and a rename is `-M` over both paths.
/** Beyond this the file is "Large file", and the first SHOW_LINES lines of changes are shown. */
const BIG_BYTES = 1024 * 1024;
const BIG_LINES = 20000;
const SHOW_LINES = 2000;
/** The git empty tree: the comparison base in a repository without commits. */
const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';
const DIFF_BUF = 64 * 1024 * 1024;

/**
 * Parse `diff --numstat -z -M`. A rename is a record `a\td\t` followed by the old and new name. A pure function.
 * @param {string} out
 * @returns {{ path: string, oldPath: string, add: number, del: number, binary: boolean }[]}
 */
function parseNumstat(out) {
  const recs = out.split('\0');
  /** @type {{ path: string, oldPath: string, add: number, del: number, binary: boolean }[]} */
  const res = [];
  for (let i = 0; i < recs.length; i++) {
    const m = /^\n?(-|\d+)\t(-|\d+)\t(.*)$/s.exec(recs[i]);
    if (!m) continue;
    const binary = m[1] === '-';
    let path = m[3];
    let oldPath = '';
    if (path === '') { oldPath = recs[i + 1] || ''; path = recs[i + 2] || ''; i += 2; }
    res.push({ path, oldPath, add: binary ? 0 : Number(m[1]), del: binary ? 0 : Number(m[2]), binary });
  }
  return res;
}

/**
 * @typedef {{ t: '+' | '-' | ' ', old: number, new: number, text: string, noEol?: boolean }} DiffLine
 * @typedef {{ oldStart: number, oldLines: number, newStart: number, newLines: number, head: string, lines: DiffLine[] }} Hunk
 */
/**
 * Parse the `git diff` text of one file. A pure function. The chunks hold at most maxLines lines, and the rest are only counted (truncated).
 * The trailing \r is stripped from a line: with `--ignore-cr-at-eol` it stays in unchanged lines.
 * @param {string} out
 * @param {{ maxLines?: number }} [opts]
 */
function parseDiff(out, { maxLines = Infinity } = {}) {
  const res = { isNew: false, deleted: false, renamed: false, binary: false, add: 0, del: 0, lines: 0, truncated: false,
    renameFrom: '', renameTo: '', /** @type {Hunk[]} */ hunks: [] };
  /** @type {Hunk | null} */
  let h = null;
  let o = 0;
  let n = 0;
  /** @type {DiffLine | null} */
  let last = null;
  const rows = out.split('\n');
  if (rows.length && rows[rows.length - 1] === '') rows.pop();
  for (const row of rows) {
    const hm = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@ ?(.*)$/.exec(row);
    if (hm) {
      o = Number(hm[1]);
      n = Number(hm[3]);
      h = { oldStart: o, oldLines: hm[2] === undefined ? 1 : Number(hm[2]), newStart: n, newLines: hm[4] === undefined ? 1 : Number(hm[4]),
        head: hm[5].replace(/\r$/, ''), lines: [] };
      if (res.lines < maxLines) res.hunks.push(h); else res.truncated = true;
      last = null;
      continue;
    }
    if (!h) {
      if (row.startsWith('new file mode')) res.isNew = true;
      else if (row.startsWith('deleted file mode')) res.deleted = true;
      else if (row.startsWith('rename from ')) { res.renamed = true; res.renameFrom = row.slice(12); }
      else if (row.startsWith('rename to ')) res.renameTo = row.slice(10);
      else if (row.startsWith('Binary files ') || row === 'GIT binary patch') res.binary = true;
      continue;
    }
    const c = row[0];
    if (c === '\\') { if (last) last.noEol = true; continue; }
    if (c !== '+' && c !== '-' && c !== ' ') continue;
    /** @type {DiffLine} */
    const l = { t: c, old: c === '+' ? 0 : o, new: c === '-' ? 0 : n, text: row.slice(1).replace(/\r$/, '') };
    if (c !== '+') o++;
    if (c !== '-') n++;
    if (c === '+') res.add++;
    if (c === '-') res.del++;
    if (res.lines < maxLines) { h.lines.push(l); last = l; } else { res.truncated = true; last = null; }
    res.lines++;
  }
  return res;
}

const gitEnv = () => ({ ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' });
/** @param {string} dir @param {string[]} args @param {Run} run @param {number} [buf] @param {Record<string, string>} [env] */
const git = (dir, args, run, buf = 8 * 1024 * 1024, env = {}) => run('git', ['--no-optional-locks', '-c', 'core.quotepath=false', '-C', dir, ...args],
  { timeout: TIMEOUT_MS, windowsHide: true, maxBuffer: buf, env: { ...gitEnv(), ...env } }).then(asked(args));
/** `diff --no-index` exits with code 1 when there are differences, and that is not an error. @param {any} err */
const failed = (err) => !!err && err.code !== 1;

/** The comparison base: HEAD, or the empty tree when there are no commits. @param {string} dir @param {Run} run */
async function baseOf(dir, run) {
  const { err } = await git(dir, ['rev-parse', '--verify', '-q', 'HEAD^{commit}'], run);
  // t2148: git did not make it in time, so there is no base: with the empty tree all files would come out as new.
  return cut(err) ? '' : err ? EMPTY_TREE : 'HEAD';
}

/**
 * "+N -M" of all changes of the working folder against the last commit (without untracked files: status gives those).
 * @param {string} dir @param {Run} [run]
 */
async function readNumstat(dir, run = here) {
  const base = await baseOf(dir, run);
  if (!base) return { repo: true, error: 'slow' };
  // --relative (t1673, d131): the project folder is inside a foreign repository, so only its files, with paths relative to it, as in readStatus.
  return withIndexCopy(dir, run, async (env) => {
    const { err, stdout } = await git(dir, ['diff', '--numstat', '-z', '-M', '--ignore-cr-at-eol', '--relative', base], run, undefined, env);
    if (cut(err)) return { repo: true, error: cut(err) };
    if (err) return { repo: false };
    return { repo: true, files: parseNumstat(stdout) };
  });
}

/**
 * t1180: a diff against HEAD updates file times in the index and rewrites .git/index even with --no-optional-locks.
 * We compute over a copy of the index in a temporary folder and do not touch the real one. This applies to both the poll (readNumstat) and a click on a file (diffFile, t1673 d373).
 * @template T @param {string} dir @param {Run} run @param {(env: Record<string, string>) => Promise<T>} fn
 * @returns {Promise<T>}
 */
async function withIndexCopy(dir, run, fn) {
  const path = require('path');
  const fs = require('fs');
  const os = require('os');
  const where = await git(dir, ['rev-parse', '--path-format=absolute', '--git-path', 'index'], run);
  const real = where.err ? '' : where.stdout.trim();
  let tmp = '';
  /** @type {Record<string, string>} */
  const env = {};
  if (real && fs.existsSync(real)) {
    try {
      tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-ns-'));
      fs.copyFileSync(real, path.join(tmp, 'index'));
      env.GIT_INDEX_FILE = path.join(tmp, 'index');
    } catch { /* the copy failed, so we compute over the real one, as before */ }
  }
  try {
    return await fn(env);
  } finally {
    if (tmp) try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* the temporary folder does not matter */ }
  }
}

/**
 * The changes of one file for the "Changes" tab. A new untracked file is compared against an empty one (`--no-index`).
 * @param {string} dir the project folder
 * @param {string} file the path from the repository root, with "/" separators
 * @param {{ oldPath?: string, all?: boolean, whole?: boolean }} [opts] oldPath is the previous name (R in status);
 *   all is "Show all" for a large file; whole is "Whole file" (all unchanged lines around)
 * @param {Run} [run]
 */
async function diffFile(dir, file, opts = {}, run = here) {
  // t1673 (d430): a "folder/" from status is a nested repository, and it has no per-file comparison. The window does not open such a row (window.js fileRow).
  if (/\/$/.test(file)) return { repo: true, path: file, error: 'folder' };
  const paths = opts.oldPath ? [opts.oldPath, file] : [file];
  const base = await baseOf(dir, run);
  if (!base) return { repo: true, path: file, error: 'slow' };
  const tracked = await git(dir, ['ls-files', '-z', '--', ...paths], run);
  if (cut(tracked.err)) return { repo: true, path: file, error: cut(tracked.err) };
  if (tracked.err) return { repo: false };
  const untracked = !tracked.stdout && !opts.oldPath;
  const diffArgs = ['-M', '--ignore-cr-at-eol', '--no-color', '--no-ext-diff', `-U${opts.whole ? 1000000 : 3}`];
  // --relative (t1673, d131): paths relative to the project folder when it is inside a foreign repository. Not needed with --no-index.
const tail = untracked ? ['--no-index', '--', '/dev/null', file] : ['--relative', base, '--', ...paths];
  // d373: a diff against HEAD rewrites .git/index, so use a copy of the index, as the poll does.
  return withIndexCopy(dir, run, (env) => diffBody(dir, file, opts, run, { base, untracked, diffArgs, tail, env }));
}

/**
 * The second half of diffFile: the diff itself over the index copy.
 * @param {string} dir @param {string} file @param {{ oldPath?: string, all?: boolean, whole?: boolean }} opts @param {Run} run
 * @param {{ base: string, untracked: boolean, diffArgs: string[], tail: string[], env: Record<string, string> }} o
 */
async function diffBody(dir, file, opts, run, { base, untracked, diffArgs, tail, env }) {
  const path = require('path');
  const fs = require('fs');
  const num = await git(dir, ['diff', '--numstat', '-z', ...diffArgs, ...tail], run, DIFF_BUF, env);
  if (failed(num.err)) return { repo: true, path: file, error: cut(num.err) || num.err.message };
  const ns = parseNumstat(num.stdout)[0];
  let newSize = -1;
  try { newSize = (await fs.promises.stat(path.join(dir, file))).size; } catch {}
  // "./" is a path from the project folder, not from the repository root (t1673, d131)
  const old = untracked ? { err: true, stdout: '' } : await git(dir, ['cat-file', '-s', `${base}:./${opts.oldPath || file}`], run);
  const oldSize = old.err ? -1 : Number(old.stdout.trim());
  const common = { repo: true, path: file, oldPath: opts.oldPath || '', untracked, oldSize, newSize };
  if (!ns) return { ...common, binary: false, isNew: false, deleted: false, renamed: false, add: 0, del: 0, lines: 0, big: false, truncated: false, hunks: [] };
  if (ns.binary) {
    return { ...common, binary: true, isNew: untracked || oldSize < 0, deleted: newSize < 0, renamed: !!opts.oldPath,
      add: 0, del: 0, lines: 0, big: false, truncated: false, hunks: [] };
  }
  const big = Math.max(oldSize, newSize) > BIG_BYTES || ns.add + ns.del > BIG_LINES;
  const txt = await git(dir, ['diff', ...diffArgs, ...tail], run, DIFF_BUF, env);
  if (failed(txt.err)) return { ...common, error: cut(txt.err) || txt.err.message };
  const d = parseDiff(txt.stdout, { maxLines: big && !opts.all ? SHOW_LINES : Infinity });
  return { ...common, ...d, isNew: d.isNew || untracked, big };
}

// The latest commits (t1168, the Russian-named git design .md, section (d)): view only, with hash, text and time; a click shows the commit's files.
/**
 * Parse `log -z --format=%h%x1f%H%x1f%ct%x1f%s`. A pure function.
 * @param {string} out
 * @returns {{ short: string, hash: string, time: number, subject: string }[]}
 */
function parseLog(out) {
  return out.split('\0').map((r) => r.replace(/^\n/, '').split('\x1f')).filter((p) => p.length >= 4 && p[1])
    .map((p) => ({ short: p[0], hash: p[1], time: Number(p[2]) * 1000, subject: p.slice(3).join('\x1f') }));
}

/** If it did not fit the limit, the result is { error }, not "no commits" (t2148). @param {string} dir @param {number} [n] @param {Run} [run] */
async function readLog(dir, n = 10, run = here) {
  const { err, stdout } = await git(dir, ['log', `-${n}`, '-z', '--format=%h%x1f%H%x1f%ct%x1f%s'], run);
  if (cut(err)) return { error: cut(err) };
  return err ? [] : parseLog(stdout);
}

/**
 * The files of one commit: a letter and a path. The hash must be hexadecimal only, otherwise the result is empty (a string comes from the window).
 * @param {string} dir @param {string} hash @param {Run} [run]
 * @returns {Promise<{ x: string, path: string, oldPath: string }[] | { error: string }>}
 */
async function commitFiles(dir, hash, run = here) {
  if (!/^[0-9a-f]{4,64}$/i.test(String(hash))) return [];
  const { err, stdout } = await git(dir, ['show', '--no-color', '--format=', '--name-status', '-z', '-M', hash], run);
  if (cut(err)) return { error: cut(err) };
  if (err) return [];
  const recs = stdout.replace(/^\n+/, '').split('\0');
  /** @type {{ x: string, path: string, oldPath: string }[]} */
  const res = [];
  for (let i = 0; i < recs.length; i++) {
    const x = recs[i].replace(/^\n+/, '')[0];
    if (!x) continue;
    if (x === 'R' || x === 'C') { res.push({ x, oldPath: recs[i + 1] || '', path: recs[i + 2] || '' }); i += 2; }
    else { res.push({ x, oldPath: '', path: recs[i + 1] || '' }); i++; }
  }
  return res;
}

module.exports = { cut, parse, readStatus, MAX_FILES, parseNumstat, parseDiff, readNumstat, diffFile, BIG_BYTES, BIG_LINES, SHOW_LINES, parseLog, readLog, commitFiles };
