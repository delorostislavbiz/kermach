// The header keys of a card about its check: check_run, the command in one line; check_by, who decides, with a reason
// after a dash; check_heavy. The words are read in any board language and written in the language of the board, a wrong
// word is a remark and the card stays on the board, a card without the keys is read and edited as before.
// `roadmap new` runs from dist/bin/kermach.cjs: the build is made before the tests (`pnpm run build`).
import { spawnSync, type SpawnSyncReturns } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vite-plus/test';

const require = createRequire(import.meta.url);
const guard = require('../guard.cjs');
const board = require('../../plugins/roadmap/board.js');
const ROOT = path.join(import.meta.dirname, '..', '..');
const CLI = path.join(ROOT, 'dist', 'bin', 'kermach.cjs');
const LANGS = ['ru', 'uk', 'en', 'de'] as const;
type Lang = (typeof LANGS)[number];

/** The Russian word is the value inside the program; the others are how a board of each language writes it. */
const BY: Record<string, Record<Lang, string>> = {
  программа: { ru: 'программа', uk: 'програма', en: 'program', de: 'Programm' },
  проверяющий: { ru: 'проверяющий', uk: 'перевіряльник', en: 'checker', de: 'Prüfer' },
  человек: { ru: 'человек', uk: 'людина', en: 'human', de: 'Mensch' },
};
const YES: Record<Lang, string> = { ru: 'да', uk: 'так', en: 'yes', de: 'ja' };
const NO: Record<Lang, string> = { ru: 'нет', uk: 'ні', en: 'no', de: 'nein' };
/** The remark about a wrong word, in the language of the board. */
const ALLOWED: Record<Lang, string> = {
  ru: 'допустимы программа, проверяющий, человек',
  uk: 'допустимі програма, перевіряльник, людина',
  en: 'allowed are program, checker, human',
  de: 'erlaubt sind Programm, Prüfer, Mensch',
};
const YES_OR_NO: Record<Lang, string> = {
  ru: 'допустимы да, нет',
  uk: 'допустимі так, ні',
  en: 'allowed are yes, no',
  de: 'erlaubt sind ja, nein',
};
/** Everything that a parse of the header could spoil: quotes, a colon, "#", a dash, brackets, two spaces. */
const COMMAND = `node  tools/run.js --only "a: b",c-d — [x] #1 'y'`;

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-check-fields-'));
afterAll(() => fs.rmSync(work, { recursive: true, force: true }));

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
/** The header lines of a card file about its check. */
const checkLines = (folder: string, id = 't1'): string[] =>
  fs
    .readFileSync(path.join(folder, `${id}.md`), 'utf8')
    .split('\n')
    .filter((l) => l.startsWith('check_'));

describe('the check keys of a card are read', () => {
  // A board of every language with the words of every language.
  const pairs = LANGS.flatMap((lang) => LANGS.map((of) => [lang, of] as const));
  it.each(pairs)('%s board, %s words', (lang, of) => {
    for (const [word, said] of Object.entries(BY)) {
      const why = 'причина: оценить вид — на глаз';
      const full = readCard(lang, `check_by: ${said[of]} — ${why}`, `check_heavy: ${YES[of]}`);
      expect(full.card).toMatchObject({ check_by: word, check_by_why: why, check_heavy: true });
      expect(full.warnings).toEqual([]);
      const bare = readCard(lang, `check_by: ${said[of].toUpperCase()}`, `check_heavy: ${NO[of]}`);
      expect(bare.card).toMatchObject({ check_by: word, check_by_why: '', check_heavy: false });
      expect(bare.warnings).toEqual([]);
    }
  });

  it.each([
    ['человек — вид страницы', 'вид страницы'],
    ['человек – вид страницы', 'вид страницы'],
    ['человек - вид страницы', 'вид страницы'],
    ['человек—вид страницы', 'вид страницы'],
    ['человек — кто-то — не я', 'кто-то — не я'],
    ['человек —', ''],
  ])('the reason goes after a dash: %s', (value, why) => {
    const { card, warnings } = readCard('ru', `check_by: ${value}`);
    expect(card).toMatchObject({ check_by: 'человек', check_by_why: why });
    expect(warnings).toEqual([]);
  });

  it('the command is read as it is written', () => {
    const { card, warnings } = readCard('uk', `check_run: ${COMMAND}`);
    expect(card.check_run).toBe(COMMAND);
    expect(card.extra).toEqual({});
    expect(warnings).toEqual([]);
  });

  it.each(LANGS)('%s: a wrong word is a remark, the card stays on the board', (lang) => {
    const { card, warnings } = readCard(lang, 'check_by: robot — so', 'check_heavy: maybe');
    expect(card).toMatchObject({ check_by: '', check_by_why: '', check_heavy: false });
    expect(warnings).toEqual([
      `check_by: «robot — so» — ${ALLOWED[lang]}`,
      `check_heavy: «maybe» — ${YES_OR_NO[lang]}`,
    ]);
  });
});

