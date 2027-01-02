// The check of the whole project (check_all of the passport) at the end of a phase: it goes when all cards of the phase are
// done and no agent is at work, and a phase whose check is not green is not given to acceptance. The real main part of the
// roadmap and the built CLI on a board of files; the command is a script of the test, which writes down that it was run.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { AsyncLocalStorage } from 'node:async_hooks';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import * as fast from './roadmap-check-fast.mts';
import { I18n, T } from './ru-words.mts';
import { removeFolder } from '../remove-folder.ts';

const require = createRequire(import.meta.url);
const ROOT = path.join(import.meta.dirname, '..', '..');
const CLI = path.join(ROOT, 'dist', 'bin', 'kermach.cjs');
const guard = require('../guard.cjs');
const board = require('../../plugins/roadmap/board.js');
const allow = require('../../plugins/roadmap/check-allow.js');
const rule = require('../../plugins/roadmap/check-close.js');
const checkRun = require('../../plugins/roadmap/check-run.js');
const phaseWatch = require('../../plugins/roadmap/check-phase-watch.js');

const LINE = 'node check.cjs';
/** A queue of its own: other files of tests and the program of this computer run checks at the same time. */
const QUEUE = `kermach-check-${process.pid}-phase`;
const FLAG = 'СТОП-НАГРУЗКА.txt';
/** Writes down its run outside of the project, waits while the file `hold` is there and ends as the file `code` says. */
const CHECK = `const fs = require('fs');
fs.appendFileSync('../runs.txt', 'run\\n');
while (fs.existsSync('../hold')) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
console.log('total 1180, expected 1200');
process.exit(Number(fs.readFileSync('../code', 'utf8')));
`;
/** Stands in for the checker agent of a card: it is satisfied once the file `judging` is gone. */
const CHECKER = `const fs = require('fs');
process.stdin.resume();
while (fs.existsSync(__dirname + '/judging')) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
process.stdout.write(JSON.stringify({ type: 'result', result: JSON.stringify({ verdict: 'выполнено', items: [], remarks: '' }) }), () => process.exit(0));
`;
type Card = { status?: string; phase?: string; closed?: string };
const cardFile = (id: string, c: Card) =>
  `---\nid: ${id}\nphase: ${c.phase ?? 'f1'}\nstatus: ${c.status ?? 'в работе'}\nkind: сделать\nagent: claude\nmodel: sonnet\ndepends: []\nhuman: без человека\ncreated: 2020-01-01 09:00\n${c.closed ? `closed: ${c.closed}\n` : ''}---\n# Card ${id}\nЧто сделать: one line.\nЗачем: a check.\nФайлы: \`${id}.txt\`.\nКак проверить: by eye.\nОсобые указания: —\nЧто сделано: —\nДоказательство: —\n`;
const phaseFile = (id: string, status = 'идёт') =>
  `---\nid: ${id}\nstatus: ${status}\n---\n# Phase ${id}\nЦель: a phase.\nПризнаки готовности:\n- [ ] one\n`;

const { rest, until } = fast;

const open: { stop: () => void; dir: string }[] = [];
const dirs: string[] = [];
beforeEach(() => {
  vi.stubEnv('KERMACH_GRADER', path.join(import.meta.dirname, 'no-such-checker.exe'));
  // The program looks at these every few seconds; here it looks often, so a test waits for what happens and not for the clock.
  for (const [k, ms] of Object.entries({
    ...fast.CLOCKS,
    KERMACH_CLOSE_MS: '1500',
    KERMACH_WRITE_RETRY_MS: '150',
    T1419_RETRY_MS: '30',
  }))
    vi.stubEnv(k, ms);
  vi.stubEnv('KERMACH_CHECK_QUEUE', QUEUE);
  // The process remembers over all projects that the checker agent cannot start: not from one test to the next.
  const health = (globalThis as any).__kermachGraderHealth;
  if (health) Object.assign(health, { limit: null, last: null, broken: null });
});
afterEach(async () => {
  for (const o of open.splice(0)) {
    o.stop();
    // A check that was cut off holds its folder until this process has ended it.
    await until(() => {
      try {
        fs.rmSync(o.dir, { recursive: true, force: true });
        return true;
      } catch {
        return false;
      }
    });
  }
  vi.unstubAllEnvs();
  fast.powershell(false);
});
let slowAgain = () => {};
// A check that ended as the window was closed still writes its result, into a folder that is gone by then.
afterAll(async () => {
  await rest(1000);
  slowAgain();
  for (const d of dirs) removeFolder(d);
});
beforeAll(() => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-check-phase-set-'));
  fs.writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ lang: 'en' }));
  require('../../dist/main/settings.js').load(data);
  fs.rmSync(data, { recursive: true, force: true });
  slowAgain = fast.quicken();
});

