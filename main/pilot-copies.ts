// The copies the program makes for the cards of the roadmap when no person is by: the name of a copy and the four checks around it.
// The copy itself is worktree.create with fromHead. Its .gitignore is the one of the last commit, while the settings files are chosen by the
// .gitignore of the project as it is now, so a line that is not committed lets .env or node_modules into the history. In the order of the caller:
// 1. beforeCopy in the project, before every copy; 2. seenInCopy in the copy that is just made; 3. seenInCopy once more after the preparation;
// 4. beforeRecord, before the edits of the copy are recorded (worktree.saveCopy).
// Every function gives { error } when git did not answer or was not started (untrusted): that is no «nothing found».
// The text of an error is the technical one, for the journal; what a person is told about it is up to the caller.
import path from 'node:path';
import { isPilot } from './copies-poll.ts';
import * as worktree from './worktree.ts';

/** How many files and folders beforeCopy looks through in the folders ignored whole. */
const LOOK_MAX = 50000;

/** What this module needs of the disk; the live one is adapters/node/folders.ts. */
export type Folders = {
  /** What is in a folder; a link is not a folder. An error of the system when it cannot be read. */
  list: (dir: string) => Promise<{ name: string; folder: boolean }[]>;
  /** The size of a file that can be read; null for a folder, for a file that is not there and for one the system does not let read. */
  size: (file: string) => Promise<number | null>;
};
const disk = (): Folders => (require('./adapters/node/folders') as typeof import('./adapters/node/folders.ts')).folders;

const uniq = (list: string[]) => [...new Set(list)];

/** Records of git output with -z, or the reason there are none. @param {string} dir @param {string[]} args */
async function ask(dir: string, args: string[]): Promise<string[] | { error: string }> {
  const r = await worktree.git(args, dir);
  if (r.nogit) return { error: worktree.noGitText() };
  return r.code === 0 ? worktree.zList(r.out) : { error: `git ${args[0]}: ${worktree.failText(r)}` };
}

/** What differs from the last commit among the files under git and in the index: the letter of git and the path. @param {string} dir */
async function changedIn(dir: string): Promise<{ how: string; f: string }[] | { error: string }> {
  const r = await ask(dir, ['diff', '--name-status', '--no-renames', '-z', 'HEAD']);
  if ('error' in r) return r;
  const res: { how: string; f: string }[] = [];
  for (let i = 0; i + 1 < r.length; i += 2) res.push({ how: r[i]!, f: r[i + 1]! });
  return res;
}

/**
 * The settings files in the folders git ignores whole. A link inside them is not followed, node_modules is not entered. Another repository is not
 * entered either, but its folder counts as not read: secrets/ may be a repository of its own, and its .env does not come to the copy.
 * A folder of the list can itself be a junction (git on Windows gives it as a folder): it is looked through as any other.
 * @param {string} dir @param {string[]} folders with a slash at the end @param {(f: string) => string} inMade madeFolders @param {number} limit
 * @returns {Promise<{ found: string[], unread: string[] }>} unread: the folders of the list that were not read to the end
 */
async function lookInto(dir: string, folders: string[], inMade: (f: string) => string, limit: number) {
  const found: string[] = [];
  const unread = new Set<string>();
  let left = limit;
  // By levels: what lies near the root is seen first.
  let level = folders.map((f) => ({ top: f, at: f }));
  while (level.length) {
    const next: typeof level = [];
    for (const { top, at } of level) {
      if (inMade(at)) continue;
      if (left <= 0) {
        unread.add(top);
        continue;
      }
      try {
        const inside = await disk().list(path.join(dir, at));
        left -= inside.length;
        if (inside.some((x) => x.name === '.git')) {
          unread.add(top);
          continue;
        }
        for (const x of inside)
          if (x.folder) next.push({ top, at: `${at}${x.name}/` });
          else if (worktree.isSecret(x.name)) found.push(at + x.name);
      } catch {
        unread.add(top);
      }
    }
    level = next;
  }
  return { found, unread: [...unread] };
}

