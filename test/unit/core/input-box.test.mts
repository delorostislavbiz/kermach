// The Claude input field is recognized by "❯" and by ">" on recorded screens of real Claude and on built cases, by each
// part of the program that types into a tab: the daemon (inputBox, boxWhy), the window that gives an agent its task
// (searchOpen, pickOpen of main/terminals/agent-task.ts, the build) and the roadmap plugin (claudeFieldOf).
// A mistake here sends the text into a search or a menu. The expected values of the daemon are the answers of the legacy one.
import '../test-names.ts';
import { describe, expect, it } from 'vite-plus/test';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { boxWhy, inputBox } from '../../../daemon/next/core/input-box.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const FIX = path.join(ROOT, 'test', 'fixtures', 'claude-screens');
const require = createRequire(import.meta.url);
const { searchOpen, pickOpen } =
  require('../../../dist/main/terminals/agent-task.js') as typeof import('../../../main/terminals/agent-task.ts');
const { claudeFieldOf } = require('../../../plugins/roadmap/main.js') as {
  claudeFieldOf: (ansi: string) => { text: string } | null;
};

/** `search` is false when not named; `field` is the typed text without spaces, null — no field to type into. */
type Want = { box: boolean; why?: string; search?: boolean; pick?: boolean; field?: string | null };
const cases: Array<[string, string[], Want, string]> = [];
/** `ansi` is the same screen with its colours, where it was recorded. */
const add = (name: string, txt: string, w: Want, ansi = txt): void => {
  cases.push([name, txt.split('\n'), w, ansi]);
};

// Recorded screens of Claude 2.1.332: screens — "❯" (with TERM), screens-gt — ">" (without TERM).
const W: Record<string, Want> = {
  '1-empty': { box: true, field: '' },
  '2-typed': { box: true, field: 'приветпроба' },
  '2b-cleared': { box: true, field: '' },
  '3-search': { box: false, why: 'search', search: true, field: null },
  '3b-search-none': { box: false, why: 'search', search: true, field: null },
  '3c-closed': { box: true, field: '' },
  '4-model': { box: false, why: 'menu', pick: true, field: null },
  '5-rewind': { box: false, why: 'menu', field: null },
  '6-adddir': { box: false, why: 'menu', field: null },
  '7-history': { box: false, why: 'history', field: null },
  // In the coloured copy the row of the field runs into the line under it: the field is not found, and nothing is typed.
  '8-empty-again': { box: true, field: null },
};
for (const dir of ['screens', 'screens-gt'])
  for (const [n, w] of Object.entries(W))
    add(
      `${dir}/${n}`,
      fs.readFileSync(path.join(FIX, dir, `${n}.txt`), 'utf8'),
      w,
      fs.readFileSync(path.join(FIX, dir, `${n}.ansi.txt`), 'utf8'),
    );

// The previous Claude version, mark "❯": copies of the recordings of t2048, t2030 and t2039.
const scr = (f: string): string => {
  const x = fs.readFileSync(path.join(FIX, 'screens-old', f), 'utf8');
  const k = x.indexOf('--- буфер терминала');
  return k < 0 ? x : x.slice(x.indexOf('\n', k) + 1);
};
const O: Record<string, Want> = {
  '1-empty-after': { box: true, field: '' },
  '2-history-start': { box: false, why: 'history', field: null },
  '3-search-start': { box: false, why: 'search', search: true, field: null },
  '3b-search-match-start': { box: false, why: 'search', search: true, field: null },
  '4-search-closed-start': { box: false, why: 'search', search: true, field: null },
  '5-model-start': { box: false, why: 'menu', pick: true, field: null },
  '6-rewind-start': { box: false, why: 'menu', pick: true, field: null },
  '3a-typed-start': { box: true },
  '4d-adddir-start': { box: false, why: 'menu', field: null },
};
for (const [n, w] of Object.entries(O)) {
  const coloured = fs.existsSync(path.join(FIX, 'screens-old', `${n}.ansi.txt`));
  add(`screens-old/${n}`, scr(`${n}.txt`), w, scr(`${n}${coloured ? '.ansi' : ''}.txt`));
}