type Opt = {
  code?: number;
  line?: string;
  approved?: boolean;
  /** A command approved in place of LINE. */
  allowed?: string;
  git?: boolean;
  checker?: boolean;
  phases?: Record<string, string>;
};
function start(cards: Record<string, Card> = { t1: {} }, o: Opt = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-check-phase-'));
  dirs.push(dir);
  const project = path.join(dir, 'shop');
  const root = path.join(project, '.kermach', 'roadmap');
  const data = path.join(dir, 'data', 'plugins-data', 'roadmap');
  fs.mkdirSync(root, { recursive: true });
  fs.mkdirSync(data, { recursive: true });
  fast.trust(project, path.join(dir, 'data'));
  fs.writeFileSync(path.join(project, 'check.cjs'), CHECK);
  fs.writeFileSync(path.join(dir, 'code'), String(o.code ?? 1));
  const passport = (line: string) =>
    fs.writeFileSync(
      path.join(root, 'passport.md'),
      `---\n${o.checker ? '' : 'card_check: нет\n'}${line ? `check_all: ${line}\n` : ''}---\n# Passport\n\n## Что это\nA shop.\n`,
    );
  passport(o.line ?? LINE);
  for (const [id, st] of Object.entries(o.phases ?? { f1: 'идёт' }))
    fs.writeFileSync(path.join(root, `${id}.md`), phaseFile(id, st));
  for (const [id, c] of Object.entries(cards)) {
    fs.writeFileSync(path.join(root, `${id}.md`), cardFile(id, c));
    // The cards that are done from the start were closed on this computer too.
    const done = board.oneCard(project, id);
    if (done?.status === 'готово') rule.closedHere(data, project, done);
  }
  if (o.git) fast.gitInit(project);
  const allowed = o.allowed ?? LINE;
  if (o.approved !== false)
    allow.approve(
      data,
      project,
      { id: 't0', check_run: allowed },
      { line: allowed, pattern: allowed, at: '2020-01-01 09:00' },
    );
  let bag: any = { stall: { pollSec: 0.04, firstSec: 0.04, gatherSec: 0.04 } };
  const tabs: any[] = [];
  let silent = false;
  const log: string[] = [];
  const notes: string[] = [];
  const sent: Record<string, any>[] = [];
  const make = (at: string) =>
    require('../../plugins/roadmap/main.js')({
      id: 'roadmap',
      project: { id: 'p1', name: 'shop', path: at },
      dataDir: data,
      log: (m: string) => log.push(m),
      settings: { get: () => structuredClone(bag), set: (v: any) => (bag = structuredClone(v)) },
      send: (what: string, v: any) => {
        if (what === 'board') sent.push(structuredClone(v.phaseChecks ?? {}));
        return true;
      },
      readTab: async () => ({ text: '' }),
      writeTab: async () => ({ ok: true }),
      terminals: async () =>
        silent ? { error: 'the daemon did not answer' } : { tabs: structuredClone(tabs), waiting: [] },
      onState: () => () => {},
      openTab: async (t: any) => {
        const sid = `s${tabs.length + 1}`;
        const tab = { sid, kind: t.kind, state: 'working', alive: true, pid: 4, ownTitle: t.title };
        tabs.push(tab);
        return { session: structuredClone(tab) };
      },
      showTab: async () => ({ ok: true }),
      notify: (n: any) => notes.push(String(n.text)),
    });
  /** What all commands have said so far. */
  let heard = '';
  let api: any = null;
  open.push({ stop: () => api?.stop('test'), dir });
  const file = (id: string) => path.join(root, `${id}.md`);
  const p = {
    project,
    root,
    data,
    log,
    notes,
    /** The checks of the phases in every board the window was sent: it does not ask for the board by itself. */
    sent,
    tabs,
    passport,
    text: (id: string) => fs.readFileSync(file(id), 'utf8'),
    status: (id = 't1') => /^status: (.*)$/m.exec(p.text(id))![1],
    head: (key: string, id = 'f1') => (new RegExp(`^${key}: (.*)$`, 'm').exec(p.text(id)) ?? ['', ''])[1],
    runs: () =>
      (fs.existsSync(path.join(dir, 'runs.txt')) ? fs.readFileSync(path.join(dir, 'runs.txt'), 'utf8') : '').split('\n')
        .length - 1,
    code: (n: number) => fs.writeFileSync(path.join(dir, 'code'), String(n)),
    /** The daemon does not tell the window which tabs are open. */
    silent: (on: boolean) => (silent = on),
    /** The command goes on until it is let go. */
    hold: (on: boolean) =>
      on ? fs.writeFileSync(path.join(dir, 'hold'), '') : fs.rmSync(path.join(dir, 'hold'), { force: true }),
    /** The checker agent of a card is at work until it is let go. */
    judge: (on: boolean) => {
      fs.writeFileSync(path.join(dir, 'checker.js'), CHECKER);
      vi.stubEnv('KERMACH_GRADER', path.join(dir, 'checker.js'));
      if (on) fs.writeFileSync(path.join(dir, 'judging'), '');
      else fs.rmSync(path.join(dir, 'judging'), { force: true });
    },
    /** The load flag of the project: a heavy check waits for its removal. */
    load: (on: boolean) =>
      on ? fs.writeFileSync(path.join(project, FLAG), '') : fs.rmSync(path.join(project, FLAG), { force: true }),
    /** A card is closed on this computer, as kermach roadmap close does it, or gets another status. */
    put: (status: string, id = 't1') => {
      // One time for both: the minute may be over between two looks at the clock.
      const closed = board.stamp();
      if (status === 'готово') rule.closedHere(data, project, { ...board.oneCard(project, id), closed });
      p.comes(status, id, closed);
    },
    /** Only the file is another one, as after a pull. */
    comes: (status: string, id = 't1', closed = board.stamp()) =>
      fs.writeFileSync(
        file(id),
        p
          .text(id)
          .replace(/^closed: .*\n/m, '')
          .replace(/^status: .*$/m, () => `status: ${status}${status === 'готово' ? `\nclosed: ${closed}` : ''}`),
      ),
    add: (id: string, c: Card) => fs.writeFileSync(file(id), cardFile(id, c)),
    handle: (...a: any[]): Promise<any> => api.handle(...a),
    /** What the window is told of the check of the phase. */
    said: async (id = 'f1') => ((await api.handle('board')).phaseChecks ?? {})[id],
    /** The report of the phase: the window offers it with the acceptance. */
    report: async (id = 'f1') => ((await api.handle('board')).reports ?? {})[id],
    open: async (at = project) => {
      const w = await fast.opened<any>(() => make(at));
      api = w.api;
      await w.ready;
      await p.still();
    },
    /** Waits until nothing goes on any more; a command that is held goes on. */
    still: (ms?: number) =>
      fast.settled(
        () => [
          ...[log, notes, tabs].map((l) => l.length),
          sent.at(-1),
          p.runs(),
          ...[root, path.join(data, 'check-results')].flatMap((d) =>
            (fs.existsSync(d) ? fs.readdirSync(d) : []).map((f) => {
              const st = fs.statSync(path.join(d, f), { throwIfNoEntry: false });
              return [f, st?.mtimeMs, st?.size];
            }),
          ),
        ],
        { ms, held: ['hold', 'judging', path.join('shop', FLAG)].some((f) => fs.existsSync(path.join(dir, f))) },
      ),
    shut: () => api.stop('test'),
    /** The launch record of a card, as the window keeps it. */
    record: (id: string, rec: Record<string, unknown>) => {
      bag.runs = { [allow.projectKey(project)]: { [id]: rec } };
    },
    launch: async (id = 't1') => {
      const r = await api.handle('run', id, {});
      expect(r.error).toBeUndefined();
      await until(() => p.status(id) === 'в работе');
      await p.still();
    },
    /** A command has said that its check waits, or a check goes that should not: its start takes longer than any pause here. */
    waitsOr: (what: () => unknown) => until(() => /проверка (тяжёлая и )?ждёт/.test(heard) || what()),
    /** kermach roadmap accept fN */
    accept: (...more: string[]) => p.acceptFrom('', ...more),
    /** The same from the tab of the agent of a card. */
    acceptFrom: (card: string, ...more: string[]) => p.cli(['accept', ...(more.length ? more : ['f1'])], { card }),
    /** kermach roadmap …; cwd: in another folder; pipe: with this daemon. */
    cli: (args: string[], { card = '', cwd = project, pipe = guard.mintPipe('test') } = {}) =>
      new Promise<{ code: number; out: string }>((done) => {
        fs.writeFileSync(path.join(data, 'run-state.json'), JSON.stringify(bag));
        const env = guard.scrub(process.env);
        for (const k of Object.keys(env)) if (/^(KERMACH|TERMINALUS)_/.test(k)) delete env[k];
        delete env.ELECTRON_RUN_AS_NODE;
        const c = spawn(process.execPath, [CLI, 'roadmap', ...args], {
          cwd,
          windowsHide: true,
          env: guard.childOptions({
            ...env,
            KERMACH_PIPE: pipe,
            KERMACH_DATA: path.join(dir, 'data'),
            KERMACH_CHECK_QUEUE: QUEUE,
            ...fast.helperEnv(),
            APPDATA: path.join(dir, 'appdata'),
            ...(card ? { KERMACH_CARD: card } : {}),
          }),
        });
        let out = '';
        for (const s of [c.stdout, c.stderr])
          s.on('data', (d) => {
            out += d;
            heard += d;
          });
        c.on('close', (code) => done({ code: code ?? -1, out }));
      }),
    /** A copy of the project (a work tree) with all that lies in the project now. */
    copy: () => {
      const at = path.join(dir, 'copy');
      const git = (...a: string[]) =>
        execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: project, stdio: 'ignore' });
      git('add', '-A');
      git('commit', '-qm', 'one');
      git('worktree', 'add', '-q', at);
      fast.trust(at, path.join(dir, 'data'));
      const its = (id: string) => path.join(at, '.kermach', 'roadmap', `${id}.md`);
      /** git may have given the copy other ends of lines. */
      const itsPassport = (line: string) =>
        fs.writeFileSync(
          its('passport'),
          fs.readFileSync(its('passport'), 'utf8').replace(/^check_all: [^\n]*\n/m, line && `check_all: ${line}\n`),
        );
      const head = () => (/^check_result: (.*)$/m.exec(fs.readFileSync(its('f1'), 'utf8')) ?? ['', ''])[1]!;
      return { at, file: its, head, passport: itsPassport };
    },
  };
  return p;
}
/** Stands in for the daemon: it answers the questions of a client. */
async function daemon(answer: (cmd: string) => Record<string, unknown>) {
  const pipe = guard.mintPipe('test');
  const socks = new Set<net.Socket>();
  const srv = net.createServer((s) => {
    socks.add(s);
    let buf = '';
    s.setEncoding('utf8');
    s.on('error', () => {});
    s.on('data', (d) => {
      const lines = (buf + String(d)).split('\n');
      buf = lines.pop()!;
      for (const m of lines.filter(Boolean).map((l) => JSON.parse(l)))
        s.write(`${JSON.stringify({ id: m.id, ...answer(m.cmd) })}\n`);
    });
  });
  await new Promise<void>((ok) => srv.listen(pipe, ok));
  const stop = () => {
    for (const s of socks) s.destroy();
    srv.close();
  };
  return { pipe, stop };
}
/** The steps of acceptance the main session gets. */
const STEPS = '1. Признаки готовности.';

