// What a person sees of the check command of a card: how it went last, when, the end of its output, "Repeat", and a short
// mark in the row of the list. The real main part of the roadmap on a board of files; the window parts are drawn without a window.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import * as fast from './roadmap-check-fast.mts';
import { drawn as windowRows } from './roadmap-window.mts';
import { I18n, T } from './ru-words.mts';
import { removeFolder } from '../remove-folder.ts';

const require = createRequire(import.meta.url);
const ROOT = path.join(import.meta.dirname, '..', '..');
const CLI = path.join(ROOT, 'dist', 'bin', 'kermach.cjs');
const PLUGIN = path.join(ROOT, 'plugins', 'roadmap');
const guard = require('../guard.cjs');
const credits = require('../../plugins/credits/main.js');
const origin = require('../../plugins/credits/origin.js');
const board = require('../../plugins/roadmap/board.js');
const allow = require('../../plugins/roadmap/check-allow.js');
const rule = require('../../plugins/roadmap/check-close.js');
const checkShow = require('../../plugins/roadmap/check-show.js');

const LINE = 'node check.cjs';
/** A queue of its own: other files of tests and the program of this computer run checks at the same time. */
const QUEUE = `kermach-check-${process.pid}-show`;
/** A command of a program that no computer has. */
const GONE = 'kermach-no-such-program check';
/** Writes down its run outside of the project and ends as the file `code` there says: the files of the project stay the same. */
const CHECK = `const fs = require('fs');
fs.appendFileSync('../runs.txt', 'run\\n');
while (fs.existsSync('../hold')) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
console.log('total 1180, expected 1200');
process.exit(Number(fs.readFileSync('../code', 'utf8')));
`;
/** words: the command stands only in the words "How to check", where a job on credits takes it from. */
type Card = { status?: string; line?: string; by?: string; words?: string; heavy?: boolean };
const cardFile = (id: string, c: Card) =>
  `---\nid: ${id}\nphase: f1\nstatus: ${c.status ?? 'в работе'}\nkind: сделать\nagent: claude\nmodel: sonnet\ndepends: []\nhuman: без человека\ncreated: 2020-01-01 09:00\n${c.line === '' ? '' : `check_run: ${c.line ?? LINE}\n`}${c.by ? `check_by: ${c.by}\n` : ''}${c.heavy ? 'check_heavy: да\n' : ''}---\n# Card ${id}\nЧто сделать: one line.\nЗачем: a check.\nФайлы: \`${id}.txt\`.\nКак проверить: ${c.words ? `\`${c.words}\`` : 'the command'}.\nОсобые указания: —\nЧто сделано: —\nДоказательство: —\n`;

const { rest, until } = fast;
const STAMP = /^\d{4}-\d\d-\d\d \d\d:\d\d$/;

const open: { stop: () => void; dir: string }[] = [];
const dirs: string[] = [];
beforeEach(() => {
  // The checker agent comes after the check; here it is a program that does not exist, so no real agent is started.
  vi.stubEnv('KERMACH_GRADER', path.join(import.meta.dirname, 'no-such-checker.exe'));
  // The program looks at these every few seconds; here it looks often, so a test waits for what happens and not for the clock.
  for (const [k, ms] of Object.entries({ ...fast.CLOCKS, KERMACH_CLOSE_MS: '1500' })) vi.stubEnv(k, ms);
  vi.stubEnv('KERMACH_CHECK_QUEUE', QUEUE);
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
  fast.powershell(false);
});
let slowAgain = () => {};
afterAll(async () => {
  await rest(1000);
  slowAgain();
  for (const d of dirs) removeFolder(d);
});
beforeAll(() => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-check-show-set-'));
  fs.writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ lang: 'en' }));
  require('../../dist/main/settings.js').load(data);
  fs.rmSync(data, { recursive: true, force: true });
  slowAgain = fast.quicken();
});

function start(cards: Record<string, Card> = { t1: {} }, o: { code?: number } = {}) {
  // The real path: git and the report of a job name the copy by it, and the folder of temporary files may have a short name.
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-check-show-')));
  dirs.push(dir);
  const project = path.join(dir, 'shop');
  const root = path.join(project, '.kermach', 'roadmap');
  const data = path.join(dir, 'data', 'plugins-data', 'roadmap');
  fs.mkdirSync(root, { recursive: true });
  fs.mkdirSync(data, { recursive: true });
  fast.trust(project, path.join(dir, 'data'));
  fs.writeFileSync(path.join(project, 'check.cjs'), CHECK);
  fs.writeFileSync(path.join(dir, 'code'), String(o.code ?? 1));
  fs.writeFileSync(
    path.join(root, 'f1.md'),
    '---\nid: f1\nstatus: идёт\n---\n# Phase\nЦель: a phase.\nПризнаки готовности:\n- [ ] one\n',
  );
  for (const [id, c] of Object.entries(cards)) fs.writeFileSync(path.join(root, `${id}.md`), cardFile(id, c));
  // The same files have the same print, so a second run without "Repeat" would not happen.
  fast.gitInit(project);
  for (const line of [LINE, GONE])
    allow.approve(data, project, { id: 't0', check_run: line }, { line, pattern: line, at: '2020-01-01 09:00' });
  let bag: any = { stall: { pollSec: 0.04, firstSec: 0.04, gatherSec: 0.04 } };
  const tabs: any[] = [];
  let api: any = null;
  const log: string[] = [];
  open.push({ stop: () => api?.stop('test'), dir });
  const file = (id: string) => path.join(root, `${id}.md`);
  const p = {
    project,
    data,
    log,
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
      const w = await fast.opened<any>(() =>
        require('../../plugins/roadmap/main.js')({
          id: 'roadmap',
          project: { id: 'p1', name: 'shop', path: project },
          dataDir: data,
          log: (m: string) => log.push(m),
          settings: { get: () => structuredClone(bag), set: (v: any) => (bag = structuredClone(v)) },
          send: () => true,
          readTab: async () => ({ text: '' }),
          writeTab: async () => ({ ok: true }),
          terminals: async () => ({ tabs: structuredClone(tabs), waiting: [] }),
          onState: () => () => {},
          openTab: async () => ({ error: 'no tab' }),
          showTab: async () => ({ ok: true }),
          notify: () => {},
        }),
      );
      api = w.api;
      await w.ready;
      await p.still();
    },
    /** Waits until nothing goes on any more; a command that is held goes on. */
    still: (ms?: number) =>
      fast.settled(
        () => [
          ...[log, tabs].map((l) => l.length),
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
    /** "Done" written into the file, past the program: it waits for the press of the person, and here it gets it. */
    edit: async (id = 't1') => {
      fs.writeFileSync(
        file(id),
        p.text(id).replace(/^status: .*$/m, () => `status: готово\nclosed: ${board.stamp()}`),
      );
      const keys = async () => ((await p.state(id)).press ?? []).filter((k: string) => k.startsWith(`${id}|`));
      await until(async () => (await keys()).length);
      expect((await p.handle('checkGo', id, await keys())).error).toBeUndefined();
    },
    put: (status: string, id = 't1') =>
      fs.writeFileSync(
        file(id),
        p.text(id).replace(/^status: .*$/m, () => `status: ${status}`),
      ),
    /** kermach roadmap close, with no window open. */
    close: (id = 't1', cwd = project) => {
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
          cwd,
          windowsHide: true,
          env: guard.childOptions({
            ...env,
            KERMACH_PIPE: guard.mintPipe('test'),
            KERMACH_DATA: path.join(dir, 'data'),
            KERMACH_CHECK_QUEUE: QUEUE,
            ...fast.helperEnv(),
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

type Plugin = ReturnType<typeof start>;
/** The branch of the copy of the first job on credits. */
const BRANCH = 'kermach/credits-c1';
/** A copy of the project (a work tree) whose check says where it was run. */
function copyOf(p: Plugin, code: number) {
  const copy = path.join(path.dirname(p.project), 'copy');
  const git = (...a: string[]) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: p.project, stdio: 'ignore' });
  git('add', '-A');
  git('commit', '-qm', 'one');
  git('worktree', 'add', '-q', '-b', BRANCH, copy);
  fast.trust(copy, path.join(path.dirname(p.project), 'data'));
  const says = (n: number) =>
    fs.writeFileSync(path.join(copy, 'check.cjs'), `console.log('run in the copy'); process.exit(${n});\n`);
  says(code);
  return { copy, says };
}

/** The job was sent from here and its agent has worked in this copy; ok: its check was green. */
function ranIn(p: Plugin, job: string, copy: string, ok = false) {
  credits.patchHead(path.join(p.project, credits.DIR, `${job}.md`), { copy, branch: BRANCH });
  expect(origin.ran(p.project, path.join(p.data, '..', '..'), job, { copy, ...(ok && { ok }) })).toBe('');
}

const rowsOf = (b: any): any[] => ['wait', 'work', 'ready', 'blocked'].flatMap((g) => b.view.phases.f1[g]);
const rowOf = (b: any, id: string) => rowsOf(b).find((r) => r.id === id);

describe('what the window is told of a check', { timeout: 60000 }, () => {
  it('a check that did not start and one that failed are told apart', async () => {
    const p = start({ t1: {}, t2: { line: GONE } });
    await p.open();
    await p.edit('t1');
    await p.edit('t2');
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
    fast.powershell(true);
    const p = start();
    await p.open();
    await p.edit();
    await until(() => p.status() === 'ждёт ответа');
    expect(p.runs()).toBe(1);
    p.code(0);
    expect((await p.handle('checkAgain', 't1')).error).toBeUndefined();
    await until(async () => (await p.state()).result?.st === 'passed');
    await p.still();
    expect([p.runs(), p.status()]).toEqual([2, 'готово']);
    const s = await p.state();
    expect([s.result.st, !!s.again]).toEqual(['passed', false]);
    expect((await p.snapshot()).cards[0].chk).toBe('passed');
  });

  it('says that the check is going, and offers no "Repeat" meanwhile', async () => {
    const p = start({ t1: {} }, { code: 0 });
    p.hold(true);
    await p.open();
    await p.edit();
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
    await p.still();
    expect(!!(await p.state()).again).toBe(false);
    expect((await p.handle('checkAgain', 't1')).error).toBeTruthy();
    await p.still();
    expect([p.status(), p.runs()]).toEqual(['ждёт ответа', 1]);
  });

  it('a question the agent asks after a red check was handed back is only a question', async () => {
    const p = start();
    await p.open();
    await p.edit();
    await until(async () => p.status() === 'ждёт ответа' && (await p.state()).again);
    expect(rowOf(await p.snapshot(), 't1')).toMatchObject({ chk: 'failed', act: 'open' });
    // The person has answered, the agent is at work again and then asks something of its own.
    p.put('в работе');
    await until(async () => (await p.snapshot()).cards[0].status === 'в работе');
    await p.still();
    p.put('ждёт ответа');
    await until(async () => (await p.snapshot()).cards[0].status === 'ждёт ответа');
    await p.still();
    const row = rowOf(await p.snapshot(), 't1');
    expect([row.why, row.act, row.chk]).toEqual(['question', 'answer', undefined]);
    const s = await p.state();
    expect([s.result.st, !!s.again]).toEqual(['failed', false]);
  });

  it('"Repeat" goes in the copy of the project where the check went before', async () => {
    const p = start();
    const c = copyOf(p, 1);
    for (let i = 0; i < 3; i++) await p.close('t1', c.copy);
    expect(p.status()).toBe('ждёт ответа');
    await p.open();
    expect((await p.state()).again).toBe(true);
    // The files of the project itself stay red.
    c.says(0);
    expect((await p.handle('checkAgain', 't1')).error).toBeUndefined();
    await until(async () => p.runs() > 0 || (await p.state()).result?.st === 'passed');
    const { result } = await p.state();
    expect([result.st, result.out, p.status(), p.runs()]).toEqual(['passed', 'run in the copy', 'готово', 0]);
  });

  /** The box of the card for this answer of the main part. */
  const boxOf = async (s: Record<string, unknown>) => (await drawn(s)).html;
  /** A command approved by its pattern, whose file only the copy has: the agent has written a new test there. */
  async function newTest(heavy = false) {
    const p = start({ t1: { line: 'node test/new.cjs', heavy } });
    const one = { line: LINE, pattern: 'node {файлы}', at: '2020-01-01 09:00' };
    allow.approve(p.data, p.project, { id: 't0', check_run: LINE }, one);
    const c = copyOf(p, 1);
    fs.mkdirSync(path.join(c.copy, 'test'));
    fs.writeFileSync(path.join(c.copy, 'test', 'new.cjs'), CHECK);
    for (let i = 0; i < 3; i++) await p.close('t1', c.copy);
    expect([p.status(), p.runs()]).toEqual(['ждёт ответа', 1]);
    await p.open();
    return { p, c };
  }

  it.each(['run', 'load', 'turn'])('"Repeat" in a copy asks for no consent while it goes (%s)', async (how) => {
    const { p, c } = await newTest(how === 'load');
    const flag = path.join(p.project, 'СТОП-НАГРУЗКА.txt');
    const other = how === 'turn' ? start() : null;
    p.hold(true);
    if (how === 'load') fs.writeFileSync(flag, '');
    if (other) {
      // The check of another project has the turn.
      other.hold(true);
      void rule.settle({ dataDir: other.data, project: other.project, card: board.oneCard(other.project, 't1') });
      await until(() => other.runs() === 1);
    }
    const seen = [await p.state()];
    expect((await p.handle('checkAgain', 't1')).error).toBeUndefined();
    await until(async () => (await p.state()).going === how);
    seen.push(await p.state());
    p.code(0);
    fs.rmSync(flag, { force: true });
    other?.hold(false);
    p.hold(false);
    await until(async () => (await p.state()).result?.st === 'passed');
    seen.push(await p.state());
    expect(seen.map((s) => s.going)).toEqual([undefined, how, undefined]);
    for (const s of seen) {
      const html = await boxOf(s);
      expect(html).not.toContain('не запустит');
      expect(html).not.toContain('chkOk');
      // The folder is the one the command runs in: the reason of a red check is there.
      expect([s.st, s.folder], html).toEqual(['ok', c.copy]);
    }
  });

  it('the folder of the check is the project again when the copy is gone, and for another command', async () => {
    const { p, c } = await newTest();
    expect((await p.state()).folder).toBe(c.copy);
    fs.writeFileSync(
      p.file('t1'),
      p.text().replace(/^check_run: .*$/m, () => `check_run: ${LINE}`),
    );
    expect((await p.state()).folder).toBe(p.project);
    fs.writeFileSync(
      p.file('t1'),
      p.text().replace(/^check_run: .*$/m, () => 'check_run: node test/new.cjs'),
    );
    fs.rmSync(c.copy, { recursive: true, force: true, maxRetries: 5 });
    expect(await p.state()).toMatchObject({ folder: p.project, st: 'new', later: true, absent: 'test/new.cjs' });
  });

  it('a check that goes in the project after one in a copy: the folder is the project', async () => {
    const p = start({ t1: {} }, { code: 0 });
    const c = copyOf(p, 1);
    await p.close('t1', c.copy);
    await p.open();
    expect([p.status(), (await p.state()).folder]).toEqual(['в работе', c.copy]);
    p.hold(true);
    await p.edit();
    await until(async () => (await p.state()).going === 'run' && p.runs() === 1);
    expect((await p.state()).folder).toBe(p.project);
    p.hold(false);
    await until(async () => (await p.state()).result?.st === 'passed');
    expect((await p.state()).folder).toBe(p.project);
  });

  it('a check asked for in a copy is approved for the files of that copy, and the consent can be taken back', async () => {
    const line = 'node check.cjs test/new.cjs';
    const p = start({ t1: { line } });
    const c = copyOf(p, 0);
    fs.mkdirSync(path.join(c.copy, 'test'));
    fs.writeFileSync(path.join(c.copy, 'test', 'new.cjs'), '');
    await p.close('t1', c.copy);
    expect(p.status()).toBe('ждёт ответа');
    await p.open();
    const s = await p.state();
    expect(s).toMatchObject({ st: 'new', pattern: 'node check.cjs {файлы}', folder: c.copy });
    // The card waits for the consent, and the button of its row opens it: there is no question to answer.
    expect(rowOf(await p.snapshot(), 't1')).toMatchObject({ chk: 'ask', act: 'open' });
    expect(await p.handle('checkAllow', 't1', { line, pattern: s.pattern })).toMatchObject({ st: 'ok' });
    await until(async () => (await p.state()).result?.st === 'passed');
    expect([p.status(), (await p.state()).folder]).toEqual(['готово', c.copy]);
    expect((await p.handle('checkForget', 't1')).st).toBe('new');
  });

  /** What the agent has said in its close, as the card has it. */
  const report = (p: Plugin) => {
    const c = board.oneCard(p.project, 't1');
    return [c.fields.done, c.fields.proof, c.tested.join()];
  };
  const REPORT = ['there', '.kermach/proofs/t1/out.txt', 'настоящая'];

  it('a card that "Repeat" makes done has the report of its agent', async () => {
    const p = start();
    for (let i = 0; i < 3; i++) expect(await p.close()).toBe(4);
    // The agent stops here: nobody else would write the report down.
    expect([p.status(), ...report(p)]).toEqual(['ждёт ответа', ...REPORT]);
    await p.open();
    p.code(0);
    expect((await p.handle('checkAgain', 't1')).error).toBeUndefined();
    await until(async () => (await p.snapshot()).cards[0].chk === 'passed');
    expect([p.status(), ...report(p)]).toEqual(['готово', ...REPORT]);
  });

  it('a card whose check did not start keeps the report of its agent for "Repeat"', async () => {
    const p = start({ t1: { line: GONE } });
    expect(await p.close()).toBe(4);
    await p.open();
    expect([p.status(), (await p.state()).again, ...report(p)]).toEqual(['ждёт ответа', true, ...REPORT]);
  });

  it('a red check that goes back to the agent writes no report into the card', async () => {
    const p = start();
    expect(await p.close()).toBe(4);
    expect([p.status(), report(p)[0]]).toEqual(['в работе', '']);
  });

  it('the answer to another command is not shown beside this one', async () => {
    const p = start();
    await p.open();
    await p.edit();
    await until(async () => (await p.state()).again);
    fs.writeFileSync(
      p.file('t1'),
      p.text().replace(/^check_run: .*$/m, () => `check_run: ${GONE}`),
    );
    const s = await p.state();
    expect([s.line, s.result, !!s.again]).toEqual([GONE, undefined, false]);
    expect((await p.snapshot()).cards[0].chk).toBeUndefined();
  });

  it('says what the check waits for: another check, or the load flag', async () => {
    const p = start({ t1: {}, t2: {}, t3: { heavy: true } }, { code: 0 });
    const flag = path.join(p.project, 'СТОП-НАГРУЗКА.txt');
    fs.writeFileSync(flag, '');
    p.hold(true);
    await p.open();
    await p.edit('t1');
    await until(() => p.runs() === 1);
    await p.edit('t2');
    await p.edit('t3');
    await until(async () => (await p.state('t2')).going === 'turn' && (await p.state('t3')).going === 'load');
    const going = [];
    for (const id of ['t1', 't2', 't3']) going.push((await p.state(id)).going);
    fs.rmSync(flag);
    p.hold(false);
    expect(going).toEqual(['run', 'turn', 'load']);
    expect(await until(async () => (await p.snapshot()).cards.every((c: any) => c.chk === 'passed'), 30000)).toBe(true);
  });

  it('the row says nothing of the last answer while the check goes', () => {
    const p = start();
    rule.ran(p.data, p.project, 't1', LINE, { st: 'failed', code: 1, out: '', why: '' });
    const chk = (going: string) => {
      const { cards } = board.read(p.project);
      checkShow.marks(p.data, p.project, cards, () => going, {});
      return cards[0].chk;
    };
    expect([chk(''), chk('run'), chk('turn')]).toEqual(['failed', undefined, undefined]);
  });

  it.each([
    ['of a check that has gone to its end', LINE],
    ['of one that did not start', GONE],
  ])('"when" is the start of the command, not of the wait before it and not its end: %s', async (_name, line) => {
    const p = start({ t1: { line } });
    let clock = '2026-12-26 09:50';
    const stamp = vi.spyOn(board, 'stamp').mockImplementation(() => clock);
    try {
      p.hold(true);
      const end = rule.settle({
        dataDir: p.data,
        project: p.project,
        card: board.oneCard(p.project, 't1'),
        // The wait for a turn comes after this.
        onRun: () => (clock = '2026-12-26 10:00'),
        onStart: () => setTimeout(() => (clock = '2026-12-26 10:07'), 0),
      });
      await until(() => clock.endsWith('10:07') && (line === GONE || p.runs() === 1));
      p.hold(false);
      const { head } = await end;
      expect(rule.shownOf(p.data, p.project, 't1').at).toBe('2026-12-26 10:00');
      expect(head).toContain('2026-12-26 10:00');
    } finally {
      stamp.mockRestore();
    }
  });

  it('says that a person has closed the card without the check', async () => {
    const p = start();
    await p.open();
    expect((await p.handle('update', 't1', { status: 'готово' })).error).toBeUndefined();
    await p.still();
    expect((await p.state()).person).toMatch(STAMP);
    expect((await p.snapshot()).cards[0].chk).toBe('person');
  });

  it('says it at once when git has brought the "done" of the person back', () => {
    const p = start({ t1: { status: 'готово' } });
    const at = '2026-12-01 10:00';
    rule.patch(p.data, p.project, 't1', () => ({ open: LINE, past: [{ by: 'person', line: LINE, closed: '', at }] }));
    const { cards } = board.read(p.project);
    checkShow.marks(p.data, p.project, cards, () => '', {});
    const open = checkShow.card(p.data, p.project, cards[0], { st: 'ok', line: LINE }, '', () => true);
    expect([cards[0].chk, open.person]).toEqual(['person', at]);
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

const page = () => {
  const w: any = { I18n };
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
/** A sign as its name: "[stopped] The check failed". */
const signed = (html: string) =>
  html.replace(/<i class="k-sign" data-k="(\w+)"><\/i>/g, '[$1]').replace(/<[^>]*>/g, '');
const said = (html: string) => /<div class="res (\w+)">(.*?)<\/div>/.exec(html)?.slice(1).map(signed) ?? [];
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
    expect(failed).toEqual(['bad', '[stopped] Проверка не прошла, код 1.']);
    expect(unstarted[0]).toBe('warn');
    expect(unstarted[1]).toMatch(/^\[warn\] Проверка не запустилась/);
  });

  it('shows the command, when it ran and the end of its output', async () => {
    const { html } = await drawn(result('failed'));
    for (const t of [LINE, at, 'total 1180', 'Конец вывода']) expect(html).toContain(t);
  });

  it('has words of its own for every state', async () => {
    const states = [
      { st: 'new', line: LINE, pattern: LINE, folder: '/work/shop' },
      { ...OK, going: 'run' },
      { ...OK, going: 'trust' },
      result('passed', { code: 0 }),
      result('failed'),
      result('failed', { why: 'noFile' }),
      result('start', { why: 'program' }),
      result('start', { why: 'helper' }),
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

  it.each(['run', 'turn', 'load'])(
    'asks for no consent while the check goes and only a file is not there (%s)',
    async (going) => {
      const s = { st: 'new', line: LINE, pattern: LINE, folder: '/work/shop', later: true, absent: 'test/new.cjs' };
      const before = (await drawn(s)).html;
      for (const t of ['k-box pat', 'chkOk']) expect(before).toContain(t);
      const { html } = await drawn({ ...s, going });
      expect(said(html)[1]).toMatch(going === 'run' ? /^\[working\] / : /^\[queue\] /);
      for (const t of ['не запустит', 'k-box pat', 'chkOk']) expect(html).not.toContain(t);
      // A consent that was taken back meanwhile is asked for.
      expect((await drawn({ ...s, later: false, going })).html).toContain('chkOk');
    },
  );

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
    expect([mark('failed').sign, mark('start').sign]).toEqual(['stopped', 'warn']);
    expect(mark('')).toBeNull();
  });

  it('every sign of a mark and of a state is drawn in the shared sheet', () => {
    const { mark } = page().kermachCheckForm;
    const css = fs.readFileSync(path.join(ROOT, 'renderer', 'ui-kermach.css'), 'utf8');
    const states = [
      ...fs.readFileSync(path.join(PLUGIN, 'window.js'), 'utf8').matchAll(/\bicon: '([^']*)', tone:/g),
    ].map((m) => m[1]!);
    expect(states.length).toBe(8);
    const marks = ['press', 'ask', 'failed', 'timeout', 'start', 'passed'].map((c) => mark(c).sign);
    for (const k of [...states, ...marks]) {
      expect(css, k).toContain(`.k-sign[data-k="${k}"] { --k-sign: var(--k-${k}); }`);
      expect(css, k).toContain(`--k-${k}: url(`);
    }
  });

  // A card "on check" has the sign "check" above the field "check": taken for the field, it reads as an emptied one.
  it('a sign is never taken for a field of the form with the same name', () => {
    const src = fs.readFileSync(path.join(PLUGIN, 'window.js'), 'utf8');
    const finders = src.split('\n').filter((l) => /querySelector(All)?\(`[^`]*\[data-k=/.test(l));
    expect(finders).toHaveLength(1);
    expect(finders[0]).toContain(']:not(.k-sign)`');
  });

  type Row = Record<string, unknown> & { id: string; status: string };
  /** The board as board-view.js draws it. */
  const picture = (rows: Row[], more: { waves?: unknown[]; stalls?: Record<string, unknown> } = {}) => {
    const { build } = require('../../plugins/roadmap/view.js');
    const cards = rows.map((r) => ({
      title: `Card ${r.id}`,
      human: 'без человека',
      agent: 'claude',
      depends: [],
      extra: {},
      ...r,
    }));
    const b: any = {
      phases: [{ id: 'f1', num: 1, title: 'Phase', status: 'идёт', criteria: [], cards: cards.map((c) => c.id) }],
      cards,
      inbox: [],
      waves: more.waves ?? [],
      grades: [],
      creditJobs: {},
      errors: [],
    };
    b.view = build(b, { depDone: () => false, stalls: more.stalls });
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
      standText: (ids: string[]) => ({ text: '', rest: ids }),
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
    /** One row: its hint, the class and the words of the column that says why the card stands. */
    const row = (id: string) => {
      const [html] = new RegExp(`<div class="card grow-row[^>]* data-id="${id}".*?<span class="act">`, 's').exec(
        body.innerHTML,
      )!;
      const [, cls, words] = /<span class="why2([^"]*)"[^>]*>(.*?)<\/span><span class="act">/s.exec(html)!;
      return { html, hint: / title="([^"]*)"/.exec(html)![1], cls, words: words!.replace(/<[^>]*>/g, '') };
    };
    return { row, rows: rowsOf(b), mark: w.kermachCheckForm.mark };
  };

  it('a card that waits because of its check is opened, not answered', () => {
    const act = (chk?: string) => picture([{ id: 't1', status: 'ждёт ответа', chk }]).rows[0].act;
    expect(['ask', 'failed', 'timeout', 'start'].map(act)).toEqual(['open', 'open', 'open', 'open']);
    // A question of the agent, whatever the check has said earlier.
    expect([undefined, 'none'].map(act)).toEqual(['answer', 'answer']);
  });

  it('stands in the row of the board', () => {
    const { row, mark } = picture([
      { id: 't1', status: 'ждёт ответа', chk: 'failed' },
      { id: 't2', status: 'ждёт ответа', chk: 'start' },
      { id: 't3', status: 'в очереди', chk: 'none' },
    ]);
    expect(row('t1').cls).toContain('ck-bad');
    expect(row('t1').words).toContain(mark('failed').text);
    expect(row('t2').cls).toContain('ck-warn');
    expect(row('t2').words).toContain(mark('start').text);
    expect(row('t3').words).toContain(mark('none').text);
  });

  const gone = [{ id: 'w', phase: 'f1', state: 'run', items: [{ id: 't1', st: 'closed', why: '' }] }];
  const STANDS: [
    why: string,
    c: { status: string; askMain?: boolean; depends?: string[] },
    more: { waves?: unknown[]; stalls?: Record<string, unknown> },
  ][] = [
    ['остановился', { status: 'в работе' }, { stalls: { t1: { key: 'x', at: 1 } } }],
    ['вкладка закрыта', { status: 'в работе' }, { waves: gone }],
    ['спросила главную сессию', { status: 'ждёт ответа', askMain: true }, {}],
    ['после t9', { status: 'в очереди', depends: ['t9'] }, {}],
    ['пауза', { status: 'пауза' }, {}],
  ];
  it.each(STANDS)('does not take the place of why the card stands: %s', (why, c, more) => {
    const others = c.depends ? [{ id: 't9', status: 'в работе' }] : [];
    const before = picture([{ id: 't1', ...c }, ...others], more).row('t1');
    expect(before.words).toContain(why);
    for (const chk of ['failed', 'timeout', 'start']) {
      const { row, mark } = picture([{ id: 't1', ...c, chk }, ...others], more);
      const now = row('t1');
      expect([now.words, now.cls]).toEqual([before.words, before.cls]);
      // The mark is there too, and its words are in the hint of the row, whatever the width of the panel.
      expect(now.html).toContain(`<span class="ckm ck-${mark(chk).tone}"`);
      expect(now.hint).toContain(mark(chk).text);
    }
  });

  it('is drawn by the window itself', { timeout: 60000 }, async () => {
    // A red answer that is kept already: how the command goes is not the matter here.
    const p = start({ t1: { status: 'ждёт ответа' } });
    rule.ran(p.data, p.project, 't1', LINE, { st: 'failed', code: 1, out: '', why: '' });
    rule.asked(p.data, p.project, 't1');
    await p.open();
    expect(rowOf(await p.snapshot(), 't1')).toMatchObject({ act: 'open', chk: 'failed' });
    expect((await windowRows(await p.snapshot())).t1).toContain('не прошла');
  });

  describe('in a row of a list', () => {
    // The window part needs a page, so the function that draws a row is taken out of it.
    const src = fs.readFileSync(path.join(PLUGIN, 'window.js'), 'utf8');
    const body = /\n  const cardRow = (\(c, byId, pick = false\) => \{\n[\s\S]*?\n  \});\n/.exec(src)![1];
    const row = vm.runInNewContext(`(${body})`, {
      w: page(),
      T,
      got: (o: any, k: string) => o[k],
      RM_STATUS: { 'ждёт ответа': { icon: 'needs', tone: 'warn' }, готово: { icon: 'ready', tone: 'ok' } },
      shownWord: (c: any) => c.status,
      wItems: new Map(),
      crBadge: () => '',
      when: () => '',
      stampAt: () => 0,
      esc: String,
    });
    const meta = (c: Record<string, unknown>) =>
      /<span class="meta([^"]*)"[^>]*>(.*?)<\/span><\/div>/
        .exec(row({ id: 't1', depends: [], ...c }, new Map()))!
        .slice(1)
        .map(signed);

    it('a done card says whether it was checked', () => {
      expect(meta({ status: 'готово', chk: 'passed' })[1]).toContain('[ready] проверена');
      expect(meta({ status: 'готово', chk: 'person' })[1]).toContain('без проверки');
      expect(meta({ status: 'готово' })[1]).not.toContain('провер');
    });

    it('a question to the main session keeps its calm colour', () => {
      expect(meta({ status: 'ждёт ответа', chk: 'failed' })[0]).toBe(' warn');
      expect(meta({ status: 'ждёт ответа', askMain: true })[0]).toBe(' info');
      expect(meta({ status: 'ждёт ответа', askMain: true, chk: 'failed' })[0]).toBe(' info');
    });
  });
});

