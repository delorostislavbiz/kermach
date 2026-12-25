// `kermach roadmap find "words"`: a search by words over the title, the task, the result and the files of the cards of
// the board, the done ones too. No more than 10 lines and "shown N of M" at the end; reading changes no file.
// The command runs from dist/bin/kermach.cjs: the build is made before the tests (`pnpm run build`).
import { spawnSync, type SpawnSyncReturns } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';

const require = createRequire(import.meta.url);
const guard = require('../guard.cjs');
const ROOT = path.join(import.meta.dirname, '..', '..');
const CLI = path.join(ROOT, 'dist', 'bin', 'kermach.cjs');

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-find-'));
afterAll(() => fs.rmSync(work, { recursive: true, force: true }));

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
const find = (project: string, ...args: string[]): SpawnSyncReturns<string> =>
  spawnSync(process.execPath, [CLI, 'roadmap', 'find', ...args], {
    cwd: project,
    env: named(),
    encoding: 'utf8',
    windowsHide: true,
    timeout: 30000,
  });

/** The answer of a successful search: its lines, the card lines and their numbers. */
function answer(project: string, ...args: string[]): { lines: string[]; rows: string[]; ids: string[] } {
  const r = find(project, ...args);
  expect([r.status, r.stderr]).toEqual([0, '']);
  const lines = r.stdout.trimEnd().split('\n');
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
    const a = answer(project, 'корзина доставка');
    expect(a.lines).toEqual([`t17  готово  ${day(20)}  Корзина пересчитывает доставку`, 'показано 1 из 1']);
  });

  it('reads other forms of a word, and words given as separate arguments', () => {
    expect(answer(project, 'КОРЗИНЕ', 'доставки').ids).toEqual(['t17']);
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
      'по этим словам карточек не нашлось (карточек на доске 300)',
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
      'всех слов вместе нет ни в одной карточке; показаны карточки, где их 2 из 3',
      `t17  готово  ${day(20)}  Корзина пересчитывает доставку`,
      'показано 1 из 1',
    ]);
  });

  it('says that nothing was found', () => {
    expect(answer(project, 'жирафы').lines).toEqual([
      'по этим словам карточек не нашлось (карточек на доске 300)',
      'показано 0 из 0',
    ]);
  });

  it('says how many card files it could not read', () => {
    const broken = path.join(folder, 't301.md');
    fs.writeFileSync(broken, 'no header\n');
    try {
      expect(answer(project, 'корзина').lines).toContain('не прочитано файлов карточек: 1 — в поиск они не вошли');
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
    answer(project, 'корзина');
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
