// Finding links in the rows of the terminal screen, for the new project page (docs/renderer-inventory.md X8, and the number of an image of X11;
// m05 S6, request 6). The old functions are cut out of renderer/terminal.js as text (`findLinks`, `findImages`, `rowsOf`, the link patterns, the OSC 8
// reading of a cell, the cache of "does this path exist") and run on the same screens of @xterm/headless as the new ones; the answers are equal.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { docExists, findImages, linkFinder, oscAt, pathExists } from '../../renderer/next/src/terminal/links.ts';
import { recordedCases } from './legacy-record.mts';

const require = createRequire(import.meta.url);
const { Terminal } = require('@xterm/headless');
const { Unicode11Addon } = require('@xterm/addon-unicode11');
const ROOT = path.join(import.meta.dirname, '..', '..');
const SRC = fs.readFileSync(path.join(ROOT, 'renderer', 'terminal.js'), 'utf8').replaceAll('\r\n', '\n');

/** The text of renderer/terminal.js from the start of `from` to the end of the function `last` (its closing brace on a line of its own). */
function cut(from: string, last: string): string {
  const a = SRC.indexOf(from);
  const b = SRC.indexOf(`function ${last}(`);
  const end = SRC.indexOf('\n}\n', b) + 3;
  if (a < 0 || b < a || end < b) throw new Error(`${from} ... ${last} is not where it was in renderer/terminal.js`);
  return SRC.slice(a, end);
}

type Old = {
  findLinks: (term: any, y: number, bareOk?: boolean, dirOk?: boolean) => any[];
  findImages: (term: any, y: number) => any[];
};
/** The old patterns and finders, on a system given by `navigator.platform`. */
const oldFinders = (platform: string): Old =>
  new Function(
    'navigator',
    `${SRC.slice(SRC.indexOf('const LINK_RE'), SRC.indexOf('// A mouse report'))}\n` +
      `${cut('function findLinks(', 'rowsOf')}\nreturn { findLinks, findImages };`,
  )({ platform });

/** The old cache of existing paths and documents, with the `window` it reads. */
const oldExists = (
  win: any,
): { pathExists: (t: string) => Promise<boolean>; docExists: (t: string) => Promise<boolean> } =>
  new Function('window', `${cut('const docSeen', 'pathExists')}\nreturn { pathExists, docExists };`)(win);

/** The old reading of an OSC 8 address of a cell: the arrow `oscAt` of the terminal's own closure. */
const oldOscAt = (term: any): ((c: { x: number; y: number }) => string) => {
  const a = SRC.indexOf('const oscAt = (');
  const b = SRC.indexOf('const imageAt = (', a);
  if (a < 0 || b < a) throw new Error('oscAt is not where it was in renderer/terminal.js');
  return new Function('term', `${SRC.slice(a, b)}\nreturn oscAt;`)(term);
};

const screen = async (cols: number, rows: number, text: string) => {
  const t = new Terminal({ cols, rows, allowProposedApi: true, scrollback: 100 });
  t.loadAddon(new Unicode11Addon());
  t.unicode.activeVersion = '11';
  await new Promise<void>((f) => t.write(text, f));
  return t;
};

// What terminal.js found. The lines with `legacy` go with the legacy pages (S10), and the comparisons with `old` too.
const record = recordedCases('terminal-links');
/** What `find` gives in every row: each link once, with the rows it is found from. */
const foundIn = (rows: number, find: (y: number) => readonly unknown[]): unknown[] => {
  const seen = new Map<string, string[]>();
  for (let y = 1; y <= rows; y++)
    find(y).forEach((link, i) => {
      const text = JSON.stringify(link);
      seen.set(text, [...(seen.get(text) ?? []), i ? `${y}, number ${i + 1}` : `${y}`]);
    });
  return [...seen].map(([link, from]) => [JSON.parse(link), `from row ${from.join('; ')}`]);
};

