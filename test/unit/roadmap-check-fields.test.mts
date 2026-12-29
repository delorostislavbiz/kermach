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
const prompt = require('../../plugins/roadmap/prompt.js');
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

  it('the help says who runs the command, with the exception FORMAT.md names', { timeout: 60000 }, () => {
    const format = fs.readFileSync(path.join(ROOT, 'plugins', 'roadmap', 'FORMAT.md'), 'utf8');
    const row = format.split('\n').find((l) => l.startsWith('| `check_run` |')) ?? '';
    const exception = /Карта на кредитах — исключение: [^.]+/.exec(row)?.[0].replaceAll('`', '');
    expect(exception).toContain('программа запускает команду сама, после агента');
    const help = roadmap(newBoard('ru').project, '--help').stdout.replace(/\s+/g, ' ');
    expect(help).toContain(exception);
    expect(help).not.toContain('программа её не запускает');
  });
});

/** A passport with `checks` asks every full card for a command or the reason why a command cannot check it. */
const MISSING: Record<Lang, (id: string) => string> = {
  ru: (id) => `${id}: нет команды проверки (check_run) и нет причины, почему командой проверить нельзя (check_by)`,
  uk: (id) => `${id}: немає команди перевірки (check_run) і немає причини, чому командою не перевірити (check_by)`,
  en: (id) => `${id}: no check command (check_run) and no reason why a command cannot check it (check_by)`,
  de: (id) => `${id}: kein Prüfbefehl (check_run) und kein Grund, warum ein Befehl nicht prüfen kann (check_by)`,
};
const WRONG_FLAG: Record<Lang, string> = {
  ru: 'checks «maybe»: нужно «да» или «нет» — ключ не действует',
  uk: 'checks «maybe»: потрібно «так» або «ні» — ключ не діє',
  en: 'checks "maybe": need "yes" or "no" — the key has no effect',
  de: 'checks „maybe“: nötig sind „ja“ oder „nein“ — der Schlüssel wirkt nicht',
};
/** How the task of an agent names the command of the card and who decides. */
const COMMAND_LINE: Record<Lang, string> = {
  ru: 'Команда проверки этой карты (`check_run` в шапке файла карты): ',
  uk: 'Команда перевірки цієї картки (`check_run` у шапці файлу картки): ',
  en: 'The check command of this card (`check_run` in the header of the card file): ',
  de: 'Der Prüfbefehl dieser Karte (`check_run` im Kopf der Kartendatei): ',
};
const WHO_LINE: Record<Lang, string> = {
  ru: 'Кто решает, что работа верна (check_by): ',
  uk: 'Хто вирішує, що роботу зроблено правильно (check_by): ',
  en: 'Who decides that the work is right (check_by): ',
  de: 'Wer entscheidet, dass die Arbeit stimmt (check_by): ',
};

/** What the agent is told right after the command. */
const DO_NOT_CHANGE: Record<Lang, string> = {
  ru: 'Не меняй ни команду, ни ключи `check_run`, `check_by` и `check_heavy`',
  uk: 'Не змінюй ні команду, ні ключі `check_run`, `check_by` і `check_heavy`',
  en: 'Change neither the command nor the keys `check_run`, `check_by` and `check_heavy`',
  de: 'Ändere weder den Befehl noch die Schlüssel `check_run`, `check_by` und `check_heavy`',
};
/** A command that does not start or checks the wrong thing is not a reason to edit it. */
const ASK_INSTEAD: Record<Lang, string> = {
  ru: 'не правь её, а спроси',
  uk: 'не виправляй її, а спитай',
  en: 'do not edit it, ask',
  de: 'ändere ihn nicht, sondern frage',
};
/** The end of the line about the header keys among the steps before "done". */
const KEYS_STAY: Record<Lang, string> = {
  ru: 'пишет составитель карты: не меняй их.',
  uk: 'пише укладач картки: не змінюй їх.',
  en: 'are written by the author of the card: do not change them.',
  de: 'schreibt der Verfasser der Karte: ändere sie nicht.',
};

