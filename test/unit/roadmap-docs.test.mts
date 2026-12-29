// The list of documents of a project, .kermach/documents.jsonl, and `kermach docs add|list|find|old`. Only the list is kept:
// a document is never written, moved or deleted. One record is one line, the list is only appended to, and the last record
// about a file counts. A document lies inside the project: a path that leads out is not taken, and a line of the list that
// does so is not read. Two processes that write at once lose nothing.
// `kermach docs` is docs.main: it is called here in the process of the test. The last tests start dist/bin/kermach.cjs, which
// gives it the words after "docs": the build is made before the tests (`pnpm run build`).
import { execFile, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vite-plus/test';

const require = createRequire(import.meta.url);
const guard = require('../guard.cjs');
const command = require('../../plugins/roadmap/docs.js');
const ROOT = path.join(import.meta.dirname, '..', '..');
const CLI = path.join(ROOT, 'dist', 'bin', 'kermach.cjs');
const LANGS = ['ru', 'uk', 'en', 'de'] as const;
type Lang = (typeof LANGS)[number];

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-docs-'));
afterAll(() => fs.rmSync(work, { recursive: true, force: true, maxRetries: 5 }));

let count = 0;
/** A project with a board of this language and these files: path → text. */
function newProject(files: Record<string, string> = {}, lang: Lang = 'ru') {
  const project = path.join(work, `p${++count}`);
  const roadmap = path.join(project, '.kermach', 'roadmap');
  fs.mkdirSync(roadmap, { recursive: true });
  if (lang !== 'ru') fs.writeFileSync(path.join(roadmap, 'passport.md'), `---\nlang: ${lang}\n---\n`);
  const put = (name: string, text: string | Uint8Array) => {
    fs.mkdirSync(path.dirname(path.join(project, name)), { recursive: true });
    fs.writeFileSync(path.join(project, name), text);
  };
  for (const [name, text] of Object.entries(files)) put(name, text);
  const list = path.join(project, '.kermach', 'documents.jsonl');
  return {
    project,
    list,
    put,
    raw: () => (fs.existsSync(list) ? fs.readFileSync(list, 'utf8') : ''),
    records: () =>
      fs
        .readFileSync(list, 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((l) => JSON.parse(l)),
  };
}
/** The environment of a child process: its own pipe and data folder. */
const named = (): NodeJS.ProcessEnv => {
  const env = guard.scrub(process.env);
  for (const k of Object.keys(env)) if (/^(KERMACH|TERMINALUS)_/.test(k)) delete env[k];
  delete env.ELECTRON_RUN_AS_NODE;
  return guard.childOptions({
    ...env,
    KERMACH_PIPE: guard.mintPipe('test'),
    KERMACH_DATA: path.join(work, 'data'),
    APPDATA: path.join(work, 'appdata'),
  });
};
/** The command from this folder: its code and what it prints. */
function docs(cwd: string, ...args: string[]) {
  const r = { status: 0, out: '', err: '' };
  const left = new Error('the command has ended');
  vi.spyOn(process, 'cwd').mockReturnValue(cwd);
  vi.spyOn(process.stdout, 'write').mockImplementation((text) => Boolean((r.out += text)));
  vi.spyOn(process.stderr, 'write').mockImplementation((text) => Boolean((r.err += text)));
  vi.spyOn(process, 'exit').mockImplementation((code) => {
    r.status = Number(code);
    throw left;
  });
  try {
    command.main(args);
  } catch (e) {
    if (e !== left) throw e;
  } finally {
    vi.restoreAllMocks();
  }
  return r;
}
/** The same command, started. */
function started(cwd: string, ...args: string[]) {
  const r = spawnSync(process.execPath, [CLI, 'docs', ...args], {
    cwd,
    env: named(),
    encoding: 'utf8',
    windowsHide: true,
    timeout: 30000,
  });
  return { status: r.status, out: r.stdout, err: r.stderr };
}
/** A successful run: its output. */
function ok(cwd: string, ...args: string[]) {
  const r = docs(cwd, ...args);
  expect([r.status, r.err], args.join(' ')).toEqual([0, '']);
  return r.out;
}

/** Every file of a folder with its bytes and time; links are not followed. */
function snapshot(dir: string) {
  const out: Record<string, string> = {};
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const file = path.join(d, e.name);
      const rel = path.relative(dir, file).replace(/\\/g, '/');
      if (e.isDirectory()) walk(file);
      else if (e.isFile()) out[rel] = `${fs.statSync(file).mtimeMs} ${fs.readFileSync(file, 'base64')}`;
      else out[rel] = 'link';
    }
  };
  walk(dir);
  return out;
}

