// Unit tests (plan 7.1; the module is in infra/ since plan 03 S7.8: it works on xterm objects) that replace the source-reading checks t1181-resize/replay.js and
// t2059-safe/cursor-probe.js. The same cases run on two providers:
//   legacy — the functions cut out of daemon/daemon.js as text (what the ported checks do), the reference;
//   next   — daemon/next/infra/keep-cursor.ts;
//   page   — renderer/next/src/terminal/keep-cursor.ts, the copy of the window (renderer/terminal.js, X2 of the inventory) for the
//            new project page. Its `to` is an object only, and it has a platform parameter instead of `process.platform`.
// A second describe at the end runs the window's own text (renderer/terminal.js, cut out as text) against `page` on the same screens.
// Fixtures: the recorded ConPTY output of t1154-lostlines.
import { describe, expect, it } from 'vite-plus/test';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { makeKeepCursor, type KeepCursor } from '../../../daemon/next/infra/keep-cursor.ts';
import { makeKeepCursor as makePageKeepCursor } from '../../../renderer/next/src/terminal/keep-cursor.ts';
import { recordedCases } from '../legacy-record.mts';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const { Terminal } = require('@xterm/headless');
const { Unicode11Addon } = require('@xterm/addon-unicode11');

const legacy = (log: (m: string) => void): KeepCursor => {
  const src = fs.readFileSync(path.join(ROOT, 'test', 'fixtures', 'legacy-daemon', 'daemon', 'daemon.js'), 'utf8');
  const pick = (name: string): string => {
    const a = src.indexOf(`function ${name}(`);
    if (a < 0) throw new Error(`no function ${name} in daemon/daemon.js`);
    return src.slice(a, src.indexOf('\n}\n', a) + 2);
  };
  const names = ['rowCells', 'keepCursor', 'keepCursorNow', 'keepBottom'];
  return new Function('log', `${names.map(pick).join('\n')}\nreturn { ${names.join(', ')} };`)(log);
};
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const windows = process.platform === 'win32';
const providers: Array<[string, (log: (m: string) => void) => KeepCursor]> = [
  ['legacy', legacy],
  ['next', makeKeepCursor],
  ['page', (log) => makePageKeepCursor(log, windows) as unknown as KeepCursor],
];
/** The start of the journal line of a failure: the daemon names the screen copy, the page names the terminal. */
const LOG_START: Record<string, string> = {
  legacy: 'копия экрана: сбой при смене размера (',
  next: 'копия экрана: сбой при смене размера (',
  page: 'терминал: сбой при смене размера (',
};

// t1181-resize/replay.js: 50 numbered lines survive four height changes replayed from a ConPTY recording.
const FIX = path.join(ROOT, 'test', 'golden', 'ported', 't1154-lostlines');
async function replay(resizeWith: ((term: any, rows: number) => void) | null): Promise<number[][]> {
  const steps = ['rows30', 'rows34', 'rows24', 'rows40'].map(
    (s) => [Number(s.slice(4)), fs.readFileSync(path.join(FIX, `step-${s}-w1.txt`))] as const,
  );
  const raw = fs.readFileSync(path.join(FIX, 'raw-w1.txt'));
  const prefix = raw.subarray(0, raw.length - steps.reduce((n, [, b]) => n + b.length, 0));
  const term = new Terminal({ cols: 131, rows: 34, scrollback: 5000, allowProposedApi: true, reflowCursorLine: true });
  term.loadAddon(new Unicode11Addon());
  term.unicode.activeVersion = '11';
  const w = (d: Buffer | string): Promise<void> => new Promise((f) => term.write(d, f));
  const nums = (): number[] => {
    const b = term.buffer.active;
    const L: string[] = [];
    for (let i = 0; i < b.length; i++) L.push(b.getLine(i).translateToString(true).trim());
    return L.filter((l) => /^(● )?\d+$/.test(l)).map((l) => Number(l.replace('● ', '')));
  };
  await w(prefix);
  const seen: number[][] = [];
  for (const [rows, data] of steps) {
    // As in the daemon: pty.resize has already gone, keepCursor runs in the callback of an empty write, and the ConPTY redraw follows.
    if (resizeWith) resizeWith(term, rows);
    else term.resize(term.cols, rows);
    await w(data);
    seen.push(nums());
  }
  term.dispose();
  return seen;
}
const all50 = Array.from({ length: 50 }, (_, i) => i + 1);

