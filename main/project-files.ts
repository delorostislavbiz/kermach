// The project's file list (t838, a draft of the shared module src\main\project-files.js): it is used by the Files plugin (tree.js) and the Roadmap plugin's code map.
// No Electron and no worker_threads: an abandoned folder read is reported by the onLate callback and not by parentPort, which tree.js supplies.
// In a git folder, git ls-files without what .gitignore ignores, otherwise a walk; node_modules, .git and links to folders are skipped.
// Whether .gitignore was taken into account is the result field gitignore, and the reason for "no" is noIgnore. A walk without git reads .gitignore itself (t853): the root one and the nested ones.
// If the folder does not exist, the field missing (t854) is set, and not a silently empty list.
import fs from 'fs';
import path from 'path';
import { execTree } from './exec-worker.ts';
import { isUntrusted } from './find-program.ts';

/** How long to wait for the file list from git; longer, and we walk the folder. */
const GIT_MS = 10000;
/** Folders the search does not enter: thousands of foreign files with nothing to look for. node_modules is visible in the tree, .git is not. */
const SKIP = new Set(['node_modules', '.git']);
/**
 * Hard walk limits (t454): whatever folder is opened as a project, a disk root or a big folder without git, we read no further.
 * Not a setting: on 11.10 a wide search read all of D:, reached a corrupted file, and the laptop hung. An object and not constants, because a probe sets smaller limits.
 * walkMax is the number of walk entries for a folder without git: a measurement of 21.10 (t1195, spikes\t1195-files\walk-out.txt) on D:\TERMINALUS with .gitignore reading gave 91 thousand entries in 2.8-5.7 s,
 *   and 50 thousand took about 1.8 s of directory reads.
 * gitMax is the number of entries from git ls-files (t1195, d189): the list from git used to be unlimited, and an lstat of all folders follows it. On D:\TERMINALUS git gives 80 thousand
 *   (12.9 thousand tracked and many untracked probes); 300 thousand is a margin of several times, and beyond it the list is incomplete (cut 'max').
 * walkMs is the walk time, a fallback limit for a network or hanging folder: the disk is busy for no more than a minute. The load is held by walkMax; a cold HDD
 *   may take tens of seconds for 50 thousand entries, so it is not less.
 * dirMs is the read of one folder during a walk (t466 d): readdir cannot be interrupted, and walkMs does not catch it between folders. A healthy folder is read
 *   in milliseconds, and on a cold HDD in under a second; 10 s is the same as GIT_MS: the folder does not answer (a network folder, a hung disk), and the walk stops.
 * The text-reading limits (textBytes, textIdleMs) belong to the Files search, and tree.js adds them to this same object.
 */
const LIMITS = { walkMax: 50000, gitMax: 300000, walkMs: 60000, dirMs: 10000 };

/** How many "*" in one name of a .gitignore rule (t870 a): "*a*a*a" on a 255-character name takes 25 ms, four pairs a second, five 38 s. */
const MAX_STARS = 3;
/** How much to read from one .gitignore (t853): there are no rules this many, anything beyond is not rules, and we do not read the tail. */
const IGNORE_BYTES = 256 * 1024;

/** The within answer: the read did not answer in time (t870). */
const HUNG = Symbol('hung');
/**
 * The read's answer within ms, or HUNG (t870). The timeout does not cancel the read itself: it holds a libuv pool thread until it returns. So whoever got HUNG
 * does not read further but waits for p, like readdir in walk (pending, onLate). By default the timeout is LIMITS.dirMs: one file operation, like one folder.
 */
async function within<T>(p: Promise<T>, ms: number = LIMITS.dirMs): Promise<T | typeof HUNG> {
  let t: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      p,
      new Promise<typeof HUNG>((r) => {
        t = setTimeout(() => r(HUNG), ms);
      }),
    ]);
  } finally {
    clearTimeout(t);
  }
}
/**
 * The "read hung" error (t870): the field hung is a promise that settles when the abandoned read returns. Until then, this folder must not be read again.
 */
function hungError(what: string, p: Promise<unknown>) {
  return Object.assign(new Error(`${what} не отвечает дольше ${Math.round(LIMITS.dirMs / 1000)} с`), {
    hung: p.then(
      () => {},
      () => {},
    ),
  });
}

