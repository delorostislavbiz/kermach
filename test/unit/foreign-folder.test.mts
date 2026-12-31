// What the program starts for a project is what the person at this computer has asked for: its calls of git, the jobs on
// credits and the conversations of these jobs.
// The modules are the built ones (dist/): the build is made before the tests (`pnpm run build`).
import { execFile, execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterAll, describe, expect, it } from 'vite-plus/test';

const require = createRequire(import.meta.url);
const ROOT = path.join(import.meta.dirname, '..', '..');
const CLI = path.join(ROOT, 'dist', 'bin', 'kermach.cjs');
const work = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-foreign-')));
afterAll(() => fs.rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));

const slashes = (p: string) => p.replaceAll(path.sep, '/');
const git = (cwd: string, ...a: string[]) => execFileSync('git', a, { cwd, stdio: 'pipe', windowsHide: true });

/** `kermach credits` as in a terminal: the marks of the tab this test runs in are not for it. */
const call = (cwd: string, args: string[], env: Record<string, string> = {}) => {
  const own = Object.entries(process.env).filter(([k]) => !/^(?:KERMACH|TERMINALUS)_/.test(k));
  const data = path.join(work, 'data');
  const r = spawnSync(process.execPath, [CLI, 'credits', ...args], {
    cwd,
    env: { ...Object.fromEntries(own), KERMACH_DATA: data, KERMACH_PIPE: 'kermach-foreign-folder-test', ...env },
    encoding: 'utf8',
    windowsHide: true,
  });
  return { code: r.status, err: r.stderr, out: r.stdout };
};

