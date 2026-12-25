// Folders left out of the code map: the list in .kermach/codemap.json of the project. What it names is not in the map and
// not in an answer of `kermach code`, and every answer says which folders were left out and how many code files they hold.
// The program only proposes folders (probes, copies, builds); a person or the main session decides.
// The CLI is the built one (`pnpm run build` before the tests), the map is built by the real builder, and the updates are
// made by the real map process on the temporary project.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vite-plus/test';

const require = createRequire(import.meta.url);
const guard = require('../guard.cjs');
const ROOT = path.join(import.meta.dirname, '..', '..');
const CLI = path.join(ROOT, 'dist', 'bin', 'kermach.cjs');
const CODEMAP = path.join(ROOT, 'plugins', 'roadmap', 'codemap');
const cm = require(path.join(CODEMAP, 'index.js'));

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-skip-'));
afterAll(() => fs.rmSync(work, { recursive: true, force: true }));

const listFile = (root: string) => path.join(root, '.kermach', 'codemap.json');
const mapFile = (root: string) => path.join(root, '.kermach', 'codemap', 'map.jsonl');
const setList = (root: string, list: unknown) => fs.writeFileSync(listFile(root), JSON.stringify(list));
const getList = (root: string) => JSON.parse(fs.readFileSync(listFile(root), 'utf8'));

function write(root: string, files: Record<string, string>) {
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), text);
  }
}

const build = async (root: string) => cm.writeMap(mapFile(root), await cm.build(root));

/** A project folder with these files, this list and a map. */
async function mapped(name: string, files: Record<string, string>, list?: unknown): Promise<string> {
  const root = path.join(work, name);
  fs.mkdirSync(path.join(root, '.kermach', 'codemap'), { recursive: true });
  write(root, files);
  if (list !== undefined) setList(root, list);
  await build(root);
  return root;
}

/** `kermach code …` in the folder, with these variables on top of a clean environment. */
function code(root: string, args: string[], vars: Record<string, string> = {}) {
  const env = guard.scrub(process.env);
  for (const k of Object.keys(env)) if (/^(KERMACH|TERMINALUS)_/.test(k)) delete env[k];
  delete env.ELECTRON_RUN_AS_NODE;
  const r = spawnSync(process.execPath, [CLI, 'code', ...args], {
    cwd: root,
    env: guard.childOptions({
      ...env,
      KERMACH_PIPE: guard.mintPipe('test'),
      KERMACH_DATA: path.join(work, 'data'),
      APPDATA: path.join(work, 'appdata'),
      ...vars,
    }),
    encoding: 'utf8',
    windowsHide: true,
    timeout: 30000,
  });
  const lines = r.stdout.replace(/\n$/, '').split('\n');
  return { status: r.status, out: r.stdout, err: r.stderr, lines };
}
type Answer = ReturnType<typeof code>;

/** The files named by the rows of an answer. */
const files = (a: Answer) =>
  a.lines
    .map((l) => /^([\w./-]+\.js):\d/.exec(l.trim())?.[1])
    .filter((f): f is string => !!f)
    .sort();
/** The line about the folders left out. */
const left = (a: Answer) => a.lines.filter((l) => l.startsWith('не в карте кода'));
/** The line with the program's proposals. */
const proposed = (a: Answer) => a.lines.filter((l) => l.startsWith('похоже на пробы, копии или сборки'));

const caller = (n: number) => `function use${n}() {\n  target();\n}\n`;
/** `target` in src; its calls in src, in two folders named spikes and in one named spikes2. */
const PROJECT = {
  'src/a.js': `function target() {}\n${caller(1)}`,
  'src/spikes/own.js': caller(2),
  'spikes/p1.js': caller(3),
  'spikes/deep/p2.js': `${caller(4)}function onlyProbe() {}\n`,
  'spikes/notes.md': 'target\n',
  'spikes2/s.js': caller(5),
};
const KEPT = ['spikes2/s.js', 'src/a.js', 'src/spikes/own.js'];
const ALL = ['spikes/deep/p2.js', 'spikes/p1.js', ...KEPT];
const SPIKES = 'не в карте кода (ищите там grep): spikes (файлов 2)';