describe('the check of the project at the end of a phase', { timeout: 60000 }, () => {
  it('code 1: the phase is not given to acceptance', async () => {
    const p = start({ t1: {} }, { git: true });
    await p.open();
    p.put('готово');
    await until(() => p.head('check_result'));
    expect(p.runs(), 'the command was run').toBe(1);
    expect(p.head('check_result')).toMatch(/^не прошла, код 1 — \d{4}-\d\d-\d\d \d\d:\d\d$/);
    expect(await p.said()).toMatchObject({ st: 'failed', code: 1, out: 'total 1180, expected 1200' });
    expect(await p.report(), 'the report of the phase').toBeUndefined();
    expect(fs.existsSync(path.join(p.project, '.kermach', 'reports', 'f1.md'))).toBe(false);
    expect((await p.handle('accept', 'f1')).text, 'the button of the window').toBeUndefined();
    const r = await p.accept();
    expect(r.code, r.out).toBe(4);
    expect(r.out).toContain('total 1180, expected 1200');
    expect(r.out).not.toContain(STEPS);
    expect(p.runs(), 'the same files are not checked twice').toBe(1);
  });

  it('no helper of Windows: the phase waits, and the person reads why', async () => {
    const p = start();
    const none = { st: 'notStarted', code: -1, out: '', why: 'helper', what: 'powershell', ms: 0 };
    const run = vi.spyOn(checkRun, 'run').mockResolvedValue(none);
    try {
      await p.open();
      p.put('готово');
      await until(() => p.head('check_result'));
      expect(p.head('check_result')).toMatch(/^не проверено: .*не ответил PowerShell/);
      expect(await p.said()).toMatchObject({ st: 'start', why: 'helper' });
    } finally {
      run.mockRestore();
    }
  });

  it('code 0: the phase is given to acceptance, and the check is made once', async () => {
    const p = start({ t1: {} }, { code: 0 });
    await p.open();
    p.put('готово');
    await until(() => p.head('check_result'));
    expect(p.head('check_result')).toMatch(/^прошла — \d{4}-/);
    await p.still();
    expect(await p.said()).toMatchObject({ st: 'passed' });
    expect(await p.report()).toBeTruthy();
    const r = await p.accept();
    expect(r.code, r.out).toBe(0);
    expect(r.out).toContain(STEPS);
    p.shut();
    await p.open();
    expect(p.runs()).toBe(1);
  });

  it('a card that was finished elsewhere: the check waits for the person, and one press is enough', async () => {
    const p = start({ t1: {}, t2: {} }, { code: 0 });
    await p.open();
    p.put('готово');
    p.comes('готово', 't2');
    await until(async () => (await p.said())?.st === 'press');
    await p.still(250);
    expect(await p.said()).toMatchObject({ st: 'press', line: LINE });
    expect(p.runs(), 'nothing starts by itself').toBe(0);
    expect((await p.handle('phaseCheck', 'f1')).error).toBeUndefined();
    await until(() => p.head('check_result'));
    expect(p.runs()).toBe(1);
    expect(await p.said()).toMatchObject({ st: 'passed' });
  });

  it('a card that was started here and finished elsewhere: the check waits for the person', async () => {
    const p = start({ t1: { status: 'в очереди' } }, { code: 0 });
    await p.open();
    await p.launch();
    p.shut();
    p.tabs.splice(0);
    p.comes('готово');
    // The launch record is still there when the check asks for the tabs.
    p.silent(true);
    await p.open();
    await until(async () => (await p.said())?.st === 'blind');
    p.silent(false);
    await until(async () => (await p.said())?.st !== 'blind');
    await p.still(250);
    expect([p.runs(), (await p.said()).st]).toEqual([0, 'press']);
  });

  it.each([
    ['is closed: the check waits', false, 0],
    ['is alive: the check goes', true, 1],
  ])('a card with a launch record, and the tab of its agent %s', async (_what, alive, runs) => {
    const p = start({ t1: { status: 'в очереди' } }, { code: 0 });
    p.comes('готово');
    const w = phaseWatch.watch({
      dataDir: p.data,
      project: p.project,
      retryMs: 200,
      tellMs: 200,
      log: () => {},
      stopped: () => false,
      changed: () => {},
      read: async () => board.read(p.project),
      held: () => false,
      recs: () => ({ t1: { sid: 's1', started: 100, title: 't1', kind: 'claude', grade: { st: 'done', round: 1 } } }),
      terminals: async () => ({
        tabs: alive ? [{ sid: 's1', kind: 'claude', ownTitle: 't1', state: 'done', alive: true }] : [],
        waiting: [],
      }),
      tell: () => {},
    });
    try {
      w.pass(board.read(p.project));
      if (alive) await until(() => p.head('check_result'));
      await p.still(400);
      expect([p.runs(), w.view(board.read(p.project)).f1.st]).toEqual([runs, alive ? 'passed' : 'press']);
    } finally {
      w.stop();
    }
  });

  it('while the daemon has not told the tabs the check of a card that was started here waits, with no button', async () => {
    const p = start({ t1: { status: 'в очереди' } }, { code: 0 });
    await p.open();
    await p.launch();
    p.silent(true);
    p.comes('готово');
    await until(async () => (await p.said())?.st === 'blind');
    await p.still(250);
    expect([p.runs(), (await p.said()).st]).toEqual([0, 'blind']);
  });

  it('a card at work in another phase holds the check, and it goes after that card', async () => {
    const p = start({ t1: {}, t2: { phase: 'f2' } }, { code: 0, phases: { f1: 'идёт', f2: 'идёт' } });
    await p.open();
    p.put('готово');
    await p.still(250);
    expect(p.runs(), 'an agent is at work').toBe(0);
    expect(await p.said()).toMatchObject({ st: 'busy', ids: ['t2'] });
    const r = await p.accept();
    expect([r.code, p.runs()], r.out).toEqual([4, 0]);
    expect(r.out).toContain('t2');
    p.put('ждёт ответа', 't2');
    await until(() => p.head('check_result'));
    expect(p.runs()).toBe(1);
    expect(await p.report()).toBeTruthy();
  });

  it('an agent that has written "done" and still goes on in its tab holds the check', async () => {
    const p = start({ t1: { status: 'в очереди' } }, { code: 0 });
    await p.open();
    await p.launch();
    p.put('готово');
    await p.still(250);
    await p.handle('sync');
    await p.still();
    expect(p.runs(), 'the tab is at work').toBe(0);
    p.tabs[0].state = 'done';
    await p.handle('sync');
    await until(() => p.runs() === 1);
    expect(p.runs()).toBe(1);
  });

  it('a daemon that has not told which tabs are open: agents may be at work, so the check waits', async () => {
    const p = start({ t1: { status: 'в очереди' } }, { code: 0 });
    await p.open();
    await p.launch();
    p.silent(true);
    p.put('готово');
    await p.still(250);
    expect([p.runs(), p.head('check_result')], 'the tab is at work').toEqual([0, '']);
    expect(await p.said()).toEqual({ st: 'blind', line: LINE });
    expect(await p.report()).toBeUndefined();
    p.tabs[0].state = 'done';
    // It asks more than once, and it is not the board that makes it ask: nothing happens there, and nobody looks at it.
    await p.still(250);
    expect(p.runs()).toBe(0);
    p.silent(false);
    await until(() => p.head('check_result'), 8000);
    expect([p.runs(), p.head('check_result').slice(0, 6)]).toEqual([1, 'прошла']);
  });

  it('the window is told of every change that is not on the board, also when the check only asks again', async () => {
    const p = start(
      { t1: { status: 'готово', closed: '2020-01-02 10:00' }, t2: { phase: '', status: 'готово' } },
      { checker: true },
    );
    const recs: Record<string, any> = {};
    const shown: any[] = [];
    let w: any = null;
    w = phaseWatch.watch({
      dataDir: p.data,
      project: p.project,
      retryMs: 200,
      tellMs: 200,
      log: () => {},
      stopped: () => false,
      changed: () => shown.push(w.view(board.read(p.project)).f1),
      read: async () => board.read(p.project),
      held: () => false,
      recs: () => recs,
      terminals: async () => ({ error: 'the daemon did not answer' }),
      tell: () => {},
    });
    try {
      const before = JSON.stringify(w.sig());
      w.pass(board.read(p.project));
      await until(() => shown.length, 5000);
      expect(shown.at(-1)).toEqual({ st: 'blind', line: LINE });
      expect(JSON.stringify(w.sig()), 'the window shows something else now').not.toBe(before);
      // The checker agent of a card has started: no file of the board says so.
      recs.t2 = { grade: { st: 'run' } };
      await until(() => shown.at(-1).st === 'busy', 5000);
      expect(shown.at(-1)).toEqual({ st: 'busy', line: LINE, ids: ['t2'] });
    } finally {
      w.stop();
    }
  });

  it('files have changed during the check, and it is not known who is at work: the answer does not count', async () => {
    const p = start({ t1: {} }, { git: true });
    await p.open();
    p.hold(true);
    p.put('готово');
    await until(() => p.runs() === 1);
    fs.writeFileSync(path.join(p.project, 't2.txt'), 'half\n');
    p.silent(true);
    p.hold(false);
    await p.still(250);
    expect([await p.said(), p.head('check_result')]).toEqual([{ st: 'blind', line: LINE }, '']);
    const before = p.runs();
    p.code(0);
    p.silent(false);
    await until(() => p.head('check_result'));
    expect([before, p.runs(), p.head('check_result').slice(0, 6)]).toEqual([1, 2, 'прошла']);
  });

  it('the checker agent of a card holds the check, and it goes after the answer', async () => {
    const p = start({ t1: { status: 'в очереди' } }, { code: 0, checker: true });
    p.judge(true);
    await p.open();
    await p.launch();
    p.tabs[0].state = 'done';
    p.put('готово');
    await p.handle('sync');
    await p.still(250);
    expect(p.runs(), 'the checker is at work').toBe(0);
    expect(await p.said()).toMatchObject({ st: 'busy', ids: ['t1'] });
    p.judge(false);
    await until(() => p.head('check_result'));
    expect(p.head('checked', 't1')).toMatch(/^выполнено/);
    expect([p.runs(), p.head('check_result').slice(0, 6)]).toEqual([1, 'прошла']);
  });

  it('a checker agent that cannot start does not hold the check for ever', async () => {
    const card = { status: 'в очереди' };
    const p = start({ t1: card, t2: card }, { code: 0, checker: true });
    await p.open();
    await p.launch('t1');
    await p.launch('t2');
    for (const t of p.tabs) t.state = 'done';
    p.put('готово', 't1');
    p.put('готово', 't2');
    await p.handle('sync');
    await until(() => p.head('check_result'));
    expect(p.head('checked', 't1') + p.head('checked', 't2')).toContain('не проверена');
    expect([p.runs(), p.head('check_result').slice(0, 6)], p.log.slice(-12).join('\n')).toEqual([1, 'прошла']);
  });

  it('a phase the main session makes by itself: the check goes after the checker agent', async () => {
    const p = start({ t1: {} }, { code: 0, checker: true, phases: { f1: 'идёт\nsolo: да' } });
    p.judge(true);
    await p.open();
    p.put('готово');
    await p.still(250);
    expect(p.runs(), 'the checker is at work').toBe(0);
    expect(await p.said()).toMatchObject({ st: 'busy', ids: ['t1'] });
    p.judge(false);
    await until(() => p.head('check_result'));
    expect(p.head('checked', 't1')).toMatch(/^выполнено/);
    expect([p.runs(), p.head('check_result').slice(0, 6)]).toEqual([1, 'прошла']);
  });

  it('cards closed by hand have no checker agent to wait for', async () => {
    const p = start({ t1: {} }, { code: 0, checker: true });
    await p.open();
    p.put('готово');
    await until(() => p.head('check_result'));
    expect(p.runs()).toBe(1);
  });

  it('an agent that has started while the check waited for its turn holds it too', async () => {
    const p = start(
      { t1: {}, t2: { phase: 'f2', status: 'в очереди' } },
      { code: 0, phases: { f1: 'идёт', f2: 'идёт' } },
    );
    p.load(true);
    await p.open();
    p.put('готово');
    await p.still(250);
    expect(p.runs(), 'the load flag is there').toBe(0);
    p.put('в работе', 't2');
    p.load(false);
    // Longer than the program takes to look at the flag again.
    await p.still(250);
    expect(p.runs(), 'an agent is at work').toBe(0);
    p.put('готово', 't2');
    await until(() => p.head('check_result', 'f2'));
    expect(p.runs()).toBe(1);
  });

  it('a red check beside an agent that has started meanwhile does not count, and is made again after it', async () => {
    const p = start(
      { t1: {}, t2: { phase: 'f2', status: 'в очереди' } },
      { phases: { f1: 'идёт', f2: 'идёт' }, git: true },
    );
    await p.open();
    p.hold(true);
    p.put('готово');
    await until(() => p.runs() === 1);
    p.put('в работе', 't2');
    fs.writeFileSync(path.join(p.project, 't2.txt'), 'half\n');
    await p.still();
    p.hold(false);
    await p.still(250);
    expect(p.head('check_result')).toBe('');
    expect(p.notes.join('\n')).not.toContain('f1');
    p.code(0);
    p.put('ждёт ответа', 't2');
    await until(() => p.head('check_result'));
    expect(p.head('check_result')).toMatch(/^прошла/);
    expect(p.runs()).toBe(2);
  });

  it('an agent that has come and gone while the command ran: the red check is made again', async () => {
    const p = start(
      { t1: {}, t2: { phase: 'f2', status: 'в очереди' } },
      { phases: { f1: 'идёт', f2: 'идёт' }, git: true },
    );
    await p.open();
    p.hold(true);
    p.put('готово');
    await until(() => p.runs() === 1);
    p.put('в работе', 't2');
    fs.writeFileSync(path.join(p.project, 't2.txt'), 'half\n');
    await p.handle('sync');
    await p.still();
    p.put('ждёт ответа', 't2');
    await p.still();
    p.hold(false);
    await until(() => p.head('check_result'));
    expect(p.runs(), 'the first answer may be about half of its work').toBe(2);
  });

  it('two phases that are over get one check, an accepted one gets none', async () => {
    const done = { status: 'готово', closed: '2020-01-02 10:00' };
    const p = start(
      { t1: done, t2: { ...done, phase: 'f2' }, t3: { ...done, phase: 'f3' } },
      { code: 0, phases: { f1: 'идёт', f2: 'идёт', f3: 'готова' } },
    );
    await p.open();
    await until(() => p.head('check_result') && p.head('check_result', 'f2'));
    await p.still();
    expect([p.runs(), p.head('check_result', 'f3')]).toEqual([1, '']);
    expect(p.head('check_result', 'f2')).toMatch(/^прошла/);
  });

  it('a red check is told once and is not made again by itself', async () => {
    const p = start();
    await p.open();
    p.put('готово');
    await until(() => p.notes.some((x) => x.includes('f1')));
    // The program writes into the file of the phase, and somebody into another card.
    p.add('t7', { status: 'в очереди', phase: '' });
    await p.still(250);
    p.shut();
    await p.open();
    expect(p.runs()).toBe(1);
    expect(p.notes.filter((x) => x.includes('f1'))).toHaveLength(1);
  });
});

