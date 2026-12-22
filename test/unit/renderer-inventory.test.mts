// The parity list of the projects window is closed by rows, not by words (docs/plan-migration-05.md §3: "a test named by its
// row id"). Every row S1–S26 and W1–W20 of docs/renderer-inventory.md must name a test file that is there and has a test or
// a group of tests with the number of the row in its name. What S5 does not close stands below by name, with its step.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';

const ROOT = path.join(import.meta.dirname, '..', '..');
const TEXT = fs.readFileSync(path.join(ROOT, 'docs', 'renderer-inventory.md'), 'utf8').replaceAll('\r\n', '\n');

const range = (letter: string, last: number) => Array.from({ length: last }, (_, i) => `${letter}${i + 1}`);

/** The rows of S5: the shared layer (§2) and the projects window (§5). */
const S5 = [...range('S', 26), ...range('W', 20)];
/** Moved out of S5 whole (16.12.2026): the projects window has no tabs and no terminal. Row -> the step that takes it. S26 was moved to S6 and is done there, S12 to S7 and is done there. */
const MOVED: Record<string, string> = {};
/**
 * A row of S5 whose cell still has a `none`: the words the cell says it with, and the step that takes it (or that none does).
 * A new `none` in a cell is red until it is named here.
 */
const LEFT: Record<string, { words: string; step: string }> = {
  W18: { words: 'The real question and the real stop: none', step: "main's side, unchanged (owners, 17.12.2026)" },
};
/**
 * The rows asked of S6 (the terminal island, plan §5 S6) that are not done yet: the row -> the requests of S6 that take it
 * (docs/renderer-inventory.md: X1–X12 are asked of S6 whole; S26, S6 and S14 are the parts moved from S5). The request that
 * builds a row takes it out of this list in its own pull request, and the row is then required to have a test with its
 * number in the name. A row that stands here and has such a test is red too: the list says what is not done.
 */
const S6_NOT_DONE: Record<string, string> = {};
/**
 * The rows asked of S7 (the project window, plan §5 S7) that are not done yet: the row -> the request of S7 that takes it
 * (docs/renderer-inventory.md: P1–P40, the keys K, the menus N and the storage keys L of §7 that belong to the project window;
 * S12, S4, S6 and S14 are the parts moved from S5). The request that builds a row takes it out of this list in its own pull
 * request, and the row is then required to have a test with its number in the name. A row that stands here and has such a
 * test is red too: the list says what is not done.
 */
const S7_NOT_DONE: Record<string, string> = {};
/** What the cell of a row says of a part that the new page has not got. */
const NOT_ON_THE_PAGE = 'not on the new page yet';
/**
 * The rows of S7 that have a test of their number, and parts that are not done: the row -> those parts, each in the words
 * of its cell before `NOT_ON_THE_PAGE`. The pull request that builds a part takes the words out of the cell and the part out
 * of this list. S7 is done when both lists are empty. The parts are those of docs/answers-05-s7-parts.md §2; its part 2, the
 * styles, is built: renderer-project-css.test.mts holds them, those of the browser (B1, a row of S8) too.
 */
const S7_PARTS_NOT_DONE: Record<string, readonly string[]> = {};
// Not a row of the list: the menus of the plugins have no row of their own. The "…" of the History search and the menu of a
// History row (plugins/history/window.js:693 and :768, both through `showGroups` at :682) go through `Dialogs.menu` of the
// page (request 17); renderer-page-surface.test.mts runs `showGroups` on it.
/**
 * The rows asked of S8 (the plugin host and the browser's window part, plan §5 S8) that are not done yet: the row -> the
 * requests of S8 that take it (§8.3, §9 and the browser's key and menus of §7). The request that builds a row takes it out
 * of this list in its own pull request, and the row is then required to have a test with its number: a unit test, or for
 * the rows of `LIVE` also a live check (`liveProved`). A row that stands here and has such a test is red too.
 */