/** A board with one phase; flag is the value of `checks` in the passport header, null is a passport without the key. */
function phaseBoard(lang: Lang, flag: string | null, cards: string[][]) {
  const { project, folder } = newBoard(lang);
  const head = [...(lang === 'ru' ? [] : [`lang: ${lang}`]), ...(flag === null ? [] : [`checks: ${flag}`])];
  if (head.length) fs.writeFileSync(path.join(folder, 'passport.md'), ['---', ...head, '---', ''].join('\n'));
  fs.writeFileSync(path.join(folder, 'f1.md'), '---\nid: f1\nstatus: идёт\n---\n# Phase\n');
  cards.forEach((lines, i) => {
    const own = lines.some((l) => l.startsWith('status:')) ? [] : ['status: в очереди'];
    const text = ['---', `id: t${i + 1}`, 'phase: f1', ...own, ...lines, '---', '# Card', ''].join('\n');
    fs.writeFileSync(path.join(folder, `t${i + 1}.md`), text);
  });
  return { project, folder };
}
type Found = { code: string; id: string; reason: string };
const missing = (project: string): Found[] =>
  board.checkBoard(board.read(project)).filter((x: Found) => x.code === 'noCheckRun');
const passportRemarks = (project: string): string[] =>
  board
    .read(project)
    .warnings.filter((w: { file: string }) => w.file === 'passport.md')
    .map((w: { reason: string }) => w.reason);

describe('a board that asks for checks', () => {
  const pairs = LANGS.flatMap((lang) => LANGS.map((of) => [lang, of] as const));
  it.each(pairs)('%s board, %s words: names a full card without a command and a reason', (lang, of) => {
    const { project } = phaseBoard(lang, YES[of], [
      [],
      [`check_run: ${COMMAND}`],
      [`check_by: ${BY['человек'][of]} — judge the look`],
      [`check_by: ${BY['проверяющий'][of]} — read the text`],
      [`check_by: ${BY['человек'][of]}`],
      [`check_by: ${BY['программа'][of]} — the tests`],
      [`check_by: ${BY['человек'][of]} — —`],
      ['kind: ревью'],
      ['check_run: —'],
      ['draft: да'],
      ['status: готово'],
    ]);
    expect(missing(project).map((x) => x.id)).toEqual(['t1', 't5', 't6', 't7', 't8', 't9']);
    expect(missing(project)[0].reason).toBe(MISSING[lang]('t1'));
  });

  it('does not ask a card outside a phase', () => {
    const { project, folder } = phaseBoard('ru', 'да', []);
    fs.writeFileSync(path.join(folder, 't1.md'), cardText());
    expect(missing(project)).toEqual([]);
  });

  it('asks the selected cards of a wave too', () => {
    const { project } = phaseBoard('en', 'yes', [[], []]);
    const found = board.checkBoard(board.read(project), { phase: 'f1', ids: ['t2'] });
    expect(found.filter((x: Found) => x.code === 'noCheckRun').map((x: Found) => x.id)).toEqual(['t2']);
  });

  it.each(LANGS)('%s: a wrong word of the key is a remark, no card is asked', (lang) => {
    const { project } = phaseBoard(lang, 'maybe', [[]]);
    expect(passportRemarks(project)).toContain(WRONG_FLAG[lang]);
    expect(missing(project)).toEqual([]);
  });

  it('keeps the key through a change of the language and an edit of the passport', () => {
    const { project, folder } = phaseBoard('ru', 'да', [[]]);
    for (const lang of ['de', 'uk', 'en', 'ru']) {
      board.setLang(project, lang);
      expect(missing(project).map((x) => x.id)).toEqual(['t1']);
    }
    board.update(project, 'passport', { tools: 'npm' });
    expect(fs.readFileSync(path.join(folder, 'passport.md'), 'utf8')).toContain('checks: да');
    expect(missing(project).map((x) => x.id)).toEqual(['t1']);
  });
});

