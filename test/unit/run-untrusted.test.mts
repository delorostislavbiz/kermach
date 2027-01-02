// What the program does with the check command of a card, with the checker agent and with a job on credits in a folder the person
// has not trusted: nothing is started, no card, phase or job is written, and the work goes on by itself after "I trust it".
// The real main part of the roadmap and of the credits, the built CLI, real git; the agents are scripts of the test.
// The modules are the built ones (dist/): the build is made before the tests (`pnpm run build`).
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { execFileSync, spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import channel from 'node:diagnostics_channel';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import * as fast from './roadmap-check-fast.mts';
import { picture, rowsOf } from './roadmap-window.mts';

const require = createRequire(import.meta.url);
const CLI = path.join(import.meta.dirname, '..', '..', 'dist', 'bin', 'kermach.cjs');
const guard = require('../guard.cjs');
const { rest, until } = fast;

const work = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-run-untrusted-')));
fs.writeFileSync(
  path.join(work, 'gitconfig'),
  '[user]\n\tname = t\n\temail = t@t\n[core]\n\tautocrlf = false\n[init]\n\tdefaultBranch = main\n\ttemplateDir =\n',
);
/** Each script waits while the file `hold` is there. */
const HOLD = path.join(work, 'hold');
const WAIT = `while (require('fs').existsSync(${JSON.stringify(HOLD)})) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);`;
/** The agent commits its work itself while this file is there. */
const COMMITS = path.join(work, 'commits');
const CHECKED = path.join(work, 'checked.txt');
const ASKED = path.join(work, 'asked.txt');
/** What the checker answers; an answer that is no JSON is asked for once more. */
const ANSWER = path.join(work, 'answer.txt');
fs.writeFileSync(
  path.join(work, 'checker.js'),
  `require('fs').appendFileSync(${JSON.stringify(CHECKED)}, process.cwd() + '\\n');
process.stdin.resume();
process.stdin.on('end', () => { ${WAIT}
  process.stdout.write(JSON.stringify({ type: 'result', result: require('fs').readFileSync(${JSON.stringify(ANSWER)}, 'utf8'), session_id: 'x' })); });
`,
);
fs.writeFileSync(
  path.join(work, 'claude.js'),
  `require('fs').appendFileSync(${JSON.stringify(ASKED)}, process.cwd() + '\\n');
require('fs').writeFileSync('made.txt', 'the work of the agent');
process.stdin.once('data', () => { ${WAIT}
  require('fs').writeFileSync('b.txt', String(Date.now()));
  if (require('fs').existsSync(${JSON.stringify(COMMITS)}))
    for (const a of [['add', '-A'], ['commit', '-qm', 'by the agent']]) require('child_process').execFileSync('git', a, { windowsHide: true });
  console.log(JSON.stringify({ type: 'result', subtype: 'success', result: 'ok', total_cost_usd: 0.5, num_turns: 1 })); });
process.stdin.on('end', () => process.exit(0));
`,
);
/** The server that answers the jobs of the kind "request". */
const server = http.createServer((_q, a) => {
  a.setHeader('content-type', 'application/json');
  a.end(JSON.stringify({ model: 'claude-haiku-5-5', content: [{ type: 'text', text: 'answer' }], usage: {} }));
});
await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
const SERVER = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
const DATA = process.env.KERMACH_DATA!;
const QUEUE = `kermach-check-${process.pid}-untrusted`;
Object.assign(process.env, {
  ...fast.CLOCKS,
  GIT_CONFIG_GLOBAL: path.join(work, 'gitconfig'),
  GIT_CONFIG_NOSYSTEM: '1',
  KERMACH_CHECK_QUEUE: QUEUE,
  KERMACH_GRADER: path.join(work, 'checker.js'),
  KERMACH_CREDITS_CLAUDE: path.join(work, 'claude.js'),
});

/** The programs started in this process. */
const born: ChildProcess[] = [];
/** Called with every program that is started, as soon as its name is known. */
let atStart: ((c: ChildProcess) => void) | null = null;
const seen = (m: unknown) => {
  const c = (m as { process: ChildProcess }).process;
  born.push(c);
  queueMicrotask(() => atStart?.(c));
};
channel.subscribe('child_process', seen);
/** Without the commands the test starts itself. */
const started = () =>
  born.map((c) => (c.spawnargs ?? []).join(' ')).filter((line) => !line.includes(path.basename(CLI)));

const trust = require('../../dist/main/folder-trust.js') as typeof import('../../main/folder-trust.ts');
const runTrust = require('../../dist/main/run-trust.js') as typeof import('../../main/run-trust.ts');
const dirAlive = require('../../dist/main/dir-alive.js') as typeof import('../../main/dir-alive.ts');
const tabTrust =
  require('../../dist/main/terminals/tab-trust.js') as typeof import('../../main/terminals/tab-trust.ts');
const board = require('../../plugins/roadmap/board.js');
const allow = require('../../plugins/roadmap/check-allow.js');
const checkRun = require('../../plugins/roadmap/check-run.js');
const rule = require('../../plugins/roadmap/check-close.js');
const grader = require('../../plugins/roadmap/grader.js');
const projectKey = require('../../plugins/roadmap/project-key.js');
const credits = require('../../plugins/credits/main.js');
const origin = require('../../plugins/credits/origin.js');

const lines = (file: string) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim().split('\n') : []);
const hold = (on: boolean) => (on ? fs.writeFileSync(HOLD, '') : fs.rmSync(HOLD, { force: true }));
const THROWN = expect.objectContaining({
  code: 'UNTRUSTED',
  message: expect.stringMatching(/не доверяют|not trusted/),
});
/** What a command says then: one line, with the reason. */
const ONE_LINE = expect.stringMatching(/^kermach: [^\n]*не доверяют[^\n]*\n$/);
const thrown = (f: Promise<unknown>) =>
  f.then(
    (r) => ({ answered: r }),
    (e: unknown) => e,
  );
/** The answer about this folder can no longer be read. */
const damage = (dir: string) =>
  fs.writeFileSync(path.join(DATA, 'folder-trust', `${projectKey.hashOf(projectKey.asWritten(dir))}.json`), '{');

