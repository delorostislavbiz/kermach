// Unit tests of the pure core (plan 7.1) that replace the daemon part of the source-reading check t2152-field-mark/unit.js:
// the empty Claude input field is recognized by "❯" and by ">" on recorded screens of real Claude and on built cases.
// The same table runs on two providers:
//   legacy — the Session methods inputBox() and boxWhy() cut out of daemon/daemon.js as text, the reference;
//   next   — daemon/next/core/input-box.ts.
// Not here: searchOpen/pickOpen (main/terminals.js) and claudeFieldOf (plugins/roadmap) of the same check — not daemon code;
// the ported check keeps covering them.
import { describe, expect, it } from 'vite-plus/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { boxWhy, bufferRows, inputBox } from '../../../daemon/next/core/input-box.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const FIX = path.join(ROOT, 'test', 'golden', 'ported', 't2152-field-mark');

interface Provider {
  inputBox: (rows: string[]) => boolean;
  boxWhy: (rows: string[]) => string;
}
const legacy = (): Provider => {
  const d = fs.readFileSync(path.join(ROOT, 'daemon', 'daemon.js'), 'utf8');
  const method = (n: string): Function => {
    const m = new RegExp(`\\n  ${n}\\(\\) \\{\\n([\\s\\S]*?)\\n  \\}\\n`).exec(d);
    if (!m) throw new Error(`no method ${n} in daemon/daemon.js`);
    return new Function(m[1] ?? '');
  };
  const self = (rows: string[]): unknown => ({
    term: {
      buffer: { active: { length: rows.length, getLine: (k: number) => ({ translateToString: () => rows[k] }) } },
    },
  });
  const box = method('inputBox');
  const why = method('boxWhy');
  return { inputBox: (rows) => box.call(self(rows)), boxWhy: (rows) => why.call(self(rows)) };
};
const providers: Array<[string, Provider]> = [
  ['legacy', legacy()],
  ['next', { inputBox, boxWhy }],
];

type Want = { box: boolean; why?: string };
const cases: Array<[string, string[], Want]> = [];
const add = (name: string, txt: string, w: Want): void => {
  cases.push([name, txt.split('\n'), w]);
};

// Recorded screens of Claude 2.1.332: screens — "❯" (with TERM), screens-gt — ">" (without TERM).
const W: Record<string, Want> = {
  '1-empty': { box: true },
  '2-typed': { box: true },
  '2b-cleared': { box: true },
  '3-search': { box: false, why: 'search' },
  '3b-search-none': { box: false, why: 'search' },
  '3c-closed': { box: true },
  '4-model': { box: false, why: 'menu' },
  '5-rewind': { box: false, why: 'menu' },
  '6-adddir': { box: false, why: 'menu' },
  '7-history': { box: false, why: 'history' },
  '8-empty-again': { box: true },
};
for (const dir of ['screens', 'screens-gt'])
  for (const [n, w] of Object.entries(W))
    add(`${dir}/${n}`, fs.readFileSync(path.join(FIX, dir, `${n}.txt`), 'utf8'), w);

// The previous Claude version, mark "❯": copies of the recordings of t2048, t2030 and t2039.
const scr = (f: string): string => {
  const x = fs.readFileSync(path.join(FIX, 'screens-old', f), 'utf8');
  const k = x.indexOf('--- буфер терминала');
  return k < 0 ? x : x.slice(x.indexOf('\n', k) + 1);
};
const O: Record<string, Want> = {
  '1-empty-after': { box: true },
  '2-history-start': { box: false, why: 'history' },
  '3-search-start': { box: false, why: 'search' },
  '3b-search-match-start': { box: false, why: 'search' },
  '4-search-closed-start': { box: false, why: 'search' },
  '5-model-start': { box: false, why: 'menu' },
  '6-rewind-start': { box: false, why: 'menu' },
  '3a-typed-start': { box: true },
  '4d-adddir-start': { box: false, why: 'menu' },
};
for (const [n, w] of Object.entries(O)) add(`screens-old/${n}`, scr(`${n}.txt`), w);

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
    'цитата в ответе, поля нет': [['● Ответ:', '  > цитата', '  ещё текст'], { box: false, why: 'none' }],
    'цитата между чертами в ответе, поля нет': [
      ['● Ответ:', `  ${L}`, `  ${g} цитата`, `  ${L}`, '  текст'],
      { box: false },
    ],
    'цитата между чертами, ниже «History»': [
      ['● Ответ:', `  ${L}`, `  ${g} цитата`, `  ${L}`, '', H, `${g} /model`, L, '  hint'],
      { box: false },
    ],
    'цитата между чертами, ниже поиск': [
      ['● Ответ:', `  ${L}`, `  ${g} цитата`, `  ${L}`, L, `${g} `, L, '  search prompts: '],
      { box: false },
    ],
    'цитата в ответе, ниже пустое поле': [['● Ответ:', '  > цитата', L, `${g} `, L, '  hint'], { box: true }],
    'меню с номерами': [
      ['Do you want to proceed?', ` ${g} 1. Yes`, '   2. No', ' Esc to cancel'],
      { box: false, why: 'menu' },
    ],
    'меню с номерами между чертами': [[L, `${g} 1. Yes`, L, '  hint'], { box: false }],
    'строка shell': [['PS D:\\x> dir', `${g} `, `${g} npm run build`], { box: false, why: 'none' }],
    'вывод diff': [['> строка из diff', '---', '> ещё', '$ '], { box: false, why: 'none' }],
    'shell: «search prompts» в выводе': [['> npm test', 'search prompts: 5'], { box: false }],
  };
  for (const [n, [rows, w]] of Object.entries(S)) add(`«${g}» ${n}`, rows.join('\n'), w);
}

it('the fixtures are all there: 22 recorded + 9 old + 1 poll + 20 built', () => {
  expect(cases.length).toBe(52);
  // The mark of the field on the two sets of recordings.
  expect(/^[❯>]/m.exec(fs.readFileSync(path.join(FIX, 'screens', '1-empty.txt'), 'utf8'))?.[0]).toBe('❯');
  expect(/^[❯>]/m.exec(fs.readFileSync(path.join(FIX, 'screens-gt', '1-empty.txt'), 'utf8'))?.[0]).toBe('>');
});

for (const [name, p] of providers) {
  describe(`${name}: the empty input field of Claude (t2152, t2029, t2031, t2046)`, () => {
    it.each(cases)('%s', (_n, rows, want) => {
      expect(p.inputBox(rows)).toBe(want.box);
      if (want.why !== undefined) expect(p.boxWhy(rows)).toBe(want.why);
    });
  });
}

it('bufferRows gives the rows the functions take', () => {
  const rows = ['a', '', 'b'];
  const b = { length: rows.length, getLine: (i: number) => ({ translateToString: () => rows[i] ?? '' }) };
  expect(bufferRows(b)).toEqual(rows);
});
