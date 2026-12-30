// What `kermach tab buffer` reads of a tab (t1231): terminal/buffer.ts held to the answers of the legacy page
// (test/fixtures/legacy-pages/terminal-buffer.json). The terminal is the real one without a screen (@xterm/headless), with
// the widths of Unicode 11, as on the page.
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vite-plus/test';
import { answerOf, readScreen, type Known } from '../../renderer/next/src/terminal/buffer.ts';
import { recordedCases } from './legacy-record.mts';

const require = createRequire(import.meta.url);
const { Terminal } = require('@xterm/headless');
const { Unicode11Addon } = require('@xterm/addon-unicode11');

const make = () => {
  const term = new Terminal({ cols: 20, rows: 6, scrollback: 100, allowProposedApi: true });
  term.loadAddon(new Unicode11Addon());
  term.unicode.activeVersion = '11';
  return term;
};
type Term = ReturnType<typeof make>;
const written = (term: Term, data: string) => new Promise<void>((resolve) => void term.write(data, resolve));

const TAB = { sid: 's1', kind: 'claude', title: 'Claude 2', state: 'waiting' };
const KNOWN: Known = { tabs: [TAB], hidden: ['s2'] };
const next = (term: Term, sid: unknown) => answerOf(KNOWN, new Map([[TAB.sid, () => readScreen(term)]]), sid);
const ROWS = Array.from({ length: 30 }, (_, i) => `row ${i}`).join('\r\n');

// The answers of the legacy page.
const record = recordedCases('terminal-buffer');
/** An answer to be read: a cell is a line of its four values. */
const told = (answer: any) => ({
  ...answer,
  lines: answer.lines.map((l: any) => ({ ...l, cells: l.cells.map((c: unknown[]) => c.join(' ')).join('|') })),
});

describe('the read of the buffer of a tab (t1231)', () => {
  for (const [name, data] of [
    ['an empty screen', ''],
    ['colours and an empty cell in the middle', 'a\x1b[31mred\x1b[0m\x1b[5Cb\r\nplain'],
    ['wide characters, an emoji, a letter with an accent of its own', '漢字 x 😀 é|\r\n한국'],
    ['a wide character that does not fit the end of a row', `${'a'.repeat(19)}漢 b`],
    ['a wrapped row', 'x'.repeat(45)],
    ['more rows than the screen', ROWS],
    ['the other buffer of a full-screen program', 'one\r\n\x1b[?1049h\x1b[2;3Htwo 漢'],
  ] as const)
    it(`t1231: ${name}: the answer is the legacy one`, async () => {
      const term = make();
      await written(term, data);
      const now = await next(term, 's1');
      expect(now).toMatchObject({ ok: true });
      record.now(name, told(now));
    });

  it('t1231: a wide character is one cell of width 2; its second half is not told', async () => {
    const term = make();
    await written(term, '漢x');
    const { lines } = (await next(term, 's1')) as any;
    expect(lines[0].cells.slice(0, 2)).toEqual([
      [0, '漢', 0x6f22, 2],
      [2, 'x', 0x78, 1],
    ]);
  });

  it('t1231: a screen the person has scrolled up is told as it stands', async () => {
    const term = make();
    await written(term, ROWS);
    term.scrollLines(-7);
    const now = (await next(term, 's1')) as any;
    expect(now.lines[0].text.trim()).toBe('row 17');
  });

  it('t1231: what is still in the queue of the terminal is read too', async () => {
    const term = make();
    // Not parsed yet: the buffer has nothing of it.
    term.write('late '.repeat(20000));
    term.write('\r\nthe end');
    expect(term.buffer.active.length).toBe(6);
    const { lines } = (await next(term, 's1')) as any;
    expect(lines.at(-1).text.trim()).toBe('the end');
  });

  it('t1231: the refusals are the legacy ones: in the background, no such tab, no number', async () => {
    const term = make();
    for (const sid of ['s2', 's3', '-1', '', 'x'.repeat(60), undefined, null, 7]) {
      const now = await next(term, sid);
      expect(now, String(sid)).toMatchObject({ code: 4 });
      record.now(`refused: ${String(sid)}`, now);
    }
  });
});
