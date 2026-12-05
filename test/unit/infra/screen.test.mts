// The copy of a terminal screen (daemon/next/infra/Screen.ts, plan 03 S7.8) on the real xterm headless: the operations
// a tab uses instead of the terminal object.
import { describe, expect, it } from 'vite-plus/test';
import { createRequire } from 'node:module';
import { liveScreens, type ScreenApi, type ScreenOpts } from '../../../daemon/next/infra/Screen.ts';

const load = createRequire(import.meta.url);
const screens = liveScreens({
  Terminal: load('@xterm/headless').Terminal,
  Unicode11Addon: load('@xterm/addon-unicode11').Unicode11Addon,
  SerializeAddon: load('@xterm/addon-serialize').SerializeAddon,
});
const ESC = String.fromCharCode(27);
const BEL = String.fromCharCode(7);

const make = (o: Partial<ScreenOpts> = {}) => {
  const seen = { titles: [] as string[], osc9: [] as string[], scrolls: 0, logs: [] as string[] };
  const s = screens.make({
    cols: 20,
    rows: 5,
    scrollback: 100,
    onTitle: (t) => void seen.titles.push(t),
    onOsc9: (d) => {
      seen.osc9.push(d);
      return true;
    },
    onScroll: () => void seen.scrolls++,
    log: (l) => void seen.logs.push(l),
    ...o,
  });
  return { s, seen };
};
/** Everything written so far is parsed. */
const parsed = (s: ScreenApi): Promise<void> => new Promise((r) => s.after(r));

describe('write and after', () => {
  it('`after` runs when what was written before it is parsed, in the order of the calls', async () => {
    const { s } = make();
    const order: string[] = [];
    s.write('one\r\n');
    s.after(() => order.push(`first: ${s.lines().join('|')}`));
    s.write('two');
    s.after(() => order.push(`second: ${s.lines().join('|')}`));
    expect(order).toEqual([]);
    await parsed(s);
    expect(order).toEqual(['first: one||||', 'second: one|two|||']);
  });

  it('the title, OSC 9 and the scroll of the buffer are told to the tab', async () => {
    const { s, seen } = make();
    s.write(`${ESC}]0;a title${BEL}${ESC}]9;turn ended${BEL}`);
    s.write('1\r\n2\r\n3\r\n4\r\n5\r\n6');
    await parsed(s);
    expect(seen.titles).toEqual(['a title']);
    expect(seen.osc9).toEqual(['turn ended']);
    expect(seen.scrolls).toBe(1);
  });
});

describe('the rows', () => {
  it('`lines(last)` is that many rows from the bottom of the buffer, the empty ones too; more than there is — every row', async () => {
    const { s } = make();
    s.write(['1', '2', '3', '4', '5', '6', '7'].join('\r\n'));
    s.write(ESC + '[2K');
    await parsed(s);
    expect(s.lines()).toEqual(['1', '2', '3', '4', '5', '6', '']);
    expect(s.lines(3)).toEqual(['5', '6', '']);
    expect(s.lines(1)).toEqual(['']);
    expect(s.lines(0)).toEqual([]);
    expect(s.lines(7)).toEqual(s.lines());
    expect(s.lines(100)).toEqual(s.lines());
  });

  it('`lines` is every row of the buffer, the scrollback first; cells never written are cut, written blanks and empty rows are kept', async () => {
    const { s } = make();
    s.write('a   \r\n\r\nc\r\n4\r\n5\r\n6\r\n7');
    await parsed(s);
    expect(s.lines()).toEqual(['a   ', '', 'c', '4', '5', '6', '7']);
  });

  it('`visible` is the screen without the scrollback: its size, the text of a row, a cell with its look', async () => {
    const { s } = make();
    s.write(`gone\r\n\r\n\r\n\r\n\r\n${ESC}[2mdim${ESC}[0m ${ESC}[1mbold${ESC}[0m`);
    await parsed(s);
    const v = s.visible();
    expect([v.cols, v.rows]).toEqual([20, 5]);
    expect(v.text(0)).toBe('');
    expect(v.text(4)).toBe('dim bold');
    expect(v.cell(4, 0)).toEqual({ chars: 'd', dim: true, bold: false });
    expect(v.cell(4, 4)).toEqual({ chars: 'b', dim: false, bold: true });
    expect(v.cell(4, 3)).toEqual({ chars: ' ', dim: false, bold: false });
    expect(v.cell(9, 0)).toBeNull();
    expect(v.text(9)).toBe('');
  });
});

