// One folder can be written in more than one way: by its short name on Windows (RUNNER~1), through a junction or a link.
// Git writes the full path into a copy of a project, so what the program keeps of the project must be found by any of them,
// and what it kept under the path as it was written before must not be lost.
import { afterAll, beforeAll, describe, expect, it, vi, type TestContext } from 'vite-plus/test';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { trustFolders } = require('../trusted.cjs');
const ROOT = path.join(import.meta.dirname, '..', '..');
const CLI = path.join(ROOT, 'dist', 'bin', 'kermach.cjs');
const guard = require('../guard.cjs');
// The person's answers about the folders are read here, not on this computer.
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-project-key-data-'));
process.env.KERMACH_PIPE = guard.mintPipe('test');
process.env.KERMACH_DATA = DATA;
const board = require('../../plugins/roadmap/board.js');
const allow = require('../../plugins/roadmap/check-allow.js');
const rule = require('../../plugins/roadmap/check-close.js');
const phase = require('../../plugins/roadmap/check-phase.js');
const accept = require('../../plugins/roadmap/accept.js');
const grader = require('../../plugins/roadmap/grader.js');
const checkJob = require('../../plugins/roadmap/check-job.js');
const { watch } = require('../../plugins/roadmap/check-watch.js');
const automations = require('../../plugins/automations/store.js');
const events = require('../../plugins/automations/events.js');

const WIN = process.platform === 'win32';
const LINE = 'node check.cjs';
const AT = '2020-01-01 09:00';
/** A queue of its own: the program of this computer and other files of tests run checks at the same time. */
const QUEUE = `kermach-check-${process.pid}-key`;
/** The name a project had before: its path as it was written. */
const before = (p: string) => (WIN ? path.resolve(p).toLowerCase() : path.resolve(p));
const sha = (s: string) => crypto.createHash('sha1').update(s).digest('hex');

