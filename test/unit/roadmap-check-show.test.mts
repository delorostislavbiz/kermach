// What a person sees of the check command of a card: how it went last, when, the end of its output, "Repeat", and a short
// mark in the row of the list. The real main part of the roadmap on a board of files; the window parts are drawn without a window.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.join(import.meta.dirname, '..', '..');
const CLI = path.join(ROOT, 'dist', 'bin', 'kermach.cjs');
const PLUGIN = path.join(ROOT, 'plugins', 'roadmap');
const guard = require('../guard.cjs');
const board = require('../../plugins/roadmap/board.js');
const allow = require('../../plugins/roadmap/check-allow.js');
const rule = require('../../plugins/roadmap/check-close.js');

const LINE = 'node check.cjs';
/** A command of a program that no computer has. */
const GONE = 'kermach-no-such-program check';
/** Writes down its run outside of the project and ends as the file `code` there says: the files of the project stay the same. */
const CHECK = `const fs = require('fs');
fs.appendFileSync('../runs.txt', 'run\\n');
while (fs.existsSync('../hold')) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
console.log('total 1180, expected 1200');
process.exit(Number(fs.readFileSync('../code', 'utf8')));
`;
type Card = { status?: string; line?: string; by?: string };
const cardFile = (id: string, c: Card) =>
  `---\nid: ${id}\nphase: f1\nstatus: ${c.status ?? 'в работе'}\nkind: сделать\nagent: claude\nmodel: sonnet\ndepends: []\nhuman: без человека\ncreated: 2020-01-01 09:00\n${c.line === '' ? '' : `check_run: ${c.line ?? LINE}\n`}${c.by ? `check_by: ${c.by}\n` : ''}---\n# Card ${id}\nЧто сделать: one line.\nЗачем: a check.\nФайлы: \`${id}.txt\`.\nКак проверить: the command.\nОсобые указания: —\nЧто сделано: —\nДоказательство: —\n`;

const rest = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const until = async (what: () => unknown, ms = 20000) => {
  for (const end = Date.now() + ms; Date.now() < end; await rest(25)) if (await what()) return true;
  return !!(await what());
};
const STAMP = /^\d{4}-\d\d-\d\d \d\d:\d\d$/;

const open: { stop: () => void; dir: string }[] = [];
const dirs: string[] = [];
beforeEach(() => {
  // The checker agent comes after the check; here it is a program that does not exist, so no real agent is started.
  vi.stubEnv('KERMACH_GRADER', path.join(import.meta.dirname, 'no-such-checker.exe'));
  Object.assign((globalThis as any).__kermachGraderHealth ?? {}, { limit: null, last: null, broken: null });
});
afterEach(async () => {
  for (const o of open.splice(0)) {
    o.stop();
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
afterAll(async () => {
  await rest(1000);
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
});
beforeAll(() => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-check-show-set-'));
  fs.writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ lang: 'en' }));
  require('../../dist/main/settings.js').load(data);
  fs.rmSync(data, { recursive: true, force: true });
});