describe('the alternate screen', () => {
  it('`altFull`: only the alternate screen whose scroll region is the whole screen', async () => {
    const { s } = make();
    expect(s.altFull()).toBe(false);
    s.write(`${ESC}[?1049h`);
    await parsed(s);
    expect(s.altFull()).toBe(true);
    s.write(`${ESC}[2;4r`);
    await parsed(s);
    expect(s.altFull()).toBe(false);
    s.write(`${ESC}[r`);
    await parsed(s);
    expect(s.altFull()).toBe(true);
    s.write(`${ESC}[?1049l`);
    await parsed(s);
    expect(s.altFull()).toBe(false);
  });
});

describe('the snapshot for a window', () => {
  /** A second screen fed with the snapshot shows the same rows and has the cursor in the same place. */
  const replay = async (snapshot: string): Promise<{ lines: string[]; cursor: [number, number] }> => {
    const { s } = make();
    s.write(snapshot);
    await parsed(s);
    const b = s.term.buffer.active;
    return { lines: s.lines(), cursor: [b.cursorX, b.cursorY] };
  };

  it('a plain screen: the serialized rows, nothing added', async () => {
    const { s } = make();
    s.write('one\r\ntwo');
    await parsed(s);
    const snap = s.snapshot();
    expect(snap).not.toContain(`${ESC}7`);
    expect(snap).not.toMatch(/\[\d+;\d+r/);
    expect(await replay(snap)).toEqual({ lines: ['one', 'two', '', '', ''], cursor: [3, 1] });
  });

  it('a scroll region and a saved cursor are added, and the cursor is put back (t465)', async () => {
    const { s } = make();
    s.write(`one\r\ntwo\r\nthree${ESC}7${ESC}[2;4r${ESC}[3;2H`);
    await parsed(s);
    const snap = s.snapshot();
    // The saved cursor (row 3, column 6), the region, then the cursor where it is.
    expect(snap.endsWith(`${ESC}[3;6H${ESC}7${ESC}[2;4r${ESC}[3;2H`)).toBe(true);
    expect(await replay(snap)).toEqual({ lines: ['one', 'two', 'three', '', ''], cursor: [1, 2] });
  });

  it('the origin mode: switched off while the additions are written, then on, the cursor counted from the top of the region', async () => {
    const { s } = make();
    s.write(`one\r\ntwo\r\nthree${ESC}[2;4r${ESC}[?6h${ESC}[2;3H`);
    await parsed(s);
    const snap = s.snapshot();
    expect(snap.endsWith(`${ESC}[?6l${ESC}[2;4r${ESC}[?6h${ESC}[2;3H`)).toBe(true);
  });
});

describe('resize and dispose', () => {
  it('the size changes after what was written before; the cursor keeps its place in a long line', async () => {
    const { s } = make({ cols: 10 });
    s.write('0123456789abcde');
    s.resize(30, 6);
    // Not applied yet: the screen still parses what was written.
    expect([s.visible().cols, s.visible().rows]).toEqual([10, 5]);
    await parsed(s);
    await parsed(s);
    expect([s.visible().cols, s.visible().rows]).toEqual([30, 6]);
    expect(s.lines()[0]).toBe('0123456789abcde');
    const b = s.term.buffer.active;
    expect([b.cursorX, b.cursorY]).toEqual([15, 0]);
  });

  // The rule of the cursor gets the new size: on Windows a smaller height does not lose the rows under the cursor
  // (t1181). Without the size the plain resize of xterm cuts them off.
  it.skipIf(process.platform !== 'win32')('on Windows a smaller height keeps the rows below the cursor', async () => {
    const { s } = make();
    s.write(`a\r\nb\r\nc\r\nd\r\ne${ESC}[2;1H`);
    await parsed(s);
    s.resize(20, 3);
    await parsed(s);
    expect(s.visible().rows).toBe(3);
    expect(s.lines()).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('a failure while the size is changed goes to the journal and the size is still changed once (t2059)', async () => {
    const { s, seen } = make();
    s.write('text');
    await parsed(s);
    const resize = s.term.resize.bind(s.term);
    let calls = 0;
    s.term.resize = (c: number, r: number) => {
      calls++;
      resize(c, r);
      throw new Error('broke after the resize');
    };
    s.resize(30, 6);
    await parsed(s);
    expect(calls).toBe(1);
    expect(seen.logs.length).toBe(1);
    expect(seen.logs[0]).toContain('копия экрана: сбой при смене размера (broke after the resize)');
    expect([s.visible().cols, s.visible().rows]).toEqual([30, 6]);
  });

  it('`write` and `dispose` are looked up on the terminal at every call: a harness may wrap them', () => {
    const { s } = make();
    const calls: string[] = [];
    s.term.write = (d: string) => void calls.push(`write ${JSON.stringify(d)}`);
    s.term.dispose = () => void calls.push('dispose');
    s.write('x');
    s.after(() => {});
    s.dispose();
    expect(calls).toEqual(['write "x"', 'write ""', 'dispose']);
  });
});
