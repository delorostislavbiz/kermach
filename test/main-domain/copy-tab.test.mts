// The tab of a card's agent in a copy of the project (main/terminals, the build as the app loads it): the only tab of an
// agent whose folder is outside the project. The core lets it into a folder that git names a copy of this very project,
// and asks again after a restart. What must not open it: a plugin of a person, a mark written into the tab file by hand,
// a link in the place of a copy, a copy of another project, a folder that is a copy no more.
// The repositories are temporary and real, the daemon is a stand-in, the agent is never started.
import '../unit/test-names.ts';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeEach, describe, expect, it } from 'vite-plus/test';
// Stands Electron in before main is loaded.
import './projects-window-harness.ts';

const require = createRequire(import.meta.url);
const { trustFolders } = require('../trusted.cjs');
// The real path: a temporary folder of Windows may come in the short spelling, and git records the long one.
const work = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-copy-tab-')));
afterAll(() => {
  for (const d of [work, String(process.env.KERMACH_DATA)])
    fs.rmSync(d, { recursive: true, force: true, maxRetries: 5 });
});
fs.writeFileSync(
  path.join(work, 'gitconfig'),
  '[user]\n\tname = t\n\temail = t@t\n[core]\n\tautocrlf = false\n[init]\n\tdefaultBranch = main\n',
);
process.env.GIT_CONFIG_GLOBAL = path.join(work, 'gitconfig');
process.env.GIT_CONFIG_NOSYSTEM = '1';
// Conversations of Claude are looked for here, not at the person's.
process.env.CLAUDE_CONFIG_DIR = path.join(work, 'claude');

const terminals = require('../../dist/main/terminals.js') as typeof import('../../main/terminals.ts');
const service = require('../../dist/main/terminals/service.js') as typeof import('../../main/terminals/service.ts');
const spec =
  require('../../dist/main/terminals/launch-spec.js') as typeof import('../../main/terminals/launch-spec.ts');
const shared = require('../../dist/main/terminals/state.js') as typeof import('../../main/terminals/state.ts');
const tabs = require('../../dist/main/tabs.js') as typeof import('../../main/tabs.ts');
const projects = require('../../dist/main/projects.js') as typeof import('../../main/projects.ts');
const worktree = require('../../dist/main/worktree.js') as typeof import('../../main/worktree.ts');
const programs = require('../../dist/main/find-program.js');
// The agent is never the real one: a program that ends at once, and the daemon below does not start it either.
programs.findProgram = () => ({ file: process.execPath, pre: ['-e', '0'] });

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, { cwd, encoding: 'utf8', stdio: 'pipe', windowsHide: true });
type Project = { id: string; path: string };
let count = 0;
/** A project under git with one commit. */
function newProject(): Project {
  const dir = path.join(work, `p${++count}`);
  fs.mkdirSync(path.join(dir, '.kermach', 'roadmap'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'a.js'), 'a\n');
  fs.writeFileSync(path.join(dir, '.kermach', 'roadmap', 'passport.md'), '# P\n');
  git(dir, 'init', '-q');
  trustFolders(process.env.KERMACH_DATA, dir);
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'one');
  return { id: projects.projectId(dir), path: dir };
}
const boardOf = (p: Project) => path.join(p.path, '.kermach', 'roadmap');
async function newCopy(p: Project, name = 't1'): Promise<string> {
  const r = await worktree.create(p.path, { name });
  if ('error' in r) throw new Error(String(r.error));
  return r.path;
}
/** Junctions need no rights on Windows; elsewhere it is a symbolic link. */
const link = (to: string, at: string) => fs.symlinkSync(to, at, 'junction');

/** What the daemon was asked to start, and what it holds. */
let made: any[] = [];
let sessions: any[] = [];
const daemon = {
  hooksSettings: '',
  request: async (cmd: string, a: any) => {
    if (cmd === 'list') return { sessions };
    if (cmd !== 'create') return {};
    made.push(a);
    const session = { ...a, sid: `s${++count}`, pid: 1, createdAt: new Date().toISOString() };
    sessions.push(session);
    return { session };
  },
};
const dataDir = path.join(work, 'data');
const ctx = { dataDir, log: () => {}, daemon: Promise.resolve(daemon) } as any;
beforeEach(() => {
  made = [];
  sessions = [];
  shared.state.ctx = ctx;
  shared.state.client = daemon as any;
  shared.notices.clear();
});

