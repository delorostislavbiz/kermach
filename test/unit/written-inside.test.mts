// The files the program writes into the folder of a project stay there: the answer of a person in a card, the files of the jobs on
// credits in the copy that is taken in, the files of a task. What lies outside of the folder is as it was.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vite-plus/test';
import { COMMAND, commandEnv } from '../kermach-code.ts';

const require = createRequire(import.meta.url);
const guard = require('../guard.cjs');
const work = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-written-inside-')));
afterAll(() => fs.rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
fs.writeFileSync(
  path.join(work, 'gitconfig'),
  '[user]\n\tname = t\n\temail = t@t\n[core]\n\tautocrlf = false\n[init]\n\tdefaultBranch = main\n\ttemplateDir =\n',
);
Object.assign(process.env, {
  KERMACH_PIPE: guard.mintPipe('test'),
  KERMACH_DATA: path.join(work, 'data'),
  GIT_CONFIG_GLOBAL: path.join(work, 'gitconfig'),
  GIT_CONFIG_NOSYSTEM: '1',
});
const { trustFolders } = require('../trusted.cjs');
const grader = require('../../plugins/roadmap/grader.js');
const credits = require('../../plugins/credits/main.js');
const tasks = require('../../plugins/tasks/store.js');
const request = require('../../plugins/credits/request.js');
const batch = require('../../plugins/credits/batch.js');
const automations = require('../../plugins/automations/store.js');
const multi = require('../../plugins/git/multi.js');
const handoff = require('../../plugins/history/handoff.js');
const codeAsked = require('../../plugins/roadmap/codemap/asked.js');

let made = 0;
/** A project with one card, and a folder beside it with a file. */
const start = () => {
  const root = path.join(work, `p${++made}`);
  const [dir, other] = [path.join(root, 'project'), path.join(root, 'other')];
  const cards = path.join(dir, '.kermach', 'roadmap');
  for (const d of [cards, other]) fs.mkdirSync(d, { recursive: true });
  const card = path.join(cards, 't1.md');
  fs.writeFileSync(card, '---\nid: t1\nphase: f1\nstatus: ждёт ответа\nkind: сделать\nagent: claude\n---\n# Card\n');
  fs.writeFileSync(path.join(other, 'a.txt'), 'mine\n');
  const outside = () =>
    Object.fromEntries(fs.readdirSync(other).map((n) => [n, fs.readFileSync(path.join(other, n), 'utf8')]));
  return { root, dir, other, card, outside };
};
const MINE = { 'a.txt': 'mine\n' };
const link = (to: string, at: string) => fs.symlinkSync(to, at, 'junction');

describe('the answer of a person', () => {
  it('goes into the card through a new file of its own', () => {
    const p = start();
    const data = path.join(p.root, 'data');
    fs.mkdirSync(data);
    fs.linkSync(path.join(p.other, 'a.txt'), `${p.card}.${process.pid}.tmp`);
    grader.answer(data, p.dir, 't1', 'yes');
    expect(p.outside()).toEqual(MINE);
    expect(fs.readFileSync(p.card, 'utf8')).toContain('yes');
  });
});

describe('the files of the jobs on credits', { timeout: 60_000 }, () => {
  const git = (cwd: string, ...a: string[]) => execFileSync('git', a, { cwd, stdio: 'pipe', windowsHide: true });
  /** A job that has passed, with its copy. */
  const passed = () => {
    const p = start();
    git(p.dir, 'init', '-q');
    git(p.dir, 'add', '-A');
    git(p.dir, 'commit', '-qm', 'start');
    trustFolders(process.env.KERMACH_DATA, p.dir);
    const id: string = credits.add(p.dir, { title: 'job', kind: 'агент' });
    const [copy, branch] = [path.join(p.root, 'credits-c1'), 'kermach/credits-c1'];
    git(p.dir, 'worktree', 'add', '-q', '-b', branch, copy);
    trustFolders(process.env.KERMACH_DATA, copy);
    fs.writeFileSync(path.join(copy, 'b.txt'), 'of the agent\n');
    const file = path.join(p.dir, '.kermach', 'credits', `${id}.md`);
    credits.patchHead(file, { status: 'прошло', result: 'ok', closed: '2026-12-29 10:00', copy, branch });
    return { ...p, id, copy, file };
  };

  it('go into the copy, and the copy is taken in', async () => {
    const p = passed();
    await credits.accept(p.dir, p.id);
    expect(fs.readFileSync(path.join(p.dir, 'b.txt'), 'utf8')).toBe('of the agent\n');
  });

  it.each([
    [
      'the folder of the jobs',
      (p: ReturnType<typeof passed>) => link(p.other, path.join(p.copy, '.kermach', 'credits')),
    ],
    [
      'the folder above it',
      (p: ReturnType<typeof passed>) => {
        fs.rmSync(path.join(p.copy, '.kermach'), { recursive: true });
        fs.mkdirSync(path.join(p.other, 'credits'));
        link(p.other, path.join(p.copy, '.kermach'));
      },
    ],
  ])('go nowhere when %s lies elsewhere, and the job stays', async (_what, change) => {
    const p = passed();
    change(p);
    const before = fs.readFileSync(p.file, 'utf8');
    await expect(credits.accept(p.dir, p.id)).rejects.toThrow('.kermach');
    const left = (fs.readdirSync(p.other, { recursive: true }) as string[]).filter((n) => n !== 'credits');
    expect(left).toEqual(['a.txt']);
    expect(fs.readFileSync(p.file, 'utf8')).toBe(before);
    expect(fs.existsSync(path.join(p.dir, 'b.txt'))).toBe(false);
  });
});

describe('the files of a task', () => {
  const task = () => {
    const p = start();
    const id: string = tasks.add(p.dir, { title: 'job' });
    const from = path.join(p.root, 'note.txt');
    fs.writeFileSync(from, 'note\n');
    return { ...p, id, from, files: path.join(p.dir, '.kermach', 'tasks', 'files') };
  };

  it('are kept with the task, given back and deleted', () => {
    const p = task();
    expect(tasks.attach(p.dir, p.id, p.from)).toBe('note.txt');
    const at = tasks.filePath(p.dir, p.id, 'note.txt');
    expect(fs.readFileSync(at, 'utf8')).toBe('note\n');
    tasks.detach(p.dir, p.id, 'note.txt');
    expect(fs.existsSync(at)).toBe(false);
  });

  it.each([
    ['of this task', (p: ReturnType<typeof task>) => (fs.mkdirSync(p.files), link(p.other, path.join(p.files, p.id)))],
    ['of all tasks', (p: ReturnType<typeof task>) => (fs.mkdirSync(path.join(p.other, p.id)), link(p.other, p.files))],
  ])('are not written, opened or deleted when the folder %s lies elsewhere', (_what, change) => {
    const p = task();
    change(p);
    const [theirs] = [path.join(p.other, p.id), p.other].filter((d) => fs.existsSync(d));
    fs.writeFileSync(path.join(theirs!, 'mine.txt'), 'mine\n');
    const list = () => (fs.readdirSync(p.other, { recursive: true }) as string[]).toSorted();
    const before = list();
    expect(() => tasks.attach(p.dir, p.id, p.from)).toThrow('files');
    expect(list()).toEqual(before);
    const file = path.join(p.dir, '.kermach', 'tasks', `${p.id}.md`);
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/^status:/m, 'files: [mine.txt]\nstatus:'));
    expect(() => tasks.filePath(p.dir, p.id, 'mine.txt')).toThrow('files');
    expect(() => tasks.detach(p.dir, p.id, 'mine.txt')).toThrow('files');
    expect(list()).toEqual(before);
  });
});

