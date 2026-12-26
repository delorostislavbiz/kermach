// `kermach code top` names the files and functions the rest of the code refers to most: by how many other files do it.
// The sample has a known center and decoys around it, each of which wins under one wrong rule: links found by name only,
// calls counted instead of files, calls from the own file, third-party code, folders left out of the map.
// The CLI is the built one (`pnpm run build` before the tests), the map is built by the real builder.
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
const cm = require('../../plugins/roadmap/codemap/index.js');
const links = require('../../plugins/roadmap/codemap/links.js');

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-top-'));
afterAll(() => fs.rmSync(work, { recursive: true, force: true }));

type Files = Record<string, string>;
const mapFile = (root: string) => path.join(root, '.kermach', 'codemap', 'map.jsonl');
const setList = (root: string, skip: string[]) =>
  fs.writeFileSync(path.join(root, '.kermach', 'codemap.json'), JSON.stringify({ skip }));

/** A project folder with these files, this list of folders left out, and a map. */
async function mapped(name: string, files: Files, skip?: string[]): Promise<string> {
  const root = path.join(work, name);
  fs.mkdirSync(path.dirname(mapFile(root)), { recursive: true });
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), text);
  }
  if (skip) setList(root, skip);
  cm.writeMap(mapFile(root), await cm.build(root));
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

/** The two lists of an answer, and its "показано N из M", which has to be what is printed. The whole answer is within the limit. */
function top(root: string, ...args: string[]) {
  const a = code(root, 'top', ...args);
  expect(a.status, a.err + a.out).toBe(0);
  expect(a.out.length, 'characters').toBeLessThanOrEqual(8000);
  expect(a.lines.length, 'lines').toBeLessThanOrEqual(100);
  expect(Math.max(...a.lines.map((l) => l.length)), 'the longest line').toBeLessThanOrEqual(300);
  const lists: Record<string, { total: number; rows: string[] }> = {};
  let at = '';
  for (const l of a.lines) {
    const head = /^== (\S+).* — всего (\d+)$/.exec(l);
    if (head) lists[(at = head[1])] = { total: Number(head[2]), rows: [] };
    else if (/^ {2}\S/.test(l)) lists[at].rows.push(l.trim());
  }
  const files = lists['файлы'] ?? { total: 0, rows: [] };
  const functions = lists['функции,'] ?? { total: 0, rows: [] };
  const shown = /^показано (\d+) из (\d+)/m.exec(a.out);
  expect(shown, a.out).not.toBeNull();
  expect(Number(shown![1])).toBe(files.rows.length + functions.rows.length);
  expect(Number(shown![2])).toBe(files.total + functions.total);
  return { ...a, files, functions, total: Number(shown![2]) };
}

const times = (n: number, f: (i: number) => string) => Array.from({ length: n }, (_, i) => f(i)).join('');
const USERS = 12;
const user = (i: number) => `src/users/u${String(i).padStart(2, '0')}.js`;

/**
 * A project with the center `center` in src/core.js: each of 12 files calls it twice. Around it:
 * `busy`, called 300 times, all from one file; `own`, called 300 times in its own file; `half`, called from 6 files;
 * `filter`, the only method with that name and only in a stub of a test, while every file calls it 20 times on a list;
 * `run`, a method of 30 classes, called in every file 20 times on something unknown; `readFile`, a namesake of the function of node;
 * `lib` in a folder of third-party code and `pack`, a ready build, both called in every file 20 times;
 * LIMIT, a constant read in every file.
 */
