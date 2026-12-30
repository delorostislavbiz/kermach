// `kermach code` answers within one limit, in lines and in characters, and says how much of the found it has shown
// ("показано N из M"). Many declarations of one name share the limit: each one still keeps its count.
// A small project is written to a temporary folder, its map is built by the real builder, and the module of the command reads it.
// The built command (`pnpm run build` before the tests, this file does not build) is started once for each kind of answer: it
// prints what the module answers, so the other tests of `kermach code`, here and in the files beside, ask the module.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import { asked, started, type Said } from '../kermach-code.ts';
import { removeFolder } from '../remove-folder.ts';

const require = createRequire(import.meta.url);
const MAX_LINES = 100;
const MAX_CHARS = 8000;
const MAX_ROWS = 15;
const LINE_CHARS = 300;

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-code-'));
afterAll(() => removeFolder(work));

const file = (i: number) => `src/f${String(i).padStart(3, '0')}.js`;

/** A project folder with these files and a map of them. */
async function mapped(name: string, files: Record<string, string>): Promise<string> {
  const root = path.join(work, name);
  fs.mkdirSync(path.join(root, '.kermach', 'codemap'), { recursive: true });
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), text);
  }
  const cm = require('../../plugins/roadmap/codemap/index.js');
  cm.writeMap(path.join(root, '.kermach', 'codemap', 'map.jsonl'), await cm.build(root));
  return root;
}

/**
 * `count` files, each with its own `same` (3 calls of `helper`), 20 calls of that `same` and one line with `mark`,
 * a name that no declaration has. `at` names a file, `by` is the function that calls `same`.
 */
function project(name: string, count: number, at = file, by = 'caller'): Promise<string> {
  const files: Record<string, string> = {};
  for (let i = 0; i < count; i++) {
    files[at(i)] = [
      'function helper(x) { return x; }',
      'function same(x) {',
      ...Array.from({ length: 3 }, (_, k) => `  helper(x + ${k});`),
      '}',
      `function ${by}() {`,
      '  const o = { mark: 1 };',
      ...Array.from({ length: 20 }, (_, k) => `  same(${k});`),
      '  return o;',
      '}',
      'function lonely() {}',
      '',
    ].join('\n');
  }
  return mapped(name, files);
}

/**
 * `classes` classes with a method `shared` and `calls` calls of it through an unknown receiver: each of them may be a call
 * of any of the methods. The last class also calls its own method, and that link is exact.
 */
function sharing(name: string, classes: number, calls: number): Promise<string> {
  const files: Record<string, string> = {};
  for (let i = 0; i < classes; i++) {
    const own = i === classes - 1 ? '  own() { this.shared(); }\n' : '';
    files[file(i)] = `class C${i} {\n  shared() { return 1; }\n${own}}\n`;
  }
  files['src/a.js'] = Array.from({ length: calls }, (_, i) => `function use${i}(o) { o.shared(); }\n`).join('');
  return mapped(name, files);
}

/**
 * 40 methods `run`, each called once by its own class and calling a function of its own once. The class names have `long`
 * more characters: a header with its row takes so many of them that fewer than MAX_ROWS rows fit.
 */
function bulky(name: string, long: number): Promise<string> {
  const files: Record<string, string> = {};
  for (let i = 0; i < 40; i++) {
    const own = `C${i}${'x'.repeat(long)}`;
    files[file(i)] = `function to${own}() {}\nclass ${own} {\n  run() { to${own}(); }\n  by() { this.run(); }\n}\n`;
  }
  return mapped(name, files);
}

/** The answer to `kermach code …` in the project folder. */
function code(root: string, ...args: string[]) {
  const a = asked(root, args);
  return { ...a, lines: a.out.replace(/\n$/, '').split('\n') };
}

/** The "показано N из M" line of an answer: [N, M]. */
function shown(out: string): [number, number] {
  const m = /^показано (\d+) из (\d+)/m.exec(out);
  expect(m, `no "показано N из M" in:\n${out.slice(0, 600)}`).not.toBeNull();
  return [Number(m![1]), Number(m![2])];
}

