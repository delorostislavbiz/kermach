// `kermach roadmap find "words"`: a search by words over the title, the task, the result and the files of the cards of
// the board, the done ones too. No more than 10 lines and "shown N of M" at the end; reading changes no file.
// The search itself is asked of its module; the command runs where the command is what is checked. It is
// dist/bin/kermach.cjs: the build is made before the tests (`pnpm run build`).
import { spawnSync, type SpawnSyncReturns } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import { removeFolder } from '../remove-folder.ts';

const require = createRequire(import.meta.url);
const guard = require('../guard.cjs');
const board = require('../../plugins/roadmap/board.js');
const search = require('../../plugins/roadmap/find.js');
const ROOT = path.join(import.meta.dirname, '..', '..');
const CLI = path.join(ROOT, 'dist', 'bin', 'kermach.cjs');

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-find-'));
afterAll(() => removeFolder(work));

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
const find = (project: string, ...args: string[]): SpawnSyncReturns<string> => roadmap(project, 'find', ...args);

/** What a successful command prints. */
function printed(project: string, ...args: string[]): string[] {
  const r = find(project, ...args);
  expect([r.status, r.stderr]).toEqual([0, '']);
  return r.stdout.trimEnd().split('\n');
}
/** The answer of a search: its lines, the card lines and their numbers. */
function answer(project: string, query: string): { lines: string[]; rows: string[]; ids: string[] } {
  const lines: string[] = search.lines(board.read(project), query);
  const rows = lines.filter((l) => /^t\d+ /.test(l));
  return { lines, rows, ids: rows.map((l) => l.split(' ')[0]) };
}

type CardText = {
  title: string;
  status?: string;
  closed?: string;
  created?: string;
  what?: string;
  done?: string;
  files?: string;
};

function writeCard(folder: string, num: number, c: CardText): void {
  const text = [
    '---',
    `id: t${num}`,
    `status: ${c.status || 'в очереди'}`,
    `created: ${c.created || '2026-09-01 10:00'}`,
    ...(c.closed ? [`closed: ${c.closed}`] : []),
    '---',
    `# ${c.title}`,
    `Что сделать: ${c.what || 'обычная работа по списку.'}`,
    'Зачем: так надо.',
    `Файлы: ${c.files || '`src/common.js`'}`,
    'Как проверить: запуск.',
    `Что сделано: ${c.done || '—'}`,
    'Доказательство: —',
    '',
  ].join('\n');
  fs.writeFileSync(path.join(folder, `t${num}.md`), text);
}

const day = (n: number): string => `2026-10-${String(n).padStart(2, '0')}`;

/** 37 done cards share one word; the later the number, the later the day of closing (several a day). */
const COUPONS = Array.from({ length: 37 }, (_, i) => 101 + i);
const couponDay = (num: number): string => day(1 + Math.floor((num - 101) / 2));

const SPECIAL: Record<number, CardText> = {
  17: { title: 'Корзина пересчитывает доставку', status: 'готово', closed: `${day(20)} 12:00` },
  18: { title: 'Настройки магазина', what: 'включить мультивалюту на витрине.' },
  19: { title: 'Картинки товаров', status: 'готово', closed: `${day(21)} 09:30`, done: 'наложен водяной знак.' },
  20: { title: 'Обмен с банком', files: '`plugins/shop/currency-rate.js`' },
  // A file with these words in another order of weight: the title beats the text.
  21: { title: 'Разное', what: 'поправить гирлянду в шапке.', status: 'готово', closed: `${day(28)} 09:00` },
  22: { title: 'Гирлянда в шапке', status: 'готово', closed: `${day(2)} 09:00` },
  23: { title: 'Путь к папке в чате', status: 'готово', closed: `${day(1)} 09:00` },
  24: { title: 'Два окна рядом' },
  25: { title: 'Карты памяти' },
  26: { title: 'Куски вывода' },
  27: { title: 'Вікно і картка' },
  28: { title: 'Cards and copies' },
  29: { title: 'Karte für den Tag' },
  30: { title: 'Приём оплаты' },
  31: { title: 'Отчёт при закрытии' },
  // The same beginning and the same extension as terminals.js, but not the file.
  32: { title: 'Вкладки', files: '`src/tabs/terminals.js`' },
  33: { title: 'Terminal: терминал', files: '`src/terminal.js`, `src/subterminals.js`', closed: `${day(29)} 09:00` },
  34: { title: 'UI магазина' },
  35: { title: 'UID покупателя' },
  36: { title: 'Достижения покупателя' },
  37: { title: `Очень ${'длинное '.repeat(20)}название` },
};