describe.runIf(windows)('height changes replayed from a ConPTY recording (t1181)', () => {
  // The red side of the check: a bare term.resize loses or repeats lines, so the fixture really tests keepCursor.
  it('a bare term.resize does not keep the 50 lines', async () => {
    const seen = await replay(null);
    expect(seen.every((n) => JSON.stringify(n) === JSON.stringify(all50))).toBe(false);
  });
  for (const [name, make] of providers) {
    it(`${name}: all 50 lines, in order, after each of the four height changes`, async () => {
      const fns = make(() => {});
      // The window's `to` is an object; the daemon's may be a number (a new height at the same width).
      const seen = await replay((term, rows) =>
        fns.keepCursor(
          term,
          () => term.resize(term.cols, rows),
          () => (name === 'page' ? ({ cols: term.cols, rows } as any) : rows),
        ),
      );
      expect(seen).toEqual([all50, all50, all50, all50]);
    });
  }
});

// t2059-safe/cursor-probe.js: a failure inside keepCursorNow does not freeze the screen copy; the size changes exactly once.
describe('a failure while resizing does not stop the screen copy (t2059)', () => {
  const row = (t: any, y: number): string => t.buffer.active.getLine(y).translateToString(true);
  for (const [name, make] of providers) {
    const cases: Array<[string, (fns: KeepCursor, t: any, resize: () => void) => void]> = [
      [
        'failure before the resize (to() throws)',
        (fns, t, resize) =>
          fns.keepCursor(t, resize, () => {
            throw new Error('проба: сбой до resize');
          }),
      ],
      [
        'failure after the resize (resize throws)',
        (fns, t, resize) =>
          fns.keepCursor(
            t,
            () => {
              resize();
              throw new Error('проба: сбой после resize');
            },
            () => ({ cols: 50, rows: 10 }),
          ),
      ],
    ];
    it(`${name}: output is parsed further, one resize, one log line per failure`, async () => {
      const logged: string[] = [];
      const fns = make((m) => logged.push(m));
      for (const [what, run] of cases) {
        const t = new Terminal({ cols: 40, rows: 10, allowProposedApi: true });
        t.write('строка до');
        await sleep(50);
        let resizes = 0;
        run(fns, t, () => {
          resizes++;
          t.resize(50, 10);
        });
        await sleep(100);
        let done = false;
        t.write('\r\nпосле сбоя', () => {
          done = true;
        });
        await sleep(300);
        t.write('\r\nещё строка');
        await sleep(200);
        expect(done, `${what}: the next write's callback ran`).toBe(true);
        expect([row(t, 1), row(t, 2)], what).toEqual(['после сбоя', 'ещё строка']);
        expect([resizes, t.cols], `${what}: resized exactly once`).toEqual([1, 50]);
        t.dispose();
      }
      // Not on Windows to() is not called, so only the second case fails and logs.
      expect(logged.length).toBe(windows ? 2 : 1);
      expect(logged.every((m) => m.startsWith(LOG_START[name]))).toBe(true);
    });
    it(`${name}: the journal itself fails while a failure is being logged: nothing is thrown, output is parsed further, one resize`, async () => {
      const fns = make(() => {
        throw new Error('проба: журнал недоступен');
      });
      const t = new Terminal({ cols: 40, rows: 10, allowProposedApi: true });
      t.write('строка до');
      await sleep(50);
      let resizes = 0;
      fns.keepCursor(
        t,
        () => {
          resizes++;
          t.resize(50, 10);
          throw new Error('проба: сбой после resize');
        },
        () => ({ cols: 50, rows: 10 }),
      );
      await sleep(100);
      let done = false;
      t.write('\r\nпосле сбоя', () => {
        done = true;
      });
      await sleep(300);
      expect(done).toBe(true);
      expect(row(t, 1)).toBe('после сбоя');
      expect([resizes, t.cols]).toEqual([1, 50]);
      t.dispose();
    });
    it.runIf(windows)(
      `${name}: a failure before the resize, and the resize made in its place fails too: nothing is thrown, one try, one log line`,
      async () => {
        const logged: string[] = [];
        const fns = make((m) => logged.push(m));
        const t = new Terminal({ cols: 40, rows: 10, allowProposedApi: true });
        t.write('строка до');
        await sleep(50);
        let tries = 0;
        fns.keepCursor(
          t,
          () => {
            tries++;
            throw new Error('проба: размер не сменился');
          },
          () => {
            throw new Error('проба: сбой до resize');
          },
        );
        await sleep(100);
        let done = false;
        t.write('\r\nпосле сбоя', () => {
          done = true;
        });
        await sleep(300);
        expect(done).toBe(true);
        expect(row(t, 1)).toBe('после сбоя');
        expect([tries, t.cols]).toEqual([1, 40]);
        expect(logged.length).toBe(1);
        expect(logged[0]).toContain('проба: сбой до resize');
        t.dispose();
      },
    );
    it(`${name}: without a failure the size changes once`, async () => {
      const fns = make(() => {});
      const t = new Terminal({ cols: 40, rows: 10, allowProposedApi: true });
      t.write('обычно');
      await sleep(50);
      let n = 0;
      fns.keepCursor(
        t,
        () => {
          n++;
          t.resize(60, 10);
        },
        () => ({ cols: 60, rows: 10 }),
      );
      await sleep(100);
      expect([n, t.cols]).toEqual([1, 60]);
      t.dispose();
    });
  }
});