describe('the way out of a red check', { timeout: 60000 }, () => {
  const red = { t1: { status: 'готово', closed: '2020-01-02 10:00' } };

  it('accept makes the check by itself while the window is closed, and again after the files were corrected', async () => {
    fast.powershell(true);
    const p = start(red);
    const one = await p.accept();
    expect([one.code, p.runs()], one.out).toEqual([4, 1]);
    expect(p.head('check_result')).toMatch(/^не прошла/);
    p.code(0);
    const two = await p.accept();
    expect([two.code, p.runs()], two.out).toEqual([0, 2]);
    expect(two.out).toContain(STEPS);
  });

  it('the button of the window makes it again, on the same files too', async () => {
    fast.powershell(true);
    const p = start(red, { git: true });
    await p.open();
    await until(() => p.head('check_result'));
    // The cause was not in the files.
    p.code(0);
    expect((await p.handle('phaseCheck', 'f1')).error).toBeUndefined();
    await until(() => p.head('check_result').startsWith('прошла'));
    expect([p.runs(), p.head('check_result').slice(0, 6)]).toEqual([2, 'прошла']);
    expect(await p.report()).toBeTruthy();
  });

  it('the button works while the daemon does not answer: the check goes when it does', async () => {
    const p = start(red);
    await p.open();
    await until(() => p.head('check_result'));
    // The window has read the board after its own mark in the phase.
    await p.still(250);
    p.code(0);
    p.silent(true);
    await p.handle('phaseCheck', 'f1');
    await p.still();
    expect(p.runs()).toBe(1);
    p.silent(false);
    await until(() => p.head('check_result').startsWith('прошла'), 8000);
    expect([p.runs(), p.head('check_result').slice(0, 6)]).toEqual([2, 'прошла']);
  });

  it('the button while an agent is at work: the window is told at once whom the check waits for', async () => {
    const p = start(
      { ...red, t2: { phase: 'f2', status: 'в очереди' }, t3: { ...red.t1, phase: 'f3' } },
      { phases: { f1: 'идёт', f2: 'идёт', f3: 'идёт' } },
    );
    await p.open();
    await until(() => p.head('check_result'));
    p.put('в работе', 't2');
    // The window has got the board with this card.
    await p.still(250);
    expect(p.sent.at(-1)!.f1).toMatchObject({ st: 'failed', code: 1 });
    p.sent.length = 0;
    await p.handle('phaseCheck', 'f1');
    await until(() => p.sent.length, 5000);
    expect(p.sent.at(-1)?.f1).toEqual({ st: 'busy', line: LINE, ids: ['t2'] });
    // The button of another phase: the check waits for the same agent.
    p.sent.length = 0;
    await p.handle('phaseCheck', 'f3');
    await until(() => p.sent.length, 5000);
    expect(p.sent.at(-1)?.f3).toEqual({ st: 'busy', line: LINE, ids: ['t2'] });
    expect(p.runs()).toBe(1);
  });

  it('kermach roadmap solo says that the check has not passed, and offers the acceptance after it', async () => {
    const p = start(red);
    expect((await p.accept()).code).toBe(4);
    const one = await p.cli(['solo', 'f1']);
    expect([one.code, one.out.includes('общая проверка проекта ещё не пройдена')], one.out).toEqual([0, true]);
    p.code(0);
    expect((await p.accept()).code).toBe(0);
    const two = await p.cli(['solo', 'f1']);
    expect(two.out).toContain('Все карты фазы готовы: предложи человеку принять фазу');
    expect(two.out).not.toContain('ещё не пройдена');
  });

  it('a new card in the phase: the check goes when it is done', async () => {
    const p = start(red);
    await p.open();
    await until(() => p.head('check_result'));
    p.add('t9', {});
    await p.still();
    p.code(0);
    p.put('готово', 't9');
    await until(() => p.head('check_result').startsWith('прошла'));
    expect(p.runs()).toBe(2);
    expect(p.head('check_result')).toMatch(/^прошла/);
  });

  it('the person may accept without the check, and it is said', async () => {
    fast.powershell(true);
    const p = start(red);
    await p.open();
    await until(() => p.head('check_result'));
    const r = await p.accept('f1', '--without-check');
    expect([r.code, p.runs()], r.out).toEqual([0, 1]);
    expect(r.out).toContain(STEPS);
    expect(r.out.split('\n').slice(0, 2).join('\n')).toContain('Общая проверка проекта не пройдена');
    expect((await p.handle('accept', 'f1', { without: true })).text).toContain('Общая проверка проекта не пройдена');
    expect(await p.said()).toMatchObject({ st: 'failed', skipped: true });
    p.put('готова', 'f1');
    await until(() => p.head('check_result').startsWith('принято'));
    expect(p.head('check_result')).toMatch(/^принято без общей проверки — \d{4}-/);
    expect(p.status('f1')).toBe('готова');
  });

  it('the word given to kermach roadmap accept is enough for the file of the phase', async () => {
    fast.powershell(true);
    const p = start(red);
    await p.open();
    expect(await until(() => p.head('check_result'))).toBe(true);
    expect((await p.accept('f1', '--without-check')).code).toBe(0);
    p.put('готова', 'f1');
    expect(await until(() => p.head('check_result').startsWith('принято'))).toBe(true);
  });

  it('a phase accepted elsewhere keeps its file as it came: nobody has agreed here to go without the check', async () => {
    fast.powershell(true);
    const p = start(red);
    await p.open();
    expect(await until(() => p.head('check_result'))).toBe(true);
    const told = p.head('check_result');
    p.put('готова', 'f1');
    await p.handle('sync');
    await p.still();
    expect([p.status('f1'), p.head('check_result'), p.runs()]).toEqual(['готова', told, 1]);
  });

  it.each(['t1', 't1,t2', 'compose'])('an agent (%s) may not accept without the check', async (card) => {
    const p = start(red);
    await p.open();
    await until(() => p.head('check_result'));
    const r = await p.acceptFrom(card, 'f1', '--without-check');
    expect(r.code, r.out).toBe(5);
    expect(r.out).not.toContain(STEPS);
    expect((await p.handle('accept', 'f1')).text, 'the window').toBeUndefined();
    expect(await p.report()).toBeUndefined();
    const said = await p.acceptFrom(card);
    expect(said.code, said.out).toBe(4);
    expect(said.out, 'the way out is not offered to it').not.toContain('--without-check');
  });

  it('the word of the person is about this end of the phase: a card taken back asks for the check again', async () => {
    const p = start(red);
    await p.open();
    await until(() => p.head('check_result'));
    expect((await p.accept('f1', '--without-check')).code).toBe(0);
    expect(await p.report()).toBeTruthy();
    p.put('в работе');
    await p.still();
    p.put('готово');
    await until(() => p.runs() === 2);
    await until(async () => (await p.said())?.st === 'failed');
    expect(await p.said(), 'the word was about the end before').not.toHaveProperty('skipped');
    expect((await p.handle('accept', 'f1')).text).toBeUndefined();
    expect(await p.report()).toBeUndefined();
    expect((await p.accept()).code).toBe(4);
  });

  it('the same while the window was closed', async () => {
    const p = start(red);
    expect((await p.accept()).code).toBe(4);
    expect((await p.accept('f1', '--without-check')).code).toBe(0);
    p.put('в работе');
    p.put('готово');
    await p.open();
    await until(() => p.runs() === 2);
    await p.still();
    expect((await p.handle('accept', 'f1')).text).toBeUndefined();
    expect(await p.report()).toBeUndefined();
  });

  it('the button is not lost while the check of another phase goes on', async () => {
    const p = start({ ...red, t2: { phase: 'f2' } }, { phases: { f1: 'идёт', f2: 'идёт' } });
    p.put('ждёт ответа', 't2');
    await p.open();
    await until(() => p.head('check_result'));
    p.hold(true);
    p.put('готово', 't2');
    await until(() => p.runs() === 2);
    // The window has got the board with the check that goes.
    await p.still(250);
    p.sent.length = 0;
    await p.handle('phaseCheck', 'f1');
    await until(() => p.sent.length, 5000);
    expect(p.sent.at(-1)?.f1, 'the window').toEqual({ st: 'run', line: LINE });
    p.hold(false);
    await until(() => p.runs() === 3);
    expect(p.runs()).toBe(3);
  });

  it('the button during a check is kept by the check itself, also if nobody reads the board again', async () => {
    const p = start({ ...red, t2: { phase: 'f2' } }, { phases: { f1: 'идёт', f2: 'идёт' } });
    const w = phaseWatch.watch({
      dataDir: p.data,
      project: p.project,
      retryMs: 200,
      tellMs: 200,
      log: () => {},
      stopped: () => false,
      changed: () => {},
      read: async () => board.read(p.project),
      held: () => false,
      recs: () => ({}),
      terminals: async () => ({ tabs: [] }),
      tell: () => {},
    });
    const idle = () => until(() => w.sig()[0] === null);
    try {
      p.put('ждёт ответа', 't2');
      w.pass(board.read(p.project));
      await until(() => p.head('check_result'));
      await idle();
      p.hold(true);
      p.put('готово', 't2');
      w.pass(board.read(p.project));
      await until(() => p.runs() === 2);
      w.check('f1');
      p.hold(false);
      await until(() => p.runs() === 3, 8000);
      expect(p.runs()).toBe(3);
      await idle();
    } finally {
      w.stop();
    }
  });
});

