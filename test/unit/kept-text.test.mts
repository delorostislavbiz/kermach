// What a person or another program has written into a file of the project is not lost when the program writes there too: a file that
// has changed since it was read is read again, and a write that was cut short leaves the whole new text beside the file.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';

const require = createRequire(import.meta.url);
const { ownTemp } = require('../own-temp.cjs');
const OWN = path.join(import.meta.dirname, '..', '..', 'plugins', 'roadmap', 'own-files.js');
const own = require(OWN);
const board = require('../../plugins/roadmap/board.js');
const credits = require('../../plugins/credits/main.js');
const batch = require('../../plugins/credits/batch.js');
const tasks = require('../../plugins/tasks/store.js');
const work = fs.realpathSync.native(fs.mkdtempSync(path.join(ownTemp(), 'kept-text-')));
let made = 0;
const project = () => {
  const dir = path.join(work, `p${++made}`);
  fs.mkdirSync(path.join(dir, '.kermach', 'roadmap'), { recursive: true });
  return dir;
};
afterEach(() => vi.restoreAllMocks());

const busy = () => Object.assign(new Error('busy'), { code: 'EBUSY' });
/** Another program holds the file at the first rename over it, and `then` happens meanwhile, as often as told. */
const meanwhile = (file: string, then: () => void, times = 1) => {
  const rename = fs.renameSync;
  let left = times;
  vi.spyOn(fs, 'renameSync').mockImplementation((from, to) => {
    if (path.resolve(String(to)) !== path.resolve(file) || left-- <= 0) return rename(from, to);
    then();
    throw busy();
  });
};
const text = (file: string) => fs.readFileSync(file, 'utf8');
const beside = (file: string) => fs.readdirSync(path.dirname(file)).filter((n) => n.endsWith('.tmp'));

const job = (dir: string) => {
  credits.add(dir, { title: 'job', kind: 'агент', body: 'What to do' });
  const file = path.join(dir, '.kermach', 'credits', 'c1.md');
  credits.patchHead(file, { status: 'прошло', copy: dir, session: '11111111-1111-1111-1111-111111111111' });
  return file;
};
const task = (dir: string) => {
  tasks.add(dir, { title: 'task', body: 'What to do' });
  return path.join(dir, '.kermach', 'tasks', 'k1.md');
};
const attached = (dir: string) => {
  fs.writeFileSync(path.join(dir, 'a.txt'), 'a');
  fs.writeFileSync(path.join(dir, 'b.txt'), 'b');
  const file = task(dir);
  tasks.attach(dir, 'k1', path.join(dir, 'a.txt'));
  return file;
};
const add = (line: string) => (file: string) => fs.appendFileSync(file, line);
const swap = (from: string, to: string) => (file: string) => fs.writeFileSync(file, text(file).replace(from, to));

/** What is written, by whom meanwhile, and what is in the file then. */
const CASES: [string, (dir: string) => string, (dir: string) => unknown, (file: string) => void, string[]][] = [
  [
    'the header of a job',
    job,
    (d) => credits.patchHead(path.join(d, '.kermach', 'credits', 'c1.md'), { result: 'ok' }),
    add('mine\n'),
    ['result: ok', 'mine'],
  ],
  [
    'the title of a job',
    job,
    (d) => credits.edit(d, 'c1', { title: 'other' }),
    add('mine\n'),
    ['title: other', '# other', 'mine'],
  ],
  [
    'the remarks',
    job,
    (d) => credits.redoAdd(d, 'c1', 'More work'),
    add('mine\n'),
    ['mine', '## Доработка 1', 'More work'],
  ],
  [
    'the remarks after remarks',
    job,
    (d) => credits.redoAdd(d, 'c1', 'More work'),
    add('\n## Доработка 1 · 2026-12-30 10:00\nЗамечания:\nFirst\nИтог: прошло — ok\n'),
    ['First', '## Доработка 2', 'More work'],
  ],
  ['a field of a task', task, (d) => tasks.edit(d, 'k1', { title: 'other' }), add('mine\n'), ['title: other', 'mine']],
  ['a comment', task, (d) => tasks.comment(d, 'k1', 'hello'), swap('What to do', 'mine'), ['mine', 'hello']],
  [
    'a comment after a comment',
    task,
    (d) => tasks.comment(d, 'k1', 'hello'),
    add('\n## Комментарии\n- 2026-12-30 10:00 mine\n'),
    ['mine', 'hello'],
  ],
  [
    'a description',
    task,
    (d) => tasks.describe(d, 'k1', 'other'),
    add('\n## Комментарии\n- 2026-12-30 10:00 mine\n'),
    ['other', 'mine'],
  ],
  [
    'an attachment',
    attached,
    (d) => tasks.attach(d, 'k1', path.join(d, 'b.txt')),
    swap('files: [a.txt]', 'files: [a.txt, mine.txt]'),
    ['files: [a.txt, mine.txt, b.txt]'],
  ],
  [
    'a removed attachment',
    attached,
    (d) => tasks.detach(d, 'k1', 'a.txt'),
    swap('files: [a.txt]', 'files: [a.txt, mine.txt]'),
    ['files: [mine.txt]'],
  ],
  [
    'a section',
    (d) => {
      tasks.importCsv(d, 'TYPE,CONTENT\nsection,first\n');
      return path.join(d, '.kermach', 'tasks', 'sections.md');
    },
    (d) => tasks.importCsv(d, 'TYPE,CONTENT\nsection,other\n'),
    add('- s2 mine\n'),
    ['- s1 first', '- s2 mine', '- s3 other'],
  ],
  [
    'what git leaves out',
    (d) => {
      fs.writeFileSync(path.join(d, '.gitignore'), 'a\n');
      return path.join(d, '.gitignore');
    },
    (d) => batch.ignore(d),
    add('mine\n'),
    ['a', 'mine', '.kermach/batch/'],
  ],
  [
    'what a card was given',
    (d) => path.join(d, '.kermach', 'roadmap', `${board.create(d, 'card', { title: 'card', what: 'text' })}.md`),
    (d) => {
      board.addServed(d, 't1', ['d1']);
      board.addServed(d, 't1', ['d2']);
    },
    swap('text', 'text and mine'),
    ['text and mine', 'served: [d1, d2]'],
  ],
  [
    'a dropped note',
    (d) => {
      const id = board.create(d, 'decision', { type: 'заметка', title: 'note', text: 'text' });
      return path.join(d, '.kermach', 'roadmap', `${id}.md`);
    },
    (d) => board.noteDrop(d, 'd1', 'no need'),
    swap('text', 'text\nmine'),
    ['mine', 'no need'],
  ],
];

