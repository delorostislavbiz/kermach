// The header keys of a card about its place in the order: priority and complexity, each with its reason in a key of its own.
// The words are read in any board language and written in the language of the board; a complexity without a reason is a
// remark; a card without the keys is read and edited as before. The tasks that compose a roadmap ask for the keys.
// `roadmap new` runs from dist/bin/kermach.cjs: the build is made before the tests (`pnpm run build`).
import { spawnSync, type SpawnSyncReturns } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vite-plus/test';
import { removeFolder } from '../remove-folder.ts';

const require = createRequire(import.meta.url);
const guard = require('../guard.cjs');
const board = require('../../plugins/roadmap/board.js');
const prompt = require('../../plugins/roadmap/prompt.js');
const ROOT = path.join(import.meta.dirname, '..', '..');
const CLI = path.join(ROOT, 'dist', 'bin', 'kermach.cjs');
const LANGS = ['ru', 'uk', 'en', 'de'] as const;
type Lang = (typeof LANGS)[number];

/** The Russian word is the value inside the program; the others are how a board of each language writes it. */
const PRIORITY: Record<string, Record<Lang, string>> = {
  высокая: { ru: 'высокая', uk: 'висока', en: 'high', de: 'hoch' },
  обычная: { ru: 'обычная', uk: 'звичайна', en: 'normal', de: 'normal' },
  низкая: { ru: 'низкая', uk: 'низька', en: 'low', de: 'niedrig' },
};
const COMPLEXITY: Record<string, Record<Lang, string>> = {
  простая: { ru: 'простая', uk: 'проста', en: 'simple', de: 'einfach' },
  сложная: { ru: 'сложная', uk: 'складна', en: 'complex', de: 'komplex' },
};
const KEYS = ['priority', 'priority_why', 'complexity', 'complexity_why'] as const;
const EMPTY = { priority: '', priority_why: '', complexity: '', complexity_why: '' };
/** The remark about a complexity without a reason, in the language of the board. */
const NO_WHY: Record<Lang, (word: string) => string> = {
  ru: (w) => `complexity: «${w}» без причины — допишите complexity_why`,
  uk: (w) => `complexity: «${w}» без причини — допишіть complexity_why`,
  en: (w) => `complexity: "${w}" without a reason — add complexity_why`,
  de: (w) => `complexity: „${w}“ ohne Grund — complexity_why ergänzen`,
};
const PRIORITIES: Record<Lang, string> = {
  ru: 'допустимы высокая, обычная, низкая',
  uk: 'допустимі висока, звичайна, низька',
  en: 'allowed are high, normal, low',
  de: 'erlaubt sind hoch, normal, niedrig',
};
const COMPLEXITIES: Record<Lang, string> = {
  ru: 'допустимы простая, сложная',
  uk: 'допустимі проста, складна',
  en: 'allowed are simple, complex',
  de: 'erlaubt sind einfach, komplex',
};
/** Everything that a parse of the header could spoil: quotes, a colon, "#", a dash, brackets. */
const WHY = `it blocks "a: b" — [x] #1, 'y' - z`;

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-order-'));
afterAll(() => removeFolder(work));

let count = 0;
/** A new project with an empty board of one language. */
function newBoard(lang: Lang): { project: string; folder: string } {
  const project = path.join(work, `board-${++count}-${lang}`);
  const folder = path.join(project, '.kermach', 'roadmap');
  fs.mkdirSync(folder, { recursive: true });
  if (lang !== 'ru') fs.writeFileSync(path.join(folder, 'passport.md'), `---\nlang: ${lang}\n---\n`);
  return { project, folder };
}
const cardText = (...head: string[]): string =>
  ['---', 'id: t1', 'status: в очереди', ...head, '---', '# Card', 'Свободный текст.', ''].join('\n');
/** The card t1 with these header lines and the remarks about it. */
function readCard(lang: Lang, ...head: string[]) {
  const { project, folder } = newBoard(lang);
  fs.writeFileSync(path.join(folder, 't1.md'), cardText(...head));
  const read = board.read(project);
  expect(read.errors).toEqual([]);
  expect(read.cards).toHaveLength(1);
  const warnings = read.warnings
    .filter((w: { file: string }) => w.file === 't1.md')
    .map((w: { reason: string }) => w.reason);
  return { project, folder, card: read.cards[0], warnings };
}
/** The header lines of a card file about its order. */
const orderLines = (folder: string, id = 't1'): string[] =>
  fs
    .readFileSync(path.join(folder, `${id}.md`), 'utf8')
    .split('\n')
    .filter((l) => /^(priority|complexity)/.test(l));

