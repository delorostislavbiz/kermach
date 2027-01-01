// A phase whose cards are made by the main session hands its "done" cards to the checker by itself. The cards that were
// "done" already when this computer saw the project for the first time wait for the person instead; a card that is closed
// here later is checked. The checker is a stand-in.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, describe, expect, it, vi } from 'vite-plus/test';

const require = createRequire(import.meta.url);
const guard = require('../guard.cjs');
const { trustFolders } = require('../trusted.cjs');
const work = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-first-sight-')));
const CHECKED = path.join(work, 'checked.txt');

// The checker accepts everything and writes which card it was asked about.
fs.writeFileSync(
  path.join(work, 'checker.js'),
  `let text = '';
process.stdin.on('data', (d) => (text += d));
process.stdin.on('end', () => {
  require('fs').appendFileSync(${JSON.stringify(CHECKED)}, /Card (t[0-9]+)/.exec(text)[1] + '\\n');
  const answer = { verdict: 'выполнено', items: [{ criterion: 'x', ok: true, proof: 'a.txt:1' }], remarks: '' };
  process.stdout.write(JSON.stringify({ type: 'result', result: JSON.stringify(answer), session_id: 'x' }));
});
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

const board = require('../../plugins/roadmap/board.js');
const roadmap = require('../../plugins/roadmap/main.js');
const rule = require('../../plugins/roadmap/check-close.js');

const checked = () => (fs.existsSync(CHECKED) ? fs.readFileSync(CHECKED, 'utf8').trim().split('\n').sort() : []);
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
const git = (cwd: string, ...a: string[]) => execFileSync('git', a, { cwd, stdio: 'pipe', windowsHide: true });

const opened: any[] = [];
const closeWindows = () => {
  for (const w of opened.splice(0)) w.stop('test');
};
afterEach(async () => {
  closeWindows();
  await pause(200);
  fs.rmSync(CHECKED, { force: true });
});
afterAll(() => fs.rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));

const DONE = 'готово';
const WORK = 'в работе';
const QUEUE = 'в очереди';
const LONG_AGO = '2026-12-01 10:00';
const card = (id: string, status: string, closed = LONG_AGO) =>
  `---\nid: ${id}\nphase: f1\nstatus: ${status}\nagent: claude\ndepends: []\ncreated: 2026-11-30 10:00\n${status === DONE ? `closed: ${closed}\n` : ''}---\n# Card ${id}\nЧто сделать: Card ${id}\nЗачем: y\nФайлы: \`a.txt\`\nКак проверить: \`node -v\`\nОсобые указания: —\nЧто сделано: z\nДоказательство: —\n`;

type Kind = { phase?: string; passport?: string; closed?: string };
type Project = { dir: string; data: string; bag: any };
const SOLO: Kind = { phase: 'solo: да\n' };
let made = 0;
const cardFile = (p: Project, id: string) => path.join(p.dir, '.kermach', 'roadmap', `${id}.md`);
const put = (p: Project, id: string, status: string, closed?: string) =>
  fs.writeFileSync(cardFile(p, id), card(id, status, closed));
/** An empty folder for a project, and the data folder of a program that knows nothing. */
const place = (): Project => {
  const root = path.join(work, `p${++made}`);
  fs.mkdirSync(path.join(root, 'data', 'plugins-data', 'roadmap'), { recursive: true });
  return { dir: path.join(root, 'project'), data: path.join(root, 'data'), bag: {} };
};
const newProject = (kind: Kind, cards: Record<string, string>): Project => {
  const p = place();
  const cardsDir = path.join(p.dir, '.kermach', 'roadmap');
  fs.mkdirSync(cardsDir, { recursive: true });
  fs.writeFileSync(path.join(p.dir, 'a.txt'), 'one\n');
  fs.writeFileSync(path.join(cardsDir, 'passport.md'), `---\n${kind.passport ?? 'about: x\n'}---\n# P\n`);
  fs.writeFileSync(
    path.join(cardsDir, 'f1.md'),
    `---\nid: f1\nstatus: идёт\n${kind.phase ?? ''}---\n# Phase\nЦель: x\n`,
  );
  for (const [id, status] of Object.entries(cards)) put(p, id, status, kind.closed);
  git(p.dir, 'init', '-q');
  trustFolders(process.env.KERMACH_DATA, p.dir);
  git(p.dir, 'add', '-A');
  git(p.dir, 'commit', '-q', '-m', 'start');
  return p;
};
/** The same project on another computer. */
const cloneOf = (from: Project): Project => {
  const p = place();
  git(work, 'clone', '-q', from.dir, p.dir);
  trustFolders(process.env.KERMACH_DATA, p.dir);
  return p;
};
/** The status as the program writes it: with the time for a closed card, and with its mark that it was closed here. */
const update = (p: Project, id: string, status: string) => {
  board.update(p.dir, id, { status, ...(status === DONE ? { closed: board.stamp() } : {}) });
  const data = path.join(p.data, 'plugins-data', 'roadmap');
  if (status === DONE) rule.closedHere(data, p.dir, board.oneCard(p.dir, id));
};
const keyOf = (p: Project) => (process.platform === 'win32' ? path.resolve(p.dir).toLowerCase() : path.resolve(p.dir));

/** The roadmap of a project window. The window asks for "sync" with its first list of tabs; quiet: it does not. */
const openWindow = (p: Project, o: { quiet?: boolean; set?: (v: any) => any; openTab?: () => any } = {}) => {
  const said: string[] = [];
  const w = roadmap({
    project: { path: p.dir, id: 'p' },
    dataDir: path.join(p.data, 'plugins-data', 'roadmap'),
    log: () => {},
    send: () => true,
    notify: (n: any) => said.push(JSON.stringify(n)),
    settings: { get: () => p.bag, set: o.set ?? ((v: any) => (p.bag = v)) },
    terminals: async () => ({ tabs: [] }),
    onState: () => () => {},
    openTab: async () => (o.openTab ? o.openTab() : { error: 'no' }),
    readTab: async () => ({ text: '' }),
    writeTab: async () => ({ error: 'no' }),
    showTab: () => {},
    agents: () => [],
  });
  opened.push(w);
  if (!o.quiet) w.handle('sync');
  return Object.assign(w, { said });
};
/** These cards are checked and no others, with time for more checks to begin. */
const onlyChecked = async (w: any, ids: string[]) => {
  await vi.waitFor(() => expect(checked()).toEqual(ids), { timeout: 20_000, interval: 50 });
  w.handle('sync');
  await pause(1500);
  expect(checked()).toEqual(ids);
};
const waits = async (w: any) => Object.keys((await w.handle('board')).firstSight ?? {}).sort();

const KINDS: [string, Kind][] = [
  ['a phase made by the main session', SOLO],
  ['the mode "Solo"', { passport: 'mode: сама\nmode-since: 2020-01-01 00:00\nmax-parallel: 99\n' }],
  ['the mode "Conveyor"', { passport: 'mode: conveyor\nmode-since: 2020-01-01 00:00\n' }],
  ['a phase switched off at a later date', { phase: 'solo-off: 2030-01-01 10:00\n', closed: '2030-01-01 09:59' }],
];

// divergence: D-097 (the texts of the card)
describe('the first sight of a project', { timeout: 60_000 }, () => {
  const cards = { t1: DONE, t2: DONE, t3: DONE };

  it.each(KINDS)('%s: its done cards are not checked when the window asks', async (_name, kind) => {
    const w = openWindow(cloneOf(newProject(kind, cards)));
    await pause(2500);
    expect(checked()).toEqual([]);
    expect(await waits(w)).toEqual(['t1', 't2', 't3']);
    expect(w.said).toEqual([]);
  });

  it.each(KINDS)('%s: nor when the timer asks', async (_name, kind) => {
    const p = cloneOf(newProject(kind, cards));
    p.bag = { stall: { firstSec: 0.2 } };
    openWindow(p, { quiet: true });
    await pause(3000);
    expect(checked()).toEqual([]);
  });

  it('they are not checked when the window is opened again', async () => {
    const p = cloneOf(newProject(SOLO, { t1: DONE, t2: WORK }));
    openWindow(p);
    await pause(1000);
    closeWindows();
    const w = openWindow(p);
    await pause(1500);
    expect(checked()).toEqual([]);
    expect(await waits(w)).toEqual(['t1']);
  });

  it('they are not checked when the phase gets its mode later', async () => {
    const p = cloneOf(newProject({}, { t1: DONE }));
    openWindow(p);
    await pause(1000);
    closeWindows();
    fs.writeFileSync(cardFile(p, 'f1'), '---\nid: f1\nstatus: идёт\nsolo: да\n---\n# Phase\nЦель: x\n');
    openWindow(p);
    await pause(1500);
    expect(checked()).toEqual([]);
  });

  it('a card launched before the first look does not start the checks of the others', async () => {
    const p = cloneOf(newProject(SOLO, { t1: DONE, t2: WORK }));
    const w = openWindow(p, { quiet: true });
    p.bag = { ...p.bag, runs: { [keyOf(p)]: { t2: { sid: 's', started: Date.now() } } } };
    w.handle('sync');
    await pause(2000);
    expect(checked()).toEqual([]);
  });

  it('a card that could not be read then is not taken for a new one', async () => {
    const p = cloneOf(newProject(SOLO, { t1: DONE, t2: WORK }));
    const text = fs.readFileSync(cardFile(p, 't1'), 'utf8');
    fs.writeFileSync(cardFile(p, 't1'), 'no header\n');
    const w = openWindow(p);
    await pause(1000);
    fs.writeFileSync(cardFile(p, 't1'), text);
    update(p, 't2', DONE);
    w.handle('sync');
    await onlyChecked(w, ['t2']);
    expect(await waits(w)).toEqual(['t1']);
  });

  it('a folder without a board is not a project with an empty board', async () => {
    const p = cloneOf(newProject(SOLO, { t1: DONE }));
    const dir = path.join(p.dir, '.kermach');
    fs.renameSync(dir, `${dir}-away`);
    openWindow(p);
    await pause(1000);
    closeWindows();
    // The program itself may have made the folder again.
    fs.rmSync(dir, { recursive: true, force: true });
    fs.renameSync(`${dir}-away`, dir);
    const w = openWindow(p);
    await pause(1500);
    expect(checked()).toEqual([]);
    expect(await waits(w)).toEqual(['t1']);
  });

  it('a project without a board leaves nothing in the data folder', async () => {
    const p = place();
    fs.mkdirSync(p.dir);
    const w = openWindow(p);
    await pause(1000);
    w.handle('sync');
    await pause(500);
    expect(p.bag).toEqual({});
  });

  it('the first launch is written together with the mark, so the next window does not take the project for a known one', async () => {
    const p = cloneOf(newProject({}, { t1: DONE, t2: QUEUE }));
    const writes: any[] = [];
    const set = (v: any) => {
      writes.push(v);
      return (p.bag = v);
    };
    const w = openWindow(p, { quiet: true, set, openTab: () => ({ session: { sid: 's' } }) });
    expect(await w.handle('run', 't2')).not.toHaveProperty('error');
    await vi.waitFor(() => expect(writes.some((v) => v.runs?.[keyOf(p)])).toBe(true), {
      timeout: 20_000,
      interval: 20,
    });
    closeWindows();

    // The window was closed right after that write. The phase gets its mode, and the next window looks at the board.
    p.bag = writes.find((v) => v.runs?.[keyOf(p)]);
    const phase = path.join(p.dir, '.kermach', 'roadmap', 'f1.md');
    fs.writeFileSync(phase, fs.readFileSync(phase, 'utf8').replace('status: идёт\n', 'status: идёт\nsolo: да\n'));
    const next = openWindow(p);
    await pause(2000);
    expect(checked()).toEqual([]);
    expect(await waits(next)).toEqual(['t1']);
  });

  it('nothing is checked while what was seen cannot be written', async () => {
    const p = cloneOf(newProject(SOLO, { t1: DONE }));
    openWindow(p, { set: () => ({ refused: 'full' }) });
    await pause(2000);
    expect(checked()).toEqual([]);
  });
});

describe('a card that is closed here later is checked by itself', { timeout: 60_000 }, () => {
  it.each(KINDS.slice(0, 3))('%s: closed while the window was shut', async (_name, kind) => {
    const p = cloneOf(newProject(kind, { t1: DONE, t2: WORK, t3: QUEUE }));
    openWindow(p);
    await pause(1000);
    closeWindows();
    update(p, 't2', DONE);
    update(p, 't3', DONE);
    await onlyChecked(openWindow(p), ['t2', 't3']);
  });

  it('the first card of a new project', async () => {
    const p = newProject(SOLO, {});
    openWindow(p);
    await pause(1000);
    closeWindows();
    put(p, 't1', QUEUE);
    update(p, 't1', DONE);
    await onlyChecked(openWindow(p), ['t1']);
  });

  it.each([
    ['runs', { sid: 's', started: 1 }],
    ['past', { tries: 1 }],
    ['solo', { sid: '', from: '', started: 1, solo: true }],
  ])('or after one press, if it was done before the update: a project that has records (%s)', async (name, rec) => {
    const p = newProject(SOLO, { t1: DONE, t2: WORK });
    p.bag = { [name]: { [keyOf(p)]: { t2: rec } } };
    const w = openWindow(p);
    await vi.waitFor(async () => expect(await waits(w)).toEqual(['t1']), { timeout: 20_000, interval: 50 });
    expect(checked()).toEqual([]);
    expect(await w.handle('firstCheck', 't1')).toEqual({ ok: true });
    await onlyChecked(w, ['t1']);
  });

  it('a card done at the first sight that went back to work and is done again', async () => {
    const p = cloneOf(newProject(SOLO, { t1: DONE, t2: DONE, t3: DONE }));
    const w = openWindow(p);
    await pause(1000);
    update(p, 't1', WORK);
    w.handle('sync');
    await pause(500);
    update(p, 't1', DONE);
    w.handle('sync');
    await onlyChecked(w, ['t1']);
    closeWindows();
    // The same while the window is shut.
    update(p, 't2', WORK);
    update(p, 't2', DONE);
    await onlyChecked(openWindow(p), ['t1', 't2']);
  });
});

describe('a card that waits', { timeout: 60_000 }, () => {
  it.each(KINDS)('%s: is checked after one press of the person', async (_name, kind) => {
    const p = cloneOf(newProject(kind, { t1: DONE, t2: DONE }));
    const w = openWindow(p);
    await pause(1000);
    expect(await w.handle('firstCheck', 't1')).toEqual({ ok: true });
    await onlyChecked(w, ['t1']);
    expect(await waits(w)).toEqual(['t2']);
    expect(await w.handle('firstCheck', 't1')).toHaveProperty('error');
    closeWindows();
    await onlyChecked(openWindow(p), ['t1']);
  });
});
