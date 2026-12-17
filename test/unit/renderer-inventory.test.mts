// The parity list of the projects window is closed by rows, not by words (docs/plan-migration-05.md §3: "a test named by its
// row id"). Every row S1–S26 and W1–W20 of docs/renderer-inventory.md must name a test file that is there and has a test or
// a group of tests with the number of the row in its name. What S5 does not close stands below by name, with its step.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = path.join(import.meta.dirname, '..', '..');
const TEXT = fs.readFileSync(path.join(ROOT, 'docs', 'renderer-inventory.md'), 'utf8').replaceAll('\r\n', '\n');

const range = (letter: string, last: number) => Array.from({ length: last }, (_, i) => `${letter}${i + 1}`);

/** The rows of S5: the shared layer (§2) and the projects window (§5). */
const S5 = [...range('S', 26), ...range('W', 20)];
/** Moved out of S5 whole (16.12.2026): the projects window has no tabs and no terminal. Row -> the step that takes it. */
const MOVED: Record<string, string> = { S12: 'S7', S26: 'S6' };
/**
 * A row of S5 whose cell still has a `none`: the words the cell says it with, and the step that takes it (or that none does).
 * A new `none` in a cell is red until it is named here.
 */
const LEFT: Record<string, { words: string; step: string }> = {
  S4: { words: '`tilePNG`: none', step: 'S7' },
  S6: { words: 'the rest: none', step: 'S6 and S7' },
  S14: { words: 'the terminal font: none', step: 'S6 and S7' },
  W18: { words: 'The real question and the real stop: none', step: "main's side, unchanged (owners, 17.12.2026)" },
};
/** The rows of the other steps of the plan (§5): not asked of S5. Letter -> how many, and the step. */
const OTHER_STEPS: Record<string, [number, string]> = {
  P: [40, 'S7, the project window'],
  X: [12, 'S6, the terminal'],
  H: [3, 'S8, the plugin host'],
  B: [13, "S8, the browser's window part"],
  M: [13, 'the Mac line, not on main'],
};

/** The cells of a row of a table; a `|` inside backticks is text. */
const cells = (line: string) =>
  line
    .replace(/`[^`]*`/g, (code) => code.replaceAll('|', '\u0000'))
    .split('|')
    .slice(1, -1)
    .map((c) => c.replaceAll('\u0000', '|').trim());

/** Row id -> its cell Test, of every table of behaviours (the tables whose first column is ID). */
const rows = new Map<string, string>();
const twice: string[] = [];
let behaviours = false;
for (const line of TEXT.split('\n')) {
  if (!line.startsWith('|')) behaviours = false;
  else if (line.startsWith('| ID |')) behaviours = true;
  const id = behaviours ? /^\| ([A-Z]\d+) \|/.exec(line)?.[1] : undefined;
  if (!id) continue;
  if (rows.has(id)) twice.push(id);
  rows.set(id, cells(line).at(-1) ?? '');
}

/** T1–T14 of §0 -> the files of the test. */
const shortNames = new Map<string, string>();
for (const line of TEXT.split('\n')) {
  const id = /^\| (T\d+) \|/.exec(line)?.[1];
  if (id) shortNames.set(id, cells(line)[1]);
}

const FOLDERS = [
  'test/unit',
  'test/main-domain',
  'test/smoke',
  'test/transcripts/next',
  'test/golden',
  'test/golden/ported',
];
const FILE = /^(?:test\/[\w./*-]+|[\w./-]+\.(?:test\.mts|cjs|mts))$/;
const isFile = (p: string) => fs.existsSync(path.join(ROOT, p)) && fs.statSync(path.join(ROOT, p)).isFile();
/** A name in backticks of a cell as a path of the repository; null when it is no file of a test, '' when it is not there. */
function fileOf(name: string): string | null {
  if (!FILE.test(name) || name.includes('*')) return null;
  if (name.startsWith('test/')) return fs.existsSync(path.join(ROOT, name)) ? name : '';
  return FOLDERS.map((f) => `${f}/${name}`).find(isFile) ?? '';
}
const namesIn = (cell: string) => [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
/** The files a cell names, through T1–T14 too, and the names that lead nowhere. */
function filesOf(cell: string): { files: string[]; lost: string[] } {
  const files: string[] = [];
  const lost: string[] = [];
  const texts = [cell];
  for (const [short] of cell.matchAll(/\bT\d+\b/g)) {
    const named = shortNames.get(short);
    if (named) texts.push(named);
    else lost.push(short);
  }
  for (const name of texts.flatMap(namesIn)) {
    const file = fileOf(name);
    if (file) files.push(file);
    else if (file === '') lost.push(name);
  }
  return { files: [...new Set(files)], lost };
}

/** The names of the tests and of their groups in a file. */
const titlesOf = (text: string) =>
  [...text.matchAll(/\b(?:describe|it|test)(?:\.\w+)?\(\s*(['"`])((?:\\.|(?!\1)[^\\])*)\1/gs)].map((m) => m[2]);