describe('a file that was changed while it is written', () => {
  it.each(CASES)('%s: both are in it', (_what, start, write, other, both) => {
    const dir = project();
    const file = start(dir);
    meanwhile(file, () => other(file));
    write(dir);
    for (const s of both) expect(text(file)).toContain(s);
    expect(beside(file)).toEqual([]);
  });

  it('that is changed all the time is left as it is, with the reason', () => {
    const dir = project();
    const file = job(dir);
    meanwhile(file, () => fs.appendFileSync(file, 'mine\n'), 1000);
    expect(() => credits.patchHead(file, { result: 'ok' })).toThrow('поменяли во время записи (c1.md)');
    expect(text(file)).toContain('mine');
    expect(text(file)).not.toContain('result: ok');
    expect(beside(file)).toEqual([]);
  });

  it('a task that is changed while it goes to the trash goes there as it is now', () => {
    const dir = project();
    const file = task(dir);
    meanwhile(path.join(dir, '.kermach', 'tasks', 'trash', 'k1.md'), () => fs.appendFileSync(file, 'mine\n'));
    tasks.remove(dir, 'k1');
    expect(text(path.join(dir, '.kermach', 'tasks', 'trash', 'k1.md'))).toContain('mine');
    expect(fs.existsSync(file)).toBe(false);
  });
});