const LONG = `https://example.com/${'path/'.repeat(80)}end`;
const SCREENS: Array<[name: string, cols: number, text: string]> = [
  [
    'an address with a tail of punctuation',
    80,
    'see https://example.com/a/b?x=1, and (https://x.org/p). also <https://y.org/q>;',
  ],
  [
    'the tail of another address and a drive that is not one',
    80,
    'ftp://host/a/b.txt file:///c/d/e.txt http://a/b ftp:x/y.txt',
  ],
  ['full Windows paths and their line tails', 80, 'C:\\Users\\a\\file.txt:10:5 and C:/x/y.js and D:\\a\\b\\'],
  ['a quoted path with spaces', 80, 'open "C:\\Program Files\\x y.txt" or "src/my file.js:3" or "x"'],
  ['paths of the project', 80, 'src\\a.js ./a.js ../b/c.ts:3 src/a.js. docs\\inner src/main/ ./x/ ~/x /abs/x.js'],
  [
    '"and/or", "10/21" and the like are no links (t1203)',
    80,
    'and/or read/write 10/21 either/or. a/b/c 1/2/3 yes/no, km/h',
  ],
  ['a folder is a candidate (t1209)', 80, 'src/main renderer/next docs/inner/x open src/main:3'],
  ['bare document names (t220)', 80, 'REPORT.md note.txt:12:3 README.markdown a.MD x.TXT. notes.md, plain.js'],
  ['a macOS full path (t222)', 80, '/Users/x/y.txt and ~/z.txt and a/Users/x and (/etc/hosts)'],
  [
    'the name of a link before a wide character and an emoji',
    40,
    '日本語 https://x.org/日本 😀 src/日本.js 😀😀 https://a.b/😀',
  ],
  ['a wide character that did not fit at the end of a row', 10, 'abcdefghi界 https://x.org/ab/cd'],
  ['an address over two rows', 20, 'go to https://example.com/some/long/path/here?a=1 now'],
  ['an address over 20 rows', 20, `x ${LONG.slice(0, 20 * 20 - 4)} y`],
  ['an address over 25 rows, longer than the join', 20, `${LONG.slice(0, 25 * 20)} tail`],
  ['an address that starts in the middle of 20 rows', 20, `${'z'.repeat(60)}${LONG.slice(0, 20 * 20)}`],
  [
    'pictures of Claude Code (t1148)',
    60,
    '[Image #1] and [Image #12] [Image #123456] [Image #] [image #2] [Image #99999]',
  ],
  ['a picture over two rows', 12, 'see [Image #7] and [Image #42] done'],
  ['empty rows around', 30, '\r\n\r\nhttps://a.b/c\r\n\r\nsrc\\a.js\r\n\r\n'],
];

describe('finding links in a screen row (X8)', () => {
  for (const mac of [false, true]) {
    for (const [name, cols, text] of SCREENS) {
      it(`X8: ${name}: the same links and ranges as terminal.js (${mac ? 'macOS' : 'Windows'})`, async () => {
        const old = oldFinders(mac ? 'MacIntel' : 'Win32');
        const find = linkFinder(mac);
        const t = await screen(cols, 40, text);
        const all = (links: Old['findLinks'], images: Old['findImages']) => ({
          'as they are': foundIn(40, (y) => links(t, y, false, false)),
          'with bare names': foundIn(40, (y) => links(t, y, true, false)),
          'with folders': foundIn(40, (y) => links(t, y, false, true)),
          'with bare names and folders': foundIn(40, (y) => links(t, y, true, true)),
          pictures: foundIn(40, (y) => images(t, y)),
        });
        const key = `${name} (${mac ? 'macOS' : 'Windows'})`;
        record.legacy(key, all(old.findLinks, old.findImages));
        record.now(key, all(find, findImages));
        for (const [bareOk, dirOk] of [
          [false, false],
          [true, false],
          [false, true],
          [true, true],
        ] as const)
          for (let y = 1; y <= 40; y++)
            expect(find(t, y, bareOk, dirOk), `row ${y}, bareOk ${bareOk}, dirOk ${dirOk}`).toEqual(
              old.findLinks(t, y, bareOk, dirOk),
            );
        for (let y = 1; y <= 40; y++) expect(findImages(t, y), `images, row ${y}`).toEqual(old.findImages(t, y));
        t.dispose();
      });
    }
  }
  it('X8: the defaults are bareOk false and dirOk false, as in terminal.js', async () => {
    const t = await screen(60, 5, 'REPORT.md src/main src/a.js');
    expect(linkFinder(false)(t, 1).map((l) => l.text)).toEqual(['src/a.js']);
    expect(linkFinder(false)(t, 1, true, true).map((l) => l.text)).toEqual(['REPORT.md', 'src/main', 'src/a.js']);
    t.dispose();
  });
  it('X8: "and/or" and "10/21" are not links, a folder with a forward slash is a candidate only with dirOk (t1203, t1209)', async () => {
    const t = await screen(60, 5, 'and/or 10/21 src/main src/main/ a/b.js docs\\inner');
    expect(linkFinder(false)(t, 1, true, false).map((l) => l.text)).toEqual(['src/main/', 'a/b.js', 'docs\\inner']);
    const candidates = linkFinder(false)(t, 1, true, true);
    expect(candidates.map((l) => [l.text, !!l.maybe])).toEqual([
      ['and/or', true],
      ['10/21', true],
      ['src/main', true],
      ['src/main/', false],
      ['a/b.js', false],
      ['docs\\inner', false],
    ]);
    // The answer of main decides which candidates are links: only a path that is on the disk, and the answer is asked once in 3 s.
    const asked: string[] = [];
    const exists = pathExists(() => (name: string) => (asked.push(name), { has: name === 'src/main' }));
    const kept: string[] = [];
    for (const l of candidates) if (!l.maybe || (await exists(l.text))) kept.push(l.text);
    for (const l of candidates) if (l.maybe) await exists(l.text);
    expect(kept).toEqual(['src/main', 'src/main/', 'a/b.js', 'docs\\inner']);
    expect(asked).toEqual(['and/or', '10/21', 'src/main']);
    t.dispose();
  });
  it('X8: an address of 20 rows is one link, from the first row to the last (t58)', async () => {
    const url = `https://example.com/${'p'.repeat(20 * 20 - 20)}`;
    const t = await screen(20, 30, url);
    for (const y of [1, 10, 20]) {
      const links = linkFinder(false)(t, y);
      expect(links.map((l) => l.text)).toEqual([url]);
      expect([links[0].range.start, links[0].range.end]).toEqual([
        { x: 1, y: 1 },
        { x: 20, y: 20 },
      ]);
    }
    expect(linkFinder(false)(t, 21)).toEqual([]);
    t.dispose();
  });
  it('X11: the number of a picture is found with the range of its text', async () => {
    const t = await screen(40, 5, 'x [Image #12] y');
    expect(findImages(t, 1)).toEqual([
      { text: '[Image #12]', n: 12, range: { start: { x: 3, y: 1 }, end: { x: 13, y: 1 } } },
    ]);
    t.dispose();
  });
});