describe('a word of another key', () => {
  // Other spellings that board.js knows for `for:`, where the orchestrator is the program.
  it.each(['orchestrator', 'оркестратор', 'программе'])('is a wrong word here: %s', (word) => {
    const { card, warnings } = readCard('ru', `check_by: ${word}`);
    expect(card.check_by).toBe('');
    expect(warnings).toEqual([`check_by: «${word}» — ${ALLOWED.ru}`]);
  });
});

describe('a card without the check keys', () => {
  it.each([[[]], [['check_run:', 'check_by: —', 'check_heavy:']]])('has them empty: %j', (head) => {
    const { card, warnings } = readCard('uk', ...head);
    expect(card).toMatchObject({ check_run: '', check_by: '', check_by_why: '', check_heavy: false, extra: {} });
    expect(warnings).toEqual([]);
  });

  it('gets none of them from an edit', () => {
    const { project, folder } = readCard('ru', 'sprint: 7');
    board.update(project, 't1', { status: 'в работе' });
    expect(fs.readFileSync(path.join(folder, 't1.md'), 'utf8')).toBe(
      cardText('sprint: 7').replace('в очереди', 'в работе'),
    );
    const id = board.create(project, 'card', { title: 'Second' });
    expect(checkLines(folder, id)).toEqual([]);
  });
});

describe('the check keys of a card are written', () => {
  it.each(LANGS)('%s: in the words of the board, the command and the reason as given', (lang) => {
    const { project, folder } = newBoard(lang);
    const id = board.create(project, 'card', {
      title: 'New',
      check_run: COMMAND,
      check_by: 'проверяющий — сверить с образцом',
      check_heavy: true,
    });
    const written = [
      `check_run: ${COMMAND}`,
      `check_by: ${BY['проверяющий'][lang]} — сверить с образцом`,
      `check_heavy: ${YES[lang]}`,
    ];
    expect(checkLines(folder, id)).toEqual(written);

    // An edit of another field leaves them as they are.
    board.update(project, id, { status: 'в работе', what: 'другое.' });
    expect(checkLines(folder, id)).toEqual(written);

    const card = board.update(project, id, { check_by: 'human', check_heavy: false });
    expect(checkLines(folder, id)).toEqual([written[0], `check_by: ${BY['человек'][lang]}`, 'check_heavy:']);
    expect(card).toMatchObject({ check_run: COMMAND, check_by: 'человек', check_by_why: '', check_heavy: false });
  });

  it('a command of two lines is refused, no number is spent', () => {
    const { project, folder } = newBoard('ru');
    expect(() => board.create(project, 'card', { title: 'New', check_run: 'a\nb' })).toThrow('одна строка');
    expect(fs.readdirSync(folder)).toEqual([]);
  });

  it('a change of the board language changes the words only', () => {
    const { project, folder } = readCard(
      'ru',
      `check_run: ${COMMAND}`,
      'check_by: человек - да, вид',
      'check_heavy: да',
    );
    const was = board.read(project).cards[0];
    for (const lang of ['de', 'uk', 'en', 'ru'] as const) {
      board.setLang(project, lang);
      expect(checkLines(folder)).toEqual([
        `check_run: ${COMMAND}`,
        `check_by: ${BY['человек'][lang]} - да, вид`,
        `check_heavy: ${YES[lang]}`,
      ]);
      expect(board.read(project).cards[0]).toEqual(was);
    }
  });
});