let project = '';
let folder = '';
beforeAll(() => {
  project = path.join(work, 'board');
  folder = path.join(project, '.kermach', 'roadmap');
  fs.mkdirSync(folder, { recursive: true });
  for (let num = 1; num <= 300; num++) {
    const coupon = COUPONS.includes(num);
    writeCard(
      folder,
      num,
      SPECIAL[num] ||
        (coupon
          ? { title: `Купон на заказ, вариант ${num}`, status: 'готово', closed: `${couponDay(num)} 18:00` }
          : { title: `Оплата заказа, шаг ${num}` }),
    );
  }
});

const snapshot = (dir: string): Record<string, string> =>
  Object.fromEntries(fs.readdirSync(dir).map((n) => [n, fs.readFileSync(path.join(dir, n), 'base64')]));

describe('kermach roadmap find on a board of 300 cards', { timeout: 120000 }, () => {
  it('finds a done card and prints its number, state, date and title', () => {
    expect(printed(project, 'корзина доставка')).toEqual([
      `t17  готово  ${day(20)}  Корзина пересчитывает доставку`,
      'показано 1 из 1',
    ]);
  });

  it('reads other forms of a word, and words given as separate arguments', () => {
    const lines = printed(project, 'КОРЗИНЕ', 'доставки');
    expect(lines).toEqual(answer(project, 'КОРЗИНЕ доставки').lines);
    expect(lines[0]).toMatch(/^t17 /);
  });

  it.each([
    ['t23', ['папка', 'папки', 'папку', 'папкой', 'папками', 'папок']],
    ['t24', ['окно', 'окну', 'окном', 'окон']],
    ['t25', ['карта', 'карте', 'картами']],
    ['t26', ['кусок', 'куска', 'кусков']],
    ['t27', ['вікна', 'вікон', 'картки', 'картці', 'карток']],
    ['t28', ['card', 'copy']],
    ['t29', ['Karten', 'Tage']],
  ])('finds a card by any form of a short word: %s', (id, forms) => {
    expect(forms.map((w) => [w, answer(project, w).ids])).toEqual(forms.map((w) => [w, [id]]));
  });

  it('takes a short word for the beginning of a longer one too', () => {
    expect(answer(project, 'карт').ids).toEqual(['t19', 't27', 't25']);
  });

  it('does not take a short word for another one with the same beginning', () => {
    // An ending is not cut down to a preposition, two letters and numbers are compared as a whole, five letters and not three.
    expect(answer(project, 'прием').ids).toEqual(['t30']);
    expect(answer(project, 'ui').ids).toEqual(['t34']);
    expect(answer(project, 'шаг 4').ids).toEqual(['t4']);
    expect(answer(project, 'доставка').ids).toEqual(['t17']);
  });

  it('finds a file by its whole name, not by the words of the name', () => {
    expect(answer(project, 'terminals.js').ids).toEqual(['t32']);
    expect(answer(project, 'Terminals.js вкладка').ids).toEqual(['t32']);
    expect(answer(project, 'src/tabs/terminals.js').ids).toEqual(['t32']);
    expect(answer(project, 'src\\tabs\\terminals.js').ids).toEqual(['t32']);
    expect(answer(project, 'terminals.ts').lines).toEqual([
      'по этим словам карт не нашлось (карт на доске 300)',
      'показано 0 из 0',
    ]);
  });

  it('does not look for prepositions when there are other words', () => {
    expect(answer(project, 'корзина и на доставку').lines.at(0)).toMatch(/^t17 /);
  });

  it('cuts a long title', () => {
    const [row] = answer(project, 'длинное').rows;
    expect(row).toMatch(/^t37 .*…$/);
    expect(row.split('  ').at(-1)).toHaveLength(90);
  });

  it('searches the title, the task, the result and the files', () => {
    expect(answer(project, 'мультивалюта').ids).toEqual(['t18']);
    expect(answer(project, 'водяной знак').ids).toEqual(['t19']);
    expect(answer(project, 'currency-rate.js').ids).toEqual(['t20']);
  });

  it('wants every word: one word from the title, another from the result', () => {
    expect(answer(project, 'картинки водяной').ids).toEqual(['t19']);
  });

  it('gives the date a card was made when it is not closed', () => {
    expect(answer(project, 'мультивалюта').rows).toEqual(['t18  в очереди  2026-09-01  Настройки магазина']);
  });

  it('shows no more than 10 cards, the latest first, and says how many there are', () => {
    const a = answer(project, 'купон');
    expect(a.rows).toHaveLength(10);
    expect(a.ids).toEqual(['t137', 't136', 't135', 't134', 't133', 't132', 't131', 't130', 't129', 't128']);
    expect(a.lines.at(-1)).toBe(`показано 10 из ${COUPONS.length}`);
  });

  it('puts a card with the words in its title above a later one with them in its text', () => {
    expect(answer(project, 'гирлянда').ids).toEqual(['t22', 't21']);
  });

  it('says so when no card has all the words, and shows those with the most', () => {
    const a = answer(project, 'корзина доставка жирафы');
    expect(a.lines).toEqual([
      'всех слов вместе нет ни в одной карте; показаны карты, где их 2 из 3',
      `t17  готово  ${day(20)}  Корзина пересчитывает доставку`,
      'показано 1 из 1',
    ]);
  });

  it('says that nothing was found', () => {
    expect(answer(project, 'жирафы').lines).toEqual([
      'по этим словам карт не нашлось (карт на доске 300)',
      'показано 0 из 0',
    ]);
  });

  it('says how many card files it could not read', () => {
    const broken = path.join(folder, 't301.md');
    fs.writeFileSync(broken, 'no header\n');
    try {
      expect(answer(project, 'корзина').lines).toContain('не прочитано файлов карт: 1 — в поиск они не вошли');
    } finally {
      fs.rmSync(broken);
    }
  });

  it('refuses a call without words', () => {
    for (const args of [[], ['  '], ['— !']]) {
      const r = find(project, ...args);
      expect([r.status, r.stdout]).toEqual([1, '']);
      expect(r.stderr).toContain('roadmap find: нужны слова');
    }
  });

  it('leaves the board files as they were', () => {
    const before = snapshot(folder);
    printed(project, 'корзина');
    expect(snapshot(folder)).toEqual(before);
  });

  it('is named in the help of the roadmap command', () => {
    for (const args of [['--help'], []]) {
      const r = spawnSync(process.execPath, [CLI, 'roadmap', ...(args.length ? ['find', ...args] : ['--help'])], {
        cwd: project,
        env: named(),
        encoding: 'utf8',
        windowsHide: true,
        timeout: 30000,
      });
      expect(r.status).toBe(0);
      expect(r.stdout).toContain('kermach roadmap find "слова"');
    }
  });
});

