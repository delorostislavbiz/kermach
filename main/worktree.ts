// A project copy (git worktree, t916): next to the project, in a folder named <Project>-copies (the Russian suffix), with its own branch kermach/<name>.
// Only projects under git. Files outside git (.env and the like) are copied; node_modules is neither copied nor linked; deleting a copy is remove (t918).
// The agent command kermach copy (t1172, merge is t1173) has new, list, diff, merge, remove: src\bin\lib\kermach.js.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { realPath } from './adapters/node/real-path.ts';
// git by its full path (t1280): Windows looks for a short name in the project folder first.
import * as alive from './dir-alive.ts';
import { findProgram, gitExe, gitNear, isUntrusted } from './find-program.ts';
import { inListed, listed, marksOf, wholeMark } from './settings-marks.ts';
import { shownPath } from './shown-path.ts';

/** Texts: in the program they come from the window's i18n; kermach copy without Electron substitutes its own (useText), otherwise i18n would pull in settings.js and electron. */
let tr = (k: string, ru: string, v?: any): string => require('./i18n').t(k, ru, v);
export const useText = (f: (k: string, ru: string, v?: any) => string) => {
  tr = f;
};
/** The {name} substitution once more after tr (t1811): text from useText that did not substitute the variables is still complete. */
const fillIn = (s: string, v?: any) =>
  v ? String(s).replace(/\{(\w+)\}/g, (m, n) => (v[n] !== undefined ? String(v[n]) : m)) : s;
const i18n = { t: (k: string, ru: string, v?: any) => fillIn(tr(k, ru, v), v) };

const GIT_MS = 60000;
/**
 * The limit for git add and commit over the whole tree (t2085, d983): on a big project (in TERMINALUS, 70 thousand probe files) add -A
 * into a temporary index takes more than a minute, and a stop by GIT_MS made the merge refuse and merged only on the second call.
 * A larger limit, rather than adding only the copy's paths: the merge snapshot needs the person's whole working folder, since it shows his edits
 * in the same files (mergeCopy). KERMACH_GIT_ADD_MS is for probes and slow disks.
 */
const GIT_ADD_MS = Number(process.env.KERMACH_GIT_ADD_MS) > 0 ? Number(process.env.KERMACH_GIT_ADD_MS) : 10 * 60000;
/** A file outside git that is larger is not copied (caches, dumps); .env and keys are small. */
const MAX_COPY_BYTES = 5 * 1024 * 1024;
/** The most git may print, and the largest file that is compared with the settings files of the person. */
const MAX_GIT_BYTES = 64 * 1024 * 1024;
/** The total of files outside git per copy is no more than this (t1065). */
const MAX_TOTAL_BYTES = 20 * 1024 * 1024;
/**
 * If there are more untracked files (not in git and not in .gitignore), we do not take them into the copy's snapshot, only the edits of files under git (t1561).
 * The person's new files (n.txt) get into the copy; thousands of probe files (in TERMINALUS, 70 thousand) do not: the merge would carry them into the branch history.
 */
const UNTRACKED_MAX = 100;
/**
 * Which files outside git are copied: only settings and keys, by file name (t1065).
 * Everything else ignored (logs, archives, drafts, caches) is not copied: on a big project that is thousands of files and hundreds of MB.
 */
const SETTINGS = [
  /^\.env(\..+)?$/i,
  /^\.dev\.vars$/i,
  /^\.npmrc$/i,
  /^\.yarnrc(\.yml)?$/i,
  /^\.pypirc$/i,
  /^\.netrc$/i,
  /\.local$/i,
  /\.local\.[^.]+$/i,
  /^local\.(settings|properties)(\.json)?$/i,
  /^\.secrets?(\..+)?$/i,
  /^secrets?\.[^.]+$/i,
  /^credentials(\.[^.]+)?$/i,
  /\.(pem|key|ppk|p12|pfx|jks|keystore)$/i,
  // A private key of ssh. Not any ending: id_rsa.pub is the open key, id_rsa.ts a source.
  /^id_(rsa|dsa|ecdsa|ed25519)([_-][\w-]+)?(\.(bak|old))?$/i,
  /^\.envrc$/i,
  /^\.?htpasswd$/i,
];
/** The same for the names that samples have too (SAMPLE): prod.env, and the keys of a service as Google and Firebase name them. */
const SERVICE = [
  /.\.env$/i,
  /^(.+[-_.])?service[-_]?account([-_]?key)?([-_.].+)?\.json$/i,
  /^client_secrets?([-_.].+)?\.json$/i,
  /firebase-adminsdk.*\.json$/i,
];
/**
 * example.env, prod.sample.env, service-account.example.json, service-account.schema.json: ordinary files of a project.
 * The word is the last part before the ending: example-prod.env, schema-registry.env and sample-app-firebase-adminsdk-1.json hold passwords.
 */
const SAMPLE = [/(^|[-_.])(example|sample|template)\.(env|json)$/i, /(^|[-_.])schema\.json$/i];

const nameIn = (list: RegExp[], f: string) => list.some((re) => re.test(f.slice(f.lastIndexOf('/') + 1)));

/** A settings file by name. @param {string} f the path from the project root, with forward slashes */
const isSettings = (f: string) => nameIn(SETTINGS, f) || nameIn(SERVICE, f);

/** A settings file that may hold passwords: a sample (.env.example, .env.sample, .env.template, example.env) is not one. @param {string} f */
const isSecret = (f: string) =>
  (nameIn(SETTINGS, f) && !/\.(example|sample|template)$/i.test(f)) || (nameIn(SERVICE, f) && !nameIn(SAMPLE, f));

/** A settings file a copy gets. Not an ignored example.env: no program needs it, and the merge does not keep a sample out of the history. @param {string} f */
const isBrought = (f: string) => nameIn(SETTINGS, f) || isSecret(f);

/** @param {number} n bytes */
const mb = (n: number) => `${(n / 1024 / 1024).toFixed(1)} МБ`;

/**
 * The refusal of gitExe in the words for the person, in its message; any other error stays as it is.
 * @param {T} e @returns {T}
 */
function inWords<T>(e: T): T {
  if (!isUntrusted(e)) return e;
  const dir = shownPath(e.trust.project);
  e.message =
    e.trust.why === 'offline'
      ? i18n.t('worktree.err29', 'the server of the folder {dir} does not answer, so git was not started there', {
          dir,
        })
      : e.trust.why === 'list'
        ? i18n.t(
            'worktree.err30',
            'git was not started in {dir}: Kermach cannot read or write the list of trusted folders in its data folder. Check that the disk is not full and restart Kermach',
            { dir },
          )
        : e.trust.why === 'damaged'
          ? i18n.t(
              'run.trustDamaged',
              'nothing was started: the answer about the folder {dir} cannot be read. Try again, and if that does not help, open the folder in Kermach and answer the question about it',
              { dir },
            )
          : i18n.t(
              'worktree.err28',
              'git was not started: the folder {dir} is not trusted. Open it in Kermach and answer the question about it',
              { dir },
            );
  return e;
}

/** An error the person is told; untrusted: git was not started, the folder is not trusted (find-program.ts). */
type Refused = { error: string; untrusted?: true; busy?: undefined; leftover?: undefined };

/** An entry that answers { error }: the refusal of gitExe inside it is such an answer too. */
const told =
  <A extends unknown[], R>(f: (...a: A) => Promise<R>) =>
  async (...a: A): Promise<R | Refused> => {
    try {
      return await f(...a);
    } catch (e) {
      if (!isUntrusted(e)) throw e;
      return { error: inWords(e).message, untrusted: true };
    }
  };

/** Whether git may be started in the folder, before something that cannot be taken back; null: yes. @param {string} dir */
const refusal = told(async (dir: string): Promise<null> => {
  await gitNear(dir);
  gitExe(dir);
  return null;
});

/**
 * In a folder that is not trusted git is not started, and it throws (inWords): no code of git means that.
 * nogit: true means git did not start (ENOENT with a live cwd folder): Git is not installed or not found (t1669, d447).
 * timedOut: ms means git was stopped by the time limit (t2085); err is then only what was printed before the stop, with no reason in it.
 * @param {string[]} args @param {string} cwd @param {object} [env] @param {number} [ms] the limit, GIT_MS by default @param {string} [of] the folder whose settings git reads, when not cwd
 * @returns {Promise<{ code: number, out: string, err: string, nogit?: boolean, timedOut?: number }>}
 */
async function git(
  args: string[],
  cwd: string,
  env?: object,
  ms: number = GIT_MS,
  of: string = cwd,
): Promise<{ code: number; out: string; err: string; nogit?: boolean; timedOut?: number }> {
  await gitNear(of);
  let g: ReturnType<typeof gitExe>;
  try {
    g = gitExe(of);
  } catch (e) {
    throw inWords(e);
  }
  return new Promise((resolve) => {
    // The Processes adapter (main/processes.ts, Migration 04 S7): hidden window; the limit is execFile's timeout, which kills git itself.
    (require('./processes') as typeof import('./processes.ts')).processes().execFile(
      g.file,
      [...g.pre, ...args],
      {
        cwd,
        timeout: ms,
        windowsHide: true,
        maxBuffer: MAX_GIT_BYTES,
        encoding: 'utf8',
        env: env && { ...process.env, ...env },
      },
      (e: any, out: any, err: any) => {
        const code = e ? (typeof (e as any).code === 'number' ? (e as any).code : 1) : 0;
        const nogit = !!e && (e as any).code === 'ENOENT' && isDir(cwd);
        const timedOut = !!e && (e as any).killed === true && !!(e as any).signal;
        resolve({
          code,
          out: String(out || ''),
          err: String(err || (e && e.message) || ''),
          ...(nogit ? { nogit } : {}),
          ...(timedOut ? { timedOut: ms } : {}),
        });
      },
    );
  });
}

/** @param {string} d */
function isDir(d: string) {
  try {
    return fs.statSync(d).isDirectory();
  } catch {
    return false;
  }
}

/** The refusal text when git does not start (t1669, d447). */
const noGitText = () =>
  i18n.t(
    'worktree.err23',
    'git not found — Git is not installed or not in PATH. Install Git (git-scm.com) and reopen the terminal',
  );

/** Git is installed (t1669, d447). It is not started: this is asked in a folder that is not trusted too. */
const hasGit = () => findProgram('git') !== null;

/** A project under git: the folder has .git (a folder for the main project, a file for a copy). @param {string} dir */
function isGit(dir: string) {
  try {
    return fs.existsSync(path.join(dir, '.git'));
  } catch {
    return false;
  }
}

/** @param {number} n */
const two = (n: number) => String(n).padStart(2, '0');

