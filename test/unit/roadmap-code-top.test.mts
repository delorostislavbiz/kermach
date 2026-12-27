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
    // The files a….js call by require('…').f(): whose f it is, the map does not tell, so they are by name, beside the exact b….js.
    for (const r of [...a.files.rows, ...a.functions.rows])
      expect(r).toMatch(/ — из файлов (\d+), мест \1, ещё из файлов \1 возможно$/);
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
    // PHP has no imports in the map, so whose function it is is known by its name only.
    expect(php.functions.rows).toEqual([
      'inc/db.php:3 method Db.open — из файлов 2, мест 2 возможно',
      'inc/tools.php:2 function site_name — из файлов 1, мест 1 возможно',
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

  /** 12 files that use the center, and other files: with three exact helpers there, a center that lost its exact links is not among the first three. */
  const around = (ext: string, text: string, others: Files): Files => ({
    ...others,
    ...Object.fromEntries(Array.from({ length: USERS }, (_, i) => [`app/u${i}.${ext}`, text])),
  });
  const pyHelpers: Files = {
    'app/h0.py': 'def h0(): pass\n',
    'app/h1.py': 'def h1(): pass\n',
    'app/h2.py': 'def h2(): pass\n',
    'app/main.py': 'from .h0 import h0\nfrom .h1 import h1\nfrom .h2 import h2\nh0()\nh1()\nh2()\n',
  };
  const tsHelpers: Files = {
    'app/h0.ts': 'export function h0() {}\n',
    'app/h1.ts': 'export function h1() {}\n',
    'app/h2.ts': 'export function h2() {}\n',
    'app/main.ts':
      "import { h0 } from './h0';\nimport { h1 } from './h1';\nimport { h2 } from './h2';\nh0();\nh1();\nh2();\n",
  };

  it('Python: a module taken from its package is the file itself, and not the __init__.py', async () => {
    const core = { 'app/core.py': 'def get(x):\n    return x\n', 'app/other.py': 'def get(x):\n    return x\n' };
    const init = { 'app/__init__.py': '' };
    for (const [name, text, more] of [
      ['py-dot', 'from . import core\ncore.get(1)\n', init],
      ['py-name', 'from app import core\ncore.get(1)\n', init],
      ['py-as', 'from app import core as c\nc.get(1)\n', init],
      ['py-no-init', 'from app import core\ncore.get(1)\n', {}],
      ['py-circle', 'from . import core\ncore.get(1)\n', { 'app/__init__.py': 'from . import core\n' }],
      // The package hands on a name of its module.
      ['py-again', 'from app import get\nget(1)\n', { 'app/__init__.py': 'from .core import get\n' }],
    ] as [string, string, Files][]) {
      const a = top(await mapped(name, around('py', text, { ...pyHelpers, ...core, ...more })));
      expect(a.files.rows[0], name).toMatch(/^app\/core\.py — из файлов 1[23], мест 1[23]$/);
      expect(a.functions.rows[0], name).toBe('app/core.py:1-2 function get — из файлов 12, мест 12');
      expect(a.files.rows.join('\n'), name).not.toMatch(/__init__|other/);
    }
    // A name declared in the package itself is not the module beside it.
    const def = 'def core(x):\n    return x\n';
    const own = top(
      await mapped(
        'py-own',
        around('py', 'from app import core\ncore(1)\n', { 'app/__init__.py': def, 'app/core.py': def }),
      ),
    );
    expect(own.functions.rows).toEqual(['app/__init__.py:1-2 function core — из файлов 12, мест 12']);
    expect(own.files.rows).toEqual(['app/__init__.py — из файлов 12, мест 12']);
  });

  it('Python: a function named as a module of its package is still called', async () => {
    const def = 'def center(x):\n    return x\n';
    const text = 'from app import center\ncenter(1)\n';
    // A `*` is not in the map, so a name that came with it is known by name only.
    for (const [name, at, files] of [
      ['star', 'app/center.py', { 'app/__init__.py': 'from .center import *\n', 'app/center.py': def }],
      [
        'star-beside',
        'app/impl.py',
        { 'app/__init__.py': 'from .impl import *\n', 'app/impl.py': def, 'app/center.py': 'LIMIT = 1\n' },
      ],
      [
        'star-twice',
        'app/center.py',
        { 'app/__init__.py': 'from . import center\nfrom .center import *\n', 'app/center.py': def },
      ],
    ] as [string, string, Files][]) {
      const root = await mapped(`py-${name}`, {
        ...pyHelpers,
        ...files,
        ...Object.fromEntries(Array.from({ length: USERS }, (_, i) => [`cli/u${i}.py`, text])),
      });
      const calls = code(root, 'callers', 'center');
      expect(calls.status, name + calls.err).toBe(0);
      expect(calls.lines[0], name).toBe('cli/u0.py:2 (вне функций) возможно');
      expect(calls.out, name).toMatch(/^показано 12 из 12$/m);
      const a = top(root);
      expect(a.functions.rows, name).toContain(`${at}:1-2 function center — из файлов 12, мест 12 возможно`);
      expect(a.out, name).toContain(`чем первая функция в списке: ${at}:1 center (12)`);
    }
    // The module is imported as a whole, and the function comes over it.
    const own = await mapped('py-over', {
      'center.py': def,
      'a.py': 'import center\nfrom center import *\ncenter(1)\n',
      'b.py': 'from center import center\ncenter(1)\n',
    });
    expect(code(own, 'callers', 'center').lines.slice(0, 2)).toEqual(['a.py:3 (вне функций)', 'b.py:2 (вне функций)']);
    expect(top(own).functions.rows).toEqual(['center.py:1-2 function center — из файлов 2, мест 2']);
  });

  it('two modules that hand a name to each other: the answer comes', async () => {
    const a = top(
      await mapped('hands', {
        'app/a.py': 'from .b import x\n',
        'app/b.py': 'from .a import x\n',
        'app/c.py': 'from .a import x\nx()\n',
      }),
    );
    expect(a.functions.rows).toEqual([]);
    expect(a.files.rows).not.toEqual([]);
  });

  it('TypeScript: an import by the name of the built file leads to the source', async () => {
    const fn = 'export function get(x: number) { return x; }\n';
    for (const [ext, spec, user] of [
      ['ts', './core.js', 'ts'],
      ['tsx', './core.js', 'tsx'],
      ['tsx', './core.jsx', 'tsx'],
      ['mts', './core.mjs', 'mts'],
      ['cts', './core.cjs', 'cts'],
      ['mts', './core', 'ts'],
    ]) {
      const text = `import { get } from '${spec}';\nget(1);\n`;
      const files = around(user, text, { ...tsHelpers, [`app/core.${ext}`]: fn, 'app/other.ts': fn });
      const a = top(await mapped(`ts-${ext}-${spec.slice(2)}`, files));
      expect(a.files.rows[0], `${ext} ${spec}`).toBe(`app/core.${ext} — из файлов 12, мест 12`);
      expect(a.functions.rows[0]).toBe(`app/core.${ext}:1 function get — из файлов 12, мест 12`);
      expect(a.out).not.toContain('app/other.ts');
    }
    // Both files are there: TypeScript takes the source, a script takes the file it names.
    const both = { 'app/core.ts': fn, 'app/core.js': 'export function get(x) { return x; }\n' };
    const text = "import { get } from './core.js';\nget(1);\n";
    for (const ext of ['ts', 'js'])
      expect(top(await mapped(`both-${ext}`, around(ext, text, both))).files.rows).toEqual([
        `app/core.${ext} — из файлов 12, мест 12`,
      ]);
  });

  it('PHP: stubs of foreign functions and classes in the tests do not push the center out', async () => {
    const names = ['add_action', 'esc_html', 'get_option', 'wp_die'];
    const stubs = `<?php\n${names.map((n) => `function ${n}() {}\n`).join('')}class WP_Query {\n  public static function log() {}\n}\n`;
    const text = `<?php\ncenter(1);\n${names.map((n) => `${n}(1);\n${n}(2);\n`).join('')}new WP_Query();\nnew WP_Query(2);\nWP_Query::log();\nWP_Query::log(2);\n`;
    const center = { 'app/core.php': '<?php\nfunction center($x) { return $x; }\n' };
    const a = top(await mapped('php-stubs', around('php', text, { ...center, 'tests/bootstrap.php': stubs })));
    // No import says whose function it is, so all of it is "maybe"; what only the tests declare goes last.
    expect(a.files.rows).toEqual([
      'app/core.php — из файлов 12, мест 12 возможно',
      'tests/bootstrap.php — из файлов 12, мест 144 возможно',
    ]);
    expect(a.functions.rows[0]).toBe('app/core.php:2 function center — из файлов 12, мест 12 возможно');
    expect(a.functions.rows).toHaveLength(7);
    for (const r of a.functions.rows) expect(r).toMatch(/ возможно$/);

    // A stub of the center itself in the tests: the program does not call it, so the call still fits one declaration.
    const more = { ...center, 'tests/bootstrap.php': `${stubs}function center($x) {}\n` };
    expect(top(await mapped('php-twin', around('php', text, more))).functions.rows[0]).toBe(
      'app/core.php:2 function center — из файлов 12, мест 12 возможно',
    );
  });

  it('PHP beside scripts with exact links: the center stands below them, and the answer names it above the list', async () => {
    const files = around('php', '<?php\ncenter(1);\nesc_html(1);\n', {
      'app/core.php': '<?php\nfunction center($x) { return $x; }\n',
      'tests/bootstrap.php': '<?php\nfunction esc_html($x) { return $x; }\n',
      ...tsHelpers,
    });
    const a = top(await mapped('php-mixed', files));
    expect(a.functions.rows[0]).toBe('app/h0.ts:1 function h0 — из файлов 1, мест 1');
    const above = a.lines.slice(
      0,
      a.lines.findIndex((l) => l.startsWith('== ')),
    );
    expect(above).toContain('по имени, зато из большего числа файлов, чем первый файл в списке: app/core.php (12)');
    expect(above).toContain(
      'по имени, зато из большего числа файлов, чем первая функция в списке: app/core.php:2 center (12)',
    );
    expect(top(root).out).not.toContain('зато из большего');
  });

  it('one exact link does not hide the links by name: the row and the line above the list have them', async () => {
    const shared: Files = {
      'js/tools.js': "function show(x) { return x; }\nif (typeof module !== 'undefined') module.exports = { show };\n",
      'test/tools.test.js': "const { show } = require('../js/tools');\nshow(1);\n",
      ...Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`js/p${i}.js`, 'show(1);\nshow(2);\n'])),
    };
    const pair: Files = {
      'src/pair.js': 'function pair(x) { return x; }\nmodule.exports = { pair };\n',
      'src/a.js': "const { pair } = require('./pair');\npair(1);\n",
      'src/b.js': "const { pair } = require('./pair');\npair(1);\n",
    };
    const root = await mapped('shared', { ...shared, ...pair });
    const a = top(root);
    // Exact links still decide the order, and the counts are not added up.
    expect(a.files.rows).toEqual([
      'src/pair.js — из файлов 2, мест 2',
      'js/tools.js — из файлов 1, мест 1, ещё из файлов 40 возможно',
    ]);
    expect(a.functions.rows).toEqual([
      'src/pair.js:1 function pair — из файлов 2, мест 2',
      'js/tools.js:1 function show — из файлов 1, мест 1, ещё из файлов 40 возможно',
    ]);
    const above = a.lines.slice(
      0,
      a.lines.findIndex((l) => l.startsWith('== ')),
    );
    expect(above).toContain('«возможно» — связь только по имени: на порядок списка она не влияет');
    expect(above).toContain(
      'по имени, зато из большего числа файлов, чем первый файл в списке: js/tools.js (1 и ещё 40)',
    );
    expect(above).toContain(
      'по имени, зато из большего числа файлов, чем первая функция в списке: js/tools.js:1 show (1 и ещё 40)',
    );
    expect(top(root, '--short').functions.rows).toEqual(['src/pair.js:1', 'js/tools.js:1']);
    // The first of the list is not named above it: its row says the same.
    const alone = top(await mapped('shared-alone', shared));
    expect(alone.functions.rows).toEqual([
      'js/tools.js:1 function show — из файлов 1, мест 1, ещё из файлов 40 возможно',
    ]);
    expect(alone.out).not.toContain('зато из большего');
  });

  it('a file with links of both kinds counts once, and a method of something unknown is only in the row', async () => {
    const a = top(
      await mapped('both-kinds', {
        'src/box.js': 'class Box {\n  static open() {}\n}\nmodule.exports = { Box };\n',
        'src/pair.js': 'function pair(x) { return x; }\nmodule.exports = { pair };\n',
        'src/a.js': "const { pair } = require('./pair');\npair(1);\n",
        'src/b.js': "const { pair } = require('./pair');\npair(1);\n",
        // The link by name comes before the exact one.
        'src/c.js': "function go(x) {\n  x.open();\n}\nconst { Box } = require('./box');\nBox.open();\n",
        ...Object.fromEntries(Array.from({ length: 5 }, (_, i) => [`src/d${i}.js`, 'x.open();\n'])),
      }),
    );
    expect(a.functions.rows).toEqual([
      'src/pair.js:1 function pair — из файлов 2, мест 2',
      'src/box.js:1-3 class Box — из файлов 1, мест 1',
      'src/box.js:2 method Box.open — из файлов 1, мест 1, ещё из файлов 5 возможно',
    ]);
    expect(a.files.rows[1]).toBe('src/box.js — из файлов 1, мест 1, ещё из файлов 5 возможно');
    expect(a.out).not.toContain('зато из большего');

    // A place without exact links: a function called by its name, and a call of x.show() that may be of it.
    const b = top(
      await mapped('by-name-both', {
        'js/tools.js': 'function show(x) { return x; }\n',
        ...Object.fromEntries(Array.from({ length: 2 }, (_, i) => [`js/p${i}.js`, 'show(1);\n'])),
        ...Object.fromEntries(Array.from({ length: 3 }, (_, i) => [`js/x${i}.js`, 'x.show(1);\n'])),
      }),
    );
    expect(b.functions.rows).toEqual([
      'js/tools.js:1 function show — из файлов 2, мест 2 возможно, ещё из файлов 3 возможно',
    ]);
  });

  it('the line above the list says by itself what it is about, with functions alone too', async () => {
    const card = "import type { Card } from './types';\nexport let c: Card;\n";
    const a = top(
      await mapped('functions-alone', {
        ...tsHelpers,
        'src/types.ts': 'export interface Card { id: string }\n',
        ...Object.fromEntries(Array.from({ length: USERS }, (_, i) => [`src/t${i}.ts`, card])),
        'p/tools.js': 'function show(x) { return x; }\n',
        ...Object.fromEntries(Array.from({ length: 5 }, (_, i) => [`p/u${i}.js`, 'show(1);\n'])),
      }),
    );
    expect(a.out).not.toContain('чем первый файл');
    expect(a.lines).toContain(
      'по имени, зато из большего числа файлов, чем первая функция в списке: p/tools.js:1 show (5)',
    );
  });

  it('Rust: a macro is the one of the project without a `use` and with a `use` of the project', async () => {
    const lib =
      'macro_rules! note { () => {} }\nmacro_rules! mark { () => {} }\npub(crate) use mark;\nmod a;\nmod b;\n';
    const a = top(
      await mapped('rust-macros', {
        'Cargo.toml': '',
        'src/lib.rs': lib,
        'src/a.rs': 'pub fn a() { note!(); }\n',
        'src/b.rs': 'use crate::mark;\npub fn b() { note!(); mark!(); }\n',
        'tests/stub.rs': 'macro_rules! info { () => {} }\n',
        'src/c.rs': 'pub fn c() { info!(); }\n',
      }),
    );
    expect(a.functions.rows).toEqual([
      'src/lib.rs:1 macro note — из файлов 2, мест 2',
      'src/lib.rs:2 macro mark — из файлов 1, мест 1',
      'tests/stub.rs:1 macro info — из файлов 1, мест 1 возможно',
    ]);
  });

  it('PHP: a function called by its name goes before a method of something unknown', async () => {
    const a = top(
      await mapped(
        'php-method',
        around('php', '<?php\ncenter(1);\n$x->get(1);\n$x->get(2);\n', {
          'app/core.php': '<?php\nfunction center($x) { return $x; }\n',
          'app/box.php': '<?php\nclass Box {\n  public function get() {}\n}\n',
        }),
      ),
    );
    expect(a.functions.rows).toEqual([
      'app/core.php:2 function center — из файлов 12, мест 12 возможно',
      'app/box.php:3 method Box.get — из файлов 12, мест 24 возможно',
    ]);
  });

  it('Rust: a macro and a type of a foreign crate are not the namesakes in the project', async () => {
    const names = ['info', 'debug', 'warn', 'trace'];
    const users = Array.from({ length: USERS }, (_, i) => `mod u${i};\n`).join('');
    const calls = names.map((n) => `  ${n}!("a");\n  ${n}!("b");\n`).join('');
    const uses = 'use tracing::{info, debug, warn, trace};\nuse reqwest::Client;\nuse crate::core::center;\n';
    const files = around('rs', `${uses}pub fn w() {\n  center();\n${calls}  Client::new();\n  Client::new();\n}\n`, {
      'Cargo.toml': '',
      'app/lib.rs': `mod core;\nmod fake;\n${users}`,
      'app/core.rs': 'pub fn center() {}\n',
      'app/fake.rs': `${names.map((n) => `macro_rules! ${n} { () => {} }\n`).join('')}pub struct Client;\nimpl Client {\n  pub fn new() {}\n}\n`,
    });
    const a = top(await mapped('rust-foreign', files));
    expect(a.files.rows).toEqual([
      'app/core.rs — из файлов 12, мест 12',
      'app/fake.rs — из файлов 12, мест 120 возможно',
    ]);
    expect(a.functions.rows[0]).toBe('app/core.rs:1 function center — из файлов 12, мест 12');
    expect(a.functions.rows).toHaveLength(6);
    for (const r of a.functions.rows.slice(1)) expect(r).toMatch(/ возможно$/);
  });

  it('Rust: a file of types counts by the use lines', async () => {
    const a = top(
      await mapped('rust-types', {
        'Cargo.toml': '',
        'src/lib.rs': 'mod types;\nmod small;\nmod again;\nmod a;\nmod b;\nmod c;\n',
        'src/types.rs': 'pub struct Card { pub id: u32 }\npub enum Kind { A, B }\n',
        // The name is handed on: use crate::Kind is still the file of types.
        'src/c.rs': 'use crate::again::Kind;\npub fn w() -> Kind { Kind::A }\n',
        'src/again.rs': 'pub use crate::types::Kind;\n',
        'src/small.rs': 'pub fn small() {}\n',
        'src/a.rs': 'use crate::types::{Card, Kind};\npub fn w(c: &Card) -> Kind { crate::small::small(); Kind::A }\n',
        'src/b.rs': 'use super::types::Kind;\nuse serde::Deserialize;\npub fn w() -> Kind { Kind::A }\n',
      }),
    );
    expect(a.files.rows).toEqual(['src/types.rs — из файлов 4, мест 4', 'src/small.rs — из файлов 1, мест 1']);
  });

  it('Rust: a name brought twice in one file does not hide the other `use`', async () => {
    const user = (second: string) =>
      `use crate::types::Error;\npub fn go(e: Error) {}\nmod inner {\n    ${second}\n    pub fn f(e: Error) {}\n}\n`;
    const project = (users: number, second: string): Files => ({
      'Cargo.toml': '',
      'src/lib.rs': 'mod types;\nmod other;\nmod a;\nmod b;\n',
      'src/types.rs': 'pub struct Error;\n',
      'src/other.rs': 'pub struct Error;\n',
      ...Object.fromEntries(['a', 'b'].slice(0, users).map((n) => [`src/${n}.rs`, user(second)])),
    });
    const rows = async (name: string, files: Files) => {
      const a = code(await mapped(name, files), 'top');
      return a.lines.filter((l) => l.startsWith('  ')).map((l) => l.trim());
    };
    // The other one is of the language, next to one user of the type and to two.
    const std = 'use std::io::Error;';
    expect.soft(await rows('twice-one', project(1, std))).toEqual(['src/types.rs — из файлов 1, мест 1']);
    expect.soft(await rows('twice-two', project(2, std))).toEqual(['src/types.rs — из файлов 2, мест 2']);
    // Both are of the project.
    expect
      .soft(await rows('twice-own', project(2, 'use crate::other::Error;')))
      .toEqual(['src/other.rs — из файлов 2, мест 2', 'src/types.rs — из файлов 2, мест 2']);
  });

  it('Rust: a name handed on by a file that brings it twice leads to the files of both', async () => {
    const project = (again: string): Files => ({
      'Cargo.toml': '',
      'src/lib.rs': 'mod types;\nmod other;\nmod again;\nmod a;\n',
      'src/types.rs': 'pub struct Kind;\n',
      'src/other.rs': 'pub struct Kind;\n',
      'src/again.rs': again,
      'src/a.rs': 'use crate::again::Kind;\npub fn go(k: Kind) {}\n',
    });
    const rows = async (name: string, again: string) => {
      const a = code(await mapped(name, project(again)), 'top');
      return a.lines.filter((l) => l.startsWith('  ')).map((l) => l.trim());
    };
    const types = 'pub use crate::types::Kind;\n';
    const std = 'mod inner {\n    use std::io::ErrorKind as Kind;\n}\n';
    expect.soft(await rows('again-std', types + std)).toEqual(['src/types.rs — из файлов 2, мест 2']);
    // What an inner module brings is not handed on by the file.
    const inner = 'mod inner {\n    use crate::other::Kind;\n}\n';
    expect
      .soft(await rows('again-inner', types + inner))
      .toEqual(['src/types.rs — из файлов 2, мест 2', 'src/other.rs — из файлов 1, мест 1']);
    // Two systems: either file may be meant.
    const windows = '#[cfg(windows)]\npub use crate::other::Kind;\n';
    expect
      .soft(await rows('again-cfg', `#[cfg(unix)]\n${types}${windows}`))
      .toEqual(['src/other.rs — из файлов 2, мест 2', 'src/types.rs — из файлов 2, мест 2']);
  });

  it('Rust: what a file hands on by its inner module, by a `*` or by a relative path is counted for all who take it', async () => {
    const user = (from: string) => `use ${from}::Kind;\npub fn go(k: Kind) {}\n`;
    const project = (from: string, files: Files): Files => ({
      'Cargo.toml': '',
      'src/lib.rs': 'mod unix;\nmod windows;\nmod sys;\nmod a;\nmod b;\nmod c;\n',
      'src/unix.rs': 'pub struct Kind;\n',
      'src/windows.rs': 'pub struct Kind;\n',
      ...Object.fromEntries(['a', 'b', 'c'].map((n) => [`src/${n}.rs`, user(from)])),
      ...files,
    });
    const rows = async (name: string, from: string, files: Files) => {
      const a = code(await mapped(name, project(from, files)), 'top');
      return a.lines.filter((l) => l.startsWith('  ')).map((l) => l.trim());
    };
    const by = (file: string, n: number) => `src/${file}.rs — из файлов ${n}, мест ${n}`;
    // Three users and the file that hands it on.
    const imp = (os: string) => `#[cfg(${os})]\nmod imp {\n    pub use crate::${os}::Kind;\n}\n`;
    const both = imp('unix') + imp('windows');
    const systems: Record<string, string> = {
      after: `pub use imp::Kind;\n${both}`,
      before: `${both}pub use imp::Kind;\n`,
      self: `pub use self::imp::Kind;\n${both}`,
      crate: `pub use crate::sys::imp::Kind;\n${both}`,
      star: `pub use imp::*;\n${both}`,
    };
    for (const [name, sys] of Object.entries(systems))
      expect
        .soft(await rows(`hand-${name}`, 'crate::sys', { 'src/sys.rs': sys }), name)
        .toEqual([by('unix', 4), by('windows', 4)]);
    const roots: Record<string, string> = {
      prelude: 'pub use prelude::*;\npub mod prelude {\n    pub use crate::unix::Kind;\n}\n',
      relative: 'pub use unix::Kind;\nmod tests {\n    use crate::unix::Kind;\n}\n',
    };
    for (const [name, lib] of Object.entries(roots))
      expect
        .soft(await rows(`hand-${name}`, 'crate', { 'src/lib.rs': `mod unix;\nmod a;\nmod b;\nmod c;\n${lib}` }), name)
        .toEqual([by('unix', 4)]);
    // The inner module and the function take another one for themselves: that is not what the file hands on.
    const inner = 'pub use crate::unix::*;\nmod inner {\n    use crate::windows::Kind;\n}\n';
    expect
      .soft(await rows('hand-inner', 'crate::sys', { 'src/sys.rs': inner }))
      .toEqual([by('unix', 3), by('windows', 1)]);
    const made = 'made! {\n    pub struct Kind;\n}\nfn f() {\n    use crate::unix::Kind;\n}\n';
    expect.soft(await rows('hand-made', 'crate::sys', { 'src/sys.rs': made })).toEqual([by('unix', 1)]);
  });

  it('Rust: a macro is the one of the `use` next to the call, and a foreign one in another module says nothing of it', async () => {
    const rows = async (name: string, a: string) =>
      top(
        await mapped(name, {
          'Cargo.toml': '',
          'src/lib.rs': '#[macro_use]\nmod log;\nmod a;\n',
          'src/log.rs': 'macro_rules! warn {\n    () => {};\n}\npub(crate) use warn;\n',
          'src/a.rs': a,
        }),
      ).functions.rows;
    const [own, foreign] = ['use crate::log::warn;\n', 'use tracing::warn;\n'];
    const file = (first: string, second: string) =>
      `${first}pub fn go() {\n    warn!();\n}\nmod inner {\n    ${second}    pub fn f() {\n        warn!();\n        warn!();\n    }\n}\n`;
    const exact = (n: number) => [`src/log.rs:1-3 macro warn — из файлов 1, мест ${n}`];
    expect.soft(await rows('macro-own-first', file(own, foreign))).toEqual(exact(1));
    expect.soft(await rows('macro-own-inner', file(foreign, own))).toEqual(exact(2));
  });

  it('JS and Python: one name imported twice counts both files, and a call goes to the last one', async () => {
    const lists = async (name: string, files: Files) => {
      const a = top(await mapped(name, files));
      return [a.files.rows, a.functions.rows];
    };
    const js = 'function run() {}\nmodule.exports = { run };\n';
    const take = (n: string) => `function ${n}() {\n  const { run } = require('./${n}');\n  run();\n}\n`;
    expect
      .soft(await lists('twice-js', { 'a.js': take('x') + take('y'), 'x.js': js, 'y.js': js }))
      .toEqual([
        ['y.js — из файлов 1, мест 2', 'x.js — из файлов 1, мест 1'],
        ['y.js:1 function run — из файлов 1, мест 2'],
      ]);
    // Of what a package hands on, the last one is taken.
    const either = 'try:\n    from .fast import center\nexcept ImportError:\n    from .slow import center\n';
    const def = 'def center():\n    pass\n';
    const py = { 'app/__init__.py': either, 'app/fast.py': def, 'app/slow.py': def };
    expect
      .soft(await lists('twice-py', { ...py, 'b.py': 'from app import center\ncenter()\n' }))
      .toEqual([
        ['app/slow.py — из файлов 2, мест 2', 'app/fast.py — из файлов 1, мест 1'],
        ['app/slow.py:1-2 function center — из файлов 1, мест 1'],
      ]);
  });

  it('Rust: a macro of the project is exact when a name of the language is the same in another module', async () => {
    const rows = async (name: string, use: string) => {
      const a = top(
        await mapped(name, {
          'Cargo.toml': '',
          'src/lib.rs': '#[macro_use]\nmod log;\nmod a;\n',
          'src/log.rs': 'macro_rules! warn {\n    () => {};\n}\npub(crate) use warn;\n',
          'src/a.rs': `${use}pub fn go() {\n    warn!();\n}\nmod inner {\n    use std::hint::black_box as warn;\n}\n`,
        }),
      );
      return a.functions.rows;
    };
    const exact = ['src/log.rs:1-3 macro warn — из файлов 1, мест 1'];
    expect.soft(await rows('macro-twice', 'use crate::log::warn;\n')).toEqual(exact);
    // #[macro_use] brings it without a line of the file.
    expect.soft(await rows('macro-before', '')).toEqual(exact);
  });

  it('a class with one name in several files: no file is raised, and in its own file it is that one', async () => {
    const box = 'class Box {\n  static open() {}\n}\n';
    const root = await mapped('boxes', {
      'one/box.js': box,
      'two/box.js': `${box}Box.open();\n`,
      'user.js': 'Box.open();\nBox.open();\n',
      'core.js': 'export function center() {}\n',
      'main.js': "import { center } from './core';\ncenter();\n",
    });
    const a = top(root);
    expect(a.functions.rows).toEqual(['core.js:1 function center — из файлов 1, мест 1']);
    expect(a.out).toMatch(/сразу к нескольким объявлениям: 2$/m);
    const ix = links.index(cm.readMap(mapFile(root)));
    const own = ix.resolve('two/box.js', ['open', 4, '', 'Box']);
    expect(own.to.map((s: any) => s.file)).toEqual(['two/box.js']);
  });

  /** The best time of three runs. Two such times are compared with each other, so a slow or a busy computer changes both. */
  const best = (run: () => unknown) =>
    Math.min(
      ...[1, 2, 3].map(() => {
        const t = performance.now();
        run();
        return performance.now() - t;
      }),
    );
  /** How many times longer the calls of a name with many declarations may take than as many calls of a name with one or two. It is 1 to 3 now, and was dozens. */
  const LONGER = 10;

  /**
   * Counts how often the declarations of these names are read. A list that is walked again for each call reads them again.
   * Unlike a clock, the count is the same on a fast and on a busy computer.
   */
  const readsOf = (ix: any, names: string[]) => {
    const count = { n: 0 };
    for (const s of names.flatMap((n) => ix.byName.get(n)))
      for (const [key, value] of Object.entries(s))
        Object.defineProperty(s, key, { get: () => (count.n++, value), enumerable: true });
    return count;
  };

  it('a class with one name in many files: the steps are not the calls times the classes', () => {
    /** Half of the files have the class and are in one folder, the rest in another; all of them call it. */
    const project = (same: number, classes: string, dir: string) =>
      Array.from({ length: 1000 }, (_, i) => {
        const k = i < same ? 'Box' : `K${i}`;
        const run = i < same ? 'run' : `run${i}`;
        return {
          file: `${i < same ? classes : dir}/f${i}.js`,
          lang: 'js',
          imports: [],
          symbols: [
            { id: `a${i}`, kind: 'class', name: k, q: k, start: 1, end: 9, sig: '' },
            { id: `b${i}`, kind: 'method', name: run, q: `${k}.${run}`, start: 2, end: 3, sig: '' },
          ],
          calls: Array.from({ length: 50 }, (__, c) => ['run', c + 10, '', 'Box']),
        };
      });
    // Calls of the program and calls of the tests: the candidates of the latter are not filtered by the folder.
    // Classes of the tests called by the program: none is outside the tests, so the search for one looks at all of them.
    for (const [classes, dir] of [
      ['src', 'src'],
      ['test', 'test'],
      ['test', 'src'],
    ]) {
      const ix = links.index({ head: {}, files: project(500, classes, dir) });
      const name = `${classes} from ${dir}`;
      const read = readsOf(ix, ['Box', 'run']);
      const got = ix.top(() => false);
      // 50000 calls and 500 classes of one name: a few reads for a call, and not 500 of them.
      expect(read.n, name).toBeGreaterThan(500);
      expect(read.n, name).toBeLessThan(20 * 50000);
      expect(got.several, name).toBe(0);
      expect(ix.top().several, name).toBe(25000);
      expect(got.symbols, name).toEqual([]);
    }
  });

  it('a function with one name inside a function of many files: the calls do not keep a list each', () => {
    const project = (same: number) =>
      Array.from({ length: 1500 }, (_, i) => ({
        file: `src/f${i}.js`,
        lang: 'js',
        imports: [],
        symbols: [
          { id: `a${i}`, kind: 'function', name: `o${i}`, q: `o${i}`, start: 1, end: 9, sig: '' },
          {
            id: `b${i}`,
            kind: 'function',
            name: i < same ? 'run' : `run${i}`,
            q: `o${i}.run`,
            start: 2,
            end: 3,
            sig: '',
          },
        ],
        calls: Array.from({ length: 50 }, (__, c) => ['run', c + 10]),
      }));
    const [ix, two] = [1500, 2].map((same) => links.index({ head: {}, files: project(same) }));
    expect(ix.top().several).toBe(75000);
    // With a list for each call it is far longer, and gigabytes of memory when they are kept.
    const base = best(() => two.top());
    expect(best(() => ix.top()) / base).toBeLessThan(LONGER);
  });

  it('tests named a.test.js and b.spec.js are tests: their stubs stand below the code of the program', async () => {
    const a = top(
      await mapped('dot-tests', {
        'src/core.js': 'function center(x) { return x; }\n',
        'src/a.test.js': 'function esc(x) { return x; }\n',
        'src/b.spec.js': 'function quote(x) { return x; }\n',
        ...Object.fromEntries(Array.from({ length: 3 }, (_, i) => [`src/c${i}.js`, 'center(1);\n'])),
        ...Object.fromEntries(Array.from({ length: USERS }, (_, i) => [`src/u${i}.js`, 'esc(1);\nquote(1);\n'])),
      }),
    );
    expect(a.functions.rows).toEqual([
      'src/core.js:1 function center — из файлов 3, мест 3 возможно',
      'src/a.test.js:1 function esc — из файлов 12, мест 12 возможно',
      'src/b.spec.js:1 function quote — из файлов 12, мест 12 возможно',
    ]);
  });

  it('a call that fits two declarations of its own file only is not told as uncounted', async () => {
    const two = 'class A {\n  run() {}\n}\nclass B {\n  run() {}\n}\nfunction go(x) {\n  x.run();\n}\n';
    const own = code(await mapped('own-twins', { 'two.js': two, 'b.js': 'function b() {}\n' }), 'top');
    expect(own.status, own.err).toBe(6);
    expect(own.out).toContain('файлы не обращаются друг к другу');
    expect(own.out).not.toContain('сразу к нескольким');
    // The same call from another file fits them too, and that one is told.
    const other = code(await mapped('other-twins', { 'two.js': two, 'b.js': 'x.run();\n' }), 'top');
    expect(other.lines[0]).toMatch(/подходит по имени сразу к нескольким объявлениям: 1\./);
  });

  it('Rust: `use a::*` says nothing of the names and does not count for the file', async () => {
    const star = 'use crate::types::*;\npub fn w() {}\n';
    const a = top(
      await mapped('rust-star', {
        'Cargo.toml': '',
        'src/lib.rs': 'mod types;\nmod small;\nmod a;\nmod b;\nmod c;\n',
        'src/types.rs': 'pub struct Card { pub id: u32 }\n',
        'src/small.rs': 'pub fn small() {}\n',
        'src/a.rs': star,
        'src/b.rs': star,
        'src/c.rs': 'pub fn w() { crate::small::small(); }\n',
      }),
    );
    expect(a.files.rows).toEqual(['src/small.rs — из файлов 1, мест 1']);
  });

  /** The lines of an answer above its first list. */
  const aboveLists = (a: { lines: string[] }) =>
    a.lines.slice(
      0,
      a.lines.findIndex((l) => l.startsWith('== ')),
    );
  const lineAbove = (a: { lines: string[] }, what: string) =>
    aboveLists(a).find((l) => l.startsWith(`по имени, зато из большего числа файлов, чем ${what} в списке: `)) ?? '';
  const many = (n: number, at: (i: number) => string, text: string): Files =>
    Object.fromEntries(Array.from({ length: n }, (_, i) => [at(i), text]));
  const exactPair: Files = {
    'src/pair.js': 'function pair(x) { return x; }\nmodule.exports = { pair };\n',
    'src/a.js': "const { pair } = require('./pair');\npair(1);\n",
    'src/b.js': "const { pair } = require('./pair');\npair(1);\n",
  };

  it('the line above the list does not name a function of the language', async () => {
    const root = await mapped('built-in', {
      ...exactPair,
      'js/wrap.js':
        'function setTimeout(f) {}\nfunction clearTimeout(t) {}\nfunction fetch(u) {}\nfunction tick() {}\n',
      'js/tools.js': 'function show(x) { return x; }\n',
      'src/api.js': 'class Api {\n  static fetch() {}\n}\n',
      ...many(12, (i) => `js/p${i}.js`, 'setTimeout(1);\nclearTimeout(1);\nfetch(1);\n'),
      ...many(3, (i) => `js/t${i}.js`, 'tick();\nsetTimeout(1);\n'),
      ...many(5, (i) => `js/q${i}.js`, 'show(1);\n'),
      // The file after the ones that call tick() refers to js/wrap.js only by a name of the language.
      'js/z.js': 'fetch(1);\n',
      // A method of a class of the project with such a name is not the function of the language.
      ...many(6, (i) => `src/f${i}.js`, 'Api.fetch();\n'),
    });
    const a = top(root);
    expect(lineAbove(a, 'первая функция')).toBe(
      'по имени, зато из большего числа файлов, чем первая функция в списке: src/api.js:2 Api.fetch (6), js/tools.js:1 show (5), js/wrap.js:4 tick (3)',
    );
    // Of the 16 files that refer to js/wrap.js only 3 do it by a name of its own.
    expect(lineAbove(a, 'первый файл')).toBe(
      'по имени, зато из большего числа файлов, чем первый файл в списке: src/api.js (6), js/tools.js (5), js/wrap.js (3)',
    );
    // The list itself is as it was.
    expect(a.functions.rows).toContain('js/wrap.js:1 function setTimeout — из файлов 15, мест 15 возможно');
  });

  it('a function of the project named as one of the language: calls by name are not named above', async () => {
    const a = top(
      await mapped('built-in-exact', {
        ...exactPair,
        'src/http.js': 'function fetch(u) {}\nmodule.exports = { fetch };\n',
        'src/c.js': "const { fetch } = require('./http');\nfetch(1);\n",
        ...many(12, (i) => `js/p${i}.js`, 'fetch(1);\n'),
      }),
    );
    expect(a.functions.rows).toContain('src/http.js:1 function fetch — из файлов 1, мест 1, ещё из файлов 12 возможно');
    expect(a.out).not.toContain('зато из большего');
  });

  it('a name of the language that the file imports from the project is of the project', async () => {
    const a = top(
      await mapped('built-in-imported', {
        ...exactPair,
        'ui/dialog.js': 'export function confirm(x) {}\nexport function ask(x) {}\n',
        'ui/map.js': 'export class Map {}\n',
        'ui/index.js': "export { confirm, ask } from './dialog';\nexport * from './map';\n",
        ...many(8, (i) => `p/c${i}.js`, "import { confirm } from '../ui';\nconfirm(1);\n"),
        ...many(6, (i) => `p/m${i}.js`, "import { Map } from '../ui';\nnew Map(1);\n"),
        ...many(5, (i) => `p/d${i}.js`, "import { ask } from '../ui';\nask(1);\n"),
        // Without the import these are the ones of the language.
        ...many(3, (i) => `q/n${i}.js`, 'confirm(1);\nnew Map(1);\n'),
      }),
    );
    expect(lineAbove(a, 'первая функция')).toBe(
      'по имени, зато из большего числа файлов, чем первая функция в списке: ui/dialog.js:1 confirm (8), ui/map.js:1 Map (6), ui/dialog.js:2 ask (5)',
    );
  });

  it('classes of the browser and rarer functions of Python are of the language too', async () => {
    const js = ['URL', 'WebSocket', 'ResizeObserver', 'AbortController', 'Buffer', 'Uint8Array', 'RangeError'];
    js.push('reportError', 'getSelection', 'scrollTo', 'createImageBitmap', 'ImageData', 'ErrorEvent');
    const py = ['eval', 'exec', 'ord', 'chr', 'pow', 'frozenset', 'ValueError', 'ResourceWarning', 'ExceptionGroup'];
    const a = top(
      await mapped('built-in-more', {
        ...exactPair,
        't/fakes.js': js.map((n) => `class ${n} {}\n`).join(''),
        ...many(8, (i) => `p/c${i}.js`, js.map((n) => `new ${n}(1);\n`).join('')),
        'app/u.py': py.map((n) => `def ${n}(x):\n    return x\n`).join(''),
        ...many(6, (i) => `c/p${i}.py`, py.map((n) => `${n}(1)\n`).join('')),
      }),
    );
    expect(a.functions.total).toBe(1 + js.length + py.length);
    expect(a.out).not.toContain('зато из большего');
  });

  it('PHP: functions declared for an older version of the language take no place above the list', async () => {
    const guarded = (n: string) => `if (!function_exists('${n}')) {\n    function ${n}($x) {}\n}\n`;
    const names = [
      'str_contains',
      'mb_substr',
      'array_key_first',
      'sodium_crypto_secretbox',
      'cal_days_in_month',
      'MB_StrLen',
    ];
    const classes = ['Exception', 'DateTimeImmutable'];
    const a = top(
      await mapped('built-in-php-compat', {
        ...exactPair,
        'inc/compat.php': `<?php\n${names.map(guarded).join('')}`,
        ...Object.fromEntries(classes.map((n) => [`src/${n}.php`, `<?php\nnamespace Shop;\nclass ${n} {}\n`])),
        // Its own names look like those of the language, and are not.
        'inc/core.php': '<?php\nfunction shop_price($x) {}\nfunction array_get($x) {}\nfunction str_slug($x) {}\n',
        ...many(
          12,
          (i) => `p${i}.php`,
          `<?php\nnamespace Shop;\n${names.map((n) => `${n}(1);\n`).join('')}${classes.map((n) => `new ${n}(1);\n`).join('')}`,
        ),
        ...many(10, (i) => `s${i}.php`, '<?php\nshop_price(1);\n'),
        ...many(8, (i) => `t${i}.php`, '<?php\narray_get(1);\n'),
        ...many(6, (i) => `v${i}.php`, '<?php\nstr_slug(1);\n'),
      }),
    );
    expect(lineAbove(a, 'первая функция')).toBe(
      'по имени, зато из большего числа файлов, чем первая функция в списке: inc/core.php:2 shop_price (10), inc/core.php:3 array_get (8), inc/core.php:4 str_slug (6)',
    );
    expect(lineAbove(a, 'первый файл')).toBe(
      'по имени, зато из большего числа файлов, чем первый файл в списке: inc/core.php (24)',
    );
    // The list itself has them all.
    expect(a.functions.total).toBe(1 + names.length + classes.length + 3);
  });

  it('a file with exact links, a name of its own and a name of the language: only the last is not counted', async () => {
    const a = top(
      await mapped('built-in-mixed', {
        ...exactPair,
        'src/http.js': 'function fetch(u) {}\nfunction tick() {}\nmodule.exports = { fetch, tick };\n',
        'src/c.js': "const { fetch } = require('./http');\nfetch(1);\n",
        ...many(6, (i) => `js/t${i}.js`, 'tick(1);\n'),
        ...many(4, (i) => `js/p${i}.js`, 'fetch(1);\n'),
      }),
    );
    expect(a.files.rows).toContain('src/http.js — из файлов 1, мест 1, ещё из файлов 10 возможно');
    expect(lineAbove(a, 'первый файл')).toBe(
      'по имени, зато из большего числа файлов, чем первый файл в списке: src/http.js (1 и ещё 6)',
    );
  });

  it('the functions of the language are those of the language of the call', async () => {
    const python = top(
      await mapped('built-in-py', {
        'app/pair.py': 'def pair(x):\n    return x\n',
        'app/a.py': 'from .pair import pair\npair(1)\n',
        'app/b.py': 'from .pair import pair\npair(1)\n',
        'app/util.py': 'def print(x):\n    return x\n',
        'app/fetch.py': 'def fetch(x):\n    return x\n',
        ...many(6, (i) => `cli/p${i}.py`, 'print(1)\n'),
        ...many(4, (i) => `cli/q${i}.py`, 'fetch(1)\n'),
      }),
    );
    expect(lineAbove(python, 'первая функция')).toBe(
      'по имени, зато из большего числа файлов, чем первая функция в списке: app/fetch.py:1 fetch (4)',
    );
    const php = top(
      await mapped('built-in-php', {
        ...exactPair,
        'inc/f.php': '<?php\nfunction fetch($x) {}\n',
        ...many(5, (i) => `p${i}.php`, '<?php\nfetch(1);\n'),
      }),
    );
    expect(lineAbove(php, 'первая функция')).toContain('inc/f.php:2 fetch (5)');
  });

  const unseen = (n: number) => `импортов через псевдоним пути не посчитано: ${n} — куда они ведут, по карте не видно`;

  it('imports by a path alias are told in the answer, packages and sheets are not', async () => {
    const card = "import { center, other } from '@/lib/db';\ncenter(other);\n";
    const packages =
      "import React from 'react';\nimport x from '@scope/pkg';\nimport fs from 'node:fs';\nimport s from '@/a.module.css';\nimport i from '~/logo.svg?url';\n";
    const lib: Files = { 'src/lib/db.ts': 'export function center(x) {}\nexport const other = 1;\n' };
    const a = top(
      await mapped('alias', {
        ...exactPair,
        ...lib,
        ...many(3, (i) => `src/u${i}.ts`, card),
        'src/tilde.ts': "import { a } from '~/lib/db';\nimport { b } from '#lib/db';\nimport c from '$lib/db';\n",
        'src/pk.ts': packages,
      }),
    );
    expect(a.files.rows).toEqual(['src/pair.js — из файлов 2, мест 2']);
    expect(aboveLists(a)).toContain(unseen(6));
    // With every import by an alias nothing is found, and the answer says why.
    const only = code(await mapped('alias-only', { ...lib, ...many(3, (i) => `src/u${i}.ts`, card) }), 'top');
    expect(only.status, only.err).toBe(6);
    expect(only.lines).toContain(unseen(3));
    expect(top(await mapped('alias-none', { ...exactPair, 'src/pk.ts': packages })).out).not.toContain('псевдоним');
    // A folder without code has no imports to tell about.
    const empty = await mapped('alias-empty', { ...exactPair, 'src/u.ts': card, 'docs/a.md': 'text\n' });
    const none = code(empty, 'top', '--in', 'docs');
    expect(none.status, none.err).toBe(6);
    expect(none.out).not.toContain('псевдоним');
  });

  it('a path alias of tsconfig.json and jsconfig.json is an alias too', async () => {
    const use = (spec: string) => `import { center } from '${spec}';\ncenter();\n`;
    const a = top(
      await mapped('alias-config', {
        ...exactPair,
        'tsconfig.json':
          '{\n  // no paths of its own\n  "files": [],\n  "references": [{ "path": "./tsconfig.app.json" }],\n}\n',
        'tsconfig.app.json': '{ "extends": "./base.json", "include": ["src"] }\n',
        'base.json':
          '{\n  /* "@app/*" has the sign of a comment inside a string */\n  "compilerOptions": {\n    "paths": {\n      "@app/*": ["./src/*"],\n      "config": ["./src/config.ts"],\n      "react": ["./node_modules/@types/react"],\n      "*": ["./types/*"],\n    },\n  },\n}\n',
        'web/jsconfig.json': '{ "compilerOptions": { "paths": { "ui/*": ["./ui/*"] } } }\n',
        // Of the root only "@app/lib/db" and "config" are aliases: ui/* is of the folder web.
        'src/u.ts': use('@app/lib/db') + use('config') + use('react') + use('@scope/pkg') + use('ui/button'),
        'web/u.js': use('ui/button'),
      }),
    );
    expect(aboveLists(a)).toContain(unseen(3));
  });

  it('the key of anything in "paths" is an alias when it leads to a file of the map', async () => {
    const use = (...specs: string[]) => specs.map((s) => `import { a } from '${s}';\na();\n`).join('');
    const config = (compilerOptions: object) => JSON.stringify({ compilerOptions });
    const code = 'export function a() {}\n';
    const a = top(
      await mapped('alias-any', {
        ...exactPair,
        // "none" has no file, "react" is a package, and a path from the file itself is not an alias.
        'one/tsconfig.json': config({ paths: { '*': ['./types/*', './src/*'] } }),
        'one/src/lib/db.ts': code,
        'one/src/ui/index.tsx': code,
        'one/src/u.ts': use('lib/db', 'ui', 'react', 'none', './lib/db'),
        // The folder is counted from baseUrl when there is one, and there may be a text after the star.
        'two/tsconfig.json': config({ baseUrl: './code', paths: { '*': ['./kit/*/main'] } }),
        'two/code/kit/box/main.ts': code,
        'two/code/kit/jar/main.ts': code,
        'two/kit/bag/main.ts': code,
        'two/u.ts': use('box', 'jar', 'bag'),
        // One file for every package says nothing of where they lead.
        'three/tsconfig.json': config({ paths: { '*': ['./any.ts', 5] } }),
        'three/any.ts': code,
        'three/u.ts': use('react', 'vue'),
      }),
    );
    expect(aboveLists(a)).toContain(unseen(2 + 2));
  });

  it('own paths of a config take the place of the ones it extends', async () => {
    const paths = (...keys: string[]) => ({ paths: Object.fromEntries(keys.map((k) => [k, ['./src/*']])) });
    const config = (json: object) => JSON.stringify(json);
    const use = (...specs: string[]) => specs.map((s) => `import { a } from '${s}';\na();\n`).join('');
    const a = top(
      await mapped('alias-extends', {
        ...exactPair,
        // Of these two "new/*" is an alias, "lodash" is a package again.
        'one/tsconfig.json': config({ extends: './base.json', compilerOptions: paths('new/*') }),
        'one/base.json': config({ compilerOptions: paths('lodash') }),
        'one/u.ts': use('lodash', 'new/x'),
        // No aliases at all.
        'two/tsconfig.json': config({ extends: '../one/base.json', compilerOptions: { paths: {} } }),
        'two/u.ts': use('lodash', 'new/x'),
        // Of several configs the last one that has paths.
        'three/tsconfig.json': config({ extends: ['./x.json', './y.json', './z.json'] }),
        'three/x.json': config({ compilerOptions: paths('x/*') }),
        'three/y.json': config({ compilerOptions: paths('y/*') }),
        'three/z.json': config({}),
        'three/u.ts': use('x/a', 'x/b', 'y/a'),
        // Parts of a project: two take their paths from one base, the third has its own.
        'four/tsconfig.json': config({
          references: [{ path: './app' }, { path: './web.json' }, { path: './own.json' }],
        }),
        'four/base.json': config({ compilerOptions: paths('b/*') }),
        'four/other.json': config({ compilerOptions: paths('o/*') }),
        'four/app/tsconfig.json': config({ extends: '../base.json' }),
        'four/web.json': config({ extends: ['./other', './base'] }),
        'four/own.json': config({ extends: './other', compilerOptions: paths('app/*') }),
        'four/u.ts': use('b/a', 'app/a', 'o/a'),
        // The end of a key after the star. In 'lib/api' the end and the beginning are one and the same sign.
        'five/tsconfig.json': config({ compilerOptions: paths('lib/*/api') }),
        'five/u.ts': use('lib/x/api', 'lib/x/other', 'lib/api'),
      }),
    );
    expect(aboveLists(a)).toContain(unseen(1 + 0 + 1 + 2 + 1));
  });

  it('a config with a mark of UTF-8, a part named by its folder, a key with types and with code', async () => {
    const paths = (key: string, ...to: string[]) => JSON.stringify({ compilerOptions: { paths: { [key]: to } } });
    const use = (spec: string) => `import { a } from '${spec}';\na();\n`;
    const cases: Record<string, [Files, string]> = {
      mark: [{ 'tsconfig.json': `\uFEFF${paths('app/*', './src/*')}` }, 'app/a'],
      folder: [
        {
          'tsconfig.json': JSON.stringify({ references: [{ path: './app' }] }),
          'app/tsconfig.json': paths('app/*', './src/*'),
        },
        'app/a',
      ],
      types: [{ 'tsconfig.json': paths('lib', './node_modules/@types/lib', './src/lib') }, 'lib'],
    };
    for (const [name, [files, spec]] of Object.entries(cases)) {
      const a = top(await mapped(`alias-${name}`, { ...exactPair, ...files, 'src/u.ts': use(spec) }));
      expect(aboveLists(a), name).toContain(unseen(1));
    }
  });

  it('an import from the folder of baseUrl is told, a package is not', async () => {
    const use = (...specs: string[]) => specs.map((s) => `import { a } from '${s}';\na();\n`).join('');
    const config = (json: object) => JSON.stringify(json);
    const code = 'export function a() {}\n';
    const a = top(
      await mapped('alias-base', {
        ...exactPair,
        'one/jsconfig.json': config({ compilerOptions: { baseUrl: './src' } }),
        'one/src/lib/db.js': code,
        'one/src/ui/index.tsx': code,
        'one/src/react.txt': '',
        ...many(3, (i) => `one/src/u${i}.js`, use('lib/db', 'ui', 'react', 'lib/none', './lib/db')),
        // The folder is counted from the config where it is written. A script is named as it will be after the build.
        'two/app/tsconfig.json': config({ extends: '../base.json' }),
        'two/base.json': config({ compilerOptions: { baseUrl: '.' } }),
        'two/shared/x.ts': code,
        'two/shared/z.ts': code,
        'two/app/shared/y.ts': code,
        'two/app/u.ts': use('shared/x.js', 'shared/z', 'shared/y'),
        // Without baseUrl such a name is a package.
        'three/tsconfig.json': config({ compilerOptions: { baseUrl: 5 } }),
        'three/lib/db.ts': code,
        'three/u.ts': use('lib/db'),
      }),
    );
    expect(aboveLists(a)).toContain(unseen(3 * 2 + 2));
  });

  it('a big config with a string or a comment that has no end does not hold the answer', async () => {
    const alias = '"compilerOptions": { "paths": { "x": ["./src/x.ts"] } }';
    const files: Files = { ...exactPair };
    const add = (dir: string, text: string) => {
      files[`${dir}/tsconfig.json`] = text;
      files[`${dir}/u.ts`] = "import { a } from 'x';\na();\n";
    };
    add('test/string', `{"a":"${'\\"'.repeat(300000)}`);
    add('test/comment', `{ ${'/* '.repeat(300000)}`);
    // Bigger than any file of the map: it is not read.
    add('test/big', `{ ${alias}, "a": "${'x'.repeat(1024 * 1024)}" }`);
    // As big as a file of the map may be: it is.
    add('test/less', `{ ${alias}, "a": "${'\\"'.repeat(500000)}" }`);
    const a = top(await mapped('alias-slow', files));
    expect(a.files.rows).toEqual(['src/pair.js — из файлов 2, мест 2']);
    expect(aboveLists(a)).toContain(unseen(1));
  });

  it('a config that names a network folder does not send there', async () => {
    const other = ['//host.invalid/share/app', '\\\\host.invalid\\share\\app', '/elsewhere/app', 'Q:app'];
    const root = await mapped('alias-network', {
      'tsconfig.json': JSON.stringify({
        extends: other,
        references: [...other, 'app'].map((p) => ({ path: p })),
      }),
      'app/tsconfig.json': JSON.stringify({ compilerOptions: { paths: { x: ['./x.ts'] } } }),
      'u.ts': "import { a } from 'x';\na();\n",
    });
    const aliases = require('../../plugins/roadmap/codemap/aliases.js');
    const { statSync, readFileSync } = fs;
    const asked: string[] = [];
    const inside = (p: unknown) => {
      asked.push(String(p));
      const rel = path.relative(root, String(p));
      if (path.isAbsolute(rel) || rel.startsWith('..')) throw new Error('outside');
    };
    try {
      Object.assign(fs, {
        statSync: (...args: Parameters<typeof statSync>) => (inside(args[0]), statSync(...args)),
        readFileSync: (...args: Parameters<typeof readFileSync>) => (inside(args[0]), readFileSync(...args)),
      });
      expect(aliases.count(cm.readMap(mapFile(root)).files, root)).toBe(1);
    } finally {
      Object.assign(fs, { statSync, readFileSync });
    }
    expect(asked).toContain(path.join(root, 'app', 'tsconfig.json'));
    expect(asked.filter((p) => !p.startsWith(root))).toEqual([]);
  });

  it('a config with mistakes or with a circle does not take the answer away', async () => {
    const options = [[], 'x', 5, null, { paths: [] }, { paths: 'x' }, { paths: null }, { paths: { k: 'x', l: [5] } }];
    const configs: unknown[] = [
      ...[{}, 'a', 5, true, null, [null, 5, 'a', { path: 5 }, {}]].map((references) => ({ references })),
      ...[{}, 5, null, [null, 5, {}], './none.json'].map((x) => ({ extends: x })),
      ...options.map((compilerOptions) => ({ compilerOptions })),
      [],
      'a',
      5,
      null,
    ];
    const files: Files = { ...exactPair };
    const add = (dir: string, text: string) => {
      files[`${dir}/tsconfig.json`] = text;
      files[`${dir}/u.ts`] = "import { a } from 'x';\na();\n";
    };
    configs.forEach((json, i) => add(`test/bad${i}`, JSON.stringify(json)));
    add('test/text', '{ oops');
    // Each of three configs names the other two: without an end to it the ways are twice as many at every step.
    const names = ['tsconfig', 'one', 'two'];
    const rest = (name: string) => names.filter((n) => n !== name).map((n) => `./${n}.json`);
    add('test/extends', '');
    add('test/refers', '');
    for (const n of names) {
      files[`test/extends/${n}.json`] = JSON.stringify({ extends: rest(n) });
      files[`test/refers/${n}.json`] = JSON.stringify({ references: rest(n).map((p) => ({ path: p })) });
    }
    const a = top(await mapped('alias-bad', files));
    expect(a.files.rows).toEqual(['src/pair.js — из файлов 2, мест 2']);
    expect(a.out).not.toContain('псевдоним');
  });

  it('two files whose long paths end alike are two rows', async () => {
    const end = `${'a-folder-with-a-long-name/'.repeat(8)}m.js`;
    const fn = 'function twin() {}\nmodule.exports = { twin };\n';
    const root = await mapped('long-twins', {
      [`one/${end}`]: fn,
      [`two/${end}`]: fn,
      'u.js': `const a = require('./one/${end}');\nconst b = require('./two/${end}');\na.twin();\nb.twin();\n`,
    });
    for (const args of [[], ['--short']]) {
      const a = top(root, ...args);
      for (const list of [a.files, a.functions]) {
        expect(list.total, args.join()).toBe(2);
        expect(list.rows, args.join()).toHaveLength(2);
        expect(
          list.rows.filter((r) => r.startsWith('one/')),
          list.rows.join('\n'),
        ).toHaveLength(1);
        expect(
          list.rows.filter((r) => r.startsWith('two/')),
          list.rows.join('\n'),
        ).toHaveLength(1);
        for (const r of list.rows) expect(r).toContain('a-folder-with-a-long-name/m.js');
      }
    }
    // The paths differ far from their start: the folder that differs stays, and what is before it is cut too.
    const deep = `src/${'deep-folder-name/'.repeat(7)}`;
    const far = await mapped('long-twins-far', {
      [`${deep}one/${end}`]: fn,
      [`${deep}two/${end}`]: fn,
      'u.js': `const a = require('./${deep}one/${end}');\nconst b = require('./${deep}two/${end}');\na.twin();\nb.twin();\n`,
    });
    const { files } = top(far);
    expect(files.rows).toHaveLength(2);
    for (const name of ['/one/…', '/two/…'])
      expect(files.rows.filter((r) => r.startsWith('…') && r.includes(name))).toHaveLength(1);
  });

  it('long paths that differ in several folders are all there, each with these folders', async () => {
    const end = `${'a-folder-with-a-long-name/'.repeat(8)}m.js`;
    const deep = 'deep-folder-name/'.repeat(9);
    const project = (paths: string[]): Files => ({
      ...Object.fromEntries(paths.map((p) => [p, 'function twin() {}\nmodule.exports = { twin };\n'])),
      'u.js': paths.map((p, i) => `const v${i} = require('./${p}');\nv${i}.twin();\n`).join(''),
    });
    const every = (...levels: string[][]) =>
      levels.reduce((all, level) => all.flatMap((a) => level.map((b) => `${a}${b}/`)), ['']).map((p) => p + end);
    const root = await mapped('long-four', project(every(['p', 'q'], [`${deep}one`, `${deep}two`])));
    for (const args of [[], ['--short']]) {
      const a = top(root, ...args);
      for (const { total, rows } of [a.files, a.functions]) {
        expect(total, args.join()).toBe(4);
        expect(rows, args.join()).toHaveLength(4);
        for (const [far, near] of [
          ['p/…', '/one/…'],
          ['p/…', '/two/…'],
          ['q/…', '/one/…'],
          ['q/…', '/two/…'],
        ])
          expect(
            rows.filter((r) => r.startsWith(far) && r.includes(near)),
            rows.join('\n'),
          ).toHaveLength(1);
      }
    }
    // The folders that differ do not fit into a line themselves: no place is lost, and the counts are right.
    const long = (x: string) => [`${x}-${'long-'.repeat(12)}1`, `${x}-${'long-'.repeat(12)}2`];
    const eight = top(await mapped('long-eight', project(every(long('a'), long('b'), long('c')))), '--short');
    expect([eight.files.rows.length, eight.files.total, eight.functions.total, eight.total]).toEqual([8, 8, 8, 16]);
    // Each row still tells which file it is about: the end of each of the three folders is there.
    for (const { rows } of [eight.files, eight.functions])
      expect(new Set(rows).size, rows.join('\n')).toBe(rows.length);
    // The same with folders a little longer than their share of the row, and with ones that differ at their beginning before a long name of a function.
    const near = (x: string) => ['1', '2'].map((n) => `${x}-${'long-'.repeat(7)}${n}`);
    const first = (x: string) => ['1', '2'].map((n) => `${n}${x}${'-long'.repeat(12)}`);
    const name = `twin${'WithALongName'.repeat(9)}`;
    const begin = Object.entries(project(every(first('a'), first('b'), first('c'))));
    const roots = [
      path.join(work, 'long-eight'),
      await mapped('long-near', project(every(near('a'), near('b'), ['same-'.repeat(8)], near('c')))),
      await mapped('long-first', Object.fromEntries(begin.map(([p, text]) => [p, text.replaceAll('twin', name)]))),
    ];
    for (const own of roots) {
      const full = top(own);
      expect(full.files.rows).toHaveLength(8);
      for (const { rows } of [full.files, full.functions])
        expect(new Set(rows).size, rows.join('\n')).toBe(rows.length);
    }
  });

  it('--short: an exact row and a "maybe" row of one line are two rows', async () => {
    const root = await mapped('one-line', {
      'src/box.js': 'class Box { static open() {} }\nmodule.exports = { Box };\n',
      'src/a.js': "const { Box } = require('./box');\nnew Box();\n",
      'src/b.js': 'x.open();\n',
    });
    expect(top(root).functions.rows).toHaveLength(2);
    expect(top(root, '--short').functions.rows).toEqual(['src/box.js:1', 'src/box.js:1 возможно']);
  });

  it('the help says which references are not in the map', () => {
    const { out } = code(root, '--help');
    for (const x of [
      'require',
      "import './x'",
      'export … from',
      'import *',
      '@/',
      'const f = memo(…)',
      'jquery',
      'vite',
      'baseUrl',
      '@org/tsconfig',
      'str_contains',
    ])
      expect(out).toContain(x);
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
      // The same called from a test.
      { 'one/b.js': js, 'two/b.js': js, 'none/b.js': 'function hide() {}\n', 'tests/c.js': 'show(1);\nshow(2);\n' },
    ] as Files[]) {
      const own = await mapped(`twins-${Object.keys(files)[0].replace(/\W/g, '-')}`, files);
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
