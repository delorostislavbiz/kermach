// A card with a check command is "done" only after the command has passed, whatever way "done" came: kermach roadmap close,
// the window, a job on credits, an edit of the file. The real main part of the roadmap and the built CLI on a board of files;
// the command is a script of the test, which writes down that it was run.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import * as fast from './roadmap-check-fast.mts';
import { picture, rowsOf } from './roadmap-window.mts';
import { removeFolder } from '../remove-folder.ts';

const require = createRequire(import.meta.url);
const ROOT = path.join(import.meta.dirname, '..', '..');
const CLI = path.join(ROOT, 'dist', 'bin', 'kermach.cjs');
const guard = require('../guard.cjs');
const board = require('../../plugins/roadmap/board.js');
const credits = require('../../plugins/credits/main.js');
const origin = require('../../plugins/credits/origin.js');
const allow = require('../../plugins/roadmap/check-allow.js');
const rule = require('../../plugins/roadmap/check-close.js');
const checkPast = require('../../plugins/roadmap/check-past.js');
const checkRun = require('../../plugins/roadmap/check-run.js');
const { watch } = require('../../plugins/roadmap/check-watch.js');

const LINE = 'node check.cjs';
/** A queue of its own: other files of tests and the program of this computer run checks at the same time. */
const QUEUE = `kermach-check-${process.pid}-close`;
const PHASE = '---\nid: f1\nstatus: идёт\n---\n# Phase\nЦель: a phase.\nПризнаки готовности:\n- [ ] one\n';
/** Writes down its run outside of the project, waits while the file `hold` is there and ends as the file `code` says. */
const CHECK = `const fs = require('fs');
fs.appendFileSync('../runs.txt', 'run\\n');
while (fs.existsSync('../hold')) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
console.log('total 1180, expected 1200');
process.exit(Number(fs.readFileSync('../code', 'utf8')));
`;
type Card = {
  status?: string;
  line?: string;
  depends?: string;
  files?: string;
  phase?: string;
  kind?: string;
  check?: string;
  created?: string;
  head?: string;
};
const cardFile = (id: string, c: Card) =>
  `---\nid: ${id}\nphase: ${c.phase ?? 'f1'}\nstatus: ${c.status ?? 'в работе'}\nkind: ${c.kind ?? 'сделать'}\nagent: claude\nmodel: sonnet\ndepends: [${c.depends ?? ''}]\nhuman: без человека\n${c.created === '' ? '' : `created: ${c.created ?? '2020-01-01 09:00'}\n`}${c.head ?? ''}${c.line === '' ? '' : `check_run: ${c.line ?? LINE}\n`}---\n# Card ${id}\nЧто сделать: one line.\nЗачем: a check.\nФайлы: \`${c.files ?? `${id}.txt`}\`.\nКак проверить: ${c.check ?? 'the command'}.\nОсобые указания: —\nЧто сделано: —\nДоказательство: —\n`;

const { rest, until } = fast;
/** Git counts whole seconds: what comes after this is not of the same one. */
const nextSecond = () => rest(1020 - (Date.now() % 1000));

const open: { stop: () => void; dir: string }[] = [];
const dirs: string[] = [];
// The checker agent comes after the check; here it is a program that does not exist, so no real agent is started.
beforeEach(() => {
  vi.stubEnv('KERMACH_GRADER', path.join(import.meta.dirname, 'no-such-checker.exe'));
  // The program looks at these every few seconds; here it looks often, so a test waits for what happens and not for the clock.
  for (const [k, ms] of Object.entries({ ...fast.CLOCKS, KERMACH_CLOSE_MS: '300' })) vi.stubEnv(k, ms);
  vi.stubEnv('KERMACH_CHECK_QUEUE', QUEUE);
  // Two starts of it that fail stop the checker for the whole process: the next test begins anew.
  Object.assign((globalThis as any).__kermachGraderHealth ?? {}, { limit: null, last: null, broken: null });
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
  vi.restoreAllMocks();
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
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-check-close-set-'));
  fs.writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ lang: 'en' }));
  require('../../dist/main/settings.js').load(data);
  fs.rmSync(data, { recursive: true, force: true });
  slowAgain = fast.quicken();
});

function start(
  cards: Record<string, Card> = { t1: {} },
  o: { code?: number; approved?: boolean; git?: boolean; phase?: string } = {},
) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-check-close-'));
  dirs.push(dir);
  const project = path.join(dir, 'shop');
  const root = path.join(project, '.kermach', 'roadmap');
  const data = path.join(dir, 'data', 'plugins-data', 'roadmap');
  fs.mkdirSync(root, { recursive: true });
  fs.mkdirSync(data, { recursive: true });
  fast.trust(project, path.join(dir, 'data'));
  fs.writeFileSync(path.join(project, 'check.cjs'), CHECK);
  fs.writeFileSync(path.join(dir, 'code'), String(o.code ?? 1));
  fs.writeFileSync(path.join(root, 'f1.md'), o.phase ?? PHASE);
  for (const [id, c] of Object.entries(cards)) fs.writeFileSync(path.join(root, `${id}.md`), cardFile(id, c));
  if (o.git) fast.gitInit(project);
  if (o.approved !== false)
    allow.approve(data, project, { id: 't0', check_run: LINE }, { line: LINE, pattern: LINE, at: '2020-01-01 09:00' });
  let bag: any = { stall: { pollSec: 0.04, firstSec: 0.04, gatherSec: 0.04 } };
  const tabs: any[] = [];
  const log: string[] = [];
  const typed: { sid: string; text: string }[] = [];
  const notes: string[] = [];
  const sent: { type: string; data: any }[] = [];
  /** While it is lost, a message to an agent waits. waiting: the tabs it still brings back after a restart. */
  const daemon = { lost: false, waiting: [] as string[], told: null as null | (() => boolean) };
  const make = () =>
    require('../../plugins/roadmap/main.js')({
      id: 'roadmap',
      project: { id: 'p1', name: 'shop', path: project },
      dataDir: data,
      log: (m: string) => log.push(m),
      settings: { get: () => structuredClone(bag), set: (v: any) => (bag = structuredClone(v)) },
      send: (type: string, data: any) => {
        sent.push({ type, data });
        return true;
      },
      readTab: async () => ({ text: '' }),
      writeTab: async (sid: string, text: string) => {
        typed.push({ sid, text });
        return { ok: true };
      },
      terminals: async () => {
        if (daemon.lost) return { error: 'lost' };
        const r = { tabs: structuredClone(tabs), waiting: [...daemon.waiting] };
        if (daemon.told?.()) daemon.told = null;
        return r;
      },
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
  let api: any = null;
  const here = { stop: () => api?.stop('test'), dir };
  open.push(here);
  const file = (id: string) => path.join(root, `${id}.md`);
  const p = {
    project,
    data,
    log,
    typed,
    notes,
    tabs,
    sent,
    daemon,
    file,
    /** What the program keeps of the card. */
    kept: (id = 't1') => rule.read(data, project, true).cards[id] ?? {},
    said: () => typed.map((x) => x.text).join(''),
    text: (id = 't1') => fs.readFileSync(file(id), 'utf8'),
    status: (id = 't1') => /^status: (.*)$/m.exec(p.text(id))![1],
    head: (key: string, id = 't1') => (new RegExp(`^${key}: (.*)$`, 'm').exec(p.text(id)) ?? ['', ''])[1],
    runs: () =>
      (fs.existsSync(path.join(dir, 'runs.txt')) ? fs.readFileSync(path.join(dir, 'runs.txt'), 'utf8') : '').split('\n')
        .length - 1,
    code: (n: number) => fs.writeFileSync(path.join(dir, 'code'), String(n)),
    /** The command goes on until it is let go. */
    hold: (on: boolean) =>
      on ? fs.writeFileSync(path.join(dir, 'hold'), '') : fs.rmSync(path.join(dir, 'hold'), { force: true }),
    /** Only the status, as an agent that forgets "closed" does it. */
    put: (status: string, id = 't1') =>
      fs.writeFileSync(
        file(id),
        p.text(id).replace(/^status: .*$/m, () => `status: ${status}`),
      ),
    /** The agent has worked: a file of the project is another one now. */
    work: (text: string) => fs.writeFileSync(path.join(project, 't1.txt'), text),
    handle: (...a: any[]): Promise<any> => api.handle(...a),
    /** The window is opened and has read the board. */
    open: async () => {
      const w = await fast.opened(make);
      api = w.api;
      await w.ready;
      await p.still();
    },
    /** Waits until nothing goes on any more; a command that is held goes on. */
    still: (ms?: number) =>
      fast.settled(
        () => [
          ...[log, typed, notes, sent, tabs].map((l) => l.length),
          p.runs(),
          ...[root, path.join(data, 'check-results')].flatMap((d) =>
            (fs.existsSync(d) ? fs.readdirSync(d) : []).map((f) => {
              const st = fs.statSync(path.join(d, f), { throwIfNoEntry: false });
              return [f, st?.mtimeMs, st?.size];
            }),
          ),
        ],
        { ms, held: fs.existsSync(path.join(dir, 'hold')) },
      ),
    shut: () => api.stop('test'),
    /** The launches as the program keeps them on the disk: close reads them there. */
    save: () => fs.writeFileSync(path.join(data, 'run-state.json'), JSON.stringify(bag)),
    set: (v: Record<string, unknown>) => (bag = { ...bag, ...v }),
    /** The launch records of the cards; with v they become these. */
    launches: (v?: Record<string, any>): Record<string, any> => {
      const [key] = Object.keys(bag.runs);
      if (v) bag.runs = { [key!]: v };
      return bag.runs[key!];
    },
    /** "Done" written into the file, past the program. */
    edit: (id = 't1', more = '') =>
      fs.writeFileSync(
        file(id),
        p
          .text(id)
          .replace(/^closed: .*\n/m, '')
          .replace(/^status: .*$/m, () => `status: готово\nclosed: ${board.stamp()}${more}`),
      ),
    /** "Done" of a card nobody has worked on here waits, and the person presses "Check" in the window. */
    press: async (id = 't1') => {
      let seen: string[] = [];
      for (let i = 0; i < 200 && !seen.length; i++) {
        seen = (await api.handle('checkState', id)).press ?? [];
        if (!seen.length) await new Promise((done) => setTimeout(done, 25));
      }
      expect(seen, `${id} waits for the press`).toEqual([expect.stringContaining(`${id}|`)]);
      expect((await api.handle('checkGo', id, seen)).error).toBeUndefined();
    },
    /** The launch of the card and "done" from its agent. */
    launch: async (id = 't1') => {
      const r = await api.handle('run', id, {});
      expect(r.error).toBeUndefined();
      await until(() => p.status(id) === 'в работе');
      await p.still();
    },
    close: (id = 't1', card = 't1', cwd = project) => {
      p.save();
      const proofs = path.join(project, '.kermach', 'proofs', id);
      fs.mkdirSync(proofs, { recursive: true });
      fs.writeFileSync(path.join(proofs, 'out.txt'), 'seen\n');
      fs.writeFileSync(path.join(proofs, board.CHECKLIST), `- one line — .kermach/proofs/${id}/out.txt\n`);
      const proof = `.kermach/proofs/${id}/out.txt`;
      return p.cli(['close', id, '--done', 'the line is there', '--proof', proof, '--tested', 'настоящая'], card, cwd);
    },
    /** kermach roadmap … */
    cli: (args: string[], card = '', cwd = project) =>
      new Promise<{ code: number; out: string }>((done) => {
        const env = guard.scrub(process.env);
        for (const k of Object.keys(env)) if (/^(KERMACH|TERMINALUS)_/.test(k)) delete env[k];
        delete env.ELECTRON_RUN_AS_NODE;
        const c = spawn(process.execPath, [CLI, 'roadmap', ...args], {
          cwd,
          windowsHide: true,
          env: guard.childOptions({
            ...env,
            KERMACH_PIPE: guard.mintPipe('test'),
            KERMACH_DATA: path.join(dir, 'data'),
            KERMACH_CHECK_QUEUE: QUEUE,
            ...fast.helperEnv(),
            APPDATA: path.join(dir, 'appdata'),
            ...(card ? { KERMACH_CARD: card } : {}),
          }),
        });
        let out = '';
        c.stdout.on('data', (d) => (out += d));
        c.stderr.on('data', (d) => (out += d));
        c.on('close', (code) => done({ code: code ?? -1, out }));
      }),
  };
  return p;
}
type Plugin = ReturnType<typeof start>;

/** The job of a card that was sent from here has run here and passed, in this copy, as the runner of credits leaves it. */
function jobPassed(p: Plugin, id: string, at: { copy?: string; branch?: string } = {}) {
  credits.patchHead(path.join(p.project, credits.DIR, `${id}.md`), {
    status: 'прошло',
    result: 'прошло',
    closed: board.stamp(),
    ...at,
  });
  expect(origin.ran(p.project, path.join(p.data, '..', '..'), id, { ok: true, copy: at.copy ?? '' })).toBe('');
}

/** The ways "done" comes, each to its end. */
const WAYS: [way: string, cards: Record<string, Card>, done: (p: Plugin) => Promise<unknown>][] = [
  ['kermach roadmap close', { t1: {} }, (p) => p.close()],
  [
    'an agent that edits the file',
    { t1: { status: 'в очереди' } },
    async (p) => {
      await p.open();
      await p.launch();
      p.edit();
    },
  ],
  [
    'an edit of the file, with no agent of the program, and the press of the person',
    { t1: {} },
    async (p) => {
      await p.open();
      p.edit();
      await p.still();
      expect([p.status(), p.runs()], 'nothing starts before the press').toEqual(['готово', 0]);
      await p.press();
    },
  ],
  [
    'a job on credits that says "passed"',
    { t1: { status: 'в очереди' } },
    async (p) => {
      await p.open();
      const r = await p.handle('creditsSend', 't1');
      expect(r.error).toBeUndefined();
      jobPassed(p, r.id);
      p.shut();
      await p.open();
    },
  ],
];

describe('"done" and the check command of the card', { timeout: 60000 }, () => {
  describe.each(WAYS)('%s', (_way, cards, done) => {
    it('a red check does not leave the card done', async () => {
      fast.powershell(true);
      const p = start(cards);
      await done(p);
      await until(() => p.runs() > 0 && p.status() !== 'готово');
      await p.still();
      expect(p.status(), 'the card is left done').not.toBe('готово');
      expect(p.runs(), 'the command was run').toBe(1);
      expect(p.head('check_result')).toMatch(/^не прошла, код 1 — \d{4}-\d\d-\d\d \d\d:\d\d$/);
    });
    it('a green check leaves it done and is not made twice', async () => {
      const p = start(cards, { code: 0 });
      await done(p);
      await until(() => p.head('check_result'));
      await p.still();
      expect(p.status()).toBe('готово');
      expect(p.runs()).toBe(1);
      expect(p.head('check_result')).toMatch(/^прошла — \d{4}-/);
    });
  });

  it('the person may close it in the window with a red check, and the card says so', async () => {
    const p = start();
    await p.open();
    expect((await p.handle('update', 't1', { status: 'готово' })).error).toBeUndefined();
    await p.still();
    expect((await p.handle('board')).cards[0].grading, 'nothing is being checked').toBeFalsy();
    expect(p.status()).toBe('готово');
    expect(p.head('check_result')).toMatch(/^закрыто человеком без проверки — \d{4}-/);
    expect(p.runs()).toBe(0);
    p.shut();
    await p.open();
    expect(p.status()).toBe('готово');
  });

  it('a card without a command goes as before', async () => {
    const p = start({ t1: { line: '' }, t2: { line: '' } });
    expect((await p.close()).code).toBe(0);
    await p.open();
    p.edit('t2');
    await p.still();
    expect([p.status('t1'), p.status('t2')]).toEqual(['готово', 'готово']);
    expect(p.runs()).toBe(0);
    expect(p.text('t1') + p.text('t2')).not.toContain('check_result');
  });
});

/** The check says more than is kept: first one line, then many, then the last one. */
const LONG_CHECK = CHECK.replace(
  "console.log('total",
  "console.log('the first line'); for (let i = 0; i < 400; i++) console.log('one more line ' + i); console.log('total",
);

describe('what the agent hears', { timeout: 60000 }, () => {
  it('close: the end of the output, and the card stays in work', async () => {
    const p = start();
    fs.writeFileSync(path.join(p.project, 'check.cjs'), LONG_CHECK);
    const r = await p.close();
    expect(r.code).toBe(4);
    expect(r.out).toContain('total 1180, expected 1200');
    expect(r.out).not.toContain('the first line');
    expect(p.status()).toBe('в работе');
  });

  it('the window: the end of the output goes into the tab, and the card is in work again', async () => {
    const p = start({ t1: { status: 'в очереди' } });
    fs.writeFileSync(path.join(p.project, 'check.cjs'), LONG_CHECK);
    await p.open();
    await p.launch();
    p.edit();
    await until(() => p.status() === 'в работе');
    expect(p.status()).toBe('в работе');
    const said = p.typed.map((x) => x.text).join('');
    expect(said).toContain('total 1180, expected 1200');
    expect(said).not.toContain('the first line');
    expect(p.typed.every((x) => x.sid === p.tabs[0].sid)).toBe(true);
  });

  it('the third red check in a row gives the card to the person', async () => {
    const p = start();
    for (const want of ['в работе', 'в работе', 'ждёт ответа']) {
      p.work(want + p.runs());
      const r = await p.close();
      expect(r.code).toBe(4);
      expect(p.status()).toBe(want);
    }
    expect(p.runs()).toBe(3);
    // The person has sent it back to work: the count begins anew.
    p.put('в работе');
    p.work('after the person');
    await p.close();
    expect([p.status(), p.kept().fails]).toEqual(['в работе', 1]);
  });

  it('the same files give the same answer without a second run, and it counts', async () => {
    const p = start({ t1: {} }, { git: true });
    for (const want of ['в работе', 'в работе', 'ждёт ответа']) {
      const r = await p.close();
      expect(r.out).toContain('total 1180, expected 1200');
      expect(p.status()).toBe(want);
    }
    expect(p.runs()).toBe(1);
    p.work('another line');
    p.code(0);
    expect((await p.close()).code).toBe(0);
    expect(p.runs()).toBe(2);
    expect(p.status()).toBe('готово');
  });

  it('what git does not follow counts as a change too: a build may be what was missing', async () => {
    const p = start({ t1: {} }, { git: true });
    fs.writeFileSync(path.join(p.project, '.gitignore'), 'dist/\n');
    fs.mkdirSync(path.join(p.project, 'dist'));
    await p.close();
    fs.writeFileSync(path.join(p.project, 'dist', 'app.js'), '1\n');
    p.code(0);
    expect((await p.close()).code).toBe(0);
    expect(p.runs()).toBe(2);
  });

  it.each([
    ['red', 1, 0, 'готово'],
    ['green', 0, 1, 'в работе'],
  ])(
    'a script of the check that lies in .kermach/proofs is one of the files: %s before',
    async (_was, one, two, st) => {
      const line = 'node .kermach/proofs/t1/check.cjs';
      const p = start({ t1: { line } }, { git: true });
      const script = path.join(p.project, '.kermach', 'proofs', 't1', 'check.cjs');
      const says = (code: number) => fs.writeFileSync(script, `process.exit(${code});`);
      fs.mkdirSync(path.dirname(script), { recursive: true });
      says(one);
      allow.approve(p.data, p.project, { id: 't0', check_run: line }, { line, pattern: line, at: '2020-01-01 09:00' });
      expect((await p.close()).code).toBe(one ? 4 : 0);
      p.put('в работе');
      says(two);
      const r = await p.close();
      expect(r.out).not.toContain('Файлы с прошлой проверки не менялись');
      expect([r.code, p.status()]).toEqual([two ? 4 : 0, st]);
    },
  );

  it.each([
    ['followed by git', ''],
    ['ignored by git', '.kermach/\n'],
  ])('what the program itself writes into .kermach is not one of them: %s', async (_how, ignore) => {
    const p = start({ t1: {} }, { git: true });
    fs.writeFileSync(path.join(p.project, '.gitignore'), ignore);
    const put = (name: string, text: string) => {
      const file = path.join(p.project, '.kermach', name);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, text);
    };
    put('proofs/t1/check.cjs', 'one');
    const was = await rule.printOf(p.project);
    expect(was).not.toBe('');
    for (const n of ['roadmap/t7.md', 'grades/t1.md', 'reports/f1.md', 'runs/a.log', 'prompts/t1.md', 'waves/w.json'])
      put(n, 'x');
    for (const n of ['codemap/map.jsonl', 'credits/c1.log']) put(n, 'x');
    expect(await rule.printOf(p.project)).toBe(was);
    put('proofs/t1/check.cjs', 'another');
    expect(await rule.printOf(p.project)).not.toBe(was);
  });
});