/** A name for a folder and a branch: without the characters forbidden in a Windows folder name and in a git branch name. @param {string} s */
function slug(s: string) {
  return (
    s
      .replace(/[\\/:*?"<>|\s~^[\]@{}]+/g, '-')
      .replace(/\.\.+/g, '.')
      .replace(/^[-.]+|[-.]+$/g, '') || 'copy'
  );
}

/** The end of the name of the copies folder. */
const COPIES = '-копии';

/** How the message of the commit begins that has the person's unsaved edits (baseOf), and who writes it. */
const SNAPSHOT = 'Kermach: несохранённые правки проекта перед копией';
const SNAPSHOT_MAIL = 'copy@kermach.local';

/** The copies folder and a copy name that do not yet exist on disk; a custom name (kermach copy new name, t1172) is used as is, without a number. @param {string} dir @param {Date} now @param {string} [own] */
function target(dir: string, now: Date, own?: string) {
  const base = path.basename(dir) || 'project';
  const root = path.join(path.dirname(dir), `${base}${COPIES}`);
  if (own) return { root, name: slug(own), dir: path.join(root, slug(own)) };
  const stamp = `${two(now.getMonth() + 1)}${two(now.getDate())}-${two(now.getHours())}${two(now.getMinutes())}`;
  let name = `${slug(base)}-${stamp}`;
  for (let i = 2; fs.existsSync(path.join(root, name)); i++) name = `${slug(base)}-${stamp}-${i}`;
  return { root, name, dir: path.join(root, name) };
}

/**
 * Files outside git that are copied: only the ignored ones (.env and the like), without node_modules; those larger than MAX_COPY_BYTES are not taken.
 * Changed and new files under git are not included here: they get into the copy through the working folder snapshot (baseOf, t1172).
 * --directory collapses wholly ignored folders (dist, .venv) into one line with a slash, and we skip those.
 * @param {string} dir @returns {Promise<string[]>} paths from the project root, with forward slashes
 */
async function extras(dir: string): Promise<string[]> {
  const r = await git(['ls-files', '--others', '--ignored', '--exclude-standard', '--directory', '-z'], dir);
  if (r.code !== 0) return [];
  return r.out.split('\0').filter((f) => f && !f.endsWith('/') && !f.split('/').includes('node_modules'));
}

/** Files git sees as new (not under git, not in .gitignore); a nested git is one line with a slash. @param {string} dir @returns {Promise<string[]>} */
async function untrackedOf(dir: string): Promise<string[]> {
  const r = await git(['ls-files', '--others', '--exclude-standard', '-z'], dir);
  return r.code === 0 ? zList(r.out) : [];
}

/**
 * Nested git repos without a single commit (t1405): `git add -A` fails on them with "does not have a commit checked out" (probes leave such ones, d540).
 * We do not take them into the snapshot; the caller names the folders in the output. A nested git with a commit is added by git itself (as a link).
 * Git is not started in them: such a folder has settings of its own, and the person has said nothing about it.
 * @param {string} dir @param {string[]} untracked untrackedOf
 * @returns {string[]} paths from the project root, with forward slashes and without a trailing slash
 */
function emptyNested(dir: string, untracked: string[]): string[] {
  return untracked
    .filter((f) => f.endsWith('/'))
    .map((f) => f.slice(0, -1))
    .filter((rel) => isGit(path.join(dir, rel)) && !hasCommit(path.join(dir, rel)));
}

/** Whether the branch of the repository has a commit, by the files of git. One kept in another way counts as without. @param {string} dir */
function hasCommit(dir: string): boolean {
  const home = gitDirOf(dir);
  if (!home) return false;
  const head = gitNote(path.join(home, 'HEAD'));
  if (/^[0-9a-f]{40,64}$/.test(head)) return true;
  const ref = /^ref:\s*(refs\/.+)$/.exec(head)?.[1];
  if (!ref || ref.split('/').includes('..')) return false;
  const common = path.resolve(home, gitNote(path.join(home, 'commondir')) || '.');
  return (
    /^[0-9a-f]{40,64}$/.test(gitNote(path.join(common, ref))) ||
    gitNote(path.join(common, 'packed-refs'))
      .split(/\r?\n/)
      .some((l) => /^[0-9a-f]{40,64} /.test(l) && l.slice(l.indexOf(' ') + 1) === ref)
  );
}

/**
 * The reason line from git's error output (t2016): the first error: or fatal: line, otherwise the last non-empty line that is not warning:.
 * The last line is sometimes a CRLF warning about a foreign file, while the reason for the refusal stands higher (d958, t2016);
 * warnings do not count as a reason (t2085): if the output holds only them, the result is "git exited with code N".
 * @param {string} err @param {number} [code] @returns {string}
 */
function errLine(err: string, code?: number): string {
  const lines = String(err || '')
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  const own = lines.filter((s) => !/^warning: /i.test(s));
  return (
    lines.find((s) => /^(error|fatal): /.test(s)) ||
    own[own.length - 1] ||
    i18n.t('worktree.err24', 'git exited with code {code}', { code: code === undefined ? 1 : code })
  );
}

/**
 * The reason for a git refusal, for text (t2085): if stopped by the limit, "did not finish in N s", otherwise the error line (errLine).
 * @param {{ code: number, err: string, timedOut?: number }} r @returns {string}
 */
function failText(r: { code: number; err: string; timedOut?: number }): string {
  if (r.timedOut)
    return i18n.t('worktree.err25', 'git did not finish within {s} s', { s: Math.round(r.timedOut / 1000) });
  return errLine(r.err, r.code);
}

/** Runs f with git's arguments for a list of paths in a file: a long list does not fit into a command line of Windows. */
async function withPaths<T>(paths: string[], f: (args: string[]) => Promise<T>): Promise<T> {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-ps-'));
  try {
    const file = path.join(tmp, 'paths');
    fs.writeFileSync(file, paths.join('\0'));
    return await f([`--pathspec-from-file=${file}`, '--pathspec-file-nul']);
  } finally {
    try {
      fs.rmSync(tmp, { recursive: true, force: true });
    } catch {
      /* the temporary folder */
    }
  }
}

/** git add -A without these paths. @param {string[]} skip @param {string} dir @param {object} [env] */
const addAllBut = (skip: string[], dir: string, env?: object) =>
  withPaths(['.', ...skip.map((f) => `:(exclude,literal)${f}`)], (list) =>
    git(['add', '-A', ...list], dir, env, GIT_ADD_MS),
  );

/**
 * The working folder tree with all edits (changed, new, deleted; .gitignore is respected) through a temporary index of its own:
 * the real .git\index, the branch and the files do not change, like a point snapshot (plugins\git\points.js).
 * untracked: false means only the edits of files under git (add -u), and new files outside git are not taken (t1561).
 * leave says which of the files that are not in the last commit stay out of the tree; they are given back in left.
 * @param {string} dir @param {{ untracked?: boolean, leave?: (f: string) => boolean }} [opt]
 * @returns {Promise<{ tree: string, headTree: string, nested: string[], left: string[] } | { error: string }>}
 */
async function workTree(
  dir: string,
  opt: { untracked?: boolean; leave?: (f: string) => boolean } = {},
): Promise<{ tree: string; headTree: string; nested: string[]; left: string[] } | { error: string }> {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-wt-'));
  const env = { GIT_INDEX_FILE: path.join(tmp, 'idx'), GIT_OPTIONAL_LOCKS: '0' };
  try {
    const head = await git(['rev-parse', 'HEAD^{tree}'], dir);
    if (head.nogit) return { error: noGitText() };
    if (head.code !== 0) return { error: i18n.t('worktree.err1', 'the project has no commits') };
    const fresh = opt.untracked === false ? [] : await untrackedOf(dir);
    const nested = emptyNested(dir, fresh);
    const leave = opt.leave || (() => false);
    const left = fresh.filter((f) => !f.endsWith('/') && leave(f));
    const skip = [...nested, ...left];
    const rt = await git(['read-tree', 'HEAD'], dir, env);
    if (rt.code !== 0) return { error: `git read-tree: ${failText(rt)}` };
    const add = skip.length
      ? await addAllBut(skip, dir, env)
      : await git(['add', opt.untracked === false ? '-u' : '-A'], dir, env, GIT_ADD_MS);
    if (add.code !== 0) return { error: `git add: ${failText(add)}` };
    const headTree = head.out.trim();
    let w = await git(['write-tree'], dir, env);
    if (w.code !== 0) return { error: `git write-tree: ${failText(w)}` };
    if (opt.leave && w.out.trim() !== headTree) {
      // A file that is in the folder's own index and not committed: the list of new files does not have it, the tree does.
      const a = await git(['diff-tree', '-r', '--name-only', '--diff-filter=A', '-z', headTree, w.out.trim()], dir);
      if (a.code !== 0) return { error: `git diff-tree: ${failText(a)}` };
      const staged = zList(a.out).filter(leave);
      if (staged.length) {
        const rm = await withPaths(staged, (list) =>
          git(['rm', '-q', '-f', '--cached', ...list], dir, { ...env, GIT_LITERAL_PATHSPECS: '1' }),
        );
        if (rm.code !== 0) return { error: `git rm: ${failText(rm)}` };
        w = await git(['write-tree'], dir, env);
        if (w.code !== 0) return { error: `git write-tree: ${failText(w)}` };
        left.push(...staged);
      }
    }
    return { tree: w.out.trim(), headTree, nested, left };
  } finally {
    try {
      fs.rmSync(tmp, { recursive: true, force: true });
    } catch {
      /* the temporary folder */
    }
  }
}

/**
 * What to make the copy from (t1172, the user's answer 2a): the person's unsaved edits get into the copy without his commit.
 * If there are edits, a snapshot commit of the working folder on top of HEAD (commit-tree: the project's branch and index do not change); if history is on
 * (there are points), first a restore point "Before the copy <name>" (the Russian label). With no edits, HEAD.
 * If there are more untracked files than UNTRACKED_MAX, the snapshot is made only from the edits of files under git, and the number skipped goes to untracked (t1561):
 * otherwise a snapshot commit with thousands of probe files stays in the project branch history after the copy is merged (t1367, d627).
 * A settings file that is not in the last commit is never in the snapshot: the merge would bring its passwords into the history.
 * It is given back in settings, and create copies it like the ignored ones.
 * The restore point does have it, as every point does: it is the person's own reserve of all the files, a rollback needs them whole, and
 * a point is in refs/kermach/points, in no branch.
 * @param {string} dir @param {string} name
 * @returns {Promise<{ base: string, changed: number, nested: string[], untracked: number, settings: string[] } | { error: string }>}
 */
async function baseOf(
  dir: string,
  name: string,
): Promise<
  { base: string; changed: number; nested: string[]; untracked: number; settings: string[] } | { error: string }
> {
  const others = (await untrackedOf(dir)).filter((f) => !f.endsWith('/'));
  const untracked = others.length > UNTRACKED_MAX ? others.length : 0;
  const w = await workTree(dir, untracked ? { untracked: false } : { leave: isSecret });
  if ('error' in w) return w;
  const nested = w.nested;
  let settings = w.left;
  if (untracked) {
    // One that is in the index and not committed is not in the list of new files.
    const staged = await git(['diff-index', '--cached', '--name-only', '--diff-filter=A', '-z', 'HEAD'], dir);
    settings = [...others, ...zList(staged.out)].filter(isSecret);
  }
  if (w.tree === w.headTree) return { base: 'HEAD', changed: 0, nested, untracked, settings };
  const pts = await git(['for-each-ref', '--count=1', '--format=%(refname)', 'refs/kermach/points/'], dir);
  if (pts.code === 0 && pts.out.trim()) {
    try {
      await (
        require('../plugins/git/points.js') as { snapshot: (dir: string, o: { label: string }) => Promise<unknown> }
      ).snapshot(dir, { label: i18n.t('worktree.pointCopy', 'Before the copy {name}', { name }) });
    } catch {
      /* the point is a reserve, the copy matters more */
    }
  }
  const n = await git(['diff-tree', '-r', '--name-only', 'HEAD^{tree}', w.tree], dir);
  const who = {
    GIT_AUTHOR_NAME: 'Kermach',
    GIT_AUTHOR_EMAIL: 'copy@kermach.local',
    GIT_COMMITTER_NAME: 'Kermach',
    GIT_COMMITTER_EMAIL: 'copy@kermach.local',
  };
  const c = await git(
    ['-c', 'commit.gpgsign=false', 'commit-tree', w.tree, '-p', 'HEAD', '-m', `${SNAPSHOT} ${name}`],
    dir,
    who,
  );
  if (c.code !== 0) return { error: `git commit-tree: ${c.err.trim().split('\n').pop()}` };
  return { base: c.out.trim(), changed: n.out.split('\n').filter(Boolean).length, nested, untracked, settings };
}

/**
 * Creates a copy. The main folder does not change (except git's service data: a new branch and a record of the copy).
 * The copy is made from the working folder with unsaved edits (baseOf, t1172), not from the last commit.
 * Files outside git are copied asynchronously (fs.promises) so windows do not freeze: only settings (SETTINGS), each up to 5 MB, 20 MB in total (t1065).
 * exposed: those of them that git sees in the copy, because no .gitignore there names them; the merge refuses until one does.
 * fromHead: from the last commit, without the edits and new files of the person: a merge would write a snapshot of them into the history.
 * A settings file that git sees in the project is not brought then; main/pilot-copies.ts names it before the copy is made.
 * @param {string} dir the project folder
 * @param {{ now?: Date, log?: (m: string) => void, name?: string, fromHead?: boolean }} [opt] name is a custom name for the copy and the branch (kermach copy new name)
 * @returns {Promise<{ path: string, branch: string, copied: string[], exposed: string[], skipped: string[], changed: number, nested: string[], untracked: number } | { error: string, taken?: true }>} taken: there is a copy or a branch of this name
 */
async function createCopy(
  dir: string,
  opt: { now?: Date; log?: (m: string) => void; name?: string; fromHead?: boolean } = {},
): Promise<
  | {
      path: string;
      branch: string;
      copied: string[];
      exposed: string[];
      skipped: string[];
      changed: number;
      nested: string[];
      untracked: number;
    }
  | { error: string; taken?: true }
> {
  if (!isGit(dir)) return { error: i18n.t('worktree.err2', 'not a git project') };
  const head = await git(['rev-parse', '--verify', 'HEAD'], dir);
  if (head.nogit) return { error: noGitText() };
  if (head.code !== 0) return { error: i18n.t('worktree.err3', 'the project has no commits — nothing to copy from') };
  const t = target(dir, opt.now || new Date(), opt.name);
  const branch = `kermach/${t.name}`;
  if (fs.existsSync(t.dir))
    return {
      error: i18n.t('worktree.err4', 'a copy named {name} already exists: {dir}', { name: t.name, dir: t.dir }),
      taken: true,
    };
  if ((await git(['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`], dir)).code === 0)
    return {
      error: i18n.t('worktree.err5', 'branch {branch} already exists — choose another name', { branch }),
      taken: true,
    };
  const from = opt.fromHead
    ? { base: head.out.trim(), changed: 0, nested: [], untracked: 0, settings: [] }
    : await baseOf(dir, t.name);
  if ('error' in from) return from;
  fs.mkdirSync(t.root, { recursive: true });
  const add = await git(['worktree', 'add', '-b', branch, t.dir, from.base], dir);
  if (add.code !== 0) {
    const error = add.err.trim().split('\n').pop() || 'git worktree add не удался';
    // Someone took the name after the look above. By the words of git: a hook that fails leaves a folder and a branch too, but these are our own.
    return /already exists/.test(error) ? { error, taken: true } : { error };
  }
  const log = opt.log || (() => {});
  if (from.nested.length) log(`пропущены вложенные git без коммитов (в копию не попадают): ${from.nested.join(', ')}`);
  if (from.untracked)
    log(
      `неотслеженных файлов ${from.untracked} — больше ${UNTRACKED_MAX}, в копию не попадают; нужные — git add в проекте до копии`,
    );
  const all = [...(await extras(dir)), ...from.settings];
  const skipped = all.filter((f) => !isBrought(f));
  const take: { f: string; marks: string[] }[] = [];
  let total = 0;
  for (const f of all.filter(isBrought)) {
    try {
      const st = await fs.promises.stat(path.join(dir, f));
      if (!st.isFile() || st.size > MAX_COPY_BYTES || total + st.size > MAX_TOTAL_BYTES) {
        skipped.push(f);
        continue;
      }
      take.push({ f, marks: listed(await fs.promises.readFile(path.join(dir, f), 'utf8')) });
      total += st.size;
    } catch {
      skipped.push(f);
    }
  }
  log(
    `копия ${t.dir}: файлов вне git ${all.length}, копируются настройки — ${take.length} (${mb(total)}), пропущено ${skipped.length}`,
  );
  const copied: string[] = [];
  // The list comes first, and without it no file is copied: nothing would keep it out of the history.
  if (!writeCarried(t.dir, Object.fromEntries(take.map((x) => [x.f, x.marks]))))
    skipped.push(...take.splice(0).map((x) => x.f));
  for (const { f } of take) {
    const to = path.join(t.dir, f);
    try {
      await fs.promises.mkdir(path.dirname(to), { recursive: true });
      await fs.promises.copyFile(path.join(dir, f), to, fs.constants.COPYFILE_EXCL);
      copied.push(f);
    } catch {
      skipped.push(f);
    }
  }
  const seen = new Set(copied.length ? await untrackedOf(t.dir) : []);
  const exposed = copied.filter((f) => seen.has(f) && isSecret(f));
  if (exposed.length)
    log(`git в копии видит файлы настроек, слияние откажет, пока их нет в .gitignore: ${exposed.join(', ')}`);
  return {
    path: t.dir,
    branch,
    copied,
    exposed,
    skipped,
    changed: from.changed,
    nested: from.nested,
    untracked: from.untracked,
  };
}

/** Deletion without following links: a link (a symlink or junction, lstat sees it too) is removed itself, and the target is not touched. @param {string} p */
async function rmTree(p: string) {
  const fsp = fs.promises;
  const st = await fsp.lstat(p);
  if (st.isSymbolicLink()) {
    try {
      await fsp.unlink(p);
    } catch {
      await fsp.rmdir(p);
    }
    return;
  }
  if (st.isDirectory()) {
    // Asynchronously: the main process answers windows between the calls (t1081). Links inside are removed themselves, and the target is not touched.
    for (const n of await fsp.readdir(p)) await rmTree(path.join(p, n));
    await fsp.rmdir(p);
    return;
  }
  try {
    await fsp.unlink(p);
  } catch {
    await fsp.chmod(p, 0o666); // .git files are read-only
    await fsp.unlink(p);
  }
}

/**
 * Deletes a copy the way Orca does (t918): git status, rename the folder, git worktree prune, delete with our own code.
 * We do not use `git worktree remove`: on Windows it walks through a junction and wipes the folder the link points to.
 * The caller stops the copy's tabs before the call: an open folder cannot be renamed (the answer is "folder is busy", busy: true).
 * The kermach/… branch is deleted only if merged (git branch -d); an unmerged one stays.
 * @param {string} copyDir the copy folder
 * @param {{ force?: boolean, made?: string[] }} [opt] force means delete even with unsaved edits; made are the folders the preparation of the
 *   copy put there, from its root: they and any node_modules are no work (madeFolders), everything else unsaved still stops the removal,
 *   and so do commits that no branch has
 * @returns {Promise<{ removed: true, branch: string, branchDeleted: boolean } | { error: string, dirty?: string[], busy?: boolean, leftover?: string }>}
 */
async function removeCopy(
  copyDir: string,
  opt: { force?: boolean; made?: string[] } = {},
): Promise<
  | { removed: true; branch: string; branchDeleted: boolean }
  | { error: string; dirty?: string[]; busy?: boolean; leftover?: string }
> {
  let gitFile = false;
  try {
    gitFile = fs.lstatSync(path.join(copyDir, '.git')).isFile();
  } catch {
    /* there is no .git */
  }
  if (!gitFile) return { error: i18n.t('worktree.err6', 'this is not a copy (no .git file): nothing to remove') };
  const common = await git(['rev-parse', '--path-format=absolute', '--git-common-dir'], copyDir);
  if (common.code !== 0)
    return {
      error:
        i18n.t('worktree.err7', 'git gave no answer about the main project: ') +
        (common.err.trim().split('\n').pop() || ''),
    };
  const gitDir = common.out.trim();
  if (path.basename(gitDir) !== '.git') return { error: i18n.t('worktree.err8', 'main project not found: ') + gitDir };
  const main = path.dirname(gitDir);
  const dirty = await leftovers(copyDir, opt.made);
  if (!dirty) return { error: i18n.t('projects.removeCopyGit', 'git status did not answer in the copy') };
  if (dirty.length && !opt.force)
    return { error: i18n.t('projects.removeCopyDirty', 'The copy has unsaved changes'), dirty };
  // The project is not always asked above. Once the folder has its other name, it is too late for a refusal.
  await gitNear(main);
  gitExe(main);
  const br = await git(['rev-parse', '--abbrev-ref', 'HEAD'], copyDir);
  const branch = br.code === 0 ? br.out.trim() : '';
  const trash = copyDir + '.del-' + Date.now();
  // Tabs that were just stopped release the folder not at once (t1083): EBUSY/EPERM is retried up to 10 times at 300 ms,
  // on Effect's clock since Migration 04 S7 (main/worktree-retry.ts; MainRuntime's service in the app process).
  const busy = await (require('./worktree-retry') as typeof import('./worktree-retry.ts'))
    .worktrees()
    .retryBusy(() => fs.renameSync(copyDir, trash));
  if (busy) return { error: i18n.t('worktree.err9', 'folder is in use: ') + busy.why, busy: true };
  const back = () => {
    try {
      fs.renameSync(trash, copyDir);
    } catch {
      /* it stayed under another name */
    }
  };
  const pr = await git(['worktree', 'prune'], main).catch((e) => {
    back();
    throw e;
  });
  if (pr.code !== 0) {
    back();
    return { error: i18n.t('worktree.err10', 'git worktree prune failed: ') + pr.err.trim() };
  }
  // A failure here (t1084): git has already forgotten the copy and the folder under the old name is gone, so we do not rename back and give the remainder (leftover).
  try {
    await rmTree(trash);
  } catch (e) {
    return {
      error:
        i18n.t('worktree.err11', 'not everything was removed, leftovers in ') +
        trash +
        ': ' +
        ((e as any).code || (e as any).message || e),
      leftover: trash,
    };
  }
  let branchDeleted = false;
  if (branch.startsWith('kermach/')) {
    // The copy is gone already: with a refusal here the branch stays.
    const r = await git(['branch', '-d', branch], main).catch(() => null);
    branchDeleted = r?.code === 0;
  }
  return { removed: true, branch, branchDeleted };
}

/**
 * Tells the folder made by the preparation of a copy that a path lies in: one of the named, or node_modules at any depth; '' when in none.
 * A folder that has files under git was not made by it, whatever its name is.
 * @param {string[]} named paths from the root; what is not a folder inside it is left out @param {string[]} tracked files under git
 * @returns {(f: string) => string} takes a path from the root with forward slashes, of a folder with a slash at the end; gives the folder with one
 */
function madeFolders(named: string[], tracked: Iterable<string>): (f: string) => string {
  // One folder for Windows, whatever the case. Elsewhere Build is not build, and its files must not go away as those of the preparation.
  const nameOf = (f: string) => (process.platform === 'win32' ? keyOf(f) : f);
  const own = new Set(
    named
      .map((f) => path.posix.normalize(f.replaceAll('\\', '/')).replace(/\/$/, ''))
      .filter((f) => f && f !== '.' && !/^(\.\.(\/|$)|\/|[a-z]:)/i.test(f))
      .map(nameOf),
  );
  const under = new Set<string>();
  for (const f of tracked)
    for (let i = f.lastIndexOf('/'); i > 0; i = f.lastIndexOf('/', i - 1)) {
      const folder = keyOf(f.slice(0, i));
      if (under.has(folder)) break;
      under.add(folder);
    }
  return (f) => {
    for (let i = f.indexOf('/'); i > 0; i = f.indexOf('/', i + 1)) {
      const folder = f.slice(0, i);
      const name = nameOf(folder);
      if ((own.has(name) || /(^|\/)node_modules$/.test(name)) && !under.has(keyOf(folder))) return `${folder}/`;
    }
    return '';
  };
}

/**
 * What will vanish with the copy (t1080): the edits from git status and, below them, the files from .gitignore, including the global one.
 * Without --ignored git is silent about SESSION.md and the agents' notes, and the window said "no edits". The session journal goes first on a line of its own,
 * so as not to fall beyond the list cut. So do the settings files the project has no more (lastOnes). Empty means it can be deleted without a question; if git did not answer, null.
 * With made the commits that would go with the copy are first: nobody is by to know that the agent left its branch.
 * @param {string} dir @param {string[]} [made] the folders of the preparation (remove): they do not count
 * @returns {Promise<string[] | null>}
 */
async function leftovers(dir: string, made?: string[]): Promise<string[] | null> {
  const ask = ['-c', 'core.quotePath=false', 'status', '--porcelain', '--ignored'];
  // With made nobody asks a person, so new files are asked for by name: his status.showUntrackedFiles may hide them.
  const lines = await statusOf(dir, made ? [...ask, '--untracked-files=normal'] : ask);
  if (!lines) return null;
  const main = await projectOf(dir);
  let inMade: ((f: string) => string) | undefined;
  let commits: string[] = [];
  if (made) {
    const alone = ['HEAD', '--not', '--branches', '--tags', '--remotes'];
    const log = await git(['log', '--no-show-signature', '--no-color', '-n', '20', '--format=%h %s', ...alone], dir);
    if (log.code !== 0) return null;
    commits = log.out.split('\n').filter(Boolean);
    const ls = await git(['ls-files', '-z'], dir);
    if (ls.code !== 0) return null;
    // Not the index alone: the agent may have taken the files of a folder out of git and put new ones there.
    const known = await knownTo(dir, await headOf(main), 'HEAD');
    if ('error' in known) return null;
    inMade = madeFolders(made, [...known, ...zList(ls.out)]);
  }
  let brought: Set<string> | undefined;
  // Does not vanish without a trace: a link (a junction to node_modules, the target stays intact) and a file identical to the one in the main project (the settings from create).
  // With made also one that is as create brought it, when the person has changed his since. When he has none any more, the copy has the last one, and it counts.
  // git collapses a folder into one line (".claude/"), so we check the folder by its files, no more than 200, and beyond that we count it as vanishing.
  // Reading through fs.promises (d318): up to 200 files of 5 MB read synchronously would hold the main process.
  let budget = 200;
  const fsp = fs.promises;
  /** @param {string} rel @returns {Promise<boolean>} */
  const same = async (rel: string): Promise<boolean> => {
    const p = path.join(dir, rel);
    const st = await fsp.lstat(p);
    if (st.isSymbolicLink()) return true;
    // git names a file of a folder of the preparation by itself when a line of .gitignore is about the file and not the folder.
    if (inMade?.(rel.split(path.sep).join('/') + (st.isDirectory() ? '/' : ''))) return true;
    if (!main || --budget < 0) return false;
    if (st.isDirectory()) {
      for (const n of await fsp.readdir(p)) if (!(await same(path.join(rel, n)))) return false;
      return true;
    }
    if (st.size > MAX_COPY_BYTES) return false; // create does not copy above the limit, so we do not compare with the main one and do not read into memory
    const m = path.join(main, rel);
    if (inMade) {
      await fsp.stat(m); // an error when the person has no such file any more
      brought ||= await untouched(dir);
      if (brought.has(keyOf(rel.split(path.sep).join('/')))) return true;
    }
    if ((await fsp.stat(m)).size !== st.size) return false;
    const [a, b] = await Promise.all([fsp.readFile(m), fsp.readFile(p)]);
    return a.equals(b);
  };
  const lost = async (f: string) => {
    try {
      return !(await same(f.replace(/\/$/, '')));
    } catch {
      return true;
    }
  };
  const changed = await withoutBrought(
    dir,
    lines.filter((x) => !x.startsWith('!! ')),
    inMade,
  );
  changed.unshift(...commits);
  const ignored: string[] = [];
  for (const f of lines.filter((l) => l.startsWith('!! ')).map((l) => l.slice(3))) if (await lost(f)) ignored.push(f);
  // Git sees such a file as new, and it is no edit: withoutBrought is silent about it.
  const last = (await lastOnes(dir, main)).filter((f) => !ignored.includes(f));
  if (last.length)
    changed.unshift(
      i18n.t(
        'projects.leftLast',
        'The project no longer has these settings files, the last ones are in the copy. Copy them to the project: {files}',
        { files: last.join(', ') },
      ),
    );
  if (!ignored.length) return changed;
  const session = ignored.filter((f) => /^SESSION[^/]*\.md$/i.test(path.basename(f)));
  return [
    ...(session.length
      ? [i18n.t('projects.leftSession', 'The session log will be deleted: {files}', { files: session.join(', ') })]
      : []),
    ...changed,
    i18n.t('projects.leftIgnored', 'Will be deleted without a trace (in .gitignore):'),
    ...ignored.map((f) => '  ' + f),
  ];
}

/** The main project folder of a copy; null if it failed. @param {string} dir @returns {Promise<string | null>} */
async function mainOf(dir: string): Promise<string | null> {
  const r = await git(['rev-parse', '--path-format=absolute', '--git-common-dir'], dir);
  const gitDir = r.code === 0 ? r.out.trim() : '';
  return path.basename(gitDir) === '.git' ? path.dirname(gitDir) : null;
}

/** The folder beside whose copies folder this one lies, by the path alone; '' for none. Whether it is a copy, copyAt says. @param {string} dir */
function besideOf(dir: string): string {
  const root = path.dirname(path.resolve(dir));
  return root.endsWith(COPIES) ? root.slice(0, -COPIES.length) : '';
}

/**
 * The project a copy was made from: the folder beside whose copies folder it lies (target), if git says it is the same repository.
 * It is not always the main folder of the repository: a project can itself be a linked working folder, with its own branch and its own files.
 * @param {string} copy @returns {Promise<string | null>}
 */
async function projectOf(copy: string): Promise<string | null> {
  const common = async (d: string) => {
    const r = await git(['rev-parse', '--path-format=absolute', '--git-common-dir'], d);
    return r.code === 0 ? r.out.trim() : '';
  };
  const gitDir = await common(copy);
  const main = path.basename(gitDir) === '.git' ? path.dirname(gitDir) : null;
  const beside = besideOf(copy);
  if (!gitDir || !beside || !isGit(beside) || (main && sameFolder(main, beside))) return main;
  const other = await common(beside);
  return other && samePath(other, gitDir) ? beside : main;
}

/** The last commit of the project (projectOf), for git in its copy; main-worktree/HEAD is how git names the one of the main folder there. @param {string | null} project */
async function headOf(project: string | null): Promise<string> {
  const head = project ? await git(['rev-parse', '--verify', 'HEAD'], project) : null;
  return head?.code === 0 ? head.out.trim() : 'main-worktree/HEAD';
}

/** @param {string} a @param {string} b */
const samePath = (a: string, b: string) =>
  process.platform === 'win32'
    ? path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase()
    : path.resolve(a) === path.resolve(b);

/**
 * One folder, however it is spelled. git answers with the real path, and ours may go through a link or have a short 8.3 name in it.
 * @param {string} a @param {string} b
 */
function sameFolder(a: string, b: string): boolean {
  if (samePath(a, b)) return true;
  try {
    return samePath(realPath(a), realPath(b));
  } catch {
    return false;
  }
}

/** The text of a small file of git, '' when it cannot be read. @param {string} file */
function gitNote(file: string): string {
  try {
    return fs.readFileSync(file, 'utf8').trim();
  } catch {
    return '';
  }
}

/** Git's own folder of a working folder: .git itself, or the folder its file .git names; '' when there is none. @param {string} dir */
function gitDirOf(dir: string): string {
  const at = path.join(dir, '.git');
  if (isDir(at)) return at;
  const m = /^gitdir:\s*(.+)$/.exec(gitNote(at));
  return m ? path.resolve(dir, m[1]!) : '';
}

/**
 * Whether a folder is a copy of this very project, by the records of git and without starting it: terminals/launch-spec.ts asks before it opens
 * a tab outside of the project, `kermach roadmap` before it takes the board of the project. Both sides must agree: the folder names a record in
 * the repository of the project, and the record names the folder. A link is not a copy, neither in the place of it nor of the folder of the copies.
 * The disk is not touched until the path itself is that of a copy. Not a copy: null. A copy: its path in the spelling of the project.
 * @param {string} project @param {unknown} dir @returns {string | null}
 */
function copyAt(project: string, dir: unknown): string | null {
  if (typeof dir !== 'string' || dir.includes('\0') || !path.isAbsolute(dir) || dir.split(/[\\/]+/).includes('..'))
    return null;
  const { root } = target(path.resolve(project), new Date(), 'copy');
  if (!samePath(path.dirname(path.resolve(dir)), root)) return null;
  try {
    // lstat: a junction of Windows is a link here, not a folder.
    if (!fs.lstatSync(root).isDirectory() || !fs.lstatSync(dir).isDirectory()) return null;
    const real = realPath(dir);
    const file = path.join(real, '.git');
    if (!fs.lstatSync(file).isFile()) return null;
    const home = gitDirOf(project);
    if (!home) return null;
    // A project that is a linked working folder itself: commondir leads to the repository.
    const common = path.resolve(home, gitNote(path.join(home, 'commondir')) || '.');
    const record = realPath(gitDirOf(real));
    if (!samePath(path.dirname(record), path.join(realPath(common), 'worktrees'))) return null;
    const back = gitNote(path.join(record, 'gitdir'));
    if (!back || !samePath(realPath(path.resolve(record, back)), file)) return null;
    return path.join(root, path.basename(real));
  } catch {
    return null; // something of it is not there
  }
}

/**
 * Where we are (kermach copy, t1172): the main project and the copy, if the folder is inside a copy. If it is not git, null.
 * @param {string} dir @returns {Promise<{ main: string, copy: string | null } | null>}
 */
async function placeOf(dir: string): Promise<{ main: string; copy: string | null } | null> {
  // Whether there is anything for git, by the disk: a folder without it is not asked about. A server that is silent is told by the refusal below.
  await gitNear(dir);
  if (alive.ok(dir))
    for (let d = path.resolve(dir); !isGit(d); d = path.dirname(d)) if (path.dirname(d) === d) return null;
  const top = await git(['rev-parse', '--show-toplevel'], dir);
  if (top.code !== 0) return null;
  const here = path.resolve(top.out.trim());
  const main = await mainOf(here);
  if (!main) return null;
  return { main: path.resolve(main), copy: samePath(main, here) ? null : here };
}

/** A path in a list of settings files: .ENV and .env are one file on Windows. @param {string} f */
const keyOf = (f: string) => f.toLowerCase();

/** The name of that list. */
const CARRIED = 'kermach-settings.json';

/**
 * Where a copy keeps the list of the settings files create brought into it: git's own folder of the copy (.git/worktrees/<name> of the project).
 * It is out of the working folder, outlives a restart, and `git worktree prune` takes it away with the copy. null: this is not a copy.
 * @param {string} copy the copy folder
 */
function carriedFile(copy: string): string | null {
  try {
    const m = /^gitdir: (.+?)\s*$/.exec(fs.readFileSync(path.join(copy, '.git'), 'utf8'));
    return m ? path.join(path.resolve(copy, m[1]!), CARRIED) : null;
  } catch {
    return null;
  }
}

/**
 * Writes the list: the path of a file and the marks of its text and values (settings-marks.ts, listed), not the text. An empty one says that nothing was brought, so a settings file
 * that appears in the copy is the agent's.
 * @param {string} copy @param {Record<string, string[]>} [files] @returns {boolean} written
 */
function writeCarried(copy: string, files: Record<string, string[]> = {}): boolean {
  const file = carriedFile(copy);
  if (!file) return false;
  try {
    fs.writeFileSync(file, JSON.stringify(files));
    return true;
  } catch {
    return false;
  }
}

/**
 * Where the list of a copy lies whose folder was removed by hand: git keeps its own folder of the copy until `git worktree prune`. The name of that
 * folder is not always the name of the copy, so it is told by the path or the branch written in it.
 * @param {string} main the project folder @param {{ path: string, branch: string }} c @returns {Promise<string | null>}
 */
async function carriedOfGone(main: string, c: { path: string; branch: string }): Promise<string | null> {
  const common = await git(['rev-parse', '--path-format=absolute', '--git-common-dir'], main);
  if (common.code !== 0) return null;
  const all = path.join(common.out.trim(), 'worktrees');
  try {
    for (const n of fs.readdirSync(all)) {
      const own = path.join(all, n);
      const said = (f: string) => {
        try {
          return fs.readFileSync(path.join(own, f), 'utf8').trim();
        } catch {
          return '';
        }
      };
      const at = said('gitdir');
      if (
        (at && samePath(path.resolve(own, at), path.join(c.path, '.git'))) ||
        said('HEAD') === `ref: refs/heads/${c.branch}`
      )
        return path.join(own, CARRIED);
    }
  } catch {
    /* the project has no copies */
  }
  return null;
}

/**
 * The list: keyOf of a path to the path and the marks; null when there is none, an earlier version made the copy.
 * @param {string} copy @param {string | null} [file] where it lies, when not in the copy's own place
 */
function readCarried(
  copy: string,
  file: string | null = carriedFile(copy),
): Map<string, { f: string; marks: string[] }> | null {
  try {
    const list = JSON.parse(fs.readFileSync(file || '', 'utf8'));
    if (!list || typeof list !== 'object' || Array.isArray(list)) return null;
    return new Map(Object.entries(list).map(([f, marks]) => [keyOf(f), { f, marks: [marks].flat().map(String) }]));
  } catch {
    return null;
  }
}

/** The text of a file; null when it cannot be read or is larger than max, by default than create copies. @param {string} file @param {number} [max] */
async function textOf(file: string, max: number = MAX_COPY_BYTES): Promise<string | null> {
  try {
    if ((await fs.promises.stat(file)).size > max) return null;
    return await fs.promises.readFile(file, 'utf8');
  } catch {
    return null;
  }
}

/** The files of the list that are in the copy as create brought them, as keyOf. @param {string} copy */
async function untouched(copy: string): Promise<Set<string>> {
  const same = new Set<string>();
  for (const [key, { f, marks }] of readCarried(copy) || []) {
    const text = await textOf(path.join(copy, f));
    if (text !== null && wholeMark(text) === marks[0]) same.add(key);
  }
  return same;
}

/**
 * Those of the files create brought that the project has no more: the copy has the last one there is. One the agent has edited counts too: git status
 * does not always show it (status.showUntrackedFiles, a folder of the preparation). An empty file in the project is a loss, an empty one in the copy is not.
 * @param {string} copy @param {string | null} main the project folder @returns {Promise<string[]>}
 */
async function lastOnes(copy: string, main: string | null): Promise<string[]> {
  const size = async (dir: string, f: string) => {
    try {
      const st = await fs.promises.stat(path.join(dir, f));
      return st.isFile() ? st.size : 0;
    } catch {
      return 0;
    }
  };
  const res: string[] = [];
  for (const { f } of readCarried(copy)?.values() || []) {
    if ((await size(copy, f)) > 0 && !(main && (await size(main, f)) > 0)) res.push(f);
  }
  return res;
}

/**
 * git status as lines "XY path"; null if git did not answer. git puts a name with a space in quotes, then it is asked again with -z.
 * @param {string} dir @param {string[]} args
 */
async function statusOf(dir: string, args: string[]): Promise<string[] | null> {
  let st = await git(args, dir);
  if (st.code === 0 && !st.out.includes('"')) return st.out.split('\n').filter(Boolean);
  if (st.code === 0) st = await git([...args, '-z'], dir);
  if (st.code !== 0) return null;
  const recs = zList(st.out);
  const lines: string[] = [];
  for (let i = 0; i < recs.length; i++) {
    const l = recs[i]!;
    // A renamed file is two records: the new name, then the old one.
    lines.push(/[RC]/.test(l.slice(0, 2)) ? `${l.slice(0, 3)}${recs[++i]} -> ${l.slice(3)}` : l);
  }
  return lines;
}

/**
 * The lines of statusOf without the settings files create brought: they are not the work of the copy while nobody edited them.
 * git gives a new folder as one line with a slash; it goes when every new file in it is such a file.
 * @param {string} dir @param {string[]} lines @param {(f: string) => string} [inMade] madeFolders: what lies in them is no work either
 */
async function withoutBrought(dir: string, lines: string[], inMade?: (f: string) => string): Promise<string[]> {
  if (!lines.some((l) => l.startsWith('?? '))) return lines;
  const quiet = await untouched(dir);
  if (!quiet.size && !inMade) return lines;
  const fresh = await untrackedOf(dir);
  return lines.filter((l) => {
    if (!l.startsWith('?? ')) return true;
    const p = l.slice(3);
    const inside = p.endsWith('/') ? fresh.filter((f) => f.startsWith(p)) : [p];
    return !inside.length || inside.some((f) => !quiet.has(keyOf(f)) && !inMade?.(f));
  });
}

/**
 * Tells whether a mark is one of a settings file of the person outside git: of those in the project folder as they are now, and of those create
 * brought as they were then. The person may have changed or lost his since. The list has no more than some values of a large file: one that nobody
 * edited in the copy is read whole.
 * @param {string | null} main the project folder @param {ReturnType<typeof readCarried>} list the list of the copy @param {string | null} copy its folder
 */
async function personMarks(
  main: string | null,
  list: ReturnType<typeof readCarried>,
  copy: string | null,
): Promise<(mark: string) => boolean> {
  const now = new Set<string>();
  const read = async (dir: string, f: string) => {
    if (isSecret(f)) for (const m of marksOf((await textOf(path.join(dir, f))) || '')) now.add(m);
  };
  if (main) for (const f of [...(await extras(main)), ...(await untrackedOf(main))]) await read(main, f);
  if (copy && list) for (const key of await untouched(copy)) await read(copy, list.get(key)!.f);
  const then = [...(list?.values() || [])].map(({ marks }) => inListed(marks));
  return (mark) => now.has(mark) || then.some((has) => has(mark));
}

/**
 * The snapshots of the person's edits (baseOf) among these commits: a commit to its parents. git log converts the message by i18n.commitEncoding,
 * i18n.logOutputEncoding and, with --encoding=none, by the locale (LANG), so one that is not known in UTF-8 is read from the commit itself.
 * @param {string} dir where git runs @param {string[]} what arguments of git log
 */
async function snapshotsOf(dir: string, what: string[]): Promise<Map<string, string> | { error: string }> {
  const found = new Map<string, string>();
  const ask = ['log', '--no-show-signature', '--encoding=UTF-8', '--format=%H%x09%P%x09%ae%x09%s'];
  const log = await git([...ask, ...what], dir);
  if (log.code !== 0) return { error: `git log: ${failText(log)}` };
  for (const line of log.out.split('\n')) {
    const [sha = '', parents = '', mail = '', subject = ''] = line.split('\t');
    if (mail !== SNAPSHOT_MAIL) continue;
    if (!subject.startsWith(SNAPSHOT)) {
      const raw = await git(['cat-file', 'commit', sha], dir);
      if (raw.code !== 0) return { error: `git cat-file: ${failText(raw)}` };
      // The headers end at the first empty line.
      if (!raw.out.slice(raw.out.indexOf('\n\n') + 2).startsWith(SNAPSHOT)) continue;
    }
    found.set(sha, parents);
  }
  return found;
}

/**
 * The settings files in the snapshot of the person's edits among the commits of the copy, and what they were there: an earlier version left them
 * there. They are the person's, whatever became of them in the project since. The snapshot is found also when the agent merged into the copy or rebased it.
 * @param {string} dir where git runs @param {string} H the project's commit @param {string} B the copy's
 */
async function inSnapshot(dir: string, H: string, B: string): Promise<Map<string, Set<string>> | { error: string }> {
  const found = await snapshotsOf(dir, [`${H}..${B}`]);
  if ('error' in found) return found;
  const files = new Map<string, Set<string>>();
  for (const sha of found.keys()) {
    const ask = ['diff-tree', '-r', '--no-commit-id', '--raw', '--no-abbrev', '--no-renames', '--diff-filter=A', '-z'];
    const a = await git([...ask, sha], dir);
    if (a.code !== 0) return { error: `git diff-tree: ${failText(a)}` };
    for (const [f, blobs] of writtenIn(a.out))
      if (isSecret(f)) files.set(f, new Set([...(files.get(f) || []), ...blobs]));
  }
  return files;
}

/** What each of the commits wrote: a path to the objects of its versions. @param {string} out git log --raw -z */
function writtenIn(out: string): Map<string, Set<string>> {
  const res = new Map<string, Set<string>>();
  const recs = zList(out);
  for (let i = 0; i < recs.length; i++) {
    const m = /^\s*:\d+ \d+ [0-9a-f]+ ([0-9a-f]+) [A-Z]/.exec(recs[i]!);
    if (!m) continue;
    const f = recs[++i] || '';
    const was = res.get(f) || new Set();
    if (!/^0+$/.test(m[1]!)) was.add(m[1]!);
    res.set(f, was);
  }
  return res;
}

/** writtenIn of git log. -m: a file that a merge commit itself added is shown too. @param {string} dir where git runs @param {string[]} what */
async function logOf(dir: string, what: string[]): Promise<Map<string, Set<string>> | { error: string }> {
  const ask = ['log', '--no-show-signature', '--format=', '--raw', '--no-abbrev', '--no-renames', '--root', '-m', '-z'];
  const log = await git([...ask, ...what], dir, { GIT_LITERAL_PATHSPECS: '1' });
  return log.code === 0 ? writtenIn(log.out) : { error: `git log: ${failText(log)}` };
}

/** The files the project has under git: in its commit H and in the common base with the copy's commit B. @param {string} dir where git runs */
async function knownTo(dir: string, H: string, B: string): Promise<Set<string> | { error: string }> {
  const known = new Set<string>();
  const mb = await git(['merge-base', H, B], dir);
  for (const c of [H, ...(mb.code === 0 ? [mb.out.trim()] : [])]) {
    const t = await git(['ls-tree', '-r', '--name-only', '--full-tree', '-z', c], dir);
    if (t.code !== 0) return { error: `git ls-tree: ${failText(t)}` };
    for (const f of zList(t.out)) known.add(f);
  }
  return known;
}

/** What settingsIn gives. */
type Settings = {
  recorded: string[];
  seen: string[];
  own: string[];
  placed: string[];
  asks: string[];
  held: string[];
};

/**
 * The settings files of the person that a copy could bring into the project's history. For a file that is neither in the project's last commit nor in
 * the common base one of these is true:
 * - its place: it is on the copy's list or lies in the project folder;
 * - its content: it has a value or the whole text of a settings file of the person (settings-marks.ts) that the project's history does not have;
 * - it is in the snapshot the copy was made from: an earlier version left it there;
 * - the copy has no list, an earlier version made it: a .env, for nothing tells whose it is; when the folder of the copy is gone too, any of them.
 * A file that the project has under git by now was the person's when the copy was made, if the snapshot or the list has it. He may have taken the
 * password out before he committed it, so a version of the copy that the project's history does not have is refused: the one of the snapshot, or one
 * with a value of the person.
 * Another settings file is the agent's own work and goes as any file.
 * recorded: in some commit of the copy, also when a later one took it out, for the merge brings every commit.
 * seen: not in a commit, but git sees it in the copy's folder as new or has it in the index.
 * own: those of seen that are not just as create brought them; silence about them would lose them with the copy.
 * placed: those of seen that are the person's by their place.
 * asks: those of seen that need a line in .gitignore. Those the project has under git by now do not: its own version stays.
 * held: those of the latter that the agent edited or added to git. The copy cannot be recorded without them, and it is a refusal.
 * @param {string} dir where git runs @param {string | null} main the project folder @param {string} H the project's commit
 * @param {string} B the copy's commit @param {string | null} copy the copy folder, null when it is gone
 * @param {ReturnType<typeof readCarried>} [list] the list of the copy; it has to be given when the folder is gone
 * @returns {Promise<Settings | { error: string }>}
 */
async function settingsIn(
  dir: string,
  main: string | null,
  H: string,
  B: string,
  copy: string | null,
  list: ReturnType<typeof readCarried> = copy ? readCarried(copy) : null,
): Promise<Settings | { error: string }> {
  const written = await logOf(dir, [`${H}..${B}`]);
  if ('error' in written) return written;
  let recorded = [...written.keys()].filter(isSecret);
  let seen: string[] = [];
  if (copy) {
    const ls = await git(['ls-files', '--cached', '--others', '--exclude-standard', '-z'], copy);
    if (ls.code !== 0) return { error: `git ls-files: ${failText(ls)}` };
    seen = [...new Set(zList(ls.out))].filter(isSecret);
  }
  if (!recorded.length && !seen.length) return { recorded, seen, own: [], placed: [], asks: [], held: [] };
  const known = await knownTo(dir, H, B);
  if ('error' in known) return known;
  // With a list too: a version that knew fewer names left a key in the snapshot and out of the list.
  const snapshot = await inSnapshot(dir, H, B);
  if ('error' in snapshot) return snapshot;
  /** The files that were the person's when the copy was made and are under git now, with what the project's history has of them. */
  const since = [...new Set([...recorded, ...seen])].filter(
    (f) => known.has(f) && (snapshot.has(f) || list?.has(keyOf(f))),
  );
  const history = since.length
    ? await logOf(dir, ['--full-history', H, '--', ...since])
    : new Map<string, Set<string>>();
  if ('error' in history) return history;
  const placed = (f: string) => !!list?.has(keyOf(f)) || (!!main && fs.existsSync(path.join(main, f)));
  const blob = async (what: string) => {
    const r = await git(['cat-file', 'blob', what], dir);
    return r.code === 0 ? r.out : null;
  };
  let person: ((mark: string) => boolean) | null = null;
  let open: Set<string> | null = null;
  /** The person's by content. A text that cannot be read counts as the person's. @param {(string | null)[]} texts */
  const copied = async (texts: (string | null)[]): Promise<boolean> => {
    for (const text of texts) {
      if (text === null) return true;
      person ||= await personMarks(main, list, copy);
      const common = [...marksOf(text)].filter(person);
      if (!common.length) continue;
      if (!open) {
        // What the settings files and the samples in the project's last commit say is no secret: both files may have begun with one sample.
        open = new Set();
        for (const f of known) if (isSettings(f)) for (const m of marksOf((await blob(`${H}:${f}`)) || '')) open.add(m);
      }
      if (common.some((m) => !open!.has(m))) return true;
    }
    return false;
  };
  /** A version the project's history has already brings nothing into it. @param {Iterable<string>} blobs */
  const unknown = (f: string, blobs: Iterable<string>) => [...blobs].filter((b) => !history.get(f)?.has(b));
  const mine = async (f: string, texts: () => Promise<(string | null)[]>) => {
    if (known.has(f))
      return unknown(f, snapshot.get(f) || []).length > 0 || (!!list?.has(keyOf(f)) && (await copied(await texts())));
    return (
      placed(f) ||
      snapshot.has(f) ||
      (!list && (!copy || /^\.env(\.|$)/i.test(path.posix.basename(f)))) ||
      (await copied(await texts()))
    );
  };
  const keep = async (files: string[], texts: (f: string) => Promise<(string | null)[]>) => {
    const res: string[] = [];
    for (const f of files) if (await mine(f, () => texts(f))) res.push(f);
    return res;
  };
  recorded = await keep(recorded, (f) => Promise.all(unknown(f, written.get(f)!).map(blob)));
  // In the index and gone from the folder: there is nothing to record.
  seen = await keep(seen, async (f) => {
    const file = path.join(copy!, f);
    return fs.existsSync(file) ? [await textOf(file, MAX_GIT_BYTES)] : [];
  });
  const quiet = copy && seen.length ? await untouched(copy) : new Set<string>();
  const own = seen.filter((f) => !quiet.has(keyOf(f)));
  let held = seen.filter((f) => known.has(f));
  if (held.length) {
    const ls = await git(['ls-files', '--cached', '-z'], copy!);
    if (ls.code !== 0) return { error: `git ls-files: ${failText(ls)}` };
    const index = new Set(zList(ls.out));
    held = held.filter((f) => own.includes(f) || index.has(f));
  }
  return { recorded, seen, own, placed: seen.filter(placed), asks: seen.filter((f) => !known.has(f)), held };
}

/** @param {string[]} files */
const someOf = (files: string[]) =>
  files.slice(0, 10).join(', ') + (files.length > 10 ? `, … +${files.length - 10}` : '');

/** The refusal about files git sees in the copy (settingsIn, seen). @param {string[]} files */
const seenText = (files: string[]) =>
  i18n.t(
    'worktree.err26',
    'git in the copy sees settings files that the project does not have in git, or has in another version: {list}. They must not get into the project history, so nothing changed. Add them to .gitignore in the copy and commit .gitignore. If a file has no passwords and belongs in git, commit it in the project. If the project has another version in git, put that one into the copy',
    { list: someOf(files) },
  );

/** The refusal about files in the commits of the copy (settingsIn, recorded). @param {string[]} files */
const recordedText = (files: string[]) =>
  i18n.t(
    'worktree.err27',
    "the commits of the copy have settings files that the project does not have in git, or has in another version: {list}. The merge would bring them into the project history, so nothing changed. If the project does not have a file in git, add it to .gitignore in the project and commit .gitignore. Then make a new copy (kermach copy new) and move the agent's changes into it without these files",
    { list: someOf(files) },
  );

/**
 * Which of the files git would see in the project once this tree is its last commit: no .gitignore of the tree names them.
 * The .gitignore files on the way to them are written into a temporary folder, and git is asked there.
 * @param {string} dir where git runs @param {string} tree @param {string[]} files
 */
async function openIn(dir: string, tree: string, files: string[]): Promise<string[]> {
  const common = await git(['rev-parse', '--path-format=absolute', '--git-common-dir'], dir);
  if (common.code !== 0) return files;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-ig-'));
  try {
    const folders = new Set(['']);
    for (const f of files)
      for (let i = f.indexOf('/'); i >= 0; i = f.indexOf('/', i + 1)) folders.add(f.slice(0, i + 1));
    const ls = await git(['ls-tree', '-r', '--name-only', '--full-tree', '-z', tree], dir);
    if (ls.code !== 0) return files;
    for (const f of zList(ls.out)) {
      const d = f.slice(0, f.lastIndexOf('/') + 1);
      if (f !== `${d}.gitignore` || !folders.has(d)) continue;
      const r = await git(['cat-file', 'blob', `${tree}:${f}`], dir);
      if (r.code !== 0) continue;
      fs.mkdirSync(path.join(tmp, d), { recursive: true });
      fs.writeFileSync(path.join(tmp, f), r.out);
    }
    const env = { GIT_DIR: common.out.trim(), GIT_WORK_TREE: tmp };
    // git prints the ignored ones as they were given, so many go in one call; a name it would print in quotes goes alone, by the exit code.
    const odd = (f: string) => /["\\\p{Cc}]/u.test(f);
    const groups = files.filter(odd).map((f) => [f]);
    const usual = files.filter((f) => !odd(f));
    for (let i = 0; i < usual.length; i += 50) groups.push(usual.slice(i, i + 50));
    const ignored = new Set<string>();
    for (const g of groups) {
      const ask = ['-c', 'core.quotePath=false', 'check-ignore', '--no-index', '--', ...g.map((f) => `./${f}`)];
      const r = await git(ask, tmp, env, undefined, dir);
      if (r.code !== 0) continue;
      const said = new Set(r.out.split('\n'));
      for (const f of g) if (g.length === 1 || said.has(`./${f}`)) ignored.add(f);
    }
    return files.filter((f) => !ignored.has(f));
  } finally {
    try {
      fs.rmSync(tmp, { recursive: true, force: true });
    } catch {
      /* the temporary folder */
    }
  }
}

/** git status of the copy without these files, as lines "XY path"; null if git did not answer. @param {string} copy @param {string[]} but */
async function changesBut(copy: string, but: string[]): Promise<string[] | null> {
  const st = await git(['status', '--porcelain', '--no-renames', '-uall', '-z'], copy);
  return st.code === 0 ? zList(st.out).filter((l) => !but.includes(l.slice(3))) : null;
}

/**
 * The project's copies (t1172): a worktree with a kermach/… branch; commits in the copy beyond the project, files with unsaved edits.
 * @param {string} main the main project folder
 * untrusted: the folder of the copy is not trusted, and what is unsaved there is not known: dirty is -1.
 * @returns {Promise<{ name: string, path: string, branch: string, ahead: number, dirty: number, missing: boolean, untrusted?: true }[] | null>} null if git did not answer
 */
async function copies(
  main: string,
): Promise<
  | { name: string; path: string; branch: string; ahead: number; dirty: number; missing: boolean; untrusted?: true }[]
  | null
> {
  const r = await git(['worktree', 'list', '--porcelain'], main);
  if (r.code !== 0) return null;
  const res: NonNullable<Awaited<ReturnType<typeof copies>>> = [];
  for (const block of r.out.replace(/\r/g, '').split('\n\n')) {
    const wt = /^worktree (.+)$/m.exec(block);
    const br = /^branch refs\/heads\/(kermach\/.+)$/m.exec(block);
    if (!wt || !br) continue;
    const p = path.resolve(wt[1]!);
    const missing = !fs.existsSync(p);
    const ahead = await git(['rev-list', '--count', `HEAD..${br[1]}`], main);
    // A working folder the person has made elsewhere is asked about by itself, and the other copies do not wait for that.
    const dirty = missing
      ? 0
      : await statusOf(p, ['status', '--porcelain'])
          .then(async (st) => (st ? (await withoutBrought(p, st)).length : 0))
          .catch((e) => {
            if (!isUntrusted(e)) throw e;
            return -1;
          });
    res.push({
      name: path.basename(p),
      path: p,
      branch: br[1]!,
      missing,
      ahead: ahead.code === 0 ? Number(ahead.out.trim()) || 0 : 0,
      dirty,
      ...(dirty < 0 ? { untrusted: true as const } : {}),
    });
  }
  return res;
}

/**
 * The differences of the copy from the project (t1172, the git design document (a), (c)): from the common base (merge-base, like three dots) to the copy's working folder
 * together with unsaved and new files (workTree). The project's own edits after the copy was created do not get in, nor do its settings files that git sees in the copy (settingsIn, placed).
 * @param {string} main @param {{ path: string, branch: string }} c @param {{ stat?: boolean, paths?: string[] }} [opt]
 * @returns {Promise<{ files: { path: string, add: number, del: number, binary: boolean }[], add: number, del: number } | { patch: string } | { error: string }>}
 */
async function diffOf(
  main: string,
  c: { path: string; branch: string },
  opt: { stat?: boolean; paths?: string[] } = {},
): Promise<
  | { files: { path: string; add: number; del: number; binary: boolean }[]; add: number; del: number }
  | { patch: string }
  | { error: string }
> {
  const base = await git(['merge-base', 'HEAD', c.branch], main);
  if (base.code !== 0)
    return { error: i18n.t('worktree.err12', 'no common base of the project and {branch}', { branch: c.branch }) };
  const s = await settingsIn(main, main, 'HEAD', c.branch, c.path);
  if ('error' in s) return s;
  const w = await workTree(c.path, { leave: (f) => s.placed.includes(f) });
  if ('error' in w) return w;
  const range = [base.out.trim(), w.tree];
  if (!opt.stat) {
    // paths are only these files (t1476, the comparison of solutions): :(literal) means brackets and asterisks in a name are not a pattern.
    const only = opt.paths && opt.paths.length ? ['--', ...opt.paths.map((p) => `:(literal)${p}`)] : [];
    const d = await git(['-c', 'core.quotePath=false', 'diff', '-M', '--ignore-cr-at-eol', ...range, ...only], main);
    return d.code === 0 ? { patch: d.out } : { error: `git diff: ${d.err.trim()}` };
  }
  const d = await git(['-c', 'core.quotePath=false', 'diff', '-M', '--numstat', '-z', ...range], main);
  if (d.code !== 0) return { error: `git diff: ${d.err.trim()}` };
  const files: { path: string; add: number; del: number; binary: boolean }[] = [];
  const recs = d.out.split('\0');
  for (let i = 0; i < recs.length; i++) {
    const m = /^(-|\d+)\t(-|\d+)\t(.*)$/.exec(recs[i]!);
    if (!m) continue;
    let to = m[3]!;
    if (to === '') {
      const from = recs[++i] || '';
      to = `${from} → ${recs[++i] || ''}`;
    }
    files.push({
      path: to,
      add: m[1] === '-' ? 0 : Number(m[1]),
      del: m[2] === '-' ? 0 : Number(m[2]),
      binary: m[1] === '-',
    });
  }
  return { files, add: files.reduce((a, f) => a + f.add, 0), del: files.reduce((a, f) => a + f.del, 0) };
}

/**
 * Unsaved work in the copy goes as a commit on its branch (t1476, "take the solution"): mergeCopy does not merge such a copy.
 * The git settings and .gitignore rules of the copy work as usual. If there is nothing to save, { saved: false }.
 * Settings files of the project (settingsIn) are not recorded. If the project's git would see them after the merge, or a commit of the copy has them
 * already, it is a refusal and nothing changes.
 * @param {string} dir the copy folder @param {string} message
 * @param {{ who?: Record<string, string>, noVerify?: boolean }} [opt] who: the author, as GIT_AUTHOR_… and GIT_COMMITTER_…; noVerify: without the hooks
 * @returns {Promise<{ saved: boolean } | { error: string }>}
 */
async function saveIn(
  dir: string,
  message: string,
  opt: { who?: Record<string, string>; noVerify?: boolean } = {},
): Promise<{ saved: boolean } | { error: string }> {
  const st = await git(['status', '--porcelain'], dir);
  if (st.code !== 0) return { error: `git status: ${st.err.trim()}` };
  if (!st.out.trim()) return { saved: false };
  const who = opt.who || {
    GIT_AUTHOR_NAME: 'Kermach',
    GIT_AUTHOR_EMAIL: 'copy@kermach.local',
    GIT_COMMITTER_NAME: 'Kermach',
    GIT_COMMITTER_EMAIL: 'copy@kermach.local',
  };
  const project = await projectOf(dir);
  const head = project ? await git(['rev-parse', '--verify', 'HEAD'], project) : null;
  // The project's last commit; main-worktree/HEAD is how git names the one of the main folder in a copy.
  const H = head?.code === 0 ? head.out.trim() : 'main-worktree/HEAD';
  const s = await settingsIn(dir, project, H, 'HEAD', dir);
  if ('error' in s) return s;
  if (s.recorded.length) return { error: recordedText(s.recorded) };
  if (s.held.length) return { error: seenText(s.held) };
  let skip: string[] = [];
  if (s.seen.length) {
    const rest = await changesBut(dir, s.seen);
    // Nothing but these files. As create brought them they are no work to save; another one has to be named, or it goes away with the copy.
    const idle = !!rest && !rest.length;
    if (idle && !s.own.length) return { saved: false };
    // What the merge would give, before anything is recorded: the commit here has no branch.
    const w = await workTree(dir, { leave: (f) => s.seen.includes(f) });
    if ('error' in w) return w;
    const tip = await git(['-c', 'commit.gpgsign=false', 'commit-tree', w.tree, '-p', 'HEAD', '-m', message], dir, who);
    if (tip.code !== 0) return { error: `git commit-tree: ${failText(tip)}` };
    const mt = await git(['merge-tree', '--write-tree', '--name-only', '-z', '--no-messages', H, tip.out.trim()], dir);
    if (mt.code !== 0 && mt.code !== 1) return { error: `git merge-tree: ${failText(mt)}` };
    const open = await openIn(dir, zList(mt.out)[0] || w.tree, idle ? s.own : s.asks);
    if (open.length) return { error: seenText(open) };
    if (idle) return { saved: false };
    const rm = await withPaths(s.seen, (list) =>
      git(['rm', '-q', '-f', '--cached', '--ignore-unmatch', ...list], dir, { GIT_LITERAL_PATHSPECS: '1' }),
    );
    if (rm.code !== 0) return { error: `git rm: ${failText(rm)}` };
    // Only those git still sees: git add refuses a pathspec that names an ignored file, even to leave it out.
    const ls = await git(['ls-files', '--others', '--exclude-standard', '-z'], dir);
    if (ls.code !== 0) return { error: `git ls-files: ${failText(ls)}` };
    skip = zList(ls.out).filter((f) => s.seen.includes(f));
  }
  const add = await (skip.length ? addAllBut(skip, dir) : git(['add', '-A'], dir, undefined, GIT_ADD_MS));
  if (add.code !== 0) return { error: `git add: ${failText(add)}` };
  const c = await git(
    ['-c', 'commit.gpgsign=false', 'commit', '-q', ...(opt.noVerify ? ['--no-verify'] : []), '-m', message],
    dir,
    who,
    GIT_ADD_MS,
  );
  if (c.code !== 0) return { error: `git commit: ${c.timedOut ? failText(c) : c.err.trim() || c.out.trim()}` };
  return { saved: true };
}

/** Paths from git output with -z. @param {string} out */
const zList = (out: string) => out.split('\0').filter(Boolean);

/** The lines with conflict markers (<<<<<<<) in a merge tree file: "7, 12"; with no markers (binary, deleted on one side), ''. @param {string} main @param {string} tree @param {string} f */
async function conflictLines(main: string, tree: string, f: string) {
  const r = await git(['cat-file', 'blob', `${tree}:${f}`], main);
  if (r.code !== 0) return '';
  const at: number[] = [];
  r.out.split('\n').forEach((l, i) => {
    if (l.startsWith('<<<<<<<')) at.push(i + 1);
  });
  return at.join(', ');
}

/**
 * The copy's side for a merge (t1669, d619, d710). The first commit of the branch after the common base is the snapshot commit of the project's unsaved edits
 * (baseOf). A file from the snapshot that the agent did not change later, but the person changed after the copy was created (unsaved or by a commit,
 * his working folder is wtree), is not the agent's edit: on the copy's side it returns to the common base, and the merge takes the person's file.
 * Without this the merge refused with "unsaved edits in the merge files" or gave a conflict with the old snapshot.
 * A file the person has not touched since stays as it was (t1172/t1173: the person's edit from the snapshot goes into the merge commit).
 * Returns the commit for merge-tree: B or B' (a child commit of B without such files); the merge's parent is still B.
 * @param {string} main @param {string} H @param {string} B @param {string} wtree the project working folder tree (workTree)
 * @returns {Promise<{ commit: string, dropped: string[] } | { error: string }>}
 */
async function agentSide(
  main: string,
  H: string,
  B: string,
  wtree: string,
): Promise<{ commit: string; dropped: string[] } | { error: string }> {
  const same = { commit: B, dropped: [] as string[] };
  const mb = await git(['merge-base', H, B], main);
  if (mb.code !== 0) return same;
  const base = mb.out.trim();
  const first = await git(['rev-list', '--first-parent', '--reverse', `${base}..${B}`], main);
  const S = first.code === 0 ? (first.out.split('\n')[0] || '').trim() : '';
  if (!S) return same;
  const found = await snapshotsOf(main, ['-1', S]);
  if ('error' in found || found.get(S) !== base) return same;
  const list = async (a: string, b: string) => {
    const r = await git(['-c', 'core.quotePath=false', 'diff-tree', '-r', '--name-only', '-z', a, b], main);
    return r.code === 0 ? zList(r.out) : null;
  };
  const snap = await list(`${base}^{tree}`, `${S}^{tree}`);
  const agent = await list(`${S}^{tree}`, `${B}^{tree}`);
  const human = await list(`${S}^{tree}`, wtree);
  if (!snap || !agent || !human) return same;
  const a = new Set(agent);
  const h = new Set(human);
  const dropped = snap.filter((f) => !a.has(f) && h.has(f));
  if (!dropped.length) return same;
  let tmp = '';
  try {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-side-'));
    const env = { GIT_INDEX_FILE: path.join(tmp, 'index'), GIT_LITERAL_PATHSPECS: '1' };
    const rt = await git(['read-tree', B], main, env);
    if (rt.code !== 0) return { error: `git read-tree: ${rt.err.trim().split('\n').pop()}` };
    // The whole base tree and not paths on the command line: the snapshot's file list can be longer than the Windows line limit.
    const was = await git(['-c', 'core.quotePath=false', 'ls-tree', '-r', '-z', base], main, env);
    if (was.code !== 0) return { error: `git ls-tree: ${was.err.trim().split('\n').pop()}` };
    const want = new Set(dropped);
    const info2: string[] = [];
    const back = new Set();
    for (const rec of zList(was.out)) {
      const m = /^(\d+) \w+ ([0-9a-f]+)\t(.*)$/s.exec(rec);
      if (m && want.has(m[3]!)) {
        info2.push(`${m[1]},${m[2]},${m[3]}`);
        back.add(m[3]);
      }
    }
    for (let i = 0; i < info2.length; i += 50) {
      const r = await git(
        ['update-index', '--add', ...info2.slice(i, i + 50).flatMap((x) => ['--cacheinfo', x])],
        main,
        env,
      );
      if (r.code !== 0) return { error: `git update-index: ${r.err.trim().split('\n').pop()}` };
    }
    const gone = dropped.filter((f) => !back.has(f));
    for (let i = 0; i < gone.length; i += 50) {
      const r = await git(['update-index', '--force-remove', '--', ...gone.slice(i, i + 50)], main, env);
      if (r.code !== 0) return { error: `git update-index: ${r.err.trim().split('\n').pop()}` };
    }
    const wt = await git(['write-tree'], main, env);
    if (wt.code !== 0) return { error: `git write-tree: ${wt.err.trim().split('\n').pop()}` };
    const who = {
      GIT_AUTHOR_NAME: 'Kermach',
      GIT_AUTHOR_EMAIL: 'copy@kermach.local',
      GIT_COMMITTER_NAME: 'Kermach',
      GIT_COMMITTER_EMAIL: 'copy@kermach.local',
    };
    const c = await git(
      [
        '-c',
        'commit.gpgsign=false',
        'commit-tree',
        wt.out.trim(),
        '-p',
        B,
        '-m',
        'Kermach: сторона копии без файлов снимка, которые человек поменял позже',
      ],
      main,
      who,
    );
    if (c.code !== 0) return { error: `git commit-tree: ${c.err.trim().split('\n').pop()}` };
    return { commit: c.out.trim(), dropped };
  } catch (e) {
    if (isUntrusted(e)) throw e;
    return { error: `${(e as any).code || ''} ${(e as any).message || e}`.trim() };
  } finally {
    if (tmp) {
      try {
        fs.rmSync(tmp, { recursive: true, force: true });
      } catch {
        /* the temporary folder */
      }
    }
  }
}

/**
 * Merges a copy into the project (t1173, the git design document (c), stage 9; the user's answer 3).
 * 1) The copy has nothing unsaved, otherwise a refusal. 2) merge-tree --write-tree: a merge without touching folders and the index. 3) On a conflict we change nothing
 * and return the files and lines. 4) The person's edits in the project that differ from the merge result in the same files give a refusal with a list.
 * A file where the person has the same as in the result (the copy carries a Kermach commit with his edits, baseOf, d366) does not count as an edit:
 * git merge would refuse because of it, so we merge ourselves: a merge commit (commit-tree, two parents), HEAD moved to it,
 * and into the working folder and the index we write out only the files the merge changes; the person's other edits and his index are not touched.
 * The list of a card closed from the copy, which has the paths of the project there, is no such edit either (copy-lists.ts).
 * Before the merge, a point "Before merging the copy <name>" (the Russian label), if history is on.
 * Settings files of the project (settingsIn) in a commit of the copy, or no longer ignored after the merge, are a refusal too.
 * @param {string} main @param {{ name: string, path: string, branch: string }} c
 * @returns {Promise<{ merged: number, files: string[], commit: string } | { nothing: true }
 *   | { conflict: { file: string, lines: string }[] } | { error: string, copyDirty?: string[], humanDirty?: string[] }>}
 */
async function mergeInto(
  main: string,
  c: { name: string; path: string; branch: string },
): Promise<
  | { merged: number; files: string[]; commit: string }
  | { nothing: true }
  | { conflict: { file: string; lines: string }[] }
  | { error: string; copyDirty?: string[]; humanDirty?: string[] }
> {
  const copy = fs.existsSync(c.path) ? c.path : null;
  let dirty: string[] | null = [];
  if (copy) {
    const st = await git(['-c', 'core.quotePath=false', 'status', '--porcelain'], copy);
    if (st.code !== 0) return { error: i18n.t('worktree.err13', 'git status did not answer in the copy') };
    dirty = st.out.split('\n').filter(Boolean);
  }
  const head = await git(['rev-parse', '--verify', 'HEAD'], main);
  const tip = await git(['rev-parse', '--verify', `refs/heads/${c.branch}`], main);
  if (head.code !== 0 || tip.code !== 0)
    return { error: i18n.t('worktree.err15', 'no commit of the project or of branch {branch}', { branch: c.branch }) };
  const H = head.out.trim();
  const B = tip.out.trim();
  const list = readCarried(c.path, carriedFile(c.path) || (await carriedOfGone(main, c)));
  const s = await settingsIn(main, main, H, B, copy, list);
  if ('error' in s) return s;
  if (s.recorded.length) return { error: recordedText(s.recorded) };
  if (s.held.length) return { error: seenText(s.held) };
  if (copy && s.seen.length) {
    dirty = await changesBut(copy, s.seen);
    if (!dirty) return { error: i18n.t('worktree.err13', 'git status did not answer in the copy') };
    // Not "commit them in the copy": git add -A there would take the settings files along.
    if (dirty.length) return { error: seenText(s.seen), copyDirty: dirty };
  }
  if (dirty.length)
    return {
      error: i18n.t('worktree.err14', 'the copy has unsaved changes — commit them in the copy'),
      copyDirty: dirty,
    };
  if ((await git(['merge-base', '--is-ancestor', B, H], main)).code === 0) {
    const own = s.own.length ? await openIn(main, H, s.own) : [];
    return own.length ? { error: seenText(own) } : { nothing: true };
  }
  // The person's edits: the working folder against HEAD (below, whether they get in the merge's way).
  const w = await workTree(main);
  if ('error' in w) return w;
  const side = await agentSide(main, H, B, w.tree);
  if ('error' in side) return side;
  const both = await (require('./copy-lists') as typeof import('./copy-lists.ts')).sides(
    main,
    H,
    side.commit,
    w.tree,
    c.path,
  );
  if ('error' in both) return both;
  const mt = await git(
    [
      '-c',
      'core.quotePath=false',
      'merge-tree',
      '--write-tree',
      '--name-only',
      '-z',
      '--no-messages',
      both.ours,
      both.theirs,
    ],
    main,
  );
  if (mt.code !== 0 && mt.code !== 1) return { error: `git merge-tree: ${mt.err.trim().split('\n').pop()}` };
  const [tree, ...hit] = zList(mt.out) as [string, ...string[]];
  if (mt.code === 1) {
    const conflict = [];
    for (const f of [...new Set(hit)]) conflict.push({ file: f, lines: await conflictLines(main, tree, f) });
    return { conflict };
  }
  const open = s.asks.length ? await openIn(main, tree, s.asks) : [];
  if (open.length) return { error: seenText(open) };
  const ch = await git(
    ['-c', 'core.quotePath=false', 'diff-tree', '-r', '--name-only', '-z', `${H}^{tree}`, tree],
    main,
  );
  if (ch.code !== 0) return { error: `git diff-tree: ${ch.err.trim()}` };
  const files = zList(ch.out);
  // Only the person's edits in merge files that do not match its result get in the way.
  const names = async (a: string, b: string, ...more: string[]) =>
    new Set(
      zList(
        (await git(['-c', 'core.quotePath=false', 'diff-tree', '-r', '--name-only', '-z', ...more, a, b], main)).out,
      ),
    );
  let human: Set<string> = new Set();
  const added = await names(`${H}^{tree}`, tree, '--diff-filter=A');
  if (w.tree !== w.headTree) {
    human = await names(w.headTree, w.tree);
    const differ = await names(w.tree, tree);
    const clash = files.filter((f) => human.has(f) && differ.has(f));
    if (clash.length)
      return {
        error: i18n.t('worktree.err16', 'the person has unsaved changes in the merge files'),
        humanDirty: clash,
      };
    // An old copy (before t1561) carries a snapshot commit with the project's untracked files: the merge would carry them into the branch history (t1367, d627).
    const carried = files.filter((f) => added.has(f) && human.has(f) && !differ.has(f));
    if (carried.length > UNTRACKED_MAX) {
      return {
        error: i18n.t(
          'worktree.err17',
          "the merge would bring {n} files into the project history that are not in the project's git (a snapshot of the working folder in an old copy; for example {list}) — nothing changed. Make a new copy (kermach copy new) and move the agent's commits into it (git cherry-pick)",
          { n: carried.length, list: carried.slice(0, 3).join(', ') },
        ),
      };
    }
  }
  const pts = await git(['for-each-ref', '--count=1', '--format=%(refname)', 'refs/kermach/points/'], main);
  if (pts.code === 0 && pts.out.trim()) {
    try {
      await (
        require('../plugins/git/points.js') as { snapshot: (dir: string, o: { label: string }) => Promise<unknown> }
      ).snapshot(main, { label: i18n.t('worktree.pointMerge', 'Before merging the copy {name}', { name: c.name }) });
    } catch {
      /* the point is a reserve */
    }
  }
  const cm = await git(
    [
      '-c',
      'commit.gpgsign=false',
      'commit-tree',
      tree,
      '-p',
      H,
      '-p',
      B,
      '-m',
      `Kermach: влита копия ${c.name} (${c.branch})`,
    ],
    main,
  );
  if (cm.code !== 0) return { error: `git commit-tree: ${cm.err.trim().split('\n').pop()}` };
  const M = cm.out.trim();
  const lit = { GIT_LITERAL_PATHSPECS: '1' };
  const del = await names(`${H}^{tree}`, tree, '--diff-filter=D');
  const keep = files.filter((f) => !del.has(f));
  const gone = files.filter((f) => del.has(f));
  // Everything that can fail without git (a temporary folder, file lists, an index copy) is done before moving HEAD (t1561, review f31 no. 4):
  // a failure here means nothing was changed.
  let tmp = '';
  let moved = false;
  let indexFile = '';
  let ixPath = '';
  const spec: Record<string, string> = {};
  /**
   * A failure after moving HEAD (t1561, review f31 no. 3, d627): the index comes from the copy, the merge files the person did not edit go back as in H,
   * and HEAD goes back to H (the old value M is a guard). Otherwise the next git commit would roll the merge back.
   * @param {string} why @returns {Promise<{ error: string }>}
   */
  const undo = async (why: string): Promise<{ error: string }> => {
    const notes = [];
    if (indexFile) {
      try {
        fs.copyFileSync(indexFile, ixPath);
      } catch (e) {
        notes.push(`индекс не восстановлен: ${(e as any).code || e}`);
      }
    }
    const back = keep.filter((f) => !human.has(f));
    const old = back.filter((f) => !added.has(f));
    if (indexFile && old.length) {
      try {
        const p = path.join(tmp, 'back.txt');
        fs.writeFileSync(p, old.join('\0'));
        const r = await git(['checkout', `--pathspec-from-file=${p}`, '--pathspec-file-nul'], main, lit);
        if (r.code !== 0) notes.push(`файлы слияния не возвращены к прежним: ${r.err.trim().split('\n').pop()}`);
      } catch (e) {
        notes.push(`файлы слияния не возвращены к прежним: ${(e as any).message || e}`);
      }
    }
    for (const f of back.filter((x) => added.has(x))) {
      try {
        fs.unlinkSync(path.join(main, f));
      } catch {
        /* not written out */
      }
    }
    const tail = notes.length ? `; ${notes.join('; ')} — сверьте git status` : '';
    let r;
    try {
      r = await git(['update-ref', '-m', `kermach copy merge ${c.branch}: откат`, 'HEAD', H, M], main);
    } catch (e) {
      r = { code: 1, out: '', err: String((e as any).message || e) };
    }
    if (r.code !== 0) {
      return {
        error: i18n.t(
          'worktree.err18',
          '{why}. Could not restore the branch ({err}): HEAD stayed on the merge commit {m}, restore it by hand: git update-ref HEAD {h} {mf}{tail}',
          { why, err: r.err.trim().split('\n').pop(), m: M.slice(0, 8), h: H, mf: M, tail },
        ),
      };
    }
    return {
      error: i18n.t('worktree.err19', '{why}. Nothing merged: the branch is back on the previous commit {h}{tail}', {
        why,
        h: H.slice(0, 8),
        tail,
      }),
    };
  };
  try {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-mg-'));
    for (const [n, list] of [
      ['checkout', keep],
      ['rm', gone],
    ] as [string, string[]][]) {
      if (!list.length) continue;
      spec[n] = path.join(tmp, `${n}.txt`);
      fs.writeFileSync(spec[n], list.join('\0'));
    }
    const ix = await git(['rev-parse', '--git-path', 'index'], main);
    ixPath = ix.code === 0 ? path.resolve(main, ix.out.trim()) : '';
    if (ixPath && fs.existsSync(ixPath)) {
      indexFile = path.join(tmp, 'index');
      fs.copyFileSync(ixPath, indexFile);
    }
    // The old HEAD value is a guard: if the project moved during the merge, update-ref refuses and we change nothing.
    const up = await git(['update-ref', '-m', `kermach copy merge ${c.branch}`, 'HEAD', M, H], main);
    if (up.code !== 0) return { error: `git update-ref: ${up.err.trim().split('\n').pop()}` };
    moved = true;
    for (const [n, args] of [
      ['checkout', ['checkout', M]],
      ['rm', ['rm', '-q', '--cached', '--ignore-unmatch']],
    ] as [string, string[]][]) {
      if (!spec[n]) continue;
      const r = await git([...args, `--pathspec-from-file=${spec[n]}`, '--pathspec-file-nul'], main, lit);
      if (r.code !== 0)
        return await undo(
          i18n.t('worktree.err21', 'merge files not written out: git {n}: {err}', {
            n,
            err: r.err.trim().split('\n').pop(),
          }),
        );
    }
    for (const f of gone) {
      try {
        fs.unlinkSync(path.join(main, f));
      } catch {
        /* already gone */
      }
    }
  } catch (e) {
    const why = `${(e as any).code || ''} ${(e as any).message || e}`.replace(/\s+/g, ' ').trim();
    if (moved) return await undo(i18n.t('worktree.err22', 'merge files not written out: {why}', { why }));
    if (isUntrusted(e)) throw e;
    return { error: i18n.t('worktree.err20', 'merge not started, nothing changed: {why}', { why }) };
  } finally {
    if (tmp) {
      try {
        fs.rmSync(tmp, { recursive: true, force: true });
      } catch {
        /* the temporary folder */
      }
    }
  }
  return { merged: files.length, files, commit: M };
}

const create = told(createCopy);
const remove = told(removeCopy);
const diffCopy = told(diffOf);
const saveCopy = told(saveIn);
const mergeCopy = told(mergeInto);

export {
  MAX_COPY_BYTES,
  MAX_TOTAL_BYTES,
  git,
  failText,
  zList,
  madeFolders,
  logOf,
  knownTo,
  settingsIn,
  snapshotsOf,
  isGit,
  create,
  remove,
  extras,
  isBrought,
  isSecret,
  writeCarried,
  target,
  besideOf,
  copyAt,
  slug,
  leftovers,
  placeOf,
  hasGit,
  noGitText,
  inWords,
  told,
  refusal,
  copies,
  diffCopy,
  saveCopy,
  mergeCopy,
  workTree,
};