function start(cards: Record<string, Card> = { t1: {} }, o: { code?: number } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-check-show-'));
  dirs.push(dir);
  const project = path.join(dir, 'shop');
  const root = path.join(project, '.kermach', 'roadmap');
  const data = path.join(dir, 'data', 'plugins-data', 'roadmap');
  fs.mkdirSync(root, { recursive: true });
  fs.mkdirSync(data, { recursive: true });
  fs.writeFileSync(path.join(project, 'check.cjs'), CHECK);
  fs.writeFileSync(path.join(dir, 'code'), String(o.code ?? 1));
  fs.writeFileSync(
    path.join(root, 'f1.md'),
    '---\nid: f1\nstatus: идёт\n---\n# Phase\nЦель: a phase.\nПризнаки готовности:\n- [ ] one\n',
  );
  for (const [id, c] of Object.entries(cards)) fs.writeFileSync(path.join(root, `${id}.md`), cardFile(id, c));
  // The same files have the same print, so a second run without "Repeat" would not happen.
  execFileSync('git', ['init', '-q'], { cwd: project });
  for (const line of [LINE, GONE])
    allow.approve(data, project, { id: 't0', check_run: line }, { line, pattern: line, at: '2020-01-01 09:00' });
  let bag: any = { stall: { pollSec: 0.04, firstSec: 0.04, gatherSec: 0.04 } };
  const tabs: any[] = [];
  let api: any = null;
  open.push({ stop: () => api?.stop('test'), dir });
  const file = (id: string) => path.join(root, `${id}.md`);
  const p = {
    project,
    data,
    file,
    text: (id = 't1') => fs.readFileSync(file(id), 'utf8'),
    status: (id = 't1') => /^status: (.*)$/m.exec(p.text(id))![1],
    runs: () =>
      (fs.existsSync(path.join(dir, 'runs.txt')) ? fs.readFileSync(path.join(dir, 'runs.txt'), 'utf8') : '').split('\n')
        .length - 1,
    code: (n: number) => fs.writeFileSync(path.join(dir, 'code'), String(n)),
    hold: (on: boolean) =>
      on ? fs.writeFileSync(path.join(dir, 'hold'), '') : fs.rmSync(path.join(dir, 'hold'), { force: true }),
    handle: (...a: any[]): Promise<any> => api.handle(...a),
    state: (id = 't1'): Promise<any> => api.handle('checkState', id),
    snapshot: (): Promise<any> => api.handle('board'),
    open: async () => {
      api = require('../../plugins/roadmap/main.js')({
        id: 'roadmap',
        project: { id: 'p1', name: 'shop', path: project },
        dataDir: data,
        log: () => {},
        settings: { get: () => structuredClone(bag), set: (v: any) => (bag = structuredClone(v)) },
        send: () => true,
        readTab: async () => ({ text: '' }),
        writeTab: async () => ({ ok: true }),
        terminals: async () => ({ tabs: structuredClone(tabs), waiting: [] }),
        onState: () => () => {},
        openTab: async () => ({ error: 'no tab' }),
        showTab: async () => ({ ok: true }),
        notify: () => {},
      });
      await api.handle('board');
      await rest(600);
    },
    /** "Done" written into the file, past the program. */
    edit: (id = 't1') =>
      fs.writeFileSync(
        file(id),
        p.text(id).replace(/^status: .*$/m, () => `status: готово\nclosed: ${board.stamp()}`),
      ),
    put: (status: string, id = 't1') =>
      fs.writeFileSync(
        file(id),
        p.text(id).replace(/^status: .*$/m, () => `status: ${status}`),
      ),
    /** kermach roadmap close, with no window open. */
    close: (id = 't1') => {
      fs.writeFileSync(path.join(data, 'run-state.json'), JSON.stringify(bag));
      const proofs = path.join(project, '.kermach', 'proofs', id);
      fs.mkdirSync(proofs, { recursive: true });
      fs.writeFileSync(path.join(proofs, 'out.txt'), 'seen\n');
      fs.writeFileSync(path.join(proofs, board.CHECKLIST), `- one line — .kermach/proofs/${id}/out.txt\n`);
      return new Promise<number>((done) => {
        const env = guard.scrub(process.env);
        for (const k of Object.keys(env)) if (/^(KERMACH|TERMINALUS)_/.test(k)) delete env[k];
        delete env.ELECTRON_RUN_AS_NODE;
        const args = ['roadmap', 'close', id, '--done', 'there', '--proof', `.kermach/proofs/${id}/out.txt`];
        const c = spawn(process.execPath, [CLI, ...args, '--tested', 'настоящая'], {
          cwd: project,
          windowsHide: true,
          env: guard.childOptions({
            ...env,
            KERMACH_PIPE: guard.mintPipe('test'),
            KERMACH_DATA: path.join(dir, 'data'),
            APPDATA: path.join(dir, 'appdata'),
            KERMACH_CARD: id,
          }),
        });
        c.on('close', (code) => done(code ?? -1));
      });
    },
  };
  return p;
}