/** Whether a name carries the number of a row: "S1" is not in "S15", and "m05 S5" is the step, not the row. */
const carries = (title: string, id: string) =>
  new RegExp(`(?<![\\w-])${id}(?!\\w)`).test(title.replaceAll(/\b(?:m05|Migration 05) S\d+/g, ''));

/** The rows of S5 that have no test of their own number in the files their cell names. */
function unproved(of: (file: string) => string): string[] {
  const out: string[] = [];
  for (const id of S5) {
    if (id in MOVED) continue;
    const { files } = filesOf(rows.get(id) ?? '');
    const unit = files.filter((f) => f.endsWith('.test.mts'));
    if (!unit.some((f) => titlesOf(of(f)).some((t) => carries(t, id)))) out.push(id);
  }
  return out;
}
const read = (file: string) => fs.readFileSync(path.join(ROOT, file), 'utf8');

describe('the parity list of S5 (docs/renderer-inventory.md)', () => {
  it('has the rows it had, each once; a row of no named step is red', () => {
    expect(twice).toEqual([]);
    const known = [...S5, ...Object.entries(OTHER_STEPS).flatMap(([letter, [last]]) => range(letter, last))];
    expect([...rows.keys()].toSorted()).toEqual(known.toSorted());
  });

  it('every test named in a row of S or W is there', () => {
    const lost = S5.flatMap((id) => filesOf(rows.get(id) ?? '').lost.map((name) => `${id}: ${name}`));
    expect(lost).toEqual([]);
  });

  it('every row of S5 has a test with its number in the name, but for the moved ones', () => {
    expect(unproved(read)).toEqual([]);
  });

  it('a row moved out of S5 says so in its cell, with its step', () => {
    for (const [id, step] of Object.entries(MOVED))
      expect(rows.get(id), id).toMatch(new RegExp(`^none; moved .*${step}`));
  });

  it('what is left without a test inside a row of S5 is named here, word for word', () => {
    const withNone = S5.filter((id) => !(id in MOVED) && /\bnone\b/.test(rows.get(id) ?? ''));
    expect(withNone).toEqual(Object.keys(LEFT));
    for (const [id, { words, step }] of Object.entries(LEFT)) {
      const cell = rows.get(id) ?? '';
      expect(cell, id).toContain(words);
      expect(cell.slice(cell.indexOf(words) + words.length), id).toContain(step);
    }
  });

  it('the rule finds what it looks for: a lost number, a lost file, a number inside another one', () => {
    expect(unproved(() => '')).toEqual(S5.filter((id) => !(id in MOVED)));
    expect(filesOf('`renderer-no-such.test.mts`, T99').lost.toSorted()).toEqual(['T99', 'renderer-no-such.test.mts']);
    expect(carries('W1: the three buttons', 'W1')).toBe(true);
    expect(carries('W15: the bar', 'W1')).toBe(false);
    expect(carries('the header (W16–W18)', 'W17')).toBe(false);
    expect(carries('the commands (m05 S5)', 'S5')).toBe(false);
    expect(titlesOf("it('a \\'b\\' S1', () => {}); describe(`W2`, f)")).toEqual(["a \\'b\\' S1", 'W2']);
  });
});
