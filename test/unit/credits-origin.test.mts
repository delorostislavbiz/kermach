// A card that went to credits comes back by itself only from a job that was sent from this computer and finished here:
// then it is "done", the checker is called, and its remarks start a rework. Any other job file in the folder of the
// project waits for the person. The folder a job works in is a copy of this project made for this job, and no other.
// The checker and claude are stand-ins, the runner and the copy of the project are real.
// The modules are the built ones (dist/): the build is made before the tests (`pnpm run build`).
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, describe, expect, it, vi } from 'vite-plus/test';

const require = createRequire(import.meta.url);
const guard = require('../guard.cjs');
const { trustFolders } = require('../trusted.cjs');
const ROOT = path.join(import.meta.dirname, '..', '..');
const CLI = path.join(ROOT, 'dist', 'bin', 'kermach.cjs');

const work = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-credits-origin-')));
const CHECKED = path.join(work, 'checked.txt');
const ASKED = path.join(work, 'asked.txt');
const HOLD = path.join(work, 'hold');
const IN_COPY = path.join(work, 'in-copy.js');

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
// One turn of claude, $0.5; the file "in-copy.js", if there is one, is what it does in the copy.
fs.writeFileSync(
  path.join(work, 'claude.js'),
  `require('fs').appendFileSync(${JSON.stringify(ASKED)}, process.cwd() + '\\n');
if (require('fs').existsSync(${JSON.stringify(IN_COPY)})) require(${JSON.stringify(IN_COPY)});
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
// The person's answers about the folders are read here, not on this computer.
process.env.KERMACH_PIPE = guard.mintPipe('test');
process.env.KERMACH_DATA = path.join(work, 'data');
process.env.KERMACH_GRADER = path.join(work, 'checker.js');
process.env.KERMACH_CREDITS_CLAUDE = path.join(work, 'claude.js');

/** Where the programs were started from here: the folder, and the folder after -C. */
let places: string[] = [];
const processes = require('node:child_process');
for (const name of ['execFile', 'spawn', 'spawnSync', 'execFileSync']) {
  processes[name] = new Proxy(processes[name], {
    apply(real, self, args) {
      const list = Array.isArray(args[1]) ? args[1] : [];
      const options = args.find((a, i) => i > 0 && a && typeof a === 'object' && !Array.isArray(a));
      places.push(String(options?.cwd || ''), ...list.filter((_a: string, i: number) => list[i - 1] === '-C'));
      return Reflect.apply(real, self, args);
    },
  });
}

const credits = require('../../plugins/credits/main.js');
const origin = require('../../plugins/credits/origin.js');
const projectKey = require('../../plugins/roadmap/project-key.js');
const board = require('../../plugins/roadmap/board.js');
const allow = require('../../plugins/roadmap/check-allow.js');
const roadmap = require('../../plugins/roadmap/main.js');

const lines = (file: string) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim().split('\n') : []);
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = (what: () => unknown) =>
  vi.waitFor(async () => expect(await what()).toBeTruthy(), { timeout: 20_000, interval: 50 });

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
  for (const f of [CHECKED, ASKED, HOLD, IN_COPY]) fs.rmSync(f, { force: true });
  reworks = [];
});
afterAll(() => {
  credits.redoStart = redoStart;
  fs.rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const git = (cwd: string, ...a: string[]) => execFileSync('git', a, { cwd, stdio: 'pipe', windowsHide: true });
const card = (id: string, status: string) =>
  `---\nid: ${id}\nphase: f1\nstatus: ${status}\nkind: сделать\nagent: claude\ndepends: []\ncreated: 2026-12-26 21:46\n---\n# Card ${id}\nЧто сделать: x\nЗачем: y\nФайлы: \`a.txt\`\nКак проверить: \`node -v\`\nОсобые указания: —\nЧто сделано: —\nДоказательство: —\n`;

/** The person has allowed the command of the cards: without that no job of a card runs. */
const consent = (data: string, dir: string) => {
  const line = 'node -v';
  const given = { line, pattern: line, at: '2026-12-26 21:46' };
  allow.approve(path.join(data, 'plugins-data', 'roadmap'), dir, { id: 't0', check_run: line }, given);
};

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
  consent(data, dir);
  // The jobs that run here ask in the folder of this process, the `kermach` command in the one of the project.
  for (const d of [process.env.KERMACH_DATA, data]) trustFolders(d, dir);
  return { dir, data, bag: {} as any };
};
type Project = ReturnType<typeof newProject>;

const jobFile = (p: Project, id = 'c1') => path.join(p.dir, '.kermach', 'credits', `${id}.md`);
const head = (p: Project, id = 'c1') => credits.get(p.dir, id).head;
const statusOf = (p: Project, id = 't1') => board.read(p.dir).cards.find((c: any) => c.id === id).status;

