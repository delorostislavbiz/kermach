// The copies poll of the Projects window (main/copies-poll.ts, main/projects-window.ts syncCopies) against the window's
// own handlers (divergence: D-028). A round that comes while projects:removeCopy removes a copy, after its folder is
// gone and before the handler takes it out of the list, left the copy to the poll: the poll dropped it with «копия …
// удалена без окна» instead of the handler's «удалена копия …» (CI of #80). A round that comes while projects:copy is
// in `git worktree add` saw no copy yet and kept the mtime, so the poll never listed the copy again (CI of #67: the
// «copies list» set without rev-list and status). Now the poll leaves a project or copy the handlers work on and looks
// at it again on the next round; with no handler at work it does what 1.1.1 did.
import '../unit/test-names.ts';
import path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { pollCopies, type ListedCopy, type PollProject, type Seen } from '../../main/copies-poll.ts';

const MAIN = path.resolve('/w/alpha');
const ROOT = path.resolve('/w/alpha-копии');
const COPY = path.join(ROOT, 'alpha-1');

/** A world of folders and git: the poll's io over it, and what the poll did. */
function world() {
  const list: PollProject[] = [{ id: 'main', path: MAIN }];
  const folders = new Set([MAIN]);
  const busy = new Set<string>();
  let stamp = 0;
  let listed: ListedCopy[] = [];
  const did: string[] = [];
  let lists = 0;
  /** When set, git answers only after the test calls it: the round is held inside its await. */
  let hold: ((go: () => void) => void) | null = null;
  const io = {
    projects: () => list,
    stamp: (dir: string) => (dir === MAIN ? stamp : 0),
    ok: (dir: string) => folders.has(dir),
    isNet: () => false,
    copies: async () => {
      lists++;
      const now = listed.slice();
      if (hold) {
        const h = hold;
        hold = null;
        await new Promise<void>((go) => h(go));
      }
      return now;
    },
    root: () => ROOT,
    add: (_m: PollProject, w: ListedCopy) => {
      list.push({ id: 'copy', path: w.path });
      did.push(`создана без окна: ${w.path}`);
    },
    drop: (_m: PollProject, p: PollProject) => {
      list.splice(list.indexOf(p), 1);
      did.push(`удалена без окна: ${p.path}`);
    },
    busy,
  };
  const seen: Seen = new Map();
  return {
    list,
    folders,
    busy,
    did,
    seen,
    get lists() {
      return lists;
    },
    round: () => pollCopies(io, seen),
    /** git worktree add: the folder, the worktrees entry (a new mtime), git lists the copy. */
    made(at: number) {
      folders.add(COPY);
      stamp = at;
      listed = [{ path: COPY, branch: 'kermach/alpha-1', missing: false }];
    },
    /** worktree.remove: the folder is renamed away and pruned (a new mtime), git lists no copy. */
    gone(at: number) {
      folders.delete(COPY);
      stamp = at;
      listed = [];
    },
    /** git worktree add still at work: the worktrees entry is there, git does not list the copy yet. */
    notListed() {
      listed = [];
    },
    holdNext(h: (go: () => void) => void) {
      hold = h;
    },
  };
}

/** A world with the copy made and listed by the window's handler, and the poll's first rounds behind it. */
async function withCopy() {
  const w = world();
  await w.round();
  w.made(100);
  w.list.push({ id: 'copy', path: COPY });
  await w.round();
  expect(w.did).toEqual([]);
  return w;
}

describe('the copies poll beside the window handlers (main/copies-poll.ts)', () => {
  it('without a handler at work: a copy made without a window is added, a copy whose folder is gone is dropped', async () => {
    const w = world();
    await w.round();
    expect(w.lists).toBe(0);
    w.made(100);
    expect(await w.round()).toBe(true);
    expect(w.did).toEqual([`создана без окна: ${COPY}`]);
    // The same mtime: git is not called again.
    expect(await w.round()).toBe(false);
    expect(w.lists).toBe(1);
    w.gone(200);
    expect(await w.round()).toBe(true);
    expect(w.did).toEqual([`создана без окна: ${COPY}`, `удалена без окна: ${COPY}`]);
    expect(w.lists).toBe(2);
  });

  it('a round between the folder removed and the list updated by projects:removeCopy leaves the copy to the handler', async () => {
    const w = await withCopy();
    // projects:removeCopy: the copy is marked, worktree.remove takes the folder away.
    w.busy.add('copy');
    w.gone(200);
    expect(await w.round()).toBe(false);
    expect(w.did).toEqual([]);
    expect(w.list.map((p) => p.id)).toEqual(['main', 'copy']);
    // The handler takes it out of the list and writes its own line; the next round finds nothing to do.
    w.list.splice(1, 1);
    w.busy.delete('copy');
    expect(await w.round()).toBe(false);
    expect(w.did).toEqual([]);
  });

  it('a round that started before projects:removeCopy and gets git back after the folder is gone leaves the copy too', async () => {
    const w = await withCopy();
    let go = () => {};
    w.holdNext((g) => (go = g));
    w.gone(200);
    const r = w.round();
    await new Promise((s) => setImmediate(s));
    w.busy.add('copy');
    go();
    expect(await r).toBe(false);
    expect(w.did).toEqual([]);
  });

  it('a removal that gives up after the folder is gone: the next round drops the copy, with the same mtime', async () => {
    const w = await withCopy();
    w.busy.add('copy');
    w.gone(200);
    await w.round();
    w.busy.delete('copy');
    expect(await w.round()).toBe(true);
    expect(w.did).toEqual([`удалена без окна: ${COPY}`]);
  });

  it('a round inside projects:copy (git worktree add not done) is looked at again after the handler', async () => {
    const w = world();
    await w.round();
    // projects:copy: the project is marked; git worktree add made the worktrees entry, git does not list the copy yet.
    w.busy.add('main');
    w.made(100);
    w.notListed();
    await w.round();
    // git worktree add is done; the handler copies the files outside git, puts the copy in the list and lets the
    // project go. .git\worktrees keeps its mtime from here on.
    w.made(100);
    await w.round();
    w.list.push({ id: 'copy', path: COPY });
    w.busy.delete('main');
    const before = w.lists;
    await w.round();
    // git lists the copy once after the handler (its rev-list and status), as when the poll came after the handler.
    expect(w.lists).toBe(before + 1);
    await w.round();
    expect(w.lists).toBe(before + 1);
    expect(w.did).toEqual([]);
  });

  it('a round inside projects:copy after git listed the copy does not add it: the handler does, with its own line', async () => {
    const w = world();
    await w.round();
    w.busy.add('main');
    w.made(100);
    expect(await w.round()).toBe(false);
    expect(w.did).toEqual([]);
    w.list.push({ id: 'copy', path: COPY });
    w.busy.delete('main');
    expect(await w.round()).toBe(false);
    expect(w.did).toEqual([]);
  });
});