describe('the samples', () => {
  it.each(LANGS)('%s: show the keys and are read without remarks about them', (lang) => {
    const project = path.join(work, `samples-${lang}`);
    const folder = path.join(project, '.kermach', 'roadmap');
    const from = path.join(ROOT, 'plugins', 'roadmap', lang === 'ru' ? 'samples' : `samples.${lang}`);
    fs.cpSync(from, folder, { recursive: true });
    const read = board.read(project);
    expect(read.errors).toEqual([]);
    expect(read.warnings.filter((w: { reason: string }) => w.reason.includes('check_'))).toEqual([]);
    const card = read.cards.find((c: { id: string }) => c.id === 't12');
    expect(card).toMatchObject({ check_run: 'bash remote-check.sh', check_by: 'проверяющий', check_heavy: false });
    expect(card.check_by_why).not.toBe('');
    expect(checkLines(folder, 't12')).toContain(`check_by: ${BY['проверяющий'][lang]} — ${card.check_by_why}`);
    for (const n of fs.readdirSync(from))
      expect(fs.readFileSync(path.join(folder, n))).toEqual(fs.readFileSync(path.join(from, n)));
  });

  it.each(LANGS)('%s: the format names the keys and the words', (lang) => {
    const name = lang === 'ru' ? 'FORMAT.md' : `FORMAT.${lang}.md`;
    const text = fs.readFileSync(path.join(ROOT, 'plugins', 'roadmap', name), 'utf8');
    for (const key of ['check_run', 'check_by', 'check_heavy']) expect(text).toContain(`\n| \`${key}\` |`);
    const rows = text.split('\n').map((l) => l.replace(' (`check_heavy`)', ''));
    for (const said of [...Object.values(BY), YES, NO])
      expect(rows).toContain(`| ${LANGS.map((l) => `\`${said[l]}\``).join(' | ')} |`);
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
  const flags = ['--check-run', COMMAND, '--check-by', 'program — so', '--check-heavy'];

  it.each(LANGS)('%s: writes the keys', (lang) => {
    const { project, folder } = newBoard(lang);
    const r = newCard(project, 'New', ...flags);
    expect([r.status, r.stderr]).toEqual([0, '']);
    expect(checkLines(folder)).toEqual([
      `check_run: ${COMMAND}`,
      `check_by: ${BY['программа'][lang]} — so`,
      `check_heavy: ${YES[lang]}`,
    ]);
  });

  it('writes them into a card from a note too', () => {
    const { project, folder } = newBoard('en');
    const note = board.create(project, 'decision', { title: 'A note', type: 'заметка', text: 'x' });
    const r = newCard(project, '--from-note', note, ...flags);
    expect([r.status, r.stderr]).toEqual([0, '']);
    expect(checkLines(folder)).toEqual([`check_run: ${COMMAND}`, 'check_by: program — so', 'check_heavy: yes']);
  });

  it.each(LANGS)('%s: a wrong word is refused, no card is made', (lang) => {
    const { project, folder } = newBoard(lang);
    const before = fs.readdirSync(folder);
    const r = newCard(project, 'New', '--check-by', 'robot');
    expect(r.status).toBe(1);
    expect(r.stderr).toContain(`--check-by: «robot» — ${ALLOWED[lang]}`);
    expect(fs.readdirSync(folder)).toEqual(before);
  });

  it('a flag without a value is refused, the help names the flags', () => {
    const { project, folder } = newBoard('ru');
    for (const args of [['--check-run'], ['--check-run', ' '], ['--check-by', '']])
      expect(newCard(project, 'New', ...args).status).toBe(1);
    expect(fs.readdirSync(folder)).toEqual([]);
    const help = roadmap(project, '--help').stdout;
    for (const f of ['--check-run "', '--check-by ', '--check-heavy']) expect(help).toContain(f);
  });
});