/** What git ignores: files, and a folder ignored whole as one line with a slash. As worktree.extras asks. */
const LIST_IGNORED = ['ls-files', '--others', '--ignored', '--exclude-standard', '--directory', '-z'];

/** Those of the files worktree.create brings into a copy: settings files, not too large each and together. @param {string} dir @param {string[]} files */
async function broughtOf(dir: string, files: string[]): Promise<Set<string>> {
  const res = new Set<string>();
  let total = 0;
  for (const f of files.filter(worktree.isBrought)) {
    const size = await disk().size(path.join(dir, f));
    // null: create cannot read it either.
    if (size === null || size > worktree.MAX_COPY_BYTES || total + size > worktree.MAX_TOTAL_BYTES) continue;
    res.add(f);
    total += size;
  }
  return res;
}

/**
 * The first check: the project, before a copy is made from its last commit. fresh and ignore are a reason not to begin, apart and unread are to be told.
 * fresh: settings files outside git that git does not ignore. They would not be in the copy, and what needs them fails there.
 * ignore: every .gitignore that is not as in the last commit. The copy has the committed one, and git would see there what is hidden here.
 * apart: ignored settings files a copy does not get: in a folder ignored whole (secrets/), or too large.
 * unread: folders ignored whole that were not looked through to the end, also because another repository is there.
 * @param {string} project the project folder
 * @param {{ made?: string[], limit?: number }} [opt] made: the folders the preparation makes anew (build), nothing is looked for there
 */
export const beforeCopy = worktree.told(async function beforeCopy(
  project: string,
  opt: { made?: string[]; limit?: number } = {},
): Promise<{ fresh: string[]; ignore: string[]; apart: string[]; unread: string[] } | { error: string }> {
  // Every file, not a new folder in one line: .env inside of it has to be seen.
  const others = await ask(project, ['ls-files', '--others', '--exclude-standard', '-z']);
  if ('error' in others) return others;
  const changed = await changedIn(project);
  if ('error' in changed) return changed;
  const ignored = await ask(project, LIST_IGNORED);
  if ('error' in ignored) return ignored;
  const added = changed.filter((x) => x.how === 'A').map((x) => x.f);
  const files = await worktree.extras(project);
  const got = await broughtOf(project, files);
  const inside = await lookInto(
    project,
    ignored.filter((f) => f.endsWith('/')),
    // No files under git to ask about: git does not ignore a folder that has them whole.
    worktree.madeFolders(opt.made || [], []),
    opt.limit ?? LOOK_MAX,
  );
  return {
    fresh: uniq([...others, ...added]).filter(worktree.isSecret),
    ignore: uniq([...others, ...changed.map((x) => x.f)]).filter(
      (f) => path.posix.basename(f).toLowerCase() === '.gitignore',
    ),
    // A folder where every file is ignored by its name is listed too, along with the files; those a copy gets.
    apart: uniq([...files.filter(worktree.isSecret), ...inside.found]).filter((f) => !got.has(f)),
    unread: inside.unread,
  };
});

/**
 * The second and the third check: what git sees in a copy nobody has worked in yet. It has to be nothing: the program records everything git sees.
 * A new folder is one line with a slash. Not `git status`: it hides new files when the settings of the person say so.
 * @param {string} copy the copy folder
 */
export const seenInCopy = worktree.told(async function seenInCopy(
  copy: string,
): Promise<{ files: string[] } | { error: string }> {
  const others = await ask(copy, [
    'ls-files',
    '--others',
    '--exclude-standard',
    '--directory',
    '--no-empty-directory',
    '-z',
  ]);
  if ('error' in others) return others;
  const changed = await changedIn(copy);
  if ('error' in changed) return changed;
  return { files: uniq([...others, ...changed.map((x) => x.f)]) };
});