/**
 * A .gitignore line becomes a rule (t853). As in git: "#" is a comment, "!" re-includes, "\" before "#" and "!" is the character itself; trailing spaces are cut;
 * a trailing "/" means folders only; a "/" at the start or middle means a path from this .gitignore's folder, otherwise a name at any depth;
 * "*", "?", "[...]" work inside one name, and "**" as a whole segment means any number of folders. Case does not matter on Windows, as in git (core.ignorecase).
 * A rule without "/" is matched only against the last name of the path (name), the others against the path from the .gitignore folder.
 * Consecutive "*" count as one; more than MAX_STARS "*" in one name is an invalid rule and throws an error (t870 a).
 * null means an empty line or a comment
 */
function ignoreRule(line: string): { re: RegExp; neg: boolean; dir: boolean; name: boolean } | null {
  let s = line.replace(/\r$/, '').replace(/(?<!\\)[ \t]+$/, '');
  if (!s || s[0] === '#') return null;
  let neg = false;
  if (s[0] === '!') {
    neg = true;
    s = s.slice(1);
  } else if (s[0] === '\\' && (s[1] === '#' || s[1] === '!')) s = s.slice(1);
  let dir = false;
  if (s.endsWith('/')) {
    dir = true;
    s = s.slice(0, -1);
  }
  if (!s) return null;
  const anchored = s.includes('/');
  if (s[0] === '/') s = s.slice(1);
  const esc = (c: string) => c.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
  let re = '';
  let stars = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '*' && s[i + 1] === '*' && (i === 0 || s[i - 1] === '/') && (i + 2 === s.length || s[i + 2] === '/')) {
      // "**" at the end means everything inside the folder; at the start or middle ("**/", "/**/") it means zero or more folders.
      if (i + 2 === s.length) {
        re += '.*';
        i += 1;
      } else {
        re += '(?:.*/)?';
        i += 2;
        stars = 0;
      }
    } else if (c === '*') {
      // Each "*" is its own [^/]*, and RegExp tries their combinations synchronously (t870 a): 8 consecutive "*" on a 40-character name take 4.5 s,
      // "*a*a*a*a" on a 200-character name takes 1 s, and five pairs take 38 s. Consecutive ones count as one "*"; more than MAX_STARS in a name is an invalid rule.
      while (s[i + 1] === '*') i++;
      if (++stars > MAX_STARS) throw new Error(`больше ${MAX_STARS} «*» в одном имени: ${line}`);
      re += '[^/]*';
    } else if (c === '/') {
      re += '/';
      stars = 0;
    } else if (c === '?') re += '[^/]';
    else if (c === '[') {
      const j = s.indexOf(']', i + 2);
      if (j < 0) {
        re += '\\[';
        continue;
      }
      const body = s.slice(i + 1, j).replace(/\\/g, '\\\\');
      re += `[${body[0] === '!' ? `^${body.slice(1)}` : body}]`;
      i = j;
    } else if (c === '\\') re += esc(s[++i] || '');
    else re += esc(c as string);
  }
  // Without "/" only the last name of the path is matched: the prefix "(?:.*/)?" multiplied the "*" search by the number of folders in the path.
  return { re: new RegExp(`^${re}$`, process.platform === 'win32' ? 'i' : ''), neg, dir, name: !anchored };
}

/**
 * The rules of one .gitignore; null if it could not be read. An invalid line (for example "[z-a]", a RegExp error) is skipped alone (t871):
 * before, an error in one line threw away the whole file, while the result still said ".gitignore taken into account".
 */
async function readIgnore(file: string) {
  let fh: fs.promises.FileHandle | undefined;
  try {
    fh = await fs.promises.open(file, 'r');
    const b = Buffer.alloc(IGNORE_BYTES);
    const { bytesRead } = await fh.read(b, 0, IGNORE_BYTES, 0);
    const out: { re: RegExp; neg: boolean; dir: boolean; name: boolean }[] = [];
    for (const line of b.toString('utf8', 0, bytesRead).split('\n')) {
      try {
        const r = ignoreRule(line);
        if (r) out.push(r);
      } catch {
        /* an invalid rule: only it has no effect */
      }
    }
    return out;
  } catch {
    return null;
  } finally {
    if (fh) await fh.close().catch(() => {});
  }
}

/**
 * Whether .gitignore ignores the path rel ("/", from the project folder). The sets go from the project folder inward; the last matching rule decides, as in git:
 * a nested .gitignore's rule beats the root one. A file in an ignored folder cannot be re-included, since the walk simply does not enter such a folder.
 */
function ignoredBy(
  sets: { base: string; rules: { re: RegExp; neg: boolean; dir: boolean; name: boolean }[] }[],
  rel: string,
  isDir: boolean,
) {
  let out = false;
  for (const set of sets) {
    const sub = set.base ? rel.slice(set.base.length + 1) : rel;
    const name = sub.slice(sub.lastIndexOf('/') + 1);
    for (const r of set.rules) if ((!r.dir || isDir) && r.re.test(r.name ? name : sub)) out = !r.neg;
  }
  return out;
}