describe('a result cannot be written by hand', { timeout: 60000 }, () => {
  it('check_result in the card says nothing to the program', async () => {
    const p = start();
    await p.open();
    p.edit('t1', '\ncheck_result: прошла — 2026-12-26 10:00');
    await p.press();
    await until(() => p.status() !== 'готово');
    expect(p.status()).not.toBe('готово');
    expect(p.head('check_result')).toMatch(/^не прошла/);
  });

  it.each([
    ['changed', (t: string) => t.replace(LINE, 'node --version')],
    ['taken out', (t: string) => t.replace(`check_run: ${LINE}\n`, '')],
  ])('a command the agent has %s is not run, the card waits for the person', async (_how, spoil) => {
    const p = start({ t1: { status: 'в очереди' } }, { code: 0 });
    await p.open();
    await p.launch();
    fs.writeFileSync(p.file('t1'), spoil(p.text()));
    // The window sees the card without its command before "done" comes.
    await p.still();
    p.edit();
    await until(() => p.status() === 'ждёт ответа');
    expect(p.status()).toBe('ждёт ответа');
    expect(p.runs()).toBe(0);
    expect((await p.close()).code).toBe(4);
    expect(p.runs()).toBe(0);
  });

  it('a command taken out of a card the program has not started: close asks the person', async () => {
    const p = start({ t1: {} }, { code: 0 });
    await p.open();
    fs.writeFileSync(p.file('t1'), p.text().replace(`check_run: ${LINE}\n`, ''));
    await p.still();
    expect((await p.close()).code).toBe(4);
    await until(() => p.status() === 'ждёт ответа');
    expect(p.status()).toBe('ждёт ответа');
    expect(p.head('check_result')).toMatch(
      /^не проверено: команды проверки в карте нет, а раньше под этим номером была: node check\.cjs/,
    );
    expect(p.log.join('\n')).not.toContain('команда проверки прошла');
    expect((await p.handle('update', 't1', { status: 'готово' })).error).toBeUndefined();
    await p.still();
    expect(p.status(), 'the person may close it').toBe('готово');
  });

  it('a command taken out with the consent of the person asks no more', async () => {
    const p = start({ t1: { status: 'в очереди' } });
    await p.open();
    await p.launch();
    fs.writeFileSync(p.file('t1'), p.text().replace(`check_run: ${LINE}\n`, ''));
    await p.still();
    expect((await p.close()).code).toBe(4);
    expect(p.status()).toBe('ждёт ответа');
    expect((await p.handle('checkAllow', 't1', { line: '', pattern: '' })).st).toBe('none');
    const r = await p.close();
    expect(r.code, r.out).toBe(0);
    await p.still();
    expect([p.status(), p.runs()]).toEqual(['готово', 0]);
  });

  it('a command taken out before the start of the card asks nobody', async () => {
    const p = start({ t1: { status: 'в очереди' } });
    await p.open();
    fs.writeFileSync(p.file('t1'), p.text().replace(`check_run: ${LINE}\n`, ''));
    await p.still();
    p.put('в работе');
    await p.still();
    p.edit();
    await p.still();
    expect([p.status(), p.runs()]).toEqual(['готово', 0]);
    expect(p.log.join('\n')).not.toContain('команда проверки прошла');
  });

  it('results that cannot be read are said in the log', async () => {
    const p = start();
    await p.open();
    p.shut();
    const dir = path.join(p.data, 'check-results');
    for (const f of fs.readdirSync(dir)) fs.writeFileSync(path.join(dir, f), '{"proj');
    await p.open();
    expect(p.log.filter((l) => l.includes('итоги проверок не читаются'))).toHaveLength(1);
  });

  it('a command nobody has approved is not run, and after the consent the card is checked and done', async () => {
    fast.powershell(true);
    const p = start({ t1: { status: 'в очереди' } }, { code: 0, approved: false });
    await p.open();
    await p.launch();
    p.edit();
    await until(() => p.status() === 'ждёт ответа');
    expect(p.status()).toBe('ждёт ответа');
    expect(p.runs()).toBe(0);
    const v = await p.handle('checkAllow', 't1', { line: LINE, pattern: LINE });
    expect(v.st).toBe('ok');
    await until(() => p.runs() === 1 && p.status() === 'готово' && p.head('check_result').startsWith('прошла'));
    expect(p.status()).toBe('готово');
    expect(p.runs()).toBe(1);
  });
});

describe('the window and the others', { timeout: 60000 }, () => {
  it('what close has checked the window does not check again', async () => {
    const p = start({ t1: {} }, { code: 0 });
    await p.open();
    const r = await p.close();
    expect(r.code, r.out).toBe(0);
    // The window looks at the board again: with nothing left to judge it does not watch it by itself.
    await p.handle('board');
    await p.still();
    expect(p.status()).toBe('готово');
    expect(p.runs()).toBe(1);
    expect((await p.handle('board')).cards[0].grading).toBeFalsy();
  });

  it('a card that is done and is closed once more stays done for the window while close checks it', async () => {
    const p = start({ t1: {} }, { code: 0 });
    await p.open();
    expect((await p.close()).code).toBe(0);
    p.hold(true);
    const again = p.close();
    await until(() => p.runs() === 2);
    expect((await p.handle('board')).cards[0].grading).toBeFalsy();
    p.hold(false);
    expect((await again).code).toBe(0);
    await p.still();
    expect([p.status(), p.runs()]).toEqual(['готово', 2]);
  });

  it('a card that has passed, was taken back into work and is done again is checked again', async () => {
    const p = start({ t1: {} }, { code: 0 });
    await p.open();
    expect((await p.close()).code).toBe(0);
    await p.still();
    fs.writeFileSync(
      p.file('t1'),
      p
        .text()
        .replace(/^closed: .*\n/m, '')
        .replace(/^status: .*$/m, 'status: в работе'),
    );
    await p.still();
    p.code(1);
    p.edit('t1', ' (2)');
    await p.press();
    await until(() => p.status() !== 'готово');
    expect(p.status()).not.toBe('готово');
  });

  it('a card made while the window is open is checked too', async () => {
    const p = start({ t1: { line: '' } });
    await p.open();
    fs.writeFileSync(p.file('t2'), cardFile('t2', {}));
    await p.still();
    p.edit('t2');
    await p.press('t2');
    await until(() => p.status('t2') !== 'готово');
    expect(p.status('t2')).not.toBe('готово');
  });

  it('a card that became done while the window was closed is checked after the press', async () => {
    const p = start();
    await p.open();
    p.shut();
    p.edit();
    await p.open();
    await p.press();
    await until(() => p.status() !== 'готово');
    expect(p.status()).not.toBe('готово');
  });

  it('a new card that became done while the window was closed is checked by an approved command after the press', async () => {
    const p = start();
    await p.open();
    p.shut();
    fs.writeFileSync(
      p.file('t2'),
      cardFile('t2', { status: 'готово', created: board.stamp(), head: `closed: ${board.stamp()}\n` }),
    );
    await p.open();
    await p.press('t2');
    await until(() => p.runs() > 0 && p.status('t2') !== 'готово');
    expect([p.status('t2'), p.runs()]).toEqual(['ждёт ответа', 1]);
  });

  it('a check that waits for another one does not go if its consent is taken back meanwhile', async () => {
    const p = start({ t1: { status: 'в очереди' }, t2: { status: 'в очереди' } });
    await p.open();
    p.put('в работе', 't1');
    await p.launch('t2');
    p.hold(true);
    p.edit('t1');
    await p.press('t1');
    await until(() => p.runs() === 1);
    p.edit('t2');
    await until(() => p.log.some((l) => l.includes('t2: проверка ждёт')));
    expect((await p.handle('checkForget', 't2')).st).toBe('new');
    p.hold(false);
    await until(() => p.status('t2') === 'ждёт ответа');
    expect([p.status('t2'), p.runs()]).toEqual(['ждёт ответа', 1]);
    expect(p.head('check_result', 't2')).toMatch(/^не проверено: команда проверки не утверждена/);
  });

  it('a command the person has corrected in the window is not one the agent has changed', async () => {
    const p = start({ t1: { status: 'в очереди' } });
    await p.open();
    await p.launch();
    expect((await p.handle('update', 't1', { check_run: 'node other.cjs' })).error).toBeUndefined();
    expect(await p.handle('checkState', 't1')).toMatchObject({ st: 'new', line: 'node other.cjs' });
    // The agent has another one in mind. It has another length: of two texts of one size written in one moment the board knows the first.
    fs.writeFileSync(p.file('t1'), p.text().replace('node other.cjs', 'node the-third.cjs'));
    await p.still();
    expect((await p.handle('update', 't1', { check_run: 'node the-third.cjs', complexity: '' })).error).toBeUndefined();
    expect(await p.handle('checkState', 't1')).toMatchObject({ st: 'changed', was: 'node other.cjs' });
  });

  it('another command the person writes into a card that has passed: it is asked about as a new one', async () => {
    const p = start({ t1: { status: 'в очереди' } }, { code: 0 });
    await p.open();
    await p.launch();
    p.edit();
    await until(() => p.head('check_result').startsWith('прошла'));
    // It has another length: of two texts of one size written in one moment the board knows the first.
    expect((await p.handle('update', 't1', { check_run: 'node another.cjs' })).error).toBeUndefined();
    await until(() => p.status() === 'ждёт ответа');
    expect(p.status()).toBe('ждёт ответа');
    expect(p.head('check_result')).toMatch(/^не проверено: команда проверки не утверждена: node another.cjs/);
    expect(p.runs()).toBe(1);
  });

  it('cards done before this program has seen them are left alone', async () => {
    const p = start({ t1: { status: 'готово' } }, { approved: false });
    const was = p.text();
    await p.open();
    await p.still();
    expect(p.text()).toBe(was);
    expect(p.runs()).toBe(0);
  });

  it('a wave does not start what depends on a card whose check is red', async () => {
    const p = start({ t1: {}, t2: { status: 'в очереди', depends: 't1' } });
    await p.open();
    let w = await p.handle('wave', 'f1', 'all', []);
    if (w.error) w = await p.handle('waveForce', 'f1');
    expect(w.error).toBeUndefined();
    p.edit('t1');
    await p.press('t1');
    await until(() => p.status('t1') !== 'готово');
    await p.still();
    expect(p.status('t2')).toBe('в очереди');
    expect(p.tabs).toEqual([]);
  });

  it('close gives the card to the person, and the agent at work in its tab does not take it back', async () => {
    const p = start({ t1: { status: 'в очереди' } });
    await p.open();
    await p.launch();
    for (let i = 0; i < 3; i++) await p.close();
    await p.still();
    expect(p.status()).toBe('ждёт ответа');
    p.edit();
    await until(() => p.runs() === 4);
    expect(p.runs(), 'the person has answered, and the card is checked again').toBe(4);
  });

  it('the third red check in the window gives the card to the person', async () => {
    const p = start({ t1: { status: 'в очереди' } });
    await p.open();
    await p.launch();
    for (const want of ['в работе', 'в работе', 'ждёт ответа']) {
      const closed = `2026-12-26 10:0${p.runs()}`;
      fs.writeFileSync(
        p.file('t1'),
        p
          .text()
          .replace(/^closed: .*\n/m, '')
          .replace(/^status: .*$/m, `status: готово\nclosed: ${closed}`),
      );
      await until(() => p.status() !== 'готово');
      expect(p.status()).toBe(want);
      await p.still();
    }
    expect(p.runs()).toBe(3);
    expect(p.typed.filter((x) => x.text.includes('t1:'))).toHaveLength(2);
  });

  it('close in a copy of the project checks the files of the copy, by the consent for the project', async () => {
    fast.powershell(true);
    const p = start({ t1: {} }, { git: true });
    const copy = path.join(path.dirname(p.project), 'copy');
    const git = (...a: string[]) =>
      execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: p.project, stdio: 'ignore' });
    git('add', '-A');
    git('commit', '-qm', 'one');
    git('worktree', 'add', '-q', copy);
    fast.trust(copy, path.join(path.dirname(p.project), 'data'));
    await p.open();
    expect((await p.close('t1', 't1', copy)).code).toBe(4);
    expect(p.status()).toBe('в работе');
    fs.writeFileSync(path.join(copy, 'check.cjs'), CHECK.replace(/process\.exit.*/, 'process.exit(0);'));
    const r = await p.close('t1', 't1', copy);
    expect(r.code, r.out).toBe(0);
    await p.still();
    expect(p.status(), 'the window does not check the project instead').toBe('готово');
    expect(p.runs()).toBe(2);
  });

  it('close in a copy: what was accepted there before does not count while the command runs', async () => {
    const p = start({ t1: {} }, { git: true });
    const copy = path.join(path.dirname(p.project), 'copy');
    const git = (...a: string[]) =>
      execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: p.project, stdio: 'ignore' });
    git('add', '-A');
    git('commit', '-qm', 'one');
    git('worktree', 'add', '-q', copy);
    fast.trust(copy, path.join(path.dirname(p.project), 'data'));
    const closed = '2026-12-01 10:00';
    const c = { id: 't1', check_run: LINE, closed };
    rule.accept(p.data, copy, c, closed, 'program');
    // It was taken back into work there, only by its status.
    const file = path.join(copy, '.kermach', 'roadmap', 't1.md');
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/^status: .*$/m, `$&\nclosed: ${closed}`));
    expect(rule.accepted(rule.read(p.data, copy, true).cards.t1, c)).toBe(true);
    p.hold(true);
    const end = p.close('t1', 't1', copy);
    await until(() => p.runs() === 1);
    const kept = rule.read(p.data, copy, true).cards.t1;
    p.hold(false);
    await end;
    expect(rule.accepted(kept, c)).toBe(false);
  });

  it('the order of a phase of the main session does not go on past a card that is not checked', async () => {
    const p = start({ t1: {}, t2: { status: 'в очереди', depends: 't1' } }, { git: true });
    const copy = path.join(path.dirname(p.project), 'copy');
    const git = (...a: string[]) =>
      execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: p.project, stdio: 'ignore' });
    await p.open();
    p.shut();
    p.edit();
    git('add', '-A');
    git('commit', '-qm', 'one');
    git('worktree', 'add', '-q', copy);
    fast.trust(copy, path.join(path.dirname(p.project), 'data'));
    for (const cwd of [p.project, copy]) {
      const r = await p.cli(['solo', 'f1'], '', cwd);
      expect(r.code, r.out).toBe(0);
      expect(r.out).toContain('t1 — готово');
      expect(r.out).not.toContain('Следующая: t2');
    }
    // Checked by the command of the main session: t2 is the next one.
    p.code(0);
    fs.writeFileSync(p.file('t1'), p.text().replace(/^status: .*$/m, 'status: в работе'));
    expect((await p.close('t1', '')).code).toBe(0);
    expect((await p.cli(['solo', 'f1'])).out).toContain('Следующая: t2');
  });

  it('what has passed in the copy of a job on credits is not run again on the same files', async () => {
    const p = start({ t1: { status: 'в очереди' } }, { git: true });
    const copy = path.join(path.dirname(p.project), 'copy');
    const git = (...a: string[]) =>
      execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: p.project, stdio: 'ignore' });
    git('add', 'check.cjs');
    git('commit', '-qm', 'one');
    const branch = 'kermach/credits-c1';
    git('worktree', 'add', '-q', '-b', branch, copy);
    fast.trust(copy, path.join(path.dirname(p.project), 'data'));
    fs.writeFileSync(path.join(copy, 't1.txt'), 'the work\n');
    await p.open();
    const { id } = await p.handle('creditsSend', 't1');
    rule.passed(p.data, p.project, 't1', LINE, await rule.printOf(copy));
    jobPassed(p, id, { copy, branch });
    p.shut();
    await p.open();
    await until(() => p.head('check_result'));
    expect(p.head('check_result')).toMatch(/^прошла/);
    expect([p.status(), p.runs()]).toEqual(['готово', 0]);
  });

  it('a red check beside a card in work is made once more after that card', async () => {
    const p = start({ t1: { status: 'в очереди' }, t2: { status: 'в очереди' } });
    await p.open();
    await p.launch('t1');
    await p.launch('t2');
    p.edit('t1');
    await until(() => p.runs() === 1);
    await p.still();
    expect(p.runs()).toBe(1);
    expect(p.typed).toEqual([]);
    expect((await p.handle('board')).cards.find((c: any) => c.id === 't1').grading).toBe(true);
    expect((await p.handle('accept', 'f1')).text).toContain('t1 [идёт команда проверки]');
    p.code(0);
    p.edit('t2');
    await until(() => p.runs() >= 2 && p.head('check_result').startsWith('прошла'));
    expect(p.status('t1')).toBe('готово');
    expect(p.head('check_result')).toMatch(/^прошла/);
  });
});

/** A copy of the project (a work tree) with everything that lies in the project now. */
function copyOf(p: Plugin) {
  const copy = path.join(path.dirname(p.project), 'copy');
  const git = (...a: string[]) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: p.project, stdio: 'ignore' });
  git('add', '-A');
  git('commit', '-qm', 'one');
  git('worktree', 'add', '-q', copy);
  fast.trust(copy, path.join(path.dirname(p.project), 'data'));
  return copy;
}
const GREEN_CHECK = CHECK.replace(/process\.exit.*/, 'process.exit(0);');

