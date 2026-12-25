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

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-code-'));
afterAll(() => fs.rmSync(work, { recursive: true, force: true }));

const file = (i: number) => `src/f${String(i).padStart(3, '0')}.js`;

/**
 * `count` files, each with its own `same` (3 calls of `helper`), 20 calls of that `same` and one line with `mark`,
 * a name that no declaration has.
 */
async function project(name: string, count: number): Promise<string> {
  const root = path.join(work, name);
  fs.mkdirSync(path.join(root, 'src'), { recursive: true });
  fs.mkdirSync(path.join(root, '.kermach', 'codemap'), { recursive: true });
  for (let i = 0; i < count; i++) {
    const text = [
      'function helper(x) { return x; }',
      'function same(x) {',
      ...Array.from({ length: 3 }, (_, k) => `  helper(x + ${k});`),
      '}',
      'function caller() {',
      '  const o = { mark: 1 };',
      ...Array.from({ length: 20 }, (_, k) => `  same(${k});`),
      '  return o;',
      '}',
      'function lonely() {}',
      '',
    ].join('\n');
    fs.writeFileSync(path.join(root, file(i)), text);
  }
  const cm = require('../../plugins/roadmap/codemap/index.js');
  cm.writeMap(path.join(root, '.kermach', 'codemap', 'map.jsonl'), await cm.build(root));
  return root;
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
}

/** The counter says what is really printed: N rows of the answer, M found without a limit. */
function counted(a: ReturnType<typeof code>, row: RegExp, total: number) {
  expect(a.status, a.err).toBe(0);
  within(a);
  const [n, m] = shown(a.out);
  expect(m).toBe(total);
  expect(n).toBe(a.lines.filter((l) => row.test(l)).length);
  expect(n).toBeGreaterThan(0);
  expect(n).toBeLessThanOrEqual(total);
}

let many = ''; // 60 declarations of `same`
let huge = ''; // 150: more places than the limit has lines
let tiny = ''; // one: everything fits
beforeAll(async () => {
  many = await project('many', 60);
  huge = await project('huge', 150);
  tiny = await project('tiny', 1);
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
    const heads = a.lines.filter((l) => /^== .* — всего 20$/.test(l)).length;
    const rest = /ещё мест с этим именем: (\d+), в них всего (\d+)/.exec(a.out);
    expect(rest).not.toBeNull();
    expect(heads + Number(rest![1])).toBe(150);
    expect(Number(rest![2])).toBe(Number(rest![1]) * 20);
    const [n, m] = shown(a.out);
    expect(m).toBe(150 * 20);
    expect(n).toBe(a.lines.filter((l) => /^ {2}src\//.test(l)).length);
  });

  it('a small answer is whole', () => {
    const a = code(tiny, 'callers', 'helper');
    counted(a, /^src\/f000\.js:\d+ function same$/, 3);
    expect(shown(a.out)).toEqual([3, 3]);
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