const rowsOf = (b: any): any[] => ['wait', 'work', 'ready', 'blocked'].flatMap((g) => b.view.phases.f1[g]);
const rowOf = (b: any, id: string) => rowsOf(b).find((r) => r.id === id);

describe('what the window is told of a check', { timeout: 60000 }, () => {
  it('a check that did not start and one that failed are told apart', async () => {
    const p = start({ t1: {}, t2: { line: GONE } });
    await p.open();
    p.edit('t1');
    p.edit('t2');
    await until(() => p.status('t1') === 'ждёт ответа' && p.status('t2') === 'ждёт ответа');
    const failed = await p.state('t1');
    expect(failed.result).toMatchObject({ st: 'failed', code: 1 });
    expect(failed.result.out).toContain('total 1180, expected 1200');
    expect(failed.result.at).toMatch(STAMP);
    expect(failed.again).toBe(true);
    const unstarted = await p.state('t2');
    expect(unstarted.result).toMatchObject({ st: 'start', why: 'program' });
    expect(unstarted.again).toBe(true);
    const b = await p.snapshot();
    expect([rowOf(b, 't1').chk, rowOf(b, 't2').chk]).toEqual(['failed', 'start']);
    // The card waits for its check, not for words: its button opens it.
    expect(rowOf(b, 't1').act).toBe('open');
  });

  it('"Repeat" runs the command on the same files once more, and a green one makes the card done', async () => {
    const p = start();
    await p.open();
    p.edit();
    await until(() => p.status() === 'ждёт ответа');
    expect(p.runs()).toBe(1);
    p.code(0);
    expect((await p.handle('checkAgain', 't1')).error).toBeUndefined();
    await until(async () => (await p.state()).result?.st === 'passed');
    await rest(300);
    expect([p.runs(), p.status()]).toEqual([2, 'готово']);
    const s = await p.state();
    expect([s.result.st, !!s.again]).toEqual(['passed', false]);
    expect((await p.snapshot()).cards[0].chk).toBe('passed');
  });

  it('says that the check is going, and offers no "Repeat" meanwhile', async () => {
    const p = start({ t1: {} }, { code: 0 });
    p.hold(true);
    await p.open();
    p.edit();
    await until(async () => (await p.state()).going === 'run');
    const s = await p.state();
    expect([s.going, !!s.again, s.result]).toEqual(['run', false, undefined]);
    p.hold(false);
    await until(async () => (await p.state()).result?.st === 'passed');
  });

  it('records a check of the command with the window shut, and does not repeat it over an agent', async () => {
    const p = start();
    expect(await p.close()).toBe(4);
    await p.open();
    const s = await p.state();
    expect([s.result.st, s.result.code, !!s.again]).toEqual(['failed', 1, false]);
    expect((await p.handle('checkAgain', 't1')).error).toBeTruthy();
    // The agent asks something of its own: the old red answer must not turn its question into a check.
    p.put('ждёт ответа');
    await rest(600);
    expect(!!(await p.state()).again).toBe(false);
    expect((await p.handle('checkAgain', 't1')).error).toBeTruthy();
    await rest(600);
    expect([p.status(), p.runs()]).toEqual(['ждёт ответа', 1]);
  });

  it('says that a person has closed the card without the check', async () => {
    const p = start();
    await p.open();
    expect((await p.handle('update', 't1', { status: 'готово' })).error).toBeUndefined();
    await rest(500);
    expect((await p.state()).person).toMatch(STAMP);
    expect((await p.snapshot()).cards[0].chk).toBe('person');
  });

  it('marks a card without a command only on a board that has commands', async () => {
    const old = start({ t1: { line: '' } });
    await old.open();
    expect(await old.state()).toEqual(expect.not.objectContaining({ noCheck: true }));
    expect((await old.snapshot()).cards[0].chk).toBeUndefined();
    expect(rowOf(await old.snapshot(), 't1')).not.toHaveProperty('chk');

    const p = start({ t1: {}, t2: { line: '', by: 'человек — a look at the screen' } });
    await p.open();
    expect(await p.state('t2')).toMatchObject({
      st: 'none',
      noCheck: true,
      by: 'человек',
      byWhy: 'a look at the screen',
    });
    expect(rowOf(await p.snapshot(), 't2').chk).toBe('none');
  });
});

