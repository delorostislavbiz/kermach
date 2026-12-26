// A card with a check command is "done" only after the command has passed, whatever way "done" came: kermach roadmap close,
// the window, a job on credits, an edit of the file. The real main part of the roadmap and the built CLI on a board of files;
// the command is a script of the test, which writes down that it was run.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.join(import.meta.dirname, '..', '..');
const CLI = path.join(ROOT, 'dist', 'bin', 'kermach.cjs');
const guard = require('../guard.cjs');
const board = require('../../plugins/roadmap/board.js');
const credits = require('../../plugins/credits/main.js');
const allow = require('../../plugins/roadmap/check-allow.js');
const rule = require('../../plugins/roadmap/check-close.js');

const LINE = 'node check.cjs';
const PHASE = '---\nid: f1\nstatus: идёт\n---\n# Phase\nЦель: a phase.\nПризнаки готовности:\n- [ ] one\n';
/** Writes down its run outside of the project and ends as the file `code` says. */
const CHECK = `const fs = require('fs');
fs.appendFileSync('../runs.txt', 'run\\n');
console.log('total 1180, expected 1200');
process.exit(Number(fs.readFileSync('../code', 'utf8')));
`;
type Card = { status?: string; line?: string; depends?: string; files?: string };
const cardFile = (id: string, c: Card) =>
  `---\nid: ${id}\nphase: f1\nstatus: ${c.status ?? 'в работе'}\nkind: сделать\nagent: claude\nmodel: sonnet\ndepends: [${c.depends ?? ''}]\nhuman: без человека\ncreated: 2020-01-01 09:00\n${c.line === '' ? '' : `check_run: ${c.line ?? LINE}\n`}---\n# Card ${id}\nЧто сделать: one line.\nЗачем: a check.\nФайлы: \`${c.files ?? `${id}.txt`}\`.\nКак проверить: the command.\nОсобые указания: —\nЧто сделано: —\nДоказательство: —\n`;

const rest = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const until = async (what: () => unknown, ms = 15000) => {
  for (const end = Date.now() + ms; Date.now() < end; await rest(25)) if (what()) return true;
  return !!what();
};

const open: { stop: () => void; dir: string }[] = [];
// The checker agent comes after the check; here it is a program that does not exist, so no real agent is started.
beforeEach(() => void vi.stubEnv('KERMACH_GRADER', path.join(import.meta.dirname, 'no-such-checker.exe')));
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
});
beforeAll(() => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-check-close-set-'));
  fs.writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ lang: 'en' }));
  require('../../dist/main/settings.js').load(data);
  fs.rmSync(data, { recursive: true, force: true });
});