type Place = ReturnType<typeof start>;
/** Everything in the folder beside the project, with what is in the files. */
const theirs = (p: Place) =>
  (fs.readdirSync(p.other, { recursive: true }) as string[]).toSorted().map((n) => {
    const at = path.join(p.other, n);
    return [n, fs.statSync(at).isFile() ? fs.readFileSync(at, 'utf8') : 'folder'];
  });
/** The folder .kermach/<name> of the project lies elsewhere from now on, with what was in it. */
const moveAway = (p: Place, name: string) => {
  const at = path.join(p.dir, '.kermach', name);
  if (fs.existsSync(at)) fs.cpSync(at, p.other, { recursive: true });
  fs.rmSync(at, { recursive: true, force: true });
  link(p.other, at);
};
const newJob = (p: Place, kind = 'агент') => credits.add(p.dir, { title: 'job', kind });
const jobFile = (p: Place, name = 'c1.md') => path.join(p.dir, '.kermach', 'credits', name);
const DATA = process.env.KERMACH_DATA!;
const MESSAGE = { model: 'claude-haiku-5-5', content: [{ type: 'text', text: 'answer' }], usage: {} };
const finish = (p: Place) => request.finish(credits, p.dir, credits.get(p.dir, 'c1'), MESSAGE, DATA, false);
const PACK = {
  id: 'b1',
  name: 'b1',
  created: 0,
  model: 'm',
  maxTokens: 1,
  web: false,
  state: 'готово',
  parts: [],
  items: [],
  cost: 0,
  searches: 0,
  priced: true,
};