function sample(): Files {
  const files: Files = {
    'src/core.js': `const { half } = require('./half');\nfunction center(x) {\n  return half(x);\n}\nmodule.exports = { center };\n`,
    'src/half.js': 'function half(x) { return x; }\nmodule.exports = { half };\n',
    'src/busy.js': 'function busy(x) { return x; }\nmodule.exports = { busy };\n',
    'src/one.js': `const { busy } = require('./busy');\nfunction one() {\n${times(300, (i) => `  busy(${i});\n`)}}\n`,
    'src/own.js': `function own(x) { return x; }\nfunction all() {\n${times(300, (i) => `  own(${i});\n`)}}\nmodule.exports = { own };\n`,
    'src/limits.js': 'const LIMIT = 5;\nmodule.exports = { LIMIT };\n',
    'src/disk.js': 'function readFile(x) { return x; }\n',
    'test/stub.js': 'const list = {\n  filter() { return []; },\n};\nmodule.exports = list;\n',
    'vendor/lib.js': 'function lib(x) { return x; }\nmodule.exports = { lib };\n',
    'src/pack.umd.js': 'function pack(x) { return x; }\nmodule.exports = { pack };\n',
  };
  for (let i = 0; i < 30; i++) files[`src/kinds/k${i}.js`] = `class K${i} {\n  run() { return ${i}; }\n}\n`;
  for (let i = 0; i < USERS; i++) {
    files[user(i)] = [
      "const fs = require('fs');",
      "const { center } = require('../core');",
      "const { lib } = require('../../vendor/lib');",
      "const { pack } = require('../pack.umd.js');",
      "const { LIMIT } = require('../limits');",
      ...(i < 5 ? ["const { half } = require('../half');"] : []),
      'function work(list, x) {',
      '  center(LIMIT);',
      '  center(x);',
      ...(i < 5 ? ['  half(x);'] : []),
      ...Array.from({ length: 20 }, () => '  list.filter(x);\n  x.run();\n  fs.readFile(x);\n  lib(x);\n  pack(x);'),
      '}',
      '',
    ].join('\n');
  }
  return files;
}