const day = (file: string) => {
  const d = fs.statSync(file).mtime;
  const z = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
};

const REPORT = '# Delivery report\n\nThe courier price is recounted when the city changes.\n';

describe('kermach docs add and list', { timeout: 60000 }, () => {
  it('adds a document with its kind, date and links, and lists it', () => {
    const { project, records } = newProject({ 'docs/report.md': REPORT, '.kermach/roadmap/t12.md': 'x' });
    fs.utimesSync(path.join(project, 'docs', 'report.md'), new Date(2026, 9, 3, 12), new Date(2026, 9, 3, 12));
    const out = ok(project, 'add', 'docs/report.md', '--kind', 'отчёт', '--link', 't12');
    expect(out).toContain('docs/report.md');
    expect(records()).toEqual([
      { path: 'docs/report.md', kind: 'отчёт', date: '2026-10-03', link: ['t12'], old: false },
    ]);
    expect(ok(project, 'list')).toContain('2026-10-03  docs/report.md  [отчёт]  → t12\n');
  });

  it('adding again changes only what is named; the last record counts; the same again writes no line', () => {
    const { project, records, raw } = newProject({ 'a.md': 'a', '.kermach/roadmap/f3.md': 'x' });
    ok(project, 'add', 'a.md', '--kind', 'разбор', '--date', '2026-01-02');
    ok(project, 'add', 'a.md', '--link', 'f3');
    expect(records()).toHaveLength(2);
    expect(records()[1]).toEqual({ path: 'a.md', kind: 'разбор', date: '2026-01-02', link: ['f3'], old: false });
    const before = raw();
    expect(ok(project, 'add', 'a.md')).toContain('без изменений');
    expect(raw()).toBe(before);
    expect(ok(project, 'list').match(/a\.md/g)).toHaveLength(1);
    ok(project, 'add', 'a.md', '--kind', '', '--link', '');
    expect(records()[2]).toEqual({ path: 'a.md', kind: '', date: '2026-01-02', link: [], old: false });
  });

  it('a key of a person in a record stays in the next one', () => {
    const { project, records, put } = newProject({ 'a.md': 'a' });
    put('.kermach/documents.jsonl', '{"path":"a.md","owner":"shop"}\n');
    ok(project, 'add', 'a.md', '--kind', 'note');
    expect(records()[1]).toEqual({
      path: 'a.md',
      kind: 'note',
      date: day(path.join(project, 'a.md')),
      link: [],
      old: false,
      owner: 'shop',
    });
  });

  it('one file named in other ways is one document', () => {
    const { project, records } = newProject({ 'docs/a.md': 'a', 'src/x.js': 'x' });
    ok(project, 'add', 'docs/a.md');
    const src = path.join(project, 'src');
    // From the current folder, from the project folder, by a full path and with other separators.
    for (const [cwd, name] of [
      [src, '../docs/a.md'],
      [src, 'docs/a.md'],
      [src, path.join(project, 'docs', 'a.md')],
      [project, './docs/../docs/a.md'],
      ...(process.platform === 'win32'
        ? [
            [project, 'DOCS\\A.MD'],
            [project, path.join(project.toUpperCase(), 'docs', 'a.md')],
          ]
        : []),
    ])
      expect(ok(cwd, 'add', name), name).toContain('без изменений');
    expect(records()).toHaveLength(1);
  });

  it('links are numbers of cards, phases and conditions that are there', () => {
    const { project, raw, put } = newProject({ 'a.md': 'a', '.kermach/roadmap/t1.md': 'x' });
    for (const [link, said] of [
      ['card1', 'card1'],
      ['t2', 't2'],
      ['t1,f9', 'f9'],
      ['c1', 'c1'],
    ]) {
      const r = docs(project, 'add', 'a.md', '--link', link);
      expect([r.status, r.out], link).toEqual([1, '']);
      expect(r.err, link).toContain('--link');
      expect(r.err, link).toContain(said);
    }
    expect(raw()).toBe('');
    put(
      '.kermach/goals/g1.md',
      '---\nid: g1\nstatus: действует\n---\n# Цель\n\n## Результат\nx\n\n## Условия\n- c1: x\n  Проверка: человек — x\n  Состояние: открыто\n',
    );
    expect(ok(project, 'add', 'a.md', '--link', 'c1, t1')).toContain('→ c1, t1');
    expect(docs(project, 'add', 'a.md', '--link', 'c2').err).toContain('c2');
  });

  it('a date that is not a date and a kind of two lines are refused', () => {
    const { project, raw } = newProject({ 'a.md': 'a' });
    for (const args of [
      ['--date', '2026-02-30'],
      ['--date', 'yesterday'],
      ['--kind', 'one\ntwo'],
      ['--kind'],
      ['--colour', 'red'],
      ['b.md'],
    ]) {
      const r = docs(project, 'add', 'a.md', ...args);
      expect([r.status, r.out], args.join(' ')).toEqual([1, '']);
    }
    expect(docs(project, 'add').status).toBe(1);
    expect(docs(project, 'add', 'none.md').err).toContain('none.md');
    expect(docs(project, 'add', 'none.md').status).toBe(1);
    expect(docs(project, 'add', '.kermach').status).toBe(1);
    expect(raw()).toBe('');
  });
});