// A real screen of the probe t1491-poll, 2.1.332, mark ">": the field, and the user's own "> …" messages above it.
add(
  'rules-t2150',
  fs
    .readFileSync(path.join(FIX, 'rules-t2150.txt'), 'utf8')
    .split('\n')
    .filter((x) => x.startsWith('| '))
    .map((x) => x.slice(2).trimEnd())
    .join('\n'),
  { box: true },
);

// Built cases.
const L = '─'.repeat(40);
const H = `─── History 1/1 ${'─'.repeat(30)}`;
for (const g of ['❯', '>']) {
  const S: Record<string, [string[], Want]> = {
    'цитата в ответе, поля нет': [['● Ответ:', '  > цитата', '  ещё текст'], { box: false, why: 'none', field: null }],
    'цитата между чертами в ответе, поля нет': [
      ['● Ответ:', `  ${L}`, `  ${g} цитата`, `  ${L}`, '  текст'],
      { box: false, field: null },
    ],
    'цитата между чертами, ниже «History»': [
      ['● Ответ:', `  ${L}`, `  ${g} цитата`, `  ${L}`, '', H, `${g} /model`, L, '  hint'],
      { box: false, field: null },
    ],
    'цитата между чертами, ниже поиск': [
      ['● Ответ:', `  ${L}`, `  ${g} цитата`, `  ${L}`, L, `${g} `, L, '  search prompts: '],
      { box: false, search: true, field: null },
    ],
    'цитата в ответе, ниже пустое поле': [
      ['● Ответ:', '  > цитата', L, `${g} `, L, '  hint'],
      { box: true, field: '' },
    ],
    'меню с номерами': [
      ['Do you want to proceed?', ` ${g} 1. Yes`, '   2. No', ' Esc to cancel'],
      { box: false, why: 'menu', field: null },
    ],
    'меню с номерами между чертами': [[L, `${g} 1. Yes`, L, '  hint'], { box: false, field: null }],
    'строка shell': [['PS D:\\x> dir', `${g} `, `${g} npm run build`], { box: false, why: 'none', field: null }],
    'вывод diff': [['> строка из diff', '---', '> ещё', '$ '], { box: false, why: 'none', field: null }],
    'shell: «search prompts» в выводе': [['> npm test', 'search prompts: 5'], { box: false, field: null }],
  };
  for (const [n, [rows, w]] of Object.entries(S)) add(`«${g}» ${n}`, rows.join('\n'), w);
}

it('the fixtures are all there: 22 recorded + 9 old + 1 poll + 20 built', () => {
  expect(cases.length).toBe(52);
  // The mark of the field on the two sets of recordings.
  expect(/^[❯>]/m.exec(fs.readFileSync(path.join(FIX, 'screens', '1-empty.txt'), 'utf8'))?.[0]).toBe('❯');
  expect(/^[❯>]/m.exec(fs.readFileSync(path.join(FIX, 'screens-gt', '1-empty.txt'), 'utf8'))?.[0]).toBe('>');
});

describe('the empty input field of Claude (t2152, t2029, t2031, t2046)', () => {
  it.each(cases)('%s', (_n, rows, want) => {
    expect(inputBox(rows)).toBe(want.box);
    if (want.why !== undefined) expect(boxWhy(rows)).toBe(want.why);
  });
});

describe('text is typed into the field of Claude, not into its search or a menu', () => {
  it.each(cases)('%s', (_n, rows, want, ansi) => {
    const screen = rows.join('\n');
    expect(searchOpen(screen)).toBe(!!want.search);
    if (want.pick !== undefined) expect(pickOpen(screen)).toBe(want.pick);
    const field = claudeFieldOf(ansi);
    if (want.field !== undefined) expect(field && field.text).toBe(want.field);
    else expect(field?.text).toBeTruthy();
  });
});
