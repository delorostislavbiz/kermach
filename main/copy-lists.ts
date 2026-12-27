// The lists of cards (checklist.md) in a merge of a copy (worktree.mergeCopy). A card closed from the copy gives the project its list with the
// paths from the project (plugins/roadmap/copy-proofs.js), while the branch has the one with the full paths into the copy, when the agent wrote
// such. These are one list and not two edits of one file, so the merge takes the one of the project. The paths may be written through a link the
// project is opened by, while the merge knows the real path of the copy from git: localWords knows both.
import * as worktree from './worktree.ts';

/** What this module needs of the disk; the live one is adapters/node/temp-folders.ts. */
export type TempFolders = {
  /** A new empty folder among the temporary files of the system: its path. An error of the system when it cannot be made. */
  make: (prefix: string) => string;
  /** Removes it with all in it; what the system does not give up stays, without an error. */
  drop: (dir: string) => void;
};
const temp = (): TempFolders =>
  (require('./adapters/node/temp-folders') as typeof import('./adapters/node/temp-folders.ts')).tempFolders;

const LIST = /^\.kermach\/proofs\/[a-z]+\d+\/checklist\.md$/i;

/** A file as `git update-index --cacheinfo` takes it: the mode, the object and the path. */
type Entry = string;

/** The lists the project has with the paths of the copy made its own, as they are in the folder of the project. */
async function closedLists(main: string, theirs: string, wtree: string, copy: string): Promise<Entry[]> {
  const r = await worktree.git(
    ['diff-tree', '-r', '-z', '--diff-filter=M', wtree, `${theirs}^{tree}`, '--', '.kermach/proofs'],
    main,
  );
  if (r.code !== 0) return [];
  const found: Entry[] = [];
  const list = worktree.zList(r.out);
  for (let i = 0; i + 1 < list.length; i += 2) {
    const m = /^:(\d+) \d+ ([0-9a-f]+) ([0-9a-f]+) M$/.exec(list[i]!);
    const f = list[i + 1]!;
    if (!m || !LIST.test(f)) continue;
    const [own, its] = await Promise.all([m[2]!, m[3]!].map((id) => worktree.git(['cat-file', 'blob', id], main)));
    const { localWords } = require('../plugins/roadmap/copy-proofs.js') as {
      localWords: (text: string, copy: string) => string;
    };
    if (own!.code === 0 && its!.code === 0 && localWords(its!.out, copy) === own!.out)
      found.push(`${m[1]},${m[2]},${f}`);
  }
  return found;
}

/** A commit on top of this one with these files in it; no branch gets it. */
async function commitWith(main: string, commit: string, entries: Entry[]): Promise<string | { error: string }> {
  const tmp = temp().make('kermach-lists-');
  try {
    const env = { GIT_INDEX_FILE: `${tmp}/index` };
    const who = {
      GIT_AUTHOR_NAME: 'Kermach',
      GIT_AUTHOR_EMAIL: 'copy@kermach.local',
      GIT_COMMITTER_NAME: 'Kermach',
      GIT_COMMITTER_EMAIL: 'copy@kermach.local',
    };
    const steps = [['read-tree', commit]];
    for (let i = 0; i < entries.length; i += 50)
      steps.push(['update-index', '--add', ...entries.slice(i, i + 50).flatMap((x) => ['--cacheinfo', x])]);
    steps.push(['write-tree']);
    let tree = '';
    for (const args of steps) {
      const r = await worktree.git(args, main, env);
      if (r.code !== 0) return { error: `git ${args[0]}: ${worktree.failText(r)}` };
      tree = r.out.trim();
    }
    const args = ['commit-tree', tree, '-p', commit, '-m', 'Kermach: the lists of the closed cards, as in the project'];
    const c = await worktree.git(['-c', 'commit.gpgsign=false', ...args], main, who);
    return c.code === 0 ? c.out.trim() : { error: `git commit-tree: ${worktree.failText(c)}` };
  } finally {
    temp().drop(tmp);
  }
}

/**
 * The two sides of a merge with the lists of the closed cards the same in both, so that they are neither a conflict nor an unsaved edit of the
 * person. No such list, or the person has changed it since: the sides as they were.
 * @param main the project @param ours its commit @param theirs the commit of the copy @param wtree the tree of the project folder (workTree) @param copy the folder of the copy, it may be gone
 */
export async function sides(
  main: string,
  ours: string,
  theirs: string,
  wtree: string,
  copy: string,
): Promise<{ ours: string; theirs: string } | { error: string }> {
  const entries = await closedLists(main, theirs, wtree, copy);
  if (!entries.length) return { ours, theirs };
  try {
    const a = await commitWith(main, ours, entries);
    if (typeof a !== 'string') return a;
    const b = await commitWith(main, theirs, entries);
    return typeof b === 'string' ? { ours: a, theirs: b } : b;
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}