describe('kermach roadmap find on a board in another language', { timeout: 120000 }, () => {
  it.each([
    ['uk', 'samples.uk', 'готово', 'показано 1 з 1'],
    ['en', 'samples.en', 'done', 'shown 1 of 1'],
    ['de', 'samples.de', 'fertig', 'angezeigt 1 von 1'],
  ])('%s: the state and the last line are in the board language', (lang, samples, done, shown) => {
    const home = path.join(work, `board-${lang}`);
    const dir = path.join(home, '.kermach', 'roadmap');
    fs.cpSync(path.join(ROOT, 'plugins', 'roadmap', samples), dir, { recursive: true });
    writeCard(dir, 500, { title: 'Zebra crossing', status: done, closed: `${day(5)} 08:00` });
    expect(answer(home, 'zebra').lines).toEqual([`t500  ${done}  ${day(5)}  Zebra crossing`, shown]);
  });
});

/** A board of its own: the cards by number, each with a file no other card has, so that nothing but the title ties them. */
function likeBoard(name: string, cards: Record<number, CardText>): { home: string; dir: string } {
  const home = path.join(work, name);
  const dir = path.join(home, '.kermach', 'roadmap');
  fs.mkdirSync(dir, { recursive: true });
  for (const [num, c] of Object.entries(cards)) writeCard(dir, Number(num), { files: `\`src/own-${num}.js\``, ...c });
  return { home, dir };
}

const TITLE = 'Корзина пересчитывает доставку при смене города';
/** By likeness to TITLE: t1 and t2 the same, t5 closer than t3 and t4, t6 and t7 not alike. */
const ALIKE_CARDS: Record<number, CardText> = {
  1: { title: TITLE },
  2: { title: TITLE, status: 'готово', closed: `${day(3)} 10:00`, done: 'пересчёт идёт без перезагрузки.' },
  3: { title: 'Корзина пересчитывает доставку при смене адреса' },
  4: { title: 'Корзина пересчитывает доставку при смене страны' },
  5: { title: 'Корзина пересчитывает доставку при смене', status: 'пауза' },
  6: { title: 'Корзина пересчитывает доставку' },
  7: { title: 'Оплата заказа' },
};

/** The task an agent of the card gets. */
function task(home: string, id: string): string {
  const r = roadmap(home, 'prompt', id);
  expect([r.status, r.stderr]).toEqual([0, '']);
  return r.stdout;
}

/** The lines of `roadmap new` for a card with this title. */
function created(home: string, title: string): string[] {
  const r = roadmap(home, 'new', 't', title);
  expect([r.status, r.stderr]).toEqual([0, '']);
  return r.stdout.trimEnd().split('\n');
}

