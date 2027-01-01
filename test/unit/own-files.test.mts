// The files the program writes into the folder of a project go through plugins/roadmap/own-files.js. The list below names every other place
// that writes a file by itself, with the reason: a new one makes the test fail until it goes through own-files.js or is named here.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';

const require = createRequire(import.meta.url);
const { ownTemp } = require('../own-temp.cjs');
const own = require('../../plugins/roadmap/own-files.js');
const tasks = require('../../plugins/tasks/store.js');
const work = fs.realpathSync.native(fs.mkdtempSync(path.join(ownTemp(), 'own-files-')));
const top = path.join(import.meta.dirname, '..', '..');

const DATA = 'the data folder of the program, or a temporary folder';
const LOCK = 'a lock: a new file only, in a folder that was looked at';
const PERSON = 'a file that a person has named';
const MAP = 'the code map: looks at its folder itself, each new file is made as a new one';
const WRITES: Record<string, [number, string]> = {
  'bin/src/kermach.ts': [3, DATA],
  'plugins/automations/app.js': [1, DATA],
  'plugins/automations/browser.js': [3, DATA],
  'plugins/automations/copy.js': [1, 'the folder of the copies, beside the project'],
  'plugins/automations/events.js': [1, 'opens a file to see whether it is still being written, and writes nothing'],
  'plugins/automations/run.js': [10, `${DATA}; ${LOCK}`],
  'plugins/automations/schedule.js': [1, DATA],
  'plugins/automations/spend.js': [16, DATA],
  'plugins/automations/store.js': [
    13,
    `${DATA}; the rename of a folder of an automation, both places looked at before`,
  ],
  'plugins/browser/cli.js': [5, `${DATA}; ${PERSON}`],
  'plugins/browser/main.js': [10, `${DATA}; ${PERSON}`],
  'plugins/browser/marks.js': [4, DATA],
  'plugins/browser/perms.js': [4, DATA],
  'plugins/browser/shared.js': [4, DATA],
  'plugins/credits/batch.js': [11, DATA],
  'plugins/credits/main.js': [3, DATA],
  'plugins/credits/origin.js': [5, DATA],
  'plugins/credits/request.js': [2, DATA],
  'plugins/git/enable.js': [1, 'looks itself: a link and a file with a second name are refused'],
  'plugins/git/multi.js': [3, DATA],
  'plugins/git/status.js': [1, DATA],
  'plugins/history/index-db.js': [1, DATA],
  'plugins/history/main.js': [4, DATA],
  'plugins/limits/continue.js': [3, DATA],
  'plugins/markdown/main.js': [8, `${DATA}; ${PERSON}`],
  'plugins/roadmap/board.js': [
    5,
    `the rename of a new file of own-files.js; ${LOCK}; the folder of a backup, looked at before`,
  ],
  'plugins/roadmap/check-allow.js': [3, DATA],
  'plugins/roadmap/check-close.js': [2, DATA],
  'plugins/roadmap/check-run.js': [1, DATA],
  'plugins/roadmap/codemap/asked.js': [7, MAP],
  'plugins/roadmap/codemap/index.js': [4, MAP],
  'plugins/roadmap/codemap/skip.js': [1, MAP],
  'plugins/roadmap/codemap/worker.js': [4, MAP],
  'plugins/roadmap/copy-proofs.js': [1, 'the rename of a new file of own-files.js'],
  'plugins/roadmap/grader.js': [5, `${DATA}; the rename of a new file of own-files.js`],
  'plugins/roadmap/main.js': [9, DATA],
  'plugins/roadmap/own-files.js': [9, 'the place itself'],
  'plugins/roadmap/patterns.js': [3, DATA],
  'plugins/roadmap/prompt.js': [
    2,
    'the pointer of the code map, in the background: a new file only, its folder is looked at before',
  ],
  'plugins/tasks/app.js': [15, DATA],
  'plugins/tasks/store.js': [1, 'the rename of a task out of the trash, both folders looked at before'],
};
const WRITE =
  /(?:\b(?:fsp?|promises)|\brequire\('(?:node:)?fs(?:\/promises)?'\))\.(?:promises\.)?(?:writeFile|appendFile|copyFile|cp|rename|mkdir|link|symlink|truncate|createWriteStream)(?:Sync)?\(|(?<![.\w])(?:writeFile|appendFile|copyFile|cp|rename|mkdir|link|symlink|truncate)Sync\(|\bopenSync\([^)]*'(?:[wa]|r\+)/g;

describe('the files the program writes into a project', () => {
  it('go through own-files.js: every other place that writes is named with its reason', () => {
    const found: Record<string, number> = {};
    for (const dir of ['plugins', 'bin/src'])
      for (const n of fs.readdirSync(path.join(top, dir), { recursive: true }) as string[]) {
        if (!/\.[cm]?[jt]s$/.test(n) || /node_modules|vendor/.test(n)) continue;
        const file = `${dir}/${n.split(path.sep).join('/')}`;
        const count = (fs.readFileSync(path.join(top, file), 'utf8').match(WRITE) ?? []).length;
        if (count) found[file] = count;
      }
    expect(found).toEqual(Object.fromEntries(Object.entries(WRITES).map(([file, [count]]) => [file, count])));
  });

  it.each([
    "fs.writeFileSync(f, '')",
    'await fs.promises.mkdir(f)',
    "require('fs').mkdirSync(f)",
    "require('node:fs').promises.rename(a, b)",
    'renameSync(a, b)',
    "fs.openSync(f, 'wx')",
  ])('a place that writes is found: %s', (line) => expect(line.match(WRITE)).toHaveLength(1));

  it.each(['ru', 'uk', 'en', 'de'])('%s: the refusal is in the language of the board', (lang) => {
    const [dir, other] = [path.join(work, lang), path.join(work, `${lang}-other`)];
    fs.mkdirSync(path.join(dir, '.kermach', 'roadmap'), { recursive: true });
    fs.mkdirSync(other);
    fs.writeFileSync(path.join(dir, '.kermach', 'roadmap', 'passport.md'), `---\nlang: ${lang}\n---\n# P\n`);
    fs.symlinkSync(other, path.join(dir, '.kermach', 'tasks'), 'junction');
    const words = {
      ru: 'за пределами проекта',
      uk: 'за межами проєкту',
      en: 'outside of the project',
      de: 'außerhalb des Projekts',
    };
    let said = '';
    try {
      tasks.add(dir, { title: 'a' });
    } catch (e) {
      said = (e as Error).message;
    }
    expect(said).toContain(words[lang as keyof typeof words]);
    expect(said).toContain('.kermach/tasks');
    expect(fs.readdirSync(other)).toEqual([]);
  });

  it('a file outside of a folder .kermach has no place', () => {
    expect(() => own.placeOf(path.join(work, 'a', 'b', 'c.md'))).toThrow('c.md');
  });
});

/** The short name Windows keeps beside a long one, '' if the disk keeps none. */
const shortOf = (dir: string) => {
  if (process.platform !== 'win32') return '';
  const say = '(New-Object -ComObject Scripting.FileSystemObject).GetFolder($env:LONG_DIR).ShortPath';
  const got = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', say], {
    encoding: 'utf8',
    windowsHide: true,
    env: { ...process.env, LONG_DIR: dir },
  }).trim();
  return got.toLowerCase() === dir.toLowerCase() ? '' : got;
};

