// `kermach code` answers within one limit, in lines and in characters, and says how much of the found it has shown
// ("показано N из M"). Many declarations of one name share the limit: each one still keeps its count.
// A small project is written to a temporary folder, its map is built by the real builder and the built CLI reads it.
// The build is made before the tests (`pnpm run build`), as for cli.test.mts: this file does not build.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';

const require = createRequire(import.meta.url);
const guard = require('../guard.cjs');
const ROOT = path.join(import.meta.dirname, '..', '..');
const CLI = path.join(ROOT, 'dist', 'bin', 'kermach.cjs');
const MAX_LINES = 100;
const MAX_CHARS = 8000;
const MAX_ROWS = 15;
const LINE_CHARS = 300;

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-code-'));
afterAll(() => fs.rmSync(work, { recursive: true, force: true }));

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

/** `kermach code …` in the project folder. */
function code(root: string, ...args: string[]) {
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
    }),
    encoding: 'utf8',
    windowsHide: true,
    timeout: 30000,
  });
  return { status: r.status, out: r.stdout, err: r.stderr, lines: r.stdout.replace(/\n$/, '').split('\n') };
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