const S8_NOT_DONE: Record<string, string> = {
  B3: 'request 4',
  B4: 'request 4',
  B5: 'request 4',
  B6: 'request 5',
  B7: 'request 5',
  B10: 'request 4',
  B13: 'request 4',
  K15: 'requests 3 and 5',
  // Done by request 6: the menu "..." of the tab panel with the permission and the shared login (browser-agent.cjs, B8).
  N14: 'request 4: views, custom sizes; request 5: bookmarks, folders, agent choice',
};
/** As `S7_PARTS_NOT_DONE`, for the rows of S8 that have a test of their number. */
const S8_PARTS_NOT_DONE: Record<string, readonly string[]> = {};
/** The keys K1–K16 (§7.1), the menus N1–N14 (§7.2) and the storage keys L1–L9 (§7.3) that are not asked of S7, and whose they are. */
const NOT_S7: Record<string, string> = {
  K7: 'the terminal (X rows of S6)',
  K8: 'the terminal (X rows of S6)',
  K9: 'the terminal (X rows of S6)',
  K10: 'the Projects window has its test; the page of a plugin is S14',
  K11: 'the Projects window (W rows)',
  K12: 'the Projects window (W rows)',
  K13: 'the Projects window (W rows)',
  K14: 'the Projects window (W rows)',
  K15: "the browser's window part (S8)",
  K16: 'the macos branch, not on main',
  N9: 'the terminal (X rows of S6)',
  N10: 'the Projects window (W rows)',
  N11: 'the Projects window (W rows)',
  N12: 'the Projects window (W rows)',
  N13: 'the Projects window (W rows)',
  N14: "the browser's window part (S8)",
  L1: 'has its test (the shared layer)',
  L2: 'has its test (the new project page, S5)',
  L8: "the Roadmap plugin's own window part",
  L9: 'the macos branch, not on main',
};
const KNL = [...range('K', 16), ...range('N', 14), ...range('L', 9)];
/** The rows of S7: the project window rows, the §7 rows that are its, and the parts moved from S5. */
const S7_ROWS = [...range('P', 40), 'S12', 'S4', 'S6', 'S14', ...KNL.filter((id) => !(id in NOT_S7))];
/**
 * The rows of S7 that have no `Case` with a Play yet (docs/answers-05-spikes.md §3, plan §5 S7). A row has one when
 * renderer/next/src/project/rows.cases.ts has a case named by its id and a test of its number plays it. The list only gets
 * shorter: a new row is not added here, and a row that has its Case is red while it stands here.
 */