describe('a board that does not ask for checks', () => {
  it.each([null, '', 'нет', 'no', 'ні', 'nein', '—'])('gets no remark about them: checks %j', (flag) => {
    const { project } = phaseBoard('ru', flag, [[], ['kind: ревью']]);
    expect(missing(project)).toEqual([]);
    expect(passportRemarks(project).filter((r) => r.includes('checks'))).toEqual([]);
  });

  const old = LANGS.flatMap((lang) => [
    ['samples', lang, path.join(ROOT, 'plugins', 'roadmap', lang === 'ru' ? 'samples' : `samples.${lang}`)],
    ['saved old boards', lang, path.join(ROOT, 'test', 'fixtures', 'roadmap-board-old', lang)],
  ]);
  it.each(old)('%s, %s', (_, lang, from) => {
    const project = path.join(work, `old-${++count}-${lang}`);
    fs.cpSync(from, path.join(project, '.kermach', 'roadmap'), { recursive: true });
    expect(board.read(project).cards.length).toBeGreaterThan(0);
    expect(missing(project)).toEqual([]);
  });
});

describe('kermach roadmap on a board that asks for checks', { timeout: 120000 }, () => {
  it.each(LANGS)('%s: check names the card and fails', (lang) => {
    const { project } = phaseBoard(lang, YES[lang], [[]]);
    const r = roadmap(project, 'check');
    expect(r.status).not.toBe(0);
    expect(r.stdout).toContain(`- ${MISSING[lang]('t1')}\n`);
  });

  it('new t says that the card lacks them', () => {
    const { project } = phaseBoard('en', 'yes', []);
    const bare = newCard(project, 'First', '--phase', 'f1', '--check', 'look');
    expect([bare.status, bare.stderr]).toEqual([0, '']);
    expect(bare.stdout).toContain(MISSING.en('t1'));
    for (const flags of [
      ['--check-run', 'node t.js'],
      ['--check-by', 'human — the look'],
    ]) {
      const full = newCard(project, `Card with ${flags[0]}`, '--phase', 'f1', '--check', 'look', ...flags);
      expect(full.status).toBe(0);
      expect(full.stdout).not.toContain('no check command');
    }
    expect(newCard(project, 'In the inbox').stdout).not.toContain('no check command');
  });

  it('note take says it about a card made in a phase, new t --from-note too', () => {
    const { project } = phaseBoard('en', 'yes', []);
    const note = (): string => board.create(project, 'decision', { title: 'A note', type: 'заметка', text: 'x' });
    const taken = note();
    const first = roadmap(project, 'note', 'take', taken, '--phase', 'f1');
    expect([first.status, first.stderr]).toEqual([0, '']);
    expect(first.stdout).toContain(`: ${MISSING.en('t1')}\n`);
    // The note is in the card already: nothing is made, so there is nothing to remark.
    const again = roadmap(project, 'note', 'take', taken, '--phase', 'f1');
    expect([again.status, again.stdout.includes('no check command')]).toEqual([0, false]);
    expect(newCard(project, '--from-note', note(), '--phase', 'f1').stdout).toContain(MISSING.en('t2'));
    // A card in the inbox is not asked.
    const inbox = roadmap(project, 'note', 'take', note());
    expect([inbox.status, inbox.stdout.includes('no check command')]).toEqual([0, false]);
  });

  it('note take says nothing about them on an old board', () => {
    const { project } = phaseBoard('en', null, []);
    const note = board.create(project, 'decision', { title: 'A note', type: 'заметка', text: 'x' });
    const r = roadmap(project, 'note', 'take', note, '--phase', 'f1');
    expect([r.status, r.stdout.includes('no check command')]).toEqual([0, false]);
  });

  it('new t says nothing about them on an old board', () => {
    const { project } = phaseBoard('en', null, []);
    expect(newCard(project, 'First', '--phase', 'f1', '--check', 'look').stdout).not.toContain('no check command');
  });
});

