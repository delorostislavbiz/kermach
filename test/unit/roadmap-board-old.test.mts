// An old board is read as before. The sample boards of the four languages are parsed and compared with the parse saved
// in test/fixtures/roadmap-board-old/; a card with header keys the program does not know keeps them through an edit.
// The two records of the "Conveyor" mode are no error in the board folder and are written to .kermach/reports/.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vite-plus/test';

const require = createRequire(import.meta.url);
const board = require('../../plugins/roadmap/board.js');
const ROOT = path.join(import.meta.dirname, '..', '..');
const SAVED = path.join(ROOT, 'test', 'fixtures', 'roadmap-board-old');
const LANGS = ['ru', 'uk', 'en', 'de'] as const;
type Lang = (typeof LANGS)[number];
const SAMPLES: Record<Lang, string> = { ru: 'samples', uk: 'samples.uk', en: 'samples.en', de: 'samples.de' };
/** «в работе» as an edit writes it on a board of each language. */
const IN_WORK: Record<Lang, string> = { ru: 'в работе', uk: 'в роботі', en: 'in progress', de: 'in Arbeit' };

/** The records the main session keeps in the "Conveyor" mode; old boards have them in the board folder. */
const CONVEYOR = ['РЕШЕНО-БЕЗ-ВАС.md', 'ИТОГ-f1.md', 'ИТОГ-f12.md'];
const ORCHESTRATOR: Record<Lang, string> = {
  ru: 'orchestrator.md',
  uk: 'orchestrator.uk.md',
  en: 'orchestrator.en.md',
  de: 'orchestrator.de.md',
};

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-board-old-'));
afterAll(() => fs.rmSync(work, { recursive: true, force: true }));

/** A new project with a copy of the sample board of one language. */
function copy(lang: Lang, name: string): { project: string; folder: string } {
  const project = path.join(work, `${name}-${lang}`);
  const folder = path.join(project, '.kermach', 'roadmap');
  fs.cpSync(path.join(ROOT, 'plugins', 'roadmap', SAMPLES[lang]), folder, { recursive: true });
  return { project, folder };
}

const bytes = (folder: string): Record<string, string> =>
  Object.fromEntries(fs.readdirSync(folder).map((n) => [n, fs.readFileSync(path.join(folder, n), 'base64')]));

/** The parse without what depends on where the project lies: a file path becomes the name inside the board folder. */
function portable(parsed: { root: string }): unknown {
  const { root, ...rest } = parsed;
  return JSON.parse(
    JSON.stringify(rest, (_key, v) =>
      typeof v === 'string' && v.startsWith(root + path.sep) ? v.slice(root.length + 1) : v,
    ),
  );
}

const isEmpty = (v: unknown): boolean =>
  v === '' || v === false || v === null || (typeof v === 'object' && Object.keys(v).length === 0);

/** `now` without the fields that the saved parse does not have and that are empty: a later field may be there, unset. */
function known(now: unknown, saved: unknown): unknown {
  if (!now || !saved || typeof now !== 'object' || typeof saved !== 'object') return now;
  if (Array.isArray(now)) return now.map((v, i) => known(v, (saved as unknown[])[i]));
  const was = saved as Record<string, unknown>;
  return Object.fromEntries(
    Object.entries(now)
      .filter(([k, v]) => k in was || !isEmpty(v))
      .map(([k, v]) => [k, known(v, was[k])]),
  );
}

describe('an old roadmap board', () => {
  it.each(LANGS)('%s: the samples are read as saved, and reading leaves the files as they were', (lang) => {
    const { project, folder } = copy(lang, 'read');
    const before = bytes(folder);
    const saved: unknown = JSON.parse(fs.readFileSync(path.join(SAVED, `${lang}.json`), 'utf8'));
    expect(known(portable(board.read(project)), saved)).toEqual(saved);
    expect(bytes(folder)).toEqual(before);
  });

  it.each(LANGS)('%s: an edit of a card keeps the header keys the program does not know', (lang) => {
    const { project, folder } = copy(lang, 'edit');
    const text = fs.readFileSync(path.join(SAVED, 't7.md'), 'utf8');
    const file = path.join(folder, 't7.md');
    fs.writeFileSync(file, text);
    const foreign = {
      sprint: '2026-w41',
      'x-tracker': 'https://tracker.example/7',
      team_list: '[cart, shipping]',
      empty_key: '',
    };
    const card = () => board.read(project).cards.find((c: { id: string }) => c.id === 't7');
    expect(card().extra).toEqual(foreign);

    // A key that is in the header, a key that is added to it, a field of the body.
    board.update(project, 't7', { status: 'в работе', closed: '2026-10-13', what: 'пересчитать доставку и налог.' });

    // Only the edited lines differ: the other keys, the comment and the body are as they were.
    expect(fs.readFileSync(file, 'utf8')).toBe(
      text
        .replace('status: в очереди', `status: ${IN_WORK[lang]}`)
        .replace('empty_key:\n---', 'empty_key:\nclosed: 2026-10-13\n---')
        .replace('Что сделать: пересчитать доставку.', 'Что сделать: пересчитать доставку и налог.'),
    );
    expect(card()).toMatchObject({ status: 'в работе', closed: '2026-10-13', extra: foreign });
  });
});

