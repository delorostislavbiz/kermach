// Git of the program is not started in a folder that the person has not trusted (main/folder-trust.ts): its settings may name
// programs. The refusal is an answer of its own, code UNTRUSTED, so that no place takes it for "nothing has changed".
// The modules are the built ones (dist/): the build is made before the tests (`pnpm run build`).
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';

const require = createRequire(import.meta.url);
const work = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-git-trust-')));
const data = path.join(work, 'data');
// The data folder is named before the first module of the program is loaded.
process.env.KERMACH_DATA = data;
process.env.KERMACH_PIPE = 'kermach-git-trust-test';
const { trustFolders } = require('../trusted.cjs');
const find = require('../../dist/main/find-program.js');
const { execTree, execWorker } = require('../../dist/main/exec-worker.js');

const stops: (() => void)[] = [];
afterAll(async () => {
  for (const stop of stops) stop();
  await require('../../dist/main/exec-worker.js').settle();
  fs.rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const PRE = ['-c', 'core.fsmonitor=false', '-c', 'safe.bareRepository=explicit'];
let made = 0;
const git = (cwd: string, ...a: string[]) =>
  execFileSync('git', a, { cwd, stdio: 'pipe', windowsHide: true, encoding: 'utf8' });
/** A repository with one commit. */
const repository = (): string => {
  const dir = path.join(work, `p${++made}`);
  fs.mkdirSync(dir);
  git(dir, 'init', '-q');
  fs.writeFileSync(path.join(dir, 'a.txt'), 'one\n');
  git(dir, 'add', '-A');
  git(dir, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'start');
  return dir;
};
const refusal = (f: () => unknown): any => {
  try {
    f();
  } catch (e) {
    return e;
  }
  return null;
};
const tree = (args: string[], opts: object) =>
  new Promise<{ err: any; out: string }>((resolve) =>
    execTree('git', args, { windowsHide: true, ...opts }, (err: any, out: string) => resolve({ err, out })),
  );

describe('the one function that git is started through', { timeout: 60_000 }, () => {
  it('refuses a folder without the answer of the person, and one that is not named', () => {
    const dir = repository();
    for (const f of [() => find.gitExe(dir), () => find.fullGit('git', ['status'], dir)]) {
      const e = refusal(f);
      expect(e).toMatchObject({ code: 'UNTRUSTED', trust: { st: 'ask', project: dir } });
      expect(find.isUntrusted(e)).toBe(true);
    }
    for (const none of [undefined, '', '.', 'a/b'])
      expect(refusal(() => find.gitExe(none))).toMatchObject({
        code: 'UNTRUSTED',
        trust: { st: 'broken', why: 'path' },
      });
    expect(find.isUntrusted(new Error('x'))).toBe(false);
  });

  it('starts in a trusted folder with the arguments of before; another program is not asked about', () => {
    const dir = repository();
    trustFolders(data, dir);
    const g = find.gitExe(dir);
    expect(g.pre).toEqual(PRE);
    expect(find.fullGit('git', ['status'], dir)).toEqual([g.file, [...PRE, 'status']]);
    expect(find.fullGit('node', ['-v'])).toEqual(['node', ['-v']]);
  });
});

describe('what git does with the arguments of the program', { timeout: 120_000 }, () => {
  const root = path.join(work, 'kinds');
  const at = (...names: string[]) => path.join(root, ...names);
  const answer = (dir: string, args: string[], env: object = {}) => {
    trustFolders(data, dir);
    const g = find.gitExe(dir);
    const r = spawnSync(g.file, [...g.pre, ...args], {
      cwd: dir,
      env: { ...process.env, ...env },
      encoding: 'utf8',
      windowsHide: true,
    });
    return { code: r.status, out: String(r.stdout).trim(), err: String(r.stderr) };
  };
  beforeAll(() => {
    fs.mkdirSync(root);
    const from = repository();
    const file = ['-c', 'protocol.file.allow=always'];
    git(root, 'clone', '-q', from, 'plain');
    git(at('plain'), 'worktree', 'add', '-q', '-b', 'one', at('copy'));
    git(at('plain'), ...file, 'submodule', '--quiet', 'add', from, 'sub');
    git(root, 'clone', '-q', '--bare', from, 'bare.git');
    git(at('bare.git'), 'worktree', 'add', '-q', '-b', 'two', at('of-bare'));
    fs.mkdirSync(at('layout'));
    git(at('layout'), 'clone', '-q', '--bare', from, '.bare');
    fs.writeFileSync(at('layout', '.git'), 'gitdir: ./.bare\n');
    git(at('layout'), 'worktree', 'add', '-q', '-b', 'three', 'tree');
  }, 120_000);

  const WORK = [['plain'], ['copy'], ['plain', 'sub'], ['of-bare'], ['layout', 'tree']];
  it.each([...WORK, ['layout']])('works in %s %s', (...names) => {
    expect(answer(at(...names.filter(Boolean)), ['log', '-1', '--format=%s'])).toMatchObject({ code: 0, out: 'start' });
  });

  it.each(WORK)('reads and writes the index in %s %s', (...names) => {
    const dir = at(...names.filter(Boolean));
    fs.writeFileSync(path.join(dir, 'new.txt'), 'x');
    expect(answer(dir, ['add', 'new.txt']).code).toBe(0);
    expect(answer(dir, ['status', '--porcelain']).out).toContain('A  new.txt');
  });

  // main/worktree.ts openIn: the repository is named by GIT_DIR, the files lie in a temporary folder.
  it.each([...WORK, ['layout'], ['bare.git']])('answers for the repository named by GIT_DIR: %s %s', (...names) => {
    const dir = at(...names.filter(Boolean));
    const common = git(dir, 'rev-parse', '--path-format=absolute', '--git-common-dir').trim();
    const tmp = fs.mkdtempSync(path.join(work, 'tree-'));
    fs.writeFileSync(path.join(tmp, '.gitignore'), '.env\n');
    trustFolders(data, tmp);
    const env = { GIT_DIR: common, GIT_WORK_TREE: tmp };
    const r = answer(tmp, ['check-ignore', '--no-index', '--', './.env', './a.txt'], env);
    expect(r).toMatchObject({ code: 0, out: './.env' });
  });

  it('a repository with no working folder does not open by itself', () => {
    const r = answer(at('bare.git'), ['log', '-1', '--format=%s']);
    expect(r).toMatchObject({ code: 128, out: '' });
    expect(r.err).toContain('safe.bareRepository');
  });
});

describe('a start of git with a limit (execTree)', { timeout: 60_000 }, () => {
  it('takes the folder from -C, else from cwd, and answers with the refusal', async () => {
    const [mine, other] = [repository(), repository()];
    trustFolders(data, mine);
    expect((await tree(['-C', mine, 'rev-parse', '--show-prefix'], {})).err).toBeNull();
    expect((await tree(['-c', 'core.quotepath=off', '-C', mine, 'status'], { cwd: other })).err).toBeNull();
    expect((await tree(['status'], { cwd: mine })).err).toBeNull();
    for (const [args, opts] of [
      [['-C', other, 'status'], {}],
      [['-c', 'core.quotepath=off', '-C', other, 'status'], { cwd: mine }],
      [['-C', mine, '-C', other, 'status'], {}],
      [['-C', '.', 'status'], { cwd: mine }],
      [['--git-dir', path.join(other, '.git'), 'status'], { cwd: mine }],
      [[`--git-dir=${path.join(other, '.git')}`, 'status'], { cwd: mine }],
      [['status'], { cwd: other }],
      [['status'], {}],
    ] as [string[], object][])
      expect(await tree(args, opts), args.join(' ')).toMatchObject({ err: { code: 'UNTRUSTED' }, out: '' });
    // -C after the command is not the folder.
    expect((await tree(['log', '-C', '-1', '--format=%s'], { cwd: mine })).out.trim()).toBe('start');
  });

  it('the launch thread hands the refusal over with what the answer about the folder was', async () => {
    const [mine, other] = [repository(), repository()];
    trustFolders(data, mine);
    const x = execWorker();
    stops.push(x.stop);
    expect((await x.run('git', ['-C', mine, 'log', '--format=%s'])).stdout.trim()).toBe('start');
    const r = await x.run('git', ['-C', other, 'log', '--format=%s']);
    expect(r).toMatchObject({ err: { code: 'UNTRUSTED', trust: { st: 'ask', project: other } }, stdout: '' });
    // The answer is not remembered: a press of the person counts at once.
    trustFolders(data, other);
    expect((await x.run('git', ['-C', other, 'log', '--format=%s'])).stdout.trim()).toBe('start');
  });
});