const S7_NO_CASE = [
  'P1',
  'P2',
  'P3',
  'P4',
  'P5',
  'P7',
  'P8',
  'P11',
  'P13',
  'P14',
  'P15',
  'P16',
  'P17',
  'P19',
  'P20',
  'P21',
  'P22',
  'P23',
  'P24',
  'P25',
  'P26',
  'P27',
  'P28',
  'P29',
  'P30',
  'P31',
  'P32',
  'P33',
  'P34',
  'P35',
  'P36',
  'P37',
  'P38',
  'P40',
  'S12',
  'S4',
  'S6',
  'S14',
  'K1',
  'K2',
  'K3',
  'K4',
  'K5',
  'K6',
  'N1',
  'N2',
  'N3',
  'N4',
  'N5',
  'N6',
  'N8',
  'L3',
  'L4',
  'L5',
  'L6',
];
/** The rows of the other steps of the plan (§5): not asked of S5. Letter -> how many, and the step. */
const OTHER_STEPS: Record<string, [number, string]> = {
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

/** The rows asked of S8. */
const S8_ROWS = [...range('H', 3), ...range('B', 13), 'K15', 'N14'];
/**
 * The rows that a live check may prove too (a decision of the lead of S8, 22.12.2026; the owners have not seen it): what
 * they ask lives in a real `<webview>`, and a fake document would test the fake.
 */
const LIVE = new Set([...range('B', 13), 'K15', 'N14']);
const LEGS = 'test/smoke/legs.cjs';
/** The names of the checks of a live test; a line that begins with // or * is a comment, and its check( is none. */
const checksOf = (text: string) =>
  [...text.replaceAll(/^\s*(?:\/\/|\*).*$/gm, '').matchAll(/\bcheck\(\s*(['"`])((?:\\.|(?!\1)[^\\])*)\1/gs)].map(
    (m) => m[2],
  );
/** The scripts of test/smoke/ that CI runs: those of a command of legs.cjs, and those such a runner names. */
function ranByLegs(of: (file: string) => string): Set<string> {
  const runners = [...of(LEGS).matchAll(/\bnode (test\/smoke\/[\w.-]+\.cjs)\b/g)].map((m) => m[1]);
  const named = runners.flatMap((r) => [...of(r).matchAll(/'([\w.-]+\.cjs)'/g)].map((m) => `test/smoke/${m[1]}`));
  return new Set([...runners, ...named]);
}
/** Whether a live test that the cell names, and CI runs, has a check with the number of the row in its name. */
function liveProved(id: string, cell: string, of: (file: string) => string): boolean {
  const ran = ranByLegs(of);
  return filesOf(cell)
    .files.filter((f) => ran.has(f))
    .some((f) => checksOf(of(f)).some((t) => carries(t, id)));
}
/** What is wrong with the list of what S8 has not done; `table` gives the cells. */
function s8Wrong(of: (file: string) => string, notDone: Record<string, string>, table = rows): string[] {
  const out: string[] = [];
  for (const id of S8_ROWS) {
    const cell = table.get(id) ?? '';
    const has = proved(id, of, cell) || (LIVE.has(id) && liveProved(id, cell, of));
    const open = id in notDone;
    if (!open && !has) out.push(`${id}: a row without a test of its number, and not in the list of what is not done`);
    if (open && has) out.push(`${id}: has a test of its number, take it out of the list`);
  }
  for (const id of Object.keys(notDone)) if (!S8_ROWS.includes(id)) out.push(`${id}: not a row of S8`);
  return out;
}

/** The rows asked of S6. */
const S6_ROWS = [...range('X', 12), 'S26', 'S6', 'S14'];
/** The step a row of S5 is left to (`MOVED` or `LEFT`); '' when it is in neither. */
const stepOf = (id: string) => MOVED[id] ?? LEFT[id]?.step ?? '';
/** Whether a row has a test with its number in the name, in the unit files its cell names. */
const proved = (id: string, of: (file: string) => string, cell = rows.get(id) ?? '') =>
  filesOf(cell)
    .files.filter((f) => f.endsWith('.test.mts'))
    .some((f) => titlesOf(of(f)).some((t) => carries(t, id)));
/**
 * What is wrong with the list of what S6 has not done. A row of S6 is open when it stands in the list. An X row that is not
 * open needs a test of its number; an X row that is open must not have one. An S row is open exactly while `MOVED` or `LEFT`
 * leaves it to S6.
 */
function s6Wrong(of: (file: string) => string, notDone: Record<string, string>): string[] {
  const out: string[] = [];
  for (const id of S6_ROWS) {
    const open = id in notDone;
    if (id.startsWith('X')) {
      if (!open && !proved(id, of))
        out.push(`${id}: a row without a test of its number, and not in the list of what is not done`);
      if (open && proved(id, of)) out.push(`${id}: has a test of its number, take it out of the list`);
    } else if (open !== /\bS6\b/.test(stepOf(id))) {
      out.push(`${id}: the list and the step of its cell in MOVED or LEFT do not say the same`);
    }
  }
  for (const id of Object.keys(notDone)) if (!S6_ROWS.includes(id)) out.push(`${id}: not a row of S6`);
  return out;
}

/**
 * What is wrong with the list of what S7 has not done. A row of the project window (P, K, N, L) that is not open needs a test
 * of its number; one that is open must not have one. An S row is open exactly while `MOVED` or `LEFT` leaves it to S7.
 */
function s7Wrong(of: (file: string) => string, notDone: Record<string, string>): string[] {
  const out: string[] = [];
  for (const id of S7_ROWS) {
    const open = id in notDone;
    if (id.startsWith('S')) {
      if (open !== /\bS7\b/.test(stepOf(id)))
        out.push(`${id}: the list and the step of its cell in MOVED or LEFT do not say the same`);
    } else {
      if (!open && !proved(id, of))
        out.push(`${id}: a row without a test of its number, and not in the list of what is not done`);
      if (open && proved(id, of)) out.push(`${id}: has a test of its number, take it out of the list`);
    }
  }
  for (const id of Object.keys(notDone)) if (!S7_ROWS.includes(id)) out.push(`${id}: not a row of S7`);
  return out;
}

describe('the parity list of S5 (docs/renderer-inventory.md)', () => {
  it('has the rows it had, each once; a row of no named step is red', () => {
    expect(twice).toEqual([]);
    const known = [
      ...S5,
      ...range('P', 40),
      ...KNL,
      ...Object.entries(OTHER_STEPS).flatMap(([letter, [last]]) => range(letter, last)),
    ];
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

  it('S6: every row of the terminal island has a test of its number, or stands in the list of what is not done', () => {
    expect(s6Wrong(read, S6_NOT_DONE)).toEqual([]);
  });

  it('S6: the rule names a row with no test and not in the list, and a listed row that has a test', () => {
    // A row without a test passes only in the list: the text of the tests with the number made another stands for a lost one.
    const lost = (file: string) => read(file).replaceAll('X11', 'X0');
    expect(s6Wrong(lost, S6_NOT_DONE)).toEqual([expect.stringMatching(/^X11: a row without a test/)]);
    expect(s6Wrong(lost, { X11: 'request 14' })).toEqual([]);
    expect(s6Wrong(read, { ...S6_NOT_DONE, X4: 'request 12' })).toEqual([
      expect.stringMatching(/^X4: has a test of its number/),
    ]);
    expect(s6Wrong(read, { ...S6_NOT_DONE, X99: 'request 99' })).toEqual(['X99: not a row of S6']);
    expect(s6Wrong(read, { ...S6_NOT_DONE, S14: 'request 12' })).toEqual([expect.stringMatching(/^S14: /)]);
  });

  it('S7: a row has a `Case` named by its id and a Play of it, or stands in the list of rows without one', () => {
    const cases = read('renderer/next/src/project/rows.cases.ts');
    const plays = read('test/unit/renderer-project-rows.test.mts');
    const has = S7_ROWS.filter(
      (id) => new RegExp(`^  ${id}: \\{ props`, 'm').test(cases) && plays.includes(`ProjectRowCases.${id})`),
    );
    expect(S7_ROWS.filter((id) => !has.includes(id))).toEqual(S7_NO_CASE);
  });

  it('S7: every row of the project window has a test of its number, or stands in the list of what is not done', () => {
    expect(s7Wrong(read, S7_NOT_DONE)).toEqual([]);
  });

  it('S7: a row with parts that the new page has not got is named with each of them, and no other row is', () => {
    const said = S7_ROWS.filter((id) => rows.get(id)?.includes(NOT_ON_THE_PAGE));
    expect(said).toEqual(Object.keys(S7_PARTS_NOT_DONE));
    for (const [id, parts] of Object.entries(S7_PARTS_NOT_DONE)) {
      for (const part of parts) expect(rows.get(id), id).toContain(`${part}: ${NOT_ON_THE_PAGE}`);
      // Every part the cell names as missing stands in the list.
      expect(rows.get(id)!.split(NOT_ON_THE_PAGE).length - 1, id).toBe(parts.length);
    }
  });

  it('S7: no row sends the reader to a request for a part of it: the part has its test, or the words of the list above', () => {
    // "opening the panel is request 15 of S7" stood in P34 after request 15 was merged, and nothing asked whether it was done.
    const sends = /(?::|\bis|\buntil) requests? \d+/;
    expect(S7_ROWS.filter((id) => sends.test(rows.get(id) ?? ''))).toEqual([]);
  });

  it('S7: the rule names a row with no test and not in the list, a listed row that has a test, and a name that is no row', () => {
    // As for S6: the text of the tests with the number made another stands for a lost test.
    const lost = (file: string) => read(file).replaceAll('P40', 'P0');
    expect(s7Wrong(lost, S7_NOT_DONE)).toEqual([expect.stringMatching(/^P40: a row without a test/)]);
    expect(s7Wrong(lost, { P40: 'request 19' })).toEqual([]);
    expect(s7Wrong(read, { ...S7_NOT_DONE, P1: 'request 5' })).toEqual([
      expect.stringMatching(/^P1: has a test of its number/),
    ]);
    expect(s7Wrong(read, { ...S7_NOT_DONE, P99: 'request 99' })).toEqual(['P99: not a row of S7']);
    expect(s7Wrong(read, { ...S7_NOT_DONE, K7: 'request 10' })).toEqual(['K7: not a row of S7']);
  });

  it('S7: every key, menu and key of storage is a row of S7 or is named with whose it is', () => {
    expect(KNL.filter((id) => !rows.has(id))).toEqual([]);
    expect(Object.keys(NOT_S7).filter((id) => !KNL.includes(id) || id in S7_NOT_DONE)).toEqual([]);
    for (const [id, why] of Object.entries(NOT_S7)) expect(why, id).not.toBe('');
  });

  it('S8: every row of the plugin host and of the browser has a test of its number, or stands in the list', () => {
    expect(s8Wrong(read, S8_NOT_DONE)).toEqual([]);
  });

  it('S8: a row with parts that the new page has not got is named with each of them, and no other row is', () => {
    const said = S8_ROWS.filter((id) => rows.get(id)?.includes(NOT_ON_THE_PAGE));
    expect(said).toEqual(Object.keys(S8_PARTS_NOT_DONE));
    for (const [id, parts] of Object.entries(S8_PARTS_NOT_DONE)) {
      for (const part of parts) expect(rows.get(id), id).toContain(`${part}: ${NOT_ON_THE_PAGE}`);
      expect(rows.get(id)!.split(NOT_ON_THE_PAGE).length - 1, id).toBe(parts.length);
    }
  });

  it('S8: the rule names a row taken out of the list without a test, and a name that is no row', () => {
    const without = (id: string) => Object.fromEntries(Object.entries(S8_NOT_DONE).filter(([k]) => k !== id));
    expect(s8Wrong(read, without('B3'))).toEqual([expect.stringMatching(/^B3: a row without a test/)]);
    expect(s8Wrong(read, { ...S8_NOT_DONE, B99: 'request 99' })).toEqual(['B99: not a row of S8']);
  });

  it('S8: a live check proves a row of the browser only by the name of a check, in a script that CI runs', () => {
    const live = 'test/smoke/live-next.cjs';
    const list = S8_NOT_DONE;
    const table = new Map(rows).set('B1', '`live-next.cjs`');
    const added = (line: string) => (file: string) => (file === live ? `${read(file)}\n${line}\n` : read(file));
    const named = added("check('B1: the address bar', true);");
    const red = [expect.stringMatching(/^B1: a row without a test/)];
    expect(s8Wrong(named, list, table)).toEqual([]);
    expect(s8Wrong(added('// B1: the address bar'), list, table)).toEqual(red);
    // A check that is commented out proves nothing.
    expect(s8Wrong(added("// check('B1: the address bar', true);"), list, table)).toEqual(red);
    expect(s8Wrong(added(" * check('B1: the address bar', true);"), list, table)).toEqual(red);
    // The same check, and no leg starts the runner of its file.
    const unrun = (file: string) =>
      file === LEGS ? named(file).replaceAll('run-pages.cjs', 'run-theme.cjs') : named(file);
    // The rows that a live check alone proves go red with it: B1, B2 and B11 of browser-next.cjs, B8 and B9 of browser-agent.cjs.
    expect(s8Wrong(unrun, list, table)).toEqual(
      ['B1', 'B2', 'B8', 'B9', 'B11'].map((id) => expect.stringMatching(new RegExp(`^${id}: a row without a test`))),
    );
  });

  it('S8: a live check does not prove a row of the project window or of the plugin host', () => {
    const smoke = 'test/smoke/project-next.cjs';
    const only = (id: string) => (file: string) => {
      if (file === smoke) return `${read(file)}\ncheck('${id}: seen on the screen', true);\n`;
      return file.endsWith('.test.mts') ? read(file).replaceAll(id, `${id[0]}0`) : read(file);
    };
    expect(rows.get('P34')).toContain('`project-next.cjs`');
    expect(s7Wrong(only('P34'), S7_NOT_DONE)).toEqual([expect.stringMatching(/^P34: a row without a test/)]);
    const list = Object.fromEntries(Object.entries(S8_NOT_DONE).filter(([k]) => k !== 'H1'));
    const table = new Map(rows).set('H1', '`project-next.cjs`');
    expect(s8Wrong(only('H1'), list, table)).toEqual([expect.stringMatching(/^H1: a row without a test/)]);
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