describe('a document itself is never changed', { timeout: 60000 }, () => {
  it('every command leaves every file as it was, and only the list appears', () => {
    const { project, list } = newProject({ 'docs/a.md': REPORT, 'docs/b.txt': 'second\r\n', 'gone.md': 'g' });
    const before = snapshot(project);
    ok(project, 'add', 'docs/a.md', '--kind', 'отчёт');
    ok(project, 'add', 'docs/b.txt', '--date', '2020-01-01');
    ok(project, 'add', 'docs/a.md', '--kind', 'разбор');
    ok(project, 'list');
    ok(project, 'find', 'courier city');
    ok(project, 'old', 'docs/a.md');
    ok(project, 'old', 'docs/a.md', '--off');
    ok(project, 'old', 'docs/b.txt');
    const after = snapshot(project);
    delete after['.kermach/documents.jsonl'];
    expect(after).toEqual(before);
    // A document that is gone is not made again.
    ok(project, 'add', 'gone.md');
    fs.rmSync(path.join(project, 'gone.md'));
    ok(project, 'old', 'gone.md');
    ok(project, 'list');
    ok(project, 'find', 'gone');
    expect(fs.existsSync(path.join(project, 'gone.md'))).toBe(false);
    expect(fs.existsSync(list)).toBe(true);
  });
});

describe('a path out of the project', { timeout: 60000 }, () => {
  /** A project with a neighbor whose name begins like its own, and a link inside the project that leads out. */
  function withOutside() {
    const p = newProject({ 'docs/a.md': 'a', 'sub/x.txt': 'x' });
    const near = `${p.project}-2`;
    fs.mkdirSync(near);
    fs.writeFileSync(path.join(near, 'secret.md'), '# zebra\n');
    fs.writeFileSync(path.join(work, 'outside.md'), '# zebra\n');
    fs.symlinkSync(near, path.join(p.project, 'link'), 'junction');
    return { ...p, near };
  }

  it('is not taken by add or old', () => {
    const { project, near, raw } = withOutside();
    for (const name of [
      '../outside.md',
      'sub/../../outside.md',
      path.join(work, 'outside.md'),
      `../${path.basename(near)}/secret.md`,
      path.join(near, 'secret.md'),
      'link/secret.md',
      '..',
      '../none.md',
    ])
      for (const command of ['add', 'old']) {
        const r = docs(project, command, name);
        expect([r.status, r.out], `${command} ${name}`).toEqual([1, '']);
        expect(r.err, `${command} ${name}`).toContain('за пределы проекта');
      }
    expect(raw()).toBe('');
  });

  it('written into the list by hand is not read', () => {
    const { project, near, put, raw } = withOutside();
    const lines = [
      { path: '../outside.md' },
      { path: `docs/../../${path.basename(near)}/secret.md` },
      { path: path.join(near, 'secret.md') },
      { path: '\\\\server\\share\\a.md' },
      { path: 'link/secret.md' },
      { path: 'docs/a.md' },
    ];
    put('.kermach/documents.jsonl', lines.map((l) => `${JSON.stringify(l)}\n`).join(''));
    const before = raw();
    const list = ok(project, 'list');
    expect(list).not.toContain('outside.md');
    expect(list).not.toContain('server');
    expect(list.match(/secret\.md/g)).toHaveLength(1);
    expect(list).toContain('link/secret.md  (ведёт за пределы проекта)');
    for (const n of [1, 2, 3, 4]) expect(list).toContain(`строка ${n} списка не прочитана`);
    // The word is only in the files outside: none of them is read.
    expect(ok(project, 'find', 'zebra')).toContain('не нашлось');
    expect(raw()).toBe(before);
  });

  it('a .kermach folder that leads out is not written to', () => {
    const { project } = newProject({ 'a.md': 'a' });
    const away = path.join(work, `away${count}`);
    fs.renameSync(path.join(project, '.kermach'), away);
    fs.symlinkSync(away, path.join(project, '.kermach'), 'junction');
    const r = docs(project, 'add', 'a.md');
    expect([r.status, r.out]).toEqual([4, '']);
    expect(fs.existsSync(path.join(away, 'documents.jsonl'))).toBe(false);
  });
});