/**
 * The fourth check: what must not be recorded, seen by git in the copy or already in one of its commits, also when a later one took it out: a merge
 * brings every commit. Anything here means that nothing is recorded or merged, and the copy stays.
 * settings: the settings files of the person (worktree.settingsIn), by the list that lies with git's own files of the copy and outlives a restart.
 * made: the folders of the preparation and any node_modules, unless the project has files of them under git. Also a link or a file named node_modules:
 * the line node_modules/ of .gitignore is about folders only.
 * { error, away: true }: the copy is not on the branch create gave it. Its edits would be recorded elsewhere, and the merge would bring the branch
 * nobody has looked at, so this too means that nothing is recorded or merged.
 * @param {string} project the project folder @param {string} copy the copy folder
 * @param {{ made?: string[] }} [opt] made: the folders the preparation put there, as for worktree.remove
 */
export const beforeRecord = worktree.told(async function beforeRecord(
  project: string,
  copy: string,
  opt: { made?: string[] } = {},
): Promise<{ settings: string[]; made: string[] } | { error: string; away?: true }> {
  const H = await ask(project, ['rev-parse', '--verify', 'HEAD']);
  if ('error' in H) return H;
  const B = await ask(copy, ['rev-parse', '--verify', 'HEAD']);
  if ('error' in B) return B;
  const at = await ask(copy, ['rev-parse', '--symbolic-full-name', 'HEAD']);
  if ('error' in at) return at;
  const branch = `kermach/${path.basename(copy)}`;
  if (at.join('').trim() !== `refs/heads/${branch}`)
    return { error: `the copy is not on its branch ${branch}: ${at.join('').trim()}`, away: true };
  const [h, b] = [H.join('').trim(), B.join('').trim()];
  const s = await worktree.settingsIn(project, project, h, b, copy);
  if ('error' in s) return s;
  const seen = await ask(copy, ['ls-files', '--cached', '--others', '--exclude-standard', '-z']);
  if ('error' in seen) return seen;
  const written = await worktree.logOf(project, [`${h}..${b}`]);
  if ('error' in written) return written;
  const known = await worktree.knownTo(project, h, b);
  if ('error' in known) return known;
  const inMade = worktree.madeFolders(opt.made || [], known);
  const asLink = (f: string) => (path.posix.basename(f) === 'node_modules' && !known.has(f) ? f : '');
  return {
    settings: uniq([...s.recorded, ...s.seen]),
    made: uniq([...seen, ...written.keys()].map((f) => inMade(f) || asLink(f)).filter(Boolean)),
  };
});

/**
 * The name for a new copy of a card, pilot-<card>-<number>: one more than the greatest number among the folders of the copies, the branches and the
 * records of the caller. A branch without a folder counts: there is work in it that is not merged. If create still answers taken, ask again.
 * @param {string} project the project folder @param {string} card t12 @param {string[]} [used] the names in the records of the caller
 */
export const nextPilot = worktree.told(async function nextPilot(
  project: string,
  card: string,
  used: string[] = [],
): Promise<{ name: string } | { error: string }> {
  if (!isPilot(`pilot-${card}-1`)) throw new Error(`not a card: ${card}`);
  const refs = await ask(project, ['for-each-ref', '--format=%(refname:lstrip=3)%00', 'refs/heads/kermach/']);
  if ('error' in refs) return refs;
  let folders: string[] = [];
  try {
    folders = (await disk().list(worktree.target(project, new Date(), card).root)).map((x) => x.name);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') return { error: String(e) };
  }
  const start = `pilot-${card}-`;
  const numbers = [...refs.map((x) => x.trim()), ...folders, ...used]
    // Windows takes names in another case for the same.
    .map((x) => x.toLowerCase())
    .filter((x) => isPilot(x) && x.startsWith(start))
    .map((x) => Number(x.slice(start.length)));
  return { name: `${start}${Math.max(0, ...numbers) + 1}` };
});