/** The part of the task of an agent that is the card itself. */
const taskOfCard = (project: string, id = 't1'): string =>
  prompt.build(project, id).parts.find((p: { key: string }) => p.key === 'card').text;

describe('the task of a card agent', () => {
  it.each(LANGS)('%s: shows the command and tells not to change it', (lang) => {
    const { project } = phaseBoard(lang, YES[lang], [
      [`check_run: ${COMMAND}`, `check_by: ${BY['проверяющий'][lang]} — read the page`],
    ]);
    const lines = taskOfCard(project).split('\n');
    expect(lines).toContain(COMMAND_LINE[lang] + COMMAND);
    expect(lines).toContain(`${WHO_LINE[lang]}${BY['проверяющий'][lang]} — read the page`);
    const next = lines[lines.indexOf(COMMAND_LINE[lang] + COMMAND) + 1];
    expect(next).toContain(DO_NOT_CHANGE[lang]);
    expect(next).toContain(ASK_INSTEAD[lang]);
    const steps = textOf('prompt', lang)
      .split('\n')
      .filter((l) => l.endsWith(KEYS_STAY[lang]));
    expect(steps).toHaveLength(1);
    expect(steps[0]).toContain('`check_run`, `check_by`');
  });

  it.each(LANGS)('%s: says why a command cannot check the card', (lang) => {
    const { project } = phaseBoard(lang, YES[lang], [[`check_by: ${BY['человек'][lang]} — judge the look`]]);
    const text = taskOfCard(project);
    expect(text).toContain(`${WHO_LINE[lang]}${BY['человек'][lang]} — judge the look`);
    expect(text).not.toContain(COMMAND_LINE[lang]);
  });

  it('is as before for a card without the keys', () => {
    const { project } = phaseBoard('ru', null, [[], ['check_run:', 'check_by: —', 'check_heavy:']]);
    const first = taskOfCard(project);
    expect(taskOfCard(project, 't2')).toBe(first.replace(/^t1:/, 't2:'));
    expect(first).not.toContain('check_');
  });

  it('warns that the sign at of the command is replaced', () => {
    const { project } = phaseBoard('ru', 'да', [['check_run: pnpm --filter @app/web test']]);
    const text = taskOfCard(project);
    expect(text).toContain(`${COMMAND_LINE.ru}pnpm --filter ＠app/web test`);
    expect(text).toContain('U+0040');
  });
});

/** The text of a task or of the format in a language. */
const textOf = (base: string, lang: Lang): string =>
  fs.readFileSync(path.join(ROOT, 'plugins', 'roadmap', lang === 'ru' ? `${base}.md` : `${base}.${lang}.md`), 'utf8');

/** A command is narrow: these words stand in the very line that asks for it. */
const NARROW: Record<Lang, string> = {
  ru: 'только файлы этой карты',
  uk: 'лише файли цієї картки',
  en: 'only the files of this card',
  de: 'nur die Dateien dieser Karte',
};
const NARROW_REVIEW: Record<Lang, string> = {
  ru: 'команда только по файлам карты',
  uk: 'команда лише по файлах картки',
  en: 'a command over the files of the card only',
  de: 'einen Befehl nur über die Dateien der Karte',
};