describe('the OSC 8 address in a cell (X8, t1203, t1232)', () => {
  const OSC = (uri: string, text: string) => `\x1b]8;;${uri}\x07${text}\x1b]8;;\x07`;
  const TEXT = `plain ${OSC('https://example.com/a', 'link one')} ${OSC('ftp://x.org/f', 'ftp')} ${OSC('HTTP://X.ORG/UP', 'upper')} end\r\n\r\nrow three`;
  const every = (t: any) => {
    const cells: Array<{ x: number; y: number }> = [];
    for (let y = 0; y <= t.rows + 1; y++) for (let x = -1; x <= t.cols + 1; x++) cells.push({ x, y });
    return cells;
  };
  it('X8: the address of every cell equals terminal.js: http(s) only, an empty string elsewhere and outside the screen', async () => {
    const t = await screen(60, 6, TEXT);
    const old = oldOscAt(t);
    const cells = (read: (c: { x: number; y: number }) => string) =>
      every(t).flatMap((c) => (read(c) ? [`${c.x},${c.y} ${read(c)}`] : []));
    record.legacy('OSC 8, the cells with an address', cells(old));
    record.now(
      'OSC 8, the cells with an address',
      cells((c) => oscAt(t, c)),
    );
    const found = new Set<string>();
    for (const c of every(t)) {
      const got = oscAt(t, c);
      expect(got, JSON.stringify(c)).toBe(old(c));
      if (got) found.add(got);
    }
    expect([...found]).toEqual(['https://example.com/a', 'HTTP://X.ORG/UP']);
    t.dispose();
  });
  /** Reads every cell and then a letter last, erases the screen and scrolls: the cells that hold a character after that, apart from the "x" written. */
  const afterReading = async (read: (t: any, c: { x: number; y: number }) => unknown) => {
    const t = await screen(60, 6, TEXT);
    for (const c of every(t)) read(t, c);
    read(t, { x: 1, y: 1 });
    await new Promise<void>((f) => t.write('\x1b[2J\x1b[H' + 'x\r\n'.repeat(12), f));
    const b = t.buffer.active;
    const held: string[] = [];
    for (let y = 0; y < b.length; y++)
      for (let x = 0; x < t.cols; x++) {
        const ch = b.getLine(y).getCell(x).getChars();
        if (ch && !(x === 0 && ch === 'x')) held.push(`${y},${x}:${ch}`);
      }
    t.dispose();
    return held;
  };
  it('X8: reading a cell does not spoil the empty places that the screen makes later (t1232)', async () => {
    expect(await afterReading((t, c) => oscAt(t, c))).toEqual([]);
  });
  it('X8: the test sees the fault of t1232: reading into the shared empty cell fills the new empty places with a letter', async () => {
    const shared = (t: any, c: { x: number; y: number }) => {
      const buffer = t._core._bufferService.buffer;
      const line = buffer.lines.get(c.y - 1);
      if (line && c.x >= 1 && c.x <= t.cols) line.loadCell(c.x - 1, buffer.getNullCell());
    };
    expect((await afterReading(shared)).length).toBeGreaterThan(0);
  });
});