/** The roadmap of a project window. */
const openWindow = (p: Project, dir = p.dir, set = (v: any) => (p.bag = v)) => {
  const log: string[] = [];
  const boards: any[] = [];
  const w = roadmap({
    project: { path: dir, id: 'p' },
    dataDir: path.join(p.data, 'plugins-data', 'roadmap'),
    log: (m: string) => log.push(m),
    send: (channel: string, b: any) => {
      if (channel === 'board') boards.push(b);
      return true;
    },
    notify: () => {},
    settings: { get: () => p.bag, set },
    terminals: async () => ({ tabs: [] }),
    onState: () => () => {},
    openTab: async () => ({ error: 'no' }),
    readTab: async () => ({ text: '' }),
    writeTab: async () => ({ error: 'no' }),
    showTab: () => {},
    agents: () => [],
  });
  opened.push(w);
  return Object.assign(w, { log, boards });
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

/** The copy of the project for the job, as the runner makes it. */
const newCopy = (p: Project, id = 'c1') => {
  const copy = path.join(p.dir, '..', `credits-${id}`);
  git(p.dir, 'worktree', 'add', '-q', '-b', `kermach/credits-${id}`, copy);
  for (const d of [process.env.KERMACH_DATA, p.data]) trustFolders(d, copy);
  return { copy, branch: `kermach/credits-${id}` };
};
/** Another repository on the disk, with work that is not committed. */
const neighbour = (p: Project) => {
  const dir = path.join(p.dir, '..', 'neighbour');
  fs.mkdirSync(dir, { recursive: true });
  git(dir, 'init', '-q');
  fs.writeFileSync(path.join(dir, 'b.txt'), 'one\n');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'start');
  fs.writeFileSync(path.join(dir, 'b.txt'), 'two\n');
  return dir;
};
const slashes = (p: string) => p.replaceAll(path.sep, '/');
/** The index of such a folder, as it was made: git writes it anew when it looks at the files there. */
const indexes = new Map<string, Buffer>();
/** A folder of the project that git takes for a repository. */
const inside = (p: Project, dir = path.join(p.dir, 'assets', 'data')) => {
  const index = path.join(dir, 'index');
  for (const d of ['objects', 'refs']) fs.mkdirSync(path.join(dir, d), { recursive: true });
  const settings = ['repositoryformatversion = 0', 'bare = false', `worktree = ${slashes(dir)}`];
  fs.writeFileSync(path.join(dir, 'HEAD'), 'ref: refs/heads/main\n');
  fs.writeFileSync(path.join(dir, 'config'), ['[core]', ...settings, ''].join('\n'));
  fs.writeFileSync(path.join(dir, 'b.txt'), 'one\n');
  git(dir, 'add', 'b.txt');
  // The time of the file is not the one in the index: "status" sees it and leaves its trace.
  const timeOf = (year: number) => fs.utimesSync(path.join(dir, 'b.txt'), new Date(year, 0), new Date(year, 0));
  timeOf(2020);
  const before = fs.readFileSync(index);
  git(dir, 'status');
  expect(fs.readFileSync(index).equals(before)).toBe(false);
  timeOf(2021);
  indexes.set(dir, fs.readFileSync(index));
  return dir;
};
const FOLDERS = [
  ['another repository', neighbour],
  ['a folder inside the project', inside],
] as const;
/** Nothing was started in the folder, and nothing is recorded there. */
const untouched = (dir: string) => {
  const here = (p: string) => !!p && !path.relative(dir, p).startsWith('..') && !path.isAbsolute(path.relative(dir, p));
  expect(places.filter(here)).toEqual([]);
  const index = indexes.get(dir);
  if (index) expect(fs.readFileSync(path.join(dir, 'index')).equals(index)).toBe(true);
  if (fs.existsSync(path.join(dir, '.git'))) expect(String(git(dir, 'rev-list', '--count', 'HEAD')).trim()).toBe('1');
};
/** The Credits panel of a project window. */
const openPanel = (p: Project) => {
  const dataDir = path.join(p.data, 'plugins-data', 'credits');
  return credits({ project: { path: p.dir }, dataDir, runner: () => process.pid, tickMs: 0, batchMs: -1 });
};
const waitOf = async (w: any) => (await w.handle('board')).creditJobs.t1.wait;
/** What is kept of the jobs that were sent goes away, as if it was never kept: only the spending journal is left. */
const onlyJournal = (p: Project) => fs.rmSync(path.join(p.data, 'credits', 'sent'), { recursive: true });
/** The job is kept with what its file says now, as after a press of the person. */
const keep = (p: Project) => origin.accept(p.dir, p.data, credits.get(p.dir, 'c1'), 0);
/** What the spending journal says of the job. */
const byJournal = async (p: Project, dir = p.dir) => {
  await origin.look(p.data);
  const j = credits.get(p.dir, 'c1');
  return { known: origin.known(dir, p.data, j), passed: origin.passed(dir, p.data, j, 0) };
};