describe('gone and outdated documents', { timeout: 60000 }, () => {
  it('a record stays when its file is gone, with a mark', () => {
    const { project } = newProject({ 'docs/a.md': REPORT, 'b.md': 'b' });
    ok(project, 'add', 'docs/a.md');
    ok(project, 'add', 'b.md');
    fs.rmSync(path.join(project, 'docs'), { recursive: true });
    const list = ok(project, 'list');
    expect(list).toContain('docs/a.md  (файла нет)');
    expect(list).not.toContain('b.md  (файла нет)');
    // Found by its name; its text is not there any more.
    expect(ok(project, 'find', 'a.md')).toContain('docs/a.md  (файла нет)');
    expect(ok(project, 'find', 'courier')).toContain('не нашлось');
    expect(ok(project, 'old', 'docs/a.md')).toContain('устарел');
    expect(ok(project, 'list')).toContain('docs/a.md  (устарел; файла нет)');
    // The path as the list prints it works from a folder of the project too.
    const sub = path.join(project, 'sub');
    fs.mkdirSync(sub);
    expect(ok(sub, 'old', 'docs/a.md', '--off')).toContain('docs/a.md  (файла нет)');
  });

  it('old marks a document, --off takes the mark away, and add keeps it', () => {
    const { project, records } = newProject({ 'a.md': 'a', 'b.md': 'b' });
    ok(project, 'add', 'a.md', '--date', '2026-05-05');
    ok(project, 'add', 'b.md', '--date', '2026-01-01');
    expect(ok(project, 'list')).toMatch(/a\.md[^]*b\.md/);
    ok(project, 'old', 'a.md');
    expect(records().at(-1)).toEqual({ path: 'a.md', kind: '', date: '2026-05-05', link: [], old: true });
    // The outdated ones go last, whatever their date.
    const list = ok(project, 'list');
    expect(list).toMatch(/b\.md\n[^]*a\.md {2}\(устарел\)/);
    expect(ok(project, 'find', 'a.md')).toContain('a.md  (устарел)');
    ok(project, 'add', 'a.md', '--kind', 'note');
    expect(records().at(-1).old).toBe(true);
    ok(project, 'old', 'a.md', '--off');
    expect(records().at(-1).old).toBe(false);
    expect(ok(project, 'list')).not.toContain('устарел');
    const r = docs(project, 'old', 'none.md');
    expect([r.status, r.out]).toEqual([4, '']);
    expect(r.err).toContain('none.md');
  });
});

describe('the list as a person or git may leave it', { timeout: 60000 }, () => {
  it('a bad line is named and passed by, and no line is lost or glued to the next one', () => {
    const { project, put, raw } = newProject({ 'a.md': 'a', 'b.md': 'b', 'c.md': 'c' });
    const left =
      '\uFEFF{"path":"a.md","kind":"one"}\r\n<<<<<<< HEAD\r\n\r\n{"path":"b.md","link":"t1"}\r\n{"path":"b.md","old":"no"}\r\n{"path":"b.md","date":"soon"}\r\n{"path":"b.md","kind":"two"}';
    put('.kermach/documents.jsonl', left);
    const list = ok(project, 'list');
    expect(list).toContain('a.md  [one]');
    expect(list).toContain('b.md  [two]');
    for (const n of [2, 4, 5, 6]) expect(list).toContain(`строка ${n} списка не прочитана`);
    ok(project, 'add', 'c.md', '--kind', 'three');
    expect(raw().startsWith(`${left}\n{"path":"c.md"`)).toBe(true);
    const after = ok(project, 'list');
    for (const kind of ['one', 'two', 'three']) expect(after).toContain(`[${kind}]`);
  });

  it('control characters of a list do not reach the terminal', () => {
    const { project, put } = newProject();
    put('.kermach/documents.jsonl', `${JSON.stringify({ path: 'a.md', kind: '\u001b[2Jx' })}\n`);
    expect(ok(project, 'list')).not.toContain('\u001b');
  });
});