const fill = (text: string, v: Record<string, unknown> = {}) =>
  text.replace(/\{(\w+)\}/g, (all, k) => (k in v ? String(v[k]) : all));
const page = () => {
  const w: any = { I18n: { t: (_key: string, ru: string, v?: Record<string, unknown>) => fill(ru, v) } };
  vm.runInNewContext(fs.readFileSync(path.join(PLUGIN, 'check-form.js'), 'utf8'), { window: w });
  return w;
};

/** The box of the card as check-form.js draws it for this answer of the main part. */
async function drawn(state: Record<string, unknown>) {
  const calls: any[][] = [];
  const box = { hidden: true, innerHTML: '', querySelector: () => null };
  const form = page().kermachCheckForm({
    esc: String,
    api: async (...a: any[]) => {
      calls.push(a);
      return state;
    },
    card: () => 't1',
    box: () => box,
  });
  await form.refresh();
  return { form, calls, html: box.innerHTML, hidden: box.hidden };
}
const said = (html: string) => /<div class="res (\w+)">([^<]*)<\/div>/.exec(html)?.slice(1) ?? [];
const OK = { st: 'ok', line: LINE, pattern: LINE, folder: '/work/shop' };
const at = '2026-12-26 10:00';
const result = (st: string, more: Record<string, unknown> = {}) => ({
  ...OK,
  again: st !== 'passed',
  result: { st, why: '', code: 1, out: 'total 1180', at, min: 10, ...more },
});

describe('the box of the check in the card', () => {
  it('"did not start" and "failed" differ in the sign, the words and the tone', async () => {
    const failed = said((await drawn(result('failed'))).html);
    const unstarted = said((await drawn(result('start', { why: 'program' }))).html);
    expect(failed).toEqual(['bad', '✕ Проверка не прошла, код 1.']);
    expect(unstarted[0]).toBe('warn');
    expect(unstarted[1]).toMatch(/^\(!\) Проверка не запустилась/);
  });

  it('shows the command, when it ran and the end of its output', async () => {
    const { html } = await drawn(result('failed'));
    for (const t of [LINE, at, 'total 1180', 'Конец вывода']) expect(html).toContain(t);
  });

  it('has words of its own for every state', async () => {
    const states = [
      { st: 'new', line: LINE, pattern: LINE, folder: '/work/shop' },
      { ...OK, going: 'run' },
      result('passed', { code: 0 }),
      result('failed'),
      result('failed', { why: 'noFile' }),
      result('start', { why: 'program' }),
      result('start', { why: 'lost' }),
      result('timeout'),
    ];
    const all = [];
    for (const s of states) {
      const { html } = await drawn(s);
      all.push(said(html)[1] ?? /<div class="says[^"]*">([^<]*)<\/div>/.exec(html)![1]);
    }
    expect(new Set(all).size).toBe(states.length);
  });

  it('"Repeat" asks for the run and takes no consent back', async () => {
    const w = await drawn(result('failed'));
    expect(w.html).toContain('Повторить');
    await w.form.click('chkAgain');
    expect(w.calls.filter((c) => c[0] !== 'checkState')).toEqual([['checkAgain', 't1']]);
    expect((await drawn(result('passed'))).html).not.toContain('chkAgain');
  });

  it('a result without a command: who checks and why', async () => {
    const w = await drawn({
      st: 'none',
      line: '',
      folder: '/work/shop',
      noCheck: true,
      by: 'человек',
      byWhy: 'a look',
    });
    expect(w.hidden).toBe(false);
    for (const t of ['команды проверки в ней нет', 'человек', 'a look']) expect(w.html).toContain(t);
    expect(w.html).not.toContain('<button');
  });
});