const HEAD = 'Похожие карты по названию';

describe('cards with a similar title', { timeout: 120000 }, () => {
  it('roadmap new names up to three, the most similar first, with the state and the result', () => {
    const { home } = likeBoard('like-new', ALIKE_CARDS);
    const out = created(home, TITLE);
    expect(out.filter((l) => l.startsWith('похоже на '))).toEqual([
      `похоже на t1 «${TITLE}» (в очереди)`,
      `похоже на t2 «${TITLE}» (готово) — итог: пересчёт идёт без перезагрузки.`,
      'похоже на t5 «Корзина пересчитывает доставку при смене» (пауза)',
    ]);
    expect(out.filter((l) => l.includes('не дубль ли'))).toEqual([
      'проверьте, не дубль ли: та же задача — допишите находку в ту карту, а файл t8.md удалите',
    ]);
  });

  it('roadmap new says nothing about similar cards when there are none', () => {
    const { home } = likeBoard('like-none', ALIKE_CARDS);
    expect(created(home, 'Жирафы в зоопарке').join('\n')).not.toMatch(/похож|дубль/);
  });

  it('the task of the agent has them, a closed one with its result, and not the card itself', () => {
    const { home } = likeBoard('like-task', ALIKE_CARDS);
    const lines = task(home, 't1').split('\n');
    const at = lines.findIndex((l) => l.startsWith(HEAD));
    expect(at).toBeGreaterThan(-1);
    expect(lines.slice(at + 1, at + 5)).toEqual([
      `- t2 «${TITLE}» (готово) — итог: пересчёт идёт без перезагрузки.`,
      '- t5 «Корзина пересчитывает доставку при смене» (пауза)',
      '- t3 «Корзина пересчитывает доставку при смене адреса» (в очереди)',
      '',
    ]);
  });

  it('the task grows by no more than 600 characters, however long the titles and results are', () => {
    const long = `${TITLE} ${'и очень длинное продолжение названия '.repeat(12)}`.trim();
    const done = 'сделано много разного, подробности в карте. '.repeat(40);
    const same: CardText = { title: long, status: 'на проверке', done };
    const { home, dir } = likeBoard('like-long', { 1: { title: long }, 1002: same, 1003: same, 1004: same });
    const withThem = task(home, 't1');
    for (const id of ['t1002', 't1003', 't1004']) expect(withThem).toContain(`- ${id} «`);
    expect(withThem).toContain('— итог: сделано много');
    for (const num of [1002, 1003, 1004]) writeCard(dir, num, { ...same, title: `Жираф ${num}`, files: '`src/z.js`' });
    const without = task(home, 't1');
    expect(without).not.toContain(HEAD);
    expect(withThem.length - without.length).toBeGreaterThan(0);
    expect(withThem.length - without.length).toBeLessThanOrEqual(600);
  });

  it('the first one is the card the window marks as similar', () => {
    const boardJs = require(path.join(ROOT, 'plugins', 'roadmap', 'board.js'));
    const findJs = require(path.join(ROOT, 'plugins', 'roadmap', 'find.js'));
    const { home } = likeBoard('like-window', ALIKE_CARDS);
    const b = boardJs.read(home);
    const first = b.cards.map((c: { id: string }) => [c.id, findJs.similar(b.cards, c.id)[0]?.id]);
    expect(first).toEqual(b.cards.map((c: { id: string }) => [c.id, boardJs.alike(b.cards, [c.id])[c.id]]));
    expect(first.filter(([, other]: string[]) => other).length).toBeGreaterThan(4);
  });

  it.each([
    ['uk', 'samples.uk', 'готово', 'Схожі картки за назвою', 'схоже на', 'підсумок'],
    ['en', 'samples.en', 'done', 'Cards with a similar title', 'looks like', 'result'],
    ['de', 'samples.de', 'fertig', 'Karten mit ähnlichem Titel', 'ähnelt', 'Ergebnis'],
  ])('%s: the words are in the board language', (lang, samples, state, head, like, result) => {
    const home = path.join(work, `like-${lang}`);
    const dir = path.join(home, '.kermach', 'roadmap');
    fs.cpSync(path.join(ROOT, 'plugins', 'roadmap', samples), dir, { recursive: true });
    writeCard(dir, 500, { title: 'Zebra crossing lights', status: state, done: 'lamps fixed', files: '`z.js`' });
    const out = created(home, 'Zebra crossing lights');
    const row = `«Zebra crossing lights» (${state}) — ${result}: lamps fixed`;
    expect(out).toContain(`${like} t500 ${row}`);
    const text = task(home, /t\d+/.exec(out[0])![0]);
    expect(text).toContain(head);
    expect(text).toContain(`- t500 ${row}`);
  });
});