describe('kermach docs find', { timeout: 60000 }, () => {
  it('looks for words in the name and in the text', () => {
    const { project, put } = newProject({
      'reports/delivery.md': 'Nothing about it inside.\n',
      'b.md': 'Доставка пересчитывается при смене города.\n',
      'c.md': 'корзина\n',
    });
    put('wide.txt', Buffer.from('\uFEFFдоставка морем\n', 'utf16le'));
    for (const name of ['reports/delivery.md', 'b.md', 'c.md', 'wide.txt']) ok(project, 'add', name);
    expect(ok(project, 'find', 'delivery')).toContain('reports/delivery.md');
    // Another form of the word, and the text of a file in UTF-16.
    const found = ok(project, 'find', 'доставку');
    expect(found).toContain('b.md');
    expect(found).toContain('wide.txt');
    expect(found).not.toContain('c.md');
    expect(found).toContain('показано 2 из 2');
    expect(ok(project, 'find', 'доставка', 'города')).toContain('b.md');
    const part = ok(project, 'find', 'корзина зебра');
    expect(part).toContain('всех слов вместе нет');
    expect(part).toContain('c.md');
    expect(ok(project, 'find', 'зебра')).toContain('не нашлось');
    expect(docs(project, 'find').status).toBe(1);
  });

  it('a file that is not text or is too large is looked for by its name only, and that is said', () => {
    const { project, put } = newProject();
    put('photo.png', Buffer.from([137, 80, 78, 71, 0, 0, 122, 101, 98, 114, 97]));
    put('large.log', `zebra\n${'x'.repeat(1024 * 1024)}`);
    for (const name of ['photo.png', 'large.log']) ok(project, 'add', name);
    const none = ok(project, 'find', 'zebra');
    expect(none).toContain('не нашлось');
    expect(none).toContain('только по названию искали у 2');
    expect(ok(project, 'find', 'photo')).toContain('photo.png');
  });

  const OTHER: Record<Lang, string> = {
    ru: 'не в UTF-8: 1',
    uk: 'не в UTF-8: 1',
    en: 'not in UTF-8: 1',
    de: 'nicht in UTF-8: 1',
  };
  it.each(LANGS)('%s: a file in another encoding is named as not read by its content', (lang) => {
    const { project, put } = newProject({ 'utf.md': '\uFEFFдоставка zebra\n' }, lang);
    // "доставка" as Windows-1251 writes it.
    const bytes = [0xe4, 0xee, 0xf1, 0xf2, 0xe0, 0xe2, 0xea, 0xe0];
    put('old.txt', Buffer.concat([Buffer.from(bytes), Buffer.from(' zebra\n')]));
    ok(project, 'add', 'utf.md');
    expect(ok(project, 'find', 'zebra')).not.toContain('UTF-8');
    ok(project, 'add', 'old.txt');
    const russian = ok(project, 'find', 'доставка');
    expect(russian).not.toContain('old.txt');
    expect(russian).toContain(OTHER[lang]);
    // Latin letters and digits are the same bytes there: they are still found.
    const latin = ok(project, 'find', 'zebra');
    expect(latin).toContain('old.txt');
    expect(latin).toContain(OTHER[lang]);
  });

  const MISSED: Record<Lang, string> = {
    ru: 'слова, где есть не только простые латинские буквы (a–z) и цифры, в их тексте могут не находиться',
    uk: 'слова, де є не лише прості латинські літери (a–z) і цифри, у їхньому тексті можуть не знаходитися',
    en: 'words that are not in plain Latin letters and digits may not be found in their text',
    de: 'Wörter, die nicht nur aus einfachen lateinischen Buchstaben und Ziffern bestehen, werden in ihrem Text womöglich nicht gefunden',
  };
  it.each(LANGS)('%s: a file found by a Russian word is not said to give Latin letters only', (lang) => {
    const { project, put } = newProject({}, lang);
    // UTF-8 with one stray byte: the Russian words around it are read right.
    put('mixed.md', Buffer.concat([Buffer.from('доставка zebra '), Buffer.from([0xe4, 0x20])]));
    ok(project, 'add', 'mixed.md');
    const out = ok(project, 'find', 'доставка');
    expect(out).toContain('mixed.md');
    expect(out).toContain(`${OTHER[lang]} — ${MISSED[lang]}\n`);
  });

  it('a value that only begins with two dashes and a space is a value of docs add', () => {
    const { project, records } = newProject({ 'a.md': 'x\n' });
    ok(project, 'add', 'a.md', '--kind', '-- черновик');
    expect(records()).toMatchObject([{ path: 'a.md', kind: '-- черновик' }]);
  });

  it('names no more than ten and says how many there are', () => {
    const { project } = newProject(Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`n${i}.md`, 'zebra'])));
    for (let i = 0; i < 12; i++) ok(project, 'add', `n${i}.md`);
    const out = ok(project, 'find', 'zebra');
    expect(out.match(/n\d+\.md/g)).toHaveLength(10);
    expect(out).toContain('показано 10 из 12');
  });
});

