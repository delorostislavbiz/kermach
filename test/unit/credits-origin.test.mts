// A card that went to credits comes back by itself only from a job that was sent from this computer and finished here:
// then it is "done", the checker is called, and its remarks start a rework. Any other job file in the folder of the
// project waits for the person. The checker and claude are stand-ins, the runner and the copy of the project are real.
// The modules are the built ones (dist/): the build is made before the tests (`pnpm run build`).
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, describe, expect, it, vi } from 'vite-plus/test';

const require = createRequire(import.meta.url);
const guard = require('../guard.cjs');
const ROOT = path.join(import.meta.dirname, '..', '..');
const CLI = path.join(ROOT, 'dist', 'bin', 'kermach.cjs');

const work = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-credits-origin-')));
const CHECKED = path.join(work, 'checked.txt');
const ASKED = path.join(work, 'asked.txt');
const HOLD = path.join(work, 'hold');

// The checker always has remarks; while the file "hold" is there, it waits.
fs.writeFileSync(
  path.join(work, 'checker.js'),
  `const fs = require('fs');
fs.appendFileSync(${JSON.stringify(CHECKED)}, process.cwd() + '\\n');
const answer = { verdict: 'нужна доработка', items: [{ criterion: 'x', ok: false, proof: 'a.txt:1' }], remarks: 'More work' };
const end = () => fs.existsSync(${JSON.stringify(HOLD)}) ? setTimeout(end, 50)
  : process.stdout.write(JSON.stringify({ type: 'result', result: JSON.stringify(answer), session_id: 'x' }));
process.stdin.resume();
process.stdin.on('end', end);
`,
);
// One turn of claude, $0.5.
fs.writeFileSync(
  path.join(work, 'claude.js'),
  `require('fs').appendFileSync(${JSON.stringify(ASKED)}, process.cwd() + '\\n');
process.stdin.once('data', () => console.log(JSON.stringify({ type: 'result', subtype: 'success', result: 'ok', total_cost_usd: 0.5, num_turns: 1 })));
process.stdin.on('end', () => process.exit(0));
`,
);
fs.writeFileSync(
  path.join(work, 'gitconfig'),
  '[user]\n\tname = t\n\temail = t@t\n[core]\n\tautocrlf = false\n[init]\n\tdefaultBranch = main\n\ttemplateDir =\n',
);
process.env.GIT_CONFIG_GLOBAL = path.join(work, 'gitconfig');
process.env.GIT_CONFIG_NOSYSTEM = '1';
process.env.KERMACH_GRADER = path.join(work, 'checker.js');
process.env.KERMACH_CREDITS_CLAUDE = path.join(work, 'claude.js');

const credits = require('../../plugins/credits/main.js');
const board = require('../../plugins/roadmap/board.js');
const roadmap = require('../../plugins/roadmap/main.js');

const lines = (file: string) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim().split('\n') : []);
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = (what: () => unknown) => vi.waitFor(() => expect(what()).toBeTruthy(), { timeout: 20_000, interval: 50 });

/** The reworks that were started: the ceiling of each. No runner is started for them, the test runs them itself. */
let reworks: number[] = [];
const { redoStart } = credits;
credits.redoStart = (dir: string, id: string, text: string, opt: object) => {
  const r = redoStart(dir, id, text, { ...opt, runner: () => process.pid });
  reworks.push(r.budget);
  return r;
};

