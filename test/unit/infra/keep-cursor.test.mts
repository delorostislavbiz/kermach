// Unit tests (plan 7.1; the module is in infra/ since plan 03 S7.8: it works on xterm objects) that replace the source-reading checks t1181-resize/replay.js and
// t2059-safe/cursor-probe.js. The same cases run on two providers:
//   legacy — the functions cut out of daemon/daemon.js as text (what the ported checks do), the reference;
//   next   — daemon/next/infra/keep-cursor.ts.
// Fixtures: the recorded ConPTY output of t1154-lostlines.
import { describe, expect, it } from 'vite-plus/test';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { makeKeepCursor, type KeepCursor } from '../../../daemon/next/infra/keep-cursor.ts';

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
const providers: Array<[string, (log: (m: string) => void) => KeepCursor]> = [
  ['legacy', legacy],
  ['next', makeKeepCursor],
];
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const windows = process.platform === 'win32';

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
      const seen = await replay((term, rows) =>
        fns.keepCursor(
          term,
          () => term.resize(term.cols, rows),
          () => rows,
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
      expect(logged.every((m) => m.startsWith('копия экрана: сбой при смене размера ('))).toBe(true);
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
