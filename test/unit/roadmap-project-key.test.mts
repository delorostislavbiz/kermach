// One folder can be written in more than one way: by its short name on Windows (RUNNER~1), through a junction or a link.
// Git writes the full path into a copy of a project, so what the program keeps of the project must be found by any of them,
// and what it kept under the path as it was written before must not be lost.
import { afterAll, describe, expect, it, type TestContext } from 'vite-plus/test';
import { execFileSync, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.join(import.meta.dirname, '..', '..');
const CLI = path.join(ROOT, 'dist', 'bin', 'kermach.cjs');
const guard = require('../guard.cjs');
const board = require('../../plugins/roadmap/board.js');
const allow = require('../../plugins/roadmap/check-allow.js');
const rule = require('../../plugins/roadmap/check-close.js');
const phase = require('../../plugins/roadmap/check-phase.js');
const accept = require('../../plugins/roadmap/accept.js');
const grader = require('../../plugins/roadmap/grader.js');

const WIN = process.platform === 'win32';
const LINE = 'node check.cjs';
const AT = '2020-01-01 09:00';
/** The name a project had before: its path as it was written. */
const before = (p: string) => (WIN ? path.resolve(p).toLowerCase() : path.resolve(p));
const sha = (s: string) => crypto.createHash('sha1').update(s).digest('hex');

const dirs: string[] = [];
afterAll(() => {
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
  const cli = (cwd: string, args: string[], own = '') => {
    const env = guard.scrub(process.env);
    for (const k of Object.keys(env)) if (/^(KERMACH|TERMINALUS)_/.test(k)) delete env[k];
    delete env.ELECTRON_RUN_AS_NODE;
    const r = spawnSync(process.execPath, [CLI, 'roadmap', ...args], {
      cwd,
      encoding: 'utf8',
      windowsHide: true,
      env: guard.childOptions({
        ...env,
        KERMACH_PIPE: guard.mintPipe('test'),
        KERMACH_DATA: path.join(dir, 'data'),
        APPDATA: path.join(dir, 'appdata'),
        ...(own ? { KERMACH_CARD: own } : {}),
      }),
    });
    return { code: r.status, out: r.stdout + r.stderr };
  };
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
  return { dir, full, other, root, data, card, cli, kept, list };
}
const CARD = { id: 't1', check_run: LINE };
const yes = (data: string, project: string, pattern = LINE) =>
  allow.approve(data, project, { ...CARD, check_run: pattern }, { line: pattern, pattern, at: AT });
const byHand = (project: string) => board.update(project, 't1', { status: 'готово' });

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
    p.kept('check-results', p.other, { since: 5, cards: { t1: { open: LINE, ok } } }, 60);
    expect(rule.byPerson(p.data, p.full, c)).toBe(true);
    // The command close, called in a copy, wrote under the full path at that time.
    p.kept('check-results', p.full, { since: 9, cards: { t1: { open: LINE }, t2: { open: LINE } } });
    expect(rule.byPerson(p.data, p.full, c)).toBe(true);
    rule.patch(p.data, p.full, 't3', () => ({ open: LINE }));
    const s = rule.read(p.data, p.other, true);
    expect([Object.keys(s.cards).sort(), s.since]).toEqual([['t1', 't2', 't3'], 5]);
    expect(s.cards.t1.ok).toEqual(ok);
    expect(p.list('check-results')).toHaveLength(1);
    expect(rule.held(p.data, p.full, c)).toBe(false);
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
    let bag: any = {
      runs: { [before(p.other)]: { t1: rec }, ...foreign },
      orch: { [before(p.other)]: main },
      openIn: { [before(p.other)]: true },
    };
    const api = require('../../plugins/roadmap/main.js')({
      id: 'roadmap',
      project: { id: 'p1', name: 'shop', path: p.other },
      dataDir: p.data,
      log: () => {},
      settings: { get: () => structuredClone(bag), set: (v: any) => (bag = structuredClone(v)) },
      send: () => true,
      terminals: async () => ({ tabs: [{ sid: 's1', kind: 'claude', state: 'working', alive: true }], waiting: [] }),
      onState: () => () => {},
      openTab: async () => ({ error: 'no tab' }),
      notify: () => {},
    });
    try {
      const key = allow.projectKey(p.full);
      expect(bag.runs).toMatchObject({ [key]: { t1: rec }, ...foreign });
      expect(Object.keys(bag.runs)).toHaveLength(2);
      expect([bag.orch, bag.openIn]).toEqual([{ [key]: main }, { [key]: true }]);
    } finally {
      api.stop('test');
    }
  });

  it('an answer of the person is known, a former one too', (ctx) => {
    const p = start(ctx, way);
    grader.answer(p.data, p.other, 't1', 'take the blue one');
    const known = (project: string) =>
      grader.answersOf(board.oneCard(p.full, 't1').body, { dataDir: p.data, project, ref: 't1' });
    expect(known(p.full)).toContain('take the blue one');
    const file = path.join(p.data, 'answers.json');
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