describe('a key is not the value of the key before it', { timeout: 60000 }, () => {
  it.each([
    ['--kind', ['--link', 't1']],
    ['--kind', ['--date']],
    ['--date', ['--kind', 'note']],
    ['--link', ['--kind']],
  ])('add: %s does not take %j', (flag, next) => {
    const { project, raw } = newProject({ 'a.md': 'a', '.kermach/roadmap/t1.md': 'x' });
    const r = docs(project, 'add', 'a.md', flag, ...next);
    expect([r.status, r.out]).toEqual([1, '']);
    expect(r.err).toContain(`${flag}: нужно значение`);
    expect(raw()).toBe('');
  });
});

describe('the list is not a document of itself', { timeout: 60000 }, () => {
  const ITSELF: Record<Lang, string> = {
    ru: 'это сам список документов',
    uk: 'це сам список документів',
    en: 'this is the list of documents itself',
    de: 'das ist die Dokumentenliste selbst',
  };
  it.each(LANGS)('%s: add refuses the file of the list under any of its names', (lang) => {
    const { project, raw } = newProject({ 'a.md': 'a' }, lang);
    ok(project, 'add', 'a.md');
    const before = raw();
    fs.symlinkSync(path.join(project, '.kermach'), path.join(project, 'link'), 'junction');
    for (const [cwd, name] of [
      [project, '.kermach/documents.jsonl'],
      [path.join(project, '.kermach'), 'documents.jsonl'],
      [project, path.join(project, '.kermach', 'documents.jsonl')],
      [project, 'link/documents.jsonl'],
      ...(process.platform === 'win32' ? [[project, '.KERMACH\\Documents.JSONL']] : []),
    ]) {
      const r = docs(cwd, 'add', name, '--kind', 'note');
      expect([r.status, r.out], name).toEqual([1, '']);
      expect(r.err, name).toContain(ITSELF[lang]);
    }
    expect(raw()).toBe(before);
  });

  it('another file of this name is a document', () => {
    const { project } = newProject({ 'a.md': 'a', 'data/documents.jsonl': '{}\n' });
    ok(project, 'add', 'a.md');
    expect(ok(project, 'add', 'data/documents.jsonl')).toContain('добавлен');
  });
});