function within(a: { out: string; lines: string[] }) {
  expect(a.out.length, 'characters').toBeLessThanOrEqual(MAX_CHARS);
  expect(a.lines.length, 'lines').toBeLessThanOrEqual(MAX_LINES);
  expect(Math.max(...a.lines.map((l) => l.length)), 'the longest line').toBeLessThanOrEqual(LINE_CHARS);
}

/** The counter says what is really printed: N rows of the answer, all different, M found without a limit. Returns N. */
function honest(a: ReturnType<typeof code>, row: RegExp, total: number): number {
  expect(a.status, a.err).toBe(0);
  within(a);
  const [n, m] = shown(a.out);
  expect(m).toBe(total);
  const rows = a.lines.filter((l) => row.test(l));
  expect(n).toBe(rows.length);
  expect(new Set(rows).size, 'different rows').toBe(rows.length);
  return n;
}

/** The same, and the characters are enough for all the rows an answer may have. */
function counted(a: ReturnType<typeof code>, row: RegExp, total: number) {
  expect(honest(a, row, total)).toBe(Math.min(total, MAX_ROWS));
}

let many = ''; // 60 declarations of `same`
let huge = ''; // 150: more places than the limit has lines
let tiny = ''; // one: everything fits
let deep = ''; // 60 with paths of about 90 characters: the characters end before the lines
let wordy = ''; // 60 called from functions with names longer than a line of an answer
let shared = ''; // 40 methods of one name, 30 calls that may be of any of them
let pair = ''; // 2 methods, 3 such calls
const deepFile = (i: number) => `src/${'a-folder-with-a-long-name/'.repeat(3)}f${String(i).padStart(3, '0')}.js`;
beforeAll(async () => {
  many = await project('many', 60);
  huge = await project('huge', 150);
  tiny = await project('tiny', 1);
  deep = await project('deep', 60, deepFile);
  wordy = await project('wordy', 60, file, `caller${'WithAVeryLongName'.repeat(20)}`);
  shared = await sharing('shared', 40, 30);
  pair = await sharing('pair', 2, 3);
  // Changed after the map was built: such an answer has one more line at the end.
  fs.appendFileSync(path.join(huge, file(0)), '\n');
}, 120000);