describe('red checks in a row', { timeout: 60000 }, () => {
  it.each([
    ['without "closed"', ''],
    ['with the "closed" of the first time', 'closed: 2026-12-25 10:00\n'],
  ])('an agent that only writes "done", %s, is stopped after the third one', async (_how, head) => {
    const p = start({ t1: { status: 'в очереди', head } });
    await p.open();
    await p.launch();
    for (const want of ['в работе', 'в работе', 'ждёт ответа']) {
      p.work(want + p.runs());
      p.put('готово');
      await until(() => p.status() !== 'готово');
      expect(p.status()).toBe(want);
      await p.still();
    }
    expect(p.runs()).toBe(3);
    expect(p.said()).toContain('раз 1 из 3');
    expect(p.said()).toContain('раз 2 из 3');
  });

  it('close and then "done" in the file with the same "closed" are two', async () => {
    const p = start({ t1: { status: 'в очереди', head: 'closed: 2026-12-25 10:00\n' } });
    await p.open();
    await p.launch();
    await p.close();
    await p.still();
    p.put('готово');
    await until(() => p.status() !== 'готово');
    expect(p.kept().fails).toBe(2);
  });

  it('a window that was closed before the agent was told counts the same "done" once', async () => {
    const p = start({ t1: { status: 'в очереди' } });
    await p.open();
    await p.launch();
    p.hold(true);
    p.edit();
    await until(() => p.runs() === 1);
    p.daemon.lost = true;
    p.hold(false);
    // Without git the files have no print, so the second window runs the command again.
    await until(() => p.kept().fails === 1);
    await p.still();
    expect(p.status()).toBe('готово');
    p.shut();
    p.daemon.lost = false;
    await p.open();
    await until(() => p.status() !== 'готово');
    expect(p.status()).toBe('в работе');
    expect(p.runs()).toBe(2);
    expect(p.said()).toContain('раз 1 из 3');
  });

  it('a new launch of the agent counts from the beginning', async () => {
    const p = start();
    const card = { id: 't1', status: 'в работе', closed: '', check_run: LINE, check_heavy: false };
    const once = async (launched: number) =>
      (await rule.settle({ dataDir: p.data, project: p.project, card, launched })).n;
    expect([await once(1), await once(1), await once(2)]).toEqual([1, 2, 1]);
  });
});

describe('a card that close has returned', { timeout: 60000 }, () => {
  it.each([
    ['made long ago', '2020-01-01 09:00', true, 'в работе'],
    ['with no time of its own', '', true, 'в работе'],
    ['whose command nobody has approved', '2020-01-01 09:00', false, 'ждёт ответа'],
  ])('%s is not taken as done, though no window has seen it before', async (_what, created, approved, back) => {
    const p = start({ t1: { created } }, { approved });
    expect((await p.close()).code).toBe(4);
    expect(p.status()).toBe(back);
    p.edit();
    expect((await p.cli(['solo', 'f1'])).out).not.toContain('Все карты фазы готовы: предложи');
    expect((await p.cli(['accept', 'f1'])).out).toContain('карт готово 0 из 1');
    await p.open();
    if (!approved) {
      // It is not a card of this window: the board alone says what it waits for.
      const chk = async () => (await p.handle('board')).cards[0].chk;
      await until(async () => (await chk()) === 'ask');
      expect([await chk(), p.runs()]).toEqual(['ask', 0]);
      return;
    }
    await p.press();
    await until(() => p.status() !== 'готово');
    expect(p.status()).not.toBe('готово');
  });

  it.each([
    ['passed before', false, false],
    ['was closed by the person before', true, false],
    ['is still marked done when close is called', false, true],
  ])('and that %s is not done by the word "done" alone, with no window open', async (_what, person, done) => {
    const p = start({ t1: {}, t2: { status: 'в очереди', depends: 't1' } }, { code: 0 });
    if (person) {
      await p.open();
      await p.handle('update', 't1', { status: 'готово' });
      p.shut();
    } else expect((await p.close()).code).toBe(0);
    p.code(1);
    p.work('broken');
    if (!done) p.put('в работе');
    expect((await p.close()).code).toBe(4);
    expect(p.status()).toBe('в работе');
    // Only the status: "closed" is the one of the first time.
    p.put('готово');
    expect((await p.cli(['status'])).out).toContain('0/2 готово');
    await p.open();
    await p.press();
    await until(() => p.status() !== 'готово');
    expect(p.status()).not.toBe('готово');
  });

  it('is not done while the command of close still runs, though it has passed before', async () => {
    const p = start({ t1: {} }, { code: 0 });
    expect((await p.close()).code).toBe(0);
    p.put('в работе');
    p.hold(true);
    const again = p.close();
    await until(() => p.runs() === 2);
    p.put('готово');
    expect((await p.cli(['status'])).out).toContain('0/1 готово');
    p.hold(false);
    expect((await again).code).toBe(0);
    expect((await p.cli(['status'])).out).toContain('1/1 готово');
  });

  it('for the consent of the person goes on after the consent, with the report of the agent', async () => {
    const p = start({ t1: { status: 'в очереди' } }, { code: 0, approved: false });
    await p.open();
    await p.launch();
    const r = await p.close();
    expect(r.code).toBe(4);
    await p.still();
    expect([p.status(), p.runs()]).toEqual(['ждёт ответа', 0]);
    expect((await p.handle('checkAllow', 't1', { line: LINE, pattern: LINE })).st).toBe('ok');
    await until(() => p.head('check_result').startsWith('прошла'));
    expect(p.head('check_result')).toMatch(/^прошла/);
    expect([p.status(), p.runs()]).toEqual(['готово', 1]);
    expect(p.head('closed')).toMatch(/^\d{4}-/);
    expect(p.text()).toContain('the line is there');
    expect(p.head('tested')).toBe('настоящая');
  });

  it('one consent is enough for all cards that wait for it', async () => {
    const p = start({ t1: {}, t2: {} }, { code: 0, approved: false });
    await p.open();
    await p.close('t1', 't1');
    await p.close('t2', 't2');
    await p.still();
    expect([p.status('t1'), p.status('t2')]).toEqual(['ждёт ответа', 'ждёт ответа']);
    await p.handle('checkAllow', 't1', { line: LINE, pattern: LINE });
    await until(() => ['t1', 't2'].every((id) => p.head('check_result', id).startsWith('прошла')));
    expect([p.status('t1'), p.status('t2')]).toEqual(['готово', 'готово']);
  });

  it('from a copy of the project is checked in the copy after the consent', async () => {
    const p = start({ t1: {} }, { git: true, approved: false });
    const copy = copyOf(p);
    fs.writeFileSync(path.join(copy, 'check.cjs'), GREEN_CHECK);
    await p.open();
    expect((await p.close('t1', 't1', copy)).code).toBe(4);
    await p.still();
    await p.handle('checkAllow', 't1', { line: LINE, pattern: LINE });
    await until(() => p.head('check_result').startsWith('прошла') || p.runs() > 0);
    await p.still();
    expect(p.head('check_result')).toMatch(/^прошла/);
    expect(p.status()).toBe('готово');
  });
});

describe('the word of the person', { timeout: 60000 }, () => {
  it('stays when the agent closes the card after it', async () => {
    const p = start({ t1: { status: 'в очереди' } });
    await p.open();
    await p.launch();
    await p.handle('update', 't1', { status: 'готово' });
    const said = p.head('check_result');
    expect(said).toMatch(/^закрыто человеком без проверки/);
    const r = await p.close();
    expect(r.code, r.out).toBe(0);
    expect(r.out).toContain('уже закрыл человек');
    await p.still();
    expect([p.status(), p.head('check_result'), p.runs()]).toEqual(['готово', said, 0]);
    expect(p.text(), 'the report of the agent is kept').toContain('the line is there');
  });

  it('stays when it comes while the check of the agent goes on', async () => {
    const p = start({ t1: { status: 'в очереди' } });
    await p.open();
    await p.launch();
    p.hold(true);
    const closing = p.close();
    await until(() => p.runs() === 1);
    await p.handle('update', 't1', { status: 'готово' });
    p.hold(false);
    const r = await closing;
    expect(r.code, r.out).toBe(0);
    expect(r.out).toContain('уже закрыл человек');
    await p.still();
    expect(p.status()).toBe('готово');
    expect(p.head('check_result')).toMatch(/^закрыто человеком без проверки/);
  });

  it('stays when the agent writes its own "done" over it, until the card is taken back into work', async () => {
    const p = start({ t1: { status: 'в очереди' } });
    await p.open();
    await p.launch();
    await p.handle('update', 't1', { status: 'готово' });
    await p.still();
    const done = p.text().replace(/^closed: .*$/m, 'closed: 2030-01-01 10:00');
    fs.writeFileSync(p.file('t1'), done);
    await p.still();
    expect([p.status(), p.runs()]).toEqual(['готово', 0]);
    p.put('в работе');
    await p.still();
    p.put('готово');
    await p.press();
    await until(() => p.status() !== 'готово');
    expect(p.status()).not.toBe('готово');
    expect(p.runs()).toBe(1);
  });

  it('stays when the agent writes its own "done" right after git has brought the one of the person back', () => {
    const closed = '2026-12-01 10:00';
    const p = start({ t1: { status: 'готово', head: `closed: ${closed}\n` } });
    rule.patch(p.data, p.project, 't1', () => ({
      open: LINE,
      past: [{ by: 'person', line: LINE, closed, at: closed }],
    }));
    const w = watch({
      dataDir: p.data,
      project: p.project,
      retryMs: 100,
      tellMs: 100,
      typedMs: 100,
      log: () => {},
      stopped: () => false,
      sync: () => {},
      changed: () => {},
      runs: () => ({}),
      solos: () => ({}),
      card: (id: string) => board.oneCard(p.project, id),
    });
    w.pass(board.read(p.project));
    const other = '2030-01-01 10:00';
    fs.writeFileSync(p.file('t1'), `${p.text().replace(closed, other)}\n`);
    w.pass(board.read(p.project));
    w.stop();
    expect(p.kept().ok).toMatchObject({ by: 'person', closed: other });
  });

  it('is taken for a card that is being checked', async () => {
    const p = start({ t1: { status: 'в очереди' } });
    await p.open();
    await p.launch();
    p.hold(true);
    p.edit();
    await until(() => p.runs() === 1);
    expect((await p.handle('update', 't1', { status: 'готово' })).error).toBeUndefined();
    p.hold(false);
    await p.still();
    expect(p.status()).toBe('готово');
    expect(p.head('check_result')).toMatch(/^закрыто человеком без проверки/);
    expect((await p.handle('board')).cards[0].grading).toBeFalsy();
    expect(p.typed).toEqual([]);
  });
});