describe('only a check that has passed opens the acceptance', { timeout: 60000 }, () => {
  const red = { t1: { status: 'готово', closed: '2020-01-02 10:00' } };
  afterEach(() => {
    vi.restoreAllMocks();
  });
  const shut = async (p: ReturnType<typeof start>) => {
    expect((await p.handle('accept', 'f1')).text, 'the button of the window').toBeUndefined();
    expect((await p.handle('phaseSum', 'f1')).error, 'the result of the phase').toContain('has not passed');
    expect(await p.report()).toBeUndefined();
    const r = await p.accept();
    expect(r.code, r.out).toBe(4);
    expect(r.out).not.toContain(STEPS);
  };

  it('code 1: the window, the result of the phase and the command are shut', async () => {
    const p = start(red);
    await p.open();
    await until(() => p.head('check_result'));
    await shut(p);
  });

  it('the time was over', async () => {
    const p = start(red);
    // Ten minutes are not waited for here: the runner of commands has its own test.
    const late = { st: 'timeout', code: 1, out: 'half of it', why: '' };
    const run = vi.spyOn(checkRun, 'run').mockImplementation(async (o: any) => {
      expect(await o.may()).toBe('');
      return late;
    });
    await p.open();
    await until(() => p.head('check_result'));
    expect(run).toHaveBeenCalledTimes(1);
    expect(p.head('check_result')).toMatch(/^не уложилась в 10 мин/);
    expect(await p.said()).toMatchObject({ st: 'timeout' });
    await shut(p);
  });

  it('there is no such program', async () => {
    const line = 'kermach-no-such-program check';
    const p = start(red, { line, allowed: line });
    await p.open();
    await until(() => p.head('check_result'));
    expect(p.head('check_result')).toMatch(/^не проверено/);
    expect(await p.said()).toMatchObject({ st: 'start' });
    await shut(p);
  });

  it('the mark of this computer and the card have one time in these tests, also when the minute is over between them', () => {
    const p = start();
    vi.spyOn(board, 'stamp').mockReturnValueOnce('2027-01-01 10:00').mockReturnValue('2027-01-01 10:01');
    p.put('готово');
    expect(rule.isHere(p.data, p.project, board.oneCard(p.project, 't1'))).toBe(true);
  });

  it('a "done" whose own command has not passed: the project is not checked yet', async () => {
    const p = start({ t1: {} }, { code: 0 });
    const own = 'node own.cjs';
    fs.writeFileSync(path.join(p.project, 'own.cjs'), 'process.exit(1);');
    fs.writeFileSync(path.join(p.root, 't1.md'), p.text('t1').replace('\nkind: ', `\ncheck_run: ${own}\nkind: `));
    allow.approve(p.data, p.project, { id: 't1', check_run: own }, { line: own, pattern: own, at: '2020-01-01 09:00' });
    await p.open();
    // Nobody has judged this "done": the window is closed.
    p.shut();
    p.put('готово');
    const r = await p.accept();
    expect(p.runs(), r.out).toBe(0);
    await p.open();
    await until(() => p.head('check_result', 't1'));
    expect(p.head('check_result', 't1')).toMatch(/^не прошла/);
    await p.still();
    expect(p.runs()).toBe(0);
    expect(p.head('check_result')).toBe('');
  });

  it('the last card was finished elsewhere and nobody has approved its command: the project is not checked by itself', async () => {
    const p = start({ t1: {}, t2: {} }, { code: 0 });
    const own = 'node own.cjs';
    fs.writeFileSync(path.join(p.project, 'own.cjs'), '');
    fs.writeFileSync(path.join(p.root, 't2.md'), p.text('t2').replace('\nkind: ', `\ncheck_run: ${own}\nkind: `));
    await p.open();
    p.put('готово');
    p.comes('готово', 't2');
    await p.handle('sync');
    await p.still(400);
    const t2 = async () => (await p.handle('board')).cards.find((c: any) => c.id === 't2');
    expect([(await t2()).chk, p.status('t2'), p.runs(), p.head('check_result')]).toEqual(['ask', 'готово', 0, '']);
    // The consent runs its command here, so the phase is over and goes on by itself.
    expect((await p.handle('checkAllow', 't2', { line: own, pattern: own })).error).toBeUndefined();
    await until(() => p.head('check_result'));
    expect([p.runs(), (await p.said()).st]).toEqual([1, 'passed']);
  });

  it('a red check at the end of another phase shuts this one too, and the main session is told', async () => {
    const p = start({ ...red, t2: { phase: 'f2' } }, { code: 0, git: true, phases: { f1: 'идёт', f2: 'идёт' } });
    p.put('ждёт ответа', 't2');
    await p.open();
    await until(() => p.head('check_result').startsWith('прошла'));
    expect(await p.report()).toBeTruthy();
    fs.writeFileSync(path.join(p.project, 't2.txt'), 'broken\n');
    p.code(1);
    p.put('готово', 't2');
    await until(() => p.head('check_result', 'f2'));
    expect(p.head('check_result')).toMatch(/^не прошла, код 1/);
    await until(() => p.notes.some((x) => /f1, f2.*не прошла/.test(x)));
    expect(p.notes.join('\n')).toMatch(/f1, f2.*не прошла/);
    await shut(p);
    // The cause is removed: one check opens both.
    const n = p.runs();
    p.code(0);
    fs.writeFileSync(path.join(p.project, 't2.txt'), 'mended\n');
    await p.handle('phaseCheck', 'f2');
    await until(() => p.head('check_result', 'f2').startsWith('прошла'));
    expect(p.head('check_result')).toMatch(/^прошла/);
    expect(p.runs()).toBe(n + 1);
    expect(await p.report()).toBeTruthy();
  });

  it('a check that did not start says nothing of a phase that has passed', async () => {
    const p = start({ ...red, t2: { phase: 'f2' } }, { code: 0, phases: { f1: 'идёт', f2: 'идёт' } });
    p.put('ждёт ответа', 't2');
    await p.open();
    await until(() => p.head('check_result').startsWith('прошла'));
    vi.spyOn(checkRun, 'run').mockImplementation(async (o: any) => {
      expect(await o.may()).toBe('');
      return { st: 'notStarted', code: 1, out: '', why: 'program' };
    });
    p.put('готово', 't2');
    await until(() => p.head('check_result', 'f2'));
    expect(p.head('check_result', 'f2')).toMatch(/^не проверено/);
    expect(p.head('check_result')).toMatch(/^прошла/);
    expect(await p.report()).toBeTruthy();
  });

  it('a card that only waits for its checker agent: the answer names the window, which starts it', async () => {
    const p = start({ t1: { status: 'в очереди' } }, { code: 0, checker: true });
    p.judge(true);
    await p.open();
    await p.launch();
    p.tabs[0].state = 'done';
    p.shut();
    p.put('готово');
    const r = await p.accept();
    expect([r.code, p.runs()], r.out).toEqual([4, 0]);
    expect(r.out).toContain('t1');
    expect(r.out).toMatch(/агент-проверяющий.*окно/s);
    expect(r.out).not.toContain('когда остановятся агенты');
  });
});

