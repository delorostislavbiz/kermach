// An old board is read as before. The sample boards of the four languages are parsed and compared with the parse saved
// in test/fixtures/roadmap-board-old/; a card with header keys the program does not know keeps them through an edit.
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