describe('the order keys of a card are read', () => {
  // A board of every language with the words of every language.
  const pairs = LANGS.flatMap((lang) => LANGS.map((of) => [lang, of] as const));
  it.each(pairs)('%s board, %s words', (lang, of) => {
    for (const [priority, said] of Object.entries(PRIORITY)) {
      const { card, warnings } = readCard(lang, `priority: ${said[of].toUpperCase()}`, `priority_why: ${WHY}`);
      expect(card).toMatchObject({ priority, priority_why: WHY });
      expect(warnings).toEqual([]);
    }
    for (const [complexity, said] of Object.entries(COMPLEXITY)) {
      const { card, warnings } = readCard(lang, `complexity: ${said[of]}`, `complexity_why: ${WHY}`);
      expect(card).toMatchObject({ complexity, complexity_why: WHY, extra: {} });
      expect(warnings).toEqual([]);
    }
  });

  it.each(LANGS)('%s: a complexity without a reason is a remark, the card stays on the board', (lang) => {
    for (const head of [[], ['complexity_why:'], ['complexity_why: —']]) {
      const { card, warnings } = readCard(lang, `complexity: ${COMPLEXITY['сложная'][lang]}`, ...head);
      expect(card).toMatchObject({ complexity: 'сложная', complexity_why: '' });
      expect(warnings).toEqual([NO_WHY[lang](COMPLEXITY['сложная'][lang])]);
    }
  });

  it('a priority needs no reason', () => {
    const { card, warnings } = readCard('ru', 'priority: высокая');
    expect(card).toMatchObject({ priority: 'высокая', priority_why: '' });
    expect(warnings).toEqual([]);
  });

  it.each(LANGS)('%s: a wrong word is one remark, the card stays on the board', (lang) => {
    const { card, warnings } = readCard(lang, 'priority: urgent', 'complexity: huge');
    expect(card).toMatchObject(EMPTY);
    expect(warnings).toEqual([
      `priority: «urgent» — ${PRIORITIES[lang]}`,
      `complexity: «huge» — ${COMPLEXITIES[lang]}`,
    ]);
  });
});

describe('a card without the order keys', () => {
  it.each([[[]], [['priority:', 'priority_why: —', 'complexity:', 'complexity_why:']]])(
    'has them empty: %j',
    (head) => {
      const { card, warnings } = readCard('uk', ...head);
      expect(card).toMatchObject({ ...EMPTY, extra: {} });
      expect(warnings).toEqual([]);
    },
  );

  it('gets none of them from an edit or as a new card', () => {
    const { project, folder } = readCard('ru', 'sprint: 7');
    board.update(project, 't1', { status: 'в работе' });
    expect(fs.readFileSync(path.join(folder, 't1.md'), 'utf8')).toBe(
      cardText('sprint: 7').replace('в очереди', 'в работе'),
    );
    const id = board.create(project, 'card', { title: 'Second' });
    expect(orderLines(folder, id)).toEqual([]);
  });
});

const lines = (lang: Lang, priority: string, complexity: string, why = WHY): string[] => [
  `priority: ${PRIORITY[priority][lang]}`,
  `priority_why: ${why}`,
  `complexity: ${COMPLEXITY[complexity][lang]}`,
  `complexity_why: ${why}`,
];

describe('the order keys of a card are written', () => {
  it.each(LANGS)('%s: in the words of the board, the reasons as given', (lang) => {
    const { project, folder } = newBoard(lang);
    const id = board.create(project, 'card', {
      title: 'New',
      priority: 'high',
      priority_why: WHY,
      complexity: 'сложная',
      complexity_why: WHY,
    });
    expect(orderLines(folder, id)).toEqual(lines(lang, 'высокая', 'сложная'));

    // An edit of another field leaves them as they are.
    board.update(project, id, { status: 'в работе', what: 'другое.' });
    expect(orderLines(folder, id)).toEqual(lines(lang, 'высокая', 'сложная'));

    const card = board.update(project, id, { priority: 'low', complexity: 'простая' });
    expect(orderLines(folder, id)).toEqual(lines(lang, 'низкая', 'простая'));
    expect(card).toMatchObject({ priority: 'низкая', complexity: 'простая', complexity_why: WHY });
  });

  it('a reason of two lines is refused, no number is spent', () => {
    const { project, folder } = newBoard('ru');
    expect(() => board.create(project, 'card', { title: 'New', complexity_why: 'a\nb' })).toThrow('одна строка');
    expect(fs.readdirSync(folder)).toEqual([]);
  });

  it('a change of the board language changes the words only', () => {
    const { project, folder } = readCard('ru', ...lines('ru', 'обычная', 'сложная'));
    const was = board.read(project).cards[0];
    for (const lang of ['de', 'uk', 'en', 'ru'] as const) {
      board.setLang(project, lang);
      expect(orderLines(folder)).toEqual(lines(lang, 'обычная', 'сложная'));
      expect(board.read(project).cards[0]).toEqual(was);
    }
  });
});