const card = (more: object = {}) => ({
  kind: 'claude',
  args: ['--model', 'sonnet'],
  env: { KERMACH_CARD: 't1' },
  prompt: 'do the card',
  title: 't1',
  ...more,
});
/** The way of the core; before there is one, the only way the program has: a tab with a folder of its own. */
const openCard = async (p: Project, dir: unknown, o: any = card()): Promise<any> => {
  const open = (terminals as any).openCardInCopy;
  return open ? open(p, dir, o) : terminals.openFromPlugin(p, { ...o, cwd: dir }, { core: true });
};
const tabsOf = (p: Project) => tabs.load(dataDir, p.id, () => {}).tabs;
/** The program is started again: the terminals are gone, the only tab of the project is in its file, with `extra` changed by hand. */
function restart(p: Project, extra: (was: any) => any = (x) => x): string {
  const tab = tabsOf(p)[0]!;
  tabs.remove(dataDir, p.id, tab.sid, () => {});
  tabs.add(dataDir, p.id, { ...tab, extra: JSON.stringify(extra(JSON.parse(String(tab.extra)))) }, () => {});
  sessions = [];
  made = [];
  return tab.sid;
}
async function revive(p: Project, sid: string) {
  shared.reviveLeft.set(p.id, new Set([sid]));
  await service.revive(ctx, daemon as any, p, 80, 24);
}
/** The words of the refusal: the folder is no copy, or the tab is not one of a card. */
const NOT_A_COPY = /not a copy of this project|not a copy of the project|не копия этого проекта/i;
const NOT_A_CARD = /only .*card|только .*карт/i;

describe('the tab of a card in a copy of the project', { timeout: 60000 }, () => {
  it('opens in the copy with the model, the card, the board of the project and the first message', async () => {
    const p = newProject();
    const copy = await newCopy(p);
    const r = await openCard(p, copy);
    expect(r.error).toBeUndefined();
    expect(made).toHaveLength(1);
    // The tab is one of the project, only its folder is the copy.
    expect(made[0]).toMatchObject({ cwd: copy, project: p.path, title: 't1' });
    expect(made[0].args).toEqual(expect.arrayContaining(['--model', 'sonnet', 'do the card']));
    expect(made[0].env).toMatchObject({ KERMACH_CARD: 't1', KERMACH_BOARD: boardOf(p) });
    // A tab woken from sleep has the same.
    expect(made[0].wake.env).toMatchObject({ KERMACH_CARD: 't1', KERMACH_BOARD: boardOf(p) });
    expect(tabsOf(p)).toHaveLength(1);
  });

  it('comes back in the copy after a restart', async () => {
    const p = newProject();
    const copy = await newCopy(p);
    expect((await openCard(p, copy)).error).toBeUndefined();
    const sid = restart(p);
    await revive(p, sid);
    expect(shared.notices.get(sid)).toBeUndefined();
    expect(made).toHaveLength(1);
    expect(made[0]).toMatchObject({ cwd: copy, project: p.path });
    expect(made[0].env).toMatchObject({ KERMACH_CARD: 't1', KERMACH_BOARD: boardOf(p) });
    expect(made[0].args).toEqual(expect.arrayContaining(['--model', 'sonnet']));
    expect(made[0].args).not.toContain('do the card');
  });

  it('the branch of the copy does not decide: an agent may be on another one', async () => {
    const p = newProject();
    const copy = await newCopy(p);
    git(copy, 'checkout', '-q', '--detach');
    expect((await openCard(p, copy)).error).toBeUndefined();
  });

  it('a project that is itself a linked working folder has copies of its own', async () => {
    const main = newProject();
    const dir = path.join(work, `linked${++count}`);
    git(main.path, 'worktree', 'add', '-q', '-b', `b${count}`, dir);
    trustFolders(process.env.KERMACH_DATA, dir);
    const p = { id: projects.projectId(dir), path: dir };
    const ofMain = await newCopy(main);
    const own = await newCopy(p, 't2');
    expect((await openCard(p, own)).error).toBeUndefined();
    // One repository, two projects: a copy belongs to one of them.
    expect((await openCard(p, ofMain)).error).toMatch(NOT_A_COPY);
    expect((await openCard(main, own)).error).toMatch(NOT_A_COPY);
    expect(made).toHaveLength(1);
  });

  it('a relative record of git (worktree.useRelativePaths) is read too', async () => {
    const p = newProject();
    const copy = await newCopy(p);
    const own = path.join(p.path, '.git', 'worktrees', 't1');
    const from = (a: string, b: string) => path.relative(a, b).split(path.sep).join('/');
    // Git makes the file hidden, and Windows does not open a hidden one for a new text.
    fs.rmSync(path.join(copy, '.git'));
    fs.writeFileSync(path.join(copy, '.git'), `gitdir: ${from(copy, own)}\n`);
    fs.writeFileSync(path.join(own, 'gitdir'), `${from(own, path.join(copy, '.git'))}\n`);
    expect((await openCard(p, copy)).error).toBeUndefined();
  });
});