describe('a project named by its short name', { timeout: 30_000 }, () => {
  const dir = path.join(work, 'a project with a long name');
  fs.mkdirSync(dir);
  const short = shortOf(dir);
  const why = short ? '' : ' (skipped: this disk keeps no short names)';

  it.skipIf(!short)(`is the same project: its files are written, a link in it is refused${why}`, () => {
    expect(tasks.add(short, { title: 'a' })).toBe('k1');
    tasks.edit(short, 'k1', { title: 'b' });
    expect(tasks.read(dir)).toMatchObject([{ id: 'k1', head: { title: 'b' } }]);
    const other = path.join(work, 'short-other');
    fs.mkdirSync(other);
    fs.symlinkSync(other, path.join(dir, '.kermach', 'credits'), 'junction');
    expect(own.leaves(short, path.join('.kermach', 'credits', 'c1.md'))).toBe(path.join('.kermach', 'credits'));
  });

  it.skipIf(!short)(`has the answer given to it by its long name, and the other way round${why}`, () => {
    const trust = require('../../dist/main/folder-trust.js') as typeof import('../../main/folder-trust.ts');
    const data = path.join(work, 'data');
    trust.sayTrust(data, trust.lookAt(dir), 'yes');
    expect(trust.trustOf(data, short).st).toBe('yes');
    trust.sayTrust(data, trust.lookAt(short), 'no');
    expect(trust.trustOf(data, dir).st).not.toBe('yes');
  });
});