// X2 of the inventory: the window's own copy (renderer/terminal.js, cut out as text, `WIN` given) and the copy of the new page
// are run on the same screens; the answers are equal: the text of every row, the size, the cursor and the history.
type Copy = { keepCursor: (term: any, resize: () => void, to?: () => any) => void };
describe('the window copy of the cursor rules and the page copy give the same screen (X2)', () => {
  const windowCopy = (win: boolean): Copy => {
    const src = fs.readFileSync(path.join(ROOT, 'renderer', 'terminal.js'), 'utf8');
    const pick = (name: string): string => {
      const a = src.indexOf(`function ${name}(`);
      if (a < 0) throw new Error(`no function ${name} in renderer/terminal.js`);
      return src.slice(a, src.indexOf('\n}\n', a) + 2);
    };
    const names = ['rowCells', 'keepCursor', 'keepCursorNow', 'keepBottom'];
    return new Function('WIN', `${names.map(pick).join('\n')}\nreturn { keepCursor };`)(win);
  };
  const pageCopy = (win: boolean): Copy => makePageKeepCursor(() => {}, win);
  const flush = async (t: any): Promise<void> => {
    // keepCursor writes an empty chunk and, in its callback, the cursor move: the empty writes after it come behind both.
    for (let i = 0; i < 3; i++) await new Promise<void>((f) => t.write('', f));
  };
  const snap = (t: any) => {
    const b = t.buffer.active;
    const text: string[] = [];
    for (let i = 0; i < b.length; i++)
      text.push(`${b.getLine(i).isWrapped ? '~' : ' '}${b.getLine(i).translateToString(true)}`);
    return {
      cols: t.cols,
      rows: t.rows,
      cx: b.cursorX,
      cy: b.cursorY,
      base: b.baseY,
      view: b.viewportY,
      type: b.type,
      text,
    };
  };
  const lines = (n: number): string => Array.from({ length: n }, (_, i) => `line ${i + 1}`).join('\r\n');
  type Case = [name: string, win: boolean, from: [number, number], writes: string, to: [number, number]];
  const cases: Case[] = [
    ['a long line, narrower (t451)', false, [40, 10], '$ ' + 'a'.repeat(50), [20, 10]],
    ['a long line, narrower, on Windows', true, [40, 10], '$ ' + 'a'.repeat(50), [20, 10]],
    ['a long line, wider', false, [20, 10], '> ' + 'b'.repeat(45), [40, 10]],
    ['a wide character at the wrap (rowCells)', false, [10, 6], 'abcdefghi界 cursor here', [14, 6]],
    ['the alternate screen is only resized', true, [40, 10], '\x1b[?1049h' + lines(5), [30, 10]],
    ['origin mode is only resized', true, [40, 10], '\x1b[?6h' + lines(5), [30, 10]],
    [
      'a height change on Windows, the cursor above the status line (keepBottom, t1181)',
      true,
      [40, 10],
      lines(8) + '\x1b[3;1Hhere',
      [40, 6],
    ],
    ['a height change on Windows, growing', true, [40, 6], lines(12) + '\x1b[2;1Hhere', [40, 10]],
    ['a height change on Windows, nothing under the cursor', true, [40, 10], lines(3), [40, 6]],
    ['a height change off Windows', false, [40, 10], lines(8) + '\x1b[3;1Hhere', [40, 6]],
    [
      'a width change on Windows, rows under the cursor (t1851)',
      true,
      [30, 10],
      lines(8) + '\x1b[3;1H' + 'x'.repeat(28),
      [20, 10],
    ],
    [
      'a width change on Windows, a wrapped row on the screen (t1851)',
      true,
      [30, 10],
      'y'.repeat(50) + '\r\n' + lines(4) + '\x1b[1;3H',
      [20, 10],
    ],
    [
      'a width and a height change on Windows (t1851)',
      true,
      [30, 10],
      lines(8) + '\x1b[3;1H' + 'x'.repeat(28),
      [20, 7],
    ],
    ['a wider window on Windows, history above (t1851)', true, [20, 6], lines(15) + '\x1b[2;1Hhere', [30, 6]],
    ['a wider window on Windows, nothing under the cursor', true, [20, 6], lines(3), [30, 6]],
  ];
  const fresh = async (c: Case) => {
    const t = new Terminal({
      cols: c[2][0],
      rows: c[2][1],
      scrollback: 500,
      allowProposedApi: true,
      reflowCursorLine: true,
    });
    await new Promise<void>((f) => t.write(c[3], f));
    return t;
  };
  const run = async (make: (win: boolean) => Copy, c: Case) => {
    const t = await fresh(c);
    make(c[1]).keepCursor(
      t,
      () => t.resize(c[4][0], c[4][1]),
      () => ({ cols: c[4][0], rows: c[4][1] }),
    );
    await flush(t);
    const out = snap(t);
    t.dispose();
    return out;
  };
  const bare = async (c: Case) => {
    const t = await fresh(c);
    t.resize(c[4][0], c[4][1]);
    const out = snap(t);
    t.dispose();
    return out;
  };
  // The screens of the window's copy. The line with `legacy` goes with the legacy pages (S10), and `windowCopy` with it.
  const record = recordedCases('keep-cursor');
  for (const c of cases) {
    it(`${c[0]}: the same screen`, async () => {
      const old = await run(windowCopy, c);
      record.legacy(c[0], old);
      const now = await run(pageCopy, c);
      record.now(c[0], now);
      expect(now).toEqual(old);
    });
  }
  it('the cases are not idle: a bare resize leaves a different screen in some of them', async () => {
    let differs = 0;
    for (const c of cases) if (JSON.stringify(await bare(c)) !== JSON.stringify(await run(windowCopy, c))) differs++;
    expect(differs).toBeGreaterThanOrEqual(5);
  });
  // The one callback of term.write in the module has its own try/catch (t2059): the window's copy had none.
  it('a failing resize in the callback of the empty write is caught, the output goes on and one line is logged (divergence: D-048)', async () => {
    const t = new Terminal({ cols: 40, rows: 10, allowProposedApi: true });
    const logged: string[] = [];
    makePageKeepCursor((m) => logged.push(m), true).keepCursor(
      t,
      () => {
        throw new Error('boom');
      },
      () => null,
    );
    await flush(t);
    let done = false;
    t.write('after', () => {
      done = true;
    });
    await sleep(100);
    expect(done).toBe(true);
    expect(t.buffer.active.getLine(0).translateToString(true)).toBe('after');
    expect(logged).toHaveLength(1);
    expect(logged[0]).toContain('boom');
    t.dispose();
  });
});