describe('the limit of the list and a .kermach folder that leads out', { timeout: 60000 }, () => {
  const LIMIT = 1024 * 1024;
  /** A list of exactly this many bytes: one record with a long key of a person. */
  const sized = (bytes: number) => {
    const line = (pad: string) => `${JSON.stringify({ path: 'a.md', note: pad })}\n`;
    return line('x'.repeat(bytes - Buffer.byteLength(line(''))));
  };

  it('a list of 1 MB is read, a larger one is neither read nor written', () => {
    const { project, put, raw } = newProject({ 'a.md': 'a', 'b.md': 'b' });
    put('.kermach/documents.jsonl', sized(LIMIT));
    expect(ok(project, 'list')).toContain('a.md');
    put('.kermach/documents.jsonl', sized(LIMIT + 1));
    for (const args of [['list'], ['find', 'a.md'], ['add', 'b.md'], ['old', 'a.md']]) {
      const r = docs(project, ...args);
      expect([r.status, r.out], args.join(' ')).toEqual([4, '']);
      expect(r.err, args.join(' ')).toContain('больше 1024 КБ');
    }
    expect(raw() === sized(LIMIT + 1)).toBe(true);
  });

  it('a record that would take the list over 1 MB is not written', () => {
    const { project, put, raw } = newProject({ 'a.md': 'a', 'b.md': 'b' });
    const left = sized(LIMIT - 20);
    put('.kermach/documents.jsonl', left);
    const r = docs(project, 'add', 'b.md');
    expect([r.status, r.out]).toEqual([4, '']);
    expect(r.err).toContain('не записано');
    expect(raw() === left).toBe(true);
  });

  it('a list behind a .kermach folder that leads out is not read and not changed', () => {
    const { project } = newProject({ 'a.md': 'a' });
    const away = path.join(work, `far${count}`);
    fs.renameSync(path.join(project, '.kermach'), away);
    const list = path.join(away, 'documents.jsonl');
    const left = `${JSON.stringify({ path: 'a.md', kind: 'zebra' })}\n`;
    fs.writeFileSync(list, left);
    fs.symlinkSync(away, path.join(project, '.kermach'), 'junction');
    for (const args of [['list'], ['find', 'zebra'], ['add', 'a.md', '--kind', 'note'], ['old', 'a.md']]) {
      const r = docs(project, ...args);
      expect([r.status, r.out], args.join(' ')).toEqual([4, '']);
      expect(r.err, args.join(' ')).toContain('.kermach ведёт за пределы проекта');
    }
    expect(fs.readFileSync(list, 'utf8')).toBe(left);
    expect(fs.readdirSync(away).sort()).toEqual(['documents.jsonl', 'roadmap']);
  });
});

describe('two processes write at once', { timeout: 120000 }, () => {
  const COUNT = 40;
  /** Two processes of the command code, started together. Before every step each waits for the other one. */
  const two = async (project: string, codes: [string, string]) => {
    const at = path.join(ROOT, 'plugins', 'roadmap', 'docs.js');
    const one = (me: number) => {
      const script = path.join(work, `child${count}-${me}.cjs`);
      fs.writeFileSync(
        script,
        `const fs = require('fs');
const path = require('path');
const docs = require(${JSON.stringify(at)});
const project = ${JSON.stringify(project)};
const step = (i) => {
  fs.writeFileSync(path.join(project, 'sub', 'at-${me}-' + i), '');
  const other = path.join(project, 'sub', 'at-${1 - me}-' + i);
  const until = Date.now() + 20000;
  while (!fs.existsSync(other)) if (Date.now() > until) throw new Error('the other process is gone');
};
for (let i = 0; i < ${COUNT}; i++) {
  step(i);
  ${codes[me]}
}
`,
      );
      return new Promise<string>((resolve, reject) => {
        execFile(process.execPath, [script], { env: named(), windowsHide: true, timeout: 90000 }, (e, _out, err) =>
          e ? reject(new Error(err || e.message)) : resolve(err),
        );
      });
    };
    await Promise.all([one(0), one(1)]);
  };
  const names = (p: string) => Array.from({ length: COUNT }, (_, i) => `${p}${i}.md`);

  it('add their own documents: every record is there, one to a line', async () => {
    const files = Object.fromEntries([...names('a'), ...names('b')].map((n) => [n, n]));
    const { project, records } = newProject({ ...files, 'sub/x.txt': 'x' });
    await two(project, [
      `docs.add(project, 'a' + i + '.md', {}, project);`,
      `docs.add(project, 'b' + i + '.md', {}, project);`,
    ]);
    const byName = (a: string, z: string) => a.localeCompare(z);
    expect(
      records()
        .map((r) => r.path)
        .sort(byName),
    ).toEqual([...names('a'), ...names('b')].sort(byName));
  });

  it('change the same documents: neither change is lost', async () => {
    const files = Object.fromEntries(names('a').map((n) => [n, n]));
    const { project } = newProject({ ...files, 'sub/x.txt': 'x' });
    for (const n of names('a')) ok(project, 'add', n);
    await two(project, [
      `docs.add(project, 'a' + i + '.md', { kind: 'note' }, project);`,
      `docs.mark(project, 'a' + i + '.md', false, project);`,
    ]);
    const all = [...require('../../plugins/roadmap/docs.js').read(project).docs.values()];
    expect(all.filter((d: { kind: string; old: boolean }) => d.kind === 'note' && d.old)).toHaveLength(COUNT);
  });

  it('while another process of the program writes, a write is refused and the list stays', () => {
    const { project, raw, put } = newProject({ 'a.md': 'a' });
    // A lock of a process that is alive: this one.
    put('.kermach/.documents.lock', JSON.stringify({ pid: process.pid, at: Date.now() }));
    const r = started(project, 'add', 'a.md');
    expect([r.status, r.out]).toEqual([4, '']);
    expect(r.err).toContain('другой процесс');
    expect(raw()).toBe('');
  });
});