describe('the project is a copy (a work tree)', { timeout: 60000 }, () => {
  const done = { t1: { status: 'готово', closed: '2020-01-02 10:00' } };

  it('its window and the command say the same, also without a board in the main folder', async () => {
    const p = start(done, { git: true });
    const c = p.copy();
    fs.rmSync(path.join(p.project, '.kermach'), { recursive: true, force: true });
    allow.approve(p.data, c.at, { id: 't0', check_run: LINE }, { line: LINE, pattern: LINE, at: '2020-01-01 09:00' });
    await p.open(c.at);
    await until(() => c.head());
    expect((await p.handle('accept', 'f1')).text, 'the window').toBeUndefined();
    const r = await p.cli(['accept', 'f1'], { cwd: c.at });
    expect([r.code, p.runs()], r.out).toEqual([4, 1]);
    expect(r.out).toContain('total 1180, expected 1200');
    expect(r.out).not.toContain(STEPS);
    expect((await p.cli(['status'], { cwd: c.at })).out).toMatch(/f1 .*1\/1 готово, общая проверка проекта не прошла/);
  });

  it('the card is done only there: its files are checked, by the consent for the project', async () => {
    const p = start({ t1: {} }, { git: true });
    const c = p.copy();
    fs.writeFileSync(c.file('t1'), cardFile('t1', done.t1));
    const one = await p.cli(['accept', 'f1'], { cwd: c.at });
    expect([one.code, p.runs()], one.out).toEqual([4, 1]);
    expect(one.out).not.toContain(STEPS);
    expect(c.head()).toMatch(/^не прошла, код 1/);
    expect(p.head('check_result'), 'the board of the main folder').toBe('');
    fs.writeFileSync(path.join(c.at, 'check.cjs'), CHECK.replace(/process\.exit.*/, 'process.exit(0);'));
    const two = await p.cli(['accept', 'f1'], { cwd: c.at });
    expect([two.code, p.runs()], two.out).toEqual([0, 2]);
    expect(two.out).toContain(STEPS);
  });

  it('the command of the project holds there, if the passport of the copy names none', async () => {
    const p = start(done, { git: true });
    const c = p.copy();
    c.passport('');
    expect(board.checkAll(c.at)).toBe('');
    const r = await p.cli(['accept', 'f1'], { cwd: c.at });
    expect([r.code, p.runs()], r.out).toEqual([4, 1]);
    expect(c.head()).toMatch(/^не прошла, код 1/);
    // Taken out of the passport of the project too: only the person may do that.
    expect((await p.accept()).code).toBe(4);
    p.passport('');
    const gone = await p.cli(['accept', 'f1'], { cwd: c.at });
    expect(gone.code, gone.out).toBe(4);
    expect(gone.out).not.toContain(STEPS);
  });

  it('a pattern approved for the project takes a file that only the copy has', async () => {
    const p = start(done, { git: true, approved: false });
    const c = p.copy();
    const consent = { line: LINE, pattern: 'node {файлы}', at: '2020-01-01 09:00' };
    allow.approve(p.data, p.project, { id: 't0', check_run: LINE }, consent);
    fs.writeFileSync(path.join(c.at, 'new.cjs'), CHECK);
    c.passport('node new.cjs');
    const r = await p.cli(['accept', 'f1'], { cwd: c.at });
    expect([r.code, p.runs()], r.out).toEqual([4, 1]);
    expect(c.head()).toMatch(/^не прошла, код 1/);
  });

  it('its window knows the command of the project too, if the passport of the copy names none', async () => {
    const p = start(done, { git: true });
    const c = p.copy();
    c.passport('');
    await p.open(c.at);
    await until(() => c.head(), 10000);
    expect([p.runs(), c.head().slice(0, 16)]).toEqual([1, 'не прошла, код 1']);
    expect(await p.said()).toMatchObject({ st: 'failed', line: LINE });
    expect([(await p.handle('accept', 'f1')).text, await p.report()], 'the window').toEqual([undefined, undefined]);
    const r = await p.cli(['accept', 'f1'], { cwd: c.at });
    expect([r.code, p.runs()], r.out).toEqual([4, 1]);
    expect(await p.handle('checkState', 'passport')).toMatchObject({ st: 'ok', line: LINE, folder: c.at });
    // The main folder is on another branch now, where the passport has no such line: only the person may take it away.
    p.passport('');
    await p.handle('sync');
    await until(async () => (await p.said())?.st === 'ask', 10000);
    expect(await p.said()).toMatchObject({ st: 'ask', was: LINE });
    expect([(await p.handle('accept', 'f1')).text, await p.report()], 'the window').toEqual([undefined, undefined]);
    expect(await p.handle('checkState', 'passport')).toMatchObject({ st: 'changed', line: '', was: LINE });
    expect((await p.handle('checkAllow', 'passport', { line: '', pattern: '' })).st).toBe('none');
    await until(async () => !(await p.said()), 10000);
    expect((await p.handle('accept', 'f1')).text).toContain(STEPS);
  });

  it('the consent given for the project holds in its window, and can be taken back there', async () => {
    const p = start(done, { code: 0, git: true });
    const c = p.copy();
    p.hold(true);
    await p.open(c.at);
    await until(() => p.runs() === 1, 10000);
    expect(p.runs()).toBe(1);
    expect(await p.handle('checkState', 'passport')).toMatchObject({ st: 'ok', line: LINE });
    expect((await p.handle('checkForget', 'passport')).st).toBe('new');
    await p.handle('sync');
    await until(async () => (await p.said()).st === 'ask', 10000);
    p.hold(false);
    await p.still();
    expect([(await p.said()).st, c.head()], 'the check was called off').toEqual(['ask', '']);
    expect((await p.accept()).code, 'the consent is of the project').toBe(4);
    expect((await p.handle('checkAllow', 'passport', { line: LINE, pattern: LINE })).st).toBe('ok');
    await until(() => c.head());
    expect(c.head()).toMatch(/^прошла/);
  });

  it.each([
    ['the copy names the command', true],
    ['only the project does', false],
  ])('a command nobody has approved is approved in the window of the copy: %s', async (_what, own) => {
    const p = start(done, { code: 0, git: true, approved: false });
    const c = p.copy();
    if (!own) c.passport('');
    await p.open(c.at);
    await until(async () => (await p.said())?.st === 'ask', 10000);
    expect(await p.said()).toMatchObject({ st: 'ask', line: LINE });
    expect(await p.handle('checkState', 'passport')).toMatchObject({ st: 'new', line: LINE });
    expect((await p.handle('checkAllow', 'passport', { line: LINE, pattern: LINE })).st).toBe('ok');
    await until(() => c.head());
    expect([p.runs(), c.head().slice(0, 6)]).toEqual([1, 'прошла']);
  });

  it.each([
    ['of a copy that is elsewhere', 'copy', LINE],
    ['of a copy that is not there', 'none', LINE],
    ['and names no command', 'copy', ''],
    ['with a file .git that git does not write so', 'copy', LINE, 'gitdir: .own\n'],
  ])(
    'only a copy that git knows has the consent of the project, not a folder %s',
    async (_what, name, line, first = '') => {
      const p = start(done, { code: 0, git: true });
      const c = p.copy();
      const at = path.join(c.at, '..', 'foreign');
      c.passport(line);
      fs.cpSync(c.at, at, { recursive: true });
      // The file git makes is a hidden one: it is not written over on Windows.
      fs.rmSync(path.join(at, '.git'));
      fs.writeFileSync(path.join(at, '.git'), `${first}gitdir: ${p.project}/.git/worktrees/${name}\n`);
      fs.mkdirSync(path.join(at, '.own'));
      fs.writeFileSync(path.join(at, '.own', 'gitdir'), '../.git');
      await p.open(at);
      await until(async () => (await p.said())?.st === 'ask', 10000);
      const r = await p.cli(['accept', 'f1'], { cwd: at });
      expect([(await p.said()).st, r.code, p.runs()], r.out).toEqual(['ask', 4, 0]);
    },
  );

  it('the load flag of the project holds the check of its window', async () => {
    const p = start(done, { git: true });
    const c = p.copy();
    p.load(true);
    await p.open(c.at);
    await p.still(250);
    expect([p.runs(), (await p.said()).st]).toEqual([0, 'load']);
    p.load(false);
    await until(() => c.head());
    expect(p.runs()).toBe(1);
  });

  it('the load flag of the project holds the check there', async () => {
    const p = start(done, { git: true });
    const c = p.copy();
    p.load(true);
    const r = p.cli(['accept', 'f1'], { cwd: c.at });
    expect(await p.waitsOr(() => p.runs())).toBe(true);
    await p.still(250);
    expect(p.runs()).toBe(0);
    p.load(false);
    expect([(await r).code, p.runs()], (await r).out).toEqual([4, 1]);
  });
});

describe('who is at work, for the command', { timeout: 60000 }, () => {
  const red = { t1: { status: 'готово', closed: '2020-01-02 10:00' } };
  /** The daemon with one tab of an agent. */
  const withTab = (p: ReturnType<typeof start>, title: string, state: string) =>
    daemon((cmd) =>
      cmd === 'list'
        ? { ok: true, sessions: [{ sid: 's9', project: p.project, title, meta: { kind: 'claude' }, state }] }
        : { ok: true, pid: 1 },
    );

  it('an agent that has written "done" and still goes on in its tab holds the check', async () => {
    const p = start(red, { code: 0 });
    for (const [state, code, runs] of [
      ['working', 4, 0],
      ['done', 0, 1],
    ] as const) {
      const d = await withTab(p, 't1 Card t1', state);
      try {
        const r = await p.cli(['accept', 'f1'], { pipe: d.pipe });
        expect([r.code, p.runs()], `${state}\n${r.out}`).toEqual([code, runs]);
        if (state === 'working') expect(r.out).toContain('когда остановятся агенты: t1');
      } finally {
        d.stop();
      }
    }
  });

  it.each(['in a copy of the project', 'on credits'])("a card %s is in nobody's way", async (where) => {
    const p = start({ ...red, t2: { phase: 'f2' } }, { code: 0, phases: { f1: 'идёт', f2: 'идёт' } });
    const d = await withTab(p, 't2 Card t2', 'working');
    try {
      const held = await p.cli(['accept', 'f1'], { pipe: d.pipe });
      expect([held.code, p.runs()], held.out).toEqual([4, 0]);
      if (where === 'on credits') {
        const jobs = path.join(p.project, '.kermach', 'credits');
        fs.mkdirSync(jobs);
        fs.writeFileSync(path.join(jobs, 'c1.md'), '---\nid: c1\ncard: t2\nstatus: идёт\n---\nthe job\n');
      } else p.record('t2', { sid: 's9', copy: path.join(p.project, '..', 'copy') });
      const r = await p.cli(['accept', 'f1'], { pipe: d.pipe });
      expect([r.code, p.runs()], r.out).toEqual([0, 1]);
    } finally {
      d.stop();
    }
  });
});