/** A copy of a sample board with the records of the "Conveyor" mode in the board folder. */
function conveyorCopy(lang: Lang, name: string): { project: string; folder: string } {
  const made = copy(lang, name);
  for (const n of CONVEYOR) fs.writeFileSync(path.join(made.folder, n), `# ${n}\n\n- t1: done\n`);
  return made;
}

describe('the records of the Conveyor mode', () => {
  it.each(LANGS)('%s: in the board folder they are no error and stay as they were', (lang) => {
    const clean = board.read(copy(lang, 'clean').project);
    const { project, folder } = conveyorCopy(lang, 'conveyor');
    const before = bytes(folder);
    const read = board.read(project);
    expect(read.errors).toEqual(clean.errors);
    expect(read.warnings).toEqual(clean.warnings);
    expect(bytes(folder)).toEqual(before);
  });

  it('any other file in the board folder is still a wrong name', () => {
    const { project, folder } = copy('ru', 'foreign');
    const names = [
      'notes.md',
      'РЕШЕНО.md',
      'РЕШЕНО-БЕЗ-ВАС.txt',
      'РЕШЕНО-БЕЗ-ВАС (копия).md',
      'ИТОГ.md',
      'ИТОГ-f.md',
      'ИТОГ-t3.md',
      'ИТОГ-f3.md.bak',
    ];
    for (const n of names) fs.writeFileSync(path.join(folder, n), 'x\n');
    // A folder under one of the two names is not a record.
    fs.mkdirSync(path.join(folder, 'ИТОГ-f2.md'));
    expect(
      board
        .read(project)
        .errors.map((e: { file: string }) => e.file)
        .sort(),
    ).toEqual([...names, 'ИТОГ-f2.md'].sort());
  });

  it('a watch that starts after the warm-up sees no change in them', async () => {
    const { project } = conveyorCopy('ru', 'watch');
    await board.prime(project);
    board.read(project, { primed: true });
    let changes = 0;
    const watching = board.watch(project, () => changes++, { poll: 50, delay: 50, fast: 20 });
    await new Promise((resolve) => setTimeout(resolve, 600));
    watching.close();
    expect(changes).toBe(0);
  });

  it.each(LANGS)('%s: the task of the main session puts them into .kermach/reports/', (lang) => {
    const text = fs.readFileSync(path.join(ROOT, 'plugins', 'roadmap', ORCHESTRATOR[lang]), 'utf8');
    expect(text).toContain('`{проект}\\.kermach\\reports\\РЕШЕНО-БЕЗ-ВАС.md`');
    expect(text).toContain('`{проект}\\.kermach\\reports\\ИТОГ-f<N>.md`');
    expect(text).not.toMatch(/\{папка\}(РЕШЕНО|ИТОГ)/);
  });

  // In the board folder they were no proof, as board files are not; the same holds where they are written now.
  it.each(CONVEYOR)('.kermach/reports/%s is no proof that a card is done', (name) => {
    const project = path.join(work, `proof-${name}`);
    fs.mkdirSync(path.join(project, '.kermach', 'reports'), { recursive: true });
    fs.writeFileSync(path.join(project, '.kermach', 'reports', name), 'done\n');
    const card = { id: 't1', kind: 'сделать', fields: {} };
    const checked = board.proofCheck(card, `.kermach/reports/${name}`, [project], { at: 0 });
    expect(checked).toMatchObject({ ok: false, code: 'не доказательство' });
  });
});