describe('where the list is and what the command says', { timeout: 60000 }, () => {
  it('the nearest folder with .kermach is the project; without one the code is 3', () => {
    const { project, records } = newProject({ 'deep/er/a.md': 'a' });
    ok(path.join(project, 'deep', 'er'), 'add', 'a.md');
    expect(records()[0].path).toBe('deep/er/a.md');
    const bare = path.join(work, `bare${count}`);
    fs.mkdirSync(bare);
    fs.writeFileSync(path.join(bare, 'a.md'), 'a');
    const r = docs(bare, 'add', 'a.md');
    expect([r.status, r.out]).toEqual([3, '']);
    expect(r.err).toContain('.kermach');
    expect(fs.readdirSync(bare)).toEqual(['a.md']);
  });

  it('a wrong command is refused and help is printed', () => {
    const { project } = newProject();
    expect(docs(project, 'remove', 'a.md').status).toBe(1);
    expect(docs(project, 'list', 'a.md').status).toBe(1);
    for (const args of [[], ['--help'], ['add', '--help']]) {
      const out = ok(project, ...args);
      for (const c of ['add', 'list', 'find', 'old']) expect(out).toContain(`kermach docs ${c}`);
    }
    const all = spawnSync(process.execPath, [CLI, '--help'], { env: named(), encoding: 'utf8', windowsHide: true });
    expect(all.stdout).toContain('kermach docs add');
  });

  it('the program gives the command its words and its folder, and ends with its code', () => {
    const { project, records } = newProject({ 'deep/a.md': REPORT });
    const deep = path.join(project, 'deep');
    expect(started(deep, 'add', 'a.md', '--kind', 'two words')).toMatchObject({ status: 0, err: '' });
    expect(records()).toMatchObject([{ path: 'deep/a.md', kind: 'two words' }]);
    for (const args of [['list'], ['find', 'courier', 'city'], ['old', 'none.md'], ['add', '../../x.md'], ['remove']])
      expect(started(deep, ...args), args.join(' ')).toEqual(docs(deep, ...args));
    expect(started(project, 'old', 'none.md').status).toBe(4);
  });

  const SAID: Record<Lang, [string, string, string, string]> = {
    ru: ['Список документов пуст', '(устарел)', 'за пределы проекта', 'не нашлось'],
    uk: ['Список документів порожній', '(застарів)', 'за межі проєкту', 'не знайдено'],
    en: ['The list of documents is empty', '(outdated)', 'out of the project', 'no documents'],
    de: ['Die Dokumentenliste ist leer', '(veraltet)', 'aus dem Projekt hinaus', 'keine Dokumente'],
  };
  it.each(LANGS)('%s: the answers are in the board language', (lang) => {
    const [empty, outdated, outside, none] = SAID[lang];
    const { project } = newProject({ 'a.md': 'a' }, lang);
    expect(ok(project, 'list')).toContain(empty);
    ok(project, 'add', 'a.md');
    ok(project, 'old', 'a.md');
    expect(ok(project, 'list')).toContain(outdated);
    expect(ok(project, 'find', 'zebra')).toContain(none);
    expect(docs(project, 'add', '../x.md').err).toContain(outside);
  });

  it.each(LANGS)('%s: FORMAT describes the list and the commands', (lang) => {
    const text = fs.readFileSync(
      path.join(ROOT, 'plugins', 'roadmap', lang === 'ru' ? 'FORMAT.md' : `FORMAT.${lang}.md`),
      'utf8',
    );
    expect(text).toContain('.kermach\\documents.jsonl');
    for (const c of ['add', 'list', 'find', 'old']) expect(text).toContain(`kermach docs ${c}`);
    for (const key of ['path', 'kind', 'date', 'link', 'old']) expect(text).toContain(`\n| \`${key}\` |`);
  });
});