describe('what is not known, and two at once', { timeout: 60000 }, () => {
  const red = { t1: { status: 'готово', closed: '2020-01-02 10:00' } };

  it.each([
    ['the list of tabs', 'list'],
    ['the greeting', 'hello'],
  ])('a daemon that refuses %s: agents may be at work, so the check is not made, and it is said', async (_what, no) => {
    const p = start(red, { code: 0 });
    const d = await daemon((cmd) => (cmd === no ? { ok: false, error: 'busy' } : { ok: true, pid: 1 }));
    try {
      const r = await p.cli(['accept', 'f1'], { pipe: d.pipe });
      expect([r.code, p.runs()], r.out).toEqual([4, 0]);
      expect(r.out).toContain('работают ли сейчас агенты');
      expect(r.out).not.toContain(STEPS);
    } finally {
      d.stop();
    }
    expect((await p.accept()).code, 'without a daemon there are no tabs').toBe(0);
  });

  it('two commands at once make one check', async () => {
    const p = start(red, { git: true });
    p.hold(true);
    const both = [p.accept(), p.accept()];
    await until(() => p.runs() === 1);
    expect(await p.waitsOr(() => p.runs() > 1)).toBe(true);
    await p.still(250);
    p.hold(false);
    const [a, b] = await Promise.all(both);
    expect([a!.code, b!.code, p.runs()], a!.out + b!.out).toEqual([4, 4, 1]);
    for (const r of [a!, b!]) expect(r.out).toContain('total 1180, expected 1200');
  });

  it('the window and the command at once make one check', async () => {
    const p = start(red, { git: true });
    p.hold(true);
    await p.open();
    await until(() => p.runs() === 1);
    const cmd = p.accept();
    expect(await p.waitsOr(() => p.runs() > 1)).toBe(true);
    await p.still(250);
    p.hold(false);
    const r = await cmd;
    expect([r.code, p.runs()], r.out).toEqual([4, 1]);
  });
});

describe('the consent of the person', { timeout: 60000 }, () => {
  it('a command nobody has approved is not run, and after the consent the phase is checked', async () => {
    fast.powershell(true);
    const p = start({ t1: {} }, { code: 0, approved: false });
    await p.open();
    p.put('готово');
    await until(() => p.notes.some((x) => x.includes('f1')));
    expect(p.notes.join('\n')).toContain(LINE);
    expect(await p.said()).toMatchObject({ st: 'ask' });
    const r = await p.accept();
    expect([r.code, p.runs()], r.out).toEqual([4, 0]);
    expect(r.out).toContain(LINE);
    // The board is read again, and the window is opened anew: the person has been told already.
    p.add('t7', { status: 'в очереди', phase: '' });
    await p.still();
    p.shut();
    await p.open();
    expect(p.notes.filter((x) => x.includes('f1'))).toHaveLength(1);
    expect((await p.handle('checkState', 'passport')).st).toBe('new');
    expect((await p.handle('checkAllow', 'passport', { line: LINE, pattern: LINE })).st).toBe('ok');
    await until(() => p.head('check_result'));
    expect(p.runs()).toBe(1);
    expect(p.head('check_result')).toMatch(/^прошла/);
  });

  it.each(['taken back', 'of another command'])('a consent %s while the command runs ends it', async (how) => {
    const p = start({ t1: {} }, { code: 0, git: true });
    await p.open();
    p.hold(true);
    p.put('готово');
    await until(() => p.runs() === 1);
    if (how === 'taken back') expect((await p.handle('checkForget', 'passport')).st).toBe('new');
    else p.passport('node --version');
    await p.handle('sync');
    await until(async () => (await p.said()).st === 'ask');
    // Time for the program to end the command; it would go on for as long as it is held.
    await p.still();
    p.hold(false);
    await p.still(250);
    expect([(await p.said()).st, p.head('check_result'), p.runs()]).toEqual(['ask', '', 1]);
    expect(await p.report()).toBeUndefined();
  });

  it.each([
    ['joined with &&', 'node check.cjs && node check.cjs', 'sign'],
    ['with a place of a pattern', 'node check.cjs {ts,js}', 'place'],
  ])('a command the program never runs (%s) is to be written anew, not approved', async (_how, line, why) => {
    const p = start({ t1: {} }, { line, approved: false });
    await p.open();
    p.put('готово');
    await until(() => p.notes.some((x) => x.includes('f1')));
    const told = p.notes.find((x) => x.includes('f1'))!;
    const r = await p.accept();
    expect([r.code, p.runs()], r.out).toEqual([4, 0]);
    for (const text of [told, r.out]) {
      expect(text).toContain('check_all');
      expect(text).toContain('ерепишите');
      expect(text).not.toMatch(/прочита(?:ть|йте) команду/);
    }
    expect(await p.said()).toMatchObject({ st: 'ask', bad: true });
    expect((await p.handle('checkState', 'passport')).why).toBe(why);
  });

  it('the same for a command that took the place of an approved one', async () => {
    const line = `${LINE} && ${LINE}`;
    const p = start({ t1: {} });
    await p.open();
    expect((await p.handle('checkAllow', 'passport', { line: LINE, pattern: LINE })).st).toBe('ok');
    p.passport(line);
    expect(await p.handle('checkState', 'passport')).toMatchObject({ st: 'changed', was: LINE, why: 'sign' });
    p.put('готово');
    await until(() => p.notes.some((x) => x.includes('f1')));
    const told = p.notes.find((x) => x.includes('f1'))!;
    const r = await p.accept();
    expect([r.code, p.runs()], r.out).toEqual([4, 0]);
    for (const text of [told, r.out]) {
      expect(text).toContain('ерепишите ключ check_all');
      expect(text).not.toMatch(/прочита(?:ть|йте) команду/);
    }
    expect(await p.said()).toEqual({ st: 'ask', line, was: LINE, bad: true });
    // What the texts say is so: there is no way to approve it.
    expect((await p.handle('checkAllow', 'passport', { line, pattern: line })).error).toBe('sign');
  });

  it.each([
    ['changed', 'node --version'],
    ['taken out', ''],
  ])('a command an agent has %s after its launch is not run and opens nothing', async (_how, line) => {
    const p = start({ t1: { status: 'в очереди' } }, { code: 0 });
    await p.open();
    await p.launch();
    p.passport(line);
    p.put('готово');
    p.tabs[0].state = 'done';
    await p.handle('sync');
    await p.still(250);
    expect(p.runs()).toBe(0);
    expect(await p.said()).toMatchObject({ st: 'ask' });
    expect(await p.report()).toBeUndefined();
    expect((await p.accept()).code).toBe(4);
    expect((await p.handle('checkState', 'passport')).was).toBe(LINE);
  });

  it.each([
    ['the check was made', true],
    ['the person has approved it', false],
  ])('a command taken out after %s opens nothing, though no agent was launched', async (_when, made) => {
    const p = start({ t1: {} }, { approved: made });
    await p.open();
    if (made) {
      p.put('готово');
      await until(() => p.head('check_result'));
      p.passport('');
    } else {
      expect((await p.handle('checkAllow', 'passport', { line: LINE, pattern: LINE })).st).toBe('ok');
      p.passport('');
      p.put('готово');
    }
    await p.still();
    expect(await p.said()).toMatchObject({ st: 'ask', was: LINE });
    expect(await p.report()).toBeUndefined();
    const r = await p.accept();
    expect(r.code, r.out).toBe(4);
    expect(r.out, 'the passport has no number').not.toContain('под этим номером');
    p.passport('node --version');
    expect((await p.accept()).out).not.toContain('под этим номером');
    p.passport('');
    // The person takes it out: then there is nothing to check.
    expect((await p.handle('checkAllow', 'passport', { line: '', pattern: '' })).st).toBe('none');
    expect((await p.accept()).code).toBe(0);
  });

  it('a command taken out after kermach roadmap accept has made the check opens nothing', async () => {
    const p = start({ t1: { status: 'готово', closed: '2020-01-02 10:00' } });
    expect((await p.accept()).code).toBe(4);
    p.passport('');
    const r = await p.accept();
    expect(r.code, r.out).toBe(4);
  });
});

it('a board without the key goes as before', { timeout: 60000 }, async () => {
  const p = start({ t1: {} }, { line: '' });
  await p.open();
  p.put('готово');
  await p.still(250);
  expect(await p.report()).toBeTruthy();
  expect(await p.said()).toBeUndefined();
  const r = await p.accept();
  expect(r.code, r.out).toBe(0);
  expect(r.out).toContain(STEPS);
  expect(r.out.slice(0, r.out.indexOf('1. Признаки готовности'))).not.toMatch(/общ(?:ая|ей) проверк/i);
  expect(p.text('f1')).toBe(phaseFile('f1'));
  expect(p.runs()).toBe(0);
});

it('a board without the key: the approvals are not read once more for every phase', { timeout: 60000 }, async () => {
  // The window looks at the board by itself too: once soon after its start, and after a change of a file. On a busy machine that
  // happens in the middle of the question. So a read is counted by who has asked for it and not by when it was made.
  const question = new AsyncLocalStorage<string[]>();
  const readsFor = async (phases: number) => {
    const all = Array.from({ length: phases }, (_x, i) => i + 1);
    const p = start(
      Object.fromEntries(
        all.map((n) => [`t${n}`, { phase: `f${n}`, status: 'готово', closed: '2020-01-02 10:00' } as Card]),
      ),
      { line: '', phases: Object.fromEntries(all.map((n) => [`f${n}`, 'идёт'])) },
    );
    await p.open();
    const reads: string[] = [];
    const real = fs.readFileSync;
    const spy = vi.spyOn(fs, 'readFileSync').mockImplementation(((...a: Parameters<typeof real>) => {
      if (String(a[0]).includes('check-allow')) question.getStore()?.push(String(new Error('read by').stack));
      return real(...a);
    }) as typeof real);
    try {
      await question.run(reads, () => p.handle('board'));
      return [...reads];
    } finally {
      spy.mockRestore();
    }
  };
  const few = await readsFor(5);
  const many = await readsFor(40);
  expect(few.length).toBeGreaterThan(0);
  expect(few.length).toBeLessThan(5);
  expect(many.length, [...new Set(many)].join('\n')).toBe(few.length);
});