describe('a file that another program holds', () => {
  const AT = path.join('.kermach', 'credits', 'c1.md');
  const OLD = `old ${'a'.repeat(300)}\n`;
  const NEW = `new ${'b'.repeat(200)}\n`;
  /** The process that writes ends at a call of fs, before it, after it or half way through. */
  const broken = (home: string, call: string, when: 'before' | 'half' | 'after') => {
    const code = `const fs = require('fs'); const own = require(process.argv[1]);
      const file = require('path').join(process.argv[2], process.argv[3]);
      const rename = fs.renameSync;
      fs.renameSync = (a, b) => { if (b === file) throw Object.assign(new Error('busy'), { code: 'EBUSY' }); return rename(a, b); };
      const open = fs.openSync; let held = -1;
      fs.openSync = (...a) => { const fd = open(...a); if (a[0] === file && a[1] === 'r+') held = fd; return fd; };
      const real = fs[process.argv[5]];
      fs[process.argv[5]] = (...a) => { if (a[0] !== held) return real(...a);
        if (process.argv[6] === 'after') real(...a);
        if (process.argv[6] === 'half') real(a[0], a[1], 0, 50, 0);
        process.exit(7); };
      own.write(process.argv[2], process.argv[3], process.argv[4]);`;
    return spawnSync(process.execPath, ['-e', code, OWN, home, AT, NEW, call, when], {
      encoding: 'utf8',
      windowsHide: true,
    });
  };
  const start = () => {
    const home = project();
    own.write(home, AT, OLD);
    return { home, file: path.join(home, AT) };
  };

  const HALF = /c1\.md записан не до конца.*\.tmp.*\.was\.tmp/;
  const all = (file: string) => [file, ...beside(file).map((n) => path.join(path.dirname(file), n))].map(text);
  it.each([
    ['ftruncateSync', 'before'],
    ['writeSync', 'half'],
    ['writeSync', 'after'],
  ] as const)('the process ends at %s, %s it: both whole texts are there, and the next write says so', (call, when) => {
    const p = start();
    const r = broken(p.home, call, when);
    expect(r.status, r.stderr).toBe(7);
    const left = all(p.file);
    expect(left).toEqual(expect.arrayContaining([NEW, OLD]));
    expect(() => own.change(p.home, AT, (t: string) => `${t}more\n`)).toThrow(HALF);
    expect(() => own.write(p.home, AT, 'other')).toThrow(HALF);
    expect(all(p.file)).toEqual(left);
    // The person has put one of them into the file.
    fs.writeFileSync(p.file, NEW);
    own.change(p.home, AT, (t: string) => `${t}more\n`);
    expect(all(p.file)).toEqual([`${NEW}more\n`]);
  });

  it('the process ends when all is written: the next write starts from it and takes away what is left', () => {
    const p = start();
    expect(broken(p.home, 'ftruncateSync', 'after').status).toBe(7);
    expect(text(p.file)).toBe(NEW);
    own.change(p.home, AT, (t: string) => `${t}more\n`);
    expect(all(p.file)).toEqual([`${NEW}more\n`]);
  });

  it('the process ends before the file is touched: it is as it was, and the new text stays beside it', () => {
    const p = start();
    expect(broken(p.home, 'writeSync', 'before').status).toBe(7);
    expect(text(p.file)).toBe(OLD);
    own.change(p.home, AT, (t: string) => `${t}more\n`);
    expect(all(p.file)).toEqual([`${OLD}more\n`, NEW]);
  });

  it.each([`${OLD}more\n`, NEW])(
    'the process ends while the old text is put beside the file: the file is whole, and the next write goes on',
    (next) => {
      const p = start();
      const code = `const fs = require('fs'); const own = require(process.argv[1]);
        const rename = fs.renameSync; const file = require('path').join(process.argv[2], process.argv[3]);
        fs.renameSync = (a, b) => { if (b === file) throw Object.assign(new Error('busy'), { code: 'EBUSY' }); return rename(a, b); };
        const real = fs.writeFileSync;
        fs.writeFileSync = (to, data, o) => { if (String(data) !== process.argv[5]) return real(to, data, o);
          real(to, String(data).slice(0, 50), o);
          process.exit(7); };
        own.write(process.argv[2], process.argv[3], process.argv[4]);`;
      const r = spawnSync(process.execPath, ['-e', code, OWN, p.home, AT, next, OLD], {
        encoding: 'utf8',
        windowsHide: true,
      });
      expect(r.status, r.stderr).toBe(7);
      expect(all(p.file)).toEqual(expect.arrayContaining([OLD, next, OLD.slice(0, 50)]));
      own.change(p.home, AT, (t: string) => `${t}other\n`);
      // Only the new text stays, as after any break before the file is touched.
      expect(all(p.file)).toEqual([`${OLD}other\n`, next]);
    },
  );

  it('files that came with the project never get into another one', () => {
    const dir = project();
    const file = job(dir);
    const id = path.join(path.dirname(file), '.c1.md.999999999.0123456789ab');
    fs.writeFileSync(`${id}.was.tmp`, text(file));
    fs.writeFileSync(`${id}.tmp`, text(file).replace('What to do', 'Something else'));
    credits.patchHead(file, { result: 'ok' });
    expect(text(file)).toContain('What to do');
    expect(text(file)).not.toContain('Something else');
  });

  it('a file that another process is writing right now is left to it', () => {
    const p = start();
    const id = path.join(path.dirname(p.file), `.c1.md.${process.ppid}.0123456789ab`);
    fs.writeFileSync(`${id}.tmp`, NEW);
    fs.writeFileSync(`${id}.was.tmp`, OLD);
    own.change(p.home, AT, (t: string) => `${t}more\n`);
    expect(text(p.file)).toBe(`${OLD}more\n`);
    expect(beside(p.file)).toHaveLength(2);
  });

  it('what a person has written after the break stays, and the text of the program stays beside it', () => {
    const p = start();
    broken(p.home, 'writeSync', 'after');
    fs.writeFileSync(p.file, 'mine\n');
    own.change(p.home, AT, (t: string) => `${t}more\n`);
    expect(text(p.file)).toBe('mine\nmore\n');
    expect(beside(p.file).map((n) => text(path.join(path.dirname(p.file), n)))).toEqual([NEW]);
  });

  it('a write that fails half way puts back what was there', () => {
    const p = start();
    meanwhile(p.file, () => {}, 1000);
    const real = fs.ftruncateSync;
    vi.spyOn(fs, 'ftruncateSync').mockImplementationOnce((fd, n) => {
      real(fd, n);
      throw new Error('no space');
    });
    expect(() => own.write(p.home, AT, NEW)).toThrow('no space');
    expect(text(p.file)).toBe(OLD);
    expect(beside(p.file)).toEqual([]);
  });

  it('is written in place, and a change made while it was held is not lost', () => {
    const p = start();
    meanwhile(p.file, () => {}, 1000);
    own.write(p.home, AT, NEW);
    expect(text(p.file)).toBe(NEW);
    own.change(p.home, AT, () => 'c\n');
    expect(text(p.file)).toBe('c\n');
    expect(beside(p.file)).toEqual([]);
  });
});