const AUTO = { name: 'a', model: 'sonnet', budget: 1, repeat: { kind: 'daily', time: '10:00' } };
const newAuto = (p: Place): string => automations.create(DATA, { project: p.dir, cfg: AUTO, task: 'x', on: false });
const TALK = { agent: 'claude', id: 'a1', cwd: '', turns: [], first: 'x' };
const phase = (p: Place) =>
  fs.writeFileSync(path.join(p.dir, '.kermach', 'roadmap', 'f1.md'), '---\nid: f1\nstatus: идёт\n---\n# Phase\n');
/** The command in the project, as the person calls it. */
const command = (p: Place, ...args: string[]) =>
  spawnSync(process.execPath, [COMMAND, ...args], {
    cwd: p.dir,
    encoding: 'utf8',
    windowsHide: true,
    env: commandEnv({ KERMACH_DATA: DATA }),
  });

describe('nothing of the program is written through a link', { timeout: 60_000 }, () => {
  it.each<[string, string, (p: Place) => void, (p: Place) => unknown]>([
    ['a new job', 'credits', () => {}, (p) => newJob(p)],
    ['the header of a job', 'credits', (p) => newJob(p), (p) => credits.patchHead(jobFile(p), { status: 'идёт' })],
    ['the title of a job', 'credits', (p) => newJob(p), (p) => credits.edit(p.dir, 'c1', { title: 'other' })],
    ['the result of a job', 'credits', (p) => newJob(p), (p) => credits.done(p.dir, 'c1', { result: 'ok' })],
    ['the answer of a request', 'credits', (p) => newJob(p, 'запрос'), finish],
    ['the lock of a request', 'credits', (p) => newJob(p, 'запрос'), (p) => request.lock(credits, p.dir, 'c1')],
    ['the summary of a batch', 'batch', () => {}, (p) => batch.writeSummary(p.dir, PACK)],
    ['a new task', 'tasks', () => {}, (p) => tasks.add(p.dir, { title: 'other' })],
    [
      'a field of a task',
      'tasks',
      (p) => tasks.add(p.dir, { title: 'job' }),
      (p) => tasks.edit(p.dir, 'k1', { title: 'other' }),
    ],
    ['a done task', 'tasks', (p) => tasks.add(p.dir, { title: 'job' }), (p) => tasks.done(p.dir, 'k1')],
    ['a deleted task', 'tasks', (p) => tasks.add(p.dir, { title: 'job' }), (p) => tasks.remove(p.dir, 'k1')],
    ['a section', 'tasks', () => {}, (p) => tasks.importCsv(p.dir, 'TYPE,CONTENT\nsection,other\n')],
    ['a new automation', 'automations', () => {}, (p) => newAuto(p)],
    ['a long task of an agent', 'prompts', () => {}, (p) => multi.writeTask(p.dir, 'task')],
    ['an excerpt of a conversation', 'handoff', () => {}, (p) => handoff.writeExcerpt(p.dir, TALK, 'codex', 0)],
    [
      'the first message of a conversation',
      'handoff',
      () => {},
      (p) => handoff.writePrompt(p.dir, 'claude', 'a1', 'task'),
    ],
    ['a backup of the tasks', 'tasks-backup', (p) => tasks.add(p.dir, { title: 'job' }), (p) => tasks.backup(p.dir)],
  ])('%s', (_what, folder, before, write) => {
    const p = start();
    before(p);
    moveAway(p, folder);
    const was = theirs(p);
    expect(() => write(p)).toThrow('.kermach');
    expect(theirs(p)).toEqual(was);
  });

  it('the list of what git leaves out: the folder of the batches gets one of its own', () => {
    const p = start();
    execFileSync('git', ['init', '-q'], { cwd: p.dir, windowsHide: true });
    link(p.other, path.join(p.dir, '.gitignore'));
    batch.ignore(p.dir);
    batch.ignore(p.dir);
    batch.writeSummary(p.dir, PACK);
    expect(p.outside()).toEqual(MINE);
    const left = execFileSync('git', ['status', '--porcelain', '-uall'], {
      cwd: p.dir,
      encoding: 'utf8',
      windowsHide: true,
    });
    expect(left).toContain('.kermach/roadmap/t1.md');
    expect(left).not.toContain('.kermach/batch');
  });

  it.each(['done', 'trash'])('the folder "%s" of the tasks', (name) => {
    const p = start();
    tasks.add(p.dir, { title: 'job' });
    link(p.other, path.join(p.dir, '.kermach', 'tasks', name));
    expect(() => (name === 'done' ? tasks.done(p.dir, 'k1') : tasks.remove(p.dir, 'k1'))).toThrow(name);
    expect(p.outside()).toEqual(MINE);
    expect(tasks.read(p.dir)).toMatchObject([{ id: 'k1', head: { status: 'открыто' } }]);
  });

  it('a folder that leads into the project itself is refused too', () => {
    const p = start();
    const real = path.join(p.dir, 'real');
    fs.mkdirSync(real);
    link(real, path.join(p.dir, '.kermach', 'credits'));
    link(real, path.join(p.dir, '.kermach', 'tasks'));
    expect(() => newJob(p)).toThrow('.kermach');
    expect(() => tasks.add(p.dir, { title: 'job' })).toThrow('.kermach');
    expect(fs.readdirSync(real)).toEqual([]);
  });

  it('the automations: a folder that leads into the project itself is refused too', () => {
    const p = start();
    const real = path.join(p.dir, 'real');
    fs.mkdirSync(real);
    link(real, path.join(p.dir, '.kermach', 'automations'));
    expect(() => newAuto(p)).toThrow('.kermach');
    expect(fs.readdirSync(real)).toEqual([]);
  });

  it('the automations of the former folder stay in it when the new one lies elsewhere', () => {
    const p = start();
    const old = path.join(p.dir, '.terminalus', 'automations', 'a-00000001');
    fs.mkdirSync(old, { recursive: true });
    fs.writeFileSync(path.join(old, 'automation.json'), JSON.stringify(AUTO));
    fs.rmSync(path.join(p.dir, '.kermach'), { recursive: true });
    link(p.other, path.join(p.dir, '.kermach'));
    expect(automations.projectRoot(p.dir)).toBe(path.dirname(old));
    expect(theirs(p)).toEqual([['a.txt', 'mine\n']]);
    expect(fs.existsSync(path.join(old, 'automation.json'))).toBe(true);
  });

  it('the former folder brings nothing that lies elsewhere into the new one', () => {
    const p = start();
    fs.mkdirSync(path.join(p.other, 'a-00000001'));
    fs.mkdirSync(path.join(p.dir, '.terminalus'));
    link(p.other, path.join(p.dir, '.terminalus', 'automations'));
    fs.mkdirSync(path.join(p.dir, '.kermach', 'automations'));
    automations.projectRoot(p.dir);
    expect(theirs(p)).toEqual([
      ['a-00000001', 'folder'],
      ['a.txt', 'mine\n'],
    ]);
  });

  it.each(['.kermach', '.kermach/codemap'])('the journal of the questions about the code: %s lies elsewhere', (at) => {
    const p = start();
    fs.rmSync(path.join(p.dir, '.kermach'), { recursive: true });
    fs.mkdirSync(path.dirname(path.join(p.dir, at)), { recursive: true });
    link(p.other, path.join(p.dir, at));
    const map = path.join(p.dir, '.kermach', 'codemap', 'map.jsonl');
    expect(codeAsked.record(map, 'where', 0, [], false, p.dir)).toContain('за пределы проекта');
    expect(theirs(p)).toEqual([['a.txt', 'mine\n']]);
  });

  it('the command: the header of a card', () => {
    const p = start();
    moveAway(p, 'roadmap');
    const was = theirs(p);
    const r = command(p, 'roadmap', 'note', 'allow', 't1');
    expect(theirs(p)).toEqual(was);
    expect(r.stderr).toMatch(/^kermach: в проекте \.kermach\/roadmap — .*\n$/);
    expect(r.status).toBe(4);
  });

  it('a project that itself is opened through a link works', () => {
    const p = start();
    const dir = path.join(p.root, 'by-link');
    link(p.dir, dir);
    expect(credits.add(dir, { title: 'job', kind: 'агент' })).toBe('c1');
    credits.patchHead(path.join(dir, '.kermach', 'credits', 'c1.md'), { status: 'идёт' });
    expect(credits.get(p.dir, 'c1').head.status).toBe('идёт');
    expect(tasks.add(dir, { title: 'job' })).toBe('k1');
    tasks.done(dir, 'k1');
    expect(tasks.read(p.dir)[0].head.status).toBe('сделано');
  });
});