/** The other half of the demand: a reason in check_by when a command cannot check the card. */
const OR_REASON: Record<Lang, string> = {
  ru: 'или `check_by` с причиной, почему командой проверить нельзя',
  uk: 'або `check_by` з причиною, чому командою не перевірити',
  en: 'or `check_by` with the reason why a command cannot check it',
  de: 'oder `check_by` mit dem Grund, warum ein Befehl sie nicht prüfen kann',
};
/** What a review of a roadmap calls an error. */
const IDLE: Record<Lang, string> = {
  ru: 'Команда, которая зелёная и без работы, или причина там, где команда возможна, — ошибка.',
  uk: 'Команда, зелена й без роботи, або причина там, де команда можлива, — помилка.',
  en: 'A command that is green without the work, or a reason where a command is possible, is an error.',
  de: 'Ein Befehl, der auch ohne die Arbeit grün ist, oder ein Grund, wo ein Befehl möglich ist, ist ein Fehler.',
};
/** The two forms of a reason, as the tasks that make cards give them. */
const REASONS: Record<Lang, string> = {
  ru: '`check_by: проверяющий — причина` или `check_by: человек — причина`',
  uk: '`check_by: перевіряльник — причина` або `check_by: людина — причина`',
  en: '`check_by: checker — reason` or `check_by: human — reason`',
  de: '`check_by: Prüfer — Grund` oder `check_by: Mensch — Grund`',
};
/** The end of the line of the card builder about check_by. */
const EVERY_CARD: Record<Lang, string> = {
  ru: 'У каждой полной карты, у ревью и разведки тоже, есть `check_run` или `check_by` с причиной;',
  uk: "У кожної повної картки, у рев'ю й розвідки теж, є `check_run` або `check_by` з причиною;",
  en: 'Every full card, a review and a research card too, has `check_run` or `check_by` with a reason;',
  de: 'Jede volle Karte, auch Review und Recherche, hat `check_run` oder `check_by` mit Grund;',
};
/** What the card builder looks at before it shows the cards. */
const BEFORE_SHOWN: Record<Lang, string> = {
  ru: ' У каждой полной карты есть `check_run` или `check_by` с причиной. Нашёл расхождение',
  uk: ' У кожної повної картки є `check_run` або `check_by` з причиною. Знайшов розбіжність',
  en: ' Every full card has `check_run` or `check_by` with a reason. Found a discrepancy',
  de: ' Jede volle Karte hat `check_run` oder `check_by` mit Grund. Eine Abweichung gefunden',
};
/** An agent reads the texts on a board without the key too and could take a statement "the passport has it" for a fact. */
const IF_ASKED: Record<Lang, string> = {
  ru: 'Если в шапке паспорта стоит `checks: да`, ',
  uk: 'Якщо в шапці паспорта стоїть `checks: так`, ',
  en: 'If the header of the passport has `checks: yes`, ',
  de: 'Steht im Kopf des Steckbriefs `checks: ja`, ',
};
/** The end of the line of the "New card" task about the command. */
const NO_BARE_CARD: Record<Lang, string> = {
  ru: `${IF_ASKED.ru}карту без команды и без причины не заводи;`,
  uk: `${IF_ASKED.uk}картку без команди й без причини не заводь;`,
  en: `${IF_ASKED.en}do not create a card with no command and no reason;`,
  de: `${IF_ASKED.de}lege keine Karte ohne Befehl und ohne Grund an;`,
};
/** A job of the "Credits" plugin has run a check after its agent since before the key: there the program runs the command. */
const ON_CREDITS: Record<Lang, string> = {
  ru: 'Карта на кредитах — исключение: там программа запускает команду сама, после агента',
  uk: 'Картка на кредитах — виняток: там програма запускає команду сама, після агента',
  en: 'A card on credits is the exception: there the program runs the command itself, after the agent',
  de: 'Eine Karte auf Guthaben ist die Ausnahme: dort startet das Programm den Befehl selbst, nach dem Agenten',
};

