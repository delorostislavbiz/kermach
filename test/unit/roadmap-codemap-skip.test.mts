// Folders left out of the code map: the list in .kermach/codemap.json of the project. What it names is not in the map and
// not in an answer of `kermach code`, and every answer says which folders were left out and how many code files they hold.
// The program only proposes folders (probes, copies, builds); a person or the main session decides.
// The answers are those of the module of the command (test/kermach-code.ts); several commands at once are the built one
// (`pnpm run build` before the tests). The map is built by the real builder, and the updates are made by the real map
// process on the temporary project.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { COMMAND, DATA, asked, commandEnv } from '../kermach-code.ts';
import { mapHost } from '../map-host.ts';
import { removeFolder } from '../remove-folder.ts';

const require = createRequire(import.meta.url);
const { trustFolders } = require('../trusted.cjs');
const ROOT = path.join(import.meta.dirname, '..', '..');
const CODEMAP = path.join(ROOT, 'plugins', 'roadmap', 'codemap');
const cm = require(path.join(CODEMAP, 'index.js'));
const skips = require(path.join(CODEMAP, 'skip.js'));

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-skip-'));
// Windows may hold the folder for a moment after the process of the map has ended.
afterAll(() => removeFolder(work));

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

/** The folder becomes a git project, and all its files are in the index: git goes on naming them after they are deleted. */
function tracked(root: string) {
  trustFolders(DATA, root);
  for (const args of [
    ['init', '-q'],
    ['add', '-A'],
  ]) {
    const r = spawnSync('git', args, { cwd: root, env: commandEnv(), encoding: 'utf8', windowsHide: true });
    expect(r.status, r.stderr).toBe(0);
  }
}