let slowAgain = () => {};
beforeAll(() => {
  const data = path.join(work, 'settings');
  fs.mkdirSync(data);
  fs.writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ lang: 'en' }));
  require('../../dist/main/settings.js').load(data);
  slowAgain = fast.quicken();
});
const stops: (() => void)[] = [];
afterEach(async () => {
  hold(false);
  atStart = null;
  for (const f of stops.splice(0)) f();
  await rest(200);
  for (const f of [CHECKED, ASKED, COMMITS]) fs.rmSync(f, { force: true });
  Object.assign((globalThis as any).__kermachGraderHealth ?? {}, { limit: null, last: null, broken: null });
});
afterAll(async () => {
  await rest(500);
  channel.unsubscribe('child_process', seen);
  server.close();
  slowAgain();
  fs.rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const LINE = 'node check.cjs';
/** Writes down its run outside of the project. */
const CHECK = `require('fs').appendFileSync('../runs.txt', process.cwd() + '\\n'); ${WAIT}`;
const cardFile = (line: string) =>
  `---\nid: t1\nphase: f1\nstatus: в работе\nkind: сделать\nagent: claude\nmodel: sonnet\ndepends: []\nhuman: без человека\ncreated: 2020-01-01 09:00\n${line ? `check_run: ${line}\n` : ''}---\n# Card t1\nЧто сделать: one line.\nЗачем: a check.\nФайлы: \`t1.txt\`.\nКак проверить: by eye.\nОсобые указания: —\nЧто сделано: —\nДоказательство: —\n`;

let made = 0;
/** A project with the card t1, its data folder and a window that is not open yet. line: the command of the card; all: that of the project. */
function start(o: { line?: string; all?: string; checker?: boolean; git?: boolean } = {}) {
  const dir = path.join(work, `p${++made}`);
  const project = path.join(dir, 'shop');
  const root = path.join(project, '.kermach', 'roadmap');
  const top = path.join(dir, 'data');
  const data = path.join(top, 'plugins-data', 'roadmap');
  for (const d of [root, data]) fs.mkdirSync(d, { recursive: true });
  const file = (id: string) => path.join(root, `${id}.md`);
  fs.writeFileSync(path.join(project, 'check.cjs'), CHECK);
  fs.writeFileSync(path.join(top, 'api-key.json'), JSON.stringify({ v: 1, mode: 'cmd', cmd: 'echo none' }));
  fs.writeFileSync(
    file('passport'),
    `---\n${o.checker ? '' : 'card_check: нет\n'}${o.all ? `check_all: ${o.all}\n` : ''}---\n# Passport\n\n## Что это\nA shop.\n`,
  );
  fs.writeFileSync(file('f1'), '---\nid: f1\nstatus: идёт\n---\n# Phase\nЦель: x.\nПризнаки готовности:\n- [ ] one\n');
  fs.writeFileSync(file('t1'), cardFile(o.line ?? ''));
  if (o.git)
    for (const a of [
      ['init', '-q'],
      ['add', '-A'],
      ['commit', '-qm', 'start'],
    ])
      execFileSync('git', a, { cwd: project, windowsHide: true });
  allow.approve(data, project, { id: 't0', check_run: LINE }, { line: LINE, pattern: LINE, at: '2020-01-01 09:00' });
  let bag: any = { stall: { pollSec: 0.04, firstSec: 0.04, gatherSec: 0.04 } };
  const tabs: any[] = [];
  const [log, notes, typed]: string[][] = [[], [], []];
  let api: any = null;
  /** Called when a tab is asked for, before the folder is looked at; an answer of its own is that of the tab. */
  let atTab: () => any = () => null;
  const make = () =>
    require('../../plugins/roadmap/main.js')({
      id: 'roadmap',
      project: { id: 'p1', name: 'shop', path: project },
      dataDir: data,
      log: (m: string) => log!.push(m),
      settings: { get: () => structuredClone(bag), set: (v: any) => (bag = structuredClone(v)) },
      send: () => true,
      readTab: async () => ({ text: '' }),
      writeTab: async (_sid: string, text: string) => {
        typed!.push(text);
        return { ok: true };
      },
      terminals: async () => ({ tabs: structuredClone(tabs), waiting: [] }),
      onState: () => () => {},
      openTab: async (t: any) => {
        // As service.ts does before anything is started.
        const no = atTab() || (await tabTrust.notTrusted(project));
        if (no) return no;
        const sid = `s${tabs.length + 1}`;
        const tab = { sid, kind: t.kind, state: 'working', alive: true, pid: 4, ownTitle: t.title };
        tabs.push(tab);
        return { session: structuredClone(tab) };
      },
      showTab: async () => ({ ok: true }),
      notify: (n: any) => notes!.push(String(n.text)),
    });
  stops.push(() => api?.stop('test'));
  const p = {
    dir,
    project,
    data,
    top,
    log: log!,
    notes: notes!,
    typed: typed!,
    tabs,
    atTab: (fn: () => any) => void (atTab = fn),
    runs: () => lines(path.join(dir, 'runs.txt')),
    text: (id = 't1') => fs.readFileSync(file(id), 'utf8'),
    /** The answer of the person, for this process and for the commands started with the data folder of the project. */
    say: (answer: 'yes' | 'no') => {
      for (const d of [DATA, top]) trust.sayTrust(d, trust.lookAt(project), answer);
    },
    /** The lines of the journal about the folder. */
    told: () => log!.filter((l) => /не доверяют|not trusted/.test(l)),
    handle: (...a: any[]): Promise<any> => api.handle(...a),
    open: async () => {
      const w = await fast.opened<any>(make);
      api = w.api;
      await w.ready;
      await p.still();
    },
    /** The window is closed. */
    close: () => api.stop('test'),
    launch: async () => {
      expect((await api.handle('run', 't1', {})).error).toBeUndefined();
      await until(() => /^status: в работе$/m.test(p.text()));
      await p.still();
    },
    /** "Done", written on this computer or, as after a pull, only in the file. */
    done: (here = true) => {
      const closed = board.stamp();
      if (here) rule.closedHere(data, project, { ...board.oneCard(project, 't1'), closed });
      fs.writeFileSync(
        file('t1'),
        p.text().replace(/^status: .*$/m, () => `status: готово\nclosed: ${closed}`),
      );
    },
    still: () =>
      fast.settled(() => [log, notes, typed, tabs, p.runs(), lines(CHECKED)].map((l) => l!.length), {
        held: fs.existsSync(HOLD),
      }),
    /** kermach … in the project; its process, for one that is to be ended, goes to born. */
    cli: (...args: string[]) => p.command(args),
    command: (args: string[], born?: (pid: number) => void, node: string[] = []) =>
      new Promise<{ code: number; out: string }>((ok) => {
        fs.writeFileSync(path.join(data, 'run-state.json'), JSON.stringify(bag));
        const env = guard.scrub(process.env);
        for (const k of Object.keys(env)) if (/^(KERMACH|TERMINALUS)_/.test(k)) delete env[k];
        delete env.ELECTRON_RUN_AS_NODE;
        const c = spawn(process.execPath, [...node, CLI, ...args], {
          cwd: project,
          windowsHide: true,
          env: guard.childOptions({
            ...env,
            KERMACH_PIPE: guard.mintPipe('test'),
            KERMACH_DATA: top,
            KERMACH_CHECK_QUEUE: QUEUE,
            KERMACH_CREDITS_CLAUDE: path.join(work, 'claude.js'),
            KERMACH_CREDITS_API: SERVER,
            KERMACH_GRADER: path.join(work, 'checker.js'),
            ...fast.helperEnv(),
            APPDATA: path.join(dir, 'appdata'),
          }),
        });
        born?.(c.pid ?? 0);
        let out = '';
        for (const s of [c.stdout, c.stderr]) s.on('data', (d) => (out += d));
        c.on('close', (code) => ok({ code: code ?? -1, out }));
      }),
  };
  p.say('yes');
  fs.writeFileSync(ANSWER, JSON.stringify({ verdict: 'выполнено', items: [], remarks: '' }));
  born.length = 0;
  return p;
}
type Plugin = ReturnType<typeof start>;

/** Nothing is started meanwhile, git neither, and the files of the board are as they were. */
const nothing = async (p: Plugin, what: () => Promise<unknown>) => {
  const state = () => ({
    card: p.text('t1'),
    phase: p.text('f1'),
    runs: p.runs(),
    checked: lines(CHECKED),
    asked: lines(ASKED),
  });
  const before = state();
  born.length = 0;
  await what();
  expect(started()).toEqual([]);
  expect(state()).toEqual(before);
};

describe('the check command in a folder that is not trusted', { timeout: 60_000 }, () => {
  const run = (p: Plugin, more: object = {}) => checkRun.run({ cmd: LINE, cwd: p.project, ...more });
  const REFUSED = { st: 'notStarted', why: 'refused', untrusted: THROWN };

  it('neither the command nor its helper is started, and the consent is not asked for', async () => {
    const p = start();
    p.say('no');
    let asked = 0;
    await nothing(p, async () => expect(await run(p, { may: () => (asked++, '') })).toMatchObject(REFUSED));
    expect(asked).toBe(0);
  });

  it.each([
    ['taken back', (p: Plugin) => p.say('no'), /не доверяют|not trusted/],
    ['damaged', (p: Plugin) => damage(p.project), /не читается|cannot be read/],
  ])('the answer is %s while the check waits for its turn', async (_how, lose, words) => {
    const other = start();
    hold(true);
    const first = run(other);
    await until(() => other.runs().length === 1);
    const p = start();
    let waits = false;
    const mine = run(p, { onWait: () => (waits = true) });
    await until(() => waits);
    lose(p);
    hold(false);
    expect((await first).st).toBe('passed');
    const refused = await mine;
    expect(refused).toMatchObject({ st: 'notStarted', why: 'refused', untrusted: { code: 'UNTRUSTED' } });
    expect(refused.untrusted?.message).toMatch(words);
    expect(p.runs()).toEqual([]);
  });

  it.runIf(process.platform === 'win32')('the answer is taken back while the helper starts', async () => {
    const p = start();
    atStart = (c) => {
      if (/helper-|powershell/i.test(c.spawnfile ?? '')) p.say('no');
    };
    expect(await run(p)).toMatchObject(REFUSED);
    expect(p.runs()).toEqual([]);
  });

  it('of a card: the card waits, the journal says it once, and the command goes after the answer', async () => {
    const p = start({ line: LINE });
    await p.open();
    p.say('no');
    p.done();
    await nothing(p, async () => {
      await p.handle('board');
      await until(() => p.told().length);
      await rest(500);
      expect(p.told()).toHaveLength(1);
      expect(await p.handle('checkState', 't1')).toMatchObject({ going: 'trust' });
      expect([p.notes, p.typed]).toEqual([[], []]);
    });
    p.say('yes');
    await until(() => /^check_result: /m.test(p.text()));
    expect(p.runs()).toHaveLength(1);
    expect(p.text()).toMatch(/^status: готово$/m);
    await until(async () => !(await p.handle('checkState', 't1')).going);
  });

  it('of a card that was finished elsewhere: after the answer about the folder it still waits for the press', async () => {
    const p = start({ line: LINE });
    await p.open();
    p.say('no');
    p.done(false);
    const waits = async () =>
      expect(await p.handle('checkState', 't1')).toMatchObject({ press: [expect.stringContaining('t1|')] });
    await nothing(p, async () => {
      await p.handle('board');
      await rest(300);
      await waits();
      p.say('yes');
      await rest(500);
      await waits();
    });
  });

  it('kermach roadmap close', async () => {
    const p = start({ line: LINE });
    const proofs = path.join(p.project, '.kermach', 'proofs', 't1');
    fs.mkdirSync(proofs, { recursive: true });
    fs.writeFileSync(path.join(proofs, 'out.txt'), 'seen\n');
    fs.writeFileSync(path.join(proofs, board.CHECKLIST), '- one line — .kermach/proofs/t1/out.txt\n');
    const proof = ['--done', 'it is there', '--proof', '.kermach/proofs/t1/out.txt', '--tested', 'настоящая'];
    const close = () => p.cli('roadmap', 'close', 't1', ...proof);
    p.say('no');
    await nothing(p, async () => {
      expect(await close()).toEqual({ code: 5, out: ONE_LINE });
      expect(rule.read(p.data, p.project, true).cards.t1?.stop).toBeUndefined();
    });
    p.say('yes');
    expect((await close()).code).toBe(0);
    expect(p.runs()).toHaveLength(1);
  });

  it('of the whole project: the phase waits, the journal says it once, and the command goes after the answer', async () => {
    const p = start({ all: LINE });
    await p.open();
    p.say('no');
    p.done();
    const check = async () => (await p.handle('board')).phaseChecks?.f1?.st;
    await nothing(p, async () => {
      await check();
      await until(() => p.told().length);
      await rest(500);
      expect(p.told()).toHaveLength(1);
      expect(await check()).toBe('trust');
      expect(p.notes).toEqual([]);
    });
    p.say('yes');
    await until(async () => (await check()) === 'passed');
    expect(p.runs()).toHaveLength(1);
  });

  it('kermach roadmap accept', async () => {
    const p = start({ all: LINE });
    p.done();
    p.say('no');
    await nothing(p, async () => {
      expect(await p.cli('roadmap', 'accept', 'f1')).toEqual({ code: 5, out: ONE_LINE });
    });
    p.say('yes');
    await p.cli('roadmap', 'accept', 'f1');
    expect(p.runs()).toHaveLength(1);
  });
});

/** The phase f1 is over, and f2 with its review card stands in the queue: its wave asks the checker first. */
const twoPhases = () => {
  const p = start({ checker: true });
  const cards = path.join(p.project, '.kermach', 'roadmap');
  const was = p.text('f1');
  fs.writeFileSync(path.join(cards, 'f1.md'), was.replace('идёт', 'готова'));
  fs.writeFileSync(path.join(cards, 'f2.md'), was.replace('id: f1', 'id: f2'));
  const next = cardFile('').replace('phase: f1', 'phase: f2').replace('в работе', 'в очереди');
  fs.writeFileSync(path.join(cards, 't2.md'), next.replace('id: t1', 'id: t2'));
  const review = next.replace('id: t1', 'id: t3').replace('kind: сделать', 'kind: ревью');
  fs.writeFileSync(
    path.join(cards, 't3.md'),
    review.replace('depends: []', 'depends: [t2]').replace('by eye.', 'one.'),
  );
  return p;
};

describe('the checker agent in a folder that is not trusted', { timeout: 60_000 }, () => {
  it('is not started', async () => {
    const p = start();
    p.say('no');
    await nothing(p, async () => expect(await grader.grade(p.project, 'x')).toMatchObject({ trust: THROWN }));
  });

  it('is not started a second time when the answer was taken back after the first', async () => {
    const p = start();
    fs.writeFileSync(ANSWER, 'no JSON');
    hold(true);
    const g = grader.grade(p.project, 'x');
    await until(() => lines(CHECKED).length === 1);
    p.say('no');
    hold(false);
    expect(await g).toMatchObject({ trust: THROWN });
    expect(lines(CHECKED)).toHaveLength(1);
  });

  it('is not left at work when its check is called off at once', async () => {
    const p = start();
    const g = grader.shared('k', p.project, 'x');
    expect(grader.cancel('k')).toBe(true);
    await g;
    expect(lines(CHECKED)).toEqual([]);
  });

  it('of a card: the card stays done, the journal says it once, and the checker comes after the answer', async () => {
    const p = start({ checker: true });
    await p.open();
    await p.launch();
    p.say('no');
    p.done();
    await nothing(p, async () => {
      await until(() => p.told().length);
      await rest(500);
      expect(p.told()).toHaveLength(1);
      expect((await p.handle('board')).grades).toMatchObject([{ card: 't1', st: 'trust', round: 1 }]);
      expect(p.notes).toEqual([]);
    });
    p.say('yes');
    await until(() => /^checked: /m.test(p.text()));
    expect(lines(CHECKED)).toHaveLength(1);
    expect(p.text()).toMatch(/^status: готово$/m);
  });

  it('of a phase before its wave: the round waits, the journal says it once, and the checker comes after the answer', async () => {
    const p = twoPhases();
    p.done();
    await p.open();
    p.say('no');
    await nothing(p, async () => {
      expect((await p.handle('wave', 'f2', 'all', [])).error).toMatch(/не доверяют/);
      await until(() => p.told().length);
      await rest(500);
      expect(p.told()).toHaveLength(1);
      expect((await p.handle('board')).reviews).toMatchObject([{ trust: true }]);
    });
    p.say('yes');
    await until(() => lines(CHECKED).length);
    expect(lines(CHECKED)).toHaveLength(1);
    await until(async () => !(await p.handle('board')).reviews.length);
  });

  it('kermach roadmap grade writes nothing into the card', async () => {
    const p = start({ checker: true });
    p.done();
    p.say('no');
    await nothing(p, async () => expect(await p.cli('roadmap', 'grade', 't1')).toEqual({ code: 5, out: ONE_LINE }));
  });
});

describe('a file of the window that has another name elsewhere keeps what is in it there', { timeout: 60_000 }, () => {
  /** The file .kermach/<at> of the project is the same file as one beside the project. */
  const twin = (p: Plugin, at: string) => {
    const [mine, file] = [path.join(p.dir, 'mine.txt'), path.join(p.project, '.kermach', at)];
    fs.writeFileSync(mine, 'mine');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.linkSync(mine, file);
    return { mine: () => fs.readFileSync(mine, 'utf8'), file: () => fs.readFileSync(file, 'utf8') };
  };

  it('the report of the checker of a card', async () => {
    const p = start({ checker: true });
    const it = twin(p, 'grades/t1-1.md');
    await p.open();
    await p.launch();
    p.done();
    await until(() => /^checked: /m.test(p.text()));
    expect(it.mine()).toBe('mine');
    expect(it.file()).toContain('t1');
  });

  it('what the command of a card has said', async () => {
    const p = start({ line: LINE });
    fs.writeFileSync(path.join(p.project, 'check.cjs'), `console.log('said'); process.exitCode = 1;`);
    const it = twin(p, 'grades/t1-check.txt');
    await p.open();
    p.done();
    await until(() => /^check_result: /m.test(p.text()));
    await until(() => it.file() !== 'mine');
    expect(it.mine()).toBe('mine');
    expect(it.file()).toContain('said');
  });

  it('the list of the waves, by the name of its new file too', async () => {
    const p = start();
    const cards = path.join(p.project, '.kermach', 'roadmap');
    const card = cardFile('').replace('в работе', 'в очереди');
    fs.writeFileSync(path.join(cards, 't1.md'), card);
    const review = card.replace('id: t1', 'id: t2').replace('kind: сделать', 'kind: ревью');
    fs.writeFileSync(
      path.join(cards, 't2.md'),
      review.replace('depends: []', 'depends: [t1]').replace('by eye.', 'one.'),
    );
    const it = twin(p, `waves/waves.json.${process.pid}.tmp`);
    await p.open();
    expect((await p.handle('wave', 'f1', 'all', [])).error).toBeUndefined();
    const list = path.join(p.project, '.kermach', 'waves', 'waves.json');
    await until(() => fs.existsSync(list));
    expect(it.mine()).toBe('mine');
    expect(JSON.parse(fs.readFileSync(list, 'utf8')).waves).toHaveLength(1);
  });
});

/** The project lies on a server; the call makes it silent or lets it answer again. answer: that of the person about the folder itself. */
const onServer = (p: Plugin, answer: 'yes' | 'no' = 'yes') => {
  let silent = false;
  const { ok, isNet } = dirAlive;
  const here = (dir: string) => path.resolve(dir) === p.project;
  vi.spyOn(dirAlive, 'isNet').mockImplementation((dir) => here(dir) || isNet(dir));
  vi.spyOn(dirAlive, 'ok').mockImplementation((dir) => !(silent && here(dir)) && ok(dir));
  p.say(answer);
  return (on: boolean) => void (silent = on);
};

describe('the server of the project falls silent', { timeout: 60_000 }, () => {
  afterEach(() => void vi.restoreAllMocks());
  /** As onServer, and the files of the board are out of reach too. */
  const server = (p: Plugin) => {
    const silent = onServer(p);
    const dir = path.join(p.project, '.kermach', 'roadmap');
    return (on: boolean) => {
      if (on) silent(true);
      fs.renameSync(...((on ? [dir, `${p.dir}/away`] : [`${p.dir}/away`, dir]) as [string, string]));
      if (!on) silent(false);
    };
  };
  /** The panel is opened while the server is silent: the board is read, and there is nothing on it. */
  const quiet = async (p: Plugin, silent: (on: boolean) => void) => {
    silent(true);
    expect((await p.handle('board')).cards).toEqual([]);
    await rest(300);
  };

  it('a check that goes is not broken off, and its answer counts', async () => {
    const p = start({ line: LINE });
    await p.open();
    const silent = server(p);
    hold(true);
    p.done();
    await p.handle('board');
    await until(() => p.runs().length === 1);
    await quiet(p, silent);
    silent(false);
    hold(false);
    await until(() => /^check_result: /m.test(p.text()));
    expect(p.runs()).toHaveLength(1);
    expect(p.text()).toMatch(/^status: готово$/m);
  });

  it('a check that ends meanwhile is made up for when the server answers again', async () => {
    const p = start({ line: LINE });
    await p.open();
    const silent = server(p);
    hold(true);
    p.done();
    await p.handle('board');
    await until(() => p.runs().length === 1);
    await quiet(p, silent);
    hold(false);
    await rest(500);
    silent(false);
    expect(p.text()).not.toMatch(/^check_result: /m);
    await until(() => /^check_result: /m.test(p.text()));
    expect(p.text()).toMatch(/^status: готово$/m);
  });

  it('the check of the whole project is not broken off, and the press of the person holds', async () => {
    const p = start({ all: LINE });
    await p.open();
    const silent = server(p);
    const check = async () => (await p.handle('board')).phaseChecks?.f1?.st;
    hold(true);
    p.done();
    await check();
    await until(() => p.runs().length === 1);
    await quiet(p, silent);
    silent(false);
    hold(false);
    await until(async () => (await check()) === 'passed');
    expect(p.runs()).toHaveLength(1);
  });

  it('a card that close has given to the person is still told of', async () => {
    const p = start({ line: LINE });
    await p.open();
    const silent = onServer(p);
    silent(true);
    rule.patch(p.data, p.project, 't1', (r: object) => ({
      ...r,
      stop: { at: 1, by: 'red', text: 'three red checks' },
    }));
    await quiet(p, silent);
    expect(rule.read(p.data, p.project, true).cards.t1).toHaveProperty('stop');
  });

  it('the round of the checker of a phase waits for it', async () => {
    const p = twoPhases();
    p.done();
    await p.open();
    p.say('no');
    expect((await p.handle('wave', 'f2', 'all', [])).error).toMatch(/не доверяют/);
    await until(() => p.told().length);
    const silent = onServer(p);
    silent(true);
    await rest(500);
    expect(lines(CHECKED)).toEqual([]);
    silent(false);
    await until(() => lines(CHECKED).length === 1);
  });
});

describe('a wave in a folder that is not trusted', { timeout: 60_000 }, () => {
  afterEach(() => void vi.restoreAllMocks());
  /** t1 and t2 stand in the queue, neither waits for the other. */
  const queued = () => {
    const p = start();
    const cards = path.join(p.project, '.kermach', 'roadmap');
    const card = cardFile('').replace('в работе', 'в очереди');
    fs.writeFileSync(path.join(cards, 't1.md'), card);
    fs.writeFileSync(path.join(cards, 't2.md'), card.replaceAll('t1', 't2'));
    return p;
  };
  const go = async (p: Plugin) => {
    let w = await p.handle('wave', 'f1', 'all', []);
    if (w.error) w = await p.handle('waveForce', 'f1');
    expect(w.error).toBeUndefined();
  };
  const waveOf = async (p: Plugin) => (await p.handle('board')).waves[0];
  const states = async (p: Plugin) => (await waveOf(p)).items.map((it: any) => `${it.id} ${it.st}`);
  const queue = (p: Plugin) => ['t1', 't2'].map((id) => /^status: (.*)$/m.exec(p.text(id))![1]);
  const WAITS = ['t1 trust', 't2 trust'];
  const IN_QUEUE = ['в очереди', 'в очереди'];
  /** The words of the window: the line of the wave and the rows of the two cards. */
  const shown = async (p: Plugin) => {
    const html = await picture(await p.handle('board'));
    const { t1, t2 } = rowsOf(html);
    return { line: /<div class="wx warn trust">([^<]*)</.exec(html)?.[1], rows: [t1, t2] };
  };
  const goesOn = async (p: Plugin) => {
    p.say('yes');
    await until(() => p.tabs.length === 2);
    await until(() => queue(p).every((st) => st === 'в работе'));
    expect(await states(p)).toEqual(['t1 run', 't2 run']);
  };

  it('its cards wait, the journal and the window say it, and they start after the answer', async () => {
    const p = queued();
    await p.open();
    p.say('no');
    await nothing(p, async () => {
      await go(p);
      await until(() => p.told().length);
      await rest(500);
      expect(p.told()).toHaveLength(1);
      expect(await states(p)).toEqual(WAITS);
      expect((await waveOf(p)).state).toBe('run');
      expect([p.tabs.length, queue(p)]).toEqual([0, IN_QUEUE]);
    });
    const row = 'ждёт ответа, доверяете ли вы папке';
    expect(await shown(p)).toEqual({
      line: 'Этой папке не доверяют: агенты и git в ней не запускаются. Нажмите «Доверять» над терминалами, и волна продолжит сама. Ждут: t1, t2',
      rows: [row, row],
    });
    // The page of the phase says the same in its rows.
    const page = await picture(await p.handle('board'), 'f1');
    expect(page.split(row)).toHaveLength(3);
    await goesOn(p);
    expect((await shown(p)).line).toBeUndefined();
  });

  it('the answer is taken back right before the tab: the card stays in the queue and waits', async () => {
    const p = queued();
    await p.open();
    p.atTab(() => p.say('no'));
    await go(p);
    await until(() => p.told().length);
    await p.still();
    expect([await states(p), p.tabs.length, queue(p)]).toEqual([WAITS, 0, IN_QUEUE]);
    p.atTab(() => null);
    await goesOn(p);
  });

  it('the answer cannot be read: the cards wait and say so', async () => {
    const p = queued();
    await p.open();
    damage(p.project);
    await go(p);
    await until(async () => String(await states(p)) === String(WAITS));
    const { line, rows } = await shown(p);
    expect(line).toMatch(/^Прежний ответ об этой папке не читается/);
    expect(rows[0]).toBe('ждёт: ответ о папке не читается');
    expect([p.tabs.length, queue(p)]).toEqual([0, IN_QUEUE]);
    await goesOn(p);
  });

  it.each([
    ['offline', /^Сервер этой папки не отвечает.*Волна ждёт: t1, t2$/, 'ждёт: сервер папки не отвечает'],
    [
      'list',
      /^Kermach не может прочитать или записать.*Волна ждёт: t1, t2$/,
      'ждёт: список доверенных папок недоступен',
    ],
  ] as const)('no answer to be had (%s): the cards wait, say why and go on by themselves', async (why, line, row) => {
    const p = queued();
    await p.open();
    const no = Object.assign(new Error('not trusted'), {
      code: 'UNTRUSTED' as const,
      trust: { st: 'broken' as const, project: p.project, top: '', why },
    });
    const real = vi.spyOn(runTrust, 'refused').mockResolvedValue(no);
    await go(p);
    await until(async () => String(await states(p)) === String(WAITS));
    const now = await shown(p);
    expect(now.line).toMatch(line);
    expect(now.rows).toEqual([row, row]);
    expect(p.tabs).toEqual([]);
    real.mockRestore();
    await goesOn(p);
  });

  it('the server falls silent while a tab opens: the card has not failed, it waits', async () => {
    const p = queued();
    await p.open();
    const trusts = { st: 'broken' as const, project: p.project, top: '', why: 'offline' as const };
    const no = Object.assign(new Error('not trusted'), { code: 'UNTRUSTED' as const, trust: trusts });
    p.atTab(() => {
      vi.spyOn(runTrust, 'refused').mockResolvedValue(no);
      return { error: 'the folder does not respond' };
    });
    await go(p);
    await until(async () => (await states(p))[0] !== 't1 slot' && (await states(p))[0] !== 't1 run');
    expect([await states(p), queue(p)]).toEqual([WAITS, IN_QUEUE]);
    p.atTab(() => null);
    vi.restoreAllMocks();
    await goesOn(p);
  });

  const SILENT =
    /Доска не прочитана: the server of this folder does not answer.*Сервер этой папки не отвечает.*Волна ждёт: t1, t2</s;

  it.each([
    ['trusted', 'yes'],
    ['refused', 'no'],
  ] as const)(
    'the server of a %s folder is silent: the cards wait, the window says why, and they go on by themselves',
    async (_name, answer) => {
      const p = queued();
      await p.open();
      p.say('no');
      await go(p);
      await until(async () => String(await states(p)) === String(WAITS));
      const silent = onServer(p, answer);
      silent(true);
      // What wakes the wave while the folder is refused: any change of a tab.
      await p.handle('sync');
      await until(async () => (await waveOf(p)).items.every((it: any) => it.why === 'offline'));
      await rest(500);
      expect([await states(p), (await waveOf(p)).state, p.tabs.length]).toEqual([WAITS, 'run', 0]);
      expect(await picture(await p.handle('board'))).toMatch(SILENT);
      silent(false);
      await goesOn(p);
      expect((await p.handle('board')).error).toBeUndefined();
    },
  );

  it('the server of a trusted folder falls silent while a tab opens: the card waits', async () => {
    const p = queued();
    await p.open();
    const silent = onServer(p);
    p.atTab(() => {
      silent(true);
      return { error: 'the project folder does not respond' };
    });
    await go(p);
    await until(async () => String(await states(p)) === String(WAITS));
    expect(queue(p)).toEqual(IN_QUEUE);
    p.atTab(() => null);
    silent(false);
    await goesOn(p);
  });

  it('the server is silent for a while: the wave still leads the cards that are at work', async () => {
    const p = queued();
    await p.open();
    const silent = onServer(p);
    await go(p);
    await until(() => p.tabs.length === 2);
    await until(() => queue(p).every((st) => st === 'в работе'));
    silent(true);
    await p.handle('sync');
    await rest(500);
    silent(false);
    await p.handle('sync');
    await rest(500);
    expect([await states(p), (await waveOf(p)).state]).toEqual([['t1 run', 't2 run'], 'run']);
  });

  it('an interrupted wave is not continued without its board: no card is left out of it', async () => {
    const p = queued();
    await p.open();
    p.say('no');
    await go(p);
    await until(async () => String(await states(p)) === String(WAITS));
    p.close();
    await p.open();
    const [cut] = (await p.handle('board')).cut;
    const silent = onServer(p);
    silent(true);
    expect((await p.handle('waveResume', cut.id)).error).toBeTruthy();
    silent(false);
    expect((await p.handle('waveResume', cut.id)).error).toBeUndefined();
    await goesOn(p);
  });

  it('"Stop" ends the wait, and nothing starts after the answer', async () => {
    const p = queued();
    await p.open();
    p.say('no');
    await go(p);
    await until(async () => String(await states(p)) === String(WAITS));
    await p.handle('waveStop', (await waveOf(p)).id);
    const { line, rows } = await shown(p);
    expect(line).toBeUndefined();
    expect(rows.join()).not.toMatch(/довер/);
    p.say('yes');
    await rest(500);
    expect([p.tabs.length, queue(p)]).toEqual([0, IN_QUEUE]);
    // The next wave that waits is news for the journal again.
    p.say('no');
    await go(p);
    await until(() => p.told().length === 2);
  });

  it('interrupted while it waited, it is continued: the cards wait again and start after the answer', async () => {
    const p = queued();
    await p.open();
    p.say('no');
    await go(p);
    await until(async () => String(await states(p)) === String(WAITS));
    p.close();
    await p.open();
    const [cut] = (await p.handle('board')).cut;
    expect((await p.handle('waveResume', cut.id)).error).toBeUndefined();
    await until(async () => String(await states(p)) === String(WAITS));
    expect(p.tabs).toEqual([]);
    await goesOn(p);
  });

  it('a card started by hand is refused, stays in the queue and starts after the answer', async () => {
    const p = queued();
    await p.open();
    p.say('no');
    expect(await p.handle('run', 't1', {})).toMatchObject({
      code: 'UNTRUSTED',
      error: expect.stringMatching(/доверяют|not trusted/),
    });
    expect([p.tabs.length, queue(p)]).toEqual([0, IN_QUEUE]);
    p.say('yes');
    await p.launch();
    expect(p.tabs).toHaveLength(1);
  });
});

describe('a job on credits in a folder that is not trusted', { timeout: 90_000 }, () => {
  const at = (p: Plugin, id = 'c1') => path.join(p.project, '.kermach', 'credits', `${id}.md`);
  const headOf = (p: Plugin, id = 'c1') => credits.get(p.project, id).head;
  const job = (p: Plugin, check = 'node -v') => {
    const id = credits.add(p.project, { title: 'job', kind: 'агент', check, budget: '3' });
    origin.send(p.project, p.top, credits.get(p.project, id));
  };
  const run = (p: Plugin, redo = false) => credits.run(p.project, 'c1', { dataDir: p.top, redo, turn: QUEUE });
  /** Nothing is started, the job and its copy are as they were, and there is no new copy. */
  const waits = (p: Plugin, what: () => Promise<unknown>) =>
    nothing(p, async () => {
      const state = () => ({
        job: fs.readFileSync(at(p), 'utf8'),
        folders: fs.readdirSync(p.dir).filter((n) => n !== 'appdata'),
      });
      const before = state();
      await what();
      expect(state()).toEqual(before);
    });
  const passed = async (p: Plugin) => {
    job(p);
    expect((await run(p)).status).toBe('прошло');
    fs.rmSync(ASKED);
  };
  const refusedCode = { code: 5, out: expect.stringContaining('не доверяют') };

  it('a new one: no copy and no cost, and it runs after the answer', async () => {
    const p = start({ git: true });
    job(p);
    p.say('no');
    await waits(p, async () => expect(await thrown(run(p))).toEqual(THROWN));
    p.say('yes');
    expect(await run(p)).toMatchObject({ status: 'прошло', cost: '0.5' });
  });

  it('a rework: the remarks stay and nothing is paid, and it runs after the answer', async () => {
    const p = start({ git: true });
    await passed(p);
    credits.redoAdd(p.project, 'c1', 'More work');
    p.say('no');
    await waits(p, async () => expect(await thrown(run(p, true))).toEqual(THROWN));
    p.say('yes');
    expect(await run(p, true)).toMatchObject({ status: 'прошло', cost: '1', redo: 1 });
    expect(lines(ASKED)).toHaveLength(1);
  });

  it('one the window has already written as running waits for the answer', async () => {
    const p = start({ git: true });
    job(p);
    credits.patchHead(at(p), { status: 'идёт', pid: String(process.pid), pid_at: String(Date.now()) });
    p.say('no');
    let r: unknown;
    await waits(p, async () => {
      r = thrown(run(p));
      await rest(500);
    });
    p.say('yes');
    expect(await r).toMatchObject({ answered: { status: 'прошло', cost: '0.5' } });
  });

  it('the answer is taken back while claude works: its work waits, and claude is not asked again', async () => {
    const p = start({ git: true });
    job(p);
    hold(true);
    const r = run(p);
    await until(() => lines(ASKED).length === 1);
    p.say('no');
    born.length = 0;
    hold(false);
    await rest(1500);
    expect(headOf(p).status).toBe('идёт');
    expect(started()).toEqual([]);
    p.say('yes');
    expect(await r).toMatchObject({ status: 'прошло', cost: '0.5' });
    expect(lines(ASKED)).toHaveLength(1);
  });

  /** Claude has worked, and the answer was taken back meanwhile: the job waits with its check.
   * ended: how the job ends. Not the promise itself: an async function would give it back only after its end, and the wait here would go on beside the test. */
  const heldBack = async (p: Plugin) => {
    job(p);
    hold(true);
    const r = run(p);
    await until(() => lines(ASKED).length === 1);
    p.say('no');
    hold(false);
    await until(() => origin.waitsFor(p.project, p.top, credits.get(p.project, 'c1')));
    return { ended: r };
  };
  const panel = (p: Plugin, calls: string[] = []) => {
    const w = credits({
      project: { path: p.project },
      dataDir: path.join(p.top, 'plugins-data', 'credits'),
      runner: (_dir: string, cmd: string, id: string) => calls.push(`${cmd} ${id}`.trim()) && process.pid,
      tickMs: 0,
      batchMs: -1,
    });
    stops.push(() => w.stop());
    return w;
  };
  const row = async (p: Plugin) => (await panel(p).handle('list')).jobs[0];

  it('the panel is told what the job waits for, before the agent and after it', async () => {
    const p = start({ git: true });
    job(p);
    credits.patchHead(at(p), { status: 'идёт', pid: String(process.pid), pid_at: String(Date.now()) });
    p.say('no');
    hold(true);
    const r = run(p);
    await until(async () => (await row(p)).trustWait === 'agent');
    p.say('yes');
    await until(() => lines(ASKED).length === 1);
    expect(await row(p)).toMatchObject({ status: 'идёт', running: true });
    expect(await row(p)).not.toHaveProperty('trustWait');
    p.say('no');
    hold(false);
    await until(async () => (await row(p)).trustWait === 'check');
    p.say('yes');
    expect((await r).status).toBe('прошло');
    expect(await row(p)).not.toHaveProperty('trustWait');
  });

  it('while it waits, other checks have their turn and a job of another project goes to its end', async () => {
    const p = start({ git: true });
    let over = false;
    const r = { job: (await heldBack(p)).ended };
    void r.job.finally(() => (over = true));
    await until(() => origin.waitsFor(p.project, p.top, credits.get(p.project, 'c1')));
    const q = start({ git: true });
    const turns: string[] = [];
    const onWait = (what: string) => turns.push(what);
    expect((await checkRun.run({ cmd: 'node -v', cwd: q.project, turn: QUEUE, onWait })).st).toBe('passed');
    expect(turns).toEqual([]);
    job(q);
    expect((await run(q)).status).toBe('прошло');
    expect(over).toBe(false);
    p.say('yes');
    expect((await r.job).status).toBe('прошло');
  });

  it('the wait does not count for the time limit of the check', async () => {
    const p = start({ git: true });
    const real = checkRun.run;
    const limited = vi.spyOn(checkRun, 'run').mockImplementation((o: any) => real({ ...o, ms: 4000 }));
    try {
      const { ended: r } = await heldBack(p);
      await until(() => origin.waitsFor(p.project, p.top, credits.get(p.project, 'c1')));
      await rest(5000);
      p.say('yes');
      expect(await r).toMatchObject({ status: 'прошло', cost: '0.5' });
      expect(limited).toHaveBeenCalled();
    } finally {
      limited.mockRestore();
    }
  });

  it('its process was ended while it waited: the work stays in the copy, and no agent starts by itself', async () => {
    const p = start({ git: true });
    job(p);
    hold(true);
    const end = p.cli('credits', 'run', 'c1');
    await until(() => lines(ASKED).length === 1);
    p.say('no');
    hold(false);
    await until(async () => (await row(p)).trustWait === 'check');
    const { copy, pid, session } = headOf(p);
    execFileSync('taskkill', ['/T', '/F', '/PID', pid], { windowsHide: true, stdio: 'ignore' });
    await end;
    p.say('yes');
    const calls: string[] = [];
    const w = panel(p, calls);
    const soon = new Date(Date.now() + 86_400_000);
    credits.addGrant(p.top, {
      amount: 100,
      expires: [soon.getFullYear(), soon.getMonth() + 1, soon.getDate()]
        .map((n) => String(n).padStart(2, '0'))
        .join('-'),
    });
    await w.handle('topup', true);
    await w.handle('topupTick');
    expect(await p.cli('credits', 'run')).toMatchObject({ code: 0 });
    expect((await w.handle('list')).jobs[0]).toMatchObject({ status: 'идёт', running: false });
    expect(await row(p)).not.toHaveProperty('trustWait');
    expect(calls).toEqual([]);
    expect(lines(ASKED)).toHaveLength(1);
    expect(fs.readFileSync(path.join(copy, 'made.txt'), 'utf8')).toBe('the work of the agent');
    // The price is in the job at once, and the repeat goes on with the check: the agent is not asked and paid a second time.
    expect(headOf(p).cost).toBe('0.5');
    expect(await w.handle('run', 'c1')).toEqual({ pid: process.pid });
    expect(calls).toEqual(['run c1']);
    expect(await run(p)).toMatchObject({ status: 'прошло', cost: '0.5', copy, session });
    expect(origin.passed(p.project, p.top, credits.get(p.project, 'c1'), 0)).toBe(true);
    expect(lines(ASKED)).toHaveLength(1);
    // A job that has ended begins anew.
    expect(await run(p)).toMatchObject({ status: 'прошло', cost: '1' });
    expect(lines(ASKED)).toHaveLength(2);
  });

  /** A rework in a process of its own: its agent has worked, and the check waits for the answer. */
  const reworked = async (p: Plugin) => {
    await passed(p);
    credits.redoAdd(p.project, 'c1', 'More work');
    hold(true);
    const end = p.cli('credits', 'redo', 'c1');
    await until(() => lines(ASKED).length === 1);
    p.say('no');
    hold(false);
    await until(async () => (await row(p)).trustWait === 'check');
    return { end, pid: headOf(p).pid };
  };
  const blocks = (p: Plugin) => credits.redoBlocks(credits.get(p.project, 'c1').body);

  it('a rework whose process was ended while it waited goes on with its check, at its price', async () => {
    const p = start({ git: true });
    const { end, pid } = await reworked(p);
    execFileSync('taskkill', ['/T', '/F', '/PID', pid], { windowsHide: true, stdio: 'ignore' });
    await end;
    p.say('yes');
    expect(headOf(p).cost).toBe('1');
    const calls: string[] = [];
    expect(await panel(p, calls).handle('run', 'c1')).toMatchObject({ redo: true, n: 1 });
    expect(calls).toEqual(['redo c1']);
    expect(await run(p, true)).toMatchObject({ status: 'прошло', cost: '1', redo: 1 });
    expect(blocks(p)).toMatchObject([{ n: 1, done: true, ok: true, cost: 0.5 }]);
    expect(lines(ASKED)).toHaveLength(1);
  });

  /** The process of the job is ended, and the folder is trusted again. */
  const cut = async (p: Plugin, end: Promise<unknown>, pid: string) => {
    execFileSync('taskkill', ['/T', '/F', '/PID', pid], { windowsHide: true, stdio: 'ignore' });
    await end;
    p.say('yes');
  };
  /** A job whose agent has worked, and whose process was ended before the check. */
  const worked = async (p: Plugin, check?: string) => {
    job(p, check);
    hold(true);
    const end = p.cli('credits', 'run', 'c1');
    await until(() => lines(ASKED).length === 1);
    p.say('no');
    hold(false);
    await until(async () => (await row(p)).trustWait === (check === '' ? 'agent' : 'check'));
    await cut(p, end, headOf(p).pid);
    return headOf(p).copy as string;
  };
  const logOf = (p: Plugin) => fs.readFileSync(at(p).replace(/md$/, 'log'), 'utf8');
  const commits = (copy: string) =>
    execFileSync('git', ['-C', copy, 'log', '--format=%s'], { encoding: 'utf8', windowsHide: true });
  const SAVED = 'Kermach: задание c1';
  const UNSAVED = 'правки агента ещё не сохранены коммитом';

  it('the work of the agent is saved in the copy before the check waits for its turn', async () => {
    const p = start({ git: true });
    job(p);
    const busy = path.join(p.dir, 'busy');
    fs.writeFileSync(busy, '');
    fs.writeFileSync(
      path.join(p.project, 'busy.js'),
      `const t = setInterval(() => { if (!require('fs').existsSync(${JSON.stringify(busy)})) clearInterval(t); }, 25);`,
    );
    const first = checkRun.run({ cmd: 'node busy.js', cwd: p.project, turn: QUEUE });
    await until(() => started().some((line) => line.includes('busy.js')));
    const end = p.cli('credits', 'run', 'c1');
    await until(() => fs.existsSync(at(p).replace(/md$/, 'log')) && logOf(p).includes('проверка ждёт'));
    const { copy, pid, cost } = headOf(p);
    expect(commits(copy)).toContain(SAVED);
    expect(cost).toBe('0.5');
    await cut(p, end, pid);
    fs.rmSync(busy);
    await first;
    expect(await run(p)).toMatchObject({ status: 'прошло', cost: '0.5', copy });
    expect(logOf(p)).not.toContain(UNSAVED);
    expect(logOf(p)).not.toContain('правки в копии не появились');
    expect(lines(ASKED)).toHaveLength(1);
  });

  it('work that could not be saved while the folder was not trusted: it is said, and it is saved when the job goes on', async () => {
    const p = start({ git: true });
    const copy = await worked(p);
    expect(commits(copy)).not.toContain(SAVED);
    expect(await p.cli('credits', 'run', 'c1')).toMatchObject({ code: 0, out: expect.stringContaining(UNSAVED) });
    expect(logOf(p)).toContain(UNSAVED);
    expect(commits(copy)).toContain(SAVED);
    expect(lines(ASKED)).toHaveLength(1);
  });

  it('"kermach credits retry" goes on with the check too', async () => {
    const p = start({ git: true });
    const copy = await worked(p);
    expect(await p.cli('credits', 'retry', 'c1')).toMatchObject({ code: 0 });
    expect(headOf(p)).toMatchObject({ status: 'прошло', cost: '0.5', copy });
    expect(lines(ASKED)).toHaveLength(1);
    expect(await p.cli('credits', 'retry', 'c1')).toMatchObject({
      code: 3,
      out: expect.stringContaining('разрешение не требовалось'),
    });
  });

  it.each(['run', 'retry'])('"kermach credits %s" goes on with the check of a rework', async (cmd) => {
    const p = start({ git: true });
    const { end, pid } = await reworked(p);
    await cut(p, end, pid);
    expect(await p.cli('credits', cmd, 'c1')).toMatchObject({ code: 0 });
    expect(headOf(p)).toMatchObject({ status: 'прошло', cost: '1' });
    expect(blocks(p)).toMatchObject([{ n: 1, done: true, ok: true, cost: 0.5 }]);
    expect(lines(ASKED)).toHaveLength(1);
  });

  it('a job stopped while its check waited goes on with the check', async () => {
    const p = start({ git: true });
    job(p);
    hold(true);
    const end = p.cli('credits', 'run', 'c1');
    await until(() => lines(ASKED).length === 1);
    p.say('no');
    hold(false);
    await until(async () => (await row(p)).trustWait === 'check');
    expect(await panel(p).handle('stop', 'c1')).toHaveProperty('stopped');
    await end;
    p.say('yes');
    expect(headOf(p)).toMatchObject({ status: 'не прошло', cost: '0.5' });
    expect(await run(p)).toMatchObject({ status: 'прошло', cost: '0.5' });
    expect(lines(ASKED)).toHaveLength(1);
  });

  it('a rework stopped while it waited goes on with its check, at the price of one agent', async () => {
    const p = start({ git: true });
    const { end } = await reworked(p);
    expect(await panel(p).handle('stop', 'c1')).toHaveProperty('stopped');
    await end;
    p.say('yes');
    expect(headOf(p)).toMatchObject({ status: 'не прошло', cost: '1' });
    const calls: string[] = [];
    expect(await panel(p, calls).handle('run', 'c1')).toMatchObject({ redo: true, n: 1 });
    expect(calls).toEqual(['redo c1']);
    expect(await run(p, true)).toMatchObject({ status: 'прошло', cost: '1' });
    expect(blocks(p)).toMatchObject([{ n: 1, done: true, ok: true, cost: 0.5 }]);
    expect(lines(ASKED)).toHaveLength(1);
  });

  it('new remarks after a stopped rework: the agent works on them, and the price of the first one is kept', async () => {
    const p = start({ git: true });
    const { end } = await reworked(p);
    await panel(p).handle('stop', 'c1');
    await end;
    p.say('yes');
    credits.redoAdd(p.project, 'c1', 'Something else', { dataDir: p.top });
    expect(await run(p, true)).toMatchObject({ status: 'прошло', cost: '1.5', redo: 2 });
    expect(blocks(p)).toMatchObject([
      { n: 1, done: true, ok: false, cost: 0.5 },
      { n: 2, done: true, ok: true, cost: 0.5 },
    ]);
    expect(lines(ASKED)).toHaveLength(2);
  });

  const LOST: [string, (p: Plugin, copy: string) => void, RegExp][] = [
    ['is gone', (_p, copy) => fs.renameSync(copy, `${copy}-away`), /копии задания нет/],
    [
      'is another folder',
      (_p, copy) => {
        fs.renameSync(copy, `${copy}-away`);
        fs.mkdirSync(copy);
      },
      /не копия этого проекта/,
    ],
    ['is not named in the job', (p) => credits.patchHead(at(p), { copy: '' }), /копи/],
    ['is of another conversation', (p) => credits.patchHead(at(p), { session: '' }), /разговор/],
    ['is of another job', (p) => credits.patchHead(at(p), { title: 'another job' }), /изменили/],
  ];
  it.each(LOST)('the copy %s: no agent starts unasked, and the reason is said', async (_how, lose, why) => {
    const p = start({ git: true });
    const copy = await worked(p);
    lose(p, copy);
    const r = await run(p);
    expect(r).toMatchObject({ status: 'не прошло', cost: '0.5', result: expect.stringMatching(why) });
    expect(r.result).toContain('агент начнёт заново');
    expect(headOf(p)).toMatchObject({ status: 'не прошло', cost: '0.5', result: r.result });
    expect(lines(ASKED)).toHaveLength(1);
    // The person has read it and starts the job once more.
    expect(await run(p)).toMatchObject({ status: 'прошло', cost: '1' });
    expect(lines(ASKED)).toHaveLength(2);
  });

  it('the copy is back after the refusal: the job goes on with its check', async () => {
    const p = start({ git: true });
    const copy = await worked(p);
    fs.renameSync(copy, `${copy}-away`);
    expect(await run(p)).toMatchObject({ status: 'не прошло' });
    fs.renameSync(`${copy}-away`, copy);
    expect(await run(p)).toMatchObject({ status: 'прошло', cost: '0.5' });
    expect(lines(ASKED)).toHaveLength(1);
  });

  it('the copy disappears while the check waits: the next start says it, and no agent starts', async () => {
    const p = start({ git: true });
    job(p);
    hold(true);
    const end = p.cli('credits', 'run', 'c1');
    await until(() => lines(ASKED).length === 1);
    p.say('no');
    hold(false);
    await until(async () => (await row(p)).trustWait === 'check');
    const { copy } = headOf(p);
    fs.renameSync(copy, `${copy}-away`);
    p.say('yes');
    await end;
    expect(headOf(p)).toMatchObject({ cost: '0.5', result: expect.stringContaining('не проверено') });
    expect(await run(p)).toMatchObject({ status: 'не прошло', cost: '0.5' });
    expect(lines(ASKED)).toHaveLength(1);
  });

  it.each(['gone', 'changed'])('a rework whose copy or job is %s: the panel starts no agent unasked', async (how) => {
    const p = start({ git: true });
    const { end, pid } = await reworked(p);
    await cut(p, end, pid);
    const { copy } = headOf(p);
    if (how === 'gone') fs.renameSync(copy, `${copy}-away`);
    else credits.patchHead(at(p), { title: 'another job' });
    const calls: string[] = [];
    await panel(p, calls).handle('run', 'c1');
    expect(calls).toEqual(['redo c1']);
    await thrown(run(p, true));
    expect(headOf(p)).toMatchObject({ status: 'не прошло', cost: '1' });
    expect(blocks(p)).toMatchObject([{ n: 1, done: true, ok: false, cost: 0.5 }]);
    expect(lines(ASKED)).toHaveLength(1);
    // What the next press costs is said before it.
    expect(headOf(p).result).toContain('агент начнёт заново');
    if (how === 'gone') fs.renameSync(`${copy}-away`, copy);
    expect(await panel(p, calls).handle('run', 'c1')).toMatchObject({ redo: true, n: 2 });
    expect(await run(p, true)).toMatchObject({ status: 'прошло', cost: '1.5' });
    expect(lines(ASKED)).toHaveLength(2);
  });

  it('that the agent has ended is kept while another process reads the record', async () => {
    const p = start({ git: true });
    job(p);
    const j = credits.get(p.project, 'c1');
    const sent = path.join(p.top, 'credits', 'sent');
    const file = path.join(sent, fs.readdirSync(sent)[0], 'c1.json');
    const reader = spawn(
      process.execPath,
      ['-e', "require('fs').openSync(process.argv[1], 'r'); console.log('open'); setTimeout(() => {}, 200)", file],
      { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] },
    );
    await new Promise((ok) => reader.stdout.once('data', ok));
    const res = { ok: true, subtype: 'success', error: '', denied: [], text: '' };
    expect(origin.turned(p.project, p.top, j, { redo: 0, cost: 1, res })).toBe('');
    expect(origin.unchecked(p.project, p.top, j)).toMatchObject({ cost: 1, off: '' });
    expect(fs.readdirSync(path.dirname(file))).toEqual(['c1.json']);
  });

  it('a price that was changed while the agent worked: that of the run is added to it', async () => {
    const p = start({ git: true });
    job(p);
    hold(true);
    const r = run(p);
    await until(() => lines(ASKED).length === 1);
    credits.patchHead(at(p), { cost: '2' });
    hold(false);
    expect(await r).toMatchObject({ status: 'прошло', cost: '2.5' });
    expect(headOf(p).cost).toBe('2.5');
  });

  it('a price that was changed after the break stays when the job goes on', async () => {
    const p = start({ git: true });
    await worked(p);
    expect(headOf(p).cost).toBe('0.5');
    credits.patchHead(at(p), { cost: '2.5' });
    expect(await run(p)).toMatchObject({ status: 'прошло', cost: '2.5' });
    expect(headOf(p).cost).toBe('2.5');
    expect(lines(ASKED)).toHaveLength(1);
  });

  /** The process of the job ends right before or right after a file with this line in it gets its name. */
  const cutAt = async (p: Plugin, when: string, name: string, line: string, cmd = 'run') => {
    const file = path.join(p.dir, 'cut.cjs');
    fs.writeFileSync(
      file,
      `const fs = require('fs'); const real = fs.renameSync;
fs.renameSync = (from, to) => {
  const mine = String(to).endsWith(${JSON.stringify(name)}) && fs.readFileSync(from, 'utf8').split('\\n').some((l) => l.trim().replace(/,$/, '') === ${JSON.stringify(line)});
  if (!mine || ${when === 'after'}) real(from, to);
  if (mine) process.exit(7);
};`,
    );
    const was = process.env.NODE_OPTIONS;
    process.env.NODE_OPTIONS = `--require ${JSON.stringify(file.replaceAll(path.sep, '/'))}`;
    try {
      expect(await p.cli('credits', cmd, 'c1')).toMatchObject({ code: 7 });
    } finally {
      if (was === undefined) delete process.env.NODE_OPTIONS;
      else process.env.NODE_OPTIONS = was;
    }
    expect(lines(ASKED)).toHaveLength(1);
  };

  it.each(['before', 'after'])('a break right %s the price is written: it is in the job once', async (when) => {
    const p = start({ git: true });
    job(p);
    await cutAt(p, when, 'c1.md', 'cost: 0.5');
    expect(headOf(p).cost || '').toBe(when === 'after' ? '0.5' : '');
    expect(await run(p)).toMatchObject({ status: 'прошло', cost: '0.5' });
    expect(headOf(p).cost).toBe('0.5');
    expect(lines(ASKED)).toHaveLength(1);
  });

  it.each(['before', 'after'])('a break right %s the price of a rework is written, and new remarks', async (when) => {
    const p = start({ git: true });
    await passed(p);
    credits.redoAdd(p.project, 'c1', 'More work');
    await cutAt(p, when, 'c1.md', 'cost: 1', 'redo');
    credits.patchHead(at(p), { status: 'не прошло', pid: '' });
    credits.redoAdd(p.project, 'c1', 'Something else', { dataDir: p.top });
    expect(headOf(p).cost).toBe('1');
    expect(await run(p, true)).toMatchObject({ status: 'прошло', cost: '1.5', redo: 2 });
    expect(blocks(p)).toMatchObject([{ cost: 0.5 }, { cost: 0.5 }]);
  });

  it('a rejected job begins anew', async () => {
    const p = start({ git: true });
    await worked(p);
    await credits.reject(p.project, 'c1', p.top);
    expect(await run(p)).toMatchObject({ status: 'прошло', cost: '1' });
    expect(lines(ASKED)).toHaveLength(2);
  });

  it.each(['reject', 'the panel'])('a job rejected on this computer (%s) has nothing left to check', async (how) => {
    const p = start({ git: true });
    await worked(p);
    if (how === 'reject') expect(await p.cli('credits', 'reject', 'c1')).toMatchObject({ code: 0 });
    else await panel(p).handle('reject', 'c1');
    expect(origin.unchecked(p.project, p.top, credits.get(p.project, 'c1'))).toBeNull();
    expect(headOf(p).decision).toBe('отклонено');
  });

  it.each(['отклонено', 'принято'])('the job file alone says "%s": no agent starts unasked', async (decision) => {
    const p = start({ git: true });
    await worked(p);
    credits.patchHead(at(p), { decision, copy: '', branch: '' });
    const r = await run(p);
    expect(r).toMatchObject({ status: 'не прошло', cost: '0.5' });
    expect(r.result).toContain('агент начнёт заново');
    expect(lines(ASKED)).toHaveLength(1);
  });

  const emptied = (copy: string) => {
    for (const args of [
      ['reset', '--hard'],
      ['clean', '-fd'],
    ])
      execFileSync('git', ['-C', copy, ...args], { windowsHide: true, stdio: 'ignore' });
  };
  it.each([
    ['without a check command', ''],
    ['with a check command', 'node -v'],
  ])('the work of the agent is gone from the copy, a job %s: it is not passed', async (_what, check) => {
    const p = start({ git: true });
    const copy = await worked(p, check);
    emptied(copy);
    const r = await run(p);
    expect(r).toMatchObject({ status: 'не прошло', cost: '0.5' });
    expect(r.result).toMatch(/^не проверено: .*правок агента в копии нет.*агент начнёт заново/);
    expect(headOf(p)).toMatchObject({ status: 'не прошло', result: r.result });
    expect(origin.passed(p.project, p.top, credits.get(p.project, 'c1'), 0)).toBe(false);
    expect(lines(ASKED)).toHaveLength(1);
    expect(await run(p)).toMatchObject({ status: 'прошло', cost: '1' });
    expect(lines(ASKED)).toHaveLength(2);
  });

  it('the copy is emptied while the check waits in the same process: the job is not passed', async () => {
    const p = start({ git: true });
    const { ended: r } = await heldBack(p);
    await until(async () => (await row(p)).trustWait === 'check');
    emptied(headOf(p).copy);
    p.say('yes');
    expect(await r).toMatchObject({
      status: 'не прошло',
      result: expect.stringContaining('правок агента в копии нет'),
    });
    expect(origin.unchecked(p.project, p.top, credits.get(p.project, 'c1'))).toBeNull();
    expect(lines(ASKED)).toHaveLength(1);
  });

  const inside = (copy: string, ...args: string[]) =>
    execFileSync('git', ['-C', copy, ...args], { windowsHide: true, stdio: 'ignore' });
  const committed = (copy: string) => {
    fs.writeFileSync(path.join(copy, 'other.txt'), 'of somebody else');
    inside(copy, 'add', '-A');
    inside(copy, 'commit', '-m', 'of somebody else');
  };
  const MOVED = /^не проверено: .*копия стоит не на том коммите.*агент начнёт заново/;
  /** Another commit in the copy, and whether the program has saved the work of the agent before. */
  const OTHER: [string, boolean, (copy: string) => void][] = [
    ['was taken back to the one before', true, (copy) => inside(copy, 'reset', '--hard', 'HEAD~1')],
    ['has a commit of somebody else', true, committed],
    ['has a commit that takes the work back', true, (copy) => inside(copy, 'revert', '--no-edit', 'HEAD')],
    ['has a commit of somebody else on work that was not saved', false, committed],
  ];
  it.each(OTHER.flatMap((c) => ['', 'node -v'].map((check) => [...c, check] as const)))(
    'the copy %s (saved: %s): the job is not passed',
    async (_how, saved, other, check) => {
      const p = start({ git: true });
      if (saved) {
        job(p, check);
        await cutAt(p, 'after', 'c1.json', '"saved": true');
      } else await worked(p, check);
      other(headOf(p).copy);
      const r = await run(p);
      expect(r).toMatchObject({ status: 'не прошло', cost: '0.5', result: expect.stringMatching(MOVED) });
      expect(headOf(p)).toMatchObject({ status: 'не прошло', cost: '0.5', result: r.result });
      expect(origin.passed(p.project, p.top, credits.get(p.project, 'c1'), 0)).toBe(false);
      expect(lines(ASKED)).toHaveLength(1);
      expect(await run(p)).toMatchObject({ status: 'прошло', cost: '1' });
      expect(lines(ASKED)).toHaveLength(2);
    },
  );

  it.each(['', 'node -v'])('saved work in a copy nobody has touched goes on (check: "%s")', async (check) => {
    const p = start({ git: true });
    job(p, check);
    await cutAt(p, 'after', 'c1.json', '"saved": true');
    expect(await run(p)).toMatchObject({ status: 'прошло', cost: '0.5' });
    expect(lines(ASKED)).toHaveLength(1);
  });

  it('another commit in the copy while the same process waits for the answer: the job is not passed', async () => {
    const p = start({ git: true });
    const { ended: r } = await heldBack(p);
    await until(async () => (await row(p)).trustWait === 'check');
    committed(headOf(p).copy);
    p.say('yes');
    expect(await r).toMatchObject({ status: 'не прошло', result: expect.stringMatching(MOVED) });
  });

  it('another commit in the copy while the check waits for its turn: the check does not start', async () => {
    const p = start({ git: true });
    job(p, 'node -p 6*7');
    const busy = path.join(p.dir, 'busy');
    fs.writeFileSync(busy, '');
    fs.writeFileSync(
      path.join(p.project, 'busy.js'),
      `const t = setInterval(() => { if (!require('fs').existsSync(${JSON.stringify(busy)})) clearInterval(t); }, 25);`,
    );
    const first = checkRun.run({ cmd: 'node busy.js', cwd: p.project, turn: QUEUE });
    await until(() => started().some((line) => line.includes('busy.js')));
    const r = run(p);
    await until(() => fs.existsSync(at(p).replace(/md$/, 'log')) && logOf(p).includes('проверка ждёт'));
    inside(headOf(p).copy, 'reset', '--hard', 'HEAD~1');
    fs.rmSync(busy);
    await first;
    expect(await r).toMatchObject({ status: 'не прошло', result: expect.stringMatching(MOVED) });
    expect(started().some((line) => line.includes('6*7'))).toBe(false);
  });

  it.each([true, false])('the agent has made its commit itself (a break: %s): its work is checked', async (cutOff) => {
    const p = start({ git: true });
    fs.writeFileSync(COMMITS, '');
    if (cutOff) await worked(p);
    else job(p);
    expect(await run(p)).toMatchObject({ status: 'прошло', cost: '0.5' });
    expect(commits(headOf(p).copy)).toContain('by the agent');
    expect(lines(ASKED)).toHaveLength(1);
  });

  it('a rework started from the panel waits when the answer is taken back before its process has looked', async () => {
    const p = start({ git: true });
    await passed(p);
    let end: Promise<{ code: number; out: string }> | undefined;
    // The process looks only when the job is written as running: a slow machine may be late with that, and the process would refuse instead.
    const go = path.join(p.dir, 'go');
    const gate = path.join(p.dir, 'gate.cjs');
    fs.writeFileSync(
      gate,
      `const end = Date.now() + 30000, nap = new Int32Array(new SharedArrayBuffer(4));
while (!require('fs').existsSync(${JSON.stringify(go)}) && Date.now() < end) Atomics.wait(nap, 0, 0, 10);`,
    );
    credits.redoStart(p.project, 'c1', 'More work', {
      dataDir: p.top,
      runner: (_dir: string, cmd: string, id: string) => {
        let pid = 0;
        end = p.command(['credits', cmd, id], (n) => (pid = n), ['--require', gate]);
        p.say('no');
        return pid;
      },
    });
    fs.writeFileSync(go, '');
    await until(async () => (await row(p)).trustWait === 'agent');
    expect(headOf(p).status).toBe('идёт');
    p.say('yes');
    expect(await end).toMatchObject({ code: 0 });
    expect(headOf(p)).toMatchObject({ status: 'прошло', cost: '1' });
    expect(lines(ASKED)).toHaveLength(1);
  });

  /** The answer about the copy itself, for this process and for the commands. */
  const sayOf = (p: Plugin, dir: string, answer: 'yes' | 'no') => {
    for (const d of [DATA, p.top]) trust.sayTrust(d, trust.lookAt(dir), answer);
  };
  /** The window has written the job as running: its process waits. */
  const running = (p: Plugin) =>
    credits.patchHead(at(p), { status: 'идёт', pid: String(process.pid), pid_at: String(Date.now()) });

  it('a copy with a "no" of its own: the agent does not start in it, and the job stays as it was', async () => {
    const p = start({ git: true });
    await passed(p);
    sayOf(p, headOf(p).copy, 'no');
    const before = fs.readFileSync(at(p), 'utf8');
    const folders = fs.readdirSync(p.dir);
    expect(await thrown(run(p))).toEqual(THROWN);
    expect(lines(ASKED)).toEqual([]);
    expect(fs.readFileSync(at(p), 'utf8')).toBe(before);
    expect(fs.readdirSync(p.dir)).toEqual(folders);
  });

  it.each(['run', 'redo', 'retry'])('the button "%s" of a job whose copy has a "no" changes nothing', async (what) => {
    const p = start({ git: true });
    await passed(p);
    if (what === 'retry') credits.patchHead(at(p), { status: 'не прошло', need: 'node -p 1' });
    sayOf(p, headOf(p).copy, 'no');
    const calls: string[] = [];
    const before = fs.readFileSync(at(p), 'utf8');
    expect((await panel(p, calls).handle(what, 'c1', 'More work')).error).toMatch(/не доверяют/);
    expect(calls).toEqual([]);
    expect(fs.readFileSync(at(p), 'utf8')).toBe(before);
  });

  it('a running job whose copy has a "no" of its own ends with the reason, and no agent starts', async () => {
    const p = start({ git: true });
    await passed(p);
    sayOf(p, headOf(p).copy, 'no');
    running(p);
    const r = await run(p);
    expect(r).toMatchObject({ status: 'не прошло', result: expect.stringContaining('не доверяют'), cost: '0.5' });
    expect(headOf(p)).toMatchObject({ status: 'не прошло', pid: '', cost: '0.5' });
    expect(lines(ASKED)).toEqual([]);
  });

  it('the copy became another folder while a rework waited: no agent starts there', async () => {
    const p = start({ git: true });
    await passed(p);
    credits.redoAdd(p.project, 'c1', 'More work');
    running(p);
    const { copy } = headOf(p);
    // The answer goes after the copy was found: right before the agent it is asked for once more.
    const real = origin.begin;
    const begin = vi.spyOn(origin, 'begin').mockImplementation((...a: any[]) => (p.say('no'), real(...a)));
    try {
      const r = run(p, true);
      await until(() => begin.mock.calls.length);
      await until(() => origin.waitsFor(p.project, p.top, credits.get(p.project, 'c1')));
      fs.renameSync(copy, `${copy}-was`);
      fs.mkdirSync(copy);
      sayOf(p, copy, 'yes');
      p.say('yes');
      expect(await r).toMatchObject({ status: 'не прошло', cost: '0.5' });
    } finally {
      begin.mockRestore();
    }
    expect(lines(ASKED)).toEqual([]);
    expect(fs.readdirSync(copy)).toEqual([]);
  });

  it('a job that was taken off while it waited does not start, and its file stays as it is', async () => {
    const p = start({ git: true });
    job(p);
    running(p);
    p.say('no');
    const r = run(p);
    await until(() => origin.waitsFor(p.project, p.top, credits.get(p.project, 'c1')));
    credits.patchHead(at(p), { status: 'не прошло', result: 'не прошло: остановлено человеком', pid: '', pid_at: '' });
    const before = fs.readFileSync(at(p), 'utf8');
    p.say('yes');
    expect(await r).toMatchObject({ status: 'не прошло' });
    expect(fs.readFileSync(at(p), 'utf8')).toBe(before);
    expect(lines(ASKED)).toEqual([]);
    expect(fs.readdirSync(p.dir).filter((n) => /credits-c1/.test(n))).toEqual([]);
  });

  it('a job that was taken off while its work waited for the check: the check does not start', async () => {
    const p = start({ git: true });
    const { ended: r } = await heldBack(p);
    await until(async () => (await row(p)).trustWait === 'check');
    credits.patchHead(at(p), { status: 'не прошло', result: 'не прошло: остановлено человеком', pid: '', pid_at: '' });
    born.length = 0;
    p.say('yes');
    expect(await r).toMatchObject({ status: 'не прошло' });
    expect(headOf(p)).toMatchObject({ status: 'не прошло', result: 'не прошло: остановлено человеком', cost: '0.5' });
    expect(started().filter((l) => /node -v/.test(l))).toEqual([]);
  });

  /** An agent job without a check: what the agent says decides. */
  const unchecked = (p: Plugin) => {
    const id = credits.add(p.project, { title: 'job', kind: 'агент', budget: '3' });
    origin.send(p.project, p.top, credits.get(p.project, id));
  };

  it('the work could not be committed in the copy: the job is not checked, and says why', async () => {
    const p = start({ git: true });
    unchecked(p);
    hold(true);
    const r = run(p);
    await until(() => lines(ASKED).length === 1);
    const { copy } = headOf(p);
    // Git of the copy is at work elsewhere.
    const lock = path.join(p.project, '.git', 'worktrees', path.basename(copy), 'index.lock');
    fs.writeFileSync(lock, '');
    hold(false);
    const { status, result, cost } = await r;
    fs.rmSync(lock);
    expect({ status, cost }).toEqual({ status: 'не прошло', cost: '0.5' });
    expect(result).toMatch(/^не проверено: /);
    expect(headOf(p).status).toBe('не прошло');
  });

  it('the copy is another folder after the agent: the job is not checked, and says why', async () => {
    const p = start({ git: true });
    unchecked(p);
    hold(true);
    const r = run(p);
    await until(() => lines(ASKED).length === 1);
    sayOf(p, headOf(p).copy, 'no');
    hold(false);
    expect(await r).toMatchObject({
      status: 'не прошло',
      result: expect.stringMatching(/^не проверено: .*не доверяют/),
    });
  });

  it('kermach credits run and the queue: code 5', async () => {
    const p = start({ git: true });
    job(p);
    p.say('no');
    await waits(p, async () => {
      expect(await p.cli('credits', 'run', 'c1')).toEqual(refusedCode);
      expect(await p.cli('credits', 'run')).toEqual(refusedCode);
    });
  });

  it('kermach credits redo and retry: code 5', async () => {
    const p = start({ git: true });
    await passed(p);
    p.say('no');
    await waits(p, async () => expect(await p.cli('credits', 'redo', 'c1', 'More work')).toEqual(refusedCode));
    credits.patchHead(at(p), { status: 'не прошло', need: 'npm test' });
    await waits(p, async () => expect(await p.cli('credits', 'retry', 'c1')).toEqual(refusedCode));
  });

  it('the buttons of the window and "Use up the remainder" start no process and write nothing', async () => {
    const p = start({ git: true });
    await passed(p);
    job(p);
    const calls: string[] = [];
    const w = credits({
      project: { path: p.project },
      dataDir: path.join(p.top, 'plugins-data', 'credits'),
      runner: (_dir: string, cmd: string, id: string) => calls.push(`${cmd} ${id}`.trim()) && process.pid,
      tickMs: 0,
      batchMs: -1,
    });
    stops.push(() => w.stop());
    p.say('no');
    const refused = { error: expect.stringMatching(/не доверяют|not trusted/) };
    const second = fs.readFileSync(at(p, 'c2'), 'utf8');
    await waits(p, async () => {
      expect(await w.handle('run', 'c2')).toEqual(refused);
      expect(await w.handle('redo', 'c1', 'More work')).toEqual(refused);
      expect(await w.handle('runQueue')).toEqual(refused);
    });
    credits.patchHead(at(p), { status: 'не прошло', need: 'npm test' });
    await waits(p, async () => expect(await w.handle('retry', 'c1')).toEqual(refused));
    const soon = new Date(Date.now() + 86_400_000);
    credits.addGrant(p.top, {
      amount: 100,
      expires: [soon.getFullYear(), soon.getMonth() + 1, soon.getDate()]
        .map((n) => String(n).padStart(2, '0'))
        .join('-'),
    });
    await w.handle('topup', true);
    expect(await w.handle('topupTick')).toMatchObject({ act: 'wait', reason: refused.error });
    expect(fs.readFileSync(at(p, 'c2'), 'utf8')).toBe(second);
    expect(calls).toEqual([]);
    p.say('yes');
    expect(await w.handle('topupTick')).toMatchObject({ act: 'run', id: 'c2' });
  });

  describe('the queue', () => {
    /** One more job that the person has queued; a "request" starts no agent. */
    const more = (p: Plugin, kind: string) => {
      const id = credits.add(p.project, { title: 'more', kind });
      origin.send(p.project, p.top, credits.get(p.project, id));
    };
    const grant = (p: Plugin) => {
      const soon = new Date(Date.now() + 86_400_000);
      const day = [soon.getFullYear(), soon.getMonth() + 1, soon.getDate()].map((n) => String(n).padStart(2, '0'));
      credits.addGrant(p.top, { amount: 100, expires: day.join('-') });
    };

    it.each([['run'], ['topup']])('kermach credits %s: an agent that may not start holds no request', async (cmd) => {
      const p = start({ git: true });
      job(p);
      more(p, 'запрос');
      grant(p);
      p.say('no');
      const was = fs.readFileSync(at(p), 'utf8');
      expect(await p.cli('credits', cmd)).toEqual(refusedCode);
      expect(headOf(p, 'c2')).toMatchObject({ status: 'прошло' });
      expect(fs.readFileSync(at(p), 'utf8')).toBe(was);
      expect(lines(ASKED)).toEqual([]);
    });

    it('the buttons of the window start the request', async () => {
      const p = start({ git: true });
      job(p);
      more(p, 'запрос');
      const calls: string[] = [];
      const w = panel(p, calls);
      grant(p);
      p.say('no');
      expect(await w.handle('runQueue')).toMatchObject({ pid: process.pid });
      await w.handle('topup', true);
      expect(calls).toEqual(['run', 'run c2']);
    });

    it('a job that waits for the answer holds no request, and no second agent starts beside it', async () => {
      const p = start({ git: true });
      const { ended: r } = await heldBack(p);
      await until(() => origin.waitsFor(p.project, p.top, credits.get(p.project, 'c1')));
      more(p, 'агент');
      more(p, 'запрос');
      const calls: string[] = [];
      const w = panel(p, calls);
      grant(p);
      expect(await w.handle('runQueue')).toMatchObject({ pid: process.pid });
      await w.handle('topup', true);
      expect(calls).toEqual(['run', 'run c3']);
      expect(await p.cli('credits', 'run')).toEqual(refusedCode);
      expect(headOf(p, 'c3').status).toBe('прошло');
      expect(headOf(p, 'c2').status).toBe('в очереди');
      expect(headOf(p).status).toBe('идёт');
      expect(lines(ASKED)).toHaveLength(1);
      p.say('yes');
      expect(await r).toMatchObject({ status: 'прошло' });
    });

    it('the queue itself waits with its agent: the requests go meanwhile', async () => {
      const p = start({ git: true });
      job(p);
      more(p, 'агент');
      more(p, 'запрос');
      hold(true);
      const r = p.cli('credits', 'run');
      await until(() => lines(ASKED).length);
      p.say('no');
      hold(false);
      await until(() => headOf(p, 'c3').status === 'прошло');
      expect(headOf(p).status).toBe('идёт');
      expect(headOf(p, 'c2').status).toBe('в очереди');
      expect(lines(ASKED)).toHaveLength(1);
      p.say('yes');
      expect(await r).toMatchObject({ code: 0 });
      expect([headOf(p).status, headOf(p, 'c2').status]).toEqual(['прошло', 'прошло']);
      expect(lines(ASKED)).toHaveLength(2);
    });
  });
});