describe('the window', () => {
  // The window part needs a page, so what it does with the check is taken out of it.
  const src = fs.readFileSync(path.join(ROOT, 'plugins', 'roadmap', 'window.js'), 'utf8');
  const cut = (what: RegExp) => {
    const found = what.exec(src);
    expect(found, String(what)).not.toBeNull();
    return found![1]!;
  };
  const page = () => {
    const w: any = { I18n };
    vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'plugins', 'roadmap', 'check-form.js'), 'utf8'), { window: w });
    return w;
  };

  it('the passport shows its command and passes the consent on', async () => {
    const w = page();
    const calls: any[][] = [];
    const heard: Record<string, (ev: any) => void> = {};
    const box = { hidden: true, innerHTML: '', querySelector: () => null };
    const names = {
      w,
      esc: String,
      stopped: false,
      cur: null,
      ps: { notes: {} },
      open: false,
      last: null,
      paintPhase: () => {},
      style: { textContent: '' },
      setTimeout: (go: () => void) => go(),
      api: async (...a: any[]) => {
        calls.push(a);
        return { st: a[0] === 'checkForget' ? 'new' : 'ok', line: LINE, folder: '/shop', pattern: LINE };
      },
      cardEl: { querySelector: () => null },
      passEl: {
        querySelector: (what: string) => (what === '.chk' ? box : null),
        addEventListener: (type: string, go: (ev: any) => void) => (heard[type] = go),
      },
    };
    expect(cut(/\n( {2}const passHtml = [\s\S]*?)\n {2}const paintPassport = /)).toMatch(/class="[^"]*\bchk\b/);
    const wiring = cut(/\n( {2}let ckf = null;\n[\s\S]*?)\n {2}const draw = /);
    const click = cut(/\n( {2}passEl\.addEventListener\('click', [\s\S]*?\n {2}\}\);)\n/);
    vm.runInNewContext(`${wiring}\n${click}`, names);
    await expect.poll(() => box.hidden).toBe(false);
    expect(box.innerHTML).toContain(LINE);
    expect(box.innerHTML).toContain('Команда общей проверки проекта');
    const button = { dataset: { act: /data-act="(chk\w+)"/.exec(box.innerHTML)![1] } };
    heard.click!({ target: { closest: (what: string) => (what === '[data-act^="chk"]' ? button : null) } });
    expect(calls.at(-1)).toEqual(['checkForget', 'passport']);
  });

  it.each(['openPassport', 'refreshPassport'])('asks for the command again: %s', (name) => {
    expect(src.split(`\n  const ${name} = (`)[1]!.split('\n  };\n')[0]).toContain('ckp.refresh()');
  });

  /** How the window shows a phase, all cards of which are done: its state and the box of acceptance. */
  const shows = (check: any, f: any = { id: 'f1', status: 'идёт', criteria: [] }, acc?: any) => {
    const names = {
      esc: String,
      T,
      fz: acc ? { acc } : null,
      last: { phaseChecks: check ? { f1: check } : {} },
      ckAll: page().kermachCheckForm.phase({ esc: String }),
    };
    const code = [
      cut(/\n( {2}const phDone = [\s\S]*?\n {2}const phStatus = .*;\n)/),
      cut(/\n( {2}const allCheck = .*;\n)/),
      cut(/\n( {2}const accText = [\s\S]*?\n {2}\};\n)/),
      `const acceptBox = ${cut(/\n {2}const acceptBox = (\([\s\S]*?\n {2}\});\n/)};`,
      '(f) => ({ done: phDone(f), status: phStatus(f), box: acceptBox(f, [{}], [{}]) })',
    ].join('\n');
    return vm.runInNewContext(code, names)(f) as { done: boolean; status: string; box: string };
  };
  const acceptBox = (check: any) => shows(check).box;
  const acts = (html: string) => [...html.matchAll(/data-zact="(\w+)"/g)].map((x) => x[1]);

  it('a phase whose check is red has no acceptance button, but the reason and two ways on', () => {
    const html = acceptBox({ st: 'failed', line: LINE, code: 1, out: 'total 1180', at: '2020-01-01 09:00' });
    expect(acts(html)).toEqual(['check', 'without']);
    expect(html).toContain('код 1');
    expect(html).toContain('total 1180');
    expect(html).not.toContain('фазу можно принять');
  });

  it.each(['failed', 'timeout', 'start', 'ask', 'due', 'busy', 'blind', 'run'])(
    'all signs are checked, but the check is "%s": the phase is not done',
    (st) => {
      const ticked = { id: 'f1', status: 'идёт', ready: true, criteria: [{ text: 'one', done: true }] };
      const check = { st, line: LINE, code: 1, out: 'total 1180', ids: ['t2'] };
      const now = shows(check, ticked);
      expect([now.done, now.status]).toEqual([false, 'идёт']);
      expect(acts(now.box)).toContain('without');
      if (st === 'failed') expect(now.box).toContain('код 1');
      for (const c of [null, { st: 'passed', line: LINE }])
        expect(shows(c, ticked)).toMatchObject({ done: true, status: 'готова' });
    },
  );

  it('the reasons the check did not start have words of their own', () => {
    const box = (why: string) => acceptBox({ st: 'start', why, line: LINE, code: -1, out: '' });
    expect(box('helper')).toContain('PowerShell');
    expect(box('program')).toContain('нет программы');
    expect(box('lost')).toContain('не запустилась или оборвалась');
    const { whyOf } = require('../../plugins/roadmap/check-phase.js');
    for (const lang of ['', 'uk', 'en', 'de'])
      expect(whyOf({ st: 'start', why: 'helper', line: LINE }, lang)).toContain('PowerShell');
  });

  it('all signs are checked and the person accepts without the check: the phase is done, the text for the main session stays', () => {
    const ticked = { id: 'f1', status: 'идёт', ready: true, criteria: [{ text: 'one', done: true }] };
    const check = { st: 'failed', line: LINE, code: 1, out: '', skipped: true };
    expect(shows(check, ticked)).toEqual({ done: true, status: 'готова', box: '' });
    const now = shows(check, ticked, { busy: false, text: 'the steps', err: '' });
    expect(now.box).toContain('the steps');
    expect(now.box).not.toContain('рано');
  });

  it('the current phase is not left while its check is red', () => {
    const { build } = require('../../plugins/roadmap/view.js');
    const phase = (id: string, ready: boolean) => ({
      id,
      status: 'идёт',
      ready,
      criteria: [{ text: 'one', done: ready }],
      cards: [],
    });
    const now = (phaseChecks?: any) =>
      build({ cards: [], phases: [phase('f1', true), phase('f2', false)], phaseChecks }, { depDone: () => true })
        .current;
    expect(now({ f1: { st: 'failed' } })).toBe('f1');
    const free = [{ f1: { st: 'passed' } }, { f1: { st: 'failed', skipped: true } }, {}, undefined];
    expect(free.map(now)).toEqual(['f2', 'f2', 'f2', 'f2']);
  });

  it('German calls the passport as the window does', () => {
    const de = JSON.parse(fs.readFileSync(path.join(ROOT, 'plugins', 'translate', 'de.json'), 'utf8'));
    const name = de['roadmap.passport'];
    expect(de['roadmap.chk.all.ask']).toContain(name);
    expect(de['roadmap.chk.all.open']).toBe(de['roadmap.promptPass']);
    const { say, whyOf } = require('../../plugins/roadmap/check-phase.js');
    const gone = whyOf({ st: 'ask', v: { st: 'changed', line: '', was: LINE, pattern: '' } }, 'de');
    for (const text of [say('approve', 'de'), say('humanAsk', 'de'), gone]) expect(text).toContain(name);
  });

  it.each([
    [{ st: 'ask', line: LINE, was: '' }, ['passport', 'without']],
    [{ st: 'busy', line: LINE, ids: ['t2'] }, ['without']],
    [{ st: 'blind', line: LINE }, ['without']],
    [{ st: 'ask', line: LINE, was: '', bad: true }, ['passport', 'without']],
    [{ st: 'run', line: LINE }, ['without']],
    [{ st: 'passed', line: LINE }, ['accept']],
    [null, ['accept']],
  ])('the buttons of the phase: %j', (check, buttons) => {
    expect(acts(acceptBox(check))).toEqual(buttons);
  });

  it('has words of its own for every state, in every language', () => {
    const states = [
      ...['run', 'turn', 'load', 'timeout', 'ask', 'due', 'blind', 'passed'].map((st) => ({ st })),
      { st: 'busy', ids: ['t2'] },
      { st: 'failed', code: 1 },
      ...['program', 'helper', 'lost'].map((why) => ({ st: 'start', why })),
      { st: 'ask', bad: true },
    ];
    const { box } = page().kermachCheckForm.phase({ esc: String });
    const words = states.map((s) => /<div class="says">([^<]*)</.exec(box({ line: LINE, ...s }, ''))![1]!);
    expect(new Set(words).size, words.join('\n')).toBe(states.length);
    expect(words.at(-1)).toContain('ерепишите');
    for (const lang of ['uk', 'en', 'de']) {
      const dict = JSON.parse(fs.readFileSync(path.join(ROOT, 'plugins', 'translate', `${lang}.json`), 'utf8'));
      for (const key of ['blind', 'bad']) expect(dict[`roadmap.chk.all.${key}`], `${lang} ${key}`).toBeTruthy();
    }
    // The same for the main session, the person and the command line.
    const { refusal, message } = require('../../plugins/roadmap/check-phase.js');
    const bad = { st: 'ask', v: { st: 'bad', line: 'a && b', pattern: '', why: 'sign', what: '&' } };
    const o = { busy: [], judged: [], same: false, blind: false, agent: false };
    const changed = { st: 'ask', v: { ...bad.v, st: 'changed', was: LINE } };
    for (const lang of ['', 'uk', 'en', 'de'])
      for (const w of [bad, changed]) {
        const m = message(w, ['f1'], lang);
        for (const text of [refusal(w, 'f1', lang, o), m.text, m.human])
          expect(text, `${lang} ${w.v.st}`).toContain('check_all');
      }
  });

  it('the board says it under the name of the phase, and a passed check says nothing', () => {
    const { row } = page().kermachCheckForm.phase({ esc: String });
    expect(row({ st: 'busy', line: LINE, ids: ['t2', 't5'] })).toContain('t2, t5');
    expect(row({ st: 'failed', line: LINE, code: 1 })).toContain('код 1');
    expect(row({ st: 'passed', line: LINE })).toBe('');
  });
});