/**
 * A breadth-first walk of the project folder: visit receives each entry. SKIP folders and links are not expanded, and links to files are not given out.
 * It stops when stop() returned true (the window closed), and at the limit of LIMITS.walkMax entries or LIMITS.walkMs.
 * If a folder was not read within LIMITS.dirMs (and no longer than the rest of walkMs), the walk stops with cut 'time' and hung is that folder.
 * o.ignore (t853) means reading .gitignore along the path: what is ignored is not given out, and the walk does not enter ignored folders.
 * onLate: the folder read abandoned by timeout has returned (tree.js reports to the main process)
 * how many entries were seen; cut is the limit at which it stopped while entries remained; hung is the folder that did not answer (relative to the project folder, '' means the project folder itself);
 * missing means the project folder does not exist or is not a folder (t854); ignoreFiles is how many .gitignore files were read, and ignored is how many entries they removed
 */
async function walk(
  root: string,
  visit: (rel: string, name: string, isDir: boolean) => Promise<void> | void,
  stop: () => boolean,
  onLate: () => void = () => {},
  o: { ignore?: boolean } = {},
): Promise<{
  seen: number;
  cut: 'max' | 'time' | null;
  hung: string | null;
  pending: boolean;
  missing: boolean;
  ignoreFiles: number;
  ignored: number;
}> {
  // The walk timeouts use performance.now (t492): Date.now shifts together with the system clock.
  const t0 = performance.now();
  let seen = 0;
  let cut: 'max' | 'time' | null = null;
  let hung: string | null = null;
  let pending = false;
  let missing = false;
  let ignoreFiles = 0;
  let ignored = 0;
  /** The folder queue; sets are the .gitignore rules that apply in the folder (from the root inward). */
  const queue: { rel: string; sets: Parameters<typeof ignoredBy>[0] }[] = [{ rel: '', sets: [] }];
  while (queue.length && !stop() && !cut) {
    if (seen >= LIMITS.walkMax) {
      cut = 'max';
      break;
    }
    if (performance.now() - t0 > LIMITS.walkMs) {
      cut = 'time';
      break;
    }
    const { rel, sets: up } = queue.shift() as (typeof queue)[number];
    let ents: fs.Dirent[] | null;
    let late: ReturnType<typeof setTimeout> | undefined;
    const wait = Math.max(0, Math.min(LIMITS.dirMs, LIMITS.walkMs - (performance.now() - t0)));
    const rd = fs.promises.readdir(path.join(root, rel), { withFileTypes: true });
    try {
      ents = await Promise.race([
        rd,
        new Promise<null>((r) => {
          late = setTimeout(() => r(null), wait);
        }),
      ]);
    } catch (e) {
      // The project folder cannot be read because it does not exist (t854): without this the list would be silently empty, like that of an empty folder.
      if (!rel && ['ENOENT', 'ENOTDIR'].includes((e as any).code)) missing = true;
      continue;
    } finally {
      clearTimeout(late);
    }
    if (!ents) {
      // We waited less than dirMs, so the whole walk time ran out and this folder did not hang.
      cut = 'time';
      hung = wait >= LIMITS.dirMs ? rel : null;
      pending = true;
      // An abandoned wait does not interrupt the read itself: it holds a thread of the libuv pool shared with the main process (4 threads).
      // When it returns, tell the main process: until then it keeps the thread alive and does not start a new walk of this folder (t463).
      rd.then(onLate, onLate);
      break;
    }
    const slash = path.sep === '/' ? rel : rel.split(path.sep).join('/');
    let sets = up;
    if (o.ignore && ents.some((e) => e.name === '.gitignore' && e.isFile())) {
      // The timeout is as for a folder read (t870): a hung .gitignore (a network disk) held the walk past dirMs and walkMs. If it hangs, the stop is the same as for a folder.
      const ri = readIgnore(path.join(root, rel, '.gitignore'));
      const rules = await within(ri, Math.max(0, Math.min(LIMITS.dirMs, LIMITS.walkMs - (performance.now() - t0))));
      if (rules === HUNG) {
        cut = 'time';
        hung = rel;
        pending = true;
        ri.then(onLate, onLate);
        break;
      }
      if (rules) ignoreFiles++;
      if (rules && rules.length) sets = [...up, { base: slash, rules }];
    }
    for (const e of ents) {
      if (stop()) break;
      if (seen >= LIMITS.walkMax) {
        cut = 'max';
        break;
      }
      seen++;
      const r = rel ? path.join(rel, e.name) : e.name;
      const dir = e.isDirectory();
      if (dir && SKIP.has(e.name)) continue;
      if ((dir || e.isFile()) && sets.length && ignoredBy(sets, slash ? `${slash}/${e.name}` : e.name, dir)) {
        ignored++;
        continue;
      }
      if (dir) {
        queue.push({ rel: r, sets });
        await visit(r, e.name, true);
      } else if (e.isFile()) await visit(r, e.name, false);
    }
  }
  return { seen, cut, hung, pending, missing, ignoreFiles, ignored };
}