/** Ten small files of one folder, enough for a proposal. */
const ten = (dir: string, text = (i: number) => `function ${dir.replace(/\W/g, '_')}${i}() {}\n`) =>
  Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`${dir}/f${i}.js`, text(i)]));

describe('kermach code, folders left out of the map', { timeout: 120000 }, () => {
  let root = '';
  let plain = '';
  beforeAll(async () => {
    root = await mapped('listed', PROJECT, { skip: ['spikes'] });
    plain = await mapped('plain', PROJECT);
  }, 120000);

  it('nothing of a listed folder is found, its namesakes stay, and the folder is named with its count', () => {
    expect(files(code(plain, ['callers', 'target']))).toEqual(ALL);
    for (const args of [
      ['callers', 'target'],
      ['callers', 'target', '--short'],
      ['words', 'target'],
      ['meaning', 'target'],
    ]) {
      const a = code(root, args);
      expect(a.status, a.err).toBe(0);
      expect([...new Set(files(a))], args.join(' ')).toEqual(KEPT);
      expect(left(a), args.join(' ')).toEqual([SPIKES]);
    }
    expect(code(root, ['callers', 'target', '--count']).lines).toEqual(['показано 0 из 3 (только счёт)', SPIKES]);
    for (const args of [
      ['find', 'target'],
      ['calls', 'use1'],
    ]) {
      const a = code(root, args);
      expect(a.status, a.err).toBe(0);
      expect(left(a), args.join(' ')).toEqual([SPIKES]);
    }
  });

  it('nothing is found: the folder left out is named, the name may be there', () => {
    for (const args of [
      ['find', 'onlyProbe'],
      ['callers', 'onlyProbe'],
      ['words', 'onlyProbe'],
      ['find', 'onlyProbe', '--count'],
    ]) {
      const a = code(root, args);
      expect(a.status, args.join(' ')).toBe(6);
      expect(left(a), args.join(' ')).toEqual([SPIKES]);
    }
  });

  it('no list: nothing is left out and nothing is said', () => {
    const a = code(plain, ['callers', 'target']);
    expect(left(a)).toEqual([]);
    expect(proposed(a)).toEqual([]);
    expect(a.out).not.toContain('codemap.json');
  });

  it('third-party folders are named too', async () => {
    const r = await mapped('vendor', {
      ...PROJECT,
      'src/vendor/lib.js': caller(6),
      'src/vendor/more/lib2.js': caller(7),
      'src/marked.umd.js': caller(8),
    });
    const a = code(r, ['callers', 'target']);
    expect(files(a)).toEqual(ALL);
    expect(left(a)).toEqual(['не в карте кода (ищите там grep): src/vendor (файлов 2)']);
    const s = code(r, ['skip']);
    expect(s.status, s.err).toBe(0);
    expect(s.out).toMatch(/^ {2}src\/vendor — файлов 2$/m);
    expect(s.out).toMatch(/^ {2}\*\.min\.js, \*\.umd\.js, \*\.bundle\.js — файлов 1$/m);
  });

  it('--in: only the folders that touch it are named, and a folder left out says why it is empty', () => {
    expect(left(code(root, ['callers', 'target', '--in', 'src']))).toEqual([]);
    for (const dir of ['spikes', 'spikes/deep']) {
      const a = code(root, ['callers', 'target', '--in', dir]);
      expect(a.status, a.err).toBe(6);
      expect(a.out).toContain(`папка ${dir} не входит в карту кода`);
      expect(left(a)).toHaveLength(1);
    }
  });

  it('the list is newer than the map: a folder is left out at once, a returned one is said to be not there yet', async () => {
    const r = await mapped('newer', PROJECT);
    setList(r, { skip: ['spikes'] });
    const a = code(r, ['callers', 'target']);
    expect(files(a)).toEqual(KEPT);
    expect(left(a)).toEqual([SPIKES]);
    await build(r);
    setList(r, { skip: [] });
    const b = code(r, ['callers', 'target']);
    expect(files(b)).toEqual(KEPT);
    expect(b.out).toMatch(/^ещё не в карте кода: spikes \(файлов 2\)/m);
    fs.rmSync(listFile(r));
    expect(code(r, ['callers', 'target']).out).toMatch(/^ещё не в карте кода: spikes \(файлов 2\)/m);
  });

  it('the list may be written in any usual way; what is not a folder of the project is refused aloud', async () => {
    const list = { skip: ['./spikes/', 'a\\b', 'spikes/deep'] };
    const r = await mapped('ways', { ...PROJECT, 'a/b/x.js': caller(9) }, list);
    const a = code(r, ['callers', 'target']);
    expect(files(a)).toEqual(KEPT);
    expect(left(a)).toEqual([`${SPIKES}, a/b (файлов 1)`]);
    if (process.platform !== 'linux') {
      setList(r, { skip: ['SPIKES', 'a/b'] });
      expect(files(code(r, ['callers', 'target']))).toEqual(KEPT);
    }
    for (const bad of ['../x', '/', '', '.', 'C:/x', 7, null, 'a/../b']) {
      setList(r, { skip: ['spikes', 'a/b', bad] });
      const b = code(r, ['callers', 'target']);
      expect(files(b), String(bad)).toEqual(KEPT);
      expect(b.out, String(bad)).toMatch(/^\.kermach\/codemap\.json: /m);
    }
  });

  it('a spoiled list does not change what is left out, and it is said', async () => {
    const r = await mapped('spoiled', PROJECT, { skip: ['spikes'] });
    for (const text of ['{ "skip": [', '[]', '{ "skip": "spikes" }', 'null']) {
      fs.writeFileSync(listFile(r), text);
      const a = code(r, ['callers', 'target']);
      expect(files(a), text).toEqual(KEPT);
      expect(left(a), text).toEqual([SPIKES]);
      expect(a.out, text).toMatch(/^\.kermach\/codemap\.json не прочитан/m);
    }
  });

  it('many folders with long names stay within the limit of an answer', async () => {
    const all: Record<string, string> = { ...PROJECT };
    const skip: string[] = [];
    for (let i = 0; i < 60; i++) {
      const dir = `${'long-folder-name/'.repeat(5)}n${i}`;
      skip.push(dir);
      all[`${dir}/x.js`] = caller(100 + i);
    }
    const r = await mapped('crowd', all, { skip });
    for (const args of [['callers', 'target'], ['find', 'absent'], ['callers', 'target', '--count'], ['skip']]) {
      const a = code(r, args);
      expect(a.out.length).toBeLessThanOrEqual(8000);
      expect(a.lines.length).toBeLessThanOrEqual(100);
      expect(Math.max(...a.lines.map((l) => l.length))).toBeLessThanOrEqual(300);
    }
    const [line] = left(code(r, ['callers', 'target']));
    const named = line!.match(/\(файлов 1\)/g)!.length;
    expect(named).toBeGreaterThan(1);
    expect(line).toMatch(new RegExp(` и ещё папок ${60 - named} \\(файлов ${60 - named}\\)$`));
    expect(code(r, ['skip']).out).toMatch(/^показано 15 из 60/m);
  });
});