describe('kermach code, one limit for the whole answer', { timeout: 120000 }, () => {
  it('find: 60 declarations', () => {
    counted(code(many, 'find', 'same'), /^src\/f\d{3}\.js:\d+-\d+ function same$/, 60);
  });

  it('callers: every declaration keeps its count', () => {
    const a = code(many, 'callers', 'same');
    counted(a, /^ {2}src\/f\d{3}\.js:\d+ function caller$/, 60 * 20);
    for (let i = 0; i < 60; i++) expect(a.out).toContain(`== ${file(i)}:2-6 function same — всего 20\n`);
  });

  it('calls: every declaration keeps its count', () => {
    const a = code(many, 'calls', 'same');
    counted(a, /^ {2}src\/f\d{3}\.js:\d+ → /, 60 * 3);
    for (let i = 0; i < 60; i++) expect(a.out).toContain(`== ${file(i)}:2-6 function same — всего 3\n`);
  });

  it('callers of a name nobody calls: the explanation is given once', () => {
    const a = code(many, 'callers', 'lonely');
    expect(a.status, a.err).toBe(0);
    within(a);
    expect(shown(a.out)).toEqual([0, 0]);
    expect(a.lines.filter((l) => /никто не вызывает/.test(l))).toHaveLength(1);
    expect(a.lines.filter((l) => /^== .* function lonely — всего 0$/.test(l))).toHaveLength(60);
  });

  it('words and meaning', () => {
    for (const cmd of ['words', 'meaning']) counted(code(many, cmd, 'same'), /^src\/f\d{3}\.js:\d+-\d+ function /, 120);
  });

  it('find of a name that no declaration has: lines of text', () => {
    counted(code(many, 'find', 'mark'), /^src\/f\d{3}\.js:8 {2}const o/, 60);
  });

  it('more places than the limit holds: the rest is counted in one line', () => {
    const a = code(huge, 'callers', 'same');
    expect(a.status, a.err).toBe(0);
    within(a);
    expect(a.out).toMatch(/^изменены после сборки карты/m);
    const heads = a.lines.filter((l) => /^== .* — всего 20$/.test(l)).length;
    const rest = /ещё мест с этим именем: (\d+), в них всего (\d+)/.exec(a.out);
    expect(rest).not.toBeNull();
    expect(heads + Number(rest![1])).toBe(150);
    expect(Number(rest![2])).toBe(Number(rest![1]) * 20);
    const [n, m] = shown(a.out);
    expect(m).toBe(150 * 20);
    expect(n).toBe(MAX_ROWS);
    expect(a.lines.filter((l) => /^ {2}src\//.test(l))).toHaveLength(MAX_ROWS);
  });

  it('long paths: the characters are limited too, and the found rows are still there', () => {
    counted(code(deep, 'callers', 'same'), /^ {2}src\/.*:\d+ function caller$/, 60 * 20);
    counted(code(deep, 'calls', 'same'), /^ {2}src\/.*:\d+ → /, 60 * 3);
    counted(code(deep, 'find', 'same'), /^src\/.* function same$/, 60);
  });

  it('the characters end before the rows: N is what is printed', async () => {
    const seen: number[] = [];
    for (const long of [210, 240, 270]) {
      const root = await bulky(`bulky-${long}`, long);
      for (const n of [
        honest(code(root, 'callers', 'run'), /^ {2}src\/f\d{3}\.js:4 method C/, 40),
        honest(code(root, 'calls', 'run'), /^ {2}src\/f\d{3}\.js:3 → /, 40),
      ]) {
        expect(n).toBeGreaterThan(5);
        expect(n).toBeLessThan(MAX_ROWS);
        seen.push(n);
      }
    }
    expect(new Set(seen).size, 'different N for different lengths').toBeGreaterThan(1);
  });

  it('a very long line is cut', () => {
    counted(code(wordy, 'callers', 'same'), /^ {2}src\/f\d{3}\.js:\d+ function callerWith.*…$/, 60 * 20);
  });

  it('a call that may be of any declaration is shown and counted once, an exact one goes first', () => {
    const a = code(shared, 'callers', 'shared');
    counted(a, /^ {2}src\//, 31);
    for (let i = 0; i < 39; i++) expect(a.out).toContain(`== ${file(i)}:2 method C${i}.shared — всего 30\n`);
    expect(a.out).toContain(`== ${file(39)}:2 method C39.shared — всего 31\n  ${file(39)}:3 method C39.own\n`);
    expect(a.out).toContain('показан один раз');
  });

  it('the places left out: a call that may be of any of them is counted once', async () => {
    const a = code(await sharing('crowd', 150, 30), 'callers', 'shared');
    counted(a, /^ {2}src\//, 31);
    const rest = /ещё мест с этим именем: (\d+), в них всего (\d+)/.exec(a.out);
    expect(rest).not.toBeNull();
    expect(Number(rest![1])).toBeGreaterThan(1);
    expect(a.lines.filter((l) => l.startsWith('== ')).length + Number(rest![1])).toBe(150);
    expect(Number(rest![2])).toBe(30);
  });

  it('a changed file is named when the answer has only a header from it', async () => {
    const root = await sharing('touched', 3, 2);
    fs.appendFileSync(path.join(root, file(1)), '\n');
    const a = code(root, 'callers', 'shared');
    expect(a.lines.filter((l) => l.includes(file(1)) && !l.startsWith('изменены'))).toEqual([
      `== ${file(1)}:2 method C1.shared — всего 2`,
    ]);
    expect(a.lines.filter((l) => l.startsWith('изменены'))).toEqual([
      `изменены после сборки карты (строки могли сдвинуться): ${file(1)}`,
    ]);
  });

  it('a cut never leaves half of an emoji', async () => {
    const smiles = '\u{1F600}'.repeat(200);
    // One more letter before the emoji: one text of each two is cut in the middle of a pair.
    const root = await mapped('emoji', {
      'src/a.js': `function f() {\n  const mark = '${smiles}';\n  const markk = '${smiles}';\n}\n`,
    });
    const broken: string[] = [];
    for (const [status, ...args] of [
      [6, 'find', `absent ${smiles}`],
      [6, 'find', `absentt ${smiles}`],
      [0, 'find', 'mark'],
      [0, 'find', 'markk'],
      [0, 'words', 'mark'],
      [0, 'words', 'markk'],
    ] as [number, ...string[]][]) {
      const a = code(root, ...args);
      expect(a.status, a.err).toBe(status);
      expect(a.out).toContain('\u{1F600}');
      if (a.out.includes('\uFFFD')) broken.push(args.join(' ').replace(/ \u{1F600}+/u, ''));
    }
    expect(broken).toEqual([]);
  });

  it('nothing is left out when every call is shown', () => {
    const a = code(pair, 'callers', 'shared');
    counted(a, /^ {2}src\//, 4);
    expect(a.out).toMatch(/^показано 4 из 4$/m);
    expect(code(tiny, 'callers', 'helper').out).not.toContain('показан один раз');
  });

  it('a small answer is whole', () => {
    const a = code(tiny, 'callers', 'helper');
    counted(a, /^src\/f000\.js:\d+ function same$/, 3);
    expect(shown(a.out)).toEqual([3, 3]);
  });

  it('two calls on one line are one row, in the counts too', async () => {
    // Different receivers: the map keeps such calls apart.
    const text = (x: string) => `class ${x} {\n  twice() {}\n}\nfunction by${x}(a, b) { a.twice(); b.twice(); }\n`;
    const one = await mapped('one-line', { 'src/a.js': text('A') });
    counted(code(one, 'callers', 'twice'), /^src\/a\.js:4 function byA$/, 1);
    const two = await mapped('two-lines', { 'src/a.js': text('A'), 'src/b.js': text('B') });
    const a = code(two, 'callers', 'twice');
    counted(a, /^ {2}src\//, 2);
    expect(a.out).toContain('== src/a.js:2 method A.twice — всего 2\n');
  });

  it('nothing found, with a very long query', () => {
    for (const args of [
      ['find', 'x'.repeat(20000)],
      ['words', Array.from({ length: 1500 }, (_, i) => `absent${i}`).join(' ')],
    ]) {
      const a = code(many, ...args);
      expect(a.status, a.err).toBe(6);
      within(a);
      expect(shown(a.out)).toEqual([0, 0]);
    }
  });
});

describe('kermach code, the keys: --in, --short, --count', { timeout: 120000 }, () => {
  let folders = ''; // src, src/deep, src2 and core: the same names in different folders
  let close = ''; // two declarations on one line, both called on another one
  beforeAll(async () => {
    folders = await mapped('folders', {
      'core/base.js': 'function base() {}\nfunction twin() {}\n',
      'src/a.js': [
        'function first() {}',
        'function second() {}',
        'function pairCall() { first(); second(); }',
        'function inA() {',
        '  base();',
        '  twin();',
        '}',
        "const flag = '--no-daemon';",
        '',
      ].join('\n'),
      'src/deep/b.js': 'function inB() {\n  base();\n}\n',
      'src2/c.js': 'function inC() {\n  base();\n}\nfunction twin() {}\n',
      'docs/readme.md': 'base\n',
    });
    close = await mapped('close', {
      'src/a.js': 'function x1() {} function x2() {}\nfunction both() { x1(); x2(); }\n',
    });
  }, 120000);

  /** The lines of an answer that name a place: they start with a path. */
  const places = (a: ReturnType<typeof code>) => a.lines.map((l) => l.trim()).filter((l) => /^[\w./-]+\.js:\d/.test(l));

  /** The answer is good and its places are exactly these, told by "file:line". */
  function only(a: ReturnType<typeof code>, want: string[]) {
    expect(a.status, a.err).toBe(0);
    within(a);
    expect(places(a).map((l) => /^[^:]+:\d+/.exec(l)![0])).toEqual(want);
    expect(shown(a.out)).toEqual([want.length, want.length]);
  }

  it('--in: declarations, calls and lines of the folder only, and not of its namesake', () => {
    only(code(folders, 'find', 'twin', '--in', 'src2'), ['src2/c.js:4']);
    only(code(folders, 'callers', 'base'), ['src/a.js:5', 'src/deep/b.js:2', 'src2/c.js:2']);
    only(code(folders, 'callers', 'base', '--in', 'src'), ['src/a.js:5', 'src/deep/b.js:2']);
    only(code(folders, 'callers', 'base', '--in', 'src/deep'), ['src/deep/b.js:2']);
    for (const cmd of ['words', 'meaning']) {
      const a = code(folders, cmd, 'base', '--in', 'src');
      expect(a.status, a.err).toBe(0);
      expect(
        places(a)
          .map((l) => l.split(':')[0])
          .sort(),
      ).toEqual(['src/a.js', 'src/deep/b.js']);
      expect(shown(a.out)).toEqual([2, 2]);
    }
  });

  it('--in: a name declared outside the folder is told apart from an unknown one', () => {
    const a = code(folders, 'find', 'base', '--in', 'src');
    only(a, ['src/a.js:5', 'src/deep/b.js:2']);
    expect(a.out).toContain('объявления «base» в папке src нет (вне неё: 1)');
    const b = code(folders, 'calls', 'inA', '--in', 'src2');
    expect(b.status, b.err).toBe(6);
    expect(b.out).toContain('в папке src2 объявления «inA» нет (вне неё: 1)');
    expect(shown(b.out)).toEqual([0, 0]);
  });

  it('--in: calls picks the declarations of the folder, what they call may be anywhere', () => {
    const a = code(folders, 'calls', 'inA', '--in', 'src');
    only(a, ['src/a.js:5', 'src/a.js:6']);
    expect(a.out).toContain('→ core/base.js:1 function base');
  });

  it('--in with several declarations: those of the folder and those called from it', () => {
    const a = code(folders, 'callers', 'twin', '--in', 'src');
    expect(a.lines.filter((l) => l.startsWith('== '))).toEqual([
      '== core/base.js:2 function twin — всего 1',
      '== src2/c.js:4 function twin — всего 1',
    ]);
    expect(places(a)).toEqual(['src/a.js:6 function inA возможно']);
    expect(shown(a.out)).toEqual([1, 1]);
    const own = code(folders, 'callers', 'twin', '--in', 'src2');
    expect(own.lines.filter((l) => l.startsWith('== '))).toEqual(['== src2/c.js:4 function twin — всего 0']);
    const none = code(folders, 'callers', 'twin', '--in', 'src/deep');
    expect(none.status, none.err).toBe(0);
    expect(none.out).toContain('в папке src/deep никто не вызывает');
    expect(none.lines.filter((l) => l.startsWith('== '))).toEqual([]);
    expect(shown(none.out)).toEqual([0, 0]);
  });

  it('--in: from the project folder, from the current one with ./ or ../, or a full path', () => {
    const want = ['src/deep/b.js:2'];
    only(code(folders, 'callers', 'base', '--in', 'src/deep/'), want);
    only(code(path.join(folders, 'src'), 'callers', 'base', '--in', 'src/deep'), want);
    only(code(path.join(folders, 'src'), 'callers', 'base', '--in', './deep'), want);
    only(code(path.join(folders, 'src', 'deep'), 'callers', 'base', '--in', '.'), want);
    only(code(folders, 'callers', 'base', '--in', path.join(folders, 'src', 'deep')), want);
    expect(shown(code(path.join(folders, 'src'), 'callers', 'base', '--in', '..').out)).toEqual([3, 3]);
  });

  it.runIf(process.platform !== 'linux')(
    '--in: the letter case of the folder does not matter where the disk ignores it',
    () => {
      only(code(folders, 'callers', 'base', '--in', 'SRC/Deep'), ['src/deep/b.js:2']);
    },
  );

  it('--in: a folder that is not there is an error, not an empty answer', () => {
    for (const [dir, why] of [
      ['nosuch', 'нет такой папки'],
      ['src/a.js', 'это не папка'],
      ['..', 'вне проекта'],
      [work, 'вне проекта'],
    ]) {
      for (const cmd of ['find', 'callers', 'calls', 'words']) {
        const a = code(folders, cmd, 'base', '--in', dir);
        expect(a.status, `${cmd} --in ${dir}: ${a.out}`).toBe(1);
        expect(a.err).toContain(why);
        expect(a.out).toBe('');
      }
    }
    const docs = code(folders, 'words', 'base', '--in', 'docs');
    expect(docs.status, docs.err).toBe(6);
    expect(docs.out).toContain('в папке docs нет файлов из карты кода');
  });

  it('--in: the error about a folder is one short line', () => {
    for (const dir of ['x'.repeat(20000), 'no\nsuch\nfolder']) {
      const a = code(folders, 'find', 'base', '--in', dir);
      expect(a.status, a.err.slice(0, 300)).toBe(1);
      expect(a.err).toContain('нет такой папки');
      expect(a.err.replace(/\n$/, '').split('\n')).toHaveLength(1);
      expect(a.err.length).toBeLessThanOrEqual(LINE_CHARS + 40);
    }
  });

  it('an unknown or incomplete key is an error, not a search word', () => {
    for (const args of [
      ['--nope'],
      ['-x'],
      ['--in=src'],
      ['--in'],
      ['--in', '--short'],
      ['--in', 'src', '--in', 'src2'],
    ]) {
      for (const cmd of ['find', 'words']) {
        const a = code(folders, cmd, 'base', ...args);
        expect(a.status, `${cmd} ${args.join(' ')}: ${a.out}`).toBe(1);
        expect(a.err).toMatch(/--/);
        expect(a.out).toBe('');
      }
    }
  });

  it('after -- everything is a query word, and --help shows the help in any place', () => {
    const a = code(folders, 'find', '--', '--no-daemon');
    only(a, ['src/a.js:8']);
    const h = code(folders, 'find', 'base', '--help');
    expect(h.status, h.err).toBe(0);
    for (const key of ['--in', '--short', '--count']) expect(h.out).toContain(key);
  });

  it('--short: a file and a line, the counts stay', () => {
    for (const [args, row, total] of [
      [['find', 'same'], /^src\/f\d{3}\.js:2$/, 60],
      [['find', 'mark'], /^src\/f\d{3}\.js:8$/, 60],
      [['words', 'same'], /^src\/f\d{3}\.js:\d+$/, 120],
      [['callers', 'same'], /^ {2}src\/f\d{3}\.js:\d+$/, 60 * 20],
      [['calls', 'same'], /^ {2}src\/f(\d{3})\.js:\d → src\/f\1\.js:1$/, 60 * 3],
    ] as [string[], RegExp, number][]) {
      counted(code(many, ...args, '--short'), row, total);
    }
    const a = code(many, 'callers', 'same', '--short');
    for (let i = 0; i < 60; i++) expect(a.out).toContain(`== ${file(i)}:2 — всего 20\n`);
    expect(code(folders, 'calls', 'inA', '--short', '--in', 'src').out).toContain(
      'src/a.js:5 → core/base.js:1 возможно\n',
    );
  });

  it('--count: only the count, the same as without the limit', () => {
    for (const [args, total] of [
      [['find', 'same'], 60],
      [['callers', 'same'], 60 * 20],
      [['calls', 'same'], 60 * 3],
      [['words', 'same'], 120],
    ] as [string[], number][]) {
      const a = code(many, ...args, '--count');
      expect(a.status, a.err).toBe(0);
      expect(a.lines).toEqual([`показано 0 из ${total} (только счёт)`]);
      expect(shown(code(many, ...args).out)[1]).toBe(total);
    }
    const count = (...args: string[]) => shown(code(folders, ...args, '--count').out)[1];
    expect(count('callers', 'base')).toBe(3);
    expect(count('callers', 'base', '--in', 'src')).toBe(2);
    expect(shown(code(shared, 'callers', 'shared', '--count').out)[1]).toBe(31);
    const text = code(many, 'find', 'mark', '--count');
    expect(shown(text.out)[1]).toBe(60);
    expect(text.lines).toHaveLength(2);
    expect(text.out).toContain('в карте нет');
    const lonely = code(many, 'callers', 'lonely', '--count');
    expect(lonely.status, lonely.err).toBe(0);
    expect(shown(lonely.out)).toEqual([0, 0]);
    expect(lonely.out).toContain('никто не вызывает');
    const absent = code(many, 'find', 'absent', '--count');
    expect(absent.status, absent.err).toBe(6);
    expect(shown(absent.out)).toEqual([0, 0]);
  });

  it('--short joins rows of one place, and --count counts them the way they are shown', () => {
    only(code(close, 'calls', 'both', '--short'), ['src/a.js:2']);
    expect(shown(code(close, 'calls', 'both').out)).toEqual([2, 2]);
    expect(shown(code(close, 'calls', 'both', '--count').out)[1]).toBe(2);
    expect(shown(code(close, 'calls', 'both', '--count', '--short').out)[1]).toBe(1);
  });
});

describe('the built command prints what the module answers, once for each kind of answer', { timeout: 120000 }, () => {
  const SITE = {
    'src/a.js': `function open() {}\nfunction go() {\n  open();\n  const lone = '${'\u{1F600}'.repeat(200)}';\n}\n`,
    'src/b.js': "const { open } = require('./a');\nopen();\n",
    'src/look.css': '.open { top: 0 }\n.кнопка { top: 0 }\n',
    'src/look.html': '<b class="кнопка">\n',
    'spikes/p.js': 'function probe() {}\n',
  };
  const roots: Record<string, string> = {};
  beforeAll(async () => {
    roots.site = await mapped('kinds', SITE);
    roots.bare = fs.mkdtempSync(path.join(work, 'kinds-bare-'));
    // What a version before this one wrote: the command does not read it.
    roots.old = await mapped('kinds-old', SITE);
    const map = path.join(roots.old, '.kermach', 'codemap', 'map.jsonl');
    const [head, ...rows] = fs.readFileSync(map, 'utf8').split('\n');
    fs.writeFileSync(map, [JSON.stringify({ ...JSON.parse(head!), extract: 7 }), ...rows].join('\n'));
  }, 120000);

  /** An answer without the time it took. */
  const untimed = (a: Said) => ({ ...a, out: a.out.replace(/, \d+ мс\n$/, '\n') });

  it.each<[kind: string, status: number, args: string[], root?: string, vars?: Record<string, string>]>([
    ['rules of CSS and places in HTML', 0, ['find', '.кнопка']],
    ['lines of the code, cut inside an emoji', 0, ['find', 'lone']],
    ['callers, short', 0, ['callers', 'open', '--short']],
    ['calls', 0, ['calls', 'go']],
    ['the count alone', 0, ['callers', 'open', '--count']],
    ['nothing in the folder', 6, ['find', 'open', '--in', 'spikes']],
    ['words', 0, ['words', 'open']],
    ['meaning', 0, ['meaning', 'open']],
    ['the most used places', 0, ['top']],
    ['the folders left out', 0, ['skip']],
    ['the help', 0, ['--help']],
    ['a wrong key', 1, ['find', 'open', '--nope']],
    ['a map of an older version', 3, ['find', 'open'], 'old'],
    ['no map at all', 3, ['find', 'open'], 'bare'],
    ['a card agent may not change the list', 5, ['skip', 'spikes'], 'site', { KERMACH_CARD: 't5' }],
  ])('%s', (_kind, status, args, root = 'site', vars = {}) => {
    const printed = started(roots[root]!, args, vars);
    expect(printed.status, printed.err).toBe(status);
    expect(printed.out + printed.err).not.toBe('');
    expect(untimed(printed)).toEqual(untimed(asked(roots[root]!, args, vars)));
  });

  it('a change of the list: the same words, and the same list on the disk', async () => {
    const [one, two] = [await mapped('kinds-one', SITE), await mapped('kinds-two', SITE)];
    const list = (root: string) => fs.readFileSync(path.join(root, '.kermach', 'codemap.json'), 'utf8');
    const printed = started(one, ['skip', 'spikes']);
    expect(printed.status, printed.err).toBe(0);
    expect(printed).toEqual(asked(two, ['skip', 'spikes']));
    expect(JSON.parse(list(one))).toEqual({ skip: ['spikes'], keep: [] });
    expect(list(one)).toBe(list(two));
    expect(started(one, ['keep', 'spikes'])).toEqual(asked(two, ['keep', 'spikes']));
    expect(JSON.parse(list(one))).toEqual({ skip: [], keep: ['spikes'] });
    expect(list(one)).toBe(list(two));
  });
});