describe('no other folder', { timeout: 60000 }, () => {
  /** The folder is refused in the words of the program, and nothing is started. */
  const refused = async (p: Project, dir: unknown, o?: any, words = NOT_A_COPY) => {
    const r = await openCard(p, dir, o);
    expect(r.session, String(dir)).toBeUndefined();
    expect(r.error, String(dir)).toMatch(words);
    expect(made, String(dir)).toHaveLength(0);
  };

  it('the project, a folder inside of it or of the copy, a neighbour, a folder that is not there', async () => {
    const p = newProject();
    const copy = await newCopy(p);
    const beside = path.join(path.dirname(copy), 'plain');
    fs.mkdirSync(beside);
    fs.mkdirSync(path.join(copy, 'src'));
    for (const dir of [p.path, path.join(p.path, '.kermach'), path.join(copy, 'src'), path.dirname(copy), beside])
      await refused(p, dir);
    for (const dir of [path.join(path.dirname(copy), 'gone'), work, os.homedir(), '', 7, undefined])
      await refused(p, dir);
  });

  it('a path with .., a relative one, a network one, one with a zero', async () => {
    const p = newProject();
    const copy = await newCopy(p);
    await refused(p, `${copy}${path.sep}..${path.sep}t1`);
    await refused(p, `${p.path}${path.sep}..${path.sep}${path.basename(path.dirname(copy))}${path.sep}t1`);
    await refused(p, path.relative(work, copy));
    await refused(p, '\\\\127.0.0.1\\none\\t1');
    await refused(p, `${copy}\0`);
  });

  it('a copy of another project, and the same name there', async () => {
    const a = newProject();
    const b = newProject();
    await newCopy(a);
    await refused(a, await newCopy(b));
    // It lies among the copies of this project, and its own git names it: only the repository is another one.
    const among = path.join(`${a.path}-копии`, 'theirs');
    git(b.path, 'worktree', 'add', '-q', '-b', 'theirs', among);
    await refused(a, among);
  });

  it('a link among the copies: to a foreign folder, to a copy of another project, to another copy', async () => {
    const p = newProject();
    const q = newProject();
    const copy = await newCopy(p);
    const root = path.dirname(copy);
    const foreign = path.join(work, `foreign${++count}`);
    fs.mkdirSync(foreign);
    link(foreign, path.join(root, 'l1'));
    link(await newCopy(q), path.join(root, 'l2'));
    link(copy, path.join(root, 'l3'));
    // A folder of the same repository that is no copy: a person's own `git worktree add`.
    const own = path.join(work, `own${count}`);
    git(p.path, 'worktree', 'add', '-q', '-b', `own${count}`, own);
    link(own, path.join(root, 'l4'));
    for (const n of ['l1', 'l2', 'l3', 'l4']) await refused(p, path.join(root, n));
  });

  it('a copy that a link has replaced, though the foreign folder has the record of the copy', async () => {
    const p = newProject();
    const copy = await newCopy(p);
    const foreign = path.join(work, `taken${++count}`);
    fs.mkdirSync(foreign);
    fs.copyFileSync(path.join(copy, '.git'), path.join(foreign, '.git'));
    fs.rmSync(copy, { recursive: true, force: true });
    link(foreign, copy);
    await refused(p, copy);
  });

  it('the folder of the copies that is a link', async () => {
    const p = newProject();
    const copy = await newCopy(p);
    const root = path.dirname(copy);
    fs.renameSync(root, `${root}-moved`);
    link(`${root}-moved`, root);
    await refused(p, copy);
  });

  it('a folder with the record of a copy that git does not name', async () => {
    const p = newProject();
    const copy = await newCopy(p);
    const twin = path.join(path.dirname(copy), 'twin');
    fs.mkdirSync(twin);
    fs.copyFileSync(path.join(copy, '.git'), path.join(twin, '.git'));
    await refused(p, twin);
  });

  it('a folder that is a copy no more', async () => {
    const p = newProject();
    const gone = await newCopy(p, 'gone');
    git(p.path, 'worktree', 'remove', '--force', gone);
    await refused(p, gone);
    fs.mkdirSync(gone);
    await refused(p, gone);
    // Git has forgotten the copy, the folder is still there.
    const left = await newCopy(p, 'left');
    fs.rmSync(path.join(p.path, '.git', 'worktrees', 'left'), { recursive: true });
    await refused(p, left);
    // The folder became a repository of its own.
    const own = await newCopy(p, 'own');
    fs.rmSync(path.join(own, '.git'));
    git(own, 'init', '-q');
    await refused(p, own);
  });

  it('only the tab of a card, with the board of this project', async () => {
    const p = newProject();
    const other = newProject();
    const copy = await newCopy(p);
    const env = { KERMACH_CARD: 't1' };
    await refused(p, copy, { kind: 'shell', env }, NOT_A_CARD);
    await refused(p, copy, card({ env: {} }), NOT_A_CARD);
    await refused(p, copy, card({ env: { KERMACH_CARD: ' ' } }), NOT_A_CARD);
    await refused(p, copy, card({ env: { ...env, KERMACH_BOARD: boardOf(other) } }), NOT_A_CARD);
    expect((await openCard(p, copy, card({ env: { ...env, KERMACH_BOARD: boardOf(p) } }))).error).toBeUndefined();
  });
});