describe('git takes a "done" away and brings it back', { timeout: 60000 }, () => {
  const gitOf =
    (p: Plugin) =>
    (...a: string[]) =>
      execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'core.autocrlf=false', ...a], {
        cwd: p.project,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim();
  /** The window reads the board as it is now. */
  const seen = async (p: Plugin) => {
    await p.handle('board');
    await p.still();
  };
  const cardsOf = (git: (...a: string[]) => string) => git('status', '--short', '--', '.kermach/roadmap');
  const commit = (git: (...a: string[]) => string, name: string) => {
    git('add', '-A');
    git('commit', '-qm', name);
  };
  /** The project under git with the cards in work, on the branch "old" too. */
  const begin = (cards: Record<string, Card> = { t1: {} }, o: { code?: number } = {}) => {
    const p = start(cards, o);
    fast.gitCommitted(p.project, 'old');
    return { p, git: gitOf(p) };
  };
  const byPerson = async (p: Plugin, more: Record<string, string> = {}) => {
    expect((await p.handle('update', 't1', { status: 'готово', ...more })).error).toBeUndefined();
    expect(p.head('check_result')).toMatch(/^закрыто человеком без проверки/);
  };

  const TRIPS: [string, Card | null, (git: (...a: string[]) => string, p: Plugin) => Promise<unknown>][] = [
    [
      'another branch and back',
      {},
      async (git, p) => {
        commit(git, 'two');
        git('checkout', '-q', 'old');
        expect(p.status()).toBe('в работе');
        await seen(p);
        git('checkout', '-q', '-');
      },
    ],
    [
      'stash and pop',
      {},
      async (git, p) => {
        git('stash', '-q');
        expect(p.status()).toBe('в работе');
        await seen(p);
        git('stash', 'pop', '-q');
      },
    ],
    [
      'a branch without the card, and back',
      null,
      async (git, p) => {
        commit(git, 'two');
        git('checkout', '-q', 'old');
        expect(fs.existsSync(p.file('t1'))).toBe(false);
        await seen(p);
        git('checkout', '-q', '-');
      },
    ],
  ];
  it.each(TRIPS)('the word of the person stays: %s', async (_how, card, trip) => {
    const { p, git } = begin(card ? { t1: card } : { t2: {} });
    await p.open();
    if (!card) {
      fs.writeFileSync(p.file('t1'), cardFile('t1', { created: board.stamp() }));
      await seen(p);
    }
    await byPerson(p);
    const was = p.text();
    await trip(git, p);
    await seen(p);
    await p.still();
    expect([p.status(), p.runs()]).toEqual(['готово', 0]);
    expect(p.text()).toBe(was);
    expect(p.kept().ok).toMatchObject({ by: 'person' });
    expect(p.typed).toEqual([]);
  });

  it('it stays through a second trip and after the window was closed on the other branch', async () => {
    const { p, git } = begin();
    await p.open();
    await byPerson(p);
    const was = p.text();
    commit(git, 'two');
    for (let i = 0; i < 2; i++) {
      git('checkout', '-q', 'old');
      await seen(p);
      p.shut();
      await p.open();
      git('checkout', '-q', '-');
      await seen(p);
    }
    await p.still();
    expect([p.text(), p.runs(), cardsOf(git)]).toEqual([was, 0, '']);
  });

  it('it stays when git writes other ends of lines than it keeps', async () => {
    const { p, git } = begin();
    git('config', 'core.autocrlf', 'true');
    // The word of the config counts here, not the one of the command line.
    const own = (...a: string[]) =>
      execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: p.project, stdio: 'ignore' });
    await p.open();
    await byPerson(p);
    own('add', '-A');
    own('commit', '-qm', 'two');
    own('checkout', '-q', 'old');
    expect(p.text()).toContain('status: в работе\r\n');
    await seen(p);
    own('checkout', '-q', '-');
    await seen(p);
    await p.still();
    expect([/^status: (.*?)\r?$/m.exec(p.text())![1], p.runs()]).toEqual(['готово', 0]);
  });

  it('it stays when an agent closes the card on the other branch meanwhile', async () => {
    const { p, git } = begin();
    await p.open();
    await byPerson(p);
    const was = p.text();
    commit(git, 'two');
    p.shut();
    git('checkout', '-q', 'old');
    expect((await p.close()).code).toBe(4);
    expect(p.runs()).toBe(1);
    git('stash', '-q', '-u');
    git('checkout', '-q', '-');
    await p.open();
    await p.still();
    expect([p.text(), p.runs()]).toEqual([was, 1]);
  });

  it('each branch has its own "done", and both stay', async () => {
    const { p, git } = begin();
    await p.open();
    await byPerson(p, { closed: '2026-12-01 10:00' });
    commit(git, 'two');
    git('checkout', '-q', 'old');
    await seen(p);
    await byPerson(p, { closed: '2026-12-02 10:00' });
    commit(git, 'three');
    for (let i = 0; i < 4; i++) {
      git('checkout', '-q', '-');
      await seen(p);
    }
    await p.still();
    expect([p.status(), p.runs(), cardsOf(git)]).toEqual(['готово', 0, '']);
  });

  it('cards the program has closed are not checked again and stay done', async () => {
    const IDS = ['t1', 't2', 't3'];
    const { p, git } = begin({ t1: {}, t2: {}, t3: {} }, { code: 0 });
    await p.open();
    for (const id of IDS) expect((await p.close(id, id)).code).toBe(0);
    await seen(p);
    commit(git, 'two');
    const runs = p.runs();
    p.code(1);
    git('checkout', '-q', 'old');
    await seen(p);
    git('checkout', '-q', '-');
    await seen(p);
    await p.still();
    expect(IDS.map((id) => p.status(id))).toEqual(['готово', 'готово', 'готово']);
    expect([p.runs(), cardsOf(git)]).toEqual([runs, '']);
  });

  /** The agent has written into the card: git does not know this text until it is committed. */
  const report = (p: Plugin) =>
    fs.writeFileSync(p.file('t1'), p.text().replace('Что сделано: —', 'Что сделано: half of it'));
  // The runs are of the checks on the other branch.
  const WRITTEN: [string, number, (git: (...a: string[]) => string, p: Plugin) => Promise<unknown>][] = [
    [
      'the window is closed',
      0,
      async (git, p) => {
        commit(git, 'two');
        p.shut();
        git('checkout', '-q', 'old');
        report(p);
        await p.open();
        await seen(p);
        commit(git, 'three');
        git('checkout', '-q', '-');
      },
    ],
    [
      'the window is open',
      0,
      async (git, p) => {
        commit(git, 'two');
        git('checkout', '-q', 'old');
        report(p);
        await seen(p);
        commit(git, 'three');
        git('checkout', '-q', '-');
      },
    ],
    [
      'close is called there',
      1,
      async (git, p) => {
        commit(git, 'two');
        p.shut();
        git('checkout', '-q', 'old');
        report(p);
        expect((await p.close()).code).toBe(4);
        commit(git, 'three');
        git('checkout', '-q', '-');
        await p.open();
      },
    ],
    [
      'the agent writes its own "done" there',
      1,
      async (git, p) => {
        commit(git, 'two');
        p.shut();
        git('checkout', '-q', 'old');
        report(p);
        p.edit();
        await p.open();
        await p.press();
        await until(() => p.runs() === 1 && p.status() !== 'готово');
        await p.still();
        commit(git, 'three');
        git('checkout', '-q', '-');
      },
    ],
    [
      'a stash',
      0,
      async (git, p) => {
        p.shut();
        git('stash', '-q');
        report(p);
        await p.open();
        await seen(p);
        git('checkout', '--', '.');
        await seen(p);
        git('stash', 'pop', '-q');
      },
    ],
    [
      'a reset to the commit before',
      0,
      async (git, p) => {
        commit(git, 'two');
        const two = git('rev-parse', 'HEAD');
        p.shut();
        git('reset', '-q', '--hard', 'old');
        report(p);
        await p.open();
        await seen(p);
        git('reset', '-q', '--hard', two);
      },
    ],
  ];
  it.each(WRITTEN)(
    'it stays when the other text of the card is changed before the program sees it: %s',
    async (_how, runs, trip) => {
      const { p, git } = begin();
      await p.open();
      await byPerson(p, { closed: '2026-12-01 10:00' });
      const was = p.text();
      await trip(git, p);
      await seen(p);
      await p.still();
      expect([p.text(), p.runs()]).toEqual([was, runs]);
      expect(p.kept().ok).toMatchObject({ by: 'person', closed: '2026-12-01 10:00' });
    },
  );

  const byHand = (t: string) => t.replace(/^closed: .*\n/m, '').replace(/^status: .*$/m, 'status: в работе');
  const RETURNS: [string, 'both' | 'done' | 'none', (t: string) => string][] = [
    ['by a hand', 'done', byHand],
    ['by a hand, and git has never had the "done"', 'none', byHand],
    ['only the status, as the program does it', 'done', (t) => t.replace(/^status: .*$/m, 'status: в работе')],
    ['only the status, and it is committed', 'both', (t) => t.replace(/^status: .*$/m, 'status: в работе')],
  ];
  it.each(RETURNS)(
    'taken back into work %s: the next "done" is checked, with the same "closed" too',
    async (_how, commits, back) => {
      const { p, git } = begin();
      await p.open();
      await byPerson(p, { closed: '2026-12-01 10:00' });
      const was = p.text();
      if (commits !== 'none') commit(git, 'two');
      fs.writeFileSync(p.file('t1'), back(was));
      report(p);
      if (commits === 'both') commit(git, 'three');
      await seen(p);
      fs.writeFileSync(p.file('t1'), was);
      await p.press();
      await until(() => p.runs() > 0 && p.status() !== 'готово');
      expect([p.status(), p.runs()]).toEqual(['ждёт ответа', 1]);
    },
  );

  it('a decision that git has not confirmed yet does not count', () => {
    const p = start({ t1: { status: 'готово', head: 'closed: 2026-12-01 10:00\n' } });
    const ok = { by: 'person', line: LINE, closed: '2026-12-01 10:00', at: '2026-12-01 10:00' };
    const c = board.oneCard(p.project, 't1');
    for (const [blobs, held] of [
      [{ blobs: ['0'.repeat(40)] }, true],
      [{}, false],
    ] as const) {
      rule.patch(p.data, p.project, 't1', () => ({ open: LINE, past: [{ ...ok, ...blobs }] }));
      expect([rule.held(p.data, p.project, c), rule.byPerson(p.data, p.project, c)]).toEqual([held, !held]);
    }
  });

  const OK = { by: 'person', line: LINE, closed: '2026-12-01 10:00', at: '2026-12-01 10:00' };
  /** The "done" of the person is committed, and the file of the card is as the branch "old" has it; HEAD has not moved, as in the middle of a checkout. */
  const taken = () => {
    const { p, git } = begin();
    const old = p.text();
    const done = old.replace('status: в работе', `status: готово\nclosed: ${OK.closed}`);
    fs.writeFileSync(p.file('t1'), done);
    commit(git, 'two');
    git('checkout', '-q', 'old', '--', '.kermach/roadmap/t1.md');
    expect(p.text()).toBe(old);
    return { p, git, done };
  };

  it('the card was read while git was still writing it: git is asked about the whole text too', async () => {
    const { p } = taken();
    rule.patch(p.data, p.project, 't1', () => ({ open: LINE, past: [{ ...OK, blobs: ['0'.repeat(40)] }] }));
    await rule.sure(p.data, p.project);
    expect(p.kept()).toEqual({ open: LINE, past: [OK] });
  });

  it('it stays too when the file of the card has zeros before its number', async () => {
    const { p, git } = begin();
    const file = path.join(path.dirname(p.file('t1')), 't001.md');
    fs.renameSync(p.file('t1'), file);
    commit(git, 'zeros');
    git('branch', '-f', 'old');
    const old = fs.readFileSync(file, 'utf8');
    fs.writeFileSync(file, old.replace('status: в работе', `status: готово\nclosed: ${OK.closed}`));
    commit(git, 'two');
    git('checkout', '-q', 'old');
    fs.writeFileSync(file, old.replace('Что сделано: —', 'Что сделано: half of it'));
    rule.patch(p.data, p.project, 't1', () => ({ open: LINE, ok: OK }));
    await p.open();
    expect(p.kept()).toEqual({ open: LINE, past: [OK] });
  });

  it('the other text is committed and the "done" is back while git is asked', async () => {
    const { p, git, done } = taken();
    fs.writeFileSync(p.file('t1'), done);
    const text = path.join(p.project, 'text.md');
    fs.writeFileSync(text, 'written on the other branch\n');
    const blobs = [git('hash-object', '--no-filters', text)];
    let cards: Record<string, any> = { t1: { open: LINE, past: [{ ...OK, blobs }] } };
    let asked = 0;
    const change = (fn: (c: typeof cards) => typeof cards) => {
      cards = { ...cards, ...fn(cards) };
      // Git has it only after the first answer.
      if (!asked++) git('hash-object', '-w', '--no-filters', text);
    };
    await checkPast.sure({ read: () => ({ cards }), change }, p.project);
    expect(cards.t1).toEqual({ open: LINE, past: [OK] });
  });

  it('a "done" that is back before git has answered waits for the answer, and its command is not run', async () => {
    const { p, git, done } = taken();
    fs.writeFileSync(p.file('t1'), done);
    const blobs = [git('rev-parse', 'old:./.kermach/roadmap/t1.md')];
    rule.patch(p.data, p.project, 't1', () => ({ open: LINE, past: [{ ...OK, blobs }] }));
    const r = await rule.settle({ dataDir: p.data, project: p.project, card: board.oneCard(p.project, 't1') });
    expect([r, p.runs()]).toMatchObject([{ st: 'green', by: 'kept' }, 0]);
  });

  it('after a trip the card is taken back into work with the same "closed": the next "done" is checked', async () => {
    const { p, done } = taken();
    fs.writeFileSync(p.file('t1'), done);
    rule.patch(p.data, p.project, 't1', () => ({ open: LINE, past: [OK] }));
    p.put('в работе');
    await p.open();
    expect(p.kept().past).toBeUndefined();
    fs.writeFileSync(p.file('t1'), done);
    await p.press();
    await until(() => p.runs() > 0 && p.status() !== 'готово');
    expect([p.status(), p.runs()]).toEqual(['ждёт ответа', 1]);
  });

  /** On another branch the accepted "done" goes back into work, and that is committed there. */
  type Git = (...a: string[]) => string;
  const inWork = (p: Plugin) => p.handle('update', 't1', { status: 'в работе' });
  const noClosed = (t: string) => t.replace(/^closed: .*\n/m, '');
  const DAY = '2026-12-01 10:00';
  const AWAY: [string, 'person' | 'program', (git: Git, p: Plugin) => Promise<unknown>][] = [
    [
      'in the window',
      'person',
      async (git, p) => {
        await inWork(p);
        await seen(p);
        commit(git, 'back in work');
      },
    ],
    [
      'only the status, by an agent',
      'person',
      async (git, p) => {
        p.put('в работе');
        await seen(p);
        report(p);
        await seen(p);
        commit(git, 'back in work');
      },
    ],
    [
      'the program has closed it',
      'program',
      async (git, p) => {
        await inWork(p);
        await seen(p);
        commit(git, 'back in work');
      },
    ],
    [
      'without "closed" from then on',
      'person',
      async (git, p) => {
        fs.writeFileSync(p.file('t1'), noClosed(p.text()).replace(/^status: .*$/m, 'status: в работе'));
        report(p);
        await seen(p);
        commit(git, 'back in work');
      },
    ],
    [
      'and done anew there',
      'person',
      async (git, p) => {
        await inWork(p);
        await seen(p);
        p.code(0);
        expect((await p.close()).code).toBe(0);
        expect(p.head('closed')).not.toBe(DAY);
        await seen(p);
        commit(git, 'done anew');
        p.code(1);
      },
    ],
    [
      'the window was closed until it was committed',
      'person',
      async (git, p) => {
        p.shut();
        p.put('в работе');
        commit(git, 'back in work');
        await p.open();
      },
    ],
    [
      'it is not committed but in a stash',
      'person',
      async (git, p) => {
        await inWork(p);
        await seen(p);
        git('stash', '-q');
      },
    ],
  ];
  it.each(AWAY)('it stays when the card was taken back into work on another branch: %s', async (_how, by, trip) => {
    const { p, git } = begin({ t1: {} }, { code: by === 'program' ? 0 : 1 });
    await p.open();
    if (by === 'person') await byPerson(p, { closed: DAY });
    else expect((await p.close()).code).toBe(0);
    await seen(p);
    commit(git, 'two');
    p.code(1);
    const was = p.text();
    git('checkout', '-q', '-b', 'fix');
    await trip(git, p);
    const runs = p.runs();
    git('checkout', '-q', '-');
    expect(p.text()).toBe(was);
    await seen(p);
    await p.still();
    expect([p.text(), p.runs(), cardsOf(git)]).toEqual([was, runs, '']);
    expect(p.kept().ok).toMatchObject({ by });
  });

  it('it stays when git has written the card and not yet moved to its branch', async () => {
    // Longer than the window is looked at below.
    vi.stubEnv('KERMACH_GIT_READY_MS', '300');
    const { p, git } = begin();
    await p.open();
    await byPerson(p);
    commit(git, 'two');
    const was = p.text();
    const main = git('rev-parse', '--abbrev-ref', 'HEAD');
    git('checkout', '-q', '-b', 'fix');
    await inWork(p);
    await seen(p);
    commit(git, 'back in work');
    git('checkout', '-q', main, '--', '.kermach/roadmap/t1.md');
    await seen(p);
    expect(rule.held(p.data, p.project, board.oneCard(p.project, 't1')), 'not done until git is there').toBe(true);
    git('checkout', '-q', main);
    await p.still();
    expect([p.text(), p.runs(), cardsOf(git)]).toEqual([was, 0, '']);
  });

  it('it stays when git holds its index for long before it moves to its branch', async () => {
    vi.stubEnv('KERMACH_GIT_READY_MS', '20');
    const { p, git } = begin();
    await p.open();
    await byPerson(p);
    commit(git, 'two');
    const was = p.text();
    const main = git('rev-parse', '--abbrev-ref', 'HEAD');
    git('checkout', '-q', '-b', 'fix');
    await inWork(p);
    await seen(p);
    commit(git, 'back in work');
    const asked = vi.spyOn(fs, 'existsSync');
    git('checkout', '-q', main, '--', '.kermach/roadmap/t1.md');
    // The window cannot look between these two: it is this process.
    const lock = path.join(p.project, '.git', 'index.lock');
    fs.writeFileSync(lock, '');
    const looks = () => asked.mock.calls.filter(([f]) => String(f).endsWith('index.lock')).length;
    await p.handle('board');
    await until(() => looks() > 1 || p.runs() > 0);
    expect([looks() > 1, p.runs()], 'git is waited for').toEqual([true, 0]);
    expect(rule.held(p.data, p.project, board.oneCard(p.project, 't1')), 'not done until git is there').toBe(true);
    // It needs no index, so there is no moment without the lock and with the old branch.
    git('symbolic-ref', '-m', 'checkout', 'HEAD', `refs/heads/${main}`);
    fs.rmSync(lock);
    await until(() => p.kept().ok || p.runs() > 0);
    expect([p.text(), p.runs(), cardsOf(git)]).toEqual([was, 0, '']);
    expect(p.kept().ok).toMatchObject({ by: 'person' });
  });

  /** An agent that has forgotten "closed": the program accepts its "done" after a green check. */
  const unnamed = async (p: Plugin) => {
    p.put('готово');
    await p.press();
    await until(() => p.head('check_result') && p.kept().ok);
    await p.still();
  };
  it('a "done" without "closed" stays through another branch', async () => {
    const { p, git } = begin({ t1: {} }, { code: 0 });
    await p.open();
    await unnamed(p);
    commit(git, 'two');
    const was = p.text();
    p.code(1);
    for (let i = 0; i < 2; i++) {
      git('checkout', '-q', 'old');
      await seen(p);
      git('checkout', '-q', '-');
      await seen(p);
    }
    await p.still();
    expect([p.text(), p.runs(), cardsOf(git)]).toEqual([was, 1, '']);
  });

  /** The card goes back into work here, on the branch of the "done", after git was on another one: the next "done" is of the agent. */
  const REDONE: [string, (git: Git, p: Plugin, was: string) => Promise<unknown>][] = [
    [
      'the text is the same',
      async (_git, p, was) => {
        fs.writeFileSync(p.file('t1'), was);
      },
    ],
    [
      'it is committed before the window is opened',
      async (git, p, was) => {
        p.shut();
        commit(git, 'back in work');
        fs.writeFileSync(p.file('t1'), was);
        commit(git, 'done again');
        git('checkout', '-q', 'old');
        git('checkout', '-q', '-');
        await p.open();
      },
    ],
    [
      'it is committed in the second the program has seen it in work',
      async (git, p, was) => {
        p.shut();
        commit(git, 'back in work');
        fs.writeFileSync(p.file('t1'), was);
        commit(git, 'done again');
        rule.patch(p.data, p.project, 't1', (r: any) => ({
          ...r,
          back: r.back.map((x: any) => ({ ...x, left: Date.now() })),
        }));
        git('checkout', '-q', 'old');
        git('checkout', '-q', '-');
        await p.open();
      },
    ],
  ];
  it.each(REDONE)('a card without "closed" taken back into work here is checked again: %s', async (_how, done) => {
    const { p, git } = begin({ t1: {} }, { code: 0 });
    await p.open();
    await unnamed(p);
    commit(git, 'two');
    const was = p.text();
    git('checkout', '-q', 'old');
    await seen(p);
    git('checkout', '-q', '-');
    await seen(p);
    const runs = p.runs();
    p.code(1);
    p.put('в работе');
    p.work('another try');
    await seen(p);
    await done(git, p, was);
    await p.press();
    await until(() => p.runs() > runs && p.status() !== 'готово');
    expect([p.status() === 'готово', p.runs()]).toEqual([false, runs + 1]);
  });

  it('a card taken back into work here lay in a stash while git was on another branch: it is checked again', async () => {
    const { p, git } = begin();
    await p.open();
    await byPerson(p, { closed: DAY });
    commit(git, 'two');
    const was = p.text();
    await inWork(p);
    await seen(p);
    git('stash', '-q');
    git('checkout', '-q', 'old');
    await seen(p);
    git('checkout', '-q', '-');
    git('stash', 'pop', '-q');
    await seen(p);
    expect([p.status(), p.head('closed'), p.runs()]).toEqual(['в работе', DAY, 0]);
    fs.writeFileSync(p.file('t1'), was);
    await p.press();
    await until(() => p.runs() > 0 && p.status() !== 'готово');
    expect([p.status(), p.runs()]).toEqual(['ждёт ответа', 1]);
  });

  /** Another copy of the project (a work tree), taken from an earlier commit: git has one list of stashes for all copies. */
  const beside = (p: Plugin, git: Git) => {
    const at = path.join(path.dirname(p.project), 'beside');
    git('worktree', 'add', '-q', '-b', 'beside', at, 'old');
    fast.trust(at, path.join(path.dirname(p.project), 'data'));
    return () => {
      fs.writeFileSync(path.join(at, 'check.cjs'), '// other work\n');
      git('-C', at, 'stash', '-q');
    };
  };
  it.each([
    ['the person has closed the card', 'person', false],
    ['the program has closed it', 'program', false],
    ['the agent has written more into its report', 'person', true],
  ])('a stash of another copy of the project is not the way of this card: %s', async (_how, by, more) => {
    const { p, git } = begin({ t1: {} }, { code: by === 'program' ? 0 : 1 });
    await p.open();
    if (by === 'person') await byPerson(p, { closed: DAY });
    else expect((await p.close()).code).toBe(0);
    await seen(p);
    commit(git, 'two');
    const stash = beside(p, git);
    p.code(1);
    // Git counts whole seconds: the commit is not of the second of the stash.
    await nextSecond();
    await inWork(p);
    p.work('another try');
    await seen(p);
    stash();
    if (more) report(p);
    const runs = p.runs();
    p.put('готово');
    await p.press();
    await until(() => p.runs() > runs && p.status() !== 'готово');
    expect([p.status() === 'готово', p.runs()]).toEqual([false, runs + 1]);
  });

  it('a stash of another copy on a commit that this copy comes to later is not the way of this card', async () => {
    const { p, git } = begin({ t1: {} }, { code: 1 });
    await p.open();
    await byPerson(p, { closed: DAY });
    await seen(p);
    commit(git, 'two');
    const at = path.join(path.dirname(p.project), 'ahead');
    git('worktree', 'add', '-q', '-b', 'ahead', at);
    fast.trust(at, path.join(path.dirname(p.project), 'data'));
    fs.writeFileSync(path.join(at, 'more.txt'), 'more\n');
    git('-C', at, 'add', 'more.txt');
    git('-C', at, 'commit', '-q', '-m', 'ahead');
    // Git counts whole seconds.
    await nextSecond();
    await inWork(p);
    await seen(p);
    fs.copyFileSync(p.file('t1'), path.join(at, path.relative(p.project, p.file('t1'))));
    git('-C', at, 'stash', '-q');
    await nextSecond();
    git('merge', '-q', '--ff-only', 'ahead');
    await seen(p);
    const runs = p.runs();
    p.put('готово');
    await p.press();
    await until(() => p.runs() > runs && p.status() !== 'готово');
    expect([p.status() === 'готово', p.runs()]).toEqual([false, runs + 1]);
  });

  it('it stays when the card lies in a stash of this copy and another commit was made right after', async () => {
    const { p, git } = begin();
    await p.open();
    await byPerson(p, { closed: DAY });
    await seen(p);
    commit(git, 'two');
    const was = p.text();
    await inWork(p);
    await seen(p);
    git('stash', '-q');
    p.work('other work');
    commit(git, 'three');
    await seen(p);
    await p.still();
    expect([p.text(), p.runs(), cardsOf(git)]).toEqual([was, 0, '']);
    expect(p.kept().ok).toMatchObject({ by: 'person' });
  });

  it('a stash of this copy that was forgotten long before says nothing of the card', async () => {
    const { p, git } = begin();
    await p.open();
    report(p);
    git('stash', '-q');
    // Git counts whole seconds.
    await nextSecond();
    await byPerson(p, { closed: DAY });
    await seen(p);
    commit(git, 'two');
    await inWork(p);
    await seen(p);
    p.put('готово');
    await p.press();
    await until(() => p.runs() > 0 && p.status() !== 'готово');
    expect([p.status() === 'готово', p.runs()]).toEqual([false, 1]);
  });

  it('close knows the "done" of the person on this branch, with the window closed', async () => {
    const { p, git } = begin();
    await p.open();
    await byPerson(p, { closed: DAY });
    commit(git, 'two');
    git('checkout', '-q', '-b', 'fix');
    await inWork(p);
    await seen(p);
    commit(git, 'back in work');
    p.shut();
    git('checkout', '-q', '-');
    const r = await p.close();
    expect(r.code, r.out).toBe(0);
    expect(r.out).toContain('уже закрыл человек');
    expect([p.status(), p.head('closed'), p.runs()]).toEqual(['готово', DAY, 0]);
  });

  it('many cards leave "done" at once: the folder of the board is not read for each', () => {
    const cards = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`t${i + 1}`, {}]));
    const p = start(cards);
    const ok = { by: 'program', line: LINE, closed: '2026-12-01 10:00', at: '2026-12-01 10:00' };
    rule.change(p.data, p.project, () => Object.fromEntries(Object.keys(cards).map((id) => [id, { open: LINE, ok }])));
    const b = board.read(p.project);
    const list = vi.spyOn(fs, 'readdirSync');
    rule.look(p.data, p.project, b, () => false);
    const folders = list.mock.calls.filter(([d]) => String(d).endsWith('roadmap')).length;
    expect(folders).toBeLessThan(10);
    expect(p.kept('t60').past[0].blobs.length).toBeGreaterThan(0);
  });

  it('the "done" lists do not grow without an end', async () => {
    const p = start();
    for (let i = 10; i < 50; i++)
      rule.accept(p.data, p.project, { id: 't1', check_run: LINE }, `2026-12-01 10:${i}`, 'person');
    expect(p.kept().past.length).toBe(20);
  });
});