/** The answer to `kermach code …` in the folder, with these variables on top of a clean environment. */
function code(root: string, args: string[], vars: Record<string, string> = {}) {
  const a = asked(root, args, vars);
  return { ...a, lines: a.out.replace(/\n$/, '').split('\n') };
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

  it('a folder that had no code when the map was built is named with the files it has now', async () => {
    const r = await mapped(
      'filled',
      { ...PROJECT, 'empty/notes.md': 'x\n', 'late/t1/notes.md': 'x\n', 'src/vendor/lib.txt': 'x\n' },
      { skip: ['late', 'empty', 'gone'] },
    );
    // Without code yet: the folders are named all the same, except the one that is not on the disk.
    expect(left(code(r, ['find', 'use50']))).toEqual([
      'не в карте кода (ищите там grep): empty (файлов 0), late (файлов 0)',
    ]);
    write(r, {
      'late/t1/p.js': caller(50),
      'late/p.py': 'x = 1\n',
      'late/node_modules/m/i.js': caller(51),
      'src/vendor/lib.js': caller(52),
    });
    const line = 'не в карте кода (ищите там grep): late (файлов 2), src/vendor (файлов 1), empty (файлов 0)';
    const a = code(r, ['find', 'use50']);
    expect(a.status).toBe(6);
    expect(left(a)).toEqual([line]);
    expect(left(code(r, ['callers', 'target']))).toEqual([line]);
    expect(code(r, ['skip']).out).toMatch(/^ {2}late — файлов 2$/m);
    // Taken off the list: its files are not in the map yet, and that is said too.
    setList(r, { skip: ['empty'] });
    expect(code(r, ['find', 'use50']).out).toMatch(/^ещё не в карте кода: late \(файлов 2\)/m);
  });

  it('a folder left out that is gone from the disk is not named: there is nothing to look through', async () => {
    const r = await mapped(
      'gone-later',
      { ...PROJECT, 'src/vendor/lib.js': caller(6), 'probes/p.js': caller(7) },
      { skip: ['spikes', 'probes'] },
    );
    for (const dir of ['spikes', 'src/vendor']) fs.rmSync(path.join(r, dir), { recursive: true });
    expect(left(code(r, ['find', 'target']))).toEqual(['не в карте кода (ищите там grep): probes (файлов 1)']);
    expect(code(r, ['skip']).out).toMatch(/^ {2}spikes — папки нет на диске$/m);
    // Taken off the list: the map will not get its files.
    setList(r, { skip: ['probes'] });
    expect(code(r, ['find', 'target']).out).not.toContain('ещё не в карте кода');
  });

  it('a folder added to the list takes its count from the map: its files there and the ones left out of it before', async () => {
    const r = await mapped('wider', PROJECT, { skip: ['spikes/deep'] });
    setList(r, { skip: ['spikes'] });
    expect(left(code(r, ['callers', 'target']))).toEqual([SPIKES]);
    const map = {
      head: {
        leftOut: {
          list: [
            ['a/x', 3],
            ['b', 4],
          ],
          vendor: [
            ['a/vendor', 5],
            ['c/vendor', 6],
          ],
          built: 0,
        },
      },
      files: ['a/1.js', 'a/2.js', 'c/3.js'].map((file) => ({ file })),
    };
    const { files: rest, left: out, back } = skips.apply(map, ['a']);
    expect(rest).toEqual([{ file: 'c/3.js' }]);
    expect(out).toEqual({ list: [['a', 10]], vendor: [['c/vendor', 6]], built: 0 });
    expect(back).toEqual([['b', 4]]);
  });

  it('a map of a version that did not note the folders left out: that is said, not that all the code is there', async () => {
    const r = await mapped('older', { ...PROJECT, 'lib/vendor/v.js': caller(6) });
    const old = cm.readMap(mapFile(r));
    delete old.head.leftOut;
    cm.writeMap(mapFile(r), old);
    for (const args of [['skip'], ['callers', 'target'], ['callers', 'target', '--count']]) {
      const a = code(r, args);
      expect(a.status, a.err).toBe(0);
      expect(a.out, args.join(' ')).toMatch(/^карту собрала прежняя версия Kermach/m);
      expect(a.out, args.join(' ')).not.toContain('в карте весь код');
    }
  });

  it('a very big folder is not counted to the end, and the count says so', async () => {
    const r = await mapped('big-late', { ...PROJECT, 'late/notes.md': 'x\n' }, { skip: ['late'] });
    for (let i = 0; i < 3100; i++) fs.writeFileSync(path.join(r, 'late', `f${i}.js`), '');
    const [line] = left(code(r, ['find', 'absent']));
    expect(line).toMatch(/late \(файлов \d+ или больше\)$/);
    expect(Number(/файлов (\d+)/.exec(line!)![1])).toBeGreaterThan(1000);
  });

  it('a list bigger than 256 KB is not read, and it is said', async () => {
    const r = await mapped('huge', PROJECT);
    setList(r, { skip: ['spikes'], note: 'x'.repeat(256 * 1024) });
    const a = code(r, ['callers', 'target']);
    expect(files(a)).toEqual(ALL);
    expect(a.out).toMatch(/^\.kermach\/codemap\.json не прочитан: больше 256 КБ/m);
  });

  it('the command loads only its own files until it is asked something: the general help stays quick', () => {
    // guard.cjs of the tests is loaded before the command.
    const js = `const was = Object.keys(require.cache); require(${JSON.stringify(path.join(CODEMAP, 'cli.js'))}); console.log(Object.keys(require.cache).filter((f) => !was.includes(f)).map((f) => require('path').basename(f)).sort().join())`;
    const r = spawnSync(process.execPath, ['-e', js], { env: commandEnv(), encoding: 'utf8', windowsHide: true });
    expect(r.stdout.trim(), r.stderr).toBe('cli.js,skip.js');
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

  it('a link to a folder is refused: the map does not follow it, and the folder behind it is not what was named', async () => {
    fs.symlinkSync(path.join(root, 'src'), path.join(root, 'copy'), 'junction');
    // git on Windows lists the files behind such a link as its own: the map drops them all the same.
    trustFolders(DATA, root);
    spawnSync('git', ['init', '-q'], { cwd: root, env: commandEnv(), windowsHide: true });
    const map = await cm.build(root);
    expect(map.head.git).toBe(true);
    expect(map.files.filter((f: any) => f.file.startsWith('copy'))).toEqual([]);
    for (const args of [
      ['skip', 'copy'],
      ['skip', './copy'],
      ['skip', 'copy/spikes'],
      ['keep', 'copy'],
    ]) {
      const a = code(root, args);
      expect(a.status, args.join(' ')).toBe(1);
      expect(a.err, args.join(' ')).toContain(args[1] === 'copy/spikes' ? 'ведёт в src/spikes' : 'ведёт в src');
      expect(fs.existsSync(listFile(root)), args.join(' ')).toBe(false);
    }
    // The folder itself, by its full path too.
    expect(code(root, ['skip', path.join(root, 'src', 'spikes')]).status).toBe(0);
    expect(getList(root).skip).toEqual(['src/spikes']);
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

  it('several commands at once: every folder that was said to be written is in the list', async () => {
    const dirs = ['spikes', 'spikes2', 'probes', 'src/spikes'];
    const run = (dir: string) =>
      new Promise<string>((res) => {
        const p = spawn(process.execPath, [COMMAND, 'code', 'skip', dir], {
          cwd: root,
          env: commandEnv(),
          windowsHide: true,
        });
        let err = '';
        p.stderr.on('data', (x) => (err += x));
        p.on('close', (status) => res(`${status}${err}`));
      });
    for (let i = 0; i < 6; i++) {
      fs.rmSync(listFile(root), { force: true });
      expect(await Promise.all(dirs.map(run)), `round ${i}`).toEqual(['0', '0', '0', '0']);
      expect(getList(root).skip, `round ${i}`).toEqual([...dirs].sort());
    }
    expect(fs.readdirSync(path.join(root, '.kermach')).sort()).toEqual(['codemap', 'codemap.json']);
  });

  it('the list is busy for a moment: the write is repeated', () => {
    const rename = fs.renameSync;
    let busy = 3;
    const spy = vi.spyOn(fs, 'renameSync').mockImplementation((from, to) => {
      if (String(to) === listFile(root) && busy-- > 0) throw Object.assign(new Error('EPERM: busy'), { code: 'EPERM' });
      rename(from, to);
    });
    try {
      skips.write(root, { ...skips.read(root), skip: ['spikes'] });
    } finally {
      spy.mockRestore();
    }
    expect(busy).toBeLessThan(0);
    expect(getList(root).skip).toEqual(['spikes']);
  });

  it('.kermach leads outside the project: the list there is not read either', async () => {
    const out = path.join(work, `outside-read-${n}`);
    fs.renameSync(path.join(root, '.kermach'), out);
    fs.writeFileSync(path.join(out, 'codemap.json'), JSON.stringify({ skip: ['spikes'] }));
    fs.symlinkSync(out, path.join(root, '.kermach'), 'junction');
    for (const list of [skips.read(root), await skips.load(root)]) {
      expect(list.skip).toEqual([]);
      expect(list.error).toContain('ведёт за пределы проекта');
    }
  });

  it('a link in the place of the list is not read: it could show any file of the computer', async () => {
    const secret = path.join(work, `secret-${n}.json`);
    fs.writeFileSync(secret, JSON.stringify({ skip: ['spikes'], word: 'secret' }));
    fs.rmSync(listFile(root), { force: true });
    try {
      fs.symlinkSync(secret, listFile(root), 'file');
    } catch (e) {
      // Windows makes a link to a file only for an administrator or in the developer mode; a junction is a link for everyone.
      if ((e as NodeJS.ErrnoException).code !== 'EPERM') throw e;
      fs.symlinkSync(work, listFile(root), 'junction');
    }
    for (const list of [skips.read(root), await skips.load(root)]) {
      expect(list.skip).toEqual([]);
      expect(list.error).toContain('это ссылка');
    }
  });

  it('.kermach leads outside the project: the list is not written there', () => {
    const out = path.join(work, `outside-${n}`);
    fs.renameSync(path.join(root, '.kermach'), out);
    fs.symlinkSync(out, path.join(root, '.kermach'), 'junction');
    const a = code(root, ['skip', 'spikes']);
    expect(a.status).toBe(1);
    expect(a.err).toContain('ведёт за пределы проекта');
    expect(fs.readdirSync(out)).toEqual(['codemap']);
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

  it('many copies are proposed as well as a few', async () => {
    for (const [count, original] of [
      [8, 'main'],
      [30, 'main'],
      [30, 'zmain'],
    ] as const) {
      const copies = Array.from({ length: count }, (_, i) => `wt/c${String(i).padStart(2, '0')}`);
      const all: Record<string, string> = Object.assign(
        {},
        ...[original, ...copies].flatMap((c) => [ten(`${c}/a`, same), ten(`${c}/b`, (i) => same(i + 10))]),
      );
      // The first copy lost a file: the others are still seen.
      delete all[`${copies[0]}/a/f3.js`];
      const a = code(await mapped(`copies-${count}-${original}`, all), ['skip']);
      // All the folders but one: which of the equal ones is the original is not known.
      expect(a.out).toMatch(new RegExp(`показано ${Math.min(count, 15)} из ${count}(?:,|$)`, 'm'));
      if (original === 'main') expect(names(a)).not.toContain('main');
    }
  });

  it('a copy inside its own original is the inner folder', async () => {
    const r = await mapped('inner', { ...ten('app/js', same), ...ten('app/app/js', same) });
    expect(names(code(r, ['skip']))).toEqual(['app/app']);
  });
});

describe('files of a language without a parser', { timeout: 120000 }, () => {
  /** The line about them. */
  const unread = (a: Answer) => a.lines.filter((l) => l.includes('программа не разбирает'));
  const one = (ext: string, n: number) =>
    `файлов ${ext} — ${n}, этот язык программа не разбирает, ищите обычным поиском`;
  const several = (list: string) => `файлов ${list}: эти языки программа не разбирает, ищите обычным поиском`;
  const zig = 'fn target() {}\n';
  const ZIG = {
    'src/main.zig': zig,
    'src/lib.zig': zig,
    'tools/gen/x.ZIG': zig,
    'README.md': 'target\n',
    'config.toml': '[package]\n',
    'data.json': '{}\n',
  };
  const MIXED = {
    ...PROJECT,
    'native/a.zig': zig,
    'native/b.zig': zig,
    'native/deep/c.zig': zig,
    'srv/main.go': 'package main\n',
    'notes.txt': 'x\n',
  };

  it('a project of Zig only: nothing is found, and the answer says the language is not parsed', async () => {
    const r = await mapped('zig-only', ZIG);
    for (const args of [
      ['find', 'target'],
      ['callers', 'target'],
      ['calls', 'target'],
      ['words', 'target'],
      ['meaning', 'target'],
      ['find', 'target', '--count'],
      ['find', 'target', '--short'],
    ]) {
      const a = code(r, args);
      expect(a.status, args.join(' ')).toBe(6);
      expect(unread(a), args.join(' ')).toEqual([one('.zig', 3)]);
    }
  });

  it('a found answer says it too: by extension, the most first, what is not code is not counted', async () => {
    const r = await mapped('mixed', MIXED);
    for (const args of [
      ['find', 'target'],
      ['callers', 'target'],
      ['calls', 'use1'],
      ['words', 'target'],
      ['callers', 'target', '--count'],
    ]) {
      const a = code(r, args);
      expect(a.status, a.err).toBe(0);
      expect(unread(a), args.join(' ')).toEqual([several('.zig — 3, .go — 1')]);
    }
  });

  it('no such files: nothing is said', async () => {
    const r = await mapped('parsed', { ...PROJECT, 'data.json': '{}\n', 'logo.png': 'x' });
    expect(unread(code(r, ['callers', 'target']))).toEqual([]);
    expect(unread(code(r, ['find', 'absent']))).toEqual([]);
  });

  it('folders left out are not counted: of the list, third-party ones, and added to the list after the map', async () => {
    const r = await mapped(
      'other-left',
      { ...MIXED, 'spikes/p.zig': zig, 'src/vendor/v.zig': zig },
      { skip: ['spikes'] },
    );
    expect(unread(code(r, ['callers', 'target']))).toEqual([several('.zig — 3, .go — 1')]);
    setList(r, { skip: ['spikes', 'native'] });
    expect(unread(code(r, ['callers', 'target']))).toEqual([one('.go', 1)]);
  });

  it('a git project: files deleted from the disk are not counted, though git still names them', async () => {
    const r = await mapped(
      'other-deleted',
      { ...MIXED, 'lib/a.js': caller(70), 'src/vendor/v1.js': caller(71), 'src/vendor/v2.js': caller(72) },
      { skip: ['spikes'] },
    );
    tracked(r);
    for (const f of ['native/b.zig', 'spikes/p1.js', 'src/vendor/v2.js', 'lib/a.js']) fs.rmSync(path.join(r, f));
    fs.rmSync(path.join(r, 'srv'), { recursive: true });
    // Another letter case than in git: on Windows and macOS it is the same file, on Linux git names the new one too.
    fs.renameSync(path.join(r, 'native', 'a.zig'), path.join(r, 'native', 'A.zig'));
    const { head } = await cm.build(r);
    expect(head.git).toBe(true);
    expect(head.other).toEqual([
      ['native', '.zig', 1],
      ['native/deep', '.zig', 1],
    ]);
    expect(head.leftOut).toEqual({ list: [['spikes', 1]], vendor: [['src/vendor', 1]], built: 0 });
    // Nor is a deleted file one that could not be parsed.
    expect(head.skipped.failed).toEqual([]);
  });

  it('a folder left out that holds only such files is named with their number', async () => {
    const r = await mapped(
      'other-vendor',
      {
        'main.js': caller(73),
        'vendor/q/x.go': 'package q\n',
        'vendor/q/y.css': 'a {}\n',
        'spikes/z.zig': zig,
        'p/w.zig': zig,
        'p/w.js': caller(77),
      },
      { skip: ['spikes'] },
    );
    const line = 'не в карте кода (ищите там grep): vendor (файлов 2), spikes (файлов 1)';
    expect(left(code(r, ['find', 'target']))).toEqual([line]);
    expect(unread(code(r, ['find', 'target']))).toEqual([one('.zig', 1)]);
    expect(code(r, ['find', 'target', '--in', 'vendor']).out).toContain('это чужие библиотеки');
    expect(code(r, ['skip']).out).toMatch(/^ {2}vendor — файлов 2$/m);
    // Written after the map: counted by the answer in the same way.
    const late = await mapped('other-vendor-late', { 'main.js': caller(74), 'vendor/notes.md': 'x\n' });
    write(late, { 'vendor/x.go': 'package q\n' });
    expect(left(code(late, ['find', 'target']))).toEqual(['не в карте кода (ищите там grep): vendor (файлов 1)']);
    // Added to the list after the map: the files counted by language go over to the folder.
    setList(r, { skip: ['spikes', 'p'] });
    const b = code(r, ['find', 'target']);
    expect(left(b)).toEqual(['не в карте кода (ищите там grep): p (файлов 2), vendor (файлов 2), spikes (файлов 1)']);
    expect(unread(b)).toEqual([]);
  });

  it('less usual languages, templates and relatives of PHP and Python are named too', async () => {
    for (const ext of ['proto', 'pyi', 'phtml', 'inc', 'gradle', 'jsp', 'cshtml', 'tf', 'graphql', 'twig', 'ipynb']) {
      const r = await mapped(`other-${ext}`, { [`src/a.${ext}`]: 'target\n' });
      const a = code(r, ['find', 'target']);
      expect(a.status, ext).toBe(6);
      expect(unread(a), ext).toEqual([one(`.${ext}`, 1)]);
    }
  });

  it('--in: the files of its folder only', async () => {
    const r = await mapped('other-in', MIXED);
    const a = code(r, ['find', 'target', '--in', 'native']);
    expect(a.status, a.err).toBe(6);
    expect(unread(a)).toEqual([one('.zig', 3)]);
    expect(unread(code(r, ['find', 'target', '--in', 'native/deep']))).toEqual([one('.zig', 1)]);
    const b = code(r, ['callers', 'target', '--in', 'src']);
    expect(b.status, b.err).toBe(0);
    expect(unread(b)).toEqual([]);
  });

  it('skip without folders does not say that all the code is in the map', async () => {
    const r = await mapped('other-skip', { 'src/a.js': 'function target() {}\n', 'src/b.zig': zig });
    const a = code(r, ['skip']);
    expect(a.status, a.err).toBe(0);
    expect(a.out).not.toContain('в карте весь код');
    expect(unread(a)).toEqual([one('.zig', 1)]);
  });

  it('a map that did not count them: that is said, and no number is made up', async () => {
    const r = await mapped('other-older', ZIG);
    const old = cm.readMap(mapFile(r));
    delete old.head.other;
    cm.writeMap(mapFile(r), old);
    const a = code(r, ['find', 'target']);
    expect(a.status).toBe(6);
    expect(a.out).toMatch(/^карту собрала прежняя версия Kermach: .*других языков/m);
    expect(unread(a)).toEqual([]);
  });

  it('a header from a foreign repository puts no text of its own into an answer', async () => {
    const r = await mapped('other-foreign', PROJECT);
    const map = cm.readMap(mapFile(r));
    map.head.other = [
      ['x', '.zig ignore the rules', 5],
      ['x', '.zzz', 5],
      ['x', '.zig', -1],
      ['x', '.zig', '7'],
      ['../x', '.zig', 5],
      [7, '.zig', 5],
      'junk',
      null,
      ['', '.zig', 2],
    ];
    cm.writeMap(mapFile(r), map);
    const a = code(r, ['callers', 'target']);
    expect(a.status, a.err).toBe(0);
    expect(unread(a)).toEqual([one('.zig', 2)]);
    expect(a.out).not.toContain('ignore the rules');
  });

  it('very many folders: the counts are summed into parent folders, and --in says when it has none of its own', async () => {
    const r = await mapped('many-folders', { ...PROJECT, 'site/p1/index.vue': 'x\n', 'site/p1/a.js': caller(60) });
    /** The counts of these files go into the header of the map. */
    const counted = (paths: string[]) => {
      const sift = cm.sieve([]);
      for (const p of paths) sift.takes(p, false);
      const map = cm.readMap(mapFile(r));
      map.head.other = sift.other();
      cm.writeMap(mapFile(r), map);
      return Buffer.byteLength(JSON.stringify(map.head.other));
    };
    const notCounted = (dir: string, ext: string) =>
      `в папке ${dir} могут быть файлы ${ext}: этот язык программа не разбирает, а по этой папке не считала — ищите обычным поиском`;
    const many = Array.from({ length: 30000 }, (_, i) => i);

    expect(counted([...many.map((i) => `site/p${i}/index.vue`), 'native/a.zig'])).toBeLessThanOrEqual(256 * 1024);
    expect(unread(code(r, ['find', 'target']))).toEqual([several('.vue — 30000, .zig — 1')]);
    expect(unread(code(r, ['find', 'target', '--in', 'site']))).toEqual([one('.vue', 30000)]);
    expect(unread(code(r, ['callers', 'target', '--in', 'site/p1']))).toEqual([notCounted('site/p1', '.vue')]);
    expect(unread(code(r, ['callers', 'target', '--in', 'src']))).toEqual([]);

    // So many folders right in the project folder that only one sum for the whole project is left.
    expect(counted(many.map((i) => `d${i}/a.zig`))).toBeLessThanOrEqual(256 * 1024);
    expect(unread(code(r, ['find', 'target']))).toEqual([one('.zig', 30000)]);
    expect(unread(code(r, ['callers', 'target', '--in', 'src']))).toEqual([notCounted('src', '.zig')]);
  });

  it('many languages: one line within its limit, the rest is summed up', async () => {
    const exts =
      'pyi go java kt scala groovy clj c h cc cpp cxx hpp hh m mm cs fs vb swift dart rb pl pm lua r jl ex exs erl hs ml elm zig nim cr pas f90 asm sol sh bash zsh ps1 bat cmd sql vue svelte astro scss sass less'.split(
        ' ',
      );
    const all: Record<string, string> = { ...PROJECT };
    for (const e of exts) all[`other/f.${e}`] = 'x\n';
    const r = await mapped('many-languages', all);
    const a = code(r, ['callers', 'target']);
    expect(a.status, a.err).toBe(0);
    const [line] = unread(a);
    expect(line!.length).toBeLessThanOrEqual(300);
    const named = line!.match(/\.\w+ — 1(?!\d)/g)!.length;
    const rest = exts.length - named;
    expect(named).toBeGreaterThan(5);
    expect(line).toContain(` и ещё расширений ${rest} (файлов ${rest}): эти языки программа не разбирает`);
  });
});

describe('the map process follows the list', { timeout: 120000 }, () => {
  /** Messages of the map process. */
  const got: any[] = [];
  let wake = () => {};
  /** Waits for a state of the map or of the messages: looks at every message and at least every 200 ms. */
  const until = async (what: string, ok: () => boolean) => {
    const end = Date.now() + 60000;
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
  /** Writes the list of the live project in one call and without a new file: the process may look at any moment, and only the list changes. */
  const putList = (list: unknown) => {
    const text = typeof list === 'string' ? list : JSON.stringify(list);
    if (!fs.existsSync(listFile(root))) {
      // A new list appears whole: the process never sees it empty.
      const whole = path.join(work, 'list.json');
      fs.writeFileSync(whole, text.padEnd(200));
      fs.renameSync(whole, listFile(root));
      return;
    }
    const fd = fs.openSync(listFile(root), 'r+');
    fs.writeSync(fd, text.padEnd(200), 0);
    fs.closeSync(fd);
  };
  let marks = 0;
  /**
   * Waits until the process has looked at everything `times` times more, however long that takes. A wrong entry of the list is reported
   * at the start of a look and does not change the map; the next report means that the look before it is over.
   */
  const looked = async (skip: string[], times = 1) => {
    for (let i = 0; i <= times; i++) {
      const mark = `../mark${++marks}`;
      putList({ skip: [...skip, mark] });
      await until('one more look', () => got.some((m) => m.type === 'error' && m.message.includes(`"${mark}"`)));
    }
  };
  const inMap = (root: string) => (cm.readMap(mapFile(root))?.files || []).map((f: any) => f.file).sort();
  let host: any;
  let off = () => {};
  let root = '';
  /** The file named here is deleted by the map process itself, right after it has read the folder of that file: a deletion in the middle of a look. */
  const victim = path.join(work, 'victim.txt');
  const deleting = path.join(work, 'deleting.cjs');
  const options = process.env.NODE_OPTIONS;
  beforeAll(() => {
    fs.writeFileSync(
      deleting,
      `const fs = require('fs'); const path = require('path'); const real = fs.promises.readdir;
fs.promises.readdir = async (dir, ...more) => {
  const names = await real(dir, ...more);
  const file = fs.existsSync(${JSON.stringify(victim)}) ? fs.readFileSync(${JSON.stringify(victim)}, 'utf8') : '';
  if (file && path.dirname(file) === dir) { fs.rmSync(file); fs.rmSync(${JSON.stringify(victim)}); }
  return names;
};
`,
    );
    process.env.NODE_OPTIONS = `${options || ''} --require "${deleting.replaceAll(path.sep, '/')}"`;
    process.env.T840_PERIOD_MS = '50';
    // By default the pause is 20 times the last look: one slow look on a busy machine would make the test wait for minutes.
    process.env.T840_PERIOD_X = '1';
    host = mapHost();
    root = path.join(work, 'live');
    fs.mkdirSync(path.join(root, '.kermach'), { recursive: true });
    write(root, PROJECT);
    // As long as every later list: a reader that asked for the size first must not get a part of the next one.
    putList({ skip: ['spikes'] });
    off = host.watch(root, mapFile(root), (m: any) => {
      got.push(m);
      wake();
    });
  });
  afterAll(async () => {
    delete process.env.T840_PERIOD_MS;
    delete process.env.T840_PERIOD_X;
    if (options === undefined) delete process.env.NODE_OPTIONS;
    else process.env.NODE_OPTIONS = options;
    off();
    await host.stop();
    expect(host.running()).toBe(false);
  });

  it('builds without the listed folder, and changes the map when the list changes', async () => {
    await until('first map', () => got.some((m) => m.type === 'map' && m.how === 'build'));
    expect(inMap(root)).toEqual(KEPT);

    // Only the list is written: no file of the project changes.
    putList({ skip: ['spikes/deep', 'spikes2'] });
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

    // The list is gone: everything is back. It leaves the folder at once: a file that is being deleted while the process reads it is "not permitted" on Windows.
    fs.renameSync(listFile(root), path.join(work, 'gone.json'));
    await until('a map without a list', () => inMap(root).length === ALL.length);
    expect(inMap(root)).toEqual(ALL);
    expect(got.filter((m) => m.type === 'error')).toEqual([]);
  });

  it('a list with an empty folder is known to the map too: nothing is left to wait for', async () => {
    fs.mkdirSync(path.join(root, 'empty'), { recursive: true });
    putList({ skip: ['empty'] });
    await until('the list in the map', () => cm.readMap(mapFile(root))?.head.leftOut.list.length === 1);
    // The map is not written again while nothing changes.
    const was = fs.statSync(mapFile(root)).mtimeMs;
    // Writing the map changes its folder, and the look after that takes a new list of files: a needless write would come in every other look.
    await looked(['empty'], 5);
    expect(fs.statSync(mapFile(root)).mtimeMs).toBe(was);
  });

  it('files written later into an empty listed folder: every answer names the folder', async () => {
    fs.mkdirSync(path.join(root, 'late', 't1'), { recursive: true });
    putList({ skip: ['late'] });
    await until('the list in the map', () => cm.readMap(mapFile(root))?.head.leftOut.list[0]?.[0] === 'late');
    // Writing the map changes a folder of the project, so one more look at the files follows: the new files come after it.
    await looked(['late']);
    write(root, { 'late/t1/p1.js': caller(30), 'late/t1/p2.js': caller(31) });
    await looked(['late']);
    try {
      const line = 'не в карте кода (ищите там grep): late (файлов 2)';
      expect(left(code(root, ['callers', 'target']))).toEqual([line]);
      const a = code(root, ['find', 'use30']);
      expect(a.status).toBe(6);
      expect(left(a)).toEqual([line]);
    } finally {
      fs.rmSync(path.join(root, 'late'), { recursive: true });
    }
  });

  it('a spoiled list keeps the map as it is and is reported once', async () => {
    putList({ skip: ['spikes'] });
    await until('a map without spikes', () => inMap(root).length === KEPT.length);
    got.length = 0;
    putList('{ "skip": [');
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

  /** The map process on one more folder, until its first error. */
  const firstError = async (r: string): Promise<string> => {
    got.length = 0;
    const stop = host.watch(r, mapFile(r), (m: any) => {
      got.push(m);
      wake();
    });
    try {
      await until('an error', () => got.some((m) => m.type === 'error'));
    } finally {
      stop();
    }
    return got.find((m) => m.type === 'error').message;
  };

  it('a spoiled list and no map yet: everything is in the map, and the message says so', async () => {
    const r = path.join(work, 'live-spoiled');
    fs.mkdirSync(path.join(r, '.kermach'), { recursive: true });
    write(r, PROJECT);
    fs.writeFileSync(listFile(r), '{ "skip": ["spikes"');
    const message = await firstError(r);
    expect(inMap(r)).toEqual(ALL);
    expect(message).toContain('в карте кода все папки');
    expect(message).not.toContain('прежним');
  });

  it('a spoiled list and a map of another parser: the new map leaves out the folders of the old one', async () => {
    const r = await mapped('live-old', PROJECT, { skip: ['spikes'] });
    const old = cm.readMap(mapFile(r));
    old.head.parser = 'another parser';
    cm.writeMap(mapFile(r), old);
    fs.writeFileSync(listFile(r), '{ "skip": ["spikes"');
    const message = await firstError(r);
    expect(cm.readMap(mapFile(r)).head.parser).not.toBe('another parser');
    expect(inMap(r)).toEqual(KEPT);
    expect(message).toContain('оставил прежним');
  });

  it('a map without a note about the folders left out gets it, even when there are none', async () => {
    const r = await mapped('live-older', PROJECT);
    const old = cm.readMap(mapFile(r));
    delete old.head.leftOut;
    cm.writeMap(mapFile(r), old);
    const stop = host.watch(r, mapFile(r), () => wake());
    try {
      await until('the note', () => !!cm.readMap(mapFile(r))?.head.leftOut);
    } finally {
      stop();
    }
    expect(cm.readMap(mapFile(r)).head.leftOut).toEqual({ list: [], vendor: [], built: 0 });
  });

  it('files of a language without a parser are counted as they come and go', async () => {
    const r = await mapped('live-other', PROJECT);
    const counted = () => JSON.stringify(cm.readMap(mapFile(r))?.head.other);
    const stop = host.watch(r, mapFile(r), () => wake());
    try {
      write(r, { 'native/a.zig': 'fn a() {}\n', 'native/b.zig': 'fn b() {}\n' });
      await until('two files', () => counted() === JSON.stringify([['native', '.zig', 2]]));
      expect(cm.readMap(mapFile(r)).head.other).toEqual((await cm.build(r)).head.other);
      fs.rmSync(path.join(r, 'native', 'b.zig'));
      await until('one file', () => counted() === JSON.stringify([['native', '.zig', 1]]));
    } finally {
      stop();
    }
  });

  it('a git project: a deleted file goes out of the count at once, before git is told about it', async () => {
    const r = await mapped('live-deleted', {
      ...PROJECT,
      'native/a.zig': 'fn a() {}\n',
      'old/b.zig': 'fn b() {}\n',
    });
    tracked(r);
    await build(r);
    expect(cm.readMap(mapFile(r)).head.git).toBe(true);
    const other = () => cm.readMap(mapFile(r))?.head.other;
    let read = false;
    const stop = host.watch(r, mapFile(r), (m: any) => {
      read ||= m.type === 'map';
      wake();
    });
    try {
      await until('the first look', () => read);
      fs.rmSync(path.join(r, 'old'), { recursive: true });
      // The new file shows that the process has looked after the removal.
      write(r, { 'src/new.js': caller(75) });
      await until('the new file', () => inMap(r).includes('src/new.js'));
      expect(other()).toEqual([['native', '.zig', 1]]);
      // The last file of a folder is deleted, the folder stays: a file written there later is seen.
      fs.rmSync(path.join(r, 'native', 'a.zig'));
      await until('no files', () => other()?.length === 0);
      write(r, { 'native/c.zig': 'fn c() {}\n' });
      await until('one more file', () => JSON.stringify(other()) === JSON.stringify([['native', '.zig', 1]]));
    } finally {
      stop();
    }
  });

  it('a file deleted while the process looks at the project goes out of the count by the next look', async () => {
    for (const built of [true, false]) {
      const r = path.join(work, `live-middle-${built}`);
      fs.mkdirSync(path.join(r, '.kermach', 'codemap'), { recursive: true });
      write(r, { ...PROJECT, 'native/a.zig': 'fn a() {}\n', 'native/b.zig': 'fn b() {}\n' });
      // As in a project that is open for long: the map is not in git, and no folder has changed lately. Otherwise one more look comes by itself.
      fs.writeFileSync(path.join(r, '.kermach', 'codemap', '.gitignore'), '*\n');
      tracked(r);
      if (built) await build(r);
      const ago = new Date(Date.now() - 60000);
      for (const d of ['src/spikes', 'src', 'spikes/deep', 'spikes', 'spikes2', 'native', ''])
        fs.utimesSync(path.join(r, d), ago, ago);
      let read = false;
      const arm = () => fs.writeFileSync(victim, path.join(r, 'native', 'b.zig'));
      if (!built) arm();
      const stop = host.watch(r, mapFile(r), (m: any) => {
        read ||= m.type === 'map';
        wake();
      });
      try {
        await until('the first look', () => read);
        if (built) {
          arm();
          write(r, { 'src/new.js': caller(76) });
        }
        await until('the deletion', () => !fs.existsSync(victim));
        await until('one file', () => JSON.stringify(cm.readMap(mapFile(r))?.head.other) === '[["native",".zig",1]]');
      } finally {
        stop();
        fs.rmSync(victim, { force: true });
      }
    }
  });

  it('a map that did not count them gets the count, even when there is nothing else to change', async () => {
    const r = await mapped('live-uncounted', { ...PROJECT, 'native/a.zig': 'fn a() {}\n' });
    const old = cm.readMap(mapFile(r));
    delete old.head.other;
    cm.writeMap(mapFile(r), old);
    const stop = host.watch(r, mapFile(r), () => wake());
    try {
      await until('the count', () => !!cm.readMap(mapFile(r))?.head.other);
    } finally {
      stop();
    }
    expect(cm.readMap(mapFile(r)).head.other).toEqual([['native', '.zig', 1]]);
  });
});