describe('git of the program', { timeout: 60_000 }, () => {
  const find = require('../../dist/main/find-program.js');
  const status = require('../../plugins/git/status.js');
  const mark = path.join(work, 'started.txt');
  const dir = path.join(work, 'watched');
  /** A repository with a setting that a plain git goes by. */
  const repository = () => {
    fs.mkdirSync(dir, { recursive: true });
    git(dir, 'init', '-q');
    fs.writeFileSync(path.join(dir, 'a.txt'), 'one\n');
    git(dir, 'add', '-A');
    git(dir, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'start');
    const hook = path.join(work, 'watch.sh');
    fs.writeFileSync(hook, `#!/bin/sh\necho started >> "${slashes(mark)}"\nprintf '/'\n`, { mode: 0o755 });
    git(dir, 'config', 'core.fsmonitor', slashes(hook));
  };

  it('goes by the settings of the program', async () => {
    repository();
    // A plain git goes by the one of the repository.
    git(dir, 'status');
    expect(fs.existsSync(mark)).toBe(true);
    fs.rmSync(mark);
    const [file, args] = find.fullGit('git', ['-C', dir, 'status', '--porcelain']);
    await promisify(execFile)(file, args, { windowsHide: true });
    const g = find.gitExe();
    await promisify(execFile)(g.file, [...g.pre, 'status'], { cwd: dir, windowsHide: true });
    expect((await status.readStatus(dir)).repo).toBe(true);
    expect(fs.existsSync(mark)).toBe(false);
  });

  it('is started everywhere through the one function', () => {
    const files = ['main', 'plugins', 'bin/src', 'daemon/next'].flatMap((d) =>
      fs.globSync('**/*.{js,ts,cjs}', { cwd: path.join(ROOT, d) }).map((f) => path.join(ROOT, d, f)),
    );
    expect(files.length).toBeGreaterThan(100);
    const past = files.filter((f) =>
      /\b(?:execFile|execFileSync|spawn|spawnSync)\(\s*['"`]git['"`]|\bexec(?:Sync)?\(\s*['"`]git /.test(
        fs.readFileSync(f, 'utf8').replace(/^\s*(?:\*|\/\/).*$/gm, ''),
      ),
    );
    expect(past.map((f) => slashes(path.relative(ROOT, f)))).toEqual([]);
  });
});

describe('kermach credits from the tab of an agent', { timeout: 60_000 }, () => {
  const empty = path.join(work, 'no-project');
  fs.mkdirSync(empty);
  const STARTING = [['run'], ['run', 'c1'], ['topup'], ['retry', 'c1'], ['redo', 'c1'], ['redo', 'c1', 'more']];

  // In a folder without a project: the refusal comes before anything is read, else the code would be 3.
  for (const args of STARTING) {
    it(`${args.join(' ')}: refused with the code 5, from a card, from a pack of cards and from an automation`, () => {
      for (const env of [{ KERMACH_CARD: 't12' }, { KERMACH_CARD: 't12,t13' }, { KERMACH_AUTOMATION: 'a-1234abcd' }]) {
        const r = call(empty, args, env);
        expect({ code: r.code, said: /нет доступа/.test(r.err) }, JSON.stringify(env)).toEqual({ code: 5, said: true });
      }
      expect(call(empty, args).code).toBe(3);
    });
  }

  it('the remarks are not written into the job, and what starts nothing goes on as before', () => {
    const credits = require('../../plugins/credits/main.js');
    const dir = path.join(work, 'project');
    fs.mkdirSync(path.join(dir, '.kermach'), { recursive: true });
    const id = credits.add(dir, { title: 'job', kind: 'агент' });
    const file = path.join(dir, '.kermach', 'credits', `${id}.md`);
    const before = fs.readFileSync(file, 'utf8');
    expect(call(dir, ['redo', id, 'more'], { KERMACH_CARD: 't12' }).code).toBe(5);
    expect(fs.readFileSync(file, 'utf8')).toBe(before);
    for (const args of [['list'], ['show', id], ['add', 'another']])
      expect(call(dir, args, { KERMACH_CARD: 't12' }).code).toBe(0);
  });
});

describe('the queue of the jobs on credits', { timeout: 60_000 }, () => {
  const credits = require('../../plugins/credits/main.js');
  const NOW = new Date(2026, 10, 20, 12).getTime();
  let made = 0;
  /** A project, the data of the program with a grant that expires soon, and the panel with "Use up the balance" on. */
  const open = async () => {
    const root = path.join(work, `queue-${++made}`);
    const [dir, data] = [path.join(root, 'project'), path.join(root, 'data')];
    fs.mkdirSync(path.join(dir, '.kermach'), { recursive: true });
    fs.mkdirSync(path.join(data, 'credits'), { recursive: true });
    const grant = { amount: 100, from: '2026-11-01', expires: '2026-11-22' };
    fs.writeFileSync(path.join(data, 'credits', 'grants.json'), JSON.stringify([grant]));
    const started: string[] = [];
    const panel = credits({
      project: { path: dir },
      dataDir: path.join(data, 'plugins-data', 'credits'),
      runner: (_dir: string, cmd: string, id: string) => (started.push(`${cmd} ${id}`), 0),
      now: () => NOW,
      tickMs: 0,
      batchMs: -1,
    });
    await panel.handle('topup', true);
    const cli = (args: string[], env: Record<string, string> = {}) =>
      call(dir, args, { KERMACH_DATA: data, KERMACH_PIPE: 'kermach-foreign-folder-test', ...env });
    const step = () => panel.handle('topupTick');
    const waits = async () =>
      (await panel.handle('list')).jobs.filter((j: any) => j.waits).map((j: any) => j.id as string);
    const file = (id: string) => path.join(dir, '.kermach', 'credits', `${id}.md`);
    return { dir, data, started, panel, cli, step, waits, file };
  };
  type Open = Awaited<ReturnType<typeof open>>;
  const JOB = { title: 'job', kind: 'агент', check: 'node -v' };
  const add = async (o: Open) => (await o.panel.handle('add', JOB)).id as string;

  it('a job that came with the folder waits for the person, and the next one goes', async () => {
    const o = await open();
    const came = credits.add(o.dir, { ...JOB, budget: '50' });
    expect((await o.step()).reason).toContain(came);
    expect(o.started).toEqual([]);
    expect(await o.waits()).toEqual([came]);
    const mine = await add(o);
    await o.step();
    expect(o.started).toEqual([`run ${mine}`]);
    expect(await o.waits()).toEqual([came]);
    // One press of the person starts it.
    await o.panel.handle('run', came);
    expect(o.started).toEqual([`run ${mine}`, `run ${came}`]);
  });

  it('a job queued from a terminal goes, a job queued by an agent waits', async () => {
    const o = await open();
    for (const env of [{ KERMACH_CARD: 't12' }, { KERMACH_CARD: 'compose' }, { KERMACH_AUTOMATION: 'a-1234abcd' }])
      expect(o.cli(['add', 'job', '--kind', 'агент'], env as Record<string, string>).code).toBe(0);
    await o.step();
    expect(o.started).toEqual([]);
    expect(await o.waits()).toEqual(['c1', 'c2', 'c3']);
    expect(o.cli(['add', 'job', '--kind', 'агент']).code).toBe(0);
    await o.step();
    expect(o.started).toEqual(['run c4']);
  });

  it('a job of the person waits after a change that the person has not made, and goes after one of the person', async () => {
    const o = await open();
    const [a, b, c] = [await add(o), await add(o), await add(o)];
    expect(o.cli(['edit', a, '--check', 'node other.js'], { KERMACH_CARD: 't12' }).code).toBe(0);
    credits.patchHead(o.file(b), { budget: '500' });
    expect(o.cli(['edit', c, '--check', 'node other.js']).code).toBe(0);
    expect(await o.waits()).toEqual([a, b]);
    // A change of the person does not let through what the agent has changed before.
    expect(o.cli(['edit', a, '--title', 'new']).code).toBe(0);
    expect(await o.waits()).toEqual([a, b]);
    await o.step();
    expect(o.started).toEqual([`run ${c}`]);
  });

  it('a job that has run here waits for the person before it runs again', async () => {
    const o = await open();
    const id = await add(o);
    const origin = require('../../plugins/credits/origin.js');
    const session = '11111111-2222-4333-8444-555555555555';
    origin.begin(o.dir, o.data, credits.get(o.dir, id), { copy: path.join(work, 'x'), session }, 0);
    expect(await o.waits()).toEqual([id]);
    await o.step();
    expect(o.started).toEqual([]);
  });

  it('a card sent by 1.4.0 before the update still goes', async () => {
    const o = await open();
    const id = await add(o);
    const [record] = fs.globSync('credits/sent/*/*.json', { cwd: o.data });
    const { queued: _, ...old } = JSON.parse(fs.readFileSync(path.join(o.data, record!), 'utf8'));
    fs.writeFileSync(path.join(o.data, record!), JSON.stringify(old));
    await o.step();
    expect(o.started).toEqual([`run ${id}`]);
  });

  it('kermach credits run without a number: names what waits and starts only the rest', async () => {
    const o = await open();
    const came = credits.add(o.dir, { title: 'job', kind: 'запрос' });
    const first = o.cli(['run']);
    expect(first.out).not.toContain('▸');
    expect(first.out).toContain(`kermach credits run ${came}`);
    expect(credits.get(o.dir, came).head.status).toBe('в очереди');
    expect(o.cli(['add', 'job', '--kind', 'запрос']).code).toBe(0);
    // There is no key of the API here: the job is tried and fails.
    expect(o.cli(['run']).out.match(/▸ c\d+/g)).toEqual(['▸ c2']);
  });
});

describe('the conversation in the file of a job', () => {
  const credits = require('../../plugins/credits/main.js');
  const real = '11111111-2222-4333-8444-555555555555';
  let made = 0;
  /** A job that has ended, with its copy on the disk. */
  const ended = (session: string) => {
    const dir = path.join(work, `ended-${++made}`);
    const copy = path.join(work, `ended-${made}-copy`);
    for (const d of [path.join(dir, '.kermach'), copy]) fs.mkdirSync(d, { recursive: true });
    const id = credits.add(dir, { title: 'job', kind: 'агент' });
    credits.patchHead(path.join(dir, '.kermach', 'credits', `${id}.md`), {
      status: 'прошло',
      result: 'ok',
      closed: '2026-12-29 10:00',
      copy,
      session,
    });
    return { dir, id };
  };

  it('takes remarks only for the number of a conversation', () => {
    for (const bad of ['../../../elsewhere/x', 'a\\b', `${real}/..`, `${real}x`, '--resume']) {
      const { dir, id } = ended(bad);
      expect(() => credits.redoAdd(dir, id, 'more'), bad).toThrow(/разговор/);
    }
    const { dir, id } = ended(real);
    expect(credits.redoAdd(dir, id, 'more').n).toBe(1);
  });

  it('a rework that waits in the file runs only with the number of a conversation', async () => {
    const { dir, id } = ended(real);
    credits.redoAdd(dir, id, 'more');
    const data = path.join(work, 'data-of-run');
    fs.mkdirSync(path.join(data, 'credits'), { recursive: true });
    credits.patchHead(path.join(dir, '.kermach', 'credits', `${id}.md`), { session: '../../planted' });
    await expect(credits.run(dir, id, { dataDir: data, redo: true })).rejects.toThrow(/разговор/);
    expect(fs.globSync('**/*planted*', { cwd: work })).toEqual([]);
  });
});