describe('the files a request sends', () => {
  const ask = (p: Place, file: string) => {
    const id: string = credits.add(p.dir, { title: 'job', kind: 'запрос', files: file });
    const data = path.join(p.root, 'data');
    fs.mkdirSync(data);
    // There is no key in this data folder: nothing is sent.
    return request.ask(credits, p.dir, id, { dataDir: data });
  };

  it('a file that lies elsewhere is refused', async () => {
    const p = start();
    link(p.other, path.join(p.dir, 'linked'));
    await expect(ask(p, 'linked/a.txt')).rejects.toThrow('файл linked/a.txt вне папки проекта');
  });

  it('a file of the project is taken, by a link in the project too', async () => {
    const p = start();
    fs.mkdirSync(path.join(p.dir, 'real'));
    fs.writeFileSync(path.join(p.dir, 'real', 'b.txt'), 'b');
    link(path.join(p.dir, 'real'), path.join(p.dir, 'linked'));
    await expect(ask(p, 'linked/b.txt')).rejects.toThrow('ключ API не задан');
  });

  it('a file that is not there is named as before', async () => {
    await expect(ask(start(), 'none.txt')).rejects.toThrow('файла none.txt нет');
  });

  it.each([
    ['by its name', 'linked/a.txt'],
    ['by a mask', 'linked/*.txt'],
  ])('a batch refuses a file that lies elsewhere, %s', (_how, files) => {
    const p = start();
    link(p.other, path.join(p.dir, 'linked'));
    expect(() => batch.collect(p.dir, { files })).toThrow('файл linked/a.txt вне папки проекта');
  });

  it('a batch refuses the cards of a board that lies elsewhere', () => {
    const p = start();
    moveAway(p, 'roadmap');
    expect(() => batch.collect(p.dir, { cards: ['t1'] })).toThrow('вне папки проекта');
  });

  it('a batch takes a file of the project, by a link in the project too, and passes over one that is not there', () => {
    const p = start();
    fs.mkdirSync(path.join(p.dir, 'real'));
    fs.writeFileSync(path.join(p.dir, 'real', 'b.txt'), 'b');
    link(path.join(p.dir, 'real'), path.join(p.dir, 'linked'));
    const got = batch.collect(p.dir, { files: 'linked/b.txt, none.txt' });
    expect(got.pieces.map((x: { file: string }) => x.file)).toEqual(['linked/b.txt']);
    expect(got.skipped).toEqual([{ file: 'none.txt', why: 'нет файла' }]);
  });
});