// divergence: D-097 (the texts of the card)
describe('a job that came with the folder', { timeout: 60_000 }, () => {
  it('starts no checker and no rework: the card waits', async () => {
    const p = newProject('в работе');
    foreign(p);
    await openAndLook(p);
    nothingStarted(p);
  });

  it.each(['в работе', 'ждёт ответа'])(
    'is shown as waiting in a panel that is open, the card is "%s"',
    async (status) => {
      const p = newProject(status);
      foreign(p);
      const w = openWindow(p);
      await until(async () => (await waitOf(w))?.why === 'origin');
    },
  );

  it('goes on after one press of the person, for what the window has shown', async () => {
    const p = newProject('в работе');
    const { copy, branch } = newCopy(p);
    foreign(p, { copy, branch });
    const w = await openAndLook(p);
    const wait = await waitOf(w);
    expect(wait).toMatchObject({ copy, budget: '6' });

    credits.patchHead(jobFile(p), { copy: work });
    expect(await w.handle('creditsGo', 't1', 'c1', wait.seen)).toHaveProperty('error');
    nothingStarted(p);

    credits.patchHead(jobFile(p), { copy });
    expect(await w.handle('creditsGo', 't1', 'c1', wait.seen)).toEqual({ ok: true });
    await until(() => reworks.length);
    expect({ checked: lines(CHECKED), reworks }).toEqual({ checked: [copy], reworks: [6] });
  });

  it.each(FOLDERS)('names %s as its copy: the folder is not touched', async (_what, make) => {
    const p = newProject('в работе');
    const copy = make(p);
    foreign(p, { copy, branch: 'kermach/credits-c1' });
    places = [];
    const panel = openPanel(p);
    const asked = vi.spyOn(fs, 'existsSync');
    await panel.handle('list');
    const w = await openAndLook(p);
    await panel.handle('list');
    const seen = asked.mock.calls.map(([f]) => String(f)).filter((f) => f === copy);
    asked.mockRestore();
    expect(seen).toEqual([]);
    nothingStarted(p);
    untouched(copy);

    // "Continue" is not for such a copy: the card says why, and goes back to the queue.
    const first = await waitOf(w);
    expect(await w.handle('creditsGo', 't1', 'c1', first.seen)).toHaveProperty('error');
    const second = await waitOf(w);
    expect([first.why, second.why]).toEqual(['origin', 'copy']);
    nothingStarted(p);
    expect(await w.handle('creditsGo', 't1', 'c1', second.seen)).toEqual({ ok: true });
    expect(statusOf(p)).toBe('в очереди');
    await pause(500);
    expect({ checked: lines(CHECKED), reworks }).toEqual({ checked: [], reworks: [] });
    untouched(copy);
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

  it('has a launch record the window could not keep: the next window keeps it, and the checker is called once', async () => {
    const p = await sentAndDone();
    const waiting = () => {
      const dir = path.join(p.data, 'plugins-data', 'roadmap', 'cred-run-later');
      return fs.existsSync(dir) ? fs.readdirSync(dir) : [];
    };
    const launches = () => Object.values(p.bag.runs ?? {}).flatMap((r: any) => (r.t1 ? [r.t1.credits] : []));
    // The settings take no launch record: they are too big, say.
    openWindow(p, p.dir, (v) => (v.runs ? { ...p.bag, refused: 'too big' } : (p.bag = v)));
    await until(() => waiting().length === 1);
    expect({ status: statusOf(p), launches: launches(), checked: lines(CHECKED) }).toEqual({
      status: 'готово',
      launches: [],
      checked: [],
    });
    opened.pop().stop('test');

    openWindow(p);
    await until(() => reworks.length === 1);
    expect({ waiting: waiting(), launches: launches(), checked: lines(CHECKED) }).toEqual({
      waiting: [],
      launches: ['c1'],
      checked: [head(p).copy],
    });
  });

  it('gets its remarks after the answer about the folder, when the person has taken it back meanwhile', async () => {
    const p = await sentAndDone();
    fs.writeFileSync(HOLD, '');
    const w = openWindow(p);
    await until(() => lines(CHECKED).length === 1);
    const trust = require('../../dist/main/folder-trust.js') as typeof import('../../main/folder-trust.ts');
    const say = (answer: 'yes' | 'no') => trust.sayTrust(String(process.env.KERMACH_DATA), trust.lookAt(p.dir), answer);
    say('no');
    const before = fs.readFileSync(jobFile(p), 'utf8');
    fs.rmSync(HOLD);
    await until(() => w.log.some((l) => /не доверяют|not trusted/.test(l)));
    // The folder is asked about every five seconds: more than two times.
    await pause(1000);
    // The code map of the project is made meanwhile, on a busy computer as late as this.
    const ofCard = () => w.log.filter((l) => !l.startsWith('карта кода'));
    const told = ofCard();
    await pause(11_000);
    expect(ofCard()).toEqual(told);
    expect(told.filter((l) => /не доверяют|not trusted/.test(l))).toHaveLength(1);
    expect({ status: statusOf(p), reworks, job: fs.readFileSync(jobFile(p), 'utf8') }).toEqual({
      status: 'готово',
      reworks: [],
      job: before,
    });
    say('yes');
    await until(() => reworks.length === 1);
    await until(() => statusOf(p) === 'в работе');
    expect({ checked: lines(CHECKED).length, reworks }).toEqual({ checked: 1, reworks: [3] });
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

  it('waits for the person if only the spending journal has it', async () => {
    const p = newProject('в работе');
    credits.add(p.dir, { title: 'job', kind: 'агент', budget: '3' });
    expect((await run(p)).status).toBe('прошло');
    onlyJournal(p);
    credits.patchHead(jobFile(p), { card: 't1', budget: '900' });
    const w = await openAndLook(p);
    nothingStarted(p);
    const wait = await waitOf(w);
    expect(wait).toMatchObject({ why: 'origin', budget: '900' });
    // After the press all goes on as it did.
    expect(await w.handle('creditsGo', 't1', 'c1', wait.seen)).toEqual({ ok: true });
    await until(() => reworks.length === 1);
    expect(lines(CHECKED)).toEqual([head(p).copy]);
  });

  it('is still shown as one of this computer by the spending journal, but nothing goes on by it', async () => {
    const p = await sentAndDone();
    onlyJournal(p);
    // More turns after it than one look at the end of the journal takes.
    const file = path.join(p.data, 'credits', 'journal.jsonl');
    const row = { at: Date.now(), project: p.dir, session: 'x', model: 'm'.repeat(1000), cost: 0, kind: 'success' };
    fs.appendFileSync(file, `${JSON.stringify(row)}\n`.repeat(5000));
    expect(await byJournal(p)).toEqual({ known: true, passed: false });
  });

  it.runIf(process.platform === 'win32')('is known by the journal through a link to the folder', async () => {
    const p = await sentAndDone();
    onlyJournal(p);
    const link = path.join(work, `link${made}`);
    fs.symlinkSync(p.dir, link, 'junction');
    expect((await byJournal(p, link)).known).toBe(true);
  });

  it.each([
    ['of another project', { project: work }],
    ['of another job', { job: 'c2' }],
    ['of another conversation', { session: '11111111-1111-1111-1111-111111111111' }],
    ['of a turn that failed', { kind: 'error' }],
  ])('is not known by a row of the journal %s', async (_what, ch) => {
    const p = await sentAndDone();
    onlyJournal(p);
    const file = path.join(p.data, 'credits', 'journal.jsonl');
    fs.writeFileSync(file, `${JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), ...ch })}\n`);
    expect(await byJournal(p)).toEqual({ known: false, passed: false });
    const w = await openAndLook(p);
    nothingStarted(p);
    expect((await waitOf(w)).why).toBe('origin');
  });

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
    [
      'marked as done with nothing kept of it',
      async (p: Project) => {
        onlyJournal(p);
        cli(p, 'done', 'c1', '--result', 'ok');
      },
    ],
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
    // A job of the panel does the same when it runs.
    fs.rmSync(jobFile(p, 'c3'));
    const last = kept().find((f) => f.endsWith('c3.json')) as string;
    const old = JSON.parse(fs.readFileSync(last, 'utf8'));
    fs.writeFileSync(last, JSON.stringify({ ...old, at: old.at - 31 * 86_400_000 }));
    const id = credits.add(p.dir, { title: 'job', kind: 'агент' });
    expect((await credits.run(p.dir, id, { dataDir: p.data })).status).toBe('прошло');
    expect(kept().map((f) => path.basename(f))).not.toContain('c3.json');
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

  it('a paid rework that only the spending journal knew is gone after one more run: the card waits', async () => {
    const p = await sentAndDone();
    openWindow(p);
    await until(() => reworks.length === 1);
    await until(() => statusOf(p) === 'в работе');
    opened.pop().stop('test');
    expect((await run(p, true)).status).toBe('прошло');
    onlyJournal(p);
    expect((await run(p)).status).toBe('прошло');
    fs.writeFileSync(jobFile(p), fs.readFileSync(jobFile(p), 'utf8').split('## Доработка')[0] as string);
    const w = await openAndLook(p);
    expect((await waitOf(w)).why).toBe('origin');
    expect(reworks).toEqual([3]);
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

    const wait = await waitOf(w);
    expect(wait).toMatchObject(ch);
    if ('copy' in ch) {
      expect(await w.handle('creditsGo', 't1', 'c1', wait.seen)).toHaveProperty('error');
      expect((await waitOf(w)).why).toBe('copy');
      expect(reworks).toEqual([]);
      return;
    }
    // The press starts the check again, and the rework goes with what the person has seen.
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

  // Such a job was not sent from a card: its run is what is kept of it.
  it('a card, a ceiling and a check are written in a job of the panel that ran here: the card waits', async () => {
    const p = newProject('в работе');
    credits.add(p.dir, { title: 'job', kind: 'агент' });
    expect((await run(p)).status).toBe('прошло');
    const mark = path.join(work, `check${made}`);
    const check = `node -e "fs.writeFileSync('${slashes(mark)}','')"`;
    credits.patchHead(jobFile(p), { card: 't1', budget: '900', check });
    const w = await openAndLook(p);
    nothingStarted(p);
    expect(await waitOf(w)).toMatchObject({ why: 'origin', budget: '900', check });
    expect(fs.existsSync(mark)).toBe(false);
    await expect(run(p)).rejects.toThrow(/c1/);
    expect(lines(ASKED)).toHaveLength(1);
  });

  it('a job of the panel that was changed by hand runs again from the terminal and keeps its copy', async () => {
    const p = newProject();
    credits.add(p.dir, { title: 'job', kind: 'агент' });
    const { copy } = await run(p);
    fs.appendFileSync(jobFile(p), 'And one thing more\n');
    expect((await openPanel(p).handle('list')).jobs[0].canRedo).toBe(true);
    expect(await run(p)).toMatchObject({ status: 'прошло', copy });
  });

  it('a job of the panel that also ran at another computer runs here again, in a copy of its own', async () => {
    const p = newProject();
    credits.add(p.dir, { title: 'job', kind: 'агент' });
    const first = (await run(p)).copy;
    const there = path.join(work, 'there');
    credits.patchHead(jobFile(p), { copy: there, session: '11111111-1111-1111-1111-111111111111' });
    const again = await run(p);
    expect(again.status).toBe('прошло');
    expect([first, there]).not.toContain(again.copy);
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

describe('the folder a job works in', { timeout: 90_000 }, () => {
  const branch = 'kermach/credits-c1';
  const passed = { status: 'прошло', session: '11111111-1111-1111-1111-111111111111', result: 'ok' };
  /** A job of the panel, without a card. */
  const job = (p: Project, ch: object = {}) => {
    credits.add(p.dir, { title: 'job', kind: 'агент' });
    credits.patchHead(jobFile(p), ch);
  };

  describe.each(FOLDERS)('%s', (_what, make) => {
    it('is not the copy of a job that ran here: the card waits', async () => {
      const p = await sentAndDone();
      const copy = make(p);
      credits.patchHead(jobFile(p), { copy });
      keep(p);
      places = [];
      const w = await openAndLook(p);
      nothingStarted(p);
      expect(await waitOf(w)).toMatchObject({ why: 'copy', copy });
      untouched(copy);
    });

    it('is not looked at by the checker for a launch record that was there before', async () => {
      const p = newProject('готово');
      const copy = make(p);
      foreign(p, { copy, branch });
      const rec = { sid: '', started: Date.now() - 1000, tries: 1, agent: 'claude', credits: 'c1', copy };
      p.bag = { runs: { [projectKey.keyOf(p.dir)]: { t1: rec } } };
      places = [];
      const w = openWindow(p);
      // Such a "done" is not one of this computer: the checker waits for the press, and then does not look there either.
      await until(async () => (await w.handle('board')).firstSight.t1);
      expect([statusOf(p), lines(CHECKED)]).toEqual(['готово', []]);
      untouched(copy);
      expect(await w.handle('firstCheck', 't1')).toEqual({ ok: true });
      await until(() => statusOf(p) === 'ждёт ответа');
      expect({ checked: lines(CHECKED), reworks }).toEqual({ checked: [], reworks: [] });
      untouched(copy);
    });

    it('is not used by a run: the job gets a copy of its own', async () => {
      const p = newProject();
      const copy = make(p);
      job(p, { copy, branch });
      places = [];
      expect(await run(p)).toMatchObject({ status: 'прошло' });
      expect(head(p).copy).not.toBe(copy);
      expect(lines(ASKED)).toEqual([head(p).copy]);
      untouched(copy);
    });

    it('is not used by a rework, "Changes", "Accept" and "Reject"', async () => {
      const p = newProject();
      const copy = make(p);
      job(p, { ...passed, copy, branch });
      places = [];
      credits.redoAdd(p.dir, 'c1', 'More work');
      await expect(run(p, true)).rejects.toThrow(/c1/);
      const panel = openPanel(p);
      expect(await panel.handle('redo', 'c1', 'More work')).toHaveProperty('error');
      for (const act of ['diff', 'accept', 'reject']) {
        await expect(credits[act](p.dir, 'c1')).rejects.toThrow(copy);
        expect(await panel.handle(act, 'c1')).toHaveProperty('error');
      }
      expect(head(p)).toMatchObject({ copy, status: 'прошло' });
      expect(lines(ASKED)).toEqual([]);
      untouched(copy);
    });
  });

  it.each([
    ['the project', (p: Project) => p.dir],
    ['the copy of another job', (p: Project) => newCopy(p, 'c2').copy],
    [
      'a copy with another branch',
      (p: Project) => {
        const own = path.join(p.dir, '..', 'own');
        git(p.dir, 'worktree', 'add', '-q', '-b', 'own', own);
        for (const d of [process.env.KERMACH_DATA, p.data]) trustFolders(d, own);
        return own;
      },
    ],
  ])('is not %s', async (_what, at) => {
    const p = newProject();
    const copy = at(p);
    job(p, { ...passed, copy, branch });
    for (const act of ['diff', 'accept', 'reject']) await expect(credits[act](p.dir, 'c1')).rejects.toThrow(copy);
    expect(fs.existsSync(path.join(copy, 'a.txt'))).toBe(true);
  });

  // The project is opened in a copy of itself with such a branch: only that it is the project says no.
  it('is not the project, also when the project is a copy with the branch of the job', async () => {
    const p = newProject();
    p.dir = newCopy(p).copy;
    job(p, { ...passed, copy: p.dir, branch });
    for (const act of ['diff', 'accept', 'reject']) await expect(credits[act](p.dir, 'c1')).rejects.toThrow(p.dir);
    expect(fs.existsSync(path.join(p.dir, 'a.txt'))).toBe(true);
  });

  // So answers a disk in memory: the folder is there, and the system does not tell its real path.
  it.runIf(process.platform === 'win32')('is known on a disk that does not tell real paths', async () => {
    const no = () => Object.assign(new Error('no real path'), { code: 'EISDIR' });
    const spies = [
      vi.spyOn(fs.realpath, 'native').mockImplementation(((_p: string, back: (e: Error) => void) => back(no())) as any),
      vi.spyOn(fs.realpathSync, 'native').mockImplementation(() => {
        throw no();
      }),
    ];
    try {
      const p = await sentAndDone();
      openWindow(p);
      await until(() => reworks.length === 1);
      expect(lines(CHECKED)).toEqual([head(p).copy]);
      await credits.diff(p.dir, 'c1');
    } finally {
      for (const s of spies) s.mockRestore();
    }
  });

  it('is not touched once the person trusts the project no more: neither taken in, nor thrown away, nor worked on', async () => {
    const p = await sentAndDone();
    const { copy } = head(p);
    fs.writeFileSync(path.join(copy, 'b.txt'), 'of the agent\n');
    const trust = require('../../dist/main/folder-trust.js') as typeof import('../../main/folder-trust.ts');
    trust.sayTrust(String(process.env.KERMACH_DATA), trust.lookAt(p.dir), 'no');
    const asked = lines(ASKED).length;
    const calls = [
      () => credits.accept(p.dir, 'c1'),
      () => credits.reject(p.dir, 'c1'),
      () => credits.diff(p.dir, 'c1', { stat: true }),
    ];
    for (const call of calls) await expect(Promise.resolve().then(call), String(call)).rejects.toThrow('not trusted');
    const next = newProject();
    send(next);
    trust.sayTrust(String(process.env.KERMACH_DATA), trust.lookAt(next.dir), 'no');
    await expect(run(next)).rejects.toMatchObject({ code: 'UNTRUSTED' });
    expect(lines(ASKED), 'no agent is started, no money is spent').toHaveLength(asked);
    expect(fs.readFileSync(path.join(copy, 'b.txt'), 'utf8')).toBe('of the agent\n');
    expect(fs.existsSync(path.join(p.dir, 'b.txt'))).toBe(false);
    expect(head(p)).toMatchObject({ copy });
    expect(head(p).decision ?? '').toBe('');
  });

  it('is recorded only while it is still the copy after the turn', async () => {
    const p = newProject();
    const other = neighbour(p);
    job(p);
    const to = `gitdir: ${slashes(path.join(other, '.git'))}`;
    fs.writeFileSync(
      IN_COPY,
      `const fs = require('fs'); fs.rmSync('.git'); fs.writeFileSync('.git', ${JSON.stringify(to)});`,
    );
    await run(p);
    expect(lines(ASKED)).toHaveLength(1);
    untouched(other);
  });

  it('may be deleted by the person: the next run makes another one, a rework says that it is gone', async () => {
    const p = await sentAndDone();
    const first = head(p).copy;
    fs.rmSync(first, { recursive: true, force: true });
    const panel = openPanel(p);
    expect((await panel.handle('list')).jobs[0].canRedo).toBe(false);
    expect((await panel.handle('redo', 'c1', 'x')).error).toContain('копии задания нет');
    expect((await run(p)).status).toBe('прошло');
    expect(head(p).copy).not.toBe(first);
  });

  // The system may open another folder by such a path than the one its text says: the text goes no further than the question.
  it.each([
    ['that is kept', false],
    ['that the person lets go on', true],
  ])('is used by the name git has for it, not as the file has it: a job %s', async (_what, press) => {
    const p = await sentAndDone();
    const { copy } = head(p);
    fs.mkdirSync(path.join(path.dirname(copy), 'x'));
    const written = [path.dirname(copy), 'x', '..', path.basename(copy)].join(path.sep);
    credits.patchHead(jobFile(p), { copy: written });
    if (!press) keep(p);
    places = [];
    if (press) {
      const w = await openAndLook(p);
      expect(await w.handle('creditsGo', 't1', 'c1', (await waitOf(w)).seen)).toEqual({ ok: true });
    } else openWindow(p);
    await until(() => reworks.length === 1);
    await until(() => statusOf(p) === 'в работе');
    opened.pop().stop('test');
    await credits.diff(p.dir, 'c1');
    expect((await run(p, true)).status).toBe('прошло');
    expect(lines(CHECKED)).toEqual([copy]);
    expect(places).toContain(copy);
    expect(places.filter((f) => f.split(/[\\/]/).includes('..'))).toEqual([]);
  });

  // Claude keeps a conversation by the folder it was started in.
  it('is the same for a rework as for the first run when the project is reached through a link', async () => {
    const p = newProject();
    const link = path.join(work, `link${made}`);
    fs.symlinkSync(path.dirname(p.dir), link, 'junction');
    p.dir = path.join(link, 'project');
    job(p);
    expect((await run(p)).status).toBe('прошло');
    credits.redoAdd(p.dir, 'c1', 'More work');
    expect((await run(p, true)).status).toBe('прошло');
    const [first, second] = lines(ASKED);
    expect(second).toBe(first);
  });

  // After a link ".." goes up from where the link leads, and in the text of the path from where the link lies.
  it.skipIf(process.platform === 'win32')('is the one the system opens, not the one the text says', async () => {
    const p = await sentAndDone();
    const { copy } = head(p);
    const [copies, name] = [path.basename(path.dirname(copy)), path.basename(copy)];
    fs.mkdirSync(path.join(p.dir, 'assets', 'a', 'b'), { recursive: true });
    fs.symlinkSync(path.join(p.dir, 'assets', 'a', 'b'), path.join(p.dir, 'link'));
    const other = inside(p, path.join(p.dir, 'assets', copies, name));
    const written = `${p.dir}/link/../../${copies}/${name}`;
    expect([path.resolve(written), fs.realpathSync.native(written)]).toEqual([copy, other]);
    credits.patchHead(jobFile(p), { copy: written });
    keep(p);
    places = [];
    const w = await openAndLook(p);
    nothingStarted(p);
    expect((await waitOf(w)).why).toBe('copy');
    for (const act of ['diff', 'accept', 'reject']) await expect(credits[act](p.dir, 'c1')).rejects.toThrow(written);
    untouched(other);
  });

  it.skipIf(process.platform === 'win32').each([
    ['a link and ".."', (p: Project) => `${p.dir}/link/../.git/worktrees/credits-c1`],
    ['a space at the end', (p: Project) => `${p.dir}/.git/worktrees/credits-c1 `],
  ])('has a file .git that is read as git reads it: %s', async (_what, to) => {
    const p = await sentAndDone();
    fs.mkdirSync(path.join(p.dir, 'assets', 'a'), { recursive: true });
    fs.symlinkSync(path.join(p.dir, 'assets', 'a'), path.join(p.dir, 'link'));
    fs.writeFileSync(path.join(head(p).copy, '.git'), `gitdir: ${to(p)}\n`);
    await expect(credits.diff(p.dir, 'c1')).rejects.toThrow('не копия этого проекта');
  });

  // On Windows two slashes at the beginning are the address of a server; one that is off holds the call for 21 seconds.
  it.runIf(process.platform === 'win32')('is not a server: it is not asked for anything', async () => {
    const p = await sentAndDone();
    const asked: string[] = [];
    const watch = (on: any, name: string) => {
      const real = on[name];
      vi.spyOn(on, name).mockImplementation((...a: any[]) => {
        if (typeof a[0] !== 'string' || !/^[\\/]{2}/.test(a[0])) return real.apply(on, a);
        asked.push(`${name} ${a[0]}`);
        throw Object.assign(new Error('no such server'), { code: 'ENOENT' });
      });
    };
    try {
      watch(fs.realpathSync, 'native');
      const sync = ['readFileSync', 'statSync', 'lstatSync', 'openSync', 'readdirSync', 'existsSync'];
      for (const name of sync) watch(fs, name);
      for (const name of ['stat', 'lstat', 'access', 'realpath', 'readFile']) watch(fs.promises, name);
      places = [];
      for (const copy of ['//server/share/copy', '\\\\server\\share\\copy']) {
        credits.patchHead(jobFile(p), { copy });
        const panel = openPanel(p);
        await panel.handle('list');
        for (const act of ['diff', 'accept', 'reject']) expect(await panel.handle(act, 'c1')).toHaveProperty('error');
        expect(await panel.handle('redo', 'c1', 'x')).toHaveProperty('error');
      }
      keep(p);
      const w = await openAndLook(p);
      nothingStarted(p);
      expect((await waitOf(w)).why).toBe('copy');
      expect([...asked, ...places.filter((f) => /^[\\/]{2}/.test(f))]).toEqual([]);
    } finally {
      vi.restoreAllMocks();
    }
  });

  // The disk of this computer by its network name stands for a server; an account without that right skips it.
  const share = `\\\\localhost\\${work[0]}$`;
  const workThere = share + work.slice(2);
  describe.runIf(process.platform === 'win32' && fs.existsSync(workThere))('a project on a server', () => {
    const onShare = () => {
      // For git a folder on a server is of somebody else; it is told about the folder of this test only.
      git(work, 'config', '--global', 'safe.directory', `%(prefix)/${slashes(workThere)}/*`);
      const p = newProject();
      p.dir = share + p.dir.slice(2);
      consent(p.data, p.dir);
      for (const d of [process.env.KERMACH_DATA, p.data]) trustFolders(d, p.dir);
      send(p);
      return p;
    };

    it('has its copy beside it: the job goes on by itself, "Changes" and "Accept" work', async () => {
      const p = onShare();
      fs.writeFileSync(IN_COPY, "require('fs').writeFileSync('b.txt', 'two\\n');");
      expect((await run(p)).status).toBe('прошло');
      expect(head(p).copy.toLowerCase().startsWith(share.toLowerCase())).toBe(true);
      expect((await openPanel(p).handle('list')).jobs[0].canRedo).toBe(true);
      openWindow(p);
      await until(() => reworks.length === 1);
      await until(() => statusOf(p) === 'в работе');
      opened.pop().stop('test');
      expect(lines(CHECKED)).toHaveLength(1);
      expect((await run(p, true)).status).toBe('прошло');
      // The card came with the state of the project the copy was made of.
      expect((await credits.diff(p.dir, 'c1', { stat: true })).files.map((f: any) => f.path)).toEqual([
        '.kermach/roadmap/t1.md',
        'b.txt',
      ]);
      expect(await credits.accept(p.dir, 'c1')).toMatchObject({ merged: ['b.txt'], removed: true });
      expect(fs.existsSync(path.join(p.dir, 'b.txt'))).toBe(true);
    });

    it('has a copy that "Reject" takes away', async () => {
      const p = onShare();
      expect((await run(p)).status).toBe('прошло');
      const { copy } = head(p);
      expect(await credits.reject(p.dir, 'c1')).toMatchObject({ id: 'c1' });
      expect(fs.existsSync(copy)).toBe(false);
    });

    it('asks no other server and no other share that the file of a job names', async () => {
      const p = onShare();
      expect((await run(p)).status).toBe('прошло');
      const other = (f: unknown) =>
        typeof f === 'string' &&
        /^[\\/]{2}/.test(f) &&
        !path.resolve(f).toLowerCase().startsWith(`${share.toLowerCase()}\\`);
      const asked: string[] = [];
      const watch = (on: any, name: string) => {
        const real = on[name];
        vi.spyOn(on, name).mockImplementation((...a: any[]) => {
          if (!other(a[0])) return real.apply(on, a);
          asked.push(`${name} ${a[0]}`);
          throw Object.assign(new Error('no such server'), { code: 'ENOENT' });
        });
      };
      try {
        for (const on of [fs.realpathSync, fs.realpath]) watch(on, 'native');
        for (const name of ['readFileSync', 'statSync', 'lstatSync', 'openSync', 'readdirSync', 'existsSync'])
          watch(fs, name);
        for (const name of ['stat', 'lstat', 'access', 'realpath', 'readFile']) watch(fs.promises, name);
        places = [];
        const names = [
          '\\\\server\\share\\copy',
          '//localhost/other/copy',
          '\\\\?\\UNC\\server\\share\\copy',
          '\\\\.\\x\\copy',
        ];
        for (const copy of names) {
          credits.patchHead(jobFile(p), { copy });
          const panel = openPanel(p);
          await panel.handle('list');
          for (const act of ['diff', 'accept', 'reject']) {
            expect((await panel.handle(act, 'c1')).error).toContain('не копия этого проекта');
          }
          expect(await panel.handle('redo', 'c1', 'x')).toHaveProperty('error');
        }
        expect([...asked, ...places.filter(other)]).toEqual([]);
      } finally {
        vi.restoreAllMocks();
      }
    });
  });
});