function start(cards: Record<string, Card> = { t1: {} }, o: { code?: number; approved?: boolean; git?: boolean } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-check-close-'));
  const project = path.join(dir, 'shop');
  const root = path.join(project, '.kermach', 'roadmap');
  const data = path.join(dir, 'data', 'plugins-data', 'roadmap');
  fs.mkdirSync(root, { recursive: true });
  fs.mkdirSync(data, { recursive: true });
  fs.writeFileSync(path.join(project, 'check.cjs'), CHECK);
  fs.writeFileSync(path.join(dir, 'code'), String(o.code ?? 1));
  fs.writeFileSync(path.join(root, 'f1.md'), PHASE);
  for (const [id, c] of Object.entries(cards)) fs.writeFileSync(path.join(root, `${id}.md`), cardFile(id, c));
  if (o.git) execFileSync('git', ['init', '-q'], { cwd: project });
  if (o.approved !== false)
    allow.approve(data, project, { id: 't0', check_run: LINE }, { line: LINE, pattern: LINE, at: '2020-01-01 09:00' });
  let bag: any = { stall: { pollSec: 0.04, firstSec: 0.04, gatherSec: 0.04 } };
  const tabs: any[] = [];
  const log: string[] = [];
  const typed: { sid: string; text: string }[] = [];
  const notes: string[] = [];
  const make = () =>
    require('../../plugins/roadmap/main.js')({
      id: 'roadmap',
      project: { id: 'p1', name: 'shop', path: project },
      dataDir: data,
      log: (m: string) => log.push(m),
      settings: { get: () => structuredClone(bag), set: (v: any) => (bag = structuredClone(v)) },
      send: () => true,
      readTab: async () => ({ text: '' }),
      writeTab: async (sid: string, text: string) => {
        typed.push({ sid, text });
        return { ok: true };
      },
      terminals: async () => ({ tabs: structuredClone(tabs), waiting: [] }),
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
    file,
    text: (id = 't1') => fs.readFileSync(file(id), 'utf8'),
    status: (id = 't1') => /^status: (.*)$/m.exec(p.text(id))![1],
    head: (key: string, id = 't1') => (new RegExp(`^${key}: (.*)$`, 'm').exec(p.text(id)) ?? ['', ''])[1],
    runs: () =>
      (fs.existsSync(path.join(dir, 'runs.txt')) ? fs.readFileSync(path.join(dir, 'runs.txt'), 'utf8') : '').split('\n')
        .length - 1,
    code: (n: number) => fs.writeFileSync(path.join(dir, 'code'), String(n)),
    /** The agent has worked: a file of the project is another one now. */
    work: (text: string) => fs.writeFileSync(path.join(project, 't1.txt'), text),
    handle: (...a: any[]): Promise<any> => api.handle(...a),
    /** The window is opened and has read the board. */
    open: async () => {
      api = make();
      await api.handle('board');
      await rest(600);
    },
    shut: () => api.stop('test'),
    set: (v: Record<string, unknown>) => (bag = { ...bag, ...v }),
    /** "Done" written into the file, past the program. */
    edit: (id = 't1', more = '') =>
      fs.writeFileSync(
        file(id),
        p
          .text(id)
          .replace(/^closed: .*\n/m, '')
          .replace(/^status: .*$/m, () => `status: готово\nclosed: ${board.stamp()}${more}`),
      ),
    /** The launch of the card and "done" from its agent. */
    launch: async (id = 't1') => {
      const r = await api.handle('run', id, {});
      expect(r.error).toBeUndefined();
      await until(() => p.status(id) === 'в работе');
      await rest(300);
    },
    close: (id = 't1', card = 't1', cwd = project) => {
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
    'an edit of the file, with no agent of the program',
    { t1: {} },
    async (p) => {
      await p.open();
      p.edit();
    },
  ],
  [
    'a job on credits that says "passed"',
    { t1: { status: 'в очереди' } },
    async (p) => {
      await p.open();
      const r = await p.handle('creditsSend', 't1');
      expect(r.error).toBeUndefined();
      credits.patchHead(path.join(p.project, credits.DIR, `${r.id}.md`), {
        status: 'прошло',
        result: 'прошло',
        closed: board.stamp(),
      });
      p.shut();
      await p.open();
    },
  ],
];

describe('"done" and the check command of the card', { timeout: 60000 }, () => {
  describe.each(WAYS)('%s', (_way, cards, done) => {
    it('a red check does not leave the card done', async () => {
      const p = start(cards);
      await done(p);
      await until(() => p.runs() > 0 && p.status() !== 'готово', 8000);
      expect(p.status(), 'the card is left done').not.toBe('готово');
      expect(p.runs(), 'the command was run').toBe(1);
      expect(p.head('check_result')).toMatch(/^не прошла, код 1 — \d{4}-\d\d-\d\d \d\d:\d\d$/);
    });
    it('a green check leaves it done and is not made twice', async () => {
      const p = start(cards, { code: 0 });
      await done(p);
      await until(() => p.head('check_result'), 8000);
      await rest(700);
      expect(p.status()).toBe('готово');
      expect(p.runs()).toBe(1);
      expect(p.head('check_result')).toMatch(/^прошла — \d{4}-/);
    });
  });

  it('the person may close it in the window with a red check, and the card says so', async () => {
    const p = start();
    await p.open();
    expect((await p.handle('update', 't1', { status: 'готово' })).error).toBeUndefined();
    await rest(1000);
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
    await rest(1000);
    expect([p.status('t1'), p.status('t2')]).toEqual(['готово', 'готово']);
    expect(p.runs()).toBe(0);
    expect(p.text('t1') + p.text('t2')).not.toContain('check_result');
  });
});

describe('what the agent hears', { timeout: 60000 }, () => {
  it('close: the end of the output, and the card stays in work', async () => {
    const p = start();
    const r = await p.close();
    expect(r.code).toBe(4);
    expect(r.out).toContain('total 1180, expected 1200');
    expect(p.status()).toBe('в работе');
  });

  it('the window: the end of the output goes into the tab, and the card is in work again', async () => {
    const p = start({ t1: { status: 'в очереди' } });
    await p.open();
    await p.launch();
    p.edit();
    await until(() => p.status() === 'в работе', 10000);
    expect(p.status()).toBe('в работе');
    const said = p.typed.map((x) => x.text).join('');
    expect(said).toContain('total 1180, expected 1200');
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
});

describe('a result cannot be written by hand', { timeout: 60000 }, () => {
  it('check_result in the card says nothing to the program', async () => {
    const p = start();
    await p.open();
    p.edit('t1', '\ncheck_result: прошла — 2026-12-26 10:00');
    await until(() => p.status() !== 'готово', 8000);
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
    await rest(1000);
    p.edit();
    await until(() => p.status() === 'ждёт ответа', 8000);
    expect(p.status()).toBe('ждёт ответа');
    expect(p.runs()).toBe(0);
    expect((await p.close()).code).toBe(4);
    expect(p.runs()).toBe(0);
  });

  it('a command nobody has approved is not run, and after the consent the card is checked and done', async () => {
    const p = start({ t1: {} }, { code: 0, approved: false });
    await p.open();
    p.edit();
    await until(() => p.status() === 'ждёт ответа', 8000);
    expect(p.status()).toBe('ждёт ответа');
    expect(p.runs()).toBe(0);
    const v = await p.handle('checkAllow', 't1', { line: LINE, pattern: LINE });
    expect(v.st).toBe('ok');
    await until(() => p.runs() === 1 && p.status() === 'готово' && p.head('check_result').startsWith('прошла'), 8000);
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
    await rest(1500);
    expect(p.status()).toBe('готово');
    expect(p.runs()).toBe(1);
    expect((await p.handle('board')).cards[0].grading).toBeFalsy();
  });

  it('a card that has passed, was taken back into work and is done again is checked again', async () => {
    const p = start({ t1: {} }, { code: 0 });
    await p.open();
    expect((await p.close()).code).toBe(0);
    await rest(600);
    fs.writeFileSync(
      p.file('t1'),
      p
        .text()
        .replace(/^closed: .*\n/m, '')
        .replace(/^status: .*$/m, 'status: в работе'),
    );
    await rest(1500);
    p.code(1);
    p.edit('t1', ' (2)');
    await until(() => p.status() !== 'готово', 8000);
    expect(p.status()).not.toBe('готово');
  });

  it('a card made while the window is open is checked too', async () => {
    const p = start({ t1: { line: '' } });
    await p.open();
    fs.writeFileSync(p.file('t2'), cardFile('t2', {}));
    await rest(1500);
    p.edit('t2');
    await until(() => p.status('t2') !== 'готово', 8000);
    expect(p.status('t2')).not.toBe('готово');
  });

  it('a card that became done while the window was closed is checked when it opens', async () => {
    const p = start();
    await p.open();
    p.shut();
    p.edit();
    await p.open();
    await until(() => p.status() !== 'готово', 8000);
    expect(p.status()).not.toBe('готово');
  });

  it('cards done before this program has seen them are left alone', async () => {
    const p = start({ t1: { status: 'готово' } }, { approved: false });
    const was = p.text();
    await p.open();
    await rest(1000);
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
    await until(() => p.status('t1') !== 'готово', 8000);
    await rest(500);
    expect(p.status('t2')).toBe('в очереди');
    expect(p.tabs).toEqual([]);
  });

  it('close gives the card to the person, and the agent at work in its tab does not take it back', async () => {
    const p = start({ t1: { status: 'в очереди' } });
    await p.open();
    await p.launch();
    for (let i = 0; i < 3; i++) await p.close();
    await rest(1500);
    expect(p.status()).toBe('ждёт ответа');
    p.edit();
    await until(() => p.runs() === 4, 8000);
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
      await until(() => p.status() !== 'готово', 8000);
      expect(p.status()).toBe(want);
      await rest(300);
    }
    expect(p.runs()).toBe(3);
    expect(p.typed.filter((x) => x.text.includes('t1:'))).toHaveLength(2);
  });

  it('close in a copy of the project checks the files of the copy, by the consent for the project', async () => {
    const p = start({ t1: {} }, { git: true });
    const copy = path.join(path.dirname(p.project), 'copy');
    const git = (...a: string[]) =>
      execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: p.project, stdio: 'ignore' });
    git('add', '-A');
    git('commit', '-qm', 'one');
    git('worktree', 'add', '-q', copy);
    await p.open();
    expect((await p.close('t1', 't1', copy)).code).toBe(4);
    expect(p.status()).toBe('в работе');
    fs.writeFileSync(path.join(copy, 'check.cjs'), CHECK.replace(/process\.exit.*/, 'process.exit(0);'));
    const r = await p.close('t1', 't1', copy);
    expect(r.code, r.out).toBe(0);
    await rest(1500);
    expect(p.status(), 'the window does not check the project instead').toBe('готово');
    expect(p.runs()).toBe(2);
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
    git('worktree', 'add', '-q', copy);
    fs.writeFileSync(path.join(copy, 't1.txt'), 'the work\n');
    await p.open();
    const { id } = await p.handle('creditsSend', 't1');
    rule.passed(p.data, p.project, 't1', LINE, await rule.printOf(copy));
    credits.patchHead(path.join(p.project, credits.DIR, `${id}.md`), {
      status: 'прошло',
      result: 'прошло',
      copy,
      closed: board.stamp(),
    });
    p.shut();
    await p.open();
    await until(() => p.head('check_result'), 8000);
    expect(p.head('check_result')).toMatch(/^прошла/);
    expect([p.status(), p.runs()]).toEqual(['готово', 0]);
  });

  it('a red check beside a card in work is made once more after that card', async () => {
    const p = start({ t1: { status: 'в очереди' }, t2: { status: 'в очереди' } });
    await p.open();
    await p.launch('t1');
    await p.launch('t2');
    p.edit('t1');
    await until(() => p.runs() === 1, 8000);
    await rest(500);
    expect(p.runs()).toBe(1);
    expect(p.typed).toEqual([]);
    expect((await p.handle('board')).cards.find((c: any) => c.id === 't1').grading).toBe(true);
    expect((await p.handle('accept', 'f1')).text).toContain('t1 [идёт команда проверки]');
    p.code(0);
    p.edit('t2');
    await until(() => p.runs() >= 2 && p.head('check_result').startsWith('прошла'), 10000);
    expect(p.status('t1')).toBe('готово');
    expect(p.head('check_result')).toMatch(/^прошла/);
  });
});