describe('the format and the tasks of an agent', () => {
  const fileOf = (base: string, lang: Lang): string =>
    path.join(ROOT, 'plugins', 'roadmap', lang === 'ru' ? `${base}.md` : `${base}.${lang}.md`);

  it.each(LANGS)('%s: the format names the keys and the words', (lang) => {
    const text = fs.readFileSync(fileOf('FORMAT', lang), 'utf8');
    for (const key of KEYS) expect(text).toContain(`\n| \`${key}\` |`);
    const rows = text.split('\n');
    for (const said of [...Object.values(PRIORITY), ...Object.values(COMPLEXITY)])
      expect(rows).toContain(`| ${LANGS.map((l) => `\`${said[l]}\``).join(' | ')} |`);
  });

  it.each(LANGS)('%s: the tasks that make cards ask for the keys in the words of the language', (lang) => {
    const { project } = newBoard(lang);
    for (const name of ['compose', 'adopt', 'newcard'] as const) {
      const made = prompt[name](project, { lang });
      expect(made.error).toBeUndefined();
      for (const key of KEYS) expect(made.text, `${name}: ${key}`).toContain(`\`${key}\``);
      for (const said of [...Object.values(PRIORITY), ...Object.values(COMPLEXITY)])
        expect(made.text, `${name}: ${said[lang]}`).toContain(`\`${said[lang]}\``);
    }
  });
});

/** An environment with a test pipe and data folder named, outside any Kermach terminal. */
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
const roadmap = (project: string, ...args: string[]): SpawnSyncReturns<string> =>
  spawnSync(process.execPath, [CLI, 'roadmap', ...args], {
    cwd: project,
    env: named(),
    encoding: 'utf8',
    windowsHide: true,
    timeout: 30000,
  });

const newCard = (project: string, ...args: string[]): SpawnSyncReturns<string> => roadmap(project, 'new', 't', ...args);

describe('kermach roadmap new t', { timeout: 120000 }, () => {
  const flags = ['--priority', 'high', '--priority-why', 'so', '--complexity', 'simple', '--complexity-why', 'so'];

  it.each(LANGS)('%s: writes the keys', (lang) => {
    const { project, folder } = newBoard(lang);
    const r = newCard(project, 'New', ...flags);
    expect([r.status, r.stderr]).toEqual([0, '']);
    expect(orderLines(folder)).toEqual(lines(lang, 'высокая', 'простая', 'so'));
  });

  it('writes them into a card from a note too', () => {
    const { project, folder } = newBoard('en');
    const note = board.create(project, 'decision', { title: 'A note', type: 'заметка', text: 'x' });
    const r = newCard(project, '--from-note', note, ...flags);
    expect([r.status, r.stderr]).toEqual([0, '']);
    expect(orderLines(folder)).toEqual(lines('en', 'высокая', 'простая', 'so'));
  });

  it.each(LANGS)('%s: a wrong word is refused, no card is made', (lang) => {
    const { project, folder } = newBoard(lang);
    const before = fs.readdirSync(folder);
    for (const [flag, allowed] of [
      ['--priority', PRIORITIES[lang]],
      ['--complexity', COMPLEXITIES[lang]],
    ]) {
      const r = newCard(project, 'New', flag, 'robot', '--complexity-why', 'so');
      expect(r.status).toBe(1);
      expect(r.stderr).toContain(`${flag}: «robot» — ${allowed}`);
    }
    expect(fs.readdirSync(folder)).toEqual(before);
  });

  it.each(LANGS)('%s: a complexity without a reason is refused, no card is made', (lang) => {
    const { project, folder } = newBoard(lang);
    const before = fs.readdirSync(folder);
    const r = newCard(project, 'New', '--complexity', COMPLEXITY['простая'][lang]);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain(
      NO_WHY[lang](COMPLEXITY['простая'][lang])
        .replace('complexity_why', '--complexity-why')
        .replace('complexity:', '--complexity:'),
    );
    expect(fs.readdirSync(folder)).toEqual(before);
  });

  it('a flag without a value is refused, the help names the flags', () => {
    const { project, folder } = newBoard('ru');
    const names = ['--priority', '--priority-why', '--complexity', '--complexity-why'];
    for (const f of names)
      for (const args of [[f], [f, ' '], [f, '--check-heavy']])
        expect(newCard(project, 'New', ...args).status, args.join(' ')).toBe(1);
    expect(fs.readdirSync(folder)).toEqual([]);
    const help = roadmap(project, '--help').stdout;
    for (const f of names) expect(help).toContain(`${f} `);
  });
});