describe('a file that has another name elsewhere keeps what is in it there', () => {
  it.each<[string, string, (p: Place) => void, (p: Place) => unknown]>([
    [
      'the header of a job',
      'credits/c1.md',
      (p) => newJob(p),
      (p) => credits.patchHead(jobFile(p), { status: 'идёт' }),
    ],
    ['the counter of the jobs', 'credits/counter.json', (p) => newJob(p), (p) => newJob(p)],
    ['the answer of a request', 'credits/c1.answer.md', (p) => (newJob(p, 'запрос'), finish(p)), finish],
    [
      'a task',
      'tasks/k1.md',
      (p) => tasks.add(p.dir, { title: 'job' }),
      (p) => tasks.edit(p.dir, 'k1', { title: 'other' }),
    ],
    ['the header of a phase', 'roadmap/f1.md', phase, (p) => command(p, 'roadmap', 'solo', 'f1')],
    [
      'the journal of the tasks',
      'tasks/done/MONTH.md',
      (p) => {
        tasks.add(p.dir, { title: 'a' });
        tasks.add(p.dir, { title: 'b' });
        tasks.done(p.dir, 'k1');
      },
      (p) => tasks.done(p.dir, 'k2'),
    ],
  ])('%s', (_what, at, before, write) => {
    const p = start();
    before(p);
    const now = new Date();
    const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const file = path.join(p.dir, '.kermach', at.replace('MONTH', month));
    const mine = path.join(p.other, 'same.md');
    fs.linkSync(file, mine);
    const was = fs.readFileSync(mine, 'utf8');
    fs.writeFileSync(mine, was);
    write(p);
    expect(fs.readFileSync(mine, 'utf8')).toBe(was);
    if (!at.endsWith('answer.md')) expect(fs.readFileSync(file, 'utf8')).not.toBe(was);
  });

  it('the new file beside the description of an automation has a name nobody knows before', () => {
    const p = start();
    const item = automations.find(DATA, newAuto(p));
    fs.linkSync(path.join(p.other, 'a.txt'), path.join(item.dir, `задание.md.${process.pid}.tmp`));
    automations.update(item, AUTO, 'y');
    expect(p.outside()).toEqual(MINE);
    expect(fs.readFileSync(path.join(item.dir, 'задание.md'), 'utf8')).toBe('y');
  });

  it('the new file beside an excerpt of a conversation has a name nobody knows before', () => {
    const p = start();
    const file = handoff.writeExcerpt(p.dir, TALK, 'codex', 0);
    fs.linkSync(path.join(p.other, 'a.txt'), `${file}.tmp`);
    handoff.writeExcerpt(p.dir, TALK, 'codex', 0);
    expect(p.outside()).toEqual(MINE);
  });

  it('the new file beside a task has a name nobody knows before', () => {
    const p = start();
    tasks.add(p.dir, { title: 'job' });
    const tmp = path.join(p.dir, '.kermach', 'tasks', `.k1.md.${process.pid}.tmp`);
    fs.linkSync(path.join(p.other, 'a.txt'), tmp);
    tasks.edit(p.dir, 'k1', { title: 'other' });
    expect(p.outside()).toEqual(MINE);
  });
});
