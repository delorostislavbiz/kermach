// What each part of the program answers in a repository the person has not trusted: a refusal, never "nothing has changed"
// or "there is nothing", and nothing on the disk is other than before. No git is started: every start of a program is counted.
// The modules are the built ones (dist/): the build is made before the tests (`pnpm run build`).
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeEach, describe, expect, it } from 'vite-plus/test';

const require = createRequire(import.meta.url);
const guard = require('../guard.cjs');
const CLI = path.join(import.meta.dirname, '..', '..', 'dist', 'bin', 'kermach.cjs');
const work = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-git-untrusted-')));
afterAll(() => fs.rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
fs.writeFileSync(
  path.join(work, 'gitconfig'),
  '[user]\n\tname = t\n\temail = t@t\n[core]\n\tautocrlf = false\n[init]\n\tdefaultBranch = main\n',
);
process.env.GIT_CONFIG_GLOBAL = path.join(work, 'gitconfig');
process.env.GIT_CONFIG_NOSYSTEM = '1';
const DATA = path.join(work, 'data');
process.env.KERMACH_PIPE = guard.mintPipe('test');
process.env.KERMACH_DATA = DATA;

/** The starts of git in this process: the arguments of each. */
let starts: string[][] = [];
const processes = require('node:child_process');
for (const name of ['execFile', 'spawn', 'spawnSync', 'execFileSync']) {
  processes[name] = new Proxy(processes[name], {
    apply(real, self, args) {
      if (/^git(\.exe|\.cmd)?$/i.test(path.basename(String(args[0])))) starts.push(args[1]);
      return Reflect.apply(real, self, args);
    },
  });
}

const trust = require('../../dist/main/folder-trust.js') as typeof import('../../main/folder-trust.ts');
const worktree = require('../../dist/main/worktree.js') as typeof import('../../main/worktree.ts');
const pilot = require('../../dist/main/pilot-copies.js') as typeof import('../../main/pilot-copies.ts');
const files = require('../../dist/main/project-files.js') as typeof import('../../main/project-files.ts');
const points = require('../../plugins/git/points.js');
const enable = require('../../plugins/git/enable.js');
const rollback = require('../../plugins/git/rollback.js');
const autoPoints = require('../../plugins/git/auto-points.js');
const status = require('../../plugins/git/status.js');
const automations = require('../../plugins/automations/copy.js');
const jobCopy = require('../../plugins/credits/copy.js');
const rule = require('../../plugins/roadmap/check-close.js');
const grader = require('../../plugins/roadmap/grader.js');

const git = (cwd: string, ...a: string[]) => {
  const r = spawnSync('git', a, { cwd, encoding: 'utf8', windowsHide: true });
  if (r.status !== 0) throw new Error(r.stderr);
  return r.stdout;
};
const say = (dir: string, answer: 'yes' | 'no') => trust.sayTrust(DATA, trust.lookAt(dir), answer);
/** Every file with its content, of git too. */
const stateOf = (dir: string) =>
  (fs.readdirSync(dir, { recursive: true }) as string[])
    .map((f) => path.join(dir, f))
    .filter((f) => fs.statSync(f).isFile())
    .map((f) => `${f} ${crypto.createHash('sha1').update(fs.readFileSync(f)).digest('hex')}`)
    .sort();

const REFUSED = { error: expect.stringContaining('не доверяют'), untrusted: true };
const THROWN = expect.objectContaining({ code: 'UNTRUSTED' });
const thrown = (f: Promise<unknown>) =>
  f.then(
    (r) => ({ answered: r }),
    (e: unknown) => e,
  );

let count = 0;
let base = '';
let project = '';
let copy = { path: '', branch: '', name: 't1' };
/** A project with a snapshot, and its copy with a commit and an edit that is nowhere else. Then the person takes the answer back. */
beforeEach(async () => {
  base = path.join(work, `t${++count}`);
  project = path.join(base, 'app');
  fs.mkdirSync(project, { recursive: true });
  fs.writeFileSync(path.join(project, 'a.txt'), 'one\n');
  git(project, 'init', '-q');
  git(project, 'add', '-A');
  git(project, 'commit', '-qm', 'start');
  say(project, 'yes');
  await points.snapshot(project, { label: 'x' });
  const r = await worktree.create(project, { name: 't1' });
  if ('error' in r) throw new Error(String(r.error));
  copy = { path: r.path, branch: r.branch, name: 't1' };
  fs.writeFileSync(path.join(copy.path, 'b.txt'), 'of the agent\n');
  git(copy.path, 'add', '-A');
  git(copy.path, 'commit', '-qm', 'work');
  fs.writeFileSync(path.join(copy.path, 'c.txt'), 'not saved\n');
  fs.writeFileSync(path.join(project, 'd.txt'), 'of the person\n');
  say(project, 'no');
  starts = [];
}, 60_000);

/** After the answers: no git, and the project and its copy are as they were. */
const nothing = async (what: () => Promise<void>) => {
  const before = stateOf(base);
  await what();
  expect(starts).toEqual([]);
  expect(stateOf(base)).toEqual(before);
};

describe('a repository that не доверяют', { timeout: 60_000 }, () => {
  it('the copies of a project: none is made, merged, saved or removed, and the list is no empty one', () =>
    nothing(async () => {
      expect(await worktree.create(project, { name: 't2' })).toMatchObject(REFUSED);
      expect(await worktree.mergeCopy(project, copy)).toMatchObject(REFUSED);
      expect(await worktree.diffCopy(copy.path, project)).toMatchObject(REFUSED);
      expect(await worktree.saveCopy(copy.path, 'x')).toMatchObject(REFUSED);
      expect(await worktree.remove(copy.path)).toMatchObject(REFUSED);
      expect(await worktree.remove(copy.path, { force: true })).toMatchObject(REFUSED);
      expect(await thrown(worktree.copies(project))).toEqual(THROWN);
      expect(await worktree.refusal(project)).toMatchObject(REFUSED);
    }));

  it('a copy the person has said no to by itself is listed, and what is unsaved there is not known', async () => {
    say(project, 'yes');
    say(copy.path, 'no');
    expect(await worktree.copies(project)).toMatchObject([{ name: 't1', dirty: -1, untrusted: true }]);
    starts = [];
    await nothing(async () => {
      expect(await worktree.saveCopy(copy.path, 'x')).toMatchObject(REFUSED);
      expect(await worktree.remove(copy.path)).toMatchObject(REFUSED);
    });
  });

  it('the copies of the pilot', () =>
    nothing(async () => {
      expect(await pilot.beforeCopy(project)).toMatchObject(REFUSED);
      expect(await pilot.seenInCopy(copy.path)).toMatchObject(REFUSED);
      expect(await pilot.beforeRecord(copy.path)).toMatchObject(REFUSED);
      expect(await pilot.nextPilot(project, 't1')).toMatchObject(REFUSED);
    }));

  it('the files of a project are found without git, and it is told why', () =>
    nothing(async () => {
      expect(await files.gitFiles(project)).toEqual({ why: 'untrusted' });
    }));

  it('the page "Git" and the points: no point is made, dropped or gone back to', () =>
    nothing(async () => {
      expect(await status.readStatus(project)).toMatchObject({ repo: false, untrusted: true });
      for (const f of [
        () => status.readLog(project),
        () => points.snapshot(project, { label: 'y' }),
        () => points.list(project),
        () => points.prune(project),
        () => points.filesOf(project, { sha: 'HEAD', prev: 'HEAD' }),
        () => enable.state(project),
        () => rollback.treeNow(project, points.here),
        () => rollback.plan(project, 1),
        () => rollback.restore(project, 1),
        () => autoPoints.enabled(project, points.here),
      ]) {
        const r = await thrown(Promise.resolve().then(f));
        expect(r, String(f)).toEqual(THROWN);
      }
      const on = await thrown(enable.enable(project));
      expect(on).toMatchObject({ answered: { error: REFUSED.error } });
    }));

  it('the copies of an automation: they are not counted as none, and none is merged or dropped', () =>
    nothing(async () => {
      expect(await thrown(automations.pending(project, 'a1'))).toEqual(THROWN);
      expect(await automations.pendingList(project, 'a1')).toMatchObject(REFUSED);
      expect(await automations.make(project, 'a1', 'r1')).toMatchObject(REFUSED);
      expect(await automations.drop(project, copy)).toMatchObject({ error: REFUSED.error });
      expect(await automations.merge(project, copy)).toMatchObject({ error: REFUSED.error });
      expect(await automations.settle(project, copy, 'x')).toMatchObject({ removed: false, error: REFUSED.error });
    }));

  it('the copy of a job on credits is not taken for one that is gone', () =>
    nothing(async () => {
      expect(await jobCopy.find(project, 'c1', copy.path, copy.branch)).toMatchObject({
        is: 'unknown',
        untrusted: true,
      });
    }));

  it('the check of a card: no print to pass by, the copy is not taken for a foreign folder, the changes are not "none"', () =>
    nothing(async () => {
      expect(await rule.printOf(copy.path)).toBe('');
      expect(await thrown(rule.isCopy(project, copy.path))).toEqual(THROWN);
      expect(await thrown(grader.changesInfo(copy.path, { base: 'HEAD' }))).toEqual(THROWN);
    }));

  it('kermach copy: code 5 for each command, and the copy stays', { timeout: 120_000 }, () => {
    const before = stateOf(base);
    for (const args of [['new', 't3'], ['list'], ['diff', 't1'], ['merge', 't1'], ['remove', 't1', '--force']]) {
      const r = spawnSync(process.execPath, [CLI, 'copy', ...args], {
        cwd: project,
        env: guard.childOptions({
          ...guard.scrub(process.env),
          KERMACH_PIPE: guard.mintPipe('test'),
          KERMACH_DATA: DATA,
        }),
        encoding: 'utf8',
        windowsHide: true,
      });
      expect([args[0], r.status, r.stdout]).toEqual([args[0], 5, '']);
      expect(r.stderr).toContain('не доверяют');
    }
    expect(stateOf(base)).toEqual(before);
  });
});
