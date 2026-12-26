// CSS and HTML in the code map: `kermach code find` names the file and the line where a class, an id or a variable is declared,
// and the places in HTML where the class or the id stands.
// A small site is written to a temporary folder, its map is built by the real builder and the built CLI reads it
// (`pnpm run build` before the tests); an old map and files that come later go through the real map process.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vite-plus/test';

const require = createRequire(import.meta.url);
const guard = require('../guard.cjs');
const ROOT = path.join(import.meta.dirname, '..', '..');
const CLI = path.join(ROOT, 'dist', 'bin', 'kermach.cjs');
const CODEMAP = path.join(ROOT, 'plugins', 'roadmap', 'codemap');
const VENDOR = path.join(CODEMAP, 'vendor');
const cm = require(path.join(CODEMAP, 'index.js'));

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-web-'));
afterAll(() => fs.rmSync(work, { recursive: true, force: true }));
const mapFile = (root: string) => path.join(root, '.kermach', 'codemap', 'map.jsonl');

function write(root: string, files: Record<string, string>) {
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), text);
  }
}

/** A project folder with these files, and a map of them. */
async function mapped(name: string, files: Record<string, string>): Promise<string> {
  const root = path.join(work, name);
  fs.mkdirSync(path.dirname(mapFile(root)), { recursive: true });
  write(root, files);
  cm.writeMap(mapFile(root), await cm.build(root));
  return root;
}

/** `kermach code …` in the folder, in a clean environment. */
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
  return { status: r.status, out: r.stdout, err: r.stderr, lines: r.stdout.split('\n').map((l) => l.trim()) };
}
type Answer = ReturnType<typeof code>;

/** The rows of an answer that are declarations of CSS: "file:line name". */
const styles = (a: Answer) =>
  a.lines.flatMap((l) => {
    const m = /^(\S+?):(\d+)(?:-\d+)? css-(?:class|id|var) (\S+)/.exec(l);
    return m ? [`${m[1]}:${m[2]} ${m[3]}`] : [];
  });
/** The line about style sheets that are not in the map. */
const left = (a: Answer) => a.lines.filter((l) => l.startsWith('стили не в карте кода'));
/** An answer without what differs from run to run: the line with the date of the map and the time. */
const body = (a: Answer) => a.lines.filter((l) => !l.startsWith('карта от ')).join('\n');

/** What the map holds of one style sheet: "line name", in order. */
async function declared(name: string, text: string): Promise<string[]> {
  const root = await mapped(name, { 'a.css': text });
  const map = cm.readMap(mapFile(root));
  expect(map.files, text).toHaveLength(1);
  return map.files[0].symbols.map((s: any) => `${s.start} ${s.name}`).sort();
}

// The sample marks its own declarations: `/*> .a #b --c */` names what is declared on that line, a line without a mark declares nothing.
// Here is what the ready grammar loses or makes up when it reads such a sheet as it is: values with braces, empty values, letters that
// are not Latin, filters of old browsers, a brace inside a string, conditions of @container.
const SAMPLE = `@charset "utf-8";
@import url("other.css") layer(base);
/* .comment { --comment: 1 } #comment {} */
:root {
  --brand: #ff0044; /*> --brand */
  --empty:; /*> --empty */
  --blank: ; /*> --blank */
  --object: { a: b; --fake: 1; .fake { c: d } }; /*> --object */
  --list: [1, 2]; /*> --list */
  --sum: calc(1px + var(--used-only)); /*> --sum */
  --text: "} .fake { --fake: 1"; /*> --text */
  --Upper_Case-2: x !important; /*> --Upper_Case-2 */
  --акцент: red; /*> --акцент */
  --last: 1 /*> --last */
}
.btn { color: var(--brand); } /*> .btn */
.btn:hover, /*> .btn */
.card > .btn.big, /*> .card .big */
#main .title::before { /*> #main .title */
  content: ".fake { }";
  background: url(data:image/png;base64,.fake#fake{});
  background: url("a.png#fake") no-repeat;
  color: #abc;
}
.old { /*> .old */
  *zoom: 1;
  filter: progid:DXImageTransform.Microsoft.gradient(startColorstr='#111', endColorstr='#222');
  _height: 1.5em;
}
.after-old { margin: -.5em .25em } /*> .after-old */
.кнопка, .größe { color: red } /*> .кнопка .größe */
.md\\:flex, .w-1\\/2, .\\31 0, .top-\\[3px\\], .a\\.b { color: red } /*> .md:flex .w-1/2 .10 .top-[3px] .a.b */
.b_e-m__x--y, .-minus, .--two, ._under { color: red } /*> .b_e-m__x--y .-minus .--two ._under */
:not(.hidden):is(.one, #two .three) { color: red } /*> .hidden .one #two .three */
li:nth-child(2n + 1 of .nth), a[href$='.fake'], [data-x=".fake"], *|*.space { color: red } /*> .nth .space */
.p+.q,.r~.s,.t>.u{color:red} /*> .p .q .r .s .t .u */
:host(.dark) .in, ::slotted(.slot) { color: red } /*> .dark .in .slot */
.box { /*> .box */
  &.open { color: red } /*> .open */
  .theme & { color: red } /*> .theme */
  & > .child { color: red } /*> .child */
  .plain { --deep: 1; color: red } /*> .plain --deep */
  &:hover { color: red }
  @media (hover) { .hovered & { color: red } --in-media: 2; } /*> .hovered --in-media */
  @apply font-bold fake.fake;
  color: red;
}
@nest .nested & { color: red } /*> .nested */
.outer { @nest & > .nest-in { color: red } } /*> .outer .nest-in */
.outer-2 { @at-root .at-root { color: red } } /*> .outer-2 .at-root */
@media screen and (max-width: 10.5px) { .media { color: red } } /*> .media */
@supports (display: grid) and (not (--fake: 1)) { .supports { color: red } } /*> .supports */
@container card (min-width: 1px) { .container { color: red } } /*> .container */
@layer base.fake { .layer { color: red } } /*> .layer */
@layer one, two.fake;
@custom-media --narrow (max-width: 30em);
@scope (.scope) to (.limit) { .scoped { color: red } } /*> .scope .limit .scoped */
@starting-style { .start { color: red } } /*> .start */
@property --angle { /*> --angle */
  syntax: '<angle>';
  inherits: false;
}
@font-face { font-family: x; src: url(x.woff#fake) }
@keyframes spin { from { --turn: 0 } 50.5% { color: red } to { color: red } } /*> --turn */
@page :first { margin: 1cm }
.a-1 { color: red }; /*> .a-1 */
.a-2 { color: red } /*> .a-2 */
} .a-3 { color: red } /*> .a-3 */
<!-- .a-4 { color: red } --> /*> .a-4 */
.twice, .wrap .twice, .twice:focus { color: red } /*> .twice .wrap */
.unclosed { color: red; --never: 1 /*> .unclosed --never */
`;

/** "line name" for the marks of a sheet. */
const marks = (text: string) =>
  text.split('\n').flatMap((l, i) => {
    const m = /\/\*> (.*?) \*\//.exec(l);
    return m ? m[1]!.split(' ').map((name) => `${i + 1} ${name}`) : [];
  });