describe('a check on credits', { timeout: 60000 }, () => {
  /** A card made on credits in a copy, whose check has said this there; null: the job has not come to its check. */
  async function onCredits(
    got: Record<string, unknown> | null,
    result = 'не прошло: проверка не прошла, код 3',
    card: Card = {},
  ) {
    const p = start({ t1: { status: 'в очереди', ...card } });
    const c = copyOf(p, 3);
    await p.open();
    const { id } = await p.handle('creditsSend', 't1');
    const file = path.join(p.project, credits.DIR, `${id}.md`);
    ranIn(p, id, c.copy);
    if (got) rule.ran(p.data, p.project, 't1', LINE, got, { root: c.copy, job: id });
    credits.patchHead(file, { status: 'не прошло', result, closed: board.stamp() });
    await until(async () => (await p.snapshot()).cards[0].status === 'ждёт ответа');
    await p.still();
    return { p, c, id, head: () => credits.get(p.project, id).head };
  }
  const RED = { st: 'failed', code: 3, out: 'the end of red', why: '' };

  it('leaves its red answer for the window too', () => {
    const p = start();
    rule.ran(p.data, p.project, 't1', LINE, RED);
    expect(rule.shownOf(p.data, p.project, 't1')).toMatchObject({
      st: 'failed',
      code: 3,
      out: 'the end of red',
      line: LINE,
    });
    rule.ran(p.data, p.project, 't1', 'another command', { st: 'passed', code: 0, out: '', why: '' });
    expect(rule.shownOf(p.data, p.project, 't1').st).toBe('failed');
  });

  it('a red one is why the card waits: the row has the mark, the card has "Repeat"', async () => {
    const { p } = await onCredits(RED);
    expect(rowOf(await p.snapshot(), 't1')).toMatchObject({ why: 'question', chk: 'failed', act: 'open' });
    const s = await p.state();
    expect([s.result.st, s.result.out, s.again]).toEqual(['failed', 'the end of red', true]);
  });

  /** A card without check_run: its job takes the command from the words. */
  const WORDS: Card = { line: '', words: LINE, by: 'проверяющий — reads the changes' };

  it('a red one of a command from the words of the card is shown the same way', async () => {
    const { p } = await onCredits(RED, undefined, WORDS);
    expect(rowOf(await p.snapshot(), 't1')).toMatchObject({ why: 'question', chk: 'failed', act: 'open' });
    const s = await p.state();
    expect([s.st, s.line, s.result?.st, s.result?.out, s.again]).toEqual([
      'ok',
      LINE,
      'failed',
      'the end of red',
      true,
    ]);
  });

  it('"Repeat" of a command from the words runs it in the copy, a red one leaves the card with the person', async () => {
    const { p, head } = await onCredits(RED, undefined, WORDS);
    expect((await p.handle('checkAgain', 't1')).error).toBeUndefined();
    await until(async () => (await p.state()).result?.out === 'run in the copy' && (await p.state()).again);
    expect([head().status, p.status(), (await p.state()).again]).toEqual(['не прошло', 'ждёт ответа', true]);
    expect([rowOf(await p.snapshot(), 't1').chk, p.runs()]).toEqual(['failed', 0]);
  });

  it('"Repeat" of a command from the words that is green makes the job passed', async () => {
    const { p, c, head } = await onCredits(RED, undefined, WORDS);
    c.says(0);
    expect((await p.handle('checkAgain', 't1')).error).toBeUndefined();
    await until(async () => (await p.snapshot()).cards[0].chk === 'passed');
    expect([head().status, p.status(), p.runs()]).toEqual(['прошло', 'готово', 0]);
    expect((await p.state()).result.st).toBe('passed');
    expect(p.text()).toContain(c.copy);
    // Taken back into work and done here, it is again a card without a command of its own: nothing is asked about it.
    p.put('в работе');
    await until(async () => (await p.snapshot()).cards[0].status === 'в работе');
    await p.still();
    expect(await p.close()).toBe(0);
    await p.still();
    expect([p.status(), p.runs()]).toEqual(['готово', 0]);
  });

  it('a command from the words whose consent was taken back during "Repeat" goes on after a new one', async () => {
    const { p, c, head } = await onCredits(RED, undefined, { ...WORDS, heavy: true });
    const flag = path.join(p.project, 'СТОП-НАГРУЗКА.txt');
    fs.writeFileSync(flag, '');
    c.says(0);
    expect((await p.handle('checkAgain', 't1')).error).toBeUndefined();
    await until(async () => (await p.state()).going === 'load');
    await p.handle('checkForget', 't1');
    fs.rmSync(flag);
    await until(async () => (await p.snapshot()).cards[0].chk === 'ask');
    expect([p.status(), (await p.state()).st]).toEqual(['ждёт ответа', 'new']);
    expect((await p.handle('checkAllow', 't1', { line: LINE, pattern: LINE })).st).toBe('ok');
    await until(async () => (await p.snapshot()).cards[0].chk === 'passed');
    expect([head().status, p.status(), p.runs()]).toEqual(['прошло', 'готово', 0]);
  });

  it('a card made with a command from its words is "checked", and never one without a command', async () => {
    const p = start({ t1: { status: 'в очереди', ...WORDS } });
    const c = copyOf(p, 0);
    await p.open();
    const { id } = await p.handle('creditsSend', 't1');
    const file = path.join(p.project, credits.DIR, `${id}.md`);
    // The card shows the command from the moment it is sent.
    expect((await p.snapshot()).cards[0].chk).toBeUndefined();
    ranIn(p, id, c.copy, true);
    const from = { root: c.copy, job: id };
    rule.ran(p.data, p.project, 't1', LINE, { st: 'passed', code: 0, out: 'fine', why: '' }, from);
    credits.patchHead(file, { status: 'прошло', result: 'прошло: проверка прошла', closed: board.stamp() });
    await until(async () => (await p.snapshot()).cards[0].status === 'готово');
    await p.still();
    expect((await p.snapshot()).cards[0].chk).toBe('passed');
    expect((await p.state()).result).toMatchObject({ st: 'passed', out: 'fine' });
  });

  it('a job that has not come to its check asks for something else', async () => {
    const { p } = await onCredits(null, 'не прошло: нужно разрешение npm ci');
    const row = rowOf(await p.snapshot(), 't1');
    expect([row.why, row.act, row.chk]).toEqual(['question', 'answer', undefined]);
    expect(!!(await p.state()).again).toBe(false);
  });

  it('"Repeat" checks the work in the copy, and a green one makes the job passed: it can be accepted', async () => {
    fast.powershell(true);
    const { p, c, head } = await onCredits(RED);
    c.says(0);
    expect((await p.handle('checkAgain', 't1')).error).toBeUndefined();
    await until(async () => (await p.snapshot()).cards[0].chk === 'passed');
    expect([head().status, p.status(), p.runs()]).toEqual(['прошло', 'готово', 0]);
    // The report names the copy: the changes are still there.
    expect(p.text()).toContain(c.copy);
  });

  it('"Repeat" that is red again leaves the job as it is and the card with the person', async () => {
    const { p, head } = await onCredits(RED);
    expect((await p.handle('checkAgain', 't1')).error).toBeUndefined();
    await until(async () => (await p.state()).result?.out === 'run in the copy' && (await p.state()).again);
    expect([head().status, p.status(), (await p.state()).again]).toEqual(['не прошло', 'ждёт ответа', true]);
    expect(rowOf(await p.snapshot(), 't1').chk).toBe('failed');
  });

  it('"Repeat" goes in the copy even if the board was looked at as it had been before it', async () => {
    const { p, c, head } = await onCredits(RED);
    c.says(0);
    const before = board.read(p.project);
    expect(before.cards[0].status).toBe('ждёт ответа');
    const asked = p.handle('checkAgain', 't1');
    rule.look(p.data, p.project, before, () => false);
    expect((await asked).error).toBeUndefined();
    await until(async () => p.runs() > 0 || (await p.snapshot()).cards[0].chk === 'passed');
    expect([head().status, p.status(), p.runs()]).toEqual(['прошло', 'готово', 0]);
  });

  it('a copy that goes away after "Repeat" is not replaced by the project', async () => {
    const { p, c, head } = await onCredits(RED);
    const asked = p.handle('checkAgain', 't1');
    fs.rmSync(c.copy, { recursive: true, force: true, maxRetries: 5 });
    expect((await asked).error).toBeUndefined();
    await until(() => p.status() === 'ждёт ответа');
    await p.still();
    expect([head().status, p.status(), p.runs()]).toEqual(['не прошло', 'ждёт ответа', 0]);
    expect(!!(await p.state()).again).toBe(false);
  });

  it('the person reads what to do when the folder with the work is gone', async () => {
    const { p, c } = await onCredits(RED);
    const asked = p.handle('checkAgain', 't1');
    fs.rmSync(c.copy, { recursive: true, force: true, maxRetries: 5 });
    expect((await asked).error).toBeUndefined();
    const gone = 'папки с работой задания на кредитах больше нет, проверять негде';
    await until(() => p.log.some((m) => m.includes('карта ждёт ответа: ')));
    const said = p.log.find((m) => m.includes('карта ждёт ответа: '))!;
    expect(said).toContain(gone);
    expect(said).toContain('Закройте карту сами, без проверки, или верните её в работу');
    expect(said, 'a consent would not help').not.toContain('утвердите');
    expect(p.text()).toMatch(new RegExp(`^check_result: не проверено: ${gone}`, 'm'));
    expect([p.status(), p.runs()]).toEqual(['ждёт ответа', 0]);
  });

  it('is not repeated when the copy with the work is gone', async () => {
    const { p, c } = await onCredits(RED);
    fs.rmSync(c.copy, { recursive: true, force: true, maxRetries: 5 });
    expect(!!(await p.state()).again).toBe(false);
    expect((await p.handle('checkAgain', 't1')).error).toBeTruthy();
    expect(p.status()).toBe('ждёт ответа');
  });

  it('a new start of the job forgets the answer of the one before', async () => {
    const { p } = await onCredits(RED);
    rule.jobStarts(p.data, p.project, 't1');
    expect(!!(await p.state()).again).toBe(false);
    expect(rowOf(await p.snapshot(), 't1').chk).toBeUndefined();
  });
});