const dirs = [DATA];
beforeAll(() => {
  vi.stubEnv('KERMACH_CHECK_QUEUE', QUEUE);
});
afterAll(() => {
  vi.unstubAllEnvs();
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

/** Another way to write the folder; '' if this disk has none. */
const WAYS: Record<string, (dir: string, full: string) => string> = {
  'a junction': (dir, full) => {
    const at = path.join(dir, 'link');
    fs.symlinkSync(full, at, 'junction');
    return at;
  },
  'a short name': (_dir, full) => {
    if (!WIN) return '';
    const r = spawnSync('cmd.exe', ['/d', '/s', '/c', `"for %I in ("${full}") do @echo %~sI"`], {
      encoding: 'utf8',
      windowsHide: true,
      windowsVerbatimArguments: true,
    });
    const at = r.stdout.trim();
    return /~\d+$/.test(at) ? at : '';
  },
};

function start(ctx: TestContext, way: string) {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-project-key-')));
  dirs.push(dir);
  const full = path.join(dir, 'a shop with a long name');
  const root = path.join(full, '.kermach', 'roadmap');
  const data = path.join(dir, 'data', 'plugins-data', 'roadmap');
  fs.mkdirSync(root, { recursive: true });
  fs.mkdirSync(data, { recursive: true });
  for (const d of [DATA, path.join(dir, 'data')]) trustFolders(d, full);
  const other = WAYS[way]!(dir, full);
  if (!other) ctx.skip('this disk keeps no short names');
  fs.writeFileSync(path.join(full, 'check.cjs'), 'process.exit(0);\n');
  fs.writeFileSync(path.join(root, 'passport.md'), '---\ncard_check: нет\n---\n# Passport\n\n## Что это\nA shop.\n');
  fs.writeFileSync(
    path.join(root, 'f1.md'),
    '---\nid: f1\nstatus: идёт\n---\n# Phase\nЦель: a phase.\nПризнаки готовности:\n- [ ] one\n',
  );
  const card = (id: string, more = `check_run: ${LINE}\n`, status = 'в работе') =>
    fs.writeFileSync(
      path.join(root, `${id}.md`),
      `---\nid: ${id}\nphase: f1\nstatus: ${status}\nkind: сделать\nagent: claude\nmodel: sonnet\ndepends: []\nhuman: без человека\ncreated: ${AT}\n${more}---\n# Card ${id}\nЧто сделать: one line.\nЗачем: a check.\nФайлы: \`${id}.txt\`.\nКак проверить: by eye.\nОсобые указания: —\nЧто сделано: —\nДоказательство: —\n`,
    );
  card('t1');
  const envOf = (own: string, pipe: string) => {
    const env = guard.scrub(process.env);
    for (const k of Object.keys(env)) if (/^(KERMACH|TERMINALUS)_/.test(k)) delete env[k];
    delete env.ELECTRON_RUN_AS_NODE;
    return guard.childOptions({
      ...env,
      KERMACH_PIPE: pipe,
      KERMACH_DATA: path.join(dir, 'data'),
      KERMACH_CHECK_QUEUE: QUEUE,
      APPDATA: path.join(dir, 'appdata'),
      ...(own ? { KERMACH_CARD: own } : {}),
    });
  };
  const command = (cwd: string, args: string[], own = '') => {
    const env = envOf(own, guard.mintPipe('test'));
    const r = spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8', windowsHide: true, env });
    return { code: r.status, out: r.stdout + r.stderr };
  };
  const cli = (cwd: string, args: string[], own = '') => command(cwd, ['roadmap', ...args], own);
  /** The same beside a daemon that this process stands in for. */
  const cliWith = (pipe: string, cwd: string, args: string[]) =>
    new Promise<{ code: number | null; out: string }>((done) => {
      const env = envOf('', pipe);
      const c = spawn(process.execPath, [CLI, 'roadmap', ...args], { cwd, windowsHide: true, env });
      let out = '';
      for (const s of [c.stdout, c.stderr]) s.setEncoding('utf8').on('data', (d) => (out += d));
      c.on('close', (code) => done({ code, out }));
    });
  /** What the program of before has kept of a project in a folder of records. */
  const kept = (sub: string, project: string, what: Record<string, unknown>, age = 0) => {
    const file = path.join(data, sub, `${sha(before(project)).slice(0, 16)}.json`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `${JSON.stringify({ project: before(project), ...what }, null, 1)}\n`);
    const at = Date.now() / 1000 - age;
    fs.utimesSync(file, at, at);
    return file;
  };
  const list = (sub: string) => fs.readdirSync(path.join(data, sub)).sort();
  return { dir, full, other, root, data, card, command, cli, cliWith, kept, list };
}
const CARD = { id: 't1', check_run: LINE };
const yes = (data: string, project: string, pattern = LINE) =>
  allow.approve(data, project, { ...CARD, check_run: pattern }, { line: pattern, pattern, at: AT });
const byHand = (project: string) => board.update(project, 't1', { status: 'готово' });

/** A copy of the project with the work of a job on credits, by its full path and by the other one. */
function copyOf(p: ReturnType<typeof start>, way: string, branch = '') {
  const git = (...a: string[]) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: p.full, stdio: 'ignore' });
  git('init', '-q');
  git('add', '-A');
  git('commit', '-qm', 'one');
  const dir = path.join(p.dir, 'copies');
  const full = path.join(dir, 'a copy with a long name');
  git('worktree', 'add', '-q', ...(branch ? ['-b', branch] : ['--detach']), full);
  for (const d of [DATA, path.join(p.dir, 'data')]) trustFolders(d, full);
  const other = WAYS[way]!(dir, full);
  expect(before(other)).not.toBe(before(full));
  return { full, other };
}
/** Stands in for the daemon: its tabs are these. */
async function daemonOf(sessions: unknown[]) {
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
        s.write(`${JSON.stringify({ id: m.id, ok: true, ...(m.cmd === 'list' ? { sessions } : { pid: 1 }) })}\n`);
    });
  });
  await new Promise<void>((ok) => srv.listen(pipe, ok));
  const stop = () => {
    for (const s of socks) s.destroy();
    srv.close();
  };
  return { pipe, stop };
}
/** The main part of the plugin in a window of the project, with these settings. */
function windowOf(p: ReturnType<typeof start>, settings: Record<string, unknown>) {
  const w = { bag: settings as any, log: [] as string[], api: null as any };
  w.api = require('../../plugins/roadmap/main.js')({
    id: 'roadmap',
    project: { id: 'p1', name: 'shop', path: p.other },
    dataDir: p.data,
    log: (m: string) => w.log.push(m),
    settings: { get: () => structuredClone(w.bag), set: (v: any) => (w.bag = structuredClone(v)) },
    send: () => true,
    terminals: async () => ({ tabs: [{ sid: 's1', kind: 'claude', state: 'working', alive: true }], waiting: [] }),
    readTab: async () => ({ text: '' }),
    onState: () => () => {},
    openTab: async () => ({ error: 'no tab' }),
    notify: () => {},
  });
  return w;
}
const RED = { st: 'failed', code: 3, out: 'red', why: '' };