describe('kermach code top', { timeout: 120000 }, () => {
  let root = '';
  beforeAll(async () => {
    root = await mapped('center', sample());
  }, 120000);

  it('the center is the first file and the first function, with its counts', () => {
    const a = top(root);
    expect(a.files.rows[0]).toBe('src/core.js — из файлов 12, мест 24');
    expect(a.functions.rows[0]).toBe('src/core.js:2-4 function center — из файлов 12, мест 24');
    expect(a.functions.rows[1]).toBe('src/half.js:1 function half — из файлов 6, мест 6');
    expect(a.functions.rows[2]).toBe('src/busy.js:1 function busy — из файлов 1, мест 300');
    expect(a.out).not.toContain('изменены после сборки карты');
  });

  it('a file changed after the map was built is named', async () => {
    const own = await mapped('changed', sample());
    fs.appendFileSync(path.join(own, 'src/core.js'), '\n');
    expect(top(own).lines).toContain('изменены после сборки карты (строки могли сдвинуться): src/core.js');
  });

  it('a constant counts for its file and is not among the functions', () => {
    const a = top(root);
    expect(a.files.rows[1]).toBe('src/limits.js — из файлов 12, мест 12');
    expect(a.functions.rows.join('\n')).not.toContain('LIMIT');
  });

  it('calls inside the own file do not count', () => {
    expect(top(root).out).not.toContain('own.js');
  });

  it('a link found by name only is below all exact ones and has a mark', () => {
    const { functions } = top(root);
    expect(functions.rows[functions.rows.length - 1]).toBe(
      'test/stub.js:2 method list.filter — из файлов 12, мест 240 возможно',
    );
    expect(functions.rows.filter((r) => /возможно/.test(r))).toHaveLength(1);
    const { files } = top(root);
    expect(files.rows[files.rows.length - 1]).toBe('test/stub.js — из файлов 12, мест 240 возможно');
  });

  it('a call that may be of many declarations raises none of them, and the answer says so', () => {
    const a = top(root);
    expect(a.functions.rows.join('\n')).not.toMatch(/K\d+\.run/);
    expect(a.out).toMatch(/подходит.* сразу к нескольким объявлениям.*: 240/);
  });

  it('third-party code is not in the lists', () => {
    const a = top(root);
    for (const l of [...a.files.rows, ...a.functions.rows]) expect(l).not.toMatch(/vendor|pack|readFile|disk/);
    expect(a.out).toContain('vendor (файлов 1)');
  });

  it('a folder of the list is not in the lists, whether the map was built before the list or after it', async () => {
    const files = sample();
    files['probes/hub.js'] = 'function hub(x) { return x; }\nmodule.exports = { hub };\n';
    for (let i = 0; i < 40; i++)
      files[`probes/p${i}.js`] =
        "const { hub } = require('./hub');\nconst { busy } = require('../src/busy');\nhub(1);\nbusy(1);\n";
    const before = await mapped('list-before', files, ['probes']);
    const after = await mapped('list-after', files);
    expect(top(after).functions.rows[0]).toContain('function busy — из файлов 41');
    setList(after, ['probes']);
    for (const r of [before, after]) {
      const a = top(r);
      expect(a.functions.rows[0]).toContain('src/core.js:2-4 function center — из файлов 12');
      expect(a.functions.rows).toContain('src/busy.js:1 function busy — из файлов 1, мест 300');
      for (const l of [...a.files.rows, ...a.functions.rows]) expect(l).not.toContain('probes/');
      expect(a.out).toContain('probes (файлов 41)');
    }
  });

  it('--in: declarations of the folder, called from anywhere', () => {
    const a = top(root, '--in', 'src/kinds/..');
    expect(a.functions.rows[0]).toContain('function center — из файлов 12, мест 24');
    const b = top(root, '--in', 'test');
    expect(b.files.rows).toEqual(['test/stub.js — из файлов 12, мест 240 возможно']);
    expect(b.functions.rows).toHaveLength(1);
    const c = code(root, 'top', '--in', 'src/users');
    expect(c.status, c.err).toBe(6);
    expect(c.out).toContain('к папке src/users другие файлы не обращаются');
    expect(c.out).toMatch(/^показано 0 из 0$/m);
    const d = code(root, 'top', '--in', 'vendor');
    expect(d.status, d.err).toBe(6);
    expect(d.out).toContain('это чужие библиотеки');
  });

  it('--short and --count', () => {
    const a = top(root, '--short');
    expect(a.files.rows[0]).toBe('src/core.js');
    expect(a.functions.rows[0]).toBe('src/core.js:2');
    expect(a.functions.rows[a.functions.rows.length - 1]).toBe('test/stub.js:2 возможно');
    expect(a.out).not.toContain('«мест»');
    const n = code(root, 'top', '--count');
    expect(n.status, n.err).toBe(0);
    expect(n.lines[0]).toBe(`показано 0 из ${top(root).total} (только счёт)`);
  });

  it('a word or an unknown key is an error, and the help names the command', () => {
    for (const [args, why] of [
      [['src'], '--in'],
      [['--nope'], 'нет такого ключа'],
    ] as [string[], string][]) {
      const a = code(root, 'top', ...args);
      expect(a.status, a.out).toBe(1);
      expect(a.err).toContain(why);
      expect(a.out).toBe('');
    }
    expect(code(root, '--help').out).toContain('kermach code top');
  });

  it('the counts are those of callers: the exact rows from other files', async () => {
    const ix = links.index(cm.readMap(mapFile(root)));
    for (const x of ix.top().symbols.filter((y: any) => !y.maybe)) {
      const rows = ix.callers(x.s).filter((c: any) => !c.maybe && c.file !== x.s.file);
      expect([x.files, x.places], x.s.q).toEqual([
        new Set(rows.map((c: any) => c.file)).size,
        new Set(rows.map((c: any) => `${c.file}:${c.line}`)).size,
      ]);
    }
  });

  it('a big project: the limit holds, and a long path does not eat the counts', async () => {
    const files: Files = {};
    const dir = `src/${'a-folder-with-a-long-name/'.repeat(9)}`;
    for (let i = 0; i < 60; i++) {
      files[`${dir}m${i}.js`] = `function f${i}${'x'.repeat(60)}() {}\nmodule.exports = { f${i}${'x'.repeat(60)} };\n`;
      files[`src/a${i}.js`] = times(i + 1, (k) => `require('./${dir.slice(4)}m${k}').f${k}${'x'.repeat(60)}();\n`);
      files[`src/b${i}.js`] = times(
        i + 1,
        (k) => `const m${k} = require('./${dir.slice(4)}m${k}');\nm${k}.f${k}${'x'.repeat(60)}();\n`,
      );
    }
    const a = top(await mapped('big', files));
    expect(a.files.total).toBe(60);
    expect(a.functions.total).toBe(60);
    expect(a.files.rows.length + a.functions.rows.length).toBe(15);
    expect(a.out).not.toContain('возможно');
    for (const r of [...a.files.rows, ...a.functions.rows]) expect(r).toMatch(/ — из файлов \d+, мест \d+$/);
    expect(a.out).toMatch(/^показано 15 из 120, сначала те, к которым обращаются чаще/m);
  });

  it('a file that is only imported counts, and one place is one line', async () => {
    const a = top(
      await mapped('imports', {
        'src/types.ts': 'export interface Card { id: string }\n',
        'src/pair.ts': 'export function pair(x) { return x; }\n',
        'src/a.ts': "import type { Card } from './types';\nexport let a: Card;\n",
        'src/b.ts': "import type { Card } from './types';\nexport let b: Card;\n",
        'src/c.ts': "import { pair } from './pair';\npair(1); pair([pair, pair(2)]);\npair(3);\n",
      }),
    );
    expect(a.files.rows).toEqual(['src/types.ts — из файлов 2, мест 2', 'src/pair.ts — из файлов 1, мест 2']);
    expect(a.functions.rows).toEqual(['src/pair.ts:1 function pair — из файлов 1, мест 2']);
  });

  it('pages with common functions: every link is by name, and the list is still there', async () => {
    const a = top(
      await mapped('pages', {
        'js/tools.js': 'function show(x) { return x; }\nfunction rare(x) { return x; }\n',
        'js/a.js': 'show(1);\nrare(1);\n',
        'js/b.js': 'show(1);\n',
      }),
    );
    expect(a.functions.rows).toEqual([
      'js/tools.js:1 function show — из файлов 2, мест 2 возможно',
      'js/tools.js:2 function rare — из файлов 1, мест 1 возможно',
    ]);
  });

  it('variants of one function: both are there with a mark, the file is exact', async () => {
    const a = top(
      await mapped('variants', {
        'app/tools.py': 'try:\n    def load(x): return x\nexcept Exception:\n    def load(x): return 1\n',
        'app/a.py': 'from .tools import load\nload(1)\nload(2)\n',
        'app/b.py': 'from .tools import load\nload(1)\n',
      }),
    );
    expect(a.files.rows).toEqual(['app/tools.py — из файлов 2, мест 3']);
    expect(a.functions.rows).toEqual([
      'app/tools.py:2 function load — из файлов 2, мест 3 возможно',
      'app/tools.py:4 function load — из файлов 2, мест 3 возможно',
    ]);
  });

  it('Rust, PHP and Python', async () => {
    const rust = top(
      await mapped('rust', {
        'Cargo.toml': '',
        'src/lib.rs':
          'mod core;\nmod a;\nmod b;\n#[macro_export]\nmacro_rules! note { ($x:expr) => { $x }; }\npub fn rare() {}\n',
        'src/core.rs':
          'pub struct Board;\nimpl Board {\n    pub fn new() -> Self { Board }\n    pub fn odd(&self) {}\n}\n',
        'src/a.rs':
          'use crate::core::Board;\npub fn a() { let b = Board::new(); b.odd(); note!(1); crate::rare(); }\npub fn c() { Board::new(); }\n',
        'src/b.rs': 'use crate::core::Board;\npub fn b() { Board::new(); note!(2); }\n',
      }),
    );
    expect(rust.files.rows[0]).toBe('src/core.rs — из файлов 2, мест 3');
    expect(rust.functions.rows.slice(0, 3)).toEqual([
      'src/core.rs:3 method Board.new — из файлов 2, мест 3',
      'src/lib.rs:5 macro note — из файлов 2, мест 2',
      'src/lib.rs:6 function rare — из файлов 1, мест 1',
    ]);
    expect(rust.functions.rows[3]).toBe('src/core.rs:4 method Board.odd — из файлов 1, мест 1 возможно');

    const php = top(
      await mapped('php', {
        'inc/db.php': '<?php\nclass Db {\n  public static function open() {}\n  public function odd() {}\n}\n',
        'inc/tools.php': '<?php\nfunction site_name() {}\n',
        'a.php': '<?php\n$d = Db::open();\n$d->odd();\nsite_name();\n',
        'b.php': '<?php\nDb::open();\n',
      }),
    );
    expect(php.functions.rows).toEqual([
      'inc/db.php:3 method Db.open — из файлов 2, мест 2',
      'inc/tools.php:2 function site_name — из файлов 1, мест 1',
      'inc/db.php:4 method Db.odd — из файлов 1, мест 1 возможно',
    ]);

    const python = top(
      await mapped('python', {
        'app/core.py': 'LIMIT = 5\ndef center(x):\n    return x\n',
        'app/a.py': 'from .core import center, LIMIT\ncenter(LIMIT)\n',
        'app/b.py': 'from app.core import center\ncenter(1)\n',
      }),
    );
    expect(python.files.rows[0]).toBe('app/core.py — из файлов 2, мест 2');
    expect(python.functions.rows[0]).toBe('app/core.py:2-3 function center — из файлов 2, мест 2');
  });

  it('every call fits several declarations: the answer does not say that nobody calls', async () => {
    const js = 'function show(x) { return x; }\n';
    const php = '<?php\nfunction show($x) {}\n';
    for (const files of [
      { 'one/a.js': js, 'two/a.js': js, 'none/b.js': 'function hide() {}\n', 'c.js': 'show(1);\nshow(2);\n' },
      {
        'one/a.php': php,
        'two/a.php': php,
        'none/b.php': '<?php\nfunction hide() {}\n',
        'c.php': '<?php\nshow(1);\nshow(2);\n',
      },
    ] as Files[]) {
      const own = await mapped(`twins-${Object.keys(files)[0].split('.')[1]}`, files);
      // Calls are counted for the folder asked about: nothing in `none` can be what they mean.
      expect(code(own, 'top', '--in', 'none').out).toContain('к папке none другие файлы не обращаются');
      for (const args of [[], ['--count'], ['--in', 'one']]) {
        const a = code(own, 'top', ...args);
        expect(a.status, a.err).toBe(6);
        expect(a.out).not.toContain('не обращаются');
        expect(a.lines[0]).toMatch(/подходит по имени сразу к нескольким объявлениям: 2/);
        expect(a.out).toMatch(/^показано 0 из 0/m);
      }
    }
  });

  it('files that do not refer to each other: nothing is found', async () => {
    const root = await mapped('apart', {
      'a.js': 'function a() {}\na();\n',
      'b.js': 'function b() {}\nb();\n',
    });
    for (const args of [[], ['--count'], ['--short']]) {
      const a = code(root, 'top', ...args);
      expect(a.status, a.err).toBe(6);
      expect(a.out).toContain('файлы не обращаются друг к другу');
      expect(a.out).toMatch(/^показано 0 из 0/m);
    }
  });
});
