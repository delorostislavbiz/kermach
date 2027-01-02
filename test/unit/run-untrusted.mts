// What the tests of a folder that is not trusted have in common (run-untrusted.test.mts and run-untrusted-goes-on.test.mts): the
// real main part of the roadmap and of the credits, the built CLI, real git; the agents are scripts of the test. Each of the two
// files has this for itself: its own stand-ins, folders and server.
// The modules are the built ones (dist/): the build is made before the tests (`pnpm run build`).
import { afterAll, afterEach, beforeAll, expect } from 'vite-plus/test';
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
export const COMMITS = path.join(work, 'commits');
export const CHECKED = path.join(work, 'checked.txt');
export const ASKED = path.join(work, 'asked.txt');
/** What the checker answers; an answer that is no JSON is asked for once more. */
export const ANSWER = path.join(work, 'answer.txt');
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
export const DATA = process.env.KERMACH_DATA!;
export const QUEUE = `kermach-check-${process.pid}-untrusted`;
Object.assign(process.env, {
  ...fast.CLOCKS,
  GIT_CONFIG_GLOBAL: path.join(work, 'gitconfig'),
  GIT_CONFIG_NOSYSTEM: '1',
  KERMACH_CHECK_QUEUE: QUEUE,
  KERMACH_GRADER: path.join(work, 'checker.js'),
  KERMACH_CREDITS_CLAUDE: path.join(work, 'claude.js'),
});

/** The programs started in this process. */
export const born: ChildProcess[] = [];
/** Called with every program that is started, as soon as its name is known. */
let atStart: ((c: ChildProcess) => void) | null = null;
export const onStart = (f: (c: ChildProcess) => void) => void (atStart = f);
const seen = (m: unknown) => {
  const c = (m as { process: ChildProcess }).process;
  born.push(c);
  queueMicrotask(() => atStart?.(c));
};
channel.subscribe('child_process', seen);
/** Without the commands the test starts itself. */
export const started = () =>
  born.map((c) => (c.spawnargs ?? []).join(' ')).filter((line) => !line.includes(path.basename(CLI)));

export const trust = require('../../dist/main/folder-trust.js') as typeof import('../../main/folder-trust.ts');
export const runTrust = require('../../dist/main/run-trust.js') as typeof import('../../main/run-trust.ts');
export const dirAlive = require('../../dist/main/dir-alive.js') as typeof import('../../main/dir-alive.ts');
const tabTrust =
  require('../../dist/main/terminals/tab-trust.js') as typeof import('../../main/terminals/tab-trust.ts');
export const board = require('../../plugins/roadmap/board.js');
const allow = require('../../plugins/roadmap/check-allow.js');
export const checkRun = require('../../plugins/roadmap/check-run.js');
export const rule = require('../../plugins/roadmap/check-close.js');
export const grader = require('../../plugins/roadmap/grader.js');
const projectKey = require('../../plugins/roadmap/project-key.js');
export const credits = require('../../plugins/credits/main.js');
export const origin = require('../../plugins/credits/origin.js');

export const lines = (file: string) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim().split('\n') : []);
export const hold = (on: boolean) => (on ? fs.writeFileSync(HOLD, '') : fs.rmSync(HOLD, { force: true }));
export const THROWN = expect.objectContaining({
  code: 'UNTRUSTED',
  message: expect.stringMatching(/не доверяют|not trusted/),
});
/** What a command says then: one line, with the reason. */
export const ONE_LINE = expect.stringMatching(/^kermach: [^\n]*не доверяют[^\n]*\n$/);
export const thrown = (f: Promise<unknown>) =>
  f.then(
    (r) => ({ answered: r }),
    (e: unknown) => e,
  );
/** The answer about this folder can no longer be read. */
export const damage = (dir: string) =>
  fs.writeFileSync(path.join(DATA, 'folder-trust', `${projectKey.hashOf(projectKey.asWritten(dir))}.json`), '{');

let slowAgain = () => {};
beforeAll(() => {
  const data = path.join(work, 'settings');
  fs.mkdirSync(data);
  fs.writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ lang: 'en' }));
  require('../../dist/main/settings.js').load(data);
  slowAgain = fast.quicken();
});
export const stops: (() => void)[] = [];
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

export const LINE = 'node check.cjs';
/** Writes down its run outside of the project. */
const CHECK = `require('fs').appendFileSync('../runs.txt', process.cwd() + '\\n'); ${WAIT}`;
export const cardFile = (line: string) =>
  `---\nid: t1\nphase: f1\nstatus: в работе\nkind: сделать\nagent: claude\nmodel: sonnet\ndepends: []\nhuman: без человека\ncreated: 2020-01-01 09:00\n${line ? `check_run: ${line}\n` : ''}---\n# Card t1\nЧто сделать: one line.\nЗачем: a check.\nФайлы: \`t1.txt\`.\nКак проверить: by eye.\nОсобые указания: —\nЧто сделано: —\nДоказательство: —\n`;

let made = 0;
/** A project with the card t1, its data folder and a window that is not open yet. line: the command of the card; all: that of the project. */
export function start(o: { line?: string; all?: string; checker?: boolean; git?: boolean } = {}) {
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
export type Plugin = ReturnType<typeof start>;

/** Nothing is started meanwhile, git neither, and the files of the board are as they were. */
export const nothing = async (p: Plugin, what: () => Promise<unknown>) => {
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

// The jobs on credits.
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
const blocks = (p: Plugin) => credits.redoBlocks(credits.get(p.project, 'c1').body);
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
/** Under one name: `run` and `waits` are other things elsewhere in the tests. */
export const jobs = { at, headOf, job, run, waits, passed, heldBack, panel, row, blocks, cut, worked, logOf, commits };