describe.each(Object.keys(WAYS))('the project is opened by %s', { timeout: 60000 }, (way) => {
  it('the consent of the person holds for the folder, however it is written', (ctx) => {
    const p = start(ctx, way);
    yes(p.data, p.other);
    expect(allow.verdict(p.data, p.full, CARD).st).toBe('ok');
    expect(allow.verdict(p.data, p.other, CARD).st).toBe('ok');
    allow.forget(p.data, p.full, CARD);
    expect(allow.verdict(p.data, p.other, CARD).st).toBe('new');
  });

  it('it holds in a copy of the project', (ctx) => {
    const p = start(ctx, way);
    const git = (...a: string[]) =>
      execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: p.other, stdio: 'ignore' });
    git('init', '-q');
    fs.writeFileSync(path.join(p.root, 'passport.md'), `---\ncard_check: нет\ncheck_all: ${LINE}\n---\n# Passport\n`);
    git('add', '-A');
    git('commit', '-qm', 'one');
    const copy = path.join(p.dir, 'copy');
    git('worktree', 'add', '-q', copy);
    trustFolders(path.join(p.dir, 'data'), copy);
    yes(p.data, p.other);
    const r = p.cli(copy, ['close', 't1', '--done', 'there', '--no-file', 'none', '--tested', 'настоящая']);
    expect([r.code, r.out]).toEqual([0, expect.any(String)]);
    expect(rule.accepted(rule.read(p.data, p.other, true).cards.t1, board.oneCard(p.other, 't1'))).toBe(true);
    fs.copyFileSync(path.join(p.root, 't1.md'), path.join(copy, '.kermach', 'roadmap', 't1.md'));
    const a = p.cli(copy, ['accept', 'f1']);
    expect([a.code, a.out]).toEqual([0, expect.any(String)]);
    expect(phase.verdictOf(p.data, copy, p.full).st).toBe('ok');
  });

  it('the same folder is not a copy of the project', async (ctx) => {
    const p = start(ctx, way);
    yes(p.data, p.full);
    const card = board.oneCard(p.full, 't1');
    const r = await rule.settle({ dataDir: p.data, project: p.other, root: p.full, card });
    expect(r.st).toBe('green');
    expect(rule.shownOf(p.data, p.full, 't1')).toMatchObject({ st: 'passed' });
    expect(rule.shownOf(p.data, p.full, 't1').root, 'a copy it ran in').toBeUndefined();
  });

  it('close in the same folder is not close in a copy', async (ctx) => {
    const p = start(ctx, way);
    const card = board.oneCard(p.full, 't1');
    const o = { dataDir: p.data, project: p.other, root: p.full, card, launched: 0, lang: 'en', print: () => {} };
    expect(await rule.close(o)).toMatchObject({ ok: false, status: 'ждёт ответа' });
    const kept = rule.read(p.data, p.full, true).cards.t1;
    expect(kept).toMatchObject({ consent: true });
    expect(kept, 'the check after the consent goes in the project').not.toHaveProperty('root');
  });

  it('the copy of a job is known by any of its paths', async (ctx) => {
    const p = start(ctx, way);
    const copy = copyOf(p, way);
    yes(p.data, p.full);
    rule.ran(p.data, p.full, 't1', LINE, RED, { root: copy.other, job: 'c1' });
    // The command stands only in the words of the card: it counts in the copy of its job.
    const words = { ...board.oneCard(p.full, 't1'), check_run: '' };
    expect(checkJob.cardIn(p.data, p.full, words, copy.full)).toMatchObject({ check_run: LINE, words: true });
    expect(checkJob.cardIn(p.data, p.full, words, p.full).check_run).toBe('');
    // A new check in the copy is still about the work of this job.
    await rule.settle({ dataDir: p.data, project: p.full, root: copy.full, card: board.oneCard(p.full, 't1') });
    expect(rule.shownOf(p.data, p.full, 't1')).toMatchObject({ st: 'passed', job: 'c1' });
  });

  it.for([
    ['the check has passed there: the job says so, not the card', true],
    ['it is a copy no more: the project is not checked instead', false],
  ] as const)('the window judges the work of a job in its copy; %s', async ([, there], ctx) => {
    const p = start(ctx, way);
    const copy = copyOf(p, way);
    yes(p.data, p.full);
    rule.ran(p.data, p.full, 't1', LINE, RED, { root: copy.other, job: 'c1' });
    rule.patch(p.data, p.full, 't1', () => ({ open: LINE }));
    if (!there) fs.rmSync(path.join(copy.full, '.git'));
    byHand(p.full);
    rule.closedHere(p.data, p.full, board.oneCard(p.full, 't1'));
    const passed: string[] = [];
    const asked: string[] = [];
    const w = watch({
      dataDir: p.data,
      project: p.full,
      retryMs: 50,
      tellMs: 50,
      typedMs: 50,
      log: () => {},
      stopped: () => false,
      sync: () => {},
      changed: () => {},
      runs: () => ({ t1: { copy: copy.full, started: 5 } }),
      solos: () => ({}),
      patchRuns: () => true,
      card: (id: string) => board.oneCard(p.full, id),
      writeStatus: (id: string, status: string, more = {}) => {
        board.update(p.full, id, { status, ...more });
        return { own: { st: status, at: 0 } };
      },
      ask: (id: string) => asked.push(id),
      jobPassed: (_id: string, job: string) => {
        passed.push(job);
        return true;
      },
      jobCarry: () => {},
    });
    w.pass(board.read(p.full));
    await expect.poll(() => w.going('t1'), { timeout: 30000 }).toBe('');
    expect([passed, asked]).toEqual(there ? [['c1'], []] : [[], ['t1']]);
    expect(board.oneCard(p.full, 't1').status).toBe(there ? 'в работе' : 'ждёт ответа');
  });

  it('a consent given before is found, and one taken back does not return', (ctx) => {
    const p = start(ctx, way);
    p.kept('check-allow', p.other, { allow: [{ pattern: LINE, at: AT }], lines: { t2: 'npm test' } });
    const files = p.list('check-allow');
    expect(allow.verdict(p.data, p.full, CARD).st).toBe('ok');
    expect(allow.verdict(p.data, p.full, { id: 't2', check_run: LINE })).toMatchObject({
      st: 'changed',
      was: 'npm test',
    });
    expect(p.list('check-allow'), 'to look changes nothing').toEqual(files);
    allow.forget(p.data, p.full, CARD);
    for (const at of [p.full, p.other]) expect(allow.verdict(p.data, at, CARD).st).toBe('new');
    expect(allow.keeps(p.data, p.full, 't2'), 'the rest stays').toBe(true);
    expect(p.list('check-allow')).toHaveLength(1);
  });

  it('consents given before under both names count together', (ctx) => {
    const p = start(ctx, way);
    p.kept('check-allow', p.other, { allow: [{ pattern: LINE, at: AT }], lines: { t2: 'old', t3: 'three' } }, 60);
    p.kept('check-allow', p.full, { allow: [{ pattern: 'npm test', at: AT }], lines: { t2: 'npm test' } });
    const ask = (id: string, line: string) => allow.verdict(p.data, p.full, { id, check_run: line });
    expect([ask('t1', LINE).st, ask('t1', 'npm test').st]).toEqual(['ok', 'ok']);
    expect([ask('t2', LINE).was, ask('t3', LINE).was], 'the later file knows better').toEqual(['npm test', 'three']);
  });

  it('a card the person has closed before stays closed', (ctx) => {
    const p = start(ctx, way);
    byHand(p.full);
    const c = board.oneCard(p.full, 't1');
    const ok = { by: 'person', line: LINE, closed: c.closed, at: AT };
    const past = [{ ...ok, closed: '2026-12-01 10:00' }];
    p.kept('check-results', p.other, { since: 5, cards: { t1: { open: LINE, ok, past } } }, 60);
    expect(rule.byPerson(p.data, p.full, c)).toBe(true);
    // The command close, called in a copy, wrote under the full path at that time.
    p.kept('check-results', p.full, { since: 9, cards: { t1: { open: LINE }, t2: { open: LINE } } });
    expect(rule.byPerson(p.data, p.full, c)).toBe(true);
    rule.patch(p.data, p.full, 't3', () => ({ open: LINE }));
    const s = rule.read(p.data, p.other, true);
    expect([Object.keys(s.cards).sort(), s.since]).toEqual([['t1', 't2', 't3'], 5]);
    expect(s.cards.t1).toEqual({ open: LINE, ok, past });
    expect(p.list('check-results')).toHaveLength(1);
    expect(rule.held(p.data, p.full, c)).toBe(false);
  });

  it('a phase the person has let go without the check of the project stays so', (ctx) => {
    const p = start(ctx, way);
    const skip = 't1 готово';
    p.kept('check-results', p.other, { since: 5, cards: {}, phases: { f1: { a: 1, skip }, f2: { a: 1 } } }, 60);
    p.kept('check-results', p.full, { since: 9, cards: {}, phases: { f1: { a: 2 } } });
    const phases = () => rule.read(p.data, p.full, true).phases;
    expect(phases()).toEqual({ f1: { a: 2, skip }, f2: { a: 1 } });
    rule.patch(p.data, p.full, 't1', () => ({ open: LINE }));
    expect(p.list('check-results')).toHaveLength(1);
    expect(phases()).toEqual({ f1: { a: 2, skip }, f2: { a: 1 } });
  });

  it('a proof older than the launch of the agent is refused, whatever path the launch is kept under', (ctx) => {
    const p = start(ctx, way);
    p.card('t1', '');
    const rec = { sid: 's1', started: Date.now() - 60000, title: 't1', kind: 'claude' };
    fs.writeFileSync(path.join(p.data, 'run-state.json'), JSON.stringify({ runs: { [before(p.other)]: { t1: rec } } }));
    const proofs = path.join(p.full, '.kermach', 'proofs', 't1');
    const file = path.join(proofs, 'out.txt');
    fs.mkdirSync(proofs, { recursive: true });
    fs.writeFileSync(file, 'seen\n');
    fs.writeFileSync(path.join(proofs, board.CHECKLIST), '- one line — .kermach/proofs/t1/out.txt\n');
    const close = () =>
      p.cli(p.full, [
        'close',
        't1',
        '--done',
        'there',
        '--proof',
        '.kermach/proofs/t1/out.txt',
        '--tested',
        'настоящая',
      ]);
    // Newer than the card, older than the launch.
    fs.utimesSync(file, rec.started / 1000 - 3600, rec.started / 1000 - 3600);
    const r = close();
    expect(r.code).toBe(4);
    expect(r.out).toContain('последний запуск карты');
    fs.utimesSync(file, new Date(), new Date());
    const again = close();
    expect([again.code, again.out]).toEqual([0, expect.any(String)]);
  });

  it('the launch records of the window are found', (ctx) => {
    const p = start(ctx, way);
    const rec = { sid: 's1', started: 5, title: 't1', kind: 'claude' };
    const save = (runs: Record<string, unknown>) =>
      fs.writeFileSync(path.join(p.data, 'run-state.json'), JSON.stringify({ runs }));
    save({ [before(p.other)]: { t1: rec }, [before(p.dir)]: { t9: rec } });
    expect(accept.recsOf(p.full, p.data)).toEqual({ t1: rec });
    expect(p.cli(p.full, ['mode', 'conveyor']).out, 'a card is at work in its tab').toContain('t1');
    expect(p.cli(p.full, ['mode', 'conveyor']).code).toBe(4);
    // Under both names: the later launch.
    save({ [before(p.other)]: { t1: { ...rec, started: 9 }, t2: rec }, [before(p.full)]: { t1: rec } });
    expect(accept.recsOf(p.full, p.data)).toMatchObject({ t1: { started: 9 }, t2: { started: 5 } });
  });

  it('the window goes on with the records it had', async (ctx) => {
    const p = start(ctx, way);
    const rec = { sid: 's1', started: 5, title: 't1', kind: 'claude' };
    const main = { sid: 's0', started: 1, title: 'main' };
    const foreign = { [before(p.dir)]: { t9: rec } };
    // A record the window of before could not write into its bag.
    const later = { t2: { rec: { ...rec, credits: 'c1' }, job: 'c1', fails: 1, why: 'refused' } };
    p.kept('cred-run-later', p.other, { v: 1, later });
    const w = windowOf(p, {
      runs: { [before(p.other)]: { t1: rec }, ...foreign },
      orch: { [before(p.other)]: main },
      openIn: { [before(p.other)]: true },
    });
    try {
      const key = allow.projectKey(p.full);
      expect(w.bag.runs).toMatchObject({ [key]: { t1: rec }, ...foreign });
      expect(Object.keys(w.bag.runs)).toHaveLength(2);
      expect([w.bag.orch, w.bag.openIn]).toEqual([{ [key]: main }, { [key]: true }]);
      expect(w.log.join('\n')).toContain('не записаны записи запуска карт t2');
      const [file, ...more] = p.list('cred-run-later');
      expect(more).toEqual([]);
      expect(JSON.parse(fs.readFileSync(path.join(p.data, 'cred-run-later', file!), 'utf8'))).toMatchObject({
        project: key,
        later,
      });
    } finally {
      w.api.stop('test');
    }
  });

  /** A launch record of a card that the window could not write into its bag. */
  const unwritten = (started: number) => ({
    rec: { sid: '', started, credits: 'c1' },
    job: 'c1',
    fails: 1,
    why: 'refused',
  });

  it('a launch record kept under the former name stays until it is written under the present one', async (ctx) => {
    const p = start(ctx, way);
    const old = p.kept('cred-run-later', p.other, { v: 1, later: { t2: unwritten(5) } });
    const own = path.join(p.data, 'cred-run-later', `${sha(allow.projectKey(p.full)).slice(0, 16)}.json`);
    // The disk refuses the new file.
    const tmp = `${own}.${process.pid}.tmp`;
    fs.mkdirSync(tmp);
    for (const last of [false, true]) {
      const w = windowOf(p, {});
      try {
        expect(w.log.join('\n')).toContain('не записаны записи запуска карт t2');
        expect([fs.existsSync(old), fs.existsSync(own)]).toEqual([true, false]);
        if (!last) continue;
        // The disk is well again, and by then nobody needs the record: the old file must not bring it back.
        fs.rmdirSync(tmp);
        await expect.poll(() => p.list('cred-run-later'), { timeout: 30000 }).toEqual([]);
        expect(w.log.join('\n')).toContain('повтор выброшен');
      } finally {
        w.api.stop('test');
      }
    }
  });

  it.for([
    ['the former name', 9, 5],
    ['the present one', 5, 9],
  ] as const)('of two launch records of a card the later one counts, here it is under %s', ([, then, now], ctx) => {
    const p = start(ctx, way);
    p.kept('cred-run-later', p.other, { v: 1, later: { t2: unwritten(then), t3: unwritten(1) } });
    p.kept('cred-run-later', p.full, { v: 1, later: { t2: unwritten(now), t4: unwritten(2) } });
    const w = windowOf(p, {});
    try {
      const [file, ...more] = p.list('cred-run-later');
      expect(more).toEqual([]);
      const { later } = JSON.parse(fs.readFileSync(path.join(p.data, 'cred-run-later', file!), 'utf8'));
      expect(later).toMatchObject({ t2: unwritten(9), t3: unwritten(1), t4: unwritten(2) });
    } finally {
      w.api.stop('test');
    }
  });

  // By the names in the settings and not by the list in the code: a bag left out of that list would be lost without a word.
  it.for([
    ...['runs', 'past', 'phaseReview', 'solo', 'gradeCost', 'stalls', 'companions'].map((n) => [n, 'by card'] as const),
    ...['compose', 'newcard', 'orch', 'openIn', 'review'].map((n) => [n, 'one'] as const),
  ])('the window takes over what it has kept in "%s"', ([name, kind], ctx) => {
    const p = start(ctx, way);
    const rec = (n: number) => ({ sid: `s${n}`, started: n, at: n });
    const foreign = { [before(p.dir)]: kind === 'one' ? rec(1) : { t9: rec(1) } };
    const mine = kind === 'one' ? rec(5) : { t1: rec(5), t2: rec(6) };
    const w = windowOf(p, { [name]: { [before(p.other)]: mine, ...foreign } });
    try {
      expect(w.bag[name]).toEqual({ [allow.projectKey(p.full)]: mine, ...foreign });
    } finally {
      w.api.stop('test');
    }
  });

  it('an answer from Telegram is taken for a message sent under the former name, and it is asked no more', async (ctx) => {
    const p = start(ctx, way);
    p.card('t1', '', 'ждёт ответа');
    const telegram = require('../../dist/main/telegram.js');
    const file = path.join(p.dir, 'data', 'telegram.json');
    const names = [before(p.other), allow.projectKey(p.full), before(p.dir)];
    const sent = names.map((project, i) => ({ mid: i + 1, project, name: 'shop', card: 't1', at: Date.now() }));
    fs.writeFileSync(file, JSON.stringify({ sent }));
    telegram.init(path.join(p.dir, 'data'));
    const heard = vi.spyOn(telegram, 'watch');
    // The main session was told of the card while it was in work: the card stands no more.
    const told = { key: 'quiet', at: 5, told: 5, st: 'в работе', run: 5 };
    const w = windowOf(p, {
      stall: { pollSec: 0.04, firstSec: 0.04, gatherSec: 0.04 },
      stalls: { [allow.projectKey(p.full)]: { t1: told } },
    });
    try {
      const left = () => JSON.parse(fs.readFileSync(file, 'utf8')).sent.map((x: any) => x.project);
      await expect.poll(left, { timeout: 30000 }).toEqual([before(p.dir)]);
      const answer = heard.mock.calls.find(([name]) => name === before(p.other))?.[1] as any;
      expect(await answer?.({ card: 't1', text: 'take the blue one' })).toMatchObject({ saved: true });
      expect(fs.readFileSync(path.join(p.root, 't1.md'), 'utf8')).toContain('take the blue one');
      expect(heard.mock.calls.map(([name]) => name).sort()).toEqual(names.slice(0, 2).sort());
    } finally {
      w.api.stop('test');
      heard.mockRestore();
    }
  });

  it('the tab of a card that has stopped with an error is known to the automations, once', (ctx) => {
    const p = start(ctx, way);
    const dataDir = path.join(p.dir, 'data');
    const waited = { since: '2026-12-01T09:00:00.000Z', fired: [], title: 'Card t1' };
    const waits = path.join(automations.commonRoot(dataDir), events.WAIT_FILE);
    fs.mkdirSync(path.dirname(waits), { recursive: true });
    fs.writeFileSync(waits, JSON.stringify({ [before(p.other)]: { t1: waited } }));
    let runs: Record<string, unknown> = { [before(p.full)]: { t1: { sid: 's1', started: 5 } } };
    const hub = events.createHub({
      dataDir,
      log: () => {},
      launch: () => {},
      projects: () => [],
      bag: () => ({ runs }),
    });
    try {
      expect(hub.tabError(p.other, 's1')).toBe('t1');
      expect(hub.tabError(p.full, 's1'), 'the same launch').toBe('');
      runs = { [before(p.other)]: { t1: { sid: 's2', started: 9 } } };
      expect(hub.tabError(p.full, 's2'), 'another launch').toBe('t1');
      expect(Object.keys(hub.waits()), 'who waits for an answer since when').toEqual([allow.projectKey(p.full)]);
    } finally {
      hub.close();
    }
  });

  it('a card that goes round in one error is known to the automations', (ctx) => {
    const p = start(ctx, way);
    const dataDir = path.join(p.dir, 'data');
    automations.create(dataDir, {
      project: p.other,
      cfg: { name: 'An error', model: 'haiku', budget: 0.1, notify: false, events: { on: ['card-error'] } },
      task: 'Look at the card.',
    });
    const started: string[] = [];
    let stalls: Record<string, unknown> = {};
    const hub = events.createHub({
      dataDir,
      log: () => {},
      launch: (_id: string, why: { kind: string; detail: string }) => started.push(`${why.kind} ${why.detail}`),
      projects: () => [p.other],
      bag: () => ({ stalls }),
    });
    try {
      hub.tick();
      expect(hub.boards.size).toBe(1);
      stalls = { [before(p.full)]: { t1: { key: 'err:x', at: 1, run: 5, why: 'no such file' } } };
      hub.tick();
      expect(started).toEqual(['card-error t1: no such file']);
    } finally {
      hub.close();
    }
  });

  it('the question of a card does not wait for the person in "History" while the tab it was started from is there', async (ctx) => {
    const p = start(ctx, way);
    p.card('t1', '', 'ждёт ответа');
    const journals = path.join(p.dir, 'claude');
    fs.mkdirSync(path.join(journals, 'projects', 'shop'), { recursive: true });
    const id = '11111111-2222-4333-8444-555555555555';
    const line = (type: string, content: unknown) =>
      JSON.stringify({
        type,
        sessionId: id,
        cwd: p.full,
        timestamp: new Date().toISOString(),
        message: { role: type, content },
      });
    fs.writeFileSync(
      path.join(journals, 'projects', 'shop', `${id}.jsonl`),
      `${line('user', 'Промпт карты t1 — Card t1')}\n${line('assistant', [{ type: 'text', text: 'Which one do I take?' }])}\n`,
    );
    const projects = [{ id: 'p1', name: 'shop', path: p.full }];
    fs.writeFileSync(path.join(p.dir, 'data', 'projects.json'), JSON.stringify({ projects }));
    const dataDir = path.join(p.dir, 'data', 'plugins-data', 'history');
    fs.mkdirSync(dataDir, { recursive: true });
    vi.stubEnv('KERMACH_HISTORY_ROOTS', `claude=${journals};codex=${path.join(p.dir, 'codex')}`);
    const settings = require('../../dist/main/settings.js');
    const runs = { [before(p.other)]: { t1: { sid: 's1', started: 5, from: 's0' } } };
    const kept = vi.spyOn(settings, 'get').mockReturnValue({ pluginSettings: { roadmap: { runs } } });
    // The module of the tabs asks a daemon: another one stands in its place.
    const module = require.resolve('../../dist/main/terminals.js');
    const former = require.cache[module];
    let tabs: { sid: string }[] = [];
    require.cache[module] = { exports: { projectTabs: async () => ({ tabs }) } } as any;
    const api = require('../../plugins/history/main.js')({
      id: 'history',
      project: projects[0],
      dataDir,
      log: () => {},
      settings: { get: () => ({}), set: () => {} },
      send: () => {},
      terminals: async () => ({ tabs: [] }),
    });
    try {
      // The index is one for the process, and the list read by the test before may still be remembered.
      const waits = async () => {
        await api.handle('refresh');
        return (await api.handle('waitCount', { fresh: true })).n;
      };
      await expect.poll(waits, { timeout: 30000 }).toBe(1);
      tabs = [{ sid: 's0' }];
      await expect.poll(waits, { timeout: 10000 }).toBe(0);
    } finally {
      api.stop();
      kept.mockRestore();
      if (former) require.cache[module] = former;
      else delete require.cache[module];
      vi.stubEnv('KERMACH_HISTORY_ROOTS', undefined);
    }
  });

  it('an agent at work in its tab holds the acceptance', async (ctx) => {
    const p = start(ctx, way);
    fs.writeFileSync(path.join(p.root, 'passport.md'), `---\ncard_check: нет\ncheck_all: ${LINE}\n---\n# Passport\n`);
    p.card('t1', 'closed: 2020-01-02 10:00\n', 'готово');
    yes(p.data, p.full);
    const tab = { sid: 's9', title: 't1 Card t1', meta: { kind: 'claude' }, state: 'working' };
    const d = await daemonOf([{ ...tab, project: p.other }]);
    try {
      const r = await p.cliWith(d.pipe, p.full, ['accept', 'f1']);
      expect(r.out).toContain('когда остановятся агенты: t1');
      expect(r.code).toBe(4);
    } finally {
      d.stop();
    }
    const alone = await daemonOf([{ ...tab, project: p.dir }]);
    try {
      const r = await p.cliWith(alone.pipe, p.full, ['accept', 'f1']);
      expect([r.code, r.out], 'a tab of another project').toEqual([0, expect.any(String)]);
    } finally {
      alone.stop();
    }
  });

  it('a copy is known by any of its paths to the command copy, and is not removed from inside of it', (ctx) => {
    const p = start(ctx, way);
    const copy = copyOf(p, way, 'kermach/one');
    const sub = path.join(copy.other, 'sub');
    fs.mkdirSync(sub);
    for (const cwd of [copy.other, sub]) {
      const r = p.command(cwd, ['copy', 'remove', '--force']);
      expect([r.code, r.out]).toEqual([4, expect.stringContaining('вы в папке копии')]);
    }
    expect(fs.existsSync(path.join(copy.full, 'check.cjs'))).toBe(true);
    // Git gives the path of a copy as it stands in its own files, and those may have been written with another one.
    const trees = path.join(p.full, '.git', 'worktrees');
    const at = path.join(trees, fs.readdirSync(trees)[0]!, 'gitdir');
    fs.writeFileSync(at, `${path.join(copy.other, '.git').split(path.sep).join('/')}\n`);
    const r = p.command(copy.full, ['copy', 'diff']);
    expect([r.code, r.out]).toEqual([0, expect.any(String)]);
  });

  it('an answer of the person is known, a former one too', (ctx) => {
    const p = start(ctx, way);
    grader.answer(p.data, p.other, 't1', 'take the blue one');
    const known = (project: string) =>
      grader.answersOf(board.oneCard(p.full, 't1').body, { dataDir: p.data, project, ref: 't1' });
    expect(known(p.full)).toContain('take the blue one');
    const file = path.join(p.data, 'answers.json');
    // It is kept under the name every path of the folder leads to: another path may be gone later.
    const kept: { where: string }[] = Object.values(JSON.parse(fs.readFileSync(file, 'utf8')).items);
    expect(kept.map((x) => x.where)).toEqual([`${before(p.full)}|t1`]);
    const items = { [sha(`${before(p.other)}|t1|take the blue one`)]: { at: AT, where: `${before(p.other)}|t1` } };
    fs.writeFileSync(file, JSON.stringify({ items }));
    expect([known(p.full), known(p.other)]).toEqual([
      expect.stringContaining('take the blue one'),
      expect.stringContaining('take the blue one'),
    ]);
    // A fingerprint of another project does not count, whatever stands beside it.
    fs.writeFileSync(file, JSON.stringify({ items: { [Object.keys(items)[0]!]: { at: AT, where: `${p.dir}|t1` } } }));
    expect(known(p.full)).toBe('');
  });

  it('the permission to work with notes holds, a former one too', (ctx) => {
    const p = start(ctx, way);
    const take = (cwd: string) => p.cli(cwd, ['note', 'take', 'd1'], 't1');
    expect(take(p.full).code, 'not allowed yet').toBe(5);
    expect(p.cli(p.other, ['note', 'allow', 't1']).code).toBe(0);
    expect(take(p.full).code).not.toBe(5);
    const file = path.join(p.data, 'notes-allow.json');
    const former = { [sha(`${before(p.other)}|t1|notes: да`)]: { at: AT, where: `${p.other}|t1` } };
    fs.writeFileSync(file, JSON.stringify({ items: former }));
    expect(take(p.full).code).not.toBe(5);
    expect(p.cli(p.full, ['note', 'allow', 't1', '--off']).code).toBe(0);
    expect(JSON.parse(fs.readFileSync(file, 'utf8')).items).toEqual({});
  });
});