const opened: any[] = [];
afterEach(async () => {
  for (const w of opened.splice(0)) w.stop('test');
  await pause(200);
  for (const f of [CHECKED, ASKED, HOLD]) fs.rmSync(f, { force: true });
  reworks = [];
});
afterAll(() => {
  credits.redoStart = redoStart;
  fs.rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const git = (cwd: string, ...a: string[]) => execFileSync('git', a, { cwd, stdio: 'pipe', windowsHide: true });
const card = (id: string, status: string) =>
  `---\nid: ${id}\nphase: f1\nstatus: ${status}\nkind: сделать\nagent: claude\ndepends: []\ncreated: 2026-12-26 21:46\n---\n# Card ${id}\nЧто сделать: x\nЗачем: y\nФайлы: \`a.txt\`\nКак проверить: \`node -v\`\nОсобые указания: —\nЧто сделано: —\nДоказательство: —\n`;

let made = 0;
/** A project with the cards t1 and t2, and the data folder of the program. */
const newProject = (status = 'в очереди') => {
  const root = path.join(work, `p${++made}`);
  const [dir, data] = [path.join(root, 'project'), path.join(root, 'data')];
  const cards = path.join(dir, '.kermach', 'roadmap');
  fs.mkdirSync(cards, { recursive: true });
  fs.mkdirSync(path.join(data, 'plugins-data', 'roadmap'), { recursive: true });
  fs.writeFileSync(path.join(data, 'api-key.json'), JSON.stringify({ v: 1, mode: 'cmd', cmd: 'echo none' }));
  fs.writeFileSync(path.join(dir, 'a.txt'), 'one\n');
  fs.writeFileSync(path.join(cards, 'f1.md'), '---\nid: f1\nstatus: идёт\n---\n# Phase\nЦель: x\n');
  fs.writeFileSync(path.join(cards, 't1.md'), card('t1', status));
  fs.writeFileSync(path.join(cards, 't2.md'), card('t2', 'в работе'));
  git(dir, 'init', '-q');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'start');
  return { dir, data, bag: {} as any };
};
type Project = ReturnType<typeof newProject>;

const jobFile = (p: Project, id = 'c1') => path.join(p.dir, '.kermach', 'credits', `${id}.md`);
const head = (p: Project, id = 'c1') => credits.get(p.dir, id).head;
const statusOf = (p: Project, id = 't1') => board.read(p.dir).cards.find((c: any) => c.id === id).status;

/** The roadmap of a project window. */
const openWindow = (p: Project, dir = p.dir) => {
  const log: string[] = [];
  const w = roadmap({
    project: { path: dir, id: 'p' },
    dataDir: path.join(p.data, 'plugins-data', 'roadmap'),
    log: (m: string) => log.push(m),
    send: () => true,
    notify: () => {},
    settings: { get: () => p.bag, set: (v: any) => (p.bag = v) },
    terminals: async () => ({ tabs: [] }),
    onState: () => () => {},
    openTab: async () => ({ error: 'no' }),
    readTab: async () => ({ text: '' }),
    writeTab: async () => ({ error: 'no' }),
    showTab: () => {},
    agents: () => [],
  });
  opened.push(w);
  return Object.assign(w, { log });
};
/**
 * A window that has looked at the jobs: the failed job of t2 is looked at after the job of t1, and its card is moved. Then
 * there is time for a checker to start.
 */
const openAndLook = async (p: Project) => {
  const id = credits.add(p.dir, { title: 'other', kind: 'агент', card: 't2', budget: '3' });
  credits.patchHead(jobFile(p, id), { status: 'не прошло', result: 'no', closed: '2026-12-27 10:00' });
  const w = openWindow(p);
  await until(() => statusOf(p, 't2') === 'ждёт ответа');
  await pause(1500);
  return w;
};
const nothingStarted = (p: Project) => {
  expect({ status: statusOf(p), checked: lines(CHECKED), reworks }).toEqual({
    status: 'в работе',
    checked: [],
    reworks: [],
  });
};

/** The card is sent from a window, and the window is closed. */
const send = (p: Project) => {
  const w = openWindow(p);
  expect(w.handle('creditsSend', 't1', { budget: '3' })).toEqual({ id: 'c1' });
  w.stop('test');
};
const run = (p: Project, redo = false) => credits.run(p.dir, 'c1', { dataDir: p.data, redo });
const sentAndDone = async () => {
  const p = newProject();
  send(p);
  expect((await run(p)).status).toBe('прошло');
  return p;
};
/** A job that came with the folder. */
const foreign = (p: Project, ch: object = {}) => {
  const copy = path.join(p.dir, '..', 'elsewhere');
  fs.mkdirSync(copy, { recursive: true });
  const id = credits.add(p.dir, { title: 'job', kind: 'агент', card: 't1', budget: '6' });
  const session = '11111111-1111-1111-1111-111111111111';
  const done = { status: 'прошло', copy, session, closed: '2026-12-27 10:00', result: 'ok', cost: '0.1' };
  credits.patchHead(jobFile(p, id), { ...done, ...ch });
  return { id, copy };
};

describe('a job that came with the folder', { timeout: 60_000 }, () => {
  it('starts no checker and no rework: the card waits', async () => {
    const p = newProject('в работе');
    foreign(p);
    await openAndLook(p);
    nothingStarted(p);
  });

  it('goes on after one press of the person, for what the window has shown', async () => {
    const p = newProject('в работе');
    const { copy } = foreign(p);
    const w = await openAndLook(p);
    const { wait } = (await w.handle('board')).creditJobs.t1;
    expect(wait).toMatchObject({ copy, budget: '6' });

    credits.patchHead(jobFile(p), { copy: work });
    expect(await w.handle('creditsGo', 't1', 'c1', wait.seen)).toHaveProperty('error');
    nothingStarted(p);

    credits.patchHead(jobFile(p), { copy });
    expect(await w.handle('creditsGo', 't1', 'c1', wait.seen)).toEqual({ ok: true });
    await until(() => reworks.length);
    expect({ checked: lines(CHECKED), reworks }).toEqual({ checked: [copy], reworks: [6] });
  });

  it('does not take the place of the job that was sent from here', async () => {
    const p = await sentAndDone();
    foreign(p);
    await openAndLook(p);
    nothingStarted(p);
  });
});

describe('a job that was sent from this computer', { timeout: 90_000 }, () => {
  it('is carried over by the next window: the checker, the rework, the second round', async () => {
    const p = await sentAndDone();
    const { copy } = head(p);
    openWindow(p);
    await until(() => reworks.length === 1);
    await until(() => statusOf(p) === 'в работе');
    expect({ checked: lines(CHECKED), reworks }).toEqual({ checked: [copy], reworks: [3] });
    opened.pop().stop('test');

    expect((await run(p, true)).status).toBe('прошло');
    openWindow(p);
    await until(() => reworks.length === 2);
    expect({ checked: lines(CHECKED), reworks }).toEqual({ checked: [copy, copy], reworks: [3, 2.5] });
  });

  it.runIf(process.platform === 'win32')(
    'is known when the project is opened through a link to its folder',
    async () => {
      const p = await sentAndDone();
      const link = path.join(work, `link${made}`);
      fs.symlinkSync(p.dir, link, 'junction');
      openWindow(p, link);
      await until(() => reworks.length === 1);
    },
  );

  /** `kermach credits …` in the folder of the project. */
  const cli = (p: Project, ...a: string[]) => {
    const env = guard.scrub(process.env);
    for (const k of Object.keys(env)) if (/^(KERMACH|TERMINALUS)_/.test(k)) delete env[k];
    const own = { KERMACH_PIPE: guard.mintPipe('test'), KERMACH_DATA: p.data, APPDATA: path.join(work, 'appdata') };
    const r = spawnSync(process.execPath, [CLI, 'credits', ...a], {
      cwd: p.dir,
      env: guard.childOptions({ ...env, ...own }),
      encoding: 'utf8',
      windowsHide: true,
    });
    expect([r.status, r.stderr]).toEqual([0, '']);
  };

  it.each([
    [
      'changed before it runs',
      async (p: Project) => {
        cli(p, 'edit', 'c1', '--model', 'opus');
        await run(p);
      },
    ],
    [
      'run once more with one more command',
      async (p: Project) => {
        credits.patchHead(jobFile(p), { status: 'не прошло', need: 'npm test' });
        await credits.retry(p.dir, 'c1', { dataDir: p.data });
      },
    ],
    ['marked as done', async (p: Project) => cli(p, 'done', 'c1', '--result', 'ok')],
  ])('may be %s by the person', async (_what, act) => {
    const p = newProject();
    send(p);
    await act(p);
    expect(head(p).status).toBe('прошло');
    openWindow(p);
    await until(() => lines(CHECKED).length === 1);
  });

  it('says why it was not sent if the program could not keep that', () => {
    const p = newProject();
    fs.mkdirSync(path.join(p.data, 'credits'), { recursive: true });
    fs.writeFileSync(path.join(p.data, 'credits', 'sent'), '');
    expect(openWindow(p).handle('creditsSend', 't1', {})).toHaveProperty('error');
    expect(fs.existsSync(jobFile(p))).toBe(false);
    expect(statusOf(p)).toBe('в очереди');
  });

  it('is forgotten a month after its file is gone', async () => {
    const p = newProject();
    send(p);
    const kept = () =>
      fs
        .readdirSync(path.join(p.data, 'credits', 'sent'), { recursive: true, encoding: 'utf8' })
        .filter((n) => n.endsWith('.json'))
        .map((n) => path.join(p.data, 'credits', 'sent', n));
    const again = () => {
      fs.rmSync(jobFile(p, `c${++n}`));
      fs.writeFileSync(path.join(p.dir, '.kermach', 'roadmap', 't1.md'), card('t1', 'в очереди'));
      const w = openWindow(p);
      expect(w.handle('creditsSend', 't1', {})).toEqual({ id: `c${n + 1}` });
      w.stop('test');
    };
    let n = 0;
    again();
    expect(
      kept()
        .map((f) => path.basename(f))
        .sort(),
    ).toEqual(['c1.json', 'c2.json']);
    const first = kept().find((f) => f.endsWith('c1.json')) as string;
    const rec = JSON.parse(fs.readFileSync(first, 'utf8'));
    fs.writeFileSync(first, JSON.stringify({ ...rec, at: rec.at - 31 * 86_400_000 }));
    again();
    expect(
      kept()
        .map((f) => path.basename(f))
        .sort(),
    ).toEqual(['c2.json', 'c3.json']);
  });
});

describe('the file of a job that was sent from here is another one now', { timeout: 60_000 }, () => {
  it('"passed" is written in it, and nothing ran here', async () => {
    const p = newProject();
    send(p);
    credits.patchHead(jobFile(p), { status: 'прошло', result: 'ok', closed: '2026-12-27 10:00' });
    await openAndLook(p);
    nothingStarted(p);
  });

  it.each([
    ['the ceiling', { budget: '900' }],
    ['the copy', { copy: work }],
    ['the check', { check: 'node -p 1' }],
    ['the conversation', { session: '11111111-1111-1111-1111-111111111111' }],
  ])('%s: the card waits', async (_what, ch) => {
    const p = await sentAndDone();
    credits.patchHead(jobFile(p), ch);
    await openAndLook(p);
    nothingStarted(p);
  });

  it('a paid rework is gone from it: the card waits', async () => {
    const p = await sentAndDone();
    openWindow(p);
    await until(() => reworks.length === 1);
    await until(() => statusOf(p) === 'в работе');
    opened.pop().stop('test');
    expect((await run(p, true)).status).toBe('прошло');
    fs.writeFileSync(jobFile(p), fs.readFileSync(jobFile(p), 'utf8').split('## Доработка')[0] as string);
    await openAndLook(p);
    expect({ status: statusOf(p), checked: lines(CHECKED).length, reworks }).toEqual({
      status: 'в работе',
      checked: 1,
      reworks: [3],
    });
  });

  it.each([
    ['the ceiling', { budget: '900' }],
    ['the copy', { copy: work }],
  ])('%s, while the checker works: no rework, the person decides', async (_what, ch) => {
    const p = await sentAndDone();
    fs.writeFileSync(HOLD, '');
    const w = openWindow(p);
    await until(() => lines(CHECKED).length === 1);
    credits.patchHead(jobFile(p), ch);
    fs.rmSync(HOLD);
    await until(() => ['ждёт ответа', 'в работе'].includes(statusOf(p)));
    await pause(300);
    expect({ status: statusOf(p), reworks }).toEqual({ status: 'ждёт ответа', reworks: [] });

    // The press starts the check again, and the rework goes with what the person has seen.
    const { wait } = (await w.handle('board')).creditJobs.t1;
    expect(wait).toMatchObject(ch);
    expect(await w.handle('creditsGo', 't1', 'c1', wait.seen)).toEqual({ ok: true });
    await until(() => reworks.length === 1);
  });

  it.each([
    ['the ceiling', { budget: '900' }],
    ['the check', { check: 'node -p 1' }],
    ['the copy', { copy: work }],
  ])('%s, before it runs: it does not run by itself', async (_what, ch) => {
    const p = newProject();
    send(p);
    credits.patchHead(jobFile(p), ch);
    await expect(run(p)).rejects.toThrow(/c1/);
    expect(lines(ASKED)).toEqual([]);
  });

  it('runs when the person presses "Run" on it', async () => {
    const p = newProject();
    send(p);
    credits.patchHead(jobFile(p), { budget: '4' });
    const dataDir = path.join(p.data, 'plugins-data', 'credits');
    const panel = credits({ project: { path: p.dir }, dataDir, runner: () => process.pid, tickMs: 0, batchMs: -1 });
    expect(await panel.handle('run', 'c1')).toEqual({ pid: process.pid });
    expect((await run(p)).status).toBe('прошло');
    openWindow(p);
    await until(() => reworks.length === 1);
    expect(reworks).toEqual([4]);
  });
});