describe('the closing lines and the limit', { timeout: 120000 }, () => {
  it('an answer that fills the limit keeps the room for them', async () => {
    const all: Record<string, string> = { ...PROJECT, ...ten('probes') };
    for (let i = 0; i < 150; i++) all[`src/m${i}.js`] = `function many() {}\nfunction by${i}() { many(); }\n`;
    const r = await mapped('full', all, { skip: ['spikes'] });
    fs.appendFileSync(path.join(r, 'src/m0.js'), '\n');
    const a = code(r, ['callers', 'many']);
    expect(a.lines).toHaveLength(100);
    expect(a.out.length).toBeLessThanOrEqual(8000);
    expect(left(a)).toEqual([SPIKES]);
    expect(proposed(a)).toHaveLength(1);
    expect(a.out).toMatch(/^изменены после сборки карты/m);
    expect(a.out).toMatch(/^показано 15 из 150/m);
  });
});

describe('kermach code skip and keep', { timeout: 120000 }, () => {
  let root = '';
  let n = 0;
  beforeEach(async () => {
    root = await mapped(`decide-${n++}`, { ...PROJECT, ...ten('probes') });
  }, 120000);

  it('skip and keep write the list, and other keys of the file stay', () => {
    setList(root, { note: 'mine', skip: ['src/spikes'] });
    const a = code(root, ['skip', 'spikes', './probes/']);
    expect(a.status, a.err).toBe(0);
    expect(a.out).toContain('spikes');
    expect(getList(root)).toEqual({ note: 'mine', skip: ['probes', 'spikes', 'src/spikes'], keep: [] });
    expect(files(code(root, ['callers', 'target']))).toEqual(['spikes2/s.js', 'src/a.js']);
    const b = code(root, ['keep', 'spikes']);
    expect(b.status, b.err).toBe(0);
    expect(getList(root)).toEqual({ note: 'mine', skip: ['probes', 'src/spikes'], keep: ['spikes'] });
    expect(files(code(root, ['callers', 'target']))).toEqual([
      'spikes/deep/p2.js',
      'spikes/p1.js',
      'spikes2/s.js',
      'src/a.js',
    ]);
    expect(fs.readdirSync(path.join(root, '.kermach')).sort()).toEqual(['codemap', 'codemap.json']);
  });

  it('a folder is named from the current one with ./, and a parent takes in its subfolders', () => {
    expect(code(path.join(root, 'spikes'), ['skip', './deep']).status).toBe(0);
    expect(getList(root).skip).toEqual(['spikes/deep']);
    expect(code(root, ['skip', 'spikes']).status).toBe(0);
    expect(getList(root).skip).toEqual(['spikes']);
    const a = code(root, ['keep', 'spikes/deep']);
    expect(a.status).toBe(1);
    expect(a.err).toContain('внутри папки spikes');
    expect(getList(root).skip).toEqual(['spikes']);
  });

  it('a listed folder that is gone from the disk can be taken off the list', () => {
    setList(root, { skip: ['gone', 'spikes'] });
    const a = code(root, ['keep', 'gone']);
    expect(a.status, a.err).toBe(0);
    expect(getList(root).skip).toEqual(['spikes']);
  });

  it('a card agent and an automation cannot change the list', () => {
    setList(root, { skip: [] });
    const was = fs.readFileSync(listFile(root), 'utf8');
    for (const vars of [
      { KERMACH_CARD: 't5' },
      { TERMINALUS_CARD: 't5' },
      { KERMACH_CARD: 't5,t6' },
      { KERMACH_AUTOMATION: 'a-1234abcd' },
    ] as Record<string, string>[]) {
      for (const cmd of ['skip', 'keep']) {
        const a = code(root, [cmd, 'spikes'], vars);
        expect(a.status, `${cmd} ${JSON.stringify(vars)}`).toBe(5);
        expect(a.err).toContain('нет доступа');
        expect(a.out).toBe('');
      }
      expect(code(root, ['skip'], vars).status).toBe(0);
    }
    expect(fs.readFileSync(listFile(root), 'utf8')).toBe(was);
    expect(code(root, ['skip', 'spikes'], { KERMACH_CARD: 'compose' }).status).toBe(0);
  });

  it('a wrong folder or a spoiled list is an error, and the file is not touched', async () => {
    write(root, { 'src/vendor/lib.js': caller(6) });
    await build(root);
    for (const args of [
      ['skip', 'nosuch'],
      ['skip', '.'],
      ['skip', '..'],
      ['skip', work],
      ['skip', 'src/a.js'],
      ['skip', 'spikes', 'nosuch'],
      ['skip', 'spikes', '--short'],
      ['skip', 'src/vendor'],
      ['keep'],
      ['keep', 'nosuch'],
      ['keep', 'src/vendor'],
    ]) {
      const a = code(root, args);
      expect(a.status, args.join(' ')).toBe(1);
      expect(a.err, args.join(' ')).toMatch(/^kermach: /);
      expect(a.out, args.join(' ')).toBe('');
      expect(fs.existsSync(listFile(root)), args.join(' ')).toBe(false);
    }
    for (const text of ['{ "skip": [', '{ "skip": ["../x"] }']) {
      fs.writeFileSync(listFile(root), text);
      const a = code(root, ['skip', 'spikes']);
      expect(a.status, text).toBe(1);
      expect(a.err, text).toContain('codemap.json');
      expect(fs.readFileSync(listFile(root), 'utf8')).toBe(text);
    }
  });

  it('a folder of probes is proposed until it is decided about, and not to a card agent', () => {
    const a = code(root, ['callers', 'target']);
    expect(files(a)).toEqual(ALL);
    expect(proposed(a)).toHaveLength(1);
    expect(proposed(a)[0]).toContain('probes (файлов 10)');
    expect(proposed(a)[0]).toContain('kermach code skip');
    expect(proposed(code(root, ['find', 'absent']))).toHaveLength(1);
    expect(proposed(code(root, ['callers', 'target'], { KERMACH_CARD: 't5' }))).toEqual([]);
    expect(code(root, ['skip']).out).toMatch(/^ {2}probes — файлов 10, .*проб/m);
    expect(code(root, ['keep', 'probes']).status).toBe(0);
    expect(proposed(code(root, ['callers', 'target']))).toEqual([]);
    expect(code(root, ['skip']).out).not.toMatch(/^ {2}probes — файлов 10, .*проб/m);
    expect(code(root, ['skip', 'probes']).status).toBe(0);
    expect(proposed(code(root, ['callers', 'target']))).toEqual([]);
    expect(getList(root)).toEqual({ skip: ['probes'], keep: [] });
  });
});