describe('the tasks and the format ask for a check', () => {
  it.each(LANGS)('%s: the line about the command asks for a narrow one', (lang) => {
    const { project } = newBoard(lang);
    const only = (text: string, line: RegExp): string => {
      const found = text.split('\n').filter((l) => line.test(l));
      expect(found, String(line)).toHaveLength(1);
      return found[0];
    };
    expect(only(prompt.compose(project, { lang }).text, /^\s*- `check_run` — /)).toContain(NARROW[lang]);
    expect(only(prompt.newcard(project, { lang }).text, /^\s*- [^`]*`check_run`: /)).toContain(NARROW[lang]);
    expect(only(textOf('FORMAT', lang), /^\| `check_run` \|/)).toContain(NARROW[lang]);
  });

  it.each(LANGS)('%s: the tasks that make cards', (lang) => {
    const { project } = newBoard(lang);
    for (const name of ['compose', 'adopt', 'newcard'] as const) {
      const made = prompt[name](project, { lang });
      expect(made.error).toBeUndefined();
      for (const key of ['check_run', 'check_by', 'check_heavy']) expect(made.text, name).toContain(`\`${key}\``);
      // The key of the passport with its word: a new roadmap switches the demand on, a new card follows it.
      expect(made.text, name).toContain(`\`checks: ${YES[lang]}\``);
    }
  });

  it.each(LANGS)('%s: both checks of a roadmap look at the commands', (lang) => {
    const rows = textOf('review-roadmap', lang)
      .split('\n')
      .filter((l) => /^\d+\. .*`check_run`/.test(l));
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row).toContain(`\`check_run\` (${NARROW_REVIEW[lang]}`);
      expect(row).toContain(OR_REASON[lang]);
      expect(row.endsWith(IDLE[lang])).toBe(true);
    }
  });

  it.each(LANGS)('%s: the builder writes a command or a reason, and looks at it before the cards are shown', (lang) => {
    const { project } = newBoard(lang);
    const lines: string[] = prompt.compose(project, { lang }).text.split('\n');
    const by = lines.filter((l) => /^\s*- `check_by` — /.test(l));
    expect(by).toHaveLength(1);
    expect(by[0]).toContain(REASONS[lang]);
    expect(by[0]!.endsWith(EVERY_CARD[lang])).toBe(true);
    expect(lines.filter((l) => l.includes(BEFORE_SHOWN[lang]))).toHaveLength(1);
  });

  it.each(LANGS)('%s: the "New card" task names the reasons and forbids a card with neither', (lang) => {
    const { project } = newBoard(lang);
    const lines: string[] = prompt.newcard(project, { lang }).text.split('\n');
    const run = lines.filter((l) => /^\s*- [^`]*`check_run`: /.test(l));
    expect(run).toHaveLength(1);
    expect(run[0]).toContain(REASONS[lang]);
    expect(run[0]!.endsWith(NO_BARE_CARD[lang])).toBe(true);
  });

  it.each(LANGS)('%s: the key of the passport is a condition, not a fact', (lang) => {
    const key = `\`checks: ${YES[lang]}\``;
    for (const [name, count] of [
      ['newcard', 1],
      ['review-roadmap', 2],
      ['accept', 2],
      ['project-claude', 1],
    ] as const) {
      const text = textOf(name, lang);
      expect([name, text.split(IF_ASKED[lang]).length - 1]).toEqual([name, count]);
      expect([name, text.split(key).length - 1]).toEqual([name, count]);
    }
    expect(textOf('FORMAT', lang)).toContain(IF_ASKED[lang]);
  });

  it.each(LANGS)('%s: the format says that on credits the program runs the command itself', (lang) => {
    const row = textOf('FORMAT', lang)
      .split('\n')
      .find((l) => l.startsWith('| `check_run` |'));
    expect(row).toContain(ON_CREDITS[lang]);
  });

  it.each(LANGS)('%s: the format names the key of the passport', (lang) => {
    expect(textOf('FORMAT', lang)).toContain('\n| `checks` |');
  });
});

describe('the one who completes a draft of a later phase', () => {
  // A draft is not asked for a check, so the places that tell to complete it must name the key.
  const lines = (base: string, lang: Lang): string[] => textOf(base, lang).split('\n');
  it.each(LANGS)('%s: is told about the check command', (lang) => {
    const accept = lines('accept', lang).find((l) => l.includes('draft: да'));
    const project = lines('project-claude', lang).find((l) => l.startsWith('4. ') && l.includes('draft: да'));
    const format = lines('FORMAT', lang);
    const from = format.findIndex((l) => l.startsWith('### ') && l.includes('(t1325)'));
    const draft = format.slice(from, from + 6).join('\n');
    for (const text of [accept, project, draft]) {
      expect(text).toContain(`\`checks: ${YES[lang]}\``);
      expect(text).toContain('`check_run`');
      expect(text).toContain('`check_by`');
    }
  });
});

describe('a card that corrects a phase', () => {
  it.each(LANGS)('%s: the acceptance task gives the flags of the check beside the command', (lang) => {
    const lines = textOf('accept', lang).split('\n');
    const at = lines.findIndex((l) => l.trim().startsWith('`kermach roadmap new t "'));
    const end = lines.findIndex((l, i) => i > at && l.startsWith('9. '));
    const step = lines.slice(at, end).join('\n');
    expect(step).toContain(IF_ASKED[lang]);
    expect(step).toContain('`--check-run "');
    expect(step).toContain(`\`--check-by "${BY['проверяющий'][lang]} — `);
  });
});

describe('the words about a card without a check', () => {
  const plugin = (name: string): string => fs.readFileSync(path.join(ROOT, 'plugins', 'roadmap', name), 'utf8');

  it('the window has its own words for every error of the board check', () => {
    const codes = [...plugin('board.js').matchAll(/out\.push\(\{ code: '(\w+)'/g)].map((m) => m[1]!);
    expect(codes).toContain('noCheckRun');
    for (const code of codes) expect(plugin('window.js')).toContain(` ${code}: T('check.${code}', `);
  });

  it.each(LANGS.filter((l) => l !== 'ru'))('%s: the window says the same as the board', (lang) => {
    const dict = JSON.parse(fs.readFileSync(path.join(ROOT, 'plugins', 'translate', `${lang}.json`), 'utf8'));
    expect(dict['roadmap.check.noCheckRun']).toBe(MISSING[lang]('{id}'));
  });

  it('the help of roadmap check names it', { timeout: 60000 }, () => {
    const help = roadmap(newBoard('ru').project, '--help').stdout.replace(/\s+/g, ' ');
    expect(help).toContain('при «checks: да» в паспорте — карта без команды (check_run) и без причины (check_by)');
  });
});

// The real main part of the roadmap puts a card on credits. A job is a file here: no agent, no runner, no command starts.
describe('the job of a card on credits', () => {
  const credits = require('../../plugins/credits/main.js');
  const stops: (() => void)[] = [];
  afterAll(() => stops.forEach((stop) => stop()));

  function onCredits(lang: Lang, check: string, ...head: string[]) {
    const { project, folder } = newBoard(lang);
    fs.writeFileSync(path.join(folder, 'f1.md'), '---\nid: f1\nstatus: идёт\n---\n# Phase\n');
    const top = ['---', 'id: t1', 'phase: f1', 'status: в очереди', 'agent: claude', ...head, '---', '# Корзина'];
    const fields = ['Что сделать: пересчёт.', 'Файлы: `cart.js`.', `Как проверить: ${check}`, ''];
    fs.writeFileSync(path.join(folder, 't1.md'), [...top, ...fields].join('\n'));
    const data = path.join(work, `data-${count}`, 'plugins-data', 'roadmap');
    fs.mkdirSync(data, { recursive: true });
    let bag = {};
    const api = require('../../plugins/roadmap/main.js')({
      id: 'roadmap',
      project: { id: 'p1', name: 'shop', path: project },
      dataDir: data,
      log: () => {},
      settings: { get: () => structuredClone(bag), set: (v: object) => (bag = structuredClone(v)) },
      send: () => true,
      readTab: async () => ({ text: '' }),
      writeTab: async () => ({ ok: true }),
      terminals: async () => ({ tabs: [], waiting: [] }),
      onState: () => () => {},
      openTab: async () => ({ error: 'no tabs here' }),
      showTab: async () => ({ ok: true }),
      notify: () => {},
    });
    stops.push(() => api.stop('test'));
    return {
      /** Why the window does not tick the card by itself; '' is a card that goes. */
      why: async (): Promise<string> => (await api.handle('creditsPlan', 'f1')).rows[0].why,
      /** The job as the agent gets it: without the title line, which its task repeats. */
      job: async (): Promise<{ check: string; allow: string[]; body: string }> => {
        const sent = await api.handle('creditsSend', 't1');
        expect(sent.error).toBeUndefined();
        const { head: h, body } = credits.get(project, sent.id);
        return { check: h.check, allow: credits.list(h.allow, ';'), body: body.replace(/^# .*/, '').trim() };
      },
    };
  }
  /** The body of the job of a card without the keys. */
  const bare = (check: string): string =>
    `Карта «Роадмапа» t1: Корзина.\n\nЧто сделать: пересчёт.\n\nФайлы: \`cart.js\`.\n\nКак проверить: ${check}`;
  const WHO = 'Кто решает, что работа верна (check_by): ';
  const LINE = 'Команда проверки этой карты (check_run): ';
  const RULE =
    'Прогони ровно эту команду. Не меняй ни её, ни ключи check_run, check_by и check_heavy в шапке файла карты. ' +
    'Команда не запускается или проверяет не то — не правь её и не обходи: остановись и напиши об этом в ответе.';

  it.each(['сумма меняется сразу.', 'прогон `node other.js` зелёный.'])(
    'has the command of the card: %s',
    async (said) => {
      const job = await onCredits('ru', said, 'check_run: node test/cart.js --all', 'check_by: программа').job();
      expect(job.body).toBe(`${bare(said)}\n\n${WHO}программа\n\n${LINE}node test/cart.js --all\n${RULE}`);
      // The agent may run it, and the program runs it after the agent.
      expect(credits.cmdAllowed('node test/cart.js --all', job.allow)).toBe(true);
      expect(job.check).toBe('node test/cart.js --all');
    },
  );

  it.each(LANGS)('%s: says who decides and why', async (lang) => {
    const job = await onCredits(lang, 'look.', `check_by: ${BY['человек'][lang]} — judge the look`).job();
    expect(job.body).toBe(`${bare('look.')}\n\n${WHO}человек — judge the look`);
    expect(job.check).toBe('');
  });

  it('is as before for a card without the keys', async () => {
    const said = 'сумма: `node test/cart.js`.';
    const job = await onCredits('ru', said, 'check_run:', 'check_by: —', 'check_heavy:').job();
    expect([job.body, job.check]).toEqual([bare(said), 'node test/cart.js']);
    const words = await onCredits('ru', 'сумма верна.').job();
    expect([words.body, words.check]).toEqual([bare('сумма верна.'), '']);
  });

  // Such a sign may join a second command to the first: the agent sees the line, but neither it nor the program may run it.
  it.each(['node a.js & node b.js', 'node a.js; node b.js', 'node a.js > b.txt', 'node a.js $(node b.js)', 'node %X%'])(
    'gives no leave to a command with signs of the shell: %s',
    async (line) => {
      const job = await onCredits('ru', 'сумма верна.', `check_run: ${line}`).job();
      expect(job.body).toBe(`${bare('сумма верна.')}\n\n${LINE}${line}\n${RULE}`);
      expect(job.check).toBe('');
      expect(credits.cmdAllowed(line, job.allow)).toBe(false);
    },
  );

  // Another command in its place would say "passed" about a check that nobody ran.
  it('puts no command of the text in the place of such a command', async () => {
    const job = await onCredits('ru', 'прогон `node other.js` зелёный.', 'check_run: node a.js > b.txt').job();
    expect(job.check).toBe('');
    expect(credits.cmdAllowed('node other.js', job.allow)).toBe(false);
  });

  it('a heavy or a dangerous command of the header does not go by itself', async () => {
    const why = (...head: string[]) => onCredits('ru', 'сумма верна.', ...head).why();
    const heavy = 'тяжёлая проба: Electron, сборка или снимок окна';
    expect(await why('check_run: node a.js')).toBe('');
    expect(await why('check_run: node a.js', 'check_heavy: да')).toBe(heavy);
    expect(await why('check_run: npx electron a.cjs')).toBe(heavy);
    expect(await why('check_run: node deploy.js')).toBe('прод или необратимое');
  });
});