/**
 * The files of a git folder without the ignored ones (.gitignore): git ls-files gives tracked and new files. Orca searches the same way (ripgrep also reads .gitignore).
 * A measurement of 21.10: in the folder D:\TERMINALUS a walk sees 91 thousand entries, and git 80 thousand in 1.3-1.5 s (12.9 thousand of them tracked).
 * out is the paths separated by a zero byte, with "/" as the path separator;
 * why is the reason there is no list: the folder is not in git, git was not found, did not answer within GIT_MS, or crashed;
 * 'untrusted': the person has not trusted the folder, so git was not started
 */
function gitFiles(
  root: string,
): Promise<{ out: string } | { why: 'notRepo' | 'noGit' | 'timeout' | 'error' | 'untrusted' }> {
  // -x node_modules: an untracked node_modules without .gitignore is otherwise walked by git entirely (probe t454: 5050 paths instead of 50), and then we throw it away.
  // With -x git does not enter such a folder. Tracked files under it (in the index) are not removed by -x; entriesOf cuts them off.
  const skip = [...SKIP].flatMap((s) => ['-x', s]);
  return new Promise((resolve) => {
    execTree(
      'git',
      ['--no-optional-locks', '-C', root, 'ls-files', '-z', '--cached', '--others', '--exclude-standard', ...skip],
      {
        timeout: GIT_MS,
        windowsHide: true,
        maxBuffer: 256 * 1024 * 1024,
        env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C' },
      },
      (err, stdout, stderr) => {
        if (!err) return resolve({ out: String(stdout) });
        if (isUntrusted(err)) return resolve({ why: 'untrusted' });
        if (err.code === 'ENOENT') return resolve({ why: 'noGit' });
        if (err.killed) return resolve({ why: 'timeout' });
        resolve({ why: /not a git repository/i.test(String(stderr)) ? 'notRepo' : 'error' });
      },
    );
  });
}

/** Yield the event loop: parsing a list of tens of thousands of paths must not hold the main process for long. */
const breathe = () => new Promise((r) => setImmediate(r));

/**
 * The project's files and folders. In a git folder, from git ls-files (folders come from the file paths), otherwise a walk without SKIP.
 * cancelled: the thread was stopped (the window closed), and the walk ends
 * o: onLate is as for walk
 * gitignore means the list took .gitignore into account: from git, or the walk read at least one .gitignore (t853); noIgnore is why not
 * (empty means git answered with an empty list: the folder is in someone else's .gitignore, or an empty repository); missing means the project folder does not exist (t854); ignored is how many entries .gitignore removed during the walk;
 * cut means the walk stopped at a limit and the list is incomplete; hung is the folder that did not answer within LIMITS.dirMs;
 * pending means an abandoned read has not returned yet (onLate will come)
 */