describe('the mark in the row', () => {
  it('every state has its own words, and "did not start" does not look like "failed"', () => {
    const { mark } = page().kermachCheckForm;
    const codes = ['ask', 'failed', 'timeout', 'start', 'passed', 'person', 'none'];
    expect(new Set(codes.map((c) => mark(c).text)).size).toBe(codes.length);
    expect([mark('failed').tone, mark('start').tone]).toEqual(['bad', 'warn']);
    expect(mark('failed').text.split(' ')[0]).not.toBe(mark('start').text.split(' ')[0]);
    expect(mark('')).toBeNull();
  });

  it('stands in the row of the board', () => {
    const { build } = require('../../plugins/roadmap/view.js');
    const card = (id: string, status: string, chk?: string) => ({
      id,
      title: `Card ${id}`,
      status,
      human: 'без человека',
      agent: 'claude',
      depends: [],
      extra: {},
      ...(chk ? { chk } : {}),
    });
    const cards = [
      card('t1', 'ждёт ответа', 'failed'),
      card('t2', 'ждёт ответа', 'start'),
      card('t3', 'в очереди', 'none'),
    ];
    const b: any = {
      phases: [{ id: 'f1', num: 1, title: 'Phase', status: 'идёт', criteria: [], cards: ['t1', 't2', 't3'] }],
      cards,
      inbox: [],
      waves: [],
      grades: [],
      creditJobs: {},
      errors: [],
    };
    b.view = build(b, { depDone: () => false });
    const w = page();
    vm.runInNewContext(fs.readFileSync(path.join(PLUGIN, 'board-view.js'), 'utf8'), {
      window: w,
      setTimeout,
      Map,
      Set,
    });
    const none = () => '';
    const body = { innerHTML: '', classList: { add: none, remove: none, toggle: none }, querySelector: () => null };
    const view = w.kermachRoadmapView({
      body,
      esc: String,
      got: (x: any, k: string) => x?.[k],
      chevron: none,
      lasted: () => '5 мин',
      when: none,
      crBadge: none,
      cardRow: none,
      phDone: () => false,
      phStatus: (f: any) => f.status,
      phaseWord: String,
      statusWord: String,
      HEALTH: {},
      healthWord: none,
      waveLine: none,
      cutLine: none,
      checkLine: none,
      warnings: none,
      useRows: none,
      materials: () => ({ inbox: 0, notes: null, human: null, passEmpty: 0, decs: 0, wrong: 0 }),
      checkMark: w.kermachCheckForm.mark,
      draw: none,
      openInbox: none,
      st: () => ({ board: b, sel: { ids: new Set() }, folds: new Map(), wItems: new Map(), hideDone: false }),
    });
    view.size(1000);
    view.paint(b);
    const note = (id: string) =>
      new RegExp(`data-id="${id}".*?<span class="why2([^"]*)"[^>]*>(.*?)</span><span class="act">`, 's').exec(
        body.innerHTML,
      )!;
    expect(note('t1')[1]).toContain('ck-bad');
    expect(note('t1')[2]).toContain(w.kermachCheckForm.mark('failed').text);
    expect(note('t2')[1]).toContain('ck-warn');
    expect(note('t2')[2]).toContain(w.kermachCheckForm.mark('start').text);
    expect(note('t3')[2]).toContain(w.kermachCheckForm.mark('none').text);
  });
});

describe('a check on credits', () => {
  it('leaves its red answer for the window too', () => {
    const p = start();
    rule.ran(p.data, p.project, 't1', LINE, { st: 'failed', code: 3, out: 'the end of red', why: '' });
    expect(rule.shownOf(p.data, p.project, 't1')).toMatchObject({
      st: 'failed',
      code: 3,
      out: 'the end of red',
      line: LINE,
    });
    rule.ran(p.data, p.project, 't1', 'another command', { st: 'passed', code: 0, out: '', why: '' });
    expect(rule.shownOf(p.data, p.project, 't1').st).toBe('failed');
  });
});
