// The goal of a project, .kermach/goals/g<N>.md: what is to come out of it, what must not be sacrificed, what is not done, and
// the conditions, each with a number, a way to check it and a state. One goal is in force: two of them are an error, not a
// silent choice. An edit loses no condition: it changes the lines of its own field, and a condition leaves the count only as
// dropped, with a reason. The words are read in any board language, so a change of the board language does not touch a goal.
// `kermach roadmap goal` runs from dist/bin/kermach.cjs: the build is made before the tests (`pnpm run build`).
import { execFile, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';

const require = createRequire(import.meta.url);
const guard = require('../guard.cjs');
const board = require('../../plugins/roadmap/board.js');
const goal = require('../../plugins/roadmap/goal.js');
const headKeys = require('../../plugins/roadmap/head-keys.js');
const prompt = require('../../plugins/roadmap/prompt.js');
const ROOT = path.join(import.meta.dirname, '..', '..');
const CLI = path.join(ROOT, 'dist', 'bin', 'kermach.cjs');
const LANGS = ['ru', 'uk', 'en', 'de'] as const;
type Lang = (typeof LANGS)[number];
type Condition = {
  id: string;
  text: string;
  by: string;
  run: string;
  look: string;
  state: string;
  day: string;
  why: string;
};

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-goal-'));
afterAll(() => fs.rmSync(work, { recursive: true, force: true, maxRetries: 5 }));
afterEach(() => {
  vi.restoreAllMocks();
});

let count = 0;
/** A project with a board of this language and goals: file name → text. No goals: no folder of goals either. */
function newProject(lang: Lang, goals: Record<string, string> = {}) {
  const project = path.join(work, `p${++count}`);
  const roadmap = path.join(project, '.kermach', 'roadmap');
  fs.mkdirSync(roadmap, { recursive: true });
  if (lang !== 'ru') fs.writeFileSync(path.join(roadmap, 'passport.md'), `---\nlang: ${lang}\n---\n`);
  const folder = path.join(project, '.kermach', 'goals');
  if (Object.keys(goals).length) fs.mkdirSync(folder);
  for (const [name, text] of Object.entries(goals)) fs.writeFileSync(path.join(folder, name), text);
  return { project, folder, file: (name: string) => fs.readFileSync(path.join(folder, name), 'utf8') };
}
/** The environment of a child process: its own pipe and data folder. */
const named = (more: Record<string, string> = {}): NodeJS.ProcessEnv => {
  const env = guard.scrub(process.env);
  for (const k of Object.keys(env)) if (/^(KERMACH|TERMINALUS)_/.test(k)) delete env[k];
  delete env.ELECTRON_RUN_AS_NODE;
  return guard.childOptions({
    ...env,
    KERMACH_PIPE: guard.mintPipe('test'),
    KERMACH_DATA: path.join(work, 'data'),
    APPDATA: path.join(work, 'appdata'),
    ...more,
  });
};
const reasons = (list: { file: string; reason: string }[]) => list.map((x) => `${x.file}: ${x.reason}`);

/** A goal as a person writes it: a foreign key, a foreign section and free text are in it too. */
const SHOP = `---
id: g1
status: действует
created: 2026-12-20 10:00
owner: shop
---
# Магазин принимает заказы без звонка

## Результат
Покупатель сам оформляет заказ.
Менеджер видит его сразу.

## Чем нельзя жертвовать
- старые ссылки открываются

## Чего не делаем
- мобильное приложение

## Свои мысли
- c9: это не условие

## Условия
Считаем по этому списку.

- c1: Заказ доходит до оплаты
  Проверка: программа — pnpm exec vp test run order -- --bail
  Состояние: открыто

Пояснение между условиями.

- c2: Страница заказа понятна
  новому покупателю
  Проверка: человек — оформить заказ с телефона
  Состояние: выполнено 2026-12-21 — владелец оформил заказ сам
- c4: Есть вход через соцсети
  Проверка: человек
  Состояние: снято 2026-12-22 — покупатели входят по номеру
`;
const SHOP_CONDITIONS: Condition[] = [
  {
    id: 'c1',
    text: 'Заказ доходит до оплаты',
    by: 'программа',
    run: 'pnpm exec vp test run order -- --bail',
    look: '',
    state: 'открыто',
    day: '',
    why: '',
  },
  {
    id: 'c2',
    text: 'Страница заказа понятна новому покупателю',
    by: 'человек',
    run: '',
    look: 'оформить заказ с телефона',
    state: 'выполнено',
    day: '2026-12-21',
    why: 'владелец оформил заказ сам',
  },
  {
    id: 'c4',
    text: 'Есть вход через соцсети',
    by: 'человек',
    run: '',
    look: '',
    state: 'снято',
    day: '2026-12-22',
    why: 'покупатели входят по номеру',
  },
];
/** A small goal with these lines of conditions. */
const small = (conditions: string[], head: string[] = ['id: g1', 'status: действует']): string =>
  ['---', ...head, '---', '# Цель', '', '## Результат', 'Работает.', '', '## Условия', ...conditions, ''].join('\n');
const condition = (id: string, state = 'открыто'): string[] => [
  `- ${id}: Условие ${id}`,
  '  Проверка: программа — npm test',
  `  Состояние: ${state}`,
];

/** The words of a goal file in every board language. */
const WORDS: Record<string, Record<Lang, string>> = {
  действует: { ru: 'действует', uk: 'діє', en: 'active', de: 'aktiv' },
  закрыта: { ru: 'закрыта', uk: 'закрита', en: 'closed', de: 'geschlossen' },
  Результат: { ru: 'Результат', uk: 'Результат', en: 'Result', de: 'Ergebnis' },
  'Чем нельзя жертвовать': {
    ru: 'Чем нельзя жертвовать',
    uk: 'Чим не можна жертвувати',
    en: 'What must not be sacrificed',
    de: 'Was nicht geopfert werden darf',
  },
  'Чего не делаем': { ru: 'Чего не делаем', uk: 'Чого не робимо', en: 'What we do not do', de: 'Was wir nicht tun' },
  Условия: { ru: 'Условия', uk: 'Умови', en: 'Conditions', de: 'Bedingungen' },
  Проверка: { ru: 'Проверка', uk: 'Перевірка', en: 'Check', de: 'Prüfung' },
  Состояние: { ru: 'Состояние', uk: 'Стан', en: 'State', de: 'Zustand' },
  программа: { ru: 'программа', uk: 'програма', en: 'program', de: 'Programm' },
  человек: { ru: 'человек', uk: 'людина', en: 'human', de: 'Mensch' },
  открыто: { ru: 'открыто', uk: 'відкрито', en: 'open', de: 'offen' },
  выполнено: { ru: 'выполнено', uk: 'виконано', en: 'done', de: 'erfüllt' },
  снято: { ru: 'снято', uk: 'знято', en: 'dropped', de: 'gestrichen' },
};
const PAIRS = LANGS.flatMap((lang) => LANGS.map((of) => [lang, of] as const));
/** The goal of `create` below as the file of a board of this language. */
const written = (lang: Lang, title: string): string => {
  const w = (word: string) => WORDS[word][lang];
  return [
    `# ${title}`,
    '',
    `## ${w('Результат')}`,
    'Orders come in.',
    '',
    `## ${w('Чем нельзя жертвовать')}`,
    '- old links',
    '- speed',
    '',
    `## ${w('Чего не делаем')}`,
    '—',
    '',
    `## ${w('Условия')}`,
    '- c1: The order is paid',
    `  ${w('Проверка')}: ${w('программа')} — npm test -- --bail`,
    `  ${w('Состояние')}: ${w('открыто')}`,
    '- c2: The page is clear',
    `  ${w('Проверка')}: ${w('человек')} — open it on a phone`,
    `  ${w('Состояние')}: ${w('открыто')}`,
    '',
  ].join('\n');
};
const DATA = {
  title: 'Shop',
  result: 'Orders come in.',
  keep: '- old links\n- speed',
  conditions: [
    { text: 'The order is paid', by: 'программа', run: 'npm test -- --bail' },
    { text: 'The page is clear', by: 'человек', look: 'open it on a phone' },
  ],
};

describe('a goal is read', () => {
  it('with its result, prohibitions and conditions; the reading changes nothing', () => {
    const { project, file } = newProject('ru', { 'g1.md': SHOP });
    const r = goal.read(project);
    expect([r.errors, r.warnings]).toEqual([[], []]);
    expect(r.goals).toHaveLength(1);
    expect(r.active).toMatchObject({
      id: 'g1',
      file: 'g1.md',
      title: 'Магазин принимает заказы без звонка',
      status: 'действует',
      created: '2026-12-20 10:00',
      closed: '',
      result: 'Покупатель сам оформляет заказ.\nМенеджер видит его сразу.',
      keep: '- старые ссылки открываются',
      avoid: '- мобильное приложение',
      extra: { owner: 'shop' },
    });
    expect(r.active.conditions).toEqual(SHOP_CONDITIONS);
    expect(file('g1.md')).toBe(SHOP);
  });

  it('a dropped condition is not counted as done, nor as one to be done', () => {
    const { project } = newProject('ru', { 'g1.md': SHOP });
    expect(goal.counts(goal.read(project).active)).toEqual({ done: 1, open: 1, dropped: 1, of: 2, unread: 0 });
  });

  it('a project without goals: nothing is found and nothing is made', () => {
    const { project, folder } = newProject('ru');
    expect(goal.read(project)).toMatchObject({ goals: [], active: null, errors: [], warnings: [] });
    expect(fs.existsSync(folder)).toBe(false);
    expect(board.read(project).errors).toEqual([]);
  });

  it('the folder of goals is not a wrong name on the board', () => {
    const { project } = newProject('ru', { 'g1.md': SHOP });
    const r = board.read(project);
    expect([r.errors, r.warnings]).toEqual([[], []]);
  });

  it.each(PAIRS)('board %s: the words of %s are read', (lang, of) => {
    let text = SHOP;
    // Longer words first: a word inside another one is not touched.
    for (const word of Object.keys(WORDS).sort((a, z) => z.length - a.length))
      text = text.replaceAll(word, WORDS[word][of]);
    const { project } = newProject(lang, { 'g1.md': text });
    const r = goal.read(project);
    expect([r.errors, r.warnings]).toEqual([[], []]);
    expect(r.active.keep).toBe('- старые ссылки открываются');
    expect(r.active.conditions.map((c: Condition) => [c.id, c.by, c.state])).toEqual(
      SHOP_CONDITIONS.map((c) => [c.id, c.by, c.state]),
    );
  });

  it('sub-items, a Cyrillic letter in the number and a colon after a heading are read too', () => {
    const text = small(['- с1: Работает', '  - Проверка: программа — npm test', '  - Состояние: открыто']).replace(
      '## Условия',
      '## 4. Условия:',
    );
    const r = goal.read(newProject('ru', { 'g1.md': text }).project);
    expect([r.errors, r.warnings]).toEqual([[], []]);
    expect(r.active.conditions).toMatchObject([{ id: 'c1', run: 'npm test', state: 'открыто' }]);
  });
});

describe('one goal is in force', () => {
  it('two of them: an error names both, none is taken', () => {
    const { project } = newProject('ru', { 'g1.md': SHOP, 'g2.md': SHOP.replace('id: g1', 'id: g2') });
    const r = goal.read(project);
    expect(r.active).toBeNull();
    expect(r.goals.map((g: { id: string }) => g.id)).toEqual(['g1', 'g2']);
    expect(reasons(r.errors)).toEqual(
      ['g1.md', 'g2.md'].map(
        (f) => `${f}: действующих целей больше одной: g1, g2 — оставьте одну, у остальных status: закрыта`,
      ),
    );
  });

  it('closed ones lie beside it', () => {
    const { project } = newProject('ru', {
      'g1.md': SHOP.replace('status: действует', 'status: закрыта'),
      'g2.md': SHOP.replace('id: g1', 'id: g2'),
    });
    const r = goal.read(project);
    expect(r.active.id).toBe('g2');
    expect(r.goals.map((g: { status: string }) => g.status)).toEqual(['закрыта', 'действует']);
    expect(r.errors).toEqual([]);
  });

  it('a second one is not created and a closed one is not opened while there is one', () => {
    const { project, folder, file } = newProject('ru', {
      'g1.md': SHOP,
      'g2.md': SHOP.replace('id: g1', 'id: g2').replace('status: действует', 'status: закрыта'),
    });
    const was = file('g2.md');
    expect(() => goal.create(project, DATA)).toThrow('g1');
    expect(() => goal.update(project, 'g2', { status: 'действует' })).toThrow('g1');
    expect(file('g2.md')).toBe(was);
    expect(fs.readdirSync(folder)).toEqual(['g1.md', 'g2.md']);
    // The old one is closed: now it can be done.
    expect(goal.update(project, 'g1', { status: 'закрыта' }).closed).toMatch(/^\d{4}-\d\d-\d\d \d\d:\d\d$/);
    expect(goal.update(project, 'g2', { status: 'действует' }).status).toBe('действует');
    expect(goal.read(project).active.id).toBe('g2');
  });

  it('a file that is not read may be the one in force: no other is put in force beside it', () => {
    const { project } = newProject('ru', { 'g1.md': SHOP.replace('status: действует', 'status: идёт') });
    expect(() => goal.create(project, DATA)).toThrow('g1.md');
  });

  it('nor is another one taken as the goal in force; a foreign name beside it hides nothing', () => {
    const { project, folder } = newProject('ru', {
      'g1.md': SHOP,
      'g2.md': small([...condition('c1'), ...condition('c1')], ['id: g2', 'status: действует']),
    });
    const r = goal.read(project);
    expect(r.active).toBeNull();
    expect(r.goals.map((g: { id: string }) => g.id)).toEqual(['g1']);
    expect(reasons(r.errors)).toEqual(['g2.md: номер условия c1 стоит дважды']);
    fs.renameSync(path.join(folder, 'g2.md'), path.join(folder, 'g2.bak'));
    expect(goal.read(project).active.id).toBe('g1');
  });
});

describe('what is wrong in a goal is said', () => {
  it.each([
    ['no header', '# Цель\n', 'нет шапки'],
    ['a broken header', '---\nid: g1\nstatus действует\n---\n# Цель\n', 'сломанная шапка, строка 3'],
    ['a number of another file', small([], ['id: g7', 'status: действует']), 'id g7 не совпадает с именем файла g1.md'],
    ['no state', small([], ['id: g1']), 'статус «» неизвестен: допустимы действует, закрыта'],
    ['a wrong state', small([], ['id: g1', 'status: идёт']), 'статус «идёт» неизвестен: допустимы действует, закрыта'],
    ['one number twice', small([...condition('c1'), ...condition('c01')]), 'номер условия c1 стоит дважды'],
    [
      'one section twice',
      small([...condition('c1'), '## Conditions', ...condition('c2')]),
      'раздел «Условия» стоит дважды',
    ],
  ])('%s: the file is not read', (_, text, reason) => {
    const { project } = newProject('ru', { 'g1.md': text });
    const r = goal.read(project);
    expect([r.goals, r.active]).toEqual([[], null]);
    expect(r.errors).toHaveLength(1);
    expect(r.errors[0].file).toBe('g1.md');
    expect(r.errors[0].reason).toContain(reason);
    expect(() => goal.update(project, 'g1', { title: 'Другая' })).toThrow(reason);
  });

  it('a wrong name and two files of one number; hidden files are passed by', () => {
    const { project } = newProject('ru', {
      'g1.md': small(condition('c1'), ['id: g1', 'status: закрыта']),
      'g01.md': small(condition('c1')),
      'цель.md': SHOP,
      '.g1.md.tmp': 'x',
      'g1.md~': 'x',
    });
    const r = goal.read(project);
    expect(r.goals).toEqual([]);
    expect(reasons(r.errors).sort()).toEqual([
      'g01.md: два файла с номером g1: g01.md, g1.md',
      'g1.md: два файла с номером g1: g01.md, g1.md',
      'цель.md: неверное имя: допустимы только g<N>.md',
    ]);
  });

  it.each([
    ['Состояние: сделано', '«сделано» — допустимы открыто, выполнено, снято'],
    ['Состояние: снято 2026-12-22', '«снято» без причины'],
    ['Состояние: выполнено', '«выполнено» — не сказано, чем подтверждено'],
    ['Состояние: выполнено 2026-13-45 — тест', '«2026-13-45» — нужна дата ГГГГ-ММ-ДД'],
    ['\n  Статус: выполнено — тест', 'нет строки «Состояние»'],
    ['\n  Состояние: выполнено — тест', 'нет строки «Состояние»'],
  ])('%j: a remark, and the condition is still open', (line, reason) => {
    const { project } = newProject('ru', {
      'g1.md': small(['- c1: Работает', '  Проверка: человек', `  ${line}`]),
    });
    const r = goal.read(project);
    expect(r.active.conditions).toMatchObject([{ id: 'c1', state: 'открыто', day: '', why: '' }]);
    expect(r.warnings).toHaveLength(1);
    expect(r.warnings[0].reason).toContain('c1: ');
    expect(r.warnings[0].reason).toContain(reason);
    expect(r.warnings[0].reason).toContain('считается открытым');
  });

  it.each([
    [['- c1: Работает', '  Состояние: открыто'], 'c1: нет строки «Проверка»'],
    [
      ['- c1: Работает', '  Проверка: робот — x', '  Состояние: открыто'],
      'c1: Проверка «робот — x» — допустимы программа, человек',
    ],
    [['- c1: Работает', '  Проверка: программа', '  Состояние: открыто'], 'c1: нет команды после «программа —»'],
    [
      ['- c1: Работает', '  Проверка: программа — npm test', '  --bail', '  Состояние: открыто'],
      'c1: команда — одна строка',
    ],
    [['- c1: —', '  Проверка: человек', '  Состояние: открыто'], 'c1: нет текста условия'],
    [[...condition('c1'), '  Состояние: снято — лишнее'], 'c1: строка «Состояние» стоит дважды'],
    [[...condition('c1'), '- без номера'], '«- без номера» — нужно «- c<номер>: текст»'],
    [[...condition('c1'), '```', '- c2: в блоке кода', '```'], '«- c2: в блоке кода» стоит в блоке кода'],
    [[...condition('c1'), '### c2: Заголовком', '  Проверка: человек'], '«### c2: Заголовком» — нужно «- c<номер>'],
    [[...condition('c1'), '## с2. Заголовком', '  Проверка: человек'], '«## с2. Заголовком» — нужно «- c<номер>'],
    [[], 'нет ни одного условия'],
  ])('%j: a remark', (lines, reason) => {
    const { project } = newProject('ru', { 'g1.md': small(lines) });
    const r = goal.read(project);
    expect(r.errors).toEqual([]);
    expect(r.active.id).toBe('g1');
    expect(r.warnings).toHaveLength(1);
    expect(r.warnings[0].reason).toContain(reason);
  });

  it('a condition below a condition-like heading is still one, and a heading of a group is not a remark', () => {
    const lines = ['### Оплата', ...condition('c1'), '## c2: Заголовком', ...condition('c3')];
    const r = goal.read(newProject('ru', { 'g1.md': small(lines) }).project);
    expect(r.active.conditions.map((c: Condition) => c.id)).toEqual(['c1', 'c3']);
    expect(r.warnings).toHaveLength(1);
  });

  it('sub-items of a condition are named, and its check and state are still its own', () => {
    const lines = [
      '- c1: Заказ оплачен',
      '  - картой',
      '  - по счёту',
      '  Проверка: человек',
      '  Состояние: снято — нет',
    ];
    const r = goal.read(newProject('ru', { 'g1.md': small(lines) }).project);
    expect(r.active.conditions).toMatchObject([{ id: 'c1', text: 'Заказ оплачен', by: 'человек', state: 'снято' }]);
    expect(r.warnings).toHaveLength(2);
    // The state of an item below is not the state of the condition above it.
    for (const item of [
      ['  - Чек', '    Проверка: человек', '    Состояние: выполнено — да'],
      ['  c2: Чек', '  Проверка: человек', '  Состояние: выполнено — да'],
    ]) {
      const { project } = newProject('ru', { 'g1.md': small(['- c1: Заказ оплачен', ...item]) });
      expect(goal.read(project).active.conditions).toMatchObject([{ id: 'c1', state: 'открыто' }]);
    }
  });

  it('a condition under a foreign heading below the list is named', () => {
    const lines = [...condition('c1'), '', '## Этап два', ...condition('c2')];
    const { project } = newProject('ru', { 'g1.md': small(lines) });
    const r = goal.read(project);
    expect(goal.counts(r.active)).toMatchObject({ done: 0, of: 1 });
    expect(reasons(r.warnings)).toEqual([
      'g1.md: «- c2: Условие c2» стоит под заголовком «Этап два», а не в разделе «Условия» — условием не считается',
    ]);
  });

  it.each([
    ['uk', 'файл більший за 256 КБ', 'на місці папки цілей лежить файл', 'папка цілей веде за межі проєкту'],
    ['en', 'the file is larger than 256 KB', 'there is a file in the place of the folder', 'leads out of the project'],
    [
      'de',
      'die Datei ist größer als 256 KB',
      'an der Stelle des Ordners der Ziele liegt eine Datei',
      'führt aus dem Projekt hinaus',
    ],
  ] as const)('what cannot be read is named in the board language: %s', (lang, big, notFolder, outside) => {
    const first = (p: { project: string }) => goal.read(p.project).errors[0].reason;
    const large = newProject(lang, { 'g1.md': 'x'.repeat(board.MAX_SIZE + 1) });
    expect(first(large)).toContain(big);
    expect(() => goal.update(large.project, 'g1', { title: 'x' })).toThrow(big);
    const plain = newProject(lang);
    fs.writeFileSync(plain.folder, 'x');
    expect(first(plain)).toContain(notFolder);
    expect(() => goal.update(plain.project, 'g1', { title: 'x' })).toThrow(notFolder);
    const away = newProject(lang);
    fs.symlinkSync(newProject('ru', { 'g1.md': SHOP }).folder, away.folder, 'junction');
    expect(first(away)).toContain(outside);
    expect(() => goal.update(away.project, 'g1', { title: 'x' })).toThrow(outside);
  });

  it.each([
    ['uk', 'активних цілей більше однієї: g1, g2', "неправильне ім'я: допустимі лише g<N>.md"],
    ['en', 'more than one active goal: g1, g2', 'wrong name: only g<N>.md is allowed'],
    ['de', 'mehr als ein aktives Ziel: g1, g2', 'falscher Name: erlaubt ist nur g<N>.md'],
  ] as const)('in the board language: %s', (lang, two, name) => {
    const { project } = newProject(lang, { 'g1.md': SHOP, 'g2.md': SHOP.replace('id: g1', 'id: g2'), 'x.md': '' });
    const said = reasons(goal.read(project).errors).join('\n');
    expect(said).toContain(two);
    expect(said).toContain(name);
  });

  it('a folder of goals that leads out of the project is not read and not written', () => {
    const { project, folder } = newProject('ru');
    const other = newProject('ru', { 'g1.md': SHOP });
    fs.symlinkSync(other.folder, folder, 'junction');
    const r = goal.read(project);
    expect([r.goals, r.active]).toEqual([[], null]);
    expect(r.errors).toHaveLength(1);
    expect(() => goal.create(project, DATA)).toThrow();
    expect(() => goal.update(project, 'g1', { title: 'Чужая' })).toThrow();
    expect(other.file('g1.md')).toBe(SHOP);
    expect(fs.readdirSync(other.folder)).toEqual(['g1.md']);
  });
});

describe('a goal is created', () => {
  it.each(LANGS)('%s: in the words of the board, and is read back', (lang) => {
    const { project, file } = newProject(lang);
    expect(goal.create(project, DATA)).toBe('g1');
    const [head, body] = file('g1.md').split('\n---\n');
    expect(head).toMatch(
      new RegExp(`^---\nid: g1\nstatus: ${WORDS['действует'][lang]}\ncreated: \\d{4}-\\d\\d-\\d\\d \\d\\d:\\d\\d$`),
    );
    expect(body).toBe(written(lang, 'Shop'));
    const r = goal.read(project);
    expect([r.errors, r.warnings]).toEqual([[], []]);
    expect(r.active).toMatchObject({ title: 'Shop', result: DATA.result, keep: DATA.keep, avoid: '' });
    expect(r.active.conditions).toMatchObject([
      { ...DATA.conditions[0], id: 'c1', state: 'открыто' },
      { ...DATA.conditions[1], id: 'c2', state: 'открыто' },
    ]);
  });

  it('with the next number; the closed one is not touched', () => {
    const old = SHOP.replace('id: g1', 'id: g3').replace('status: действует', 'status: закрыта');
    const { project, file } = newProject('ru', { 'g3.md': old });
    expect(goal.create(project, DATA)).toBe('g4');
    expect(file('g3.md')).toBe(old);
  });

  it('after the last possible number: a refusal that names it', () => {
    const old = SHOP.replace('id: g1', 'id: g999999').replace('status: действует', 'status: закрыта');
    const { project, folder } = newProject('ru', { 'g999999.md': old });
    expect(() => goal.create(project, DATA)).toThrow('после g999999 номеров больше нет');
    expect(fs.readdirSync(folder)).toEqual(['g999999.md']);
  });

  it('beside a goal whose name has a capital letter: a refusal that names the file', () => {
    const { project, folder } = newProject('ru', { 'G1.md': SHOP });
    expect(() => goal.create(project, DATA)).toThrow('G1.md не прочитан');
    const r = goal.read(project);
    expect(r.active).toBeNull();
    expect(reasons(r.errors)).toEqual(['G1.md: имя с большой буквы: переименуйте файл в g1.md']);
    expect(fs.readdirSync(folder)).toEqual(['G1.md']);
  });

  it.each([
    ['ru', 'Файл цели g1 не прочитан: G1.md: имя с большой буквы: переименуйте файл в g1.md'],
    ['uk', "Файл цілі g1 не прочитано: G1.md: ім'я з великої літери: перейменуйте файл на g1.md"],
    ['en', 'The file of the goal g1 is not read: G1.md: the name has a capital letter: rename the file to g1.md'],
    ['de', 'Die Datei des Ziels g1 wurde nicht gelesen: G1.md: der Name hat einen Großbuchstaben'],
  ] as const)(
    '%s: an edit of a goal whose name has a capital letter names the reason, not "no goal"',
    (lang, reason) => {
      const { project, file } = newProject(lang, { 'G1.md': SHOP });
      expect(() => goal.update(project, 'g1', { title: 'x' })).toThrow(reason);
      expect(file('G1.md')).toBe(SHOP);
    },
  );

  it('the capital letter in the name of another goal is not the reason: this one is absent', () => {
    const { project } = newProject('ru', { 'G2.md': SHOP.replace('id: g1', 'id: g2') });
    expect(() => goal.update(project, 'g1', { title: 'x' })).toThrow('цели g1 нет');
    expect(() => goal.update(project, 'g2', { title: 'x' })).toThrow('Файл цели g2 не прочитан: G2.md');
  });

  it.each([
    ['no title', { ...DATA, title: ' ' }],
    ['a title of two lines', { ...DATA, title: 'a\nb' }],
    ['no result', { ...DATA, result: '' }],
    ['no conditions', { ...DATA, conditions: [] }],
    ['a heading inside a section', { ...DATA, keep: 'a\n## Условия\n- c7: x' }],
    ['an open code block', { ...DATA, result: 'a\n```\nb' }],
    ['a condition without a check', { ...DATA, conditions: [{ text: 'x' }] }],
    ['a program without a command', { ...DATA, conditions: [{ text: 'x', by: 'программа' }] }],
    ['an unknown check', { ...DATA, conditions: [{ text: 'x', by: 'робот' }] }],
    ['a condition of two lines', { ...DATA, conditions: [{ text: 'x\n- c9: y', by: 'человек' }] }],
    ['a command of two lines', { ...DATA, conditions: [{ text: 'x', by: 'программа', run: 'a\nb' }] }],
    ['an unknown field', { ...DATA, outcome: 'x' }],
    ['a goal too large to be read', { ...DATA, result: 'я'.repeat(board.MAX_SIZE / 2) }],
  ])('%s: refused, no file is left', (_, data) => {
    const { project, folder } = newProject('ru');
    expect(() => goal.create(project, data)).toThrow();
    expect(fs.existsSync(folder) ? fs.readdirSync(folder) : []).toEqual([]);
  });
});

describe('an edit loses no condition', () => {
  /** The lines that differ, "-" from the old text and "+" from the new one. */
  const diff = (was: string, now: string) => {
    const a = was.split('\n');
    const b = now.split('\n');
    return [
      ...a.filter((l) => !b.includes(l)).map((l) => `-${l}`),
      ...b.filter((l) => !a.includes(l)).map((l) => `+${l}`),
    ];
  };

  it.each([
    ['the title', { title: 'Магазин' }, ['-# Магазин принимает заказы без звонка', '+# Магазин']],
    [
      'the result',
      { result: 'Заказы идут.' },
      ['-Покупатель сам оформляет заказ.', '-Менеджер видит его сразу.', '+Заказы идут.'],
    ],
    ['what is not done', { avoid: '' }, ['-- мобильное приложение', '+—']],
    [
      'the text of one condition',
      { conditions: [{ id: 'c2', text: 'Страница понятна' }] },
      ['-- c2: Страница заказа понятна', '-  новому покупателю', '+- c2: Страница понятна'],
    ],
    [
      'the check of one condition',
      { conditions: [{ id: 'c1', run: 'npm test' }] },
      ['-  Проверка: программа — pnpm exec vp test run order -- --bail', '+  Проверка: программа — npm test'],
    ],
    [
      'the state of one condition',
      { conditions: [{ id: 'c1', state: 'выполнено', day: '2026-12-25', why: 'тест зелёный' }] },
      ['+  Состояние: выполнено 2026-12-25 — тест зелёный'],
    ],
  ])('%s changes only its own lines', (_, changes, lines) => {
    const { project, file } = newProject('ru', { 'g1.md': SHOP });
    const now = goal.update(project, 'g1', changes);
    // "Состояние: открыто" stands once, so its old line is in the difference too.
    const want =
      'conditions' in changes && 'state' in (changes.conditions as object[])[0]
        ? ['-  Состояние: открыто', ...lines]
        : lines;
    expect(diff(SHOP, file('g1.md'))).toEqual(want);
    expect(now.conditions.map((c: Condition) => c.id)).toEqual(['c1', 'c2', 'c4']);
    expect(goal.read(project).active).toEqual(now);
  });

  // Many files are written: a loaded computer needs more than the usual five seconds.
  const SLOW = { timeout: 60000 };

  // Lines of a person right under each field. Whatever stands there, only the first line of the edited field may go.
  const OWN = ['- c1: Заказ оплачен', '  Проверка: программа — npm test', '  Состояние: открыто'];
  const EDITS = {
    text: { id: 'c1', text: 'Заказ принят' },
    check: { id: 'c1', by: 'программа', run: 'npm run e2e' },
    'the way to check': { id: 'c1', by: 'человек', look: 'оформить заказ' },
    state: { id: 'c1', state: 'выполнено', why: 'владелец оформил' },
    'a new condition': { text: 'Возврат денег', by: 'человек' },
  };
  const FOREIGN = [
    '- Чек приходит на почту',
    '* Чек приходит на почту',
    '1. Чек приходит на почту',
    '- c2 Чек приходит на почту',
    '+ c2: Чек приходит на почту',
    'c2: Чек приходит на почту',
    '**c2**: Чек приходит на почту',
    '### c2: Чек приходит на почту',
    '| c2 | Чек приходит на почту |',
    '> Чек приходит на почту',
    '<!-- Чек приходит на почту -->',
    '``` чек приходит на почту',
    'Заметка: чек приходит на почту',
  ];
  const PLACES = ['text', 'check', 'state'].flatMap((name, at) =>
    ['', '  ', '    '].flatMap((pad) => ['', '  '].map((list) => [name, at, pad, list] as const)),
  );
  it.each(PLACES)(
    'a foreign line under the %s (%i, indent "%s", list "%s") is named and stays',
    SLOW,
    (_, at, pad, list) => {
      for (const line of FOREIGN) {
        // Plain text under the first line of a condition is the rest of its text.
        if (at === 0 && line.startsWith('Заметка')) continue;
        const own = OWN.map((l) => list + l);
        const text = small([...own.slice(0, at + 1), pad + line, ...own.slice(at + 1)]);
        for (const [name, edit] of Object.entries(EDITS)) {
          const { project, file } = newProject('ru', { 'g1.md': text });
          const was = goal.read(project);
          expect(was.active.conditions, line).toMatchObject([
            { id: 'c1', text: 'Заказ оплачен', state: 'открыто', why: '' },
          ]);
          expect(was.warnings, line).not.toEqual([]);
          const now = goal.update(project, 'g1', { conditions: [edit] });
          expect(now.conditions.at('id' in edit ? 0 : -1)).toMatchObject(edit);
          const left = file('g1.md').split('\n');
          const lost = text.split('\n').filter((l) => !left.includes(l));
          expect(
            lost.filter((l) => !own.includes(l)),
            `${name}: ${line}`,
          ).toEqual([]);
          expect(lost.length).toBeLessThanOrEqual(1);
        }
      }
    },
  );

  // The second condition as a person may write it. It is read as a condition only after a correction, but it is not lost.
  const STARTS = [
    'c2. Чек',
    'c2) Чек',
    'c2 Чек',
    'c2 — Чек',
    'c2',
    'с2: Чек',
    'C2. Чек',
    '(c2) Чек',
    '[c2] Чек',
    '«c2» Чек',
    '`c2`: Чек',
    '__c2__ Чек',
    '-c2: Чек',
    '• c2: Чек',
    '•c2: Чек',
    '— c2: Чек',
    '– c2. Чек',
    '· c2: Чек',
    '▪ c2: Чек',
    '→ c2: Чек',
    '✅ c2: Чек',
    '\u200Bc2: Чек',
    '1. c2: Чек',
    '1️⃣ c2: Чек',
    '- [X] c2: Чек',
    '> c2: Чек',
    '<!-- c2: Чек -->',
    'c 2: Чек',
    'c-2 Чек',
    'c.2 Чек',
    'c№2 Чек',
    'c0000002: Чек',
    'Условие 2: Чек',
    'Условие c2: Чек',
    'Умова №2. Чек',
    'Condition 2: Receipt',
    'Bedingung c2 – Beleg',
    '[v] c2: Чек',
    '- [v] c2: Чек',
    '- [да] c2: Чек',
    '- [в работе] c2 — Чек',
    'а) c2: Чек',
    '(б) c2. Чек',
    '1. а) c2 Чек',
    'v c2: Чек',
    'TODO: c2: Чек',
    'Условие (2): Чек',
    'Условие «c2»: Чек',
    'Условие (c2): Чек',
    'Условие-2: Чек',
    'Условие: 2. Чек',
    'Условие номер 2: Чек',
    'Condition no. 2: Receipt',
    'Bedingung Nr. 2: Beleg',
    'c 2 — Чек',
    'c 2 - Чек',
    'c 2 Чек',
    'c (2) Чек',
    'с 2 — Чек',
    'с(2) Чек',
  ];
  // The same without a number that can be taken.
  const ITEMS = [
    '• Чек',
    '•Чек',
    '— Чек',
    '–Чек',
    '-Чек',
    '▪ Чек',
    '✅ Чек',
    '2: Чек',
    '2.Чек',
    '(2) Чек',
    '**2.** Чек',
    '№2. Чек',
    'б) Чек',
    'c1234567: Чек',
    '→ Чек',
    '⇒ Чек',
    '− Чек',
    '‐ Чек',
    '‑ Чек',
    '⋅ Чек',
    '» Чек',
    '✔️ Чек',
    '1️⃣ Чек',
    '[v] Чек',
    '[ ] Чек',
    'Условие: Чек',
    'Второе условие: Чек',
    '2-е условие: Чек',
  ];
  it.each([...STARTS.map((l) => [l, 'c3'] as const), ...ITEMS.map((l) => [l, 'c2'] as const)])(
    '"%s" is never the rest of a condition above: it is named, it stays, and its state is its own',
    SLOW,
    (line, next) => {
      const own = ['- c1: Заказ оплачен', '  Проверка: человек — оформить заказ', '  Состояние: открыто'];
      // A line without a number that is deeper than the condition is its sub-item: it is not looked at here.
      for (const pad of next === 'c3' ? ['', ' ', '    '] : [''])
        for (const at of [0, 1, 2]) {
          const second = [
            pad + line,
            `${pad}  Проверка: человек — открыть почту`,
            `${pad}  Состояние: выполнено 2026-12-21 — чек пришёл`,
          ];
          const text = small([...own.slice(0, at + 1), ...second]);
          const { project, folder, file } = newProject('ru', { 'g1.md': text });
          const was = goal.read(project);
          expect(was.active.conditions).toMatchObject([
            { id: 'c1', text: 'Заказ оплачен', look: at ? 'оформить заказ' : '', state: 'открыто', why: '' },
          ]);
          expect(goal.counts(was.active)).toEqual({ done: 0, open: 1, dropped: 0, of: 1, unread: 1 });
          expect(reasons(was.warnings).join('\n')).toContain(`«${line.trim()}» — нужно «- c<номер>: текст»`);
          for (const [name, edit] of Object.entries(EDITS)) {
            fs.writeFileSync(path.join(folder, 'g1.md'), text);
            const now = goal.update(project, 'g1', { conditions: [edit] });
            expect(now.conditions.at('id' in edit ? 0 : -1)).toMatchObject('id' in edit ? edit : { ...edit, id: next });
            const left = file('g1.md');
            expect(left, `${name}, under line ${at}`).toContain(`\n${second.join('\n')}\n`);
            expect(own.slice(0, at + 1).filter((l) => !left.includes(`${l}\n`)).length).toBeLessThanOrEqual(1);
          }
        }
    },
  );

  it('no pair of a mark and a way to write the number makes the line the rest of a condition above', SLOW, () => {
    const marks = [
      '',
      '- ',
      '• ',
      '1. ',
      '> ',
      'а) ',
      '(a) ',
      '[ ] ',
      '[v] ',
      '- [v] ',
      '- [да] ',
      '- [в работе] ',
      '- (готово) ',
    ];
    const words = [
      'Условие 2',
      'Условие (2)',
      'Условие «c2»',
      'Условие-2',
      'Условие № c2',
      'Умова «2»',
      'Condition no. 2',
    ];
    const numbers = ['c2', 'с2', 'c 2', 'с 2', 'c-2', '(c2)', '«c2»', '**c2**', 'c(2)', ...words];
    const tails = [': Чек', '. Чек', ') Чек', ' — Чек', ' - Чек', ' Чек'];
    const all = marks.flatMap((m) => numbers.flatMap((n) => tails.map((t) => m + n + t)));
    const { project, folder, file } = newProject('ru', { 'g1.md': SHOP });
    const wrong = all.filter((line) => {
      // The first one is a condition, the second one is plain Russian text: "с 2 января".
      if (/^- [cс]2: |с 2 Чек$/.test(line)) return false;
      const second = [line, '  Проверка: человек', '  Состояние: выполнено 2026-12-21 — да'];
      fs.writeFileSync(path.join(folder, 'g1.md'), small(['- c1: Заказ оплачен', ...second]));
      const { done, unread } = goal.counts(goal.read(project).active);
      const now = goal.update(project, 'g1', { conditions: [EDITS.text, EDITS['a new condition']] });
      const kept = file('g1.md').includes(`\n${second.join('\n')}\n`);
      return done !== 0 || unread !== 1 || !kept || now.conditions.at(-1).id !== 'c3';
    });
    expect(wrong).toEqual([]);
  });

  it.each([
    'новому покупателю',
    'с 2 января по 5 марта',
    'с 9:00 до 18:00',
    'с 9.30 утра',
    'C2C и B2B',
    'c2b',
    '2.5 секунды',
    '10:30 по Киеву',
    '5 минут',
    '№5 в списке',
    '(с телефона)',
    '«Оплатить» нажимается',
    '--bail',
    '-5 градусов',
    'условие договора',
    'условия 2 договоров',
    'см. c2',
    '(см. c2)',
    'как в c2',
    'т. е. c2',
    'с 2 — 5 января',
    'с 2 часов ночи',
    'C++ 17',
    '< 2 секунд',
    '≈ 5 минут',
    '± 2 дня',
    '−5 градусов',
    '№ 5 в списке',
    '[Оплатить] нажимается',
  ])('"%s" is still the rest of a condition and of what a person looks at', (line) => {
    const lines = ['- c1: Понятно', `  ${line}`, '  Проверка: человек — смотреть', `  ${line}`, '  Состояние: открыто'];
    const r = goal.read(newProject('ru', { 'g1.md': small(lines) }).project);
    expect(r.active.conditions).toMatchObject([
      { text: `Понятно ${line}`, look: `смотреть ${line}`, state: 'открыто' },
    ]);
    expect(r.warnings).toEqual([]);
  });

  it.each([
    ['', 'Ещё чек'],
    ['  ', 'Ещё чек'],
    ['  ', '2 — чек'],
  ])('a second check under a condition is of the line above it, whatever that line is: "%s%s"', (pad, line) => {
    const second = [
      pad + line,
      '  Проверка: человек — открыть почту',
      '  Состояние: выполнено 2026-12-21 — чек пришёл',
    ];
    const own = ['- c1: Заказ оплачен', '  Проверка: человек — оформить', '  заказ'];
    for (const mine of [own, [own[0], '  Проверка: программа — npm test'], [...own, '  Состояние: открыто']]) {
      const text = small([...mine, ...second]);
      const { project, folder, file } = newProject('ru', { 'g1.md': text });
      const r = goal.read(project);
      expect(r.active.conditions).toMatchObject([{ id: 'c1', text: 'Заказ оплачен', state: 'открыто', why: '' }]);
      if (mine.length > 2) expect(r.active.conditions[0].look).toBe('оформить заказ');
      expect(goal.counts(r.active)).toMatchObject({ done: 0, of: 1, unread: 1 });
      expect(reasons(r.warnings).join('\n')).toContain(`«${line}» — нужно`);
      for (const [name, edit] of Object.entries(EDITS)) {
        fs.writeFileSync(path.join(folder, 'g1.md'), text);
        goal.update(project, 'g1', { conditions: [edit] });
        expect(file('g1.md'), name).toContain(`\n${second.join('\n')}\n`);
      }
    }
  });

  it.each([[[]], [['  - картой', '    Проверка: человек — картой']]])(
    'a second check with no other line above it is only named, the state is still of the condition: %j',
    (lines) => {
      const own = ['- c1: Заказ оплачен', '  Проверка: человек — оформить', ...lines, '  Проверка: человек — ещё раз'];
      const text = small([...own, '  Состояние: выполнено 2026-12-21 — да']);
      const r = goal.read(newProject('ru', { 'g1.md': text }).project);
      expect(r.active.conditions).toMatchObject([{ id: 'c1', look: 'оформить', state: 'выполнено' }]);
      expect(reasons(r.warnings).join('\n')).toContain('c1: строка «Проверка» стоит дважды, действует первая');
      expect(goal.counts(r.active)).toMatchObject({ done: 1, unread: 0 });
    },
  );

  it.each([
    ['no state', []],
    ['its state above the check', ['  Состояние: выполнено 2026-12-20 — да']],
  ])('every edit is written when lines of a person part a command from a second check: %s', (_, state) => {
    const foreign = ['  --bail', '  Ещё чек', '  Проверка: человек', '  Состояние: выполнено 2026-12-21 — да'];
    const text = small(['- c1: Заказ оплачен', ...state, '  Проверка: программа — npm test', ...foreign]);
    const { project, folder, file } = newProject('ru', { 'g1.md': text });
    for (const [name, change] of Object.entries(EDITS)) {
      fs.writeFileSync(path.join(folder, 'g1.md'), text);
      const now = goal.update(project, 'g1', { conditions: [change] });
      expect(now.conditions.at('id' in change ? 0 : -1), name).toMatchObject(change);
      expect(file('g1.md'), name).toContain(`\n${foreign.slice(1).join('\n')}\n`);
      expect(file('g1.md'), name).toContain('\n  --bail\n');
      expect(goal.counts(goal.read(project).active).unread, name).toBe(1);
    }
  });

  it.each([
    ['ru', 'Проверка: человек', 'если это продолжение, допишите её в строку выше'],
    ['uk', 'Перевірка: людина', 'якщо це продовження, допишіть його до рядка вище'],
    ['en', 'Check: human', 'if it continues the line above, join them'],
    ['de', 'Prüfung: Mensch', 'gehört sie zur Zeile darüber, dort anfügen'],
  ] as const)(
    '%s: the remark about a wrapped line with a dash says how to go on with the text',
    (lang, check, said) => {
      const lines = ['- c1: Заказ оплачен', '  — без звонка', `  ${check} — сайт`, '— и почта'];
      const r = goal.read(newProject(lang, { 'g1.md': small(lines) }).project);
      // The line is of the condition: it is not asked to become one of its own.
      expect(reasons(r.warnings).find((w) => w.includes('без звонка'))).not.toContain('- c<');
      for (const line of ['— без звонка', '— и почта']) {
        expect(reasons(r.warnings).find((w) => w.includes(line))).toContain(said);
      }
    },
  );

  it.each([
    ['in a code block', ['```', 'c2. Чек', '```'], '«c2. Чек» стоит в блоке кода'],
    ['under a heading below the list', ['', '## Этап два', 'c2. Чек'], '«c2. Чек» стоит под заголовком «Этап два»'],
    ['under that heading behind a word', ['', '## Этап два', 'TODO: c2: Чек'], '«TODO: c2: Чек» стоит под'],
    ['as a heading', ['## • c2: Чек', '  Состояние: выполнено — да'], '«## • c2: Чек» — нужно'],
    ['after an empty line', ['', 'c2. Чек', '  Состояние: выполнено — да'], '«c2. Чек» — нужно'],
  ])('a condition written otherwise %s is named and counted as not read, its number is taken', (_, lines, reason) => {
    const { project } = newProject('ru', { 'g1.md': small([...condition('c1'), ...lines]) });
    const r = goal.read(project);
    expect(r.warnings).toHaveLength(1);
    expect(r.warnings[0].reason).toContain(reason);
    expect(goal.counts(r.active)).toEqual({ done: 0, open: 1, dropped: 0, of: 1, unread: 1 });
    const now = goal.update(project, 'g1', { conditions: [{ text: 'Возврат', by: 'человек' }] });
    expect(now.conditions.map((c: Condition) => c.id)).toEqual(['c1', 'c3']);
  });

  it('a note of a person about a condition of the list is not a condition that is not read', () => {
    const lines = [...condition('c1'), '', '## Заметки', 'c1 проверяем каждый месяц.', '- картой', '- по счёту'];
    const r = goal.read(newProject('ru', { 'g1.md': small(lines) }).project);
    expect(r.warnings).toEqual([]);
    expect(goal.counts(r.active).unread).toBe(0);
  });

  it('sub-items of a condition are not counted as conditions that are not read', () => {
    const lines = ['- c1: Оплата', '  - картой', '  • по счёту', '  Проверка: человек', '  Состояние: открыто'];
    const r = goal.read(newProject('ru', { 'g1.md': small(lines) }).project);
    expect(r.warnings).toHaveLength(2);
    expect(r.active.conditions).toMatchObject([{ text: 'Оплата', by: 'человек' }]);
    expect(goal.counts(r.active).unread).toBe(0);
  });

  it.each([
    ['ru', 'Условия: выполнено 1 из 1, снято 0; похожи на условия, но не прочитаны: 1'],
    ['uk', 'Умови: виконано 1 з 1, знято 0; схожі на умови, але не прочитані: 1'],
    ['en', 'Conditions: 1 of 1 done, 0 dropped; look like conditions but are not read: 1'],
    ['de', 'Bedingungen: 1 von 1 erfüllt, 0 gestrichen; sehen aus wie Bedingungen, sind aber nicht gelesen: 1'],
  ] as const)('%s: the score does not say "1 of 1" alone when there are two conditions', (lang, score) => {
    const lines = [...condition('c1', 'выполнено 2026-12-21 — тест'), 'c2. Чек', '  Проверка: человек'];
    const r = goal.read(newProject(lang, { 'g1.md': small(lines) }).project);
    expect(goal.lines(r).lines).toContain(score);
  });

  it('after an empty line a check and a state are free text: they are not read, and an edit leaves them', () => {
    const free = ['', '  Проверка: программа — npm test', '', 'Состояние: выполнено 2026-12-21 — да'];
    const { project, file } = newProject('ru', { 'g1.md': small(['- c1: Заказ оплачен', ...free]) });
    const r = goal.read(project);
    expect(r.active.conditions).toMatchObject([{ id: 'c1', by: '', run: '', state: 'открыто' }]);
    expect(goal.counts(r.active)).toMatchObject({ done: 0, of: 1 });
    const edit = { id: 'c1', by: 'человек', state: 'снято', day: '2026-12-22', why: 'нет' };
    goal.update(project, 'g1', { conditions: [edit] });
    const mine = ['  Проверка: человек', '  Состояние: снято 2026-12-22 — нет'];
    expect(file('g1.md')).toBe(small(['- c1: Заказ оплачен', ...mine, ...free]));
    // A whole condition above them: nothing to say.
    expect(goal.read(project).warnings).toEqual([]);
  });

  it.each(['открыто', 'выполнено 2026-12-21 — да'])(
    'a check that becomes one of a person does not take the line below it, nor part the state from its condition: %s',
    (state) => {
      const own = ['- c1: Заказ', '  Проверка: программа — npm test'];
      const { project, file } = newProject('ru', {
        'g1.md': small([...own, '  -- --bail', `  Состояние: ${state}`]),
      });
      goal.update(project, 'g1', { conditions: [{ id: 'c1', by: 'человек', look: 'оформить' }] });
      expect(file('g1.md')).toBe(
        small([own[0], '  Проверка: человек — оформить', `  Состояние: ${state}`, '  -- --bail']),
      );
    },
  );

  it('the state and the command are one line: what stands below is named and stays below its condition', () => {
    const second = [
      '- c2: Чек',
      '  Проверка: человек — открыть почту',
      '  и найти чек',
      '  Состояние: выполнено 2026-12-21 — владелец нашёл',
      '  чек в почте',
    ];
    const first = ['- c1: Заказ оплачен', '  Проверка: программа — npm test', '  --bail'];
    const { project, file } = newProject('ru', { 'g1.md': small([...first, ...second]) });
    const r = goal.read(project);
    expect(r.active.conditions[1]).toMatchObject({ look: 'открыть почту и найти чек', why: 'владелец нашёл' });
    expect(reasons(r.warnings).join('\n')).toContain('c2: строка «чек в почте» не читается');
    goal.update(project, 'g1', {
      conditions: [
        { id: 'c1', state: 'выполнено', day: '2026-12-25', why: 'тест' },
        { text: 'Возврат', by: 'человек' },
      ],
    });
    const third = ['- c3: Возврат', '  Проверка: человек', '  Состояние: открыто'];
    expect(file('g1.md')).toBe(small([...first, '  Состояние: выполнено 2026-12-25 — тест', ...second, ...third]));
  });

  it.each([
    ['a heading', ['### c2: Возврат']],
    ['an item without a colon', ['- c2 Возврат']],
    ['a code block', ['```', '- c2: Возврат', '```']],
    ['a foreign heading below the list', ['', '## Этап два', '- c2: Возврат']],
  ])('a number that stands in %s is not given to a new condition', (_, lines) => {
    const { project } = newProject('ru', { 'g1.md': small([...condition('c1'), ...lines]) });
    const now = goal.update(project, 'g1', { conditions: [{ text: 'Чек', by: 'человек' }] });
    expect(now.conditions.map((c: Condition) => c.id)).toEqual(['c1', 'c3']);
  });

  it('after the last possible number of a condition: a refusal that names it', () => {
    const text = small(condition('c999999'));
    const { project, file } = newProject('ru', { 'g1.md': text });
    const add = () => goal.update(project, 'g1', { conditions: [{ text: 'Чек', by: 'человек' }] });
    expect(add).toThrow('после c999999 номеров больше нет');
    expect(file('g1.md')).toBe(text);
  });

  it('conditions that an edit does not name stay as they were', () => {
    const { project } = newProject('ru', { 'g1.md': SHOP });
    const now = goal.update(project, 'g1', { conditions: [{ id: 'c1', text: 'Заказ оплачен' }] });
    expect(now.conditions).toEqual([{ ...SHOP_CONDITIONS[0], text: 'Заказ оплачен' }, ...SHOP_CONDITIONS.slice(1)]);
  });

  it('the whole list as it was read changes nothing', () => {
    const { project, file } = newProject('ru', { 'g1.md': SHOP });
    goal.update(project, 'g1', { conditions: goal.read(project).active.conditions });
    expect(file('g1.md')).toBe(SHOP);
  });

  it('a new one gets a number that was not given yet, also when the last one is dropped', () => {
    const { project, file } = newProject('ru', { 'g1.md': SHOP });
    const now = goal.update(project, 'g1', { conditions: [{ text: 'Чек приходит на почту', by: 'человек' }] });
    expect(now.conditions.map((c: Condition) => c.id)).toEqual(['c1', 'c2', 'c4', 'c5']);
    expect(file('g1.md')).toBe(`${SHOP}- c5: Чек приходит на почту\n  Проверка: человек\n  Состояние: открыто\n`);
  });

  it('dropped only with a reason; the line of the condition stays', () => {
    const { project, file } = newProject('ru', { 'g1.md': SHOP });
    for (const c of [
      { id: 'c1', state: 'снято' },
      { id: 'c1', state: 'снято', why: ' — ' },
      { id: 'c1', state: 'выполнено' },
      { id: 'c1', state: 'готово', why: 'x' },
      { id: 'c1', remove: true },
      { id: 'c1', text: '' },
      { id: 'c3', text: 'нет такого' },
    ])
      expect(() => goal.update(project, 'g1', { conditions: [c] })).toThrow();
    expect(() => goal.update(project, 'g1', { conditions: null })).toThrow();
    expect(file('g1.md')).toBe(SHOP);
    const now = goal.update(project, 'g1', { conditions: [{ id: 'c1', state: 'снято', why: 'не нужно' }] });
    expect(now.conditions[0]).toMatchObject({
      id: 'c1',
      text: 'Заказ доходит до оплаты',
      state: 'снято',
      why: 'не нужно',
    });
    expect(now.conditions[0].day).toBe(board.stamp().slice(0, 10));
    expect(goal.counts(now)).toEqual({ done: 1, open: 0, dropped: 2, of: 1, unread: 0 });
    // Opened again: the day and the reason go away.
    const back = goal.update(project, 'g1', { conditions: [{ id: 'c1', state: 'открыто' }] });
    expect(back.conditions).toEqual(SHOP_CONDITIONS);
    expect(file('g1.md')).toBe(SHOP);
  });

  it('a text that would hide or add conditions is refused, the file is not touched', () => {
    const { project, file } = newProject('ru', { 'g1.md': SHOP });
    for (const changes of [
      { result: 'a\n## Условия\n- c7: b' },
      { avoid: '# Новая цель' },
      { keep: '```\nне закрыт' },
      { title: 'a\n## Условия' },
      { conditions: [{ id: 'c1', text: 'a\n- c7: b' }] },
      { conditions: [{ id: 'c1', state: 'снято', why: 'a\n- c7: b' }] },
      { id: 'g2' },
    ])
      expect(() => goal.update(project, 'g1', changes)).toThrow();
    expect(file('g1.md')).toBe(SHOP);
  });

  // The file has a fence without a pair above the conditions, and every value of the edit has its own pair.
  it.each([
    ['takes the heading of a section', '```', { avoid: '```\nкод\n```' }],
    ['takes the conditions', '````', { result: '````\nкод\n````', avoid: '````\nкод\n````' }],
  ])('a code block that pairs with a stray fence and %s is refused, the file is not touched', (_, fence, changes) => {
    const text = SHOP.replace('- старые ссылки', `${fence}\n- старые ссылки`);
    const { project, file } = newProject('ru', { 'g1.md': text });
    expect(goal.read(project).active.conditions).toEqual(SHOP_CONDITIONS);
    expect(() => goal.update(project, 'g1', changes)).toThrow('правка не записана');
    expect(file('g1.md')).toBe(text);
  });

  it('an edit after which the file is too large to be read is refused, the file is not touched', () => {
    const { project, file } = newProject('ru', { 'g1.md': SHOP });
    expect(() => goal.update(project, 'g1', { result: 'я'.repeat(board.MAX_SIZE / 2) })).toThrow('256 КБ');
    expect(file('g1.md')).toBe(SHOP);
  });

  it('CRLF and the mark at the start of the file stay', () => {
    const text = `\uFEFF${SHOP.replaceAll('\n', '\r\n')}`;
    const { project, file } = newProject('ru', { 'g1.md': text });
    expect(goal.read(project).active.conditions).toEqual(SHOP_CONDITIONS);
    goal.update(project, 'g1', {
      conditions: [
        { id: 'c1', text: 'Заказ оплачен' },
        { text: 'Чек', by: 'человек' },
      ],
    });
    expect(file('g1.md')).toBe(
      `${text.replace('Заказ доходит до оплаты', 'Заказ оплачен')}- c5: Чек\r\n  Проверка: человек\r\n  Состояние: открыто\r\n`,
    );
  });

  it('a goal without the section of conditions gets it', () => {
    const { project } = newProject('en', { 'g1.md': '---\nid: g1\nstatus: active\n---\n# Goal' });
    const now = goal.update(project, 'g1', { result: 'Works.', conditions: [{ text: 'It starts', by: 'human' }] });
    expect(now).toMatchObject({
      title: 'Goal',
      result: 'Works.',
      conditions: [{ id: 'c1', by: 'человек', state: 'открыто' }],
    });
  });

  it('after a change of the board language the goal is the same file, and an edit loses nothing', () => {
    const { project, file } = newProject('ru', { 'g1.md': SHOP });
    const was = goal.read(project).active;
    for (const lang of ['de', 'uk', 'en'] as const) {
      board.setLang(project, lang);
      expect(file('g1.md')).toBe(SHOP);
      expect(goal.read(project).active).toEqual(was);
    }
    const now = goal.update(project, 'g1', {
      conditions: [
        { id: 'c1', state: 'done', why: 'green' },
        { text: 'New', by: 'human' },
      ],
    });
    expect(now.conditions.map((c: Condition) => [c.id, c.state])).toEqual([
      ['c1', 'выполнено'],
      ['c2', 'выполнено'],
      ['c4', 'снято'],
      ['c5', 'открыто'],
    ]);
    expect(goal.read(project).warnings).toEqual([]);
  });
});

describe('others write at the same moment', () => {
  const OTHER = `${SHOP}- c5: Чужое\n  Проверка: человек\n  Состояние: открыто\n`;

  it('a file changed after it was read: the edit is made on the new text', () => {
    const { project, folder, file } = newProject('ru', { 'g1.md': SHOP });
    vi.spyOn(board, 'readSmall').mockImplementationOnce(() => {
      fs.writeFileSync(path.join(folder, 'g1.md'), OTHER);
      return SHOP;
    });
    const now = goal.update(project, 'g1', { conditions: [{ text: 'Своё', by: 'человек' }] });
    expect(now.conditions.map((c: Condition) => c.text).slice(-2)).toEqual(['Чужое', 'Своё']);
    expect(file('g1.md')).toBe(`${OTHER}- c6: Своё\n  Проверка: человек\n  Состояние: открыто\n`);
  });

  it('a file that keeps changing: a refusal in the board language, the foreign text stays', () => {
    const { project, folder, file } = newProject('en', { 'g1.md': SHOP });
    vi.spyOn(board, 'readSmall').mockImplementation(() => {
      fs.writeFileSync(path.join(folder, 'g1.md'), OTHER);
      return SHOP;
    });
    expect(() => goal.update(project, 'g1', { title: 'Mine' })).toThrow('the file was changed');
    expect(file('g1.md')).toBe(OTHER);
    expect(fs.readdirSync(folder)).toEqual(['g1.md']);
  });

  it('a goal made between the check and the write: no second one is put in force', () => {
    const { project, folder, file } = newProject('ru');
    const write = fs.writeFileSync;
    vi.spyOn(fs, 'writeFileSync').mockImplementation((to, data, options) => {
      if (String(to).endsWith('g1.md') && !fs.existsSync(String(to))) write(to, SHOP);
      write(to, data, options);
    });
    expect(() => goal.create(project, DATA)).toThrow('уже действует g1');
    expect(fs.readdirSync(folder)).toEqual(['g1.md']);
    expect(file('g1.md')).toBe(SHOP);
  });

  /** Three processes that start together run this code; what they put in `said` is returned. */
  const three = async (project: string, code: string): Promise<string[]> => {
    const script = path.join(project, 'child.cjs');
    const at = path.join(ROOT, 'plugins', 'roadmap', 'goal.js');
    fs.writeFileSync(
      script,
      `const fs = require('fs');
const goal = require(${JSON.stringify(at)});
const [, , project, me] = process.argv;
const go = require('path').join(project, 'go');
const said = [];
fs.writeFileSync(go + me, '');
while (![0, 1, 2].every((n) => fs.existsSync(go + n)));
${code}
console.log(JSON.stringify(said));
`,
    );
    const one = (me: string) =>
      new Promise<string[]>((resolve, reject) => {
        execFile(
          process.execPath,
          [script, project, me],
          { env: named(), windowsHide: true, timeout: 40000 },
          (e, out) => (e ? reject(e) : resolve(JSON.parse(out))),
        );
      });
    return (await Promise.all(['0', '1', '2'].map(one))).flat();
  };

  it('three processes add conditions: every one that was said to be written is there', { timeout: 60000 }, async () => {
    const { project, folder } = newProject('ru', { 'g1.md': SHOP });
    const said = await three(
      project,
      `for (let i = 0; i < 20; i++) {
  const text = me + '-' + i;
  try { goal.update(project, 'g1', { conditions: [{ text, by: 'человек' }] }); said.push(text); } catch {}
}`,
    );
    const texts = goal.read(project).active.conditions.map((c: Condition) => c.text);
    expect(said.filter((t) => !texts.includes(t))).toEqual([]);
    expect([said.length, texts.length]).toEqual([60, 63]);
    expect(fs.readdirSync(folder)).toEqual(['g1.md']);
  });

  it('three processes create a goal: one is made, the others are refused', { timeout: 60000 }, async () => {
    const { project, folder } = newProject('ru');
    const said = await three(
      project,
      `try { said.push(goal.create(project, ${JSON.stringify(DATA)})); } catch (e) { said.push(e.message); }`,
    );
    expect(said.sort()).toEqual(['g1', ...Array(2).fill('уже действует g1: сначала закройте её')]);
    expect(fs.readdirSync(folder)).toEqual(['g1.md']);
  });
});

describe('the samples and the description of the format', () => {
  it.each(LANGS)('%s: the sample is a goal without remarks, in the words of its language', (lang) => {
    const name = lang === 'ru' ? 'samples-goals' : `samples-goals.${lang}`;
    const text = fs.readFileSync(path.join(ROOT, 'plugins', 'roadmap', name, 'g1.md'), 'utf8');
    const { project } = newProject(lang, { 'g1.md': text });
    const r = goal.read(project);
    expect([r.errors, r.warnings]).toEqual([[], []]);
    expect(new Set(r.active.conditions.map((c: Condition) => c.state))).toEqual(
      new Set(['открыто', 'выполнено', 'снято']),
    );
    expect(new Set(r.active.conditions.map((c: Condition) => c.by))).toEqual(new Set(['программа', 'человек']));
    for (const key of ['result', 'keep', 'avoid']) expect(r.active[key]).not.toBe('');
    for (const word of ['действует', 'Результат', 'Чем нельзя жертвовать', 'Чего не делаем', 'Условия', 'снято'])
      expect(text).toContain(WORDS[word][lang]);
  });

  it.each(LANGS)('%s: FORMAT names the folder, the command and every word', (lang) => {
    const text = fs.readFileSync(
      path.join(ROOT, 'plugins', 'roadmap', lang === 'ru' ? 'FORMAT.md' : `FORMAT.${lang}.md`),
      'utf8',
    );
    expect(text).toContain('.kermach\\goals\\');
    expect(text).toContain('kermach roadmap goal');
    for (const w of Object.values(WORDS))
      expect(text).toContain(`| \`${w.ru}\` | \`${w.uk}\` | \`${w.en}\` | \`${w.de}\` |`);
  });
});

describe('kermach roadmap goal', { timeout: 60000 }, () => {
  const run = (project: string, args: string[] = [], more: Record<string, string> = {}) => {
    const r = spawnSync(process.execPath, [CLI, 'roadmap', 'goal', ...args], {
      cwd: project,
      env: named(more),
      encoding: 'utf8',
      windowsHide: true,
      timeout: 30000,
    });
    return { status: r.status, out: r.stdout, err: r.stderr };
  };

  it('prints the goal in force, for an agent of a card too, and changes nothing', () => {
    const { project, folder, file } = newProject('ru', { 'g1.md': SHOP });
    const r = run(project, [], { KERMACH_CARD: 't5' });
    expect([r.status, r.err]).toEqual([0, '']);
    for (const s of [
      'g1 (действует) Магазин принимает заказы без звонка',
      'Условия: выполнено 1 из 2, снято 1',
      'Менеджер видит его сразу.',
      '- старые ссылки открываются',
      '- мобильное приложение',
      'c1 [открыто] Заказ доходит до оплаты',
      'Проверка: программа — pnpm exec vp test run order -- --bail',
      'c2 [выполнено 2026-12-21 — владелец оформил заказ сам] Страница заказа понятна новому покупателю',
      'c4 [снято 2026-12-22 — покупатели входят по номеру] Есть вход через соцсети',
    ])
      expect(r.out).toContain(s);
    expect(file('g1.md')).toBe(SHOP);
    expect(fs.readdirSync(folder)).toEqual(['g1.md']);
  });

  it.each([
    ['ru', 'Действующей цели нет'],
    ['uk', 'Активної цілі немає'],
    ['en', 'No active goal'],
    ['de', 'Kein aktives Ziel'],
  ] as const)('%s: no goal is an answer, not an error', (lang, said) => {
    const { project, folder } = newProject(lang);
    const r = goal.lines(goal.read(project));
    expect(r.ok).toBe(true);
    expect(r.lines[0]).toContain(said);
    expect(fs.existsSync(folder)).toBe(false);
  });

  it('two goals in force: code 4 and both are named; a closed goal is printed by its number', () => {
    const { project, folder } = newProject('ru', { 'g1.md': SHOP, 'g2.md': SHOP.replace('id: g1', 'id: g2') });
    const two = run(project);
    expect(two.status).toBe(4);
    expect(two.out).toContain('действующих целей больше одной: g1, g2');
    expect(two.out).not.toContain('Условия: выполнено');
    expect(two.out).not.toContain('Действующей цели нет');
    fs.writeFileSync(path.join(folder, 'g1.md'), SHOP.replace('status: действует', 'status: закрыта'));
    const one = run(project, ['g1']);
    expect(one.status).toBe(0);
    expect(one.out).toContain('g1 (закрыта) ');
    expect(run(project).out).toContain('g2 (действует) ');
    expect(run(project).out).toContain('Другие цели: g1 (закрыта)');
    expect(run(project, ['g7']).status).toBe(4);
  });

  it('a goal in force beside a file that is not read: code 4, and none is printed as the goal', () => {
    const { project } = newProject('ru', {
      'g1.md': SHOP,
      'g2.md': SHOP.replace('id: g1', 'id: g2').replace('- c2:', '- c1:'),
    });
    const r = run(project);
    expect(r.status).toBe(4);
    expect(r.out).toContain('Какая цель действует, непонятно');
    expect(r.out).toContain('g2.md: номер условия c1 стоит дважды');
    expect(r.out).toContain('Другие цели: g1 (действует)');
    expect(r.out).not.toContain('Условия: выполнено');
    expect(run(project, ['g1']).status).toBe(0);
  });

  it('a goal without a board is printed; without both the code is 3', () => {
    const { project } = newProject('ru', { 'g1.md': SHOP });
    fs.rmSync(path.join(project, '.kermach', 'roadmap'), { recursive: true });
    const r = run(project);
    expect([r.status, r.err]).toEqual([0, '']);
    expect(r.out).toContain('g1 (действует) ');
    fs.rmSync(path.join(project, '.kermach'), { recursive: true });
    expect(run(project).status).toBe(3);
  });

  it('a project inside another one: its own goal is taken, also when only the outer one has a board', () => {
    const { project } = newProject('ru', { 'g1.md': SHOP });
    const inner = path.join(project, 'packages', 'app');
    const deep = path.join(inner, 'src');
    fs.mkdirSync(deep, { recursive: true });
    // No goal of its own yet: the outer one.
    expect(run(deep).out).toContain('Магазин принимает заказы без звонка');
    const goals = path.join(inner, '.kermach', 'goals');
    fs.mkdirSync(goals, { recursive: true });
    fs.writeFileSync(path.join(goals, 'g1.md'), SHOP.replace('# Магазин принимает заказы', '# Приложение идёт'));
    for (const from of [inner, deep]) {
      const r = run(from);
      expect([r.status, r.err]).toEqual([0, '']);
      expect(r.out).toContain('g1 (действует) Приложение идёт');
      expect(r.out).not.toContain('Магазин');
    }
    expect(run(project).out).toContain('Магазин принимает заказы без звонка');
    // A board without goals is a project too: the goal above is not its own.
    fs.rmSync(goals, { recursive: true });
    fs.mkdirSync(path.join(inner, '.kermach', 'roadmap'));
    expect(run(deep).out).toContain('Действующей цели нет');
  });

  it('a goal that is not read is not called absent', () => {
    const { project } = newProject('ru', { 'g1.md': SHOP, 'g2.md': 'без шапки' });
    const r = goal.lines(goal.read(project), 'g2');
    expect(r.ok).toBe(false);
    expect(r.lines.join(' ')).toContain('Файл цели g2 не прочитан');
    expect(r.lines.join(' ')).not.toContain('цели g2 нет');
    expect(goal.lines(goal.read(project), 'g3').lines.join(' ')).toContain('цели g3 нет');
  });

  it('a foreign file in the folder is named, but it is not a goal: with no goal in force the code is 0', () => {
    const closed = SHOP.replace('status: действует', 'status: закрыта');
    const { project } = newProject('ru', { 'g1.md': closed, 'notes.txt': 'x' });
    const r = run(project);
    expect(r.status).toBe(0);
    expect(r.out).toContain('Действующей цели нет');
    expect(r.out).toContain('notes.txt: неверное имя');
    const broken = run(newProject('ru', { 'g1.md': 'без шапки' }).project);
    expect(broken.status).toBe(4);
    expect(broken.out).toContain('непонятно');
  });

  it('remarks are printed, a wrong argument is refused, the help names the command', () => {
    const { project } = newProject('en', { 'g1.md': small(['- c1: Works', '  Check: human', '  State: dropped']) });
    const r = run(project);
    expect(r.status).toBe(0);
    expect(r.out).toContain('c1: "dropped" without a reason');
    for (const args of [['--all'], ['t1'], ['g1', 'g2']]) {
      const bad = run(project, args);
      expect(bad.status).toBe(1);
      expect(bad.err).toContain('roadmap goal: ');
    }
    expect(run(project, ['--help']).out).toContain('kermach roadmap goal [gN]');
  });
});

/** A card file with these header lines. */
function putCard(project: string, id: string, ...head: string[]): void {
  const status = head.some((l) => l.startsWith('status:')) ? [] : ['status: в очереди'];
  fs.writeFileSync(
    path.join(project, '.kermach', 'roadmap', `${id}.md`),
    ['---', `id: ${id}`, ...status, ...head, '---', `# Card ${id}`, 'Free text.', ''].join('\n'),
  );
}
/** A phase that is going, without cards of its own. */
function putPhase(project: string, id: string): void {
  fs.writeFileSync(
    path.join(project, '.kermach', 'roadmap', `${id}.md`),
    ['---', `id: ${id}`, 'status: идёт', '---', '# Phase', ''].join('\n'),
  );
}
const cardFile = (project: string, id: string): string =>
  fs.readFileSync(path.join(project, '.kermach', 'roadmap', `${id}.md`), 'utf8');
const goalLine = (text: string): string | undefined => text.split('\n').find((l) => l.startsWith('goal:'));

/** What the check says about the links of cards to conditions, in the language of the board. */
type Said =
  | 'first'
  | 'errors'
  | 'notes'
  | 'missing'
  | 'none'
  | 'dropped'
  | 'unread'
  | 'card'
  | 'bare'
  | 'old'
  | 'apart';
const LINKS: Record<Lang, Record<Said, string>> = {
  ru: {
    errors: 'Цель проекта — ошибки в ключах goal:',
    notes: 'Цель проекта — замечания:',
    missing: 'goal: c99 — такого условия в цели g1 нет',
    none: 'goal: c1 — действующей цели нет',
    dropped: 'goal: c4 — условие снято',
    unread: 'цель не прочитана — ссылки на условия не проверены (kermach roadmap goal)',
    bare: 'ни одна карта не называет это условие',
    first: 'Проверка роадмапа: ошибок в ключах goal — 1, они ниже. Волну они не останавливают.',
    card: 'карта не прочитана, её ключ goal не проверен',
    old: 'это условие называют только готовые карты, и по датам не видно, что они закрыты под эту цель',
    apart: 'непрочитанные карты не в счёт',
  },
  uk: {
    errors: 'Ціль проєкту — помилки в ключах goal:',
    notes: 'Ціль проєкту — зауваження:',
    missing: 'goal: c99 — такої умови в цілі g1 немає',
    none: 'goal: c1 — активної цілі немає',
    dropped: 'goal: c4 — умову знято',
    unread: 'ціль не прочитано — посилання на умови не перевірено (kermach roadmap goal)',
    bare: 'жодна картка не називає цю умову',
    first: 'Перевірка роадмапу: помилок у ключах goal — 1, вони нижче. Хвилю вони не зупиняють.',
    card: 'картку не прочитано, її ключ goal не перевірено',
    old: 'цю умову називають лише готові картки, і з дат не видно, що їх закрито під цю ціль',
    apart: 'непрочитані картки не враховано',
  },
  en: {
    errors: 'Project goal — errors in the goal keys:',
    notes: 'Project goal — remarks:',
    missing: 'goal: c99 — goal g1 has no such condition',
    none: 'goal: c1 — there is no active goal',
    dropped: 'goal: c4 — the condition is dropped',
    unread: 'the goal is not read, so the links to conditions are not checked (kermach roadmap goal)',
    bare: 'no card names this condition',
    first: 'Roadmap check: errors in the goal keys — 1, they are below. They do not stop a wave.',
    card: 'the card is not read, its goal key is not checked',
    old: 'only done cards name this condition, and their dates do not show that they were closed for this goal',
    apart: 'cards that are not read do not count',
  },
  de: {
    errors: 'Projektziel — Fehler in den goal-Schlüsseln:',
    notes: 'Projektziel — Hinweise:',
    missing: 'goal: c99 — im Ziel g1 gibt es diese Bedingung nicht',
    none: 'goal: c1 — es gibt kein aktives Ziel',
    dropped: 'goal: c4 — die Bedingung ist gestrichen',
    unread: 'das Ziel wurde nicht gelesen, die Verweise auf Bedingungen sind nicht geprüft (kermach roadmap goal)',
    bare: 'keine Karte nennt diese Bedingung',
    first: 'Roadmap-Prüfung: Fehler in den goal-Schlüsseln — 1, sie stehen unten. Eine Welle halten sie nicht auf.',
    card: 'die Karte wurde nicht gelesen, ihr goal-Schlüssel ist nicht geprüft',
    old: 'nur fertige Karten nennen diese Bedingung, und ihre Daten zeigen nicht, dass sie für dieses Ziel geschlossen wurden',
    apart: 'nicht gelesene Karten zählen nicht mit',
  },
};

describe('a folder in the place of the file of a goal', () => {
  const FOLDER: Record<Lang, string> = {
    ru: 'это папка, а не файл цели',
    uk: 'це папка, а не файл цілі',
    en: 'this is a folder, not the file of a goal',
    de: 'das ist ein Ordner, keine Zieldatei',
  };
  it.each(LANGS)('%s: it is called a folder, not a wrong name', (lang) => {
    const { project, folder } = newProject(lang, { 'g2.md': SHOP.replace('id: g1', 'id: g2') });
    fs.mkdirSync(path.join(folder, 'g1.md'));
    expect(reasons(goal.read(project).errors)).toEqual([`g1.md: ${FOLDER[lang]}`]);
    expect(() => goal.update(project, 'g1', { title: 'x' })).toThrow(`g1.md: ${FOLDER[lang]}`);
  });

  it.each(LANGS)('%s: a link to a folder is called a folder too', (lang) => {
    const { project, folder } = newProject(lang, { 'g2.md': SHOP.replace('id: g1', 'id: g2') });
    const real = path.join(project, 'elsewhere');
    fs.mkdirSync(real);
    // A junction needs no rights on Windows; elsewhere the type is not looked at.
    fs.symlinkSync(real, path.join(folder, 'g4.md'), 'junction');
    expect(reasons(goal.read(project).errors)).toEqual([`g4.md: ${FOLDER[lang]}`]);
    expect(() => goal.update(project, 'g4', { title: 'x' })).toThrow(`g4.md: ${FOLDER[lang]}`);
  });

  const LINK: Record<Lang, string> = {
    ru: 'это ссылка, а не файл цели: положите сюда сам файл',
    uk: 'це посилання, а не файл цілі: покладіть сюди сам файл',
    en: 'this is a link, not the file of a goal: put the file itself here',
    de: 'das ist eine Verknüpfung, keine Zieldatei: die Datei selbst hier ablegen',
  };
  it.each(LANGS)('%s: a link that leads to no folder is called a link, neither a folder nor a wrong name', (lang) => {
    const { project, folder } = newProject(lang, { 'g2.md': SHOP.replace('id: g1', 'id: g2') });
    // A broken one: a link to a file needs rights on Windows.
    fs.symlinkSync(path.join(project, 'nowhere'), path.join(folder, 'g4.md'), 'junction');
    expect(reasons(goal.read(project).errors)).toEqual([`g4.md: ${LINK[lang]}`]);
    expect(() => goal.update(project, 'g4', { title: 'x' })).toThrow(`g4.md: ${LINK[lang]}`);
  });

  it('a folder with another name is a wrong name still', () => {
    const { project, folder } = newProject('ru', { 'g2.md': SHOP.replace('id: g1', 'id: g2') });
    fs.mkdirSync(path.join(folder, 'old'));
    expect(reasons(goal.read(project).errors)).toEqual(['old: неверное имя: допустимы только g<N>.md']);
  });
});

describe('a label in bold in the file of a goal', () => {
  const bold = (lang: Lang, form: (label: string) => string, item: string): string => {
    const w = (word: string) => WORDS[word][lang];
    return small([
      '- c1: Works',
      `  ${item}${form(w('Проверка'))} ${w('программа')} — npm test`,
      `  ${item}${form(w('Состояние'))} ${w('открыто')}`,
    ]);
  };
  const FORMS: [string, (label: string) => string, string][] = [
    ['**Label:**', (l) => `**${l}:**`, ''],
    ['**Label**:', (l) => `**${l}**:`, ''],
    ['__Label:__', (l) => `__${l}:__`, ''],
    ['an item of a list', (l) => `**${l}:**`, '- '],
  ];
  it.each(LANGS.flatMap((lang) => FORMS.map((f) => [lang, ...f] as const)))(
    '%s, %s: is read, and an edit keeps it',
    (lang, _name, form, item) => {
      const text = bold(lang, form, item);
      const { project, file } = newProject('ru', { 'g1.md': text });
      const r = goal.read(project);
      expect(r.warnings).toEqual([]);
      expect(r.active.conditions).toEqual([
        { id: 'c1', text: 'Works', by: 'программа', run: 'npm test', look: '', state: 'открыто', day: '', why: '' },
      ]);
      goal.update(project, 'g1', { conditions: [{ id: 'c1', state: 'выполнено', day: '2026-12-26', why: 'seen' }] });
      const label = `  ${item}${form(WORDS['Состояние'][lang])}`;
      const want = text.replace(`${label} ${WORDS['открыто'][lang]}`, `${label} выполнено 2026-12-26 — seen`);
      expect(file('g1.md')).toBe(want);
      expect(goal.read(project).active.conditions[0].state).toBe('выполнено');
    },
  );
});

describe('the conditions a card names', () => {
  it.each([
    ['c1, c3', ['c1', 'c3']],
    ['[c1, c3]', ['c1', 'c3']],
    // The letter may be the Cyrillic one and a capital, as in the file of a goal; a number said twice is one.
    ['С1, c03, c1', ['c1', 'c3']],
    ['—', []],
    ['', []],
  ])('goal: %s', (value, ids) => {
    const { project } = newProject('ru');
    putCard(project, 't1', `goal: ${value}`);
    const before = cardFile(project, 't1');
    const read = board.read(project);
    expect(read.cards[0].goal).toEqual(ids);
    expect(read.cards[0].extra).toEqual({});
    expect([read.errors, read.warnings]).toEqual([[], []]);
    expect(cardFile(project, 't1')).toBe(before);
  });

  it.each([
    ['ru', 'goal: «3, c1 c2» — нужно c<номер>'],
    ['uk', 'goal: «3, c1 c2» — потрібно c<номер>'],
    ['en', 'goal: «3, c1 c2» — needs c<number>'],
    ['de', 'goal: «3, c1 c2» — nötig ist c<Nummer>'],
  ] as const)('%s: a wrong item gives a remark, the right ones stay', (lang, remark) => {
    const { project } = newProject(lang);
    putCard(project, 't1', 'goal: c2, 3, c1 c2');
    const read = board.read(project);
    expect(read.cards[0].goal).toEqual(['c2']);
    // A board of another language also has the remark about its empty passport.
    expect(reasons(read.warnings.filter((w: { file: string }) => w.file === 't1.md'))).toEqual([`t1.md: ${remark}`]);
  });

  it('is written by create and update, and a change of the board language keeps the line', () => {
    const { project } = newProject('ru');
    const id = board.create(project, 'card', { title: 'New', goal: ['c1', 'c3'] });
    expect(goalLine(cardFile(project, id))).toBe('goal: c1, c3');
    board.update(project, id, { goal: ['c2'] });
    expect(goalLine(cardFile(project, id))).toBe('goal: c2');
    board.setLang(project, 'de');
    expect(goalLine(cardFile(project, id))).toBe('goal: c2');
    expect(board.read(project).cards[0].goal).toEqual(['c2']);
  });
});

// No key of a card has a list of words yet: the form is tried on a key that only this test adds.
describe('a list of words in a header key', () => {
  const FROM_BOARD = { canon: board.word, say: board.say, blank: board.blank, warnSay: board.warnSay };
  const KEY = 'only_test';
  beforeEach(() => {
    headKeys.CARD_KEYS[KEY] = { form: 'list', of: ['высокая', 'низкая'], item: (v: string) => (v === 'x1' ? v : '') };
  });
  afterEach(() => {
    delete headKeys.CARD_KEYS[KEY];
  });

  it('is read in any board language, beside items of its own form; a wrong item is named with the allowed words', () => {
    expect(headKeys.readList(KEY, '[high, niedrig, x1, high, soon]', FROM_BOARD)).toEqual({
      got: ['высокая', 'низкая', 'x1'],
      wrong: ['soon'],
    });
    expect(headKeys.badKey(KEY, 'high, soon', 'en', FROM_BOARD)).toBe(`${KEY}: «soon» — allowed are high, low`);
  });

  it('is written in the words of the board, from the program and by a change of the language', () => {
    expect(headKeys.writeKey(KEY, ['высокая', 'x1'], 'en', FROM_BOARD)).toBe('high, x1');
    expect(headKeys.writeKey(KEY, 'high,  x1, soon', 'de', FROM_BOARD)).toBe('hoch,  x1, soon');
  });
});

describe('roadmap check and the conditions of the goal', { timeout: 60000 }, () => {
  const roadmap = (project: string, ...args: string[]) => {
    const r = spawnSync(process.execPath, [CLI, 'roadmap', ...args], {
      cwd: project,
      env: named(),
      encoding: 'utf8',
      windowsHide: true,
      timeout: 30000,
    });
    return { status: r.status, out: r.stdout, err: r.stderr };
  };
  const NO_ERRORS = 'Проверка роадмапа (незаконченные фазы): ошибок нет.\n';
  /** What the check says about the keys goal, asked of the module; the command puts it under the lines of the board. */
  const links = (project: string, phase = ''): { out: string; ok: boolean; first: string } => {
    const { lines, ok, first } = goal.links(board.read(project), goal.read(project), phase);
    return { out: lines.map((l: string) => `${l}\n`).join(''), ok, first };
  };

  it.each(LANGS)('%s: a link to a condition that is not there is an error, a wave does not stop for it', (lang) => {
    const { project } = newProject(lang, { 'g1.md': SHOP });
    putCard(project, 't1', 'goal: c1, c99');
    putCard(project, 't2', 'goal: c2');
    const r = roadmap(project, 'check');
    // The first line does not say "no errors" above the errors.
    // A board of another language also has the remark about its empty passport, below.
    const said = `${LINKS[lang].first}\n\n${LINKS[lang].errors}\n- t1: ${LINKS[lang].missing}\n`;
    expect(r.out.slice(0, said.length)).toBe(said);
    expect(r.out).not.toContain('t2:');
    expect(r.status).toBe(4);
    expect(board.checkBoard(board.read(project))).toEqual([]);
  });

  it.each(LANGS)('%s: with no goal in force every link is an error', (lang) => {
    for (const goals of [{}, { 'g1.md': SHOP.replace('status: действует', 'status: закрыта') }]) {
      const { project } = newProject(lang, goals as Record<string, string>);
      putCard(project, 't1', 'goal: c1');
      const r = links(project);
      expect(r.out).toContain(`- t1: ${LINKS[lang].none}\n`);
      expect(r.ok).toBe(false);
    }
  });

  it.each(LANGS)('%s: an open condition without a card is named, and a card of a dropped one', (lang) => {
    const goals = small([
      ...condition('c1'),
      ...condition('c2'),
      ...condition('c3', 'выполнено 2026-12-21 — so'),
      ...condition('c4', 'снято — no'),
    ]);
    const { project } = newProject(lang, { 'g1.md': goals });
    // A done card covers its condition too.
    putCard(project, 't1', 'status: готово', 'goal: c1');
    putCard(project, 't2', 'goal: c4');
    const r = links(project);
    expect(r.out).toContain(
      `${LINKS[lang].notes}\n- t2: ${LINKS[lang].dropped}\n- c2: ${LINKS[lang].bare} — Условие c2\n`,
    );
    for (const id of ['c1', 'c3', 'c4']) expect(r.out).not.toContain(`- ${id}:`);
    expect(r.out).not.toContain(LINKS[lang].errors);
    expect(r.ok).toBe(true);
  });

  it.each(LANGS)('%s: a goal that is not read is not called absent', (lang) => {
    const { project } = newProject(lang, { 'g1.md': SHOP, 'g2.md': SHOP.replace('id: g1', 'id: g2') });
    putCard(project, 't1', 'goal: c1');
    putCard(project, 't2', 'goal: c99');
    const r = links(project);
    expect(r.out).toContain(`- ${LINKS[lang].unread}: t1, t2\n`);
    expect(r.out).not.toContain(LINKS[lang].bare);
    expect(r.out).not.toContain('t1: goal');
    expect(r.ok).toBe(false);
  });

  it('a wrong item of the key is an error of the check too', () => {
    const { project } = newProject('ru', { 'g1.md': small(condition('c1')) });
    putCard(project, 't1', 'goal: c1; c99');
    const r = links(project);
    expect(r.out).toContain('- t1: goal: «c1; c99» — нужно c<номер>\n');
    expect(r.ok).toBe(false);
  });

  /** The header of the goal in force and the goal before it. */
  const NOW = ['id: g2', 'status: действует', 'created: 2026-06-10 12:00'];
  const AGAIN = ['id: g2', 'status: действует', 'created: 2025-01-01 10:00'];
  const BEFORE = small(condition('c1'), [
    'id: g1',
    'status: закрыта',
    'created: 2026-01-01 09:00',
    'closed: 2026-06-10 11:00',
  ]);
  const DAY = ['id: g2', 'status: действует', 'created: 2026-06-10'];
  const DAY_BEFORE = BEFORE.replace('closed: 2026-06-10 11:00', 'closed: 2026-06-10');
  const DONE = 'status: готово';

  it.each(LANGS)('%s: a card done for an earlier goal does not cover the condition of the same number', (lang) => {
    const { project } = newProject(lang, {
      'g1.md': BEFORE,
      'g2.md': small([...condition('c1'), ...condition('c2'), ...condition('c3'), ...condition('c4')], NOW),
    });
    putCard(project, 't1', DONE, 'closed: 2026-01-02 10:00', 'goal: c1');
    putCard(project, 't2', DONE, 'closed: 2026-06-10 10:59', 'goal: c1, c2');
    putCard(project, 't3', DONE, 'closed: 2026-06-10 12:01', 'goal: c4');
    // It is not named: the numbers of a done card are of its own goal.
    putCard(project, 't4', DONE, 'closed: 2026-01-02 10:00', 'goal: c99');
    const r = links(project);
    expect(r.out).toContain(
      `\n${LINKS[lang].notes}\n` +
        `- c1: ${LINKS[lang].old}: t1, t2 — Условие c1\n` +
        `- c2: ${LINKS[lang].old}: t2 — Условие c2\n` +
        `- c3: ${LINKS[lang].bare} — Условие c3\n`,
    );
    expect(r.out).not.toContain('c4');
    expect(r.out).not.toContain('t4');
    expect(r.ok).toBe(true);
  });

  it.each([
    ['closed in the minute when the goal was made', NOW, [DONE, 'closed: 2026-06-10 12:00'], false],
    ['closed later', NOW, [DONE, 'closed: 2026-06-10 12:01'], true],
    ['closed later, the day only', NOW, [DONE, 'closed: 2026-06-11'], true],
    ['done without dates', NOW, [DONE], false],
    ['done without the closing date, made for this goal', NOW, [DONE, 'created: 2026-06-10 12:05'], true],
    ['done without the closing date, made earlier', NOW, [DONE, 'created: 2026-06-10 10:00'], false],
    // The work of an open card is still ahead, whenever the card was made.
    ['open, made earlier', NOW, ['created: 2026-01-02 10:00'], true],
    ['closed for the goal before one without a date', NOW.slice(0, 2), [DONE, 'closed: 2026-03-01'], false],
    ['closed after the goal before one without a date', NOW.slice(0, 2), [DONE, 'closed: 2026-07-01'], true],
    // This goal was closed, the other one was in force for a while, and this one was opened again.
    ['closed for the goal between', AGAIN, [DONE, 'closed: 2026-03-01 10:00'], false],
    ['closed before the goal between', AGAIN, [DONE, 'closed: 2025-03-01 10:00'], true],
    // A day without a time: which of the two goals of this day the card was closed for is not seen.
    ['closed on the day of the goal, which has no time', DAY, [DONE, 'closed: 2026-06-10 15:00'], false],
    ['closed on the closing day of the goal before', NOW, [DONE, 'closed: 2026-06-10 15:00'], false, DAY_BEFORE],
  ])('a card %s', (_name, head, card, covers, before = BEFORE) => {
    const { project } = newProject('ru', { 'g1.md': before, 'g2.md': small(condition('c1'), head) });
    putCard(project, 't1', ...card, 'goal: c1');
    const { out, ok } = links(project);
    expect(ok).toBe(true);
    if (covers) expect(out).toBe('');
    else expect(out).toContain(`- c1: ${LINKS.ru.old}: t1 — Условие c1\n`);
  });

  it('neither goal says when it was in force: a done card may be of the earlier one', () => {
    const { project } = newProject('ru', {
      'g1.md': small(condition('c1'), ['id: g1', 'status: закрыта']),
      'g2.md': small(condition('c1'), ['id: g2', 'status: действует']),
    });
    for (const id of ['t1', 't2', 't3', 't4', 't5', 't6'])
      putCard(project, id, DONE, 'closed: 2026-06-10 12:00', 'goal: c1');
    // A long list of them is cut.
    expect(links(project).out).toContain(`- c1: ${LINKS.ru.old}: t1, t2, t3, t4, t5… — Условие c1\n`);
  });

  it('the first goal of a project: a card done before it can name no other goal', () => {
    const { project } = newProject('ru', {
      'g1.md': small(condition('c1'), ['id: g1', 'status: действует', 'created: 2026-06-10 12:00']),
    });
    putCard(project, 't1', DONE, 'closed: 2026-01-02 10:00', 'goal: c1');
    expect(links(project)).toMatchObject({ ok: true, out: '' });
  });

  it.each(LANGS)('%s: a done card of this goal that names what the goal does not hold gets a remark', (lang) => {
    const { project } = newProject(lang, { 'g1.md': small(condition('c1')) });
    putCard(project, 't1', DONE, 'goal: c1, c99');
    const r = links(project);
    expect(r.out).toContain(`\n${LINKS[lang].notes}\n- t1: ${LINKS[lang].missing}\n`);
    expect(r.out).not.toContain(LINKS[lang].errors);
    expect(r.ok).toBe(true);
  });

  it('a done card closed after the change of the goal is of the new one: its wrong number is named', () => {
    const { project } = newProject('ru', { 'g1.md': BEFORE, 'g2.md': small(condition('c1'), NOW) });
    putCard(project, 't1', DONE, 'closed: 2026-12-20 10:00', 'goal: c1, c99');
    const r = roadmap(project, 'check');
    expect(r.out).toBe(`${NO_ERRORS}\n${LINKS.ru.notes}\n- t1: goal: c99 — такого условия в цели g2 нет\n`);
    // Remarks alone are no failure of the command.
    expect([r.status, r.err]).toEqual([0, '']);
  });

  it('a done card is not compared when there is no goal in force', () => {
    const { project } = newProject('ru', { 'g1.md': BEFORE });
    putCard(project, 't1', DONE, 'closed: 2026-01-02 10:00', 'goal: c99');
    expect(links(project)).toMatchObject({ ok: true, out: '' });
  });

  it('a goal that is not read says nothing about a done card', () => {
    const { project } = newProject('ru', { 'g1.md': 'no header\n' });
    putCard(project, 't1', DONE, 'goal: c99');
    expect(links(project)).toMatchObject({ ok: true, out: `\n${LINKS.ru.notes}\n- ${LINKS.ru.unread}\n` });
  });

  it('a condition with a slip in its line is not only called absent: the line is shown', () => {
    const { project } = newProject('ru', { 'g1.md': small([...condition('c1'), '- c2. Чек']) });
    const line =
      '- g1.md: «- c2. Чек» — нужно «- c<номер>: текст», условием эта строка не считается; если это продолжение, допишите её в строку выше\n';
    putCard(project, 't1', 'goal: c1');
    // No card names what is absent: the line is shown all the same, and it is no error.
    expect(links(project)).toMatchObject({ ok: true, out: `\n${LINKS.ru.notes}\n${line}` });
    putCard(project, 't2', 'goal: c2');
    putCard(project, 't3', 'goal: c2');
    const r = links(project);
    expect(r.out).toContain('- t2: goal: c2 — такого условия в цели g1 нет\n');
    expect(r.out.split(line)).toHaveLength(2);
    expect(r.ok).toBe(false);
  });

  it.each(LANGS)('%s: the remarks of the goal are shown when no card names an absent condition', (lang) => {
    const { project } = newProject(lang, { 'g1.md': small([...condition('c1'), '- c2. Check']) });
    putPhase(project, 'f1');
    putCard(project, 't1', 'phase: f1', 'goal: c1');
    for (const phase of ['', 'f1']) {
      const { out } = links(project, phase);
      expect(out, phase).toContain(`\n${LINKS[lang].notes}\n- g1.md: `);
      // The quotes around the line are of the language of the board.
      expect(out, phase).toMatch(/\n- g1\.md: [«"„]- c2\. Check[»"“] — /);
    }
  });

  it('a slip is shown beside a done card too, and only from the file of the goal in force', () => {
    const { project } = newProject('ru', {
      'g1.md': BEFORE.replace('\n- c1:', '\n- c3. Old\n- c1:'),
      'g2.md': small([...condition('c1'), '- c2. Чек'], NOW),
    });
    putCard(project, 't1', DONE, 'closed: 2026-12-20 10:00', 'goal: c1, c2');
    const r = links(project);
    expect(r.out).toContain('- t1: goal: c2 — такого условия в цели g2 нет\n- g2.md: «- c2. Чек» — ');
    expect(goal.read(project).warnings.map((w: { file: string }) => w.file)).toEqual(['g1.md', 'g2.md']);
    expect(r.out).not.toContain('g1.md');
    expect(r.ok).toBe(true);
  });

  it.each([
    ['without errors in the keys goal', 'goal: c1', ''],
    ['beside errors in the keys goal', 'goal: c1, c99', `\n\n${LINKS.ru.errors}\n- t1: ${LINKS.ru.missing}\n`],
  ])('errors of the board stay errors of the check %s', (_name, key, more) => {
    const { project } = newProject('ru', { 'g1.md': small(condition('c1')) });
    putPhase(project, 'f1');
    // The card says neither what files it changes nor how to check it.
    putCard(project, 't1', 'phase: f1', key);
    const found = board.checkBoard(board.read(project));
    expect(found.length).toBeGreaterThan(0);
    const r = roadmap(project, 'check');
    for (const x of found) expect(r.out).toContain(x.reason);
    expect(r.out).toContain(more);
    expect(r.out).toContain(`Проверка роадмапа (незаконченные фазы): ошибок ${found.length}.`);
    expect(r.status).toBe(4);
  });

  it.each(LANGS)('%s: a goal that is not read is said also when no card names a condition', (lang) => {
    const { project } = newProject(lang, { 'g1.md': 'no header\n' });
    putCard(project, 't1');
    expect(links(project)).toMatchObject({ ok: true, out: `\n${LINKS[lang].notes}\n- ${LINKS[lang].unread}\n` });
  });

  it.each(LANGS)('%s: a card that is not read is named, and the conditions are not simply bare', (lang) => {
    const { project } = newProject(lang, { 'g1.md': small(condition('c1')) });
    putCard(project, 't1', 'goal:', '  - c1', '  - c99');
    const r = links(project);
    expect(r.first).toBe(LINKS[lang].first);
    expect(r.out).toContain(`\n${LINKS[lang].errors}\n- t1.md: ${LINKS[lang].card} — `);
    expect(r.out).toContain(`- c1: ${LINKS[lang].bare} — Условие c1; ${LINKS[lang].apart}\n`);
    expect(r.ok).toBe(false);
  });

  it('a card that is not read on a board without goals changes nothing in the check', () => {
    const { project } = newProject('ru');
    putCard(project, 't1', 'goal:', '  - c1');
    expect(links(project)).toMatchObject({ ok: true, out: '' });
  });

  it('a key goal of a person on a board without goals is not an error', () => {
    const { project } = newProject('ru');
    putCard(project, 't1', 'goal: Сделать магазин');
    const r = roadmap(project, 'check');
    expect(r.out.startsWith(NO_ERRORS)).toBe(true);
    expect(r.out).not.toContain(LINKS.ru.errors);
    // The board still has its remark.
    expect(r.out).toContain('t1.md: goal: «Сделать магазин» — нужно c<номер>');
    expect(r.status).toBe(0);
  });

  it('a check of one phase looks at its cards only and names no bare conditions', () => {
    const { project } = newProject('ru', { 'g1.md': SHOP });
    putPhase(project, 'f1');
    putCard(project, 't1', 'phase: f1', 'goal: c99');
    putCard(project, 't2', 'goal: c98');
    // It may be of this phase: its file is not read.
    putCard(project, 't3', 'phase: f1', 'goal:', '  - c97');
    putCard(project, 't4', 'phase: f1', 'goal: c4');
    putCard(project, 't5', 'phase: f1', DONE, 'goal: c96');
    putCard(project, 't6', DONE, 'goal: c95');
    const r = roadmap(project, 'check', 'f1');
    expect(r.out).toContain(`- t3.md: ${LINKS.ru.card} — `);
    expect(r.out).toContain('- t1: goal: c99 — такого условия в цели g1 нет\n');
    expect(r.out).toContain(`- t4: ${LINKS.ru.dropped}\n`);
    expect(r.out).toContain('- t5: goal: c96 — такого условия в цели g1 нет\n');
    expect(r.out).not.toContain('c98');
    expect(r.out).not.toContain('c95');
    expect(r.out).not.toContain(LINKS.ru.bare);
  });

  it('a board without a goal and without the key is checked as before', () => {
    const { project } = newProject('ru');
    putCard(project, 't1');
    const r = roadmap(project, 'check');
    expect([r.status, r.out, r.err]).toEqual([0, NO_ERRORS, '']);
  });

  it('new t --goal writes the key and refuses what the goal does not hold', () => {
    const { project } = newProject('ru', { 'g1.md': SHOP });
    const folder = path.join(project, '.kermach', 'roadmap');
    for (const [value, said] of [
      ['c99', '--goal: c99 — такого условия в цели g1 нет'],
      ['three', '--goal: «three» — нужно c<номер>'],
      // Not one number: the card would get no key, and nobody would know.
      [',', '--goal: «,» — нужно c<номер>'],
      ['—', '--goal: «—» — нужно c<номер>'],
      ['[]', '--goal: «[]» — нужно c<номер>'],
    ]) {
      const bad = roadmap(project, 'new', 't', 'New', '--goal', value);
      expect(bad.err).toContain(said);
      expect(bad.status).toBe(1);
    }
    expect(roadmap(project, 'new', 't', 'New', '--goal').status).toBe(1);
    expect(fs.readdirSync(folder)).toEqual([]);
    const r = roadmap(project, 'new', 't', 'New', '--goal', 'С1,c2');
    expect([r.status, r.err]).toEqual([0, '']);
    expect(goalLine(cardFile(project, 't1'))).toBe('goal: c1, c2');
    expect(roadmap(project, '--help').out).toContain('--goal c1,c3');
  });

  it('new t --goal is refused when there is no goal to take a condition from', () => {
    const { project } = newProject('en');
    const r = roadmap(project, 'new', 't', 'New', '--goal', 'c1');
    expect(r.err).toContain('--goal: c1 — there is no active goal');
    expect(r.status).toBe(1);
  });

  it('new t --goal is refused when the goal is not read: the condition is not checked', () => {
    const { project } = newProject('ru', { 'g1.md': SHOP, 'g2.md': SHOP.replace('id: g1', 'id: g2') });
    const r = roadmap(project, 'new', 't', 'New', '--goal', 'c1');
    expect(r.err).toContain(`--goal: ${LINKS.ru.unread}`);
    expect(r.status).toBe(1);
    expect(fs.readdirSync(path.join(project, '.kermach', 'roadmap'))).toEqual([]);
  });

  it('new f --goal makes a phase with its own goal, with a goal of the project and without', () => {
    for (const goals of [{}, { 'g1.md': SHOP }]) {
      const { project } = newProject('ru', goals as Record<string, string>);
      const r = roadmap(project, 'new', 'f', 'Support', '--goal', 'Orders work');
      expect([r.status, r.err]).toEqual([0, '']);
      expect(r.out).toContain('заведена f1: ');
      const [phase] = board.read(project).phases;
      expect([phase.id, phase.title, phase.goal]).toEqual(['f1', 'Support', 'Orders work']);
    }
  });

  it('new f --goal without a board is refused: a folder of goals is not one', () => {
    const { project } = newProject('ru', { 'g1.md': SHOP });
    fs.rmSync(path.join(project, '.kermach', 'roadmap'), { recursive: true });
    expect(roadmap(project, 'new', 'f', 'Support', '--goal', 'Orders work').status).toBe(3);
    expect(fs.readdirSync(path.join(project, '.kermach'))).toEqual(['goals']);
  });

  it.each(LANGS)('%s: start with a summary says what the check says', async (lang) => {
    const { project } = newProject(lang, { 'g1.md': small([...condition('c1'), ...condition('c2')]) });
    putCard(project, 't1', 'goal: c1, c99');
    // The window of the project: it answers that the tab of the main session is open.
    const pipe = guard.mintPipe('test');
    const asked: string[] = [];
    const server = net.createServer((sock) => {
      sock.on('error', () => {});
      sock.once('data', (d) => {
        asked.push(JSON.parse(String(d)).cmd);
        sock.end(`${JSON.stringify({ ok: true, sid: 's1', title: 'Main' })}\n`);
      });
    });
    await new Promise<void>((resolve) => {
      server.listen(pipe, resolve);
    });
    try {
      const env = named({ KERMACH_BROWSER_PIPE: pipe, KERMACH_BROWSER_AUTH: 'test' });
      const out = await new Promise<string>((resolve, reject) => {
        execFile(
          process.execPath,
          [CLI, 'roadmap', 'start', '--summary', 'Done'],
          { cwd: project, env, encoding: 'utf8', windowsHide: true, timeout: 30000 },
          (e, stdout, stderr) => (e ? reject(new Error(`${e.message}\n${stderr}`)) : resolve(stdout)),
        );
      });
      expect(asked).toEqual(['roadmap-start']);
      expect(out).toContain(
        `\n${LINKS[lang].first}\n\n${LINKS[lang].errors}\n- t1: ${LINKS[lang].missing}\n\n` +
          `${LINKS[lang].notes}\n- c2: ${LINKS[lang].bare} — Условие c2\n`,
      );
    } finally {
      await new Promise((resolve) => {
        server.close(resolve);
      });
    }
  });
});

describe('the tasks and the format name the key', () => {
  it.each(LANGS)('%s: the tasks that make cards ask for it', (lang) => {
    const { project } = newProject(lang);
    for (const name of ['compose', 'adopt', 'newcard'] as const) {
      const made = prompt[name](project, { lang });
      expect(made.error).toBeUndefined();
      expect(made.text, name).toContain('`goal`');
      expect(made.text, name).toContain('`kermach roadmap goal`');
    }
  });

  it.each(LANGS)('%s: FORMAT has the key of a card and its flag', (lang) => {
    const text = fs.readFileSync(
      path.join(ROOT, 'plugins', 'roadmap', lang === 'ru' ? 'FORMAT.md' : `FORMAT.${lang}.md`),
      'utf8',
    );
    expect(text).toContain('\n| `goal` |');
    expect(text).toContain('--goal c1,c3');
  });
});