describe('the cache of "does this path exist" (X8, 3 s)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
  });
  afterEach(() => vi.useRealTimers());
  /** One script of questions with pauses, on the old cache and on the new one: the questions that reach main and the answers. */
  async function script(
    make: (has: ((t: string) => unknown) | undefined) => {
      path: (t: string) => Promise<boolean>;
      doc: (t: string) => Promise<boolean>;
    },
    has: ((t: string) => unknown) | undefined,
  ) {
    const c = make(has);
    const got: unknown[] = [];
    const ask = async (kind: 'path' | 'doc', t: string, wait = 0) => {
      vi.advanceTimersByTime(wait);
      got.push([kind, t, await c[kind](t)]);
    };
    await ask('path', 'src/main');
    await ask('path', 'src/main', 2999);
    await ask('path', 'src/main', 1);
    await ask('path', 'src/main', 2999);
    await ask('path', 'src/main', 1);
    await ask('path', 'src/other');
    await ask('doc', 'REPORT.md');
    await ask('doc', 'REPORT.md', 100);
    await ask('doc', 'REPORT.md', 3000);
    for (let i = 0; i < 205; i++) await ask('path', `dir/${i}`);
    await ask('path', 'dir/0');
    await ask('path', 'dir/204');
    return got;
  }
  const answers: Array<[string, (t: string) => unknown]> = [
    ['an answer with has: true', () => ({ has: true })],
    ['an answer with has: false', () => ({ has: false })],
    ['an empty answer', () => null],
    ['a rejected answer', () => Promise.reject(new Error('no'))],
    ['an answer with a truthy has', () => ({ has: 1 })],
  ];
  for (const [name, answer] of answers) {
    it(`X8: ${name}: the same answers and the same questions to main as terminal.js, the cache lives 3 s and holds 200 names`, async () => {
      const oldCalls: string[] = [];
      const newCalls: string[] = [];
      const oldMake = (has: any) => {
        const e = oldExists({
          kermach: { linkHas: has && ((t: string) => (oldCalls.push(`p ${t}`), has(t))) },
          KermachMarkdownHas: has && ((t: string) => (oldCalls.push(`d ${t}`), has(t))),
        });
        return { path: e.pathExists, doc: e.docExists };
      };
      const newMake = (has: any) => {
        const p = pathExists(() => has && ((t: string) => (newCalls.push(`p ${t}`), has(t))));
        const d = docExists(() => has && ((t: string) => (newCalls.push(`d ${t}`), has(t))));
        return { path: p, doc: d };
      };
      const a = await script(oldMake, answer);
      vi.setSystemTime(5_000_000);
      const b = await script(newMake, answer);
      // The 205 names that fill the cache are left out: their limit has a test of its own below.
      const short = (got: unknown[], calls: string[]) => ({
        answers: got.filter((g: any) => !g[1].startsWith('dir/')),
        questions: calls.filter((c) => !c.startsWith('p dir/')),
      });
      record.legacy(name, short(a, oldCalls));
      record.now(name, short(b, newCalls));
      expect(b).toEqual(a);
      expect(newCalls).toEqual(oldCalls);
      expect(oldCalls.length).toBeGreaterThan(200);
    });
  }
  /** The caches of the new page; the names that reach main go into `asked`. */
  const caches = {
    path: (asked: string[]) => pathExists(() => (name) => (asked.push(name), { has: true })),
    document: (asked: string[]) => docExists(() => (name) => (asked.push(name), true)),
  };
  for (const [kind, make] of Object.entries(caches)) {
    it(`X8: the answer about a ${kind} is kept 3 s from the question, not from its last use`, async () => {
      const asked: string[] = [];
      const exists = make(asked);
      expect(await exists('a')).toBe(true);
      vi.advanceTimersByTime(2000);
      await exists('a');
      vi.advanceTimersByTime(999);
      await exists('a');
      expect(asked).toEqual(['a']);
      vi.advanceTimersByTime(1);
      expect(await exists('a')).toBe(true);
      expect(asked).toEqual(['a', 'a']);
    });
    it(`X8: more than 200 names of a ${kind} are thrown away together by the next one; 201 are all kept`, async () => {
      const asked: string[] = [];
      const exists = make(asked);
      for (let i = 0; i < 201; i++) await exists(`n${i}`);
      for (let i = 0; i < 201; i++) await exists(`n${i}`);
      expect(asked).toHaveLength(201);
      await exists('one more');
      expect(asked).toHaveLength(202);
      await exists('n0');
      await exists('n200');
      await exists('one more');
      expect(asked.slice(202)).toEqual(['n0', 'n200']);
    });
  }

  it('X8: with no function to ask, the answer is "no" and nothing is asked', async () => {
    const old = oldExists({});
    const p = pathExists(() => undefined);
    const d = docExists(() => undefined);
    expect([await p('a/b'), await d('a.md')]).toEqual([await old.pathExists('a/b'), await old.docExists('a.md')]);
    expect([await p('a/b'), await d('a.md')]).toEqual([false, false]);
  });
});