describe('why the check is red', { timeout: 60000 }, () => {
  const ABSENT = 'node test/absent.cjs';
  it('a file the command names is missing: close and the window say it, and no code', async () => {
    const p = start({ t1: { status: 'в очереди', line: ABSENT } }, { approved: false });
    // It was there when the person approved the pattern.
    const file = path.join(p.project, 'test', 'absent.cjs');
    fs.mkdirSync(path.dirname(file));
    fs.writeFileSync(file, '');
    allow.approve(
      p.data,
      p.project,
      { id: 't0', check_run: ABSENT },
      { line: ABSENT, pattern: 'node {файлы}', at: '2020-01-01 09:00' },
    );
    fs.rmSync(file);
    await p.open();
    await p.launch();
    const { out } = await p.close();
    expect(out).toContain('нет файла, который называет команда');
    expect(out).not.toMatch(/код -?\d/);
    await p.still();
    p.edit();
    await until(() => p.status() !== 'готово');
    expect(p.said()).toContain('нет файла, который называет команда');
    expect(p.said()).not.toMatch(/код -?\d/);
    await p.still();
    p.edit();
    await until(() => p.status() === 'ждёт ответа');
    expect(p.log.join('\n')).toMatch(/ждёт ответа: .*3 раза подряд \(.*нет файла, который называет команда/);
  });

  it('no helper of Windows: the card waits for the person, who reads why, and it is no failure of the work', async () => {
    const p = start({ t1: { status: 'в очереди' } });
    vi.spyOn(checkRun, 'run').mockResolvedValue({
      st: 'notStarted',
      code: -1,
      out: '',
      why: 'helper',
      what: 'powershell',
      ms: 0,
    });
    await p.open();
    await p.launch();
    p.edit();
    await until(() => p.status() === 'ждёт ответа');
    expect(p.head('check_result')).toMatch(/^не проверено: команда проверки не запускалась: не ответил PowerShell/);
    expect(await p.handle('checkState', 't1')).toMatchObject({ again: true, result: { st: 'start', why: 'helper' } });
    expect([p.kept().fails ?? 0, p.typed.length]).toEqual([0, 0]);
  });

  describe('the command did not start: the card waits for the person, and it is no failure of the work', () => {
    const NONE = 'kermach-no-such-program check';
    const WAYS_HERE: [string, (p: Plugin) => Promise<unknown>][] = [
      ['close', (p) => p.close()],
      ['the window', async (p) => p.edit()],
    ];
    it.each(WAYS_HERE)('%s', async (_way, done) => {
      const p = start({ t1: { status: 'в очереди', line: NONE } }, { approved: false });
      allow.approve(
        p.data,
        p.project,
        { id: 't0', check_run: NONE },
        { line: NONE, pattern: NONE, at: '2020-01-01 09:00' },
      );
      await p.open();
      await p.launch();
      await done(p);
      await until(() => p.status() === 'ждёт ответа');
      await p.still();
      expect(p.status()).toBe('ждёт ответа');
      expect(p.head('check_result')).toMatch(/^не проверено: на компьютере нет программы/);
      expect(p.kept().fails ?? 0).toBe(0);
      expect(p.typed).toEqual([]);
    });

    it.each([
      ['', /Повторить/, /утвердите/],
      ['uk', /Повторити/, /затвердьте/],
      ['en', /Repeat/, /approve/],
      ['de', /Wiederholen/, /genehmigen Sie ihn/],
    ])('in the language "%s" the person is told to repeat the check, not to approve its command', (lang, want, not) => {
      const text = rule.question({ st: 'wait', why: 'start', text: 'the cause', head: '' }, lang);
      expect(text).toMatch(/^the cause/);
      expect(text).toMatch(want);
      expect(text).not.toMatch(not);
      const gone = rule.question({ st: 'wait', why: 'copy', text: 'the cause', head: '' }, lang);
      expect(gone).not.toMatch(want);
      expect(gone).not.toMatch(not);
    });
  });

  it('the time was out: the agent and the person read it', async () => {
    const p = start({ t1: { status: 'в очереди' } });
    vi.spyOn(checkRun, 'run').mockResolvedValue({ st: 'timeout', code: -1, out: '', why: '', what: '', ms: 1 });
    await p.open();
    await p.launch();
    for (const want of ['в работе', 'в работе', 'ждёт ответа']) {
      p.edit();
      await until(() => p.status() !== 'готово');
      expect(p.status()).toBe(want);
      await p.still();
    }
    expect(p.said()).toContain('не уложилась в 10 мин');
    expect(p.said()).not.toContain('-1');
    expect(p.log.join('\n')).toMatch(/ждёт ответа: .*3 раза подряд \(.*не уложилась в 10 мин/);
  });

  it.each([
    ['', /не уложилась в 10 мин/, /нет файла/],
    ['uk', /не вклалася в 10 хв/, /немає файлу/],
    ['en', /longer than 10 min/, /is missing/],
    ['de', /länger als 10 Min/, /fehlt/],
  ])('in the language "%s" the reason stands in every text of a red check', (lang, time, file) => {
    const red = { st: 'red', line: LINE, code: -1, out: '', head: '', same: false };
    for (const [why, said] of [
      ['timeout', time],
      ['noFile', file],
    ] as const)
      for (const text of [
        rule.redText({ ...red, why, n: 1, last: false, near: [] }, lang),
        rule.redText({ ...red, why, n: 0, last: false, near: ['t2'] }, lang),
        rule.redText({ ...red, why, n: 3, last: true, near: [] }, lang),
        rule.question({ ...red, why, n: 3, last: true, near: [] }, lang),
        rule.question({ ...red, why, n: 1, last: false, near: [] }, lang, 'noAgent'),
        rule.question({ ...red, why, n: 1, last: false, near: [] }, lang, 'noTab'),
      ]) {
        expect(text).toMatch(said);
        expect(text).not.toContain('-1');
      }
  });
});

describe('nothing goes before the command has passed', { timeout: 60000 }, () => {
  const CHECKER = 'проверяющий, круг';
  it.each([
    ['of an agent', {}, true],
    ['of a phase the main session makes', { phase: PHASE.replace('id: f1', 'id: f1\nsolo: да') }, false],
  ])('the checker agent, card %s', async (_whose, o, tab) => {
    const p = start({ t1: { status: tab ? 'в очереди' : 'в работе' } }, { code: 0, ...o });
    await p.open();
    if (tab) await p.launch();
    p.hold(true);
    p.edit();
    if (!tab) await p.press();
    await until(() => p.runs() === 1);
    await p.still();
    expect(p.log.filter((l) => l.includes(CHECKER))).toEqual([]);
    p.hold(false);
    // It was finished elsewhere: the press for the command is not one for the checker.
    if (!tab) await until(async () => !(await p.handle('firstCheck', 't1')).error);
    await until(() => p.log.some((l) => l.includes(CHECKER)));
    const at = (s: string) => p.log.findIndex((l) => l.includes(s));
    expect(at(CHECKER)).toBeGreaterThan(at('команда проверки прошла'));
    expect(at('команда проверки прошла')).toBeGreaterThan(-1);
  });

  it('a card with the same files, in a wave', async () => {
    const p = start({ t1: { files: 'one.txt' }, t2: { status: 'в очереди', files: 'one.txt' } }, { code: 0 });
    await p.open();
    p.hold(true);
    p.edit('t1');
    await p.press('t1');
    await until(() => p.runs() === 1);
    let w = await p.handle('wave', 'f1', 'all', []);
    if (w.error) w = await p.handle('waveForce', 'f1');
    expect(w.error).toBeUndefined();
    await p.still();
    expect(p.tabs).toEqual([]);
    p.hold(false);
    await until(() => p.tabs.length === 1);
    expect(p.tabs).toHaveLength(1);
  });

  it('the check of the next phase', async () => {
    const p = start(
      {
        t1: {},
        t2: { status: 'в очереди', phase: 'f2' },
        t3: { status: 'в очереди', phase: 'f2', kind: 'ревью', check: 'one', depends: 't2' },
      },
      { code: 0 },
    );
    fs.writeFileSync(path.join(path.dirname(p.file('t1')), 'f2.md'), PHASE.replace('id: f1', 'id: f2'));
    await p.open();
    p.hold(true);
    p.edit('t1');
    await p.press('t1');
    await until(() => p.runs() === 1);
    expect((await p.handle('wave', 'f2', 'all', [])).error).toBeUndefined();
  });

  it('the closing of a hidden tab nobody leads any more', async () => {
    const p = start();
    p.tabs.push({ sid: 's1', kind: 'claude', state: 'idle', alive: true, hidden: true, pid: 4, ownTitle: 't1 · Card' });
    await p.open();
    p.hold(true);
    p.edit();
    await p.press();
    await until(() => p.runs() === 1);
    await p.handle('board');
    await rest(1000);
    expect(p.sent.filter((x) => x.type === 'runClose')).toEqual([]);
  });

  it('the report of the phase, and the facts of its acceptance', async () => {
    const p = start({ t1: { head: 'tested: настоящая\n' } });
    fs.writeFileSync(path.join(path.dirname(p.file('t1')), 'f2.md'), PHASE.replace('id: f1', 'id: f2'));
    const report = path.join(p.project, '.kermach', 'reports', 'f1.md');
    await p.open();
    p.hold(true);
    p.edit();
    await p.press();
    await until(() => p.runs() === 1);
    expect((await p.handle('board')).reports).toEqual({});
    await p.still();
    expect(fs.existsSync(report), 'while the command goes on').toBe(false);
    const { text } = await p.handle('accept', 'f1');
    expect(text).toContain('карт готово 0 из 1');
    expect(text).not.toContain('Вид проверки, готовых карт');
    expect(text).toContain('готовых карт в фазе нет');
    expect(text).not.toContain('все карты готовы, ждёт приёмки');
    p.hold(false);
    await until(() => p.status() !== 'готово');
    await p.still();
    expect(fs.existsSync(report), 'after a red check').toBe(false);
    p.code(0);
    p.work('corrected');
    p.edit();
    await p.press();
    await until(() => fs.existsSync(report));
    expect(fs.existsSync(report), 'after a green one').toBe(true);
    expect((await p.handle('accept', 'f1')).text).toContain('Вид проверки, готовых карт');
  });

  it('the acceptance called in a copy of the project', async () => {
    const p = start({ t1: {} }, { git: true });
    await p.open();
    p.shut();
    p.edit();
    const copy = copyOf(p);
    for (const cwd of [p.project, copy])
      expect((await p.cli(['accept', 'f1'], '', cwd)).out).toContain('карт готово 0 из 1');
  });

  it('kermach roadmap status and stats do not count the card as done', async () => {
    const p = start({ t1: {}, t2: { status: 'в очереди' } });
    await p.open();
    p.shut();
    p.edit();
    const { out } = await p.cli(['status']);
    expect(out).not.toMatch(/готово 1|1\/2 готово/);
    expect(out).toContain('0/2 готово');
    expect((await p.cli(['stats'])).out).toContain('готовых карт нет');
  });
});

describe('what is run, where and when', { timeout: 60000 }, () => {
  it('nothing is run for a job whose folder is not a copy of the project: the card waits for the person', async () => {
    const p = start({ t1: { status: 'в очереди' } }, { git: true });
    const other = path.join(path.dirname(p.project), 'other');
    fs.mkdirSync(other);
    fs.writeFileSync(path.join(other, 'check.cjs'), GREEN_CHECK);
    await p.open();
    const { id } = await p.handle('creditsSend', 't1');
    jobPassed(p, id, { copy: other });
    p.shut();
    await p.open();
    const wait = async () => (await p.handle('board')).creditJobs.t1.wait;
    await until(async () => (await wait())?.why === 'copy');
    expect(await wait()).toMatchObject({ why: 'copy', copy: other });
    expect([p.status(), p.runs(), p.head('check_result')]).toEqual(['в работе', 0, '']);
  });

  it('a heavy check waits while the load flag is there', async () => {
    const p = start({ t1: { head: 'check_heavy: да\n' } }, { code: 0 });
    const flag = path.join(p.project, checkRun.LOAD_FLAG);
    await p.open();
    fs.writeFileSync(flag, '');
    p.edit();
    await p.press();
    await until(() => p.log.some((l) => l.includes('проверка тяжёлая и ждёт')));
    await p.still();
    expect(p.runs()).toBe(0);
    fs.rmSync(flag);
    await until(() => p.head('check_result'));
    expect([p.runs(), p.status()]).toEqual([1, 'готово']);
  });

  it('a result is not kept if the files changed while the command went on', async () => {
    const p = start({ t1: {} }, { git: true });
    p.work('one');
    p.hold(true);
    const first = p.close();
    await until(() => p.runs() === 1);
    p.work('two');
    p.hold(false);
    await first;
    p.work('one');
    await p.close();
    expect(p.runs(), 'nobody knows which files the first answer was about').toBe(2);
  });

  it('two processes that write the results at once do not lose a record', async () => {
    const p = start();
    const seen = path.join(p.data, 'seen');
    const code = `const rule = require(process.argv[1]), fs = require('fs');
rule.patch(process.argv[2], process.argv[3], 't2', () => {
  fs.writeFileSync(process.argv[4], '');
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200);
  return { fails: 2 };
});`;
    const lib = path.join(ROOT, 'plugins', 'roadmap', 'check-close.js');
    const other = spawn(process.execPath, ['-e', code, lib, p.data, p.project, seen], { windowsHide: true });
    const ended = new Promise((ok) => other.on('close', ok));
    await until(() => fs.existsSync(seen));
    expect(rule.patch(p.data, p.project, 't1', () => ({ fails: 1 }))).toBe(true);
    await ended;
    expect([p.kept('t1').fails, p.kept('t2').fails]).toEqual([1, 2]);
  });
});

describe('a "done" starts something by itself only if it was finished here', { timeout: 60000 }, () => {
  const CHECKER = 'проверяющий, круг';
  const checked = (p: Plugin) =>
    p.log.filter((l) => l.includes(CHECKER) || l.includes('проверяющий не запускается (')).length;
  const mark = async (p: Plugin, id = 't1') => (await p.handle('board')).cards.find((c: any) => c.id === id).chk ?? '';
  const queued = (o: Card = {}) => ({ t1: { status: 'в очереди', ...o } });

  /** What has become of the tab the program has opened for the card. */
  const GONE: [what: string, act: (p: Plugin) => Promise<void> | void][] = [
    ['its tab was closed', (p) => void p.tabs.splice(0)],
    [
      'its tab was closed while the window was closed',
      async (p) => {
        p.shut();
        p.tabs.splice(0);
      },
    ],
    [
      'the card was seen paused after that',
      async (p) => {
        p.tabs.splice(0);
        await p.handle('sync');
        await until(() => p.status() === 'пауза');
      },
    ],
    [
      'its tab was given to another card',
      (p) => {
        const runs = p.launches();
        p.launches({ ...runs, t2: { ...runs.t1, started: Date.now() } });
      },
    ],
  ];
  it.each(GONE)('its command and the checker wait: started here, %s, and done elsewhere', async (what, act) => {
    const p = start({ ...queued(), t2: {} }, { code: 0 });
    await p.open();
    await p.launch();
    await act(p);
    p.edit();
    if (what.includes('while the window')) await p.open();
    else await p.handle('sync');
    await p.still(250);
    expect([p.runs(), checked(p), p.status()]).toEqual([0, 0, 'готово']);
    expect(await mark(p)).toBe('press');
    await p.press();
    await until(() => p.head('check_result'));
    expect(p.runs()).toBe(1);
  });

  it('while the daemon has not told the tabs nothing starts, and there is no button yet', async () => {
    const p = start(queued(), { code: 0 });
    await p.open();
    await p.launch();
    p.shut();
    p.daemon.lost = true;
    p.edit();
    await p.open();
    await p.handle('sync');
    await p.still(250);
    expect([p.runs(), await mark(p), (await p.handle('checkState', 't1')).press]).toEqual([0, '', undefined]);
    p.daemon.lost = false;
    await p.handle('sync');
    await until(() => p.head('check_result'));
    expect(p.runs()).toBe(1);
  });

  /** The daemon has just told the tabs to a look at the board, and then this happens. */
  const afterTold = async (p: Plugin, act: () => void) => {
    let done = false;
    p.daemon.told = () => {
      if (!/syncOnce/.test(new Error().stack ?? '')) return false;
      act();
      return (done = true);
    };
    await p.handle('sync');
    await until(() => done);
    await p.still(250);
  };
  it('the tab is closed and the card done elsewhere right after the daemon has told the tabs: the checker waits', async () => {
    const p = start({ t1: { status: 'в очереди', line: '' }, t2: NEXT });
    checkerSaysYes(p);
    await p.open();
    await p.launch();
    await wave(p, 'f1', ['t2']);
    await afterTold(p, () => {
      p.tabs.splice(0);
      p.edit('t1');
    });
    await until(async () => (await asksFor(p)).length || checked(p) || p.tabs.length);
    await p.still(250);
    expect([p.tabs.length, checked(p), await asksFor(p), await standOf(p)]).toEqual([0, 0, ['t1'], 'press']);
  });
  it('the same for the command of a card', async () => {
    const p = start({ t1: { status: 'в очереди' } }, { code: 0 });
    await p.open();
    await p.launch();
    await afterTold(p, () => {
      p.tabs.splice(0);
      p.edit('t1');
    });
    expect([p.runs(), checked(p), await standOf(p)]).toEqual([0, 0, 'press']);
  });
  it('done right after the daemon has told the tabs, and the tab stays: the command goes by itself', async () => {
    const p = start({ t1: { status: 'в очереди' } }, { code: 0 });
    await p.open();
    await p.launch();
    await afterTold(p, () => p.edit('t1'));
    await until(() => p.head('check_result'), 5000);
    expect(p.runs()).toBe(1);
  });

  it('a tab that the daemon still brings back is waited for', async () => {
    const p = start(queued(), { code: 0 });
    await p.open();
    await p.launch();
    const [tab] = p.tabs.splice(0);
    p.daemon.waiting = [tab.sid];
    p.edit();
    await p.handle('sync');
    await p.still(250);
    expect([p.runs(), await mark(p)]).toEqual([0, '']);
    p.daemon.waiting = [];
    p.tabs.push(tab);
    await p.handle('sync');
    await until(() => p.head('check_result'));
    expect(p.runs()).toBe(1);
  });

  it.each([
    ['with a command', {}],
    ['without a command', { line: '' }],
  ])('kermach roadmap close and the tab closed at once: the checker goes by itself, a card %s', async (_what, o) => {
    const p = start(queued(o), { code: 0 });
    await p.open();
    await p.launch();
    p.shut();
    const r = await p.close();
    expect(r.code, r.out).toBe(0);
    p.tabs.splice(0);
    await p.open();
    await p.handle('sync');
    expect(await until(() => checked(p) > 0)).toBe(true);
    expect([p.status(), (await mark(p)) === 'press']).toEqual(['готово', false]);
  });

  it('the mark of close is of that "done" and that command only', async () => {
    const c = { closed: '2026-12-29 10:00', check_run: LINE, id: 't1', status: 'готово' };
    const p = start();
    rule.closedHere(p.data, p.project, c);
    const here = (x: object) => rule.finishedHere(p.data, p.project, { ...c, ...x }, false);
    expect([here({}), here({ check_run: 'node other.cjs' }), here({ closed: '2026-12-29 11:00' })]).toEqual([
      true,
      false,
      false,
    ]);
    // A "done" without its time is told by the report of the card.
    const bare = { ...c, closed: '', fields: { done: 'made here' } };
    rule.closedHere(p.data, p.project, bare);
    expect([here(bare), here({ ...bare, fields: { done: 'made elsewhere' } })]).toEqual([true, false]);
  });

  it('"Repeat" and the consent keep it a card of this computer', async () => {
    const p = start(queued(), { code: 0, approved: false });
    await p.open();
    await p.launch();
    p.edit();
    await until(() => p.status() === 'ждёт ответа');
    await p.still();
    p.tabs.splice(0);
    const { line } = await p.handle('checkState', 't1');
    expect((await p.handle('checkAllow', 't1', { line, pattern: line })).error).toBeUndefined();
    expect(await until(() => p.head('check_result').startsWith('прошла') && checked(p) > 0)).toBe(true);
    expect(p.runs()).toBe(1);
  });

  it('its file stays as it is while nobody has approved its command, and the consent is the only press', async () => {
    const p = start({ t1: {}, t2: {} }, { code: 0, approved: false });
    await p.open();
    p.edit('t1');
    p.edit('t2');
    const files = [p.text('t1'), p.text('t2')];
    await p.handle('sync');
    await p.still(250);
    expect([p.text('t1'), p.text('t2')]).toEqual(files);
    expect([await mark(p), await mark(p, 't2'), p.runs()]).toEqual(['ask', 'ask', 0]);
    const { view } = await p.handle('board');
    expect(view.phases.f1.wait.map((r: any) => [r.id, r.why, r.act])).toEqual([
      ['t1', 'ask', 'open'],
      ['t2', 'ask', 'open'],
    ]);
    p.save();
    expect((await p.cli(['status'])).out).toContain('команда проверки ждёт вашего согласия');

    expect((await p.handle('checkAllow', 't1', { line: LINE, pattern: LINE })).error).toBeUndefined();
    await until(() => p.head('check_result').startsWith('прошла'));
    // The other card has the same command: it waits for its press.
    await p.still(250);
    expect([p.runs(), p.text('t2'), await mark(p, 't2')]).toEqual([1, files[1], 'press']);
  });

  const NO_LINE = (t: string) => t.replace(/^check_run: .*\n/m, '');
  const OTHER = 'node other.cjs';
  const as = (line: string) => (t: string) => NO_LINE(t).replace('\nkind: ', `\ncheck_run: ${line}\nkind: `);
  /** What came with the "done" of another computer, and what the card then waits for here. launched: its agent was started here. */
  const CAME: [what: string, was: string, came: (t: string) => string, launched: boolean, waits: string][] = [
    ['the command is gone', LINE, NO_LINE, false, 'ask'],
    ['the command is gone, its agent was started here', LINE, NO_LINE, true, 'ask'],
    ['another command, not approved', LINE, as(OTHER), false, 'ask'],
    ['another command, its agent was started here', LINE, as(OTHER), true, 'ask'],
    ['a command that was not there before, its agent was started here', '', as(LINE), true, 'ask'],
    // Seen at work without a command it is not kept in mind, so it is like a card of a foreign board: nothing is asked of it.
    ['a command that was not there before, approved', '', as(LINE), false, ''],
    ['a command that was not there before, not approved', '', as(OTHER), false, ''],
    ['the same command', LINE, (t) => t, false, 'press'],
  ];
  it.each(CAME)('its file stays as it came: %s', async (_what, line, came, launched, waits) => {
    const p = start({ t1: { line, ...(launched ? { status: 'в очереди' } : {}) } }, { code: 0 });
    await p.open();
    if (launched) {
      await p.launch();
      p.tabs.splice(0);
    }
    fs.writeFileSync(p.file('t1'), came(p.text()));
    p.edit();
    const file = p.text();
    await p.handle('sync');
    await p.still(250);
    expect([p.text(), p.runs(), await mark(p)]).toEqual([file, 0, waits]);
  });

  /** What an earlier work on the card may have left in its record here. */
  const LEFT: [what: string, rec: object][] = [
    ['a red check', { fails: 2, red: '2020-01-01 10:00' }],
    ['a red check beside another card', { fails: 2, near: '+' }],
    [
      'a "done" that git has taken away',
      { back: [{ closed: '2020-01-01 10:00', at: '2020-01-01 10:00', by: 'program', line: LINE, text: 'x' }] },
    ],
    ['a question of close', { fails: 0, mine: true, stop: { at: 1, text: 'look', by: 'red' } }],
    ['a question about the consent', { consent: true, mine: true }],
  ];
  it.each(LEFT.flatMap(([what, rec]) => [[what, 'gone', rec, 'ask'] as const, [what, 'there', rec, 'press'] as const]))(
    'its file stays as it came after %s, the command is %s',
    async (_what, line, rec, waits) => {
      const p = start({ t1: {} }, { code: 0 });
      await p.open();
      p.shut();
      rule.patch(p.data, p.project, 't1', (x: object) => ({ ...x, ...rec }));
      if (line === 'gone') fs.writeFileSync(p.file('t1'), NO_LINE(p.text()));
      p.edit();
      const file = p.text();
      await p.open();
      await p.handle('sync');
      await p.still(250);
      expect([p.text(), p.runs(), await mark(p)]).toEqual([file, 0, waits]);
    },
  );

  it('its file stays as it came, and nothing runs: a job on credits of this computer has left its copy', async () => {
    const p = start(queued({ line: '' }), { code: 0 });
    await p.open();
    await p.launch();
    p.shut();
    p.tabs.splice(0);
    const copy = path.join(p.project, '..', 'copy');
    const { t1 } = p.launches();
    p.launches({ t1: { ...t1, sid: '', credits: 'c1', copy } });
    rule.ran(p.data, p.project, 't1', LINE, { st: 'failed', code: 1, out: '', why: '' }, { root: copy, job: 'c1' });
    // It was looked at before, when it had no command.
    rule.patch(p.data, p.project, 't1', (x: object) => ({ ...x, open: '' }));
    p.edit();
    const file = p.text();
    await p.open();
    await p.handle('sync');
    await p.still(250);
    expect([p.text(), p.runs(), await mark(p)]).toEqual([file, 0, 'press']);
  });

  it('the person agrees that the command is gone: the card is done, its file stays as it came', async () => {
    const p = start({ t1: {} }, { code: 0 });
    await p.open();
    fs.writeFileSync(p.file('t1'), NO_LINE(p.text()));
    p.edit();
    const file = p.text();
    expect(await until(async () => (await mark(p)) === 'ask')).toBe(true);
    expect(await p.handle('checkState', 't1')).toMatchObject({ st: 'changed', was: LINE, line: '' });
    expect((await p.handle('checkAllow', 't1', { line: '', pattern: '' })).error).toBeUndefined();
    await p.still(250);
    const card = (await p.handle('board')).cards[0];
    expect([p.text(), p.runs(), !!card.grading, (await p.handle('checkState', 't1')).st]).toEqual([
      file,
      0,
      false,
      'none',
    ]);
  });

  it('the consent is taken back while the check waits for the load flag: nothing runs, the file stays as it came', async () => {
    const p = start({ t1: { head: 'check_heavy: да\n' } }, { code: 0 });
    await p.open();
    const flag = path.join(p.project, checkRun.LOAD_FLAG);
    fs.writeFileSync(flag, '');
    p.edit();
    const file = p.text();
    await p.press();
    await until(async () => (await p.handle('checkState', 't1')).going === 'load');
    expect((await p.handle('checkForget', 't1')).error).toBeUndefined();
    fs.rmSync(flag);
    await until(async () => (await mark(p)) === 'ask');
    await p.still(250);
    expect([p.text(), p.runs(), await mark(p)]).toEqual([file, 0, 'ask']);
  });

  it('the mark of close stays when close writes "done" while the board of before is looked at', async () => {
    const p = start();
    const old = board.oneCard(p.project, 't1');
    rule.closedHere(p.data, p.project, { ...old, status: 'готово', closed: '2020-01-01 10:00' });
    const b = board.read(p.project);
    vi.spyOn(board, 'oneCard').mockImplementationOnce(() => {
      p.edit();
      rule.closedHere(p.data, p.project, board.read(p.project).cards[0]);
      return old;
    });
    rule.look(p.data, p.project, b, () => false);
    expect(rule.isHere(p.data, p.project, board.oneCard(p.project, 't1'))).toBe(true);
  });

  it('kermach roadmap status asks for the tabs too', async () => {
    const p = start(queued(), { code: 0 });
    await p.open();
    await p.launch();
    p.shut();
    p.edit();
    p.save();
    rule.patch(p.data, p.project, 't1', (r: object) => ({ ...r, open: LINE }));
    // No daemon runs here, so there is no tab.
    expect((await p.cli(['status'])).out).toContain('команда проверки ждёт кнопки «Проверить»');
  });

  const SOLO = { phase: PHASE.replace('id: f1', 'id: f1\nsolo: да') };
  const three = (o: Card) => ({ t1: { ...o }, t2: { ...o }, t3: { ...o } });
  const asksFor = async (p: Plugin) => Object.keys((await p.handle('board')).firstSight).sort();

  it.each([
    ['seen in the queue before', { status: 'в очереди', line: '' }],
    ['seen at work before', { line: '' }],
  ])(
    'three cards of a phase the main session makes came done, %s: no checker, and one press each',
    async (_what, o) => {
      const p = start(three(o), SOLO);
      await p.open();
      for (const id of ['t1', 't2', 't3']) p.edit(id);
      await p.handle('sync');
      await p.still(250);
      expect(checked(p)).toBe(0);
      expect(await asksFor(p)).toEqual(['t1', 't2', 't3']);
      // It is the same after the window was opened anew.
      p.shut();
      await p.open();
      await p.handle('sync');
      await p.still(250);
      expect([checked(p), await asksFor(p)]).toEqual([0, ['t1', 't2', 't3']]);
      expect(await p.handle('firstCheck', 't2')).toEqual({ ok: true });
      expect(await until(() => checked(p) > 0)).toBe(true);
      await p.still(250);
      expect(p.log.filter((l) => /^t[13]: проверяющий/.test(l))).toEqual([]);
      expect(await asksFor(p)).toEqual(['t1', 't3']);
    },
  );

  it.each([
    ['of a phase the main session makes', false],
    ['with a launch record', true],
  ])('the consent runs the command of a card %s, and the checker waits for its own press', async (_what, record) => {
    const p = start(record ? queued() : { t1: {} }, { code: 0, approved: false, ...(record ? {} : SOLO) });
    await p.open();
    if (record) {
      await p.launch();
      p.tabs.splice(0);
    }
    p.edit();
    await p.handle('sync');
    await p.still(250);
    expect([p.runs(), checked(p), await mark(p)]).toEqual([0, 0, 'ask']);
    expect((await p.handle('checkAllow', 't1', { line: LINE, pattern: LINE })).error).toBeUndefined();
    await until(() => p.head('check_result').startsWith('прошла'));
    await p.handle('sync');
    await p.still(250);
    expect([p.runs(), checked(p), await asksFor(p)]).toEqual([1, 0, ['t1']]);
    expect(await p.handle('firstCheck', 't1')).toEqual({ ok: true });
    expect(await until(() => checked(p) > 0)).toBe(true);
    expect(p.runs()).toBe(1);
  });

  it('the person closes a card with a launch record in the window, its tab is closed: it needs no checker and no press', async () => {
    const p = start(queued());
    await p.open();
    await p.launch();
    p.tabs.splice(0);
    expect((await p.handle('update', 't1', { status: 'готово' })).error).toBeUndefined();
    await p.handle('sync');
    await p.still(250);
    expect([p.status(), p.runs(), checked(p), await mark(p), await asksFor(p)]).toEqual(['готово', 0, 0, 'person', []]);
  });

  it('the person closes a card of a phase the main session makes: the checker goes by itself', async () => {
    const p = start({ t1: {} }, SOLO);
    await p.open();
    expect((await p.handle('update', 't1', { status: 'готово' })).error).toBeUndefined();
    await p.handle('sync');
    expect(await until(() => checked(p) > 0)).toBe(true);
    expect([p.runs(), await asksFor(p)]).toEqual([0, []]);
  });

  it('the program closes a card after its job on credits: the checker goes by itself, also in such a phase', async () => {
    const p = start(queued(), { code: 0, ...SOLO });
    await p.open();
    const r = await p.handle('creditsSend', 't1');
    expect(r.error).toBeUndefined();
    jobPassed(p, r.id);
    p.shut();
    await p.open();
    await p.handle('sync');
    expect(await until(() => checked(p) > 0)).toBe(true);
    expect([p.tabs.length, await asksFor(p)]).toEqual([0, []]);
  });

  it('a card of the main session that kermach roadmap close has closed goes to the checker by itself', async () => {
    const p = start({ t1: { line: '' } }, SOLO);
    await p.open();
    const r = await p.close();
    expect(r.code, r.out).toBe(0);
    await p.handle('sync');
    expect(await until(() => checked(p) > 0)).toBe(true);
    expect(await asksFor(p)).toEqual([]);
  });

  it.each(GONE)(
    'the checker waits for the press, a card without a command: started here, %s, and done elsewhere',
    async (what, act) => {
      const p = start({ ...queued({ line: '' }), t2: {} });
      await p.open();
      await p.launch();
      await act(p);
      p.edit();
      if (what.includes('while the window')) await p.open();
      else await p.handle('sync');
      await p.still(250);
      expect([checked(p), await asksFor(p)]).toEqual([0, ['t1']]);
      expect(await p.handle('firstCheck', 't1')).toEqual({ ok: true });
      expect(await until(() => checked(p) > 0)).toBe(true);
      expect(await asksFor(p)).toEqual([]);
    },
  );

  it('a check of the checker that was cut off by the window goes on only for a card of this computer', async () => {
    const p = start(queued({ line: '' }));
    await p.open();
    await p.launch();
    p.shut();
    p.tabs.splice(0);
    p.edit();
    const { t1 } = p.launches();
    p.launches({ t1: { ...t1, grade: { st: 'run', round: 1, at: Date.now() - 1000 } } });
    await p.open();
    await p.handle('sync');
    await p.still(250);
    expect([checked(p), await asksFor(p)]).toEqual([0, ['t1']]);
  });

  it('a launch record counts while the tab of its agent is alive', () => {
    const rec = { sid: 's1', started: 100, title: 't1 x', kind: 'claude' };
    const tab = { sid: 's1', kind: 'claude', ownTitle: 't1 x', alive: true };
    const told = (tabs: object[], more = {}) => ({ asked: 200, list: { tabs, waiting: [], ...more } });
    const say = (recs: object, by: unknown) => rule.tabHere(recs, 't1', by);
    expect(say({ t1: rec }, told([tab]))).toBe(true);
    // It came back under another number: by the word of the daemon, and by its title.
    expect(say({ t1: rec }, told([{ ...tab, sid: 's7', ownTitle: '' }], { moved: { s1: 's7' } }))).toBe(true);
    expect(say({ t1: rec }, told([{ ...tab, sid: 's7' }]))).toBe(true);
    const batch = { ...rec, batch: ['t1', 't2'] };
    expect(say({ t1: batch, t2: { ...batch, started: 101 } }, told([tab]))).toBe(true);

    expect(say({ t1: rec }, null)).toBe(null);
    expect(say({ t1: rec }, { asked: 200, list: { error: 'no answer' } })).toBe(null);
    expect(say({ t1: rec }, { ...told([]), asked: 100 })).toBe(null);
    expect(say({ t1: rec }, told([], { waiting: ['s1'] }))).toBe(null);

    expect(say({}, null)).toBe(false);
    expect(say({ t1: rec }, told([]))).toBe(false);
    expect(say({ t1: rec }, told([{ ...tab, alive: false }]))).toBe(false);
    for (const x of [{ gone: true }, { solo: true }, { sid: '' }])
      expect(say({ t1: { ...rec, ...x } }, told([tab]))).toBe(false);
    expect(say({ t1: rec, t2: { ...rec, started: 150 } }, told([tab]))).toBe(false);
  });

  // ── The wave of the person ──

  /** A checker that accepts everything. */
  const CHECKER_YES = `process.stdin.resume();
process.stdin.on('end', () => {
  const answer = { verdict: 'выполнено', items: [{ criterion: 'x', ok: true, proof: 't1.txt:1' }], remarks: '' };
  process.stdout.write(JSON.stringify({ type: 'result', result: JSON.stringify(answer), session_id: 'x' }));
});
`;
  const checkerSaysYes = (p: Plugin) => {
    const file = path.join(p.project, '..', 'checker.js');
    fs.writeFileSync(file, CHECKER_YES);
    vi.stubEnv('KERMACH_GRADER', file);
  };
  const wave = async (p: Plugin, phase = 'f1', ids: string[] = []) => {
    let w = await p.handle('wave', phase, ids.length ? 'sel' : 'all', ids);
    if (w.error) w = await p.handle('waveForce', phase);
    expect(w.error).toBeUndefined();
    await p.still();
  };
  /** A wave whose tabs have come. It answers before it opens them, so a quiet moment does not say that they are there. */
  const waveOpens = async (p: Plugin, tabs = 1) => {
    await wave(p);
    expect(await until(() => p.tabs.length === tabs)).toBe(true);
    await p.still();
  };
  const boardOf = (p: Plugin) => p.handle('board');
  const standOf = async (p: Plugin, id = 't1') =>
    (await boardOf(p)).cards.find((c: { id: string }) => c.id === id).stand ?? '';
  const NEXT: Card = { status: 'в очереди', depends: 't1', line: '' };
  const PRESS = 'ждёт t1: нажмите в карте «Проверить»';
  /** What the window says of the waiting: in the line of the wave and in the row of the next card. */
  const told = async (b: any) => {
    const html = await picture(b);
    const row = rowsOf(html)['t2'];
    // The page of the phase says it too.
    const { id } = b.phases.find((f: { cards: string[] }) => f.cards.includes('t2'));
    expect((await picture(b, id)).replace(/<[^>]*>/g, ' ')).toContain(`· ${row}`);
    return [/<div class="wx warn">([^<]*)</.exec(html)?.[1], row];
  };
  /** The phase of the main session, and the next one, whose cards have tabs. */
  const twoPhases = (t1: Card, o: object = {}) => {
    const p = start({ t1, t2: { ...NEXT, phase: 'f2' } }, { ...SOLO, ...o });
    fs.writeFileSync(path.join(path.dirname(p.file('t1')), 'f2.md'), PHASE.replace('id: f1', 'id: f2'));
    return p;
  };

  it('a wave waits for the press on the command of a card done elsewhere, and says so', async () => {
    const p = start({ t1: {}, t2: NEXT }, { code: 0 });
    await p.open();
    await wave(p);
    p.edit('t1');
    await p.still(250);
    expect([p.tabs.length, p.runs(), await standOf(p)]).toEqual([0, 0, 'press']);
    const b = await boardOf(p);
    expect([b.waves[0].state, b.waves[0].stands]).toEqual(['run', [{ id: 't1', stand: 'press' }]]);
    expect(await told(b)).toEqual([PRESS, PRESS]);
    await p.press('t1');
    expect(await until(() => p.tabs.length === 1)).toBe(true);
    expect([p.runs(), await standOf(p)]).toEqual([1, '']);
    expect((await boardOf(p)).waves[0].stands).toEqual([]);
  });

  it('a wave waits for the consent to the command of a card done elsewhere, and says so', async () => {
    const p = start({ t1: {}, t2: NEXT }, { code: 0, approved: false });
    await p.open();
    await wave(p);
    p.edit('t1');
    await p.still(250);
    expect([p.tabs.length, p.runs(), await standOf(p)]).toEqual([0, 0, 'ask']);
    expect(await told(await boardOf(p))).toEqual([
      'ждёт t1: дайте согласие в карте',
      'ждёт t1: дайте согласие в карте',
    ]);
    expect((await p.handle('checkAllow', 't1', { line: LINE, pattern: LINE })).error).toBeUndefined();
    expect(await until(() => p.tabs.length === 1)).toBe(true);
  });

  it('a card done elsewhere that is closed by the person without the check lets the wave go on', async () => {
    const p = start({ t1: {}, t2: NEXT }, { code: 1 });
    await p.open();
    await wave(p);
    p.edit('t1');
    await p.still(250);
    expect(p.tabs).toEqual([]);
    expect((await p.handle('update', 't1', { status: 'готово' })).error).toBeUndefined();
    expect(await until(() => p.tabs.length === 1)).toBe(true);
    expect(p.runs()).toBe(0);
  });

  it.each([
    ['of a phase the main session makes', false],
    ['that was started here', true],
  ])('a wave waits for the press on the checker of a card %s and done elsewhere', async (_what, tab) => {
    const p = tab ? start({ t1: { status: 'в очереди', line: '' }, t2: NEXT }) : twoPhases({ line: '' });
    checkerSaysYes(p);
    await p.open();
    if (tab) await p.launch();
    await wave(p, tab ? 'f1' : 'f2', ['t2']);
    p.tabs.splice(0);
    p.edit('t1');
    await p.handle('sync');
    await until(async () => (await asksFor(p)).length || checked(p) || p.tabs.length);
    await p.still(250);
    expect([p.tabs.length, checked(p), await asksFor(p), await standOf(p)]).toEqual([0, 0, ['t1'], 'press']);
    const b = await boardOf(p);
    expect(b.waves[0].stands).toEqual([{ id: 't1', stand: 'press' }]);
    expect(b.view.phases[tab ? 'f1' : 'f2'].blocked).toMatchObject([{ id: 't2', why: 'after', ids: ['t1'] }]);
    expect(b.view.phases.f1.wait).toMatchObject([{ id: 't1', why: 'press', act: 'open' }]);
    // Only the current phase is open: that of the wave is drawn as the only one.
    const phases = b.phases.filter((f: { cards: string[] }) => f.cards.includes('t2'));
    expect(await told({ ...b, phases })).toEqual([PRESS, PRESS]);
    expect(await p.handle('firstCheck', 't1')).toEqual({ ok: true });
    expect(await until(() => p.tabs.length === 1)).toBe(true);
    expect(p.head('checked')).toMatch(/^выполнено/);
  });

  it('after the press on its command the wave waits for the one on its checker', async () => {
    const p = twoPhases({}, { code: 0 });
    checkerSaysYes(p);
    await p.open();
    await wave(p, 'f2');
    p.edit('t1');
    await p.press('t1');
    await until(() => p.head('check_result').startsWith('прошла'));
    await p.handle('sync');
    await p.still(250);
    expect([p.tabs.length, checked(p), await standOf(p)]).toEqual([0, 0, 'press']);
    expect(await p.handle('firstCheck', 't1')).toEqual({ ok: true });
    expect(await until(() => p.tabs.length === 1)).toBe(true);
  });

  it('a card of the wave itself holds the wave until the press, also an interrupted one', async () => {
    const p = start({ t1: { status: 'в очереди', line: '' }, t2: NEXT });
    checkerSaysYes(p);
    await p.open();
    await wave(p);
    expect(await until(() => p.tabs.length === 1)).toBe(true);
    p.tabs.splice(0);
    p.edit('t1');
    await p.handle('sync');
    await until(async () => (await asksFor(p)).length || checked(p) || p.tabs.length);
    await p.still(250);
    const [w] = (await boardOf(p)).waves;
    expect([w.state, w.done, w.stands, p.tabs.length]).toEqual(['run', 0, [{ id: 't1', stand: 'press' }], 0]);

    // The window is opened anew: the first board it gives must not take the wave away either.
    p.shut();
    await p.open();
    const again = await boardOf(p);
    const [cut] = again.cut;
    expect([cut?.done, cut?.stands]).toEqual([0, [{ id: 't1', stand: 'press' }]]);
    expect(await told(again)).toEqual([PRESS, PRESS]);
    expect((await p.handle('waveResume', cut.id)).error).toBeUndefined();
    await p.handle('sync');
    await p.still(250);
    expect(p.tabs).toEqual([]);
    expect(await p.handle('firstCheck', 't1')).toEqual({ ok: true });
    expect(await until(() => p.tabs.length === 1)).toBe(true);
  });

  it('an interrupted wave with nothing left but a card that waits for the press stays', async () => {
    const p = start({ t1: { status: 'в очереди', line: '' } });
    await p.open();
    await wave(p);
    expect(await until(() => p.tabs.length === 1)).toBe(true);
    p.tabs.splice(0);
    p.edit('t1');
    await p.handle('sync');
    await until(async () => (await asksFor(p)).length || p.tabs.length);
    await p.still(250);
    expect((await boardOf(p)).waves[0].state).toBe('run');
    p.shut();
    await p.open();
    expect((await boardOf(p)).cut).toHaveLength(1);
  });

  it('an update of the program stops no wave: what was done before it stays done', async () => {
    const p = twoPhases({ status: 'готово', line: '', head: 'closed: 2026-12-01 10:00\n' });
    // The project was opened by an older program: it knows the project and has no mark of what was done.
    p.set({ firstSight: { [process.platform === 'win32' ? p.project.toLowerCase() : p.project]: { cards: {} } } });
    await p.open();
    await p.handle('sync');
    await p.still(250);
    expect([await asksFor(p), await standOf(p)]).toEqual([['t1'], '']);
    await wave(p, 'f2');
    expect(await until(() => p.tabs.length === 1)).toBe(true);
    // It is so after the window was opened anew.
    p.shut();
    await p.open();
    expect(await standOf(p)).toBe('');
  });

  it('a card that waits for the press keeps its file: its checker may still return it to work', async () => {
    const p = twoPhases({ line: '', files: 'shared.txt' });
    const t2 = { ...NEXT, phase: 'f2', depends: '', files: 'shared.txt' };
    fs.writeFileSync(p.file('t2'), cardFile('t2', t2));
    checkerSaysYes(p);
    await p.open();
    p.edit('t1');
    await p.handle('sync');
    await wave(p, 'f2');
    await p.still(250);
    const b = await boardOf(p);
    expect([p.tabs.length, b.waves[0].items[0].st, b.waves[0].stands]).toEqual([
      0,
      'file',
      [{ id: 't1', stand: 'press' }],
    ]);
    const phases = b.phases.filter((x: { id: string }) => x.id === 'f2');
    expect(await told({ ...b, phases })).toEqual([PRESS, PRESS]);
    expect(await p.handle('firstCheck', 't1')).toEqual({ ok: true });
    expect(await until(() => p.tabs.length === 1)).toBe(true);
  });

  it.each([
    ['with tabs', false],
    ['of the main session', true],
  ])('a new card that comes done to a phase %s holds the wave from the first look at it', async (_what, solo) => {
    const p = solo ? twoPhases({}, { code: 0 }) : start({ t1: {}, t2: NEXT }, { code: 0 });
    checkerSaysYes(p);
    fs.rmSync(p.file('t1'));
    await p.open();
    await wave(p, solo ? 'f2' : 'f1');
    const card = { status: 'готово', created: '2030-01-01 09:00', head: 'closed: 2030-01-01 10:00\n' };
    fs.writeFileSync(p.file('t1'), cardFile('t1', card));
    await p.handle('sync');
    await p.still(400);
    expect([p.tabs.length, p.runs(), await standOf(p)]).toEqual([0, 0, 'press']);
    await p.press('t1');
    if (solo) {
      await until(async () => (await asksFor(p)).length === 1);
      expect(await p.handle('firstCheck', 't1')).toEqual({ ok: true });
    }
    expect(await until(() => p.tabs.length === 1)).toBe(true);
    expect(p.runs()).toBe(1);
  });

  it('a wave says that the checker of a card waits for the answer about the folder', async () => {
    const p = twoPhases({ line: '' });
    checkerSaysYes(p);
    await p.open();
    await wave(p, 'f2');
    p.edit('t1');
    await p.handle('sync');
    await p.still(250);
    fast.distrust(p.project);
    expect(await p.handle('firstCheck', 't1')).toEqual({ ok: true });
    expect(await until(async () => (await standOf(p)) === 'trust')).toBe(true);
    expect([p.tabs.length, checked(p)]).toEqual([0, 0]);
    fast.trust(p.project);
    expect(await until(() => p.tabs.length === 1)).toBe(true);
  });

  it('a card nothing waits for stays with the done ones, with its button', async () => {
    const p = start({ t1: { line: '' } }, SOLO);
    await p.open();
    p.edit('t1');
    await p.handle('sync');
    await p.still(250);
    const b = await boardOf(p);
    expect([await asksFor(p), b.view.phases.f1.done, b.view.phases.f1.wait]).toEqual([['t1'], ['t1'], []]);
  });

  it('whatever a wave waits for has a button', async () => {
    const p = start({ t1: { status: 'в очереди', line: '' }, t2: NEXT });
    await p.open();
    await wave(p, 'f1', ['t2']);
    p.edit('t1');
    expect(await until(() => p.tabs.length === 1)).toBe(true);
    expect(await asksFor(p)).toEqual([]);
  });

  it('a wave that waits for the answer about the folder names the folder', async () => {
    const p = start({ t1: {}, t2: NEXT }, { code: 0 });
    await p.open();
    await wave(p);
    p.edit('t1');
    await p.still(250);
    fast.distrust(p.project);
    await p.press('t1');
    expect(await until(async () => (await standOf(p)) === 'trust')).toBe(true);
    const b = await boardOf(p);
    expect(b.waves[0].stands).toEqual([{ id: 't1', stand: 'trust' }]);
    expect(await told(b)).toEqual(['ждёт t1: ответьте на вопрос о папке', 'ждёт t1: ответьте на вопрос о папке']);
    expect([p.tabs.length, p.runs()]).toEqual([0, 0]);
    fast.trust(p.project);
    expect(await until(() => p.runs() === 1)).toBe(true);
  });

  /** Does this between the look at the tabs and the step of the wave that comes after it, once. */
  const between = (act: () => void) => {
    const prime = board.prime.bind(board);
    const was = { done: false };
    vi.spyOn(board, 'prime').mockImplementation((...a: unknown[]) => {
      if (!was.done && /\bpump\b/.test(new Error('who asks').stack ?? '')) {
        was.done = true;
        act();
      }
      return prime(...a);
    });
    return was;
  };

  it('a wave waits for the press on a "done" that comes between the look at the tabs and its own step', async () => {
    const p = start({ t1: { status: 'в очереди', line: '' } });
    checkerSaysYes(p);
    await p.open();
    await wave(p);
    const came = between(() => {
      p.tabs.splice(0);
      p.edit();
    });
    await p.handle('sync');
    expect(await until(async () => (await standOf(p)) === 'press')).toBe(true);
    await p.still(250);
    expect([came.done, (await boardOf(p)).waves[0].state, checked(p)]).toEqual([true, 'run', 0]);
    expect(await p.handle('firstCheck', 't1')).toEqual({ ok: true });
    expect(await until(async () => (await boardOf(p)).waves[0].state === 'done')).toBe(true);
    expect(p.head('checked')).toMatch(/^выполнено/);
  });

  /** A card made elsewhere that comes done, while a wave with the next one goes. */
  const comes = async (o: { approved?: boolean; created?: string; line?: string; code?: number }) => {
    const p = start({ t1: {}, t2: NEXT }, { code: o.code ?? 0, approved: o.approved });
    fs.rmSync(p.file('t1'));
    await p.open();
    await wave(p);
    const { created, line } = o;
    fs.writeFileSync(
      p.file('t1'),
      cardFile('t1', { status: 'готово', created, line, head: 'closed: 2030-01-01 10:00\n' }),
    );
    await p.handle('sync');
    await p.still(400);
    return p;
  };
  const AGES = [
    ['later than the first look at the board', '2030-01-01 09:00'],
    ['before the first look at the board', '2020-01-01 09:00'],
  ];
  it.each(AGES)(
    'a new card that comes done, made %s, waits for the consent, and that is the press',
    async (_w, created) => {
      const p = await comes({ approved: false, created });
      const file = p.text();
      const b = await boardOf(p);
      // Only the wave waits: for the report of the phase and for the automations the card is as done as before.
      expect([p.tabs.length, p.runs(), await standOf(p), !!b.cards[0].grading]).toEqual([0, 0, 'ask', false]);
      expect(b.view.phases.f1.wait).toMatchObject([{ id: 't1', why: 'ask', act: 'open' }]);
      const says = 'ждёт t1: дайте согласие в карте';
      expect(await told(b)).toEqual([says, says]);
      expect((await p.handle('checkState', 't1')).st).toBe('new');
      expect(p.text()).toBe(file);
      expect((await p.handle('checkAllow', 't1', { line: LINE, pattern: LINE })).error).toBeUndefined();
      expect(await until(() => p.tabs.length === 1)).toBe(true);
      expect([p.runs(), await standOf(p)]).toEqual([1, '']);
    },
  );

  it('a new card that comes done, made before the first look at the board, has its press', async () => {
    const p = await comes({ created: '2020-01-01 09:00' });
    expect([p.tabs.length, p.runs(), await standOf(p)]).toEqual([0, 0, 'press']);
    await p.press('t1');
    expect(await until(() => p.tabs.length === 1)).toBe(true);
    expect(p.runs()).toBe(1);
  });

  it('a wave waits on when the check of a new card is red after the press', async () => {
    const p = await comes({ created: '2020-01-01 09:00', code: 1 });
    await p.press('t1');
    await until(() => p.status() === 'ждёт ответа');
    await p.still(250);
    expect([p.tabs.length, p.runs()]).toEqual([0, 1]);
  });

  it('the person may take such a card without the check, and the wave goes on', async () => {
    const p = await comes({ approved: false, created: '2020-01-01 09:00' });
    expect((await p.handle('update', 't1', { status: 'готово' })).error).toBeUndefined();
    expect(await until(() => p.tabs.length === 1)).toBe(true);
    expect(p.runs()).toBe(0);
  });

  it('a wave goes on past a new card whose command is never run', async () => {
    const p = await comes({ approved: false, line: 'node a.cjs && node b.cjs' });
    expect((await p.handle('checkState', 't1')).why).toBeTruthy();
    expect(await until(() => p.tabs.length === 1)).toBe(true);
    expect(await standOf(p)).toBe('');
  });

  it('a card of the wave that was seen paused and is done elsewhere waits for its press', async () => {
    const p = start({ t1: { status: 'в очереди', line: '' }, t2: NEXT });
    checkerSaysYes(p);
    await p.open();
    await waveOpens(p);
    p.tabs.splice(0);
    await p.handle('sync');
    await until(() => p.status() === 'пауза');
    await p.still();
    p.edit();
    await p.handle('sync');
    await p.still(250);
    const [w] = (await boardOf(p)).waves;
    expect([w.state, w.done, w.stands, p.tabs.length, await asksFor(p)]).toEqual([
      'run',
      0,
      [{ id: 't1', stand: 'press' }],
      0,
      ['t1'],
    ]);
    expect(await p.handle('firstCheck', 't1')).toEqual({ ok: true });
    expect(await until(() => p.tabs.length === 1)).toBe(true);
    expect(p.head('checked')).toMatch(/^выполнено/);
  });

  it('a card that was checked here and comes with another "done" waits for the press again', async () => {
    const p = twoPhases({ line: '' });
    checkerSaysYes(p);
    await p.open();
    p.edit();
    await p.handle('sync');
    await p.still(250);
    expect(await p.handle('firstCheck', 't1')).toEqual({ ok: true });
    await until(() => p.head('checked'));
    await p.handle('sync');
    await p.still(250);
    const [first, went] = [p.text(), checked(p)];
    const other = first.replace(/^checked: .*\n/m, '').replace(/^closed: .*$/m, 'closed: 2030-01-01 10:00');
    const came = between(() => fs.writeFileSync(p.file('t1'), other));
    await wave(p, 'f2');
    await until(() => came.done);
    await p.still(250);
    expect([p.tabs.length, await standOf(p), await asksFor(p)]).toEqual([0, 'press', ['t1']]);
    // The one that was checked is back, as with a branch: it needs no second check.
    fs.writeFileSync(p.file('t1'), first);
    expect(await until(() => p.tabs.length === 1)).toBe(true);
    await p.still(250);
    expect([checked(p), await asksFor(p)]).toEqual([went, []]);
    // Taken back into work it is another "done", even with the same time.
    fs.writeFileSync(p.file('t1'), other);
    await until(async () => (await asksFor(p)).length === 1);
    p.put('в работе');
    await p.handle('sync');
    await p.still(250);
    fs.writeFileSync(p.file('t1'), first);
    await until(async () => (await asksFor(p)).length === 1);
    // And the other one, when the person asks for it.
    fs.writeFileSync(p.file('t1'), other);
    await until(async () => (await asksFor(p)).length === 1);
    expect(await p.handle('firstCheck', 't1')).toEqual({ ok: true });
    await until(() => p.head('checked'));
    expect(await asksFor(p)).toEqual([]);
  });

  /** The waits of the wave that come from a card nobody has pressed for: how it comes to one, what the row says, what the person does. */
  const WAITS: [string, string, () => Promise<Plugin>, (p: Plugin) => Promise<any>][] = [
    [
      'the consent of a new card',
      'ждёт t1: дайте согласие в карте',
      () => comes({ approved: false }),
      (p) => p.handle('checkAllow', 't1', { line: LINE, pattern: LINE }),
    ],
    [
      'the press on a card seen paused',
      PRESS,
      async () => {
        const p = start({ t1: { status: 'в очереди', line: '' }, t2: NEXT });
        await p.open();
        await waveOpens(p);
        p.tabs.splice(0);
        await p.handle('sync');
        await until(() => p.status() === 'пауза');
        await p.still();
        p.edit();
        return p;
      },
      (p) => p.handle('firstCheck', 't1'),
    ],
    [
      'the press on another "done" of a checked card',
      PRESS,
      async () => {
        const p = twoPhases({ line: '' });
        checkerSaysYes(p);
        await p.open();
        p.edit();
        await until(async () => (await asksFor(p)).length === 1);
        await p.handle('firstCheck', 't1');
        await until(() => p.head('checked'));
        await p.handle('sync');
        await p.still(250);
        const other = p
          .text()
          .replace(/^checked: .*\n/m, '')
          .replace(/^closed: .*$/m, 'closed: 2030-01-01 10:00');
        fs.writeFileSync(p.file('t1'), other);
        await p.handle('sync');
        await wave(p, 'f2');
        return p;
      },
      (p) => p.handle('firstCheck', 't1'),
    ],
  ];
  it.each(WAITS)(
    'a wave that waits for %s says so, also in a new window, and names the folder when it waits for that',
    async (_what, says, make, act) => {
      const p = await make();
      checkerSaysYes(p);
      await p.handle('sync');
      await p.still(250);
      const look = async () => {
        const b = await boardOf(p);
        return told({ ...b, phases: b.phases.filter((f: { cards: string[] }) => f.cards.includes('t2')) });
      };
      expect([await look(), p.tabs.length]).toEqual([[says, says], 0]);

      p.shut();
      await p.open();
      expect(await look()).toEqual([says, says]);
      const [cut] = (await boardOf(p)).cut;
      expect((await p.handle('waveResume', cut.id)).error).toBeUndefined();
      await p.handle('sync');
      await p.still(250);
      expect([await look(), p.tabs.length]).toEqual([[says, says], 0]);

      fast.distrust(p.project);
      expect((await act(p)).error).toBeUndefined();
      expect(await until(async () => (await standOf(p)) === 'trust')).toBe(true);
      const folder = 'ждёт t1: ответьте на вопрос о папке';
      expect([await look(), p.tabs.length]).toEqual([[folder, folder], 0]);
      fast.trust(p.project);
      expect(await until(() => p.tabs.length === 1)).toBe(true);
    },
  );

  it('a wave waits for the word of the checker on a card whose tab is gone, and counts it as going until then', async () => {
    const p = start({ t1: { status: 'в очереди', line: '' }, t2: { status: 'в очереди', line: '' } });
    checkerSaysYes(p);
    await p.open();
    await waveOpens(p, 2);
    p.tabs.splice(0, 1);
    await p.handle('sync');
    await until(() => p.status() === 'пауза');
    await p.still();
    p.edit();
    await p.handle('sync');
    await p.still(250);
    fast.distrust(p.project);
    expect(await p.handle('firstCheck', 't1')).toEqual({ ok: true });
    await until(async () => (await standOf(p)) === 'trust');
    await p.handle('sync');
    await p.still(250);
    const item = async () => (await boardOf(p)).waves[0].items.find((x: { id: string }) => x.id === 't1').st;
    expect([await item(), (await boardOf(p)).waves[0].done]).toEqual(['run', 0]);
    fast.trust(p.project);
    expect(await until(async () => (await item()) === 'done')).toBe(true);
    expect(p.head('checked')).toMatch(/^выполнено/);
  });

  it('a "done" that takes the place of the one its checker looks at waits for a press of its own', async () => {
    const p = twoPhases({ line: '' });
    checkerSaysYes(p);
    const checker = path.join(p.project, '..', 'checker.js');
    const hold = path.join(p.project, '..', 'checker-hold');
    const wait = `while (require('fs').existsSync(${JSON.stringify(hold)})) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);\n`;
    fs.writeFileSync(checker, wait + CHECKER_YES);
    fs.writeFileSync(hold, '');
    await p.open();
    p.edit();
    await until(async () => (await asksFor(p)).length === 1);
    expect(await p.handle('firstCheck', 't1')).toEqual({ ok: true });
    await until(() => checked(p) > 0);
    fs.writeFileSync(p.file('t1'), p.text().replace(/^closed: .*$/m, 'closed: 2030-01-01 10:00'));
    await p.handle('sync');
    fs.rmSync(hold);
    await until(() => p.head('checked'));
    expect(await until(async () => (await asksFor(p)).length === 1)).toBe(true);
    expect(await standOf(p)).toBe('press');
  });

  it.each([
    ['was done before the first look at the board', 'before'],
    ['was closed on this computer', 'here'],
  ])('a wave goes on past a card with a command nobody has approved that %s', async (_what, how) => {
    const old = { status: 'готово', head: 'closed: 2026-12-01 10:00\n' };
    const p = start({ t1: old, t2: NEXT }, { approved: false });
    if (how === 'here') {
      fs.rmSync(p.file('t1'));
      await p.open();
      fs.writeFileSync(p.file('t1'), cardFile('t1', old));
      rule.closedHere(p.data, p.project, board.oneCard(p.project, 't1'));
    } else await p.open();
    await wave(p);
    expect(await until(() => p.tabs.length === 1)).toBe(true);
    expect([p.runs(), await standOf(p)]).toEqual([0, '']);
  });

  // ── What the wave says of its waits, and what it reads for that ──

  const approvals = (p: Plugin) => {
    const dir = path.join(p.data, 'check-allow');
    return path.join(
      dir,
      fs.readdirSync(dir).find((f) => f.endsWith('.json'))!,
    );
  };
  const isApprovals = (f: unknown) => path.basename(path.dirname(String(f))) === 'check-allow';

  it('approvals another program holds for a moment are read all the same', () => {
    const p = start();
    approvals(p);
    const card = { id: 't1', check_run: LINE };
    for (const name of ['readFileSync', 'statSync'] as const) {
      const real = fs[name] as (...a: any[]) => any;
      let left = 3;
      const spy = vi.spyOn(fs, name).mockImplementation(((...a: any[]) => {
        if (isApprovals(a[0]) && left-- > 0) throw Object.assign(new Error('held'), { code: 'EBUSY' });
        return real(...a);
      }) as any);
      expect([allow.verdict(p.data, p.project, card).st, left], name).toEqual(['ok', -1]);
      spy.mockRestore();
    }
  });

  it('approvals another program keeps holding are waited for once, and then tried without a wait until they can be read', () => {
    const p = start();
    approvals(p);
    const card = { id: 't1', check_run: LINE };
    const real = fs.readFileSync as (...a: any[]) => any;
    let held = Infinity;
    let tries = 0;
    vi.spyOn(fs, 'readFileSync').mockImplementation(((...a: any[]) => {
      if (isApprovals(a[0]) && ++tries <= held) throw Object.assign(new Error('held'), { code: 'EBUSY' });
      return real(...a);
    }) as any);
    const look = () => {
      tries = 0;
      return [allow.verdict(p.data, p.project, card).st, tries];
    };
    expect([look(), look(), look()]).toEqual([
      ['broken', 5],
      ['broken', 1],
      ['broken', 1],
    ]);
    // The file is whole: the person is not told to delete it.
    expect(allow.verdict(p.data, p.project, card)).toMatchObject({ st: 'broken', held: true });
    held = 0;
    expect(look()).toEqual(['ok', 1]);
    held = 3;
    expect(look()).toEqual(['ok', 4]);
  });

  it.each([
    ['new', ''],
    ['seen here at work', 'seen'],
    ['seen here at work, without its command now', 'erased'],
  ])('a wave waits while the approvals cannot be read, for a card %s, and says so', async (_what, how) => {
    const p = start({ t1: {}, t2: NEXT }, { code: 0 });
    if (!how) fs.rmSync(p.file('t1'));
    await p.open();
    await wave(p);
    const file = approvals(p);
    const was = fs.readFileSync(file);
    fs.writeFileSync(file, '{');
    if (how) {
      if (how === 'erased') fs.writeFileSync(p.file('t1'), p.text().replace(/^check_run: .*\n/m, ''));
      p.edit();
    } else fs.writeFileSync(p.file('t1'), cardFile('t1', { status: 'готово', head: 'closed: 2030-01-01 10:00\n' }));
    await p.handle('sync');
    await p.still(400);
    expect([p.tabs.length, p.runs(), await standOf(p)]).toEqual([0, 0, 'list']);
    const b = await boardOf(p);
    const says = 'ждёт t1: список согласий не читается, что делать — в карте';
    expect(await told(b)).toEqual([says, says]);
    expect(b.view.phases.f1.wait).toMatchObject([{ id: 't1', why: 'list', act: 'open' }]);
    // The card says what to do, and with which file.
    expect(await p.handle('checkState', 't1')).toMatchObject({ st: 'broken', what: file });
    p.save();
    if (how) expect((await p.cli(['status'])).out).toContain('список согласий на команды проверки не читается');
    // As soon as they can be read, the person is asked for what the card waits for.
    fs.writeFileSync(file, was);
    const next = how === 'erased' ? 'ask' : 'press';
    const shown = (m: { type: string; data: any }) =>
      m.type === 'board' && m.data.cards.some((c: any) => c.id === 't1' && c.stand === next);
    expect(await until(() => p.sent.some(shown))).toBe(true);
    expect(p.tabs).toEqual([]);
  });

  it.each([
    ['with the same time', 'closed: 2026-12-01 10:00\n'],
    ['without a time', ''],
  ])('a card done before, taken into work again and done elsewhere %s, waits for its press', async (_what, head) => {
    const old = { status: 'готово', line: '', head };
    const p = start({ t1: old, t2: NEXT });
    checkerSaysYes(p);
    await p.open();
    expect(await standOf(p)).toBe('');
    p.put('в очереди');
    await p.handle('sync');
    await p.still(250);
    await p.launch();
    p.tabs.splice(0);
    // The program has seen that the tab is gone: with an answer of the daemon from before that it is right to check the card by itself.
    await p.handle('sync');
    await until(() => p.status() === 'пауза');
    await p.still();
    fs.writeFileSync(p.file('t1'), cardFile('t1', old));
    await p.handle('sync');
    await wave(p, 'f1', ['t2']);
    await p.still(250);
    expect([p.tabs.length, await asksFor(p), await standOf(p)]).toEqual([0, ['t1'], 'press']);
    expect(await p.handle('firstCheck', 't1')).toEqual({ ok: true });
    expect(await until(() => p.tabs.length === 1)).toBe(true);
  });

  it('a card with a command done before, back in work with no agent here and done again with the same time, waits for its press', async () => {
    const old = { status: 'готово', head: 'closed: 2026-12-01 10:00\n' };
    const p = start({ t1: old, t2: NEXT }, { code: 0 });
    await p.open();
    expect(await standOf(p)).toBe('');
    p.put('в работе');
    await p.handle('sync');
    await p.still(250);
    fs.writeFileSync(p.file('t1'), cardFile('t1', old));
    await p.handle('sync');
    await wave(p);
    await p.still(250);
    expect([p.tabs.length, p.runs(), await standOf(p)]).toEqual([0, 0, 'press']);
    await p.press();
    expect(await until(() => p.tabs.length === 1)).toBe(true);
  });

  const BAD = 'node a.cjs && node b.cjs';
  it('a wave that waits for a card with a command that is never run says that, and goes on to the press when it is mended', async () => {
    const p = start({ t1: { line: BAD }, t2: NEXT }, { code: 0 });
    await p.open();
    await wave(p);
    p.edit();
    await p.still(250);
    expect([p.tabs.length, await standOf(p)]).toEqual([0, 'bad']);
    const b = await boardOf(p);
    const says = 'ждёт t1: такую команду проверки программа не запускает, исправьте её в файле карты';
    expect(await told(b)).toEqual([says, says]);
    expect(b.view.phases.f1.wait).toMatchObject([{ id: 't1', why: 'bad', act: 'open' }]);
    expect(await picture(b)).not.toMatch(/согласи/);
    const s = await p.handle('checkState', 't1');
    expect([!!s.why, s.press]).toEqual([true, undefined]);
    p.save();
    expect((await p.cli(['status'])).out).toContain('такую команду проверки программа не запускает');
    fs.writeFileSync(p.file('t1'), p.text().replace(BAD, LINE));
    await p.press();
    expect(await until(() => p.tabs.length === 1)).toBe(true);
  });

  const AWAY = 't1: закончено в другом месте, волна не ждёт';
  /** What the wave says of the cards it goes on without. */
  const without = async (p: Plugin) => {
    const b = await boardOf(p);
    const [w] = [...b.waves, ...b.cut];
    return [w.away.map((x: { id: string }) => x.id), /<div class="wx away">([^<]*)</.exec(await picture(b))?.[1] ?? ''];
  };
  it.each([
    ['without a command', '', AWAY],
    ['with a command that is never run', BAD, 't1: такую команду проверки программа не запускает, волна не ждёт'],
  ])('a wave goes on without a card %s that came done from elsewhere, and says why', async (_what, line, says) => {
    const p = await comes({ line });
    expect([p.tabs.length, await standOf(p), await without(p)]).toEqual([1, '', [['t1'], says]]);
    p.shut();
    await p.open();
    expect(await without(p)).toEqual([['t1'], says]);
  });

  it.each([
    ['with a command now', LINE, [0, 'press', [], '']],
    ['without a command', '', [1, '', ['t1'], AWAY]],
  ])(
    'a card done before, back in work and done again %s is not one from before where nothing is led',
    async (_what, line, expected) => {
      const old = { status: 'готово', line: '', head: 'closed: 2026-12-01 10:00\n' };
      const p = start({ t1: old, t2: NEXT }, { code: 0 });
      await p.open();
      p.put('в работе');
      await p.handle('sync');
      await p.still(250);
      fs.writeFileSync(p.file('t1'), cardFile('t1', { ...old, line }));
      await p.handle('sync');
      await wave(p);
      await p.still(400);
      expect([p.tabs.length, await standOf(p), ...(await without(p))]).toEqual(expected);
    },
  );

  /** The phase of the main session, with the checker switched off; the wave is in the next phase. */
  const unchecked = async (how: 'elsewhere' | 'closed' | 'at work') => {
    const p = twoPhases({ line: '' });
    fs.writeFileSync(path.join(path.dirname(p.file('t1')), 'passport.md'), '---\ncard_check: нет\n---\n# Shop\n');
    if (how === 'elsewhere') fs.rmSync(p.file('t1'));
    await p.open();
    fs.writeFileSync(p.file('t1'), cardFile('t1', { status: 'готово', line: '', head: 'closed: 2030-01-01 10:00\n' }));
    if (how === 'closed') rule.closedHere(p.data, p.project, board.oneCard(p.project, 't1'));
    await p.handle('sync');
    await p.still(250);
    await wave(p, 'f2');
    expect(await until(() => p.tabs.length === 1)).toBe(true);
    expect([await standOf(p), await asksFor(p)]).toEqual(['', []]);
    return p;
  };
  it('a wave goes on past a card done elsewhere when the checker is switched off, and says so, also in a new window', async () => {
    const p = await unchecked('elsewhere');
    expect(await without(p)).toEqual([['t1'], AWAY]);
    p.shut();
    await p.open();
    expect(await without(p)).toEqual([['t1'], AWAY]);
    // Worked on and closed here, it is not from elsewhere any more.
    p.put('в работе');
    await p.handle('sync');
    await p.handle('update', 't1', { status: 'готово' });
    await p.still(250);
    expect(await without(p)).toEqual([[], '']);
  });

  it.each(['closed', 'at work'] as const)(
    'a card seen here %s with the checker switched off is not said to be finished elsewhere',
    async (how) => {
      expect(await without(await unchecked(how))).toEqual([[], '']);
    },
  );

  it('a card done before the first look is not said to be finished elsewhere', async () => {
    const p = start({ t1: { status: 'готово', line: '', head: 'closed: 2026-12-01 10:00\n' }, t2: NEXT });
    await p.open();
    await waveOpens(p);
    expect([p.tabs.length, await without(p)]).toEqual([1, [[], '']]);
  });

  it('a card an agent of this program did is not said to be finished elsewhere', async () => {
    const p = start({ t1: { status: 'в очереди', line: '' }, t2: NEXT });
    checkerSaysYes(p);
    await p.open();
    await waveOpens(p);
    p.tabs.splice(0);
    // The program has seen that the tab is gone: with an answer of the daemon from before that it is right to check the card by itself.
    await p.handle('sync');
    await until(() => p.status() === 'пауза');
    await p.still();
    p.edit();
    await until(async () => (await asksFor(p)).length === 1);
    await p.handle('firstCheck', 't1');
    expect(await until(() => p.tabs.length === 1)).toBe(true);
    expect(await without(p)).toEqual([[], '']);
  });

  it('a card whose command has passed here is not said to be finished elsewhere', async () => {
    const p = await comes({ created: '2020-01-01 09:00' });
    await p.press();
    expect(await until(() => p.tabs.length === 1)).toBe(true);
    expect(await without(p)).toEqual([[], '']);
  });

  it('a card the person has closed here is not said to be finished elsewhere', async () => {
    const p = await comes({ line: '' });
    p.put('в работе');
    await p.handle('sync');
    await p.handle('update', 't1', { status: 'готово' });
    await p.still(250);
    expect(await without(p)).toEqual([[], '']);
  });

  it('with the checker switched off another "done" is written down once', async () => {
    const p = twoPhases({ line: '' });
    checkerSaysYes(p);
    await p.open();
    p.edit();
    await until(async () => (await asksFor(p)).length === 1);
    await p.handle('firstCheck', 't1');
    await until(() => p.head('checked'));
    await p.handle('sync');
    await p.still(250);
    fs.writeFileSync(path.join(path.dirname(p.file('t1')), 'passport.md'), '---\ncard_check: нет\n---\n# Shop\n');
    fs.writeFileSync(p.file('t1'), p.text().replace(/^closed: .*$/m, 'closed: 2030-01-01 10:00'));
    for (let i = 0; i < 5; i++) await p.handle('sync');
    await p.still(250);
    expect(p.log.filter((l) => l.startsWith('t1: проверяющий не запускается'))).toHaveLength(1);
  });

  it.each([
    ['readable', ''],
    ['broken', ''],
    ['held by another program', 'readFileSync'],
    ['held by another program before they are opened', 'statSync'],
  ] as const)('a look at the board reads the approvals once, however many cards wait: %s', async (how, held) => {
    const count = async (n: number) => {
      const cards: Record<string, Card> = { t1: {}, t2: { ...NEXT, depends: '' } };
      for (let i = 0; i < n; i++) cards[`t${10 + i}`] = {};
      const p = start(cards, { code: 0 });
      await p.open();
      await wave(p, 'f1', ['t2']);
      for (let i = 0; i < n; i++) {
        fs.writeFileSync(
          p.file(`t${10 + i}`),
          cardFile(`t${10 + i}`, { status: 'готово', head: 'closed: 2030-01-01 10:00\n' }),
        );
        fs.writeFileSync(
          p.file(`t${30 + i}`),
          cardFile(`t${30 + i}`, { status: 'готово', head: 'closed: 2030-01-01 10:00\n' }),
        );
      }
      if (how === 'broken') fs.writeFileSync(approvals(p), '{');
      const name = held || 'readFileSync';
      const real = fs[name] as (...a: any[]) => any;
      let reads = 0;
      const spy = vi.spyOn(fs, name).mockImplementation(((...a: any[]) => {
        if (isApprovals(a[0])) {
          reads++;
          if (held) throw Object.assign(new Error('held'), { code: 'EBUSY' });
        }
        return real(...a);
      }) as any);
      await p.handle('sync');
      await p.still(400);
      reads = 0;
      const b = await boardOf(p);
      const now = reads;
      spy.mockRestore();
      expect(b.cards.filter((c: any) => c.stand === (how === 'readable' ? 'press' : 'list'))).toHaveLength(2 * n);
      p.shut();
      return now;
    };
    // Each look at the board reads them once, and a few looks go beside the answer: fewer reads than the cards that wait.
    expect(await count(8)).toBeLessThan(16);
  });

  it('the words of what to do go on in the next line also in a row nobody could be told of', async () => {
    const p = start({ t1: {}, t2: NEXT }, { code: 0 });
    await p.open();
    await wave(p);
    p.edit('t1');
    await p.still(250);
    const b = await boardOf(p);
    b.cards.find((c: { id: string }) => c.id === 't2').untold = 'no tab';
    const row = /data-id="t2".*?<span class="(meta[^"]*)"/s.exec(await picture(b, 'f1'))![1]!;
    expect(row.split(' ').sort()).toEqual(['meta', 'says', 'warn']);
  });

  it.each([
    ['the check of its command', LINE],
    ['its checker', ''],
  ])(
    'a card whose tab is closed and that waits for the press on %s leaves its place to the wave',
    async (_what, line) => {
      const p = start({ t1: { status: 'в очереди', line }, t2: { ...NEXT, depends: '' } }, { code: 0 });
      checkerSaysYes(p);
      p.set({ maxRuns: 1 });
      await p.open();
      await p.launch();
      const used = async () => (await boardOf(p)).slots.used;
      expect(await used()).toBe(1);
      p.tabs[0].alive = false;
      p.edit();
      await p.handle('sync');
      await until(async () => (await standOf(p)) === 'press');
      expect(await used()).toBe(0);
      await wave(p, 'f1', ['t2']);
      expect(await until(() => p.tabs.length === 2)).toBe(true);
      // Back in work it takes its place at once, before the tabs are asked again.
      p.daemon.lost = true;
      p.put('в работе');
      expect(await used()).toBe(2);
    },
  );
});