describe('what is proposed', { timeout: 120000 }, () => {
  const names = (a: Answer) => a.lines.map((l) => /^ {2}(\S+) — файлов \d+, /.exec(l)?.[1]).filter(Boolean);
  const same = (i: number) => `function same${i}() { return ${i}; }\n`;

  it('probes, copies and builds by name; small folders and usual ones are not', async () => {
    const r = await mapped('by-name', {
      ...ten('src'),
      ...ten('test'),
      ...ten('tools/dist'),
      ...ten('backup'),
      ...ten('site-old/js'),
      ...ten('spikes/one'),
      ...ten('spikes/build'),
      'tmp/x.js': 'function few() {}\n',
    });
    expect(names(code(r, ['skip'])).sort()).toEqual(['backup', 'site-old', 'spikes', 'tools/dist']);
  });

  it('a copy by its content, whatever its name; both folders are named', async () => {
    const r = await mapped('by-content', {
      ...ten('main/js', same),
      ...ten('shipped/js', same),
      ...ten('other'),
      // Equal files that are not a copy of a folder.
      ...Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`pkg/p${i}/index.js`, 'function same() {}\n'])),
    });
    const a = code(r, ['skip']);
    expect(names(a)).toHaveLength(1);
    expect(a.out).toMatch(/^ {2}(?:shipped — .* main|main — .* shipped)/m);
    expect(proposed(code(r, ['callers', 'same1']))).toHaveLength(1);
  });

  it('a copy inside its own original is the inner folder', async () => {
    const r = await mapped('inner', { ...ten('app/js', same), ...ten('app/app/js', same) });
    expect(names(code(r, ['skip']))).toEqual(['app/app']);
  });
});