describe('kermach code, classes, ids and variables of CSS', { timeout: 120000 }, () => {
  let root = '';
  beforeAll(async () => {
    root = await mapped('sample', { 'site/app.css': SAMPLE });
  }, 120000);

  it('the map holds each declaration with its line, and nothing else', () => {
    const map = cm.readMap(mapFile(root));
    expect(map.head.skipped).toEqual({ big: [], minified: [], links: [], failed: [] });
    expect(map.head.other).toEqual([]);
    const got = map.files[0].symbols.map((s: any) => `${s.start} ${s.name}`);
    expect(got.sort()).toEqual(marks(SAMPLE).sort());
    // A key does not repeat in one file.
    const ids = map.files[0].symbols.map((s: any) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('a class, an id and a variable are found by name, with the sign and without it', () => {
    const all = marks(SAMPLE);
    for (const name of [
      '.btn',
      '#main',
      '--brand',
      '--deep',
      '.кнопка',
      '.md:flex',
      '.10',
      '.a.b',
      '.child',
      '--angle',
      '.unclosed',
    ]) {
      const want = all.filter((m) => m.endsWith(` ${name}`)).map((m) => `site/app.css:${m}`);
      expect(want.length, name).toBeGreaterThan(0);
      for (const asked of [name, name.replace(/^(?:[.#]|--)/, '')]) {
        const a = code(root, 'find', '--', asked);
        expect(a.status, `${asked}: ${a.out}${a.err}`).toBe(0);
        expect(styles(a).sort(), asked).toEqual(want.sort());
      }
    }
    // As the style sheet writes it.
    expect(styles(code(root, 'find', '.md\\:flex'))).toHaveLength(1);
    // Another sign, another letter case or a part of the name is another name.
    for (const no of [
      '#btn',
      '.main',
      '--btn',
      '.BTN',
      '.b_e-m',
      '.fake',
      '#fake',
      '--fake',
      '--used-only',
      '.comment',
    ]) {
      expect(styles(code(root, 'find', '--', no)), no).toEqual([]);
    }
  });

  it('the answer names the lines, the kind and the selector; the rule of the class itself is first', async () => {
    const r = await mapped('order', {
      'a.css': '.btn .icon { color: red }\n.card .btn { color: red }\n.x:not(.btn) { color: red }\n',
      'b.css':
        '.btn:hover { color: red }\n.btn {\n  color: red;\n}\n:root { --gap: 4px }\n#top { color: red }\n.a,\n.long\n  .btn { color: red }\n',
    });
    const a = code(r, 'find', '.btn');
    expect(a.lines.slice(0, 7)).toEqual([
      'b.css:2-4 css-class .btn',
      'a.css:2 css-class .btn — .card .btn',
      'b.css:1 css-class .btn — .btn:hover',
      'b.css:9 css-class .btn — .long .btn',
      'a.css:1 css-class .btn — .btn .icon',
      'a.css:3 css-class .btn — .x:not(.btn)',
      'показано 6 из 6',
    ]);
    expect(code(r, 'find', '.btn', '--short').lines.slice(0, 2)).toEqual(['b.css:2', 'a.css:2']);
    expect(code(r, 'find', '.btn', '--count').lines[0]).toBe('показано 0 из 6 (только счёт)');
    expect(code(r, 'find', '--', '--gap').lines[0]).toBe('b.css:5 css-var --gap — 4px');
    expect(code(r, 'find', '#top').lines[0]).toBe('b.css:6 css-id #top');
  });

  it('--in: the folder of the declarations; outside it they are counted', async () => {
    const r = await mapped('in', {
      'one/a.css': '.btn { color: red }\n',
      'two/b.css': '.btn { color: red }\n.only { color: red }\n',
    });
    expect(styles(code(r, 'find', '.btn', '--in', 'two'))).toEqual(['two/b.css:1 .btn']);
    const no = code(r, 'find', '.only', '--in', 'one');
    expect(no.status, no.out).toBe(6);
    expect(no.out).toContain('в папке one объявления «.only» нет (вне неё: 1)');
  });

  it('sheets with a byte order mark, with CRLF, and with next to nothing in them', async () => {
    expect(await declared('bom', '\ufeff.btn { color: red }\n')).toEqual(['1 .btn']);
    expect(await declared('crlf', '/* a\r\n b */\r\n.btn,\r\n.big {\r\n  --x: 1;\r\n}\r\n')).toEqual([
      '3 .btn',
      '4 .big',
      '5 --x',
    ]);
    for (const [i, text] of ['', '/* only a comment', '\n', '}', '"', '.', '--', '--:', '@', '\\', '{'].entries()) {
      expect(await declared(`tiny-${i}`, text), text).toEqual([]);
    }
  });

  it('a damaged rule does not hide itself or the ones after it', async () => {
    const damaged = [
      '.x { color: "red\n}',
      '.x { width: calc(1px }',
      '.x, { color: red }',
      ', .x { color: red }',
      '.x > { color: red }',
      '.x ? .y { color: red }',
      '.x:not( { color: red }',
      '.x { color red }',
      '.x { { } }',
      '{ } .x { }',
      '.x { color: red;; ; }',
      '---\ntitle: a page\n---\n.x { color: red }',
      '// .x\n.x { color: red }',
      '.x { &-tail { color: red } }',
      '.x { color: {{ value }}; }',
      '.x { --a: }',
      '.x { @media { } }',
    ];
    for (const [i, bad] of damaged.entries()) {
      const at = bad.split('\n').length + 1;
      const got = await declared(`damaged-${i}`, `${bad}\n.next { --v: 1 }\n`);
      expect(got, bad).toEqual(expect.arrayContaining([`${at} --v`, `${at} .next`]));
      expect(
        got.some((x) => x.endsWith(' .x')),
        bad,
      ).toBe(true);
    }
  });

  it('a large sheet takes time by its size, not by the square of it', async () => {
    const rules = (n: number) =>
      Array.from({ length: n }, (_, i) => `.c${i} .d${i}:hover {\n  color: red;\n  --v${i}: 1;\n}\n`).join('');
    const ps = await cm.openParser();
    await ps.ready('css');
    const took = (n: number) => {
      const text = rules(n);
      expect(text.length).toBeLessThan(cm.MAX_BYTES);
      let best = Infinity;
      for (let i = 0; i < 3; i++) {
        const t = performance.now();
        expect(cm.extract(ps, 'css', text).symbols).toHaveLength(n * 3);
        best = Math.min(best, performance.now() - t);
      }
      return best;
    };
    took(200);
    const small = took(1500);
    expect(took(15000) / small).toBeLessThan(30);
    ps.close();
  });
});

const JS = {
  'src/a.js': `function open(x) {
  return x;
}
function close() {
  return open(1);
}
function toggle() {
  open(document.querySelector('.panel'));
  const hidden = '.panel';
  return close(hidden);
}
module.exports = { open, close, toggle };
`,
  'src/b.js': `const { open } = require('./a');
import sheet from './look.css';
const btn = 1;
function main() {
  open(2);
  sheet.open();
  sheet.main();
  sheet.close(btn);
}
`,
  'lib/c.py': 'LIMIT = 5\ndef render(x):\n    return LIMIT\nrender(1)\n',
  'lib/d.php': '<?php\nfunction title($x) { return $x; }\ntitle(1);\n',
  'lib/src/lib.rs': 'fn body() {}\nfn go() {\n    body();\n}\n',
};
/** Styles with the names of that code. */
const NAMESAKES = {
  'src/look.css':
    '.open { color: red }\n#close { color: red }\n.toggle.main { --open: 1 }\n.panel .hidden { color: red }\n',
  'lib/look.css': '.render .title { --LIMIT: 1 }\n#body .go, .close { color: red }\n',
};

describe('kermach code, the other languages beside CSS', { timeout: 120000 }, () => {
  let plain = '';
  let both = '';
  beforeAll(async () => {
    plain = await mapped('no-styles', JS);
    both = await mapped('styles', { ...JS, ...NAMESAKES });
  }, 120000);

  it('the records of the map are the same', () => {
    const of = (r: string) =>
      cm
        .readMap(mapFile(r))
        .files.filter((f: any) => f.lang !== 'css')
        .map((f: any) => ({ ...f, mtime: 0 }));
    expect(of(both)).toEqual(of(plain));
    expect(cm.readMap(mapFile(both)).files).toHaveLength(7);
  });

  it('a name of the code is answered by the code alone, letter for letter as without styles', () => {
    for (const name of ['open', 'close', 'toggle', 'main', 'render', 'LIMIT', 'title', 'body', 'go']) {
      for (const cmd of ['find', 'callers', 'calls']) {
        for (const more of [[], ['--short'], ['--count'], ['--in', 'src'], ['--in', 'lib']]) {
          const args = [cmd, name, ...more];
          const want = code(plain, ...args);
          const got = code(both, ...args);
          // The code of lib does not declare this name and the styles of lib do: the answer says so, nothing else in it changes.
          if (args.join(' ') === 'find close --in lib') {
            const hint =
              'в стилях (CSS) в папке lib есть .close (lib/look.css:2) — спросите со знаком: kermach code find ".close"';
            expect(got.lines).toContain(hint);
            expect(body(got).replace(`${hint}\n`, '').replace('«close» в коде нет', '«close» нет')).toBe(body(want));
          } else expect(body(got), args.join(' ')).toBe(body(want));
          expect(got.status, args.join(' ')).toBe(want.status);
        }
      }
    }
  }, 240000);

  it('a folder whose styles have the name and whose code does not: the answer says how to ask', async () => {
    const r = await mapped('sign', {
      'js/a.js': 'function main() {}\nfunction gap() {}\nfunction alone() {}\n',
      'css/app.css': '.main { color: red }\n#main .main { color: red }\n.x { --gap: 1px }\n',
      'both/b.js': 'main();\n',
      'both/b.css': '.main { color: red }\n',
    });
    const a = code(r, 'find', 'main', '--in', 'css');
    expect(a.status, a.out).toBe(6);
    expect(a.out).toContain('в папке css объявления «main» в коде нет (вне неё: 1)');
    expect(a.lines).toContain(
      'в стилях (CSS) в папке css есть .main (css/app.css:1) — спросите со знаком: kermach code find ".main"; ещё #main (css/app.css:2)',
    );
    expect(code(r, 'find', 'gap', '--in', 'css').out).toContain(
      'есть --gap (css/app.css:3) — спросите со знаком: kermach code find -- "--gap"',
    );
    // The folder has lines of code with the name.
    const b = code(r, 'find', 'main', '--in', 'both');
    expect(b.status, b.out).toBe(0);
    expect(b.out).toContain('объявления «main» в коде в папке both нет (вне неё: 1)');
    expect(b.out).toContain('в стилях (CSS) в папке both есть .main (both/b.css:1) — спросите');
    expect(styles(b)).toEqual([]);
    // Nothing to add: no such class there, or the name is answered.
    for (const args of [['alone', '--in', 'css'], ['main'], ['main', '--in', 'js'], ['.main', '--in', 'js']]) {
      expect(code(r, 'find', ...args).out, args.join(' ')).not.toContain('спросите со знаком');
    }
  });

  // Names that the code has and the map does not keep: parameters, local variables, fields, a function given as an argument, an export by a pattern.
  const LOCAL = {
    'src/local.js': `each(function ready() { return 1; });
function run(done, opts) {
  let muted = opts.bg;
  return done(muted);
}
export const { theme } = settings;
${Array.from({ length: 20 }, (_, i) => `use(need, ${i});\n`).join('')}`,
    'lib/local.py': 'class Page:\n    def __init__(self):\n        self.pane = sorted([], key=lambda row: row)\n',
    'lib/local.rs': 'struct Size { width: u8 }\nfn paint() {\n    let shade = |tone: u8| tone;\n    shade(1);\n}\n',
  };
  const LOCAL_NAMES = [
    'ready',
    'done',
    'opts',
    'muted',
    'bg',
    'theme',
    'need',
    'pane',
    'row',
    'width',
    'shade',
    'tone',
  ];

  it('a name that the code has and does not declare: the same answer as without styles, and one line about them', async () => {
    const signed = LOCAL_NAMES.map((n, i) => `${['.', '#', '--'][i % 3]}${n}`);
    const sheet = signed.map((n) => (n.startsWith('--') ? `.x { ${n}: 1 }\n` : `${n} { top: 0 }\n`)).join('');
    // Many rules of one class: they do not take the room of the code.
    const many = '.need { top: 0 }\n'.repeat(30);
    const bare = await mapped('local', LOCAL);
    const r = await mapped('local-styles', { ...LOCAL, 'src/look.css': `${sheet}${many}` });
    for (const [i, name] of LOCAL_NAMES.entries()) {
      const css = signed[i]!;
      const as = `kermach code find ${css.startsWith('--') ? '-- ' : ''}"${css}"`;
      for (const cmd of ['find', 'callers', 'calls']) {
        for (const more of [[], ['--short'], ['--count'], ['--in', 'src'], ['--in', 'lib']]) {
          const args = [cmd, name, ...more];
          const want = code(bare, ...args);
          const got = code(r, ...args);
          const inside = cmd === 'find' && more[1] === 'src';
          // The code of the folder does not have the name and its styles do: they are the answer.
          if (inside && want.status === 6) {
            expect(got.out, args.join(' ')).toContain(`src/look.css:${i + 1} css-`);
            continue;
          }
          const hints = got.lines.filter((l) => l.startsWith('в стилях (CSS)'));
          expect(hints, args.join(' ')).toHaveLength(1);
          expect(hints[0]).toBe(
            `в стилях (CSS)${inside ? ' в папке src' : ''} есть ${css} (src/look.css:${i + 1}) — спросите со знаком: ${as}`,
          );
          const rest = body(got)
            .replace(`${hints[0]}\n`, '')
            .replace(`объявления «${name}» в коде нет`, `объявления «${name}» в карте нет`);
          expect(rest, args.join(' ')).toBe(body(want));
          expect(got.status, args.join(' ')).toBe(want.status);
        }
      }
    }
    expect(code(r, 'find', 'need').out).toContain('показано 15 из 20');
    // The command of that line does find the class.
    expect(styles(code(r, 'find', '.ready'))).toEqual(['src/look.css:1 .ready']);
  }, 240000);

  it('a name that neither the code nor a style sheet declares: the lines of the code are as without styles', async () => {
    const bare = await mapped('local-2', LOCAL);
    const r = await mapped('local-2-styles', { ...LOCAL, 'src/look.css': '.other { top: 0 }\n' });
    for (const name of LOCAL_NAMES) {
      for (const cmd of ['find', 'callers', 'calls']) {
        expect(body(code(r, cmd, name)), `${cmd} ${name}`).toBe(body(code(bare, cmd, name)));
      }
    }
  });

  it('a name that only styles have is answered by its rules without the sign too', async () => {
    const r = await mapped('only-styles', {
      ...LOCAL,
      'src/look.css': '.lonely { top: 0 }\n',
      'lib/look.css': '.x {}\n',
    });
    expect(styles(code(r, 'find', 'lonely'))).toEqual(['src/look.css:1 .lonely']);
    const no = code(r, 'find', 'lonely', '--in', 'lib');
    expect(no.status, no.out).toBe(6);
    expect(no.out).toContain('в стилях (CSS) есть .lonely (src/look.css:1) — спросите со знаком');
  });

  it('a folder with nothing but styles has no calls, and the answer says so', async () => {
    const r = await mapped('css-folder', { ...JS, 'css/app.css': '.btn { top: 0 }\n' });
    for (const args of [['callers', 'open'], ['calls', 'open'], ['top']]) {
      const a = code(r, ...args, '--in', 'css');
      expect(a.status, a.out).toBe(6);
      expect(a.out, args.join(' ')).toContain('в папке css нет файлов кода, только стили (CSS)');
    }
    expect(code(r, 'callers', '.btn', '--in', 'css').out).toContain('это имя из CSS');
  });

  it('a copy of a folder is proposed as before, whatever styles the two folders have', async () => {
    const files: Record<string, string> = {};
    for (let i = 0; i < 12; i++) for (const d of ['src', 'other']) files[`${d}/f${i}.js`] = `function f${i}() {}\n`;
    const bare = code(await mapped('copy', files), 'find', 'f1');
    expect(bare.out).toContain('похоже на пробы, копии или сборки: src (файлов 12, как в other)');
    for (let i = 0; i < 14; i++) for (const d of ['src', 'other']) files[`${d}/s${i}.css`] = `.${d}-${i} { top: 0 }\n`;
    const r = await mapped('copy-styles', files);
    expect(body(code(r, 'find', 'f1'))).toBe(body(bare));
    expect(code(r, 'skip').out).toContain('src — файлов 12, из них 12 такие же, как в other');
  });

  it('top does not count styles', () => {
    for (const more of [[], ['--short'], ['--in', 'src']]) {
      expect(body(code(both, 'top', ...more))).toBe(body(code(plain, 'top', ...more)));
    }
  });

  it('words: the places in the code stay as they are, the ones in styles are said in one line', () => {
    for (const cmd of ['words', 'meaning']) {
      const got = code(both, cmd, 'open');
      const note = got.lines.filter((l) => l.startsWith('в стилях (CSS)'));
      expect(note).toEqual([
        'в стилях (CSS) мест по этим словам 2, первые: src/look.css:1 .open, src/look.css:3 --open',
      ]);
      expect(body(got).replace(`${note[0]}\n`, '')).toBe(body(code(plain, cmd, 'open')));
    }
  });

  it('words that the code does not have are looked for in styles', () => {
    const a = code(both, 'words', 'color');
    expect(a.status, a.out).toBe(0);
    expect(a.out).toMatch(/^src\/look\.css:1 css-class \.open /m);
    expect(code(both, 'words', 'nowhere').status).toBe(6);
  });

  it('a class that the code only mentions: its declaration and the lines of the code', () => {
    const a = code(both, 'find', '.panel');
    expect(a.status, a.err).toBe(0);
    expect(styles(a)).toEqual(['src/look.css:4 .panel']);
    expect(a.out).toContain("src/a.js:8  open(document.querySelector('.panel'));");
    expect(a.out).toContain("src/a.js:9  const hidden = '.panel';");
    // With its sign a name of the code is a name of CSS.
    expect(styles(code(both, 'find', '.open'))).toEqual(['src/look.css:1 .open']);
    expect(code(both, 'find', '.open').out).not.toContain('function');
  });

  it('a name that is not declared is still found by the text: in the code as before, in styles too', async () => {
    expect(code(both, 'find', 'btn').lines[0]).toBe('src/b.js:3 const btn');
    const r = await mapped('text', {
      'a.js': "play('fade-in');\n",
      'a.css':
        '@keyframes fade-in { to { color: red } }\n@keyframes slide { to { color: red } }\n.slide-in { color: red }\n',
    });
    const a = code(r, 'find', 'slide');
    expect(a.status, a.out).toBe(0);
    expect(a.out).toContain('a.css:2  @keyframes slide');
    expect(a.out).not.toContain('a.css:3');
    const b = code(r, 'find', 'fade-in');
    expect(b.out).toContain("a.js:1  play('fade-in');");
    expect(b.out).toContain('в стилях (CSS) строк с этим именем 1, первая: a.css:1');
  });

  it('callers and calls do not say "nobody" of a class: the map does not know who uses it', () => {
    for (const cmd of ['callers', 'calls']) {
      for (const name of ['.panel', '#close']) {
        const a = code(both, cmd, name);
        expect(a.status, a.out).toBe(6);
        expect(a.out).not.toContain('никто не вызывает');
        expect(a.out).toContain('это имя из CSS');
        expect(a.out).toContain('kermach code find');
      }
      const b = code(both, cmd, 'panel');
      expect(b.status, b.out).toBe(6);
      expect(b.out).not.toContain('никто не вызывает');
      expect(b.out).toContain('есть .panel (src/look.css:4) — спросите со знаком: kermach code find ".panel"');
    }
  });
});

/** The rows of an answer that are places in HTML: "file:line name". */
const stands = (a: Answer) =>
  a.lines.flatMap((l) => {
    const m = /^(\S+?):(\d+) html-(?:class|id) (\S+)/.exec(l);
    return m ? [`${m[1]}:${m[2]} ${m[3]}`] : [];
  });
/** The line about pages that are not in the map or not whole there. */
const leftPages = (a: Answer) => a.lines.filter((l) => l.startsWith('HTML не в карте кода'));
/** The line about scripts inside pages. */
const inlined = (a: Answer) => a.lines.filter((l) => l.startsWith('скрипты внутри HTML'));

/** What the map holds of one page: "line name" for the places, and the same for the rules of its <style>. */
async function page(name: string, text: string): Promise<{ uses: string[]; rules: string[]; rec: any }> {
  const root = await mapped(name, { 'a.html': text });
  const map = cm.readMap(mapFile(root));
  expect(map.files, text).toHaveLength(1);
  const rec = map.files[0];
  const uses = (rec.uses || []).flatMap(([n, ...at]: any[]) => at.map((l: number) => `${l} ${n}`));
  return { uses: uses.sort(), rules: rec.symbols.map((s: any) => `${s.start} ${s.name}`).sort(), rec };
}

// `<!--> .a #b -->` names the classes and ids that stand on that line, `<!--: .a -->` the rules declared on it; a line without a mark has none.
const PAGE = `<!DOCTYPE html>
<html class="no-js" lang="en"> <!--> .no-js -->
<head>
<title>A page <b class="fake">about</b> .fake</title>
<link rel="stylesheet" href="app.css">
<!-- <p class="fake" id="fake"> -->
<script>
  document.body.innerHTML = '<b class="fake">' + "</b>";
</script>
</head>
<body id="top" CLASS='page  wide'> <!--> #top .page .wide -->
<a class=btn href=/a/b>x</a><a id=go class="btn btn"/> <!--> .btn #go -->
<p title="a class='fake' > b" data-class="fake" class = "lead">class="fake"</p> <!--> .lead -->
<img alt="socks "BEST" 40 - 45" class="photo" src=x> <!--> .photo -->
<img alt="a"" class="after-quote"> <a =x "y" class="after-junk"> <!--> .after-quote .after-junk -->
<i class="md:flex w-1/2 [&amp;>p]:mt-0 a&#46;b кнопка"></i> <!--> .md:flex .w-1/2 [&>p]:mt-0 .a.b .кнопка -->
<i class></i><i class=""></i><i class=" "></i><i id=""></i>
<i id="two words"></i><i class="first" class="fake"></i> <!--> .first -->
<textarea name="t"><b class="fake"></textarea><b class="after-text"></b> <!--> .after-text -->
<template><b class="in-template"></b></template><noscript><b class="in-noscript"></b></noscript> <!--> .in-template .in-noscript -->
<svg><g id="layer"><path class="line"/></g></svg><my-tag class="own" :class="{ fake: 1 }" [class.fake]="x"> <!--> #layer .line .own -->
a < b <b class="less"> </nothing> <!--> .less -->
<script>if(1<a&&a<b)go()</script><b class="after-script"></b><script></script><i id="next"></i> <!--> .after-script #next -->
</body>
</html>
`;
const pageMarks = (text: string) =>
  text.split('\n').flatMap((l, i) => {
    const m = /<!--> (.*?) -->/.exec(l);
    return m ? m[1]!.split(' ').map((name) => `${i + 1} ${/^[.#]/.test(name) ? '' : '.'}${name}`) : [];
  });

describe('kermach code, classes and ids in HTML', { timeout: 120000 }, () => {
  it('the map holds each place with its line, and nothing else', async () => {
    const got = await page('page', PAGE);
    expect(got.uses).toEqual(pageMarks(PAGE).sort());
    expect(got.rules).toEqual([]);
  });

  it('a class is found with its rule in CSS and its places in HTML', async () => {
    const r = await mapped('site', {
      'css/app.css': '.btn {\n  color: red;\n}\n.card .btn { color: red }\n#main { top: 0 }\n',
      'index.html': '<main id="main">\n  <a class="btn big" href="#">Go</a>\n</main>\n',
      'pages/about.htm': '<p>\n<a\n  href="#"\n  class="big\n    btn">Go</a>\n',
    });
    expect(cm.readMap(mapFile(r)).head.other).toEqual([]);
    const a = code(r, 'find', '.btn');
    expect(a.status, a.out + a.err).toBe(0);
    expect(a.lines.slice(0, 7)).toEqual([
      '== объявлено в стилях (CSS) — всего 2',
      'css/app.css:1-3 css-class .btn',
      'css/app.css:4 css-class .btn — .card .btn',
      '== стоит в HTML — всего 2, файлов 2',
      'index.html:2 html-class .btn — <a class="btn big" href="#">Go</a>',
      'pages/about.htm:5 html-class .btn — btn">Go</a>',
      'показано 4 из 4',
    ]);
    // Nothing else has this name, so it is found without the sign too.
    expect(body(code(r, 'find', 'btn'))).toBe(body(a));
    const id = code(r, 'find', '#main');
    expect(id.lines.slice(0, 4)).toEqual([
      '== объявлено в стилях (CSS) — всего 1',
      'css/app.css:5 css-id #main',
      '== стоит в HTML — всего 1, файлов 1',
      'index.html:1 html-id #main — <main id="main">',
    ]);
    expect(code(r, 'find', '.btn', '--short').lines.filter((l) => /^\S+:\d+$/.test(l))).toEqual([
      'css/app.css:1',
      'css/app.css:4',
      'index.html:2',
      'pages/about.htm:5',
    ]);
    expect(code(r, 'find', '.btn', '--count').lines[0]).toBe('показано 0 из 4 (только счёт)');
    // Another sign, another letter case or a part of the name is another name.
    for (const no of ['#btn', '.main', '.BTN', '.bt', '.href']) expect(stands(code(r, 'find', no)), no).toEqual([]);
  });

  it('a name as a style sheet writes it, with escaped characters, meets the one in HTML', async () => {
    const r = await mapped('escaped', {
      'a.css': '.md\\:flex, .\\[\\&\\>p\\]\\:mt-0 { color: red }\n',
      'a.html': '<i class="md:flex [&amp;>p]:mt-0">\n',
    });
    for (const asked of ['.md:flex', '.md\\:flex', '.[&>p]:mt-0']) {
      const a = code(r, 'find', asked);
      expect(styles(a), asked).toHaveLength(1);
      expect(stands(a), asked).toHaveLength(1);
    }
  });

  it('the rules of <style> inside a page are rules of CSS with the lines of the page', async () => {
    const text = `<head><style>.one { color: red } .two {
  color: red;
} </style>
<style type="text/css" media="print">
  .three .four { --gap: 1px }
</style><style type="text/less">.fake { .fake; }</style>
</head><b class="one">
`;
    const got = await page('style', text);
    expect(got.rules).toEqual(['1 .one', '1 .two', '5 --gap', '5 .four', '5 .three']);
    expect(got.uses).toEqual(['7 .one']);
    const ids = got.rec.symbols.map((s: any) => s.id);
    expect(ids.slice(0, 2)).toEqual(['1:34', '1:14']);
    const r = path.join(work, 'style');
    const a = code(r, 'find', '.one');
    expect(styles(a)).toEqual(['a.html:1 .one']);
    expect(stands(a)).toEqual(['a.html:7 .one']);
    expect(code(r, 'find', '.two').lines[0]).toBe('a.html:1-3 css-class .two');
  });

  it('templates: whole names are found, pieces of names are not made up', async () => {
    for (const [i, [text, names]] of (
      [
        ['<b class="btn {% if a > 1 %}on{% else %}off{% endif %} last">', '.btn .last .off .on'],
        ['<b class="btn{% if a %} on{% endif %}">', '.btn .on'],
        ['<b class="btn-{% if a %}on{% endif %} x">', '.x'],
        ['<b class="{{#if a}}on{{/if}} {{ b }} c-{{ d }} {{e}}-f x">', '.on .x'],
        ['<b class="row-{% cycle "odd" "even" %} x">', '.x'],
        ['<b class="<?php echo $a ? "q" : ""; ?> x <?php if ($b > 2) { ?>y<?php } ?>">', '.x .y'],
        ['<b class="<%= f("a > b") %> x <% if (a) { %>y<% } else { %>z<% } %>">', '.x .y .z'],
        ['<b {% if a %}class="t"{% else %}class="u"{% endif %} id="i-{{ n }}">', '.t .u'],
        ['<b <?php if ($a > 1) echo "x"; ?> class="t" id="k">', '#k .t'],
        ['<b class={{ a }} id="k">', '#k'],
        ['<b class="${a} x">', '.x'],
        ['{# <b class="no"> #}{{!-- <b class="no"> --}}<b class="t">', '.t'],
        ['<code>{{</code><b class="t"></b><code>}}</code>', '.t'],
        ['<b class="t">{% <i class="u">', '.t .u'],
        ['<script type="text/x-handlebars"><b class="t {{a}}"></b></script>', '.t'],
        ['<script type="text/template">\n<b class="t">\n<style>.r { top: 0 }</style></script>', '.t'],
      ] as const
    ).entries()) {
      const got = await page(`template-${i}`, text);
      expect(got.uses.map((x) => x.replace(/^\d+ /, '')).sort(), text).toEqual(names.split(' '));
    }
    const script = await page(
      'template-lines',
      '<p>\n<script type="text/template">\n<b class="t">\n<style>\n.r { top: 0 }</style></script>',
    );
    expect(script.uses).toEqual(['3 .t']);
    expect(script.rules).toEqual(['5 .r']);
  });

  it('signs of templates in a style, a script or a comment are not a tag that goes on below it', async () => {
    const note = '\n<b class="b">\n{# note #}\n<b class="c">';
    for (const [i, [text, names]] of (
      [
        // Compressed CSS writes the sign of a comment of Django: "{#".
        ['<style>@media print{#header{display:none}}</style>' + note, '.b .c'],
        ['<style>@media print{#a{top:0}}@media screen{#b{top:0}}</style>' + note, '.b .c'],
        ['<STYLE media="print">@media print{#header{top:0}}</STYLE >' + note, '.b .c'],
        ['<script>class A{#x=1}</script>' + note, '.b .c'],
        ['<script>var t={evaluate:"<%"}</script><b class="b"><script>var e="%>"</script><b class="c">', '.b .c'],
        ['<script>var r=/<?x/</script><b class="b"><script>var q=/\\/?>/</script><b class="c">', '.b .c'],
        ['<script>var s="{{!--"</script><b class="b">{{!-- note --}}<b class="c">', '.b .c'],
        ['<!-- {# --><b class="b">{# note #}<b class="c">', '.b .c'],
        ['<title>{# and <%</title><textarea>{#</textarea>' + note + '%>', '.b .c'],
        ['<code>{#</code>' + note, '.b .c'],
        ['<p title="<!-- a"><script>e="<%"</script><b class="b"><!-- %> --><b class="c">', '.b .c'],
        [
          '<b class="a"><?xml:namespace prefix = o /><b class="b"><script>var q=/\\/?>/</script><b class="c">',
          '.a .b .c',
        ],
        // The tags of templates stay what they are, in a script and around it.
        ['<script>{% if a %}f("{{ b }}"){% endif %}</script><b class="b {% if a %}c{% endif %}">', '.b .c'],
        ['{#\n<b class="no">\n<script>f()</script><style>.no{}</style>\n#}<b class="b">', '.b'],
        ['<%# <b class="no"><script></script> %><b class="b"><?php echo "</p><b class=no>"; ?>', '.b'],
        ['<script <% if a %>async<% end %> src="{% static "a.js" %}"></script><b class="b">', '.b'],
      ] as const
    ).entries()) {
      const got = await page(`template-sign-${i}`, text);
      expect(got.uses.map((x) => x.replace(/^\d+ /, '')).sort(), text).toEqual(names.split(' '));
    }
  });

  it('comments end where they end for a browser, and do not begin in a value', async () => {
    for (const [i, [text, names]] of (
      [
        ['<!--><b class="a"><!-- <b class="no"> --><b class="b">', '.a .b'],
        ['<!---><b class="a"><!-- <b class="no"> --><b class="b">', '.a .b'],
        ['<!-- <b class="no"> --!><b class="a"><!-- z --><b class="b">', '.a .b'],
        ['<!-- <!--><b class="a"><!-- <b class="no"> --><b class="b">', '.a .b'],
        ['<!--!> <b class="no"> --><b class="a">', '.a'],
        ['<script>s = "<!--"</script><!--><b class="a"><!-- z -->', '.a'],
        ['<b title="<!-- c" class="a"><b class="b"><!-- z --><b class="c">', '.a .b .c'],
        ["<b title = '<!-- c' class='a'><b class='b'><!-- <b class='no'> --><b class='c'>", '.a .b .c'],
      ] as const
    ).entries()) {
      const got = await page(`comment-${i}`, text);
      expect(got.uses.map((x) => x.replace(/^\d+ /, '')).sort(), text).toEqual(names.split(' '));
    }
  });

  it('pages with a byte order mark, with CRLF, and with next to nothing in them', async () => {
    expect((await page('page-bom', '\ufeff<b class="a">\r\n<b\r\nclass="b\r\nc">\r\n')).uses).toEqual([
      '1 .a',
      '3 .b',
      '4 .c',
    ]);
    const tiny = [
      '',
      '<',
      '<b',
      '<b class',
      '<b class=',
      '<b class="',
      '<!--',
      '<style>',
      '<script>',
      '</',
      '&',
      '{{',
      '<?',
    ];
    for (const [i, text] of tiny.entries()) {
      expect((await page(`page-tiny-${i}`, text)).uses, text).toEqual([]);
    }
    // A tag that is not closed does not hide the ones after it.
    expect((await page('page-open', '<b class="a"\n<i class="b">\n<i class="c\n')).uses).toEqual(['1 .a', '2 .b']);
  });

  it('a large page takes time by its size, not by the square of it', async () => {
    const ps = await cm.openParser();
    await ps.ready('html');
    const took = (text: string) => {
      expect(text.length).toBeLessThan(cm.MAX_BYTES);
      let best = Infinity;
      for (let i = 0; i < 3; i++) {
        const t = performance.now();
        cm.extract(ps, 'html', text);
        best = Math.min(best, performance.now() - t);
      }
      return best;
    };
    for (const [what, one] of [
      ['rows', (i: number) => `<div class="c${i} d"><p id="p${i}">text</p></div>\n`],
      ['tags that are not closed', (i: number) => `<div class="c${i}"><p>\n`],
      ['openings of templates', () => '{{ {% <? <% ${ {# <b class="a">\n'],
      ['broken quotes', () => `<b alt="a "b" c" title='x class="d" \n`],
      ['small styles', (i: number) => `<style>.s${i} { top: 0 }</style>\n`],
      ['comments that are not closed', () => '<!-- <b class="a">\n'],
      ['fields that are not closed', () => '<textarea><b class="a">\n'],
      ['signs of templates in styles', () => '<style>a{#b{top:0}}</style><script>x="<%"</script><!-- <? -->\n'],
      ['short comments', () => '<!--><b title="<!-- c" class="a"><!-- --!>\n'],
      ['scripts that are not closed', () => '<script><!-- <title>\n'],
      ['signs "less" alone', () => 'a < b <b < class="a"\n'],
    ] as const) {
      // With closing signs at the very end each opening one may look for them through the whole page.
      for (const end of ['', '#} %> ?> -->']) {
        const text = (n: number) => Array.from({ length: n }, (_, i) => one(i)).join('') + end;
        took(text(200));
        const small = took(text(1000));
        expect(took(text(10000)) / small, `${what} ${end}`).toBeLessThan(40);
      }
    }
    ps.close();
  });
});

describe('kermach code, what an answer says of a name of CSS and HTML', { timeout: 120000 }, () => {
  let root = '';
  beforeAll(async () => {
    root = await mapped('said', {
      'css/app.css': '.both { top: 0 }\n.ruled { top: 0 }\n#ruled-id { top: 0 }\n.far { top: 0 }\n',
      'pages/a.html':
        '<b class="both bare">\n<b id="bare-id">\n<b class="far">\n<b class="far">\n<style>#inside { top: 0 }</style>',
      'js/a.js': "function go() {\n  el.classList.add('ruled');\n  return '.both';\n}\n",
    });
  }, 120000);
  /** An answer never says for certain that a name is not used. */
  const CERTAIN = /нигде|никто|не использу|лишн(?:ий|яя|ее) /;

  it('a rule without a place in HTML: not "used nowhere", and how to look further', () => {
    for (const [asked, bare] of [
      ['.ruled', 'ruled'],
      ['#ruled-id', 'ruled-id'],
    ] as const) {
      const a = code(root, 'find', asked);
      expect(styles(a)).toHaveLength(1);
      expect(stands(a)).toEqual([]);
      expect(a.lines).toContain(
        `в HTML «${asked}» не найдено, но это не ответ «не нужно»: имя может ставить скрипт, шаблон, PHP или JSX — проверьте grep "${bare}"`,
      );
      expect(a.out).not.toMatch(CERTAIN);
    }
  });

  it('the pattern for grep finds the name, whatever signs are in it', async () => {
    const names = ['w-[100px]', '-mt-4', 'md:p-1.5', 'a*b', '(--x)', 'top-1/2', '!p-0', 'кнопка', 'a$b', 'x^y|z?+{1}'];
    const r = await mapped('said-grep', {
      'a.css': names.map((n) => `.${n.replace(/[^\w\u0400-\u04ff]/g, '\\$&')} { top: 0 }\n`).join(''),
      'a.html': '<p>\n',
      'a.js': 'function go() {}\n',
    });
    for (const n of names) {
      const a = code(r, 'find', `.${n}`);
      expect(styles(a), a.out).toHaveLength(1);
      const pattern = /проверьте grep "(.*?)"$/m.exec(a.out)?.[1] || '';
      // What grep, grep -E and rg read in the same way, and what is not a key of the command.
      expect(pattern, n).toMatch(/^[\p{L}\d_.][\p{L}\d_.-]*$/u);
      expect(`<b class="${n}">`, n).toMatch(new RegExp(pattern, 'u'));
    }
  });

  it('a name with a text of a template right beside it is not counted, and the answer says so', async () => {
    const r = await mapped('said-glued', {
      'a.css': '.btn { top: 0 }\n.solo { top: 0 }\n',
      'a.html':
        '<b class="btn">\n<a class="btn<?= $x ? \' active\' : \'\' ?>">\n<a class="x {{ a }}btn solo{{ b }}" id="solo{{ c }}">\n<a class="btn-{{ a }} btn__{{ a }}">\n',
      'in/b.html': '<a class="btn{% if a %}s{% endif %}">\n',
    });
    const said = (n: number, first: string, name = '.btn') =>
      `в HTML есть ещё места, где к «${name}» вплотную стоит шаблон: ${n}, первое ${first} — в счёт не вошли, там может быть и другое имя`;
    const a = code(r, 'find', '.btn');
    expect(stands(a)).toEqual(['a.html:1 .btn']);
    expect(a.lines).toContain(said(3, 'a.html:2'));
    expect(code(r, 'find', 'btn').lines).toContain(said(3, 'a.html:2', 'btn'));
    expect(code(r, 'find', '.btn', '--count').lines).toContain(said(3, 'a.html:2'));
    expect(code(r, 'find', '.btn', '--in', 'in').lines).toContain(said(1, 'in/b.html:1'));
    const solo = code(r, 'find', '.solo');
    expect(stands(solo)).toEqual([]);
    expect(solo.lines).toContain(said(1, 'a.html:3', '.solo'));
    expect(solo.out).toContain('в HTML «.solo» не найдено, но это не ответ «не нужно»');
    expect(code(r, 'find', '#solo').lines).toContain(said(1, 'a.html:3', '#solo'));
    for (const no of ['.x', '.btn-', '.btn__']) expect(code(r, 'find', no).out, no).not.toContain('вплотную');
  });

  it('a place in HTML without a rule', () => {
    for (const asked of ['.bare', '#bare-id']) {
      const a = code(root, 'find', asked);
      expect(stands(a)).toHaveLength(1);
      expect(a.lines).toContain(
        `правила CSS для «${asked}» в карте нет: оно может быть в Sass, Less, в стилях не из карты или на другом сайте`,
      );
    }
    expect(code(root, 'find', '.both').out).not.toMatch(/не найдено|правила CSS для/);
  });

  it('a name that is nowhere in the map', () => {
    const a = code(root, 'find', '.nothing');
    expect(a.status, a.out).toBe(6);
    expect(a.out).toContain('в HTML «.nothing» не найдено, но это не ответ «не нужно»');
    expect(a.out).not.toMatch(CERTAIN);
  });

  it('a variable of CSS has no places in HTML, and nothing is said of them', async () => {
    const r = await mapped('said-var', { 'a.css': '.x { --gap: 1px }\n', 'a.html': '<b class="gap">\n' });
    const a = code(r, 'find', '--', '--gap');
    expect(styles(a)).toHaveLength(1);
    expect(a.out).not.toContain('HTML');
  });

  it('--in: what is outside the folder is counted, not denied', () => {
    const a = code(root, 'find', '.far', '--in', 'css');
    expect(styles(a)).toEqual(['css/app.css:4 .far']);
    expect(stands(a)).toEqual([]);
    expect(a.lines).toContain('в HTML вне папки css: мест 2, первое pages/a.html:3');
    const b = code(root, 'find', '.far', '--in', 'pages');
    expect(stands(b)).toEqual(['pages/a.html:3 .far', 'pages/a.html:4 .far']);
    expect(b.lines).toContain('правила CSS вне папки pages: 1, первое css/app.css:4');
    const c = code(root, 'find', '.far', '--in', 'js');
    expect(c.status, c.out).toBe(6);
    expect(c.out).toContain('в папке js «.far» нет (вне неё: правил CSS 1, мест в HTML 2)');
    for (const x of [a, b, c]) expect(x.out).not.toContain('не найдено');
  });

  it('callers and calls send to find, where the places in HTML are', () => {
    for (const cmd of ['callers', 'calls']) {
      for (const asked of ['.both', '.bare', '#bare-id', '.ruled', '#inside']) {
        const a = code(root, cmd, asked);
        expect(a.status, a.out).toBe(6);
        expect(a.out).toContain(`где объявлено и где стоит в HTML — kermach code find "${asked}"`);
        expect(a.out).not.toMatch(CERTAIN);
      }
    }
  });

  it('a class on very many lines: every file first, one place of each', async () => {
    const files: Record<string, string> = { 'a.css': '.row { top: 0 }\n' };
    for (let i = 0; i < 5; i++) files[`p${i}.html`] = '<p class="row">\n'.repeat(40);
    const a = code(await mapped('said-many', files), 'find', '.row');
    expect(a.out).toContain('== стоит в HTML — всего 200, файлов 5');
    expect(new Set(stands(a).map((x) => x.split(':')[0])).size).toBe(5);
    expect(a.lines).toContain('показано 15 из 201: остальные — по папкам: --in ПАПКА');
  });

  it('the help says what is not seen in HTML', () => {
    const help = code(root, '--help').out;
    expect(help).toMatch(/Классы, которые собирает скрипт/);
    expect(help).toContain('html-class');
    expect(help).not.toContain('Кто пользуется классом, карта не знает');
  });
});

/** Pages with the names of the code of JS, and a script inside one of them. */
const PAGES = {
  'src/look.html': '<b class="open main" id="close">\n<b class="toggle hidden x" id="btn">\n',
  'lib/look.html': '<b class="render title body go" id="LIMIT">\n<script>\nfunction open() { close(); }\n</script>\n',
};

describe('kermach code, the other languages beside HTML', { timeout: 120000 }, () => {
  let plain = '';
  let both = '';
  beforeAll(async () => {
    plain = await mapped('no-pages', JS);
    both = await mapped('pages', { ...JS, ...PAGES });
  }, 120000);
  /** An answer without the line about scripts inside pages: it is the only one that may be added. */
  const rest = (a: Answer) =>
    body(a)
      .split('\n')
      .filter((l) => !l.startsWith('скрипты внутри HTML'))
      .join('\n');

  it('the records of the map and the count of declarations are the same', () => {
    const [a, b] = [plain, both].map((r) => cm.readMap(mapFile(r)));
    expect(b.files.filter((f: any) => f.lang !== 'html').map((f: any) => ({ ...f, mtime: 0 }))).toEqual(
      a.files.map((f: any) => ({ ...f, mtime: 0 })),
    );
    expect(b.head.symbols).toBe(a.head.symbols);
    expect(b.files).toHaveLength(a.files.length + 2);
  });

  it('a name of the code is answered by the code alone, letter for letter as without pages', () => {
    for (const name of ['open', 'close', 'toggle', 'main', 'render', 'LIMIT', 'title', 'body', 'go']) {
      for (const cmd of ['find', 'callers', 'calls']) {
        for (const more of [[], ['--short'], ['--count'], ['--in', 'src']]) {
          const args = [cmd, name, ...more];
          const got = code(both, ...args);
          const want = code(plain, ...args);
          const hints = got.lines.filter((l) => l.startsWith('в HTML'));
          // The code of src does not declare a name of lib, and its page has no such name either.
          expect(hints, args.join(' ')).toEqual([]);
          expect(rest(got), args.join(' ')).toBe(body(want));
          expect(got.status, args.join(' ')).toBe(want.status);
        }
      }
    }
    for (const more of [[], ['--short'], ['--in', 'src']]) {
      expect(rest(code(both, 'top', ...more))).toBe(body(code(plain, 'top', ...more)));
    }
  }, 240000);

  it('a name that the code has and does not declare: its lines, and one line about CSS and HTML', async () => {
    // hidden is a local variable of src/a.js, x a parameter.
    for (const name of ['hidden', 'x']) {
      const want = code(plain, 'find', name);
      const got = code(both, 'find', name);
      const hint = `в HTML есть .${name} (src/look.html:2) — спросите со знаком: kermach code find ".${name}"`;
      expect(got.lines).toContain(hint);
      expect(rest(got).replace(`${hint}\n`, '').replace('в коде нет', 'в карте нет')).toBe(body(want));
    }
    const r = await mapped('pages-styles', { ...JS, ...PAGES, 'src/look.css': '.hidden { top: 0 }\n' });
    expect(code(r, 'find', 'hidden').lines).toContain(
      'в стилях (CSS) и HTML есть .hidden (src/look.css:1) — спросите со знаком: kermach code find ".hidden"',
    );
  });

  it('the scripts inside pages are not read, and the answers about the code say so', () => {
    const line = 'скрипты внутри HTML (файлов 1: lib/look.html) карта не разбирает — функции и вызовы в них ищите grep';
    for (const args of [
      ['find', 'open'],
      ['callers', 'open'],
      ['calls', 'close'],
      ['top'],
      ['skip'],
      ['find', 'nowhere'],
    ]) {
      expect(inlined(code(both, ...args)), args.join(' ')).toEqual([line]);
    }
    // The class is not in question there, and the folder has no such page.
    expect(inlined(code(both, 'find', '.open'))).toEqual([]);
    expect(inlined(code(both, 'find', 'open', '--in', 'src'))).toEqual([]);
  });

  it('which pages have scripts: code in <script> and in attributes, not data and templates', async () => {
    for (const [i, [text, yes]] of (
      [
        ['<script>go()</script>', true],
        ['<script type="module">go()</script>', true],
        ['<b onclick="go()">', true],
        ['<script src="a.js"></script>', false],
        ['<script> </script>', false],
        ['<script type="application/ld+json">{}</script>', false],
        ['<script type="text/template"><b></script>', false],
        ['<b class="on">', false],
      ] as const
    ).entries()) {
      expect(!!(await page(`scripts-${i}`, text)).rec.scripts, text).toBe(yes);
    }
  });

  it('a name that only pages have in their text is found by it', async () => {
    const r = await mapped('pages-text', {
      'a.js': 'function open() {}\n',
      'a.html': '<script>\nfunction initMap() {}\n</script>\n',
    });
    const a = code(r, 'find', 'initMap');
    expect(a.status, a.out).toBe(0);
    expect(a.out).toContain('a.html:2  function initMap() {}');
    expect(code(r, 'words', 'initMap').out).toContain('a.html:2');
    expect(code(r, 'callers', 'initMap').status).toBe(6);
  });

  it('words: the places in the code stay as they are, the ones in HTML are said in one line', () => {
    const got = code(both, 'words', 'open');
    const note = got.lines.filter((l) => l.startsWith('в HTML'));
    expect(note).toEqual(['в HTML мест по этим словам 2, первые: src/look.html:1, lib/look.html:3']);
    expect(body(got).replace(`${note[0]}\n`, '')).toBe(body(code(plain, 'words', 'open')));
  });

  it('a folder with nothing but pages has no calls, and the answer says so', async () => {
    const r = await mapped('html-folder', {
      ...JS,
      'web/a.html': '<b class="x">\n',
      'mix/a.html': '',
      'mix/a.css': '',
    });
    expect(code(r, 'callers', 'open', '--in', 'web').out).toContain('в папке web нет файлов кода, только HTML');
    expect(code(r, 'top', '--in', 'mix').out).toContain('в папке mix нет файлов кода, только стили (CSS) и HTML');
  });

  it('a copy of a folder is proposed as before, whatever pages the two folders have', async () => {
    const files: Record<string, string> = {};
    for (let i = 0; i < 12; i++) for (const d of ['src', 'other']) files[`${d}/f${i}.js`] = `function f${i}() {}\n`;
    const bare = code(await mapped('copy-2', files), 'find', 'f1');
    expect(bare.out).toContain('похоже на пробы, копии или сборки: src');
    for (let i = 0; i < 14; i++) for (const d of ['src', 'other']) files[`${d}/p${i}.html`] = `<b class="${d}-${i}">\n`;
    expect(body(code(await mapped('copy-pages', files), 'find', 'f1'))).toBe(body(bare));
  });
});

describe('kermach code, pages that are not taken whole', { timeout: 120000 }, () => {
  it('every answer names them with the reason; the others are found', async () => {
    const r = await mapped('left-pages', {
      'src/a.js': 'function open() {}\n',
      'a.html': '<b class="btn">\n',
      'big.html': `<b class="huge">\n${'<!-- filler of a large page -->\n'.repeat(40000)}`,
      'packed.html': `<style>${Array.from({ length: 200 }, (_, i) => `.r${i}{color:red;margin:0 auto}`).join('')}</style>\n<b class="r7">\n`,
      'line.html': `${Array.from({ length: 2000 }, (_, i) => `<b class="btn in-line-${i}">`).join('')}\n`,
    });
    const text = '<b class="wide">\n';
    fs.writeFileSync(path.join(r, 'utf16.html'), Buffer.from(`\ufeff${text}`, 'utf16le'));
    fs.writeFileSync(
      path.join(r, 'old.html'),
      Buffer.from('<b class="btn \xea\xed">\n<style>.\xea { top: 0 }</style>\n', 'latin1'),
    );
    fs.writeFileSync(path.join(r, 'old-text.html'), Buffer.from('<b class="btn">\xea\xed</b>\n', 'latin1'));
    cm.writeMap(mapFile(r), await cm.build(r));
    const LEFT =
      'HTML не в карте кода или не целиком (ищите там grep): big.html (больше 1 МБ), old.html (не в UTF-8, часть имён не прочитана), packed.html (сжатый <style>), utf16.html (не удалось разобрать)';
    for (const args of [
      ['find', '.btn'],
      ['find', '.huge'],
      ['find', 'open'],
      ['find', '.btn', '--count'],
      ['top'],
      ['skip'],
    ]) {
      expect(leftPages(code(r, ...args)), args.join(' ')).toEqual([LEFT]);
    }
    expect(leftPages(code(r, 'find', 'open', '--in', 'src'))).toEqual([]);
    // A page in one line is taken: its names are few places, one for a line.
    expect(stands(code(r, 'find', '.btn')).sort()).toEqual([
      'a.html:1 .btn',
      'line.html:1 .btn',
      'old-text.html:1 .btn',
      'old.html:1 .btn',
    ]);
    expect(stands(code(r, 'find', '.in-line-1999'))).toEqual(['line.html:1 .in-line-1999']);
    expect(stands(code(r, 'find', '.r7'))).toEqual(['packed.html:2 .r7']);
    expect(left(code(r, 'find', '.btn'))).toEqual([]);
  });

  it('pages that come and change later: the map process says the same', async () => {
    const r = await mapped('later-pages', { 'a.css': '.first { color: red }\n' });
    vi.stubEnv('T840_PERIOD_MS', '50');
    vi.stubEnv('T840_PERIOD_X', '1');
    const host = require(path.join(CODEMAP, 'host.js'));
    const until = async (what: string, ok: () => boolean) => {
      const end = Date.now() + 20000;
      while (!ok()) {
        if (Date.now() > end) throw new Error(`waited too long: ${what}`);
        await new Promise((res) => setTimeout(res, 50));
      }
    };
    const at = () => stands(code(r, 'find', '.first'));
    try {
      host.watch(r, mapFile(r), () => {});
      write(r, { 'a.html': '<b class="first">\n<style>.own { top: 0 }</style>\n' });
      await until('a new page', () => at().length === 1);
      expect(styles(code(r, 'find', '.own'))).toEqual(['a.html:2 .own']);
      write(r, { 'a.html': '<p>\n<p>\n<b class="first">\n' });
      await until('a changed page', () => at()[0] === 'a.html:3 .first');
      expect(styles(code(r, 'find', '.own'))).toEqual([]);
      fs.rmSync(path.join(r, 'a.html'));
      await until('a page that is gone', () => at().length === 0);
    } finally {
      vi.unstubAllEnvs();
      await host.stop();
    }
  });

  it('a map made before HTML is not answered by, and the map process builds a new one', async () => {
    const r = await mapped('older-pages', { 'a.js': 'function open() {}\n', 'a.html': '<b class="btn">\n' });
    const old = cm.readMap(mapFile(r));
    const { html: _, ...grammars } = old.head.grammars;
    old.head = { ...old.head, extract: 14, grammars, other: [['', '.html', 1]] };
    old.files = old.files.filter((f: any) => !f.file.endsWith('.html'));
    cm.writeMap(mapFile(r), old);
    const a = code(r, 'find', '.btn');
    expect(a.status, a.out).toBe(3);
    vi.stubEnv('T840_PERIOD_MS', '50');
    const host = require(path.join(CODEMAP, 'host.js'));
    try {
      const m: any = await new Promise((res) => {
        host.watch(r, mapFile(r), res);
      });
      expect(m).toMatchObject({ type: 'map', how: 'rebuild' });
    } finally {
      vi.unstubAllEnvs();
      await host.stop();
    }
    expect(stands(code(r, 'find', '.btn'))).toEqual(['a.html:1 .btn']);
  });
});

describe('the landmark in the prompt of a card, in a project with styles and pages', { timeout: 120000 }, () => {
  /** What the prompt says to two cards of the project; in a process of its own, because a big map is watched after it is read. */
  function landmarks(root: string): string[] {
    const cards = [
      { title: 'saveSession' },
      { title: 'saveSession', fields: { files: 'src/session.js, css/a0.css, css/a0.html' } },
    ];
    const script = `const p = require(${JSON.stringify(path.join(ROOT, 'plugins', 'roadmap', 'prompt.js'))});
      const said = ${JSON.stringify(cards)}.map((c) => p.orient(process.cwd(), c));
      process.stdout.write(JSON.stringify(said), () => process.exit(0));`;
    const r = spawnSync(process.execPath, ['-e', script], {
      cwd: root,
      env: guard.childOptions(guard.scrub(process.env)),
      encoding: 'utf8',
      windowsHide: true,
      timeout: 60000,
    });
    expect(r.status, r.stderr).toBe(0);
    return JSON.parse(r.stdout);
  }
  /** Ten sheets and ten pages with the word of the cards. */
  const web = (rules: number) => ({
    ...Object.fromEntries(
      Array.from({ length: 10 }, (_, k) => [`css/a${k}.html`, '<b class="saveSession">saveSession</b>\n']),
    ),
    ...Object.fromEntries(
      Array.from({ length: 10 }, (_, k) => [
        `css/a${k}.css`,
        Array.from(
          { length: rules },
          (_, i) => `.saveSession .part-${k}-${i}:hover > .${'long-name-'.repeat(7)}${i} { top: 0 }\n`,
        ).join(''),
      ]),
    ),
  });
  /** A bigger map is read another way: only the lines that are needed. */
  const BIG_MAP = 4 * 1048576;

  // 400 files of code are the most that is searched by words.
  for (const [n, says] of [
    [396, 'src/session.js:1 function saveSession'],
    [401, 'проект большой (401 файлов в карте кода)'],
  ] as const) {
    for (const [how, rules] of [
      ['small', 1],
      ['big', 1300],
    ] as const) {
      it(`${n} files of code and a ${how} map: the same with styles and pages as without them`, async () => {
        const js: Record<string, string> = { 'src/session.js': 'function saveSession() {}\n' };
        for (let i = 1; i < n; i++) js[`src/m${i}.js`] = `function part${i}() {}\n`;
        const want = landmarks(await mapped(`landmark-${n}-${how}-code`, js));
        expect(want[0]).toContain(says);
        expect(want[1]).toContain('src/session.js:1 function saveSession');
        const r = await mapped(`landmark-${n}-${how}`, { ...js, ...web(rules) });
        expect(fs.statSync(mapFile(r)).size > BIG_MAP).toBe(how === 'big');
        expect(landmarks(r)).toEqual(want);
      });
    }
  }
});

describe('kermach code, style sheets that are not taken', { timeout: 120000 }, () => {
  const PACKED = `/*! kit */\n${Array.from({ length: 200 }, (_, i) => `.r${i}{color:red;margin:0 auto}`).join('')}\n`;
  const BIG = `.huge { color: red }\n${'/* filler of a large sheet */\n'.repeat(40000)}`;
  const LEFT =
    'стили не в карте кода (ищите там grep): css/big.css (больше 1 МБ), css/kit.min.css (сжатый), css/packed.css (сжатый)';
  let root = '';
  beforeAll(async () => {
    root = await mapped('left', {
      'src/a.js': 'function open() {}\nfunction go() {\n  open();\n}\n',
      'css/app.css': '.btn { color: red }\n',
      'css/kit.min.css': '.kit{color:red}\n',
      'css/packed.css': PACKED,
      'css/big.css': BIG,
    });
  }, 120000);

  it('every answer names them with the reason', () => {
    for (const args of [
      ['find', '.btn'],
      ['find', '.kit'],
      ['find', '.huge'],
      ['find', '.r7'],
      ['find', 'open'],
      ['find', '.btn', '--count'],
      ['find', '.btn', '--short'],
      ['find', '.btn', '--in', 'css'],
      ['callers', 'open'],
      ['calls', 'go'],
      ['words', 'open'],
      ['words', 'kit'],
      ['top'],
      ['skip'],
    ]) {
      expect(left(code(root, ...args)), args.join(' ')).toEqual([LEFT]);
    }
    expect(left(code(root, 'find', 'open', '--in', 'src'))).toEqual([]);
    for (const no of ['.kit', '.huge', '.r7']) expect(code(root, 'find', no).status, no).toBe(6);
    const list = code(root, 'skip').out;
    expect(list).toMatch(/\*\.min\.css — файлов 1$/m);
    expect(list).toMatch(/сжатые стили \(CSS\) — файлов 1$/m);
    expect(list).toMatch(/больше 1 МБ — файлов 1$/m);
  });

  it('a folder taken out of the search takes its sheets out of that line', () => {
    fs.writeFileSync(path.join(root, '.kermach', 'codemap.json'), '{ "skip": ["css"] }');
    try {
      const a = code(root, 'find', 'open');
      expect(left(a)).toEqual([]);
      expect(a.out).toContain('не в карте кода (ищите там grep): css (файлов');
    } finally {
      fs.rmSync(path.join(root, '.kermach', 'codemap.json'));
    }
  });

  it('many of them: one line within its limit, the rest is counted', async () => {
    const files: Record<string, string> = { 'a.js': 'function open() {}\n' };
    for (let i = 0; i < 40; i++) files[`assets/some/folder/bundle-${i}.min.css`] = '.a{}\n';
    const [line] = left(code(await mapped('many-left', files), 'find', 'open'));
    expect(line!.length).toBeLessThanOrEqual(300);
    const named = line!.match(/\(сжатый\)/g)!.length;
    expect(named).toBeGreaterThan(2);
    expect(line!.endsWith(` и ещё файлов ${40 - named}`)).toBe(true);
  });

  it('long lines alone are not a compressed sheet', async () => {
    const own = Array.from({ length: 300 }, (_, i) => `.own${i} {\n  color: red;\n  margin: 0 auto;\n}\n`).join('');
    const r = await mapped('long-lines', {
      'a.css': `.font { src: url(data:font/woff;base64,${'A{'.repeat(3000)}) }\n.btn { color: red }\n`,
      'b.css': `${PACKED}${own}`,
    });
    expect(left(code(r, 'find', '.btn'))).toEqual([]);
    expect(styles(code(r, 'find', '.own7'))).toHaveLength(1);
  });

  it('a compressed sheet cut into lines, or under a long comment, is still a compressed one', async () => {
    const line = (k: number) =>
      Array.from({ length: 60 }, (_, i) => `.k${k}-${i}{color:red;margin:0 auto}`)
        .join('')
        .slice(0, 1800);
    const r = await mapped('cut-lines', {
      'lines.css': Array.from({ length: 10 }, (_, k) => line(k)).join('\n'),
      'comment.css': `/*\n${' * a line of the licence\n'.repeat(3000)}*/\n${PACKED}`,
      // An animation in one line, and comments that go on to the line of the next rule.
      'own.css': `@keyframes k { ${Array.from({ length: 21 }, (_, i) => `${i * 5}% { top: ${i}px }`).join(' ')} }\n.own { color: red }\n`,
      'talk.css': Array.from({ length: 60 }, (_, i) => `.t${i} { color: red } /* about\n the next one */ `).join(''),
    });
    const a = code(r, 'find', '.own');
    expect(left(a)).toEqual(['стили не в карте кода (ищите там grep): comment.css (сжатый), lines.css (сжатый)']);
    expect(styles(a)).toEqual(['own.css:2 .own']);
    expect(styles(code(r, 'find', '.t59'))).toEqual(['talk.css:60 .t59']);
  });

  it('a sheet in UTF-16 is named, not taken as one without declarations', async () => {
    const r = await mapped('utf16', { 'a.css': '.a { color: red }\n' });
    const text = '.wide { color: red }\n';
    const le = Buffer.from(`\ufeff${text}`, 'utf16le');
    fs.writeFileSync(path.join(r, 'le.css'), le);
    fs.writeFileSync(path.join(r, 'be.css'), Buffer.from(le).swap16());
    fs.writeFileSync(path.join(r, 'bare.css'), Buffer.from(text, 'utf16le'));
    cm.writeMap(mapFile(r), await cm.build(r));
    const a = code(r, 'find', '.wide');
    expect(a.status, a.out).toBe(6);
    expect(left(a)).toEqual([
      'стили не в карте кода (ищите там grep): bare.css (не удалось разобрать), be.css (не удалось разобрать), le.css (не удалось разобрать)',
    ]);
  });

  it('a sheet in an old encoding: a lost name is not made up, the file is named, the other names are found', async () => {
    const r = await mapped('cp1251', { 'a.css': '.a { color: red }\n' });
    /** Cyrillic letters in windows-1251, the rest is ASCII. */
    const old = (text: string) =>
      Buffer.from(Array.from(text, (c) => (c >= 'А' && c <= 'я' ? c.charCodeAt(0) - 0x410 + 0xc0 : c.charCodeAt(0))));
    fs.writeFileSync(path.join(r, 'names.css'), old('.кноп{}\n.btn .кноп, .card { --цвет: 1; --gap: 2 }\n#низ {}\n'));
    // Only a comment and a string are not read: no name is lost. A name with an escaped zero is written so by its author.
    fs.writeFileSync(path.join(r, 'talk.css'), old('/* кнопка */\n.talk::after { content: "да" }\n.zero\\0 {}\n'));
    cm.writeMap(mapFile(r), await cm.build(r));
    const names = (file: string) =>
      cm
        .readMap(mapFile(r))
        .files.find((f: any) => f.file === file)
        .symbols.map((s: any) => s.name)
        .sort();
    expect(names('names.css')).toEqual(['--gap', '.btn', '.card']);
    expect(names('talk.css')).toEqual(['.talk', '.zero\ufffd']);
    const LOST = 'стили не в карте кода (ищите там grep): names.css (не в UTF-8, часть имён не прочитана)';
    const a = code(r, 'find', '.кноп');
    expect(a.status, a.out).toBe(6);
    expect(left(a)).toEqual([LOST]);
    const b = code(r, 'find', '.card');
    expect(styles(b)).toEqual(['names.css:2 .card']);
    expect(left(b)).toEqual([LOST]);
  });

  it('Sass and Less are still named as languages that are not read', async () => {
    const r = await mapped('sass', {
      'a.scss': '.btn { &-x { color: red } }\n',
      'b.less': '.btn { color: red }\n',
      'c.css': '.btn { color: red }\n',
    });
    const a = code(r, 'find', '.btn');
    expect(styles(a)).toEqual(['c.css:1 .btn']);
    expect(a.out).toContain('файлов .less — 1, .scss — 1: эти языки программа не разбирает');
  });

  it('files that come and change later: the map process says the same', async () => {
    const r = await mapped('later', { 'a.css': '.first { color: red }\n' });
    vi.stubEnv('T840_PERIOD_MS', '50');
    vi.stubEnv('T840_PERIOD_X', '1');
    const host = require(path.join(CODEMAP, 'host.js'));
    const until = async (what: string, ok: () => boolean) => {
      const end = Date.now() + 20000;
      while (!ok()) {
        if (Date.now() > end) throw new Error(`waited too long: ${what}`);
        await new Promise((res) => setTimeout(res, 50));
      }
    };
    try {
      host.watch(r, mapFile(r), () => {});
      write(r, {
        'new.css': '.second { color: red }\n',
        'kit.min.css': '.kit{}\n',
        'packed.css': PACKED,
        'big.css': BIG,
      });
      await until('new files', () =>
        /big\.css .*kit\.min\.css .*packed\.css /.test(left(code(r, 'find', '.first'))[0] || ''),
      );
      expect(left(code(r, 'find', '.first'))).toEqual([
        'стили не в карте кода (ищите там grep): big.css (больше 1 МБ), kit.min.css (сжатый), packed.css (сжатый)',
      ]);
      expect(styles(code(r, 'find', '.second'))).toEqual(['new.css:1 .second']);
      // The same files, written readable and small.
      write(r, { 'packed.css': '.r7 {\n  color: red;\n}\n', 'big.css': '.huge { color: red }\n' });
      await until(
        'changed files',
        () => styles(code(r, 'find', '.r7')).length === 1 && styles(code(r, 'find', '.huge')).length === 1,
      );
      expect(left(code(r, 'find', '.first'))).toEqual(['стили не в карте кода (ищите там grep): kit.min.css (сжатый)']);
    } finally {
      vi.unstubAllEnvs();
      await host.stop();
    }
  });

  it('a compressed file that comes alone is named, though no record of the map changes', async () => {
    const r = await mapped('alone', { 'a.css': '.first { color: red }\n' });
    vi.stubEnv('T840_PERIOD_MS', '50');
    vi.stubEnv('T840_PERIOD_X', '1');
    const host = require(path.join(CODEMAP, 'host.js'));
    try {
      const next = () => new Promise<any>((res) => host.watch(r, mapFile(r), res));
      expect(await next()).toMatchObject({ type: 'map', how: 'read', changed: 0 });
      expect(left(code(r, 'find', '.first'))).toEqual([]);
      write(r, { 'more.min.css': '.more{}\n' });
      const end = Date.now() + 20000;
      while (!left(code(r, 'find', '.first')).length && Date.now() < end)
        await new Promise((res) => setTimeout(res, 50));
      expect(left(code(r, 'find', '.first'))).toEqual([
        'стили не в карте кода (ищите там grep): more.min.css (сжатый)',
      ]);
    } finally {
      vi.unstubAllEnvs();
      await host.stop();
    }
  });
});

describe('maps made before CSS', { timeout: 120000 }, () => {
  it('the CLI does not answer by such a map, and the map process builds a new one', async () => {
    const r = await mapped('older', { 'a.js': 'function open() {}\n', 'a.css': '.btn { color: red }\n' });
    // What the version before wrote: no records of .css, the files are counted as a language without a parser.
    const old = cm.readMap(mapFile(r));
    const { css: _, ...grammars } = old.head.grammars;
    old.head = { ...old.head, extract: 13, grammars, other: [['', '.css', 1]] };
    old.files = old.files.filter((f: any) => !f.file.endsWith('.css'));
    cm.writeMap(mapFile(r), old);
    const a = code(r, 'find', '.btn');
    expect(a.status, a.out).toBe(3);
    expect(a.err).toContain('старой версии');

    vi.stubEnv('T840_PERIOD_MS', '50');
    const host = require(path.join(CODEMAP, 'host.js'));
    try {
      const m: any = await new Promise((res) => {
        host.watch(r, mapFile(r), res);
      });
      expect(m).toMatchObject({ type: 'map', how: 'rebuild' });
    } finally {
      vi.unstubAllEnvs();
      await host.stop();
    }
    const now = cm.readMap(mapFile(r));
    expect(now.head.other).toEqual([]);
    expect(now.head.grammars.css).toMatch(/^tree-sitter-css \d/);
    expect(styles(code(r, 'find', '.btn'))).toEqual(['a.css:1 .btn']);
  });
});

describe('the parser files of CSS and HTML', () => {
  it.each(['tree-sitter-css', 'tree-sitter-html'])(
    '%s: the file of its package, by the sum in vendor.json, and its licence',
    (name) => {
      const list = JSON.parse(fs.readFileSync(path.join(VENDOR, 'vendor.json'), 'utf8'));
      const own = list.files.filter((f: any) => f.package === name);
      expect(own.map((f: any) => f.file).sort()).toEqual([`LICENSE-${name}`, `${name}.wasm`]);
      for (const f of own) {
        const sum = createHash('sha256')
          .update(fs.readFileSync(path.join(VENDOR, f.file)))
          .digest('hex');
        expect(sum, f.file).toBe(f.sha256);
        expect(f.version).toBe(list.packages[name].version);
      }
      expect(list.packages[name]).toMatchObject({
        license: 'MIT',
        integrity: expect.stringMatching(/^sha512-/),
      });
    },
  );
});