describe('the copies the program makes for the cards of the roadmap', () => {
  /** One round over copies that were made without a window; the names of those that came into the list. */
  async function listed(project: string, ...names: string[]) {
    const main = path.resolve('/w', project);
    const root = `${main}-копии`;
    const list: PollProject[] = [{ id: 'main', path: main }];
    const copies = names.map((n) => ({ path: path.join(root, n), branch: `kermach/${n}`, missing: false }));
    const io = {
      projects: () => list,
      stamp: () => 100,
      ok: () => true,
      isNet: () => false,
      copies: async () => copies,
      root: () => root,
      add: (_m: PollProject, w: ListedCopy) => void list.push({ id: w.path, path: w.path }),
      drop: () => {},
      busy: new Set<string>(),
    };
    const any = await pollCopies(io, new Map());
    expect(any).toBe(list.length > 1);
    return list.slice(1).map((p) => path.basename(p.path));
  }

  it('do not come into the list, any others do', async () => {
    expect(await listed('alpha', 'pilot-t12-1')).toEqual([]);
    const others = [
      'alpha-1226-0540',
      'auto-a-1-r1',
      'credits-c1',
      't12',
      'my-pilot-t12-1',
      'pilot-light',
      'pilot-t12',
    ];
    expect(await listed('alpha', 'pilot-t1-1', ...others, 'pilot-t123456-20')).toEqual(others);
  });

  it('a project that is itself named pilot: its copies have a date in the name, not a card', async () => {
    const names = ['pilot-1226-0540', 'pilot-1226-0540-2'];
    expect(await listed('pilot', ...names)).toEqual(names);
  });
});

describe('a project the person has not trusted', () => {
  it('is passed by in every round without a word, and its copies come once the answer is yes', async () => {
    let trusted = false;
    let asked = 0;
    const list: PollProject[] = [{ id: 'main', path: MAIN }];
    const io = {
      projects: () => list,
      stamp: (dir: string) => (dir === MAIN ? 100 : 0),
      ok: () => true,
      isNet: () => false,
      copies: async () => {
        asked++;
        if (!trusted) throw Object.assign(new Error('not trusted'), { code: 'UNTRUSTED' });
        return [{ path: COPY, branch: 'kermach/alpha-1', missing: false }];
      },
      root: () => ROOT,
      add: (_m: PollProject, w: ListedCopy) => void list.push({ id: w.path, path: w.path }),
      drop: () => {
        throw new Error('a copy is not dropped');
      },
      busy: new Set<string>(),
    };
    const seen: Seen = new Map();
    // A round that throws is a line of the journal (main/projects-window.ts).
    for (let i = 1; i <= 3; i++) {
      expect(await pollCopies(io, seen)).toBe(false);
      expect(asked).toBe(i);
    }
    trusted = true;
    expect(await pollCopies(io, seen)).toBe(true);
    expect(list.map((p) => p.path)).toEqual([MAIN, COPY]);
    // From here on by the time of the folder, as before.
    await pollCopies(io, seen);
    expect(asked).toBe(4);
  });

  it('another failure is no refusal: it goes on to the journal', async () => {
    const io = {
      projects: () => [{ id: 'main', path: MAIN }],
      stamp: () => 100,
      ok: () => true,
      isNet: () => false,
      copies: () => Promise.reject(new Error('broken')),
      root: () => ROOT,
      add: () => {},
      drop: () => {},
      busy: new Set<string>(),
    };
    await expect(pollCopies(io, new Map())).rejects.toThrow('broken');
  });
});