describe('the map process follows the list', { timeout: 120000 }, () => {
  /** Messages of the map process. */
  const got: any[] = [];
  let wake = () => {};
  /** Waits for a state of the map or of the messages: looks at every message and at least every 200 ms. */
  const until = async (what: string, ok: () => boolean) => {
    const end = Date.now() + 30000;
    while (!ok()) {
      if (Date.now() > end) throw new Error(`no ${what}; messages: ${JSON.stringify(got).slice(0, 2000)}`);
      await new Promise<void>((res) => {
        const t = setTimeout(res, 200);
        wake = () => {
          clearTimeout(t);
          res();
        };
      });
    }
  };
  const inMap = (root: string) => (cm.readMap(mapFile(root))?.files || []).map((f: any) => f.file).sort();
  let host: any;
  let off = () => {};
  let root = '';
  beforeAll(() => {
    process.env.T840_PERIOD_MS = '50';
    host = require(path.join(CODEMAP, 'host.js'));
    root = path.join(work, 'live');
    fs.mkdirSync(path.join(root, '.kermach'), { recursive: true });
    write(root, PROJECT);
    setList(root, { skip: ['spikes'] });
    off = host.watch(root, mapFile(root), (m: any) => {
      got.push(m);
      wake();
    });
  });
  afterAll(async () => {
    delete process.env.T840_PERIOD_MS;
    off();
    await host.stop();
    expect(host.running()).toBe(false);
  });

  it('builds without the listed folder, and changes the map when the list changes', async () => {
    await until('first map', () => got.some((m) => m.type === 'map' && m.how === 'build'));
    expect(inMap(root)).toEqual(KEPT);

    // Only the list is written: no file of the project changes.
    setList(root, { skip: ['spikes/deep', 'spikes2'] });
    await until('a map by the second list', () => inMap(root).includes('spikes/p1.js'));
    expect(inMap(root)).toEqual(['spikes/p1.js', 'src/a.js', 'src/spikes/own.js']);
    expect(left(code(root, ['callers', 'target']))).toEqual([
      'не в карте кода (ищите там grep): spikes/deep (файлов 1), spikes2 (файлов 1)',
    ]);

    // The updated map is the map a new build gives.
    const live = cm.readMap(mapFile(root));
    const fresh = await cm.build(root);
    const names = (m: any) => m.files.map((f: any) => f.file).sort();
    expect(names(live)).toEqual(names(fresh));
    expect(live.head.leftOut).toEqual(fresh.head.leftOut);

    // The list is gone: everything is back.
    fs.rmSync(listFile(root));
    await until('a map without a list', () => inMap(root).length === ALL.length);
    expect(inMap(root)).toEqual(ALL);
    expect(got.filter((m) => m.type === 'error')).toEqual([]);
  });

  it('a list with an empty folder is known to the map too: nothing is left to wait for', async () => {
    fs.mkdirSync(path.join(root, 'empty'), { recursive: true });
    setList(root, { skip: ['empty'] });
    await until('the list in the map', () => cm.readMap(mapFile(root))?.head.leftOut.list.length === 1);
    // The map is not written again while nothing changes.
    const was = fs.statSync(mapFile(root)).mtimeMs;
    await new Promise((res) => setTimeout(res, 1500));
    expect(fs.statSync(mapFile(root)).mtimeMs).toBe(was);
  });

  it('a spoiled list keeps the map as it is and is reported once', async () => {
    setList(root, { skip: ['spikes'] });
    await until('a map without spikes', () => inMap(root).length === KEPT.length);
    got.length = 0;
    fs.writeFileSync(listFile(root), '{ "skip": [');
    await until('an error', () => got.some((m) => m.type === 'error'));
    // Files of the project are still followed, and the error is not repeated in the next rounds.
    write(root, { 'src/new.js': caller(20) });
    await until('the new file', () => inMap(root).includes('src/new.js'));
    write(root, { 'src/new2.js': caller(21) });
    await until('one more file', () => inMap(root).includes('src/new2.js'));
    expect(inMap(root)).toEqual([...KEPT, 'src/new.js', 'src/new2.js'].sort());
    expect(got.filter((m) => m.type === 'error')).toHaveLength(1);
    expect(got.find((m) => m.type === 'error').message).toContain('codemap.json');
  });
});