async function entriesOf(
  root: string,
  cancelled: () => boolean = () => false,
  o: { onLate?: () => void } = {},
): Promise<{
  entries: { rel: string; dir: boolean }[];
  git: boolean;
  gitignore: boolean;
  noIgnore?: 'notRepo' | 'noGit' | 'timeout' | 'error' | 'untrusted' | 'empty';
  missing?: boolean;
  ignored?: number;
  cut?: 'max' | 'time' | null;
  seen?: number;
  hung?: string | null;
  pending?: boolean;
  stages: Record<string, number>;
}> {
  // The list stages (t585): git ls-files, path parsing, lstat of folders (looking for links); without git, a walk.
  let t = performance.now();
  const lap = () => {
    const n = performance.now();
    const d = Math.round(n - t);
    t = n;
    return d;
  };
  const g = await gitFiles(root);
  const stages = { git: lap(), parse: 0, links: 0, walk: 0 };
  const all = 'out' in g ? g.out.split('\0') : [];
  // The limit of entries from git (t1195, d189): the rest is dropped, and the list is marked incomplete (cut 'max').
  const capped = all.length > LIMITS.gitMax;
  if (capped) all.length = LIMITS.gitMax;
  // An empty list means the project folder is inside someone else's repository and is listed in its .gitignore (or an empty repository): then a walk.
  if (all.some(Boolean)) {
    let files: string[] = [];
    let dirs = new Set<string>();
    const seen = new Set();
    for (let i = 0; i < all.length; i++) {
      if (i % 4000 === 3999) await breathe();
      // i is inside the list.
      const f = path.sep === '/' ? all[i]! : all[i]!.replace(/\//g, path.sep);
      // Duplicates (a merge conflict) go once. A node_modules not listed in .gitignore is given by git as new files, and we skip it, like the walk does.
      if (!f || seen.has(f) || f.split(path.sep).some((x) => SKIP.has(x))) continue;
      seen.add(f);
      files.push(f);
      for (let d = path.dirname(f); d !== '.' && !dirs.has(d); d = path.dirname(d)) dirs.add(d);
    }
    // A link folder (junction, symlink): on Windows git lists the files behind it as new (checked: jump\s.txt from a folder outside).
    // We throw out such folders and everything under them, like the walk does. There are several times fewer folders in the list than files, so lstat on them is cheap.
    // A link to a file is also listed by git; whoever reads the file cuts it off (lstat before reading): an lstat of every file here would be an extra pass over the disk.
    stages.parse = lap();
    const links = new Set();
    const ds = [...dirs];
    // A timeout on every lstat (t870): one hung folder held the whole list. If it hangs, there is no list, as for a hung folder of the walk: cut 'time', pending, onLate.
    // Hung folders cannot be skipped: we do not know whether it is a link, and the files behind it could be outside the project.
    // One at a time and not in a batch (t481): a batch under a hung folder took all the libuv pool threads (the probe made 9 hanging calls at once), and the disk of all windows stalled.
    // The cost is 0.3 s per 6 thousand folders of D:\TERMINALUS instead of 0.05 s (spikes\t481-one\cost.js).
    for (let i = 0; i < ds.length; i++) {
      if (i % 256 === 255) {
        if (cancelled()) return { entries: [], git: true, gitignore: true, cut: null, seen: i, stages };
        await breathe();
      }
      const d = ds[i]!;
      const one = fs.promises.lstat(path.join(root, d)).then(
        (st) => {
          if (st.isSymbolicLink()) links.add(d);
        },
        () => {},
      );
      if ((await within(one)) === HUNG) {
        void one.then(() => (o.onLate || (() => {}))());
        return { entries: [], git: true, gitignore: true, cut: 'time', seen: i, hung: d, pending: true, stages };
      }
    }
    if (links.size) {
      const under = (f: string) => {
        for (let d = path.dirname(f); d !== '.'; d = path.dirname(d)) if (links.has(d)) return true;
        return false;
      };
      files = files.filter((f) => !under(f));
      dirs = new Set([...dirs].filter((d) => !links.has(d) && !under(d)));
    }
    stages.links = lap();
    return {
      entries: [...[...dirs].map((rel) => ({ rel, dir: true })), ...files.map((rel) => ({ rel, dir: false }))],
      git: true,
      gitignore: true,
      stages,
      ...(capped ? { cut: 'max' as const, seen: LIMITS.gitMax } : {}),
    };
  }
  const entries: { rel: string; dir: boolean }[] = [];
  const w = await walk(
    root,
    (rel, _name, dir) => {
      entries.push({ rel, dir });
    },
    cancelled,
    o.onLate,
    { ignore: true },
  );
  stages.walk = lap();
  // If the walk read at least one .gitignore, the list took it into account. If there is none, the reason for "not taken into account" is the same as for git, so it shows why there is no list from git.
  const ign = w.ignoreFiles > 0;
  return {
    entries,
    git: false,
    gitignore: ign,
    ...(ign ? {} : { noIgnore: 'why' in g ? g.why : 'empty' }),
    ...(w.missing ? { missing: true } : {}),
    ignored: w.ignored,
    cut: w.cut,
    seen: w.seen,
    hung: w.hung,
    pending: w.pending,
    stages,
  };
}

/**
 * entriesOf for the code map (t870): if a folder did not answer (pending), a hungError is thrown. The map would take an incomplete list for a complete one, and files would vanish from the map.
 */
async function entriesOrHang(root: string, stop: () => boolean) {
  let back: () => void = () => {};
  const late = new Promise((r) => {
    back = () => r(undefined);
  });
  const list = await entriesOf(root, stop, { onLate: () => back() });
  if (list.pending) throw hungError(`папка ${path.join(root, list.hung || '')}`, late);
  return list;
}

export { entriesOf, entriesOrHang, walk, gitFiles, within, hungError, HUNG, SKIP, LIMITS, GIT_MS };