describe('who cannot get the mark', { timeout: 60000 }, () => {
  it('a plugin of a person: neither with the folder, nor with the words of the mark, nor with its symbol', async () => {
    const p = newProject();
    const copy = await newCopy(p);
    // The plugin has read the symbol of the core; before there is one, the case is that of the plain folder.
    const mark = { [(spec as any).COPY_DIR]: copy };
    for (const more of [{ cwd: copy }, { cwd: copy, copy: true, COPY_DIR: copy }, { cwd: copy, ...mark }])
      for (const from of [undefined, { core: false }, { core: true }]) {
        // With all that the core asks of the tab of a card, the board too: only the mark is missing.
        const env = { KERMACH_CARD: 't1', KERMACH_BOARD: boardOf(p) };
        const whole: any = await terminals.openFromPlugin(p, card({ ...more, env }), from);
        expect(whole.session).toBeUndefined();
        expect(whole.error).toMatch(/вне папки проекта/);
        const r: any = await terminals.openFromPlugin(p, card(more), from);
        expect(r.session).toBeUndefined();
        expect(r.error).toMatch(/вне папки проекта/);
      }
    expect(made).toHaveLength(0);
  });

  it('a window: what goes through IPC or JSON has no mark', async () => {
    const p = newProject();
    const copy = await newCopy(p);
    const o = { cwd: copy, copy: true, env: { KERMACH_CARD: 't1' }, [(spec as any).COPY_DIR]: copy };
    for (const sent of [JSON.parse(JSON.stringify(o)), structuredClone(o)]) {
      const r: any = await service.openTab(p, 'claude', sent, 80, 24, null);
      expect(r.error).toMatch(/вне папки проекта/);
    }
    expect(made).toHaveLength(0);
  });

  it('the tab file changed by hand: the folder is asked again, the tab stays with the reason', async () => {
    const p = newProject();
    const other = newProject();
    const copy = await newCopy(p);
    const theirs = await newCopy(other);
    const foreign = path.join(work, `hand${++count}`);
    fs.mkdirSync(foreign);
    expect((await openCard(p, copy)).error).toBeUndefined();
    const was = JSON.parse(String(tabsOf(p)[0]!.extra));
    expect(was).toMatchObject({ cwd: copy, copy: true });
    const changes: [object, RegExp][] = [
      [{ cwd: foreign }, NOT_A_COPY],
      [{ cwd: theirs }, NOT_A_COPY],
      [{ cwd: `${copy}${path.sep}..` }, NOT_A_COPY],
      [{ env: undefined }, NOT_A_CARD],
      [{ env: { ...was.env, KERMACH_BOARD: boardOf(other) } }, NOT_A_CARD],
      // Without the mark the copy is a folder outside the project, as before.
      [{ copy: undefined }, /вне папки проекта/],
    ];
    for (const [change, words] of changes) {
      const sid = restart(p, () => ({ ...was, ...change }));
      await revive(p, sid);
      expect(made).toHaveLength(0);
      expect(shared.notices.get(sid)).toMatch(words);
      expect(tabsOf(p).map((t) => t.sid)).toEqual([sid]);
    }
  });

  it('a copy that is gone by the restart: the tab stays with the reason', async () => {
    const p = newProject();
    const copy = await newCopy(p);
    expect((await openCard(p, copy)).error).toBeUndefined();
    git(p.path, 'worktree', 'remove', '--force', copy);
    const sid = restart(p);
    await revive(p, sid);
    expect(made).toHaveLength(0);
    expect(shared.notices.get(sid)).toMatch(NOT_A_COPY);
    expect(tabsOf(p).map((t) => t.sid)).toEqual([sid]);
  });
});
