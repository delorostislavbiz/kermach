// One round of the copies poll of the Projects window (main/projects-window.ts syncCopies, t1179): copies made or
// removed without a window. Taken out of the window's module so that the round runs in a test without Electron; what
// it reads and writes comes in `io`, the window gives the real ones.
import path from 'path';
import { isUntrusted } from './find-program.ts';

/** A project of the list as the poll needs it. */
export type PollProject = { id: string; path: string };

/** A copy git lists for a project (main/worktree.ts copies). */
export type ListedCopy = { path: string; branch: string; missing: boolean };

export type PollIo<P extends PollProject> = {
  /** The list's projects now (the poll walks a copy of it). */
  projects: () => readonly P[];
  /** The mtime of the project's .git\worktrees, 0 when there is no folder. */
  stamp: (dir: string) => number;
  /** Whether the folder is there (main/dir-alive.ts ok) and whether it is a network folder (isNet). */
  ok: (dir: string) => boolean;
  isNet: (dir: string) => boolean;
  /** git worktree list of the project with its kermach/… copies; null when git did not answer. Throws Untrusted when the project is not trusted. */
  copies: (main: string) => Promise<readonly ListedCopy[] | null>;
  /** The "<Project>-copies" folder of the project (the Russian suffix). */
  root: (main: string) => string;
  /** Puts a copy git lists into the list, with its journal line. */
  add: (main: P, w: ListedCopy) => void;
  /** Takes a copy whose folder is gone out of the list, with its journal line. */
  drop: (main: P, copy: P) => void;
  /** The ids the window's handlers work on now: a project being copied (projects:copy) and a copy being removed (projects:removeCopy). */
  busy: ReadonlySet<string>;
};

/** project path to the mtime of .git\worktrees seen last (0 means no folder) */
export type Seen = Map<string, number>;

/** The mark of a project left to a handler: no mtime equals it, so the next round looks again. */
const AGAIN = -1;

const key = (p: string): string => (process.platform === 'win32' ? path.resolve(p).toLowerCase() : path.resolve(p));

/**
 * A copy the program itself made for a card of the roadmap (main/pilot-copies.ts). There may be ten of them in a night, and none is a project of the
 * person, so they do not come into the list. The whole form of the name and not its beginning: copies of a project named pilot are pilot-<date>-<time>.
 */
export const isPilot = (name: string): boolean => /^pilot-t\d{1,6}-\d{1,9}$/.test(name);

/** One round: true when the list changed. */
export async function pollCopies<P extends PollProject>(io: PollIo<P>, seen: Seen): Promise<boolean> {
  let any = false;
  for (const main of io.projects().slice()) {
    // A network folder that does not answer: statSync of .git\worktrees would hold all windows for 21 s on every round (t1300).
    if (!io.ok(main.path)) continue;
    const t = io.stamp(main.path);
    const was = seen.get(main.path);
    // The first look without a worktrees folder means no copies, and we do not call git.
    if (t === was || (was === undefined && !t)) continue;
    // projects:copy of this project is at work (D-028): git worktree add may not have finished, and the handler puts
    // the copy in the list itself. The mtime is not kept, so the round after the handler lists the copies.
    if (io.busy.has(main.id)) {
      seen.set(main.path, AGAIN);
      continue;
    }
    seen.set(main.path, t);
    let list: readonly ListedCopy[] | null;
    try {
      list = await io.copies(main.path);
    } catch (e) {
      if (!isUntrusted(e)) throw e;
      // Without a word: the window asks the person. Looked at again, for the copies to come once the answer is yes.
      seen.set(main.path, AGAIN);
      continue;
    }
    if (!list) continue;
    const root = io.root(main.path);
    const inRoot = (p: string) => key(path.dirname(p)) === key(root);
    // The handlers may have started while git answered: what they work on is left to them, and looked at again.
    let again = io.busy.has(main.id);
    if (!again)
      for (const w of list) {
        // By path and not by id: a project's id is not always the sha1 of the path (an import from Orca, a hand-edited projects.json).
        if (
          w.missing ||
          !inRoot(w.path) ||
          isPilot(path.basename(w.path)) ||
          io.projects().some((p) => key(p.path) === key(w.path))
        )
          continue;
        io.add(main, w);
        any = true;
      }
    for (const p of io.projects().slice()) {
      // A network folder that does not answer is not "deleted": ok() does not know and does not wait, so we leave such a copy alone (t1300).
      if (!inRoot(p.path) || io.ok(p.path) || io.isNet(p.path)) continue;
      // projects:removeCopy of this copy is at work (D-028): its folder is gone before the handler takes it out of the
      // list and writes «удалена копия …». If the handler gives up, the next round drops it here.
      if (io.busy.has(p.id)) {
        again = true;
        continue;
      }
      io.drop(main, p);
      any = true;
    }
    if (again) seen.set(main.path, AGAIN);
  }
  return any;
}
